import { NextResponse } from "next/server";
import { getTandaDetail, turnStatuses, uid, updateTandaStatus, withDbLock } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { handle, readJson, requireRate, clientIp, strictInt, HttpError } from "@/lib/http";
const METHODS = ["transferencia", "efectivo", "codi"] as const;
/** Registrar la entrega de la bolsa de un turno completo a quien le toca. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const denied = await requireAdmin(req); if (denied) return denied;
    requireRate(`payout:${clientIp(req)}`, 30, 60_000);
    const { id } = await params;
    const body = await readJson(req, 4096);
    const turn = strictInt(body.turn);
    const method = String(body.method ?? "");
    const reference = String(body.reference ?? "").trim();
    if (!Number.isSafeInteger(turn) || turn < 1 || !(METHODS as readonly string[]).includes(method) || reference.length > 80) {
      throw new HttpError(400, "Turno, forma de entrega (transferencia, efectivo o codi) y referencia de hasta 80 caracteres.");
    }
    const payout = await withDbLock((db) => {
      const detail = getTandaDetail(db, id);
      if (!detail) throw new HttpError(404, "Tanda no encontrada.");
      const status = turnStatuses(db, detail.tanda).find((t) => t.turn === turn);
      if (!status) throw new HttpError(404, "Turno no encontrado.");
      if (!status.complete) throw new HttpError(409, "El turno todavía no está completo: faltan pagos.");
      if (!status.recipientId) throw new HttpError(409, "Este turno no tiene integrante que lo reciba.");
      if (db.payouts.some((o) => o.tandaId === id && o.turn === turn)) throw new HttpError(409, "La bolsa de este turno ya se registró como entregada.");
      const entry = { id: uid("out"), tandaId: id, turn, participantId: status.recipientId, amount: status.collected, method: method as typeof METHODS[number], reference, deliveredAt: new Date().toISOString() };
      db.payouts.push(entry);
      updateTandaStatus(db, detail.tanda);
      return entry;
    });
    return NextResponse.json({ payout: { turn: payout.turn, amount: payout.amount, method: payout.method, deliveredAt: payout.deliveredAt } }, { status: 201 });
  });
}
