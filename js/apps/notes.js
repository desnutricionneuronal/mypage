/* =====================================================================
   Notas: apuntes con formato, imágenes y listas con casillas.
   - Lista (tarjetas de colores) + editor al lado (en ventanas angostas,
     el editor reemplaza a la lista y vuelve con «←»)
   - Cada nota está en una carpeta (o en «Mi unidad») y puede vincularse
     a otras; se arrastra a Pendientes, a carpetas o al escritorio (adhesiva)
   - Guardado automático en IndexedDB
   ===================================================================== */
(function () {
  'use strict';
  const DX = window.DX, U = DX.util, h = U.h, S = DX.store, D = DX.data, UI = DX.ui;

  const NOTE_COLORS = ['#fffdf2', '#fff3b8', '#ffe0ec', '#e6f4cf', '#dff3ff', '#d8f3ee', '#f3e6ff', '#ffe6d1'];
  const firstImage = html => { const m = /<img[^>]+src="([^"]+)"/i.exec(html || ''); return m ? m[1] : null; };
  /** Texto de la nota conservando los renglones (para la vista previa de la tarjeta). */
  const noteLines = n => { const d = new DOMParser().parseFromString(String(n.html || '').replace(/<br\s*\/?>/gi, '\n').replace(/<(div|p|li|h\d)[\s>]/gi, '\n$&').replace(/<\/(div|p|li|h\d)>/gi, '$&\n'), 'text/html'); return (d.body.textContent || '').replace(/\n\n(?=\S)/g, (m, i, all) => (all[i - 1] === '\n' ? '\n' : '\n')).replace(/\n{3,}/g, '\n\n').trim(); };
  const inFolder = (n, folderId) => n.folderId === folderId || (n.linkFolderIds || []).includes(folderId);
  const readAsDataURL = file => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(file); });

  /** Reduce imágenes grandes antes de guardarlas dentro de la nota (más liviano). */
  async function imageToDataURL(file, max = 1400) {
    const url = await readAsDataURL(file);
    if (!/^image\/(png|jpe?g|webp)$/i.test(file.type)) return url;
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const k = Math.min(1, max / Math.max(img.width, img.height));
    if (k >= 1 && file.size < 600 * 1024) return url;
    const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL(file.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.86);
  }

  /** Casillas «☐» dentro del texto de una nota (también se usa en las adhesivas). */
  DX.noteChecks = {
    /** ¿El clic fue sobre la casilla de un ítem de lista con casillas? Devuelve el <li> o null. */
    hit(e) {
      const li = e.target.closest && e.target.closest('ul.chk > li');
      if (!li) return null;
      const r = li.getBoundingClientRect();
      return e.clientX - r.left <= (DX.phone && DX.phone.on ? 40 : 24) ? li : null;   // en el celular, más lugar para el dedo
    },
    toggle(li) { li.dataset.done = li.dataset.done === 'true' ? 'false' : 'true'; },
  };

  DX.apps.register({
    id: 'notes', title: 'Notas', icon: DX.appIcons.notes, accent: '#f5c84c', description: 'Apuntes con imágenes, listas y casillas',
    size: { w: 920, h: 600 }, minSize: { w: 360, h: 300 },
    create(ctx) {
      const st = { folder: 'all', search: '', current: null };
      // Avisa a las adhesivas qué nota está abierta acá, para que no se vea repetida en el escritorio
      const edKey = U.uid('nwin');
      const markEditing = id => { if (DX.stickies && DX.stickies.setEditing) DX.stickies.setEditing(edKey, id); };
      const root = h('div.app.app-notes');
      const list = h('div.n-list');
      const editorBox = h('div.n-editor.n-placeholder');
      root.append(list, editorBox);
      ctx.body.append(root);

      /* ---------------- Lista ---------------- */
      const folderSel = h('select.inp.sm', { title: 'Ver las notas de una carpeta', on: { change: () => { st.folder = folderSel.value; renderGrid(); } } });
      const search = h('input.inp.sm.search', { type: 'search', placeholder: 'Buscar notas…', on: { input: U.debounce(() => { st.search = search.value.trim().toLowerCase(); renderGrid(); }, 150) } });
      const grid = h('div.n-grid');
      list.append(h('div.n-top',
        h('button.btn.primary.sm', { type: 'button', on: { click: () => newNote() } }, '＋ Nueva nota'),
        search, folderSel), grid,
        // Celular: botón redondo «＋» abajo a la derecha, a mano del pulgar
        h('button.n-fab', { type: 'button', title: 'Nueva nota', 'aria-label': 'Nueva nota', on: { click: () => newNote() } }, '＋'));

      function renderFolders() {
        const cur = st.folder;
        U.clear(folderSel);
        folderSel.append(h('option', { value: 'all' }, '📒 Todas las notas'), h('option', { value: 'root' }, '🏠 Mi unidad (sin carpeta)'));
        for (const f of S.all('folders').sort((a, b) => D.folderPath(a.id).map(x => x.name).join('/').localeCompare(D.folderPath(b.id).map(x => x.name).join('/'), 'es'))) {
          folderSel.append(h('option', { value: f.id }, `${f.isSubject ? '📚' : '📁'} ${D.folderPath(f.id).map(x => x.name).join(' › ')}`));
        }
        folderSel.value = [...folderSel.options].some(o => o.value === cur) ? cur : 'all';
        st.folder = folderSel.value;
      }
      function visibleNotes() {
        let notes = S.all('notes');
        if (st.folder === 'root') notes = notes.filter(n => !n.folderId);
        else if (st.folder !== 'all') notes = notes.filter(n => inFolder(n, st.folder));
        if (st.search) notes = notes.filter(n => `${n.title} ${D.noteText(n)}`.toLowerCase().includes(st.search));
        return notes.sort((a, b) => (b.pinned - a.pinned) || b.updatedAt - a.updatedAt);
      }
      function renderGrid() {
        U.clear(grid);
        const notes = visibleNotes();
        if (!notes.length) {
          grid.append(h('div.f-empty', h('div.f-empty-ic', { html: DX.appIcons.notes }),
            h('b', st.search ? 'No hay notas con esa búsqueda' : 'Todavía no hay notas acá'),
            h('span', st.search ? 'Probá con otra palabra.' : 'Creá una con «＋ Nueva nota».')));
          return;
        }
        for (const n of notes) {
          const img = firstImage(n.html);
          const text = noteLines(n);
          const card = h('div.n-card', { tabindex: '0', class: `n-card${st.current === n.id ? ' on' : ''}`, style: { background: n.color || '#fffdf2' }, dataset: { id: n.id }, title: 'Abrir · arrastrala al escritorio, a un pendiente o a una carpeta',
            on: { click: () => openNote(n.id), keydown: e => { if (e.key === 'Enter') openNote(n.id); },
              contextmenu: e => { e.preventDefault(); noteMenu(n.id, e.clientX, e.clientY); } } },
            img ? h('img.n-card-img', { src: img, alt: '' }) : null,
            h('b.n-card-t', `${n.pinned ? '📌 ' : ''}${n.title || 'Nota sin título'}`),
            text ? h('p.n-card-p', text.slice(0, 400)) : null,
            h('div.n-card-f',
              n.folderId ? h('span.badge.loc', `📁 ${D.folderName(n.folderId)}`) : null,
              D.usages({ kind: 'note', id: n.id }).length ? h('span.badge.att', `📎 ${U.plural(D.usages({ kind: 'note', id: n.id }).length, 'pendiente', 'pendientes')}`) : null,
              h('span.small', U.fmtDateTime(n.updatedAt))));
          DX.dnd.source(card, () => [{ kind: 'note', id: n.id }]);
          grid.append(card);
        }
      }
      function noteMenu(id, x, y) {
        const n = S.get('notes', id); if (!n) return;
        UI.menu(x, y, [
          { label: 'Abrir', icon: '📝', run: () => openNote(id) },
          { label: 'Al escritorio (adhesiva)', icon: '📌', run: () => DX.stickies.add(id) },
          { label: n.pinned ? 'Desfijar' : 'Fijar arriba', icon: '⭐', run: () => D.saveNote({ ...n, pinned: !n.pinned }) },
          DX.linkToTasks ? { label: 'Vincular con pendientes…', icon: '📎', run: () => DX.linkToTasks([{ kind: 'note', id }]) } : null,
          '-',
          { label: 'Eliminar nota', icon: '🗑', danger: true, run: () => removeNote(id) },
        ]);
      }
      async function removeNote(id) {
        const n = S.get('notes', id); if (!n) return;
        const used = D.usages({ kind: 'note', id }).length;
        if (!await UI.confirm({ title: 'Eliminar nota', icon: '🗑', danger: true, okLabel: 'Eliminar',
          message: `¿Eliminar «${n.title || 'Nota sin título'}»?${used ? ` Está adjunta en ${U.plural(used, 'pendiente', 'pendientes')}: se quita de ahí.` : ''} Si está pegada en el escritorio, también se quita.` })) return;
        if (editor && editor.id === id) closeEditor();
        await D.deleteItems([{ kind: 'note', id }]);
        UI.toast('Nota eliminada.', 'ok');
      }

      /* ---------------- Editor ---------------- */
      let editor = null;   // {id, flush, destroy}
      function closeEditor() {
        if (editor) { editor.flush(); editor.destroy(); editor = null; }
        st.current = null; markEditing(null);
        root.classList.remove('editing');
        U.clear(editorBox); editorBox.className = 'n-editor n-placeholder'; editorBox.style.removeProperty('--note-bg');
        editorBox.append(h('div', h('div.n-ph-ic', { html: DX.appIcons.notes }), h('b', 'Elegí una nota o creá una nueva'),
          h('span.small', 'Podés pegar imágenes (Ctrl+V), hacer listas con casillas y arrastrar la nota al escritorio.')));
        renderGrid();
      }
      async function newNote() {
        const folderId = st.folder !== 'all' && st.folder !== 'root' ? st.folder : null;
        const n = await D.saveNote(D.newNote(folderId));
        openNote(n.id, true);
      }
      function openNote(id, isNew) {
        if (editor && editor.id === id) { root.classList.add('editing'); markEditing(id); return; }
        if (editor) { editor.flush(); editor.destroy(); editor = null; }
        const n = S.get('notes', id); if (!n) return;
        st.current = id; markEditing(id);
        editor = buildEditor(n);
        root.classList.add('editing');
        renderGrid();
        editor.isNew = !!isNew;
        if (isNew) editor.focusTitle();
      }
      function buildEditor(n0) {
        const id = n0.id;
        const n = { ...n0 };
        let dirty = false, dead = false;
        const saved = h('span.n-saved.ok', '✓ Guardado');
        const mark = s => { saved.className = `n-saved ${s}`; saved.textContent = { ok: '✓ Guardado', busy: '✎ Guardando…', err: '⚠ No se pudo guardar' }[s]; };
        async function save() {
          if (!dirty || dead) return;
          dirty = false;
          const cur = S.get('notes', id); if (!cur) return;
          try { await D.saveNote({ ...cur, title: n.title, html: body.innerHTML, color: n.color, folderId: n.folderId }); if (!dirty) mark('ok'); }
          catch (err) { console.error(err); dirty = true; mark('err'); UI.toast(`No se pudo guardar la nota: ${err.message}`, 'error'); }
        }
        const saveSoon = U.debounce(save, 500);
        const change = () => { dirty = true; mark('busy'); saveSoon(); };

        U.clear(editorBox);
        editorBox.className = 'n-editor';
        editorBox.style.setProperty('--note-bg', n.color || '#fffdf2');

        // Carpeta
        const where = h('select.inp.sm', { title: 'Carpeta donde se guarda la nota', on: { change: () => { n.folderId = where.value || null; change(); } } },
          h('option', { value: '' }, '🏠 Mi unidad'),
          S.all('folders').map(f => h('option', { value: f.id }, `${f.isSubject ? '📚' : '📁'} ${D.folderPath(f.id).map(x => x.name).join(' › ')}`)));
        where.value = n.folderId || '';

        const title = h('input.n-title', { type: 'text', value: n.title || '', placeholder: 'Título de la nota', on: { input: () => { n.title = title.value; change(); } } });
        const body = h('div.n-body', { contenteditable: 'true', spellcheck: 'true', 'data-placeholder': 'Escribí acá… (podés pegar imágenes con Ctrl+V)', html: n.html || '' });

        const exec = (cmd, val) => { body.focus(); document.execCommand(cmd, false, val); change(); };
        const tb = (label, title2, run) => h('button.tbtn', { type: 'button', title: title2, on: { mousedown: e => e.preventDefault(), click: run } }, label);
        function checklist() {
          body.focus();
          const sel = getSelection();
          let li = sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement).closest('li');
          if (!li || !body.contains(li)) { document.execCommand('insertUnorderedList'); li = sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement).closest('li'); }
          const ul = li && li.closest('ul');
          if (ul && body.contains(ul)) { ul.classList.toggle('chk'); for (const x of ul.children) if (!x.dataset.done) x.dataset.done = 'false'; }
          change();
        }
        const imgIn = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, on: { change: async () => { const fs = [...imgIn.files]; imgIn.value = ''; await insertImages(fs); } } });
        async function insertImages(files) {
          for (const f of files.filter(x => x.type.startsWith('image/'))) {
            const src = await imageToDataURL(f);
            body.focus();
            document.execCommand('insertHTML', false, `<img src="${src}" alt="${U.esc(f.name || 'imagen')}"><br>`);
          }
          change();
        }
        const toolbar = h('div.n-toolbar',
          tb(h('b', 'N'), 'Negrita (Ctrl+B)', () => exec('bold')),
          tb(h('i', 'C'), 'Cursiva (Ctrl+I)', () => exec('italic')),
          tb(h('u', 'S'), 'Subrayado (Ctrl+U)', () => exec('underline')),
          tb(h('s', 'T'), 'Tachado', () => exec('strikeThrough')),
          h('span.tsep'),
          tb('T²', 'Subtítulo', () => exec('formatBlock', 'h3')),
          tb('¶', 'Texto normal', () => exec('formatBlock', 'div')),
          h('span.tsep'),
          tb('•', 'Lista con viñetas', () => exec('insertUnorderedList')),
          tb('1.', 'Lista numerada', () => exec('insertOrderedList')),
          tb('☑', 'Lista con casillas', checklist),
          h('span.tsep'),
          tb('🖍', 'Resaltar', () => exec('hiliteColor', '#fff1a6')),
          tb('🖼', 'Insertar imagen', () => imgIn.click()),
          tb('⌫', 'Quitar formato', () => exec('removeFormat')),
          h('span.tsep'),
          tb('↶', 'Deshacer (Ctrl+Z)', () => exec('undo')),
          tb('↷', 'Rehacer (Ctrl+Y)', () => exec('redo')),
          imgIn);

        body.addEventListener('input', change);
        body.addEventListener('click', e => {
          const li = DX.noteChecks.hit(e);
          if (li) { e.preventDefault(); DX.noteChecks.toggle(li); change(); return; }
          const a = e.target.closest('a');
          if (a && (e.ctrlKey || e.metaKey)) { e.preventDefault(); DX.openURL ? DX.openURL(a.href) : window.open(a.href, '_blank', 'noopener'); }
        });
        body.addEventListener('paste', e => {
          const files = [...(e.clipboardData ? e.clipboardData.files : [])].filter(f => f.type.startsWith('image/'));
          if (files.length) { e.preventDefault(); insertImages(files); return; }
          // Texto pegado de otras páginas: sin estilos raros
          const html = e.clipboardData && e.clipboardData.getData('text/html');
          const text = e.clipboardData && e.clipboardData.getData('text/plain');
          if (html && text) { e.preventDefault(); document.execCommand('insertText', false, text); }
        });
        // Imágenes soltadas: de la compu o de otra página web
        body.addEventListener('dragover', e => { if (!DX.dnd.current && e.dataTransfer && ([...e.dataTransfer.types].includes('Files') || U.isWebDrag(e.dataTransfer))) { e.preventDefault(); e.stopPropagation(); } });
        body.addEventListener('drop', async e => {
          if (DX.dnd.current || !e.dataTransfer) return;
          const files = [...e.dataTransfer.files].filter(f => f.type.startsWith('image/'));
          const web = !files.length && U.isWebDrag(e.dataTransfer) ? U.webDropSource(e.dataTransfer) : null;
          if (!files.length && !web) return;
          e.preventDefault(); e.stopPropagation();
          if (document.caretRangeFromPoint) { const r = document.caretRangeFromPoint(e.clientX, e.clientY); if (r) { const s = getSelection(); s.removeAllRanges(); s.addRange(r); } }
          if (files.length) { await insertImages(files); return; }
          const r = await DX.dnd.resolveWeb(web);
          if (r.file) { await insertImages([r.file]); return; }
          UI.toast(r.error && !r.error.notImage ? 'Ese sitio no deja copiar la imagen. Copiala (clic derecho › Copiar imagen) y pegala acá con Ctrl+V.' : 'Lo que soltaste no es una imagen.', 'info');
        });

        const colors = h('div.n-colors', NOTE_COLORS.map(c => h('button.n-color', { type: 'button', title: 'Color de la nota', class: `n-color${(n.color || '#fffdf2') === c ? ' on' : ''}`, style: { background: c },
          on: { click: e => { n.color = c; editorBox.style.setProperty('--note-bg', c); colors.querySelectorAll('.n-color').forEach(b => b.classList.toggle('on', b === e.currentTarget)); change(); } } })));
        const pinBtn = h('button.btn.sm.n-pc', { type: 'button', on: { click: async () => { const cur = S.get('notes', id); if (!cur) return; await D.saveNote({ ...cur, pinned: !cur.pinned }); paintPin(); } } });
        const paintPin = () => { const cur = S.get('notes', id); pinBtn.textContent = cur && cur.pinned ? '⭐ Fijada' : '☆ Fijar'; pinBtn.title = cur && cur.pinned ? 'Dejar de fijarla arriba' : 'Mostrarla primero en la lista'; };
        paintPin();

        editorBox.append(
          h('div.n-ed-head',
            h('button.btn.sm.blue.n-back', { type: 'button', 'data-ph-back': '1', on: { click: () => {
              saveSoon.flush(); root.classList.remove('editing'); markEditing(null);
              if (editor && editor.id === id && editor.isNew && !title.value.trim() && !body.textContent.trim() && !body.querySelector('img')) { closeEditor(); D.deleteItems([{ kind: 'note', id }]).catch(() => {}); }
            } } }, '← Notas'),
            h('span.n-where', h('span.small', 'En'), where),
            h('span.grow'), saved,
            h('button.btn.sm.n-more', { type: 'button', title: 'Más opciones', 'aria-label': 'Más opciones', on: { click: e => {
              saveSoon.flush(); const cur = S.get('notes', id) || {}; const r = e.currentTarget.getBoundingClientRect();
              UI.menu(r.left, r.bottom, [
                { label: cur.pinned ? 'Dejar de fijarla arriba' : 'Fijarla arriba de la lista', icon: '⭐', run: () => pinBtn.click() },
                { label: 'Al escritorio (adhesiva)', icon: '📌', run: () => DX.stickies.add(id) },
                DX.linkToTasks ? { label: 'Vincular con pendientes…', icon: '📎', run: () => DX.linkToTasks([{ kind: 'note', id }]) } : null,
                '-',
                { label: 'Eliminar nota', icon: '🗑', danger: true, run: () => removeNote(id) },
              ]);
            } } }, '⋯'),
            h('button.btn.sm.yellow.n-pc', { type: 'button', title: 'Pegarla como nota adhesiva en el escritorio', on: { click: () => { saveSoon.flush(); DX.stickies.add(id); } } }, '📌 Al escritorio'),
            pinBtn,
            h('button.btn.sm.danger.n-pc', { type: 'button', title: 'Eliminar nota', on: { click: () => removeNote(id) } }, '🗑')),
          title, toolbar, body,
          h('div.n-ed-foot', h('span.small', 'Color'), colors, h('span.grow'),
            DX.linkToTasks ? h('button.btn.sm.n-pc', { type: 'button', on: { click: () => { saveSoon.flush(); DX.linkToTasks([{ kind: 'note', id }]); } } }, '📎 Vincular con pendientes') : null,
            h('button.btn.sm.n-pc', { type: 'button', on: { click: () => { saveSoon.flush(); closeEditor(); } } }, 'Cerrar')));

        // Cambios hechos desde otro lado (una adhesiva, el asistente, otra pestaña)
        const unsubE = S.on(ch => {
          if (dead || !ch.has('notes')) return;
          const cur = S.get('notes', id); if (!cur) return;
          paintPin();
          if (!dirty && document.activeElement !== body && cur.html !== body.innerHTML) body.innerHTML = cur.html || '';
          if (!dirty && document.activeElement !== title && (cur.title || '') !== title.value) title.value = cur.title || '';
        });
        return {
          id,
          flush: () => saveSoon.flush(),
          destroy: () => { dead = true; unsubE(); },
          focusTitle: () => { title.focus(); title.select(); },
          insertImages,
        };
      }

      const unsub = S.on(ch => {
        if (editor && !S.has('notes', editor.id)) { editor.destroy(); editor = null; closeEditor(); return; }
        if (ch.has('folders')) renderFolders();
        if (ch.has('notes') || ch.has('folders') || ch.has('tasks')) renderGrid();
      });
      renderFolders();
      closeEditor();
      if (ctx.params.folderId && S.has('folders', ctx.params.folderId)) { st.folder = ctx.params.folderId; renderFolders(); renderGrid(); }
      if (ctx.params.noteId) openNote(ctx.params.noteId);
      return {
        onMessage(p) { if (p.noteId) openNote(p.noteId); },
        // Ctrl+V fuera del texto: una imagen se agrega a la nota abierta (o a una nota nueva)
        onPaste({ files }) {
          const imgs = files.filter(f => f.type.startsWith('image/'));
          if (!imgs.length) return false;
          (async () => {
            if (!editor) { const n = await D.saveNote(D.newNote(st.folder !== 'all' && st.folder !== 'root' ? st.folder : null)); openNote(n.id); }
            await editor.insertImages(imgs);
          })().catch(err => UI.toast(`No se pudo pegar: ${err.message}`, 'error'));
          return true;
        },
        onClose() { if (editor) { editor.flush(); editor.destroy(); } unsub(); markEditing(null); },
      };
    },
  });
})();
