"use server";

import { revalidatePath, updateTag } from "next/cache";

import { autorizar } from "@/lib/auth/acceso";
import { CONCILIACION_POR_PAIS } from "@/lib/auth/permisos-shared";
import { createAdminClient } from "@/lib/supabase/admin";

import { hoyEnPais, periodoVigente, siguientePeriodo, validarPeriodo } from "./periodo";

const RUTA_POR_PAIS: Record<string, string> = {
  CO: "/conciliaciones/colombia",
  MX: "/conciliaciones/mexico",
  UY: "/conciliaciones/uruguay",
  EC: "/conciliaciones/ecuador",
  CL: "/conciliaciones/chile",
};

export type ResultadoPeriodo = { ok: true } | { ok: false; error: string };
export type ResultadoCierre =
  | { ok: true; mes: string; cierre: string }
  | { ok: false; error: string };

async function autorizarPais(pais: string) {
  const proceso = CONCILIACION_POR_PAIS[pais];
  if (!proceso) return { ok: false as const, error: "País no válido." };
  return autorizar(proceso, "usar");
}

/** Escribe el periodo del banco. La tabla solo tiene política de lectura: va con el cliente admin. */
async function escribirPeriodo(
  pais: string,
  banco: string,
  mes: string,
  cierre: string,
  userId: string,
): Promise<ResultadoPeriodo> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .schema("conciliaciones").from("bancos")
    .update({
      periodo: `${mes}-01`,
      periodo_cierre: cierre,
      periodo_actualizado_por: userId,
      periodo_actualizado_en: new Date().toISOString(),
    })
    .eq("pais", pais)
    .eq("slug", banco)
    .eq("activo", true)
    .select("slug");

  if (error) {
    console.error("[conciliaciones] escribirPeriodo", error);
    return { ok: false, error: "No se pudo guardar el periodo. Intenta de nuevo." };
  }
  if (!data || data.length === 0) return { ok: false, error: "El banco no está disponible." };

  updateTag("conciliacion-bancos");
  const ruta = RUTA_POR_PAIS[pais];
  if (ruta) revalidatePath(ruta);
  return { ok: true };
}

/**
 * Los contadores (nivel `usar` en la conciliación del país) definen el mes que se
 * concilia en el banco y la fecha en la que planean cerrarlo. Puede ser un mes pasado
 * (volver a noviembre ya en diciembre) y la fecha de cierre puede haber pasado.
 */
export async function guardarPeriodoBanco(input: {
  pais: string;
  banco: string;
  mes: string;
  cierre: string;
}): Promise<ResultadoPeriodo> {
  const acceso = await autorizarPais(input.pais);
  if (!acceso.ok) return { ok: false, error: acceso.error };

  const invalido = validarPeriodo(input.mes, input.cierre);
  if (invalido) return { ok: false, error: invalido };

  return escribirPeriodo(input.pais, input.banco, input.mes, input.cierre, acceso.userId);
}

/**
 * Realiza el cierre del mes que se concilia y pasa el banco al mes siguiente, con el
 * mismo margen de días de cierre. `mes` es el que el contador ve en pantalla: si otro
 * ya cerró ese mes, no se avanza dos veces.
 */
export async function realizarCierreBanco(input: {
  pais: string;
  banco: string;
  mes: string;
}): Promise<ResultadoCierre> {
  const acceso = await autorizarPais(input.pais);
  if (!acceso.ok) return { ok: false, error: acceso.error };

  const admin = createAdminClient();
  const { data: row, error } = await admin
    .schema("conciliaciones").from("bancos")
    .select("periodo, periodo_cierre")
    .eq("pais", input.pais)
    .eq("slug", input.banco)
    .eq("activo", true)
    .maybeSingle();
  if (error) {
    console.error("[conciliaciones] realizarCierreBanco", error);
    return { ok: false, error: "No se pudo realizar el cierre. Intenta de nuevo." };
  }
  if (!row) return { ok: false, error: "El banco no está disponible." };

  const actual = periodoVigente(
    { periodo: row.periodo, cierre: row.periodo_cierre },
    hoyEnPais(input.pais),
  );
  if (actual.mes !== input.mes) {
    return { ok: false, error: "Alguien ya cambió el periodo de este banco. Recarga la página." };
  }

  const siguiente = siguientePeriodo(actual.mes, actual.cierre);
  const res = await escribirPeriodo(
    input.pais,
    input.banco,
    siguiente.mes,
    siguiente.cierre,
    acceso.userId,
  );
  return res.ok ? { ok: true, ...siguiente } : res;
}
