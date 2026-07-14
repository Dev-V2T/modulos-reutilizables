/**
 * Tipos centrales del dominio de feature flags. Ver README §"Estructura de
 * datos" para el mapeo a tablas SQL de referencia (`sql/schema.sql`) y
 * §"Decisiones y supuestos" para el razonamiento detrás de cada elección.
 */

/** Identificador de flag, ej. "facturacion.exportar_pdf", "beta.dashboard_v2". */
export type FlagKey = string;

/** Identificador del cliente/tenant sobre el que se evalúa o togglea un flag. */
export type TenantId = string;

/**
 * Taxonomía de flags (ver README, investigación previa: LaunchDarkly/
 * Octopus/designrevision coinciden en distinguir estos cuatro usos). Es
 * metadata de gobernanza — agrupar en una UI de administración, reportar
 * "cuántos kill switches activos hay" — NUNCA cambia la mecánica de
 * evaluación: los cuatro tipos resuelven con el mismo `resolveFlagValue()`.
 */
export type FlagKind = "release" | "ops" | "permission" | "experiment";

/**
 * Valor que puede tomar un flag. Unión cerrada (no un genérico `<T>` sin
 * restricción) para que: (1) la validación Zod de las Server Actions de
 * mutación en `security/actions.ts` pueda ser exhaustiva, y (2) nadie
 * guarde funciones/clases/instancias de `Date` como "valor de flag" — solo
 * formas serializables a JSON. Ver README, decisión sobre este punto.
 */
export type FlagValue = boolean | string | number | Record<string, unknown>;

/**
 * Definición global de un flag: existe una única fila por `key`,
 * independiente de cuántos tenants tengan un override.
 */
export interface FlagDefinition<V extends FlagValue = FlagValue> {
  key: FlagKey;
  kind: FlagKind;
  description: string;
  /** Valor cuando no hay override de tenant aplicable (o cuando el kill
   * switch, global o de tenant, está apagado). */
  defaultValue: V;
  /**
   * Kill switch GLOBAL (afecta a TODOS los tenants por igual). `false`
   * fuerza `defaultValue` como resultado de TODA evaluación de este flag,
   * sin importar overrides de tenant — ver `resolveFlagValue()` en
   * `evaluator.ts` y README, decisión sobre por qué el kill switch global
   * siempre gana por sobre cualquier override.
   */
  enabled: boolean;
  createdAt: string; // ISO 8601
  updatedAt: string; // ISO 8601
  /**
   * `Subject.id` de quien hizo el último cambio. Puramente informativo
   * (para mostrar "último modificado por" en una UI de administración) — la
   * fuente de verdad de auditoría es el `AuditSink` de `security-core` que
   * ya invoca `authedAction()` en `security/actions.ts`, este campo nunca
   * lo reemplaza.
   */
  updatedBy: string | null;
}

/**
 * Override de un flag para un tenant puntual. Clave compuesta
 * `(flagKey, tenantId)` — ver `sql/schema.sql`.
 */
export interface FlagOverride<V extends FlagValue = FlagValue> {
  flagKey: FlagKey;
  tenantId: TenantId;
  value: V;
  /**
   * Kill switch de ESTE tenant puntual: `false` ignora `value` y cae a
   * `defaultValue` de la definición — mismo mecanismo que el kill switch
   * global, pero acotado a un solo cliente (ej. "el cliente X reportó un
   * bug con esta feature, apagarla solo para él mientras se investiga").
   */
  enabled: boolean;
  /**
   * Motivo obligatorio de la escritura (mínimo 10 caracteres, ver
   * `security/actions.ts`). Ver README, decisión sobre por qué este campo
   * no es opcional.
   */
  reason: string;
  createdAt: string;
  updatedAt: string;
  /** `Subject.id` de quien escribió este override — nunca inferido por el
   * store, siempre provisto explícitamente por quien llama (ver README). */
  updatedBy: string;
}

/**
 * Contexto de evaluación — inspirado deliberadamente en el "Evaluation
 * Context" de la especificación OpenFeature (ver README, investigación
 * previa): `targetingKey` identifica de forma unívoca al sujeto de la
 * evaluación. En este paquete ESE sujeto es SIEMPRE el tenant (cliente),
 * nunca un usuario individual — ver README, decisión de alcance §1.
 */
export interface FlagEvaluationContext {
  /** = `tenantId`. Nombrado igual que OpenFeature para quien ya conoce ese
   * modelo mental; en este paquete siempre coincide con `tenantId`, nunca
   * con un id de usuario. */
  targetingKey: TenantId;
  tenantId: TenantId;
  /**
   * Atributos adicionales de segmentación (ej. plan, región). Reservado
   * para una versión futura con reglas de segmentación más finas (ej. %
   * rollout) — NO implementado en este esqueleto (ver README, "Limitaciones
   * conocidas") y NUNCA debe usarse para decidir autorización: eso es
   * responsabilidad exclusiva de `@modulos/security-core`.
   */
  attributes?: Record<string, unknown>;
}

/** Por qué `resolveFlagValue()` devolvió el valor que devolvió — útil para
 * debugging/observabilidad, nunca para tomar decisiones de negocio (el
 * `value` ya es la única fuente de verdad para eso). */
export type FlagEvaluationReason =
  | "STATIC_DEFAULT" // no existe FlagDefinition para la key -> fallback del caller
  | "GLOBAL_DISABLED" // kill switch global en false
  | "TENANT_DISABLED" // kill switch de este tenant en false
  | "TENANT_OVERRIDE" // override de tenant aplicado
  | "DEFAULT"; // defaultValue de la definición, sin override activo

export interface FlagEvaluation<V extends FlagValue = FlagValue> {
  flagKey: FlagKey;
  value: V;
  reason: FlagEvaluationReason;
  evaluatedAt: string; // ISO 8601
}
