import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os"; import path from "node:path"; import crypto from "node:crypto";
let failures=0; const check=(l,c)=>{console.log(`${c?"PASS":"FAIL"} ${l}`); if(!c)failures++;};
async function start(port, env, temp){
  const server=spawn(process.execPath,["node_modules/next/dist/bin/next","dev","-H","127.0.0.1","-p",String(port)],{cwd:process.cwd(),env:{...process.env,...env,AZTLAN_DB_PATH:path.join(temp,"db.json")},stdio:["ignore","ignore","inherit"]});
  for(let i=0;i<90;i++){try{const r=await fetch(`http://127.0.0.1:${port}/login`); if(r.ok)break;}catch{} await new Promise(r=>setTimeout(r,1000));}
  return server;
}
const temp=await mkdtemp(path.join(os.tmpdir(),"aztlan-sec-"));
const baseEnv={AZTLAN_SESSION_SECRET:"test-only-session-secret-with-more-than-32-bytes"};
const ORG="5512340000", OTHER_ORG="5598760000";
const configProbe=(port,origin,extra={})=>fetch(`http://127.0.0.1:${port}/api/tandas`,{headers:{Origin:origin,...extra}});
let server;
try{
  // N1 fail-closed: modo real sin HTTPS/DATABASE_URL -> 503 genérico
  server=await start(3101,{...baseEnv,NODE_ENV:"development",PEY_MOCK:"0",APP_URL:"http://127.0.0.1:3101",PEY_API_KEY:"fake",PEY_API_KEY_ID:"key-1",PEY_WEBHOOK_SECRET:"whsec_"+Buffer.alloc(32,1).toString("base64")},temp);
  let r=await configProbe(3101,"http://127.0.0.1:3101");
  let data=await r.json().catch(()=>({}));
  check("Modo real sin HTTPS/Postgres falla cerrado",r.status===503 && !JSON.stringify(data).includes("PEY_"));
  server.kill("SIGTERM"); await new Promise(r=>setTimeout(r,1000));
  // Producción sin proxy de confianza: todos compartirían la misma IP -> falla cerrado
  server=await start(3103,{...baseEnv,NODE_ENV:"development",PEY_MOCK:"0",APP_URL:"https://example.test",AZTLAN_ALLOW_JSON_DEMO:"1",PEY_API_KEY:"fake",PEY_API_KEY_ID:"key-1",PEY_WEBHOOK_SECRET:"whsec_"+Buffer.alloc(32,1).toString("base64")},temp);
  r=await configProbe(3103,"https://example.test");
  check("Producción sin AZTLAN_TRUST_PROXY falla cerrado",r.status===503);
  server.kill("SIGTERM"); await new Promise(r=>setTimeout(r,1000));
  // Demo pública solo con pagos simulados: con Pey real debe fallar cerrado.
  server=await start(3105,{...baseEnv,NODE_ENV:"development",PEY_MOCK:"0",APP_URL:"https://demo.example.test",AZTLAN_PUBLIC_DEMO:"1",AZTLAN_ALLOW_JSON_DEMO:"1",PEY_API_KEY:"fake",PEY_API_KEY_ID:"key-1",PEY_WEBHOOK_SECRET:"whsec_"+Buffer.alloc(32,1).toString("base64")},temp);
  r=await configProbe(3105,"https://demo.example.test",{Host:"demo.example.test"});
  check("Demo pública con Pey real falla cerrado",r.status===503);
  server.kill("SIGTERM"); await new Promise(r=>setTimeout(r,1000));
  // Valores de ejemplo públicos (README/.env.example) no sirven fuera de la demo.
  server=await start(3106,{AZTLAN_SESSION_SECRET:"cambia-este-secreto-aleatorio-de-32-o-mas",NODE_ENV:"development",PEY_MOCK:"0",APP_URL:"https://example.test",AZTLAN_ALLOW_JSON_DEMO:"1",AZTLAN_TRUST_PROXY:"1",PEY_API_KEY:"fake",PEY_API_KEY_ID:"key-1",PEY_WEBHOOK_SECRET:"whsec_"+Buffer.alloc(32,1).toString("base64")},temp);
  r=await configProbe(3106,"https://example.test");
  check("Secreto de ejemplo se rechaza en producción",r.status===503);
  server.kill("SIGTERM"); await new Promise(r=>setTimeout(r,1000));
  // Demo cerrada: cobros reales, código en pantalla solo para celulares autorizados
  const closedEnv={...baseEnv,NODE_ENV:"development",PEY_MOCK:"0",APP_URL:"https://example.test",AZTLAN_ALLOW_JSON_DEMO:"1",AZTLAN_TRUST_PROXY:"1",PEY_API_KEY:"fake",PEY_API_KEY_ID:"key-1",PEY_WEBHOOK_SECRET:"whsec_"+Buffer.alloc(32,1).toString("base64"),AZTLAN_OTP_DELIVERY:"cerrada"};
  server=await start(3107,{...closedEnv,AZTLAN_CLOSED_DEMO_PHONES:"5512345678, 5511112222"},temp);
  const ask=(port,phone,ip)=>fetch(`http://127.0.0.1:${port}/api/auth/participant/request-otp`,{method:"POST",headers:{"Content-Type":"application/json",Origin:"https://example.test","x-forwarded-for":ip},body:JSON.stringify({phone})});
  r=await ask(3107,"5512345678","198.51.100.20"); data=await r.json();
  check("Demo cerrada: celular autorizado recibe el código en pantalla",r.status===200&&/^\d{6}$/.test(data.demoCode??""));
  const vr=await fetch("http://127.0.0.1:3107/api/auth/organizer/verify-otp",{method:"POST",headers:{"Content-Type":"application/json",Origin:"https://example.test","x-forwarded-for":"198.51.100.20"},body:JSON.stringify({phone:"5512345678",code:data.demoCode})});
  check("Demo cerrada: la organizadora autorizada entra (cookie segura)",vr.status===200&&(vr.headers.getSetCookie?.()??[]).some(c=>c.startsWith("__Host-aztlan_session=")&&/Secure/i.test(c)));
  r=await ask(3107,"5599990000","198.51.100.21"); data=await r.json();
  check("Demo cerrada: cualquier otro celular queda fuera y sin código",r.status===403&&!("demoCode" in data));
  const me=await fetch("http://127.0.0.1:3107/api/auth/me").then(r=>r.json());
  check("Demo cerrada se anuncia en la app",me.closedDemo===true&&me.demo===false);
  server.kill("SIGTERM"); await new Promise(r=>setTimeout(r,1000));
  server=await start(3108,{...closedEnv,AZTLAN_CLOSED_DEMO_PHONES:"5512345678,5511112222,5530303030,5555556677,5544443333,5500000000"},temp);
  r=await ask(3108,"5512345678","198.51.100.22"); data=await r.json();
  check("Demo cerrada con más de 5 celulares no entrega códigos",r.status===503&&!("demoCode" in data));
  server.kill("SIGTERM"); await new Promise(r=>setTimeout(r,1000));
  // Webhook real firmado: apiKeyId/concepto/importe/método y secreto corto
  const secret="whsec_"+Buffer.alloc(32,7).toString("base64");
  const db={vendors:[{id:"ven_1",name:"Ana",stallName:"Puesto Ana",ownerPhone:ORG,createdAt:new Date().toISOString()}],sales:[{id:"sal_2",vendorId:"ven_1",description:"Despensa QR",amount:320,status:"pendiente",numRef:"7654321",transactionId:null,chargeMethod:"qr",activeAttemptId:"att_2",paidAt:null,createdAt:new Date().toISOString()},{id:"sal_1",vendorId:"ven_1",description:"Venta real",amount:150,status:"pendiente",numRef:"1234567",transactionId:"txn-real-1",chargeMethod:"qr",activeAttemptId:"att_1",paidAt:null,createdAt:new Date().toISOString()}],tandas:[],participants:[],payments:[],waitlist:[],processedWebhooks:[],chargeAttempts:[{id:"att_1",kind:"cobro",operationId:"sal_1",tandaId:null,participantId:null,method:"qr",amount:150,numRef:"1234567",concept:"Venta real",idempotencyKey:"idem-1",transactionId:"txn-real-1",phoneHash:null,status:"pendiente",expiresAt:new Date(Date.now()+3600_000).toISOString(),createdAt:new Date().toISOString(),paidAt:null},{id:"att_2",kind:"cobro",operationId:"sal_2",tandaId:null,participantId:null,method:"qr",amount:320,numRef:"7654321",concept:"Despensa QR",idempotencyKey:"idem-2",transactionId:null,qrId:"35a13c183a",phoneHash:null,status:"pendiente",expiresAt:new Date(Date.now()+3600_000).toISOString(),createdAt:new Date().toISOString(),paidAt:null}],participantAccounts:[],otpChallenges:[],invitations:[],revokedSessions:[],loginAttempts:[],seeded:false};
  // Bitácora con una entrada alterada después de escribirse: la cadena debe romperse.
  const eh=(e)=>crypto.createHash("sha256").update(JSON.stringify([e.seq,e.tandaId,e.at,e.type,e.summary,Object.keys(e.data).sort().map((k)=>[k,e.data[k]]),e.prevHash])).digest("hex");
  db.tandas=[{id:"tnd_a",kind:"familiar",vendorId:"ven_1",productId:null,groupName:"Tanda A",organizerName:"Ana",totalAmount:100,installments:2,installmentAmount:100,cadence:"semanal",stock:2,startDate:"2026-12-01",status:"abierta",createdAt:new Date().toISOString()}];
  const e1={seq:1,tandaId:"tnd_a",at:"2026-12-01T10:00:00.000Z",type:"pago",summary:"Ana pagó su cuota 1 de $100 por CoDi",data:{monto:100},prevHash:"0".repeat(64)}; e1.hash=eh(e1);
  const e2={seq:2,tandaId:"tnd_a",at:"2026-12-02T10:00:00.000Z",type:"entrega",summary:"Bolsa del turno #1 entregada",data:{monto:200},prevHash:e1.hash}; e2.hash=eh(e2);
  db.auditLog=[{...e1,summary:"Ana pagó su cuota 1 de $1000 por CoDi"},e2];
  // Dos celulares distintos en una tanda; ambos pagan desde la misma CLABE (cambio de chip).
  const now=new Date().toISOString(), later=new Date(Date.now()+3600_000).toISOString();
  db.tandas.push({id:"tnd_b",kind:"familiar",vendorId:"ven_1",productId:null,groupName:"Tanda B",organizerName:"Ana",totalAmount:100,installments:2,installmentAmount:100,cadence:"semanal",stock:2,startDate:"2027-01-01",status:"llena",createdAt:now});
  db.participants.push({id:"par_b1",tandaId:"tnd_b",name:"Beto",phone:"5511111111",turnOrder:1,status:"activo",joinedAt:now,termsAcceptedAt:now},{id:"par_b2",tandaId:"tnd_b",name:"Roberto",phone:"5522222222",turnOrder:2,status:"activo",joinedAt:now,termsAcceptedAt:now});
  db.payments.push({id:"pay_b1",tandaId:"tnd_b",participantId:"par_b1",installmentNumber:1,amount:100,status:"pendiente",numRef:"1111111",transactionId:null,paidAt:null,createdAt:now},{id:"pay_b2",tandaId:"tnd_b",participantId:"par_b2",installmentNumber:1,amount:100,status:"pendiente",numRef:"2222222",transactionId:null,paidAt:null,createdAt:now});
  db.chargeAttempts.push({id:"att_b1",kind:"tanda",operationId:"pay_b1",tandaId:"tnd_b",participantId:"par_b1",method:"qr",amount:100,numRef:"1111111",concept:"Tanda B turno 1/2",idempotencyKey:"idem-b1",transactionId:null,qrId:"qrb1",phoneHash:null,status:"pendiente",expiresAt:later,createdAt:now,paidAt:null},{id:"att_b2",kind:"tanda",operationId:"pay_b2",tandaId:"tnd_b",participantId:"par_b2",method:"qr",amount:100,numRef:"2222222",concept:"Tanda B turno 1/2",idempotencyKey:"idem-b2",transactionId:null,qrId:"qrb2",phoneHash:null,status:"pendiente",expiresAt:later,createdAt:now,paidAt:null});
  await writeFile(path.join(temp,"db.json"),JSON.stringify(db));
  server=await start(3102,{...baseEnv,NODE_ENV:"development",PEY_MOCK:"0",APP_URL:"https://example.test",AZTLAN_ALLOW_JSON_DEMO:"1",PEY_API_KEY:"fake",PEY_API_KEY_ID:"key-1",PEY_WEBHOOK_SECRET:secret,AZTLAN_TRUST_PROXY:"1"},temp);
  async function webhook(body){
    const raw=JSON.stringify(body); const id="msg_"+crypto.randomUUID(); const ts=String(Math.floor(Date.now()/1000));
    const sig=crypto.createHmac("sha256",Buffer.from(secret.slice(6),"base64")).update(`${id}.${ts}.${raw}`).digest("base64");
    const res=await fetch("http://127.0.0.1:3102/api/webhooks/pey",{method:"POST",headers:{"Content-Type":"application/json","webhook-id":id,"webhook-timestamp":ts,"webhook-signature":`v1,${sig}`},body:raw});
    return res.status;
  }
  const good={type:"codi.qr.payment_received",transactionId:"txn-real-1",amount:150,numRef:"1234567",concept:"Venta real",apiKeyId:"key-1",datePaid:new Date().toISOString()};
  check("Webhook real con apiKeyId ajeno se rechaza",await webhook({...good,apiKeyId:"otra"})===422);
  check("Webhook real con concepto distinto se rechaza",await webhook({...good,concept:"Otro"})===422);
  check("Webhook real con importe distinto se rechaza",await webhook({...good,amount:151})===422);
  check("Webhook real válido confirma",await webhook(good)===200);
  check("Webhook real repetido idempotente",await webhook(good)===200);
  // Formato exacto de docs.pey.mx (QR): transactionId nuevo por pago, codiQrId del QR,
  // datePaid en segundos, concepto con prefijo "(dev) " de sandbox y metadata.externalMetadata.
  const peyQr={amount:320,apiKeyId:"key-1",bankAccountId:"01JBAVWE4NS5TGXHWGMX3KH23Q",codiQrId:"35a13c183a",concept:"(dev) Despensa QR",datePaid:Math.floor(Date.now()/1000),metadata:{clabe:"000000000000000000",bankCode:40012,accountType:40,description:"(dev) Despensa QR",trackingKey:"0192191042",externalMetadata:{aztlanAttemptId:"att_2"}},numRef:"7654321",transactionId:"01M3QR8H0RH0XBCKYYD242YXNV",type:"codi.qr.payment_received"};
  check("Webhook QR con formato real de Pey confirma",await webhook(peyQr)===200);
  check("Mismo QR pagado otra vez queda como pago doble",await webhook({...peyQr,transactionId:"01M3QR8H0RH0XBCKYYD242YXNX"})===200);
  const sharedClabe="012180012345678901";
  const tb=(att,txn,numRef,qr)=>({amount:100,apiKeyId:"key-1",codiQrId:qr,concept:"(dev) Tanda B turno 1/2",datePaid:Math.floor(Date.now()/1000),metadata:{clabe:sharedClabe,bankCode:40012,externalMetadata:{aztlanAttemptId:att}},numRef,transactionId:txn,type:"codi.qr.payment_received"});
  check("Pago de tanda con CLABE en el aviso de Pey se registra",await webhook(tb("att_b1","01TXNB1","1111111","qrb1"))===200);
  check("Otro celular pagando desde la misma CLABE también se acepta",await webhook(tb("att_b2","01TXNB2","2222222","qrb2"))===200);
  check("Webhook con referencia de otro QR se rechaza",await webhook({...peyQr,transactionId:"01M3QR8H0RH0XBCKYYD242YXNZ",codiQrId:"otroqr"})===422);
  // Cookie: solo vale el nombre con prefijo __Host- en modo seguro
  const exp=Math.floor(Date.now()/1000)+3600;
  const mint=(role,subject)=>{const pl=`${exp}.${crypto.randomBytes(16).toString("base64url")}.${role}.${Buffer.from(subject).toString("base64url")}`; return `${pl}.${crypto.createHmac("sha256",baseEnv.AZTLAN_SESSION_SECRET).update(pl).digest("base64url")}`;};
  const token=mint("organizer",ORG);
  const withCookie=(c)=>fetch("http://127.0.0.1:3102/api/cobros",{headers:{Cookie:c}}).then(r=>r.status);
  check("Cookie con prefijo __Host- autoriza",await withCookie(`__Host-aztlan_session=${token}`)===200);
  check("Cookie sin prefijo se ignora en modo seguro",await withCookie(`aztlan_session=${token}`)===401);
  const cobrosHoy=await fetch("http://127.0.0.1:3102/api/cobros",{headers:{Cookie:`__Host-aztlan_session=${token}`}}).then(r=>r.json());
  const f2=cobrosHoy.sales?.find((x)=>x.id==="sal_2")?.receiptFolio;
  const rec2=await fetch(`http://127.0.0.1:3102/api/comprobantes/${f2}`,{headers:{Cookie:`__Host-aztlan_session=${token}`}}).then(r=>r.json());
  check("Comprobante con la clave de rastreo y fecha que manda Pey",rec2.receipt?.trackingKey==="0192191042" && rec2.receipt?.verifiedBy==="webhook" && rec2.receipt?.mode==="real" && rec2.receipt?.payerBank===null);
  const tbDetail=await fetch("http://127.0.0.1:3102/api/tandas/tnd_b",{headers:{Cookie:`__Host-aztlan_session=${token}`}}).then(r=>r.json());
  check("Misma cuenta con otro celular genera alerta de cuenta compartida",tbDetail.accountAlerts?.some((a)=>a.kind==="cuenta_compartida"&&a.participantName==="Roberto"&&a.linked?.[0]?.name==="Beto"));
  check("Se guarda solo banco y terminación de la cuenta",tbDetail.participants?.find((p)=>p.name==="Beto")?.account?.last4==="8901" && !JSON.stringify(tbDetail).includes(sharedClabe));
  check("El historial de Roberto se liga con el de Beto",tbDetail.participants?.find((p)=>p.name==="Roberto")?.reliability?.linkedPhones===1);
  // Un integrante ve la bitácora, pero no los datos de cuenta ni las alertas antifraude.
  const ptoken=mint("participant","5511111111");
  const pAudit=await fetch("http://127.0.0.1:3102/api/tandas/tnd_b/audit",{headers:{Cookie:`__Host-aztlan_participant_session=${ptoken}`}}).then(r=>r.json());
  const adminAudit=await fetch("http://127.0.0.1:3102/api/tandas/tnd_b/audit",{headers:{Cookie:`__Host-aztlan_session=${token}`}}).then(r=>r.json());
  check("Integrante no ve banco, terminación ni alertas de otros en la bitácora",pAudit.entries?.length===adminAudit.entries?.length && pAudit.entries.length>0 && !JSON.stringify(pAudit).includes("8901") && JSON.stringify(adminAudit).includes("8901"));
  const tampered=await fetch("http://127.0.0.1:3102/api/tandas/tnd_a/audit",{headers:{Cookie:`__Host-aztlan_session=${token}`}}).then(r=>r.json());
  check("Bitácora alterada se detecta",tampered.integrity?.valid===false && tampered.integrity?.brokenAt===1);
  // Aislamiento con sesiones firmadas de verdad: otra organizadora no ve nada de la primera.
  const otherTok=mint("organizer",OTHER_ORG);
  const asOther=(route)=>fetch(`http://127.0.0.1:3102${route}`,{headers:{Cookie:`__Host-aztlan_session=${otherTok}`}});
  const otherCobros=await asOther("/api/cobros").then(r=>r.json());
  check("Otra organizadora no ve cobros ajenos (modo real)",otherCobros.sales?.length===0 && otherCobros.conciliation?.sales===0);
  check("Otra organizadora no ve tandas, bitácoras ni comprobantes ajenos",(await asOther("/api/tandas/tnd_b").then(r=>r.status))===404 && (await asOther("/api/tandas/tnd_b/audit").then(r=>r.status))===404 && (await asOther(`/api/comprobantes/${f2}`).then(r=>r.status))===404);
  const legacy=(()=>{const pl=`${exp}.${crypto.randomBytes(16).toString("base64url")}.admin.${Buffer.from("admin").toString("base64url")}`; return `${pl}.${crypto.createHmac("sha256",baseEnv.AZTLAN_SESSION_SECRET).update(pl).digest("base64url")}`;})();
  check("La sesión de administrador anterior (contraseña compartida) ya no sirve",await withCookie(`__Host-aztlan_session=${legacy}`)===401);
  check("Ya no existe el acceso con contraseña",(await fetch("http://127.0.0.1:3102/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json",Origin:"https://example.test"},body:JSON.stringify({password:"x"})}).then(r=>r.status))!==200);
  // IP real: el primer X-Forwarded-For lo inventa el cliente; cuenta el del proxy
  const askOtp=(xff,phone)=>fetch("http://127.0.0.1:3102/api/auth/participant/request-otp",{method:"POST",headers:{"Content-Type":"application/json",Origin:"https://example.test","x-forwarded-for":xff},body:JSON.stringify({phone})}).then(r=>r.status);
  let last=0; for(let i=0;i<11;i++) last=await askOtp(`10.0.0.${i}, 198.51.100.7`,`55700000${String(i).padStart(2,"0")}`);
  check("Falsificar el primer X-Forwarded-For no evade el límite",last===429);
  const otpReal=await fetch("http://127.0.0.1:3102/api/auth/participant/request-otp",{method:"POST",headers:{"Content-Type":"application/json",Origin:"https://example.test","x-forwarded-for":"198.51.100.9"},body:JSON.stringify({phone:"5512345678"})});
  const otpBody=await otpReal.text();
  check("Fuera de demo local el código OTP nunca va en la respuesta",otpReal.status===503 && !/\d{6}/.test(otpBody.replace(/5512345678/g,"")));
  check("Otro cliente no queda bloqueado",await askOtp("198.51.100.8","5571000000")!==429);
  server.kill("SIGTERM");
}catch(e){console.error(e);failures++;}
finally{if(server&&server.exitCode===null)server.kill("SIGTERM"); await rm(temp,{recursive:true,force:true}); console.log(failures===0?"SECURITY TEST DONE — todo PASS":`SECURITY TEST DONE — ${failures} FAILURES`); process.exitCode=failures===0?0:1;}
