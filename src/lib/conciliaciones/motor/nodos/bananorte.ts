/* eslint-disable */
// @ts-nocheck
// Copia literal de los nodos Code del flujo n8n "Adapter | Bananorte" (WfXgwCSjgSBTCtoK).
// Provisional: el portal concilia con este código mientras n8n Cloud no tenga ejecuciones.
// Si cambias la lógica aquí, replica el cambio en n8n (y viceversa). Generado; no lo reformatees.
import type { NodosCodigo } from "../runtime";

export const nodos: NodosCodigo = {
  "Build Queries": async function ($, $input, DateTime, $now) {
// ============================================================
// [ADAPTER banorte_txt] BUILD QUERIES (incluye el mapeo de columnas)
// Mapeo: deja el Excel del util con los nombres que espera el orquestador:
// Monto (absoluto), Tipo Movimiento, Fecha_Transaccion, Fecha_Movimiento, Descripcion.
// Se hace aquí (antes era el nodo Map Columns) para no guardar otra copia de todas las filas:
// con extractos grandes (~30 mil filas) n8n se quedaba sin memoria.
// Llave: Control Interno Comercio (TXT) <-> custbody_referencia (NetSuite)
// Periodo del banco: Fecha Abono (Fecha_Movimiento) = cuando entra la plata a la cuenta
// (ej. venta del 30/10 abonada el 03/11 entra en noviembre).
// NetSuite: solo el mes conciliado, del día 1 hasta ayer (o fin de mes si ya pasó). Nada de otros
// meses: una referencia de octubre puede repetirse en noviembre y cruzar mal.
// Una query por día; el subflujo SuiteQL pagina.
// ============================================================

const DEFAULTS = {
  mapeo: {
    llave: "Control Interno Comercio",
    monto: "Monto",
    cuenta: "Contrato",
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
  String(s ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]/g, "");
const isEmpty = (v) => v === null || v === undefined || String(v).trim() === "";
const normCuenta = (v) =>
  String(v ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
const normLlave = (v) =>
  String(v ?? "")
    .trim()
    .replace(/\s+/g, "")
    .replace(/^0+(?=\d)/, "");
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
      return new Date(Math.round((n - 25569) * 86400000))
        .toISOString()
        .slice(0, 10);
  }
  const t = String(v).trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(t);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return null;
};

// ---------- Mapeo de columnas del Excel de Banorte ----------
const numBanorte = (v) => {
  const n = Number(String(v ?? "").replace(/[$,\s]/g, ""));
  return Number.isFinite(n) ? n : null;
};
const mapRow = (r) => {
  const out = {};
  for (const [k, v] of Object.entries(r)) {
    if (k === "Fecha Transacción") out["Fecha_Transaccion"] = v;
    else if (k === "Fecha Abono") out["Fecha_Movimiento"] = v;
    else out[k] = v;
  }
  const importe = numBanorte(r["Importe"]);
  const neto = numBanorte(r["Importe Neto"]) ?? importe;
  out["Control Interno Comercio"] = String(r["Control Interno Comercio"] ?? "").trim();
  out["Monto"] = importe === null ? "" : Math.abs(importe);
  out["Tipo Movimiento"] = neto !== null && neto < 0 ? "Debito" : "Credito";
  out["Descripcion"] = [
    r["Leyenda"], r["Tipo Cuenta"], r["Cuenta"],
    r["Autorización"] ? `Aut ${r["Autorización"]}` : "",
    r["Hora Transacción"],
  ].filter((x) => String(x ?? "").trim()).join(" | ");
  return out;
};

const entrada = $input.all();
if (!entrada.length) throw new Error("El TXT no produjo filas (revisar el Excel de Banorte)");
if (!entrada.some((i) => String(i.json?.["Control Interno Comercio"] ?? "").trim()))
  throw new Error("El Excel no trae la columna 'Control Interno Comercio'");

// ---------- Filas del contrato/cuenta del registro ----------
const delBanco = [];
for (const it of entrada) {
  const r = it.json || {};
  if (profile.cuentas.includes(normCuenta(get(r, cfg.mapeo.cuenta)))) delBanco.push(mapRow(r));
}

// ---------- Rango: día 1 del mes de ayer -> ayer (como el adapter General) ----------
const hoy = DateTime.now().setZone(ns.zona).startOf("day");
const hasta = ns.hasta
  ? DateTime.fromISO(ns.hasta, { zone: ns.zona })
  : hoy.minus({ days: 1 });
const desde = ns.desde
  ? DateTime.fromISO(ns.desde, { zone: ns.zona })
  : hasta.startOf("month");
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
    if (!seen.has(k)) {
      seen.add(k);
      columnas.push(k);
    }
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
  const cols = Object.keys(entrada[0]?.json || {}).join(", ");
  const vistos = [
    ...new Set(entrada.map((i) => normCuenta(get(i.json || {}, cfg.mapeo.cuenta)))),
  ].join(", ");
  throw new Error(
    `0 filas para ${profile.nombre} (${profile.cuentas.join(", ")}). ${cfg.mapeo.cuenta} en el TXT: ${vistos}. Columnas: ${cols}`,
  );
}

// ---------- Queries ----------
const esc = (s) => `'${String(s).replace(/'/g, "''")}'`;
const cuentasNS = []
  .concat(ns.cuentasNS || profile.cuentasNS || [])
  .filter(Boolean);
if (!cuentasNS.length)
  throw new Error(
    `Sin cuenta NetSuite para ${profile.nombre}: llena cuenta_netsuite en bank_registry`,
  );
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
  (excluir.length
    ? ` AND t.type NOT IN (${excluir.map(esc).join(", ")})`
    : "") +
  (ns.whereExtra ? ` AND ${ns.whereExtra}` : "");

const GROUP =
  " GROUP BY " +
  [
    "t.id",
    "t.type",
    "BUILTIN.DF(t.type)",
    "t.tranid",
    "t.trandate",
    "t.voided",
    "t.memo",
    "t.trandisplayname",
    ...campos.map((c) => `t.${c}`),
    "BUILTIN.DF(t.entity)",
    "c.vatregnumber",
    "v.vatregnumber",
    "a.acctnumber",
    "BUILTIN.DF(a.id)",
    "a.fullname",
  ].join(", ") +
  " ORDER BY t.id, a.acctnumber";

const queries = [];
for (let d = desde; d <= hasta; d = d.plus({ days: 1 }))
  queries.push(
    SELECT +
      ` AND t.trandate = TO_DATE('${d.toISODate()}', 'YYYY-MM-DD')` +
      GROUP,
  );
if (!queries.length) queries.push(SELECT + " AND 1 = 0" + GROUP);

console.log(
  `${profile.nombre} | NS ${cuentasNS.join(",")} | ${desdeISO} a ${hastaISO} | extracto: ${extracto.length} | queries: ${queries.length}`,
);

return queries.map((query, i) => ({
  json:
    i === 0
      ? {
          query,
          extracto,
          columnas,
          cfg,
          periodo: { desde: desdeISO, hasta: hastaISO },
        }
      : { query },
}));
  },
  "Normalize": async function ($, $input, DateTime, $now) {
// ============================================================
// [ADAPTER banorte_txt] NORMALIZE -> CONTRATO
// Salida: { extracto[], netsuite[], columnasExtracto[], mapeo, periodo }
// netsuite[].total = debito - credito en la cuenta del banco
// netsuite[].cuenta = "11100537 BANCOLOMBIA 005-941901-09" (número + nombre de la cuenta)
// ============================================================

const bq = $("Build Queries").first().json;

const normLlave = (v) =>
  String(v ?? "")
    .trim()
    .replace(/\s+/g, "")
    .replace(/^0+(?=\d)/, "");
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
  throw new Error(
    `Llegaron ${resultados.length} resultados de ${totalQueries} queries: falta información de NetSuite`,
  );

const netsuite = [];
const vistos = new Set();
for (const it of resultados) {
  for (const r of it.json?.items || []) {
    const id = String(r.id ?? "");
    const cuenta = String(r.cuenta_ns ?? "");
    const uid = `${id}|${cuenta}`;
    if (!id || vistos.has(uid)) continue;
    vistos.add(uid);

    const llaves = [
      ...new Set(
        Object.keys(r)
          .filter((k) => /^llave_\d+$/.test(k))
          .sort()
          .map((k) => normLlave(r[k]))
          .filter(Boolean),
      ),
    ];
    const debito = toNum(r.debito) ?? 0;
    const credito = toNum(r.credito) ?? 0;

    netsuite.push({
      uid,
      id,
      llaves,
      fecha: r.fecha_iso ?? "",
      tipoCodigo: r.type ?? "",
      tipo: r.tipo ?? "",
      anulado: String(r.voided ?? "").toUpperCase() === "T",
      debito,
      credito,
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

// Antes del período (ventas del mes anterior) solo se conserva lo que cruza con el extracto
const llavesExt = new Set((bq.extracto || []).map((e) => e.llave).filter(Boolean));
const { desde, hasta } = bq.periodo || {};
const antes = netsuite.length;
const enRango = (f) => !desde || !hasta || (f >= desde && f <= hasta);
for (let i = netsuite.length - 1; i >= 0; i--) {
  const r = netsuite[i];
  if (!enRango(r.fecha) && !r.llaves.some((k) => llavesExt.has(k))) netsuite.splice(i, 1);
}
console.log(`NetSuite: ${antes} consultados, ${antes - netsuite.length} descartados por estar fuera del período sin cruce`);

const porTipo = netsuite.reduce(
  (m, r) => ((m[r.tipoCodigo] = (m[r.tipoCodigo] || 0) + 1), m),
  {},
);
console.log(`Registros NetSuite: ${netsuite.length}`, porTipo);

return [
  {
    json: {
      extracto: bq.extracto,
      netsuite,
      columnasExtracto: bq.columnas,
      mapeo: bq.cfg.mapeo,
      periodo: bq.periodo,
    },
  },
];
  },
};
