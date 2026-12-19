// The liquidation profile drawn to the right of the last candle: how much would be liquidated
// at each price right now, as two «mountains» (shorts above the price, longs below), plus the
// running total from the price outwards (how much is liquidated on the way to each price).
// The liquidation heatmaps (liquidations.ts) hand their latest column over with
// setLiqProfile(); this renderer layer paints whatever they have handed over.
import { registerRendererLayer, type RendererLayerArgs } from '@luxalgo/vela/plugin';
import { NUMBER_LOCALE, t } from '../app/i18n';

export interface LiqProfile {
    /** Row k covers prices [(row0 + k) × step, (row0 + k + 1) × step). */
    row0: number;
    step: number;
    longs: Float64Array;
    shorts: Float64Array;
    /** The price the two sides are split at, and the time of the newest candle. */
    price: number;
    lastTime: number;
    /** Only rows within ± this share of the price, the same range the heatmap draws. */
    window: number;
}

const LAYER = 'tg.liq-profile';
const profiles = new Map<string, LiqProfile>();

export function setLiqProfile(id: string, profile: LiqProfile | null): void {
    if (profile) profiles.set(id, profile);
    else profiles.delete(id);
}

const compact = new Intl.NumberFormat(NUMBER_LOCALE, { notation: 'compact', maximumFractionDigits: 1 });

const SIDE = {
    shorts: { fill: ['rgba(124, 98, 255, 0.5)', 'rgba(160, 128, 255, 0.34)', 'rgba(214, 190, 255, 0.16)'], edge: 'rgba(206, 186, 255, 0.95)', total: '#46d9b0', label: `▲ ${t('Cortos', 'Shorts')}` },
    longs: { fill: ['rgba(124, 98, 255, 0.5)', 'rgba(160, 128, 255, 0.34)', 'rgba(214, 190, 255, 0.16)'], edge: 'rgba(206, 186, 255, 0.95)', total: '#ff7043', label: `▼ ${t('Largos', 'Longs')}` },
} as const;

interface Point {
    y: number;
    v: number;
}

/** One side's rows as points, one every 2 px (the largest row in each), from the price outwards. */
function points(a: RendererLayerArgs, p: LiqProfile, side: 'longs' | 'shorts', top: number, bottom: number): { pts: Point[]; total: number[] } {
    const values = p[side];
    const buckets = new Map<number, number>();
    const totals: Array<[number, number]> = [];
    for (let k = 0; k < values.length; k++) {
        const v = values[k]!;
        if (!(v > 0)) continue;
        const price = (p.row0 + k + 0.5) * p.step;
        if (side === 'shorts' ? price <= p.price : price >= p.price) continue;
        if (Math.abs(price / p.price - 1) > p.window) continue;
        const y = a.coords.priceToY(price, a.scale, a.bounds);
        totals.push([y, v]);
        if (y < top - 2 || y > bottom + 2) continue;
        const b = Math.round(y / 2);
        buckets.set(b, Math.max(buckets.get(b) ?? 0, v));
    }
    const raw = [...buckets.entries()].map(([b, v]) => ({ y: b * 2, v }));
    // From the price outwards: shorts upwards (y falling), longs downwards (y rising).
    raw.sort((x, y) => (side === 'shorts' ? y.y - x.y : x.y - y.y));
    // A short moving average (about 10 px) so the outline reads as a mountain, not as spikes.
    const pts = raw.map((q, i) => {
        let sum = 0;
        let n = 0;
        for (let j = Math.max(0, i - 2); j <= Math.min(raw.length - 1, i + 2); j++) {
            sum += raw[j]!.v;
            n++;
        }
        return { y: q.y, v: sum / n };
    });
    totals.sort((x, y) => (side === 'shorts' ? y[0] - x[0] : x[0] - y[0]));
    let run = 0;
    const total = totals.map(([, v]) => (run += v));
    return { pts, total: totals.map(([y], i) => [y, total[i]!]).flat() };
}

function paint(g: CanvasRenderingContext2D, a: RendererLayerArgs, p: LiqProfile): void {
    const W = a.coords.width;
    const top = a.bounds.top;
    const bottom = a.bounds.top + a.bounds.height;
    const lastX = a.coords.timeToX(p.lastTime);
    const full = Math.min(W * 0.24, 320);
    // In the empty space after the newest candle when there is room; otherwise against the
    // right edge, over the candles, and fainter so they still read.
    let x0 = lastX + Math.max(a.coords.pxPerBar(), 2) + 10;
    let width = Math.min(full, W - x0 - 8);
    let alpha = 1;
    if (width < full * 0.6) {
        width = full * 0.75;
        x0 = W - width - 8;
        alpha = 0.55;
    }
    if (width < 40) return;
    const yPrice = a.coords.priceToY(p.price, a.scale, a.bounds);

    const sides = (['shorts', 'longs'] as const).map((side) => ({ side, ...points(a, p, side, top, bottom) }));
    const peak = Math.max(1e-9, ...sides.flatMap((s) => s.pts.map((q) => q.v)));
    const grandTotal = Math.max(1e-9, ...sides.map((s) => s.total.at(-1) ?? 0));

    g.save();
    g.beginPath();
    g.rect(0, top, W, bottom - top);
    g.clip();
    g.globalAlpha = alpha;

    if (alpha === 1) {
        // A faint panel behind it, so it reads over the heatmap's extension.
        const panel = g.createLinearGradient(x0, 0, x0 + width, 0);
        panel.addColorStop(0, 'rgba(8, 10, 18, 0.5)');
        panel.addColorStop(1, 'rgba(8, 10, 18, 0)');
        g.fillStyle = panel;
        g.fillRect(x0, top, width, bottom - top);
    }
    g.strokeStyle = 'rgba(214, 190, 255, 0.28)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(Math.round(x0) + 0.5, top);
    g.lineTo(Math.round(x0) + 0.5, bottom);
    g.stroke();

    for (const { side, pts, total } of sides) {
        if (!pts.length) continue;
        const look = SIDE[side];
        // Linear: twice the money is twice as long.
        const xOf = (v: number): number => x0 + (v / peak) * width * 0.92;
        // The mountain.
        const fill = g.createLinearGradient(x0, 0, x0 + width, 0);
        fill.addColorStop(0, look.fill[0]);
        fill.addColorStop(0.45, look.fill[1]);
        fill.addColorStop(1, look.fill[2]);
        g.beginPath();
        g.moveTo(x0, yPrice);
        g.lineTo(x0, pts[0]!.y);
        for (const q of pts) g.lineTo(xOf(q.v), q.y);
        g.lineTo(x0, pts.at(-1)!.y);
        g.closePath();
        g.fillStyle = fill;
        g.fill();
        g.beginPath();
        pts.forEach((q, i) => (i ? g.lineTo(xOf(q.v), q.y) : g.moveTo(xOf(q.v), q.y)));
        g.strokeStyle = look.edge;
        g.lineWidth = 1;
        g.stroke();

        // The running total from the price outwards.
        if (total.length >= 2) {
            g.beginPath();
            g.moveTo(x0, yPrice);
            let endX = x0;
            let endY = yPrice;
            for (let i = 0; i < total.length; i += 2) {
                const y = total[i]!;
                const x = x0 + (total[i + 1]! / grandTotal) * width * 0.92;
                g.lineTo(x, y);
                if (y >= top && y <= bottom) {
                    endX = x;
                    endY = y;
                }
            }
            g.strokeStyle = look.total;
            g.lineWidth = 1.5;
            g.stroke();
            // Its value where it leaves the view, or at its end.
            const shown = (() => {
                let v = 0;
                for (let i = 0; i < total.length; i += 2) if (total[i]! >= top && total[i]! <= bottom) v = total[i + 1]!;
                return v;
            })();
            if (shown > 0) {
                const text = `${look.label} ${compact.format(shown)}`;
                g.font = '600 11px Inter, system-ui, sans-serif';
                const tw = g.measureText(text).width;
                // Beside the price: the total on the way up just above it, the one on the way down just below.
                void endX;
                void endY;
                const tx = Math.max(4, Math.min(x0 + 6, W - tw - 8)); // whole, also on a narrow phone
                const ty = Math.max(top + 12, Math.min(bottom - 6, yPrice + (side === 'shorts' ? -7 : 17)));
                g.fillStyle = 'rgba(8, 10, 18, 0.7)';
                g.fillRect(tx - 3, ty - 11, tw + 6, 15);
                g.fillStyle = look.total;
                g.fillText(text, tx, ty);
            }
        }
    }
    g.restore();
}

export function registerLiquidationProfile(): void {
    registerRendererLayer({
        id: LAYER,
        placement: 'above-data',
        create() {
            let canvas: HTMLCanvasElement | null = null;
            return {
                mount(c) {
                    canvas = c;
                },
                hasContent: () => profiles.size > 0,
                render(a) {
                    if (!canvas) return;
                    const g = canvas.getContext('2d');
                    if (!g) return;
                    g.setTransform(1, 0, 0, 1, 0, 0);
                    g.clearRect(0, 0, canvas.width, canvas.height);
                    const dpr = a.coords.dpr || 1;
                    g.setTransform(dpr, 0, 0, dpr, 0, 0);
                    for (const p of profiles.values()) paint(g, a, p);
                },
            };
        },
    });
}
