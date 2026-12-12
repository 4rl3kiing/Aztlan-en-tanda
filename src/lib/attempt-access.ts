import type { Actor } from "./auth";
import type { ChargeAttempt, DbShape } from "./types";
import { HttpError } from "./http";

/** El admin ve cualquier intento; un participante solo los de sus propias cuotas. */
export function findAccessibleAttempt(db: DbShape, actor: Actor, attemptId: string): ChargeAttempt {
  const attempt = db.chargeAttempts.find((a) => a.id === attemptId);
  if (!attempt) throw new HttpError(404, "Cobro no encontrado.");
  if (actor.role === "admin") return attempt;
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
