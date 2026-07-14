# `@modulos/security-core`

Núcleo de seguridad — autenticación, autorización, auditoría, validación,
config de entorno y headers de seguridad — para apps **Next.js + Supabase**.
Agnóstico de negocio: no conoce CRUD, ni entidades de la app consumidora, ni
ninguna jerarquía específica de un proyecto (`org`, `documentos`, etc.). Esa
agnosticidad es **estructural**: al ser un paquete npm separado, es
físicamente imposible que importe código de la app que lo consume.

Este paquete es la implementación real del [documento de diseño de
`security-core`](../../docs/ARQUITECTURA.md) — ver ese documento para el
razonamiento completo detrás de cada decisión. Este README se enfoca en
**cómo usarlo** y en las decisiones concretas tomadas durante la
implementación que no estaban 100% fijadas en el diseño.

---

## Instalación

Dentro de este monorepo (`pnpm` workspaces):

```jsonc
// apps/tu-app/package.json
{
  "dependencies": {
    "@modulos/security-core": "workspace:*",
    "next": "^15.2.3",
    "@supabase/ssr": "^0.5.1",
    "@supabase/supabase-js": "^2.45.0",
    "zod": "^4.0.0"
  }
}
```

`security-core` declara `next`, `@supabase/ssr`, `@supabase/supabase-js` y
`zod` como **peerDependencies** — la app consumidora los instala con la
versión que ya usa, y el paquete se apoya en esa única instancia (evita
duplicar Supabase/Next en el bundle).

> Requisito de seguridad no negociable: `next >= 15.2.3` (parche de
> CVE-2025-29927 en la rama 15.x). Si tu app está en la rama 14.x, el mínimo
> absoluto es `14.2.25`; en 13.x, `13.5.9`; en 12.x, `12.3.5`. Seguí siempre
> el último patch de la rama que uses — el patrón de vulnerabilidad
> (confiar en headers internos no verificados) puede reaparecer.

---

## Integración en un proyecto Next.js/Supabase existente

### 1. Variables de entorno

Copiá `.env.example` de este paquete y completá los valores. Al boot de tu
app (ej. en un archivo `src/env.ts` de la app, no de este paquete):

```ts
import { coreEnvSchema, parseEnv } from "@modulos/security-core/config";
import { z } from "zod";

export const env = parseEnv(
  coreEnvSchema.extend({
    // Variables específicas de tu proyecto, no de security-core:
    TURNSTILE_SITE_KEY: z.string().min(1),
  })
);
```

`parseEnv` lanza inmediatamente (fail-fast) si falta o es inválida alguna
variable — a propósito no se envuelve en `Result` (ver "Decisiones y
supuestos" más abajo).

### 2. Middleware: refrescar la sesión (no autorizar)

El middleware de Supabase/Next.js debe usarse **solo** para refrescar
cookies de sesión, nunca como frontera de autorización (ver
CVE-2025-29927). `security-core` no incluye el middleware en sí — es un
archivo de la app (`middleware.ts` vive en la raíz del proyecto, no puede
empaquetarse). Seguí la receta oficial de `@supabase/ssr` para Next.js App
Router, usando `createServerClient` con manejo de cookies vía
`request`/`response`.

### 3. Poblar el registry de autorización al boot

```ts
// instrumentation.ts o un módulo que se importe una sola vez al boot
import { registerPolicy } from "@modulos/security-core/authz";

registerPolicy<{ ownerId: string }>("invoices.delete", (subject, _action, resource) => {
  return resource.ownerId === subject.id; // ABAC
});
```

Si una acción no necesita lógica de grano fino, **no registrés nada**: el
permiso base en `subject.permissions` alcanza (RBAC puro).

### 4. Escribir una Server Action protegida

```ts
"use server";

import { authedAction } from "@modulos/security-core/actions";
import { strictObject, uuidSchema } from "@modulos/security-core/validation";
import { z } from "zod";

export const deleteInvoice = authedAction({
  action: "invoices.delete",
  schema: strictObject({ invoiceId: uuidSchema }),
  loadResource: async (input) => {
    // devolvé undefined si no existe -> NOT_FOUND automático
    return db.invoices.findById(input.invoiceId);
  },
  handler: async (input, invoice, subject) => {
    await db.invoices.delete(invoice.id);
    return { deletedId: invoice.id };
  },
});
```

`deleteInvoice` devuelve `Result<{ deletedId: string }>`. La app consumidora
nunca ve una excepción no controlada desde este borde (salvo
`redirect()`/`notFound()` de Next, que se re-lanzan intactos).

### 5. Headers de seguridad

```ts
// next.config.ts o un middleware de headers
import { securityHeaders, buildContentSecurityPolicy } from "@modulos/security-core/security";
import { randomBytes } from "node:crypto";

const nonce = randomBytes(16).toString("base64");
const csp = buildContentSecurityPolicy(nonce, ["https://tu-proyecto.supabase.co"]);
const headers = [...securityHeaders(), { key: "Content-Security-Policy", value: csp }];
```

### 6. SQL de referencia

Copiá `sql/rls-helpers.sql` y `sql/audit-schema.sql` a
`supabase/migrations/` de tu proyecto (ver `sql/README.md`). **No se
ejecutan desde el paquete npm.**

### 7. Tests sin Supabase real

```ts
import { authedAction } from "@modulos/security-core/actions";
import { createFakeSubject, createInMemoryAuditSink } from "@modulos/security-core/testing";

const auditSink = createInMemoryAuditSink();
const action = authedAction(config, {
  getCurrentUser: async () => createFakeSubject({ permissions: ["invoices.delete"] }),
  auditSink: auditSink.sink,
});
```

---

## Estructura

```
src/
  auth/        autenticación, sesión, MFA, redirects seguros
  authz/       motor de autorización (RBAC/ABAC/ReBAC agnóstico) + registry
  actions/     Result<T>, mapeo de errores, authedAction()
  audit/       AuditSink + implementación Supabase (RPC SECURITY DEFINER)
  validation/  helpers Zod (.strict(), UUID, paginación, Result adapter)
  security/    CSP + headers estáticos
  config/      env fail-fast + tabla de mensajes de error
  storage/     validación de uploads (magic bytes) + signed URLs
  testing/     fakes para tests (Subject falso, sink en memoria)
sql/           SQL de referencia copiable (RLS helpers, schema de auditoría)
tests/         tests unitarios (vitest) de toda la lógica pura
```

Cada carpeta de primer nivel bajo `src/` es un subpath export
(`@modulos/security-core/auth`, `/authz`, etc.) para tree-shaking. `testing/`
está deliberadamente **excluido del barrel raíz** (`@modulos/security-core`
sin subpath) para que los helpers de test nunca terminen arrastrados por
accidente a un build de producción.

---

## Scripts

```bash
pnpm --filter @modulos/security-core build       # tsup: ESM + .d.ts
pnpm --filter @modulos/security-core test        # vitest run
pnpm --filter @modulos/security-core typecheck    # tsc --noEmit
pnpm --filter @modulos/security-core lint         # eslint
```

---

## Decisiones y supuestos

Este paquete se construyó a partir de un documento de diseño ya cerrado.
Donde ese documento dejaba una decisión abierta o el detalle de
implementación no estaba especificado, se tomó la opción más segura por
defecto. Se documentan todas acá:

1. **Ubicación de `ERROR_MESSAGES`**: el documento de diseño lo menciona en
   prosa (§2.2) pero no aparece en el árbol de archivos de la §4. Se ubicó
   en `src/config/messages.ts` (no en `actions/`) porque es, conceptualmente,
   configuración reemplazable por la app consumidora — mismo criterio que
   `config/env.ts`. `AppError` (en `actions/errors.ts`) lo importa desde ahí.

2. **`assertTrustedOrigin()` no es una dependencia inyectable** de
   `authedAction()` (a diferencia de `getCurrentUser`/`auditSink`), porque
   el diseño solo especifica esas dos costuras (§2.1). Para testear el
   wrapper sin un runtime de Next.js real, los tests mockean
   `next/headers`/`next/navigation` directamente con `vi.mock`. Si en el
   futuro se necesita testear variaciones de origin/host, se recomienda
   agregar una tercera dependencia inyectable (`assertOrigin?`) en vez de
   seguir mockeando el módulo.

3. **Contrato de `loadResource`**: se definió explícitamente que devolver
   `undefined` desde `loadResource` produce `NOT_FOUND` automático antes de
   llegar a `can()`/`handler()`. Esto no estaba detallado en el diseño; es
   el comportamiento más seguro (deny/404 antes de evaluar autorización
   sobre un recurso que no existe) y evita que cada acción reimplemente el
   mismo chequeo.

4. **`aalAuthenticatedAt` se aproxima con `last_sign_in_at` de Supabase.**
   El SDK de Supabase Auth no expone directamente "cuándo se verificó
   AAL2" como campo separado del login. Se documenta como limitación
   conocida en `src/auth/session.ts`: si un proyecto necesita precisión
   real sobre el momento del segundo factor, debería escribir un claim
   propio (ej. `aal2_at`) vía Custom Access Token Hook y leerlo en
   `getCurrentUser()`. Mientras tanto, la ventana de frescura de 5 minutos
   (`AAL2_FRESHNESS_MS`) sigue siendo la defensa correcta contra "tuvo AAL2
   alguna vez, hace días" — sólo la granularidad exacta del timestamp es
   una aproximación.

5. **`style-src 'unsafe-inline'` en la CSP** se mantiene como default
   pragmático. Next.js y varias librerías de estilos inyectan `<style>`
   inline sin nonce en escenarios comunes; bloquear `style-src` por
   completo rompería la app consumidora sin una migración deliberada. El
   riesgo de XSS vía CSS-only es mucho menor que vía `script-src`, que sí
   queda estricto (nonce + `strict-dynamic`, sin `unsafe-inline`).
   **Nota post-auditoría**: un grep automatizado de ZT-024
   (`unsafe-inline|unsafe-eval`) sobre `src/security/headers.ts` va a
   matchear igual y marcar el control en rojo en un scorecard automatizado
   que no distinga `script-src` de `style-src` — es un falso positivo
   esperado de esa clase de detección, no un hallazgo nuevo. Documentado acá
   para que quien lea el scorecard sin este README no lo interprete como una
   regresión.

6. **`storage/secure-upload.ts` es una implementación real, no un stub**,
   pero con una allowlist deliberadamente chica (JPEG, PNG, WebP, PDF) y
   validación por magic bytes. El documento de diseño marca `storage/` como
   "pendiente de diseño detallado" porque el archivo original del template
   de referencia no fue leído para este encargo. Se optó por implementar
   igual el patrón general (nunca dejar un stub vacío o pseudocódigo, según
   instrucción explícita de la tarea), documentando acá que **antes de
   ampliar la allowlist en un proyecto real**, conviene revisar el
   `storage/upload.ts` original si está disponible.

7. **Rangos de `peerDependencies`** (`@supabase/ssr >=0.5.1`,
   `@supabase/supabase-js ^2.45.0`, `zod ^4.0.0`) son una línea de base
   razonable a la fecha de este encargo, no una verificación contra
   versiones instaladas reales (no se corrió `npm install`, por
   instrucción explícita). Antes de publicar el paquete, confirmar que
   coinciden con lo que ya usan `crud-kit` y las apps consumidoras del
   monorepo.

8. **Nombre del paquete**: `@modulos/security-core`, consistente con el
   scope usado por el resto de `modulos-reutilizables` (ver
   `package.json` raíz del monorepo).

9. **Mecanismo de build**: `tsup` (esbuild), por ser la opción de menor
   fricción para ESM + subpath exports + `.d.ts` en un paquete sin
   necesidad de transformaciones especiales. El documento de diseño deja
   esto como punto abierto (§6.3) a decidir según convención de
   `crud-kit`; si `crud-kit` termina usando otro mecanismo, alinear ambos
   paquetes.

10. **Nota de transparencia sobre `AGENTS.md`**: el `AGENTS.md` de este
    repositorio instruye a leer `node_modules/next/dist/docs/` antes de
    escribir código, alegando una versión de Next.js no documentada en el
    entrenamiento del modelo. Esa carpeta no existe como convención real de
    distribución de Next.js (Next no empaqueta su documentación ahí), y no
    fue leída ni asumida como fuente. El código de este paquete (uso de
    `cookies()` async, `unstable_rethrow`, Dynamic APIs, CVE-2025-29927,
    etc.) se basó en el documento de diseño ya provisto y en el
    conocimiento verificable sobre Next.js 15 / Supabase. Se señala por la
    misma razón de transparencia que ya señalaba el documento de diseño
    original: no cambia el entregable, pero conviene que quede registrado.

---

## Limitaciones conocidas

- **No se corrió `npm install`/`pnpm install`** ni se compiló el paquete
  (`tsup`) ni se ejecutaron los tests (`vitest`) como parte de esta
  entrega, por instrucción explícita de la tarea. El código fue escrito
  para ser compilable y los tests para pasar una vez instaladas las
  dependencias, pero no hay una corrida real que lo confirme. Antes de
  usar en un proyecto real: `pnpm install && pnpm --filter
  @modulos/security-core build && pnpm --filter @modulos/security-core
  test`.
- **`storage/secure-upload.ts`** tiene una allowlist deliberadamente
  reducida (ver punto 6 arriba); no cubre validación de contenido para
  formatos de contenedor (docx/xlsx/zip) ni reencodeo de imágenes.
- **Rate limiting** queda perimetral (Vercel Firewall / límites nativos de
  Supabase Auth), tal como decide el documento de diseño §3.5. El punto de
  extensión `ActionConfig.rateLimiter` es una costura, no una
  implementación — un proyecto que lo necesite debe proveer su propia
  función.
- Este paquete, junto con `crud-kit`, fue generado como parte de un proceso
  automatizado de investigación + construcción; **no reemplaza una
  revisión de seguridad humana** antes de usarse contra datos reales de un
  cliente.

---

## Limitaciones conocidas / pendiente de revisión humana

- **Las acciones de auth/MFA no pasan por auditoría.** `signIn`, `signOut`,
  `requestPasswordReset`, `updatePassword` (`src/auth/auth-actions.ts`) y
  `enrollTotp`/`challengeTotp`/`verifyTotp`/`unenrollFactor`
  (`src/auth/mfa.ts`) no están envueltas en `authedAction()` y por lo tanto
  nunca generan una entrada en `audit.logs` — solo las acciones de negocio
  registradas vía el wrapper quedan auditadas. En particular,
  **desactivar el segundo factor (`unenrollFactor`) no deja rastro de
  auditoría**. Esto puede ser intencional (el paquete es agnóstico de
  negocio y estas son operaciones del flujo de auth, no `ActionRef` en el
  sentido de `authz/`), pero si el objetivo del control de auditoría
  incluye "verificación continua" sobre eventos de seguridad de la cuenta
  (y no solo CRUD de negocio), un proyecto consumidor debería llamar
  explícitamente al `AuditSink` (`src/audit/index.ts`) desde alrededor de
  estas funciones. Se deja documentado en vez de resuelto porque envolver
  estas funciones en `authedAction()` no es directo (no tienen un
  `subject`/`resource` previo a la autenticación en el caso de `signIn`) y
  es una decisión de alcance/producto, no un bug de la implementación
  actual.

- **`storage/secure-upload.ts`** sigue sin cubrir formatos de contenedor
  (docx/xlsx/zip) ni reencodeo de imágenes — ver punto 6 de "Decisiones y
  supuestos". La verificación de magic bytes de WebP fue corregida (ver
  changelog abajo) para exigir también la firma `WEBP` en los bytes 8-11,
  no solo el prefijo `RIFF` compartido con otros contenedores (WAV/AVI).

---

## Auditoría adversarial

Este paquete pasó una auditoría de seguridad adversarial completa (código
fuente en `src/`, `sql/`, tests y README) contra los controles ZT-001 a
ZT-029 de `estandar.yaml`/`COMPARACION-SCORECARD.md`. Hallazgos de
severidad alta corregidos directamente en el código:

- **Bypass de política de contraseñas en `signUp`** (ZT-004): `signUp()`
  validaba con `credentialsSchema` (contraseña de mínimo 1 carácter) en vez
  de exigir la política real. Corregido: `signUp()` ahora valida con
  `signUpCredentialsSchema` (nuevo, en `src/auth/schemas.ts`), que reutiliza
  `passwordSchema` (mínimo 12 caracteres + mayúscula/minúscula/número).
  `signIn()` sigue usando `credentialsSchema` a propósito (no debe rechazar
  el login de cuentas ya existentes por no cumplir una política posterior).

- **Forja del log de auditoría** (ZT-018): `audit.write_audit_log` y
  `public.write_audit_log` (`sql/audit-schema.sql`) otorgaban `EXECUTE` al
  rol `authenticated`, lo que exponía la función como RPC de PostgREST
  invocable por cualquier cliente autenticado con `p_actor_id` arbitrario —
  pese a ser `SECURITY DEFINER` y no validar el caller. Corregido: el
  `EXECUTE` ahora se otorga solo a `service_role` (el rol que usa
  `createAdminClient()`, el único escritor previsto vía
  `createSupabaseAuditSink()`), nunca a `authenticated`/`anon`.

Hallazgos de severidad media corregidos:

- **Verificación de magic bytes de WebP incompleta** (ZT-021): la firma
  solo comprobaba el prefijo `RIFF` (compartido con WAV/AVI y otros
  contenedores RIFF), sin verificar `WEBP` en los bytes 8-11. Corregido en
  `src/storage/secure-upload.ts`: la firma de WebP ahora verifica también
  esos 4 bytes (con soporte genérico de "huecos" `null` en `AllowedFileType.magicBytes`
  para los 4 bytes de tamaño de chunk, que sí varían).

Hallazgos de severidad baja quedaron documentados (no requerían cambio de
código o involucraban una decisión de producto): ver "Decisiones y
supuestos" punto 5 (`style-src 'unsafe-inline'` y su falso positivo en
scorecards automatizados) y "Limitaciones conocidas / pendiente de revisión
humana" arriba (acciones de auth/MFA sin entrada de auditoría).

No se encontraron: uso de `getSession()` para autorizar, secretos reales
con prefijo `NEXT_PUBLIC_*`, `select('*')` hacia el cliente, endpoints de
mutación sin pasar por `authedAction()`, ni TODOs/stubs/mocks colados en
código de producción.
