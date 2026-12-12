import crypto from "node:crypto";
import type { DbShape, Receipt } from "./types";
import { safeEqual } from "./auth";

type ReceiptInput = Omit<Receipt, "folio" | "createdAt" | "hash">;
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

/** Campos que entran en la huella, en orden fijo. */
function canonical(r: Omit<Receipt, "hash">): string {
  return JSON.stringify([r.folio, r.kind, r.operationId, r.tandaId, r.participantId, r.createdAt, r.amount, r.concept, r.payee, r.payer, r.paidAt, r.method, r.numRef, r.transactionId, r.trackingKey, r.codiQrId, r.payerBank, r.payerLast4, r.verifiedBy, r.mode, r.terms ? [r.terms.hash, r.terms.acceptedAt] : null, r.audit ? [r.audit.seq, r.audit.hash] : null, r.reference]);
}
export function receiptHash(r: Omit<Receipt, "hash">): string {
  return crypto.createHash("sha256").update(canonical(r)).digest("hex");
}
function newFolio(at: string): string {
  const d = at.slice(2, 10).replace(/-/g, "");
  let tail = ""; const bytes = crypto.randomBytes(6);
  for (const b of bytes) tail += ALPHABET[b % ALPHABET.length];
  return `AZT-${d}-${tail}`;
}
/** Crea el comprobante dentro de la misma transacción que el pago. Si la
 * operación ya tiene uno (p. ej. reintento), devuelve ese. */
export function createReceipt(db: DbShape, input: ReceiptInput, at = new Date().toISOString()): Receipt {
  const existing = db.receipts.find((r) => r.operationId === input.operationId && r.kind === input.kind);
  if (existing) return existing;
  const base = { ...input, folio: newFolio(at), createdAt: at };
  const receipt: Receipt = { ...base, hash: receiptHash(base) };
  db.receipts.push(receipt);
  return receipt;
}
/** Enlace firmado para que cualquiera con el enlace pueda ver y verificar el comprobante. */
export function receiptToken(folio: string): string {
  return crypto.createHmac("sha256", process.env.AZTLAN_SESSION_SECRET ?? "dev").update(`comprobante:${folio}`).digest("base64url").slice(0, 32);
}
export function validReceiptToken(folio: string, token: string): boolean {
  return !!token && safeEqual(token, receiptToken(folio));
}
export function receiptIntegrity(db: DbShape, r: Receipt) {
  const { hash, ...rest } = r;
  const hashOk = receiptHash(rest) === hash;
  const entry = r.audit ? db.auditLog.find((e) => e.seq === r.audit!.seq) : undefined;
  const auditOk = r.audit ? !!entry && entry.hash === r.audit.hash : null;
  return { hashOk, auditOk };
}
export function receiptFor(db: DbShape, operationId: string, kind?: Receipt["kind"]): Receipt | undefined {
  return db.receipts.find((r) => r.operationId === operationId && (!kind || r.kind === kind));
}
