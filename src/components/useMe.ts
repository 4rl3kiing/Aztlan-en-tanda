"use client";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/ui";

export type Me = { role: "organizer" | "participant" | null; demo: boolean; closedDemo?: boolean; phone?: string };
/** Sesión actual; se vuelve a consultar al cambiar de página. */
export function useMe(): Me | null {
  const [me, setMe] = useState<Me | null>(null);
  const pathname = usePathname();
  useEffect(() => { void api<Me>("/api/auth/me").then((r) => setMe(r.ok ? r.data : { role: null, demo: false })); }, [pathname]);
  return me;
}
