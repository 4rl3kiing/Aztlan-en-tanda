import { NextResponse } from "next/server";
import { readDb } from "@/lib/db";
import { requireOrganizer } from "@/lib/auth";
import { ratingToken } from "@/lib/ratings";
import { publicUrl, qrFor } from "@/lib/links";
import { handle, HttpError } from "@/lib/http";
import { requireOwnedSale } from "@/lib/ownership";
/** Enlace y QR para que el cliente que ya pagó califique el puesto. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const org = await requireOrganizer(req); if ("denied" in org) return org.denied;
    const { id } = await params;
    const db = await readDb();
    const sale = requireOwnedSale(db, org.phone, id);
    if (sale.status !== "pagado") throw new HttpError(409, "El cliente califica después de pagar.");
    const url = publicUrl(req, `/calificar/${sale.id}?t=${ratingToken(sale.id)}`);
    return NextResponse.json({ url, qrImage: await qrFor(url), rated: db.ratings.some((r) => r.saleId === sale.id), receiptFolio: db.receipts.find((r) => r.operationId === sale.id)?.folio ?? null });
  });
}
