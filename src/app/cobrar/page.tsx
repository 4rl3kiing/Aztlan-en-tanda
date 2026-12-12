"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { QrCharge, type ChargeView } from "@/components/QrCharge";
import { RatingPrompt } from "@/components/RatingPrompt";
import { Stars } from "@/components/Stars";
import { api, money, todayIso } from "@/lib/ui";

type Stall = { vendorName: string; stallName: string };
const KEY = "aztlan-puesto";
function loadStall(): Stall | null {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as Stall | null; return v?.vendorName && v?.stallName ? v : null; } catch { return null; }
}
function saveStall(s: Stall) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* sin almacenamiento: se pide cada vez */ } }
const QUICK = ["Fruta y verdura", "Abarrotes", "Comida", "Ropa"];

/** Modo tianguis: cobrar en dos toques desde el celular. Monto en el teclado,
 * "Cobrar" y el cliente escanea el QR con la app de su banco. */
export default function CobrarPage() {
  const [stall, setStall] = useState<Stall | null>(null);
  const [ready, setReady] = useState(false);
  const [denied, setDenied] = useState(false);
  const [digits, setDigits] = useState("");
  const [what, setWhat] = useState("");
  const [phone, setPhone] = useState("");
  const [pushMode, setPushMode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [active, setActive] = useState<{ charge: ChargeView; amount: number; concept: string; saleId: string } | null>(null);
  const [paidSaleId, setPaidSaleId] = useState<string | null>(null);
  const [mine, setMine] = useState<{ avg: number | null; count: number; qrImage: string; profileUrl: string } | null>(null);
  const [showMine, setShowMine] = useState(false);
  const [today, setToday] = useState<{ totalPaid: number; paid: number } | null>(null);

  const refreshToday = useCallback(() => api<{ conciliation: { totalPaid: number; paid: number } }>(`/api/cobros?date=${todayIso()}`).then((r) => {
    if (r.status === 401) { setDenied(true); return; }
    if (r.ok) setToday(r.data.conciliation);
  }), []);
  useEffect(() => {
    const t = setTimeout(() => { setStall(loadStall()); setReady(true); }, 0);
    void refreshToday();
    return () => clearTimeout(t);
  }, [refreshToday]);

  const amount = Number(digits || "0");
  function press(k: string) {
    setError("");
    if (k === "⌫") setDigits((d) => d.slice(0, -1));
    else setDigits((d) => (d + k).replace(/^0+/, "").slice(0, 7));
  }
  async function charge() {
    if (!stall || amount < 1) return;
    if (pushMode && phone.length !== 10) { setError("Escribe el celular del cliente (10 dígitos)."); return; }
    setBusy(true); setError("");
    const description = (what.trim() || "Venta en el tianguis").slice(0, 160);
    const sale = await api<{ sale: { id: string } }>("/api/cobros", { method: "POST", body: { ...stall, description, amount } });
    if (!sale.ok) { setBusy(false); setError(sale.data.error ?? "No se pudo crear el cobro."); return; }
    const pay = await api<{ charge: ChargeView }>(`/api/cobros/${sale.data.sale.id}/pay`, { method: "POST", body: { method: pushMode ? "push" : "qr", phone } });
    setBusy(false);
    if (!pay.ok) { setError(pay.data.error ?? "No se pudo generar el cobro."); return; }
    setActive({ charge: pay.data.charge, amount, concept: description, saleId: sale.data.sale.id });
  }
  function paid() { if (active) setPaidSaleId(active.saleId); setActive(null); setDigits(""); setWhat(""); setPhone(""); void refreshToday(); }
  function next() { setPaidSaleId(null); void loadMine(); }
  const loadMine = useCallback(() => {
    const st = stall?.stallName; if (!st) return Promise.resolve();
    return api<{ vendor: { avg: number | null; count: number } | null; qrImage?: string; profileUrl?: string }>(`/api/puestos/mine?stallName=${encodeURIComponent(st)}`).then((r) => {
      if (r.ok && r.data.vendor && r.data.qrImage) setMine({ avg: r.data.vendor.avg, count: r.data.vendor.count, qrImage: r.data.qrImage, profileUrl: r.data.profileUrl ?? "" });
    });
  }, [stall]);
  useEffect(() => { void loadMine(); }, [loadMine]);

  if (denied) return <main className="mx-auto max-w-md px-5 py-12 text-center"><p className="text-stone-600">El modo tianguis es para quien cobra.</p><Link href="/login?next=/cobrar" className="btn mt-4">Entrar como organizador</Link></main>;
  if (!ready) return <main className="mx-auto max-w-md px-5 py-12 text-stone-500">Cargando…</main>;
  if (!stall) return <StallSetup onSave={(s) => { saveStall(s); setStall(s); }} />;

  if (paidSaleId) return (
    <main className="mx-auto max-w-md px-4 py-4"><RatingPrompt saleId={paidSaleId} onNext={next} /></main>
  );
  if (active) return (
    <main className="mx-auto max-w-md px-4 py-4">
      <QrCharge charge={active.charge} amount={active.amount} concept={active.concept} onPaid={paid} onClose={() => setActive(null)} />
      <p className="mt-3 text-center text-xs text-stone-500">Muéstrale esta pantalla al cliente. Cambia sola a “¡Pago recibido!”.</p>
    </main>
  );

  return (
    <main className="mx-auto flex max-w-md flex-col px-4 py-4">
      <div className="flex items-center justify-between text-sm">
        <button className="truncate text-left text-stone-600" onClick={() => setStall(null)} title="Cambiar puesto">🏪 <span className="font-semibold text-stone-800">{stall.stallName}</span></button>
        {today && <Link href="/cobros" className="badge badge-ok shrink-0 whitespace-nowrap">Hoy {money(today.totalPaid)} ({today.paid})</Link>}
      </div>
      {mine && (
        <button onClick={() => setShowMine(true)} className="mt-2 flex w-full items-center justify-between rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm">
          <span className="flex items-center gap-2"><Stars value={mine.avg ?? 0} size="text-base" /> <strong>{mine.avg ?? "—"}</strong> <span className="text-stone-500">({mine.count} verificadas)</span></span>
          <span className="font-semibold text-jade-700">QR de mi puesto</span>
        </button>
      )}
      {showMine && mine && (
        <div role="dialog" aria-modal="true" aria-label="QR de mi puesto" className="fixed inset-0 z-50 flex items-end bg-black/40 sm:items-center sm:justify-center" onClick={() => setShowMine(false)}>
          <div className="w-full rounded-t-3xl bg-white p-6 pb-10 text-center sm:max-w-sm sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
            <p className="text-lg font-bold">{stall.stallName}</p>
            <p className="text-sm text-stone-600">Tus clientes lo escanean con la cámara para ver tus calificaciones antes de comprar.</p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={mine.qrImage} alt="QR del perfil del puesto" width={220} height={220} className="mx-auto mt-4 rounded-xl border-8 border-white shadow" />
            <a href={mine.profileUrl} target="_blank" rel="noopener noreferrer" className="mt-2 block text-xs text-stone-500 underline">Ver mi perfil público</a>
            <button onClick={() => setShowMine(false)} className="btn mt-4 w-full">Listo</button>
          </div>
        </div>
      )}

      <div className="mt-4 rounded-3xl bg-jade-900 px-5 py-6 text-right text-white">
        <p className="text-xs uppercase tracking-wider text-jade-100">Monto a cobrar</p>
        <p className="mt-1 text-5xl font-bold tabular-nums" aria-live="polite">{money(amount)}</p>
      </div>

      <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
        {QUICK.map((q) => <button key={q} onClick={() => setWhat(what === q ? "" : q)} className={`shrink-0 rounded-full border px-3 py-1.5 text-sm ${what === q ? "border-jade-700 bg-jade-50 font-semibold text-jade-900" : "border-stone-300 bg-white text-stone-600"}`}>{q}</button>)}
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9", "00", "0", "⌫"].map((k) => (
          <button key={k} onClick={() => press(k)} aria-label={k === "⌫" ? "Borrar" : k} className="rounded-2xl border border-stone-200 bg-white py-4 text-2xl font-semibold shadow-sm active:bg-stone-100">{k}</button>
        ))}
      </div>

      {pushMode && (
        <label className="label mt-3">Celular del cliente
          <input className="input" inputMode="numeric" placeholder="5512345678" value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, "").slice(0, 10))} />
        </label>
      )}
      {error && <p role="alert" className="alert-err mt-3 text-sm">{error}</p>}

      <button disabled={busy || amount < 1} onClick={() => void charge()} className="btn mt-4 w-full py-4 text-xl">
        {busy ? "Generando…" : pushMode ? `Enviar cobro de ${money(amount)}` : `Cobrar ${money(amount)} con QR`}
      </button>
      <button onClick={() => { setPushMode(!pushMode); setError(""); }} className="mt-2 py-2 text-sm font-semibold text-jade-700">
        {pushMode ? "Mejor mostrar QR" : "El cliente no puede escanear: enviar al celular"}
      </button>
    </main>
  );
}

function StallSetup({ onSave }: { onSave: (s: Stall) => void }) {
  const [vendorName, setVendor] = useState("");
  const [stallName, setStallName] = useState("");
  const [existing, setExisting] = useState<Stall[]>([]);
  useEffect(() => { void api<{ stalls: Stall[] }>("/api/puestos/mine?list=1").then((r) => { if (r.ok) setExisting(r.data.stalls ?? []); }); }, []);
  return (
    <main className="mx-auto max-w-md px-5 py-10">
      <p className="eyebrow">Modo tianguis</p>
      <h1 className="mt-1 text-3xl font-bold">¿Cómo se llama tu puesto?</h1>
      <p className="mt-2 text-stone-600">Solo la primera vez. Aparece en tus cortes del día.</p>
      {existing.length > 0 && (
        <div className="mt-6 space-y-2">
          <p className="text-sm font-semibold text-stone-700">Tus puestos</p>
          {existing.map((x) => (
            <button key={x.stallName} onClick={() => onSave(x)} className="card flex w-full items-center justify-between py-3 text-left transition hover:border-jade-600">
              <span><span className="block font-semibold">{x.stallName}</span><span className="text-sm text-stone-500">{x.vendorName}</span></span><span className="text-jade-700">Usar →</span>
            </button>
          ))}
          <p className="pt-2 text-sm text-stone-500">O registra uno nuevo:</p>
        </div>
      )}
      <form className="card mt-6 space-y-4" onSubmit={(e) => { e.preventDefault(); onSave({ vendorName: vendorName.trim(), stallName: stallName.trim() }); }}>
        <label className="label">Tu nombre<input className="input" value={vendorName} onChange={(e) => setVendor(e.target.value)} placeholder="Doña Mary" required maxLength={80} /></label>
        <label className="label">Puesto o tienda<input className="input" value={stallName} onChange={(e) => setStallName(e.target.value)} placeholder="Frutas Doña Mary · Tianguis de Coyoacán" required maxLength={100} /></label>
        <button className="btn w-full">Empezar a cobrar</button>
      </form>
    </main>
  );
}
