// Visual identity: Trading Graph dark/light themes (Vela's theme registry), the brand button and
// the theme toggle in the topbar, and the "Acerca de" dialog with versions and attributions.
import { createTheme, registerTheme } from '@luxalgo/vela';
import { registerWidgetAction, registerWidgetAttachment, type WidgetContext } from '@luxalgo/vela/plugin';
import { Dialog, iconEl } from '@luxalgo/vela/ui';
import { isMobileLayout } from './mobile-menu';
import { workspace, VERSIONS } from './app';
import { copyText, load, save } from './storage';
import { LANG, setLang, t } from './i18n';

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
        label: t('Trading Graph oscuro', 'Trading Graph dark'),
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
        label: t('Trading Graph claro', 'Trading Graph light'),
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

/** Donation wallets (checked: Bech32 and EIP-55 checksums). */
const DONATIONS = [
    { name: 'Bitcoin', qr: 'btc.svg', address: 'bc1qgaruk2ptw6atcx8hfq9tqs4xgkknfyak9d3zu3', networks: () => t('Solo red Bitcoin', 'Bitcoin network only') },
    { name: 'EVM', qr: 'evm.svg', address: '0x70FAC2A2446401Fb415607B3A2D59d0A66489960', networks: () => t('Ethereum, Arbitrum, Base, BNB Chain y otras redes EVM', 'Ethereum, Arbitrum, Base, BNB Chain and other EVM networks') },
] as const;

/** The wallet rows, shared by «Acerca de» and the «Donar» dialog (which adds the QR codes). */
function donationBlock(ctx: WidgetContext, withQr: boolean): HTMLElement {
    const wallets = document.createElement('div');
    wallets.className = withQr ? 'oc-donate oc-donate-qr' : 'oc-donate';
    wallets.innerHTML = withQr
        ? `<p class="oc-muted">${t('Trading Graph es gratis y de código abierto. Si te sirve, podés apoyarlo con una donación en cripto. Revisá la red antes de enviar.', 'Trading Graph is free and open source. If it helps you, you can support it with a crypto donation. Check the network before sending.')}</p>`
        : `<h4 class="oc-sub">${t('Apoyar el proyecto', 'Support the project')}</h4>
      <p class="oc-muted">${t('Trading Graph es gratis. Si te sirve, podés mandar una donación (revisá la red antes de enviar):', 'Trading Graph is free. If it helps you, you can send a donation (check the network before sending):')}</p>`;
    for (const w of DONATIONS) {
        const row = document.createElement('div');
        row.className = 'oc-donate-row';
        const label = document.createElement('b');
        label.textContent = w.name;
        const net = document.createElement('small');
        net.textContent = w.networks();
        const addr = document.createElement('code');
        addr.textContent = w.address;
        const copy = document.createElement('button');
        copy.type = 'button';
        copy.className = 'oc-btn';
        copy.textContent = t('Copiar', 'Copy');
        copy.onclick = () => void copyText(w.address).then(() => ctx.toast(t('Dirección copiada', 'Address copied'), 'success'));
        if (withQr) {
            const qr = document.createElement('img');
            qr.className = 'oc-donate-qrimg';
            qr.src = `${import.meta.env.BASE_URL}donar/${w.qr}`;
            qr.alt = t(`Código QR de la dirección ${w.name}`, `QR code for the ${w.name} address`);
            qr.width = qr.height = 112;
            row.append(qr);
        }
        row.append(label, net, addr, copy);
        wallets.append(row);
    }
    return wallets;
}

function donateDialog(ctx: WidgetContext): void {
    const dlg = new Dialog({ title: t('Apoyar Trading Graph', 'Support Trading Graph'), content: donationBlock(ctx, true), host: ctx.host, closeOnBackdrop: true, onOpenChange: (o) => !o && setTimeout(() => dlg.destroy(), 300) });
    dlg.show();
}

/** Desktop: a «Donar» button in the bottom bar, just left of the clock. The bar is Vela's
 *  own DOM (no contribution slot), so the button is put back whenever the bar is rebuilt. */
function mountDonateButton(ctx: WidgetContext): () => void {
    const root = ctx.host.closest('.vela-workspace') ?? ctx.host;
    let mine: HTMLButtonElement | null = null;
    const ensure = (): void => {
        const bar = root.querySelector<HTMLElement>('.vela-widget-bottombar');
        if (!bar || bar.querySelector('.oc-bb-donate')) return;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'vela-bb-range oc-bb-donate';
        btn.title = t('Apoyar el proyecto con una donación', 'Support the project with a donation');
        btn.append(iconEl('oc-heart'), document.createTextNode(t('Donar', 'Donate')));
        btn.onclick = () => donateDialog(ctx);
        bar.insertBefore(btn, bar.querySelector('.vela-bb-tz'));
        mine = btn;
    };
    let queued = false;
    const obs = new MutationObserver(() => {
        if (queued) return;
        queued = true;
        requestAnimationFrame(() => {
            queued = false;
            ensure();
        });
    });
    obs.observe(root, { childList: true, subtree: true });
    ensure();
    return () => {
        obs.disconnect();
        mine?.remove();
    };
}

function aboutDialog(ctx: WidgetContext): void {
    const body = document.createElement('div');
    body.className = 'oc-about';
    body.innerHTML = `
      <div class="oc-about-head"><span class="oc-about-logo"></span><div><b>Trading Graph</b><small>v${VERSIONS.app} · ${t('uso personal, no comercial', 'personal, non-commercial use')}</small></div></div>
      <p>${t('Plataforma personal de análisis técnico, basada en el proyecto de código abierto Outliners Charts (AGPL-3.0). Datos de mercado públicos de Binance, Coinbase y Hyperliquid (sin claves de API).', 'Personal technical analysis platform, based on the open-source project Outliners Charts (AGPL-3.0). Public market data from Binance, Coinbase and Hyperliquid (no API keys).')}</p>
      <table class="oc-kv">
        <tr><td>${t('Motor de gráficos', 'Chart engine')}</td><td>Vela™ ${VERSIONS.vela} (LuxAlgo, Apache-2.0)</td></tr>
        <tr><td>${t('Motor de scripts', 'Script engine')}</td><td>PineTS ${VERSIONS.pinets} (LuxAlgo, AGPL-3.0)</td></tr>
        <tr><td>${t('Puente Vela–PineTS', 'Vela–PineTS bridge')}</td><td>vela-pinets ${VERSIONS.velaPinets} (LuxAlgo, AGPL-3.0)</td></tr>
        <tr><td>${t('Editor de código', 'Code editor')}</td><td>Monaco Editor ${VERSIONS.monaco} (Microsoft, MIT)</td></tr>
      </table>
      <p class="oc-muted">${t('Gráficos con tecnología', 'Charts powered by')} <a href="https://velacharts.dev" target="_blank" rel="noopener noreferrer">Vela™</a>.
      ${t('Pine Script® es una marca de TradingView, Inc.; esta aplicación no está afiliada a TradingView ni a LuxAlgo. Las señales de los indicadores de ejemplo son ejemplos técnicos, no recomendaciones de inversión.', 'Pine Script® is a trademark of TradingView, Inc.; this app is not affiliated with TradingView or LuxAlgo. Signals from the example indicators are technical examples, not investment advice.')}</p>`;
    // Donations: the same addresses as the welcome page (public/bienvenida.html, welcome.html).
    const wallets = donationBlock(ctx, false);
    body.append(wallets);
    const dlg = new Dialog({ title: t('Acerca de Trading Graph', 'About Trading Graph'), content: body, host: ctx.host, closeOnBackdrop: true, onOpenChange: (o) => !o && setTimeout(() => dlg.destroy(), 300) });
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
        label: t('Cambiar tema claro/oscuro', 'Switch light/dark theme'),
        run: () => applyThemeMode(themeMode() === 'dark' ? 'light' : 'dark'),
    });
    // Language: the button names the other one.
    registerWidgetAction({
        id: 'oc.lang',
        target: 'topbar',
        icon: 'oc-globe',
        iconOnly: true,
        mobile: 'menu',
        label: t('English (cambiar idioma)', 'Español (change language)'),
        run: () => setLang(LANG === 'es' ? 'en' : 'es'),
    });
    // Donations: bottom bar on the desktop; on the phone (no bottom bar) a row in the «⋮» menu.
    registerWidgetAttachment({ id: 'oc.donate.bar', mount: mountDonateButton });
    registerWidgetAction({
        id: 'oc.donate',
        target: 'topbar',
        icon: 'oc-heart',
        mobile: 'menu',
        order: 900,
        label: t('Donar', 'Donate'),
        when: () => isMobileLayout(),
        run: (ctx) => donateDialog(ctx),
    });
}
