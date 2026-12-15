import type { DbShape, Receipt, Sale, Tanda, Vendor } from "./types";
import { HttpError } from "./http";

/** Aislamiento entre organizadoras: cada puesto o grupo (vendor) tiene una
 * dueña (ownerPhone). Una tanda o un cobro es de quien es dueña de su vendor.
 * Lo ajeno responde 404, igual que lo que no existe: no se confirma que exista. */

export function ownedVendorIds(db: DbShape, phone: string): Set<string> {
  return new Set(db.vendors.filter((v) => v.ownerPhone === phone).map((v) => v.id));
}
export function ownsVendor(db: DbShape, phone: string, vendorId: string): boolean {
  return db.vendors.some((v) => v.id === vendorId && v.ownerPhone === phone);
}
export function ownsTanda(db: DbShape, phone: string, tandaId: string | null | undefined): boolean {
  if (!tandaId) return false;
  const tanda = db.tandas.find((t) => t.id === tandaId);
  return !!tanda && ownsVendor(db, phone, tanda.vendorId);
}
export function ownsSale(db: DbShape, phone: string, saleId: string | null | undefined): boolean {
  if (!saleId) return false;
  const sale = db.sales.find((s) => s.id === saleId);
  return !!sale && ownsVendor(db, phone, sale.vendorId);
}
export function requireOwnedTanda(db: DbShape, phone: string, tandaId: string, message = "Tanda no encontrada."): Tanda {
  const tanda = db.tandas.find((t) => t.id === tandaId);
  if (!tanda || !ownsVendor(db, phone, tanda.vendorId)) throw new HttpError(404, message);
  return tanda;
}
export function requireOwnedSale(db: DbShape, phone: string, saleId: string): Sale {
  const sale = db.sales.find((s) => s.id === saleId);
  if (!sale || !ownsVendor(db, phone, sale.vendorId)) throw new HttpError(404, "Cobro no encontrado.");
  return sale;
}
/** Comprobante: de una tanda suya, o de un cobro de uno de sus puestos. */
export function ownsReceipt(db: DbShape, phone: string, r: Receipt): boolean {
  if (r.tandaId) return ownsTanda(db, phone, r.tandaId);
  return r.kind === "cobro" && ownsSale(db, phone, r.operationId);
}
/** Pago doble: de una tanda suya, o de un cobro de uno de sus puestos. */
export function ownsDuplicate(db: DbShape, phone: string, d: { kind: "cobro" | "tanda"; tandaId: string | null; operationId: string }): boolean {
  return d.kind === "tanda" ? ownsTanda(db, phone, d.tandaId) : ownsSale(db, phone, d.operationId);
}
/** Busca el puesto o grupo de esta organizadora con ese nombre, o lo crea.
 * Dos organizadoras pueden usar el mismo nombre: cada una tiene el suyo. */
export function ownVendor(db: DbShape, phone: string, name: string, stallName: string, id: () => string): Vendor {
  let vendor = db.vendors.find((v) => v.ownerPhone === phone && v.stallName === stallName);
  if (!vendor) {
    vendor = { id: id(), name, stallName, ownerPhone: phone, createdAt: new Date().toISOString() };
    db.vendors.push(vendor);
  }
  return vendor;
}
