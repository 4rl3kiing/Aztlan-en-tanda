import crypto from "node:crypto";
import type { AuditEntry, DbShape } from "./types";

const GENESIS = "0".repeat(64);
type AuditData = AuditEntry["data"];

function entryHash(e: Omit<AuditEntry, "hash">): string {
  const body = JSON.stringify([e.seq, e.tandaId, e.at, e.type, e.summary, Object.keys(e.data).sort().map((k) => [k, e.data[k]]), e.prevHash]);
  return crypto.createHash("sha256").update(body).digest("hex");
}

/** Agrega un evento a la bitácora encadenada (dentro de la misma transacción
 * que el cambio que registra). Nunca guarda teléfonos. */
export function appendAudit(db: DbShape, tandaId: string | null, type: string, summary: string, data: AuditData = {}, at = new Date().toISOString()): AuditEntry {
  const last = db.auditLog.at(-1);
  const base = { seq: (last?.seq ?? 0) + 1, tandaId, at, type, summary, data, prevHash: last?.hash ?? GENESIS };
  const entry: AuditEntry = { ...base, hash: entryHash(base) };
  db.auditLog.push(entry);
  return entry;
}

/** Recalcula toda la cadena. Devuelve la primera entrada rota, si hay. */
export function verifyAudit(db: DbShape): { valid: boolean; brokenAt: number | null; head: string; count: number } {
  let prev = GENESIS;
  for (let i = 0; i < db.auditLog.length; i++) {
    const e = db.auditLog[i];
    const { hash, ...rest } = e;
    if (e.prevHash !== prev || entryHash(rest) !== hash || e.seq !== (i === 0 ? e.seq : db.auditLog[i - 1].seq + 1)) {
      return { valid: false, brokenAt: e.seq, head: db.auditLog.at(-1)?.hash ?? GENESIS, count: db.auditLog.length };
    }
    prev = hash;
  }
  return { valid: true, brokenAt: null, head: prev, count: db.auditLog.length };
}
