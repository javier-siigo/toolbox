import "server-only";

/**
 * Lo mínimo de n8n para correr, sin cambios, el código de los nodos Code de la conciliación
 * bancaria: `$("Nodo")`, `$input`, `DateTime` (solo fechas de calendario), `$now` y
 * `this.helpers.getBinaryDataBuffer`.
 */

export interface Binario {
  /** Contenido; los nodos que arman XML dejan `data` en base64. */
  buffer?: Buffer;
  data?: string;
  fileName?: string;
  mimeType?: string;
  fileExtension?: string;
  directory?: string;
}

export interface Item {
  // El código de n8n trata `json` como un objeto libre.
  json: any;
  binary?: Record<string, Binario>;
}

export interface Referencia {
  first(): Item;
  last(): Item;
  all(): Item[];
}

export interface Contexto {
  helpers: { getBinaryDataBuffer(itemIndex: number, propiedad: string): Promise<Buffer> };
}

export type CodigoNodo = (
  this: Contexto,
  $: (nodo: string) => Referencia,
  $input: Referencia,
  DateTime: typeof Fecha,
  $now: Fecha,
) => Promise<unknown>;

export type NodosCodigo = Record<string, CodigoNodo>;

// ---------- DateTime (subconjunto de Luxon) ----------
// Los nodos solo usan fechas de calendario: now().setZone(z), fromISO("yyyy-MM-dd", { zone }),
// startOf("day" | "month"), plus/minus({ days }), toISODate(), toFormat("yyyy-MM-dd"),
// DateTime.min y comparaciones (<, <=).

const ZONA_POR_DEFECTO = "America/Bogota";

function diaEnZona(instante: Date, zona: string): number {
  const iso = new Intl.DateTimeFormat("en-CA", {
    timeZone: zona,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(instante);
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y!, m! - 1, d!);
}

export class Fecha {
  /** `ms`: medianoche UTC del día de calendario (NaN si la fecha no es válida). */
  private constructor(
    private readonly ms: number,
    readonly zone: string,
    private readonly instante: Date | null,
  ) {}

  static now(): Fecha {
    const ahora = new Date();
    return new Fecha(diaEnZona(ahora, ZONA_POR_DEFECTO), ZONA_POR_DEFECTO, ahora);
  }

  static fromISO(texto: string, opciones?: { zone?: string }): Fecha {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(texto ?? ""));
    const ms = m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : NaN;
    return new Fecha(ms, opciones?.zone ?? ZONA_POR_DEFECTO, null);
  }

  static min(...fechas: Fecha[]): Fecha {
    return fechas.reduce((a, b) => (b.valueOf() < a.valueOf() ? b : a));
  }

  get isValid(): boolean {
    return Number.isFinite(this.ms);
  }

  setZone(zona: string): Fecha {
    return this.instante
      ? new Fecha(diaEnZona(this.instante, zona), zona, this.instante)
      : new Fecha(this.ms, zona, null);
  }

  startOf(unidad: string): Fecha {
    if (unidad === "day") return new Fecha(this.ms, this.zone, null);
    if (unidad === "month") {
      const d = new Date(this.ms);
      return new Fecha(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1), this.zone, null);
    }
    throw new Error(`DateTime.startOf("${unidad}") no está soportado`);
  }

  plus(duracion: { days?: number; months?: number }): Fecha {
    const d = new Date(this.ms);
    const ms = Date.UTC(
      d.getUTCFullYear(),
      d.getUTCMonth() + (duracion.months ?? 0),
      d.getUTCDate() + (duracion.days ?? 0),
    );
    return new Fecha(ms, this.zone, null);
  }

  minus(duracion: { days?: number; months?: number }): Fecha {
    return this.plus({ days: -(duracion.days ?? 0), months: -(duracion.months ?? 0) });
  }

  toISODate(): string | null {
    return this.isValid ? new Date(this.ms).toISOString().slice(0, 10) : null;
  }

  toFormat(formato: string): string | null {
    if (formato !== "yyyy-MM-dd") throw new Error(`DateTime.toFormat("${formato}") no está soportado`);
    return this.toISODate();
  }

  valueOf(): number {
    return this.ms;
  }
}

// ---------- Ejecución ----------

export function bufferDe(b: Binario): Buffer {
  if (b.buffer) return b.buffer;
  if (typeof b.data === "string") return Buffer.from(b.data, "base64");
  throw new Error(`El archivo ${b.fileName ?? ""} no tiene contenido`);
}

/** Copia `json` (como hace n8n entre nodos); los binarios se comparten. */
function copiar(items: Item[]): Item[] {
  return items.map((i) => ({ json: structuredClone(i.json ?? {}), binary: i.binary }));
}

function referencia(items: Item[]): Referencia {
  return {
    first: () => copiar(items.slice(0, 1))[0]!,
    last: () => copiar(items.slice(-1))[0]!,
    all: () => copiar(items),
  };
}

/** Como n8n: acepta `[{ json }]`, `{ json }` u objetos sueltos. */
function normalizarSalida(salida: unknown, nodo: string): Item[] {
  const lista = Array.isArray(salida) ? salida : salida === undefined || salida === null ? [] : [salida];
  return lista.map((x) => {
    if (x && typeof x === "object" && "json" in x) return x as Item;
    if (x && typeof x === "object") return { json: x };
    throw new Error(`El nodo ${nodo} devolvió un valor inválido`);
  });
}

/** Una ejecución de flujo: guarda la salida de cada nodo para `$("Nodo")`. */
export class Ejecucion {
  private readonly salidas = new Map<string, Item[]>();

  fijar(nodo: string, items: Item[]): Item[] {
    this.salidas.set(nodo, items);
    return items;
  }

  salida(nodo: string): Item[] {
    const items = this.salidas.get(nodo);
    if (!items) throw new Error(`El nodo "${nodo}" no se ha ejecutado`);
    return items;
  }

  async code(nodo: string, codigo: CodigoNodo | undefined, entrada: Item[]): Promise<Item[]> {
    if (!codigo) throw new Error(`Falta el código del nodo "${nodo}"`);
    const contexto: Contexto = {
      helpers: {
        getBinaryDataBuffer: async (indice, propiedad) => {
          const b = entrada[indice]?.binary?.[propiedad];
          if (!b) throw new Error(`No llegó el archivo "${propiedad}"`);
          return bufferDe(b);
        },
      },
    };
    const $ = (otro: string) => referencia(this.salida(otro));
    const salida = await codigo.call(contexto, $, referencia(entrada), Fecha, Fecha.now());
    return this.fijar(nodo, normalizarSalida(salida, nodo));
  }
}
