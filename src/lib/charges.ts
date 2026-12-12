import crypto from "node:crypto";
import type { ChargeAttempt, DbShape } from "./types";
import { uid } from "./db";
import { chargeExpirationSeconds, createPushCharge, createQrCharge, sanitizeConcept, type PeyCharge } from "./pey";
import { HttpError, requireRate } from "./http";

export function phoneHash(phone: string): string {
  return crypto.createHmac("sha256", process.env.AZTLAN_SESSION_SECRET ?? "dev").update(phone).digest("hex");
}
export interface ReserveInput {
  kind: "cobro" | "tanda"; operationId: string; tandaId?: string | null; participantId?: string | null;
  method: "qr" | "push"; amount: number; numRef: string; concept: string; phone?: string;
}
/** Fase 1 (dentro de la transacción/lock): reserva el intento. Un intento
 * activo no vencido bloquea duplicados; uno vencido se marca expirado y se
 * puede regenerar. El historial se conserva para conciliar pagos tardíos. */
export function reserveAttempt(db: DbShape, input: ReserveInput): ChargeAttempt {
  const now = Date.now();
  for (const a of db.chargeAttempts) {
    if (a.operationId === input.operationId && (a.status === "reservado" || a.status === "pendiente") && new Date(a.expiresAt).getTime() <= now) {
      a.status = "expirado";
    }
  }
  const active = db.chargeAttempts.find((a) => a.operationId === input.operationId && (a.status === "reservado" || a.status === "pendiente"));
  if (active) throw new HttpError(409, "Ya existe un intento de cobro pendiente. No se generará otro para evitar cargos duplicados.");
  if (input.method === "push" && input.phone) {
    const hash = phoneHash(input.phone);
    const recent = db.chargeAttempts.filter((a) => a.method === "push" && a.phoneHash === hash && now - new Date(a.createdAt).getTime() < 3_600_000).length;
    if (recent >= 5) throw new HttpError(429, "Demasiados cobros push a este teléfono. Intenta de nuevo más tarde.");
  }
  const attempt: ChargeAttempt = {
    id: uid("att"), kind: input.kind, operationId: input.operationId,
    tandaId: input.tandaId ?? null, participantId: input.participantId ?? null,
    method: input.method, amount: input.amount, numRef: input.numRef,
    concept: sanitizeConcept(input.concept), idempotencyKey: crypto.randomUUID(),
    transactionId: null, phoneHash: input.phone ? phoneHash(input.phone) : null,
    qrId: null, status: "reservado", expiresAt: new Date(now + chargeExpirationSeconds() * 1000).toISOString(),
    createdAt: new Date(now).toISOString(), paidAt: null,
  };
  db.chargeAttempts.push(attempt);
  return attempt;
}
/** Fase 2 (fuera del lock): llama a Pey. Fase 3 la hace el llamador en otra
 * transacción con finalizeAttempt/failAttempt. */
export async function callPey(attempt: ChargeAttempt, phone?: string): Promise<PeyCharge> {
  requireRate(`pey-call:${attempt.method}`, 60, 60_000);
  const base = { amount: attempt.amount, concept: attempt.concept, numRef: attempt.numRef, idempotencyKey: attempt.idempotencyKey, attemptId: attempt.id };
  return attempt.method === "push"
    ? createPushCharge({ ...base, phoneNumber: phone ?? "" })
    : createQrCharge(base);
}
export function finalizeAttempt(db: DbShape, attemptId: string, charge: PeyCharge): ChargeAttempt {
  const attempt = db.chargeAttempts.find((a) => a.id === attemptId);
  if (!attempt) throw new HttpError(404, "Intento de cobro no encontrado.");
  if (attempt.status === "pagado") return attempt;
  // Si otro intento ya pagó la operación, este queda expirado (huérfano conciliable por webhook).
  attempt.transactionId = charge.transactionId;
  attempt.qrId = charge.qrId;
  attempt.expiresAt = charge.expiresAt;
  if (attempt.status === "reservado") attempt.status = "pendiente";
  const op = attempt.kind === "cobro"
    ? db.sales.find((s) => s.id === attempt.operationId)
    : db.payments.find((p) => p.id === attempt.operationId);
  if (op && op.status !== "pagado") {
    op.transactionId = charge.transactionId;
    op.chargeMethod = attempt.method;
    op.activeAttemptId = attempt.id;
  }
  return attempt;
}
export function failAttempt(db: DbShape, attemptId: string): void {
  const attempt = db.chargeAttempts.find((a) => a.id === attemptId);
  if (attempt && attempt.status === "reservado") attempt.status = "fallido";
}

/** Datos del cobro que ve quien paga (sin teléfonos ni referencias internas). */
export function chargeView(attemptId: string, charge: PeyCharge) {
  // Lo que la app bancaria debe mostrar antes de confirmar: si el QR fue
  // alterado (otra cuenta, otro monto), el pagador lo nota ahí.
  const beneficiary = (process.env.AZTLAN_COBRO_BENEFICIARIO ?? "").slice(0, 60) || null;
  return { attemptId, qr: charge.qr, qrImage: charge.qrImage, mode: charge.mode, method: charge.method, expiresAt: charge.expiresAt, verify: { concept: charge.concept, numRef: charge.numRef, amount: charge.amount, beneficiary } };
}
