# modulos-reutilizables

Monorepo de paquetes reutilizables para acelerar el arranque de proyectos nuevos en Dev-V2T
(Next.js + Supabase), evitando reescribir seguridad, CRUD y reglas de negocio en cada cliente.

## Por qué existe

Con varios proyectos activos (SaaSConcesionarias, AceleraCon, SGC, SuperMix-CRM, ...), cada
proyecto nuevo repite el mismo trabajo de fontanería: auth, autorización, validación, auditoría,
CRUD, notificaciones, reportes, etc. Este repo empaqueta esas piezas como **paquetes
independientes**, no como una plantilla monolítica para clonar y editar.

Hay un antecedente directo — `Dev-V2T/TEMPLATE-Crud` — que ya resuelve muy bien la parte de
seguridad Zero-Trust (ver `docs/ARQUITECTURA.md` para el detalle de qué se reutilizó y qué se
separó de ahí). La diferencia principal: acá el núcleo de seguridad y el kit de CRUD son **dos
paquetes distintos**, no uno solo — así un proyecto puede llevarse la seguridad sin el patrón de
CRUD específico, o viceversa.

## Principio rector

**Seguridad transversal, no un módulo más.** Cada paquete funcional (`business-rules`,
`notifications`, `reports-export`, etc.) se construye *sobre* `security-core` y expone únicamente
operaciones que ya pasaron por autenticación, autorización y auditoría — nunca accesos crudos a
datos por fuera de ese pipeline.

## Estructura

```
packages/
  security-core/        ← auth, authz (RBAC/ABAC), validación, auditoría, config, headers.
                           NO conoce CRUD ni ninguna entidad de negocio.
  crud-kit/              ← factory de CRUD genérico construido SOBRE security-core. Opcional:
                           un proyecto puede usar security-core sin este paquete.
  business-rules/        ← motor de reglas / máquina de estados configurable.
  notifications/         ← envío de email/SMS/push desacoplado del proveedor.
  audit-compliance/       ← retención, consentimientos, exportación de datos personales.
  reports-export/        ← generación de PDF/Excel desde definiciones de columnas.
  scheduling/            ← agendamiento, turnos, recordatorios.
  document-management/   ← versionado y control de acceso a documentos.
  user-management/       ← usuarios, equipos, invitaciones, jerarquías.
  import-export/         ← carga/exportación masiva de datos con validación.
  integrations-webhooks/ ← webhooks entrantes/salientes, API keys por cliente.
  dashboard-analytics/   ← KPIs con visibilidad según rol.
  feature-flags/         ← activación de funcionalidades por cliente.
  support-tickets/       ← soporte interno / feedback.
  deduplication/         ← detección de contactos duplicados.
docs/
  ARQUITECTURA.md        ← principios, qué se heredó de TEMPLATE-Crud y qué se cambió.
  PLAN-MODULOS.md        ← estado de cada paquete (investigado / construido / auditado / pendiente).
  ESTADO-BUILD-NOCTURNO.md ← qué se generó en la corrida automática y qué falta revisar a mano.
```

## Estado

Ver `docs/PLAN-MODULOS.md` y `docs/ESTADO-BUILD-NOCTURNO.md` para el detalle de qué está
profundamente investigado/auditado vs. qué es un esqueleto de diseño pendiente de desarrollo.

**Importante:** los paquetes de seguridad (`security-core`, `crud-kit`) fueron generados por un
proceso automatizado de investigación + construcción + auditoría adversarial, pero **no
reemplazan una revisión de seguridad humana** antes de usarse en un cliente real. Tratalos como
un borrador de muy buena calidad, no como código listo para producción sin revisión.
