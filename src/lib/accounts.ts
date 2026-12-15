import crypto from "node:crypto";
import type { DbShape, Participant, PayerAccount, Payment, Tanda } from "./types";
import { reliability, uid } from "./db";
import { appendAudit } from "./audit";

/** Claves de banco de Banxico (primeros 3 dígitos de la CLABE). */
const BANKS: Record<string, string> = {
  "002": "Banamex", "012": "BBVA", "014": "Santander", "021": "HSBC", "030": "Bajío", "036": "Inbursa",
  "044": "Scotiabank", "058": "Banregio", "072": "Banorte", "127": "Azteca", "137": "BanCoppel",
  "638": "Nu", "646": "STP", "722": "Mercado Pago",
};
export function bankName(clabe: string): string { return BANKS[clabe.slice(0, 3)] ?? `Banco ${clabe.slice(0, 3)}`; }

/** Huella irreversible de una CLABE (HMAC con el secreto del servidor). */
export function accountFingerprint(clabe: string): string {
  return crypto.createHmac("sha256", process.env.AZTLAN_SESSION_SECRET ?? "dev").update(`cuenta:${clabe}`).digest("hex");
}
export function payerAccountFromClabe(clabe: unknown): PayerAccount | null {
  const c = typeof clabe === "string" ? clabe.replace(/\D/g, "") : "";
  if (!/^\d{18}$/.test(c) || /^0+$/.test(c)) return null; // el sandbox manda ceros: sin dato real
  return { fp: accountFingerprint(c), last4: c.slice(-4), bank: bankName(c) };
}
/** Datos de cuenta del aviso de pago de Pey (metadata.clabe). Pendiente de
 * confirmar con Pey en la prueba real que corresponden a quien paga. */
export function payerAccountFromMetadata(metadata: unknown): PayerAccount | null {
  if (!metadata || typeof metadata !== "object") return null;
  return payerAccountFromClabe((metadata as Record<string, unknown>).clabe);
}
/** CLABE de demo, siempre la misma para la misma semilla (p. ej. el celular). */
export function demoClabe(seed: string): string {
  const h = crypto.createHash("sha256").update(`demo-clabe:${seed}`).digest();
  const prefix = ["012", "002", "014", "072", "127", "137"][h[0] % 6];
  let digits = ""; for (let i = 1; digits.length < 15; i++) digits += String(h[i] % 10);
  return prefix + digits;
}

/** Registra desde qué cuenta llegó un pago de tanda y levanta alertas:
 * - la cuenta ya se usó con otro celular (posible cambio de chip para
 *   esconder un mal historial), o
 * - el integrante pagó desde una cuenta distinta a la suya registrada. */
export function recordPayerAccount(db: DbShape, tanda: Tanda, participant: Participant, payment: Payment, acct: PayerAccount, at = new Date().toISOString()): void {
  payment.payerAccount = acct;
  const exists = (kind: string) => db.accountAlerts.some((a) => a.participantId === participant.id && a.kind === kind && a.account.fp === acct.fp);
  // ¿Otros celulares ya usaron esta cuenta?
  const others = new Map<string, Participant[]>();
  for (const p of db.participants) {
    if (p.phone === participant.phone) continue;
    const used = p.account?.fp === acct.fp || db.payments.some((x) => x.participantId === p.id && x.payerAccount?.fp === acct.fp);
    if (used) others.set(p.phone, [...(others.get(p.phone) ?? []), p]);
  }
  if (others.size > 0 && !exists("cuenta_compartida")) {
    const linked = [...others.values()].map((ps) => {
      const r = reliability(db, ps[0].phone, undefined, false);
      const leftWithPot = ps.some((p) => db.payouts.some((o) => o.participantId === p.id) && db.payments.some((x) => x.participantId === p.id && x.status === "pendiente" && x.installmentNumber >= 1 && x.installmentNumber < tandaOf(db, p).installments + 1 && dueBefore(db, p, x)));
      // El nombre solo si esa persona está en tandas de la misma organizadora:
      // de otra organizadora se comparte la señal (puntualidad, si se fue con la
      // bolsa), nunca el nombre que le dio otra persona.
      const sameOwner = ps.some((p) => ownerOf(db, p.tandaId) === ownerOf(db, tanda.id));
      return { name: sameOwner ? ps[ps.length - 1].name : "Integrante de otra organizadora", tandas: r.tandas, pct: r.pct, level: r.level, leftWithPot };
    });
    db.accountAlerts.push({ id: uid("alr"), tandaId: tanda.id, participantId: participant.id, kind: "cuenta_compartida", account: acct, linked, createdAt: at, status: "pendiente", resolvedAt: null, note: null });
    appendAudit(db, tanda.id, "alerta_cuenta", `Alerta: la cuenta ${acct.bank} ••${acct.last4} con la que pagó ${participant.name} ya se usó con otro celular (${linked.map((l) => l.name).join(", ")})`, { integrante: participant.name, banco: acct.bank, terminacion: acct.last4, tipo: "cuenta_compartida" }, at);
  }
  if (!participant.account) {
    participant.account = acct;
    appendAudit(db, tanda.id, "cuenta_registrada", `Cuenta de ${participant.name} registrada con su primer pago: ${acct.bank} ••${acct.last4}`, { integrante: participant.name, banco: acct.bank, terminacion: acct.last4 }, at);
  } else if (participant.account.fp !== acct.fp && !exists("cuenta_distinta")) {
    db.accountAlerts.push({ id: uid("alr"), tandaId: tanda.id, participantId: participant.id, kind: "cuenta_distinta", account: acct, linked: [], createdAt: at, status: "pendiente", resolvedAt: null, note: null });
    appendAudit(db, tanda.id, "alerta_cuenta", `Alerta: ${participant.name} pagó desde otra cuenta (${acct.bank} ••${acct.last4}); la suya es ${participant.account.bank} ••${participant.account.last4}`, { integrante: participant.name, banco: acct.bank, terminacion: acct.last4, tipo: "cuenta_distinta" }, at);
  }
}
function ownerOf(db: DbShape, tandaId: string): string | null {
  const t = db.tandas.find((x) => x.id === tandaId);
  return db.vendors.find((v) => v.id === t?.vendorId)?.ownerPhone ?? null;
}
function tandaOf(db: DbShape, p: Participant): Tanda { return db.tandas.find((t) => t.id === p.tandaId)!; }
function dueBefore(db: DbShape, p: Participant, x: Payment): boolean {
  const t = tandaOf(db, p);
  const d = new Date(`${t.startDate}T12:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + (x.installmentNumber - 1) * (t.cadence === "semanal" ? 7 : 14));
  return d.toISOString().slice(0, 10) < new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
}
export function pendingAlerts(db: DbShape, participantId: string) {
  return db.accountAlerts.filter((a) => a.participantId === participantId && a.status === "pendiente");
}
