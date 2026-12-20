-- Función que usa la tarea de GitHub (.github/workflows/mantener-activo.yml)
-- para que Supabase no pause el proyecto. No lee tablas ni devuelve datos.
-- (Ya está aplicada en el proyecto; este archivo queda de registro.)
create or replace function public.ping()
returns int
language sql
stable
set search_path = ''
as $$ select 1 $$;

revoke all on function public.ping() from public;
grant execute on function public.ping() to anon, authenticated;
