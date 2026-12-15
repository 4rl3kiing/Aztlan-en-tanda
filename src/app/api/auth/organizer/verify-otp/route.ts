import { NextResponse } from "next/server";
import { isSameOrigin, issueOrganizerSession } from "@/lib/auth";
import { consumeOtp } from "@/lib/otp";
import { handle, readJson, requireRate, clientIp, HttpError } from "@/lib/http";
/** Acceso de organizadora: el mismo código SMS que las integrantes (se pide en
 * /api/auth/participant/request-otp). Cualquier celular puede organizar; cada
 * organizadora ve solo sus propias tandas, puestos y cobros. */
export async function POST(req: Request) {
  return handle(async () => {
    if (!isSameOrigin(req)) return NextResponse.json({ error: "Origen no permitido." }, { status: 403 });
    const body = await readJson(req, 4096);
    const phone = String(body.phone ?? "").replace(/\D/g, "");
    const code = String(body.code ?? "");
    if (!/^\d{10}$/.test(phone) || !/^\d{6}$/.test(code)) throw new HttpError(400, "Teléfono o código inválido.");
    requireRate(`otp-verify-ip:${clientIp(req)}`, 20, 600_000);
    if (!(await consumeOtp(phone, code))) return NextResponse.json({ error: "Código incorrecto o vencido." }, { status: 401 });
    return issueOrganizerSession(phone);
  });
}
