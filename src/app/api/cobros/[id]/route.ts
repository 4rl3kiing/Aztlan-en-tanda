import { NextResponse } from "next/server";
import { readDb } from "@/lib/db";
import { requireOrganizer } from "@/lib/auth";
import { saleDto, vendorDto } from "@/lib/dto";
import { handle } from "@/lib/http";
import { requireOwnedSale } from "@/lib/ownership";
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const org = await requireOrganizer(req); if ("denied" in org) return org.denied;
    const { id } = await params;
    const db = await readDb();
    const sale = requireOwnedSale(db, org.phone, id);
    return NextResponse.json({ sale: { ...saleDto(sale), receiptFolio: db.receipts.find((r) => r.operationId === sale.id)?.folio ?? null }, vendor: vendorDto(db.vendors.find((v) => v.id === sale.vendorId)) });
  });
}
