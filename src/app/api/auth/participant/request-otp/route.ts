import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { hashSecretCode, isSameOrigin } from "@/lib/auth";
import { uid, withDbLock } from "@/lib/db";
import { handle, readJson, requireRate, clientIp, HttpError } from "@/lib/http";
import { closedDemoPhones, deliverOtp, otpDeliveryConfigured, showsCodeOnScreen } from "@/lib/otp-delivery";
const OTP_PER_DAY = 10;
export async function POST(req: Request) {
  return handle(async () => {
    if (!isSameOrigin(req)) return NextResponse.json({ error: "Origen no permitido." }, { status: 403 });
    const body = await readJson(req, 4096);
    const phone = String(body.phone ?? "").replace(/\D/g, "");
    if (!/^\d{10}$/.test(phone)) throw new HttpError(400, "Se requiere un teléfono de 10 dígitos.");
    requireRate(`otp-ip:${clientIp(req)}`, 10, 600_000);
    requireRate(`otp-phone:${phone}`, 3, 600_000);
    if (!otpDeliveryConfigured()) return NextResponse.json({ error: "La entrega de códigos no está configurada." }, { status: 503 });
    const closed = closedDemoPhones();
    if (closed && !closed.has(phone)) return NextResponse.json({ error: "Esta es una demo cerrada: este celular no está autorizado." }, { status: 403 });
    const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
    await withDbLock((db) => {
      // Tope diario por teléfono guardado en la base (no en memoria): sobrevive
      // reinicios y varias instancias. 10 códigos × 5 intentos = 50 intentos al día.
      const now = Date.now(); const key = `otp-day:${phone}`;
      const day = db.loginAttempts.find((a) => a.key === key && a.resetAt > now);
      if (day && day.count >= OTP_PER_DAY) throw new HttpError(429, "Demasiados códigos pedidos para este teléfono hoy. Intenta mañana.");
      if (day) day.count++; else { db.loginAttempts = db.loginAttempts.filter((a) => a.key !== key); db.loginAttempts.push({ key, count: 1, resetAt: now + 864e5 }); }
      db.otpChallenges = db.otpChallenges.filter((c) => c.phone !== phone);
      db.otpChallenges.push({ id: uid("otp"), phone, codeHash: hashSecretCode(`otp:${phone}`, code), expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(), attempts: 0, consumedAt: null, createdAt: new Date().toISOString() });
    });
    await deliverOtp(phone, code);
    // Respuesta genérica: no confirma registro. El código solo se muestra en
    // pantalla con entrega "demo" (modo mock con APP_URL local, sin dinero
    // real) o "cerrada" (solo los celulares autorizados para grabar la demo).
    return NextResponse.json({ ok: true, message: "Si el teléfono puede recibir códigos, se envió uno.", ...(showsCodeOnScreen(phone) ? { demoCode: code } : {}) });
  });
}
