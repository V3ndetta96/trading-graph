// Real liquidation levels of Hyperliquid, for the scheduled data job (scripts/build-data.ts).
//
// Hyperliquid's positions are public, but its API answers one account at a time and lists no
// accounts. The job takes the largest accounts of Hyperliquid's public leaderboard, reads each
// one's open positions, and adds up, per price, the money that would be liquidated there
// (each position's own liquidation price, as Hyperliquid computes it). The result is a
// snapshot: it covers the positions of those accounts at the moment of the run (in the
// feasibility test of 19/12/2026, the 300 largest accounts already held 13.7 % of BTC's open
// interest), and it is published with the share of open interest it covers.
//   data/hl-liq-<COIN>.json   the latest snapshot
//   data/hl-liqhist-<COIN>.json the last 120 snapshots, for the heatmap's columns
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const HL = 'https://api.hyperliquid.xyz/info';
const LEADERBOARD = 'https://stats-data.hyperliquid.xyz/Mainnet/leaderboard';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) TradingGraph/1.0 (uso personal)';
export const HL_LIQ_COINS = ['BTC', 'ETH', 'SOL'] as const;
const ACCOUNTS = 3000;
/** Hyperliquid allows 1200 request weight a minute per address; an account read weighs 2. */
const PER_MINUTE = 480;
const WORKERS = 4;
const KEEP = 120;

type Level = [price: number, usd: number];
interface Snapshot {
    t: number;
    long: Level[];
    short: Level[];
}

async function post<T>(body: unknown): Promise<T> {
    for (let attempt = 0; attempt < 4; attempt++) {
        if (attempt) await new Promise((r) => setTimeout(r, attempt * 5000));
        try {
            const res = await fetch(HL, { method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': UA }, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
            if (res.ok) return (await res.json()) as T;
            if (res.status !== 429 && res.status < 500) throw new Error(`HTTP ${res.status}`);
        } catch (err) {
            if (attempt === 3) throw err;
        }
    }
    throw new Error('Hyperliquid no respondió');
}

/** Price bins of about 0.1 % of the price, so the files stay small. */
function binner(price: number): (p: number) => number {
    const raw = price * 0.001;
    const p10 = 10 ** Math.floor(Math.log10(raw));
    const m = raw / p10;
    const step = (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p10;
    return (p) => Math.round(p / step) * step;
}

async function readJson<T>(file: string): Promise<T | null> {
    try {
        return JSON.parse(await readFile(file, 'utf8')) as T;
    } catch {
        return null;
    }
}

export async function buildHyperliquidLiquidations(dir: string, log: (s: string) => void): Promise<void> {
    const started = Date.now();
    const board = (await (await fetch(LEADERBOARD, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(120_000) })).json()) as {
        leaderboardRows: Array<{ ethAddress: string; accountValue: string }>;
    };
    const accounts = board.leaderboardRows
        .map((r) => [r.ethAddress, Number(r.accountValue)] as const)
        .filter(([, v]) => Number.isFinite(v))
        .sort((a, b) => b[1] - a[1])
        .slice(0, ACCOUNTS)
        .map(([a]) => a);

    const [meta, ctxs] = await post<[{ universe: Array<{ name: string }> }, Array<{ openInterest: string; markPx: string }>]>({ type: 'metaAndAssetCtxs' });
    const market = new Map(HL_LIQ_COINS.map((c) => {
        const i = meta.universe.findIndex((u) => u.name === c);
        return [c, { oi: Number(ctxs[i]?.openInterest ?? 0), mark: Number(ctxs[i]?.markPx ?? 0) }] as const;
    }));
    const bins = new Map(HL_LIQ_COINS.map((c) => [c, binner(market.get(c)!.mark || 1)] as const));
    interface Sums {
        long: Map<number, number>;
        short: Map<number, number>;
        size: number;
        positions: number;
    }
    const sums = new Map<string, Sums>(HL_LIQ_COINS.map((c) => [c, { long: new Map(), short: new Map(), size: 0, positions: 0 }]));

    let failed = 0;
    const queue = [...accounts];
    const gap = (60_000 / PER_MINUTE) * WORKERS;
    await Promise.all(Array.from({ length: WORKERS }, async () => {
        for (let user = queue.shift(); user; user = queue.shift()) {
            const t0 = Date.now();
            try {
                const state = await post<{ assetPositions?: Array<{ position: { coin: string; szi: string; liquidationPx: string | null; positionValue: string } }> }>({ type: 'clearinghouseState', user });
                for (const { position: p } of state.assetPositions ?? []) {
                    const s = sums.get(p.coin);
                    if (!s) continue;
                    const size = Number(p.szi);
                    s.size += Math.abs(size);
                    s.positions++;
                    const liq = Number(p.liquidationPx);
                    if (!p.liquidationPx || !Number.isFinite(liq) || liq <= 0) continue; // no liquidation price: fully backed
                    const side = size > 0 ? s.long : s.short;
                    const key = bins.get(p.coin as (typeof HL_LIQ_COINS)[number])!(liq);
                    side.set(key, (side.get(key) ?? 0) + Math.abs(Number(p.positionValue)));
                }
            } catch {
                failed++;
            }
            const wait = gap - (Date.now() - t0);
            if (wait > 0) await new Promise((r) => setTimeout(r, wait));
        }
    }));

    const t = Date.now();
    for (const coin of HL_LIQ_COINS) {
        const s = sums.get(coin)!;
        const m = market.get(coin)!;
        const toLevels = (map: Map<number, number>): Level[] => [...map.entries()].filter(([, v]) => v > 0).sort((a, b) => a[0] - b[0]);
        const snap: Snapshot = { t, long: toLevels(s.long), short: toLevels(s.short) };
        const coverage = m.oi > 0 ? s.size / 2 / m.oi : 0;
        await writeFile(
            join(dir, `hl-liq-${coin}.json`),
            JSON.stringify({ updatedAt: new Date(t).toISOString(), source: 'Hyperliquid, API pública (leaderboard y clearinghouseState)', accounts: accounts.length - failed, positions: s.positions, coverage, markPx: m.mark, ...snap }),
        );
        const hist = (await readJson<{ snapshots: Snapshot[] }>(join(dir, `hl-liqhist-${coin}.json`)))?.snapshots ?? [];
        hist.push(snap);
        await writeFile(join(dir, `hl-liqhist-${coin}.json`), JSON.stringify({ updatedAt: new Date(t).toISOString(), coverage, snapshots: hist.slice(-KEEP) }));
        log(`Hyperliquid ${coin}: ${s.positions} posiciones de ${accounts.length - failed} cuentas, ${(coverage * 100).toFixed(1)} % del interés abierto`);
    }
    log(`Hyperliquid: liquidaciones reales en ${Math.round((Date.now() - started) / 1000)} s${failed ? ` (${failed} cuentas sin respuesta)` : ''}`);
}
