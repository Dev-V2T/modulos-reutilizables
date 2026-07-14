/**
 * Tipos compartidos entre los tres subdominios del paquete (consentimiento,
 * retención, exportación/borrado). Cada subdominio tiene además su propio
 * `types.ts` con lo que le es exclusivo.
 */

/**
 * Identificador del titular de los datos personales ("data subject" en
 * terminología GDPR/CCPA). Deliberadamente `string`, no necesariamente un
 * `Subject.id` de `security-core`: el titular de un dato personal no siempre
 * tiene una cuenta autenticada (ej. un lead que dejó su email en un
 * formulario, o un ex-empleado). Cuando SÍ hay un `Subject` autenticado
 * disparando la acción (flujo self-service vía `security/`), `subjectId`
 * coincide con `subject.id`.
 */
export type SubjectId = string;

/**
 * Reexportados por conveniencia desde el barrel público (`index.ts`): quien
 * consume `@modulos/audit-compliance` para tipar su propio `ConsentStore`/
 * `ExportableResource`/etc. no necesita además resolver
 * `@modulos/security-core/audit` a mano solo para el tipo `AuditSink`. Los
 * módulos internos de este paquete (`consent-service.ts`, `sweep.ts`, etc.)
 * igual importan `AuditSink` directamente de `@modulos/security-core/audit`
 * — este re-export es para el CONSUMIDOR del paquete, no para uso interno.
 */
export type { AuditEntry, AuditSink } from "@modulos/security-core/audit";
