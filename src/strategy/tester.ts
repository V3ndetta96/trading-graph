// Strategy Tester panel. Every number comes from the engine (PineTS strategy runtime via
// vela-pinets: `ScriptRun.strategy` and `run.trades()`); nothing is re-simulated here. The
// equity curve is the running sum of the engine's closed-trade P&L.
import type { IndicatorHandle, InputValue, ScriptRun, StrategyTrade, Vela } from '@luxalgo/vela';
import { registerSidePanel } from '@luxalgo/vela/plugin';
import { h } from '../app/ui';
import { parseMeta } from '../pine/scripts';
import { DATE_LOCALE, NUMBER_LOCALE, t as L } from '../app/i18n';

const money = (v: number): string => v.toLocaleString(NUMBER_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (v: number): string => `${v.toLocaleString(NUMBER_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} %`;
const ratio = (v: number): string => v.toLocaleString(NUMBER_LOCALE, { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const when = (t: number): string => new Date(t).toLocaleString(DATE_LOCALE, { dateStyle: 'short', timeStyle: 'short' });

const PROP_KEYS = /^(initial_capital|commission_type|commission_value|default_qty_type|default_qty_value|slippage|pyramiding)$/;
const PROP_LABELS: Record<string, string> = {
    initial_capital: L('Capital inicial', 'Initial capital'),
    commission_type: L('Tipo de comisión', 'Commission type'),
    commission_value: L('Valor de comisión', 'Commission value'),
    default_qty_type: L('Tipo de tamaño de orden', 'Order size type'),
    default_qty_value: L('Tamaño de orden', 'Order size'),
    slippage: 'Deslizamiento (ticks)',
    pyramiding: L('Piramidación (entradas máx.)', 'Pyramiding (max entries)'),
};

function equitySvg(initial: number, trades: readonly StrategyTrade[]): SVGSVGElement | HTMLElement {
    const closed = trades.filter((t) => !t.open && t.exit && typeof t.pnl === 'number').sort((a, b) => a.exit!.time - b.exit!.time);
    if (closed.length < 2) return h('div.oc-empty', { text: L('La curva de capital aparece con 2 o más operaciones cerradas.', 'The equity curve appears with 2 or more closed trades.') });
    const pts = [initial];
    for (const t of closed) pts.push(pts[pts.length - 1]! + t.pnl!);
    const W = 300;
    const H = 90;
    const min = Math.min(...pts);
    const max = Math.max(...pts);
    const span = max - min || 1;
    const xy = pts.map((v, i) => `${((i / (pts.length - 1)) * W).toFixed(1)},${(H - ((v - min) / span) * (H - 6) - 3).toFixed(1)}`);
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('class', 'oc-equity');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', L('Curva de capital', 'Equity curve'));
    const base = document.createElementNS(ns, 'line');
    const y0 = (H - ((initial - min) / span) * (H - 6) - 3).toFixed(1);
    base.setAttribute('x1', '0');
    base.setAttribute('x2', String(W));
    base.setAttribute('y1', y0);
    base.setAttribute('y2', y0);
    base.setAttribute('class', 'oc-equity-base');
    const area = document.createElementNS(ns, 'polygon');
    area.setAttribute('points', `0,${H} ${xy.join(' ')} ${W},${H}`);
    area.setAttribute('class', 'oc-equity-area');
    const line = document.createElementNS(ns, 'polyline');
    line.setAttribute('points', xy.join(' '));
    line.setAttribute('class', pts[pts.length - 1]! >= initial ? 'oc-equity-line up' : 'oc-equity-line down');
    svg.append(area, base, line);
    return svg;
}

function propEditor(handle: IndicatorHandle): HTMLElement | null {
    const schema = handle.props.filter((p) => PROP_KEYS.test(p.key));
    if (!schema.length) return null;
    const values = handle.propValues();
    const box = h('div.oc-props');
    for (const p of schema) {
        const current = (values[p.key] ?? p.defval) as InputValue;
        let input: HTMLInputElement | HTMLSelectElement;
        if (Array.isArray(p.options) && p.options.length) {
            input = h('select.oc-select', { 'aria-label': p.title ?? p.key });
            for (const o of p.options as InputValue[]) input.append(h('option', { value: String(o), text: String(o), selected: String(o) === String(current) }));
        } else {
            input = h('input.oc-input', { type: typeof current === 'number' ? 'number' : 'text', step: 'any', value: String(current ?? ''), 'aria-label': p.title ?? p.key });
        }
        input.addEventListener('change', () => {
            const raw = input.value;
            const v: InputValue = typeof p.defval === 'number' ? Number(raw) : raw;
            handle.setProps({ [p.key]: v });
        });
        box.append(h('label.oc-field', {}, h('span', { text: PROP_LABELS[p.key] ?? p.title ?? p.key }), input));
    }
    return box;
}

export function registerStrategyTester(): void {
    registerSidePanel({
        id: 'oc.tester',
        title: L('Probador de estrategias', 'Strategy tester'),
        icon: 'oc-tester',
        order: 40,
        width: 380,
        resizable: true,
        minWidth: 320,
        maxWidth: 900,
        maximizable: true,
        mount(_ctx, body) {
            body.classList.add('oc-panel', 'oc-tester');
            const content = h('div', { 'data-testid': 'tester' });
            body.append(content);
            let chart: Vela | null = null;
            let selected: string | null = null;
            const last = new Map<string, ScriptRun>();
            let offRun: (() => void) | null = null;
            let pending = 0;

            const strategies = (): IndicatorHandle[] => (chart ? chart.indicators().filter((i) => i.source && parseMeta(i.source).kind === 'strategy') : []);

            async function paint(): Promise<void> {
                const list = strategies();
                content.replaceChildren();
                if (!list.length) {
                    content.append(h('div.oc-empty', { text: L('No hay estrategias en el gráfico. Agrega una (por ejemplo «Estrategia de ejemplo · Cruce EMA» desde Indicadores → Ejemplos) para ver sus resultados.', 'There are no strategies on the chart. Add one (for example “Example strategy · EMA cross” from Indicators → Examples) to see its results.') }));
                    return;
                }
                if (!selected || !list.some((s) => s.id === selected)) selected = list[0]!.id;
                const sel = h('select.oc-select', { 'aria-label': 'Estrategia' });
                for (const s of list) sel.append(h('option', { value: s.id, text: parseMeta(s.source!).title, selected: s.id === selected }));
                sel.onchange = () => {
                    selected = sel.value;
                    void paint();
                };
                content.append(sel);
                const handle = list.find((s) => s.id === selected)!;
                const run = last.get(handle.id);
                const st = run?.strategy;
                if (!run || !st) {
                    content.append(h('div.oc-empty', { text: L('Esperando la ejecución de la estrategia…', 'Waiting for the strategy to run…') }));
                    return;
                }
                const trades = await run.trades();
                const closed = trades.filter((t) => !t.open);
                const total = st.wins + st.losses + st.even;
                const metrics: Array<[string, string, string?]> = [
                    [L('Beneficio neto', 'Net profit'), `${money(st.netPnl)} (${pct((st.netPnl / st.initialCapital) * 100)})`, st.netPnl >= 0 ? 'up' : 'down'],
                    [L('Operaciones cerradas', 'Closed trades'), String(total)],
                    [L('% ganadoras', '% profitable'), total ? pct((st.wins / total) * 100) : '—'],
                    [L('Factor de beneficio', 'Profit factor'), st.grossLoss !== 0 ? ratio(st.grossProfit / Math.abs(st.grossLoss)) : st.grossProfit > 0 ? '∞' : '—'],
                    [L('Drawdown máximo', 'Max drawdown'), money(st.maxDrawdown), 'down'],
                    [L('Ganancia bruta', 'Gross profit'), money(st.grossProfit), 'up'],
                    [L('Pérdida bruta', 'Gross loss'), money(st.grossLoss), 'down'],
                    [L('Capital inicial', 'Initial capital'), money(st.initialCapital)],
                    [L('Capital actual', 'Current equity'), money(st.equity)],
                    [L('P&L abierto', 'Open P&L'), money(st.openPnl), st.openPnl >= 0 ? 'up' : 'down'],
                    [L('Posición', 'Position'), st.position === 0 ? L('Sin posición', 'Flat') : `${st.position > 0 ? L('Larga', 'Long') : L('Corta', 'Short')} ${Math.abs(st.position)} @ ${money(st.avgPrice)}`],
                ];
                if (typeof st.sharpe === 'number') metrics.push(['Sharpe', ratio(st.sharpe)]);
                if (typeof st.sortino === 'number') metrics.push(['Sortino', ratio(st.sortino)]);
                if (typeof st.buyHoldPct === 'number') metrics.push([L('Comprar y mantener', 'Buy & hold'), pct(st.buyHoldPct)]);
                const commissions = closed.reduce((s, t) => s + (t.commission ?? 0), 0);
                if (closed.some((t) => typeof t.commission === 'number')) metrics.push([L('Comisiones pagadas', 'Commissions paid'), money(commissions)]);

                content.append(
                    h('div.oc-metrics', { 'data-testid': 'tester-metrics' }, ...metrics.map(([k, v, cls]) => h('div.oc-metric', {}, h('span', { text: k }), h(cls ? (`b.${cls}` as `b.${string}`) : 'b', { text: v })))),
                    h('h4.oc-sub', { text: L('Curva de capital', 'Equity curve') }),
                    equitySvg(st.initialCapital, trades),
                );
                const props = propEditor(handle);
                if (props) content.append(h('h4.oc-sub', { text: L('Configuración (capital, tamaño, comisión)', 'Settings (capital, size, commission)') }), props);
                const table = h('table.oc-trades', { 'data-testid': 'tester-trades' });
                table.append(h('tr', {}, ...['#', L('Lado', 'Side'), L('Entrada', 'Entry'), L('Salida', 'Exit'), L('Cant.', 'Qty'), 'P&L'].map((t) => h('th', { text: t }))));
                [...trades].reverse().slice(0, 300).forEach((t, i) => {
                    table.append(
                        h(
                            'tr',
                            {},
                            h('td', { text: String(trades.length - i) }),
                            h('td', { text: t.side === 'long' ? L('Largo', 'Long') : L('Corto', 'Short') }),
                            h('td', { text: `${when(t.entry.time)} @ ${money(t.entry.price)}` }),
                            h('td', { text: t.exit ? `${when(t.exit.time)} @ ${money(t.exit.price)}` : L('abierta', 'open') }),
                            h('td', { text: String(t.qty) }),
                            h(`td.${(t.pnl ?? 0) >= 0 ? 'up' : 'down'}`, { text: typeof t.pnl === 'number' ? money(t.pnl) : '—' }),
                        ),
                    );
                });
                content.append(h('h4.oc-sub', { text: `${L('Operaciones', 'Trades')} (${trades.length})` }), h('div.oc-table-wrap', {}, table));
                content.append(h('p.oc-muted', { text: L('Resultados calculados por el motor de estrategias de PineTS sobre las velas cargadas en el gráfico. Un backtest no garantiza resultados futuros.', 'Results computed by the PineTS strategy engine on the candles loaded in the chart. A backtest does not guarantee future results.') }));
            }

            const schedule = (): void => {
                window.clearTimeout(pending);
                pending = window.setTimeout(() => void paint(), 250);
            };

            return {
                onChart(c) {
                    offRun?.();
                    chart = c;
                    last.clear();
                    offRun = c.on('script:run', (run) => {
                        if (run.kind !== 'strategy') return;
                        last.set(run.id, run);
                        schedule();
                    });
                    schedule();
                },
                onOpen: schedule,
                destroy: () => offRun?.(),
            };
        },
    });
}
