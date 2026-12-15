import { NextResponse } from "next/server";
import { readDb } from "@/lib/db";
import { requireActor } from "@/lib/auth";
import { verifyAudit } from "@/lib/audit";
import { handle, HttpError } from "@/lib/http";
import { ownsTanda } from "@/lib/ownership";
const PRIVATE_TYPES = new Set(["alerta_cuenta", "alerta_revisada", "cuenta_registrada", "consulta_puntualidad"]);
/** Bitácora de la tanda (sin teléfonos) y verificación de toda la cadena. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const auth = await requireActor(req);
    if ("denied" in auth) return auth.denied;
    const { id } = await params;
    const db = await readDb();
    const tanda = db.tandas.find((t) => t.id === id);
    if (!tanda) throw new HttpError(404, "Tanda no encontrada.");
    if (auth.actor.role === "organizer" && !ownsTanda(db, auth.actor.subject, id)) throw new HttpError(404, "Tanda no encontrada.");
    if (auth.actor.role === "participant" && !db.participants.some((p) => p.tandaId === id && p.phone === auth.actor.subject && p.status !== "abandonado")) throw new HttpError(404, "Tanda no encontrada.");
    // Las alertas antifraude y los datos de cuenta (banco, terminación, otras
    // tandas) son solo para la organizadora: el integrante ve que existe el
    // registro, para que la cadena se lea completa, pero no su contenido.
    const admin = auth.actor.role === "organizer";
    const entries = db.auditLog.filter((e) => e.tandaId === id).map(({ seq, at, type, summary, hash, prevHash }) => (
      admin || !PRIVATE_TYPES.has(type) ? { seq, at, type, summary, hash, prevHash } : { seq, at, type, summary: "Registro antifraude de la organizadora (privado).", hash, prevHash }
    ));
    // Integridad de toda la cadena, pero sin datos de la actividad de otras
    // tandas: solo si es válida, dónde se rompió (si fue en esta tanda) y la
    // huella y el número de registros de esta tanda.
    const chain = verifyAudit(db);
    const own = db.auditLog.filter((e) => e.tandaId === id);
    const brokenAt = chain.brokenAt !== null && own.some((e) => e.seq === chain.brokenAt) ? chain.brokenAt : null;
    return NextResponse.json({ integrity: { valid: chain.valid, brokenAt, head: own.at(-1)?.hash ?? null, count: own.length }, entries: entries.reverse() });
  });
}
