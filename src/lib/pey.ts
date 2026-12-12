import crypto from "node:crypto";
import QRCode from "qrcode";
import { assertAppConfiguration, isMockMode } from "./config";
export { isMockMode };
export function assertPeyConfiguration(): void { assertAppConfiguration(); }
const PEY_BASE = "https://api.pey.mx";

/** Cobro creado en Pey. Según la API real (docs.pey.mx/openapi.json):
 * - QR (POST /codi/qr → 201 { id, qrString, qrImage }): `qrId` es el IDC del
 *   QR; todavía no hay transacción: cada pago llega por webhook con su propio
 *   `transactionId` y el `codiQrId` del QR.
 * - Push (POST /codi/pn → 200 { transactionId, codiId }): `transactionId` ya
 *   existe y el webhook lo repite. */
export interface PeyCharge {
  transactionId: string | null;
  qrId: string | null;
  numRef: string; amount: number; concept: string;
  /** Texto del QR CoDi (lo que codifica la imagen). Vacío en push. */
  qr: string;
  /** Imagen PNG del QR como data URL, lista para <img>. Null en push. */
  qrImage: string | null;
  mode: "mock" | "real"; method: "qr" | "push"; expiresAt: string;
}
export function chargeExpirationSeconds(): number {
  const raw = Number(process.env.AZTLAN_CHARGE_EXPIRATION_SECONDS ?? 3600);
  if (isMockMode() && Number.isSafeInteger(raw) && raw >= 1 && raw <= 86400) return raw;
  return Number.isSafeInteger(raw) ? Math.min(86400, Math.max(360, raw)) : 3600;
}
export function sanitizeConcept(concept: string): string { return concept.slice(0, 40); }
export function sanitizeNumRef(numRef: string): string { return numRef.replace(/\D/g, "").slice(0, 7) || "1000000"; }
function mockId(prefix: string, key: string): string {
  return `${prefix}-${crypto.createHash("sha256").update(key).digest("hex").slice(0, 26)}`;
}
async function qrDataUrl(text: string): Promise<string> {
  return QRCode.toDataURL(text, { margin: 1, width: 320, errorCorrectionLevel: "M" });
}
function headers(): Record<string, string> {
  return { Authorization: `Bearer ${process.env.PEY_API_KEY}`, "Content-Type": "application/json", Accept: "application/json" };
}
export interface ChargeInput { amount: number; concept: string; numRef: string; expiration?: number; idempotencyKey: string; attemptId: string }

export async function createQrCharge(input: ChargeInput): Promise<PeyCharge> {
  assertPeyConfiguration();
  const concept = sanitizeConcept(input.concept); const numRef = sanitizeNumRef(input.numRef);
  const expiration = input.expiration ?? chargeExpirationSeconds();
  const expiresAt = new Date(Date.now() + expiration * 1000).toISOString();
  if (isMockMode()) {
    const qrId = mockId("mock-qr", input.idempotencyKey);
    const qr = `CODI-DEMO|${qrId}|${input.amount}MXN|${numRef}`;
    return { transactionId: null, qrId, numRef, amount: input.amount, concept, qr, qrImage: await qrDataUrl(qr), mode: "mock", method: "qr", expiresAt };
  }
  const res = await fetch(`${PEY_BASE}/codi/qr`, {
    method: "POST", headers: headers(),
    body: JSON.stringify({ amount: input.amount, concept, expiration: Math.max(360, expiration), numRef, generateImage: true, metadata: { aztlanAttemptId: input.attemptId } }),
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`Pey QR devolvió HTTP ${res.status}.`);
  const data = await res.json() as Record<string, unknown>;
  const qrId = typeof data.id === "string" ? data.id : "";
  const qr = typeof data.qrString === "string" ? data.qrString : "";
  if (!qrId || !qr) throw new Error("La respuesta de Pey no contiene id y qrString.");
  const image = typeof data.qrImage === "string" && /^[A-Za-z0-9+/=]+$/.test(data.qrImage) ? `data:image/png;base64,${data.qrImage}` : await qrDataUrl(qr);
  return { transactionId: null, qrId, numRef, amount: input.amount, concept, qr, qrImage: image, mode: "real", method: "qr", expiresAt };
}

export async function createPushCharge(input: ChargeInput & { phoneNumber: string }): Promise<PeyCharge> {
  assertPeyConfiguration();
  const concept = sanitizeConcept(input.concept); const numRef = sanitizeNumRef(input.numRef);
  const expiration = input.expiration ?? chargeExpirationSeconds();
  const expiresAt = new Date(Date.now() + expiration * 1000).toISOString();
  const phoneNumber = input.phoneNumber.replace(/\D/g, "");
  if (!/^\d{10}$/.test(phoneNumber)) throw new Error("El teléfono debe contener 10 dígitos.");
  if (isMockMode()) return { transactionId: mockId("mock-txn", input.idempotencyKey), qrId: null, numRef, amount: input.amount, concept, qr: "", qrImage: null, mode: "mock", method: "push", expiresAt };
  const res = await fetch(`${PEY_BASE}/codi/pn`, {
    method: "POST", headers: headers(),
    body: JSON.stringify({ amount: input.amount, concept, expiration: Math.max(360, expiration), numRef, phoneNumber, metadata: { aztlanAttemptId: input.attemptId } }),
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`Pey push devolvió HTTP ${res.status}.`);
  const data = await res.json() as Record<string, unknown>;
  const transactionId = typeof data.transactionId === "string" ? data.transactionId : "";
  if (!transactionId) throw new Error("La respuesta de Pey no contiene transactionId.");
  return { transactionId, qrId: null, numRef, amount: input.amount, concept, qr: "", qrImage: null, mode: "real", method: "push", expiresAt };
}

/** Pago confirmado según la API de Pey (para conciliar sin depender del webhook). */
export interface PeyPaidTransaction { transactionId: string; amount: number; datePaid: unknown }
const ULID = /^[0-9A-Za-z_-]{6,64}$/;

/** GET /transaction/codi/qr/{id}: pagos de un QR (hasta 20, el más reciente primero). */
export async function getPaidQrTransactions(qrId: string): Promise<PeyPaidTransaction[]> {
  assertPeyConfiguration();
  if (isMockMode() || !ULID.test(qrId)) return [];
  const res = await fetch(`${PEY_BASE}/transaction/codi/qr/${encodeURIComponent(qrId)}`, { headers: headers(), signal: AbortSignal.timeout(10_000) });
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`Pey transacciones QR devolvió HTTP ${res.status}.`);
  const data = await res.json() as { items?: Record<string, unknown>[] };
  return (data.items ?? [])
    .filter((t) => t.status === "PAID" && typeof t.id === "string")
    .map((t) => ({ transactionId: t.id as string, amount: Number(t.amount), datePaid: t.datePaid }));
}

/** GET /transaction/{id}: estado de una transacción (push). */
export async function getPaidTransaction(transactionId: string): Promise<PeyPaidTransaction | null> {
  assertPeyConfiguration();
  if (isMockMode() || !ULID.test(transactionId)) return null;
  const res = await fetch(`${PEY_BASE}/transaction/${encodeURIComponent(transactionId)}`, { headers: headers(), signal: AbortSignal.timeout(10_000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Pey transacción devolvió HTTP ${res.status}.`);
  const t = await res.json() as Record<string, unknown>;
  return t.status === "PAID" ? { transactionId, amount: Number(t.amount), datePaid: t.datePaid } : null;
}

/** datePaid llega como segundos Unix (ej. 1790724818) en los webhooks reales;
 * se aceptan también milisegundos o ISO. Devuelve ms o NaN. */
export function parseDatePaid(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value > 1e12 ? value : value * 1000;
  if (typeof value === "string" && /^\d+$/.test(value)) { const n = Number(value); return n > 1e12 ? n : n * 1000; }
  if (typeof value === "string") return new Date(value).getTime();
  return NaN;
}

/** Standard Webhooks: HMAC-SHA256 sobre id.timestamp.rawBody, firma Base64 v1.
 * Exige clave de al menos 16 bytes también en la ruta del webhook (N5). */
export function verifyWebhookSignature(rawBody: string, headers: Headers, nowSeconds = Math.floor(Date.now() / 1000)): boolean {
  const secret = process.env.PEY_WEBHOOK_SECRET; const id = headers.get("webhook-id") ?? ""; const timestamp = headers.get("webhook-timestamp") ?? ""; const signatures = headers.get("webhook-signature") ?? "";
  if (!secret?.startsWith("whsec_") || !id || !/^\d+$/.test(timestamp) || !signatures) return false;
  const key = Buffer.from(secret.slice(6), "base64");
  if (key.length < 16) return false;
  const time = Number(timestamp); if (!Number.isSafeInteger(time) || Math.abs(nowSeconds - time) > 300) return false;
  const expected = crypto.createHmac("sha256", key).update(`${id}.${timestamp}.${rawBody}`, "utf8").digest("base64");
  return signatures.split(" ").some((entry) => { const [version, value] = entry.split(",", 2); if (version !== "v1" || !value) return false; const a = Buffer.from(value); const b = Buffer.from(expected); return a.length === b.length && crypto.timingSafeEqual(a, b); });
}
