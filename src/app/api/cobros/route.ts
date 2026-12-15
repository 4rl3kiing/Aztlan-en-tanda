import { NextResponse } from "next/server";
import { conciliationFor, createSale, readDb, withDbLock } from "@/lib/db";
import { requireOrganizer } from "@/lib/auth";
import { todayMx, mxDate } from "@/lib/types";
import { refundDto, saleDto } from "@/lib/dto";
import { ownedVendorIds, ownsDuplicate } from "@/lib/ownership";
import { handle, readJson, requireRate, clientIp, validDate, strictInt, HttpError } from "@/lib/http";
export async function GET(req: Request) {
  return handle(async () => {
    const org = await requireOrganizer(req); if ("denied" in org) return org.denied;
    const date = new URL(req.url).searchParams.get("date") ?? todayMx();
    if (!validDate(date)) throw new HttpError(400, "Fecha inválida.");
    const db = await readDb();
    const mine = ownedVendorIds(db, org.phone);
    const sales = db.sales.filter((s) => mine.has(s.vendorId) && mxDate(s.createdAt) === date)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((s) => ({ ...saleDto(s, db.vendors.find((v) => v.id === s.vendorId) ?? null), receiptFolio: db.receipts.find((r) => r.operationId === s.id)?.folio ?? null }));
    const duplicateRefunds = db.duplicatePayments.filter((d) => d.kind === "cobro" && ownsDuplicate(db, org.phone, d)).map(refundDto);
    return NextResponse.json({ date, sales, conciliation: conciliationFor(db, date, mine), duplicateRefunds });
  });
}
export async function POST(req: Request) {
  return handle(async () => {
    const org = await requireOrganizer(req); if ("denied" in org) return org.denied;
    requireRate(`create-sale:${clientIp(req)}`, 60, 60_000);
    const body = await readJson(req);
    const vendorName = String(body.vendorName ?? "").trim();
    const stallName = String(body.stallName ?? "").trim();
    const description = String(body.description ?? "").trim();
    const amount = strictInt(body.amount);
    if (!vendorName || vendorName.length > 80 || !stallName || stallName.length > 100 || !description || description.length > 160 || !Number.isSafeInteger(amount) || amount < 1 || amount > 1_000_000) {
      throw new HttpError(400, "Datos inválidos. Usa un monto entero entre $1 y $1,000,000 MXN y textos dentro de los límites.");
    }
    const sale = await withDbLock((db) => createSale(db, { ownerPhone: org.phone, vendorName, stallName, description, amount }));
    return NextResponse.json({ sale: saleDto(sale) }, { status: 201 });
  });
}
