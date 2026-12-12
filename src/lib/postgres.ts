import { Pool, type PoolClient } from "pg";
import type { DbShape } from "./types";
// Importación diferida de normalize/empty para evitar ciclo con db.ts:
// db.ts importa withPostgresState; aquí se normaliza de forma mínima.
let pool: Pool | null = null;
let schemaReady: Promise<void> | null = null;
function getPool(): Pool {
  if (!pool) pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5, ssl: process.env.DATABASE_SSL === "1" ? { rejectUnauthorized: true } : undefined });
  return pool;
}
const DDL = `
CREATE TABLE IF NOT EXISTS aztlan_state (id integer PRIMARY KEY CHECK (id = 1), data jsonb NOT NULL, version bigint NOT NULL DEFAULT 0, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS aztlan_processed_webhooks (webhook_key text PRIMARY KEY, transaction_id text UNIQUE, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS aztlan_charge_attempts (id text PRIMARY KEY, idempotency_key text NOT NULL UNIQUE, transaction_id text UNIQUE, operation_id text NOT NULL, status text NOT NULL, expires_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS aztlan_participant_phones (tanda_id text NOT NULL, phone text NOT NULL, participant_id text NOT NULL, PRIMARY KEY (tanda_id, phone));
CREATE INDEX IF NOT EXISTS aztlan_charge_attempts_operation_idx ON aztlan_charge_attempts(operation_id);
INSERT INTO aztlan_state(id,data) VALUES (1,'{}'::jsonb) ON CONFLICT (id) DO NOTHING;`;
async function ensureSchema(client: PoolClient): Promise<void> {
  // Si el DDL falla (p. ej. sin permiso CREATE) no se queda guardado el error:
  // la siguiente petición lo vuelve a intentar.
  if (!schemaReady) schemaReady = client.query(DDL).then(() => undefined, (e) => { schemaReady = null; throw e; });
  await schemaReady;
}
function emptyState(): DbShape {
  return { vendors: [], sales: [], tandas: [], participants: [], payments: [], waitlist: [], processedWebhooks: [], chargeAttempts: [], participantAccounts: [], otpChallenges: [], invitations: [], revokedSessions: [], loginAttempts: [], duplicatePayments: [], payouts: [], auditLog: [], accountAlerts: [], ratings: [], receipts: [], seeded: false };
}
type Rows = { webhooks: Map<string, string | null>; attempts: Map<string, string>; phones: Map<string, string> };
/** Filas que deben existir en las tablas de restricciones para un estado dado. */
function constraintRows(db: DbShape): Rows {
  const webhooks = new Map<string, string | null>();
  for (const key of db.processedWebhooks) webhooks.set(key, key.startsWith("txn:") ? key.slice(4) : null);
  const attempts = new Map<string, string>();
  for (const a of db.chargeAttempts) attempts.set(a.id, JSON.stringify([a.idempotencyKey, a.transactionId, a.operationId, a.status, a.expiresAt]));
  const phones = new Map<string, string>();
  // Un teléfono repetido en la misma tanda (integrante o lista de espera) es
  // un error de lógica: se aborta la transacción en vez de juntarlo en silencio.
  const addPhone = (key: string, id: string) => { if (phones.has(key) && phones.get(key) !== id) throw new Error("Teléfono duplicado en la tanda."); phones.set(key, id); };
  for (const p of db.participants.filter((x) => x.status !== "abandonado")) addPhone(JSON.stringify([p.tandaId, p.phone]), p.id);
  for (const w of db.waitlist) addPhone(JSON.stringify([w.tandaId, w.phone]), w.id);
  return { webhooks, attempts, phones };
}
/** Aplica solo la diferencia entre el estado anterior y el nuevo: antes se
 * borraban y reinsertaban todas las filas en cada petición. Primero borra lo
 * que salió o cambió y después inserta, para no chocar con las restricciones
 * únicas; un duplicado real sigue revirtiendo la transacción. */
async function syncConstraints(client: PoolClient, before: Rows, after: Rows): Promise<void> {
  for (const key of before.webhooks.keys()) if (!after.webhooks.has(key)) await client.query("DELETE FROM aztlan_processed_webhooks WHERE webhook_key=$1", [key]);
  for (const [id, row] of before.attempts) if (after.attempts.get(id) !== row) await client.query("DELETE FROM aztlan_charge_attempts WHERE id=$1", [id]);
  for (const [key, id] of before.phones) if (after.phones.get(key) !== id) { const [tandaId, phone] = JSON.parse(key) as [string, string]; await client.query("DELETE FROM aztlan_participant_phones WHERE tanda_id=$1 AND phone=$2", [tandaId, phone]); }
  for (const [key, txn] of after.webhooks) if (!before.webhooks.has(key)) await client.query("INSERT INTO aztlan_processed_webhooks(webhook_key, transaction_id) VALUES ($1,$2)", [key, txn]);
  for (const [id, row] of after.attempts) if (before.attempts.get(id) !== row) {
    const [idem, txn, op, status, expires] = JSON.parse(row) as [string, string | null, string, string, string];
    await client.query("INSERT INTO aztlan_charge_attempts(id,idempotency_key,transaction_id,operation_id,status,expires_at) VALUES ($1,$2,$3,$4,$5,$6)", [id, idem, txn, op, status, expires]);
  }
  for (const [key, id] of after.phones) if (before.phones.get(key) !== id) { const [tandaId, phone] = JSON.parse(key) as [string, string]; await client.query("INSERT INTO aztlan_participant_phones(tanda_id,phone,participant_id) VALUES ($1,$2,$3)", [tandaId, phone, id]); }
}
function stateFrom(rows: { data: unknown }[]): DbShape {
  return rows.length ? { ...emptyState(), ...(rows[0].data as DbShape) } : emptyState();
}
/** Lectura sin bloqueo: un snapshot consistente que no espera a las
 * escrituras ni reescribe nada (antes cada lectura tomaba FOR UPDATE). */
export async function readPostgresState(): Promise<DbShape> {
  const client = await getPool().connect();
  try {
    await ensureSchema(client);
    const found = await client.query("SELECT data FROM aztlan_state WHERE id = 1");
    return stateFrom(found.rows);
  } finally { client.release(); }
}
/** Transacción PostgreSQL: bloquea la fila de estado, muta, sincroniza
 * restricciones únicas y confirma. Si la operación no cambió nada, no
 * escribe. Cualquier violación revierte todo. */
export async function withPostgresState<T>(operation: (db: DbShape) => Promise<T> | T): Promise<T> {
  const client = await getPool().connect();
  try {
    await ensureSchema(client);
    await client.query("BEGIN");
    const found = await client.query("SELECT data FROM aztlan_state WHERE id = 1 FOR UPDATE");
    const db = stateFrom(found.rows);
    const beforeJson = JSON.stringify(db);
    const beforeRows = constraintRows(db);
    const result = await operation(db);
    const afterJson = JSON.stringify(db);
    if (afterJson !== beforeJson) {
      await syncConstraints(client, beforeRows, constraintRows(db));
      await client.query(
        "INSERT INTO aztlan_state(id,data,version,updated_at) VALUES (1,$1::jsonb,1,now()) ON CONFLICT (id) DO UPDATE SET data=EXCLUDED.data, version=aztlan_state.version+1, updated_at=now()",
        [afterJson],
      );
    }
    await client.query("COMMIT");
    return result;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally { client.release(); }
}
