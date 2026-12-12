import { NextResponse } from "next/server";
import { requireActor } from "@/lib/auth";
import { isMockMode } from "@/lib/pey";
import { handle } from "@/lib/http";
/** Quién soy: el rol de la sesión y si la app corre en modo demo. */
export async function GET(req: Request) {
  return handle(async () => {
    const auth = await requireActor(req);
    if ("denied" in auth) return NextResponse.json({ role: null, demo: isMockMode() });
    const a = auth.actor;
    return NextResponse.json({ role: a.role, demo: isMockMode(), ...(a.role === "participant" ? { phone: `${a.subject.slice(0, 2)}******${a.subject.slice(-2)}` } : {}) });
  });
}
