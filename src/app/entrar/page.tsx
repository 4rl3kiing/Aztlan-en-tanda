"use client";
import { useRouter } from "next/navigation";
import { PhoneLogin } from "@/components/PhoneLogin";

export default function EntrarPage() {
  const router = useRouter();
  return (
    <main className="mx-auto max-w-md px-5 py-12">
      <p className="eyebrow">Integrantes</p>
      <h1 className="mt-1 text-3xl font-bold">Tus tandas, en tu celular</h1>
      <p className="mt-2 text-stone-600">Consulta cuándo te toca, cuánto llevas y paga tu cuota con CoDi.</p>
      <div className="mt-6"><PhoneLogin onDone={() => { router.replace("/mis-tandas"); router.refresh(); }} /></div>
    </main>
  );
}
