import { NextResponse } from "next/server";
import { isOverdue, updateTandaStatus, withDbLock } from "@/lib/db";
import { requireOwnedTanda } from "@/lib/ownership";
import { requireOrganizer } from "@/lib/auth";
import { appendAudit } from "@/lib/audit";
import { completeIfDone } from "@/lib/payments";
import { createReceipt } from "@/lib/receipts";
import { isMockMode } from "@/lib/pey";
import { handle, readJson, requireRate, clientIp, HttpError } from "@/lib/http";
/** Cubrir con la garantía la cuota atrasada más antigua de un integrante, para
 * que el turno no se detenga. La garantía se consume y queda en su historial. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const org = await requireOrganizer(req); if ("denied" in org) return org.denied;
    requireRate(`guarantee:${clientIp(req)}`, 20, 60_000);
    const { id } = await params;
    const body = await readJson(req, 2048);
    const participantId = String(body.participantId ?? "");
    const result = await withDbLock((db) => {
      const tanda = requireOwnedTanda(db, org.phone, id, "Integrante no encontrado.");
      const p = db.participants.find((x) => x.id === participantId && x.tandaId === id);
      if (!tanda || !p) throw new HttpError(404, "Integrante no encontrado.");
      if (!tanda.guaranteeEnabled) throw new HttpError(409, "Esta tanda no pide garantía.");
      if (p.status !== "activo") throw new HttpError(409, "Solo se cubre a integrantes activos.");
      const guarantee = db.payments.find((x) => x.participantId === p.id && x.installmentNumber === 0);
      if (guarantee?.status !== "pagado") throw new HttpError(409, `${p.name} no dejó garantía.`);
      if (guarantee.guaranteeUsedAt) throw new HttpError(409, `La garantía de ${p.name} ya se usó.`);
      const overdue = db.payments.filter((x) => x.participantId === p.id && isOverdue(tanda, x)).sort((a, b) => a.installmentNumber - b.installmentNumber)[0];
      if (!overdue) throw new HttpError(409, `${p.name} no tiene cuotas atrasadas.`);
      const now = new Date().toISOString();
      guarantee.guaranteeUsedAt = now;
      overdue.status = "pagado"; overdue.paidAt = now; overdue.coveredByGuarantee = true; overdue.activeAttemptId = null;
      const audit = appendAudit(db, id, "garantia_usada", `Se usó la garantía de ${p.name} para cubrir su cuota ${overdue.installmentNumber} atrasada`, { integrante: p.name, cuota: overdue.installmentNumber, monto: overdue.amount });
      createReceipt(db, {
        kind: "cuota", operationId: overdue.id, tandaId: id, participantId: p.id, amount: overdue.amount,
        concept: `${tanda.groupName} · cuota ${overdue.installmentNumber} de ${tanda.installments} (cubierta con garantía)`, payee: `${tanda.groupName} (organiza ${tanda.organizerName})`, payer: p.name,
        paidAt: now, method: "garantia", numRef: null, transactionId: guarantee.transactionId, trackingKey: null, codiQrId: null, payerBank: guarantee.payerAccount?.bank ?? null, payerLast4: guarantee.payerAccount?.last4 ?? null,
        verifiedBy: "garantia", mode: isMockMode() ? "demo" : "real", terms: p.termsAcceptedAt && p.termsHash ? { hash: p.termsHash, acceptedAt: p.termsAcceptedAt } : null, audit: { seq: audit.seq, hash: audit.hash }, reference: null,
      });
      completeIfDone(db, tanda, p);
      updateTandaStatus(db, tanda);
      return { installmentNumber: overdue.installmentNumber, amount: overdue.amount };
    });
    return NextResponse.json({ ok: true, covered: result });
  });
}
