"use client";
import { useState } from "react";
import { api } from "@/lib/ui";

/** Acceso con celular → código de 6 dígitos por SMS. Integrantes (por defecto)
 * u organizadoras (as="organizer"): mismo código, sesiones distintas. */
export function PhoneLogin({ onDone, title = "Entra con tu celular", as = "participant" }: { onDone: () => void; title?: string; as?: "participant" | "organizer" }) {
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [demoCode, setDemoCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function requestCode(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    const r = await api<{ demoCode?: string }>("/api/auth/participant/request-otp", { method: "POST", body: { phone } });
    setBusy(false);
    if (!r.ok) { setError(r.data.error ?? "No se pudo enviar el código."); return; }
    setDemoCode(r.data.demoCode ?? ""); setStep("code");
  }
  async function verify(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    const r = await api(as === "organizer" ? "/api/auth/organizer/verify-otp" : "/api/auth/participant/verify-otp", { method: "POST", body: { phone, code } });
    setBusy(false);
    if (!r.ok) { setError(r.data.error ?? "Código incorrecto."); return; }
    onDone();
  }
  return (
    <div className="card">
      <h2 className="text-xl font-bold">{title}</h2>
      {step === "phone" ? (
        <form onSubmit={requestCode} className="mt-4 space-y-4">
          <label className="label">Tu celular (10 dígitos)
            <input className="input text-lg tracking-wider" inputMode="numeric" autoComplete="tel-national" placeholder="55 1234 5678" value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, "").slice(0, 10))} required />
          </label>
          <button disabled={busy || phone.length !== 10} className="btn w-full">{busy ? "Enviando…" : "Recibir código por SMS"}</button>
          <p className="text-xs text-stone-500">Sin contraseñas: te mandamos un código que dura 5 minutos.</p>
        </form>
      ) : (
        <form onSubmit={verify} className="mt-4 space-y-4">
          <p className="text-sm text-stone-600">Enviamos un código al {phone.slice(0, 2)} **** {phone.slice(-4)}. <button type="button" className="font-semibold text-jade-700 underline" onClick={() => { setStep("phone"); setCode(""); }}>Cambiar</button></p>
          {demoCode && (
            <div className="rounded-xl border border-cempa-400 bg-cempa-100 px-4 py-3 text-sm text-cempa-700">
              Modo demo: tu código es <span className="font-mono text-base font-bold">{demoCode}</span>{" "}
              <button type="button" className="ml-1 font-semibold underline" onClick={() => setCode(demoCode)}>Usarlo</button>
            </div>
          )}
          <label className="label">Código de 6 dígitos
            <input className="input text-center font-mono text-2xl tracking-[0.5em]" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} required />
          </label>
          <button disabled={busy || code.length !== 6} className="btn w-full">{busy ? "Verificando…" : "Entrar"}</button>
        </form>
      )}
      {error && <p role="alert" className="alert-err mt-4 text-sm">{error}</p>}
    </div>
  );
}
