-- =====================================================================
--  Actualización: sumar y restar cantidades sin que se pisen los cambios.
--  Solo AGREGA una función: no borra ni cambia nada de lo que ya está
--  guardado. Se puede correr más de una vez sin problema.
--  Correr ANTES de publicar la versión inv-v10 de la app.
--  Pegar en Supabase → SQL Editor → Run.
-- =====================================================================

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
