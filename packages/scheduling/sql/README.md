# SQL de referencia — `@modulos/scheduling`

Estos archivos **no se ejecutan** desde el paquete npm (ni desde `pnpm
install`, ni desde ningún script). Son referencia para copiar a
`supabase/migrations/` del proyecto consumidor y adaptar nombres de
columnas/claims a su modelo real.

- `schema.sql`: tablas (`appointments`, `recurrence_rules`,
  `appointment_instances`, `reminders`) + el `EXCLUDE USING gist` que
  previene doble-reserva a nivel de base de datos (el límite real, no el
  chequeo de `findConflicts()` en TypeScript).
- `rls-policies.sql`: políticas RLS de ejemplo para visibilidad por
  rol/equipo (own/team/all), asumiendo claims JWT `permissions` y
  `team_member_ids`. **Es el límite real de qué filas ve cada query** —
  `resolveVisibilityScope()` del lado TypeScript es un gate grueso, no un
  reemplazo de esto. Ver README principal, "Decisiones y supuestos".

Ambos archivos asumen `auth.uid()`/`auth.jwt()` de Supabase Auth.
