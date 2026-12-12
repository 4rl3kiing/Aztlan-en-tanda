import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { assertAppConfiguration, appUrl, isProductionLike, secureCookieEnabled } from "./config";
import { readDb, withDbLock } from "./db";
import { clientIp, HttpError } from "./http";

const SESSION_SECONDS = 8 * 60 * 60;
export type Actor = { role: "admin"; subject: "admin" } | { role: "participant"; subject: string };
function cookieName(role: "admin" | "participant"): string {
  const base = role === "admin" ? "aztlan_session" : "aztlan_participant_session";
  return secureCookieEnabled() ? `__Host-${base}` : base;
}
function secret(): string { assertAppConfiguration(); return process.env.AZTLAN_SESSION_SECRET!; }
function signature(value: string): string { return crypto.createHmac("sha256", secret()).update(value).digest("base64url"); }
export function safeEqual(a: string, b: string): boolean {
  return crypto.timingSafeEqual(crypto.createHash("sha256").update(a).digest(), crypto.createHash("sha256").update(b).digest());
}
function cookieValue(req: Request, name: string): string | undefined {
  const raw = req.headers.get("cookie") ?? "";
  // Solo el nombre exacto: aceptar la variante sin __Host- anularía la
  // protección del prefijo (una cookie plantada desde un subdominio).
  for (const part of raw.split(";").map((v) => v.trim())) {
    if (part.startsWith(name + "=")) return part.slice(name.length + 1);
  }
  return undefined;
}
interface Parsed { actor: Actor; nonce: string; expires: number }
function parseSession(req: Request, role: "admin" | "participant"): Parsed | null {
  try { assertAppConfiguration(); } catch { return null; }
  const token = cookieValue(req, cookieName(role));
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 5) return null;
  const [expiresRaw, nonce, tokenRole, subjectB64, supplied] = parts;
  const expires = Number(expiresRaw);
  if (!/^\d+$/.test(expiresRaw) || expires <= Math.floor(Date.now() / 1000) || !nonce || tokenRole !== role) return null;
  let subject: string;
  try { subject = Buffer.from(subjectB64, "base64url").toString("utf8"); } catch { return null; }
  if (role === "admin" && subject !== "admin") return null;
  if (role === "participant" && !/^\d{10}$/.test(subject)) return null;
  if (!safeEqual(supplied, signature(`${expiresRaw}.${nonce}.${tokenRole}.${subjectB64}`))) return null;
  return { actor: { role, subject } as Actor, nonce, expires };
}
async function actorFrom(req: Request): Promise<Actor | null> {
  const parsed = parseSession(req, "admin") ?? parseSession(req, "participant");
  if (!parsed) return null;
  const db = await readDb();
  if (db.revokedSessions.some((s) => s.nonce === parsed.nonce)) return null;
  return parsed.actor;
}
export function isSameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    const configured = appUrl();
    const expectedHost = configured?.host ?? req.headers.get("host");
    if (!expectedHost || parsed.host !== expectedHost) return false;
    if (isProductionLike() || secureCookieEnabled()) return parsed.protocol === "https:";
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch { return false; }
}
function checkMutationOrigin(req: Request): NextResponse | null {
  if (req.method !== "GET" && req.method !== "HEAD" && !isSameOrigin(req)) {
    return NextResponse.json({ error: "Solicitud de origen no permitido." }, { status: 403 });
  }
  return null;
}
export async function requireAdmin(req: Request): Promise<NextResponse | null> {
  try { assertAppConfiguration(); } catch { return NextResponse.json({ error: "Configuración del servidor incompleta." }, { status: 503 }); }
  const actor = await actorFrom(req).catch(() => null);
  if (!actor || actor.role !== "admin") return NextResponse.json({ error: "Autenticación requerida." }, { status: 401 });
  return checkMutationOrigin(req);
}
export async function requireActor(req: Request): Promise<{ actor: Actor } | { denied: NextResponse }> {
  try { assertAppConfiguration(); } catch { return { denied: NextResponse.json({ error: "Configuración del servidor incompleta." }, { status: 503 }) }; }
  const actor = await actorFrom(req).catch(() => null);
  if (!actor) return { denied: NextResponse.json({ error: "Autenticación requerida." }, { status: 401 }) };
  const origin = checkMutationOrigin(req);
  if (origin) return { denied: origin };
  return { actor };
}
function issueSession(actor: Actor): NextResponse {
  const expires = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
  const nonce = crypto.randomBytes(24).toString("base64url");
  const subjectB64 = Buffer.from(actor.subject, "utf8").toString("base64url");
  const payload = `${expires}.${nonce}.${actor.role}.${subjectB64}`;
  const response = NextResponse.json({ ok: true, role: actor.role });
  response.cookies.set(cookieName(actor.role), `${payload}.${signature(payload)}`, {
    httpOnly: true, secure: secureCookieEnabled(), sameSite: "lax", path: "/", maxAge: SESSION_SECONDS,
  });
  return response;
}
export async function login(req: Request, password: unknown): Promise<NextResponse> {
  try { assertAppConfiguration(); } catch { return NextResponse.json({ error: "Configuración del servidor incompleta." }, { status: 503 }); }
  const key = `login:${clientIp(req)}`;
  const now = Date.now();
  const limited = await withDbLock((db) => {
    db.loginAttempts = db.loginAttempts.filter((a) => a.resetAt > now);
    const attempt = db.loginAttempts.find((a) => a.key === key);
    return !!attempt && attempt.count >= 5;
  });
  if (limited) return NextResponse.json({ error: "Demasiados intentos. Intenta de nuevo en un minuto." }, { status: 429 });
  if (!safeEqual(typeof password === "string" ? password : "", process.env.AZTLAN_ADMIN_PASSWORD!)) {
    await withDbLock((db) => {
      const attempt = db.loginAttempts.find((a) => a.key === key);
      if (!attempt || attempt.resetAt <= now) db.loginAttempts.push({ key, count: 1, resetAt: now + 60_000 });
      else attempt.count++;
      if (db.loginAttempts.length > 1000) db.loginAttempts = db.loginAttempts.slice(-1000);
    });
    return NextResponse.json({ error: "Credenciales incorrectas." }, { status: 401 });
  }
  await withDbLock((db) => { db.loginAttempts = db.loginAttempts.filter((a) => a.key !== key); });
  return issueSession({ role: "admin", subject: "admin" });
}
export function issueParticipantSession(phone: string): NextResponse {
  return issueSession({ role: "participant", subject: phone });
}
export async function logout(req: Request): Promise<NextResponse> {
  const parsed = parseSession(req, "admin") ?? parseSession(req, "participant");
  if (parsed) {
    await withDbLock((db) => {
      if (!db.revokedSessions.some((s) => s.nonce === parsed.nonce)) db.revokedSessions.push({ nonce: parsed.nonce, expiresAt: parsed.expires });
    }).catch(() => {});
  }
  const response = NextResponse.json({ ok: true });
  for (const role of ["admin", "participant"] as const) {
    response.cookies.set(cookieName(role), "", { httpOnly: true, secure: secureCookieEnabled(), sameSite: "lax", path: "/", maxAge: 0 });
  }
  return response;
}
export function hashSecretCode(scope: string, code: string): string {
  return crypto.createHmac("sha256", secret()).update(`${scope}:${code}`).digest("hex");
}
export function verifySecretCode(scope: string, code: string, expectedHash: string): boolean {
  return safeEqual(hashSecretCode(scope, code), expectedHash);
}
export { HttpError };
