-- =====================================================================
--  Actualización: apartar componentes, precios de compras y revisión de cajas.
--  Solo AGREGA columnas y una tabla nueva: no borra ni cambia nada de lo
--  que ya está guardado. Se puede correr más de una vez sin problema.
--  Pegar en Supabase → SQL Editor → Run.
-- =====================================================================

-- Lista de compras: cuánto costó en total, dónde se compró y quién pagó.
alter table public.shopping add column if not exists price   numeric(12,2);
alter table public.shopping add column if not exists store   text;
alter table public.shopping add column if not exists paid_by text;
do $$ begin
  alter table public.shopping add constraint shopping_price_check check (price is null or price >= 0);
exception when duplicate_object then null; end $$;

-- Cajas: cuándo y quién la revisó por última vez.
alter table public.boxes add column if not exists reviewed_at timestamptz;
alter table public.boxes add column if not exists reviewed_by text;

-- Componentes apartados para un proyecto (siguen en la caja, pero no están libres).
create table if not exists public.reservations (
  id             uuid primary key default gen_random_uuid(),
  component_id   uuid not null references public.components(id) on delete cascade,
  component_name text not null,
  quantity       int not null check (quantity > 0),
  project_id     uuid references public.projects(id) on delete set null,
  reason         text not null default '',
  reserved_by    text,
  created_at     timestamptz not null default now(),
  released_at    timestamptz,
  release_kind   text check (release_kind in ('usado', 'soltado'))
);
create index if not exists reservations_activas_idx on public.reservations (component_id) where released_at is null;

grant select, insert, update, delete on public.reservations to authenticated;
revoke all on public.reservations from anon;
alter table public.reservations enable row level security;
drop policy if exists "solo miembros" on public.reservations;
create policy "solo miembros" on public.reservations for all to authenticated
  using (public.is_member()) with check (public.is_member());

do $$ begin
  alter publication supabase_realtime add table public.reservations;
exception when duplicate_object then null; end $$;

notify pgrst, 'reload schema';
