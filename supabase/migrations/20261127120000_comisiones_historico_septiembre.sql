-- Septiembre 2026 desde "Reconocimiento gasto de comisiones (2026)": la hoja
-- Septiembre (comisiones C37:C40, facturación C13:C18) y el ingreso de
-- septiembre de cada cohorte (filas 27-28 de cada hoja, columna del mes; las
-- cohortes 2025 salen del Excel 2025).
--
-- Septiembre no se cerró en el portal; sin estos datos el cierre de octubre
-- no tiene la cohorte de septiembre ni la amortización de septiembre de las
-- demás cohortes. Con ellos el portal reproduce la fila 42 de las hojas (total
-- 2.181.156.103,86) con diferencias de centavos.
--
-- Solo inserta lo que no exista, para no pisar datos cargados en el portal.

insert into comisiones.periodo_valores (periodo, concepto_id, valor)
select '2026-09', c.id, v.valor
from (values
  ('Comisiones ventas', 1660020801.00),
  ('Incentivos', 0.00),
  ('Bonificaciones ventas', 401219022.00),
  ('Comisiones por ventas cruce', 14079500.50)
) as v(nombre, valor)
join comisiones.conceptos c on lower(btrim(c.nombre)) = lower(v.nombre)
on conflict (periodo, concepto_id) do nothing;

insert into comisiones.bases (periodo, prefijo, facturas, notas_credito) values
  ('2026-09', 'F94', 11373015250.00, 1680602849.75),
  ('2026-09', 'F93', 1214486882.00, 43858495.00)
on conflict (periodo, prefijo) do nothing;

insert into comisiones.reconocimientos (cohorte, periodo, prefijo, ingreso, pendiente_ingreso, fuente) values
  ('2025-01', '2026-09', 'F94', 249694.25, null, 'excel'),
  ('2025-01', '2026-09', 'F93', 0.00, null, 'excel'),
  ('2025-06', '2026-09', 'F94', 798205.71, null, 'excel'),
  ('2025-06', '2026-09', 'F93', 0.00, null, 'excel'),
  ('2025-07', '2026-09', 'F94', 1366764.57, null, 'excel'),
  ('2025-07', '2026-09', 'F93', 0.00, null, 'excel'),
  ('2025-08', '2026-09', 'F94', 19219182.34, null, 'excel'),
  ('2025-08', '2026-09', 'F93', 0.00, null, 'excel'),
  ('2025-09', '2026-09', 'F94', 214332524.16, null, 'excel'),
  ('2025-09', '2026-09', 'F93', 47715.92, null, 'excel'),
  ('2025-10', '2026-09', 'F94', 673354938.23, null, 'excel'),
  ('2025-10', '2026-09', 'F93', 78694102.43, null, 'excel'),
  ('2025-11', '2026-09', 'F94', 609212552.29, null, 'excel'),
  ('2025-11', '2026-09', 'F93', 71559124.88, null, 'excel'),
  ('2025-12', '2026-09', 'F94', 694638106.50, null, 'excel'),
  ('2025-12', '2026-09', 'F93', 103430069.38, null, 'excel'),
  ('2026-01', '2026-09', 'F94', 892338469.40, null, 'excel'),
  ('2026-01', '2026-09', 'F93', 93916313.08, null, 'excel'),
  ('2026-02', '2026-09', 'F94', 834918073.72, null, 'excel'),
  ('2026-02', '2026-09', 'F93', 73476675.24, null, 'excel'),
  ('2026-03', '2026-09', 'F94', 843357221.59, null, 'excel'),
  ('2026-03', '2026-09', 'F93', 79439969.58, null, 'excel'),
  ('2026-04', '2026-09', 'F94', 816461598.35, null, 'excel'),
  ('2026-04', '2026-09', 'F93', 76518399.92, null, 'excel'),
  ('2026-05', '2026-09', 'F94', 790557489.52, null, 'excel'),
  ('2026-05', '2026-09', 'F93', 69627081.02, null, 'excel'),
  ('2026-06', '2026-09', 'F94', 728097381.78, null, 'excel'),
  ('2026-06', '2026-09', 'F93', 71504372.27, null, 'excel'),
  ('2026-07', '2026-09', 'F94', 863377679.16, null, 'excel'),
  ('2026-07', '2026-09', 'F93', 71666658.89, null, 'excel'),
  ('2026-08', '2026-09', 'F94', 1105739679.28, null, 'excel'),
  ('2026-08', '2026-09', 'F93', 90292193.40, null, 'excel'),
  ('2026-09', '2026-09', 'F94', 1106774106.25, null, 'excel'),
  ('2026-09', '2026-09', 'F93', 253653924.61, null, 'excel')
on conflict (cohorte, periodo, prefijo) do nothing;
