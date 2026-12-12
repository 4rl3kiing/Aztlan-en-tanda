import { NextResponse } from "next/server";
import { withDbLock } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { handle, readJson, requireRate, clientIp, HttpError } from "@/lib/http";
/** Marcar como devuelto: el reembolso de quien abandonó una tanda
 * ({ participantId }) o un pago doble ({ duplicateId }). */
export async function POST(req: Request) {
  return handle(async () => {
    const denied = await requireAdmin(req); if (denied) return denied;
    requireRate(`refund:${clientIp(req)}`, 30, 60_000);
    const body = await readJson(req, 4096);
    const participantId = typeof body.participantId === "string" ? body.participantId : "";
    const duplicateId = typeof body.duplicateId === "string" ? body.duplicateId : "";
    if (!participantId === !duplicateId) throw new HttpError(400, "Indica participantId o duplicateId.");
    const refunded = await withDbLock((db) => {
      const now = new Date().toISOString();
      if (participantId) {
        const p = db.participants.find((x) => x.id === participantId);
        if (!p || !p.refundOwed) throw new HttpError(404, "No hay reembolso pendiente para este integrante.");
        if (p.refundPaidAt) throw new HttpError(409, "Este reembolso ya se registró como devuelto.");
        p.refundPaidAt = now;
        return { amount: p.refundOwed, refundedAt: now };
      }
      const d = db.duplicatePayments.find((x) => x.id === duplicateId);
      if (!d) throw new HttpError(404, "Pago doble no encontrado.");
      if (d.refundedAt) throw new HttpError(409, "Este pago doble ya se registró como devuelto.");
      d.refundedAt = now;
      return { amount: d.amount, refundedAt: now };
    });
    return NextResponse.json({ ok: true, ...refunded });
  });
}
