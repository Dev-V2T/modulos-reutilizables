# Plan de módulos — prioridad y profundidad de la corrida nocturna

| Tier | Paquete | Estado real alcanzado | Motivo de prioridad |
|---|---|---|---|
| 1 | `security-core` | Auditado + build + 3 de 5 hallazgos ya remediados en código (2 quedan abiertos, ver `ESTADO-BUILD-NOCTURNO.md`) | Base de la que dependen todos los demás |
| 1 | `crud-kit` | Auditado + build + 57/57 tests verificados en build aislada real; 2 hallazgos de diseño abiertos | Segundo más reutilizado; separa la mezcla detectada en TEMPLATE-Crud |
| 2 | `business-rules` | Construido + revisado; 1 fix de tipos aplicado y verificado | Motor genérico, alto apalancamiento entre clientes con procesos distintos |
| 2 | `notifications` | Construido + revisado; 1 fix de seguridad aplicado (orden de spread en audit metadata); **pendiente**: email real hardcodeado sin limpiar | Muy repetido (email/SMS/push) en todos los proyectos |
| 2 | `reports-export` | Construido + revisado; 1 corrección de documentación aplicada (peerDependency de `zod`) | Pedido recurrente (PDF/Excel) |
| 2 | `audit-compliance` | Construido + revisado; 1 fix de PII aplicado (email real hardcodeado reemplazado) | Retención, consentimientos, exportación de datos personales |
| 3 | `user-management` | Esqueleto: lógica pura (jerarquía, invariantes de membership, tokens, policies) implementada y testeada; Server Actions wireadas contra `security-core` pero con `handler` en `NotImplementedError` | Usuarios/equipos/invitaciones |
| 3 | `scheduling` | Esqueleto: detección de conflictos y visibilidad implementadas y testeadas; servicio de turnos, disponibilidad, recurrencia y recordatorios en stub | Agendamiento/turnos/recordatorios |
| 3 | `document-management` | Esqueleto: tipos y contratos completos; ACL, versionado, subida y alertas en stub | Versionado y control de acceso a documentos |
| 3 | `import-export` | **Construido de punta a punta** (0 stubs encontrados) — profundidad equivalente a tier 2 pese a la clasificación original | Carga/exportación masiva |
| 3 | `integrations-webhooks` | Esqueleto parcial: hashing/HMAC/rate-limit/verify implementados y testeados; dispatcher saliente y wrappers de Route Handler en stub | Webhooks + API keys por cliente |
| 3 | `dashboard-analytics` | **Construido de punta a punta** (0 stubs encontrados) salvo el `KpiDataProvider` inyectable por diseño — profundidad equivalente a tier 2 pese a la clasificación original | KPIs con visibilidad por rol |
| 3 | `feature-flags` | Esqueleto parcial: evaluador y caché implementados y testeados; `FlagStore`/servicio real y Server Actions de mutación en stub | Activación de funcionalidades por cliente |
| 3 | `support-tickets` | Esqueleto parcial: máquina de estados y SLA implementados y testeados; wiring de acciones/CRUD/notificaciones pendiente de costuras del consumidor | Soporte interno/feedback |
| 3 | `deduplication` | Esqueleto parcial: guard de tenant, normalización y similarity implementados y testeados; blocking/matching/merge en stub | Detección de contactos duplicados |

Estado verificado contra el filesystem real el 2026-07-14 (no solo los resúmenes de texto
de cada agente) — `docs/ESTADO-BUILD-NOCTURNO.md` tiene el detalle completo, los hallazgos
de seguridad pendientes de revisión humana, y el orden de prioridad de revisión.
