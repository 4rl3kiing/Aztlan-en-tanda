import { NextResponse } from "next/server";
import { activeParticipantCount, addToWaitlist, createParticipantWithPayments, getTandaDetail, withDbLock } from "@/lib/db";
import { requireActor, verifySecretCode } from "@/lib/auth";
import { participantDto } from "@/lib/dto";
import { appendAudit } from "@/lib/audit";
import { ownsTanda } from "@/lib/ownership";
import { handle, readJson, requireRate, clientIp, HttpError } from "@/lib/http";
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const auth = await requireActor(req);
    if ("denied" in auth) return auth.denied;
    requireRate(`join:${clientIp(req)}`, 30, 60_000);
    const { id } = await params;
    const body = await readJson(req);
    const name = String(body.name ?? "").trim();
    // Un participante se une con el celular de su sesión (verificado por SMS).
    const phone = auth.actor.role === "participant" && body.phone === undefined ? auth.actor.subject : String(body.phone ?? "").replace(/\D/g, "");
    const invitationCode = String(body.invitationCode ?? "");
    if (name.length < 2 || name.length > 80 || !/^\d{10}$/.test(phone)) throw new HttpError(400, "Se requiere nombre (2–80 caracteres) y teléfono de 10 dígitos.");
    if (auth.actor.role === "participant" && auth.actor.subject !== phone) throw new HttpError(403, "Un participante solo puede incorporarse con su propio teléfono.");
    const result = await withDbLock((db) => {
      const detail = getTandaDetail(db, id);
      if (!detail) throw new HttpError(404, "Tanda no encontrada.");
      if (auth.actor.role === "organizer" && !ownsTanda(db, auth.actor.subject, id)) throw new HttpError(404, "Tanda no encontrada.");
      if (auth.actor.role === "participant") {
        const inv = db.invitations.find((i) => i.tandaId === id && i.phone === phone && !i.consumedAt && new Date(i.expiresAt).getTime() > Date.now());
        if (!inv || !invitationCode || !verifySecretCode(`invite:${id}:${phone}`, invitationCode, inv.codeHash)) {
          throw new HttpError(403, "Se requiere una invitación válida para incorporarse.");
        }
        inv.consumedAt = new Date().toISOString();
      }
      if (detail.tanda.status === "cerrada") throw new HttpError(409, "La tanda está cerrada.");
      if (db.participants.some((p) => p.tandaId === id && p.phone === phone && p.status !== "abandonado") || db.waitlist.some((w) => w.tandaId === id && w.phone === phone)) {
        throw new HttpError(409, "Este teléfono ya está registrado en la tanda.");
      }
      if (activeParticipantCount(db, id) >= detail.tanda.stock) {
        const entry = addToWaitlist(db, id, name, phone);
        return { statusName: "waitlisted" as const, position: entry.position };
      }
      const participant = createParticipantWithPayments(db, detail.tanda, name, phone);
      appendAudit(db, id, "alta", `${participant.name} entró a la tanda en el turno #${participant.turnOrder}${auth.actor.role === "participant" ? " con invitación verificada por SMS" : " (agregada por la organizadora)"}`, { integrante: participant.name, turno: participant.turnOrder, via: auth.actor.role === "participant" ? "invitacion" : "organizadora" });
      return { statusName: "joined" as const, participant: participantDto(participant) };
    });
    return NextResponse.json(result.statusName === "waitlisted" ? { status: result.statusName, waitlist: { position: result.position } } : { status: result.statusName, participant: result.participant }, { status: 201 });
  });
}
