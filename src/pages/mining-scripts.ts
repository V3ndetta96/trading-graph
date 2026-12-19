// Pine scripts of the «Ciclo minero» page (src/pages/pages.ts). Own versions built from public
// methods and the MINING: series (server/macro.ts, docs/CICLO-MINERO.md); no formula or brand
// of any commercial provider is copied. Every assumption is an input, editable from the
// indicator's settings.
//
// Shared pieces, pasted into each script (Pine has no includes):
// - Bars per day, so day-based lengths keep their meaning on 1D, 3D, 1W, 1M and intraday.
// - Electricity cost per BTC from difficulty: one block takes difficulty × 2^32 hashes on
//   average, so the energy per block is efficiency (J/TH) × difficulty × 2^32 / 10^12, and
//   cost per BTC = energy (kWh) × price (USD/kWh) / reward per block (BTC). It does not use the
//   daily hashrate estimate, which is noisy.
//
// Each script is built in Spanish or English (`L`, src/app/i18n.ts): titles, settings, plots,
// tables and comments. A menu setting the user picked in one language keeps working in the
// other: the code compares it with both (`either`).
import { TR, TR_OTHER, type Tr } from '../app/i18n';

/** Pine condition: `name` equals the option in either language. */
export const either = (name: string, es: string, en: string): string => `(${name} == "${es}" or ${name} == "${en}")`;

export const BARS_PER_DAY = (L: Tr): string => `// ${L('Días que abarca cada vela (diario, 3D, semanal, mensual o intradía)', 'Days each candle spans (daily, 3D, weekly, monthly or intraday)')}
daysPerBar = timeframe.isdaily ? timeframe.multiplier : timeframe.isweekly ? 7.0 * timeframe.multiplier : timeframe.ismonthly ? 30.4375 * timeframe.multiplier : timeframe.multiplier / 1440.0
barsFor(days) => math.max(1, math.round(days / daysPerBar))`;

export const FLEET_EFFICIENCY = (L: Tr): string => `${L(`// Eficiencia media de la flota (J/TH), interpolada entre estimaciones públicas:
// 89 J/TH en julio de 2018 y 33 J/TH en mayo de 2023 (Universidad de Cambridge),
// y el valor actual elegido (20 J/TH en diciembre de 2025, J.P. Morgan). Antes de 2018,
// según los equipos de cada época (S3/S5 en 2014-15, S7 en 2016, S9 desde 2017).`, `// Average fleet efficiency (J/TH), interpolated between public estimates:
// 89 J/TH in July 2018 and 33 J/TH in May 2023 (University of Cambridge),
// and the chosen current value (20 J/TH in December 2025, J.P. Morgan). Before 2018,
// from the machines of each period (S3/S5 in 2014-15, S7 in 2016, S9 from 2017).`)}
logInterp(t, t0, v0, t1, v1) => math.exp(math.log(v0) + (math.log(v1) - math.log(v0)) * (t - t0) / (t1 - t0))
fleetEfficiency(t, nowEff) =>
    t < 1388534400000 ? 2000.0 :
     t < 1420070400000 ? logInterp(t, 1388534400000, 2000.0, 1420070400000, 700.0) :
     t < 1451606400000 ? logInterp(t, 1420070400000, 700.0, 1451606400000, 300.0) :
     t < 1483228800000 ? logInterp(t, 1451606400000, 300.0, 1483228800000, 130.0) :
     t < 1530403200000 ? logInterp(t, 1483228800000, 130.0, 1530403200000, 89.0) :
     t < 1590969600000 ? logInterp(t, 1530403200000, 89.0, 1590969600000, 55.0) :
     t < 1682899200000 ? logInterp(t, 1590969600000, 55.0, 1682899200000, 33.0) :
     t < 1764547200000 ? logInterp(t, 1682899200000, 33.0, 1764547200000, nowEff) : nowEff
costPerBtc(eff, kwhPrice, diff, reward) => eff * diff * 4294967296.0 / 1e12 / 3.6e6 * kwhPrice / reward`;

export const COST_SCRIPT = (L: Tr): string => `//@version=6
indicator("${L('Costo de producción BTC', 'BTC production cost')}", overlay = true)
${L(`// Tres estimaciones del costo de producir un BTC y la franja que forman entre todas.
// 1) Costo eléctrico con la eficiencia media de la flota.
// 2) Costo eléctrico con los equipos de última generación (cota inferior: los mineros más eficientes).
// 3) Piso por dificultad: dificultad / recompensa por la relación precio/dificultad más baja de los
//    últimos años (sin supuestos de electricidad; se rompe cuando el precio marca un mínimo nuevo).
// Datos: MINING:DIFFICULTY y MINING:REWARD (mempool.space). Son estimaciones, no costos reales.`, `// Three estimates of the cost of producing one BTC and the band they form together.
// 1) Electricity cost with the average fleet efficiency.
// 2) Electricity cost with latest-generation machines (lower bound: the most efficient miners).
// 3) Difficulty floor: difficulty / reward times the lowest price/difficulty ratio of recent
//    years (no electricity assumptions; it breaks when the price makes a new low).
// Data: MINING:DIFFICULTY and MINING:REWARD (mempool.space). These are estimates, not real costs.`)}

kwhPrice  = input.float(0.05, "${L('Precio de la electricidad (USD/kWh)', 'Electricity price (USD/kWh)')}", minval = 0.005, step = 0.005)
nowEff    = input.float(20.0, "${L('Eficiencia media actual de la flota (J/TH)', 'Current average fleet efficiency (J/TH)')}", minval = 5.0, step = 0.5)
newEffNow = input.float(0.0, "${L('Eficiencia de los equipos nuevos hoy (J/TH, 0 = tabla)', 'New machines\' efficiency today (J/TH, 0 = table)')}", minval = 0.0, step = 0.5)
floorYears = input.int(4, "${L('Piso: años de historia para la relación', 'Floor: years of history for the ratio')}", minval = 1, maxval = 10)
showFleet = input.bool(true, "${L('Mostrar costo con la flota media', 'Show cost with the average fleet')}")
showNew   = input.bool(true, "${L('Mostrar costo con equipos nuevos', 'Show cost with new machines')}")
showFloor = input.bool(true, "${L('Mostrar piso por dificultad', 'Show difficulty floor')}")
showBand  = input.bool(true, "${L('Sombrear la franja entre modelos', 'Shade the band between models')}")

${BARS_PER_DAY(L)}

${FLEET_EFFICIENCY(L)}

${L(`// Mejor equipo disponible en cada fecha (J/TH al salir al mercado): S3, S5, S7, S9, S17, S19,
// S19 XP, S21, S21 XP, S23 Hydro, S23 XP Hydro.`, `// Best machine available at each date (J/TH at launch): S3, S5, S7, S9, S17, S19,
// S19 XP, S21, S21 XP, S23 Hydro, S23 XP Hydro.`)}
newEfficiency(t) =>
    t < 1417392000000 ? 762.5 :
     t < 1441065600000 ? 508.6 :
     t < 1464739200000 ? 273.4 :
     t < 1554076800000 ? 98.0 :
     t < 1588291200000 ? 45.0 :
     t < 1656633600000 ? 34.5 :
     t < 1701388800000 ? 21.5 :
     t < 1727740800000 ? 17.5 :
     t < 1748736000000 ? 13.5 :
     t < 1785542400000 ? 9.5 : 8.9

diff   = request.security("MINING:DIFFICULTY", timeframe.period, close)
reward = request.security("MINING:REWARD", timeframe.period, close)
${L(`// La recompensa varía por las comisiones: media de 7 días.`, `// The reward varies with fees: 7-day average.`)}
rewardAvg = ta.sma(reward, barsFor(7))

fleetCost = costPerBtc(fleetEfficiency(time, nowEff), kwhPrice, diff, rewardAvg)
newEff    = newEffNow > 0 and time >= 1764547200000 ? newEffNow : newEfficiency(time)
newCost   = costPerBtc(newEff, kwhPrice, diff, rewardAvg)

ratio = close / (diff / rewardAvg)
lowestRatio = ta.lowest(ratio[1], barsFor(365.25 * floorYears))
floorCost = diff / rewardAvg * lowestRatio

${L(`// math.max/min dan na si algún valor es na: estas versiones lo saltean.`, `// math.max/min return na if any value is na: these versions skip it.`)}
maxOf(a, b) => na(a) ? b : na(b) ? a : math.max(a, b)
minOf(a, b) => na(a) ? b : na(b) ? a : math.min(a, b)
hi = maxOf(maxOf(showFleet ? fleetCost : na, showNew ? newCost : na), showFloor ? floorCost : na)
lo = minOf(minOf(showFleet ? fleetCost : na, showNew ? newCost : na), showFloor ? floorCost : na)

pHi = plot(showBand ? hi : na, "${L('Franja (máximo)', 'Band (high)')}", color = color.new(color.orange, 100), display = display.none)
pLo = plot(showBand ? lo : na, "${L('Franja (mínimo)', 'Band (low)')}", color = color.new(color.orange, 100), display = display.none)
fill(pHi, pLo, color = color.new(color.orange, 88), title = "${L('Franja de costo', 'Cost band')}")
plot(showFleet ? fleetCost : na, "${L('Costo eléctrico (flota media)', 'Electricity cost (average fleet)')}", color = color.new(#F6465D, 0), linewidth = 2)
plot(showNew ? newCost : na, "${L('Costo eléctrico (equipos nuevos)', 'Electricity cost (new machines)')}", color = color.new(#F5A623, 0), linewidth = 1)
plot(showFloor ? floorCost : na, "${L('Piso por dificultad', 'Difficulty floor')}", color = color.new(#9AA4B2, 0), linewidth = 1, style = plot.style_linebr)
plot(close / fleetCost, "${L('Precio / costo (flota)', 'Price / cost (fleet)')}", display = display.data_window)
`;

export const RIBBONS_SCRIPT = (L: Tr): string => `//@version=6
indicator("Hash Ribbons", overlay = false)
${L(`// Medias de 30 y 60 días del hashrate (MINING:HASHRATE, EH/s). Cuando la de 30 cae debajo de
// la de 60, los mineros apagan equipos (capitulación). La recuperación es el cruce hacia arriba;
// la señal de compra clásica la confirma con el precio (media de 10 días sobre la de 20).`, `// 30- and 60-day averages of the hashrate (MINING:HASHRATE, EH/s). When the 30-day one falls below
// the 60-day one, miners switch machines off (capitulation). Recovery is the cross back up;
// the classic buy signal confirms it with the price (10-day average above the 20-day one).`)}

fastDays = input.int(30, "${L('Media rápida (días)', 'Fast average (days)')}", minval = 2)
slowDays = input.int(60, "${L('Media lenta (días)', 'Slow average (days)')}", minval = 3)
showBuy  = input.bool(true, "${L('Mostrar señal de compra', 'Show buy signal')}")

${BARS_PER_DAY(L)}

hashrate = request.security("MINING:HASHRATE", timeframe.period, close)
fast = ta.sma(hashrate, barsFor(fastDays))
slow = ta.sma(hashrate, barsFor(slowDays))
capitulation = fast < slow
recovery = ta.crossover(fast, slow)
priceUp = ta.sma(close, barsFor(10)) > ta.sma(close, barsFor(20))
var bool waiting = false
if recovery
    waiting := true
if capitulation
    waiting := false
buy = showBuy and waiting and priceUp and not capitulation
if buy
    waiting := false

pf = plot(fast, "${L('Hashrate 30 d (EH/s)', 'Hashrate 30 d (EH/s)')}", color = capitulation ? #F6465D : #2EBD85, linewidth = 2)
ps = plot(slow, "${L('Hashrate 60 d (EH/s)', 'Hashrate 60 d (EH/s)')}", color = color.new(#9AA4B2, 0), linewidth = 1)
fill(pf, ps, color = capitulation ? color.new(#F6465D, 80) : color.new(#2EBD85, 85), title = "${L('Cinta', 'Ribbon')}")
plot(hashrate, "${L('Hashrate diario (EH/s)', 'Daily hashrate (EH/s)')}", display = display.data_window)
bgcolor(capitulation ? color.new(#F6465D, 92) : na, title = "${L('Capitulación', 'Capitulation')}")
plotshape(buy, "${L('Señal de compra', 'Buy signal')}", shape.labelup, location.bottom, color = #2EBD85, text = "${L('Compra', 'Buy')}", textcolor = color.white)
`;

export const PUELL_BANDS_SCRIPT = (L: Tr): string => `//@version=6
indicator("${L('Bandas de Puell', 'Puell bands')}", overlay = true)
${L(`// Múltiplo de Puell llevado al precio: a qué precio la emisión diaria de los mineros (subsidio ×
// 144 bloques × precio) valdría 0,5, 1 o 4 veces su media de 365 días. Debajo de la banda baja
// los mineros cobran muy poco (históricamente, zonas de piso); encima de la alta cobran mucho y
// suelen vender. En los últimos ciclos el múltiplo llega cada vez menos alto en los techos.
// Datos: MINING:SUBSIDY (mempool.space).`, `// Puell multiple turned into prices: the price at which the miners' daily issuance (subsidy ×
// 144 blocks × price) would be 0.5, 1 or 4 times its 365-day average. Below the low band
// miners earn very little (historically, floor zones); above the high one they earn a lot and
// tend to sell. In recent cycles the multiple has peaked lower and lower at the tops.
// Data: MINING:SUBSIDY (mempool.space).`)}

lowZone  = input.float(0.5, "${L('Banda baja (múltiplo)', 'Low band (multiple)')}", step = 0.1)
highZone = input.float(4.0, "${L('Banda alta (múltiplo)', 'High band (multiple)')}", step = 0.1)
showMid  = input.bool(true, "${L('Mostrar la media (múltiplo 1)', 'Show the average (multiple 1)')}")
${L(`// Apagada por defecto: casi no se alcanza en los últimos ciclos y estira la escala del precio.`, `// Off by default: it is hardly reached in recent cycles and stretches the price scale.`)}
showHigh = input.bool(false, "${L('Mostrar la banda alta', 'Show the high band')}")

${BARS_PER_DAY(L)}

subsidy = request.security("MINING:SUBSIDY", timeframe.period, close)
issuanceUsd = subsidy * 144 * close
avgIssuance = ta.sma(issuanceUsd, barsFor(365))
${L(`// Precio al que el múltiplo valdría «m»: m × media / (subsidio × 144).`, `// Price at which the multiple would be «m»: m × average / (subsidy × 144).`)}
priceAt(m) => m * avgIssuance / (subsidy * 144)
puell = issuanceUsd / avgIssuance

plot(priceAt(lowZone), "${L('Banda baja', 'Low band')}", color = #2EBD85, linewidth = 2)
plot(showMid ? priceAt(1.0) : na, "${L('Media (múltiplo 1)', 'Average (multiple 1)')}", color = color.new(#9AA4B2, 30), linewidth = 1, style = plot.style_linebr)
plot(showHigh ? priceAt(highZone) : na, "${L('Banda alta', 'High band')}", color = #F6465D, linewidth = 2)
plot(puell, "${L('Múltiplo de Puell', 'Puell multiple')}", display = display.data_window)
`;

export const STAGES_SCRIPT = (L: Tr): string => `//@version=6
indicator("${L('Etapas del ciclo', 'Cycle stages')}", overlay = true)
${L(`// Etapa del mercado según el tiempo desde el último halving, con el ritmo de los ciclos
// anteriores (techos 12 a 18 meses después del halving, pisos unos 30 meses después), y
// «Capitulación» cuando el precio está debajo del costo eléctrico de la flota media.
// Es una lectura histórica, no una predicción.`, `// Market stage from the time since the last halving, with the rhythm of previous cycles
// (tops 12 to 18 months after the halving, bottoms about 30 months after), and
// «Capitulation» when the price is below the average fleet's electricity cost.
// It is a historical reading, not a prediction.`)}

kwhPrice = input.float(0.05, "${L('Precio de la electricidad (USD/kWh)', 'Electricity price (USD/kWh)')}", minval = 0.005, step = 0.005)
nowEff   = input.float(20.0, "${L('Eficiencia media actual de la flota (J/TH)', 'Current average fleet efficiency (J/TH)')}", minval = 5.0, step = 0.5)
showBg    = input.bool(true, "${L('Colorear el fondo por etapa', 'Color the background by stage')}")
showTable = input.bool(true, "${L('Mostrar el cuadro de la etapa actual', 'Show the current stage table')}")
tablePos  = input.string("${L('Abajo a la derecha', 'Bottom right')}", "${L('Ubicación del cuadro', 'Table position')}", options = ["${L('Arriba a la derecha', 'Top right')}", "${L('Abajo a la derecha', 'Bottom right')}", "${L('Abajo a la izquierda', 'Bottom left')}"])

${BARS_PER_DAY(L)}

${FLEET_EFFICIENCY(L)}

diff   = request.security("MINING:DIFFICULTY", timeframe.period, close)
reward = request.security("MINING:REWARD", timeframe.period, close)
cost   = costPerBtc(fleetEfficiency(time, nowEff), kwhPrice, diff, ta.sma(reward, barsFor(7)))

${L(`// Halvings: noviembre de 2012, julio de 2016, mayo de 2020 y abril de 2024. El de 2028 es una estimación.`, `// Halvings: November 2012, July 2016, May 2020 and April 2024. The 2028 one is an estimate.`)}
lastHalving = time >= 1713571200000 ? 1713571200000 : time >= 1589155200000 ? 1589155200000 : time >= 1468022400000 ? 1468022400000 : time >= 1354060800000 ? 1354060800000 : na
nextHalving = time < 1354060800000 ? 1354060800000 : time < 1468022400000 ? 1468022400000 : time < 1589155200000 ? 1589155200000 : time < 1713571200000 ? 1713571200000 : 1839369600000
days = (time - lastHalving) / 86400000.0
months = days / 30.4375

capitulation = close < cost
stage = na(lastHalving) ? 0 : capitulation ? 5 : months < 12 ? 1 : months < 18 ? 2 : months < 30 ? 3 : 4
stageName = stage == 1 ? "${L('Expansión post-halving', 'Post-halving expansion')}" : stage == 2 ? "${L('Zona de techo histórica', 'Historical top zone')}" : stage == 3 ? "${L('Bajista', 'Bear market')}" : stage == 4 ? "${L('Acumulación', 'Accumulation')}" : stage == 5 ? "${L('Capitulación (precio bajo el costo)', 'Capitulation (price below cost)')}" : "${L('Sin datos', 'No data')}"
stageColor = stage == 1 ? #2EBD85 : stage == 2 ? #F5A623 : stage == 3 ? #F6465D : stage == 4 ? #3B82F6 : stage == 5 ? #A855F7 : #9AA4B2

bgcolor(showBg and stage > 0 ? color.new(stageColor, 90) : na, title = "${L('Etapa', 'Stage')}")
plot(stage, "${L('Etapa (1 expansión · 2 techo · 3 bajista · 4 acumulación · 5 capitulación)', 'Stage (1 expansion · 2 top · 3 bear · 4 accumulation · 5 capitulation)')}", display = display.data_window)
plot(close / cost, "${L('Precio / costo', 'Price / cost')}", display = display.data_window)

var table box = table.new(${either('tablePos', 'Arriba a la derecha', 'Top right')} ? position.top_right : ${either('tablePos', 'Abajo a la izquierda', 'Bottom left')} ? position.bottom_left : position.bottom_right, 2, 4, bgcolor = #0B0F17, border_width = 1, border_color = color.new(#9AA4B2, 70))
if showTable and barstate.islast
    table.cell(box, 0, 0, "${L('Etapa', 'Stage')}", text_color = #9AA4B2, text_size = size.tiny)
    table.cell(box, 1, 0, stageName, text_color = stageColor, text_size = size.tiny)
    table.cell(box, 0, 1, "${L('Desde el halving', 'Since the halving')}", text_color = #9AA4B2, text_size = size.tiny)
    table.cell(box, 1, 1, str.tostring(math.round(days)) + "${L(' días', ' days')}", text_color = color.white, text_size = size.tiny)
    table.cell(box, 0, 2, "${L('Próximo halving (est.)', 'Next halving (est.)')}", text_color = #9AA4B2, text_size = size.tiny)
    table.cell(box, 1, 2, str.tostring(math.round((nextHalving - time) / 86400000.0)) + "${L(' días', ' days')}", text_color = color.white, text_size = size.tiny)
    table.cell(box, 0, 3, "${L('Precio / costo', 'Price / cost')}", text_color = #9AA4B2, text_size = size.tiny)
    table.cell(box, 1, 3, str.tostring(close / cost, "#.##") + "×", text_color = color.white, text_size = size.tiny)
`;

/** The page's scripts, in the order they are added (overlays first, then panes). */
export const MINING_PAGE_SCRIPTS: readonly { key: string; source: string; other: string }[] = [
    { key: 'costo', source: COST_SCRIPT(TR), other: COST_SCRIPT(TR_OTHER) },
    { key: 'etapas', source: STAGES_SCRIPT(TR), other: STAGES_SCRIPT(TR_OTHER) },
    { key: 'ribbons', source: RIBBONS_SCRIPT(TR), other: RIBBONS_SCRIPT(TR_OTHER) },
];
