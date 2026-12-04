-- =====================================================================
--  Actualización: lista de compras, fichas técnicas y enlace público.
--  Solo AGREGA columnas y tablas nuevas: no borra ni cambia nada de lo
--  que ya está guardado. Se puede correr más de una vez sin problema.
--  Pegar en Supabase → SQL Editor → Run.
-- =====================================================================

-- Mínimo de cada componente: si quedan menos, aparece en la lista de compras.
alter table public.components add column if not exists min_quantity int;
do $$ begin
  alter table public.components add constraint components_min_quantity_check check (min_quantity is null or min_quantity >= 0);
exception when duplicate_object then null; end $$;

-- Cosas para comprar que se agregan a mano (o desde un proyecto).
create table if not exists public.shopping (
  id           uuid primary key default gen_random_uuid(),
  name         text not null,
  quantity     int not null default 1 check (quantity > 0),
  notes        text not null default '',
  component_id uuid references public.components(id) on delete set null,
  added_by     text,
  bought_by    text,
  bought_at    timestamptz,
  created_at   timestamptz not null default now()
);

-- Ficha técnica de cada componente (la arma la IA una sola vez y queda guardada).
create table if not exists public.datasheets (
  component_id uuid primary key references public.components(id) on delete cascade,
  data         jsonb not null,
  model        text,
  updated_at   timestamptz not null default now()
);

-- Enlaces para que personas de afuera vean lo que hay y pidan prestado.
create table if not exists public.public_links (
  token      text primary key,
  active     boolean not null default true,
  created_by text,
  created_at timestamptz not null default now()
);

-- Solicitudes de préstamo que llegan por el enlace.
create table if not exists public.loan_requests (
  id                uuid primary key default gen_random_uuid(),
  component_id      uuid references public.components(id) on delete set null,
  component_name    text not null,
  quantity          int not null default 1 check (quantity > 0),
  requester_name    text not null,
  requester_contact text not null,
  message           text not null default '',
  status            text not null default 'pendiente' check (status in ('pendiente', 'aprobada', 'rechazada')),
  handled_by        text,
  handled_at        timestamptz,
  loan_id           uuid,
  link_token        text,
  created_at        timestamptz not null default now()
);
create index if not exists loan_requests_created_idx on public.loan_requests (created_at desc);

-- Seguridad: igual que las demás tablas, solo los miembros. Las personas
-- de afuera NO entran a la base: pasan por la función "publico".
grant select, insert, update, delete on public.shopping, public.datasheets, public.public_links, public.loan_requests to authenticated;
revoke all on public.shopping, public.datasheets, public.public_links, public.loan_requests from anon;
do $$
declare t text;
begin
  foreach t in array array['shopping','datasheets','public_links','loan_requests']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "solo miembros" on public.%I', t);
    execute format(
      'create policy "solo miembros" on public.%I for all to authenticated
         using (public.is_member()) with check (public.is_member())', t);
  end loop;
end $$;

-- Tiempo real para la lista de compras, las solicitudes y los enlaces.
do $$
declare t text;
begin
  foreach t in array array['shopping','loan_requests','public_links']
  loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null;
    end;
  end loop;
end $$;

notify pgrst, 'reload schema';
