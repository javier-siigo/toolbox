"use client";

import { useMemo } from "react";
import { CalendarCheck, CheckCircle2, Copy, Loader2, Plus } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { periodoLabel } from "@/lib/comisiones/calculo";
import type { Recibo, Servicio } from "@/lib/servicios-publicos/schema";
import { cn } from "@/lib/utils";

import { TONO_ALERTA } from "./bits";
import { SiguientePaso, type AccionRecibo } from "./siguiente-paso";

interface Pendiente {
  servicio: Servicio;
  recibo: Recibo | null;
  motivo: string;
}

function motivoDe(recibo: Recibo | null): string {
  if (!recibo) return "Sin recibo en el mes";
  if (recibo.estado === "pendiente_factura") return "Falta la factura";
  return "Factura recibida, falta registrar";
}

/**
 * Recordatorio mensual: servicios marcados como obligatorios que aún no están registrados
 * (o pagados) en el mes. Registrado = estado `registrado` o `pagado`.
 */
export function ObligatoriosPendientes({
  servicios,
  recibos,
  mes,
  mesActual,
  soloLectura,
  onAccion,
  onCrearPendientes,
  creando,
}: {
  servicios: Servicio[];
  recibos: Recibo[];
  /** `YYYY-MM`. */
  mes: string;
  mesActual: string;
  soloLectura: boolean;
  onAccion: (a: AccionRecibo) => void;
  /** Crea los recibos "pendiente de factura" del mes (todos los servicios activos sin recibo). */
  onCrearPendientes: (mes: string) => void;
  creando: boolean;
}) {
  const { obligatorios, pendientes } = useMemo(() => {
    // Un servicio puede tener varios recibos en el mes: se muestra el primero que falte registrar.
    const registrado = (r: Recibo) => r.estado === "registrado" || r.estado === "pagado";
    const delMes = new Map<string, Recibo>();
    for (const r of recibos) {
      if (r.mes !== mes) continue;
      const previo = delMes.get(r.servicio_id);
      if (!previo || (registrado(previo) && !registrado(r))) delMes.set(r.servicio_id, r);
    }
    const obligatorios = servicios
      .filter((s) => s.activo && s.obligatorio)
      .sort((a, b) => a.proveedor.localeCompare(b.proveedor) || a.servicio.localeCompare(b.servicio));
    const pendientes: Pendiente[] = [];
    for (const s of obligatorios) {
      const r = delMes.get(s.id) ?? null;
      if (r && registrado(r)) continue;
      pendientes.push({ servicio: s, recibo: r, motivo: motivoDe(r) });
    }
    return { obligatorios, pendientes };
  }, [servicios, recibos, mes]);

  if (obligatorios.length === 0) return null;

  const total = obligatorios.length;
  const registrados = total - pendientes.length;
  // periodoLabel capitaliza el mes ("Diciembre 2026"); dentro de una frase va en minúscula.
  const periodo = periodoLabel(mes).toLowerCase();

  if (pendientes.length === 0) {
    return (
      <p className="flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-2.5 text-sm">
        <CheckCircle2 className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
        <span>
          <span className="font-semibold">
            {total === 1 ? "El servicio obligatorio" : `Los ${total} servicios obligatorios`} de {periodo}
          </span>{" "}
          <span className="text-muted-foreground">{total === 1 ? "está registrado." : "están registrados."}</span>
        </span>
      </p>
    );
  }

  const vencido = mes < mesActual;
  const tono = TONO_ALERTA[vencido ? "revisar" : "atencion"];
  const sinRecibo = pendientes.filter((p) => !p.recibo).length;

  async function copiar() {
    const lineas = pendientes.map(
      ({ servicio: s, motivo }) =>
        `- ${s.referencia ?? "Sin referencia"} · ${s.proveedor} · ${s.servicio}${s.notas ? ` (${s.notas})` : ""}: ${motivo}`,
    );
    const texto = `Servicios públicos obligatorios sin registrar en ${periodo} (${pendientes.length} de ${total}):\n${lineas.join("\n")}`;
    try {
      await navigator.clipboard.writeText(texto);
      toast.success("Lista copiada");
    } catch {
      toast.error("No se pudo copiar. Selecciona el texto y cópialo a mano.");
    }
  }

  return (
    <section
      aria-labelledby="sp-obligatorios-titulo"
      className="@container flex flex-col gap-3 rounded-lg border border-border bg-card px-4 py-3.5 shadow-sm"
      data-tour="obligatorios"
    >
      <div className="flex flex-col gap-3 @xl:flex-row @xl:items-start @xl:justify-between">
        <div className="flex min-w-0 flex-col gap-1.5">
          <h2 id="sp-obligatorios-titulo" className="flex items-start gap-2 text-sm font-semibold text-balance">
            <CalendarCheck className={cn("mt-0.5 size-4 shrink-0", tono.text)} aria-hidden />
            {vencido
              ? `${pendientes.length} ${pendientes.length === 1 ? "obligatorio quedó" : "obligatorios quedaron"} sin registrar en ${periodo}`
              : `Faltan ${pendientes.length} ${pendientes.length === 1 ? "servicio obligatorio" : "servicios obligatorios"} por registrar en ${periodo}`}
          </h2>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pl-6 text-xs text-muted-foreground">
            <div className="flex gap-0.5" role="img" aria-label={`${registrados} de ${total} registrados`}>
              {obligatorios.map((s, i) => (
                <span
                  key={s.id}
                  className={cn("h-1.5 w-2 rounded-full", i < registrados ? "bg-emerald-500" : "bg-muted-foreground/25")}
                />
              ))}
            </div>
            <span>
              <span className="font-mono tabular-nums text-foreground">
                {registrados} de {total}
              </span>{" "}
              registrados
            </span>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2 pl-6 @xl:pl-0">
          {!soloLectura && sinRecibo > 0 && (
            <Button type="button" variant="outline" size="sm" onClick={() => onCrearPendientes(mes)} disabled={creando}>
              {creando ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
              Crear recibos del mes
            </Button>
          )}
          <Button type="button" variant="outline" size="sm" onClick={copiar}>
            <Copy className="size-3.5" />
            Copiar lista
          </Button>
        </div>
      </div>

      {/* El borde inferior de cada fila hace de separador; el -mb-px esconde el de la última fila. */}
      <div className="overflow-hidden rounded-md border border-border">
        <ul className="-mb-px grid @xl:grid-cols-2 @5xl:grid-cols-3">
          {pendientes.map(({ servicio: s, recibo, motivo }) => (
            <li key={s.id} className="flex min-w-0 items-center gap-3 border-b border-border px-3 py-2">
              <span aria-hidden className={cn("size-2 shrink-0 rounded-full", tono.dot)} />
              <div className="min-w-0 flex-1" title={s.notas ?? undefined}>
                <p className="truncate text-sm">
                  <span className="font-mono font-medium tabular-nums">{s.referencia ?? "Sin referencia"}</span>
                  <span className="text-muted-foreground"> · {s.servicio}</span>
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {s.proveedor} · <span className={tono.text}>{motivo}</span>
                </p>
              </div>
              {!soloLectura && recibo && (
                <SiguientePaso recibo={recibo} onAccion={onAccion} variant="outline" className="h-7 shrink-0 text-xs" />
              )}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
