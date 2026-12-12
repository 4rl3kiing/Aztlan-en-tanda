import { NextResponse } from "next/server";
import { isOverdue, paidCount, readDb, turnDueDate, turnStatuses } from "@/lib/db";
import { requireActor } from "@/lib/auth";
import { tandaDto } from "@/lib/dto";
import { handle, HttpError } from "@/lib/http";
/** Las tandas del participante: su turno, su avance y su próxima cuota. */
export async function GET(req: Request) {
  return handle(async () => {
    const auth = await requireActor(req);
    if ("denied" in auth) return auth.denied;
    if (auth.actor.role !== "participant") throw new HttpError(403, "Solo para participantes.");
    const phone = auth.actor.subject;
    const db = await readDb();
    const items = db.participants.filter((p) => p.phone === phone).map((p) => {
      const tanda = db.tandas.find((t) => t.id === p.tandaId);
      if (!tanda) return null;
      const pending = db.payments.filter((x) => x.participantId === p.id && x.status === "pendiente").sort((a, b) => a.installmentNumber - b.installmentNumber);
      const next = pending[0];
      const turns = turnStatuses(db, tanda);
      const myTurn = turns.find((t) => t.turn === p.turnOrder);
      return {
        tanda: tandaDto(tanda),
        participantId: p.id, turnOrder: p.turnOrder, status: p.status,
        paidInstallments: paidCount(db, p.id), totalInstallments: tanda.installments,
        myTurnDate: turnDueDate(tanda, p.turnOrder), myTurnReceived: !!myTurn?.payout,
        potAmount: tanda.installmentAmount * tanda.installments,
        nextPayment: next ? { installmentNumber: next.installmentNumber, amount: next.amount, dueDate: turnDueDate(tanda, next.installmentNumber), overdue: isOverdue(tanda, next), catchUp: !!next.catchUp } : null,
        overdueCount: pending.filter((x) => isOverdue(tanda, x)).length,
        refundOwed: p.refundOwed && !p.refundPaidAt ? p.refundOwed : 0,
        termsPending: p.status === "activo" && !p.termsAcceptedAt,
      };
    }).filter(Boolean);
    const waiting = db.waitlist.filter((w) => w.phone === phone).map((w) => {
      const tanda = db.tandas.find((t) => t.id === w.tandaId);
      return tanda ? { tanda: tandaDto(tanda), position: w.position } : null;
    }).filter(Boolean);
    return NextResponse.json({ tandas: items, waitlist: waiting });
  });
}
