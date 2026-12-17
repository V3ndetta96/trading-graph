// Visual identity: Trading Graph dark/light themes (Vela's theme registry), the brand button and
// the theme toggle in the topbar, and the "Acerca de" dialog with versions and attributions.
import { createTheme, registerTheme } from '@luxalgo/vela';
import { registerWidgetAction, type WidgetContext } from '@luxalgo/vela/plugin';
import { Dialog } from '@luxalgo/vela/ui';
import { workspace, VERSIONS } from './app';
import { load, save } from './storage';

export type ThemeMode = 'dark' | 'light';
export const THEME_IDS: Record<ThemeMode, string> = { dark: 'tg-dark', light: 'tg-light' };

/** Trading Graph palette: dark navy surfaces with a blue accent; green/red candles. */
export const BRAND = {
    ink: '#0B0F17',
    ink2: '#131A26',
    deep: '#0F172A',
    pine: '#1E3A8A',
    teal: '#2563EB',
    blue: '#3B82F6',
    sky: '#60A5FA',
    up: '#2EBD85',
    down: '#F6465D',
} as const;

/** Montserrat is the app's text face. It styles the app's chrome only: the chart canvas
 *  keeps the narrower system sans so prices still fit the fixed-width price axis. */
export const BRAND_FONT = "'Montserrat Variable', Montserrat, 'Segoe UI', system-ui, sans-serif";

export function registerThemes(): void {
    registerTheme({
        id: THEME_IDS.dark,
        label: 'Trading Graph oscuro',
        theme: createTheme({
            base: 'dark',
            accent: BRAND.blue,
            radius: 'md',
            colors: { background: BRAND.ink, grid: '#151C29', border: '#1E2736', up: BRAND.up, down: BRAND.down, accent: BRAND.blue },
            tokens: { font: BRAND_FONT, 'accent-bright': '#60A5FA', 'fg-on-fill': '#FFFFFF', 'surface-elev': BRAND.ink2, 'surface-overlay': BRAND.ink2 },
        }),
    });
    registerTheme({
        id: THEME_IDS.light,
        label: 'Trading Graph claro',
        theme: createTheme({
            base: 'light',
            accent: BRAND.teal,
            radius: 'md',
            colors: { background: '#FFFFFF', grid: '#EEF1F6', border: '#D5DBE5', up: '#1FA571', down: '#E5484D', accent: BRAND.teal },
            tokens: { font: BRAND_FONT, 'accent-bright': '#1D4ED8', 'fg-on-fill': '#FFFFFF' },
        }),
    });
}

export const themeMode = (): ThemeMode => load<ThemeMode>('theme', 'dark');

export function applyThemeMode(mode: ThemeMode): void {
    save('theme', mode);
    document.documentElement.dataset.ocTheme = mode;
    workspace()?.setTheme(THEME_IDS[mode]);
}

function aboutDialog(ctx: WidgetContext): void {
    const body = document.createElement('div');
    body.className = 'oc-about';
    body.innerHTML = `
      <div class="oc-about-head"><span class="oc-about-logo"></span><div><b>Trading Graph</b><small>v${VERSIONS.app} · uso personal, no comercial</small></div></div>
      <p>Plataforma personal de análisis técnico, basada en el proyecto de código abierto Outliners Charts (AGPL-3.0). Datos de mercado públicos de Binance, Coinbase y Hyperliquid (sin claves de API).</p>
      <table class="oc-kv">
        <tr><td>Motor de gráficos</td><td>Vela™ ${VERSIONS.vela} (LuxAlgo, Apache-2.0)</td></tr>
        <tr><td>Motor de scripts</td><td>PineTS ${VERSIONS.pinets} (LuxAlgo, AGPL-3.0)</td></tr>
        <tr><td>Puente Vela–PineTS</td><td>vela-pinets ${VERSIONS.velaPinets} (LuxAlgo, AGPL-3.0)</td></tr>
        <tr><td>Editor de código</td><td>Monaco Editor ${VERSIONS.monaco} (Microsoft, MIT)</td></tr>
      </table>
      <p class="oc-muted">Gráficos con tecnología <a href="https://velacharts.dev" target="_blank" rel="noopener noreferrer">Vela™</a>.
      Pine Script® es una marca de TradingView, Inc.; esta aplicación no está afiliada a TradingView ni a LuxAlgo.
      Las señales de los indicadores de ejemplo son ejemplos técnicos, no recomendaciones de inversión.</p>`;
    const dlg = new Dialog({ title: 'Acerca de Trading Graph', content: body, host: ctx.host, closeOnBackdrop: true, onOpenChange: (o) => !o && setTimeout(() => dlg.destroy(), 300) });
    dlg.show();
}

export function registerThemeActions(): void {
    registerWidgetAction({
        id: 'oc.brand',
        target: 'topbar',
        align: 'left',
        order: -1000,
        icon: 'oc-logo',
        label: 'Trading Graph',
        run: (ctx) => aboutDialog(ctx),
    });
    registerWidgetAction({
        id: 'oc.theme',
        target: 'topbar',
        icon: 'oc-sun',
        iconOnly: true,
        label: 'Cambiar tema claro/oscuro',
        run: () => applyThemeMode(themeMode() === 'dark' ? 'light' : 'dark'),
    });
}
