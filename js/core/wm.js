/* =====================================================================
   Gestor de ventanas y escritorio (inspiración Windows 7 Aero)
   - Registro de aplicaciones (DX.apps.register)
   - Ventanas: mover, redimensionar desde 4 bordes + 4 esquinas,
     minimizar, maximizar, restaurar (con posición y tamaño previos), cerrar
   - Barra de tareas, menú Inicio, iconos del escritorio
   - «Ajustar al espacio» y pantalla completa
   ===================================================================== */
(function () {
  'use strict';
  const DX = window.DX, U = DX.util, h = U.h;
  const registry = new Map();
  const windows = new Map();      // winId -> win
  let zTop = 10;
  let activeId = null;
  let els = {};

  DX.apps = {
    register(def) { registry.set(def.id, def); },
    get(id) { return registry.get(id); },
    list() { return [...registry.values()].filter(a => !a.hidden); },
  };

  const WM = (DX.wm = {});
  const area = () => els.layer.getBoundingClientRect();

  /* ---------------- Abrir / enfocar ---------------- */
  WM.open = (appId, params = {}) => {
    const def = registry.get(appId);
    if (!def) return null;
    const key = def.instanceKey ? `${appId}:${def.instanceKey(params)}` : appId;
    const existing = [...windows.values()].find(w => w.key === key);
    if (existing) {
      WM.focus(existing.id);
      if (existing.instance && existing.instance.onMessage) existing.instance.onMessage(params);
      return existing;
    }
    return createWindow(def, key, params);
  };
  WM.isOpen = appId => [...windows.values()].some(w => w.appId === appId);
  WM.activeId = () => (activeId && windows.get(activeId) && !windows.get(activeId).minimized ? activeId : null);   // (modo celular: botón «atrás»)
  WM.windowsOf = appId => [...windows.values()].filter(w => w.appId === appId);

  function createWindow(def, key, params) {
    const id = U.uid('win');
    const r = area();
    const saved = (DX.store.setting('winBounds', {}) || {})[def.id];
    const minW = (def.minSize && def.minSize.w) || 320, minH = (def.minSize && def.minSize.h) || 220;
    let w = Math.min((saved && saved.w) || def.size.w, r.width - 20), hgt = Math.min((saved && saved.h) || def.size.h, r.height - 16);
    w = Math.max(minW, w); hgt = Math.max(minH, hgt);
    const cascade = (windows.size % 6) * 28;
    let x = saved ? saved.x : Math.round((r.width - w) / 2 - 80 + cascade);
    let y = saved ? saved.y : Math.round((r.height - hgt) / 2 - 40 + cascade);
    x = Math.max(4, Math.min(x, r.width - w - 4)); y = Math.max(0, Math.min(y, r.height - hgt));

    const titleEl = h('span.win-title', def.title);
    const btnMin = h('button.wbtn.wmin', { type: 'button', title: 'Minimizar', 'aria-label': 'Minimizar', html: '<i></i>' });
    const btnMax = h('button.wbtn.wmax', { type: 'button', title: 'Maximizar', 'aria-label': 'Maximizar', html: '<i></i>' });
    const btnClose = h('button.wbtn.wclose', { type: 'button', title: 'Cerrar', 'aria-label': 'Cerrar', html: '<i></i>' });
    const titlebar = h('div.win-titlebar',
      h('span.win-icon', { html: U.uniqIds(def.icon) }), titleEl,
      h('span.win-buttons', btnMin, btnMax, btnClose));
    const body = h('div.win-body');
    const el = h('div.win', { dataset: { app: def.id, win: id }, role: 'dialog', 'aria-label': def.title },
      h('div.win-frame', titlebar, body),
      ...['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'].map(d => h(`div.rz.rz-${d}`, { dataset: { dir: d } })));
    el.style.setProperty('--acc', def.accent || '#8fc84e');

    const win = { id, key, appId: def.id, def, el, body, titleEl, minW, minH, x, y, w, h: hgt, maximized: false, minimized: false, restore: null, instance: null };
    windows.set(id, win);
    applyBounds(win, true);
    els.layer.appendChild(el);

    // Barra de tareas
    win.taskBtn = h('button.tb-task', { type: 'button', title: def.title, dataset: { app: def.id }, on: { click: () => onTaskClick(win) } },
      h('span.tb-icon', { html: U.uniqIds(def.icon) }), h('span.tb-label', def.title));
    win.taskBtn.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); appMenu(def.id, e.clientX, e.clientY, { win }); });
    const pinBtn = els.tasks.querySelector(`.tb-pinned[data-app="${def.id}"]`);
    if (pinBtn) pinBtn.replaceWith(win.taskBtn); else els.tasks.appendChild(win.taskBtn);   // la app anclada ocupa su lugar

    // Eventos de ventana
    btnMin.addEventListener('click', e => { e.stopPropagation(); WM.minimize(id); });
    btnMax.addEventListener('click', e => { e.stopPropagation(); WM.toggleMax(id); });
    btnClose.addEventListener('click', e => { e.stopPropagation(); WM.close(id); });
    titlebar.addEventListener('dblclick', e => { if (!e.target.closest('.wbtn')) WM.toggleMax(id); });
    titlebar.addEventListener('pointerdown', e => startMove(win, e));
    el.querySelectorAll('.rz').forEach(hd => hd.addEventListener('pointerdown', e => startResize(win, e, hd.dataset.dir)));
    el.addEventListener('pointerdown', () => WM.focus(id), true);
    el.addEventListener('focusin', () => { if (activeId !== id) WM.focus(id); });

    const ctx = {
      win, body, params,
      setTitle(t) { titleEl.textContent = t; win.taskBtn.querySelector('.tb-label').textContent = t; win.taskBtn.title = t; },
      close: () => WM.close(id),
      isActive: () => activeId === id && !win.minimized,
    };
    win.ctx = ctx;
    try { win.instance = def.create(ctx) || {}; } catch (err) { console.error(err); body.append(h('div.app-error', `No se pudo abrir ${def.title}: ${err.message}`)); win.instance = {}; }
    if (win.instance.onFit) win.instance.onFit(WM.fit);
    WM.focus(id);
    el.classList.add('win-opening');
    setTimeout(() => el.classList.remove('win-opening'), 220);
    return win;
  }

  WM.focus = id => {
    const win = windows.get(id); if (!win) return;
    if (win.minimized) { win.minimized = false; win.el.classList.remove('minimized'); }
    if (activeId !== id || win.el.style.zIndex != zTop) win.el.style.zIndex = ++zTop;
    activeId = id;
    for (const w of windows.values()) {
      const on = w.id === id;
      w.el.classList.toggle('active', on);
      w.taskBtn.classList.toggle('active', on);
      w.taskBtn.classList.toggle('min', w.minimized);
    }
    if (win.instance.onFocus) win.instance.onFocus();
  };
  function activateTopmost() {
    const vis = [...windows.values()].filter(w => !w.minimized).sort((a, b) => b.el.style.zIndex - a.el.style.zIndex);
    if (vis[0]) WM.focus(vis[0].id);
    else { activeId = null; for (const w of windows.values()) { w.el.classList.remove('active'); w.taskBtn.classList.remove('active'); } }
  }
  function onTaskClick(win) {
    if (win.minimized) WM.focus(win.id);
    else if (activeId === win.id) WM.minimize(win.id);
    else WM.focus(win.id);
  }
  WM.minimize = id => {
    const win = windows.get(id); if (!win) return;
    const tb = win.taskBtn.getBoundingClientRect(), wr = win.el.getBoundingClientRect();
    win.el.style.setProperty('--min-dx', `${tb.left + tb.width / 2 - (wr.left + wr.width / 2)}px`);
    win.el.style.setProperty('--min-dy', `${tb.top - wr.top}px`);
    win.minimized = true;
    win.el.classList.add('minimized');
    win.taskBtn.classList.add('min');
    if (activeId === id) activateTopmost();
    win.taskBtn.classList.remove('active');
  };
  WM.toggleMax = id => { const w = windows.get(id); if (w) (w.maximized ? WM.restore : WM.maximize)(id); };
  WM.maximize = id => {
    const win = windows.get(id); if (!win || win.maximized) return;
    win.restore = { x: win.x, y: win.y, w: win.w, h: win.h };   // posición y tamaño exactos previos
    win.maximized = true;
    win.el.classList.add('maximized');
    win.el.querySelector('.wmax').title = 'Restaurar';
    applyBounds(win);
    notifyResize(win);
  };
  WM.restore = id => {
    const win = windows.get(id); if (!win || !win.maximized) return;
    win.maximized = false;
    win.el.classList.remove('maximized');
    win.el.querySelector('.wmax').title = 'Maximizar';
    if (win.restore) Object.assign(win, win.restore);
    applyBounds(win);
    notifyResize(win);
  };
  WM.close = id => {
    const win = windows.get(id); if (!win) return;
    try { if (win.instance.onClose && win.instance.onClose() === false) return; } catch (e) { console.error(e); }
    rememberBounds(win);
    win.el.remove();
    // Si la app está anclada y era su última ventana, el botón anclado vuelve a su lugar
    if (isPinned(win.appId) && !WM.windowsOf(win.appId).some(w => w.id !== id)) win.taskBtn.replaceWith(pinButton(win.appId));
    else win.taskBtn.remove();
    windows.delete(id);
    if (activeId === id) activateTopmost();
  };

  function applyBounds(win, initial) {
    const s = win.el.style;
    if (win.maximized) { s.left = s.top = '0px'; s.width = s.height = ''; return; }
    if (!initial) clampToArea(win);
    s.left = `${win.x}px`; s.top = `${win.y}px`; s.width = `${win.w}px`; s.height = `${win.h}px`;
  }
  function clampToArea(win) {
    const r = area();
    win.w = Math.max(win.minW, Math.min(win.w, Math.max(win.minW, r.width)));
    win.h = Math.max(win.minH, Math.min(win.h, Math.max(win.minH, r.height)));
    win.x = Math.min(Math.max(win.x, 120 - win.w), r.width - 120);
    win.y = Math.min(Math.max(win.y, 0), r.height - 40);
  }
  function rememberBounds(win) {
    const b = win.maximized && win.restore ? win.restore : win.snapped && win.preSnap ? win.preSnap : win;
    const all = DX.store.setting('winBounds', {}) || {};
    all[win.appId] = { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.w), h: Math.round(b.h) };
    DX.store.setSetting('winBounds', all).catch(() => {});
  }
  function notifyResize(win) { if (win.instance && win.instance.onResize) win.instance.onResize(); }

  /* ---------------- Acoplar a los bordes (como en Windows) ----------------
     Al arrastrar una ventana contra un borde aparece una vista previa:
     · izquierda / derecha → media pantalla   · esquinas → un cuarto
     · arriba → maximizar
     Al soltar toma esa forma. Después se ofrecen las otras ventanas para
     ocupar la mitad libre. Si la volvés a arrastrar, recupera su tamaño. */
  const SNAP_EDGE = 16, SNAP_CORNER = 90;
  function snapZone(px, py, W, H) {
    const L = px <= SNAP_EDGE, R = px >= W - SNAP_EDGE, T = py <= SNAP_EDGE / 2;
    if (L || R) {
      if (py < SNAP_CORNER) return L ? 'tl' : 'tr';
      if (py > H - SNAP_CORNER) return L ? 'bl' : 'br';
      return L ? 'left' : 'right';
    }
    if (T) return 'max';
    return null;
  }
  function snapRect(zone) {
    const r = area(), W = Math.round(r.width), H = Math.round(r.height), hw = Math.round(W / 2), hh = Math.round(H / 2);
    return ({
      left: { x: 0, y: 0, w: hw, h: H }, right: { x: hw, y: 0, w: W - hw, h: H },
      tl: { x: 0, y: 0, w: hw, h: hh }, tr: { x: hw, y: 0, w: W - hw, h: hh },
      bl: { x: 0, y: hh, w: hw, h: H - hh }, br: { x: hw, y: hh, w: W - hw, h: H - hh },
      max: { x: 0, y: 0, w: W, h: H },
    })[zone];
  }
  let snapPrev = null;
  function showSnapPreview(zone) {
    // Sin zona: la vista previa se SACA (si quedaba invisible encima, se comía los clics)
    if (!zone) { if (snapPrev) { snapPrev.remove(); snapPrev = null; } return; }
    if (!snapPrev) { snapPrev = document.createElement('div'); snapPrev.className = 'snap-preview'; els.layer.append(snapPrev); }
    const q = snapRect(zone);
    Object.assign(snapPrev.style, { left: `${q.x + 6}px`, top: `${q.y + 6}px`, width: `${q.w - 12}px`, height: `${q.h - 12}px` });
    snapPrev.dataset.zone = zone;
    requestAnimationFrame(() => snapPrev && snapPrev.classList.add('on'));
  }
  /** Acopla la ventana a una zona ('left', 'right', 'tl', 'tr', 'bl', 'br' o 'max'). */
  WM.snap = (id, zone) => {
    const win = windows.get(id); if (!win) return;
    if (!win.snapped && !win.maximized) win.preSnap = { x: win.x, y: win.y, w: win.w, h: win.h };
    if (zone === 'max') { const pre = win.preSnap; win.snapped = null; WM.maximize(id); if (pre) win.restore = pre; return; }
    if (win.maximized) { win.maximized = false; win.el.classList.remove('maximized'); win.el.querySelector('.wmax').title = 'Maximizar'; }
    const q = snapRect(zone);
    win.snapped = zone;
    win.el.classList.add('snapping');
    Object.assign(win, { x: q.x, y: q.y, w: Math.max(win.minW, q.w), h: Math.max(win.minH, q.h) });
    const s = win.el.style; s.left = `${win.x}px`; s.top = `${win.y}px`; s.width = `${win.w}px`; s.height = `${win.h}px`;
    setTimeout(() => win.el.classList.remove('snapping'), 220);
    notifyResize(win);
  };
  /** Después de acoplar a media pantalla: elegí qué ventana ocupa la otra mitad. */
  function snapAssist(win) {
    const other = { left: 'right', right: 'left' }[win.snapped]; if (!other) return;
    const cands = [...windows.values()].filter(w => w.id !== win.id && !w.minimized);
    if (!cands.length) return;
    closeSnapAssist();
    const q = snapRect(other);
    const box = document.createElement('div');
    box.className = 'snap-assist';
    Object.assign(box.style, { left: `${q.x + 8}px`, top: `${q.y + 8}px`, width: `${q.w - 16}px`, height: `${q.h - 16}px` });
    const head = document.createElement('div'); head.className = 'snap-assist-h'; head.textContent = '¿Qué ventana va en esta mitad?';
    const grid = document.createElement('div'); grid.className = 'snap-assist-grid';
    for (const w of cands) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'snap-assist-item';
      b.style.setProperty('--acc', w.def.accent || '#8fc84e');
      const ic = document.createElement('span'); ic.className = 'snap-assist-ic'; ic.innerHTML = w.def.icon || '';
      const nm = document.createElement('b'); nm.textContent = w.titleEl.textContent || w.def.title;
      b.append(ic, nm);
      b.addEventListener('click', e => { e.stopPropagation(); closeSnapAssist(); WM.focus(w.id); WM.snap(w.id, other); });
      grid.append(b);
    }
    const skip = document.createElement('button'); skip.type = 'button'; skip.className = 'snap-assist-skip'; skip.textContent = 'Ahora no';
    skip.addEventListener('click', e => { e.stopPropagation(); closeSnapAssist(); });
    box.append(head, grid, skip);
    els.layer.append(box);
    requestAnimationFrame(() => box.classList.add('on'));
    setTimeout(() => {
      document.addEventListener('pointerdown', snapAssistOutside, true);
      document.addEventListener('keydown', snapAssistKey, true);
    }, 0);
  }
  function snapAssistOutside(e) { if (!e.target.closest('.snap-assist')) closeSnapAssist(); }
  function snapAssistKey(e) { if (e.key === 'Escape') closeSnapAssist(); }
  function closeSnapAssist() {
    document.querySelectorAll('.snap-assist').forEach(x => x.remove());
    document.removeEventListener('pointerdown', snapAssistOutside, true);
    document.removeEventListener('keydown', snapAssistKey, true);
  }

  /* ---------------- Mover ---------------- */
  function startMove(win, e) {
    if (e.button !== 0 || e.target.closest('.wbtn')) return;
    e.preventDefault();
    const el = win.el;
    const startX = e.clientX, startY = e.clientY;
    let ox = win.x, oy = win.y, restoredOnDrag = false, moved = false;
    document.body.classList.add('dx-wm-busy');
    el.setPointerCapture(e.pointerId);
    const onMove = ev => {
      if (!(ev.buttons & 1)) { onUp(); return; }   // se soltó el botón fuera de la ventana
      const dx = ev.clientX - startX, dy = ev.clientY - startY;
      if (!moved && Math.abs(dx) + Math.abs(dy) < 3) return;
      moved = true;
      if (win.maximized && !restoredOnDrag) {
        // Igual que en Windows: arrastrar una ventana maximizada la restaura bajo el cursor.
        const r = area();
        const ratio = (startX - r.left) / r.width;
        win.maximized = false; el.classList.remove('maximized');
        el.querySelector('.wmax').title = 'Maximizar';
        if (win.restore) { win.w = win.restore.w; win.h = win.restore.h; }
        ox = startX - r.left - win.w * ratio; oy = 0; restoredOnDrag = true;
        notifyResize(win);
      }
      if (win.snapped && !restoredOnDrag) {
        // Ventana acoplada: al arrastrarla recupera el tamaño que tenía antes, bajo el cursor
        const ratio = (startX - win.x - area().left) / (win.w || 1);
        win.snapped = null;
        if (win.preSnap) { win.w = win.preSnap.w; win.h = win.preSnap.h; }
        ox = startX - area().left - win.w * ratio; oy = startY - area().top - 14; restoredOnDrag = true;
        notifyResize(win);
      }
      win.x = ox + dx; win.y = oy + dy;
      const r = area();
      win.y = Math.min(Math.max(win.y, 0), r.height - 40);
      win.x = Math.min(Math.max(win.x, 120 - win.w), r.width - 120);
      el.style.left = `${win.x}px`; el.style.top = `${win.y}px`;
      if (!win.maximized) { el.style.width = `${win.w}px`; el.style.height = `${win.h}px`; }
      // ¿Está contra un borde? vista previa de cómo va a quedar
      zone = snapZone(ev.clientX - r.left, ev.clientY - r.top, r.width, r.height);
      showSnapPreview(zone);
    };
    let zone = null;
    const onUp = () => {
      el.removeEventListener('pointermove', onMove); el.removeEventListener('pointerup', onUp); el.removeEventListener('pointercancel', onUp); el.removeEventListener('lostpointercapture', onUp);
      document.body.classList.remove('dx-wm-busy');
      showSnapPreview(null);
      if (zone && moved) { const z = zone; zone = null; WM.snap(win.id, z); if (z === 'left' || z === 'right') snapAssist(win); }
    };
    el.addEventListener('pointermove', onMove); el.addEventListener('pointerup', onUp); el.addEventListener('pointercancel', onUp); el.addEventListener('lostpointercapture', onUp);
  }

  /* ---------------- Redimensionar (8 sectores) ---------------- */
  function startResize(win, e, dir) {
    if (e.button !== 0 || win.maximized) return;
    e.preventDefault(); e.stopPropagation();
    WM.focus(win.id);
    win.snapped = null;   // si la agrandás a mano deja de estar acoplada
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const sx = e.clientX, sy = e.clientY;
    const o = { x: win.x, y: win.y, w: win.w, h: win.h };
    const r = area();
    document.body.classList.add('dx-wm-busy');
    document.body.dataset.resizeDir = dir;
    let raf = 0;
    const onMove = ev => {
      if (!(ev.buttons & 1)) { onUp(); return; }
      let dx = ev.clientX - sx, dy = ev.clientY - sy;
      let { x, y, w, h: hh } = o;
      if (dir.includes('e')) w = Math.max(win.minW, Math.min(o.w + dx, r.width - o.x));
      if (dir.includes('s')) hh = Math.max(win.minH, Math.min(o.h + dy, r.height - o.y));
      if (dir.includes('w')) { if (o.x >= 0) dx = Math.max(dx, -o.x); w = Math.max(win.minW, o.w - dx); x = o.x + (o.w - w); }
      if (dir.includes('n')) { dy = Math.max(dy, -o.y); hh = Math.max(win.minH, o.h - dy); y = o.y + (o.h - hh); }
      Object.assign(win, { x, y, w, h: hh });
      if (!raf) raf = requestAnimationFrame(() => {
        raf = 0;
        const s = win.el.style;
        s.left = `${win.x}px`; s.top = `${win.y}px`; s.width = `${win.w}px`; s.height = `${win.h}px`;
        notifyResize(win);
      });
    };
    const onUp = () => {
      handle.removeEventListener('pointermove', onMove); handle.removeEventListener('pointerup', onUp); handle.removeEventListener('pointercancel', onUp); handle.removeEventListener('lostpointercapture', onUp);
      document.body.classList.remove('dx-wm-busy'); delete document.body.dataset.resizeDir;
    };
    handle.addEventListener('pointermove', onMove); handle.addEventListener('pointerup', onUp); handle.addEventListener('pointercancel', onUp); handle.addEventListener('lostpointercapture', onUp);
  }

  /* ---------------- Ajustar al espacio / pantalla completa ---------------- */
  WM.fit = false;
  WM.setFit = on => {
    WM.fit = !!on;
    document.documentElement.classList.toggle('dx-fit', WM.fit);
    if (els.fitLink) els.fitLink.textContent = WM.fit ? '⤢  Ajustar al espacio  ✓' : '⤢  Ajustar al espacio';
    for (const w of windows.values()) if (w.instance.onFit) w.instance.onFit(WM.fit);
    DX.store.setSetting('fit', WM.fit).catch(() => {});
  };
  WM.toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    } catch (err) { DX.ui.toast('El navegador no permitió la pantalla completa.'); }
  };
  /* El selector de archivos del celular (elegir una imagen de fondo, una foto…) saca al navegador de pantalla completa,
     y no deja volver solo: se vuelve a pantalla completa con el próximo toque. */
  let fsBack = 0;
  const nativeInputClick = HTMLInputElement.prototype.click;
  HTMLInputElement.prototype.click = function () { if (this.type === 'file' && document.fullscreenElement) fsBack = Date.now(); return nativeInputClick.call(this); };
  const fsReenter = () => {
    if (!fsBack) return;
    if (document.fullscreenElement || Date.now() - fsBack > 10 * 60000) { fsBack = 0; return; }
    fsBack = 0;
    try { const p = document.documentElement.requestFullscreen({ navigationUI: 'hide' }); if (p && p.catch) p.catch(() => {}); } catch (err) { /* nada */ }
  };
  document.addEventListener('pointerup', fsReenter, true);
  document.addEventListener('keydown', fsReenter, true);
  function onViewportChange() {
    for (const w of windows.values()) { if (w.snapped) WM.snap(w.id, w.snapped); else if (!w.maximized) applyBounds(w); notifyResize(w); }
    if (els && els.icons) layoutIcons();
  }

  /* ---------------- Escritorio, Inicio, reloj, fondo ---------------- */
  WM.init = () => {
    els = {
      desktop: document.getElementById('desktop'),
      wallpaper: document.getElementById('wallpaper'),
      icons: document.getElementById('desktop-icons'),
      layer: document.getElementById('window-layer'),
      tasks: document.getElementById('tb-tasks'),
      start: document.getElementById('tb-start'),
      menu: document.getElementById('start-menu'),
      clock: document.getElementById('tb-clock'),
    };
    // Iconos del escritorio: un clic abre la aplicación; arrastrar los mueve (posición guardada)
    for (const app of DX.apps.list()) {
      const el = h('button.desk-icon', { type: 'button', title: `Abrir ${app.title} · arrastrá para moverlo`, dataset: { app: app.id } },
        h('span.desk-icon-img', { html: U.uniqIds(app.icon) }), h('span.desk-icon-label', app.title));
      makeIconDraggable(el, app.id);
      el.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); appMenu(app.id, e.clientX, e.clientY); });
      els.icons.append(el);
    }
    applyHiddenIcons();   // ubica los iconos (sin los accesos directos borrados)
    renderPins();
    // Soltar en el escritorio: notas → adhesivos; imagen de tu computadora → fondo de pantalla
    const outsideWin = e => !(e && e.target && e.target.closest && e.target.closest('.win, .sticky'));
    DX.dnd.target(els.desktop, {
      accept: (refs, e) => (outsideWin(e) && refs.some(r => r.kind === 'note') ? 'sticky' : null),
      label: op => (op === 'upload' || op === 'web' ? '🖼 Usar como fondo de pantalla' : '📌 Pegar en el escritorio'),
      files: e => outsideWin(e),
      web: e => outsideWin(e),
      async drop({ op, refs, files, web, event }) {
        if (op === 'sticky') { for (const [i, r] of refs.filter(x => x.kind === 'note').entries()) await DX.stickies.add(r.id, event.clientX + i * 24, event.clientY + i * 24); return; }
        if (op === 'web') { if (await DX.ui.confirm({ title: 'Fondo de pantalla', icon: '🖼', okLabel: 'Usar de fondo', message: '¿Usar la imagen que soltaste como fondo de pantalla?' })) await WM.wallpaperFromWeb(web); return; }
        const img = (files || []).find(f => f.type.startsWith('image/'));
        if (!img) { DX.ui.toast('Para guardar archivos, soltalos en una carpeta del Explorador o de Spacebook. En el escritorio solo se pueden soltar imágenes (para el fondo) o notas.', 'info'); return; }
        if (await DX.ui.confirm({ title: 'Fondo de pantalla', icon: '🖼', okLabel: 'Usar de fondo', message: `¿Usar «${img.name}» como fondo de pantalla?` })) await WM.setCustomWallpaper(img);
      },
    });
    // Menú Inicio
    const list = h('div.sm-list', DX.apps.list().map(app => h('button.sm-item', { type: 'button', on: {
      click: () => { toggleMenu(false); WM.open(app.id); },
      contextmenu: e => { e.preventDefault(); e.stopPropagation(); toggleMenu(false); appMenu(app.id, e.clientX, e.clientY); },
    } }, h('span.sm-icon', { html: U.uniqIds(app.icon) }), h('span', h('b', app.title), h('small', app.description || '')))));
    const side = h('div.sm-side',
      h('div.sm-user', h('span.sm-avatar', '✿'), h('b', 'Mi escritorio de estudio')),
      h('button.sm-link', { type: 'button', on: { click: () => { toggleMenu(false); WM.wallpaperDialog(); } } }, '🖼  Fondo de escritorio'),
      (els.fitLink = h('button.sm-link', { type: 'button', title: 'Las aplicaciones reorganizan su contenido para aprovechar el área de cada ventana', on: { click: () => { toggleMenu(false); WM.setFit(!WM.fit); } } }, '⤢  Ajustar al espacio')),
      (els.fsLink = h('button.sm-link', { type: 'button', on: { click: () => { toggleMenu(false); WM.toggleFullscreen(); } } }, '⛶  Pantalla completa')),
      DX.profile && DX.profile.passDialog ? h('button.sm-link', { type: 'button', on: { click: () => { toggleMenu(false); DX.profile.passDialog(); } } }, '🔒  Contraseña') : null,
      DX.profile && DX.profile.newProfile ? h('button.sm-link', { type: 'button', on: { click: () => { toggleMenu(false); DX.profile.newProfile(); } } }, '👤  Nuevo perfil') : null,
      DX.profile && DX.profile.manyProfiles && DX.profile.manyProfiles() ? h('button.sm-link', { type: 'button', on: { click: () => { toggleMenu(false); DX.profile.switchProfile(); } } }, '👥  Cambiar de perfil') : null,
      DX.backup ? h('button.sm-link', { type: 'button', on: { click: () => { toggleMenu(false); DX.backup.dialog(); } } }, '💾  Copia de seguridad') : null,
      DX.gsync ? h('button.sm-link', { type: 'button', on: { click: async () => {
        toggleMenu(false);
        if (!DX.gsync.loggedIn()) { DX.ui.toast('☁ Entrá con tu cuenta para sincronizar.', 'info'); return; }
        DX.ui.toast('☁ Sincronizando…', 'info');
        await DX.gsync.syncNow();
        DX.ui.toast(DX.gsync.state === 'ok' ? `☁ ${DX.gsync.msg || 'Todo al día.'}` : `☁ ${DX.gsync.msg || 'No se pudo sincronizar.'}`, DX.gsync.state === 'ok' ? 'ok' : 'error');
      } } }, '☁  Sincronizar ahora') : null,
      DX.gsync ? h('button.sm-link', { type: 'button', on: { click: () => { toggleMenu(false); DX.gsync.filesDialog(); } } }, '📂  Mis archivos en la nube') : null,
      h('div.sm-storage', { id: 'sm-storage' }),
      DX.gsync ? h('button.sm-power', { type: 'button', title: 'Cerrar sesión y volver a la pantalla de inicio', on: { click: () => { toggleMenu(false); DX.gsync.signOut(); } } }, h('span.sm-power-ic', '⏻'), h('span', 'Apagar')) : null);
    els.menu.append(list, side);
    const toggleMenu = on => {
      const show = on ?? els.menu.hidden;
      els.menu.hidden = !show; els.start.classList.toggle('on', show);
      if (show) updateStorage();
    };
    els.start.addEventListener('click', e => { e.stopPropagation(); toggleMenu(); });
    document.addEventListener('pointerdown', e => { if (!els.menu.hidden && !e.target.closest('#start-menu,#tb-start')) toggleMenu(false); });
    document.addEventListener('fullscreenchange', () => {
      if (els.fsLink) els.fsLink.textContent = document.fullscreenElement ? '⛶  Salir de pantalla completa' : '⛶  Pantalla completa';
      requestAnimationFrame(onViewportChange);
    });
    window.addEventListener('resize', U.debounce(onViewportChange, 60));
    // Reloj
    const tick = () => {
      const d = new Date();
      els.clock.innerHTML = `<b>${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}</b><small>${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}</small>`;
      els.clock.title = U.fmtDate(U.toISO(d), true);
    };
    tick(); setInterval(tick, 10000);
    // Clic derecho en el escritorio
    els.desktop.addEventListener('contextmenu', e => {
      if (e.target.closest('.win')) return;
      e.preventDefault();
      DX.ui.menu(e.clientX, e.clientY, [
        { label: 'Cambiar fondo de escritorio…', icon: '🖼', run: WM.wallpaperDialog },
        { label: 'Subir imagen como fondo…', icon: '⬆', run: WM.pickWallpaperFile },
        { label: 'Ordenar iconos', icon: '▦', run: async () => { await DX.store.setSetting('iconPos', {}); layoutIcons(); } },
        hiddenIcons().length ? { label: `Restaurar accesos directos (${hiddenIcons().length})`, icon: '↺', run: WM.restoreIcons } : null,
        { label: WM.fit ? 'Desactivar «Ajustar al espacio»' : 'Ajustar al espacio', icon: '⤢', run: () => WM.setFit(!WM.fit) },
        { label: document.fullscreenElement ? 'Salir de pantalla completa' : 'Pantalla completa', icon: '⛶', run: WM.toggleFullscreen },
        DX.widgets ? '-' : null,
        ...(DX.widgets ? DX.widgets.menuItems() : []),
        DX.backup ? '-' : null,
        DX.backup ? { label: 'Copia de seguridad (exportar / importar)…', icon: '💾', run: DX.backup.dialog } : null,
      ]);
    });
    // Pegar (Ctrl+V): se entrega a la app de la ventana activa (onPaste). Si estás escribiendo
    // en un campo y lo pegado es solo texto, se pega normal en el campo.
    document.addEventListener('paste', e => {
      const win = activeId && windows.get(activeId);
      if (!win || win.minimized || !win.instance.onPaste || !e.clipboardData) return;
      const t = e.composedPath()[0] || e.target;
      const files = [...e.clipboardData.files];
      const text = e.clipboardData.getData('text/plain') || '';
      const editable = t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
      if (editable && (!files.length || t.isContentEditable)) return;   // texto en campos / imágenes en Notas
      if (!files.length && !text.trim()) return;
      if (win.instance.onPaste({ files, text, event: e }) === true) e.preventDefault();   // onPaste decide en el momento (síncrono)
    });
    WM.setFit(DX.store.setting('fit', false));
    WM.applyWallpaper();
  };
  /* ---------------- Iconos movibles (cuadrícula como en Windows) ---------------- */
  const CELL_W = 94, CELL_H = 98, OX = 8, OY = 10;
  const cellOf = (x, y) => ({ c: Math.max(0, Math.round((x - OX) / CELL_W)), r: Math.max(0, Math.round((y - OY) / CELL_H)) });
  const visibleIcons = () => [...els.icons.querySelectorAll('.desk-icon:not([hidden])')];
  /* La última fila/columna entra si cabe el ICONO (no hace falta una celda entera de sobra).
     Antes se exigía la celda completa y la fila de abajo quedaba inutilizable. */
  const grid = () => {
    const icons = visibleIcons();
    const iw = Math.max(80, ...icons.map(i => i.offsetWidth)), ih = Math.max(70, ...icons.map(i => i.offsetHeight));
    return {
      cols: Math.max(1, Math.floor((els.desktop.clientWidth - OX - iw) / CELL_W) + 1),
      rows: Math.max(1, Math.floor((els.desktop.clientHeight - OY - ih) / CELL_H) + 1),
    };
  };
  function layoutIcons() {
    const saved = DX.store.setting('iconPos', {});
    const { cols, rows } = grid();
    const taken = new Set();
    const icons = visibleIcons();
    const place = (el, c, r) => { taken.add(`${c},${r}`); el.style.left = `${OX + c * CELL_W}px`; el.style.top = `${OY + r * CELL_H}px`; };
    const pending = [];
    for (const el of icons) {   // primero los que el usuario ubicó (ajustados a la pantalla actual)
      const p = saved[el.dataset.app];
      if (!p) { pending.push(el); continue; }
      const c = Math.min(p.c, cols - 1), r = Math.min(p.r, rows - 1);
      if (taken.has(`${c},${r}`)) pending.push(el); else place(el, c, r);
    }
    for (const el of pending) {  // el resto, en columnas desde arriba a la izquierda
      let i = 0; while (taken.has(`${Math.floor(i / rows)},${i % rows}`)) i++;
      place(el, Math.floor(i / rows), i % rows);
    }
  }
  function makeIconDraggable(el, appId) {
    let start = null, moved = false;
    el.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      start = { x: e.clientX, y: e.clientY, l: el.offsetLeft, t: el.offsetTop, cell: cellOf(el.offsetLeft, el.offsetTop) }; moved = false;
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', e => {
      if (!start) return;
      if (!(e.buttons & 1)) { start = null; el.classList.remove('dragging'); return; }
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (!moved && Math.hypot(dx, dy) < 6) return;
      moved = true; el.classList.add('dragging');
      el.style.left = `${Math.max(0, Math.min(start.l + dx, els.desktop.clientWidth - el.offsetWidth))}px`;
      el.style.top = `${Math.max(0, Math.min(start.t + dy, els.desktop.clientHeight - el.offsetHeight))}px`;
    });
    const end = async () => {
      if (!start) return;
      const from = start.cell;
      start = null; el.classList.remove('dragging');
      if (!moved) return;
      const { cols, rows } = grid();
      let { c, r } = cellOf(el.offsetLeft, el.offsetTop); c = Math.min(c, cols - 1); r = Math.min(r, rows - 1);
      const saved = { ...DX.store.setting('iconPos', {}) };
      // Si la celda está ocupada, los iconos intercambian lugar
      const other = visibleIcons().find(x => x !== el && cellOf(x.offsetLeft, x.offsetTop).c === c && cellOf(x.offsetLeft, x.offsetTop).r === r);
      // Fijar todos los iconos donde están ahora, para que no se reacomoden solos
      for (const x of visibleIcons()) if (x !== el) saved[x.dataset.app] = cellOf(x.offsetLeft, x.offsetTop);
      if (other) saved[other.dataset.app] = from;
      saved[appId] = { c, r };
      await DX.store.setSetting('iconPos', saved);
      layoutIcons();
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('lostpointercapture', end);
    el.addEventListener('click', e => { if (moved) { e.preventDefault(); moved = false; return; } WM.open(appId); });
  }
  WM.layoutIcons = () => layoutIcons();

  /* ---------------- Menú de cada app: abrir, cerrar, anclar, acceso directo ---------------- */
  const pinnedApps = () => (DX.store.setting('pinnedApps', []) || []).filter(id => registry.has(id));
  const hiddenIcons = () => DX.store.setting('hiddenIcons', []) || [];
  const isPinned = appId => pinnedApps().includes(appId);
  /** Botón anclado de la barra de tareas (app cerrada): un clic la abre. */
  function pinButton(appId) {
    const def = registry.get(appId);
    const b = h('button.tb-task.tb-pinned', { type: 'button', title: `${def.title} · anclada a la barra de tareas`, dataset: { app: appId }, on: { click: () => WM.open(appId) } },
      h('span.tb-icon', { html: U.uniqIds(def.icon) }), h('span.tb-label', def.title));
    b.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); appMenu(appId, e.clientX, e.clientY); });
    return b;
  }
  /** Las apps ancladas y cerradas se muestran primero, en el orden en que se anclaron. */
  function renderPins() {
    const list = pinnedApps();
    els.tasks.querySelectorAll('.tb-pinned').forEach(b => { if (!list.includes(b.dataset.app) || WM.isOpen(b.dataset.app)) b.remove(); });
    let anchor = null;
    for (const id of list) {
      if (WM.isOpen(id)) continue;
      const b = els.tasks.querySelector(`.tb-pinned[data-app="${id}"]`) || pinButton(id);
      if (anchor) anchor.after(b); else els.tasks.prepend(b);
      anchor = b;
    }
  }
  WM.setPinned = async (appId, on) => {
    const list = pinnedApps().filter(id => id !== appId);
    if (on) list.push(appId);
    await DX.store.setSetting('pinnedApps', list);
    renderPins();
    DX.ui.toast(on ? `📌 «${registry.get(appId).title}» quedó anclada a la barra de tareas.` : `«${registry.get(appId).title}» ya no está anclada.`, 'ok');
  };
  function applyHiddenIcons() {
    const hidden = hiddenIcons();
    for (const el of els.icons.querySelectorAll('.desk-icon')) el.hidden = hidden.includes(el.dataset.app);
    layoutIcons();
  }
  WM.setIconHidden = async (appId, hide) => {
    const list = hiddenIcons().filter(id => id !== appId);
    if (hide) list.push(appId);
    await DX.store.setSetting('hiddenIcons', list);
    applyHiddenIcons();
    if (hide && DX.phone && DX.phone.on) DX.ui.toast(`«${registry.get(appId).title}» ya no está en el inicio. La encontrás en «Más aplicaciones».`, 'info');
    else if (hide) DX.ui.toast(`Se borró el acceso directo de «${registry.get(appId).title}». La app y sus datos siguen intactos: la abrís desde Inicio, y el clic derecho en el escritorio › «Restaurar accesos directos» lo vuelve a poner.`, 'info');
  };
  WM.hiddenIcons = () => hiddenIcons();
  WM.restoreIcons = async () => { await DX.store.setSetting('hiddenIcons', []); applyHiddenIcons(); };
  /** Menú contextual de una app (icono del escritorio, barra de tareas o menú Inicio). */
  function appMenu(appId, x, y, opts = {}) {
    const open = opts.win ? [opts.win] : WM.windowsOf(appId);
    const pin = isPinned(appId), hidden = hiddenIcons().includes(appId), phone = !!(DX.phone && DX.phone.on);
    DX.ui.menu(x, y, [
      { label: 'Abrir', icon: '▶', run: () => (opts.win ? WM.focus(opts.win.id) : WM.open(appId)) },
      { label: open.length > 1 ? `Cerrar pestañas (${open.length})` : 'Cerrar pestaña', icon: '✕', disabled: !open.length, run: () => open.forEach(w => WM.close(w.id)) },
      phone ? null : { label: pin ? 'Desanclar de la barra de tareas' : 'Anclar a la barra de tareas', icon: '📌', run: () => WM.setPinned(appId, !pin) },
      '-',
      hidden
        ? { label: phone ? 'Mostrar en el inicio' : 'Mostrar acceso directo en el escritorio', icon: phone ? '🏠' : '🖥', run: () => WM.setIconHidden(appId, false) }
        : { label: phone ? 'Quitar del inicio' : 'Borrar acceso directo', icon: '🗑', danger: true, run: () => WM.setIconHidden(appId, true) },
    ]);
  }

  async function updateStorage() {
    const box = document.getElementById('sm-storage'); if (!box) return;
    const est = await DX.store.estimate();
    box.textContent = est && est.usage != null
      ? `Guardado en este dispositivo: ${U.fmtBytes(est.usage)}${est.quota ? ` de ${U.fmtBytes(est.quota)} disponibles` : ''}`
      : 'Datos guardados en este dispositivo (IndexedDB).';
  }

  /* Fondo de escritorio: presets + imagen propia guardada en IndexedDB */
  const WALLPAPERS = {
    aero: { name: 'Aero celeste', css: 'radial-gradient(ellipse at 20% 110%, #9ef0ff 0%, transparent 45%), radial-gradient(ellipse at 85% -10%, #ffffff 0%, transparent 40%), linear-gradient(160deg, #1f78c8 0%, #3aa6e0 38%, #5ad0e6 62%, #8fe3c8 100%)' },
    pastel: { name: 'Pastel DictadoXD', css: 'radial-gradient(circle at 15% 20%, #ffe0ec 0, transparent 35%), radial-gradient(circle at 85% 30%, #e0f6ff 0, transparent 40%), radial-gradient(circle at 50% 100%, #e6f9d4 0, transparent 50%), linear-gradient(135deg, #fff6fa, #eef9ff 50%, #f3fbe9)' },
    menta: { name: 'Menta y lima', css: 'radial-gradient(ellipse at 30% 0%, #f7ffe8 0%, transparent 50%), linear-gradient(160deg, #5fb889 0%, #8fd6a5 40%, #c8ef9a 100%)' },
    atardecer: { name: 'Atardecer', css: 'radial-gradient(ellipse at 70% 120%, #fff1b0 0%, transparent 50%), linear-gradient(170deg, #3fa9c9 0%, #7fd0c4 40%, #f39bb5 75%, #fbe08a 100%)' },
    flores: { name: 'Flores (DictadoXD)', css: 'url("apps/dictadoxd/img/dx-05.webp") repeat center / 360px auto, #fbfff7' },
  };
  WM.WALLPAPERS = WALLPAPERS;
  WM.applyWallpaper = async () => {
    const wp = DX.store.setting('wallpaper', { preset: 'aero' });
    let css = (WALLPAPERS[wp.preset] || WALLPAPERS.aero).css;
    if (wp.preset === 'url' && wp.url) css = `url("${String(wp.url).replace(/["\\\n\r]/g, encodeURIComponent)}") center / cover no-repeat, ${WALLPAPERS.aero.css}`;
    if (wp.preset === 'custom') {
      const blob = await DX.store.getBlob('wallpaper-custom');
      if (blob) { if (WM._wpURL) URL.revokeObjectURL(WM._wpURL); WM._wpURL = URL.createObjectURL(blob); css = `url("${WM._wpURL}") center / cover no-repeat, #2b7fc4`; }
      else css = WALLPAPERS.aero.css;
    }
    els.wallpaper.style.background = css;
  };
  /** Guarda una imagen propia (de tu computadora) como fondo, en IndexedDB. */
  WM.setCustomWallpaper = async file => {
    if (!file || !file.type.startsWith('image/')) { DX.ui.toast('Elegí un archivo de imagen (JPG, PNG, WEBP, GIF…).', 'error'); return false; }
    await DX.store.commit({ put: [['blobs', { id: 'wallpaper-custom', blob: file }], ['settings', { key: 'wallpaper', value: { preset: 'custom' } }]] });
    await WM.applyWallpaper();
    DX.ui.toast('🖼 Fondo de pantalla actualizado.', 'ok');
    return true;
  };
  /** Fondo desde una imagen arrastrada de otra página. Si el sitio no deja copiarla,
      se usa directamente desde su dirección (necesita internet) — se avisa. */
  WM.wallpaperFromWeb = async web => {
    const r = await DX.dnd.resolveWeb(web);
    if (r.file) return WM.setCustomWallpaper(r.file);
    if (!r.url || r.error.notImage) { DX.ui.toast(r.error.message, 'error'); return false; }
    const ok = await new Promise(res => { const img = new Image(); img.onload = () => res(true); img.onerror = () => res(false); img.src = r.url; });
    if (!ok) { DX.ui.toast('Lo que soltaste no es una imagen que se pueda mostrar.', 'error'); return false; }
    await DX.store.setSetting('wallpaper', { preset: 'url', url: r.url });
    await WM.applyWallpaper();
    DX.ui.toast('🖼 Fondo actualizado. Ese sitio no deja guardar una copia, así que la imagen se muestra desde internet (sin conexión se verá el fondo celeste).', 'info');
    return true;
  };
  /** Hace que un elemento acepte imágenes soltadas (de tu compu o de otra página) para el fondo. */
  WM.wallpaperDropTarget = (el, after) => DX.dnd.target(el, {
    accept: () => null,
    files: true, web: true,
    label: () => '🖼 Soltá para usarla de fondo',
    async drop({ op, files, web }) {
      let done = false;
      if (op === 'upload') {
        const img = (files || []).find(f => f.type.startsWith('image/'));
        done = img ? await WM.setCustomWallpaper(img) : (DX.ui.toast('Eso no es una imagen.', 'error'), false);
      } else if (op === 'web') done = await WM.wallpaperFromWeb(web);
      if (done && after) after();
    },
  });
  WM.pickWallpaperFile = () => new Promise(resolve => {
    const input = h('input', { type: 'file', accept: 'image/*', hidden: true });
    input.addEventListener('change', async () => { input.remove(); resolve(input.files[0] ? await WM.setCustomWallpaper(input.files[0]) : false); });
    input.addEventListener('cancel', () => { input.remove(); resolve(false); });
    document.body.append(input); input.click();
  });
  WM.wallpaperDialog = async () => {
    const current = DX.store.setting('wallpaper', { preset: 'aero' }).preset;
    const customBlob = await DX.store.getBlob('wallpaper-custom');
    const pick = async k => { await DX.store.setSetting('wallpaper', { preset: k }); WM.applyWallpaper(); dlg.close(); };
    const upload = h('button.wp-opt.wp-upload', { type: 'button', title: 'Elegí una imagen de tu compu, o arrastrá una imagen (también desde otra página web) y soltala acá', on: { click: async () => { if (await WM.pickWallpaperFile()) dlg.close(); } } },
      h('span.wp-swatch', '⬆'), h('span', 'Subir o soltar una imagen'));
    WM.wallpaperDropTarget(upload, () => dlg.close());
    const grid = h('div.wp-grid',
      upload,
      customBlob ? h('button.wp-opt', { type: 'button', class: current === 'custom' ? 'wp-opt on' : 'wp-opt', on: { click: () => pick('custom') } },
        h('span.wp-swatch', { style: { background: `url("${WM._wpURL || URL.createObjectURL(customBlob)}") center / cover` } }), h('span', 'Mi imagen')) : null,
      Object.entries(WALLPAPERS).map(([k, v]) => h('button.wp-opt', { type: 'button', class: k === current ? 'wp-opt on' : 'wp-opt', on: { click: () => pick(k) } },
        h('span.wp-swatch', { style: { background: v.css } }), h('span', v.name))));
    const dlg = DX.ui.dialog({
      title: 'Fondo de escritorio', icon: '🖼', width: 560,
      body: h('div', grid, h('p.small.wp-tip', 'Podés arrastrar una imagen desde tu computadora o directamente desde otra página web (sin descargarla) y soltarla en «Subir o soltar una imagen» o sobre el escritorio.')),
      actions: [{ label: 'Cerrar' }],
    });
  };
})();
