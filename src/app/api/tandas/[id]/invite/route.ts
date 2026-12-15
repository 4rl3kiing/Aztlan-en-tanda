import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { hashSecretCode, requireOrganizer } from "@/lib/auth";
import { requireOwnedTanda } from "@/lib/ownership";
import { uid, withDbLock } from "@/lib/db";
import { handle, readJson, requireRate, clientIp, HttpError } from "@/lib/http";
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const org = await requireOrganizer(req); if ("denied" in org) return org.denied;
    requireRate(`invite:${clientIp(req)}`, 30, 60_000);
    const { id } = await params;
    const body = await readJson(req, 4096);
    const phone = String(body.phone ?? "").replace(/\D/g, "");
    if (!/^\d{10}$/.test(phone)) throw new HttpError(400, "Se requiere un teléfono de 10 dígitos.");
    const code = crypto.randomBytes(18).toString("base64url");
    await withDbLock((db) => {
      requireOwnedTanda(db, org.phone, id);
      db.invitations = db.invitations.filter((i) => !(i.tandaId === id && i.phone === phone));
      db.invitations.push({ id: uid("inv"), tandaId: id, phone, codeHash: hashSecretCode(`invite:${id}:${phone}`, code), expiresAt: new Date(Date.now() + 7 * 24 * 3600_000).toISOString(), consumedAt: null, createdAt: new Date().toISOString() });
    });
    // El código se muestra una sola vez a la organizadora, que lo entrega por
    // su canal de confianza. En la base solo vive su hash.
    return NextResponse.json({ invitationCode: code, expiresInDays: 7 }, { status: 201 });
  });
}
