import { NextResponse } from "next/server";
import { createTanda, isOverdue, readDb, turnStatuses, withDbLock } from "@/lib/db";
import { todayMx } from "@/lib/types";
import { requireOrganizer } from "@/lib/auth";
import { tandaDto } from "@/lib/dto";
import { ownedVendorIds } from "@/lib/ownership";
import { handle, readJson, requireRate, clientIp, validDate, strictInt, HttpError } from "@/lib/http";
export async function GET(req: Request) {
  return handle(async () => {
    const org = await requireOrganizer(req); if ("denied" in org) return org.denied;
    const db = await readDb();
    const today = todayMx();
    const mine = ownedVendorIds(db, org.phone);
    return NextResponse.json({ tandas: db.tandas.filter((t) => mine.has(t.vendorId)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((t) => {
      const turns = turnStatuses(db, t);
      const current = turns.find((x) => x.isCurrent);
      const members = db.participants.filter((p) => p.tandaId === t.id && p.status !== "abandonado");
      const overdueMembers = members.filter((m) => m.status === "activo" && db.payments.some((p) => p.participantId === m.id && isOverdue(t, p, today))).length;
      const toDeliver = turns.filter((x) => x.complete && !x.payout && x.recipientId).length;
      const pendingAlerts = db.accountAlerts.filter((a) => a.tandaId === t.id && a.status === "pendiente").length;
      return { ...tandaDto(t, db.vendors.find((v) => v.id === t.vendorId) ?? null), pendingAlerts, activeCount: members.length, currentTurn: current ? { turn: current.turn, recipientName: current.recipientName, dueDate: current.dueDate, paidCount: current.paidCount, memberCount: current.memberCount } : null, overdueMembers, toDeliver, deliveredTurns: turns.filter((x) => x.payout).length };
    }) });
  });
}
export async function POST(req: Request) {
  return handle(async () => {
    const org = await requireOrganizer(req); if ("denied" in org) return org.denied;
    requireRate(`create-tanda:${clientIp(req)}`, 30, 60_000);
    const body = await readJson(req);
    const organizerName = String(body.organizerName ?? "").trim();
    const groupName = String(body.groupName ?? "").trim();
    const amountPerTurn = strictInt(body.amountPerTurn);
    const members = strictInt(body.members);
    const startDate = String(body.startDate ?? "");
    if (!organizerName || organizerName.length > 80 || !groupName || groupName.length > 100 || !Number.isSafeInteger(amountPerTurn) || amountPerTurn < 1 || amountPerTurn > 1_000_000 || !Number.isSafeInteger(members) || members < 2 || members > 20 || !validDate(startDate) || !["semanal", "quincenal"].includes(String(body.cadence))) {
      throw new HttpError(400, "Datos inválidos. Monto entero, entre 2 y 20 integrantes, cadencia válida y fecha real requerida.");
    }
    const tanda = await withDbLock((db) => createTanda(db, { ownerPhone: org.phone, organizerName, groupName, amountPerTurn, members, cadence: body.cadence as "semanal" | "quincenal", startDate, guarantee: body.guarantee === true }));
    return NextResponse.json({ tanda: tandaDto(tanda) }, { status: 201 });
  });
}
