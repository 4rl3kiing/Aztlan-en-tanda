"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Logo } from "./Logo";
import { api } from "@/lib/ui";
import { useMe } from "./useMe";

export function AppHeader() {
  const me = useMe();
  const router = useRouter();
  async function logout() {
    await api("/api/auth/logout", { method: "POST", body: {} });
    router.replace("/"); router.refresh();
  }
  return (
    <header className="border-b border-stone-200 bg-white/80 backdrop-blur print:hidden">
      {me?.closedDemo && !me?.demo && (
        <div className="bg-jade-100 px-4 py-1 text-center text-xs font-semibold text-jade-900">
          DEMO CERRADA · cobros reales con Pey · acceso solo para celulares autorizados
        </div>
      )}
      {me?.demo && (
        <div className="bg-cempa-100 px-4 py-1 text-center text-xs font-semibold text-cempa-700">
          MODO DEMO · cobros CoDi simulados, sin dinero real
        </div>
      )}
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-5 py-3">
        <Link href="/" aria-label="Inicio"><Logo /></Link>
        <nav className="flex items-center gap-1 text-sm font-medium">
          {me?.role === "organizer" && (<>
            <Link href="/cobrar" className="hidden rounded-full px-3 py-2 hover:bg-stone-100 sm:inline-block">Cobrar</Link>
            <Link href="/tandas" className="hidden rounded-full px-3 py-2 hover:bg-stone-100 sm:inline-block">Tandas</Link>
            <Link href="/cobros" className="hidden rounded-full px-3 py-2 hover:bg-stone-100 sm:inline-block">Corte</Link>
          </>)}
          {me?.role === "participant" && <Link href="/mis-tandas" className="hidden rounded-full px-3 py-2 hover:bg-stone-100 sm:inline-block">Mis tandas</Link>}
          {me?.role ? (
            <button onClick={() => void logout()} className="rounded-full border border-stone-300 px-3 py-2 hover:bg-stone-100">Salir</button>
          ) : me ? (<>
            <Link href="/entrar" className="rounded-full px-3 py-2 hover:bg-stone-100">Entrar</Link>
            <Link href="/login" className="hidden rounded-full border border-stone-300 px-3 py-2 hover:bg-stone-100 sm:inline-block">Organizador</Link>
          </>) : null}
        </nav>
      </div>
    </header>
  );
}
