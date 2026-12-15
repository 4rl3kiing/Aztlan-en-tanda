"use client";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { PhoneLogin } from "@/components/PhoneLogin";

/** Acceso de organizadora: su celular y un código SMS, sin contraseñas
 * compartidas. Cada organizadora ve solo sus tandas, puestos y cobros. */
export function LoginForm({ nextParam }: { nextParam: string }) {
  const router = useRouter();
  const next = /^\/[a-z-]*$/.test(nextParam) ? nextParam : "/tandas";
  return (
    <main className="mx-auto max-w-md px-5 py-12">
      <p className="eyebrow">Organizadoras</p>
      <h1 className="mt-1 text-3xl font-bold">Administra tus tandas y cobros</h1>
      <p className="mt-2 text-stone-600">Entra con tu celular. Solo tú ves tus tandas, tu puesto y tus cobros.</p>
      <div className="mt-6">
        <PhoneLogin as="organizer" title="Entra como organizadora" onDone={() => { router.replace(next); router.refresh(); }} />
      </div>
      <p className="mt-4 text-center text-sm text-stone-600">¿Eres integrante de una tanda? <Link href="/entrar" className="font-semibold text-jade-700 underline">Entra aquí con tu celular</Link></p>
    </main>
  );
}
