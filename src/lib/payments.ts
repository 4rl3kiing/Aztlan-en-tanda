import crypto from "node:crypto";
import type { ChargeAttempt, DbShape } from "./types";
import { HttpError } from "./http";
import { uid, updateTandaStatus } from "./db";
import { appendAudit } from "./audit";
import { createReceipt } from "./receipts";
import { isMockMode, parseDatePaid } from "./pey";
import type { AuditEntry, Participant, Payment, PayerAccount, Receipt, Tanda } from "./types";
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
  /** Clave de rastreo del pago (metadata.trackingKey del aviso de Pey). */
  trackingKey?: string | null;
  /** Fecha de pago que reporta Pey (datePaid). */
  datePaid?: unknown;
  /** Cómo se confirmó el pago: webhook firmado, consulta a la API o demo. */
  verifiedBy?: "webhook" | "consulta" | "demo";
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
  const peyPaid = parseDatePaid(ev.datePaid);
  const paidAt = Number.isFinite(peyPaid) ? new Date(peyPaid).toISOString() : now;
  const evidence = {
    amount, paidAt, method: attempt?.method ?? op.chargeMethod ?? null, numRef: numRef ?? null, transactionId: ev.transactionId,
    trackingKey: ev.trackingKey ?? null, codiQrId: ev.codiQrId ?? attempt?.qrId ?? null,
    verifiedBy: ev.verifiedBy ?? (isMockMode() ? "demo" as const : "webhook" as const), mode: isMockMode() ? "demo" as const : "real" as const,
  };
  if (sale) {
    sale.payerFp = ev.payerAccount?.fp ?? null;
    const vendor = db.vendors.find((v) => v.id === sale.vendorId);
    const entry = appendAudit(db, null, "cobro", `Cobro de $${amount} en ${vendor?.stallName ?? "un puesto"} confirmado por CoDi`, { puesto: vendor?.stallName ?? null, monto: amount, transaccion: ev.transactionId.slice(-8) });
    createReceipt(db, { ...evidence, kind: "cobro", operationId: sale.id, tandaId: null, participantId: null, concept: sale.description, payee: vendor ? `${vendor.stallName} (${vendor.name})` : "Puesto", payer: null, payerBank: ev.payerAccount?.bank ?? null, payerLast4: ev.payerAccount?.last4 ?? null, terms: null, audit: { seq: entry.seq, hash: entry.hash }, reference: null });
  }
  if (payment) {
    const participant = db.participants.find((p) => p.id === payment.participantId && p.tandaId === payment.tandaId);
    const tanda = db.tandas.find((t) => t.id === payment.tandaId);
    const label = payment.installmentNumber === 0 ? "garantía" : `cuota ${payment.installmentNumber}`;
    if (participant?.status === "abandonado") {
      // Cobro que el banco confirmó después de abandonar: también se le devuelve.
      participant.refundOwed = (participant.refundOwed ?? 0) + payment.amount;
      participant.refundPaidAt = null;
      refundRequired = true;
      const entry = appendAudit(db, payment.tandaId, "pago_tras_baja", `Pago de ${participant.name} (${label}) confirmado después de su baja: se suma a su reembolso`, { integrante: participant.name, monto: payment.amount, transaccion: ev.transactionId.slice(-8) });
      if (tanda) tandaReceipt(db, tanda, participant, payment, label, evidence, ev.payerAccount ?? null, entry);
    } else if (participant && tanda) {
      const entry = appendAudit(db, payment.tandaId, payment.installmentNumber === 0 ? "garantia_depositada" : "pago", `${participant.name} pagó su ${label} de $${payment.amount} por CoDi`, { integrante: participant.name, cuota: payment.installmentNumber, monto: payment.amount, metodo: attempt?.method ?? null, transaccion: ev.transactionId.slice(-8) });
      if (ev.payerAccount) recordPayerAccount(db, tanda, participant, payment, ev.payerAccount);
      tandaReceipt(db, tanda, participant, payment, label, evidence, ev.payerAccount ?? null, entry);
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
  const trackingKey = `CODIDEMO${String(crypto.randomInt(0, 1e10)).padStart(10, "0")}`;
  return { type: attempt.method === "qr" ? "codi.qr.payment_received" : "codi.pn.payment_received", transactionId, codiQrId: attempt.qrId ?? undefined, attemptRef: attempt.id, payerAccount, trackingKey, verifiedBy: "demo" };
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

type Evidence = Pick<Receipt, "amount" | "paidAt" | "method" | "numRef" | "transactionId" | "trackingKey" | "codiQrId" | "verifiedBy" | "mode">;
/** Comprobante de una cuota o garantía de tanda, con el acuerdo aceptado y la entrada de la bitácora. */
export function tandaReceipt(db: DbShape, tanda: Tanda, participant: Participant, payment: Payment, label: string, evidence: Evidence, acct: PayerAccount | null, entry: AuditEntry): Receipt {
  return createReceipt(db, {
    ...evidence, kind: "cuota", operationId: payment.id, tandaId: tanda.id, participantId: participant.id,
    concept: label.startsWith("cuota") ? `${tanda.groupName} · ${label} de ${tanda.installments}` : `${tanda.groupName} · ${label}`,
    payee: `${tanda.groupName} (organiza ${tanda.organizerName})`, payer: participant.name,
    payerBank: acct?.bank ?? null, payerLast4: acct?.last4 ?? null,
    terms: participant.termsAcceptedAt && participant.termsHash ? { hash: participant.termsHash, acceptedAt: participant.termsAcceptedAt } : null,
    audit: { seq: entry.seq, hash: entry.hash }, reference: null,
  });
}
