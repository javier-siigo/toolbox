/* eslint-disable */
// @ts-nocheck
// Copia literal de los nodos Code del flujo n8n "Adapter | Banamex 681 MX" (yuwXAHCXUb254RFR).
// Provisional: el portal concilia con este código mientras n8n Cloud no tenga ejecuciones.
// Si cambias la lógica aquí, replica el cambio en n8n (y viceversa). Generado; no lo reformatees.
import type { NodosCodigo } from "../runtime";

export const nodos: NodosCodigo = {
  "Read Direct Debit TXT": async function ($, $input, DateTime, $now) {
// ============================================================
// [ADAPTER banamex_681_mx] LEER TXT DE DOMICILIACIÓN (Fase 2)
// Reemplaza el Excel "Domi fórmulas" (hoja Domi). Cada registro de detalle (tipo "02",
// 400 caracteres) se lee con las mismas posiciones (base 1) que sus fórmulas:
//   Codigo Respuesta = MID(275,5)  "00" = cobrado; otro código = rechazado (tipo 31)
//   Cuenta Cliente   = MID(78,18)  CLABE / cuenta del cliente (= custbody_referencia en NetSuite)
//   Importe          = MID(14,15) / 100. La fórmula usa MID(22,7) (5 enteros + 2 decimales):
//                      es el mismo valor mientras el importe sea < 100,000; aquí se lee completo.
//   Pedido           = MID(148,8)  llave de cruce (= custbody_pedido de la Venta de Contado)
//   Plaza            = MID(Cuenta Cliente,4,3)
//   Nombre           = MID(176,39)
//   Fecha            = MID(29,8)   AAAAMMDD
// Control: la suma de los importes debe ser el total del registro final "09".
// Los archivos llegan como binarios domiciliacion_0, domiciliacion_1, ... (opcionales).
// ============================================================
const item = $input.first();
const bin = item.binary || {};
const claves = Object.keys(bin)
  .filter((k) => /^domiciliacion_\d+$/.test(k))
  .sort((a, b) => Number(a.split("_")[1]) - Number(b.split("_")[1]));

const mid = (s, pos, len) => s.substr(pos - 1, len);
const registros = [];
const archivos = [];

for (const k of claves) {
  const nombreArchivo = bin[k].fileName || k;
  const buf = await this.helpers.getBinaryDataBuffer(0, k);
  const lineas = buf.toString("latin1").split(/\r?\n/).filter((l) => l.trim());
  const detalle = lineas.filter((l) => l.startsWith("02"));
  const trailer = lineas.find((l) => l.startsWith("09"));
  if (!detalle.length) throw new Error("El TXT " + nombreArchivo + " no tiene registros de detalle (tipo 02)");

  let centavos = 0;
  for (const l of detalle) {
    if (l.length < 279) throw new Error("Registro incompleto en " + nombreArchivo + " (" + l.length + " caracteres): " + l.slice(0, 40));
    const importe = Number(mid(l, 14, 15));
    if (!Number.isFinite(importe)) throw new Error("Importe ilegible en " + nombreArchivo + ": " + mid(l, 14, 15));
    centavos += importe;
    const cuenta = mid(l, 78, 18);
    const f = mid(l, 29, 8);
    registros.push({
      archivo: nombreArchivo,
      consecutivo: mid(l, 3, 7),
      codigoRespuesta: mid(l, 275, 5).trim(),
      cuentaCliente: cuenta,
      importe: importe / 100,
      pedido: mid(l, 148, 8).trim(),
      plaza: mid(cuenta, 4, 3),
      nombre: mid(l, 176, 39).trim(),
      fecha: /^\d{8}$/.test(f) ? f.slice(6, 8) + "/" + f.slice(4, 6) + "/" + f.slice(0, 4) : "",
    });
  }
  // registro final: termina con el total del archivo en centavos
  if (trailer && !trailer.trimEnd().endsWith(String(centavos).padStart(14, "0")))
    throw new Error("El total de " + nombreArchivo + " no cuadra con su registro final: suma " + (centavos / 100).toFixed(2) + " | " + trailer.trimEnd());
  archivos.push({ archivo: nombreArchivo, registros: detalle.length, total: centavos / 100 });
}

console.log("TXT de domiciliación:", archivos.length ? archivos : "ninguno");
return [{ json: { ...item.json, domiciliacion: { registros, archivos } }, binary: item.binary }];
  },
  "Map Banamex 681": async function ($, $input, DateTime, $now) {
// ============================================================
// [ADAPTER banamex_681_mx] MAPEAR (Fase 1 extracto Kyriba + Fase 2 domiciliación)
// Las dos fases quedan en el mismo extracto (columna Origen) y cruzan en una sola corrida.
//
// Fase 1 — hoja Maestra (Kyriba), cuenta "BNM MXN 681". NO se usa Flow Id como llave.
//   Referencia = "<texto libre>; <16 dígitos>". Los 16 dígitos son <prefijo 8><folio 8>:
//     prefijo "00000859" (orden de abono / SPEI) o "NN" + AAMMDD de la fecha (depósito).
//   Llave = "FOLIO " + folio sin ceros a la izquierda, que es el memo del Pago / Depósito
//   de cliente en NetSuite (0000085900685571 -> 685571). Si el patrón no valida, no hay llave.
//   Liquidaciones de domiciliación (ABONO LIQ DOMI / CTC 323 DOMICILIACION): son el total de
//   un archivo de cobros; no tienen un registro NetSuite propio. Quedan visibles con una
//   llave descriptiva que no cruza; el detalle se concilia con el TXT (Fase 2).
//
// Fase 2 — TXT de domiciliación (nodo "Read Direct Debit TXT").
//   Llave = "PEDIDO " + Pedido (MID 148,8) = custbody_pedido de la Venta de Contado.
//   Código de respuesta distinto de "00" = cobro rechazado: no movió dinero ("No aplica").
// ============================================================
const N = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const isEmpty = (v) => v === null || v === undefined || String(v).trim() === "";
const normCuenta = (v) => String(v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const sinCeros = (v) => String(v ?? "").replace(/^0+/, "");

const profile = $("Start").first().json.profile || {};
const cuentaBanco = (profile.cuentas || [])[0] || "";
const domi = $("Read Direct Debit TXT").first().json.domiciliacion || { registros: [] };

const get = (row, c) => {
  const k = Object.keys(row).find((x) => N(x) === N(c));
  return k ? row[k] : "";
};
const num = (v) => {
  if (isEmpty(v)) return null;
  if (typeof v === "number") return v;
  const n = Number(String(v).replace(/[$,\s+]/g, ""));
  return Number.isFinite(n) ? n : null;
};
// serial de Excel, dd/mm/aaaa o aaaa-mm-dd -> Date UTC
const aFecha = (v) => {
  if (isEmpty(v)) return null;
  const t = String(v).trim();
  let m;
  if (/^\d+(\.\d+)?$/.test(t) && +t > 20000 && +t < 80000) return new Date(Math.round((+t - 25569) * 86400000));
  if ((m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t))) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t))) return new Date(Date.UTC(+m[3], +m[2] - 1, +m[1]));
  return null;
};
const p2 = (n) => String(n).padStart(2, "0");
const dmy = (d) => (d ? p2(d.getUTCDate()) + "/" + p2(d.getUTCMonth() + 1) + "/" + d.getUTCFullYear() : "");
const aammdd = (d) => (d ? String(d.getUTCFullYear()).slice(2) + p2(d.getUTCMonth() + 1) + p2(d.getUTCDate()) : "");

// ---------- Fase 1: extracto Kyriba ----------
const out = [];
const sinLlave = [];
const kyriba = $input.all().map((i) => i.json || {});
for (const row of kyriba) {
  if (!profile.cuentas.includes(normCuenta(get(row, "Cuenta")))) continue;
  const d = aFecha(get(row, "Fecha_Transaccion")) || aFecha(get(row, "Fecha_Movimiento"));
  const monto = num(get(row, "Monto"));
  if (!d && monto === null) continue;

  const referencia = String(get(row, "Referencia") ?? "").trim();
  const descripcion = String(get(row, "Descripcion") ?? "").replace(/\s{2,}/g, " ").trim();
  const sentido = N(get(row, "Tipo Movimiento")) === "debito" ? "Debito" : "Credito";
  // texto del ordenante: lo que sigue a /PT/DE/EI/ hasta /CTC/
  const pt = /\/PT\/DE\/EI\/(.*?)(?:\/CTC\/|$)/.exec(descripcion);
  const concepto = pt ? pt[1].trim() : "";

  let llave = "";
  const liq = /ABONO LIQ DOMI\s+(.+?)\s*$/.exec(concepto);
  const devol = /\/CTC\/323\/DOMICILIACION/i.test(descripcion);
  if (liq) llave = "LIQ DOMI " + liq[1];
  else if (devol) llave = "DOMI " + concepto;
  else {
    const ref16 = (referencia.split(";")[1] || "").trim();
    const prefijo = ref16.slice(0, 8);
    const valido = /^\d{16}$/.test(ref16) && (prefijo === "00000859" || prefijo.slice(2) === aammdd(d));
    const folio = valido ? sinCeros(ref16.slice(8)) : "";
    if (folio) llave = "FOLIO " + folio;
    else sinLlave.push(referencia);
  }

  out.push({ json: {
    "Origen": "Extracto",
    "Cuenta": normCuenta(get(row, "Cuenta")),
    "Fecha_Movimiento": dmy(d),
    "Tipo Movimiento": sentido,
    "Monto": Math.abs(monto ?? 0),
    "Llave": llave,
    "Referencia": referencia,
    "Concepto": concepto,
    "Flow Id": String(get(row, "Flow Id") ?? "").trim(),
    "Descripcion": [concepto, referencia && "Ref: " + referencia].filter(Boolean).join(" | "),
  }});
}
const fase1 = out.length;

// ---------- Fase 2: domiciliación ----------
for (const r of domi.registros || []) {
  const cobrado = r.codigoRespuesta === "00";
  out.push({ json: {
    "Origen": "Domiciliación",
    "Cuenta": cuentaBanco,
    "Fecha_Movimiento": r.fecha,
    "Tipo Movimiento": cobrado ? "Credito" : "Rechazado",
    "Monto": r.importe,
    "Llave": r.pedido ? "PEDIDO " + sinCeros(r.pedido) : "",
    "Pedido": r.pedido,
    "Nombre": r.nombre,
    "Cuenta Cliente": r.cuentaCliente,
    "Plaza": r.plaza,
    "Codigo Respuesta": r.codigoRespuesta,
    "Archivo": r.archivo,
    "Descripcion": [
      "Domiciliación " + r.archivo,
      r.nombre,
      "Pedido " + r.pedido,
      "Cta " + r.cuentaCliente,
      !cobrado && "Rechazado (código " + r.codigoRespuesta + ")",
    ].filter(Boolean).join(" | "),
  }});
}

if (!out.length)
  throw new Error("No hay movimientos de " + profile.nombre + ": el Excel no trae la cuenta " + profile.cuentas.join(", ") + " y no llegó TXT de domiciliación");
console.log("Fase 1 (extracto): " + fase1 + " | Fase 2 (domiciliación): " + (out.length - fase1) + " | sin llave por patrón de referencia: " + sinLlave.length, sinLlave.slice(0, 10));
return out;
  },
  "Build Queries": async function ($, $input, DateTime, $now) {
// ============================================================
// [ADAPTER banamex_681_mx] BUILD QUERIES
// Mismo esquema NetSuite que los demás adapters (Banamex / Inbursa / General): todas las transacciones
// contabilizadas en la cuenta del banco (cuenta_netsuite), una query por día, hasta ayer.
// Llaves NetSuite: memo (folio de Pagos / Depósitos de cliente) y custbody_pedido (Venta de Contado).
// Normalize las convierte a "FOLIO n" / "PEDIDO n", igual que Mapear en el extracto.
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
    camposLlave: ["memo", "custbody_pedido"],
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
// [ADAPTER banamex_681_mx] NORMALIZE -> CONTRATO
// Salida: { extracto[], netsuite[], columnasExtracto[], mapeo, periodo } (igual que los demás)
// Llaves NetSuite, con el mismo formato que Mapear pone en el extracto:
//   llave_0 = memo numérico          -> "FOLIO n"  (Pago / Depósito de cliente, Fase 1)
//   llave_1 = custbody_pedido        -> "PEDIDO n" (Venta de Contado de domiciliación, Fase 2)
// netsuite[].total = debito - credito en la cuenta del banco
// ============================================================

const bq = $("Build Queries").first().json;

const sinCeros = (v) => String(v ?? "").replace(/^0+/, "");
const PREFIJO = { llave_0: "FOLIO ", llave_1: "PEDIDO " };
const llaveNS = (campo, v) => {
  const t = String(v ?? "").trim();
  // folio / pedido: solo números (un memo de texto libre no es llave)
  if (!/^\d+$/.test(t) || !sinCeros(t)) return "";
  return PREFIJO[campo] + sinCeros(t);
};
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
      Object.keys(PREFIJO).map((k) => llaveNS(k, r[k])).filter(Boolean),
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

const cruzan = netsuite.filter((r) => r.llaves.some((k) => llavesExt.has(k)));
const porLlave = cruzan.reduce((m, r) => { const k = r.llaves.find((x) => llavesExt.has(x)).split(" ")[0]; m[k] = (m[k] || 0) + 1; return m; }, {});
console.log("NetSuite: " + antes + " consultados, " + (antes - netsuite.length) + " descartados por estar fuera del período sin cruce");
console.log("Registros NetSuite con llave del extracto:", porLlave);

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
