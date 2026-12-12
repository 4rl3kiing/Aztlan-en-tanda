import { NextResponse } from "next/server";
import { isSameOrigin, login } from "@/lib/auth";
import { handle, readJson, requireRate, clientIp } from "@/lib/http";
export async function POST(req: Request) {
  return handle(async () => {
    if (!isSameOrigin(req)) return NextResponse.json({ error: "Origen no permitido." }, { status: 403 });
    requireRate(`login-ip:${clientIp(req)}`, 20, 60_000);
    const body = await readJson(req, 4096);
    return login(req, body.password);
  });
}
