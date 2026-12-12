import { NextResponse } from "next/server";
import { readDb, reliability } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { handle, requireRate, clientIp, HttpError } from "@/lib/http";
/** Puntualidad de un celular en tandas anteriores, antes de invitarlo. Solo organizadora. */
export async function GET(req: Request) {
  return handle(async () => {
    const denied = await requireAdmin(req); if (denied) return denied;
    requireRate(`reputation:${clientIp(req)}`, 60, 60_000);
    const phone = (new URL(req.url).searchParams.get("phone") ?? "").replace(/\D/g, "");
    if (!/^\d{10}$/.test(phone)) throw new HttpError(400, "Celular de 10 dígitos.");
    const db = await readDb();
    return NextResponse.json({ reliability: reliability(db, phone) });
  });
}
