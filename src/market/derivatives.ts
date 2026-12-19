// Chart data for derivatives symbols, `DERIV:<COIN>_<FIELD>` (BTC, ETH, SOL… any coin listed on
// both exchanges for the live part):
//   OI, OI_BINANCE, OI_HL               open interest in US dollars (aggregate = Binance + Hyperliquid;
//                                       Hyperliquid's share is estimated before its first snapshot)
//   FUNDING, FUNDING_BINANCE, FUNDING_HL funding rate in percent per 8 hours (aggregate weighted by OI)
//   LSR                                 Binance long/short ratio of accounts
//   CVD_SPOT, CVD_PERP                  taker buy minus taker sell volume per bar, in US dollars
//   LIQ_LONG, LIQ_SHORT                 liquidations per bar on Binance, in US dollars (live only)
// Long history comes from the files the daily job publishes (server/derivatives.ts); the latest
// days come straight from Binance and Hyperliquid in the browser and override them where both
// exist. Each value holds until the next one, like the macro series (src/market/macro.ts).
import type { BarRange, DataProvider, OHLCV, ProviderInfo, SymbolDescriptor, SymbolInfo } from '@luxalgo/vela';
import { workspace } from '../app/app';
import { gridOf, sampler, slots, type Grid } from './macro';
import { t } from '../app/i18n';

type Point = [time: number, value: number];

const MIN = 60_000;
const HOUR = 60 * MIN;
const H4 = 4 * HOUR;
const FAPI = 'https://fapi.binance.com';
const SPOT = 'https://api.binance.com';
const HL = 'https://api.hyperliquid.xyz/info';
const FORCE_WS = 'wss://fstream.binance.com/market/ws';
/** The published files: the app's own copy on the web and phone; the PC version reads the
 *  same files from the published site (GitHub Pages answers other origins). */
export const DATA = __STATIC_BUILD__ ? `${import.meta.env.BASE_URL}data/` : 'https://v3ndetta96.github.io/trading-graph/data/';
const TTL = 5 * MIN;
const POLL = 60_000;

export const DERIV_FIELDS: Record<string, { name: string; unit: string }> = {
    OI: { name: t('Interés abierto agregado (Binance + Hyperliquid)', 'Aggregated open interest (Binance + Hyperliquid)'), unit: 'USD' },
    OI_BINANCE: { name: t('Interés abierto en Binance', 'Open interest on Binance'), unit: 'USD' },
    OI_HL: { name: t('Interés abierto en Hyperliquid', 'Open interest on Hyperliquid'), unit: 'USD' },
    FUNDING: { name: t('Funding agregado, ponderado por interés abierto', 'Aggregated funding, weighted by open interest'), unit: t('% cada 8 h', '% every 8 h') },
    FUNDING_BINANCE: { name: t('Funding en Binance', 'Funding on Binance'), unit: t('% cada 8 h', '% every 8 h') },
    FUNDING_HL: { name: t('Funding en Hyperliquid', 'Funding on Hyperliquid'), unit: t('% cada 8 h', '% every 8 h') },
    LSR: { name: t('Relación largos/cortos de cuentas (Binance)', 'Long/short account ratio (Binance)'), unit: t('largos / cortos', 'longs / shorts') },
    CVD_SPOT: { name: t('Delta de volumen agresivo en spot (Binance)', 'Aggressive volume delta on spot (Binance)'), unit: t('USD por vela', 'USD per candle') },
    CVD_PERP: { name: t('Delta de volumen agresivo en perpetuos (Binance)', 'Aggressive volume delta on perpetuals (Binance)'), unit: t('USD por vela', 'USD per candle') },
    LIQ_LONG: { name: t('Liquidaciones de largos (Binance, en vivo)', 'Long liquidations (Binance, live)'), unit: t('USD por vela', 'USD per candle') },
    LIQ_SHORT: { name: t('Liquidaciones de cortos (Binance, en vivo)', 'Short liquidations (Binance, live)'), unit: t('USD por vela', 'USD per candle') },
};
const LISTED_COINS = ['BTC', 'ETH', 'SOL'];

function parseTicker(ticker: string): { coin: string; field: string } {
    const m = /^([A-Z0-9]{2,12})_([A-Z_]+)$/.exec(ticker.trim().toUpperCase());
    if (!m || !(m[2]! in DERIV_FIELDS)) throw new Error(t(`DERIV:${ticker} no existe (campos: ${Object.keys(DERIV_FIELDS).join(', ')})`, `DERIV:${ticker} does not exist (fields: ${Object.keys(DERIV_FIELDS).join(', ')})`));
    return { coin: m[1]!, field: m[2]! };
}

// ── Fetching, cached briefly ────────────────────────────────────────────────────────────

const cache = new Map<string, { until: number; promise: Promise<Point[]> }>();
const told = new Set<string>();

function remember(key: string, ttl: number, load: () => Promise<Point[]>): Promise<Point[]> {
    const hit = cache.get(key);
    if (hit && Date.now() < hit.until) return hit.promise;
    const entry = { until: Date.now() + ttl, promise: load() };
    entry.promise.catch(() => (entry.until = Date.now() + 30_000));
    cache.set(key, entry);
    return entry.promise;
}

/** A live source that fails leaves the published history; the user hears it once. */
async function soft(what: string, load: () => Promise<Point[]>): Promise<Point[]> {
    try {
        return await load();
    } catch (err) {
        if (!told.has(what)) {
            told.add(what);
            workspace()?.toast(t(`No se pudieron leer los datos en vivo de ${what}: ${err instanceof Error ? err.message : String(err)}. Se muestra el historial publicado.`, `Could not read live data from ${what}: ${err instanceof Error ? err.message : String(err)}. Showing the published history.`), 'info', 10_000);
        }
        return [];
    }
}

async function json<T>(url: string, init?: RequestInit): Promise<T> {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
}

const hlPost = <T>(body: unknown): Promise<T> => json<T>(HL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

const published = (coin: string, field: string): Promise<Point[]> =>
    remember(`pub:${coin}:${field}`, 30 * MIN, async () => {
        const res = await fetch(`${DATA}deriv-${coin}_${field}.json`, { cache: 'no-cache' });
        if (res.status === 404) return [];
        if (!res.ok) throw new Error(`historial publicado: HTTP ${res.status}`);
        const body = (await res.json()) as { points?: Point[] };
        return Array.isArray(body.points) ? body.points : [];
    }).catch(() => []);

function merge(...lists: Point[][]): Point[] {
    const map = new Map<number, number>();
    for (const list of lists) for (const [t, v] of list) if (Number.isFinite(t) && Number.isFinite(v)) map.set(t, v);
    return [...map.entries()].sort((a, b) => a[0] - b[0]);
}

/** Binance statistics period for a bar length: the largest one not longer than the bar. */
function statsPeriod(grid: Grid): string {
    const minutes = grid.approx / MIN;
    const periods: Array<[number, string]> = [[1440, '1d'], [720, '12h'], [360, '6h'], [240, '4h'], [120, '2h'], [60, '1h'], [30, '30m'], [15, '15m'], [5, '5m']];
    return periods.find(([m]) => m <= minutes)?.[1] ?? '5m';
}

const binanceStats = (path: string, field: string, coin: string, grid: Grid): Promise<Point[]> => {
    const period = statsPeriod(grid);
    return remember(`bs:${path}:${coin}:${period}`, TTL, async () => {
        const rows = await json<Array<Record<string, string | number>>>(`${FAPI}/futures/data/${path}?symbol=${coin}USDT&period=${period}&limit=500`);
        return rows.map((r) => [Number(r.timestamp), Number(r[field])] as Point);
    });
};

const binanceFunding = (coin: string): Promise<Point[]> =>
    remember(`bf:${coin}`, TTL, async () => {
        const [rows, info] = await Promise.all([
            json<Array<{ fundingTime: number; fundingRate: string }>>(`${FAPI}/fapi/v1/fundingRate?symbol=${coin}USDT&limit=1000`),
            json<Array<{ symbol: string; fundingIntervalHours: number }>>(`${FAPI}/fapi/v1/fundingInfo`).catch(() => []),
        ]);
        const hours = info.find((i) => i.symbol === `${coin}USDT`)?.fundingIntervalHours ?? 8;
        return rows.map((r) => [Math.round(r.fundingTime / 1000) * 1000, (Number(r.fundingRate) * 100 * 8) / hours] as Point);
    });

const hlFunding = (coin: string): Promise<Point[]> =>
    remember(`hf:${coin}`, TTL, async () => {
        const rows = await hlPost<Array<{ time: number; fundingRate: string }>>({ type: 'fundingHistory', coin, startTime: Date.now() - 20 * 24 * HOUR });
        return rows.map((r) => [r.time, Number(r.fundingRate) * 100 * 8] as Point);
    });

// The live Hyperliquid figures, per coin (filled by hlNowLoad).
const hlNowMap = new Map<string, { oi: number; funding: number }>();
const hlNowLoad = (): Promise<void> =>
    remember('hlnow', MIN, async () => {
        const [meta, ctxs] = await hlPost<[{ universe: Array<{ name: string }> }, Array<{ openInterest: string; markPx: string; funding: string }>]>({ type: 'metaAndAssetCtxs' });
        meta.universe.forEach((u, i) => {
            const c = ctxs[i];
            if (c) hlNowMap.set(u.name, { oi: Number(c.openInterest) * Number(c.markPx), funding: Number(c.funding) * 100 * 8 });
        });
        return [];
    }).then(() => undefined);

// ── Series by field ─────────────────────────────────────────────────────────────────────

/** Binance open interest in USD (published history + live), for the liquidation map. */
export async function oiBinance(coin: string, grid: Grid): Promise<Point[]> {
    const [pub, live] = await Promise.all([published(coin, 'OI_BINANCE'), soft(t('Binance (interés abierto)', 'Binance (open interest)'), () => binanceStats('openInterestHist', 'sumOpenInterestValue', coin, grid))]);
    return merge(pub, live);
}

async function oiHl(coin: string): Promise<Point[]> {
    const pub = await published(coin, 'OI_HL');
    await soft('Hyperliquid', async () => (await hlNowLoad(), []));
    const now = hlNowMap.get(coin);
    return merge(pub, now ? [[Date.now(), now.oi]] : []);
}

async function fundingBinance(coin: string): Promise<Point[]> {
    const [pub, live] = await Promise.all([published(coin, 'FUND_BINANCE'), soft('Binance (funding)', () => binanceFunding(coin))]);
    return merge(pub, live);
}

async function fundingHl(coin: string): Promise<Point[]> {
    const [pub, live] = await Promise.all([published(coin, 'FUND_HL'), soft('Hyperliquid (funding)', () => hlFunding(coin))]);
    await soft('Hyperliquid', async () => (await hlNowLoad(), []));
    const now = hlNowMap.get(coin);
    return merge(pub, live, now ? [[Date.now(), now.funding]] : []);
}

async function lsr(coin: string, grid: Grid): Promise<Point[]> {
    const [pub, live] = await Promise.all([published(coin, 'LSR'), soft(t('Binance (largos/cortos)', 'Binance (longs/shorts)'), () => binanceStats('globalLongShortAccountRatio', 'longShortRatio', coin, grid))]);
    return merge(pub, live);
}

/** Bars on the grid from point series combined by `f` (NaN where it gives NaN). */
function onGrid(grid: Grid, range: BarRange, series: Point[][], f: (v: number[]) => number): OHLCV[] {
    const readers = series.map((s) => sampler(s));
    const out: OHLCV[] = [];
    for (const slot of slots(grid, range)) {
        const end = grid.next(slot);
        const v = f(readers.map((r) => r(end)));
        if (Number.isFinite(v)) out.push({ time: slot, open: v, high: v, low: v, close: v });
    }
    return out;
}

// ── Taker volume delta from klines ──────────────────────────────────────────────────────

const KLINE: Record<string, string> = {
    '1': '1m', '3': '3m', '5': '5m', '15': '15m', '30': '30m', '60': '1h', '120': '2h', '240': '4h',
    '360': '6h', '480': '8h', '720': '12h', D: '1d', '1D': '1d', '3D': '3d', W: '1w', '1W': '1w', M: '1M', '1M': '1M',
};

async function takerDelta(coin: string, perp: boolean, timeframe: string, range: BarRange): Promise<OHLCV[]> {
    const interval = KLINE[timeframe.trim()];
    if (!interval) throw new Error(`temporalidad sin velas de Binance: ${timeframe}`);
    const base = perp ? `${FAPI}/fapi/v1/klines` : `${SPOT}/api/v3/klines`;
    const page = perp ? 1500 : 1000;
    const want = Math.min(range.limit ?? 1000, 5000);
    const rows: unknown[][] = [];
    let end = range.to ?? Date.now();
    while (rows.length < want) {
        const batch = await json<unknown[][]>(`${base}?symbol=${coin}USDT&interval=${interval}&limit=${Math.min(page, want - rows.length)}&endTime=${Math.floor(end)}`);
        if (!batch.length) break;
        rows.unshift(...batch);
        const first = Number(batch[0]![0]);
        if (range.from !== undefined && first <= range.from) break;
        if (batch.length < 2) break;
        end = first - 1;
    }
    return rows
        .filter((r) => range.from === undefined || Number(r[0]) >= range.from - 1)
        .map((r) => {
            const quote = Number(r[7]);
            const buyQuote = Number(r[10]);
            const v = 2 * buyQuote - quote; // aggressive buys minus aggressive sells
            return { time: Number(r[0]), open: v, high: v, low: v, close: v };
        });
}

// ── Liquidations (Binance forceOrder stream, from the moment the chart opens) ──────────────

const liq = new Map<string, Array<{ t: number; usd: number; long: boolean }>>();
const liqSockets = new Map<string, WebSocket>();

function watchLiquidations(coin: string): void {
    if (liqSockets.has(coin) || typeof WebSocket === 'undefined') return;
    const ws = new WebSocket(`${FORCE_WS}/${coin.toLowerCase()}usdt@forceOrder`);
    liqSockets.set(coin, ws);
    if (!liq.has(coin)) liq.set(coin, []);
    ws.onmessage = (ev) => {
        try {
            const o = (JSON.parse(String(ev.data)) as { o?: { S: string; q: string; ap: string; T: number } }).o;
            if (!o) return;
            // A SELL order closes a long position: a long was liquidated.
            liq.get(coin)!.push({ t: o.T, usd: Number(o.q) * Number(o.ap), long: o.S === 'SELL' });
        } catch {
            /* malformed frame */
        }
    };
    ws.onclose = () => {
        liqSockets.delete(coin);
        setTimeout(() => watchLiquidations(coin), 5000);
    };
}

function liquidationBars(coin: string, long: boolean, grid: Grid, range: BarRange): OHLCV[] {
    watchLiquidations(coin);
    const events = liq.get(coin) ?? [];
    const opened = events[0]?.t ?? Date.now();
    const sums = new Map<number, number>();
    for (const e of events) if (e.long === long) sums.set(grid.start(e.t), (sums.get(grid.start(e.t)) ?? 0) + e.usd);
    return slots(grid, range)
        .filter((s) => grid.next(s) > opened - grid.approx) // only bars since the stream opened
        .map((s) => {
            const v = sums.get(s) ?? 0;
            return { time: s, open: v, high: v, low: v, close: v };
        });
}

// ── Provider ────────────────────────────────────────────────────────────────────────────

/** Starts loading a DERIV: series' sources at once (see preloadMacro). */
export function preloadDeriv(symbol: string, timeframe: string): void {
    const m = /^DERIV:([A-Z]+)_([A-Z_]+)$/i.exec(symbol.trim());
    if (!m) return;
    const coin = m[1]!.toUpperCase();
    const field = m[2]!.toUpperCase();
    const grid = gridOf(timeframe);
    const quiet = (p: Promise<unknown>): void => void p.catch(() => {});
    if (field.startsWith('OI') || field === 'FUNDING') {
        quiet(oiBinance(coin, grid));
        quiet(oiHl(coin));
    }
    if (field.startsWith('FUNDING')) {
        quiet(fundingBinance(coin));
        quiet(fundingHl(coin));
    }
    if (field === 'LSR') quiet(lsr(coin, grid));
}

export class DerivProvider implements DataProvider {
    info(): ProviderInfo {
        return { name: 'deriv', displayName: t('Derivados', 'Derivatives'), capabilities: { enumerate: true, stream: true, symbolInfo: true } };
    }

    async listSymbols(): Promise<SymbolDescriptor[]> {
        return LISTED_COINS.flatMap((coin) =>
            Object.entries(DERIV_FIELDS).map(([field, f]) => ({ ticker: `${coin}_${field}`, description: `${coin} · ${f.name} (${f.unit})`, type: 'economic' })),
        );
    }

    async getSymbolInfo(ticker: string): Promise<SymbolInfo | undefined> {
        const { coin, field } = parseTicker(ticker);
        const f = DERIV_FIELDS[field]!;
        return {
            ticker,
            description: `${coin} · ${f.name} (${f.unit})`,
            type: 'economic',
            timezone: 'Etc/UTC',
            session: '24x7',
            ohlc: false,
            volume: false,
            mintick: field.startsWith('FUNDING') ? 0.0001 : field === 'LSR' ? 0.001 : 1,
            timeframes: { finest: '5', default: '240' },
        };
    }

    async getBars(ticker: string, timeframe: string, range: BarRange): Promise<OHLCV[]> {
        const { coin, field } = parseTicker(ticker);
        const grid = gridOf(timeframe);
        switch (field) {
            case 'OI_BINANCE':
                return onGrid(grid, range, [await oiBinance(coin, grid)], ([v]) => v!);
            case 'OI_HL':
                return onGrid(grid, range, [await oiHl(coin)], ([v]) => v!);
            case 'OI': {
                const [b, h] = await Promise.all([oiBinance(coin, grid), oiHl(coin)]);
                // Hyperliquid publishes no open interest history: before its first snapshot its
                // share is estimated with the Hyperliquid/Binance ratio of that first snapshot,
                // so the sum does not jump on the day the snapshots start.
                const first = h[0];
                const atFirst = first ? sampler(b)(first[0] + 1) : NaN;
                const ratio = first && atFirst > 0 ? first[1] / atFirst : 0;
                return onGrid(grid, range, [b, h], ([vb, vh]) => (Number.isFinite(vh) ? vb! + vh! : vb! * (1 + ratio)));
            }
            case 'FUNDING_BINANCE':
                return onGrid(grid, range, [await fundingBinance(coin)], ([v]) => v!);
            case 'FUNDING_HL':
                return onGrid(grid, range, [await fundingHl(coin)], ([v]) => v!);
            case 'FUNDING': {
                const [fb, fh, ob, oh] = await Promise.all([fundingBinance(coin), fundingHl(coin), oiBinance(coin, grid), oiHl(coin)]);
                return onGrid(grid, range, [fb, fh, ob, oh], ([b, h, wb, wh]) => {
                    const okB = Number.isFinite(b) && Number.isFinite(wb);
                    const okH = Number.isFinite(h) && Number.isFinite(wh);
                    if (okB && okH) return (b! * wb! + h! * wh!) / (wb! + wh!);
                    return okB ? b! : okH ? h! : NaN;
                });
            }
            case 'LSR':
                return onGrid(grid, range, [await lsr(coin, grid)], ([v]) => v!);
            case 'CVD_SPOT':
            case 'CVD_PERP':
                return takerDelta(coin, field === 'CVD_PERP', timeframe, range).catch((err: unknown) => {
                    void soft(t('Binance (velas)', 'Binance (candles)'), () => Promise.reject(err));
                    return [];
                });
            case 'LIQ_LONG':
            case 'LIQ_SHORT':
                return liquidationBars(coin, field === 'LIQ_LONG', grid, range);
        }
        return [];
    }

    subscribe(ticker: string, timeframe: string, onBar: (bar: OHLCV) => void): () => void {
        let last: OHLCV | undefined;
        const timer = window.setInterval(() => {
            this.getBars(ticker, timeframe, { limit: 2 })
                .then((bars) => {
                    const bar = bars.at(-1);
                    if (bar && (bar.time !== last?.time || bar.close !== last.close)) {
                        last = bar;
                        onBar(bar);
                    }
                })
                .catch(() => undefined);
        }, POLL);
        return () => window.clearInterval(timer);
    }
}
