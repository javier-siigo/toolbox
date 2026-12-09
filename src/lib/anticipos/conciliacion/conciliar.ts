/**
 * Conciliación de la cuenta 1330 (anticipos a trabajadores): NetSuite vs la plataforma.
 *
 * Reemplaza la tabla dinámica + BUSCARV manual. El BUSCARV traía la PRIMERA fila de la
 * plataforma con el mismo nombre, así que un colaborador con dos anticipos abiertos quedaba
 * explicado con uno solo. Aquí la diferencia de cada tercero se descompone en sus partidas
 * individuales pendientes y cada partida se cruza con su propio registro de la plataforma.
 *
 * 1. Cada movimiento de NetSuite recibe una LLAVE:
 *    - Documento "Viáticos / Legalización" con débito: el número del documento (es el número
 *      que la plataforma guarda como Requerimiento, p. ej. 18486).
 *    - Si no, el número de RQ que cite la nota ("LEGALIZACION … RQ 17733", "RQ 117.803.703").
 *    - Un documento de viáticos sin RQ en la nota: su número.
 * 2. Por tercero, los movimientos con la misma llave se netean: llave con saldo ≠ 0 = partida
 *    pendiente. Un débito y un crédito con RQ distinto pero el mismo valor (RQ mal digitado en
 *    la legalización) se cruzan y quedan con una advertencia.
 * 3. Los movimientos sin llave se cruzan primero por valor exacto, luego contra partidas con
 *    llave del mismo valor y al final en orden de fecha (los créditos legalizan los débitos
 *    más antiguos). Lo que sobra son partidas pendientes sin RQ.
 * 4. Entre terceros: dos partidas del mismo valor y signo contrario con la misma llave, nombres
 *    compatibles o un tercero en blanco se marcan como "tercero errado" (se registró a nombre
 *    de otro tercero).
 * 5. Cada partida se busca en la plataforma por RQ (y nombre compatible) y, si no, por nombre
 *    y valor. Los registros de la plataforma que no explican ninguna partida se listan aparte.
 *
 * Por construcción, la suma de las partidas de un tercero es su diferencia en NetSuite.
 */

export interface MovimientoNS {
  /** Fila del archivo (1 = encabezado), para ubicarla en el Excel original. */
  fila: number;
  idInterno: string;
  tipo: string;
  numero: string;
  /** `YYYY-MM-DD` */
  fecha: string | null;
  /** Agrupador, igual que la tabla dinámica: la columna TERCERO tal cual ("NIT NOMBRE"). */
  tercero: string;
  debito: number;
  credito: number;
  nota: string;
  notaPrincipal: string;
}

export interface RegistroPlataforma {
  /** Id del registro en la plataforma (vacío si viene de un archivo). */
  id: string;
  nombre: string;
  requerimiento: string;
  valor: number | null;
  falta: string;
  observacion1: string;
  observacion2: string;
  /** `YYYY-MM-DD` */
  fechaFinal: string | null;
  fechaMaxima: string | null;
  seguimiento: string;
  diasVencido: number | null;
  excolaborador: boolean;
  /** Falta = Legalizado en la plataforma. */
  legalizado: boolean;
}

export type EstadoPartida =
  | "conciliado"
  | "diferencia_valor"
  | "legalizado_en_plataforma"
  | "sin_plataforma"
  | "credito_sin_anticipo";

export interface AplicacionMovimiento {
  mov: MovimientoNS;
  /** Valor con signo que este movimiento aporta a la partida (débito +, crédito −). */
  valor: number;
}

export interface PartidaPendiente {
  id: string;
  tercero: string;
  nit: string | null;
  nombre: string;
  /** RQ o número de documento normalizado (solo dígitos); null si no tiene. */
  llave: string | null;
  /** Saldo pendiente (positivo = anticipo por legalizar; negativo = crédito sin anticipo). */
  valor: number;
  /** Fecha del primer movimiento de la partida. */
  fecha: string | null;
  documento: string;
  descripcion: string;
  movimientos: AplicacionMovimiento[];
  advertencias: string[];
  /** Si el valor cruza con una partida de otro tercero (registrada a nombre equivocado). */
  cruzaCon: { tercero: string; partidaId: string } | null;
  plataforma: RegistroPlataforma | null;
  /** Cómo se encontró el registro de la plataforma. */
  cruce: "rq" | "documento" | "valor" | null;
  estado: EstadoPartida;
}

export interface TerceroConciliado {
  tercero: string;
  nit: string | null;
  nombre: string;
  debito: number;
  credito: number;
  diferencia: number;
  partidas: PartidaPendiente[];
  /** Suma del valor en la plataforma de las partidas cruzadas. */
  valorPlataforma: number;
}

export type MotivoSoloPlataforma = "legalizado_en_netsuite" | "tercero_sin_saldo" | "no_encontrado";

export interface RegistroSoloPlataforma {
  registro: RegistroPlataforma;
  motivo: MotivoSoloPlataforma;
  detalle: string;
  tercero: string | null;
}

export interface ResultadoConciliacion {
  terceros: TerceroConciliado[];
  /** Solo terceros con diferencia ≠ 0. */
  conDiferencia: TerceroConciliado[];
  partidas: PartidaPendiente[];
  soloPlataforma: RegistroSoloPlataforma[];
  totales: {
    movimientos: number;
    terceros: number;
    debito: number;
    credito: number;
    diferencia: number;
    partidas: number;
    porEstado: Record<EstadoPartida, { n: number; valor: number }>;
    tercerosErrados: number;
    registrosPlataforma: number;
    soloPlataforma: number;
  };
}

/* ───────────────────────── utilidades ───────────────────────── */

const EPS = 0.5;
const esCero = (v: number) => Math.abs(v) < EPS;
const iguales = (a: number, b: number) => Math.abs(a - b) < EPS;
const redondear = (v: number) => Math.round(v * 100) / 100;

/** Solo dígitos, sin ceros a la izquierda. "118.562.950" → "118562950". */
export function normalizarRq(v: string | number | null | undefined): string | null {
  if (v == null) return null;
  const d = String(v).replace(/\D/g, "").replace(/^0+/, "");
  return d.length >= 3 ? d : null;
}

const RQ_RE = /\b(?:RQ|REQ|REQUERIMIENTO)\b\.?\s*(?:N[O°º]\.?\s*)?[:#]?\s*(\d[\d.,]*\d|\d)/gi;

/** Números de RQ citados en un texto, en orden y sin repetir. */
export function rqsEnTexto(texto: string): string[] {
  const out: string[] = [];
  for (const m of texto.matchAll(RQ_RE)) {
    const n = normalizarRq(m[1]);
    if (n && !out.includes(n)) out.push(n);
  }
  return out;
}

export function tokensNombre(nombre: string): string[] {
  return nombre
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 1 && !/^\d+$/.test(t));
}

/** Nombres de la misma persona: uno contiene todos los tokens del otro (mínimo 2). */
export function nombresCompatibles(a: string[], b: string[]): boolean {
  if (a.length < 2 || b.length < 2) return false;
  const [corto, largo] = a.length <= b.length ? [a, b] : [b, a];
  const set = new Set(largo);
  return corto.every((t) => set.has(t));
}

function tokensComunes(a: string[], b: string[]): number {
  const set = new Set(b);
  return a.filter((t) => set.has(t)).length;
}

/** "1010084504 GARCIA RAMOS JOHAN CAMILO" → nit + nombre. */
export function separarTercero(tercero: string): { nit: string | null; nombre: string } {
  const m = /^\s*(\d[\d.-]*)\s+(.+)$/.exec(tercero);
  return m ? { nit: m[1]!.replace(/\D/g, ""), nombre: m[2]!.trim() } : { nit: null, nombre: tercero.trim() };
}

const esViatico = (tipo: string) => /vi[aá]tico|legalizaci/i.test(tipo);

function llavesDe(m: MovimientoNS): string[] {
  if (esViatico(m.tipo) && m.debito > 0) {
    const n = normalizarRq(m.numero);
    if (n) return [n];
  }
  let rqs = rqsEnTexto(m.nota);
  if (rqs.length === 0) rqs = rqsEnTexto(m.notaPrincipal);
  if (rqs.length > 0) return rqs;
  if (esViatico(m.tipo)) {
    const n = normalizarRq(m.numero);
    if (n) return [n];
  }
  return [];
}

const valorMov = (m: MovimientoNS) => m.debito - m.credito;

function documentoDe(m: MovimientoNS): string {
  return `${m.tipo.trim()} ${m.numero}`.trim();
}

function descripcionDe(m: MovimientoNS): string {
  const n = m.nota.trim();
  const p = m.notaPrincipal.trim();
  if (!n) return p;
  if (!p || p === n || n.includes(p)) return n;
  return `${n} · ${p}`;
}

/* ───────────────────────── partidas por tercero ───────────────────────── */

interface Grupo {
  llave: string | null;
  aplicaciones: AplicacionMovimiento[];
  saldo: number;
  advertencias: string[];
  /** Cerrado por cruce con otro grupo o movimiento. */
  cerrado: boolean;
}

function nuevoGrupo(llave: string | null): Grupo {
  return { llave, aplicaciones: [], saldo: 0, advertencias: [], cerrado: false };
}

function aplicar(g: Grupo, mov: MovimientoNS, valor: number) {
  g.aplicaciones.push({ mov, valor });
  g.saldo = redondear(g.saldo + valor);
}

const fechaOrden = (m: MovimientoNS) => `${m.fecha ?? "9999-99-99"}|${String(m.fila).padStart(8, "0")}`;

/** Llaves cerradas en NetSuite (para explicar registros de la plataforma ya legalizados). */
interface LlaveCerrada {
  tercero: string;
  documento: string;
  fecha: string | null;
}

function partidasDeTercero(
  tercero: string,
  movs: MovimientoNS[],
  cerradas: Map<string, LlaveCerrada[]>,
): PartidaPendiente[] {
  const grupos = new Map<string, Grupo>();
  const sinLlave: MovimientoNS[] = [];
  const multiples: { mov: MovimientoNS; llaves: string[] }[] = [];

  const ordenados = [...movs].sort((a, b) => fechaOrden(a).localeCompare(fechaOrden(b)));
  for (const m of ordenados) {
    const llaves = llavesDe(m);
    if (llaves.length === 0) sinLlave.push(m);
    else if (llaves.length === 1) {
      const k = llaves[0]!;
      if (!grupos.has(k)) grupos.set(k, nuevoGrupo(k));
      aplicar(grupos.get(k)!, m, valorMov(m));
    } else multiples.push({ mov: m, llaves });
  }

  // Un movimiento que cita varios RQ ("RQ 70.993.838 Y RQ 71.399.556") se reparte entre ellos.
  for (const { mov, llaves } of multiples) {
    let resto = valorMov(mov);
    for (const k of llaves) {
      if (esCero(resto)) break;
      const g = grupos.get(k);
      if (!g || esCero(g.saldo) || Math.sign(g.saldo) === Math.sign(resto)) continue;
      const parte = Math.sign(resto) * Math.min(Math.abs(resto), Math.abs(g.saldo));
      aplicar(g, mov, parte);
      resto = redondear(resto - parte);
    }
    if (!esCero(resto)) {
      const k = llaves[0]!;
      if (!grupos.has(k)) grupos.set(k, nuevoGrupo(k));
      aplicar(grupos.get(k)!, mov, resto);
    }
  }

  const abiertos = () => [...grupos.values()].filter((g) => !g.cerrado && !esCero(g.saldo));

  // RQ mal digitado: un anticipo y una legalización con llaves distintas pero el mismo valor.
  for (const g of abiertos()) {
    if (g.cerrado || esCero(g.saldo) || g.saldo < 0) continue;
    const par = abiertos().find((h) => h !== g && iguales(h.saldo, -g.saldo));
    if (!par) continue;
    g.cerrado = par.cerrado = true;
    const aviso = `Se cruzó por valor: el anticipo es RQ ${g.llave} y la legalización cita RQ ${par.llave}`;
    g.advertencias.push(aviso);
    par.advertencias.push(aviso);
  }

  // Movimientos sin llave: primero pares exactos débito/crédito…
  const sueltos = [...sinLlave];
  const usados = new Set<MovimientoNS>();
  for (const d of sueltos) {
    if (usados.has(d) || valorMov(d) <= 0) continue;
    const c = sueltos.find((x) => !usados.has(x) && x !== d && iguales(valorMov(x), -valorMov(d)));
    if (c) {
      usados.add(d);
      usados.add(c);
    }
  }
  // …luego contra una partida con llave del mismo valor (legalización que no citó el RQ)…
  for (const m of sueltos) {
    if (usados.has(m)) continue;
    const g = abiertos().find((x) => iguales(x.saldo, -valorMov(m)));
    if (g) {
      aplicar(g, m, valorMov(m));
      g.advertencias.push(`Se cerró por valor con ${documentoDe(m)}, que no cita el RQ`);
      usados.add(m);
    }
  }
  // …y lo que queda, en orden de fecha: los créditos legalizan los débitos más antiguos.
  const restantes = sueltos.filter((m) => !usados.has(m));
  const debitos: Grupo[] = [];
  let creditoLibre: Grupo | null = null;
  for (const m of restantes) {
    const v = valorMov(m);
    if (v > 0) {
      const g = nuevoGrupo(null);
      aplicar(g, m, v);
      debitos.push(g);
      continue;
    }
    let resto = v;
    for (const g of debitos) {
      if (esCero(resto)) break;
      if (g.saldo <= 0) continue;
      const parte = -Math.min(-resto, g.saldo);
      aplicar(g, m, parte);
      resto = redondear(resto - parte);
    }
    if (!esCero(resto)) {
      creditoLibre ??= nuevoGrupo(null);
      aplicar(creditoLibre, m, resto);
    }
  }
  // Un crédito sin anticipo previo puede cerrar débitos posteriores (orden de fecha invertido).
  if (creditoLibre) {
    for (const g of debitos) {
      if (creditoLibre.saldo >= 0 || g.saldo <= 0) continue;
      const parte = Math.min(-creditoLibre.saldo, g.saldo);
      creditoLibre.saldo = redondear(creditoLibre.saldo + parte);
      g.saldo = redondear(g.saldo - parte);
    }
  }

  const { nit, nombre } = separarTercero(tercero);
  const partidas: PartidaPendiente[] = [];
  const todos = [...grupos.values(), ...debitos, ...(creditoLibre ? [creditoLibre] : [])];
  for (const g of todos) {
    if (g.llave && (g.cerrado || esCero(g.saldo))) {
      const ultimo = g.aplicaciones.findLast((a) => a.valor < 0)?.mov ?? g.aplicaciones.at(-1)!.mov;
      const lista = cerradas.get(g.llave) ?? [];
      lista.push({ tercero, documento: documentoDe(ultimo), fecha: ultimo.fecha });
      cerradas.set(g.llave, lista);
    }
    if (g.cerrado || esCero(g.saldo)) continue;
    const creditos = g.aplicaciones.filter((a) => a.valor < 0);
    if (g.saldo < 0 && creditos.length > 1) {
      g.advertencias.push(
        `Créditos de más: ${creditos.map((a) => documentoDe(a.mov)).join(", ")} contra débitos por $${g.aplicaciones
          .filter((a) => a.valor > 0)
          .reduce((s, a) => s + a.valor, 0)
          .toLocaleString("es-CO")}`,
      );
    }
    const legalizacionAlDebito = g.aplicaciones.find((a) => a.valor > 0 && /legaliz/i.test(a.mov.nota || a.mov.notaPrincipal));
    if (legalizacionAlDebito) {
      g.advertencias.push(`${documentoDe(legalizacionAlDebito.mov)} es una legalización registrada como débito`);
    }
    const primero = g.aplicaciones.find((a) => Math.sign(a.valor) === Math.sign(g.saldo))?.mov ?? g.aplicaciones[0]!.mov;
    partidas.push({
      id: `${tercero}|${g.llave ?? `f${primero.fila}`}`,
      tercero,
      nit,
      nombre,
      llave: g.llave,
      valor: g.saldo,
      fecha: primero.fecha,
      documento: documentoDe(primero),
      descripcion: descripcionDe(primero),
      movimientos: g.aplicaciones,
      advertencias: g.advertencias,
      cruzaCon: null,
      plataforma: null,
      cruce: null,
      estado: g.saldo < 0 ? "credito_sin_anticipo" : "sin_plataforma",
    });
  }
  return partidas.sort((a, b) => (a.fecha ?? "").localeCompare(b.fecha ?? ""));
}

/* ───────────────────────── conciliación ───────────────────────── */

export function conciliarAnticipos(
  movimientos: MovimientoNS[],
  plataforma: RegistroPlataforma[],
): ResultadoConciliacion {
  const porTercero = new Map<string, MovimientoNS[]>();
  for (const m of movimientos) {
    const lista = porTercero.get(m.tercero) ?? [];
    lista.push(m);
    porTercero.set(m.tercero, lista);
  }

  const cerradas = new Map<string, LlaveCerrada[]>();
  const terceros: TerceroConciliado[] = [];
  for (const [tercero, movs] of porTercero) {
    const debito = redondear(movs.reduce((s, m) => s + m.debito, 0));
    const credito = redondear(movs.reduce((s, m) => s + m.credito, 0));
    const diferencia = redondear(debito - credito);
    const { nit, nombre } = separarTercero(tercero);
    const partidas = partidasDeTercero(tercero, movs, cerradas);
    terceros.push({
      tercero,
      nit,
      nombre,
      debito,
      credito,
      diferencia,
      // Sin diferencia, lo que quede abierto se compensa dentro del mismo tercero.
      partidas: esCero(diferencia) ? [] : partidas,
      valorPlataforma: 0,
    });
  }
  const llavesNS = new Set(movimientos.flatMap((m) => [...llavesDe(m), normalizarRq(m.numero) ?? ""]));
  terceros.sort((a, b) => a.tercero.localeCompare(b.tercero, "es"));

  const partidas = terceros.flatMap((t) => t.partidas);
  const tokensTercero = new Map(terceros.map((t) => [t.tercero, tokensNombre(t.nombre)]));
  const enBlanco = (t: string) => (tokensTercero.get(t) ?? []).length === 0 || /en blanco/i.test(t);

  // Tercero errado: el mismo valor con signo contrario en otro tercero.
  for (const p of partidas) {
    if (p.cruzaCon || p.valor >= 0) continue;
    const candidatos = partidas.filter(
      (q) => !q.cruzaCon && q.tercero !== p.tercero && iguales(q.valor, -p.valor),
    );
    const tp = tokensTercero.get(p.tercero) ?? [];
    const q =
      candidatos.find((c) => p.llave && c.llave === p.llave) ??
      candidatos.find((c) => nombresCompatibles(tp, tokensTercero.get(c.tercero) ?? [])) ??
      candidatos.find((c) => enBlanco(c.tercero) || enBlanco(p.tercero));
    if (!q) continue;
    p.cruzaCon = { tercero: q.tercero, partidaId: q.id };
    q.cruzaCon = { tercero: p.tercero, partidaId: p.id };
  }

  // Cruce con la plataforma.
  const libres = plataforma.map((r) => ({ r, tokens: tokensNombre(r.nombre), rq: normalizarRq(r.requerimiento), usado: false }));
  const asignar = (p: PartidaPendiente, l: (typeof libres)[number], cruce: "rq" | "documento" | "valor") => {
    l.usado = true;
    p.plataforma = l.r;
    p.cruce = cruce;
    if (p.valor < 0) return;
    if (l.r.legalizado) p.estado = "legalizado_en_plataforma";
    else p.estado = l.r.valor == null || iguales(l.r.valor, p.valor) ? "conciliado" : "diferencia_valor";
    if (l.r.valor == null) p.advertencias.push("El registro de la plataforma no tiene valor");
  };
  // Entre candidatos, primero los registros sin legalizar: son los que explican un saldo abierto.
  const elegir = (p: PartidaPendiente, cands: (typeof libres)[number][]) => {
    const tp = tokensTercero.get(p.tercero) ?? [];
    const orden = [...cands].sort((a, b) => Number(a.r.legalizado) - Number(b.r.legalizado));
    return (
      orden.find((c) => nombresCompatibles(tp, c.tokens)) ??
      orden.find((c) => tokensComunes(tp, c.tokens) >= 2) ??
      // El tercero en blanco o errado no tiene nombre útil: basta el RQ si es único.
      (orden.length === 1 && (enBlanco(p.tercero) || p.cruzaCon) ? orden[0] : undefined)
    );
  };
  // 1. Por RQ (llave de la partida).
  for (const p of partidas) {
    if (!p.llave) continue;
    const l = elegir(p, libres.filter((c) => !c.usado && c.rq === p.llave));
    if (l) asignar(p, l, "rq");
  }
  // 2. Por número de documento: la plataforma a veces guarda el número del diario (p. ej. 1587830).
  for (const p of partidas) {
    if (p.plataforma) continue;
    const docs = new Set(p.movimientos.map((a) => normalizarRq(a.mov.numero)).filter(Boolean));
    const l = elegir(p, libres.filter((c) => !c.usado && c.rq && docs.has(c.rq)));
    if (l) asignar(p, l, "documento");
  }
  // 3. Por nombre y valor, solo con registros pendientes cuyo RQ no existe en NetSuite: si el
  //    RQ existe, ese registro corresponde a otro movimiento y no debe explicar esta partida.
  for (const p of partidas) {
    if (p.plataforma || p.valor <= 0) continue;
    const tp = tokensTercero.get(p.tercero) ?? [];
    const l = libres.find(
      (c) =>
        !c.usado &&
        !c.r.legalizado &&
        !(c.rq && llavesNS.has(c.rq)) &&
        c.r.valor != null &&
        iguales(c.r.valor, p.valor) &&
        nombresCompatibles(tp, c.tokens),
    );
    if (l) asignar(p, l, "valor");
  }

  for (const t of terceros) {
    t.valorPlataforma = redondear(t.partidas.reduce((s, p) => s + (p.plataforma?.valor ?? 0), 0));
  }

  // Un registro legalizado que no explica ninguna partida es lo normal: no se lista.
  const soloPlataforma: RegistroSoloPlataforma[] = libres
    .filter((l) => !l.usado && !l.r.legalizado)
    .map(({ r, tokens, rq }) => {
      const cerrada = rq ? (cerradas.get(rq) ?? []).find((c) => tokensComunes(tokens, tokensTercero.get(c.tercero) ?? []) >= 2) ?? (cerradas.get(rq) ?? [])[0] : undefined;
      if (cerrada) {
        return {
          registro: r,
          motivo: "legalizado_en_netsuite" as const,
          detalle: `Legalizado en NetSuite con ${cerrada.documento}${cerrada.fecha ? ` (${cerrada.fecha.split("-").reverse().join("/")})` : ""}`,
          tercero: cerrada.tercero,
        };
      }
      const t = terceros.find((x) => nombresCompatibles(tokens, tokensTercero.get(x.tercero) ?? []));
      if (t) {
        return {
          registro: r,
          motivo: "tercero_sin_saldo" as const,
          detalle: esCero(t.diferencia)
            ? "El tercero no tiene saldo pendiente en NetSuite"
            : "El RQ no aparece entre las partidas pendientes del tercero en NetSuite",
          tercero: t.tercero,
        };
      }
      return { registro: r, motivo: "no_encontrado" as const, detalle: "No se encontró el colaborador en el reporte de NetSuite", tercero: null };
    });

  const porEstado = {
    conciliado: { n: 0, valor: 0 },
    diferencia_valor: { n: 0, valor: 0 },
    legalizado_en_plataforma: { n: 0, valor: 0 },
    sin_plataforma: { n: 0, valor: 0 },
    credito_sin_anticipo: { n: 0, valor: 0 },
  } satisfies Record<EstadoPartida, { n: number; valor: number }>;
  for (const p of partidas) {
    porEstado[p.estado].n++;
    porEstado[p.estado].valor = redondear(porEstado[p.estado].valor + p.valor);
  }

  const conDiferencia = terceros.filter((t) => !esCero(t.diferencia));
  return {
    terceros,
    conDiferencia,
    partidas,
    soloPlataforma,
    totales: {
      movimientos: movimientos.length,
      terceros: terceros.length,
      debito: redondear(terceros.reduce((s, t) => s + t.debito, 0)),
      credito: redondear(terceros.reduce((s, t) => s + t.credito, 0)),
      diferencia: redondear(terceros.reduce((s, t) => s + t.diferencia, 0)),
      partidas: partidas.length,
      porEstado,
      tercerosErrados: partidas.filter((p) => p.cruzaCon).length,
      registrosPlataforma: plataforma.length,
      soloPlataforma: soloPlataforma.length,
    },
  };
}

export const ESTADO_PARTIDA: Record<EstadoPartida, { label: string; descripcion: string; tono: "ok" | "atencion" | "revisar" }> = {
  conciliado: { label: "Conciliado", descripcion: "Pendiente en NetSuite y en la plataforma por el mismo valor", tono: "ok" },
  diferencia_valor: { label: "Valor distinto", descripcion: "Está en la plataforma, pero con otro valor", tono: "atencion" },
  legalizado_en_plataforma: {
    label: "Legalizado solo en plataforma",
    descripcion: "La plataforma lo da por legalizado, pero en NetSuite sigue abierto",
    tono: "revisar",
  },
  sin_plataforma: { label: "Sin registro en plataforma", descripcion: "Abierto en NetSuite y no aparece en la plataforma", tono: "revisar" },
  credito_sin_anticipo: {
    label: "Crédito sin anticipo",
    descripcion: "Legalización o reversión sin anticipo abierto que la respalde",
    tono: "revisar",
  },
};

export const MOTIVO_SOLO_PLATAFORMA: Record<MotivoSoloPlataforma, string> = {
  legalizado_en_netsuite: "Ya legalizado en NetSuite",
  tercero_sin_saldo: "Sin saldo en NetSuite",
  no_encontrado: "No está en NetSuite",
};
