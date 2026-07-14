# `@modulos/document-management`

**Estado: diseño + esqueleto, prioridad baja de este build.** Este paquete
NO tiene implementación completa: los tipos principales, la SQL de
referencia y el diseño de cada pieza están fijados y documentados, pero la
mayoría de las funciones de orquestación son stubs con un comentario que
describe exactamente el algoritmo previsto. Ver §"Decisiones y supuestos"
para qué partes SÍ están implementadas (las suficientemente chicas/puras
como para resolverlas sin riesgo dentro de un esqueleto) y
§"Limitaciones conocidas" para el resto.

Gestión documental para apps **Next.js + Supabase**: versionado inmutable
de documentos, vencimientos con alertas de renovación, y **control de
acceso POR DOCUMENTO, no solo por carpeta** — cualquier documento puntual
puede tener su propia lista de accesos, independientemente de en qué
carpeta viva o de quién más tenga acceso a esa carpeta.

Construido **sobre** `@modulos/security-core` para autorización (`can()`,
`Subject`, `authedAction()`, `registerPolicy()`), nunca reimplementándola
en paralelo. Las alertas de renovación se despachan vía una interfaz
inyectable (`AlertDispatcher`) — este paquete **no depende en runtime de
`@modulos/notifications`** (ver decisión 6 más abajo). La subida de
versiones reutiliza la validación de magic bytes de
`@modulos/security-core/storage` en vez de reimplementarla.

---

## Instalación

Dentro de este monorepo (`pnpm` workspaces):

```jsonc
// apps/tu-app/package.json
{
  "dependencies": {
    "@modulos/document-management": "workspace:*",
    "@modulos/security-core": "workspace:*",
    "@supabase/supabase-js": "^2.45.0",
    "zod": "^4.0.0"
  }
}
```

Si el paquete viviera en otro repo:
`"@modulos/document-management": "github:tu-org/document-management#v0.1.0"`.

El **núcleo** (`@modulos/document-management`, entry principal),
**`/access`**, **`/alerts`** y **`/versioning`** son deliberadamente
**agnósticos de Next.js** (no importan `next` en ningún punto del grafo):
corren igual dentro de una Server Action, un worker de cola, un cron
externo (Supabase Edge Function con `pg_cron`, Vercel Cron, Inngest) o un
script. **`/storage`** y **`/security`** sí requieren `next`/`server-only`
(transitivamente, vía `@modulos/security-core/storage` y
`authedAction()`) — importalos únicamente si vas a exponer subida de
versiones u operaciones documentales como Server Actions autorizadas.

---

## Integración con `@modulos/security-core`

Este paquete no reimplementa autenticación, autorización, auditoría ni
validación de archivos — usa lo real de `security-core`:

- **`Subject`** (`id`, `permissions`, `roles`, ...) es el tipo de usuario
  autenticado en todo este paquete — importado con `import type` desde
  `@modulos/security-core/authz`, costo de runtime cero.
- **`can()`** es lo que evalúa, en dos pasos, cada acción documental:
  primero el gate RBAC grueso (`subject.permissions` debe incluir
  `"documents.view"`/`"documents.edit"`/`"documents.delete"`/
  `"documents.manage_acl"`), y luego — si hay una `PolicyFn` registrada —
  el ABAC fino de `createDocumentAccessPolicy()` (`src/access/policy.ts`),
  que consulta las entradas de ACL del documento puntual. **Ningún acceso
  se otorga solo por el gate grueso**: sin una `PolicyFn` registrada para
  la acción, `can()` de `security-core` la trataría como "alcanza con el
  permiso" (RBAC puro) — por eso este paquete SIEMPRE registra una
  `PolicyFn` para las cuatro acciones sensibles vía
  `registerDocumentManagementPolicies()`, y documenta explícitamente cuáles
  quedan deliberadamente sin registrar (ver comentario en `policy.ts`).
- **`authedAction()`** es lo que envuelve
  `createUploadDocumentVersionAction()` / `createGrantDocumentAccessAction()`
  / `createArchiveDocumentAction()` en
  `@modulos/document-management/security`: Origin check → `getUser()` →
  Zod `.strict()` → `loadResource()` → `can()` → handler → auditoría no
  bloqueante → `Result<T>` de `security-core`.
- **`@modulos/security-core/storage`** (`validateUploadCandidate()` +
  `createSignedUploadUrl()`) es lo que valida el contenido real (magic
  bytes) de una nueva versión ANTES de generar la signed upload URL — ver
  `src/storage/upload.ts`. Este paquete no reimplementa esa verificación.

`security-core` es **agnóstico de negocio a propósito** (su `Subject` no
tiene `teamId` ni conoce "documentos" o "carpetas" — ver su
`authz/types.ts`). Este paquete respeta esa frontera: la resolución de "a
qué equipo pertenece este usuario" es una costura inyectable propia
(`TeamMembershipResolver`), no algo que se le pida a `security-core`.

---

## Estructura de datos

Ver `sql/schema.sql` para el detalle completo. Resumen:

- **`documents`**: el documento lógico — metadata + `current_version_id`
  (puntero a la versión vigente) + `expires_at`/`renewal_offsets_days`
  (vencimiento y anticipación de alertas) + `folder_id` (agrupación de UI
  **exclusivamente** — nunca consultado por RLS ni por la policy de
  acceso).
- **`document_versions`**: cada versión es una fila inmutable
  (`storage_path`, `checksum_sha256`, `version_number` monotónico). Nunca
  se edita ni se borra físicamente — a lo sumo `status: 'superseded'` o
  `'deleted'` (soft).
- **`document_acl_entries`**: el corazón del paquete — una fila por
  `(documento, principal, permiso)` otorgado. `principal_type` es
  `user`/`role`/`team`; siempre ADITIVA (no existe `deny`).
- **`renewal_alerts`**: una fila por `(documento, offset_days)` calculada a
  partir de `expires_at - offset_days`, análoga a `reminders` en
  `@modulos/scheduling` pero en granularidad de días, no minutos.

`sql/rls-policies.sql` implementa el mismo chequeo de acceso a nivel de
Postgres (bypass de dueño + ACL vigente + gate RBAC grueso vía claims JWT)
— la app de TypeScript es un gate rápido de iterar, RLS es el límite real.

---

## Uso

### 1. Registrar las policies de acceso al boot de la app

```ts
// lib/authz-bootstrap.ts (importado una sola vez, ej. desde un layout raíz)
import { registerDocumentManagementPolicies } from "@modulos/document-management/access";
import { createSupabaseAclLookup } from "./document-acl-supabase"; // implementación propia del proyecto

registerDocumentManagementPolicies({
  lookup: createSupabaseAclLookup(),
  // Opcional: solo si el proyecto otorga acceso a principalType "team".
  teamMembershipResolver: createTeamMembershipResolver(),
});
```

### 2. Exponer operaciones documentales como Server Actions

```ts
// app/documentos/actions.ts
"use server";
import { createUploadDocumentVersionAction, createGrantDocumentAccessAction } from "@modulos/document-management/security";
import { DOCUMENT_MANAGEMENT_ACTIONS } from "@modulos/document-management/access";

export const uploadDocumentVersion = createUploadDocumentVersionAction({
  action: DOCUMENT_MANAGEMENT_ACTIONS.DOCUMENTS_EDIT,
  versionService: myVersionService,
  documentStore: myDocumentStore,
});

export const grantDocumentAccess = createGrantDocumentAccessAction({
  action: DOCUMENT_MANAGEMENT_ACTIONS.DOCUMENTS_MANAGE_ACL,
  aclStore: myAclStore,
  documentStore: myDocumentStore,
});
```

### 3. Preparar la subida de una versión (validación + signed URL)

```ts
import { prepareVersionUpload } from "@modulos/document-management/storage";

const prepared = await prepareVersionUpload({
  client: supabaseServerClient,
  bucket: "documents",
  path: `${documentId}/${crypto.randomUUID()}.pdf`,
  candidate: { fileName: "contrato.pdf", declaredMimeType: "application/pdf", bytes },
});
if (!prepared.ok) throw new Error(prepared.error.message);
// prepared.data: { signedUrl, token, path, mime, checksumSha256 }
// -> pasar checksumSha256 y path a versionService.addVersion() luego de que
//    el cliente suba el contenido a signedUrl.
```

### 4. Calcular el estado de vencimiento (UI)

```ts
import { computeDocumentExpirationStatus } from "@modulos/document-management";

const status = computeDocumentExpirationStatus(document.expiresAt, new Date());
// "no_expiration" | "active" | "expiring_soon" | "expired"
```

### 5. Job externo de alertas de renovación (cron)

```ts
// Ejecutado por un cron externo (Vercel Cron / Supabase Edge Function con pg_cron)
import { dispatchDueAlerts } from "@modulos/document-management/alerts";

await dispatchDueAlerts({ store: myAlertStore, dispatcher: myAlertDispatcher });
```

### 6. Job de vencimiento (auto-archivado opcional)

Igual que las alertas, `autoArchiveOnExpiry` no dispara nada por sí solo:
un documento con `expiresAt` pasado no cambia de `status` automáticamente
a menos que un job EXTERNO (mismo cron/worker que `dispatchDueAlerts()`,
u otro separado) lo decida explícitamente. Algoritmo previsto para ese
job (no incluido como función propia de este paquete — es un simple
`for` sobre datos que el paquete sí sabe calcular):

```ts
import { computeDocumentExpirationStatus } from "@modulos/document-management";

// 1. Traer candidatos con DocumentStore.listExpiringBetween(unixEpoch, now)
//    (documentos cuyo expiresAt ya pasó).
// 2. Para cada uno, filtrar solo autoArchiveOnExpiry === true.
// 3. Confirmar con computeDocumentExpirationStatus(doc.expiresAt, now) === "expired"
//    (defensa en profundidad ante relojes desalineados) y llamar a
//    DocumentService.setStatus(doc.id, "archived").
```

---

## Decisiones y supuestos

Cada punto donde el enunciado dejaba una decisión abierta, resuelto con la
opción más segura por defecto:

1. **Control de acceso por documento, no por carpeta.** `folderId` en
   `Document` existe solo para agrupar en la UI (breadcrumbs, navegación) y
   se declara explícitamente como "nunca consultado por la policy de
   acceso" en `types.ts`, `access/policy.ts` y `sql/rls-policies.sql`. La
   fuente de verdad de acceso es siempre `document_acl_entries`, una tabla
   por documento. Esto sigue la práctica documentada de tratar
   permisos por documento y por carpeta como capas independientes en vez de
   depender de herencia de carpeta, evitando el problema clásico de "romper
   herencia" que documentan las guías de SharePoint/Box sobre ACL
   jerárquicas (ver fuentes al final).

2. **El dueño (`ownerId`) tiene acceso total implícito, sin fila de ACL
   propia.** Decisión explícita para evitar el caso "el creador se queda
   afuera de su propio documento" si se olvida crear su propia entrada de
   ACL al crear el documento. El bypass se evalúa en
   `createDocumentAccessPolicy()` ANTES de consultar `document_acl_entries`
   — sigue estando detrás del gate RBAC grueso de `security-core` (un
   dueño sin el permiso `documents.view` en su JWT igual no puede ver
   nada), por diseño de `can()`.

3. **Las entradas de ACL son SIEMPRE aditivas — no existe "deny".** Se
   evaluó soportar entradas de denegación explícita (para el caso "el
   gerente puede ver todo el departamento EXCEPTO este contrato") y se
   descartó para este esqueleto: mezclar allow/deny requiere una regla de
   precedencia (¿gana la denegación más específica? ¿la más reciente?) que
   es una fuente común de bugs de seguridad sutiles. Un proyecto que
   necesite exclusiones explícitas debe modelarlas fuera de este paquete
   (ej. no otorgando el acceso al departamento entero, sino documento por
   documento) o forkear `createDocumentAccessPolicy()`.

4. **Versionado lineal e inmutable, con detección de duplicados por
   checksum.** Cada versión nueva es una fila nueva con `versionNumber`
   incrementado; nunca se edita in-place ni se permiten ramas. `addVersion()`
   compara el `checksumSha256` del candidato contra la versión vigente
   (`isDuplicateOfCurrent()`, implementada) y rechaza con `CONFLICT` una
   resubida idéntica — evita ensuciar el historial por doble-click o
   reintento de red. Las guías de control de versiones documentales
   consultadas coinciden en mantener un historial completo con auditoría
   de quién/cuándo cambió cada versión (ver fuentes al final); este diseño
   lo cumple por construcción (nunca se sobreescribe una fila).

5. **Nunca se borra nada físicamente — solo soft-delete/archivado.**
   `DocumentStatus` incluye `"archived"` pero no existe una operación de
   borrado real de `documents` ni de `document_versions` en el diseño de
   este paquete (ver `sql/rls-policies.sql`, que directamente revoca
   `UPDATE`/`DELETE` de versiones para el rol `authenticated`). Dado que el
   caso de uso explícito del enunciado es vencimientos/renovaciones —
   típicamente documentos con obligación de retención legal/compliance
   (contratos, pólizas, certificados) — el default más seguro es NUNCA
   perder una versión histórica, no optimizar espacio.

6. **Alertas de renovación desacopladas de `@modulos/notifications`.**
   Mismo criterio que documenta `@modulos/scheduling` para sus
   `reminders`: `AlertDispatcher` es una interfaz inyectable, no una
   dependencia en runtime. Tampoco se incluye ningún scheduler/cron propio
   — `dispatchDueAlerts()` está pensado para ser invocado por un cron
   EXTERNO. Las guías de sistemas de recordatorios consultadas destacan que
   el paso de "actualizar el registro tras la renovación" es donde más
   fallan estos sistemas en la práctica (ver fuentes al final); por eso
   `DocumentService.renew()` (stub) tiene la responsabilidad explícita de
   cancelar las alertas viejas y reconstruirlas sobre el `expiresAt` nuevo
   en la MISMA operación, nunca como un paso manual separado.

7. **La allowlist de subida NO se amplía a `.docx`/`.xlsx` por defecto.**
   `src/storage/upload.ts` reutiliza `DEFAULT_ALLOWED_FILE_TYPES` de
   `@modulos/security-core/storage` (jpg/png/webp/pdf), que documenta
   explícitamente por qué excluye formatos de contenedor ZIP-based: su
   magic number no alcanza para descartar contenido malicioso sin un
   parser dedicado. Un proyecto de gestión documental típicamente SÍ
   necesita `.docx`/`.xlsx` — pero ampliar la allowlist es una decisión que
   debe tomar el proyecto consumidor explícitamente (proveyendo su propio
   `AllowedFileType[]`), no un default silencioso de este paquete.

8. **El núcleo es agnóstico de runtime; solo `/storage` y `/security`
   asumen Node/Next.** Mismo criterio que `@modulos/scheduling`: `index`,
   `/access`, `/alerts` y `/versioning` no importan `next` ni
   `@supabase/supabase-js` en ningún punto de su grafo, para poder correr
   en un worker de cola o un script standalone (ej. el cron de alertas). El
   cálculo de checksum (`storage/checksum.ts`) usa `node:crypto` en vez de
   la Web Crypto API global, para evitar depender de tipos DOM ausentes en
   el `tsconfig` de este paquete (ver comentario en el archivo).

9. **`Result<T>` propio, no el de `security-core`.** Mismo razonamiento
   documentado en `@modulos/scheduling/src/result.ts`: importar el
   `Result` real de `security-core` arrastraría `next/headers` a nivel de
   módulo incluso para quien solo quiere el tipo. Solo el subpath
   `/security` traduce este vocabulario al `ErrorCode` cerrado de
   `security-core`.

10. **Vencimiento de un grant de ACL (`DocumentAclEntry.expiresAt`) es
    opcional y por grant, no por documento.** Modela el caso "acceso
    temporal de un auditor externo por 30 días" sin necesitar una tabla
    separada. La `PolicyFn` de este paquete NO filtra por este campo (eso
    es responsabilidad del `DocumentAclLookup.listEntriesForDocument()` —
    ver su comentario en `access/types.ts`); `sql/rls-policies.sql` sí lo
    filtra explícitamente (`expires_at is null or expires_at > now()`),
    documentado como el límite real.

---

## Limitaciones conocidas

- **Ningún método de orquestación tiene cuerpo real**: `DocumentService`
  (`create`/`setStatus`/`renew`), `DocumentVersionService`
  (`addVersion`/`listHistory`/`rollbackToVersion`) y `dispatchDueAlerts()`
  son stubs que lanzan un error explícito si se invocan. El diseño (tipos,
  contratos de las costuras inyectables, algoritmo documentado paso a
  paso) está fijado; la implementación queda para un build de mayor
  prioridad.
- **`computeSha256Hex()` no soporta streaming**: requiere el archivo
  completo en memoria como `Uint8Array`. Para archivos grandes, un
  proyecto real debería calcular el checksum incrementalmente o aceptar el
  costo de memoria.
- **`prepareVersionUpload()` no re-valida el contenido después del
  upload real a la signed URL** — el checksum/magic-bytes se calculan
  sobre los bytes que el servidor ya tiene en el momento de preparar la
  subida, no sobre lo que el cliente efectivamente sube después. Cerrar
  esa ventana (ej. un webhook de Storage que re-valide tras el upload)
  queda fuera del alcance de este esqueleto.
- **Sin motor de recurrencia para vencimientos periódicos** (ej. "este
  documento vence y se renueva automáticamente cada 12 meses"): este
  paquete modela `expiresAt` como una fecha puntual por documento. Un
  vencimiento recurrente se modela hoy como "cada renovación crea/actualiza
  manualmente un nuevo `expiresAt`" — no hay un equivalente a `RecurrenceRule`
  de `@modulos/scheduling`.
- **`registerDocumentManagementPolicies()` no registra
  `"documents.upload_version"`**: si el proyecto usa esa acción separada de
  `"documents.edit"`, debe registrar su propia `PolicyFn` para ella (ej.
  reusando `createDocumentAccessPolicy("edit", config)` con ese string).
- **Ni tests exhaustivos ni cobertura de bordes**: solo se testean las
  funciones puras (`computeDocumentExpirationStatus`, `alert-scheduler.ts`,
  `isDuplicateOfCurrent`, `createDocumentAccessPolicy`) — ver `tests/`.

---

## Referencias

Búsqueda de mejores prácticas usada para las decisiones 1, 4 y 6:

- [Manage Permission Scopes in SharePoint — Microsoft Learn](https://learn.microsoft.com/en-us/sharepoint/manage-permission-scope)
- [Folder and file permissions: The ultimate guide — Box](https://blog.box.com/file-and-folder-permissions)
- [Document version control best practices — Ideagen](https://www.ideagen.com/thought-leadership/blog/document-version-control-best-practices)
- [Company-Wide Reminder System: Best Practices Guide — Expiration Reminder](https://www.expirationreminder.com/blog/company-wide-reminder-system-best-practices)
