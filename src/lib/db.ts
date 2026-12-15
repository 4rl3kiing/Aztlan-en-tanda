// Persistencia: PostgreSQL transaccional si DATABASE_URL está configurada;
// JSON local solo como demo explícita (ver lib/config.ts, fail-closed).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import type { Cadence, Conciliation, DbShape, Participant, Payment, Sale, Tanda, TurnStatus, WaitlistEntry } from "./types";
import { mxDate, todayMx } from "./types";
import { assertAppConfiguration, seedDemoEnabled } from "./config";
import { readPostgresState, withPostgresState } from "./postgres";
import { appendAudit } from "./audit";
import { demoClabe, payerAccountFromClabe, recordPayerAccount } from "./accounts";
import { createReceipt } from "./receipts";
import { ownVendor } from "./ownership";

const DB_PATH = process.env.AZTLAN_DB_PATH ?? path.join(process.cwd(), "data", "db.json");
export const uid = (prefix: string) => `${prefix}_${crypto.randomUUID()}`;
export const randomNumRef = (): string => String(crypto.randomInt(1_000_000, 10_000_000));
export function emptyDb(): DbShape {
  return { vendors: [], sales: [], tandas: [], participants: [], payments: [], waitlist: [], processedWebhooks: [], chargeAttempts: [], participantAccounts: [], otpChallenges: [], invitations: [], revokedSessions: [], loginAttempts: [], duplicatePayments: [], payouts: [], auditLog: [], accountAlerts: [], ratings: [], receipts: [], seeded: false };
}
export function normalizeDb(raw: Partial<DbShape>): DbShape {
  const db = { ...emptyDb(), ...raw } as DbShape;
  const collections = ["vendors","sales","tandas","participants","payments","waitlist","processedWebhooks","chargeAttempts","participantAccounts","otpChallenges","invitations","revokedSessions","loginAttempts","duplicatePayments","payouts","auditLog","accountAlerts","ratings","receipts"] as const;
  for (const k of collections) if (!Array.isArray(db[k])) throw new Error("La base local no cumple el esquema esperado. Recuperación manual desde respaldo requerida.");
  const now = Date.now();
  db.revokedSessions = db.revokedSessions.filter((s) => s.expiresAt > Math.floor(now/1000));
  db.loginAttempts = db.loginAttempts.filter((a) => a.resetAt > now).slice(-1000);
  db.otpChallenges = db.otpChallenges.filter((c) => !c.consumedAt && new Date(c.expiresAt).getTime() > now);
  db.invitations = db.invitations.filter((c) => !c.consumedAt && new Date(c.expiresAt).getTime() > now);
  if (db.processedWebhooks.length > 20000) db.processedWebhooks = db.processedWebhooks.slice(-20000);
  // Datos de antes de las cuentas de organizadora: sus puestos y tandas no
  // tienen dueña y nadie los ve. AZTLAN_LEGACY_OWNER_PHONE se los asigna a un
  // celular (una sola vez, al primer guardado).
  const legacy = process.env.AZTLAN_LEGACY_OWNER_PHONE ?? "";
  if (/^\d{10}$/.test(legacy)) for (const v of db.vendors) if (!v.ownerPhone) v.ownerPhone = legacy;
  return db;
}
/** Organizadoras de la demo: cada una entra con su celular y ve solo lo suyo.
 * Rosa organiza la Tanda Familia Hernández (y es integrante de ella), Doña Mary
 * cobra en su puesto del tianguis y Don Chema organiza la de los abarrotes. */
export const DEMO_ORGANIZERS = { rosa: "5512345678", mary: "5511112222", chema: "5530303030" } as const;
/** Datos de demo (solo AZTLAN_SEED_DEMO=1 con PEY_MOCK=1 y APP_URL local).
 * Fechas relativas a hoy para que la demo siempre se vea al día:
 * Tanda Familia Hernández, 8 personas, $500 semanales, empezó hace 3 semanas.
 * Turnos 1 y 2 entregados, turno 3 atrasado (falta Beto), turno 4 vence hoy.
 * Integrante de demo para entrar con celular: Lupe, 5555556677. */
function seed(db: DbShape): DbShape {
  const now = Date.now();
  const iso = (daysAgo: number, hour = 12) => new Date(now - daysAgo * 864e5 + (hour - 12) * 36e5).toISOString();
  const today = todayMx();
  const shift = (days: number) => { const d = new Date(`${today}T12:00:00.000Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
  const vendorId = uid("ven");
  const organizerId = uid("ven");
  const officeId = uid("ven");
  db.vendors.push(
    { id: vendorId, name: "Doña Mary", stallName: "Puesto Doña Mary · Tianguis de Coyoacán", ownerPhone: DEMO_ORGANIZERS.mary, createdAt: iso(30) },
    { id: organizerId, name: "Rosa Hernández", stallName: "Tanda Familia Hernández", ownerPhone: DEMO_ORGANIZERS.rosa, createdAt: iso(30) },
    { id: officeId, name: "Don Chema", stallName: "Tanda Abarrotes La Esquina", ownerPhone: DEMO_ORGANIZERS.chema, createdAt: iso(2) },
  );

  // PARTE 1 — Cobros del día
  const sales: [string, number, boolean, number][] = [
    ["2 kg de jitomate y 3 aguacates", 150, true, 9],
    ["Despensa semanal", 320, false, 10],
    ["Kilo de tortillas y queso fresco", 95, true, 11],
    ["Frutas para agua: piña, sandía, limón", 210, true, 12],
  ];
  sales.forEach(([description, amount, paid, hour], i) => {
    db.sales.push({ id: uid("sal"), vendorId, description, amount, status: paid ? "pagado" : "pendiente", numRef: String(1000001 + i), transactionId: paid ? `mock-pay-seed-sale-${i}` : null, chargeMethod: paid ? "qr" : null, paidAt: paid ? iso(0, hour) : null, createdAt: iso(0, hour - 0.2) });
  });

  // Historial del puesto de Doña Mary: ventas pagadas por CoDi en las últimas
  // semanas, cada calificación ligada a una de esas ventas.
  const history: [number, number, number | null, string | null][] = [
    [44, 120, 5, "Fruta fresquísima y bien despachada."], [41, 85, 5, null], [38, 230, 4, "Buen precio. Pagué con el celular en segundos."],
    [36, 60, 5, "Siempre da el kilo completo."], [33, 140, null, null], [31, 310, 5, "Muy amable, aparta lo mejor para la semana."],
    [29, 95, 4, null], [27, 175, 5, "Los aguacates, perfectos para el mismo día."], [24, 50, null, null], [22, 260, 5, null],
    [20, 115, 3, "Tardó un poco porque había fila, pero todo bien."], [17, 90, 5, "Ya no traigo efectivo y aquí sí aceptan CoDi."],
    [15, 205, 5, null], [12, 70, 4, null], [10, 145, 5, "Precios justos y la fruta dura toda la semana."], [8, 330, 5, null],
    [6, 80, null, null], [4, 190, 5, "La mejor del tianguis de Coyoacán."], [3, 65, 4, null], [2, 240, 5, null],
  ];
  history.forEach(([daysAgo, amount, stars, comment], i) => {
    const saleId = uid("sal");
    db.sales.push({ id: saleId, vendorId, description: ["Fruta y verdura", "Frutas de temporada", "Verdura para la semana"][i % 3], amount, status: "pagado", numRef: String(1100001 + i), transactionId: `mock-pay-seed-hist-${i}`, chargeMethod: "qr", paidAt: iso(daysAgo, 10 + (i % 6)), createdAt: iso(daysAgo, 10 + (i % 6)) });
    if (stars) db.ratings.push({ id: uid("rat"), vendorId, saleId, stars: stars as 1 | 2 | 3 | 4 | 5, comment, createdAt: iso(daysAgo, 12 + (i % 6)) });
  });

  // PARTE 2 — Tandas. Los eventos se anotan en orden cronológico en la bitácora.
  type Ev = { at: string; tandaId: string; type: string; summary: string; data: Record<string, string | number | boolean | null> };
  const events: Ev[] = [];
  const ev = (at: string, tandaId: string, type: string, summary: string, data: Ev["data"] = {}) => events.push({ at, tandaId, type, summary, data });
  /** Crea una tanda con sus integrantes. pagos[i] = cuotas pagadas; tarde[i] = cuotas pagadas con días de retraso. */
  function makeTanda(o: { groupName: string; organizer: string; vendor: string; amount: number; n: number; cadence: "semanal" | "quincenal"; startShift: number; guarantee: boolean; members: { name: string; phone: string; paid: number[]; late?: Record<number, number>; terms?: boolean; guaranteePaid?: boolean }[]; payouts: number }) {
    const step = o.cadence === "semanal" ? 7 : 14;
    const startDaysAgo = -o.startShift;
    const t: Tanda = { id: uid("tnd"), kind: "familiar", vendorId: o.vendor, productId: null, groupName: o.groupName, organizerName: o.organizer, totalAmount: o.amount, installments: o.n, installmentAmount: o.amount, cadence: o.cadence, stock: o.n, startDate: shift(o.startShift), status: "abierta", createdAt: iso(startDaysAgo + 4), guaranteeEnabled: o.guarantee };
    db.tandas.push(t);
    ev(iso(startDaysAgo + 4, 9), t.id, "tanda_creada", `Tanda creada: ${o.n} integrantes, $${o.amount} ${o.cadence}${o.guarantee ? ", con garantía de una cuota" : ""}`, { integrantes: o.n, cuota: o.amount, cadencia: o.cadence, garantia: o.guarantee, inicio: t.startDate });
    const ids: string[] = [];
    o.members.forEach((m, idx) => {
      const accepted = m.terms !== false;
      const part: Participant = { id: uid("par"), tandaId: t.id, name: m.name, phone: m.phone, turnOrder: idx + 1, status: "activo", joinedAt: iso(startDaysAgo + 3), termsAcceptedAt: accepted ? iso(startDaysAgo + 3, 11 + idx) : null, termsHash: null };
      part.termsHash = accepted ? termsHashFor(t, part.turnOrder) : null;
      ids.push(part.id); db.participants.push(part);
      ev(iso(startDaysAgo + 3, 10), t.id, "alta", `${m.name} entró a la tanda en el turno #${idx + 1} con invitación verificada por SMS`, { integrante: m.name, turno: idx + 1, via: "invitacion" });
      if (accepted) ev(part.termsAcceptedAt!, t.id, "acuerdo_aceptado", `${m.name} aceptó el acuerdo de la tanda (turno #${idx + 1})`, { integrante: m.name, turno: idx + 1, huella: part.termsHash!.slice(0, 16) });
      if (o.guarantee) {
        const gPaid = m.guaranteePaid !== false;
        const gAt = iso(startDaysAgo + 1, 10 + idx);
        db.payments.push({ id: uid("pay"), tandaId: t.id, participantId: part.id, installmentNumber: 0, amount: o.amount, status: gPaid ? "pagado" : "pendiente", numRef: randomNumRef(), transactionId: gPaid ? `mock-pay-seed-g-${t.id.slice(-4)}-${idx}` : null, chargeMethod: gPaid ? "push" : null, paidAt: gPaid ? gAt : null, createdAt: iso(startDaysAgo + 3), guaranteeUsedAt: null });
        if (gPaid) ev(gAt, t.id, "garantia_depositada", `${m.name} pagó su garantía de $${o.amount} por CoDi`, { integrante: m.name, cuota: 0, monto: o.amount, metodo: "push" });
      }
      for (let k = 1; k <= o.n; k++) {
        const paid = m.paid.includes(k);
        const due = startDaysAgo - (k - 1) * step;
        const at = iso(due + 1 - (m.late?.[k] ?? 0), 10 + idx);
        db.payments.push({ id: uid("pay"), tandaId: t.id, participantId: part.id, installmentNumber: k, amount: o.amount, status: paid ? "pagado" : "pendiente", numRef: randomNumRef(), transactionId: paid ? `mock-pay-seed-${t.id.slice(-4)}-${idx}-${k}` : null, chargeMethod: paid ? (idx % 2 ? "push" : "qr") : null, paidAt: paid ? at : null, createdAt: iso(startDaysAgo + 3) });
        if (paid) ev(at, t.id, "pago", `${m.name} pagó su cuota ${k} de $${o.amount} por CoDi`, { integrante: m.name, cuota: k, monto: o.amount, metodo: idx % 2 ? "push" : "qr" });
      }
      if (m.paid.length >= o.n) part.status = "completado";
    });
    for (let k = 1; k <= o.payouts; k++) {
      const at = iso(startDaysAgo - (k - 1) * step - 1, 18);
      const ref = `SPEI ${8800 + k * 37}`;
      db.payouts.push({ id: uid("out"), tandaId: t.id, turn: k, participantId: ids[k - 1], amount: o.amount * o.n, method: "transferencia", reference: ref, deliveredAt: at });
      ev(at, t.id, "entrega", `Bolsa del turno #${k} entregada a ${o.members[k - 1].name}: $${o.amount * o.n} por transferencia (ref. ${ref})`, { turno: k, integrante: o.members[k - 1].name, monto: o.amount * o.n, metodo: "transferencia", referencia: ref });
    }
    return { tanda: t, ids };
  }

  // Tanda anterior, sin garantía: Beto recibió el turno 2 y dejó de pagar
  // (el caso clásico de estafa). Su historial queda ligado a su cuenta.
  const past = makeTanda({ groupName: "Tanda Navidad 2025", organizer: "Rosa Hernández", vendor: organizerId, amount: 300, n: 4, cadence: "semanal", startShift: -120, guarantee: false, payouts: 2, members: [
    { name: "Rosa Hernández", phone: "5512345678", paid: [1, 2, 3, 4] },
    { name: "Beto Ramírez", phone: "5544445566", paid: [1, 2], late: { 2: 3 } },
    { name: "Luis Hernández", phone: "5522223344", paid: [1, 2, 3, 4] },
    { name: "Ana Torres", phone: "5533334455", paid: [1, 2, 3, 4] },
  ] });
  past.tanda.status = "llena";

  // Tanda Familia Hernández: 8 personas, $500 semanales, empezó hace 3 semanas.
  const fam = makeTanda({ groupName: "Tanda Familia Hernández", organizer: "Rosa Hernández", vendor: organizerId, amount: 500, n: 8, cadence: "semanal", startShift: -21, guarantee: true, payouts: 2, members: [
    { name: "Rosa Hernández", phone: "5512345678", paid: [1, 2, 3, 4] },
    { name: "Luis Hernández", phone: "5522223344", paid: [1, 2, 3, 4] },
    { name: "Ana Torres", phone: "5533334455", paid: [1, 2, 3, 4] },
    { name: "Beto Ramírez", phone: "5544445566", paid: [1, 2], late: { 2: 2 } },
    { name: "Lupe Hernández", phone: "5555556677", paid: [1, 2, 3], terms: false },
    { name: "Toño Gómez", phone: "5566667788", paid: [1, 2, 3] },
    { name: "Mari Sánchez", phone: "5577778899", paid: [1, 2, 3, 4] },
    { name: "Paco Hernández", phone: "5588889900", paid: [1, 2, 3] },
  ] });
  fam.tanda.status = "llena";
  db.waitlist.push({ id: uid("wai"), tandaId: fam.tanda.id, name: "Carmen Ruiz", phone: "5599990011", position: 1, createdAt: iso(5) });

  // Segunda tanda, recién creada y abierta (para mostrar invitaciones).
  const abarrotes = makeTanda({ groupName: "Tanda Abarrotes La Esquina", organizer: "Don Chema", vendor: officeId, amount: 1000, n: 6, cadence: "quincenal", startShift: 7, guarantee: true, payouts: 0, members: [
    { name: "José María López", phone: "5510101010", paid: [], guaranteePaid: false },
    { name: "Claudia Pérez", phone: "5520202020", paid: [], guaranteePaid: false },
    { name: "Roberto Ramírez", phone: "5546464646", paid: [], guaranteePaid: false },
  ] });

  // Cada pago de la demo llega desde la cuenta (ficticia) de quien paga.
  for (const pay of db.payments) {
    if (pay.status !== "pagado") continue;
    const part = db.participants.find((x) => x.id === pay.participantId);
    if (!part) continue;
    pay.payerAccount = payerAccountFromClabe(demoClabe(part.phone));
    if (pay.payerAccount && !part.account) part.account = pay.payerAccount;
  }
  events.sort((a, b) => a.at.localeCompare(b.at)).forEach((e) => appendAudit(db, e.tandaId, e.type, e.summary, e.data, e.at));

  // Alertas de la demo (los eventos más recientes):
  // 1) Paco pagó su cuota 4 desde la cuenta de un familiar.
  const paco = db.participants.find((x) => x.tandaId === fam.tanda.id && x.name === "Paco Hernández")!;
  const paco4 = db.payments.find((x) => x.participantId === paco.id && x.installmentNumber === 4)!;
  Object.assign(paco4, { status: "pagado", paidAt: iso(0.6, 10), transactionId: "mock-pay-seed-paco-4", chargeMethod: "push" });
  appendAudit(db, fam.tanda.id, "pago", "Paco Hernández pagó su cuota 4 de $500 por CoDi", { integrante: "Paco Hernández", cuota: 4, monto: 500, metodo: "push" }, iso(0.6, 10));
  recordPayerAccount(db, fam.tanda, paco, paco4, payerAccountFromClabe(demoClabe("familiar:5588889900"))!, iso(0.6, 10));
  // 2) "Roberto Ramírez" (otro chip) deja su garantía desde la cuenta de Beto,
  //    que recibió la bolsa en la Tanda Navidad 2025 y dejó de pagar.
  const roberto = db.participants.find((x) => x.tandaId === abarrotes.tanda.id && x.name === "Roberto Ramírez")!;
  const robertoG = db.payments.find((x) => x.participantId === roberto.id && x.installmentNumber === 0)!;
  Object.assign(robertoG, { status: "pagado", paidAt: iso(0.3, 11), transactionId: "mock-pay-seed-roberto-g", chargeMethod: "qr" });
  appendAudit(db, abarrotes.tanda.id, "garantia_depositada", "Roberto Ramírez pagó su garantía de $1000 por CoDi", { integrante: "Roberto Ramírez", cuota: 0, monto: 1000, metodo: "qr" }, iso(0.3, 11));
  recordPayerAccount(db, abarrotes.tanda, roberto, robertoG, payerAccountFromClabe(demoClabe("5544445566"))!, iso(0.3, 11));

  // Comprobantes de todo lo pagado y entregado en la demo, ligados a su registro de la bitácora.
  const track = (seed: string) => `CODIDEMO${crypto.createHash("sha256").update(seed).digest("hex").replace(/\D/g, "").padEnd(10, "7").slice(0, 10)}`;
  for (const sale of db.sales.filter((x) => x.status === "pagado" && x.paidAt)) {
    const v = db.vendors.find((x) => x.id === sale.vendorId);
    createReceipt(db, { kind: "cobro", operationId: sale.id, tandaId: null, participantId: null, amount: sale.amount, concept: sale.description, payee: v ? `${v.stallName} (${v.name})` : "Puesto", payer: null, paidAt: sale.paidAt!, method: "qr", numRef: sale.numRef, transactionId: sale.transactionId, trackingKey: track(sale.id), codiQrId: null, payerBank: null, payerLast4: null, verifiedBy: "demo", mode: "demo", terms: null, audit: null, reference: null }, sale.paidAt!);
  }
  for (const pay of db.payments.filter((x) => x.status === "pagado" && x.paidAt)) {
    const part = db.participants.find((x) => x.id === pay.participantId)!;
    const t = db.tandas.find((x) => x.id === pay.tandaId)!;
    const entry = db.auditLog.find((e) => e.tandaId === t.id && (e.type === "pago" || e.type === "garantia_depositada") && e.data.integrante === part.name && e.data.cuota === pay.installmentNumber);
    const label = pay.installmentNumber === 0 ? "garantía" : `cuota ${pay.installmentNumber} de ${t.installments}`;
    createReceipt(db, { kind: "cuota", operationId: pay.id, tandaId: t.id, participantId: part.id, amount: pay.amount, concept: `${t.groupName} · ${label}`, payee: `${t.groupName} (organiza ${t.organizerName})`, payer: part.name, paidAt: pay.paidAt!, method: pay.chargeMethod ?? "qr", numRef: pay.numRef, transactionId: pay.transactionId, trackingKey: track(pay.id), codiQrId: null, payerBank: pay.payerAccount?.bank ?? null, payerLast4: pay.payerAccount?.last4 ?? null, verifiedBy: "demo", mode: "demo", terms: part.termsAcceptedAt && part.termsHash && part.termsAcceptedAt <= pay.paidAt! ? { hash: part.termsHash, acceptedAt: part.termsAcceptedAt } : null, audit: entry ? { seq: entry.seq, hash: entry.hash } : null, reference: null }, pay.paidAt!);
  }
  for (const out of db.payouts) {
    const t = db.tandas.find((x) => x.id === out.tandaId)!;
    const part = db.participants.find((x) => x.id === out.participantId)!;
    const entry = db.auditLog.find((e) => e.tandaId === t.id && e.type === "entrega" && e.data.turno === out.turn);
    createReceipt(db, { kind: "entrega", operationId: out.id, tandaId: t.id, participantId: part.id, amount: out.amount, concept: `${t.groupName} · bolsa del turno #${out.turn}`, payee: part.name, payer: `${t.groupName} (organiza ${t.organizerName})`, paidAt: out.deliveredAt, method: out.method, numRef: null, transactionId: null, trackingKey: null, codiQrId: null, payerBank: null, payerLast4: null, verifiedBy: "organizadora", mode: "demo", terms: null, audit: entry ? { seq: entry.seq, hash: entry.hash } : null, reference: out.reference }, out.deliveredAt);
  }
  db.seeded = true;
  return db;
}


export function loadDb(): DbShape {
  assertAppConfiguration();
  if (process.env.DATABASE_URL) throw new Error("Usa readDb()/withDbLock() con PostgreSQL.");
  if (!fs.existsSync(DB_PATH)) {
    const db = seedDemoEnabled() ? seed(emptyDb()) : emptyDb();
    saveDb(db); return db;
  }
  const raw = JSON.parse(fs.readFileSync(DB_PATH, "utf-8")) as Partial<DbShape>;
  return normalizeDb(raw);
}
export async function readDb(): Promise<DbShape> {
  assertAppConfiguration();
  if (process.env.DATABASE_URL) return normalizeDb(await readPostgresState());
  return loadDb();
}
export function saveDb(db: DbShape): void {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true, mode: 0o700 });
  const tempPath = `${DB_PATH}.${crypto.randomUUID()}.tmp`;
  const fd = fs.openSync(tempPath, "wx", 0o600);
  try { fs.writeFileSync(fd, JSON.stringify(db), "utf-8"); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tempPath, DB_PATH);
}
/**
 * Mutación transaccional. Con DATABASE_URL: transacción PostgreSQL con
 * SELECT ... FOR UPDATE. Sin ella (solo demo JSON permitida): lock de
 * directorio con token de dueño y heartbeat; solo el dueño puede liberarlo
 * y un lock solo se considera abandonado si su heartbeat venció.
 * La operación NO debe hacer llamadas HTTP externas dentro del lock.
 */
export async function withDbLock<T>(operation: (db: DbShape) => Promise<T> | T): Promise<T> {
  assertAppConfiguration();
  // Misma poda que el modo JSON (códigos vencidos, sesiones revocadas
  // caducadas, intentos de login viejos) para que el estado no crezca sin fin.
  if (process.env.DATABASE_URL) return withPostgresState((db) => { Object.assign(db, normalizeDb(db)); return operation(db); });
  const lockPath = `${DB_PATH}.lock`;
  const ownerPath = path.join(lockPath, "owner");
  const token = crypto.randomUUID();
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true, mode: 0o700 });
  const deadline = Date.now() + 30_000;
  let acquired = false;
  while (Date.now() < deadline) {
    try {
      fs.mkdirSync(lockPath, { mode: 0o700 });
      fs.writeFileSync(ownerPath, JSON.stringify({ pid: process.pid, token, at: Date.now() }), { mode: 0o600 });
      acquired = true; break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      try {
        const owner = JSON.parse(fs.readFileSync(ownerPath, "utf8")) as { at?: number };
        if (!owner.at || Date.now() - owner.at > 30_000) {
          // Reclamar solo si sigue vencido al releer (evita robar un lock vivo).
          const again = JSON.parse(fs.readFileSync(ownerPath, "utf8")) as { at?: number; token?: string };
          if (!again.at || Date.now() - again.at > 30_000) fs.rmSync(lockPath, { recursive: true, force: true });
          continue;
        }
      } catch { /* dueño escribiendo: esperar */ }
      await new Promise((r) => setTimeout(r, 50 + crypto.randomInt(0, 50)));
    }
  }
  if (!acquired) throw new Error("La base está ocupada; vuelve a intentarlo.");
  const heartbeat = setInterval(() => {
    try {
      const owner = JSON.parse(fs.readFileSync(ownerPath, "utf8")) as { token?: string };
      if (owner.token === token) fs.writeFileSync(ownerPath, JSON.stringify({ pid: process.pid, token, at: Date.now() }), { mode: 0o600 });
    } catch { /* lock perdido: la liberación verificará el token */ }
  }, 5_000);
  heartbeat.unref?.();
  try {
    const current = loadDb();
    const result = await operation(current);
    saveDb(current);
    return result;
  } finally {
    clearInterval(heartbeat);
    try {
      const owner = JSON.parse(fs.readFileSync(ownerPath, "utf8")) as { token?: string };
      if (owner.token === token) fs.rmSync(lockPath, { recursive: true, force: true });
    } catch { /* ya no es nuestro: no borrar el lock de otro proceso */ }
  }
}

// ---- PARTE 1: Cobros ----

export function createSale(
  db: DbShape,
  input: {
    ownerPhone: string;
    vendorName: string;
    stallName: string;
    description: string;
    amount: number;
  },
): Sale {
  const now = new Date().toISOString();
  const vendor = ownVendor(db, input.ownerPhone, input.vendorName, input.stallName, () => uid("ven"));
  const sale: Sale = {
    id: uid("sal"),
    vendorId: vendor.id,
    description: input.description,
    amount: input.amount,
    status: "pendiente",
    numRef: randomNumRef(),
    transactionId: null,
    paidAt: null,
    createdAt: now,
  };
  db.sales.push(sale);
  return sale;
}

/** Conciliación del día: cobros creados ese día, pagados vs. pendientes. */
export function conciliationFor(db: DbShape, date: string, vendorIds: Set<string>): Conciliation {
  const daySales = db.sales.filter(
    (s) => vendorIds.has(s.vendorId) && mxDate(s.createdAt) === date,
  );
  const paid = daySales.filter((s) => s.status === "pagado");
  const pending = daySales.filter((s) => s.status === "pendiente");
  return {
    date,
    sales: daySales.length,
    paid: paid.length,
    pending: pending.length,
    totalPaid: paid.reduce((a, s) => a + s.amount, 0),
    totalPending: pending.reduce((a, s) => a + s.amount, 0),
  };
}

export { todayMx };

// ---- PARTE 2: Tandas familiares ----

export function getTandaDetail(db: DbShape, tandaId: string) {
  const tanda = db.tandas.find((t) => t.id === tandaId);
  if (!tanda) return null;
  const vendor = db.vendors.find((v) => v.id === tanda.vendorId) ?? null;
  const participants = db.participants
    .filter((p) => p.tandaId === tandaId)
    .sort((a, b) => a.turnOrder - b.turnOrder);
  const payments = db.payments.filter((p) => p.tandaId === tandaId);
  const waitlist = db.waitlist
    .filter((w) => w.tandaId === tandaId)
    .sort((a, b) => a.position - b.position);
  return {
    tanda,
    vendor,
    participants,
    payments,
    waitlist,
    turns: turnStatuses(db, tanda),
  };
}

export function activeParticipantCount(db: DbShape, tandaId: string): number {
  return db.participants.filter(
    (p) => p.tandaId === tandaId && p.status !== "abandonado",
  ).length;
}

export function paidCount(db: DbShape, participantId: string): number {
  return db.payments.filter(
    (p) => p.participantId === participantId && p.status === "pagado" && p.installmentNumber >= 1,
  ).length;
}

/** Fecha límite (YYYY-MM-DD) de las cuotas del turno: inicio + (turno-1) x 7 o 14 días. */
export function turnDueDate(tanda: Tanda, turn: number): string {
  if (turn === 0) return tanda.startDate; // la garantía se paga antes del primer turno
  const d = new Date(`${tanda.startDate}T12:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + (turn - 1) * (tanda.cadence === "semanal" ? 7 : 14));
  return d.toISOString().slice(0, 10);
}
/** Cuota atrasada: pendiente y su fecha límite ya pasó (las de reposición se
 * cobran primero pero no cuentan como atraso). */
export function isOverdue(tanda: Tanda, payment: Payment, today = todayMx()): boolean {
  // La garantía (cuota 0) no cuenta como atraso: se exige antes de recibir la bolsa.
  return payment.status === "pendiente" && !payment.catchUp && payment.installmentNumber >= 1 && turnDueDate(tanda, payment.installmentNumber) < today;
}

/** Texto exacto del acuerdo que acepta cada integrante: lo que paga, cuándo
 * recibe y qué pasa si se atrasa o sale. Su SHA-256 queda guardado. */
export function termsText(tanda: Tanda, turnOrder: number): string {
  const pot = tanda.installmentAmount * tanda.installments;
  const lines = [
    `Acuerdo de la ${tanda.groupName}, organizada por ${tanda.organizerName}.`,
    `1. Pagaré ${tanda.installments} cuotas de $${tanda.installmentAmount} MXN, ${tanda.cadence === "semanal" ? "cada semana" : "cada 15 días"}, a partir del ${tanda.startDate}, cada una a más tardar en la fecha límite de su turno.`,
    `2. Recibiré la bolsa de $${pot} MXN en el turno #${turnOrder} (${turnDueDate(tanda, turnOrder)}), siempre que esté al corriente con mis cuotas.`,
    `3. Las bolsas se entregan en orden y solo a quien va al corriente.`,
    tanda.guaranteeEnabled
      ? `4. Dejo una garantía de $${tanda.installmentAmount} MXN antes del primer turno. Si me atraso, se usa para cubrir mi cuota; si cumplo, se me devuelve al completar mis cuotas.`
      : `4. Esta tanda no pide garantía.`,
    `5. Si salgo antes de recibir mi turno, se me devuelve lo que pagué cuando alguien de la lista de espera ocupe mi lugar. Si ya recibí la bolsa, no puedo salir y debo terminar de pagar.`,
    `6. Todos mis pagos se hacen por CoDi y quedan registrados en la bitácora de la tanda.`,
  ];
  return lines.join("\n");
}
export function termsHashFor(tanda: Tanda, turnOrder: number): string {
  return crypto.createHash("sha256").update(termsText(tanda, turnOrder)).digest("hex");
}

/** Puntualidad de un celular en todas las tandas: cuotas pagadas a tiempo,
 * tarde, atrasadas hoy y garantías usadas. Solo la ve la organizadora. */
/** Integrante que aceptó el acuerdo de su tanda con su sesión verificada por SMS. */
export const consented = (p: Participant): boolean => !!p.termsAcceptedAt;
/** Celulares ligados a uno por compartir una cuenta bancaria (huella), incluido él mismo. */
export function linkedPhones(db: DbShape, phone: string): Set<string> {
  const fpsOf = (ph: string) => {
    const fps = new Set<string>();
    for (const p of db.participants.filter((x) => x.phone === ph && consented(x))) {
      if (p.account) fps.add(p.account.fp);
      for (const pay of db.payments) if (pay.participantId === p.id && pay.payerAccount) fps.add(pay.payerAccount.fp);
    }
    return fps;
  };
  const mineFps = fpsOf(phone);
  const phones = new Set([phone]);
  if (mineFps.size === 0) return phones;
  for (const p of db.participants) {
    if (phones.has(p.phone) || !consented(p)) continue;
    const theirs = fpsOf(p.phone);
    for (const fp of theirs) if (mineFps.has(fp)) { phones.add(p.phone); break; }
  }
  return phones;
}

export function reliability(db: DbShape, phone: string, today = todayMx(), merge = true) {
  // Con merge, el historial incluye a los celulares que comparten cuenta: cambiar
  // de chip no borra un mal historial.
  const phones = merge ? linkedPhones(db, phone) : new Set([phone]);
  // Solo cuentan las tandas que esa persona aceptó con su celular verificado:
  // con cuentas abiertas al público, nadie puede inventarle a otro un mal
  // historial agregándolo sin su permiso a una tanda falsa.
  const mine = db.participants.filter((p) => phones.has(p.phone) && consented(p));
  let onTime = 0, late = 0, overdueNow = 0, guaranteesUsed = 0, completed = 0;
  for (const p of mine) {
    const tanda = db.tandas.find((t) => t.id === p.tandaId);
    if (!tanda) continue;
    if (p.status === "completado") completed++;
    for (const pay of db.payments.filter((x) => x.participantId === p.id && x.installmentNumber >= 1 && !x.catchUp)) {
      const due = turnDueDate(tanda, pay.installmentNumber);
      if (pay.coveredByGuarantee) { guaranteesUsed++; late++; continue; }
      if (pay.status === "pagado" && pay.paidAt) { if (mxDate(pay.paidAt) <= due) onTime++; else late++; }
      else if (p.status === "activo" && pay.status === "pendiente" && due < today) overdueNow++;
    }
  }
  const total = onTime + late + overdueNow;
  const pct = total ? Math.round((onTime / total) * 100) : null;
  const level = total === 0 ? "nuevo" : pct! >= 90 && overdueNow === 0 ? "puntual" : pct! >= 70 ? "regular" : "riesgo";
  return { tandas: mine.length, completed, onTime, late, overdueNow, guaranteesUsed, pct, level, linkedPhones: phones.size - 1 };
}

/** Estado de cada turno: quién recibe, cuántos pagaron, si está completo. */
export function turnStatuses(db: DbShape, tanda: Tanda): TurnStatus[] {
  const active = db.participants.filter(
    (p) => p.tandaId === tanda.id && p.status !== "abandonado",
  );
  const result: TurnStatus[] = [];
  let currentFound = false;
  for (let turn = 1; turn <= tanda.installments; turn++) {
    const recipient =
      active.find((p) => p.turnOrder === turn) ?? null;
    const turnPayments = db.payments.filter(
      (p) =>
        p.tandaId === tanda.id &&
        p.installmentNumber === turn &&
        active.some((a) => a.id === p.participantId),
    );
    const paidCountForTurn = turnPayments.filter((p) => p.status === "pagado").length;
    // Una cuota de reposición (catchUp) se debe, pero no reabre un turno
    // que ya se había cerrado antes de que el integrante entrara.
    const settled = turnPayments.filter((p) => p.status === "pagado" || p.catchUp).length;
    const complete =
      active.length > 0 && settled >= active.length;
    const isCurrent = !complete && !currentFound;
    if (isCurrent) currentFound = true;
    const collected = turnPayments.filter((p) => p.status === "pagado" && p.paidAt).reduce((sum, p) => sum + p.amount, 0);
    const payout = (db.payouts ?? []).find((o) => o.tandaId === tanda.id && o.turn === turn) ?? null;
    result.push({
      dueDate: turnDueDate(tanda, turn),
      collected,
      payout: payout ? { id: payout.id, amount: payout.amount, method: payout.method, reference: payout.reference, deliveredAt: payout.deliveredAt } : null,
      turn,
      recipientName: recipient?.name ?? null,
      recipientId: recipient?.id ?? null,
      paidCount: paidCountForTurn,
      memberCount: active.length,
      complete,
      isCurrent,
    });
  }
  return result;
}

export function createParticipantWithPayments(
  db: DbShape,
  tanda: Tanda,
  name: string,
  phone: string,
  turnOrderOverride?: number,
): Participant {
  const now = new Date().toISOString();
  const occupied = new Set(db.participants.filter((p) => p.tandaId === tanda.id && p.status !== "abandonado").map((p) => p.turnOrder));
  let freeTurn = 1; while (occupied.has(freeTurn)) freeTurn++;
  const turnOrder = turnOrderOverride ?? freeTurn;
  if (turnOrder < 1 || turnOrder > tanda.installments) throw new Error("No hay un turno libre dentro de la rotación.");
  const completedTurns = new Set(turnStatuses(db, tanda).filter((t) => t.complete).map((t) => t.turn));
  const participant: Participant = {
    id: uid("par"),
    tandaId: tanda.id,
    name,
    phone,
    turnOrder,
    status: "activo",
    joinedAt: now,
  };
  db.participants.push(participant);
  if (tanda.guaranteeEnabled) {
    db.payments.push({ id: uid("pay"), tandaId: tanda.id, participantId: participant.id, installmentNumber: 0, amount: tanda.installmentAmount, status: "pendiente", numRef: randomNumRef(), transactionId: null, paidAt: null, createdAt: now, guaranteeUsedAt: null });
  }
  for (let n = 1; n <= tanda.installments; n++) {
    const payment: Payment = {
      id: uid("pay"),
      tandaId: tanda.id,
      participantId: participant.id,
      installmentNumber: n,
      amount: tanda.installmentAmount,
      // Turnos ya cerrados antes de incorporarse: el nuevo integrante los
      // DEBE (cuota de reposición) para no recibir la bolsa completa pagando
      // menos que los demás. Quedan pendientes con catchUp para no
      // "descompletar" la rotación (N7) y se cobran primero.
      status: "pendiente",
      ...(completedTurns.has(n) ? { catchUp: true } : {}),
      numRef: randomNumRef(),
      transactionId: null,
      paidAt: null,
      createdAt: now,
    };
    db.payments.push(payment);
  }
  updateTandaStatus(db, tanda);
  return participant;
}

/**
 * Abandono: marca al participante como abandonado, libera su lugar y
 * promueve al primero de la lista de espera (si hay) a participante activo,
 * heredando el lugar en la rotación (turnOrder) del que se fue.
 * Devuelve el participante promovido, o null si no había nadie en espera.
 */
export function abandonAndPromote(
  db: DbShape,
  tanda: Tanda,
  participantId: string,
): Participant | null {
  const participant = db.participants.find((p) => p.id === participantId && p.tandaId === tanda.id);
  if (!participant || participant.status !== "activo") return null;
  const ownTurn = turnStatuses(db, tanda).find((t) => t.turn === participant.turnOrder);
  if (ownTurn?.complete) return null; // ya recibió su turno: no puede abandonar
  const freedTurnOrder = participant.turnOrder;
  participant.status = "abandonado";
  // Lo que ya pagó con dinero real se le debe devolver; las cuotas de
  // reposición del integrante que entra cubren ese reembolso.
  participant.refundOwed = db.payments
    // La cuota cubierta con la garantía no salió de su bolsillo: ya está
    // contada como garantía y no se devuelve dos veces.
    .filter((p) => p.participantId === participant.id && p.status === "pagado" && p.paidAt && !p.coveredByGuarantee)
    .reduce((sum, p) => sum + p.amount, 0);
  cancelActiveAttempts(db, participant.id);
  appendAudit(db, tanda.id, "baja", `${participant.name} salió de la tanda (turno #${freedTurnOrder}); reembolso registrado: $${participant.refundOwed}`, { integrante: participant.name, turno: freedTurnOrder, reembolso: participant.refundOwed });
  const next = db.waitlist
    .filter((w) => w.tandaId === tanda.id)
    .sort((a, b) => a.position - b.position)[0];
  if (!next) { updateTandaStatus(db, tanda); return null; }
  db.waitlist = db.waitlist.filter((w) => w.id !== next.id);
  db.waitlist
    .filter((w) => w.tandaId === tanda.id)
    .sort((a, b) => a.position - b.position)
    .forEach((w, i) => {
      w.position = i + 1;
    });
  const promoted = createParticipantWithPayments(
    db,
    tanda,
    next.name,
    next.phone,
    freedTurnOrder,
  );
  appendAudit(db, tanda.id, "promocion", `${promoted.name} entra desde la lista de espera al turno #${freedTurnOrder}`, { integrante: promoted.name, turno: freedTurnOrder });
  updateTandaStatus(db, tanda);
  return promoted;
}

/** Estado de la tanda según cupo y rotación: "cerrada" cuando todos los
 * turnos están completos y su bolsa entregada, "llena" con el cupo ocupado, "abierta" si hay lugar. */
export function updateTandaStatus(db: DbShape, tanda: Tanda): void {
  const turns = turnStatuses(db, tanda);
  const active = activeParticipantCount(db, tanda.id);
  if (active >= tanda.installments && turns.length > 0 && turns.every((t) => t.complete && t.payout)) tanda.status = "cerrada";
  else if (tanda.status !== "cerrada") tanda.status = active >= tanda.stock ? "llena" : "abierta";
}

/** Cancela los intentos de cobro en curso de un integrante que abandona.
 * Si el banco igual confirma uno después, el webhook lo suma al reembolso. */
export function cancelActiveAttempts(db: DbShape, participantId: string): void {
  for (const a of db.chargeAttempts) {
    if (a.participantId === participantId && (a.status === "reservado" || a.status === "pendiente")) a.status = "cancelado";
  }
  for (const p of db.payments) {
    if (p.participantId === participantId && p.status === "pendiente") p.activeAttemptId = null;
  }
}

export function addToWaitlist(
  db: DbShape,
  tandaId: string,
  name: string,
  phone: string,
): WaitlistEntry {
  const position =
    db.waitlist.filter((w) => w.tandaId === tandaId).length + 1;
  const entry: WaitlistEntry = {
    id: uid("wai"),
    tandaId,
    name,
    phone,
    position,
    createdAt: new Date().toISOString(),
  };
  db.waitlist.push(entry);
  return entry;
}

export function createTanda(
  db: DbShape,
  input: {
    ownerPhone: string;
    organizerName: string;
    groupName: string;
    amountPerTurn: number;
    members: number;
    cadence: Cadence;
    startDate: string;
    guarantee?: boolean;
  },
): Tanda {
  const now = new Date().toISOString();
  const vendor = ownVendor(db, input.ownerPhone, input.organizerName, input.groupName, () => uid("ven"));
  const tanda: Tanda = {
    id: uid("tnd"),
    kind: "familiar",
    vendorId: vendor.id,
    productId: null,
    groupName: input.groupName,
    organizerName: input.organizerName,
    totalAmount: input.amountPerTurn,
    installments: input.members,
    installmentAmount: input.amountPerTurn,
    cadence: input.cadence,
    stock: input.members,
    startDate: input.startDate,
    status: "abierta",
    createdAt: now,
    guaranteeEnabled: !!input.guarantee,
  };
  db.tandas.push(tanda);
  appendAudit(db, tanda.id, "tanda_creada", `Tanda creada: ${input.members} integrantes, $${input.amountPerTurn} ${input.cadence}${input.guarantee ? ", con garantía de una cuota" : ""}`, { integrantes: input.members, cuota: input.amountPerTurn, cadencia: input.cadence, garantia: !!input.guarantee, inicio: input.startDate });
  return tanda;
}
