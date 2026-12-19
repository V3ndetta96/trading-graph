// Full JSON backup: the chart workspace document (layouts, charts, drawings, indicators and
// their parameters, scripts on the charts) plus every app store (library, watchlists, alerts,
// preferences). JavaScript-mode consents are never exported nor imported: a backup can't make
// code run without the user's permission on this machine.
import { registerWidgetAction, type WidgetContext } from '@luxalgo/vela/plugin';
import { Dialog } from '@luxalgo/vela/ui';
import { VERSIONS, workspace } from './app';
import { appKeys, downloadText, pickFile, WORKSPACE_KEY } from './storage';
import { confirmDialog, h } from './ui';
import { currentPage, extraPageKeys, pageStorageKey } from '../pages/pages';
import { t } from './i18n';

const NEVER = new Set(['jsConsent']);

export interface BackupFile {
    app: 'outliners-charts';
    kind: 'backup';
    version: 1;
    exportedAt: string;
    appVersion: string;
    workspace: unknown;
    /** The other pages' workspaces (src/pages/pages.ts), by storage key. Older backups lack it. */
    pages?: Record<string, unknown>;
    data: Record<string, unknown>;
}

/** A page's saved workspace: the live one for the page that is open, the stored one otherwise. */
function storedWorkspace(key: string): unknown {
    if (key === pageStorageKey(currentPage())) return workspace()?.getState() ?? null;
    try {
        return JSON.parse(localStorage.getItem(key) ?? 'null');
    } catch {
        return null;
    }
}

export function buildBackup(): BackupFile {
    const data: Record<string, unknown> = {};
    for (const key of appKeys()) {
        if (NEVER.has(key)) continue;
        try {
            data[key] = JSON.parse(localStorage.getItem('oc.' + key) ?? 'null');
        } catch {
            /* skip unreadable keys */
        }
    }
    return {
        app: 'outliners-charts',
        kind: 'backup',
        version: 1,
        exportedAt: new Date().toISOString(),
        appVersion: VERSIONS.app,
        workspace: storedWorkspace(WORKSPACE_KEY),
        pages: Object.fromEntries(extraPageKeys().map((k) => [k, storedWorkspace(k)]).filter(([, v]) => v !== null)),
        data,
    };
}

export function exportBackup(): void {
    downloadText(`trading-graph-backup-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`, JSON.stringify(buildBackup(), null, 2), 'application/json');
}

/** Checks that `raw` is a Trading Graph (or Outliners Charts) backup. Returns an error message or null. */
export function validateBackup(raw: unknown): string | null {
    const b = raw as Partial<BackupFile> | null;
    if (!b || b.app !== 'outliners-charts' || b.kind !== 'backup' || typeof b.data !== 'object' || b.data === null) {
        return t('El archivo no es una copia de seguridad de Trading Graph.', 'The file is not a Trading Graph backup.');
    }
    if (b.workspace !== null && (typeof b.workspace !== 'object' || !Array.isArray((b.workspace as { charts?: unknown }).charts))) {
        return t('La copia de seguridad no contiene un estado de gráficos válido.', 'The backup does not contain a valid chart state.');
    }
    return null;
}

/** Replaces the stored app state with a (validated) backup. Must run before the workspace exists. */
export function applyBackup(raw: unknown): string | null {
    const error = validateBackup(raw);
    if (error) return error;
    const b = raw as BackupFile;
    for (const key of appKeys()) if (!NEVER.has(key)) localStorage.removeItem('oc.' + key);
    for (const [key, value] of Object.entries(b.data)) {
        if (NEVER.has(key) || !/^[\w.-]+$/.test(key)) continue;
        localStorage.setItem('oc.' + key, JSON.stringify(value));
    }
    if (b.workspace) localStorage.setItem(WORKSPACE_KEY, JSON.stringify(b.workspace));
    else localStorage.removeItem(WORKSPACE_KEY);
    for (const key of extraPageKeys()) {
        const state = b.pages?.[key];
        if (state && typeof state === 'object') localStorage.setItem(key, JSON.stringify(state));
        else localStorage.removeItem(key);
    }
    return null;
}

// Vela saves the live workspace on `beforeunload`, so writing storage and then reloading would
// be overwritten by the old state. Imports and resets are therefore queued in sessionStorage and
// applied on the next start, before the workspace is created (see runPendingBootAction in main).
const PENDING_KEY = 'oc-pending-boot';
type BootAction = { kind: 'import'; backup: unknown } | { kind: 'reset' };

function scheduleBootAction(action: BootAction, ctx: WidgetContext): void {
    try {
        sessionStorage.setItem(PENDING_KEY, JSON.stringify(action));
    } catch {
        ctx.toast(t('No se pudo preparar la operación (¿archivo demasiado grande?).', 'The operation could not be prepared (file too large?).'), 'error');
        return;
    }
    location.reload();
}

/** Runs a queued import/reset. Call before creating the workspace; returns a message to show. */
export function runPendingBootAction(): { message: string; kind: 'success' | 'error' } | null {
    const raw = sessionStorage.getItem(PENDING_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(PENDING_KEY);
    try {
        const action = JSON.parse(raw) as BootAction;
        if (action.kind === 'reset') {
            for (const key of appKeys()) localStorage.removeItem('oc.' + key);
            localStorage.removeItem(WORKSPACE_KEY);
            for (const key of extraPageKeys()) localStorage.removeItem(key);
            return { message: t('Configuración restablecida.', 'Settings reset.'), kind: 'success' };
        }
        if (action.kind === 'import') {
            const error = applyBackup(action.backup);
            return error ? { message: error, kind: 'error' } : { message: t('Copia de seguridad importada.', 'Backup imported.'), kind: 'success' };
        }
    } catch {
        /* fall through */
    }
    return { message: t('No se pudo aplicar la operación pendiente.', 'The pending operation could not be applied.'), kind: 'error' };
}

export async function importBackup(ctx: WidgetContext): Promise<void> {
    const [file] = await pickFile('.json,application/json');
    if (!file) return;
    let parsed: unknown;
    try {
        parsed = JSON.parse(await file.text());
    } catch {
        ctx.toast(t('El archivo no es un JSON válido', 'The file is not valid JSON'), 'error');
        return;
    }
    const error = validateBackup(parsed);
    if (error) {
        ctx.toast(error, 'error');
        return;
    }
    if (!(await confirmDialog(ctx.host, t('Importar copia de seguridad', 'Import backup'), t('Se reemplazará la configuración actual (gráficos, dibujos, indicadores, scripts, listas, alertas y preferencias) por la del archivo. La aplicación se recargará.', 'Your current setup (charts, drawings, indicators, scripts, lists, alerts and preferences) will be replaced by the one in the file. The app will reload.'), t('Importar y recargar', 'Import and reload'), true))) return;
    scheduleBootAction({ kind: 'import', backup: parsed }, ctx);
}

function backupMenu(ctx: WidgetContext): void {
    const exportBtn = h('button.oc-btn.oc-btn-primary', { type: 'button', text: t('Exportar copia de seguridad (.json)', 'Export backup (.json)'), 'data-testid': 'backup-export' });
    const importBtn = h('button.oc-btn', { type: 'button', text: t('Importar copia de seguridad…', 'Import backup…'), 'data-testid': 'backup-import' });
    const resetBtn = h('button.oc-btn.oc-btn-danger', { type: 'button', text: t('Restablecer todo', 'Reset everything') });
    const body = h(
        'div.oc-form',
        {},
        h('p', { text: t('Todo se guarda automáticamente en este navegador (último activo, temporalidad, indicadores y parámetros, dibujos, scripts, listas, alertas, tema y diseños). Usa la copia de seguridad para moverlo a otro equipo o guardarlo aparte.', 'Everything is saved automatically in this browser (last symbol, timeframe, indicators and settings, drawings, scripts, lists, alerts, theme and layouts). Use a backup to move it to another device or keep a copy.') }),
        exportBtn,
        importBtn,
        h('p.oc-muted', { text: t('Por seguridad, la copia no incluye los permisos de ejecución de código JavaScript: se vuelven a pedir.', 'For safety, the backup does not include permission to run JavaScript code: it is asked for again.') }),
        resetBtn,
    );
    const dlg: Dialog = new Dialog({ title: t('Copia de seguridad', 'Backup'), content: body, host: ctx.host, closeOnBackdrop: true, onOpenChange: (o) => !o && setTimeout(() => dlg.destroy(), 300) });
    exportBtn.onclick = () => {
        exportBackup();
        ctx.toast(t('Copia de seguridad exportada', 'Backup exported'), 'success');
    };
    importBtn.onclick = () => {
        dlg.hide();
        void importBackup(ctx);
    };
    resetBtn.onclick = async () => {
        dlg.hide();
        if (!(await confirmDialog(ctx.host, t('Restablecer todo', 'Reset everything'), t('Se borrarán gráficos, dibujos, scripts, listas, alertas y preferencias guardados en este navegador. ¿Continuar?', 'Charts, drawings, scripts, lists, alerts and preferences saved in this browser will be deleted. Continue?'), t('Borrar todo', 'Delete everything'), true))) return;
        scheduleBootAction({ kind: 'reset' }, ctx);
    };
    dlg.show();
}

export function registerBackup(): void {
    registerWidgetAction({
        id: 'oc.backup',
        target: 'topbar',
        icon: 'oc-backup',
        iconOnly: true,
        label: t('Copia de seguridad (exportar / importar)', 'Backup (export / import)'),
        run: (ctx) => backupMenu(ctx),
    });
}
