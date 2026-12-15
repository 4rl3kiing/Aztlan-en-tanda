import { NextResponse } from "next/server";
import { withDbLock } from "@/lib/db";
import { isMockMode, parseDatePaid, verifyWebhookSignature } from "@/lib/pey";
import { requireOrganizer, type Actor } from "@/lib/auth";
import { assertMockWebhookAccess } from "@/lib/attempt-access";
import { applyPayment, type PaymentEventType } from "@/lib/payments";
import { payerAccountFromMetadata } from "@/lib/accounts";
import { handle, readBodyText, requireRate, clientIp, HttpError } from "@/lib/http";

/** Webhook de Pey (Standard Webhooks). Formato real según docs.pey.mx:
 * { type, transactionId, amount, numRef, concept, apiKeyId, datePaid (segundos),
 *   codiQrId (solo QR), metadata: { externalMetadata: { aztlanAttemptId } } } */
export async function POST(req: Request) {
  return handle(async () => {
    requireRate(`webhook:${clientIp(req)}`, 120, 60_000);
    const rawBody = await readBodyText(req, 32768);
    const mock = isMockMode();
    let mockActor: Actor | null = null;
    if (mock) { const org = await requireOrganizer(req); if ("denied" in org) return org.denied; mockActor = org.actor; }
    else if (!verifyWebhookSignature(rawBody, req.headers)) return NextResponse.json({ error: "Firma del webhook inválida o vencida." }, { status: 401 });
    let body: Record<string, unknown>;
    try { body = JSON.parse(rawBody) as Record<string, unknown>; } catch { throw new HttpError(400, "JSON inválido."); }
    if (!body || typeof body !== "object") throw new HttpError(400, "JSON inválido.");
    const type = String(body.type ?? "");
    if (type !== "codi.qr.payment_received" && type !== "codi.pn.payment_received") throw new HttpError(400, "Tipo de webhook no soportado.");
    const transactionId = String(body.transactionId ?? body.transaction_id ?? "");
    if (!transactionId || transactionId.length > 128) throw new HttpError(400, "transactionId inválido.");
    const codiQrId = typeof body.codiQrId === "string" && body.codiQrId.length <= 128 ? body.codiQrId : undefined;
    const meta = body.metadata && typeof body.metadata === "object" ? body.metadata as Record<string, unknown> : {};
    const ext = meta.externalMetadata && typeof meta.externalMetadata === "object" ? meta.externalMetadata as Record<string, unknown> : {};
    const attemptRef = typeof ext.aztlanAttemptId === "string" && ext.aztlanAttemptId.length <= 80 ? ext.aztlanAttemptId : undefined;
    const webhookId = mock ? `mock:${transactionId}` : req.headers.get("webhook-id") ?? "";
    if (!webhookId || webhookId.length > 200) throw new HttpError(400, "webhook-id requerido.");
    if (!mock) {
      // Origen: la cuenta API debe ser la configurada (N5).
      if (String(body.apiKeyId ?? "") !== process.env.PEY_API_KEY_ID) {
        return NextResponse.json({ error: "El webhook no pertenece a la cuenta API configurada." }, { status: 422 });
      }
      const datePaid = body.datePaid ?? body.date_paid;
      if (datePaid !== undefined) {
        const t = parseDatePaid(datePaid);
        if (Number.isNaN(t) || t > Date.now() + 5 * 60_000) return NextResponse.json({ error: "Fecha de pago inválida." }, { status: 422 });
      }
    }
    const result = await withDbLock((db) => {
      if (mockActor) assertMockWebhookAccess(db, mockActor, { attemptRef, codiQrId, transactionId });
      return applyPayment(db, {
      type: type as PaymentEventType, transactionId, codiQrId, attemptRef, amount: body.amount, numRef: body.numRef, concept: body.concept, webhookId,
      // Huella de la cuenta que paga (metadata.clabe): nunca se guarda la CLABE completa.
      // En modo demo el cuerpo lo escribe la organizadora: no se aceptan una
      // cuenta ni una clave de rastreo inventadas (ligarían historiales ajenos).
      payerAccount: mock ? null : payerAccountFromMetadata(meta),
      trackingKey: !mock && typeof meta.trackingKey === "string" && meta.trackingKey.length <= 40 ? meta.trackingKey : null,
      datePaid: body.datePaid ?? body.date_paid, verifiedBy: mock ? "demo" : "webhook",
    }, { checkAmount: !mock, checkRefs: !mock });
    });
    return NextResponse.json({ ok: true, ...result });
  });
}
