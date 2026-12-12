import { NextResponse } from "next/server";
import { readDb, uid, withDbLock } from "@/lib/db";
import { isSameOrigin } from "@/lib/auth";
import { appendAudit } from "@/lib/audit";
import { checkRatingAccess, cleanComment } from "@/lib/ratings";
import { handle, readJson, requireRate, clientIp, strictInt, HttpError } from "@/lib/http";
import { assertAppConfiguration } from "@/lib/config";
import type { Rating } from "@/lib/types";
/** Público, sin cuenta: quien pagó con CoDi abre el enlace firmado de su compra. */
export async function GET(req: Request, { params }: { params: Promise<{ saleId: string }> }) {
  return handle(async () => {
    assertAppConfiguration();
    requireRate(`rate-view:${clientIp(req)}`, 60, 60_000);
    const { saleId } = await params;
    const t = new URL(req.url).searchParams.get("t") ?? "";
    const db = await readDb();
    const check = checkRatingAccess(db, saleId, t);
    if (!check.ok) throw new HttpError(check.status, check.error);
    const vendor = db.vendors.find((v) => v.id === check.sale.vendorId);
    return NextResponse.json({ vendor: vendor ? { id: vendor.id, name: vendor.name, stallName: vendor.stallName } : null, sale: { description: check.sale.description, amount: check.sale.amount, paidAt: check.sale.paidAt } });
  });
}
export async function POST(req: Request, { params }: { params: Promise<{ saleId: string }> }) {
  return handle(async () => {
    assertAppConfiguration();
    if (!isSameOrigin(req)) return NextResponse.json({ error: "Origen no permitido." }, { status: 403 });
    requireRate(`rate:${clientIp(req)}`, 20, 600_000);
    const { saleId } = await params;
    const body = await readJson(req, 2048);
    const stars = strictInt(body.stars);
    if (!Number.isSafeInteger(stars) || stars < 1 || stars > 5) throw new HttpError(400, "Elige de 1 a 5 estrellas.");
    const comment = cleanComment(body.comment);
    const saved = await withDbLock((db) => {
      const check = checkRatingAccess(db, saleId, String(body.t ?? ""));
      if (!check.ok) throw new HttpError(check.status, check.error);
      const rating: Rating = { id: uid("rat"), vendorId: check.sale.vendorId, saleId, stars: stars as Rating["stars"], comment, payerFp: check.sale.payerFp ?? null, createdAt: new Date().toISOString() };
      db.ratings.push(rating);
      const vendor = db.vendors.find((v) => v.id === check.sale.vendorId);
      appendAudit(db, null, "calificacion", `Calificación verificada de ${stars} estrella(s) para ${vendor?.stallName ?? "un puesto"} (compra de $${check.sale.amount} pagada por CoDi)`, { puesto: vendor?.stallName ?? null, estrellas: stars });
      return { vendorId: rating.vendorId };
    });
    return NextResponse.json({ ok: true, ...saved }, { status: 201 });
  });
}
