// The macro-economic data behind `ECONOMICS:` (money supply M2 by economy), the currencies
// behind `FX:` / `FX_IDC:` (daily exchange rates) and the Bitcoin network data behind `MINING:`. Shared by the browser (symbol checks, the
// data provider) and the local Vite server (server/macro.ts), which downloads every series from
// an official, free source that needs no API key. Where no such source gives the exact national
// M2 that TradingView shows, `approx` says what is used instead (shown in the editor console).

// Names in the app's language. The data job (scripts/build-data.ts, in Node) also reads this
// file and cannot import src/app/i18n.ts, so the same choice is made here: `?lang=`, the saved
// choice, then the browser (Spanish in Node).
const IS_EN_HERE = ((): boolean => {
    if (typeof window === 'undefined') return false;
    try {
        const url = new URLSearchParams(location.search).get('lang');
        if (url === 'es' || url === 'en') return url === 'en';
        const saved = JSON.parse(localStorage.getItem('oc.lang') ?? 'null') as unknown;
        if (saved === 'es' || saved === 'en') return saved === 'en';
    } catch {
        // No storage: the browser decides.
    }
    const langs = navigator.languages?.length ? navigator.languages : [navigator.language];
    return !langs.some((l) => /^es\b/i.test(l ?? ''));
})();
const t = (es: string, en: string): string => (IS_EN_HERE ? en : es);

export interface M2Series {
    /** The code after `ECONOMICS:` (TradingView's naming, e.g. `USM2`). */
    code: string;
    /** Economy, in Spanish. */
    country: string;
    /** Currency of the values (ISO 4217). */
    currency: string;
    /** Who publishes it, in Spanish. */
    source: string;
    /** Present when the series is not exactly the national M2: what is used instead, in Spanish,
     *  worded to follow «usa…». Why: docs/DATOS-MACRO.md. */
    approx?: string;
}

export const M2_SERIES: readonly M2Series[] = [
    { code: 'USM2', country: t('Estados Unidos', 'United States'), currency: 'USD', source: t('Reserva Federal de EE. UU. (FRED, serie M2SL)', 'US Federal Reserve (FRED, series M2SL)') },
    { code: 'EUM2', country: t('Zona euro', 'Euro area'), currency: 'EUR', source: t('Banco Central Europeo (BSI, M2)', 'European Central Bank (BSI, M2)') },
    { code: 'CNM2', country: 'China', currency: 'CNY', source: t('Banco Popular de China, publicado por el centro de datos de Eastmoney', 'People\'s Bank of China, published by the Eastmoney data center') },
    { code: 'JPM2', country: t('Japón', 'Japan'), currency: 'JPY', source: t('Banco de Japón (MD02, M2 promedio mensual)', 'Bank of Japan (MD02, monthly average M2)') },
    { code: 'GBM2', country: t('Reino Unido', 'United Kingdom'), currency: 'GBP', source: t('Banco de Inglaterra (serie LPMVWYH)', 'Bank of England (series LPMVWYH)') },
    { code: 'CAM2', country: t('Canadá', 'Canada'), currency: 'CAD', source: t('Banco de Canadá (Valet, M2 bruto)', 'Bank of Canada (Valet, gross M2)') },
    { code: 'CHM2', country: t('Suiza', 'Switzerland'), currency: 'CHF', source: t('Banco Nacional Suizo (snbmonagg, M2)', 'Swiss National Bank (snbmonagg, M2)') },
    {
        code: 'FIM2',
        country: t('Finlandia', 'Finland'),
        currency: 'EUR',
        source: t('Banco Central Europeo (BSI, aporte de Finlandia)', 'European Central Bank (BSI, Finland\'s contribution)'),
        approx: t('los depósitos de Finlandia que forman el M2, sin el efectivo', 'Finland\'s deposits that make up M2, without cash'),
    },
    { code: 'RUM2', country: t('Rusia', 'Russia'), currency: 'RUB', source: t('Banco de Rusia (servicio de datos, M2)', 'Bank of Russia (data service, M2)') },
    {
        code: 'NZM2',
        country: t('Nueva Zelanda', 'New Zealand'),
        currency: 'NZD',
        source: t('FMI (MFS_MA)', 'IMF (MFS_MA)'),
        approx: t('el dinero amplio del FMI', 'the IMF\'s broad money'),
    },
    { code: 'TWM2', country: t('Taiwán', 'Taiwan'), currency: 'TWD', source: t('Banco Central de la República de China (Taiwán), M2 promedio diario', 'Central Bank of the Republic of China (Taiwan), daily average M2') },
    { code: 'HKM2', country: 'Hong Kong', currency: 'HKD', source: t('Autoridad Monetaria de Hong Kong (M2 total)', 'Hong Kong Monetary Authority (total M2)') },
    {
        code: 'INM2',
        country: 'India',
        currency: 'INR',
        source: t('OCDE, vía FRED (M1 de India)', 'OECD, via FRED (India\'s M1)'),
        approx: t('el M1 de la OCDE, con último dato en octubre de 2023', 'the OECD\'s M1, last value October 2023'),
    },
    {
        code: 'PHM2',
        country: t('Filipinas', 'Philippines'),
        currency: 'PHP',
        source: t('FMI (MFS_MA)', 'IMF (MFS_MA)'),
        approx: t('el dinero amplio del FMI, con último dato en septiembre de 2023', 'the IMF\'s broad money, last value September 2023'),
    },
    { code: 'SGM2', country: t('Singapur', 'Singapore'), currency: 'SGD', source: t('Autoridad Monetaria de Singapur, vía SingStat', 'Monetary Authority of Singapore, via SingStat') },
    { code: 'BRM2', country: t('Brasil', 'Brazil'), currency: 'BRL', source: t('Banco Central do Brasil (SGS, serie 27810)', 'Banco Central do Brasil (SGS, series 27810)') },
    {
        code: 'COM2',
        country: 'Colombia',
        currency: 'COP',
        source: t('FMI (MFS_MA)', 'IMF (MFS_MA)'),
        approx: t('el dinero amplio del FMI', 'the IMF\'s broad money'),
    },
    { code: 'MXM2', country: t('México', 'Mexico'), currency: 'MXN', source: t('FMI (MFS_MA)', 'IMF (MFS_MA)'), approx: t('el dinero amplio del FMI', 'the IMF\'s broad money') },
    {
        code: 'AEM2',
        country: t('Emiratos Árabes Unidos', 'United Arab Emirates'),
        currency: 'AED',
        source: t('FMI (MFS_MA)', 'IMF (MFS_MA)'),
        approx: t('el dinero amplio del FMI', 'the IMF\'s broad money'),
    },
    { code: 'TRM2', country: t('Turquía', 'Turkey'), currency: 'TRY', source: t('FMI (MFS_MA)', 'IMF (MFS_MA)'), approx: t('el dinero amplio del FMI', 'the IMF\'s broad money') },
    {
        code: 'ZAM2',
        country: t('Sudáfrica', 'South Africa'),
        currency: 'ZAR',
        source: t('FMI (MFS_MA)', 'IMF (MFS_MA)'),
        approx: t('el dinero amplio del FMI', 'the IMF\'s broad money'),
    },
];

export const M2_BY_CODE: ReadonlyMap<string, M2Series> = new Map(M2_SERIES.map((s) => [s.code, s]));

/** Currencies the FX series cover, with where their daily rate against the US dollar comes from. */
export const FX_CURRENCIES: Readonly<Record<string, string>> = {
    USD: t('dólar estadounidense (base)', 'US dollar (base)'),
    EUR: t('Reserva Federal (FRED, H.10)', 'Federal Reserve (FRED, H.10)'),
    GBP: t('Reserva Federal (FRED, H.10)', 'Federal Reserve (FRED, H.10)'),
    JPY: t('Reserva Federal (FRED, H.10)', 'Federal Reserve (FRED, H.10)'),
    CHF: t('Reserva Federal (FRED, H.10)', 'Federal Reserve (FRED, H.10)'),
    CAD: t('Reserva Federal (FRED, H.10)', 'Federal Reserve (FRED, H.10)'),
    AUD: t('Reserva Federal (FRED, H.10)', 'Federal Reserve (FRED, H.10)'),
    NZD: t('Reserva Federal (FRED, H.10)', 'Federal Reserve (FRED, H.10)'),
    CNY: t('Reserva Federal (FRED, H.10)', 'Federal Reserve (FRED, H.10)'),
    HKD: t('Reserva Federal (FRED, H.10)', 'Federal Reserve (FRED, H.10)'),
    TWD: t('Reserva Federal (FRED, H.10)', 'Federal Reserve (FRED, H.10)'),
    INR: t('Reserva Federal (FRED, H.10)', 'Federal Reserve (FRED, H.10)'),
    SGD: t('Reserva Federal (FRED, H.10)', 'Federal Reserve (FRED, H.10)'),
    KRW: t('Reserva Federal (FRED, H.10)', 'Federal Reserve (FRED, H.10)'),
    THB: t('Reserva Federal (FRED, H.10)', 'Federal Reserve (FRED, H.10)'),
    MYR: t('Reserva Federal (FRED, H.10)', 'Federal Reserve (FRED, H.10)'),
    LKR: t('Reserva Federal (FRED, H.10)', 'Federal Reserve (FRED, H.10)'),
    BRL: t('Reserva Federal (FRED, H.10)', 'Federal Reserve (FRED, H.10)'),
    MXN: t('Reserva Federal (FRED, H.10)', 'Federal Reserve (FRED, H.10)'),
    ZAR: t('Reserva Federal (FRED, H.10)', 'Federal Reserve (FRED, H.10)'),
    SEK: t('Reserva Federal (FRED, H.10)', 'Federal Reserve (FRED, H.10)'),
    NOK: t('Reserva Federal (FRED, H.10)', 'Federal Reserve (FRED, H.10)'),
    DKK: t('Reserva Federal (FRED, H.10)', 'Federal Reserve (FRED, H.10)'),
    PHP: t('Banco Central Europeo (cruce con EUR/USD)', 'European Central Bank (crossed with EUR/USD)'),
    TRY: t('Banco Central Europeo (cruce con EUR/USD)', 'European Central Bank (crossed with EUR/USD)'),
    IDR: t('Banco Central Europeo (cruce con EUR/USD)', 'European Central Bank (crossed with EUR/USD)'),
    ILS: t('Banco Central Europeo (cruce con EUR/USD)', 'European Central Bank (crossed with EUR/USD)'),
    PLN: t('Banco Central Europeo (cruce con EUR/USD)', 'European Central Bank (crossed with EUR/USD)'),
    CZK: t('Banco Central Europeo (cruce con EUR/USD)', 'European Central Bank (crossed with EUR/USD)'),
    HUF: t('Banco Central Europeo (cruce con EUR/USD)', 'European Central Bank (crossed with EUR/USD)'),
    RON: t('Banco Central Europeo (cruce con EUR/USD)', 'European Central Bank (crossed with EUR/USD)'),
    BGN: t('Banco Central Europeo (cruce con EUR/USD)', 'European Central Bank (crossed with EUR/USD)'),
    ISK: t('Banco Central Europeo (cruce con EUR/USD)', 'European Central Bank (crossed with EUR/USD)'),
    RUB: t('Banco de Rusia (cotización oficial)', 'Bank of Russia (official rate)'),
    COP: t('Superintendencia Financiera de Colombia (TRM, datos.gov.co)', 'Financial Superintendence of Colombia (TRM, datos.gov.co)'),
    AED: t('paridad fija oficial: 3,6725 AED por USD', 'official fixed peg: 3.6725 AED per USD'),
    FIM: t('marco finlandés: tasa fija 5,94573 FIM por EUR desde 1999', 'Finnish markka: fixed rate 5.94573 FIM per EUR since 1999'),
};

// ── Bitcoin mining (prefix MINING:) ────────────────────────────────────────────────────

export interface ChainSeries {
    /** The code after the prefix (`MINING:` or `STABLE:`). */
    code: string;
    /** The symbol prefix: Bitcoin network data or stablecoin supply. Default `MINING`. */
    prefix?: 'MINING' | 'STABLE';
    /** What it is, in Spanish. */
    name: string;
    /** Unit of the values, in Spanish. */
    unit: string;
    /** Who publishes it, in Spanish. */
    source: string;
}

const MEMPOOL = t('mempool.space (API pública de minería)', 'mempool.space (public mining API)');
const LLAMA = t('DefiLlama (API pública de stablecoins)', 'DefiLlama (public stablecoin API)');

/** Bitcoin network series: daily values, from the first block. */
export const CHAIN_SERIES: readonly ChainSeries[] = [
    { code: 'HASHRATE', name: t('Hashrate de la red Bitcoin', 'Bitcoin network hashrate'), unit: t('EH/s (10¹⁸ hashes por segundo)', 'EH/s (10¹⁸ hashes per second)'), source: MEMPOOL },
    { code: 'DIFFICULTY', name: t('Dificultad de minado de Bitcoin', 'Bitcoin mining difficulty'), unit: t('dificultad', 'difficulty'), source: MEMPOOL },
    { code: 'REWARD', name: t('Recompensa media por bloque (subsidio + comisiones)', 'Average reward per block (subsidy + fees)'), unit: t('BTC por bloque', 'BTC per block'), source: MEMPOOL },
    { code: 'FEES', name: t('Comisiones medias por bloque', 'Average fees per block'), unit: t('BTC por bloque', 'BTC per block'), source: MEMPOOL },
    { code: 'SUBSIDY', name: t('Subsidio por bloque (según halvings)', 'Subsidy per block (by halvings)'), unit: t('BTC por bloque', 'BTC per block'), source: MEMPOOL },
    // Stablecoin supply (prefix STABLE:), daily, from DefiLlama: money already inside crypto,
    // ready to buy. Published by the same daily job; only the prefix differs.
    { code: 'TOTAL', prefix: 'STABLE', name: t('Oferta total de stablecoins', 'Total stablecoin supply'), unit: 'USD', source: LLAMA },
    { code: 'USDT', prefix: 'STABLE', name: t('Oferta de USDT (Tether)', 'USDT supply (Tether)'), unit: 'USD', source: LLAMA },
    { code: 'USDC', prefix: 'STABLE', name: t('Oferta de USDC (Circle)', 'USDC supply (Circle)'), unit: 'USD', source: LLAMA },
];
/** The prefix of a series of this list. */
export const chainPrefix = (s: ChainSeries): 'MINING' | 'STABLE' => s.prefix ?? 'MINING';
export const CHAIN_BY_CODE = new Map(CHAIN_SERIES.map((s) => [s.code, s]));

/** Symbol prefixes this data serves (upper case, as in Pine). */
export const MACRO_PREFIXES: readonly string[] = ['ECONOMICS', 'FX', 'FX_IDC', 'MINING', 'STABLE'];

/** `EURUSD` → `['EUR', 'USD']` when both currencies are covered, else null. */
export function parseFxPair(ticker: string): [string, string] | null {
    const m = /^([A-Z]{3})([A-Z]{3})$/.exec(ticker.trim().toUpperCase());
    if (!m || !(m[1]! in FX_CURRENCIES) || !(m[2]! in FX_CURRENCIES)) return null;
    return [m[1]!, m[2]!];
}

/** Whether `PREFIX:TICKER` (one symbol, no operators) is served by the macro data. */
export function macroSymbolSupported(prefix: string, ticker: string): boolean {
    const p = prefix.toUpperCase();
    if (p === 'ECONOMICS') return M2_BY_CODE.has(ticker.trim().toUpperCase());
    if (p === 'FX' || p === 'FX_IDC') return parseFxPair(ticker) !== null;
    if (p === 'MINING' || p === 'STABLE') {
        const s = CHAIN_BY_CODE.get(ticker.trim().toUpperCase());
        return !!s && chainPrefix(s) === p;
    }
    return false;
}
