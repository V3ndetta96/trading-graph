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

const BARS_PER_DAY = `// Días que abarca cada vela (diario, 3D, semanal, mensual o intradía)
daysPerBar = timeframe.isdaily ? timeframe.multiplier : timeframe.isweekly ? 7.0 * timeframe.multiplier : timeframe.ismonthly ? 30.4375 * timeframe.multiplier : timeframe.multiplier / 1440.0
barsFor(days) => math.max(1, math.round(days / daysPerBar))`;

const FLEET_EFFICIENCY = `// Eficiencia media de la flota (J/TH), interpolada entre estimaciones públicas:
// 89 J/TH en julio de 2018 y 33 J/TH en mayo de 2023 (Universidad de Cambridge),
// y el valor actual elegido (20 J/TH en diciembre de 2025, J.P. Morgan). Antes de 2018,
// según los equipos de cada época (S3/S5 en 2014-15, S7 en 2016, S9 desde 2017).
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

export const COST_SCRIPT = `//@version=6
indicator("Costo de producción BTC", overlay = true)
// Tres estimaciones del costo de producir un BTC y la franja que forman entre todas.
// 1) Costo eléctrico con la eficiencia media de la flota.
// 2) Costo eléctrico con los equipos de última generación (cota inferior: los mineros más eficientes).
// 3) Piso por dificultad: dificultad / recompensa por la relación precio/dificultad más baja de los
//    últimos años (sin supuestos de electricidad; se rompe cuando el precio marca un mínimo nuevo).
// Datos: MINING:DIFFICULTY y MINING:REWARD (mempool.space). Son estimaciones, no costos reales.

kwhPrice  = input.float(0.05, "Precio de la electricidad (USD/kWh)", minval = 0.005, step = 0.005)
nowEff    = input.float(20.0, "Eficiencia media actual de la flota (J/TH)", minval = 5.0, step = 0.5)
newEffNow = input.float(0.0, "Eficiencia de los equipos nuevos hoy (J/TH, 0 = tabla)", minval = 0.0, step = 0.5)
floorYears = input.int(4, "Piso: años de historia para la relación", minval = 1, maxval = 10)
showFleet = input.bool(true, "Mostrar costo con la flota media")
showNew   = input.bool(true, "Mostrar costo con equipos nuevos")
showFloor = input.bool(true, "Mostrar piso por dificultad")
showBand  = input.bool(true, "Sombrear la franja entre modelos")

${BARS_PER_DAY}

${FLEET_EFFICIENCY}

// Mejor equipo disponible en cada fecha (J/TH al salir al mercado): S3, S5, S7, S9, S17, S19,
// S19 XP, S21, S21 XP, S23 Hydro, S23 XP Hydro.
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
// La recompensa varía por las comisiones: media de 7 días.
rewardAvg = ta.sma(reward, barsFor(7))

fleetCost = costPerBtc(fleetEfficiency(time, nowEff), kwhPrice, diff, rewardAvg)
newEff    = newEffNow > 0 and time >= 1764547200000 ? newEffNow : newEfficiency(time)
newCost   = costPerBtc(newEff, kwhPrice, diff, rewardAvg)

ratio = close / (diff / rewardAvg)
lowestRatio = ta.lowest(ratio[1], barsFor(365.25 * floorYears))
floorCost = diff / rewardAvg * lowestRatio

// math.max/min dan na si algún valor es na: estas versiones lo saltean.
maxOf(a, b) => na(a) ? b : na(b) ? a : math.max(a, b)
minOf(a, b) => na(a) ? b : na(b) ? a : math.min(a, b)
hi = maxOf(maxOf(showFleet ? fleetCost : na, showNew ? newCost : na), showFloor ? floorCost : na)
lo = minOf(minOf(showFleet ? fleetCost : na, showNew ? newCost : na), showFloor ? floorCost : na)

pHi = plot(showBand ? hi : na, "Franja (máximo)", color = color.new(color.orange, 100), display = display.none)
pLo = plot(showBand ? lo : na, "Franja (mínimo)", color = color.new(color.orange, 100), display = display.none)
fill(pHi, pLo, color = color.new(color.orange, 88), title = "Franja de costo")
plot(showFleet ? fleetCost : na, "Costo eléctrico (flota media)", color = color.new(#F6465D, 0), linewidth = 2)
plot(showNew ? newCost : na, "Costo eléctrico (equipos nuevos)", color = color.new(#F5A623, 0), linewidth = 1)
plot(showFloor ? floorCost : na, "Piso por dificultad", color = color.new(#9AA4B2, 0), linewidth = 1, style = plot.style_linebr)
plot(close / fleetCost, "Precio / costo (flota)", display = display.data_window)
`;

export const RIBBONS_SCRIPT = `//@version=6
indicator("Hash Ribbons", overlay = false)
// Medias de 30 y 60 días del hashrate (MINING:HASHRATE, EH/s). Cuando la de 30 cae debajo de
// la de 60, los mineros apagan equipos (capitulación). La recuperación es el cruce hacia arriba;
// la señal de compra clásica la confirma con el precio (media de 10 días sobre la de 20).

fastDays = input.int(30, "Media rápida (días)", minval = 2)
slowDays = input.int(60, "Media lenta (días)", minval = 3)
showBuy  = input.bool(true, "Mostrar señal de compra")

${BARS_PER_DAY}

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

pf = plot(fast, "Hashrate 30 d (EH/s)", color = capitulation ? #F6465D : #2EBD85, linewidth = 2)
ps = plot(slow, "Hashrate 60 d (EH/s)", color = color.new(#9AA4B2, 0), linewidth = 1)
fill(pf, ps, color = capitulation ? color.new(#F6465D, 80) : color.new(#2EBD85, 85), title = "Cinta")
plot(hashrate, "Hashrate diario (EH/s)", display = display.data_window)
bgcolor(capitulation ? color.new(#F6465D, 92) : na, title = "Capitulación")
plotshape(buy, "Señal de compra", shape.labelup, location.bottom, color = #2EBD85, text = "Compra", textcolor = color.white)
`;

export const PUELL_SCRIPT = `//@version=6
indicator("Ingreso de los mineros (múltiplo de Puell)", overlay = false)
// Múltiplo de Puell: lo que ganan los mineros por día con la emisión nueva (subsidio × bloques ×
// precio) dividido por su media de 365 días. Bajo: los mineros cobran poco y suelen vender
// menos o capitular (zonas de compra históricas). Alto: cobran mucho y suelen vender.

lowZone  = input.float(0.5, "Zona baja", step = 0.1)
highZone = input.float(4.0, "Zona alta", step = 0.1)

${BARS_PER_DAY}

subsidy = request.security("MINING:SUBSIDY", timeframe.period, close)
reward  = request.security("MINING:REWARD", timeframe.period, close)
// Un bloque cada 10 minutos en promedio: 144 por día.
issuanceUsd = subsidy * 144 * close
revenueUsd  = reward * 144 * close
avgIssuance = ta.sma(issuanceUsd, barsFor(365))
puell = issuanceUsd / avgIssuance

plot(puell, "Múltiplo de Puell", color = puell < lowZone ? #2EBD85 : puell > highZone ? #F6465D : #60A5FA, linewidth = 2)
hline(1.0, "Media", color = color.new(#9AA4B2, 40), linestyle = hline.style_dotted)
hline(lowZone, "Zona baja", color = color.new(#2EBD85, 30), linestyle = hline.style_dashed)
hline(highZone, "Zona alta", color = color.new(#F6465D, 30), linestyle = hline.style_dashed)
bgcolor(puell < lowZone ? color.new(#2EBD85, 90) : puell > highZone ? color.new(#F6465D, 90) : na, title = "Zonas")
plot(revenueUsd, "Ingreso diario de los mineros (USD)", display = display.data_window)
plot(issuanceUsd, "Emisión diaria (USD)", display = display.data_window)
`;

export const STAGES_SCRIPT = `//@version=6
indicator("Etapas del ciclo", overlay = true)
// Etapa del mercado según el tiempo desde el último halving, con el ritmo de los ciclos
// anteriores (techos 12 a 18 meses después del halving, pisos unos 30 meses después), y
// «Capitulación» cuando el precio está debajo del costo eléctrico de la flota media.
// Es una lectura histórica, no una predicción.

kwhPrice = input.float(0.05, "Precio de la electricidad (USD/kWh)", minval = 0.005, step = 0.005)
nowEff   = input.float(20.0, "Eficiencia media actual de la flota (J/TH)", minval = 5.0, step = 0.5)
showBg    = input.bool(true, "Colorear el fondo por etapa")
showTable = input.bool(true, "Mostrar el cuadro de la etapa actual")
tablePos  = input.string("Abajo a la derecha", "Ubicación del cuadro", options = ["Arriba a la derecha", "Abajo a la derecha", "Abajo a la izquierda"])

${BARS_PER_DAY}

${FLEET_EFFICIENCY}

diff   = request.security("MINING:DIFFICULTY", timeframe.period, close)
reward = request.security("MINING:REWARD", timeframe.period, close)
cost   = costPerBtc(fleetEfficiency(time, nowEff), kwhPrice, diff, ta.sma(reward, barsFor(7)))

// Halvings: noviembre de 2012, julio de 2016, mayo de 2020 y abril de 2024. El de 2028 es una estimación.
lastHalving = time >= 1713571200000 ? 1713571200000 : time >= 1589155200000 ? 1589155200000 : time >= 1468022400000 ? 1468022400000 : time >= 1354060800000 ? 1354060800000 : na
nextHalving = time < 1354060800000 ? 1354060800000 : time < 1468022400000 ? 1468022400000 : time < 1589155200000 ? 1589155200000 : time < 1713571200000 ? 1713571200000 : 1839369600000
days = (time - lastHalving) / 86400000.0
months = days / 30.4375

capitulation = close < cost
stage = na(lastHalving) ? 0 : capitulation ? 5 : months < 12 ? 1 : months < 18 ? 2 : months < 30 ? 3 : 4
stageName = stage == 1 ? "Expansión post-halving" : stage == 2 ? "Zona de techo histórica" : stage == 3 ? "Bajista" : stage == 4 ? "Acumulación" : stage == 5 ? "Capitulación (precio bajo el costo)" : "Sin datos"
stageColor = stage == 1 ? #2EBD85 : stage == 2 ? #F5A623 : stage == 3 ? #F6465D : stage == 4 ? #3B82F6 : stage == 5 ? #A855F7 : #9AA4B2

bgcolor(showBg and stage > 0 ? color.new(stageColor, 90) : na, title = "Etapa")
plot(stage, "Etapa (1 expansión · 2 techo · 3 bajista · 4 acumulación · 5 capitulación)", display = display.data_window)
plot(close / cost, "Precio / costo", display = display.data_window)

var table box = table.new(tablePos == "Arriba a la derecha" ? position.top_right : tablePos == "Abajo a la izquierda" ? position.bottom_left : position.bottom_right, 2, 4, bgcolor = #0B0F17, border_width = 1, border_color = color.new(#9AA4B2, 70))
if showTable and barstate.islast
    table.cell(box, 0, 0, "Etapa", text_color = #9AA4B2, text_size = size.tiny)
    table.cell(box, 1, 0, stageName, text_color = stageColor, text_size = size.tiny)
    table.cell(box, 0, 1, "Desde el halving", text_color = #9AA4B2, text_size = size.tiny)
    table.cell(box, 1, 1, str.tostring(math.round(days)) + " días", text_color = color.white, text_size = size.tiny)
    table.cell(box, 0, 2, "Próximo halving (est.)", text_color = #9AA4B2, text_size = size.tiny)
    table.cell(box, 1, 2, str.tostring(math.round((nextHalving - time) / 86400000.0)) + " días", text_color = color.white, text_size = size.tiny)
    table.cell(box, 0, 3, "Precio / costo", text_color = #9AA4B2, text_size = size.tiny)
    table.cell(box, 1, 3, str.tostring(close / cost, "#.##") + "×", text_color = color.white, text_size = size.tiny)
`;

/** The page's scripts, in the order they are added (overlays first, then panes). */
export const MINING_PAGE_SCRIPTS: readonly { key: string; source: string }[] = [
    { key: 'costo', source: COST_SCRIPT },
    { key: 'etapas', source: STAGES_SCRIPT },
    { key: 'ribbons', source: RIBBONS_SCRIPT },
    { key: 'puell', source: PUELL_SCRIPT },
];
