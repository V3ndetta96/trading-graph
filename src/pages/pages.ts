// Pages: the main chart and themed pages (Ciclo minero…), each a workspace of its own with its
// own saved state, so a page's indicators never touch the main chart's setup. The page is
// in the address (`?pagina=ciclo-minero`); switching reloads the app on that address, which
// also works in the installed app (PWA). A page opened for the first time starts with its
// chart and indicators already set; after that it keeps what the user changes.
import type { VelaWorkspace } from '@luxalgo/vela/workspace';
import { registerWidgetAction, type WidgetContext } from '@luxalgo/vela/plugin';
import { Dialog } from '@luxalgo/vela/ui';
import { load, save, WORKSPACE_KEY } from '../app/storage';
import { h } from '../app/ui';
import { addScript, appScripts, parseMeta, persistSoon, updateScript } from '../pine/scripts';
import { MINING_PAGE_SCRIPTS } from './mining-scripts';
import { DERIV_PAGE_SCRIPTS } from './deriv-scripts';
import { DASHBOARD_PAGE_SCRIPTS } from './macro-scripts';
import { LIQ_ESTIMATED } from '../heatmaps/liquidations';
import { preloadMacro } from '../market/macro';
import { preloadDeriv } from '../market/derivatives';

export interface PageSpec {
    id: string;
    title: string;
    description: string;
    /** First-open chart: symbol, timeframe, log scale and scripts. Absent for the main page. */
    initial?: {
        symbol: string;
        timeframe: string;
        logScale: boolean;
        scripts: readonly { key: string; source: string }[];
        /** Native indicators (heatmaps) by type. */
        native?: readonly string[];
        /** Take the default volume off (it would sit over a heatmap). */
        noVolume?: boolean;
        /** Data the scripts ask for with a symbol built at run time (`{coin}` is the chart's
         *  coin); the fixed ones are read from the scripts themselves. */
        prefetch?: readonly string[];
        /** Candles loaded on opening (the main chart loads 3000; scrolling back loads more). */
        bars?: number;
    };
}

export const PAGES: readonly PageSpec[] = [
    { id: 'principal', title: 'Gráfico principal', description: 'Tu gráfico de siempre, con tu configuración.' },
    {
        id: 'ciclo-minero',
        title: 'Ciclo minero',
        description: 'Costo de producción de BTC sobre el precio, etapas del ciclo y Hash Ribbons.',
        initial: { symbol: 'BINANCE:BTCUSDT', timeframe: 'D', logScale: true, scripts: MINING_PAGE_SCRIPTS },
    },
    {
        id: 'derivados',
        title: 'Derivados',
        description: 'Interés abierto y funding de Binance y Hyperliquid juntos, basis y CVD de spot y perpetuos.',
        initial: { symbol: 'BINANCE:BTCUSDT.P', timeframe: '240', logScale: false, prefetch: ['DERIV:{coin}_OI', 'DERIV:{coin}_FUNDING'], scripts: DERIV_PAGE_SCRIPTS },
    },
    {
        id: 'liquidez',
        title: 'Liquidez',
        description: 'Mapa de calor de liquidaciones sobre el precio: dónde se acumulan y hacia dónde puede ir a buscarlas el mercado.',
        initial: { symbol: 'BINANCE:BTCUSDT.P', timeframe: '60', logScale: false, scripts: [], native: [LIQ_ESTIMATED], noVolume: true },
    },
    {
        id: 'tablero',
        title: 'Tablero',
        description: 'La lectura del día en un cuadro (costo, etapa, funding, interés abierto, stablecoins, liquidez global) con alertas, sobre el mapa de liquidaciones en diario.',
        initial: { symbol: 'BINANCE:BTCUSDT', timeframe: 'D', logScale: true, bars: 1000, prefetch: ['DERIV:BTC_OI', 'DERIV:BTC_FUNDING'], scripts: DASHBOARD_PAGE_SCRIPTS, native: [LIQ_ESTIMATED], noVolume: true },
    },
];

const MAIN = PAGES[0]!;

/** The page in the address (unknown names fall back to the main chart). */
export function currentPage(): PageSpec {
    const id = new URLSearchParams(location.search).get('pagina');
    return PAGES.find((p) => p.id === id) ?? MAIN;
}

/** Where a page's workspace is saved. The main chart keeps the key it always had. */
export const pageStorageKey = (page: PageSpec): string => (page === MAIN ? WORKSPACE_KEY : `${WORKSPACE_KEY}:${page.id}`);

/** Every page's storage key but the main one (for the backup and the reset). */
export const extraPageKeys = (): string[] => PAGES.filter((p) => p !== MAIN).map(pageStorageKey);

/** Whether this page has never been opened on this device (no saved workspace yet). */
export function isFirstOpen(page: PageSpec): boolean {
    try {
        return localStorage.getItem(pageStorageKey(page)) === null;
    } catch {
        return false;
    }
}

function urlOf(page: PageSpec): string {
    const params = new URLSearchParams(location.search);
    if (page === MAIN) params.delete('pagina');
    else params.set('pagina', page.id);
    const q = params.toString();
    return `${location.pathname}${q ? `?${q}` : ''}${location.hash}`;
}

/** Adds the page's indicators on its first open, once the chart has data. */
// A page's setup can be cut short (the app closed or sent to the background while its scripts
// load): it is marked as started and as finished, and a setup started but not finished is
// completed the next time the page opens, adding only what is missing.
const setupMark = (key: 'pageSetupStarted' | 'pageSetupDone', id: string, on?: boolean): boolean => {
    const ids = new Set(load<string[]>(key, []));
    if (on === undefined) return ids.has(id);
    if (on) ids.add(id);
    else ids.delete(id);
    save(key, [...ids]);
    return on;
};

// The source each page script had when the app put it on the page, by page and title, as a
// hash: a later version of the app replaces it only if the user has not edited it since.
const hashOf = (text: string): string => {
    let h = 5381;
    for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36);
};
type Installed = Record<string, Record<string, string>>;
const markInstalled = (pageId: string, source: string): void => {
    const all = load<Installed>('pageScriptHashes', {});
    (all[pageId] ??= {})[parseMeta(source).title] = hashOf(source);
    save('pageScriptHashes', all);
};

/** A page that loads fewer candles on opening (the Tablero: its scripts run on every candle,
 *  and 1000 daily candles, about 3 years, are enough for the reading of the day) gets that
 *  depth once, also when it was saved before with the default. Scrolling back loads more. */
export async function applyPageDepth(ws: VelaWorkspace, page: PageSpec): Promise<void> {
    const bars = page.initial?.bars;
    if (!bars) return;
    const done = new Set(load<string[]>('pageDepthSet', []));
    if (done.has(page.id)) return;
    await ws.chart.ready();
    if ((ws.chart.market.bars ?? 0) > bars) await ws.chart.setMarket({ bars }).catch(() => undefined);
    done.add(page.id);
    save('pageDepthSet', [...done]);
}

/** On a page opened before: its scripts move to the version of this app (a fix, a new
 *  setting), keeping the user's settings, unless the user edited that script's code. */
export async function upgradePageScripts(ws: VelaWorkspace, page: PageSpec): Promise<void> {
    if (!page.initial?.scripts.length) return;
    await ws.chart.ready();
    // Saved scripts are restored a moment after the chart is ready.
    await new Promise((resolve) => setTimeout(resolve, 4000));
    const installed = load<Installed>('pageScriptHashes', {})[page.id] ?? {};
    let changed = false;
    for (const s of page.initial.scripts) {
        const title = parseMeta(s.source).title;
        const handle = appScripts(ws.chart).find((h) => parseMeta(h.source!).title === title);
        if (!handle || handle.source === s.source) continue;
        const mine = installed[title];
        if (mine && hashOf(handle.source!) !== mine) continue; // edited by the user: left alone
        const res = await updateScript(handle, s.source);
        if (res.ok) {
            markInstalled(page.id, s.source);
            changed = true;
        }
    }
    if (changed) persistSoon(ws.context());
}

/** Starts loading every data series the page's scripts will ask for, all at once: a script
 *  asks for its series one after another, and each wait for the network added up (7–9 s for
 *  the Tablero on a phone). The data providers keep what was loaded, so the scripts find it. */
export function prefetchPage(page: PageSpec, symbol: string, timeframe: string): void {
    const initial = page.initial;
    if (!initial) return;
    const coin = /:([A-Z0-9]+?)(?:USDT|USDC|USD)(?:\.P)?$/i.exec(symbol)?.[1]?.toUpperCase() ?? 'BTC';
    const wanted = new Set<string>((initial.prefetch ?? []).map((sym) => sym.replace('{coin}', coin)));
    for (const s of initial.scripts) for (const m of s.source.matchAll(/request\.security\(\s*"([^"]+)"/g)) wanted.add(m[1]!);
    for (const sym of wanted) {
        if (/^DERIV:/i.test(sym)) preloadDeriv(sym, timeframe);
        else preloadMacro(sym);
    }
}

async function addMissing(ws: VelaWorkspace, page: PageSpec): Promise<void> {
    const initial = page.initial!;
    const natives = new Set(ws.chart.indicators().map((h) => h.nativeType).filter(Boolean));
    for (const type of initial.native ?? []) if (!natives.has(type)) ws.context().addNativeIndicator(type);
    const titles = new Set(appScripts(ws.chart).map((h) => parseMeta(h.source!).title));
    for (const s of initial.scripts) {
        if (titles.has(parseMeta(s.source).title)) continue;
        const res = await addScript(ws.chart, s.source, { language: 'pine' });
        if (!res.ok) ws.toast(`No se pudo agregar un indicador de la página: ${res.error}`, 'error', 8000);
        else markInstalled(page.id, s.source);
        persistSoon(ws.context());
    }
    setupMark('pageSetupDone', page.id, true);
    persistSoon(ws.context()); // saved now, not only when the app closes
}

export async function setUpFirstOpen(ws: VelaWorkspace, page: PageSpec): Promise<void> {
    if (!page.initial) return;
    setupMark('pageSetupStarted', page.id, true);
    setupMark('pageSetupDone', page.id, false);
    await ws.chart.ready();
    if (page.initial.noVolume) for (const h of ws.chart.indicators()) if (h.nativeType === 'volume') h.remove();
    await addMissing(ws, page);
}

/** On a page opened before: finish a setup that was cut short. */
export async function resumeSetup(ws: VelaWorkspace, page: PageSpec): Promise<void> {
    if (!page.initial || !setupMark('pageSetupStarted', page.id) || setupMark('pageSetupDone', page.id)) return;
    await ws.chart.ready();
    // Saved scripts are restored a moment after the chart is ready.
    await new Promise((resolve) => setTimeout(resolve, 4000));
    await addMissing(ws, page);
}

/** Indicators a page shipped with and no longer has, by title: removed once from a page that
 *  was already opened (the user can add them back from «Mis indicadores»). */
const RETIRED: Record<string, readonly string[]> = {
    'ciclo-minero': ['Ingreso de los mineros (múltiplo de Puell)'],
};

export async function retireOldScripts(ws: VelaWorkspace, page: PageSpec): Promise<void> {
    const titles = RETIRED[page.id];
    if (!titles) return;
    const done = new Set(load<string[]>('pageRetired', []));
    const pending = titles.filter((t) => !done.has(`${page.id}:${t}`));
    if (!pending.length) return;
    await ws.chart.ready();
    // Saved scripts are restored a moment after the chart is ready.
    await new Promise((resolve) => setTimeout(resolve, 4000));
    let removed = false;
    for (const handle of appScripts(ws.chart)) {
        if (pending.includes(parseMeta(handle.source!).title)) {
            handle.remove();
            removed = true;
        }
    }
    for (const t of pending) done.add(`${page.id}:${t}`);
    save('pageRetired', [...done]);
    if (removed) persistSoon(ws.context());
}

function pagesDialog(ctx: WidgetContext): void {
    const here = currentPage();
    const list = h('div.oc-pages');
    for (const page of PAGES) {
        const item = h(
            'a.oc-page-item',
            { href: urlOf(page), 'aria-current': page === here ? 'page' : undefined },
            h('b', { text: page.title }),
            h('small', { text: page.description }),
        );
        list.append(item);
    }
    // The reading guide (public/guia.html): a plain page, no chart, readable on a phone.
    list.append(
        h(
            'a.oc-page-item.oc-page-guide',
            { href: `${import.meta.env.BASE_URL}guia.html` },
            h('b', { text: 'Cómo se leen (guía)' }),
            h('small', { text: 'Qué mide cada indicador, cómo leerlo, un ejemplo con datos reales y sus límites.' }),
        ),
    );
    list.append(
        h(
            'a.oc-page-item.oc-page-guide',
            { href: `${import.meta.env.BASE_URL}bienvenida.html` },
            h('b', { text: 'Portada' }),
            h('small', { text: 'La presentación de Trading Graph para quien no lo conoce: para mostrarla o compartirla.' }),
        ),
    );
    list.append(h('p.oc-muted', { text: 'Cada página guarda su propia configuración: cambiar algo en una no toca las demás.' }));
    const dlg = new Dialog({ title: 'Páginas', content: list, host: ctx.host, closeOnBackdrop: true, onOpenChange: (o) => !o && setTimeout(() => dlg.destroy(), 300) });
    dlg.show();
}

export function registerPages(): void {
    const here = currentPage();
    registerWidgetAction({
        id: 'oc.pages',
        target: 'topbar',
        align: 'left',
        mobile: 'menu',
        order: -900,
        icon: 'oc-pages',
        label: here === MAIN ? 'Páginas' : `Página: ${here.title}`,
        run: (ctx) => pagesDialog(ctx),
    });
}
