# `@modulos/reports-export`

Generación de reportes exportables (**CSV**, **Excel/XLSX**, **PDF**) a partir
de una definición de columnas + una fuente de datos **ya autorizada**. Este
paquete **no decide qué datos mostrar ni aplica autorización propia**: solo
formatea y exporta lo que ya le llega filtrado por la app consumidora (una
query con RLS de Supabase, un `can()` de `@modulos/security-core` ya
evaluado, etc.).

El **núcleo** es deliberadamente **agnóstico de Next.js y de
`@modulos/security-core`**: `exportReport()` corre igual de bien en una
Server Action, un worker de cola, un cron o un script de un solo uso. El
subpath opcional **`@modulos/reports-export/security`** sí requiere
`next`/`@modulos/security-core` — úsalo solo si necesitás exponer la
*generación* de un export como Server Action autorizada y auditada (ver más
abajo).

---

## Instalación

Dentro de este monorepo (`pnpm` workspaces):

```jsonc
// apps/tu-app/package.json
{
  "dependencies": {
    "@modulos/reports-export": "workspace:*",
    "zod": "^4.0.0",
    // Solo si vas a usar el subpath /security:
    "@modulos/security-core": "workspace:*"
  }
}
```

Si el paquete viviera en otro repo: `"@modulos/reports-export": "github:tu-org/reports-export#v0.1.0"`.

`exceljs` y `pdfkit` son **dependencies reales** de este paquete (no peer):
la app consumidora no necesita instalarlas ni conocerlas.
`zod` es una **peerDependency requerida** del entry principal (no solo de
`/security`): `columns/request-schema.ts` — parte del núcleo, sin ninguna
dependencia de Next.js — importa `zod` directamente para
`buildExportRequestSchema()`, y ese módulo se re-exporta desde
`src/index.ts`. `@modulos/security-core` sí es una **peerDependency
opcional de verdad** (`peerDependenciesMeta.optional: true` en
`package.json`) — solo hace falta si importás
`@modulos/reports-export/security`.

---

## Uso

### 1. Definir columnas y el reporte

```ts
// src/reportes/facturas.ts
import type { ColumnDef, ReportDefinition } from "@modulos/reports-export";

interface FacturaRow {
  numero: string;
  cliente: string;
  total: number;
  emitidaEl: string; // ISO 8601
  pagada: boolean;
}

const columnas: ColumnDef<FacturaRow>[] = [
  { key: "numero", header: "N° Factura", accessor: (f) => f.numero },
  { key: "cliente", header: "Cliente", accessor: (f) => f.cliente, width: 2 },
  { key: "total", header: "Total", accessor: (f) => f.total, format: "currency", currency: "ARS" },
  { key: "emitidaEl", header: "Emitida", accessor: (f) => f.emitidaEl, format: "date" },
  { key: "pagada", header: "Pagada", accessor: (f) => f.pagada, format: "boolean" },
];

export const facturasReportDefinition: ReportDefinition<FacturaRow> = {
  id: "facturas.listado",
  title: "Listado de Facturas",
  columns: columnas,
  locale: "es-AR",
};
```

`accessor` es un extractor puro — nunca debe lanzar por una fila individual
"rara" (devolver `null`/`undefined` en ese caso; los formatters ya lo tratan
como celda vacía).

### 2. Exportar (código de servidor ya autorizado)

```ts
import "server-only";
import { exportReport } from "@modulos/reports-export";
import { facturasReportDefinition } from "./facturas";

// `facturas` acá YA viene filtrada/autorizada por quien la carga (ej. una
// query Supabase con RLS, o un filtro explícito por organización/usuario).
export async function generarExportFacturas(facturas: FacturaRow[], formato: "csv" | "xlsx" | "pdf") {
  const resultado = await exportReport(facturasReportDefinition, facturas, { format: formato });
  // resultado: { buffer: Buffer, filename, mimeType, rowCount, format }
  return resultado;
}
```

`exportReport()` puede lanzar `ReportExportError` (`EMPTY_COLUMNS`,
`UNKNOWN_COLUMN`, `TOO_MANY_ROWS`, `UNSUPPORTED_FORMAT`) — no envuelve el
resultado en un `Result<T>` propio (ver §"Decisiones y supuestos", punto 2).

### 3. Dejar que el usuario elija columnas/formato (validación del pedido)

```ts
import { buildExportRequestSchema } from "@modulos/reports-export";

const requestSchema = buildExportRequestSchema(
  facturasReportDefinition.columns.map((c) => c.key),
  ["csv", "xlsx"] // este endpoint puntual no ofrece PDF
);

const parsed = requestSchema.safeParse(JSON.parse(rawBody));
if (!parsed.success) {
  // parsed.error: mismo shape de Zod de siempre
}
```

### 4. Exponer la generación como Server Action autorizada (opcional)

Solo para el caso en que la GENERACIÓN del export deba estar gateada por
autorización de usuario y dejar rastro de auditoría (el caso típico: un
botón "Exportar" en la UI):

```ts
// src/reportes/exportar-facturas.action.ts
"use server";
import { createReportExportAction } from "@modulos/reports-export/security";
import { facturasReportDefinition } from "./facturas";
import { getFacturasAutorizadas } from "./data";

export const exportarFacturas = createReportExportAction({
  action: "facturas.export", // debe existir en subject.permissions
  definition: facturasReportDefinition,
  // Responsabilidad EXCLUSIVA de autorización de datos de todo el flujo:
  loadRows: async (input, _resource, subject) => getFacturasAutorizadas(subject.id),
});
```

`exportarFacturas` es una Server Action `Result<T>` normal (el
`Result`/`ErrorCode` REAL de `security-core`): Origin check → `getUser()` →
Zod `.strict()` (formato + columnas, whitelisteadas) → `loadResource()` (si
se provee) → `can()` → `loadRows()` → `exportReport()` → saneo a
`{ filename, mimeType, rowCount, format, base64 }` → auditoría no-bloqueante
(solo forma del export, nunca contenido) → `Result<T>`.

Del lado del cliente, decodificar `base64` a un `Blob` para disparar la
descarga:

```ts
const resultado = await exportarFacturas({ format: "xlsx" });
if (resultado.ok) {
  const bytes = Uint8Array.from(atob(resultado.data.base64), (c) => c.charCodeAt(0));
  const blob = new Blob([bytes], { type: resultado.data.mimeType });
  const url = URL.createObjectURL(blob);
  // <a href={url} download={resultado.data.filename}>...
}
```

Para exports disparados por lógica de servidor sin un usuario autenticado de
por medio (ej. un job nocturno que arma un CSV y lo sube a Storage), llamar a
`exportReport()` directamente, sin pasar por este wrapper.

### 5. Tests sin Next.js/Supabase reales

```ts
import { createFakeSubject, createInMemoryAuditSink } from "@modulos/security-core/testing";

const { sink, entries } = createInMemoryAuditSink();
const action = createReportExportAction(config, {
  deps: { getCurrentUser: async () => createFakeSubject({ permissions: ["facturas.export"] }), auditSink: sink },
});
```

---

## Estructura

```
src/
  types.ts               ColumnDef / ReportDefinition / ExportOptions / ExportResult
  errors.ts               ReportExportError (propio, sin depender de security-core)
  formatters/             formatDisplayValue() (texto) + toExcelNativeValue() (tipo nativo Excel)
  columns/                selectColumns() (whitelist) + buildExportRequestSchema() (Zod puro)
  csv/                    buildCsv() — RFC 4180 + guard de inyección de fórmulas
  excel/                  buildExcelBuffer() (exceljs)
  pdf/                    buildPdfBuffer() (pdfkit, layout de tabla propio)
  core/                   exportReport() (orquestador), limits.ts, filename.ts
  security/               createReportExportAction() (subpath opcional, requiere Next + security-core)
tests/                    vitest — lógica pura + writers + wrapper de Server Action
```

---

## Scripts

```bash
pnpm --filter @modulos/reports-export build       # tsup: ESM + .d.ts
pnpm --filter @modulos/reports-export test        # vitest run
pnpm --filter @modulos/reports-export typecheck   # tsc --noEmit
pnpm --filter @modulos/reports-export lint        # eslint
```

---

## Investigación previa (2025-2026) y decisiones de diseño derivadas

Antes de escribir código se buscaron fuentes de buenas prácticas recientes
para cada pieza de este paquete. Resumen de lo encontrado y cómo influyó (o
no) en el diseño final:

1. **Excel: `exceljs` vs `xlsx`/SheetJS.** La búsqueda mostró un historial de
   CVEs conocidos en `xlsx` (DoS por consumo de memoria/CPU en versiones
   ≤0.16.9, prototype pollution en versiones ≤0.19.2) al **parsear** archivos
   maliciosos, y una recomendación 2026 de usar la distribución "moderna" de
   SheetJS fuera del registro npm clásico (tarball desde su propio CDN) en
   vez del paquete `xlsx` publicado. También se encontró que `exceljs` tiene
   un reporte de XSS almacenado (relevante solo si el contenido de una celda
   se vuelve a renderizar en un navegador sin escapar, no en la generación en
   sí) y que su cadencia de releases se enlenteció. **Decisión**: se usa
   `exceljs`, porque (a) este paquete solo **escribe** `.xlsx` — nunca
   parsea un archivo `.xlsx` de origen no confiable, que es exactamente el
   vector de la mayoría de los CVEs encontrados en ambas librerías; (b) su
   API orientada a objetos (`Workbook`/`Worksheet`/`Row`/`Cell`,
   `numFmt`, `views` para congelar paneles) es la más directa para lo que
   necesita este paquete. **Contrapunto documentado**: la señal de
   mantenimiento más flojo de `exceljs` es real y queda anotada en
   §"Limitaciones conocidas" — antes de escalar este paquete a un volumen de
   uso alto, vale la pena reevaluar alternativas (`@e965/xlsx`, la
   distribución CDN de SheetJS, o `write-excel-file`) o al menos fijar una
   versión exacta (no un rango `^`) y auditar `npm audit`/Snyk periódicamente.

2. **Prevención de inyección de fórmulas ("CSV/formula injection").** Las
   fuentes (guías OWASP y de terceros, 2024-2025) coinciden en: si una celda
   empieza con `= + - @` (o un tab/CR que puede desplazar el parseo),
   antepone una comilla simple para forzar interpretación como texto literal
   antes de escribirla. Adoptado literalmente
   (`escapeFormulaPrefix()` en `csv/csv-writer.ts`). **Contrapunto
   considerado y descartado**: aplicar el guard SOLO en CSV (que es donde la
   mayoría de las guías lo documentan explícitamente, por ser el vector
   "clásico"). Se descartó y se aplicó el MISMO guard también a celdas de
   texto en `.xlsx` (`excel/excel-writer.ts`) — el razonamiento de fondo
   (una celda que "parece" una fórmula puede ser reinterpretada como tal por
   algunas versiones de Excel/LibreOffice al reabrir el archivo,
   independientemente del formato contenedor) es agnóstico de si el archivo
   es texto plano o un XML dentro de un ZIP OOXML. El guard se aplica
   SIEMPRE, sin intentar adivinar qué columna es "de confianza" — este
   paquete no tiene ese contexto.

3. **PDF: `pdfmake` vs `pdfkit` para tablas de datos.** Las fuentes 2025-2026
   señalan a `pdfmake` como la opción recomendada para reportes tabulares
   declarativos (soporte de tablas/paginación automática "de fábrica").
   **Contrapunto encontrado y decisión tomada en sentido contrario**: el
   `Printer` de `pdfmake` para Node exige mapear cada familia tipográfica
   usada a un archivo `.ttf`/`.afm` real en disco — no expone las 14 fuentes
   estándar de PDF (Helvetica, Times, Courier) sin configurar esas rutas.
   Para un paquete standalone pensado para instalarse vía `workspace:*`/git
   en cualquier proyecto consumidor, eso implica o (a) empaquetar binarios
   de fuentes dentro de este paquete, o (b) exigirle a cada app consumidora
   que provea sus propias fuentes antes de poder generar un PDF — fricción y
   superficie de fallo evitables para el caso común (un reporte tabular con
   tipografía estándar). Se eligió `pdfkit`, que trae esas 14 fuentes sin
   ningún asset externo, y se implementó sobre su API imperativa un layout
   de tabla compacto y propio (`pdf/pdf-table-writer.ts`): encabezado
   repetido por página, alternancia de color de fila, truncado con elipsis
   por celda (`ellipsis: true` de `pdfkit`, sin wrap multilinea), y
   numeración de página vía `bufferedPageRange()`/`switchToPage()`. Si un
   proyecto consumidor necesita tipografía de marca real en sus PDFs, puede
   justificar migrar a `pdfmake` con sus propias fuentes — evaluado y
   descartado como default de este paquete por la razón de fricción/superficie
   de fallo recién explicada.

Fuentes consultadas (vía búsqueda web, julio 2026): comparativas y reportes
de vulnerabilidades de `exceljs` vs `xlsx`/SheetJS (HackerOne, Snyk,
análisis de mantenimiento de paquetes npm); guías sobre inyección de
fórmulas en exports CSV/Excel (OWASP Testing Guide, guías de prevención
2024-2025); comparativas de librerías de generación de PDF en Node.js
2025-2026 (`pdfmake` vs `pdfkit` vs `pdf-lib`, con foco en soporte de tablas
y requisitos de fuentes).

---

## Decisiones y supuestos

Cada punto donde el enunciado dejaba una decisión abierta, resuelta con la
opción más segura por defecto y documentada acá:

1. **El núcleo nunca verifica autorización — `rows` llega ya filtrada.**
   `exportReport(definition, rows, options)` no tiene ningún concepto de
   "usuario actual" ni de "puede ver esta fila/columna". La `ReportDefinition`
   pasada también debe ser, de entrada, solo lo que el subject autenticado
   puede ver (columnas incluidas) — decidido por la app consumidora,
   típicamente con `can()`/`authz` de `@modulos/security-core`, ANTES de
   construir la definición o de llamar a `exportReport()`. Este paquete
   asume esa garantía y no la re-verifica: es una decisión de alcance
   explícita del enunciado ("este paquete NO decide qué datos mostrar").

2. **El núcleo no depende de `@modulos/security-core`, ni siquiera vía
   `import type`.** Mismo criterio que `@modulos/notifications` (ver su
   propio README, punto 1 de sus "Decisiones y supuestos"): mantener
   `exportReport()`/los writers individuales corribles fuera de una app
   Next.js (worker de cola, cron, script de generación de un reporte
   nocturno subido a Storage). `ReportExportError` es un tipo de error
   propio, con su propio `ReportExportErrorCode` (4 valores) — no el
   `AppError`/`ErrorCode` de `security-core`. Solo `src/security/export-action.ts`
   (que de todos modos ya requiere `next`/`security-core` vía `authedAction()`)
   traduce con `toSecurityCoreErrorCode()`.

3. **`selectColumns()` es una whitelist estructural, no una decisión de
   autorización.** Valida que las `key`s pedidas existan en
   `ReportDefinition.columns` y lanza `UNKNOWN_COLUMN` si no — pero
   `ReportDefinition.columns` en sí ya debería ser, de entrada, el conjunto
   de columnas que ESE subject puede ver (ver punto 1). Una `key` repetida
   en el pedido se ignora silenciosamente en su segunda aparición (no
   duplica la columna en el documento); una `key` inexistente SIEMPRE lanza
   (nunca se ignora en silencio), para que un typo o una referencia a una
   columna que no existe sea visible como error explícito.

4. **Límite de filas por formato (`DEFAULT_MAX_ROWS`), no de autorización.**
   `csv: 200_000`, `xlsx: 100_000`, `pdf: 2_000` — ver razonamiento completo
   en `src/core/limits.ts`. Es una defensa contra generar, en un solo
   request, un documento irrazonablemente grande (con el costo de layout de
   PDF siendo, por lejos, el más caro por fila) — nunca decide si el subject
   puede ver esas filas o no. Overrideable vía `ExportOptions.maxRows` (para
   BAJAR el límite en un endpoint puntual con datos más pesados por fila; no
   pensado para subirlo sin criterio).

5. **`TOO_MANY_ROWS` se mapea a `VALIDATION_ERROR`, no a `RATE_LIMITED`, en
   el subpath `/security`.** Se consideró mapearlo a `RATE_LIMITED` (existe
   en el vocabulario de `security-core`) pero se descartó: `RATE_LIMITED`
   describe "hiciste demasiados requests en una ventana de tiempo", mientras
   que `TOO_MANY_ROWS` describe "ESTE pedido puntual, tal como vino, excede
   lo razonable" — es una propiedad de la forma del request, no de su
   frecuencia. `VALIDATION_ERROR` es semánticamente más preciso.

6. **Locale/moneda por defecto: `es-AR`/`ARS`.** El enunciado no fija un
   mercado; se asumió el contexto del propio monorepo (dominio `v2t.ar` del
   usuario que encargó la tarea) como base razonable. Totalmente
   overrideable por reporte (`ReportDefinition.locale`), por exportación
   (`ExportOptions.locale`) o por columna (`ColumnDef.locale`/`.currency`) —
   ningún string de moneda/locale queda hardcodeado sin forma de cambiarlo.

7. **`format: "percent"` asume que el valor crudo es una fracción (`0.25`
   -> `"25%"`), no un entero ya multiplicado por 100.** Es la convención de
   `Intl.NumberFormat({style: "percent"})`, que este paquete no reinterpreta
   — una columna que en el modelo de datos ya guarda "25" para 25% debe
   dividir por 100 en su propio `accessor` (`(row) => row.tasa / 100`) antes
   de que el formatter la reciba.

8. **`format: "boolean"` usa etiquetas en español (`"Sí"`/`"No"`) por
   defecto.** Igual que el punto 6, es un default de mercado (monorepo
   hispanohablante), overrideable por completo vía
   `FormatOptions.booleanLabels` en cualquier llamada.

9. **Excel: columnas numéricas/fecha se escriben como celdas NATIVAS
   (`number`/`Date` + `numFmt`), no como texto pre-formateado.** Así son
   ordenables/sumables/filtrables directamente en la hoja — el objetivo
   explícito de exportar a `.xlsx` en vez de `.csv` es justamente poder
   seguir operando los datos en la planilla. Si un valor no puede
   interpretarse en el tipo nativo esperado (ej. una columna `"number"` con
   un valor no numérico en los datos), la celda cae a texto vía
   `formatDisplayValue()` en vez de hacer fallar todo el export por una fila
   con datos inconsistentes.

10. **PDF: layout de tabla propio sobre `pdfkit`, no `pdfmake`.** Ver
    razonamiento completo en §"Investigación previa", punto 3.

11. **PDF: orientación `landscape` automática con más de 6 columnas.**
    Heurística simple y explícita (no configurable por ahora) para que
    reportes con muchas columnas no queden con cada celda ilegiblemente
    angosta en A4 vertical. Un reporte con pocas columnas mantiene
    `portrait`. No hay opción para fijar la orientación manualmente en
    v0.1 — ver §"Limitaciones conocidas".

12. **PDF: truncado de texto por celda con elipsis, sin salto de línea
    dentro de una fila (`lineBreak: false`).** Alternativa considerada:
    permitir wrap multilínea por celda (más fiel al contenido completo,
    pero con alto variable por fila — rompe la paginación simple por "alto
    fijo de fila" que usa este writer). Se descartó a favor de una fila de
    alto constante (`ROW_HEIGHT`) + texto truncado con elipsis
    (`ellipsis: true` de `pdfkit`): más predecible, más barato de paginar, y
    consistente con que un PDF de reporte es para LECTURA/impresión, no
    para exponer texto libre extenso por celda (esos casos son mejores
    candidatos para `.csv`/`.xlsx`, que no tienen este problema).

13. **BOM UTF-8 en CSV por defecto (`includeBom: true`).** Excel en Windows
    (el consumidor más común de un `.csv`, en un mercado hispanohablante con
    acentos/"ñ" en casi cualquier dato real) no detecta UTF-8 sin BOM y
    muestra caracteres corruptos al abrir el archivo. `Google Sheets`/la
    mayoría de parsers CSV modernos ignoran el BOM correctamente, así que el
    costo de incluirlo por defecto es prácticamente nulo. Overrideable vía
    `CsvOptions.includeBom: false` si un consumidor puntual lo necesita
    (ej. un pipeline que lee el CSV con una librería estricta que no
    descarta el BOM).

14. **Salida de `exportReport()`/writers individuales: `Buffer` en memoria
    completo, no streaming.** Para el alcance de v0.1 (con los techos de
    `DEFAULT_MAX_ROWS` como defensa), construir el documento completo en
    memoria antes de devolverlo es más simple y suficiente. `exceljs` sí
    soporta un `WorkbookWriter` en streaming para datasets grandes — no se
    usó en v0.1 para no bifurcar el código de escritura de Excel en dos
    caminos (streaming vs no) sin un caso de uso concreto que lo exija
    todavía. Documentado como punto de extensión futuro en
    §"Limitaciones conocidas".

15. **El subpath `/security`: `createReportExportAction()` no envía
    `Buffer` a través del borde de la Server Action — lo codifica a
    `base64`.** Un `Buffer`/`Uint8Array` no serializa de forma confiable a
    través del límite RSC de Next.js; `base64` sí, como string plano. La app
    consumidora decodifica del lado del cliente para construir un `Blob` y
    disparar la descarga (ver §"Uso", punto 4). Para reportes muy grandes,
    esto duplica temporalmente el tamaño en memoria (base64 ≈ 1.33× el
    tamaño binario) — ver §"Limitaciones conocidas".

16. **Auditoría de export: SOLO forma (`reportId`, `format`, `rowCount`,
    `columns`), NUNCA contenido de filas.** A diferencia de
    `@modulos/notifications` (que enmascara PII puntual conocida, como
    email/teléfono), acá no existe una forma segura de "enmascarar
    parcialmente" — una fila de reporte puede ser literalmente cualquier
    dato de negocio (montos, historiales, datos de un cliente), y este
    paquete no tiene ningún modelo sobre qué es sensible en ellas. Es una
    decisión deliberadamente conservadora: mejor auditar de menos (solo
    forma) que arriesgarse a filtrar datos sensibles hacia el log de
    auditoría.

17. **`zod` fijado en `^4.0.0`** — mismo criterio que el resto del monorepo
    (`security-core`, `notifications`, `crud-kit`): `z.strictObject`/`z.enum`
    con array de literales son API de Zod 4.

18. **Rango de `exceljs`/`pdfkit`** (`^4.4.0`/`^0.15.0` respectivamente) es
    una línea de base razonable a la fecha de este encargo, no una
    verificación contra versiones instaladas reales — no se corrió
    `npm install` (instrucción explícita de la tarea). Confirmar antes de
    publicar el paquete.

19. **`AGENTS.md` de este repositorio** instruye a leer
    `node_modules/next/dist/docs/` antes de escribir código. Esa carpeta no
    existe como convención real de distribución de Next.js y no fue leída ni
    asumida como fuente — mismo señalamiento de transparencia que ya hicieron
    `security-core`/`crud-kit`/`notifications` en sus propios READMEs. No
    cambia el entregable, se deja registrado por la misma razón.

---

## Limitaciones conocidas

- **No se corrió `npm install`/`pnpm install`** ni se compiló el paquete
  (`tsup`) ni se ejecutaron los tests (`vitest`) como parte de esta entrega,
  por instrucción explícita de la tarea. El código fue escrito para ser
  compilable y los tests para pasar una vez instaladas las dependencias,
  pero no hay una corrida real que lo confirme. Antes de usar en un proyecto
  real: `pnpm install && pnpm --filter @modulos/reports-export build &&
  pnpm --filter @modulos/reports-export test`.
- **Los tests de `tests/security/export-action.test.ts` requieren el
  monorepo instalado** (importan `@modulos/security-core`/`/testing` vía
  resolución de workspace, igual que `@modulos/notifications`). Los tests
  que no tocan `security-core` (formatters, CSV, columnas, filename,
  `exportReport()`, writers de Excel/PDF) son lógica pura y no dependen de
  ese paso.
- **`exceljs` no ha tenido una release nueva en el último año** al momento
  de este encargo (ver §"Investigación previa", punto 1). El riesgo directo
  para ESTE paquete es acotado (solo se usa la ruta de escritura, nunca se
  parsea un `.xlsx` de origen externo/no confiable), pero conviene
  revisar alternativas o al menos correr auditorías de dependencias
  (`pnpm audit`/Snyk) periódicamente antes de escalar el uso de este
  paquete a datos sensibles de producción.
- **Sin streaming**: tanto `buildExcelBuffer()` como `buildPdfBuffer()`
  construyen el documento completo en memoria antes de devolverlo (ver
  §"Decisiones y supuestos", punto 14). `DEFAULT_MAX_ROWS` acota el peor
  caso, pero un proyecto con datasets consistentemente grandes debería
  evaluar el `WorkbookWriter` en streaming de `exceljs` para el caso
  `.xlsx` — no implementado en v0.1.
- **PDF: sin wrap multilínea por celda, sin orientación configurable, sin
  soporte de imágenes/logo de marca.** El layout de tabla es
  deliberadamente simple (ver §"Decisiones y supuestos", puntos 11-12). Un
  reporte que necesite membrete/logo corporativo, columnas con texto largo
  sin truncar, o control fino de la paginación debería considerar
  `pdfmake` (con sus propias fuentes) o un layout de PDF hecho a medida —
  este paquete no lo cubre.
- **Sin caché ni deduplicación de exports idénticos.** Cada llamada a
  `exportReport()`/la Server Action de `/security` regenera el documento
  completo desde cero, aunque el mismo subject pida el mismo reporte dos
  veces seguidas. Fuera de alcance de v0.1 — si el costo de regenerar es
  alto (reportes muy grandes o de cómputo pesado en `loadRows`), la app
  consumidora puede agregar su propia capa de caché (ej. por hash de
  `reportId + columns + format + rango de fechas`) alrededor de
  `createReportExportAction()`/`exportReport()`.
- **`base64` en el borde de la Server Action duplica temporalmente el uso
  de memoria** (~1.33× el tamaño del buffer binario) — ver §"Decisiones y
  supuestos", punto 15. Para reportes muy grandes, considerar en su lugar
  subir el archivo a Supabase Storage desde el `handler` y devolver una
  signed URL en vez del contenido inline (patrón no implementado en v0.1,
  pero compatible con la forma de `ActionConfig.sanitize` — el `handler`
  ya tiene acceso al `buffer` completo antes de sanearlo).
- **`ColumnDef.accessor` no está pensada para I/O.** Debe ser una función
  pura/síncrona sobre la fila ya cargada en memoria — no un fetch adicional
  por fila. Si un reporte necesita un dato derivado de otra tabla, ese join
  debe resolverse ANTES de llamar a `exportReport()` (en `loadRows()`, del
  lado de la app consumidora), no dentro de un `accessor`.
- Este paquete fue generado como parte de un proceso automatizado de
  investigación + construcción; **no reemplaza una revisión humana** antes
  de usarse contra datos reales de un cliente, en particular para
  confirmar que ninguna `ReportDefinition` construida por un equipo de
  producto termina exponiendo, sin querer, una columna que el subject no
  debería poder ver (responsabilidad de quien arma la definición, no de
  este paquete — ver punto 1 de "Decisiones y supuestos").
