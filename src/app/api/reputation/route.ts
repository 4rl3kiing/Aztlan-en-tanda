import { NextResponse } from "next/server";
import { readDb, reliability, withDbLock } from "@/lib/db";
import { requireOrganizer } from "@/lib/auth";
import { appendAudit } from "@/lib/audit";
import { requireOwnedTanda } from "@/lib/ownership";
import { handle, requireRate, clientIp, HttpError } from "@/lib/http";
/** Puntualidad de un celular en tandas anteriores, antes de invitarlo a una
 * tanda propia. Solo números (sin nombres ni tandas), y cada consulta queda en
 * la bitácora de esa tanda: con cuentas abiertas al público, nadie consulta a
 * escondidas ni fuera de una tanda suya. */
export async function GET(req: Request) {
  return handle(async () => {
    const org = await requireOrganizer(req); if ("denied" in org) return org.denied;
    requireRate(`reputation:${clientIp(req)}`, 60, 60_000);
    requireRate(`reputation-org:${org.phone}`, 30, 3_600_000);
    const params = new URL(req.url).searchParams;
    const phone = (params.get("phone") ?? "").replace(/\D/g, "");
    const tandaId = params.get("tandaId") ?? "";
    if (!/^\d{10}$/.test(phone)) throw new HttpError(400, "Celular de 10 dígitos.");
    requireOwnedTanda(await readDb(), org.phone, tandaId);
    const result = await withDbLock((db) => {
      requireOwnedTanda(db, org.phone, tandaId);
      appendAudit(db, tandaId, "consulta_puntualidad", `La organizadora consultó la puntualidad del celular ••${phone.slice(-4)} antes de invitarlo`, { terminacion: phone.slice(-4) });
      return reliability(db, phone);
    });
    return NextResponse.json({ reliability: result });
  });
}
