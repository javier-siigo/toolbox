/* eslint-disable */
// @ts-nocheck
// Copia literal de los nodos Code del flujo n8n "Adapter | ePayco CO" (So0yAQTqTmlYYuvt).
// Provisional: el portal concilia con este código mientras n8n Cloud no tenga ejecuciones.
// Si cambias la lógica aquí, replica el cambio en n8n (y viceversa). Generado; no lo reformatees.
import type { NodosCodigo } from "../runtime";

export const nodos: NodosCodigo = {
  "Map ePayco": async function ($, $input, DateTime, $now) {
// ============================================================
// [ADAPTER epayco_co] MAPEAR CONSOLIDADO LATAM (ePayco Colombia)
// Excel "Consolidado_LATAM" de Tesorería (varios países y pasarelas). Se usan solo las filas
// Pais = Colombia y Plataforma = "EpayCO Extracto": el extracto del saldo ePayco
// (cuenta NetSuite 11300502 PAGOS ONLINE : PAGOS ONLINE VARIOS : E PAYCO).
// Campos marcados por la contadora (en amarillo): Ref.Payco/Talon/Ticket_Number (LLAVE),
// Plataforma, Fecha, Monto, Tipo Movimiento. Lo demás va como información en Descripcion.
// Tipo Movimiento:
//   ABONO TRANSACCIÓN               -> una fila por referencia (crédito). En NetSuite la
//                                      referencia es custbody_ks_siigo_id_transaccion del Pago /
//                                      Depósito de cliente.
//   COSTO PROCESAMIENTO EPAYCO + IVA -> una fila por día (débito), llave "COSTOS EPAYCO dd/mm/aaaa"
//   SOLICITUD DE RETIRO / otros     -> una fila cada uno, llave "<TIPO> <referencia>"
// Cada abono se completa con su fila de EpayCO_PSE / EpayCO Efectivo (misma referencia):
// franquicia, respuesta, autorización y Ref Cliente.
// ============================================================
const N = (s) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const isEmpty = (v) => v === null || v === undefined || String(v).trim() === "";
const profile = $("Start").first().json.profile || {};
const cuenta = (profile.cuentas || [])[0] || "EPAYCO";

const items = $input.all().map((i) => i.json || {});
if (!items.length) throw new Error("El Excel de ePayco llegó vacío");
const keyOf = (row, ...cols) => Object.keys(row).find((k) => cols.map(N).includes(N(k)));
const k0 = items[0];
const K = {
  pais: keyOf(k0, "Pais"),
  plataforma: keyOf(k0, "Plataforma"),
  fecha: keyOf(k0, "Fecha"),
  monto: keyOf(k0, "Monto"),
  ref: keyOf(k0, "Ref.Payco/Talon/Ticket_Number", "Ref.Payco", "Referencia Payco"),
  refCliente: keyOf(k0, "Ref Cliente"),
  cliente: keyOf(k0, "Cliente"),
  franquicia: keyOf(k0, "Franquicia"),
  respuesta: keyOf(k0, "Respuesta"),
  autorizacion: keyOf(k0, "Autorizacion/approval_code", "Autorizacion"),
  tipo: keyOf(k0, "Tipo Movimiento"),
};
for (const k of ["plataforma", "fecha", "monto", "ref", "tipo"])
  if (!K[k]) throw new Error("Falta la columna " + k + " en el Excel de ePayco. Columnas: " + Object.keys(k0).join(" | "));
const val = (r, k) => (K[k] ? r[K[k]] : "");
const txt = (r, k) => String(val(r, k) ?? "").replace(/\s{2,}/g, " ").trim();

const num = (v) => {
  if (isEmpty(v)) return null;
  if (typeof v === "number") return v;
  const n = Number(String(v).replace(/[$\s,]/g, ""));
  return Number.isFinite(n) ? n : null;
};
const p2 = (n) => String(n).padStart(2, "0");
// serial de Excel (46339), aaaa-mm-dd o dd/mm/aaaa -> dd/mm/aaaa
const fecha = (v) => {
  if (isEmpty(v)) return "";
  const t = String(v).trim();
  let m;
  if (/^\d+(\.\d+)?$/.test(t) && +t > 20000 && +t < 80000) {
    const d = new Date(Math.round((Math.floor(+t) - 25569) * 86400000));
    return p2(d.getUTCDate()) + "/" + p2(d.getUTCMonth() + 1) + "/" + d.getUTCFullYear();
  }
  if ((m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t))) return m[3] + "/" + m[2] + "/" + m[1];
  if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(t))) return p2(m[1]) + "/" + p2(m[2]) + "/" + m[3];
  return "";
};
const r2 = (n) => Math.round(n * 100) / 100;

const esColombia = (r) => !K.pais || N(val(r, "pais")) === "colombia";
const plat = (r) => N(val(r, "plataforma"));
const extracto = items.filter((r) => esColombia(r) && plat(r) === "epaycoextracto");
if (!extracto.length) {
  const vistas = [...new Set(items.map((r) => txt(r, "plataforma")))].join(", ");
  throw new Error("El Excel no trae filas 'EpayCO Extracto' de Colombia. Plataformas: " + vistas);
}

// Detalle de la transacción (PSE / Efectivo) por referencia, preferir la Aprobada
const detalle = new Map();
for (const r of items) {
  if (!esColombia(r)) continue;
  const p = plat(r);
  if (p !== "epaycopse" && p !== "epaycoefectivo") continue;
  const ref = txt(r, "ref");
  if (!ref) continue;
  const prev = detalle.get(ref);
  if (!prev || (!/aprobad/i.test(txt(prev, "respuesta")) && /aprobad/i.test(txt(r, "respuesta")))) detalle.set(ref, r);
}

const out = [];
const costos = new Map(); // dd/mm/aaaa -> { total, n }
for (const r of extracto) {
  const tipo = txt(r, "tipo");
  const t = N(tipo);
  const f = fecha(val(r, "fecha"));
  const monto = num(val(r, "monto"));
  const ref = txt(r, "ref");
  if (monto === null || monto === 0) continue;

  if (t.startsWith("costoprocesamiento") || t.startsWith("ivacostoprocesamiento")) {
    const c = costos.get(f) || { total: 0, n: 0, costo: 0, iva: 0 };
    c.total += monto; c.n += 1;
    if (t.startsWith("iva")) c.iva += monto; else c.costo += monto;
    costos.set(f, c);
    continue;
  }

  const esAbono = t.startsWith("abono");
  const d = esAbono ? detalle.get(ref) : null;
  out.push({ json: {
    "Origen": esAbono ? "Abono" : tipo,
    "Cuenta": cuenta,
    "Fecha_Movimiento": f,
    "Plataforma": txt(r, "plataforma"),
    "Ref.Payco": ref,
    "Tipo Movimiento ePayco": tipo,
    "Origen Pago": d ? txt(d, "plataforma") : "",
    "Franquicia": d ? txt(d, "franquicia") : "",
    "Respuesta": d ? txt(d, "respuesta") : "",
    "Autorizacion": d ? txt(d, "autorizacion") : "",
    "Ref Cliente": d ? txt(d, "refCliente") : "",
    "Llave": esAbono ? ref : (tipo.toUpperCase() + " " + ref).trim(),
    "Monto": Math.abs(monto),
    "Tipo Movimiento": monto < 0 ? "Debito" : "Credito",
    "Descripcion": [
      "Ref.Payco: " + ref,
      tipo,
      txt(r, "plataforma"),
      d && txt(d, "plataforma") + (txt(d, "franquicia") ? " " + txt(d, "franquicia") : ""),
      d && txt(d, "respuesta"),
      d && txt(d, "autorizacion") && "Autorización: " + txt(d, "autorizacion"),
      d && txt(d, "refCliente") && "Ref Cliente: " + txt(d, "refCliente"),
    ].filter(Boolean).join(" | "),
  }});
}

for (const [f, c] of costos) {
  out.push({ json: {
    "Origen": "Costos",
    "Cuenta": cuenta,
    "Fecha_Movimiento": f,
    "Plataforma": "EpayCO Extracto",
    "Tipo Movimiento ePayco": "COSTO PROCESAMIENTO + IVA",
    "Llave": "COSTOS EPAYCO " + f,
    "Monto": r2(Math.abs(c.total)),
    "Tipo Movimiento": c.total < 0 ? "Debito" : "Credito",
    "Descripcion": "Costos ePayco del " + f + ": procesamiento " + r2(Math.abs(c.costo)) + " + IVA " + r2(Math.abs(c.iva)) + " (" + c.n + " líneas)",
  }});
}
console.log("Extracto ePayco: " + extracto.length + " filas | movimientos: " + (out.length - costos.size) + " | días con costos: " + costos.size + " | detalle PSE/Efectivo: " + detalle.size);
return out;
  },
  "Build Queries": async function ($, $input, DateTime, $now) {
// ============================================================
// [ADAPTER epayco_co] BUILD QUERIES
// Mismo esquema NetSuite que los demás adapters: todo lo contabilizado en la cuenta del banco
// (cuenta_netsuite = 11300502 E PAYCO), una query por día, hasta ayer.
// Campo de llave: custbody_ks_siigo_id_transaccion (Ref.Payco en el Pago / Depósito de cliente).
// ============================================================
const DEFAULTS = {
  mapeo: { llave: "Llave", monto: "Monto", cuenta: "Cuenta", tipoMov: "Tipo Movimiento", fecha: "Fecha_Movimiento" },
  tiposMov: ["credito", "debito"],
  netsuite: {
    camposLlave: ["custbody_ks_siigo_id_transaccion"],
    tipos: null,
    excluirTipos: ["FxReval"],
    cuentasNS: null,
    zona: "America/Bogota",
    desde: null,
    hasta: null,
    whereExtra: null,
    margenDias: 3,
  },
};
const profile = $("Start").first().json.profile;
const ov = profile.overrides || {};
const cfg = { ...DEFAULTS, ...ov, mapeo: { ...DEFAULTS.mapeo, ...(ov.mapeo || {}) }, netsuite: { ...DEFAULTS.netsuite, ...(ov.netsuite || {}) } };
const ns = cfg.netsuite;

const N = (s) => String(s ?? "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
const isEmpty = (v) => v === null || v === undefined || String(v).trim() === "";
const normCuenta = (v) => String(v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const toNum = (v) => {
  if (isEmpty(v)) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const n = Number(String(v).replace(/[$\s,]/g, ""));
  return Number.isFinite(n) ? n : null;
};
const get = (row, c) => { const k = Object.keys(row).find((x) => N(x) === N(c)); return k ? row[k] : ""; };
const toISO = (v) => {
  if (isEmpty(v)) return null;
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(String(v).trim());
  return m ? m[3] + "-" + m[2].padStart(2, "0") + "-" + m[1].padStart(2, "0") : null;
};

const delBanco = $input.all().map((i) => i.json || {}).filter((s) => profile.cuentas.includes(normCuenta(get(s, cfg.mapeo.cuenta))));

const hoy = DateTime.now().setZone(ns.zona).startOf("day");
const ayer = hoy.minus({ days: 1 });
const fechasExt = delBanco.map((s) => toISO(get(s, cfg.mapeo.fecha))).filter(Boolean).sort();
const hasta = ns.hasta ? DateTime.fromISO(ns.hasta, { zone: ns.zona }) : ayer;
const desde = ns.desde ? DateTime.fromISO(ns.desde, { zone: ns.zona }) : fechasExt.length ? DateTime.fromISO(fechasExt[0], { zone: ns.zona }) : hasta.startOf("month");
const desdeISO = desde.toISODate();
const hastaISO = hasta.toISODate();

const extracto = [];
const columnas = [];
const seen = new Set();
const tiposMov = cfg.tiposMov.map(N);
for (const raw of delBanco) {
  for (const k of Object.keys(raw)) if (!seen.has(k)) { seen.add(k); columnas.push(k); }
  const fecha = toISO(get(raw, cfg.mapeo.fecha));
  const sentido = N(get(raw, cfg.mapeo.tipoMov));
  extracto.push({
    llave: String(get(raw, cfg.mapeo.llave) ?? "").trim(),
    monto: toNum(get(raw, cfg.mapeo.monto)),
    fecha,
    sentido,
    aplica: tiposMov.includes(sentido),
    enPeriodo: !fecha || (fecha >= desdeISO && fecha <= hastaISO),
    raw,
  });
}
if (!extracto.length)
  throw new Error("0 filas para " + profile.nombre + " (" + profile.cuentas.join(", ") + ")");

const esc = (s) => "'" + String(s).replace(/'/g, "''") + "'";
const cuentasNS = [].concat(ns.cuentasNS || profile.cuentasNS || []).filter(Boolean);
if (!cuentasNS.length) throw new Error("Sin cuenta NetSuite para " + profile.nombre + ": llena cuenta_netsuite en bank_registry");
const campos = [].concat(ns.camposLlave || []).filter(Boolean);
const tipos = [].concat(ns.tipos || []).filter(Boolean);
const excluir = [].concat(ns.excluirTipos || []).filter(Boolean);

const SELECT = [
  "SELECT t.id", "t.type", "BUILTIN.DF(t.type) AS tipo", "t.tranid",
  "TO_CHAR(t.trandate, 'YYYY-MM-DD') AS fecha_iso", "t.voided", "t.memo", "t.trandisplayname",
  ...campos.map((c, i) => "t." + c + " AS llave_" + i),
  "BUILTIN.DF(t.entity) AS entidad", "COALESCE(c.vatregnumber, v.vatregnumber) AS nit",
  "a.acctnumber AS cuenta_ns", "BUILTIN.DF(a.id) AS cuenta_nombre", "a.fullname AS cuenta_jerarquia",
  "SUM(tal.debit) AS debito", "SUM(tal.credit) AS credito",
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
const GROUP = " GROUP BY " + [
  "t.id", "t.type", "BUILTIN.DF(t.type)", "t.tranid", "t.trandate", "t.voided", "t.memo", "t.trandisplayname",
  ...campos.filter((c) => c !== "memo").map((c) => "t." + c),
  "BUILTIN.DF(t.entity)", "c.vatregnumber", "v.vatregnumber", "a.acctnumber", "BUILTIN.DF(a.id)", "a.fullname",
].join(", ") + " ORDER BY t.id, a.acctnumber";

const margen = Number(ns.margenDias) || 0;
const qDesde = desde.minus({ days: margen });
const qHasta = DateTime.min(hasta.plus({ days: margen }), ayer);
const queries = [];
for (let d = qDesde; d <= qHasta; d = d.plus({ days: 1 }))
  queries.push(SELECT + " AND t.trandate = TO_DATE('" + d.toISODate() + "', 'YYYY-MM-DD')" + GROUP);
if (!queries.length) queries.push(SELECT + " AND 1 = 0" + GROUP);

console.log(profile.nombre + " | NS " + cuentasNS.join(",") + " | " + desdeISO + " a " + hastaISO + " | extracto: " + extracto.length + " | queries: " + queries.length);
return queries.map((query, i) => ({
  json: i === 0 ? { query, extracto, columnas, cfg, periodo: { desde: desdeISO, hasta: hastaISO } } : { query },
}));
  },
  "Normalize": async function ($, $input, DateTime, $now) {
// ============================================================
// [ADAPTER epayco_co] NORMALIZE -> CONTRATO
// Salida: { extracto[], netsuite[], columnasExtracto[], mapeo, periodo } (igual que los demás)
// Llave NetSuite: custbody_ks_siigo_id_transaccion (llave_0) = Ref.Payco del abono, en el
// Pago / Depósito de cliente. Cruce:
//   1) Referencia exacta (Merge Results junta todos los registros con esa referencia).
//   2) Sin referencia en NetSuite: mismo monto y fecha a <= 3 días, solo si es único en los
//      dos lados (el registro recibe la referencia del abono).
// Costos diarios y retiros quedan con su llave descriptiva hasta que NetSuite los registre.
// La columna "Cruce" dice cuál usó.
// ============================================================
const bq = $("Build Queries").first().json;
const COL_CRUCE = "Cruce";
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
    const debito = toNum(r.debito) ?? 0;
    const credito = toNum(r.credito) ?? 0;
    const ref = String(r.llave_0 ?? "").trim();
    netsuite.push({
      uid, id,
      llaves: ref ? [ref] : [],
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

const extracto = bq.extracto || [];
const { desde, hasta } = bq.periodo || {};
const enRango = (f) => !desde || !hasta || (f >= desde && f <= hasta);
const dias = (a, b) => (a && b ? Math.abs((new Date(a) - new Date(b)) / 864e5) : 999);
const signoOk = (e, r) => (e.sentido === "debito" ? r.total < 0 : r.total > 0);
const cent = (n) => Math.round(Math.abs(n) * 100);

const porLlave = new Map();
for (const r of netsuite) for (const k of r.llaves) {
  if (!porLlave.has(k)) porLlave.set(k, []);
  porLlave.get(k).push(r);
}
const cruce = new Map();
const usados = new Set();
for (const e of extracto) {
  if (e.llave && porLlave.has(e.llave)) {
    cruce.set(e, "Ref.Payco");
    porLlave.get(e.llave).forEach((r) => usados.add(r.uid));
  }
}
// 2) monto + fecha, único en los dos lados (solo abonos con referencia numérica)
const libres = netsuite.filter((r) => !usados.has(r.uid) && !r.llaves.some((k) => extracto.some((e) => e.llave === k)));
const pendientes = extracto.filter((e) => !cruce.has(e) && e.aplica && /^\d+$/.test(e.llave) && e.monto !== null);
const cand = (e) => libres.filter((r) => !usados.has(r.uid) && enRango(r.fecha) && signoOk(e, r) && cent(r.total) === cent(e.monto) && dias(e.fecha, r.fecha) <= 3);
for (const e of pendientes) {
  const rs = cand(e);
  if (rs.length !== 1) continue;
  if (pendientes.some((x) => x !== e && !cruce.has(x) && cand(x).includes(rs[0]))) continue;
  const r = rs[0];
  usados.add(r.uid);
  r.llaves = [e.llave];
  cruce.set(e, "Monto y fecha (sin Ref.Payco en NetSuite" + (r.memo ? ": " + r.memo : "") + ")");
}

const resumen = {};
for (const e of extracto) {
  const regla = cruce.get(e) || "";
  if (e.raw) e.raw[COL_CRUCE] = regla;
  const k = regla.split(" (")[0] || "Sin cruce";
  resumen[k] = (resumen[k] || 0) + 1;
}
const columnas = [...(bq.columnas || [])];
if (!columnas.includes(COL_CRUCE)) columnas.push(COL_CRUCE);

const llavesExt = new Set(extracto.map((e) => e.llave).filter(Boolean));
const antes = netsuite.length;
for (let i = netsuite.length - 1; i >= 0; i--) {
  const r = netsuite[i];
  if (!enRango(r.fecha) && !r.llaves.some((k) => llavesExt.has(k))) netsuite.splice(i, 1);
}
console.log("Cruces:", resumen, "| NetSuite: " + antes + " consultados, " + (antes - netsuite.length) + " fuera del período sin cruce");

return [{ json: { extracto, netsuite, columnasExtracto: columnas, mapeo: bq.cfg.mapeo, periodo: bq.periodo } }];
  },
};
