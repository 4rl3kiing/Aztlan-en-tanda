import { NextResponse } from "next/server";
import { readDb } from "@/lib/db";
import { requireActor } from "@/lib/auth";
import { verifyAudit } from "@/lib/audit";
import { handle, HttpError } from "@/lib/http";
/** Bitácora de la tanda (sin teléfonos) y verificación de toda la cadena. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const auth = await requireActor(req);
    if ("denied" in auth) return auth.denied;
    const { id } = await params;
    const db = await readDb();
    const tanda = db.tandas.find((t) => t.id === id);
    if (!tanda) throw new HttpError(404, "Tanda no encontrada.");
    if (auth.actor.role === "participant" && !db.participants.some((p) => p.tandaId === id && p.phone === auth.actor.subject && p.status !== "abandonado")) throw new HttpError(404, "Tanda no encontrada.");
    const entries = db.auditLog.filter((e) => e.tandaId === id).map(({ seq, at, type, summary, hash, prevHash }) => ({ seq, at, type, summary, hash, prevHash }));
    return NextResponse.json({ integrity: verifyAudit(db), entries: entries.reverse() });
  });
}
