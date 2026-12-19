// Pine scripts of Fase 4: stablecoin supply, global liquidity (M2 + stablecoins) and the
// «Tablero» page's daily reading with its alerts. They read the STABLE:, ECONOMICS:, FX_IDC:,
// MINING: and DERIV: series published by the data job (docs/DATOS-MACRO.md, docs/TABLERO.md).
import { BARS_PER_DAY, FLEET_EFFICIENCY, either } from './mining-scripts';
import { TR, TR_OTHER, type Tr } from '../app/i18n';

export const STABLES_SCRIPT = (L: Tr): string => `//@version=6
indicator("${L('Oferta de stablecoins', 'Stablecoin supply')}", overlay = false)
${L(`// Dólares digitales en circulación (USDT, USDC y el resto), según DefiLlama. Es dinero que ya
// está dentro de cripto, listo para comprar: cuando la oferta crece entra dinero nuevo al
// mercado; cuando se achica, sale. Importa más la variación que el nivel.`, `// Digital dollars in circulation (USDT, USDC and the rest), per DefiLlama. It is money already
// inside crypto, ready to buy: when supply grows, new money is coming into the market;
// when it shrinks, money is leaving. The change matters more than the level.`)}

serie = input.string("Total", "${L('Serie', 'Series')}", options = ["Total", "USDT", "USDC"])
view  = input.string("${L('Variación de 30 días', '30-day change')}", "${L('Mostrar', 'Show')}", options = ["${L('Variación de 30 días', '30-day change')}", "${L('Oferta (miles de millones de USD)', 'Supply (billions of USD)')}"])

${BARS_PER_DAY(L)}

supply = request.security("STABLE:" + (serie == "Total" ? "TOTAL" : serie), timeframe.period, close)
ch30 = (supply / supply[barsFor(30)] - 1) * 100
ch7  = (supply / supply[barsFor(7)] - 1) * 100
showChange = ${either('view', 'Variación de 30 días', '30-day change')}

plot(showChange ? ch30 : na, "${L('Variación 30 días (%)', '30-day change (%)')}", style = plot.style_columns, color = ch30 >= 0 ? color.new(#2EBD85, 25) : color.new(#F6465D, 25))
plot(showChange ? ch7 : na, "${L('Variación 7 días (%)', '7-day change (%)')}", color = #60A5FA, linewidth = 2)
plot(showChange ? 0 : na, "${L('Cero', 'Zero')}", color = color.new(#9AA4B2, 60))
plot(showChange ? na : supply / 1e9, "${L('Oferta (miles de millones de USD)', 'Supply (billions of USD)')}", color = #26A69A, linewidth = 2)
plot(supply, "${L('Oferta (USD)', 'Supply (USD)')}", display = display.data_window)
plot(ch30, "${L('Variación 30 días (%)', '30-day change (%)')}", display = display.data_window)
`;

/** The money supply of the 21 economies of the global M2 indicators (see tests/scripts.ts),
 *  each in US dollars, as ONE macro expression: the data provider adds the series itself, so a
 *  script asks for one series instead of 21 (each request.security costs a full run). */
const M2_EXPR = [
    'ECONOMICS:USM2', 'ECONOMICS:EUM2*FX:EURUSD', 'ECONOMICS:CNM2*FX_IDC:CNYUSD', 'ECONOMICS:JPM2*FX_IDC:JPYUSD',
    'ECONOMICS:GBM2*FX:GBPUSD', 'ECONOMICS:CAM2*FX_IDC:CADUSD', 'ECONOMICS:CHM2*FX_IDC:CHFUSD', 'ECONOMICS:FIM2/FX_IDC:USDFIM',
    'ECONOMICS:RUM2*FX_IDC:RUBUSD', 'ECONOMICS:NZM2*FX_IDC:NZDUSD', 'ECONOMICS:TWM2*FX_IDC:TWDUSD', 'ECONOMICS:HKM2*FX_IDC:HKDUSD',
    'ECONOMICS:INM2*FX_IDC:INRUSD', 'ECONOMICS:PHM2*FX_IDC:PHPUSD', 'ECONOMICS:SGM2*FX_IDC:SGDUSD', 'ECONOMICS:BRM2*FX_IDC:BRLUSD',
    'ECONOMICS:COM2*FX_IDC:COPUSD', 'ECONOMICS:MXM2*FX_IDC:MXNUSD', 'ECONOMICS:AEM2*FX_IDC:AEDUSD', 'ECONOMICS:TRM2*FX_IDC:TRYUSD',
    'ECONOMICS:ZAM2*FX_IDC:ZARUSD',
].join(' + ');

export const GLOBAL_LIQUIDITY_SCRIPT = (L: Tr): string => `//@version=6
indicator("${L('Liquidez global (M2 + stablecoins)', 'Global liquidity (M2 + stablecoins)')}", overlay = false)
${L(`// Oferta monetaria M2 de 21 economías pasada a dólares, más la oferta de stablecoins, en
// billones de USD (millones de millones). Cuando la liquidez global crece, sube el precio de
// los activos de riesgo con algunas semanas de retraso; «Adelanto» corre la línea hacia la
// derecha para compararla con el precio de hoy (se suele mirar entre 0 y 12 semanas).
// El M2 se publica una vez por mes: la línea se mueve sobre todo por los tipos de cambio.`, `// M2 money supply of 21 economies converted to dollars, plus the stablecoin supply, in
// trillions of USD. When global liquidity grows, the price of risk assets tends to rise a
// few weeks later; «Lead» shifts the line to the right to compare it with today's price
// (usually between 0 and 12 weeks). M2 is published once a month: the line moves mostly
// with exchange rates.`)}

leadDays = input.int(0, "${L('Adelanto (días)', 'Lead (days)')}", minval = 0, maxval = 180)
colorBy  = input.int(30, "${L('Color según la variación de (días)', 'Color by the change over (days)')}", minval = 1)

${BARS_PER_DAY(L)}

${L(`// M2 de EE. UU., zona euro, China, Japón, Reino Unido, Canadá, Suiza, Finlandia, Rusia, Nueva
// Zelanda, Taiwán, Hong Kong, India, Filipinas, Singapur, Brasil, Colombia, México, Emiratos,
// Turquía y Sudáfrica, cada uno por su tipo de cambio, sumados en una sola serie.`, `// M2 of the US, euro area, China, Japan, United Kingdom, Canada, Switzerland, Finland, Russia, New
// Zealand, Taiwan, Hong Kong, India, Philippines, Singapore, Brazil, Colombia, Mexico, UAE,
// Turkey and South Africa, each times its exchange rate, added in one series.`)}
m2Global = request.security("${M2_EXPR}", timeframe.period, close)
stables = request.security("STABLE:TOTAL", timeframe.period, close)
total = m2Global + nz(stables)
change = (total / total[barsFor(colorBy)] - 1) * 100

plot(total / 1e12, "${L('Liquidez global (billones de USD)', 'Global liquidity (trillions of USD)')}", color = change >= 0 ? #2EBD85 : #F6465D, linewidth = 2, offset = barsFor(leadDays))
plot(m2Global / 1e12, "${L('M2 de 21 economías (billones de USD)', 'M2 of 21 economies (trillions of USD)')}", display = display.data_window)
plot(stables / 1e9, "${L('Stablecoins (miles de millones de USD)', 'Stablecoins (billions of USD)')}", display = display.data_window)
plot(stables / total * 100, "${L('Parte de las stablecoins (%)', 'Stablecoins\' share (%)')}", display = display.data_window)
plot(change, "${L('Variación (%)', 'Change (%)')}", display = display.data_window)
`;

export const DASHBOARD_SCRIPT = (L: Tr): string => `//@version=6
indicator("${L('Lectura del día', 'Daily reading')}", overlay = true)
${L(`// Un cuadro con la lectura del día de los indicadores de Trading Graph: precio frente al costo
// de producción, etapa del ciclo, Hash Ribbons, funding e interés abierto de Binance y
// Hyperliquid, stablecoins y liquidez global. Avisa (Alertas, con la app abierta) cuando el
// precio cruza el costo, el funding pasa los umbrales, cambia la etapa, los mineros se
// recuperan o las stablecoins cambian de tendencia.`, `// A table with the daily reading of Trading Graph's indicators: price against production
// cost, cycle stage, Hash Ribbons, Binance and Hyperliquid funding and open interest,
// stablecoins and global liquidity. It notifies (Alerts, with the app open) when the
// price crosses the cost, funding passes the thresholds, the stage changes, miners
// recover or stablecoins change trend.`)}

coin      = input.string("BTC", "${L('Moneda de los derivados', 'Derivatives coin')}", options = ["BTC", "ETH", "SOL"])
kwhPrice  = input.float(0.05, "${L('Precio de la electricidad (USD/kWh)', 'Electricity price (USD/kWh)')}", minval = 0.005, step = 0.005)
nowEff    = input.float(20.0, "${L('Eficiencia media actual de la flota (J/TH)', 'Current average fleet efficiency (J/TH)')}", minval = 5.0, step = 0.5)
highFund  = input.float(30.0, "${L('Funding alto (% anual)', 'High funding (% a year)')}", step = 1.0)
tablePos  = input.string("${L('Abajo a la izquierda', 'Bottom left')}", "${L('Ubicación del cuadro', 'Table position')}", options = ["${L('Abajo a la izquierda', 'Bottom left')}", "${L('Arriba a la izquierda', 'Top left')}", "${L('Arriba a la derecha', 'Top right')}", "${L('Abajo a la derecha', 'Bottom right')}"])
showNotes = input.bool(true, "${L('Mostrar la columna de lectura', 'Show the reading column')}")
textSize  = input.string("${L('Muy chico', 'Tiny')}", "${L('Tamaño del texto', 'Text size')}", options = ["${L('Muy chico', 'Tiny')}", "${L('Chico', 'Small')}", "Normal"])
useAlerts = input.bool(true, "${L('Avisar con alertas', 'Notify with alerts')}")

${BARS_PER_DAY(L)}

${FLEET_EFFICIENCY(L)}

${L(`// Costo de producción (flota media) y etapa del ciclo, como en la página Ciclo minero.`, `// Production cost (average fleet) and cycle stage, as on the Mining cycle page.`)}
diff   = request.security("MINING:DIFFICULTY", timeframe.period, close)
reward = request.security("MINING:REWARD", timeframe.period, close)
cost   = costPerBtc(fleetEfficiency(time, nowEff), kwhPrice, diff, ta.sma(reward, barsFor(7)))
costRatio = close / cost
lastHalving = time >= 1713571200000 ? 1713571200000 : time >= 1589155200000 ? 1589155200000 : time >= 1468022400000 ? 1468022400000 : time >= 1354060800000 ? 1354060800000 : na
months = (time - lastHalving) / 86400000.0 / 30.4375
stage = na(lastHalving) ? 0 : close < cost ? 5 : months < 12 ? 1 : months < 18 ? 2 : months < 30 ? 3 : 4
stageName = stage == 1 ? "${L('Expansión post-halving', 'Post-halving expansion')}" : stage == 2 ? "${L('Zona de techo histórica', 'Historical top zone')}" : stage == 3 ? "${L('Bajista', 'Bear market')}" : stage == 4 ? "${L('Acumulación', 'Accumulation')}" : stage == 5 ? "${L('Capitulación', 'Capitulation')}" : "${L('Sin datos', 'No data')}"
stageColor = stage == 1 ? #2EBD85 : stage == 2 ? #F5A623 : stage == 3 ? #F6465D : stage == 4 ? #3B82F6 : stage == 5 ? #A855F7 : #9AA4B2

// Hash Ribbons
hashrate = request.security("MINING:HASHRATE", timeframe.period, close)
fastHr = ta.sma(hashrate, barsFor(30))
slowHr = ta.sma(hashrate, barsFor(60))
minersDown = fastHr < slowHr
minersBack = ta.crossover(fastHr, slowHr)

${L(`// Derivados (Binance + Hyperliquid)`, `// Derivatives (Binance + Hyperliquid)`)}
fund = request.security("DERIV:" + coin + "_FUNDING", timeframe.period, close) * 3 * 365
oi   = request.security("DERIV:" + coin + "_OI", timeframe.period, close)
oiCh = (oi / oi[barsFor(7)] - 1) * 100

${L(`// Liquidez
`, `// Liquidity
`)}stables = request.security("STABLE:TOTAL", timeframe.period, close)
stCh = (stables / stables[barsFor(30)] - 1) * 100
${L(`// M2 de 21 economías en dólares más las stablecoins, en una sola serie (ver Liquidez global).`, `// M2 of 21 economies in dollars plus stablecoins, in one series (see Global liquidity).`)}
liq = request.security("${M2_EXPR} + STABLE:TOTAL", timeframe.period, close)
liqCh = (liq / liq[barsFor(30)] - 1) * 100

${L(`// ── Cuadro ──`, `// ── Table ──`)}
usd(v) => na(v) ? "${L('sin datos', 'no data')}" : v >= 1e12 ? str.tostring(v / 1e12, "#.##") + "${L(' B', ' T')}" : v >= 1e9 ? str.tostring(v / 1e9, "#.#") + "${L(' mil M', ' B')}" : v >= 1e6 ? str.tostring(v / 1e6, "#.#") + " M" : str.tostring(v, "#,###")
pct(v) => na(v) ? "${L('sin datos', 'no data')}" : (v >= 0 ? "+" : "") + str.tostring(v, "#.#") + " %"
sz = ${either('textSize', 'Muy chico', 'Tiny')} ? size.tiny : textSize == "Normal" ? size.normal : size.small
pos = ${either('tablePos', 'Arriba a la izquierda', 'Top left')} ? position.top_left : ${either('tablePos', 'Arriba a la derecha', 'Top right')} ? position.top_right : ${either('tablePos', 'Abajo a la derecha', 'Bottom right')} ? position.bottom_right : position.bottom_left
GREEN = #2EBD85
RED = #F6465D
AMBER = #F5A623
MUTED = #9AA4B2
var table box = table.new(pos, 3, 9, bgcolor = color.new(#0B0F17, 8), border_width = 1, border_color = color.new(#9AA4B2, 80), frame_width = 1, frame_color = color.new(#9AA4B2, 60))
row(r, name, value, note, c) =>
    table.cell(box, 0, r, name, text_color = MUTED, text_size = sz, text_halign = text.align_left)
    table.cell(box, 1, r, value, text_color = color.white, text_size = sz, text_halign = text.align_right)
    if showNotes
        table.cell(box, 2, r, note, text_color = c, text_size = sz, text_halign = text.align_left)
if barstate.islast
    table.cell(box, 0, 0, "${L('Lectura del día', 'Daily reading')}", text_color = color.white, text_size = sz, text_halign = text.align_left)
    table.cell(box, 1, 0, syminfo.ticker, text_color = MUTED, text_size = sz, text_halign = text.align_right)
    table.cell(box, showNotes ? 2 : 1, showNotes ? 0 : 0, ${L('str.tostring(dayofmonth) + "/" + str.tostring(month) + "/" + str.tostring(year)', 'str.tostring(month) + "/" + str.tostring(dayofmonth) + "/" + str.tostring(year)')}, text_color = MUTED, text_size = sz, text_halign = text.align_left)
    row(1, "${L('Costo de producción', 'Production cost')}", usd(cost), na(costRatio) ? "" : str.tostring(costRatio, "#.##") + "${L('× el costo', '× the cost')}", costRatio < 1 ? #A855F7 : costRatio < 1.5 ? GREEN : costRatio < 3 ? MUTED : RED)
    row(2, "${L('Etapa del ciclo', 'Cycle stage')}", stageName, "", stageColor)
    row(3, "Hash Ribbons", minersDown ? "${L('Capitulación', 'Capitulation')}" : "Normal", minersDown ? "${L('mineros apagando equipos', 'miners switching machines off')}" : "${L('hashrate creciendo', 'hashrate growing')}", minersDown ? RED : GREEN)
    row(4, "Funding (" + coin + ")", pct(fund) + "${L(' anual', ' a year')}", fund >= highFund ? "${L('exceso de largos', 'too many longs')}" : fund < 0 ? "${L('pagan los cortos', 'shorts pay')}" : fund > 10.95 ? "${L('algo alto', 'somewhat high')}" : "${L('neutro', 'neutral')}", fund >= highFund ? RED : fund < 0 ? GREEN : fund > 10.95 ? AMBER : MUTED)
    row(5, "${L('Interés abierto', 'Open interest')} (" + coin + ")", usd(oi), pct(oiCh) + "${L(' en 7 días', ' in 7 days')}", oiCh > 0 ? GREEN : RED)
    row(6, "Stablecoins", usd(stables), pct(stCh) + "${L(' en 30 días', ' in 30 days')}", stCh > 0 ? GREEN : RED)
    row(7, "${L('Liquidez global', 'Global liquidity')}", usd(liq), pct(liqCh) + "${L(' en 30 días', ' in 30 days')}", liqCh > 0 ? GREEN : RED)
    row(8, "${L('Liquidaciones', 'Liquidations')}", "${L('ver mapa', 'see map')}", "${L('zonas brillantes y perfil', 'bright zones and profile')}", MUTED)

plot(cost, "${L('Costo de producción (flota media)', 'Production cost (average fleet)')}", color = color.new(#F6465D, 30), linewidth = 1)
plot(costRatio, "${L('Precio / costo', 'Price / cost')}", display = display.data_window)
plot(fund, "${L('Funding (% anual)', 'Funding (% a year)')}", display = display.data_window)
plot(stCh, "${L('Stablecoins, variación 30 días (%)', 'Stablecoins, 30-day change (%)')}", display = display.data_window)
plot(liqCh, "${L('Liquidez global, variación 30 días (%)', 'Global liquidity, 30-day change (%)')}", display = display.data_window)
plot(oi / 1e9, "${L('Interés abierto (miles de millones de USD)', 'Open interest (billions of USD)')}", display = display.data_window)
plot(oiCh, "${L('Interés abierto, variación 7 días (%)', 'Open interest, 7-day change (%)')}", display = display.data_window)
plot(stables / 1e9, "${L('Stablecoins (miles de millones de USD)', 'Stablecoins (billions of USD)')}", display = display.data_window)
plot(stage, "${L('Etapa del ciclo (1 a 5)', 'Cycle stage (1 to 5)')}", display = display.data_window)
plot(minersDown ? 1 : 0, "${L('Hash Ribbons en capitulación (1 = sí)', 'Hash Ribbons in capitulation (1 = yes)')}", display = display.data_window)

${L(`// ── Alertas: solo en velas en vivo, una vez por vela ──`, `// ── Alerts: only on live candles, once per candle ──`)}
live = useAlerts and barstate.isrealtime
if live and ta.crossunder(close, cost)
    alert("${L('El precio cruzó hacia abajo el costo de producción (', 'The price crossed below the production cost (')}" + usd(cost) + ").", alert.freq_once_per_bar)
if live and ta.crossover(close, cost)
    alert("${L('El precio volvió a superar el costo de producción (', 'The price is back above the production cost (')}" + usd(cost) + ").", alert.freq_once_per_bar)
if live and ta.crossover(fund, highFund)
    alert("${L('Funding de ', '')}" + coin + "${L(' sobre ', ' funding above ')}" + str.tostring(highFund) + "${L(' % anual: exceso de largos.', ' % a year: too many longs.')}", alert.freq_once_per_bar)
if live and ta.crossunder(fund, 0)
    alert("${L('Funding de ', '')}" + coin + "${L(' negativo: pagan los cortos.', ' funding negative: shorts pay.')}", alert.freq_once_per_bar)
if live and stage != stage[1] and stage[1] > 0
    alert("${L('Etapa del ciclo: ahora ', 'Cycle stage: now ')}" + stageName + ".", alert.freq_once_per_bar)
if live and minersBack
    alert("${L('Hash Ribbons: los mineros se recuperan (fin de la capitulación).', 'Hash Ribbons: miners are recovering (end of capitulation).')}", alert.freq_once_per_bar)
if live and ta.cross(stCh, 0)
    alert("${L('Stablecoins: la oferta de 30 días pasó a ', 'Stablecoins: the 30-day supply has started to ')}" + (stCh > 0 ? "${L('crecer', 'grow')}" : "${L('achicarse', 'shrink')}") + " (" + pct(stCh) + ").", alert.freq_once_per_bar)
`;

/** The «Tablero» page's scripts, in the order they are added (overlays first, then panes). */
export const DASHBOARD_PAGE_SCRIPTS: readonly { key: string; source: string; other: string }[] = [
    { key: 'lectura', source: DASHBOARD_SCRIPT(TR), other: DASHBOARD_SCRIPT(TR_OTHER) },
    { key: 'stablecoins', source: STABLES_SCRIPT(TR), other: STABLES_SCRIPT(TR_OTHER) },
    { key: 'liquidez-global', source: GLOBAL_LIQUIDITY_SCRIPT(TR), other: GLOBAL_LIQUIDITY_SCRIPT(TR_OTHER) },
];
