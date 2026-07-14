/**
 * Límites por defecto de todo el paquete. Existen para que un archivo de
 * import o un pedido de export no puedan, por sí solos, degradar el
 * proceso del servidor (memoria/CPU/tiempo de respuesta) — son defensas
 * de disponibilidad, no de autorización. Ver README §"Validaciones
 * anti-inyección y anti-corrupción", punto 3.
 */

/** 20 MiB. Un CSV de datos de negocio "normal" (miles de filas, decenas de
 * columnas) rara vez supera esto; un archivo mucho más grande subido a un
 * endpoint de import es, con más probabilidad, un error del usuario (subió
 * el archivo equivocado) o un intento de agotar recursos del servidor. */
export const DEFAULT_MAX_FILE_BYTES = 20 * 1024 * 1024;

/** 50.000 filas de datos (sin contar el header). Ver README sobre por qué
 * un archivo más grande debe partirse en varios imports en vez de subir
 * este límite sin criterio. */
export const DEFAULT_MAX_ROWS = 50_000;

/** Filas válidas por llamada al `BatchWriter` inyectado. Un valor
 * intermedio: ni una fila a la vez (overhead de round-trips a la base) ni
 * el archivo completo de una vez (una sola fila con constraint violation
 * no debe poder tirar abajo 50.000 filas ya válidas). */
export const DEFAULT_BATCH_SIZE = 500;

/** Si más del 50% de las filas ya procesadas tienen error, se aborta el
 * resto del archivo (batches aún no escritos) en vez de seguir
 * acumulando errores fila por fila — señal de que el archivo está mal
 * formado o es el archivo equivocado, no de que "algunas filas tienen
 * datos sucios". Lo ya escrito en batches previos NO se revierte (ver
 * README, punto 9, sobre semántica de fallas parciales). */
export const DEFAULT_MAX_ERROR_RATE = 0.5;

/** Límite duro de filas en un export generado en un solo request (no
 * confundir con `DEFAULT_MAX_ROWS`, que es del lado de import). Mismo
 * criterio que `@modulos/reports-export`: defensa contra generar un
 * documento irrazonablemente grande de una sola vez, no una decisión de
 * autorización. */
export const DEFAULT_MAX_EXPORT_ROWS = 100_000;
