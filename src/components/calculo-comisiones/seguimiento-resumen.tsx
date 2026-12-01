"use client";

import { useState } from "react";
import { CheckCircle2, ChevronDown, Clock } from "lucide-react";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  periodoCorto,
  periodoLabel,
  type FilaSeguimiento,
  type Seguimiento,
} from "@/lib/comisiones/calculo";
import { cn } from "@/lib/utils";

import { formatCentavos, formatFraction } from "./format";

const NOTA_TEXTO = {
  registrado: "valor registrado a mano",
  cierre: "ajuste de cierre",
  tope: "último saldo pendiente",
} as const;

/**
 * Vista en lenguaje simple del seguimiento: cuánto se ha llevado al gasto,
 * cuánto falta, y el avance de las comisiones de cada mes.
 */
export function SeguimientoResumen({ seg }: { seg: Seguimiento }) {
  const totales = seg.filas.reduce(
    (a, f) => ({
      comisiones: a.comisiones + f.comisiones,
      acumulado: a.acumulado + f.acumulado,
      pendiente: a.pendiente + f.pendiente,
    }),
    { comisiones: 0, acumulado: 0, pendiente: 0 },
  );
  const ultimo = seg.periodos[seg.periodos.length - 1];
  const gastoUltimo = ultimo ? (seg.totalPorPeriodo.get(ultimo) ?? 0) : 0;
  const enCurso = seg.filas.filter((f) => f.pendiente !== 0).reverse();
  const completas = seg.filas.filter((f) => f.pendiente === 0).reverse();

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Cifra
          titulo="Comisiones causadas"
          valor={totales.comisiones}
          ayuda="Lo que se pagó en comisiones y se va llevando al gasto poco a poco."
        />
        <Cifra
          titulo="Ya llevado al gasto"
          valor={totales.acumulado}
          ayuda={`${formatFraction(totales.comisiones ? totales.acumulado / totales.comisiones : 0, 1)} del total`}
          tono="gasto"
        />
        <Cifra
          titulo="Falta por llevar al gasto"
          valor={totales.pendiente}
          ayuda="Saldo diferido: se reconoce a medida que se reconozca el ingreso."
        />
        <Cifra
          titulo={ultimo ? `Gasto de ${periodoLabel(ultimo)}` : "Gasto del último mes"}
          valor={gastoUltimo}
          ayuda="Suma de todos los meses de comisiones."
        />
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm">Avance por mes de comisiones</CardTitle>
          <CardDescription>
            Las comisiones de cada mes no van al gasto de una vez: se llevan en el mismo
            ritmo en que se reconoce el ingreso de las facturas de ese mes. La barra muestra
            cuánto ya se llevó. Toca un mes para ver el detalle.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {enCurso.length > 0 && (
            <Grupo titulo={`En curso (${enCurso.length})`}>
              {enCurso.map((f) => (
                <FilaCohorte key={f.cohorte} fila={f} periodos={seg.periodos} />
              ))}
            </Grupo>
          )}
          {completas.length > 0 && (
            <Grupo titulo={`Completadas (${completas.length})`}>
              {completas.map((f) => (
                <FilaCohorte key={f.cohorte} fila={f} periodos={seg.periodos} />
              ))}
            </Grupo>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function Cifra({
  titulo,
  valor,
  ayuda,
  tono,
}: {
  titulo: string;
  valor: number;
  ayuda: string;
  tono?: "gasto";
}) {
  return (
    <Card>
      <CardContent className="flex flex-col gap-1 p-4">
        <span className="text-xs text-muted-foreground">{titulo}</span>
        <span
          className={cn(
            "font-mono text-lg font-semibold tabular-nums",
            tono === "gasto" && "text-emerald-700 dark:text-emerald-300",
          )}
        >
          {formatCentavos(valor)}
        </span>
        <span className="text-xs text-muted-foreground">{ayuda}</span>
      </CardContent>
    </Card>
  );
}

function Grupo({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h4 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
        {titulo}
      </h4>
      <ul className="divide-y divide-border rounded-md border border-border">{children}</ul>
    </section>
  );
}

function FilaCohorte({ fila: f, periodos }: { fila: FilaSeguimiento; periodos: string[] }) {
  const [abierto, setAbierto] = useState(false);
  const avance = f.comisiones ? Math.min(1, Math.max(0, f.acumulado / f.comisiones)) : 1;
  const completa = f.pendiente === 0;
  const meses = periodos
    .filter((p) => {
      const c = f.porPeriodo.get(p);
      return c && !(c.cerrada && c.gasto === 0);
    })
    .map((p) => ({ periodo: p, celda: f.porPeriodo.get(p)! }));
  const ultimoMes = meses[meses.length - 1];

  return (
    <li>
      <button
        type="button"
        onClick={() => setAbierto((a) => !a)}
        aria-expanded={abierto}
        className="flex w-full flex-col gap-2 px-4 py-3 text-left hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none"
      >
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <span className="inline-flex items-center gap-2 text-sm font-medium">
            {completa ? (
              <CheckCircle2 className="size-4 text-emerald-600" aria-hidden />
            ) : (
              <Clock className="size-4 text-amber-600" aria-hidden />
            )}
            Comisiones de {periodoLabel(f.cohorte)}
            <span className="font-mono text-xs font-normal text-muted-foreground tabular-nums">
              {formatCentavos(f.comisiones)}
            </span>
          </span>
          <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
            {completa ? "Todo llevado al gasto" : `Faltan ${formatCentavos(f.pendiente)}`}
            <ChevronDown
              className={cn("size-4 transition-transform", abierto && "rotate-180")}
              aria-hidden
            />
          </span>
        </div>
        <div className="flex items-center gap-3">
          <div
            className="h-2 flex-1 overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(avance * 100)}
            aria-label={`Avance de las comisiones de ${periodoLabel(f.cohorte)}`}
          >
            <div
              className="h-full rounded-full bg-emerald-500"
              style={{ width: `${avance * 100}%` }}
            />
          </div>
          <span className="w-14 text-right font-mono text-xs tabular-nums">
            {formatFraction(avance, 1)}
          </span>
        </div>
        <span className="text-xs text-muted-foreground">
          Llevado al gasto: {formatCentavos(f.acumulado)}
          {ultimoMes && ` · último movimiento en ${periodoLabel(ultimoMes.periodo)}`}
        </span>
      </button>

      {abierto && (
        <div className="border-t border-border bg-muted/20 px-4 py-3">
          {meses.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Aún no se ha reconocido ingreso de las facturas de este mes, así que no hay gasto.
            </p>
          ) : (
            <table className="w-full text-xs">
              <thead className="text-muted-foreground">
                <tr>
                  <th className="py-1 text-left font-medium">Mes</th>
                  <th className="py-1 text-right font-medium">Llevado al gasto</th>
                  <th className="py-1 text-right font-medium">Ingreso reconocido</th>
                </tr>
              </thead>
              <tbody className="font-mono tabular-nums">
                {meses.map(({ periodo, celda }) => (
                  <tr key={periodo}>
                    <td className="py-1 font-sans">
                      {periodoCorto(periodo)}
                      {celda.nota && (
                        <span className="ml-2 text-[11px] text-amber-700 dark:text-amber-400">
                          ({NOTA_TEXTO[celda.nota]})
                        </span>
                      )}
                    </td>
                    <td className="py-1 text-right">{formatCentavos(celda.gasto)}</td>
                    <td className="py-1 text-right text-muted-foreground">
                      {formatFraction(celda.pct, 2)} de la facturación
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </li>
  );
}
