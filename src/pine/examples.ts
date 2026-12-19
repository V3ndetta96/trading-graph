// Original example scripts shipped with the app (written for Trading Graph; not copied
// from any third-party script). Signals are illustrative technical examples only.
import type { ScriptLanguage } from './scripts';
import { PUELL_BANDS_SCRIPT } from '../pages/mining-scripts';
import { BASIS_SCRIPT, LIQUIDATIONS_SCRIPT, LSR_SCRIPT } from '../pages/deriv-scripts';
import { DASHBOARD_SCRIPT, GLOBAL_LIQUIDITY_SCRIPT, STABLES_SCRIPT } from '../pages/macro-scripts';
import { TR, TR_OTHER, t, type Tr } from '../app/i18n';

export interface ExampleScript {
    key: string;
    name: string;
    description: string;
    category: string;
    language: ScriptLanguage;
    source: string;
}

// Built in both languages: the library keeps copies, and an untouched copy follows the app's
// language (src/pine/library.ts).
const build = (L: Tr): ExampleScript[] => [
    {
        key: 'demo',
        name: L('Trading Graph Demo · Tendencia y señales', 'Trading Graph Demo · Trend and signals'),
        description: L('Cinta de EMAs coloreada por tendencia, bandas ATR, señales de compra/venta de ejemplo y panel resumen.', 'EMA ribbon colored by trend, ATR bands, example buy/sell signals and a summary panel.'),
        category: 'Señales',
        language: 'pine',
        source: `//@version=5
indicator("${L('Trading Graph Demo · Tendencia y señales', 'Trading Graph Demo · Trend and signals')}", shorttitle="TG Demo", overlay=true)
${L('// Ejemplo original de Trading Graph. Las señales son ejemplos técnicos, no recomendaciones.', '// Original Trading Graph example. Signals are technical examples, not recommendations.')}
fastLen = input.int(21, "${L('EMA rápida', 'Fast EMA')}", minval=1, group="${L('Medias', 'Averages')}")
slowLen = input.int(55, "${L('EMA lenta', 'Slow EMA')}", minval=1, group="${L('Medias', 'Averages')}")
trendLen = input.int(200, "${L('EMA de tendencia', 'Trend EMA')}", minval=1, group="${L('Medias', 'Averages')}")
atrLen = input.int(14, "${L('Periodo ATR', 'ATR period')}", minval=1, group="${L('Bandas', 'Bands')}")
atrMult = input.float(2.0, "${L('Multiplicador ATR', 'ATR multiplier')}", minval=0.1, step=0.1, group="${L('Bandas', 'Bands')}")
showSignals = input.bool(true, "${L('Mostrar señales de ejemplo', 'Show example signals')}", group="${L('Señales', 'Signals')}")

fast = ta.ema(close, fastLen)
slow = ta.ema(close, slowLen)
trend = ta.ema(close, trendLen)
atr = ta.atr(atrLen)
upper = slow + atr * atrMult
lower = slow - atr * atrMult

bull = fast > slow and close > trend
bear = fast < slow and close < trend
ribbonColor = bull ? color.new(#22c55e, 70) : bear ? color.new(#ef4444, 70) : color.new(#a78bfa, 80)

pFast = plot(fast, "${L('EMA rápida', 'Fast EMA')}", color=#22d3ee, linewidth=2)
pSlow = plot(slow, "${L('EMA lenta', 'Slow EMA')}", color=#a78bfa, linewidth=2)
plot(trend, "${L('EMA de tendencia', 'Trend EMA')}", color=#f59e0b, linewidth=3)
fill(pFast, pSlow, color=ribbonColor, title="${L('Cinta de tendencia', 'Trend ribbon')}")
pUp = plot(upper, "${L('Banda superior', 'Upper band')}", color=color.new(#22d3ee, 60))
pLo = plot(lower, "${L('Banda inferior', 'Lower band')}", color=color.new(#22d3ee, 60))
fill(pUp, pLo, color=color.new(#22d3ee, 94), title="${L('Banda ATR', 'ATR band')}")

crossUp = ta.crossover(fast, slow)
crossDn = ta.crossunder(fast, slow)
buy = showSignals and crossUp and close > trend
sell = showSignals and crossDn and close < trend
plotshape(buy, "${L('Compra (ejemplo)', 'Buy (example)')}", shape.labelup, location.belowbar, color=#22c55e, text="${L('COMPRA', 'BUY')}", textcolor=color.white, size=size.small)
plotshape(sell, "${L('Venta (ejemplo)', 'Sell (example)')}", shape.labeldown, location.abovebar, color=#ef4444, text="${L('VENTA', 'SELL')}", textcolor=color.white, size=size.small)
alertcondition(buy, "${L('Compra (ejemplo)', 'Buy (example)')}", "${L('Señal técnica de ejemplo: cruce alcista a favor de la tendencia', 'Example technical signal: bullish cross with the trend')}")
alertcondition(sell, "${L('Venta (ejemplo)', 'Sell (example)')}", "${L('Señal técnica de ejemplo: cruce bajista a favor de la tendencia', 'Example technical signal: bearish cross with the trend')}")

var table panel = table.new(position.top_right, 2, 3, bgcolor=color.new(#0B0F17, 10), border_width=1, border_color=color.new(#3B82F6, 40))
if barstate.islast
    table.cell(panel, 0, 0, "Trading Graph Demo", text_color=#60A5FA)
    table.cell(panel, 1, 0, "${L('ejemplo técnico', 'technical example')}", text_color=color.gray)
    table.cell(panel, 0, 1, "${L('Tendencia', 'Trend')}", text_color=color.white)
    table.cell(panel, 1, 1, bull ? "${L('Alcista', 'Bullish')}" : bear ? "${L('Bajista', 'Bearish')}" : "Neutral", text_color=bull ? #22c55e : bear ? #ef4444 : #a78bfa)
    table.cell(panel, 0, 2, "ATR", text_color=color.white)
    table.cell(panel, 1, 2, str.tostring(atr, "#.##"), text_color=color.white)
`,
    },
    {
        key: 'ema-ribbon',
        name: 'EMA 20/50/200',
        description: L('Tres medias móviles exponenciales configurables sobre el precio.', 'Three configurable exponential moving averages over the price.'),
        category: 'Tendencia',
        language: 'pine',
        source: `//@version=5
indicator("EMA 20/50/200", overlay=true)
src = input.source(close, "${L('Fuente', 'Source')}")
len1 = input.int(20, "${L('EMA rápida', 'Fast EMA')}", minval=1)
len2 = input.int(50, "${L('EMA media', 'Middle EMA')}", minval=1)
len3 = input.int(200, "${L('EMA lenta', 'Slow EMA')}", minval=1)
plot(ta.ema(src, len1), "EMA 20", color=#22d3ee, linewidth=1)
plot(ta.ema(src, len2), "EMA 50", color=#a78bfa, linewidth=2)
plot(ta.ema(src, len3), "EMA 200", color=#f59e0b, linewidth=3)
`,
    },
    {
        key: 'ma-cross',
        name: L('Cruce de medias', 'Moving average cross'),
        description: L('Cruce de una media rápida y una lenta (EMA o SMA) con marcas y alertas.', 'Cross of a fast and a slow average (EMA or SMA) with marks and alerts.'),
        category: 'Señales',
        language: 'pine',
        source: `//@version=5
indicator("Cruce de medias", overlay=true)
fastLen = input.int(9, "${L('Media rápida', 'Fast average')}", minval=1)
slowLen = input.int(21, "${L('Media lenta', 'Slow average')}", minval=1)
useEma = input.bool(true, "${L('Usar EMA (si no, SMA)', 'Use EMA (otherwise SMA)')}")
fast = useEma ? ta.ema(close, fastLen) : ta.sma(close, fastLen)
slow = useEma ? ta.ema(close, slowLen) : ta.sma(close, slowLen)
up = ta.crossover(fast, slow)
down = ta.crossunder(fast, slow)
plot(fast, "${L('Rápida', 'Fast')}", color=#22c55e, linewidth=2)
plot(slow, "${L('Lenta', 'Slow')}", color=#ef4444, linewidth=2)
plotshape(up, "${L('Cruce alcista', 'Bullish cross')}", shape.triangleup, location.belowbar, color=#22c55e, size=size.small)
plotshape(down, "${L('Cruce bajista', 'Bearish cross')}", shape.triangledown, location.abovebar, color=#ef4444, size=size.small)
alertcondition(up, "${L('Cruce alcista', 'Bullish cross')}", "${L('La media rápida cruzó por encima de la lenta', 'The fast average crossed above the slow one')}")
alertcondition(down, "${L('Cruce bajista', 'Bearish cross')}", "${L('La media rápida cruzó por debajo de la lenta', 'The fast average crossed below the slow one')}")
`,
    },
    {
        key: 'rsi',
        name: L('RSI personalizado', 'Custom RSI'),
        description: L('RSI con zonas de sobrecompra/sobreventa coloreadas.', 'RSI with colored overbought/oversold zones.'),
        category: 'Momentum',
        language: 'pine',
        source: `//@version=5
indicator("${L('RSI personalizado', 'Custom RSI')}", overlay=false)
len = input.int(14, "${L('Longitud', 'Length')}", minval=1)
src = input.source(close, "${L('Fuente', 'Source')}")
ob = input.int(70, "${L('Sobrecompra', 'Overbought')}")
os = input.int(30, "${L('Sobreventa', 'Oversold')}")
r = ta.rsi(src, len)
col = r > ob ? #ef4444 : r < os ? #22c55e : #a78bfa
plot(r, "RSI", color=col, linewidth=2)
hline(ob, "${L('Sobrecompra', 'Overbought')}", color=#ef4444, linestyle=hline.style_dashed)
hline(os, "${L('Sobreventa', 'Oversold')}", color=#22c55e, linestyle=hline.style_dashed)
hline(50, "${L('Nivel medio', 'Middle level')}", color=color.gray, linestyle=hline.style_dotted)
bgcolor(r > ob ? color.new(#ef4444, 88) : r < os ? color.new(#22c55e, 88) : na)
`,
    },
    {
        key: 'macd',
        name: L('MACD personalizado (v6)', 'Custom MACD (v6)'),
        description: L('MACD con histograma de cuatro colores. Escrito en Pine Script v6.', 'MACD with a four-color histogram. Written in Pine Script v6.'),
        category: 'Momentum',
        language: 'pine',
        source: `//@version=6
indicator("${L('MACD personalizado', 'Custom MACD')}", overlay=false)
fastLen = input.int(12, "${L('Rápida', 'Fast')}", minval=1)
slowLen = input.int(26, "${L('Lenta', 'Slow')}", minval=1)
sigLen = input.int(9, "${L('Señal', 'Signal')}", minval=1)
[macdLine, signalLine, hist] = ta.macd(close, fastLen, slowLen, sigLen)
histColor = hist >= 0 ? (hist > hist[1] ? #22c55e : #86efac) : (hist < hist[1] ? #ef4444 : #fca5a5)
plot(hist, "${L('Histograma', 'Histogram')}", color=histColor, style=plot.style_columns)
plot(macdLine, "MACD", color=#22d3ee, linewidth=2)
plot(signalLine, "${L('Señal', 'Signal')}", color=#f59e0b, linewidth=2)
hline(0, "${L('Cero', 'Zero')}", color=color.gray)
`,
    },
    {
        key: 'bb',
        name: L('Bandas de Bollinger', 'Bollinger Bands'),
        description: L('Bandas de Bollinger con relleno.', 'Bollinger Bands with fill.'),
        category: 'Volatilidad',
        language: 'pine',
        source: `//@version=5
indicator("${L('Bandas de Bollinger', 'Bollinger Bands')}", shorttitle="BB", overlay=true)
len = input.int(20, "${L('Longitud', 'Length')}", minval=1)
mult = input.float(2.0, "${L('Desviaciones', 'Deviations')}", minval=0.1, step=0.1)
src = input.source(close, "${L('Fuente', 'Source')}")
[mid, upper, lower] = ta.bb(src, len, mult)
p1 = plot(upper, "${L('Superior', 'Upper')}", color=#22d3ee)
p2 = plot(lower, "${L('Inferior', 'Lower')}", color=#22d3ee)
plot(mid, "${L('Media', 'Basis')}", color=#f59e0b)
fill(p1, p2, color=color.new(#22d3ee, 90), title="${L('Fondo', 'Background')}")
`,
    },
    {
        key: 'breakout',
        name: L('Señales de ruptura', 'Breakout signals'),
        description: L('Ruptura del máximo/mínimo de las últimas N velas, con marcas y alertas.', 'Break of the high/low of the last N candles, with marks and alerts.'),
        category: 'Señales',
        language: 'pine',
        source: `//@version=5
indicator("${L('Señales de ruptura', 'Breakout signals')}", overlay=true)
len = input.int(20, "${L('Velas del rango', 'Range candles')}", minval=2)
hiNow = ta.highest(high, len)
loNow = ta.lowest(low, len)
hi = hiNow[1]
lo = loNow[1]
breakUp = ta.crossover(close, hi)
breakDn = ta.crossunder(close, lo)
plot(hi, "${L('Máximo del rango', 'Range high')}", color=color.new(#22c55e, 30), style=plot.style_stepline)
plot(lo, "${L('Mínimo del rango', 'Range low')}", color=color.new(#ef4444, 30), style=plot.style_stepline)
plotshape(breakUp, "${L('Ruptura alcista', 'Bullish breakout')}", shape.labelup, location.belowbar, color=#22c55e, text="${L('Ruptura', 'Breakout')}", textcolor=color.white, size=size.small)
plotshape(breakDn, "${L('Ruptura bajista', 'Bearish breakout')}", shape.labeldown, location.abovebar, color=#ef4444, text="${L('Ruptura', 'Breakout')}", textcolor=color.white, size=size.small)
alertcondition(breakUp, "${L('Ruptura alcista', 'Bullish breakout')}", "${L('El cierre superó el máximo del rango', 'The close broke above the range high')}")
alertcondition(breakDn, "${L('Ruptura bajista', 'Bearish breakout')}", "${L('El cierre perforó el mínimo del rango', 'The close broke below the range low')}")
`,
    },
    {
        key: 'trend',
        name: L('Indicador de tendencia', 'Trend indicator'),
        description: L('Tendencia por SuperTrend con color de velas y marcas de cambio.', 'SuperTrend trend with candle colors and change marks.'),
        category: 'Tendencia',
        language: 'pine',
        source: `//@version=5
indicator("${L('Indicador de tendencia', 'Trend indicator')}", overlay=true)
atrLen = input.int(10, "${L('Periodo ATR', 'ATR period')}", minval=1)
factor = input.float(3.0, "${L('Multiplicador', 'Multiplier')}", minval=0.1, step=0.1)
[st, dir] = ta.supertrend(factor, atrLen)
upTrend = dir < 0
plot(upTrend ? st : na, "${L('Soporte', 'Support')}", color=#22c55e, linewidth=2, style=plot.style_linebr)
plot(upTrend ? na : st, "${L('Resistencia', 'Resistance')}", color=#ef4444, linewidth=2, style=plot.style_linebr)
barcolor(upTrend ? #22c55e : #ef4444)
plotshape(upTrend and not upTrend[1], "${L('Cambio a alcista', 'Turn bullish')}", shape.circle, location.belowbar, color=#22c55e, size=size.tiny)
plotshape(not upTrend and upTrend[1], "${L('Cambio a bajista', 'Turn bearish')}", shape.circle, location.abovebar, color=#ef4444, size=size.tiny)
`,
    },
    {
        key: 'mtf',
        name: 'Multi-timeframe (request.security)',
        description: L('EMA y tendencia de una temporalidad superior sobre el gráfico actual.', 'EMA and trend of a higher timeframe on the current chart.'),
        category: 'Multi-timeframe',
        language: 'pine',
        source: `//@version=5
indicator("Multi-timeframe", overlay=true)
tf = input.timeframe("D", "${L('Temporalidad superior', 'Higher timeframe')}")
len = input.int(20, "EMA", minval=1)
htfEma = request.security(syminfo.tickerid, tf, ta.ema(close, len))
htfClose = request.security(syminfo.tickerid, tf, close)
plot(htfEma, "${L('EMA temporalidad superior', 'Higher timeframe EMA')}", color=#f59e0b, linewidth=2, style=plot.style_stepline)
bgcolor(htfClose > htfEma ? color.new(#22c55e, 92) : color.new(#ef4444, 92))
`,
    },
    {
        key: 'strategy',
        name: L('Estrategia de ejemplo · Cruce EMA', 'Example strategy · EMA cross'),
        description: L('Estrategia simple para el Probador de estrategias (comisión 0,1 %).', 'Simple strategy for the Strategy tester (0.1 % commission).'),
        category: 'Estrategias',
        language: 'pine',
        source: `//@version=5
strategy("${L('Estrategia de ejemplo · Cruce EMA', 'Example strategy · EMA cross')}", overlay=true, initial_capital=10000, default_qty_type=strategy.percent_of_equity, default_qty_value=10, commission_type=strategy.commission.percent, commission_value=0.1)
fastLen = input.int(12, "${L('EMA rápida', 'Fast EMA')}", minval=1)
slowLen = input.int(26, "${L('EMA lenta', 'Slow EMA')}", minval=1)
fast = ta.ema(close, fastLen)
slow = ta.ema(close, slowLen)
plot(fast, "${L('EMA rápida', 'Fast EMA')}", color=#22d3ee)
plot(slow, "${L('EMA lenta', 'Slow EMA')}", color=#f59e0b)
goLong = ta.crossover(fast, slow)
goFlat = ta.crossunder(fast, slow)
if goLong
    strategy.entry("${L('Largo', 'Long')}", strategy.long)
if goFlat
    strategy.close("${L('Largo', 'Long')}")
`,
    },
    {
        key: 'js-ema',
        name: L('EMA doble (PineTS JavaScript)', 'Double EMA (PineTS JavaScript)'),
        description: L('El mismo tipo de indicador escrito con la sintaxis JavaScript de PineTS. Requiere permiso explícito.', 'The same kind of indicator written with PineTS JavaScript syntax. Needs explicit permission.'),
        category: 'Tendencia',
        language: 'pinets-js',
        source: `// PineTS (JavaScript) · ${L('ejemplo original de Trading Graph.', 'original Trading Graph example.')}
// ${L('Se ejecuta en el modo «PineTS (JavaScript)», dentro del entorno aislado.', 'It runs in “PineTS (JavaScript)” mode, inside the sandbox.')}
($) => {
    const { close } = $.data;
    const { ta, plot, indicator } = $.pine;
    indicator('${L('EMA doble (PineTS JS)', 'Double EMA (PineTS JS)')}', { overlay: true });
    const fast = ta.ema(close, 20);
    const slow = ta.ema(close, 50);
    plot(fast, 'EMA 20', { color: '#22d3ee', linewidth: 2 });
    plot(slow, 'EMA 50', { color: '#f59e0b', linewidth: 2 });
}
`,
    },
    {
        key: 'puell-bands',
        name: L('Bandas de Puell', 'Puell bands'),
        description: L('Precios a los que el múltiplo de Puell valdría 0,5 y 1 (y 4, apagada por defecto): zonas donde los mineros cobran muy poco o mucho. Datos de minería diarios (MINING:SUBSIDY).', 'Prices at which the Puell multiple would be 0.5 and 1 (and 4, off by default): zones where miners earn very little or a lot. Daily mining data (MINING:SUBSIDY).'),
        category: 'Ciclo minero',
        language: 'pine',
        source: PUELL_BANDS_SCRIPT(L),
    },
    {
        key: 'basis',
        name: L('Basis perpetuo − spot', 'Perpetual − spot basis'),
        description: L('Diferencia entre el perpetuo y el spot de Binance, en %, suavizada.', 'Difference between Binance perpetual and spot, in %, smoothed.'),
        category: 'Derivados',
        language: 'pine',
        source: BASIS_SCRIPT(L),
    },
    {
        key: 'lsr',
        name: L('Largos/cortos (Binance)', 'Longs/shorts (Binance)'),
        description: L('Cuentas largas sobre cuentas cortas en los perpetuos de Binance, con zonas alta y baja.', 'Long accounts over short accounts on Binance perpetuals, with high and low zones.'),
        category: 'Derivados',
        language: 'pine',
        source: LSR_SCRIPT(L),
    },
    {
        key: 'liquidations',
        name: L('Liquidaciones en vivo (Binance)', 'Live liquidations (Binance)'),
        description: L('Liquidaciones de largos y cortos por vela desde que se abre el gráfico (Binance solo las transmite en vivo).', 'Long and short liquidations per candle since the chart opened (Binance only streams them live).'),
        category: 'Derivados',
        language: 'pine',
        source: LIQUIDATIONS_SCRIPT(L),
    },
    {
        key: 'stablecoins',
        name: L('Oferta de stablecoins', 'Stablecoin supply'),
        description: L('USDT, USDC y el resto en circulación (DefiLlama): variación de 30 y 7 días, o la oferta total. Crece cuando entra dinero nuevo a cripto.', 'USDT, USDC and the rest in circulation (DefiLlama): 30- and 7-day change, or the total supply. It grows when new money comes into crypto.'),
        category: 'Liquidez',
        language: 'pine',
        source: STABLES_SCRIPT(L),
    },
    {
        key: 'global-liquidity',
        name: L('Liquidez global (M2 + stablecoins)', 'Global liquidity (M2 + stablecoins)'),
        description: L('M2 de 21 economías en dólares más las stablecoins, en billones de USD, con adelanto opcional para compararla con el precio.', 'M2 of 21 economies in dollars plus stablecoins, in trillions of USD, with an optional lead to compare it with the price.'),
        category: 'Liquidez',
        language: 'pine',
        source: GLOBAL_LIQUIDITY_SCRIPT(L),
    },
    {
        key: 'daily-reading',
        name: L('Lectura del día', 'Daily reading'),
        description: L('Cuadro con costo de producción, etapa del ciclo, Hash Ribbons, funding, interés abierto, stablecoins y liquidez global, con alertas.', 'Table with production cost, cycle stage, Hash Ribbons, funding, open interest, stablecoins and global liquidity, with alerts.'),
        category: 'Liquidez',
        language: 'pine',
        source: DASHBOARD_SCRIPT(L),
    },
];

export const EXAMPLES: ExampleScript[] = build(TR);
/** The same examples in the other language. */
export const EXAMPLES_OTHER: ExampleScript[] = build(TR_OTHER);

/** Examples added after the first release: offered once to libraries that already exist. */
export const LATER_EXAMPLES: readonly string[] = ['puell-bands', 'basis', 'lsr', 'liquidations', 'stablecoins', 'global-liquidity', 'daily-reading'];

export const BLANK_PINE = `//@version=6
indicator("${t('Mi indicador', 'My indicator')}", overlay=true)
len = input.int(20, "${t('Longitud', 'Length')}", minval=1)
plot(ta.sma(close, len), "SMA", color=#7b61ff, linewidth=2)
`;

export const BLANK_JS = `// PineTS (JavaScript)
($) => {
    const { close } = $.data;
    const { ta, plot, indicator } = $.pine;
    indicator('${t('Mi indicador JS', 'My JS indicator')}', { overlay: true });
    plot(ta.sma(close, 20), 'SMA', { color: '#7b61ff', linewidth: 2 });
}
`;
