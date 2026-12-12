"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, cadenceLabel, fmtDate, money, todayIso } from "@/lib/ui";

interface TandaRow {
  id: string; groupName: string; organizerName: string; installmentAmount: number; installments: number; cadence: string; startDate: string; stock: number; status: string;
  activeCount: number; overdueMembers: number; pendingAlerts: number; toDeliver: number; deliveredTurns: number;
  currentTurn: { turn: number; recipientName: string | null; dueDate: string; paidCount: number; memberCount: number } | null;
}

export default function TandasPage() {
  const [tandas, setTandas] = useState<TandaRow[] | null>(null);
  const [denied, setDenied] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState({ organizerName: "", groupName: "", amountPerTurn: "500", members: "10", cadence: "semanal", startDate: todayIso(), guarantee: true });

  const load = () => void api<{ tandas: TandaRow[] }>("/api/tandas").then((r) => { if (r.status === 401) setDenied(true); else setTandas(r.data.tandas ?? []); });
  useEffect(load, []);

  async function createTanda(e: React.FormEvent) {
    e.preventDefault(); setLoading(true); setMsg(null);
    const r = await api<{ tanda?: { id: string } }>("/api/tandas", { method: "POST", body: { ...form, amountPerTurn: Number(form.amountPerTurn), members: Number(form.members) } });
    setLoading(false);
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Error al crear la tanda." }); return; }
    setMsg({ ok: true, text: "Tanda creada. Entra a ella para invitar a la familia." });
    setOpen(false); setForm({ ...form, groupName: "" }); load();
  }

  if (denied) return <main className="mx-auto max-w-md px-5 py-12 text-center"><p className="text-stone-600">Esta sección es para quien organiza.</p><Link href="/login" className="btn mt-4">Entrar como organizador</Link></main>;
  const total = tandas?.reduce((acc, t) => acc + t.overdueMembers, 0) ?? 0;
  const deliver = tandas?.reduce((acc, t) => acc + t.toDeliver, 0) ?? 0;

  return (
    <main className="mx-auto max-w-4xl px-5 py-10">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><p className="eyebrow">Organizador</p><h1 className="mt-1 text-3xl font-bold">Tus tandas</h1></div>
        <button className="btn" onClick={() => setOpen(!open)}>{open ? "Cancelar" : "+ Nueva tanda"}</button>
      </div>
      {tandas && tandas.length > 0 && (
        <div className="mt-5 grid grid-cols-3 gap-3">
          <div className="card py-3"><p className="text-xs text-stone-500">Tandas</p><p className="text-2xl font-bold">{tandas.length}</p></div>
          <div className="card py-3"><p className="text-xs text-stone-500">Integrantes atrasados</p><p className={`text-2xl font-bold ${total ? "text-red-700" : ""}`}>{total}</p></div>
          <div className="card py-3"><p className="text-xs text-stone-500">Bolsas por entregar</p><p className={`text-2xl font-bold ${deliver ? "text-cempa-700" : ""}`}>{deliver}</p></div>
        </div>
      )}
      {msg && <p className={`mt-4 ${msg.ok ? "alert-ok" : "alert-err"}`}>{msg.text}</p>}

      {open && (
        <form onSubmit={createTanda} className="card mt-6 grid gap-4 sm:grid-cols-2">
          <h2 className="text-lg font-bold sm:col-span-2">Nueva tanda familiar</h2>
          <label className="label">Nombre del grupo<input className="input" value={form.groupName} onChange={(e) => setForm({ ...form, groupName: e.target.value })} placeholder="Tanda Familia Hernández" required maxLength={100} /></label>
          <label className="label">Quién organiza<input className="input" value={form.organizerName} onChange={(e) => setForm({ ...form, organizerName: e.target.value })} placeholder="Mamá Rosa" required maxLength={80} /></label>
          <label className="label">Cuota por persona (MXN)<input type="number" min={1} step={1} className="input" value={form.amountPerTurn} onChange={(e) => setForm({ ...form, amountPerTurn: e.target.value })} required /></label>
          <label className="label">Número de integrantes (2 a 20)<input type="number" min={2} max={20} className="input" value={form.members} onChange={(e) => setForm({ ...form, members: e.target.value })} required /></label>
          <label className="label">Cada cuánto se paga<select className="input" value={form.cadence} onChange={(e) => setForm({ ...form, cadence: e.target.value })}><option value="semanal">Cada semana</option><option value="quincenal">Cada 15 días</option></select></label>
          <label className="label">Primer pago<input type="date" className="input" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} required /></label>
          <label className="flex items-start gap-3 rounded-xl border border-stone-200 px-4 py-3 text-sm sm:col-span-2">
            <input type="checkbox" className="mt-1 h-4 w-4 accent-jade-700" checked={form.guarantee} onChange={(e) => setForm({ ...form, guarantee: e.target.checked })} />
            <span><span className="font-semibold">Pedir garantía de una cuota</span> <span className="text-stone-600">(recomendado). Cada quien deja {money(Number(form.amountPerTurn) || 0)} antes del primer turno: si alguien se atrasa, cubre su cuota; si cumple, se le devuelve al terminar.</span></span>
          </label>
          <p className="rounded-xl bg-jade-50 px-4 py-3 text-sm text-jade-900 sm:col-span-2">
            Cada turno, {form.members || "?"} personas pagan {money(Number(form.amountPerTurn) || 0)} y una recibe <strong>{money((Number(form.amountPerTurn) || 0) * (Number(form.members) || 0))}</strong>. La tanda dura {form.members || "?"} turnos, {cadenceLabel(form.cadence)}.
          </p>
          <button disabled={loading} className="btn sm:col-span-2">{loading ? "Creando…" : "Crear tanda"}</button>
        </form>
      )}

      <div className="mt-6 space-y-3">
        {tandas === null && <p className="text-stone-500">Cargando…</p>}
        {tandas?.map((t) => (
          <Link key={t.id} href={`/tanda/${t.id}`} className="card block transition hover:border-jade-600">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-lg font-bold">{t.groupName}</p>
                <p className="text-sm text-stone-500">{money(t.installmentAmount)} {cadenceLabel(t.cadence)} · {t.activeCount}/{t.stock} integrantes · organiza {t.organizerName}</p>
              </div>
              <div className="flex flex-wrap gap-1">
                {t.status === "cerrada" ? <span className="badge badge-muted">Terminada</span> : t.status === "llena" ? <span className="badge badge-warn">Cupo lleno</span> : <span className="badge badge-ok">Abierta</span>}
                {t.pendingAlerts > 0 && <span className="badge badge-bad">⚠️ {t.pendingAlerts} alerta(s) de cuenta</span>}
                {t.overdueMembers > 0 && <span className="badge badge-bad">{t.overdueMembers} atrasado(s)</span>}
                {t.toDeliver > 0 && <span className="badge badge-warn">{t.toDeliver} por entregar</span>}
              </div>
            </div>
            {t.currentTurn && (
              <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
                <span className="text-stone-700">Turno #{t.currentTurn.turn}: recibe <strong>{t.currentTurn.recipientName ?? "lugar libre"}</strong> · cuotas hasta el {fmtDate(t.currentTurn.dueDate)}</span>
                <div className="h-2 min-w-24 flex-1 overflow-hidden rounded-full bg-stone-200"><div className="h-full bg-jade-600" style={{ width: `${t.currentTurn.memberCount ? (t.currentTurn.paidCount / t.currentTurn.memberCount) * 100 : 0}%` }} /></div>
                <span className="text-xs text-stone-600">{t.currentTurn.paidCount}/{t.currentTurn.memberCount}</span>
              </div>
            )}
          </Link>
        ))}
        {tandas?.length === 0 && !open && <div className="card text-center text-stone-600">Aún no tienes tandas. Crea la primera con “Nueva tanda”.</div>}
      </div>
    </main>
  );
}
