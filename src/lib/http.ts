import { NextResponse } from "next/server";
export class HttpError extends Error { constructor(public status:number, message:string){super(message);} }
export function errorJson(status:number,error:string){return NextResponse.json({error},{status});}
export async function handle<T>(fn:()=>Promise<T>):Promise<T|NextResponse>{
  try{return await fn();}catch(e){
    if(e instanceof HttpError) return errorJson(e.status,e.message);
    console.error("aztlan request failed", e instanceof Error ? e.name : "unknown");
    // Configuration and storage errors must not leak env var names or stack traces.
    const msg=e instanceof Error?e.message:"";
    if(msg==="config") return errorJson(503,"Configuración del servidor incompleta.");
    return errorJson(500,"Error interno del servidor.");
  }
}
export async function readBodyText(req:Request,limit=16384):Promise<string>{
  const len=Number(req.headers.get("content-length")??0);
  if(Number.isFinite(len)&&len>limit) throw new HttpError(413,"Solicitud demasiado grande.");
  if(!req.body) return "";
  const reader=req.body.getReader(); const chunks:Uint8Array[]=[]; let total=0;
  for(;;){const {done,value}=await reader.read(); if(done)break; total+=value.byteLength; if(total>limit){await reader.cancel().catch(()=>{}); throw new HttpError(413,"Solicitud demasiado grande.");} chunks.push(value);}
  return Buffer.concat(chunks).toString("utf8");
}
export async function readJson(req:Request,limit=16384):Promise<Record<string,unknown>>{
  const text=await readBodyText(req,limit);
  if(!text.trim()) return {};
  try{const v=JSON.parse(text); if(!v||typeof v!=="object"||Array.isArray(v)) throw new Error("bad"); return v as Record<string,unknown>;}
  catch{throw new HttpError(400,"JSON inválido.");}
}
export function clientIp(req:Request):string{
  if(process.env.AZTLAN_TRUST_PROXY==="1"){
    // El primer valor de X-Forwarded-For lo puede inventar el cliente. Se toma
    // el que agregó el proxy de confianza más cercano, contando desde la
    // derecha (AZTLAN_PROXY_HOPS proxies de confianza, por defecto 1).
    const hops=Number(process.env.AZTLAN_PROXY_HOPS??1);
    const list=(req.headers.get("x-forwarded-for")??"").split(",").map((v)=>v.trim()).filter(Boolean);
    const xff=Number.isSafeInteger(hops)&&hops>=1&&list.length>=hops?list[list.length-hops]:undefined;
    if(xff && /^[0-9a-fA-F:.]{3,45}$/.test(xff)) return xff;
    const real=req.headers.get("x-real-ip")?.trim();
    if(real && /^[0-9a-fA-F:.]{3,45}$/.test(real)) return real;
  }
  return "direct";
}
type Bucket={count:number;resetAt:number};
type Rt=typeof globalThis&{__aztlanRate?:Map<string,Bucket>};
const rt=globalThis as Rt; const buckets=rt.__aztlanRate??(rt.__aztlanRate=new Map());
export function rateLimit(key:string,limit:number,windowMs:number):boolean{
  const now=Date.now();
  // Bound memory: periodic cleanup + hard cap with oldest eviction.
  if(buckets.size>5000){for(const [k,v] of buckets){if(v.resetAt<=now)buckets.delete(k);} while(buckets.size>5000){const k=buckets.keys().next().value as string; buckets.delete(k);}}
  const b=buckets.get(key);
  if(!b||b.resetAt<=now){buckets.set(key,{count:1,resetAt:now+windowMs});return true;}
  if(b.count>=limit) return false;
  b.count++; return true;
}
export function requireRate(key:string,limit:number,windowMs:number):void{
  if(!rateLimit(key,limit,windowMs)) throw new HttpError(429,"Demasiadas solicitudes. Intenta de nuevo más tarde.");
}
export function validDate(value:string):boolean{
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const d=new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(d.valueOf())&&d.toISOString().slice(0,10)===value;
}
export function strictInt(v:unknown):number{
  if(typeof v==="number")return v;
  if(typeof v==="string"&&/^-?\d+$/.test(v.trim()))return Number(v);
  return NaN;
}
