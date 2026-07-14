-- Políticas RLS de referencia — @modulos/feature-flags
-- Asume Supabase Auth (auth.uid()). No se ejecuta automáticamente. Ver
-- sql/README.md y README principal, "Decisiones y supuestos" §9 y §10.

alter table feature_flag_definitions enable row level security;
alter table feature_flag_overrides enable row level security;

-- Lectura: cualquier usuario autenticado puede LEER definiciones y
-- overrides. La evaluación de flags (evaluator.ts / service.ts) corre
-- server-side con el cliente autenticado normal del subject, no con el
-- admin client — "que un flag existe" no es en sí mismo un dato sensible.
-- Lo sensible es PODER CAMBIARLO (ver política de escritura abajo).
create policy feature_flag_definitions_select on feature_flag_definitions
  for select to authenticated using (true);

create policy feature_flag_overrides_select on feature_flag_overrides
  for select to authenticated using (true);

-- Escritura: deliberadamente SIN ninguna policy de insert/update/delete.
-- Con RLS activado, el default de Postgres para lo no cubierto por una
-- policy es deny — nadie escribe estas tablas vía el cliente anon/
-- autenticado normal. Toda mutación real pasa por las Server Actions de
-- security/actions.ts, que usan el cliente ADMIN (service role, bypassea
-- RLS) DESPUÉS de que can() + MFA fresco ya autorizaron al subject — mismo
-- patrón que security-core documenta para sus propias tablas de auditoría
-- (ver su sql/rls-helpers.sql).
