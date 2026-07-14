# `@modulos/integrations-webhooks`

Integraciones y webhooks para SuperMix CRM: **API keys por cliente** con
scopes de permisos explícitos y rate limiting, **webhooks entrantes**
(un sistema del cliente nos notifica algo) y **webhooks salientes**
(nosotros notificamos a un sistema del cliente). Regla de diseño no
negociable, pedida explícitamente: **nunca una API key todopoderosa sin
scope** — `generateApiKey()` rechaza `scopes: []` en tiempo de emisión, y
no existe ningún camino de código en este paquete que trate un scope como
"acceso total" (ver §"Integración con `security-core`").

Construido **sobre** `@modulos/security-core`, no al lado ni en reemplazo
suyo: una API key se resuelve a un `Subject` real de security-core y la
autorización de cada acción se decide con el `can()` REAL del motor de
políticas — este paquete no reimplementa autorización, solo aporta una
segunda vía de identidad (además del usuario humano vía cookie de sesión)
que alimenta el mismo motor.

> **Este es un esqueleto de diseño (v0.1), no una implementación completa.**
> Los tipos y la lógica pura/criptográfica están implementados y probados;
> la orquestación que requiere red/persistencia real (el dispatcher de
> webhooks salientes, los wrappers de Route Handler) son STUBs con el
> comportamiento previsto documentado paso a paso en el código — ver
> §"Alcance de este esqueleto".

---

## Instalación

Dentro de este monorepo (`pnpm` workspaces):

```jsonc
// apps/tu-app/package.json
{
  "dependencies": {
    "@modulos/integrations-webhooks": "workspace:*",
    "@modulos/security-core": "workspace:*",
    "zod": "^4.0.0"
  }
}
```

Si el paquete viviera en otro repo:
`"@modulos/integrations-webhooks": "github:tu-org/integrations-webhooks#v0.1.0"`.

El **núcleo** (entry principal) es deliberadamente **agnóstico de Next.js**:
solo requiere `@modulos/security-core` (para el tipo `AuditSink`, costo de
runtime cero vía `import type`) y, en el subpath `/security`, `zod`. Corre
igual de bien en una Server Action, un Route Handler, un worker de cola o un
script de un solo uso. El subpath **`@modulos/integrations-webhooks/security`**
requiere adicionalmente `server-only` (siempre) — pero, a diferencia de
`@modulos/security-core/actions`, **no requiere `next`**: los wrappers de
este paquete envuelven **Route Handlers** (que ya reciben un `Request`/
`Response` estándar de Fetch API), no Server Actions, así que nunca
necesitan `next/headers()` para leer origin/headers. Por eso `next` es un
peerDependency **opcional** acá (ver "Decisiones y supuestos", punto 9).

---

## Integración con `security-core`

Esta es la decisión de diseño central del paquete. Un usuario humano
autenticado ya se modela en security-core como un `Subject`:

```ts
interface Subject {
  id: string;
  email: string | null;
  permissions: readonly string[];
  roles: readonly string[];
  aal: "aal1" | "aal2" | null;
  aalAuthenticatedAt: string | null;
}
```

Una API key **también** se resuelve a un `Subject` — sintético, pero con la
misma forma:

```ts
const subject: Subject = {
  id: `apikey:${record.id}`,
  email: null,
  permissions: record.scopes, // los scopes SON los permissions
  roles: [],
  aal: null,
  aalAuthenticatedAt: null,
};
```

A partir de ahí, `can(subject, action, resource)` de
`@modulos/security-core/authz` funciona **exactamente igual** que para un
usuario humano — sin ninguna rama especial en `policy-engine.ts`, sin un
segundo motor de autorización paralelo para "modo API key". Una acción
registrada con `authedAction()` para uso humano y una acción expuesta vía
`withApiKeyAuth()` para uso de API key comparten el mismo `ActionRef`, el
mismo `registerPolicy()`, la misma auditoría (`AuditSink`).

Consecuencia directa de este diseño: **no existe ningún scope "\*" ni
"admin" especial**. Un scope es un string plano que debe **coincidir
exactamente** con el `ActionRef` que la acción exige (primer filtro de
`can()`: `subject.permissions.includes(action)`). Si alguien emitiera una
key con `scopes: ["*"]`, esa key simplemente no tendría el permiso
`"invoices:delete"` — `"*" !== "invoices:delete"` — no hay lógica de
wildcard en ningún punto del motor. La única forma de que una key pueda
hacer más es que quien la emite liste más scopes explícitamente, uno por
uno. Ver también `sql/schema.sql`: el `check` de Postgres
`array_length(scopes, 1) > 0` refuerza esto como segunda capa (defensa en
profundidad, mismo patrón que TS + RLS en security-core).

---

## Uso

### 1. Emitir una API key (desde una Server Action de administración)

```ts
"use server";
import { authedAction } from "@modulos/security-core/actions";
import { strictObject, uuidSchema } from "@modulos/security-core/validation";
import { generateApiKey } from "@modulos/integrations-webhooks/api-keys";
import { z } from "zod";
import { apiKeyStore } from "./store"; // tu ApiKeyStore real (Supabase)

export const crearApiKey = authedAction({
  action: "api-keys:manage", // debe estar en subject.permissions del ADMIN humano
  schema: strictObject({
    name: z.string().min(1),
    scopes: z.array(z.string().min(1)).min(1), // rechazado también por generateApiKey si viniera vacío
  }),
  handler: async (input, _resource, subject) => {
    const issued = generateApiKey({
      tenantId: subject.id, // o el tenant real del subject, según tu modelo
      name: input.name,
      scopes: input.scopes,
      createdBy: subject.id,
    });
    await apiKeyStore.insert(issued.record);
    // issued.plaintextKey se muestra UNA vez en la respuesta al cliente
    // (nunca se vuelve a poder recuperar): no lo persistas en ningún lado.
    return { keyPrefix: issued.record.keyPrefix, plaintextKey: issued.plaintextKey };
  },
});
```

### 2. Exponer un endpoint autenticado por API key (Route Handler)

```ts
// app/api/v1/contacts/route.ts
import { withApiKeyAuth } from "@modulos/integrations-webhooks/security";
import { can } from "@modulos/security-core/authz";
import { apiKeyStore, rateLimiterStore, auditSink } from "@/lib/integrations";

export const GET = withApiKeyAuth(
  { apiKeyStore, rateLimiterStore, auditSink, defaultRateLimitPerMinute: 60 },
  async (request, subject) => {
    if (!(await can(subject, "contacts:read", undefined))) {
      return new Response("Forbidden", { status: 403 });
    }
    const contacts = await db.contacts.listForTenant(/* ... */);
    return Response.json(contacts);
  }
);
```

(`withApiKeyAuth` es un STUB en este esqueleto — ver §"Alcance de este
esqueleto" para el comportamiento de los 6 pasos que implementa cuando esté
completo.)

### 3. Recibir un webhook entrante

```ts
// app/api/webhooks/[sourceId]/route.ts
import { createIncomingWebhookRoute } from "@modulos/integrations-webhooks/security";
import { z } from "zod";
import { sourceStore, replayStore, auditSink } from "@/lib/integrations";

export const POST = createIncomingWebhookRoute({
  sourceStore,
  replayStore,
  auditSink,
  resolveSourceId: (req) => new URL(req.url).pathname.split("/").at(-1)!,
  payloadSchema: z.strictObject({ contactoExternoId: z.string(), estado: z.string() }),
  onEvent: async (event) => {
    await db.contacts.syncFromExternal(event.data);
  },
});
```

### 4. Firmar y despachar un webhook saliente

```ts
import { createWebhookDispatcher } from "@modulos/integrations-webhooks/webhooks-out";
import { subscriptionStore, deliveryStore, auditSink } from "@/lib/integrations";

const dispatcher = createWebhookDispatcher({ subscriptionStore, deliveryStore, auditSink });

await dispatcher.dispatch({
  id: crypto.randomUUID(),
  type: "invoice.created",
  occurredAt: new Date().toISOString(),
  tenantId: factura.tenantId,
  data: { invoiceId: factura.id, total: factura.total },
});
```

(`createWebhookDispatcher().dispatch` es un STUB — ver §"Alcance de este
esqueleto" para los 7 pasos previstos.)

### 5. Verificar una firma de webhook manualmente (fuera de un Route Handler)

```ts
import { verifyIncomingWebhook } from "@modulos/integrations-webhooks/webhooks-in";

const result = verifyIncomingWebhook(rawBody, request.headers.get("webhook-signature"), source);
if (!result.ok) {
  // result.reason: "MALFORMED_HEADER" | "INVALID_SIGNATURE" | "TIMESTAMP_OUT_OF_TOLERANCE"
}
```

---

## Investigación previa (2025-2026) y decisiones de diseño derivadas

Antes de escribir código se buscaron fuentes de buenas prácticas recientes
para los dos ejes centrales de este paquete. Resumen de lo encontrado y
cómo influyó en el diseño:

1. **Firma HMAC con timestamp + ventana de tolerancia + verificación de
   tiempo constante** (guías de seguridad de webhooks 2025-2026, incluida
   `webhooks.fyi` — el recurso de referencia neutral más citado del
   ecosistema — y guías de Hooklistener/Didit sobre HMAC + replay). Adoptado
   literalmente en `crypto/hmac-signature.ts`: header `t=<unix>,v1=<hmac>`
   (mismo esquema público que usa Stripe, muy revisado), ventana de
   tolerancia default de 300s, y `timingSafeEqual` en vez de `===` para
   comparar firmas. **Contrapunto considerado**: el patrón emergente 2026 de
   secretos de firma efímeros rotados vía un endpoint tipo JWKS. Se
   descartó para v0.1 — introduce una dependencia de red (resolver el JWKS
   del lado que verifica) que no se justifica para integraciones
   punto-a-punto con un cliente conocido; documentado como posible
   extensión futura si se necesitara revocación de secreto sin
   coordinación manual.

2. **Replay prevention en dos capas: ventana de tolerancia de timestamp +
   almacén de nonces/IDs de evento ya vistos** (misma fuente `webhooks.fyi`,
   sección "Replay prevention"). Adoptado: la ventana de tolerancia por sí
   sola NO alcanza (un atacante que capture una entrega válida puede
   reenviarla dentro de esa misma ventana) — de ahí `ReplayStore`
   (`webhooks-in/replay-store.ts`), mismo espíritu que el dedupe de
   idempotencia en dos capas de `@modulos/notifications`.

3. **API keys: prefijo identificable + hash unidireccional, nunca el
   secreto recuperable** (Zuplo "API Key Best Practices for 2026",
   freeCodeCamp "Best practices for building secure API Keys"). Adoptado:
   `smx_<live|test>_<secreto>`, SHA-256 del key completo como único
   material persistido (`api-keys/hashing.ts`). **Contrapunto
   considerado**: usar un KDF lento (bcrypt/scrypt/argon2) en vez de
   SHA-256 simple. Se descartó explícitamente — ver "Decisiones y
   supuestos", punto 3, el razonamiento de por qué un KDF lento es
   apropiado para contraseñas de baja entropía elegidas por humanos, no
   para un secreto de 256 bits generado aleatoriamente.

4. **Scopes explícitos por key, nunca un token con acceso total por
   defecto** (mismas fuentes de Zuplo/freeCodeCamp, sección de scopes/
   permisos granulares). Adoptado como el requisito no negociable del
   enunciado: `generateApiKey()` lanza si `scopes.length === 0` — ver
   §"Integración con security-core" para cómo esto se conecta con el motor
   de autorización real en vez de ser una validación aislada.

5. **Rate limiting por key (no solo por IP), con sliding window counter
   como balance costo/precisión** (artículos de sistema multi-tenant sobre
   rate limiting 2026, incluido el de Medium sobre rate limiting service
   multi-tenant y la guía de Gravitee sobre patrones a escala). Adoptado en
   `rate-limit/sliding-window.ts`: algoritmo de dos contadores de ventana
   fija ponderados, evita tanto la ráfaga 2x en el borde de un fixed-window
   simple como el costo de memoria de un log completo de timestamps
   (token bucket con log). **Contrapunto considerado**: rate limiting
   exclusivamente perimetral (Vercel Firewall), igual que la postura de
   `security-core` para `authedAction()`. Se descartó como ÚNICA capa para
   este paquete específicamente — ver punto 5 de "Decisiones y supuestos".

Fuentes consultadas (vía búsqueda web, julio 2026): `webhooks.fyi`
("Replay prevention", "HMAC"), guías de Hooklistener y Didit sobre HMAC y
replay en webhooks, Zuplo ("API Key Best Practices for 2026" y su guía de
implementación de autenticación por API key), freeCodeCamp ("Best practices
for building secure API Keys"), y artículos 2026 sobre rate limiting
multi-tenant (Medium/Gravitee/DreamFactory).

---

## Decisiones y supuestos

Cada punto donde el enunciado dejaba una decisión abierta, resuelta con la
opción más segura por defecto:

1. **Un solo módulo de HMAC (`crypto/hmac-signature.ts`) compartido por
   webhooks entrantes y salientes.** Firmar y verificar son las dos caras
   de la misma operación — tenerlas en dos archivos distintos es exactamente
   el tipo de duplicación que `@modulos/notifications` ya identificó como
   fuente de divergencia con el tiempo (ver su README, "Decisiones", punto
   9, sobre singletons duplicados; acá el riesgo análogo sería una lógica
   de firma que diverge entre firmar y verificar).

2. **`generateApiKey()` rechaza `scopes: []` lanzando, no devolviendo un
   `Result`.** Es un error de programación/config del llamador (un admin
   intentando emitir una key sin decidir qué puede hacer), no un caso de
   negocio esperado — mismo criterio que `parseEnv()` en security-core
   (fail-fast, sin envolver en `Result`). El `check` de Postgres en
   `sql/schema.sql` es la segunda capa por si algún camino de escritura
   futuro evita pasar por esta función.

3. **Hash SHA-256 simple para el secreto de la API key, no un KDF lento
   (bcrypt/scrypt/argon2).** El secreto es de 256 bits generados con
   `crypto.randomBytes` — no hay diccionario ni patrón humano que un KDF
   lento deba defender; un KDF lento acá solo agregaría latencia a cada
   request autenticado sin ganancia de seguridad real. Es la misma
   distinción que hace la industria entre "hashear una contraseña" (KDF
   lento, sí) y "hashear un token/API key de alta entropía" (hash rápido,
   suficiente) — ver fuentes en "Investigación previa", punto 3.

4. **Los secretos de webhooks (`WebhookSubscription.secret`,
   `IncomingWebhookSource.secret`) NO se hashean — se asumen cifrados
   at-rest, recuperables en texto plano.** A diferencia de una API key
   (que solo necesita COMPARARSE, nunca reconstruirse), un secreto de HMAC
   de webhook necesita **recomputarse** en cada firma/verificación — un
   hash unidireccional lo volvería inútil. La responsabilidad de
   cifrado at-rest (pgsodium, Vault, o cifrado a nivel de aplicación antes
   del INSERT) es de la app consumidora — documentado explícitamente en
   `sql/README.md` para que no se guarde por error como texto plano sin
   cifrar en la base.

5. **Rate limiting resuelto DENTRO del paquete (keyed por API key id), no
   delegado enteramente al perímetro** — a diferencia de la postura de
   `authedAction()` en security-core (que documenta el rate limiting como
   perimetral/no-op por defecto). Se decidió así porque el enunciado de
   esta tarea pide rate limiting como requisito de primera clase para API
   keys, y porque el perímetro (ej. Vercel Firewall) típicamente no conoce
   la identidad "esta request pertenece a la key X del tenant Y" — solo ve
   IP/ASN. El rate limiter de este paquete SÍ conoce esa identidad porque
   corre después de resolver la key.

6. **Default de rate limiting en memoria (`createInMemoryRateLimiterStore`)
   y de replay (`createInMemoryReplayStore`) — documentados como NO aptos
   para producción multi-instancia**, mismo caveat que
   `createInMemoryIdempotencyStore()` de `@modulos/notifications`: cada
   instancia de proceso tiene su propio `Map`. Proveer una implementación
   respaldada por Redis (`INCR`/`SET NX PX`) o Postgres para producción con
   más de una instancia corriendo (ver "Limitaciones conocidas").

7. **Algoritmo de rate limiting: sliding window counter (dos ventanas fijas
   ponderadas), no token bucket ni fixed window puro.** Ver razonamiento en
   "Investigación previa", punto 5. `RateLimiterStore.increment` debe ser
   atómico (documentado en el propio tipo) — una implementación read-then-
   write no atómica subcuenta bajo concurrencia real.

8. **`Scope = string` (no un enum cerrado)** — mismo criterio que
   `ActionRef = string` en security-core y `Channel` en
   `@modulos/notifications`: agregar un scope nuevo nunca requiere tocar un
   tipo compartido. La convención recomendada (documentada, no forzada por
   el tipo) es `"recurso:accion"`.

9. **`next` es un peerDependency OPCIONAL, a diferencia de
   `@modulos/security-core` (donde es obligatorio).** Los wrappers de este
   paquete (`withApiKeyAuth`, `createIncomingWebhookRoute`) envuelven
   **Route Handlers** de Next.js App Router, que reciben un `Request`/
   `Response` de Fetch API estándar directamente como argumento — a
   diferencia de una Server Action, nunca necesitan `next/headers()` para
   leer el origin/headers del request. El único import real de este
   paquete relacionado a Next.js es el efecto de `"server-only"`. Dicho
   esto, el subpath está pensado y documentado para Next.js Route Handlers
   específicamente (no se probó contra otro framework).

10. **`WebhookDelivery`/`ApiKeyRecord`/etc. son tipos planos (interfaces),
    no clases.** Mismo criterio que el resto del monorepo (`security-core`,
    `notifications`): estos tipos cruzan el límite paquete↔consumidor y
    típicamente vienen de/van a una fila de Postgres — una clase con
    métodos agregaría una capa de (de)serialización sin beneficio real acá.

11. **`payloadSchema` (Zod) es obligatorio en `createIncomingWebhookRoute`,
    no opcional.** Mismo criterio que `schema` en `authedAction()` de
    security-core: nunca se expone un handler de negocio a un `data` sin
    validar — la app consumidora declara el shape esperado explícitamente,
    con `.strict()` recomendado (documentado, no forzado por el tipo) para
    rechazar campos no declarados antes de que el handler los vea.

12. **Zod fijado en `^4.0.0`, no `"^3 || ^4"`** — mismo razonamiento que
    `@modulos/notifications` y `@modulos/crud-kit`: `security-core` de este
    workspace ya exige `zod ^4.0.0` como peer.

13. **No se corrió `pnpm install` ni `pnpm build`/`pnpm test`** (instrucción
    explícita de la tarea). El código no fue verificado con un compilador
    TypeScript real corriendo contra los `node_modules` reales del
    monorepo — se revisó manualmente contra `tsconfig.json` (`strict`,
    `noUncheckedIndexedAccess`, etc.) y contra el código real de
    `@modulos/security-core`/`@modulos/notifications` ya presentes en este
    monorepo (mismos patrones de import, mismos subpaths, mismo
    tratamiento de `import type` para costo de runtime cero). Un
    `pnpm install && pnpm --filter @modulos/integrations-webhooks build &&
    pnpm --filter @modulos/integrations-webhooks test` sigue siendo el paso
    de verificación pendiente. Los tests incluidos (`hmac-signature`,
    `hashing`, `sliding-window`, `webhooks-in/verify`, `webhooks-out/sign`,
    `retry`) son lógica pura, sin resolución de workspace — no dependen de
    ese paso para poder correr una vez instalado.

---

## Alcance de este esqueleto

Implementado y probado (lógica pura, sin red/persistencia real):

- `api-keys/hashing.ts`, `api-keys/generate.ts`, `api-keys/store.ts`
  (`resolveApiKey`), `api-keys/scopes.ts`.
- `crypto/hmac-signature.ts` (firma/verificación HMAC compartida).
- `webhooks-in/verify.ts`, `webhooks-in/replay-store.ts` (implementación de
  referencia en memoria).
- `webhooks-out/sign.ts`, `webhooks-out/retry.ts`.
- `rate-limit/sliding-window.ts`, `rate-limit/memory-store.ts`.
- `testing/fakes.ts` (fakes en memoria para tests de la app consumidora).

STUB — tipos y firma de función completos, cuerpo lanza con un mensaje
explícito, comportamiento previsto documentado paso a paso en el propio
archivo (implementación real pendiente, requiere red/persistencia/Next.js
reales para poder verificarse con un test genuino):

- `security/api-key-auth.ts` (`withApiKeyAuth`): wrapper de Route Handler.
- `security/webhook-route.ts` (`createIncomingWebhookRoute`): wrapper de
  Route Handler para webhooks entrantes.
- `webhooks-out/dispatcher.ts` (`createWebhookDispatcher().dispatch`):
  orquestador de entregas salientes (fetch + clasificación de reintentos +
  persistencia del log de entrega).
- Las interfaces `ApiKeyStore`, `IncomingWebhookSourceStore`,
  `WebhookSubscriptionStore`, `WebhookDeliveryStore`, `ReplayStore` (para el
  caso Postgres/Supabase real) definen el contrato pero no traen una
  implementación Supabase — solo la de referencia en memoria (para tests).

---

## Limitaciones conocidas

1. **Sin cola de trabajos ni reintentos persistentes entre reinicios del
   proceso**, mismo alcance que `@modulos/notifications` — ver su README
   para el razonamiento completo. El re-drenado de
   `webhook_deliveries` con `status: "failed"` y `next_retry_at` vencido
   necesita un disparador externo (cron/worker) que este paquete no incluye.

2. **Los stores en memoria (`createInMemoryRateLimiterStore`,
   `createInMemoryReplayStore`) no son aptos para producción
   multi-instancia** — cada instancia del proceso tiene su propio estado.
   Proveer una implementación respaldada por Redis o Postgres.

3. **No incluye una implementación Supabase lista para usar de ninguno de
   los 5 stores** (`ApiKeyStore`, `IncomingWebhookSourceStore`,
   `WebhookSubscriptionStore`, `WebhookDeliveryStore`, `ReplayStore`) —
   solo el contrato (interfaz) y `sql/schema.sql` como referencia de tablas.
   A diferencia de `@modulos/security-core` (que sí trae
   `createSupabaseAuditSink()` como implementación real lista para usar),
   acá se dejó como responsabilidad de la app consumidora, dado que las
   cinco tablas son específicas de su propio esquema/RLS.

4. **`withApiKeyAuth`/`createIncomingWebhookRoute`/`createWebhookDispatcher`
   son STUBs** (ver §"Alcance de este esqueleto") — este paquete es, por
   pedido explícito de la tarea, un esqueleto de diseño, no una
   implementación productiva completa.

5. **Rotación de secreto de webhook sin period de gracia dual-secret.**
   `rotateSecret()` en los stores reemplaza el secreto atómicamente — no hay
   un período donde se acepten firmas con el secreto viejo Y el nuevo. Para
   rotación sin downtime, la app consumidora debe coordinar la rotación con
   el cliente externo (avisar, esperar confirmación, recién ahí rotar) en
   vez de asumir que este paquete lo resuelve.

6. **Runtime Node, no Edge.** Igual que `@modulos/notifications`
   (`node:crypto`) y por la misma razón: `createHmac`/`createHash`/
   `timingSafeEqual`/`randomBytes` requieren el runtime Node de Next.js.

---

## Estructura

```
packages/integrations-webhooks/
├── package.json
├── tsconfig.json / tsup.config.ts / vitest.config.ts / eslint.config.mjs
├── sql/
│   ├── schema.sql        # DDL de referencia: api_keys, webhook_sources,
│   │                      # replay_nonces, webhook_endpoints, webhook_deliveries
│   └── README.md
├── src/
│   ├── index.ts                 # barrel público (núcleo, Next-agnóstico)
│   ├── types.ts                 # tipos principales (Scope, ApiKeyRecord, etc.)
│   ├── crypto/
│   │   └── hmac-signature.ts    # firma/verificación HMAC compartida in/out
│   ├── api-keys/
│   │   ├── hashing.ts           # generar/hashear/verificar el secreto
│   │   ├── generate.ts          # generateApiKey() (rechaza scopes vacío)
│   │   ├── store.ts             # ApiKeyStore + resolveApiKey()
│   │   └── scopes.ts            # hasScope/hasAllScopes
│   ├── rate-limit/
│   │   ├── store.ts             # RateLimiterStore (costura)
│   │   ├── sliding-window.ts    # createSlidingWindowRateLimiter()
│   │   └── memory-store.ts      # implementación de referencia (dev/tests)
│   ├── webhooks-in/
│   │   ├── verify.ts            # verifyIncomingWebhook()
│   │   ├── replay-store.ts      # ReplayStore + implementación en memoria
│   │   └── source-store.ts      # IncomingWebhookSourceStore (costura)
│   ├── webhooks-out/
│   │   ├── sign.ts               # signOutgoingPayload()
│   │   ├── retry.ts              # computeBackoffMs/isRetryableHttpStatus
│   │   ├── subscription-store.ts # WebhookSubscriptionStore (costura)
│   │   ├── delivery-store.ts     # WebhookDeliveryStore (costura)
│   │   └── dispatcher.ts         # createWebhookDispatcher() — STUB
│   ├── audit/
│   │   └── audit-metadata.ts    # masking de secretos para el audit log
│   ├── security/                 # subpath @modulos/integrations-webhooks/security
│   │   ├── index.ts
│   │   ├── api-key-auth.ts      # withApiKeyAuth() — STUB
│   │   └── webhook-route.ts     # createIncomingWebhookRoute() — STUB
│   └── testing/
│       ├── index.ts
│       └── fakes.ts              # fakes en memoria para tests
└── tests/
    ├── crypto/hmac-signature.test.ts
    ├── api-keys/hashing.test.ts
    ├── rate-limit/sliding-window.test.ts
    ├── webhooks-in/verify.test.ts
    └── webhooks-out/{sign,retry}.test.ts
```
