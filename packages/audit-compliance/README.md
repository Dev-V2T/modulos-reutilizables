# `@modulos/audit-compliance`

Compliance y privacidad: **retención de datos**, **gestión de consentimientos**
(opt-in/opt-out de comunicaciones) y **exportación/borrado de datos
personales** (derecho al olvido / DSAR). Construido **sobre**
`@modulos/security-core`, no al lado ni en reemplazo suyo: cada operación
sensible se audita con el `AuditSink` REAL de `security-core` (nunca una
reimplementación paralela del log de auditoría), y los wrappers opcionales
para exponer estas operaciones como Server Actions usan `authedAction()`/
`can()` reales.

---

## Instalación

Dentro de este monorepo (`pnpm` workspaces):

```jsonc
// apps/tu-app/package.json
{
  "dependencies": {
    "@modulos/audit-compliance": "workspace:*",
    "@modulos/security-core": "workspace:*",
    "zod": "^4.0.0"
  }
}
```

Si el paquete viviera en otro repo: `"@modulos/audit-compliance": "github:tu-org/audit-compliance#v0.1.0"`.

El **núcleo** (`@modulos/audit-compliance`, entry principal) es deliberadamente
**agnóstico de Next.js**: no importa `next` en ningún punto de su grafo. Corre
igual de bien en una Server Action, un worker/cron (para el barrido de
retención) o un script de un solo uso. El subpath
**`@modulos/audit-compliance/security`** sí requiere `next`/`server-only`
(transitivamente, vía `authedAction()` de `security-core`) — importalo
únicamente si necesitás exponer alguna de estas operaciones como Server Action
autorizada por usuario.

---

## Uso

### 1. Consentimientos (opt-in/opt-out de comunicaciones)

```ts
// src/compliance/consent.ts
import "server-only";
import { createConsentService, createInMemoryConsentStore } from "@modulos/audit-compliance";
import { createSupabaseAuditSink } from "@modulos/security-core/audit";

// En producción: implementar ConsentStore sobre tu tabla real
// (3 métodos: get/listBySubject/upsert). createInMemoryConsentStore()
// es solo referencia para tests/prototipado (ver "Limitaciones conocidas").
export const consentService = createConsentService({
  store: createInMemoryConsentStore(),
  auditSink: createSupabaseAuditSink(), // el sink REAL de security-core
});
```

Antes de enviar una comunicación de marketing (nunca para transaccionales,
ver "Decisiones y supuestos" punto 1):

```ts
import { consentService } from "./compliance/consent";

const puedeRecibir = await consentService.isGranted(usuario.id, "marketing_email", "email");
if (puedeRecibir) {
  await notificationService.enviar("newsletter-mensual", { email: usuario.email }, { ... });
}
```

Exponer el cambio de preferencia como Server Action self-service:

```ts
// src/compliance/consent-actions.ts
"use server";
import { createSelfConsentAction } from "@modulos/audit-compliance/security";
import { consentService } from "./consent";

export const cambiarPreferenciaComunicaciones = createSelfConsentAction({
  action: "consent:self:set", // permiso que cualquier usuario autenticado tiene
  service: consentService,
});
```

```ts
const resultado = await cambiarPreferenciaComunicaciones({
  purpose: "marketing_email",
  channel: "email",
  status: "revoked",
});
```

### 2. Retención de datos

```ts
// src/compliance/retention.ts
import { registerRetentionPolicy, runRetentionSweep } from "@modulos/audit-compliance";
import { createSupabaseAuditSink } from "@modulos/security-core/audit";

registerRetentionPolicy({
  resourceType: "support_tickets",
  retentionMs: 365 * 24 * 60 * 60 * 1000, // 1 año
  onExpire: "delete",
});

// Invocar desde un cron (ej. Vercel Cron, pg_cron, un job de Inngest/BullMQ) —
// este paquete NO incluye scheduler propio.
export async function barrerTicketsVencidos() {
  return runRetentionSweep("support_tickets", {
    fetchDueCandidates: async (policy) => {
      // Pre-filtro grueso en la propia query (más eficiente que traer TODO
      // a memoria); este paquete revalida la regla exacta igual.
      const { data } = await supabaseAdmin
        .from("support_tickets")
        .select("id, closed_at, legal_hold")
        .lt("closed_at", new Date(Date.now() - policy.retentionMs).toISOString());
      return (data ?? []).map((row) => ({
        id: row.id,
        resourceType: "support_tickets",
        referenceDate: row.closed_at,
        legalHold: row.legal_hold,
      }));
    },
    applyExpiration: async (record) => {
      await supabaseAdmin.from("support_tickets").delete().eq("id", record.id);
    },
    auditSink: createSupabaseAuditSink(),
  });
}
```

### 3. Exportación de datos personales (derecho de acceso / DSAR)

```ts
// src/compliance/gdpr.ts
import "server-only";
import { createSelfDataExportAction, createAdminDataExportAction } from "@modulos/audit-compliance/security";
import { createSupabaseAuditSink } from "@modulos/security-core/audit";
import type { ExportableResource } from "@modulos/audit-compliance";

const resources: ExportableResource[] = [
  {
    resourceType: "profile",
    collect: async (subjectId) => {
      const { data } = await supabaseAdmin.from("profiles").select("*").eq("id", subjectId);
      return data ?? [];
    },
  },
  {
    resourceType: "orders",
    collect: async (subjectId) => {
      const { data } = await supabaseAdmin.from("orders").select("*").eq("user_id", subjectId);
      return data ?? [];
    },
  },
];

const exportConfig = { resources, auditSink: createSupabaseAuditSink() };

export const exportarMisDatos = createSelfDataExportAction({
  action: "gdpr:self:export",
  exportConfig,
});

export const exportarDatosDeUsuario = createAdminDataExportAction({
  action: "gdpr:admin:export", // permiso administrativo, NUNCA el mismo que self-service
  exportConfig,
});
```

### 4. Borrado de datos personales (derecho al olvido)

```ts
// src/compliance/gdpr.ts (continuación)
import { createSelfErasureAction, createAdminErasureAction } from "@modulos/audit-compliance/security";
import type { ErasableResource } from "@modulos/audit-compliance";

const erasableResources: ErasableResource[] = [
  {
    resourceType: "profile",
    erase: async (subjectId) => {
      const { count } = await supabaseAdmin.from("profiles").delete({ count: "exact" }).eq("id", subjectId);
      return { affected: count ?? 0 };
    },
  },
  {
    resourceType: "invoices",
    // Facturación: retención fiscal obligatoria (ej. AFIP/normativa local) —
    // se anonimiza en vez de borrar cuando hay legal hold activo.
    hasLegalHold: async (subjectId) => hasActiveFiscalObligation(subjectId),
    erase: async (subjectId) => {
      const { count } = await supabaseAdmin.from("invoices").delete({ count: "exact" }).eq("user_id", subjectId);
      return { affected: count ?? 0 };
    },
    anonymize: async (subjectId) => {
      const { count } = await supabaseAdmin
        .from("invoices")
        .update({ customer_name: null, customer_email: null }, { count: "exact" })
        .eq("user_id", subjectId);
      return { affected: count ?? 0 };
    },
  },
];

const erasureConfig = { resources: erasableResources, auditSink: createSupabaseAuditSink() };

export const olvidarMisDatos = createSelfErasureAction({
  action: "gdpr:self:erase",
  erasureConfig,
});

export const olvidarDatosDeUsuario = createAdminErasureAction({
  action: "gdpr:admin:erase",
  erasureConfig,
});
```

`olvidarMisDatos`/`olvidarDatosDeUsuario` exigen MFA fresco por defecto (ver
"Decisiones y supuestos", punto 6) — el cliente debe manejar el `Result` con
`error.code === "MFA_REQUIRED"` re-dirigiendo a un flujo de step-up antes de
reintentar.

---

## Investigación previa (2025-2026) y decisiones de diseño derivadas

Antes de escribir código se buscaron fuentes de buenas prácticas recientes
para cada uno de los tres subdominios. Resumen de lo encontrado y cómo influyó
(o no) en el diseño final:

1. **Informe EDPB (Coordinated Enforcement Framework 2025, publicado febrero
   2026) sobre implementación del derecho al olvido (Art. 17 GDPR).** El
   hallazgo central: la mayoría de las fallas vienen de arquitecturas sin
   clasificación de datos ni "etiquetas de borrado automatizado", y de la
   ausencia de un procedimiento explícito para legal holds/backups. Esto
   confirmó dos decisiones centrales del diseño: (a) `ErasableResource`
   exige declarar explícitamente `hasLegalHold`/`anonymize` por origen — no
   hay un "borrar todo" ciego; (b) el resultado de cada `erasePersonalData()`
   se audita completo (qué pasó en CADA origen), no solo un booleano de
   éxito/fallo. **Contrapunto considerado y descartado**: incluir en este
   paquete una capa de "clasificación automática de datos" (escanear un
   esquema de DB y detectar qué columnas son PII). Se descartó por alcance:
   es un problema de introspección de esquema específico de cada motor de
   base de datos, y este paquete es deliberadamente agnóstico de storage —
   la app consumidora ya sabe qué es PII en su propio dominio al declarar
   cada `ExportableResource`/`ErasableResource`.

2. **Guías de consent management 2025 (arquitecturas de CMP, "consent
   receipt", simetría opt-in/opt-out).** Confirma: (a) cada cambio de
   consentimiento debe quedar auditado con su origen (self-service/admin) y,
   idealmente, la versión de política vigente (`policyVersion`) — adoptado
   en `ConsentRecord`; (b) semántica deny-by-default: ausencia de registro
   nunca se interpreta como opt-in. **Contrapunto considerado y descartado**:
   construir un Consent Management Platform completo (banners, detección de
   jurisdicción, sincronización en tiempo real entre sistemas de terceros,
   UI). Fuera de alcance deliberado — este paquete es la capa de **backend**
   (persistencia + auditoría + gate de autorización); el banner/UI de
   preferencias es responsabilidad de la app consumidora, que llama a
   `consentService.setConsent()`/`isGranted()`.

3. **Guías 2026 de automatización de retención de datos (TTL/purge jobs:
   Databricks Auto-TTL, TTL índices de Mongo, cron nocturno + tabla de
   control en Postgres).** Confirma el patrón adoptado: un job PROGRAMADO
   (cron), no un barrido on-demand; cada corrida se audita con conteos
   (evaluados/purgados/conservados/errores), nunca fila por fila. **Contrapunto
   considerado y descartado**: implementar el TTL a nivel de motor (ej. una
   función que genere `pg_cron` + SQL de DELETE automáticamente). Se
   descartó porque ataría el paquete a Postgres/pg_cron concretamente — la
   forma elegida (`fetchDueCandidates`/`applyExpiration` como callbacks
   inyectados) deja que la app consumidora use lo que ya tenga (pg_cron,
   Vercel Cron, Inngest, un Edge Function con Supabase) sin que este paquete
   conozca ese detalle, a cambio de que la app consumidora escriba esos dos
   callbacks — la misma opción de diseño que `NotificationAdapter` en
   `@modulos/notifications`.

Fuentes consultadas (vía búsqueda web, julio 2026): el informe del EDPB sobre
la Coordinated Enforcement Action 2025 de derecho al olvido (publicado
febrero 2026) y cobertura relacionada (ReedSmith, McCann FitzGerald,
CADE Project); guías 2025 de arquitectura de consent management y "consent
receipts" (Ethyca, Usercentrics, Captain Compliance); guías 2026 de
automatización de retención de datos y purge jobs (Databricks Auto-TTL,
Kestra, Secureframe, Comp AI).

---

## Decisiones y supuestos

Cada punto donde el enunciado dejaba una decisión abierta, resuelta con la
opción más segura por defecto:

1. **El módulo de consentimiento solo gatea comunicaciones que requieren
   consentimiento explícito (ej. marketing).** Comunicaciones transaccionales
   (recuperación de contraseña, confirmación de compra, avisos de seguridad)
   se consideran, por práctica estándar y por la mayoría de los marcos
   legales (GDPR Art. 6(1)(b)/(f), CAN-SPAM), exentas de este gate — nunca
   deben consultar `isGranted()` antes de enviarse. Es responsabilidad de la
   app consumidora no aplicar la gate de consentimiento a transaccionales.
   Documentado explícitamente porque el enunciado no distinguía ambos casos.

2. **Ausencia de registro de consentimiento = NO otorgado (deny-by-default).**
   Mismo criterio que `can()` de `security-core`: "cualquier ambigüedad se
   resuelve como no". Nunca se asume opt-in implícito para un propósito que
   requiere consentimiento explícito, ni siquiera para un usuario recién
   creado.

3. **`ConsentSource: "implied_legitimate_interest"` existe para dejar
   constancia auditada de una base legal distinta al consentimiento** —no es
   un valor de "consentimiento otorgado por defecto". Se agregó para que un
   equipo de compliance pueda documentar EXPLÍCITAMENTE (vía
   `setConsent(..., source: "implied_legitimate_interest")`) por qué cierta
   comunicación se envía sin depender de `isGranted()`, en vez de simplemente
   no dejar rastro de esa decisión.

4. **Sin `Result<T>` propio en el núcleo — a diferencia de
   `@modulos/notifications`.** Las funciones del núcleo
   (`consentService.setConsent`/`isGranted`, `runRetentionSweep`,
   `exportPersonalData`, `erasePersonalData`) devuelven sus propios tipos de
   resultado simples (`ConsentRecord`, `RetentionSweepResult`,
   `DataExportBundle`, `ErasureResult`) y lanzan excepciones normales ante un
   fallo genuino de infraestructura (ej. `ConsentStore.upsert()` que
   rechaza) — nunca envuelven eso en un `Result` propio. Esto sigue
   literalmente el criterio de `security-core` (`actions/result.ts`:
   "ningún otro módulo debe reimplementar su propio wrapping de Result") en
   vez del de `notifications` (que sí define un `Result` propio porque su
   API pública central, `enviar()`, tiene una taxonomía de error rica
   —`TEMPLATE_NOT_FOUND`, `ALL_CHANNELS_FAILED`, etc.— pensada para ser
   consumida directamente por lógica de servidor). Acá, en cambio, la única
   frontera pensada para input no confiable es `security/` (que sí usa el
   `Result`/`ErrorCode` REAL de `security-core`, vía `authedAction()`); el
   núcleo se invoca típicamente desde código de servidor ya confiable
   (scripts, crons, u otro Server Action que ya maneja sus propias
   excepciones). Se documenta como una diferencia deliberada respecto de
   `notifications`, no un descuido.

5. **La auditoría de consentimiento (`consent.set`) es fire-and-forget; la de
   retención (`retention.sweep`) y las de exportación/borrado
   (`gdpr.export`/`gdpr.erasure`) se esperan (`await`).** Mismo criterio que
   `notifications`: `consentService.setConsent()` puede invocarse desde un
   límite de latencia de request-response de UI (ej. un toggle en el perfil)
   y prioriza no bloquear esa respuesta; `runRetentionSweep`/
   `exportPersonalData`/`erasePersonalData` normalmente corren en un
   cron/worker o ya detrás de un `authedAction()` con MFA (una operación
   inherentemente más lenta), donde perder la entrada de auditoría por un
   proceso que termina apenas después es peor que el costo de esperarla. En
   los tres casos, un fallo del `auditSink` NUNCA hace fallar ni cambia el
   resultado de la operación de negocio — se loguea a `console.error` y se
   sigue.

6. **Las Server Actions de borrado (`createSelfErasureAction`/
   `createAdminErasureAction`) exigen MFA fresco por defecto
   (`requireMfa: true`), incluso en el caso self-service.** Es la única
   operación de todo el paquete donde el default de MFA es `true` en el
   propio flujo del titular — justificado porque el borrado es DESTRUCTIVO E
   IRREVERSIBLE (a diferencia de un cambio de consentimiento, que siempre es
   reversible con otro `setConsent()`, o de un export, que es de solo
   lectura). `createSelfDataExportAction` sí tiene `requireMfa: false` por
   defecto (ver el propio wrapper: exponer los propios datos no amerita el
   mismo nivel de fricción que borrarlos), overrideable si la app consumidora
   incluye datos especialmente sensibles en el export.

7. **`createAdminConsentAction`/`createAdminDataExportAction`/
   `createAdminErasureAction` reciben `subjectId` explícito en el input;
   las variantes `self` NUNCA lo aceptan (usan siempre `subject.id` real).**
   El schema `self` es `.strict()` sin campo `subjectId`: si un caller
   intenta inyectar uno igual, `authedAction()` lo rechaza como
   `VALIDATION_ERROR` antes de llegar al handler (mass-assignment) — no hay
   forma de que un usuario autenticado cambie/exporte/borre datos de un
   tercero a través del endpoint self-service, ni siquiera por error de
   implementación en el cliente. Documentado explícitamente porque el
   enunciado no distinguía "titular actuando sobre sí mismo" de "operador
   actuando sobre un tercero" — se modelaron ambos casos por separado.

8. **`RetentionRecordRef.legalHold` SIEMPRE gana sobre la política de
   retención, sin excepción configurable.** No existe una opción para
   "forzar el borrado ignorando el legal hold" en este paquete — si la app
   consumidora necesita levantar un legal hold, lo hace en su propio storage
   (ej. `UPDATE ... SET legal_hold = false`) ANTES de que el registro vuelva
   a aparecer como candidato en un `fetchDueCandidates()` posterior. Se
   decidió así (en vez de aceptar un flag `force: true`) para que este
   paquete nunca sea el punto desde el que se puede violar una obligación
   legal de conservación con un solo parámetro.

9. **`evaluateRetention()` conserva (no purga) un registro con
   `referenceDate` inválida/no parseable.** Fail-safe, no fail-open: ante la
   duda de "hace cuánto existe este registro", la opción segura por defecto
   es NO borrarlo, nunca asumir que ya venció.

10. **Un error al expirar/borrar UN registro puntual nunca aborta el resto
    del barrido/borrado.** Tanto `runRetentionSweep()` como
    `erasePersonalData()` capturan la excepción de un origen/registro
    puntual y siguen con el resto — un fallo parcial (ej. una fila con una
    FK que impide el DELETE) es preferible a dejar TODOS los demás orígenes
    sin procesar por ese único fallo. El detalle de cada fallo queda en
    `errors`/`outcomes` para que el caller decida cómo reaccionar.

11. **El audit log NUNCA incluye el contenido de los datos exportados ni
    borrados, solo metadata agregada (tipos de origen, conteos, acción
    tomada por origen).** `exportPersonalData()` audita `recordCounts` (un
    número por `resourceType`), nunca las filas mismas; `erasePersonalData()`
    audita `action`/`affected` por origen, nunca qué se borró
    específicamente. Mismo criterio que `notifications` (nunca auditar
    `datos` de una plantilla ni un destinatario sin enmascarar).

12. **`src/audit/masking.ts` reimplementa `maskEmail`/`maskPhone` en vez de
    importarlos de `@modulos/notifications`.** Son dos funciones puras
    triviales (menos de 10 líneas cada una); crear una dependencia entre dos
    paquetes de dominios distintos (compliance ↔ notificaciones) solo por
    esto se consideró peor que la duplicación mínima — mismo criterio de
    costo/beneficio que llevó a NO compartir un `Result<T>` entre paquetes
    (ver punto 4).

13. **`ConsentStore`/`ExportableResource`/`ErasableResource` son interfaces
    mínimas inyectadas por la app consumidora — este paquete no incluye
    ninguna implementación real de storage (Postgres/Supabase).** Mismo
    patrón que `NotificationAdapter`/`IdempotencyStore` de
    `@modulos/notifications`: el paquete es agnóstico de motor de storage,
    la app consumidora decide sus tablas/columnas reales.
    `createInMemoryConsentStore()` es la única implementación incluida, y es
    explícitamente solo para tests/prototipado (ver "Limitaciones
    conocidas").

14. **`zod` fijado en `^4.0.0`, no `"^3 || ^4"`** — mismo razonamiento que
    el resto de los paquetes de este workspace: `security-core` ya exige
    `zod ^4.0.0` como peer, y `z.strictObject`/`z.uuid` son API de Zod 4.

15. **Runtime Node, no Edge.** Ningún módulo de este paquete usa APIs
    exclusivas de Node (a diferencia de `notifications`, que usa
    `node:crypto`), así que en principio podría correr en Edge Runtime — no
    obstante, no se probó explícitamente contra Edge Runtime en esta
    entrega, y `@modulos/security-core` (del que depende el subpath
    `/security`) tampoco lo garantiza. Se asume Node por defecto, igual que
    el resto del workspace.

16. **Correr los tests requiere el monorepo instalado.** Los tests de
    `tests/security/*.test.ts` importan `@modulos/security-core` (raíz,
    `/audit`, `/validation`, `/testing`) vía resolución de workspace
    (`workspace:*`) y mockean `next/headers`/`next/navigation` exactamente
    como la propia suite de `security-core`/`notifications`. Este build no
    ejecutó `pnpm install` ni `pnpm build` (instrucción explícita de la
    tarea): para correr `pnpm --filter @modulos/audit-compliance test` hace
    falta primero `pnpm install` en la raíz del monorepo y
    `pnpm --filter @modulos/security-core build`. Los tests que NO tocan
    `@modulos/security-core` (consent-service, evaluate, sweep,
    export-service, erasure-service, masking, policy-registry) no dependen
    de ese paso — son lógica pura/orquestación con dependencias inyectadas
    en memoria, sin resolución de workspace.

---

## Limitaciones conocidas

1. **No incluye ninguna implementación de storage real.** `ConsentStore`,
   `ExportableResource.collect`, `ErasableResource.erase`/`anonymize`, y los
   callbacks de `RetentionSweepDeps` son TODOS responsabilidad de la app
   consumidora. Este paquete orquesta y audita, nunca sabe qué es una tabla
   de Postgres.

2. **No incluye scheduler propio para el barrido de retención.**
   `runRetentionSweep()` debe invocarse desde un cron/job externo (pg_cron,
   Vercel Cron, Inngest, BullMQ) — no hay ningún mecanismo de programación
   dentro de este paquete (ver "Investigación previa", punto 3).

3. **No hay procedimiento de borrado en backups.** `erasePersonalData()`
   borra/anonimiza en el storage "vivo" que la app consumidora conecte vía
   `ErasableResource`; los snapshots/backups de esos mismos datos (si
   existen) NO se ven afectados. El informe del EDPB (2025-2026) señala esto
   como una falla común de la industria — documentarlo explícitamente como
   limitación es preferible a fingir que este paquete lo resuelve. La app
   consumidora debe tener su propia política de expiración de backups
   (ciclo de rotación corto, o un proceso de purga posterior sobre backups
   restaurados).

4. **`createInMemoryConsentStore()` no es apto para múltiples instancias del
   proceso.** Es un `Map` en memoria: dos instancias de una app (distintas
   lambdas/pods) no comparten estado, y se pierde todo al reiniciar el
   proceso. Solo para tests/prototipado.

5. **`exportPersonalData()`/`erasePersonalData()` no paralelizan la
   recolección/borrado entre orígenes — se procesan uno por uno,
   secuencialmente.** Para un número pequeño de `ExportableResource`/
   `ErasableResource` (el caso típico: unas pocas tablas) el costo es
   despreciable; con decenas de orígenes podría valer la pena paralelizar
   (`Promise.allSettled`) — se dejó secuencial deliberadamente para que el
   orden de `outcomes`/el manejo de errores sea más simple de razonar y
   testear, priorizando claridad sobre performance en v0.1.

6. **No hay verificación de identidad adicional más allá de MFA/`can()` antes
   de un DSAR (export/borrado).** Este paquete asume que `getCurrentUser()` +
   `can()` de `security-core` (más MFA fresco en las rutas sensibles) son
   suficiente prueba de identidad. Si tu jurisdicción exige un paso de
   verificación adicional para solicitudes DSAR (ej. reconfirmación por
   email con un link de un solo uso, esperar N días antes de ejecutar el
   borrado), esa capa es responsabilidad de la app consumidora — por ejemplo,
   encolando la llamada a `erasePersonalData()` detrás de una confirmación
   diferida, en vez de ejecutarla sincrónicamente dentro del handler de la
   Server Action.

7. **No se corrió `pnpm install` ni `pnpm build`/`pnpm test` como parte de
   esta entrega** (instrucción explícita de la tarea). El código no fue
   verificado con un compilador TypeScript real ni con Vitest ejecutándose de
   verdad — se revisó manualmente contra las reglas de `tsconfig.json`
   (`strict`, `noUncheckedIndexedAccess`, etc.) y contra el código real de
   `@modulos/security-core`/`@modulos/notifications` ya presentes en este
   monorepo, pero un `pnpm install && pnpm --filter @modulos/audit-compliance
   build && pnpm --filter @modulos/audit-compliance test` sigue siendo el
   paso de verificación pendiente antes de considerar el paquete listo para
   consumirse.

---

## Estructura

```
packages/audit-compliance/
├── package.json
├── tsconfig.json / tsup.config.ts / vitest.config.ts / eslint.config.mjs
├── src/
│   ├── index.ts                     # barrel público (núcleo, Next-agnóstico)
│   ├── types.ts                     # SubjectId + re-export de tipos de AuditSink
│   ├── consent/
│   │   ├── types.ts                 # ConsentPurpose/Channel/Status/Source/Record
│   │   ├── consent-store.ts         # ConsentStore + createInMemoryConsentStore
│   │   └── consent-service.ts       # createConsentService (setConsent/isGranted/listConsents)
│   ├── retention/
│   │   ├── types.ts                 # RetentionPolicy, RetentionRecordRef, RetentionEvaluation
│   │   ├── policy-registry.ts       # registerRetentionPolicy/getRetentionPolicy (singleton)
│   │   ├── evaluate.ts              # evaluateRetention() — lógica pura
│   │   └── sweep.ts                 # runRetentionSweep() — orquestador (deps inyectadas)
│   ├── erasure/
│   │   ├── types.ts                 # ExportableResource, ErasableResource, resultados
│   │   ├── export-service.ts        # exportPersonalData() — DSAR de acceso
│   │   └── erasure-service.ts       # erasePersonalData() — derecho al olvido
│   ├── audit/
│   │   └── masking.ts               # maskEmail/maskPhone/maskIdentifier (lógica pura)
│   └── security/
│       ├── index.ts                 # subpath @modulos/audit-compliance/security
│       ├── consent-actions.ts       # createSelfConsentAction / createAdminConsentAction
│       ├── export-actions.ts        # createSelfDataExportAction / createAdminDataExportAction
│       └── erasure-actions.ts       # createSelfErasureAction / createAdminErasureAction
└── tests/
    ├── consent/consent-service.test.ts
    ├── retention/{evaluate,sweep,policy-registry}.test.ts
    ├── erasure/{export-service,erasure-service}.test.ts
    ├── audit/masking.test.ts
    └── security/{consent-actions,export-actions,erasure-actions}.test.ts
```
