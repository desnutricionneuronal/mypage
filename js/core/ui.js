/* Componentes de interfaz compartidos (estética DictadoXD):
   diálogos, menús contextuales, avisos, selector de archivos y de carpetas,
   chips de etiquetas y selector de color. */
(function () {
  'use strict';
  const DX = window.DX, U = DX.util, h = U.h;
  const UI = (DX.ui = {});
  const layer = () => document.getElementById('overlay-layer');

  /* ---------------- Diálogo genérico ---------------- */
  UI.dialog = ({ title, icon = '✿', body, actions = [{ label: 'Aceptar', kind: 'primary' }], width, onClose }) => {
    const footer = h('div.dlg-actions');
    const box = h('div.dlg', { role: 'dialog', 'aria-modal': 'true', 'aria-label': title, style: width ? { width: `min(${width}px, calc(100vw - 24px))` } : null },
      h('div.dlg-head', h('span.dlg-icon', icon), h('b', title), h('button.dlg-x', { type: 'button', 'aria-label': 'Cerrar', title: 'Cerrar', on: { click: () => close() } }, '×')),
      h('div.dlg-body', body), footer);
    const back = h('div.dlg-back', box);
    let closed = false;
    const close = (result) => {
      if (closed) return; closed = true;
      back.remove(); document.removeEventListener('keydown', onKey, true);
      if (onClose) onClose(result);
    };
    for (const a of actions) {
      footer.append(h(`button.btn${a.kind ? '.' + a.kind : ''}`, { type: 'button', on: { click: async () => {
        const r = a.run ? await a.run() : undefined;
        if (r !== false) close(a.value);
      } } }, a.label));
    }
    const onKey = e => {
      if (e.key === 'Escape') { e.stopPropagation(); close(); }
      if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'file') { const p = footer.querySelector('.btn.primary'); if (p) { e.preventDefault(); p.click(); } }
    };
    document.addEventListener('keydown', onKey, true);
    back.addEventListener('pointerdown', e => { if (e.target === back) close(); });
    layer().append(back);
    setTimeout(() => { const f = box.querySelector('input:not([type=hidden]):not([hidden]),textarea,select'); if (f) { f.focus(); if (f.select) f.select(); } }, 30);
    return { close, el: box };
  };
  UI.prompt = ({ title, label, value = '', placeholder = '', okLabel = 'Aceptar', icon = '✎' }) => new Promise(resolve => {
    const input = h('input.inp', { type: 'text', value, placeholder });
    let result = null;
    UI.dialog({ title, icon, body: h('label.fld', h('span', label || ''), input),
      actions: [{ label: 'Cancelar' }, { label: okLabel, kind: 'primary', run: () => { result = input.value.trim(); if (!result) { input.focus(); return false; } } }],
      onClose: () => resolve(result) });
  });
  UI.confirm = ({ title, message, okLabel = 'Aceptar', danger = false, icon = '❔' }) => new Promise(resolve => {
    let ok = false;
    UI.dialog({ title, icon, body: h('p.dlg-msg', message),
      actions: [{ label: 'Cancelar' }, { label: okLabel, kind: danger ? 'danger' : 'primary', run: () => { ok = true; } }],
      onClose: () => resolve(ok) });
  });

  /* ---------------- Menú contextual ---------------- */
  let openMenu = null;
  UI.menu = (x, y, items) => {
    if (openMenu) openMenu.remove();
    const m = h('div.ctx-menu', { role: 'menu' }, items.filter(Boolean).map(it => it === '-' ? h('hr') :
      h('button.ctx-item', { type: 'button', disabled: !!it.disabled, class: it.danger ? 'ctx-item danger' : 'ctx-item', on: { click: () => { close(); it.run && it.run(); } } },
        h('span.ctx-ic', it.icon || ''), h('span', it.label))));
    const close = () => { m.remove(); openMenu = null; document.removeEventListener('pointerdown', outside, true); };
    const outside = e => { if (!m.contains(e.target)) close(); };
    layer().append(m); openMenu = m;
    const r = m.getBoundingClientRect();
    m.style.left = `${Math.min(x, innerWidth - r.width - 6)}px`;
    m.style.top = `${Math.min(y, innerHeight - r.height - 6)}px`;
    setTimeout(() => document.addEventListener('pointerdown', outside, true), 0);
    return close;
  };

  /* ---------------- Avisos ---------------- */
  UI.toast = (msg, kind = 'info') => {
    let box = document.getElementById('toasts');
    if (!box) { box = h('div#toasts'); document.body.append(box); }
    const t = h(`div.toast.${kind}`, msg);
    box.append(t);
    setTimeout(() => t.classList.add('out'), 3200);
    setTimeout(() => t.remove(), 3700);
  };

  /* ---------------- Chips y colores ---------------- */
  const TYPE_ICON = { subject: '📚', folder: '📁', custom: '🏷' };
  UI.tagChip = (info, opts = {}) => {
    if (!info) return null;
    const chip = h(opts.onClick ? 'button.chip' : 'span.chip', { type: opts.onClick ? 'button' : null, title: `${info.name} · ${info.type === 'subject' ? 'materia' : info.type === 'folder' ? 'carpeta' : 'etiqueta'}`,
      style: { '--c': info.color }, on: opts.onClick ? { click: opts.onClick } : null },
      h('span.chip-ic', TYPE_ICON[info.type] || '🏷'), h('span.chip-t', info.name));
    if (opts.active) chip.classList.add('on');
    if (opts.onRemove) chip.append(h('button.chip-x', { type: 'button', title: 'Quitar', 'aria-label': `Quitar ${info.name}`, on: { click: e => { e.stopPropagation(); opts.onRemove(); } } }, '×'));
    return chip;
  };
  UI.colorRow = (current, onPick) => {
    const row = h('div.color-row');
    const paint = sel => row.querySelectorAll('.sw').forEach(s => s.classList.toggle('on', s.dataset.c === sel));
    for (const c of U.PALETTE) row.append(h('button.sw', { type: 'button', title: c, dataset: { c }, style: { background: c }, on: { click: () => { paint(c); onPick(c); } } }));
    const custom = h('input.sw-custom', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(current || '') ? current : '#f29bb8', title: 'Otro color', on: { input: () => { paint(null); onPick(custom.value); } } });
    row.append(custom); paint(current);
    return row;
  };

  /* ---------------- Árbol de carpetas reutilizable ---------------- */
  UI.folderTree = ({ selected = null, onSelect, rootLabel = 'Mi unidad', dropTargets = false }) => {
    const wrap = h('div.ftree');
    const open = new Set(D().folderPath(selected).map(f => f.id));
    const render = () => {
      U.clear(wrap);
      const node = (id, name, depth, folder) => {
        const kids = D().childFolders(id);
        const row = h('div.ft-row', { class: `ft-row${(selected || null) === (id || null) ? ' on' : ''}`, style: { paddingLeft: `${6 + depth * 14}px` }, dataset: { folder: id || '' } },
          h('button.ft-tog', { type: 'button', 'aria-label': 'Expandir', style: { visibility: kids.length ? 'visible' : 'hidden' }, on: { click: e => { e.stopPropagation(); open.has(id) ? open.delete(id) : open.add(id); render(); } } }, open.has(id) || !id ? '▾' : '▸'),
          h('span.ft-ic', { html: id ? U.icon(folder.isSubject ? 'subject' : 'folder', D().folderColor(folder)) : U.icon('folder', '#83cadd') }),
          h('span.ft-name', name));
        row.addEventListener('click', () => { selected = id; render(); onSelect && onSelect(id); });
        if (dropTargets) DX.dnd.folderTarget(row, id);
        wrap.append(row);
        if (!id || open.has(id)) for (const k of kids) node(k.id, k.name, depth + 1, k);
      };
      node(null, rootLabel, 0, null);
    };
    render();
    return { el: wrap, render, select: id => { selected = id; for (const f of D().folderPath(id)) open.add(f.id); render(); } };
  };
  const D = () => DX.data;

  UI.pickFolder = ({ title = 'Elegir carpeta', okLabel = 'Elegir', current = null } = {}) => new Promise(resolve => {
    let sel = current, result;
    const tree = UI.folderTree({ selected: sel, onSelect: id => { sel = id; } });
    UI.dialog({ title, icon: '📁', width: 420, body: h('div.pick-tree', tree.el),
      actions: [{ label: 'Cancelar' }, { label: okLabel, kind: 'primary', run: () => { result = sel; } }],
      onClose: () => resolve(result) });
  });

  /* Selector de archivos/notas ya guardados (no crea copias: devuelve referencias por ID). */
  UI.pickItems = ({ title = 'Elegir de Spacebook / Explorador', okLabel = 'Adjuntar' } = {}) => new Promise(resolve => {
    let folder = null; const chosen = new Map(); let result = [];
    const list = h('div.pick-list');
    const count = h('span.small');
    const renderList = () => {
      U.clear(list);
      const items = D().itemsIn(folder).filter(x => x.ref.kind !== 'folder');
      if (!items.length) list.append(h('p.empty', 'No hay archivos ni notas en esta carpeta.'));
      for (const it of items) {
        const k = D().refKey(it.ref);
        const cb = h('input', { type: 'checkbox', checked: chosen.has(k), on: { change: () => { cb.checked ? chosen.set(k, it.ref) : chosen.delete(k); count.textContent = `${chosen.size} seleccionado(s)`; } } });
        list.append(h('label.pick-item', cb, h('span.pi-ic', { html: D().iconFor(it.ref) }), h('span.pi-name', D().itemName(it.ref)), it.linked ? h('span.badge.link', '🔗 vínculo') : null));
      }
    };
    const tree = UI.folderTree({ selected: null, onSelect: id => { folder = id; renderList(); } });
    renderList(); count.textContent = '0 seleccionado(s)';
    UI.dialog({ title, icon: '📎', width: 680, body: h('div.picker', h('div.pick-tree', tree.el), h('div.pick-right', list, count)),
      actions: [{ label: 'Cancelar' }, { label: okLabel, kind: 'primary', run: () => { result = [...chosen.values()]; } }],
      onClose: () => resolve(result) });
  });
})();
