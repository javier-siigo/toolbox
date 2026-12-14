import "server-only";

/**
 * Copia de la tabla `bank_registry` de n8n (data table n04DxeO9D9TRuWki) al 14/12/2026.
 * Es lo que leía el nodo "Get Bank Profile" del flujo "Reconciliation (Webhook)".
 * Provisional: si se agrega o cambia un banco en n8n, hay que reflejarlo aquí.
 */
export interface FilaRegistro {
  slug: string;
  nombre: string;
  adapter_workflow_id: string;
  cuentas: string;
  cuenta_netsuite: string;
  archivos: string | null;
  overrides: string | null;
  activo: boolean | null;
}

const GENERAL = "hPuI0mj0N18tXSiq";

export const BANK_REGISTRY: FilaRegistro[] = [
  { slug: "bancolombia-ahorros", nombre: "Bancolombia Ahorros", adapter_workflow_id: GENERAL, cuentas: "BCOLCOP106", cuenta_netsuite: "11200504", archivos: null, overrides: null, activo: true },
  { slug: "bancolombia-corriente", nombre: "Bancolombia Corriente", adapter_workflow_id: GENERAL, cuentas: "BCOLCOP109", cuenta_netsuite: "11100537", archivos: null, overrides: null, activo: true },
  { slug: "bancolombia-ahorros-nueva", nombre: "Bancolombia Ahorros NUEVA", adapter_workflow_id: GENERAL, cuentas: "BCOLCOP459", cuenta_netsuite: "11200511", archivos: null, overrides: null, activo: true },
  { slug: "bancolombia-corriente-nueva", nombre: "Bancolombia CORRIENTE NUEVA", adapter_workflow_id: GENERAL, cuentas: "BCOLCOP316", cuenta_netsuite: "11100543", archivos: null, overrides: null, activo: true },
  { slug: "davivienda", nombre: "Davivienda", adapter_workflow_id: GENERAL, cuentas: "DAVICOP607", cuenta_netsuite: "11100517", archivos: null, overrides: null, activo: true },
  { slug: "banco-de-bogota", nombre: "Banco de Bogotá", adapter_workflow_id: GENERAL, cuentas: "BBOGCOP729", cuenta_netsuite: "11100501", archivos: null, overrides: null, activo: true },
  { slug: "bbva-uruguay", nombre: "BBVA", adapter_workflow_id: GENERAL, cuentas: "BBVAUYU050", cuenta_netsuite: "11120102", archivos: null, overrides: null, activo: true },
  { slug: "ebrou-uruguay", nombre: "EBROU", adapter_workflow_id: GENERAL, cuentas: "BROUUYU001", cuenta_netsuite: "11120101", archivos: null, overrides: null, activo: true },
  { slug: "itau-uruguay", nombre: "Itaú", adapter_workflow_id: GENERAL, cuentas: "ITAUUYU910", cuenta_netsuite: "11120103", archivos: null, overrides: null, activo: true },
  { slug: "santander-uruguay", nombre: "Santander", adapter_workflow_id: GENERAL, cuentas: "STDRUYU162", cuenta_netsuite: "11120104", archivos: null, overrides: null, activo: true },
  { slug: "scotiabank-uruguay", nombre: "Scotiabank", adapter_workflow_id: GENERAL, cuentas: "SCOTUYU300", cuenta_netsuite: "11120105", archivos: null, overrides: null, activo: true },
  { slug: "banco-internacional-ecuador", nombre: "Internacional", adapter_workflow_id: GENERAL, cuentas: "BINTUSD133", cuenta_netsuite: "11110104", archivos: null, overrides: null, activo: true },
  { slug: "banco-guayaquil", nombre: "Guayaquil", adapter_workflow_id: GENERAL, cuentas: "GUAYUSD382", cuenta_netsuite: "11110101", archivos: null, overrides: null, activo: true },
  { slug: "banco-pichincha", nombre: "Pichincha", adapter_workflow_id: GENERAL, cuentas: "PICHUSD691", cuenta_netsuite: "11110103", archivos: null, overrides: null, activo: true },
  { slug: "bananorte-mexico", nombre: "Bananorte", adapter_workflow_id: "WfXgwCSjgSBTCtoK", cuentas: "07788156,09033804", cuenta_netsuite: "11130113", archivos: null, overrides: null, activo: true },
  { slug: "bbva-mexico", nombre: "BBVA México", adapter_workflow_id: "X4T0zsRLCPdAc8yg", cuentas: "0110918725", cuenta_netsuite: "11130108", archivos: null, overrides: null, activo: null },
  { slug: "banamex-mexico", nombre: "Banamex", adapter_workflow_id: "VBQcEn6OWCHh0GRa", cuentas: "0442583658", cuenta_netsuite: "11130107", archivos: null, overrides: null, activo: null },
  { slug: "bbva-725-mexico", nombre: "BBVA 725", adapter_workflow_id: "X4T0zsRLCPdAc8yg", cuentas: "0110918725", cuenta_netsuite: "11130108", archivos: null, overrides: null, activo: true },
  { slug: "banamex-658-mexico", nombre: "Banamex 658", adapter_workflow_id: "VBQcEn6OWCHh0GRa", cuentas: "0442583658", cuenta_netsuite: "11130107", archivos: null, overrides: null, activo: true },
  { slug: "banamex-387-mexico", nombre: "Banamex 387", adapter_workflow_id: "M406cYsOm6SCTaQ3", cuentas: "1387", cuenta_netsuite: "11130105", archivos: null, overrides: null, activo: true },
  { slug: "inbursa-103-mexico", nombre: "Inbursa 103", adapter_workflow_id: "SJ1HUp7FSABT2FBk", cuentas: "036180120145500103", cuenta_netsuite: "11130101", archivos: null, overrides: null, activo: true },
  {
    slug: "banamex-681-mexico",
    nombre: "Banamex 681",
    adapter_workflow_id: "yuwXAHCXUb254RFR",
    cuentas: "BNMMXN681",
    cuenta_netsuite: "11130103",
    archivos:
      '{"extracto":{"campos":["file","extracto"],"nombreRegex":"extracto|maestra|latam"},"anterior":{"campos":["previous","anterior"],"nombreRegex":"conciliacion","opcional":true},"domiciliacion":{"camposRegex":"^domiciliacion_\\\\d+$","multiple":true,"opcional":true}}',
    overrides: null,
    activo: true,
  },
  { slug: "oxxo-mexico", nombre: "OXXO", adapter_workflow_id: "KwmWL5FPU3JRZTxE", cuentas: "OXXO", cuenta_netsuite: "11300503", archivos: null, overrides: null, activo: true },
  {
    slug: "stripe-mexico",
    nombre: "Stripe",
    adapter_workflow_id: "tyzcmWcIwTdss8NA",
    cuentas: "STRIPE",
    cuenta_netsuite: "11300505",
    archivos:
      '{"extracto":{"campos":["file","extracto"],"nombreRegex":"extracto|stripe|\\\\.csv$"},"anterior":{"campos":["previous","anterior"],"nombreRegex":"conciliacion","opcional":true}}',
    overrides: '{"tolerancia":0.05}',
    activo: true,
  },
  { slug: "epayco-colombia", nombre: "EPAYCO", adapter_workflow_id: "So0yAQTqTmlYYuvt", cuentas: "EPAYCO", cuenta_netsuite: "11300502", archivos: null, overrides: null, activo: true },
];
