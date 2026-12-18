// Hyperliquid weekly and monthly charts showed ONE candle. Hyperliquid's candleSnapshot takes a
// time window, not a count, so Vela 0.11.3 turns "the last N bars" into
// startTime = now − (N + 2) × interval. The app asks for 3000 bars: for 1W that is ~57 years back
// (before 1970, a negative startTime), for 1M ~250 years, and Hyperliquid then answers with only the
// newest candle. Daily and intraday windows stay after 1970, which is why 1D and 3D were fine.
//
// This clamps that start to a date before Hyperliquid existed, so the request is valid and
// returns the whole history. Only count-based loads are touched; ranges with an explicit `from`
// (Vela's tail refreshes) pass through unchanged. It replaces the provider's private
// fetchCandles on this instance only, and leaves the provider untouched on another Vela version.
import type { HyperliquidProvider } from '@luxalgo/vela/providers/hyperliquid';

/** Earlier than any Hyperliquid market (its exchange launched in 2023). */
const EARLIEST = Date.UTC(2022, 0, 1);

type Range = { from?: number; to?: number; limit?: number };
type FetchCandles = (coin: string, interval: string, intervalMs: number, range: Range) => Promise<unknown[]>;

export function withValidHistoryStart(provider: HyperliquidProvider): HyperliquidProvider {
    const p = provider as unknown as { fetchCandles?: FetchCandles };
    const original = p.fetchCandles;
    if (typeof original !== 'function') return provider;

    p.fetchCandles = function (coin, interval, intervalMs, range) {
        if (range.from == null && range.limit != null) {
            const end = range.to ?? Date.now();
            const start = end - (range.limit + 2) * intervalMs;
            if (start < EARLIEST) {
                // The whole history fits: ask for it from EARLIEST, keeping at most `limit` bars.
                return original.call(this, coin, interval, intervalMs, { to: range.to, from: EARLIEST }).then((bars) =>
                    bars.length > range.limit! ? bars.slice(-range.limit!) : bars,
                );
            }
        }
        return original.call(this, coin, interval, intervalMs, range);
    };
    return provider;
}
