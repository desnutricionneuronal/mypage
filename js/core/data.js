/* =====================================================================
   Modelo de datos compartido y reglas de relación.
   Todas las apps usan estas funciones: así un archivo es SIEMPRE el
   mismo registro (mismo ID) en Explorador, Spacebook, Notas y Pendientes,
   y cada tarea tiene como máximo un evento de calendario vinculado.

   Referencias entre elementos: { kind: 'file' | 'note' | 'folder', id }
   ===================================================================== */
(function () {
  'use strict';
  const DX = window.DX, U = DX.util, S = DX.store;
  const D = (DX.data = {});
  const now = () => Date.now();
  const STORE_OF = { file: 'files', note: 'notes', folder: 'folders' };

  /* ---------------- Carpetas y materias ---------------- */
  D.folderColor = f => (f && f.color) || (f && f.isSubject ? '#9cda5d' : '#f5c84c');
  D.childFolders = parentId => S.all('folders').filter(f => (f.parentId || null) === (parentId || null))
    .sort((a, b) => (b.isSubject - a.isSubject) || a.name.localeCompare(b.name, 'es'));
  D.subjects = () => S.all('folders').filter(f => f.isSubject).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  D.folderPath = id => {
    const path = []; let f = id ? S.get('folders', id) : null; let guard = 0;
    while (f && guard++ < 100) { path.unshift(f); f = f.parentId ? S.get('folders', f.parentId) : null; }
    return path;
  };
  D.folderName = id => (id ? (S.get('folders', id) || { name: '(carpeta eliminada)' }).name : 'Mi unidad');
  D.descendantIds = id => {
    const out = new Set([id]); let grew = true;
    const all = S.all('folders');
    while (grew) { grew = false; for (const f of all) if (f.parentId && out.has(f.parentId) && !out.has(f.id)) { out.add(f.id); grew = true; } }
    return out;
  };
  D.createFolder = async ({ name, parentId = null, isSubject = false, color = null }) => {
    const f = { id: U.uid(isSubject ? 'sub' : 'fld'), name: (name || 'Nueva carpeta').trim(), parentId: parentId || null, isSubject: !!isSubject, color, createdAt: now(), updatedAt: now() };
    await S.put('folders', f); return f;
  };
  /** Días de clase de una carpeta/materia (folder.classDays: 0 = domingo … 6 = sábado).
      Si la carpeta no tiene, se usan los de la carpeta de arriba más cercana que sí tenga.
      Devuelve { folder, days } o null. */
  D.classDaysOf = id => {
    const f = [...D.folderPath(id)].reverse().find(x => Array.isArray(x.classDays) && x.classDays.length);
    return f ? { folder: f, days: [...f.classDays].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)) } : null;
  };
  D.WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  /** «lunes y jueves» */
  D.classDaysText = days => { const n = days.map(d => D.WEEKDAYS[d]); return n.length > 1 ? `${n.slice(0, -1).join(', ')} y ${n[n.length - 1]}` : n[0] || ''; };
  D.updateFolder = async (id, patch) => {
    const f = S.get('folders', id); if (!f) return null;
    Object.assign(f, patch, { updatedAt: now() }); await S.put('folders', f); return f;
  };
  D.deleteFolder = async id => {
    const gone = D.descendantIds(id);
    const put = [], del = [];
    for (const fid of gone) del.push(['folders', fid]);
    const removedRefs = new Set();
    for (const [store, kind] of [['files', 'file'], ['notes', 'note']]) {
      for (const it of S.all(store)) {
        const links = (it.linkFolderIds || []).filter(l => !gone.has(l));
        if (gone.has(it.folderId)) {
          if (links.length) { put.push([store, { ...it, folderId: links[0], linkFolderIds: links.slice(1), updatedAt: now() }]); }
          else { del.push([store, it.id]); if (store === 'files') del.push(['blobs', it.id]); removedRefs.add(`${kind}:${it.id}`); }
        } else if (links.length !== (it.linkFolderIds || []).length) put.push([store, { ...it, linkFolderIds: links }]);
      }
    }
    for (const t of S.all('tasks')) {
      const att = (t.attachments || []).filter(a => !removedRefs.has(`${a.kind}:${a.id}`));
      const tags = (t.tagIds || []).filter(x => !gone.has(x));
      if (att.length !== (t.attachments || []).length || tags.length !== (t.tagIds || []).length) put.push(['tasks', { ...t, attachments: att, tagIds: tags, updatedAt: now() }]);
    }
    await S.commit({ put, del });
    for (const r of removedRefs) if (r.startsWith('file:')) D.revokeURL(r.slice(5));
  };

  /* ---------------- Elementos: archivos, enlaces y notas ---------------- */
  D.item = ref => (ref && STORE_OF[ref.kind] ? S.get(STORE_OF[ref.kind], ref.id) : null);
  D.refKey = ref => `${ref.kind}:${ref.id}`;
  D.itemName = ref => { const o = D.item(ref); return o ? (ref.kind === 'note' ? (o.title || 'Nota sin título') : o.name) : '(elemento eliminado)'; };
  /** Contenido de una carpeta (null = Mi unidad). linked=true cuando es una referencia (vínculo). */
  D.itemsIn = folderId => {
    folderId = folderId || null;
    const out = [];
    for (const f of D.childFolders(folderId)) out.push({ ref: { kind: 'folder', id: f.id }, obj: f, linked: false });
    for (const [store, kind] of [['files', 'file'], ['notes', 'note']]) {
      for (const it of S.all(store)) {
        if ((it.folderId || null) === folderId) out.push({ ref: { kind, id: it.id }, obj: it, linked: false });
        else if (folderId && (it.linkFolderIds || []).includes(folderId)) out.push({ ref: { kind, id: it.id }, obj: it, linked: true });
      }
    }
    return out;
  };
  D.kindOf = ref => {
    if (ref.kind === 'folder') { const f = D.item(ref); return f && f.isSubject ? 'subject' : 'folder'; }
    if (ref.kind === 'note') return 'note';
    const f = D.item(ref); if (!f) return 'other';
    return f.type === 'link' ? 'link' : f.kind || U.fileKind(f.name, f.mime);
  };
  D.iconFor = ref => {
    const o = D.item(ref), k = D.kindOf(ref);
    if (k === 'folder' || k === 'subject') return U.icon(k, D.folderColor(o));
    if (k === 'note') return U.icon('note', o && o.color);
    return U.icon(k);
  };

  D.addFiles = async (fileList, folderId = null) => {
    const files = [...fileList]; if (!files.length) return [];
    const put = [], created = [];
    for (const file of files) {
      const id = U.uid('fil');
      const rec = { id, type: 'file', name: file.name || 'archivo', mime: file.type || '', size: file.size || 0, kind: U.fileKind(file.name, file.type), folderId: folderId || null, linkFolderIds: [], createdAt: now(), updatedAt: now() };
      put.push(['files', rec], ['blobs', { id, blob: file }]);
      created.push(rec);
    }
    await S.commit({ put });
    return created;
  };
  D.addLink = async ({ url, name, folderId = null }) => {
    const href = U.normalizeURL(url);
    let label = (name || '').trim();
    if (!label) { try { label = new URL(href).hostname.replace(/^www\./, ''); } catch (e) { label = href; } }
    const rec = { id: U.uid('lnk'), type: 'link', name: label, url: href, kind: 'link', mime: '', size: 0, folderId: folderId || null, linkFolderIds: [], createdAt: now(), updatedAt: now() };
    await S.put('files', rec); return rec;
  };
  D.renameItem = async (ref, name) => {
    const o = D.item(ref); if (!o) return;
    name = String(name || '').trim(); if (!name) return;
    if (ref.kind === 'note') o.title = name; else o.name = name;
    if (ref.kind === 'file' && o.type === 'file') o.kind = U.fileKind(name, o.mime);
    o.updatedAt = now();
    await S.put(STORE_OF[ref.kind], o);
  };
  /** Mueve elementos: cambia su ubicación original. Devuelve cuántos se movieron. */
  D.moveItems = async (refs, folderId) => {
    folderId = folderId || null;
    const put = []; let moved = 0, refused = 0;
    for (const ref of refs) {
      const o = D.item(ref); if (!o) continue;
      if (ref.kind === 'folder') {
        if (folderId && D.descendantIds(o.id).has(folderId)) { refused++; continue; }
        if ((o.parentId || null) === folderId) continue;
        put.push(['folders', { ...o, parentId: folderId, updatedAt: now() }]); moved++;
      } else {
        if ((o.folderId || null) === folderId) continue;
        put.push([STORE_OF[ref.kind], { ...o, folderId, linkFolderIds: (o.linkFolderIds || []).filter(x => x !== folderId), updatedAt: now() }]); moved++;
      }
    }
    await S.commit({ put });
    return { moved, refused };
  };
  /** Vincula: el elemento sigue en su lugar y además aparece en otra carpeta (misma referencia). */
  D.linkItems = async (refs, folderId) => {
    if (!folderId) return { linked: 0, refused: refs.length };
    const put = []; let linked = 0, refused = 0;
    for (const ref of refs) {
      const o = D.item(ref);
      if (!o || ref.kind === 'folder') { refused++; continue; }
      if (o.folderId === folderId || (o.linkFolderIds || []).includes(folderId)) continue;
      put.push([STORE_OF[ref.kind], { ...o, linkFolderIds: [...(o.linkFolderIds || []), folderId], updatedAt: now() }]); linked++;
    }
    await S.commit({ put });
    return { linked, refused };
  };
  D.unlinkItem = async (ref, folderId) => {
    const o = D.item(ref); if (!o) return;
    o.linkFolderIds = (o.linkFolderIds || []).filter(x => x !== folderId);
    await S.put(STORE_OF[ref.kind], o);
  };
  /** Tareas que usan este elemento como adjunto. */
  D.usages = ref => S.all('tasks').filter(t => (t.attachments || []).some(a => a.kind === ref.kind && a.id === ref.id));
  D.deleteItems = async refs => {
    const put = [], del = [];
    const gone = new Set();
    for (const ref of refs) {
      if (ref.kind === 'folder') { await D.deleteFolder(ref.id); continue; }
      if (!D.item(ref)) continue;
      del.push([STORE_OF[ref.kind], ref.id]);
      if (ref.kind === 'file') del.push(['blobs', ref.id]);
      gone.add(D.refKey(ref));
    }
    if (!gone.size) return;
    for (const t of S.all('tasks')) {
      const att = (t.attachments || []).filter(a => !gone.has(D.refKey(a)));
      if (att.length !== (t.attachments || []).length) put.push(['tasks', { ...t, attachments: att, updatedAt: now() }]);
    }
    await S.commit({ put, del });
    for (const k of gone) if (k.startsWith('file:')) D.revokeURL(k.slice(5));
  };

  /* URLs de blobs (una por archivo, se reutiliza) */
  const urls = new Map();
  D.blobURL = async id => {
    if (urls.has(id)) return urls.get(id);
    const blob = await S.getBlob(id); if (!blob) return null;
    const u = URL.createObjectURL(blob); urls.set(id, u); return u;
  };
  D.revokeURL = id => { if (urls.has(id)) { URL.revokeObjectURL(urls.get(id)); urls.delete(id); } };

  /* ---------------- Etiquetas ---------------- */
  /** Opciones de etiqueta: materias, carpetas y etiquetas personalizadas (todas con ID estable). */
  D.tagOptions = () => {
    const out = [];
    for (const f of S.all('folders').sort((a, b) => a.name.localeCompare(b.name, 'es'))) out.push({ id: f.id, name: f.name, color: D.folderColor(f), type: f.isSubject ? 'subject' : 'folder' });
    for (const t of S.all('tags').sort((a, b) => a.name.localeCompare(b.name, 'es'))) out.push({ id: t.id, name: t.name, color: t.color, type: 'custom' });
    return out;
  };
  D.tagInfo = id => {
    const f = S.get('folders', id); if (f) return { id, name: f.name, color: D.folderColor(f), type: f.isSubject ? 'subject' : 'folder' };
    const t = S.get('tags', id); if (t) return { id, name: t.name, color: t.color, type: 'custom' };
    return null;
  };
  D.createTag = async (name, color) => {
    name = String(name || '').trim(); if (!name) return null;
    const existing = S.all('tags').find(t => t.name.toLowerCase() === name.toLowerCase());
    if (existing) return existing;
    const t = { id: U.uid('tag'), name, color: color || U.PALETTE[S.count('tags') % U.PALETTE.length], createdAt: now() };
    await S.put('tags', t); return t;
  };
  D.updateTag = async (id, patch) => { const t = S.get('tags', id); if (!t) return; Object.assign(t, patch); await S.put('tags', t); };
  D.deleteTag = async id => {
    const put = [];
    for (const t of S.all('tasks')) if ((t.tagIds || []).includes(id)) put.push(['tasks', { ...t, tagIds: t.tagIds.filter(x => x !== id), updatedAt: now() }]);
    await S.commit({ put, del: [['tags', id]] });
  };

  /* ---------------- Pendientes ⇄ Calendario ---------------- */
  D.newTask = () => ({ id: U.uid('tsk'), title: '', description: '', createdAt: now(), startDate: U.today(), duration: 7, unit: 'days', dueDate: null, tagIds: [], attachments: [], links: [], lists: [], questions: '', done: false, eventId: null });
  /** Cantidad de preguntas (opcional) de una tarea: número ≥ 0 o null si no se indicó. */
  D.taskQuestions = t => { const n = Number(t && t.questions); return t && t.questions !== '' && t.questions != null && Number.isFinite(n) && n >= 0 ? Math.round(n) : null; };
  D.computeDue = t => {
    if (!U.isISODate(t.startDate)) return null;
    const n = Number(t.duration);
    if (t.duration === '' || t.duration == null || !Number.isFinite(n) || n < 0) return null;
    return U.addDays(t.startDate, Math.round(n * (t.unit === 'weeks' ? 7 : 1)));
  };
  /** Guarda la tarea y crea/actualiza/elimina su evento en la MISMA transacción (sin duplicados). */
  D.saveTask = async task => {
    const t = { ...task, updatedAt: now() };
    t.title = (t.title || '').trim() || 'Tarea sin título';
    t.dueDate = D.computeDue(t);
    // Cuándo se marcó como hecho (para «Rendimiento» y los consejos de BunnyBuddy)
    const prev = S.get('tasks', t.id);
    if (t.done) { if (!t.doneAt || !(prev && prev.done)) t.doneAt = (prev && prev.done && prev.doneAt) || now(); }
    else t.doneAt = null;
    const put = [['tasks', t]], del = [];
    const linked = S.all('events').filter(e => e.taskId === t.id);
    let ev = linked.find(e => e.id === t.eventId) || linked[0] || null;
    for (const e of linked) if (!ev || e.id !== ev.id) del.push(['events', e.id]);
    if (t.dueDate) {
      if (!ev) {
        const first = (t.tagIds || []).map(D.tagInfo).find(Boolean);
        ev = { id: U.uid('evt'), taskId: t.id, taskIds: [], color: first ? first.color : '#f29bb8', description: '', createdAt: now() };
      }
      ev = { ...ev, title: t.title, date: t.dueDate, updatedAt: now() };
      t.eventId = ev.id; put.push(['events', ev]);
    } else {
      if (ev) del.push(['events', ev.id]);
      t.eventId = null;
    }
    await S.commit({ put, del });
    // BunnyBuddy te acompaña: cada tarea que terminás lo cansa y lo ensucia un poco
    if (t.done && !(prev && prev.done) && DX.bunnyNeeds && DX.bunnyNeeds.didTask) DX.bunnyNeeds.didTask().catch(() => {});
    return t;
  };
  D.deleteTask = async id => {
    const del = [['tasks', id]], put = [];
    for (const e of S.all('events')) {
      if (e.taskId === id) del.push(['events', e.id]);
      else if ((e.taskIds || []).includes(id)) put.push(['events', { ...e, taskIds: e.taskIds.filter(x => x !== id), updatedAt: now() }]);
    }
    await S.commit({ put, del });
  };
  D.attach = async (taskId, refs) => {
    const t = S.get('tasks', taskId); if (!t) return 0;
    let added = 0;
    t.attachments = t.attachments || [];
    for (const r of refs) {
      if (r.kind !== 'file' && r.kind !== 'note') continue;
      if (!D.item(r) || t.attachments.some(a => a.kind === r.kind && a.id === r.id)) continue;
      t.attachments.push({ kind: r.kind, id: r.id }); added++;
    }
    if (added) { t.updatedAt = now(); await S.put('tasks', t); }
    return added;
  };
  D.detach = async (taskId, ref) => {
    const t = S.get('tasks', taskId); if (!t) return;
    t.attachments = (t.attachments || []).filter(a => !(a.kind === ref.kind && a.id === ref.id));
    t.updatedAt = now(); await S.put('tasks', t);
  };
  /** Guarda un evento. Si está vinculado a una tarea, la tarea se actualiza en la misma transacción. */
  D.saveEvent = async evt => {
    const e = { ...evt, updatedAt: now() };
    e.title = (e.title || '').trim() || 'Evento';
    e.taskIds = [...new Set(e.taskIds || [])].filter(id => id !== e.taskId);
    if (!e.id) { e.id = U.uid('evt'); e.createdAt = now(); }
    const put = [['events', e]];
    if (e.taskId) {
      const t = S.get('tasks', e.taskId);
      if (t) {
        t.title = e.title;
        if (e.date !== t.dueDate) {
          const days = U.diffDays(t.startDate, e.date);
          if (days < 0) { t.startDate = e.date; t.duration = 0; t.unit = 'days'; }
          else if (t.unit === 'weeks' && days % 7 === 0) t.duration = days / 7;
          else { t.duration = days; t.unit = 'days'; }
          t.dueDate = e.date;
        }
        t.eventId = e.id; t.updatedAt = now();
        put.push(['tasks', t]);
      } else e.taskId = null;
    }
    await S.commit({ put });
    return e;
  };
  D.deleteEvent = async id => { const e = S.get('events', id); if (!e || e.taskId) return false; await S.del('events', id); return true; };
  /** Ajusta inicio/plazo de una tarea para que venza en `date` (sin guardar). */
  const retarget = (t, date) => {
    const days = U.diffDays(t.startDate, date);
    if (!U.isISODate(t.startDate) || days < 0) { t.startDate = date < U.today() ? date : U.today(); }
    const d = U.diffDays(t.startDate, date);
    if (t.unit === 'weeks' && d % 7 === 0) t.duration = d / 7; else { t.duration = d; t.unit = 'days'; }
    t.dueDate = date;
  };
  /** Cambia (o quita, con null) la fecha de entrega de una tarea. Su evento se mueve o se borra solo. */
  D.setTaskDue = async (taskId, date) => {
    const t = S.get('tasks', taskId); if (!t) return null;
    const c = { ...t };
    if (date) retarget(c, date); else { c.duration = ''; c.dueDate = null; }
    return D.saveTask(c);
  };
  /** Quita una fecha del calendario: borra el evento, o si es la entrega de una tarea, le saca la fecha (la tarea queda). */
  D.removeDate = async id => {
    const e = S.get('events', id); if (!e) return false;
    if (e.taskId && S.get('tasks', e.taskId)) { await D.setTaskDue(e.taskId, null); return 'task'; }
    await S.del('events', id); return 'event';
  };
  /** Mueve TODO lo de un día (eventos y entregas) a otro día, en una sola transacción. */
  D.moveDay = async (from, to) => {
    if (!U.isISODate(from) || !U.isISODate(to) || from === to) return 0;
    const put = []; const seen = new Set();
    for (const e of S.all('events').filter(x => x.date === from)) {
      put.push(['events', { ...e, date: to, updatedAt: now() }]);
      if (e.taskId) { const t = S.get('tasks', e.taskId); if (t) { const c = { ...t, updatedAt: now() }; retarget(c, to); put.push(['tasks', c]); seen.add(t.id); } }
    }
    for (const t of S.all('tasks').filter(x => x.dueDate === from && !seen.has(x.id))) { const c = { ...t, updatedAt: now() }; retarget(c, to); put.push(['tasks', c]); }
    if (put.length) await S.commit({ put });
    return put.filter(p => p[0] === 'events' || !S.all('events').some(e => e.taskId === p[1].id)).length;
  };
  /** Pendientes de un día: los que vencen ese día y los asociados a eventos de ese día. */
  D.tasksOn = date => {
    const map = new Map();
    for (const t of S.all('tasks')) if (t.dueDate === date) map.set(t.id, { task: t, reason: 'vence' });
    for (const e of S.all('events')) if (e.date === date) for (const id of e.taskIds || []) {
      const t = S.get('tasks', id); if (t && !map.has(id)) map.set(id, { task: t, reason: 'asociado', event: e });
    }
    return [...map.values()];
  };

  /* ---------------- Notas ---------------- */
  D.newNote = (folderId = null) => ({ id: U.uid('not'), title: '', html: '', color: '#fffdf2', folderId, linkFolderIds: [], pinned: false, createdAt: now(), updatedAt: now() });
  D.saveNote = async note => { const n = { ...note, updatedAt: now() }; await S.put('notes', n); return n; };
  D.noteText = n => (new DOMParser().parseFromString(n.html || '', 'text/html').body.textContent || '').trim();
})();
