/* eslint-disable */
// @ts-nocheck
// Copia literal de los nodos Code del flujo n8n "Reconciliation (Webhook)" (LPmRfKvE4fmPjeSM).
// Provisional: el portal concilia con este código mientras n8n Cloud no tenga ejecuciones.
// Si cambias la lógica aquí, replica el cambio en n8n (y viceversa). Generado; no lo reformatees.
import type { NodosCodigo } from "../runtime";

export const nodos: NodosCodigo = {
  "Classify Files": async function ($, $input, DateTime, $now) {
// ============================================================
// [ORQUESTADOR] CLASSIFY FILES
// Valida el banco contra el registro e identifica cada archivo por regla
// (nombre de campo, nombre de archivo o extensión), no por orden.
// Columna nueva en bank_registry: cuenta_netsuite (ej. "11200504"; varias separadas por coma)
// Reglas de bank_registry.archivos (opcional, JSON):
//   { rol: { campos?: [..], camposRegex?: "^campo", nombreRegex?: "...", opcional?: true, multiple?: true } }
//   multiple: toma TODOS los archivos que coinciden y los pasa como rol_0, rol_1, ...
//   (ej. Banamex 681: TXT de domiciliación en domiciliacion_0..n).
// ============================================================

const DEFAULT_ARCHIVOS = {
  extracto: {
    campos: ["file", "extracto"],
    nombreRegex: "extracto|maestra|latam",
  },
  anterior: {
    campos: ["previous", "anterior"],
    nombreRegex: "conciliacion",
    opcional: true,
  },
};

const wh = $("Webhook").first();
const body = wh.json.body || {};
const reg = $("Get Bank Profile")
  .all()
  .map((i) => i.json)
  .filter((r) => r && r.slug);

if (!reg.length)
  throw new Error(`Banco no registrado o inactivo: "${body.banco}"`);
const p = reg[0];
if (p.activo === false || String(p.activo).toLowerCase() === "false")
  throw new Error(`Banco inactivo: ${p.nombre}`);

const parse = (v, def) => {
  if (!v) return def;
  if (typeof v === "object") return v;
  try {
    return JSON.parse(v);
  } catch {
    throw new Error(`JSON inválido en registro (${p.slug})`);
  }
};

const profile = {
  slug: p.slug,
  nombre: p.nombre || body.bancoNombre || p.slug,
  adapterWorkflowId: p.adapter_workflow_id,
  cuentas: String(p.cuentas || "")
    .split(",")
    .map((c) => c.toUpperCase().replace(/[^A-Z0-9]/g, ""))
    .filter(Boolean),
  // cuenta(s) contable(s) del banco en NetSuite
  cuentasNS: String(p.cuenta_netsuite || "")
    .split(",")
    .map((c) => c.trim())
    .filter(Boolean),
  archivos: parse(p.archivos, DEFAULT_ARCHIVOS),
  overrides: parse(p.overrides, {}),
};
if (!profile.adapterWorkflowId)
  throw new Error(`Sin adapter_workflow_id para ${profile.nombre}`);
if (!profile.cuentas.length)
  throw new Error(`Sin cuentas configuradas para ${profile.nombre}`);

// ---------- Periodo del portal: NetSuite solo se consulta en el mes que se concilia ----------
// (fecha contable = trandate). Hasta: fin del mes, o el default del adapter (ayer / fecha del extracto)
// mientras el mes siga en curso.
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
if (FECHA.test(body.periodoDesde || "") && FECHA.test(body.periodoHasta || "")) {
  const ayer = DateTime.now().setZone("America/Bogota").minus({ days: 1 }).toISODate();
  profile.overrides = {
    ...profile.overrides,
    netsuite: {
      ...(profile.overrides.netsuite || {}),
      desde: body.periodoDesde,
      hasta: body.periodoHasta < ayer ? body.periodoHasta : null,
    },
  };
}

// ---------- Clasificar binarios ----------
const bin = wh.binary || {};
const usados = new Set();
const out = {};

for (const [rol, rule] of Object.entries(profile.archivos)) {
  const rx = rule.nombreRegex ? new RegExp(rule.nombreRegex, "i") : null;
  const rxCampo = rule.camposRegex ? new RegExp(rule.camposRegex, "i") : null;
  const porCampo = ([campo]) =>
    !usados.has(campo) && ((rule.campos || []).includes(campo) || (rxCampo && rxCampo.test(campo)));
  const porNombre = ([campo, b]) => !usados.has(campo) && rx && rx.test(b.fileName || "");

  if (rule.multiple) {
    const hits = Object.entries(bin).filter((e) => porCampo(e) || porNombre(e));
    if (!hits.length && !rule.opcional)
      throw new Error(`Falta el archivo "${rol}" para ${profile.nombre}`);
    hits.forEach(([campo, b], i) => {
      usados.add(campo);
      out[`${rol}_${i}`] = b;
    });
    continue;
  }

  let hit = Object.entries(bin).find(porCampo) || Object.entries(bin).find(porNombre);
  if (!hit && !rule.opcional)
    throw new Error(`Falta el archivo "${rol}" para ${profile.nombre}`);
  if (hit) {
    usados.add(hit[0]);
    out[rol] = hit[1];
  }
}

return [{ json: { profile, archivos: Object.keys(out) }, binary: out }];
  },
  "Apply period": async function ($, $input, DateTime, $now) {
// ============================================================
// [ORQUESTADOR] APLICAR PERIODO DEL PORTAL
// El portal envía el mes que se concilia en el banco (lo definen los contadores):
//   periodoDesde / periodoHasta (yyyy-MM-dd, mes completo), periodoCierre (opcional).
// Solo cuentan los registros con fecha dentro de ese rango:
//   - Extracto fuera del periodo -> Merge Results lo marca "Fuera del período"
//     (se le quita la llave para que no cruce) y Build Excel no lo escribe.
//   - NetSuite con fecha contable fuera del mes -> se descarta SIEMPRE, aunque cruce por llave:
//     una referencia de otro mes puede repetirse en este y cruzar mal.
// Sin periodo en el request (llamadas antiguas) no cambia nada.
// ============================================================

const body = $("Webhook").first().json.body || {};
const data = $input.first().json || {};
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const pDesde = String(body.periodoDesde || "");
const pHasta = String(body.periodoHasta || "");

if (!FECHA.test(pDesde) || !FECHA.test(pHasta)) {
  return [{ json: data }];
}

const dentro = (f) => !!f && f >= pDesde && f <= pHasta;
const extracto = (data.extracto || []).map((e) => {
  // sin fecha legible: se conserva (como hacían los adapters)
  const enPeriodo = !e.fecha || dentro(e.fecha);
  return enPeriodo
    ? { ...e, enPeriodo: true }
    : { ...e, enPeriodo: false, llave: "" };
});

const netsuiteIn = data.netsuite || [];
const netsuite = netsuiteIn.filter((r) => dentro(r.fecha));

const fuera = extracto.filter((e) => !e.enPeriodo).length;
const adapter = data.periodo || {};
const periodo = {
  desde: pDesde,
  hasta: adapter.hasta && adapter.hasta >= pDesde && adapter.hasta < pHasta ? adapter.hasta : pHasta,
  mes: body.periodo || pDesde.slice(0, 7),
  cierre: body.periodoCierre || null,
};

console.log(
  `Periodo ${periodo.mes} (${pDesde} a ${pHasta}) | extracto fuera del periodo: ${fuera} | NetSuite descartados: ${netsuiteIn.length - netsuite.length}`,
);

return [{ json: { ...data, extracto, netsuite, periodo } }];
  },
  "Merge Results": async function ($, $input, DateTime, $now) {
// ============================================================
// [ORQUESTADOR] MERGE RESULTS
// Cruce en dos direcciones: extracto <-> transacciones NetSuite de la cuenta del banco
// (todos los tipos, débitos y créditos).
// Signo: crédito extracto = +monto (NS débito), débito extracto = -monto (NS crédito).
// Estados:
//   Conciliado | Diferencia de monto | Solo en extracto | Solo en NetSuite
//   Anulado en NetSuite | Sin Flow Id | Flow Id repetido en extracto
//   Fuera del período | No aplica | Sin monto en extracto | Sin monto en NetSuite
// Ningún registro se omite: hay un control al final que lo valida.
// Si un Flow Id tiene N registros NS -> N filas seguidas (monto banco solo en la 1ª).
// ============================================================

const ELIMINAR_COLUMNAS_VACIAS = true;

const cls = $("Classify Files").first();
const profile = cls.json.profile;
// Tolerancia por banco: bank_registry.overrides.tolerancia (p. ej. Stripe 0.05: NetSuite redondea centavos).
const TOLERANCIA = Number(profile.overrides?.tolerancia) > 0 ? Number(profile.overrides.tolerancia) : 0.01;
const {
  extracto = [],
  netsuite = [],
  columnasExtracto = [],
  mapeo = {},
  periodo = {},
} = $input.first().json || {};

const N = (s) =>
  String(s ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]/g, "");
const isEmpty = (v) => v === null || v === undefined || String(v).trim() === "";
const r2 = (n) => Math.round(n * 100) / 100;
const colDe = (nombre) => columnasExtracto.find((c) => N(c) === N(nombre));
const uidDe = (r) => r.uid ?? r.id;

// monto del extracto con signo según el tipo de movimiento
const colTipoMov = colDe("Tipo Movimiento");
const esDebito = (e) =>
  e.sentido === "debito" || (colTipoMov && N(e.raw?.[colTipoMov]) === "debito");
const firmado = (e) =>
  e.monto === null
    ? null
    : esDebito(e)
      ? -Math.abs(e.monto)
      : Math.abs(e.monto);

const colMonto = colDe(mapeo.monto);
const colLlave = colDe(mapeo.llave) || mapeo.llave || "Flow Id";

// ---------- Índice NetSuite (por cada llave del registro) ----------
const nsByKey = new Map();
for (const r of netsuite)
  for (const k of r.llaves || []) {
    if (!nsByKey.has(k)) nsByKey.set(k, []);
    nsByKey.get(k).push(r);
  }

const facturaDe = (memo) => {
  const x = /F-?(\d{2})-?(\d{6,})/i.exec(
    String(memo ?? "").replace(/\s+/g, ""),
  );
  return x ? x[1] + x[2] : null;
};
const nsByFactura = new Map();
for (const r of netsuite) {
  const f = facturaDe(r.memo);
  if (!f) continue;
  if (!nsByFactura.has(f)) nsByFactura.set(f, []);
  nsByFactura.get(f).push(r);
}

const usados = new Set(); // uids NS ya cruzados
const llavesVistas = new Set();
const rows = [];
const resumen = {
  banco: profile.nombre,
  periodo,
  estados: {},
  montoExtracto: 0,
  montoNetSuite: 0,
};
const contar = (estado) =>
  (resumen.estados[estado] = (resumen.estados[estado] || 0) + 1);

// "Pago #4016068" -> { tipo: "Pago", numero: 4016068 }
const splitDisplay = (v) => {
  const t = String(v ?? "").trim();
  const m = /^(.*?)\s*#\s*(.+)$/.exec(t);
  if (!m) return { tipo: t, numero: "" };
  const num = m[2].trim();
  return { tipo: m[1].trim(), numero: /^\d+$/.test(num) ? Number(num) : num };
};

const nsFields = (ns) => ({
  "NS Fecha": ns?.fecha ?? "",
  "NS Cuenta": ns?.cuenta ?? "",
  "NS ID interno": ns?.id ?? "",
  "NS Documento": ns?.documento ?? "",
  "NS Comprobante": ns?.llaves?.[0] ?? "",
  "NS NIT": ns?.nit ?? "",
  "NS Cliente": ns?.cliente ?? "",
  "NS Memo": ns?.memo ?? "",
  "NS Tipo": ns ? ns.tipo || splitDisplay(ns.displayName).tipo : "",
  "NS Número": ns ? splitDisplay(ns.displayName).numero : "",
  "NS Anulado": ns ? (ns.anulado ? "Sí" : "No") : "",
  "NS Débito": ns?.debito ?? "",
  "NS Crédito": ns?.credito ?? "",
  "NS Total": ns?.total ?? "",
});

const fila = (base, estado, conciliado, extra = {}) => ({
  ...base,
  ...nsFields(null),
  Estado: estado,
  Detalle: "",
  Diferencia: "",
  Conciliado: conciliado,
  ...extra,
});

// ---------- 1) Extracto -> NetSuite ----------
for (const e of extracto) {
  const base = { ...e.raw, __ext: true };
  const montoE = firmado(e);
  if (colMonto && montoE !== null) base[colMonto] = montoE;

  if (!e.aplica) {
    rows.push(fila(base, "No aplica", "N/A"));
    contar("No aplica");
    continue;
  }

  if (!e.llave) {
    const estado = e.enPeriodo ? "Sin Flow Id" : "Fuera del período";
    rows.push(fila(base, estado, e.enPeriodo ? "No" : "N/A"));
    contar(estado);
    if (e.enPeriodo) resumen.montoExtracto += montoE || 0;
    continue;
  }

  const m = (nsByKey.get(e.llave) || []).filter((r) => !usados.has(uidDe(r)));
  const repetido = llavesVistas.has(e.llave);
  llavesVistas.add(e.llave);

  if (!m.length) {
    const estado = repetido
      ? "Flow Id repetido en extracto"
      : e.enPeriodo
        ? "Solo en extracto"
        : "Fuera del período";
    rows.push(
      fila(base, estado, estado === "Fuera del período" ? "N/A" : "No"),
    );
    contar(estado);
    if (e.enPeriodo) resumen.montoExtracto += montoE || 0;
    continue;
  }
  resumen.montoExtracto += montoE || 0;

  // complemento: otros registros NS de la misma factura que cubren la diferencia
  if (montoE !== null) {
    const falta = r2(montoE - m.reduce((s, x) => s + (x.total || 0), 0));
    if (Math.abs(falta) >= TOLERANCIA) {
      const facts = new Set(m.map((x) => facturaDe(x.memo)).filter(Boolean));
      const cands = [...facts]
        .flatMap((f) => nsByFactura.get(f) || [])
        .filter((x) => !usados.has(uidDe(x)) && !m.includes(x));
      const uno = cands.find(
        (x) => Math.abs((x.total || 0) - falta) < TOLERANCIA,
      );
      const todos = r2(cands.reduce((s, x) => s + (x.total || 0), 0));
      if (uno) m.push(uno);
      else if (cands.length && Math.abs(todos - falta) < TOLERANCIA)
        m.push(...cands);
    }
  }

  m.forEach((r) => usados.add(uidDe(r)));
  const conTotal = m.filter((x) => x.total !== null && x.total !== undefined);
  const suma = conTotal.length
    ? r2(conTotal.reduce((s, x) => s + x.total, 0))
    : null;

  let estado, diferencia, conciliado;
  if (montoE === null) {
    estado = "Sin monto en extracto";
    diferencia = "";
    conciliado = "No";
  } else if (suma === null) {
    estado = "Sin monto en NetSuite";
    diferencia = "";
    conciliado = "No";
  } else {
    diferencia = r2(montoE - suma);
    const ok = Math.abs(diferencia) < TOLERANCIA;
    estado = ok ? "Conciliado" : "Diferencia de monto";
    conciliado = ok ? "Sí" : "No";
  }
  contar(estado);

  m.forEach((ns, i) => {
    const row = { ...base };
    if (i > 0 && colMonto) row[colMonto] = "";
    rows.push({
      ...row,
      ...nsFields(ns),
      __ns: uidDe(ns),
      __first: i === 0,
      Estado: estado,
      Detalle: m.length > 1 ? `(${i + 1}/${m.length}) ${e.llave}` : "",
      Diferencia: diferencia,
      Conciliado: conciliado,
    });
  });
}

// ---------- 2) NetSuite -> Extracto ----------
const soloNS = netsuite
  .filter((r) => !usados.has(uidDe(r)))
  .sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
for (const ns of soloNS) {
  const anulado = ns.anulado && Math.abs(ns.total || 0) < TOLERANCIA;
  const estado = anulado ? "Anulado en NetSuite" : "Solo en NetSuite";
  rows.push({
    [colLlave]: ns.llaves[0] || "",
    ...nsFields(ns),
    __ns: uidDe(ns),
    Estado: estado,
    Detalle: ns.llaves.length > 1 ? `Llaves: ${ns.llaves.join(" / ")}` : "",
    Diferencia: "",
    Conciliado: anulado ? "N/A" : "No",
  });
  contar(estado);
}
resumen.montoNetSuite = r2(netsuite.reduce((s, r) => s + (r.total || 0), 0));
resumen.montoExtracto = r2(resumen.montoExtracto);

// ---------- Control: no se omite ningún registro ----------
const filasExtracto = rows.filter((r) => r.__ext && r.__first !== false).length;
const idsNS = new Set(rows.filter((r) => r.__ns).map((r) => r.__ns));
resumen.control = {
  extractoEntrada: extracto.length,
  extractoSalida: filasExtracto,
  netsuiteEntrada: netsuite.length,
  netsuiteSalida: idsNS.size,
  filasExcel: rows.length,
};
if (filasExtracto !== extracto.length || idsNS.size !== netsuite.length)
  throw new Error(
    `Control de registros falló: ${JSON.stringify(resumen.control)}`,
  );
for (const r of rows) {
  delete r.__ext;
  delete r.__ns;
  delete r.__first;
}

// ---------- Columnas ----------
const NS_INFO = [
  "Estado",
  "Detalle",
  "NS Fecha",
  "NS Cuenta",
  "NS ID interno",
  "NS Documento",
  "NS NIT",
  "NS Cliente",
  "NS Memo",
  "NS Tipo",
  "NS Número",
  "NS Anulado",
];
const COMPARACION = [
  "NS Débito",
  "NS Crédito",
  "NS Total",
  ...(colMonto ? [colMonto] : []),
  "Diferencia",
  "Conciliado",
];
const FIJAS = [...NS_INFO, ...COMPARACION];
const restoBanco = columnasExtracto.filter((c) => c !== colMonto);

let columns = [...FIJAS, ...restoBanco];
if (!columns.includes(colLlave)) columns.push(colLlave);

if (ELIMINAR_COLUMNAS_VACIAS)
  columns = columns.filter(
    (c) => FIJAS.includes(c) || rows.some((r) => !isEmpty(r[c])),
  );

// ---------- Archivo ----------
const slug = String(profile.nombre)
  .normalize("NFD")
  .replace(/[̀-ͯ]/g, "")
  .toUpperCase()
  .replace(/[^A-Z0-9]+/g, "_")
  .replace(/^_|_$/g, "");
const fileName = `${slug}_CONCILIACION_${periodo.desde || ""}_${periodo.hasta || $now.toFormat("yyyy-MM-dd")}.xlsx`;
const previous = cls.binary?.anterior || null;

console.log("Resumen:", resumen);

const result = {
  json: {
    columns,
    rows,
    fileName,
    hasPrevious: !!previous,
    resumen,
    llave: mapeo.llave,
  },
};
if (previous)
  result.binary = {
    previous: {
      ...previous,
      fileName: fileName.replace(/\.xlsx$/i, ".zip"),
      fileExtension: "zip",
      mimeType: "application/zip",
    },
  };

return [result];
  },
  "Build Excel": async function ($, $input, DateTime, $now) {
// ============================================================
// BUILD EXCEL — Plantilla contadores (hoja CONCILIACION)
// - Con archivo anterior: NO toca nada de lo existente (posiciones, colores,
//   fórmulas, filtros, otras hojas). Solo agrega lo nuevo debajo de la
//   última fila con datos, con el formato de la última fila conciliada.
//   Si al encabezado le faltan columnas del layout a la derecha (ej. Contrato), las agrega.
// - Sin archivo anterior: crea un XLSX nuevo con la misma estructura,
//   ordenado: conciliados -> diferencias -> solo banco / solo NetSuite.
// - Filas conciliadas: toda la fila con relleno verde tenue.
// - Contrato (última col): columna Contrato del extracto del banco, sin ceros a la izquierda.
// - Cuenta (col G): cuenta contable del banco en NetSuite. Archivos anteriores sin
//   esa columna (G = ID Interno) se actualizan con su layout de siempre (A:S).
// Nuevo = NS ID interno que no está en la col ID Interno / Flow Id que no está en la col Flow Id.
// ============================================================

const SHEET_NAME = "CONCILIACION";
const SALTAR_ESTADOS = ["No aplica", "Fuera del período"];
const ESTADOS_SIN_BANCO = ["Solo en NetSuite", "Anulado en NetSuite"];
const CONCILIADO_POR = "Automatización";
const VERDE = "FFE2EFDA"; // verde tenue (ARGB)
const CATEGORIA = {
  Conciliado: "Conciliado",
  "Diferencia de monto": "Excepcion (Diferencia de monto)",
  "Solo en NetSuite": "Excepcion (Contabilidad sin banco)",
  "Anulado en NetSuite": "Excepcion (Anulado en contabilidad)",
  "Solo en extracto": "Excepcion (Banco sin contabilidad)",
  "Sin Flow Id": "Excepcion (Banco sin Flow Id)",
  "Flow Id repetido en extracto": "Excepcion (Flow Id repetido)",
  "Sin monto en extracto": "Excepcion (Banco sin monto)",
  "Sin monto en NetSuite": "Excepcion (Contabilidad sin monto)",
};
// Orden en primera corrida: 0 conciliados, 1 no coinciden, 2 resto
const ORDEN = {
  Conciliado: 0,
  "Diferencia de monto": 1,
  "Sin monto en extracto": 1,
  "Sin monto en NetSuite": 1,
};

const meta = $("Merge Results").first().json || {};
const rows = Array.isArray(meta.rows) ? meta.rows : [];

// ---------- Helpers ----------
const N = (s) =>
  String(s ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]/g, "");
const isEmpty = (v) => v === null || v === undefined || String(v).trim() === "";
const normFlow = (v) =>
  String(v ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toUpperCase();
const normId = (v) =>
  String(v ?? "")
    .trim()
    .replace(/\.0+$/, "");
const sinCeros = (v) =>
  String(v ?? "")
    .trim()
    .replace(/^0+(?=\d)/, "");
const r2 = (n) => Math.round(n * 100) / 100;
const pick = (row, ...names) => {
  for (const n of names) {
    const k = Object.keys(row).find((x) => N(x) === N(n));
    if (k !== undefined && !isEmpty(row[k])) return row[k];
  }
  return "";
};
const num = (v) => {
  if (typeof v === "number") return v;
  const n = Number(String(v ?? "").replace(/,/g, ""));
  return isEmpty(v) || !Number.isFinite(n) ? null : n;
};

function escapeXml(s) {
  return String(s)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
function decodeXml(s) {
  return String(s ?? "")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) =>
      String.fromCodePoint(parseInt(h, 16)),
    )
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}
function attr(attrs, name) {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*"([^"]*)"`).exec(attrs || "");
  return m ? m[1] : null;
}
function colToNum(letters) {
  let n = 0;
  for (const ch of String(letters).toUpperCase())
    n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}
function numToCol(n) {
  let s = "";
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}
function resolveTarget(baseDir, target) {
  if (target.startsWith("/")) return target.replace(/^\/+/, "");
  const out = [];
  for (const p of `${baseDir}/${target}`.split("/")) {
    if (p === "..") out.pop();
    else if (p && p !== ".") out.push(p);
  }
  return out.join("/");
}
function toExcelDate(v) {
  if (typeof v === "number" && v > 20000 && v < 80000) return v;
  const t = String(v ?? "").trim();
  if (/^\d+(\.\d+)?$/.test(t) && +t > 20000 && +t < 80000) return +t;
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (iso)
    return (
      Math.round(Date.UTC(+iso[1], +iso[2] - 1, +iso[3]) / 86400000) + 25569
    );
  const dmy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(t);
  if (dmy)
    return (
      Math.round(Date.UTC(+dmy[3], +dmy[2] - 1, +dmy[1]) / 86400000) + 25569
    );
  return null;
}
function textBinary(path, text) {
  return {
    data: Buffer.from(String(text), "utf8").toString("base64"),
    mimeType: "application/xml",
    fileName: path,
    fileExtension: path.includes(".") ? path.split(".").pop() : "",
  };
}

// ---------- Layout de la hoja de los contadores ----------
const LAYOUT_V2 = [
  { col: "A", titulo: "Categoria", part: "meta", get: (r) => CATEGORIA[r.Estado] ?? r.Estado },
  { col: "C", titulo: "Conciliado por", part: "meta", get: (r) => (r.Conciliado === "Sí" ? CONCILIADO_POR : "") },
  { col: "D", titulo: "Estado", part: "meta", get: (r) => (r.Conciliado === "Sí" ? "Conciliado" : "Pendiente") },
  { col: "F", titulo: "Numero de Comprobante", part: "ns", type: "text", get: (r) => pick(r, "NS Comprobante") },
  { col: "G", titulo: "Cuenta", part: "ns", type: "text", get: (r) => pick(r, "NS Cuenta") },
  { col: "H", titulo: "ID Interno", part: "ns", type: "num", get: (r) => pick(r, "NS ID interno") },
  { col: "I", titulo: "Tipo", part: "ns", get: (r) => pick(r, "NS Tipo") },
  { col: "J", titulo: "Fecha Contable", part: "ns", type: "date", get: (r) => pick(r, "NS Fecha") },
  { col: "K", titulo: "Numero de Documento", part: "ns", type: "text", get: (r) => pick(r, "NS Documento") },
  { col: "L", titulo: "Nombre", part: "ns", get: (r) => pick(r, "NS Cliente") },
  { col: "M", titulo: "Nota", part: "ns", get: (r) => pick(r, "NS Memo") },
  { col: "N", titulo: "Monto Contable", part: "ns", type: "num", get: (r) => pick(r, "NS Total") },
  { col: "O", titulo: "Diferencia", part: "formula" },
  { col: "P", titulo: "Monto Banco", part: "bank", type: "num", get: (r) => pick(r, "Monto") },
  { col: "Q", titulo: "Fecha Banco", part: "bank", type: "date", get: (r) => pick(r, "Fecha_Movimiento", "Fecha_Transaccion") },
  { col: "R", titulo: "Flow Id", part: "bank", type: "text", get: (r) => r.__flow },
  { col: "S", titulo: "Descripcion", part: "bank", get: (r) => pick(r, "Descripcion") },
  { col: "T", titulo: "Contrato", part: "bank", type: "text", get: (r) => sinCeros(pick(r, "Contrato")) },
];
// Archivos anteriores sin la columna Cuenta (G = ID Interno) conservan su layout (A:S).
const LAYOUT_V1 = LAYOUT_V2.filter((L) => L.titulo !== "Cuenta").map((L) =>
  colToNum(L.col) > 7 ? { ...L, col: numToCol(colToNum(L.col) - 1) } : L,
);
let LAYOUT, COL_NS_ID, COL_FLOW, COL_MONTO_NS, COL_MONTO_BANCO, COL_DESC, LAST_COL;
function usarLayout(layout) {
  LAYOUT = layout;
  const colDe = (t) => LAYOUT.find((L) => L.titulo === t).col;
  COL_NS_ID = colDe("ID Interno");
  COL_FLOW = colDe("Flow Id");
  COL_MONTO_NS = colDe("Monto Contable");
  COL_MONTO_BANCO = colDe("Monto Banco");
  COL_DESC = colDe("Descripcion");
  LAST_COL = colToNum(LAYOUT[LAYOUT.length - 1].col);
}
usarLayout(LAYOUT_V2);

function cellXml(ref, value, type, s) {
  const sa = s !== undefined && s !== null && s !== "" ? ` s="${s}"` : "";
  if (isEmpty(value)) return "";
  if (type === "date") {
    const d = toExcelDate(value);
    if (d !== null) return `<c r="${ref}"${sa}><v>${d}</v></c>`;
  }
  if (type === "num" || (typeof value === "number" && type !== "text")) {
    const n = num(value);
    if (n !== null) return `<c r="${ref}"${sa}><v>${n}</v></c>`;
  }
  const t = String(value);
  const sp = /^\s|\s$/.test(t) ? ' xml:space="preserve"' : "";
  return `<c r="${ref}"${sa} t="inlineStr"><is><t${sp}>${escapeXml(t)}</t></is></c>`;
}

function planear(existNS, existFlow) {
  const plan = [];
  let omitidos = 0;
  const keyFlow = meta.llave || "Flow Id";
  for (const row of rows) {
    if (SALTAR_ESTADOS.includes(row.Estado)) continue;
    const r = {
      ...row,
      __flow: ESTADOS_SIN_BANCO.includes(row.Estado) ? "" : pick(row, keyFlow),
    };
    const nsId = normId(pick(r, "NS ID interno"));
    const flow = normFlow(r.__flow);
    const tieneBanco = !ESTADOS_SIN_BANCO.includes(r.Estado);
    const ns = !!nsId && !existNS.has(nsId);
    const bank = tieneBanco && (flow ? !existFlow.has(flow) : !nsId);
    if (!ns && !bank) {
      omitidos++;
      continue;
    }
    if (nsId) existNS.add(nsId);
    if (flow) existFlow.add(flow);
    plan.push({
      r,
      ns,
      bank,
      conBanco: tieneBanco,
      verde: row.Conciliado === "Sí",
    });
  }
  return { plan, omitidos };
}

// styleOf(col, verde) -> índice de estilo
function construirCeldas(p, n, styleOf) {
  const out = new Map();
  const { r } = p;
  for (const L of LAYOUT) {
    const s = styleOf(L.col, p.verde);
    let xml = "";
    if (L.part === "formula") {
      if (!p.ns || !p.conBanco) continue;
      const m = num(pick(r, "NS Total")) ?? 0;
      const o = p.bank ? (num(pick(r, "Monto")) ?? 0) : 0;
      xml = `<c r="${L.col}${n}"${s ? ` s="${s}"` : ""}><f>${COL_MONTO_NS}${n}-${COL_MONTO_BANCO}${n}</f><v>${r2(m - o)}</v></c>`;
    } else if (
      L.part === "meta" ||
      (L.part === "ns" && p.ns) ||
      (L.part === "bank" && p.bank)
    ) {
      xml = cellXml(`${L.col}${n}`, L.get(r), L.type, s);
    }
    if (xml) out.set(colToNum(L.col), xml);
  }
  // fila conciliada: celdas vacías hasta la última columna también en verde
  if (p.verde)
    for (let c = 1; c <= LAST_COL; c++)
      if (!out.has(c)) {
        const s = styleOf(numToCol(c), true);
        out.set(c, `<c r="${numToCol(c)}${n}"${s ? ` s="${s}"` : ""}/>`);
      }
  return out;
}

// ============================================================
// ARCHIVOS DE ENTRADA
// ============================================================
const inBinary = $input.first()?.binary || {};
const pathToKey = {};
for (const [key, b] of Object.entries(inBinary)) {
  if (!b) continue;
  for (const c of [
    b.directory && b.fileName ? `${b.directory}/${b.fileName}` : null,
    b.fileName,
    b.path,
  ]) {
    const n = String(c ?? "")
      .replace(/\\/g, "/")
      .replace(/^\/+/, "")
      .replace(/^\.\//, "");
    if (n) pathToKey[n] = key;
  }
}
function findBinaryKey(target) {
  const t = String(target)
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .toLowerCase();
  for (const [p, k] of Object.entries(pathToKey))
    if (p.toLowerCase() === t) return k;
  for (const [p, k] of Object.entries(pathToKey))
    if (p.toLowerCase().endsWith("/" + t)) return k;
  return null;
}
async function readText(path) {
  const key = findBinaryKey(path);
  if (!key) return null;
  const buf = await this.helpers.getBinaryDataBuffer(0, key);
  return buf ? buf.toString("utf8").replace(/^﻿/, "") : null;
}

const isUpdate = !!findBinaryKey("xl/workbook.xml");
const outBinary = {};
let nuevos = 0;
let existentes = 0;

// ============================================================
// MODO 1 - NUEVO
// ============================================================
if (!isUpdate) {
  // 0 normal | 1 header | 2 fecha | 3 monto | 4 verde | 5 verde fecha | 6 verde monto
  const ST = { header: 1, date: 2, amount: 3 };
  const VERDE_DE = { 0: 4, 2: 5, 3: 6 };
  const styleOf = (col, verde) => {
    const L = LAYOUT.find((x) => x.col === col);
    let s = 0;
    if (L?.type === "date") s = ST.date;
    else if ((L?.type === "num" && col !== COL_NS_ID) || L?.part === "formula")
      s = ST.amount;
    if (verde) return VERDE_DE[s];
    return s || undefined;
  };
  const { plan } = planear(new Set(), new Set());
  // orden estable: grupos de un mismo Flow Id quedan juntos
  const rango = (p) => ORDEN[p.r.Estado] ?? 2;
  plan.sort((a, b) => rango(a) - rango(b));

  const sheetRows = [
    `<row r="1">${LAYOUT.map((L) => `<c r="${L.col}1" s="${ST.header}" t="inlineStr"><is><t>${escapeXml(L.titulo)}</t></is></c>`).join("")}</row>`,
  ];
  plan.forEach((p, i) => {
    const n = i + 2;
    const cells = [...construirCeldas(p, n, styleOf).entries()]
      .sort((a, b) => a[0] - b[0])
      .map((e) => e[1]);
    sheetRows.push(`<row r="${n}">${cells.join("")}</row>`);
  });
  const lastRow = plan.length + 1;
  const lastCol = LAYOUT[LAYOUT.length - 1].col;
  const NS_MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const NS_REL =
    "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const NS_PKG = "http://schemas.openxmlformats.org/package/2006/relationships";
  const fillVerde = `<fill><patternFill patternType="solid"><fgColor rgb="${VERDE}"/><bgColor indexed="64"/></patternFill></fill>`;
  const parts = {
    "[Content_Types].xml":
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>` +
      `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
      `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
      `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    "_rels/.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${NS_PKG}"><Relationship Id="rId1" Type="${NS_REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml":
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="${NS_MAIN}" xmlns:r="${NS_REL}"><sheets><sheet name="${SHEET_NAME}" sheetId="1" r:id="rId1"/></sheets>` +
      `<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">${SHEET_NAME}!$A$1:$${lastCol}$${lastRow}</definedName></definedNames></workbook>`,
    "xl/_rels/workbook.xml.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${NS_PKG}"><Relationship Id="rId1" Type="${NS_REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${NS_REL}/styles" Target="styles.xml"/></Relationships>`,
    "xl/styles.xml":
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="${NS_MAIN}"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts>` +
      `<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>` +
      `<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fillVerde}</fills>` +
      `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
      `<cellXfs count="7">` +
      `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
      `<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>` +
      `<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
      `<xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
      `<xf numFmtId="0" fontId="0" fillId="2" borderId="0" xfId="0" applyFill="1"/>` +
      `<xf numFmtId="164" fontId="0" fillId="2" borderId="0" xfId="0" applyNumberFormat="1" applyFill="1"/>` +
      `<xf numFmtId="4" fontId="0" fillId="2" borderId="0" xfId="0" applyNumberFormat="1" applyFill="1"/>` +
      `</cellXfs>` +
      `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
    "xl/worksheets/sheet1.xml":
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="${NS_MAIN}" xmlns:r="${NS_REL}"><dimension ref="A1:${lastCol}${lastRow}"/>` +
      `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` +
      `<sheetFormatPr defaultRowHeight="15"/><sheetData>${sheetRows.join("")}</sheetData><autoFilter ref="A1:${lastCol}${lastRow}"/></worksheet>`,
  };
  let i = 0;
  for (const [p, t] of Object.entries(parts))
    outBinary[`part_${i++}`] = textBinary(p, t);
  nuevos = plan.length;
}

// ============================================================
// MODO 2 - ACTUALIZAR (todo intacto + filas nuevas al final)
// ============================================================
else {
  let workbookXml = await readText.call(this, "xl/workbook.xml");
  const workbookRels = await readText.call(this, "xl/_rels/workbook.xml.rels");
  const sheetTags = [...workbookXml.matchAll(/<sheet\b([^>]*?)\/?>/g)].map(
    (m, idx) => ({
      idx,
      name: decodeXml(attr(m[1], "name") || ""),
      rid: attr(m[1], "r:id"),
    }),
  );
  const sheetTag = sheetTags.find(
    (s) => s.name.trim().toUpperCase() === SHEET_NAME,
  );
  if (!sheetTag)
    throw new Error(`ARCHIVO ANTERIOR: no tiene la hoja "${SHEET_NAME}".`);
  const relAttrs = [
    ...workbookRels.matchAll(/<Relationship\b([^>]*?)\/?>/g),
  ].map((m) => m[1]);
  const rel = relAttrs.find((a) => attr(a, "Id") === sheetTag.rid);
  const sheetPath = resolveTarget("xl", attr(rel, "Target"));
  let sheetXml = await readText.call(this, sheetPath);

  // estilos (se agregan estilos verdes al final, sin modificar los existentes)
  const stylesRel = relAttrs.find((a) =>
    /\/styles$/.test(attr(a, "Type") || ""),
  );
  const stylesPath = stylesRel
    ? resolveTarget("xl", attr(stylesRel, "Target"))
    : "xl/styles.xml";
  let stylesXml = await readText.call(this, stylesPath);
  let verdeFillId = null;
  const verdeCache = new Map();
  const nuevosXf = [];
  let baseXfCount = 0;
  let xfs = [];
  if (stylesXml) {
    const cx = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(stylesXml);
    xfs = cx
      ? [...cx[1].matchAll(/<xf\b[^>]*?\/>|<xf\b[^>]*?>[\s\S]*?<\/xf>/g)].map(
          (m) => m[0],
        )
      : [];
    baseXfCount = xfs.length;
  }
  const estiloVerde = (base) => {
    if (!stylesXml) return base;
    const b = Number(base) || 0;
    if (verdeCache.has(b)) return verdeCache.get(b);
    if (verdeFillId === null) {
      const fm = /<fills\b[^>]*>([\s\S]*?)<\/fills>/.exec(stylesXml);
      const n = fm
        ? [...fm[1].matchAll(/<fill\b[\s\S]*?<\/fill>|<fill\b[^>]*\/>/g)].length
        : 0;
      verdeFillId = n;
      const fill = `<fill><patternFill patternType="solid"><fgColor rgb="${VERDE}"/><bgColor indexed="64"/></patternFill></fill>`;
      stylesXml = fm
        ? stylesXml.replace(
            /(<fills\b[^>]*>)([\s\S]*?)(<\/fills>)/,
            (a, o, body, c) =>
              o.replace(/count="\d+"/, `count="${n + 1}"`) + body + fill + c,
          )
        : stylesXml.replace(
            /(<borders\b)/,
            `<fills count="1">${fill}</fills>$1`,
          );
    }
    let xf =
      xfs[b] ||
      `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>`;
    xf = /\sfillId="\d+"/.test(xf)
      ? xf.replace(/\sfillId="\d+"/, ` fillId="${verdeFillId}"`)
      : xf.replace(/^<xf\b/, `<xf fillId="${verdeFillId}"`);
    xf = /\sapplyFill="[^"]*"/.test(xf)
      ? xf.replace(/\sapplyFill="[^"]*"/, ` applyFill="1"`)
      : xf.replace(/^<xf\b/, `<xf applyFill="1"`);
    const idx = baseXfCount + nuevosXf.length;
    nuevosXf.push(xf);
    verdeCache.set(b, idx);
    return idx;
  };

  // shared strings (solo lectura)
  const sharedStrings = [];
  const ssXml = await readText.call(this, "xl/sharedStrings.xml");
  if (ssXml)
    for (const m of ssXml.matchAll(
      /<si\b[^>]*>([\s\S]*?)<\/si>|<si\b[^>]*\/>/g,
    )) {
      const inner = (m[1] || "").replace(/<rPh\b[\s\S]*?<\/rPh>/g, "");
      sharedStrings.push(
        [...inner.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)]
          .map((t) => decodeXml(t[1]))
          .join(""),
      );
    }

  // parse filas
  const rowRegex = /<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/gi;
  const cellRegex = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/gi;
  const sd = /<sheetData\b[^>]*>([\s\S]*?)<\/sheetData>/i.exec(sheetXml);
  const parsed = [];
  for (const m of (sd ? sd[1] : "").matchAll(rowRegex)) {
    const r = Number(attr(m[1], "r"));
    const cells = new Map();
    for (const c of (m[2] || "").matchAll(cellRegex)) {
      const col = colToNum(attr(c[1], "r").replace(/\d+/g, ""));
      const t = attr(c[1], "t");
      const b = c[2] || "";
      const v = /<v\b[^>]*>([\s\S]*?)<\/v>/i.exec(b);
      let value = "";
      if (t === "s") value = v ? (sharedStrings[Number(v[1])] ?? "") : "";
      else if (t === "inlineStr")
        value = [...b.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/gi)]
          .map((x) => decodeXml(x[1]))
          .join("");
      else if (v && t !== "e") value = decodeXml(v[1]);
      cells.set(col, { value, style: attr(c[1], "s"), xml: c[0] });
    }
    parsed.push({ r, attrs: m[1], xml: m[0], cells });
  }
  const val = (p, col) => p.cells.get(colToNum(col))?.value ?? "";
  const tieneDatos = (p) =>
    [...p.cells.values()].some((c) => String(c.value).trim() !== "");

  const hdr1 = parsed.find((p) => p.r === 1);
  if (hdr1 && N(val(hdr1, "G")) === N("ID Interno")) usarLayout(LAYOUT_V1);

  const existNS = new Set();
  const existFlow = new Set();
  let lastDataRow = 1;
  let template = null;

  for (const p of parsed) {
    if (p.r <= 1 || !tieneDatos(p)) continue;
    lastDataRow = Math.max(lastDataRow, p.r);
    const id = normId(val(p, COL_NS_ID));
    const fl = normFlow(val(p, COL_FLOW));
    if (id) existNS.add(id);
    if (fl) existFlow.add(fl);
    if (id && fl) template = p;
  }
  if (!template)
    template = parsed.filter((p) => p.r > 1 && tieneDatos(p)).pop();

  const flowsRun = new Set(
    rows.map((r) => normFlow(pick(r, meta.llave || "Flow Id"))).filter(Boolean),
  );
  if (
    existFlow.size &&
    flowsRun.size &&
    ![...existFlow].some((f) => flowsRun.has(f))
  )
    throw new Error(
      "El archivo anterior no corresponde a esta cuenta/período: ningún Flow Id coincide. No se modificó.",
    );

  const { plan, omitidos } = planear(existNS, existFlow);
  existentes = omitidos;
  nuevos = plan.length;

  // encabezado: agrega columnas de LAYOUT que estén a la derecha del último título (ej. S Contrato)
  let headerXml = null;
  const hdr = parsed.find((p) => p.r === 1);
  if (hdr) {
    const maxCol = Math.max(0, ...hdr.cells.keys());
    const hdrStyle = hdr.cells.get(maxCol)?.style;
    const extra = LAYOUT.filter((L) => colToNum(L.col) > maxCol)
      .map(
        (L) =>
          `<c r="${L.col}1"${hdrStyle ? ` s="${hdrStyle}"` : ""} t="inlineStr"><is><t>${escapeXml(L.titulo)}</t></is></c>`,
      )
      .join("");
    if (extra) {
      const attrs = hdr.attrs.replace(/\sspans="[^"]*"/gi, "");
      headerXml = `<row${attrs}>${[...hdr.cells.values()].map((c) => c.xml).join("")}${extra}</row>`;
    }
  }

  if (plan.length || headerXml) {
    const tplStyle = new Map();
    for (const [col, c] of template?.cells || [])
      if (c.style) tplStyle.set(col, c.style);
    // columna nueva sin estilo en la plantilla: usa el de Descripcion
    const styleOf = (col, verde) => {
      const base =
        tplStyle.get(colToNum(col)) ??
        (colToNum(col) > colToNum(COL_DESC)
          ? tplStyle.get(colToNum(COL_DESC))
          : undefined);
      return verde ? estiloVerde(base) : base;
    };
    const tplAttrs = (template?.attrs || "").replace(
      /\s(?:r|spans)="[^"]*"/gi,
      "",
    );

    const start = lastDataRow + 1;
    const end = lastDataRow + plan.length;
    const byR = new Map(parsed.map((p) => [p.r, p]));

    const nuevasXml = plan.map((p, i) => {
      const n = start + i;
      const cells = construirCeldas(p, n, styleOf);
      const prev = byR.get(n);
      if (prev)
        for (const [col, c] of prev.cells)
          if (!cells.has(col)) cells.set(col, c.xml);
      const xml = [...cells.entries()]
        .sort((a, b) => a[0] - b[0])
        .map((e) => e[1])
        .join("");
      return `<row r="${n}"${prev ? prev.attrs.replace(/\s(?:r|spans)="[^"]*"/gi, "") : tplAttrs}>${xml}</row>`;
    });

    const antes = parsed
      .filter((p) => p.r < start)
      .map((p) => (p.r === 1 && headerXml ? headerXml : p.xml));
    const despues = parsed
      .filter((p) => p.r > (plan.length ? end : lastDataRow))
      .map((p) => p.xml);
    const sdM = /<sheetData\b[^>]*(?:\/>|>[\s\S]*?<\/sheetData>)/i.exec(
      sheetXml,
    );
    sheetXml =
      sheetXml.slice(0, sdM.index) +
      `<sheetData>${[...antes, ...nuevasXml, ...despues].join("")}</sheetData>` +
      sheetXml.slice(sdM.index + sdM[0].length);

    // rangos: extiende fila final y columna final (última del layout)
    const lastRowRef = plan.length ? end : lastDataRow;
    const extend = (ref) =>
      ref.replace(
        /^(\$?[A-Z]+\$?\d+:)(\$?)([A-Z]+)(\$?)(\d+)$/,
        (a, pre, d1, col, d2, r) => {
          const c = colToNum(col) < LAST_COL ? numToCol(LAST_COL) : col;
          const n = Number(r) < lastRowRef ? lastRowRef : r;
          return `${pre}${d1}${c}${d2}${n}`;
        },
      );
    sheetXml = sheetXml.replace(
      /(<dimension\b[^>]*ref=")([^"]+)(")/i,
      (a, o, ref, c) => o + extend(ref) + c,
    );
    sheetXml = sheetXml.replace(
      /<autoFilter\b[\s\S]*?(?:<\/autoFilter>|\/>)/i,
      (blk) =>
        blk.replace(
          /(\sref=")([^"]+)(")/gi,
          (a, o, ref, c) => o + extend(ref) + c,
        ),
    );
    if (plan.length) {
      const cfs = [
        ...sheetXml.matchAll(
          /<conditionalFormatting\b[^>]*sqref="([^"]*)"[^>]*>[\s\S]*?<\/conditionalFormatting>/gi,
        ),
      ].filter(
        (m) =>
          new RegExp(`(^|\\s)${COL_FLOW}\\d`).test(m[1]) &&
          /duplicateValues/.test(m[0]),
      );
      const cf = cfs[cfs.length - 1];
      if (cf) {
        const nuevo = cf[0].replace(
          /sqref="([^"]*)"/,
          (a, s) => `sqref="${s} ${COL_FLOW}${start}:${COL_FLOW}${end}"`,
        );
        sheetXml =
          sheetXml.slice(0, cf.index) +
          nuevo +
          sheetXml.slice(cf.index + cf[0].length);
      }
    }
    outBinary.sheet = textBinary(sheetPath, sheetXml);

    // estilos verdes nuevos
    if (nuevosXf.length) {
      stylesXml = stylesXml.replace(
        /(<cellXfs\b[^>]*>)([\s\S]*?)(<\/cellXfs>)/,
        (a, o, body, c) =>
          o.replace(/count="\d+"/, `count="${baseXfCount + nuevosXf.length}"`) +
          body +
          nuevosXf.join("") +
          c,
      );
      outBinary.styles = textBinary(stylesPath, stylesXml);
    }

    const wbAntes = workbookXml;
    workbookXml = workbookXml.replace(
      /(<definedName\b[^>]*name="_xlnm\._FilterDatabase"[^>]*>)([^<]*)(<\/definedName>)/gi,
      (all, open, body, close) => {
        if (attr(open, "localSheetId") !== String(sheetTag.idx)) return all;
        const m = /^(.*!\$?[A-Z]+\$?\d+:)(\$?)([A-Z]+)(\$?)(\d+)$/.exec(body);
        if (!m) return all;
        const col = colToNum(m[3]) < LAST_COL ? numToCol(LAST_COL) : m[3];
        const row = Number(m[5]) < lastRowRef ? lastRowRef : m[5];
        return `${open}${m[1]}${m[2]}${col}${m[4]}${row}${close}`;
      },
    );
    if (workbookXml !== wbAntes)
      outBinary.workbook = textBinary("xl/workbook.xml", workbookXml);
  }

  const canonical = {};
  for (const [p, k] of Object.entries(pathToKey))
    if (!canonical[k] || p.length > canonical[k].length) canonical[k] = p;
  const modified = new Set(Object.values(outBinary).map((b) => b.fileName));
  let i = 0;
  for (const [key, path] of Object.entries(canonical)) {
    if (modified.has(path)) continue;
    outBinary[`orig_${i++}`] = {
      ...inBinary[key],
      fileName: path,
      directory: undefined,
    };
  }
}

return [
  {
    json: {
      modo: isUpdate ? "actualizacion" : "nuevo",
      nuevos,
      existentes,
      actualizados: 0,
      fileName: meta.fileName,
      resumen: meta.resumen,
      binaryList: Object.keys(outBinary).join(","),
    },
    binary: outBinary,
  },
];
  },
};
