/* =====================================================================
   👤 Pantalla de bienvenida (versión compu) y perfil.
   - Al abrir la página aparece una pantalla de inicio con tu foto de perfil, tu nombre,
     la hora y un botón para entrar al escritorio (una vez por pestaña; al recargar no se repite).
   - Tocando la foto la cambiás; tocando el nombre lo editás. Se usan también en el menú Inicio.
   - Perfil: ajuste 'profile' = { name } y la foto en el archivo 'profile-pic' (se sincronizan con Drive).
   - En el celular no aparece (ahí está la pantalla de bloqueo).
   ===================================================================== */
(function () {
  'use strict';
  const DX = window.DX, U = DX.util, h = U.h;
  const root = document.documentElement;
  const SEEN = 'dxWelcomed';
  const P = DX.profile = {};
  let picURL = null;

  P.name = () => ((DX.store.ready && DX.store.setting('profile', {})) || {}).name || '';
  P.picURL = async () => {
    if (!DX.store.ready) return null;
    const b = await DX.store.getBlob('profile-pic').catch(() => null);
    if (picURL) URL.revokeObjectURL(picURL);
    picURL = b ? URL.createObjectURL(b) : null;
    return picURL;
  };
  /** Dibuja el avatar (foto o el conejito por defecto) dentro de un elemento. */
  P.paintAvatar = async el => {
    const url = await P.picURL();
    el.replaceChildren(url ? h('img', { src: url, alt: 'Foto de perfil' }) : h('span.wl-defava', { html: U.uniqIds(DX.appIcons.assistant || '') }));
  };
  P.pickPhoto = () => new Promise(resolve => {
    const input = h('input', { type: 'file', accept: 'image/*', hidden: true });
    input.addEventListener('change', async () => {
      const f = input.files[0]; input.remove(); if (!f) { resolve(false); return; }
      await DX.store.put('blobs', { id: 'profile-pic', blob: f });
      DX.ui.toast('📷 Foto de perfil actualizada.', 'ok'); resolve(true); paintAll();
    });
    document.body.append(input); input.click();
  });
  P.editName = async () => {
    const v = await DX.ui.prompt({ title: 'Tu nombre', icon: '👤', label: '¿Cómo querés que te salude?', value: P.name(), placeholder: 'Tu nombre', okLabel: 'Guardar' });
    if (v == null) return false;
    await DX.store.setSetting('profile', { ...(DX.store.setting('profile', {}) || {}), name: v.slice(0, 40) });
    paintAll(); return true;
  };
  P.welcomeOn = () => DX.store.setting('welcomeOn', true) !== false;

  /* ---------- Menú Inicio: tu foto y tu nombre ---------- */
  function paintStartMenu() {
    const box = document.querySelector('#start-menu .sm-user'); if (!box) return;
    let ava = box.querySelector('.sm-avatar');
    if (!box.dataset.wl) {
      box.dataset.wl = '1';
      ava.title = 'Cambiar la foto de perfil'; ava.style.cursor = 'pointer'; ava.addEventListener('click', () => P.pickPhoto());
      const b = box.querySelector('b'); b.title = 'Cambiar tu nombre'; b.style.cursor = 'pointer'; b.addEventListener('click', () => P.editName());
    }
    ava.classList.add('wl-ava-sm'); P.paintAvatar(ava);
    box.querySelector('b').textContent = P.name() || 'Mi escritorio de estudio';
  }
  const repaint = new Set();
  function paintAll() { paintStartMenu(); for (const fn of repaint) fn(); }

  /* ---------- Pantalla de bienvenida (estilo inicio de sesión) ---------- */
  function show() {
    const ava = h('button.wl-ava', { type: 'button', title: 'Tocá para cambiar tu foto de perfil', on: { click: () => P.pickPhoto() } }, h('span.wl-ava-in'));
    const name = h('div.wl-name');
    const go = h('button.wl-go', { type: 'button', 'aria-label': 'Entrar al escritorio', title: 'Entrar (Enter)', disabled: true, on: { click: () => enter() } }, h('span', '➜'));
    const field = h('button.wl-field', { type: 'button', disabled: true, on: { click: () => enter() } }, 'Entrar al escritorio');
    const change = h('button.wl-link', { type: 'button', on: { click: () => P.editName() } }, 'Cambiar nombre');
    const status = h('div.wl-status', 'Preparando tu escritorio…');
    const skipBox = h('input', { type: 'checkbox', on: { change: e => { DX.store.setSetting('welcomeOn', !e.target.checked); try { localStorage.setItem('dxWelcomeOff', e.target.checked ? '1' : ''); } catch (er) { /* nada */ } } } });
    const pop = h('div.wl-pop', { hidden: true }, h('label', skipBox, ' No mostrar esta pantalla al abrir'));
    const opts = h('button.wl-round.wl-opts', { type: 'button', title: 'Opciones', 'aria-label': 'Opciones', on: { click: e => { e.stopPropagation(); pop.hidden = !pop.hidden; } } }, '⚙');
    const full = h('button.wl-round.wl-full', { type: 'button', title: 'Entrar en pantalla completa', 'aria-label': 'Entrar en pantalla completa', disabled: true,
      on: { click: () => { try { document.documentElement.requestFullscreen(); } catch (e) { /* sin pantalla completa */ } enter(); } } }, '⛶');
    const sparks = h('div.wl-sparks', { 'aria-hidden': 'true' });
    for (let i = 0; i < 22; i++) sparks.append(h('i', { style: { left: `${Math.random() * 100}%`, top: `${Math.random() * 70}%`, animationDelay: `${-Math.random() * 6}s`, transform: `scale(${0.5 + Math.random()})` } }));
    const swoosh = h('div.wl-swoosh', { 'aria-hidden': 'true', html: `<svg viewBox="0 0 1600 900" preserveAspectRatio="none">
      <defs><linearGradient id="wlg1" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".45" stop-color="#fff" stop-opacity=".55"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
      <linearGradient id="wlg2" x1="0" x2="1"><stop offset="0" stop-color="#bfe8ff" stop-opacity="0"/><stop offset=".6" stop-color="#bfe8ff" stop-opacity=".35"/><stop offset="1" stop-color="#bfe8ff" stop-opacity="0"/></linearGradient></defs>
      <path d="M-40 150 C 380 40, 760 120, 1640 330" stroke="url(#wlg1)" stroke-width="2.2" fill="none"/>
      <path d="M-40 175 C 420 80, 820 150, 1640 380" stroke="url(#wlg2)" stroke-width="1.2" fill="none"/>
      <path d="M-40 760 C 420 640, 900 860, 1640 600" stroke="url(#wlg1)" stroke-width="1.6" fill="none"/>
      <path d="M-40 800 C 500 690, 980 900, 1640 660" stroke="url(#wlg2)" stroke-width="40" fill="none" opacity=".25"/>
      <path d="M700 900 C 1000 700, 1300 560, 1640 520" stroke="url(#wlg2)" stroke-width="90" fill="none" opacity=".18"/></svg>` });
    const el = h('div#dx-welcome', { role: 'dialog', 'aria-label': 'Bienvenida', on: { click: () => { pop.hidden = true; } } },
      h('div.wl-bg'), h('div.wl-glow'), swoosh, sparks,
      h('div.wl-bunny', { 'aria-hidden': 'true', html: U.uniqIds(DX.appIcons.assistant || '') }),
      h('div.wl-center', ava, name, h('div.wl-entry', field, go), change, status),
      h('div.wl-brand', h('span.wl-logo', { html: U.uniqIds(DX.appIcons.dictadoxd || '') }), h('span', 'DictadoXD ', h('b', 'Escritorio'))),
      opts, pop, full);
    document.body.append(el);
    const fill = () => {
      P.paintAvatar(ava.firstChild);
      name.textContent = P.name() || 'Mi escritorio';
      change.textContent = P.name() ? 'Cambiar nombre' : 'Poner tu nombre';
    };
    repaint.add(fill);
    const onKey = e => { if (e.key === 'Enter' && !go.disabled && !document.querySelector('.dlg-back')) { e.preventDefault(); enter(); } };
    document.addEventListener('keydown', onKey, true);
    // Cuando el escritorio terminó de cargar: se muestran tus datos y se habilita «Entrar»
    const ready = () => {
      if (!root.classList.contains('dx-ready')) { setTimeout(ready, 60); return; }
      fill(); paintStartMenu();
      skipBox.checked = !P.welcomeOn();
      go.disabled = field.disabled = full.disabled = false; status.textContent = '';
      go.focus({ preventScroll: true });
    };
    ready();
    function enter() {
      if (el.classList.contains('out')) return;
      try { sessionStorage.setItem(SEEN, '1'); } catch (e) { /* nada */ }
      status.textContent = 'Bienvenida/o…';
      el.classList.add('out');
      document.removeEventListener('keydown', onKey, true);
      setTimeout(() => { repaint.delete(fill); el.remove(); }, 650);
    }
  }

  // ¿Se muestra? Solo en la compu, una vez por pestaña y si no la desactivaste.
  const seen = (() => { try { return sessionStorage.getItem(SEEN) === '1'; } catch (e) { return false; } })();
  const isPhone = () => root.classList.contains('dx-phone');
  const off = (() => { try { return localStorage.getItem('dxWelcomeOff') === '1'; } catch (e) { return false; } })();
  if (!isPhone() && !seen && !off) {
    show();
    // Si la desactivaste, se va sola apenas carga
    const check = () => {
      if (!root.classList.contains('dx-ready')) { setTimeout(check, 60); return; }
      if (!P.welcomeOn()) { const el = document.getElementById('dx-welcome'); if (el) el.remove(); }
    };
    check();
  }
  // Menú Inicio con tu foto y nombre (también si no se mostró la bienvenida)
  const sm = () => { if (!root.classList.contains('dx-ready')) { setTimeout(sm, 80); return; } paintStartMenu();
    DX.store.on(ch => { if (ch.has('settings:profile')) paintAll(); }); };
  sm();
})();
