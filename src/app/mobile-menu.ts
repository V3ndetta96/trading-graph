// On the mobile layout Vela hides the right sidebar, so the app's own side panels
// (watchlist, price alerts, «Mis indicadores», strategy tester) would have no way in.
// These rows put them in the phone's «Más» menu; on the desktop layout they stay hidden
// (the sidebar buttons are there).
import { registerWidgetAction } from '@luxalgo/vela/plugin';
import { t } from './i18n';

const PANELS: { id: string; label: string; icon: string }[] = [
    { id: 'oc.watchlist', label: t('Lista de seguimiento', 'Watchlist'), icon: 'oc-watchlist' },
    { id: 'oc.alerts', label: t('Alertas de precio', 'Price alerts'), icon: 'oc-alert' },
    { id: 'oc.library', label: t('Mis indicadores', 'My indicators'), icon: 'oc-library' },
    { id: 'oc.tester', label: t('Probador de estrategias', 'Strategy tester'), icon: 'oc-tester' },
];

/** The workspace's own answer once it is built; before that, Vela's heuristic (a touch
 *  screen or a narrow window). */
export function isMobileLayout(): boolean {
    const layout = document.querySelector<HTMLElement>('.vela-workspace')?.dataset.layout;
    if (layout) return layout === 'mobile';
    return window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 768;
}

export function registerMobileMenu(): void {
    PANELS.forEach((p, i) =>
        registerWidgetAction({
            id: `oc.m.${p.id.slice(3)}`,
            target: 'topbar',
            align: 'right',
            mobile: 'menu',
            order: -200 + i,
            icon: p.icon,
            label: p.label,
            when: () => isMobileLayout(),
            run: (ctx) => ctx.togglePanel(p.id, true),
        }),
    );
}
