import crypto from "node:crypto";
import type { ChargeAttempt, DbShape } from "./types";
import { HttpError } from "./http";
import { uid, updateTandaStatus } from "./db";
import { appendAudit } from "./audit";
import type { Participant, PayerAccount, Tanda } from "./types";
import { demoClabe, payerAccountFromClabe, recordPayerAccount } from "./accounts";

export type PaymentEventType = "codi.qr.payment_received" | "codi.pn.payment_received";
export interface PaymentEvent {
  type: PaymentEventType;
  /** transactionId del pago (cada pago de un QR trae uno distinto). */
  transactionId: string;
  /** IDC del QR (webhook de QR: codiQrId). */
  codiQrId?: string;
  /** metadata.externalMetadata.aztlanAttemptId que mandamos al crear el cobro. */
  attemptRef?: string;
  amount?: unknown; numRef?: unknown; concept?: unknown;
  webhookId?: string;
  /** Cuenta desde la que se pagó (huella), si el aviso la trae. */
  payerAccount?: PayerAccount | null;
}
export interface ApplyOptions {
  /** Validar importe contra la operación (webhook real o consulta a la API). */
  checkAmount: boolean;
  /** Validar numRef y concepto (solo webhook real: la API de consulta no los trae). */
  checkRefs: boolean;
}
export type ApplyResult =
  | { duplicate: true }
  | { duplicate: false; kind: "cobro" | "tanda"; operationId: string | undefined; duplicatePayment?: true; refundRequired?: true };

/** En sandbox Pey antepone "(dev) " al concepto (ver ejemplos de docs.pey.mx). */
function sameConcept(received: string, sent: string): boolean {
  return received === sent || received.replace(/^\(dev\) /, "") === sent;
}

/** Aplica un pago confirmado (webhook, consulta a la API o simulador mock)
 * dentro de la transacción. Es la ÚNICA regla de conciliación: idempotente por
 * webhook-id y transactionId, busca el intento por la referencia que mandamos,
 * por el QR o por la transacción, y registra pagos dobles para reembolso. */
export function applyPayment(db: DbShape, ev: PaymentEvent, opts: ApplyOptions): ApplyResult {
  const txnKey = `txn:${ev.transactionId}`;
  if ((ev.webhookId && db.processedWebhooks.includes(ev.webhookId)) || db.processedWebhooks.includes(txnKey)) return { duplicate: true };
  const expectedMethod = ev.type === "codi.qr.payment_received" ? "qr" : "push";

  let attempt: ChargeAttempt | undefined;
  if (ev.attemptRef) {
    attempt = db.chargeAttempts.find((a) => a.id === ev.attemptRef);
    if (attempt) {
      const consistent = expectedMethod === "qr"
        ? !ev.codiQrId || attempt.qrId === ev.codiQrId
        : !attempt.transactionId || attempt.transactionId === ev.transactionId;
      if (!consistent) throw new HttpError(422, "La referencia del webhook no corresponde al cobro creado.");
    }
  }
  if (!attempt && expectedMethod === "qr" && ev.codiQrId) attempt = db.chargeAttempts.find((a) => a.qrId && a.qrId === ev.codiQrId);
  if (!attempt) attempt = db.chargeAttempts.find((a) => a.transactionId === ev.transactionId);

  const payment = attempt?.kind === "tanda"
    ? db.payments.find((p) => p.id === attempt.operationId)
    : attempt ? undefined : db.payments.find((p) => p.transactionId === ev.transactionId);
  const sale = attempt?.kind === "cobro"
    ? db.sales.find((s) => s.id === attempt.operationId)
    : attempt || payment ? undefined : db.sales.find((s) => s.transactionId === ev.transactionId);
  const op = payment ?? sale;
  if (!op) throw new HttpError(404, "No se encontró una operación asociada a la transacción.");

  const method = attempt?.method ?? op.chargeMethod ?? null;
  if (method && method !== expectedMethod) throw new HttpError(422, "El tipo de evento no corresponde al método del cobro.");
  const amount = attempt?.amount ?? op.amount;
  const numRef = attempt?.numRef ?? op.numRef;
  if (opts.checkAmount && Number(ev.amount) !== amount) throw new HttpError(422, "El importe no coincide con la operación pendiente.");
  if (opts.checkRefs) {
    if (String(ev.numRef ?? "") !== numRef) throw new HttpError(422, "La referencia numérica no coincide con la operación pendiente.");
    if (attempt && ev.concept === undefined) throw new HttpError(422, "El webhook no incluye el concepto de la operación.");
    if (attempt && !sameConcept(String(ev.concept), attempt.concept)) throw new HttpError(422, "El concepto del webhook no coincide con la operación pendiente.");
  }

  const now = new Date().toISOString();
  const kind = sale ? "cobro" as const : "tanda" as const;
  const operationId = op.id;
  db.processedWebhooks.push(...(ev.webhookId ? [ev.webhookId] : []), txnKey);

  // Pago doble: la operación ya estaba pagada (un QR pagado dos veces, o un
  // intento vencido pagado tarde). Se guarda para devolverlo; la operación no se toca.
  if (op.status === "pagado") {
    if (attempt && attempt.status !== "pagado") { attempt.status = "duplicado"; attempt.paidAt = now; }
    db.duplicatePayments.push({ id: uid("dup"), kind, operationId, tandaId: payment?.tandaId ?? null, attemptId: attempt?.id ?? null, transactionId: ev.transactionId, amount, receivedAt: now, refundedAt: null });
    console.warn("aztlan pago duplicado: requiere reembolso", { kind, operationId });
    if (payment) appendAudit(db, payment.tandaId, "pago_doble", `Pago doble de $${amount} recibido: queda por devolver`, { monto: amount, transaccion: ev.transactionId.slice(-8) });
    return { duplicate: false, kind, operationId, duplicatePayment: true, refundRequired: true };
  }
  if (attempt) { attempt.status = "pagado"; attempt.paidAt = now; attempt.transactionId ??= ev.transactionId; }
  op.status = "pagado"; op.paidAt = now; op.transactionId = ev.transactionId;
  let refundRequired = false;
  if (payment) {
    const participant = db.participants.find((p) => p.id === payment.participantId && p.tandaId === payment.tandaId);
    const tanda = db.tandas.find((t) => t.id === payment.tandaId);
    const label = payment.installmentNumber === 0 ? "garantía" : `cuota ${payment.installmentNumber}`;
    if (participant?.status === "abandonado") {
      // Cobro que el banco confirmó después de abandonar: también se le devuelve.
      participant.refundOwed = (participant.refundOwed ?? 0) + payment.amount;
      participant.refundPaidAt = null;
      refundRequired = true;
      appendAudit(db, payment.tandaId, "pago_tras_baja", `Pago de ${participant.name} (${label}) confirmado después de su baja: se suma a su reembolso`, { integrante: participant.name, monto: payment.amount, transaccion: ev.transactionId.slice(-8) });
    } else if (participant && tanda) {
      appendAudit(db, payment.tandaId, payment.installmentNumber === 0 ? "garantia_depositada" : "pago", `${participant.name} pagó su ${label} de $${payment.amount} por CoDi`, { integrante: participant.name, cuota: payment.installmentNumber, monto: payment.amount, metodo: attempt?.method ?? null, transaccion: ev.transactionId.slice(-8) });
      if (ev.payerAccount) recordPayerAccount(db, tanda, participant, payment, ev.payerAccount);
      completeIfDone(db, tanda, participant);
    }
    if (tanda) updateTandaStatus(db, tanda);
  }
  return { duplicate: false, kind, operationId, ...(refundRequired ? { refundRequired: true as const } : {}) };
}

/** Evento de pago simulado para el modo mock (demo sin dinero real). */
/** En la demo cada integrante paga desde "su" cuenta (CLABE ficticia derivada
 * de su celular); otherAccount simula que paga desde la cuenta de un familiar. */
export function mockPaymentEvent(db: DbShape, attempt: ChargeAttempt, otherAccount = false): PaymentEvent {
  const transactionId = attempt.method === "push" && attempt.transactionId ? attempt.transactionId : `mock-pay-${crypto.randomUUID()}`;
  const phone = attempt.participantId ? db.participants.find((p) => p.id === attempt.participantId)?.phone : undefined;
  const payerAccount = phone ? payerAccountFromClabe(demoClabe(otherAccount ? `familiar:${phone}` : phone)) : null;
  return { type: attempt.method === "qr" ? "codi.qr.payment_received" : "codi.pn.payment_received", transactionId, codiQrId: attempt.qrId ?? undefined, attemptRef: attempt.id, payerAccount };
}

/** Al completar todas sus cuotas (1..n), el integrante termina y, si dejó una
 * garantía que no se usó, queda registrada para devolvérsela. */
export function completeIfDone(db: DbShape, tanda: Tanda, participant: Participant): void {
  if (participant.status !== "activo") return;
  const mine = db.payments.filter((p) => p.participantId === participant.id);
  if (mine.filter((p) => p.installmentNumber >= 1 && p.status === "pagado").length < tanda.installments) return;
  participant.status = "completado";
  const guarantee = mine.find((p) => p.installmentNumber === 0);
  if (guarantee?.status === "pagado" && !guarantee.guaranteeUsedAt) {
    participant.refundOwed = (participant.refundOwed ?? 0) + guarantee.amount;
    participant.refundPaidAt = null;
  }
  appendAudit(db, tanda.id, "completado", `${participant.name} completó sus ${tanda.installments} cuotas${guarantee?.status === "pagado" && !guarantee.guaranteeUsedAt ? `; se le devuelve su garantía de $${guarantee.amount}` : ""}`, { integrante: participant.name });
}
