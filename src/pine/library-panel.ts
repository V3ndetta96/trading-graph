// Side panel «Mis indicadores»: search, categories, favorites, and per-script actions.
import { registerSidePanel, type WidgetContext } from '@luxalgo/vela/plugin';
import { Dialog } from '@luxalgo/vela/ui';
import { workspace } from '../app/app';
import { downloadText, pickFile } from '../app/storage';
import { btn, confirmDialog, fmtDate, h } from '../app/ui';
import { editor } from './editor';
import * as lib from './library';
import { LANGUAGE_LABEL, addScript, dataWarning, ensureConsent, macroNote, parseMeta } from './scripts';
import { categoryLabel, t } from '../app/i18n';

/** Add a library script to the active chart (used by the panel and the indicator picker). */
export async function addLibraryScript(ctx: WidgetContext, id: string): Promise<boolean> {
    const s = lib.getScript(id);
    if (!s) return false;
    if (s.language === 'pinets-js' && !(await ensureConsent(ctx.host, s.source, parseMeta(s.source).title))) return false;
    const res = await addScript(ctx.chart, s.source, { language: s.language, libId: s.id });
    if (res.ok) {
        ctx.stateChanged();
        const missing = dataWarning(s.source);
        const approx = macroNote(s.source, false);
        if (missing) workspace()?.toast(`«${s.name}»: ${missing}`, 'info', 12_000);
        else if (approx) workspace()?.toast(`${t('Agregado', 'Added')}: ${s.name}. ${approx}`, 'info', 10_000);
        else ctx.toast(`${t('Agregado', 'Added')}: ${s.name}`, 'success');
        return true;
    }
    ctx.toast(t(`Error en «${s.name}»: ${res.error}`, `Error in “${s.name}”: ${res.error}`), 'error');
    return false;
}

function editDetails(ctx: WidgetContext, s: lib.LibraryScript): void {
    const name = h('input.oc-input', { type: 'text', value: s.name });
    const desc = h('textarea.oc-input', { rows: 3 });
    desc.value = s.description;
    const cat = h('select.oc-select');
    for (const c of lib.CATEGORIES) cat.append(h('option', { value: c, text: categoryLabel(c), selected: c === s.category }));
    const body = h('div.oc-form', {}, h('label.oc-field', {}, h('span', { text: t('Nombre', 'Name') }), name), h('label.oc-field', {}, h('span', { text: t('Descripción', 'Description') }), desc), h('label.oc-field', {}, h('span', { text: t('Categoría', 'Category') }), cat));
    const ok = h('button.oc-btn.oc-btn-primary', { type: 'button', text: t('Guardar', 'Save') });
    const cancel = h('button.oc-btn', { type: 'button', text: t('Cancelar', 'Cancel') });
    const dlg: Dialog = new Dialog({ title: t('Datos del script', 'Script details'), content: body, footer: h('div.oc-dialog-actions', {}, cancel, ok), host: ctx.host, onOpenChange: (o) => !o && setTimeout(() => dlg.destroy(), 300) });
    cancel.onclick = () => dlg.hide();
    ok.onclick = () => {
        lib.updateScript(s.id, { name: name.value.trim() || s.name, description: desc.value.trim(), category: cat.value });
        dlg.hide();
    };
    dlg.show();
}

export function registerLibraryPanel(): void {
    registerSidePanel({
        id: 'oc.library',
        title: t('Mis indicadores', 'My indicators'),
        icon: 'oc-library',
        order: 30,
        width: 340,
        resizable: true,
        minWidth: 280,
        maxWidth: 640,
        mount(ctx, body) {
            let query = '';
            let category = '';
            let onlyFav = false;
            body.classList.add('oc-panel');

            const search = h('input.oc-input', { type: 'search', placeholder: t('Buscar por nombre o descripción…', 'Search by name or description…'), 'aria-label': t('Buscar scripts', 'Search scripts'), 'data-testid': 'lib-search' });
            search.addEventListener('input', () => {
                query = search.value.trim().toLowerCase();
                paint();
            });
            const catSel = h('select.oc-select', { 'aria-label': t('Categoría', 'Category') }, h('option', { value: '', text: t('Todas las categorías', 'All categories') }));
            for (const c of lib.CATEGORIES) catSel.append(h('option', { value: c, text: categoryLabel(c) }));
            catSel.addEventListener('change', () => {
                category = catSel.value;
                paint();
            });
            const favBtn = btn(t('Solo favoritos', 'Favorites only'), { icon: 'oc-star', onClick: () => {
                onlyFav = !onlyFav;
                favBtn.classList.toggle('on', onlyFav);
                paint();
            } });
            const toolbar = h(
                'div.oc-panel-tools',
                {},
                h('div.oc-row', {}, search),
                h('div.oc-row', {}, catSel, favBtn),
                h(
                    'div.oc-row.oc-wrap',
                    {},
                    btn(t('Nuevo indicador Pine', 'New Pine indicator'), { icon: 'oc-plus', text: 'Pine', onClick: () => void editor()?.newDoc('pine') }),
                    btn(t('Nuevo indicador PineTS (JavaScript)', 'New PineTS indicator (JavaScript)'), { icon: 'oc-plus', text: 'JS', onClick: () => void editor()?.newDoc('pinets-js') }),
                    btn(t('Importar archivos .pine / .js / .json', 'Import .pine / .js / .json files'), { text: t('Importar', 'Import'), onClick: () => void importFiles() }),
                    btn(t('Exportar toda la biblioteca (.json)', 'Export the whole library (.json)'), { text: t('Exportar', 'Export'), onClick: () => downloadText(`${t('mis-indicadores', 'my-indicators')}-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ app: 'outliners-charts', kind: 'library', scripts: lib.exportLibrary() }, null, 2), 'application/json') }),
                    btn(t('Volver a agregar los ejemplos que falten', 'Add back any missing examples'), { text: t('Ejemplos', 'Examples'), onClick: () => {
                        const n = lib.seedExamples();
                        ctx.toast(n ? t(`${n} ejemplos restaurados`, `${n} examples restored`) : t('Ya están todos los ejemplos', 'All examples are already there'), 'info');
                    } }),
                ),
            );
            const list = h('div.oc-list', { 'data-testid': 'lib-list' });
            body.append(toolbar, list);

            async function importFiles(): Promise<void> {
                const files = await pickFile('.pine,.txt,.js,.ts,.json', true);
                let n = 0;
                for (const f of files) {
                    if (f.size > 5_000_000) continue;
                    const text = await f.text();
                    if (/\.json$/i.test(f.name)) {
                        try {
                            const data = JSON.parse(text) as { scripts?: unknown };
                            n += lib.importLibrary(Array.isArray(data) ? data : data.scripts);
                        } catch {
                            ctx.toast(t(`«${f.name}» no es un JSON válido`, `“${f.name}” is not valid JSON`), 'error');
                        }
                        continue;
                    }
                    lib.createScript({ name: f.name.replace(/\.(pine|txt|js|ts)$/i, ''), source: text, language: lib.languageOfFile(f.name, text) });
                    n++;
                }
                if (n) ctx.toast(t(`${n} script(s) importado(s)`, `${n} script(s) imported`), 'success');
            }

            function paint(): void {
                const items = lib.scripts().filter((s) => {
                    if (onlyFav && !s.favorite) return false;
                    if (category && s.category !== category) return false;
                    if (query && !`${s.name} ${s.description} ${s.category}`.toLowerCase().includes(query)) return false;
                    return true;
                });
                list.replaceChildren();
                if (!items.length) {
                    list.append(h('div.oc-empty', { text: lib.scripts().length ? t('No hay scripts con esos filtros.', 'No scripts match those filters.') : t('Tu biblioteca está vacía. Crea un script o importa archivos .pine.', 'Your library is empty. Create a script or import .pine files.') }));
                    return;
                }
                for (const s of items) {
                    const star = btn(s.favorite ? t('Quitar de favoritos', 'Remove from favorites') : t('Marcar como favorito', 'Mark as favorite'), { icon: s.favorite ? 'oc-star-fill' : 'oc-star', cls: 'oc-star' + (s.favorite ? ' on' : ''), onClick: () => lib.updateScript(s.id, { favorite: !s.favorite }) });
                    const row = h(
                        'div.oc-lib-row',
                        { 'data-testid': 'lib-row', 'data-name': s.name },
                        h(
                            'div.oc-lib-head',
                            {},
                            star,
                            h('div.oc-lib-title', {}, h('b', { text: s.name }), h('span.oc-badge', { text: s.language === 'pine' ? 'Pine' : 'JS' }), h('span.oc-muted', { text: categoryLabel(s.category) })),
                        ),
                        s.description ? h('div.oc-lib-desc', { text: s.description }) : null,
                        h('div.oc-lib-meta', { text: `Creado ${fmtDate(s.createdAt)} · Modificado ${fmtDate(s.updatedAt)}` }),
                        h(
                            'div.oc-lib-actions',
                            {},
                            btn(t('Agregar al gráfico', 'Add to chart'), { icon: 'oc-plus', text: t('Agregar', 'Add'), cls: 'oc-btn-primary', testid: 'lib-add', onClick: () => void addLibraryScript(ctx, s.id) }),
                            btn(t('Abrir en el editor', 'Open in the editor'), { icon: 'oc-code', text: t('Editar', 'Edit'), testid: 'lib-edit', onClick: () => void editor()?.openLibraryScript(s.id) }),
                            btn(t('Nombre, descripción y categoría', 'Name, description and category'), { text: t('Datos', 'Details'), onClick: () => editDetails(ctx, s) }),
                            btn(t('Duplicar', 'Duplicate'), { text: t('Duplicar', 'Duplicate'), onClick: () => lib.duplicateScript(s.id) }),
                            btn(t('Exportar a archivo', 'Export to file'), { text: t('Exportar', 'Export'), onClick: () => downloadText(lib.safeFileName(s.name) + lib.fileExtension(s.language), s.source) }),
                            btn(t('Eliminar de la biblioteca', 'Delete from library'), { icon: 'oc-trash', cls: 'oc-btn-danger-ghost', onClick: async () => {
                                if (await confirmDialog(ctx.host, t('Eliminar script', 'Delete script'), t(`¿Eliminar «${s.name}» de «Mis indicadores»? Los indicadores ya agregados al gráfico no se quitan.`, `Delete “${s.name}” from “My indicators”? Indicators already on the chart are not removed.`), t('Eliminar', 'Delete'), true)) lib.deleteScript(s.id);
                            } }),
                        ),
                        h('div.oc-lib-lang', { text: LANGUAGE_LABEL[s.language] }),
                    );
                    list.append(row);
                }
            }

            const off = lib.libraryChanged.on(paint);
            paint();
            return { onOpen: paint, destroy: off };
        },
    });
}
