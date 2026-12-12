import { NextResponse } from "next/server";
import { readDb } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { saleDto, vendorDto } from "@/lib/dto";
import { handle, HttpError } from "@/lib/http";
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const denied = await requireAdmin(req); if (denied) return denied;
    const { id } = await params;
    const db = await readDb();
    const sale = db.sales.find((s) => s.id === id);
    if (!sale) throw new HttpError(404, "Cobro no encontrado.");
    return NextResponse.json({ sale: { ...saleDto(sale), receiptFolio: db.receipts.find((r) => r.operationId === sale.id)?.folio ?? null }, vendor: vendorDto(db.vendors.find((v) => v.id === sale.vendorId)) });
  });
}
