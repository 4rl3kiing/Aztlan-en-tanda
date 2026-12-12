"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, use, useEffect, useState } from "react";
import { PhoneLogin } from "@/components/PhoneLogin";
import { api } from "@/lib/ui";

function Join({ id }: { id: string }) {
  const router = useRouter();
  const search = useSearchParams();
  const [code, setCode] = useState(search.get("codigo") ?? "");
  const [role, setRole] = useState<string | null | undefined>(undefined);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [waitlisted, setWaitlisted] = useState<number | null>(null);
  const loadMe = () => void api<{ role: string | null }>("/api/auth/me").then((r) => setRole(r.data.role ?? null));
  useEffect(loadMe, []);
  async function join(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    const r = await api<{ status?: string; waitlist?: { position: number } }>(`/api/tandas/${id}/join`, { method: "POST", body: { name, invitationCode: code.trim() } });
    setBusy(false);
    if (!r.ok) { setError(r.data.error ?? "No se pudo completar."); return; }
    if (r.data.status === "waitlisted") { setWaitlisted(r.data.waitlist?.position ?? 0); return; }
    router.replace(`/tanda/${id}`);
  }
  if (role === undefined) return <p className="text-stone-500">Cargando…</p>;
  if (role !== "participant") return (
    <>
      <p className="mt-2 text-stone-600">Primero confirma tu celular. Debe ser el mismo al que te llegó la invitación.</p>
      <div className="mt-6"><PhoneLogin title="Confirma tu celular" onDone={loadMe} /></div>
    </>
  );
  if (waitlisted !== null) return <div className="card mt-6 text-center"><p className="text-xl font-bold">Estás en lista de espera</p><p className="mt-2 text-stone-600">La tanda ya está llena. Quedaste en el lugar #{waitlisted}; si se libera un lugar, entras automáticamente.</p></div>;
  return (
    <form onSubmit={join} className="card mt-6 space-y-4">
      <label className="label">¿Cómo te llamas?
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej. Lupita Hernández" required minLength={2} maxLength={80} />
      </label>
      <label className="label">Código de invitación
        <input className="input font-mono" value={code} onChange={(e) => setCode(e.target.value)} required />
      </label>
      <button disabled={busy} className="btn w-full">{busy ? "Entrando…" : "Entrar a la tanda"}</button>
      {error && <p role="alert" className="alert-err text-sm">{error}</p>}
    </form>
  );
}

export default function UnirsePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <main className="mx-auto max-w-md px-5 py-12">
      <p className="eyebrow">Invitación</p>
      <h1 className="mt-1 text-3xl font-bold">Te invitaron a una tanda</h1>
      <Suspense><Join id={id} /></Suspense>
    </main>
  );
}
