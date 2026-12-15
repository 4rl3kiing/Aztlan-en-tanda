import { NextResponse } from "next/server";
import { abandonAndPromote, getTandaDetail, turnStatuses, withDbLock } from "@/lib/db";
import { requireActor } from "@/lib/auth";
import { ownsTanda } from "@/lib/ownership";
import { handle, readJson, requireRate, clientIp, HttpError } from "@/lib/http";
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const auth = await requireActor(req);
    if ("denied" in auth) return auth.denied;
    requireRate(`abandon:${clientIp(req)}`, 30, 60_000);
    const { id } = await params;
    const body = await readJson(req, 4096);
    const participantId = String(body.participantId ?? "");
    if (!participantId) throw new HttpError(400, "participantId requerido.");
    const promoted = await withDbLock((db) => {
      const detail = getTandaDetail(db, id);
      if (!detail) throw new HttpError(404, "Tanda no encontrada.");
      if (auth.actor.role === "organizer" && !ownsTanda(db, auth.actor.subject, id)) throw new HttpError(404, "Tanda no encontrada.");
      const participant = db.participants.find((p) => p.id === participantId && p.tandaId === id);
      if (!participant) throw new HttpError(404, "El participante no pertenece a esta tanda.");
      if (auth.actor.role === "participant" && participant.phone !== auth.actor.subject) throw new HttpError(403, "Un participante solo puede abandonarse a sí mismo.");
      if (participant.status !== "activo") throw new HttpError(409, "Solo se puede abandonar un participante activo; los pagos completados no se alteran.");
      const ownTurn = turnStatuses(db, detail.tanda).find((t) => t.turn === participant.turnOrder);
      if (ownTurn?.complete) throw new HttpError(409, "Este participante ya recibió su turno y no puede abandonar.");
      return abandonAndPromote(db, detail.tanda, participantId);
    });
    return NextResponse.json({ abandoned: participantId, promoted: promoted ? { id: promoted.id, name: promoted.name, turnOrder: promoted.turnOrder } : null, message: promoted ? `Lugar liberado. ${promoted.name} hereda el turno #${promoted.turnOrder}.` : "Lugar liberado. No había nadie en la lista de espera." });
  });
}
