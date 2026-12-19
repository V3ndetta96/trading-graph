// Watchlist side panel: lists, favorites, sorting, live price and 24 h change, click to chart.
import { registerSidePanel, type WidgetContext } from '@luxalgo/vela/plugin';
import { btn, confirmDialog, h, icon, promptDialog } from '../app/ui';
import { demand, normalizeSymbol, parseSymbol, quoteChanged, quotes, sourceChanged, sourceStates, type Quote } from '../market/feed';
import * as store from '../watchlist/store';
import { NUMBER_LOCALE, t as L } from '../app/i18n';

const STALE_MS = 90_000;

export function formatPrice(p: number): string {
    const abs = Math.abs(p);
    const digits = abs >= 1000 ? 2 : abs >= 1 ? 4 : abs >= 0.01 ? 6 : 8;
    return p.toLocaleString(NUMBER_LOCALE, { minimumFractionDigits: abs >= 1000 ? 2 : Math.min(2, digits), maximumFractionDigits: digits });
}

export function symbolParts(symbol: string): { name: string; venue: string } {
    const p = parseSymbol(symbol);
    const ticker = symbol.slice(symbol.indexOf(':') + 1);
    const label = store.labelOf(symbol);
    if (!p) return { name: ticker, venue: '' };
    switch (p.source) {
        case 'binance':
            return { name: ticker, venue: 'Binance' };
        case 'binance-futures':
            return { name: ticker.replace(/\.P$/i, ''), venue: 'Binance Perp' };
        case 'coinbase':
            return { name: ticker, venue: 'Coinbase' };
        default:
            return p.dex ? { name: label ?? ticker.split(':')[1] ?? ticker, venue: `Hyperliquid HIP-3 · ${ticker}` } : { name: ticker, venue: 'Hyperliquid Perp' };
    }
}

interface Suggestion {
    symbol: string;
    text: string;
}

let index: Suggestion[] | null = null;
function symbolIndex(ctx: WidgetContext): Suggestion[] {
    if (index && index.length) return index;
    const out: Suggestion[] = [];
    for (const [provider, prefix] of [['binance', 'BINANCE'], ['coinbase', 'COINBASE'], ['hyperliquid', 'HYPERLIQUID']] as const) {
        for (const d of ctx.chart.data.symbols(provider)) out.push({ symbol: `${prefix}:${d.ticker}`, text: `${d.ticker} ${d.description ?? ''} ${prefix}`.toLowerCase() });
    }
    index = out;
    return out;
}

export function registerWatchlistPanel(): void {
    // Keep the feed subscribed to every list from the start (alerts may also rely on it).
    const sync = (): void => demand('watchlist', store.allSymbols());
    store.watchChanged.on(sync);
    sync();

    registerSidePanel({
        id: 'oc.watchlist',
        title: L('Lista de seguimiento', 'Watchlist'),
        icon: 'oc-watchlist',
        order: 10,
        width: 320,
        resizable: true,
        minWidth: 260,
        maxWidth: 560,
        mount(ctx, body, header) {
            body.classList.add('oc-panel', 'oc-watch');
            const listSel = h('select.oc-select.oc-panel-head-select', { 'aria-label': L('Lista', 'List'), 'data-testid': 'watch-list-select' });
            listSel.addEventListener('change', () => store.setActive(listSel.value));
            header.slot.append(listSel);

            const addInput = h('input.oc-input', { type: 'search', placeholder: L('Agregar símbolo (BTC, ETH, GOLD…)', 'Add symbol (BTC, ETH, GOLD…)'), 'aria-label': L('Agregar símbolo', 'Add symbol'), 'data-testid': 'watch-add' });
            const suggest = h('div.oc-suggest', { role: 'listbox' });
            const sortSel = h('select.oc-select', { 'aria-label': 'Ordenar' });
            for (const [v, t] of [['manual', L('Orden manual', 'Manual order')], ['name', L('Nombre', 'Name')], ['change', L('% cambio', '% change')], ['price', L('Precio', 'Price')]] as const) sortSel.append(h('option', { value: v, text: t }));
            sortSel.addEventListener('change', () => store.setSort(sortSel.value as store.SortMode));

            const tools = h(
                'div.oc-panel-tools',
                {},
                h('div.oc-row.oc-suggest-wrap', {}, addInput, suggest),
                h(
                    'div.oc-row',
                    {},
                    sortSel,
                    btn(L('Nueva lista', 'New list'), { icon: 'oc-plus', onClick: async () => {
                        const name = await promptDialog(ctx.host, L('Nueva lista', 'New list'), L('Nombre de la lista', 'List name'), L('Mi lista', 'My list'));
                        if (name) store.createList(name);
                    } }),
                    btn(L('Renombrar lista', 'Rename list'), { icon: 'oc-edit', onClick: async () => {
                        const name = await promptDialog(ctx.host, L('Renombrar lista', 'Rename list'), L('Nombre', 'Name'), store.activeList().name);
                        if (name) store.renameList(store.activeList().id, name);
                    } }),
                    btn(L('Eliminar lista', 'Delete list'), { icon: 'oc-trash', onClick: async () => {
                        if (store.lists().length <= 1) return ctx.toast(L('Debe quedar al menos una lista', 'At least one list must remain'), 'info');
                        if (await confirmDialog(ctx.host, L('Eliminar lista', 'Delete list'), L(`¿Eliminar la lista «${store.activeList().name}»?`, `Delete the list “${store.activeList().name}”?`), L('Eliminar', 'Delete'), true)) store.deleteList(store.activeList().id);
                    } }),
                ),
            );
            const head = h('div.oc-watch-head', {}, h('span', { text: L('Símbolo', 'Symbol') }), h('span', { text: L('Último', 'Last') }), h('span', { text: '24 h' }));
            const rows = h('div.oc-list.oc-watch-rows', { 'data-testid': 'watch-rows' });
            const foot = h('div.oc-watch-foot');
            body.append(tools, head, rows, foot);

            const rowEls = new Map<string, { price: HTMLElement; chg: HTMLElement; dot: HTMLElement }>();

            const pickSuggestion = (symbol: string): void => {
                if (store.addSymbol(symbol)) ctx.toast(L(`Agregado ${symbol}`, `Added ${symbol}`), 'success');
                addInput.value = '';
                suggest.replaceChildren();
            };
            addInput.addEventListener('input', () => {
                const q = addInput.value.trim().toLowerCase();
                suggest.replaceChildren();
                if (q.length < 2) return;
                const found = symbolIndex(ctx)
                    .filter((s) => s.text.includes(q))
                    .sort((a, b) => Number(!a.text.startsWith(q)) - Number(!b.text.startsWith(q)) || a.text.length - b.text.length)
                    .slice(0, 30);
                for (const s of found) {
                    const parts = symbolParts(s.symbol);
                    const item = h('button.oc-suggest-item', { type: 'button', role: 'option' }, h('b', { text: parts.name }), h('span.oc-muted', { text: parts.venue }));
                    item.onclick = () => pickSuggestion(s.symbol);
                    suggest.append(item);
                }
            });
            addInput.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    const first = suggest.querySelector<HTMLButtonElement>('.oc-suggest-item');
                    if (first) first.click();
                    else if (/^[A-Za-z]+:.+/.test(addInput.value.trim())) pickSuggestion(normalizeSymbol(addInput.value));
                } else if (e.key === 'Escape') suggest.replaceChildren();
            });

            const paintQuote = (sym: string, q: Quote | undefined): void => {
                const el = rowEls.get(sym);
                if (!el) return;
                if (!q) {
                    el.price.textContent = '—';
                    el.chg.textContent = '';
                    el.dot.className = 'oc-dot';
                    el.dot.title = L('Sin datos todavía', 'No data yet');
                    return;
                }
                const prev = Number(el.price.dataset.v);
                el.price.textContent = formatPrice(q.price);
                el.price.dataset.v = String(q.price);
                if (Number.isFinite(prev) && prev !== q.price) {
                    el.price.classList.remove('tick-up', 'tick-down');
                    void el.price.offsetWidth;
                    el.price.classList.add(q.price > prev ? 'tick-up' : 'tick-down');
                }
                el.chg.textContent = q.changePct === null ? '' : `${q.changePct >= 0 ? '+' : ''}${q.changePct.toLocaleString(NUMBER_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} %`;
                el.chg.className = 'oc-chg ' + (q.changePct === null ? '' : q.changePct >= 0 ? 'up' : 'down');
                const stale = Date.now() - q.time > STALE_MS;
                el.dot.className = 'oc-dot ' + (stale ? 'stale' : 'live');
                el.dot.title = stale ? L('Dato retrasado (sin actualización reciente)', 'Delayed (no recent update)') : L('En vivo', 'Live');
            };

            const paint = (): void => {
                listSel.replaceChildren(...store.lists().map((l) => h('option', { value: l.id, text: `${l.name} (${l.symbols.length})`, selected: l.id === store.activeList().id })));
                sortSel.value = store.sortMode();
                const favs = store.favorites();
                const list = store.activeList();
                const symbols = [...list.symbols];
                const mode = store.sortMode();
                if (mode !== 'manual') {
                    symbols.sort((a, b) => {
                        if (mode === 'name') return symbolParts(a).name.localeCompare(symbolParts(b).name);
                        const qa = quotes.get(a);
                        const qb = quotes.get(b);
                        if (mode === 'change') return (qb?.changePct ?? -Infinity) - (qa?.changePct ?? -Infinity);
                        return (qb?.price ?? -Infinity) - (qa?.price ?? -Infinity);
                    });
                }
                rowEls.clear();
                rows.replaceChildren();
                const current = normalizeSymbol(ctx.symbol);
                if (!symbols.length) rows.append(h('div.oc-empty', { text: L('Lista vacía. Agrega símbolos con el buscador.', 'Empty list. Add symbols with the search box.') }));
                for (const sym of symbols) {
                    const parts = symbolParts(sym);
                    const price = h('span.oc-price', { text: '—' });
                    const chg = h('span.oc-chg');
                    const dot = h('span.oc-dot');
                    const fav = favs.has(sym);
                    const star = btn(fav ? L('Quitar de favoritos', 'Remove from favorites') : L('Favorito', 'Favorite'), { icon: fav ? 'oc-star-fill' : 'oc-star', cls: 'oc-star' + (fav ? ' on' : '') });
                    star.onclick = (e) => {
                        e.stopPropagation();
                        store.toggleFavorite(sym);
                    };
                    const actions = h(
                        'span.oc-row-actions',
                        {},
                        mode === 'manual' ? btn(L('Subir', 'Move up'), { text: '↑', onClick: (e) => (e.stopPropagation(), store.moveSymbol(sym, -1)) }) : null,
                        mode === 'manual' ? btn(L('Bajar', 'Move down'), { text: '↓', onClick: (e) => (e.stopPropagation(), store.moveSymbol(sym, 1)) }) : null,
                        btn(L('Quitar de la lista', 'Remove from list'), { icon: 'oc-trash', onClick: (e) => (e.stopPropagation(), store.removeSymbol(sym)) }),
                    );
                    const row = h(
                        'div.oc-watch-row',
                        { role: 'button', tabindex: 0, 'data-testid': 'watch-row', 'data-symbol': sym, title: L(`Abrir ${sym} en el gráfico`, `Open ${sym} on the chart`) },
                        h('span.oc-watch-sym', {}, star, dot, h('span.oc-watch-name', {}, h('b', { text: parts.name }), h('small', { text: parts.venue }))),
                        price,
                        chg,
                        actions,
                    );
                    if (normalizeSymbol(sym) === current) row.classList.add('active');
                    row.onclick = () => ctx.setSymbol(sym);
                    row.onkeydown = (e) => {
                        if (e.key === 'Enter') ctx.setSymbol(sym);
                    };
                    rows.append(row);
                    rowEls.set(sym, { price, chg, dot });
                    paintQuote(sym, quotes.get(sym));
                }
                paintFoot();
            };

            const paintFoot = (): void => {
                const st = sourceStates();
                const label: Record<string, string> = { live: 'en vivo', connecting: 'conectando', error: 'reconectando', idle: 'inactivo' };
                foot.replaceChildren(
                    h(
                        'div.oc-sources',
                        {},
                        ...(['binance', 'binance-futures', 'coinbase', 'hyperliquid'] as const).map((id) =>
                            h(`span.oc-src.${st[id]}`, { title: `${id}: ${label[st[id]]}` }, h('span.oc-dot'), h('span', { text: { binance: 'Binance', 'binance-futures': 'Binance Perp', coinbase: 'Coinbase', hyperliquid: 'Hyperliquid' }[id] })),
                        ),
                    ),
                );
                if (store.activeList().symbols.some((s) => s.startsWith('HYPERLIQUID:xyz:'))) {
                    foot.append(h('div.oc-note', {}, icon('oc-alert'), h('span', { text: L('HIP-3: contratos perpetuos de Hyperliquid que siguen al activo; no son la cotización oficial del índice, acción o materia prima.', 'HIP-3: Hyperliquid perpetual contracts that track the asset; they are not the official quote of the index, stock or commodity.') })));
                }
            };

            const offQuote = quoteChanged.on((q) => paintQuote(q.symbol, q));
            const offWatch = store.watchChanged.on(paint);
            const offSrc = sourceChanged.on(paintFoot);
            const staleTimer = window.setInterval(() => {
                for (const sym of rowEls.keys()) paintQuote(sym, quotes.get(sym));
            }, 15_000);
            let offMarket: (() => void) | null = null;
            paint();
            return {
                onChart(chart) {
                    offMarket?.();
                    offMarket = chart.on('market:changed', () => paint());
                    paint();
                },
                onOpen: paint,
                destroy() {
                    offQuote();
                    offWatch();
                    offSrc();
                    offMarket?.();
                    window.clearInterval(staleTimer);
                },
            };
        },
    });
}
