// Derivatives history for the daily data job (scripts/build-data.ts), published as
// data/deriv-<COIN>_<FIELD>.json with the same payload as the macro series. The app joins it
// with the live figures it reads from Binance and Hyperliquid in the browser
// (src/market/derivatives.ts), so long history and the latest minutes come together.
//
// - Binance (data.binance.vision, public files): open interest in USD and the long/short ratio
//   of accounts every 4 hours (daily «metrics» files, 5-minute rows, since December 2021), and
//   every funding rate (monthly files). Binance's live API refuses the US servers where the job
//   runs, so the job only uses these files.
// - Hyperliquid (public API): funding every hour since 2023, kept as 4-hour averages, and a
//   snapshot of open interest per run: Hyperliquid publishes no open interest history, so it
//   builds up from the first run on.
// Every series is updated incrementally from the copy published the day before.
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';

type Point = [number, number];
interface Payload {
    id: string;
    source: string;
    url: string;
    updatedAt: string;
    points: Point[];
}

export const DERIV_COINS = ['BTC', 'ETH', 'SOL'] as const;
const H4 = 4 * 3_600_000;
const DAY = 24 * 3_600_000;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) TradingGraph/1.0 (uso personal)';
const VISION = 'https://data.binance.vision/data/futures/um';
const HL = 'https://api.hyperliquid.xyz/info';
const METRICS_START = Date.UTC(2021, 11, 1);
const FUNDING_START = Date.UTC(2019, 8, 1);
const HL_START = Date.UTC(2023, 4, 1);

// ── Helpers ─────────────────────────────────────────────────────────────────────────────

export async function get(url: string, init?: RequestInit): Promise<Response | null> {
    for (let attempt = 0; attempt < 3; attempt++) {
        if (attempt) await new Promise((r) => setTimeout(r, attempt * 3000));
        try {
            const res = await fetch(url, { ...init, headers: { 'User-Agent': UA, ...(init?.headers ?? {}) }, signal: AbortSignal.timeout(45_000) });
            if (res.status === 404) return null; // a day or month that was never published
            if (res.ok) return res;
            if (res.status < 500 && res.status !== 429 && res.status !== 403) throw new Error(`HTTP ${res.status} de ${new URL(url).host}`);
        } catch (err) {
            if (attempt === 2) throw err;
        }
    }
    throw new Error(`sin respuesta de ${new URL(url).host}`);
}

/** The first file of a zip archive, as text (central directory, deflate or stored). */
export function unzipFirst(buf: Buffer): string {
    let eocd = -1;
    for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) {
        if (buf.readUInt32LE(i) === 0x06054b50) {
            eocd = i;
            break;
        }
    }
    if (eocd < 0) throw new Error('zip sin directorio');
    const cd = buf.readUInt32LE(eocd + 16);
    if (buf.readUInt32LE(cd) !== 0x02014b50) throw new Error('zip con directorio inválido');
    const method = buf.readUInt16LE(cd + 10);
    const size = buf.readUInt32LE(cd + 20);
    const local = buf.readUInt32LE(cd + 42);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + size);
    return (method === 0 ? data : inflateRawSync(data)).toString('utf8');
}

/** Runs `jobs` with at most `n` at a time. */
async function pool<T>(items: T[], n: number, run: (item: T) => Promise<void>): Promise<void> {
    const queue = [...items];
    await Promise.all(Array.from({ length: n }, async () => {
        for (let item = queue.shift(); item !== undefined; item = queue.shift()) await run(item);
    }));
}

async function readPayload(dir: string, id: string): Promise<Payload | null> {
    try {
        const p = JSON.parse(await readFile(join(dir, `${id}.json`), 'utf8')) as Payload;
        return Array.isArray(p.points) ? p : null;
    } catch {
        return null;
    }
}

function merge(old: Point[], fresh: Point[]): Point[] {
    const map = new Map<number, number>(old);
    for (const [t, v] of fresh) if (Number.isFinite(t) && Number.isFinite(v)) map.set(t, v);
    return [...map.entries()].sort((a, b) => a[0] - b[0]);
}

async function writePayload(dir: string, id: string, source: string, url: string, points: Point[]): Promise<void> {
    const payload: Payload = { id, source, url, updatedAt: new Date().toISOString(), points };
    await writeFile(join(dir, `${id}.json`), JSON.stringify(payload));
}

const ymd = (t: number): string => new Date(t).toISOString().slice(0, 10);
/** "2026-12-17 04:00:00" (UTC) → epoch ms. */
const csvTime = (s: string): number => Date.parse(`${s.trim().replace(' ', 'T')}Z`);

// ── Binance: open interest and long/short ratio (daily metrics files) ─────────────────────

async function binanceMetrics(dir: string, coin: string, log: (s: string) => void): Promise<void> {
    const oiId = `deriv-${coin}_OI_BINANCE`;
    const lsId = `deriv-${coin}_LSR`;
    const oiOld = (await readPayload(dir, oiId))?.points ?? [];
    const lsOld = (await readPayload(dir, lsId))?.points ?? [];
    const last = Math.min(oiOld.at(-1)?.[0] ?? 0, lsOld.at(-1)?.[0] ?? 0);
    const from = last ? Math.floor(last / DAY) * DAY : METRICS_START;
    const days: number[] = [];
    for (let d = from; d < Math.floor(Date.now() / DAY) * DAY; d += DAY) days.push(d);
    const oi: Point[] = [];
    const ls: Point[] = [];
    let missing = 0;
    await pool(days, 12, async (d) => {
        const url = `${VISION}/daily/metrics/${coin}USDT/${coin}USDT-metrics-${ymd(d)}.zip`;
        const res = await get(url);
        if (!res) {
            missing++;
            return;
        }
        const lines = unzipFirst(Buffer.from(await res.arrayBuffer())).split(/\r?\n/);
        const head = lines[0]!.split(',');
        const iOi = head.indexOf('sum_open_interest_value');
        const iLs = head.indexOf('count_long_short_ratio');
        for (const line of lines.slice(1)) {
            const c = line.split(',');
            const t = csvTime(c[0] ?? '');
            if (!Number.isFinite(t) || t % H4 !== 0) continue; // one row every 4 hours
            if (iOi >= 0) oi.push([t, Number(c[iOi])]);
            if (iLs >= 0) ls.push([t, Number(c[iLs])]);
        }
    });
    const src = 'Binance, archivos públicos diarios de métricas de futuros (data.binance.vision)';
    const url = `${VISION}/daily/metrics/${coin}USDT/`;
    await writePayload(dir, oiId, src, url, merge(oiOld, oi));
    await writePayload(dir, lsId, src, url, merge(lsOld, ls));
    log(`${coin}: métricas de Binance, ${days.length - missing} días nuevos${missing ? ` (${missing} sin archivo)` : ''}`);
}

// ── Binance: funding (monthly files) ───────────────────────────────────────────────────────

async function binanceFunding(dir: string, coin: string, log: (s: string) => void): Promise<void> {
    const id = `deriv-${coin}_FUND_BINANCE`;
    const old = (await readPayload(dir, id))?.points ?? [];
    const now = new Date();
    const lastMonth = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1);
    const lastT = old.at(-1)?.[0] ?? 0;
    // From the month of the last point (it may have been incomplete), or from the start.
    const first = lastT ? Date.UTC(new Date(lastT).getUTCFullYear(), new Date(lastT).getUTCMonth(), 1) : FUNDING_START;
    const months: number[] = [];
    for (let m = first; m <= lastMonth; m = Date.UTC(new Date(m).getUTCFullYear(), new Date(m).getUTCMonth() + 1, 1)) months.push(m);
    const pts: Point[] = [];
    await pool(months, 6, async (m) => {
        const url = `${VISION}/monthly/fundingRate/${coin}USDT/${coin}USDT-fundingRate-${ymd(m).slice(0, 7)}.zip`;
        const res = await get(url);
        if (!res) return;
        const lines = unzipFirst(Buffer.from(await res.arrayBuffer())).split(/\r?\n/);
        const head = lines[0]!.split(',');
        const iT = head.indexOf('calc_time');
        const iR = head.indexOf('last_funding_rate');
        const iH = head.indexOf('funding_interval_hours');
        for (const line of lines.slice(1)) {
            const c = line.split(',');
            const t = Number(c[iT]);
            const hours = iH >= 0 ? Number(c[iH]) || 8 : 8;
            // Percent per 8 hours, so every exchange and interval reads the same way.
            if (Number.isFinite(t) && c[iR] !== undefined) pts.push([Math.round(t / 1000) * 1000, (Number(c[iR]) * 100 * 8) / hours]);
        }
    });
    await writePayload(dir, id, 'Binance, archivos públicos mensuales de funding (data.binance.vision)', `${VISION}/monthly/fundingRate/${coin}USDT/`, merge(old, pts));
    log(`${coin}: funding de Binance, ${months.length} meses revisados`);
}

// ── Hyperliquid: funding history and open interest snapshot ────────────────────────────────

async function hlPost<T>(body: unknown): Promise<T> {
    const res = await get(HL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!res) throw new Error('Hyperliquid respondió 404');
    return (await res.json()) as T;
}

async function hyperliquidFunding(dir: string, coin: string, log: (s: string) => void): Promise<void> {
    const id = `deriv-${coin}_FUND_HL`;
    const old = (await readPayload(dir, id))?.points ?? [];
    // Re-read the last 4-hour block, which may have been incomplete.
    let start = old.length ? old.at(-1)![0] : HL_START;
    const hourly: Array<[number, number]> = [];
    for (let guard = 0; guard < 400 && start < Date.now(); guard++) {
        const rows = await hlPost<Array<{ time: number; fundingRate: string }>>({ type: 'fundingHistory', coin, startTime: start });
        if (!rows.length) break;
        for (const r of rows) hourly.push([r.time, Number(r.fundingRate)]);
        const next = rows.at(-1)!.time + 1;
        if (next <= start || rows.length < 2) break;
        start = next;
    }
    // 4-hour averages of the hourly rate, as percent per 8 hours.
    const sums = new Map<number, [number, number]>();
    for (const [t, r] of hourly) {
        const b = Math.floor(t / H4) * H4;
        const s = sums.get(b) ?? [0, 0];
        s[0] += r;
        s[1]++;
        sums.set(b, s);
    }
    const pts: Point[] = [...sums.entries()].map(([b, [sum, n]]) => [b, (sum / n) * 100 * 8]);
    await writePayload(dir, id, 'Hyperliquid, API pública (fundingHistory)', HL, merge(old, pts));
    log(`${coin}: funding de Hyperliquid, ${hourly.length} horas nuevas`);
}

async function hyperliquidOpenInterest(dir: string, log: (s: string) => void): Promise<void> {
    const [meta, ctxs] = await hlPost<[{ universe: Array<{ name: string }> }, Array<{ openInterest: string; markPx: string }>]>({ type: 'metaAndAssetCtxs' });
    const t = Math.floor(Date.now() / H4) * H4;
    for (const coin of DERIV_COINS) {
        const i = meta.universe.findIndex((u) => u.name === coin);
        const ctx = ctxs[i];
        if (i < 0 || !ctx) continue;
        const id = `deriv-${coin}_OI_HL`;
        const old = (await readPayload(dir, id))?.points ?? [];
        await writePayload(dir, id, 'Hyperliquid, API pública (metaAndAssetCtxs): una foto por día desde el 19/12/2026', HL, merge(old, [[t, Number(ctx.openInterest) * Number(ctx.markPx)]]));
    }
    log('Hyperliquid: foto del interés abierto guardada');
}

/** Every derivatives series, incrementally. Failures are logged; the old copy stays. */
export async function buildDerivatives(dir: string, log: (s: string) => void): Promise<{ ok: number; failed: string[] }> {
    const failed: string[] = [];
    let ok = 0;
    const step = async (name: string, run: () => Promise<void>): Promise<void> => {
        try {
            await run();
            ok++;
        } catch (err) {
            failed.push(`${name} (${err instanceof Error ? err.message : String(err)})`);
        }
    };
    for (const coin of DERIV_COINS) {
        await step(`${coin} métricas Binance`, () => binanceMetrics(dir, coin, log));
        await step(`${coin} funding Binance`, () => binanceFunding(dir, coin, log));
        await step(`${coin} funding Hyperliquid`, () => hyperliquidFunding(dir, coin, log));
    }
    await step('interés abierto Hyperliquid', () => hyperliquidOpenInterest(dir, log));
    return { ok, failed };
}
