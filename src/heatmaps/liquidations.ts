// «Mapa de liquidaciones (estimado)»: a heatmap over the price, in the chart's own heatmap
// layer (Vela `defineHeatmap`), of where leveraged positions would be liquidated.
//
// Method (public, the one commercial maps describe; no code or brand of theirs is used):
// every rise of Binance's open interest is new positions opened at about that candle's price.
// That money is split between longs and shorts and between typical leverages (5x, 10x, 25x,
// 50x, 100x), and each part waits at its liquidation price: for a long, entry × (1 − 1/leverage +
// maintenance margin), for a short, entry × (1 + 1/leverage − maintenance margin). A level is
// erased when the price reaches it (those positions were liquidated); a fall of open interest
// closes every waiting level in proportion; and old levels fade with a half-life, since
// positions also close without showing in the totals. Each column is the map as it stood at the
// end of that candle. It is an estimate, not real positions.
import type { InputValue, OHLCV } from '@luxalgo/vela';
import { defineHeatmap, type HeatmapColumn, type HeatmapPalette, type HeatmapSourceContext, type HeatmapView } from '@luxalgo/vela/plugin';
import { DATA, oiBinance } from '../market/derivatives';
import { gridOf, sampler } from '../market/macro';
import { registerLiquidationProfile, setLiqProfile } from './profile-layer';
import { NUMBER_LOCALE, t } from '../app/i18n';

export const LIQ_ESTIMATED = 'tg.liq-estimado';

/** The chart, to leave room for the profile after the newest candle (see makeRoom). */
interface ChartView {
    getVisibleRange(): { from: number; to: number } | null;
    panBy(fraction: number): unknown;
}
let chartView: (() => ChartView | null) | null = null;
export function setLiquidityChart(get: () => ChartView | null): void {
    chartView = get;
}
/** Once per heatmap start: when the newest candle sits at the right edge, pan forward so the
 *  profile has the empty space after it, as when one drags the chart to the left. */
function makeRoom(lastTime: number, barMs: number): void {
    const chart = chartView?.();
    const r = chart?.getVisibleRange();
    if (!chart || !r) return;
    const span = r.to - r.from;
    if (span > 0 && lastTime + barMs >= r.to - span * 0.12) chart.panBy(0.28);
}
export const LIQ_REAL = 'tg.liq-hyperliquid';
const REAL_WINDOW = 0.3;

const MMR = 0.005; // maintenance margin of Binance's first tiers, about 0.4–0.5 %
const LEVERAGES = [5, 10, 25, 50, 100] as const;
/** Rows drawn around each candle's close: ±20 % on short candles, wider on long ones, where the
 *  price travels far and the levels left behind are still worth seeing (5x liquidates at ±19.5 %). */
function windowFor(barMs: number): number {
    const h = barMs / 3_600_000;
    return h <= 1 ? 0.2 : h <= 4 ? 0.3 : 0.5;
}

// ── Look ────────────────────────────────────────────────────────────────────────────────

const PALETTES: Record<string, HeatmapPalette> = {
    // Dark violet to bright yellow over a transparent low end, so the candles stay readable.
    Clásica: [
        { at: 0, color: 'rgba(44, 12, 86, 0)' },
        { at: 0.2, color: 'rgba(52, 24, 120, 0.32)' },
        { at: 0.42, color: 'rgba(52, 72, 190, 0.72)' },
        { at: 0.62, color: 'rgba(31, 158, 154, 0.92)' },
        { at: 0.8, color: '#5fd068' },
        { at: 0.93, color: '#e4ef3c' },
        { at: 1, color: '#fffbd0' },
    ],
    Fuego: [
        { at: 0, color: 'rgba(60, 8, 40, 0)' },
        { at: 0.15, color: 'rgba(110, 16, 70, 0.6)' },
        { at: 0.4, color: '#c2185b' },
        { at: 0.65, color: '#f4511e' },
        { at: 0.85, color: '#ffb300' },
        { at: 1, color: '#fff3c4' },
    ],
};
/** «Largos y cortos»: shorts above the price in cool colors, longs below in warm ones. */
const SHORTS: HeatmapPalette = [
    { at: 0, color: 'rgba(10, 60, 70, 0)' },
    { at: 0.15, color: 'rgba(14, 79, 92, 0.6)' },
    { at: 0.45, color: '#12a39a' },
    { at: 0.75, color: '#46d9b0' },
    { at: 1, color: '#c8ffe9' },
];
const LONGS: HeatmapPalette = [
    { at: 0, color: 'rgba(80, 10, 50, 0)' },
    { at: 0.15, color: 'rgba(110, 18, 64, 0.6)' },
    { at: 0.45, color: '#d81b60' },
    { at: 0.75, color: '#ff7043' },
    { at: 1, color: '#ffe0b2' },
];
const MARKS = { Suave: 'smooth', Bloques: 'tiles', Elipses: 'ellipses' } as const;

// The settings' options read in the app's language; the code works with the Spanish names (the
// ones saved before the app had English), so an English choice is mapped back to them.
const CANON: Record<string, string> = { Classic: 'Clásica', Fire: 'Fuego', 'Longs and shorts': 'Largos y cortos', Soft: 'Suave', Blocks: 'Bloques', Ellipses: 'Elipses', 'By candle': 'Según la vela' };
const canon = (v: InputValue | undefined, fallback: string): string => {
    const s = String(v ?? fallback);
    return CANON[s] ?? s;
};
const PALETTE_OPTS = [t('Clásica', 'Classic'), t('Largos y cortos', 'Longs and shorts'), t('Fuego', 'Fire')];
const MARK_OPTS = [t('Suave', 'Soft'), t('Bloques', 'Blocks'), t('Elipses', 'Ellipses')];

const usd = new Intl.NumberFormat(NUMBER_LOCALE, { notation: 'compact', maximumFractionDigits: 1 });
const formatUsd = (v: number): string => `${usd.format(v)} USD`;

function viewOf(inputs: Readonly<Record<string, InputValue>>, title = t('Liquidaciones estimadas', 'Estimated liquidations'), defaultPalette = 'Clásica'): HeatmapView {
    const paletteName = canon(inputs.palette, defaultPalette);
    const split = paletteName === 'Largos y cortos';
    const hidden = Math.min(0.9, Math.max(0, Number(inputs.hide ?? 30) / 100));
    return {
        mark: MARKS[canon(inputs.mark, 'Suave') as keyof typeof MARKS] ?? 'smooth',
        scale: {
            palette: split ? SHORTS : (PALETTES[paletteName] ?? PALETTES.Clásica!),
            transform: 'sqrt',
            robust: [hidden, 0.995],
            below: 'hide',
            ...(split ? { split: { at: 'last' as const, below: LONGS } } : {}),
        },
        opacity: 0.9,
        extendLast: true,
        profile: false, // drawn by profile-layer.ts instead
        // On a phone the color bar would sit over the profile.
        colorbar: typeof window !== 'undefined' && window.innerWidth < 700 ? false : { position: 'top-right', title },
        hover: 'magnifier',
        format: formatUsd,
    };
}

// ── Model ───────────────────────────────────────────────────────────────────────────────

/** The coin of a chart symbol: BINANCE:BTCUSDT.P → BTC, COINBASE:BTC-USD → BTC, HYPERLIQUID:BTC → BTC. */
export function coinOf(symbol: string): string {
    const bare = symbol.split(':').pop()!.toUpperCase().replace(/\.P$/, '');
    return bare.replace(/(-USD|USDT|USDC|BUSD|USD)$/, '') || bare;
}

/** A row height of about 0.12 % of the price, rounded to 1, 2, 2.5 or 5 × 10^k. */
function niceStep(price: number, share = 0.0012): number {
    const raw = price * share;
    const p = 10 ** Math.floor(Math.log10(raw));
    const m = raw / p;
    return (m < 1.5 ? 1 : m < 2.25 ? 2 : m < 3.5 ? 2.5 : m < 7.5 ? 5 : 10) * p;
}

/** Taller rows on longer candles: hairlines on a daily chart read as noise. */
function stepFor(price: number, barMs: number): number {
    const h = barMs / 3_600_000;
    return niceStep(price, h <= 0.25 ? 0.0008 : h <= 1 ? 0.0012 : h <= 4 ? 0.002 : h <= 24 ? 0.004 : 0.008);
}

/** A bell over the neighbouring rows: positions open over a range of prices and leverages,
 *  not at four exact levels, so each level is spread a little. */
const KERNEL = (() => {
    const sigma = 1.3;
    const w = Array.from({ length: 9 }, (_, i) => Math.exp(-((i - 4) ** 2) / (2 * sigma * sigma)));
    const t = w.reduce((a, b) => a + b, 0);
    return w.map((x) => x / t);
})();
function smoothAt(a: Float64Array, r: number): number {
    let v = 0;
    for (let d = -4; d <= 4; d++) {
        const x = a[r + d];
        if (x) v += x * KERNEL[d + 4]!;
    }
    return v;
}
const smoothAll = (a: Float64Array): Float64Array => a.map((_, r) => smoothAt(a, r));

interface MapState {
    columns: HeatmapColumn[];
    /** Liquidation money waiting at each row after the last candle, by side. */
    longs: Float64Array;
    shorts: Float64Array;
    row0: number;
    step: number;
    window: number;
}

function simulate(bars: readonly OHLCV[], oi: readonly [number, number][], barMs: number, inputs: Readonly<Record<string, InputValue>>): MapState | null {
    const n = bars.length;
    if (n < 3 || !oi.length) return null;
    const last = bars[n - 1]!.close;
    const step = stepFor(last, barMs);
    const WINDOW = windowFor(barMs);
    let lo = Infinity;
    let hi = -Infinity;
    for (const b of bars) {
        if (b.low < lo) lo = b.low;
        if (b.high > hi) hi = b.high;
    }
    const row0 = Math.floor((lo * (1 - WINDOW)) / step);
    const rows = Math.ceil((hi * (1 + WINDOW)) / step) - row0 + 1;
    if (rows > 20_000) return null;
    const rowOf = (price: number): number => Math.floor(price / step) - row0;

    // Open interest at each candle's close, and its changes spread over the candles they cover
    // (4-hour history under a 1-hour chart moves once every four candles), weighted by volume.
    const read = sampler(oi as [number, number][]);
    const oiAt = bars.map((b, i) => read(i + 1 < n ? bars[i + 1]!.time : b.time + barMs));
    const delta = new Float64Array(n);
    let from = -1;
    for (let i = 0; i < n; i++) {
        if (!Number.isFinite(oiAt[i]!)) continue;
        if (from < 0 || !Number.isFinite(oiAt[from]!)) {
            from = i;
            continue;
        }
        if (oiAt[i] === oiAt[from]) continue;
        const d = oiAt[i]! - oiAt[from]!;
        let vol = 0;
        for (let k = from + 1; k <= i; k++) vol += bars[k]!.volume || 0;
        for (let k = from + 1; k <= i; k++) delta[k] += vol > 0 ? (d * (bars[k]!.volume || 0)) / vol : d / (i - from);
        from = i;
    }

    const weights = LEVERAGES.map((l) => Math.max(0, Number(inputs[`w${l}`] ?? 0)));
    const wsum = weights.reduce((a, b) => a + b, 0) || 1;
    const halfLife = Math.max(0.5, Number(inputs.halfLife ?? 10));
    const decay = 0.5 ** (barMs / 86_400_000 / halfLife);
    const byCandle = canon(inputs.split, 'Según la vela') === 'Según la vela';

    const longs = new Float64Array(rows);
    const shorts = new Float64Array(rows);
    const columns: HeatmapColumn[] = [];
    for (let i = 0; i < n; i++) {
        const b = bars[i]!;
        // 1) The candle's range liquidates what it reaches.
        const rl = Math.max(0, rowOf(b.low));
        for (let r = rl; r < rows; r++) longs[r] = 0;
        const rh = Math.min(rows - 1, rowOf(b.high));
        for (let r = 0; r <= rh; r++) shorts[r] = 0;
        // 2) Time and closed positions thin out what waits.
        let keep = decay;
        const prev = i > 0 ? oiAt[i - 1]! : NaN;
        if (delta[i]! < 0 && Number.isFinite(prev) && prev > 0) keep *= Math.max(0, 1 + delta[i]! / prev);
        if (keep !== 1) {
            for (let r = 0; r < rows; r++) {
                longs[r]! *= keep;
                shorts[r]! *= keep;
            }
        }
        // 3) New positions wait at their liquidation prices.
        if (delta[i]! > 0) {
            const entry = (b.high + b.low + b.close) / 3;
            const longShare = byCandle ? (b.close >= b.open ? 0.6 : 0.4) : 0.5;
            LEVERAGES.forEach((lev, k) => {
                const money = (delta[i]! * weights[k]!) / wsum;
                if (money <= 0) return;
                const rL = rowOf(entry * (1 - 1 / lev + MMR));
                const rS = rowOf(entry * (1 + 1 / lev - MMR));
                if (rL >= 0 && rL < rows) longs[rL] += money * longShare;
                if (rS >= 0 && rS < rows) shorts[rS] += money * (1 - longShare);
            });
        }
        // 4) The column: the map at the end of this candle, ±20 % around its close.
        const a = Math.max(0, rowOf(b.close * (1 - WINDOW)));
        const z = Math.min(rows - 1, rowOf(b.close * (1 + WINDOW)));
        const values = new Float32Array(z - a + 1);
        let any = false;
        for (let r = a; r <= z; r++) {
            const v = smoothAt(longs, r) + smoothAt(shorts, r);
            values[r - a] = v > 0 ? v : NaN;
            if (v > 0) any = true;
        }
        if (any) columns.push({ time: b.time, end: b.time + barMs, values, from: (row0 + a) * step });
    }
    return { columns, longs: smoothAll(longs), shorts: smoothAll(shorts), row0, step, window: WINDOW };
}

/** The strongest waiting level above and below the price, for the two price lines. */
function strongest(state: MapState, price: number): { up?: [number, number]; down?: [number, number] } {
    const out: { up?: [number, number]; down?: [number, number] } = {};
    const pr = Math.floor(price / state.step) - state.row0;
    for (let r = 0; r < state.shorts.length; r++) {
        const p = (state.row0 + r + 0.5) * state.step;
        if (r > pr && state.shorts[r]! > (out.up?.[1] ?? 0) && p < price * (1 + state.window)) out.up = [p, state.shorts[r]!];
        if (r < pr && state.longs[r]! > (out.down?.[1] ?? 0) && p > price * (1 - state.window)) out.down = [p, state.longs[r]!];
    }
    return out;
}

// ── Heatmap type ────────────────────────────────────────────────────────────────────────

function start(ctx: HeatmapSourceContext) {
    const coin = coinOf(ctx.symbol);
    const grid = gridOf(ctx.timeframe);
    let inputs = ctx.inputs;
    let stopped = false;
    let paused = false;
    let lastBarTime = 0;
    let lastRun = 0;
    let timer = 0;
    let oi: [number, number][] = [];
    let warned = false;
    let roomMade = false;
    let lastState: MapState | null = null;
    let viewRange: { from: number; to: number } | null = null;

    // The color scale follows what is on screen: its bounds are read from the cells in view
    // (the candles shown and the prices around them), not from the whole history. Otherwise,
    // on short candles, the few hours shown all sat at the top of the scale.
    const rescale = (): void => {
        const state = lastState;
        const bars = ctx.bars();
        if (!state || bars.length < 2) return;
        const lastBar = bars.at(-1)!;
        const range = viewRange ?? { from: bars[Math.max(0, bars.length - 150)]!.time, to: lastBar.time + grid.approx };
        let lo = Infinity;
        let hi = -Infinity;
        for (let i = bars.length - 1; i >= 0; i--) {
            const b = bars[i]!;
            if (b.time > range.to) continue;
            if (b.time < range.from) break;
            if (b.low < lo) lo = b.low;
            if (b.high > hi) hi = b.high;
        }
        if (!Number.isFinite(lo)) {
            lo = lastBar.low;
            hi = lastBar.high;
        }
        const pad = Math.max((hi - lo) * 0.5, lastBar.close * 0.01);
        const pLo = lo - pad;
        const pHi = hi + pad;
        const values: number[] = [];
        const cols = state.columns;
        for (let c = cols.length - 1; c >= 0; c--) {
            const col = cols[c]!;
            const isLast = c === cols.length - 1; // drawn on to the right edge
            if (col.time > range.to && !isLast) continue;
            if ((col.end ?? col.time) < range.from) break;
            const v = col.values as Float32Array;
            const from = col.from as number;
            const k0 = Math.max(0, Math.floor((pLo - from) / state.step));
            const k1 = Math.min(v.length - 1, Math.ceil((pHi - from) / state.step));
            for (let k = k0; k <= k1; k++) {
                const x = v[k]!;
                if (x > 0) values.push(x);
            }
        }
        if (values.length < 20) return;
        values.sort((a, b) => a - b);
        const hidden = Math.min(0.9, Math.max(0, Number(inputs.hide ?? 30) / 100));
        const at = (q: number): number => values[Math.min(values.length - 1, Math.max(0, Math.floor(q * (values.length - 1))))]!;
        const min = at(hidden);
        const max = Math.max(at(0.995), min * 1.0001);
        ctx.setView({ scale: { min, max } });
    };

    const draw = (): void => {
        if (stopped) return;
        const bars = ctx.bars();
        if (!bars.length) return;
        const state = simulate(bars, oi, grid.approx, inputs);
        if (!state) {
            ctx.setStatus('idle');
            if (!warned && oi.length === 0) {
                warned = true;
                // Nothing to draw: no open interest for this coin (no Binance perpetual).
            }
            return;
        }
        ctx.grid.setRows({ step: state.step });
        ctx.grid.set(state.columns);
        lastState = state;
        rescale();
        const price = bars.at(-1)!.close;
        setLiqProfile(ctx.id, inputs.profile === false ? null : { row0: state.row0, step: state.step, longs: state.longs, shorts: state.shorts, price, lastTime: bars.at(-1)!.time, window: state.window });
        if (!roomMade && inputs.profile !== false) {
            roomMade = true;
            window.setTimeout(() => makeRoom(bars.at(-1)!.time, grid.approx), 300);
        }
        const s = strongest(state, price);
        const showLines = inputs.lines !== false;
        ctx.emit({
            priceLines: showLines
                ? [
                      ...(s.up ? [{ id: 'liq-up', paneId: '', price: s.up[0], color: '#46d9b0', lineStyle: 'dashed' as const, width: 1, title: `${t('Cortos', 'Shorts')} ${usd.format(s.up[1])}` }] : []),
                      ...(s.down ? [{ id: 'liq-down', paneId: '', price: s.down[0], color: '#ff7043', lineStyle: 'dashed' as const, width: 1, title: `${t('Largos', 'Longs')} ${usd.format(s.down[1])}` }] : []),
                  ]
                : [],
        });
        ctx.setStatus(ctx.live ? 'live' : 'idle');
        lastRun = Date.now();
        lastBarTime = bars.at(-1)!.time;
    };

    const load = async (): Promise<void> => {
        ctx.setStatus('loading');
        try {
            oi = await oiBinance(coin, grid);
        } catch {
            oi = [];
        }
        draw();
    };

    void load();
    // Fresh open interest every minute (the loader caches; Binance updates every 5 minutes).
    timer = window.setInterval(() => {
        if (!paused && ctx.live) void load();
    }, 60_000);

    return {
        onBars() {
            const bars = ctx.bars();
            const t = bars.at(-1)?.time ?? 0;
            // A new candle, older history, or at most every 15 s on live ticks.
            if (t !== lastBarTime || Date.now() - lastRun > 15_000) draw();
        },
        onViewport(range: { from: number; to: number }) {
            viewRange = range;
            rescale();
        },
        onInputs(next: Readonly<Record<string, InputValue>>) {
            inputs = next;
            draw();
        },
        suspend() {
            paused = true;
        },
        resume() {
            paused = false;
            draw();
        },
        stop() {
            stopped = true;
            window.clearInterval(timer);
            setLiqProfile(ctx.id, null);
        },
    };
}

export function registerLiquidationMaps(): void {
    registerLiquidationProfile();
    defineHeatmap({
        type: LIQ_ESTIMATED,
        title: t('Mapa de liquidaciones (estimado)', 'Liquidation map (estimated)'),
        shortTitle: t('Liquidaciones estimadas', 'Estimated liquidations'),
        placement: 'behind',
        inputs: [
            { key: 'w5', title: '5x', type: 'int', defval: 10, min: 0, max: 100, group: t('Apalancamiento (peso de cada nivel, %)', 'Leverage (weight of each level, %)'), inline: 'lev1' },
            { key: 'w10', title: '10x', type: 'int', defval: 25, min: 0, max: 100, group: t('Apalancamiento (peso de cada nivel, %)', 'Leverage (weight of each level, %)'), inline: 'lev1' },
            { key: 'w25', title: '25x', type: 'int', defval: 30, min: 0, max: 100, group: t('Apalancamiento (peso de cada nivel, %)', 'Leverage (weight of each level, %)'), inline: 'lev1' },
            { key: 'w50', title: '50x', type: 'int', defval: 20, min: 0, max: 100, group: t('Apalancamiento (peso de cada nivel, %)', 'Leverage (weight of each level, %)'), inline: 'lev2' },
            { key: 'w100', title: '100x', type: 'int', defval: 15, min: 0, max: 100, group: t('Apalancamiento (peso de cada nivel, %)', 'Leverage (weight of each level, %)'), inline: 'lev2' },
            { key: 'split', title: t('Reparto entre largos y cortos', 'Split between longs and shorts'), type: 'string', defval: t('Según la vela', 'By candle'), options: [t('Según la vela', 'By candle'), '50 / 50'], group: t('Modelo', 'Model'), tooltip: t('Según la vela: en una vela alcista el 60 % del interés nuevo se toma como largos; en una bajista, el 40 %.', 'By candle: on a bullish candle 60 % of the new interest is taken as longs; on a bearish one, 40 %.') },
            { key: 'halfLife', title: t('Vida media de un nivel (días)', 'Half-life of a level (days)'), type: 'float', defval: 10, min: 0.5, max: 120, step: 0.5, group: t('Modelo', 'Model'), tooltip: t('Las posiciones también se cierran sin aparecer en el total: cada nivel pierde la mitad de su peso en este tiempo.', 'Positions also close without showing in the total: each level loses half its weight in this time.') },
            { key: 'palette', title: t('Colores', 'Colors'), type: 'string', defval: PALETTE_OPTS[0]!, options: PALETTE_OPTS, group: t('Aspecto', 'Style') },
            { key: 'mark', title: t('Estilo', 'Look'), type: 'string', defval: MARK_OPTS[0]!, options: MARK_OPTS, group: t('Aspecto', 'Style') },
            { key: 'hide', title: t('Ocultar lo más débil (%)', 'Hide the weakest (%)'), type: 'int', defval: 30, min: 0, max: 90, group: t('Aspecto', 'Style') },
            { key: 'profile', title: t('Perfil de liquidaciones a la derecha', 'Liquidation profile on the right'), type: 'bool', defval: true, group: t('Aspecto', 'Style') },
            { key: 'lines', title: t('Líneas en el mayor cúmulo arriba y abajo', 'Lines at the biggest cluster above and below'), type: 'bool', defval: true, group: t('Aspecto', 'Style') },
        ],
        grid: { bucket: 'sum', aggregate: 'max', maxColumns: 30_000 },
        view: (inputs) => viewOf(inputs),
        source: start,
    });

    defineHeatmap({
        type: LIQ_REAL,
        title: t('Liquidaciones reales (Hyperliquid)', 'Real liquidations (Hyperliquid)'),
        shortTitle: t('Liquidaciones Hyperliquid', 'Hyperliquid liquidations'),
        placement: 'behind',
        inputs: [
            { key: 'palette', title: t('Colores', 'Colors'), type: 'string', defval: PALETTE_OPTS[0]!, options: [PALETTE_OPTS[0]!, PALETTE_OPTS[2]!, PALETTE_OPTS[1]!], group: t('Aspecto', 'Style') },
            { key: 'mark', title: t('Estilo', 'Look'), type: 'string', defval: MARK_OPTS[0]!, options: MARK_OPTS, group: t('Aspecto', 'Style') },
            { key: 'spread', title: t('Suavizado vertical (% del precio)', 'Vertical smoothing (% of price)'), type: 'float', defval: 0.4, min: 0, max: 2, step: 0.1, group: t('Aspecto', 'Style') },
            { key: 'hide', title: t('Ocultar lo más débil (%)', 'Hide the weakest (%)'), type: 'int', defval: 30, min: 0, max: 90, group: t('Aspecto', 'Style') },
            { key: 'profile', title: t('Perfil de liquidaciones a la derecha', 'Liquidation profile on the right'), type: 'bool', defval: true, group: t('Aspecto', 'Style') },
            { key: 'lines', title: t('Líneas en el mayor cúmulo arriba y abajo', 'Lines at the biggest cluster above and below'), type: 'bool', defval: true, group: t('Aspecto', 'Style') },
        ],
        grid: { bucket: 'sum', aggregate: 'max', maxColumns: 1000 },
        view: (inputs) => viewOf(inputs, t('Liquidaciones reales', 'Real liquidations')),
        source: startReal,
    });
}

// ── Real levels: Hyperliquid snapshots published by the data job (server/hl-positions.ts) ──

interface RealSnapshot {
    t: number;
    long: Array<[number, number]>;
    short: Array<[number, number]>;
}

function startReal(ctx: HeatmapSourceContext) {
    const coin = coinOf(ctx.symbol);
    let inputs = ctx.inputs;
    let stopped = false;
    let snaps: RealSnapshot[] = [];
    let coverage = 0;
    let roomMade = false;

    const draw = (): void => {
        if (stopped) return;
        const bars = ctx.bars();
        if (!bars.length || !snaps.length) {
            ctx.setStatus('idle');
            return;
        }
        const price = bars.at(-1)!.close;
        const step = stepFor(price, gridOf(ctx.timeframe).approx);
        const realWindow = Math.max(REAL_WINDOW, windowFor(gridOf(ctx.timeframe).approx));
        ctx.grid.setRows({ step });
        const spread = Number(inputs.spread ?? 0.4) / 100;
        ctx.grid.set(
            snaps.map((s, i) => {
                // Only levels near the price: far ones (low leverage) would stretch the price scale.
                const levels = [...s.long, ...s.short].filter(([lp]) => lp > price * (1 - realWindow) && lp < price * (1 + realWindow));
                // The accounts read are a sample, so their levels leave gaps; each one is spread over
                // the nearby rows (a bell of ±«spread» of the price) so the map reads as continuous.
                const rows = new Map<number, number>();
                const sigma = Math.max(step, price * spread) / 2;
                const reach = Math.ceil((2 * sigma) / step);
                for (const [lp, v] of levels) {
                    const k0 = Math.round(lp / step);
                    let total = 0;
                    const w: number[] = [];
                    for (let d = -reach; d <= reach; d++) total += w[d + reach] = Math.exp(-((d * step) ** 2) / (2 * sigma * sigma));
                    for (let d = -reach; d <= reach; d++) rows.set(k0 + d, (rows.get(k0 + d) ?? 0) + (v * w[d + reach]!) / total);
                }
                if (i === snaps.length - 1) {
                    // The newest snapshot, by side, for the profile at the right.
                    const ks = [...rows.keys()];
                    const r0 = Math.min(...ks);
                    const len = Math.max(...ks) - r0 + 1;
                    const longs = new Float64Array(len);
                    const shorts = new Float64Array(len);
                    for (const k of ks) {
                        const v = rows.get(k)!;
                        // Below the price it is longs, above it shorts (a position's liquidation is on its losing side).
                        if (k * step < price) longs[k - r0] = v;
                        else shorts[k - r0] = v;
                    }
                    setLiqProfile(ctx.id, inputs.profile === false ? null : { row0: r0, step, longs, shorts, price, lastTime: bars.at(-1)!.time, window: realWindow });
                    if (!roomMade && inputs.profile !== false) {
                        roomMade = true;
                        window.setTimeout(() => makeRoom(bars.at(-1)!.time, gridOf(ctx.timeframe).approx), 300);
                    }
                }
                const keys = [...rows.keys()];
                return { time: s.t, ...(i + 1 < snaps.length ? { end: snaps[i + 1]!.t } : {}), prices: keys.map((k) => k * step), sizes: keys.map((k) => rows.get(k)!) };
            }),
        );
        const last = snaps.at(-1)!;
        const up = last.short.filter(([p]) => p > price).sort((a, b) => b[1] - a[1])[0];
        const down = last.long.filter(([p]) => p < price).sort((a, b) => b[1] - a[1])[0];
        const pct = (coverage * 100).toFixed(0);
        ctx.emit({
            title: t(`Liquidaciones reales (Hyperliquid) · ${pct} % del interés abierto`, `Real liquidations (Hyperliquid) · ${pct} % of open interest`),
            shortTitle: t(`Liquidaciones Hyperliquid · ${pct} % del OI`, `Hyperliquid liquidations · ${pct} % of OI`),
            priceLines:
                inputs.lines === false
                    ? []
                    : [
                          ...(up ? [{ id: 'hl-up', paneId: '', price: up[0], color: '#46d9b0', lineStyle: 'dashed' as const, width: 1, title: `${t('Cortos', 'Shorts')} ${usd.format(up[1])}` }] : []),
                          ...(down ? [{ id: 'hl-down', paneId: '', price: down[0], color: '#ff7043', lineStyle: 'dashed' as const, width: 1, title: `${t('Largos', 'Longs')} ${usd.format(down[1])}` }] : []),
                      ],
        });
        ctx.setStatus('idle');
    };

    const load = async (): Promise<void> => {
        ctx.setStatus('loading');
        try {
            const res = await fetch(`${DATA}hl-liqhist-${coin}.json`, { cache: 'no-cache' });
            if (res.ok) {
                const body = (await res.json()) as { coverage?: number; snapshots?: RealSnapshot[] };
                snaps = Array.isArray(body.snapshots) ? body.snapshots : [];
                coverage = Number(body.coverage) || 0;
            } else snaps = [];
        } catch {
            snaps = [];
        }
        draw();
    };
    void load();
    const timer = window.setInterval(() => void load(), 30 * 60_000);
    return {
        onBars() {
            /* the snapshots do not follow the candles; the price lines do on the next load */
        },
        onInputs(next: Readonly<Record<string, InputValue>>) {
            inputs = next;
            draw();
        },
        stop() {
            stopped = true;
            setLiqProfile(ctx.id, null);
            window.clearInterval(timer);
        },
    };
}
