// Pine scripts of Fase 4: stablecoin supply, global liquidity (M2 + stablecoins) and the
// «Tablero» page's daily reading with its alerts. They read the STABLE:, ECONOMICS:, FX_IDC:,
// MINING: and DERIV: series published by the data job (docs/DATOS-MACRO.md, docs/TABLERO.md).
import { BARS_PER_DAY, FLEET_EFFICIENCY } from './mining-scripts';

export const STABLES_SCRIPT = `//@version=6
indicator("Oferta de stablecoins", overlay = false)
// Dólares digitales en circulación (USDT, USDC y el resto), según DefiLlama. Es dinero que ya
// está dentro de cripto, listo para comprar: cuando la oferta crece entra dinero nuevo al
// mercado; cuando se achica, sale. Importa más la variación que el nivel.

serie = input.string("Total", "Serie", options = ["Total", "USDT", "USDC"])
view  = input.string("Variación de 30 días", "Mostrar", options = ["Variación de 30 días", "Oferta (miles de millones de USD)"])

${BARS_PER_DAY}

supply = request.security("STABLE:" + (serie == "Total" ? "TOTAL" : serie), timeframe.period, close)
ch30 = (supply / supply[barsFor(30)] - 1) * 100
ch7  = (supply / supply[barsFor(7)] - 1) * 100
showChange = view == "Variación de 30 días"

plot(showChange ? ch30 : na, "Variación 30 días (%)", style = plot.style_columns, color = ch30 >= 0 ? color.new(#2EBD85, 25) : color.new(#F6465D, 25))
plot(showChange ? ch7 : na, "Variación 7 días (%)", color = #60A5FA, linewidth = 2)
plot(showChange ? 0 : na, "Cero", color = color.new(#9AA4B2, 60))
plot(showChange ? na : supply / 1e9, "Oferta (miles de millones de USD)", color = #26A69A, linewidth = 2)
plot(supply, "Oferta (USD)", display = display.data_window)
plot(ch30, "Variación 30 días (%)", display = display.data_window)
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

export const GLOBAL_LIQUIDITY_SCRIPT = `//@version=6
indicator("Liquidez global (M2 + stablecoins)", overlay = false)
// Oferta monetaria M2 de 21 economías pasada a dólares, más la oferta de stablecoins, en
// billones de USD (millones de millones). Cuando la liquidez global crece, sube el precio de
// los activos de riesgo con algunas semanas de retraso; «Adelanto» corre la línea hacia la
// derecha para compararla con el precio de hoy (se suele mirar entre 0 y 12 semanas).
// El M2 se publica una vez por mes: la línea se mueve sobre todo por los tipos de cambio.

leadDays = input.int(0, "Adelanto (días)", minval = 0, maxval = 180)
colorBy  = input.int(30, "Color según la variación de (días)", minval = 1)

${BARS_PER_DAY}

// M2 de EE. UU., zona euro, China, Japón, Reino Unido, Canadá, Suiza, Finlandia, Rusia, Nueva
// Zelanda, Taiwán, Hong Kong, India, Filipinas, Singapur, Brasil, Colombia, México, Emiratos,
// Turquía y Sudáfrica, cada uno por su tipo de cambio, sumados en una sola serie.
m2Global = request.security("${M2_EXPR}", timeframe.period, close)
stables = request.security("STABLE:TOTAL", timeframe.period, close)
total = m2Global + nz(stables)
change = (total / total[barsFor(colorBy)] - 1) * 100

plot(total / 1e12, "Liquidez global (billones de USD)", color = change >= 0 ? #2EBD85 : #F6465D, linewidth = 2, offset = barsFor(leadDays))
plot(m2Global / 1e12, "M2 de 21 economías (billones de USD)", display = display.data_window)
plot(stables / 1e9, "Stablecoins (miles de millones de USD)", display = display.data_window)
plot(stables / total * 100, "Parte de las stablecoins (%)", display = display.data_window)
plot(change, "Variación (%)", display = display.data_window)
`;

export const DASHBOARD_SCRIPT = `//@version=6
indicator("Lectura del día", overlay = true)
// Un cuadro con la lectura del día de los indicadores de Trading Graph: precio frente al costo
// de producción, etapa del ciclo, Hash Ribbons, funding e interés abierto de Binance y
// Hyperliquid, stablecoins y liquidez global. Avisa (Alertas, con la app abierta) cuando el
// precio cruza el costo, el funding pasa los umbrales, cambia la etapa, los mineros se
// recuperan o las stablecoins cambian de tendencia.

coin      = input.string("BTC", "Moneda de los derivados", options = ["BTC", "ETH", "SOL"])
kwhPrice  = input.float(0.05, "Precio de la electricidad (USD/kWh)", minval = 0.005, step = 0.005)
nowEff    = input.float(20.0, "Eficiencia media actual de la flota (J/TH)", minval = 5.0, step = 0.5)
highFund  = input.float(30.0, "Funding alto (% anual)", step = 1.0)
tablePos  = input.string("Abajo a la izquierda", "Ubicación del cuadro", options = ["Abajo a la izquierda", "Arriba a la izquierda", "Arriba a la derecha", "Abajo a la derecha"])
showNotes = input.bool(true, "Mostrar la columna de lectura")
textSize  = input.string("Muy chico", "Tamaño del texto", options = ["Muy chico", "Chico", "Normal"])
useAlerts = input.bool(true, "Avisar con alertas")

${BARS_PER_DAY}

${FLEET_EFFICIENCY}

// Costo de producción (flota media) y etapa del ciclo, como en la página Ciclo minero.
diff   = request.security("MINING:DIFFICULTY", timeframe.period, close)
reward = request.security("MINING:REWARD", timeframe.period, close)
cost   = costPerBtc(fleetEfficiency(time, nowEff), kwhPrice, diff, ta.sma(reward, barsFor(7)))
costRatio = close / cost
lastHalving = time >= 1713571200000 ? 1713571200000 : time >= 1589155200000 ? 1589155200000 : time >= 1468022400000 ? 1468022400000 : time >= 1354060800000 ? 1354060800000 : na
months = (time - lastHalving) / 86400000.0 / 30.4375
stage = na(lastHalving) ? 0 : close < cost ? 5 : months < 12 ? 1 : months < 18 ? 2 : months < 30 ? 3 : 4
stageName = stage == 1 ? "Expansión post-halving" : stage == 2 ? "Zona de techo histórica" : stage == 3 ? "Bajista" : stage == 4 ? "Acumulación" : stage == 5 ? "Capitulación" : "Sin datos"
stageColor = stage == 1 ? #2EBD85 : stage == 2 ? #F5A623 : stage == 3 ? #F6465D : stage == 4 ? #3B82F6 : stage == 5 ? #A855F7 : #9AA4B2

// Hash Ribbons
hashrate = request.security("MINING:HASHRATE", timeframe.period, close)
fastHr = ta.sma(hashrate, barsFor(30))
slowHr = ta.sma(hashrate, barsFor(60))
minersDown = fastHr < slowHr
minersBack = ta.crossover(fastHr, slowHr)

// Derivados (Binance + Hyperliquid)
fund = request.security("DERIV:" + coin + "_FUNDING", timeframe.period, close) * 3 * 365
oi   = request.security("DERIV:" + coin + "_OI", timeframe.period, close)
oiCh = (oi / oi[barsFor(7)] - 1) * 100

// Liquidez
stables = request.security("STABLE:TOTAL", timeframe.period, close)
stCh = (stables / stables[barsFor(30)] - 1) * 100
// M2 de 21 economías en dólares más las stablecoins, en una sola serie (ver Liquidez global).
liq = request.security("${M2_EXPR} + STABLE:TOTAL", timeframe.period, close)
liqCh = (liq / liq[barsFor(30)] - 1) * 100

// ── Cuadro ──
usd(v) => na(v) ? "sin datos" : v >= 1e12 ? str.tostring(v / 1e12, "#.##") + " B" : v >= 1e9 ? str.tostring(v / 1e9, "#.#") + " mil M" : v >= 1e6 ? str.tostring(v / 1e6, "#.#") + " M" : str.tostring(v, "#,###")
pct(v) => na(v) ? "sin datos" : (v >= 0 ? "+" : "") + str.tostring(v, "#.#") + " %"
sz = textSize == "Muy chico" ? size.tiny : textSize == "Normal" ? size.normal : size.small
pos = tablePos == "Arriba a la izquierda" ? position.top_left : tablePos == "Arriba a la derecha" ? position.top_right : tablePos == "Abajo a la derecha" ? position.bottom_right : position.bottom_left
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
    table.cell(box, 0, 0, "Lectura del día", text_color = color.white, text_size = sz, text_halign = text.align_left)
    table.cell(box, 1, 0, syminfo.ticker, text_color = MUTED, text_size = sz, text_halign = text.align_right)
    table.cell(box, showNotes ? 2 : 1, showNotes ? 0 : 0, str.tostring(dayofmonth) + "/" + str.tostring(month) + "/" + str.tostring(year), text_color = MUTED, text_size = sz, text_halign = text.align_left)
    row(1, "Costo de producción", usd(cost), na(costRatio) ? "" : str.tostring(costRatio, "#.##") + "× el costo", costRatio < 1 ? #A855F7 : costRatio < 1.5 ? GREEN : costRatio < 3 ? MUTED : RED)
    row(2, "Etapa del ciclo", stageName, "", stageColor)
    row(3, "Hash Ribbons", minersDown ? "Capitulación" : "Normal", minersDown ? "mineros apagando equipos" : "hashrate creciendo", minersDown ? RED : GREEN)
    row(4, "Funding (" + coin + ")", pct(fund) + " anual", fund >= highFund ? "exceso de largos" : fund < 0 ? "pagan los cortos" : fund > 10.95 ? "algo alto" : "neutro", fund >= highFund ? RED : fund < 0 ? GREEN : fund > 10.95 ? AMBER : MUTED)
    row(5, "Interés abierto (" + coin + ")", usd(oi), pct(oiCh) + " en 7 días", oiCh > 0 ? GREEN : RED)
    row(6, "Stablecoins", usd(stables), pct(stCh) + " en 30 días", stCh > 0 ? GREEN : RED)
    row(7, "Liquidez global", usd(liq), pct(liqCh) + " en 30 días", liqCh > 0 ? GREEN : RED)
    row(8, "Liquidaciones", "ver mapa", "zonas brillantes y perfil", MUTED)

plot(cost, "Costo de producción (flota media)", color = color.new(#F6465D, 30), linewidth = 1)
plot(costRatio, "Precio / costo", display = display.data_window)
plot(fund, "Funding (% anual)", display = display.data_window)
plot(stCh, "Stablecoins, variación 30 días (%)", display = display.data_window)
plot(liqCh, "Liquidez global, variación 30 días (%)", display = display.data_window)
plot(oi / 1e9, "Interés abierto (miles de millones de USD)", display = display.data_window)
plot(oiCh, "Interés abierto, variación 7 días (%)", display = display.data_window)
plot(stables / 1e9, "Stablecoins (miles de millones de USD)", display = display.data_window)
plot(stage, "Etapa del ciclo (1 a 5)", display = display.data_window)
plot(minersDown ? 1 : 0, "Hash Ribbons en capitulación (1 = sí)", display = display.data_window)

// ── Alertas: solo en velas en vivo, una vez por vela ──
live = useAlerts and barstate.isrealtime
if live and ta.crossunder(close, cost)
    alert("El precio cruzó hacia abajo el costo de producción (" + usd(cost) + ").", alert.freq_once_per_bar)
if live and ta.crossover(close, cost)
    alert("El precio volvió a superar el costo de producción (" + usd(cost) + ").", alert.freq_once_per_bar)
if live and ta.crossover(fund, highFund)
    alert("Funding de " + coin + " sobre " + str.tostring(highFund) + " % anual: exceso de largos.", alert.freq_once_per_bar)
if live and ta.crossunder(fund, 0)
    alert("Funding de " + coin + " negativo: pagan los cortos.", alert.freq_once_per_bar)
if live and stage != stage[1] and stage[1] > 0
    alert("Etapa del ciclo: ahora " + stageName + ".", alert.freq_once_per_bar)
if live and minersBack
    alert("Hash Ribbons: los mineros se recuperan (fin de la capitulación).", alert.freq_once_per_bar)
if live and ta.cross(stCh, 0)
    alert("Stablecoins: la oferta de 30 días pasó a " + (stCh > 0 ? "crecer" : "achicarse") + " (" + pct(stCh) + ").", alert.freq_once_per_bar)
`;

/** The «Tablero» page's scripts, in the order they are added (overlays first, then panes). */
export const DASHBOARD_PAGE_SCRIPTS: readonly { key: string; source: string }[] = [
    { key: 'lectura', source: DASHBOARD_SCRIPT },
    { key: 'stablecoins', source: STABLES_SCRIPT },
    { key: 'liquidez-global', source: GLOBAL_LIQUIDITY_SCRIPT },
];
