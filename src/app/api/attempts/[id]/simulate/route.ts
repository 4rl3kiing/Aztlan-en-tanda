import { NextResponse } from "next/server";
import { withDbLock } from "@/lib/db";
import { requireActor } from "@/lib/auth";
import { attemptStatus, findAccessibleAttempt } from "@/lib/attempt-access";
import { isMockMode } from "@/lib/pey";
import { applyPayment, mockPaymentEvent } from "@/lib/payments";
import { handle, readJson, requireRate, clientIp, HttpError } from "@/lib/http";
/** Solo modo demo (PEY_MOCK=1): simula que el banco confirmó el pago, con la
 * misma regla de conciliación que el webhook real. En modo real no existe. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    if (!isMockMode()) throw new HttpError(404, "No disponible.");
    const auth = await requireActor(req);
    if ("denied" in auth) return auth.denied;
    requireRate(`attempt-simulate:${clientIp(req)}`, 30, 60_000);
    const { id } = await params;
    const body = await readJson(req, 1024);
    const result = await withDbLock((db) => {
      const attempt = findAccessibleAttempt(db, auth.actor, id);
      const applied = applyPayment(db, mockPaymentEvent(db, attempt, body.cuenta === "otra"), { checkAmount: false, checkRefs: false });
      return { ...attemptStatus(db, attempt), ...applied };
    });
    return NextResponse.json(result);
  });
}
