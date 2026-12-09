import type ExcelJS from "exceljs";

import {
  ESTADO_PARTIDA,
  MOTIVO_SOLO_PLATAFORMA,
  type PartidaPendiente,
  type ResultadoConciliacion,
} from "./conciliar";

/**
 * Excel de la conciliación 1330, generado en el navegador. Reemplaza la hoja "Conciliación"
 * del proceso manual: una fila por partida pendiente (no por tercero), con sus observaciones.
 */

const C = {
  titulo: "FF0F172A",
  primarioSuave: "FFE0F2FE",
  tenue: "FF64748B",
  borde: "FFE2E8F0",
  blanco: "FFFFFFFF",
  ok: "FFECFDF5",
  atencion: "FFFFFBEB",
  revisar: "FFFFF1F2",
} as const;

const FMT_MONEDA = '"$" #,##0;[Red]-"$" #,##0';
const FMT_FECHA = "dd/mm/yyyy";

const fill = (argb: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });

function isoADate(iso: string | null): Date | null {
  if (!iso) return null;
  const [y, m, d] = iso.split("-").map(Number);
  return y && m && d ? new Date(Date.UTC(y, m - 1, d)) : null;
}

function encabezado(hoja: ExcelJS.Worksheet, columnas: number, titulo: string, subtitulo: string) {
  hoja.mergeCells(1, 1, 1, columnas);
  const t = hoja.getCell(1, 1);
  t.value = titulo;
  t.font = { size: 14, bold: true, color: { argb: C.blanco } };
  t.fill = fill(C.titulo);
  t.alignment = { vertical: "middle", indent: 1 };
  hoja.getRow(1).height = 28;
  hoja.mergeCells(2, 1, 2, columnas);
  const s = hoja.getCell(2, 1);
  s.value = subtitulo;
  s.font = { size: 10, italic: true, color: { argb: C.tenue } };
  s.fill = fill(C.primarioSuave);
}

function tabla(
  hoja: ExcelJS.Worksheet,
  columnas: { titulo: string; ancho: number; fmt?: string }[],
  filas: (string | number | Date | null)[][],
) {
  const cab = hoja.getRow(4);
  columnas.forEach((c, i) => {
    const cell = cab.getCell(i + 1);
    cell.value = c.titulo;
    cell.font = { bold: true, color: { argb: C.blanco } };
    cell.fill = fill(C.titulo);
    cell.alignment = { vertical: "middle", wrapText: true };
    hoja.getColumn(i + 1).width = c.ancho;
    if (c.fmt) hoja.getColumn(i + 1).numFmt = c.fmt;
  });
  filas.forEach((f, i) => {
    const row = hoja.getRow(5 + i);
    f.forEach((v, j) => {
      row.getCell(j + 1).value = v;
      row.getCell(j + 1).border = { bottom: { style: "thin", color: { argb: C.borde } } };
    });
  });
  hoja.views = [{ state: "frozen", ySplit: 4 }];
  if (filas.length > 0) hoja.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4 + filas.length, column: columnas.length } };
}

const movimientosTexto = (p: PartidaPendiente) =>
  p.movimientos
    .map((a) => `${a.mov.fecha ?? ""} ${a.mov.tipo} ${a.mov.numero}: ${a.valor.toLocaleString("es-CO")}`)
    .join("\n");

export async function descargarConciliacionExcel(params: {
  resultado: ResultadoConciliacion;
  archivo: string;
  fuentePlataforma: string;
  generado: Date;
}) {
  const { resultado: r } = params;
  const { default: ExcelJSLib } = await import("exceljs");
  const wb = new ExcelJSLib.Workbook();
  wb.created = params.generado;
  const sub = `Archivo: ${params.archivo} · Plataforma: ${params.fuentePlataforma} · Generado ${params.generado.toLocaleString("es-CO")}`;

  // Resumen
  const res = wb.addWorksheet("Resumen");
  encabezado(res, 3, "Conciliación anticipos a trabajadores 1330", sub);
  const t = r.totales;
  const filasRes: [string, number | string, string?][] = [
    ["Movimientos leídos", t.movimientos],
    ["Terceros", t.terceros],
    ["Débitos", t.debito, FMT_MONEDA],
    ["Créditos", t.credito, FMT_MONEDA],
    ["Diferencia NetSuite", t.diferencia, FMT_MONEDA],
    ["Terceros con diferencia", r.conDiferencia.length],
    ["Partidas pendientes", t.partidas],
    ...(Object.keys(ESTADO_PARTIDA) as (keyof typeof ESTADO_PARTIDA)[]).map(
      (e) => [`${ESTADO_PARTIDA[e].label} (${t.porEstado[e].n})`, t.porEstado[e].valor, FMT_MONEDA] as [string, number, string],
    ),
    ["Partidas con tercero errado", t.tercerosErrados],
    ["Registros pendientes en plataforma sin saldo en NetSuite", t.soloPlataforma],
  ];
  filasRes.forEach(([k, v, fmt], i) => {
    const row = res.getRow(4 + i);
    row.getCell(1).value = k;
    row.getCell(1).font = { bold: true };
    row.getCell(2).value = v;
    if (fmt) row.getCell(2).numFmt = fmt;
  });
  res.getColumn(1).width = 52;
  res.getColumn(2).width = 22;

  // Partidas pendientes
  const par = wb.addWorksheet("Partidas pendientes");
  const colsPar = [
    { titulo: "Tercero", ancho: 40 },
    { titulo: "NIT/CC", ancho: 14 },
    { titulo: "RQ / llave", ancho: 14 },
    { titulo: "Documento", ancho: 28 },
    { titulo: "Fecha", ancho: 12, fmt: FMT_FECHA },
    { titulo: "Descripción", ancho: 48 },
    { titulo: "Pendiente NetSuite", ancho: 16, fmt: FMT_MONEDA },
    { titulo: "Estado", ancho: 26 },
    { titulo: "RQ plataforma", ancho: 14 },
    { titulo: "Valor plataforma", ancho: 16, fmt: FMT_MONEDA },
    { titulo: "Diferencia", ancho: 14, fmt: FMT_MONEDA },
    { titulo: "Falta", ancho: 24 },
    { titulo: "Observación 1", ancho: 20 },
    { titulo: "Observación 2", ancho: 32 },
    { titulo: "Fecha final", ancho: 12, fmt: FMT_FECHA },
    { titulo: "Seguimiento", ancho: 12 },
    { titulo: "Días vencido", ancho: 10 },
    { titulo: "Cruza con tercero", ancho: 36 },
    { titulo: "Advertencias", ancho: 50 },
    { titulo: "Movimientos", ancho: 60 },
  ];
  tabla(
    par,
    colsPar,
    r.partidas.map((p) => [
      p.tercero,
      p.nit,
      p.llave,
      p.documento,
      isoADate(p.fecha),
      p.descripcion,
      p.valor,
      ESTADO_PARTIDA[p.estado].label,
      p.plataforma?.requerimiento ?? null,
      p.plataforma?.valor ?? null,
      p.plataforma?.valor != null ? p.valor - p.plataforma.valor : null,
      p.plataforma?.falta ?? null,
      p.plataforma?.observacion1 ?? null,
      p.plataforma?.observacion2 || null,
      isoADate(p.plataforma?.fechaFinal ?? null),
      p.plataforma?.seguimiento ?? null,
      p.plataforma?.diasVencido ?? null,
      p.cruzaCon?.tercero ?? null,
      p.advertencias.join("\n") || null,
      movimientosTexto(p),
    ]),
  );
  r.partidas.forEach((p, i) => {
    par.getRow(5 + i).getCell(8).fill = fill(C[ESTADO_PARTIDA[p.estado].tono]);
    for (const c of [6, 19, 20]) par.getRow(5 + i).getCell(c).alignment = { wrapText: true, vertical: "top" };
  });

  // Terceros con diferencia (la tabla dinámica, solo lo que no cuadra)
  const ter = wb.addWorksheet("Terceros con diferencia");
  tabla(
    ter,
    [
      { titulo: "Tercero", ancho: 44 },
      { titulo: "Débito", ancho: 18, fmt: FMT_MONEDA },
      { titulo: "Crédito", ancho: 18, fmt: FMT_MONEDA },
      { titulo: "Diferencia", ancho: 18, fmt: FMT_MONEDA },
      { titulo: "Partidas", ancho: 10 },
      { titulo: "Explicado por partidas", ancho: 20, fmt: FMT_MONEDA },
      { titulo: "Valor en plataforma", ancho: 20, fmt: FMT_MONEDA },
      { titulo: "RQ pendientes", ancho: 40 },
    ],
    r.conDiferencia.map((x) => [
      x.tercero,
      x.debito,
      x.credito,
      x.diferencia,
      x.partidas.length,
      x.partidas.reduce((s, p) => s + p.valor, 0),
      x.valorPlataforma,
      x.partidas.map((p) => p.llave ?? p.documento).join(", "),
    ]),
  );

  // Solo plataforma
  const sol = wb.addWorksheet("Solo en plataforma");
  tabla(
    sol,
    [
      { titulo: "Colaborador", ancho: 40 },
      { titulo: "Requerimiento", ancho: 16 },
      { titulo: "Valor", ancho: 16, fmt: FMT_MONEDA },
      { titulo: "Falta", ancho: 24 },
      { titulo: "Observación 1", ancho: 20 },
      { titulo: "Observación 2", ancho: 30 },
      { titulo: "Motivo", ancho: 26 },
      { titulo: "Detalle", ancho: 56 },
      { titulo: "Tercero en NetSuite", ancho: 44 },
    ],
    r.soloPlataforma.map((s) => [
      s.registro.nombre,
      s.registro.requerimiento,
      s.registro.valor,
      s.registro.falta,
      s.registro.observacion1,
      s.registro.observacion2 || null,
      MOTIVO_SOLO_PLATAFORMA[s.motivo],
      s.detalle,
      s.tercero,
    ]),
  );

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `Conciliacion anticipos 1330 - ${params.generado.toISOString().slice(0, 10)}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
