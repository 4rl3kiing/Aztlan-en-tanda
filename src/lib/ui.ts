/** Utilidades de pantalla (cliente). */
export const money = (n: number) => `$${n.toLocaleString("es-MX")}`;
export function fmtDate(iso: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" }): string {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T12:00:00`) : new Date(iso);
  return Number.isNaN(d.valueOf()) ? iso : d.toLocaleDateString("es-MX", opts);
}
export function todayIso(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
}
export async function api<T = Record<string, unknown>>(url: string, init?: { method?: string; body?: unknown }): Promise<{ ok: boolean; status: number; data: T & { error?: string } }> {
  try {
    const res = await fetch(url, { method: init?.method ?? "GET", headers: init?.body !== undefined ? { "Content-Type": "application/json" } : undefined, body: init?.body !== undefined ? JSON.stringify(init.body) : undefined });
    const data = (await res.json().catch(() => ({}))) as T & { error?: string };
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: { error: "No fue posible conectar con el servidor." } as T & { error?: string } };
  }
}
export const cadenceLabel = (c: string) => (c === "quincenal" ? "cada 15 días" : "cada semana");
