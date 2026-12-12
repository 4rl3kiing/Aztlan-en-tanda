"use client";

import Link from "next/link";
import { use, useCallback, useEffect, useState } from "react";
import { QrCharge, type ChargeView } from "@/components/QrCharge";
import { RatingPrompt } from "@/components/RatingPrompt";
import { api, money } from "@/lib/ui";

interface SaleDetail { sale: { id: string; description: string; amount: number; status: string; paidAt: string | null; createdAt: string; receiptFolio: string | null }; vendor: { name: string; stallName: string } | null }

export default function CobroPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [detail, setDetail] = useState<SaleDetail | null>(null);
  const [error, setError] = useState("");
  const [charge, setCharge] = useState<ChargeView | null>(null);
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => api<SaleDetail>(`/api/cobros/${id}`).then((r) => {
    if (!r.ok) { setError(r.status === 401 ? "Entra como organizador para ver este cobro." : r.data.error ?? "No se pudo cargar el cobro."); return; }
    setDetail(r.data);
  }), [id]);
  useEffect(() => { void load(); }, [load]);

  async function pay(method: "qr" | "push") {
    setBusy(true); setError(""); setCharge(null);
    const r = await api<{ charge: ChargeView }>(`/api/cobros/${id}/pay`, { method: "POST", body: { method, phone } });
    setBusy(false);
    if (!r.ok) { setError(r.data.error ?? "No se pudo generar el cobro."); return; }
    setCharge(r.data.charge);
  }

  if (!detail) return <main className="mx-auto max-w-md px-5 py-12">{error ? <p className="alert-err">{error}</p> : <p className="text-stone-500">Cargando cobro…</p>}</main>;
  const { sale, vendor } = detail;
  return (
    <main className="mx-auto max-w-md px-5 py-8">
      <Link href="/cobros" className="text-sm font-medium text-jade-700 hover:underline">← Cobros del día</Link>
      <p className="eyebrow mt-4">{vendor?.stallName}</p>
      <h1 className="mt-1 text-2xl font-bold">{sale.description}</h1>
      <p className="mt-2 text-4xl font-bold">{money(sale.amount)} <span className="text-base font-medium text-stone-500">MXN</span></p>
      {error && <p className="alert-err mt-4">{error}</p>}

      {sale.status === "pagado" ? (
        <div className="card mt-6 text-center">
          <div className="animate-pop mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-jade-600 text-3xl text-white">✓</div>
          <p className="mt-3 text-xl font-bold text-jade-900">Pagado</p>
          {sale.paidAt && <p className="text-sm text-stone-600">{new Date(sale.paidAt).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" })}</p>}
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {sale.receiptFolio && <Link href={`/comprobante/${sale.receiptFolio}`} className="btn-outline">🧾 Comprobante</Link>}
            <Link href="/cobros" className="btn">Nuevo cobro</Link>
          </div>
        </div>
      ) : null}
      {sale.status === "pagado" ? (
        <div className="mt-4"><RatingPrompt saleId={sale.id} /></div>
      ) : charge ? (
        <div className="mt-6"><QrCharge charge={charge} amount={sale.amount} concept={sale.description} onPaid={() => { setCharge(null); void load(); }} onClose={() => setCharge(null)} /></div>
      ) : (
        <div className="card mt-6 space-y-4">
          <button disabled={busy} onClick={() => void pay("qr")} className="btn w-full py-4 text-lg">Mostrar QR para escanear</button>
          <div className="flex items-center gap-3 text-xs text-stone-400"><span className="h-px flex-1 bg-stone-200" />o<span className="h-px flex-1 bg-stone-200" /></div>
          <label className="label">Enviar cobro al celular del cliente
            <input className="input" value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, "").slice(0, 10))} inputMode="numeric" placeholder="5512345678" />
          </label>
          <button disabled={busy || phone.length !== 10} onClick={() => void pay("push")} className="btn-outline w-full">Enviar solicitud CoDi</button>
        </div>
      )}
    </main>
  );
}
