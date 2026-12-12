// Arranca la demo local con datos de ejemplo, en modo mock (sin dinero real).
// Uso: npm run demo   (puerto opcional: npm run demo -- 3001)
import { spawn } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const port = Number(process.argv[2] ?? 3000);
const dir = path.join(os.tmpdir(), "aztlan-en-tanda-demo");
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
const password = "demo-organizador-2026";
const env = {
  ...process.env,
  NODE_ENV: "development",
  PEY_MOCK: "1",
  APP_URL: `http://localhost:${port}`,
  AZTLAN_SEED_DEMO: "1",
  AZTLAN_OTP_DELIVERY: "demo",
  AZTLAN_ADMIN_PASSWORD: password,
  AZTLAN_SESSION_SECRET: "demo-local-session-secret-no-usar-en-produccion",
  AZTLAN_DB_PATH: path.join(dir, "db.json"),
  AZTLAN_CHARGE_EXPIRATION_SECONDS: "900",
  AZTLAN_COBRO_BENEFICIARIO: "Rosa Hernández · Banco (demo)",
};
delete env.DATABASE_URL;
console.log(`
  Aztlan en Tanda · demo local (cobros simulados, sin dinero real)
  ────────────────────────────────────────────────────────────────
  Abre:           http://localhost:${port}
  Organizador:    /login  · contraseña: ${password}
  Integrante:     /entrar · celular 5555556677 (Lupe); el código aparece en pantalla
  Datos nuevos cada vez que arrancas este comando.
`);
const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-p", String(port)], { env, stdio: "inherit" });
child.on("exit", (code) => process.exit(code ?? 0));
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => child.kill(sig));
