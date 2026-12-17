// Faster Coinbase history. Coinbase serves at most 300 candles per request and has no 4h
// candles (Vela builds them from 1h ones), so 3000 bars of 4h is ~40 requests. Vela 0.11.3's
// CoinbaseProvider walks them ONE AT A TIME (each waits for the previous answer), which takes
// ~25 s: the chart looked broken. Its own request gate already allows 4 requests in flight with
// 120 ms between starts (Coinbase's public limit is ~10/s) and backs off on 429, so this asks
// for all the time windows at once and lets that gate pace them: ~5 s for the same history.
//
// It replaces only the provider's backward pagination (count-based loads: "the last N
// candles"), on this instance, and keeps the provider's own request function, so the gate,
// the 429 backoff and the candle parsing stay Vela's. If the windows leave a gap (a quiet pair
// with missing candles), the rest is completed with the original one-by-one walk.
import type { OHLCV } from '@luxalgo/vela';
import type { CoinbaseProvider } from '@luxalgo/vela/providers/coinbase';

const MAX_PER_REQUEST = 300;

type Chunk = (product: string, granSec: number, startMs: number, endMs: number) => Promise<OHLCV[]>;
type Walk = (product: string, granSec: number, limit: number, endMs: number) => Promise<OHLCV[]>;

function sortedUnique(bars: OHLCV[]): OHLCV[] {
    const byTime = new Map<number, OHLCV>();
    for (const b of bars) byTime.set(b.time, b);
    return [...byTime.values()].sort((a, b) => a.time - b.time);
}

export function withParallelHistory(provider: CoinbaseProvider): CoinbaseProvider {
    const p = provider as unknown as { paginateBackward?: Walk; candlesChunk?: Chunk };
    const original = p.paginateBackward;
    const chunk = p.candlesChunk;
    if (typeof original !== 'function' || typeof chunk !== 'function') return provider; // another Vela version: leave it as is

    p.paginateBackward = async function (product, granSec, limit, endMs) {
        if (limit <= MAX_PER_REQUEST) return original.call(this, product, granSec, limit, endMs);
        const span = MAX_PER_REQUEST * granSec * 1000;
        const windows = Math.ceil(limit / MAX_PER_REQUEST);
        const results = await Promise.all(
            Array.from({ length: windows }, (_, i) => {
                const end = endMs - i * span;
                return chunk.call(this, product, granSec, end - span, end).catch(() => null);
            }),
        );
        if (results.some((r) => r === null)) return original.call(this, product, granSec, limit, endMs); // a window failed: the safe path
        let bars = sortedUnique((results as OHLCV[][]).flat());
        const oldestWindow = results[results.length - 1]!;
        if (bars.length < limit && oldestWindow.length > 0) {
            // Gaps in the data: keep walking back from the oldest candle, as Vela would.
            const older = await original.call(this, product, granSec, limit - bars.length, bars[0]!.time - 1);
            bars = sortedUnique([...older, ...bars]);
        }
        return bars.length > limit ? bars.slice(-limit) : bars;
    };
    return provider;
}
