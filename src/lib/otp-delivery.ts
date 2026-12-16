import crypto from "node:crypto";
import { isDemoEnvironment } from "./config";
/** Entrega OTP: proveedor externo por webhook firmado, o demo local explícita.
 * Nunca devuelve el código en una respuesta API. */
/** Demo cerrada: sin proveedor de SMS, el código se muestra en pantalla, pero
 * solo para los celulares de AZTLAN_CLOSED_DEMO_PHONES (de 1 a 5, separados por
 * coma). Sirve para grabar un cobro real con Pey; cualquier otro celular queda
 * fuera. Se apaga quitando la variable. */
export function closedDemoPhones(): Set<string> | null {
  if (process.env.AZTLAN_OTP_DELIVERY !== "cerrada") return null;
  const list = (process.env.AZTLAN_CLOSED_DEMO_PHONES ?? "").split(",").map((p) => p.trim()).filter(Boolean);
  if (list.length < 1 || list.length > 5 || !list.every((p) => /^\d{10}$/.test(p))) return null;
  return new Set(list);
}
export function isClosedDemo(): boolean { return closedDemoPhones() !== null; }
/** El código se puede mostrar en pantalla para este celular. */
export function showsCodeOnScreen(phone: string): boolean {
  const mode = process.env.AZTLAN_OTP_DELIVERY;
  if (mode === "demo") return isDemoEnvironment();
  return closedDemoPhones()?.has(phone) ?? false;
}
export async function deliverOtp(phone: string, code: string): Promise<void> {
  const mode = process.env.AZTLAN_OTP_DELIVERY;
  if (mode === "cerrada") {
    if (!closedDemoPhones()?.has(phone)) throw new Error("config");
    return; // se muestra en pantalla (ver request-otp)
  }
  if (mode === "demo") {
    if (!isDemoEnvironment()) throw new Error("config");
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
  if (mode === "demo") return isDemoEnvironment();
  if (mode === "cerrada") return isClosedDemo();
  if (mode === "webhook") return !!process.env.AZTLAN_OTP_WEBHOOK_URL && (process.env.AZTLAN_OTP_WEBHOOK_SECRET?.length ?? 0) >= 16;
  return false;
}
