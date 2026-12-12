import { NextResponse } from "next/server";
import { readDb } from "@/lib/db";
import { requireActor } from "@/lib/auth";
import { attemptStatus, findAccessibleAttempt } from "@/lib/attempt-access";
import { handle, requireRate, clientIp } from "@/lib/http";
/** Estado de un cobro: la pantalla del QR lo consulta para cambiar sola a "pagado". */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const auth = await requireActor(req);
    if ("denied" in auth) return auth.denied;
    requireRate(`attempt-status:${clientIp(req)}`, 240, 60_000);
    const { id } = await params;
    const db = await readDb();
    return NextResponse.json(attemptStatus(db, findAccessibleAttempt(db, auth.actor, id)));
  });
}
