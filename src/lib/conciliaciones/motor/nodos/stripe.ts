/* eslint-disable */
// @ts-nocheck
// Copia literal de los nodos Code del flujo n8n "Adapter | Stripe MX" (tyzcmWcIwTdss8NA).
// Provisional: el portal concilia con este código mientras n8n Cloud no tenga ejecuciones.
// Si cambias la lógica aquí, replica el cambio en n8n (y viceversa). Generado; no lo reformatees.
import type { NodosCodigo } from "../runtime";

export const nodos: NodosCodigo = {
  "Read Stripe CSV": async function ($, $input, DateTime, $now) {
// ============================================================
// [ADAPTER stripe_mx] LEER CSV DE STRIPE
// Export "Payments" de Stripe (.csv separado por ";" o ","). Encabezado en la 1a fila:
//   id;Created date (UTC);Amount;Amount Refunded;Currency;...;Description;Fee;...;Status;
//   ...;Taxes On Fee;...;Customer Email;Invoice ID;Transfer
// Cuenta NetSuite 11300505 PAGOS ONLINE : PAGOS ONLINE VARIOS : STRIPE MX.
// En NetSuite la Venta de Contado guarda el correo del cliente en custbody_referencia
// (= Customer Email). El cruce lo resuelve Normalize (correo + monto + fecha cercana).
// Cada cobro: monto = Amount (bruto). Comisiones: una fila por día con Fee + Taxes On Fee
// contra el Diario "COMISIONES BANCARIAS STRIPE dd/mm/aaaa".
// ============================================================
const N = (s) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const isEmpty = (v) => v === null || v === undefined || String(v).trim() === "";
const profile = $("Start").first().json.profile || {};
const cuenta = (profile.cuentas || [])[0] || "STRIPE";

const item = $input.first();
const binKey = Object.keys(item.binary || {}).find((k) => k === "extracto") || Object.keys(item.binary || {})[0];
if (!binKey) throw new Error("No llegó el archivo de Stripe");
const buf = await this.helpers.getBinaryDataBuffer(0, binKey);
if (buf[0] === 0x50 && buf[1] === 0x4b)
  throw new Error("El archivo de Stripe es un Excel: exporta los pagos desde Stripe como CSV (Payments > Export) y súbelo tal cual.");
let text = buf.toString("utf8").replace(/^\uFEFF/, "");

// CSV con comillas, separador ";" o "," (el que más aparezca en el encabezado)
const primera = text.split(/\r?\n/, 1)[0] || "";
const sep = (primera.match(/;/g) || []).length >= (primera.match(/,/g) || []).length ? ";" : ",";
const filas = [];
let fila = [], campo = "", comillas = false;
for (let i = 0; i < text.length; i++) {
  const ch = text[i];
  if (comillas) {
    if (ch === '"' && text[i + 1] === '"') { campo += '"'; i++; }
    else if (ch === '"') comillas = false;
    else campo += ch;
  } else if (ch === '"') comillas = true;
  else if (ch === sep) { fila.push(campo); campo = ""; }
  else if (ch === "\n" || ch === "\r") {
    if (ch === "\r" && text[i + 1] === "\n") i++;
    fila.push(campo); campo = "";
    if (fila.some((v) => v.trim() !== "")) filas.push(fila);
    fila = [];
  } else campo += ch;
}
fila.push(campo);
if (fila.some((v) => v.trim() !== "")) filas.push(fila);
if (filas.length < 2) throw new Error("El CSV de Stripe no tiene pagos");

const header = filas[0].map((h) => h.trim());
const col = (...names) => header.findIndex((h) => names.map(N).includes(N(h)));
const C = {
  id: col("id"),
  fecha: col("Created date (UTC)", "Created (UTC)", "Created date"),
  monto: col("Amount"),
  reembolso: col("Amount Refunded"),
  moneda: col("Currency"),
  descripcion: col("Description"),
  fee: col("Fee"),
  iva: col("Taxes On Fee"),
  status: col("Status"),
  email: col("Customer Email"),
  cliente: col("Customer Description"),
  invoice: col("Invoice ID"),
  descriptor: col("Statement Descriptor"),
};
for (const k of ["id", "fecha", "monto", "status", "email"])
  if (C[k] === -1) throw new Error("Falta la columna " + k + " en el CSV de Stripe. Encabezado: " + header.join(" | "));

const txt = (r, i) => (i > -1 ? String(r[i] ?? "").trim() : "");
const num = (v) => {
  if (isEmpty(v)) return null;
  let t = String(v).replace(/[$\s]/g, "");
  if (/,\d{1,2}$/.test(t) && !/\./.test(t)) t = t.replace(",", "."); // 1234,56
  const n = Number(t.replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
};
const p2 = (n) => String(n).padStart(2, "0");
// "28/10/2026 0:16" o "2026-10-28 00:16:00" (UTC) -> fecha en México (UTC-6) dd/mm/aaaa
const fechaMx = (v) => {
  const t = String(v ?? "").trim();
  let m, d = null;
  if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/.exec(t)))
    d = new Date(Date.UTC(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0)));
  else if ((m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2}))?/.exec(t)))
    d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0)));
  if (!d || isNaN(d)) return "";
  d = new Date(d.getTime() - 6 * 3600 * 1000);
  return p2(d.getUTCDate()) + "/" + p2(d.getUTCMonth() + 1) + "/" + d.getUTCFullYear();
};
const r2 = (n) => Math.round(n * 100) / 100;

const out = [];
const comisiones = new Map();
for (const r of filas.slice(1)) {
  const id = txt(r, C.id);
  const monto = num(txt(r, C.monto));
  if (!id && monto === null) continue;
  const f = fechaMx(txt(r, C.fecha));
  const status = txt(r, C.status);
  const pagado = N(status) === "paid" || N(status) === "succeeded";
  const reembolso = num(txt(r, C.reembolso)) || 0;
  const fee = (num(txt(r, C.fee)) || 0) + (num(txt(r, C.iva)) || 0);
  const email = txt(r, C.email).toLowerCase();
  const descripcion = txt(r, C.descripcion);
  const invoice = txt(r, C.invoice);

  if (pagado && fee && f) {
    const c = comisiones.get(f) || { total: 0, n: 0 };
    c.total += fee; c.n += 1;
    comisiones.set(f, c);
  }
  out.push({ json: {
    "Origen": "Pago",
    "Cuenta": cuenta,
    "Fecha_Movimiento": f,
    "Stripe Id": id,
    "Description": descripcion,
    "Customer Email": email,
    "Customer Description": txt(r, C.cliente),
    "Invoice ID": invoice,
    "Status": status,
    "Fee + IVA": r2(fee),
    "Amount Refunded": reembolso || "",
    "Llave": id,
    "Monto": Math.abs(monto ?? 0),
    "Tipo Movimiento": pagado ? "Credito" : (status || "Sin estado"),
    "Descripcion": [
      "Stripe: " + id,
      descripcion,
      email && "Email: " + email,
      invoice && "Invoice: " + invoice,
      txt(r, C.descriptor) && "Descriptor: " + txt(r, C.descriptor),
      reembolso && "Reembolsado: " + reembolso,
      !pagado && "Status: " + status,
    ].filter(Boolean).join(" | "),
  }});
}
if (!out.length) throw new Error("El CSV de Stripe no tiene pagos");

for (const [f, c] of comisiones) {
  out.push({ json: {
    "Origen": "Comisiones",
    "Cuenta": cuenta,
    "Fecha_Movimiento": f,
    "Llave": "COMISIONES STRIPE " + f,
    "Monto": r2(c.total),
    "Tipo Movimiento": "Debito",
    "Descripcion": "Comisiones Stripe del " + f + " (Fee + Taxes On Fee de " + c.n + " pagos)",
  }});
}
console.log("Pagos: " + (out.length - comisiones.size) + " | días con comisión: " + comisiones.size + " | separador: " + sep);
return out;
  },
  "Build Queries": async function ($, $input, DateTime, $now) {
// ============================================================
// [ADAPTER stripe_mx] BUILD QUERIES
// Mismo esquema NetSuite que los demás adapters: todo lo contabilizado en la cuenta del banco
// (cuenta_netsuite = 11300505 STRIPE MX), una query por día, hasta ayer.
// Campo de llave: custbody_referencia (correo del cliente en la Venta de Contado); el memo
// identifica el Diario de comisiones.
// ============================================================
const DEFAULTS = {
  mapeo: { llave: "Llave", monto: "Monto", cuenta: "Cuenta", tipoMov: "Tipo Movimiento", fecha: "Fecha_Movimiento" },
  tiposMov: ["credito", "debito"],
  netsuite: {
    camposLlave: ["custbody_referencia"],
    tipos: null,
    excluirTipos: ["FxReval"],
    cuentasNS: null,
    zona: "America/Mexico_City",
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
// [ADAPTER stripe_mx] NORMALIZE -> CONTRATO
// Salida: { extracto[], netsuite[], columnasExtracto[], mapeo, periodo } (igual que los demás)
// NetSuite no guarda el id de Stripe: la Venta de Contado trae el correo del cliente en
// custbody_referencia (llave_0). Cruce, 1 a 1 y mismo sentido, en orden:
//   R1 Correo + monto (diferencia <= TOL, NetSuite suma 1-4 centavos de redondeo)
//      + fecha a <= DIAS días (NetSuite suele registrar la venta al día siguiente).
//   R2 Correo con monto distinto (el más cercano en monto, misma ventana de días).
//   R3 Sin correo: mismo monto (<= TOL) y fecha cercana, único en los dos lados.
//   Comisiones: "COMISIONES STRIPE dd/mm/aaaa" contra el memo del Diario
//      "COMISIONES BANCARIAS STRIPE dd/mm/aaaa".
// El registro cruzado recibe el id de Stripe como llave (columna Flow Id del Excel).
// La columna "Cruce" dice qué regla cruzó. La tolerancia del Excel la fija
// bank_registry.overrides.tolerancia (0.05).
// ============================================================
const bq = $("Build Queries").first().json;
const COL_CRUCE = "Cruce";
const TOL = 0.05;
const DIAS = 5;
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
    const memo = String(r.memo ?? "");
    const com = /COMISIONES\s+BANCARIAS\s+STRIPE\s+(\d{2}\/\d{2}\/\d{4})/i.exec(memo);
    netsuite.push({
      uid, id,
      llaves: com ? ["COMISIONES STRIPE " + com[1]] : [],
      email: String(r.llave_0 ?? "").trim().toLowerCase(),
      fecha: r.fecha_iso ?? "",
      tipoCodigo: r.type ?? "",
      tipo: r.tipo ?? "",
      anulado: String(r.voided ?? "").toUpperCase() === "T",
      debito, credito,
      total: r2(debito - credito),
      documento: r.tranid ?? "",
      nit: r.nit ?? "",
      cliente: r.entidad ?? "",
      memo,
      displayName: r.trandisplayname ?? "",
      cuenta: nombreCuenta(cuenta, r.cuenta_nombre),
      cuentaJerarquia: r.cuenta_jerarquia ?? "",
    });
  }
}

const extracto = bq.extracto || [];
const { desde, hasta } = bq.periodo || {};
const enRango = (f) => !desde || !hasta || (f >= desde && f <= hasta);
const dias = (a, b) => (a && b ? (new Date(b) - new Date(a)) / 864e5 : 999); // b - a
const signoOk = (e, r) => (e.sentido === "debito" ? r.total < 0 : r.total > 0);
const dif = (e, r) => Math.abs(Math.abs(r.total) - (e.monto ?? 0));
const usados = new Set();
const cruce = new Map();
const asignar = (e, r, regla) => { usados.add(r.uid); r.llaves = [e.llave]; cruce.set(e, regla); };
const libres = (e) => netsuite.filter((r) => !usados.has(r.uid) && signoOk(e, r) && !r.llaves.length);
const emailDe = (e) => String(e.raw?.["Customer Email"] ?? "").toLowerCase();
// distancia de fecha: la venta suele ir 0-2 días después del pago; antes cuenta doble
const distFecha = (e, r) => { const d = dias(e.fecha, r.fecha); return d >= 0 ? d : -2 * d; };

// Comisiones (llave igual en los dos lados)
for (const e of extracto) {
  if (!e.llave.startsWith("COMISIONES")) continue;
  const rs = netsuite.filter((r) => r.llaves.includes(e.llave));
  if (rs.length) { rs.forEach((r) => usados.add(r.uid)); cruce.set(e, "Comisiones del día"); }
}

const pagos = extracto.filter((e) => e.aplica && !e.llave.startsWith("COMISIONES"))
  .sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));

// R1 correo + monto + fecha
for (const e of pagos) {
  const email = emailDe(e);
  if (!email) continue;
  const c = libres(e).filter((r) => r.email === email && dif(e, r) <= TOL && Math.abs(dias(e.fecha, r.fecha)) <= DIAS)
    .sort((a, b) => distFecha(e, a) - distFecha(e, b) || dif(e, a) - dif(e, b))[0];
  if (c) asignar(e, c, dif(e, c) > 0.005 ? "Correo y monto (redondeo " + r2(Math.abs(c.total) - e.monto).toFixed(2) + ")" : "Correo y monto");
}
// R2 correo con monto distinto
for (const e of pagos) {
  if (cruce.has(e)) continue;
  const email = emailDe(e);
  if (!email) continue;
  const c = libres(e).filter((r) => r.email === email && Math.abs(dias(e.fecha, r.fecha)) <= DIAS)
    .sort((a, b) => dif(e, a) - dif(e, b) || distFecha(e, a) - distFecha(e, b))[0];
  if (c) asignar(e, c, "Correo · monto distinto");
}
// R3 monto + fecha, único en los dos lados
const candR3 = (e) => libres(e).filter((r) => enRango(r.fecha) && dif(e, r) <= TOL && Math.abs(dias(e.fecha, r.fecha)) <= 3);
const pendientes = pagos.filter((e) => !cruce.has(e));
for (const e of pendientes) {
  const rs = candR3(e);
  if (rs.length !== 1) continue;
  if (pendientes.some((x) => x !== e && !cruce.has(x) && candR3(x).includes(rs[0]))) continue;
  asignar(e, rs[0], "Monto y fecha (correo distinto: " + (rs[0].email || "vacío") + ")");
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

// Ventas sin cruce: la llave visible es el correo (Solo en NetSuite)
for (const r of netsuite) if (!r.llaves.length && r.email) r.llaves = [r.email];

const antes = netsuite.length;
for (let i = netsuite.length - 1; i >= 0; i--) {
  const r = netsuite[i];
  const cruzo = usados.has(r.uid);
  delete r.email;
  if (!enRango(r.fecha) && !cruzo) netsuite.splice(i, 1);
}
console.log("Cruces:", resumen, "| NetSuite: " + antes + " consultados, " + (antes - netsuite.length) + " fuera del período sin cruce");

return [{ json: { extracto, netsuite, columnasExtracto: columnas, mapeo: bq.cfg.mapeo, periodo: bq.periodo } }];
  },
};
