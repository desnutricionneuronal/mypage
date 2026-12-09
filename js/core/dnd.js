/* =====================================================================
   Arrastrar y soltar ENTRE aplicaciones (operaciones reales).
   Lo que se arrastra son referencias {kind, id}: nunca se copian archivos.
   - Soltar en carpeta/materia: MOVER (cambia la ubicación) o VINCULAR
     (conserva la ubicación y agrega una referencia). Alt invierte el modo.
   - Soltar en una tarea: ADJUNTAR (referencia al mismo archivo).
   - Archivos del sistema operativo soltados en una carpeta: se suben.
   ===================================================================== */
(function () {
  'use strict';
  const DX = window.DX, U = DX.util, h = U.h;
  const DnD = (DX.dnd = { current: null, mode: 'move' });
  const configs = new WeakMap();
  const counters = new WeakMap();
  const MIME = 'application/x-dxd-refs';
  const D = () => DX.data;

  DnD.setMode = m => { DnD.mode = m === 'link' ? 'link' : 'move'; DX.store.setSetting('dropMode', DnD.mode).catch(() => {}); document.dispatchEvent(new CustomEvent('dx-dropmode')); };
  DnD.init = () => { DnD.mode = DX.store.setting('dropMode', 'move'); };

  /* ---------- Orígenes ---------- */
  DnD.source = (el, getRefs) => {
    el.draggable = true;
    el.addEventListener('dragstart', e => {
      const refs = (getRefs() || []).filter(r => D().item(r));
      if (!refs.length) { e.preventDefault(); return; }
      DnD.current = { refs };
      e.dataTransfer.effectAllowed = 'all';
      e.dataTransfer.setData(MIME, JSON.stringify(refs));
      e.dataTransfer.setData('text/plain', refs.map(r => D().itemName(r)).join('\n'));
      const ghost = h('div.drag-ghost', h('span', { html: D().iconFor(refs[0]) }),
        h('b', refs.length > 1 ? `${refs.length} elementos` : D().itemName(refs[0])));
      document.body.append(ghost);
      try { e.dataTransfer.setDragImage(ghost, 18, 18); } catch (err) { /* opcional */ }
      setTimeout(() => ghost.remove(), 0);
      document.documentElement.classList.add('dx-dragging');
      markTargets();
    });
    el.addEventListener('dragend', endDrag);
  };
  function endDrag() {
    DnD.current = null;
    document.documentElement.classList.remove('dx-dragging', 'dx-dragging-files');
    document.querySelectorAll('.dz-ok,.drop-over').forEach(x => { x.classList.remove('dz-ok', 'drop-over'); delete x.dataset.dropLabel; });
  }
  /** Resalta los destinos válidos para lo que se está arrastrando. */
  function markTargets(kind) {
    document.querySelectorAll('.dz').forEach(el => {
      const c = configs.get(el); if (!c) return;
      const ok = kind === 'files' ? !!c.files : kind === 'web' ? !!c.web : !!c.accept(DnD.current.refs, { altKey: false });
      el.classList.toggle('dz-ok', ok);
    });
  }
  // Archivos arrastrados desde el sistema operativo
  window.addEventListener('dragenter', e => {
    if (!DnD.current && e.dataTransfer && [...e.dataTransfer.types].includes('Files') && !document.documentElement.classList.contains('dx-dragging-files')) {
      document.documentElement.classList.add('dx-dragging', 'dx-dragging-files'); markTargets('files');
    }
    // Imagen o enlace arrastrado desde otra página (no hace falta descargarlo)
    else if (!DnD.current && U.isWebDrag(e.dataTransfer) && !document.documentElement.classList.contains('dx-dragging-files')) {
      document.documentElement.classList.add('dx-dragging', 'dx-dragging-files'); markTargets('web');
    }
  });
  window.addEventListener('dragover', e => { if (!e.defaultPrevented && document.documentElement.classList.contains('dx-dragging-files')) e.preventDefault(); });
  window.addEventListener('drop', e => { if (!e.defaultPrevented && document.documentElement.classList.contains('dx-dragging-files')) e.preventDefault(); endDrag(); });
  document.addEventListener('dragend', endDrag, true);
  window.addEventListener('dragleave', e => { if (!e.relatedTarget && document.documentElement.classList.contains('dx-dragging-files')) endDrag(); });

  /* ---------- Destinos ---------- */
  const EFFECT = { move: 'move', link: 'link', attach: 'link', upload: 'copy', web: 'copy' };
  DnD.target = (el, config) => {
    el.classList.add('dz');
    const had = configs.has(el);
    configs.set(el, config);          // reconfigurar un destino no duplica sus eventos
    if (had) return;
    const cfgOf = () => configs.get(el);
    const opFor = e => {
      const cfg = cfgOf();
      if (DnD.current) return cfg.accept(DnD.current.refs, e);
      if (cfg.files && (typeof cfg.files !== 'function' || cfg.files(e)) && e.dataTransfer && [...e.dataTransfer.types].includes('Files')) return 'upload';
      if (cfg.web && (typeof cfg.web !== 'function' || cfg.web(e)) && U.isWebDrag(e.dataTransfer)) return 'web';
      return null;
    };
    el.addEventListener('dragenter', e => {
      const op = opFor(e); if (!op) return;
      e.preventDefault(); e.stopPropagation();
      counters.set(el, (counters.get(el) || 0) + 1);
      el.classList.add('drop-over');
    });
    el.addEventListener('dragover', e => {
      const op = opFor(e); if (!op) return;
      e.preventDefault(); e.stopPropagation();
      e.dataTransfer.dropEffect = EFFECT[op] || 'copy';
      el.classList.add('drop-over');
      const cfg = cfgOf();
      el.dataset.dropLabel = cfg.label ? cfg.label(op) : op;
      el.dataset.dropOp = op;
    });
    el.addEventListener('dragleave', e => {
      e.stopPropagation();
      const n = (counters.get(el) || 1) - 1; counters.set(el, n);
      if (n <= 0) { el.classList.remove('drop-over'); counters.set(el, 0); }
    });
    el.addEventListener('drop', async e => {
      const op = opFor(e); if (!op) return;
      e.preventDefault(); e.stopPropagation();
      counters.set(el, 0); el.classList.remove('drop-over');
      const refs = DnD.current ? DnD.current.refs : null;
      const files = op === 'upload' ? [...e.dataTransfer.files] : null;
      const web = op === 'web' ? U.webDropSource(e.dataTransfer) : null;   // se lee YA: después del drop no se puede
      endDrag();
      try { await cfgOf().drop({ op, refs, files, web, event: e }); } catch (err) { console.error(err); DX.ui.toast(`No se pudo completar: ${err.message}`, 'error'); }
    });
  };

  /** Imagen soltada desde otra página → File (o {url, error} si el sitio no deja copiarla). */
  DnD.resolveWeb = async web => {
    if (!web) return { error: new Error('No se encontró ninguna imagen en lo que soltaste.') };
    if (web.file) return { file: web.file };
    try { return { file: await U.fetchImageFile(web.url) }; } catch (error) { return { url: web.url, error }; }
  };

  /* Carpeta / materia / raíz como destino: mover o vincular */
  DnD.folderTarget = (el, folderId) => {
    folderId = folderId || null;
    DnD.target(el, {
      accept(refs, e) {
        const valid = refs.filter(r => r.kind !== 'folder' || (r.id !== folderId && !(folderId && D().descendantIds(r.id).has(folderId))));
        if (!valid.length) return null;
        let mode = DnD.mode; if (e && e.altKey) mode = mode === 'move' ? 'link' : 'move';
        if (mode === 'link' && (!folderId || valid.every(r => r.kind === 'folder'))) mode = 'move';
        return mode;
      },
      label: op => ({ move: `Mover a «${D().folderName(folderId)}»`, link: `🔗 Vincular en «${D().folderName(folderId)}»`, upload: `Subir a «${D().folderName(folderId)}»`, web: `🌐 Guardar en «${D().folderName(folderId)}»` }[op]),
      files: true,
      web: true,
      async drop({ op, refs, files, web }) {
        const name = D().folderName(folderId);
        if (op === 'upload') { const c = await D().addFiles(files, folderId); DX.ui.toast(`${U.plural(c.length, 'archivo subido', 'archivos subidos')} a «${name}».`, 'ok'); return; }
        if (op === 'web') {
          const r = await DnD.resolveWeb(web);
          if (r.file) { await D().addFiles([r.file], folderId); DX.ui.toast(`🌐 Imagen guardada en «${name}» (sin pasar por Descargas).`, 'ok'); return; }
          if (r.url) { await D().addLink({ url: r.url, folderId }); DX.ui.toast(r.error.notImage ? `🔗 Era un enlace: se guardó como enlace en «${name}».` : `${r.error.message} Mientras tanto, se guardó el enlace a la imagen en «${name}».`, r.error.notImage ? 'ok' : 'info'); return; }
          DX.ui.toast(r.error.message, 'error'); return;
        }
        if (op === 'link') {
          const r = await D().linkItems(refs, folderId);
          DX.ui.toast(r.linked ? `🔗 ${U.plural(r.linked, 'vínculo creado', 'vínculos creados')} en «${name}». La ubicación original no cambió.` : 'Ya estaba vinculado ahí.', r.linked ? 'ok' : 'info');
        } else {
          const r = await D().moveItems(refs, folderId);
          if (r.refused) DX.ui.toast('Una carpeta no se puede mover dentro de sí misma.', 'error');
          if (r.moved) DX.ui.toast(`${U.plural(r.moved, 'elemento movido', 'elementos movidos')} a «${name}».`, 'ok');
        }
      },
    });
  };

  /* Tarea como destino: adjuntar referencias */
  DnD.taskTarget = (el, taskId) => {
    DnD.target(el, {
      accept: refs => (refs.some(r => r.kind === 'file' || r.kind === 'note') ? 'attach' : null),
      label: op => (op === 'upload' ? 'Subir y adjuntar a la tarea' : op === 'web' ? '🌐 Adjuntar a la tarea' : '📎 Adjuntar a la tarea (sin copiar)'),
      files: true,
      web: true,
      async drop({ op, refs, files, web }) {
        let toAttach = refs;
        if (op === 'web') {
          const r = await DnD.resolveWeb(web);
          if (r.file) { files = [r.file]; op = 'upload'; }
          else if (r.url) {   // no se pudo copiar: queda como enlace de la tarea
            const t = DX.store.get('tasks', taskId); if (!t) return;
            await D().saveTask({ ...t, links: [...(t.links || []), { id: U.uid('url'), url: r.url, title: '' }] });
            DX.ui.toast(r.error.notImage ? '🔗 Enlace agregado a la tarea.' : `${r.error.message} Se agregó como enlace a la tarea.`, r.error.notImage ? 'ok' : 'info'); return;
          } else { DX.ui.toast(r.error.message, 'error'); return; }
        }
        if (op === 'upload') {
          const folderId = await DnD.attachmentFolderFor(taskId);
          const created = await D().addFiles(files, folderId);
          toAttach = created.map(f => ({ kind: 'file', id: f.id }));
          DX.ui.toast(`Se guardaron en «${D().folderName(folderId)}».`, 'info');
        }
        const n = await D().attach(taskId, toAttach);
        DX.ui.toast(n ? `📎 ${U.plural(n, 'adjunto agregado', 'adjuntos agregados')} (misma referencia, sin duplicar).` : 'Esos elementos ya estaban adjuntos.', n ? 'ok' : 'info');
      },
    });
  };
  /** Dónde se guardan los archivos subidos directamente a una tarea:
      en la primera materia/carpeta etiquetada, o en «Adjuntos de Pendientes». */
  DnD.attachmentFolderFor = async taskId => {
    const t = DX.store.get('tasks', taskId);
    const tagFolder = t && (t.tagIds || []).find(id => DX.store.has('folders', id));
    if (tagFolder) return tagFolder;
    let f = DX.store.all('folders').find(x => x.name === 'Adjuntos de Pendientes' && !x.parentId);
    if (!f) f = await D().createFolder({ name: 'Adjuntos de Pendientes' });
    return f.id;
  };
})();
