// The app's two languages, Spanish and English. Each text is written where it is used with both
// versions side by side, t('Guardar', 'Save'), so nothing can fall out of step with the code.
// Vela's own chrome (menus, dialogs, drawing tools) comes in English by default and in Spanish
// from its locale pack (main.ts).
//
// The language is chosen once per load, in this order: `?lang=es|en` in the address (also saved,
// so a shared English link keeps the app in English), the one picked in the menu, then the
// browser's (Spanish for any `es-*`, English otherwise).

export type Lang = 'es' | 'en';

const KEY = 'oc.lang';

function choose(): Lang {
    try {
        const fromUrl = new URLSearchParams(location.search).get('lang');
        if (fromUrl === 'es' || fromUrl === 'en') {
            localStorage.setItem(KEY, JSON.stringify(fromUrl));
            return fromUrl;
        }
        const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as unknown;
        if (saved === 'es' || saved === 'en') return saved;
    } catch {
        // No storage (private mode, sandbox): the browser decides.
    }
    const langs = navigator.languages?.length ? navigator.languages : [navigator.language];
    return langs.some((l) => /^es\b/i.test(l ?? '')) ? 'es' : 'en';
}

export const LANG: Lang = typeof window === 'undefined' ? 'es' : choose();
export const IS_EN = LANG === 'en';

/** The text in the app's language: t('Guardar', 'Save'). */
export const t = (es: string, en: string): string => (IS_EN ? en : es);

/** BCP 47 tag for Intl formatting: dates, numbers. */
export const NUMBER_LOCALE = IS_EN ? 'en-US' : 'es';
export const DATE_LOCALE = IS_EN ? 'en-US' : 'es';

/** Switches language: saves the choice and reloads with `?lang=` set to it. */
export function setLang(lang: Lang): void {
    try {
        localStorage.setItem(KEY, JSON.stringify(lang));
    } catch {
        // Without storage the address carries it.
    }
    const url = new URL(location.href);
    url.searchParams.set('lang', lang);
    location.href = url.toString();
}

if (typeof document !== 'undefined') document.documentElement.lang = LANG;

/** Category names are stored in Spanish (scripts saved in the library keep them); this is how
 *  they read in the app's language. */
const CATEGORY_EN: Record<string, string> = {
    Favoritos: 'Favorites',
    Todos: 'All',
    'Medias móviles': 'Moving averages',
    Tendencia: 'Trend',
    Momentum: 'Momentum',
    Volatilidad: 'Volatility',
    'Bandas y canales': 'Bands & channels',
    Volumen: 'Volume',
    Liquidez: 'Liquidity',
    Otros: 'Other',
    'Mis indicadores': 'My indicators',
    Ejemplos: 'Examples',
    'En el gráfico': 'On chart',
    Señales: 'Signals',
    Estrategias: 'Strategies',
    'Multi-timeframe': 'Multi-timeframe',
    'Ciclo minero': 'Mining cycle',
    Derivados: 'Derivatives',
};
export const categoryLabel = (c: string): string => (IS_EN ? (CATEGORY_EN[c] ?? c) : c);

/** A text picker for one language: the page scripts are built in both, so the app can find a
 *  script it installed in the other language (matched by title) and move it to this one. */
export type Tr = (es: string, en: string) => string;
export const TR_ES: Tr = (es) => es;
export const TR_EN: Tr = (_es, en) => en;
export const TR: Tr = IS_EN ? TR_EN : TR_ES;
export const TR_OTHER: Tr = IS_EN ? TR_ES : TR_EN;
