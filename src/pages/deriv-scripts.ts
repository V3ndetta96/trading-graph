// Pine scripts of the «Derivados» page (src/pages/pages.ts) and of the «Derivados» category of
// «Mis indicadores». They read the DERIV: series (src/market/derivatives.ts): Binance and
// Hyperliquid together. The coin follows the chart (BTCUSDT.P → BTC) unless one is chosen.

const COIN = `coinMode = input.string("Del gráfico", "Moneda", options = ["Del gráfico", "BTC", "ETH", "SOL"])
coin = coinMode == "Del gráfico" ? syminfo.basecurrency : coinMode`;

const BARS_PER_DAY = `daysPerBar = timeframe.isdaily ? timeframe.multiplier : timeframe.isweekly ? 7.0 * timeframe.multiplier : timeframe.ismonthly ? 30.4375 * timeframe.multiplier : timeframe.multiplier / 1440.0
barsFor(days) => math.max(1, math.round(days / daysPerBar))`;

export const OI_SCRIPT = `//@version=6
indicator("Interés abierto agregado", overlay = false)
// Contratos abiertos de Binance y Hyperliquid sumados, en dólares. Sube cuando entra
// apalancamiento nuevo y baja cuando se cierran o liquidan posiciones. Con el precio:
// precio y OI suben juntos = posiciones nuevas a favor de la suba; precio sube y OI baja =
// cierre de cortos; precio baja y OI sube = cortos nuevos; los dos bajan = cierre de largos.
// Hyperliquid no publica historial de interés abierto: se guarda una foto por día desde el
// 19/12/2026, y antes su parte se estima con la proporción Hyperliquid/Binance de esa primera foto.
${COIN}

${BARS_PER_DAY}

oi  = request.security("DERIV:" + coin + "_OI", timeframe.period, close)
oiB = request.security("DERIV:" + coin + "_OI_BINANCE", timeframe.period, close)
oiH = request.security("DERIV:" + coin + "_OI_HL", timeframe.period, close)
change = (oi / oi[barsFor(1)] - 1) * 100

plot(oi, "Interés abierto (USD)", color = oi >= nz(oi[1], oi) ? #2EBD85 : #F6465D, linewidth = 2)
plot(oiB, "Binance (USD)", display = display.data_window)
plot(oiH, "Hyperliquid (USD)", display = display.data_window)
plot(change, "Variación en 24 h (%)", display = display.data_window)
`;

export const FUNDING_SCRIPT = `//@version=6
indicator("Funding y basis", overlay = false)
// Funding: lo que pagan los largos a los cortos (positivo) o al revés (negativo), promedio de
// Binance y Hyperliquid ponderado por su interés abierto, anualizado (% por año: la tasa de cada
// 8 h × 3 × 365). El neutro de Binance, 0,01 % cada 8 h, es un 10,95 % anual; muy por encima
// indica exceso de largos apalancados. En la ventana de datos está también en % cada 8 h.
// Basis (apagado por defecto): cuánto más caro (o barato) está el perpetuo de Binance que el
// spot, en %, suavizado. También está como indicador propio en Mis indicadores.

highFunding = input.float(30.0, "Funding alto (% anual)", step = 1.0)
showBasis = input.bool(false, "Mostrar basis (en %, sin anualizar)")
basisLen  = input.int(6, "Suavizado del basis (velas)", minval = 1)
${COIN}

fund  = request.security("DERIV:" + coin + "_FUNDING", timeframe.period, close)
fundB = request.security("DERIV:" + coin + "_FUNDING_BINANCE", timeframe.period, close)
fundH = request.security("DERIV:" + coin + "_FUNDING_HL", timeframe.period, close)
perp  = request.security("BINANCE:" + coin + "USDT.P", timeframe.period, close)
spot  = request.security("BINANCE:" + coin + "USDT", timeframe.period, close)
basis = ta.ema((perp / spot - 1) * 100, basisLen)
// % cada 8 h → % anual
yearly = fund * 3 * 365

fundColor = yearly >= highFunding ? #F6465D : yearly > 10.95 ? #F5A623 : yearly < 0 ? #2EBD85 : #9AA4B2
plot(yearly, "Funding agregado (% anual)", color = fundColor, style = plot.style_columns)
plot(showBasis ? basis : na, "Basis perpetuo − spot (%)", color = #60A5FA, linewidth = 2)
hline(10.95, "Neutro de Binance (10,95 % anual)", color = color.new(#9AA4B2, 40), linestyle = hline.style_dotted)
hline(0, "Cero", color = color.new(#9AA4B2, 70))
plot(fund, "Funding agregado (% cada 8 h)", display = display.data_window)
plot(fundB * 3 * 365, "Funding Binance (% anual)", display = display.data_window)
plot(fundH * 3 * 365, "Funding Hyperliquid (% anual)", display = display.data_window)
plot(basis, "Basis suavizado (%)", display = display.data_window)
`;

export const CVD_SCRIPT = `//@version=6
indicator("CVD spot vs perpetuos", overlay = false)
// Delta de volumen acumulado (CVD): compras agresivas menos ventas agresivas (órdenes que
// toman liquidez), sumadas desde la primera vela visible, en dólares, por separado en spot y en
// perpetuos de Binance. Si el precio sube con el CVD de spot subiendo, compran con dinero real;
// si sube solo el de perpetuos, la suba la empuja el apalancamiento. Importa la pendiente, no el
// valor: el punto de partida depende de cuánto historial esté cargado.
${COIN}

dSpot = request.security("DERIV:" + coin + "_CVD_SPOT", timeframe.period, close)
dPerp = request.security("DERIV:" + coin + "_CVD_PERP", timeframe.period, close)
cvdSpot = ta.cum(nz(dSpot))
cvdPerp = ta.cum(nz(dPerp))

plot(cvdSpot, "CVD spot (USD)", color = #60A5FA, linewidth = 2)
plot(cvdPerp, "CVD perpetuos (USD)", color = #F5A623, linewidth = 2)
plot(dSpot, "Delta spot de la vela (USD)", display = display.data_window)
plot(dPerp, "Delta perpetuos de la vela (USD)", display = display.data_window)
`;

export const BASIS_SCRIPT = `//@version=6
indicator("Basis perpetuo − spot", overlay = false, precision = 4)
// Cuánto más caro (positivo) o barato (negativo) cotiza el perpetuo de Binance frente al spot,
// en %. Un basis positivo y creciente indica demanda apalancada de largos; negativo, presión de
// cortos o ventas de cobertura. Suavizado con una media exponencial porque los cierres de los dos
// mercados no coinciden al segundo.
basisLen = input.int(6, "Suavizado (velas)", minval = 1)
${COIN}

perp = request.security("BINANCE:" + coin + "USDT.P", timeframe.period, close)
spot = request.security("BINANCE:" + coin + "USDT", timeframe.period, close)
raw = (perp / spot - 1) * 100
basis = ta.ema(raw, basisLen)
plot(basis, "Basis suavizado (%)", color = basis >= 0 ? #F5A623 : #60A5FA, linewidth = 2)
plot(raw, "Basis de la vela (%)", display = display.data_window)
hline(0, "Cero", color = color.new(#9AA4B2, 60))
`;

export const LSR_SCRIPT = `//@version=6
indicator("Largos/cortos (Binance)", overlay = false, precision = 3)
// Cuentas con posición larga dividido por cuentas con posición corta en los perpetuos de
// Binance. Mide cuántas cuentas, no cuánto dinero. Valores muy altos suelen marcar un mercado
// cargado de largos minoristas (combustible para liquidaciones si el precio cae).
highRatio = input.float(2.5, "Relación alta", step = 0.1)
lowRatio  = input.float(1.0, "Relación baja", step = 0.1)
${COIN}

ratio = request.security("DERIV:" + coin + "_LSR", timeframe.period, close)
plot(ratio, "Largos / cortos", color = ratio >= highRatio ? #F6465D : ratio <= lowRatio ? #2EBD85 : #60A5FA, linewidth = 2)
hline(highRatio, "Alta", color = color.new(#F6465D, 40), linestyle = hline.style_dashed)
hline(lowRatio, "Baja", color = color.new(#2EBD85, 40), linestyle = hline.style_dashed)
`;

export const LIQUIDATIONS_SCRIPT = `//@version=6
indicator("Liquidaciones en vivo (Binance)", overlay = false)
// Liquidaciones de los perpetuos de Binance por vela, en dólares: largos hacia abajo (rojo) y
// cortos hacia arriba (verde). Binance las transmite solo en vivo y como mucho una por segundo
// por par, así que se ven desde que se abre el gráfico y son una muestra, no el total.
${COIN}

longs  = request.security("DERIV:" + coin + "_LIQ_LONG", timeframe.period, close)
shorts = request.security("DERIV:" + coin + "_LIQ_SHORT", timeframe.period, close)
plot(-nz(longs), "Largos liquidados (USD)", color = #F6465D, style = plot.style_columns)
plot(nz(shorts), "Cortos liquidados (USD)", color = #2EBD85, style = plot.style_columns)
hline(0, "Cero", color = color.new(#9AA4B2, 60))
`;

/** The page's scripts, in order. */
export const DERIV_PAGE_SCRIPTS: readonly { key: string; source: string }[] = [
    { key: 'oi', source: OI_SCRIPT },
    { key: 'funding', source: FUNDING_SCRIPT },
    { key: 'cvd', source: CVD_SCRIPT },
];
