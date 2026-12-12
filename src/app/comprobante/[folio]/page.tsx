"use client";
import { useSearchParams } from "next/navigation";
import { Suspense, use, useEffect, useState } from "react";
import { LogoMark } from "@/components/Logo";
import { api, money } from "@/lib/ui";

type R = {
  folio: string; kind: "cobro" | "cuota" | "entrega"; createdAt: string; amount: number; concept: string; payee: string; payer: string | null; paidAt: string;
  method: string | null; numRef: string | null; transactionId: string | null; trackingKey: string | null; codiQrId: string | null; payerBank: string | null; payerLast4: string | null;
  verifiedBy: string; mode: "real" | "demo"; terms: { hash: string; acceptedAt: string } | null; audit: { seq: number; hash: string } | null; reference: string | null; hash: string;
};
type Resp = { receipt: R; integrity: { hashOk: boolean; auditOk: boolean | null; chainValid: boolean }; shareUrl: string; verifyQr: string };

const METHOD: Record<string, string> = { qr: "CoDi con código QR", push: "CoDi, solicitud al celular", garantia: "Cubierta con la garantía del integrante", transferencia: "Transferencia", efectivo: "Efectivo", codi: "CoDi" };
const VERIFIED: Record<string, string> = { webhook: "Aviso de pago firmado por Pey (Standard Webhooks)", consulta: "Consulta directa a la API de Pey", demo: "Modo demo: pago simulado, sin dinero real", organizadora: "Registrado por la organizadora", garantia: "Garantía depositada previamente por CoDi" };
const dt = (iso: string) => new Date(iso).toLocaleString("es-MX", { dateStyle: "long", timeStyle: "short" });

function Row({ k, v, mono }: { k: string; v: string | null | undefined; mono?: boolean }) {
  if (!v) return null;
  return <div className="grid grid-cols-[9.5rem_1fr] gap-3 border-b border-stone-100 py-2 text-sm last:border-0"><dt className="text-stone-500">{k}</dt><dd className={`font-medium text-stone-900 ${mono ? "break-all font-mono text-xs" : ""}`}>{v}</dd></div>;
}

function Receipt({ folio }: { folio: string }) {
  const t = useSearchParams().get("t") ?? "";
  const [d, setD] = useState<Resp | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  useEffect(() => { void api<Resp>(`/api/comprobantes/${folio}${t ? `?t=${encodeURIComponent(t)}` : ""}`).then((r) => { if (r.ok) setD(r.data); else setError(r.data.error ?? "Comprobante no encontrado."); }); }, [folio, t]);
  async function share() {
    if (!d) return;
    const data = { title: `Comprobante ${d.receipt.folio}`, text: `${d.receipt.concept} · ${money(d.receipt.amount)} MXN`, url: d.shareUrl };
    try { if (navigator.share) { await navigator.share(data); return; } } catch { /* cancelado */ }
    try { await navigator.clipboard.writeText(d.shareUrl); setCopied(true); } catch { /* sin portapapeles */ }
  }
  if (error) return <p className="alert-err">{error}</p>;
  if (!d) return <p className="text-stone-500">Cargando comprobante…</p>;
  const r = d.receipt;
  const ok = d.integrity.hashOk && d.integrity.auditOk !== false && d.integrity.chainValid;
  const title = r.kind === "entrega" ? "Comprobante de entrega de bolsa" : r.kind === "cuota" ? "Comprobante de pago de tanda" : "Comprobante de cobro";
  return (
    <>
      <div className="mb-4 flex flex-wrap gap-2 print:hidden">
        <button onClick={() => window.print()} className="btn btn-sm">🖨️ Guardar PDF o imprimir</button>
        <button onClick={() => void share()} className="btn-outline btn-sm">{copied ? "Enlace copiado ✓" : "Compartir"}</button>
      </div>
      <p className="mb-4 text-xs text-stone-500 print:hidden">En el celular: “Guardar PDF o imprimir” → elige <strong>Guardar como PDF</strong> para tenerlo en tu teléfono, o una impresora.</p>
      <article className="relative overflow-hidden rounded-2xl border border-stone-300 bg-white p-6 shadow-sm print:rounded-none print:border-0 print:p-0 print:shadow-none">
        {r.mode === "demo" && <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center justify-center"><span className="-rotate-12 text-6xl font-black tracking-widest text-red-500/10">DEMO · SIN VALOR</span></div>}
        <header className="flex flex-col gap-3 border-b border-stone-200 pb-4 sm:flex-row sm:items-start sm:justify-between print:flex-row print:items-start print:justify-between">
          <div className="flex items-center gap-3"><LogoMark size={40} /><div><p className="text-lg font-bold text-jade-900">Aztlan en Tanda</p><p className="text-sm text-stone-600">{title}</p></div></div>
          <div className="text-xs text-stone-500 sm:text-right print:text-right"><p>Folio</p><p className="font-mono text-sm font-bold text-stone-900">{r.folio}</p><p className="mt-1">Emitido {dt(r.createdAt)}</p></div>
        </header>
        <section className="py-5 text-center">
          <span className="badge badge-ok">{r.kind === "entrega" ? "✓ Entregado" : "✓ Pagado"}{r.mode === "demo" ? " (demo)" : ""}</span>
          <p className="mt-2 text-4xl font-extrabold tracking-tight">{money(r.amount)} <span className="text-lg font-medium text-stone-500">MXN</span></p>
          <p className="text-stone-700">{r.concept}</p>
        </section>
        <h2 className="text-xs font-bold uppercase tracking-wider text-jade-700">Operación</h2>
        <dl className="mt-1">
          <Row k={r.kind === "entrega" ? "Recibe la bolsa" : "Recibe el pago"} v={r.payee} />
          <Row k={r.kind === "entrega" ? "Entrega" : "Paga"} v={r.payer ?? "Cliente (pagó desde la app de su banco)"} />
          <Row k="Fecha y hora" v={dt(r.paidAt)} />
          <Row k="Forma de pago" v={r.method ? METHOD[r.method] ?? r.method : null} />
          <Row k="Cuenta de origen" v={r.payerBank ? `${r.payerBank} ••${r.payerLast4}` : null} />
          <Row k="Referencia" v={r.reference} />
        </dl>
        {(r.trackingKey || r.transactionId || r.codiQrId || r.numRef) && (<>
          <h2 className="mt-4 text-xs font-bold uppercase tracking-wider text-jade-700">Datos de CoDi y Pey</h2>
          <dl className="mt-1">
            <Row k="Clave de rastreo" v={r.trackingKey} mono />
            <Row k="Transacción Pey" v={r.transactionId} mono />
            <Row k="QR CoDi (IDC)" v={r.codiQrId} mono />
            <Row k="Referencia numérica" v={r.numRef} mono />
            <Row k="Confirmado por" v={VERIFIED[r.verifiedBy] ?? r.verifiedBy} />
          </dl>
        </>)}
        {r.verifiedBy !== "webhook" && r.verifiedBy !== "consulta" && !(r.trackingKey || r.transactionId) && <dl className="mt-1"><Row k="Confirmado por" v={VERIFIED[r.verifiedBy] ?? r.verifiedBy} /></dl>}
        <h2 className="mt-4 text-xs font-bold uppercase tracking-wider text-jade-700">Evidencia</h2>
        <dl className="mt-1">
          <Row k="Acuerdo aceptado" v={r.terms ? `${dt(r.terms.acceptedAt)} · huella ${r.terms.hash.slice(0, 16)}…` : null} />
          <Row k="Bitácora" v={r.audit ? `Registro #${r.audit.seq} · ${r.audit.hash.slice(0, 16)}… ${d.integrity.auditOk ? "(coincide)" : "(no coincide)"}` : null} />
          <Row k="Integridad" v={ok ? "Íntegro: el comprobante y la bitácora no se han modificado" : "⚠️ Los datos no coinciden con su huella"} />
        </dl>
        <footer className="mt-5 grid gap-4 border-t border-stone-200 pt-4 sm:grid-cols-[1fr_auto]">
          <div className="text-xs text-stone-500">
            <p className="font-semibold text-stone-700">Huella del comprobante (SHA-256)</p>
            <p className="mt-1 break-all font-mono">{r.hash}</p>
            <p className="mt-3">Este comprobante lo genera Aztlan en Tanda con los datos que confirmó Pey y la evidencia registrada en la app. El comprobante oficial de la transferencia es el <strong>CEP de Banxico</strong> (www.banxico.org.mx/cep), que se consulta con la clave de rastreo, la fecha y el monto. No es un documento fiscal ni sustituye asesoría legal.</p>
          </div>
          <div className="text-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={d.verifyQr} alt="QR para verificar este comprobante" width={110} height={110} className="mx-auto" />
            <p className="mt-1 text-[10px] text-stone-500">Escanéalo para verificarlo</p>
          </div>
        </footer>
      </article>
    </>
  );
}

export default function ComprobantePage({ params }: { params: Promise<{ folio: string }> }) {
  const { folio } = use(params);
  return <main className="mx-auto max-w-2xl px-5 py-8 print:max-w-none print:p-0"><Suspense><Receipt folio={folio} /></Suspense></main>;
}
