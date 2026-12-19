// Pine scripts of the «Derivados» page (src/pages/pages.ts) and of the «Derivados» category of
// «Mis indicadores». They read the DERIV: series (src/market/derivatives.ts): Binance and
// Hyperliquid together. The coin follows the chart (BTCUSDT.P → BTC) unless one is chosen.
// Built in Spanish or English like the mining scripts (src/pages/mining-scripts.ts).
import { TR, TR_OTHER, type Tr } from '../app/i18n';
import { either } from './mining-scripts';

const COIN = (L: Tr): string => `coinMode = input.string("${L('Del gráfico', 'From chart')}", "${L('Moneda', 'Coin')}", options = ["${L('Del gráfico', 'From chart')}", "BTC", "ETH", "SOL"])
coin = ${either('coinMode', 'Del gráfico', 'From chart')} ? syminfo.basecurrency : coinMode`;

const BARS_PER_DAY = `daysPerBar = timeframe.isdaily ? timeframe.multiplier : timeframe.isweekly ? 7.0 * timeframe.multiplier : timeframe.ismonthly ? 30.4375 * timeframe.multiplier : timeframe.multiplier / 1440.0
barsFor(days) => math.max(1, math.round(days / daysPerBar))`;

export const OI_SCRIPT = (L: Tr): string => `//@version=6
indicator("${L('Interés abierto agregado', 'Aggregated open interest')}", overlay = false)
${L(`// Contratos abiertos de Binance y Hyperliquid sumados, en dólares. Sube cuando entra
// apalancamiento nuevo y baja cuando se cierran o liquidan posiciones. Con el precio:
// precio y OI suben juntos = posiciones nuevas a favor de la suba; precio sube y OI baja =
// cierre de cortos; precio baja y OI sube = cortos nuevos; los dos bajan = cierre de largos.
// Hyperliquid no publica historial de interés abierto: se guarda una foto por día desde el
// 19/12/2026, y antes su parte se estima con la proporción Hyperliquid/Binance de esa primera foto.`, `// Open contracts of Binance and Hyperliquid added up, in dollars. It rises when new leverage
// comes in and falls when positions are closed or liquidated. With the price:
// price and OI up together = new positions behind the rise; price up and OI down =
// shorts closing; price down and OI up = new shorts; both down = longs closing.
// Hyperliquid publishes no open-interest history: one snapshot a day is kept since
// 2026-12-19, and before that its share is estimated with the Hyperliquid/Binance ratio of that first snapshot.`)}
${COIN(L)}

${BARS_PER_DAY}

oi  = request.security("DERIV:" + coin + "_OI", timeframe.period, close)
oiB = request.security("DERIV:" + coin + "_OI_BINANCE", timeframe.period, close)
oiH = request.security("DERIV:" + coin + "_OI_HL", timeframe.period, close)
change = (oi / oi[barsFor(1)] - 1) * 100

plot(oi, "${L('Interés abierto (USD)', 'Open interest (USD)')}", color = oi >= nz(oi[1], oi) ? #2EBD85 : #F6465D, linewidth = 2)
plot(oiB, "Binance (USD)", display = display.data_window)
plot(oiH, "Hyperliquid (USD)", display = display.data_window)
plot(change, "${L('Variación en 24 h (%)', '24 h change (%)')}", display = display.data_window)
`;

export const FUNDING_SCRIPT = (L: Tr): string => `//@version=6
indicator("${L('Funding y basis', 'Funding and basis')}", overlay = false)
${L(`// Funding: lo que pagan los largos a los cortos (positivo) o al revés (negativo), promedio de
// Binance y Hyperliquid ponderado por su interés abierto, anualizado (% por año: la tasa de cada
// 8 h × 3 × 365). El neutro de Binance, 0,01 % cada 8 h, es un 10,95 % anual; muy por encima
// indica exceso de largos apalancados. En la ventana de datos está también en % cada 8 h.
// Basis (apagado por defecto): cuánto más caro (o barato) está el perpetuo de Binance que el
// spot, en %, suavizado. También está como indicador propio en Mis indicadores.`, `// Funding: what longs pay shorts (positive) or the other way round (negative), the average of
// Binance and Hyperliquid weighted by their open interest, annualized (% a year: each
// 8 h rate × 3 × 365). Binance's neutral, 0.01 % every 8 h, is 10.95 % a year; far above it
// points to too many leveraged longs. The data window also shows it in % every 8 h.
// Basis (off by default): how much more expensive (or cheaper) Binance's perpetual is than
// spot, in %, smoothed. It is also an indicator of its own in My indicators.`)}

highFunding = input.float(30.0, "${L('Funding alto (% anual)', 'High funding (% a year)')}", step = 1.0)
showBasis = input.bool(false, "${L('Mostrar basis (en %, sin anualizar)', 'Show basis (in %, not annualized)')}")
basisLen  = input.int(6, "${L('Suavizado del basis (velas)', 'Basis smoothing (candles)')}", minval = 1)
${COIN(L)}

fund  = request.security("DERIV:" + coin + "_FUNDING", timeframe.period, close)
fundB = request.security("DERIV:" + coin + "_FUNDING_BINANCE", timeframe.period, close)
fundH = request.security("DERIV:" + coin + "_FUNDING_HL", timeframe.period, close)
perp  = request.security("BINANCE:" + coin + "USDT.P", timeframe.period, close)
spot  = request.security("BINANCE:" + coin + "USDT", timeframe.period, close)
basis = ta.ema((perp / spot - 1) * 100, basisLen)
${L(`// % cada 8 h → % anual`, `// % every 8 h → % a year`)}
yearly = fund * 3 * 365

fundColor = yearly >= highFunding ? #F6465D : yearly > 10.95 ? #F5A623 : yearly < 0 ? #2EBD85 : #9AA4B2
plot(yearly, "${L('Funding agregado (% anual)', 'Aggregated funding (% a year)')}", color = fundColor, style = plot.style_columns)
plot(showBasis ? basis : na, "${L('Basis perpetuo − spot (%)', 'Perpetual − spot basis (%)')}", color = #60A5FA, linewidth = 2)
hline(10.95, "${L('Neutro de Binance (10,95 % anual)', 'Binance neutral (10.95 % a year)')}", color = color.new(#9AA4B2, 40), linestyle = hline.style_dotted)
hline(0, "${L('Cero', 'Zero')}", color = color.new(#9AA4B2, 70))
plot(fund, "${L('Funding agregado (% cada 8 h)', 'Aggregated funding (% every 8 h)')}", display = display.data_window)
plot(fundB * 3 * 365, "${L('Funding Binance (% anual)', 'Binance funding (% a year)')}", display = display.data_window)
plot(fundH * 3 * 365, "${L('Funding Hyperliquid (% anual)', 'Hyperliquid funding (% a year)')}", display = display.data_window)
plot(basis, "${L('Basis suavizado (%)', 'Smoothed basis (%)')}", display = display.data_window)
`;

export const CVD_SCRIPT = (L: Tr): string => `//@version=6
indicator("${L('CVD spot vs perpetuos', 'Spot vs perpetual CVD')}", overlay = false)
${L(`// Delta de volumen acumulado (CVD): compras agresivas menos ventas agresivas (órdenes que
// toman liquidez), sumadas desde la primera vela visible, en dólares, por separado en spot y en
// perpetuos de Binance. Si el precio sube con el CVD de spot subiendo, compran con dinero real;
// si sube solo el de perpetuos, la suba la empuja el apalancamiento. Importa la pendiente, no el
// valor: el punto de partida depende de cuánto historial esté cargado.`, `// Cumulative volume delta (CVD): aggressive buys minus aggressive sells (orders that take
// liquidity), added up from the first loaded candle, in dollars, separately for Binance spot and
// perpetuals. If the price rises with spot CVD rising, buyers use real money; if only the
// perpetual one rises, leverage is pushing the move. The slope matters, not the value: the
// starting point depends on how much history is loaded.`)}
${COIN(L)}

dSpot = request.security("DERIV:" + coin + "_CVD_SPOT", timeframe.period, close)
dPerp = request.security("DERIV:" + coin + "_CVD_PERP", timeframe.period, close)
cvdSpot = ta.cum(nz(dSpot))
cvdPerp = ta.cum(nz(dPerp))

plot(cvdSpot, "${L('CVD spot (USD)', 'Spot CVD (USD)')}", color = #60A5FA, linewidth = 2)
plot(cvdPerp, "${L('CVD perpetuos (USD)', 'Perpetual CVD (USD)')}", color = #F5A623, linewidth = 2)
plot(dSpot, "${L('Delta spot de la vela (USD)', 'Candle spot delta (USD)')}", display = display.data_window)
plot(dPerp, "${L('Delta perpetuos de la vela (USD)', 'Candle perpetual delta (USD)')}", display = display.data_window)
`;

export const BASIS_SCRIPT = (L: Tr): string => `//@version=6
indicator("${L('Basis perpetuo − spot', 'Perpetual − spot basis')}", overlay = false, precision = 4)
${L(`// Cuánto más caro (positivo) o barato (negativo) cotiza el perpetuo de Binance frente al spot,
// en %. Un basis positivo y creciente indica demanda apalancada de largos; negativo, presión de
// cortos o ventas de cobertura. Suavizado con una media exponencial porque los cierres de los dos
// mercados no coinciden al segundo.`, `// How much more expensive (positive) or cheaper (negative) Binance's perpetual trades than spot,
// in %. A positive, rising basis points to leveraged long demand; negative, to short pressure
// or hedge selling. Smoothed with an exponential average because the two markets' closes do
// not match to the second.`)}
basisLen = input.int(6, "${L('Suavizado (velas)', 'Smoothing (candles)')}", minval = 1)
${COIN(L)}

perp = request.security("BINANCE:" + coin + "USDT.P", timeframe.period, close)
spot = request.security("BINANCE:" + coin + "USDT", timeframe.period, close)
raw = (perp / spot - 1) * 100
basis = ta.ema(raw, basisLen)
plot(basis, "${L('Basis suavizado (%)', 'Smoothed basis (%)')}", color = basis >= 0 ? #F5A623 : #60A5FA, linewidth = 2)
plot(raw, "${L('Basis de la vela (%)', 'Candle basis (%)')}", display = display.data_window)
hline(0, "${L('Cero', 'Zero')}", color = color.new(#9AA4B2, 60))
`;

export const LSR_SCRIPT = (L: Tr): string => `//@version=6
indicator("${L('Largos/cortos (Binance)', 'Longs/shorts (Binance)')}", overlay = false, precision = 3)
${L(`// Cuentas con posición larga dividido por cuentas con posición corta en los perpetuos de
// Binance. Mide cuántas cuentas, no cuánto dinero. Valores muy altos suelen marcar un mercado
// cargado de largos minoristas (combustible para liquidaciones si el precio cae).`, `// Accounts with a long position divided by accounts with a short position on Binance's
// perpetuals. It measures how many accounts, not how much money. Very high values tend to mark a
// market loaded with retail longs (fuel for liquidations if the price falls).`)}
highRatio = input.float(2.5, "${L('Relación alta', 'High ratio')}", step = 0.1)
lowRatio  = input.float(1.0, "${L('Relación baja', 'Low ratio')}", step = 0.1)
${COIN(L)}

ratio = request.security("DERIV:" + coin + "_LSR", timeframe.period, close)
plot(ratio, "${L('Largos / cortos', 'Longs / shorts')}", color = ratio >= highRatio ? #F6465D : ratio <= lowRatio ? #2EBD85 : #60A5FA, linewidth = 2)
hline(highRatio, "${L('Alta', 'High')}", color = color.new(#F6465D, 40), linestyle = hline.style_dashed)
hline(lowRatio, "${L('Baja', 'Low')}", color = color.new(#2EBD85, 40), linestyle = hline.style_dashed)
`;

export const LIQUIDATIONS_SCRIPT = (L: Tr): string => `//@version=6
indicator("${L('Liquidaciones en vivo (Binance)', 'Live liquidations (Binance)')}", overlay = false)
${L(`// Liquidaciones de los perpetuos de Binance por vela, en dólares: largos hacia abajo (rojo) y
// cortos hacia arriba (verde). Binance las transmite solo en vivo y como mucho una por segundo
// por par, así que se ven desde que se abre el gráfico y son una muestra, no el total.`, `// Binance perpetual liquidations per candle, in dollars: longs downward (red) and shorts
// upward (green). Binance streams them only live and at most one per second per pair, so they
// show from when the chart opens and are a sample, not the total.`)}
${COIN(L)}

longs  = request.security("DERIV:" + coin + "_LIQ_LONG", timeframe.period, close)
shorts = request.security("DERIV:" + coin + "_LIQ_SHORT", timeframe.period, close)
plot(-nz(longs), "${L('Largos liquidados (USD)', 'Longs liquidated (USD)')}", color = #F6465D, style = plot.style_columns)
plot(nz(shorts), "${L('Cortos liquidados (USD)', 'Shorts liquidated (USD)')}", color = #2EBD85, style = plot.style_columns)
hline(0, "${L('Cero', 'Zero')}", color = color.new(#9AA4B2, 60))
`;

/** The page's scripts, in order. */
export const DERIV_PAGE_SCRIPTS: readonly { key: string; source: string; other: string }[] = [
    { key: 'oi', source: OI_SCRIPT(TR), other: OI_SCRIPT(TR_OTHER) },
    { key: 'funding', source: FUNDING_SCRIPT(TR), other: FUNDING_SCRIPT(TR_OTHER) },
    { key: 'cvd', source: CVD_SCRIPT(TR), other: CVD_SCRIPT(TR_OTHER) },
];
