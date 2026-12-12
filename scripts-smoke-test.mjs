import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const PORT = 3100;
const BASE = `http://127.0.0.1:${PORT}`;
const PASSWORD = "Test-only-Admin-Password-2026!";
const SECRET = "test-only-session-secret-with-more-than-32-bytes";
const temp = await mkdtemp(path.join(os.tmpdir(), "aztlan-tanda-"));
let failures = 0;
let server;
let serverOut = "";

function check(label, condition, extra = "") {
  console.log(`${condition ? "PASS" : "FAIL"} ${label} ${extra}`);
  if (!condition) failures++;
}

async function request(method, route, body, cookie = "") {
  const headers = { "Content-Type": "application/json", Origin: BASE };
  if (cookie) headers.Cookie = cookie;
  const response = await fetch(BASE + route, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  return { response, status: response.status, data };
}

try {
  server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-H", "127.0.0.1", "-p", String(PORT)], {
    cwd: process.cwd(),
    env: { ...process.env, NODE_ENV: "development", PEY_MOCK: "1", APP_URL: BASE, AZTLAN_OTP_DELIVERY: "demo", AZTLAN_CHARGE_EXPIRATION_SECONDS: "2", AZTLAN_ADMIN_PASSWORD: PASSWORD, AZTLAN_SESSION_SECRET: SECRET, AZTLAN_DB_PATH: path.join(temp, "db.json"), PORT: String(PORT) },
    stdio: ["ignore", "pipe", "inherit"],
  });
  server.stdout.on("data", (d) => { serverOut += d.toString(); });
  let ready = false;
  for (let i = 0; i < 90; i++) {
    if (server.exitCode !== null) throw new Error("Next dev server terminó antes de iniciar.");
    try { const response = await fetch(BASE + "/login"); if (response.ok) { ready = true; break; } } catch {}
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  if (!ready) throw new Error("Next dev server no respondió a tiempo.");

  const manifest = await fetch(BASE + "/manifest.webmanifest").then((r) => r.json()).catch(() => ({}));
  check("App instalable: manifest con nombre, pantalla completa e íconos", manifest.name === "Aztlan en Tanda" && manifest.display === "standalone" && manifest.icons?.some((i) => i.sizes === "512x512" && i.purpose === "maskable"));
  const icon = await fetch(BASE + "/icon-512.png");
  check("Ícono de la app disponible", icon.status === 200 && (icon.headers.get("content-type") ?? "").includes("image/png"));
  const anonymous = await request("GET", "/api/cobros");
  check("API rechaza solicitudes anónimas", anonymous.status === 401);
  const unauthWebhook = await request("POST", "/api/webhooks/pey", { type: "codi.qr.payment_received", transactionId: "fake" });
  check("Webhook mock requiere sesión administrativa", unauthWebhook.status === 401);

  const login = await request("POST", "/api/auth/login", { password: PASSWORD });
  const cookie = login.response.headers.get("set-cookie")?.split(";")[0] ?? "";
  check("Login emite cookie de sesión HttpOnly", login.status === 200 && cookie.includes("aztlan_session="));
  const wrongLogin = await request("POST", "/api/auth/login", { password: "incorrecta" });
  check("Credenciales incorrectas rechazadas", wrongLogin.status === 401);

  const initial = await request("GET", "/api/cobros", undefined, cookie);
  check("GET cobros autenticado", initial.status === 200 && !("allSales" in initial.data));
  const sale = await request("POST", "/api/cobros", { vendorName: "Test", stallName: "Puesto Test", description: "Venta de prueba", amount: 150 }, cookie);
  check("Crea cobro con datos válidos", sale.status === 201);
  const saleId = sale.data.sale?.id;
  const charge = await request("POST", `/api/cobros/${saleId}/pay`, { method: "qr" }, cookie);
  check("Genera cobro mock", charge.status === 200 && charge.data.charge?.mode === "mock");
  check("QR CoDi trae imagen", typeof charge.data.charge?.qrImage === "string" && charge.data.charge.qrImage.startsWith("data:image/png;base64,"));
  const qrId = (await request("GET", `/api/attempts/${charge.data.charge?.attemptId}`, undefined, cookie));
  check("Estado del cobro pendiente", qrId.status === 200 && qrId.data.status === "pendiente" && qrId.data.operationPaid === false);
  const txn = "mock-pay-fijo-1";
  const webhook = await request("POST", "/api/webhooks/pey", { type: "codi.qr.payment_received", transactionId: txn, metadata: { externalMetadata: { aztlanAttemptId: charge.data.charge?.attemptId } } }, cookie);
  check("Webhook mock autenticado confirma cobro", webhook.status === 200 && webhook.data.kind === "cobro");
  const paidStatus = await request("GET", `/api/attempts/${charge.data.charge?.attemptId}`, undefined, cookie);
  check("Estado del cobro cambia a pagado", paidStatus.data.status === "pagado" && paidStatus.data.operationPaid === true);
  // Comprobante automático del cobro: folio, datos de Pey, bitácora y huella; acceso controlado.
  const folio = paidStatus.data.receiptFolio;
  const rec = await request("GET", `/api/comprobantes/${folio}`, undefined, cookie);
  check("Cobro confirmado genera comprobante íntegro", /^AZT-\d{6}-[A-Z0-9]{6}$/.test(folio ?? "") && rec.status === 200 && rec.data.receipt?.amount === 150 && rec.data.receipt?.transactionId === txn && rec.data.integrity?.hashOk === true && rec.data.integrity?.auditOk === true);
  const recAnon = await request("GET", `/api/comprobantes/${folio}`);
  check("Sin sesión ni enlace firmado no se ve el comprobante", recAnon.status === 404);
  const recShared = await fetch(rec.data.shareUrl.replace(/^https?:\/\/[^/]+/, BASE).replace("/comprobante/", "/api/comprobantes/"));
  check("Con el enlace firmado cualquiera lo verifica", recShared.status === 200);
  const recForged = await request("GET", `/api/comprobantes/${folio}?t=inventado`);
  check("Enlace firmado falso se rechaza", recForged.status === 404);
  const duplicate = await request("POST", "/api/webhooks/pey", { type: "codi.qr.payment_received", transactionId: txn }, cookie);
  check("Webhook repetido es idempotente", duplicate.status === 200 && duplicate.data.duplicate === true);
  // Calificaciones verificadas: solo con el enlace firmado de una venta pagada, una vez.
  const rlink = await request("GET", `/api/cobros/${saleId}/rating-link`, undefined, cookie);
  check("Venta pagada genera enlace y QR para calificar", rlink.status === 200 && rlink.data.url?.includes(`/calificar/${saleId}?t=`) && rlink.data.qrImage?.startsWith("data:image/png"));
  const rtoken = new URL(rlink.data.url).searchParams.get("t");
  const rview = await request("GET", `/api/calificar/${saleId}?t=${rtoken}`);
  check("El comprador abre la calificación sin cuenta", rview.status === 200 && rview.data.sale?.amount === 150);
  const rBadTok = await request("POST", `/api/calificar/${saleId}`, { t: "inventado", stars: 5 });
  check("Sin el enlace firmado no se califica", rBadTok.status === 404);
  const rBadStars = await request("POST", `/api/calificar/${saleId}`, { t: rtoken, stars: 6 });
  check("Estrellas fuera de rango se rechazan", rBadStars.status === 400);
  const rNoOrigin = await fetch(BASE + `/api/calificar/${saleId}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ t: rtoken, stars: 5 }) });
  check("Calificar desde otro sitio se rechaza", rNoOrigin.status === 403);
  const rOk = await request("POST", `/api/calificar/${saleId}`, { t: rtoken, stars: 4, comment: "Buena atención\u0007 y rápido" });
  check("Comprador verificado califica", rOk.status === 201 && !!rOk.data.vendorId);
  const rTwice = await request("POST", `/api/calificar/${saleId}`, { t: rtoken, stars: 1 });
  check("Una sola calificación por compra", rTwice.status === 409);
  const profile = await request("GET", `/api/puestos/${rOk.data.vendorId}`);
  check("Perfil público del puesto con promedio verificado", profile.status === 200 && profile.data.vendor?.count === 1 && profile.data.vendor?.avg === 4 && profile.data.vendor?.recent?.[0]?.comment === "Buena atención y rápido");
  const crypto = await import("node:crypto");
  const unpaid = await request("POST", "/api/cobros", { vendorName: "Test", stallName: "Puesto Test", description: "Sin pagar", amount: 30 }, cookie);
  const forged = crypto.createHmac("sha256", SECRET).update(`calificar:${unpaid.data.sale.id}`).digest("base64url").slice(0, 32);
  const rUnpaid = await request("POST", `/api/calificar/${unpaid.data.sale.id}`, { t: forged, stars: 5 });
  check("Una venta sin pagar no se puede calificar", rUnpaid.status === 409);
  const unpaidLink = await request("GET", `/api/cobros/${unpaid.data.sale.id}/rating-link`, undefined, cookie);
  check("No hay enlace para calificar antes del pago", unpaidLink.status === 409);
  const payAgain = await request("POST", `/api/cobros/${saleId}/pay`, { method: "qr" }, cookie);
  check("No crea segundo cobro", payAgain.status === 409);

  const invalidTanda = await request("POST", "/api/tandas", { organizerName: "Test", groupName: "Invalid", amountPerTurn: 100.5, members: 3, cadence: "semanal", startDate: "2026-02-31" }, cookie);
  check("Rechaza importes fraccionarios y fechas imposibles", invalidTanda.status === 400);
  const tanda = await request("POST", "/api/tandas", { organizerName: "Test", groupName: "Tanda Test", amountPerTurn: 500, members: 3, cadence: "semanal", startDate: "2027-01-15" }, cookie);
  check("Crea tanda válida", tanda.status === 201);
  const tandaId = tanda.data.tanda?.id;
  const member = await request("POST", `/api/tandas/${tandaId}/join`, { name: "Persona Uno", phone: "5512345678" }, cookie);
  check("Incorpora participante", member.status === 201 && member.data.status === "joined");
  const duplicatePhone = await request("POST", `/api/tandas/${tandaId}/join`, { name: "Persona Duplicada", phone: "5512345678" }, cookie);
  check("Rechaza teléfono duplicado en la tanda", duplicatePhone.status === 409);
  const detail = await request("GET", `/api/tandas/${tandaId}`, undefined, cookie);
  check("Detalle no expone teléfonos", detail.status === 200 && !JSON.stringify(detail.data).includes("5512345678"));
  const payment = await request("POST", `/api/tandas/${tandaId}/pay`, { participantId: member.data.participant?.id, method: "qr" }, cookie);
  check("Genera pago de turno mock", payment.status === 200);
  const payWebhook = await request("POST", `/api/attempts/${payment.data.charge?.attemptId}/simulate`, {}, cookie);
  check("Confirma pago de tanda", payWebhook.status === 200 && payWebhook.data.kind === "tanda");

  const other = await request("POST", "/api/tandas", { organizerName: "Test", groupName: "Otra Tanda", amountPerTurn: 200, members: 2, cadence: "quincenal", startDate: "2027-01-15" }, cookie);
  const foreignAbandon = await request("POST", `/api/tandas/${other.data.tanda?.id}/abandon`, { participantId: member.data.participant?.id }, cookie);
  check("No permite abandonar integrante de otra tanda", foreignAbandon.status === 404);

  // N8: sin semilla por defecto
  check("Sin datos semilla por defecto", initial.data.sales.length === 0);
  // AT-10 residual: fecha inexistente en cobros
  const badDate = await request("GET", "/api/cobros?date=2026-02-31", undefined, cookie);
  check("Rechaza fecha inexistente en cobros", badDate.status === 400);
  // N6/AT-16: cuerpo demasiado grande
  const big = await fetch(BASE + "/api/cobros", { method: "POST", headers: { "Content-Type": "application/json", Origin: BASE, Cookie: cookie }, body: JSON.stringify({ vendorName: "x".repeat(20000) }) });
  check("Rechaza cuerpo demasiado grande", big.status === 413);
  // N4: cargo vencido se puede regenerar y el pago tardío concilia
  const sale2 = await request("POST", "/api/cobros", { vendorName: "Test", stallName: "Puesto Test", description: "Venta expira", amount: 99 }, cookie);
  const chargeA = await request("POST", `/api/cobros/${sale2.data.sale.id}/pay`, { method: "qr" }, cookie);
  const dupCharge = await request("POST", `/api/cobros/${sale2.data.sale.id}/pay`, { method: "qr" }, cookie);
  check("Cargo activo bloquea duplicado", dupCharge.status === 409);
  await new Promise((r) => setTimeout(r, 2300));
  const chargeB = await request("POST", `/api/cobros/${sale2.data.sale.id}/pay`, { method: "qr" }, cookie);
  check("Cargo vencido se regenera", chargeB.status === 200 && chargeB.data.charge.attemptId !== chargeA.data.charge.attemptId);
  const mismatch = await request("POST", "/api/webhooks/pey", { type: "codi.pn.payment_received", transactionId: "mock-pay-mismatch", metadata: { externalMetadata: { aztlanAttemptId: chargeB.data.charge.attemptId } } }, cookie);
  check("Webhook con tipo distinto al método se rechaza", mismatch.status === 422);
  const late = await request("POST", `/api/attempts/${chargeA.data.charge.attemptId}/simulate`, {}, cookie);
  check("Pago tardío del intento vencido concilia", late.status === 200 && late.data.duplicate === false);
  // Pago doble: el intento nuevo también se paga -> se marca para reembolso
  const doubled = await request("POST", `/api/attempts/${chargeB.data.charge.attemptId}/simulate`, {}, cookie);
  check("Pago doble se marca para reembolso", doubled.status === 200 && doubled.data.duplicatePayment === true && doubled.data.refundRequired === true);
  const salesAfter = await request("GET", "/api/cobros", undefined, cookie);
  check("Conciliación lista el reembolso pendiente", (salesAfter.data.duplicateRefunds ?? []).length >= 1);
  // AT-01/N2: participante con OTP + invitación, autorización por participante
  const tanda2 = await request("POST", "/api/tandas", { organizerName: "Test", groupName: "Tanda OTP", amountPerTurn: 100, members: 2, cadence: "semanal", startDate: "2027-01-15" }, cookie);
  const invite = await request("POST", `/api/tandas/${tanda2.data.tanda.id}/invite`, { phone: "5599998877" }, cookie);
  check("Admin crea invitación", invite.status === 201 && !!invite.data.invitationCode);
  const otpReq = await request("POST", "/api/auth/participant/request-otp", { phone: "5599998877" });
  check("OTP demo local se muestra en pantalla", otpReq.status === 200 && /^\d{6}$/.test(otpReq.data.demoCode ?? ""));
  await new Promise((r) => setTimeout(r, 300));
  const otpCode = serverOut.match(/\[OTP demo\][^\n]*código (\d{6})/)?.[1];
  check("OTP demo entregado por canal simulado", !!otpCode);
  const otpVerify = await request("POST", "/api/auth/participant/verify-otp", { phone: "5599998877", code: otpCode });
  const pCookie = otpVerify.response.headers.get("set-cookie")?.split(";")[0] ?? "";
  check("OTP verificado emite sesión de participante", otpVerify.status === 200 && pCookie.includes("aztlan_participant_session="));
  const joinNoInvite = await request("POST", `/api/tandas/${tanda2.data.tanda.id}/join`, { name: "Participante OTP", phone: "5599998877" }, pCookie);
  check("Participante sin invitación no entra", joinNoInvite.status === 403);
  const joinInvite = await request("POST", `/api/tandas/${tanda2.data.tanda.id}/join`, { name: "Participante OTP", phone: "5599998877", invitationCode: invite.data.invitationCode }, pCookie);
  check("Participante con invitación entra", joinInvite.status === 201 && !("phone" in (joinInvite.data.participant ?? {})));
  const pDetail = await request("GET", `/api/tandas/${tanda2.data.tanda.id}`, undefined, pCookie);
  check("Participante ve su tanda sin teléfonos", pDetail.status === 200 && !JSON.stringify(pDetail.data).includes("5599998877"));
  const pPayOther = await request("POST", `/api/tandas/${tanda2.data.tanda.id}/pay`, { participantId: member.data.participant.id, method: "qr" }, pCookie);
  check("Participante no paga turno ajeno", pPayOther.status === 403 || pPayOther.status === 404);
  const pCreateSale = await request("POST", "/api/cobros", { vendorName: "X", stallName: "Y", description: "Z", amount: 10 }, pCookie);
  check("Participante no crea cobros de admin", pCreateSale.status === 401);
  // Acuerdo digital: sin aceptarlo no se paga; la huella debe coincidir.
  const payNoTerms = await request("POST", `/api/tandas/${tanda2.data.tanda.id}/pay`, { participantId: joinInvite.data.participant.id, method: "push" }, pCookie);
  check("Sin aceptar el acuerdo no se puede pagar", payNoTerms.status === 409);
  const pTerms = (await request("GET", `/api/tandas/${tanda2.data.tanda.id}`, undefined, pCookie)).data.myTerms;
  check("El integrante ve su acuerdo con huella", typeof pTerms?.text === "string" && pTerms.text.includes("Recibiré la bolsa") && /^[0-9a-f]{64}$/.test(pTerms.hash ?? ""));
  const badAccept = await request("POST", `/api/tandas/${tanda2.data.tanda.id}/accept`, { hash: "0".repeat(64) }, pCookie);
  check("Aceptar un acuerdo distinto se rechaza", badAccept.status === 409);
  const okAccept = await request("POST", `/api/tandas/${tanda2.data.tanda.id}/accept`, { hash: pTerms?.hash }, pCookie);
  check("Acepta el acuerdo exacto", okAccept.status === 200 && !!okAccept.data.acceptedAt);
  const payTerms = await request("POST", `/api/tandas/${tanda2.data.tanda.id}/pay`, { participantId: joinInvite.data.participant.id, method: "push" }, pCookie);
  check("Con el acuerdo aceptado ya puede pagar", payTerms.status === 200 && payTerms.data.charge?.verify?.numRef?.length > 0);
  await request("POST", `/api/attempts/${payTerms.data.charge.attemptId}/simulate`, {}, pCookie);
  const pDetail2 = await request("GET", `/api/tandas/${tanda2.data.tanda.id}`, undefined, pCookie);
  const myFolio = pDetail2.data.receipts?.[payTerms.data.payment.id];
  const myRec = await request("GET", `/api/comprobantes/${myFolio}`, undefined, pCookie);
  check("El integrante ve el comprobante de su cuota con su acuerdo", !!myFolio && myRec.status === 200 && myRec.data.receipt?.payer === "Participante OTP" && !!myRec.data.receipt?.terms?.hash);
  const otherRec = await request("GET", `/api/comprobantes/${folio}`, undefined, pCookie);
  check("Un integrante no ve comprobantes ajenos", otherRec.status === 404);
  const audit2 = await request("GET", `/api/tandas/${tanda2.data.tanda.id}/audit`, undefined, pCookie);
  check("Bitácora íntegra con el acuerdo registrado", audit2.status === 200 && audit2.data.integrity?.valid === true && audit2.data.entries.some((e) => e.type === "acuerdo_aceptado") && !JSON.stringify(audit2.data).includes("5599998877"));
  const repu = await request("GET", "/api/reputation?phone=5599998877", undefined, cookie);
  check("Organizadora consulta puntualidad antes de invitar", repu.status === 200 && typeof repu.data.reliability?.level === "string");
  const repuP = await request("GET", "/api/reputation?phone=5599998877", undefined, pCookie);
  check("Un integrante no consulta la puntualidad de otros", repuP.status === 401);
  const myTandas = await request("GET", "/api/me/tandas", undefined, pCookie);
  check("Mis tandas lista la tanda del participante", myTandas.status === 200 && myTandas.data.tandas?.some((t) => t.tanda.id === tanda2.data.tanda.id && t.nextPayment?.amount === 100));
  const adminMine = await request("GET", "/api/me/tandas", undefined, cookie);
  check("Mis tandas es solo para participantes", adminMine.status === 403);
  const foreignSim = await request("POST", `/api/attempts/${charge.data.charge?.attemptId}/simulate`, {}, pCookie);
  check("Participante no puede tocar cobros ajenos", foreignSim.status === 404);
  const me = await request("GET", "/api/auth/me", undefined, pCookie);
  check("Sesión de participante sin teléfono completo", me.data.role === "participant" && !JSON.stringify(me.data).includes("5599998877"));

  // N7: quien ya recibió su turno no puede abandonar
  const tanda3 = await request("POST", "/api/tandas", { organizerName: "Test", groupName: "Tanda Rotación", amountPerTurn: 50, members: 2, cadence: "semanal", startDate: "2027-01-15" }, cookie);
  const mA = await request("POST", `/api/tandas/${tanda3.data.tanda.id}/join`, { name: "Recibe Uno", phone: "5511112222" }, cookie);
  const mB = await request("POST", `/api/tandas/${tanda3.data.tanda.id}/join`, { name: "Paga Dos", phone: "5522223333" }, cookie);
  for (const m of [mA, mB]) {
    const pay = await request("POST", `/api/tandas/${tanda3.data.tanda.id}/pay`, { participantId: m.data.participant.id, method: "qr" }, cookie);
    await request("POST", `/api/attempts/${pay.data.charge.attemptId}/simulate`, {}, cookie);
  }
  const abandonReceived = await request("POST", `/api/tandas/${tanda3.data.tanda.id}/abandon`, { participantId: mA.data.participant.id }, cookie);
  check("Quien ya recibió no abandona", abandonReceived.status === 409);
  // Promovido de la lista de espera: debe los turnos cerrados (no los recibe gratis)
  const mC = await request("POST", `/api/tandas/${tanda3.data.tanda.id}/join`, { name: "Espera Tres", phone: "5533334444" }, cookie);
  check("Tercero va a lista de espera", mC.status === 201 && mC.data.status === "waitlisted");
  const abandonB = await request("POST", `/api/tandas/${tanda3.data.tanda.id}/abandon`, { participantId: mB.data.participant.id }, cookie);
  check("Abandono promueve al de la espera", abandonB.status === 200 && abandonB.data.promoted?.turnOrder === 2);
  const d3 = await request("GET", `/api/tandas/${tanda3.data.tanda.id}`, undefined, cookie);
  const promotedId = abandonB.data.promoted?.id;
  const promotedPays = (d3.data.payments ?? []).filter((p) => p.participantId === promotedId);
  check("Promovido debe el turno cerrado (sin pago gratis)", promotedPays.length === 2 && promotedPays.every((p) => p.status === "pendiente") && promotedPays.some((p) => p.installmentNumber === 1 && p.catchUp === true));
  check("Turno cerrado sigue cerrado", d3.data.turns?.[0]?.complete === true);
  const bRow = (d3.data.participants ?? []).find((p) => p.id === mB.data.participant.id);
  check("Quien abandonó queda con reembolso", bRow?.refundOwed === 50);
  const payC = await request("POST", `/api/tandas/${tanda3.data.tanda.id}/pay`, { participantId: promotedId, method: "qr" }, cookie);
  const payCDetail = await request("GET", `/api/tandas/${tanda3.data.tanda.id}`, undefined, cookie);
  const firstCharged = (payCDetail.data.payments ?? []).find((p) => p.id === payC.data.payment?.id);
  check("Promovido paga primero la reposición", payC.status === 200 && firstCharged?.installmentNumber === 1);
  const list3 = await request("GET", "/api/tandas", undefined, cookie);
  check("Tanda con cupo completo queda llena", list3.data.tandas?.find((t) => t.id === tanda3.data.tanda.id)?.status === "llena");
  const payout1 = await request("POST", `/api/tandas/${tanda3.data.tanda.id}/payouts`, { turn: 1, method: "transferencia", reference: "SPEI 1" }, cookie);
  check("Registra entrega de bolsa de turno completo", payout1.status === 201 && payout1.data.payout?.amount === 50);
  const d3b = await request("GET", `/api/tandas/${tanda3.data.tanda.id}`, undefined, cookie);
  const payoutFolio = d3b.data.receipts?.[d3b.data.turns?.[0]?.payout?.id];
  const payoutRec = await request("GET", `/api/comprobantes/${payoutFolio}`, undefined, cookie);
  check("La entrega de la bolsa genera comprobante con su referencia", payoutRec.status === 200 && payoutRec.data.receipt?.kind === "entrega" && payoutRec.data.receipt?.reference === "SPEI 1");
  const payoutAgain = await request("POST", `/api/tandas/${tanda3.data.tanda.id}/payouts`, { turn: 1, method: "efectivo", reference: "" }, cookie);
  check("No registra dos veces la misma entrega", payoutAgain.status === 409);
  const payoutOpen = await request("POST", `/api/tandas/${tanda3.data.tanda.id}/payouts`, { turn: 2, method: "efectivo", reference: "" }, cookie);
  check("No entrega un turno incompleto", payoutOpen.status === 409);
  const refundB = await request("POST", "/api/refunds", { participantId: mB.data.participant.id }, cookie);
  check("Marca reembolso de quien salió", refundB.status === 200 && refundB.data.amount === 50);
  const refundAgain = await request("POST", "/api/refunds", { participantId: mB.data.participant.id }, cookie);
  check("No marca dos veces el mismo reembolso", refundAgain.status === 409);
  // Quien entra de la lista de espera a un turno ya cubierto por los demás no
  // cobra la bolsa con sus cuotas de reposición sin pagar.
  const tx = await request("POST", "/api/tandas", { organizerName: "Test", groupName: "Tanda Reposición", amountPerTurn: 40, members: 2, cadence: "semanal", startDate: "2027-02-01" }, cookie);
  const xA = await request("POST", `/api/tandas/${tx.data.tanda.id}/join`, { name: "Paga Todo", phone: "5561616161" }, cookie);
  const xB = await request("POST", `/api/tandas/${tx.data.tanda.id}/join`, { name: "Se Va", phone: "5562626262" }, cookie);
  const xC = await request("POST", `/api/tandas/${tx.data.tanda.id}/join`, { name: "Entra Después", phone: "5563636363" }, cookie);
  for (const [m, n] of [[xA, 2], [xB, 1]]) for (let i = 0; i < n; i++) {
    const p = await request("POST", `/api/tandas/${tx.data.tanda.id}/pay`, { participantId: m.data.participant.id, method: "qr" }, cookie);
    await request("POST", `/api/attempts/${p.data.charge.attemptId}/simulate`, {}, cookie);
  }
  const xOut1 = await request("POST", `/api/tandas/${tx.data.tanda.id}/payouts`, { turn: 1, method: "efectivo", reference: "" }, cookie);
  const xLeave = await request("POST", `/api/tandas/${tx.data.tanda.id}/abandon`, { participantId: xB.data.participant.id }, cookie);
  const xOut2 = await request("POST", `/api/tandas/${tx.data.tanda.id}/payouts`, { turn: 2, method: "efectivo", reference: "" }, cookie);
  check("El que entra de la espera no cobra la bolsa sin pagar sus reposiciones", xC.data.status === "waitlisted" && xOut1.status === 201 && xLeave.status === 200 && xOut2.status === 409 && /reposición/.test(xOut2.data.error ?? ""));
  // Garantía: se paga primero, cubre un atraso una sola vez y la bolsa solo se entrega a quien va al corriente.
  const past = new Date(Date.now() - 21 * 864e5).toISOString().slice(0, 10);
  const tg = await request("POST", "/api/tandas", { organizerName: "Test", groupName: "Tanda Garantía", amountPerTurn: 80, members: 2, cadence: "semanal", startDate: past, guarantee: true }, cookie);
  check("Crea tanda con garantía", tg.status === 201 && tg.data.tanda?.guaranteeEnabled === true);
  const gx = await request("POST", `/api/tandas/${tg.data.tanda.id}/join`, { name: "Xóchitl", phone: "5541414141" }, cookie);
  const gy = await request("POST", `/api/tandas/${tg.data.tanda.id}/join`, { name: "Yolanda", phone: "5542424242" }, cookie);
  const payG = await request("POST", `/api/tandas/${tg.data.tanda.id}/pay`, { participantId: gx.data.participant.id, method: "qr" }, cookie);
  check("Lo primero que se cobra es la garantía", payG.status === 200 && payG.data.payment?.installmentNumber === 0);
  await request("POST", `/api/attempts/${payG.data.charge.attemptId}/simulate`, {}, cookie);
  const cover = await request("POST", `/api/tandas/${tg.data.tanda.id}/guarantee`, { participantId: gx.data.participant.id }, cookie);
  check("La garantía cubre la cuota atrasada", cover.status === 200 && cover.data.covered?.installmentNumber === 1);
  const coverAgain = await request("POST", `/api/tandas/${tg.data.tanda.id}/guarantee`, { participantId: gx.data.participant.id }, cookie);
  check("La garantía solo se usa una vez", coverAgain.status === 409);
  const coverNone = await request("POST", `/api/tandas/${tg.data.tanda.id}/guarantee`, { participantId: gy.data.participant.id }, cookie);
  check("Sin garantía depositada no hay qué usar", coverNone.status === 409);
  for (let i = 0; i < 2; i++) {
    const py = await request("POST", `/api/tandas/${tg.data.tanda.id}/pay`, { participantId: gy.data.participant.id, method: "qr" }, cookie);
    await request("POST", `/api/attempts/${py.data.charge.attemptId}/simulate`, {}, cookie);
  }
  const gDetail = await request("GET", `/api/tandas/${tg.data.tanda.id}`, undefined, cookie);
  check("Turno 1 completo con cuota cubierta por garantía", gDetail.data.turns?.[0]?.complete === true && gDetail.data.payments.some((p) => p.coveredByGuarantee));
  const payoutLate = await request("POST", `/api/tandas/${tg.data.tanda.id}/payouts`, { turn: 1, method: "transferencia", reference: "" }, cookie);
  check("No se entrega la bolsa a quien tiene cuotas atrasadas", payoutLate.status === 409 && /atrasadas/.test(payoutLate.data.error ?? ""));
  // Antifraude: pagar desde otra cuenta (p. ej. de un familiar) genera alerta y bloquea la entrega hasta revisarla.
  const pyOther = await request("POST", `/api/tandas/${tg.data.tanda.id}/pay`, { participantId: gy.data.participant.id, method: "qr" }, cookie);
  await request("POST", `/api/attempts/${pyOther.data.charge.attemptId}/simulate`, { cuenta: "otra" }, cookie);
  const gAlerts = (await request("GET", `/api/tandas/${tg.data.tanda.id}`, undefined, cookie)).data;
  const yAlert = gAlerts.accountAlerts?.find((a) => a.participantName === "Yolanda" && a.kind === "cuenta_distinta" && a.status === "pendiente");
  check("Pago desde otra cuenta genera alerta para la organizadora", !!yAlert && !!gAlerts.participants.find((p) => p.name === "Yolanda")?.account?.last4);
  check("La cuenta nunca se expone completa", !/\d{18}/.test(JSON.stringify(gAlerts)));
  const yNoteBad = await request("POST", `/api/tandas/${tg.data.tanda.id}/alerts`, { alertId: yAlert?.id, decision: "quizá" }, cookie);
  check("Decisión inválida se rechaza", yNoteBad.status === 400);
  const yAuth = await request("POST", `/api/tandas/${tg.data.tanda.id}/alerts`, { alertId: yAlert?.id, decision: "autorizar", note: "Es la cuenta de su mamá" }, cookie);
  const yAgain = await request("POST", `/api/tandas/${tg.data.tanda.id}/alerts`, { alertId: yAlert?.id, decision: "rechazar" }, cookie);
  check("La organizadora autoriza la cuenta una sola vez", yAuth.status === 200 && yAuth.data.status === "autorizada" && yAgain.status === 409);
  const pAlerts = await request("POST", `/api/tandas/${tg.data.tanda.id}/alerts`, { alertId: yAlert?.id, decision: "autorizar" }, pCookie);
  check("Un integrante no puede autorizar alertas", pAlerts.status === 401);
  const gAudit = await request("GET", `/api/tandas/${tg.data.tanda.id}/audit`, undefined, cookie);
  check("Bitácora registra garantía, cuenta y alerta", ["garantia_depositada", "garantia_usada", "alta", "tanda_creada", "cuenta_registrada", "alerta_cuenta", "alerta_revisada"].every((t) => gAudit.data.entries?.some((e) => e.type === t)));
  // N2: x-forwarded-for no confiable no evade el límite de login
  let lastLoginStatus = 0;
  for (let i = 0; i < 6; i++) {
    const r = await fetch(BASE + "/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json", Origin: BASE, "x-forwarded-for": `203.0.113.${i}` }, body: JSON.stringify({ password: "incorrecta" }) });
    lastLoginStatus = r.status;
  }
  check("Límite de login no se evade con x-forwarded-for", lastLoginStatus === 429);
  const logout = await request("POST", "/api/auth/logout", {}, cookie);
  check("Cierra sesión", logout.status === 200);
  const afterLogout = await request("GET", "/api/cobros", undefined, cookie);
  check("Sesión cerrada ya no autoriza", afterLogout.status === 401);
  console.log(failures === 0 ? "SMOKE TEST DONE — todo PASS" : `SMOKE TEST DONE — ${failures} FAILURES`);
} catch (error) {
  console.error(error);
  failures++;
} finally {
  if (server && server.exitCode === null) { server.kill("SIGTERM"); }
  await rm(temp, { recursive: true, force: true });
  process.exitCode = failures === 0 ? 0 : 1;
}
