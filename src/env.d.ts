/// <reference types="vite/client" />

declare const __APP_VERSION__: string;
/** True in the GitHub Pages build: no local server, so no macro data. */
declare const __STATIC_BUILD__: boolean;
declare const __PINETS_VERSION__: string;
declare const __VELA_VERSION__: string;
declare const __VELA_PINETS_VERSION__: string;
declare const __MONACO_VERSION__: string;

declare module 'virtual:vela-pinets-worker' {
    const code: string;
    export default code;
}
