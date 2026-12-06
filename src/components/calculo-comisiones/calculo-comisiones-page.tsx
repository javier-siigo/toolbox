"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Circle,
  Download,
  History,
  Loader2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";

import { ComoUsar } from "@/components/tour/como-usar";
import { Button } from "@/components/ui/button";
import { SoloLectura } from "@/components/common/solo-lectura";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import {
  actualizarConcepto,
  crearConcepto,
  eliminarCierre,
  guardarBase,
  guardarCierre,
  guardarValores,
  type ComisionesData,
} from "@/lib/comisiones/actions";
import {
  aCentavos,
  aPesos,
  calcularCierre,
  calcularSeguimiento,
  cohortesTerminadas,
  periodoLabel,
  shiftPeriodo,
  type DatosComisiones,
} from "@/lib/comisiones/calculo";
import { construirControles } from "@/lib/comisiones/controles";
import {
  PREFIJOS_COMISION,
  type BasePeriodo,
  type CierreGuardado,
  type Concepto,
  type Control,
  type GastoRegistrado,
  type PrefijoComision,
  type Reconocimiento,
  type ValorPeriodo,
} from "@/lib/comisiones/types";

import { construirAvance } from "./avance";
import { BasePanel, type BaseMes } from "./base-panel";
import { ConceptosPanel } from "./conceptos-panel";
import { DocumentosTable } from "./documentos-table";
import { formatCentavos, formatCompacto, formatNumber, formatPesos } from "./format";
import { Termino } from "./glosario";
import {
  Bloque,
  BloqueVacio,
  PasoSeccion,
  PasosBand,
  type EstadoPaso,
  type NumeroPaso,
  type PasoInfo,
} from "./pasos";
import { PeriodoPicker } from "./periodo-picker";
import { RevisionPanel, type VistaDetalle } from "./revision-panel";
import { InformePanel } from "./informe-panel";
import { ResultadoCard } from "./resultado-card";
import { SeguimientoTab } from "./seguimiento-tab";
import {
  AvanceResumen,
  AvanceTable,
  DistribucionTable,
  EjemploCalculo,
  FiltroFacturacion,
  IngresoCohortesTable,
  LecturaResumen,
} from "./tablas-paso";
import { construirTareas, type DatoMes, type DestinoTarea } from "./tareas";
import { TOUR_COMISIONES } from "./tour";
import { useInformeDiferido } from "./use-informe-diferido";

interface CalculoComisionesPageClientProps {
  data: ComisionesData;
  periodoInicial: string;
  periodoMax: string;
  /** Error al cargar desde Supabase; la lectura del informe sigue funcionando. */
  errorDatos?: string | null;
  /** Nivel `ver`: consulta, carga el informe y exporta, pero no guarda nada. */
  soloLectura?: boolean;
}

function valoresDe(valores: ValorPeriodo[], periodo: string): Map<string, number> {
  const m = new Map<string, number>();
  for (const v of valores) if (v.periodo === periodo) m.set(v.conceptoId, v.valor);
  return m;
}

function setValor(
  valores: ValorPeriodo[],
  periodo: string,
  conceptoId: string,
  valor: number,
): ValorPeriodo[] {
  const rest = valores.filter((v) => !(v.periodo === periodo && v.conceptoId === conceptoId));
  return [...rest, { periodo, conceptoId, valor }];
}

function baseDe(bases: BasePeriodo[], periodo: string): BaseMes {
  const out: BaseMes = {
    F94: { facturas: 0, notasCredito: 0 },
    F93: { facturas: 0, notasCredito: 0 },
  };
  for (const b of bases) {
    if (b.periodo === periodo) out[b.prefijo] = { facturas: b.facturas, notasCredito: b.notasCredito };
  }
  return out;
}

export function CalculoComisionesPageClient({
  data,
  periodoInicial,
  periodoMax,
  errorDatos = null,
  soloLectura = false,
}: CalculoComisionesPageClientProps) {
  const [conceptos, setConceptos] = useState<Concepto[]>(data.conceptos);
  const [valores, setValores] = useState<ValorPeriodo[]>(data.valores);
  const [bases, setBases] = useState<BasePeriodo[]>(data.bases);
  const [reconocimientos, setReconocimientos] = useState<Reconocimiento[]>(data.reconocimientos);
  const [registrados, setRegistrados] = useState<GastoRegistrado[]>(data.registrados);
  const [cierres, setCierres] = useState<CierreGuardado[]>(data.cierres);

  // Las server actions revalidan la ruta: sincroniza con los datos frescos.
  useEffect(() => {
    setConceptos(data.conceptos);
    setValores(data.valores);
    setBases(data.bases);
    setReconocimientos(data.reconocimientos);
    setRegistrados(data.registrados);
    setCierres(data.cierres);
  }, [data]);

  const [tab, setTab] = useState<"cierre" | "seguimiento">("cierre");
  const [periodo, setPeriodo] = useState(periodoInicial);
  const [guardando, setGuardando] = useState(false);
  const [exportando, setExportando] = useState(false);
  const { state: lectura, leer, limpiar, exportar } = useInformeDiferido();
  const archivo = lectura.estado === "listo" ? lectura.resultado : null;

  // Soltar el Excel en cualquier parte de la página, en cualquier estado.
  const [arrastrando, setArrastrando] = useState(false);
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files");
    const onEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth += 1;
      setArrastrando(true);
    };
    const onOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    };
    const onLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setArrastrando(false);
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = 0;
      setArrastrando(false);
      // La zona de la tarjeta "Informe diferido" ya lo procesó.
      if (e.defaultPrevented) return;
      e.preventDefault();
      const file = e.dataTransfer?.files?.[0];
      if (!file) return;
      if (!file.name.toLowerCase().endsWith(".xlsx")) {
        toast.error("El informe debe ser un archivo .xlsx.");
        return;
      }
      setTab("cierre");
      leer(file);
    };
    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragover", onOver);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, [leer]);

  // Si el archivo es de otro mes, se cambia al periodo del archivo.
  const ajustadoRef = useRef<object | null>(null);
  useEffect(() => {
    if (!archivo || ajustadoRef.current === archivo) return;
    ajustadoRef.current = archivo;
    const detectado = archivo.periodoDetectado;
    if (detectado && detectado !== periodo && detectado <= periodoMax) {
      setPeriodo(detectado);
      toast.info(`El informe es de ${periodoLabel(detectado)}; se cambió el periodo.`);
    }
  }, [archivo, periodo, periodoMax]);

  // Facturación F93/F94 del mes: sale del informe (columna TOTAL de las
  // facturas y notas crédito cuya FECHAFACTURA es del mes) y se guarda sola.
  const facturacionInforme = useMemo<BasePeriodo[] | null>(() => {
    if (!archivo || archivo.periodoDetectado !== periodo) return null;
    const out = PREFIJOS_COMISION.map((prefijo) => {
      const i = archivo.ingresos.find((x) => x.cohorte === periodo && x.prefijo === prefijo);
      return {
        periodo,
        prefijo,
        facturas: i?.totalFacturas ?? 0,
        notasCredito: i?.totalNotasCredito ?? 0,
      };
    });
    return out.some((b) => b.facturas !== 0) ? out : null;
  }, [archivo, periodo]);

  const baseAplicadaRef = useRef<object | null>(null);
  useEffect(() => {
    if (!facturacionInforme || soloLectura || baseAplicadaRef.current === facturacionInforme) return;
    baseAplicadaRef.current = facturacionInforme;
    const actual = baseDe(bases, periodo);
    const cambian = facturacionInforme.filter(
      (b) =>
        aCentavos(b.facturas) !== aCentavos(actual[b.prefijo].facturas) ||
        aCentavos(b.notasCredito) !== aCentavos(actual[b.prefijo].notasCredito),
    );
    if (cambian.length === 0) return;
    setBases((bs) => [
      ...bs.filter((b) => !(b.periodo === periodo && cambian.some((c) => c.prefijo === b.prefijo))),
      ...cambian,
    ]);
    void Promise.all(cambian.map((b) => guardarBase(b))).then((rs) => {
      const fallo = rs.find((r) => !r.ok);
      if (fallo && !fallo.ok) toast.error(fallo.error);
      else toast.success(`Facturación F93/F94 de ${periodoLabel(periodo)} tomada del informe diferido`);
    });
  }, [facturacionInforme, soloLectura, bases, periodo]);

  const datos = useMemo<DatosComisiones>(
    () => ({ conceptos, valores, bases, reconocimientos, registrados }),
    [conceptos, valores, bases, reconocimientos, registrados],
  );

  const valoresPeriodo = useMemo(() => valoresDe(valores, periodo), [valores, periodo]);
  const valoresAnterior = useMemo(
    () => valoresDe(valores, shiftPeriodo(periodo, -1)),
    [valores, periodo],
  );
  const pool = [...valoresPeriodo.values()].reduce((a, v) => a + v, 0);
  const baseMes = useMemo(() => baseDe(bases, periodo), [bases, periodo]);

  const guardado = cierres.find((c) => c.periodo === periodo) ?? null;
  const tieneRegistro = useMemo(
    () => reconocimientos.some((r) => r.periodo === periodo),
    [reconocimientos, periodo],
  );

  const cierre = useMemo(() => {
    if (archivo) return calcularCierre(datos, { periodo, ingresosArchivo: archivo.ingresos });
    if (tieneRegistro) return calcularCierre(datos, { periodo, ingresosArchivo: null });
    return null;
  }, [archivo, tieneRegistro, datos, periodo]);

  const controles = useMemo<Control[]>(() => {
    if (!cierre) return [];
    const base = construirControles(cierre, archivo);
    // El cierre guardado ya no coincide con los datos actuales (p. ej. se
    // corrigió una comisión después de guardar): hay que registrar la diferencia.
    if (guardado && !archivo) {
      const dif = cierre.gastoMes - aCentavos(guardado.gastoMes);
      if (dif !== 0) {
        base.unshift({
          id: "diferencia-guardado",
          titulo: "Diferencia con el cierre guardado",
          detalle: `Con los datos actuales el gasto del mes es ${formatCentavos(cierre.gastoMes)}; el cierre guardado registró ${formatCentavos(aCentavos(guardado.gastoMes))}. Diferencia a registrar: ${formatCentavos(dif)}.`,
          estado: "warning",
        });
      }
    }
    return base;
  }, [cierre, archivo, guardado]);

  const sinGuardar =
    !!archivo &&
    !!cierre &&
    (!guardado ||
      guardado.archivoNombre !== archivo.archivoNombre ||
      aCentavos(guardado.gastoMes) !== cierre.gastoMes ||
      aCentavos(guardado.diferidoNuevo) !== cierre.diferidoNuevo ||
      aCentavos(guardado.saldoDiferido) !== cierre.saldoDiferido);

  // --- Conceptos -----------------------------------------------------------

  const onValor = async (conceptoId: string, valor: number) => {
    const prev = valores;
    setValores((vs) => setValor(vs, periodo, conceptoId, valor));
    const res = await guardarValores(periodo, [{ conceptoId, valor }]);
    if (!res.ok) {
      setValores(prev);
      toast.error(res.error);
    }
  };

  const onCopiarAnterior = async () => {
    const items = conceptos
      .filter((c) => c.activo && valoresAnterior.has(c.id))
      .map((c) => ({ conceptoId: c.id, valor: valoresAnterior.get(c.id) ?? 0 }));
    const prev = valores;
    setValores((vs) => items.reduce((acc, i) => setValor(acc, periodo, i.conceptoId, i.valor), vs));
    const res = await guardarValores(periodo, items);
    if (!res.ok) {
      setValores(prev);
      toast.error(res.error);
    } else {
      toast.success(`Valores copiados de ${periodoLabel(shiftPeriodo(periodo, -1))}`);
    }
  };

  const onCrear = async (nombre: string) => {
    const res = await crearConcepto(nombre);
    if (!res.ok) {
      toast.error(res.error);
      return false;
    }
    setConceptos((cs) => [...cs, res.data]);
    return true;
  };

  const patchConcepto = async (
    id: string,
    patch: { nombre?: string; activo?: boolean; cuenta?: string | null },
  ) => {
    const prev = conceptos;
    setConceptos((cs) => cs.map((c) => (c.id === id ? { ...c, ...patch } : c)));
    const res = await actualizarConcepto(id, patch);
    if (!res.ok) {
      setConceptos(prev);
      toast.error(res.error);
    }
  };

  // --- Facturación ---------------------------------------------------------

  const onBase = async (
    prefijo: PrefijoComision,
    campo: "facturas" | "notasCredito",
    valor: number,
  ) => {
    const actual = baseMes[prefijo];
    const nueva: BasePeriodo = { periodo, prefijo, ...actual, [campo]: valor };
    const prev = bases;
    setBases((bs) => [
      ...bs.filter((b) => !(b.periodo === periodo && b.prefijo === prefijo)),
      nueva,
    ]);
    const res = await guardarBase(nueva);
    if (!res.ok) {
      setBases(prev);
      toast.error(res.error);
    }
  };

  // --- Cierre --------------------------------------------------------------

  const onGuardar = async () => {
    if (!cierre || !archivo) return;
    const bloqueante = controles.find((c) => c.estado === "error");
    if (bloqueante) {
      toast.error(`${bloqueante.titulo}: ${bloqueante.detalle}`);
      return;
    }
    setGuardando(true);
    const recon = archivo.ingresos
      .filter((i) => i.cohorte <= periodo)
      .map((i) => ({
        cohorte: i.cohorte,
        prefijo: i.prefijo,
        ingreso: i.ingreso,
        pendienteIngreso: i.pendiente,
      }));
    // Cohortes que ya no vienen en el informe: se guardan terminadas (ingreso
    // 0, nada por diferir) para que los meses siguientes respeten el cierre.
    for (const cohorte of cohortesTerminadas(datos, { periodo, ingresosArchivo: archivo.ingresos })) {
      recon.push({ cohorte, prefijo: "F94", ingreso: 0, pendienteIngreso: 0 });
    }
    const res = await guardarCierre({
      periodo,
      archivoNombre: archivo.archivoNombre,
      archivoTamano: archivo.archivoTamano,
      reconocimientos: recon,
      gastoMes: aPesos(cierre.gastoMes),
      diferidoNuevo: aPesos(cierre.diferidoNuevo),
      saldoDiferido: aPesos(cierre.saldoDiferido),
      asientos: cierre.asientos,
      controles,
    });
    setGuardando(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    const createdAt = new Date().toISOString();
    setReconocimientos((rs) => [
      ...rs.filter((r) => r.periodo !== periodo),
      ...recon.map((r) => ({ ...r, periodo, fuente: "informe" as const })),
    ]);
    setCierres((cs) =>
      [
        {
          id: guardado?.id ?? `local-${periodo}`,
          periodo,
          archivoNombre: archivo.archivoNombre,
          archivoTamano: archivo.archivoTamano,
          gastoMes: aPesos(cierre.gastoMes),
          diferidoNuevo: aPesos(cierre.diferidoNuevo),
          saldoDiferido: aPesos(cierre.saldoDiferido),
          asientos: cierre.asientos,
          controles,
          createdAt,
        },
        ...cs.filter((c) => c.periodo !== periodo),
      ].sort((a, b) => b.periodo.localeCompare(a.periodo)),
    );
    toast.success(`Cierre de ${periodoLabel(periodo)} guardado`);
  };

  const onExportar = async () => {
    if (!cierre) return;
    setExportando(true);
    try {
      const buffer = archivo
        ? await exportar({ cierre, controles })
        : await import("@/lib/comisiones/exportar").then((m) =>
            m.construirExcel(null, { cierre, controles }),
          );
      const url = URL.createObjectURL(
        new Blob([buffer], {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = `comisiones-${periodo}.xlsx`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo exportar.");
    } finally {
      setExportando(false);
    }
  };

  const onEliminar = async (p: string) => {
    const prevCierres = cierres;
    const prevRecon = reconocimientos;
    setCierres((cs) => cs.filter((c) => c.periodo !== p));
    setReconocimientos((rs) => rs.filter((r) => !(r.periodo === p && r.fuente === "informe")));
    const res = await eliminarCierre(p);
    if (!res.ok) {
      setCierres(prevCierres);
      setReconocimientos(prevRecon);
      toast.error(res.error);
    } else {
      toast.success(`Cierre de ${periodoLabel(p)} eliminado`);
    }
  };

  // --- Pasos --------------------------------------------------------------

  const mes = periodoLabel(periodo).toLowerCase();
  const netoMes = baseMes.F94.facturas - baseMes.F94.notasCredito + baseMes.F93.facturas - baseMes.F93.notasCredito;
  const leyendo = lectura.estado === "leyendo";
  const tieneIngreso = !!archivo || tieneRegistro;
  const sinCuenta = conceptos.filter((c) => !c.cuenta && (valoresPeriodo.get(c.id) ?? 0) !== 0).length;
  const tareas = useMemo(() => (cierre ? construirTareas(controles, cierre) : []), [controles, cierre]);
  const errores = tareas.filter((t) => t.estado === "error").length;
  const cerrado = !!guardado && !sinGuardar;

  const seguimiento = useMemo(() => calcularSeguimiento(datos), [datos]);
  const avance = useMemo(() => (cierre ? construirAvance(cierre, seguimiento) : []), [cierre, seguimiento]);
  const problemasAvance = avance.filter(
    (a) => a.estado === "gasto-de-mas" || a.estado === "gasto-de-menos" || a.estado === "supera-100",
  ).length;

  const hecho: Record<NumeroPaso, boolean> = {
    1: tieneIngreso && !leyendo,
    2: tieneIngreso && netoMes > 0,
    3: pool !== 0 && sinCuenta === 0,
    4: cerrado || (!archivo && tieneRegistro && errores === 0),
  };
  const actual = ([1, 2, 3, 4] as const).find((n) => !hecho[n]) ?? null;
  const estadoDe = (n: NumeroPaso): EstadoPaso => (hecho[n] ? "hecho" : n === actual ? "actual" : "pendiente");

  const pasos: PasoInfo[] = [
    {
      n: 1,
      titulo: "Cargar información",
      funcion: `Elige el periodo y adjunta el informe diferido de ${mes}: trae la facturación, las notas crédito y el ingreso reconocido.`,
      estado: estadoDe(1),
      resumen: leyendo
        ? "Leyendo el informe…"
        : archivo
          ? archivo.archivoNombre
          : tieneRegistro
            ? "Ingreso ya registrado"
            : "Falta el informe diferido",
    },
    {
      n: 2,
      titulo: "Procesar datos",
      funcion: "Filtra la facturación F93/F94, calcula la facturación neta y el porcentaje de ingreso reconocido en el mes.",
      estado: estadoDe(2),
      resumen:
        netoMes > 0
          ? `Neta ${formatCompacto(netoMes)}`
          : tieneIngreso
            ? "Falta la facturación neta"
            : "Espera el informe",
    },
    {
      n: 3,
      titulo: "Calcular comisiones",
      funcion: "Registra las comisiones por concepto y repártelas al gasto en el mismo porcentaje del ingreso reconocido.",
      estado: estadoDe(3),
      resumen:
        pool === 0
          ? "Faltan las comisiones del mes"
          : sinCuenta > 0
            ? sinCuenta === 1
              ? "1 concepto sin cuenta"
              : `${sinCuenta} conceptos sin cuenta`
            : cierre
              ? `Gasto ${formatCompacto(cierre.gastoMes / 100)}`
              : formatCompacto(pool),
    },
    {
      n: 4,
      titulo: "Revisar resultados",
      funcion: "Compara los acumulados de ingreso y comisiones, revisa las alertas, guarda el cierre y descarga el Excel.",
      estado: estadoDe(4),
      resumen: !cierre
        ? "Espera los pasos anteriores"
        : errores > 0
          ? errores === 1
            ? "1 punto impide guardar"
            : `${errores} puntos impiden guardar`
          : cerrado
            ? problemasAvance > 0
              ? `Guardado · ${problemasAvance} con diferencia`
              : "Cierre guardado"
            : archivo
              ? "Listo para guardar"
              : "Registrado",
    },
  ];

  // El paso abierto. Al cambiar de mes se abre el primero que falta; después
  // manda lo que elija el usuario.
  const [eleccion, setEleccion] = useState<{ periodo: string; paso: NumeroPaso }>(() => ({
    periodo,
    paso: actual ?? 4,
  }));
  if (eleccion.periodo !== periodo) setEleccion({ periodo, paso: actual ?? 4 });
  // Mientras se lee el informe se muestra su progreso.
  const activo: NumeroPaso = leyendo ? 1 : eleccion.paso;
  const irPaso = (n: NumeroPaso) => {
    setEleccion({ periodo, paso: n });
    requestAnimationFrame(() =>
      document.getElementById(`paso-${n}`)?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  };
  const cargar = (file: File) => {
    setEleccion({ periodo, paso: 1 });
    leer(file);
  };

  const [detalleAbierto, setDetalleAbierto] = useState(false);
  const [vista, setVista] = useState<VistaDetalle>("cohortes");

  const onTarea = (destino: DestinoTarea) => {
    if (destino.tipo === "dato") {
      irPaso(PASO_DE_DATO[destino.dato]);
    } else if (destino.tipo === "detalle") {
      setVista(destino.vista);
      setDetalleAbierto(true);
      setEleccion({ periodo, paso: 4 });
      requestAnimationFrame(() =>
        document.getElementById("detalle-mes")?.scrollIntoView({ behavior: "smooth", block: "start" }),
      );
    } else {
      setPeriodo(destino.periodo);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const paso = pasos[activo - 1]!;
  const accionBanda =
    actual !== null && actual !== activo ? (
      <Button size="sm" variant="secondary" onClick={() => irPaso(actual)}>
        Ir al paso {actual}
        <ArrowRight className="size-3.5" />
      </Button>
    ) : actual === null || (actual === 4 && cierre) ? (
      <Button size="sm" variant="secondary" disabled={!cierre || exportando} onClick={() => void onExportar()}>
        {exportando ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
        Descargar Excel
      </Button>
    ) : null;

  return (
    <div className="flex flex-col gap-5">
      {arrastrando && (
        <div
          aria-hidden
          className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-background/90 p-6"
        >
          <div className="flex flex-col items-center gap-3 rounded-lg border-2 border-dashed border-primary bg-card px-10 py-12 text-center shadow-lg">
            <Upload className="size-8 text-primary" />
            <span className="text-base font-semibold">Suelta el informe diferido</span>
            <span className="text-sm text-muted-foreground">
              Se toma el ingreso de las facturas con DOC ORIGEN F93 y F94
            </span>
          </div>
        </div>
      )}

      {soloLectura && <SoloLectura />}

      {errorDatos && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <div className="flex flex-col gap-0.5">
            <span className="font-medium">No se pudieron cargar las comisiones ni el histórico.</span>
            <span className="text-xs opacity-90">
              Revisa que las migraciones de comisiones estén aplicadas en Supabase. ({errorDatos})
            </span>
          </div>
        </div>
      )}

      <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)} className="gap-0">
        <header className="flex w-full flex-col gap-4 pb-1 xl:grid xl:grid-cols-[minmax(0,1fr)_auto] xl:items-end">
          <div className="flex min-w-0 flex-col gap-1.5">
            <h1 className="text-base font-semibold tracking-tight text-foreground">
              Cálculo de Comisiones
            </h1>
            <p className="max-w-2xl text-pretty text-sm text-muted-foreground">
              Las comisiones de cada mes se llevan al gasto en el mismo porcentaje en que se
              reconoce el ingreso de sus facturas F93 y F94. Cuatro pasos: cargar, procesar,
              calcular y revisar.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 xl:flex-nowrap xl:justify-end">
            <ComoUsar steps={TOUR_COMISIONES} className="h-9" />
            <TabsList>
              <TabsTrigger value="cierre">Cierre del mes</TabsTrigger>
              <TabsTrigger value="seguimiento" data-tour="seguimiento">
                Seguimiento
              </TabsTrigger>
            </TabsList>
            <PeriodoPicker
              value={periodo}
              onChange={setPeriodo}
              max={periodoMax}
              guardados={new Set(cierres.map((c) => c.periodo))}
            />
          </div>
        </header>

        <TabsContent value="cierre" className="flex flex-col gap-2 pt-4">
          <PasosBand pasos={pasos} activo={activo} onSelect={irPaso} accion={accionBanda} />

          {activo === 1 && (
            <PasoSeccion paso={paso} siguiente={pasos[1]} onIr={irPaso}>
              <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
                <Bloque
                  data-tour="informe"
                  titulo={
                    <>
                      <Termino t="informe">Informe diferido</Termino> de {mes}
                    </>
                  }
                  descripcion="Archivo .xlsx de contabilidad. Admite más de 700.000 filas: se lee en tu navegador y no se sube a ningún servidor."
                >
                  <InformePanel lectura={lectura} guardado={guardado} onArchivo={cargar} onQuitar={limpiar} />
                  {archivo && <LecturaResumen archivo={archivo} periodo={periodo} />}
                </Bloque>

                <Bloque
                  titulo="Lo que necesita el cierre"
                  descripcion={`Las tres fuentes de ${mes} y dónde se completa cada una.`}
                >
                  <ul className="flex flex-col divide-y divide-border">
                    <Fuente
                      listo={tieneIngreso}
                      titulo="Reconocimiento de ingresos"
                      detalle={
                        archivo
                          ? `${formatNumber(archivo.lineasLeidas)} filas leídas`
                          : tieneRegistro
                            ? guardado
                              ? "Del cierre guardado"
                              : "Del histórico de contabilidad"
                            : "Del informe diferido, en este paso"
                      }
                    />
                    <Fuente
                      listo={netoMes > 0}
                      titulo="Facturación y notas crédito"
                      detalle={
                        netoMes > 0
                          ? facturacionInforme
                            ? "Tomadas del informe"
                            : "Registradas a mano"
                          : "Salen del informe; se corrigen en el paso 2"
                      }
                      onIr={() => irPaso(2)}
                      ir="Paso 2"
                    />
                    <Fuente
                      listo={pool !== 0}
                      titulo="Comisiones por concepto"
                      detalle={pool !== 0 ? formatPesos(pool) : "Se ingresan a mano en el paso 3"}
                      onIr={() => irPaso(3)}
                      ir="Paso 3"
                    />
                  </ul>
                </Bloque>
              </div>
            </PasoSeccion>
          )}

          {activo === 2 && (
            <PasoSeccion paso={paso} anterior={pasos[0]} siguiente={pasos[2]} onIr={irPaso}>
              <div className="grid gap-4 xl:grid-cols-2">
                <Bloque
                  titulo={`Facturación neta de ${mes}`}
                  descripcion={
                    facturacionInforme
                      ? "Facturación − notas crédito, tomadas del informe (columna TOTAL con fecha del mes). Corrígelas si NetSuite dice otra cosa."
                      : "Facturación − notas crédito F93/F94 emitidas en el mes. Se llenan solas al cargar el informe; sin él, tómalas de NetSuite."
                  }
                >
                  <fieldset disabled={soloLectura} className="contents">
                    <BasePanel base={baseMes} onChange={(p, c, v) => void onBase(p, c, v)} />
                  </fieldset>
                </Bloque>

                <Bloque
                  titulo="Filtro de facturación"
                  descripcion="Solo las líneas cuyo DOC ORIGEN empieza por F93 o F94 entran al cálculo; el resto se excluye."
                >
                  {archivo ? (
                    <FiltroFacturacion archivo={archivo} />
                  ) : (
                    <BloqueVacio
                      accion={
                        <Button size="sm" variant="outline" onClick={() => irPaso(1)}>
                          Ir a cargar el informe
                        </Button>
                      }
                    >
                      El detalle del filtro aparece al cargar el informe de {mes}.
                      {tieneRegistro && " El ingreso del mes ya está registrado, así que el cálculo sigue disponible."}
                    </BloqueVacio>
                  )}
                </Bloque>
              </div>

              <Bloque
                tono="ingreso"
                titulo={`Ingreso reconocido en ${mes}, por cohorte`}
                descripcion="Cuánto del ingreso de cada mes de facturas se reconoció en el periodo. Ese porcentaje es el que se aplica a las comisiones."
              >
                {cierre ? (
                  <IngresoCohortesTable cierre={cierre} />
                ) : (
                  <BloqueVacio>Se calcula al cargar el informe de {mes}.</BloqueVacio>
                )}
              </Bloque>
            </PasoSeccion>
          )}

          {activo === 3 && (
            <PasoSeccion paso={paso} anterior={pasos[1]} siguiente={pasos[3]} onIr={irPaso}>
              <Bloque
                data-tour="comisiones"
                titulo={`Comisiones causadas en ${mes}`}
                descripcion={
                  <>
                    Valor por concepto contable, con su cuenta de gasto. Es la{" "}
                    <Termino t="cohorte">cohorte</Termino> del mes: no va toda al gasto, se reparte a medida
                    que se reconoce el ingreso. Si casi no cambió, copia el mes anterior y ajusta.
                  </>
                }
              >
                <fieldset disabled={soloLectura} className="contents">
                  <ConceptosPanel
                    periodo={periodo}
                    conceptos={conceptos}
                    valores={valoresPeriodo}
                    valoresAnterior={valoresAnterior}
                    pool={pool}
                    onValor={(id, v) => void onValor(id, v)}
                    onCrear={onCrear}
                    onRenombrar={(id, nombre) => void patchConcepto(id, { nombre })}
                    onCuenta={(id, cuenta) => void patchConcepto(id, { cuenta: cuenta.trim() || null })}
                    onActivo={(id, activo) => void patchConcepto(id, { activo })}
                    onCopiarAnterior={() => void onCopiarAnterior()}
                  />
                </fieldset>
              </Bloque>

              <Bloque
                tono="gasto"
                titulo={`Distribución del gasto de ${mes}`}
                descripcion="Cada cohorte lleva al gasto su comisión total por el porcentaje de ingreso reconocido en el mes, sin pasar de lo causado. Lo que no se lleva queda como saldo pendiente."
              >
                {cierre ? (
                  <>
                    <EjemploCalculo cierre={cierre} />
                    <DistribucionTable cierre={cierre} />
                  </>
                ) : (
                  <BloqueVacio
                    accion={
                      <Button size="sm" variant="outline" onClick={() => irPaso(1)}>
                        Ir a cargar el informe
                      </Button>
                    }
                  >
                    La distribución necesita el ingreso reconocido de {mes}.
                  </BloqueVacio>
                )}
              </Bloque>
            </PasoSeccion>
          )}

          {activo === 4 && (
            <PasoSeccion
              paso={paso}
              anterior={pasos[2]}
              onIr={irPaso}
              aside={
                <Button variant="outline" size="sm" onClick={() => setTab("seguimiento")}>
                  <History className="size-3.5" />
                  Histórico de cálculos
                </Button>
              }
            >
              {cierre ? (
                <>
                  <ResultadoCard
                    cierre={cierre}
                    controles={controles}
                    tareas={tareas}
                    fuente={archivo ? "informe" : "registrado"}
                    guardadoEn={guardado?.createdAt ?? null}
                    sinGuardar={sinGuardar}
                    puedeGuardar={!soloLectura && !!archivo}
                    guardando={guardando}
                    exportando={exportando}
                    onGuardar={() => void onGuardar()}
                    onExportar={() => void onExportar()}
                    onTarea={onTarea}
                  />

                  <Bloque
                    data-tour="avance"
                    titulo="Avance acumulado: ingreso frente a comisiones"
                    descripcion="Por cohorte, el % de ingreso reconocido y el % de comisiones llevado al gasto deben avanzar juntos y no pasar del 100 %. Si se separan, se marca el mes donde empezó la diferencia."
                  >
                    <AvanceResumen avance={avance} />
                    <AvanceTable avance={avance} />
                  </Bloque>

                  <div id="detalle-mes" data-tour="detalle" className="scroll-mt-40 rounded-lg border border-border bg-card shadow-sm">
                    <button
                      type="button"
                      aria-expanded={detalleAbierto}
                      aria-controls="detalle-cuerpo"
                      onClick={() => setDetalleAbierto((v) => !v)}
                      className="flex w-full items-center justify-between gap-3 rounded-lg px-5 py-3.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span className="flex flex-col">
                        <span className="text-sm font-semibold">Detalle del cálculo</span>
                        <span className="text-xs text-muted-foreground">
                          Por cohorte y concepto, {cierre.asientos.length} asientos para NetSuite, controles
                          {archivo ? " y comprobantes" : ""}
                        </span>
                      </span>
                      <ChevronDown
                        aria-hidden
                        className={cn("size-4 shrink-0 text-muted-foreground transition-transform", detalleAbierto && "rotate-180")}
                      />
                    </button>
                    {detalleAbierto && (
                      <div id="detalle-cuerpo" className="border-t border-border px-5 pb-5 pt-4">
                        <RevisionPanel
                          cierre={cierre}
                          controles={controles}
                          vista={vista}
                          onVista={setVista}
                          comprobantes={
                            archivo ? <DocumentosTable documentos={archivo.documentos} periodo={periodo} /> : undefined
                          }
                        />
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <BloqueVacio
                  accion={
                    actual !== null && actual < 4 ? (
                      <Button size="sm" variant="outline" onClick={() => irPaso(actual)}>
                        Ir al paso {actual}: {pasos[actual - 1]!.titulo.toLowerCase()}
                      </Button>
                    ) : undefined
                  }
                >
                  Los resultados de {mes} aparecen cuando esté cargado el informe diferido y registradas
                  las comisiones.
                </BloqueVacio>
              )}
            </PasoSeccion>
          )}
        </TabsContent>

        <TabsContent value="seguimiento" className="pt-4">
          <SeguimientoTab
            datos={datos}
            cierres={cierres}
            onAbrir={(p) => {
              setPeriodo(p);
              setTab("cierre");
            }}
            onEliminar={soloLectura ? undefined : onEliminar}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}

const PASO_DE_DATO: Record<DatoMes, NumeroPaso> = {
  informe: 1,
  facturacion: 2,
  comisiones: 3,
};

/** Una fuente del cierre: si ya está y dónde se completa. */
function Fuente({
  listo,
  titulo,
  detalle,
  ir,
  onIr,
}: {
  listo: boolean;
  titulo: string;
  detalle: string;
  ir?: string;
  onIr?: () => void;
}) {
  return (
    <li className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
      {listo ? (
        <CheckCircle2 aria-label="Lista" className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
      ) : (
        <Circle aria-label="Falta" className="size-4 shrink-0 text-muted-foreground" />
      )}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-sm font-medium">{titulo}</span>
        <span className="truncate text-xs text-muted-foreground">{detalle}</span>
      </span>
      {ir && onIr && (
        <Button size="sm" variant="ghost" className="h-7 shrink-0 px-2 text-xs" onClick={onIr}>
          {ir}
          <ArrowRight className="size-3" />
        </Button>
      )}
    </li>
  );
}
