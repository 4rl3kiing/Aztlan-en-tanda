"use client";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { api } from "@/lib/ui";

function LoginForm() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const router = useRouter();
  const nextParam = useSearchParams().get("next") ?? "";
  const next = /^\/[a-z-]*$/.test(nextParam) ? nextParam : "/tandas";
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setLoading(true); setError("");
    const r = await api("/api/auth/login", { method: "POST", body: { password } });
    setLoading(false);
    if (!r.ok) { setError(r.data.error ?? "No se pudo iniciar sesión."); return; }
    router.replace(next); router.refresh();
  }
  return (
    <main className="mx-auto max-w-md px-5 py-12">
      <p className="eyebrow">Organizador</p>
      <h1 className="mt-1 text-3xl font-bold">Administra tus tandas y cobros</h1>
      <form onSubmit={submit} className="card mt-6 space-y-4">
        <label className="label">Contraseña
          <input type="password" autoComplete="current-password" required minLength={12} value={password} onChange={(e) => setPassword(e.target.value)} className="input" />
        </label>
        {error && <p role="alert" className="alert-err text-sm">{error}</p>}
        <button disabled={loading} className="btn w-full">{loading ? "Verificando…" : "Entrar"}</button>
      </form>
      <p className="mt-4 text-center text-sm text-stone-600">¿Eres integrante de una tanda? <Link href="/entrar" className="font-semibold text-jade-700 underline">Entra con tu celular</Link></p>
    </main>
  );
}

export default function LoginPage() {
  return <Suspense><LoginForm /></Suspense>;
}
