// Daily data job for the published app (GitHub Pages, phone included), run by
// .github/workflows/datos-diarios.yml after the static build:
//   node --experimental-strip-types scripts/build-data.ts <dir>
// Downloads every series of the catalog (M2, exchange rates, Bitcoin mining, derivatives) from its official
// free source and writes <dir>/<kind>-<code>.json, the same payload the PC version's local
// server answers. <dir> should already hold yesterday's files: a source that fails today keeps
// its last good copy (the app shows it as not updated) instead of disappearing.
import { readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CHAIN_SERIES, FX_CURRENCIES, M2_SERIES } from '../src/market/macro-catalog.ts';
import { downloadSeries, type SeriesKind } from '../server/macro.ts';
import { buildDerivatives } from '../server/derivatives.ts';
import { buildHyperliquidLiquidations } from '../server/hl-positions.ts';

const dir = process.argv[2];
if (!dir) {
    console.error('Uso: node --experimental-strip-types scripts/build-data.ts <carpeta>');
    process.exit(2);
}

const jobs: Array<[SeriesKind, string]> = [
    ...CHAIN_SERIES.map((s): [SeriesKind, string] => ['chain', s.code]),
    // EUR first: the Finnish markka is derived from it.
    ...['EUR', ...Object.keys(FX_CURRENCIES).filter((c) => c !== 'USD' && c !== 'EUR')].map((c): [SeriesKind, string] => ['fx', c]),
    ...M2_SERIES.map((s): [SeriesKind, string] => ['m2', s.code]),
];

const fresh: string[] = [];
const stale: string[] = [];
const missing: string[] = [];
const started = Date.now();

// A few at a time: the per-host limit in server/macro.ts keeps each source polite.
const queue = [...jobs];
async function worker(): Promise<void> {
    for (let job = queue.shift(); job; job = queue.shift()) {
        const [kind, code] = job;
        const id = `${kind}-${code}`;
        try {
            const payload = await downloadSeries(kind, code, dir);
            if (!payload) missing.push(id);
            else if (payload.stale) stale.push(id);
            else fresh.push(id);
        } catch (err) {
            missing.push(`${id} (${err instanceof Error ? err.message : String(err)})`);
        }
    }
}
await Promise.all(Array.from({ length: 6 }, worker));

// Second pass, one at a time after a pause, for what failed (a source that refused the burst).
if (missing.length) {
    const retry = missing.splice(0).map((m) => m.split(' ')[0]!);
    await new Promise((resolve) => setTimeout(resolve, 20_000));
    for (const id of retry) {
        const [kind, code] = id.split('-') as [SeriesKind, string];
        queue.push([kind, code]);
        await worker();
        await new Promise((resolve) => setTimeout(resolve, 3000));
    }
}

// Derivatives history (Binance public files, Hyperliquid), updated from yesterday's copies.
const deriv = await buildDerivatives(dir, (line) => console.log(line));

// Real liquidation levels of Hyperliquid's largest accounts (about 6 minutes). Only on the
// scheduled and manual runs: a publish of app changes keeps the last snapshot, so it is quick.
// A failure keeps the last snapshot too.
try {
    if (process.env.GITHUB_EVENT_NAME === 'push') console.log('Hyperliquid: se mantiene la última foto (publicación de cambios)');
    else await buildHyperliquidLiquidations(dir, (line) => console.log(line));
} catch (err) {
    deriv.failed.push(`liquidaciones reales de Hyperliquid (${err instanceof Error ? err.message : String(err)})`);
}

const files = (await readdir(dir)).filter((f) => f.endsWith('.json') && f !== 'index.json');
await writeFile(
    join(dir, 'index.json'),
    JSON.stringify({ updatedAt: new Date().toISOString(), fresh: fresh.sort(), stale: stale.sort(), missing: missing.sort(), derivFailed: deriv.failed, files: files.sort() }),
);

console.log(`Series nuevas: ${fresh.length} · sin actualizar (copia anterior): ${stale.length} · sin datos: ${missing.length} · ${Math.round((Date.now() - started) / 1000)} s`);
if (stale.length) console.log(`Sin actualizar: ${stale.join(', ')}`);
if (missing.length) console.log(`Sin datos: ${missing.join('\n  ')}`);
if (deriv.failed.length) console.log(`Derivados con error: ${deriv.failed.join('\n  ')}`);
// The job fails only when nothing at all could be published.
if (!fresh.length && !stale.length) process.exit(1);
