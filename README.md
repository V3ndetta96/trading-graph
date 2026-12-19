# Trading Graph

Plataforma de gráficos personal y gratuita, para uso propio. Basada en el proyecto de código abierto
[Outliners Charts](https://github.com/outlinersclub-cpu/outliners-charts) (AGPL-3.0), con nombre,
logo y paleta propios, tema oscuro y sin marca de agua de fondo en los gráficos.
Corre en tu computadora y también como app en el celular (sin cuentas ni claves de API), con datos
públicos de mercado en tiempo real, datos macro oficiales y datos de minería de Bitcoin.

Está construida sobre proyectos de código abierto: **[Vela](https://velacharts.dev)** (motor de
gráficos de LuxAlgo), **[PineTS](https://github.com/LuxAlgo/PineTS)** (ejecución de Pine Script en
JavaScript) y **Monaco** (el editor de VS Code). No es un producto de TradingView ni está afiliada a
TradingView.

**[English below](#english).** La app está en español y en inglés: toma el idioma del navegador, se
cambia con el botón de idioma de la barra (🌐) y se puede fijar en la dirección con `?lang=es` o `?lang=en`.

## Inicio rápido (Windows)

1. Instala **Node.js** en su versión LTS desde <https://nodejs.org> (mínimo 20.19 o 22.12; probado
   con Node 24.13.0).
2. Haz doble clic en **`INICIAR.bat`**.
   - La primera vez instala las dependencias (`npm install`, tarda un par de minutos).
   - Luego abre el navegador en **<http://localhost:5173>**.
3. Deja abierta la ventana negra mientras uses la aplicación. Para cerrarla: `Ctrl+C` o cierra la ventana.

Desde una terminal, lo mismo es:

```bash
npm install
npm run dev
# abre http://localhost:5173
```

> Todo se guarda en el navegador, asociado a la dirección. Entra siempre por
> **http://localhost:5173** (no por `127.0.0.1:5173`, que el navegador trata como otro sitio)
> y usa **Copia de seguridad** (icono de la barra superior) para llevar tu configuración a otro equipo.

## En el celular (app instalable)

La versión web está en **<https://v3ndetta96.github.io/trading-graph/>**. En Android: ábrela en
Chrome → menú ⋮ → **Instalar app** (o «Agregar a pantalla principal»). Queda con su ícono y a
pantalla completa. En el celular la interfaz pasa sola al modo compacto: barra inferior, menú
«Más» con la lista de seguimiento, alertas, «Mis indicadores» y el probador de estrategias, y un
editor Pine de texto simple. Los datos macro y de minería se leen de archivos que se publican con
la app una vez al día (en la PC los descarga el servidor local en el momento). Lo que guardes queda
en el celular (usa **Copia de seguridad** para pasarlo entre equipos).

La publicación es automática (`.github/workflows/publicar.yml`, GitHub Actions): cada vez que se
suben cambios a `main` y todos los días a las 07:23 (hora de Argentina) se compila la app, se
descargan los datos del día (`scripts/build-data.ts`) y se publica todo en la rama `gh-pages`. Si
una fuente falla ese día, se mantiene la copia del día anterior. También se puede lanzar a mano
desde la pestaña **Actions** del repositorio → «Publicar app y datos» → **Run workflow**. No usa
ningún servidor propio.

## Qué incluye

- **Gráfico**: velas, Heikin Ashi, barras, línea, área, línea base y más; escala lineal, logarítmica
  y porcentual; zoom, desplazamiento por el historial, cruz, autoescala, OHLC, volumen, cuenta
  regresiva de la vela, comparar símbolos, captura de pantalla, pantalla completa y multi-gráfico
  con sincronización.
- **Temporalidades**: 1m, 3m, 5m, 15m, 30m, 1h, 2h, 4h, 6h, 8h, 12h, 1D, 3D, 1S, 1M (la de 3 días
  se arma con velas diarias y coincide con las velas de 3 días de Binance).
- **Datos en vivo sin claves**: Binance (spot y perpetuos), Coinbase y Hyperliquid (incluye los
  mercados HIP-3 de oro, plata, petróleo, índices, EUR/USD y acciones). Indicador de conexión
  (En vivo / Retrasado / Sin conexión) y reconexión automática. Al llegar a la vela más antigua se
  carga más historial solo (hasta 20 000 velas), y el botón de rango «Todo» muestra todo el
  historial disponible.
- **Datos macro oficiales sin claves**: el M2 de 21 economías (`ECONOMICS:USM2`, `ECONOMICS:CNM2`…)
  y tipos de cambio diarios (`FX:EURUSD`, `FX_IDC:CADUSD`…), con operaciones como
  `ECONOMICS:EUM2*FX:EURUSD`. Los scripts de **M2 global** de TradingView (por ejemplo, el de
  MigueFinance) corren sin cambios. Los datos vienen de bancos centrales, el FMI y la OCDE, los
  descarga el servidor local y quedan guardados; detalle y aproximaciones en
  [docs/DATOS-MACRO.md](docs/DATOS-MACRO.md).
- **Minería de Bitcoin**: hashrate, dificultad, recompensa, comisiones y subsidio por bloque
  (`MINING:HASHRATE`, `MINING:DIFFICULTY`, `MINING:REWARD`, `MINING:FEES`, `MINING:SUBSIDY`), diarios
  desde el primer bloque, de la API pública de mempool.space. Sirven como símbolo del gráfico y en
  `request.security`.
- **Página «Ciclo minero»** (botón **Páginas**): un gráfico aparte, con su propia configuración, con
  el costo de producción de BTC sobre el precio (tres modelos y su franja), las etapas del ciclo
  según el halving y Hash Ribbons. Las bandas de Puell están en «Mis indicadores». Detalle y supuestos en
  [docs/CICLO-MINERO.md](docs/CICLO-MINERO.md).
- **Página «Derivados»**: interés abierto y funding de Binance y Hyperliquid juntos, basis entre
  perpetuo y spot, y CVD de spot y de perpetuos. Largos/cortos y liquidaciones en vivo están en
  «Mis indicadores». Historia desde 2019–2021 con los archivos públicos de Binance; detalle en
  [docs/DERIVADOS.md](docs/DERIVADOS.md).
- **Página «Tablero»**: la lectura del día en un cuadro (costo de producción, etapa del ciclo,
  Hash Ribbons, funding, interés abierto, stablecoins y liquidez global) sobre el mapa de
  liquidaciones en diario, con paneles de stablecoins y de liquidez global (M2 de 21 economías +
  stablecoins). Avisa con alertas mientras la app está abierta. Detalle en [docs/TABLERO.md](docs/TABLERO.md).
- **Página «Liquidez»**: mapa de calor de liquidaciones detrás del precio. El estimado se calcula
  en el navegador con el interés abierto de Binance y el apalancamiento típico; el real
  (Hyperliquid) suma la liquidación de las posiciones abiertas de sus cuentas más grandes, con
  una foto cada 6 horas. Detalle en [docs/LIQUIDEZ.md](docs/LIQUIDEZ.md).
- **Herramientas de dibujo** de Vela: líneas, Fibonacci, patrones, mediciones, formas, texto,
  íconos, posiciones largas/cortas; imán, bloqueo, duplicar, deshacer/rehacer, ocultar, borrar todo.
- **Indicadores**: los 108 nativos de Vela con buscador por nombre, siglas (RSI, MACD, VWAP…) y
  categorías, favoritos, parámetros, colores, ocultar/eliminar y varias instancias.
- **Editor Pine** (Monaco, en español) con resaltado, autocompletado, buscar/reemplazar, consola de
  errores con línea, importar/exportar `.pine`, y la biblioteca **Mis indicadores** con ejemplos
  propios. Si un script pide datos que la app no tiene (`TVC:DXY`, `ECONOMICS:USGDP`…), lo avisa al
  ejecutar; los valores enormes se ven compactos en el eje («123,5 B»).
- **Dos modos de ejecución**: *Pine Script* (v5/v6 que PineTS soporta) y *PineTS (JavaScript)*,
  este último aislado y solo con tu permiso.
- **Adaptar con IA**: si un script no corre, copia al portapapeles un prompt completo (versión de
  PineTS, error real y código) para pegarlo en ChatGPT o Claude. La app no llama a ninguna IA.
- **Extras**: lista de seguimiento con precios en vivo, alertas de precio locales, Bar Replay,
  probador de estrategias (métricas del motor PineTS), tema oscuro/claro y copia de seguridad.
- **Identidad de Trading Graph**: logo de velas (`src/brand/tg-isotipo.svg`, `public/favicon.svg`),
  tema oscuro azul por defecto (el claro sigue disponible con el botón del sol) y sin marca de agua.

Detalle completo: [docs/INFORME-FUNCIONALIDADES.md](docs/INFORME-FUNCIONALIDADES.md) ·
Compatibilidad Pine: [docs/COMPATIBILIDAD-PINE.md](docs/COMPATIBILIDAD-PINE.md) ·
Datos macro: [docs/DATOS-MACRO.md](docs/DATOS-MACRO.md) ·
Licencias: [docs/LICENCIAS.md](docs/LICENCIAS.md)

## Tutorial rápido: cómo se leen las páginas

Capturas con datos reales del 18/12/2026. La guía completa, con qué mide cada indicador, cómo leerlo
y sus límites, está dentro de la app (**Página → Cómo se leen**) y en [public/guia.html](public/guia.html).
Nada de esto es un consejo de inversión: son estimaciones para ordenar la información.

### Ciclo minero: ¿caro o barato frente a lo que cuesta producirlo?

![Página Ciclo minero](public/guia/ciclo-minero-escritorio.jpg)

- **Costo de producción**: costo eléctrico de producir 1 BTC con la flota media (roja), con los equipos
  nuevos (amarilla) y el piso por dificultad (blanca). El precio debajo de la roja significa mineros
  a pérdida, una zona de capitulación. El 18/12 BTC estaba a 45.742, 0,9× el costo de 51.062.
- **Etapas del ciclo**: el fondo de color según los meses desde el halving; «Capitulación» cuando el
  precio está bajo el costo. El cuadro muestra la etapa, los días desde el halving y el precio / costo.
- **Hash Ribbons** (abajo): la media de 30 días del hashrate debajo de la de 60 indica que los
  mineros están apagando equipos. El cruce hacia arriba marca su recuperación.

### Derivados: ¿cuánto apalancamiento hay y de qué lado?

![Página Derivados](public/guia/derivados-escritorio.jpg)

- **Interés abierto agregado** (Binance + Hyperliquid): sube cuando entra apalancamiento; una caída
  brusca es una limpieza, como la del 4/12 (de ~9.000 M a ~7.000 M).
- **Funding anual**: 10,95 % es neutral. Más de 30 % indica exceso de largos; negativo, que pagan los cortos.
- **CVD de spot (azul) y de perpetuos (naranja)**: quién empuja. En la caída del 4/12 se desplomó el de
  perpetuos con el spot casi quieto: la venta vino de los derivados.

### Liquidez: ¿dónde están las liquidaciones?

![Página Liquidez](public/guia/liquidez-escritorio.jpg)

- **Mapa estimado**: brillante significa mucha plata que se liquidaría en ese precio (cortos arriba,
  largos abajo). El precio suele ir a buscar esas zonas, y las que ya cruzó se borran.
- **Perfil a la derecha**: las «montañas» son la liquidez de hoy en cada precio. Las líneas verde y
  naranja acumulan desde el precio hacia afuera, con los totales junto al precio.
- **Liquidaciones reales (Hyperliquid)**, en Indicadores → Liquidez: las posiciones de las 3000
  cuentas más grandes, con una foto cada 6 horas.

### Tablero: la lectura del día

![Página Tablero](public/guia/tablero-escritorio.jpg)

- **Lectura del día**: costo, etapa, Hash Ribbons, funding, interés abierto, stablecoins y liquidez
  global en un cuadro, cada uno con su lectura en palabras.
- **Oferta de stablecoins**: variación de 30 días (columnas) y de 7 (línea). Cuando crece, entra dinero a cripto.
- **Liquidez global**: M2 de 21 economías + stablecoins, en billones de USD.
- **Alertas**: con la app abierta en el Tablero, avisa cuando el precio cruza el costo, el funding se
  dispara o se vuelve negativo, cambia la etapa o los mineros se recuperan.

Las capturas se rehacen con la tarea manual **Capturas del tutorial** de GitHub Actions
(`scripts/capturas.ts`), que las deja en la rama `capturas` (con el idioma `en`, en `capturas-en`).

## Pruebas automáticas

```bash
npm run typecheck   # TypeScript estricto
npm run test:e2e    # Playwright con tu Google Chrome instalado (datos reales de mercado)
```

Son 39 pruebas de punta a punta contra datos reales: carga y tiempo real (spot y perpetuos), las 15 temporalidades,
indicadores, dibujos, editor y ejecución de Pine v5/v6, inputs, `request.security`, errores,
datos que la app no tiene y valores enormes, M2 global con datos macro oficiales, biblioteca,
persistencia, copia de seguridad, modo JavaScript aislado, «Adaptar con IA», alertas, estrategias,
Bar Replay, lista de seguimiento, multi-gráfico, proveedores, temas e historial progresivo. SMA,
EMA y RSI se comparan con una implementación independiente, y el M2 de EE. UU. con FRED.

El informe queda en `tests/.report/index.html`. Sin Chrome instalado: `npx playwright install chromium`
y luego `set PW_CHANNEL=chromium` antes de `npm run test:e2e`.

## Apoyar el proyecto

Trading Graph es gratis. Si te sirve y querés apoyarlo, podés mandar una donación (revisá la red antes de enviar):

- **Bitcoin** (solo red Bitcoin): `bc1qgaruk2ptw6atcx8hfq9tqs4xgkknfyak9d3zu3`
- **EVM** (Ethereum, Arbitrum, Base, BNB Chain y otras redes EVM; ETH, USDT, USDC): `0x70FAC2A2446401Fb415607B3A2D59d0A66489960`

## English

Trading Graph is a free, personal charting platform. It is based on the open-source project
[Outliners Charts](https://github.com/outlinersclub-cpu/outliners-charts) (AGPL-3.0) and built on
**[Vela](https://velacharts.dev)** (LuxAlgo's charting engine), **[PineTS](https://github.com/LuxAlgo/PineTS)**
and **Monaco**. It runs in the browser and as an installable app on your phone, with no account and no
API keys: live public market data from Binance, Coinbase and Hyperliquid, official macro data and Bitcoin
mining data. It is not a TradingView product and is not affiliated with TradingView.

**Open it:** <https://v3ndetta96.github.io/trading-graph/?lang=en>. The app follows your browser's
language; switch it with the language button in the top bar (🌐) or with `?lang=en` / `?lang=es`.
The welcome page is [public/welcome.html](public/welcome.html) and the full reading guide is
[public/guide.html](public/guide.html) (also inside the app: **Page → How to read them**).

To run it locally: install Node.js LTS, then `npm install` and `npm run dev`, and open <http://localhost:5173>.

### Quick tutorial: how to read the pages

Screenshots with real data from 2026-12-18. None of this is investment advice: the indicators are
estimates that help organize information.

#### Mining cycle: expensive or cheap compared with what it costs to produce?

![Mining cycle page](public/guide/ciclo-minero-escritorio.jpg)

- **Production cost**: the electricity cost of producing 1 BTC with the average fleet (red), with new
  machines (yellow) and the difficulty floor (white). The price below the red line means miners at a loss,
  a capitulation zone. On 12/18 BTC was at 45,742, 0.9× the cost of 51,062.
- **Cycle stages**: the background color by months since the halving; «Capitulation» when the price is
  below the cost. The table shows the stage, the days since the halving and the price / cost.
- **Hash Ribbons** (bottom): the 30-day hashrate average below the 60-day one means miners are switching
  machines off. The cross back up marks their recovery.

#### Derivatives: how much leverage is there and on which side?

![Derivatives page](public/guide/derivados-escritorio.jpg)

- **Aggregated open interest** (Binance + Hyperliquid): it rises when leverage comes in; a sharp drop is a
  flush, like the one on 12/4 (from ~9 B to ~7 B).
- **Annual funding**: 10.95 % is neutral. Over 30 % means too many longs; negative, shorts are paying.
- **Spot CVD (blue) and perpetual CVD (orange)**: who is pushing. In the 12/4 drop the perpetual one
  collapsed with spot almost still: the selling came from derivatives.

#### Liquidity: where are the liquidations?

![Liquidity page](public/guide/liquidez-escritorio.jpg)

- **Estimated map**: bright means a lot of money that would be liquidated at that price (shorts above,
  longs below). The price tends to go for those zones, and the ones it already crossed are erased.
- **Profile on the right**: the «mountains» are today's liquidity at each price. The green and orange lines
  add up from the price outwards, with the totals next to the price.
- **Real liquidations (Hyperliquid)**, in Indicators → Liquidity: the positions of the 3000 largest
  accounts, with a snapshot every 6 hours.

#### Dashboard: the daily reading

![Dashboard page](public/guide/tablero-escritorio.jpg)

- **Daily reading**: cost, stage, Hash Ribbons, funding, open interest, stablecoins and global liquidity in
  one table, each with its reading in words.
- **Stablecoin supply**: 30-day change (columns) and 7-day change (line). When it grows, money is coming into crypto.
- **Global liquidity**: M2 of 21 economies + stablecoins, in trillions of USD.
- **Alerts**: with the app open on the Dashboard, it notifies you when the price crosses the cost, funding
  spikes or turns negative, the stage changes or miners recover.

The technical documentation in `docs/` is in Spanish.

### Support the project

Trading Graph is free. If it helps you and you want to support it, you can send a donation (check the network before sending):

- **Bitcoin** (Bitcoin network only): `bc1qgaruk2ptw6atcx8hfq9tqs4xgkknfyak9d3zu3`
- **EVM** (Ethereum, Arbitrum, Base, BNB Chain and other EVM networks; ETH, USDT, USDC): `0x70FAC2A2446401Fb415607B3A2D59d0A66489960`

## Aviso

Herramienta personal y educativa. Las señales de los indicadores de ejemplo son ejemplos de
programación, no recomendaciones de inversión. Los precios HIP-3 de Hyperliquid son precios de esos
mercados perpetuos, no cotizaciones oficiales del activo subyacente. Pine Script® es una marca de
TradingView, Inc.; este proyecto no está afiliado a TradingView.
