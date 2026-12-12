import crypto from "node:crypto";
import type { DbShape, Rating, Sale } from "./types";
import { safeEqual } from "./auth";

/** Días que tiene el comprador para calificar después de pagar. */
export const RATING_DAYS = 7;
/** Una misma cuenta bancaria solo califica un puesto una vez en este plazo:
 * pagarse ventas a uno mismo no basta para inflar el promedio. */
export const SAME_ACCOUNT_DAYS = 30;

/** Enlace firmado por venta: HMAC del id de la venta con el secreto del
 * servidor. Solo existe para ventas pagadas, y no se guarda en la base. */
export function ratingToken(saleId: string): string {
  return crypto.createHmac("sha256", process.env.AZTLAN_SESSION_SECRET ?? "dev").update(`calificar:${saleId}`).digest("base64url").slice(0, 32);
}
export type RatingCheck = { ok: true; sale: Sale } | { ok: false; status: number; error: string };
/** Una venta se puede calificar si se pagó por CoDi, hace menos de 7 días,
 * con el enlace correcto y sin calificación previa. */
export function checkRatingAccess(db: DbShape, saleId: string, token: string): RatingCheck {
  const sale = db.sales.find((s) => s.id === saleId);
  if (!sale || !token || !safeEqual(token, ratingToken(saleId))) return { ok: false, status: 404, error: "Enlace de calificación no válido." };
  if (sale.status !== "pagado" || !sale.paidAt) return { ok: false, status: 409, error: "Solo se califica una compra ya pagada con CoDi." };
  if (Date.now() - new Date(sale.paidAt).getTime() > RATING_DAYS * 864e5) return { ok: false, status: 410, error: "Este enlace venció: se califica dentro de los 7 días posteriores a la compra." };
  if (db.ratings.some((r) => r.saleId === saleId)) return { ok: false, status: 409, error: "Esta compra ya fue calificada." };
  const fp = sale.payerFp;
  if (fp && db.ratings.some((r) => r.vendorId === sale.vendorId && r.payerFp === fp && Date.now() - new Date(r.createdAt).getTime() < SAME_ACCOUNT_DAYS * 864e5)) {
    return { ok: false, status: 409, error: "Esta cuenta ya calificó este puesto en los últimos 30 días." };
  }
  return { ok: true, sale };
}
/** Comentario como texto plano, sin caracteres de control, máximo 140. */
export function cleanComment(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 140);
  return t || null;
}
/** Resumen público del puesto: promedio, distribución, ventas cobradas por
 * CoDi y comentarios recientes. Todas las calificaciones vienen de una venta pagada. */
export function vendorSummary(db: DbShape, vendorId: string) {
  const vendor = db.vendors.find((v) => v.id === vendorId);
  if (!vendor) return null;
  const ratings = db.ratings.filter((r) => r.vendorId === vendorId);
  const paidSales = db.sales.filter((s) => s.vendorId === vendorId && s.status === "pagado");
  const dist = [5, 4, 3, 2, 1].map((n) => ({ stars: n, count: ratings.filter((r) => r.stars === n).length }));
  const avg = ratings.length ? Math.round((ratings.reduce((a, r) => a + r.stars, 0) / ratings.length) * 10) / 10 : null;
  const recent = [...ratings].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).filter((r) => r.comment).slice(0, 6).map((r: Rating) => ({ stars: r.stars, comment: r.comment, createdAt: r.createdAt }));
  const first = paidSales.map((s) => s.paidAt ?? s.createdAt).sort()[0] ?? vendor.createdAt;
  return { id: vendor.id, name: vendor.name, stallName: vendor.stallName, avg, count: ratings.length, distribution: dist, paidSales: paidSales.length, since: first, recent };
}
