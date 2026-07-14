# `@modulos/import-export`

Carga y exportación masiva de datos vía **CSV**, con validación estricta
**fila por fila** y un reporte de errores accionable. Es, por diseño, un
**punto de entrada de alto riesgo**: un import masivo escribe muchas filas
de una sola vez a partir de un archivo que subió un usuario, y un export
masivo genera un archivo que casi con seguridad se va a abrir en Excel/
Google Sheets. Este documento explica, en detalle, qué controles existen
para que ese riesgo no se traduzca en datos corruptos o en un archivo que
ejecuta código en la planilla de alguien.

Estado de este paquete: **diseño + esqueleto**, no implementación
completa. El núcleo (parsing, validación de fila, reporte de errores,
export a CSV) SÍ es funcional y tiene tests — lo que falta a propósito es
la integración final con una base de datos concreta (`BatchWriter`, ver
más abajo) y una implementación de streaming real para archivos muy
grandes. Ver §"Decisiones y supuestos" para el detalle de qué queda fuera
de alcance y por qué.

El **núcleo** (`@modulos/import-export`) es deliberadamente **agnóstico de
Next.js y de `@modulos/security-core`**: `validateImport()`/`commitImport()`
/`exportToCsv()` corren igual de bien en una Server Action ya autorizada por
su cuenta, un worker de cola, un cron o un script de un solo uso. El subpath
opcional **`@modulos/import-export/security`** sí requiere
`next`/`server-only`/`@modulos/security-core` — úsalo solo si necesitás
exponer validar/confirmar un import (o generar un export) como Server Action
autorizada y auditada.

---

## Instalación

Dentro de este monorepo (`pnpm` workspaces):

```jsonc
// apps/tu-app/package.json
{
  "dependencies": {
    "@modulos/import-export": "workspace:*",
    // Solo si vas a usar el subpath /security:
    "@modulos/security-core": "workspace:*",
    "zod": "^4.0.0"
  }
}
```

Si el paquete viviera en otro repo:
`"@modulos/import-export": "github:tu-org/import-export#v0.1.0"`.

El núcleo **no tiene ninguna dependencia de runtime propia** (ni `zod`, ni
una librería de parsing CSV de terceros — ver §"Decisiones y supuestos",
punto 7, sobre por qué). Tanto `zod` como `@modulos/security-core` son
**peerDependencies opcionales de verdad**
(`peerDependenciesMeta.optional: true`): solo hacen falta si importás
`@modulos/import-export/security`.

---

## Uso

### 1. Núcleo puro (sin Next.js)

```ts
// src/imports/contactos.ts
import type { ImportTemplate, BatchWriter } from "@modulos/import-export";
import { validateImport, commitImport } from "@modulos/import-export";

interface ContactoRow {
  nombre: string;
  email: string;
  estado: string;
}

export const contactosTemplate: ImportTemplate<ContactoRow> = {
  id: "contactos.alta_masiva",
  columns: [
    { header: "Nombre", field: "nombre", type: "string", required: true },
    { header: "Email", field: "email", type: "email", required: true },
    { header: "Estado", field: "estado", type: "enum", enumValues: ["activo", "inactivo"], required: true },
  ],
  // Detecta duplicados DENTRO del mismo archivo antes de escribir nada.
  conflictKeys: ["email"],
};

// FASE 1 — dry-run, nunca escribe. Mostrale este reporte al usuario ANTES
// de ofrecerle el botón "Confirmar".
const preview = validateImport(fileBytes, contactosTemplate);
// preview.errors -> [{ row: 3, field: "email", code: "TYPE_MISMATCH", message: "..." }, ...]

// FASE 2 — el caller decide CUÁNDO escribir, y CÓMO (acá, vía Supabase).
const writer: BatchWriter<ContactoRow> = async (rows) => {
  const { error } = await supabase.from("contactos").upsert(
    rows.map((r) => ({ ...r.data, org_id: currentOrgId })), // valores tipados, nunca SQL armado a mano
    { onConflict: "email" }
  );
  if (error) {
    return {
      insertedCount: 0,
      updatedCount: 0,
      skippedCount: rows.length,
      errors: rows.map((r) => ({ row: r.row, code: "WRITE_FAILED", message: error.message })),
    };
  }
  return { insertedCount: rows.length, updatedCount: 0, skippedCount: 0, errors: [] };
};

const report = await commitImport(fileBytes, contactosTemplate, writer);
```

### 2. Export

```ts
import type { ExportTemplate } from "@modulos/import-export";
import { exportToCsv } from "@modulos/import-export";

const template: ExportTemplate<ContactoRow> = {
  id: "contactos.export",
  columns: [
    { key: "nombre", header: "Nombre", accessor: (r) => r.nombre },
    { key: "email", header: "Email", accessor: (r) => r.email },
  ],
};

const { content, filename, mimeType } = exportToCsv(template, rowsYaAutorizadas);
```

### 3. Integración con `@modulos/security-core` (subpath `/security`)

```ts
import { IMPORT_EXPORT_ACTIONS, createImportValidateAction, createImportCommitAction } from "@modulos/import-export/security";

export const validateContactosImport = createImportValidateAction({
  action: IMPORT_EXPORT_ACTIONS.IMPORT_VALIDATE,
  template: contactosTemplate,
});

export const commitContactosImport = createImportCommitAction({
  action: IMPORT_EXPORT_ACTIONS.IMPORT_COMMIT,
  template: contactosTemplate,
  writer,
  // requireMfa: true por defecto — ver "Quién tiene permiso de importar".
});
```

Ambas Server Actions siguen el mismo flujo de 9 pasos de `authedAction()` de
`@modulos/security-core` (Origin check -> `getUser()` -> Zod -> `loadResource()`
-> `can()` -> MFA -> handler -> saneo de salida -> auditoría no-bloqueante ->
`Result<T>`). El archivo cruza el borde de la Server Action codificado en
base64 (un `File`/`Buffer` no serializa en RSC) — mismo criterio que
`@modulos/reports-export`.

---

## Validaciones anti-inyección y anti-corrupción

Este paquete es un punto de entrada de alto riesgo. Los siguientes controles
existen específicamente para eso, y están implementados (no son solo un
plan) en el código de este esqueleto:

1. **Inyección de fórmulas en el export (CSV/formula injection, OWASP).**
   `escapeFormulaPrefix()` (`src/core/csv-exporter.ts`) antepone una comilla
   simple a cualquier celda que empiece con `= + - @`, tab o CR — la
   mitigación actualmente recomendada por OWASP. Se aplica **siempre**, a
   **todas** las celdas (encabezado incluido), sin excepciones por columna
   "de confianza": el paquete no tiene forma de saber, desde acá, cuál
   columna es segura.

2. **El import nunca "arregla" datos por su cuenta.** A diferencia del
   export (donde reescribir la celda es la mitigación correcta), el import
   **no** reescribe valores de texto para neutralizar un posible `=` inicial
   — eso corrompería datos legítimos (ej. un campo de notas que
   genuinamente empieza con "-" o "+"). La defensa en el import es la
   **coerción de tipo estricta** (`core/row-validator.ts`): una columna
   `number`/`integer`/`date`/`enum` con un valor que no matchea su tipo es
   simplemente un `RowError`, nunca un valor almacenado a medias.

3. **Parser RFC 4180 real, no `split(",")`.** `core/csv-parser.ts` reconoce
   campos entrecomillados (comas, saltos de línea y comillas `""` escapadas
   embebidas dentro de las comillas). Un `split(",")` ingenuo es la forma
   más común de corromper un CSV real: cualquier valor con una coma dentro
   (ej. `"Pérez, Juan"` en una columna "nombre completo") desplaza todas las
   columnas siguientes de esa fila silenciosamente.

4. **Encoding estricto, sin adivinar.** `core/encoding-guard.ts` exige UTF-8
   válido (`TextDecoder` en modo `fatal: true`) y rechaza el archivo
   (`INVALID_ENCODING`) en vez de intentar transcodificar desde un encoding
   desconocido — adivinar mal un encoding es exactamente el tipo de
   corrupción silenciosa (texto que decodifica sin lanzar error pero con
   los caracteres equivocados) que este diseño evita. También descarta
   binarios disfrazados de `.csv` (ej. un `.xlsx`/`.zip` renombrado) vía una
   heurística barata de proporción de bytes de control antes de intentar
   decodificar nada.

5. **Fechas en ISO 8601 únicamente**, nunca `dd/mm/yyyy` ni `mm/dd/yyyy`:
   esa ambigüedad regional (el mismo string representa dos fechas distintas
   según quién generó/lee el archivo) es una fuente clásica de corrupción
   silenciosa de datos de negocio.

6. **Inyección SQL: el paquete nunca arma SQL a partir de valores del
   archivo.** La única forma en que `commitImport()` toca una base de datos
   es a través del `BatchWriter<TRow>` inyectado por la app consumidora
   (ver `types.ts`) — recibe objetos ya tipados y validados, nunca strings
   crudos del CSV. Se espera que ese `writer` use un cliente parametrizado
   (ej. `.upsert()`/`.insert()` de `@supabase/supabase-js`, o un query
   builder equivalente) — **nunca** interpolar un valor del archivo dentro
   de una sentencia SQL armada como string. Este paquete no puede impedir
   que una app consumidora implemente el `writer` de forma insegura, pero
   el contrato está diseñado para que la forma "segura" sea también la
   forma obvia.

7. **Límites duros contra denegación de servicio**, todos configurables con
   defaults conservadores (ver `core/limits.ts`): tamaño máximo de archivo
   (20 MiB), cantidad máxima de filas (50.000), tasa máxima de error antes
   de abortar el import completo (50%), y tamaño máximo de export (100.000
   filas). Ver también la fuente citada al final sobre por qué el batching
   (no fila-por-fila ni archivo-completo-de-una-vez) es la estrategia de
   escritura recomendada para imports masivos.

8. **Duplicados dentro del mismo archivo.** Si `ImportTemplate.conflictKeys`
   está declarado, `validateImport()` descarta (con `DUPLICATE_IN_FILE`)
   cualquier fila cuya clave de negocio ya apareció antes en el mismo
   archivo — antes de que ninguna de las dos llegue al `BatchWriter`. Esto
   es ortogonal a un conflicto contra datos YA existentes en la base
   (eso lo resuelve el `writer`, típicamente con `upsert(... onConflict)`).

---

## Quién tiene permiso de importar

Este es, deliberadamente, el punto más restrictivo de todo el diseño. El
subpath `/security` expone **tres** `ActionRef` distintos
(`src/security/actions-catalog.ts`), no uno solo:

| `ActionRef`              | Qué hace                        | Rol recomendado                                   | MFA         |
| ------------------------ | -------------------------------- | -------------------------------------------------- | ----------- |
| `data.import.validate`   | Dry-run — parsea y valida, nunca escribe | Cualquiera habilitado a "intentar" el import (ej. el mismo rol que puede crear los registros uno por uno) | No requerido por defecto |
| `data.import.commit`     | Escribe las filas válidas         | Rol elevado (ej. admin / data-manager) — **no** el mismo umbral que crear un registro individual | **`requireMfa: true` por defecto** |
| `data.export.execute`    | Genera un archivo de export a partir de filas ya autorizadas/filtradas por el caller | El rol que ya puede LEER esos datos individualmente | No requerido por defecto |

Justificación de separar `validate` de `commit` en dos acciones (y por lo
tanto dos permisos potencialmente distintos vía `PolicyFn`): "poder ver qué
está mal en mi archivo antes de decidir si lo confirmo" es una operación de
solo lectura de bajo riesgo — no debería requerir el mismo privilegio que
"escribir 40.000 filas en la base". Separarlas permite que la app
consumidora otorgue `IMPORT_VALIDATE` a un público amplio (auto-servicio de
corrección de errores) y reserve `IMPORT_COMMIT` para un rol elevado con
step-up de MFA, sin tener que resolver ambos casos con una sola `PolicyFn`
más compleja.

`createImportCommitAction()` pone `requireMfa: true` por defecto
(overridable, no oculto) precisamente porque confirmar un import es una
mutación amplia — a diferencia de crear un registro individual, revertir a
mano 40.000 filas mal importadas es costoso. Este paquete no decide la
`PolicyFn` en sí (eso es responsabilidad de `@modulos/security-core` y de la
app consumidora), pero el diseño asume — y recomienda explícitamente — que
`IMPORT_COMMIT` se otorgue solo a roles administrativos/de gestión de datos,
nunca al mismo nivel que un usuario final.

---

## Auditoría

`buildImportAuditMetadata()` (`src/security/audit-metadata.ts`) es,
intencionalmente, más conservador que el equivalente de
`@modulos/reports-export`: **nunca** incluye `RowError.message` ni
`RowError.field` de forma literal. La razón es específica de este paquete:
`core/row-validator.ts` construye sus mensajes de error incluyendo el valor
crudo recibido (ej. `"Email" debe ser un email válido (recibido:
"dato@ejemplo.com")`) — pensado para mostrárselo de vuelta al **mismo**
usuario que subió el archivo (buena UX de corrección), no para quedar en un
log de auditoría de retención larga que otros administradores pueden leer.
Auditar el mensaje completo sería, en la práctica, filtrar datos de negocio
(potencialmente PII) del archivo hacia el audit trail. Lo que sí se audita:
un **tally** por código de error (cuántas filas fallaron con
`TYPE_MISMATCH`, cuántas con `DUPLICATE_IN_FILE`, etc.), más
`sourceFileHash` (SHA-256 del archivo, para trazabilidad — "¿este es el
mismo archivo que se subió?" — nunca para autorizar ni deduplicar
automáticamente), conteos totales y `committed`. El export audita solo la
FORMA del export (plantilla, cantidad de filas, columnas) — igual criterio
que `@modulos/reports-export`.

---

## Estructura de datos

```
ImportTemplate<TRow>
├── id: string
├── columns: ImportColumnDef<TRow>[]
│     ├── header (nombre de columna en el CSV, NUNCA se mapea por índice)
│     ├── field (campo destino en TRow)
│     ├── type: "string" | "number" | "integer" | "boolean" | "date" | "email" | "enum"
│     ├── required?, nullable?, enumValues?
│     └── refine? (validación adicional, compuesta DESPUÉS de la coerción de tipo)
└── conflictKeys?: (keyof TRow)[]   (deduplicación DENTRO del archivo)

validateImport(fileBytes, template, options) -> ImportValidationResult<TRow>
  { totalRows, validRows, errorRows, errors: RowError[], committed: false, sourceFileHash, rows }

commitImport(fileBytes, template, writer: BatchWriter<TRow>, options) -> ImportReport
  { ...igual que arriba (sin `rows`), committed: true, insertedCount, updatedCount, skippedCount }

RowError
  { row (1-indexed, relativo a las filas de datos), field?, code, message }

ExportTemplate<TRow> / exportToCsv(template, rows, options) -> ExportResult
  { content, filename, mimeType, rowCount }
```

---

## Decisiones y supuestos

1. **Flujo obligatorio de dos fases: `validateImport()` (dry-run) y
   `commitImport()` (escribe).** No existe una función de "un solo paso"
   que parsee y escriba a la vez. `commitImport()` internamente vuelve a
   correr la validación completa (nunca confía en un reporte calculado en
   otra invocación/proceso) antes de escribir el primer batch. Es la opción
   más segura por defecto para un punto de entrada de alto riesgo: fuerza a
   que exista, siempre, un momento de "esto es lo que va a pasar" antes de
   que pase.

2. **Un problema de UNA fila nunca aborta el archivo completo.** Solo
   problemas de ARCHIVO completo (vacío, demasiado grande, demasiadas
   filas, encoding inválido, columnas requeridas ausentes del header, tasa
   de error agregada por encima del umbral) lanzan `ImportExportError`.
   Cualquier otro problema es un `RowError` acumulado en el reporte. Esto
   sigue la práctica recomendada de validación fila-por-fila con reporte
   accionable (ver fuente citada abajo) en vez de "para en el primer error".

3. **Límites por defecto conservadores, todos overridables** (ver
   `core/limits.ts`): 20 MiB / 50.000 filas por import, 100.000 filas por
   export, batch de 500 filas por llamada al `writer`, abortar si más del
   50% de las filas tiene error. Son defensas de disponibilidad, no de
   autorización — un archivo mucho más grande debe partirse en varios
   imports, no simplemente subir el límite sin criterio.

4. **Sin streaming real todavía (limitación conocida, documentada, no
   oculta).** `core/csv-parser.ts` opera sobre el string completo ya
   decodificado en memoria, no sobre un stream de bytes. El límite de
   tamaño de archivo es, por ahora, la única defensa de memoria para
   archivos grandes. Una implementación de streaming genuino (parsear a
   medida que llegan los bytes de un `ReadableStream`, con uso de memoria
   acotado independientemente del tamaño del archivo) es el próximo paso
   natural de este diseño, fuera de alcance de este esqueleto inicial.

5. **No se agrega una librería de parsing CSV de terceros como dependencia
   todavía.** El tokenizador RFC 4180 de `core/csv-parser.ts` es una
   implementación propia mínima (entrecomillado + comillas escapadas +
   `\r`/`\n`/`\r\n`), suficiente para no depender de un `split(",")`
   ingenuo, pero **no** es la superficie completa de la spec (ej. no
   valida cantidad de columnas consistente entre filas). Antes de escalar
   este paquete a producción real, la recomendación es migrar
   `core/csv-parser.ts` a una librería madura y mantenida (ej. el paquete
   `csv-parse`) con soporte de streaming real — se evitó agregarla ahora
   para no tener una dependencia de runtime sin uso completo detrás
   ("dependencia decorativa").

6. **El core no depende de `@modulos/reports-export`, pese a la superposición
   evidente en la lógica de export CSV (`escapeFormulaPrefix`, BOM,
   quoting).** Se duplica esa lógica a propósito en vez de crear una
   dependencia cruzada entre paquetes de negocio — mismo criterio que ya
   usan `@modulos/reports-export` y `@modulos/notifications` entre sí: cada
   paquete reutilizable debe poder instalarse solo, sin arrastrar
   transitivamente a otro paquete de esta misma familia. La única
   dependencia compartida permitida en todo el monorepo es
   `@modulos/security-core` (agnóstico de negocio), y es opcional acá.

7. **El core no valida el archivo subido contra la allowlist de magic bytes
   de `@modulos/security-core/storage`.** Esa allowlist (`secure-upload.ts`)
   está pensada para binarios con firma estable (JPEG/PNG/WebP/PDF) — un
   CSV es texto plano sin magic number confiable, así que "validar
   contenido real" para este formato significa otra cosa: encoding UTF-8
   válido + estructura tabular parseable + heurística de "no es binario"
   (ver §"Validaciones anti-inyección y anti-corrupción", punto 4), no
   comparar bytes iniciales. Si la app consumidora sube el archivo a
   Supabase Storage antes/después de procesarlo, igual debería pasar por
   `validateUploadCandidate()` de `security-core` para los checks que SÍ
   aplican de forma genérica (tamaño, extensión declarada vs. real).

8. **Fechas: solo ISO 8601.** Ver punto 5 de la sección anterior. No hay
   configuración de "formato de fecha regional" — es a propósito, para no
   reintroducir la ambigüedad que se busca evitar.

9. **Booleanos en español y en inglés (`true/false`, `si/sí/no/yes`), sin
   locale configurable.** Supuesto de mercado del monorepo (hispanohablante,
   Argentina) — igual criterio que el BOM UTF-8 por defecto en el export
   (Excel en Windows con acentos/"ñ" reales) y que el resto de paquetes de
   este monorepo.

10. **Semántica de fallas parciales en `commitImport()`: sin transacción
    envolvente.** El import se escribe en lotes independientes; si un lote
    falla (excepción del `writer` o `BatchWriteResult.errors`), los lotes
    YA escritos **no se revierten** y el import sigue con el lote
    siguiente. Envolver todo el archivo en una única transacción de base de
    datos es una decisión que depende del motor/cliente concreto detrás del
    `writer` — queda deliberadamente del lado de la app consumidora, no de
    este paquete.

11. **`zod` es peerDependency opcional, no del núcleo.** A diferencia de
    `@modulos/reports-export` (donde `columns/request-schema.ts` vive en el
    núcleo y por eso `zod` es peer requerida), acá TODO el uso de `zod`
    vive en `src/security/*` — el núcleo (`validateRow`, `parseCsv`,
    `exportToCsv`, etc.) no lo necesita.

12. **Mensajes de error en español**, consistente con el resto del
    monorepo y con que la audiencia final de un reporte de import/export es
    casi siempre una persona de negocio, no otro desarrollador.

---

## Qué NO hace (fuera de alcance)

- **Escaneo de malware/antivirus del archivo subido.** Si el archivo llega
  vía upload HTTP normal, se recomienda un escaneo perimetral (ej. el
  propio proveedor de Storage, o un servicio dedicado) antes de que este
  paquete lo procese — no es una responsabilidad de un parser de CSV.
- **Componentes de UI** (selector de archivo, tabla de previsualización de
  errores, barra de progreso). Este paquete devuelve datos (`ImportReport`),
  no JSX.
- **Creación/migración de esquema de base de datos.** El `BatchWriter`
  asume que la tabla destino ya existe con las columnas/constraints
  correctas.
- **Streaming real de archivos grandes** (ver punto 4 de "Decisiones y
  supuestos").
- **Formatos de export además de CSV** (Excel/PDF). Para eso, ver
  `@modulos/reports-export` — son paquetes separados a propósito (punto 6).
- **Rate limiting per-subject** (cuántos imports puede iniciar un usuario
  por hora). Igual que en `@modulos/reports-export`, el punto de extensión
  (`rateLimiter` de `authedAction()`) existe, pero implementarlo es
  responsabilidad de la app consumidora / capa perimetral.

---

## Fuentes

Decisiones de diseño de este paquete informadas por:

- [OWASP — CSV Injection](https://owasp.org/www-community/attacks/CSV_Injection) —
  mitigación de formula injection (prefijo de comilla simple) usada en
  `escapeFormulaPrefix()`.
- [Dromo — Ultimate Guide to CSV Imports](https://dromo.io/blog/ultimate-guide-to-csv-imports) y
  [CSVBox — Stream & Parse Large CSV Files](https://blog.csvbox.io/stream-csv-parsing/) —
  validación fila-por-fila con reporte accionable, procesamiento por lotes
  (batching) en vez de fila-a-fila o archivo-completo, y streaming para
  archivos grandes (limitación documentada en el punto 4 de "Decisiones y
  supuestos").
