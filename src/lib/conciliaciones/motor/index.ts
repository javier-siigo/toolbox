import "server-only";

import JSZip from "jszip";
import * as XLSX from "xlsx";

import { PAGE_SIZE, getAccessToken, netsuiteConfig, suiteQLPageAt } from "@/lib/netsuite/client";
import { createAdminClient } from "@/lib/supabase/admin";
import { BUCKET, rutasResultado } from "../conciliar";
import type { PeriodoVigente } from "../periodo";
import { BANK_REGISTRY } from "./registro";
import { Ejecucion, bufferDe, type Binario, type Item, type NodosCodigo } from "./runtime";
import { nodos as orquestador } from "./nodos/orquestador";
import { nodos as general } from "./nodos/general";
import { nodos as bananorte } from "./nodos/bananorte";
import { nodos as bbvaMx } from "./nodos/bbva-mx";
import { nodos as banamexMx } from "./nodos/banamex-mx";
import { nodos as banamex387 } from "./nodos/banamex-387";
import { nodos as banamex681 } from "./nodos/banamex-681";
import { nodos as inbursa103 } from "./nodos/inbursa-103";
import { nodos as oxxo } from "./nodos/oxxo";
import { nodos as stripe } from "./nodos/stripe";
import { nodos as epayco } from "./nodos/epayco";

/**
 * Motor de conciliación bancaria en el portal: replica el flujo n8n "Reconciliation (Webhook)"
 * y sus adapters con el mismo código de los nodos Code. Provisional, mientras n8n Cloud no
 * tenga ejecuciones disponibles. Deja el Excel y el estado en las mismas rutas que n8n, así
 * que `leerResultado` y el polling del navegador no cambian.
 */

export interface ArchivoEntrada {
  buffer: Buffer;
  /** Nombre saneado, como lo recibía n8n. */
  fileName: string;
  mimeType: string;
}

export interface ConciliacionPortalArgs {
  userId: string;
  jobId: string;
  pais: string;
  banco: string;
  bancoNombre: string;
  periodo: PeriodoVigente;
  principal: ArchivoEntrada;
  previo?: ArchivoEntrada;
  domiciliacion: ArchivoEntrada[];
  /** Hora límite (ms epoch) para terminar antes de que la función se corte. */
  limite: number;
}

type Paso =
  | { tipo: "code"; nodo: string }
  | { tipo: "excel"; hoja?: string };

interface Adapter {
  nombre: string;
  nodos: NodosCodigo;
  /** Pasos entre "Start" y "Build Queries". */
  pasos: Paso[];
}

const excel = (hoja?: string): Paso => ({ tipo: "excel", hoja });
const code = (nodo: string): Paso => ({ tipo: "code", nodo });

/** Por `adapter_workflow_id` de bank_registry. */
const ADAPTERS: Record<string, Adapter> = {
  hPuI0mj0N18tXSiq: { nombre: "General", nodos: general, pasos: [excel("Maestra")] },
  WfXgwCSjgSBTCtoK: { nombre: "Bananorte", nodos: bananorte, pasos: [excel()] },
  X4T0zsRLCPdAc8yg: { nombre: "BBVA MX", nodos: bbvaMx, pasos: [excel(), code("Map BBVA")] },
  VBQcEn6OWCHh0GRa: { nombre: "Banamex MX", nodos: banamexMx, pasos: [excel(), code("Map Banamex")] },
  M406cYsOm6SCTaQ3: { nombre: "Banamex 387 MX", nodos: banamex387, pasos: [excel(), code("Map Banamex 387")] },
  yuwXAHCXUb254RFR: {
    nombre: "Banamex 681 MX",
    nodos: banamex681,
    pasos: [code("Read Direct Debit TXT"), excel("Maestra"), code("Map Banamex 681")],
  },
  SJ1HUp7FSABT2FBk: { nombre: "Inbursa 103 MX", nodos: inbursa103, pasos: [excel(), code("Map Inbursa 103")] },
  KwmWL5FPU3JRZTxE: { nombre: "OXXO MX", nodos: oxxo, pasos: [excel(), code("Map OXXO")] },
  tyzcmWcIwTdss8NA: { nombre: "Stripe MX", nodos: stripe, pasos: [code("Read Stripe CSV")] },
  So0yAQTqTmlYYuvt: { nombre: "ePayco CO", nodos: epayco, pasos: [excel(), code("Map ePayco")] },
};

/** Consultas SuiteQL simultáneas (n8n las hacía de a una). */
const CONCURRENCIA_SUITEQL = 3;

class TiempoAgotado extends Error {}

function revisarLimite(limite: number): void {
  if (Date.now() > limite) {
    throw new TiempoAgotado(
      "La conciliación tardó demasiado y se detuvo. Intenta de nuevo; si se repite, avisa a soporte.",
    );
  }
}

// ---------- Nodos que no son Code ----------

/** "Extract from File" (xlsx): encabezado en la 1a fila, celdas vacías como "", datos crudos. */
function extraerExcel(entrada: Item[], hoja: string | undefined): Item[] {
  const b = entrada[0]?.binary?.extracto;
  if (!b) throw new Error("No llegó el extracto");
  let libro: XLSX.WorkBook;
  try {
    libro = XLSX.read(bufferDe(b), { type: "buffer", raw: true });
  } catch {
    throw new Error(`No se pudo leer el extracto "${b.fileName ?? ""}" como Excel.`);
  }
  const nombre = hoja ?? libro.SheetNames[0];
  const ws = nombre ? libro.Sheets[nombre] : undefined;
  if (!ws) {
    throw new Error(
      hoja ? `El extracto no tiene la hoja "${hoja}".` : "El extracto no tiene hojas.",
    );
  }
  const filas = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: "", raw: true });
  if (!filas.length) throw new Error(`La hoja "${nombre}" del extracto está vacía.`);
  return filas.map((json) => ({ json }));
}

/** Subflujo "NetSuite | SuiteQL Query": todas las páginas de una query → `{ found, items }`. */
async function correrQueries(queries: string[], limite: number): Promise<Item[]> {
  const config = netsuiteConfig();
  const signal = AbortSignal.timeout(Math.max(1_000, limite - Date.now()));
  const token = await getAccessToken(config, signal);

  const una = async (query: string): Promise<Item> => {
    const items: Record<string, unknown>[] = [];
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const pagina = await suiteQLPageAt(config, token, query, offset, signal);
      for (const r of pagina.items) {
        delete r.links;
        items.push(r);
      }
      const total = pagina.total;
      const hayMas = total === undefined ? pagina.items.length === PAGE_SIZE : offset + PAGE_SIZE < total;
      if (!hayMas) break;
    }
    return { json: { found: items.length > 0, items } };
  };

  const resultados: Item[] = new Array(queries.length);
  let siguiente = 0;
  const trabajador = async () => {
    while (siguiente < queries.length) {
      const i = siguiente++;
      resultados[i] = await una(queries[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCIA_SUITEQL, queries.length) }, trabajador));
  return resultados;
}

/** "Decompress Previous": el .xlsx anterior es un zip; cada parte queda como binario. */
async function descomprimir(previo: Binario): Promise<Item> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(bufferDe(previo));
  } catch {
    throw new Error("El archivo anterior no es un Excel .xlsx válido.");
  }
  const binary: Record<string, Binario> = {};
  let i = 0;
  for (const archivo of Object.values(zip.files)) {
    if (archivo.dir) continue;
    binary[`file_${i++}`] = { buffer: await archivo.async("nodebuffer"), fileName: archivo.name };
  }
  return { json: {}, binary };
}

/** "Compress XLSX": arma el .xlsx con las partes que dejó Build Excel. */
async function comprimir(item: Item): Promise<Buffer> {
  const zip = new JSZip();
  for (const clave of String(item.json.binaryList ?? "").split(",").filter(Boolean)) {
    const b = item.binary?.[clave];
    if (!b?.fileName) throw new Error(`Build Excel no dejó la parte ${clave}`);
    zip.file(b.fileName.replace(/^\/+/, ""), bufferDe(b));
  }
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

// ---------- Flujos ----------

async function correrAdapter(start: Item[], limite: number): Promise<Item[]> {
  const id = String(start[0]?.json?.profile?.adapterWorkflowId ?? "");
  const adapter = ADAPTERS[id];
  if (!adapter) throw new Error(`El portal no tiene el adapter ${id} de este banco.`);

  const ex = new Ejecucion();
  let actual = ex.fijar("Start", start);
  for (const paso of adapter.pasos) {
    actual =
      paso.tipo === "excel"
        ? ex.fijar("Extract from File", extraerExcel(actual, paso.hoja))
        : await ex.code(paso.nodo, adapter.nodos[paso.nodo], actual);
  }
  const queries = await ex.code("Build Queries", adapter.nodos["Build Queries"], actual);
  revisarLimite(limite);
  const resultados = await correrQueries(
    queries.map((q) => String(q.json.query ?? "")),
    limite,
  );
  revisarLimite(limite);
  return ex.code("Normalize", adapter.nodos["Normalize"], resultados);
}

export interface Resultado {
  excel: Buffer;
  fileName: string;
  nuevos: number;
  existentes: number;
  fueraPeriodo: number;
}

/** El flujo completo, sin tocar Storage (lo usa `conciliarEnPortal` y sirve para pruebas). */
export async function correrOrquestador(
  args: Omit<ConciliacionPortalArgs, "userId" | "jobId">,
): Promise<Resultado> {
  const ex = new Ejecucion();

  const binary: Record<string, Binario> = { file: { ...args.principal } };
  if (args.previo) binary.previous = { ...args.previo };
  args.domiciliacion.forEach((d, i) => {
    binary[`domiciliacion_${i}`] = { ...d };
  });
  ex.fijar("Webhook", [
    {
      json: {
        body: {
          pais: args.pais,
          banco: args.banco,
          bancoNombre: args.bancoNombre,
          periodo: args.periodo.mes,
          periodoDesde: args.periodo.desde,
          periodoHasta: args.periodo.hasta,
          ...(args.periodo.cierre ? { periodoCierre: args.periodo.cierre } : {}),
        },
      },
      binary,
    },
  ]);
  const perfil = ex.fijar(
    "Get Bank Profile",
    BANK_REGISTRY.filter((r) => r.slug === args.banco).map((json) => ({ json: { ...json } })),
  );

  const clasificados = await ex.code("Classify Files", orquestador["Classify Files"], perfil);
  const adapter = ex.fijar("Execute Workflow", await correrAdapter(clasificados, args.limite));
  const conPeriodo = await ex.code("Apply period", orquestador["Apply period"], adapter);
  const merge = await ex.code("Merge Results", orquestador["Merge Results"], conPeriodo);

  const meta = merge[0]?.json ?? {};
  const previo = merge[0]?.binary?.previous;
  const entradaExcel = meta.hasPrevious && previo ? [await descomprimir(previo)] : merge;
  const [excel] = await ex.code("Build Excel", orquestador["Build Excel"], entradaExcel);
  if (!excel) throw new Error("Build Excel no devolvió el archivo");

  return {
    excel: await comprimir(excel),
    fileName: String(excel.json.fileName ?? "resultado_conciliacion.xlsx"),
    nuevos: Number(excel.json.nuevos) || 0,
    existentes: Number(excel.json.existentes) || 0,
    fueraPeriodo: Number(meta.resumen?.estados?.["Fuera del período"]) || 0,
  };
}

async function subir(path: string, contenido: Buffer | string, contentType: string): Promise<void> {
  const { error } = await createAdminClient()
    .storage.from(BUCKET)
    .upload(path, contenido, { upsert: true, contentType });
  if (error) throw new Error(`No se pudo guardar el resultado: ${error.message}`);
}

/**
 * Corre la conciliación y deja el resultado donde lo busca `leerResultado`:
 * primero el Excel y después el estado (`{ ok, ... }`), que es lo que marca el fin.
 * Nunca lanza: los errores quedan en el estado para que los vea el contador.
 */
export async function conciliarEnPortal(args: ConciliacionPortalArgs): Promise<void> {
  const rutas = rutasResultado(args.userId, args.jobId);
  const inicio = Date.now();
  let estado: Record<string, unknown>;
  try {
    const r = await correrOrquestador(args);
    await subir(
      rutas.excel,
      r.excel,
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    estado = {
      ok: true,
      fileName: r.fileName,
      nuevos: r.nuevos,
      existentes: r.existentes,
      fueraPeriodo: r.fueraPeriodo,
    };
    console.info(
      `[conciliaciones/portal] ${args.banco} ok en ${Date.now() - inicio} ms (nuevos ${r.nuevos}, existentes ${r.existentes})`,
    );
  } catch (err) {
    console.error(`[conciliaciones/portal] ${args.banco} falló en ${Date.now() - inicio} ms`, err);
    const mensaje = err instanceof Error && err.message ? err.message : String(err);
    estado = { ok: false, error: mensaje || "Error en la conciliación" };
  }
  try {
    // El bucket no admite application/json; n8n también lo subía como octet-stream.
    await subir(rutas.estado, JSON.stringify(estado), "application/octet-stream");
  } catch (err) {
    console.error("[conciliaciones/portal] no se pudo guardar el estado", err);
  }
}
