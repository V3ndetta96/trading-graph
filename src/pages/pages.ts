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
import { addScript, appScripts, parseMeta, persistSoon } from '../pine/scripts';
import { MINING_PAGE_SCRIPTS } from './mining-scripts';
import { DERIV_PAGE_SCRIPTS } from './deriv-scripts';
import { DASHBOARD_PAGE_SCRIPTS } from './macro-scripts';
import { LIQ_ESTIMATED } from '../heatmaps/liquidations';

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
        initial: { symbol: 'BINANCE:BTCUSDT.P', timeframe: '240', logScale: false, scripts: DERIV_PAGE_SCRIPTS },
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
        initial: { symbol: 'BINANCE:BTCUSDT', timeframe: 'D', logScale: true, scripts: DASHBOARD_PAGE_SCRIPTS, native: [LIQ_ESTIMATED], noVolume: true },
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

async function addMissing(ws: VelaWorkspace, page: PageSpec): Promise<void> {
    const initial = page.initial!;
    const natives = new Set(ws.chart.indicators().map((h) => h.nativeType).filter(Boolean));
    for (const type of initial.native ?? []) if (!natives.has(type)) ws.context().addNativeIndicator(type);
    const titles = new Set(appScripts(ws.chart).map((h) => parseMeta(h.source!).title));
    for (const s of initial.scripts) {
        if (titles.has(parseMeta(s.source).title)) continue;
        const res = await addScript(ws.chart, s.source, { language: 'pine' });
        if (!res.ok) ws.toast(`No se pudo agregar un indicador de la página: ${res.error}`, 'error', 8000);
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
