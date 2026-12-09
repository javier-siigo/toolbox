"use client";

import * as React from "react";
import { ChevronRight, Download, FileSpreadsheet, LoaderCircle, Search, TriangleAlert, X } from "lucide-react";
import { toast } from "sonner";

import { FileDropZone } from "@/components/common/file-upload";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  ESTADO_PARTIDA,
  MOTIVO_SOLO_PLATAFORMA,
  conciliarAnticipos,
  type EstadoPartida,
  type MovimientoNS,
  type PartidaPendiente,
  type RegistroPlataforma,
  type ResultadoConciliacion,
  type TerceroConciliado,
} from "@/lib/anticipos/conciliacion/conciliar";
import { cn } from "@/lib/utils";

const CARD = "flex flex-col rounded-lg border border-border bg-card p-5 shadow-sm h-short:p-4";
const ETIQUETA = "text-[11px] font-semibold uppercase tracking-wide text-muted-foreground";
const MAX_BYTES = 20 * 1024 * 1024;

const fmtEntero = new Intl.NumberFormat("es-CO");
const fmtPesos = new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });
const fmtFecha = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "—");

const TONO: Record<"ok" | "atencion" | "revisar", string> = {
  ok: "border-emerald-200/60 bg-emerald-50 text-emerald-700 dark:border-emerald-900/40 dark:bg-emerald-950/40 dark:text-emerald-300",
  atencion: "border-amber-200/60 bg-amber-50 text-amber-700 dark:border-amber-900/40 dark:bg-amber-950/40 dark:text-amber-300",
  revisar: "border-rose-200/60 bg-rose-50 text-rose-700 dark:border-rose-900/40 dark:bg-rose-950/40 dark:text-rose-300",
};

type Fuente = "plataforma" | "archivo";

interface Libro {
  archivo: File;
  hojaNetsuite: string;
  movimientos: MovimientoNS[];
  hojaPlataforma: string | null;
  plataformaArchivo: RegistroPlataforma[] | null;
}

export function ConciliacionAnticiposPage({ plataforma }: { plataforma: RegistroPlataforma[] }) {
  const [libro, setLibro] = React.useState<Libro | null>(null);
  const [leyendo, setLeyendo] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [fuente, setFuente] = React.useState<Fuente>("plataforma");
  const [dragOver, setDragOver] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);

  async function cargar(file: File) {
    setError(null);
    if (!/\.(xlsx|xls)$/i.test(file.name)) {
      setError("Usa el Excel del reporte de NetSuite (.xlsx o .xls).");
      return;
    }
    if (file.size > MAX_BYTES) {
      setError("El archivo supera 20 MB.");
      return;
    }
    setLeyendo(true);
    try {
      const { leerLibroConciliacion } = await import("@/lib/anticipos/conciliacion/leer");
      const l = leerLibroConciliacion(await file.arrayBuffer());
      setLibro({
        archivo: file,
        hojaNetsuite: l.hojaNetsuite,
        movimientos: l.movimientos,
        hojaPlataforma: l.hojaPlataforma,
        plataformaArchivo: l.plataforma,
      });
      setFuente("plataforma");
    } catch (err) {
      setLibro(null);
      setError(err instanceof Error ? err.message : "No se pudo leer el archivo.");
    } finally {
      setLeyendo(false);
    }
  }

  const registros = fuente === "archivo" && libro?.plataformaArchivo ? libro.plataformaArchivo : plataforma;
  const resultado = React.useMemo(
    () => (libro ? conciliarAnticipos(libro.movimientos, registros) : null),
    [libro, registros],
  );
  const fuenteLabel =
    fuente === "archivo" && libro?.hojaPlataforma
      ? `hoja «${libro.hojaPlataforma}» del archivo`
      : "registros actuales de Gestión de anticipos";

  return (
    <div className="flex flex-col gap-6 h-short:gap-4">
      <header className="flex min-w-0 flex-col gap-2 h-short:gap-1">
        <h1 className="text-base font-semibold tracking-tight text-foreground">Conciliación anticipos a trabajadores 1330</h1>
        <p className="max-w-3xl text-sm text-muted-foreground h-tiny:sr-only">
          Suma débitos y créditos por tercero como la tabla dinámica y, además, descompone cada diferencia en los anticipos
          individuales que siguen abiertos en NetSuite. Cada uno se cruza con su registro de la plataforma por número de RQ,
          no por la primera coincidencia del nombre.
        </p>
      </header>

      <section aria-labelledby="c1330-archivo" className={cn(CARD, "gap-4")}>
        <h2 id="c1330-archivo" className="sr-only">
          Archivo
        </h2>
        <input
          ref={inputRef}
          type="file"
          accept=".xlsx,.xls"
          className="sr-only"
          tabIndex={-1}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void cargar(f);
          }}
        />
        {libro ? (
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex size-9 items-center justify-center rounded-md border border-border bg-background text-muted-foreground" aria-hidden>
              <FileSpreadsheet className="size-4" />
            </span>
            <div className="mr-auto flex min-w-0 flex-col">
              <span className="truncate text-sm font-medium text-foreground">{libro.archivo.name}</span>
              <span className="text-xs text-muted-foreground">
                Hoja «{libro.hojaNetsuite}» · {fmtEntero.format(libro.movimientos.length)} movimientos
              </span>
            </div>
            {libro.plataformaArchivo && (
              <div className="flex min-w-0 flex-col gap-1.5">
                <span id="c1330-fuente" className={ETIQUETA}>
                  Datos de la plataforma
                </span>
                <Select value={fuente} onValueChange={(v) => setFuente(v as Fuente)}>
                  <SelectTrigger aria-labelledby="c1330-fuente" className="w-80">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="plataforma">Registros actuales ({fmtEntero.format(plataforma.length)})</SelectItem>
                    <SelectItem value="archivo">
                      Hoja «{libro.hojaPlataforma}» ({fmtEntero.format(libro.plataformaArchivo.length)})
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
            <Button type="button" variant="outline" onClick={() => inputRef.current?.click()}>
              Cambiar archivo
            </Button>
            <Button type="button" variant="ghost" size="icon" aria-label="Quitar archivo" onClick={() => setLibro(null)}>
              <X className="size-4" aria-hidden />
            </Button>
          </div>
        ) : (
          <FileDropZone
            dragOver={dragOver}
            disabled={leyendo}
            ariaLabel="Subir el reporte de NetSuite de la cuenta 1330"
            hint={
              leyendo
                ? "Leyendo el archivo…"
                : "Reporte de movimientos de la 1330 exportado de NetSuite (.xlsx). Si trae la hoja «Reporte Plataforma», también se puede usar."
            }
            onClick={() => inputRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                inputRef.current?.click();
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const f = e.dataTransfer.files?.[0];
              if (f) void cargar(f);
            }}
          />
        )}
        {error && (
          <p role="alert" className="flex items-start gap-1.5 text-sm text-destructive">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            {error}
          </p>
        )}
        {!libro && !error && (
          <p className="text-xs text-muted-foreground">
            Se cruza con los {fmtEntero.format(plataforma.length)} registros de Gestión y Legalización de Anticipos. El archivo se
            lee en el navegador; no se sube a ningún servidor.
          </p>
        )}
      </section>

      {resultado && libro && <Resultados resultado={resultado} archivo={libro.archivo.name} fuente={fuenteLabel} />}
    </div>
  );
}

type Filtro = EstadoPartida | "errado" | "todos";

function Resultados({ resultado, archivo, fuente }: { resultado: ResultadoConciliacion; archivo: string; fuente: string }) {
  const { totales: t } = resultado;
  const [filtro, setFiltro] = React.useState<Filtro>("todos");
  const [busqueda, setBusqueda] = React.useState("");
  const [abiertos, setAbiertos] = React.useState<Set<string>>(new Set());
  const [descargando, setDescargando] = React.useState(false);

  const coincide = (p: PartidaPendiente) =>
    filtro === "todos" || (filtro === "errado" ? !!p.cruzaCon : p.estado === filtro);
  const q = busqueda.trim().toLowerCase();
  const terceros = resultado.conDiferencia.filter(
    (x) =>
      (filtro === "todos" || x.partidas.some(coincide)) &&
      (!q ||
        x.tercero.toLowerCase().includes(q) ||
        x.partidas.some((p) => p.llave?.includes(q.replace(/\D/g, "") || "~") || p.plataforma?.requerimiento.toLowerCase().includes(q))),
  );
  const explicado = resultado.partidas.reduce((s, p) => s + p.valor, 0);
  const porRevisar = t.partidas - t.porEstado.conciliado.n;

  const alternar = (id: string) =>
    setAbiertos((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const todosAbiertos = terceros.length > 0 && terceros.every((x) => abiertos.has(x.tercero));

  async function descargar() {
    setDescargando(true);
    try {
      const { descargarConciliacionExcel } = await import("@/lib/anticipos/conciliacion/excel");
      await descargarConciliacionExcel({ resultado, archivo, fuentePlataforma: fuente, generado: new Date() });
    } catch {
      toast.error("No se pudo generar el Excel.");
    } finally {
      setDescargando(false);
    }
  }

  const chips: { id: Filtro; label: string; n: number; valor?: number; tono?: "ok" | "atencion" | "revisar" }[] = [
    { id: "todos", label: "Todas", n: t.partidas },
    ...(Object.keys(ESTADO_PARTIDA) as EstadoPartida[]).map((e) => ({
      id: e,
      label: ESTADO_PARTIDA[e].label,
      n: t.porEstado[e].n,
      valor: t.porEstado[e].valor,
      tono: ESTADO_PARTIDA[e].tono,
    })),
    { id: "errado", label: "Tercero errado", n: t.tercerosErrados, tono: "revisar" },
  ];

  return (
    <>
      <section aria-label="Resumen" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi etiqueta="Diferencia NetSuite" valor={fmtPesos.format(t.diferencia)} detalle={`${fmtEntero.format(resultado.conDiferencia.length)} de ${fmtEntero.format(t.terceros)} terceros con saldo`} />
        <Kpi
          etiqueta="Partidas pendientes"
          valor={fmtEntero.format(t.partidas)}
          detalle={Math.abs(explicado - t.diferencia) < 1 ? `explican el 100 % (${fmtPesos.format(explicado)})` : `explican ${fmtPesos.format(explicado)}`}
        />
        <Kpi etiqueta="Conciliadas con plataforma" valor={fmtEntero.format(t.porEstado.conciliado.n)} detalle={fmtPesos.format(t.porEstado.conciliado.valor)} tono="ok" />
        <Kpi
          etiqueta="Por revisar"
          valor={fmtEntero.format(porRevisar)}
          detalle={`+ ${fmtEntero.format(t.soloPlataforma)} pendientes solo en plataforma`}
          tono={porRevisar > 0 ? "revisar" : undefined}
        />
      </section>

      <section aria-labelledby="c1330-terceros" className={cn(CARD, "gap-0 p-0 h-short:p-0")}>
        <div className="flex flex-wrap items-center gap-3 border-b border-border px-5 py-4">
          <div className="mr-auto flex min-w-0 flex-col">
            <h2 id="c1330-terceros" className="text-base font-semibold tracking-tight text-foreground">
              Terceros con diferencia y sus partidas
            </h2>
            <p className="text-xs text-muted-foreground">Plataforma: {fuente}</p>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input
              type="search"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Tercero, cédula o RQ"
              aria-label="Buscar tercero o RQ"
              className="pl-8"
            />
          </div>
          <Button type="button" onClick={descargar} disabled={descargando}>
            {descargando ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <Download className="size-4" aria-hidden />}
            Descargar Excel
          </Button>
        </div>

        <div className="flex flex-wrap gap-1.5 border-b border-border px-5 py-3" role="group" aria-label="Filtrar por estado">
          {chips.map((c) => (
            <button
              key={c.id}
              type="button"
              aria-pressed={filtro === c.id}
              onClick={() => setFiltro(c.id)}
              title={c.id in ESTADO_PARTIDA ? ESTADO_PARTIDA[c.id as EstadoPartida].descripcion : undefined}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                filtro === c.id ? "border-primary bg-primary/10 text-foreground ring-1 ring-primary/30" : "border-border text-muted-foreground hover:bg-muted/50",
                c.n === 0 && filtro !== c.id && "opacity-60",
              )}
            >
              {c.tono && <span className={cn("size-2 rounded-full border", TONO[c.tono])} aria-hidden />}
              {c.label}
              <span className="font-mono tabular-nums text-foreground">{fmtEntero.format(c.n)}</span>
              {c.valor !== undefined && c.n > 0 && <span className="font-mono tabular-nums">{fmtPesos.format(c.valor)}</span>}
            </button>
          ))}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="border-b border-border text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                <th className="w-8 px-3 py-2">
                  <button
                    type="button"
                    aria-label={todosAbiertos ? "Contraer todos" : "Expandir todos"}
                    className="flex size-5 items-center justify-center rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => setAbiertos(todosAbiertos ? new Set() : new Set(terceros.map((x) => x.tercero)))}
                  >
                    <ChevronRight className={cn("size-4 transition-transform", todosAbiertos && "rotate-90")} aria-hidden />
                  </button>
                </th>
                <th className="px-3 py-2">Tercero</th>
                <th className="px-3 py-2 text-right">Débito</th>
                <th className="px-3 py-2 text-right">Crédito</th>
                <th className="px-3 py-2 text-right">Diferencia</th>
                <th className="px-5 py-2">Partidas</th>
              </tr>
            </thead>
            <tbody>
              {terceros.map((x) => (
                <FilaTercero key={x.tercero} t={x} abierto={abiertos.has(x.tercero)} onToggle={() => alternar(x.tercero)} coincide={coincide} />
              ))}
              {terceros.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-5 py-10 text-center text-sm text-muted-foreground">
                    {resultado.conDiferencia.length === 0 ? "Todos los terceros cuadran: no hay diferencias." : "Nada coincide con el filtro."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {resultado.soloPlataforma.length > 0 && <SoloPlataforma resultado={resultado} />}
    </>
  );
}

function FilaTercero({
  t,
  abierto,
  onToggle,
  coincide,
}: {
  t: TerceroConciliado;
  abierto: boolean;
  onToggle: () => void;
  coincide: (p: PartidaPendiente) => boolean;
}) {
  const peor = t.partidas.reduce<"ok" | "atencion" | "revisar">((acc, p) => {
    const tono = p.cruzaCon ? "revisar" : ESTADO_PARTIDA[p.estado].tono;
    return tono === "revisar" || acc === "revisar" ? "revisar" : tono === "atencion" || acc === "atencion" ? "atencion" : "ok";
  }, "ok");
  return (
    <>
      <tr className="cursor-pointer border-b border-border/60 hover:bg-muted/40" onClick={onToggle}>
        <td className="px-3 py-2">
          <button
            type="button"
            aria-expanded={abierto}
            aria-label={`${abierto ? "Ocultar" : "Ver"} partidas de ${t.nombre}`}
            className="flex size-5 items-center justify-center rounded text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={(e) => {
              e.stopPropagation();
              onToggle();
            }}
          >
            <ChevronRight className={cn("size-4 transition-transform", abierto && "rotate-90")} aria-hidden />
          </button>
        </td>
        <td className="w-2/5 min-w-56 max-w-0 px-3 py-2">
          <span className="block truncate font-medium text-foreground" title={t.tercero}>
            {t.nombre || t.tercero}
          </span>
          {t.nit && <span className="font-mono text-xs tabular-nums text-muted-foreground">{t.nit}</span>}
        </td>
        <td className="px-3 py-2 text-right font-mono tabular-nums text-muted-foreground">{fmtPesos.format(t.debito)}</td>
        <td className="px-3 py-2 text-right font-mono tabular-nums text-muted-foreground">{fmtPesos.format(t.credito)}</td>
        <td className={cn("px-3 py-2 text-right font-mono font-medium tabular-nums", t.diferencia < 0 ? "text-rose-700 dark:text-rose-400" : "text-foreground")}>
          {fmtPesos.format(t.diferencia)}
        </td>
        <td className="px-5 py-2">
          <span className={cn("inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs tabular-nums", TONO[peor])}>
            {t.partidas.length} {t.partidas.length === 1 ? "partida" : "partidas"}
          </span>
        </td>
      </tr>
      {abierto && (
        <tr className="border-b border-border/60 bg-muted/30">
          <td />
          <td colSpan={5} className="px-3 pb-3 pt-1">
            <ul className="flex flex-col gap-2">
              {t.partidas.filter(coincide).map((p) => (
                <Partida key={p.id} p={p} />
              ))}
            </ul>
          </td>
        </tr>
      )}
    </>
  );
}

function Partida({ p }: { p: PartidaPendiente }) {
  const [verMovs, setVerMovs] = React.useState(false);
  const e = ESTADO_PARTIDA[p.estado];
  const pl = p.plataforma;
  return (
    <li className="rounded-md border border-border bg-card px-3 py-2.5 text-xs">
      <div className="flex flex-wrap items-start gap-x-4 gap-y-1">
        <div className="flex min-w-0 flex-1 basis-72 flex-col gap-0.5">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm font-medium tabular-nums text-foreground">{p.llave ? `RQ ${p.llave}` : "Sin RQ"}</span>
            <span className={cn("rounded-md border px-1.5 py-px", TONO[e.tono])} title={e.descripcion}>
              {e.label}
            </span>
            {p.cruzaCon && (
              <span className={cn("rounded-md border px-1.5 py-px", TONO.revisar)} title="El mismo valor con signo contrario está en otro tercero">
                Cruza con {p.cruzaCon.tercero}
              </span>
            )}
          </span>
          <span className="truncate text-muted-foreground" title={p.descripcion}>
            {p.documento} · {fmtFecha(p.fecha)} · {p.descripcion}
          </span>
        </div>
        <div className="flex flex-col items-end">
          <span className={ETIQUETA}>NetSuite</span>
          <span className={cn("font-mono text-sm tabular-nums", p.valor < 0 ? "text-rose-700 dark:text-rose-400" : "text-foreground")}>{fmtPesos.format(p.valor)}</span>
        </div>
        <div className="flex flex-col items-end">
          <span className={ETIQUETA}>Plataforma</span>
          <span className="font-mono text-sm tabular-nums text-foreground">{pl ? (pl.valor != null ? fmtPesos.format(pl.valor) : "Sin valor") : "—"}</span>
        </div>
      </div>

      {pl && (
        <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 border-t border-border/60 pt-2 sm:grid-cols-4">
          <Dato label={`Registro${p.cruce === "rq" ? "" : p.cruce === "documento" ? " (por documento)" : " (por valor)"}`} valor={`${pl.nombre} · RQ ${pl.requerimiento}`} />
          <Dato label="Falta" valor={pl.falta} />
          <Dato label="Observación 1" valor={pl.observacion1} />
          <Dato label="Observación 2" valor={pl.observacion2 || "—"} />
          <Dato label="Fecha final" valor={fmtFecha(pl.fechaFinal)} />
          <Dato label="Seguimiento" valor={`${pl.seguimiento}${pl.diasVencido ? ` · ${pl.diasVencido} días` : ""}`} />
          {pl.excolaborador && <Dato label="Excolaborador" valor="Sí" />}
        </dl>
      )}

      {p.advertencias.length > 0 && (
        <ul className="mt-2 flex flex-col gap-0.5 text-amber-700 dark:text-amber-300">
          {p.advertencias.map((a) => (
            <li key={a} className="flex items-start gap-1.5">
              <TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden />
              {a}
            </li>
          ))}
        </ul>
      )}

      <button
        type="button"
        className="mt-2 text-muted-foreground underline-offset-2 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-expanded={verMovs}
        onClick={() => setVerMovs((v) => !v)}
      >
        {verMovs ? "Ocultar" : "Ver"} {p.movimientos.length} {p.movimientos.length === 1 ? "movimiento" : "movimientos"} en NetSuite
      </button>
      {verMovs && (
        <table className="mt-1.5 w-full">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th className="py-1 pr-3 font-medium">Fecha</th>
              <th className="py-1 pr-3 font-medium">Documento</th>
              <th className="py-1 pr-3 font-medium">Nota</th>
              <th className="py-1 pr-1 text-right font-medium">Valor</th>
            </tr>
          </thead>
          <tbody>
            {p.movimientos.map((a, i) => (
              <tr key={`${a.mov.fila}-${i}`} className="border-t border-border/50">
                <td className="py-1 pr-3 tabular-nums">{fmtFecha(a.mov.fecha)}</td>
                <td className="whitespace-nowrap py-1 pr-3 font-mono">
                  {a.mov.tipo} {a.mov.numero}
                </td>
                <td className="max-w-0 truncate py-1 pr-3" title={a.mov.nota || a.mov.notaPrincipal}>
                  {a.mov.nota || a.mov.notaPrincipal}
                </td>
                <td className={cn("py-1 pr-1 text-right font-mono tabular-nums", a.valor < 0 && "text-rose-700 dark:text-rose-400")}>{fmtPesos.format(a.valor)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </li>
  );
}

function Dato({ label, valor }: { label: string; valor: string }) {
  return (
    <div className="flex min-w-0 flex-col">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="truncate text-foreground" title={valor}>
        {valor}
      </dd>
    </div>
  );
}

function SoloPlataforma({ resultado }: { resultado: ResultadoConciliacion }) {
  return (
    <section aria-labelledby="c1330-solo" className={cn(CARD, "gap-0 p-0 h-short:p-0")}>
      <div className="flex flex-col border-b border-border px-5 py-4">
        <h2 id="c1330-solo" className="text-base font-semibold tracking-tight text-foreground">
          Pendientes en la plataforma sin saldo en NetSuite
        </h2>
        <p className="text-xs text-muted-foreground">
          Registros sin legalizar en la plataforma que no explican ninguna partida abierta. Si ya se legalizaron en NetSuite, basta
          con marcarlos como legalizados en Gestión de anticipos.
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr className="border-b border-border text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              <th className="px-5 py-2">Colaborador</th>
              <th className="px-3 py-2">RQ</th>
              <th className="px-3 py-2 text-right">Valor</th>
              <th className="px-3 py-2">Falta</th>
              <th className="px-5 py-2">En NetSuite</th>
            </tr>
          </thead>
          <tbody>
            {resultado.soloPlataforma.map((s, i) => (
              <tr key={`${s.registro.id || s.registro.nombre}-${s.registro.requerimiento}-${i}`} className="border-b border-border/60">
                <td className="max-w-0 truncate px-5 py-2 font-medium text-foreground" title={s.registro.nombre}>
                  {s.registro.nombre}
                </td>
                <td className="px-3 py-2 font-mono text-xs tabular-nums">{s.registro.requerimiento}</td>
                <td className="px-3 py-2 text-right font-mono tabular-nums">{s.registro.valor != null ? fmtPesos.format(s.registro.valor) : "—"}</td>
                <td className="px-3 py-2 text-muted-foreground">{s.registro.falta}</td>
                <td className="px-5 py-2">
                  <span className={cn("mr-2 rounded-md border px-1.5 py-px text-xs", s.motivo === "legalizado_en_netsuite" ? TONO.atencion : TONO.revisar)}>
                    {MOTIVO_SOLO_PLATAFORMA[s.motivo]}
                  </span>
                  <span className="text-xs text-muted-foreground">{s.detalle.replace(/^Legalizado en NetSuite con /, "")}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Kpi({ etiqueta, valor, detalle, tono }: { etiqueta: string; valor: string; detalle: string; tono?: "ok" | "revisar" }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-lg border border-border bg-card px-4 py-3 shadow-sm">
      <p className={ETIQUETA}>{etiqueta}</p>
      <p
        className={cn(
          "truncate font-mono text-lg font-semibold tabular-nums",
          tono === "ok" ? "text-emerald-700 dark:text-emerald-400" : tono === "revisar" ? "text-rose-700 dark:text-rose-400" : "text-foreground",
        )}
        title={valor}
      >
        {valor}
      </p>
      <p className="truncate text-xs text-muted-foreground" title={detalle}>
        {detalle}
      </p>
    </div>
  );
}
