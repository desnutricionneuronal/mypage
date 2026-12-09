/* =====================================================================
   My Spacebook · Productividad: Pomodoro, Metas y Rendimiento.
   - Pomodoro: el temporizador vive fuera de la ventana (sigue corriendo
     aunque cambies de sección o cierres el Spacebook) y se guarda: si recargás,
     continúa. Cada bloque de enfoque queda registrado (store 'pomodoro')
     con los minutos REALES enfocados, la materia y el pendiente.
   - Metas: objetivos por semana, por mes o hasta una fecha. El progreso se
     calcula con datos reales (pomodoros, pendientes terminados) o lo marcás
     vos (metas propias).
   - Rendimiento: estadísticas con lo que registrás. No inventa notas ni
     calificaciones.
   ===================================================================== */
(function () {
  'use strict';
  const DX = window.DX, U = DX.util, h = U.h, S = DX.store, D = DX.data, UI = DX.ui;
  if (!DX.study) return;
  const ST = DX.study;

  /* ---------------- utilidades de fechas ---------------- */
  const isoOf = ms => U.toISO(new Date(ms));
  const dowMon = iso => { const [y, m, d] = iso.split('-').map(Number); return (new Date(y, m - 1, d).getDay() + 6) % 7; };
  const weekStart = iso => U.addDays(iso, -dowMon(iso));
  const monthStart = iso => `${iso.slice(0, 7)}-01`;
  const monthEnd = iso => { const [y, m] = iso.split('-').map(Number); return U.toISO(new Date(y, m, 0)); };
  const fmtMin = m => { m = Math.round(m); if (m < 60) return `${m} min`; const hh = Math.floor(m / 60), mm = m % 60; return mm ? `${hh} h ${mm} min` : `${hh} h`; };
  const mmss = ms => { const s = Math.ceil(ms / 1000); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
  const subjectOfTask = t => { if (!t) return null; const fs = (t.tagIds || []).map(id => S.get('folders', id)).filter(Boolean); return fs.find(f => f.isSubject) || fs[0] || null; };
  const WD_SHORT = ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'];

  /* =====================================================================
     POMODORO
     ===================================================================== */
  const PH = {
    focus: { label: 'Enfoque', ic: '🥕', c: '#72c04c' },
    short: { label: 'Pausa corta', ic: '💧', c: '#5fbfc6' },
    long: { label: 'Pausa larga', ic: '💤', c: '#a08fe0' },
  };

  /* ---------- BunnyBuddy, la mascota, acompaña el Pomodoro ---------- */
  let bunnyN = 0;
  /** Dibujo de BunnyBuddy: el mismo de su ícono. Una personita Frutiger Aero gordita, verde y
      brillante, con orejitas de conejo. NO tiene ojos, boca ni nada rosa: el momento se nota
      solo por lo que tiene al lado (lápiz, taza, zZ, zanahoria) y por las orejas. */
  function bunnySVG(mood) {
    const id = `pbb${++bunnyN}`;
    const rr = mood === 'long' ? 26 : mood === 'done' ? 3 : 7;   // oreja derecha: caída cuando descansa
    const rl = mood === 'done' ? -3 : -7;
    const extra = mood === 'focus' ? '<g class="pbb-pencil" transform="rotate(28 100 98)"><rect x="95" y="72" width="9" height="34" rx="2" fill="#ffd866" stroke="#d9a520" stroke-width="1.6"/><path d="M95 106l4.5 9 4.5-9z" fill="#f6e4c2"/><rect x="95" y="68" width="9" height="6" rx="2" fill="#bfe6f5" stroke="#7fbcd6" stroke-width="1.2"/></g>'
      : mood === 'short' ? '<g class="pbb-cup"><path d="M90 92h22l-3 20h-16z" fill="#fff" stroke="#5fbfc6" stroke-width="2.4" stroke-linejoin="round"/><path d="M112 96q7 1 5 8t-8 5" fill="none" stroke="#5fbfc6" stroke-width="2.4"/><path d="M97 86q2-4 0-7M104 86q2-4 0-7" stroke="#9fdde2" stroke-width="2" fill="none" stroke-linecap="round"/></g>'
      : mood === 'long' ? '<g class="pbb-z" fill="#8f7fd6" font-weight="900" font-family="Segoe UI, sans-serif"><text x="88" y="38" font-size="14">z</text><text x="98" y="26" font-size="18">z</text><text x="108" y="12" font-size="22">Z</text></g>'
      : mood === 'done' ? '<g class="pbb-carrot" transform="rotate(-25 100 96)"><path d="M92 86l18 4-14 28z" fill="#f39b4a" stroke="#d8782a" stroke-width="1.6" stroke-linejoin="round"/><path d="M100 84q-3-9 2-12M104 86q2-9 8-10M98 86q-8-5-7-11" stroke="#62b043" stroke-width="3" fill="none" stroke-linecap="round"/></g>'
      : '';
    // La mascota del Pomodoro es la imagen de BunnyBuddy leyendo (js/study/bunny-img.js).
    // Mientras se concentra, lee; en las pausas aparece su taza, las zZ o la zanahoria al lado.
    if (DX.bunnyImg) {
      const side = mood === 'focus' ? '' : extra;
      return `<img class="pbb pbb-img" src="${DX.bunnyImg}" alt="BunnyBuddy leyendo" draggable="false">${side ? `<svg class="pbb-extra" viewBox="80 0 44 124" aria-hidden="true">${side}</svg>` : ''}`;
    }
    // (Respaldo si faltara la imagen) Silueta única (orejas + cabeza + cuerpo) con un solo contorno
    // Orejas finitas y juntas (como un conejo de verdad)
    const body = `<g class="pbb-ear l"><rect x="47.5" y="8" width="10" height="46" rx="5" transform="rotate(${rl} 52.5 52)"/></g>
        <g class="pbb-ear r"><rect x="62.5" y="8" width="10" height="46" rx="5" transform="rotate(${rr} 67.5 52)"/></g>
        <ellipse cx="60" cy="66" rx="29" ry="26"/>
        <path d="M10 122C10 99 32 86 60 86S110 99 110 122z"/>`;
    return `<svg class="pbb" viewBox="0 0 124 124" aria-hidden="true"><defs>
        <linearGradient id="${id}g" gradientUnits="userSpaceOnUse" x1="0" y1="6" x2="0" y2="122"><stop offset="0" stop-color="#e2fac0"/><stop offset=".45" stop-color="#b3e887"/><stop offset="1" stop-color="#7cc855"/></linearGradient>
        <linearGradient id="${id}s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
        <radialGradient id="${id}b" cx=".35" cy=".3" r=".7"><stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset=".5" stop-color="#e9fbff" stop-opacity=".35"/><stop offset="1" stop-color="#bfe8f5" stop-opacity=".15"/></radialGradient>
      </defs>
      <ellipse cx="60" cy="121" rx="44" ry="3" fill="#2f6b1f" opacity=".12"/>
      <g class="pbb-bubbles" stroke="#9fd8ec" stroke-width="1"><circle cx="12" cy="40" r="5" fill="url(#${id}b)"/><circle cx="20" cy="26" r="2.6" fill="url(#${id}b)"/><circle cx="104" cy="50" r="3.4" fill="url(#${id}b)"/></g>
      <g fill="#62b043" stroke="#62b043" stroke-width="4" stroke-linejoin="round">${body}</g>
      <g fill="url(#${id}g)">${body}</g>
      <ellipse cx="51.3" cy="26" rx="1.3" ry="11" fill="#fff" opacity=".6" transform="rotate(${rl} 52.5 52)"/>
      <ellipse cx="66.3" cy="26" rx="1.3" ry="11" fill="#fff" opacity=".6" transform="rotate(${rr} 67.5 52)"/>
      <ellipse cx="54" cy="54" rx="17" ry="9" fill="url(#${id}s)"/>
      <path d="M24 116c3-11 16-18 36-18s33 7 36 18c-20-5-52-5-72 0z" fill="url(#${id}s)" opacity=".75"/>
      ${extra}</svg>`;
  }
  /** Lo que dice BunnyBuddy en cada momento (cambia cada un rato mientras estudiás). */
  const BUNNY_SAYS = {
    // BunnyBuddy es reservado: habla poco, con respeto, y hace bien su trabajo.
    ready: ['Cuando quieras, empezamos.', 'Elegí un pendiente y tocá ▶ Empezar.'],
    focus: ['Yo cuido el tiempo.', 'Vas bien.', 'Sigo acá.'],
    pause: ['En pausa. Sin apuro.'],
    short: ['Pausa corta. Tomá agua.', 'Descansá la vista un momento.'],
    long: ['Pausa larga. Descansá bien.'],
  };
  const sayFor = (mood, n) => { const l = BUNNY_SAYS[mood] || BUNNY_SAYS.ready; return l[Math.abs(n) % l.length]; };
  const DEF_CFG = { focus: 25, short: 5, long: 15, every: 4, autoNext: true, sound: true, notify: false };
  const cfg = () => ({ ...DEF_CFG, ...(S.setting('pomo.cfg', {}) || {}) });
  const durOf = phase => (phase === 'focus' ? cfg().focus : phase === 'short' ? cfg().short : cfg().long) * 60000;
  const fresh = (phase = 'focus', keep = {}) => ({ phase, running: false, endsAt: 0, remaining: durOf(phase), round: keep.round || 0, taskId: keep.taskId || null, subjectId: keep.subjectId || null, sessionStart: null, segStart: null, focusMs: 0 });
  let st = null, lastDone = 0;
  const subs = new Set();
  const emit = () => { for (const f of [...subs]) { try { f(); } catch (e) { console.error(e); } } };
  const persist = () => S.setSetting('pomo.state', st);

  const PM = (DX.pomodoro = {
    PH,
    cfg,
    get state() { return st; },
    left: () => (st.running ? Math.max(0, st.endsAt - Date.now()) : st.remaining),
    total: () => (st.customMs && st.phase === 'focus' ? st.customMs : durOf(st.phase)),
    /** Empieza YA un bloque de estudio; con `min` dura eso (solo este bloque: después vuelve a lo de Ajustes). */
    async startFocus(min) {
      await logPartial();
      st = fresh('focus', st);
      if (min > 0) { st.customMs = Math.round(min * 60000); st.remaining = st.customMs; }
      persist(); PM.start();
    },
    on(fn) { subs.add(fn); return () => subs.delete(fn); },
    start() {
      if (st.running) return;
      unlockAudio();
      st.running = true; st.endsAt = Date.now() + st.remaining; st.segStart = Date.now();
      if (st.phase === 'focus' && !st.sessionStart) st.sessionStart = Date.now();
      persist(); emit();
    },
    pause() {
      if (!st.running) return;
      st.remaining = PM.left(); st.running = false;
      if (st.phase === 'focus' && st.segStart) st.focusMs += Date.now() - st.segStart;
      st.segStart = null; persist(); emit();
    },
    toggle() { return st.running ? PM.pause() : PM.start(); },
    /** Reinicia el bloque actual (si estabas enfocado más de 1 minuto, esos minutos quedan registrados). */
    async reset() { await logPartial(); st = fresh(st.phase, st); persist(); emit(); },
    /** Pasa al siguiente bloque sin esperar. */
    async skip() { await logPartial(); const next = st.phase === 'focus' ? 'short' : 'focus'; st = fresh(next, st); persist(); emit(); },
    async setPhase(p) { if (p === st.phase) return; await logPartial(); st = fresh(p, st); persist(); emit(); },
    setTask(taskId) { const t = taskId && S.get('tasks', taskId); st.taskId = t ? t.id : null; const s = subjectOfTask(t); if (s) st.subjectId = s.id; persist(); emit(); },
    setSubject(id) { st.subjectId = id || null; persist(); emit(); },
    async saveCfg(patch) { await S.setSetting('pomo.cfg', { ...cfg(), ...patch }); if (!st.running && !st.sessionStart) { st.remaining = durOf(st.phase); persist(); } emit(); },
    sessions: () => S.all('pomodoro').filter(x => x && x.date),
  });

  function sessionRecord(end, completed) {
    const t = st.taskId && S.get('tasks', st.taskId);
    const subj = st.subjectId || (subjectOfTask(t) || {}).id || null;
    // id fijo por bloque: si hay dos ventanas abiertas no se registra dos veces
    return { id: `pom_${st.sessionStart}`, date: isoOf(st.sessionStart), start: st.sessionStart, end, minutes: Math.max(1, Math.round(st.focusMs / 60000)), completed, taskId: t ? t.id : null, subjectId: subj };
  }
  async function logPartial() {
    if (st.phase !== 'focus' || !st.sessionStart) return;
    const now = Date.now();
    if (st.running && st.segStart) { st.focusMs += now - st.segStart; st.segStart = now; }
    if (st.focusMs >= 60000) { await S.put('pomodoro', sessionRecord(now, false)); }
  }
  async function finish() {
    const end = st.endsAt || Date.now();
    if (st.phase === 'focus') {
      if (st.segStart) st.focusMs += Math.max(0, end - st.segStart);
      if (st.sessionStart) await S.put('pomodoro', sessionRecord(end, true));
      ST.bump('pomodoros');
    }
    const wasFocus = st.phase === 'focus';
    const round = wasFocus ? st.round + 1 : st.round;
    const next = wasFocus ? (round % Math.max(1, cfg().every) === 0 ? 'long' : 'short') : 'focus';
    st = fresh(next, { ...st, round });
    chime(wasFocus);
    notify(wasFocus ? `Bloque terminado 🥕 Sigue: ${PH[next].label.toLowerCase()} de ${Math.round(durOf(next) / 60000)} min.` : 'Terminó la pausa. Cuando quieras, seguimos.');
    lastDone = Date.now();
    // auto-continuar solo si la página estaba abierta cuando terminó (no al volver horas después)
    if (cfg().autoNext && Date.now() - end < 15000) { st.running = true; st.endsAt = Date.now() + st.remaining; st.segStart = Date.now(); if (next === 'focus') st.sessionStart = Date.now(); }
    persist(); emit();
  }
  let ticking = false;
  setInterval(async () => {
    if (!st || !st.running || ticking) return;
    if (Date.now() >= st.endsAt) { ticking = true; try { await finish(); } finally { ticking = false; } }
    else emit();
  }, 500);

  /* sonido suave (Web Audio) y aviso del sistema (si diste permiso) */
  let actx = null;
  function unlockAudio() { try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); } catch (e) { /* sin audio */ } }
  function chime(up) {
    if (!cfg().sound || !actx) return;
    const notes = up ? [659, 784, 988] : [988, 784, 659];
    notes.forEach((f, i) => {
      const o = actx.createOscillator(), g = actx.createGain(), t0 = actx.currentTime + i * 0.22;
      o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.18, t0 + 0.03); g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.5);
      o.connect(g).connect(actx.destination); o.start(t0); o.stop(t0 + 0.55);
    });
  }
  function notify(text) {
    UI.toast(text, 'ok');
    if (cfg().notify && 'Notification' in window && Notification.permission === 'granted' && document.hidden) { try { new Notification('Pomodoro · DictadoXD', { body: text }); } catch (e) { /* nada */ } }
  }

  /* Chip flotante: se ve cuando el temporizador está en marcha y no estás mirando la sección */
  let viewing = 0;
  const floatChip = h('button.pomo-float', { type: 'button', hidden: true, title: 'Abrir el Pomodoro', on: { click: () => ST.open('pomodoro') } });
  function paintFloat() {
    if (!st) return;
    // Con el conejito flotante prendido, la cuenta la lleva BunnyBuddy en su burbujita (assistant.js)
    const show = !viewing && (st.running || (st.sessionStart && st.phase === 'focus')) && !(S.setting('assistFab', true) && DX.assistFab && DX.assistFab.el && !DX.assistFab.el.hidden);
    floatChip.hidden = !show;
    if (show) { floatChip.style.setProperty('--pc', PH[st.phase].c); floatChip.innerHTML = `<svg class="pomo-chip-bb" viewBox="0 0 24 24" aria-hidden="true"><g fill="#8fd166" stroke="#62b043" stroke-width="1.2" stroke-linejoin="round"><rect x="9" y="1.5" width="2.5" height="10" rx="1.25" transform="rotate(-5 10.25 11)"/><rect x="12.5" y="1.5" width="2.5" height="10" rx="1.25" transform="rotate(5 13.75 11)"/><ellipse cx="12" cy="13" rx="5.6" ry="5"/><path d="M2.5 23.5c0-4.5 4.2-7 9.5-7s9.5 2.5 9.5 7z"/></g></svg> ${PH[st.phase].ic} ${mmss(PM.left())}${st.running ? '' : ' ⏸'}`; floatChip.title = 'Pomodoro con BunnyBuddy'; }
  }
  PM.on(paintFloat);

  /* Arranque: recuperar el estado guardado (si terminó mientras estaba cerrado, se registra) */
  function boot() {
    if (st) return;
    const saved = S.setting('pomo.state', null);
    st = saved && PH[saved.phase] ? { ...fresh(saved.phase), ...saved } : fresh('focus');
    document.body.append(floatChip);
    if (st.running && Date.now() >= st.endsAt) finish(); else emit();
  }
  if (S.ready) boot(); else document.addEventListener('dx-ready', boot, { once: true });
  // por si el evento no existe en esta versión: reintentar hasta que el store esté listo
  (function wait() { if (st) return; if (S.ready) boot(); else setTimeout(wait, 200); })();

  /* ---------------- Sección Pomodoro ---------------- */
  ST.register({ id: 'pomodoro', group: 'productivity', label: 'Pomodoro', icon: '🥕', order: 30, render: el => {
    viewing++; paintFloat();
    const wrap = h('div.st-page.pomo');
    const R = 92, CIRC = 2 * Math.PI * R;
    const ring = h('div.pomo-ringwrap', { html: `<svg class="pomo-ring" viewBox="0 0 220 220"><circle cx="110" cy="110" r="${R}" class="pomo-track"/><circle cx="110" cy="110" r="${R}" class="pomo-prog" stroke-dasharray="${CIRC}" stroke-dashoffset="0" transform="rotate(-90 110 110)"/></svg>` });
    const time = h('div.pomo-time'), phaseLbl = h('div.pomo-phase');
    // BunnyBuddy con su globito
    const bunny = h('div.pomo-bunny'), bubble = h('div.pomo-bubble');
    const carrots = h('div.pomo-carrots');
    let lastMood = null, lastSay = -1;
    const playBtn = h('button.btn.primary.pomo-play', { type: 'button', on: { click: () => PM.toggle() } });
    const tabs = h('div.pomo-tabs');
    const taskSel = h('select.inp', { on: { change: () => PM.setTask(taskSel.value || null) } });
    const subjSel = h('select.inp', { on: { change: () => PM.setSubject(subjSel.value || null) } });
    const today = h('section.st-card.pomo-today');
    const roundLbl = h('div.small.pomo-round');

    function paintSelectors() {
      const tasks = S.all('tasks').filter(t => !t.done).sort((a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999'));
      U.clear(taskSel); taskSel.append(h('option', { value: '' }, '— Sin pendiente —'), ...tasks.map(t => h('option', { value: t.id, selected: st.taskId === t.id }, `${t.title}${t.dueDate ? ` · ${U.fmtDate(t.dueDate)}` : ''}`)));
      U.clear(subjSel); subjSel.append(h('option', { value: '' }, '— Sin materia —'), ...D.subjects().map(s => h('option', { value: s.id, selected: st.subjectId === s.id }, s.name)));
    }
    function paintToday() {
      const t0 = U.today();
      const list = PM.sessions().filter(x => x.date === t0).sort((a, b) => a.start - b.start);
      const mins = list.reduce((a, x) => a + x.minutes, 0), full = list.filter(x => x.completed).length;
      // racha: días seguidos (hasta hoy o ayer) con al menos un bloque
      const days = new Set(PM.sessions().map(x => x.date)); let streak = 0, d = days.has(t0) ? t0 : U.addDays(t0, -1);
      while (days.has(d)) { streak++; d = U.addDays(d, -1); }
      U.clear(today);
      today.append(h('h3', '📊 Hoy'),
        h('div.pomo-kpis', h('div', h('b', String(full)), h('small', full === 1 ? 'pomodoro completo' : 'pomodoros completos')), h('div', h('b', fmtMin(mins)), h('small', 'de enfoque')), h('div', h('b', String(streak)), h('small', streak === 1 ? 'día de racha' : 'días de racha'))),
        list.length ? h('div.st-mini-list', list.slice(-6).reverse().map(x => { const t = x.taskId && S.get('tasks', x.taskId), s = x.subjectId && S.get('folders', x.subjectId);
          return h('div.st-mini.static', h('span', x.completed ? '🥕' : '◔'), h('span', t ? t.title : s ? s.name : 'Estudio libre', h('small', ` · ${new Date(x.start).toTimeString().slice(0, 5)}`)), h('small', `${x.minutes} min${x.completed ? '' : ' (cortado)'}`)); }))
          : h('p.small', 'Todavía no hiciste bloques hoy. ¡Arrancá con uno de 25 minutos!'));
    }
    function paint() {
      const left = PM.left(), total = PM.total(), ph = PH[st.phase];
      wrap.style.setProperty('--pc', ph.c);
      time.textContent = mmss(left);
      phaseLbl.textContent = `${ph.ic} ${ph.label}`;
      ring.querySelector('.pomo-prog').setAttribute('stroke-dashoffset', String(CIRC * (1 - Math.min(1, left / total))));
      playBtn.textContent = st.running ? '⏸ Pausar' : (left < total ? '▶ Seguir' : '▶ Empezar');
      for (const b of tabs.children) b.classList.toggle('on', b.dataset.p === st.phase);
      const every = cfg().every; const inSet = st.round % every;
      roundLbl.textContent = `Bloque ${inSet + 1} de ${every} antes de la pausa larga · ${U.plural(st.round, 'bloque', 'bloques')} completos en esta tanda`;
      // Cara y frase de BunnyBuddy
      const justDone = Date.now() - lastDone < 6000 && st.phase !== 'focus';
      const mood = justDone ? 'done' : st.phase !== 'focus' ? st.phase : st.running ? 'focus' : left < total ? 'pause' : 'ready';
      const face = mood === 'pause' || mood === 'ready' ? 'idle' : mood;
      const n = mood === 'focus' ? Math.floor((total - left) / 120000) : 0;
      if (face !== lastMood) { lastMood = face; bunny.innerHTML = bunnySVG(face); }
      bunny.classList.toggle('run', !!st.running);
      if (mood === 'done') { if (lastSay !== -2) { lastSay = -2; bubble.textContent = '¡Bien ahí! Cada hora de estudio te da monedas 🪙 Ahora descansá un poquito.'; } }
      else { const key = `${mood}:${n}`; if (key !== lastSay) { lastSay = key; bubble.textContent = sayFor(mood, n + (mood === 'focus' ? 0 : st.round)); } }
    }
    function paintCarrots() {
      const t0 = U.today(), n = PM.sessions().filter(x => x.date === t0 && x.completed).length;
      U.clear(carrots);
      carrots.append(h('small', 'Zanahorias de hoy:'));
      if (!n) carrots.append(h('span.pomo-carrot.empty', { title: 'Terminá un bloque de enfoque para ganar una' }, '🥕'));
      for (let i = 0; i < Math.min(n, 12); i++) carrots.append(h('span.pomo-carrot', '🥕'));
      if (n > 12) carrots.append(h('b', `+${n - 12}`));
    }
    for (const [k, p] of Object.entries(PH)) tabs.append(h('button.pomo-tab', { type: 'button', dataset: { p: k }, on: { click: () => PM.setPhase(k) } }, `${p.ic} ${p.label}`));

    function settings() {
      const c = cfg();
      const num = (v, min, max) => h('input.inp', { type: 'number', min: String(min), max: String(max), step: '1', value: String(v) });
      const f = num(c.focus, 5, 120), s = num(c.short, 1, 30), l = num(c.long, 5, 60), e = num(c.every, 2, 8);
      const auto = h('input', { type: 'checkbox', checked: c.autoNext }), snd = h('input', { type: 'checkbox', checked: c.sound }), nt = h('input', { type: 'checkbox', checked: c.notify });
      UI.dialog({ title: 'Ajustes del Pomodoro', icon: '🥕', width: 420,
        body: h('div.form', h('div.row', h('label.fld', h('span', 'Enfoque (min)'), f), h('label.fld', h('span', 'Pausa corta'), s), h('label.fld', h('span', 'Pausa larga'), l)),
          h('label.fld', h('span', 'Pausa larga cada (bloques)'), e),
          h('label.chk', auto, ' Pasar solo al siguiente bloque'), h('label.chk', snd, ' Sonido al terminar'),
          h('label.chk', nt, ' Aviso de Windows cuando la ventana no está a la vista'),
          h('p.small', 'Los avisos de Windows necesitan que el navegador te dé permiso (te lo pregunta al activarlo).')),
        actions: [{ label: 'Cancelar' }, { label: 'Guardar', kind: 'primary', run: async () => {
          const clamp = (x, a, b, d) => { const n = Math.round(Number(x.value)); return Number.isFinite(n) ? Math.min(b, Math.max(a, n)) : d; };
          let notifyOn = nt.checked;
          if (notifyOn && 'Notification' in window && Notification.permission !== 'granted') { try { notifyOn = (await Notification.requestPermission()) === 'granted'; } catch (err) { notifyOn = false; } if (!notifyOn) UI.toast('El navegador no dio permiso para avisos: te aviso solo acá adentro.', 'info'); }
          await PM.saveCfg({ focus: clamp(f, 5, 120, 25), short: clamp(s, 1, 30, 5), long: clamp(l, 5, 60, 15), every: clamp(e, 2, 8, 4), autoNext: auto.checked, sound: snd.checked, notify: notifyOn });
        } }] });
    }

    wrap.append(
      h('div.st-head', h('h2', 'Pomodoro con BunnyBuddy'), h('span.grow'), h('button.btn.sm', { type: 'button', on: { click: settings } }, '⚙ Ajustes')),
      h('div.pomo-grid',
        h('section.st-card.pomo-main', tabs,
          h('div.pomo-scene', bunny, bubble),
          h('div.pomo-dial', ring, h('div.pomo-center', phaseLbl, time)),
          carrots,
          h('div.row.pomo-ctrl', playBtn, h('button.btn', { type: 'button', title: 'Volver a empezar este bloque', on: { click: () => PM.reset() } }, '↺ Reiniciar'), h('button.btn', { type: 'button', title: 'Pasar al siguiente bloque', on: { click: () => PM.skip() } }, '⏭ Saltar')),
          roundLbl,
          h('div.pomo-what', h('label.fld', h('span', '📋 ¿En qué pendiente trabajás?'), taskSel), h('label.fld', h('span', '📚 Materia'), subjSel)),
          h('p.small', 'Los minutos que estudiás quedan registrados en Metas y Rendimiento. Si cortás un bloque después de 1 minuto, se guardan los minutos reales.')),
        today));
    paintSelectors(); paint(); paintToday(); paintCarrots();
    el.append(wrap);
    const off1 = PM.on(() => { paint(); });
    const off2 = S.on(ch => { if (ch.has('tasks') || ch.has('folders')) paintSelectors(); if (ch.has('pomodoro') || ch.has('tasks')) { paintToday(); paintCarrots(); } if (ch.has('settings:pomo.state')) { paintSelectors(); } });
    return () => { off1(); off2(); viewing = Math.max(0, viewing - 1); paintFloat(); };
  } });

  ST.widget({ id: 'pomodoro', order: 5, render: api => {
    if (!st) return null;
    const t0 = U.today(), mins = PM.sessions().filter(x => x.date === t0).reduce((a, x) => a + x.minutes, 0);
    const running = st.running || st.sessionStart;
    return h('section.st-card', h('h3', '🥕 Pomodoro'),
      h('p', running ? `${PH[st.phase].ic} ${PH[st.phase].label}: ${mmss(PM.left())}${st.running ? '' : ' (en pausa)'}` : 'Listo para un bloque de enfoque.'),
      h('p.small', `Hoy: ${fmtMin(mins)} de estudio.`),
      h('div.row', h('button.btn.sm.primary', { type: 'button', on: { click: () => { if (!st.running) PM.start(); api.show('pomodoro'); } } }, st.running ? 'Ver' : '▶ Empezar')));
  } });

  /* =====================================================================
     METAS
     ===================================================================== */
  const GT = {
    minutes: { label: 'Minutos de estudio', ic: '⏱', unit: 'min', auto: true },
    pomodoros: { label: 'Pomodoros completos', ic: '🥕', unit: 'pomodoros', auto: true },
    tasks: { label: 'Pendientes terminados', ic: '✅', unit: 'pendientes', auto: true },
    custom: { label: 'Meta propia (la vas marcando vos)', ic: '⭐', unit: '', auto: false },
  };
  const GP = { week: 'Cada semana', month: 'Cada mes', total: 'Hasta una fecha' };
  const periodOf = (g, ref = U.today()) => {
    if (g.period === 'week') { const a = weekStart(ref); return { from: a, to: U.addDays(a, 6), key: a }; }
    if (g.period === 'month') return { from: monthStart(ref), to: monthEnd(ref), key: ref.slice(0, 7) };
    return { from: isoOf(g.createdAt || Date.now()), to: g.deadline || '9999-12-31', key: 'total' };
  };
  /** Progreso REAL de una meta en un período. */
  function goalValue(g, per = periodOf(g)) {
    const inR = d => d && d >= per.from && d <= per.to;
    const bySubj = x => !g.subjectId || x.subjectId === g.subjectId;
    if (g.type === 'minutes') return PM.sessions().filter(x => inR(x.date) && bySubj(x)).reduce((a, x) => a + x.minutes, 0);
    if (g.type === 'pomodoros') return PM.sessions().filter(x => x.completed && inR(x.date) && bySubj(x)).length;
    if (g.type === 'tasks') return S.all('tasks').filter(t => t.done && t.doneAt && inR(isoOf(t.doneAt)) && (!g.subjectId || (t.tagIds || []).includes(g.subjectId))).length;
    return Number((g.counts || {})[per.key]) || 0;
  }
  const GOALS = (DX.goals = {
    list: () => S.all('goals').sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)),
    value: goalValue, period: periodOf, types: GT,
    async bump(id, n) { const g = S.get('goals', id); if (!g) return; const k = periodOf(g).key; g.counts = g.counts || {}; g.counts[k] = Math.max(0, (Number(g.counts[k]) || 0) + n); g.updatedAt = Date.now(); await S.put('goals', g); },
  });
  function goalStatus(g) {
    const per = periodOf(g), v = goalValue(g, per), target = Math.max(1, Number(g.target) || 1);
    const pct = Math.min(100, Math.round((v / target) * 100));
    const t0 = U.today();
    const totalDays = per.to === '9999-12-31' ? null : U.diffDays(per.from, per.to) + 1;
    const daysLeft = totalDays == null ? null : Math.max(0, U.diffDays(t0, per.to) + 1);
    let msg, tone;
    if (v >= target) { msg = '🎉 ¡Meta cumplida!'; tone = 'ok'; }
    else if (totalDays == null) { msg = `Te faltan ${target - v} ${GT[g.type].unit}`.trim() + '.'; tone = 'mid'; }
    else if (daysLeft === 0) { msg = 'Se terminó el período sin llegar.'; tone = 'late'; }
    else {
      const expected = target * ((totalDays - daysLeft) / totalDays);
      const perDay = (target - v) / daysLeft;
      const unit = GT[g.type].unit || '';
      const pd = g.type === 'minutes' ? fmtMin(Math.ceil(perDay)) : `${Math.ceil(perDay * 10) / 10} ${unit}`.trim();
      if (v >= expected) { msg = `Vas bien 🌿 · Quedan ${U.plural(daysLeft, 'día', 'días')}.`; tone = 'ok'; }
      else { msg = `Vas un poco atrás: ≈ ${pd} por día para llegar (${U.plural(daysLeft, 'día', 'días')}).`; tone = 'late'; }
    }
    return { v, target, pct, msg, tone, per };
  }
  function goalDialog(id) {
    const g = id ? S.get('goals', id) : { type: 'minutes', period: 'week', target: 300, title: '', subjectId: null, deadline: null };
    const title = h('input.inp', { type: 'text', value: g.title || '', placeholder: 'Ej.: Estudiar 5 horas por semana' });
    const type = h('select.inp', Object.entries(GT).map(([k, t]) => h('option', { value: k, selected: g.type === k }, `${t.ic} ${t.label}`)));
    const target = h('input.inp', { type: 'number', min: '1', step: '1', value: String(g.target || 1) });
    const period = h('select.inp', Object.entries(GP).map(([k, l]) => h('option', { value: k, selected: g.period === k }, l)));
    const subj = h('select.inp', h('option', { value: '' }, 'Todas las materias'), D.subjects().map(s => h('option', { value: s.id, selected: g.subjectId === s.id }, s.name)));
    const deadline = h('input.inp', { type: 'date', value: g.deadline || U.addDays(U.today(), 30) });
    const unitLbl = h('span');
    const dlFld = h('label.fld', h('span', 'Fecha límite'), deadline), subjFld = h('label.fld', h('span', 'Materia'), subj);
    const sync = () => { unitLbl.textContent = `Objetivo (${GT[type.value].unit || 'veces'})`; dlFld.hidden = period.value !== 'total'; subjFld.hidden = type.value === 'custom'; };
    type.addEventListener('change', sync); period.addEventListener('change', sync); sync();
    UI.dialog({ title: id ? 'Editar meta' : 'Nueva meta', icon: '🎯', width: 460,
      body: h('div.form', h('label.fld', h('span', 'Nombre'), title), h('label.fld', h('span', 'Qué se cuenta'), type),
        h('div.row', h('label.fld', unitLbl, target), h('label.fld', h('span', 'Período'), period)), subjFld, dlFld,
        h('p.small', 'Minutos y pomodoros salen del Pomodoro; los pendientes, de los que marcás como terminados. Las metas propias las sumás vos con ＋.')),
      actions: [{ label: 'Cancelar' }, { label: id ? 'Guardar' : 'Crear meta', kind: 'primary', run: async () => {
        const n = Math.round(Number(target.value)); if (!(n > 0)) { UI.toast('Poné un objetivo mayor que 0.', 'error'); return false; }
        const auto = `${GT[type.value].ic} ${n} ${GT[type.value].unit || 'veces'} ${period.value === 'week' ? 'por semana' : period.value === 'month' ? 'por mes' : 'en total'}`;
        const rec = { ...g, id: g.id || U.uid('goal'), title: title.value.trim() || auto, type: type.value, target: n, period: period.value, subjectId: type.value === 'custom' ? null : (subj.value || null), deadline: period.value === 'total' ? (deadline.value || null) : null, createdAt: g.createdAt || Date.now(), updatedAt: Date.now() };
        await S.put('goals', rec); if (!id) ST.bump('goals');
      } }] });
  }
  /** Puntitos de las últimas 4 semanas/meses (cumplida o no), calculados con datos reales. */
  function history(g) {
    if (g.period === 'total' || g.type === 'custom') return null;
    const out = [];
    for (let i = 4; i >= 1; i--) {
      const ref = g.period === 'week' ? U.addDays(weekStart(U.today()), -7 * i) : (() => { const [y, m] = U.today().split('-').map(Number); return U.toISO(new Date(y, m - 1 - i, 1)); })();
      const per = periodOf(g, ref);
      if (per.to < isoOf(g.createdAt || 0) && g.type !== 'minutes' && g.type !== 'pomodoros' && g.type !== 'tasks') continue;
      const v = goalValue(g, per);
      out.push(h('i.goal-dot', { class: `goal-dot${v >= g.target ? ' hit' : ''}`, title: `${g.period === 'week' ? `Semana del ${U.fmtDate(per.from)}` : per.key}: ${g.type === 'minutes' ? fmtMin(v) : v} de ${g.target}` }));
    }
    return h('div.goal-hist', h('small', 'Antes:'), out);
  }
  ST.register({ id: 'goals', group: 'productivity', label: 'Metas', icon: '🎯', order: 31, render: el => {
    const wrap = h('div.st-page');
    const paint = () => {
      U.clear(wrap);
      const list = GOALS.list();
      wrap.append(h('div.st-head', h('h2', '🎯 Metas'), h('span.grow'), h('button.btn.primary', { type: 'button', on: { click: () => goalDialog(null) } }, '＋ Meta nueva')));
      if (!list.length) {
        wrap.append(h('div.st-empty', h('div.st-empty-ic', '🎯'), h('b', 'Todavía no tenés metas.'), h('span', 'Por ejemplo: «5 horas de estudio por semana», «terminar 3 pendientes por semana» o «leer 4 capítulos este mes».'),
          h('div.row', h('button.btn.sm', { type: 'button', on: { click: () => S.put('goals', { id: U.uid('goal'), title: '⏱ 5 horas de estudio por semana', type: 'minutes', target: 300, period: 'week', createdAt: Date.now() }) } }, '＋ 5 h por semana'),
            h('button.btn.sm', { type: 'button', on: { click: () => S.put('goals', { id: U.uid('goal'), title: '✅ 3 pendientes terminados por semana', type: 'tasks', target: 3, period: 'week', createdAt: Date.now() }) } }, '＋ 3 pendientes por semana'))));
        return;
      }
      const grid = h('div.goal-grid');
      for (const g of list) {
        const s = goalStatus(g), subj = g.subjectId && S.get('folders', g.subjectId), T = GT[g.type] || GT.custom;
        const val = g.type === 'minutes' ? `${fmtMin(s.v)} de ${fmtMin(s.target)}` : `${s.v} de ${s.target}${T.unit ? ` ${T.unit}` : ''}`;
        grid.append(h('section.st-card.goal', { class: `st-card goal tone-${s.tone}`, style: { '--gc': subj ? D.folderColor(subj) : '#b49be0' } },
          h('div.goal-h', h('b', g.title), h('span.grow'),
            h('button.ibtn.sm', { type: 'button', title: 'Más opciones', on: { click: e => { const r = e.currentTarget.getBoundingClientRect(); UI.menu(r.left, r.bottom, [
              { icon: '✎', label: 'Editar', run: () => goalDialog(g.id) },
              { icon: '🗑', label: 'Eliminar', danger: true, run: async () => { if (await UI.confirm({ title: 'Eliminar meta', icon: '🗑', danger: true, okLabel: 'Eliminar', message: `¿Eliminar «${g.title}»?` })) await S.del('goals', g.id); } }]); } } }, '⋯')),
          h('small.goal-meta', `${GP[g.period]}${g.period === 'total' && g.deadline ? ` (${U.fmtDate(g.deadline)})` : ''}${subj ? ` · 📚 ${subj.name}` : ''}`),
          h('div.goal-bar', { role: 'progressbar', 'aria-valuenow': String(s.pct), 'aria-valuemin': '0', 'aria-valuemax': '100', title: `${s.pct}%` }, h('i', { style: { width: `${s.pct}%` } })),
          h('div.goal-row', h('b', val), h('span.grow'), h('span.goal-pct', `${s.pct}%`)),
          h('p.small.goal-msg', s.msg),
          !T.auto ? h('div.row', h('button.btn.sm', { type: 'button', on: { click: () => GOALS.bump(g.id, -1) } }, '－'), h('button.btn.sm.primary', { type: 'button', on: { click: () => GOALS.bump(g.id, 1) } }, '＋ 1')) : null,
          history(g)));
      }
      wrap.append(grid, h('p.small', '💡 El progreso se calcula solo con lo que registrás: los bloques del Pomodoro y los pendientes que marcás como terminados (desde que existe esta función).'));
    };
    paint(); el.append(wrap);
    return S.on(ch => { if (['goals', 'pomodoro', 'tasks', 'folders'].some(s => ch.has(s))) paint(); });
  } });
  ST.widget({ id: 'goals', order: 6, render: api => {
    const list = GOALS.list().slice(0, 3);
    return h('section.st-card', h('h3', '🎯 Metas'),
      list.length ? h('div.st-mini-list', list.map(g => { const s = goalStatus(g); return h('button.st-mini', { type: 'button', on: { click: () => api.show('goals') } }, h('span', s.v >= s.target ? '🎉' : '🎯'), h('span', g.title, h('span.goal-bar.sm', h('i', { style: { width: `${s.pct}%` } }))), h('small', `${s.pct}%`)); }))
        : h('p.small', 'Poné una meta semanal y mirá cómo avanzás.'),
      h('div.row', h('button.btn.sm', { type: 'button', on: { click: () => api.show('goals') } }, list.length ? 'Ver metas' : '＋ Crear una meta')));
  } });

  /* =====================================================================
     RENDIMIENTO
     ===================================================================== */
  /** Datos de rendimiento de un rango de días (solo datos reales). */
  function perfData(days) {
    const t0 = U.today(), from = U.addDays(t0, -(days - 1));
    const inR = d => d >= from && d <= t0;
    const sess = PM.sessions().filter(x => inR(x.date));
    const tasks = S.all('tasks');
    const doneIn = tasks.filter(t => t.done && t.doneAt && inR(isoOf(t.doneAt)));
    const withDue = doneIn.filter(t => t.dueDate);
    const onTime = withDue.filter(t => isoOf(t.doneAt) <= t.dueDate).length;
    const late = tasks.filter(t => !t.done && t.dueDate && t.dueDate < t0);
    const perDay = [];
    for (let i = 0; i < days; i++) { const d = U.addDays(from, i); perDay.push({ d, min: sess.filter(x => x.date === d).reduce((a, x) => a + x.minutes, 0) }); }
    // por materia
    const subjects = D.subjects();
    const rows = subjects.map(s => {
      const ts = tasks.filter(t => (t.tagIds || []).includes(s.id));
      return { s, done: ts.filter(t => t.done).length, pending: ts.filter(t => !t.done && !(t.dueDate && t.dueDate < t0)).length, late: ts.filter(t => !t.done && t.dueDate && t.dueDate < t0).length, min: sess.filter(x => x.subjectId === s.id).reduce((a, x) => a + x.minutes, 0) };
    }).filter(r => r.done + r.pending + r.late + r.min > 0);
    const prevFrom = U.addDays(from, -days), prevMin = PM.sessions().filter(x => x.date >= prevFrom && x.date < from).reduce((a, x) => a + x.minutes, 0);
    return { from, to: t0, days, sess, minutes: sess.reduce((a, x) => a + x.minutes, 0), poms: sess.filter(x => x.completed).length, doneIn, withDue, onTime, late, perDay, rows, prevMin, oldDone: tasks.filter(t => t.done && !t.doneAt).length };
  }
  DX.performance = { data: perfData };
  function insights(p) {
    const out = [];
    if (p.prevMin || p.minutes) {
      if (!p.prevMin) out.push(`📈 Estudiaste ${fmtMin(p.minutes)} en este período (el anterior no tiene registros).`);
      else { const ch = Math.round(((p.minutes - p.prevMin) / p.prevMin) * 100); out.push(ch >= 0 ? `📈 Estudiaste ${ch}% más que en los ${p.days} días anteriores (${fmtMin(p.prevMin)} → ${fmtMin(p.minutes)}).` : `📉 Estudiaste ${-ch}% menos que en los ${p.days} días anteriores (${fmtMin(p.prevMin)} → ${fmtMin(p.minutes)}).`); }
    }
    const byDow = Array(7).fill(0); for (const x of p.sess) byDow[dowMon(x.date)] += x.minutes;
    const best = byDow.indexOf(Math.max(...byDow)); if (byDow[best] > 0) out.push(`🗓 El día que más estudiás es el ${D.WEEKDAYS[(best + 1) % 7]}.`);
    const worst = [...p.rows].sort((a, b) => b.late - a.late)[0];
    if (worst && worst.late) out.push(`⚠ La materia con más atrasos es ${worst.s.name} (${U.plural(worst.late, 'pendiente vencido', 'pendientes vencidos')}).`);
    const noStudy = p.rows.filter(r => (r.pending + r.late) > 0 && r.min === 0);
    if (noStudy.length && p.minutes) out.push(`💡 Tenés pendientes de ${noStudy.slice(0, 3).map(r => r.s.name).join(', ')} pero no registraste estudio de ${noStudy.length === 1 ? 'esa materia' : 'esas materias'} en el Pomodoro.`);
    if (p.withDue.length >= 3) { const r = Math.round((p.onTime / p.withDue.length) * 100); out.push(r >= 80 ? `✅ Entregás a tiempo el ${r}% de tus pendientes. ¡Muy bien!` : `⏰ Entregaste a tiempo el ${r}%: probá empezar antes con «Plan de estudio» de BunnyBuddy.`); }
    if (!out.length) out.push('🌱 Todavía hay pocos datos. Usá el Pomodoro y marcá tus pendientes como terminados: acá vas a ver cómo te va.');
    return out;
  }
  ST.register({ id: 'performance', group: 'productivity', label: 'Rendimiento', icon: '📈', order: 32, render: el => {
    let days = Number(S.setting('perf.days', 30)) || 30;
    const wrap = h('div.st-page.perf');
    const paint = () => {
      U.clear(wrap);
      const p = perfData(days);
      const rate = p.withDue.length ? Math.round((p.onTime / p.withDue.length) * 100) : null;
      wrap.append(h('div.st-head', h('h2', '📈 Rendimiento'), h('span.grow'),
        h('div.seg', [7, 30, 90].map(n => h('button.seg-b', { type: 'button', class: n === days ? 'seg-b on' : 'seg-b', on: { click: () => { days = n; S.setSetting('perf.days', n); paint(); } } }, n === 7 ? '7 días' : n === 30 ? '30 días' : '90 días')))));
      // Tarjetas con números
      const kpi = (ic, val, lbl, sub) => h('div.perf-kpi', h('span.perf-kpi-ic', ic), h('b', val), h('span', lbl), sub ? h('small', sub) : null);
      wrap.append(h('div.perf-kpis',
        kpi('⏱', fmtMin(p.minutes), 'de estudio', `${U.plural(p.poms, 'pomodoro completo', 'pomodoros completos')}`),
        kpi('✅', String(p.doneIn.length), p.doneIn.length === 1 ? 'pendiente terminado' : 'pendientes terminados', `en ${p.days} días`),
        kpi('🎯', rate == null ? '—' : `${rate}%`, 'entregados a tiempo', rate == null ? 'todavía sin datos' : `${p.onTime} de ${p.withDue.length} con fecha`),
        kpi('⚠', String(p.late.length), p.late.length === 1 ? 'pendiente vencido' : 'pendientes vencidos', 'sin terminar, ahora')));
      // Gráfico 1: minutos por día (una sola serie)
      const pts = days <= 30 ? p.perDay : (() => { const wk = []; for (let i = 0; i < p.perDay.length; i += 7) { const ch = p.perDay.slice(i, i + 7); wk.push({ d: ch[0].d, to: ch[ch.length - 1].d, min: ch.reduce((a, x) => a + x.min, 0) }); } return wk; })();
      const max = Math.max(30, ...pts.map(x => x.min));
      const nice = max <= 60 ? 60 : max <= 120 ? 120 : max <= 240 ? 240 : Math.ceil(max / 120) * 120;
      const bars = h('div.perf-bars', { role: 'img', 'aria-label': `Minutos de estudio por ${days <= 30 ? 'día' : 'semana'}` },
        pts.map((x, i) => {
          const lbl = days <= 30 ? (days === 7 || i % 3 === 0 || i === pts.length - 1 ? `${WD_SHORT[dowMon(x.d)]} ${Number(x.d.slice(8))}` : '') : U.fmtDate(x.d);
          const tip = days <= 30 ? `${U.fmtDate(x.d, true)}: ${fmtMin(x.min)}` : `Semana del ${U.fmtDate(x.d)} al ${U.fmtDate(x.to)}: ${fmtMin(x.min)}`;
          return h('div.perf-col', { title: tip, tabindex: '0', 'aria-label': tip }, h('div.perf-bar', { style: { height: `${(x.min / nice) * 100}%` }, class: x.min ? 'perf-bar' : 'perf-bar zero' }), h('small', lbl));
        }));
      wrap.append(h('section.st-card.perf-card', h('h3', `⏱ Minutos de estudio por ${days <= 30 ? 'día' : 'semana'}`),
        h('div.perf-chart', h('div.perf-axis', h('small', fmtMin(nice)), h('small', fmtMin(nice / 2)), h('small', '0')), h('div.perf-plot', h('i.perf-grid.g1'), h('i.perf-grid.g2'), bars)),
        p.minutes ? null : h('p.small', 'Sin bloques de Pomodoro en este período: cuando estudies con el Pomodoro, aparecen acá.')));
      // Gráfico 2: por materia (terminados / por hacer / vencidos)
      if (p.rows.length) {
        const mx = Math.max(...p.rows.map(r => r.done + r.pending + r.late));
        const legend = h('div.perf-legend', h('span', h('i.sw.done'), '✓ Terminados'), h('span', h('i.sw.pend'), '○ Por hacer'), h('span', h('i.sw.late'), '⚠ Vencidos'));
        const rowsEl = h('div.perf-subjs', p.rows.sort((a, b) => (b.late - a.late) || (b.done + b.pending - a.done - a.pending)).map(r => {
          const tot = r.done + r.pending + r.late;
          const seg = (cls, n, lbl) => n ? h(`i.${cls}`, { style: { width: `${(n / mx) * 100}%` }, title: `${r.s.name}: ${n} ${lbl}` }) : null;
          return h('div.perf-srow', h('span.perf-sname', h('i.dot', { style: { background: D.folderColor(r.s) } }), r.s.name),
            h('div.perf-stack', seg('done', r.done, r.done === 1 ? 'terminado' : 'terminados'), seg('pend', r.pending, 'por hacer'), seg('late', r.late, r.late === 1 ? 'vencido' : 'vencidos')),
            h('small.perf-sval', `${r.done}/${tot}${r.min ? ` · ${fmtMin(r.min)}` : ''}`));
        }));
        const table = h('details.perf-table', h('summary', 'Ver como tabla'),
          h('table', h('thead', h('tr', ['Materia', 'Terminados', 'Por hacer', 'Vencidos', `Estudio (${days} días)`].map(x => h('th', x)))),
            h('tbody', p.rows.map(r => h('tr', h('td', r.s.name), h('td', String(r.done)), h('td', String(r.pending)), h('td', String(r.late)), h('td', fmtMin(r.min)))))));
        wrap.append(h('section.st-card.perf-card', h('h3', '📚 Pendientes por materia'), legend, rowsEl, table));
      }
      wrap.append(h('section.st-card.perf-card', h('h3', '🔎 Lo que veo'), h('ul.perf-ins', insights(p).map(x => h('li', x)))),
        h('p.small', `Todo sale de lo que registrás en este dispositivo: bloques del Pomodoro y pendientes terminados. No hay notas ni calificaciones inventadas.${p.oldDone ? ` ${U.plural(p.oldDone, 'pendiente terminado', 'pendientes terminados')} de antes no ${p.oldDone === 1 ? 'tiene' : 'tienen'} registrada la fecha en que se terminó, así que no entra${p.oldDone === 1 ? '' : 'n'} en «a tiempo».` : ''}`));
    };
    paint(); el.append(wrap);
    return S.on(ch => { if (['pomodoro', 'tasks', 'folders'].some(s => ch.has(s))) paint(); });
  } });
})();
