"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMe } from "./useMe";

/** Barra inferior en el celular, como en una app: lo más usado a un toque. */
export function BottomNav() {
  const me = useMe();
  const path = usePathname();
  if (!me?.role) return null;
  const items = me.role === "organizer"
    ? [["/cobrar", "🧾", "Cobrar"], ["/tandas", "🔄", "Tandas"], ["/cobros", "📊", "Corte"]]
    : [["/mis-tandas", "🔄", "Mis tandas"]];
  return (
    <nav aria-label="Navegación principal" className="print:hidden fixed inset-x-0 bottom-0 z-40 border-t border-stone-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur sm:hidden">
      <ul className="flex">
        {items.map(([href, icon, label]) => {
          const active = path === href || (href !== "/cobrar" && path.startsWith(href.replace(/s$/, "")));
          return (
            <li key={href} className="flex-1">
              <Link href={href} className={`flex flex-col items-center gap-0.5 py-2.5 text-xs font-semibold ${active ? "text-jade-800" : "text-stone-500"}`}>
                <span className="text-xl leading-none" aria-hidden="true">{icon}</span>{label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
