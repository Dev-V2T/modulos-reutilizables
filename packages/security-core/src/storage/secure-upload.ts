import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { err, ok, type Result } from "../actions/result.js";

export interface AllowedFileType {
  mime: string;
  extensions: readonly string[];
  /**
   * Bytes iniciales (magic number) que identifican el formato real del
   * archivo. `null` en una posición significa "cualquier byte" (hueco en la
   * firma, ej. el tamaño de chunk variable de un contenedor RIFF) — se usa
   * para poder verificar bytes no contiguos como los 8-11 de WebP sin
   * afectar los formatos con firma contigua simple (JPEG/PNG/PDF).
   */
  magicBytes: readonly (readonly (number | null)[])[];
}

/**
 * Allowlist por defecto: solo tipos con magic bytes bien conocidos y
 * estables. Deliberadamente NO incluye formatos "de contenedor" ambiguos
 * (ej. .docx/.xlsx, que son en realidad ZIP) porque su magic number no
 * alcanza para descartar contenido malicioso sin un parser dedicado —
 * decisión conservadora por defecto, ampliable por el consumidor.
 *
 * Nota (documento de diseño §2.2 y §6): este módulo es la única pieza de
 * security-core diseñada sin haber leído el `storage/upload.ts` original
 * del template de referencia (excluido deliberadamente del encargo de
 * diseño). Implementa el mismo patrón general (magic bytes + tamaño +
 * allowlist + signed URL), pero con una allowlist deliberadamente chica.
 * Antes de ampliarla en un proyecto real, revisar el archivo original si
 * está disponible.
 */
export const DEFAULT_ALLOWED_FILE_TYPES: readonly AllowedFileType[] = [
  { mime: "image/jpeg", extensions: ["jpg", "jpeg"], magicBytes: [[0xff, 0xd8, 0xff]] },
  { mime: "image/png", extensions: ["png"], magicBytes: [[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]] },
  {
    mime: "image/webp",
    extensions: ["webp"],
    // "RIFF" (0-3) + 4 bytes de tamaño de chunk variables (4-7, ignorados
    // con `null`) + "WEBP" (8-11). Verificar solo "RIFF" aceptaría
    // cualquier contenedor RIFF (WAV, AVI, etc.) declarado como .webp.
    magicBytes: [
      [
        0x52, 0x49, 0x46, 0x46,
        null, null, null, null,
        0x57, 0x45, 0x42, 0x50,
      ],
    ],
  },
  { mime: "application/pdf", extensions: ["pdf"], magicBytes: [[0x25, 0x50, 0x44, 0x46]] },
];

export const DEFAULT_MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MiB

export interface SecureUploadConfig {
  allowedTypes?: readonly AllowedFileType[];
  maxBytes?: number;
}

export interface UploadCandidate {
  fileName: string;
  declaredMimeType: string;
  bytes: Uint8Array;
}

/**
 * Compara los bytes iniciales de un archivo contra una firma (magic
 * number), permitiendo "huecos" marcados con `null` (bytes que no forman
 * parte de la identificación, ej. el tamaño de chunk de RIFF). Para firmas
 * sin huecos (JPEG/PNG/PDF) se comporta como una comparación de prefijo
 * exacta. Usado para WebP, cuya firma real no es solo "RIFF" (compartida
 * con WAV/AVI/otros contenedores RIFF) sino "RIFF" + 4 bytes de tamaño
 * (variables, se ignoran) + "WEBP" en los bytes 8-11.
 */
function bytesMatchSignature(bytes: Uint8Array, signature: readonly (number | null)[]): boolean {
  if (bytes.length < signature.length) return false;
  for (let i = 0; i < signature.length; i++) {
    const expected = signature[i];
    if (expected !== null && bytes[i] !== expected) return false;
  }
  return true;
}

function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  return dot === -1 ? "" : fileName.slice(dot + 1).toLowerCase();
}

/**
 * Valida un candidato a upload contra tamaño, extensión declarada, mime
 * declarado y magic bytes reales. Los tres primeros son spoofeables por el
 * cliente; el cuarto (magic bytes) es la verificación real de contenido.
 * No sube el archivo — eso queda a cargo del caller vía
 * createSignedUploadUrl(), para no acoplar la validación a un bucket/path
 * concretos.
 */
export function validateUploadCandidate(
  candidate: UploadCandidate,
  config: SecureUploadConfig = {}
): Result<{ mime: string }> {
  const allowedTypes = config.allowedTypes ?? DEFAULT_ALLOWED_FILE_TYPES;
  const maxBytes = config.maxBytes ?? DEFAULT_MAX_UPLOAD_BYTES;

  if (candidate.bytes.byteLength === 0) {
    return err("VALIDATION_ERROR", "El archivo está vacío.");
  }

  if (candidate.bytes.byteLength > maxBytes) {
    return err("VALIDATION_ERROR", `El archivo excede el tamaño máximo permitido (${maxBytes} bytes).`);
  }

  const ext = extensionOf(candidate.fileName);

  const matchByMagicBytes = allowedTypes.find((type) =>
    type.magicBytes.some((sig) => bytesMatchSignature(candidate.bytes, sig))
  );

  if (!matchByMagicBytes) {
    return err(
      "VALIDATION_ERROR",
      "El tipo de archivo no está permitido o no coincide con su contenido real."
    );
  }

  if (!matchByMagicBytes.extensions.includes(ext)) {
    return err("VALIDATION_ERROR", "La extensión del archivo no coincide con su contenido real.");
  }

  if (candidate.declaredMimeType !== matchByMagicBytes.mime) {
    return err(
      "VALIDATION_ERROR",
      "El tipo MIME declarado no coincide con el contenido real del archivo."
    );
  }

  return ok({ mime: matchByMagicBytes.mime });
}

export interface SignedUploadUrlParams {
  client: SupabaseClient;
  bucket: string;
  path: string;
}

/**
 * Crea una signed upload URL de corta vida vía Supabase Storage. Requiere
 * que el caller ya haya validado el candidato con validateUploadCandidate()
 * y resuelto `path` de forma segura (ej. un UUID generado en servidor,
 * nunca el fileName crudo enviado por el cliente).
 */
export async function createSignedUploadUrl(
  params: SignedUploadUrlParams
): Promise<Result<{ signedUrl: string; token: string; path: string }>> {
  const { client, bucket, path } = params;

  if (path.includes("..") || path.startsWith("/")) {
    return err("VALIDATION_ERROR", "Ruta de almacenamiento inválida.");
  }

  const { data, error } = await client.storage.from(bucket).createSignedUploadUrl(path);
  if (error || !data) {
    return err("INTERNAL_ERROR", "No se pudo generar la URL de subida.");
  }

  return ok({ signedUrl: data.signedUrl, token: data.token, path: data.path });
}
