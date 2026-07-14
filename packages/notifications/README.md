# `@modulos/notifications`

Notificaciones multi-canal (email/SMS/push) **desacopladas del proveedor
concreto**: una interfaz única `enviar(plantilla, destinatario, datos)` con
adaptadores intercambiables. Incluye un adapter de ejemplo para email con la
forma de la API de **Resend**, y la interfaz (`NotificationAdapter`) lista
para agregar SMS (Twilio) o push (FCM/APNs/Expo) sin tocar el núcleo.

Construido **sobre** `@modulos/security-core`, no al lado ni en reemplazo
suyo: la auditoría de cada envío usa el `AuditSink` real de `security-core`
(nunca una reimplementación paralela), y el wrapper opcional para exponer un
envío como Server Action autorizada usa `authedAction()`/`can()` reales.

---

## Instalación

Dentro de este monorepo (`pnpm` workspaces):

```jsonc
// apps/tu-app/package.json
{
  "dependencies": {
    "@modulos/notifications": "workspace:*",
    "@modulos/security-core": "workspace:*",
    "zod": "^4.0.0"
  }
}
```

Si el paquete viviera en otro repo: `"@modulos/notifications": "github:tu-org/notifications#v0.1.0"`.

El **núcleo** (`@modulos/notifications`, entry principal) es deliberadamente
**agnóstico de Next.js**: solo requiere `@modulos/security-core` (para el tipo
`AuditSink`, en runtime cero-costo vía `import type`) y `zod`. Corre igual de
bien en una Server Action, un worker de cola (BullMQ/Inngest/SQS) o un script
de un solo uso. El subpath **`@modulos/notifications/security`** sí requiere
`next`/`server-only` (transitivamente, vía `authedAction()` de
`security-core`) — importalo únicamente si necesitás exponer un envío como
Server Action autorizada por usuario (ver más abajo).

---

## Uso

### 1. Registrar una plantilla

```ts
// src/notificaciones/plantillas.ts
import { registerTemplate } from "@modulos/notifications";
import { z } from "zod";

registerTemplate({
  id: "bienvenida-email",
  channel: "email",
  schema: z.strictObject({ nombre: z.string() }),
  render: (data, ctx) => ({
    subject: `¡Bienvenido, ${data.nombre}!`,
    html: `<p>Hola ${data.nombre}, gracias por sumarte.</p>`,
  }),
});
```

`schema` es `.strict()` (responsabilidad del módulo, igual que
`schemas.create` en `@modulos/crud-kit`): si `datos` trae un campo no
declarado, `enviar()` devuelve `VALIDATION_ERROR` antes de tocar cualquier
adapter.

### 2. Construir el servicio (adapters + auditoría)

```ts
// src/notificaciones/service.ts
import "server-only";
import {
  createNotificationService,
  createResendEmailAdapter,
} from "@modulos/notifications";
import { createSupabaseAuditSink } from "@modulos/security-core/audit";

export const notificationService = createNotificationService({
  adapters: [
    createResendEmailAdapter({ apiKey: process.env.RESEND_API_KEY!, from: "Acme <no-responder@acme.com>" }),
    // createTwilioSmsAdapter(...)  <- mismo patrón, agregar cuando exista
    // createFcmPushAdapter(...)    <- mismo patrón, agregar cuando exista
  ],
  auditSink: createSupabaseAuditSink(), // el sink REAL de security-core
});
```

### 3. Enviar

```ts
// src/notificaciones/actions.ts (o desde un worker de cola, un cron, etc.)
import { notificationService } from "./service";

const resultado = await notificationService.enviar(
  "bienvenida-email",
  { email: usuario.email, userId: usuario.id },
  { nombre: usuario.nombre }
);

if (!resultado.ok) {
  // resultado.error.code: "VALIDATION_ERROR" | "TEMPLATE_NOT_FOUND" |
  //   "ADAPTER_NOT_FOUND" | "RATE_LIMITED" | "ALL_CHANNELS_FAILED" | "INTERNAL_ERROR"
  logServerError("bienvenida-email", resultado.error);
} else {
  // resultado.data: { plantillaId, canal, estado, proveedorId?, intentos, huboFallback }
}
```

### 4. Fallback entre canales

```ts
await notificationService.enviar(
  "recordatorio-push",
  { pushToken: usuario.pushToken, telefono: usuario.telefono },
  { turno: "10:00" },
  { fallback: ["recordatorio-sms"] } // se intenta si "recordatorio-push" agota reintentos
);
```

Cada plantilla de la cadena puede apuntar a un canal y un `schema` de `datos`
distintos — `enviar()` valida `datos` contra el `schema` de CADA plantilla que
efectivamente se intenta, no una sola vez al principio.

### 5. Exponer un envío como Server Action autorizada (opcional)

Solo para el caso en que el DISPARO del envío deba estar gateado por
autorización de usuario (ej. un botón "reenviar comprobante" en la UI):

```ts
// src/notificaciones/reenviar-recibo.action.ts
"use server";
import { createAuthorizedSendAction } from "@modulos/notifications/security";
import { z } from "zod";
import { notificationService } from "./service";

export const reenviarRecibo = createAuthorizedSendAction({
  action: "recibo:reenviar", // debe existir en subject.permissions
  plantillaId: "recibo-email",
  datosSchema: z.strictObject({ facturaId: z.uuid() }),
  destinatarioSchema: z.strictObject({ email: z.string() }),
  service: notificationService,
});
```

`reenviarRecibo` es una Server Action `Result<T>` normal (el `Result`/`ErrorCode`
REAL de `security-core`, no el propio de `notifications` — ver §"Decisiones y
supuestos", punto 3): Origin check → `getUser()` → Zod `.strict()` → `can()` →
`notificationService.enviar()` → auditoría → `Result<EnviarOutput>`.

Para el caso común (notificaciones transaccionales disparadas por lógica de
servidor: "se creó una factura, mandale el email") **no** se usa este wrapper:
se llama a `notificationService.enviar()` directamente, sin pasar por
autorización de usuario (no hay un usuario haciendo clic en nada).

---

## Investigación previa (2025-2026) y decisiones de diseño derivadas

Antes de escribir código se buscaron 2-3 fuentes de buenas prácticas
recientes para este tipo de módulo. Resumen de lo encontrado y cómo influyó
(o no) en el diseño final:

1. **Patrón Strategy/Factory/DI para adapters por canal** (varias fuentes de
   arquitectura de sistemas de notificación, 2025-2026 — ej. guías de diseño
   de sistemas tipo "Design a Notification System"). Confirma el enfoque
   elegido: `NotificationAdapter` como interfaz única, un adapter por canal,
   inyectados por config en `createNotificationService({ adapters: [...] })`
   — es exactamente Strategy + DI, sin necesidad de un Factory adicional
   (con solo 3-4 canales típicos, un `Map<Channel, NotificationAdapter>`
   armado en construcción alcanza; un Factory registrable tipo
   `NotificationSenderFactory` sería sobre-ingeniería para el alcance de
   v0.1 — **contrapunto considerado y descartado**).

2. **Idempotency keys + retry solo en 429/5xx con backoff exponencial**
   (documentación oficial de Resend sobre Idempotency-Keys y su post de
   ingeniería al respecto). Adoptado literalmente: `isRetryableHttpStatus()`
   clasifica 429/5xx como reintentable y cualquier otro 4xx como no
   reintentable; la ventana de idempotencia por defecto (24h) copia
   explícitamente la de Resend, documentada en `EnviarOpts.ttlIdempotenciaMs`.
   **Contrapunto considerado**: delegar la idempotencia ENTERAMENTE al header
   `Idempotency-Key` del proveedor (no deduplicar en el propio paquete). Se
   descartó porque (a) no todos los proveedores lo soportan igual —un futuro
   adapter de SMS/push podría no tenerlo—, y (b) el propio `enviar()` no
   golpea red alguna en el caso deduplicado (ver `estado: "deduplicado"`),
   mientras que depender 100% del proveedor implicaría siempre hacer la
   llamada HTTP y dejar que el proveedor la descarte del lado suyo. Se
   implementaron AMBAS capas: dedupe local primero (evita la llamada de red),
   Idempotency-Key hacia el proveedor después (defensa en profundidad si dos
   procesos corren la misma idempotencyKey en paralelo).

3. **Arquitectura de referencia "producción" para email transaccional en
   Node.js** (guías 2026 sobre APIs de email transaccional): job queue +
   tabla de idempotencia + adapter de proveedor + webhook de bounces/quejas +
   audit log + monitoreo. De esa lista, este paquete cubre **adapter +
   idempotencia + audit log**; deliberadamente **NO** incluye una cola de
   trabajos ni un receptor de webhooks de bounce/complaint — ver
   §"Limitaciones conocidas", punto 1. **Contrapunto considerado**: incluir
   un stub de "job queue" integrado. Se descartó porque acoplaría el paquete
   a una tecnología de cola concreta (BullMQ/SQS/Inngest difieren demasiado
   en API) — la cola es responsabilidad de la app consumidora, que llama a
   `enviar()` desde DENTRO de su propio worker.

Fuentes consultadas (vía búsqueda web, julio 2026): guías de arquitectura de
sistemas de notificación multi-canal (patrones Strategy/Factory/DI), la
documentación oficial de Resend sobre Idempotency-Keys y su post de
ingeniería ("Engineering Idempotency Keys"), y guías 2026 sobre arquitecturas
de producción para email transaccional en Node.js (cola + idempotencia +
adapter + webhooks + audit log).

---

## Decisiones y supuestos

Cada punto donde el enunciado dejaba una decisión abierta, resuelta con la
opción más segura por defecto:

1. **`Result<T>` propio (`src/result.ts`), NO el de `@modulos/security-core`,
   en el núcleo.** Importar el `Result`/`err` real de `security-core` exige
   resolver `@modulos/security-core/actions`, cuyo único bundle (`splitting:
   false`) arrastra `action-wrapper.ts` y con él `next/headers`/
   `next/navigation` a nivel de módulo — incluso para quien solo quería el
   tipo `Result`. Eso rompería el objetivo explícito de que
   `createNotificationService()`/`enviar()` corran también fuera de una app
   Next.js (worker de cola, cron, script). La forma es idéntica a la de
   `security-core` a propósito (mismo shape `{ok,data}`/`{ok:false,error}`)
   para que se reconozca el patrón de inmediato. El ÚNICO lugar donde se
   cruza al `Result`/`ErrorCode` REAL de `security-core` es
   `src/security/authorized-send.ts` (que de todos modos ya requiere `next`
   vía `authedAction`), traduciendo con `toSecurityCoreErrorCode()`.

2. **Auditoría NO opcional, con el `AuditSink` REAL de `security-core`.**
   `NotificationServiceConfig.auditSink` es un campo obligatorio (no
   `?:`), tipado `AuditSink` importado con `import type` de
   `@modulos/security-core/audit` (costo de runtime cero: el tipo se borra en
   compilación, así que el núcleo NO arrastra `@supabase/supabase-js` en
   runtime solo por este import). Cada `enviar()` — éxito, fallback, o fallo
   total — audita **exactamente una vez** (nunca uno por canal intentado),
   con `action: "notification.send"` y `actorId` = `opts.actorId` ?? `"system"`
   (la mayoría de los envíos transaccionales no tienen un `Subject`
   autenticado puntual disparándolos — son lógica de servidor/cron/cola). El
   wrapper `createAuthorizedSendAction` sí tiene un `Subject` real disponible
   y usa `subject.id` por defecto (overrideable con `auditActorId`).

3. **La auditoría del núcleo se `await`ea, a diferencia de `authedAction()`
   (fire-and-forget).** `authedAction()` dispara la auditoría sin esperarla
   porque vive detrás de un límite de latencia de request-response de UI.
   `enviar()` normalmente corre en un worker/cola sin ese límite estricto, así
   que se prioriza no perder una entrada de auditoría por un proceso que
   termina apenas después — un fallo del `auditSink` igual nunca hace fallar
   ni cambia el `Result` del envío (se loguea a `console.error` y se sigue).

4. **La auditoría NUNCA incluye `datos` de la plantilla, y enmascara el
   destinatario.** `datos` puede llevar cualquier información de negocio
   (montos, direcciones, texto libre) y nunca se registra en el audit log.
   `destinatario.email`/`.telefono` se enmascaran (`maskEmail`/`maskPhone` en
   `audit/audit-metadata.ts`); `userId` se deja sin enmascarar (es un
   identificador opaco, no PII directamente legible). `EnviarOpts.metadata`
   (agregado tal cual, sin enmascarar) es responsabilidad del módulo
   consumidor: no meter PII ahí.

5. **Idempotencia con dos capas: dedupe local + `Idempotency-Key` al
   proveedor.** Ver razonamiento en §"Investigación previa", punto 2. La key
   por defecto se deriva determinísticamente
   (`plantillaId:identidad:hash(datos)`, `core/idempotency.ts`), con
   `identidad` = `userId` > `email` > `telefono` > `pushToken` (el primer
   campo disponible, en ese orden). Se le agrega SIEMPRE el id de la
   plantilla como sufijo — así una cadena `push -> sms` nunca deduplica el
   paso `sms` solo porque compartía la misma key base que `push`.

6. **`createInMemoryIdempotencyStore()` (default) es un `Map` de proceso —
   ver también §"Limitaciones conocidas".** Documentado explícitamente como
   NO apto para deploys multi-instancia sin proveer un `IdempotencyStore`
   propio (2 métodos: `get`/`put`) respaldado por Postgres/Redis.

7. **Retry: 3 intentos por defecto, backoff exponencial con "full jitter",
   solo si `NotificationSendError.retryable === true`.** Un adapter decide
   `retryable` (429/5xx del proveedor, timeout/error de red → true; 400/422 de
   validación, 401 de auth, campo de destinatario faltante → false) —
   `isRetryableHttpStatus()` se exporta desde el núcleo para que adapters
   nuevos (SMS/push) no reinventen el mismo criterio. Nunca se reintenta un
   error de programación/config: amplificaría el mismo fallo N veces sin
   ganar nada.

8. **`Channel` es `"email" | "sms" | "push" | (string & {})`, no un enum
   cerrado** — mismo criterio que `ActionRef = string` en `security-core`:
   agregar un canal nuevo (whatsapp, un webhook interno, Slack) nunca requiere
   tocar un tipo compartido, solo escribir el adapter y registrar la
   plantilla con ese `channel`.

9. **Registry de plantillas: un único `Map` singleton, referenciado SOLO
   desde el entry principal (`index.ts`), nunca desde `security/index.ts`.**
   `@modulos/crud-kit` documentó un hallazgo real: dos entry points de tsup
   con `splitting: false` pueden terminar con dos copias independientes de un
   mismo `Map` singleton si ambos lo importan. Acá se evita por diseño: el
   subpath `/security` nunca importa `templates/registry.ts` directamente
   (recibe un `NotificationService` ya construido), así que los dos bundles
   de este paquete no tienen ningún singleton que puedan desincronizar entre
   sí.

10. **`enviar()` no recibe la `TemplateDefinition` inline, solo su `id`
    registrado.** Alternativa considerada: aceptar `enviar(templateDefObj,
    ...)` para no depender de un registro global. Se prefirió el registro
    (como `registerPolicy`/`can()` en `security-core`) porque centraliza
    todas las plantillas de una app en un lugar auditable/listable
    (`listTemplateIds()`), y porque `createAuthorizedSendAction` fija
    `plantillaId` como string en config de servidor — nunca algo que el
    cliente podría inyectar como objeto arbitrario.

11. **`destinatarioSchema` en `createAuthorizedSendAction` se tipa
    `ZodType<Destinatario>` (fijo), no como un segundo parámetro genérico.**
    Simplificación deliberada: como todos los campos de `Destinatario` son
    opcionales, cualquier `z.strictObject({ email: z.string() })` (subconjunto
    más estricto) sigue siendo estructuralmente asignable. La contrapartida
    es que `input.destinatario` dentro del `handler` se ve tipado como
    `Destinatario` completo (todos opcionales) en vez del subconjunto exacto
    declarado por esa Server Action puntual — se aceptó esa pérdida de
    precisión de tipos a cambio de no agregar un segundo parámetro genérico
    a una función que ya tiene uno (`TDatos`).

12. **`fallback` en `createAuthorizedSendAction` es config de servidor, no
    parte del `rawSchema` que valida el input del cliente.** Un cliente
    nunca puede elegir a qué plantillas hacer fallback — sería equivalente a
    dejarlo elegir un "canal alternativo" arbitrario. La cadena de fallback
    la fija el módulo, igual que `sortPresets`/`applyFilter` en
    `@modulos/crud-kit` nunca son elegibles libremente por el cliente.

13. **`zod` fijado en `^4.0.0`, no `"^3 || ^4"`** — mismo razonamiento que
    `@modulos/crud-kit`: `security-core` de este workspace ya exige `zod
    ^4.0.0` como peer, y `z.strictObject` es API de Zod 4.

14. **El adapter de Resend usa `fetch` puro, no el SDK oficial `resend`.**
    Evita atar el paquete a esa librería como dependencia de runtime — el
    contrato real es `NotificationAdapter`, y cualquier proveedor (Resend,
    SendGrid, Twilio, FCM) se integra implementando esa única interfaz sobre
    lo que sea (SDK propio o `fetch`). El SDK oficial de Resend sigue siendo
    perfectamente usable DENTRO de un adapter custom si se prefiere.

15. **`createConsoleAdapter` es solo un ejemplo de referencia para
    desarrollo/tests — nunca para producción.** No valida forma de
    contenido, no simula reintentos ni fallas, y "enviar" ahí nunca implica
    que alguien reciba nada real. Existe únicamente para mostrar qué tan
    chico es implementar `NotificationAdapter` para un canal nuevo (SMS/push)
    antes de conectar un proveedor de verdad.

16. **Runtime Node, no Edge.** `core/idempotency.ts` usa `node:crypto`
    (`createHash`) para derivar la key por defecto — requiere el runtime Node
    de Next.js (`export const runtime = "nodejs"`, el default). No se
    soporta Edge Runtime en esta versión (mismo alcance que
    `@modulos/crud-kit`, que tampoco lo soporta por su propia razón —
    `Buffer` en su paginación por cursor).

17. **Tras agotar los reintentos, TODO error `retryable === true` se reporta
    como `RATE_LIMITED`, no solo los 429 reales.** En
    `core/notification-service.ts` (`intentarUnaPlantilla`), el `catch` final
    solo tiene dos baldes: `retryable` (código `RATE_LIMITED`) o no-retryable
    (`INTERNAL_ERROR`). Un 503 del proveedor, un timeout de red o un 500
    agotado tras 3 intentos caen en el mismo balde `RATE_LIMITED` que un 429
    real — el código no distingue "el proveedor me está limitando" de "el
    proveedor está caído"/"la red falló", aunque el adapter de Resend sí
    conserva el `status` HTTP real en `NotificationSendError.cause`. Se aceptó
    esta simplificación para v0.1 (2 códigos en vez de 3-4 más granulares como
    `UPSTREAM_UNAVAILABLE`/`NETWORK_ERROR`) porque ampliar el enum
    `NotificationErrorCode` obliga a tocar el `switch` exhaustivo de
    `toSecurityCoreErrorCode()` en `security/authorized-send.ts` y el
    vocabulario expuesto en el README — un cambio de API que se prefirió no
    hacer sin poder correr `tsc`/tests reales para verificarlo. Si un
    consumidor necesita distinguir estos casos, puede inspeccionar
    `error.cause` en un adapter propio antes de que `withRetry` relance, o
    tratar `RATE_LIMITED` de este paquete como "agotó reintentos de una falla
    transitoria" en sentido amplio, no como "429 confirmado".

18. **Correr los tests requiere el monorepo instalado.** Los tests de
    `tests/security/authorized-send.test.ts` y de `core/notification-service.test.ts`
    importan `@modulos/security-core` (raíz, `/audit`, `/testing`) vía
    resolución de workspace (`workspace:*`) y mockean `next/headers`/
    `next/navigation` exactamente como la propia suite de `security-core`.
    Este build no ejecutó `pnpm install` ni `pnpm build` (instrucción
    explícita de la tarea): para correr `pnpm --filter @modulos/notifications
    test` hace falta primero `pnpm install` en la raíz del monorepo y
    `pnpm --filter @modulos/security-core build` (o que `security-core` quede
    resoluble vía su `dist/` ya buildeado). Los tests que NO tocan
    `@modulos/security-core` (registry, retry, idempotencia, audit-metadata,
    adapter de Resend) no dependen de ese paso — son lógica pura, sin
    resolución de workspace.

---

## Limitaciones conocidas

1. **No incluye cola de trabajos ni reintentos persistentes entre reinicios
   del proceso.** `withRetry()` reintenta DENTRO de una misma invocación de
   `enviar()`; si el proceso muere a mitad de esos reintentos, no hay
   recuperación automática al reiniciar. Para notificaciones que deban
   sobrevivir un restart, la app consumidora debe llamar a `enviar()` desde
   dentro de un worker de una cola real (BullMQ/SQS/Inngest) con sus propios
   reintentos a nivel de job — este paquete es deliberadamente agnóstico de
   esa capa (ver §"Investigación previa", punto 3).

2. **`createInMemoryIdempotencyStore()` no es apto para múltiples instancias
   del proceso.** Es un `Map` en memoria: dos instancias de una app
   (distintas lambdas/pods) no comparten estado. Proveer un
   `IdempotencyStore` propio (interfaz de 2 métodos) respaldado por
   Postgres/Redis para producción multi-instancia.

3. **No hay receptor de webhooks de bounce/complaint/delivery.** El paquete
   sabe si la LLAMADA al proveedor tuvo éxito (`status: "sent" | "queued"`),
   no si el email/SMS/push efectivamente llegó a destino ni si rebotó. Un
   sistema de supresión de destinatarios que rebotan (suppression list)
   queda fuera de este alcance — es responsabilidad de la app consumidora
   conectar los webhooks del proveedor concreto.

4. **Un solo adapter por canal.** No hay "adapter primario + adapter
   secundario del MISMO canal" (ej. dos proveedores de email en paralelo o en
   fallback entre sí). El mecanismo de fallback existente es entre
   PLANTILLAS (potencialmente de canales distintos), no entre dos proveedores
   del mismo canal. Si se necesita eso, es una `TemplateDefinition` adicional
   apuntando al mismo `channel` con otro `id`, usada como paso de la cadena
   `fallback` — funciona, pero es un poco indirecto.

5. **`createResendEmailAdapter` no implementa adjuntos, CC/BCC, ni
   programación de envío (`scheduledAt`)** — cubre el caso común (asunto +
   html/text a un destinatario). Extender el adapter (o escribir uno nuevo)
   para esos casos es responsabilidad del módulo consumidor.

6. **No se corrió `pnpm install` ni `pnpm build`/`pnpm test` como parte de
   esta entrega** (instrucción explícita de la tarea). El código no fue
   verificado con un compilador TypeScript real ni con Vitest ejecutándose de
   verdad — se revisó manualmente contra las reglas de `tsconfig.json`
   (`strict`, `noUncheckedIndexedAccess`, etc.) y contra el código real de
   `@modulos/security-core`/`@modulos/crud-kit` ya presentes en este
   monorepo, pero un `pnpm install && pnpm --filter @modulos/notifications
   build && pnpm --filter @modulos/notifications test` sigue siendo el paso
   de verificación pendiente antes de considerar el paquete listo para
   consumirse.

---

## Estructura

```
packages/notifications/
├── package.json
├── tsconfig.json / tsup.config.ts / vitest.config.ts / eslint.config.mjs
├── src/
│   ├── index.ts                    # barrel público (núcleo, Next-agnóstico)
│   ├── types.ts                    # Channel, Destinatario, EnviarOpts, EnviarOutput
│   ├── result.ts                   # Result<T>/ok/err propios (ver Decisiones, punto 1)
│   ├── templates/
│   │   ├── types.ts                # TemplateDefinition, RenderedContent (email/sms/push)
│   │   └── registry.ts             # registerTemplate/getTemplate (singleton, ver punto 9)
│   ├── adapters/
│   │   ├── types.ts                # NotificationAdapter, NotificationSendError
│   │   ├── resend-email-adapter.ts # adapter de ejemplo, canal "email"
│   │   └── console-adapter.ts      # adapter de ejemplo dev/test, cualquier canal
│   ├── core/
│   │   ├── retry.ts                # backoff exponencial + withRetry (lógica pura)
│   │   ├── idempotency.ts          # IdempotencyStore, key determinística (lógica pura)
│   │   └── notification-service.ts # createNotificationService (el orquestador)
│   ├── audit/
│   │   └── audit-metadata.ts       # masking de PII para el audit log (lógica pura)
│   └── security/
│       ├── index.ts                # subpath @modulos/notifications/security
│       └── authorized-send.ts      # createAuthorizedSendAction (usa authedAction real)
└── tests/
    ├── templates/registry.test.ts
    ├── core/{retry,idempotency,notification-service}.test.ts
    ├── audit/audit-metadata.test.ts
    ├── adapters/resend-email-adapter.test.ts
    ├── security/authorized-send.test.ts
    └── fixtures/fake-adapter.ts    # adapter in-memory con guion de respuestas
```
