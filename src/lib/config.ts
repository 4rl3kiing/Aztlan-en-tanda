export class ConfigError extends Error {}
const LOCAL_HOSTS = new Set(["localhost","127.0.0.1","::1","[::1]"]);
export function appUrl(): URL | null { try { return process.env.APP_URL ? new URL(process.env.APP_URL) : null; } catch { return null; } }
export function isLocalAppUrl(): boolean { const u=appUrl(); return !u || LOCAL_HOSTS.has(u.hostname); }
export function isMockMode(): boolean { return process.env.PEY_MOCK === "1"; }
/** Demo pública: la app se abre desde un celular por un túnel HTTPS para
 * instalarla y grabar la demo. Solo con pagos simulados (PEY_MOCK=1) y fuera
 * de NODE_ENV=production; cualquier otra combinación falla cerrado. */
export function isPublicDemo(): boolean {
  const u = appUrl();
  return process.env.AZTLAN_PUBLIC_DEMO === "1" && process.env.PEY_MOCK === "1" && process.env.NODE_ENV !== "production" && !!u && u.protocol === "https:" && !LOCAL_HOSTS.has(u.hostname);
}
/** Modo demo con datos y código SMS en pantalla: local, o demo pública. */
export function isDemoEnvironment(): boolean { return isMockMode() && (isLocalAppUrl() || isPublicDemo()); }
export function isProductionLike(): boolean {
  if (isPublicDemo()) return false;
  return process.env.NODE_ENV === "production" || process.env.PEY_MOCK === "0" || (!!appUrl() && !isLocalAppUrl());
}
export function secureCookieEnabled(): boolean {
  const u=appUrl();
  return process.env.NODE_ENV === "production" || process.env.PEY_MOCK === "0" || u?.protocol === "https:";
}
export function seedDemoEnabled(): boolean { return process.env.AZTLAN_SEED_DEMO === "1" && isMockMode() && !isProductionLike(); }
export function jsonDemoAllowed(): boolean {
  if (process.env.DATABASE_URL) return false;
  if (process.env.NODE_ENV === "production") return false;
  if (process.env.AZTLAN_ALLOW_JSON_DEMO === "1") return true;
  return isDemoEnvironment();
}
const KNOWN_DEMO_VALUES = new Set(["demo-organizador-2026", "demo-local-session-secret-no-usar-en-produccion", "cambia-esta-contrasena-larga", "cambia-este-secreto-aleatorio-de-32-o-mas"]);
export function assertAppConfiguration(): void {
  const mode = process.env.PEY_MOCK;
  if (mode !== "1" && mode !== "0") throw new ConfigError("config");
  if (!process.env.AZTLAN_ADMIN_PASSWORD || process.env.AZTLAN_ADMIN_PASSWORD.length < 16) throw new ConfigError("config");
  if (!process.env.AZTLAN_SESSION_SECRET || process.env.AZTLAN_SESSION_SECRET.length < 32) throw new ConfigError("config");
  const url = appUrl();
  if (process.env.APP_URL && !url) throw new ConfigError("config");
  if (process.env.AZTLAN_PUBLIC_DEMO === "1" && !isPublicDemo()) throw new ConfigError("config");
  if (isProductionLike()) {
    if (!url || url.protocol !== "https:" || LOCAL_HOSTS.has(url.hostname)) throw new ConfigError("config");
    if (mode === "1") throw new ConfigError("config");
    // Sin la IP real del cliente todos comparten la clave "direct" y cinco
    // contraseñas erróneas de cualquiera bloquearían al administrador.
    if (process.env.AZTLAN_TRUST_PROXY !== "1") throw new ConfigError("config");
    const hops = Number(process.env.AZTLAN_PROXY_HOPS ?? 1);
    if (!Number.isSafeInteger(hops) || hops < 1 || hops > 5) throw new ConfigError("config");
    // Los valores de la demo son públicos (README, scripts-demo.mjs).
    if (KNOWN_DEMO_VALUES.has(process.env.AZTLAN_ADMIN_PASSWORD!) || KNOWN_DEMO_VALUES.has(process.env.AZTLAN_SESSION_SECRET!)) throw new ConfigError("config");
    if (process.env.AZTLAN_ADMIN_PASSWORD!.length < 20) throw new ConfigError("config");
  }
  if (mode === "0") {
    if (!process.env.PEY_API_KEY || !process.env.PEY_API_KEY_ID) throw new ConfigError("config");
    const s = process.env.PEY_WEBHOOK_SECRET;
    if (!s?.startsWith("whsec_") || Buffer.from(s.slice(6), "base64").length < 16) throw new ConfigError("config");
    if (!process.env.DATABASE_URL && process.env.AZTLAN_ALLOW_JSON_DEMO !== "1") throw new ConfigError("config");
  }
  if (process.env.NODE_ENV === "production" && !process.env.DATABASE_URL) throw new ConfigError("config");
  if (!process.env.DATABASE_URL && !jsonDemoAllowed()) throw new ConfigError("config");
  if (process.env.AZTLAN_SEED_DEMO === "1" && !seedDemoEnabled()) throw new ConfigError("config");
}
export function assertPeyConfiguration(): void { assertAppConfiguration(); }
