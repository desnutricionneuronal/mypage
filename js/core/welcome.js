/* =====================================================================
   👤 Pantalla de inicio de sesión (versión compu), perfil y contraseña.
   - Cada vez que abrís (o recargás) la página aparece la pantalla de inicio con tu foto de perfil y tu nombre.
   - Tocando la foto la cambiás; «Cambiar nombre» edita tu nombre. Se usan también en el menú Inicio.
   - Contraseña opcional (menú Inicio › 🔒 Contraseña): si hay una, para entrar hay que escribirla.
     Se guarda solo una huella (SHA-256 con sal), nunca la contraseña. Es un candado para que nadie
     curiosee tu escritorio: no cifra tus datos.
   - Perfil: ajuste 'profile' = { name }, foto en el archivo 'profile-pic'; contraseña en 'loginPass' = { salt, hash, hint }.
   - En el celular no aparece (ahí está la pantalla de bloqueo).
   ===================================================================== */
(function () {
  'use strict';
  const DX = window.DX, U = DX.util, h = U.h;
  const root = document.documentElement;
  const P = DX.profile = {};
  const PR = DX.profiles || { current: '', sfx: '', list: () => [{ id: '' }], me: () => ({}), updateMe() {}, switchTo() { location.reload(); }, create: () => null };
  const LS_OFF = 'dxWelcomeOff' + PR.sfx, LS_PASS = 'dxHasPass' + PR.sfx;
  const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const lsSet = (k, v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch (e) { /* nada */ } };
  let picURL = null;

  P.name = () => ((DX.store.ready && DX.store.setting('profile', {})) || {}).name || PR.me().name || '';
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
    // Sin foto: el conejito sobre un cielo celeste que llena todo el cuadro (sin bordes del ícono)
    const bunny = DX.bunnyReadingImg || DX.bunnyHeadsetImg || DX.bunnyIdleImg;
    el.replaceChildren(url ? h('img', { src: url, alt: 'Foto de perfil' })
      : bunny ? h('span.wl-defava.wl-defbunny', { class: bunny === DX.bunnyReadingImg ? 'wl-defava wl-defbunny wl-bust' : 'wl-defava wl-defbunny' }, h('img', { src: bunny, alt: '', draggable: 'false' }))
      : h('span.wl-defava', { html: U.uniqIds(DX.appIcons.assistant || '') }));
  };
  P.pickPhoto = () => new Promise(resolve => {
    const input = h('input', { type: 'file', accept: 'image/*', hidden: true });
    input.addEventListener('change', async () => {
      const f = input.files[0]; input.remove(); if (!f) { resolve(false); return; }
      await DX.store.put('blobs', { id: 'profile-pic', blob: f });
      PR.updateMe({ pic: await thumb(f) });
      DX.ui.toast('📷 Foto de perfil actualizada.', 'ok'); resolve(true); paintAll();
    });
    document.body.append(input); input.click();
  });
  P.editName = async () => {
    const v = await DX.ui.prompt({ title: 'Tu nombre', icon: '👤', label: '¿Cómo querés que te salude?', value: P.name(), placeholder: 'Tu nombre', okLabel: 'Guardar' });
    if (v == null) return false;
    await DX.store.setSetting('profile', { ...(DX.store.setting('profile', {}) || {}), name: v.slice(0, 40) });
    PR.updateMe({ name: v.slice(0, 40) });
    paintAll(); return true;
  };
  /** Foto chiquita (96 px, cuadrada) para mostrar el perfil en la lista sin abrir su base. */
  function thumb(blob) {
    return new Promise(resolve => {
      const img = new Image(), url = URL.createObjectURL(blob);
      img.onload = () => {
        const c = document.createElement('canvas'); c.width = c.height = 96;
        const s = Math.min(img.naturalWidth, img.naturalHeight);
        c.getContext('2d').drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, 96, 96);
        URL.revokeObjectURL(url); try { resolve(c.toDataURL('image/jpeg', 0.82)); } catch (e) { resolve(''); }
      };
      img.onerror = () => { URL.revokeObjectURL(url); resolve(''); };
      img.src = url;
    });
  }
  /** Al cargar: deja al día el nombre y la foto chiquita de este perfil en la lista de perfiles. */
  async function syncMe() {
    const patch = { name: P.name() };
    if (!PR.me().pic) { const b = await DX.store.getBlob('profile-pic').catch(() => null); if (b) patch.pic = await thumb(b); }
    PR.updateMe(patch);
  }
  /** Avatar de otro perfil (de la lista): su foto chiquita o el conejito. */
  const paintListAvatar = (el, p) => {
    const bunny = DX.bunnyReadingImg || DX.bunnyHeadsetImg || DX.bunnyIdleImg;
    el.replaceChildren(p.pic ? h('img', { src: p.pic, alt: '' }) : bunny ? h('span.wl-defava.wl-defbunny', { class: bunny === DX.bunnyReadingImg ? 'wl-defava wl-defbunny wl-bust' : 'wl-defava wl-defbunny' }, h('img', { src: bunny, alt: '', draggable: 'false' })) : h('span.wl-defava', { html: U.uniqIds(DX.appIcons.assistant || '') }));
  };

  /* ---------- 👥 Nuevo perfil / cambiar de perfil (menú Inicio) ---------- */
  P.newProfile = async () => {
    const v = await DX.ui.prompt({ title: 'Nuevo perfil', icon: '👤', label: 'Nombre del perfil nuevo (tiene sus propios pendientes, notas, archivos y ajustes)', placeholder: 'Nombre', okLabel: 'Crear y entrar' });
    if (!v) return;
    const id = PR.create(v); if (id) PR.switchTo(id);
  };
  P.switchProfile = () => { try { sessionStorage.setItem('dxPickProfile', '1'); } catch (e) { /* nada */ } PR.switchTo(PR.current); };
  P.manyProfiles = () => PR.list().length > 1;
  P.welcomeOn = () => DX.store.setting('welcomeOn', true) !== false;

  /* ---------- 🔒 Contraseña ---------- */
  const passRec = () => (DX.store.ready && DX.store.setting('loginPass', null)) || null;
  P.hasPass = () => !!(passRec() && passRec().hash);
  async function digest(salt, pass) {
    const data = new TextEncoder().encode(`${salt}:${pass}`);
    if (window.crypto && crypto.subtle) {
      const buf = await crypto.subtle.digest('SHA-256', data);
      return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
    }
    let x = 2166136261; for (const b of data) { x ^= b; x = Math.imul(x, 16777619) >>> 0; } return `f${x.toString(16)}`;   // sin crypto.subtle (raro)
  }
  P.checkPass = async pass => { const r = passRec(); return !r || !r.hash || (await digest(r.salt, pass)) === r.hash; };
  async function setPass(pass, hint) {
    if (!pass) { await DX.store.setSetting('loginPass', null); lsSet(LS_PASS, ''); return; }
    const salt = [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join('');
    await DX.store.setSetting('loginPass', { salt, hash: await digest(salt, pass), hint: (hint || '').slice(0, 80) });
    lsSet(LS_PASS, '1');
  }
  /** Menú Inicio › 🔒 Contraseña: poner, cambiar o quitar la contraseña de la pantalla de inicio. */
  P.passDialog = () => {
    const has = P.hasPass();
    const inp = (ph, type = 'password') => h('input.inp', { type, placeholder: ph, autocomplete: 'new-password' });
    const cur = inp('Tu contraseña de ahora'), nw = inp(has ? 'Nueva contraseña' : 'Contraseña'), rep = inp('Repetila'), hint = inp('Algo que te la recuerde (opcional)', 'text');
    hint.value = (has && passRec().hint) || '';
    const err = h('p.gs-warn', { hidden: true });
    const fail = m => { err.textContent = m; err.hidden = false; return false; };
    const body = h('div.wl-passdlg',
      h('p.dlg-msg', has ? 'Tu pantalla de inicio tiene contraseña. Podés cambiarla o quitarla.' : 'Con una contraseña, cada vez que abras la página vas a tener que escribirla para entrar.'),
      has ? h('label.fld', h('span', 'Contraseña actual'), cur) : null,
      h('label.fld', h('span', has ? 'Nueva contraseña' : 'Contraseña'), nw),
      h('label.fld', h('span', 'Repetila'), rep),
      h('label.fld', h('span', 'Pista'), hint),
      h('p.small', '⚠ Si te la olvidás no se puede recuperar: anotá una pista que solo vos entiendas.'),
      err);
    const verifyCur = async () => { if (has && !(await P.checkPass(cur.value))) { cur.focus(); return fail('La contraseña actual no es correcta.'); } return true; };
    DX.ui.dialog({ title: 'Contraseña', icon: '🔒', width: 420, body, actions: [
      { label: 'Cancelar' },
      has ? { label: 'Quitar contraseña', kind: 'danger', run: async () => {
        if (!(await verifyCur())) return false;
        await setPass(''); DX.ui.toast('🔓 Ya no hace falta contraseña para entrar.', 'ok');
      } } : null,
      { label: 'Guardar', kind: 'primary', run: async () => {
        if (!(await verifyCur())) return false;
        if (nw.value.length < 3) { nw.focus(); return fail('La contraseña tiene que tener al menos 3 caracteres.'); }
        if (nw.value !== rep.value) { rep.focus(); return fail('Las dos contraseñas no coinciden.'); }
        await setPass(nw.value, hint.value.trim()); DX.ui.toast('🔒 Listo: la próxima vez vas a entrar con tu contraseña.', 'ok');
      } },
    ].filter(Boolean) });
  };

  /* ---------- Menú Inicio: tu foto (con el mismo marco de vidrio) y tu nombre ---------- */
  function paintStartMenu() {
    const box = document.querySelector('#start-menu .sm-user'); if (!box) return;
    const ava = box.querySelector('.sm-avatar');
    if (!box.dataset.wl) {
      box.dataset.wl = '1';
      ava.title = 'Cambiar la foto de perfil'; ava.style.cursor = 'pointer'; ava.addEventListener('click', () => P.pickPhoto());
      const b = box.querySelector('b'); b.title = 'Cambiar tu nombre'; b.style.cursor = 'pointer'; b.addEventListener('click', () => P.editName());
      ava.classList.add('wl-mini');
      ava.replaceChildren(h('span.wl-ava-in'), frameEl());
    }
    P.paintAvatar(ava.querySelector('.wl-ava-in'));
    box.querySelector('b').textContent = P.name() || 'Mi escritorio de estudio';
  }
  const repaint = new Set();
  function paintAll() { paintStartMenu(); for (const fn of repaint) fn(); }

  /** Contorno del marco (150×150): lados gorditos, curvos hacia afuera, y esquinas redondeadas que se
      unen suave con los lados (sin puntas que sobresalgan). a = margen, rc = radio de la esquina, h = cuánto se curvan los lados. */
  function frameShape(a, rc = 9, h = 6, L = 40) {
    const b = 150 - a, k = rc * 0.55;
    const nrm = (x, y) => { const m = Math.hypot(x, y); return [x / m, y / m]; };
    const [ex, ey] = nrm(L, h), [sx, sy] = nrm(h, L);
    // Lado de arriba + esquina de arriba a la derecha, como curvas cúbicas [c1, c2, punto]
    const segs = [
      [[a + rc + L, a - h], [b - rc - L, a - h], [b - rc, a]],
      [[b - rc + k * ex, a + k * ey], [b - k * sx, a + rc - k * sy], [b, a + rc]],
    ];
    const rot = ([x, y], n) => { for (let i = 0; i < n; i++) [x, y] = [150 - y, x]; return [x, y]; };   // girar 90° alrededor del centro
    const f = p => `${p[0].toFixed(2)} ${p[1].toFixed(2)}`;
    let d = `M${f([a + rc, a])}`;
    for (let r = 0; r < 4; r++) for (const s of segs) d += `C${s.map(p => f(rot(p, r))).join(' ')}`;
    return `${d}Z`;
  }
  /** Marco de vidrio (SVG) para cualquier foto de perfil: pantalla de inicio, menú Inicio y lista de perfiles. */
  let frameN = 0;
  function frameEl() {
    const n = ++frameN;
    return h('span.wl-frame', { 'aria-hidden': 'true', html: `<svg viewBox="0 0 150 150"><defs>
        <linearGradient id="wlfrF${n}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset=".46" stop-color="#e6f1fa" stop-opacity=".85"/><stop offset=".5" stop-color="#c6dcee" stop-opacity=".8"/><stop offset="1" stop-color="#eef6fd" stop-opacity=".92"/></linearGradient>
        <linearGradient id="wlfrG${n}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".75"/><stop offset=".4" stop-color="#fff" stop-opacity=".15"/><stop offset=".42" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>
        <path d="${frameShape(3)}" fill="url(#wlfrF${n})" stroke="rgba(25,60,100,.6)" stroke-width="1"/>
        <path d="${frameShape(4.6, 8, 5.4)}" fill="url(#wlfrG${n})" stroke="rgba(255,255,255,.9)" stroke-width="1"/></svg>` });
  }

  /* ---------- Pantalla de inicio de sesión ---------- */
  function show() {
    root.classList.add('wl-on');   // los cuadros (cambiar nombre, avisos) se ven encima de esta pantalla
    let locked = false;            // true = hay contraseña y todavía no la escribiste
    // 👤 Cuenta (gmail + contraseña de Supabase): sin sesión abierta, hay que entrar (o crear la cuenta) para pasar
    const G = DX.gsync;
    let needAcct = !!(G && !G.loggedIn());
    // Tocar la foto: con más de un perfil, elegís con cuál entrar; con uno solo, cambiás la foto
    const ava = h('button.wl-ava', { type: 'button', on: { click: e => { e.stopPropagation(); if (P.manyProfiles()) openPicker(); else if (!locked) P.pickPhoto(); } } }, h('span.wl-ava-in'), frameEl());
    const picker = h('div.wl-picker', { hidden: true, on: { click: e => e.stopPropagation() } });
    function openPicker() {
      const tiles = PR.list().map(p => {
        const inner = h('span.wl-ava-in'); paintListAvatar(inner, p);
        if (p.id === PR.current) P.paintAvatar(inner);
        return h('button.wl-ptile', { type: 'button', class: p.id === PR.current ? 'wl-ptile on' : 'wl-ptile', title: p.id === PR.current ? 'Este perfil' : `Entrar como ${p.name || 'Perfil principal'}`,
          on: { click: () => { if (p.id === PR.current) closePicker(); else PR.switchTo(p.id); } } },
        h('span.wl-ava.wl-mini', inner, frameEl()), h('span.wl-pname', p.name || (p.id ? 'Perfil' : 'Perfil principal')));
      });
      picker.replaceChildren(h('div.wl-ptitle', 'Elegí tu perfil'), h('div.wl-prow', tiles),
        h('div.wl-pacts',
          !locked ? h('button.wl-link', { type: 'button', on: { click: () => { closePicker(); P.pickPhoto(); } } }, '📷 Cambiar mi foto') : null,
          h('button.wl-link', { type: 'button', on: { click: () => P.newProfile() } }, '＋ Nuevo perfil'),
          h('button.wl-link', { type: 'button', on: { click: () => closePicker() } }, 'Cerrar')));
      picker.hidden = false; el.classList.add('picking');
    }
    function closePicker() { picker.hidden = true; el.classList.remove('picking'); }
    const name = h('div.wl-name');
    const go = h('button.wl-go', { type: 'button', 'aria-label': 'Entrar al escritorio', title: 'Entrar (Enter)', disabled: true, on: { click: () => tryEnter() } }, h('span', '➜'));
    const field = h('button.wl-field', { type: 'button', disabled: true, on: { click: () => tryEnter() } }, 'Entrar al escritorio');
    const pass = h('input.wl-field.wl-pass', { type: 'password', placeholder: 'Contraseña', autocomplete: 'current-password', 'aria-label': 'Contraseña', hidden: true });
    const change = h('button.wl-link', { type: 'button', on: { click: () => { if (!locked) P.editName(); } } }, 'Cambiar nombre');
    const mail = h('input.wl-field.wl-mail', { type: 'email', placeholder: 'Tu gmail', autocomplete: 'username', 'aria-label': 'Gmail', spellcheck: false, hidden: true });
    const apass = h('input.wl-field.wl-pass', { type: 'password', placeholder: 'Contraseña', autocomplete: 'current-password', 'aria-label': 'Contraseña de tu cuenta', hidden: true });
    const mailRow = h('div.wl-entry.wl-mailrow', { hidden: true }, mail);
    const createBtn = h('button.wl-link.wl-create', { type: 'button', hidden: true, on: { click: () => doSignup() } }, '¿Querés crear una cuenta con este gmail?');
    const newAcct = h('button.wl-link', { type: 'button', hidden: true, on: { click: () => doSignup() } }, 'Crear una cuenta nueva');
    const offline = h('button.wl-link', { type: 'button', hidden: true, on: { click: () => { needAcct = false; leave(); } } }, 'Entrar sin conexión (sin sincronizar)');
    const status = h('div.wl-status', 'Preparando tu escritorio…');
    const skipBox = h('input', { type: 'checkbox', on: { change: e => { DX.store.setSetting('welcomeOn', !e.target.checked); lsSet(LS_OFF, e.target.checked ? '1' : ''); } } });
    const skipRow = h('label', skipBox, ' No mostrar esta pantalla al abrir');
    // ⚙ Sistema: versión compu o versión celular (Android) de bunnyOS
    const sysNow = root.classList.contains('dx-phone') ? 'phone' : 'pc';
    const sysBtn = (v, label) => h('button.wl-sys', { type: 'button', class: v === sysNow ? 'wl-sys on' : 'wl-sys', on: { click: () => {
      if (v === sysNow) return;
      try { localStorage.setItem('dxSystem', v); } catch (e) { /* nada */ }
      location.reload();
    } } }, label);
    const pop = h('div.wl-pop', { hidden: true, on: { click: e => e.stopPropagation() } },
      h('div.wl-pop-t', 'Sistema'), h('div.wl-sysrow', sysBtn('pc', '🖥 bunnyOS Escritorio'), sysBtn('phone', '📱 bunnyOS Celular')),
      h('div.wl-pop-t', 'Pantalla'), h('button.wl-sys.wl-fsbtn', { type: 'button', on: { click: () => { pop.hidden = true; toggleFs(); } } }, '⛶ Pantalla completa'),
      h('div.wl-pop-t', 'Pantalla de inicio'), skipRow);
    const toggleFs = () => { try { if (document.fullscreenElement) document.exitFullscreen(); else root.requestFullscreen(); } catch (e) { /* sin pantalla completa */ } };
    const opts = h('button.wl-round.wl-opts', { type: 'button', title: 'Opciones', 'aria-label': 'Opciones', on: { click: e => { e.stopPropagation(); pop.hidden = !pop.hidden; } } }, '⚙');
    // ⏻ Botón rojo: cerrar sesión de tu cuenta
    const full = h('button.wl-round.wl-full', { type: 'button', title: 'Cerrar sesión', 'aria-label': 'Cerrar sesión', disabled: true,
      on: { click: () => { if (G && G.loggedIn()) { status.textContent = 'Cerrando sesión…'; G.signOut(); } } } }, '⏻');
    // ✨ Estrellitas que titilan y polvo de luz que flota despacio
    const sparks = h('div.wl-sparks', { 'aria-hidden': 'true' });
    for (let i = 0; i < 40; i++) sparks.append(h('i', { style: { left: `${Math.random() * 100}%`, top: `${Math.random() * 90}%`, animationDelay: `${-Math.random() * 6}s`, animationDuration: `${2.5 + Math.random() * 4}s`, transform: `scale(${0.3 + Math.random() * 0.6})` } }));
    const motes = h('div.wl-motes', { 'aria-hidden': 'true' });
    for (let i = 0; i < 70; i++) { const s = 1.5 + Math.random() * 2.5; motes.append(h('i', { style: { left: `${Math.random() * 100}%`, top: `${Math.random() * 100}%`, width: `${s}px`, height: `${s}px`, '--o': `${0.35 + Math.random() * 0.6}`, '--dx': `${-40 + Math.random() * 80}px`, '--dy': `${-30 - Math.random() * 70}px`, animationDuration: `${9 + Math.random() * 14}s, ${2 + Math.random() * 3}s`, animationDelay: `${-Math.random() * 20}s, ${-Math.random() * 4}s` } })); }
    const swoosh = h('div.wl-swoosh', { 'aria-hidden': 'true', html: `<svg viewBox="0 0 1600 900" preserveAspectRatio="none">
      <defs><linearGradient id="wlg1" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".45" stop-color="#fff" stop-opacity=".8"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
      <linearGradient id="wlg2" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".6" stop-color="#fff" stop-opacity=".45"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>
      <path d="M-40 150 C 380 40, 760 120, 1640 330" stroke="url(#wlg1)" stroke-width="2.4" fill="none"/>
      <path d="M-40 175 C 420 80, 820 150, 1640 380" stroke="url(#wlg2)" stroke-width="1.3" fill="none"/>
      <path d="M-40 760 C 420 640, 900 860, 1640 600" stroke="url(#wlg1)" stroke-width="1.8" fill="none"/>
      <path d="M-40 800 C 500 690, 980 900, 1640 660" stroke="url(#wlg2)" stroke-width="44" fill="none" opacity=".3"/>
      <path d="M700 900 C 1000 700, 1300 560, 1640 520" stroke="url(#wlg2)" stroke-width="100" fill="none" opacity=".22"/></svg>` });
    const el = h('div#dx-welcome', { role: 'dialog', 'aria-label': 'Inicio de sesión', on: { click: () => { pop.hidden = true; } } },
      h('div.wl-bg'), h('div.wl-glow'), swoosh, motes, sparks,
      h('div.wl-center', ava, name, mailRow, h('div.wl-entry', field, pass, apass, go), change, status, createBtn, newAcct, offline),
      h('div.wl-brand', (DX.bunnyReadingImg ? h('span.wl-logo.wl-logo-read', h('img', { src: DX.bunnyReadingImg, alt: '', draggable: 'false' })) : h('span.wl-logo', { html: U.uniqIds(DX.appIcons.assistant || '') })), h('span', 'bunny', h('b', 'OS'))),
      opts, pop, full, picker);
    document.body.append(el);
    // 🖼 Fondo con tu imagen (si está): reemplaza el degradé y las líneas dibujadas
    if (DX.welcomeBg) { el.querySelector('.wl-bg').style.backgroundImage = `url("${DX.welcomeBg}")`; el.classList.add('wl-photo'); }
    const fill = () => {
      P.paintAvatar(ava.firstChild);
      name.textContent = needAcct ? 'Iniciá sesión' : (P.name() || 'Mi escritorio');
      change.textContent = P.name() ? 'Cambiar nombre' : 'Poner tu nombre';
      change.hidden = locked || needAcct;
    };
    repaint.add(fill);
    const onKey = e => { if (e.key === 'Enter' && !go.disabled && !document.querySelector('.dlg-back')) { e.preventDefault(); tryEnter(); } };
    document.addEventListener('keydown', onKey, true);
    // Cuando el escritorio terminó de cargar: se muestran tus datos y se habilita «Entrar»
    const ready = () => {
      if (!root.classList.contains('dx-ready')) { setTimeout(ready, 60); return; }
      locked = P.hasPass(); lsSet(LS_PASS, locked ? '1' : ''); syncMe();
      fill(); paintStartMenu();
      skipBox.checked = !P.welcomeOn();
      if (locked) { skipBox.checked = false; skipBox.disabled = true; skipRow.title = 'Con contraseña, esta pantalla siempre aparece'; }
      field.hidden = locked || needAcct; pass.hidden = !locked || needAcct;
      mailRow.hidden = mail.hidden = apass.hidden = newAcct.hidden = !needAcct;
      full.hidden = needAcct;
      if (needAcct) { el.classList.add('wl-acct'); mail.value = (G.ownerEmail && G.ownerEmail()) || G.account() || ''; }
      if (G && G.callbackError) { status.textContent = G.callbackError; G.callbackError = ''; }
      ava.title = P.manyProfiles() ? 'Tocá para elegir otro perfil' : (locked ? '' : 'Tocá para cambiar tu foto de perfil'); ava.classList.toggle('locked', locked && !P.manyProfiles());
      let pick = false; try { pick = sessionStorage.getItem('dxPickProfile') === '1'; sessionStorage.removeItem('dxPickProfile'); } catch (e) { /* nada */ }
      if (pick && P.manyProfiles()) openPicker();
      go.disabled = field.disabled = full.disabled = false; if (status.textContent === 'Preparando tu escritorio…') status.textContent = '';
      (needAcct ? (mail.value ? apass : mail) : locked ? pass : go).focus({ preventScroll: true });
    };
    ready();
    const shake = () => { const e = el.querySelector('.wl-entry:not(.wl-mailrow)'); e.classList.remove('shake'); void el.offsetWidth; e.classList.add('shake'); };
    const busy = on => { go.disabled = on; createBtn.disabled = newAcct.disabled = on; };
    const fields = () => {
      const m = mail.value.trim(), p = apass.value;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m)) { status.textContent = 'Escribí tu gmail.'; mail.focus(); return null; }
      if (!p) { status.textContent = 'Escribí tu contraseña.'; apass.focus(); return null; }
      return [m, p];
    };
    function showNet(msg) { status.textContent = msg; offline.hidden = false; }
    async function doLogin() {
      const v = fields(); if (!v) return;
      createBtn.hidden = offline.hidden = true; busy(true); status.textContent = 'Entrando…';
      const r = await G.signIn(...v);
      busy(false);
      if (r.ok) return loggedIn();
      if (r.code === 'net') return showNet(r.error);
      status.textContent = r.error;
      if (r.code === 'bad') { createBtn.hidden = false; apass.select(); }
      shake();
    }
    async function doSignup() {
      const v = fields(); if (!v) return;
      if (v[1].length < 6) { status.textContent = 'Para crear la cuenta, la contraseña tiene que tener al menos 6 caracteres.'; apass.focus(); return; }
      createBtn.hidden = offline.hidden = true; busy(true); status.textContent = 'Creando tu cuenta…';
      const r = await G.signUp(...v);
      busy(false);
      if (r.ok) return loggedIn();
      if (r.confirm) { status.textContent = `¡Cuenta creada! Te mandamos un mail a ${v[0]} para confirmarla: abrilo, tocá el link y después entrá acá con tu gmail y contraseña.`; apass.value = ''; return; }
      if (r.code === 'net') return showNet(r.error);
      status.textContent = r.error; shake();
    }
    async function loggedIn() {
      let wipe = false;
      if (G.ownerMismatch()) {
        wipe = await DX.ui.confirm({ title: 'Otra cuenta', icon: '👤', okLabel: 'Borrar de acá y entrar',
          message: `En este dispositivo están los datos de otra cuenta (${G.ownerEmail() || 'otro gmail'}). Para entrar con la tuya se borran de acá (siguen guardados en la nube de esa cuenta).` });
        if (!wipe) { status.textContent = 'Cerrando sesión…'; G.signOut(); return; }
      }
      busy(true); status.textContent = 'Trayendo tus datos…';
      await G.afterLogin({ wipe });
      if (!P.name()) { const n = (G.account() || '').split('@')[0]; if (n) { await DX.store.setSetting('profile', { ...(DX.store.setting('profile', {}) || {}), name: n.slice(0, 40) }); PR.updateMe({ name: n.slice(0, 40) }); } }
      needAcct = false; busy(false);
      leave();
    }
    function leave() {
      status.textContent = 'Bienvenida/o…';
      el.classList.add('out');
      document.removeEventListener('keydown', onKey, true);
      setTimeout(() => { repaint.delete(fill); el.remove(); root.classList.remove('wl-on'); }, 650);
    }
    async function tryEnter(fullscreen) {
      if (el.classList.contains('out') || go.disabled) return;
      if (needAcct) return doLogin();
      if (locked) {
        if (!pass.value) { pass.focus(); status.textContent = 'Escribí tu contraseña.'; return; }
        if (!(await P.checkPass(pass.value))) {
          const r = passRec();
          status.textContent = r && r.hint ? `La contraseña no es correcta. Pista: ${r.hint}` : 'La contraseña no es correcta.';
          pass.value = ''; pass.focus();
          shake();
          return;
        }
      }
      if (fullscreen) { try { root.requestFullscreen(); } catch (e) { /* sin pantalla completa */ } }
      leave();
    }
  }

  // ¿Se muestra? En la compu, cada vez que abrís (o recargás) la página, salvo que la hayas desactivado
  // (con contraseña aparece siempre).
  const isPhone = () => root.classList.contains('dx-phone');
  let forceShow = false; try { forceShow = sessionStorage.getItem('dxShowLogin') === '1'; sessionStorage.removeItem('dxShowLogin'); } catch (e) { /* nada */ }
  const needLogin = !!(DX.gsync && !DX.gsync.loggedIn());   // sin sesión abierta aparece siempre (también en el celular)
  const off = !forceShow && !needLogin && lsGet(LS_OFF) === '1' && lsGet(LS_PASS) !== '1';
  if ((!isPhone() && !off) || needLogin) {
    show();
    // Si la desactivaste (y no hay contraseña), se va sola apenas carga
    const check = () => {
      if (!root.classList.contains('dx-ready')) { setTimeout(check, 60); return; }
      if (!forceShow && !needLogin && !P.welcomeOn() && !P.hasPass()) { const el = document.getElementById('dx-welcome'); if (el) { el.remove(); root.classList.remove('wl-on'); } }
    };
    check();
  }
  // Menú Inicio con tu foto y nombre (también si no se mostró la bienvenida)
  const sm = () => { if (!root.classList.contains('dx-ready')) { setTimeout(sm, 80); return; } paintStartMenu();
    DX.store.on(ch => { if (ch.has('settings:profile')) paintAll(); if (ch.has('settings:loginPass')) lsSet(LS_PASS, P.hasPass() ? '1' : ''); }); };
  sm();
})();
