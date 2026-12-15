import { NextResponse } from "next/server";
import { withDbLock } from "@/lib/db";
import { requireOrganizer } from "@/lib/auth";
import { reserveAttempt, callPey, finalizeAttempt, failAttempt, chargeView } from "@/lib/charges";
import { saleDto } from "@/lib/dto";
import { requireOwnedSale } from "@/lib/ownership";
import { handle, readJson, requireRate, clientIp, HttpError } from "@/lib/http";
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const org = await requireOrganizer(req); if ("denied" in org) return org.denied;
    requireRate(`pay-sale:${clientIp(req)}`, 30, 60_000);
    const { id } = await params;
    const body = await readJson(req);
    const method = body.method === "push" ? "push" : "qr";
    const phone = String(body.phone ?? "").replace(/\D/g, "");
    if (method === "push" && !/^\d{10}$/.test(phone)) throw new HttpError(400, "Para el cobro por push se requiere un teléfono de 10 dígitos.");
    // Fase 1: reservar dentro de la transacción (sin HTTP externo).
    const reserved = await withDbLock((db) => {
      const sale = requireOwnedSale(db, org.phone, id);
      if (sale.status === "pagado") throw new HttpError(409, "Este cobro ya está pagado.");
      const attempt = reserveAttempt(db, { kind: "cobro", operationId: sale.id, method, amount: sale.amount, numRef: sale.numRef, concept: sale.description, phone: method === "push" ? phone : undefined });
      sale.activeAttemptId = attempt.id; sale.chargeMethod = method;
      return { attempt: { ...attempt }, sale: { ...sale } };
    });
    // Fase 2: Pey fuera del lock.
    let charge;
    try { charge = await callPey(reserved.attempt, phone); }
    catch {
      await withDbLock((db) => failAttempt(db, reserved.attempt.id)).catch(() => {});
      return NextResponse.json({ error: "No fue posible crear el cobro con Pey. Verifica la configuración y consulta los registros del servidor." }, { status: 502 });
    }
    // Fase 3: finalizar en otra transacción.
    const sale = await withDbLock((db) => {
      finalizeAttempt(db, reserved.attempt.id, charge);
      const found = db.sales.find((s) => s.id === id)!;
      return saleDto(found);
    });
    return NextResponse.json({ sale, charge: chargeView(reserved.attempt.id, charge), hint: charge.mode === "mock" ? "Modo demo: usa \"Simular pago\" para confirmar sin dinero real." : "Paga desde tu app bancaria. Pey confirmará por webhook." });
  });
}
