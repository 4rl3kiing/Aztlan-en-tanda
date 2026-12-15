import { NextResponse } from "next/server";
import { withDbLock } from "@/lib/db";
import { requireOwnedTanda } from "@/lib/ownership";
import { requireOrganizer } from "@/lib/auth";
import { appendAudit } from "@/lib/audit";
import { handle, readJson, requireRate, clientIp, HttpError } from "@/lib/http";
/** La organizadora revisa una alerta de cuenta: la autoriza (p. ej. paga desde
 * la cuenta de su mamá y lo sabe) o la rechaza. Queda en la bitácora. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const org = await requireOrganizer(req); if ("denied" in org) return org.denied;
    requireRate(`alerts:${clientIp(req)}`, 30, 60_000);
    const { id } = await params;
    const body = await readJson(req, 2048);
    const alertId = String(body.alertId ?? "");
    const decision = body.decision === "autorizar" ? "autorizada" : body.decision === "rechazar" ? "rechazada" : null;
    const note = typeof body.note === "string" ? body.note.trim().slice(0, 140) : "";
    if (!decision) throw new HttpError(400, "Decisión: autorizar o rechazar.");
    const result = await withDbLock((db) => {
      requireOwnedTanda(db, org.phone, id, "Alerta no encontrada.");
      const alert = db.accountAlerts.find((a) => a.id === alertId && a.tandaId === id);
      if (!alert) throw new HttpError(404, "Alerta no encontrada.");
      if (alert.status !== "pendiente") throw new HttpError(409, "Esta alerta ya se revisó.");
      const p = db.participants.find((x) => x.id === alert.participantId);
      alert.status = decision; alert.resolvedAt = new Date().toISOString(); alert.note = note || null;
      appendAudit(db, id, "alerta_revisada", `La organizadora ${decision === "autorizada" ? "autorizó" : "rechazó"} la cuenta ${alert.account.bank} ••${alert.account.last4} de ${p?.name ?? "un integrante"}${note ? `: ${note}` : ""}`, { integrante: p?.name ?? null, decision, banco: alert.account.bank, terminacion: alert.account.last4 });
      return { status: alert.status };
    });
    return NextResponse.json({ ok: true, ...result });
  });
}
