import { NextResponse } from "next/server";
import { readDb } from "@/lib/db";
import { requireOrganizer } from "@/lib/auth";
import { vendorSummary } from "@/lib/ratings";
import { publicUrl, qrFor } from "@/lib/links";
import { handle } from "@/lib/http";
/** Para el vendedor: su calificación y el QR de su puesto para mostrarlo a los clientes. */
export async function GET(req: Request) {
  return handle(async () => {
    const org = await requireOrganizer(req); if ("denied" in org) return org.denied;
    const params = new URL(req.url).searchParams;
    const stallName = (params.get("stallName") ?? "").trim();
    const db = await readDb();
    if (params.get("list") === "1") {
      // Puestos con ventas (no los grupos de tandas), para elegir con un toque.
      const stalls = db.vendors.filter((v) => v.ownerPhone === org.phone && db.sales.some((x) => x.vendorId === v.id)).map((v) => ({ vendorName: v.name, stallName: v.stallName }));
      return NextResponse.json({ stalls });
    }
    const vendor = db.vendors.find((v) => v.ownerPhone === org.phone && v.stallName === stallName);
    if (!vendor) return NextResponse.json({ vendor: null });
    const url = publicUrl(req, `/puesto/${vendor.id}`);
    return NextResponse.json({ vendor: vendorSummary(db, vendor.id), profileUrl: url, qrImage: await qrFor(url) });
  });
}
