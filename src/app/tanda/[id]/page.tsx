"use client";

import Link from "next/link";
import { use, useCallback, useEffect, useRef, useState } from "react";
import { QrCharge, type ChargeView } from "@/components/QrCharge";
import { api, cadenceLabel, fmtDate, money, todayIso } from "@/lib/ui";

interface ParticipantRow {
  id: string; name: string; turnOrder: number; status: string;
  paidInstallments: number; totalInstallments: number; overdueCount: number;
  nextPayment: { installmentNumber: number; amount: number; dueDate: string; catchUp: boolean } | null;
  refundOwed?: number; refundPaidAt?: string | null;
  guarantee: "pendiente" | "depositada" | "usada" | null; termsAccepted: boolean; termsAcceptedAt?: string | null;
  reliability?: { tandas: number; onTime: number; late: number; overdueNow: number; guaranteesUsed: number; pct: number | null; level: string; linkedPhones?: number };
  account?: { bank: string; last4: string } | null;
}
interface AlertRow {
  id: string; kind: "cuenta_distinta" | "cuenta_compartida"; participantId: string; participantName: string;
  account: { bank: string; last4: string }; registered: { bank: string; last4: string } | null;
  linked: { name: string; tandas: number; pct: number | null; level: string; leftWithPot: boolean }[];
  createdAt: string; status: "pendiente" | "autorizada" | "rechazada"; note: string | null;
}
interface TurnRow {
  turn: number; recipientName: string | null; recipientId: string | null; paidCount: number; memberCount: number;
  complete: boolean; isCurrent: boolean; dueDate: string; collected: number;
  payout: { id: string; amount: number; method: string; reference: string; deliveredAt: string } | null;
}
interface Detail {
  role: "organizer" | "participant"; myParticipantId: string | null;
  myTerms: { text: string; hash: string; acceptedAt: string | null } | null;
  receipts: Record<string, string>;
  payments: { id: string; participantId: string; installmentNumber: number; amount: number; status: string; paidAt: string | null; coveredByGuarantee?: boolean }[];
  audit: { valid: boolean; head: string; entries: number };
  tanda: { id: string; groupName: string; organizerName: string; installments: number; installmentAmount: number; cadence: string; stock: number; startDate: string; status: string; guaranteeEnabled: boolean };
  participants: ParticipantRow[];
  waitlist: { id: string; position: number; name?: string }[];
  turns: TurnRow[];
  duplicateRefunds?: { id: string; amount: number; receivedAt: string; refundedAt: string | null }[];
  accountAlerts?: AlertRow[];
}
type ActiveCharge = { charge: ChargeView; amount: number; concept: string };

const STATUS: Record<string, [string, string]> = { abierta: ["Abierta", "badge-ok"], llena: ["Cupo lleno", "badge-warn"], cerrada: ["Terminada", "badge-muted"] };

export default function TandaPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [d, setD] = useState<Detail | null>(null);
  const [loadError, setLoadError] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [active, setActive] = useState<ActiveCharge | null>(null);
  const [busy, setBusy] = useState(false);
  const chargeRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (active) chargeRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }); }, [active]);

  const fetchDetail = useCallback(() => api<Detail>(`/api/tandas/${id}`).then((r) => {
    if (!r.ok) { setLoadError(r.status === 401 ? "auth" : r.data.error ?? "No se pudo cargar la tanda."); return; }
    setD(r.data);
  }), [id]);
  const load = fetchDetail;
  useEffect(() => { void fetchDetail(); }, [fetchDetail]);

  const say = (ok: boolean, text: string) => { setMsg({ ok, text }); window.scrollTo({ top: 0, behavior: "smooth" }); };

  async function charge(p: ParticipantRow, method: "qr" | "push") {
    setBusy(true); setMsg(null);
    const r = await api<{ charge: ChargeView; payment: { installmentNumber: number; amount: number } }>(`/api/tandas/${id}/pay`, { method: "POST", body: { participantId: p.id, method } });
    setBusy(false);
    if (!r.ok) { say(false, r.data.error ?? "No se pudo generar el cobro."); return; }
    setActive({ charge: r.data.charge, amount: r.data.payment.amount, concept: `${p.name} · cuota ${r.data.payment.installmentNumber} de ${d?.tanda.installments}` });
  }
  async function abandon(p: ParticipantRow) {
    setBusy(true);
    const r = await api<{ message?: string }>(`/api/tandas/${id}/abandon`, { method: "POST", body: { participantId: p.id } });
    setBusy(false);
    say(r.ok, r.ok ? r.data.message ?? "Listo." : r.data.error ?? "No se pudo dar de baja.");
    await load();
  }
  async function coverWithGuarantee(p: ParticipantRow) {
    const r = await api<{ covered: { installmentNumber: number; amount: number } }>(`/api/tandas/${id}/guarantee`, { method: "POST", body: { participantId: p.id } });
    say(r.ok, r.ok ? `Se cubrió la cuota ${r.data.covered.installmentNumber} de ${p.name} con su garantía.` : r.data.error ?? "No se pudo usar la garantía.");
    await load();
  }
  async function refund(body: Record<string, string>) {
    const r = await api("/api/refunds", { method: "POST", body });
    say(r.ok, r.ok ? "Reembolso registrado como devuelto." : r.data.error ?? "No se pudo registrar.");
    await load();
  }

  if (loadError) return (
    <main className="mx-auto max-w-md px-5 py-12 text-center">
      {loadError === "auth" ? (<><p className="text-stone-600">Entra para ver esta tanda.</p><div className="mt-4 flex justify-center gap-2"><Link href="/entrar" className="btn">Soy integrante</Link><Link href="/login" className="btn-outline">Organizo</Link></div></>) : <p className="alert-err">{loadError}</p>}
    </main>
  );
  if (!d) return <main className="mx-auto max-w-3xl px-5 py-12 text-stone-500">Cargando tanda…</main>;

  const admin = d.role === "organizer";
  const me = d.participants.find((p) => p.id === d.myParticipantId) ?? null;
  const activeMembers = d.participants.filter((p) => p.status !== "abandonado");
  const pot = d.tanda.installmentAmount * d.tanda.installments;
  const [statusText, statusClass] = STATUS[d.tanda.status] ?? [d.tanda.status, "badge-muted"];
  const current = d.turns.find((t) => t.isCurrent);

  return (
    <main className="mx-auto max-w-3xl px-5 py-8">
      {admin && <Link href="/tandas" className="text-sm font-medium text-jade-700 hover:underline">← Todas las tandas</Link>}
      {!admin && <Link href="/mis-tandas" className="text-sm font-medium text-jade-700 hover:underline">← Mis tandas</Link>}

      <section className="mt-3">
        <div className="flex flex-wrap items-center gap-2">
          <p className="eyebrow">Tanda familiar · organiza {d.tanda.organizerName}</p>
          <span className={`badge ${statusClass}`}>{statusText}</span>
        </div>
        <h1 className="mt-1 text-3xl font-bold sm:text-4xl">{d.tanda.groupName}</h1>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Cuota" value={money(d.tanda.installmentAmount)} sub={cadenceLabel(d.tanda.cadence)} />
          <Stat label="Bolsa por turno" value={money(pot)} sub="cuando están todos" />
          <Stat label="Integrantes" value={`${activeMembers.length}/${d.tanda.stock}`} sub={d.waitlist.length ? `${d.waitlist.length} en espera` : "lugares"} />
          <Stat label="Inicio" value={fmtDate(d.tanda.startDate, { day: "numeric", month: "short" })} sub={current ? `turno actual #${current.turn}` : "rotación completa"} />
        </div>
        <div className="mt-3 flex flex-wrap gap-2 text-xs">
          {d.tanda.guaranteeEnabled ? <span className="badge badge-ok">🛡️ Garantía de una cuota</span> : <span className="badge badge-muted">Sin garantía</span>}
          <span className="badge badge-ok">🤝 Acuerdo firmado por cada integrante</span>
          <span className={`badge ${d.audit.valid ? "badge-ok" : "badge-bad"}`}>{d.audit.valid ? "🔗 Bitácora íntegra" : "⚠️ Bitácora alterada"}</span>
        </div>
      </section>

      {msg && <p role="status" className={`mt-5 ${msg.ok ? "alert-ok" : "alert-err"}`}>{msg.text}</p>}
      {active && <div ref={chargeRef} className="mt-5 scroll-mt-4"><QrCharge allowOtherAccount charge={active.charge} amount={active.amount} concept={active.concept} onPaid={() => { setActive(null); say(true, "Pago confirmado. La rotación ya está actualizada."); void load(); }} onClose={() => setActive(null)} /></div>}

      {admin && (d.accountAlerts ?? []).some((a) => a.status === "pendiente") && <AlertsPanel tandaId={id} alerts={d.accountAlerts!.filter((a) => a.status === "pendiente")} onDone={(t) => { say(true, t); void load(); }} onError={(t) => say(false, t)} />}

      {me && !active && <MyPlace d={d} me={me} pot={pot} busy={busy} onPay={(m) => void charge(me, m)} onAbandon={() => void abandon(me)} onAccepted={() => { say(true, "Acuerdo aceptado. Ya puedes pagar tus cuotas."); void load(); }} onError={(t) => say(false, t)} />}

      <section className="mt-8">
        <h2 className="text-xl font-bold">Rotación</h2>
        <p className="text-sm text-stone-600">Cada turno, todos pagan su cuota y una persona recibe la bolsa.</p>
        <ol className="relative mt-4 space-y-3 border-l-2 border-stone-200 pl-6">
          {d.turns.map((t) => <TurnItem key={t.turn} t={t} receiptFolio={t.payout ? d.receipts[t.payout.id] : undefined} admin={admin} tandaId={id} onDone={(text) => { say(true, text); void load(); }} onError={(text) => say(false, text)} />)}
        </ol>
      </section>

      <section className="mt-8">
        <h2 className="text-xl font-bold">Integrantes</h2>
        <ul className="mt-3 space-y-2">
          {d.participants.map((p) => <MemberItem key={p.id} p={p} receipts={admin ? d.payments.filter((x) => x.participantId === p.id && d.receipts[x.id]).map((x) => ({ n: x.installmentNumber, folio: d.receipts[x.id] })) : []} alert={(d.accountAlerts ?? []).some((a) => a.participantId === p.id && a.status === "pendiente")} admin={admin} isMe={p.id === d.myParticipantId} busy={busy} onCharge={(m) => void charge(p, m)} onAbandon={() => void abandon(p)} onRefund={() => void refund({ participantId: p.id })} onGuarantee={() => void coverWithGuarantee(p)} />)}
          {d.participants.length === 0 && <li className="card text-stone-500">Aún no hay integrantes. {admin ? "Invita a la primera persona abajo." : ""}</li>}
        </ul>
        {d.waitlist.length > 0 && (
          <div className="mt-3 rounded-xl bg-stone-100 px-4 py-3 text-sm text-stone-700">
            <span className="font-semibold">Lista de espera:</span> {admin ? d.waitlist.map((w) => `#${w.position} ${w.name}`).join(" · ") : `${d.waitlist.length} persona(s)`}. Si alguien sale, el primero entra en su lugar y repone los turnos ya cerrados.
          </div>
        )}
      </section>

      <AuditLog tandaId={id} summary={d.audit} />

      {admin && d.tanda.status !== "cerrada" && <AdminInvite tandaId={id} onAdded={(text) => { say(true, text); void load(); }} />}

      {admin && (d.duplicateRefunds ?? []).some((x) => !x.refundedAt) && (
        <section className="card mt-6 border-cempa-400">
          <h2 className="font-bold">Pagos dobles por devolver</h2>
          <ul className="mt-2 space-y-2 text-sm">
            {d.duplicateRefunds!.filter((x) => !x.refundedAt).map((x) => (
              <li key={x.id} className="flex items-center justify-between gap-2"><span>{money(x.amount)} recibido el {fmtDate(x.receivedAt)}</span><button className="btn-outline btn-sm" onClick={() => void refund({ duplicateId: x.id })}>Marcar devuelto</button></li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return <div className="rounded-xl border border-stone-200 bg-white px-3 py-2"><p className="text-xs text-stone-500">{label}</p><p className="text-lg font-bold">{value}</p><p className="text-xs text-stone-500">{sub}</p></div>;
}

function MyPlace({ d, me, pot, busy, onPay, onAbandon, onAccepted, onError }: { d: Detail; me: ParticipantRow; pot: number; busy: boolean; onPay: (m: "qr" | "push") => void; onAbandon: () => void; onAccepted: () => void; onError: (t: string) => void }) {
  const [confirm, setConfirm] = useState(false);
  const [showTerms, setShowTerms] = useState(false);
  const [agree, setAgree] = useState(false);
  const terms = d.myTerms;
  async function accept() {
    const r = await api(`/api/tandas/${d.tanda.id}/accept`, { method: "POST", body: { hash: terms?.hash } });
    if (r.ok) onAccepted(); else onError(r.data.error ?? "No se pudo registrar.");
  }
  if (terms && !terms.acceptedAt && me.status === "activo") {
    return (
      <section className="card mt-6 border-cempa-400">
        <p className="eyebrow">Antes de empezar</p>
        <h2 className="mt-1 text-xl font-bold">Acuerdo de la tanda</h2>
        <p className="text-sm text-stone-600">Léelo y acéptalo con tu sesión verificada por SMS. Queda guardado con la fecha y una huella digital que nadie puede cambiar.</p>
        <pre className="mt-3 whitespace-pre-wrap rounded-xl bg-stone-50 p-4 font-sans text-sm leading-relaxed text-stone-800">{terms.text}</pre>
        <label className="mt-3 flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1 h-4 w-4 accent-jade-700" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> Leí el acuerdo y me comprometo a cumplirlo.</label>
        <button disabled={!agree} onClick={() => void accept()} className="btn mt-3">Acepto el acuerdo</button>
      </section>
    );
  }
  const myTurn = d.turns.find((t) => t.turn === me.turnOrder);
  const n = me.nextPayment;
  const overdue = n && !n.catchUp && n.installmentNumber >= 1 && n.dueDate < todayIso();
  const pct = Math.round((me.paidInstallments / me.totalInstallments) * 100);
  return (
    <section className="card mt-6 border-jade-600">
      <p className="eyebrow">Tu lugar</p>
      <div className="mt-2 grid gap-4 sm:grid-cols-2">
        <div className="rounded-xl bg-jade-50 p-4">
          <p className="text-sm text-stone-600">Recibes en el turno #{me.turnOrder}</p>
          <p className="text-3xl font-bold text-jade-900">{money(pot)}</p>
          <p className="text-sm text-stone-600">{myTurn?.payout ? `Entregado el ${fmtDate(myTurn.payout.deliveredAt)} ✓` : fmtDate(myTurn?.dueDate ?? d.tanda.startDate, { weekday: "long", day: "numeric", month: "long" })}</p>
        </div>
        <div className="rounded-xl bg-stone-50 p-4">
          {me.status === "completado" ? (<><p className="text-sm text-stone-600">Cuotas</p><p className="text-2xl font-bold text-jade-900">¡Completaste todo! 🎉</p></>) : n ? (<>
            <p className="text-sm text-stone-600">{n.installmentNumber === 0 ? "Garantía: se te devuelve al terminar" : n.catchUp ? "Cuota de reposición (turno ya cerrado)" : `Cuota ${n.installmentNumber} de ${me.totalInstallments}`}</p>
            <p className={`text-3xl font-bold ${overdue ? "text-red-700" : ""}`}>{money(n.amount)}</p>
            <p className={`text-sm ${overdue ? "font-semibold text-red-700" : "text-stone-600"}`}>{n.installmentNumber === 0 ? "Requisito para recibir tu bolsa" : n.catchUp ? "Págala cuanto antes" : `${overdue ? "Venció el" : "Vence el"} ${fmtDate(n.dueDate, { weekday: "long", day: "numeric", month: "long" })}`}</p>
          </>) : <p className="font-semibold">Sin cuotas pendientes</p>}
        </div>
      </div>
      <div className="mt-4 flex items-center gap-3"><div className="h-2.5 flex-1 overflow-hidden rounded-full bg-stone-200"><div className="h-full bg-jade-600 transition-all" style={{ width: `${pct}%` }} /></div><span className="text-sm text-stone-600">{me.paidInstallments}/{me.totalInstallments} pagadas</span></div>
      {me.status === "activo" && n && (
        <div className="mt-4 flex flex-wrap gap-2">
          <button disabled={busy} onClick={() => onPay("push")} className="btn">Pagar desde mi banco (CoDi)</button>
          <button disabled={busy} onClick={() => onPay("qr")} className="btn-outline">Mostrar QR</button>
        </div>
      )}
      <MyReceipts d={d} participantId={me.id} />
      {terms?.acceptedAt && (
        <div className="mt-3 text-xs text-stone-500">
          🤝 Aceptaste el acuerdo el {fmtDate(terms.acceptedAt, { day: "numeric", month: "long" })} · huella <span className="font-mono">{terms.hash.slice(0, 12)}</span> · <button className="underline" onClick={() => setShowTerms(!showTerms)}>{showTerms ? "ocultar" : "ver acuerdo"}</button>
          {showTerms && <pre className="mt-2 whitespace-pre-wrap rounded-xl bg-stone-50 p-3 font-sans text-sm text-stone-700">{terms.text}</pre>}
        </div>
      )}
      {me.status === "activo" && !myTurn?.complete && (
        <div className="mt-4 border-t border-stone-100 pt-3 text-sm">
          {!confirm ? <button className="text-stone-500 underline" onClick={() => setConfirm(true)}>Salir de la tanda</button> : (
            <span className="flex flex-wrap items-center gap-2"><span className="text-stone-700">Te devolverán lo que ya pagaste y tu lugar pasa a la lista de espera.</span><button className="btn-danger" onClick={onAbandon}>Sí, salir</button><button className="text-stone-500" onClick={() => setConfirm(false)}>Cancelar</button></span>
          )}
        </div>
      )}
    </section>
  );
}

function TurnItem({ t, receiptFolio, admin, tandaId, onDone, onError }: { t: TurnRow; receiptFolio?: string; admin: boolean; tandaId: string; onDone: (m: string) => void; onError: (m: string) => void }) {
  const [open, setOpen] = useState(false);
  const [method, setMethod] = useState("transferencia");
  const [reference, setReference] = useState("");
  const late = !t.complete && t.dueDate < todayIso();
  const dot = t.payout ? "bg-jade-600 text-white" : t.complete ? "bg-cempa-400 text-white" : t.isCurrent ? "bg-white border-2 border-cempa-400 text-cempa-700" : "bg-stone-200 text-stone-600";
  const pct = t.memberCount ? Math.round((t.paidCount / t.memberCount) * 100) : 0;
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const r = await api(`/api/tandas/${tandaId}/payouts`, { method: "POST", body: { turn: t.turn, method, reference } });
    if (!r.ok) { onError(r.data.error ?? "No se pudo registrar."); return; }
    setOpen(false); onDone(`Entrega del turno #${t.turn} registrada.`);
  }
  return (
    <li className={`card relative ${t.isCurrent ? "border-cempa-400" : ""}`}>
      <span className={`absolute -left-[42px] top-4 flex h-8 w-8 items-center justify-center rounded-full text-sm font-bold ${dot}`}>{t.payout ? "✓" : t.turn}</span>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-semibold">Turno #{t.turn} · <span className="text-jade-900">{t.recipientName ?? "lugar libre"}</span></p>
          <p className="text-sm text-stone-500">Cuotas hasta el {fmtDate(t.dueDate)}</p>
        </div>
        {t.payout ? <span className="badge badge-ok">Entregado {money(t.payout.amount)}</span>
          : t.complete ? <span className="badge badge-warn">Listo para entregar</span>
          : late ? <span className="badge badge-bad">Atrasado</span>
          : t.isCurrent ? <span className="badge badge-warn">En curso</span>
          : <span className="badge badge-muted">Próximo</span>}
      </div>
      {!t.payout && (
        <div className="mt-3 flex items-center gap-3"><div className="h-2 flex-1 overflow-hidden rounded-full bg-stone-200"><div className={`h-full ${t.complete ? "bg-cempa-400" : "bg-jade-600"}`} style={{ width: `${pct}%` }} /></div><span className="text-xs text-stone-600">{t.paidCount}/{t.memberCount} pagaron · {money(t.collected)}</span></div>
      )}
      {t.payout && <p className="mt-2 text-xs text-stone-500">Por {t.payout.method}{t.payout.reference ? ` · ref. ${t.payout.reference}` : ""} · {fmtDate(t.payout.deliveredAt)}{receiptFolio && <> · <Link href={`/comprobante/${receiptFolio}`} className="font-semibold text-jade-700 underline">🧾 Comprobante de entrega</Link></>}</p>}
      {admin && t.complete && !t.payout && t.recipientId && (!open ? (
        <button className="btn btn-sm mt-3" onClick={() => setOpen(true)}>Registrar entrega de {money(t.collected)}</button>
      ) : (
        <form onSubmit={save} className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
          <select className="input mt-0" value={method} onChange={(e) => setMethod(e.target.value)}><option value="transferencia">Transferencia</option><option value="codi">CoDi</option><option value="efectivo">Efectivo</option></select>
          <input className="input mt-0" placeholder="Referencia o folio (opcional)" maxLength={80} value={reference} onChange={(e) => setReference(e.target.value)} />
          <button className="btn btn-sm">Guardar</button>
        </form>
      ))}
    </li>
  );
}

const LEVEL: Record<string, [string, string]> = { puntual: ["Puntual", "badge-ok"], regular: ["Regular", "badge-warn"], riesgo: ["Riesgo", "badge-bad"], nuevo: ["Sin historial", "badge-muted"] };
function MemberItem({ p, receipts, alert, admin, isMe, busy, onCharge, onAbandon, onRefund, onGuarantee }: { p: ParticipantRow; receipts: { n: number; folio: string }[]; alert: boolean; admin: boolean; isMe: boolean; busy: boolean; onCharge: (m: "qr" | "push") => void; onAbandon: () => void; onRefund: () => void; onGuarantee: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const pct = Math.round((p.paidInstallments / p.totalInstallments) * 100);
  const gone = p.status === "abandonado";
  return (
    <li className={`card ${gone ? "opacity-60" : ""}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-jade-50 font-bold text-jade-800">{p.turnOrder}</span>
          <div>
            <p className="font-semibold">{p.name}{isMe && <span className="ml-1 text-sm font-normal text-stone-500">(tú)</span>}</p>
            <p className="text-xs text-stone-500">{gone ? "Salió de la tanda" : p.status === "completado" ? "Completó sus cuotas" : p.nextPayment ? (p.nextPayment.installmentNumber === 0 ? "Siguiente: garantía" : `Siguiente cuota: ${p.nextPayment.catchUp ? "reposición" : fmtDate(p.nextPayment.dueDate)}`) : ""}</p>
          </div>
        </div>
        {gone ? <span className="badge badge-muted">Salió</span> : p.status === "completado" ? <span className="badge badge-ok">Completo</span> : p.overdueCount > 0 ? <span className="badge badge-bad">{p.overdueCount} atrasada(s)</span> : <span className="badge badge-ok">Al corriente</span>}
      </div>
      {!gone && <div className="mt-3 flex items-center gap-3"><div className="h-2 flex-1 overflow-hidden rounded-full bg-stone-200"><div className="h-full bg-jade-600" style={{ width: `${pct}%` }} /></div><span className="text-xs text-stone-600">{p.paidInstallments}/{p.totalInstallments}</span></div>}
      {admin && receipts.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-1 text-xs"><span className="text-stone-500">🧾 Comprobantes:</span>{receipts.sort((a, b) => a.n - b.n).map((r) => <Link key={r.folio} href={`/comprobante/${r.folio}`} className="rounded-md border border-stone-200 px-1.5 py-0.5 font-semibold text-jade-800 hover:bg-jade-50">{r.n === 0 ? "G" : `C${r.n}`}</Link>)}</div>
      )}
      {admin && !gone && (
        <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
          {p.reliability && (() => { const [t, c] = LEVEL[p.reliability.level] ?? ["", "badge-muted"]; const r = p.reliability; return <span className={`badge ${c}`} title={`${r.onTime} a tiempo, ${r.late} tarde, ${r.overdueNow} atrasadas, en ${r.tandas} tanda(s)`}>{t}{r.pct !== null ? ` ${r.pct}%` : ""} · {r.onTime + r.late} pagos</span>; })()}
          {p.guarantee === "depositada" && <span className="badge badge-ok">🛡️ Garantía depositada</span>}
          {p.guarantee === "pendiente" && <span className="badge badge-warn">Garantía pendiente</span>}
          {p.guarantee === "usada" && <span className="badge badge-bad">Garantía usada</span>}
          {p.termsAccepted ? <span className="badge badge-ok">🤝 Acuerdo aceptado</span> : <span className="badge badge-warn">Acuerdo pendiente</span>}
          {p.account && <span className="badge badge-muted">💳 {p.account.bank} ••{p.account.last4}</span>}
          {alert && <span className="badge badge-bad">⚠️ Alerta de cuenta</span>}
          {(p.reliability?.linkedPhones ?? 0) > 0 && <span className="badge badge-warn">Comparte cuenta con otro celular</span>}
        </div>
      )}
      {admin && p.refundOwed ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-cempa-100 px-3 py-2 text-sm text-cempa-700">
          <span>{p.refundPaidAt ? `Reembolso de ${money(p.refundOwed)} devuelto ✓` : `Hay que devolverle ${money(p.refundOwed)}`}</span>
          {!p.refundPaidAt && <button className="btn-outline btn-sm" onClick={onRefund}>Marcar devuelto</button>}
        </div>
      ) : null}
      {admin && p.status === "activo" && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button disabled={busy} className="btn btn-sm" onClick={() => onCharge("push")}>Cobrar a su celular</button>
          <button disabled={busy} className="btn-outline btn-sm" onClick={() => onCharge("qr")}>Cobrar con QR</button>
          {p.overdueCount > 0 && p.guarantee === "depositada" && <button disabled={busy} className="btn-outline btn-sm border-cempa-500 text-cempa-700" onClick={onGuarantee}>Cubrir atraso con garantía</button>}
          {!confirm ? <button className="ml-auto text-sm text-stone-500 underline" onClick={() => setConfirm(true)}>Dar de baja</button> : (
            <span className="ml-auto flex items-center gap-2 text-sm"><button className="btn-danger" onClick={onAbandon}>Confirmar baja</button><button className="text-stone-500" onClick={() => setConfirm(false)}>No</button></span>
          )}
        </div>
      )}
    </li>
  );
}

function AdminInvite({ tandaId, onAdded }: { tandaId: string; onAdded: (m: string) => void }) {
  const [phone, setPhone] = useState("");
  const [invite, setInvite] = useState<{ link: string; code: string } | null>(null);
  const [name, setName] = useState("");
  const [directPhone, setDirectPhone] = useState("");
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState(false);
  const [rep, setRep] = useState<{ phone: string; r: NonNullable<ParticipantRow["reliability"]> } | null>(null);
  async function lookup(ph: string) {
    if (ph.length !== 10) { setRep(null); return; }
    const r = await api<{ reliability: NonNullable<ParticipantRow["reliability"]> }>(`/api/reputation?phone=${ph}&tandaId=${tandaId}`);
    if (r.ok) setRep({ phone: ph, r: r.data.reliability });
  }
  async function create(e: React.FormEvent) {
    e.preventDefault(); setErr(""); setCopied(false);
    const r = await api<{ invitationCode: string }>(`/api/tandas/${tandaId}/invite`, { method: "POST", body: { phone } });
    if (!r.ok) { setErr(r.data.error ?? "No se pudo crear la invitación."); return; }
    setInvite({ code: r.data.invitationCode, link: `${window.location.origin}/unirse/${tandaId}?codigo=${encodeURIComponent(r.data.invitationCode)}` });
  }
  async function addDirect(e: React.FormEvent) {
    e.preventDefault(); setErr("");
    const r = await api<{ status?: string; waitlist?: { position: number } }>(`/api/tandas/${tandaId}/join`, { method: "POST", body: { name, phone: directPhone } });
    if (!r.ok) { setErr(r.data.error ?? "No se pudo agregar."); return; }
    onAdded(r.data.status === "waitlisted" ? `${name} quedó en lista de espera (#${r.data.waitlist?.position}).` : `${name} ya está en la tanda.`);
    setName(""); setDirectPhone("");
  }
  const wa = invite ? `https://wa.me/52${phone}?text=${encodeURIComponent(`¡Te invito a mi tanda! Entra aquí con tu celular y paga tus cuotas con CoDi: ${invite.link}`)}` : "";
  return (
    <section className="card mt-8">
      <h2 className="text-xl font-bold">Sumar integrantes</h2>
      <div className="mt-4 grid gap-6 sm:grid-cols-2">
        <form onSubmit={create} className="space-y-3">
          <p className="text-sm font-semibold">Enviar invitación</p>
          <label className="label">Celular de la persona
            <input className="input" inputMode="numeric" placeholder="5512345678" value={phone} onChange={(e) => { const v = e.target.value.replace(/\D/g, "").slice(0, 10); setPhone(v); setInvite(null); void lookup(v); }} required />
          </label>
          {rep && rep.phone === phone && (
            <p className={`rounded-xl px-3 py-2 text-xs ${rep.r.level === "riesgo" ? "bg-red-50 text-red-800" : rep.r.level === "nuevo" ? "bg-stone-100 text-stone-600" : "bg-jade-50 text-jade-900"}`}>
              {rep.r.level === "nuevo" ? "Sin historial en tandas anteriores." : `Historial: ${rep.r.pct}% de cuotas a tiempo (${rep.r.onTime} de ${rep.r.onTime + rep.r.late + rep.r.overdueNow}) en ${rep.r.tandas} tanda(s)${rep.r.overdueNow ? `, ${rep.r.overdueNow} atrasada(s) hoy` : ""}${rep.r.guaranteesUsed ? `, ${rep.r.guaranteesUsed} garantía(s) usada(s)` : ""}.`}
              {(rep.r.linkedPhones ?? 0) > 0 && " Incluye otro celular que pagó desde la misma cuenta bancaria."}
              {rep.r.level === "riesgo" && " Considera darle uno de los últimos turnos."}
            </p>
          )}
          <button disabled={phone.length !== 10} className="btn btn-sm w-full">Crear enlace de invitación</button>
          {invite && (
            <div className="rounded-xl bg-jade-50 p-3 text-sm">
              <p className="break-all font-mono text-xs text-stone-700">{invite.link}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <a href={wa} target="_blank" rel="noopener noreferrer" className="btn btn-sm">Enviar por WhatsApp</a>
                <button type="button" className="btn-outline btn-sm" onClick={() => { void navigator.clipboard.writeText(invite.link).then(() => setCopied(true)); }}>{copied ? "Copiado ✓" : "Copiar"}</button>
              </div>
              <p className="mt-2 text-xs text-stone-500">Un solo uso, vence en 7 días y solo funciona con ese celular.</p>
            </div>
          )}
        </form>
        <form onSubmit={addDirect} className="space-y-3">
          <p className="text-sm font-semibold">O agrégala tú directamente</p>
          <label className="label">Nombre<input className="input" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={80} /></label>
          <label className="label">Celular<input className="input" inputMode="numeric" value={directPhone} onChange={(e) => setDirectPhone(e.target.value.replace(/\D/g, "").slice(0, 10))} required /></label>
          <button disabled={directPhone.length !== 10 || name.length < 2} className="btn-outline btn-sm w-full">Agregar a la tanda</button>
        </form>
      </div>
      {err && <p role="alert" className="alert-err mt-4 text-sm">{err}</p>}
    </section>
  );
}

type AuditRow = { seq: number; at: string; type: string; summary: string; hash: string };
const AUDIT_ICON: Record<string, string> = { tanda_creada: "🌱", alta: "👋", acuerdo_aceptado: "🤝", garantia_depositada: "🛡️", pago: "💸", pago_doble: "⚠️", entrega: "🎁", baja: "🚪", promocion: "⬆️", reembolso: "↩️", garantia_usada: "🛡️", completado: "🏁", pago_tras_baja: "↩️" };
function AuditLog({ tandaId, summary }: { tandaId: string; summary: Detail["audit"] }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<AuditRow[] | null>(null);
  async function toggle() {
    if (!open && !rows) { const r = await api<{ entries: AuditRow[] }>(`/api/tandas/${tandaId}/audit`); setRows(r.ok ? r.data.entries : []); }
    setOpen(!open);
  }
  return (
    <section className="card mt-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-bold">Bitácora verificable</h2>
          <p className="text-sm text-stone-600">Cada alta, pago, entrega y baja queda encadenada con la anterior. Si alguien la altera, se nota.</p>
        </div>
        <span className={`badge ${summary.valid ? "badge-ok" : "badge-bad"}`}>{summary.valid ? `✓ Íntegra · ${summary.entries} registros` : "⚠️ La cadena no coincide"}</span>
      </div>
      <p className="mt-2 text-xs text-stone-500">Huella actual: <span className="font-mono">{summary.head}…</span></p>
      <button className="btn-outline btn-sm mt-3" onClick={() => void toggle()}>{open ? "Ocultar registros" : "Ver registros"}</button>
      {open && rows && (
        <ol className="mt-3 max-h-96 space-y-2 overflow-y-auto pr-1 text-sm">
          {rows.map((r) => (
            <li key={r.seq} className="flex gap-3 rounded-xl bg-stone-50 px-3 py-2">
              <span aria-hidden="true">{AUDIT_ICON[r.type] ?? "•"}</span>
              <div className="min-w-0 flex-1">
                <p className="text-stone-800">{r.summary}</p>
                <p className="text-xs text-stone-500">#{r.seq} · {new Date(r.at).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" })} · <span className="font-mono">{r.hash.slice(0, 10)}</span></p>
              </div>
            </li>
          ))}
          {rows.length === 0 && <li className="text-stone-500">Sin registros todavía.</li>}
        </ol>
      )}
    </section>
  );
}

function AlertsPanel({ tandaId, alerts, onDone, onError }: { tandaId: string; alerts: AlertRow[]; onDone: (t: string) => void; onError: (t: string) => void }) {
  const [notes, setNotes] = useState<Record<string, string>>({});
  async function decide(a: AlertRow, decision: "autorizar" | "rechazar") {
    const r = await api(`/api/tandas/${tandaId}/alerts`, { method: "POST", body: { alertId: a.id, decision, note: notes[a.id] ?? "" } });
    if (r.ok) onDone(decision === "autorizar" ? `Cuenta de ${a.participantName} autorizada.` : `Cuenta de ${a.participantName} rechazada; no se le entregará la bolsa con esa cuenta.`);
    else onError(r.data.error ?? "No se pudo registrar.");
  }
  return (
    <section className="mt-6 rounded-2xl border-2 border-red-300 bg-red-50 p-5">
      <p className="text-xs font-bold uppercase tracking-wider text-red-700">Antifraude · revisa antes de entregar</p>
      <h2 className="mt-1 text-xl font-bold text-red-900">{alerts.length === 1 ? "1 alerta de cuenta" : `${alerts.length} alertas de cuenta`}</h2>
      <ul className="mt-3 space-y-3">
        {alerts.map((a) => (
          <li key={a.id} className="rounded-xl bg-white p-4 text-sm shadow-sm">
            {a.kind === "cuenta_compartida" ? (
              <>
                <p className="font-semibold text-stone-900">La cuenta de {a.participantName} ya se usó con otro celular</p>
                <p className="mt-1 text-stone-700">Pagó desde <strong>{a.account.bank} ••{a.account.last4}</strong>, la misma cuenta que antes usó:</p>
                <ul className="mt-2 space-y-1">
                  {a.linked.map((l, i) => (
                    <li key={i} className="rounded-lg bg-stone-50 px-3 py-2">
                      <strong>{l.name}</strong> · {l.tandas} tanda(s) · {l.pct === null ? "sin pagos" : `${l.pct}% de cuotas a tiempo`}
                      {l.leftWithPot && <span className="badge badge-bad ml-2">Recibió la bolsa y dejó de pagar</span>}
                      {!l.leftWithPot && l.level === "riesgo" && <span className="badge badge-bad ml-2">Riesgo</span>}
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-stone-500">Cambiar de chip o de correo no cambia la cuenta del banco. Si es la misma persona con otro número, su historial la acompaña.</p>
              </>
            ) : (
              <>
                <p className="font-semibold text-stone-900">{a.participantName} pagó desde una cuenta que no es la suya</p>
                <p className="mt-1 text-stone-700">Pagó desde <strong>{a.account.bank} ••{a.account.last4}</strong>{a.registered ? <>; su cuenta registrada es <strong>{a.registered.bank} ••{a.registered.last4}</strong></> : null}.</p>
                <p className="mt-1 text-xs text-stone-500">Puede ser la cuenta de un familiar. Autorízala solo si sabes de quién es.</p>
              </>
            )}
            <input className="input mt-3 text-sm" placeholder="Nota (opcional): p. ej. es la cuenta de su mamá" maxLength={140} value={notes[a.id] ?? ""} onChange={(e) => setNotes({ ...notes, [a.id]: e.target.value })} />
            <div className="mt-3 flex flex-wrap gap-2">
              <button onClick={() => void decide(a, "autorizar")} className="btn btn-sm">Autorizar</button>
              <button onClick={() => void decide(a, "rechazar")} className="btn-danger">Rechazar</button>
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-red-800">Mientras una alerta esté pendiente, a esa persona no se le puede entregar la bolsa.</p>
    </section>
  );
}

function MyReceipts({ d, participantId }: { d: Detail; participantId: string }) {
  const [open, setOpen] = useState(false);
  const mine = d.payments.filter((x) => x.participantId === participantId && d.receipts[x.id]).sort((a, b) => a.installmentNumber - b.installmentNumber);
  if (!mine.length) return null;
  return (
    <div className="mt-3 text-sm">
      <button className="font-semibold text-jade-700 underline" onClick={() => setOpen(!open)}>🧾 Mis comprobantes ({mine.length})</button>
      {open && (
        <ul className="mt-2 space-y-1">
          {mine.map((x) => (
            <li key={x.id}><Link href={`/comprobante/${d.receipts[x.id]}`} className="flex items-center justify-between rounded-lg bg-stone-50 px-3 py-2 hover:bg-jade-50">
              <span>{x.installmentNumber === 0 ? "Garantía" : `Cuota ${x.installmentNumber}`}{x.coveredByGuarantee ? " (cubierta con garantía)" : ""}</span>
              <span className="text-stone-600">{money(x.amount)} · {x.paidAt ? fmtDate(x.paidAt) : ""} →</span>
            </Link></li>
          ))}
        </ul>
      )}
    </div>
  );
}
