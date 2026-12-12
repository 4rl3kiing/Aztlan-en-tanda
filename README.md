# Aztlan en Tanda

**La tanda de siempre, sin perseguir a nadie.**

App para celular (se instala desde un enlace, en Android y iPhone) que lleva la tanda familiar a **CoDi**: cada integrante paga su cuota desde la app de su banco, **Pey** confirma el pago con un webhook firmado y la aplicación lleva la rotación, los atrasos, las entregas de la bolsa y los reembolsos. Incluye un módulo de cobros con QR para el tianguis y la tienda de abarrotes.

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
6. **Asegurar el compromiso:** reducir el riesgo clásico de la tanda, que alguien reciba la bolsa y deje de pagar, con garantía, acuerdo firmado, historial de puntualidad y reglas de entrega.

## Alcance

### Incluido en esta versión

| Área | Qué cubre |
| --- | --- |
| Tandas familiares | De 2 a 20 integrantes, cuota fija, pago semanal o quincenal, rotación por turnos con fecha límite para cada cuota |
| Cobros CoDi | Solicitud de cobro al celular (push) y QR con imagen, con vencimiento y regeneración |
| Confirmación de pagos | Webhook de Pey con firma Standard Webhooks, y consulta directa a Pey como respaldo |
| Integrantes | Acceso con celular y código SMS, invitaciones de un solo uso, lista de espera, salida con reembolso |
| Organizadora | Panel de tandas, cobro a cada integrante, registro de entregas de la bolsa y de reembolsos |
| Confianza y cumplimiento | Garantía de una cuota, acuerdo digital con huella SHA-256, historial de puntualidad entre tandas, entrega en orden y solo a quien va al corriente, bitácora encadenada |
| Comprobantes | Comprobante automático de cada cobro, cuota, garantía y entrega de bolsa, con datos de Pey, evidencia y huella SHA-256; imprimible, PDF en el celular, compartible y verificable con enlace firmado; corte del día imprimible |
| Calificaciones de tianguistas | Solo califica quien pagó por CoDi (enlace firmado por compra, una vez, 7 días); perfil público del puesto con estrellas, ventas cobradas y comentarios; QR del puesto para revisarlo antes de comprar |
| Antifraude | Huella de la cuenta bancaria que paga (sin guardar la CLABE), alertas por cuenta de otra persona o cuenta ya usada con otro celular, autorización de la organizadora e historial ligado a la cuenta |
| App instalable | Se instala desde el navegador del celular en Android y iPhone (PWA), con ícono, pantalla completa, barra inferior y accesos directos; sin tiendas de apps |
| Cobros del tianguis | Modo tianguis con teclado grande (monto → QR en dos toques), cobro al celular, corte del día y aviso de pagos dobles |
| Operación | PostgreSQL transaccional, configuración que no arranca si falta algo, 127 pruebas automáticas, modo demo sin dinero real (también desde el celular por un enlace HTTPS) |

### Fuera de alcance por ahora

- APK en Play Store y app en App Store: la app instalable ya cubre Android y iPhone; empaquetarla para las tiendas (Capacitor o TWA) no requiere rehacerla.
- Recordatorios automáticos por SMS o WhatsApp antes de cada vencimiento (la regla de atrasos ya existe; falta el envío).
- Varias organizadoras con cuentas propias: hoy hay un acceso de organizador para toda la instalación.
- Entrega de la bolsa por transferencia automática: hoy la organizadora la hace por su cuenta y la registra en la aplicación.
- Sorteo del orden de turnos: el orden lo define el momento en que cada persona entra.
- Montos variables, multas por atraso o intereses.
- Validación de identidad oficial (INE) o buró de crédito: la puntualidad se mide solo dentro de Aztlan en Tanda.

### Estado

El código está completo y probado en **modo demo** (cobros simulados con la misma regla de conciliación que los reales). La integración sigue la documentación oficial de Pey, pero **todavía no se ha probado con credenciales ni dinero reales**. Para producción falta provisionar PostgreSQL, la cuenta de Pey, el hosting HTTPS y un proveedor de SMS (ver [Pasar a producción](#pasar-a-producción)).

## Cómo se usa: una app en el celular

Nadie en el tianguis ni en la tanda familiar trae una computadora. Por eso Aztlan en Tanda es una **app que se instala desde un enlace**, sin pasar por la Play Store ni por la App Store:

1. Se abre el enlace en el celular (Chrome en Android, Safari en iPhone).
2. **Android:** aparece el aviso "Instala Aztlan en Tanda" → **Instalar**. **iPhone:** la app explica los tres toques: Compartir → **Agregar a inicio** → Agregar.
3. Queda el ícono **Tanda** en la pantalla de inicio. Abre a pantalla completa, con barra inferior y accesos directos (mantén presionado el ícono: *Cobrar en el tianguis*, *Mis tandas*).

**Quien compra o quien paga su cuota no necesita instalar nada:** paga con la app de su banco escaneando el QR o aceptando la solicitud CoDi que le llega.

**Modo tianguis** (`/cobrar`): el vendedor marca el monto en un teclado grande, toca **Cobrar** y le muestra el QR al cliente. La pantalla cambia sola a "¡Pago recibido!" y queda lista para el siguiente cliente, con el total cobrado del día arriba. Si el cliente no puede escanear, se le manda la solicitud a su celular.

![Modo tianguis en el celular](docs/modo-tianguis.png)

**Calificaciones verificadas.** Después de cada cobro, la pantalla del vendedor muestra un QR para que el cliente lo califique de 1 a 5 estrellas con la cámara de su celular, sin crear cuenta. Solo puede calificar quien pagó: el enlace va firmado (HMAC) para esa venta pagada, sirve una sola vez y vence en 7 días. Antes de comprar, cualquiera escanea el **QR del puesto** y ve su perfil público: promedio, número de calificaciones verificadas, ventas cobradas con CoDi, desde cuándo cobra y los comentarios recientes. Para inflar su calificación, un vendedor tendría que pagarse ventas reales a sí mismo, y cada cuenta bancaria califica un mismo puesto una sola vez cada 30 días (cuando Pey informa la cuenta de origen).

![Calificar una compra y perfil público del puesto](docs/calificaciones.png)

## Confianza y cumplimiento

El mayor riesgo de una tanda no es técnico: es que alguien **reciba la bolsa en los primeros turnos y luego deje de pagar**, o que alguien pague a una cuenta equivocada. Aztlan en Tanda lo ataca en cinco frentes:

| Riesgo | Cómo lo reduce la aplicación |
| --- | --- |
| Alguien deja de pagar después de recibir | **Garantía de una cuota:** cada integrante la deposita antes del primer turno. Si se atrasa, la organizadora cubre la cuota con su garantía y la rotación no se detiene. Si cumple, se le devuelve al completar sus cuotas. |
| "Yo nunca acepté eso" | **Acuerdo digital:** cada integrante lee y acepta el acuerdo exacto de su lugar (cuánto paga, cuándo recibe, qué pasa si se atrasa o sale). Se guarda la fecha y la huella SHA-256 del texto. Sin aceptarlo no puede pagar. |
| Invitar a alguien poco cumplido | **Historial de puntualidad:** al escribir el celular de la persona, la organizadora ve qué porcentaje de sus cuotas pagó a tiempo en tandas anteriores, cuántas lleva atrasadas y si se le ha usado la garantía. Con riesgo alto, la app sugiere darle uno de los últimos turnos. |
| Entregar la bolsa a quien no ha cumplido | **Reglas de entrega:** las bolsas se entregan en orden, solo cuando el turno está completo, a quien va al corriente y ya dejó su garantía. |
| Registros alterados o discusiones | **Bitácora verificable:** cada alta, acuerdo, garantía, pago, entrega, baja y reembolso queda en un registro encadenado con SHA-256: cada entrada incluye la huella de la anterior. Si alguien modifica o borra una entrada intermedia, la cadena deja de coincidir y la pantalla lo marca. Los integrantes ven la bitácora de su tanda, sin los datos de cuenta ni las alertas antifraude, que son solo para la organizadora. |
| QR alterado o enviado por foto | **Verificación en el banco:** junto al QR, la pantalla dice qué debe mostrar la app bancaria antes de confirmar: beneficiario, monto, concepto y referencia. El QR se genera en el servidor con la API de Pey, nunca a partir de datos del navegador, y el webhook rechaza un pago con otro importe, referencia o concepto. Para pagar desde el celular se recomienda la solicitud CoDi directa, que no usa QR. |
| Pagos duplicados | Un mismo pago nunca se aplica dos veces (idempotencia por `webhook-id` y `transactionId`), y un QR pagado dos veces queda como **pago por devolver**, no como cuota extra. |
| Se va con la bolsa y vuelve con otro chip o correo | **Huella de la cuenta bancaria:** el aviso de pago de Pey trae la cuenta desde la que se pagó. La app no guarda la CLABE: guarda una huella cifrada (HMAC-SHA256), el banco y los últimos 4 dígitos. Un celular o un correo se cambian por $100; la cuenta del banco no. Si una cuenta ya se usó con otro celular, la organizadora recibe una **alerta** con el historial de esa persona ("recibió la bolsa y dejó de pagar") y la puntualidad se combina entre ambos celulares. |
| Paga con la cuenta de un familiar para esconderse | El primer pago fija la **cuenta registrada** de cada integrante. Si paga desde otra cuenta, la organizadora recibe una alerta y decide si la **autoriza** (con una nota, p. ej. "es la cuenta de su mamá") o la **rechaza**. Mientras haya una alerta pendiente, **no se le puede entregar la bolsa**. Todo queda en la bitácora. |
| El cliente desconoce el pago o lo reclama en su banco | **Comprobante automático de cada cobro y cada entrega:** folio, monto, concepto, fecha y hora, clave de rastreo y transacción que manda Pey, QR CoDi, referencia, cuenta de origen (banco y terminación), cómo se confirmó (aviso firmado o consulta a Pey), el acuerdo que aceptó y su registro en la bitácora. Lleva una huella SHA-256 y un QR para verificarlo. Se guarda en el celular como PDF, se imprime o se comparte. En CoDi el propio cliente autoriza el pago en la app de su banco, y con la clave de rastreo se consulta el CEP oficial de Banxico. |
| Alguien se sale a la mitad | Quien entra desde la lista de espera hereda el turno y **repone las cuotas ya cerradas**; a quien sale se le calcula su reembolso, incluidos pagos que su banco confirme después. Quien ya recibió la bolsa no puede salir. |

> **Alcance de los comprobantes:** reúnen la evidencia de la operación para responder una aclaración o reclamación, pero no son un documento fiscal ni sustituyen el CEP de Banxico. Qué tanto pesan ante una reclamación depende del banco y de Pey; conviene confirmarlo con ellos o con un abogado.

![Comprobante de cobro listo para imprimir o guardar como PDF](docs/comprobante.png)

> **Por confirmar con Pey:** la documentación del webhook muestra `metadata.clabe` y `metadata.bankCode`, pero no dice explícitamente si corresponden a la cuenta que paga. La primera prueba real de $1 debe confirmarlo. Si Pey manda ceros (como en el sandbox) o no manda el dato, la app no genera huellas ni alertas, y todo lo demás sigue igual.

![Alerta antifraude: la misma cuenta con otro celular](docs/antifraude-cuenta.png)

| Integrante: acuerdo y verificación del QR | Organizadora: puntualidad, garantías y bitácora |
| --- | --- |
| ![Acuerdo y verificación del QR](docs/confianza-movil.png) | ![Puntualidad, garantías y bitácora](docs/confianza-organizadora.png) |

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
| Cubrir un atraso con la garantía | `/tanda/[id]` → Integrantes | Usa la garantía del integrante para cubrir su cuota atrasada más antigua. Una sola vez por integrante. |
| Ver la puntualidad | `/tanda/[id]` e invitación | Porcentaje de cuotas a tiempo, garantía y acuerdo de cada integrante; al invitar, el historial de ese celular. |
| Bitácora | `/tanda/[id]` | Registro encadenado de todo lo que pasó en la tanda, con su estado de integridad. |
| Comprobantes de la tanda | `/tanda/[id]` | De cada cuota, garantía y entrega de bolsa (C1, C2… y "Comprobante de entrega"). |
| Alertas antifraude | `/tanda/[id]` y `/tandas` | Cuenta de un familiar o cuenta ya usada con otro celular, con el historial ligado. Autorizar (con nota) o rechazar. |

### Para cada integrante

| Función | Dónde | Detalle |
| --- | --- | --- |
| Entrar | `/entrar` | Celular y código de 6 dígitos por SMS. Sin contraseñas. El código dura 5 minutos y permite 5 intentos. |
| Unirse a una tanda | Enlace de invitación (`/unirse/[id]`) | Confirma su celular, escribe su nombre y entra. Si ya no hay cupo, queda en lista de espera. |
| Mis tandas | `/mis-tandas` | Cuánto y cuándo recibe, su próxima cuota y fecha límite, avance y atrasos. |
| Aceptar el acuerdo | `/tanda/[id]` | Antes de su primer pago, lee y acepta el acuerdo de su lugar. Queda guardado con fecha y huella. |
| Pagar su cuota | `/tanda/[id]` → Tu lugar | "Pagar desde mi banco" (solicitud CoDi al celular) o "Mostrar QR". Primero la garantía, después las cuotas en orden. La pantalla dice qué debe mostrar su banco antes de confirmar. |
| Mis comprobantes | `/tanda/[id]` → Tu lugar | Comprobante de cada cuota que pagó, para guardar o imprimir. |
| Ver la tanda | `/tanda/[id]` | La rotación y el avance de todos, sin teléfonos ni datos de pago de los demás. |
| Salir de la tanda | `/tanda/[id]` → Tu lugar | Se le devuelve lo que ya pagó y su lugar pasa a la lista de espera. |

### Cobros para el tianguis y la tienda

| Función | Dónde | Detalle |
| --- | --- | --- |
| Modo tianguis | `/cobrar` | Teclado grande: monto, tipo de venta con un toque y **Cobrar**. QR en pantalla o solicitud al celular del cliente; recuerda el puesto y muestra el total del día. |
| Comprobante del cobro | Después de cobrar y en cada venta | Folio, datos de CoDi y Pey, evidencia y huella. "Guardar PDF o imprimir" y "Compartir". |
| Imprimir corte del día | `/cobros` | El corte del día listo para imprimir o guardar como PDF. |
| Pedir calificación | Después de cobrar | QR para que el cliente califique la compra; "Siguiente cliente" para seguir vendiendo. |
| QR de mi puesto | `/cobrar` | El vendedor lo muestra para que los compradores revisen sus calificaciones antes de comprar. |
| Calificar (comprador) | `/calificar/[venta]` | Sin cuenta: estrellas y comentario opcional; solo con el enlace de una compra pagada. |
| Perfil público del puesto | `/puesto/[id]` | Promedio, distribución de estrellas, ventas cobradas con CoDi y comentarios verificados. |
| Nuevo cobro detallado | `/cobros` | Qué se vendió, monto, vendedor y puesto. |
| Cobrar | `/cobros/[id]` | QR en pantalla o solicitud CoDi al celular del cliente, con cuenta regresiva. |
| Corte del día | `/cobros` | Lo cobrado, lo pendiente y el total, por fecha, más los pagos dobles por devolver. |

### Reglas que aplica la aplicación

- **Fechas:** la fecha límite del turno *n* es el primer pago más (*n* − 1) semanas o quincenas. Una cuota pendiente después de esa fecha cuenta como atrasada.
- **Turno completo:** cuando todos los integrantes activos pagaron (o cubrieron con garantía) la cuota de ese turno.
- **Entrega de la bolsa:** en orden, con el turno completo, y solo si quien recibe va al corriente y ya dejó su garantía.
- **Garantía:** se cobra antes que cualquier cuota, cubre un atraso una sola vez y se devuelve al completar las cuotas.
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

- **Organizadora:** entra en `/login` con la contraseña `demo-organizador-2026`. Verás la *Tanda Familia Hernández* (8 personas, $500 por semana, con garantía): turnos 1 y 2 entregados y turno 3 atrasado porque falta Beto, que además trae historial de retrasos de una tanda anterior.
- **Integrante:** entra en `/entrar` con el celular `5555556677` (Lupe), en otra ventana de incógnito. En modo demo el código SMS aparece en pantalla. Lupe todavía no acepta el acuerdo, así que es lo primero que verá.
- Los pagos se confirman con **"Simular pago (demo)"**, que aplica la misma regla de conciliación que el webhook real.
- **Antifraude:** abre *Tanda Abarrotes La Esquina*. "Roberto Ramírez" se registró con otro celular, pero pagó su garantía desde la misma cuenta que Beto, quien en la *Tanda Navidad 2025* recibió la bolsa y dejó de pagar. En la *Tanda Familia Hernández*, Paco pagó una cuota desde la cuenta de un familiar. Al pagar una cuota en la demo, el enlace "simular que paga desde la cuenta de un familiar" genera la alerta en vivo.
- **Modo tianguis:** entra como organizadora y abre `/cobrar`; elige el *Puesto Doña Mary*, que ya trae 17 calificaciones verificadas. Al cobrar, aparece el QR para que el cliente califique.

### Probarla e instalarla en tu celular

Para instalar la app hace falta un enlace HTTPS. Con un túnel gratuito se abre la demo de tu computadora desde el celular:

```bash
# Terminal 1: crea el túnel y copia la URL https://….trycloudflare.com que aparece
npx cloudflared tunnel --url http://localhost:3000

# Terminal 2: arranca la demo con esa URL
npm run demo -- --publico https://xxxx.trycloudflare.com
```

Abre esa URL en el celular, entra y toca **Instalar** (Android) o Compartir → **Agregar a inicio** (iPhone). Usa la misma URL también en la computadora. Este modo solo funciona con pagos simulados: con Pey real o en producción la app se niega a arrancar.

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
- **App instalable (PWA):** `src/app/manifest.ts`, íconos para Android (incluido el adaptable) e iPhone, pantalla completa y aviso de instalación (`beforeinstallprompt` en Android, instrucciones en iPhone).
- **Datos:** PostgreSQL transaccional (`DATABASE_URL`, `migrations/001_init.sql`) con restricciones únicas para teléfono por tanda, intentos de cobro y webhooks. Para la demo local, un archivo JSON con bloqueo.
- **Cobros en tres fases:** se reserva el intento dentro de la transacción, se llama a Pey fuera del bloqueo y se confirma en otra transacción. Así no hay cargos duplicados ni bloqueos largos.
- **Una sola regla de conciliación** (`src/lib/payments.ts`) para el webhook, la verificación contra Pey y el simulador de la demo.
- **Reglas de la tanda** en `src/lib/db.ts`: fechas, atrasos, rotación, lista de espera, reembolsos, entregas, acuerdo, puntualidad y estado.
- **Bitácora** en `src/lib/audit.ts`: cadena SHA-256 escrita en la misma transacción que cada cambio.
- **Antifraude** en `src/lib/accounts.ts`: huella HMAC de la cuenta que paga, alertas y celulares ligados por cuenta.
- **Calificaciones** en `src/lib/ratings.ts`: enlace firmado por venta pagada y resumen público del puesto.
- **Comprobantes** en `src/lib/receipts.ts`: se crean en la misma transacción que el pago, con huella SHA-256 y enlace firmado.

```
src/
  app/            pantallas (/, /entrar, /mis-tandas, /tanda/[id], /tandas, /cobrar, /cobros…), API (/api/…) y manifest de la app
  components/     encabezado, barra inferior, aviso de instalación, logotipo, acceso por SMS y pantalla de cobro CoDi
  lib/            Pey, conciliación, reglas de la tanda, autenticación, base de datos
migrations/       esquema de PostgreSQL
scripts-*.mjs     demo local y pruebas de punta a punta
```

## Seguridad

- Sesiones separadas para organizadora (contraseña) e integrante (código SMS guardado como hash, 5 minutos, 5 intentos). Invitaciones guardadas como hash, de un solo uso y ligadas a un celular.
- Webhook con firma Standard Webhooks, ventana de 5 minutos y verificación de cuenta, importe, referencia y concepto.
- Cookies `__Host-`, CSP con nonce, origen verificado en cada cambio, límites de intentos y de tamaño de las peticiones.
- Configuración fail-closed: en producción la aplicación no arranca sin HTTPS, PostgreSQL, credenciales de Pey y proxy de confianza.
- Auditoría de seguridad del 12 de diciembre de 2026 (revisión propia más una revisión independiente): se corrigieron, con prueba automática, la CSP que en `next start` bloqueaba el JavaScript de páginas prerenderizadas, la entrega de bolsa a quien entra de la lista de espera sin pagar sus reposiciones, el reembolso doble de la cuota cubierta con garantía, datos de cuenta visibles para otros integrantes en la bitácora y valores de ejemplo aceptados como secretos de producción. También se agregaron HSTS en producción, tope diario de códigos SMS por teléfono guardado en la base, una calificación por cuenta y puesto cada 30 días, poda del estado en PostgreSQL y acciones de CI fijadas por commit.
- Límites conocidos: la bitácora y los comprobantes detectan cambios hechos fuera de la aplicación, pero quien administra el servidor y la base podría recalcular la cadena o quitar las últimas entradas; el siguiente paso es anclar la huella más reciente fuera del sistema (por ejemplo, enviarla a los integrantes). Los límites por IP viven en memoria por instancia. La demo pública muestra el código SMS en pantalla y usa datos ficticios.
- Las respuestas nunca incluyen teléfonos completos ni referencias internas de pago; la bitácora tampoco guarda teléfonos. De las cuentas bancarias solo se guarda una huella HMAC, el banco y los últimos 4 dígitos.

## Pruebas

```bash
npm run lint
npm run build
npm test
```

127 verificaciones de punta a punta: cobros, idempotencia, pagos dobles, webhook con el formato exacto de la documentación de Pey (`datePaid` en segundos, `codiQrId`, prefijo `(dev)` del sandbox), código SMS, invitaciones, acuerdo digital, garantía, reglas de entrega, bitácora (incluida una alterada a propósito, que se detecta), huella de cuenta y alertas antifraude (incluido un webhook real con la misma CLABE desde dos celulares), calificaciones verificadas (enlace firmado, una por compra, sin pagar no se califica), comprobantes (integridad, acceso, enlace firmado y clave de rastreo del aviso real de Pey), permisos entre integrantes (incluida la bitácora sin datos de cuenta de otros), rotación, salida con reposición y reembolso, entrega de la bolsa bloqueada a quien entra de la lista de espera sin pagar sus reposiciones, app instalable (manifest e íconos) y configuración fail-closed, incluido el modo de demo pública. Corren en GitHub Actions en cada cambio. El adaptador de PostgreSQL también se probó contra PostgreSQL 16.

## Pasar a producción

1. **PostgreSQL:** crear la base, definir `DATABASE_URL` y `DATABASE_SSL=1`, y aplicar `migrations/001_init.sql`.
2. **Pey:** `PEY_MOCK=0`, `PEY_API_KEY`, `PEY_API_KEY_ID` y `PEY_WEBHOOK_SECRET`; registrar `https://<tu-dominio>/api/webhooks/pey` y hacer una prueba de $1.
3. **Secretos propios:** `AZTLAN_ADMIN_PASSWORD` (20+ caracteres) y `AZTLAN_SESSION_SECRET` (32+) generados para ti; la aplicación rechaza los valores de la demo y de `.env.example`.
4. **Hosting HTTPS** detrás de un proxy, con `APP_URL` y `AZTLAN_TRUST_PROXY=1` (más `AZTLAN_PROXY_HOPS` si hay varios proxies).
5. **SMS:** `AZTLAN_OTP_DELIVERY=webhook` con `AZTLAN_OTP_WEBHOOK_URL` y `AZTLAN_OTP_WEBHOOK_SECRET`. La aplicación manda `{ phone, code }` firmado con HMAC en el encabezado `X-Aztlan-Signature`.

Todas las variables están explicadas en `.env.example`.

---

Documentación de Pey: https://docs.pey.mx
