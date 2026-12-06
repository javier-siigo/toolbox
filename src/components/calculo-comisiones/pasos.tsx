"use client";

import { ArrowLeft, ArrowRight, Check } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { TONO_GRUPO, type TonoGrupo } from "./grupo";

export type NumeroPaso = 1 | 2 | 3 | 4;
export type EstadoPaso = "hecho" | "actual" | "pendiente";

export interface PasoInfo {
  n: NumeroPaso;
  titulo: string;
  /** Qué hace el paso, en una línea. */
  funcion: string;
  estado: EstadoPaso;
  /** Lo que ya tiene o lo que le falta; se lee en la banda. */
  resumen: string;
}

/**
 * La banda del cierre: los cuatro pasos en orden, con su estado, y la única
 * acción que sigue. Es la navegación del módulo y se queda fija bajo la barra
 * superior mientras se trabaja en un paso.
 */
export function PasosBand({
  pasos,
  activo,
  onSelect,
  accion,
}: {
  pasos: PasoInfo[];
  activo: NumeroPaso;
  onSelect: (n: NumeroPaso) => void;
  /** La acción que sigue (un solo botón). */
  accion?: React.ReactNode;
}) {
  const hechos = pasos.filter((p) => p.estado === "hecho").length;
  return (
    <div className="z-20 -mx-1 bg-background px-1 pb-3 pt-1 lg:sticky lg:top-14 lg:pt-3">
      <nav
        aria-label="Pasos del cierre"
        className="flex flex-col gap-1.5 rounded-lg bg-[#1F2733] p-1.5 text-white shadow-md ring-1 ring-white/10 lg:flex-row lg:items-center"
      >
        <ol className="grid min-w-0 flex-1 grid-cols-1 gap-1 sm:grid-cols-2 lg:grid-cols-4">
          {pasos.map((p) => {
            const seleccionado = p.n === activo;
            return (
              <li key={p.n} className="min-w-0">
                <button
                  type="button"
                  data-tour={`paso-${p.n}`}
                  aria-current={seleccionado ? "step" : undefined}
                  onClick={() => onSelect(p.n)}
                  className={cn(
                    "flex w-full min-w-0 items-center gap-3 rounded-md px-3 py-2.5 text-left transition-colors",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
                    seleccionado ? "bg-white/[0.12] ring-1 ring-white/20" : "hover:bg-white/[0.06]",
                  )}
                >
                  <CirculoPaso n={p.n} estado={p.estado} />
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate text-sm font-semibold leading-snug">{p.titulo}</span>
                    <span
                      className={cn(
                        "truncate text-xs leading-snug",
                        p.estado === "actual" ? "text-amber-200" : "text-white/70",
                      )}
                    >
                      {p.resumen}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
        <div className="flex items-center justify-between gap-3 border-t border-white/10 px-2 pb-1 pt-2 lg:justify-end lg:border-l lg:border-t-0 lg:py-0 lg:pl-3">
          <span className="whitespace-nowrap font-mono text-xs tabular-nums text-white/70">
            {hechos} de {pasos.length}
          </span>
          {accion}
        </div>
      </nav>
    </div>
  );
}

function CirculoPaso({ n, estado }: { n: number; estado: EstadoPaso }) {
  return (
    <span
      aria-label={estado === "hecho" ? "Completo" : estado === "actual" ? "Siguiente" : "Pendiente"}
      className={cn(
        "flex size-7 shrink-0 items-center justify-center rounded-full font-mono text-xs font-semibold",
        estado === "hecho" && "bg-emerald-400 text-emerald-950",
        estado === "actual" && "bg-amber-400 text-amber-950",
        estado === "pendiente" && "bg-white/15 text-white/80",
      )}
    >
      {estado === "hecho" ? <Check className="size-3.5" strokeWidth={3} /> : n}
    </span>
  );
}

/** El paso abierto: su título, qué hace, sus bloques y cómo seguir. */
export function PasoSeccion({
  paso,
  aside,
  anterior,
  siguiente,
  onIr,
  children,
}: {
  paso: PasoInfo;
  aside?: React.ReactNode;
  anterior?: PasoInfo;
  siguiente?: PasoInfo;
  onIr: (n: NumeroPaso) => void;
  children: React.ReactNode;
}) {
  return (
    <section
      id={`paso-${paso.n}`}
      aria-labelledby={`paso-${paso.n}-titulo`}
      className="flex scroll-mt-40 flex-col gap-4"
    >
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2 pt-1">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 id={`paso-${paso.n}-titulo`} className="text-base font-semibold tracking-tight">
            {paso.n}. {paso.titulo}
          </h2>
          <p className="max-w-2xl text-pretty text-sm text-muted-foreground">{paso.funcion}</p>
        </div>
        {aside}
      </header>

      {children}

      {(anterior || siguiente) && (
        <nav
          aria-label="Cambiar de paso"
          className="flex items-center justify-between gap-3 border-t border-border pt-4"
        >
          {anterior ? (
            <Button variant="ghost" onClick={() => onIr(anterior.n)}>
              <ArrowLeft className="size-4" />
              {anterior.titulo}
            </Button>
          ) : (
            <span />
          )}
          {siguiente && (
            <Button variant={siguiente.estado === "hecho" ? "outline" : "default"} onClick={() => onIr(siguiente.n)}>
              Continuar: {siguiente.titulo}
              <ArrowRight className="size-4" />
            </Button>
          )}
        </nav>
      )}
    </section>
  );
}

/** Un bloque de trabajo dentro de un paso. */
export function Bloque({
  titulo,
  tono,
  descripcion,
  accion,
  className,
  children,
  ...rest
}: {
  titulo: React.ReactNode;
  /** Ingreso o gasto: un punto del color de la categoría junto al título. */
  tono?: TonoGrupo;
  descripcion?: React.ReactNode;
  accion?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
} & Omit<React.HTMLAttributes<HTMLElement>, "title">) {
  return (
    <section
      {...rest}
      className={cn("flex min-w-0 flex-col gap-4 rounded-lg border border-border bg-card p-5 shadow-sm", className)}
    >
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h3 className="inline-flex items-center gap-1.5 text-sm font-semibold">
            {tono && <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", TONO_GRUPO[tono].dot)} />}
            {titulo}
          </h3>
          {descripcion && (
            <p className="max-w-prose text-pretty text-sm text-muted-foreground">{descripcion}</p>
          )}
        </div>
        {accion}
      </div>
      {children}
    </section>
  );
}

/** Mensaje de un bloque que aún no tiene con qué mostrarse. */
export function BloqueVacio({
  children,
  accion,
}: {
  children: React.ReactNode;
  accion?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-md border border-dashed border-border px-4 py-5 text-sm text-muted-foreground">
      <p className="text-pretty">{children}</p>
      {accion}
    </div>
  );
}
