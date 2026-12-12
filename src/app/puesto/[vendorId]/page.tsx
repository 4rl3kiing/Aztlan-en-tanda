"use client";
import { use, useEffect, useState } from "react";
import { Stars } from "@/components/Stars";
import { api, fmtDate } from "@/lib/ui";

type Summary = { id: string; name: string; stallName: string; avg: number | null; count: number; distribution: { stars: number; count: number }[]; paidSales: number; since: string; recent: { stars: number; comment: string | null; createdAt: string }[] };

/** Perfil público: el comprador lo abre escaneando el QR del puesto, antes de comprar. */
export default function PuestoPage({ params }: { params: Promise<{ vendorId: string }> }) {
  const { vendorId } = use(params);
  const [v, setV] = useState<Summary | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { void api<{ vendor: Summary }>(`/api/puestos/${vendorId}`).then((r) => { if (r.ok) setV(r.data.vendor); else setError(r.data.error ?? "Puesto no encontrado."); }); }, [vendorId]);
  if (error) return <main className="mx-auto max-w-md px-5 py-12"><p className="alert-err">{error}</p></main>;
  if (!v) return <main className="mx-auto max-w-md px-5 py-12 text-stone-500">Cargando…</main>;
  const max = Math.max(1, ...v.distribution.map((d) => d.count));
  return (
    <main className="mx-auto max-w-md px-5 py-8">
      <p className="eyebrow">Puesto verificado con CoDi</p>
      <h1 className="mt-1 text-3xl font-bold">{v.stallName}</h1>
      <p className="text-stone-600">Atiende {v.name}</p>
      <div className="card mt-5">
        <div className="flex items-center gap-4">
          <p className="text-5xl font-extrabold text-jade-900">{v.avg ?? "—"}</p>
          <div>
            <Stars value={v.avg ?? 0} size="text-2xl" />
            <p className="text-sm text-stone-600">{v.count} calificación(es) verificada(s)</p>
          </div>
        </div>
        <ul className="mt-4 space-y-1">
          {v.distribution.map((d) => (
            <li key={d.stars} className="flex items-center gap-2 text-xs text-stone-600">
              <span className="w-3">{d.stars}</span><span className="text-cempa-400">★</span>
              <span className="h-2 flex-1 overflow-hidden rounded-full bg-stone-100"><span className="block h-full rounded-full bg-cempa-400" style={{ width: `${(d.count / max) * 100}%` }} /></span>
              <span className="w-6 text-right">{d.count}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <div className="card py-3"><p className="text-xs text-stone-500">Ventas cobradas con CoDi</p><p className="text-2xl font-bold">{v.paidSales}</p></div>
        <div className="card py-3"><p className="text-xs text-stone-500">Cobrando desde</p><p className="text-2xl font-bold">{fmtDate(v.since, { month: "short", year: "numeric" })}</p></div>
      </div>
      <div className="mt-3 rounded-xl border border-jade-100 bg-jade-50 px-4 py-3 text-sm text-jade-900">
        🔒 Cada calificación viene de una compra pagada con CoDi a este puesto. Nadie puede calificar sin haber comprado, y cada compra califica una sola vez.
      </div>
      {v.recent.length > 0 && (
        <section className="mt-6">
          <h2 className="font-bold">Lo que dicen los compradores</h2>
          <ul className="mt-2 space-y-2">
            {v.recent.map((r, i) => (
              <li key={i} className="card py-3">
                <div className="flex items-center justify-between"><Stars value={r.stars} size="text-sm" /><span className="text-xs text-stone-500">{fmtDate(r.createdAt)}</span></div>
                <p className="mt-1 text-stone-800">{r.comment}</p>
                <p className="mt-1 text-xs text-jade-700">✓ Compra verificada</p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
