/* =====================================================================
   🎓 Materias aprobadas + widgets del escritorio
   - Panel «Materias aprobadas»: cada materia (las carpetas marcadas como materia)
     con un switch Aprobado / Desaprobado por cuatrimestre (o por bimestre).
     La primera vez pregunta si cursás por cuatrimestre o por bimestre.
   - Widgets en el escritorio (detrás de las ventanas, como las notas):
       · «Materias aprobadas»
       · «Tareas pendientes» (cuántas te faltan)
     Se mueven arrastrando la barra, se sacan con la × y se vuelven a poner con
     clic derecho en el escritorio (o desde Spacebook / Pendientes).
   ===================================================================== */
(function () {
  'use strict';
  const DX = window.DX, U = DX.util, h = U.h, S = DX.store;
  const D = () => DX.data, UI = () => DX.ui;

  /* ---------------- Datos ---------------- */
  const MODES = {
    cuatri: { label: 'Cuatrimestral', periods: ['1.er cuatrimestre', '2.º cuatrimestre'], short: ['1.º C', '2.º C'] },
    bim: { label: 'Bimestral', periods: ['1.er bimestre', '2.º bimestre', '3.er bimestre', '4.º bimestre'], short: ['1.º B', '2.º B', '3.º B', '4.º B'] },
  };
  const mode = () => S.setting('gradesMode', null);
  const modeDef = () => MODES[mode()] || MODES.cuatri;
  const grades = () => S.setting('grades', {}) || {};
  /** Materias: las carpetas marcadas como materia (si no hay, las carpetas principales). */
  function subjects() {
    const subs = D().subjects();
    if (subs.length) return subs;
    return S.all('folders').filter(f => !f.parentId).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }
  const statesOf = id => { const g = grades()[id]; return Array.isArray(g) ? g : []; };
  /** Aprobada = todos los períodos aprobados. */
  const passed = id => { const st = statesOf(id), n = modeDef().periods.length; for (let i = 0; i < n; i++) if (st[i] !== 'ap') return false; return true; };
  const failedAny = id => statesOf(id).slice(0, modeDef().periods.length).includes('des');
  function summary() { const subs = subjects(); const ok = subs.filter(f => passed(f.id)).length; return { total: subs.length, ok, pct: subs.length ? Math.round(ok / subs.length * 100) : 0 }; }
  async function setState(id, i, v) {
    const all = { ...grades() }; const st = [...(Array.isArray(all[id]) ? all[id] : [])];
    st[i] = v; all[id] = st; await S.setSetting('grades', all);
  }

  /* ---------------- ¿Cuatrimestral o bimestral? ---------------- */
  function askMode() {
    return new Promise(res => {
      UI().dialog({ title: 'Materias aprobadas', icon: '🎓', width: 440,
        body: h('div', h('p.dlg-msg', '¿Cómo se divide tu año?'), h('p.small', 'Lo podés cambiar después desde el mismo panel.')),
        actions: [{ label: 'Cancelar', run: () => res(null) },
          { label: '📅 Bimestral (4)', kind: 'blue', run: async () => { await S.setSetting('gradesMode', 'bim'); res('bim'); } },
          { label: '📆 Cuatrimestral (2)', kind: 'primary', run: async () => { await S.setSetting('gradesMode', 'cuatri'); res('cuatri'); } }] });
    });
  }

  /* ---------------- Panel ---------------- */
  function sw(id, i) {
    const v = statesOf(id)[i] || null;
    const lbl = v === 'ap' ? 'Aprobado' : v === 'des' ? 'Desaprobado' : 'Sin nota';
    return h('button.gr-sw', { type: 'button', dataset: { v: v || 'none', k: `${id}_${i}` }, title: `${modeDef().periods[i]}: ${lbl} · tocá para cambiar`, 'aria-pressed': String(v === 'ap'),
      on: { click: () => setState(id, i, v === 'ap' ? 'des' : 'ap'), contextmenu: e => { e.preventDefault(); setState(id, i, null); } } },
      h('i.gr-knob'), h('span.gr-lbl', lbl));
  }
  async function openPanel() {
    if (!mode() && !(await askMode())) return;
    const body = h('div.gr-panel');
    function paint() {
      // Guardar el scroll del diálogo (y de cualquier contenedor padre) para que al repintar no salte arriba
      const keep = [];
      for (let n = body; n && n !== document.documentElement; n = n.parentElement) if (n.scrollTop) keep.push([n, n.scrollTop]);
      const oldTbl = body.querySelector('.gr-table'), tblTop = oldTbl ? oldTbl.scrollTop : 0;
      const af = document.activeElement, afKey = af && body.contains(af) ? af.dataset.k : null;
      body.style.minHeight = body.offsetHeight ? `${body.offsetHeight}px` : '';
      try { paintInner(); } finally {
        body.style.minHeight = '';
        for (const [n, t] of keep) n.scrollTop = t;
        const tbl = body.querySelector('.gr-table'); if (tbl && tblTop) tbl.scrollTop = tblTop;
        if (afKey) { const el = body.querySelector(`[data-k="${afKey}"]`); if (el) el.focus({ preventScroll: true }); }
      }
    }
    function paintInner() {
      U.clear(body);
      const md = modeDef(), subs = subjects(), sm = summary();
      const seg = h('div.gr-mode', Object.entries(MODES).map(([k, m]) => h('button', { type: 'button', class: mode() === k ? 'on' : '', on: { click: () => S.setSetting('gradesMode', k) } }, m.label)));
      body.append(
        h('div.gr-head', seg, h('span.grow'),
          h('b.gr-count', `${sm.ok} de ${sm.total} ${sm.total === 1 ? 'materia aprobada' : 'materias aprobadas'}`),
          h('button.btn.sm.blue', { type: 'button', title: 'Un cuadrito en el escritorio con tus materias aprobadas (lo podés sacar cuando quieras)', on: { click: () => toggle('grades') } },
            isOn('grades') ? '✕ Sacar del escritorio' : '📌 Widget en el escritorio')),
        h('div.gr-bar', h('i', { style: { width: `${sm.pct}%` } })));
      if (!subs.length) { body.append(h('p.small', 'Todavía no tenés materias. En Spacebook creá una con «＋ Nuevo → Materia», o marcá una carpeta como materia (clic derecho).')); return; }
      body.append(h('div.gr-table', { style: { '--np': String(md.periods.length) } },
        h('div.gr-row.gr-th', h('span', 'Materia'), ...md.periods.map(p => h('span', p)), h('span', 'Final')),
        ...subs.map(f => h('div.gr-row', { class: `gr-row${passed(f.id) ? ' ok' : failedAny(f.id) ? ' bad' : ''}` },
          h('span.gr-name', { style: { '--fc': D().folderColor(f) } }, h('i'), f.name),
          ...md.periods.map((_, i) => sw(f.id, i)),
          h('span.gr-final', passed(f.id) ? '✅ Aprobada' : failedAny(f.id) ? '⚠ Debe' : '…')))),
        h('p.small', 'Tocá el switch para pasar de Aprobado a Desaprobado. Clic derecho: volver a «Sin nota».'));
    }
    paint();
    const off = S.on(ch => { if (['settings:grades', 'settings:gradesMode', 'folders', `settings:${WKEY}`].some(k => ch.has(k)) && body.isConnected) paint(); });
    UI().dialog({ title: 'Materias aprobadas', icon: '🎓', width: 680, body,
      actions: [{ label: 'Listo', kind: 'primary' }], onClose: () => { if (typeof off === 'function') off(); } });
  }

  /* ---------------- Widgets del escritorio ---------------- */
  const WKEY = 'deskWidgets';
  const wcfg = () => S.setting(WKEY, {}) || {};
  const isOn = k => !!(wcfg()[k] && wcfg()[k].on);
  async function setW(k, p) { const all = { ...wcfg() }; all[k] = { ...(all[k] || {}), ...p }; await S.setSetting(WKEY, all); }
  function toggle(k, on) {
    const v = on == null ? !isOn(k) : on;
    setW(k, { on: v });
    UI().toast(v ? '📌 Widget en el escritorio. Lo movés arrastrando su barra.' : 'Saqué el widget. Lo volvés a poner con clic derecho en el escritorio.', 'info');
  }
  const DEFS = {
    tasks: { title: '📋 Pendientes', w: 320, pos: L => ({ x: L.clientWidth - 340, y: 24 }), open: () => DX.wm.open('tasks'), paint: paintTasks },
    grades: { title: '🎓 Materias', w: 320, pos: L => ({ x: L.clientWidth - 340, y: 230 }), open: openPanel, paint: paintGrades },
  };
  const daysTo = iso => { if (!iso) return null; const d = new Date(`${iso}T00:00:00`), t = new Date(); t.setHours(0, 0, 0, 0); return Math.round((d - t) / 864e5); };
  /** Anillo de progreso con el número grande en el medio. */
  function ring(pct, big, small, c1, c2) {
    const R = 30, C = 2 * Math.PI * R, id = U.uid('rg');
    const svg = `<svg viewBox="0 0 76 76" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs>` +
      `<circle cx="38" cy="38" r="${R}" fill="none" stroke="rgba(255,255,255,.75)" stroke-width="9"/>` +
      `<circle cx="38" cy="38" r="${R}" fill="none" stroke="rgba(0,0,0,.07)" stroke-width="9"/>` +
      `<circle cx="38" cy="38" r="${R}" fill="none" stroke="url(#${id})" stroke-width="9" stroke-linecap="round" stroke-dasharray="${(C * Math.max(0, Math.min(100, pct)) / 100).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 38 38)"/>` +
      `<circle cx="38" cy="38" r="24" fill="url(#${id})" opacity=".12"/></svg>`;
    return h('div.wg-ring', h('div.wg-ring-svg', { html: svg }), h('div.wg-ring-c', h('b', big), small ? h('small', small) : null));
  }
  const due = t => (D().computeDue ? D().computeDue(t) : null) || t.dueDate || null;
  function paintTasks(b) {
    const all = S.all('tasks'), pend = all.filter(t => !t.done), done = all.length - pend.length;
    const withDue = pend.map(t => ({ t, d: daysTo(due(t)) })).filter(x => x.d != null).sort((a, b) => a.d - b.d);
    const late = withDue.filter(x => x.d < 0).length, soon = withDue.filter(x => x.d >= 0 && x.d < 4).length;
    const next = withDue.find(x => x.d >= 0);
    const pct = all.length ? Math.round(done / all.length * 100) : 100;
    b.append(
      h('div.wg-main', ring(pct, String(pend.length), pend.length === 1 ? 'falta' : 'faltan', '#ffc2db', '#f27aa8'),
        h('div.wg-side',
          h('div.wg-kicker', pend.length ? (pend.length === 1 ? 'tarea pendiente' : 'tareas pendientes') : '¡Todo al día! 🎉'),
          h('div.wg-sub', `✔ ${done} de ${all.length} terminadas · ${pct}%`),
          ...[late ? h('span.wg-pill.bad', `⚠ ${late} ${late === 1 ? 'vencida' : 'vencidas'}`) : null,
            soon ? h('span.wg-pill.warn', `⏰ ${soon} en menos de 4 días`) : null].filter(Boolean))),
      ...(next ? [h('div.wg-next', { title: next.t.title }, h('span.wg-next-k', next.d === 0 ? 'HOY' : next.d === 1 ? 'MAÑANA' : `${next.d} DÍAS`), h('span.wg-next-t', next.t.title || 'Sin título'))] : []));
  }
  function paintGrades(b) {
    if (!mode()) { b.append(h('div.wg-empty', '🎓 Tocá para elegir cuatrimestral o bimestral y marcar tus materias.')); return; }
    const sm = summary(), md = modeDef();
    b.append(h('div.wg-main', ring(sm.pct, `${sm.ok}/${sm.total}`, null, '#bdf5a0', '#5cc23a'),
      h('div.wg-side', h('div.wg-kicker', sm.ok === sm.total && sm.total ? `¡${sm.ok}/${sm.total} aprobadas! 🎉` : `${sm.ok}/${sm.total} ${sm.total === 1 ? 'materia aprobada' : 'materias aprobadas'}`), h('div.wg-sub', `${md.label} · ${sm.pct}%`))));
    const list = h('div.wg-grades');
    for (const f of subjects()) {
      const st = statesOf(f.id);
      list.append(h('div.wg-gr', { class: `wg-gr${passed(f.id) ? ' ok' : failedAny(f.id) ? ' bad' : ''}`, style: { '--fc': D().folderColor(f) } }, h('i'), h('span.wg-gr-n', { dataset: { fid: f.id }, title: `Ver los pendientes de ${f.name}` }, f.name),
        h('span.wg-gr-p', md.periods.map((p, i) => h('em', { title: `${p}: ${st[i] === 'ap' ? 'Aprobado' : st[i] === 'des' ? 'Desaprobado' : 'Sin nota'}`, dataset: { v: st[i] || 'none' } }, st[i] === 'ap' ? '✓' : st[i] === 'des' ? '✗' : '')))));
    }
    if (list.children.length) b.append(list);
    // Se ven TODAS las materias sin scroll: con muchas, el widget del escritorio se ensancha y van en 2 columnas
    const many = list.children.length > 8;
    list.classList.toggle('wg-many', many);
    const w = b.closest('.dx-widget');
    if (w && !w.classList.contains('wg-inline')) w.style.width = `${many ? 430 : DEFS.grades.w}px`;
  }

  /** Tocar el nombre de una materia abre Pendientes filtrado en esa materia. */
  const openSubject = id => DX.wm.open('tasks', { subject: id });
  let layer = null; const wEls = new Map();
  const Z_MIN = 0.7, Z_MAX = 1.4;
  const clampZ = z => Math.round(Math.max(Z_MIN, Math.min(Z_MAX, z || 1)) * 100) / 100;
  const scaleOf = k => clampZ((wcfg()[k] || {}).s);
  /* ---------- Piel «reproductor»: carcasa cromada, orbe brillante y pantalla LCD ---------- */
  const SKINS = [['celeste', 'Celeste'], ['rosa', 'Rosa'], ['verde', 'Verde']];
  const skinOf = k => { const s = (wcfg()[k] || {}).skin; return SKINS.some(x => x[0] === s) ? s : 'celeste'; };
  /** Números de display digital (7 segmentos), con los segmentos apagados tenues como un LCD de verdad. */
  const SEG = { 0: 'abcdef', 1: 'bc', 2: 'abdeg', 3: 'abcdg', 4: 'bcfg', 5: 'acdfg', 6: 'acdefg', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg', '-': 'g', ' ': '' };
  function seg7(str) {
    const t = 3.6, Hs = (cy) => `3.2,${cy} ${3.2 + t / 2},${cy - t / 2} ${16.8 - t / 2},${cy - t / 2} 16.8,${cy} ${16.8 - t / 2},${cy + t / 2} ${3.2 + t / 2},${cy + t / 2}`;
    const Vs = (cx, y1, y2) => `${cx},${y1} ${cx + t / 2},${y1 + t / 2} ${cx + t / 2},${y2 - t / 2} ${cx},${y2} ${cx - t / 2},${y2 - t / 2} ${cx - t / 2},${y1 + t / 2}`;
    const P = { a: Hs(2.4), g: Hs(18), d: Hs(33.6), f: Vs(2, 3.4, 17.4), b: Vs(18, 3.4, 17.4), e: Vs(2, 18.6, 32.6), c: Vs(18, 18.6, 32.6) };
    let x = 0, out = '';
    for (const ch of String(str)) {
      if (ch === '/') { out += `<polygon class="on" points="${x + 13},2 ${x + 16},2 ${x + 5},34 ${x + 2},34"/>`; x += 18; continue; }
      if (ch === '%') { out += `<g class="on" transform="translate(${x},0)"><circle cx="5" cy="9" r="3.4"/><circle cx="15" cy="27" r="3.4"/><polygon points="14,4 17,4 6,32 3,32"/></g>`; x += 22; continue; }
      const on = SEG[ch] != null ? SEG[ch] : '';
      out += `<g transform="translate(${x},0)">${Object.keys(P).map(s => `<polygon class="${on.includes(s) ? 'on' : 'off'}" points="${P[s]}"/>`).join('')}</g>`;
      x += 24;
    }
    const n = String(str).length;
    return h('span.xw-digits', { style: { '--dh': `${n <= 2 ? 42 : n === 3 ? 34 : 28}px` }, html: `<svg viewBox="-2 -1 ${x + 6} 38" aria-hidden="true"><g transform="skewX(-7) translate(3,0)">${out}</g></svg>` });
  }
  /** Contenido LCD de «Pendientes»: devuelve el % para la barrita. */
  function lcdTasks(scr, info) {
    const all = S.all('tasks'), pend = all.filter(t => !t.done), done = all.length - pend.length;
    const withDue = pend.map(t => ({ t, d: daysTo(due(t)) })).filter(x => x.d != null).sort((a, b) => a.d - b.d);
    const late = withDue.filter(x => x.d < 0).length, soon = withDue.filter(x => x.d >= 0 && x.d < 4).length;
    const next = withDue.find(x => x.d >= 0);
    scr.append(h('div.xw-lcd-row', seg7(String(Math.min(999, pend.length))),
      h('div.xw-lcd-side', h('b', pend.length ? (pend.length === 1 ? 'FALTA' : 'FALTAN') : '¡AL DÍA!'), h('span', `✔ ${done}/${all.length} hechas`))));
    if (next) info.append(h('div.xw-info', { title: next.t.title }, h('em', next.d === 0 ? 'HOY' : next.d === 1 ? 'MAÑANA' : `${next.d} DÍAS`), h('span', next.t.title || 'Sin título')));
    if (late || soon) info.append(h('div.xw-tags', late ? h('span.bad', `⚠ ${late} ${late === 1 ? 'vencida' : 'vencidas'}`) : null, soon ? h('span.warn', `⏰ ${soon} en < 4 días`) : null));
    return all.length ? Math.round(done / all.length * 100) : 100;
  }
  /** Contenido LCD de «Materias». */
  function lcdGrades(scr, info, el) {
    if (!mode()) { scr.append(h('div.xw-lcd-msg', 'Tocá para elegir cuatrimestral o bimestral')); return 0; }
    const sm = summary(), md = modeDef();
    scr.append(h('div.xw-lcd-row', seg7(`${sm.ok}/${sm.total}`),
      h('div.xw-lcd-side', h('b', sm.ok === sm.total && sm.total ? '¡TODAS!' : 'APROBADAS'), h('span', `${md.label} · ${sm.pct}%`))));
    const list = h('div.xw-grades');
    for (const f of subjects()) {
      const st = statesOf(f.id);
      list.append(h('div.xw-gr', { class: `xw-gr${passed(f.id) ? ' ok' : failedAny(f.id) ? ' bad' : ''}`, style: { '--fc': D().folderColor(f) } }, h('i'),
        h('span.xw-gr-n', { dataset: { fid: f.id }, title: `Ver los pendientes de ${f.name}` }, f.name),
        h('span.xw-gr-p', md.periods.map((p, i) => h('em', { title: `${p}: ${st[i] === 'ap' ? 'Aprobado' : st[i] === 'des' ? 'Desaprobado' : 'Sin nota'}`, dataset: { v: st[i] || 'none' } }, st[i] === 'ap' ? '✓' : st[i] === 'des' ? '✗' : '')))));
    }
    const many = list.children.length > 8;
    list.classList.toggle('many', many);
    if (list.children.length) info.append(list);
    el.style.width = `${many ? 460 : DEFS.grades.w}px`;
    return sm.pct;
  }
  const LCD = { tasks: lcdTasks, grades: lcdGrades };
  const LABEL = { tasks: 'PENDIENTES', grades: 'MATERIAS' };
  const ICON = { tasks: '📋', grades: '🎓' };

  /** La carcasa cromada se recorta donde está la pantalla, así la pantalla translúcida deja ver el escritorio (borroso). */
  function cutHole(el) {
    const shell = el.querySelector('.xw-shell'), bz = el.querySelector('.xw-bezel');
    if (!shell || !bz || !shell.offsetWidth) return;
    const W = shell.offsetWidth, H = shell.offsetHeight, x = bz.offsetLeft, y = bz.offsetTop, w = bz.offsetWidth, hh = bz.offsetHeight, r = 18;
    const d = `M0 0H${W}V${H}H0Z M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + hh - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + hh}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + hh - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`;
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${W}' height='${H}' viewBox='0 0 ${W} ${H}'><path fill-rule='evenodd' fill='black' d='${d}'/></svg>`;
    shell.style.setProperty('--hole', `url("data:image/svg+xml,${encodeURIComponent(svg)}")`);
  }

  /* Se arrastra desde CUALQUIER parte del widget; un toque sin mover lo abre. */
  function build(k) {
    const def = DEFS[k];
    const body = h('div.xw-lcd');                  // pantalla
    const info = h('div.xw-strip');                 // tira de abajo (próxima entrega / materias)
    const seek = h('div.xw-seek', { title: 'Progreso' }, h('i.xw-seek-fill'), h('b.xw-seek-thumb'));
    const x = h('button.xw-btn.xw-x', { type: 'button', title: 'Sacar del escritorio (lo volvés a poner con clic derecho en el escritorio)', on: { click: e => { e.stopPropagation(); toggle(k, false); } } }, '✕');
    const colorBtn = c => h('button.xw-tab', { type: 'button', dataset: { c: c[0] }, title: `Color ${c[1]}`, 'aria-label': `Color ${c[1]}`, on: { click: e => { e.stopPropagation(); setW(k, { skin: c[0] }); } } }, h('i'));
    const tabs = h('div.xw-tabs', SKINS.map(colorBtn));
    const orb = h('button.xw-orb', { type: 'button', title: `Abrir ${k === 'tasks' ? 'Pendientes' : 'Materias aprobadas'}`, on: { click: e => { e.stopPropagation(); def.open(); } } }, h('span', ICON[k]));
    // Tirador de la esquina: achica o agranda TODO el widget (escala), así se sigue leyendo igual
    const grip = h('div.wg-grip', { title: 'Arrastrá para achicar o agrandar el widget' });
    grip.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      e.preventDefault(); e.stopPropagation();
      const sx = e.clientX, s0 = scaleOf(k), w0 = el.offsetWidth * s0;
      try { grip.setPointerCapture(e.pointerId); } catch (err) { /* sintético */ }
      el.classList.add('resizing');
      const mv = ev => { el.style.setProperty('--wz', String(clampZ(s0 * (w0 + ev.clientX - sx) / w0))); };
      const up = () => {
        grip.removeEventListener('pointermove', mv); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up);
        el.classList.remove('resizing');
        setW(k, { s: Number(el.style.getPropertyValue('--wz')) || 1 });
      };
      grip.addEventListener('pointermove', mv); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
    });
    const el = h('div.xw', { dataset: { w: k, skin: skinOf(k) }, style: { width: `${def.w}px` }, title: 'Arrastralo a donde quieras · tocalo para abrir · los botoncitos de la derecha cambian el color · la esquina de abajo lo achica o agranda' },
      h('div.xw-shell',
        // ✦ destellos que titilan sobre el cromado
        ...[0, 1, 2].map(i => h('i.xw-spark', { 'aria-hidden': 'true', style: { '--i': i } })),
        orb,
        h('div.xw-bezel',
          h('div.xw-screen',
            // 🫧 burbujas que suben + brillo que barre el vidrio (decorativo)
            h('div.xw-fx', { 'aria-hidden': 'true' },
              ...Array.from({ length: 9 }, (_, i) => h('i.xw-bub', { style: { '--x': `${(i * 37 + 7) % 96}%`, '--s': `${6 + (i * 5) % 13}px`, '--d': `${5 + (i * 3) % 6}s`, '--dl': `${-(i * 1.3).toFixed(1)}s` } })),
              h('i.xw-shine')),
            h('div.xw-top', h('span.xw-label', LABEL[k]), h('span.grow'), x),
            body,
            seek,
            info)),          // el listado va ADENTRO de la pantalla
        tabs),
      grip);
    el.addEventListener('pointerdown', e => {
      if (e.button !== 0 || e.target.closest('.xw-btn, .xw-tab, .xw-orb, .wg-grip')) return;
      e.preventDefault();
      const sx = e.clientX, sy = e.clientY, ox = el.offsetLeft, oy = el.offsetTop; let moved = false;
      const subj = e.target.closest('[data-fid]');
      try { el.setPointerCapture(e.pointerId); } catch (err) { /* sintético */ }
      const mv = ev => {
        if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return;
        if (!moved) { moved = true; el.classList.add('dragging'); }
        el.style.left = `${Math.max(-el.offsetWidth + 60, Math.min(ox + ev.clientX - sx, layer.clientWidth - 60))}px`;
        el.style.top = `${Math.max(0, Math.min(oy + ev.clientY - sy, layer.clientHeight - 40))}px`;
      };
      const up = () => {
        el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
        el.classList.remove('dragging');
        if (moved) setW(k, { x: el.offsetLeft, y: el.offsetTop }); else if (subj) openSubject(subj.dataset.fid); else def.open();
      };
      el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    });
    return { el, body, info, seek };
  }
  function render() {
    if (!layer) return;
    for (const k of Object.keys(DEFS)) {
      let p = wEls.get(k);
      if (!isOn(k)) { if (p) { p.el.remove(); wEls.delete(k); } continue; }
      if (!p) { p = build(k); wEls.set(k, p); layer.append(p.el); }
      const c = wcfg()[k], d0 = DEFS[k].pos(layer);
      if (!p.el.classList.contains('resizing')) p.el.style.setProperty('--wz', String(scaleOf(k)));
      const x = typeof c.x === 'number' ? c.x : d0.x, y = typeof c.y === 'number' ? c.y : d0.y;
      if (!p.el.classList.contains('dragging')) { p.el.style.left = `${Math.max(-p.el.offsetWidth + 60, Math.min(x, layer.clientWidth - 60))}px`; p.el.style.top = `${Math.max(0, Math.min(y, layer.clientHeight - 40))}px`; }
      p.el.dataset.skin = skinOf(k);
      p.el.querySelectorAll('.xw-tab').forEach(b => b.classList.toggle('on', b.dataset.c === p.el.dataset.skin));
      U.clear(p.body); U.clear(p.info);
      const pct = Math.max(0, Math.min(100, LCD[k](p.body, p.info, p.el) || 0));
      p.seek.style.setProperty('--pct', `${pct}%`);
      p.info.hidden = !p.info.children.length;
      requestAnimationFrame(() => cutHole(p.el));
    }
  }
  /** El widget de Materias como parte de Spacebook (fijo en la barra lateral, mismo look retro). Tocarlo abre el panel. */
  function card() {
    const body = h('div.wg-body');
    const pin = h('button.wg-pin', { type: 'button', on: { click: e => { e.stopPropagation(); toggle('grades'); } } });
    const el = h('div.dx-widget.wg-inline', { dataset: { w: 'grades' }, role: 'button', tabindex: '0', title: 'Tocá para marcar tus materias aprobadas',
      on: { click: e => { const sj = e.target.closest('[data-fid]'); if (sj) openSubject(sj.dataset.fid); else openPanel(); }, keydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openPanel(); } } } },
      h('div.wg-head', h('span.wg-dots', h('i'), h('i'), h('i')), h('span.wg-title', '🎓 Materias'), h('span.wg-spark', '✧')),
      pin, body);
    const paint = () => {
      U.clear(body); paintGrades(body);
      pin.textContent = isOn('grades') ? '✕' : '📌';
      pin.title = isOn('grades') ? 'Sacar el widget del escritorio' : 'Poner este widget también en el escritorio';
    };
    paint();
    const off = S.on(ch => {
      if (!el.isConnected) { if (typeof off === 'function') off(); return; }
      if (['folders', 'settings:grades', 'settings:gradesMode', `settings:${WKEY}`].some(k => ch.has(k))) paint();
    });
    return el;
  }
  DX.grades = { openPanel, summary, subjects, passed, mode, modeDef, card };
  DX.widgets = {
    isOn, toggle, render,
    init() {
      layer = document.getElementById('sticky-layer');
      // La primera vez, el widget de tareas pendientes ya aparece (se puede sacar con la ×)
      if (S.setting(WKEY, null) == null) setW('tasks', { on: true });
      render();
      S.on(ch => { if (['tasks', 'folders', 'settings:grades', 'settings:gradesMode', `settings:${WKEY}`].some(k => ch.has(k))) render(); });
      window.addEventListener('resize', U.debounce(render, 200));
      setInterval(render, 60 * 60 * 1000);   // «en N días» se actualiza solo
    },
    /** Opciones para el menú del escritorio. */
    menuItems() {
      return [
        { label: isOn('tasks') ? 'Sacar widget «Tareas pendientes»' : 'Poner widget «Tareas pendientes»', icon: '📋', run: () => toggle('tasks') },
        { label: isOn('grades') ? 'Sacar widget «Materias aprobadas»' : 'Poner widget «Materias aprobadas»', icon: '🎓', run: () => toggle('grades') },
      ];
    },
  };
})();
