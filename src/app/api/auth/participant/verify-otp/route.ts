import { NextResponse } from "next/server";
import { isSameOrigin, issueParticipantSession, verifySecretCode } from "@/lib/auth";
import { uid, withDbLock } from "@/lib/db";
import { handle, readJson, requireRate, clientIp, HttpError } from "@/lib/http";
export async function POST(req: Request) {
  return handle(async () => {
    if (!isSameOrigin(req)) return NextResponse.json({ error: "Origen no permitido." }, { status: 403 });
    const body = await readJson(req, 4096);
    const phone = String(body.phone ?? "").replace(/\D/g, "");
    const code = String(body.code ?? "");
    if (!/^\d{10}$/.test(phone) || !/^\d{6}$/.test(code)) throw new HttpError(400, "Teléfono o código inválido.");
    requireRate(`otp-verify-ip:${clientIp(req)}`, 20, 600_000);
    const ok = await withDbLock((db) => {
      const challenge = db.otpChallenges.find((c) => c.phone === phone && !c.consumedAt);
      if (!challenge || new Date(challenge.expiresAt).getTime() <= Date.now()) return false;
      challenge.attempts++;
      if (challenge.attempts > 5) { challenge.consumedAt = new Date().toISOString(); return false; }
      if (!verifySecretCode(`otp:${phone}`, code, challenge.codeHash)) return false;
      challenge.consumedAt = new Date().toISOString();
      if (!db.participantAccounts.some((a) => a.phone === phone)) {
        db.participantAccounts.push({ id: uid("acc"), phone, createdAt: new Date().toISOString() });
      }
      return true;
    });
    if (!ok) return NextResponse.json({ error: "Código incorrecto o vencido." }, { status: 401 });
    return issueParticipantSession(phone);
  });
}
