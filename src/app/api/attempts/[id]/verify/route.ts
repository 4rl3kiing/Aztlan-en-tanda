import { NextResponse } from "next/server";
import { readDb, withDbLock } from "@/lib/db";
import { requireActor } from "@/lib/auth";
import { attemptStatus, findAccessibleAttempt } from "@/lib/attempt-access";
import { getPaidQrTransactions, getPaidTransaction, isMockMode, type PeyPaidTransaction } from "@/lib/pey";
import { applyPayment } from "@/lib/payments";
import { handle, requireRate, clientIp } from "@/lib/http";
/** Conciliación sin webhook: pregunta a Pey (GET /transaction/codi/qr/{id} o
 * GET /transaction/{id}) si el cobro ya se pagó y lo aplica con la misma regla
 * que el webhook. Útil si el webhook no llegó (red, despliegue, localhost). */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const auth = await requireActor(req);
    if ("denied" in auth) return auth.denied;
    requireRate(`attempt-verify:${clientIp(req)}`, 20, 60_000);
    const { id } = await params;
    const snapshot = await readDb();
    const attempt = findAccessibleAttempt(snapshot, auth.actor, id);
    if (isMockMode()) return NextResponse.json({ ...attemptStatus(snapshot, attempt), checked: false, message: "Modo demo: usa \"Simular pago\"." });
    let paid: PeyPaidTransaction[] = [];
    try {
      if (attempt.method === "qr" && attempt.qrId) paid = await getPaidQrTransactions(attempt.qrId);
      else if (attempt.method === "push" && attempt.transactionId) { const t = await getPaidTransaction(attempt.transactionId); if (t) paid = [t]; }
    } catch {
      return NextResponse.json({ error: "No fue posible consultar a Pey. Intenta de nuevo en un momento." }, { status: 502 });
    }
    const status = await withDbLock((db) => {
      const current = db.chargeAttempts.find((a) => a.id === attempt.id)!;
      for (const t of paid.reverse()) {
        try {
          applyPayment(db, { type: current.method === "qr" ? "codi.qr.payment_received" : "codi.pn.payment_received", transactionId: t.transactionId, codiQrId: current.qrId ?? undefined, attemptRef: current.id, amount: t.amount, datePaid: t.datePaid, verifiedBy: "consulta" }, { checkAmount: true, checkRefs: false });
        } catch (e) { console.warn("aztlan verificación: pago no aplicado", e instanceof Error ? e.message : "error"); }
      }
      return attemptStatus(db, current);
    });
    return NextResponse.json({ ...status, checked: true });
  });
}
