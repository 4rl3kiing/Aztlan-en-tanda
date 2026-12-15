import { NextResponse } from "next/server";
import { getTandaDetail, isOverdue, turnStatuses, uid, updateTandaStatus, withDbLock } from "@/lib/db";
import { appendAudit } from "@/lib/audit";
import { pendingAlerts } from "@/lib/accounts";
import { createReceipt } from "@/lib/receipts";
import { isMockMode } from "@/lib/pey";
import { requireOwnedTanda } from "@/lib/ownership";
import { requireOrganizer } from "@/lib/auth";
import { handle, readJson, requireRate, clientIp, strictInt, HttpError } from "@/lib/http";
const METHODS = ["transferencia", "efectivo", "codi"] as const;
/** Registrar la entrega de la bolsa de un turno completo a quien le toca. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const org = await requireOrganizer(req); if ("denied" in org) return org.denied;
    requireRate(`payout:${clientIp(req)}`, 30, 60_000);
    const { id } = await params;
    const body = await readJson(req, 4096);
    const turn = strictInt(body.turn);
    const method = String(body.method ?? "");
    const reference = String(body.reference ?? "").trim();
    if (!Number.isSafeInteger(turn) || turn < 1 || !(METHODS as readonly string[]).includes(method) || reference.length > 80) {
      throw new HttpError(400, "Turno, forma de entrega (transferencia, efectivo o codi) y referencia de hasta 80 caracteres.");
    }
    const payout = await withDbLock((db) => {
      requireOwnedTanda(db, org.phone, id);
      const detail = getTandaDetail(db, id);
      if (!detail) throw new HttpError(404, "Tanda no encontrada.");
      const status = turnStatuses(db, detail.tanda).find((t) => t.turn === turn);
      if (!status) throw new HttpError(404, "Turno no encontrado.");
      if (!status.complete) throw new HttpError(409, "El turno todavía no está completo: faltan pagos.");
      if (!status.recipientId) throw new HttpError(409, "Este turno no tiene integrante que lo reciba.");
      if (db.payouts.some((o) => o.tandaId === id && o.turn === turn)) throw new HttpError(409, "La bolsa de este turno ya se registró como entregada.");
      // Reglas de cumplimiento: en orden, y solo a quien va al corriente.
      if (turn > 1 && !db.payouts.some((o) => o.tandaId === id && o.turn === turn - 1)) throw new HttpError(409, `Primero registra la entrega del turno #${turn - 1}: las bolsas se entregan en orden.`);
      const recipient = db.participants.find((p) => p.id === status.recipientId)!;
      const theirs = db.payments.filter((p) => p.participantId === recipient.id);
      // Quien recibe el turno T debe tener pagadas todas sus cuotas hasta T,
      // también las de reposición: quien entra de la lista de espera no cobra
      // la bolsa sin haber puesto su parte.
      if (theirs.some((p) => p.status === "pendiente" && p.installmentNumber >= 1 && p.installmentNumber <= turn)) throw new HttpError(409, `${recipient.name} debe sus cuotas hasta el turno #${turn} (incluidas las de reposición): la bolsa se entrega cuando las pague.`);
      if (theirs.some((p) => isOverdue(detail.tanda, p))) throw new HttpError(409, `${recipient.name} tiene cuotas atrasadas: la bolsa se entrega cuando se ponga al corriente.`);
      if (pendingAlerts(db, recipient.id).length) throw new HttpError(409, `Hay una alerta de cuenta sin revisar para ${recipient.name}: autorízala o recházala antes de entregar la bolsa.`);
      if (detail.tanda.guaranteeEnabled && theirs.find((p) => p.installmentNumber === 0)?.status !== "pagado") throw new HttpError(409, `${recipient.name} todavía no deja su garantía: es requisito para recibir la bolsa.`);
      const entry = { id: uid("out"), tandaId: id, turn, participantId: status.recipientId, amount: status.collected, method: method as typeof METHODS[number], reference, deliveredAt: new Date().toISOString() };
      db.payouts.push(entry);
      const audit = appendAudit(db, id, "entrega", `Bolsa del turno #${turn} entregada a ${recipient.name}: $${entry.amount} por ${entry.method}${reference ? ` (ref. ${reference})` : ""}`, { turno: turn, integrante: recipient.name, monto: entry.amount, metodo: entry.method, referencia: reference || null });
      createReceipt(db, {
        kind: "entrega", operationId: entry.id, tandaId: id, participantId: recipient.id, amount: entry.amount,
        concept: `${detail.tanda.groupName} · bolsa del turno #${turn}`, payee: recipient.name, payer: `${detail.tanda.groupName} (organiza ${detail.tanda.organizerName})`,
        paidAt: entry.deliveredAt, method: entry.method, numRef: null, transactionId: null, trackingKey: null, codiQrId: null, payerBank: null, payerLast4: null,
        verifiedBy: "organizadora", mode: isMockMode() ? "demo" : "real", terms: null, audit: { seq: audit.seq, hash: audit.hash }, reference: reference || null,
      });
      updateTandaStatus(db, detail.tanda);
      return entry;
    });
    return NextResponse.json({ payout: { turn: payout.turn, amount: payout.amount, method: payout.method, deliveredAt: payout.deliveredAt } }, { status: 201 });
  });
}
