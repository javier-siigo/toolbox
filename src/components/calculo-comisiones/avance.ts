import type { CierreCalculo, Seguimiento } from "@/lib/comisiones/calculo";

/**
 * Por diseño el % acumulado de comisiones llevado al gasto sigue al % acumulado
 * de ingreso reconocido. Por debajo de esta diferencia (0,01 puntos) es
 * redondeo al centavo.
 */
export const TOLERANCIA = 0.0001;

export type Explicacion = "registrado" | "cierre" | "tope";

export type EstadoAvance =
  /** Ambos porcentajes van juntos. */
  | "ok"
  /** Hay diferencia, pero la explica un ajuste de cierre, un tope o un valor registrado. */
  | "explicada"
  /** Se llevó más gasto del que permite el ingreso reconocido. */
  | "gasto-de-mas"
  /** Se llevó menos gasto del que permite el ingreso reconocido. */
  | "gasto-de-menos"
  /** El acumulado de comisiones pasa del 100 %. */
  | "supera-100"
  /** Sin facturación neta o sin comisiones: no hay porcentaje que comparar. */
  | "sin-base";

export interface AvanceCohorte {
  cohorte: string;
  esPropia: boolean;
  /** Centavos. */
  comisiones: number;
  acumulado: number;
  pendiente: number;
  pctIngreso: number | null;
  pctComisiones: number | null;
  /** pctComisiones − pctIngreso. */
  desviacion: number | null;
  /** Primer mes de la racha actual de diferencia (dónde se originó). */
  origen: string | null;
  explicacion: Explicacion | null;
  estado: EstadoAvance;
}

function explicacionDe(alertas: readonly string[]): Explicacion | null {
  if (alertas.includes("registrado")) return "registrado";
  if (alertas.includes("cierre")) return "cierre";
  if (alertas.includes("tope")) return "tope";
  return null;
}

/**
 * Compara, para cada cohorte vigente del cierre, el % acumulado de ingreso
 * reconocido con el % acumulado de comisiones llevadas al gasto, y ubica el
 * mes donde empezó la diferencia. Los meses anteriores salen de lo registrado
 * (seguimiento); el mes del cierre, del cálculo en curso.
 */
export function construirAvance(cierre: CierreCalculo, seg: Seguimiento): AvanceCohorte[] {
  return cierre.cohortes.map((k) => {
    const fila = seg.filas.find((f) => f.cohorte === k.cohorte);
    const pasos: { periodo: string; ingreso: number; gasto: number; nota: Explicacion | null }[] = [];
    if (fila) {
      for (const p of [...fila.porPeriodo.keys()].sort()) {
        if (p >= cierre.periodo) continue;
        const c = fila.porPeriodo.get(p)!;
        pasos.push({ periodo: p, ingreso: c.ingreso, gasto: c.gasto, nota: c.nota });
      }
    }
    pasos.push({
      periodo: cierre.periodo,
      ingreso: k.ingresoMes,
      gasto: k.gastoMes + k.ajusteCierre,
      nota: explicacionDe(k.alertas),
    });

    const base = k.baseNeta;
    const com = k.comisiones;
    let ing = 0;
    let gasto = 0;
    let origen: string | null = null;
    let explicacion: Explicacion | null = null;
    for (const s of pasos) {
      ing += s.ingreso;
      gasto += s.gasto;
      if (base <= 0 || com === 0) continue;
      const dev = gasto / com - ing / base;
      if (Math.abs(dev) > TOLERANCIA) {
        if (origen === null) {
          origen = s.periodo;
          explicacion = s.nota;
        }
      } else {
        origen = null;
        explicacion = null;
      }
    }

    const pctIngreso = base > 0 ? ing / base : null;
    // El acumulado del cálculo manda (incluye lo registrado antes del informe).
    const pctComisiones = com !== 0 ? k.acumulado / com : null;
    const desviacion =
      pctIngreso !== null && pctComisiones !== null ? pctComisiones - pctIngreso : null;

    let estado: EstadoAvance;
    if (desviacion === null) estado = "sin-base";
    else if (pctComisiones! > 1 + TOLERANCIA) estado = "supera-100";
    else if (Math.abs(desviacion) <= TOLERANCIA) estado = "ok";
    else if (explicacion) estado = "explicada";
    else estado = desviacion > 0 ? "gasto-de-mas" : "gasto-de-menos";

    return {
      cohorte: k.cohorte,
      esPropia: k.esPropia,
      comisiones: com,
      acumulado: k.acumulado,
      pendiente: k.pendiente,
      pctIngreso,
      pctComisiones,
      desviacion,
      origen: estado === "ok" || estado === "sin-base" ? null : origen,
      explicacion,
      estado,
    };
  });
}
