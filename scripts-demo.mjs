// Arranca la demo con datos de ejemplo, en modo mock (sin dinero real).
//   npm run demo                          → http://localhost:3000
//   npm run demo -- 3001                  → otro puerto
//   npm run demo -- --publico https://xxxx.trycloudflare.com
//       → para abrirla e instalarla desde el celular por un túnel HTTPS
import { spawn } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const args = process.argv.slice(2);
const pubIndex = args.indexOf("--publico");
const publicUrl = pubIndex >= 0 ? args[pubIndex + 1] : "";
const port = Number(args.find((a, i) => /^\d+$/.test(a) && (pubIndex < 0 || i !== pubIndex + 1)) ?? 3000);
if (pubIndex >= 0) {
  let ok = false;
  try { const u = new URL(publicUrl); ok = u.protocol === "https:" && !["localhost", "127.0.0.1"].includes(u.hostname); } catch { ok = false; }
  if (!ok) {
    console.error("\n  Falta la URL HTTPS del túnel. Ejemplo:\n    npm run demo -- --publico https://xxxx.trycloudflare.com\n");
    process.exit(1);
  }
}
const dir = path.join(os.tmpdir(), "aztlan-en-tanda-demo");
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
const appUrl = publicUrl ? publicUrl.replace(/\/+$/, "") : `http://localhost:${port}`;
const env = {
  ...process.env,
  NODE_ENV: "development",
  PEY_MOCK: "1",
  APP_URL: appUrl,
  AZTLAN_SEED_DEMO: "1",
  AZTLAN_OTP_DELIVERY: "demo",
  AZTLAN_SESSION_SECRET: "demo-local-session-secret-no-usar-en-produccion",
  AZTLAN_DB_PATH: path.join(dir, "db.json"),
  AZTLAN_CHARGE_EXPIRATION_SECONDS: "900",
  AZTLAN_COBRO_BENEFICIARIO: "Rosa Hernández · Banco (demo)",
  ...(publicUrl ? { AZTLAN_PUBLIC_DEMO: "1" } : {}),
};
delete env.DATABASE_URL;
console.log(`
  Aztlan en Tanda · demo (cobros simulados, sin dinero real)
  ────────────────────────────────────────────────────────────────
  Abre:           ${appUrl}${publicUrl ? "   (usa esta misma URL en el celular y en la compu)" : ""}
  Organizadoras:  /login  · entran con su celular; en la demo el código aparece en pantalla
                    5512345678  Rosa Hernández (Tanda Familia Hernández)
                    5511112222  Doña Mary (modo tianguis, /cobrar)
                    5530303030  Don Chema (Tanda Abarrotes La Esquina)
                  Cada una ve solo lo suyo.
  Integrante:     /entrar · celular 5555556677 (Lupe)
  Datos nuevos cada vez que arrancas este comando.${publicUrl ? "\n  En el celular toca \"Instalar\" (Android) o Compartir → \"Agregar a inicio\" (iPhone)." : ""}
`);
const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-p", String(port)], { env, stdio: "inherit" });
child.on("exit", (code) => process.exit(code ?? 0));
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => child.kill(sig));
