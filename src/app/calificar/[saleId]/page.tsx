"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, use, useEffect, useState } from "react";
import { api, money } from "@/lib/ui";

type Info = { vendor: { id: string; name: string; stallName: string } | null; sale: { description: string; amount: number; paidAt: string } };
const LABELS = ["", "Muy mal", "Mal", "Regular", "Bien", "¡Excelente!"];

function Rate({ saleId }: { saleId: string }) {
  const t = useSearchParams().get("t") ?? "";
  const [info, setInfo] = useState<Info | null>(null);
  const [error, setError] = useState("");
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState("");
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void api<Info>(`/api/calificar/${saleId}?t=${encodeURIComponent(t)}`).then((r) => { if (r.ok) setInfo(r.data); else setError(r.data.error ?? "Enlace no válido."); });
  }, [saleId, t]);
  async function send() {
    setBusy(true);
    const r = await api<{ vendorId: string }>(`/api/calificar/${saleId}`, { method: "POST", body: { t, stars, comment } });
    setBusy(false);
    if (!r.ok) { setError(r.data.error ?? "No se pudo guardar."); return; }
    setDone(r.data.vendorId);
  }
  if (error && !info) return <div className="card mt-6 text-center"><p className="text-stone-700">{error}</p></div>;
  if (!info) return <p className="mt-6 text-stone-500">Cargando…</p>;
  if (done) return (
    <div className="card mt-6 text-center">
      <div className="animate-pop mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-cempa-400 text-3xl text-white">★</div>
      <p className="mt-3 text-xl font-bold">¡Gracias por calificar!</p>
      <p className="text-stone-600">Tu calificación ayuda a otros compradores a confiar en {info.vendor?.stallName}.</p>
      <Link href={`/puesto/${done}`} className="btn-outline mt-4">Ver el puesto</Link>
    </div>
  );
  return (
    <div className="card mt-6">
      <p className="text-sm text-stone-500">Tu compra en</p>
      <p className="text-xl font-bold">{info.vendor?.stallName}</p>
      <p className="text-sm text-stone-600">{info.sale.description} · {money(info.sale.amount)} · pagada con CoDi ✓</p>
      <div className="mt-6 flex justify-center gap-1" role="radiogroup" aria-label="Calificación">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} role="radio" aria-checked={stars === n} aria-label={`${n} estrella(s)`} onClick={() => setStars(n)} className={`text-5xl leading-none transition ${n <= stars ? "text-cempa-400" : "text-stone-300"} active:scale-90`}>★</button>
        ))}
      </div>
      <p className="mt-2 h-5 text-center text-sm font-semibold text-stone-700">{LABELS[stars]}</p>
      <label className="label mt-4">Comentario (opcional)
        <textarea className="input" rows={2} maxLength={140} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="¿Qué tal te atendieron?" />
      </label>
      <button disabled={!stars || busy} onClick={() => void send()} className="btn mt-4 w-full">{busy ? "Enviando…" : "Enviar calificación"}</button>
      {error && <p role="alert" className="alert-err mt-3 text-sm">{error}</p>}
      <p className="mt-3 text-center text-xs text-stone-500">Solo pueden calificar quienes pagaron con CoDi: una calificación por compra.</p>
    </div>
  );
}
export default function CalificarPage({ params }: { params: Promise<{ saleId: string }> }) {
  const { saleId } = use(params);
  return (
    <main className="mx-auto max-w-md px-5 py-10">
      <p className="eyebrow">Calificación verificada</p>
      <h1 className="mt-1 text-3xl font-bold">¿Cómo te fue?</h1>
      <Suspense><Rate saleId={saleId} /></Suspense>
    </main>
  );
}
