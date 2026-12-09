import * as XLSX from "xlsx";

import type { MovimientoNS, RegistroPlataforma } from "./conciliar";

/**
 * Lectura del Excel de la conciliación 1330. Busca las hojas por sus encabezados, no por su
 * nombre ni posición:
 *   - NetSuite: la hoja con TERCERO y DEBITO/CREDITO (reporte de movimientos de la 1330).
 *   - Plataforma (opcional): la hoja con Colaborador y Requerimiento, es decir, el Excel que
 *     descarga "Gestión y Legalización de Anticipos".
 * La "Tabla Dinámica" y la hoja "Conciliación" del proceso manual se ignoran.
 */

export interface LibroConciliacion {
  hojaNetsuite: string;
  movimientos: MovimientoNS[];
  /** null si el archivo no trae hoja de la plataforma. */
  hojaPlataforma: string | null;
  plataforma: RegistroPlataforma[] | null;
}

type Celda = string | number | boolean | Date | null;

const norm = (v: unknown) =>
  String(v ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();

function filas(ws: XLSX.WorkSheet): Celda[][] {
  return XLSX.utils.sheet_to_json<Celda[]>(ws, { header: 1, defval: null, raw: true });
}

/** Índice de la fila de encabezados (entre las 15 primeras) que contiene todas las columnas. */
function filaEncabezado(rows: Celda[][], requeridas: string[]): number {
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const h = (rows[i] ?? []).map(norm);
    if (requeridas.every((r) => h.includes(r))) return i;
  }
  return -1;
}

function columna(encabezado: string[], ...nombres: string[]): number {
  for (const n of nombres) {
    const i = encabezado.indexOf(n);
    if (i >= 0) return i;
  }
  return -1;
}

const texto = (v: Celda | undefined) => (v == null ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).trim());

function numero(v: Celda | undefined): number {
  if (v == null || v === "") return 0;
  if (typeof v === "number") return v;
  const s = String(v).replace(/[$\s]/g, "");
  // "1.500.000" o "1.500.000,50" (formato colombiano) vs "1500000.5".
  const n = /,\d{1,2}$/.test(s) || /^\d{1,3}(\.\d{3})+$/.test(s) ? Number(s.replace(/\./g, "").replace(",", ".")) : Number(s.replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
}

/** Serial de Excel, Date o texto dd/mm/yyyy / yyyy-mm-dd → `YYYY-MM-DD`. */
function fecha(v: Celda | undefined): string | null {
  if (v == null || v === "") return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "number") {
    const d = XLSX.SSF.parse_date_code(v);
    return d ? `${d.y}-${String(d.m).padStart(2, "0")}-${String(d.d).padStart(2, "0")}` : null;
  }
  const s = String(v).trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s);
  if (m) return `${m[3]}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}`;
  return null;
}

function leerNetsuite(rows: Celda[][], cab: number): MovimientoNS[] {
  const h = (rows[cab] ?? []).map(norm);
  const c = {
    id: columna(h, "ID INTERNO"),
    tipo: columna(h, "TIPO DE DOCUMENTO", "TIPO"),
    numero: columna(h, "NUMERO DE DOCUMENTO", "NUMERO"),
    fecha: columna(h, "FECHA DOCUMENTO", "FECHA"),
    nombreTercero: columna(h, "NOMBRE TERCERO"),
    tercero: columna(h, "TERCERO"),
    debito: columna(h, "DEBITO COP", "DEBITO"),
    credito: columna(h, "CREDITO COP", "CREDITO"),
    nota: columna(h, "NOTA"),
    notaPrincipal: columna(h, "NOTA (PRINCIPAL)"),
  };
  const out: MovimientoNS[] = [];
  for (let i = cab + 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r) continue;
    const debito = numero(r[c.debito]);
    const credito = numero(r[c.credito]);
    if (debito === 0 && credito === 0) continue;
    // Igual que la tabla dinámica: el TERCERO tal cual; si está vacío, el nombre; si no, "(en blanco)".
    const tercero = texto(r[c.tercero]) || texto(c.nombreTercero >= 0 ? r[c.nombreTercero] : null) || "(en blanco)";
    out.push({
      fila: i + 1,
      idInterno: c.id >= 0 ? texto(r[c.id]) : "",
      tipo: c.tipo >= 0 ? texto(r[c.tipo]) : "",
      numero: c.numero >= 0 ? texto(r[c.numero]) : "",
      fecha: c.fecha >= 0 ? fecha(r[c.fecha]) : null,
      tercero,
      debito,
      credito,
      nota: c.nota >= 0 ? texto(r[c.nota]) : "",
      notaPrincipal: c.notaPrincipal >= 0 ? texto(r[c.notaPrincipal]) : "",
    });
  }
  return out;
}

function leerPlataforma(rows: Celda[][], cab: number): RegistroPlataforma[] {
  const h = (rows[cab] ?? []).map(norm);
  const c = {
    nombre: columna(h, "COLABORADOR", "NOMBRE"),
    rq: columna(h, "REQUERIMIENTO"),
    valor: columna(h, "VALOR ANTICIPO", "VALOR"),
    falta: columna(h, "FALTA"),
    obs1: columna(h, "OBSERVACION 1"),
    obs2: columna(h, "OBSERVACION 2"),
    fechaFinal: columna(h, "FECHA FINAL", "FECHA RQ"),
    fechaMaxima: columna(h, "FECHA MAX. LEGALIZACION", "FECHA MAXIMA LEGALIZACION"),
    seguimiento: columna(h, "SEGUIMIENTO"),
    dias: columna(h, "DIAS VENCIDO"),
    ex: columna(h, "EXCOLABORADOR"),
  };
  const val = (r: Celda[], i: number) => (i >= 0 ? r[i] : null);
  const out: RegistroPlataforma[] = [];
  for (let i = cab + 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r) continue;
    const nombre = texto(val(r, c.nombre));
    const requerimiento = texto(val(r, c.rq));
    if (!nombre && !requerimiento) continue;
    const valorRaw = val(r, c.valor);
    const dias = val(r, c.dias);
    out.push({
      id: "",
      nombre,
      requerimiento,
      valor: valorRaw == null || valorRaw === "" ? null : numero(valorRaw),
      falta: texto(val(r, c.falta)),
      observacion1: texto(val(r, c.obs1)),
      observacion2: texto(val(r, c.obs2)),
      fechaFinal: fecha(val(r, c.fechaFinal)),
      fechaMaxima: fecha(val(r, c.fechaMaxima)),
      seguimiento: texto(val(r, c.seguimiento)),
      diasVencido: dias == null || dias === "" ? null : numero(dias),
      excolaborador: /^s[ií]/i.test(texto(val(r, c.ex))),
      legalizado: /^legalizado$/i.test(texto(val(r, c.falta))),
    });
  }
  return out;
}

export function leerLibroConciliacion(buffer: ArrayBuffer): LibroConciliacion {
  let wb: XLSX.WorkBook;
  try {
    wb = XLSX.read(buffer, { type: "array", cellDates: false });
  } catch {
    throw new Error("No se pudo abrir el archivo como Excel. Descárgalo de nuevo de NetSuite en formato .xlsx.");
  }
  let ns: { hoja: string; movs: MovimientoNS[] } | null = null;
  let pl: { hoja: string; regs: RegistroPlataforma[] } | null = null;

  for (const nombre of wb.SheetNames) {
    const ws = wb.Sheets[nombre];
    if (!ws) continue;
    const rows = filas(ws);
    if (!ns) {
      const cab = filaEncabezado(rows, ["TERCERO"]);
      const h = cab >= 0 ? (rows[cab] ?? []).map(norm) : [];
      if (cab >= 0 && h.some((x) => x.startsWith("DEBITO")) && h.some((x) => x.startsWith("CREDITO"))) {
        ns = { hoja: nombre, movs: leerNetsuite(rows, cab) };
        continue;
      }
    }
    if (!pl) {
      const cab = filaEncabezado(rows, ["COLABORADOR", "REQUERIMIENTO"]);
      if (cab >= 0) pl = { hoja: nombre, regs: leerPlataforma(rows, cab) };
    }
  }

  if (!ns) {
    throw new Error(
      "No se encontró la hoja de NetSuite: debe tener las columnas TERCERO, DEBITO COP y CREDITO COP.",
    );
  }
  if (ns.movs.length === 0) throw new Error(`La hoja «${ns.hoja}» no tiene movimientos con valor.`);

  return {
    hojaNetsuite: ns.hoja,
    movimientos: ns.movs,
    hojaPlataforma: pl?.hoja ?? null,
    plataforma: pl?.regs ?? null,
  };
}
