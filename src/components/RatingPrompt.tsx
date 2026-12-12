"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/ui";

/** Después del pago: QR para que el cliente califique el puesto con la cámara
 * de su celular. Solo existe para ventas pagadas; una calificación por venta. */
export function RatingPrompt({ saleId, onNext }: { saleId: string; onNext?: () => void }) {
  const [link, setLink] = useState<{ url: string; qrImage: string; rated: boolean; receiptFolio: string | null } | null>(null);
  useEffect(() => { void api<{ url: string; qrImage: string; rated: boolean; receiptFolio: string | null }>(`/api/cobros/${saleId}/rating-link`).then((r) => { if (r.ok) setLink(r.data); }); }, [saleId]);
  return (
    <div className="card text-center">
      <p className="text-2xl">⭐</p>
      <p className="mt-1 text-lg font-bold">Pídele a tu cliente que te califique</p>
      <p className="text-sm text-stone-600">Que escanee este código con la cámara de su celular. Solo quien pagó puede calificar.</p>
      {link ? (
        link.rated ? <p className="badge badge-ok mt-4">✓ Esta compra ya se calificó</p> : (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={link.qrImage} alt="Código QR para calificar el puesto" width={200} height={200} className="mx-auto mt-4 rounded-xl border-8 border-white shadow" />
        )
      ) : <div className="mx-auto mt-4 h-[200px] w-[200px] animate-pulse rounded-xl bg-stone-100" />}
      {link && !link.rated && <a href={link.url} target="_blank" rel="noopener noreferrer" className="mt-2 block text-xs text-stone-500 underline">Abrir enlace</a>}
      {link?.receiptFolio && <Link href={`/comprobante/${link.receiptFolio}`} className="btn-outline mt-4 w-full">🧾 Comprobante del cobro</Link>}
      {onNext && <button onClick={onNext} className="btn mt-3 w-full py-3 text-lg">Siguiente cliente</button>}
    </div>
  );
}
