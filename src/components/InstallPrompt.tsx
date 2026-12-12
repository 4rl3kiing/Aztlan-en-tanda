"use client";
import { useEffect, useState } from "react";
import { LogoMark } from "./Logo";

type BIPEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
type Platform = "android" | "ios" | null;

function storage(key: string, value?: string): string | null {
  try { if (value !== undefined) { localStorage.setItem(key, value); return value; } return localStorage.getItem(key); } catch { return null; }
}
export function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/** Invita a instalar la app: en Android/Chrome usa el aviso nativo
 * (beforeinstallprompt); en iPhone explica "Compartir → Agregar a inicio".
 * No aparece si la app ya está instalada o si la persona lo cerró. */
export function InstallPrompt({ inline = false }: { inline?: boolean }) {
  const [deferred, setDeferred] = useState<BIPEvent | null>(null);
  const [platform, setPlatform] = useState<Platform>(null);
  const [hidden, setHidden] = useState(true);
  const [showIos, setShowIos] = useState(false);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    if (isStandalone()) { const t0 = setTimeout(() => setInstalled(true), 0); return () => clearTimeout(t0); }
    const ua = navigator.userAgent;
    const ios = /iPhone|iPad|iPod/.test(ua) || (ua.includes("Macintosh") && navigator.maxTouchPoints > 1);
    const onPrompt = (e: Event) => { e.preventDefault(); setDeferred(e as BIPEvent); setPlatform("android"); setHidden(!inline && storage("aztlan-install-dismissed") === "1"); };
    const onInstalled = () => { setInstalled(true); setDeferred(null); };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    const t = setTimeout(() => { if (ios) { setPlatform("ios"); setHidden(!inline && storage("aztlan-install-dismissed") === "1"); } }, 0);
    return () => { window.removeEventListener("beforeinstallprompt", onPrompt); window.removeEventListener("appinstalled", onInstalled); clearTimeout(t); };
  }, [inline]);

  async function install() {
    if (platform === "ios") { setShowIos(true); return; }
    if (!deferred) return;
    await deferred.prompt();
    const choice = await deferred.userChoice;
    if (choice.outcome === "accepted") setInstalled(true);
    setDeferred(null);
  }
  function dismiss() { storage("aztlan-install-dismissed", "1"); setHidden(true); }

  if (inline) {
    if (installed) return <p className="badge badge-ok">✓ La app ya está instalada en este dispositivo</p>;
    return (
      <div>
        {platform ? <button onClick={() => void install()} className="btn">📲 Instalar la app</button> : <p className="text-sm text-stone-600">Ábrela desde el navegador de tu celular (Chrome en Android, Safari en iPhone) y toca <strong>Instalar app</strong> o <strong>Agregar a inicio</strong>.</p>}
        {showIos && <IosSteps onClose={() => setShowIos(false)} />}
      </div>
    );
  }
  if (installed || hidden || !platform) return null;
  return (
    <>
      <div className="border-b border-jade-100 bg-jade-50 print:hidden">
        <div className="mx-auto flex max-w-5xl items-center gap-3 px-5 py-2.5">
          <LogoMark size={36} />
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-semibold text-jade-900">Instala Aztlan en Tanda</p>
            <p className="text-stone-600">Ábrela desde tu pantalla de inicio, como cualquier app.</p>
          </div>
          <button onClick={() => void install()} className="btn btn-sm">Instalar</button>
          <button onClick={dismiss} aria-label="Ahora no" className="px-2 text-xl leading-none text-stone-400 hover:text-stone-600">×</button>
        </div>
      </div>
      {showIos && <IosSteps onClose={() => setShowIos(false)} />}
    </>
  );
}

function IosSteps({ onClose }: { onClose: () => void }) {
  return (
    <div role="dialog" aria-modal="true" aria-label="Instalar en iPhone" className="fixed inset-0 z-50 flex items-end bg-black/40 sm:items-center sm:justify-center" onClick={onClose}>
      <div className="w-full rounded-t-3xl bg-white p-6 pb-10 sm:max-w-sm sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3"><LogoMark size={44} /><div><p className="text-lg font-bold">Instalar en tu iPhone</p><p className="text-sm text-stone-500">Tres toques, sin App Store</p></div></div>
        <ol className="mt-5 space-y-4 text-stone-800">
          <li className="flex gap-3"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-cempa-400 font-bold text-white">1</span><span>Toca el botón <strong>Compartir</strong> <span aria-hidden="true">⬆️</span> en la barra de Safari.</span></li>
          <li className="flex gap-3"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-cempa-400 font-bold text-white">2</span><span>Elige <strong>Agregar a inicio</strong> <span aria-hidden="true">➕</span>.</span></li>
          <li className="flex gap-3"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-cempa-400 font-bold text-white">3</span><span>Toca <strong>Agregar</strong>. Aparece el ícono de Tanda en tu pantalla.</span></li>
        </ol>
        <button onClick={onClose} className="btn mt-6 w-full">Entendido</button>
      </div>
    </div>
  );
}
