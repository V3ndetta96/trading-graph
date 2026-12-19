// The weekly Short: screenshots of the app on a phone, the week's numbers, a narrated script and
// the video, all with real data. Run by the «Short semanal» task (.github/workflows/semanal.yml):
//   node --experimental-strip-types scripts/semanal.ts <carpeta de salida>
// It needs the web build in dist/ with its data/ (as published), ffmpeg, Piper (python -m piper)
// and a Piper voice in VOICE (path to the .onnx file). The numbers come from the same places the
// app shows: the week from Binance's daily candles, the cost of production, funding, open
// interest and stablecoins from the Tablero page's table, and the liquidation clusters from the
// published Hyperliquid snapshot. The output folder gets the screenshots, guion.json, the voice
// files, video.mp4 and texto.md (suggested title and description).
import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium, devices, type Page } from '@playwright/test';
import { APP, loadData, routes, serve } from './capturas.ts';

const OUT = resolve(process.argv[2] ?? 'semanal');
const VOICE = process.env.VOICE ?? '';
const LENGTH_SCALE = process.env.LENGTH_SCALE ?? '1.0';

// ── Numbers said and written in Spanish ────────────────────────────────────────────────────

const UNITS = ['', 'un', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince', 'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiún', 'veintidós', 'veintitrés', 'veinticuatro', 'veinticinco', 'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve'];
const TENS = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
const HUNDREDS = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos', 'ochocientos', 'novecientos'];

function upTo999(n: number): string {
    if (n === 100) return 'cien';
    const h = Math.floor(n / 100);
    const r = n % 100;
    const rest = r < 30 ? UNITS[r]! : TENS[Math.floor(r / 10)]! + (r % 10 ? ` y ${UNITS[r % 10]}` : '');
    return [HUNDREDS[h], rest].filter(Boolean).join(' ');
}

/** A whole number in words, in the form used before a noun («veintiún mil dólares»). */
export function words(n: number): string {
    n = Math.round(Math.abs(n));
    if (n === 0) return 'cero';
    const millions = Math.floor(n / 1e6);
    const thousands = Math.floor((n % 1e6) / 1000);
    const rest = n % 1000;
    const parts: string[] = [];
    if (millions) parts.push(millions === 1 ? 'un millón' : `${upTo999(millions)} millones`);
    if (thousands) parts.push(thousands === 1 ? 'mil' : `${upTo999(thousands)} mil`);
    if (rest) parts.push(upTo999(rest));
    return parts.join(' ');
}

/** A number with one decimal in words: «tres coma uno». */
const decimalWords = (v: number): string => {
    const r = Math.round(Math.abs(v) * 10) / 10;
    const whole = Math.floor(r);
    const tenth = Math.round((r - whole) * 10);
    return tenth ? `${words(whole) === 'un' ? 'uno' : words(whole)} coma ${tenth === 1 ? 'uno' : words(tenth)}` : words(whole) === 'un' ? 'uno' : words(whole);
};
/** Percentages said whole («tres por ciento»): Piper's voices stumble over «coma». */
const pctWords = (v: number): string => {
    const r = Math.round(Math.abs(v));
    return r === 0 ? 'menos de uno por ciento' : `${r === 1 ? 'uno' : words(r)} por ciento`;
};
/** Prices said round: to 500 dollars above 10.000, to 100 below. */
const priceWords = (v: number): string => `${words(Math.round(v / (v > 10_000 ? 500 : 100)) * (v > 10_000 ? 500 : 100))} dólares`;
const usdText = (v: number): string => Math.round(v).toLocaleString('es-AR');
const pctText = (v: number): string => `${v >= 0 ? '+' : '−'}${Math.abs(v).toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const dayText = (t: number): string => `${new Date(t).getUTCDate()} de ${MONTHS[new Date(t).getUTCMonth()]}`;
/** «Del 12 al 18 de diciembre», or «Del 29 de diciembre al 4 de enero». */
const weekText = (a: number, b: number): string =>
    new Date(a).getUTCMonth() === new Date(b).getUTCMonth() ? `Del ${new Date(a).getUTCDate()} al ${dayText(b)}` : `Del ${dayText(a)} al ${dayText(b)}`;

// ── Screenshots and the Tablero's table ────────────────────────────────────────────────────

/** The Tablero's numbers: the «Lectura del día» rows of the data window, on the last candle. */
type Table = Record<string, string>;

async function readTable(p: Page): Promise<Table> {
    return p.evaluate(() => {
        const ws = (window as unknown as { __ws: { chart: { renderer: { dataWindowReadout(): { groups: Array<{ name: string; rows: Array<{ label: string; value: string }> }> } | null } } } }).__ws;
        const out: Record<string, string> = {};
        const group = ws.chart.renderer.dataWindowReadout()?.groups.find((g) => g.name.includes('Lectura del día'));
        for (const r of group?.rows ?? []) out[r.label] = r.value;
        return out;
    });
}

async function shots(data: Awaited<ReturnType<typeof loadData>>): Promise<Table> {
    const server = await serve();
    const browser = await chromium.launch();
    let table: Table = {};
    try {
        for (const page of ['liquidez', 'liquidez-hyperliquid', 'ciclo-minero', 'derivados', 'tablero']) {
            const ctx = await browser.newContext({ ...devices['Pixel 7'], locale: 'es-AR', timezoneId: 'America/Argentina/Buenos_Aires' });
            await routes(ctx, data);
            const p = await ctx.newPage();
            p.on('pageerror', (e) => console.log(`  error en la página (${page}): ${e.message}`));
            await p.goto(`${APP}?pagina=${page === 'liquidez-hyperliquid' ? 'liquidez' : page}`);
            await p.waitForTimeout(30_000);
            if (page === 'liquidez-hyperliquid') {
                await p.evaluate(async () => {
                    const ws = (window as unknown as { __ws: { chart: { indicators(): Array<{ nativeType?: string; remove(): void }> }; context(): { addNativeIndicator(t: string): unknown } } }).__ws;
                    for (const h of ws.chart.indicators()) if (h.nativeType === 'tg.liq-estimado') h.remove();
                    await ws.context().addNativeIndicator('tg.liq-hyperliquid');
                });
                await p.waitForTimeout(8000);
            }
            if (page === 'tablero') table = await readTable(p);
            await p.mouse.move(5, 10);
            await p.waitForTimeout(1500);
            await p.screenshot({ path: join(OUT, `${page}-celular.jpg`), type: 'jpeg', quality: 90 });
            console.log(`captura: ${page}`);
            await ctx.close();
        }
    } finally {
        await browser.close();
        server.kill();
    }
    return table;
}

// ── The week's numbers ─────────────────────────────────────────────────────────────────────

/** A data-window value: «51.062,00» (es-AR), «0.93», «7,5K» or «−1,2». */
const num = (s: string | undefined): number => {
    let t = (s ?? '').replace(/\s/g, '').replace('−', '-');
    const suffix = /[KMB]$/i.exec(t)?.[0]?.toUpperCase();
    if (suffix) t = t.slice(0, -1);
    t = t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t;
    const v = Number(t);
    return v * (suffix === 'K' ? 1e3 : suffix === 'M' ? 1e6 : suffix === 'B' ? 1e9 : 1);
};
const STAGES = ['Sin datos', 'Expansión post-halving', 'Zona de techo histórica', 'Bajista', 'Acumulación', 'Capitulación'];

interface Clusters {
    mark: number;
    long: [number, number] | null;
    short: [number, number] | null;
}

/** The biggest clusters of liquidations within 20 % of the price, in buckets of about 1 %. */
async function clusters(): Promise<Clusters> {
    const hl = JSON.parse(await readFile('dist/data/hl-liq-BTC.json', 'utf8')) as { markPx: number; long: Array<[number, number]>; short: Array<[number, number]> };
    const step = Math.max(100, Math.round(hl.markPx / 100 / 100) * 100);
    const biggest = (rows: Array<[number, number]>): [number, number] | null => {
        const b = new Map<number, number>();
        for (const [px, usd] of rows) {
            if (Math.abs(px / hl.markPx - 1) > 0.2) continue;
            const k = Math.round(px / step) * step;
            b.set(k, (b.get(k) ?? 0) + usd);
        }
        return [...b.entries()].sort((x, y) => y[1] - x[1])[0] ?? null;
    };
    return { mark: hl.markPx, long: biggest(hl.long), short: biggest(hl.short) };
}

// ── Voice ──────────────────────────────────────────────────────────────────────────────────

function run(cmd: string, args: string[], input?: string): Promise<void> {
    return new Promise((ok, fail) => {
        const p = spawn(cmd, args, { stdio: ['pipe', 'ignore', 'pipe'] });
        let err = '';
        p.stderr.on('data', (d) => (err += d));
        p.on('close', (code) => (code === 0 ? ok() : fail(new Error(`${cmd} terminó con ${code}\n${err.slice(-1500)}`))));
        p.stdin.end(input ?? '');
    });
}

async function speak(text: string, file: string): Promise<number> {
    await run('python', ['-m', 'piper', '-m', VOICE, '--length-scale', LENGTH_SCALE, '-f', file], text);
    const wav = await readFile(file);
    // Duration from the header: data size / byte rate (Piper writes plain PCM WAV).
    const byteRate = wav.readUInt32LE(28);
    const dataAt = wav.indexOf('data', 12);
    return wav.readUInt32LE(dataAt + 4) / byteRate;
}

// ── The script ─────────────────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
    await mkdir(OUT, { recursive: true });
    const data = await loadData();
    const daily = data.candles['spot:1d']!;
    const last = daily.at(-1)!;
    const weekAgo = daily.at(-8)!;
    const close = Number(last[4]);
    const change = (close / Number(weekAgo[4]) - 1) * 100;
    const from = weekAgo[0] + 86_400_000;
    const table = await shots(data);
    console.log('cuadro del Tablero:', JSON.stringify(table));
    const liq = await clusters();
    console.log('liquidaciones en Hyperliquid:', JSON.stringify(liq));

    const value = (start: string): number => num(Object.entries(table).find(([k]) => k.startsWith(start))?.[1]);
    const cost = value('Costo de producción');
    const ratio = value('Precio / costo');
    const stage = STAGES[Math.round(value('Etapa del ciclo'))] ?? '';
    const capitulation = value('Hash Ribbons') === 1;
    const fund = value('Funding');
    const oiCh = value('Interés abierto, variación');
    const stables = value('Stablecoins (miles') * 1e9;
    const stCh = value('Stablecoins, variación');

    const up = (v: number, m: string, f: string) => (v >= 0 ? m : f);
    const scenes: Array<Record<string, unknown>> = [];
    const say: string[] = [];
    const add = (scene: Record<string, unknown>, text: string) => {
        scenes.push(scene);
        say.push(text);
    };

    add(
        { image: 'liquidez-celular.jpg', label: weekText(from, last[0]), caption: `Bitcoin en la semana: ${pctText(change)}. Cierre: ${usdText(close)} USD.`, from: [0, 330, 1082], to: [250, 420, 830] },
        `Bitcoin esta semana ${up(change, 'subió', 'bajó')} ${pctWords(change)} y cerró en ${words(Math.round(close / 100) * 100)} dólares.`,
    );
    if (liq.long && liq.short) {
        const dl = (1 - liq.long[0] / liq.mark) * 100;
        const ds = (liq.short[0] / liq.mark - 1) * 100;
        add(
            { image: 'liquidez-hyperliquid-celular.jpg', label: 'Liquidaciones en Hyperliquid', caption: `Más largos por liquidar en ${usdText(liq.long[0])}. Más cortos en ${usdText(liq.short[0])}.`, from: [0, 250, 1082], to: [0, 900, 1082] },
            `En Hyperliquid, la mayor bolsa de liquidaciones de largos está en ${priceWords(liq.long[0])}, un ${pctWords(dl)} abajo. Y la de cortos, en ${priceWords(liq.short[0])}, un ${pctWords(ds)} arriba. El precio suele ir a buscar esas zonas.`,
        );
    }
    if (Number.isFinite(cost) && Number.isFinite(ratio)) {
        const vs = ratio < 1 ? 'está por debajo de ese costo' : ratio < 1.15 ? 'está apenas por encima de ese costo' : `está a ${decimalWords(Math.round(ratio * 2) / 2)} veces ese costo`;
        add(
            { image: 'ciclo-minero-celular.jpg', label: 'Ciclo minero', caption: `Costo de minar un BTC: ${usdText(cost)} USD. Etapa: ${stage}.`, from: [0, 130, 1082], to: [430, 330, 650] },
            `Minar un bitcoin cuesta unos ${priceWords(cost)}, y el precio ${vs}. La etapa del ciclo es: ${stage}.${capitulation ? ' Y los mineros están apagando equipos.' : ''}`,
        );
    }
    if (Number.isFinite(fund) && Number.isFinite(oiCh)) {
        // The same thresholds as the table: 30 % a year is an excess of longs, 10.95 % (the base rate) neutral.
        const reading = fund >= 30 ? ', con exceso de largos' : fund < 0 ? ': pagan los cortos' : fund > 10.95 ? ', algo alto' : ', un nivel neutro';
        add(
            { image: 'derivados-celular.jpg', label: 'Derivados', caption: `Funding: ${pctText(fund)} anual. Interés abierto: ${pctText(oiCh)} en 7 días.`, from: [0, 150, 1082], to: [0, 840, 1082] },
            `El funding está en ${fund < 0 ? 'menos ' : ''}${pctWords(fund)} anual${reading}. Y el interés abierto ${up(oiCh, 'subió', 'bajó')} ${pctWords(oiCh)} en siete días.`,
        );
    }
    if (Number.isFinite(stables) && Number.isFinite(stCh)) {
        add(
            { image: 'tablero-celular.jpg', label: 'Stablecoins', caption: `Stablecoins: ${usdText(stables / 1e9)} mil M USD, ${pctText(stCh)} en 30 días.`, from: [0, 560, 1082], to: [0, 700, 880] },
            `Las stablecoins suman unos ${words(Math.round(stables / 1e10) * 10)} mil millones de dólares, y ${up(stCh, 'crecieron', 'bajaron')} ${pctWords(stCh)} en el mes.`,
        );
    }
    say.push('Todo esto lo ves gratis en Trading Graph. El link está en el canal. Esto no es consejo financiero.');

    // Voice for each scene; each scene lasts as long as its words, plus a breath.
    const all = [...scenes, { image: 'liquidez-celular.jpg', label: '', caption: '', from: [0, 300, 1082], to: [0, 420, 1000] }];
    for (const [i, s] of all.entries()) {
        const file = `voz-${i + 1}.wav`;
        const secs = await speak(say[i]!, join(OUT, file));
        s.voice = file;
        s.seconds = Math.round((secs + 0.3 + 0.7) * 10) / 10;
        console.log(`voz ${i + 1}: ${secs.toFixed(1)} s — ${say[i]}`);
    }
    const end = all.pop()!;
    const guion = {
        scenes: all,
        end: { scene: end, title: 'Trading Graph', line1: 'Gratis, sin cuenta', line2: 'y en tu celular.', url: 'v3ndetta96.github.io/trading-graph' },
    };
    await writeFile(join(OUT, 'guion.json'), JSON.stringify(guion, null, 2));
    await run('node', ['scripts/video/render.mjs', join(OUT, 'guion.json'), OUT, join(OUT, 'video.mp4')]);

    const title = `Bitcoin ${pctText(change)} en la semana: dónde están las liquidaciones #bitcoin #shorts`;
    const text = [
        `# Short semanal: ${weekText(from, last[0]).toLowerCase()}`,
        '',
        `**Título:** ${title}`,
        '',
        '**Descripción:**',
        '',
        `Resumen de Bitcoin de la semana con Trading Graph, una herramienta gratis para ver liquidaciones, costo de minado, funding e interés abierto. Funciona en el celu, sin cuenta.`,
        'Link en el perfil del canal.',
        'No es consejo financiero.',
        '',
        'Voz sintética: Piper. Datos: Binance (archivo público), Hyperliquid, DefiLlama y mempool.space.',
        '',
        '**Lo que dice el video:**',
        '',
        ...say.map((s) => `- ${s}`),
    ].join('\n');
    await writeFile(join(OUT, 'texto.md'), `${text}\n`);
    console.log(text);
}

await main();
