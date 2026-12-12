"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, fmtDate, money, todayIso } from "@/lib/ui";

interface SaleRow { id: string; description: string; amount: number; status: string; paidAt: string | null; createdAt: string; vendor: { name: string; stallName: string } | null; receiptFolio: string | null }
interface Conciliation { date: string; sales: number; paid: number; pending: number; totalPaid: number; totalPending: number }
interface Dup { id: string; amount: number; receivedAt: string; refundedAt: string | null }

export default function CobrosPage() {
  const router = useRouter();
  const [date, setDate] = useState(todayIso());
  const [sales, setSales] = useState<SaleRow[] | null>(null);
  const [conc, setConc] = useState<Conciliation | null>(null);
  const [dups, setDups] = useState<Dup[]>([]);
  const [denied, setDenied] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState({ vendorName: "", stallName: "", description: "", amount: "" });

  const load = (d = date) => void api<{ sales: SaleRow[]; conciliation: Conciliation; duplicateRefunds: Dup[] }>(`/api/cobros?date=${d}`).then((r) => {
    if (r.status === 401) { setDenied(true); return; }
    setSales(r.data.sales ?? []); setConc(r.data.conciliation ?? null); setDups(r.data.duplicateRefunds ?? []);
  });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => load(), []);

  async function createSale(e: React.FormEvent) {
    e.preventDefault(); setLoading(true); setMsg(null);
    const r = await api<{ sale?: { id: string } }>("/api/cobros", { method: "POST", body: { ...form, amount: Number(form.amount) } });
    setLoading(false);
    if (!r.ok || !r.data.sale) { setMsg({ ok: false, text: r.data.error ?? "Error al crear el cobro." }); return; }
    router.push(`/cobros/${r.data.sale.id}`);
  }
  async function refunded(id: string) {
    const r = await api("/api/refunds", { method: "POST", body: { duplicateId: id } });
    setMsg({ ok: r.ok, text: r.ok ? "Devolución registrada." : r.data.error ?? "No se pudo registrar." }); load();
  }

  if (denied) return <main className="mx-auto max-w-md px-5 py-12 text-center"><p className="text-stone-600">Esta sección es para quien cobra.</p><Link href="/login" className="btn mt-4">Entrar como organizador</Link></main>;
  const pendingDups = dups.filter((x) => !x.refundedAt);
  return (
    <main className="mx-auto max-w-4xl px-5 py-10">
      <p className="eyebrow">Tianguis y abarrotes</p>
      <h1 className="mt-1 text-3xl font-bold">Cobros con CoDi</h1>
      <p className="mt-1 text-stone-600">Cobra una venta con QR o directo al celular del cliente. Sin terminal, sin comisión por tarjeta.</p>
      {msg && <p className={`mt-4 ${msg.ok ? "alert-ok" : "alert-err"}`}>{msg.text}</p>}

      <form onSubmit={createSale} className="card mt-6 grid gap-4 sm:grid-cols-2 print:hidden">
        <h2 className="text-lg font-bold sm:col-span-2">Nuevo cobro</h2>
        <label className="label">¿Qué vendiste?<input className="input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="2 kg de jitomate y aguacate" required maxLength={160} /></label>
        <label className="label">Monto (MXN)<input type="number" min={1} step={1} className="input text-lg font-semibold" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} placeholder="150" required /></label>
        <label className="label">Vendedor(a)<input className="input" value={form.vendorName} onChange={(e) => setForm({ ...form, vendorName: e.target.value })} placeholder="Doña Mary" required maxLength={80} /></label>
        <label className="label">Puesto o tienda<input className="input" value={form.stallName} onChange={(e) => setForm({ ...form, stallName: e.target.value })} placeholder="Tianguis de Coyoacán" required maxLength={100} /></label>
        <button disabled={loading} className="btn sm:col-span-2">{loading ? "Creando…" : "Crear y cobrar"}</button>
      </form>

      <section className="mt-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="text-xl font-bold">Corte del día <span className="hidden text-base font-normal text-stone-500 print:inline">· {date}</span></h2>
          <div className="flex items-center gap-2 print:hidden"><button onClick={() => window.print()} className="btn-outline btn-sm">🖨️ Imprimir corte</button>
          <input type="date" className="input mt-0 w-auto" value={date} onChange={(e) => { setDate(e.target.value); load(e.target.value); }} /></div>
        </div>
        {conc && (
          <div className="mt-3 grid grid-cols-3 gap-3">
            <div className="card py-3"><p className="text-xs text-stone-500">Cobrado</p><p className="text-2xl font-bold text-jade-800">{money(conc.totalPaid)}</p><p className="text-xs text-stone-500">{conc.paid} venta(s)</p></div>
            <div className="card py-3"><p className="text-xs text-stone-500">Por cobrar</p><p className="text-2xl font-bold text-cempa-700">{money(conc.totalPending)}</p><p className="text-xs text-stone-500">{conc.pending} venta(s)</p></div>
            <div className="card py-3"><p className="text-xs text-stone-500">Total del día</p><p className="text-2xl font-bold">{money(conc.totalPaid + conc.totalPending)}</p><p className="text-xs text-stone-500">{conc.sales} venta(s)</p></div>
          </div>
        )}
        {pendingDups.length > 0 && (
          <div className="card mt-3 border-cempa-400">
            <p className="font-semibold text-cempa-700">Pagos dobles por devolver: {money(pendingDups.reduce((s, x) => s + x.amount, 0))}</p>
            <ul className="mt-2 space-y-2 text-sm">{pendingDups.map((x) => <li key={x.id} className="flex items-center justify-between gap-2"><span>{money(x.amount)} · {fmtDate(x.receivedAt)}</span><button className="btn-outline btn-sm" onClick={() => void refunded(x.id)}>Marcar devuelto</button></li>)}</ul>
          </div>
        )}
        <div className="mt-4 space-y-2">
          {sales?.map((s) => (
            <Link key={s.id} href={`/cobros/${s.id}`} className="card flex items-center justify-between gap-3 py-3 transition hover:border-jade-600">
              <div><p className="font-semibold">{s.description}</p><p className="text-xs text-stone-500">{s.vendor?.stallName} · {new Date(s.createdAt).toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" })}</p></div>
              <div className="text-right"><p className="font-bold">{money(s.amount)}</p>{s.status === "pagado" ? <span className="badge badge-ok">Pagado</span> : <span className="badge badge-warn">Pendiente</span>}{s.receiptFolio && <p className="mt-0.5 font-mono text-[10px] text-stone-500">{s.receiptFolio}</p>}</div>
            </Link>
          ))}
          {sales?.length === 0 && <p className="card text-center text-stone-500">Sin cobros este día.</p>}
        </div>
      </section>
    </main>
  );
}
