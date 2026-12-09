# Gestión y legalización de anticipos

## Qué hace

Registro y seguimiento de **anticipos pendientes de legalizar**, por colaborador y requerimiento (RQ). Cada registro indica **qué falta** para legalizarlo, el estado de la gestión de cobro/contacto y las fechas. Además **cruza automáticamente cada nombre con el reporte de excolaboradores** (ver [06](06-importacion-retirados.md)) para marcar quién ya se retiró de la empresa y cuánto valor tiene pendiente.

## Acceso

Ruta `/ingresos-egresos/gestion-anticipos`, proceso `ingresos.gestion-anticipos`. La página exige acceso (`requireAcceso`); leer pide `ver` y crear, editar, legalizar, borrar o importar piden `usar`, tanto en las server actions como en RLS (`20261029160000_permisos_por_proceso.sql`). Con `ver` la tabla y el detalle se muestran sin acciones.

## Conexiones

| Conexión | Uso |
|---|---|
| Supabase BD (sesión del usuario) | CRUD sobre `anticipos.registros` (el cruce con excolaboradores lo hacen triggers en la BD) |
| Supabase BD (service role) | Solo en la importación de retirados |
| n8n / APIs externas | **Ninguna** |

## Modelo de datos

Tabla `anticipos.registros`:

| Columna | Tipo | Descripción |
|---|---|---|
| `id` | uuid | PK |
| `nombre` | texto (2–120) | Colaborador |
| `requerimiento` | texto (1–120) | RQ asociado |
| `falta` | enum `anticipos_falta_enum` | Qué falta para legalizar |
| `observacion_1` | enum `anticipos_observacion_1_enum` | Estado de la gestión de contacto |
| `observacion_2` | texto (≤ 500), opcional | Nota libre |
| `valor` | numeric(14,0) ≥ 0, opcional | Valor del anticipo en pesos (migración `20261103120000`). El formulario acepta `1500000`, `1.500.000` o `$ 1.500.000` |
| `fecha_rq` | fecha `YYYY-MM-DD` | **Fecha final** del anticipo (en la UI se llama así; la columna conserva el nombre). La **fecha máxima de legalización** no se guarda: es `fecha_rq + 8` días corridos (`fechaMaximaLegalizacion`). |
| `fecha_gestion` | fecha, opcional | Fecha de la última gestión |
| `nombre_normalizado` | generada | Nombre sin tildes/mayúsculas, tokens ordenados |
| `created_at/by`, `updated_at/by` | | Auditoría |

Existe una restricción de **unicidad** por colaborador + requerimiento (el código maneja el error `23505` con el mensaje "Ya existe un registro para este colaborador y requerimiento").

### Valores de `falta`

| Valor | Etiqueta |
|---|---|
| `no_ha_viajado` | No ha viajado |
| `soportes` | Soportes |
| `revisar_soportes` | Revisar soportes |
| `autorizacion_descuento_nomina` | Autorización descuento de nómina |
| `revisar_con_harold` | Revisar con Harold |
| `registrar` | Registrar |
| `revisar_descuento_nomina` | Revisar descuento de nómina |
| `devolucion` | Devolución |
| `legalizado` | Legalizado |

### Valores de `observacion_1`

`no_se_ha_contactado` (No se ha contactado) · `escrito_1_vez` · `escrito_2_veces` · `correo_al_colaborador` (Correo al colaborador) · `correo_al_lider` (Correo al líder).

## Operaciones (Server Actions, `src/lib/anticipos/actions.ts`)

Todas exigen sesión (`auth.getUser`) y validan con zod (`schema.ts`). Tras escribir, `revalidatePath("/ingresos-egresos/gestion-anticipos")`.

| Acción | Qué hace |
|---|---|
| `getAnticiposAll()` | Lee hasta **1.000** registros (`MAX_ANTICIPOS_ROWS`), más recientes primero. Una sola consulta: el cruce ya está guardado en cada registro, y los datos del excolaborador (cédula, nombre en el reporte, valor, observación, fecha de reporte) llegan por la FK `retiro_cedula`. Arma `es_retirado` y `retiro_info` (con nivel de coincidencia y tokens comunes/extra) |
| `createAnticipo` | Valida formulario, inserta con `created_by/updated_by` = usuario. Duplicado → error de campo |
| `updateAnticipo` | Actualiza todos los campos editables; fija `updated_by` |
| `deleteAnticipo(id)` | Elimina por UUID |
| `legalizeAnticipo(id)` | Atajo: pone `falta = legalizado` |

Validaciones: `fecha_rq` debe ser una fecha válida; `fecha_gestion` puede ir vacía (se guarda `null`).

## Interfaz

`src/components/anticipos/` — mismo esquema que [Servicios públicos](07-servicios-publicos.md) (reusa `Indicador`, `FiltroSelect` y `AlertaIndicador` de `servicios-publicos/bits.tsx`).

- **Semáforo** (`src/lib/anticipos/seguimiento.ts`, única fuente de la regla): *Legalizado* (falta = `legalizado`, que solo pone el botón "Legalizar"), *En plazo* (hoy ≤ fecha máxima de legalización) y *Vencido* (pasó la fecha máxima; muestra "Vencido N días"). La fecha de gestión y la observación no cierran el anticipo ni detienen el conteo: mientras no esté legalizado sigue en plazo o vencido. El formulario no ofrece "Legalizado" como falta (y el servidor lo rechaza); solo se llega ahí con "Legalizar". Ej.: fecha final 1 nov → máxima 9 nov → el 11 nov está vencido 2 días. "Hoy" lo calcula el servidor en hora de Colombia. Lo usan la tabla, los indicadores, el detalle y el Excel.
- **Indicadores** clicables (filtran la tabla): vencidos, sin resolver (con su valor), devoluciones, legalizados (% del total) y excolaboradores (valor pendiente según el reporte de Contabilidad).
- **Tabla** (`anticipos-tabla.tsx`) ordenada por semáforo por defecto (vencidos primero, el más antiguo arriba); clic en un encabezado ordena asc → desc → por defecto. Las columnas se reparten el ancho disponible (`table-fixed`, sin scroll horizontal desde 720 px) y se ajustan arrastrando el borde del encabezado o con las flechas; el ancho se guarda en `localStorage` y doble clic lo restablece. Tabla con búsqueda y filtros por seguimiento, falta, observación 1 y tipo de colaborador. Pinta 50 filas y "Mostrar más". El pie muestra el conteo y el valor total de lo filtrado. "Legalizar" al final de cada fila pendiente.
- **Panel lateral** (`anticipo-sheet.tsx`): al hacer clic en una fila muestra el detalle (datos, observación 2 y el reporte de Contabilidad si es excolaborador) con Legalizar / Editar / Eliminar. *Editar* cambia el mismo panel al formulario; *Nuevo registro* también abre en el panel.
- **Descargar Excel** con las filas filtradas, en el orden de la tabla.
- Botón **Importar/Actualizar retirados** (ver [06](06-importacion-retirados.md)).

## Cruce con excolaboradores

El resultado se **guarda en el registro** (migración `20261029190000`): `retiro_cedula` (FK a `anticipos.retirados`), `retiro_nivel`, `retiro_tokens_comunes`, `retiro_tokens_extra` y `es_retirado` (generada: `retiro_cedula is not null`). La página no cruza nada al cargar; se recalcula solo cuando algo lo puede cambiar:

| Evento | Trigger | Alcance |
|---|---|---|
| Insertar un registro o cambiarle el `nombre` | `registros_marcar_retiro` (before, por fila) → `anticipos.match_colaborador_retirado` | Solo ese registro |
| Importar, editar o borrar excolaboradores | `retirados_recalcular_registros` (after, por sentencia) → `private.recalcular_retiros()` | Todos los registros; solo escribe los que cambian (~10 ms) |

Los recálculos no tocan `updated_at` (su trigger solo reacciona a las columnas que edita el usuario). Si hiciera falta forzar un recálculo: `select private.recalcular_retiros();`.

El algoritmo de coincidencia (`anticipos.match_colaborador_retirado` / `_batch`):

1. **Normaliza** nombres: minúsculas, sin tildes (`á→a`, `ñ→n`), sin símbolos, separa en tokens.
2. Compara contra `anticipos.retirados.nombre`. Un candidato es válido si **todos los tokens del nombre buscado están en el del reporte**.
3. Clasifica el **nivel**: `exacto` (mismos tokens en el mismo orden) → `exacto_inverso` (orden "apellido nombre") → `parcial`.
4. Por cada nombre consultado conserva el **mejor candidato** (`row_number`): primero el nivel, luego el que tenga **menos tokens extra** (segundo nombre/apellido), luego la cédula menor.

El resultado incluye `tokens_comunes` y `tokens_extra` para que el usuario pueda **desambiguar** coincidencias parciales.

## Archivos fuente

- Página: `src/app/(app)/ingresos-egresos/gestion-anticipos/page.tsx`
- UI: `src/components/anticipos/` (`anticipos-page`, `anticipo-sheet`, `anticipos-form`, `badges`, `legalizar-boton`, `tour`, `importar-retirados/`)
- Lógica: `src/lib/anticipos/{actions,schema,format,seguimiento,export-excel}.ts`
- SQL: `supabase/migrations/20261016120000_match_colaborador_retirado.sql`, `…130000_match_colaborador_retirado_batch.sql`, `20261029150000_retirados_tokens.sql`, `20261029190000_registros_retiro_materializado.sql`

## Hallazgos

1. **Límite silencioso de 1.000 registros**: si se supera, los más antiguos dejan de verse.
2. ~~El cruce se ejecutaba en cada carga~~: resuelto, ahora se guarda en el registro (ver [Cruce con excolaboradores](#cruce-con-excolaboradores)).
3. Una coincidencia `parcial` puede ser un falso positivo (homónimos): el campo `es_retirado` es `true` para cualquier nivel, incluida la coincidencia parcial.
4. El enum `revisar_con_harold` contiene un nombre propio; un cambio de responsable exige migración.
5. Migración de la tabla, enums y políticas no versionadas en el repo.

## Conciliación anticipos 1330 (provisional)

Página aparte, `/ingresos-egresos/conciliacion-anticipos`, mientras Contabilidad la valida; luego se integrará como pestaña de esta página. Usa el mismo proceso de permisos (`ingresos.gestion-anticipos`, nivel `ver`) y no escribe nada: en `navigation.ts` lleva `compartePermisos` para no salir repetida en el editor de permisos.

Reemplaza la tabla dinámica + BUSCARV manual. El BUSCARV traía la **primera** fila de la plataforma con el mismo nombre, así que un colaborador con varios anticipos abiertos quedaba explicado con uno solo. Aquí la diferencia de cada tercero se descompone en sus **partidas pendientes** y cada una se cruza con su propio registro.

- **Entrada**: el Excel del reporte de NetSuite de la 1330 (se busca la hoja con `TERCERO`, `DEBITO COP` y `CREDITO COP`). Se lee en el navegador. La plataforma son los registros actuales de esta página (incluidos los legalizados); si el archivo trae una hoja con `Colaborador` y `Requerimiento` (el Excel que descarga esta página), se puede elegir usarla.
- **Llave de cada movimiento**: en *Viáticos / Legalización* con débito, el número del documento (es el *Requerimiento* de la plataforma, p. ej. 18486); si no, el RQ citado en la nota (`RQ 17733`, `REQ 26.785.797`). Un movimiento que cita varios RQ se reparte entre ellos.
- **Partidas por tercero** (agrupado por la columna TERCERO, como la tabla dinámica): los movimientos con la misma llave se netean. Débito y crédito de igual valor con RQ distinto se cruzan con advertencia (RQ mal digitado). Los movimientos sin llave se cruzan por valor exacto, luego contra partidas con llave del mismo valor y al final en orden de fecha. Un tercero sin diferencia no lista partidas. La suma de las partidas es siempre la diferencia del tercero.
- **Tercero errado**: partidas de igual valor y signo contrario en dos terceros con la misma llave, nombres compatibles o un tercero en blanco.
- **Cruce con la plataforma**: por RQ (y nombre compatible), por número de documento (p. ej. diarios 1587830) y, por último, por nombre y valor solo con registros cuyo RQ no exista en NetSuite.
- **Estados**: *Conciliado*, *Valor distinto*, *Legalizado solo en plataforma* (sigue abierto en NetSuite), *Sin registro en plataforma*, *Crédito sin anticipo*. Además se listan los registros **pendientes en la plataforma sin saldo en NetSuite** (casi siempre ya legalizados en NetSuite, con el documento que los legalizó).
- **Excel**: Resumen, Partidas pendientes (una fila por partida con Falta y observaciones), Terceros con diferencia y Solo en plataforma.

Archivos: `src/lib/anticipos/conciliacion/{conciliar,leer,excel}.ts`, `src/components/anticipos/conciliacion/conciliacion-page.tsx`.

### Validación con el archivo de Paola (07/12/2026)

*Conciliación Anticipos Trabajadores 1330 - 07-12-2026.xlsx*: 6.006 movimientos, 1.440 terceros, diferencia $287.578.450. La página la explica con 22 partidas que suman exactamente ese valor, y coincide con las anotaciones manuales:

| Caso | Manual | Página |
|---|---|---|
| Castro Díaz María Paz | 18485 (840.000) y 18475 (2.140.000) | Igual, las dos conciliadas |
| García Ramos Johan Camilo | 18760 por 840.000 | 18760 (420.000, conciliado) **y** 17206 (420.000), legalizado en la plataforma ("Registrar - tiene mayor valor") pero abierto en NetSuite |
| Navia Charria | 1587830 y 1650762 | Igual, cruzados por número de diario |
| Espinosa Toledo / (en blanco) | "falta tercero en el anticipo" | Tercero errado: 17456 quedó sin tercero |
| Ardila Quiroga / Santa Elena | "cruza con" | Tercero errado por RQ 70.603.281 |
| López Flórez (con y sin NIT) | "mal el tercero" ±74.000 | Tercero errado, las tres partidas |
| Tapias Sánchez −200.000 | "diario 1680090 anularlo" | Créditos de más: 1580242 y 1680090 contra un débito de 200.000 |
| Restrepo Mesa 420.000 | "no cuadra - revisar" | Diario 1833562 es una legalización registrada como débito |

Además salieron 38 registros pendientes en la plataforma que NetSuite ya legalizó (p. ej. 17180, 17179, 17204), para marcarlos como legalizados.
