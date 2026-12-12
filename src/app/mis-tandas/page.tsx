"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, cadenceLabel, fmtDate, money } from "@/lib/ui";

type Item = {
  tanda: { id: string; groupName: string; organizerName: string; installmentAmount: number; installments: number; cadence: string; status: string };
  participantId: string; turnOrder: number; status: string; paidInstallments: number; totalInstallments: number;
  myTurnDate: string; myTurnReceived: boolean; potAmount: number; overdueCount: number; refundOwed: number; termsPending: boolean;
  nextPayment: { installmentNumber: number; amount: number; dueDate: string; overdue: boolean; catchUp: boolean } | null;
};
type Waiting = { tanda: { id: string; groupName: string }; position: number };

export default function MisTandasPage() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [waiting, setWaiting] = useState<Waiting[]>([]);
  const [denied, setDenied] = useState(false);
  useEffect(() => {
    void api<{ tandas: Item[]; waitlist: Waiting[] }>("/api/me/tandas").then((r) => {
      if (!r.ok) { setDenied(true); return; }
      setItems(r.data.tandas); setWaiting(r.data.waitlist);
    });
  }, []);
  if (denied) return (
    <main className="mx-auto max-w-md px-5 py-12 text-center">
      <p className="text-stone-600">Entra con tu celular para ver tus tandas.</p>
      <Link href="/entrar" className="btn mt-4">Entrar</Link>
    </main>
  );
  if (!items) return <main className="mx-auto max-w-2xl px-5 py-12 text-stone-500">Cargando…</main>;
  return (
    <main className="mx-auto max-w-2xl px-5 py-10">
      <h1 className="text-3xl font-bold">Mis tandas</h1>
      {items.length === 0 && waiting.length === 0 && (
        <div className="card mt-6 text-center text-stone-600">Todavía no estás en ninguna tanda. Pídele a quien organiza tu enlace de invitación.</div>
      )}
      <div className="mt-6 space-y-4">
        {items.map((it) => {
          const pct = Math.round((it.paidInstallments / it.totalInstallments) * 100);
          const n = it.nextPayment;
          return (
            <Link key={it.participantId} href={`/tanda/${it.tanda.id}`} className="card block transition hover:border-jade-600">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-lg font-bold">{it.tanda.groupName}</p>
                  <p className="text-sm text-stone-500">{money(it.tanda.installmentAmount)} {cadenceLabel(it.tanda.cadence)} · organiza {it.tanda.organizerName}</p>
                </div>
                {it.termsPending ? <span className="badge badge-warn">Acepta el acuerdo</span> : it.status === "completado" ? <span className="badge badge-ok">Completaste</span> : it.status === "abandonado" ? <span className="badge badge-muted">Saliste</span> : it.overdueCount > 0 ? <span className="badge badge-bad">{it.overdueCount} atrasada(s)</span> : <span className="badge badge-ok">Al corriente</span>}
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-jade-50 p-3">
                <div><p className="text-xs text-stone-500">Te toca recibir</p><p className="font-bold text-jade-900">{money(it.potAmount)}</p><p className="text-xs text-stone-600">Turno #{it.turnOrder} · {it.myTurnReceived ? "ya recibido ✓" : fmtDate(it.myTurnDate)}</p></div>
                <div><p className="text-xs text-stone-500">Próxima cuota</p>{n ? (<><p className={`font-bold ${n.overdue ? "text-red-700" : ""}`}>{money(n.amount)}</p><p className="text-xs text-stone-600">{n.installmentNumber === 0 ? "garantía, antes de empezar" : n.catchUp ? "reposición, cuanto antes" : `${n.overdue ? "venció" : "vence"} ${fmtDate(n.dueDate)}`}</p></>) : <p className="font-bold">Nada pendiente</p>}</div>
              </div>
              <div className="mt-3 flex items-center gap-3">
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-stone-200"><div className="h-full bg-jade-600" style={{ width: `${pct}%` }} /></div>
                <span className="text-xs text-stone-600">{it.paidInstallments}/{it.totalInstallments} cuotas</span>
              </div>
              {it.refundOwed > 0 && <p className="mt-2 text-sm text-cempa-700">Te deben devolver {money(it.refundOwed)}.</p>}
            </Link>
          );
        })}
        {waiting.map((w) => (
          <div key={w.tanda.id} className="card flex items-center justify-between">
            <div><p className="font-bold">{w.tanda.groupName}</p><p className="text-sm text-stone-500">Estás en lista de espera</p></div>
            <span className="badge badge-warn">Lugar #{w.position}</span>
          </div>
        ))}
      </div>
    </main>
  );
}
