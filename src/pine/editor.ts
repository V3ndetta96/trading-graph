// The script editor: Monaco in a strip docked under the charts (WidgetContext.dockStrip),
// with the two execution modes (Pine Script / PineTS JavaScript), library actions, the
// «Adaptar con IA» prompt and a console that shows the engine's real errors.
import type * as Monaco from 'monaco-editor';
import type { IndicatorHandle } from '@luxalgo/vela';
import { registerLegendAction, registerWidgetAction, registerWidgetAttachment, type WidgetContext } from '@luxalgo/vela/plugin';
import { VERSIONS } from '../app/app';
import { downloadText, load, pickFile, save } from '../app/storage';
import { btn, confirmDialog, fmtDate, h, icon, pickDialog, promptDialog } from '../app/ui';
import { AI_LINKS, copyAiPrompt } from './ai-prompt';
import { BLANK_JS, BLANK_PINE } from './examples';
import * as lib from './library';
import { stopScripts } from './sandbox';
import {
    LANGUAGE_LABEL,
    addScript,
    appScripts,
    dataWarning,
    ensureConsent,
    libraryIdOf,
    macroNote,
    modeProblem,
    parseMeta,
    updateScript,
    type ScriptLanguage,
} from './scripts';
import { DATE_LOCALE, categoryLabel, t as L } from '../app/i18n';

/** A phone or small tablet: coarse pointer and a short screen side under 768 px. */
const isSmallTouchScreen = (): boolean =>
    window.matchMedia('(pointer: coarse)').matches && Math.min(window.screen.width, window.screen.height) < 768;

interface EditorDoc {
    libId?: string;
    name: string;
    language: ScriptLanguage;
    source: string;
    linkedId?: string;
}

type LogKind = 'info' | 'ok' | 'warn' | 'error';

let monacoReady: Promise<typeof Monaco> | null = null;
function loadMonaco(): Promise<typeof Monaco> {
    monacoReady ??= import('./monaco-setup').then((m) => m.setupMonaco());
    return monacoReady;
}

const MIN_H = 160;

class PineEditor {
    readonly root: HTMLElement;
    private undock: ReturnType<WidgetContext['dockStrip']> | null = null;
    private monaco: typeof Monaco | null = null;
    private editor: Monaco.editor.IStandaloneCodeEditor | null = null;
    private doc: EditorDoc;
    private savedSource: string;
    private lastError: string | null = null;
    private maximized = false;
    private hiddenByFullscreen = false;
    private readonly nameEl: HTMLElement;
    private readonly dirtyEl: HTMLElement;
    private readonly modeSel: HTMLSelectElement;
    private readonly codeEl: HTMLElement;
    private readonly consoleEl: HTMLElement;
    private readonly linkEl: HTMLElement;
    private readonly fallback: HTMLTextAreaElement;
    private errorSub: (() => void) | null = null;
    private saveTimer = 0;

    constructor(private readonly ctx: WidgetContext) {
        const stored = load<EditorDoc | null>('editorDoc', null);
        this.doc = stored && typeof stored.source === 'string' ? stored : { name: L('Mi indicador', 'My indicator'), language: 'pine', source: BLANK_PINE };
        this.savedSource = this.doc.libId ? (lib.getScript(this.doc.libId)?.source ?? '') : '';

        this.nameEl = h('span.oc-ed-name', { title: L('Nombre del script', 'Script name') });
        this.dirtyEl = h('span.oc-ed-dirty', { title: L('Cambios sin guardar en la biblioteca', 'Unsaved changes in the library'), text: '●' });
        this.linkEl = h('span.oc-ed-link');
        this.modeSel = h('select.oc-select', { 'aria-label': L('Modo de ejecución', 'Run mode'), 'data-testid': 'editor-mode' });
        for (const lang of ['pine', 'pinets-js'] as ScriptLanguage[]) this.modeSel.append(h('option', { value: lang, text: LANGUAGE_LABEL[lang] }));
        this.modeSel.addEventListener('change', () => this.setLanguage(this.modeSel.value as ScriptLanguage));

        this.codeEl = h('div.oc-ed-code', { 'data-testid': 'editor-code' });
        this.fallback = h('textarea.oc-ed-fallback', { spellcheck: 'false', 'aria-label': L('Código', 'Code') });
        this.consoleEl = h('div.oc-ed-console', { role: 'log', 'aria-live': 'polite', 'data-testid': 'editor-console' });

        const resize = h('div.oc-ed-resize', { title: L('Arrastra para cambiar la altura', 'Drag to change the height') });
        this.wireResize(resize);

        const bar = h(
            'div.oc-ed-bar',
            {},
            h('div.oc-ed-group', {}, icon('oc-code'), this.nameEl, this.dirtyEl, this.modeSel, this.linkEl),
            // The three button groups: inline on desktop (display: contents), one row that
            // scrolls sideways on a phone.
            h(
                'div.oc-ed-actions',
                {},
                h(
                    'div.oc-ed-group',
                    {},
                    btn(L('Nuevo script', 'New script'), { text: L('Nuevo', 'New'), onClick: () => void this.newDoc(), testid: 'ed-new' }),
                    btn(L('Abrir de «Mis indicadores»', 'Open from “My indicators”'), { text: L('Abrir', 'Open'), onClick: () => void this.openFromLibrary(), testid: 'ed-open' }),
                    btn(L('Guardar en «Mis indicadores» (Ctrl+S)', 'Save to “My indicators” (Ctrl+S)'), { text: L('Guardar', 'Save'), onClick: () => void this.saveToLibrary(), testid: 'ed-save' }),
                    btn(L('Duplicar como un script nuevo', 'Duplicate as a new script'), { text: L('Duplicar', 'Duplicate'), onClick: () => void this.duplicate() }),
                    btn(L('Renombrar', 'Rename'), { text: L('Renombrar', 'Rename'), onClick: () => void this.rename() }),
                    btn(L('Importar archivo .pine / .js', 'Import .pine / .js file'), { text: L('Importar', 'Import'), onClick: () => void this.importFiles() }),
                    btn(L('Exportar a archivo', 'Export to file'), { text: L('Exportar', 'Export'), onClick: () => this.exportFile() }),
                ),
                h(
                    'div.oc-ed-group',
                    {},
                    btn(L('Ejecutar: agrega o actualiza el indicador vinculado (Ctrl+Enter)', 'Run: adds or updates the linked indicator (Ctrl+Enter)'), { icon: 'oc-play', text: L('Ejecutar', 'Run'), cls: 'oc-btn-primary', onClick: () => void this.run(), testid: 'ed-run' }),
                    btn(L('Agregar una instancia nueva al gráfico', 'Add a new instance to the chart'), { icon: 'oc-plus', text: L('Agregar al gráfico', 'Add to chart'), onClick: () => void this.addNew(), testid: 'ed-add' }),
                    btn(L('Actualizar el indicador vinculado con este código', 'Update the linked indicator with this code'), { text: L('Actualizar indicador', 'Update indicator'), onClick: () => void this.updateLinked(), testid: 'ed-update' }),
                    btn(L('Eliminar del gráfico el indicador vinculado', 'Remove the linked indicator from the chart'), { icon: 'oc-trash', text: L('Eliminar del gráfico', 'Remove from chart'), onClick: () => this.removeLinked(), testid: 'ed-remove' }),
                    btn(L('Detener la ejecución de scripts de este modo', 'Stop scripts running in this mode'), { icon: 'oc-stop', text: L('Detener', 'Stop'), onClick: () => this.stop(), testid: 'ed-stop' }),
                ),
                h(
                    'div.oc-ed-group',
                    {},
                    btn(L('Copia un prompt para convertir este código a PineTS con una IA', 'Copy a prompt to convert this code to PineTS with an AI'), { icon: 'oc-ai', text: L('Adaptar con IA', 'Adapt with AI'), cls: 'oc-btn-ai', onClick: () => void this.adaptWithAi(), testid: 'ed-ai' }),
                    btn(L('Abrir ChatGPT en una pestaña nueva', 'Open ChatGPT in a new tab'), { text: 'ChatGPT', onClick: () => window.open(AI_LINKS.chatgpt, '_blank', 'noopener,noreferrer') }),
                    btn(L('Abrir Claude en una pestaña nueva', 'Open Claude in a new tab'), { text: 'Claude', onClick: () => window.open(AI_LINKS.claude, '_blank', 'noopener,noreferrer') }),
                ),
            ),
            h(
                'div.oc-ed-group.oc-ed-right',
                {},
                btn(L('Maximizar / restaurar', 'Maximize / restore'), { text: '⤢', onClick: () => this.toggleMaximize() }),
                btn(L('Ocultar editor', 'Hide editor'), { text: '✕', onClick: () => this.close(), testid: 'ed-close' }),
            ),
        );

        const main = h('div.oc-ed-main', {}, this.codeEl, this.consoleEl);
        this.root = h('div.oc-editor', { 'data-testid': 'pine-editor' }, resize, bar, main);
        this.root.style.height = `${Math.max(MIN_H, load<number>('editorHeight', 300))}px`;
        this.root.addEventListener('keydown', (e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault();
                void this.run();
            } else if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) {
                e.preventDefault();
                void this.saveToLibrary();
            }
        });
        this.paintHeader();
        this.log('info', L(`Editor listo · PineTS ${VERSIONS.pinets}. Modo «Pine Script»: v5/v6 nativo. Modo «PineTS (JavaScript)»: requiere tu permiso y corre aislado.`, `Editor ready · PineTS ${VERSIONS.pinets}. “Pine Script” mode: native v5/v6. “PineTS (JavaScript)” mode: needs your permission and runs isolated.`));

        ctx.fullscreen.onDidChange((on) => {
            if (on && this.isOpen) {
                this.hiddenByFullscreen = true;
                this.detach();
            } else if (!on && this.hiddenByFullscreen) {
                this.hiddenByFullscreen = false;
                this.attach();
            }
        });
    }

    get isOpen(): boolean {
        return this.undock !== null;
    }

    // ── Docking ─────────────────────────────────────────────────────────────────────
    private attach(): void {
        if (this.undock) return;
        this.undock = this.ctx.dockStrip(this.root, { position: 'above-bottombar' });
        if (this.maximized) this.undock.cover(true);
        void this.ensureEditor();
        requestAnimationFrame(() => this.editor?.layout());
    }

    private detach(): void {
        this.undock?.();
        this.undock = null;
    }

    open(): void {
        this.attach();
        save('editorOpen', true);
        setTimeout(() => this.editor?.focus(), 50);
    }

    close(): void {
        this.persistDoc();
        this.detach();
        save('editorOpen', false);
    }

    toggle(): void {
        if (this.isOpen) this.close();
        else this.open();
    }

    private toggleMaximize(): void {
        this.maximized = !this.maximized;
        this.undock?.cover(this.maximized);
        requestAnimationFrame(() => this.editor?.layout());
    }

    private wireResize(handle: HTMLElement): void {
        handle.addEventListener('pointerdown', (e) => {
            e.preventDefault();
            const startY = e.clientY;
            const startH = this.root.getBoundingClientRect().height;
            const move = (ev: PointerEvent): void => {
                const next = Math.min(window.innerHeight - 160, Math.max(MIN_H, startH + (startY - ev.clientY)));
                this.root.style.height = `${next}px`;
                this.editor?.layout();
            };
            const up = (): void => {
                window.removeEventListener('pointermove', move);
                window.removeEventListener('pointerup', up);
                save('editorHeight', Math.round(this.root.getBoundingClientRect().height));
            };
            window.addEventListener('pointermove', move);
            window.addEventListener('pointerup', up);
        });
    }

    // ── Monaco ──────────────────────────────────────────────────────────────────────
    private async ensureEditor(): Promise<void> {
        if (this.editor || this.monaco || this.fallback.isConnected) return;
        // Monaco is not built for phones (typing and pasting through Android keyboards
        // misbehave): on a small touch screen the plain text editor is used instead.
        if (isSmallTouchScreen()) {
            this.useFallback();
            return;
        }
        this.codeEl.append(h('div.oc-ed-loading', { text: L('Cargando editor…', 'Loading editor…') }));
        try {
            const monaco = await loadMonaco();
            this.monaco = monaco;
            this.codeEl.replaceChildren();
            this.editor = monaco.editor.create(this.codeEl, {
                value: this.doc.source,
                language: this.monacoLanguage(),
                theme: document.documentElement.dataset.ocTheme === 'light' ? 'oc-light' : 'oc-dark',
                automaticLayout: true,
                minimap: { enabled: false },
                fontSize: 13,
                fontFamily: "'JetBrains Mono', 'Cascadia Code', Consolas, 'Courier New', monospace",
                tabSize: 4,
                insertSpaces: true,
                scrollBeyondLastLine: false,
                renderWhitespace: 'selection',
                lineNumbers: 'on',
                wordWrap: 'off',
                fixedOverflowWidgets: true,
            });
            this.editor.onDidChangeModelContent(() => {
                this.doc.source = this.editor!.getValue();
                this.paintHeader();
                window.clearTimeout(this.saveTimer);
                this.saveTimer = window.setTimeout(() => this.persistDoc(), 600);
            });
            new MutationObserver(() => {
                monaco.editor.setTheme(document.documentElement.dataset.ocTheme === 'light' ? 'oc-light' : 'oc-dark');
            }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-oc-theme'] });
        } catch (err) {
            // Monaco failed to load: keep a plain textarea so the editor still works.
            console.error('[editor] Monaco no cargó', err);
            this.useFallback();
            this.log('warn', L('No se pudo cargar Monaco; se usa un editor de texto simple.', 'Monaco could not load; using a plain text editor.'));
        }
    }

    /** The plain textarea editor (phones, or when Monaco cannot load). */
    private useFallback(): void {
        this.codeEl.replaceChildren(this.fallback);
        this.fallback.value = this.doc.source;
        this.fallback.addEventListener('input', () => {
            this.doc.source = this.fallback.value;
            this.paintHeader();
            this.persistDoc();
        });
    }

    private monacoLanguage(): string {
        return this.doc.language === 'pinets-js' ? 'javascript' : 'pine';
    }

    private source(): string {
        if (this.editor) return this.editor.getValue();
        if (this.fallback.isConnected) return this.fallback.value;
        return this.doc.source;
    }

    private setSource(source: string): void {
        this.doc.source = source;
        if (this.editor) {
            const model = this.editor.getModel();
            if (model && this.monaco) this.monaco.editor.setModelLanguage(model, this.monacoLanguage());
            this.editor.setValue(source);
        } else this.fallback.value = source;
        this.clearMarkers();
    }

    private setLanguage(language: ScriptLanguage): void {
        this.doc.language = language;
        const model = this.editor?.getModel();
        if (model && this.monaco) this.monaco.editor.setModelLanguage(model, this.monacoLanguage());
        this.paintHeader();
        this.persistDoc();
        const problem = modeProblem(this.source(), language);
        if (problem) this.log('warn', problem);
    }

    // ── Document state ─────────────────────────────────────────────────────────────
    private persistDoc(): void {
        this.doc.source = this.source();
        save('editorDoc', this.doc);
    }

    private loadDoc(doc: EditorDoc): void {
        this.doc = { ...doc };
        this.savedSource = doc.libId ? (lib.getScript(doc.libId)?.source ?? '') : '';
        this.modeSel.value = doc.language;
        this.setSource(doc.source);
        this.lastError = null;
        this.paintHeader();
        this.persistDoc();
        if (!this.isOpen) this.open();
    }

    private linked(): IndicatorHandle | null {
        if (!this.doc.linkedId) return null;
        return this.ctx.chart.indicators().find((i) => i.id === this.doc.linkedId) ?? null;
    }

    private paintHeader(): void {
        this.nameEl.textContent = this.doc.name;
        this.modeSel.value = this.doc.language;
        const dirty = this.doc.libId ? this.source() !== this.savedSource : true;
        this.dirtyEl.style.visibility = dirty ? 'visible' : 'hidden';
        const l = this.linked();
        this.linkEl.textContent = l ? `${L('vinculado', 'linked')}: ${parseMeta(l.source ?? '').title}` : L('sin vincular al gráfico', 'not linked to the chart');
        this.linkEl.classList.toggle('on', !!l);
    }

    private async confirmDiscard(): Promise<boolean> {
        const dirty = this.doc.libId ? this.source() !== this.savedSource : this.source().trim() !== '' && this.source() !== BLANK_PINE && this.source() !== BLANK_JS;
        if (!dirty) return true;
        return confirmDialog(this.ctx.host, L('Cambios sin guardar', 'Unsaved changes'), L(`«${this.doc.name}» tiene cambios que no guardaste en «Mis indicadores». ¿Descartarlos?`, `“${this.doc.name}” has changes you did not save to “My indicators”. Discard them?`), L('Descartar', 'Discard'), true);
    }

    // ── Console ─────────────────────────────────────────────────────────────────────
    log(kind: LogKind, text: string): void {
        const time = new Date().toLocaleTimeString(DATE_LOCALE, { hour12: false });
        const prefix = { info: 'ℹ', ok: '✔', warn: '⚠', error: '✖' }[kind];
        const line = h(`div.oc-log.oc-log-${kind}`, {}, h('span.oc-log-time', { text: time }), h('span', { text: `${prefix} ${text}` }));
        this.consoleEl.append(line);
        while (this.consoleEl.childElementCount > 200) this.consoleEl.firstElementChild?.remove();
        this.consoleEl.scrollTop = this.consoleEl.scrollHeight;
    }

    private clearMarkers(): void {
        const model = this.editor?.getModel();
        if (model && this.monaco) this.monaco.editor.setModelMarkers(model, 'oc', []);
    }

    private reportError(prefix: string, message: string): void {
        this.lastError = message;
        const pos = /\bat (\d+):(\d+)\b/.exec(message) ?? /\bline (\d+)(?:[:, ]+col(?:umn)? (\d+))?/i.exec(message) ?? /\blínea (\d+)/i.exec(message);
        const where = pos ? ` (${L('línea', 'line')} ${pos[1]}${pos[2] ? `, ${L('columna', 'column')} ${pos[2]}` : ''})` : '';
        this.log('error', `${prefix}${where}: ${message}`);
        const model = this.editor?.getModel();
        if (model && this.monaco && pos) {
            const line = Math.min(model.getLineCount(), Math.max(1, Number(pos[1])));
            const col = pos[2] ? Math.max(1, Number(pos[2])) : 1;
            this.monaco.editor.setModelMarkers(model, 'oc', [
                { severity: this.monaco.MarkerSeverity.Error, message, startLineNumber: line, startColumn: col, endLineNumber: line, endColumn: model.getLineMaxColumn(line) },
            ]);
            this.editor?.revealLineInCenter(line);
        }
        if (/is not a function|is not defined|not supported|unsupported|no soportad/i.test(message)) {
            this.log('info', L('Parece una función que PineTS no soporta. Puedes usar «Adaptar con IA» para generar una versión compatible.', 'This looks like a function PineTS does not support. You can use “Adapt with AI” to generate a compatible version.'));
        }
    }

    private watch(handle: IndicatorHandle): void {
        this.errorSub?.();
        const offErr = handle.on('error', ({ error }) => {
            if (handle.id === this.doc.linkedId) this.reportError(L('Error de ejecución', 'Runtime error'), error.message);
        });
        const offRun = this.ctx.chart.on('script:run', (run) => {
            if (run.id !== handle.id) return;
            for (const w of run.warnings ?? []) this.log('warn', `${L('Aviso del motor', 'Engine warning')}${w.method ? ` (${w.method})` : ''}: ${w.message}`);
        });
        this.errorSub = () => {
            offErr();
            offRun();
        };
    }

    // ── Run actions ─────────────────────────────────────────────────────────────────
    private async gate(source: string): Promise<boolean> {
        const problem = modeProblem(source, this.doc.language);
        if (problem) {
            this.reportError(L('No se puede ejecutar', 'Cannot run'), problem);
            return false;
        }
        if (this.doc.language === 'pinets-js' && !(await ensureConsent(this.ctx.host, source, parseMeta(source).title))) {
            this.log('warn', L('Ejecución cancelada: no se dio permiso para ejecutar JavaScript.', 'Run cancelled: permission to run JavaScript was not given.'));
            return false;
        }
        return true;
    }

    async run(): Promise<void> {
        if (this.linked()) return this.updateLinked();
        return this.addNew();
    }

    async addNew(): Promise<void> {
        const source = this.source();
        this.clearMarkers();
        if (!(await this.gate(source))) return;
        const title = parseMeta(source).title;
        this.log('info', L(`Ejecutando «${title}» (${LANGUAGE_LABEL[this.doc.language]})…`, `Running “${title}” (${LANGUAGE_LABEL[this.doc.language]})…`));
        const t0 = performance.now();
        const res = await addScript(this.ctx.chart, source, { language: this.doc.language, libId: this.doc.libId });
        if (!res.ok || !res.handle) {
            this.reportError('Error', res.error ?? 'desconocido');
            return;
        }
        this.lastError = null;
        this.doc.linkedId = res.handle.id;
        this.watch(res.handle);
        this.persistDoc();
        this.paintHeader();
        this.ctx.stateChanged();
        this.log('ok', L(`«${title}» agregado al gráfico en ${Math.round(performance.now() - t0)} ms.`, `“${title}” added to the chart in ${Math.round(performance.now() - t0)} ms.`));
        this.logDataNotes(source);
    }

    /** What the script asks for that the app lacks, and which macro series are approximations. */
    private logDataNotes(source: string): void {
        const missing = dataWarning(source);
        if (missing) this.log('warn', missing);
        const approx = macroNote(source, true);
        if (approx) this.log('info', approx);
    }

    async updateLinked(): Promise<void> {
        const handle = this.linked();
        if (!handle) {
            this.log('warn', L('No hay un indicador vinculado en este gráfico. Usa «Ejecutar» o «Agregar al gráfico».', 'There is no linked indicator on this chart. Use “Run” or “Add to chart”.'));
            return;
        }
        if ((handle.language ?? 'pine') !== this.doc.language) {
            this.log('warn', L(`El indicador vinculado corre en modo «${LANGUAGE_LABEL[(handle.language as ScriptLanguage) ?? 'pine']}». Para cambiar de modo, agrégalo como instancia nueva.`, `The linked indicator runs in “${LANGUAGE_LABEL[(handle.language as ScriptLanguage) ?? 'pine']}” mode. To change mode, add it as a new instance.`));
            return;
        }
        const source = this.source();
        this.clearMarkers();
        if (!(await this.gate(source))) return;
        this.log('info', L('Actualizando el indicador vinculado…', 'Updating the linked indicator…'));
        const res = await updateScript(handle, source);
        if (!res.ok) {
            this.reportError(L('Error al actualizar (sigue corriendo la versión anterior)', 'Update failed (the previous version keeps running)'), res.error ?? L('desconocido', 'unknown'));
            return;
        }
        this.lastError = null;
        this.ctx.stateChanged();
        this.paintHeader();
        this.log('ok', L(`Indicador «${parseMeta(source).title}» actualizado.`, `Indicator “${parseMeta(source).title}” updated.`));
        this.logDataNotes(source);
    }

    removeLinked(): void {
        const handle = this.linked();
        if (!handle) {
            this.log('warn', L('No hay un indicador vinculado en este gráfico.', 'There is no linked indicator on this chart.'));
            return;
        }
        handle.remove();
        this.doc.linkedId = undefined;
        this.errorSub?.();
        this.persistDoc();
        this.paintHeader();
        this.ctx.stateChanged();
        this.log('ok', L('Indicador eliminado del gráfico.', 'Indicator removed from the chart.'));
    }

    stop(): void {
        const lang = this.doc.language;
        const n = stopScripts(lang, L('Ejecución detenida por el usuario.', 'Run stopped by the user.'));
        const linked = this.linked();
        if (linked) linked.setVisible(false);
        // The unit is shared by the scripts of this mode: restart the others in a fresh one.
        for (const h of appScripts(this.ctx.chart)) {
            if (h.id === linked?.id || (h.language ?? 'pine') !== lang || !h.visible) continue;
            h.setVisible(false);
            h.setVisible(true);
        }
        this.log(n ? 'ok' : 'info', n ? L(`Ejecución detenida (${LANGUAGE_LABEL[lang]}). El indicador vinculado quedó oculto; vuelve a mostrarlo o pulsa «Ejecutar».`, `Run stopped (${LANGUAGE_LABEL[lang]}). The linked indicator is hidden; show it again or press “Run”.`) : L('No había ejecuciones activas en este modo.', 'There were no active runs in this mode.'));
    }

    // ── Library actions ─────────────────────────────────────────────────────────────
    async newDoc(language?: ScriptLanguage): Promise<void> {
        if (!(await this.confirmDiscard())) return;
        const lang = language ?? this.doc.language;
        this.loadDoc({ name: lang === 'pine' ? L('Mi indicador', 'My indicator') : L('Mi indicador JS', 'My JS indicator'), language: lang, source: lang === 'pine' ? BLANK_PINE : BLANK_JS });
        this.log('info', L('Script nuevo.', 'New script.'));
    }

    async openFromLibrary(): Promise<void> {
        const pick = await pickDialog(this.ctx.host, L('Abrir de «Mis indicadores»', 'Open from “My indicators”'), lib.scripts(), (s) => ({
            label: `${s.favorite ? '★ ' : ''}${s.name}`,
            detail: `${LANGUAGE_LABEL[s.language]} · ${categoryLabel(s.category)} · ${fmtDate(s.updatedAt)}`,
        }));
        if (pick) await this.openLibraryScript(pick.id);
    }

    async openLibraryScript(id: string, linkedId?: string): Promise<void> {
        const s = lib.getScript(id);
        if (!s) return;
        if (this.doc.libId !== id && !(await this.confirmDiscard())) return;
        this.loadDoc({ libId: s.id, name: s.name, language: s.language, source: s.source, linkedId });
        this.log('info', L(`Abierto «${s.name}».`, `Opened “${s.name}”.`));
    }

    /** Open the code behind a chart indicator (legend action). */
    async openIndicator(handle: { id: string; source?: string; language?: string; title: string }): Promise<void> {
        if (!handle.source) return;
        if (!(await this.confirmDiscard())) return;
        const libId = libraryIdOf(handle.id);
        const libScript = libId ? lib.getScript(libId) : undefined;
        this.loadDoc({
            libId: libScript?.id,
            name: libScript?.name ?? parseMeta(handle.source).title,
            language: handle.language === 'pinets-js' ? 'pinets-js' : 'pine',
            source: handle.source,
            linkedId: handle.id,
        });
        this.log('info', L(`Editando el código de «${parseMeta(handle.source).title}» (vinculado al gráfico).`, `Editing the code of “${parseMeta(handle.source).title}” (linked to the chart).`));
    }

    async saveToLibrary(): Promise<void> {
        const source = this.source();
        if (this.doc.libId && lib.getScript(this.doc.libId)) {
            lib.updateScript(this.doc.libId, { source, language: this.doc.language, name: this.doc.name });
        } else {
            const name = await promptDialog(this.ctx.host, L('Guardar en «Mis indicadores»', 'Save to “My indicators”'), L('Nombre', 'Name'), this.doc.name === L('Mi indicador', 'My indicator') ? parseMeta(source).title : this.doc.name);
            if (!name) return;
            const s = lib.createScript({ name, source, language: this.doc.language, category: parseMeta(source).kind === 'strategy' ? 'Estrategias' : 'Otros' });
            this.doc.libId = s.id;
            this.doc.name = s.name;
        }
        this.savedSource = source;
        this.persistDoc();
        this.paintHeader();
        this.log('ok', L(`Guardado en «Mis indicadores» como «${this.doc.name}».`, `Saved to “My indicators” as “${this.doc.name}”.`));
        this.ctx.toast(`${L('Guardado', 'Saved')}: ${this.doc.name}`, 'success');
    }

    async duplicate(): Promise<void> {
        const name = await promptDialog(this.ctx.host, L('Duplicar script', 'Duplicate script'), L('Nombre de la copia', 'Name of the copy'), `${this.doc.name} (${L('copia', 'copy')})`);
        if (!name) return;
        const s = lib.createScript({ name, source: this.source(), language: this.doc.language });
        this.loadDoc({ libId: s.id, name: s.name, language: s.language, source: s.source });
        this.log('ok', L(`Copia creada: «${s.name}».`, `Copy created: “${s.name}”.`));
    }

    async rename(): Promise<void> {
        const name = await promptDialog(this.ctx.host, L('Renombrar script', 'Rename script'), L('Nombre', 'Name'), this.doc.name);
        if (!name) return;
        this.doc.name = name;
        if (this.doc.libId) lib.updateScript(this.doc.libId, { name });
        this.persistDoc();
        this.paintHeader();
        this.log('ok', L(`Renombrado a «${name}».`, `Renamed to “${name}”.`));
    }

    async importFiles(): Promise<void> {
        const files = await pickFile('.pine,.txt,.js,.ts', true);
        let last: lib.LibraryScript | null = null;
        for (const f of files) {
            if (f.size > 2_000_000) {
                this.log('error', L(`«${f.name}» es demasiado grande (máx. 2 MB).`, `“${f.name}” is too large (max 2 MB).`));
                continue;
            }
            const source = await f.text();
            const language = lib.languageOfFile(f.name, source);
            last = lib.createScript({ name: f.name.replace(/\.(pine|txt|js|ts)$/i, ''), source, language });
            this.log('ok', L(`Importado «${f.name}» (${LANGUAGE_LABEL[language]}) en «Mis indicadores».`, `Imported “${f.name}” (${LANGUAGE_LABEL[language]}) into “My indicators”.`));
        }
        if (last) await this.openLibraryScript(last.id);
    }

    exportFile(): void {
        downloadText(lib.safeFileName(this.doc.name) + lib.fileExtension(this.doc.language), this.source());
        this.log('ok', L('Archivo exportado.', 'File exported.'));
    }

    async adaptWithAi(): Promise<void> {
        const ok = await copyAiPrompt(this.source(), this.lastError);
        if (ok) {
            this.log('ok', L('Prompt «Adaptar con IA» copiado al portapapeles (incluye versión de PineTS, error y código). Pégalo en ChatGPT o Claude; luego pega aquí el código devuelto y usa el modo «PineTS (JavaScript)» si te devuelve JavaScript.', '“Adapt with AI” prompt copied to the clipboard (with the PineTS version, the error and the code). Paste it into ChatGPT or Claude; then paste the returned code here and use “PineTS (JavaScript)” mode if it returns JavaScript.'));
            this.ctx.toast(L('Prompt copiado al portapapeles', 'Prompt copied to the clipboard'), 'success');
        } else {
            this.log('error', L('No se pudo copiar al portapapeles.', 'Could not copy to the clipboard.'));
        }
    }
}

let current: PineEditor | null = null;
export const editor = (): PineEditor | null => current;

export function registerEditor(): void {
    registerWidgetAttachment({
        id: 'oc.editor',
        mount(ctx) {
            current = new PineEditor(ctx);
            if (load<boolean>('editorOpen', false)) setTimeout(() => current?.open(), 0);
            return () => {
                current?.close();
                current = null;
            };
        },
    });
    registerWidgetAction({
        id: 'oc.editor',
        target: 'topbar',
        align: 'left',
        icon: 'oc-code',
        label: L('Editor Pine', 'Pine editor'),
        run: () => current?.toggle(),
    });
    registerLegendAction({
        id: 'oc.edit-code',
        icon: 'oc-code',
        tooltip: L('Editar código', 'Edit code'),
        order: -10,
        when: (ind) => typeof ind.source === 'string',
        run: (_ctx, ind) => void current?.openIndicator(ind),
    });
}
