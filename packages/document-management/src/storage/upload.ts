import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  validateUploadCandidate,
  createSignedUploadUrl,
  DEFAULT_ALLOWED_FILE_TYPES,
  DEFAULT_MAX_UPLOAD_BYTES,
  type AllowedFileType,
  type UploadCandidate,
} from "@modulos/security-core/storage";
import { err, ok, type Result } from "../result.js";
import { computeSha256Hex } from "./checksum.js";

export { DEFAULT_ALLOWED_FILE_TYPES, DEFAULT_MAX_UPLOAD_BYTES };
export type { AllowedFileType, UploadCandidate };

export interface DocumentUploadConfig {
  /**
   * Default: `DEFAULT_ALLOWED_FILE_TYPES` de `@modulos/security-core/storage`
   * (solo jpg/png/webp/pdf — ver README, decisión 7: NO se amplía acá a
   * .docx/.xlsx por defecto, porque son contenedores ZIP cuyo magic number
   * no alcanza para descartar contenido malicioso sin un parser dedicado.
   * Un proyecto que necesite esos formatos debe proveer su propia
   * `AllowedFileType[]` explícitamente, aceptando esa garantía reducida.
   */
  allowedTypes?: readonly AllowedFileType[];
  maxBytes?: number;
}

export interface PrepareVersionUploadParams {
  client: SupabaseClient;
  bucket: string;
  /** Path DEFINITIVO en Storage, ya resuelto en servidor (ej.
   * `{documentId}/{uuid}.{ext}`) — nunca a partir del nombre de archivo
   * crudo del cliente. Mismo contrato que `createSignedUploadUrl()` de
   * `security-core`. */
  path: string;
  candidate: UploadCandidate;
  config?: DocumentUploadConfig;
}

export interface PreparedVersionUpload {
  signedUrl: string;
  token: string;
  path: string;
  mime: string;
  /** SHA-256 en hex del contenido, calculado ACÁ (servidor) a partir de
   * `candidate.bytes` — nunca confiado del cliente. Pasarlo tal cual a
   * `DocumentVersionService.addVersion({ checksumSha256, ... })`. */
  checksumSha256: string;
}

/**
 * Composición REAL (no un stub) sobre `@modulos/security-core/storage`:
 * valida el candidato (magic bytes + tamaño + allowlist), calcula su
 * checksum, y si todo pasa, genera una signed upload URL de corta vida.
 * Este paquete NO reimplementa la verificación de magic bytes — sería
 * exactamente el tipo de duplicación que `security-core` existe para
 * evitar (dos implementaciones paralelas de una misma pieza de seguridad
 * que pueden divergir con el tiempo). Ver README, decisión 7.
 *
 * No sube el archivo — igual que `createSignedUploadUrl()` de
 * `security-core`, eso queda a cargo del cliente contra la `signedUrl`
 * devuelta; el checksum calculado acá es sobre los bytes YA recibidos por
 * el servidor para la validación de magic bytes (ver limitación de
 * `computeSha256Hex()` en `checksum.ts`), no sobre lo que el cliente suba
 * después — un cliente que sustituya el archivo entre la preparación y la
 * subida real rompería esa garantía; mitigarlo (ej. re-validar tras el
 * upload, vía un webhook de Storage) queda fuera del alcance de este
 * esqueleto — ver README, "Limitaciones conocidas".
 */
export async function prepareVersionUpload(
  params: PrepareVersionUploadParams
): Promise<Result<PreparedVersionUpload>> {
  const { client, bucket, path, candidate, config = {} } = params;

  const validation = validateUploadCandidate(candidate, {
    allowedTypes: config.allowedTypes,
    maxBytes: config.maxBytes,
  });
  if (!validation.ok) {
    return err("VALIDATION_ERROR", validation.error.message);
  }

  const uploadUrl = await createSignedUploadUrl({ client, bucket, path });
  if (!uploadUrl.ok) {
    return err("INTERNAL_ERROR", uploadUrl.error.message);
  }

  const checksumSha256 = computeSha256Hex(candidate.bytes);

  return ok({ ...uploadUrl.data, mime: validation.data.mime, checksumSha256 });
}
