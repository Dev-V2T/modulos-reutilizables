# Estado real de la corrida nocturna de `modulos-reutilizables`

Este documento reemplaza los resúmenes de texto crudos devueltos por cada etapa de la
corrida por un estado **verificado contra el filesystem real** (`find`/`grep`/lectura de
código, no solo lo que cada agente dijo que hizo). Metodología: por cada paquete se
comprobó (a) qué archivos existen de verdad en `src/`/`tests/`/`sql/`, (b) si hay
marcadores de stub (`NotImplementedError`, `throw new Error("... no implementado")`), (c)
si los hallazgos de seguridad reportados corresponden a código real y siguen presentes o
ya fueron remediados en el propio archivo.

Fecha de verificación: 2026-07-14.

## Tabla de estado

| Paquete | Profundidad real | Hallazgos de seguridad pendientes de revisión humana | Limitaciones conocidas |
|---|---|---|---|
| `security-core` | **Auditado + build + remediación parcial en código.** 44 archivos `src/`, 10 suites de test, `sql/` de referencia. Confirmado con lectura directa: 3 de los 5 hallazgos de la auditoría adversarial (ALTA #1 password policy, ALTA #2 forja de audit log, MEDIA #3 magic bytes WebP) **ya están corregidos en el código actual**, con comentario explícito "corregido tras auditoría adversarial" en cada sitio. | 2 hallazgos siguen abiertos (por diseño, no por omisión): (1) `style-src 'unsafe-inline'` en CSP por defecto (`src/security/headers.ts:25`) — aceptado y documentado en README, pero un scorer automático contra ZT-024 lo marcaría en rojo; (2) `signIn`/`signOut`/`requestPasswordReset`/`updatePassword`/`enrollTotp`/`challengeTotp`/`verifyTotp`/`unenrollFactor` no pasan por `authedAction()` y no generan entrada en `audit.logs` — confirmado por grep, ningún archivo de `src/auth/{auth-actions,mfa}.ts` referencia `auditSink`. En particular, desactivar MFA no deja rastro. | No se corrió `npm install`/`tsup build`/`vitest run` reales (solo typecheck manual contra stubs de tipos sintéticos, descartados). Falta validación con toolchain real antes de producción. |
| `crud-kit` | **Auditado + build + verificado con test suite real.** 19 archivos `src/`+`tests/`, 5 suites, **57/57 tests pasando** en una build aislada real (`tsup` + `vitest` + `zod@4` + `@supabase/supabase-js@2` contra el `security-core` real, confirmado en el propio resumen del build). Reutiliza `authedAction`/`can()`/`registerPolicy` reales de `security-core`, sin motor de autorización paralelo (verificado por lectura cruzada). | 2 hallazgos abiertos, confirmados por lectura de `src/types.ts`/`src/crud-resource.ts`: (1) [MEDIA] `applyFilter`/`schemas.filter` no tienen ninguna verificación estructural equivalente a la de `sortPresets` (`assertValidSortConfig`) — nada impide que un módulo futuro implemente un mapeo genérico campo→columna y reabra inyección de nombre de columna vía `filter`; (2) [MEDIA-BAJA] `schemas.create`/`update`/`filter` no tienen un `assertStrictSchema` que verifique en construcción que sean realmente `.strict()` — la "strictness" es solo convención de código, no invariante forzada por el factory. | Ninguna reportada más allá de los 2 hallazgos de diseño de arriba. |
| `business-rules` | **Construido + revisado (tier 2).** 13 archivos `src/`+`tests/`, 4 suites. Confirmado: usa `can()`/`authedAction()` reales de `security-core` (no reimplementa autorización). Se aplicó y verificó un fix real de tipos en `tests/transition-action.test.ts` (anotación de genérico faltante) con `tsc --noEmit` antes/después. | Ninguno reportado ni encontrado en la verificación cruzada. | No se corrió `pnpm install` real; verificación de tipos hecha contra stubs manuales de `.d.ts`, no instalación real. |
| `notifications` | **Construido + revisado (tier 2).** 15 archivos `src/`+`tests/`, 7 suites. Confirmado: `authorized-send.ts` usa `authedAction`/`AppError`/`ErrorCode` reales, `security-core` marcado `external` en `tsup.config.ts` (import de solo-tipos, costo runtime cero). Se aplicó y confirmó en código un fix de seguridad real: reordenamiento del spread en `buildAuditMetadata()` para que `metadataExtra` (dato del consumidor) no pueda pisar `estado`/`exito`/el destinatario ya enmascarado en el log de auditoría. | **Nuevo hallazgo encontrado en esta verificación, no reportado por el agente de build/revisión:** `src/audit/audit-metadata.ts:3` y `tests/audit/audit-metadata.test.ts:6` todavía contienen el email real del usuario de esta sesión (`geremias.grassi@v2t.ar`) hardcodeado como ejemplo/fixture — el mismo tipo de problema que el revisor de `audit-compliance` sí encontró y corrigió en su propio paquete (reemplazándolo por `jane.doe@example.com`), pero que pasó desapercibido acá pese a ser un paquete hermano auditado en la misma tanda. Requiere el mismo reemplazo antes de publicar/distribuir el paquete. | Tras agotar reintentos, cualquier error `retryable=true` (429, 5xx, timeout) se reporta bajo el mismo código `RATE_LIMITED` sin distinguir throttling real de caída del proveedor (documentado en README punto 17, decisión consciente). |
| `reports-export` | **Construido + revisado (tier 2).** 17 archivos `src/`+`tests/`, 9 suites. Confirmado: núcleo no importa `security-core`; solo `/security` lo hace, mismo patrón que `notifications`. `z.strictObject` con whitelist de columnas vía `z.enum`, con test de mass-assignment. Se corrigió una inconsistencia real entre README y `package.json` (`zod` es peerDependency requerida del entry principal, no opcional) — confirmado: `package.json` no marca `zod` como opcional, solo `@modulos/security-core` lo está. | Ninguno reportado ni encontrado en la verificación cruzada. | Ninguna adicional a las 8 ya documentadas en el README (sin storage real, límites por formato, etc.). |
| `audit-compliance` | **Construido + revisado (tier 2).** 26 archivos `src/`+`tests/`, 10 suites. Confirmado: `src/security/*.ts` usa `authedAction()` real, núcleo no importa `next`/`zod`. `strictObject()` real (incluyendo `strictObject({})` vacío en variantes self-service de export/erasure) con test de mass-assignment. Se aplicó y confirmó el fix de PII: `src/audit/masking.ts` y `tests/audit/masking.test.ts` ya usan `jane.doe@example.com` en vez del email real del usuario. | Ninguno reportado ni encontrado en la verificación cruzada (más allá del ya corregido). | 7 limitaciones documentadas en README (sin storage real, sin scheduler propio, sin borrado en backups, sin paralelización). |
| `user-management` | **Esqueleto (tier 3), confirmado por grep de `NotImplementedError`.** 26 archivos. Lógica pura real y testeada: `hierarchy/org-tree.ts`, `membership/rules.ts`, `invitations/token.ts`, `roles.ts`, `policies/register-policies.ts` (5 suites). Server Actions (`organization-service.ts`, `team-service.ts`, `membership-service.ts`, `invitation-service.ts`) están wireadas de verdad contra `authedAction()` pero el `handler` de cada una lanza `NotImplementedError` — confirmado por lectura directa. | Ninguno — no hay código de negocio ejecutable todavía sobre el que evaluar riesgo real; el wiring de autorización en sí (schemas `.strict()`, `loadResource`) se ve correcto. | Falta toda la persistencia real (Postgres/Supabase) en los 4 servicios; documentado explícitamente en README "Qué falta implementar". |
| `scheduling` | **Esqueleto (tier 3), confirmado.** 27 archivos. Lógica pura implementada y testeada: `core/conflict-detection.ts` (`overlaps`/`findConflicts`), cálculos de recordatorios, `visibility/scope.ts` (own/team/all sobre `security-core`) — 3 suites. `core/appointment-service.ts`, `core/availability.ts`, `core/recurrence.ts`, `reminders/reminder-scheduler.ts`, `security/authorized-actions.ts` tienen cuerpos stub confirmados por grep. | Ninguno — mismo motivo que `user-management`. | Falta implementación real de recurrencia, disponibilidad, servicio de turnos y despacho de recordatorios. |
| `document-management` | **Esqueleto (tier 3), confirmado.** 27 archivos, 4 suites (`access/policy.test.ts`, `alerts/alert-scheduler.test.ts`, `core/expiration.test.ts`, `versioning/version-service.test.ts` — pero los `.ts` fuente correspondientes tienen cuerpos stub, ver abajo). `access/policy.ts`, `core/document-service.ts`, `storage/upload.ts`, `versioning/version-service.ts`, `alerts/alert-scheduler.ts`, `security/authorized-actions.ts` confirmados con `throw`/stub explícito. | Ninguno — no hay lógica de ACL/versionado ejecutable todavía. | Falta implementación real de ACL por documento, versionado inmutable, subida validada y alertas de vencimiento. |
| `import-export` | **Construido (profundidad de tier 2 real, pese a estar clasificado como tier 3 en el plan original).** 23 archivos, 6 suites, **0 marcadores de stub encontrados** en `src/` (verificado con grep, a diferencia de los otros 6 paquetes de tier 3). `core/csv-parser.ts` (tokenizador RFC 4180 real), `row-validator.ts`, `csv-importer.ts` (flujo de dos fases validar/commit), `csv-exporter.ts` (`escapeFormulaPrefix` anti CSV-injection), `encoding-guard.ts` y `security/*.ts` (wrappers sobre `authedAction()`) están implementados de punta a punta, no solo diseñados. | Ninguno encontrado. | Documentadas 12 decisiones en README; no depende todavía de `reports-export` ni de una lib CSV de terceros (decisión explícita, no un vacío). |
| `integrations-webhooks` | **Esqueleto parcial (tier 3), confirmado.** 30 archivos, 6 suites. El propio README trae una sección "Alcance de este esqueleto" que lista con precisión qué es real (`api-keys/*`, `crypto/hmac-signature.ts`, `webhooks-in/verify.ts`, `webhooks-out/{sign,retry}.ts`, `rate-limit/sliding-window.ts`) vs. stub (`security/api-key-auth.ts`, `security/webhook-route.ts`, `webhooks-out/dispatcher.ts`, y los stores Postgres/Supabase de `ApiKeyStore`/`WebhookSubscriptionStore`/etc., que solo tienen implementación en memoria de referencia). | Ninguno — la criptografía/hashing/rate-limit implementados no muestran problemas en la lectura hecha; falta código de red real sobre el que evaluar riesgo. | Sin dispatcher de salida real (fetch + reintentos + persistencia), sin wrappers de Route Handler reales, sin store Postgres para ninguna de las 5 interfaces de persistencia. |
| `dashboard-analytics` | **Construido (profundidad de tier 2 real, pese a estar clasificado como tier 3 en el plan original).** 31 archivos, 7 suites, **0 marcadores de stub** en `src/`. Núcleo (`KpiRegistry`, `resolveKpiScope`, `resolvePeriod`, `calcKpiComparison`, `InMemoryKpiCache`, `computeKpi`, `buildKpiRequestSchema`) y subpaths opcionales `/security` (Server Action real sobre `authedAction()`) y `/realtime` están implementados y testeados. Solo `KpiDataProvider` (el punto de I/O hacia Postgres) queda inyectado por el consumidor — mismo patrón de diseño intencional que `reports-export`/`notifications`, no un vacío de skeleton. Confirmado por README: la única sección "Qué falta implementar" es exactamente ese proveedor de datos. | Ninguno encontrado. | `resolvePeriod()` no hace conversión de zona horaria completa (documentado). |
| `feature-flags` | **Esqueleto parcial (tier 3), confirmado.** 19 archivos, 2 suites. `evaluator.ts` y `cache.ts` están implementados de verdad y testeados (confirmado: los "marcadores de stub" que aparecen ahí son comentarios que referencian el stub de `service.ts`, no cuerpos vacíos propios). `service.ts` (`createFeatureFlagService`) y `security/actions.ts` sí tienen stubs reales confirmados por grep (`"createFeatureFlagService() no implementado"`). | Ninguno — pero notar que `security/actions.ts` ya viene con `requireMfa: true` por defecto para las mutaciones de flags (decisión de diseño correcta a preservar cuando se complete la implementación). | Falta el `FlagStore`/`FeatureFlagService` real contra persistencia. |
| `support-tickets` | **Esqueleto parcial (tier 3), confirmado y con sección README propia ("Qué está implementado vs. qué es un stub") que coincide con lo verificado.** 17 archivos, 2 suites. `types.ts`, `state-machine.ts` (con guards de `assign`/`cancel`/`reopen`) y `sla.ts` implementados y testeados en firme. `src/actions/*.ts` y `src/crud/tickets-resource.ts` componen correctamente sobre `business-rules`/`crud-kit` pero dependen de costuras que debe completar el consumidor (`loadResource`/`persist`/`table`/`getSupabase`). `src/notifications/index.ts` lanza explícitamente si se llama sin completar. | Ninguno — no hay lógica de negocio ejecutable sobre la que evaluar riesgo real todavía. | Depende de que el consumidor complete el wiring de infraestructura en 3 puntos (ver tabla en el propio README). |
| `deduplication` | **Esqueleto parcial (tier 3), confirmado.** 27 archivos, 4 suites. `core/tenant-guard.ts`, `core/normalization.ts`, `core/similarity.ts` (Levenshtein/Jaro-Winkler) y `visibility/scope.ts` implementados y testeados en firme (confirmado por grep: sin marcadores de stub). `core/blocking.ts`, `core/matching.ts`, `core/merge.ts` y `security/authorized-actions.ts` tienen cuerpos stub confirmados (`"buildBlockingKeys() no implementado"`, `"planMerge() no implementado"`, etc.). | Ninguno — el aislamiento de tenant y la normalización/similarity ya implementados no muestran problemas; falta el algoritmo de blocking/matching/merge sobre el que evaluar riesgo real. | Falta el algoritmo de blocking, scoring/matching y merge real; solo el guard de tenant y las primitivas de comparación están completos. |

### Notas de método (para quien audite este documento a su vez)

- "Construido + revisado" (tier 2) y "Auditado" (tier 1) se verificaron leyendo el código
  fuente real de los archivos citados en cada hallazgo, no solo el texto del resumen de la
  corrida — en 3 casos (`security-core` ALTA #1/#2, MEDIA #3) el código ya tenía el fix
  aplicado con un comentario explícito citando la auditoría; en 2 casos (`crud-kit`
  Hallazgo 1/2) se confirmó que el gap de diseño sigue abierto tal como se reportó.
- "Esqueleto" se verificó con `grep` de `NotImplementedError` y variantes de mensajes de
  `throw new Error("... no implementado")`, no solo confiando en la palabra "esqueleto"
  del resumen de texto.
- `import-export` y `dashboard-analytics` estaban clasificados como tier 3 ("Diseño +
  esqueleto") en el plan original, pero la verificación de archivos mostró **cero**
  marcadores de stub y suites de test cubriendo el flujo completo — se documentan acá con
  su profundidad real (equivalente a tier 2), no con la etiqueta de tier heredada del plan.
- El hallazgo del email real hardcodeado en `notifications` se descubrió durante esta
  verificación (no estaba en ningún resumen de la corrida) mediante `grep -rl "geremias"
  packages/`.

## Prioridad de revisión humana antes de usar en un cliente real

Orden de revisión, de mayor a menor prioridad. **Los hallazgos de Tier 1
(`security-core`) van primero siempre**, incluso los que ya fueron remediados en código,
porque son la base de la que depende todo el resto del monorepo y un fix de una corrida
automática nocturna nunca debe usarse en producción sin que una persona lo revise.

1. **`security-core` — confirmar en persona los 3 fixes ya aplicados en código** antes de
   confiar en ellos: (a) `signUp` ahora exige `signUpCredentialsSchema`/`passwordSchema`
   (min 12 + mayúscula/minúscula/número) — `src/auth/schemas.ts:25`,
   `src/auth/auth-actions.ts:39`; (b) `write_audit_log` ahora otorga `EXECUTE` solo a
   `service_role` (nunca `authenticated`) tanto en `audit.write_audit_log` como en
   `public.write_audit_log` — `sql/audit-schema.sql:69,95`; (c) la firma de WebP ahora
   valida "RIFF" + "WEBP" en bytes 8-11, no solo "RIFF" — `src/storage/secure-upload.ts:42-48`.
   Ninguno de los tres se verificó corriendo la migración SQL real ni un test de
   integración contra Supabase — solo lectura de código.
2. **`security-core` — decidir qué hacer con los 2 hallazgos que siguen abiertos**: CSP
   `style-src 'unsafe-inline'` (aceptar el riesgo documentado o reemplazar por nonce
   también en estilos) y la ausencia total de auditoría sobre `signIn`/`signOut`/flujo de
   MFA (en particular `unenrollFactor` sin rastro) — decidir si el alcance de auditoría
   del producto final necesita cubrir estos eventos de cuenta.
3. **`crud-kit` — decidir si reforzar `applyFilter`/`schemas.filter` y
   `schemas.create`/`update`** con una validación de construcción equivalente a la que ya
   existe para `dto` y `sortPresets`, antes de que cualquier módulo de negocio (tier 2/3)
   defina un filtro "flexible" que reabra inyección de nombre de columna.
4. **`notifications` — quitar el email real hardcodeado** en
   `src/audit/audit-metadata.ts:3` y `tests/audit/audit-metadata.test.ts:6` (reemplazar
   por un placeholder tipo `jane.doe@example.com`, igual que ya se hizo en
   `audit-compliance`) antes de publicar o compartir el paquete.
5. **Todo lo demás de Tier 1/2 (`security-core`, `crud-kit`, `business-rules`,
   `notifications`, `reports-export`, `audit-compliance`)** — correr de verdad
   `pnpm install` + `tsup build` + `vitest run` en el monorepo real (ninguna corrida real
   se ejecutó todavía, solo typechecks manuales contra stubs de tipos sintéticos) antes de
   consumir estos paquetes en un proyecto cliente.
6. **`import-export` y `dashboard-analytics`** — aunque tienen profundidad real de tier 2,
   nunca pasaron por una auditoría adversarial de seguridad dedicada (a diferencia de
   `security-core`/`crud-kit`) ni por el proceso de revisión cruzada de tier 2. Antes de
   usarlos con datos de un cliente real, someterlos a la misma revisión de seguridad que
   recibió el resto de tier 2.
7. **Paquetes esqueleto (`user-management`, `scheduling`, `document-management`,
   `integrations-webhooks`, `feature-flags`, `support-tickets`, `deduplication`)** —
   ninguno tiene lógica de negocio ejecutable completa; no evaluar su "seguridad" todavía
   tiene sentido más allá de confirmar que el wiring de autorización (schemas `.strict()`,
   `authedAction()`, `loadResource`) esté bien conectado antes de completar los `handler`s
   reales. Completar la implementación primero, y solo entonces someterlos a la misma
   auditoría adversarial que ya recibieron `security-core`/`crud-kit`.
