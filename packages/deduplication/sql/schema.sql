-- schema.sql
-- SQL de referencia, NO se ejecuta desde el paquete npm. Copiar/adaptar a
-- supabase/migrations/ del proyecto consumidor. Ver README §"Estructura de
-- datos" para el razonamiento y §"Decisiones y supuestos" (decisión 2) para
-- por qué este esquema NO incluye una tabla de contactos propia: la fuente
-- de verdad de "contactos/clientes" es de la app consumidora (ej. su propia
-- `public.contacts` o `public.clientes`); este paquete solo persiste sus
-- PROPIOS resultados de análisis (candidatos, grupos, log de fusiones) y
-- referencia contactos ajenos por `uuid` suelto, sin foreign key real (no
-- puede tenerla: no conoce el nombre de esa tabla en el proyecto consumidor).

create schema if not exists dedup;

-- Cada fila es un par de contactos que el algoritmo de matching (ver
-- core/matching.ts) consideró candidato a duplicado, con su score y
-- desglose por campo. Se persiste (en vez de mantenerse solo en memoria del
-- proceso batch) para que una UI de revisión pueda listar "duplicados
-- pendientes" sin tener que re-ejecutar el scan completo, y para trazar CUÁNDO
-- se detectó cada candidato.
create table if not exists dedup.match_candidates (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  contact_a_id uuid not null,
  contact_b_id uuid not null,
  score numeric(4, 3) not null check (score >= 0 and score <= 1),
  breakdown jsonb not null default '{}'::jsonb,
  computed_at timestamptz not null default now(),
  -- Un mismo par (sin importar el orden) no debería insertarse dos veces por
  -- corrida; el job de scan hace upsert sobre este índice.
  constraint match_candidates_unique_pair unique (tenant_id, contact_a_id, contact_b_id),
  -- Defensa en profundidad a nivel de fila: un candidato con contact_a_id =
  -- contact_b_id no tiene sentido (no se compara un contacto consigo mismo).
  constraint match_candidates_distinct_contacts check (contact_a_id <> contact_b_id)
);

create index if not exists match_candidates_tenant_score_idx
  on dedup.match_candidates (tenant_id, score desc);

-- Un grupo agrupa 2+ contactos que, tras clusterizar match_candidates
-- (ver clusterCandidatesIntoGroups() en core/matching.ts), se consideran
-- potencialmente el mismo contacto/cliente real. `status` sigue el ciclo de
-- vida: pending_review -> confirmed_duplicate|dismissed_not_duplicate ->
-- (si confirmed) merged.
create table if not exists dedup.duplicate_groups (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  status text not null default 'pending_review',
  suggested_survivor_contact_id uuid,
  max_pair_score numeric(4, 3) not null check (max_pair_score >= 0 and max_pair_score <= 1),
  reviewed_by_user_id uuid,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists duplicate_groups_tenant_status_idx
  on dedup.duplicate_groups (tenant_id, status);

-- Miembros de un grupo. `tenant_id` se repite acá (denormalizado respecto a
-- `duplicate_groups.tenant_id`) A PROPÓSITO: permite un CHECK/trigger que
-- valida que ningún miembro pertenezca a un tenant distinto del grupo, sin
-- depender de un JOIN — ver el trigger más abajo. Es la misma filosofía de
-- "no confiar en una sola capa" que ya aplica RLS en el resto de este
-- monorepo.
create table if not exists dedup.duplicate_group_members (
  group_id uuid not null references dedup.duplicate_groups (id) on delete cascade,
  tenant_id uuid not null,
  contact_id uuid not null,
  primary key (group_id, contact_id)
);

create index if not exists duplicate_group_members_contact_idx
  on dedup.duplicate_group_members (tenant_id, contact_id);

-- Trigger de defensa en profundidad (ver README, decisión 1): rechaza a
-- nivel de base de datos cualquier INSERT de un miembro cuyo tenant_id no
-- coincida con el de su grupo, incluso si alguna capa de aplicación se
-- equivocó antes de llegar acá.
create or replace function dedup.check_member_tenant_matches_group()
returns trigger
language plpgsql
as $$
declare
  group_tenant_id uuid;
begin
  select tenant_id into group_tenant_id
  from dedup.duplicate_groups
  where id = new.group_id;

  if group_tenant_id is null then
    raise exception 'dedup.duplicate_group_members: grupo % no existe', new.group_id;
  end if;

  if new.tenant_id <> group_tenant_id then
    raise exception
      'dedup.duplicate_group_members: tenant_id % del miembro no coincide con tenant_id % del grupo %',
      new.tenant_id, group_tenant_id, new.group_id;
  end if;

  return new;
end;
$$;

drop trigger if exists duplicate_group_members_tenant_check on dedup.duplicate_group_members;
create trigger duplicate_group_members_tenant_check
  before insert or update on dedup.duplicate_group_members
  for each row execute function dedup.check_member_tenant_matches_group();

-- Log inmutable de fusiones efectivamente ejecutadas (executeMerge() en
-- core/merge.ts). Se conserva indefinidamente por motivos de auditoría/
-- soporte (ej. "¿por qué el contacto X ya no existe?"): nunca se actualiza
-- ni se borra una fila de este log, solo se inserta — ver revoke más abajo
-- en rls-policies.sql.
create table if not exists dedup.merge_log (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  group_id uuid references dedup.duplicate_groups (id),
  survivor_contact_id uuid not null,
  merged_contact_ids uuid[] not null,
  field_resolutions jsonb not null default '{}'::jsonb,
  merged_by_user_id uuid not null,
  merged_at timestamptz not null default now()
);

create index if not exists merge_log_tenant_idx on dedup.merge_log (tenant_id);
