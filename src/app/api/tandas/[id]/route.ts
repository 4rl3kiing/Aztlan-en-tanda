import { NextResponse } from "next/server";
import { consented, getTandaDetail, isOverdue, paidCount, readDb, reliability, termsHashFor, termsText, turnDueDate } from "@/lib/db";
import { verifyAudit } from "@/lib/audit";
import { requireActor } from "@/lib/auth";
import { participantDto, paymentDto, refundDto, tandaDto, vendorDto } from "@/lib/dto";
import { handle, HttpError } from "@/lib/http";
import { ownsTanda } from "@/lib/ownership";
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const auth = await requireActor(req);
    if ("denied" in auth) return auth.denied;
    const { id } = await params;
    const db = await readDb();
    const detail = getTandaDetail(db, id);
    if (!detail) throw new HttpError(404, "Tanda no encontrada.");
    // La organizadora solo ve sus propias tandas; la integrante, las suyas.
    const isAdmin = auth.actor.role === "organizer" && ownsTanda(db, auth.actor.subject, id);
    const mine = auth.actor.role === "participant" ? detail.participants.find((p) => p.phone === auth.actor.subject && p.status !== "abandonado") : undefined;
    if (!isAdmin && !mine) throw new HttpError(404, "Tanda no encontrada.");
    const tanda = detail.tanda;
    const participants = detail.participants.map((p) => {
      const pending = detail.payments.filter((x) => x.participantId === p.id && x.status === "pendiente").sort((a, b) => a.installmentNumber - b.installmentNumber);
      const next = pending[0];
      const g = detail.payments.find((x) => x.participantId === p.id && x.installmentNumber === 0);
      const guarantee = !tanda.guaranteeEnabled || !g ? null : g.guaranteeUsedAt ? "usada" : g.status === "pagado" ? "depositada" : "pendiente";
      return {
        ...participantDto(p), paidInstallments: paidCount(db, p.id), totalInstallments: tanda.installments,
        guarantee, termsAccepted: !!p.termsAcceptedAt,
        // El historial en otras tandas solo se muestra de quien ya aceptó entrar a
        // esta: agregar un celular sin su permiso no revela nada de esa persona.
        ...(isAdmin ? { reliability: consented(p) ? reliability(db, p.phone) : null, termsAcceptedAt: p.termsAcceptedAt ?? null, account: p.account ? { bank: p.account.bank, last4: p.account.last4 } : null } : {}),
        overdueCount: p.status === "activo" ? pending.filter((x) => isOverdue(tanda, x)).length : 0,
        nextPayment: next && p.status === "activo" ? { installmentNumber: next.installmentNumber, amount: next.amount, dueDate: turnDueDate(tanda, next.installmentNumber), catchUp: !!next.catchUp } : null,
        ...(isAdmin && p.refundOwed ? { refundOwed: p.refundOwed, refundPaidAt: p.refundPaidAt ?? null } : {}),
      };
    });
    const waitlist = detail.waitlist.map(({ id: entryId, position, createdAt, name }) => ({ id: entryId, position, createdAt, ...(isAdmin ? { name } : {}) }));
    const duplicateRefunds = isAdmin ? db.duplicatePayments.filter((d) => d.tandaId === id).map(refundDto) : undefined;
    const accountAlerts = isAdmin ? db.accountAlerts.filter((a) => a.tandaId === id).map((a) => ({
      id: a.id, kind: a.kind, participantId: a.participantId, participantName: detail.participants.find((p) => p.id === a.participantId)?.name ?? "",
      account: { bank: a.account.bank, last4: a.account.last4 }, registered: (() => { const reg = detail.participants.find((p) => p.id === a.participantId)?.account; return reg ? { bank: reg.bank, last4: reg.last4 } : null; })(),
      linked: a.linked, createdAt: a.createdAt, status: a.status, note: a.note,
    })).sort((x, y) => (x.status === "pendiente" ? -1 : 1) - (y.status === "pendiente" ? -1 : 1)) : undefined;
    // Folios de comprobantes: la organizadora ve todos; el integrante, los suyos.
    const receipts = Object.fromEntries(db.receipts.filter((r) => r.tandaId === id && (isAdmin || r.participantId === mine?.id)).map((r) => [r.operationId, r.folio]));
    const integrity = verifyAudit(db);
    const myTerms = mine ? { text: termsText(tanda, mine.turnOrder), hash: termsHashFor(tanda, mine.turnOrder), acceptedAt: mine.termsAcceptedAt ?? null } : null;
    return NextResponse.json({
      role: auth.actor.role, myParticipantId: mine?.id ?? null, myTerms, receipts,
      audit: { valid: integrity.valid, head: (db.auditLog.filter((e) => e.tandaId === id).at(-1)?.hash ?? "").slice(0, 16), entries: db.auditLog.filter((e) => e.tandaId === id).length },
      tanda: tandaDto(tanda), vendor: vendorDto(detail.vendor), participants, payments: detail.payments.map(paymentDto), waitlist, turns: detail.turns,
      ...(duplicateRefunds ? { duplicateRefunds } : {}),
      ...(accountAlerts ? { accountAlerts } : {}),
    });
  });
}
