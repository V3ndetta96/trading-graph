// Price alerts (crossing / above / below a level) evaluated locally on the live quotes, with
// desktop notifications, a sound and an in-app log; indicator alerts (alertcondition/alert)
// raised by the chart's scripts are forwarded to the same notifications. Alerts only run while
// the app is open: there is no server.
import { registerSidePanel, registerWidgetAction, type WidgetContext } from '@luxalgo/vela/plugin';
import { Emitter, load, save, uid } from '../app/storage';
import { btn, fmtDate, h, icon } from '../app/ui';
import { demand, normalizeSymbol, quoteChanged, quotes } from '../market/feed';
import { formatPrice, symbolParts } from '../watchlist/panel';
import { t } from '../app/i18n';

export type Condition = 'cross' | 'crossUp' | 'crossDown' | 'above' | 'below';
const CONDITION_LABEL: Record<Condition, string> = {
    cross: t('Cruza', 'Crosses'),
    crossUp: t('Cruza hacia arriba', 'Crosses up'),
    crossDown: t('Cruza hacia abajo', 'Crosses down'),
    above: t('Mayor que', 'Greater than'),
    below: t('Menor que', 'Less than'),
};

export interface PriceAlert {
    id: string;
    symbol: string;
    condition: Condition;
    level: number;
    once: boolean;
    active: boolean;
    createdAt: number;
    triggeredAt?: number;
    note?: string;
}

interface LogEntry {
    time: number;
    text: string;
}

const alertsChanged = new Emitter<void>();
let alerts: PriceAlert[] = load<PriceAlert[]>('alerts', []).filter((a) => a && typeof a.level === 'number' && typeof a.symbol === 'string');
let logEntries: LogEntry[] = load<LogEntry[]>('alertLog', []);
const lastPrice = new Map<string, number>(); // alert id → last evaluated price
const armed = new Map<string, boolean>(); // above/below repeat hysteresis

function commit(): void {
    save('alerts', alerts);
    demand('alerts', alerts.filter((a) => a.active).map((a) => a.symbol));
    alertsChanged.emit();
}

export const exportAlerts = (): PriceAlert[] => alerts.map((a) => ({ ...a }));
export function importAlerts(raw: unknown): number {
    if (!Array.isArray(raw)) return 0;
    alerts = raw.filter((a: PriceAlert) => a && typeof a.level === 'number' && typeof a.symbol === 'string');
    commit();
    return alerts.length;
}

export function createAlert(symbol: string, condition: Condition, level: number, once = true, note?: string): PriceAlert {
    const a: PriceAlert = { id: uid('a'), symbol: normalizeSymbol(symbol), condition, level, once, active: true, createdAt: Date.now(), note };
    alerts.unshift(a);
    commit();
    void ensurePermission();
    return a;
}

async function ensurePermission(): Promise<void> {
    if ('Notification' in window && Notification.permission === 'default') {
        try {
            await Notification.requestPermission();
        } catch {
            /* user dismissed */
        }
    }
}

let audio: AudioContext | null = null;
function beep(): void {
    try {
        audio ??= new AudioContext();
        const o = audio.createOscillator();
        const g = audio.createGain();
        o.type = 'sine';
        o.frequency.value = 880;
        g.gain.setValueAtTime(0.0001, audio.currentTime);
        g.gain.exponentialRampToValueAtTime(0.2, audio.currentTime + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.5);
        o.connect(g).connect(audio.destination);
        o.start();
        o.stop(audio.currentTime + 0.55);
    } catch {
        /* audio not available */
    }
}

let toastFn: ((m: string, k?: 'info' | 'success' | 'error') => void) | null = null;

function notify(title: string, body: string): void {
    logEntries.unshift({ time: Date.now(), text: `${title} — ${body}` });
    logEntries = logEntries.slice(0, 100);
    save('alertLog', logEntries);
    alertsChanged.emit();
    toastFn?.(`🔔 ${title}: ${body}`, 'info');
    beep();
    if ('Notification' in window && Notification.permission === 'granted') {
        try {
            new Notification(title, { body, tag: `oc-${title}`, silent: false });
        } catch {
            /* some platforms only allow notifications from a service worker */
        }
    }
}

function evaluate(symbol: string, price: number): void {
    for (const a of alerts) {
        if (!a.active || a.symbol !== symbol) continue;
        const prev = lastPrice.get(a.id);
        lastPrice.set(a.id, price);
        let hit = false;
        switch (a.condition) {
            case 'crossUp':
                hit = prev !== undefined && prev < a.level && price >= a.level;
                break;
            case 'crossDown':
                hit = prev !== undefined && prev > a.level && price <= a.level;
                break;
            case 'cross':
                hit = prev !== undefined && ((prev < a.level && price >= a.level) || (prev > a.level && price <= a.level));
                break;
            case 'above':
            case 'below': {
                const cond = a.condition === 'above' ? price > a.level : price < a.level;
                const wasArmed = armed.get(a.id) ?? true;
                hit = cond && wasArmed;
                armed.set(a.id, !cond); // re-arms once the price is back on the other side
                break;
            }
        }
        if (!hit) continue;
        a.triggeredAt = Date.now();
        if (a.once) a.active = false;
        const parts = symbolParts(a.symbol);
        notify(`${parts.name} ${CONDITION_LABEL[a.condition].toLowerCase()} ${formatPrice(a.level)}`, `${t('Precio', 'Price')}: ${formatPrice(price)}${a.note ? ` · ${a.note}` : ''}`);
        commit();
    }
}

export function registerAlerts(): void {
    quoteChanged.on((q) => evaluate(q.symbol, q.price));
    commit();

    // Right-click on the price pane → alert at that price.
    registerWidgetAction({
        id: 'oc.alert-here',
        target: 'context:body',
        icon: 'oc-alert',
        label: t('Crear alerta de precio aquí', 'Create price alert here'),
        order: -50,
        when: (ctx) => ctx.pointer?.paneKind === 'price' && typeof ctx.pointer.price === 'number',
        run: (ctx) => {
            const price = ctx.pointer?.price;
            if (typeof price !== 'number') return;
            const sym = normalizeSymbol(ctx.symbol);
            const level = Number(price.toPrecision(8));
            createAlert(sym, 'cross', level, true);
            ctx.toast(t(`Alerta creada: ${symbolParts(sym).name} cruza ${formatPrice(level)}`, `Alert created: ${symbolParts(sym).name} crosses ${formatPrice(level)}`), 'success');
        },
    });

    registerSidePanel({
        id: 'oc.alerts',
        title: t('Alertas de precio', 'Price alerts'),
        icon: 'oc-alert',
        order: 20,
        width: 330,
        resizable: true,
        minWidth: 280,
        maxWidth: 560,
        mount(ctx, body) {
            toastFn = (m, k) => ctx.toast(m, k);
            body.classList.add('oc-panel');

            const symInput = h('input.oc-input', { type: 'text', 'aria-label': t('Símbolo', 'Symbol'), 'data-testid': 'alert-symbol' });
            const condSel = h('select.oc-select', { 'aria-label': t('Condición', 'Condition'), 'data-testid': 'alert-condition' });
            for (const [k, v] of Object.entries(CONDITION_LABEL)) condSel.append(h('option', { value: k, text: v }));
            const levelInput = h('input.oc-input', { type: 'number', step: 'any', 'aria-label': t('Precio', 'Price'), 'data-testid': 'alert-level' });
            const freqSel = h('select.oc-select', { 'aria-label': t('Frecuencia', 'Frequency') }, h('option', { value: 'once', text: t('Solo una vez', 'Only once') }), h('option', { value: 'repeat', text: t('Cada vez', 'Every time') }));
            const noteInput = h('input.oc-input', { type: 'text', placeholder: t('Nota (opcional)', 'Note (optional)'), 'aria-label': t('Nota', 'Note') });
            const indToggle = h('input', { type: 'checkbox', 'aria-label': t('Notificar alertas de indicadores', 'Notify indicator alerts') });
            indToggle.checked = load<boolean>('notifyIndicatorAlerts', true);
            indToggle.addEventListener('change', () => save('notifyIndicatorAlerts', indToggle.checked));

            const fill = (): void => {
                symInput.value = normalizeSymbol(ctx.symbol);
                const q = quotes.get(symInput.value);
                if (q && !levelInput.value) levelInput.value = String(Number(q.price.toPrecision(8)));
            };
            const create = btn(t('Crear alerta', 'Create alert'), { icon: 'oc-plus', text: t('Crear alerta', 'Create alert'), cls: 'oc-btn-primary', testid: 'alert-create', onClick: () => {
                const level = Number(levelInput.value);
                const sym = symInput.value.trim();
                if (!/^[A-Za-z]+:.+/.test(sym)) return ctx.toast(t('Símbolo inválido (formato PROVEEDOR:TICKER)', 'Invalid symbol (format PROVIDER:TICKER)'), 'error');
                if (!Number.isFinite(level) || level <= 0) return ctx.toast(t('Precio inválido', 'Invalid price'), 'error');
                createAlert(sym, condSel.value as Condition, level, freqSel.value === 'once', noteInput.value.trim() || undefined);
                levelInput.value = '';
                noteInput.value = '';
                ctx.toast(t('Alerta creada', 'Alert created'), 'success');
            } });
            const permBtn = btn(t('Permitir notificaciones del sistema', 'Allow system notifications'), { text: t('Permitir notificaciones', 'Allow notifications'), onClick: () => void ensurePermission().then(paint) });

            const form = h(
                'div.oc-panel-tools',
                {},
                h('label.oc-field', {}, h('span', { text: t('Símbolo', 'Symbol') }), symInput),
                h('div.oc-row', {}, condSel, levelInput),
                h('div.oc-row', {}, freqSel, noteInput),
                h('div.oc-row', {}, create, btn(t('Usar símbolo y precio del gráfico', 'Use the chart symbol and price'), { text: t('Del gráfico', 'From chart'), onClick: () => {
                    levelInput.value = '';
                    fill();
                } })),
            );
            const list = h('div.oc-list', { 'data-testid': 'alert-list' });
            const logEl = h('div.oc-alert-log');
            const info = h('div.oc-note', {}, icon('oc-alert'), h('span', { text: t('Las alertas se evalúan en este navegador: solo funcionan mientras Trading Graph esté abierto. También puedes crear una alerta con clic derecho sobre el gráfico.', 'Alerts are checked in this browser: they only work while Trading Graph is open. You can also create an alert by right-clicking the chart.') }));
            const indRow = h('label.oc-check', {}, indToggle, h('span', { text: t('Notificar también las alertas de los indicadores (alertcondition / alert)', 'Also notify indicator alerts (alertcondition / alert)') }));
            body.append(form, info, h('h4.oc-sub', { text: t('Alertas', 'Alerts') }), list, indRow, h('h4.oc-sub', { text: t('Historial', 'History') }), logEl, h('div.oc-row', {}, permBtn));

            function paint(): void {
                permBtn.style.display = 'Notification' in window && Notification.permission !== 'granted' ? '' : 'none';
                list.replaceChildren();
                if (!alerts.length) list.append(h('div.oc-empty', { text: t('No hay alertas.', 'No alerts.') }));
                for (const a of alerts) {
                    const parts = symbolParts(a.symbol);
                    const q = quotes.get(a.symbol);
                    const row = h(
                        `div.oc-alert-row${a.active ? '' : '.off'}`,
                        { 'data-testid': 'alert-row' },
                        h('div', {}, h('b', { text: parts.name }), h('span.oc-muted', { text: ` ${parts.venue}` })),
                        h('div', { text: `${CONDITION_LABEL[a.condition]} ${formatPrice(a.level)} · ${a.once ? t('una vez', 'once') : t('cada vez', 'every time')}${a.note ? ` · ${a.note}` : ''}` }),
                        h('div.oc-muted', { text: `${a.active ? t('Activa', 'Active') : t('Inactiva', 'Inactive')}${q ? ` · ${t('último', 'last')} ${formatPrice(q.price)}` : ''}${a.triggeredAt ? ` · ${t('disparada', 'triggered')} ${fmtDate(a.triggeredAt)}` : ''}` }),
                        h(
                            'div.oc-row-actions.show',
                            {},
                            btn(a.active ? t('Pausar', 'Pause') : t('Reactivar', 'Resume'), { text: a.active ? t('Pausar', 'Pause') : t('Reactivar', 'Resume'), onClick: () => {
                                a.active = !a.active;
                                lastPrice.delete(a.id);
                                armed.delete(a.id);
                                commit();
                            } }),
                            btn(t('Abrir en el gráfico', 'Open on the chart'), { text: t('Ver', 'View'), onClick: () => ctx.setSymbol(a.symbol) }),
                            btn(t('Eliminar alerta', 'Delete alert'), { icon: 'oc-trash', onClick: () => {
                                alerts = alerts.filter((x) => x.id !== a.id);
                                commit();
                            } }),
                        ),
                    );
                    list.append(row);
                }
                logEl.replaceChildren(...(logEntries.length ? logEntries.slice(0, 30).map((l) => h('div.oc-log', {}, h('span.oc-log-time', { text: fmtDate(l.time) }), h('span', { text: l.text }))) : [h('div.oc-empty', { text: t('Sin alertas disparadas.', 'No alerts triggered.') })]));
            }

            const off = alertsChanged.on(paint);
            fill();
            paint();
            return {
                onChart(chart) {
                    listenIndicatorAlerts(chart);
                    fill();
                },
                onOpen() {
                    fill();
                    paint();
                },
                destroy() {
                    off();
                },
            };
        },
    });
}

// Indicator alerts (alertcondition / alert) go to the notifications from the start, not only
// once the alerts panel has been opened: the «Tablero» page relies on them.
interface AlertSource {
    on(event: 'alert', handler: (al: { indicator?: string; title?: string; message: string }) => void): () => void;
}
let alertChart: AlertSource | null = null;
let offIndicatorAlerts: (() => void) | null = null;
export function listenIndicatorAlerts(chart: AlertSource): void {
    if (chart === alertChart) return;
    offIndicatorAlerts?.();
    alertChart = chart;
    offIndicatorAlerts = chart.on('alert', (al) => {
        if (!load<boolean>('notifyIndicatorAlerts', true)) return;
        notify(`${al.indicator ?? t('Indicador', 'Indicator')}: ${al.title ?? t('alerta', 'alert')}`, al.message);
    });
}

/** Make the toast available before the alerts panel is first opened. */
export function bindAlertToasts(ctx: WidgetContext): void {
    toastFn = (m, k) => ctx.toast(m, k);
}
