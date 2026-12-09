/* =====================================================================
   📱 Modo celular (Android): el escritorio pasa a verse como un celular táctil retro (2008–2010).
   - Se activa solo en pantallas chicas o táctiles (o con ?celular en la dirección, para probar).
   - Inicio: widgets arriba, íconos en grilla y la barra de tareas como dock de vidrio.
   - Cada app ocupa toda la pantalla, con «‹ Inicio» arriba; el botón «atrás» de Android vuelve al inicio.
   - Mantener apretado = clic derecho (abre los mismos menús, como hoja grande desde abajo).
   - Pantalla de bloqueo con la hora, tus pendientes y «deslizá para desbloquear».
   Sin barra de estado propia (hora, señal, batería): eso ya lo muestra el celular.
   En la compu no cambia nada.
   ===================================================================== */
(function () {
  'use strict';
  const DX = window.DX, S = DX.store, U = DX.util, h = U.h;
  const root = document.documentElement;
  const MQ = window.matchMedia('(max-width: 520px), (pointer: coarse) and (max-width: 1024px)');
  // ⚙ «Sistema» elegido a mano (pantalla de inicio de la compu o Configuración del celular): 'phone' | 'pc' | automático
  const sys = (() => { try { return localStorage.getItem('dxSystem') || ''; } catch (e) { return ''; } })();
  const forced = /[?&]celular\b/.test(location.search) || sys === 'phone';
  const noPhone = sys === 'pc' && !/[?&]celular\b/.test(location.search);
  const P = DX.phone = { on: false };
  root.classList.toggle('dx-phone', !noPhone && (forced || MQ.matches));   // ya desde el arranque (sin mostrar el escritorio de compu un instante)

  /* ---------- El teclado se abre solo si tocás el campo ----------
     En el celular, las apps no pueden poner el cursor solas en un campo de texto (eso abre el teclado):
     se ignora .focus() salvo que el último toque haya sido en ese mismo campo. */
  let lastDown = null, lastDownAt = 0;
  document.addEventListener('pointerdown', e => { lastDown = e.target; lastDownAt = Date.now(); }, true);
  const editable = el => el && (el.isContentEditable || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' ||
    (el.tagName === 'INPUT' && !/^(button|submit|reset|checkbox|radio|range|color|file|image|hidden)$/i.test(el.type)));
  const nativeFocus = HTMLElement.prototype.focus;
  HTMLElement.prototype.focus = function (opts) {
    if (P.on && editable(this)) {
      const tapped = lastDown && Date.now() - lastDownAt < 1500 && (lastDown === this || this.contains(lastDown) || (lastDown.closest && lastDown.closest('label') && lastDown.closest('label').contains(this)));
      if (!tapped) return;
    }
    return nativeFocus.call(this, opts);
  };

  function apply() {
    const v = !noPhone && (forced || MQ.matches);
    if (v === P.on) return;
    P.on = v;
    root.classList.toggle('dx-phone', v);
    if (v) { decorateAll(); if (DX.wm && DX.wm.layoutIcons) DX.wm.layoutIcons(); }
  }

  /* ---------- Ventanas: «‹ Inicio» en la barra de arriba ---------- */
  function decorate(win) {
    const bar = win.querySelector('.win-titlebar');
    if (!bar || bar.querySelector('.ph-back')) return;
    bar.prepend(h('button.ph-back', { type: 'button', title: 'Volver al inicio (la app queda abierta)', 'aria-label': 'Volver al inicio',
      on: { click: e => { e.stopPropagation(); home(); } } }, '‹ Inicio'));
  }
  const decorateAll = () => document.querySelectorAll('#window-layer > .win').forEach(decorate);
  /** Volver al inicio: minimiza las apps abiertas (siguen abiertas en el dock). */
  function home() {
    closeSheet();
    document.querySelectorAll('#window-layer > .win:not(.minimized)').forEach(w => DX.wm.minimize(w.dataset.win));
  }
  P.home = home;

  function init() {
    if (!root.classList.contains('dx-ready')) { setTimeout(init, 40); return; }   // espera a que arranque el escritorio (datos e íconos)
    const layer = document.getElementById('window-layer');
    // ¿Hay una app al frente? (html.ph-app: en el celular el conejito flotante se esconde para no tapar botones)
    const syncApp = () => {
      const on = !!layer.querySelector(':scope > .win:not(.minimized)');
      if (on && P.on && !root.classList.contains('ph-app') && DX.assistFab && DX.assistFab.close) DX.assistFab.close();   // el chat del conejito no queda flotando sobre la app
      root.classList.toggle('ph-app', on);
    };
    const winObs = new MutationObserver(syncApp);
    new MutationObserver(ms => {
      for (const m of ms) m.addedNodes.forEach(n => { if (n.nodeType === 1 && n.classList.contains('win')) { decorate(n); winObs.observe(n, { attributes: true, attributeFilter: ['class'] }); if (P.on) pushBack(); } });
      syncApp();
    }).observe(layer, { childList: true });
    layer.querySelectorAll(':scope > .win').forEach(n => winObs.observe(n, { attributes: true, attributeFilter: ['class'] }));
    syncApp();

    // En el celular las ventanas no se arrastran ni se agrandan desde la barra de arriba
    const blockBar = e => {
      if (!P.on) return;
      const bar = e.target.closest && e.target.closest('.win-titlebar');
      if (bar && !e.target.closest('button')) { e.stopPropagation(); const w = bar.closest('.win'); if (w && e.type === 'pointerdown') DX.wm.focus(w.dataset.win); }
    };
    layer.addEventListener('pointerdown', blockBar, true);
    layer.addEventListener('dblclick', blockBar, true);

    navBar();
    moreAppsTile();
    editIcons();
    orderWatch();
    fitHomeWatch();
    longPress();
    backButton();
    MQ.addEventListener ? MQ.addEventListener('change', apply) : MQ.addListener(apply);
    apply();
    applyText();
    if (P.on && P.lockOn()) lockScreen();
  }

  /* ---------- Inicio sin scroll: todo entra en la pantalla ----------
     Si no alcanza el lugar, primero se juntan los íconos y después se achican un poco los widgets. */
  let fitting = false;
  function fitHome() {
    if (!P.on || fitting || root.classList.contains('ph-app')) return;   // con una app al frente el inicio no se dibuja: se acomoda al volver
    const d = document.getElementById('desktop'), st = document.getElementById('sticky-layer'), ic = document.getElementById('desktop-icons');
    if (!d || !d.clientHeight) return;
    fitting = true;
    st.style.zoom = ''; root.style.removeProperty('--ph-ico'); root.style.removeProperty('--ph-gap');
    const over = () => d.scrollHeight - d.clientHeight;
    if (over() > 0) { root.style.setProperty('--ph-gap', '8px'); root.style.setProperty('--ph-ico', '54px'); }
    if (over() > 0 && st.offsetHeight) {
      const icH = ic.getBoundingClientRect().height, stH = st.getBoundingClientRect().height;
      let z = Math.max(0.5, Math.min(1, (d.clientHeight - icH - 2) / stH));
      st.style.zoom = String(z);
      for (let i = 0; i < 8 && over() > 0 && z > 0.5; i++) { z = Math.max(0.5, z - 0.03); st.style.zoom = String(z); }
    }
    fitting = false;
  }
  P.fitHome = fitHome;
  function fitHomeWatch() {
    const run = U.debounce ? U.debounce(fitHome, 80) : fitHome;
    const ro = new ResizeObserver(run);
    ['desktop', 'sticky-layer', 'desktop-icons'].forEach(id => { const el = document.getElementById(id); if (el) ro.observe(el); });
    new MutationObserver(run).observe(document.getElementById('sticky-layer'), { childList: true });
    new MutationObserver(run).observe(document.getElementById('desktop-icons'), { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
    window.addEventListener('resize', run);
    setTimeout(fitHome, 300);
  }

  /* ---------- Mantener apretado = clic derecho ----------
     Chrome en Android ya manda «contextmenu» al mantener apretado; si no llega, lo mandamos nosotros. */
  function longPress() {
    let t = 0, sx = 0, sy = 0, target = null, fired = false, nativeAt = 0;
    document.addEventListener('contextmenu', e => { if (e.isTrusted) nativeAt = Date.now(); }, true);
    document.addEventListener('pointerdown', e => {
      if (!P.on || e.pointerType !== 'touch') return;
      clearTimeout(t); fired = false; sx = e.clientX; sy = e.clientY; target = e.target;
      t = setTimeout(() => {
        if (Date.now() - nativeAt < 900) return;   // ya lo mandó el navegador
        fired = true;
        const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, composed: true, clientX: sx, clientY: sy, button: 2 });
        target.dispatchEvent(ev);
        if (navigator.vibrate) try { navigator.vibrate(12); } catch (err) { /* sin vibración */ }
      }, 560);
    }, true);
    const cancel = () => clearTimeout(t);
    document.addEventListener('pointermove', e => { if (Math.hypot(e.clientX - sx, e.clientY - sy) > 10) cancel(); }, true);
    document.addEventListener('pointerup', cancel, true);
    document.addEventListener('pointercancel', cancel, true);
    // El toque que abrió el menú no tiene que "hacer clic" además
    document.addEventListener('click', e => { if (fired) { fired = false; e.preventDefault(); e.stopPropagation(); } }, true);
  }

  /* ---------- Barra de abajo: ◁ Atrás · ⌂ Inicio · ▢ Apps abiertas (reemplaza a la barra de tareas) ---------- */
  let nav = null, sheet = null;
  const appDef = id => DX.apps.list().find(a => a.id === id);
  function navBar() {
    const btn = (cls, label, ico, run) => h(`button.ph-nav-btn.${cls}`, { type: 'button', title: label, 'aria-label': label, on: { click: run } }, h('span.ph-nav-ic', { html: ico }), h('span.ph-nav-lbl', label));
    nav = h('nav#ph-nav', { 'aria-label': 'Navegación' },
      btn('ph-nav-back', 'Atrás', '<svg viewBox="0 0 24 24"><path d="M16 4 6 12l10 8z"/></svg>', () => goBack()),
      btn('ph-nav-home', 'Inicio', '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg>', () => { closeSheet(); home(); }),
      btn('ph-nav-apps', 'Apps abiertas', '<svg viewBox="0 0 24 24"><rect x="5" y="5" width="14" height="14" rx="3"/></svg>', () => (sheet && sheet.dataset.kind === 'open' ? closeSheet() : openApps())));
    document.body.append(nav);
  }

  /** Hoja clara que sube desde abajo (apps abiertas / más aplicaciones). */
  function openSheet(kind, title, ...content) {
    closeSheet();
    sheet = h('div#ph-sheet', { dataset: { kind }, role: 'dialog', 'aria-label': title },
      h('div.ph-sheet-head', h('b', title), h('button.ph-sheet-x', { type: 'button', 'aria-label': 'Cerrar', on: { click: closeSheet } }, '✕')),
      h('div.ph-sheet-body', ...content));
    const back = h('div#ph-sheet-back', { on: { click: closeSheet } });
    document.body.append(back, sheet);
    root.classList.add('ph-sheet-open');
    pushBack();
  }
  function closeSheet() {
    if (!sheet) return false;
    sheet.remove(); document.getElementById('ph-sheet-back')?.remove(); sheet = null;
    root.classList.remove('ph-sheet-open');
    return true;
  }
  P.closeSheet = closeSheet;

  /* ---------- Apps abiertas: baraja de tarjetas, como en un celular ----------
     Deslizá a los costados para verlas · tocá una para abrirla · deslizala hacia arriba para cerrarla. */
  /** Copia «foto» de la ventana (sin videos ni páginas incrustadas, que se recargarían). */
  function snapshot(w) {
    const c = w.cloneNode(true);
    c.classList.remove('minimized', 'win-opening', 'active');
    c.removeAttribute('id'); c.style.zIndex = ''; c.style.transform = 'none'; c.setAttribute('aria-hidden', 'true'); c.inert = true;
    c.querySelectorAll('[id]').forEach(x => x.removeAttribute('id'));
    c.querySelectorAll('iframe, video, audio, object, embed').forEach(x => x.replaceWith(h('div.ph-snap-media')));
    const src = w.querySelectorAll('canvas'), dst = c.querySelectorAll('canvas');
    dst.forEach((cv, i) => { try { const img = new Image(); img.src = src[i].toDataURL(); img.style.cssText = cv.style.cssText; img.className = cv.className; img.width = cv.width; img.height = cv.height; cv.replaceWith(img); } catch (e) { /* lienzo protegido */ } });
    const si = w.querySelectorAll('input, textarea'), di = c.querySelectorAll('input, textarea');
    di.forEach((x, i) => { if (si[i]) x.value = si[i].value; });
    return c;
  }
  function openApps() {
    closeSheet();
    const wins = [...document.querySelectorAll('#window-layer > .win')].sort((a, b) => (+b.style.zIndex || 0) - (+a.style.zIndex || 0));
    const navH = (document.getElementById('ph-nav') || { offsetHeight: 48 }).offsetHeight;
    const vw = innerWidth, vh = innerHeight, availH = vh - navH - 150;
    const ratio = vh / vw;
    const cw = Math.round(Math.min(vw * 0.74, 340, availH / ratio)), ch = Math.round(cw * ratio), scale = cw / vw;
    const track = h('div.ph-deck-track');
    const deck = h('div#ph-deck', { dataset: { kind: 'open' }, role: 'dialog', 'aria-label': 'Apps abiertas', style: { '--card-w': `${cw}px`, '--card-h': `${ch}px` } },
      h('div.ph-deck-head', h('b', 'Apps abiertas'), h('span.ph-deck-count')),
      track,
      h('div.ph-deck-foot',
        h('span.ph-deck-hint', 'Deslizá a los costados · tocá para abrir · deslizá hacia arriba para cerrar'),
        h('button.ph-deck-all', { type: 'button', on: { click: async () => {
          for (const w of [...document.querySelectorAll('#window-layer > .win')]) await DX.wm.close(w.dataset.win);
          closeSheet();
        } } }, '✕ Cerrar todas')));
    const count = () => {
      const n = track.querySelectorAll('.ph-card').length;
      deck.querySelector('.ph-deck-count').textContent = n ? `${n}` : '';
      if (!n) { U.clear(track); track.append(h('p.ph-deck-empty', 'No hay apps abiertas.', h('br'), 'Tocá un ícono del inicio para abrir una.')); deck.querySelector('.ph-deck-all').hidden = true; deck.querySelector('.ph-deck-hint').hidden = true; }
    };
    for (const w of wins) {
      const def = appDef(w.dataset.app) || { title: w.getAttribute('aria-label'), icon: '' };
      const title = (w.querySelector('.win-title') || {}).textContent || def.title;
      const shot = h('div.ph-card-shot', h('div.ph-card-scale', { style: { width: `${vw}px`, height: `${vh}px`, transform: `scale(${scale})` } }, snapshot(w)));
      const card = h('div.ph-card', { role: 'button', tabindex: '0', 'aria-label': `Abrir ${title}` },
        h('div.ph-card-head', h('span.ph-card-ic', { html: U.uniqIds(def.icon || '') }), h('span.ph-card-t', title),
          h('button.ph-card-x', { type: 'button', 'aria-label': `Cerrar ${title}`, on: { click: e => { e.stopPropagation(); dismiss(card, w); } } }, '✕')),
        shot);
      swipeUp(card, () => dismiss(card, w), () => { closeSheet(); DX.wm.focus(w.dataset.win); });
      track.append(card);
    }
    async function dismiss(card, w) {
      card.classList.add('gone');
      await DX.wm.close(w.dataset.win);
      if (w.isConnected) { card.classList.remove('gone'); card.style.transform = ''; return; }   // no se cerró (por ej. preguntó y dijiste que no)
      card.style.width = card.offsetWidth + 'px';
      requestAnimationFrame(() => card.classList.add('shrink'));
      setTimeout(() => { card.remove(); count(); }, 230);
    }
    sheet = deck;
    document.body.append(deck);
    root.classList.add('ph-sheet-open');
    count();
    pushBack();
    // Arranca mostrando la última app usada; si hay otra al frente, se ve la siguiente asomándose
    requestAnimationFrame(() => { const first = track.querySelector('.ph-card'); if (first) track.scrollLeft = 0; });
  }
  /** Tarjeta: toque = abrir · arrastrarla hacia arriba = cerrar (de costado, la baraja se desliza sola). */
  function swipeUp(card, onClose, onOpen) {
    let s = null;
    card.addEventListener('pointerdown', e => { if (e.target.closest('.ph-card-x')) return; s = { x: e.clientX, y: e.clientY, t: Date.now(), dy: 0, mode: null, id: e.pointerId }; });
    card.addEventListener('pointermove', e => {
      if (!s) return;
      const dx = e.clientX - s.x, dy = e.clientY - s.y;
      if (!s.mode && Math.hypot(dx, dy) > 8) {
        s.mode = Math.abs(dy) > Math.abs(dx) && dy < 0 ? 'up' : 'side';
        if (s.mode === 'up') { try { card.setPointerCapture(s.id); } catch (err) { /* nada */ } card.classList.add('dragging'); }
      }
      if (s.mode === 'up') { s.dy = Math.min(0, dy); card.style.transform = `translateY(${s.dy}px)`; card.style.opacity = String(Math.max(0.2, 1 + s.dy / 400)); }
    });
    const end = e => {
      if (!s) return;
      const st = s; s = null; card.classList.remove('dragging');
      if (st.mode === 'up') {
        const fast = st.dy < -40 && Date.now() - st.t < 250;
        if (st.dy < -card.offsetHeight * 0.28 || fast) { card.style.transform = `translateY(${-innerHeight}px)`; card.style.opacity = '0'; onClose(); }
        else { card.style.transform = ''; card.style.opacity = ''; }
      } else if (!st.mode && e.type === 'pointerup') onOpen();
    };
    card.addEventListener('pointerup', end);
    card.addEventListener('pointercancel', () => { if (s && s.mode === 'up') { card.style.transform = ''; card.style.opacity = ''; card.classList.remove('dragging'); } s = null; });
    card.addEventListener('keydown', e => { if (e.key === 'Enter') onOpen(); if (e.key === 'Delete') onClose(); });
  }
  /* ---------- Ícono «Más aplicaciones» al final del inicio ---------- */
  function moreAppsTile() {
    const tile = h('button.ph-more', { type: 'button', title: 'Más aplicaciones', on: { click: openMore } },
      h('span.desk-icon-img', { html: '<svg viewBox="0 0 64 64"><defs><linearGradient id="phm" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".5" stop-color="#d9efff"/><stop offset=".52" stop-color="#b6defa"/><stop offset="1" stop-color="#e6f5ff"/></linearGradient></defs><rect x="4" y="4" width="56" height="56" rx="15" fill="url(#phm)" stroke="#7fb9e2" stroke-width="2"/>' +
        [18, 32, 46].flatMap(y => [18, 32, 46].map(x => `<circle cx="${x}" cy="${y}" r="5.2" fill="#3f9df0"/><circle cx="${x - 1.6}" cy="${y - 1.8}" r="1.8" fill="#fff" opacity=".8"/>`)).join('') +
        '<path d="M6 30C14 22 50 22 58 30V19A15 15 0 0 0 43 4H21A15 15 0 0 0 6 19z" fill="#fff" opacity=".45"/></svg>' }),
      h('span.desk-icon-label', 'Más aplicaciones'));
    document.getElementById('desktop-icons').append(tile);
  }
  /* ---------- Orden de los íconos del inicio (como en un celular) ----------
     Se guarda la lista de apps en orden (Configuración › phoneIconOrder) y se aplica con «order» de la grilla. */
  const homeIcons = () => [...document.querySelectorAll('#desktop-icons .desk-icon')];
  function applyOrder() {
    const order = S.setting('phoneIconOrder', []) || [];
    homeIcons().forEach((el, i) => { const k = order.indexOf(el.dataset.app); el.style.order = String(k < 0 ? 1000 + i : k); });
    const more = document.querySelector('#desktop-icons .ph-more'); if (more) more.style.order = '99999';
  }
  const visualOrder = () => homeIcons().sort((a, b) => (+a.style.order || 0) - (+b.style.order || 0));
  function orderWatch() {
    applyOrder();
    new MutationObserver(() => applyOrder()).observe(document.getElementById('desktop-icons'), { childList: true });
    S.on(ch => { if (ch.has('settings:phoneIconOrder')) applyOrder(); });
  }

  /* ---------- Mantener apretado un ícono del inicio: tiembla, aparece la ✕ y se puede ARRASTRAR ----------
     Sin soltar el dedo, arrastralo a otro lugar del inicio (los demás se corren). Soltado, queda en modo edición:
     ✕ = quitarlo del inicio (sigue en «Más aplicaciones»); tocar y arrastrar otro ícono lo mueve; tocar afuera = listo. */
  function editIcons() {
    let active = null, swallowUntil = 0;
    let press = null;   // { ic, x, y } dedo apoyado sobre un ícono en modo edición
    let drag = null;    // { ic, ghost, dx, dy }
    const clearDeco = () => document.querySelectorAll('.ph-x, .ph-unpin').forEach(x => x.remove());
    const stop = () => {
      if (!active) return;
      document.querySelectorAll('.ph-jiggle').forEach(x => x.classList.remove('ph-jiggle'));
      clearDeco(); active = null; press = null; root.classList.remove('ph-editing');
    };
    function decorate(ic) {
      clearDeco();
      const def = appDef(ic.dataset.app);
      ic.querySelector('.desk-icon-img').append(h('span.ph-x', { role: 'button', 'aria-label': `Quitar ${def ? def.title : 'la app'} del inicio` }, '✕'));
      // Botón «Desanclar del inicio» flotando debajo del ícono (fijo en pantalla, sin que lo corte el inicio)
      const r = ic.getBoundingClientRect(), pill = h('span.ph-unpin', { role: 'button' }, 'Desanclar del inicio');
      document.body.append(pill);
      const w = pill.offsetWidth, navTop = (document.getElementById('ph-nav') || { getBoundingClientRect: () => ({ top: innerHeight }) }).getBoundingClientRect().top;
      pill.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`;
      pill.style.top = `${r.bottom + 6 + pill.offsetHeight > navTop - 4 ? r.top - pill.offsetHeight - 6 : r.bottom + 6}px`;
    }
    function startDrag(x, y) {
      const ic = press.ic, r = ic.getBoundingClientRect();
      clearDeco();
      const ghost = ic.cloneNode(true);
      ghost.classList.remove('ph-jiggle'); ghost.classList.add('ph-ghost'); ghost.removeAttribute('id');
      Object.assign(ghost.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, order: '' });
      document.body.append(ghost);
      ic.classList.add('ph-drag-src');
      drag = { ic, ghost, dx: x - r.left, dy: y - r.top };
      if (navigator.vibrate) try { navigator.vibrate(10); } catch (err) { /* sin vibración */ }
    }
    function moveDrag(x, y) {
      drag.ghost.style.left = `${x - drag.dx}px`; drag.ghost.style.top = `${y - drag.dy}px`;
      // ¿Sobre qué ícono está el dedo? Ese lugar pasa a ser el del ícono arrastrado
      const list = visualOrder().filter(el => !el.hidden);
      const over = list.find(el => { if (el === drag.ic) return false; const r = el.getBoundingClientRect(); return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; });
      if (!over) return;
      const all = visualOrder(), from = all.indexOf(drag.ic), to = all.indexOf(over);
      all.splice(from, 1); all.splice(to, 0, drag.ic);
      all.forEach((el, i) => { el.style.order = String(i); });
    }
    function endDrag() {
      const { ic, ghost } = drag; drag = null;
      const r = ic.getBoundingClientRect();
      ghost.style.transition = 'left .16s, top .16s, transform .16s'; ghost.style.left = `${r.left}px`; ghost.style.top = `${r.top}px`; ghost.style.transform = 'none';
      setTimeout(() => { ghost.remove(); ic.classList.remove('ph-drag-src'); }, 170);
      S.setSetting('phoneIconOrder', visualOrder().map(el => el.dataset.app)).catch(() => {});
      stop();
    }

    document.addEventListener('contextmenu', e => {
      if (!P.on) return;
      const ic = e.target.closest && e.target.closest('#desktop-icons .desk-icon'); if (!ic) return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (drag) return;
      stop(); active = ic; root.classList.add('ph-editing');
      homeIcons().forEach(el => el.classList.add('ph-jiggle'));
      decorate(ic);
      press = { ic, x: e.clientX, y: e.clientY };   // el dedo sigue apoyado: si se mueve, empieza a arrastrar
      if (navigator.vibrate) try { navigator.vibrate(20); } catch (err) { /* sin vibración */ }
    }, true);
    document.addEventListener('pointerdown', e => {
      if (!active) return;
      e.preventDefault(); e.stopImmediatePropagation(); swallowUntil = Date.now() + 700;
      if (e.target.closest && e.target.closest('.ph-x, .ph-unpin')) { const id = active.dataset.app; stop(); DX.wm.setIconHidden(id, true); return; }
      const ic = e.target.closest && e.target.closest('#desktop-icons .desk-icon');
      if (ic) { press = { ic, x: e.clientX, y: e.clientY, fresh: true }; if (ic !== active) { active = ic; decorate(ic); } }
      else stop();
    }, true);
    document.addEventListener('pointermove', e => {
      if (!P.on) return;
      // En el celular los íconos no se arrastran «como en la compu» (eso lo hace este modo)
      if (e.target.closest && e.target.closest('#desktop-icons .desk-icon')) e.stopPropagation();
      if (drag) { e.preventDefault(); moveDrag(e.clientX, e.clientY); return; }
      if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 8) { startDrag(e.clientX, e.clientY); moveDrag(e.clientX, e.clientY); }
    }, true);
    const up = e => {
      if (drag) { e.stopPropagation(); swallowUntil = Date.now() + 700; endDrag(); return; }
      if (press && press.fresh && e.type === 'pointerup') { press = null; stop(); return; }   // tocó un ícono sin moverlo: sale del modo
      press = null;
    };
    document.addEventListener('pointerup', up, true);
    document.addEventListener('pointercancel', up, true);
    // El toque que sale del modo (o que tocó la ✕) no abre nada
    document.addEventListener('click', e => { if (Date.now() < swallowUntil) { swallowUntil = 0; e.preventDefault(); e.stopImmediatePropagation(); } }, true);
    P.stopEditIcons = stop;
  }
  /** «Más aplicaciones»: TODAS las apps. Mantener apretada una → anclarla al inicio (o quitarla). */
  function openMore() {
    const hidden = DX.wm.hiddenIcons ? DX.wm.hiddenIcons() : [];
    const tile = a => {
      const onHome = !hidden.includes(a.id);
      return h('button.ph-app-tile', { type: 'button', class: onHome ? 'ph-app-tile' : 'ph-app-tile off-home', on: {
        click: () => { closeSheet(); DX.wm.open(a.id); },
        contextmenu: e => { e.preventDefault(); e.stopPropagation(); DX.ui.menu(e.clientX, e.clientY, [
          { label: 'Abrir', icon: '▶', run: () => { closeSheet(); DX.wm.open(a.id); } },
          onHome
            ? { label: 'Desanclar del inicio', icon: '✕', danger: true, run: async () => { await DX.wm.setIconHidden(a.id, true); openMore(); } }
            : { label: 'Anclar al inicio', icon: '📌', run: async () => { await DX.wm.setIconHidden(a.id, false); openMore(); DX.ui.toast(`📌 «${a.title}» quedó en el inicio.`, 'ok'); } },
        ]); },
      } }, h('span.ph-app-icw', h('span.ph-app-ic', { html: U.uniqIds(a.icon) })), h('span', a.title));
    };
    openSheet('more', 'Más aplicaciones',
      h('div.ph-app-grid', DX.apps.list().map(tile)),
      h('p.ph-hint', 'Mantené apretada una app para anclarla al inicio o desanclarla.'));
  }

  /* ---------- Atrás (botón de la barra o el «atrás» de Android) ----------
     Cierra la hoja, el menú o el cuadro abierto; si no hay, vuelve de la app al inicio. Devuelve si hizo algo. */
  function goBack() {
    const menu = document.querySelector('.ctx-menu'), dlg = [...document.querySelectorAll('.dlg-back .dlg-x')].pop();
    if (menu) { menu.remove(); return true; }
    if (closeSheet()) return true;
    if (dlg) { dlg.click(); return true; }
    // Dentro de una app, primero su propio «volver» (por ejemplo, de una nota a la lista de Notas)
    const inApp = document.querySelector('#window-layer > .win.active:not(.minimized) [data-ph-back]');
    if (inApp && inApp.offsetParent) { inApp.click(); return true; }
    if (DX.wm.activeId && DX.wm.activeId()) { home(); return true; }
    return false;
  }
  let armed = false;
  function pushBack() { if (!armed && P.on) { history.pushState({ dxPhone: 1 }, ''); armed = true; } }
  function backButton() {
    window.addEventListener('popstate', () => {
      if (!P.on) return;
      armed = false;
      if (goBack()) { if (document.querySelector('.ctx-menu, .dlg-back, #ph-sheet') || (DX.wm.activeId && DX.wm.activeId())) pushBack(); return; }
      history.back();   // ya en el inicio: el «atrás» sale de verdad
    });
    // Cada vez que una app queda al frente, el próximo «atrás» vuelve al inicio
    document.getElementById('window-layer').addEventListener('pointerdown', () => { if (P.on) pushBack(); }, true);
  }

  /* ---------- 🔒 Pantalla de bloqueo ---------- */
  function lockScreen() {
    const hm = d => d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    const clock = h('b'), date = h('span');
    const cards = h('div.ph-lock-cards');
    const tick = () => { const d = new Date(); clock.textContent = hm(d); date.textContent = d.toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' }); };
    const card = (ic, title, sub) => h('div.ph-lock-card', h('span.ph-lock-ic', { html: DX.appIcons[ic] || '' }), h('div', h('b', title), h('small', sub)));
    function fill() {
      cards.replaceChildren();
      const tasks = S.all('tasks') || [];
      const todo = tasks.filter(t => !t.done);
      cards.append(card('tasks', 'Pendientes', todo.length ? `${todo.length} por hacer` : '¡Al día!'));
      const today = U.toISO ? U.toISO(new Date()) : new Date().toISOString().slice(0, 10);
      const next = todo.filter(t => t.dueDate && t.dueDate >= today).sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
      if (next) cards.append(card('calendar', 'Próxima entrega', `${next.title || 'Sin título'} · ${U.fmtDate ? U.fmtDate(next.dueDate) : next.dueDate}`));
      const subs = (S.all('folders') || []).filter(f => f.isSubject), g = S.setting('grades', {}) || {};
      if (subs.length) {
        const ok = subs.filter(f => Array.isArray(g[f.id]) && g[f.id].length && g[f.id].every(v => v === 'ap')).length;
        cards.append(card('drive', 'Materias', `${ok} de ${subs.length} aprobadas`));
      }
    }
    const knob = h('div.ph-knob', { 'aria-hidden': 'true' }, '➜');
    const slider = h('div.ph-slider', knob, h('span', 'deslizá para desbloquear'));
    const bubbles = h('div.ph-bubbles', { 'aria-hidden': 'true' });
    for (let i = 0; i < 12; i++) { const s = 8 + Math.random() * 24; bubbles.append(h('i', { style: { left: `${Math.random() * 100}%`, width: `${s}px`, height: `${s}px`, animationDuration: `${8 + Math.random() * 10}s`, animationDelay: `${-Math.random() * 18}s` } })); }
    const lock = h('div#ph-lock', { role: 'dialog', 'aria-label': 'Pantalla de bloqueo' }, bubbles,
      h('div.ph-clock', clock, date), cards, slider,
      h('button.ph-unlock-sr', { type: 'button', on: { click: () => unlock() } }, 'Desbloquear'));
    tick(); fill();
    const iv = setInterval(tick, 10000);
    document.body.append(lock);
    function unlock() { lock.classList.add('off'); clearInterval(iv); setTimeout(() => lock.remove(), 450); }
    knob.addEventListener('pointerdown', e => {
      e.preventDefault(); knob.setPointerCapture(e.pointerId);
      const sx0 = e.clientX, max = slider.clientWidth - knob.offsetWidth - 12;
      knob.style.transition = 'none';
      const mv = ev => { knob.style.transform = `translateX(${Math.max(0, Math.min(max, ev.clientX - sx0))}px)`; };
      const up = ev => {
        knob.removeEventListener('pointermove', mv); knob.removeEventListener('pointerup', up); knob.removeEventListener('pointercancel', up);
        knob.style.transition = '';
        if (ev.clientX - sx0 > max * 0.8) unlock(); else knob.style.transform = '';
      };
      knob.addEventListener('pointermove', mv); knob.addEventListener('pointerup', up); knob.addEventListener('pointercancel', up);
    });
  }

  /* ---------- ⚙ App «Configuración» (solo en el celular) ---------- */
  const TEXT_SIZES = [{ id: 1, label: 'Normal' }, { id: 1.15, label: 'Grande' }, { id: 1.3, label: 'Muy grande' }];
  const textScale = () => { const v = Number(S.setting('phoneTextScale', 1.15)); return TEXT_SIZES.some(t => t.id === v) ? v : 1.15; };
  const applyText = () => root.style.setProperty('--ph-zoom', String(textScale()));
  P.lockOn = () => S.setting('phoneLock', true) !== false;
  const GEAR = '<svg viewBox="0 0 64 64"><defs><linearGradient id="stg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f4f9ff"/><stop offset=".5" stop-color="#b9cde0"/><stop offset=".52" stop-color="#8fa9c2"/><stop offset="1" stop-color="#d3e3f2"/></linearGradient>' +
    '<radialGradient id="stc" cx=".5" cy=".4" r=".6"><stop offset="0" stop-color="#e6fbff"/><stop offset=".6" stop-color="#5cc3f2"/><stop offset="1" stop-color="#1c7fc9"/></radialGradient></defs>' +
    '<rect x="4" y="4" width="56" height="56" rx="15" fill="url(#stg)" stroke="#6d8aa6" stroke-width="2"/>' +
    '<g transform="translate(32 33)" fill="#fdfeff" stroke="#55708c" stroke-width="1.6">' +
    [0, 45, 90, 135, 180, 225, 270, 315].map(a => `<rect x="-4" y="-21" width="8" height="9" rx="2" transform="rotate(${a})"/>`).join('') +
    '<circle r="15"/></g><circle cx="32" cy="33" r="8" fill="url(#stc)" stroke="#1c6aa8" stroke-width="1.5"/>' +
    '<path d="M6 30C14 22 50 22 58 30V19A15 15 0 0 0 43 4H21A15 15 0 0 0 6 19z" fill="#fff" opacity=".5"/></svg>';

  function settingsApp(ctx) {
    const box = h('div.app.ph-settings');
    const sw = (on, run) => h('button.ph-switch', { type: 'button', role: 'switch', 'aria-checked': String(!!on), class: on ? 'ph-switch on' : 'ph-switch',
      // Se ve el cambio al instante; después se guarda (si falla, vuelve a como estaba)
      on: { click: async e => { const b = e.currentTarget; b.classList.toggle('on', !on); b.setAttribute('aria-checked', String(!on)); try { await run(!on); } finally { render(true); } } } }, h('i'));
    const row = (ic, title, sub, control) => h('div.ph-set-row', h('span.ph-set-ic', ic), h('div.ph-set-txt', h('b', title), sub ? h('small', sub) : null), control);
    const group = (title, ...rows) => h('section.ph-set-group', h('h3', title), h('div.ph-set-card', ...rows.filter(Boolean)));
    const go = (label, run) => h('button.ph-set-go', { type: 'button', on: { click: run } }, label, ' ›');
    // Se vuelve a dibujar SOLO si cambió algo: si se redibujara en cada toque (al enfocar la ventana),
    // el botón tocado desaparece antes de soltar el dedo y el toque no hace nada.
    let lastSig = null;
    function render(force) {
      const fab = S.setting('assistFab', true) !== false;
      const sig = JSON.stringify([fab, !!document.fullscreenElement, P.lockOn(), textScale(), DX.bunnySound ? DX.bunnySound.on() : 0, DX.bunnyCareOn ? DX.bunnyCareOn() : 0,
        DX.gsync ? [DX.gsync.enabled(), DX.gsync.state] : 0, DX.profiles ? [DX.profiles.list().length, DX.profiles.current] : 0]);
      if (!force && sig === lastSig) return;
      lastSig = sig;
      box.replaceChildren(
        group('Sistema',
          row('🖥', 'Versión del sistema', 'Pasar a bunnyOS Escritorio (la de la compu)', go('Cambiar', () => { try { localStorage.setItem('dxSystem', 'pc'); } catch (e) { /* nada */ } location.reload(); })),
          DX.profiles && DX.profiles.list().length > 1 ? row('👥', 'Perfil', DX.profiles.me().name || 'Perfil principal', h('select.ph-set-sel', { on: { change: e => DX.profiles.switchTo(e.target.value, { showLogin: false }) } },
            DX.profiles.list().map(p => h('option', { value: p.id, selected: p.id === DX.profiles.current }, p.name || 'Perfil principal')))) : null),
        group('Pantalla',
          row('⛶', 'Pantalla completa', 'Oculta la barra del navegador', sw(!!document.fullscreenElement, async () => { await DX.wm.toggleFullscreen(); })),
          row('🔒', 'Pantalla de bloqueo', 'Al abrir: hora, pendientes y «deslizá para desbloquear»', sw(P.lockOn(), v => S.setSetting('phoneLock', v))),
          row('🔠', 'Tamaño del texto', null, h('div.ph-seg', TEXT_SIZES.map(t => h('button', { type: 'button', class: t.id === textScale() ? 'on' : '',
            on: { click: e => { const seg = e.currentTarget.parentElement; seg.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === e.currentTarget)); root.style.setProperty('--ph-zoom', String(t.id)); S.setSetting('phoneTextScale', t.id).then(() => render(true)); } } }, t.label)))),
          row('🖼', 'Fondo de pantalla', null, go('Cambiar', () => DX.wm.wallpaperDialog()))),
        group('Pet',
          row('🐰', 'Conejito flotante', 'El pet en la pantalla de inicio', sw(fab, async v => { await S.setSetting('assistFab', v); if (DX.assistFab && DX.assistFab.sync) DX.assistFab.sync(); })),
          DX.bunnySound ? row('🔔', 'Sonido', 'Cuando el pet te habla', sw(DX.bunnySound.on(), v => DX.bunnySound.setOn(v))) : null,
          DX.setBunnyCare ? row('🧼', 'Cuidados', 'Hambre, limpieza, energía y diversión', sw(DX.bunnyCareOn(), v => DX.setBunnyCare(v))) : null),
        group('Datos',
          DX.gsync && DX.gsync.loggedIn() ? row('☁', 'Sincronizar ahora', 'Sube lo nuevo de este celular y trae lo de la compu (también se hace solo)', go('Sincronizar', async e => {
            const b = e && e.currentTarget; if (b) { b.disabled = true; b.textContent = '…'; }
            await DX.gsync.syncNow();
            if (b) { b.disabled = false; b.textContent = 'Sincronizar ›'; }
            DX.ui.toast(DX.gsync.state === 'ok' ? `☁ ${DX.gsync.msg || 'Todo al día.'}` : `☁ ${DX.gsync.msg || 'No se pudo sincronizar.'}`, DX.gsync.state === 'ok' ? 'ok' : 'error');
          })) : null,
          DX.gsync && DX.gsync.loggedIn() ? row('📂', 'Mis archivos en la nube', 'Ver, descargar o borrar', go('Abrir', () => DX.gsync.filesDialog())) : null,
          DX.gsync && DX.gsync.loggedIn() ? row('⏻', 'Cerrar sesión', DX.gsync.account(), go('Salir', () => DX.gsync.signOut())) : null,
          DX.backup ? row('💾', 'Copia de seguridad', 'Exportar o importar todo', go('Abrir', () => DX.backup.dialog())) : null));
    }
    render();
    const off = S.on(ch => { if (ch.has('settings:assistFab') || ch.has('settings:bunnyCareOn') || ch.has('settings:bunnySoundOn') || ch.has('settings:phoneTextScale') || ch.has('settings:phoneLock')) render(); });
    const fs = () => render();
    document.addEventListener('fullscreenchange', fs);
    ctx.body.append(box);
    return { onClose() { if (typeof off === 'function') off(); document.removeEventListener('fullscreenchange', fs); }, onFocus: () => render() };
  }
  if (root.classList.contains('dx-phone') && DX.apps && DX.apps.register) {
    DX.apps.register({ id: 'settings', title: 'Configuración', icon: GEAR, accent: '#7fa3c4', description: 'Pantalla completa, bloqueo, texto y más',
      size: { w: 420, h: 640 }, minSize: { w: 320, h: 300 }, create: settingsApp });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(init, 0));
  else setTimeout(init, 0);
})();
