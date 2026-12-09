/* =====================================================================
   Pendientes: trabajos, tareas, exámenes y actividades.
   - Pestañas fijas «Tareas pendientes» y «Tareas terminadas» + pestañas
     propias que el usuario arma con un grupo de tareas (settings.taskTabs)
   - Plazo en días o semanas → fecha límite calculada + cuenta regresiva
   - Cada tarea crea/actualiza/elimina su evento de Calendario (DX.data)
   - Adjuntos = referencias por ID a archivos/notas (sin copias) + enlaces
   - Editar abre la tarea en un panel dentro de la ventana («← Volver»)
   ===================================================================== */
(function () {
  'use strict';
  const DX = window.DX, U = DX.util, h = U.h, S = DX.store, D = DX.data, UI = DX.ui;

  /* ---- Tipo de pendiente (t.kind): trabajo práctico, examen, recuperatorio… ----
     Si una tarea no tiene tipo elegido, se adivina por el título («Parcial 2» → parcial)
     y si no, es un trabajo práctico (como se contaba antes). */
  const KINDS = [
    { id: 'tp', label: 'Trabajo práctico', one: 'trabajo práctico', many: 'trabajos prácticos', ic: '📝', c: '#5aa9d6', re: /\b(tp|t\.p\.|trabajo pr[aá]ctico|pr[aá]ctico)\b/i },
    { id: 'examen', label: 'Examen', one: 'examen', many: 'exámenes', ic: '📖', c: '#e0709a', re: /\b(examen|ex[aá]menes|evaluaci[oó]n)\b/i },
    { id: 'parcial', label: 'Parcial', one: 'parcial', many: 'parciales', ic: '🧪', c: '#e8963c', re: /\bparcial(es)?\b/i },
    { id: 'recu', label: 'Recuperatorio', one: 'recuperatorio', many: 'recuperatorios', ic: '🔁', c: '#d65a5a', re: /\b(recu|recuperatorios?)\b/i },
    { id: 'expo', label: 'Exposición', one: 'exposición', many: 'exposiciones', ic: '🎤', c: '#9b7fd1', re: /\b(expo|exposici[oó]n|exposiciones|oral)\b/i },
    { id: 'defensa', label: 'Defensa oral', one: 'defensa oral', many: 'defensas orales', ic: '🗣', c: '#3fa7a0', re: /\bdefensas?\b/i },
    { id: 'final', label: 'Final', one: 'final', many: 'finales', ic: '🎓', c: '#5fae4f', re: /\bfinal(es)?\b/i },
    { id: 'otro', label: 'Otro', one: 'otra tarea', many: 'otras tareas', ic: '📌', c: '#8a99a8', re: null },
  ];
  const KIND = new Map(KINDS.map(k => [k.id, k]));
  // Orden para adivinar: lo más específico primero (un «Recuperatorio del parcial» es recuperatorio)
  const GUESS = ['recu', 'final', 'parcial', 'defensa', 'expo', 'examen', 'tp'].map(id => KIND.get(id));
  const kindOf = t => KIND.get(t && t.kind) || GUESS.find(k => k.re.test((t && t.title) || '')) || KIND.get('tp');
  /** «3 trabajos prácticos, 1 examen y 1 exposición» */
  function kindSummary(tasks) {
    const n = new Map();
    for (const t of tasks) { const k = kindOf(t); n.set(k, (n.get(k) || 0) + 1); }
    const parts = KINDS.filter(k => n.has(k)).map(k => ({ k, n: n.get(k), text: `${n.get(k)} ${n.get(k) === 1 ? k.one : k.many}` }));
    return parts;
  }
  DX.taskKinds = { list: KINDS, of: kindOf, summary: kindSummary };
  /* ---- Prioridad (t.priority): la elegís vos; BunnyBuddy la usa para aconsejar ---- */
  const PRIOS = [
    { id: 'alta', label: 'Alta', ic: '🔥', c: '#e0709a' },
    { id: 'normal', label: 'Normal', ic: '🌿', c: '#7cbf6a' },
    { id: 'baja', label: 'Baja', ic: '🫧', c: '#8fb6d8' },
  ];
  DX.taskPrios = PRIOS;
  /** 🥕 Empezar a estudiar este pendiente con el Pomodoro (queda asociado: los minutos se registran en el pendiente y su materia). */
  async function studyWithPomo(taskId) {
    const P = DX.pomodoro;
    if (!P) { UI.toast('El Pomodoro no está disponible.', 'error'); return; }
    const t = S.get('tasks', taskId); if (!t) return;
    const same = P.state.taskId === taskId;
    if (P.state.phase !== 'focus' && !P.state.running) await P.setPhase('focus');
    P.setTask(taskId);
    if (!P.state.running) P.start();
    UI.toast(same && P.state.running ? `🥕 Ya estás estudiando «${t.title}».` : `🥕 ¡A estudiar! Pomodoro con «${t.title}».`, 'ok');
    if (DX.study && DX.study.open) DX.study.open('pomodoro');
  }
  /** ¿El Pomodoro está corriendo con este pendiente? */
  const pomoOn = taskId => !!(DX.pomodoro && DX.pomodoro.state.running && DX.pomodoro.state.taskId === taskId);
  function kindMenu(x, y, current, onPick) {
    UI.menu(x, y, KINDS.map(k => ({ label: k.label + (k.id === current ? '  ✓' : ''), icon: k.ic, run: () => onPick(k.id) })));
  }
  async function setKind(taskId, kind) {
    const t = S.get('tasks', taskId); if (!t || t.kind === kind) return;
    await D.saveTask({ ...t, kind });
  }

  /* ---- Pestañas propias (guardadas en settings, compartidas entre ventanas) ---- */
  const getTabs = () => S.setting('taskTabs', []).map(tb => ({ ...tb, taskIds: (tb.taskIds || []).filter(id => S.has('tasks', id)) }));
  const saveTabs = tabs => S.setSetting('taskTabs', tabs);
  async function addToTab(tabId, ids) {
    const tabs = getTabs(); const tb = tabs.find(x => x.id === tabId); if (!tb) return;
    tb.taskIds = [...new Set([...tb.taskIds, ...ids])]; await saveTabs(tabs);
  }
  async function removeFromTab(tabId, id) {
    const tabs = getTabs(); const tb = tabs.find(x => x.id === tabId); if (!tb) return;
    tb.taskIds = tb.taskIds.filter(x => x !== id); await saveTabs(tabs);
  }
  async function createTab(initialIds = []) {
    const name = await UI.prompt({ title: 'Nueva pestaña', icon: '📌', label: 'Nombre de la pestaña', placeholder: 'Ej.: Parciales de junio, Grupo de Historia', okLabel: 'Crear' });
    if (!name) return null;
    const tb = { id: U.uid('ttab'), name, taskIds: initialIds };
    await saveTabs([...getTabs(), tb]);
    return tb;
  }

  /* ---- Materia de cada trabajo práctico (las materias son carpetas marcadas como materia) ---- */
  /* Categoría de un pendiente = la materia o carpeta donde va (una sola).
     Las etiquetas propias (inventadas por el usuario) son aparte. */
  const catLabel = f => (f.isSubject ? f.name : D.folderPath(f.id).map(x => x.name).join(' › '));
  /** Materias primero (A-Z) y después las carpetas comunes (por ruta). */
  const categories = () => [...D.subjects(), ...S.all('folders').filter(f => !f.isSubject).sort((a, b) => catLabel(a).localeCompare(catLabel(b), 'es'))];
  const categoryOf = t => {
    const fs = (t.tagIds || []).map(id => S.get('folders', id)).filter(Boolean);
    return fs.find(f => f.isSubject) || fs[0] || null;
  };
  /** Asigna UNA materia/carpeta (reemplaza la anterior). catId null = sin categoría. */
  const withCategory = (tagIds, catId) => {
    const rest = (tagIds || []).filter(id => !S.has('folders', id));
    return catId ? [catId, ...rest] : rest;
  };
  /** Vincular archivos/notas/enlaces (por referencia) con uno o varios pendientes. */
  DX.linkToTasks = refs => {
    refs = (refs || []).filter(r => r.kind === 'file' || r.kind === 'note');
    if (!refs.length) { UI.toast('Solo se pueden vincular archivos, enlaces, imágenes o notas (no carpetas).', 'info'); return; }
    const tasks = S.all('tasks').sort((a, b) => (a.done - b.done) || ((a.dueDate || '9999') < (b.dueDate || '9999') ? -1 : 1));
    if (!tasks.length) { UI.toast('Todavía no hay pendientes. Creá uno primero.', 'info'); return; }
    const chosen = new Set();
    const box = h('div.t-pick');
    for (const t of tasks) {
      const c = categoryOf(t);
      const already = refs.every(r => (t.attachments || []).some(a => a.kind === r.kind && a.id === r.id));
      const cb = h('input', { type: 'checkbox', disabled: already, checked: already, on: { change: () => { cb.checked ? chosen.add(t.id) : chosen.delete(t.id); } } });
      box.append(h('label.t-pick-row', cb, h('span', t.title), h('small', already ? '✓ ya vinculado' : [c ? `📚 ${catLabel(c)}` : 'sin categoría', t.done ? ' · terminado' : t.dueDate ? ` · 📅 ${U.fmtDate(t.dueDate)}` : ''].join(''))));
    }
    const what = refs.length === 1 ? `«${D.itemName(refs[0])}»` : `${refs.length} elementos`;
    UI.dialog({ title: `Vincular ${what} con pendientes`, icon: '📎', width: 480,
      body: h('div', h('p.small', 'Elegí uno o varios pendientes. Se vincula el mismo archivo: no se hacen copias.'), box),
      actions: [{ label: 'Cancelar' }, { label: 'Vincular', kind: 'primary', run: async () => {
        if (!chosen.size) { UI.toast('Marcá al menos un pendiente.', 'info'); return false; }
        for (const id of chosen) await D.attach(id, refs);
        UI.toast(`📎 Vinculado con ${U.plural(chosen.size, 'pendiente', 'pendientes')}.`, 'ok');
      } }] });
  };
  async function createSubject() {
    const name = h('input.inp', { type: 'text', placeholder: 'Ej.: Biología, Historia, Matemática' });
    let color = U.PALETTE[D.subjects().length % U.PALETTE.length];
    return new Promise(resolve => {
      let created = null;
      UI.dialog({ title: 'Nueva materia', icon: '📚', width: 420,
        body: h('div.form', h('label.fld', h('span', 'Nombre de la materia'), name), h('div.fld', h('span', 'Color'), UI.colorRow(color, c => { color = c; })),
          h('p.small', 'La materia también aparece como carpeta en el Explorador y en Spacebook, para guardar ahí sus archivos.')),
        actions: [{ label: 'Cancelar' }, { label: 'Crear materia', kind: 'primary', run: async () => {
          if (!name.value.trim()) { name.focus(); return false; }
          created = await D.createFolder({ name: name.value, isSubject: true, color });
        } }],
        onClose: () => resolve(created) });
      setTimeout(() => name.focus(), 30);
    });
  }
  function categoryMenu(x, y, current, onPick) {
    const cats = categories();
    UI.menu(x, y, [
      { label: 'Nueva materia…', icon: '✚', run: async () => { const f = await createSubject(); if (f) onPick(f.id); } },
      cats.length ? '-' : null,
      ...cats.map(f => ({ label: catLabel(f) + (current && current.id === f.id ? '  ✓' : ''), icon: f.isSubject ? '📚' : '📁', run: () => onPick(f.id) })),
      current ? '-' : null,
      current ? { label: 'Quitar (sin categoría)', icon: '×', run: () => onPick(null) } : null,
    ]);
  }

  /* ---- Texto seleccionado → consignas ----
     Los renglones cortados (PDF) se unen en una consigna; si trae varios ítems
     numerados («1)», «a.», «•»…) se arma una consigna por ítem. */
  const ITEM_START = /^\s*(?:\(?\d{1,3}\s*[).\-:]|\(?[a-zA-Z]\s*\)|[a-zA-Z]\.\s|[-•*☐□▪◦●➢►])\s*/;
  function textToItems(s) {
    const lines = String(s || '').replace(/\r/g, '').split('\n').map(x => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const out = [];
    for (const ln of lines) {
      if (!out.length || ITEM_START.test(ln)) { out.push(ln); continue; }
      const prev = out[out.length - 1];
      out[out.length - 1] = /[a-záéíóúñ]-$/i.test(prev) ? prev.slice(0, -1) + ln : `${prev} ${ln}`;   // palabra cortada con guion
    }
    return out.map(x => x.replace(/^\s*[-•*☐□▪◦●➢►]\s*/, '').trim()).filter(Boolean);
  }
  const isTextDrag = e => !DX.dnd.current && e.dataTransfer && [...e.dataTransfer.types].includes('text/plain') && ![...e.dataTransfer.types].includes('Files');
  /* ---- 🔊 Pasar las consignas (y sus respuestas) a DictadoXD para que te las dicte ---- */
  /* Numeración: las consignas casi siempre ya vienen numeradas («1.», «2)», «a)», «b.», «IV.»…),
     así que NO se les agrega número. Cada respuesta lleva la MISMA marca que su consigna
     (si la consigna no tiene, la respuesta tampoco), y si la respuesta ya empieza numerada, se deja igual. */
  const MARK = /^\s*(\(?\s*(?:\d{1,3}|[a-zñ]|[ivxlc]{1,6})\s*[.)º°]|\d{1,3}\s*-)\s+/i;
  const markOf = s => { const m = String(s || '').match(MARK); return m ? m[1].replace(/\s+/g, '') : ''; };
  function dictationText(t, order) {
    const items = (t.lists || []).flatMap(l => (l.items || []).filter(i => String(i.text || '').trim()));
    const ans = i => String(i.answer || '').trim();
    const ansWithMark = i => { const a = ans(i), m = markOf(i.text); return !m || MARK.test(a) ? a : `${m} ${a}`; };
    const out = [];
    if ((t.title || '').trim()) out.push(`${t.title.trim()}.`);
    if (order === 'all') {
      out.push('Consignas.');
      items.forEach(i => out.push(i.text.trim()));
      if (items.some(ans)) {
        out.push('Respuestas.');
        items.forEach(i => { if (ans(i)) out.push(ansWithMark(i)); });
      }
    } else {
      items.forEach(i => out.push(`${i.text.trim()}${ans(i) ? `\nRespuesta: ${ans(i)}` : ''}`));
    }
    return out.join('\n\n');
  }
  DX.tasksDictation = { text: (t, order) => dictationText(t, order) };
  /** quick = enviar directo a DictadoXD (sin preguntar), con el orden que elegiste la última vez. */
  function dictateTask(t, quick) {
    const items = (t.lists || []).flatMap(l => (l.items || []).filter(i => String(i.text || '').trim()));
    if (!items.length) { UI.toast('Este pendiente todavía no tiene consignas para dictar.', 'info'); return; }
    if (!DX.dictadoxd || !DX.dictadoxd.put) { UI.toast('No encontré DictadoXD.', 'error'); return; }
    const nAns = items.filter(i => String(i.answer || '').trim()).length;
    const go = order => { S.setSetting('dictateOrder', order); DX.dictadoxd.put(dictationText(t, order), `«${t.title || 'el pendiente'}»`); };
    if (quick) { go(S.setting('dictateOrder', 'pair') === 'all' ? 'all' : 'pair'); return; }
    UI.dialog({ title: 'Dictar consignas', icon: '🔊', width: 500,
      body: h('div', h('p.dlg-msg', `${items.length} ${items.length === 1 ? 'consigna' : 'consignas'}${nAns ? ` · ${nAns} con respuesta` : ' (todavía sin respuestas)'}. ¿Cómo te las dicto?`),
        h('p.small', '📋 Todas juntas: primero todas las preguntas y después todas las respuestas. · 🔁 Una por una: cada pregunta con su respuesta abajo.')),
      actions: [{ label: 'Cancelar' },
        { label: '📋 Preguntas y después respuestas', kind: 'blue', run: () => { go('all'); } },
        { label: '🔁 Pregunta + su respuesta', kind: 'primary', run: () => { go('pair'); } }] });
  }
  /** Agrega consignas (desde un texto) al final de la primera lista de un pendiente. */
  async function addConsignas(taskId, text) {
    const t0 = S.get('tasks', taskId); if (!t0) return 0;
    const items = textToItems(text); if (!items.length) return 0;
    const lists = (t0.lists || []).map(l => ({ ...l, items: [...(l.items || [])] }));
    if (!lists.length) lists.push({ id: U.uid('lst'), title: 'Consignas', items: [] });
    lists[0].items.push(...items.map(x => ({ id: U.uid('itm'), text: x, done: false })));
    await D.saveTask({ ...t0, lists });
    UI.toast(`☑ ${items.length === 1 ? 'Consigna agregada' : `${items.length} consignas agregadas`} a «${t0.title || 'Sin título'}».`, 'ok');
    return items.length;
  }
  DX.addConsignas = addConsignas;

  /* ---- Contador: fecha límite + días para estudiar ---- */
  const ALERT_DAYS = 4;   // avisa cuando quedan MENOS de 4 días para entregar
  /** Plan de un pendiente: días que faltan, si es urgente y en qué día de estudio va. null = sin fecha. */
  function planOf(t) {
    const due = t.dueDate || D.computeDue(t);
    if (!due) return null;
    const left = U.diffDays(U.today(), due);
    const n = Number(t.studyDays) > 0 ? Math.round(Number(t.studyDays)) : 0;
    const p = { due, left, urgent: !t.done && left >= 0 && left < ALERT_DAYS, studyDays: n, studyStart: null, startsIn: 0, studyDay: null };
    if (n) {
      p.studyStart = U.addDays(due, -n);
      const k = U.diffDays(p.studyStart, U.today());   // días desde que empieza el estudio
      if (k < 0) p.startsIn = -k; else if (left >= 0) p.studyDay = Math.min(n, k + 1);
    }
    return p;
  }
  /** Qué tan cerca está la entrega → nivel (y color) del contador. */
  const nearLevel = left => (left < 0 ? 'late' : left === 0 ? 'today' : left === 1 ? 'tomorrow' : left <= 3 ? 'near' : left <= 6 ? 'mid' : left <= 14 ? 'ok' : 'far');
  const NEAR_TEXT = { far: '😌 Tranqui, falta bastante', ok: '🙂 Tenés tiempo, pero no lo dejes para último momento', mid: '📚 Se acerca: buen momento para ir empezando', near: '⏰ ¡Queda poco!', tomorrow: '🔥 ¡Se entrega mañana!', today: '🚨 ¡Se entrega hoy!', late: '⚠ Ya pasó la fecha de entrega' };
  function studyLine(p, big) {
    if (!p || !p.studyDays || p.left < 0) return null;
    if (p.startsIn > 0) return h('div.t-study', `📚 Empezás a estudiar el ${U.fmtDate(p.studyStart)}${big ? ` (en ${U.plural(p.startsIn, 'día', 'días')})` : ''}`);
    return h('div.t-study', h('span', `📚 Día ${p.studyDay} de ${p.studyDays} de estudio`),
      h('div.bar', h('i', { style: { width: `${Math.round((p.studyDay / p.studyDays) * 100)}%` } })));
  }
  /** Aviso al abrir el escritorio (una vez por día): pendientes con menos de 4 días para entregar. */
  DX.taskAlerts = async (force) => {
    const urgent = S.all('tasks').map(t => ({ t, p: planOf(t) })).filter(x => x.p && x.p.urgent).sort((a, b) => a.p.left - b.p.left);
    if (!urgent.length || (!force && S.setting('taskAlertDay', '') === U.today())) return;
    await S.setSetting('taskAlertDay', U.today());
    const when = l => (l === 0 ? '¡hoy!' : l === 1 ? 'mañana' : `en ${l} días`);
    const dlg = UI.dialog({ title: `Quedan menos de ${ALERT_DAYS} días`, icon: '⏰', width: 460,
      body: h('div.t-alert-list', h('p.dlg-msg', urgent.length === 1 ? 'Tenés un trabajo que se entrega pronto:' : `Tenés ${urgent.length} trabajos que se entregan pronto:`),
        urgent.map(({ t, p }) => h('button.t-alert-row', { type: 'button', on: { click: () => { dlg.close(); DX.wm.open('tasks', { taskId: t.id }); } } },
          h('b', t.title), h('span', `Se entrega ${when(p.left)} · ${U.fmtDate(p.due)}`)))),
      actions: [{ label: 'Más tarde' }, { label: '📋 Ver Pendientes', kind: 'primary', run: () => { DX.wm.open('tasks', {}); } }] });
  };

  /* Compartido con el Asistente (misma lógica de materias, sin duplicarla) */
  DX.taskCats = { categories, catLabel, categoryOf, withCategory, createSubject, categoryMenu };

  /** Crear un pendiente rápido que se entrega el día `due` (desde el Calendario).
      opts.title: nombre sugerido. Devuelve el pendiente creado (o null si se canceló). */
  DX.quickTask = (due, opts = {}) => new Promise(resolve => {
    let kind = null, catId = null, done = false;
    const ttl = h('input.inp', { type: 'text', value: opts.title || '', placeholder: 'Ej.: TP 3 de Historia, Parcial de Mate…' });
    const dt = h('input.inp', { type: 'date', value: due });
    const qs = h('input.inp', { type: 'number', min: '0', step: '1', placeholder: 'Opcional', style: { width: '110px' } });
    const kindRow = h('div.t-kinds');
    const paintKind = () => {
      U.clear(kindRow);
      const cur = kind || kindOf({ title: ttl.value }).id;
      kindRow.append(...KINDS.map(k => h('button.t-kind', { type: 'button', class: k.id === cur ? 't-kind on' : 't-kind', style: { '--kc': k.c },
        on: { click: () => { kind = k.id; paintKind(); } } }, `${k.ic} ${k.label}`)));
    };
    ttl.addEventListener('input', () => { if (!kind) paintKind(); });
    const sel = h('select.inp', { on: { change: async () => {
      if (sel.value === '__new') { const f = await createSubject(); paintCats(f ? f.id : catId); } else catId = sel.value || null;
    } } });
    const paintCats = cur => {
      catId = cur || null; U.clear(sel);
      sel.append(h('option', { value: '' }, '— Sin materia —'), ...categories().map(f => h('option', { value: f.id, selected: f.id === catId }, `${f.isSubject ? '📚' : '📁'} ${catLabel(f)}`)),
        h('option', { value: '__new' }, '＋ Nueva materia…'));
      sel.value = catId || '';
    };
    paintKind(); paintCats(opts.catId || null);
    async function create(open) {
      if (!ttl.value.trim()) { ttl.focus(); UI.toast('Poné un nombre para el pendiente.', 'info'); return false; }
      if (!U.isISODate(dt.value)) { dt.focus(); return false; }
      const t = D.newTask();
      t.title = ttl.value.trim();
      t.kind = kind || kindOf(t).id;
      t.tagIds = withCategory([], catId);
      if (qs.value !== '') t.questions = String(Math.max(0, Math.round(Number(qs.value) || 0)));
      // Plazo: de hoy hasta la fecha elegida (si la fecha ya pasó, vence ese día)
      const today = U.today(), n = U.diffDays(today, dt.value);
      if (n >= 0) { t.startDate = today; t.duration = n; } else { t.startDate = dt.value; t.duration = 0; }
      t.unit = 'days';
      const saved = await D.saveTask(t);
      done = true; resolve(saved);
      UI.toast(`📋 Pendiente «${saved.title}» creado para el ${U.fmtDate(saved.dueDate || dt.value)}.`, 'ok');
      if (open) DX.wm.open('tasks', { taskId: saved.id });
    }
    UI.dialog({ title: 'Nuevo pendiente', icon: '📋', width: 520,
      body: h('div.form',
        h('label.fld', h('span', 'Nombre'), ttl),
        h('div.fld', h('span', 'Tipo'), kindRow),
        h('div.row', h('label.fld', h('span', 'Se entrega el'), dt), h('label.fld', h('span', 'Materia'), sel), h('label.fld', h('span', 'Preguntas'), qs)),
        h('p.small', 'Aparece en Pendientes y en el Calendario. Las consignas y los archivos los agregás después, abriendo el pendiente.')),
      actions: [{ label: 'Cancelar' }, { label: 'Crear y abrir', run: () => create(true) }, { label: '📋 Crear pendiente', kind: 'primary', run: () => create(false) }],
      onClose: () => { if (!done) resolve(null); } });
    setTimeout(() => { ttl.focus(); ttl.select(); }, 50);
  });

  DX.apps.register({
    id: 'tasks', title: 'Pendientes', icon: DX.appIcons.tasks, accent: '#ee86ad', description: 'Trabajos, exámenes y actividades',
    size: { w: 980, h: 640 }, minSize: { w: 400, h: 320 },
    create(ctx) {
      const st = { tab: 'pending', filter: new Set(), match: 'any', search: '', showFilters: false, expanded: new Set(), subject: 'all', kind: null };
      const root = h('div.app.app-tasks');
      // Ventana a media pantalla (o más chica): tarjetas compactas para que entren 3 por fila
      if (window.ResizeObserver) new ResizeObserver(() => { const w = root.clientWidth; if (!w) return; root.classList.toggle('t-compact', w < 1100 || root.classList.contains('t-scaled')); root.classList.toggle('t-tiny', w < 640); }).observe(root);
      /* Ventana más chica que el tamaño normal: se achica TODO junto (íconos, letras, tarjetas) en vez de
         taparse. Solo si la ventana es muy angosta o con forma vertical pasa al diseño apretado. */
      // Tamaño de siempre: el de la ventana chica (todo al 75 %), también con la ventana grande o en pantalla
      // completa: así entran más tarjetas y se ve todo de un vistazo.
      const WIDE_W = 980, ZMAX = 0.75;
      const fitScale = () => {
        const W = ctx.body.clientWidth, H = ctx.body.clientHeight;
        const z = Math.min(ZMAX, W / WIDE_W);
        if (W && H && z >= 0.5 && (W >= H * 0.8 || W >= WIDE_W * ZMAX)) {
          const apply = zz => Object.assign(root.style, { zoom: String(zz), width: `${W / zz}px`, height: `${H / zz}px`, right: 'auto', bottom: 'auto' });
          root.classList.add('t-scaled', 't-compact');
          apply(z);
          // Si las tarjetas entran con lugar de sobra, se agranda TODO (hasta 100 %) para llenar la ventana
          const cardsEl = root.querySelector('.t-list > .t-cards');
          let best = z;
          if (cardsEl && cardsEl.children.length) {
            root.querySelectorAll('[data-head-z]').forEach(e => { e.style.zoom = ''; delete e.dataset.headZ; });
            const fits = () => cardsEl.scrollHeight <= cardsEl.clientHeight + 2;
            if (fits()) {
              let lo = z, hi = 1;
              apply(hi); if (fits()) lo = hi;
              else for (let i = 0; i < 6; i++) { const mid = (lo + hi) / 2; apply(mid); if (fits()) lo = mid; else hi = mid; }
              best = lo;
            }
            apply(best);
          }
          // Chrome a veces no redibuja las zonas con scroll al cambiar la escala: un empujoncito de 1 px las repinta
          if (root.dxZ !== best) { root.dxZ = best; repaintNudge(); }
        } else if (root.classList.contains('t-scaled')) {
          Object.assign(root.style, { zoom: '', width: '', height: '', right: '', bottom: '' });
          root.classList.remove('t-scaled'); root.dxZ = 1;
        }
      };
      const fitAll = () => { fitScale(); fitHead(); };
      if (window.ResizeObserver) new ResizeObserver(fitAll).observe(ctx.body);
      /* Lo de arriba (pestañas, botones, resumen, materias) ocupa como mucho 1/4 de la ventana:
         si no entra, se achica solo, así las tarjetas tienen siempre 3/4 del alto. */
      // Chrome a veces no redibuja las zonas con scroll al cambiar la escala: un empujoncito las repinta
      function repaintNudge() {
        requestAnimationFrame(() => { const sc = [...root.querySelectorAll('.t-cards, .t-content, .t-editor')]; sc.forEach(e => { e.dxT = e.scrollTop; e.style.willChange = 'transform'; e.scrollTop = e.dxT + 5; }); requestAnimationFrame(() => sc.forEach(e => { e.style.willChange = ''; e.scrollTop = e.dxT; })); });
      }
      function fitHead() {
        const cardsEl = root.querySelector('.t-list > .t-cards');
        const head = cardsEl ? [root.querySelector('.t-tabs'), ...[...cardsEl.parentElement.children].filter(e => e !== cardsEl)].filter(e => e && !e.hidden) : [];
        root.querySelectorAll('[data-head-z]').forEach(e => { if (!head.includes(e)) { e.style.zoom = ''; delete e.dataset.headZ; } });
        if (!head.length) return;
        head.forEach(e => { e.style.zoom = ''; });
        const total = head.reduce((s, e) => s + e.getBoundingClientRect().height, 0);
        // Lo de arriba solo se achica si las tarjetas necesitan el lugar (como mucho hasta 1/4 de la ventana)
        const rootR = root.getBoundingClientRect(), cR = cardsEl.getBoundingClientRect();
        const needed = [...cardsEl.children].reduce((m, c) => Math.max(m, c.getBoundingClientRect().bottom - cR.top), 0) + 14 + cardsEl.scrollTop * (cR.height / Math.max(1, cardsEl.clientHeight));
        const avail = Math.max(rootR.height * 0.25, rootR.height - needed);
        // Primero se achican pestañas, botones y materias; el resumen (textos + barra) queda grande
        const sumEl = head.find(e => e.classList.contains('t-headrow'));
        const sumH = sumEl ? sumEl.getBoundingClientRect().height : 0, rest = total - sumH;
        let zr = 1, zs = 1;
        if (total > avail) {
          zr = Math.max(0.6, (avail - sumH) / Math.max(1, rest));
          if (rest * zr + sumH > avail) zs = Math.max(0.6, (avail - rest * zr) / Math.max(1, sumH));
        }
        head.forEach(e => { const z = e === sumEl ? zs : zr; if (z < 1) { e.style.zoom = String(z); e.dataset.headZ = '1'; } else delete e.dataset.headZ; });
        repaintNudge();   // (siempre: Chrome a veces deja las tarjetas sin dibujar tras reacomodar)
      }
      const tabsBar = h('div.t-tabs', { role: 'tablist' });
      const content = h('div.t-content');
      root.append(tabsBar, content);
      ctx.body.append(root);
      let editor = null;   // {id, el, flush, cancel, destroy, focusTitle}

      /* ---------------- Pestañas ---------------- */
      function renderTabs() {
        U.clear(tabsBar);
        const all = S.all('tasks');
        const tabs = getTabs();
        if (!['pending', 'done'].includes(st.tab) && !tabs.some(x => x.id === st.tab)) st.tab = 'pending';
        const btn = (id, label, n, extra) => h('button.t-tab', { type: 'button', role: 'tab', class: `t-tab${st.tab === id && !editor ? ' on' : ''}${extra ? ` ${extra}` : ''}`, 'aria-selected': String(st.tab === id),
          on: { click: () => showTab(id), contextmenu: id.startsWith('ttab') ? e => { e.preventDefault(); tabMenu(id, e.clientX, e.clientY); } : null } },
          h('span.t-tab-l', label), h('span.t-tab-n', String(n)));
        tabsBar.append(
          btn('pending', '📋 Tareas pendientes', all.filter(t => !t.done).length),
          btn('done', '✅ Tareas terminadas', all.filter(t => t.done).length, 'done'));
        for (const tb of tabs) tabsBar.append(btn(tb.id, `📌 ${tb.name}`, tb.taskIds.length, 'own'));
        tabsBar.append(h('button.t-tab.add', { type: 'button', title: 'Crear una pestaña propia con un grupo de tareas', on: { click: async () => { const tb = await createTab(); if (tb) showTab(tb.id); } } }, '＋ Pestaña'));
      }
      function tabMenu(tabId, x, y) {
        const tb = getTabs().find(t => t.id === tabId); if (!tb) return;
        UI.menu(x, y, [
          { label: 'Renombrar pestaña…', icon: '✎', run: async () => {
            const name = await UI.prompt({ title: 'Renombrar pestaña', icon: '📌', label: 'Nombre de la pestaña', value: tb.name, okLabel: 'Guardar' });
            if (!name) return;
            const tabs = getTabs(); const x2 = tabs.find(t => t.id === tabId); if (!x2) return;
            x2.name = name; await saveTabs(tabs);
          } },
          { label: 'Agregar tareas a esta pestaña…', icon: '＋', run: () => pickTasksFor(tabId) },
          '-',
          { label: 'Eliminar pestaña (las tareas no se borran)', icon: '🗑', danger: true, run: async () => {
            if (!await UI.confirm({ title: 'Eliminar pestaña', icon: '📌', danger: true, okLabel: 'Eliminar', message: `¿Eliminar la pestaña «${tb.name}»? Las tareas siguen en «Tareas pendientes» / «Tareas terminadas».` })) return;
            await saveTabs(getTabs().filter(t => t.id !== tabId));
            if (st.tab === tabId) showTab('pending');
          } },
        ]);
      }
      function showTab(id) {
        if (editor) { editor.flush(); closeEditor(); }
        st.tab = id;
        if (!content.contains(listView.el)) { U.clear(content); content.append(listView.el); }
        renderTabs();
        listView.render();
      }
      /** Elegir qué tareas van en una pestaña propia (las tareas no se mueven: solo se agrupan). */
      function pickTasksFor(tabId) {
        const tb = getTabs().find(t => t.id === tabId); if (!tb) return;
        const tasks = S.all('tasks').filter(t => !tb.taskIds.includes(t.id)).sort((a, b) => (a.done - b.done) || a.title.localeCompare(b.title, 'es'));
        if (!tasks.length) { UI.toast('Todas las tareas ya están en esta pestaña.', 'info'); return; }
        const chosen = new Set();
        const box = h('div.t-pick', tasks.map(t => {
          const c = categoryOf(t);
          const cb = h('input', { type: 'checkbox', on: { change: () => { cb.checked ? chosen.add(t.id) : chosen.delete(t.id); } } });
          return h('label.t-pick-row', cb, h('span', t.title), h('small', [c ? `📚 ${catLabel(c)}` : 'sin categoría', t.done ? ' · terminada' : ''].join('')));
        }));
        UI.dialog({ title: `Agregar tareas a «${tb.name}»`, icon: '📌', width: 480, body: box,
          actions: [{ label: 'Cancelar' }, { label: 'Agregar', kind: 'primary', run: async () => {
            if (!chosen.size) { UI.toast('Marcá al menos una tarea.', 'info'); return false; }
            await addToTab(tabId, [...chosen]);
          } }] });
      }
      async function deleteAllDone() {
        const done = S.all('tasks').filter(t => t.done);
        if (!done.length) return;
        if (!await UI.confirm({ title: 'Borrar las terminadas', icon: '🗑', danger: true, okLabel: 'Borrar todas',
          message: `¿Borrar ${U.plural(done.length, 'tarea terminada', 'tareas terminadas')}? También se borran sus fechas del calendario. Los archivos adjuntos NO se borran.` })) return;
        for (const t of done) await D.deleteTask(t.id);
        UI.toast(`🗑 ${U.plural(done.length, 'tarea borrada', 'tareas borradas')}.`, 'ok');
      }
      /** Nuevo pendiente. catId: materia/carpeta de origen (desde Explorador/Spacebook o el filtro activo). */
      async function newTask(catId) {
        if (typeof catId !== 'string') catId = st.subject !== 'all' && st.subject !== 'none' ? st.subject : null;
        const t = D.newTask();
        t.title = 'Nueva tarea';
        if (catId && S.has('folders', catId)) t.tagIds = withCategory([], catId);
        const saved = await D.saveTask(t);
        if (st.tab.startsWith('ttab')) await addToTab(st.tab, [saved.id]);
        else if (st.tab === 'done') st.tab = 'pending';
        openEditor(saved.id, { isNew: true });
      }

      /* ---------------- Lista de tarjetas ---------------- */
      const listView = (() => {
        const el = h('div.t-list');
        const search = h('input.inp.search', { type: 'search', placeholder: 'Buscar tareas…', 'aria-label': 'Buscar tareas',
          on: { input: U.debounce(() => { st.search = search.value.trim().toLowerCase(); renderCards(); }, 150) } });
        const filterBtn = h('button.btn.sm', { type: 'button', title: 'Filtrar por materia, carpeta o etiqueta', on: { click: () => { st.showFilters = !st.showFilters; renderFilters(); } } }, '🏷 Filtrar');
        const matchBtn = h('button.btn.sm', { type: 'button', title: 'Mostrar las tareas que tengan alguna o todas las etiquetas marcadas', on: { click: () => { st.match = st.match === 'any' ? 'all' : 'any'; renderFilters(); renderCards(); } } });
        const tabActions = h('div.t-tabactions');
        const toolbar = h('div.t-toolbar',
          h('button.btn.primary', { type: 'button', title: 'Crear un pendiente nuevo', on: { click: () => newTask() } }, '＋ Nueva tarea'),
          DX.pomodoro ? h('button.btn.yellow', { type: 'button', title: 'Elegí un pendiente y empezá a estudiarlo con el Pomodoro', on: { click: e => { const r = e.currentTarget.getBoundingClientRect(); pomoMenu(r.left, r.bottom + 4); } } }, '🥕 Pomodoro') : null,
          search, tabActions);
        /** Menú «🥕 Pomodoro»: los pendientes sin terminar (primero los que se entregan antes) para empezar a estudiar uno. */
        function pomoMenu(x, y) {
          const P = DX.pomodoro;
          const list = S.all('tasks').filter(t => !t.done).sort((a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999')).slice(0, 14);
          const cur = P.state.taskId && S.get('tasks', P.state.taskId);
          UI.menu(x, y, [
            P.state.running ? { label: `Ver el Pomodoro (${cur ? `estudiando «${cur.title.slice(0, 30)}»` : 'corriendo'})`, icon: '⏱', run: () => DX.study && DX.study.open('pomodoro') } : null,
            P.state.running ? '-' : null,
            ...list.map(t => ({ label: `${t.title.slice(0, 44)}${t.dueDate ? ` · ${U.fmtDate(t.dueDate)}` : ''}${pomoOn(t.id) ? '  ✓' : ''}`, icon: '🥕', run: () => studyWithPomo(t.id) })),
            list.length ? null : { label: 'No tenés pendientes sin terminar', icon: '🌿', run: () => {} },
            '-',
            { label: 'Pomodoro sin pendiente', icon: '⏱', run: async () => { if (P.state.phase !== 'focus' && !P.state.running) await P.setPhase('focus'); P.setTask(null); if (!P.state.running) P.start(); DX.study && DX.study.open('pomodoro'); } },
          ].filter(Boolean));
        }   // (las etiquetas propias se quitaron de Pendientes)
        const filters = h('div.t-filters', { hidden: true });
        const counter = h('div.t-counter');
        const subjBar = h('div.t-subjbar');
        const cards = h('div.t-cards');
        // Botones + resumen + barra de progreso en UNA franja a lo ancho (aprovecha el espacio de la derecha)
        el.append(toolbar, h('div.t-headrow', counter), filters, subjBar, cards);

        /* Barra de materias: siempre visible. Filtra por materia y activa/desactiva el agrupado. */
        function inTab(t) {
          if (st.tab === 'pending') return !t.done;
          if (st.tab === 'done') return !!t.done;
          const tb = getTabs().find(x => x.id === st.tab); return !!tb && tb.taskIds.includes(t.id);
        }
        function renderSubjBar() {
          U.clear(subjBar);
          const cats = categories();
          if (st.subject !== 'all' && st.subject !== 'none' && !cats.some(f => f.id === st.subject)) st.subject = 'all';
          const tasks = S.all('tasks').filter(inTab);
          const n = id => tasks.filter(t => (id === 'none' ? !categoryOf(t) : categoryOf(t)?.id === id)).length;
          // Chip compacto: punto de color + nombre + cantidad (solo si hay)
          const chip = (id, label, color, count, title, extra = '') => h('button.t-sb', { type: 'button', title: (() => { const p = id === 'all' ? null : progressOf(id); return p && p.total ? `${title} · ✔ ${p.done} de ${p.total} terminados (${p.pct}%)` : title; })(), class: `t-sb${st.subject === id ? ' on' : ''}${extra}`, style: { '--c': color },
            on: { click: () => { st.subject = st.subject === id && id !== 'all' ? 'all' : id; renderSubjBar(); renderCards(); } } }, h('i.t-sb-dot'), h('span.t-sb-l', label), count ? h('span.t-sb-n', String(count)) : null);
          // Las materias con pendientes primero; las vacías se juntan en «＋N» para no llenar la barra
          const withN = cats.map(f => ({ f, n: n(f.id) }));
          const full = withN.filter(x => x.n > 0 || st.subject === x.f.id), empty = withN.filter(x => !(x.n > 0 || st.subject === x.f.id));
          const nNone = n('none');
          const scroller = h('div.t-sb-scroll',
            chip('all', 'Todas', '#83cadd', tasks.length, 'Ver todos'),
            nNone || st.subject === 'none' ? chip('none', 'Sin categoría', '#f29bb8', nNone, 'Pendientes que todavía no tienen materia ni carpeta') : null,
            ...full.map(x => chip(x.f.id, catLabel(x.f), D.folderColor(x.f), x.n, x.f.isSubject ? 'Materia' : 'Carpeta')),
            ...(st.showEmptySubj ? empty.map(x => chip(x.f.id, catLabel(x.f), D.folderColor(x.f), 0, x.f.isSubject ? 'Materia sin pendientes acá' : 'Carpeta sin pendientes acá', ' empty')) : []),
            empty.length ? h('button.t-sb.more', { type: 'button', title: st.showEmptySubj ? 'Ocultar las materias sin pendientes' : 'Mostrar las materias sin pendientes', on: { click: () => { st.showEmptySubj = !st.showEmptySubj; renderSubjBar(); } } }, st.showEmptySubj ? '‹ Menos' : `＋${empty.length} sin pendientes`) : null);
          scroller.addEventListener('wheel', e => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && scroller.scrollWidth > scroller.clientWidth) { scroller.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
          const arrow = (dir, ic) => h(`button.t-sb-arrow.${dir === -1 ? 'l' : 'r'}`, { type: 'button', title: dir < 0 ? 'Ver anteriores' : 'Ver más materias', on: { click: () => scroller.scrollBy({ left: dir * 260, behavior: 'smooth' }) } }, ic);
          const aL = arrow(-1, '‹'), aR = arrow(1, '›');
          const syncArrows = () => { st.subjScroll = scroller.scrollLeft; const over = scroller.scrollWidth > scroller.clientWidth + 2; aL.hidden = !over || scroller.scrollLeft < 4; aR.hidden = !over || scroller.scrollLeft + scroller.clientWidth >= scroller.scrollWidth - 4; subjBar.classList.toggle('fade-l', !aL.hidden); subjBar.classList.toggle('fade-r', !aR.hidden); };
          scroller.addEventListener('scroll', syncArrows);
          if (window.ResizeObserver) { if (subjBar._ro) subjBar._ro.disconnect(); subjBar._ro = new ResizeObserver(() => syncArrows()); subjBar._ro.observe(scroller); }
          subjBar.append(aL, scroller, aR,
            h('div.t-sb-actions',
              DX.grades && DX.grades.mode() ? (() => { const g = DX.grades.summary(); return h('button.btn.sm.t-grades', { type: 'button', title: 'Materias aprobadas (se cargan en Spacebook). Tocá para verlas o marcarlas.', on: { click: () => DX.grades.openPanel() } }, `🎓 ${g.ok}/${g.total} aprobadas`); })()
                : DX.grades ? h('button.btn.sm.t-grades', { type: 'button', title: 'Marcar qué materias aprobaste', on: { click: () => DX.grades.openPanel() } }, '🎓') : null,
              DX.widgets ? h('button.btn.sm', { type: 'button', title: DX.widgets.isOn('tasks') ? 'Sacar del escritorio el widget de tareas pendientes' : 'Poner en el escritorio un widget con cuántas tareas te faltan', on: { click: () => DX.widgets.toggle('tasks') } }, DX.widgets.isOn('tasks') ? '📌✕' : '📌') : null,
              h('button.btn.sm', { type: 'button', title: 'Ver cuántos trabajos de cada materia ya terminaste', on: { click: showProgress } }, '📊'),
              h('button.btn.sm', { type: 'button', title: 'Crear una materia nueva (también aparece como carpeta en Explorador y Spacebook)', on: { click: async () => { const f = await createSubject(); if (f) UI.toast(`Materia «${f.name}» creada.`, 'ok'); } } }, '＋ Materia'),
              h('label.t-groupchk', { title: 'Mostrar los trabajos ordenados en secciones por materia' },
                h('input', { type: 'checkbox', checked: S.setting('tasksGroupBySubject', true), on: { change: e => S.setSetting('tasksGroupBySubject', e.target.checked) } }), ' Agrupar')));
          requestAnimationFrame(() => { scroller.scrollLeft = st.subjScroll || 0; const on = scroller.querySelector('.t-sb.on'); if (on && (on.offsetLeft < scroller.scrollLeft || on.offsetLeft + on.offsetWidth > scroller.scrollLeft + scroller.clientWidth)) scroller.scrollLeft = on.offsetLeft - 40; syncArrows(); });
        }

        /* Progreso por materia: cuántos trabajos están terminados y cuántos faltan (cuenta todos, no solo la pestaña) */
        function progressOf(catId) {
          const list = S.all('tasks').filter(t => (catId === 'all' ? true : catId === 'none' ? !categoryOf(t) : categoryOf(t)?.id === catId));
          const done = list.filter(t => t.done).length;
          return { total: list.length, done, left: list.length - done, pct: list.length ? Math.round((done / list.length) * 100) : 0 };
        }
        function progressBar(catId, color, big) {
          const p = progressOf(catId);
          if (!p.total) return null;
          const msg = p.done === p.total ? '¡Todo terminado! 🎉' : p.pct >= 75 ? '¡Ya casi!' : p.pct > 50 ? 'Más de la mitad 💪' : p.pct === 50 ? '¡Mitad hecha! 💪' : p.done === 0 ? 'Recién empezás' : 'Vas bien';
          return h(`div.t-prog${big ? '.big' : ''}`, { style: { '--c': color || '#9cda5d' }, title: `${p.done} de ${p.total} terminados (${p.pct}%) · ${p.left} por terminar` },
            h('div.t-prog-bar', h('i', { style: { width: `${p.pct}%` } }), h('span', `${p.pct}%`)),
            h('small.t-prog-t', `✔ ${p.done} de ${p.total} ${p.total === 1 ? 'terminado' : 'terminados'} · ${p.left ? `${p.left} por terminar` : 'nada por terminar'} · ${msg}`));
        }
        function showProgress() {
          const rows = [...categories().map(f => ({ id: f.id, label: `${f.isSubject ? '📚' : '📁'} ${catLabel(f)}`, color: D.folderColor(f) })), { id: 'none', label: '⚠ Sin categoría', color: '#f29bb8' }]
            .map(c => ({ ...c, p: progressOf(c.id) })).filter(c => c.p.total);
          const all = S.all('tasks'), done = all.filter(t => t.done).length;
          const body = h('div.t-prog-list',
            all.length ? h('div.t-prog-row.total') : null,
            rows.length ? rows.map(c => h('div.t-prog-row', h('b', c.label), progressBar(c.id, c.color, true))) : h('p.small', 'Todavía no hay pendientes con materia.'));
          // Barra total (todas las materias)
          if (all.length) { const tot = body.querySelector('.t-prog-row.total'); U.clear(tot); const pct = Math.round(done / all.length * 100); tot.append(h('b', 'Todo junto'), h('div.t-prog.big', { style: { '--c': '#83cadd' } }, h('div.t-prog-bar', h('i', { style: { width: `${pct}%` } }), h('span', `${pct}%`)), h('small.t-prog-t', `✔ ${done} de ${all.length} terminados · ${all.length - done} por terminar`))); }
          UI.dialog({ title: 'Progreso por materia', icon: '📊', width: 560, body, actions: [{ label: 'Cerrar', kind: 'primary' }] });
        }

        /* «3 trabajos prácticos, 1 examen y 1 exposición pendientes»: cada parte es un botón
           que muestra solo ese tipo (otro clic, o «Ver todos», vuelve a mostrar todo). */
        function countMain(pend, f0) {
          const where = f0 ? ` de ${catLabel(f0)}` : st.subject === 'none' ? ' sin categoría' : '';
          const box = h('span.t-count-main');
          if (!pend.length) { box.append(h('b', '0'), ` pendientes${where}`); return box; }
          const parts = kindSummary(pend);
          parts.forEach((p, i) => {
            if (i) box.append(i === parts.length - 1 ? ' y ' : h('span.t-kind-sep', ', '));
            box.append(h('button.t-kind-n', { type: 'button', class: st.kind === p.k.id ? 't-kind-n on' : 't-kind-n', style: { '--kc': p.k.c },
              title: st.kind === p.k.id ? 'Mostrar todos los tipos' : `Mostrar solo: ${p.k.label}`,
              on: { click: () => { st.kind = st.kind === p.k.id ? null : p.k.id; renderCards(); } } },
              `${p.k.ic} `, h('b', String(p.n)), ` ${p.n === 1 ? p.k.one : p.k.many}`));
          });
          box.append(` ${pend.length === 1 ? 'pendiente' : 'pendientes'}${where}`);
          if (st.kind) box.append(' ', h('button.btn.sm', { type: 'button', on: { click: () => { st.kind = null; renderCards(); } } }, `✕ Ver todos (solo ${KIND.get(st.kind).many})`));
          return box;
        }
        /* Contador: pendientes por tipo + preguntas aproximadas (las que se indicaron) */
        function renderCounter() {
          U.clear(counter);
          const inSubj = t => (st.subject === 'all' ? true : st.subject === 'none' ? !categoryOf(t) : categoryOf(t)?.id === st.subject);
          const pend = S.all('tasks').filter(t => !t.done && inSubj(t));
          const f0 = st.subject !== 'all' && st.subject !== 'none' ? S.get('folders', st.subject) : null;
          const withQ = pend.filter(t => D.taskQuestions(t) != null);
          const q = withQ.reduce((s, t) => s + D.taskQuestions(t), 0);
          const late = pend.filter(t => U.countdown(t.dueDate, t.unit).state === 'late').length;
          const urgentN = pend.filter(t => { const p = planOf(t); return p && p.urgent; }).length;
          const flags = [late ? h('span.t-count-late', `⚠ ${late} ${late === 1 ? 'vencido' : 'vencidos'}`) : null, urgentN ? h('span.t-count-late.urgent', `⏰ ${urgentN} con menos de ${ALERT_DAYS} días`) : null].filter(Boolean);
          const bar = progressBar(st.subject, f0 ? D.folderColor(f0) : st.subject === 'none' ? '#f29bb8' : '#5fb3cf');
          // Dos filas ordenadas: arriba qué tenés pendiente; abajo alertas y el progreso
          counter.append(
            h('div.t-count-top', countMain(pend, f0),
              withQ.length
                ? h('span.t-count-q', '❓ ≈ ', h('b', String(q)), ` ${q === 1 ? 'pregunta' : 'preguntas'}`, withQ.length < pend.length ? h('small', ` (cargadas en ${withQ.length} de ${pend.length})`) : null)
                : pend.length ? h('small.t-count-hint', 'Indicá la cantidad de preguntas en cada trabajo para sumarlas acá.') : null),
            ...(flags.length || bar ? [h('div.t-count-bot', flags.length ? h('div.t-count-flags', ...flags) : null, bar ? h('div.t-count-bar', bar) : null)] : []));
        }

        function renderTabActions() {
          U.clear(tabActions);
          if (st.tab === 'done') {
            const n = S.all('tasks').filter(t => t.done).length;
            if (n) tabActions.append(h('button.btn.sm.danger', { type: 'button', on: { click: deleteAllDone } }, `🗑 Borrar todas las terminadas (${n})`));
          } else if (st.tab.startsWith('ttab')) {
            tabActions.append(
              h('button.btn.sm.blue', { type: 'button', on: { click: () => pickTasksFor(st.tab) } }, '＋ Agregar tareas a esta pestaña'),
              h('button.btn.sm', { type: 'button', title: 'Renombrar o eliminar la pestaña', on: { click: e => { const r = e.currentTarget.getBoundingClientRect(); tabMenu(st.tab, r.left, r.bottom + 4); } } }, '⋯'));
          }
        }
        function renderFilters() {
          U.clear(filters);
          for (const id of [...st.filter]) if (!D.tagInfo(id)) st.filter.delete(id);
          filterBtn.textContent = st.filter.size ? `🏷 Filtro (${st.filter.size})` : '🏷 Filtrar';
          filterBtn.classList.toggle('yellow', st.filter.size > 0);
          filters.hidden = !(st.showFilters || st.filter.size);
          if (filters.hidden) return;
          // Materias y carpetas se filtran desde la barra de arriba; acá van las etiquetas que inventaste
          const opts = D.tagOptions().filter(o => o.type === 'custom');
          if (!opts.length) { filters.append(h('span.small', 'Todavía no creaste etiquetas propias (ej.: Examen, Grupal, Urgente).'), h('button.btn.sm.primary', { type: 'button', on: { click: newTagFromFilter } }, '＋ Crear etiqueta')); return; }
          for (const o of opts) filters.append(UI.tagChip(o, { active: st.filter.has(o.id), onClick: () => { st.filter.has(o.id) ? st.filter.delete(o.id) : st.filter.add(o.id); renderFilters(); renderCards(); } }));
          if (st.filter.size > 1) { matchBtn.textContent = st.match === 'any' ? 'Coincide con: alguna' : 'Coincide con: todas'; filters.append(matchBtn); }
          if (st.filter.size) filters.append(h('button.btn.sm', { type: 'button', on: { click: () => { st.filter.clear(); renderFilters(); renderCards(); } } }, 'Quitar filtros'));
          filters.append(h('button.btn.sm', { type: 'button', title: 'Crear una etiqueta propia', on: { click: newTagFromFilter } }, '＋ Etiqueta'));
        }
        function newTagFromFilter() {
          const name = h('input.inp', { type: 'text', placeholder: 'Ej.: Examen, Grupal, Urgente' });
          let color = U.PALETTE[S.count('tags') % U.PALETTE.length];
          UI.dialog({ title: 'Nueva etiqueta', icon: '🏷', width: 400, body: h('div.form', h('label.fld', h('span', 'Nombre'), name), h('div.fld', h('span', 'Color'), UI.colorRow(color, c => { color = c; }))),
            actions: [{ label: 'Cancelar' }, { label: 'Crear', kind: 'primary', run: async () => { if (!name.value.trim()) { name.focus(); return false; } await D.createTag(name.value, color); } }] });
        }
        function visibleTasks() {
          let tasks = S.all('tasks');
          if (st.tab === 'pending') tasks = tasks.filter(t => !t.done);
          else if (st.tab === 'done') tasks = tasks.filter(t => t.done);
          else { const tb = getTabs().find(x => x.id === st.tab); const ids = new Set(tb ? tb.taskIds : []); tasks = tasks.filter(t => ids.has(t.id)); }
          if (st.subject === 'none') tasks = tasks.filter(t => !categoryOf(t));
          else if (st.subject !== 'all') tasks = tasks.filter(t => categoryOf(t)?.id === st.subject);
          if (st.kind) tasks = tasks.filter(t => kindOf(t).id === st.kind);
          if (st.filter.size) tasks = tasks.filter(t => { const tags = new Set(t.tagIds || []); const f = [...st.filter]; return st.match === 'any' ? f.some(x => tags.has(x)) : f.every(x => tags.has(x)); });
          if (st.search) tasks = tasks.filter(t => `${t.title} ${t.description} ${(t.lists || []).flatMap(l => l.items.map(i => `${i.text} ${i.answer || ''}`)).join(' ')}`.toLowerCase().includes(st.search));
          if (st.tab === 'done') return tasks.sort((a, b) => b.updatedAt - a.updatedAt);
          return tasks.sort((a, b) => (a.done - b.done) || ((a.dueDate || '9999') < (b.dueDate || '9999') ? -1 : (a.dueDate || '9999') > (b.dueDate || '9999') ? 1 : 0) || a.createdAt - b.createdAt);
        }
        // Al redibujar (p. ej. «Ver más» o tildar una consigna) la lista queda donde estaba:
        // antes se vaciaba, el alto caía a cero y volvía arriba de todo.
        function renderCards() {
          let sc = cards;
          while (sc && !/(auto|scroll)/.test(getComputedStyle(sc).overflowY)) sc = sc.parentElement;
          const top = sc ? sc.scrollTop : 0;
          try { renderCardsNow(); } finally { if (sc) sc.scrollTop = top; }
        }
        function renderCardsNow() {
          U.clear(cards);
          renderTabActions(); renderCounter(); renderSubjBar();
          const tasks = visibleTasks();
          if (!tasks.length) {
            const msg = st.filter.size || st.search || st.kind ? ['No hay tareas con estos filtros', 'Probá quitando filtros o cambiando la búsqueda.']
              : st.tab === 'done' ? ['Todavía no terminaste ninguna tarea', 'Cuando marques una tarea como terminada aparece acá.']
              : st.tab === 'pending' ? ['¡Sin pendientes por ahora!', 'Creá una tarea con «＋ Nueva tarea».']
              : ['Esta pestaña está vacía', 'Usá «＋ Agregar tareas a esta pestaña» o creá una tarea nueva acá.'];
            cards.append(h('div.t-empty', h('div', { html: DX.appIcons.tasks }), h('b', msg[0]), h('span', msg[1])));
          }
          if (!S.setting('tasksGroupBySubject', true) || st.subject !== 'all' || !tasks.length) { for (const t of tasks) cards.append(card(t)); requestAnimationFrame(() => fitAll()); return; }
          // Agrupado por materia/carpeta (materias primero) y «Sin categoría» al final
          const groups = new Map();
          for (const t of tasks) { const f = categoryOf(t); const k = f ? f.id : ''; if (!groups.has(k)) groups.set(k, { f, list: [] }); groups.get(k).list.push(t); }
          const rank = new Map(categories().map((f, i) => [f.id, i]));
          const order = [...groups.values()].sort((a, b) => (a.f ? rank.get(a.f.id) : 1e9) - (b.f ? rank.get(b.f.id) : 1e9));
          requestAnimationFrame(() => fitAll());
          for (const g of order) {
            const pend = g.list.filter(t => !t.done);
            const q = pend.reduce((s, t) => s + (D.taskQuestions(t) || 0), 0);
            cards.append(h('div.t-group-h', { style: { '--c': g.f ? D.folderColor(g.f) : '#f29bb8' } },
              h('b', g.f ? `${g.f.isSubject ? '📚' : '📁'} ${catLabel(g.f)}` : '⚠ Sin categoría'),
              h('span', `${U.plural(g.list.length, 'trabajo', 'trabajos')}${q ? ` · ❓ ≈ ${q} preguntas` : ''}`),
              progressBar(g.f ? g.f.id : 'none', g.f ? D.folderColor(g.f) : '#f29bb8'),
              g.f ? h('button.btn.sm', { type: 'button', title: 'Ver la carpeta en Spacebook', on: { click: () => DX.wm.open('drive', { folderId: g.f.id }) } }, '📁 Abrir carpeta') : h('span.small', 'Asigná una materia o carpeta a cada trabajo para ordenarlo.')));
            for (const t of g.list) cards.append(card(t));
          }
        }
        function card(t) {
          const cd = U.countdown(t.dueDate, t.unit);
          const plan = planOf(t);
          const subj = categoryOf(t);
          const tags = (t.tagIds || []).map(D.tagInfo).filter(x => x && !(subj && x.id === subj.id));
          const lists = t.lists || [];
          const items = lists.flatMap(l => l.items || []);
          const nDone = items.filter(i => i.done).length;
          const q = D.taskQuestions(t);
          const open = () => openEditor(t.id);
          const lvl = !t.done && plan ? nearLevel(plan.left) : '';
          const el = h('article.t-card', { class: `t-card st-${t.done ? 'done' : cd.state}${plan && plan.urgent ? ' st-urgent' : ''}${lvl ? ` lvl-${lvl}` : ''}`, tabindex: '0', style: { '--tc': subj ? D.folderColor(subj) : '#f29bb8' }, dataset: { id: t.id }, title: 'Clic para abrir y editar',
            on: { click: e => { if (!e.target.closest('button, a, input, label, select')) open(); }, keydown: e => { if (e.key === 'Enter' && e.target === el) open(); } } });
          // Materia (una sola): clic para cambiarla desde la tarjeta
          const assign = e => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); categoryMenu(r.left, r.bottom + 4, subj, id => setCategory(t.id, id)); };
          el.append(subj
            ? h('button.t-card-subj', { type: 'button', title: 'Cambiar la materia o carpeta', on: { click: assign } }, `${subj.isSubject ? '' : '📁 '}${catLabel(subj)}`, h('span.t-card-subj-x', '▾'))
            : h('button.t-card-subj.none', { type: 'button', title: 'Elegir la materia o carpeta de este trabajo', on: { click: assign } }, '＋ Elegir materia', h('span.t-card-subj-x', '▾')));
          el.append(h('div.t-card-top',
            h('button.t-done', { type: 'button', 'aria-pressed': String(!!t.done), title: t.done ? 'Volver a pendientes' : 'Marcar como terminada', on: { click: e => { e.stopPropagation(); toggleDone(t.id); } } }, t.done ? '✓' : ''),
            h('div.t-card-title', h('b', t.title), t.description ? h('p', U.linkify(excerpt(t.description, 170))) : null)));
          const kd = kindOf(t);
          el.append(h('div.t-when',
            h('button.t-kind', { type: 'button', style: { '--kc': kd.c }, title: 'Tipo de pendiente (clic para cambiarlo)',
              on: { click: e => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); kindMenu(r.left, r.bottom + 4, kd.id, k => setKind(t.id, k)); } } }, `${kd.ic} ${kd.label}`),
            t.priority === 'alta' || t.priority === 'baja' ? h('span.t-prio', { class: `t-prio ${t.priority}`, title: `Prioridad ${t.priority}` }, t.priority === 'alta' ? '🔥 Alta' : '🫧 Baja') : null,
            h(`span.pill.cd-${t.done ? 'done' : cd.state}${lvl ? `.lvl-${lvl}` : ''}`, { title: lvl ? NEAR_TEXT[lvl] : null }, t.done ? '✔ Terminada' : `${cd.state === 'none' ? '⌛' : cd.state === 'late' ? '⚠' : '📅'} ${cd.text}`),
            t.dueDate && !t.done ? h('span.small', U.fmtDate(t.dueDate)) : null,
            plan && plan.urgent ? h('span.t-alert-sm', `⏰ ¡Menos de ${ALERT_DAYS} días!`) : null,
            q != null ? h('span.t-qbadge', `❓ ${U.plural(q, 'pregunta', 'preguntas')}`) : null,
            items.length ? h('button.t-pomo.t-dict', { type: 'button', title: 'Enviar este pendiente a DictadoXD (consignas y respuestas) para que te lo dicte', on: { click: e => { e.stopPropagation(); dictateTask(t, true); } } }, '🔊 Dictar') : null,
            !t.done && DX.pomodoro ? h('button.t-pomo', { type: 'button', class: pomoOn(t.id) ? 't-pomo on' : 't-pomo', title: pomoOn(t.id) ? 'Estás estudiando esto con el Pomodoro (clic para verlo)' : 'Empezar a estudiar esto con el Pomodoro', on: { click: e => { e.stopPropagation(); studyWithPomo(t.id); } } }, pomoOn(t.id) ? '🥕 Estudiando…' : '🥕 Estudiar') : null));
          if (plan && !t.done && plan.studyDays) { const sl = studyLine(plan, false); if (sl) el.append(sl); }
          if (items.length) {
            el.append(h('div.t-progress', h('span.small', `☑ ${nDone}/${items.length}`), h('div.bar', h('i', { style: { width: `${Math.round((nDone / items.length) * 100)}%` } }))));
            // Lista de consignas: se tildan desde la tarjeta; las primeras 2 (resumidas en 2 renglones) y «Ver más»
            const expanded = st.expanded.has(t.id), LIMIT = 2;
            const cl = h('div.t-card-cl', { class: expanded ? 't-card-cl open' : 't-card-cl' });
            let shown = 0;
            lists.forEach((l, li) => {
              if (!l.items || !l.items.length || (!expanded && shown >= LIMIT)) return;
              if (lists.length > 1 && l.title) cl.append(h('div.t-card-lt', l.title));
              const ul = h('ul.t-card-todo.full');
              l.items.forEach((it, ii) => {
                if (!expanded && shown >= LIMIT) return;
                shown++;
                ul.append(h('li', { class: it.done ? 'done' : null }, h('label',
                  h('input', { type: 'checkbox', checked: !!it.done, on: { change: e => toggleItem(t.id, li, ii, e.target.checked) } }),
                  h('span', U.linkify(it.text))), expanded && it.answer ? h('div.t-card-ans', { title: 'Respuesta' }, '✍ ', it.answer) : null));
              });
              cl.append(ul);
            });
            if (items.length > LIMIT || (!expanded && items.some(it => String(it.text || '').length > 90))) cl.append(h('button.t-more', { type: 'button', on: { click: e => { e.stopPropagation(); expanded ? st.expanded.delete(t.id) : st.expanded.add(t.id); renderCards(); } } },
              expanded ? '▴ Ver menos' : `▾ Ver más (${items.length} en total)`));
            el.append(cl);
          }
          const atts = [...(t.attachments || []).map(a => attChip(a, t.id)), ...(t.links || []).map(lk => linkChip(lk))].filter(Boolean);
          if (atts.length) el.append(h('div.t-atts', atts));
          el.append(h('div.t-drophint', '📎 Soltá para adjuntar a esta tarea'));
          el.append(h('div.t-actions',
            st.tab.startsWith('ttab') ? h('button.btn.sm', { type: 'button', title: 'Sacar de esta pestaña (la tarea no se borra)', on: { click: e => { e.stopPropagation(); removeFromTab(st.tab, t.id); } } }, '↩ Quitar de la pestaña') : null,
            h('button.btn.sm.danger', { type: 'button', title: 'Eliminar tarea', 'aria-label': 'Eliminar tarea', on: { click: e => { e.stopPropagation(); removeTask(t.id); } } }, '🗑')));
          DX.dnd.taskTarget(el, t.id);
          // Texto seleccionado (de un PDF, una página…) soltado sobre la tarjeta = consigna nueva
          el.addEventListener('dragover', e => { if (!isTextDrag(e)) return; e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'copy'; el.classList.add('t-textdrop'); });
          el.addEventListener('dragleave', e => { if (!el.contains(e.relatedTarget)) el.classList.remove('t-textdrop'); });
          el.addEventListener('drop', e => { if (!isTextDrag(e)) return; e.preventDefault(); e.stopPropagation(); el.classList.remove('t-textdrop'); addConsignas(t.id, e.dataTransfer.getData('text/plain')); });
          return el;
        }
        function render() { renderFilters(); renderCards(); }
        return { el, render, renderCards };
      })();

      /* ---------------- Acciones rápidas desde la tarjeta ---------------- */
      function excerpt(s, n) { s = String(s || '').trim(); return s.length > n ? `${s.slice(0, n).trimEnd()}…` : s; }
      async function toggleDone(id) {
        const t = S.get('tasks', id); if (!t) return;
        if (editor && editor.id === id) { editor.setDone(!t.done); return; }
        await D.saveTask({ ...t, done: !t.done });
        UI.toast(t.done ? `↺ «${t.title}» volvió a pendientes.` : `✅ ¡«${t.title}» terminada!`, 'ok');
      }
      async function setCategory(id, catId) {
        const t = S.get('tasks', id); if (!t) return;
        await D.saveTask({ ...t, tagIds: withCategory(t.tagIds, catId) });
      }
      async function toggleItem(id, li, ii, done) {
        const t = S.get('tasks', id); if (!t || !t.lists || !t.lists[li] || !t.lists[li].items[ii]) return;
        t.lists[li].items[ii].done = done;
        await D.saveTask(t);
      }
      function linkChip(lk) {
        const url = U.normalizeURL(lk.url); if (!url) return null;
        return h('a.att', { href: url, target: '_blank', rel: 'noopener', title: `Abrir · ${url}`, on: { click: e => { e.stopPropagation(); if (DX.openURL) { e.preventDefault(); DX.openURL(url); } } } },
          h('span.att-ic', { html: U.icon('link') }), lk.title || url.replace(/^https?:\/\/(www\.)?/, '').slice(0, 42));
      }
      function attChip(a, tid) {
        if (!D.item(a)) return null;
        const pin = tid && a.kind === 'file' ? (S.setting('pdfPins', {}) || {})[`${tid}|${a.id}`] : null;   // 📌 pin que dejaste en el PDF
        return h('button.att', { type: 'button', title: pin ? `Abrir · ${D.itemName(a)} en tu 📌 (página ${pin.page})` : a.page ? `Abrir · ${D.itemName(a)} en la página ${a.page} (donde está este trabajo)` : `Abrir · ${D.itemName(a)}`, on: { click: e => { e.stopPropagation(); DX.files.open(a, { page: a.page, taskId: tid }); } } }, h('span.att-ic', { html: D.iconFor(a) }), D.itemName(a), pin ? h('small.att-pg', ` · 📌 pág. ${pin.page}`) : a.page ? h('small.att-pg', ` · pág. ${a.page}`) : null);
      }
      async function removeTask(id) {
        const t = S.get('tasks', id); if (!t) return;
        if (!await UI.confirm({ title: 'Eliminar tarea', icon: '🗑', danger: true, okLabel: 'Eliminar',
          message: `¿Eliminar «${t.title}»? También se eliminará su evento del calendario. Los archivos adjuntos NO se borran (siguen en su carpeta).` })) return;
        if (editor && editor.id === id) { editor.cancel(); closeEditor(); }
        await D.deleteTask(id);
        UI.toast('Tarea eliminada.', 'ok');
      }

      /* ---------------- Editor ---------------- */
      function closeEditor() {
        if (!editor) return;
        const ed = editor; editor = null;
        ed.destroy();
        U.clear(content); content.append(listView.el);
        renderTabs(); listView.render();
      }
      function openEditor(id, opts = {}) {
        if (editor && editor.id === id) return;
        if (editor) { editor.flush(); const ed = editor; editor = null; ed.destroy(); }
        const t = S.get('tasks', id); if (!t) return;
        editor = buildEditor(t);
        U.clear(content); content.append(editor.el);
        renderTabs();
        if (opts.isNew) editor.focusTitle();
      }
      function buildEditor(t0) {
        const id = t0.id;
        // Copia local de lo que se edita. Los adjuntos NO se copian: se leen siempre del almacén
        // (así lo que se suelta o se vincula desde otra app nunca se pisa).
        const t = { ...t0,
          lists: (t0.lists || []).map(l => ({ id: l.id || U.uid('lst'), title: l.title || '', items: (l.items || []).map(i => ({ id: i.id || U.uid('itm'), text: i.text || '', done: !!i.done, ...(i.answer ? { answer: i.answer } : {}) })) })),
          links: (t0.links || []).map(x => ({ id: x.id || U.uid('url'), url: x.url, title: x.title || '' })) };
        let dirty = false, dead = false;
        // Firma de la fecha de entrega guardada: si cambia desde afuera (p. ej. arrastrando en el Calendario), el editor la toma
        const dueSig = x => `${x.startDate || ''}|${x.duration ?? ''}|${x.unit || ''}`;
        let lastDue = dueSig(t0);
        const savedEl = h('span.n-saved.ok', '✓ Guardado');
        const mark = s => { savedEl.className = `n-saved ${s}`; savedEl.textContent = { ok: '✓ Guardado', busy: '✎ Guardando…', err: '⚠ No se pudo guardar' }[s]; };
        async function save() {
          if (!dirty || dead) return;
          dirty = false;
          const cur = S.get('tasks', id); if (!cur) return;
          try {
            const r = await D.saveTask({ ...cur, title: t.title, description: t.description, startDate: t.startDate, duration: t.duration, unit: t.unit,
              questions: t.questions, studyDays: t.studyDays, kind: t.kind, priority: t.priority, tagIds: t.tagIds, links: t.links, lists: t.lists, done: t.done });
            t.dueDate = r.dueDate; t.eventId = r.eventId; lastDue = dueSig(r);
            if (!dirty) mark('ok');
          } catch (err) { console.error(err); dirty = true; mark('err'); UI.toast(`No se pudo guardar: ${err.message}`, 'error'); }
        }
        const saveSoon = U.debounce(save, 450);
        const change = patch => { Object.assign(t, patch); dirty = true; mark('busy'); saveSoon(); };

        /* --- Cabecera --- */
        const doneBtn = h('button.btn.sm', { type: 'button', on: { click: () => setDone(!t.done) } });
        const paintDone = () => { doneBtn.className = `btn sm ${t.done ? 'blue' : 'primary'}`; doneBtn.textContent = t.done ? '↺ Volver a pendientes' : '✔ Marcar como terminada'; };
        function setDone(v) { change({ done: v }); paintDone(); paintDue(); saveSoon.flush(); UI.toast(v ? '✅ ¡Tarea terminada!' : '↺ La tarea volvió a pendientes.', 'ok'); }
        function tabPickMenu(x, y) {
          const tabs = getTabs();
          UI.menu(x, y, [
            ...tabs.map(tb => ({ label: tb.name + (tb.taskIds.includes(id) ? '  ✓' : ''), icon: '📌', run: async () => {
              if (tb.taskIds.includes(id)) { await removeFromTab(tb.id, id); UI.toast(`Se quitó de «${tb.name}».`, 'ok'); }
              else { await addToTab(tb.id, [id]); UI.toast(`📌 Agregada a «${tb.name}».`, 'ok'); }
            } })),
            tabs.length ? '-' : null,
            { label: 'Nueva pestaña con esta tarea…', icon: '✚', run: async () => { const tb = await createTab([id]); if (tb) UI.toast(`📌 Pestaña «${tb.name}» creada.`, 'ok'); } },
          ]);
        }
        const head = h('div.t-ed-head',
          h('button.btn.sm.blue', { type: 'button', title: 'Volver a la lista', on: { click: () => { saveSoon.flush(); closeEditor(); } } }, '← Volver'),
          doneBtn,
          DX.pomodoro ? h('button.btn.sm.yellow', { type: 'button', title: 'Empezar a estudiar este pendiente con el Pomodoro', on: { click: () => { saveSoon.flush(); studyWithPomo(id); } } }, '🥕 Estudiar con Pomodoro') : null,
          h('button.btn.sm', { type: 'button', title: 'Pasar las consignas y sus respuestas a DictadoXD para que te las dicte', on: { click: () => { saveSoon.flush(); dictateTask(t); } } }, '🔊 Dictar'),
          h('span.grow'), savedEl,
          h('button.btn.sm', { type: 'button', title: 'Agregar a una pestaña propia', on: { click: e => { const r = e.currentTarget.getBoundingClientRect(); tabPickMenu(r.left, r.bottom + 4); } } }, '📌 En pestañas'),
          h('button.btn.sm.danger', { type: 'button', on: { click: () => removeTask(id) } }, '🗑 Eliminar'));

        /* --- Título --- */
        const title = h('input.inp.t-title', { type: 'text', value: t.title, placeholder: 'Título (ej.: TP 3 de Historia)', 'aria-label': 'Título', on: { input: () => { change({ title: title.value }); if (!t.kind) paintKind(); } } });
        /* --- Tipo: Trabajo práctico, Examen, Recuperatorio… --- */
        const kindRow = h('div.t-kinds', { role: 'radiogroup', 'aria-label': 'Tipo de pendiente' });
        function paintKind() {
          U.clear(kindRow);
          const cur = kindOf(t).id;
          kindRow.append(h('span.t-kinds-l', 'Tipo:'), ...KINDS.map(k => h('button.t-kind', { type: 'button', role: 'radio', 'aria-checked': String(k.id === cur),
            class: k.id === cur ? 't-kind on' : 't-kind', style: { '--kc': k.c },
            on: { click: () => { change({ kind: k.id }); paintKind(); } } }, `${k.ic} ${k.label}`)));
        }
        paintKind();
        /* --- Prioridad (la usa BunnyBuddy para aconsejar qué hacer primero) --- */
        const prioRow = h('div.t-kinds.t-prios', { role: 'radiogroup', 'aria-label': 'Prioridad' });
        function paintPrio() {
          U.clear(prioRow);
          const cur = t.priority || 'normal';
          prioRow.append(h('span.t-kinds-l', 'Prioridad:'), ...PRIOS.map(p => h('button.t-kind', { type: 'button', role: 'radio', 'aria-checked': String(p.id === cur),
            class: p.id === cur ? 't-kind on' : 't-kind', style: { '--kc': p.c },
            on: { click: () => { change({ priority: p.id }); paintPrio(); } } }, `${p.ic} ${p.label}`)));
        }
        paintPrio();

        /* --- Consignas (listas con casillas) --- */
        const consCount = h('span.t-cons-count');
        const listsBox = h('div.t-lists');
        const paintCount = () => { const all = t.lists.flatMap(l => l.items); const d = all.filter(i => i.done).length; consCount.textContent = all.length ? `${d} de ${all.length} hechas` : 'todavía no hay'; };
        function paintLists() {
          U.clear(listsBox);
          t.lists.forEach((l, li) => {
            const itemsBox = h('div.t-items', { dataset: { li: String(li) } });
            l.items.forEach((it, ii) => itemsBox.append(itemRow(l, it, ii)));
            const lt = h('input.t-list-title', { type: 'text', value: l.title, placeholder: 'Nombre de la lista', on: { input: () => { l.title = lt.value; change({}); } } });
            listsBox.append(h('div.t-listcard', { class: t.lists.length === 1 ? 't-listcard single' : 't-listcard' },
              t.lists.length > 1 ? h('div.t-list-head', lt, h('button.ibtn.sm', { type: 'button', title: 'Eliminar esta lista', on: { click: () => removeList(li) } }, '×')) : null,
              itemsBox,
              h('button.btn.sm.t-additem', { type: 'button', on: { click: () => addItem(l, l.items.length, true) } }, '＋ Agregar ítem')));
          });
          paintCount();
        }
        function itemRow(l, it, ii) {
          const linksEl = h('span.t-item-links');
          const paintItemLinks = () => {
            U.clear(linksEl);
            for (const u of U.findURLs(it.text)) { const url = U.normalizeURL(u); linksEl.append(h('a', { href: url, target: '_blank', rel: 'noopener', title: url, on: { click: e => { if (DX.openURL) { e.preventDefault(); DX.openURL(url); } } } }, '🔗')); }
          };
          // Cuadro de varias líneas: una consigna larga baja de renglón en vez de cortarse
          const txt = h('textarea.t-item-text', { rows: 1, value: it.text, placeholder: 'Consigna…', on: {
            input: () => { it.text = txt.value.replace(/\n/g, ' '); if (txt.value !== it.text) txt.value = it.text; change({}); paintItemLinks(); grow(); },
            keydown: e => {
              if (e.key === 'Enter') { e.preventDefault(); addItem(l, ii + 1, true); }
              else if (e.key === 'Backspace' && !txt.value) { e.preventDefault(); l.items.splice(ii, 1); change({}); paintLists(); focusItem(l, Math.max(0, ii - 1)); }
            } } });
          txt.value = it.text || '';   // un <textarea> no toma el texto del atributo value
          paintItemLinks();
          const grow = () => { txt.style.height = 'auto'; txt.style.height = `${txt.scrollHeight}px`; };
          requestAnimationFrame(grow);
          if (window.ResizeObserver) { let w = 0; new ResizeObserver(() => { if (txt.clientWidth !== w) { w = txt.clientWidth; grow(); } }).observe(txt); }
          // ✍ Respuesta de la consigna (debajo, en varias líneas)
          const ans = h('textarea.t-item-ans', { rows: 2, placeholder: 'Respuesta…', on: { input: () => { it.answer = ans.value; change({}); growAns(); ansBtn.classList.toggle('has', !!ans.value.trim()); } } });
          ans.value = it.answer || '';
          const growAns = () => { ans.style.height = 'auto'; ans.style.height = `${Math.max(44, ans.scrollHeight)}px`; };
          const ansBox = h('div.t-item-ansbox', { hidden: true },   // las respuestas arrancan cerradas: se ven tocando ✍
            h('span.t-item-ans-l', '✍ Respuesta'), ans);
          const ansBtn = h('button.ibtn.sm.t-ans-btn', { type: 'button', class: it.answer ? 'ibtn sm t-ans-btn has' : 'ibtn sm t-ans-btn', title: 'Escribir la respuesta de esta consigna', 'aria-label': 'Respuesta', on: { click: () => { ansBox.hidden = !ansBox.hidden; if (!ansBox.hidden) { growAns(); ans.focus(); } } } }, '✍');
          if (it.answer) requestAnimationFrame(growAns);
          // 📄 Texto seleccionado (de un PDF, una página…) soltado sobre el ✍ o sobre el cuadro = respuesta de esta consigna
          const ansDrop = el => {
            el.addEventListener('dragover', e => { if (!isTextDrag(e)) return; e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'copy'; if (dropMark) { dropMark.remove(); dropMark = null; } consSec.classList.add('t-drop'); el.classList.add('t-ans-over'); });
            el.addEventListener('dragleave', e => { if (!el.contains(e.relatedTarget)) el.classList.remove('t-ans-over'); });
            el.addEventListener('drop', e => {
              if (!isTextDrag(e)) return;
              e.preventDefault(); e.stopPropagation(); el.classList.remove('t-ans-over'); clearDrop();
              const parts = textToItems(e.dataTransfer.getData('text/plain')); if (!parts.length) return;
              const add = parts.join('\n');
              it.answer = it.answer && it.answer.trim() ? `${it.answer.replace(/\s+$/, '')}\n${add}` : add;
              ans.value = it.answer; ansBox.hidden = false; ansBtn.classList.add('has'); growAns(); change({});
              row.classList.add('flash'); setTimeout(() => row.classList.remove('flash'), 1400);
              UI.toast('✍ Respuesta agregada.', 'ok');
            });
          };
          ansDrop(ansBtn); ansDrop(ansBox);
          const grip = h('span.t-grip', { title: 'Arrastrá para cambiar el orden', 'aria-label': 'Mover' }, '⋮⋮');
          grip.addEventListener('pointerdown', e => startItemDrag(e, row));
          const row = h('div.t-item', { class: it.done ? 't-item done' : 't-item', dataset: { id: it.id } },
            grip,            h('input', { type: 'checkbox', checked: !!it.done, title: 'Hecha', on: { change: e => { it.done = e.target.checked; row.classList.toggle('done', it.done); change({}); paintCount(); } } }),
            txt, linksEl, ansBtn,
            h('button.ibtn.sm', { type: 'button', title: 'Quitar', 'aria-label': 'Quitar', on: { click: () => { l.items.splice(ii, 1); change({}); paintLists(); } } }, '×'),
            ansBox);
          return row;
        }
        /* Reordenar consignas arrastrando el «⋮⋮» (también de una lista a otra) */
        function startItemDrag(e, row) {
          if (e.button !== 0) return;
          e.preventDefault();
          const grip = e.currentTarget; grip.setPointerCapture(e.pointerId);
          const r0 = row.getBoundingClientRect(), dy0 = e.clientY - r0.top;
          const ph = h('div.t-item-ph', { style: { height: `${r0.height}px` } });
          row.after(ph);
          Object.assign(row.style, { position: 'fixed', left: `${r0.left}px`, top: `${r0.top}px`, width: `${r0.width}px`, zIndex: 80000, pointerEvents: 'none' });
          row.classList.add('dragging');
          // la ventana (con desenfoque) desplaza lo «fixed»: corregir la diferencia
          const r1 = row.getBoundingClientRect(), offX = r1.left - r0.left, offY = r1.top - r0.top;
          row.style.left = `${r0.left - offX}px`; row.style.top = `${r0.top - offY}px`;
          const move = ev => {
            row.style.top = `${ev.clientY - dy0 - offY}px`;
            // dónde soltarla: antes de la consigna que está debajo del puntero (o al final de esa lista)
            for (const box of listsBox.querySelectorAll('.t-items')) {
              const br = box.getBoundingClientRect();
              if (ev.clientY < br.top - 14 || ev.clientY > br.bottom + 14) continue;
              const rows = [...box.querySelectorAll('.t-item:not(.dragging)')];
              const before = rows.find(x => { const rr = x.getBoundingClientRect(); return ev.clientY < rr.top + rr.height / 2; });
              if (before) { if (before.previousSibling !== ph) box.insertBefore(ph, before); }
              else if (box.lastChild !== ph) box.append(ph);
              break;
            }
            // cerca del borde: desplazar el editor
            const sc = el.querySelector('.t-ed-scroll'); const sr = sc.getBoundingClientRect();
            if (ev.clientY < sr.top + 30) sc.scrollTop -= 12; else if (ev.clientY > sr.bottom - 30) sc.scrollTop += 12;
          };
          const up = () => {
            grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('lostpointercapture', up);
            ph.replaceWith(row);
            row.classList.remove('dragging'); row.removeAttribute('style');
            // nuevo orden según cómo quedaron en pantalla
            const byId = new Map(t.lists.flatMap(l => l.items).map(it => [it.id, it]));
            for (const box of listsBox.querySelectorAll('.t-items')) {
              const l = t.lists[Number(box.dataset.li)]; if (!l) continue;
              l.items = [...box.querySelectorAll('.t-item')].map(x => byId.get(x.dataset.id)).filter(Boolean);
            }
            change({}); paintLists();
          };
          grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('lostpointercapture', up);
        }
        function focusItem(l, i) {
          const card = listsBox.children[t.lists.indexOf(l)];
          const inp = card && card.querySelectorAll('.t-item-text')[i];
          if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
        }
        function addItem(l, at, focus) { l.items.splice(at, 0, { id: U.uid('itm'), text: '', done: false }); change({}); paintLists(); if (focus) focusItem(l, at); }
        async function removeList(li) {
          const l = t.lists[li];
          if (l.items.length && !await UI.confirm({ title: 'Eliminar lista', icon: '☑', danger: true, okLabel: 'Eliminar', message: `¿Eliminar la lista «${l.title || 'sin nombre'}» con ${U.plural(l.items.length, 'ítem', 'ítems')}?` })) return;
          t.lists.splice(li, 1); change({}); paintLists();
        }
        function addLines(s) {
          const lines = String(s || '').split(/\r?\n/).map(x => x.replace(/^\s*(?:[-•*☐□▪◦])\s*/, '').trim()).filter(Boolean);
          if (!lines.length) return;
          if (!t.lists.length) t.lists.push({ id: U.uid('lst'), title: 'Consignas', items: [] });
          for (const x of lines) t.lists[0].items.push({ id: U.uid('itm'), text: x, done: false });
          change({}); paintLists();
        }
        const quick = h('textarea.inp.t-quickadd', { rows: 1, placeholder: '＋ Escribí una consigna y apretá Enter (podés pegar varias líneas de una)', on: {
          keydown: e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); addLines(quick.value); quick.value = ''; } },
          paste: e => { const s = e.clipboardData && e.clipboardData.getData('text/plain'); if (s && /\n/.test(s.trim())) { e.preventDefault(); e.stopPropagation(); addLines(s); } } } });
        const consSec = h('section.t-sec.t-cons',
          h('div.t-sec-h', h('span', '☑ Consignas y cosas por hacer'), consCount),
          listsBox, quick,
          h('div.row', h('button.btn.sm', { type: 'button', title: 'Otra lista aparte (ej.: «Materiales», «Para estudiar»)', on: { click: () => { t.lists.push({ id: U.uid('lst'), title: t.lists.length ? 'Nueva lista' : 'Consignas', items: [] }); change({}); paintLists(); } } }, '＋ Otra lista')));

        /* --- Soltar texto seleccionado (de un PDF, una página, una nota…) = consigna nueva ---
           Los renglones cortados del PDF se unen en una sola consigna; si lo seleccionado trae
           varios ítems numerados («1)», «a.», «•»…) se arma una consigna por ítem. */

        let dropMark = null;
        const clearDrop = () => { consSec.classList.remove('t-drop'); if (dropMark) { dropMark.remove(); dropMark = null; } };
        consSec.addEventListener('dragover', e => {
          if (!isTextDrag(e)) return;
          e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'copy';
          consSec.classList.add('t-drop');
          // línea que marca dónde va a quedar la consigna
          const row = e.target.closest && e.target.closest('.t-item');
          if (!dropMark) dropMark = h('div.t-drop-line');
          if (row) row.after(dropMark); else { const boxes = listsBox.querySelectorAll('.t-items'); const box = boxes[boxes.length - 1]; if (box) box.append(dropMark); else listsBox.append(dropMark); }
        });
        consSec.addEventListener('dragleave', e => { if (!consSec.contains(e.relatedTarget)) clearDrop(); });
        consSec.addEventListener('drop', e => {
          if (!isTextDrag(e)) return;
          e.preventDefault(); e.stopPropagation();
          // ¿en qué lista y después de qué consigna se soltó?
          let li = 0, at = null;
          if (dropMark && dropMark.parentNode) {
            const box = dropMark.closest('.t-items'); if (box) li = Number(box.dataset.li) || 0;
            const prev = dropMark.previousElementSibling;
            if (prev && prev.classList.contains('t-item')) { const l0 = t.lists[li]; const k = l0 ? l0.items.findIndex(x => x.id === prev.dataset.id) : -1; if (k >= 0) at = k + 1; }
          }
          clearDrop();
          const items = textToItems(e.dataTransfer.getData('text/plain'));
          if (!items.length) return;
          if (!t.lists.length) t.lists.push({ id: U.uid('lst'), title: 'Consignas', items: [] });
          const l = t.lists[li] || t.lists[0];
          if (at == null) at = l.items.length;
          const added = items.map(x => ({ id: U.uid('itm'), text: x, done: false }));
          l.items.splice(at, 0, ...added);
          change({}); paintLists();
          for (const it of added) { const r = listsBox.querySelector(`.t-item[data-id="${it.id}"]`); if (r) { r.classList.add('flash'); setTimeout(() => r.classList.remove('flash'), 1400); } }
          UI.toast(added.length === 1 ? '☑ Consigna agregada.' : `☑ ${added.length} consignas agregadas.`, 'ok');
        });

        /* --- Descripción --- */
        const desc = h('textarea.inp.t-desc', { rows: 5, placeholder: 'Detalles, indicaciones del profe, enlaces…', on: { input: () => change({ description: desc.value }), blur: () => { if (desc.value.trim()) showDescView(); } } });
        desc.value = t.description || '';
        const descView = h('div.t-descview', { title: 'Clic para editar', on: { click: e => { if (!e.target.closest('a')) editDesc(); } } });
        function showDescView() { U.clear(descView); descView.append(U.linkify(desc.value)); descView.hidden = false; desc.hidden = true; }
        function editDesc() { descView.hidden = true; desc.hidden = false; desc.focus(); }
        if ((t.description || '').trim()) showDescView(); else descView.hidden = true;

        /* --- Materia o carpeta (una sola) --- */
        const subjSec = h('section.t-sec.t-subjsec');
        function paintSubj() {
          paintMcal();   // cambian los días de clase marcados en el calendario de la entrega
          const cur = categoryOf(t);
          subjSec.className = `t-sec t-subjsec${cur ? '' : ' missing'}`;
          subjSec.style.setProperty('--c', cur ? D.folderColor(cur) : '#f29bb8');
          U.clear(subjSec);
          const pick = h('div.t-subjpick',
            categories().map(f => h('button.t-subj', { type: 'button', class: `t-subj${cur && cur.id === f.id ? ' on' : ''}`, style: { '--c': D.folderColor(f) }, title: f.isSubject ? 'Materia' : 'Carpeta',
              on: { click: () => { t.tagIds = withCategory(t.tagIds, cur && cur.id === f.id ? null : f.id); change({}); paintSubj(); } } }, `${f.isSubject ? '📚' : '📁'} ${catLabel(f)}`)),
            h('button.btn.sm', { type: 'button', title: 'Crear una materia nueva', on: { click: async () => { const f = await createSubject(); if (f) { t.tagIds = withCategory(t.tagIds, f.id); change({}); paintSubj(); } } } }, '＋ Materia'));
          subjSec.append(...[
            h('div.t-sec-h', h('span', cur ? `${cur.isSubject ? '📚' : '📁'} ${catLabel(cur)}` : '📚 Materia o carpeta'),
              cur ? h('button.btn.sm', { type: 'button', title: 'Ver la carpeta en Spacebook', on: { click: () => DX.wm.open('drive', { folderId: cur.id }) } }, '📁 Abrir carpeta') : null),
            cur ? null : h('span.t-subj-warn', '⚠ Elegí a qué materia pertenece para ordenarlo.'),
            pick].filter(Boolean));
        }

        /* --- Plazo: fecha límite + días para estudiar (contador) --- */
        let autoDue = false;   // la fecha límite salió de los días para estudiar (sin fecha elegida a mano)
        const dueIn = h('input.inp', { type: 'date', value: D.computeDue(t) || '', title: 'Fecha límite de entrega', on: { change: () => { autoDue = false; setDue(dueIn.value); } } });
        function setDue(date) {
          if (!date) { change({ duration: '' }); paintDue(); return; }
          let s = U.isISODate(t.startDate) ? t.startDate : U.today();
          let n = U.diffDays(s, date);
          if (n < 0) { s = date; n = 0; }
          change({ startDate: s, duration: n, unit: 'days' }); paintDue();
        }
        const studyIn = h('input.inp.t-dur', { type: 'number', min: '0', step: '1', placeholder: '—', value: t.studyDays ? String(t.studyDays) : '', title: 'Cuántos días antes de la entrega querés empezar a estudiar',
          on: { input: () => {
            const n = studyIn.value === '' ? '' : Math.max(0, Math.round(Number(studyIn.value) || 0));
            // Sin fecha límite: el contador arranca hoy y la entrega queda dentro de esos días
            if (n && (autoDue || !D.computeDue(t))) { autoDue = true; change({ studyDays: n, startDate: U.today(), duration: n, unit: 'days' }); }
            else change({ studyDays: n });
            paintDue();
          } } });
        const dueBox = h('div.t-due-in');
        function paintDue() {
          const d = D.computeDue(t);
          paintMcal();
          paintDueBtn(d);
          if (document.activeElement !== dueIn) dueIn.value = d || '';
          const p = planOf({ ...t, dueDate: d });
          U.clear(dueBox);
          dueBox.classList.toggle('urgent', !!(p && p.urgent));
          dueBox.className = dueBox.className.replace(/\s*lvl-\w+/g, '');
          if (t.done) { dueBox.append(h('span.pill.cd-done', '✔ Terminada')); return; }
          if (!p) { dueBox.append(h('span.pill.cd-none', '⌛ Sin fecha límite'), h('span.small', 'Poné la fecha límite, los días para estudiar, o las dos cosas, y se arma el contador.')); return; }
          // El color y el mensaje del contador cambian según qué tan cerca está la entrega
          const lvl = nearLevel(p.left);
          dueBox.classList.add(`lvl-${lvl}`);
          const pct = p.left >= 14 ? 6 : Math.round((1 - p.left / 14) * 100);   // más llena = más cerca de la entrega
          dueBox.append(...[
            h('div.t-near', NEAR_TEXT[lvl]),
            h('div.t-countdown',
              h('b', p.left < 0 ? '⚠' : p.left === 0 ? '¡HOY!' : String(p.left)),
              h('span', p.left < 0 ? U.countdown(d, 'days').text : p.left === 0 ? 'se entrega hoy' : p.left === 1 ? 'día para entregar' : 'días para entregar')),
            p.left >= 0 ? h('div.t-nearbar', { title: 'Cuanto más llena, más cerca está la entrega' }, h('i', { style: { width: `${pct}%` } })) : null,
            h('span', `📅 Entrega: ${U.fmtDate(d, true)}`),
            p.urgent ? h('div.t-alert', `⏰ ¡Quedan menos de ${ALERT_DAYS} días para entregar!`) : null,
            p.studyDays ? studyLine(p, true) : null,
            h('button.btn.sm', { type: 'button', title: 'Quitar la fecha límite', on: { click: () => { autoDue = false; change({ duration: '' }); paintDue(); } } }, 'Sin fecha'),
          ].filter(Boolean));
        }
        /* Mini calendario para elegir la entrega: los días que tenés clase de la materia
           (Spacebook → carpeta → «🗓 Días de clase») se ven marcados con el color de la materia. */
        const mcal = h('div.t-mcal');
        let mMonth = (D.computeDue(t) || U.today()).slice(0, 7);
        function paintMcal() {
          U.clear(mcal);
          const subj = categoryOf(t);
          const cd = subj ? D.classDaysOf(subj.id) : null;
          const color = subj ? D.folderColor(cd ? cd.folder : subj) : '#83cadd';
          mcal.style.setProperty('--mc', color);
          const days = new Set(cd ? cd.days : []);
          const due = D.computeDue(t), today = U.today();
          const [y, m] = mMonth.split('-').map(Number);
          const first = new Date(y, m - 1, 1), offset = (first.getDay() + 6) % 7;
          const start = U.addDays(U.toISO(first), -offset);
          const weeks = Math.ceil((offset + new Date(y, m, 0).getDate()) / 7);
          const shift = n => { const d = new Date(y, m - 1 + n, 1); mMonth = U.toISO(d).slice(0, 7); paintMcal(); };
          mcal.append(h('div.t-mcal-h',
            h('button.ibtn.sm', { type: 'button', title: 'Mes anterior', on: { click: () => shift(-1) } }, '◀'),
            h('b', `${U.MONTHS[m - 1][0].toUpperCase()}${U.MONTHS[m - 1].slice(1)} ${y}`),
            h('button.ibtn.sm', { type: 'button', title: 'Mes siguiente', on: { click: () => shift(1) } }, '▶')),
            h('div.t-mcal-g', ['L', 'M', 'M', 'J', 'V', 'S', 'D'].map(d => h('span.t-mcal-wd', d)),
              Array.from({ length: weeks * 7 }, (_, i) => {
                const iso = U.addDays(start, i), wd = new Date(`${iso}T12:00:00`).getDay();
                const cls = ['t-mcal-d', iso.slice(0, 7) !== mMonth ? 'out' : '', days.has(wd) ? 'class' : '', iso === today ? 'today' : '', iso === due ? 'due' : '', iso < today ? 'past' : ''].filter(Boolean).join(' ');
                return h('button', { type: 'button', class: cls, title: `${U.fmtDate(iso, true)}${days.has(wd) ? ` · tenés ${subj ? subj.name : 'clase'} (está el profe)` : ''}`,
                  on: { click: () => { autoDue = false; setDue(iso); } } }, String(Number(iso.slice(8))));
              })),
            cd ? h('div.t-mcal-leg', h('i'), `Días de clase de ${subj.name}: ${D.classDaysText(cd.days)}`, cd.folder.id !== subj.id ? h('small', ` (de «${cd.folder.name}»)`) : null)
              : h('div.t-mcal-leg.none', subj ? `¿Qué días tenés ${subj.name}? ` : 'Elegí la materia para ver sus días de clase. ',
                subj && DX.files && DX.files.classDays ? h('button.btn.sm', { type: 'button', on: { click: async () => { await DX.files.classDays(subj.id); paintMcal(); } } }, '🗓 Marcar días de clase') : null));
        }
        // El selector de fecha de Chrome no se puede pintar: el campo abre este calendario propio,
        // donde los días de clase de la materia se ven con el color de su carpeta.
        mcal.hidden = true;
        const dueBtn = h('button.inp.t-duebtn', { type: 'button', title: 'Elegir la fecha límite (los días de clase de la materia aparecen pintados)',
          on: { click: () => { mcal.hidden = !mcal.hidden; if (!mcal.hidden) { mMonth = (D.computeDue(t) || U.today()).slice(0, 7); paintMcal(); } } } });
        function paintDueBtn(d) {
          const subj = categoryOf(t), cd = subj ? D.classDaysOf(subj.id) : null;
          const wd = d ? new Date(`${d}T12:00:00`).getDay() : -1;
          dueBtn.textContent = d ? `📅 ${U.fmtDate(d, true)}${cd && cd.days.includes(wd) ? ' · día de clase ✓' : ''}  ▾` : '📅 Elegir fecha  ▾';
        }
        mcal.addEventListener('click', e => { if (e.target.closest('.t-mcal-d')) setTimeout(() => { mcal.hidden = true; }, 120); });
        const plazoSec = h('section.t-sec', h('div.t-sec-h', h('span', '📅 Plazo y entrega')),
          h('div.t-plazo', h('span', '📅 Fecha límite'), dueBtn),
          mcal,
          h('div.t-plazo', h('span', '📚 Días para estudiar'), studyIn, h('span', 'días')),
          dueBox,
          h('small.t-created', `Creada el ${U.fmtDateTime(t.createdAt)}`));

        /* --- Cantidad de preguntas (opcional) --- */
        const qIn = h('input.inp.t-q', { type: 'number', min: '0', step: '1', value: t.questions === '' || t.questions == null ? '' : String(t.questions), placeholder: '—',
          on: { input: () => change({ questions: qIn.value === '' ? '' : String(Math.max(0, Math.round(Number(qIn.value) || 0))) }) } });
        const qSec = h('section.t-sec', h('div.t-sec-h', h('span', '❓ Cantidad de preguntas')), h('div.row', qIn, h('span.small', 'Opcional: se suman en el contador de Pendientes.')));

        /* --- Etiquetas propias --- */
        const tagsBox = h('div.t-tags');
        function paintTags() {
          U.clear(tagsBox);
          for (const x of (t.tagIds || []).map(D.tagInfo).filter(x => x && x.type === 'custom')) {
            tagsBox.append(UI.tagChip(x, { onRemove: () => { change({ tagIds: t.tagIds.filter(i => i !== x.id) }); paintTags(); } }));
          }
          tagsBox.append(h('button.btn.sm', { type: 'button', on: { click: e => {
            const r = e.currentTarget.getBoundingClientRect();
            const free = D.tagOptions().filter(o => o.type === 'custom' && !(t.tagIds || []).includes(o.id));
            UI.menu(r.left, r.bottom + 4, [
              ...free.map(o => ({ label: o.name, icon: '🏷', run: () => { change({ tagIds: [...(t.tagIds || []), o.id] }); paintTags(); } })),
              free.length ? '-' : null,
              { label: 'Nueva etiqueta…', icon: '✚', run: async () => {
                const name = await UI.prompt({ title: 'Nueva etiqueta', icon: '🏷', label: 'Nombre', placeholder: 'Ej.: Examen, Grupal, Urgente', okLabel: 'Crear' });
                if (!name) return;
                const tg = await D.createTag(name);
                if (tg) { change({ tagIds: [...new Set([...(t.tagIds || []), tg.id])] }); paintTags(); }
              } },
            ]);
          } } }, '＋ Etiqueta'));
        }
        const tagsSec = h('section.t-sec', h('div.t-sec-h', h('span', '🏷 Etiquetas')), tagsBox);

        /* --- Enlaces --- */
        const linksBox = h('div.t-attlist');
        function paintLinks() {
          U.clear(linksBox);
          t.links.forEach((lk, i) => {
            const url = U.normalizeURL(lk.url);
            linksBox.append(h('div.t-att.t-link', h('span.att-ic', { html: U.icon('link') }),
              h('a.t-att-info', { href: url, target: '_blank', rel: 'noopener', title: url, on: { click: e => { if (DX.openURL) { e.preventDefault(); DX.openURL(url); } } } },
                h('b', lk.title || url.replace(/^https?:\/\/(www\.)?/, '')), h('small', url)),
              h('button.ibtn.sm', { type: 'button', title: 'Quitar enlace', on: { click: () => { t.links.splice(i, 1); change({}); paintLinks(); } } }, '×')));
          });
        }
        function addLinks(urls) {
          const have = new Set(t.links.map(l => U.normalizeURL(l.url))); let n = 0;
          for (const u of urls) { const url = U.normalizeURL(u); if (!url || have.has(url)) continue; have.add(url); t.links.push({ id: U.uid('url'), url, title: '' }); n++; }
          if (n) { change({}); paintLinks(); }
          return n;
        }
        const linkIn = h('input.inp', { type: 'url', placeholder: 'Pegá un enlace (Google Docs, YouTube, una página…)', style: { flex: '1 1 180px' },
          on: { keydown: e => { if (e.key === 'Enter') { e.preventDefault(); addLinkFromInput(); } } } });
        function addLinkFromInput() { const v = linkIn.value.trim(); if (!v) return; if (!addLinks([v])) UI.toast('Ese enlace ya estaba.', 'info'); linkIn.value = ''; }

        /* --- Archivos adjuntos (referencias, sin copias) --- */
        const attList = h('div.t-attlist');
        function paintAtts() {
          U.clear(attList);
          const cur = S.get('tasks', id);
          for (const a of (cur && cur.attachments) || []) {
            const o = D.item(a); if (!o) continue;
            const where = a.kind === 'note' ? 'Nota' : `en «${D.folderName(o.folderId)}»`;
            attList.append(h('div.t-att', h('span.att-ic', { html: D.iconFor(a) }),
              h('button.t-att-info', { type: 'button', title: `Abrir · ${D.itemName(a)}`, on: { click: () => DX.files.open(a, { page: a.page, taskId: id }) } },
                h('b', D.itemName(a)), h('small', `${where}${a.page ? ` · pág. ${a.page}` : ''}`)),
              a.kind === 'file' ? h('button.ibtn.sm', { type: 'button', title: 'Ver dónde está guardado', on: { click: () => DX.files.showLocation(a) } }, '📍') : null,
              h('button.ibtn.sm', { type: 'button', title: 'Quitar de la tarea (el archivo no se borra)', on: { click: () => D.detach(id, a) } }, '×')));
          }
          if (!attList.children.length) attList.append(h('span.small', 'Sin archivos adjuntos.'));
        }
        async function uploadFiles(fs) {
          await save();
          const folderId = await DX.dnd.attachmentFolderFor(id);
          const c = await D.addFiles(fs, folderId);
          const n = await D.attach(id, c.map(x => ({ kind: 'file', id: x.id })));
          UI.toast(`📎 ${U.plural(n, 'archivo adjuntado', 'archivos adjuntados')} (guardado en «${D.folderName(folderId)}»).`, 'ok');
        }
        const fileIn = h('input', { type: 'file', multiple: true, hidden: true, on: { change: () => { const fs = [...fileIn.files]; fileIn.value = ''; if (fs.length) uploadFiles(fs).catch(err => UI.toast(`No se pudo subir: ${err.message}`, 'error')); } } });
        const drop = h('div.t-dropzone', h('b', '📎 Arrastrá acá archivos, notas o enlaces'), h('span', 'desde Spacebook, el Explorador o tu computadora · o pegalos con Ctrl+V'));
        DX.dnd.taskTarget(drop, id);
        const attSec = h('section.t-sec',
          h('div.t-sec-h', h('span', '📎 Archivos y enlaces'),
            h('span.row',
              h('button.btn.sm.blue', { type: 'button', title: 'Elegir archivos o notas que ya están guardados', on: { click: async () => {
                const refs = await UI.pickItems({});
                if (refs && refs.length) { const n = await D.attach(id, refs); UI.toast(n ? `📎 ${U.plural(n, 'adjunto agregado', 'adjuntos agregados')}.` : 'Ya estaban adjuntos.', n ? 'ok' : 'info'); }
              } } }, '📁 Elegir'),
              h('button.btn.sm', { type: 'button', title: 'Subir desde tu computadora', on: { click: () => fileIn.click() } }, '⬆ Subir'))),
          drop, attList, linksBox,
          h('div.row', linkIn, h('button.btn.sm.primary', { type: 'button', on: { click: addLinkFromInput } }, '🔗 Agregar enlace')), fileIn);

        const el = h('div.t-editor', head,
          h('div.t-ed-scroll', h('div.t-ed2',
            h('div.t-ed-main', title, kindRow, prioRow, subjSec, consSec, h('section.t-sec', h('div.t-sec-h', h('span', '📝 Descripción')), descView, desc)),
            h('div.t-ed-side', plazoSec, qSec, attSec))));
        paintDone(); paintLists(); paintSubj(); paintDue(); paintTags(); paintAtts(); paintLinks();
        const unsubE = S.on(ch => {
          if (dead) return;
          if (ch.has('tasks') || ch.has('files') || ch.has('notes') || ch.has('folders')) paintAtts();
          if (ch.has('folders')) paintSubj();
          if (ch.has('tags')) paintTags();
          if (ch.has('tasks') && !dirty) { const cur = S.get('tasks', id); if (cur && cur.done !== t.done) { t.done = cur.done; paintDone(); paintDue(); } }
          if (ch.has('tasks')) {   // la entrega se movió desde otra app (Calendario, BunnyBuddy…) → el contador se actualiza al instante
            const cur = S.get('tasks', id);
            if (cur && dueSig(cur) !== lastDue) { lastDue = dueSig(cur); Object.assign(t, { startDate: cur.startDate, duration: cur.duration, unit: cur.unit, dueDate: cur.dueDate }); mMonth = (D.computeDue(t) || U.today()).slice(0, 7); paintDue(); }
          }
        });
        return {
          id, el, setDone,
          flush: () => saveSoon.flush(),
          cancel: () => { dirty = false; dead = true; },
          destroy: () => { dead = true; unsubE(); },
          focusTitle: () => { title.focus(); title.select(); },
          paste(files, urls) {
            if (files.length) uploadFiles(files).catch(err => UI.toast(`No se pudo pegar: ${err.message}`, 'error'));
            if (urls.length) { const n = addLinks(urls); UI.toast(n ? `🔗 ${U.plural(n, 'enlace agregado', 'enlaces agregados')} a la tarea.` : 'Ese enlace ya estaba.', n ? 'ok' : 'info'); }
          },
        };
      }

      // 🥕 en las tarjetas: se actualiza cuando el Pomodoro empieza, para o cambia de pendiente
      const pomoSig = () => { const p = DX.pomodoro && DX.pomodoro.state; return p ? `${p.running ? 1 : 0}|${p.taskId || ''}` : ''; };
      let lastPomo = pomoSig();
      const unsub = S.on(ch => {
        if (ch.has('settings:pomo.state') && !editor) { const k = pomoSig(); if (k !== lastPomo) { lastPomo = k; listView.renderCards(); } }
        if (['tasks', 'folders', 'tags', 'files', 'notes', 'events', 'settings:taskTabs', 'settings:tasksGroupBySubject', 'settings:pdfPins', 'settings:grades', 'settings:gradesMode', 'settings:deskWidgets'].some(s => ch.has(s))) {
          if (editor && !S.has('tasks', editor.id)) { editor.cancel(); closeEditor(); }
          if (!editor) listView.render();
          renderTabs();
        }
      });
      const tick = setInterval(() => { if (!editor) listView.renderCards(); }, 60000);
      // Soltar archivos/notas/enlaces de Spacebook o Explorador en la lista (fuera de una tarjeta):
      // se elige con qué pendientes vincularlos. Sobre una tarjeta se adjunta directo a esa.
      DX.dnd.target(listView.el, {
        accept: refs => (refs.some(r => r.kind === 'file' || r.kind === 'note') ? 'attach' : null),
        label: () => '📎 Soltá para elegir con qué pendientes vincularlo',
        drop: ({ refs }) => DX.linkToTasks(refs),
      });
      if (ctx.params.subject) st.subject = ctx.params.subject;   // p. ej. desde el Asistente: ver solo esa materia
      showTab('pending');
      if (ctx.params.taskId && S.has('tasks', ctx.params.taskId)) openEditor(ctx.params.taskId);
      if (ctx.params.newTask) newTask(ctx.params.folderId || null);
      return {
        // Ctrl+V con una tarea abierta: archivos/capturas se suben y se adjuntan; un enlace se agrega a sus enlaces.
        // En la lista: lo pegado se guarda y se elige con qué pendientes vincularlo.
        onPaste({ files, text }) {
          const urls = files.length ? [] : U.findURLs(text);
          if (!files.length && !urls.length) return false;
          if (editor) { editor.paste(files.map(U.pastedFile), urls); return true; }
          if (!files.length) return false;   // enlaces sueltos en la lista: no hay a qué tarea agregarlos
          (async () => {
            let f = S.all('folders').find(x => x.name === 'Adjuntos de Pendientes' && !x.parentId);
            if (!f) f = await D.createFolder({ name: 'Adjuntos de Pendientes' });
            const c = await D.addFiles(files.map(U.pastedFile), f.id);
            UI.toast(`📋 Guardado en «${f.name}». Elegí con qué pendientes vincularlo.`, 'info');
            DX.linkToTasks(c.map(x => ({ kind: 'file', id: x.id })));
          })().catch(err => UI.toast(`No se pudo pegar: ${err.message}`, 'error'));
          return true;
        },
        onMessage(p) {
          if (p.subject) { st.subject = p.subject; showTab('pending'); }
          if (p.taskId && S.has('tasks', p.taskId)) openEditor(p.taskId);
          if (p.newTask) newTask(p.folderId || null);
        },
        onClose() { if (editor) { editor.flush(); editor.destroy(); } unsub(); clearInterval(tick); },
      };
    },
  });
})();

