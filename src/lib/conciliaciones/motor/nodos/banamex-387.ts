/* eslint-disable */
// @ts-nocheck
// Copia literal de los nodos Code del flujo n8n "Adapter | Banamex 387 MX" (M406cYsOm6SCTaQ3).
// Provisional: el portal concilia con este código mientras n8n Cloud no tenga ejecuciones.
// Si cambias la lógica aquí, replica el cambio en n8n (y viceversa). Generado; no lo reformatees.
import type { NodosCodigo } from "../runtime";

export const nodos: NodosCodigo = {
  "Map Banamex 387": async function ($, $input, DateTime, $now) {
// ============================================================
// [ADAPTER banamex_387_mx] MAPEAR EXTRACTO
// Reporte de pagos referenciados Banamex 387 (CSV con ';' o Excel; uno o varios días
// unificados con Util | Unificar extractos). Encabezado:
//   NUMERO | FECHA DE CORTE | LIMITE DE PAGO | REFERENCIA 1 | REFERENCIA 2 | TIPO DE PAGO
//   | SUCURSAL | CAJA | IMPORTE | AUTORIZACION | IDENTIFICACION [| Archivo origen]
// FECHA DE CORTE viene como AAMMDD (261107 = 07/11/2026).
// Llave de cruce = IDENTIFICACION (núm. de pedido) <-> custbody_pedido / externalid en NetSuite.
// El archivo no trae número de cuenta: se usa la del registro (bank_registry.cuentas).
// ============================================================
const N = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const isEmpty = (v) => v === null || v === undefined || String(v).trim() === "";
// Llave: solo dígitos y sin ceros a la izquierda. Igual en el extracto y en NetSuite.
const normLlave = (v) => String(v ?? "").replace(/\D/g, "").replace(/^0+/, "");

const profile = $("Start").first().json.profile || {};
const cuentaBanco = (profile.cuentas || [])[0] || "";

const items = $input.all().map((i) => i.json || {});
if (!items.length) throw new Error("El archivo de Banamex 387 llegó vacío");

// Cada fila como arreglo en orden de columnas (las llaves del 1er item son la 1a fila)
const keys = Object.keys(items[0]);
const matrix = [keys, ...items.map((o) => keys.map((k) => o[k]))];

// Encabezado: fila con IMPORTE + IDENTIFICACION
const hIdx = matrix.findIndex((r) => { const n = r.map(N); return n.includes("importe") && n.includes("identificacion"); });
if (hIdx === -1) throw new Error("No se encontró el encabezado (IMPORTE / IDENTIFICACION) en el archivo de Banamex 387");
const header = matrix[hIdx].map((h) => String(h ?? "").trim());
const col = (...names) => header.findIndex((h) => names.map(N).includes(N(h)));
const C = {
  numero: col("NUMERO", "Número"),
  fecha: col("FECHA DE CORTE", "Fecha"),
  limite: col("LIMITE DE PAGO"),
  ref1: col("REFERENCIA 1"),
  ref2: col("REFERENCIA 2"),
  tipoPago: col("TIPO DE PAGO"),
  sucursal: col("SUCURSAL"),
  caja: col("CAJA"),
  importe: col("IMPORTE"),
  autorizacion: col("AUTORIZACION", "Autorización"),
  identificacion: col("IDENTIFICACION", "Identificación"),
  origen: col("Archivo origen"),
};
for (const k of ["fecha", "importe", "identificacion"])
  if (C[k] === -1) throw new Error("Falta la columna " + k + " en el archivo de Banamex 387. Encabezado: " + header.join(" | "));

const txt = (r, i) => (i > -1 ? String(r[i] ?? "").trim() : "");
const num = (v) => {
  if (isEmpty(v)) return null;
  if (typeof v === "number") return v;
  const n = Number(String(v).replace(/[$,\s]/g, ""));
  return Number.isFinite(n) ? n : null;
};
const dmy = (d) => String(d.getUTCDate()).padStart(2, "0") + "/" + String(d.getUTCMonth() + 1).padStart(2, "0") + "/" + d.getUTCFullYear();
const fecha = (v) => {
  if (isEmpty(v)) return "";
  const t = String(v).trim();
  let m, d = null;
  if ((m = /^(\d{2})(\d{2})(\d{2})$/.exec(t))) d = new Date(Date.UTC(2000 + +m[1], +m[2] - 1, +m[3])); // AAMMDD
  else if ((m = /^(\d{4})(\d{2})(\d{2})$/.exec(t))) d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])); // AAAAMMDD
  else if ((m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t))) d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  else if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(t))) d = new Date(Date.UTC(+m[3], +m[2] - 1, +m[1]));
  else if (/^\d+(\.\d+)?$/.test(t) && +t > 20000 && +t < 80000) d = new Date(Math.round((+t - 25569) * 86400000)); // serial Excel
  if (!d || isNaN(d)) return t;
  return dmy(d);
};

const out = [];
for (const r of matrix.slice(hIdx + 1)) {
  const identificacion = txt(r, C.identificacion);
  const importe = num(r[C.importe]);
  // fila vacía, pie o encabezado repetido (al unificar varios días)
  if (!identificacion && importe === null) continue;
  if (N(identificacion) === "identificacion") continue;

  const autorizacion = txt(r, C.autorizacion);
  const sucursal = txt(r, C.sucursal), caja = txt(r, C.caja);
  const ref1 = txt(r, C.ref1), ref2 = txt(r, C.ref2), tipoPago = txt(r, C.tipoPago);
  const esCargo = (importe ?? 0) < 0;

  out.push({ json: {
    "Cuenta": cuentaBanco,
    "Fecha_Movimiento": fecha(r[C.fecha]),
    "Identificacion": identificacion,
    "Llave": normLlave(identificacion),
    "Autorizacion": autorizacion,
    "Monto": Math.abs(importe ?? 0),
    "Tipo Movimiento": esCargo ? "Debito" : "Credito",
    "Numero": txt(r, C.numero),
    "Limite de Pago": txt(r, C.limite),
    "Referencia 1": ref1,
    "Referencia 2": ref2,
    "Tipo de Pago": tipoPago,
    "Sucursal": sucursal,
    "Caja": caja,
    "Descripcion": [
      autorizacion && "Aut. " + autorizacion,
      identificacion && "Ident. " + identificacion,
      (sucursal || caja) && "Suc. " + sucursal + " Caja " + caja,
      ref1, ref2,
    ].filter(Boolean).join(" | "),
    ...(C.origen > -1 ? { "Archivo origen": txt(r, C.origen) } : {}),
  }});
}
if (!out.length) throw new Error("El archivo de Banamex 387 no tiene movimientos después del encabezado");
if (!cuentaBanco) throw new Error("Sin cuenta configurada para Banamex 387: llena cuentas en bank_registry");
return out;
  },
  "Build Queries": async function ($, $input, DateTime, $now) {
// ============================================================
// [ADAPTER banamex_387_mx] BUILD QUERIES
// Mismo esquema NetSuite que los demás adapters (Banamex MX / General).
// Llave: IDENTIFICACION del extracto <-> custbody_pedido / externalid de la venta (CashSale).
// Trae TODAS las transacciones contabilizadas en la cuenta del banco (cuenta_netsuite)
// hasta ayer, aunque el extracto llegue a una fecha anterior. Una query por día.
// ============================================================

const DEFAULTS = {
  mapeo: {
    llave: "Llave",
    monto: "Monto",
    cuenta: "Cuenta",
    tipoMov: "Tipo Movimiento",
    fecha: "Fecha_Movimiento",
  },
  tiposMov: ["credito", "debito"],
  netsuite: {
    camposLlave: ["custbody_pedido", "externalid"],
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
const normLlave = (v) => String(v ?? "").replace(/\D/g, "").replace(/^0+/, "");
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
    llave: normLlave(get(raw, cfg.mapeo.llave)),
    monto: toNum(get(raw, cfg.mapeo.monto)),
    fecha,
    sentido,
    aplica: tiposMov.includes(sentido),
    enPeriodo: !fecha || (fecha >= desdeISO && fecha <= hastaISO),
    raw,
  });
}

if (!extracto.length) {
  const cols = Object.keys($input.first()?.json || {}).join(", ");
  throw new Error("0 filas para " + profile.nombre + " (" + profile.cuentas.join(", ") + "). Columnas: " + cols);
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
// [ADAPTER banamex_387_mx] NORMALIZE -> CONTRATO
// Salida: { extracto[], netsuite[], columnasExtracto[], mapeo, periodo }
// netsuite[].llaves = custbody_pedido / externalid normalizados (solo dígitos, sin ceros a la izq.)
// netsuite[].total = debito - credito en la cuenta del banco
// ============================================================

const bq = $("Build Queries").first().json;

const normLlave = (v) => String(v ?? "").replace(/\D/g, "").replace(/^0+/, "");
const toNum = (v) => {
  if (v === null || v === undefined || String(v).trim() === "") return null;
  const n = Number(String(v).replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
};
const r2 = (n) => Math.round(n * 100) / 100;
const nombreCuenta = (num, df) => {
  const n = String(df ?? "").split(" : ").pop().trim();
  return !n ? num : n.startsWith(num) ? n : num + " " + n;
};

const totalQueries = $("Build Queries").all().length;
const resultados = $input.all();
if (resultados.length < totalQueries)
  throw new Error("Llegaron " + resultados.length + " resultados de " + totalQueries + " queries: falta información de NetSuite");

const netsuite = [];
const vistos = new Set();
for (const it of resultados) {
  for (const r of it.json?.items || []) {
    const id = String(r.id ?? "");
    const cuenta = String(r.cuenta_ns ?? "");
    const uid = id + "|" + cuenta;
    if (!id || vistos.has(uid)) continue;
    vistos.add(uid);

    const llaves = [...new Set(
      Object.keys(r).filter((k) => /^llave_\d+$/.test(k)).sort()
        .map((k) => normLlave(r[k])).filter(Boolean),
    )];
    const debito = toNum(r.debito) ?? 0;
    const credito = toNum(r.credito) ?? 0;

    netsuite.push({
      uid, id, llaves,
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
    });
  }
}

// Fuera del período del extracto solo se conserva lo que cruza con una llave del extracto
const llavesExt = new Set((bq.extracto || []).map((e) => e.llave).filter(Boolean));
const { desde, hasta } = bq.periodo || {};
const antes = netsuite.length;
const enRango = (f) => !desde || !hasta || (f >= desde && f <= hasta);
for (let i = netsuite.length - 1; i >= 0; i--) {
  const r = netsuite[i];
  if (!enRango(r.fecha) && !r.llaves.some((k) => llavesExt.has(k))) netsuite.splice(i, 1);
}
console.log("NetSuite: " + antes + " consultados, " + (antes - netsuite.length) + " descartados por estar fuera del período sin cruce");

// ---------- IDENTIFICACION repetida en el extracto (varios pagos del mismo pedido) ----------
// Cada movimiento recibe una llave propia "ID #n" y los registros NetSuite de esa llave
// se asignan al movimiento con el mismo monto (si hay empate, al de fecha más cercana).
const r2b = (x) => Math.round((Number(x) || 0) * 100) / 100;
const colLlave = Object.keys(bq.extracto?.[0]?.raw || {}).find((k) => k === bq.cfg.mapeo.llave) || bq.cfg.mapeo.llave;
const porLlave = new Map();
for (const e of bq.extracto || []) if (e.llave) { if (!porLlave.has(e.llave)) porLlave.set(e.llave, []); porLlave.get(e.llave).push(e); }
const dias = (a, b) => (a && b ? Math.abs((new Date(a) - new Date(b)) / 864e5) : 999);
for (const [k, movs] of porLlave) {
  if (movs.length < 2) continue;
  movs.sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
  movs.forEach((e, i) => { e.llave = k + " #" + (i + 1); if (e.raw) e.raw[colLlave] = e.llave; });
  const libres = new Set(movs);
  const nsK = netsuite.filter((r) => r.llaves.includes(k)).sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
  for (const r of nsK) {
    const cands = [...libres].filter((e) => Math.abs(r2b(e.monto) - r2b(Math.abs(r.total))) < 0.01);
    if (!cands.length) continue;
    const e = cands.sort((a, b) => dias(a.fecha, r.fecha) - dias(b.fecha, r.fecha))[0];
    libres.delete(e);
    r.llaves = r.llaves.map((x) => (x === k ? e.llave : x));
  }
  console.log("Identificación repetida " + k + ": " + movs.length + " movimientos, " + nsK.length + " registros NetSuite");
}

const porTipo = netsuite.reduce((m, r) => ((m[r.tipoCodigo] = (m[r.tipoCodigo] || 0) + 1), m), {});
console.log("Registros NetSuite: " + netsuite.length, porTipo);

return [{
  json: {
    extracto: bq.extracto,
    netsuite,
    columnasExtracto: bq.columnas,
    mapeo: bq.cfg.mapeo,
    periodo: bq.periodo,
  },
}];
  },
};
