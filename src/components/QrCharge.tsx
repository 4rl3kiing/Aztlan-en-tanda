"use client";
import { useEffect, useRef, useState } from "react";
import { api, money } from "@/lib/ui";

export type ChargeView = { attemptId: string; qr: string; qrImage: string | null; mode: "mock" | "real"; method: "qr" | "push"; expiresAt: string; verify?: { concept: string; numRef: string; amount: number; beneficiary: string | null } };
type Status = { status: string; operationPaid: boolean; receiptFolio?: string | null };

/** Muestra el cobro CoDi (QR o push), consulta su estado cada 3 s y cambia
 * solo a "¡Pagado!" cuando llega el webhook. En modo demo ofrece simular el
 * pago; en modo real, verificar directamente con Pey. */
export function QrCharge({ charge, amount, concept, onPaid, onClose, allowOtherAccount = false }: { charge: ChargeView; amount: number; concept: string; onPaid: () => void; onClose?: () => void; allowOtherAccount?: boolean }) {
  const [status, setStatus] = useState<Status>({ status: "pendiente", operationPaid: false });
  const [left, setLeft] = useState(() => Math.max(0, Math.round((new Date(charge.expiresAt).getTime() - Date.now()) / 1000)));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const paidRef = useRef(false);

  useEffect(() => {
    const finish = (s: Status) => {
      setStatus(s);
      if (s.operationPaid && !paidRef.current) { paidRef.current = true; setTimeout(onPaid, 1800); }
    };
    const poll = setInterval(() => { void api<Status>(`/api/attempts/${charge.attemptId}`).then((r) => { if (r.ok) finish(r.data); }); }, 3000);
    const tick = setInterval(() => setLeft(Math.max(0, Math.round((new Date(charge.expiresAt).getTime() - Date.now()) / 1000))), 1000);
    return () => { clearInterval(poll); clearInterval(tick); };
  }, [charge.attemptId, charge.expiresAt, onPaid]);

  async function act(kind: "simulate" | "verify", other = false) {
    setBusy(true); setNote("");
    const r = await api<Status & { message?: string }>(`/api/attempts/${charge.attemptId}/${kind}`, { method: "POST", body: other ? { cuenta: "otra" } : {} });
    setBusy(false);
    if (!r.ok) { setNote(r.data.error ?? "No se pudo completar."); return; }
    if (r.data.operationPaid) { setStatus(r.data); if (!paidRef.current) { paidRef.current = true; setTimeout(onPaid, 1800); } }
    else setNote(kind === "verify" ? "Pey aún no registra el pago. Si ya pagaste, espera unos segundos." : r.data.message ?? "");
  }

  if (status.operationPaid) {
    return (
      <div className="card flex flex-col items-center py-10 text-center">
        <div className="animate-pop flex h-20 w-20 items-center justify-center rounded-full bg-jade-600 text-4xl text-white">✓</div>
        <p className="mt-4 text-2xl font-bold text-jade-900">¡Pago recibido!</p>
        <p className="mt-1 text-stone-600">{money(amount)} · {concept}</p>
        <p className="mt-1 text-xs text-stone-500">Confirmado por Pey vía CoDi{status.receiptFolio ? ` · comprobante ${status.receiptFolio}` : ""}</p>
      </div>
    );
  }
  const expired = left === 0 || status.status === "expirado";
  const mm = String(Math.floor(left / 60)).padStart(2, "0"), ss = String(left % 60).padStart(2, "0");
  return (
    <div className="card text-center">
      <p className="eyebrow">{charge.method === "qr" ? "Escanea con tu app bancaria" : "Revisa tu app bancaria"}</p>
      <p className="mt-1 text-3xl font-bold">{money(amount)} <span className="text-base font-medium text-stone-500">MXN</span></p>
      <p className="text-sm text-stone-600">{concept}</p>
      {charge.method === "qr" && charge.qrImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={charge.qrImage} alt="Código QR CoDi para pagar" width={240} height={240} className={`mx-auto mt-4 rounded-xl border-8 border-white shadow ${expired ? "opacity-30" : ""}`} />
      ) : (
        <div className="mx-auto mt-4 flex h-40 w-40 items-center justify-center rounded-2xl bg-jade-50 text-5xl">📲</div>
      )}
      <p className="mt-3 text-sm text-stone-600">
        {expired ? "Este cobro venció. Genera uno nuevo." : charge.method === "qr" ? <>Vence en <span className="font-mono font-semibold">{mm}:{ss}</span> · esperando el pago…</> : <>Te llegó una solicitud de cobro CoDi. Vence en <span className="font-mono font-semibold">{mm}:{ss}</span></>}
      </p>
      {!expired && <div className="mx-auto mt-2 h-1.5 w-40 overflow-hidden rounded-full bg-stone-100"><div className="h-full w-1/3 animate-pulse rounded-full bg-cempa-400" /></div>}
      {charge.verify && !expired && (
        <div className="mx-auto mt-4 max-w-sm rounded-xl border border-jade-100 bg-jade-50 px-4 py-3 text-left text-sm">
          <p className="font-semibold text-jade-900">🔒 Antes de confirmar, tu banco debe mostrar:</p>
          <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 text-stone-700">
            {charge.verify.beneficiary && (<><dt className="text-stone-500">Para</dt><dd className="font-medium">{charge.verify.beneficiary}</dd></>)}
            <dt className="text-stone-500">Monto</dt><dd className="font-medium">{money(charge.verify.amount)} MXN</dd>
            <dt className="text-stone-500">Concepto</dt><dd className="font-medium">{charge.verify.concept}</dd>
            <dt className="text-stone-500">Referencia</dt><dd className="font-mono font-medium">{charge.verify.numRef}</dd>
          </dl>
          <p className="mt-2 text-xs text-stone-500">Si algo no coincide, no pagues. Paga solo QR que veas dentro de Aztlan en Tanda, nunca uno que te manden por foto.</p>
        </div>
      )}
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        {charge.mode === "mock" && !expired && <button disabled={busy} onClick={() => void act("simulate")} className="btn btn-sm">Simular pago (demo)</button>}
        {charge.mode === "real" && <button disabled={busy} onClick={() => void act("verify")} className="btn-outline btn-sm">Ya pagué: verificar con Pey</button>}
        {onClose && <button onClick={onClose} className="rounded-full px-4 py-2 text-sm text-stone-600 hover:bg-stone-100">Cerrar</button>}
      </div>
      {allowOtherAccount && charge.mode === "mock" && !expired && <button disabled={busy} onClick={() => void act("simulate", true)} className="mt-2 text-xs text-stone-500 underline">Demo: simular que paga desde la cuenta de un familiar</button>}
      {note && <p className="mt-3 text-sm text-stone-600">{note}</p>}
    </div>
  );
}
