/* eslint-disable */
// @ts-nocheck
// Copia literal de los nodos Code del flujo n8n "Adapter | General" (hPuI0mj0N18tXSiq).
// Provisional: el portal concilia con este código mientras n8n Cloud no tenga ejecuciones.
// Si cambias la lógica aquí, replica el cambio en n8n (y viceversa). Generado; no lo reformatees.
import type { NodosCodigo } from "../runtime";

export const nodos: NodosCodigo = {
  "Build Queries": async function ($, $input, DateTime, $now) {
// ============================================================
// [ADAPTER flowid_netsuite] BUILD QUERIES
// Trae TODAS las transacciones contabilizadas en la cuenta del banco en NetSuite
// (pagos, depósitos, diarios, pagos a proveedores, cheques, ventas, anulaciones...),
// débitos y créditos, del día 1 del mes hasta ayer.
// Una query por día; el subflujo SuiteQL pagina (offset) mientras hasMore = true.
// Cuenta NetSuite: columna cuenta_netsuite del registro (o overrides.netsuite.cuentasNS).
// ============================================================

const DEFAULTS = {
  mapeo: {
    llave: "Flow Id",
    monto: "Monto",
    cuenta: "Cuenta",
    tipoMov: "Tipo Movimiento",
    fecha: "Fecha_Transaccion",
  },
  tiposMov: ["credito", "debito"],
  netsuite: {
    camposLlave: [
      "custbody_ks_numcomprobante",
      "custbody_ks_siigo_id_transaccion",
    ],
    tipos: null, // null = todos los tipos
    excluirTipos: ["FxReval"], // revaluación cambiaria: no es movimiento del banco
    cuentasNS: null, // si es null se usa profile.cuentasNS (columna cuenta_netsuite)
    zona: "America/Bogota",
    desde: null, // "yyyy-MM-dd" para forzar un rango (opcional)
    hasta: null,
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
    .replace(/\s+/g, " ");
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

// fecha -> "yyyy-MM-dd" (acepta dd/mm/yyyy, yyyy-mm-dd o serial de Excel)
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

// ---------- Rango: día 1 del mes de ayer -> ayer ----------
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

for (const it of $input.all()) {
  const src = it.json || {};
  if (!profile.cuentas.includes(normCuenta(get(src, cfg.mapeo.cuenta))))
    continue;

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
  const sentido = N(get(raw, cfg.mapeo.tipoMov)); // "credito" | "debito"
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
  throw new Error(
    `0 filas para ${profile.nombre} (${profile.cuentas.join(", ")}). Columnas leídas: ${cols}`,
  );
}

// ---------- Queries (una por día, el subflujo pagina) ----------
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
  (excluir.length ? ` AND t.type NOT IN (${excluir.map(esc).join(", ")})` : "");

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
  " ORDER BY t.id, a.acctnumber"; // orden estable para paginar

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

// el 1er item lleva el extracto para el Normalize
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
// [ADAPTER flowid_netsuite] NORMALIZE -> CONTRATO
// Salida: { extracto[], netsuite[], columnasExtracto[], mapeo, periodo }
// netsuite[].total = debito - credito (en la cuenta del banco):
//   > 0 entra plata (crédito en extracto), < 0 sale plata (débito en extracto)
// netsuite[].cuenta = "11100537 BANCOLOMBIA 005-941901-09" (número + nombre de la cuenta)
// ============================================================

const bq = $("Build Queries").first().json;

const normLlave = (v) =>
  String(v ?? "")
    .trim()
    .replace(/\s+/g, " ");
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

// Control: debe llegar un resultado por cada query (un día)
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
    const uid = `${id}|${cuenta}`; // una transacción puede tocar 2 cuentas del banco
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
