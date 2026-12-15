import type { Actor } from "./auth";
import type { ChargeAttempt, DbShape } from "./types";
import { HttpError } from "./http";
import { ownsSale, ownsTanda } from "./ownership";

/** La organizadora ve los intentos de sus cobros y de sus tandas; un
 * participante, solo los de sus propias cuotas. Lo ajeno responde 404. */
export function findAccessibleAttempt(db: DbShape, actor: Actor, attemptId: string): ChargeAttempt {
  const attempt = db.chargeAttempts.find((a) => a.id === attemptId);
  if (!attempt) throw new HttpError(404, "Cobro no encontrado.");
  if (actor.role === "organizer") {
    const mine = attempt.kind === "cobro" ? ownsSale(db, actor.subject, attempt.operationId) : ownsTanda(db, actor.subject, attempt.tandaId);
    if (!mine) throw new HttpError(404, "Cobro no encontrado.");
    return attempt;
  }
  const participant = attempt.kind === "tanda" ? db.participants.find((p) => p.id === attempt.participantId) : undefined;
  if (!participant || participant.phone !== actor.subject) throw new HttpError(404, "Cobro no encontrado.");
  return attempt;
}
export function attemptStatus(db: DbShape, attempt: ChargeAttempt) {
  const op = attempt.kind === "cobro" ? db.sales.find((s) => s.id === attempt.operationId) : db.payments.find((p) => p.id === attempt.operationId);
  const expired = (attempt.status === "reservado" || attempt.status === "pendiente") && new Date(attempt.expiresAt).getTime() <= Date.now();
  const receipt = op?.status === "pagado" ? db.receipts.find((r) => r.operationId === attempt.operationId && r.kind !== "entrega") : undefined;
  return { attemptId: attempt.id, status: expired ? "expirado" : attempt.status, operationPaid: op?.status === "pagado", expiresAt: attempt.expiresAt, receiptFolio: receipt?.folio ?? null };
}
/** Webhook simulado (solo modo demo, con sesión de organizadora): solo puede
 * confirmar cobros y cuotas de esa organizadora. Se busca lo que el aviso
 * confirmaría, por la misma vía que usa la conciliación. */
export function assertMockWebhookAccess(db: DbShape, actor: Actor, ev: { attemptRef?: string; codiQrId?: string; transactionId: string }): void {
  if (actor.role !== "organizer") throw new HttpError(401, "Autenticación requerida.");
  const attempt = (ev.attemptRef ? db.chargeAttempts.find((a) => a.id === ev.attemptRef) : undefined)
    ?? (ev.codiQrId ? db.chargeAttempts.find((a) => a.qrId && a.qrId === ev.codiQrId) : undefined)
    ?? db.chargeAttempts.find((a) => a.transactionId === ev.transactionId);
  if (attempt) { findAccessibleAttempt(db, actor, attempt.id); return; }
  const payment = db.payments.find((p) => p.transactionId === ev.transactionId);
  if (payment) { if (!ownsTanda(db, actor.subject, payment.tandaId)) throw new HttpError(404, "Cobro no encontrado."); return; }
  const sale = db.sales.find((s) => s.transactionId === ev.transactionId);
  if (sale) { if (!ownsSale(db, actor.subject, sale.id)) throw new HttpError(404, "Cobro no encontrado."); return; }
  throw new HttpError(404, "Cobro no encontrado.");
}
