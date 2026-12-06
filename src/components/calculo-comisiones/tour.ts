import type { TourStep } from "@/components/tour/como-usar";

/** Recorrido "¿Cómo usar?" del cierre mensual de comisiones. */
export const TOUR_COMISIONES: TourStep[] = [
  {
    title: "Cierre mensual de comisiones",
    description:
      "Las comisiones de cada mes se llevan al gasto en el mismo porcentaje en que se reconoce el ingreso de sus facturas F93 y F94. El cierre tiene cuatro pasos.",
  },
  {
    target: "periodo",
    title: "Elige el mes",
    description:
      "Con las flechas o la lista. Los meses que ya tienen un cierre guardado vienen marcados en la lista.",
    side: "bottom",
  },
  {
    target: "paso-1",
    title: "1. Cargar información",
    description:
      "Adjunta el informe diferido del mes (o arrástralo a cualquier parte de la página). Se lee en tu navegador, aunque tenga cientos de miles de filas.",
    side: "bottom",
  },
  {
    target: "paso-2",
    title: "2. Procesar datos",
    description:
      "Se filtran las líneas F93/F94, se calcula la facturación neta (facturas − notas crédito) y el % de ingreso reconocido de cada mes de facturas.",
    side: "bottom",
  },
  {
    target: "paso-3",
    title: "3. Calcular comisiones",
    description:
      "Ingresa las comisiones por concepto contable. Cada cohorte lleva al gasto su comisión por el % de ingreso reconocido; el resto queda como saldo pendiente.",
    side: "bottom",
  },
  {
    target: "paso-4",
    title: "4. Revisar resultados",
    description:
      "El gasto del mes, las alertas, el avance acumulado de ingreso frente a comisiones y el mes donde empezó cualquier diferencia. Desde aquí guardas el cierre y descargas el Excel.",
    side: "bottom",
  },
  {
    target: "seguimiento",
    title: "Seguimiento",
    description:
      "El histórico de cálculos: la matriz por cohorte y los cierres guardados. Desde ahí abres cualquier mes para revisarlo.",
    side: "bottom",
  },
];
