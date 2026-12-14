/* eslint-disable */
// @ts-nocheck
// Copia literal de los nodos Code del flujo n8n "Adapter | BBVA MX" (X4T0zsRLCPdAc8yg).
// Provisional: el portal concilia con este código mientras n8n Cloud no tenga ejecuciones.
// Si cambias la lógica aquí, replica el cambio en n8n (y viceversa). Generado; no lo reformatees.
import type { NodosCodigo } from "../runtime";

export const nodos: NodosCodigo = {
  "Map BBVA": async function ($, $input, DateTime, $now) {
// ============================================================
// [ADAPTER bbva_mx] MAPEAR EXTRACTO
// Excel BBVA: fila "Cuenta | 0110918725" + encabezado
// (Fecha Operación | Concepto | Referencia | Referencia Ampliada | Cargo | Abono | Saldo)
// Llave = referencia NetSuite (00 + pedido 8 dígitos + 10 alfanum) tomada del Concepto
// (ej. CE001059520930TE03VMO3 -> 001059520930TE03VMO3) o, si no, de Referencia Ampliada.
// ============================================================
const N = (s) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const isEmpty = (v) => v === null || v === undefined || String(v).trim() === "";
const RX_REF = /00\d{8}[A-Z0-9]{10}/;

const items = $input.all().map((i) => i.json || {});
if (!items.length) throw new Error("El Excel de BBVA llegó vacío");

// Cada fila como arreglo en orden de columnas (las llaves del 1er item son la 1a fila del Excel)
const keys = Object.keys(items[0]);
const matrix = [keys, ...items.map((o) => keys.map((k) => o[k]))];

// Encabezado: fila que tenga Concepto + (Abono o Cargo)
const hIdx = matrix.findIndex((r) => { const n = r.map(N); return n.includes("concepto") && (n.includes("abono") || n.includes("cargo")); });
if (hIdx === -1) throw new Error("No se encontró el encabezado (Concepto / Cargo / Abono) en el Excel de BBVA");
const header = matrix[hIdx].map((h) => String(h ?? "").trim());
const col = (...names) => header.findIndex((h) => names.map(N).includes(N(h)));
const C = {
  fecha: col("Fecha Operación", "Fecha Operacion", "Fecha"),
  concepto: col("Concepto"),
  ref: col("Referencia"),
  refAmp: col("Referencia Ampliada"),
  cargo: col("Cargo", "Cargos", "Retiro"),
  abono: col("Abono", "Abonos", "Deposito"),
  saldo: col("Saldo"),
};
for (const k of ["fecha", "concepto", "cargo", "abono"])
  if (C[k] === -1) throw new Error(`Falta la columna ${k} en el Excel de BBVA. Encabezado: ${header.join(" | ")}`);

// Número de cuenta: celda junto a "Cuenta" antes del encabezado
let cuentaBanco = "";
for (const r of matrix.slice(0, hIdx)) {
  const i = r.findIndex((v) => N(v) === "cuenta");
  if (i > -1) { cuentaBanco = String(r.slice(i + 1).find((v) => !isEmpty(v)) ?? "").replace(/\D/g, ""); break; }
}

const num = (v) => {
  if (isEmpty(v)) return null;
  if (typeof v === "number") return v;
  const n = Number(String(v).replace(/[$,\s]/g, ""));
  return Number.isFinite(n) ? n : null;
};
const fecha = (v) => {
  if (isEmpty(v)) return "";
  let d = null;
  if (typeof v === "number" || /^\d+(\.\d+)?$/.test(String(v).trim())) {
    const n = Number(v);
    if (n > 20000 && n < 80000) d = new Date(Math.round((n - 25569) * 86400000));
  } else {
    const t = String(v).trim();
    let m;
    if ((m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t))) d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    else if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(t))) d = new Date(Date.UTC(+m[3], +m[2] - 1, +m[1]));
    else { const x = new Date(t); if (!isNaN(x)) d = x; }
  }
  if (!d || isNaN(d)) return String(v);
  return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`;
};

const out = [];
for (const r of matrix.slice(hIdx + 1)) {
  const concepto = String(r[C.concepto] ?? "").trim();
  const refAmp = C.refAmp > -1 ? String(r[C.refAmp] ?? "").trim() : "";
  const cargo = num(r[C.cargo]), abono = num(r[C.abono]);
  if (!concepto && cargo === null && abono === null) continue;   // fila vacía / pie

  const up = (s) => s.toUpperCase().replace(/\s+/g, "");
  const llave = (RX_REF.exec(up(concepto)) || RX_REF.exec(up(refAmp)) || [""])[0];
  const esCargo = (cargo ?? 0) !== 0 && !(abono ?? 0);

  out.push({ json: {
    "Cuenta": cuentaBanco,
    "Fecha_Movimiento": fecha(r[C.fecha]),
    "Concepto": concepto,
    "Referencia Banco": C.ref > -1 ? String(r[C.ref] ?? "").trim() : "",
    "Referencia Ampliada": refAmp.replace(/\s{2,}/g, " "),
    "Referencia NS": llave,
    "Monto": Math.abs((esCargo ? cargo : abono) ?? 0),
    "Tipo Movimiento": esCargo ? "Debito" : "Credito",
    "Cargo": cargo ?? "",
    "Abono": abono ?? "",
    "Saldo": C.saldo > -1 ? (num(r[C.saldo]) ?? "") : "",
    "Descripcion": [concepto, refAmp.replace(/\s{2,}/g, " ")].filter(Boolean).join(" | "),
  }});
}
if (!out.length) throw new Error("El Excel de BBVA no tiene movimientos después del encabezado");
if (!cuentaBanco) console.log("Aviso: no se encontró el número de cuenta en el Excel; revisa bank_registry.cuentas");
return out;
  },
  "Build Queries": async function ($, $input, DateTime, $now) {
// ============================================================
// [ADAPTER bbva_mx] BUILD QUERIES
// Llave: Referencia NS (Concepto del extracto BBVA) <-> custbody_referencia (NetSuite)
// Trae TODAS las transacciones contabilizadas en la cuenta del banco (cuenta_netsuite)
// hasta ayer (como el adapter General), aunque el extracto llegue a una fecha anterior.
// Una query por día; el subflujo SuiteQL pagina.
// ============================================================

const DEFAULTS = {
  mapeo: {
    llave: "Referencia NS",
    monto: "Monto",
    cuenta: "Cuenta",
    tipoMov: "Tipo Movimiento",
    fecha: "Fecha_Movimiento",
  },
  tiposMov: ["credito", "debito"],
  netsuite: {
    camposLlave: ["custbody_referencia"],
    tipos: null, // null = todos los tipos que tocan la cuenta
    excluirTipos: ["FxReval"],
    cuentasNS: null, // null = profile.cuentasNS (columna cuenta_netsuite)
    zona: "America/Mexico_City",
    desde: null, // "yyyy-MM-dd" para forzar rango (opcional)
    hasta: null,
    whereExtra: null,
    margenDias: 3, // NetSuite registra la venta hasta ±N días distinto al banco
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
const normLlave = (v) => String(v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const toNum = (v) => {
  if (isEmpty(v)) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const n = Number(String(v).replace(/[$\s]/g, "").replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
};
const get = (row, col) => {
  const k = Object.keys(row).find((x) => N(x) === N(col));
  return k ? row[k] : "";
};
const isJunkHeader = (h) => !N(h) || /^_*empty/i.test(String(h));
const toISO = (v) => {
  if (isEmpty(v)) return null;
  if (typeof v === "number" || /^\d+(\.\d+)?$/.test(String(v).trim())) {
    const n = Number(v);
    if (n > 20000 && n < 80000)
      return new Date(Math.round((n - 25569) * 86400000)).toISOString().slice(0, 10);
  }
  const t = String(v).trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(t);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return null;
};

// ---------- Filas del contrato/cuenta del registro ----------
const delBanco = $input.all().map((i) => i.json || {})
  .filter((src) => profile.cuentas.includes(normCuenta(get(src, cfg.mapeo.cuenta))));

// ---------- Rango: hasta ayer (o hasta forzado); desde la 1a fecha del extracto (o forzado) ----------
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
  const vistos = [...new Set($input.all().map((i) => normCuenta(get(i.json || {}, cfg.mapeo.cuenta))))].join(", ");
  throw new Error(
    `0 filas para ${profile.nombre} (${profile.cuentas.join(", ")}). ${cfg.mapeo.cuenta} en el TXT: ${vistos}. Columnas: ${cols}`,
  );
}

// ---------- Queries ----------
const esc = (s) => `'${String(s).replace(/'/g, "''")}'`;
const cuentasNS = [].concat(ns.cuentasNS || profile.cuentasNS || []).filter(Boolean);
if (!cuentasNS.length)
  throw new Error(`Sin cuenta NetSuite para ${profile.nombre}: llena cuenta_netsuite en bank_registry`);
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
    ...campos.map((c, i) => `t.${c} AS llave_${i}`),
    "BUILTIN.DF(t.entity) AS entidad",
    "COALESCE(c.vatregnumber, v.vatregnumber) AS nit",
    "a.acctnumber AS cuenta_ns",
    "BUILTIN.DF(a.id) AS cuenta_nombre",
    "a.fullname AS cuenta_jerarquia",
    "SUM(tal.debit) AS debito",
    "SUM(tal.credit) AS credito",
  ].join(", ") +
  ` FROM transaction t` +
  ` JOIN transactionaccountingline tal ON tal.transaction = t.id AND tal.posting = 'T'` +
  ` JOIN account a ON a.id = tal.account` +
  ` LEFT JOIN customer c ON c.id = t.entity` +
  ` LEFT JOIN vendor v ON v.id = t.entity` +
  ` WHERE a.acctnumber IN (${cuentasNS.map(esc).join(", ")})` +
  (tipos.length ? ` AND t.type IN (${tipos.map(esc).join(", ")})` : "") +
  (excluir.length ? ` AND t.type NOT IN (${excluir.map(esc).join(", ")})` : "") +
  (ns.whereExtra ? ` AND ${ns.whereExtra}` : "");

const GROUP =
  " GROUP BY " +
  [
    "t.id", "t.type", "BUILTIN.DF(t.type)", "t.tranid", "t.trandate", "t.voided",
    "t.memo", "t.trandisplayname",
    ...campos.map((c) => `t.${c}`),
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
  queries.push(SELECT + ` AND t.trandate = TO_DATE('${d.toISODate()}', 'YYYY-MM-DD')` + GROUP);
if (!queries.length) queries.push(SELECT + " AND 1 = 0" + GROUP);

console.log(
  `${profile.nombre} | NS ${cuentasNS.join(",")} | ${desdeISO} a ${hastaISO} (consulta ${qDesde.toISODate()} a ${qHasta.toISODate()}) | extracto: ${extracto.length} | queries: ${queries.length}`,
);

return queries.map((query, i) => ({
  json: i === 0
    ? { query, extracto, columnas, cfg, periodo: { desde: desdeISO, hasta: hastaISO } }
    : { query },
}));
  },
  "Normalize": async function ($, $input, DateTime, $now) {
// ============================================================
// [ADAPTER bbva_mx] NORMALIZE -> CONTRATO
// Salida: { extracto[], netsuite[], columnasExtracto[], mapeo, periodo }
// netsuite[].total = debito - credito en la cuenta del banco
// netsuite[].cuenta = "11100537 BANCOLOMBIA 005-941901-09" (número + nombre de la cuenta)
// ============================================================

const bq = $("Build Queries").first().json;

const normLlave = (v) => String(v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const toNum = (v) => {
  if (v === null || v === undefined || String(v).trim() === "") return null;
  const n = Number(String(v).replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
};
const r2 = (n) => Math.round(n * 100) / 100;
const nombreCuenta = (num, df) => {
  const n = String(df ?? "").split(" : ").pop().trim();
  return !n ? num : n.startsWith(num) ? n : `${num} ${n}`;
};

const totalQueries = $("Build Queries").all().length;
const resultados = $input.all();
if (resultados.length < totalQueries)
  throw new Error(`Llegaron ${resultados.length} resultados de ${totalQueries} queries: falta información de NetSuite`);

const netsuite = [];
const vistos = new Set();
for (const it of resultados) {
  for (const r of it.json?.items || []) {
    const id = String(r.id ?? "");
    const cuenta = String(r.cuenta_ns ?? "");
    const uid = `${id}|${cuenta}`;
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
console.log(`NetSuite: ${antes} consultados, ${antes - netsuite.length} descartados por estar fuera del período sin cruce`);

const porTipo = netsuite.reduce((m, r) => ((m[r.tipoCodigo] = (m[r.tipoCodigo] || 0) + 1), m), {});
console.log(`Registros NetSuite: ${netsuite.length}`, porTipo);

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
