-- =====================================================================
--  Inventario de componentes — base de datos (Supabase / PostgreSQL)
--  Pegar TODO este archivo en Supabase → SQL Editor → Run.
--  Se puede volver a correr sin dañar datos (usa "if not exists").
-- =====================================================================

-- ---------- 1. Miembros autorizados (los tres del grupo) --------------
create table if not exists public.members (
  email text primary key,
  name  text not null
);

-- Los tres integrantes. Deben coincidir con los usuarios creados en
-- Authentication → Users y con USUARIOS en js/config.js.
insert into public.members (email, name) values
  ('manuel.cruz@inventario.example',      'Manuel Cruz'),
  ('mabel.rincon@inventario.example',     'Mabel Rincón'),
  ('juan.montealegre@inventario.example', 'Juan Montealegre')
on conflict (email) do update set name = excluded.name;

-- ¿El usuario que hace la consulta es uno de los tres?
create or replace function public.is_member()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.members
    where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

-- ---------- 2. Cajas -------------------------------------------------
create table if not exists public.boxes (
  number      int primary key check (number > 0),
  description text not null default '',
  photo_url   text,
  created_at  timestamptz not null default now()
);
alter table public.boxes add column if not exists photo_url text;  -- foto de la caja

-- ---------- 3. Componentes ------------------------------------------
-- "key" es el nombre normalizado (sin mayúsculas, espacios ni guiones).
-- Es ÚNICO: así nunca quedan dos fichas del mismo componente.
create table if not exists public.components (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  key         text not null unique,
  aliases     text[] not null default '{}',
  category    text not null default 'Otros',
  box         int references public.boxes(number) on update cascade on delete set null,
  quantity    int not null default 1 check (quantity >= 0),
  notes       text not null default '',
  photo_url   text,
  created_by  text,
  created_at  timestamptz not null default now(),
  updated_by  text,
  updated_at  timestamptz not null default now()
);

-- ---------- 4. Observaciones (comentarios por componente) -----------
create table if not exists public.observations (
  id           uuid primary key default gen_random_uuid(),
  component_id uuid not null references public.components(id) on delete cascade,
  author       text,
  text         text not null,
  created_at   timestamptz not null default now()
);

-- ---------- 5. Préstamos --------------------------------------------
create table if not exists public.loans (
  id               uuid primary key default gen_random_uuid(),
  component_id     uuid references public.components(id) on delete set null,
  component_name   text not null,
  box              int,
  quantity         int not null default 1 check (quantity > 0),
  borrower_kind    text not null check (borrower_kind in ('miembro', 'externo')),
  borrower_name    text not null,
  borrower_contact text not null default '',
  lent_by          text,
  lent_at          timestamptz not null default now(),
  due_at           date,
  returned_at      timestamptz,
  notes            text not null default ''
);

-- ---------- 6. Novedades (historial de todo lo que pasa) -------------
create table if not exists public.activity (
  id             uuid primary key default gen_random_uuid(),
  kind           text not null,
  component_id   uuid,
  component_name text,
  actor_email    text,
  actor_name     text,
  detail         text not null default '',
  created_at     timestamptz not null default now()
);
create index if not exists activity_created_idx on public.activity (created_at desc);

-- ---------- 7. Suscripciones a notificaciones push -------------------
create table if not exists public.push_subscriptions (
  endpoint     text primary key,
  user_email   text not null,
  subscription jsonb not null,
  created_at   timestamptz not null default now()
);

-- ---------- 7b. Proyectos revisados por la IA ------------------------
create table if not exists public.projects (
  id          uuid primary key default gen_random_uuid(),
  title       text not null,
  description text not null,
  result      jsonb not null default '{}',
  model       text,
  created_by  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ---------- 8. Seguridad: solo los tres miembros ven y editan ---------
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant execute on function public.is_member() to authenticated;
revoke all on all tables in schema public from anon;

do $$
declare t text;
begin
  foreach t in array array['boxes','components','observations','loans','activity','push_subscriptions','projects']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "solo miembros" on public.%I', t);
    execute format(
      'create policy "solo miembros" on public.%I for all to authenticated
         using (public.is_member()) with check (public.is_member())', t);
  end loop;
end $$;

alter table public.members enable row level security;
drop policy if exists "miembros se ven" on public.members;
create policy "miembros se ven" on public.members
  for select to authenticated using (public.is_member());

-- ---------- 9. Fotos (Storage) ---------------------------------------
insert into storage.buckets (id, name, public)
values ('fotos', 'fotos', true)
on conflict (id) do nothing;

drop policy if exists "miembros ven fotos" on storage.objects;
create policy "miembros ven fotos" on storage.objects
  for select to authenticated
  using (bucket_id = 'fotos' and public.is_member());

drop policy if exists "miembros suben fotos" on storage.objects;
create policy "miembros suben fotos" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'fotos' and public.is_member());

drop policy if exists "miembros cambian fotos" on storage.objects;
create policy "miembros cambian fotos" on storage.objects
  for update to authenticated
  using (bucket_id = 'fotos' and public.is_member());

drop policy if exists "miembros borran fotos" on storage.objects;
create policy "miembros borran fotos" on storage.objects
  for delete to authenticated
  using (bucket_id = 'fotos' and public.is_member());

-- ---------- 10. Tiempo real (que los cambios lleguen al instante) -----
do $$
declare t text;
begin
  foreach t in array array['boxes','components','observations','loans','activity','projects']
  loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null;
    end;
  end loop;
end $$;

-- ---------- 11. Lista de compras, fichas técnicas y enlace público ---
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

-- ---------- 12. Apartados, precios de compras y revisión de cajas ---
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

-- ---------- 13. Sumar y restar cantidades sin pisarse ---------------
-- La app manda solo el cambio (+3, -2) y la base hace la cuenta con la cantidad
-- de ese momento: si dos personas cambian lo mismo a la vez, no se pierde nada.
--  p_exigir = true : si no alcanza, no cambia nada y avisa.
--  p_exigir = false: si no alcanza, queda en 0.
-- Corre con los permisos de quien la llama, así que aplica la regla "solo miembros".
create or replace function public.ajustar_cantidad(p_id uuid, p_delta int, p_quien text, p_exigir boolean default true)
returns public.components
language plpgsql
security invoker
set search_path = ''
as $$
declare fila public.components;
begin
  update public.components
     set quantity = greatest(0, quantity + p_delta), updated_by = p_quien, updated_at = now()
   where id = p_id and (not p_exigir or quantity + p_delta >= 0)
  returning * into fila;
  if not found then
    if exists (select 1 from public.components where id = p_id) then
      raise exception 'No alcanza: alguien más sacó unidades hace un momento. Revisa cuántas quedan.';
    end if;
    raise exception 'Ese componente ya no existe.';
  end if;
  return fila;
end $$;

revoke all on function public.ajustar_cantidad(uuid, int, text, boolean) from public, anon;
grant execute on function public.ajustar_cantidad(uuid, int, text, boolean) to authenticated;

notify pgrst, 'reload schema';
