import type { AuditSink } from "@modulos/security-core/audit";
import type { SubjectId } from "../types.js";
import type { DataExportBundle, ExportableResource } from "./types.js";

export interface ExportServiceConfig {
  resources: ExportableResource[];
  auditSink: AuditSink;
}

export interface ExportPersonalDataOpts {
  /** Actor que dispara el export para auditoría — por defecto el propio
   * `subjectId` (caso self-service). Un wrapper admin (`security/`) pasa el
   * id real del operador. */
  actorId?: SubjectId;
  now?: Date;
}

/**
 * Ejecuta el "derecho de acceso"/DSAR de exportación: recolecta los datos
 * personales de `subjectId` desde CADA `ExportableResource` configurado y
 * arma un bundle único. Si UN origen falla al recolectar, no aborta el
 * export completo: ese origen queda con un array vacío en el bundle (nunca
 * se omite la clave por completo — así el consumidor del bundle sabe que ese
 * origen fue considerado pero falló, no que no aplica) y el error se loguea
 * localmente vía `console.error` (nunca se propaga al bundle, que es lo que
 * eventualmente ve el titular).
 *
 * El audit log de esta operación NUNCA incluye el contenido de `resources`
 * (podría llevar cualquier PII del titular) — solo qué orígenes se
 * consultaron y cuántos registros devolvió cada uno (ver README
 * §"Decisiones y supuestos").
 */
export async function exportPersonalData(
  subjectId: SubjectId,
  config: ExportServiceConfig,
  opts: ExportPersonalDataOpts = {}
): Promise<DataExportBundle> {
  const now = opts.now ?? new Date();
  const resources: Record<string, Record<string, unknown>[]> = {};

  for (const resource of config.resources) {
    try {
      resources[resource.resourceType] = await resource.collect(subjectId);
    } catch (e) {
      resources[resource.resourceType] = [];
      // eslint-disable-next-line no-console
      console.error(`[audit-compliance:export] falló collect() de "${resource.resourceType}"`, e);
    }
  }

  const bundle: DataExportBundle = {
    subjectId,
    generatedAt: now.toISOString(),
    resources,
  };

  await config.auditSink({
    actorId: opts.actorId ?? subjectId,
    action: "gdpr.export",
    occurredAt: bundle.generatedAt,
    targetId: subjectId,
    metadata: {
      resourceTypes: config.resources.map((r) => r.resourceType),
      recordCounts: Object.fromEntries(Object.entries(resources).map(([type, rows]) => [type, rows.length])),
    },
  }).catch((auditError: unknown) => {
    // eslint-disable-next-line no-console
    console.error("[audit-compliance:export] fallo el audit sink", auditError);
  });

  return bundle;
}
