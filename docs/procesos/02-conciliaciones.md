# Conciliaciones bancarias por país

## Qué hace

Permite al equipo contable **conciliar el extracto bancario de un período** (y opcionalmente el reporte previo) para un banco de un país. El portal no concilia nada por sí mismo: sube los archivos, ejecuta el **workflow de n8n configurado para ese banco** y entrega al usuario el Excel que n8n devuelve.

| País | Ruta | Estado |
|---|---|---|
| Colombia (`CO`) | `/conciliaciones/colombia` | Implementado |
| Uruguay (`UY`) | `/conciliaciones/uruguay` | Implementado |
| Ecuador (`EC`) | `/conciliaciones/ecuador` | Implementado |
| Chile (`CL`) | `/conciliaciones/chile` | Solo placeholder |
| México (`MX`) | `/conciliaciones/mexico` | Implementado (particularidades por banco) |

Las páginas implementadas usan el mismo componente `ConciliacionesPageClient`. Algunos bancos tienen **particularidades** que agregan pasos a la UI (ver más abajo).

Fuera de los países está la **conciliación de asientos de diario vs balance** (`/conciliaciones/asientos-diario`), con su propio flujo: ver [Asientos de diario](#asientos-de-diario). También la **Conciliación 1305** (`/conciliaciones/cartera-1305`): terceros con saldo negativo en la cartera a una fecha de corte, ver [Conciliación 1305](#conciliación-1305).

## Acceso

Un proceso por país (`conciliaciones.colombia`, `conciliaciones.mexico`…). La página llama a `requireAcceso` y devuelve 404 sin acceso; las tres APIs (`upload-url`, `conciliar`, `convertir-txt`) resuelven el proceso con el `pais` del body y exigen nivel `usar`. Con `ver` se ven los bancos pero el botón de procesar queda deshabilitado.

## Flujo del usuario

1. Elige el **banco** (combobox; lista desde BD, solo bancos activos del país). Cambiar de banco limpia el resultado. Debajo aparece el **periodo vigente** del banco ("Conciliando noviembre 2026", cierre previsto el 3 de diciembre) y, con nivel `usar`, los botones **Cambiar periodo** y **Realizar cierre** (ver [Periodo por banco](#periodo-por-banco)).
2. Sube el **Extracto bancario** (obligatorio) y, si la tiene, la **Conciliación anterior (Excel de contadores)** (opcional). El extracto acepta `.xlsx`, `.xls`, `.csv`; la conciliación anterior solo `.xlsx` (se valida al elegirla y antes de enviar). Máx. 10 MB c/u.
3. Pulsa **Procesar conciliación**. Se ve el estado "Procesando…" mientras n8n trabaja en segundo plano (la página consulta el resultado cada 4 s).
4. Al terminar, aparece **Descargar** con el Excel resultante. Se puede cancelar quitando el archivo o el banco (aborta las peticiones en curso).

## Flujo técnico

```mermaid
sequenceDiagram
    participant B as Navegador
    participant U as /api/conciliaciones/upload-url
    participant S as Storage (conciliaciones-uploads)
    participant C as /api/conciliaciones/conciliar
    participant D as BD (conciliacion_bancos)
    participant W as n8n (webhook del banco)

    loop por cada archivo (principal, previo)
        B->>U: {pais, kind, filename, contentType, size}
        U-->>B: URL firmada + path
        B->>S: PUT archivo
    end
    B->>C: {pais, banco, bancoNombre, paths, nombres}
    C->>D: getBancoPorSlug(pais, banco) → webhook_url
    C->>S: download principal (+ previo)
    C->>W: POST multipart (x-webhook-secret)
    W-->>C: 202 recibido
    C->>S: remove archivos (best-effort)
    C-->>B: 202 { jobId }
    W->>S: PUT Excel + estado.json (URLs firmadas)
    loop cada 4 s
        B->>C: GET ?job=jobId
        C->>S: ¿estado.json?
        C-->>B: 202 pendiente | Excel (attachment) | error
    end
```

### Paso 1 — `POST /api/conciliaciones/upload-url`

Archivo: `src/app/api/conciliaciones/upload-url/route.ts`

- Requiere sesión (`getClaims`). Valida el cuerpo: `pais`, `kind` (`principal` | `previo`), `filename`, `contentType`, `size`.
- Rechaza tamaño > 10 MB (413) y tipo no soportado (415). Para `kind = previo` solo admite `.xlsx`.
- Genera la ruta `{userId_saneado}/{kind}/{uuid}.{ext}` en el bucket **`conciliaciones-uploads`** y pide una URL firmada con el cliente admin. Devuelve `{url, path, token, bucket, expiresIn: 300}`.

### Paso 2 — Subida directa

El navegador hace `PUT` del archivo a la URL firmada (no pasa por Next).

### Paso 3 — `POST /api/conciliaciones/conciliar`

Archivos: `src/app/api/conciliaciones/conciliar/route.ts`, `src/lib/conciliaciones/conciliar.ts`, `src/lib/conciliaciones/bancos.ts`

La conciliación es **asíncrona**: n8n Cloud corta en 100 s cualquier respuesta de webhook (Cloudflare 524) y un banco con muchos días de NetSuite tarda más.

1. Valida sesión y cuerpo. `maxDuration = 120` s.
2. Comprueba que `storagePathPrincipal` (y `storagePathPrevio`) empiecen por `{userId}/principal/` o `{userId}/previo/` y no contengan más `/`. Si no: 403 `storage_unauthorized`. Si hay previo y su nombre original no es `.xlsx`: 415 `invalid_type`.
3. Busca el banco (`getBancoPorSlug`) en `conciliaciones.bancos` por `pais` + `slug`. Si no existe o `activo = false`: 400 `upstream_config`.
4. `iniciarConciliacion(...)`:
   - Descarga cada archivo del bucket con el cliente admin y los **revalida** (no vacío, ≤ 10 MB, tipo).
   - Crea un `jobId` y dos URLs firmadas de subida en `{userId}/resultado/{jobId}.xlsx` y `.json`.
   - Arma `FormData` (con `resultUploadUrl` y `statusUploadUrl`) y hace `POST` al `webhook_url` con `x-webhook-secret`; espera el **202** de n8n (timeout 60 s).
5. Borra los archivos de entrada y responde `202 { jobId }`.

### Paso 4 — `GET /api/conciliaciones/conciliar?pais=&job=`

El navegador consulta cada 4 s (máx. 15 min). La ruta exige el mismo acceso `usar` del país y arma la ruta del resultado con el usuario de la sesión (nadie lee el de otro).

- Sin `{jobId}.json` todavía: `202 { status: "pending" }`.
- Estado `{ ok: false, error }`: devuelve `{ error, code: "upstream_status" }` (502) con el mensaje de n8n.
- Estado `{ ok: true, fileName, nuevos, existentes, fueraPeriodo }`: devuelve el Excel con `Content-Disposition` y los headers `X-Registros-*`, como antes.
- Al leer el resultado borra los dos archivos; los que queden huérfanos los borra la limpieza diaria del bucket.

## Contrato con n8n

**Request** (`multipart/form-data`), método `POST`, header `x-webhook-secret: <N8N_WEBHOOK_SECRET>`:

| Campo | Tipo | Descripción |
|---|---|---|
| `pais` | texto | `CO`, `UY`, `EC`… |
| `banco` | texto | slug del banco (`conciliacion_bancos.slug`) |
| `bancoNombre` | texto | nombre visible |
| `periodo` | texto | mes que se concilia, `YYYY-MM` |
| `periodoDesde` | texto | primer día del mes, `YYYY-MM-DD` |
| `periodoHasta` | texto | último día del mes, `YYYY-MM-DD` |
| `periodoCierre` | texto | fecha de cierre prevista, `YYYY-MM-DD` (solo si el banco tiene periodo configurado) |
| `file` | archivo | extracto bancario (obligatorio) |
| `previous` | archivo | conciliación anterior de los contadores, `.xlsx` (opcional; solo si se subió) |
| `resultUploadUrl` | texto | URL firmada de Supabase donde n8n sube el Excel (`PUT`) |
| `statusUploadUrl` | texto | URL firmada donde n8n sube el estado JSON (`PUT`, `application/octet-stream` porque el bucket no admite `application/json`) |

**Response:** `202 { ok, executionId }` en cuanto n8n recibe los archivos (nodo *Responder recibido*). Al terminar, n8n sube el Excel (*Subir Excel*) y luego el estado `{ ok: true, fileName, nuevos, existentes, fueraPeriodo }` (*Subir estado*). Si falla cualquier nodo del orquestador (salida de error → *Subir error*), sube `{ ok: false, error }`. Ya no hay modo síncrono: sin esas URLs, n8n responde 202 pero no tiene dónde dejar el resultado.

> Todos los bancos apuntan al mismo webhook (`/webhook/reconciliation`). **n8n elige el adapter del banco según el campo `banco` (slug)**, por configuración en n8n; la lógica de conciliación vive allí, no en este repo. Un banco nuevo solo necesita su fila en `conciliaciones.bancos` con un slug que coincida con su adapter.

## Datos

Tabla `conciliaciones.bancos` (esquema desde `types/supabase.ts`):

| Columna | Descripción |
|---|---|
| `id` | UUID |
| `pais` | `CO`, `UY`, `EC`, … |
| `slug` | Identificador del banco dentro del país |
| `nombre` | Nombre visible |
| `descripcion` | Texto bajo el combobox |
| `webhook_url` | **URL completa del webhook n8n** de ese banco |
| `es_particular` | Marca el banco como caso particular; la UI muestra una insignia |
| `activo` | Si está habilitado |
| `orden` | Orden de aparición |

Lectura de la lista (`getBancosPorPais`): cliente admin, solo activos, ordenados por `orden` y `nombre`, **sin exponer `webhook_url`**, cacheada 60 s (`conciliacion-bancos`).

### Cómo agregar o cambiar un banco

Insertar o editar una fila en `conciliaciones.bancos` (`pais`, `slug`, `nombre`, `webhook_url`, `activo = true`, `orden`). No requiere despliegue; aparece en la UI en ≤ 60 s por la caché. Para desactivarlo: `activo = false`.

## Periodo por banco

Los contadores definen en el portal, **por banco**, el mes que concilian y la fecha en que planean cerrarlo (p. ej. noviembre, cierre el 3 de diciembre). Solo cuentan los registros con fecha dentro del mes del periodo; los de otros meses (p. ej. octubre en un extracto de noviembre) se descartan **en n8n**.

- **Dónde se configura:** sección "Banco a conciliar" → **Cambiar periodo** (nivel `usar` del país). Server action `guardarPeriodoBanco` (`src/lib/conciliaciones/actions.ts`); escribe con el cliente admin e invalida la caché `conciliacion-bancos`.
- **Datos:** columnas `periodo` (primer día del mes), `periodo_cierre`, `periodo_actualizado_por`, `periodo_actualizado_en` en `conciliaciones.bancos` (migración `20261109140000_conciliaciones_periodo_banco.sql`). El cierre no puede ser antes del último día del mes.
- **Regla** (`src/lib/conciliaciones/periodo.ts`):
  - con periodo configurado → se concilia ese mes **hasta que alguien realiza el cierre**, aunque la fecha de cierre ya haya pasado (el portal la muestra como *vencido hace N días*). Se puede volver a un mes anterior con **Cambiar periodo**.
  - sin configurar → se concilia el **mes en curso** (fecha de hoy en la zona horaria del país).
- **Realizar cierre:** server action `realizarCierreBanco`. Pasa el banco al mes siguiente con el mismo margen de días tras fin de mes (noviembre con cierre el 5/12 → diciembre con cierre el 5/01). Recibe el mes que el contador ve; si ya no coincide con el de la BD (otro cerró antes), no avanza.
- **n8n:** el servidor (no el navegador) calcula el periodo y lo envía como `periodo`, `periodoDesde`, `periodoHasta` y `periodoCierre` a `/webhook/reconciliation` y a los webhooks de unificación (`banorte-txt-a-excel`, `unificar-extractos`). Cada flujo debe filtrar las filas del extracto con `periodoDesde ≤ fecha ≤ periodoHasta` antes de conciliar y, si quiere, informar las descartadas en `X-Registros-Fuera-Periodo`. La conciliación anterior (`previous`) no se filtra: trae los pendientes de meses previos.
  - En el orquestador `Reconciliation (Webhook)`: **Classify Files** fuerza `overrides.netsuite.desde/hasta` al mes del periodo, así todos los adapters consultan NetSuite solo en ese mes (hasta fin de mes cuando ya pasó; si el mes sigue en curso, cada adapter usa su tope por defecto). **Apply period** descarta además **siempre** los registros de NetSuite con fecha contable fuera del mes, aunque crucen por llave: una referencia de otro mes puede repetirse en este y cruzar mal.
  - México: los adapters consultan NetSuite **hasta ayer** (como el adapter General), aunque el extracto llegue a una fecha anterior; lo posterior al extracto sale como *Solo en NetSuite*. Banorte ubica el extracto en el periodo por **Fecha Abono** (lo que entró a la cuenta en el mes) y consulta NetSuite solo del día 1 del mes en adelante. Una venta del 30/10 abonada el 03/11 sale en noviembre como *Banco sin contabilidad*: su registro contable es de octubre y no se cruza con otro mes.
  - Excel: la columna **G = Cuenta** (cuenta contable del banco en NetSuite) va antes de *ID Interno*. Un archivo anterior con el layout viejo (G = ID Interno) se sigue actualizando con su layout, sin la columna.

## Particularidades por banco

Se declaran en `src/lib/conciliaciones/particularidades.ts` (clave `PAIS:slug`).

### Conversión TXT → Excel (México · Banorte)

Banorte entrega el extracto en uno o varios `.txt`. Con el banco `bananorte-mexico`, dentro de **Archivos a conciliar** aparece una línea discreta: "¿El extracto viene en uno o varios .txt? Convertir a Excel" (opcional). La conciliación queda en dos pasos:

1. **Paso 1 — conversión.** El usuario elige uno o varios `.txt` (input `multiple`; hasta 31 archivos y 4 MB en total, porque van directo en el cuerpo, sin Storage). `POST /api/conciliaciones/convertir-txt` (multipart: `pais`, `banco`, `files[]`) los reenvía a `/webhook/banorte-txt-a-excel` como `file_0`, `file_1`, … con `x-webhook-secret`; timeout 120 s.
   - **OK:** n8n devuelve un `.xlsx` consolidado y los headers `X-Archivos`, `X-Registros`, `X-Total-Neto`, `X-Alertas`, `X-Errores`, `X-Duplicados-Omitidos` y `X-Archivos-Error` (`[{archivo, error}]` con `encodeURIComponent`). La ruta los reenvía y la UI muestra el resumen y la lista de TXT que no se pudieron leer. El Excel se carga como **Extracto bancario** con el nombre `banorte_extracto.xlsx` y se puede descargar.
   - **Error:** el cuerpo es JSON `{ error, archivosConError[] }`; la UI muestra "Falló el paso 1 (conversión de TXT)" con el detalle por archivo.
2. **Paso 2 — conciliación.** Es el flujo normal (**Procesar conciliación** → `/webhook/reconciliation` con `banco=bananorte-mexico`, `file=banorte_extracto.xlsx` y `previous` si se subió). El botón muestra "Paso 2 de 2 · Conciliando…" y, si falla, "Falló el paso 2 (conciliación)". Timeout de 280 s (la función tiene `maxDuration = 300`).

La configuración está en `src/lib/conciliaciones/particularidades.ts` (bancos con TXT y nombre del Excel) y la URL del webhook en `src/lib/conciliaciones/convertir-txt.ts` (solo servidor).

### Unificar reportes diarios en Excel (México · resto de bancos)

Los demás bancos de México entregan un reporte por día. Con cualquier banco `MX` distinto de `bananorte-mexico` aparece la línea "¿Tienes varios reportes diarios en Excel? Unificar en un Excel" (opcional). Es el mismo flujo de dos pasos que Banorte, pero con `.xlsx`/`.xls`:

1. **Paso 1 — unificación.** Misma ruta `POST /api/conciliaciones/convertir-txt` y mismos límites (31 archivos, 4 MB en total). Se reenvía a `/webhook/unificar-extractos` como `file_0`, `file_1`, … con `pais` y `banco`; se espera la misma respuesta (`.xlsx` + headers `X-*`, o JSON `{ error, archivosConError[] }`). El Excel unificado se carga como extracto con el nombre `<slug>_extracto.xlsx`.
2. **Paso 2 — conciliación.** Igual que arriba, con el Excel unificado.

La regla por país está en `PAISES_UNIFICAR_EXCEL` (`particularidades.ts`) y la URL en `WEBHOOKS_UNIFICAR_EXCEL` (`convertir-txt.ts`). Un banco con conversión propia en `BANCOS_CON_CONVERSION` tiene prioridad. Las extensiones admitidas salen de `ConversionConfig.extensiones`.

### Banamex 387 (México · pagos referenciados)

Slug `banamex-387-mexico`. El banco entrega un reporte por día en `.csv` separado por `;` (o Excel) con `NUMERO; FECHA DE CORTE; LIMITE DE PAGO; REFERENCIA 1; REFERENCIA 2; TIPO DE PAGO; SUCURSAL; CAJA; IMPORTE; AUTORIZACION; IDENTIFICACION`.

- **Unificación:** mismo paso 1 que el resto de México, pero acepta también `.csv` (`BANCOS_CON_CONVERSION["MX:banamex-387-mexico"]`). En n8n, *Util | Unificar extractos Excel* acepta `.csv`; *Extract from File* detecta el separador.
- **Adapter n8n:** `Adapter | Banamex 387 MX` (carpeta Contabilidad / Mexico), registrado en `bank_registry` con `cuentas = 1387` y `cuenta_netsuite = 11130105` (BANAMEX 1387 $). El archivo no trae número de cuenta: el adapter usa el del registro.
- **Campos del banco:** fecha = `FECHA DE CORTE` (`AAMMDD`, 261107 → 07/11/2026), importe = `IMPORTE` (crédito), autorización = `AUTORIZACION` (va en *Descripcion*), llave = `IDENTIFICACION`.
- **Cruce:** `IDENTIFICACION` = número de pedido, que en NetSuite está en `custbody_pedido` (y `externalid`) de la *Venta de Contado* (CashSale). Se compara solo con dígitos y sin ceros a la izquierda. NetSuite se consulta con el mismo esquema que los demás adapters (todas las transacciones contabilizadas en la cuenta).

### Banamex 681 (México · extracto Kyriba + TXT de domiciliación)

Slug `banamex-681-mexico`. Una sola conciliación con dos fases: el **extracto** (archivo principal: reporte Kyriba, hoja `Maestra`, cuenta `BNM MXN 681`) y, opcional, los **TXT diarios de domiciliación** (`.dom` / `.txt`, hasta 31). Este banco no usa la unificación de Excel de México.

- **Adapter n8n:** `Adapter | Banamex 681 MX` (Contabilidad / Mexico), en `bank_registry` con `cuentas = BNMMXN681`, `cuenta_netsuite = 11130103` (BANAMEX 8681 $) y `archivos` con la regla `domiciliacion` (`camposRegex ^domiciliacion_\d+$`, `multiple`, `opcional`).
- **Orquestador:** *Classify Files* acepta reglas `multiple: true` (todos los binarios que coinciden pasan como `rol_0`, `rol_1`, …) y `camposRegex`. Sin `archivos` configurados no cambia nada.
- **Documentos de NetSuite:** la query trae todo lo contabilizado en la 11130103, sin filtrar por tipo (noviembre 2026: Venta de Contado, Pago, Depósito de cliente, Diario). **Faltan las transferencias de fondos** (p. ej. `Transfer` 61783290, 10/11/2026, traspaso de 5.530.000): probado el 17/11/2026, SuiteQL devuelve 0 transacciones `Transfer` en toda la historia y ninguna línea contable de la 61783290, aunque los demás documentos del mismo Excel de la contadora sí salen por ID. Se descartó que fuera un problema de idioma: `type` es un código interno en inglés y se probó también como `Transferencia`, `FundsTransfer`, `TRNFR`, `recordtype`, `abbrevtype`, `BUILTIN.DF(t.type) LIKE '%TRANSF%'`, la tabla `transfer` y el número de documento `7246` (salen 11 documentos de otros tipos con ese número, ninguno transferencia). En noviembre la integración ve 22 tipos y ninguno es transferencia, y entre los ID 61783280 y 61783298 faltan justo 61783289 a 61783293: existen pero el rol no los ve. Es el mismo permiso que falta en asientos de diario: **agregar *Transferir fondos* (Ver) al rol de la integración en NetSuite**. Cuando exista, la query actual las trae sin cambios.
- **App:** en Banamex 681 aparece la fila "¿Tienes los TXT de domiciliación? Agregar TXT" (`DomiciliacionRow`). Se suben por Storage (`upload-url` con `kind = domiciliacion`) y `POST /api/conciliaciones/conciliar` los recibe en `domiciliacion: [{ storagePath, originalName }]`; n8n los recibe como `domiciliacion_0..n`. Config en `BANCOS_CON_DOMICILIACION` (`particularidades.ts`).

**Fase 1 — extracto (no se usa Flow Id).** `Referencia` = `<texto libre>; <16 dígitos>`. Los 16 dígitos son prefijo (8) + folio (8): prefijo `00000859` (orden de abono / SPEI) o `NN` + `AAMMDD` de la fecha (depósito). Llave = `FOLIO` + folio sin ceros a la izquierda, que es el **memo** del Pago / Depósito de cliente en NetSuite (`0000085900685571` → `685571`). Si el prefijo no valida, el movimiento queda sin llave. Las liquidaciones `ABONO LIQ DOMI …` y los `DEVOL/REVERSO` de domiciliación no tienen un registro NetSuite propio: quedan visibles con una llave descriptiva (`LIQ DOMI TARJ BNM ARCH01 20261104`) que no cruza.

**Fase 2 — TXT de domiciliación.** Reemplaza el Excel *Domi fórmulas* (hoja `Domi`, sin títulos de columna). Registros de detalle tipo `02` de 400 caracteres; posiciones base 1 tomadas de sus fórmulas:

| Campo | Fórmula del Excel | Lectura en el adapter |
|---|---|---|
| Codigo Respuesta | `MID(A,275,5)` | `00` = cobrado; otro = rechazado (registro tipo `31`), sale *No aplica* |
| Cuenta Cliente | `MID(A,78,18)` | CLABE / cuenta (= `custbody_referencia` en NetSuite) |
| Importe | `MID(A,22,7)` → 5 enteros + 2 decimales | `MID(A,14,15) / 100`: mismo valor mientras sea < 100,000; la fórmula se rompe por encima |
| Pedido | `MID(A,148,8)` | **llave**: `PEDIDO` + pedido = `custbody_pedido` de la Venta de Contado |
| Plaza | `MID(C,4,3)` | dígitos 4–6 de la cuenta |
| Nombre | `MID(A,176,39)` | |
| Fecha | `MID(A,29,8)` | `AAAAMMDD` |

La columna J del Excel es un consecutivo tecleado (no fórmula) y no se usa. Control: la suma de los importes debe ser el total del registro final `09`; si no cuadra, la conciliación falla con el detalle. El registro `09` es obligatorio (sin él el TXT quedó cortado). Un TXT con el mismo contenido que otro de la misma corrida se omite (no duplica llaves `PEDIDO`) y un día sin cobros (solo encabezado y `09` en cero) no es error.

**Robustez (30/11/2026).**
- El bucket `conciliaciones-uploads` solo admite los MIME de `ACCEPTED_MIME_PREFIXES`; un `.txt` llega del navegador como `text/plain` y Storage lo rechaza (415). La página sube todo lo que no esté en esa lista como `application/octet-stream` (`contentTypeSubida`).
- Si la red corta una subida sin respuesta HTTP ("Failed to fetch"), la página la reintenta 3 veces con URL firmada nueva y, si sigue, dice que la red o una extensión bloquea la subida. La consulta del resultado tolera ~1 minuto sin red. El `POST` de conciliar no se reintenta (lanzaría una segunda corrida).
- En n8n, *Upload Excel*, *Upload state* y *Upload error* reintentan 3 veces y un fallo de *Upload Excel* va a *Upload error*, así la página recibe el error en vez de esperar 15 minutos. Con el TXT del 10/11/2026: 40 registros, 144,356.20 (= registro final), 38 cobrados → 38 Ventas de Contado conciliadas; los 2 rechazados no tienen venta en NetSuite.

### Inbursa 103 (México · cruce por 2 llaves)

Slug `inbursa-103-mexico`. Excel *Estado de Cuenta Individual* con la línea `Cuenta: 036180120145500103` y el encabezado `Fecha | Referencia | Ref. Externa | Referencia Leyenda | Ref. Numerica | Movimiento | Cargo | Abono | Saldo | Ordenante | Clave de Rastreo`. Usa la unificación de Excel de México como el resto.

- **Adapter n8n:** `Adapter | Inbursa 103 MX` (carpeta Contabilidad / Mexico), registrado en `bank_registry` con `cuentas = 036180120145500103` y `cuenta_netsuite = 11130101` (INBURSA 500103 $).
- **Campos (marcados por la contadora):** `Fecha`, `Referencia`, `Ref. Externa`, `Referencia Leyenda`, `Cargo`, `Abono`, `Ordenante`, `Clave de Rastreo` (los de referencia van en *Descripcion*). Se descartan *SALDO INICIAL* y *Totales*.
- **Sentido:** `Cargo` = salida (Débito, monto negativo); `Abono` = entrada (Crédito, positivo).
- **Llaves:** `Referencia` y `Ref. Externa` (columnas resaltadas). Del lado de NetSuite se buscan en `memo`, `otherrefnum` y `custbody26` (*Número de autorización* del Pago de factura). En los pagos a proveedores, `Referencia` (`24703FS01224212319`) es idéntica a `custbody26`. En el resto la referencia aparece **dentro del memo** (Pago de factura, Diario), no idéntica: `E 10087025 SP15270` ↔ memo `E 10087025`; `Eva 5741` ↔ `DEVOLUCIÓN EVA-5741 …`.
- **Cruce (en el *Normalize* del adapter).** Cada movimiento prueba primero `Referencia` y, si no cruza, `Ref. Externa`. Siempre exige el mismo sentido (cargo ↔ registro con crédito en la cuenta). Las reglas van en orden y cada una solo toma lo que las anteriores dejaron libre:

  | Regla | Qué cruza | Columna *Cruce* |
  |---|---|---|
  | R1 | Llave exacta y mismo monto, 1 a 1 | `Referencia` / `Ref. Externa` |
  | R2 | Llave exacta, **un movimiento contra varios registros** que suman el monto: todos los de esa llave o, si no suman, el subconjunto que sí. Ejemplo: `24703FS01226666718` es un cargo de 2,749.20 contra 27 *Pago de factura* con el mismo `custbody26`. | `Referencia · 27 registros` |
  | R3 | Llave contenida en el memo (≥ 5 caracteres con dígitos) o memo como inicio de la llave, con el mismo monto, 1 a 1 | `Referencia` / `Ref. Externa` |
  | R4 | Llave exacta con **monto distinto**: el registro o el grupo de esa llave que más se acerque (sale *Diferencia de monto*) | `… · monto distinto` |
  | R5 | **Sin llave**: mismo monto exacto, fecha a ≤ 3 días y único en los dos lados (un solo movimiento y un solo registro posibles). Ejemplo: banco "Devolucion" 776.00 ↔ Diario `DEVOLUCIÓN EVA-5854 …` 776.00. Si hay dos posibles, no cruza. | `Monto y fecha (sin referencia)` |

  Una palabra sin dígitos (p. ej. `Devolucion`) no cuenta como llave. Al cruzar, el movimiento y sus registros reciben la misma llave. *Merge Results* del orquestador no cambia: con varios registros los muestra como `(1/27) … (27/27)` y compara la suma. La columna *Cruce* del Excel dice qué regla cruzó cada movimiento, para que la contadora revise primero los de R4 y R5.
- **Lo que no cruza (noviembre 2026):** los traspasos internos ("Abono por traspaso"), comisiones e IVA, y las transferencias `24703TR…` de viáticos y nómina (`EVA…`, `SP…`) no tienen registro en NetSuite en la cuenta 11130101 en esas fechas. Quedan como *Solo en extracto*.
- **No cubierto:** varios movimientos del banco contra **un** registro NetSuite (un pago partido en dos cargos). *Merge Results* lo marcaría como *Flow Id repetido*. No apareció en los datos; habría que cambiar el orquestador.

### OXXO (México · reporte dLocal Go)

Slug `oxxo-mexico`. El extracto es el reporte *Transactions* de dLocal Go (pagos en OXXO), no un estado de cuenta bancario: una fila por cobro, encabezado en la fila 1, `Date` en formato `MM/DD/AAAA hh:mm:ss`.

- **Adapter n8n:** `Adapter | OXXO MX` (Contabilidad / Mexico), en `bank_registry` con `cuentas = OXXO` (el reporte no trae número de cuenta; el adapter pone `OXXO` en cada fila) y `cuenta_netsuite = 11300503` (PAGOS ONLINE : PAGOS ONLINE VARIOS : DLOCAL GO MX).
- **Campos (marcados en amarillo por la contadora):** `Invoice Id` (llave), `Description`, `Client Id`, `Payment Method`, `Client Last Name`. Van en *Descripcion* del Excel; el `Invoice Id` sale en la columna *Flow Id*.
- **Monto:** `Local Amount` (bruto, `MXN 3085.60`), que es el total de la Venta de Contado. `Balance Amount` es el neto y `Balance Fee` la comisión.
- **Cruce (en el *Normalize* del adapter):**
  1. `Invoice Id` = `custbody_referencia` de la *Venta de Contado*, o el número dentro del memo del *Depósito de cliente* (`8989465010868019`, `Pc Oct 31 8974756510841900`).
  2. Si el `Invoice Id` no está en NetSuite: el pedido de `Description` (`10710213 - 2 000 Timbres`) contra `custbody_pedido` (= `externalid`). La columna *Cruce* dice cuál usó.
  3. **Comisiones:** el adapter agrega una fila por día con la suma de `Balance Fee` de los cobros `COMPLETED` (llave `COMISIONES DLOCAL dd/mm/aaaa`, débito) contra el Diario `COMISIONES BANCARIAS DLOCAL dd/mm/aaaa`.
- **Otros estados** (`Status` distinto de `COMPLETED`) quedan como *No aplica*.
- **Prueba (17/11/2026, archivo de la contadora, 31/10 a 03/11):** 34 de 34 cobros cruzan por `Invoice Id` con el mismo monto (30 Ventas de Contado, 4 Depósitos de cliente). La comisión del 31/10 (1,861.31) cuadra exacta con el Diario 2005560. Los días 01/11 y 03/11 aún no tenían Diario de comisiones.

### Stripe (México · CSV de pagos)

Slug `stripe-mexico`. El extracto es el export *Payments* de Stripe en **CSV** (separado por `;` o `,`; si llega un Excel el adapter pide el CSV). Fechas en UTC (`Created date (UTC)`); el adapter las pasa a hora de México (UTC-6).

- **CSV diarios → uno solo (en la app, sin n8n):** la fila "¿Tienes varios CSV diarios? Unificar en un CSV" (`TxtConvertRow` con `formato = "csv"`, config en `BANCOS_CON_CONVERSION`) manda los archivos a `POST /api/conciliaciones/convertir-txt`, que para este formato no llama a n8n: `unificarCsv` (`src/lib/conciliaciones/unificar-csv.ts`) exige el mismo encabezado en todos (el que no coincide sale en la lista de errores), junta las filas y omite las repetidas por `id` (un pago en dos archivos cuenta una vez). Devuelve `stripe-mexico_extracto.csv` con `x-archivos`, `x-registros`, `x-duplicados-omitidos` y `x-total-neto` (suma de `Amount`), y queda cargado como extracto. Mismos límites que los TXT: 31 archivos, 4 MB en total.

- **Adapter n8n:** `Adapter | Stripe MX` (Contabilidad / Mexico), en `bank_registry` con `cuentas = STRIPE`, `cuenta_netsuite = 11300505` (PAGOS ONLINE : PAGOS ONLINE VARIOS : STRIPE MX) y `overrides = {"tolerancia":0.05}`.
- **Llave:** NetSuite no guarda el id de Stripe. La *Venta de Contado* trae el **correo del cliente** en `custbody_referencia` (= `Customer Email`), y suele quedar con fecha del día siguiente al pago. El cruce (*Normalize*) es 1 a 1:
  - **R1** correo + monto (diferencia ≤ 0.05) + fecha a ≤ 5 días, la más cercana.
  - **R2** correo con monto distinto.
  - **R3** sin correo: mismo monto y fecha cercana, solo si es único en los dos lados.
  - El registro cruzado recibe el id de Stripe (`py_…` / `ch_…`) como llave, que sale en la columna *Flow Id*. La columna *Cruce* dice la regla y el redondeo.
- **Redondeo:** NetSuite suma 1 a 4 centavos al total de la venta (11808.00 → 11808.02). Por eso *Merge Results* del orquestador lee `overrides.tolerancia` (por defecto 0.01, sin cambio para los demás bancos) y Stripe usa 0.05.
- **Comisiones:** una fila por día con `Fee + Taxes On Fee` (llave `COMISIONES STRIPE dd/mm/aaaa`) contra el Diario `COMISIONES BANCARIAS STRIPE dd/mm/aaaa`.
- **Monto:** `Amount` (bruto). `Status` distinto de `Paid` queda como *No aplica*; los reembolsos se anotan en *Descripcion*.
- **Prueba (17/11/2026, CSV de muestra del 27/10):** 16 de 16 pagos cruzan por correo y monto (6 con redondeo de 0.01 a 0.04). La comisión del 27/10 no cuadra con el Diario (1,901.47 vs 2,773.53) porque la muestra trae solo parte del día; falta validarla con el CSV completo del mes.

### EPAYCO (Colombia · Consolidado LATAM)

Slug `epayco-colombia`. El archivo es el **Consolidado LATAM** de Tesorería (hoja `Consolidado_LATAM`, ~49 mil filas, varios países y pasarelas; ~4.5 MB). Fechas como serial de Excel.

- **Adapter n8n:** `Adapter | ePayco CO` (Contabilidad / Adapters), en `bank_registry` con `cuentas = EPAYCO` y `cuenta_netsuite = 11300502` (PAGOS ONLINE : PAGOS ONLINE VARIOS : E PAYCO). Zona `America/Bogota`.
- **Qué se concilia:** solo las filas `Pais = Colombia` y `Plataforma = EpayCO Extracto`, que son los movimientos del saldo ePayco. `EpayCO_PSE` y `EpayCO Efectivo` (intentos de pago, muchos rechazados) no se concilian: se usan para completar cada abono con franquicia, respuesta, autorización y `Ref Cliente`.
- **Campos (en amarillo):** `Ref.Payco/Talon/Ticket_Number` (llave), `Plataforma`, `Fecha`, `Monto`, `Tipo Movimiento`. Van en *Descripcion*; la referencia sale en *Flow Id*.
- **Movimientos:**
  - `ABONO TRANSACCIÓN` (crédito): uno por referencia.
  - `COSTO PROCESAMIENTO EPAYCO` + `IVA COSTO PROCESAMIENTO EPAYCO` (débito): sumados por día, llave `COSTOS EPAYCO dd/mm/aaaa`.
  - `SOLICITUD DE RETIRO` y otros: cada uno con llave `<TIPO> <referencia>`.
- **Cruce:** la `Ref.Payco` es `custbody_ks_siigo_id_transaccion` del *Pago* o *Depósito de cliente* en NetSuite (el memo trae la factura, `PAGO PSE F952122093`). Si un abono no tiene esa referencia en NetSuite, cruza por monto exacto y fecha a ≤ 3 días, solo si es único en los dos lados. Un abono pagado en dos registros NetSuite se suma (Merge Results).
- **Prueba (17/11/2026, muestra del 12 y 13/11):** 36 de 36 abonos cruzan por `Ref.Payco` sin diferencias de monto (uno contra dos Pagos). Los costos diarios y el retiro no tienen registro en la 11300502 a esa fecha: salen como *Solo en extracto*. Si la retirada a banco es una *Transferencia de fondos*, la integración no la ve (mismo permiso que en Banamex 681 y asientos de diario).

## Asientos de diario

Concilia los **asientos de diario de un periodo contra el balance** (débito y crédito por cuenta). No depende de un país ni de un banco. Proceso de permisos: `conciliaciones.asientos-diario` (migración `20261112120000_conciliacion_asientos_diario.sql`, que además sube el límite del bucket `conciliaciones-uploads` a 50 MB).

### Flujo del usuario

1. Elige el **periodo** (`YYYY-MM`, por defecto el mes anterior) y la **subsidiaria** (lista de NetSuite, sin las de eliminación; por defecto SIIGO S.A.S). Deben ser los del balance.
2. Elige el **origen de los asientos**:
   - **Consultar NetSuite** (recomendado): n8n trae las líneas contabilizadas del periodo contable y la subsidiaria. Un mes de SIIGO S.A.S (~2,1 millones de líneas) tarda ~45 s.
   - **Subir archivo**: el Excel de *Auditoría Asientos de Diario* (todas sus hojas) o un CSV, **de cualquier tamaño**. El navegador lo resume por cuenta + tipo de documento y solo sube ese resumen (ver [Resumen en el navegador](#resumen-en-el-navegador)). Un mes de SIIGO S.A.S (160 MB, 2,08 millones de líneas en 3 hojas) se lee en ~30 s y el resumen pesa ~70 KB.
3. Sube el **balance** (`.xlsx` o `.csv`, 10 MB): una fila de encabezado con columnas de débito y crédito (p. ej. `Debito (Oct 2026)`) y una fila por cuenta (número de cuenta en la primera columna o en `Cuenta`/`Financial Row`).
4. **Conciliar asientos** → al terminar se muestran cuentas, cuántas cruzan y cuántas no, y las diferencias totales, y aparece **Descargar**.

### Resumen en el navegador

`src/lib/conciliaciones/asientos-lector/`, en un Web Worker (`resumir.worker.ts`, lanzado desde `cliente.ts`) para que la página siga respondiendo y se pueda cancelar.

- **Sin librerías:** `zip.ts` lee el directorio central del .xlsx con `Blob.slice` (acceso aleatorio, Zip64 incluido) y descomprime cada entrada en streaming con `DecompressionStream("deflate-raw")` del navegador. El archivo nunca está completo en memoria (~330 MB de pico con el mes de SIIGO S.A.S, sobre todo los textos compartidos).
- **Orden:** en un .xlsx `xl/sharedStrings.xml` va al final del ZIP, pero se necesita antes que las hojas; por eso se lee primero y luego cada hoja fila por fila. El progreso se calcula sobre los bytes comprimidos.
- **Reglas (`resumir.ts`), las mismas del nodo *Leer asientos*:** encabezado en las primeras 15 filas de cada hoja (las que no lo tienen, como un cruce manual, se ignoran); cuenta = `Número Cuenta` o el prefijo numérico de `CUENTA CONTABLE`; **`DEBITO COP` / `CREDITO COP` antes que `DEBITO` / `CREDITO`** (las cuentas en dólares, p. ej. Davivienda Miami, solo cuadran en pesos); se omiten líneas con `FECHA DOCUMENTO` fuera del mes o de otra subsidiaria; `Transferencia…` se normaliza a `Transfer`.
- **Lo que se envía:** un CSV `Número Cuenta;Cuenta Contable;Código Tipo;Líneas;Débito;Crédito` (se sube como `asientos`) y `lecturaCliente` en el `POST` (hojas, líneas leídas, omitidas, columnas usadas), que n8n muestra en la hoja Resumen. *Leer asientos* suma la columna `Líneas`.
- **Navegadores:** Chrome, Edge, Firefox y Safari actuales (`DecompressionStream`, `TextDecoderStream`, módulos en workers). Sin soporte, la página lo dice antes de empezar.

Con el archivo de octubre: 2.078.018 líneas → 535 grupos; 382 cuentas cuadran, 1 por redondeo (0,02), 81 sin movimiento y ninguna que no cruce.

### Flujo técnico

- `POST /api/conciliaciones/asientos/upload-url` `{ kind: "balance" | "asientos", filename, size }` → URL firmada en `{usuario}/asientos-{kind}/{uuid}.{ext}`. El navegador sube con `PUT`.
- `POST /api/conciliaciones/asientos` `{ fuente, periodo, subsidiariaId, balance: {storagePath, originalName}, asientos?, lecturaCliente? }` → valida rutas y tamaños, resuelve la subsidiaria contra NetSuite y llama a n8n con **JSON** (no multipart): URLs firmadas de descarga (1 h) para los archivos y de subida para el resultado. Responde `202 { jobId }`.
- `GET /api/conciliaciones/asientos?job=` → `202` pendiente | el Excel con el header `X-Resumen` (JSON `encodeURIComponent`) | `{ error, code }`. Al leer el resultado borra el Excel, el estado y los archivos de entrada (lista en `{usuario}/resultado/{jobId}.entradas`); lo huérfano lo borra la limpieza diaria.
- Lógica: `src/lib/conciliaciones/asientos.ts` (servidor) y `asientos-shared.ts` (límites y tipos). UI: `src/components/conciliaciones/asientos/asientos-page.tsx`.

### Workflow n8n: `Reconciliation | Journal Entries vs Balance (Webhook)`

Proyecto Contabilidad › carpeta Conciliaciones, webhook `POST /webhook/conciliacion-asientos`. Mismo patrón asíncrono que `/webhook/reconciliation`: *Respond Received* (202) → … → *Upload Excel* → *Upload Status* `{ ok, fileName, cuentas, cruzan, redondeo, noCruzan, sinMovimiento, soloBalance, soloAsientos, lineas, difDebito, difCredito }`; cualquier fallo va a *Upload Error* `{ ok: false, error }`.

1. **Validate Input** → **Download Balance** → **Read Balance**: lector propio de `.xlsx`/`.csv` (n8n Cloud no trae librerías de Excel; descomprime con `zlib` o con un inflate en JS). Avisa si el encabezado del balance dice otro mes o si el balance no cuadra.
2. **NetSuite** (vía el sub-flujo `NetSuite | SuiteQL Query`):
   - *Build Period Query* → *SuiteQL Period*: `accountingperiod` del mes (sin trimestres ni años).
   - *Build Transactions Query* → *SuiteQL Transactions*: `SUM(tal.debit)`, `SUM(tal.credit)`, `COUNT(*)` de `transactionaccountingline` con `tal.posting = 'T'`, **`tal.account IS NOT NULL`**, `t.postingperiod = <id>` y `tl.subsidiary = <id>`, agrupado por `tal.account, t.type` (~40 s; con el join a `account` o el periodo como subconsulta pasa de 6 min). Sin el filtro de cuenta entraban ~14.000 líneas de **artículos de descuento** de facturas y notas crédito que no tienen cuenta ni van al balance.
   - *Build Accounts Query* → *SuiteQL Accounts* → *Merge NetSuite Data*: número, nombre y tipo de cada cuenta.
   - *Build Documents Query* → *SuiteQL Documents* → *Attach Documents*: para cada cuenta que no cruza con el balance, sus 5 documentos modificados más recientemente (`ROW_NUMBER() OVER (PARTITION BY cuenta ORDER BY lastmodifieddate DESC)`, ~15 s).
3. **Archivo**: *Download Journal Entries* → *Read Journal Entries*: desde el portal recibe el resumen del navegador (columna `Líneas`) y usa `lecturaCliente`; también acepta un archivo crudo (≤ 50 MB) con `Número Cuenta` / `Cuenta Contable`, `Débito COP` / `Débito`, `Crédito COP` / `Crédito` (o `Monto`), `Código Tipo` / `Tipo de documento`, `Fecha` / `Fecha documento` y `Subsidiaria` en cualquier hoja.
4. **Reconcile and Build Excel**: cruza por número de cuenta (las filas sin número, como `VAT on Sales CO`, por nombre) y arma el `.xlsx` a mano (ZIP sin compresión).

### NetSuite vs Excel de asientos: por qué pueden diferir

Validado con octubre 2026 · SIIGO S.A.S contra el Excel que la contadora da por correcto (0 diferencias):

| Causa | Efecto en el modo NetSuite | Qué hace el reporte |
|---|---|---|
| El rol de la integración **no ve transferencias de fondos** (`Transfer`): SuiteQL no las devuelve ni buscándolas por ID. | Faltan los traslados entre bancos y el fondo (7 cuentas). | Lo dice en la explicación. **Solución: agregar al rol de la integración el permiso *Transferir fondos* (Ver).** Mientras tanto, usar el Excel. |
| NetSuite se consulta **en vivo**; el balance y el Excel son una foto del momento en que se exportaron. | Asientos creados o modificados después (p. ej. *CIERRE DE CUENTAS RETE OCT2026*, creado el 12/11 09:44) salen como diferencia. | Columna *Documentos recientes en NetSuite* en Comparativo; si un documento explica la diferencia al peso, la explicación lo nombra (número, glosa, creado/modificado y por quién). En octubre: 36 de 48 cuentas. |
| Líneas de artículos de descuento sin cuenta contable. | Antes salían como *(sin cuenta)* por ~3.330 millones. | Corregido: se excluyen. |

### Lógica del cruce y Excel resultante

Diferencia = Balance − Asientos, por débito y por crédito. Estados: **Cruza** (igual al centavo), **Cruza con diferencia menor** (< 1, redondeo), **No cruza**, **Sin movimiento**. Casos de *No cruza*: solo en balance, solo en asientos, diferencia en débito, en crédito, en ambos, o el **mismo valor en débito y crédito** (un movimiento que entra y sale de la cuenta, reverso/reclasificación, que solo está en un reporte; el neto coincide).

Cada cuenta que no cruza lleva una **explicación**: cuánto falta o sobra y de qué lado, una causa probable (tipo de transacción no exportado, otra subsidiaria, otro periodo; transferencias entre bancos si la cuenta es de bancos y los asientos no traen ninguna `Transfer`; cuenta que en los asientos se cancela en el mes y en el balance solo muestra un lado, típico de retenciones) y la **posible contrapartida** (otras cuentas con la misma diferencia).

Hojas: **Resumen** (parámetros, avisos, conteos, totales y casos), **Conciliación** (todas las cuentas con estado, caso, débito/crédito/neto de cada reporte, diferencias, líneas y explicación; filtros), **Comparativo** (solo lo que no cruza, una fila por cuenta y lado: según balance, según asientos, diferencia, %, contrapartida, tipos de documento y explicación) y **Detalle por tipo** (cuentas que no cruzan desglosadas por tipo de documento).

### Hallazgos con octubre 2026 (SIIGO S.A.S)

**Con NetSuite como fuente**: de 464 cuentas, 336 cruzan (3 por redondeo), 80 sin movimiento y 48 no cruzan, todas con su causa (ver la tabla de arriba). **Con el Excel de Auditoría** (el mismo mes) no queda ninguna diferencia, lo que confirma que el faltante es de la consulta SuiteQL y no de la contabilidad. Las diferencias grandes son de bancos (Davivienda, Bancolombia, Bogotá, fondo de inversión): **SuiteQL no devuelve ninguna transacción tipo `Transfer`** en el periodo, así que el rol de la integración de NetSuite probablemente no tiene permiso para *Transferir fondos*. Las retenciones (2365xx/2367xx/2368xx) aparecen en los asientos con débito = crédito y en el balance solo con el crédito.

## Conciliación 1305

Reemplaza el proceso manual de *Antigüedad de AR → Detalle* + tabla dinámica + BUSCARV: lista los **terceros cuyo saldo en cartera (cuentas por cobrar) es negativo a una fecha de corte**, con los documentos que lo explican. Proceso de permisos: `conciliaciones.cartera-1305` (migración `20261124120000_conciliacion_cartera_1305.sql`); basta el nivel `ver` porque solo lee NetSuite. No usa Storage ni n8n.

### Flujo del usuario

1. Elige el **mes de corte** (último día del mes; solo meses cerrados) y la **subsidiaria** (por defecto SIIGO S.A.S).
2. **Generar reporte**: el navegador lanza las consultas a NetSuite por tramos (3 a la vez, con reintento) y muestra el avance por tramo. Octubre 2026 tardó ~7 min (12 consultas).
3. Resultado: indicadores (terceros negativos, saldo negativo, documentos a revisar, cartera total al corte), tabla de terceros con búsqueda y detalle desplegable, y **Descargar Excel**.

### Lógica

Lo mismo que el Excel manual, calculado desde NetSuite:

1. **Partidas abiertas hoy** en todas las cuentas de movimiento de tipo *AcctRec* (13050501 a 13050505, la genérica *Accounts Receivable* sin número y la 81050501): las mismas que toma el informe *Antigüedad de AR*. Libro principal, subsidiaria de la línea: `transactionaccountingline.amountunpaid` (débitos) o `paymentamountunused` (créditos) distinto de 0, con fecha ≤ corte. El tercero es `transactionline.entity` (los diarios lo llevan por línea) o `transaction.entity`.
2. **Antigüedad "a fecha de"**: a cada partida se le devuelve lo aplicado **después del corte**, según `previoustransactionlinelink` (`linktype = 'Payment'`). Una aplicación cuenta en la **fecha más tardía de sus dos documentos**: un pago del 30/10 aplicado a una factura del 1/11 seguía abierto el 31/10. Esto también trae partidas que hoy están cerradas.
3. Un tercero es negativo si la suma de **todas** sus partidas al corte (facturas incluidas) es < 0. Se lista con sus documentos **sin las facturas de venta**, una fila por documento (las líneas de un mismo documento se suman; si se anulan no se lista). El valor informado del tercero es la **suma de esos documentos**, no el neto con facturas: es el valor que contabilidad reclasifica (pedido de la contadora, 03/12/2026: el neto con facturas era el error de la tabla dinámica manual). Así el total de *Documentos* y el de *Saldo del tercero* son el mismo número.

### Flujo técnico

- `POST /api/conciliaciones/cartera-1305` con `accion`:
  - `abiertas` `{ subsidiariaId, corte, desde|null, hasta }` → `{ partidas }`. Tramos (`tramosPartidas`), del más reciente al más viejo: los **3 últimos meses uno por uno** (concentran casi todas las facturas abiertas: octubre 2026 son ~13.000 filas = 14 páginas, y cada página es una ejecución), el resto de ese año en uno, y luego un año por consulta hasta 2020 (el primero sin límite inferior). Los años viejos traen pocas filas pero en NetSuite cuestan ~90 s cada uno por el rango de fechas. Un tramo de 4 meses (~25.000 filas) pasó de 5 min: no sirve en Vercel (máx. 300 s por llamada).
  - `aplicaciones` `{ subsidiariaId, corte, desde, hasta }` → `{ partidas }` con `devolver`. Tramos mensuales de corte+1 a hoy (`tramosAplicaciones`), para no pasar las 100.000 filas por consulta si el corte es antiguo. Dos consultas por tramo: la partida como documento aplicado y como documento que aplica.
  - `terceros` `{ ids }` (máx. 900) → nombre (`BUILTIN.DF`) y `custentity_ks_documento`.
- Las partidas viajan como tuplas (`PartidaTupla`): Vercel limita la respuesta a 4,5 MB.
- **Paginación por llave, no por `offset`.** NetSuite se consulta en vivo: con `offset`, si entre una página y otra se aplica o se cierra una partida, las filas se corren un puesto y una queda por fuera. Pasó en una corrida real del 25/11/2026: faltó una nota crédito y el total dio −527.922.645,45 en vez de −527.983.175,45. Cada página pide `(tal.transaction, tal.transactionline)` mayor que la última leída, ordenando por esas dos columnas, así ninguna fila se salta ni se repite. Las páginas de un tramo van en serie (~5 s cada una).
- Lógica: `src/lib/conciliaciones/cartera-1305.ts` (SQL, servidor), `cartera-1305-shared.ts` (tramos, unión y cálculo), `cartera-1305-excel.ts` (Excel en el navegador). UI: `src/components/conciliaciones/cartera-1305/cartera-1305-page.tsx`.

### Excel

- **Resumen**: parámetros, terceros negativos y su saldo, documentos listados, cartera total al corte y desglose por tipo de transacción.
- **Terceros negativos**: un tercero por fila (cliente, KS Documento, saldo del tercero, número de documentos), con totales `SUBTOTAL` que respetan el filtro. El saldo del tercero es la suma de sus documentos listados (sin facturas), así el total de la columna *Saldo del tercero* es siempre el mismo de la hoja *Documentos*: otras personas comparan solo el valor.
- **Documentos**: el equivalente a la hoja *1305 Negative DOC* (cliente, KS Documento, tipo, fecha, número, vencimiento, días vencido, cuenta, saldo pendiente), sin facturas de venta: su total es el saldo informado de los terceros.

### Validación con octubre 2026 (SIIGO S.A.S)

Contra el Excel manual *Informe 1305 Negativa Octubre 2026* (1.496 terceros, 1.530 documentos, −527.983.175,45): la página dio el 24/11/2026 **1.497 terceros y 1.531 documentos por −527.983.212,45**, en 440 s. La única diferencia es un diario de −37. En el cruce documento a documento con las consultas de prueba, 1.516 coinciden al peso. Cartera total 31.095,9 M vs 31.115,1 M del informe de NetSuite (0,06 %). Diferencias: dos documentos de terceros a los que después se les cambió el KS Documento (se agregó `001`), una nota crédito de −74.931 que se perdió por paginar sin orden (corregido) y un diario de −37. El 31/10 existe el asiento 2005417 por 527.983.175,45, el total del informe manual: la reclasificación hecha con este resultado.

### Ajuste de diciembre 2026: cuentas y facturas

Al validar noviembre 2026 quedaban dos diferencias contra el informe manual, y las dos se corrigieron en el portal para que cuadre sin retoques:

- **$37 de BIOPROTECCIÓN S.A.S (900283924).** El diario 1262922 (id 37167551, 31/08/2024) lleva +37 a la cuenta genérica *Accounts Receivable* y −37 a la 13050501, los dos al mismo cliente. El informe *Antigüedad de AR* lee todas las cuentas por cobrar y los netea a 0; el portal solo leía las `1305%` y veía −37. Ahora lee todas las cuentas *AcctRec* de movimiento.
- **Facturas de venta.** En noviembre la hoja *1305 Negative DOC* incluyó las facturas abiertas de los terceros negativos (en octubre no): −686.499.509,15 contra −687.040.647,15 del portal. Se probó listarlas, pero la contadora confirmó el 03/12/2026 que el valor correcto es **sin facturas** (−687.040.610,15 en noviembre, ya sin los 37): incluirlas era el error de su tabla dinámica. El portal las deja por fuera y el saldo informado de cada tercero es la suma de sus documentos sin facturas, para que *Terceros negativos* y *Documentos* muestren el mismo total.

La **cartera total** de octubre (31.070,4 M en el portal vs 31.115,1 M en el informe) no es un error de cálculo: el informe manual se exportó antes del 04/11/2026, y ese día se crearon movimientos con fecha ≤ 31/10. Las reclasificaciones 2005416 (reversión de la 1979454, −572.807.781,33) y 2005417 (+527.983.175,45, el total del informe), ambas a nombre de SIIGO S.A.S, se crearon el 04/11, y también algunas aplicaciones de notas crédito del 29/10 a diarios (p. ej. 1908696 y 1976793). El portal lee NetSuite como está al generarse, así que un informe *Antigüedad de AR* exportado el mismo día debe cuadrar. Para comparar, los dos tienen que sacarse después de los ajustes del cierre.

## Errores

| Código | HTTP | Mensaje al usuario |
|---|---|---|
| `unauthorized` | 401 | Tu sesión expiró |
| `bad_request` / `missing_file` | 400 | Solicitud inválida / falta el archivo principal |
| `invalid_type` | 415 | Usa .xlsx, .xls o .csv |
| `file_too_large` | 413 | Supera 10 MB |
| `storage_unauthorized` | 403 | No tienes acceso a este archivo |
| `storage_not_found` | 404 | El archivo ya no está disponible, súbelo de nuevo |
| `upstream_config` | 400/500 | Banco sin regla/webhook configurado |
| `upstream_timeout` | 504 | La conciliación tardó demasiado |
| `upstream_network` | 502 | No se pudo contactar a n8n |
| `upstream_status` | = estado de n8n | n8n devolvió error (≥ 500: "servicio no disponible") |
| `upstream_empty` | 502 | n8n devolvió un archivo vacío |
| `internal` | 500 | Error inesperado |

## Archivos fuente

- Páginas: `src/app/(app)/conciliaciones/{colombia,uruguay,ecuador,mexico}/page.tsx`
- UI: `src/components/conciliaciones/` (`conciliaciones-page`, `bank-combobox`, `dual-upload-card`, `file-slot`, `txt-convert-row`, `types`)
- API: `src/app/api/conciliaciones/{upload-url,conciliar,convertir-txt}/route.ts`
- Lógica: `src/lib/conciliaciones/{conciliar,bancos,particularidades,convertir-txt}.ts`
- Conciliación 1305: ver [su sección](#conciliación-1305)

## Hallazgos

1. **Autorización solo en la página**: las dos API validan sesión pero no que el usuario tenga el rol/país. Alguien autenticado podría llamar `/api/conciliaciones/conciliar` para un país que no tiene asignado.
2. `pais` no se valida contra la lista de países conocidos.
3. Nombre `conciliarColombia` confuso: es genérico.
4. No hay historial de conciliaciones; el resultado se pierde al recargar.
5. Chile está en el menú pero sin implementación.
6. La caché de bancos no se invalida manualmente (no hay `revalidateTag("conciliacion-bancos")`); depende del TTL de 60 s.
