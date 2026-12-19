// Screenshots of the tutorial (public/guia/ and docs/img/), with real data, taken by the
// «Capturas del tutorial» task (.github/workflows/capturas.yml):
//   node --experimental-strip-types scripts/capturas.ts <carpeta de salida>
// It needs the web build in dist/ with its data/ (as published). GitHub's machines are in the
// United States, where Binance's live API answers 451, so the Binance candles, open interest and
// long/short ratio come from Binance's public archive (data.binance.vision) and are served to
// the app as if they came from the API. Hyperliquid and the published series are the real
// ones. The newest candle is yesterday's: the archive publishes each day on the next one.
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium, devices, type BrowserContext, type Page } from '@playwright/test';
import { get, unzipFirst } from '../server/derivatives.ts';

const OUT = process.argv[2] ?? 'capturas';
/** CAPTURE_LANG=en: the app in English (for the English guide). */
const EN = process.env.CAPTURE_LANG === 'en';
const PORT = 4173;
export const APP = `http://127.0.0.1:${PORT}/trading-graph/`;
export const SPOT = 'https://data.binance.vision/data/spot';
const UM = 'https://data.binance.vision/data/futures/um';
export const DAY = 86_400_000;
const MS: Record<string, number> = { '1m': 6e4, '5m': 3e5, '15m': 9e5, '30m': 18e5, '1h': 36e5, '2h': 72e5, '4h': 144e5, '6h': 216e5, '12h': 432e5, '1d': DAY };

type Row = [number, string, string, string, string, string, number, string, number, string, string, string];

const ymd = (t: number): string => new Date(t).toISOString().slice(0, 10);
const ym = (t: number): string => new Date(t).toISOString().slice(0, 7);

async function pool<T>(items: T[], n: number, work: (item: T) => Promise<void>): Promise<void> {
    const queue = [...items];
    await Promise.all(Array.from({ length: n }, async () => {
        for (let x = queue.shift(); x !== undefined; x = queue.shift()) await work(x);
    }));
}

/** A time in milliseconds (the spot archive moved to microseconds in 2025). */
const ms = (v: string): number => {
    const n = Number(v);
    return n > 1e14 ? Math.round(n / 1000) : n;
};

/** Candles from the archive: whole months up to the last one, then the days of this month. */
export async function candles(base: string, symbol: string, interval: string, from: string): Promise<Row[]> {
    const files: string[] = [];
    const now = Date.now();
    const thisMonth = ym(now);
    for (let d = new Date(`${from}-01T00:00:00Z`); ym(d.getTime()) < thisMonth; d.setUTCMonth(d.getUTCMonth() + 1)) {
        files.push(`${base}/monthly/klines/${symbol}/${interval}/${symbol}-${interval}-${ym(d.getTime())}.zip`);
    }
    for (let t = Date.parse(`${thisMonth}-01T00:00:00Z`); t < Math.floor(now / DAY) * DAY; t += DAY) {
        files.push(`${base}/daily/klines/${symbol}/${interval}/${symbol}-${interval}-${ymd(t)}.zip`);
    }
    const rows = new Map<number, Row>();
    await pool(files, 8, async (url) => {
        const res = await get(url);
        if (!res) return;
        for (const line of unzipFirst(Buffer.from(await res.arrayBuffer())).split(/\r?\n/)) {
            const c = line.split(',');
            if (!/^\d/.test(c[0] ?? '')) continue; // header
            const t = ms(c[0]!);
            rows.set(t, [t, c[1]!, c[2]!, c[3]!, c[4]!, c[5]!, ms(c[6]!), c[7]!, Number(c[8]), c[9]!, c[10]!, '0']);
        }
    });
    const out = [...rows.values()].sort((a, b) => a[0] - b[0]);
    console.log(`${symbol} ${interval} (${base.includes('futures') ? 'perpetuo' : 'spot'}): ${out.length} velas, hasta ${out.length ? ymd(out.at(-1)![0]) : '—'}`);
    return out;
}

/** Open interest (USD) and long/short ratio every 5 minutes, from the daily metrics files. */
async function metrics(days: number): Promise<Array<{ t: number; oi: number; lsr: number }>> {
    const out: Array<{ t: number; oi: number; lsr: number }> = [];
    const list: number[] = [];
    for (let i = days; i >= 1; i--) list.push(Math.floor(Date.now() / DAY) * DAY - i * DAY);
    await pool(list, 8, async (d) => {
        const res = await get(`${UM}/daily/metrics/BTCUSDT/BTCUSDT-metrics-${ymd(d)}.zip`);
        if (!res) return;
        const lines = unzipFirst(Buffer.from(await res.arrayBuffer())).split(/\r?\n/);
        const head = lines[0]!.split(',');
        const iOi = head.indexOf('sum_open_interest_value');
        const iLs = head.indexOf('count_long_short_ratio');
        for (const line of lines.slice(1)) {
            const c = line.split(',');
            const t = Date.parse(`${(c[0] ?? '').replace(' ', 'T')}Z`);
            if (Number.isFinite(t)) out.push({ t, oi: Number(c[iOi]), lsr: Number(c[iLs]) });
        }
    });
    out.sort((a, b) => a.t - b.t);
    console.log(`métricas de BTCUSDT: ${out.length} filas`);
    return out;
}

/**
 * Binance's funding for this month, rebuilt from the premium index (the archive publishes the
 * funding itself only by whole months, and GitHub can't reach Binance's API). Binance's rule:
 * each 8-hour funding is the time-weighted average premium P of the interval plus
 * clamp(0.01 % − P, −0.05 %, 0.05 %). The premium is taken every minute here (Binance takes it
 * every 5 seconds), so a value can differ in the last digits; the check against last month's
 * real file is printed to the log.
 */
async function premium(days: number[]): Promise<Map<number, number>> {
    const out = new Map<number, number>();
    await pool(days, 8, async (d) => {
        const res = await get(`${UM}/daily/premiumIndexKlines/BTCUSDT/1m/BTCUSDT-1m-${ymd(d)}.zip`);
        if (!res) return;
        for (const line of unzipFirst(Buffer.from(await res.arrayBuffer())).split(/\r?\n/)) {
            const c = line.split(',');
            if (/^\d/.test(c[0] ?? '')) out.set(ms(c[0]!), Number(c[4]));
        }
    });
    return out;
}

function fundingOf(prem: Map<number, number>, from: number, to: number): Array<[number, number]> {
    const out: Array<[number, number]> = [];
    for (let end = from + 8 * 3_600_000; end <= to; end += 8 * 3_600_000) {
        let sum = 0;
        let weights = 0;
        for (let i = 0; i < 480; i++) {
            const v = prem.get(end - 8 * 3_600_000 + i * 60_000);
            if (v === undefined) continue;
            sum += v * (i + 1);
            weights += i + 1;
        }
        if (weights < 0.95 * (480 * 481) / 2) continue; // more than a few minutes missing
        const p = sum / weights;
        out.push([end, p + Math.max(-0.0005, Math.min(0.0005, 0.0001 - p))]);
    }
    return out;
}

export async function fundingFromPremium(): Promise<Array<[number, number]>> {
    const today = Math.floor(Date.now() / DAY) * DAY;
    const month = Date.parse(`${ym(today)}-01T00:00:00Z`);
    const days: number[] = [];
    for (let t = month; t < today; t += DAY) days.push(t);
    const rows = fundingOf(await premium(days), month, today);
    // Check the method on the last 7 days of last month, against the real file.
    try {
        const prevDays = [7, 6, 5, 4, 3, 2, 1].map((k) => month - k * DAY);
        const rebuilt = fundingOf(await premium(prevDays), prevDays[0]!, month);
        const res = await get(`${UM}/monthly/fundingRate/BTCUSDT/BTCUSDT-fundingRate-${ym(month - DAY)}.zip`);
        if (res) {
            const real = new Map<number, number>();
            for (const line of unzipFirst(Buffer.from(await res.arrayBuffer())).split(/\r?\n/)) {
                const c = line.split(',');
                if (/^\d/.test(c[0] ?? '')) real.set(Math.round(ms(c[0]!) / 60_000) * 60_000, Number(c[2]));
            }
            const diffs = rebuilt.filter(([t]) => real.has(t)).map(([t, v]) => Math.abs(v - real.get(t)!) * 100);
            if (diffs.length) console.log(`funding reconstruido vs. real (${diffs.length} valores): error medio ${(diffs.reduce((a, b) => a + b, 0) / diffs.length).toFixed(5)} %, máximo ${Math.max(...diffs).toFixed(5)} %`);
        }
    } catch (e) {
        console.log(`no se pudo comparar el funding reconstruido: ${(e as Error).message}`);
    }
    return rows;
}

// ── The app, served locally, with Binance answered from the archive ─────────────────────────

const H = { 'access-control-allow-origin': '*' };
const filters = [
    { filterType: 'PRICE_FILTER', minPrice: '0.01', maxPrice: '1000000', tickSize: '0.01' },
    { filterType: 'LOT_SIZE', minQty: '0.00001', maxQty: '9000', stepSize: '0.00001' },
];
const symbolInfo = (perp: boolean) => ({
    symbol: 'BTCUSDT', status: 'TRADING', baseAsset: 'BTC', quoteAsset: 'USDT', baseAssetPrecision: 8, quotePrecision: 8, quoteAssetPrecision: 8,
    orderTypes: ['LIMIT', 'MARKET'], isSpotTradingAllowed: !perp, permissions: ['SPOT'], permissionSets: [['SPOT']], filters,
    ...(perp ? { contractType: 'PERPETUAL', pricePrecision: 2, quantityPrecision: 3 } : {}),
});

function slice(rows: Row[], q: URLSearchParams): Row[] {
    const limit = Number(q.get('limit') ?? 500);
    const start = q.get('startTime') ? Number(q.get('startTime')) : null;
    const end = q.get('endTime') ? Number(q.get('endTime')) : Infinity;
    if (start !== null) return rows.filter((r) => r[0] >= start && r[0] <= end).slice(0, limit);
    const upto = rows.filter((r) => r[0] <= end);
    return upto.slice(Math.max(0, upto.length - limit));
}

export async function routes(ctx: BrowserContext, data: Awaited<ReturnType<typeof loadData>>): Promise<void> {
    await ctx.route(/^https:\/\/(?!127)/, async (route) => {
        const u = new URL(route.request().url());
        const q = u.searchParams;
        const perp = u.host === 'fapi.binance.com';
        if (u.host === 'api.binance.com' || perp) {
            if (u.pathname.endsWith('/ping')) return route.fulfill({ json: {}, headers: H });
            if (u.pathname.endsWith('/exchangeInfo')) return route.fulfill({ json: { timezone: 'UTC', serverTime: Date.now(), symbols: [symbolInfo(perp)] }, headers: H });
            if (u.pathname.endsWith('/klines')) {
                const rows = data.candles[`${perp ? 'perp' : 'spot'}:${q.get('interval')}`] ?? [];
                return route.fulfill({ json: slice(rows, q), headers: H });
            }
            const period = MS[q.get('period') ?? ''] ?? 0;
            if (u.pathname.includes('openInterestHist') || u.pathname.includes('globalLongShortAccountRatio')) {
                const oi = u.pathname.includes('openInterestHist');
                const rows = data.metrics.filter((m) => period && m.t % period === 0).slice(-Number(q.get('limit') ?? 500));
                return route.fulfill({
                    json: rows.map((m) => (oi ? { symbol: 'BTCUSDT', sumOpenInterest: '0', sumOpenInterestValue: String(m.oi), timestamp: m.t } : { symbol: 'BTCUSDT', longShortRatio: String(m.lsr), timestamp: m.t })),
                    headers: H,
                });
            }
            // Funding: the archive only has whole months, so this month's comes from the run's
            // «funding» input when given (Binance's own answer, taken where its API works);
            // without it the app shows the published history.
            if (u.pathname.endsWith('/fundingRate')) {
                const start = Number(q.get('startTime') ?? 0);
                const rows = data.funding.filter(([t]) => t >= start).slice(-Number(q.get('limit') ?? 100));
                return route.fulfill({ json: rows.map(([t, r]) => ({ symbol: 'BTCUSDT', fundingTime: t, fundingRate: String(r) })), headers: H });
            }
            if (u.pathname.endsWith('/fundingInfo')) return route.fulfill({ json: [], headers: H });
            return route.abort();
        }
        if (u.host === 'api.hyperliquid.xyz') return route.continue();
        return route.abort();
    });
    await ctx.routeWebSocket(/^wss:/, () => {
        /* no live stream: the newest candle is the archive's */
    });
}

export async function loadData() {
    const monthsAgo = (n: number): string => {
        const d = new Date();
        d.setUTCDate(1);
        d.setUTCMonth(d.getUTCMonth() - n);
        return ym(d.getTime());
    };
    const [spot1d, spot4h, perp4h, perp1h, m] = await Promise.all([
        candles(SPOT, 'BTCUSDT', '1d', '2017-08'),
        candles(SPOT, 'BTCUSDT', '4h', monthsAgo(9)),
        candles(UM, 'BTCUSDT', '4h', monthsAgo(9)),
        candles(UM, 'BTCUSDT', '1h', monthsAgo(3)),
        metrics(25),
    ]);
    let funding: Array<[number, number]> = [];
    try {
        funding = JSON.parse(process.env.FUNDING || '[]') as Array<[number, number]>;
    } catch {
        console.log('el valor «funding» no es JSON: se reconstruye');
    }
    if (!funding.length) funding = await fundingFromPremium();
    console.log(`funding de Binance de este mes: ${funding.length} valores`);
    return { candles: { 'spot:1d': spot1d, 'spot:4h': spot4h, 'perp:4h': perp4h, 'perp:1h': perp1h } as Record<string, Row[]>, metrics: m, funding };
}

export function serve(): Promise<ChildProcess> {
    const child = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], {
        env: { ...process.env, TG_BASE: '/trading-graph/', TG_STATIC: '1' },
        stdio: 'ignore',
    });
    return new Promise((resolve, reject) => {
        const started = Date.now();
        const check = async (): Promise<void> => {
            try {
                if ((await fetch(APP)).ok) return resolve(child);
            } catch {
                /* not yet */
            }
            if (Date.now() - started > 60_000) return reject(new Error('vite preview no arrancó'));
            setTimeout(() => void check(), 500);
        };
        void check();
    });
}

interface Shot {
    name: string;
    page: string;
    /** Extra steps once the page is drawn. */
    then?: (p: Page) => Promise<void>;
}

const SHOTS: Shot[] = [
    { name: 'ciclo-minero', page: 'ciclo-minero' },
    { name: 'derivados', page: 'derivados' },
    { name: 'liquidez', page: 'liquidez' },
    {
        name: 'liquidez-hyperliquid',
        page: 'liquidez',
        then: async (p) => {
            await p.evaluate(async () => {
                const ws = (window as unknown as { __ws: { chart: { indicators(): Array<{ nativeType?: string; remove(): void }> }; context(): { addNativeIndicator(t: string): unknown } } }).__ws;
                for (const h of ws.chart.indicators()) if (h.nativeType === 'tg.liq-estimado') h.remove();
                await ws.context().addNativeIndicator('tg.liq-hyperliquid');
            });
            await p.waitForTimeout(8000);
        },
    },
    { name: 'tablero', page: 'tablero' },
];

const VIEWS = [
    { tag: 'escritorio', options: { viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1 } },
    { tag: 'celular', options: { ...devices['Pixel 7'] } },
];

/** CAPTURE_LANG=cambio: opens each page in Spanish, then the same browser in English, and
 *  reports the indicators before and after (each page script must move to English in place,
 *  without duplicates), and the library examples' names. Takes a screenshot after the switch. */
async function switchTest(data: Awaited<ReturnType<typeof loadData>>): Promise<void> {
    const server = await serve();
    const browser = await chromium.launch();
    const titles = (p: Page) =>
        p.evaluate(() => {
            const ws = (window as unknown as { __ws: { chart: { indicators(): Array<{ title: string; source?: string; nativeType?: string }> } } }).__ws;
            return ws.chart.indicators().map((h) => (h.source ? (/^(?:indicator|strategy)\("([^"]+)"/m.exec(h.source)?.[1] ?? h.title) : h.nativeType ?? h.title));
        });
    try {
        const ctx = await browser.newContext({ viewport: { width: 1440, height: 860 }, locale: 'es-AR', timezoneId: 'America/Argentina/Buenos_Aires' });
        await routes(ctx, data);
        const p = await ctx.newPage();
        p.on('pageerror', (e) => console.log(`  error en la página: ${e.message}`));
        for (const page of ['ciclo-minero', 'derivados', 'tablero']) {
            await p.goto(`${APP}?lang=es&pagina=${page}`);
            await p.waitForTimeout(30_000);
            const before = await titles(p);
            await p.goto(`${APP}?lang=en&pagina=${page}`);
            await p.waitForTimeout(35_000); // the upgrade waits for the restore (4 s) and reruns each script
            const after = await titles(p);
            const dup = after.length !== new Set(after).size;
            console.log(`cambio ${page}:\n  antes:   ${before.join(' | ')}\n  después: ${after.join(' | ')}${dup ? '\n  ¡DUPLICADOS!' : ''}`);
            await p.screenshot({ path: join(OUT, `cambio-${page}.jpg`), type: 'jpeg', quality: 80 });
        }
        const lib = await p.evaluate(() => JSON.parse(localStorage.getItem('oc.library') ?? '[]').map((s: { name: string }) => s.name));
        console.log(`biblioteca: ${lib.join(' | ')}`);
        await ctx.close();
    } finally {
        await browser.close();
        server.kill();
    }
}

async function main(): Promise<void> {
    await mkdir(OUT, { recursive: true });
    const data = await loadData();
    if (process.env.CAPTURE_LANG === 'cambio') return switchTest(data);
    const server = await serve();
    const browser = await chromium.launch();
    try {
        for (const view of VIEWS) {
            for (const shot of SHOTS) {
                // A new context per screenshot: the page opens for the first time, as set up.
                const ctx = await browser.newContext({ ...view.options, locale: EN ? 'en-US' : 'es-AR', timezoneId: 'America/Argentina/Buenos_Aires' });
                await routes(ctx, data);
                const p = await ctx.newPage();
                p.on('pageerror', (e) => console.log(`  error en la página (${shot.name}): ${e.message}`));
                await p.goto(`${APP}?lang=${EN ? 'en' : 'es'}&pagina=${shot.page}`);
                await p.waitForTimeout(30_000);
                await shot.then?.(p);
                // What ended up on the chart, and any script that failed: the log shows it.
                const report = await p.evaluate(() => {
                    const ws = (window as unknown as { __ws: { chart: { indicators(): Array<{ title: string; source?: string; nativeType?: string; inputs: readonly unknown[] }> } } }).__ws;
                    return ws.chart.indicators().map((h) => `${h.source ? (/^(?:indicator|strategy)\("([^"]+)"/m.exec(h.source)?.[1] ?? h.title) : h.nativeType} (${h.inputs.length})`);
                });
                console.log(`  en el gráfico: ${report.join(' | ')}`);
                await p.mouse.move(view.tag === 'celular' ? 5 : 700, 10); // no hover lens on the map
                await p.waitForTimeout(1500);
                const file = join(OUT, `${shot.name}-${view.tag}.jpg`);
                await p.screenshot({ path: file, type: 'jpeg', quality: 84 });
                console.log(`captura: ${file}`);
                await ctx.close();
            }
        }
    } finally {
        await browser.close();
        server.kill();
    }
}

// Run only when called directly (scripts/semanal.ts imports the pieces).
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
