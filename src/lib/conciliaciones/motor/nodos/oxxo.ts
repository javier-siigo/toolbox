/* eslint-disable */
// @ts-nocheck
// Copia literal de los nodos Code del flujo n8n "Adapter | OXXO MX" (KwmWL5FPU3JRZTxE).
// Provisional: el portal concilia con este código mientras n8n Cloud no tenga ejecuciones.
// Si cambias la lógica aquí, replica el cambio en n8n (y viceversa). Generado; no lo reformatees.
import type { NodosCodigo } from "../runtime";

export const nodos: NodosCodigo = {
  "Map OXXO": async function ($, $input, DateTime, $now) {
// ============================================================
// [ADAPTER oxxo_mx] MAPEAR REPORTE DLOCAL (pagos OXXO)
// Reporte "Transactions" de dLocal Go. Cuenta NetSuite 11300503 DLOCAL GO MX.
// Campos marcados por la contadora (en amarillo):
//   Invoice Id (LLAVE de cruce), Description, Client Id, Payment Method, Client Last Name.
// En NetSuite el Invoice Id es custbody_referencia de la Venta de Contado (o va en el memo del
// Depósito de cliente). El número antes del guion en Description es el pedido
// (custbody_pedido / externalid): respaldo si el Invoice Id no aparece.
// Monto = Local Amount (bruto, igual al total de la Venta de Contado).
// Date (MM/DD/AAAA, fecha de liquidación) = fecha de la venta en NetSuite.
// Comisiones: una fila por día con la suma de Balance Fee, contra el Diario
//   "COMISIONES BANCARIAS DLOCAL dd/mm/aaaa".
// ============================================================
const N = (s) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const isEmpty = (v) => v === null || v === undefined || String(v).trim() === "";
const profile = $("Start").first().json.profile || {};
const cuenta = (profile.cuentas || [])[0] || "OXXO";

const items = $input.all().map((i) => i.json || {});
if (!items.length) throw new Error("El reporte de OXXO llegó vacío");
const get = (row, ...cols) => {
  for (const c of cols) {
    const k = Object.keys(row).find((x) => N(x) === N(c));
    if (k !== undefined && !isEmpty(row[k])) return row[k];
  }
  return "";
};
if (!Object.keys(items[0]).some((k) => N(k) === "invoiceid"))
  throw new Error("No se encontró la columna Invoice Id. Columnas: " + Object.keys(items[0]).join(" | "));

const num = (v) => {
  if (isEmpty(v)) return null;
  if (typeof v === "number") return v;
  const n = Number(String(v).replace(/[A-Za-z$,\s]/g, ""));
  return Number.isFinite(n) ? n : null;
};
const p2 = (n) => String(n).padStart(2, "0");
// "10/31/2026 04:31:12" (MM/DD/AAAA), aaaa-mm-dd o serial de Excel -> dd/mm/aaaa
const fecha = (v) => {
  if (isEmpty(v)) return "";
  const t = String(v).trim();
  let m;
  if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(t))) return p2(m[2]) + "/" + p2(m[1]) + "/" + m[3];
  if ((m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t))) return m[3] + "/" + m[2] + "/" + m[1];
  if (/^\d+(\.\d+)?$/.test(t) && +t > 20000 && +t < 80000) {
    const d = new Date(Math.round((+t - 25569) * 86400000));
    return p2(d.getUTCDate()) + "/" + p2(d.getUTCMonth() + 1) + "/" + d.getUTCFullYear();
  }
  return "";
};
const r2 = (n) => Math.round(n * 100) / 100;

const out = [];
const comisiones = new Map(); // dd/mm/aaaa -> { total, n }
for (const row of items) {
  const invoice = String(get(row, "Invoice Id") ?? "").trim();
  const f = fecha(get(row, "Date"));
  const monto = num(get(row, "Local Amount", "Balance Total Amount (MXN)"));
  if (!invoice && monto === null) continue; // filas vacías
  const status = String(get(row, "Status") ?? "").trim().toUpperCase();
  const descripcion = String(get(row, "Description") ?? "").replace(/\s{2,}/g, " ").trim();
  const pedido = (/^\s*(\d{5,})\s*-/.exec(descripcion) || [])[1] || "";
  const clientId = String(get(row, "Client Id") ?? "").trim().toUpperCase();
  const metodo = String(get(row, "Payment Method") ?? "").trim();
  const apellido = String(get(row, "Client Last Name") ?? "").trim();
  const fee = num(get(row, "Balance Fee (MXN)", "Balance Fee"));
  const completo = status === "COMPLETED" || status === "";

  if (completo && fee && f) {
    const c = comisiones.get(f) || { total: 0, n: 0 };
    c.total += fee; c.n += 1;
    comisiones.set(f, c);
  }

  out.push({ json: {
    "Origen": "Transacción",
    "Cuenta": cuenta,
    "Fecha_Movimiento": f,
    "Invoice Id": invoice,
    "Description": descripcion,
    "Client Id": clientId,
    "Payment Method": metodo,
    "Client Last Name": apellido,
    "Pedido": pedido,
    "Status": status,
    "Balance Amount (MXN)": num(get(row, "Balance Amount (MXN)")),
    "Balance Fee (MXN)": fee,
    "Llave": invoice,
    "Monto": Math.abs(monto ?? 0),
    // otro estado (p. ej. REFUNDED) no movió dinero: queda como "No aplica"
    "Tipo Movimiento": completo ? "Credito" : (status || "Sin estado"),
    "Descripcion": [
      "Invoice Id: " + invoice,
      descripcion,
      clientId && "Client Id: " + clientId,
      metodo && "Payment Method: " + metodo,
      apellido && "Client Last Name: " + apellido,
      !completo && "Status: " + status,
    ].filter(Boolean).join(" | "),
  }});
}
if (!out.length) throw new Error("El reporte de OXXO no tiene transacciones");

for (const [f, c] of comisiones) {
  out.push({ json: {
    "Origen": "Comisiones",
    "Cuenta": cuenta,
    "Fecha_Movimiento": f,
    "Invoice Id": "",
    "Llave": "COMISIONES DLOCAL " + f,
    "Monto": r2(c.total),
    "Tipo Movimiento": "Debito",
    "Descripcion": "Comisiones dLocal del " + f + " (suma de Balance Fee de " + c.n + " transacciones)",
  }});
}
console.log("Transacciones: " + (out.length - comisiones.size) + " | días con comisión: " + comisiones.size);
return out;
  },
  "Build Queries": async function ($, $input, DateTime, $now) {
// ============================================================
// [ADAPTER oxxo_mx] BUILD QUERIES
// Mismo esquema NetSuite que los demás adapters: todo lo contabilizado en la cuenta del banco
// (cuenta_netsuite = 11300503 DLOCAL GO MX), una query por día, hasta ayer.
// Campos de llave: custbody_referencia (Invoice Id en la Venta de Contado), memo (Invoice Id en
// el Depósito de cliente; texto del Diario de comisiones) y custbody_pedido (pedido).
// ============================================================
const DEFAULTS = {
  mapeo: { llave: "Llave", monto: "Monto", cuenta: "Cuenta", tipoMov: "Tipo Movimiento", fecha: "Fecha_Movimiento" },
  tiposMov: ["credito", "debito"],
  netsuite: {
    camposLlave: ["custbody_referencia", "memo", "custbody_pedido"],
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
    pedido: String(get(raw, "Pedido") ?? "").trim(),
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
// [ADAPTER oxxo_mx] NORMALIZE -> CONTRATO
// Salida: { extracto[], netsuite[], columnasExtracto[], mapeo, periodo } (igual que los demás)
// Llaves NetSuite:
//   llave_0 custbody_referencia  -> Invoice Id (Venta de Contado)
//   llave_1 memo                 -> números de 12+ dígitos (Invoice Id en Depósito de cliente,
//                                   "Pc Oct 31 8974756510841900") y "COMISIONES BANCARIAS DLOCAL
//                                   dd/mm/aaaa" -> "COMISIONES DLOCAL dd/mm/aaaa"
//   llave_2 custbody_pedido      -> pedido (respaldo)
// Cruce: 1) Invoice Id exacto. 2) Si el Invoice Id no está en NetSuite, el pedido de la
// Description contra custbody_pedido (mismo sentido). El registro recibe el Invoice Id como
// llave, así la columna Flow Id del Excel siempre muestra el Invoice Id.
// La columna "Cruce" dice por cuál cruzó.
// ============================================================
const bq = $("Build Queries").first().json;
const COL_CRUCE = "Cruce";
const toNum = (v) => {
  if (v === null || v === undefined || String(v).trim() === "") return null;
  const n = Number(String(v).replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
};
const r2 = (n) => Math.round(n * 100) / 100;
const sinCeros = (v) => String(v ?? "").replace(/^0+/, "");
const nombreCuenta = (num, df) => {
  const n = String(df ?? "").split(" : ").pop().trim();
  return !n ? num : n.startsWith(num) ? n : num + " " + n;
};

const totalQueries = $("Build Queries").all().length;
const resultados = $input.all();
if (resultados.length < totalQueries)
  throw new Error("Llegaron " + resultados.length + " resultados de " + totalQueries + " queries: falta información de NetSuite");

const llavesDe = (r) => {
  const out = [];
  const ref = String(r.llave_0 ?? "").trim();
  if (/^\d{6,}$/.test(ref)) out.push(ref);
  const memo = String(r.llave_1 ?? r.memo ?? "");
  for (const m of memo.match(/\d{12,}/g) || []) out.push(m);
  const com = /COMISIONES\s+BANCARIAS\s+DLOCAL\s+(\d{2}\/\d{2}\/\d{4})/i.exec(memo);
  if (com) out.push("COMISIONES DLOCAL " + com[1]);
  return [...new Set(out)];
};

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
    netsuite.push({
      uid, id, llaves: llavesDe(r),
      pedido: sinCeros(String(r.llave_2 ?? "").trim()),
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
const porLlave = new Map();
for (const r of netsuite) for (const k of r.llaves) {
  if (!porLlave.has(k)) porLlave.set(k, []);
  porLlave.get(k).push(r);
}
const signoOk = (e, r) => (e.sentido === "debito" ? r.total < 0 : r.total > 0);
const tomados = new Set();
const resumen = { "Invoice Id": 0, "Pedido": 0, "Comisiones": 0, "Sin cruce": 0 };

for (const e of extracto) {
  let cruce = "";
  if (e.llave && porLlave.has(e.llave)) {
    porLlave.get(e.llave).forEach((r) => tomados.add(r.uid));
    cruce = e.llave.startsWith("COMISIONES") ? "Comisiones del día" : "Invoice Id";
  } else if (e.llave && e.aplica && e.pedido) {
    const r = netsuite.find((x) => !tomados.has(x.uid) && x.pedido === sinCeros(e.pedido) && signoOk(e, x));
    if (r) {
      tomados.add(r.uid);
      r.llaves.unshift(e.llave);
      cruce = "Pedido " + e.pedido + " (Invoice Id no está en NetSuite)";
    }
  }
  resumen[cruce.split(" ")[0] === "Comisiones" ? "Comisiones" : cruce.startsWith("Pedido") ? "Pedido" : cruce ? "Invoice Id" : "Sin cruce"]++;
  if (e.raw) e.raw[COL_CRUCE] = cruce;
}
const columnas = [...(bq.columnas || [])];
if (!columnas.includes(COL_CRUCE)) columnas.push(COL_CRUCE);

// Fuera del período del extracto solo se conserva lo que cruza con una llave del extracto
const llavesExt = new Set(extracto.map((e) => e.llave).filter(Boolean));
const { desde, hasta } = bq.periodo || {};
const enRango = (f) => !desde || !hasta || (f >= desde && f <= hasta);
const antes = netsuite.length;
for (let i = netsuite.length - 1; i >= 0; i--) {
  const r = netsuite[i];
  delete r.pedido;
  if (!enRango(r.fecha) && !r.llaves.some((k) => llavesExt.has(k))) netsuite.splice(i, 1);
}
console.log("Cruces:", resumen, "| NetSuite: " + antes + " consultados, " + (antes - netsuite.length) + " fuera del período sin cruce");

return [{ json: { extracto, netsuite, columnasExtracto: columnas, mapeo: bq.cfg.mapeo, periodo: bq.periodo } }];
  },
};
