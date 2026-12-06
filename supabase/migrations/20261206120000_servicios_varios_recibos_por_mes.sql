-- Servicios públicos: varios recibos del mismo servicio en un mes.
--
-- Algunas referencias (p. ej. 1014268544) a veces traen dos recibos en el mismo mes. Antes solo se
-- permitía uno por servicio y mes. Ahora se permiten varios siempre que sean distintos: no puede
-- haber dos del mismo servicio y mes con el mismo valor y la misma fecha de corte (eso sería el
-- mismo recibo cargado dos veces).

alter table servicios_publicos.recibos drop constraint recibos_un_recibo_por_mes;

create unique index recibos_distintos_por_mes on servicios_publicos.recibos
  (servicio_id, mes, coalesce(valor, -1), coalesce(fecha_corte, '-infinity'::date));

create index recibos_servicio_mes_idx on servicios_publicos.recibos (servicio_id, mes);

-- preparar_mes usaba "on conflict (servicio_id, mes)": ahora crea el pendiente solo para los
-- servicios activos que no tienen ningún recibo en el mes.
create or replace function servicios_publicos.preparar_mes(p_mes date)
returns integer
language sql
set search_path = ''
as $$
  with mes as (
    select date_trunc('month', p_mes::timestamp)::date as inicio
  ),
  nuevos as (
    insert into servicios_publicos.recibos (servicio_id, mes, referencia, fecha_corte)
    select
      s.id,
      m.inicio,
      s.referencia,
      case when s.dia_corte is not null then
        m.inicio + (least(s.dia_corte, extract(day from (m.inicio + interval '1 month - 1 day'))::int) - 1)
      end
    from servicios_publicos.servicios s
    cross join mes m
    where s.activo
      and not exists (
        select 1 from servicios_publicos.recibos r
        where r.servicio_id = s.id and r.mes = m.inicio
      )
    on conflict do nothing
    returning 1
  )
  select count(*)::int from nuevos;
$$;

notify pgrst, 'reload schema';
