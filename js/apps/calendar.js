/* =====================================================================
   Calendario conectado con Pendientes.
   - Eventos propios (crear, editar, eliminar, color)
   - Eventos vinculados a tareas: los crea DX.data.saveTask; si se mueven
     de día, la tarea recalcula su plazo (misma transacción)
   - Clic en un día: panel con eventos y pendientes de esa fecha
   - Clic en un pendiente: abre Pendientes mostrando esa tarea
   ===================================================================== */
(function () {
  'use strict';
  const DX = window.DX, U = DX.util, h = U.h, S = DX.store, D = DX.data, UI = DX.ui;
  const WEEK = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
  const EVT_MIME = 'application/x-dxd-event', TASK_MIME = 'application/x-dxd-task', DAY_MIME = 'application/x-dxd-day';

  DX.apps.register({
    id: 'calendar', title: 'Calendario', icon: DX.appIcons.calendar, accent: '#4fb7a8', description: 'Fechas, eventos y entregas',
    size: { w: 1000, h: 660 }, minSize: { w: 380, h: 340 },
    create(ctx) {
      let today = U.today();
      const isPhone = () => !!(DX.phone && DX.phone.on);
      // En el celular siempre hay un día elegido (hoy, al abrir): su agenda se ve debajo del mes
      const st = { month: (ctx.params.date || today).slice(0, 7), day: ctx.params.date || (isPhone() ? today : null) };
      const root = h('div.app.app-cal');
      ctx.body.append(root);
      const title = h('b.c-title');
      const head = h('div.c-head',
        h('button.ibtn', { type: 'button', title: 'Mes anterior', on: { click: () => shift(-1) } }, '◀'),
        h('button.ibtn', { type: 'button', title: 'Mes siguiente', on: { click: () => shift(1) } }, '▶'),
        title,
        h('button.btn.sm.blue', { type: 'button', on: { click: () => { st.month = today.slice(0, 7); st.day = today; render(); } } }, 'Hoy'),
        h('span.grow'),
        h('button.btn.sm.c-pc', { type: 'button', title: 'Elegir qué días de la semana cursás cada materia (se ven en el calendario)', on: { click: () => subjDaysDialog() } }, '📚 Días de cada materia'),
        h('button.btn.yellow.c-pc', { type: 'button', title: 'Crear un pendiente (TP, examen…) que se entrega el día elegido', on: { click: () => newTaskOn(st.day || today) } }, '📋 ＋ Pendiente'),
        h('button.btn.primary.c-pc', { type: 'button', on: { click: () => editEvent(null, st.day || today) } }, '＋ Evento'),
        // Celular: las opciones van en «⋯» para que el mes tenga lugar
        h('button.btn.sm.c-menu', { type: 'button', title: 'Más opciones', 'aria-label': 'Más opciones', on: { click: e => { const r = e.currentTarget.getBoundingClientRect(); UI.menu(r.left, r.bottom, [
          { icon: '📋', label: 'Nuevo pendiente', run: () => newTaskOn(st.day || today) },
          { icon: '🎀', label: 'Nuevo evento', run: () => editEvent(null, st.day || today) },
          '-',
          { icon: '📚', label: 'Días de cada materia', run: () => subjDaysDialog() },
        ]); } } }, '⋯'));
      const grid = h('div.c-grid');
      const panel = h('aside.c-panel');
      const monthBox = h('div.c-month', h('div.c-week', WEEK.map(d => h('span', d))), grid,
        h('p.c-swipehint', '👆 Tocá un día para ver lo que tiene · deslizá a los costados para cambiar de mes'));
      root.append(head, h('div.c-body', monthBox, panel),
        h('button.c-fab', { type: 'button', title: 'Agregar algo al día elegido', 'aria-label': 'Agregar', on: { click: e => { const r = e.currentTarget.getBoundingClientRect(); dayMenu(st.day || today, r.left, r.top); } } }, '＋'));
      /* Deslizar el mes con el dedo: a la izquierda = mes siguiente, a la derecha = el anterior */
      (() => {
        let s = null, swiped = false;
        monthBox.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse') return; s = { x: e.clientX, y: e.clientY, t: Date.now() }; });
        monthBox.addEventListener('pointermove', e => {
          if (!s) return;
          const dx = e.clientX - s.x, dy = e.clientY - s.y;
          if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.3) grid.style.transform = `translateX(${dx * 0.5}px)`, grid.style.opacity = String(Math.max(0.4, 1 - Math.abs(dx) / 500));
        });
        const end = e => {
          if (!s) return;
          const dx = e.clientX - s.x, dy = e.clientY - s.y, fast = Date.now() - s.t < 300; s = null;
          grid.style.transform = ''; grid.style.opacity = '';
          if (Math.abs(dx) > (fast ? 40 : 80) && Math.abs(dx) > Math.abs(dy) * 1.3) { swiped = true; shift(dx < 0 ? 1 : -1, true); setTimeout(() => { swiped = false; }, 400); }
        };
        monthBox.addEventListener('pointerup', end);
        monthBox.addEventListener('pointercancel', () => { s = null; grid.style.transform = ''; grid.style.opacity = ''; });
        monthBox.addEventListener('click', e => { if (swiped) { e.preventDefault(); e.stopPropagation(); swiped = false; } }, true);
      })();

      function shift(n, anim) {
        const [y, m] = st.month.split('-').map(Number);
        const d = new Date(y, m - 1 + n, 1);
        st.month = U.toISO(d).slice(0, 7);
        // En el celular, al cambiar de mes se elige su día 1 (o hoy, si es el mes actual) para que la agenda de abajo coincida
        if (isPhone()) st.day = st.month === today.slice(0, 7) ? today : `${st.month}-01`;
        render();
        grid.classList.remove('c-slide-l', 'c-slide-r'); void grid.offsetWidth;
        if (anim !== false) grid.classList.add(n > 0 ? 'c-slide-l' : 'c-slide-r');
      }
      /* 📚 Qué materia cae cada día: las materias (o carpetas) con días de clase marcados. */
      function subjOnWeekday() {
        const map = new Map();
        const fs = S.all('folders').filter(f => Array.isArray(f.classDays) && f.classDays.length).sort((a, b) => (!!b.isSubject - !!a.isSubject) || a.name.localeCompare(b.name, 'es'));
        for (const f of fs) for (const d of f.classDays) { if (!map.has(d)) map.set(d, []); map.get(d).push(f); }
        return map;
      }
      const wdOf = iso => { const [yy, mm, dd] = iso.split('-').map(Number); return new Date(yy, mm - 1, dd).getDay(); };
      function subjDaysDialog() {
        const subs = D.subjects();
        const list = h('div.c-sdays');
        const paint = () => { U.clear(list); for (const f of D.subjects()) { const cd = Array.isArray(f.classDays) && f.classDays.length ? f.classDays : null;
          list.append(h('button.c-sday', { type: 'button', style: { '--fc': D.folderColor(f) }, on: { click: async () => { await DX.files.classDays(f.id); paint(); } } },
            h('i'), h('b', f.name), h('span', cd ? D.classDaysText([...cd].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))) : 'Sin días · tocá para elegir'))); } };
        paint();
        UI.dialog({ title: 'Días de cada materia', icon: '📚', width: 480,
          body: subs.length ? h('div', h('p.small', 'Tocá una materia para elegir qué días la cursás. Se ve en cada día del calendario.'), list) : h('p.dlg-msg', 'Todavía no tenés materias. Creá una en Spacebook (＋ Nuevo → Materia).'),
          actions: [{ label: 'Listo', kind: 'primary' }] });
      }
      function eventsByDate() {
        const map = new Map();
        for (const e of S.all('events')) { if (!map.has(e.date)) map.set(e.date, []); map.get(e.date).push(e); }
        for (const list of map.values()) list.sort((a, b) => (!!b.taskId - !!a.taskId) || a.title.localeCompare(b.title, 'es'));
        return map;
      }
      function render() {
        const [y, m] = st.month.split('-').map(Number);
        title.textContent = `${U.MONTHS[m - 1][0].toUpperCase()}${U.MONTHS[m - 1].slice(1)} ${y}`;
        U.clear(grid);
        const first = new Date(y, m - 1, 1);
        const offset = (first.getDay() + 6) % 7;
        const startISO = U.addDays(U.toISO(first), -offset);
        const evs = eventsByDate();
        const sw = subjOnWeekday();
        const weeks = Math.ceil((offset + new Date(y, m, 0).getDate()) / 7);
        grid.style.setProperty('--weeks', weeks);
        for (let i = 0; i < weeks * 7; i++) {
          const iso = U.addDays(startISO, i);
          const list = evs.get(iso) || [];
          const assoc = D.tasksOn(iso).length;
          const cell = h('div.c-day', { class: `c-day${iso.slice(0, 7) !== st.month ? ' out' : ''}${iso === today ? ' today' : ''}${iso === st.day ? ' on' : ''}`, tabindex: '0', dataset: { date: iso }, 'aria-label': U.fmtDate(iso, true) },
            h('div.c-num', h('span', { draggable: list.length || assoc ? 'true' : 'false', title: list.length || assoc ? 'Arrastrá el número para mover TODO este día a otra fecha' : null, on: { dragstart: ev => { ev.stopPropagation(); ev.dataTransfer.setData(DAY_MIME, iso); ev.dataTransfer.effectAllowed = 'move'; } } }, String(Number(iso.slice(8)))), assoc ? h('span.c-count', { title: `${assoc} pendiente(s)` }, `✓${assoc}`) : null));
          const subjs = sw.get(wdOf(iso)) || [];
          if (subjs.length) cell.append(h('div.c-subjs', { title: `Clases: ${subjs.map(f => f.name).join(', ')}` }, subjs.slice(0, 3).map(f => h('span.c-subj', { style: { '--fc': D.folderColor(f) } }, f.name)), subjs.length > 3 ? h('span.c-subj.more', `+${subjs.length - 3}`) : null));
          const max = 3;
          list.slice(0, max).forEach(e => cell.append(chip(e)));
          if (list.length > max) cell.append(h('span.c-more', `+${list.length - max} más`));
          cell.addEventListener('click', e => { if (!e.target.closest('.c-ev')) { st.day = iso; render(); } });
          // Doble clic o clic derecho en un día: crear un pendiente o un evento en esa fecha
          cell.addEventListener('dblclick', e => { if (!e.target.closest('.c-ev')) dayMenu(iso, e.clientX, e.clientY); });
          cell.addEventListener('contextmenu', e => { if (e.target.closest('.c-ev')) return; e.preventDefault(); st.day = iso; render(); dayMenu(iso, e.clientX, e.clientY); });
          cell.addEventListener('keydown', e => { if (e.key === 'Enter') { st.day = iso; render(); } });
          // Mover eventos, entregas o días enteros arrastrándolos a otro día
          const ours = e => [...e.dataTransfer.types].some(t => t === EVT_MIME || t === TASK_MIME || t === DAY_MIME);
          cell.addEventListener('dragover', e => { if (ours(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; cell.classList.add('drop-over'); } });
          cell.addEventListener('dragleave', e => { if (!cell.contains(e.relatedTarget)) cell.classList.remove('drop-over'); });
          cell.addEventListener('drop', async e => {
            cell.classList.remove('drop-over');
            if (!ours(e)) return; e.preventDefault();
            const evId = e.dataTransfer.getData(EVT_MIME), taskId = e.dataTransfer.getData(TASK_MIME), day = e.dataTransfer.getData(DAY_MIME);
            if (evId) return moveEvent(evId, iso);
            if (taskId) return moveTask(taskId, iso);
            if (day) return moveWholeDay(day, iso);
          });
          grid.append(cell);
        }
        renderPanel();
      }
      /* Mientras arrastrás un pendiente: se pintan (clarito, con el color de la materia) los días
         que tenés clase de esa materia, así ves qué días se puede entregar. */
      const dragHint = h('span.c-draghint', { hidden: true });
      head.insertBefore(dragHint, head.querySelector('.grow'));
      function showClassDays(taskId) {
        const t = taskId && S.get('tasks', taskId); if (!t) return;
        const fs = (t.tagIds || []).map(id => S.get('folders', id)).filter(Boolean);
        const cat = fs.find(f => f.isSubject) || fs[0];
        const cd = cat && D.classDaysOf(cat.id);
        if (!cd) { dragHint.hidden = false; dragHint.textContent = cat ? `🗓 «${cat.name}» no tiene días de clase cargados (Spacebook → carpeta → Días de clase)` : '🗓 Este pendiente no tiene materia'; dragHint.style.removeProperty('--cc'); return; }
        const color = D.folderColor(cd.folder);
        grid.style.setProperty('--cc', color);
        for (const cell of grid.querySelectorAll('.c-day')) {
          const [y, m, d] = cell.dataset.date.split('-').map(Number);
          cell.classList.toggle('class-day', cd.days.includes(new Date(y, m - 1, d).getDay()));
        }
        dragHint.hidden = false; dragHint.style.setProperty('--cc', color);
        dragHint.textContent = `🗓 Clases de ${cd.folder.name}: ${D.classDaysText(cd.days)}`;
      }
      function hideClassDays() {
        dragHint.hidden = true;
        for (const cell of grid.querySelectorAll('.c-day.class-day')) cell.classList.remove('class-day');
      }
      root.addEventListener('dragend', hideClassDays);
      root.addEventListener('drop', () => setTimeout(hideClassDays, 0));

      function chip(e) {
        const t = e.taskId && S.get('tasks', e.taskId);
        const c = h('button.c-ev', { type: 'button', class: `c-ev${t && t.done ? ' done' : ''}`, draggable: 'true', style: { '--ec': e.color || '#f29bb8' },
          title: `${e.title}${e.taskId ? ' · vinculado a Pendientes' : ''}` },
          e.taskId ? '📌 ' : '', e.title, (e.taskIds || []).length ? ` · ✓${e.taskIds.length}` : '');
        c.addEventListener('click', ev => { ev.stopPropagation(); st.day = e.date; render(); editEvent(e.id); });
        c.addEventListener('dragstart', ev => { ev.stopPropagation(); ev.dataTransfer.setData(EVT_MIME, e.id); ev.dataTransfer.effectAllowed = 'move'; if (e.taskId) showClassDays(e.taskId); });
        c.addEventListener('contextmenu', ev => { ev.preventDefault(); ev.stopPropagation(); eventMenu(e, ev.clientX, ev.clientY); });
        c.addEventListener('keydown', ev => { if (ev.key === 'Delete') { ev.preventDefault(); removeDate(e.id); } });
        return c;
      }

      /* ---------- Mover y borrar fechas ---------- */
      async function moveEvent(id, iso) {
        const ev = S.get('events', id); if (!ev || ev.date === iso) return;
        await D.saveEvent({ ...ev, date: iso });
        UI.toast(ev.taskId ? `Entrega de «${ev.title}» movida al ${U.fmtDate(iso)} (el pendiente se actualizó).` : `«${ev.title}» movido al ${U.fmtDate(iso)}.`, 'ok');
      }
      /** Mismo nivel de color que el contador de Pendientes (más cerca de la entrega = más rojo). */
      const nearLvl = n => (n < 0 ? 'late' : n === 0 ? 'today' : n === 1 ? 'tomorrow' : n <= 3 ? 'near' : n <= 6 ? 'mid' : n <= 14 ? 'ok' : 'far');
      async function moveTask(id, iso) {
        const t = S.get('tasks', id); if (!t || t.dueDate === iso) return;
        await D.setTaskDue(id, iso);
        UI.toast(`Entrega de «${t.title}» movida al ${U.fmtDate(iso)}.`, 'ok');
      }
      async function moveWholeDay(from, to) {
        if (from === to) return;
        const evs = S.all('events').filter(e => e.date === from);
        const extra = S.all('tasks').filter(t => t.dueDate === from && !evs.some(e => e.taskId === t.id));
        const n = evs.length + extra.length; if (!n) return;
        const names = [...evs.map(e => e.title), ...extra.map(t => t.title)];
        if (!await UI.confirm({ title: 'Mover el día completo', icon: '📆', okLabel: 'Mover todo', message: `¿Mover ${n === 1 ? 'lo' : `las ${n} cosas`} del ${U.fmtDate(from, true)} al ${U.fmtDate(to, true)}?\n\n${names.slice(0, 8).map(x => `• ${x}`).join('\n')}${names.length > 8 ? `\n…y ${names.length - 8} más` : ''}` })) return;
        await D.moveDay(from, to);
        st.day = to; st.month = to.slice(0, 7);
        UI.toast(`📆 Movido todo al ${U.fmtDate(to)}. Las entregas de los pendientes también cambiaron.`, 'ok');
      }
      async function removeDate(id) {
        const e = S.get('events', id); if (!e) return;
        const t = e.taskId && S.get('tasks', e.taskId);
        const ok = await UI.confirm({ title: t ? 'Quitar fecha de entrega' : 'Borrar fecha', icon: '🗑', danger: true, okLabel: t ? 'Quitar la fecha' : 'Borrar',
          message: t ? `«${e.title}» es la entrega de un pendiente. Se le quita la fecha y desaparece del calendario, pero el pendiente NO se borra.` : `¿Borrar «${e.title}» del ${U.fmtDate(e.date)}? Los pendientes asociados no se borran.` });
        if (!ok) return;
        await D.removeDate(id);
        UI.toast(t ? `Le saqué la fecha a «${e.title}».` : `«${e.title}» borrado del calendario.`, 'ok');
      }
      function pickDate(title, current) {
        return new Promise(resolve => {
          const dt = h('input.inp', { type: 'date', value: current });
          const quick = (label, n) => h('button.btn.sm', { type: 'button', on: { click: () => { dt.value = U.addDays(current, n); } } }, label);
          let done = false;
          UI.dialog({ title, icon: '📆', width: 420, body: h('div.form', h('label.fld', h('span', 'Nueva fecha'), dt), h('div.row', quick('+1 día', 1), quick('+2 días', 2), quick('+1 semana', 7), quick('+2 semanas', 14))),
            actions: [{ label: 'Cancelar' }, { label: 'Mover', kind: 'primary', run: () => { if (!U.isISODate(dt.value)) return false; done = true; resolve(dt.value); } }],
            onClose: () => { if (!done) resolve(null); } });
          setTimeout(() => dt.focus(), 50);
        });
      }
      function newTaskOn(iso, title) {
        return DX.quickTask(iso, { title }).then(t => { if (t && t.dueDate) { st.day = t.dueDate; st.month = t.dueDate.slice(0, 7); render(); } return t; });
      }
      function dayMenu(iso, x, y) {
        UI.menu(x, y, [
          { icon: '📋', label: `Nuevo pendiente para el ${U.fmtDate(iso)}`, run: () => newTaskOn(iso) },
          { icon: '🎀', label: 'Nuevo evento / asociar pendientes', run: () => editEvent(null, iso) },
        ]);
      }
      function eventMenu(e, x, y) {
        const t = e.taskId && S.get('tasks', e.taskId);
        UI.menu(x, y, [
          { icon: '✎', label: 'Editar', run: () => editEvent(e.id) },
          t ? { icon: '📋', label: 'Abrir el pendiente', run: () => DX.wm.open('tasks', { taskId: t.id }) } : null,
          '-',
          { icon: '⏭', label: 'Pasar al día siguiente', run: () => moveEvent(e.id, U.addDays(e.date, 1)) },
          { icon: '⏩', label: 'Pasar a la semana que viene', run: () => moveEvent(e.id, U.addDays(e.date, 7)) },
          { icon: '📆', label: 'Mover a otra fecha…', run: async () => { const d = await pickDate(`Mover «${e.title}»`, e.date); if (d) moveEvent(e.id, d); } },
          '-',
          { icon: '🗑', label: t ? 'Quitar fecha de entrega' : 'Borrar del calendario', danger: true, run: () => removeDate(e.id) },
        ]);
      }
      function renderPanel() {
        U.clear(panel);
        root.classList.toggle('has-day', !!st.day);
        if (!st.day && isPhone()) st.day = today;
        if (!st.day) { panel.append(h('div.c-panel-empty', h('div', { html: DX.appIcons.calendar }), h('b', 'Elegí un día'), h('span', 'Vas a ver sus eventos y los pendientes de esa fecha.'))); return; }
        const iso = st.day;
        const evs = S.all('events').filter(e => e.date === iso);
        const tasks = D.tasksOn(iso);
        panel.append(...[
          h('div.c-panel-head', h('button.ibtn.sm.c-close', { type: 'button', title: 'Cerrar', on: { click: () => { st.day = null; render(); } } }, '×'),
            h('b', U.fmtDate(iso, true))),
          (() => { const subjs = subjOnWeekday().get(wdOf(iso)) || []; return subjs.length ? h('div.c-daysubjs', h('span', '📚 Clases de este día:'), subjs.map(f => h('span.c-subj', { style: { '--fc': D.folderColor(f) } }, f.name))) : null; })(),
          evs.length || tasks.some(x => x.reason === 'vence') ? h('div.c-moveday', h('span', '📆 Mover todo este día:'),
            h('button.btn.sm', { type: 'button', title: 'Pasa todo al día siguiente', on: { click: () => moveWholeDay(iso, U.addDays(iso, 1)) } }, '+1 día'),
            h('button.btn.sm', { type: 'button', title: 'Por ejemplo, si hay paro', on: { click: () => moveWholeDay(iso, U.addDays(iso, 7)) } }, '+1 semana'),
            h('button.btn.sm', { type: 'button', on: { click: async () => { const d = await pickDate('Mover todo este día', iso); if (d) moveWholeDay(iso, d); } } }, 'Elegir…')) : null,
          h('div.c-sec-h', '✓ Pendientes de este día'),
          tasks.length ? h('div.c-tasks', tasks.map(({ task, reason }) => {
            const cd = U.countdown(task.dueDate, task.unit);
            return h('button.c-task', { type: 'button', class: `c-task${task.done ? ' done' : ''}`, title: reason === 'vence' ? 'Abrir en Pendientes · arrastralo a otro día para cambiar la entrega' : 'Abrir en Pendientes', draggable: reason === 'vence' ? 'true' : 'false',
              on: { click: () => DX.wm.open('tasks', { taskId: task.id }), dragstart: ev => { ev.dataTransfer.setData(TASK_MIME, task.id); ev.dataTransfer.effectAllowed = 'move'; showClassDays(task.id); },
                contextmenu: ev => { if (reason !== 'vence') return; ev.preventDefault(); UI.menu(ev.clientX, ev.clientY, [
                  { icon: '⏭', label: 'Pasar al día siguiente', run: () => moveTask(task.id, U.addDays(iso, 1)) },
                  { icon: '⏩', label: 'Pasar a la semana que viene', run: () => moveTask(task.id, U.addDays(iso, 7)) },
                  { icon: '📆', label: 'Mover a otra fecha…', run: async () => { const d = await pickDate(`Mover «${task.title}»`, iso); if (d) moveTask(task.id, d); } },
                  '-', { icon: '🗑', label: 'Quitar fecha de entrega', danger: true, run: () => task.eventId ? removeDate(task.eventId) : D.setTaskDue(task.id, null) }]); } } },
              h('b', task.done ? '✓ ' : '', task.title),
              h('small', reason === 'vence' ? (task.done ? 'Completada' : ['Vence este día · ', h(`span.pill.cd-${cd.state}.lvl-${nearLvl(cd.days)}`, cd.text)]) : 'Asociado a este día'),
              h('div.t-tags', (task.tagIds || []).map(D.tagInfo).filter(Boolean).map(x => UI.tagChip(x))));
          })) : h('p.small', 'No hay pendientes para esta fecha.'),
          h('div.c-sec-h', '🎀 Eventos'),
          evs.length ? h('div.c-evlist', evs.map(e => h('div.c-evrow', { style: { '--ec': e.color }, draggable: 'true', title: 'Arrastralo a otro día para moverlo', on: { dragstart: ev => { ev.dataTransfer.setData(EVT_MIME, e.id); ev.dataTransfer.effectAllowed = 'move'; if (e.taskId) showClassDays(e.taskId); }, contextmenu: ev => { ev.preventDefault(); eventMenu(e, ev.clientX, ev.clientY); } } }, h('i'),
            h('div', h('b', e.taskId ? '📌 ' : '', e.title), e.description ? h('small', e.description) : null, e.taskId ? h('small', 'Vinculado a Pendientes') : null,
              (e.taskIds || []).length ? h('small', `Pendientes asociados: ${e.taskIds.map(id => (S.get('tasks', id) || {}).title).filter(Boolean).join(', ')}`) : null),
            h('div.c-evbtns', h('button.btn.sm.blue', { type: 'button', on: { click: () => editEvent(e.id) } }, 'Editar'),
              h('button.btn.sm', { type: 'button', title: 'Mover a otra fecha', on: { click: async () => { const d = await pickDate(`Mover «${e.title}»`, e.date); if (d) moveEvent(e.id, d); } } }, '📆'),
              h('button.btn.sm.danger', { type: 'button', title: e.taskId ? 'Quitar fecha de entrega' : 'Borrar del calendario', on: { click: () => removeDate(e.id) } }, '🗑'))))) : h('p.small', 'Sin eventos.'),
          h('p.small.c-hint', '💡 Arrastrá un evento o un pendiente a otro día para moverlo. Arrastrá el número de un día para mover todo ese día. Clic derecho: más opciones.'),
          h('div.row', h('button.btn.sm.yellow', { type: 'button', title: 'Crear un pendiente que se entrega este día', on: { click: () => newTaskOn(iso) } }, '📋 ＋ Pendiente este día'),
            // Un solo botón: el evento nuevo ya trae la lista para asociarle pendientes
            h('button.btn.sm.primary', { type: 'button', title: 'Crear un evento este día (y, si querés, asociarle pendientes)', on: { click: () => editEvent(null, iso) } }, '＋ Evento / asociar pendientes'))].filter(x => x != null));
      }

      /* Editor de evento (diálogo) */
      function editEvent(id, date, focusTasks) {
        const e = id ? S.get('events', id) : { title: focusTasks ? 'Trabajar en pendientes' : '', date: date || today, color: '#4fb7a8', description: '', taskIds: [], taskId: null };
        if (!e) return;
        const linked = e.taskId && S.get('tasks', e.taskId);
        const ttl = h('input.inp', { type: 'text', value: e.title, placeholder: 'Nombre del evento (vacío si solo asociás pendientes)' });
        const dt = h('input.inp', { type: 'date', value: e.date });
        const desc = h('textarea.inp', { rows: 2, placeholder: 'Detalles (opcional)' }); desc.value = e.description || '';
        let color = e.color || '#4fb7a8';
        const chosen = new Set(e.taskIds || []);
        const tasks = S.all('tasks').filter(t => t.id !== e.taskId).sort((a, b) => a.done - b.done || a.title.localeCompare(b.title, 'es'));
        const taskList = h('div.c-pick', tasks.length ? tasks.map(t => {
          const cb = h('input', { type: 'checkbox', checked: chosen.has(t.id), on: { change: () => (cb.checked ? chosen.add(t.id) : chosen.delete(t.id)) } });
          return h('label.c-pick-item', cb, h('span', t.done ? '✓ ' : '', t.title), t.dueDate ? h('small', ` · vence ${U.fmtDate(t.dueDate)}`) : null);
        }) : h('p.small', 'Todavía no hay tareas en Pendientes.'));
        const body = h('div.form',
          linked ? h('div.c-linked', '📌 Este evento es la fecha límite de la tarea ', h('b', linked.title), '. Si cambiás la fecha, la tarea recalcula su plazo automáticamente.',
            h('button.btn.sm.blue', { type: 'button', on: { click: () => { dlg.close(); DX.wm.open('tasks', { taskId: linked.id }); } } }, 'Abrir tarea')) : null,
          h('label.fld', h('span', 'Nombre'), ttl), h('label.fld', h('span', 'Fecha'), dt),
          h('div.fld', h('span', 'Color'), UI.colorRow(color, c => { color = c; })),
          h('label.fld', h('span', 'Detalles'), desc),
          h('div.fld', h('span', 'Pendientes asociados a esta fecha'), taskList));
        const actions = [];
        if (id) actions.push({ label: linked ? '🗑 Quitar fecha' : '🗑 Eliminar', kind: 'danger', run: async () => {
          if (!await UI.confirm({ title: linked ? 'Quitar fecha de entrega' : 'Eliminar evento', danger: true, okLabel: linked ? 'Quitar la fecha' : 'Eliminar', message: linked ? `Se le quita la fecha a «${linked.title}» y desaparece del calendario. El pendiente NO se borra.` : `¿Eliminar el evento «${e.title}»? Las tareas asociadas no se borran.` })) return false;
          await D.removeDate(id); UI.toast(linked ? 'Fecha de entrega quitada.' : 'Evento eliminado.', 'ok');
        } });
        // Evento nuevo: también se puede guardar como pendiente (TP, examen…) con esa fecha de entrega
        if (!id) actions.push({ label: '📋 Es un pendiente', run: () => { if (!U.isISODate(dt.value)) { dt.focus(); return false; } setTimeout(() => newTaskOn(dt.value, ttl.value.trim()), 0); } });
        actions.push({ label: 'Cancelar' }, { label: id ? 'Guardar' : 'Crear evento', kind: 'primary', run: async () => {
          // Sin nombre pero con pendientes marcados = solo asociar pendientes a ese día
          if (!ttl.value.trim() && chosen.size) ttl.value = 'Trabajar en pendientes';
          if (!ttl.value.trim()) { ttl.focus(); return false; }
          if (!U.isISODate(dt.value)) { dt.focus(); return false; }
          const saved = await D.saveEvent({ ...e, title: ttl.value, date: dt.value, color, description: desc.value.trim(), taskIds: [...chosen] });
          st.day = dt.value; st.month = dt.value.slice(0, 7);
          // Fecha nueva: Vinny pregunta si es un pendiente (y si sí, pide las consignas)
          if (!id && !chosen.size && saved && saved.id && DX.assistantOfferTask) setTimeout(() => DX.assistantOfferTask(saved.id), 350);
          UI.toast(linked ? 'Evento y tarea actualizados.' : 'Evento guardado.', 'ok');
        } });
        const dlg = UI.dialog({ title: id ? 'Editar evento' : 'Nuevo evento', icon: '📅', width: 520, body, actions });
        if (focusTasks) setTimeout(() => taskList.scrollIntoView({ block: 'nearest' }), 50);
      }

      render();
      const unsub = S.on(ch => { if (['events', 'tasks', 'folders', 'tags'].some(s => ch.has(s))) render(); });
      const tick = setInterval(() => { if (U.today() !== today) { today = U.today(); render(); } }, 60000);
      return {
        onMessage(p) { if (p.date) { st.month = p.date.slice(0, 7); st.day = p.date; render(); } },
        onClose() { unsub(); clearInterval(tick); },
      };
    },
  });
})();
