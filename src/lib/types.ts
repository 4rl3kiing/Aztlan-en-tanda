// Tipos del MVP "Aztlan en Tanda" — Hackatón México 2026 (Pey / CoDi)
// Modelo de datos (base de datos en archivo JSON para el MVP, ver lib/db.ts).
//
// El proyecto tiene 2 partes que comparten el núcleo de Pey
// (cliente, webhook, validación de teléfono, montos en pesos enteros, mock):
//   PARTE 1 — Cobros: venta única (Sale) en tianguis / tienda de abarrotes.
//   PARTE 2 — Tandas familiares: grupo sin producto, con rotación por turnos.

export type Cadence = "semanal" | "quincenal";

export type ParticipantStatus =
  | "activo" // pagando sus turnos
  | "completado" // pagó todos los turnos
  | "abandonado"; // dejó la tanda: su lugar se ofrece a la lista de espera

export type PaymentStatus = "pendiente" | "pagado";

export interface Vendor {
  id: string;
  name: string; // nombre del vendedor / organizador
  stallName: string; // nombre del puesto, tienda o grupo
  /** Celular (10 dígitos, verificado por SMS) de la organizadora dueña de este
   * puesto o grupo. Solo ella ve y opera sus tandas, cobros y comprobantes. */
  ownerPhone: string;
  createdAt: string;
}

// ---- PARTE 1: Cobros (venta única) ----

export type SaleStatus = "pendiente" | "pagado";

export interface Sale {
  id: string;
  vendorId: string;
  description: string; // ej. "Venta tianguis $150" / "Despensa $320"
  amount: number; // pesos MXN, entero
  status: SaleStatus;
  /** numRef de Pey: solo dígitos, máx. 7 (regla de docs.pey.mx) */
  numRef: string;
  /** Identificador de la transacción de Pey (real o mock). */
  transactionId: string | null;
  chargeMethod?: "qr" | "push" | null;
  activeAttemptId?: string | null;
  paidAt: string | null;
  /** Huella (HMAC) de la cuenta que pagó, si Pey la informa. Limita las
   * calificaciones a una por cuenta y puesto cada 30 días. */
  payerFp?: string | null;
  createdAt: string;
}

export interface Conciliation {
  date: string; // YYYY-MM-DD (America/Mexico_City)
  sales: number; // cobros del día
  paid: number; // cobros pagados
  pending: number; // cobros pendientes
  totalPaid: number; // pesos cobrados
  totalPending: number; // pesos por cobrar
}

// ---- PARTE 2: Tandas entre familias y amigos (sin producto) ----

export interface Tanda {
  id: string;
  kind: "familiar";
  vendorId: string; // organizador (registro en vendors)
  productId: string | null; // null: las tandas familiares no venden un producto
  groupName: string; // ej. "Tanda Familia Hernández"
  organizerName: string;
  /** Monto POR TURNO que paga cada integrante (ej. 500). */
  totalAmount: number;
  /** Número de turnos = número de integrantes (ej. 10). */
  installments: number;
  /** = totalAmount: lo que paga cada integrante en cada turno. */
  installmentAmount: number;
  cadence: Cadence;
  /** Cupo máximo de integrantes. */
  stock: number;
  /** Fecha de inicio del primer turno (YYYY-MM-DD). */
  startDate: string;
  status: "abierta" | "llena" | "cerrada";
  createdAt: string;
  /** Cada integrante deja una cuota como garantía (cuota 0): cubre un atraso
   * y se devuelve al completar todas sus cuotas. */
  guaranteeEnabled?: boolean;
}

export interface Participant {
  id: string;
  tandaId: string;
  name: string;
  phone: string; // 10 dígitos, sin espacios
  /** Posición en la rotación: el integrante del turno k recibe en el turno k. */
  turnOrder: number;
  status: ParticipantStatus;
  joinedAt: string;
  /** Pesos que la tanda debe devolver a quien abandonó (cuotas que ya pagó). */
  refundOwed?: number;
  /** Cuándo el organizador registró que ya devolvió refundOwed. */
  refundPaidAt?: string | null;
  /** Acuerdo de la tanda aceptado por el integrante con su sesión verificada. */
  termsAcceptedAt?: string | null;
  /** SHA-256 del texto exacto del acuerdo que aceptó. */
  termsHash?: string | null;
  /** Cuenta bancaria registrada: la del primer pago. Solo huella, banco y
   * últimos 4 dígitos; nunca la CLABE completa. */
  account?: PayerAccount | null;
}

/** Un pago = un turno de un integrante. installmentNumber es el número de turno. */
export interface Payment {
  id: string;
  tandaId: string;
  participantId: string;
  installmentNumber: number; // 1..installments (turno)
  amount: number;
  status: PaymentStatus;
  /** numRef de Pey: solo dígitos, máx. 7 (regla de docs.pey.mx) */
  numRef: string;
  /** Identificador de la transacción de Pey (real o mock). */
  transactionId: string | null;
  chargeMethod?: "qr" | "push" | null;
  activeAttemptId?: string | null;
  paidAt: string | null;
  createdAt: string;
  /** Cuota de un turno ya cerrado antes de que el integrante entrara:
   * la debe (repone lo de quien abandonó) pero no reabre el turno. */
  catchUp?: boolean;
  /** Cuota cubierta con la garantía del integrante (no con un pago nuevo). */
  coveredByGuarantee?: boolean;
  /** Solo la garantía (installmentNumber 0): cuándo se usó para cubrir un atraso. */
  guaranteeUsedAt?: string | null;
  /** Cuenta desde la que llegó el pago (según el aviso de Pey). */
  payerAccount?: PayerAccount | null;
}

/** Huella de una cuenta bancaria: HMAC-SHA256 de la CLABE con el secreto del
 * servidor (no se puede revertir), banco y últimos 4 dígitos para mostrar. */
export interface PayerAccount { fp: string; last4: string; bank: string }

/** Alerta antifraude para la organizadora. */
export interface AccountAlert {
  id: string;
  tandaId: string;
  participantId: string;
  /** cuenta_distinta: pagó desde otra cuenta que no es la suya registrada.
   * cuenta_compartida: la cuenta ya se usó con otro celular. */
  kind: "cuenta_distinta" | "cuenta_compartida";
  account: PayerAccount;
  /** Para cuenta_compartida: nombres y puntualidad de los otros celulares (sin teléfonos). */
  linked: { name: string; tandas: number; pct: number | null; level: string; leftWithPot: boolean }[];
  createdAt: string;
  status: "pendiente" | "autorizada" | "rechazada";
  resolvedAt: string | null;
  note: string | null;
}

export type ChargeAttemptStatus = "reservado" | "pendiente" | "pagado" | "expirado" | "fallido" | "cancelado" | "duplicado";
export interface ChargeAttempt {
  id: string;
  kind: "cobro" | "tanda";
  operationId: string;
  tandaId?: string | null;
  participantId?: string | null;
  method: "qr" | "push";
  amount: number;
  numRef: string;
  concept: string;
  idempotencyKey: string;
  transactionId: string | null;
  /** IDC del QR CoDi que devuelve Pey (POST /codi/qr → id). El webhook de
   * QR lo trae como codiQrId; transactionId llega hasta que alguien paga. */
  qrId?: string | null;
  phoneHash: string | null;
  status: ChargeAttemptStatus;
  expiresAt: string;
  createdAt: string;
  paidAt: string | null;
}
/** Dinero recibido para una operación que ya estaba pagada (QR pagado dos
 * veces, intento vencido pagado tarde): se debe devolver al pagador. */
export interface DuplicatePayment {
  id: string;
  kind: "cobro" | "tanda";
  operationId: string;
  tandaId: string | null;
  attemptId: string | null;
  transactionId: string;
  amount: number;
  receivedAt: string;
  refundedAt: string | null;
}
/** Entrega de la bolsa de un turno a quien le toca recibir. */
export interface Payout {
  id: string;
  tandaId: string;
  turn: number;
  participantId: string;
  amount: number;
  method: "transferencia" | "efectivo" | "codi";
  reference: string;
  deliveredAt: string;
}
/** Bitácora verificable: cada entrada guarda el hash de la anterior, así que
 * alterar o borrar una entrada rompe la cadena. */
export interface AuditEntry {
  seq: number;
  tandaId: string | null;
  at: string;
  type: string;
  summary: string;
  data: Record<string, string | number | boolean | null>;
  prevHash: string;
  hash: string;
}
/** Comprobante de un cobro o de una entrega de bolsa: los datos que confirmó
 * Pey más la evidencia de la app (acuerdo, bitácora), con huella SHA-256. */
export interface Receipt {
  folio: string;
  kind: "cobro" | "cuota" | "entrega";
  operationId: string;
  tandaId: string | null;
  participantId: string | null;
  createdAt: string;
  amount: number;
  concept: string;
  payee: string;
  payer: string | null;
  paidAt: string;
  method: "qr" | "push" | "garantia" | "transferencia" | "efectivo" | "codi" | null;
  numRef: string | null;
  transactionId: string | null;
  trackingKey: string | null;
  codiQrId: string | null;
  payerBank: string | null;
  payerLast4: string | null;
  verifiedBy: "webhook" | "consulta" | "demo" | "organizadora" | "garantia";
  mode: "real" | "demo";
  terms: { hash: string; acceptedAt: string } | null;
  audit: { seq: number; hash: string } | null;
  reference: string | null;
  hash: string;
}
/** Calificación de un puesto: solo de una venta pagada por CoDi, una por venta. */
export interface Rating {
  id: string;
  vendorId: string;
  saleId: string;
  stars: 1 | 2 | 3 | 4 | 5;
  comment: string | null;
  payerFp?: string | null;
  createdAt: string;
}
export interface ParticipantAccount { id: string; phone: string; createdAt: string; }
export interface OtpChallenge { id: string; phone: string; codeHash: string; expiresAt: string; attempts: number; consumedAt: string | null; createdAt: string; }
export interface Invitation { id: string; tandaId: string; phone: string; codeHash: string; expiresAt: string; consumedAt: string | null; createdAt: string; }
export interface RevokedSession { nonce: string; expiresAt: number; }
export interface LoginAttempt { key: string; count: number; resetAt: number; }

export interface WaitlistEntry {
  id: string;
  tandaId: string;
  name: string;
  phone: string;
  position: number; // 1 = siguiente en la fila
  createdAt: string;
}

/** Estado de un turno: quién recibe, cuántos ya pagaron y si está completo. */
export interface TurnStatus {
  turn: number;
  recipientName: string | null; // integrante con turnOrder == turn, o null si aún no se une
  recipientId: string | null;
  paidCount: number; // integrantes activos que ya pagaron este turno
  memberCount: number; // integrantes activos
  complete: boolean; // todos los activos pagaron el turno
  isCurrent: boolean; // primer turno incompleto
  dueDate: string; // YYYY-MM-DD: fecha límite de las cuotas de este turno
  collected: number; // pesos pagados de verdad para este turno por los activos
  payout: { id: string; amount: number; method: string; reference: string; deliveredAt: string } | null;
}

export interface DbShape {
  vendors: Vendor[];
  sales: Sale[];
  tandas: Tanda[];
  participants: Participant[];
  payments: Payment[];
  waitlist: WaitlistEntry[];
  /** IDs de webhooks ya procesados: idempotencia (webhook id + transactionId). */
  processedWebhooks: string[];
  chargeAttempts: ChargeAttempt[];
  participantAccounts: ParticipantAccount[];
  otpChallenges: OtpChallenge[];
  invitations: Invitation[];
  revokedSessions: RevokedSession[];
  loginAttempts: LoginAttempt[];
  duplicatePayments: DuplicatePayment[];
  payouts: Payout[];
  auditLog: AuditEntry[];
  accountAlerts: AccountAlert[];
  ratings: Rating[];
  receipts: Receipt[];
  seeded: boolean;
}

export const money = (n: number) =>
  `$${n.toLocaleString("es-MX", { minimumFractionDigits: 0 })} MXN`;

/** Fecha de hoy en America/Mexico_City, formato YYYY-MM-DD. */
export const todayMx = (): string =>
  new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });

/** Fecha (YYYY-MM-DD, America/Mexico_City) de un timestamp ISO. */
export const mxDate = (iso: string): string =>
  new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
