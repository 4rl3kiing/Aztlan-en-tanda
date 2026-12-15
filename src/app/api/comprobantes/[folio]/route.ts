import { NextResponse } from "next/server";
import { readDb } from "@/lib/db";
import { requireActor } from "@/lib/auth";
import { verifyAudit } from "@/lib/audit";
import { receiptIntegrity, receiptToken, validReceiptToken } from "@/lib/receipts";
import { publicUrl, qrFor } from "@/lib/links";
import { handle, requireRate, clientIp, HttpError } from "@/lib/http";
import { assertAppConfiguration } from "@/lib/config";
import { ownsReceipt } from "@/lib/ownership";
/** Comprobante de un cobro o entrega. Lo ve la organizadora, el integrante
 * involucrado, o quien tenga el enlace firmado (para cotejarlo o presentarlo). */
export async function GET(req: Request, { params }: { params: Promise<{ folio: string }> }) {
  return handle(async () => {
    assertAppConfiguration();
    requireRate(`receipt:${clientIp(req)}`, 120, 60_000);
    const { folio } = await params;
    const t = new URL(req.url).searchParams.get("t") ?? "";
    const db = await readDb();
    const r = db.receipts.find((x) => x.folio === folio);
    if (!r) throw new HttpError(404, "Comprobante no encontrado.");
    let allowed = validReceiptToken(folio, t);
    if (!allowed) {
      const auth = await requireActor(req);
      if (!("denied" in auth)) {
        if (auth.actor.role === "organizer") allowed = ownsReceipt(db, auth.actor.subject, r);
        else if (r.participantId) allowed = db.participants.some((p) => p.id === r.participantId && p.phone === auth.actor.subject);
      }
    }
    if (!allowed) throw new HttpError(404, "Comprobante no encontrado.");
    const shareUrl = publicUrl(req, `/comprobante/${folio}?t=${receiptToken(folio)}`);
    const integrity = receiptIntegrity(db, r);
    const chain = verifyAudit(db);
    const { operationId: _op, participantId: _p, tandaId: _t, ...visible } = r;
    void _op; void _p; void _t;
    return NextResponse.json({ receipt: visible, integrity: { ...integrity, chainValid: chain.valid }, shareUrl, verifyQr: await qrFor(shareUrl) });
  });
}
