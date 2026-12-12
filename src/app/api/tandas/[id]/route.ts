import { NextResponse } from "next/server";
import { getTandaDetail, isOverdue, paidCount, readDb, turnDueDate } from "@/lib/db";
import { requireActor } from "@/lib/auth";
import { participantDto, paymentDto, refundDto, tandaDto, vendorDto } from "@/lib/dto";
import { handle, HttpError } from "@/lib/http";
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const auth = await requireActor(req);
    if ("denied" in auth) return auth.denied;
    const { id } = await params;
    const db = await readDb();
    const detail = getTandaDetail(db, id);
    if (!detail) throw new HttpError(404, "Tanda no encontrada.");
    const isAdmin = auth.actor.role === "admin";
    const mine = auth.actor.role === "participant" ? detail.participants.find((p) => p.phone === auth.actor.subject && p.status !== "abandonado") : undefined;
    if (!isAdmin && !mine) throw new HttpError(404, "Tanda no encontrada.");
    const tanda = detail.tanda;
    const participants = detail.participants.map((p) => {
      const pending = detail.payments.filter((x) => x.participantId === p.id && x.status === "pendiente").sort((a, b) => a.installmentNumber - b.installmentNumber);
      const next = pending[0];
      return {
        ...participantDto(p), paidInstallments: paidCount(db, p.id), totalInstallments: tanda.installments,
        overdueCount: p.status === "activo" ? pending.filter((x) => isOverdue(tanda, x)).length : 0,
        nextPayment: next && p.status === "activo" ? { installmentNumber: next.installmentNumber, amount: next.amount, dueDate: turnDueDate(tanda, next.installmentNumber), catchUp: !!next.catchUp } : null,
        ...(isAdmin && p.refundOwed ? { refundOwed: p.refundOwed, refundPaidAt: p.refundPaidAt ?? null } : {}),
      };
    });
    const waitlist = detail.waitlist.map(({ id: entryId, position, createdAt, name }) => ({ id: entryId, position, createdAt, ...(isAdmin ? { name } : {}) }));
    const duplicateRefunds = isAdmin ? db.duplicatePayments.filter((d) => d.tandaId === id).map(refundDto) : undefined;
    return NextResponse.json({
      role: auth.actor.role, myParticipantId: mine?.id ?? null,
      tanda: tandaDto(tanda), vendor: vendorDto(detail.vendor), participants, payments: detail.payments.map(paymentDto), waitlist, turns: detail.turns,
      ...(duplicateRefunds ? { duplicateRefunds } : {}),
    });
  });
}
