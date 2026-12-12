-- Aztlan en Tanda: esquema PostgreSQL transaccional.
-- Aplicar con: psql "$DATABASE_URL" -f migrations/001_init.sql
-- El estado de dominio vive en aztlan_state (jsonb) mutado solo dentro de
-- una transacción con SELECT ... FOR UPDATE; las tablas de índices imponen
-- restricciones únicas reales dentro de la misma transacción.
CREATE TABLE IF NOT EXISTS aztlan_state (
  id integer PRIMARY KEY CHECK (id = 1),
  data jsonb NOT NULL,
  version bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS aztlan_processed_webhooks (
  webhook_key text PRIMARY KEY,
  transaction_id text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS aztlan_charge_attempts (
  id text PRIMARY KEY,
  idempotency_key text NOT NULL UNIQUE,
  transaction_id text UNIQUE,
  operation_id text NOT NULL,
  status text NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS aztlan_participant_phones (
  tanda_id text NOT NULL,
  phone text NOT NULL,
  participant_id text NOT NULL,
  PRIMARY KEY (tanda_id, phone)
);
CREATE INDEX IF NOT EXISTS aztlan_charge_attempts_operation_idx ON aztlan_charge_attempts(operation_id);
-- Fila única de estado desde el inicio, para que SELECT ... FOR UPDATE
-- siempre tenga algo que bloquear (también la crea la app al arrancar).
INSERT INTO aztlan_state(id,data) VALUES (1,'{}'::jsonb) ON CONFLICT (id) DO NOTHING;
