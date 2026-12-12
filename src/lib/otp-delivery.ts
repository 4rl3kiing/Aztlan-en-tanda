import crypto from "node:crypto";
import { isLocalAppUrl, isMockMode } from "./config";
/** Entrega OTP: proveedor externo por webhook firmado, o demo local explícita.
 * Nunca devuelve el código en una respuesta API. */
export async function deliverOtp(phone: string, code: string): Promise<void> {
  const mode = process.env.AZTLAN_OTP_DELIVERY;
  if (mode === "demo") {
    if (!isMockMode() || !isLocalAppUrl()) throw new Error("config");
    console.info(`[OTP demo] teléfono ${phone.slice(0,2)}******${phone.slice(-2)} código ${code}`);
    return;
  }
  if (mode === "webhook") {
    const url = process.env.AZTLAN_OTP_WEBHOOK_URL;
    const secret = process.env.AZTLAN_OTP_WEBHOOK_SECRET;
    if (!url || !secret || secret.length < 16) throw new Error("config");
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") throw new Error("config");
    const body = JSON.stringify({ phone, code, purpose: "aztlan-participant-login" });
    const sig = crypto.createHmac("sha256", secret).update(body).digest("hex");
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", "X-Aztlan-Signature": sig }, body, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error("otp delivery failed");
    return;
  }
  throw new Error("config");
}
export function otpDeliveryConfigured(): boolean {
  const mode = process.env.AZTLAN_OTP_DELIVERY;
  if (mode === "demo") return isMockMode() && isLocalAppUrl();
  if (mode === "webhook") return !!process.env.AZTLAN_OTP_WEBHOOK_URL && (process.env.AZTLAN_OTP_WEBHOOK_SECRET?.length ?? 0) >= 16;
  return false;
}
