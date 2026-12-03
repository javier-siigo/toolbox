-- Servicios públicos: servicios obligatorios.
--
-- Un servicio obligatorio debe quedar registrado (o pagado) todos los meses. La página muestra a
-- la contadora cuáles faltan en el mes. Se marca y desmarca desde "Servicios" en el portal.

alter table servicios_publicos.servicios
  add column obligatorio boolean not null default false;

-- Lista inicial entregada por el área contable (diciembre 2026), por referencia.
update servicios_publicos.servicios
set obligatorio = true
where referencia in (
  '180000915',    -- Troncal SIP
  '180068684',
  '10433499891',  -- Overbudget
  '10439572701',
  '10439572671',
  '10439572581',
  '10081476051',
  '1014268544',
  '180126243',
  '10439657151',
  '1309296-3',    -- KR 18 No 79A-42 Apto 201
  '1309298-7',    -- KR 18 No 79A-42 Apto 302
  '0523396-1',    -- KR 18 No 79A-42 Apto 101
  '181154929',    -- tele 45905989
  '181163278'
);

notify pgrst, 'reload schema';
