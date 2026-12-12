import Link from "next/link";
import { InstallPrompt } from "@/components/InstallPrompt";

const names = ["Rosa", "Luis", "Ana", "Beto", "Lupe", "Toño", "Mari", "Paco"];

function Rueda() {
  const r = 118, cx = 150, cy = 150;
  return (
    <svg viewBox="-56 -44 412 388" className="mx-auto w-full max-w-xs" role="img" aria-label="Rueda de turnos de una tanda de 8 personas">
      <circle cx={cx} cy={cy} r={r} fill="none" stroke="#d2efe0" strokeWidth="18" />
      <path d={`M${cx} ${cy - r} A${r} ${r} 0 0 1 ${cx + r * Math.sin(Math.PI / 2)} ${cy - r * Math.cos(Math.PI / 2)}`} fill="none" stroke="#12805a" strokeWidth="18" strokeLinecap="round" />
      {names.map((n, i) => {
        const a = (i / names.length) * 2 * Math.PI;
        const x = cx + r * Math.sin(a), y = cy - r * Math.cos(a);
        const done = i < 2, now = i === 2;
        return (
          <g key={n}>
            <circle cx={x} cy={y} r="20" fill={now ? "#f5b52e" : done ? "#12805a" : "#fff"} stroke={now ? "#e89a0c" : done ? "#0a553c" : "#d6d3d1"} strokeWidth="2" />
            <text x={x} y={y + 5} textAnchor="middle" fontSize="13" fontWeight="700" fill={done || now ? "#fff" : "#57534e"}>{done ? "✓" : i + 1}</text>
            <text x={cx + (r + 38) * Math.sin(a)} y={cy - (r + 38) * Math.cos(a) + 4} textAnchor="middle" fontSize="15" fontWeight="600" fill="#44403c">{n}</text>
          </g>
        );
      })}
      <text x={cx} y={cy - 8} textAnchor="middle" fontSize="15" fill="#57534e">Turno 3 · recibe Ana</text>
      <text x={cx} y={cy + 20} textAnchor="middle" fontSize="34" fontWeight="800" fill="#083f2d">$4,000</text>
    </svg>
  );
}

export default function Home() {
  return (
    <main>
      <section className="mx-auto grid max-w-5xl items-center gap-10 px-5 py-14 md:grid-cols-[1.2fr_1fr]">
        <div>
          <p className="eyebrow">Tandas y cobros con CoDi</p>
          <h1 className="mt-3 text-4xl font-extrabold leading-tight tracking-tight text-jade-900 sm:text-5xl">La tanda de siempre, <span className="text-cempa-500">sin perseguir a nadie.</span></h1>
          <p className="mt-5 text-lg text-stone-700">Cada quien paga su cuota desde la app de su banco con CoDi. Aztlan en Tanda confirma el pago al instante, lleva la rotación y le avisa a quien organiza quién va atrasado y a quién le toca recibir.</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/entrar" className="btn px-6 py-3.5 text-lg">Soy integrante</Link>
            <Link href="/login" className="btn-outline px-6 py-3.5 text-lg">Organizo una tanda</Link>
          </div>
          <p className="mt-4 text-sm text-stone-500">Sin efectivo en sobres, sin capturas de transferencias por WhatsApp, sin libreta.</p>
        </div>
        <Rueda />
      </section>

      <section className="border-y border-stone-200 bg-white">
        <div className="mx-auto grid max-w-5xl gap-6 px-5 py-12 sm:grid-cols-3">
          {[
            ["1", "Arma la tanda", "Define cuota, número de personas y cada cuánto se paga. Invita por WhatsApp: cada invitación sirve para un solo celular."],
            ["2", "Cada quien paga con CoDi", "Le llega la solicitud de cobro a su banco o escanea el QR. El pago se confirma solo con el webhook de Pey."],
            ["3", "La rotación se lleva sola", "Fechas de cada cuota, atrasos, quién recibe y cuándo se entregó la bolsa. Si alguien sale, se calcula su reembolso."],
          ].map(([n, t, b]) => (
            <div key={n}>
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-cempa-400 text-lg font-bold text-white">{n}</span>
              <h2 className="mt-3 text-lg font-bold">{t}</h2>
              <p className="mt-1 text-stone-600">{b}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-5xl px-5 py-12">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="card">
            <p className="eyebrow">Para familias y amigos</p>
            <h2 className="mt-1 text-xl font-bold">Tandas</h2>
            <ul className="mt-3 space-y-2 text-stone-700">
              <li>✓ Calendario de cuotas y aviso de atrasos</li>
              <li>✓ Lista de espera: si alguien sale, entra el siguiente y repone lo que falta</li>
              <li>✓ Registro de cada bolsa entregada</li>
              <li>✓ Cada integrante ve solo lo suyo, entrando con su celular</li>
            </ul>
          </div>
          <div className="card">
            <p className="eyebrow">Para el tianguis y la tiendita</p>
            <h2 className="mt-1 text-xl font-bold">Cobros</h2>
            <ul className="mt-3 space-y-2 text-stone-700">
              <li>✓ QR en pantalla o solicitud directa al celular del cliente</li>
              <li>✓ Sin terminal ni tarjeta: de banco a banco con CoDi</li>
              <li>✓ Corte del día con lo cobrado y lo pendiente</li>
              <li>✓ Calificaciones verificadas: solo califica quien pagó con CoDi</li>
              <li>✓ Detección de pagos dobles para devolverlos</li>
            </ul>
          </div>
        </div>
        <div className="mt-10 grid items-center gap-6 rounded-3xl bg-jade-900 p-6 text-white sm:grid-cols-[1.3fr_1fr] sm:p-8">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-cempa-400">Sin tiendas de apps</p>
            <h2 className="mt-1 text-2xl font-bold">Llévala en tu celular</h2>
            <p className="mt-2 text-jade-100">Abre este enlace en tu celular y toca <strong>Instalar</strong>. Queda con su ícono en tu pantalla de inicio y abre como cualquier app, en Android y en iPhone. Para el tianguis: <strong>Cobrar</strong> abre directo el teclado de cobro.</p>
            <div className="mt-4 [&_.btn]:bg-cempa-400 [&_.btn]:text-jade-900 [&_.btn:hover]:bg-cempa-500 [&_p]:text-jade-100"><InstallPrompt inline /></div>
          </div>
          <ul className="space-y-2 text-sm text-jade-100">
            <li>📲 Android: Chrome muestra <strong>Instalar app</strong></li>
            <li>🍎 iPhone: Safari → Compartir → <strong>Agregar a inicio</strong></li>
            <li>🧾 Quien compra no instala nada: paga con la app de su banco</li>
          </ul>
        </div>
        <p className="mt-8 text-center text-sm text-stone-500">El dinero viaja de banco a banco por CoDi a través de Pey. La app crea los cobros, confirma cada pago con un webhook firmado y lleva las cuentas.</p>
      </section>
    </main>
  );
}
