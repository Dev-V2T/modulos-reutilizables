# SQL de referencia — `@modulos/deduplication`

Este directorio es SQL de **referencia**, no se ejecuta automáticamente
desde el paquete npm (no hay CLI de migraciones acá). Copiar/adaptar el
contenido de `schema.sql` y `rls-policies.sql` a
`supabase/migrations/<timestamp>_dedup_schema.sql` del proyecto consumidor.

- `schema.sql`: tablas propias de este paquete (`dedup.match_candidates`,
  `dedup.duplicate_groups`, `dedup.duplicate_group_members`,
  `dedup.merge_log`). **No incluye una tabla de contactos** — la fuente de
  verdad de contactos/clientes es de la app consumidora (ver README raíz,
  decisión 2).
- `rls-policies.sql`: el límite real de aislamiento por tenant (y de
  visibilidad own/team/all sobre las sugerencias de duplicados). Asume un
  claim JWT `tenant_id` en `app_metadata` — ajustar el nombre si el proyecto
  consumidor ya usa otro esquema de multi-tenencia.

Requiere que el proyecto consumidor ya tenga desplegado
`@modulos/security-core` (Custom Access Token Hook poblando `permissions` en
el JWT) para que las policies de visibilidad funcionen.
