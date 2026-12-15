import { NextResponse } from "next/server";
import { getTandaDetail, withDbLock } from "@/lib/db";
import { requireActor } from "@/lib/auth";
import { reserveAttempt, callPey, finalizeAttempt, failAttempt, chargeView } from "@/lib/charges";
import { paymentDto } from "@/lib/dto";
import { ownsTanda } from "@/lib/ownership";
import { handle, readJson, requireRate, clientIp, HttpError } from "@/lib/http";
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const auth = await requireActor(req);
    if ("denied" in auth) return auth.denied;
    requireRate(`pay-tanda:${clientIp(req)}`, 30, 60_000);
    const { id } = await params;
    const body = await readJson(req);
    const participantId = String(body.participantId ?? "");
    const method = body.method === "push" ? "push" : "qr";
    const reserved = await withDbLock((db) => {
      const detail = getTandaDetail(db, id);
      if (!detail) throw new HttpError(404, "Tanda no encontrada.");
      if (auth.actor.role === "organizer" && !ownsTanda(db, auth.actor.subject, id)) throw new HttpError(404, "Tanda no encontrada.");
      const participant = detail.participants.find((p) => p.id === participantId && p.tandaId === id);
      if (!participant || participant.status !== "activo") throw new HttpError(404, "Participante no encontrado o no activo.");
      if (auth.actor.role === "participant" && participant.phone !== auth.actor.subject) throw new HttpError(403, "Un participante solo puede pagar su propio turno.");
      if (auth.actor.role === "participant" && !participant.termsAcceptedAt) throw new HttpError(409, "Antes de pagar, acepta el acuerdo de la tanda.");
      const next = detail.payments.filter((p) => p.participantId === participantId && p.status === "pendiente").sort((a, b) => a.installmentNumber - b.installmentNumber)[0];
      if (!next) throw new HttpError(409, "Este participante ya completó todos sus pagos.");
      const concept = next.installmentNumber === 0 ? `${detail.tanda.groupName} garantia` : `${detail.tanda.groupName} turno ${next.installmentNumber}/${detail.tanda.installments}`;
      const attempt = reserveAttempt(db, { kind: "tanda", operationId: next.id, tandaId: id, participantId, method, amount: next.amount, numRef: next.numRef, concept, phone: method === "push" ? participant.phone : undefined });
      next.activeAttemptId = attempt.id; next.chargeMethod = method;
      return { attempt: { ...attempt }, phone: participant.phone };
    });
    let charge;
    try { charge = await callPey(reserved.attempt, reserved.phone); }
    catch {
      await withDbLock((db) => failAttempt(db, reserved.attempt.id)).catch(() => {});
      return NextResponse.json({ error: "No fue posible crear el cobro con Pey. Verifica la configuración y consulta los registros del servidor." }, { status: 502 });
    }
    const payment = await withDbLock((db) => {
      finalizeAttempt(db, reserved.attempt.id, charge);
      const found = db.payments.find((p) => p.id === reserved.attempt.operationId)!;
      return paymentDto(found);
    });
    return NextResponse.json({ payment, charge: chargeView(reserved.attempt.id, charge), hint: charge.mode === "mock" ? "Modo demo: usa \"Simular pago\" para confirmar sin dinero real." : "Paga desde tu app bancaria. Pey confirmará por webhook." });
  });
}
