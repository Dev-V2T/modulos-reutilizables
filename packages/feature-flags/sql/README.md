# SQL de referencia — `@modulos/feature-flags`

Estos archivos **no se ejecutan** desde el paquete npm (ni desde `pnpm
install`, ni desde ningún script). Son referencia para copiar a
`supabase/migrations/` del proyecto consumidor y adaptar nombres de
columnas/tipos (especialmente `tenant_id`, que acá queda genérico como
`uuid`) a su modelo real.

- `schema.sql`: `feature_flag_definitions` (una fila por flag, con su kill
  switch global) + `feature_flag_overrides` (una fila por par
  flag×tenant, con su propio kill switch y un `reason` obligatorio de al
  menos 10 caracteres — ver README principal, "Decisiones y supuestos" §5).
- `rls-policies.sql`: lectura abierta a cualquier autenticado (un flag "que
  existe" no es sensible en sí mismo), escritura cerrada por completo vía
  RLS — toda mutación real pasa por las Server Actions de
  `src/security/actions.ts`, que usan el cliente admin de `security-core`
  DESPUÉS de `can()` + MFA fresco, nunca el cliente RLS-limitado del
  usuario.

Ambos archivos asumen `auth.uid()`/`auth.users` de Supabase Auth, mismo
supuesto que el resto del ecosistema (`security-core`, `scheduling`, etc.).
