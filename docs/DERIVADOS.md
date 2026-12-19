# Página «Derivados»

Se abre desde **Páginas** (en el celular: menú ⋮ → Páginas). Es un gráfico aparte, con su propia
configuración guardada: lo que cambies ahí no toca tu gráfico principal. La primera vez se abre con
el perpetuo BTCUSDT.P de Binance en 4 horas y tres paneles. Los indicadores siguen la moneda del
gráfico (BTCUSDT.P → BTC); en su configuración se puede fijar BTC, ETH o SOL.

Junta **Binance** (el mayor exchange centralizado) y **Hyperliquid** (el mayor descentralizado).

## Paneles de la página

| Panel | Qué muestra | Cómo se lee |
|---|---|---|
| **Interés abierto agregado** | Contratos abiertos de Binance + Hyperliquid, en USD. Verde si sube, rojo si baja | Precio y OI suben: posiciones nuevas a favor de la suba. Precio sube y OI baja: cierre de cortos. Precio baja y OI sube: cortos nuevos. Los dos bajan: cierre de largos |
| **Funding y basis** | Columnas: funding promedio de los dos exchanges, ponderado por interés abierto, anualizado (% por año = tasa de cada 8 h × 3 × 365; en la ventana de datos también en % cada 8 h). El basis (línea azul) viene apagado: es unas diez veces más grande y aplastaría el funding; se enciende en la configuración o se agrega aparte | El neutro de Binance es 0,01 % cada 8 h = 10,95 % anual. Naranja: más que el neutro. Rojo: muy alto (30 % anual por defecto), exceso de largos apalancados. Verde: negativo, pagan los cortos |
| **CVD spot vs perpetuos** | Compras agresivas menos ventas agresivas, acumuladas, en USD, en spot (azul) y en perpetuos (naranja) de Binance | Importa la pendiente. Suba con el CVD de spot subiendo: compra con dinero real. Suba solo con el de perpetuos: la empuja el apalancamiento |

En **Mis indicadores**, categoría «Derivados», hay tres más para agregar cuando haga falta:

- **Basis perpetuo − spot**: cuánto más caro o barato está el perpetuo que el spot, en %,
  suavizado. Positivo y creciente: demanda apalancada de largos.
- **Largos/cortos (Binance)**: cuentas con posición larga dividido por cuentas cortas. Cuenta
  cuentas, no dinero. Muy alto suele indicar un mercado cargado de largos minoristas.
- **Liquidaciones en vivo (Binance)**: largos liquidados hacia abajo (rojo) y cortos hacia arriba
  (verde), por vela.

## Datos

Símbolos `DERIV:<MONEDA>_<CAMPO>`, también para `request.security`:

| Campo | Qué es | Historia |
|---|---|---|
| `OI_BINANCE` | Interés abierto de Binance, USD | Desde diciembre de 2021, cada 4 h (archivos públicos), y cada 5 min los últimos 30 días |
| `OI_HL` | Interés abierto de Hyperliquid, USD | Una foto por día desde el 19/12/2026 (Hyperliquid no publica historial) y el valor del momento |
| `OI` | Suma de los dos | Antes de la primera foto de Hyperliquid, su parte se estima con la proporción Hyperliquid/Binance de esa foto |
| `FUNDING_BINANCE` | Funding de Binance, % cada 8 h | Desde septiembre de 2019 |
| `FUNDING_HL` | Funding de Hyperliquid (cada hora), llevado a % cada 8 h | Desde mayo de 2023 |
| `FUNDING` | Promedio ponderado por interés abierto | Donde hay datos de los dos |
| `LSR` | Largos/cortos de cuentas, Binance | Desde diciembre de 2021 |
| `CVD_SPOT`, `CVD_PERP` | Delta de volumen agresivo por vela, USD | El de las velas de Binance que se cargan |
| `LIQ_LONG`, `LIQ_SHORT` | Liquidaciones por vela, USD | Solo desde que se abre el gráfico |

Cómo se arman:

- **Historia larga**: la tarea diaria de GitHub Actions (`server/derivatives.ts`) baja los archivos
  públicos de Binance (`data.binance.vision`: métricas diarias de futuros y funding mensual) y el
  funding de Hyperliquid, y los publica con la app (`data/deriv-*.json`) para BTC, ETH y SOL. La API
  en vivo de Binance rechaza los servidores de GitHub (están en EE. UU.), por eso la tarea usa los
  archivos.
- **Lo más reciente**: la app lo pide directamente a Binance y Hyperliquid desde tu navegador, cada
  minuto, y reemplaza a la historia donde se superponen. Si esa consulta falla, se ve la historia
  publicada y la app avisa una vez.
- **Liquidaciones**: Binance las transmite solo en vivo y como mucho una por segundo por par, así
  que son una muestra desde que abres el gráfico, no el total. Hyperliquid no publica un canal de
  liquidaciones.
- El CVD acumula desde la primera vela cargada, así que su valor depende de cuánto historial haya
  en pantalla; la pendiente es lo que se compara.

## Verificación

- El funding y el interés abierto se comparan con los que muestran Binance y Hyperliquid en sus
  propias páginas en el mismo momento.
- Interpretaciones de los paneles: lecturas habituales del mercado, no recomendaciones de inversión.
