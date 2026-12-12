import { NextResponse } from "next/server";
import { termsHashFor, withDbLock } from "@/lib/db";
import { requireActor } from "@/lib/auth";
import { appendAudit } from "@/lib/audit";
import { handle, readJson, requireRate, clientIp, HttpError } from "@/lib/http";
/** El integrante acepta el acuerdo exacto que vio (su SHA-256 debe coincidir). */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const auth = await requireActor(req);
    if ("denied" in auth) return auth.denied;
    if (auth.actor.role !== "participant") throw new HttpError(403, "Cada integrante acepta su propio acuerdo.");
    requireRate(`accept:${clientIp(req)}`, 20, 60_000);
    const { id } = await params;
    const body = await readJson(req, 2048);
    const phone = auth.actor.subject;
    const accepted = await withDbLock((db) => {
      const tanda = db.tandas.find((t) => t.id === id);
      const p = db.participants.find((x) => x.tandaId === id && x.phone === phone && x.status !== "abandonado");
      if (!tanda || !p) throw new HttpError(404, "Tanda no encontrada.");
      const hash = termsHashFor(tanda, p.turnOrder);
      if (body.hash !== hash) throw new HttpError(409, "El acuerdo cambió; vuelve a leerlo antes de aceptar.");
      if (p.termsAcceptedAt) return { acceptedAt: p.termsAcceptedAt, hash };
      p.termsAcceptedAt = new Date().toISOString(); p.termsHash = hash;
      appendAudit(db, id, "acuerdo_aceptado", `${p.name} aceptó el acuerdo de la tanda (turno #${p.turnOrder})`, { integrante: p.name, turno: p.turnOrder, huella: hash.slice(0, 16) });
      return { acceptedAt: p.termsAcceptedAt, hash };
    });
    return NextResponse.json({ ok: true, ...accepted });
  });
}
