import { NextResponse } from "next/server";
import { readDb } from "@/lib/db";
import { vendorSummary } from "@/lib/ratings";
import { handle, requireRate, clientIp, HttpError } from "@/lib/http";
import { assertAppConfiguration } from "@/lib/config";
/** Perfil público del puesto: lo revisa cualquiera antes de comprar. */
export async function GET(req: Request, { params }: { params: Promise<{ vendorId: string }> }) {
  return handle(async () => {
    assertAppConfiguration();
    requireRate(`vendor-view:${clientIp(req)}`, 120, 60_000);
    const { vendorId } = await params;
    const summary = vendorSummary(await readDb(), vendorId);
    if (!summary) throw new HttpError(404, "Puesto no encontrado.");
    return NextResponse.json({ vendor: summary });
  });
}
