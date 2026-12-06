"use client";

import { CheckCircle2, XCircle } from "lucide-react";

import { formatBytes } from "@/components/common/file-upload";
import { aCentavos, periodoCorto, periodoLabel, type CierreCalculo, type CohorteCalculo } from "@/lib/comisiones/calculo";
import { PREFIJOS_COMISION, type ResultadoArchivo } from "@/lib/comisiones/types";
import { cn } from "@/lib/utils";

import type { AvanceCohorte, EstadoAvance } from "./avance";
import { formatCentavos, formatFraction, formatImporte, formatNumber } from "./format";
import { TONO_GRUPO, type TonoGrupo } from "./grupo";

// ---------------------------------------------------------------------------
// Piezas comunes

const TH = "h-9 px-3 text-[11px] font-semibold uppercase tracking-wide whitespace-nowrap";
const TD = "px-3 py-2 font-mono tabular-nums text-right whitespace-nowrap";
const TD_PRIMERA = "sticky left-0 z-[1] bg-card px-3 py-2 text-left whitespace-nowrap";

function Tabla({ minW, children }: { minW: string; children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-md border border-border">
      <table className={cn("w-full text-sm", minW)}>{children}</table>
    </div>
  );
}

function Unidad({ children = "Valores en pesos" }: { children?: React.ReactNode }) {
  return <p className="text-xs text-muted-foreground">{children}</p>;
}

/** Encabezado que agrupa columnas de ingreso o de gasto con su color. */
function ThGrupo({ tono, colSpan, children }: { tono: TonoGrupo; colSpan: number; children: React.ReactNode }) {
  return (
    <th colSpan={colSpan} className={cn(TH, "border-l border-border text-left", TONO_GRUPO[tono].th)}>
      <span className="inline-flex items-center gap-1.5">
        <span aria-hidden className={cn("size-1.5 rounded-full", TONO_GRUPO[tono].dot)} />
        {children}
      </span>
    </th>
  );
}

function NotaCohorte({ k }: { k: Pick<CohorteCalculo, "esPropia" | "alertas"> }) {
  const nota = k.esPropia
    ? "del mes"
    : k.alertas.includes("cierre")
      ? "cierre"
      : k.alertas.includes("tope")
        ? "tope"
        : k.alertas.includes("registrado")
          ? "registrado"
          : null;
  if (!nota) return null;
  return (
    <span className="ml-2 rounded-sm bg-muted px-1.5 py-0.5 font-sans text-[11px] font-medium text-muted-foreground">
      {nota}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Paso 1: lectura del archivo

export function LecturaResumen({ archivo, periodo }: { archivo: ResultadoArchivo; periodo: string }) {
  const coincide = archivo.periodoDetectado === periodo;
  return (
    <dl className="grid gap-x-6 gap-y-3 border-t border-border pt-4 sm:grid-cols-2 xl:grid-cols-4">
      <Dato label="Periodo del archivo">
        <span className={cn("inline-flex items-center gap-1.5", !coincide && "text-destructive")}>
          {coincide ? (
            <CheckCircle2 aria-hidden className="size-3.5 text-emerald-600 dark:text-emerald-400" />
          ) : (
            <XCircle aria-hidden className="size-3.5" />
          )}
          {archivo.periodoDetectado ? periodoLabel(archivo.periodoDetectado) : "Sin fecha de diferido"}
        </span>
      </Dato>
      <Dato label="Filas leídas" mono>
        {formatNumber(archivo.lineasLeidas)}
      </Dato>
      <Dato label="Comprobantes F93/F94" mono>
        {formatNumber(archivo.documentos.length)}
      </Dato>
      <Dato label="Lectura" mono>
        {(archivo.duracionMs / 1000).toFixed(1)} s · {formatBytes(archivo.archivoTamano)}
      </Dato>
    </dl>
  );
}

function Dato({ label, mono, children }: { label: string; mono?: boolean; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className={cn("truncate text-sm font-medium", mono && "font-mono tabular-nums")}>{children}</dd>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Paso 2: filtro de facturación

const MAX_EXCLUIDAS = 5;

export function FiltroFacturacion({ archivo }: { archivo: ResultadoArchivo }) {
  const incluidas = PREFIJOS_COMISION.map((p) => {
    const xs = archivo.ingresos.filter((i) => i.prefijo === p);
    return {
      prefijo: p,
      lineas: xs.reduce((a, i) => a + i.lineas, 0),
      cuota: xs.reduce((a, i) => a + i.ingreso, 0),
    };
  });
  const excluidas = [...archivo.excluidas].sort((a, b) => b.lineas - a.lineas);
  const visibles = excluidas.slice(0, MAX_EXCLUIDAS);
  const resto = excluidas.slice(MAX_EXCLUIDAS);
  const totalExcluidas = excluidas.reduce((a, e) => a + e.lineas, 0) + archivo.sinFecha.lineas;
  const totalIncluidas = incluidas.reduce((a, e) => a + e.lineas, 0);

  return (
    <div className="flex flex-col gap-2">
      <Tabla minW="min-w-[30rem]">
        <thead className="bg-muted/50 text-muted-foreground">
          <tr>
            <th className={cn(TH, "text-left")}>DOC ORIGEN</th>
            <th className={cn(TH, "text-left")}>Filtro</th>
            <th className={cn(TH, "text-right")}>Líneas</th>
            <th className={cn(TH, "text-right")}>Ingreso del mes</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {incluidas.map((r) => (
            <tr key={r.prefijo}>
              <td className="px-3 py-2 font-mono font-medium">{r.prefijo}</td>
              <td className="px-3 py-2">
                <EstadoFiltro incluido />
              </td>
              <td className={TD}>{formatNumber(r.lineas)}</td>
              <td className={TD}>{formatImporte(aCentavos(r.cuota))}</td>
            </tr>
          ))}
          {visibles.map((e) => (
            <tr key={e.prefijo} className="text-muted-foreground">
              <td className="px-3 py-2 font-mono">{e.prefijo || "(sin prefijo)"}</td>
              <td className="px-3 py-2">
                <EstadoFiltro />
              </td>
              <td className={TD}>{formatNumber(e.lineas)}</td>
              <td className={TD}>{formatImporte(aCentavos(e.cuota))}</td>
            </tr>
          ))}
          {resto.length > 0 && (
            <tr className="text-muted-foreground">
              <td className="px-3 py-2 text-xs">
                {resto.length === 1 ? "1 prefijo más" : `${resto.length} prefijos más`}
              </td>
              <td className="px-3 py-2">
                <EstadoFiltro />
              </td>
              <td className={TD}>{formatNumber(resto.reduce((a, e) => a + e.lineas, 0))}</td>
              <td className={TD}>{formatImporte(aCentavos(resto.reduce((a, e) => a + e.cuota, 0)))}</td>
            </tr>
          )}
          {archivo.sinFecha.lineas > 0 && (
            <tr className="text-amber-800 dark:text-amber-300">
              <td className="px-3 py-2 text-xs font-medium">F93/F94 sin FECHAFACTURA</td>
              <td className="px-3 py-2 text-xs">Sin cohorte</td>
              <td className={TD}>{formatNumber(archivo.sinFecha.lineas)}</td>
              <td className={TD}>{formatImporte(aCentavos(archivo.sinFecha.cuota))}</td>
            </tr>
          )}
        </tbody>
      </Tabla>
      <Unidad>
        {formatNumber(totalIncluidas)} líneas entran al cálculo · {formatNumber(totalExcluidas)} quedan fuera.
        Valores en pesos.
      </Unidad>
    </div>
  );
}

function EstadoFiltro({ incluido }: { incluido?: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-medium",
        incluido
          ? "bg-sky-50 text-sky-800 dark:bg-sky-950/40 dark:text-sky-200"
          : "bg-muted text-muted-foreground",
      )}
    >
      <span aria-hidden className={cn("size-1.5 rounded-full", incluido ? "bg-sky-500" : "bg-muted-foreground/60")} />
      {incluido ? "Incluido" : "Excluido"}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Paso 2: ingreso reconocido por cohorte

export function IngresoCohortesTable({ cierre }: { cierre: CierreCalculo }) {
  const mes = periodoLabel(cierre.periodo).toLowerCase();
  const filas = [...cierre.cohortes].sort((a, b) => b.cohorte.localeCompare(a.cohorte));
  const total = filas.reduce((a, k) => a + k.ingresoMes, 0);
  return (
    <div className="flex flex-col gap-2">
      <Tabla minW="min-w-[40rem]">
        <thead className="text-muted-foreground">
          <tr>
            <th rowSpan={2} className={cn(TH, "sticky left-0 z-[1] bg-muted text-left align-bottom")}>
              Cohorte
            </th>
            <ThGrupo tono="ingreso" colSpan={4}>
              Ingreso
            </ThGrupo>
          </tr>
          <tr className="bg-muted/50">
            <th className={cn(TH, "border-l border-border text-right")}>Facturación neta</th>
            <th className={cn(TH, "text-right")}>F94 en {mes}</th>
            <th className={cn(TH, "text-right")}>F93 en {mes}</th>
            <th className={cn(TH, "text-right")}>% reconocido en el mes</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {filas.map((k) => (
            <tr key={k.cohorte} className="hover:bg-muted/40">
              <td className={TD_PRIMERA}>
                <span className="font-medium">{periodoCorto(k.cohorte)}</span>
                <NotaCohorte k={k} />
              </td>
              <td className={cn(TD, "border-l border-border")}>
                {k.baseNeta > 0 ? formatImporte(k.baseNeta) : <span className="text-destructive">Falta</span>}
              </td>
              <td className={TD}>{formatImporte(k.ingresoPorPrefijo.F94)}</td>
              <td className={TD}>{formatImporte(k.ingresoPorPrefijo.F93)}</td>
              <td className={cn(TD, "font-medium")}>{formatFraction(k.pctMes, 2)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot className="border-t border-border bg-muted/40">
          <tr>
            <td className="sticky left-0 bg-muted px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Total del mes
            </td>
            <td className={cn(TD, "border-l border-border")} />
            <td className={TD}>{formatImporte(filas.reduce((a, k) => a + k.ingresoPorPrefijo.F94, 0))}</td>
            <td className={TD}>{formatImporte(filas.reduce((a, k) => a + k.ingresoPorPrefijo.F93, 0))}</td>
            <td className={cn(TD, "font-semibold")}>{formatImporte(total)}</td>
          </tr>
        </tfoot>
      </Tabla>
      <Unidad>
        Valores en pesos. % reconocido = ingreso de la cohorte reconocido en {mes} ÷ su facturación neta.
      </Unidad>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Paso 3: distribución del gasto

/** La regla con una cohorte real: comisión × % = gasto, y lo que queda. */
export function EjemploCalculo({ cierre }: { cierre: CierreCalculo }) {
  const k =
    [...cierre.cohortes]
      .filter((x) => x.gastoMes !== 0 && x.ajusteCierre === 0 && !x.alertas.includes("registrado") && !x.alertas.includes("tope"))
      .sort((a, b) => Math.abs(b.gastoMes) - Math.abs(a.gastoMes))[0] ?? null;
  if (!k) return null;
  const mes = periodoLabel(cierre.periodo).toLowerCase();
  return (
    <figure className="flex flex-col gap-2 rounded-md bg-muted/60 px-4 py-3">
      <figcaption className="text-xs text-muted-foreground">
        Cómo se calcula, con las comisiones de {periodoLabel(k.cohorte).toLowerCase()}
      </figcaption>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1.5 font-mono text-sm tabular-nums">
        <Termino valor={formatCentavos(k.comisiones)} label="comisión total" />
        <span aria-label="por" className="text-muted-foreground">×</span>
        <Termino valor={formatFraction(k.pctMes, 2)} label={`ingreso reconocido en ${mes}`} />
        <span aria-label="igual a" className="text-muted-foreground">=</span>
        <Termino valor={formatCentavos(k.gastoMes)} label="gasto del mes" fuerte />
        <span aria-hidden className="text-muted-foreground">·</span>
        <Termino valor={formatCentavos(k.acumulado)} label="acumulado al gasto" />
        <span aria-hidden className="text-muted-foreground">·</span>
        <Termino valor={formatCentavos(k.pendiente)} label="saldo pendiente" />
      </div>
    </figure>
  );
}

function Termino({ valor, label, fuerte }: { valor: string; label: string; fuerte?: boolean }) {
  return (
    <span className="inline-flex flex-col">
      <span className={cn(fuerte && "font-semibold text-emerald-700 dark:text-emerald-300")}>{valor}</span>
      <span className="font-sans text-[11px] text-muted-foreground">{label}</span>
    </span>
  );
}

export function DistribucionTable({ cierre }: { cierre: CierreCalculo }) {
  const filas = [...cierre.cohortes].sort((a, b) => b.cohorte.localeCompare(a.cohorte));
  const t = filas.reduce(
    (a, k) => ({
      comisiones: a.comisiones + k.comisiones,
      gasto: a.gasto + k.gastoMes + k.ajusteCierre,
      acumulado: a.acumulado + k.acumulado,
      pendiente: a.pendiente + k.pendiente,
    }),
    { comisiones: 0, gasto: 0, acumulado: 0, pendiente: 0 },
  );
  return (
    <div className="flex flex-col gap-2">
      <Tabla minW="min-w-[46rem]">
        <thead className="text-muted-foreground">
          <tr>
            <th rowSpan={2} className={cn(TH, "sticky left-0 z-[1] bg-muted text-left align-bottom")}>
              Cohorte
            </th>
            <ThGrupo tono="ingreso" colSpan={1}>
              Ingreso
            </ThGrupo>
            <ThGrupo tono="gasto" colSpan={4}>
              Gasto de comisiones
            </ThGrupo>
          </tr>
          <tr className="bg-muted/50">
            <th className={cn(TH, "border-l border-border text-right")}>% del mes</th>
            <th className={cn(TH, "border-l border-border text-right")}>Comisión total</th>
            <th className={cn(TH, "text-right")}>Gasto del mes</th>
            <th className={cn(TH, "text-right")}>Acumulado</th>
            <th className={cn(TH, "text-right")}>Saldo pendiente</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {filas.map((k) => (
            <tr key={k.cohorte} className="hover:bg-muted/40">
              <td className={TD_PRIMERA}>
                <span className="font-medium">{periodoCorto(k.cohorte)}</span>
                <NotaCohorte k={k} />
              </td>
              <td className={cn(TD, "border-l border-border")}>{formatFraction(k.pctMes, 2)}</td>
              <td className={cn(TD, "border-l border-border")}>{formatImporte(k.comisiones)}</td>
              <td className={cn(TD, "font-medium text-foreground")}>
                {formatImporte(k.gastoMes + k.ajusteCierre)}
              </td>
              <td className={TD}>{formatImporte(k.acumulado)}</td>
              <td className={TD}>{formatImporte(k.pendiente)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot className="border-t border-border bg-muted/40">
          <tr>
            <td className="sticky left-0 bg-muted px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Total
            </td>
            <td className={cn(TD, "border-l border-border")} />
            <td className={cn(TD, "border-l border-border")}>{formatImporte(t.comisiones)}</td>
            <td className={cn(TD, "font-semibold")}>{formatImporte(t.gasto)}</td>
            <td className={TD}>{formatImporte(t.acumulado)}</td>
            <td className={cn(TD, "font-semibold")}>{formatImporte(t.pendiente)}</td>
          </tr>
        </tfoot>
      </Tabla>
      <Unidad>
        Valores en pesos. Gasto del mes incluye los ajustes de cierre. Saldo pendiente = comisión total − acumulado.
      </Unidad>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Paso 4: avance acumulado

const ESTADO: Record<EstadoAvance, { label: string; tono: "ok" | "info" | "warn" | "error" | "muted" }> = {
  ok: { label: "En línea", tono: "ok" },
  explicada: { label: "Diferencia explicada", tono: "info" },
  "gasto-de-mas": { label: "Gasto de más", tono: "error" },
  "gasto-de-menos": { label: "Gasto de menos", tono: "warn" },
  "supera-100": { label: "Supera el 100 %", tono: "error" },
  "sin-base": { label: "Sin base", tono: "muted" },
};

const TONO_ESTADO = {
  ok: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300",
  info: "bg-sky-50 text-sky-800 dark:bg-sky-950/40 dark:text-sky-200",
  warn: "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200",
  error: "bg-destructive/10 text-destructive",
  muted: "bg-muted text-muted-foreground",
} as const;

const DOT_ESTADO = {
  ok: "bg-emerald-500",
  info: "bg-sky-500",
  warn: "bg-amber-500",
  error: "bg-destructive",
  muted: "bg-muted-foreground/60",
} as const;

const EXPLICACION = {
  registrado: "valor registrado a mano",
  cierre: "ajuste de cierre",
  tope: "tope del 100 %",
} as const;

const PP = new Intl.NumberFormat("es-CO", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  signDisplay: "exceptZero",
});

const esProblema = (e: EstadoAvance) => e === "gasto-de-mas" || e === "gasto-de-menos" || e === "supera-100";

export function AvanceResumen({ avance }: { avance: AvanceCohorte[] }) {
  const problemas = avance.filter((a) => esProblema(a.estado));
  const explicadas = avance.filter((a) => a.estado === "explicada").length;
  const enLinea = avance.filter((a) => a.estado === "ok").length;
  const supera = avance.filter((a) => a.estado === "supera-100").length;
  const deMas = avance.filter((a) => a.estado === "gasto-de-mas").length;
  return (
    <ul className="grid gap-2 sm:grid-cols-3">
      <Contador n={enLinea} label="en línea con el ingreso" tono="ok" />
      <Contador n={explicadas} label="con diferencia explicada" tono="info" />
      <Contador
        n={problemas.length}
        label={
          problemas.length === 0
            ? "para revisar"
            : [deMas > 0 && `${deMas} con gasto de más`, supera > 0 && `${supera} sobre el 100 %`]
                .filter(Boolean)
                .join(" · ") || "con gasto de menos"
        }
        tono={problemas.length > 0 ? "error" : "muted"}
      />
    </ul>
  );
}

function Contador({ n, label, tono }: { n: number; label: string; tono: keyof typeof DOT_ESTADO }) {
  return (
    <li className="flex items-center gap-3 rounded-md border border-border px-3 py-2.5">
      <span aria-hidden className={cn("size-2 shrink-0 rounded-full", DOT_ESTADO[tono])} />
      <span className="font-mono text-lg font-semibold tabular-nums">{n}</span>
      <span className="text-sm text-muted-foreground">{label}</span>
    </li>
  );
}

export function AvanceTable({ avance }: { avance: AvanceCohorte[] }) {
  // Primero lo que hay que revisar; después, de la cohorte más reciente a la más antigua.
  const filas = [...avance].sort((a, b) => {
    const pa = esProblema(a.estado) ? 0 : 1;
    const pb = esProblema(b.estado) ? 0 : 1;
    return pa - pb || b.cohorte.localeCompare(a.cohorte);
  });
  return (
    <div className="flex flex-col gap-2">
      <Tabla minW="min-w-[54rem]">
        <thead className="text-muted-foreground">
          <tr>
            <th rowSpan={2} className={cn(TH, "sticky left-0 z-[1] bg-muted text-left align-bottom")}>
              Cohorte
            </th>
            <ThGrupo tono="ingreso" colSpan={1}>
              Ingreso
            </ThGrupo>
            <ThGrupo tono="gasto" colSpan={2}>
              Gasto de comisiones
            </ThGrupo>
            <th colSpan={2} className={cn(TH, "border-l border-border bg-muted/50 text-left")}>
              Control
            </th>
          </tr>
          <tr className="bg-muted/50">
            <th className={cn(TH, "border-l border-border text-left")}>% acumulado reconocido</th>
            <th className={cn(TH, "border-l border-border text-left")}>% acumulado al gasto</th>
            <th className={cn(TH, "text-right")}>Saldo por reconocer</th>
            <th className={cn(TH, "border-l border-border text-right")}>Diferencia</th>
            <th className={cn(TH, "text-left")}>Estado</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {filas.map((a) => {
            const e = ESTADO[a.estado];
            return (
              <tr key={a.cohorte} className="hover:bg-muted/40">
                <td className={TD_PRIMERA}>
                  <span className="font-medium">{periodoCorto(a.cohorte)}</span>
                  {a.esPropia && (
                    <span className="ml-2 rounded-sm bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                      del mes
                    </span>
                  )}
                </td>
                <td className="border-l border-border px-3 py-2">
                  <Barra pct={a.pctIngreso} tono="ingreso" />
                </td>
                <td className="border-l border-border px-3 py-2">
                  <Barra pct={a.pctComisiones} tono="gasto" />
                </td>
                <td className={TD}>{formatImporte(a.pendiente)}</td>
                <td
                  className={cn(
                    TD,
                    "border-l border-border",
                    esProblema(a.estado) ? "font-semibold text-destructive" : "text-muted-foreground",
                  )}
                >
                  {a.desviacion === null ? "—" : `${PP.format(a.desviacion * 100)} pp`}
                </td>
                <td className="px-3 py-2">
                  <span className="flex flex-col items-start gap-0.5">
                    <span
                      className={cn(
                        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium",
                        TONO_ESTADO[e.tono],
                      )}
                    >
                      <span aria-hidden className={cn("size-1.5 rounded-full", DOT_ESTADO[e.tono])} />
                      {e.label}
                    </span>
                    {a.origen && (
                      <span className="whitespace-nowrap text-xs text-muted-foreground">
                        Desde {periodoCorto(a.origen)}
                        {a.estado === "explicada" && a.explicacion && ` · ${EXPLICACION[a.explicacion]}`}
                      </span>
                    )}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </Tabla>
      <Unidad>
        Diferencia = % acumulado al gasto − % acumulado de ingreso, en puntos porcentuales. &quot;Desde&quot;
        es el mes en que empezó la diferencia. Saldo en pesos.
      </Unidad>
    </div>
  );
}

function Barra({ pct, tono }: { pct: number | null; tono: TonoGrupo }) {
  if (pct === null) return <span className="text-sm text-muted-foreground">—</span>;
  const ancho = Math.max(0, Math.min(1, pct)) * 100;
  return (
    <span className="flex items-center gap-3">
      <span aria-hidden className="relative h-1.5 w-24 shrink-0 overflow-hidden rounded-full bg-muted">
        <span
          className={cn("absolute inset-y-0 left-0 rounded-full", TONO_GRUPO[tono].dot, pct > 1 && "bg-destructive")}
          style={{ width: `${ancho}%` }}
        />
      </span>
      <span className={cn("font-mono text-sm tabular-nums", pct > 1 && "font-semibold text-destructive")}>
        {formatFraction(pct, 2)}
      </span>
    </span>
  );
}
