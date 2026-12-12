# Aztlan en Tanda

**La tanda de siempre, sin perseguir a nadie.**

Aplicación web que lleva la tanda familiar a **CoDi**: cada integrante paga su cuota desde la app de su banco, **Pey** confirma el pago con un webhook firmado y la aplicación lleva la rotación, los atrasos, las entregas de la bolsa y los reembolsos. Incluye un módulo de cobros con QR para el tianguis y la tienda de abarrotes.

Proyecto para el **Hackatón México 2026 de Pey** · Next.js 16 · API de Pey (CoDi QR, CoDi push, webhooks y transacciones).

![Portada de Aztlan en Tanda](docs/portada.png)

---

## Descripción

En México, la tanda es la forma más común de ahorrar entre familia, amigos y compañeros de trabajo: un grupo de personas aporta la misma cantidad cada semana o quincena, y en cada turno una de ellas recibe la bolsa completa. Funciona por confianza, pero se administra a mano:

- El dinero se junta en efectivo o en transferencias sueltas, y la prueba de pago es una captura de pantalla por WhatsApp.
- La organizadora lleva en una libreta quién pagó, persigue a quien se atrasa y responde por la bolsa de cada turno.
- Cuando alguien se sale a la mitad, nadie sabe bien cuánto se le debe devolver ni quién ocupa su lugar.

En el tianguis pasa algo parecido: cobrar sin efectivo suele requerir terminal o tarjeta, y al final del día no hay un corte claro.

**Aztlan en Tanda** resuelve esto con CoDi, el sistema de cobros digitales de Banxico, a través de la API de Pey. El dinero viaja de banco a banco; la aplicación crea los cobros, confirma cada pago automáticamente y lleva las cuentas de la tanda para que todos vean lo mismo.

## Objetivo

Que una tanda se pueda organizar y pagar por completo desde el celular, con la misma confianza de siempre pero sin trabajo manual. En concreto:

1. **Pagar sin fricción:** que cada integrante pague su cuota desde su banco en segundos, con una solicitud CoDi a su celular o un QR.
2. **Confirmar sin capturas:** que cada pago quede confirmado por Pey, sin que nadie tenga que enviar ni revisar comprobantes.
3. **Administrar sin libreta:** que la organizadora vea en una sola pantalla quién va al corriente, quién está atrasado, a quién le toca recibir y qué bolsas ya se entregaron.
4. **Resolver los imprevistos con reglas claras:** salidas, reemplazos desde la lista de espera, reembolsos y pagos dobles, calculados por la aplicación y no a mano.
5. **Proteger a todos:** que cada integrante entre solo con su celular y vea únicamente lo suyo, y que ningún pago se cuente dos veces.

## Alcance

### Incluido en esta versión

| Área | Qué cubre |
| --- | --- |
| Tandas familiares | De 2 a 20 integrantes, cuota fija, pago semanal o quincenal, rotación por turnos con fecha límite para cada cuota |
| Cobros CoDi | Solicitud de cobro al celular (push) y QR con imagen, con vencimiento y regeneración |
| Confirmación de pagos | Webhook de Pey con firma Standard Webhooks, y consulta directa a Pey como respaldo |
| Integrantes | Acceso con celular y código SMS, invitaciones de un solo uso, lista de espera, salida con reembolso |
| Organizadora | Panel de tandas, cobro a cada integrante, registro de entregas de la bolsa y de reembolsos |
| Cobros del tianguis | Cobro único por QR o push, corte del día y aviso de pagos dobles |
| Operación | PostgreSQL transaccional, configuración que no arranca si falta algo, 74 pruebas automáticas, modo demo sin dinero real |

### Fuera de alcance por ahora

- Recordatorios automáticos por SMS o WhatsApp antes de cada vencimiento (la regla de atrasos ya existe; falta el envío).
- Varias organizadoras con cuentas propias: hoy hay un acceso de organizador para toda la instalación.
- Entrega de la bolsa por transferencia automática: hoy la organizadora la hace por su cuenta y la registra en la aplicación.
- Sorteo del orden de turnos: el orden lo define el momento en que cada persona entra.
- Montos variables, multas por atraso o intereses.

### Estado

El código está completo y probado en **modo demo** (cobros simulados con la misma regla de conciliación que los reales). La integración sigue la documentación oficial de Pey, pero **todavía no se ha probado con credenciales ni dinero reales**. Para producción falta provisionar PostgreSQL, la cuenta de Pey, el hosting HTTPS y un proveedor de SMS (ver [Pasar a producción](#pasar-a-producción)).

## Funcionalidad

### Para la organizadora

| Función | Dónde | Detalle |
| --- | --- | --- |
| Crear una tanda | `/tandas` → Nueva tanda | Nombre, quién organiza, cuota, número de integrantes, frecuencia y primer pago. Muestra cuánto recibirá cada quien. |
| Panel de tandas | `/tandas` | Por tanda: integrantes, turno en curso y su avance, integrantes atrasados y bolsas listas para entregar. |
| Rotación | `/tanda/[id]` | Cada turno con quién recibe, fecha límite, cuántos pagaron, monto juntado y estado: próximo, en curso, atrasado, listo para entregar o entregado. |
| Cobrar a un integrante | `/tanda/[id]` → Integrantes | "Cobrar a su celular" (CoDi push) o "Cobrar con QR". La pantalla cambia sola a "¡Pago recibido!". |
| Invitar | `/tanda/[id]` → Sumar integrantes | Enlace de invitación para un celular, listo para enviar por WhatsApp. Sirve una sola vez y vence en 7 días. También se puede agregar a alguien directamente. |
| Registrar la entrega de la bolsa | `/tanda/[id]` → Rotación | Cuando todos pagaron un turno: forma de entrega (transferencia, CoDi o efectivo) y referencia. |
| Dar de baja | `/tanda/[id]` → Integrantes | Libera el lugar, promueve al primero de la lista de espera y calcula el reembolso de quien sale. Quien ya recibió su turno no puede salir. |
| Reembolsos | `/tanda/[id]` y `/cobros` | Lista de lo que hay que devolver (salidas y pagos dobles) con el botón "Marcar devuelto". |

### Para cada integrante

| Función | Dónde | Detalle |
| --- | --- | --- |
| Entrar | `/entrar` | Celular y código de 6 dígitos por SMS. Sin contraseñas. El código dura 5 minutos y permite 5 intentos. |
| Unirse a una tanda | Enlace de invitación (`/unirse/[id]`) | Confirma su celular, escribe su nombre y entra. Si ya no hay cupo, queda en lista de espera. |
| Mis tandas | `/mis-tandas` | Cuánto y cuándo recibe, su próxima cuota y fecha límite, avance y atrasos. |
| Pagar su cuota | `/tanda/[id]` → Tu lugar | "Pagar desde mi banco" (solicitud CoDi al celular) o "Mostrar QR". Las cuotas se pagan en orden. |
| Ver la tanda | `/tanda/[id]` | La rotación y el avance de todos, sin teléfonos ni datos de pago de los demás. |
| Salir de la tanda | `/tanda/[id]` → Tu lugar | Se le devuelve lo que ya pagó y su lugar pasa a la lista de espera. |

### Cobros para el tianguis y la tienda

| Función | Dónde | Detalle |
| --- | --- | --- |
| Nuevo cobro | `/cobros` | Qué se vendió, monto, vendedor y puesto. |
| Cobrar | `/cobros/[id]` | QR en pantalla o solicitud CoDi al celular del cliente, con cuenta regresiva. |
| Corte del día | `/cobros` | Lo cobrado, lo pendiente y el total, por fecha, más los pagos dobles por devolver. |

### Reglas que aplica la aplicación

- **Fechas:** la fecha límite del turno *n* es el primer pago más (*n* − 1) semanas o quincenas. Una cuota pendiente después de esa fecha cuenta como atrasada.
- **Turno completo:** cuando todos los integrantes activos pagaron la cuota de ese turno. Solo entonces se puede registrar la entrega.
- **Lista de espera:** si alguien sale, el primero en espera hereda su turno y **debe las cuotas de los turnos ya cerrados** (cuotas de reposición, que se cobran primero). Así nadie recibe la bolsa completa pagando menos que los demás.
- **Reembolsos:** a quien sale se le registra lo que pagó, más cualquier cobro que su banco confirme después de salir.
- **Pagos dobles:** si un QR se paga dos veces, o se paga tarde un cobro vencido que ya se había regenerado, el dinero queda como pago por devolver y nunca como una cuota extra.
- **Estado de la tanda:** abierta mientras hay cupo, llena con el cupo completo y terminada cuando todos los turnos se pagaron y entregaron.

| Integrante (celular) | Organizadora | Cobro en el tianguis |
| --- | --- | --- |
| ![Vista del integrante en el celular](docs/participante-movil.png) | ![Vista de la organizadora](docs/organizador.png) | ![Cobro con QR](docs/cobro-qr.png) |

## Pruébalo en 2 minutos (modo demo, sin dinero real)

Requisitos: Node.js 22 o más reciente.

```bash
git clone https://github.com/4rl3kiing/Aztlan-en-tanda.git
cd Aztlan-en-tanda
npm ci
npm run demo
```

Abre http://localhost:3000. Cada arranque de `npm run demo` carga datos de ejemplo nuevos, con fechas relativas a ese día:

- **Organizadora:** entra en `/login` con la contraseña `demo-organizador-2026`. Verás la *Tanda Familia Hernández* (8 personas, $500 por semana): turnos 1 y 2 entregados, turno 3 atrasado porque falta Beto y turno 4 en curso.
- **Integrante:** entra en `/entrar` con el celular `5555556677` (Lupe), en otra ventana de incógnito. En modo demo el código SMS aparece en pantalla.
- Los pagos se confirman con **"Simular pago (demo)"**, que aplica la misma regla de conciliación que el webhook real.

## Cómo usa la API de Pey

| Paso | Endpoint de Pey | Qué hace la aplicación |
| --- | --- | --- |
| Cobro por QR | `POST /codi/qr` con `generateImage: true` | Guarda el `id` (IDC) del QR, muestra `qrImage` y manda `metadata.aztlanAttemptId` |
| Cobro al celular | `POST /codi/pn` | Guarda el `transactionId` de la solicitud CoDi |
| Confirmación | Webhooks `codi.qr.payment_received` y `codi.pn.payment_received` | Verifica la firma Standard Webhooks, la cuenta (`apiKeyId`), el importe, `numRef` y el concepto; concilia por `externalMetadata`, `codiQrId` o `transactionId` |
| Respaldo sin webhook | `GET /transaction/codi/qr/{id}` y `GET /transaction/{id}` | Botón "Ya pagué: verificar con Pey" |

Cada pago se aplica una sola vez (idempotencia por `webhook-id` y `transactionId`).

## Arquitectura

- **Next.js 16 (App Router):** pantallas en React y API en route handlers, en el mismo proyecto.
- **Datos:** PostgreSQL transaccional (`DATABASE_URL`, `migrations/001_init.sql`) con restricciones únicas para teléfono por tanda, intentos de cobro y webhooks. Para la demo local, un archivo JSON con bloqueo.
- **Cobros en tres fases:** se reserva el intento dentro de la transacción, se llama a Pey fuera del bloqueo y se confirma en otra transacción. Así no hay cargos duplicados ni bloqueos largos.
- **Una sola regla de conciliación** (`src/lib/payments.ts`) para el webhook, la verificación contra Pey y el simulador de la demo.
- **Reglas de la tanda** en `src/lib/db.ts`: fechas, atrasos, rotación, lista de espera, reembolsos, entregas y estado.

```
src/
  app/            pantallas (/, /entrar, /mis-tandas, /tanda/[id], /tandas, /cobros…) y API (/api/…)
  components/     encabezado, logotipo, acceso por SMS y pantalla de cobro CoDi
  lib/            Pey, conciliación, reglas de la tanda, autenticación, base de datos
migrations/       esquema de PostgreSQL
scripts-*.mjs     demo local y pruebas de punta a punta
```

## Seguridad

- Sesiones separadas para organizadora (contraseña) e integrante (código SMS guardado como hash, 5 minutos, 5 intentos). Invitaciones guardadas como hash, de un solo uso y ligadas a un celular.
- Webhook con firma Standard Webhooks, ventana de 5 minutos y verificación de cuenta, importe, referencia y concepto.
- Cookies `__Host-`, CSP con nonce, origen verificado en cada cambio, límites de intentos y de tamaño de las peticiones.
- Configuración fail-closed: en producción la aplicación no arranca sin HTTPS, PostgreSQL, credenciales de Pey y proxy de confianza.
- Las respuestas nunca incluyen teléfonos completos ni referencias internas de pago.

## Pruebas

```bash
npm run lint
npm run build
npm test
```

74 verificaciones de punta a punta: cobros, idempotencia, pagos dobles, webhook con el formato exacto de la documentación de Pey (`datePaid` en segundos, `codiQrId`, prefijo `(dev)` del sandbox), código SMS, invitaciones, permisos entre integrantes, rotación, salida con reposición y reembolso, entregas y configuración fail-closed. Corren en GitHub Actions en cada cambio. El adaptador de PostgreSQL también se probó contra PostgreSQL 16.

## Pasar a producción

1. **PostgreSQL:** crear la base, definir `DATABASE_URL` y `DATABASE_SSL=1`, y aplicar `migrations/001_init.sql`.
2. **Pey:** `PEY_MOCK=0`, `PEY_API_KEY`, `PEY_API_KEY_ID` y `PEY_WEBHOOK_SECRET`; registrar `https://<tu-dominio>/api/webhooks/pey` y hacer una prueba de $1.
3. **Hosting HTTPS** detrás de un proxy, con `APP_URL` y `AZTLAN_TRUST_PROXY=1` (más `AZTLAN_PROXY_HOPS` si hay varios proxies).
4. **SMS:** `AZTLAN_OTP_DELIVERY=webhook` con `AZTLAN_OTP_WEBHOOK_URL` y `AZTLAN_OTP_WEBHOOK_SECRET`. La aplicación manda `{ phone, code }` firmado con HMAC en el encabezado `X-Aztlan-Signature`.

Todas las variables están explicadas en `.env.example`.

---

Documentación de Pey: https://docs.pey.mx
