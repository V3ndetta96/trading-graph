// Exchange chips in Vela's symbol search: «Todos · Binance · Coinbase · Hyperliquid».
// Vela lists results grouped by provider, Binance first, so a search like «BTC» shows ~50
// Binance rows before the first Coinbase or Hyperliquid one and the other exchanges look
// missing. Its search already narrows to one venue when the query starts with the exchange
// («coinbase btc», «HYPERLIQUID:HYPE»); the chips just write that prefix for you.
// Works on every symbol-search dialog (main symbol and «Comparar símbolo»).
import { t } from '../app/i18n';

const EXCHANGES = [
    { id: '', label: t('Todos', 'All') },
    { id: 'BINANCE', label: 'Binance' },
    { id: 'COINBASE', label: 'Coinbase' },
    { id: 'HYPERLIQUID', label: 'Hyperliquid' },
] as const;

const PREFIX = /^\s*(binance|coinbase|hyperliquid)(?::|\s+|$)/i;

const currentExchange = (value: string): string => PREFIX.exec(value)?.[1]?.toUpperCase() ?? '';
const stripExchange = (value: string): string => value.replace(PREFIX, '').trimStart();

function setQuery(input: HTMLInputElement, value: string): void {
    // Through the native setter so the search's own input listener sees a real change.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
}

function decorate(searchRow: HTMLElement): void {
    if (searchRow.nextElementSibling?.classList.contains('oc-ex-chips')) return;
    const input = searchRow.querySelector('input');
    if (!input) return;
    const bar = document.createElement('div');
    bar.className = 'oc-ex-chips';
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', 'Exchange');
    const chips = EXCHANGES.map(({ id, label }) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'oc-ex-chip';
        b.textContent = label;
        b.dataset.exchange = id;
        b.addEventListener('click', () => {
            const rest = stripExchange(input.value);
            setQuery(input, id ? `${id}:${rest}` : rest);
            input.focus();
            paint();
        });
        return b;
    });
    const paint = (): void => {
        const ex = currentExchange(input.value);
        for (const c of chips) c.setAttribute('aria-pressed', String(c.dataset.exchange === ex));
    };
    input.addEventListener('input', paint);
    bar.append(...chips);
    searchRow.after(bar);
    paint();
}

export function registerExchangeFilter(): void {
    const rows = document.getElementsByClassName('vela-sp-searchrow'); // live: dialogs come and go
    let queued = false;
    const pass = (): void => {
        queued = false;
        for (const row of Array.from(rows)) decorate(row as HTMLElement);
    };
    new MutationObserver(() => {
        if (queued) return;
        queued = true;
        window.setTimeout(pass, 30); // a timer, not requestAnimationFrame: that one pauses in hidden pages
    }).observe(document.body, { childList: true, subtree: true });
}
