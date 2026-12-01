-- Modelos de grupo da Gestao de Grupos (antes no Supabase, que saiu do ar em 2026-12).
-- Aplicar como administrador no banco groups_db. Idempotente: pode rodar de novo.
--
-- O dono das tabelas e o administrador; o app entra com a role groups_app, que so
-- le e grava linhas. Assim uma falha no app nao consegue alterar a estrutura.

create table if not exists public.group_templates (
  id uuid primary key default gen_random_uuid(),
  -- Sem default de proposito: o app e multi-conta e toda linha tem que dizer de quem e.
  account_id integer not null check (account_id > 0),
  name text not null check (length(name) between 1 and 80),
  group_name_base text not null default '' check (length(group_name_base) <= 100),
  description text not null default '' check (length(description) <= 512),
  participants jsonb not null default '[]'::jsonb
    check (jsonb_typeof(participants) = 'array'), -- [{ name, phone_number }]
  announce boolean not null default false,
  restrict boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists group_templates_account_idx
  on public.group_templates (account_id, created_at);

create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;

drop trigger if exists group_templates_set_updated_at on public.group_templates;
create trigger group_templates_set_updated_at
  before update on public.group_templates
  for each row execute function public.set_updated_at();

revoke all on schema public from public;
revoke all on all tables in schema public from public;
grant usage on schema public to groups_app;
grant select, insert, update, delete on public.group_templates to groups_app;
