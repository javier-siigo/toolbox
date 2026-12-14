/* eslint-disable */
// @ts-nocheck
// Copia literal de los nodos Code del flujo n8n "Adapter | Inbursa 103 MX" (SJ1HUp7FSABT2FBk).
// Provisional: el portal concilia con este código mientras n8n Cloud no tenga ejecuciones.
// Si cambias la lógica aquí, replica el cambio en n8n (y viceversa). Generado; no lo reformatees.
import type { NodosCodigo } from "../runtime";

export const nodos: NodosCodigo = {
  "Map Inbursa 103": async function ($, $input, DateTime, $now) {
// ============================================================
// [ADAPTER inbursa_103_mx] MAPEAR EXTRACTO
// Excel "Estado de Cuenta Individual" de Inbursa: encabezado con "Cuenta: 0361...500103"
// y luego la fila de títulos:
//   Fecha | Referencia | Ref. Externa | Referencia Leyenda | Ref. Numerica | Movimiento
//   | Cargo | Abono | Saldo | Ordenante | Clave de Rastreo
// Campos marcados por la contadora: Fecha, Referencia, Ref. Externa, Referencia Leyenda,
// Cargo, Abono, Ordenante, Clave de Rastreo.
// Llaves de cruce (columnas resaltadas): Referencia y Ref. Externa (el cruce lo resuelve Normalize).
// Cargo = salida de dinero (negativo), Abono = entrada (positivo).
// ============================================================
const N = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const isEmpty = (v) => v === null || v === undefined || String(v).trim() === "";

const items = $input.all().map((i) => i.json || {});
if (!items.length) throw new Error("El Excel de Inbursa llegó vacío");

// Cada fila como arreglo en orden de columnas (las llaves del 1er item son la 1a fila del Excel)
const keys = Object.keys(items[0]);
const matrix = [keys, ...items.map((o) => keys.map((k) => o[k]))];

// Encabezado: fila con Referencia + Cargo + Abono
const hIdx = matrix.findIndex((r) => { const n = r.map(N); return n.includes("referencia") && n.includes("cargo") && n.includes("abono"); });
if (hIdx === -1) throw new Error("No se encontró el encabezado (Referencia / Cargo / Abono) en el Excel de Inbursa");
const header = matrix[hIdx].map((h) => String(h ?? "").trim());
const col = (...names) => header.findIndex((h) => names.map(N).includes(N(h)));
const C = {
  fecha: col("Fecha"),
  ref: col("Referencia"),
  refExt: col("Ref. Externa", "Referencia Externa"),
  leyenda: col("Referencia Leyenda"),
  movimiento: col("Movimiento"),
  cargo: col("Cargo", "Cargos"),
  abono: col("Abono", "Abonos"),
  ordenante: col("Ordenante"),
  rastreo: col("Clave de Rastreo"),
};
for (const k of ["fecha", "ref", "refExt", "cargo", "abono"])
  if (C[k] === -1) throw new Error("Falta la columna " + k + " en el Excel de Inbursa. Encabezado: " + header.join(" | "));

// Número de cuenta: "Cuenta: 036180120145500103" antes del encabezado
let cuentaBanco = "";
for (const r of matrix.slice(0, hIdx)) {
  for (const v of r) {
    const m = /^\s*cuenta\s*:\s*([\d\s-]+)/i.exec(String(v ?? ""));
    if (m) { cuentaBanco = m[1].replace(/\D/g, ""); break; }
  }
  if (cuentaBanco) break;
}

const txt = (r, i) => (i > -1 ? String(r[i] ?? "").replace(/\s{2,}/g, " ").trim() : "");
const num = (v) => {
  if (isEmpty(v)) return null;
  if (typeof v === "number") return v;
  const n = Number(String(v).replace(/[$,\s]/g, ""));
  return Number.isFinite(n) ? n : null;
};
const fecha = (v) => {
  if (isEmpty(v)) return "";
  const t = String(v).trim();
  let m, d = null;
  if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(t))) d = new Date(Date.UTC(+m[3], +m[2] - 1, +m[1]));
  else if ((m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t))) d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  else if (/^\d+(\.\d+)?$/.test(t) && +t > 20000 && +t < 80000) d = new Date(Math.round((+t - 25569) * 86400000));
  if (!d || isNaN(d)) return "";
  return String(d.getUTCDate()).padStart(2, "0") + "/" + String(d.getUTCMonth() + 1).padStart(2, "0") + "/" + d.getUTCFullYear();
};

const out = [];
for (const r of matrix.slice(hIdx + 1)) {
  const f = fecha(r[C.fecha]);
  const cargo = num(r[C.cargo]), abono = num(r[C.abono]);
  // SALDO INICIAL, Totales y filas vacías: sin fecha o sin cargo/abono
  if (!f || (!cargo && !abono)) continue;

  const esCargo = (cargo ?? 0) !== 0;
  const monto = Math.abs(esCargo ? cargo : abono);
  const referencia = txt(r, C.ref), refExt = txt(r, C.refExt);
  const leyenda = txt(r, C.leyenda), ordenante = txt(r, C.ordenante), rastreo = txt(r, C.rastreo);

  out.push({ json: {
    "Cuenta": cuentaBanco,
    "Fecha_Movimiento": f,
    "Referencia": referencia,
    "Ref. Externa": refExt,
    "Referencia Leyenda": leyenda,
    "Cargo": esCargo ? -monto : "",
    "Abono": esCargo ? "" : monto,
    "Ordenante": ordenante,
    "Clave de Rastreo": rastreo,
    // Llave provisional; Normalize asigna la que cruce (Referencia o Ref. Externa)
    "Llave": referencia || refExt,
    "Monto": monto,
    "Tipo Movimiento": esCargo ? "Debito" : "Credito",
    "Descripcion": [
      referencia && "Ref: " + referencia,
      refExt && "Ref. Ext: " + refExt,
      leyenda && "Leyenda: " + leyenda,
      ordenante && "Ordenante: " + ordenante,
      rastreo && "Rastreo: " + rastreo,
    ].filter(Boolean).join(" | "),
  }});
}
if (!out.length) throw new Error("El Excel de Inbursa no tiene movimientos después del encabezado");
if (!cuentaBanco) throw new Error("No se encontró la línea 'Cuenta:' en el Excel de Inbursa");
return out;
  },
  "Build Queries": async function ($, $input, DateTime, $now) {
// ============================================================
// [ADAPTER inbursa_103_mx] BUILD QUERIES
// Mismo esquema NetSuite que los demás adapters (Banamex / General): todas las transacciones
// contabilizadas en la cuenta del banco (cuenta_netsuite), una query por día, hasta ayer.
// Campos de búsqueda de llave: memo, otherrefnum y custbody26 ("Número de autorización" de los
// Pagos de factura = Referencia del banco, p. ej. 24703FS01224212319), además del número de documento.
// El cruce por las 2 llaves del extracto (Referencia / Ref. Externa) lo resuelve Normalize.
// ============================================================

const DEFAULTS = {
  mapeo: {
    llave: "Llave",
    monto: "Monto",
    cuenta: "Cuenta",
    tipoMov: "Tipo Movimiento",
    fecha: "Fecha_Movimiento",
  },
  // columnas del extracto que se prueban como llave, en orden
  llavesExtracto: ["Referencia", "Ref. Externa"],
  tiposMov: ["credito", "debito"],
  netsuite: {
    camposLlave: ["memo", "otherrefnum", "custbody26"],
    tipos: null, // null = todos los tipos que tocan la cuenta
    excluirTipos: ["FxReval"],
    cuentasNS: null, // null = profile.cuentasNS (columna cuenta_netsuite)
    zona: "America/Mexico_City",
    desde: null,
    hasta: null,
    whereExtra: null,
    margenDias: 3,
  },
};

const start = $("Start").first().json;
const profile = start.profile;
const ov = profile.overrides || {};
const cfg = {
  ...DEFAULTS,
  ...ov,
  mapeo: { ...DEFAULTS.mapeo, ...(ov.mapeo || {}) },
  netsuite: { ...DEFAULTS.netsuite, ...(ov.netsuite || {}) },
};
const ns = cfg.netsuite;

const N = (s) =>
  String(s ?? "").trim().toLowerCase().normalize("NFD")
    .replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]/g, "");
const isEmpty = (v) => v === null || v === undefined || String(v).trim() === "";
const normCuenta = (v) => String(v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const toNum = (v) => {
  if (isEmpty(v)) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const n = Number(String(v).replace(/[$\s]/g, "").replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
};
const get = (row, c) => {
  const k = Object.keys(row).find((x) => N(x) === N(c));
  return k ? row[k] : "";
};
const isJunkHeader = (h) => !N(h) || /^_*empty/i.test(String(h));
const toISO = (v) => {
  if (isEmpty(v)) return null;
  const t = String(v).trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (m) return m[1] + "-" + m[2] + "-" + m[3];
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(t);
  if (m) return m[3] + "-" + m[2].padStart(2, "0") + "-" + m[1].padStart(2, "0");
  return null;
};

// ---------- Filas de la cuenta del registro ----------
const delBanco = $input.all().map((i) => i.json || {})
  .filter((src) => profile.cuentas.includes(normCuenta(get(src, cfg.mapeo.cuenta))));

// ---------- Rango: hasta ayer (o forzado); desde la 1a fecha del extracto (o forzado) ----------
const hoy = DateTime.now().setZone(ns.zona).startOf("day");
const ayer = hoy.minus({ days: 1 });
const fechasExt = delBanco.map((s) => toISO(get(s, cfg.mapeo.fecha))).filter(Boolean).sort();
const hasta = ns.hasta ? DateTime.fromISO(ns.hasta, { zone: ns.zona }) : ayer;
const desde = ns.desde
  ? DateTime.fromISO(ns.desde, { zone: ns.zona })
  : fechasExt.length ? DateTime.fromISO(fechasExt[0], { zone: ns.zona }) : hasta.startOf("month");
const desdeISO = desde.toISODate();
const hastaISO = hasta.toISODate();

// ---------- Extracto ----------
const extracto = [];
const columnas = [];
const seen = new Set();
const tiposMov = cfg.tiposMov.map(N);

for (const src of delBanco) {
  const raw = {};
  for (const [k, v] of Object.entries(src)) {
    if (isJunkHeader(k)) continue;
    raw[k] = v;
    if (!seen.has(k)) { seen.add(k); columnas.push(k); }
  }
  if (Object.values(raw).every(isEmpty)) continue;

  const fecha = toISO(get(raw, cfg.mapeo.fecha));
  const sentido = N(get(raw, cfg.mapeo.tipoMov));
  extracto.push({
    llave: String(get(raw, cfg.mapeo.llave) ?? "").trim(),
    candidatas: cfg.llavesExtracto.map((c) => String(get(raw, c) ?? "").trim()),
    monto: toNum(get(raw, cfg.mapeo.monto)),
    fecha,
    sentido,
    aplica: tiposMov.includes(sentido),
    enPeriodo: !fecha || (fecha >= desdeISO && fecha <= hastaISO),
    raw,
  });
}

if (!extracto.length) {
  const vistos = [...new Set($input.all().map((i) => normCuenta(get(i.json || {}, cfg.mapeo.cuenta))))].join(", ");
  throw new Error(
    "0 filas para " + profile.nombre + " (" + profile.cuentas.join(", ") + "). Cuenta en el Excel: " + vistos,
  );
}

// ---------- Queries ----------
const esc = (s) => "'" + String(s).replace(/'/g, "''") + "'";
const cuentasNS = [].concat(ns.cuentasNS || profile.cuentasNS || []).filter(Boolean);
if (!cuentasNS.length)
  throw new Error("Sin cuenta NetSuite para " + profile.nombre + ": llena cuenta_netsuite en bank_registry");
const campos = [].concat(ns.camposLlave || ns.campoLlave || []).filter(Boolean);
const tipos = [].concat(ns.tipos || []).filter(Boolean);
const excluir = [].concat(ns.excluirTipos || []).filter(Boolean);

const SELECT =
  [
    "SELECT t.id",
    "t.type",
    "BUILTIN.DF(t.type) AS tipo",
    "t.tranid",
    "TO_CHAR(t.trandate, 'YYYY-MM-DD') AS fecha_iso",
    "t.voided",
    "t.memo",
    "t.trandisplayname",
    ...campos.map((c, i) => "t." + c + " AS llave_" + i),
    "BUILTIN.DF(t.entity) AS entidad",
    "COALESCE(c.vatregnumber, v.vatregnumber) AS nit",
    "a.acctnumber AS cuenta_ns",
    "BUILTIN.DF(a.id) AS cuenta_nombre",
    "a.fullname AS cuenta_jerarquia",
    "SUM(tal.debit) AS debito",
    "SUM(tal.credit) AS credito",
  ].join(", ") +
  " FROM transaction t" +
  " JOIN transactionaccountingline tal ON tal.transaction = t.id AND tal.posting = 'T'" +
  " JOIN account a ON a.id = tal.account" +
  " LEFT JOIN customer c ON c.id = t.entity" +
  " LEFT JOIN vendor v ON v.id = t.entity" +
  " WHERE a.acctnumber IN (" + cuentasNS.map(esc).join(", ") + ")" +
  (tipos.length ? " AND t.type IN (" + tipos.map(esc).join(", ") + ")" : "") +
  (excluir.length ? " AND t.type NOT IN (" + excluir.map(esc).join(", ") + ")" : "") +
  (ns.whereExtra ? " AND " + ns.whereExtra : "");

const GROUP =
  " GROUP BY " +
  [
    "t.id", "t.type", "BUILTIN.DF(t.type)", "t.tranid", "t.trandate", "t.voided",
    "t.memo", "t.trandisplayname",
    ...campos.filter((c) => c !== "memo").map((c) => "t." + c),
    "BUILTIN.DF(t.entity)", "c.vatregnumber", "v.vatregnumber", "a.acctnumber",
    "BUILTIN.DF(a.id)", "a.fullname",
  ].join(", ") +
  " ORDER BY t.id, a.acctnumber";

// rango de consulta = período ± margenDias (sin pasar de ayer)
const margen = Number(ns.margenDias) || 0;
const qDesde = desde.minus({ days: margen });
const qHasta = DateTime.min(hasta.plus({ days: margen }), ayer);
const queries = [];
for (let d = qDesde; d <= qHasta; d = d.plus({ days: 1 }))
  queries.push(SELECT + " AND t.trandate = TO_DATE('" + d.toISODate() + "', 'YYYY-MM-DD')" + GROUP);
if (!queries.length) queries.push(SELECT + " AND 1 = 0" + GROUP);

console.log(
  profile.nombre + " | NS " + cuentasNS.join(",") + " | " + desdeISO + " a " + hastaISO +
  " (consulta " + qDesde.toISODate() + " a " + qHasta.toISODate() + ") | extracto: " + extracto.length + " | queries: " + queries.length,
);

return queries.map((query, i) => ({
  json: i === 0
    ? { query, extracto, columnas, cfg, periodo: { desde: desdeISO, hasta: hastaISO } }
    : { query },
}));
  },
  "Normalize": async function ($, $input, DateTime, $now) {
// ============================================================
// [ADAPTER inbursa_103_mx] NORMALIZE -> CONTRATO
// Salida: { extracto[], netsuite[], columnasExtracto[], mapeo, periodo }  (igual que los demás)
//
// Llaves del banco: Referencia y, si no cruza, Ref. Externa. En NetSuite se buscan en
// custbody26 (Número de autorización, idéntica a la Referencia en los Pagos de factura),
// otherrefnum, memo y número de documento. En el memo suele venir dentro, no idéntica:
//   Ref. Externa "E 10087025 SP15270" <-> memo "E 10087025"
//   Referencia   "Eva 5741"           <-> memo "DEVOLUCIÓN EVA-5741 EVM-4734 ..."
//
// Reglas, en orden (cada una solo toma lo que las anteriores dejaron libre; mismo sentido siempre):
//   R1  Llave exacta + mismo monto, 1 a 1.
//   R2  Llave exacta, 1 movimiento = varios registros: una transferencia que paga varias
//       facturas (Referencia 24703FS01226666718 = 27 Pagos de factura por 2,749.20). Se toman
//       todos los registros con esa llave si suman el monto; si no, el subconjunto que lo sume.
//   R3  Llave contenida en el memo / memo como inicio de la llave + mismo monto, 1 a 1.
//   R4  Llave exacta con monto distinto: el registro o el grupo de esa llave que más se acerque
//       al monto (Merge Results lo marca "Diferencia de monto").
//   R5  Sin llave: mismo monto exacto y fecha a <= DIAS_MONTO días, solo si es único en los
//       dos lados (un movimiento, un registro). P. ej. "Devolucion" 776.00 <-> Diario 776.00.
// Merge Results solo compara llaves iguales: el movimiento y sus registros reciben la misma llave.
// La columna "Cruce" del extracto dice qué regla cruzó cada movimiento.
// Lo que no cruza queda como antes ("Solo en extracto" / "Solo en NetSuite").
// ============================================================

const bq = $("Build Queries").first().json;
const TOL = 0.01;
const DIAS_MONTO = 3; // R5: diferencia máxima de días para cruzar solo por monto
const MAX_GRUPO = 60; // R2/R4: máximo de registros con la misma llave que se combinan
const MAX_ESTADOS = 50000; // R2: tope de la búsqueda de subconjuntos
const COL_CRUCE = "Cruce";

const toNum = (v) => {
  if (v === null || v === undefined || String(v).trim() === "") return null;
  const n = Number(String(v).replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
};
const r2 = (n) => Math.round(n * 100) / 100;
const cent = (n) => Math.round(Math.abs(n) * 100);
const nombreCuenta = (num, df) => {
  const n = String(df ?? "").split(" : ").pop().trim();
  return !n ? num : n.startsWith(num) ? n : num + " " + n;
};
// "Devolución EVA-5741" -> "DEVOLUCIONEVA5741"
const compact = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const tokens = (s) => String(s ?? "").split(/\s+/).map(compact).filter(Boolean);
const conDigito = (t) => /\d/.test(t);

const totalQueries = $("Build Queries").all().length;
const resultados = $input.all();
if (resultados.length < totalQueries)
  throw new Error("Llegaron " + resultados.length + " resultados de " + totalQueries + " queries: falta información de NetSuite");

// ---------- NetSuite (mismo esquema que los demás adapters) ----------
const netsuite = [];
const vistos = new Set();
for (const it of resultados) {
  for (const r of it.json?.items || []) {
    const id = String(r.id ?? "");
    const cuenta = String(r.cuenta_ns ?? "");
    const uid = id + "|" + cuenta;
    if (!id || vistos.has(uid)) continue;
    vistos.add(uid);

    const refs = Object.keys(r).filter((k) => /^llave_\d+$/.test(k)).sort()
      .map((k) => String(r[k] ?? "").trim()).filter(Boolean);
    const debito = toNum(r.debito) ?? 0;
    const credito = toNum(r.credito) ?? 0;

    netsuite.push({
      uid, id, llaves: [],
      fecha: r.fecha_iso ?? "",
      tipoCodigo: r.type ?? "",
      tipo: r.tipo ?? "",
      anulado: String(r.voided ?? "").toUpperCase() === "T",
      debito, credito,
      total: r2(debito - credito),
      documento: r.tranid ?? "",
      nit: r.nit ?? "",
      cliente: r.entidad ?? "",
      memo: r.memo ?? "",
      displayName: r.trandisplayname ?? "",
      cuenta: nombreCuenta(cuenta, r.cuenta_nombre),
      cuentaJerarquia: r.cuenta_jerarquia ?? "",
      // textos donde se busca la llave del banco
      __textos: [...new Set([...refs, r.memo, r.tranid].map((x) => String(x ?? "").trim()).filter(Boolean))],
    });
  }
}

// ---------- Coincidencia de una llave del banco con un registro NetSuite ----------
// exacta: la llave (o una de sus palabras con dígitos) es igual al texto o a una palabra del memo
// contiene: la llave (>= 5 caracteres) está dentro del memo ("EVA5741" en "DEVOLUCIONEVA5741...")
// prefijo: el memo es el inicio de la llave ("E 10087025" de "E 10087025 SP15270")
function coincide(llave, r) {
  const k = compact(llave);
  if (!k) return null;
  const kTok = tokens(llave).filter((t) => t.length >= 4 && conDigito(t));
  let nivel = null;
  for (const t of r.__textos) {
    const c = compact(t);
    const tt = tokens(t);
    // una palabra suelta del memo solo cuenta si tiene dígitos ("DEVOLUCION" no es llave)
    if (c === k || (conDigito(k) && tt.includes(k)) || kTok.some((x) => x === c || tt.includes(x))) return "exacta";
    if (k.length >= 5 && conDigito(k) && c.includes(k)) nivel = "contiene";
    else if (!nivel && c.length >= 2 && conDigito(c) && k.startsWith(c) && k.length > c.length) nivel = "prefijo";
  }
  return nivel;
}
const RANGO = { exacta: 0, contiene: 1, prefijo: 2 };
const signoOk = (e, r) => (e.sentido === "debito" ? r.total < 0 : r.total > 0);
const montoOk = (e, r) => e.monto !== null && cent(e.monto) === cent(r.total);
const dias = (a, b) => (a && b ? Math.abs((new Date(a) - new Date(b)) / 864e5) : 999);
const suma = (rs) => rs.reduce((s, r) => s + cent(r.total), 0);
const porFecha = (e) => (a, b) => dias(e.fecha, a.fecha) - dias(e.fecha, b.fecha);

const extracto = bq.extracto || [];
const { desde, hasta } = bq.periodo || {};
const enRango = (f) => !desde || !hasta || (f >= desde && f <= hasta);
const usados = new Set();
const cruce = new Map(); // movimiento -> { rs: [registros NetSuite], llave, regla }
const nombres = bq.cfg.llavesExtracto || ["Referencia", "Ref. Externa"];
const libre = (e) => !cruce.has(e) && e.aplica && e.enPeriodo;
const disponibles = (e) => netsuite.filter((r) => !usados.has(r.uid) && signoOk(e, r));
const asignar = (e, rs, llave, regla) => {
  rs.forEach((r) => usados.add(r.uid));
  cruce.set(e, { rs, llave, regla });
};
// recorre las llaves del movimiento en orden (Referencia, luego Ref. Externa)
const porLlave = (e, fn) => {
  for (let i = 0; i < (e.candidatas || []).length; i++) {
    const llave = e.candidatas[i];
    if (llave && fn(llave, nombres[i] || "llave " + (i + 1))) return true;
  }
  return false;
};
const exactas = (e, llave) => disponibles(e).filter((r) => coincide(llave, r) === "exacta");

// Subconjunto de rs (>= 2) cuya suma es exactamente objetivo (centavos). Prefiere fechas cercanas.
function subconjunto(rs, objetivo) {
  const estados = new Map([[0, []]]);
  for (let i = 0; i < rs.length; i++) {
    const c = cent(rs[i].total);
    for (const [s, idx] of [...estados]) {
      const n = s + c;
      if (n > objetivo || estados.has(n)) continue;
      const sig = [...idx, i];
      if (n === objetivo && sig.length >= 2) return sig.map((j) => rs[j]);
      estados.set(n, sig);
      if (estados.size > MAX_ESTADOS) return null;
    }
  }
  return null;
}

// R1: llave exacta + mismo monto (1 a 1)
for (const e of extracto) {
  if (!libre(e) || e.monto === null) continue;
  porLlave(e, (llave, nombre) => {
    const r = exactas(e, llave).filter((x) => montoOk(e, x)).sort(porFecha(e))[0];
    if (r) asignar(e, [r], llave, nombre);
    return !!r;
  });
}

// R2: llave exacta, varios registros que suman el monto
for (const e of extracto) {
  if (!libre(e) || e.monto === null) continue;
  porLlave(e, (llave, nombre) => {
    const rs = exactas(e, llave).sort(porFecha(e));
    if (rs.length < 2 || rs.length > MAX_GRUPO) return false;
    const grupo = suma(rs) === cent(e.monto) ? rs : subconjunto(rs, cent(e.monto));
    if (grupo) asignar(e, grupo, llave, nombre + " · " + grupo.length + " registros");
    return !!grupo;
  });
}

// R3: llave contenida / prefijo + mismo monto (1 a 1)
for (const e of extracto) {
  if (!libre(e) || e.monto === null) continue;
  porLlave(e, (llave, nombre) => {
    let mejor = null;
    for (const r of disponibles(e)) {
      if (!montoOk(e, r)) continue;
      const nivel = coincide(llave, r);
      if (!nivel) continue;
      const score = [RANGO[nivel], dias(e.fecha, r.fecha)];
      if (!mejor || score[0] < mejor.score[0] || (score[0] === mejor.score[0] && score[1] < mejor.score[1]))
        mejor = { r, score };
    }
    if (mejor) asignar(e, [mejor.r], llave, nombre);
    return !!mejor;
  });
}

// R4: llave exacta con monto distinto: el registro o el grupo más cercano al monto
for (const e of extracto) {
  if (!libre(e)) continue;
  porLlave(e, (llave, nombre) => {
    const rs = exactas(e, llave).sort(porFecha(e));
    if (!rs.length) return false;
    const objetivo = e.monto === null ? null : cent(e.monto);
    const dif = (g) => (objetivo === null ? 0 : Math.abs(suma(g) - objetivo));
    const uno = [...rs].sort((a, b) => dif([a]) - dif([b]))[0];
    const todos = rs.length > 1 && rs.length <= MAX_GRUPO ? rs : null;
    const grupo = todos && dif(todos) < dif([uno]) ? todos : [uno];
    asignar(e, grupo, llave, nombre + (grupo.length > 1 ? " · " + grupo.length + " registros" : "") + " · monto distinto");
    return true;
  });
}

// R5: sin llave que cruce: mismo monto y fecha cercana, único en los dos lados
const candMonto = (e) =>
  e.monto === null ? [] : disponibles(e).filter((r) => enRango(r.fecha) && montoOk(e, r) && dias(e.fecha, r.fecha) <= DIAS_MONTO);
const libresR5 = extracto.filter((e) => libre(e) && e.monto !== null);
for (const e of libresR5) {
  const rs = candMonto(e);
  if (rs.length !== 1) continue;
  const r = rs[0];
  const rivales = libresR5.filter((x) => x !== e && !cruce.has(x) && candMonto(x).includes(r));
  if (rivales.length) continue;
  const llave = (e.candidatas || []).find(Boolean) || "MONTO " + r2(e.monto).toFixed(2) + " " + (e.fecha || "");
  asignar(e, [r], llave, "Monto y fecha (sin referencia)");
}

// ---------- Asignar llaves (únicas) ----------
const colLlave = Object.keys(extracto[0]?.raw || {}).find((k) => k === bq.cfg.mapeo.llave) || bq.cfg.mapeo.llave;
const usadas = new Map();
const unica = (k) => {
  const n = (usadas.get(k) || 0) + 1;
  usadas.set(k, n);
  return n === 1 ? k : k + " #" + n;
};
const resumen = {};
for (const e of extracto) {
  const c = cruce.get(e);
  const base = c ? c.llave : (e.candidatas || []).find(Boolean) || "";
  e.llave = base ? unica(base) : "";
  if (e.raw) {
    e.raw[colLlave] = e.llave;
    e.raw[COL_CRUCE] = c ? c.regla : "";
  }
  if (c) {
    c.rs.forEach((r) => { r.llaves = [e.llave]; });
    resumen[c.regla.split(" · ")[0]] = (resumen[c.regla.split(" · ")[0]] || 0) + 1;
  }
}
const columnas = [...(bq.columnas || [])];
if (!columnas.includes(COL_CRUCE)) columnas.push(COL_CRUCE);

// Fuera del período del extracto solo se conserva lo que cruzó
const antes = netsuite.length;
for (let i = netsuite.length - 1; i >= 0; i--) {
  const r = netsuite[i];
  delete r.__textos;
  if (!enRango(r.fecha) && !r.llaves.length) netsuite.splice(i, 1);
}

console.log("Cruces por regla:", resumen, "| sin cruce en extracto:", extracto.length - cruce.size);
console.log("NetSuite: " + antes + " consultados, " + (antes - netsuite.length) + " descartados por estar fuera del período sin cruce");

return [{
  json: {
    extracto,
    netsuite,
    columnasExtracto: columnas,
    mapeo: bq.cfg.mapeo,
    periodo: bq.periodo,
  },
}];
  },
};
