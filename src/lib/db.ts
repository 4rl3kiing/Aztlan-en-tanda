// Persistencia: PostgreSQL transaccional si DATABASE_URL está configurada;
// JSON local solo como demo explícita (ver lib/config.ts, fail-closed).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import type { Cadence, Conciliation, DbShape, Participant, Payment, Sale, Tanda, TurnStatus, WaitlistEntry } from "./types";
import { mxDate, todayMx } from "./types";
import { assertAppConfiguration, seedDemoEnabled } from "./config";
import { readPostgresState, withPostgresState } from "./postgres";

const DB_PATH = process.env.AZTLAN_DB_PATH ?? path.join(process.cwd(), "data", "db.json");
export const uid = (prefix: string) => `${prefix}_${crypto.randomUUID()}`;
export const randomNumRef = (): string => String(crypto.randomInt(1_000_000, 10_000_000));
export function emptyDb(): DbShape {
  return { vendors: [], sales: [], tandas: [], participants: [], payments: [], waitlist: [], processedWebhooks: [], chargeAttempts: [], participantAccounts: [], otpChallenges: [], invitations: [], revokedSessions: [], loginAttempts: [], duplicatePayments: [], payouts: [], seeded: false };
}
export function normalizeDb(raw: Partial<DbShape>): DbShape {
  const db = { ...emptyDb(), ...raw } as DbShape;
  const collections = ["vendors","sales","tandas","participants","payments","waitlist","processedWebhooks","chargeAttempts","participantAccounts","otpChallenges","invitations","revokedSessions","loginAttempts","duplicatePayments","payouts"] as const;
  for (const k of collections) if (!Array.isArray(db[k])) throw new Error("La base local no cumple el esquema esperado. Recuperación manual desde respaldo requerida.");
  const now = Date.now();
  db.revokedSessions = db.revokedSessions.filter((s) => s.expiresAt > Math.floor(now/1000));
  db.loginAttempts = db.loginAttempts.filter((a) => a.resetAt > now).slice(-1000);
  db.otpChallenges = db.otpChallenges.filter((c) => !c.consumedAt && new Date(c.expiresAt).getTime() > now);
  db.invitations = db.invitations.filter((c) => !c.consumedAt && new Date(c.expiresAt).getTime() > now);
  if (db.processedWebhooks.length > 20000) db.processedWebhooks = db.processedWebhooks.slice(-20000);
  return db;
}
/** Datos de demo (solo AZTLAN_SEED_DEMO=1 con PEY_MOCK=1 y APP_URL local).
 * Fechas relativas a hoy para que la demo siempre se vea al día:
 * Tanda Familia Hernández, 8 personas, $500 semanales, empezó hace 3 semanas.
 * Turnos 1 y 2 entregados, turno 3 atrasado (falta Beto), turno 4 vence hoy.
 * Integrante de demo para entrar con celular: Lupe, 5555556677. */
function seed(db: DbShape): DbShape {
  const now = Date.now();
  const iso = (daysAgo: number, hour = 12) => new Date(now - daysAgo * 864e5 + (hour - 12) * 36e5).toISOString();
  const today = todayMx();
  const shift = (days: number) => { const d = new Date(`${today}T12:00:00.000Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
  const vendorId = uid("ven");
  const organizerId = uid("ven");
  const officeId = uid("ven");
  db.vendors.push(
    { id: vendorId, name: "Doña Mary", stallName: "Puesto Doña Mary · Tianguis de Coyoacán", createdAt: iso(30) },
    { id: organizerId, name: "Rosa Hernández", stallName: "Tanda Familia Hernández", createdAt: iso(30) },
    { id: officeId, name: "Don Chema", stallName: "Tanda Abarrotes La Esquina", createdAt: iso(2) },
  );

  // PARTE 1 — Cobros del día
  const sales: [string, number, boolean, number][] = [
    ["2 kg de jitomate y 3 aguacates", 150, true, 9],
    ["Despensa semanal", 320, false, 10],
    ["Kilo de tortillas y queso fresco", 95, true, 11],
    ["Frutas para agua: piña, sandía, limón", 210, true, 12],
  ];
  sales.forEach(([description, amount, paid, hour], i) => {
    db.sales.push({ id: uid("sal"), vendorId, description, amount, status: paid ? "pagado" : "pendiente", numRef: String(1000001 + i), transactionId: paid ? `mock-pay-seed-sale-${i}` : null, chargeMethod: paid ? "qr" : null, paidAt: paid ? iso(0, hour) : null, createdAt: iso(0, hour - 0.2) });
  });

  // PARTE 2 — Tanda Familia Hernández
  const tandaId = uid("tnd");
  const tanda: Tanda = { id: tandaId, kind: "familiar", vendorId: organizerId, productId: null, groupName: "Tanda Familia Hernández", organizerName: "Rosa Hernández", totalAmount: 500, installments: 8, installmentAmount: 500, cadence: "semanal", stock: 8, startDate: shift(-21), status: "llena", createdAt: iso(25) };
  db.tandas.push(tanda);
  // [nombre, celular, cuotas pagadas]
  const members: [string, string, number[]][] = [
    ["Rosa Hernández", "5512345678", [1, 2, 3, 4]],
    ["Luis Hernández", "5522223344", [1, 2, 3, 4]],
    ["Ana Torres", "5533334455", [1, 2, 3, 4]],
    ["Beto Ramírez", "5544445566", [1, 2]],
    ["Lupe Hernández", "5555556677", [1, 2, 3]],
    ["Toño Gómez", "5566667788", [1, 2, 3]],
    ["Mari Sánchez", "5577778899", [1, 2, 3, 4]],
    ["Paco Hernández", "5588889900", [1, 2, 3]],
  ];
  const ids: string[] = [];
  members.forEach(([name, phone, paid], idx) => {
    const participant: Participant = { id: uid("par"), tandaId, name, phone, turnOrder: idx + 1, status: "activo", joinedAt: iso(25) };
    ids.push(participant.id);
    db.participants.push(participant);
    for (let n = 1; n <= 8; n++) {
      const isPaid = paid.includes(n);
      db.payments.push({ id: uid("pay"), tandaId, participantId: participant.id, installmentNumber: n, amount: 500, status: isPaid ? "pagado" : "pendiente", numRef: randomNumRef(), transactionId: isPaid ? `mock-pay-seed-${idx}-${n}` : null, chargeMethod: isPaid ? (idx % 2 ? "push" : "qr") : null, paidAt: isPaid ? iso(21 - (n - 1) * 7 + 1, 10 + idx) : null, createdAt: iso(25) });
    }
  });
  db.payouts.push(
    { id: uid("out"), tandaId, turn: 1, participantId: ids[0], amount: 4000, method: "transferencia", reference: "SPEI 8841", deliveredAt: iso(20, 18) },
    { id: uid("out"), tandaId, turn: 2, participantId: ids[1], amount: 4000, method: "transferencia", reference: "SPEI 9127", deliveredAt: iso(13, 18) },
  );
  db.waitlist.push({ id: uid("wai"), tandaId, name: "Carmen Ruiz", phone: "5599990011", position: 1, createdAt: iso(5) });

  // Segunda tanda, recién creada y abierta (para mostrar invitaciones)
  const t2: Tanda = { id: uid("tnd"), kind: "familiar", vendorId: officeId, productId: null, groupName: "Tanda Abarrotes La Esquina", organizerName: "Don Chema", totalAmount: 1000, installments: 6, installmentAmount: 1000, cadence: "quincenal", stock: 6, startDate: shift(7), status: "abierta", createdAt: iso(2) };
  db.tandas.push(t2);
  [["José María López", "5510101010"], ["Claudia Pérez", "5520202020"]].forEach(([name, phone], idx) => {
    const participant: Participant = { id: uid("par"), tandaId: t2.id, name, phone, turnOrder: idx + 1, status: "activo", joinedAt: iso(2) };
    db.participants.push(participant);
    for (let n = 1; n <= 6; n++) db.payments.push({ id: uid("pay"), tandaId: t2.id, participantId: participant.id, installmentNumber: n, amount: 1000, status: "pendiente", numRef: randomNumRef(), transactionId: null, paidAt: null, createdAt: iso(2) });
  });
  db.seeded = true;
  return db;
}


export function loadDb(): DbShape {
  assertAppConfiguration();
  if (process.env.DATABASE_URL) throw new Error("Usa readDb()/withDbLock() con PostgreSQL.");
  if (!fs.existsSync(DB_PATH)) {
    const db = seedDemoEnabled() ? seed(emptyDb()) : emptyDb();
    saveDb(db); return db;
  }
  const raw = JSON.parse(fs.readFileSync(DB_PATH, "utf-8")) as Partial<DbShape>;
  return normalizeDb(raw);
}
export async function readDb(): Promise<DbShape> {
  assertAppConfiguration();
  if (process.env.DATABASE_URL) return readPostgresState();
  return loadDb();
}
export function saveDb(db: DbShape): void {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true, mode: 0o700 });
  const tempPath = `${DB_PATH}.${crypto.randomUUID()}.tmp`;
  const fd = fs.openSync(tempPath, "wx", 0o600);
  try { fs.writeFileSync(fd, JSON.stringify(db), "utf-8"); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tempPath, DB_PATH);
}
/**
 * Mutación transaccional. Con DATABASE_URL: transacción PostgreSQL con
 * SELECT ... FOR UPDATE. Sin ella (solo demo JSON permitida): lock de
 * directorio con token de dueño y heartbeat; solo el dueño puede liberarlo
 * y un lock solo se considera abandonado si su heartbeat venció.
 * La operación NO debe hacer llamadas HTTP externas dentro del lock.
 */
export async function withDbLock<T>(operation: (db: DbShape) => Promise<T> | T): Promise<T> {
  assertAppConfiguration();
  if (process.env.DATABASE_URL) return withPostgresState(operation);
  const lockPath = `${DB_PATH}.lock`;
  const ownerPath = path.join(lockPath, "owner");
  const token = crypto.randomUUID();
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true, mode: 0o700 });
  const deadline = Date.now() + 30_000;
  let acquired = false;
  while (Date.now() < deadline) {
    try {
      fs.mkdirSync(lockPath, { mode: 0o700 });
      fs.writeFileSync(ownerPath, JSON.stringify({ pid: process.pid, token, at: Date.now() }), { mode: 0o600 });
      acquired = true; break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      try {
        const owner = JSON.parse(fs.readFileSync(ownerPath, "utf8")) as { at?: number };
        if (!owner.at || Date.now() - owner.at > 30_000) {
          // Reclamar solo si sigue vencido al releer (evita robar un lock vivo).
          const again = JSON.parse(fs.readFileSync(ownerPath, "utf8")) as { at?: number; token?: string };
          if (!again.at || Date.now() - again.at > 30_000) fs.rmSync(lockPath, { recursive: true, force: true });
          continue;
        }
      } catch { /* dueño escribiendo: esperar */ }
      await new Promise((r) => setTimeout(r, 50 + crypto.randomInt(0, 50)));
    }
  }
  if (!acquired) throw new Error("La base está ocupada; vuelve a intentarlo.");
  const heartbeat = setInterval(() => {
    try {
      const owner = JSON.parse(fs.readFileSync(ownerPath, "utf8")) as { token?: string };
      if (owner.token === token) fs.writeFileSync(ownerPath, JSON.stringify({ pid: process.pid, token, at: Date.now() }), { mode: 0o600 });
    } catch { /* lock perdido: la liberación verificará el token */ }
  }, 5_000);
  heartbeat.unref?.();
  try {
    const current = loadDb();
    const result = await operation(current);
    saveDb(current);
    return result;
  } finally {
    clearInterval(heartbeat);
    try {
      const owner = JSON.parse(fs.readFileSync(ownerPath, "utf8")) as { token?: string };
      if (owner.token === token) fs.rmSync(lockPath, { recursive: true, force: true });
    } catch { /* ya no es nuestro: no borrar el lock de otro proceso */ }
  }
}

// ---- PARTE 1: Cobros ----

export function createSale(
  db: DbShape,
  input: {
    vendorName: string;
    stallName: string;
    description: string;
    amount: number;
  },
): Sale {
  const now = new Date().toISOString();
  let vendor = db.vendors.find((v) => v.stallName === input.stallName);
  if (!vendor) {
    vendor = {
      id: uid("ven"),
      name: input.vendorName,
      stallName: input.stallName,
      createdAt: now,
    };
    db.vendors.push(vendor);
  }
  const sale: Sale = {
    id: uid("sal"),
    vendorId: vendor.id,
    description: input.description,
    amount: input.amount,
    status: "pendiente",
    numRef: randomNumRef(),
    transactionId: null,
    paidAt: null,
    createdAt: now,
  };
  db.sales.push(sale);
  return sale;
}

/** Conciliación del día: cobros creados ese día, pagados vs. pendientes. */
export function conciliationFor(db: DbShape, date: string): Conciliation {
  const daySales = db.sales.filter(
    (s) => mxDate(s.createdAt) === date,
  );
  const paid = daySales.filter((s) => s.status === "pagado");
  const pending = daySales.filter((s) => s.status === "pendiente");
  return {
    date,
    sales: daySales.length,
    paid: paid.length,
    pending: pending.length,
    totalPaid: paid.reduce((a, s) => a + s.amount, 0),
    totalPending: pending.reduce((a, s) => a + s.amount, 0),
  };
}

export { todayMx };

// ---- PARTE 2: Tandas familiares ----

export function getTandaDetail(db: DbShape, tandaId: string) {
  const tanda = db.tandas.find((t) => t.id === tandaId);
  if (!tanda) return null;
  const vendor = db.vendors.find((v) => v.id === tanda.vendorId) ?? null;
  const participants = db.participants
    .filter((p) => p.tandaId === tandaId)
    .sort((a, b) => a.turnOrder - b.turnOrder);
  const payments = db.payments.filter((p) => p.tandaId === tandaId);
  const waitlist = db.waitlist
    .filter((w) => w.tandaId === tandaId)
    .sort((a, b) => a.position - b.position);
  return {
    tanda,
    vendor,
    participants,
    payments,
    waitlist,
    turns: turnStatuses(db, tanda),
  };
}

export function activeParticipantCount(db: DbShape, tandaId: string): number {
  return db.participants.filter(
    (p) => p.tandaId === tandaId && p.status !== "abandonado",
  ).length;
}

export function paidCount(db: DbShape, participantId: string): number {
  return db.payments.filter(
    (p) => p.participantId === participantId && p.status === "pagado",
  ).length;
}

/** Fecha límite (YYYY-MM-DD) de las cuotas del turno: inicio + (turno-1) x 7 o 14 días. */
export function turnDueDate(tanda: Tanda, turn: number): string {
  const d = new Date(`${tanda.startDate}T12:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + (turn - 1) * (tanda.cadence === "semanal" ? 7 : 14));
  return d.toISOString().slice(0, 10);
}
/** Cuota atrasada: pendiente y su fecha límite ya pasó (las de reposición se
 * cobran primero pero no cuentan como atraso). */
export function isOverdue(tanda: Tanda, payment: Payment, today = todayMx()): boolean {
  return payment.status === "pendiente" && !payment.catchUp && turnDueDate(tanda, payment.installmentNumber) < today;
}

/** Estado de cada turno: quién recibe, cuántos pagaron, si está completo. */
export function turnStatuses(db: DbShape, tanda: Tanda): TurnStatus[] {
  const active = db.participants.filter(
    (p) => p.tandaId === tanda.id && p.status !== "abandonado",
  );
  const result: TurnStatus[] = [];
  let currentFound = false;
  for (let turn = 1; turn <= tanda.installments; turn++) {
    const recipient =
      active.find((p) => p.turnOrder === turn) ?? null;
    const turnPayments = db.payments.filter(
      (p) =>
        p.tandaId === tanda.id &&
        p.installmentNumber === turn &&
        active.some((a) => a.id === p.participantId),
    );
    const paidCountForTurn = turnPayments.filter((p) => p.status === "pagado").length;
    // Una cuota de reposición (catchUp) se debe, pero no reabre un turno
    // que ya se había cerrado antes de que el integrante entrara.
    const settled = turnPayments.filter((p) => p.status === "pagado" || p.catchUp).length;
    const complete =
      active.length > 0 && settled >= active.length;
    const isCurrent = !complete && !currentFound;
    if (isCurrent) currentFound = true;
    const collected = turnPayments.filter((p) => p.status === "pagado" && p.paidAt).reduce((sum, p) => sum + p.amount, 0);
    const payout = (db.payouts ?? []).find((o) => o.tandaId === tanda.id && o.turn === turn) ?? null;
    result.push({
      dueDate: turnDueDate(tanda, turn),
      collected,
      payout: payout ? { amount: payout.amount, method: payout.method, reference: payout.reference, deliveredAt: payout.deliveredAt } : null,
      turn,
      recipientName: recipient?.name ?? null,
      recipientId: recipient?.id ?? null,
      paidCount: paidCountForTurn,
      memberCount: active.length,
      complete,
      isCurrent,
    });
  }
  return result;
}

export function createParticipantWithPayments(
  db: DbShape,
  tanda: Tanda,
  name: string,
  phone: string,
  turnOrderOverride?: number,
): Participant {
  const now = new Date().toISOString();
  const occupied = new Set(db.participants.filter((p) => p.tandaId === tanda.id && p.status !== "abandonado").map((p) => p.turnOrder));
  let freeTurn = 1; while (occupied.has(freeTurn)) freeTurn++;
  const turnOrder = turnOrderOverride ?? freeTurn;
  if (turnOrder < 1 || turnOrder > tanda.installments) throw new Error("No hay un turno libre dentro de la rotación.");
  const completedTurns = new Set(turnStatuses(db, tanda).filter((t) => t.complete).map((t) => t.turn));
  const participant: Participant = {
    id: uid("par"),
    tandaId: tanda.id,
    name,
    phone,
    turnOrder,
    status: "activo",
    joinedAt: now,
  };
  db.participants.push(participant);
  for (let n = 1; n <= tanda.installments; n++) {
    const payment: Payment = {
      id: uid("pay"),
      tandaId: tanda.id,
      participantId: participant.id,
      installmentNumber: n,
      amount: tanda.installmentAmount,
      // Turnos ya cerrados antes de incorporarse: el nuevo integrante los
      // DEBE (cuota de reposición) para no recibir la bolsa completa pagando
      // menos que los demás. Quedan pendientes con catchUp para no
      // "descompletar" la rotación (N7) y se cobran primero.
      status: "pendiente",
      ...(completedTurns.has(n) ? { catchUp: true } : {}),
      numRef: randomNumRef(),
      transactionId: null,
      paidAt: null,
      createdAt: now,
    };
    db.payments.push(payment);
  }
  updateTandaStatus(db, tanda);
  return participant;
}

/**
 * Abandono: marca al participante como abandonado, libera su lugar y
 * promueve al primero de la lista de espera (si hay) a participante activo,
 * heredando el lugar en la rotación (turnOrder) del que se fue.
 * Devuelve el participante promovido, o null si no había nadie en espera.
 */
export function abandonAndPromote(
  db: DbShape,
  tanda: Tanda,
  participantId: string,
): Participant | null {
  const participant = db.participants.find((p) => p.id === participantId && p.tandaId === tanda.id);
  if (!participant || participant.status !== "activo") return null;
  const ownTurn = turnStatuses(db, tanda).find((t) => t.turn === participant.turnOrder);
  if (ownTurn?.complete) return null; // ya recibió su turno: no puede abandonar
  const freedTurnOrder = participant.turnOrder;
  participant.status = "abandonado";
  // Lo que ya pagó con dinero real se le debe devolver; las cuotas de
  // reposición del integrante que entra cubren ese reembolso.
  participant.refundOwed = db.payments
    .filter((p) => p.participantId === participant.id && p.status === "pagado" && p.paidAt)
    .reduce((sum, p) => sum + p.amount, 0);
  cancelActiveAttempts(db, participant.id);
  const next = db.waitlist
    .filter((w) => w.tandaId === tanda.id)
    .sort((a, b) => a.position - b.position)[0];
  if (!next) { updateTandaStatus(db, tanda); return null; }
  db.waitlist = db.waitlist.filter((w) => w.id !== next.id);
  db.waitlist
    .filter((w) => w.tandaId === tanda.id)
    .sort((a, b) => a.position - b.position)
    .forEach((w, i) => {
      w.position = i + 1;
    });
  const promoted = createParticipantWithPayments(
    db,
    tanda,
    next.name,
    next.phone,
    freedTurnOrder,
  );
  updateTandaStatus(db, tanda);
  return promoted;
}

/** Estado de la tanda según cupo y rotación: "cerrada" cuando todos los
 * turnos están completos y su bolsa entregada, "llena" con el cupo ocupado, "abierta" si hay lugar. */
export function updateTandaStatus(db: DbShape, tanda: Tanda): void {
  const turns = turnStatuses(db, tanda);
  const active = activeParticipantCount(db, tanda.id);
  if (active >= tanda.installments && turns.length > 0 && turns.every((t) => t.complete && t.payout)) tanda.status = "cerrada";
  else if (tanda.status !== "cerrada") tanda.status = active >= tanda.stock ? "llena" : "abierta";
}

/** Cancela los intentos de cobro en curso de un integrante que abandona.
 * Si el banco igual confirma uno después, el webhook lo suma al reembolso. */
export function cancelActiveAttempts(db: DbShape, participantId: string): void {
  for (const a of db.chargeAttempts) {
    if (a.participantId === participantId && (a.status === "reservado" || a.status === "pendiente")) a.status = "cancelado";
  }
  for (const p of db.payments) {
    if (p.participantId === participantId && p.status === "pendiente") p.activeAttemptId = null;
  }
}

export function addToWaitlist(
  db: DbShape,
  tandaId: string,
  name: string,
  phone: string,
): WaitlistEntry {
  const position =
    db.waitlist.filter((w) => w.tandaId === tandaId).length + 1;
  const entry: WaitlistEntry = {
    id: uid("wai"),
    tandaId,
    name,
    phone,
    position,
    createdAt: new Date().toISOString(),
  };
  db.waitlist.push(entry);
  return entry;
}

export function createTanda(
  db: DbShape,
  input: {
    organizerName: string;
    groupName: string;
    amountPerTurn: number;
    members: number;
    cadence: Cadence;
    startDate: string;
  },
): Tanda {
  const now = new Date().toISOString();
  let vendor = db.vendors.find((v) => v.stallName === input.groupName);
  if (!vendor) {
    vendor = {
      id: uid("ven"),
      name: input.organizerName,
      stallName: input.groupName,
      createdAt: now,
    };
    db.vendors.push(vendor);
  }
  const tanda: Tanda = {
    id: uid("tnd"),
    kind: "familiar",
    vendorId: vendor.id,
    productId: null,
    groupName: input.groupName,
    organizerName: input.organizerName,
    totalAmount: input.amountPerTurn,
    installments: input.members,
    installmentAmount: input.amountPerTurn,
    cadence: input.cadence,
    stock: input.members,
    startDate: input.startDate,
    status: "abierta",
    createdAt: now,
  };
  db.tandas.push(tanda);
  return tanda;
}
