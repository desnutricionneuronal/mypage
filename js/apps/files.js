/* =====================================================================
   Explorador de archivos y Spacebook.
   Son dos aplicaciones con presentaciones distintas sobre los MISMOS
   datos (DX.data): una carpeta creada en Spacebook aparece en el Explorador
   y viceversa. Acciones, selección y arrastre son compartidos.
   ===================================================================== */
(function () {
  'use strict';
  const DX = window.DX, U = DX.util, h = U.h, S = DX.store, D = DX.data, UI = DX.ui;
  const F = (DX.files = {});

  /* ---------------- Acciones compartidas ---------------- */
  F.open = (ref, opts = {}) => {
    const o = D.item(ref); if (!o) return;
    if (ref.kind === 'note') return DX.wm.open('notes', { noteId: ref.id });
    if (ref.kind === 'folder') return DX.wm.open('explorer', { folderId: ref.id });
    if (o.type === 'link') { if (DX.openURL) DX.openURL(o.url); else window.open(o.url, '_blank', 'noopener'); return; }   // Navegador interno (no sale de pantalla completa)
    DX.wm.open('viewer', { fileId: ref.id, page: opts.page || ref.page || 0, taskId: opts.taskId || null });
  };
  F.showLocation = (ref, app = 'explorer') => {
    const o = D.item(ref); if (!o) return;
    const folderId = ref.kind === 'folder' ? o.parentId || null : o.folderId || null;
    DX.wm.open(app, { folderId, select: ref });
  };
  F.newFolder = async (parentId, isSubject) => {
    const name = await UI.prompt({ title: isSubject ? 'Nueva materia' : 'Nueva carpeta', icon: isSubject ? '📚' : '📁', label: 'Nombre', value: isSubject ? '' : 'Nueva carpeta', okLabel: 'Crear' });
    if (name) { const f = await D.createFolder({ name, parentId, isSubject }); UI.toast(`${isSubject ? 'Materia' : 'Carpeta'} «${f.name}» creada.`, 'ok'); return f; }
    return null;
  };
  F.upload = folderId => {
    const input = h('input', { type: 'file', multiple: true, hidden: true });
    input.addEventListener('change', async () => {
      if (!input.files.length) return;
      try { const c = await D.addFiles(input.files, folderId); UI.toast(`${U.plural(c.length, 'archivo guardado', 'archivos guardados')} en «${D.folderName(folderId)}».`, 'ok'); }
      catch (err) { UI.toast(`No se pudo guardar: ${err.message}`, 'error'); }
      input.remove();
    });
    document.body.append(input); input.click();
  };
  F.newLink = async folderId => {
    const url = h('input.inp', { type: 'url', placeholder: 'https://…' });
    const name = h('input.inp', { type: 'text', placeholder: 'Opcional' });
    UI.dialog({ title: 'Guardar enlace', icon: '🔗', width: 440,
      body: h('div.form', h('label.fld', h('span', 'Dirección (URL)'), url), h('label.fld', h('span', 'Nombre'), name)),
      actions: [{ label: 'Cancelar' }, { label: 'Guardar', kind: 'primary', run: async () => {
        if (!url.value.trim()) { url.focus(); return false; }
        await D.addLink({ url: url.value, name: name.value, folderId }); UI.toast('Enlace guardado.', 'ok');
      } }] });
  };
  F.newNote = async folderId => { const n = await D.saveNote(D.newNote(folderId)); DX.wm.open('notes', { noteId: n.id }); };
  F.rename = async ref => {
    const o = D.item(ref); if (!o) return;
    const v = await UI.prompt({ title: 'Cambiar nombre', label: 'Nuevo nombre', value: ref.kind === 'note' ? o.title || '' : o.name, okLabel: 'Guardar' });
    if (!v) return;
    if (ref.kind === 'folder') await D.updateFolder(ref.id, { name: v }); else await D.renameItem(ref, v);
  };
  F.moveTo = async refs => {
    const target = await UI.pickFolder({ title: 'Mover a…', okLabel: 'Mover aquí' });
    if (target === undefined) return;
    const r = await D.moveItems(refs, target);
    if (r.refused) UI.toast('Una carpeta no se puede mover dentro de sí misma.', 'error');
    if (r.moved) UI.toast(`${U.plural(r.moved, 'elemento movido', 'elementos movidos')} a «${D.folderName(target)}».`, 'ok');
  };
  F.linkTo = async refs => {
    const target = await UI.pickFolder({ title: 'Vincular en… (sin mover)', okLabel: 'Vincular aquí' });
    if (target === undefined) return;
    if (!target) { UI.toast('Elegí una carpeta o materia para crear el vínculo.', 'info'); return; }
    const r = await D.linkItems(refs, target);
    UI.toast(r.linked ? `🔗 ${U.plural(r.linked, 'vínculo creado', 'vínculos creados')} en «${D.folderName(target)}».` : 'Nada para vincular (las carpetas solo se mueven).', 'info');
  };
  F.remove = async refs => {
    refs = refs.filter(r => D.item(r)); if (!refs.length) return;
    const folders = refs.filter(r => r.kind === 'folder').length;
    const used = new Set(); for (const r of refs) for (const t of D.usages(r)) used.add(t.title);
    let msg = refs.length === 1 ? `¿Eliminar «${D.itemName(refs[0])}» de forma permanente?` : `¿Eliminar ${refs.length} elementos de forma permanente?`;
    if (folders) msg += ' Se eliminará también todo lo que contengan (los elementos vinculados en otras carpetas se conservan allí).';
    if (used.size) msg += ` Está adjunto en: ${[...used].slice(0, 4).join(', ')}${used.size > 4 ? '…' : ''}; se quitará de esas tareas.`;
    msg += ' No se puede deshacer.';
    if (await UI.confirm({ title: 'Eliminar', icon: '🗑', message: msg, okLabel: 'Eliminar', danger: true })) { await D.deleteItems(refs); UI.toast('Eliminado.', 'ok'); }
  };
  F.showUsages = ref => {
    const tasks = D.usages(ref);
    UI.dialog({ title: `Tareas que usan «${D.itemName(ref)}»`, icon: '📎', width: 420,
      body: tasks.length ? h('div.usage-list', tasks.map(t => h('button.usage', { type: 'button', on: { click: () => DX.wm.open('tasks', { taskId: t.id }) } }, '✓ ', t.title))) : h('p.dlg-msg', 'No está adjunto en ninguna tarea.'),
      actions: [{ label: 'Cerrar', kind: 'primary' }] });
  };
  F.folderColor = async id => {
    const f = S.get('folders', id); if (!f) return;
    let color = D.folderColor(f);
    UI.dialog({ title: `Color de «${f.name}»`, icon: '🎨', width: 380, body: UI.colorRow(color, c => { color = c; }),
      actions: [{ label: 'Cancelar' }, { label: 'Guardar', kind: 'primary', run: () => D.updateFolder(id, { color }) }] });
  };
  F.contextItems = (refs, ctx = {}) => {
    const one = refs.length === 1 ? refs[0] : null;
    const o = one && D.item(one);
    const items = [];
    if (one) items.push({ label: one.kind === 'folder' ? 'Abrir' : 'Abrir', icon: '📂', run: () => (one.kind === 'folder' && ctx.navigate ? ctx.navigate(one.id) : F.open(one)) });
    if (one && ctx.linkedIn) items.push({ label: 'Ir a la ubicación original', icon: '📍', run: () => F.showLocation(one, ctx.app) });
    if (one) items.push({ label: 'Cambiar nombre', icon: '✎', run: () => F.rename(one) });
    items.push({ label: 'Mover a…', icon: '➜', run: () => F.moveTo(refs) });
    if (refs.some(r => r.kind !== 'folder')) items.push({ label: 'Vincular en otra carpeta…', icon: '🔗', run: () => F.linkTo(refs) });
    if (one && ctx.linkedIn) items.push({ label: 'Quitar vínculo de esta carpeta', icon: '⛓', run: () => D.unlinkItem(one, ctx.linkedIn) });
    if (refs.some(r => r.kind !== 'folder') && DX.linkToTasks) items.push({ label: 'Vincular con pendientes…', icon: '📎', run: () => DX.linkToTasks(refs) });
    if (one && one.kind === 'folder') {
      items.push('-', { label: 'Nuevo pendiente en esta carpeta', icon: '📋', run: () => F.newTask(one.id) });
      if (DX.flash) items.push({ label: 'Hacer flashcards de esta carpeta', icon: '🃏', run: () => DX.flash.openFor(one.id, ctx.studioApi) });
      items.push({ label: o.isSubject ? 'Convertir en carpeta común' : 'Marcar como materia', icon: '📚', run: () => D.updateFolder(one.id, { isSubject: !o.isSubject }) });
      items.push({ label: 'Color…', icon: '🎨', run: () => F.folderColor(one.id) });
      items.push({ label: (o.classDays || []).length ? `Días de clase (${D.classDaysText(o.classDays)})…` : 'Días de clase…', icon: '🗓', run: () => F.classDays(one.id) });
    }
    if (one && one.kind !== 'folder') items.push({ label: 'Tareas que lo usan', icon: '📎', run: () => F.showUsages(one) });
    items.push('-', { label: 'Eliminar', icon: '🗑', danger: true, run: () => F.remove(refs) });
    return items;
  };
  F.newMenuItems = folderId => [
    { label: 'Nueva carpeta', icon: '📁', run: () => F.newFolder(folderId, false) },
    { label: 'Nueva materia', icon: '📚', run: () => F.newFolder(folderId, true) },
    '-',
    { label: 'Subir archivos…', icon: '⬆', run: () => F.upload(folderId) },
    { label: 'Guardar enlace…', icon: '🔗', run: () => F.newLink(folderId) },
    { label: 'Nueva nota', icon: '📝', run: () => F.newNote(folderId) },
    { label: 'Nuevo cuaderno', icon: '📓', run: () => DX.notebook && DX.notebook.newIn(folderId) },
    '-',
    { label: folderId ? 'Nuevo pendiente en esta carpeta' : 'Nuevo pendiente', icon: '📋', run: () => F.newTask(folderId) },
  ];
  /** Qué días tenés clase de esta materia/carpeta. En Pendientes, al elegir la fecha límite,
      esos días aparecen marcados con el color de la materia (así sabés cuándo está el profe). */
  F.classDays = folderId => new Promise(resolve => {
    const f = S.get('folders', folderId); if (!f) { resolve(null); return; }
    const sel = new Set(f.classDays || []);
    const color = D.folderColor(f);
    const row = h('div.f-days', { style: { '--fc': color } });
    const paint = () => { U.clear(row); [1, 2, 3, 4, 5, 6, 0].forEach(d => row.append(h('button.f-day', { type: 'button', class: sel.has(d) ? 'f-day on' : 'f-day', 'aria-pressed': String(sel.has(d)),
      on: { click: () => { sel.has(d) ? sel.delete(d) : sel.add(d); paint(); } } }, D.WEEKDAYS[d].slice(0, 3).replace(/^./, c => c.toUpperCase())))); };
    paint();
    let saved = false;
    UI.dialog({ title: `Días de clase · ${f.name}`, icon: '🗓', width: 440,
      body: h('div.form', h('p.small', 'Tocá los días que tenés esta materia. Cuando pongas la fecha límite de un pendiente de acá, esos días se van a ver marcados con el color de la carpeta: así sabés qué días está el profe para entregar.'), row),
      actions: [{ label: 'Cancelar' }, { label: 'Guardar', kind: 'primary', run: async () => {
        await D.updateFolder(folderId, { classDays: [...sel].sort() }); saved = true; resolve([...sel]);
        UI.toast(sel.size ? `🗓 ${f.name}: clases los ${D.classDaysText([...sel].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)))}.` : `🗓 ${f.name}: sin días de clase.`, 'ok');
      } }],
      onClose: () => { if (!saved) resolve(null); } });
  });
  /** Crea un pendiente con esta carpeta/materia como categoría y lo abre en Pendientes. */
  F.newTask = folderId => DX.wm.open('tasks', { newTask: true, folderId: folderId || null });
  F.describe = it => {
    const k = D.kindOf(it.ref), o = it.obj;
    if (it.ref.kind === 'folder') { const n = D.itemsIn(o.id).length; return `${U.kindLabel(k)} · ${U.plural(n, 'elemento', 'elementos')}`; }
    if (it.ref.kind === 'note') return `Nota · ${U.fmtDateTime(o.updatedAt)}`;
    if (o.type === 'link') return o.url;
    return `${U.kindLabel(k)} · ${U.fmtBytes(o.size)}`;
  };

  /* ---------------- Explorador por TIPO (fotos, videos, textos…) ---------------- */
  const PHOTO_EXT = new Set(['jpg', 'jpeg', 'jfif', 'heic', 'heif']);
  F.TYPES = [
    { id: 'all', label: 'Todo', ic: '🗂' },
    { id: 'photo', label: 'Fotos', ic: '📷', hint: 'JPG/HEIC (cámara, celular)' },
    { id: 'image', label: 'Imágenes', ic: '🖼', hint: 'PNG, GIF, capturas, dibujos' },
    { id: 'video', label: 'Videos', ic: '🎬' },
    { id: 'audio', label: 'Audios', ic: '🎵' },
    { id: 'pdf', label: 'PDFs', ic: '📕' },
    { id: 'text', label: 'Textos y documentos', ic: '📄' },
    { id: 'slides', label: 'Presentaciones', ic: '📽' },
    { id: 'sheet', label: 'Planillas', ic: '📈' },
    { id: 'link', label: 'Enlaces', ic: '🔗' },
    { id: 'note', label: 'Notas', ic: '📝' },
    { id: 'archive', label: 'Comprimidos', ic: '🗜' },
    { id: 'other', label: 'Otros', ic: '📦' },
  ];
  /** Tipo (para el Explorador) de un archivo, enlace o nota. */
  F.typeOf = ref => {
    const k = D.kindOf(ref);
    if (k === 'image') { const o = D.item(ref) || {}; return PHOTO_EXT.has(U.extOf(o.name)) || o.mime === 'image/jpeg' || o.mime === 'image/heic' ? 'photo' : 'image'; }
    if (k === 'doc') return 'text';
    return F.TYPES.some(t => t.id === k) ? k : 'other';
  };
  /** Materias (o carpetas) donde está un elemento: la materia que lo contiene, o la carpeta si no hay materia. */
  F.homesOf = o => {
    const out = [];
    for (const fid of [o.folderId, ...(o.linkFolderIds || [])]) {
      if (!fid) continue;
      const path = D.folderPath(fid); if (!path.length) continue;
      const home = [...path].reverse().find(f => f.isSubject) || path[path.length - 1];
      if (!out.some(x => x.id === home.id)) out.push(home);
    }
    return out;
  };

  /* ---------------- Pendientes de una materia (dentro del Spacebook) ---------------- */
  /** Pendientes cuya materia/carpeta es esta carpeta o una de sus subcarpetas. */
  F.tasksOf = folderId => {
    const ids = new Set([folderId, ...(D.descendantIds ? D.descendantIds(folderId) : [])]);
    return S.all('tasks').filter(t => (t.tagIds || []).some(id => ids.has(id)))
      .sort((a, b) => (a.done - b.done) || ((a.dueDate || '9999') < (b.dueDate || '9999') ? -1 : (a.dueDate || '9999') > (b.dueDate || '9999') ? 1 : 0));
  };
  const taskItems = t => (t.lists || []).flatMap(l => l.items || []);
  /** Estado legible de un pendiente: {cls, text, long}. */
  F.taskStatus = t => {
    if (t.done) return { cls: 'done', text: '✔ Entregado', long: `✔ Terminado${t.doneAt ? ` el ${U.fmtDate(new Date(t.doneAt).toISOString().slice(0, 10))}` : ''}.` };
    const cd = U.countdown(t.dueDate, t.unit);
    const ic = cd.state === 'none' ? '⌛' : cd.state === 'late' ? '⚠' : '📅';
    const long = cd.state === 'none' ? '⌛ Sin fecha de entrega.' : cd.state === 'late' ? `⚠ Atrasado: se tenía que entregar el ${U.fmtDate(t.dueDate)} (${cd.text}).` : `📅 Se entrega el ${U.fmtDate(t.dueDate)} · ${cd.text}.`;
    return { cls: cd.state, text: `${ic} ${cd.text}`, long };
  };
  /** Tarjeta chiquita de un pendiente (para la carpeta de la materia). */
  F.taskMini = t => {
    const kd = DX.taskKinds ? DX.taskKinds.of(t) : { ic: '📋', label: 'Pendiente', c: '#f29bb8' };
    const subj = DX.taskCats ? DX.taskCats.categoryOf(t) : null;
    const items = taskItems(t), nDone = items.filter(i => i.done).length;
    const stt = F.taskStatus(t);
    const nAtt = (t.attachments || []).filter(a => D.item(a)).length + (t.links || []).length;
    return h('button.f-tk', { type: 'button', class: `f-tk st-${stt.cls}`, style: { '--tc': subj ? D.folderColor(subj) : '#f29bb8' }, title: 'Ver el pendiente', on: { click: () => F.taskDetail(t.id) } },
      h('span.f-tk-top', h('span.f-tk-kind', { style: { '--kc': kd.c } }, `${kd.ic} ${kd.label}`), t.priority === 'alta' ? h('span.f-tk-prio', '🔥') : null),
      h('b.f-tk-title', t.title || 'Sin título'),
      h('span.f-tk-meta', h('span.f-tk-st', stt.text),
        items.length ? h('span', `☑ ${nDone}/${items.length}`) : null,
        nAtt ? h('span', `📎 ${nAtt}`) : null),
      items.length ? h('span.f-tk-bar', h('i', { style: { width: `${Math.round((nDone / items.length) * 100)}%` } })) : null);
  };
  /** El pendiente abierto dentro del Spacebook: estado, consignas, PDF/archivos adjuntos y enlaces. */
  F.taskDetail = taskId => {
    const t0 = S.get('tasks', taskId); if (!t0) return;
    const top = h('div'), attBox = h('div');
    const body = h('div.f-td', top, attBox);
    let dlg = null, attSig = null;
    const paint = () => {
      const t = S.get('tasks', taskId);
      if (!t) { if (dlg) dlg.close(); return; }
      paintTop(t);
      const sig = JSON.stringify([t.attachments || [], t.links || []]);
      if (sig !== attSig) { attSig = sig; paintAtts(t); }
    };
    const paintTop = t => {
      U.clear(top);
      const kd = DX.taskKinds ? DX.taskKinds.of(t) : { ic: '📋', label: 'Pendiente', c: '#f29bb8' };
      const subj = DX.taskCats ? DX.taskCats.categoryOf(t) : null;
      const stt = F.taskStatus(t);
      const items = taskItems(t), nDone = items.filter(i => i.done).length;
      const q = D.taskQuestions ? D.taskQuestions(t) : null;
      // Estado
      top.append(h('div.f-td-state', { class: `f-td-state st-${stt.cls}` },
        h('b', stt.long),
        h('div.f-td-chips',
          h('span.f-tk-kind', { style: { '--kc': kd.c } }, `${kd.ic} ${kd.label}`),
          subj ? h('span.f-subj', { style: { '--fc': D.folderColor(subj) } }, subj.name) : null,
          t.priority && t.priority !== 'normal' ? h('span.badge', t.priority === 'alta' ? '🔥 Prioridad alta' : '🫧 Prioridad baja') : null,
          q != null ? h('span.badge', `❓ ${U.plural(q, 'pregunta', 'preguntas')}`) : null,
          items.length ? h('span.badge', `☑ ${nDone} de ${items.length} consignas hechas`) : null),
        items.length ? h('div.f-tk-bar.big', h('i', { style: { width: `${Math.round((nDone / items.length) * 100)}%` } })) : null));
      if (t.description) top.append(h('div.f-td-sec', h('b', '📝 Descripción'), h('p.f-td-desc', U.linkify(t.description))));
      // Consignas (se pueden tildar desde acá)
      const cons = h('div.f-td-sec', h('b', '☑ Consignas'));
      if (!items.length) cons.append(h('p.small', 'Este pendiente todavía no tiene consignas.'));
      (t.lists || []).forEach((l, li) => {
        if (!l.items || !l.items.length) return;
        if ((t.lists || []).length > 1 && l.title) cons.append(h('div.f-td-lt', l.title));
        cons.append(h('ol.f-td-list', l.items.map((it, ii) => h('li', { class: it.done ? 'done' : null }, h('label',
          h('input', { type: 'checkbox', checked: !!it.done, on: { change: async e => {
            const cur = S.get('tasks', taskId); if (!cur || !cur.lists[li] || !cur.lists[li].items[ii]) return;
            const lists = cur.lists.map((x, k) => (k === li ? { ...x, items: x.items.map((y, j) => (j === ii ? { ...y, done: e.target.checked } : y)) } : x));
            await D.saveTask({ ...cur, lists });
          } } }),
          h('span', U.linkify(it.text)))))));
      });
      top.append(cons);
    };
    // Adjuntos: el PDF se ve acá mismo
    const paintAtts = t => {
      U.clear(attBox);
      const atts = (t.attachments || []).filter(a => D.item(a));
      const links = (t.links || []).filter(lk => U.normalizeURL(lk.url));
      const ad = h('div.f-td-sec', h('b', '📎 Archivos adjuntos'));
      if (!atts.length && !links.length) ad.append(h('p.small', 'No tiene archivos adjuntos. Podés arrastrar un PDF a la tarjeta del pendiente en Pendientes.'));
      for (const a of atts) {
        const o = D.item(a), k = D.kindOf(a);
        const row = h('div.f-td-att',
          h('span.att-ic', { html: D.iconFor(a) }),
          h('span.f-td-attname', D.itemName(a), a.page ? h('small', ` · pág. ${a.page}`) : null),
          h('span.grow'),
          h('button.btn.sm.blue', { type: 'button', on: { click: () => F.open(a, { page: a.page }) } }, '↗ Abrir'),
          a.kind === 'file' && o.type === 'file' ? h('button.btn.sm', { type: 'button', on: { click: async () => {
            const u = await D.blobURL(o.id); if (!u) { UI.toast('Ese archivo no tiene contenido en este dispositivo.', 'error'); return; }
            const el = h('a', { href: u, download: o.name }); document.body.append(el); el.click(); el.remove();
          } } }, '⬇ Descargar') : null);
        ad.append(row);
        if (k === 'pdf' || k === 'image') {
          const pv = h('div.f-td-pv', h('span.small', 'Cargando vista previa…'));
          ad.append(pv);
          D.blobURL(o.id).then(u => {
            U.clear(pv);
            if (!u) { pv.append(h('span.small', 'Sin vista previa (el archivo no está en este dispositivo).')); return; }
            pv.append(k === 'pdf' ? h('iframe', { src: `${u}#page=${a.page || 1}&view=FitH`, title: D.itemName(a) }) : h('img', { src: u, alt: D.itemName(a) }));
          });
        }
      }
      for (const lk of links) {
        const url = U.normalizeURL(lk.url);
        ad.append(h('div.f-td-att', h('span.att-ic', { html: U.icon('link') }), h('span.f-td-attname', lk.title || url.replace(/^https?:\/\/(www\.)?/, '')), h('span.grow'),
          h('button.btn.sm.blue', { type: 'button', on: { click: () => (DX.openURL ? DX.openURL(url) : window.open(url, '_blank', 'noopener')) } }, '↗ Abrir')));
      }
      attBox.append(ad);
    };
    paint();
    // Si el pendiente cambia (desde acá o desde Pendientes) se actualiza; las vistas previas no se recargan
    const unsub = S.on(ch => { if (ch.has('tasks') || ch.has('files')) { if (ch.has('files')) attSig = null; paint(); } });
    dlg = UI.dialog({ title: t0.title || 'Pendiente', icon: '📋', width: 640, body,
      actions: [
        { label: S.get('tasks', taskId).done ? '↺ Volver a pendiente' : '✔ Marcar entregado', run: async () => { const t = S.get('tasks', taskId); if (t) { await D.saveTask({ ...t, done: !t.done }); UI.toast(t.done ? `↺ «${t.title}» volvió a pendientes.` : `✅ ¡«${t.title}» terminada!`, 'ok'); } } },
        { label: 'Cerrar' },
        { label: '📋 Abrir en Pendientes', kind: 'primary', run: () => { DX.wm.open('tasks', { taskId }); } }],
      onClose: () => { unsub(); } });
  };

  /* ---------------- Navegador común ---------------- */
  function createBrowser(ctx, variant) {
    const isDrive = variant === 'drive';
    const st = {
      folderId: ctx.params.folderId ?? null, history: [], hIndex: -1, sel: new Set(), anchor: null,
      search: '', view: S.setting(`${variant}.view`, isDrive ? 'grid' : 'details'), special: null,
      showDoneTasks: false, subjFilter: null,
    };
    const typeMode = () => !!(st.special && st.special.startsWith('type:'));
    const root = h(`div.app.app-files.${variant}`, { tabindex: '-1' });
    root.style.setProperty('--acc', isDrive ? '#3fb2d2' : '#e9a72e');
    ctx.body.append(root);

    /* --- Estructura --- */
    const btnBack = h('button.ibtn', { type: 'button', title: 'Atrás', on: { click: () => go(-1) } }, '◀');
    const btnFwd = h('button.ibtn', { type: 'button', title: 'Adelante', on: { click: () => go(1) } }, '▶');
    const btnUp = h('button.ibtn', { type: 'button', title: 'Subir un nivel', on: { click: () => { if (st.folderId) navigate((S.get('folders', st.folderId) || {}).parentId || null); } } }, '⬆');
    const crumbs = h('div.crumbs');
    const search = h('input.inp.search', { type: 'search', placeholder: isDrive ? 'Buscar en Spacebook…' : 'Buscar…', on: { input: U.debounce(() => { st.search = search.value.trim().toLowerCase(); renderMain(); }, 120) } });
    const newBtn = h('button.btn.primary', { type: 'button', on: { click: e => { const r = e.currentTarget.getBoundingClientRect(); UI.menu(r.left, r.bottom + 4, F.newMenuItems(st.folderId)); } } }, isDrive ? '＋ Nuevo' : '＋ Nuevo ▾');
    const viewBtn = h('button.btn.blue.sm', { type: 'button', title: 'Cambiar vista', on: { click: () => { st.view = st.view === 'grid' ? 'details' : 'grid'; S.setSetting(`${variant}.view`, st.view); renderMain(); paintView(); } } });
    const paintView = () => { viewBtn.textContent = st.view === 'grid' ? '☰ Detalles' : '▦ Iconos'; };
    const modeMove = h('button.seg', { type: 'button', on: { click: () => DX.dnd.setMode('move') } }, '➜ Mover');
    const modeLink = h('button.seg', { type: 'button', on: { click: () => DX.dnd.setMode('link') } }, '🔗 Vincular');
    const paintMode = () => { modeMove.classList.toggle('on', DX.dnd.mode === 'move'); modeLink.classList.toggle('on', DX.dnd.mode === 'link'); };
    const modeBox = h('div.dropmode', { title: 'Qué pasa al soltar elementos sobre una carpeta. Mantené Alt mientras soltás para usar el otro modo.' },
      h('span.small', 'Al soltar en carpetas:'), h('div.segs', modeMove, modeLink));
    document.addEventListener('dx-dropmode', paintMode);

    // Días de clase de la carpeta abierta (se ve solo dentro de una carpeta)
    const classBtn = h('button.btn.sm.f-classbtn', { type: 'button', hidden: true, title: 'Qué días tenés clase de esta materia (se marcan al poner fechas en Pendientes)', on: { click: () => F.classDays(st.folderId) } });
    // Flashcards con lo que está subido en esta carpeta (solo en el Spacebook, dentro de una carpeta)
    const flashBtn = h('button.btn.sm.f-flashbtn', { type: 'button', hidden: true, title: 'Armar flashcards con las notas, PDF, Word y cuadernos de esta carpeta', on: { click: () => DX.flash && DX.flash.openFor(st.folderId, studioApi) } }, '🃏 Flashcards');
    const paintClassBtn = () => {
      const f = st.folderId && !st.special ? S.get('folders', st.folderId) : null;
      flashBtn.hidden = !f || !isDrive || !DX.flash;
      classBtn.hidden = !f; if (!f) return;
      const cd = D.classDaysOf(f.id);
      classBtn.style.setProperty('--fc', D.folderColor(f));
      classBtn.textContent = cd ? `🗓 Clases: ${D.classDaysText(cd.days)}${cd.folder.id !== f.id ? ` (de «${cd.folder.name}»)` : ''}` : '🗓 Días de clase';
    };
    const top = isDrive
      ? h('div.f-top', h('div.f-brand', h('span.f-logo', { html: DX.appIcons.drive }), h('b', 'Spacebook'), h('span.deco', '˚₊✧')), search, newBtn)
      : h('div.f-top', btnBack, btnFwd, btnUp, crumbs, search);
    const cmd = h('div.f-cmd', isDrive ? crumbs : newBtn,
      isDrive ? null : h('button.btn.sm', { type: 'button', on: { click: () => F.upload(st.folderId) } }, '⬆ Subir'),
      isDrive ? null : h('button.btn.yellow.sm', { type: 'button', on: { click: () => F.newLink(st.folderId) } }, '🔗 Enlace'),
      h('button.btn.sm.t-newtask', { type: 'button', title: 'Crear un pendiente (trabajo práctico) en esta carpeta o materia. Aparece en la app Pendientes.', on: { click: () => F.newTask(st.folderId) } }, '📋 Nuevo pendiente'),
      classBtn, flashBtn,
      isDrive && DX.grades ? h('button.btn.sm.f-gradesbtn', { type: 'button', title: 'Marcar qué materias aprobaste (por cuatrimestre o bimestre) y ponerlo como widget en el escritorio', on: { click: () => DX.grades.openPanel() } }, '🎓 Materias aprobadas') : null,
      h('span.grow'), modeBox, viewBtn);
    const side = h('aside.f-side');
    const main = h('div.f-main', { tabindex: '0' });
    const status = h('div.f-status');
    root.append(top, cmd, h('div.f-split', side, h('div.f-mainwrap', main, status)));
    DX.dnd.folderTarget(main, null); // se reconfigura en cada render (ver currentTarget)

    /* --- Navegación --- */
    function navigate(id, push = true) {
      st.folderId = id || null; st.special = null; st.sel.clear(); st.search = ''; search.value = '';
      if (push) { st.history = st.history.slice(0, st.hIndex + 1); st.history.push(st.folderId); st.hIndex = st.history.length - 1; }
      render();
    }
    function go(d) { const i = st.hIndex + d; if (i < 0 || i >= st.history.length) return; st.hIndex = i; navigate(st.history[i], false); }
    function showSpecial(name) { st.special = name; st.sel.clear(); render(); }
    function showType(id) { st.folderId = null; st.search = ''; search.value = ''; S.setSetting('explorer.type', id); showSpecial(`type:${id}`); }

    /* --- Panel lateral --- */
    let tree = null;
    function renderSide() {
      U.clear(side);
      if (isDrive) {
        const link = (label, icon, active, on, folderId) => {
          const b = h('button.side-link', { type: 'button', class: `side-link${active ? ' on' : ''}`, on: { click: on } }, h('span.sl-ic', { html: icon }), h('span', label));
          if (folderId !== undefined) DX.dnd.folderTarget(b, folderId);
          return b;
        };
        // [My Spacebook] Espacio de estudio: General · Herramientas · Productividad · Personalización
        if (DX.study) {
          const secs = DX.study.list();
          // Solo «General»: Pomodoro/Metas/etc. se abren desde Inicio (sin lista repetida)
          for (const g of DX.study.GROUPS.filter(x => x.id === 'general')) {
            const list = secs.filter(s => s.group === g.id);
            if (!list.length) continue;
            const box = h('div.st-side-group', h('div.side-title', g.label));
            for (const s of list) {
              const on = s.id === 'subjects' ? (!st.special && !st.folderId) : st.special === `studio:${s.id}`;
              box.append(link(s.label, `<span class="st-side-ic">${s.icon}</span>`, on, () => (s.action ? s.action(studioApi) : showStudio(s.id)), s.id === 'subjects' ? null : undefined));
            }
            side.append(box);
          }
        }
        side.append(
          link('Mi unidad', U.icon('folder', '#83cadd'), !st.special && !st.folderId, () => navigate(null), null),
          link('Todas las notas', U.icon('note'), st.special === 'notes', () => showSpecial('notes')),
          h('div.side-title', '📚 Materias', h('button.ibtn.sm', { type: 'button', title: 'Nueva materia', on: { click: () => F.newFolder(null, true) } }, '＋')));
        const subs = D.subjects();
        if (!subs.length) side.append(h('p.side-empty', 'Creá una materia para organizar tus apuntes. También sirve como etiqueta en Pendientes.'));
        for (const s of subs) {
          const b = link(s.name, U.icon('subject', D.folderColor(s)), !st.special && st.folderId === s.id, () => navigate(s.id), s.id);
          b.addEventListener('contextmenu', e => { e.preventDefault(); UI.menu(e.clientX, e.clientY, F.contextItems([{ kind: 'folder', id: s.id }], { navigate, app: variant, studioApi: isDrive ? studioApi : null })); });
          side.append(b);
        }
        if (isDrive && DX.grades && DX.grades.card) side.append(h('div.f-gradescard', DX.grades.card()));
        const meter = h('div.storage');
        side.append(meter);
        S.estimate().then(est => { if (est && est.usage != null) meter.innerHTML = `<div class="bar"><i style="width:${Math.min(100, (est.usage / (est.quota || 1)) * 100).toFixed(2)}%"></i></div><small>${U.fmtBytes(est.usage)} usados en este dispositivo</small>`; });
      } else {
        // Explorador: ordenado por TIPO de archivo (las materias quedan como etiquetas)
        const counts = {}; let total = 0;
        for (const [store, kind] of [['files', 'file'], ['notes', 'note']]) for (const o of S.all(store)) { const ty = F.typeOf({ kind, id: o.id }); counts[ty] = (counts[ty] || 0) + 1; total++; }
        counts.all = total;
        const box = h('div.f-types', h('div.side-title', 'Por tipo'));
        for (const ty of F.TYPES) {
          if (ty.id !== 'all' && !counts[ty.id]) continue;
          const on = st.special === `type:${ty.id}`;
          box.append(h('button.side-link.f-typelink', { type: 'button', class: `side-link f-typelink${on ? ' on' : ''}`, title: ty.hint || ty.label, on: { click: () => showType(ty.id) } },
            h('span.f-type-ic', ty.ic), h('span.grow', ty.label), h('small.f-type-n', String(counts[ty.id] || 0))));
        }
        side.append(box);
        tree = UI.folderTree({ selected: typeMode() ? undefined : st.folderId, rootLabel: 'Mi unidad', dropTargets: true, onSelect: id => navigate(id) });
        side.append(h('details.f-foldtree', { open: !typeMode() }, h('summary.side-title', 'Carpetas'), tree.el));
      }
    }

    /* --- Migas de pan (también son destinos de arrastre) --- */
    function renderCrumbs() {
      paintClassBtn();
      U.clear(crumbs);
      const path = [{ id: null, name: 'Mi unidad' }, ...D.folderPath(st.folderId)];
      if (st.special === 'notes') path.splice(1, path.length, { id: '__notes', name: 'Todas las notas' });
      if (typeMode()) { const ty = F.TYPES.find(x => `type:${x.id}` === st.special) || F.TYPES[0]; path.splice(0, path.length, { id: '__notes', name: `${ty.ic} ${ty.id === 'all' ? 'Todos los archivos' : ty.label}` }); }
      path.forEach((p, i) => {
        if (i) crumbs.append(h('span.crumb-sep', '›'));
        const b = h('button.crumb', { type: 'button', on: { click: () => (p.id === '__notes' ? null : navigate(p.id)) } }, p.name);
        if (p.id !== '__notes') DX.dnd.folderTarget(b, p.id);
        crumbs.append(b);
      });
    }

    /* --- Contenido --- */
    let rendered = [];
    function currentItems() {
      let items;
      if (st.search) {
        items = [];
        for (const f of S.all('folders')) items.push({ ref: { kind: 'folder', id: f.id }, obj: f, linked: false });
        for (const f of S.all('files')) items.push({ ref: { kind: 'file', id: f.id }, obj: f, linked: false });
        for (const n of S.all('notes')) items.push({ ref: { kind: 'note', id: n.id }, obj: n, linked: false });
        items = items.filter(it => (D.itemName(it.ref) + ' ' + (it.ref.kind === 'note' ? D.noteText(it.obj) : '')).toLowerCase().includes(st.search));
      } else if (st.special === 'notes') {
        items = S.all('notes').map(n => ({ ref: { kind: 'note', id: n.id }, obj: n, linked: false }));
      } else if (typeMode()) {
        const want = st.special.slice(5);
        items = [];
        for (const [store, kind] of [['files', 'file'], ['notes', 'note']]) for (const o of S.all(store)) {
          const ref = { kind, id: o.id }, ty = F.typeOf(ref);
          if (want !== 'all' && ty !== want) continue;
          if (st.subjFilter) { const homes = F.homesOf(o); if (st.subjFilter === '__none' ? homes.length : !homes.some(x => x.id === st.subjFilter)) continue; }
          items.push({ ref, obj: o, linked: false, type: ty });
        }
      } else items = D.itemsIn(st.folderId);
      const order = { folder: 0, file: 1, note: 2 };
      if (typeMode()) return items.sort((a, b) => D.itemName(a.ref).localeCompare(D.itemName(b.ref), 'es'));
      return items.sort((a, b) => order[a.ref.kind] - order[b.ref.kind] || D.itemName(a.ref).localeCompare(D.itemName(b.ref), 'es'));
    }
    const selectedRefs = () => rendered.filter(it => st.sel.has(D.refKey(it.ref))).map(it => it.ref);
    function renderMain() {
      const scroll = main.scrollTop;
      U.clear(main);
      main.classList.toggle('grid', st.view === 'grid');
      main.classList.toggle('details', st.view !== 'grid');
      rendered = currentItems();
      for (const k of [...st.sel]) if (!rendered.some(it => D.refKey(it.ref) === k)) st.sel.delete(k);
      // [Spacebook] Pendientes de esta materia/carpeta, en chiquito, arriba de todo
      if (isDrive && st.folderId && !st.search && !st.special) {
        const all = F.tasksOf(st.folderId), pend = all.filter(t => !t.done), done = all.filter(t => t.done);
        const shown = st.showDoneTasks ? all : pend;
        const sec = h('div.f-tasks', { style: { '--fc': D.folderColor(S.get('folders', st.folderId)) } },
          h('div.f-tasks-h', h('b', '📋 Pendientes'), h('span.small', all.length ? `${pend.length} por hacer${done.length ? ` · ${done.length} entregados` : ''}` : 'Ninguno todavía'),
            h('span.grow'),
            done.length ? h('button.btn.sm', { type: 'button', on: { click: () => { st.showDoneTasks = !st.showDoneTasks; renderMain(); } } }, st.showDoneTasks ? 'Ocultar entregados' : `Ver entregados (${done.length})`) : null,
            h('button.btn.sm', { type: 'button', title: 'Crear un pendiente de esta materia', on: { click: () => F.newTask(st.folderId) } }, '＋ Pendiente')));
        if (shown.length) sec.append(h('div.f-tk-row', shown.map(F.taskMini)));
        else if (all.length) sec.append(h('p.small.f-tasks-empty', '🎉 No quedan pendientes por hacer en esta materia.'));
        main.append(sec);
      }
      // [Explorador] filtro por materia (las materias son etiquetas, no carpetas)
      if (typeMode()) {
        const subs = D.subjects();
        const bar = h('div.f-subjbar', h('span.small', 'Materia:'));
        const chip = (id, label, color) => h('button.f-subj', { type: 'button', class: `f-subj chip${st.subjFilter === id ? ' on' : ''}`, style: color ? { '--fc': color } : null, on: { click: () => { st.subjFilter = st.subjFilter === id || id === null ? null : id; renderMain(); } } }, label);
        bar.append(chip(null, 'Todas', null));
        for (const s of subs) bar.append(chip(s.id, s.name, D.folderColor(s)));
        bar.append(chip('__none', 'Sin materia', '#b9b2a6'));
        main.append(bar);
      }
      // Cuadernos digitales: viven dentro de carpetas, como las notas
      const NBk = DX.notebook;
      const nbs = !NBk || typeMode() || st.special ? [] : st.search ? NBk.list().filter(nb => (nb.name || '').toLowerCase().includes(st.search)) : NBk.inFolder(st.folderId);
      if (nbs.length) {
        const box = st.view === 'grid' ? h('div.f-cards.nb-fcards') : h('div.f-list');
        nbs.sort((a, b) => (a.name || '').localeCompare(b.name || '', 'es')).forEach(nb => box.append(NBk.itemEl(nb, { view: st.view })));
        main.append(h('div.f-sec', `📓 Cuadernos · ${nbs.length}`), box);
        if (!rendered.length) { main.scrollTop = scroll; renderStatus(); return; }
      }
      if (st.view !== 'grid' && rendered.length) main.append(h('div.f-row.f-head', h('span'), h('span', 'Nombre'), h('span', typeMode() ? 'Materia' : 'Tipo'), h('span', 'Tamaño'), h('span', 'Modificado')));
      if (!rendered.length && typeMode()) {
        main.append(h('div.f-empty', h('div.f-empty-ic', { html: U.icon('folder', '#cfe9b5') }), h('b', 'No hay archivos de este tipo'), h('span', st.subjFilter ? 'Probá con otra materia o con «Todas».' : 'Subí archivos con «⬆ Subir» o arrastralos acá.')));
      } else if (!rendered.length) {
        main.append(h('div.f-empty', h('div.f-empty-ic', { html: st.special === 'notes' ? U.icon('note') : U.icon('folder', '#cfe9b5') }),
          h('b', st.search ? 'Sin resultados' : 'Esta carpeta está vacía'),
          h('span', st.search ? 'Probá con otra palabra.' : 'Arrastrá archivos desde tu computadora, o usá «Nuevo».')));
      }
      if (typeMode() && st.special === 'type:all' && rendered.length) {
        // Todo: agrupado por tipo (Fotos, Imágenes, Videos, Textos…)
        for (const ty of F.TYPES) {
          const list = rendered.filter(it => it.type === ty.id); if (!list.length) continue;
          const box = st.view === 'grid' ? h('div.f-cards') : h('div.f-list');
          list.forEach(it => box.append(renderItem(it)));
          main.append(h('div.f-sec.f-typesec', h('button.f-typesec-b', { type: 'button', title: `Ver solo ${ty.label.toLowerCase()}`, on: { click: () => showType(ty.id) } }, `${ty.ic} ${ty.label}`), h('span', ` · ${list.length}`)), box);
        }
      } else if (isDrive && st.view === 'grid' && !st.search) {
        const folders = rendered.filter(it => it.ref.kind === 'folder'), rest = rendered.filter(it => it.ref.kind !== 'folder');
        if (folders.length) main.append(h('div.f-sec', 'Carpetas y materias'), h('div.f-cards.folders', folders.map(renderItem)));
        if (rest.length) main.append(h('div.f-sec', 'Archivos, enlaces y notas'), h('div.f-cards', rest.map(renderItem)));
      } else {
        const box = st.view === 'grid' ? h('div.f-cards') : h('div.f-list');
        rendered.forEach(it => box.append(renderItem(it)));
        main.append(box);
      }
      main.scrollTop = scroll;
      renderStatus();
    }
    function renderItem(it) {
      const key = D.refKey(it.ref), o = it.obj, k = D.kindOf(it.ref);
      const name = D.itemName(it.ref);
      const icon = h('span.fi-ic', { html: D.iconFor(it.ref) });
      let el;
      if (st.view === 'grid') {
        const thumb = h('div.fi-thumb', icon);
        if (k === 'image') D.blobURL(o.id).then(u => { if (u) { U.clear(thumb); thumb.append(h('img', { src: u, alt: '', loading: 'lazy' })); } });
        if (k === 'note') { const txt = D.noteText(o); thumb.classList.add('note-prev'); thumb.style.background = o.color || '#fffdf2'; U.clear(thumb); thumb.append(h('b', o.title || 'Nota sin título'), h('span', txt.slice(0, 140) || '…')); }
        el = h('div.fi.card', { dataset: { key, kind: k }, style: it.ref.kind === 'folder' ? { '--fc': D.folderColor(o) } : null },
          thumb, h('div.fi-name', { title: name }, it.ref.kind !== 'folder' && k !== 'note' ? h('span.fi-mini', { html: D.iconFor(it.ref) }) : null, h('span', name)),
          h('div.fi-meta', F.describe(it)));
        if (typeMode()) el.append(h('div.fi-homes', subjTags(o)));
      } else {
        el = h('div.fi.f-row', { dataset: { key, kind: k } }, icon,
          h('span.fi-name', { title: name }, name),
          typeMode() ? h('span.fi-type.fi-homes', subjTags(o)) : h('span.fi-type', U.kindLabel(k)),
          h('span.fi-size', it.ref.kind === 'file' && o.type === 'file' ? U.fmtBytes(o.size) : ''),
          h('span.fi-date', U.fmtDateTime(o.updatedAt)));
      }
      if (it.linked) el.append(h('span.badge.link', { title: `Vínculo: el original está en «${D.folderName(o.folderId)}»` }, '🔗 vínculo'));
      if (st.search) el.append(h('span.badge.loc', `en ${it.ref.kind === 'folder' ? D.folderName(o.parentId) : D.folderName(o.folderId)}`));
      if (it.ref.kind !== 'folder' && D.usages(it.ref).length) el.append(h('span.badge.att', { title: 'Adjunto en tareas' }, `📎 ${D.usages(it.ref).length}`));
      el.classList.toggle('sel', st.sel.has(key));
      el.tabIndex = -1;
      el.addEventListener('click', e => select(key, e));
      el.addEventListener('dblclick', () => openItem(it));
      el.addEventListener('contextmenu', e => {
        e.preventDefault(); e.stopPropagation();
        if (!st.sel.has(key)) { st.sel.clear(); st.sel.add(key); paintSel(); }
        const refs = selectedRefs();
        UI.menu(e.clientX, e.clientY, F.contextItems(refs, { navigate, linkedIn: it.linked ? st.folderId : null, app: variant, studioApi: isDrive ? studioApi : null }));
      });
      DX.dnd.source(el, () => (st.sel.has(key) ? selectedRefs() : [it.ref]));
      if (it.ref.kind === 'folder') DX.dnd.folderTarget(el, o.id);
      return el;
    }
    /** Etiquetas de materia (o carpeta) de un elemento; clic = ir a esa carpeta. */
    function subjTags(o) {
      const homes = F.homesOf(o);
      if (!homes.length) return [h('span.f-subj.none', 'Sin materia')];
      return homes.map(f => h('button.f-subj', { type: 'button', style: { '--fc': D.folderColor(f) }, title: `${f.isSubject ? 'Materia' : 'Carpeta'}: ${D.folderPath(f.id).map(x => x.name).join(' › ')} (clic para abrirla)`,
        on: { click: e => { e.stopPropagation(); navigate(f.id); }, dblclick: e => e.stopPropagation() } }, `${f.isSubject ? '' : '📁 '}${f.name}`));
    }
    function openItem(it) { if (it.ref.kind === 'folder') navigate(it.ref.id); else F.open(it.ref); }
    function select(key, e) {
      const keys = rendered.map(it => D.refKey(it.ref));
      if (e && e.shiftKey && st.anchor && keys.includes(st.anchor)) {
        const [a, b] = [keys.indexOf(st.anchor), keys.indexOf(key)].sort((x, y) => x - y);
        if (!e.ctrlKey) st.sel.clear();
        keys.slice(a, b + 1).forEach(k => st.sel.add(k));
      } else if (e && (e.ctrlKey || e.metaKey)) { st.sel.has(key) ? st.sel.delete(key) : st.sel.add(key); st.anchor = key; }
      else { st.sel.clear(); st.sel.add(key); st.anchor = key; }
      paintSel();
    }
    function paintSel() { main.querySelectorAll('.fi').forEach(el => el.classList.toggle('sel', st.sel.has(el.dataset.key))); renderStatus(); }
    function renderStatus() {
      status.textContent = `${U.plural(rendered.length, 'elemento', 'elementos')}${st.sel.size ? ` · ${st.sel.size} seleccionado(s)` : ''} · Arrastrá a Pendientes para adjuntar, o a una carpeta para ${DX.dnd.mode === 'move' ? 'mover' : 'vincular'}.`;
    }
    main.addEventListener('click', e => { if (e.target === main || e.target.classList.contains('f-cards') || e.target.classList.contains('f-list')) { st.sel.clear(); paintSel(); } });
    main.addEventListener('contextmenu', e => {
      if (e.target.closest('.fi')) return;
      e.preventDefault();
      if (st.special) return;
      UI.menu(e.clientX, e.clientY, F.newMenuItems(st.folderId));
    });
    main.addEventListener('keydown', e => {
      if (e.target.tagName === 'INPUT') return;
      const refs = selectedRefs();
      if (e.key === 'Delete' && refs.length) { e.preventDefault(); F.remove(refs); }
      else if (e.key === 'F2' && refs.length === 1) { e.preventDefault(); F.rename(refs[0]); }
      else if (e.key === 'Enter' && refs.length === 1) { e.preventDefault(); openItem(rendered.find(it => D.refKey(it.ref) === D.refKey(refs[0]))); }
      else if (e.key === 'Backspace' && st.folderId) { e.preventDefault(); navigate((S.get('folders', st.folderId) || {}).parentId || null); }
      else if (e.key.toLowerCase() === 'a' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); rendered.forEach(it => st.sel.add(D.refKey(it.ref))); paintSel(); }
    });

    /* --- [My Spacebook] Secciones del espacio de estudio dentro del Spacebook --- */
    let studioMounted = null;   // { id, cleanup }
    const studioApi = { navigate: id => navigate(id), show: id => showStudio(id), root, setTitle: t => ctx.setTitle(t), params: ctx.params };
    function showStudio(id) {
      if (!DX.study || !DX.study.get(id)) return;
      if (st.special !== `studio:${id}`) { st.special = `studio:${id}`; st.sel.clear(); if (studioMounted) { try { studioMounted.cleanup && studioMounted.cleanup(); } catch (e) { console.error(e); } studioMounted = null; } }
      render();
    }
    function unmountStudio() { if (studioMounted) { try { studioMounted.cleanup && studioMounted.cleanup(); } catch (e) { console.error(e); } studioMounted = null; } }
    function renderStudio() {
      const id = st.special.slice(7);
      cmd.hidden = true; status.hidden = true;
      main.classList.remove('grid', 'details'); main.classList.add('st-main');
      if (studioMounted && studioMounted.id === id) return;   // ya está montada: se actualiza sola
      unmountStudio();
      U.clear(main);
      const sec = DX.study.get(id);
      const el = h('div.st-section', { dataset: { sec: id } });
      main.append(el);
      let cleanup = null;
      try { cleanup = sec.render(el, studioApi); } catch (err) { console.error(err); el.append(h('div.app-error', `No se pudo abrir «${sec.label}»: ${err.message}`)); }
      studioMounted = { id, cleanup };
      ctx.setTitle(`Spacebook · ${sec.label}`);
    }

    function render() {
      if (st.special && st.special.startsWith('studio:')) {
        renderSide(); renderStudio(); return;
      }
      unmountStudio();
      cmd.hidden = false; status.hidden = false; main.classList.remove('st-main');
      if (st.folderId && !S.has('folders', st.folderId)) st.folderId = null;
      // el fondo de la vista es destino de la carpeta actual
      main.classList.remove('dz');
      DX.dnd.folderTarget(main, st.special ? null : st.folderId);
      btnBack.disabled = st.hIndex <= 0; btnFwd.disabled = st.hIndex >= st.history.length - 1; btnUp.disabled = !st.folderId;
      renderSide(); renderCrumbs(); renderMain(); paintView(); paintMode();
      const ty = typeMode() ? F.TYPES.find(x => `type:${x.id}` === st.special) : null;
      ctx.setTitle(isDrive ? `Spacebook · ${st.special === 'notes' ? 'Notas' : D.folderName(st.folderId)}` : `Explorador · ${ty ? (ty.id === 'all' ? 'Todos los archivos' : ty.label) : D.folderName(st.folderId)}`);
    }
    const unsub = S.on(changed => { if (['folders', 'files', 'notes', 'tasks', 'notebooks'].some(s => changed.has(s))) render(); });
    navigate(st.folderId);
    // My Spacebook abre en el Inicio del espacio de estudio (salvo que se pida una carpeta)
    if (isDrive && DX.study && (ctx.params.studio || ctx.params.folderId === undefined) && !ctx.params.select) showStudio(ctx.params.studio || 'home');
    // El Explorador abre ordenado por tipo de archivo (salvo que se pida una carpeta)
    if (!isDrive && ctx.params.folderId === undefined && !ctx.params.select) { const last = S.setting('explorer.type', 'all'); showType(F.TYPES.some(x => x.id === last) ? last : 'all'); }
    if (ctx.params.select) selectRef(ctx.params.select);
    function selectRef(ref) {
      const key = D.refKey(ref); st.sel.clear(); st.sel.add(key); st.anchor = key; paintSel();
      const el = main.querySelector(`[data-key="${CSS.escape(key)}"]`); if (el) { el.scrollIntoView({ block: 'center' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1400); }
    }
    return {
      // Ctrl+V: archivos/capturas del portapapeles se suben a la carpeta abierta; un enlace se guarda como enlace
      onPaste({ files, text }) {
        const folderId = st.folderId, where = D.folderName(folderId);
        const urls = files.length ? [] : U.findURLs(text);
        if (!files.length && !urls.length) return false;
        (async () => {
          try {
            if (files.length) {
              const c = await D.addFiles(files.map(U.pastedFile), folderId);
              UI.toast(`📋 ${U.plural(c.length, 'archivo pegado', 'archivos pegados')} en «${where}».`, 'ok');
              if (c[0]) selectRef({ kind: 'file', id: c[0].id });
            } else {
              for (const u of urls) await D.addLink({ url: u, folderId });
              UI.toast(`🔗 ${U.plural(urls.length, 'enlace guardado', 'enlaces guardados')} en «${where}».`, 'ok');
            }
          } catch (err) { UI.toast(`No se pudo pegar: ${err.message}`, 'error'); }
        })();
        return true;
      },
      onMessage(p) { if (p.studio) { showStudio(p.studio); return; } if ('folderId' in p) navigate(p.folderId ?? null); if (p.select) selectRef(p.select); },
      onFocus() { if (!root.contains(document.activeElement)) main.focus({ preventScroll: true }); },
      onClose() { unsub(); unmountStudio(); document.removeEventListener('dx-dropmode', paintMode); },
    };
  }

  DX.apps.register({ id: 'explorer', title: 'Explorador', icon: DX.appIcons.explorer, accent: '#e9a72e', description: 'Carpetas, materias y archivos',
    size: { w: 900, h: 580 }, minSize: { w: 420, h: 300 }, create: ctx => createBrowser(ctx, 'explorer') });
  DX.apps.register({ id: 'drive', title: 'Spacebook', icon: DX.appIcons.drive, accent: '#3fb2d2', description: 'Tu espacio central de materiales',
    size: { w: 960, h: 620 }, minSize: { w: 420, h: 300 }, create: ctx => createBrowser(ctx, 'drive') });
})();
