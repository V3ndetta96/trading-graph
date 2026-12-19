import { bootNotice } from './app/boot';
import { VelaWorkspace } from '@luxalgo/vela/workspace';
import { BinanceProvider } from '@luxalgo/vela/providers/binance';
import { CoinbaseProvider } from '@luxalgo/vela/providers/coinbase';
import { HyperliquidProvider } from '@luxalgo/vela/providers/hyperliquid';
import { withThreeDay } from './market/three-day';
import { withFuturesStream } from './market/binance-futures';
import { MacroProvider } from './market/macro';
import { DerivProvider } from './market/derivatives';
import { registerLiquidationMaps, setLiquidityChart } from './heatmaps/liquidations';
import { APP_FORMATTERS } from './app/number-format';
import { registerHistoryAutoload } from './market/history';
import { registerLocale } from '@luxalgo/vela/plugin';
import es from '@luxalgo/vela/locales/es';
import { ES_EXTRA } from './app/locale-es-extra';
import { LANG } from './app/i18n';
import { PineWorkerEngine } from '@luxalgo/vela-pinets';
import { setWorkspace } from './app/app';
import { registerBackup } from './app/backup';
import { registerAppIcons } from './app/icons';
import { registerStatus } from './app/status';
import { registerMobileMenu } from './app/mobile-menu';
import { withParallelHistory } from './market/coinbase-fast';
import { withValidHistoryStart } from './market/hyperliquid-start';
import { registerExchangeFilter } from './market/exchange-filter';
import { currentPage, isFirstOpen, pageStorageKey, applyPageDepth, prefetchPage, registerPages, resumeSetup, retireOldScripts, setUpFirstOpen, upgradePageScripts } from './pages/pages';
import { THEME_IDS, registerThemeActions, registerThemes, themeMode } from './app/theme';
import { listenIndicatorAlerts, registerAlerts } from './alerts/alerts';
import { registerIndicatorPicker } from './indicators/picker';
import { registerEditor } from './pine/editor';
import { registerLibraryPanel } from './pine/library-panel';
import { createSandboxedWorker } from './pine/sandbox';
import { onRestoreNotice, registerScriptPersistence } from './pine/scripts';
import { registerReplay } from './replay/replay';
import { registerStrategyTester } from './strategy/tester';
import { registerWatchlistPanel } from './watchlist/panel';
import '@fontsource-variable/montserrat'; // brandbook typeface, bundled locally (OFL-1.1)
import './styles/app.css';

// Contributions register at import time, before the shell is built (Vela SDK rule).
// Vela's chrome is English by default; Spanish comes from its pack plus the strings it lacks.
if (LANG === 'es') {
    registerLocale(es);
    registerLocale(ES_EXTRA);
}
registerAppIcons();
registerThemes();
registerThemeActions();
registerScriptPersistence();
registerIndicatorPicker();
registerEditor();
registerLibraryPanel();
registerWatchlistPanel();
registerAlerts();
registerReplay();
registerStrategyTester();
registerStatus();
registerBackup();
registerHistoryAutoload();
registerMobileMenu();
registerExchangeFilter();
registerPages();
registerLiquidationMaps();

const mode = themeMode();
document.documentElement.dataset.ocTheme = mode;

// Each page (src/pages/pages.ts) is a workspace of its own, saved under its own key.
const page = currentPage();
const firstOpen = isFirstOpen(page);
if (page.initial) document.title = `${page.title} · Trading Graph`;

const ws = new VelaWorkspace('#app', {
    layout: '1',
    symbol: page.initial?.symbol ?? 'BINANCE:BTCUSDT',
    timeframe: page.initial?.timeframe ?? '240',
    logScale: page.initial?.logScale ?? false,
    bars: page.initial?.bars ?? 3000,
    live: true,
    // No background watermark (symbol/timeframe). Vela's small attribution link stays: its licence requires it.
    watermark: false,
    theme: THEME_IDS[mode],
    locale: LANG,
    // Huge values (e.g. a global M2 sum) read compact on the fixed-width price axis.
    formatters: APP_FORMATTERS,
    autofocus: true,
    providers: {
        binance: () => withThreeDay(withFuturesStream(new BinanceProvider())),
        // Parallel history pages: Coinbase serves 300 candles per request (src/market/coinbase-fast.ts).
        coinbase: () => withThreeDay(withParallelHistory(new CoinbaseProvider())),
        // Valid start date for 1W/1M history windows (src/market/hyperliquid-start.ts).
        hyperliquid: () => withThreeDay(withValidHistoryStart(new HyperliquidProvider())),
        // Official M2 and exchange-rate series, as in TradingView's ECONOMICS:/FX:/FX_IDC:
        // symbols, downloaded by the local server (server/macro.ts).
        economics: () => new MacroProvider('economics'),
        fx: () => new MacroProvider('fx'),
        fx_idc: () => new MacroProvider('fx_idc'),
        mining: () => new MacroProvider('mining'),
        stable: () => new MacroProvider('stable'),
        // Open interest, funding, long/short, taker delta and liquidations of Binance and
        // Hyperliquid: published history plus live figures (src/market/derivatives.ts).
        deriv: () => new DerivProvider(),
    },
    // Both modes use the official, unmodified PineWorkerEngine; its worker is started inside
    // a sandboxed iframe (src/pine/sandbox.ts). One unit per language, so stopping a stuck
    // JavaScript script never takes the Pine scripts down with it.
    engines: {
        pine: () => new PineWorkerEngine({ props: 'strategy', createWorker: () => createSandboxedWorker('pine') }),
        'pinets-js': () => new PineWorkerEngine({ props: 'strategy', createWorker: () => createSandboxedWorker('pinets-js') }),
    },
    defaultLanguage: 'pine',
    timeframes: ['1', '3', '5', '15', '30', '60', '120', '240', '360', '480', '720', 'D', '3D', 'W', 'M'],
    topbar: {
        left: ['oc.brand', 'oc.pages', 'symbol', 'compare', 'timeframes', 'style', 'indicators', 'oc.editor', 'oc.replay', 'layout', 'undo-redo'],
        right: ['oc.status', 'actions', 'alerts', 'oc.theme', 'oc.lang', 'oc.backup', 'screenshot', 'fullscreen'],
    },
    sidebar: { top: ['oc.watchlist', 'oc.alerts', 'oc.library', 'oc.tester', '|', 'objects', 'dataWindow'] },
    persist: pageStorageKey(page),
});
setWorkspace(ws);
onRestoreNotice((msg) => ws.toast(msg, 'info', 6000));
if (bootNotice) ws.toast(bootNotice.message, bootNotice.kind, 6000);

void ws.chart.ready().then(() => document.getElementById('oc-splash')?.remove());
if (firstOpen) void setUpFirstOpen(ws, page);
else {
    void retireOldScripts(ws, page);
    void resumeSetup(ws, page).then(() => upgradePageScripts(ws, page));
}

// Installable app (PWA): the service worker only caches the app's own files. Not in
// development (npm run dev), where it would serve stale code.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch((err: unknown) => console.warn('[pwa] service worker', err));
    });
}

(window as unknown as { __ws: VelaWorkspace }).__ws = ws;
setLiquidityChart(() => ws.chart);
void applyPageDepth(ws, page);
prefetchPage(page, ws.chart.market.symbol || page.initial?.symbol || '', ws.chart.market.timeframe || page.initial?.timeframe || 'D');
listenIndicatorAlerts(ws.chart as unknown as Parameters<typeof listenIndicatorAlerts>[0]);
