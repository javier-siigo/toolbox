import { ConciliacionAnticiposPage } from "@/components/anticipos/conciliacion/conciliacion-page";
import { PageTransition } from "@/components/motion/page-transition";
import { getAnticiposAll } from "@/lib/anticipos/actions";
import type { RegistroPlataforma } from "@/lib/anticipos/conciliacion/conciliar";
import { ANTICIPOS_FALTA_LABELS, ANTICIPOS_OBSERVACION_1_LABELS } from "@/lib/anticipos/schema";
import { NIVEL_SEGUIMIENTO_LABEL, fechaMaximaLegalizacion, seguimientoDe } from "@/lib/anticipos/seguimiento";
import { requireAcceso } from "@/lib/auth/acceso";
import { PROCESOS } from "@/lib/auth/permisos-shared";

export const metadata = {
  title: "Conciliación anticipos 1330",
};

/**
 * Página provisional, aparte de Gestión de anticipos mientras se valida con Contabilidad.
 * Usa el mismo proceso de permisos: lee los mismos registros y no escribe nada.
 */
export default async function ConciliacionAnticiposRoutePage() {
  await requireAcceso(PROCESOS.GESTION_ANTICIPOS);
  const rows = await getAnticiposAll();
  const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota" }).format(new Date());

  const plataforma: RegistroPlataforma[] = rows.map((r) => {
    const s = seguimientoDe(r, hoy);
    return {
      id: r.id,
      nombre: r.nombre,
      requerimiento: r.requerimiento,
      valor: r.valor,
      falta: ANTICIPOS_FALTA_LABELS[r.falta],
      observacion1: ANTICIPOS_OBSERVACION_1_LABELS[r.observacion_1],
      observacion2: r.observacion_2 ?? "",
      fechaFinal: r.fecha_rq,
      fechaMaxima: fechaMaximaLegalizacion(r.fecha_rq),
      seguimiento: NIVEL_SEGUIMIENTO_LABEL[s.nivel],
      diasVencido: s.nivel === "revisar" ? s.dias : null,
      excolaborador: r.es_retirado,
      legalizado: r.falta === "legalizado",
    };
  });

  return (
    <PageTransition>
      <ConciliacionAnticiposPage plataforma={plataforma} />
    </PageTransition>
  );
}
