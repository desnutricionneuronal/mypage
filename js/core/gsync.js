/* =====================================================================
   ☁ Sincronización con Google Drive (celular ⇄ PC, sin descargar nada a mano)
   - Tus datos se guardan en una carpeta oculta y privada de TU Google Drive ("appDataFolder"):
     solo esta página puede verla, no aparece entre tus archivos y no ocupa nada fuera de tu cuenta.
   - Cada cambio queda anotado con la hora en que se hizo. Al sincronizar, de cada elemento queda
     la versión más nueva (y lo que borraste se borra también en el otro dispositivo).
   - Se guarda un archivo por cada tipo de dato (pendientes, notas, eventos…) y uno por cada archivo
     subido (PDF, imagen…). Lo que es propio de cada pantalla (posición de ventanas, íconos, widgets,
     ajustes del celular) no se comparte.
   - Necesita que la página esté publicada en internet (https) y un «ID de cliente» de Google
     (ver GUIA-SINCRONIZAR.md). Abierta como archivo en la compu no se puede iniciar sesión.
   ===================================================================== */
(function () {
  'use strict';
  const DX = window.DX, S = DX.store;
  /* Si ya tenés tu ID de cliente, ponelo acá y no hace falta escribirlo en cada dispositivo. */
  const DEFAULT_CLIENT_ID = '';
  const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
  const API = 'https://www.googleapis.com/drive/v3', UP = 'https://www.googleapis.com/upload/drive/v3';
  const LS = { meta: 'dxsync.meta', on: 'dxsync.on', client: 'dxsync.clientId', token: 'dxsync.token', last: 'dxsync.last' };
  /** Ajustes propios de cada dispositivo (no se comparten). */
  const LOCAL_SETTING = /^(_|dxsync|phone|winBounds$|iconPos$|pinnedApps$|hiddenIcons$|fit$|stickies$|deskWidgets$|assistFabPos$|assistWalk$|dropMode$|browserHint$|bunnyBedSpot$)/;
  const KEY = s => (s === 'settings' ? 'key' : 'id');
  const syncable = (s, k) => !(s === 'settings' && LOCAL_SETTING.test(String(k)));
  const ls = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { console.warn('dxsync', e); } }, del(k) { try { localStorage.removeItem(k); } catch (e) { /* nada */ } } };

  /* ---------------- Registro de cambios locales (cada escritura queda con su hora) ---------------- */
  let applying = false;          // true mientras se guardan cambios que vinieron de Drive (no se vuelven a anotar)
  const pendingMeta = new Map(); // "store/id" → {t, del}
  let flushT = 0;
  function noteChange(s, id, del) {
    if (!syncable(s, id)) return;
    let t = Date.now();
    const prev = pendingMeta.get(`${s}/${id}`); if (prev && prev.t >= t) t = prev.t + 1;
    pendingMeta.set(`${s}/${id}`, del ? { t, del: 1 } : { t });
    clearTimeout(flushT); flushT = setTimeout(flushMeta, 400);
    if (G.enabled()) schedule(12000);
  }
  /** Se lee y se escribe junto (por si hay otra pestaña abierta anotando cambios). */
  function flushMeta() {
    if (!pendingMeta.size) return;
    const m = ls.get(LS.meta, {});
    for (const [k, v] of pendingMeta) if (!m[k] || m[k].t <= v.t) m[k] = v;
    pendingMeta.clear(); ls.set(LS.meta, m);
  }
  window.addEventListener('pagehide', flushMeta);
  const orig = S.commit.bind(S);
  S.commit = ops => {
    const mine = applying;
    const p = orig(ops);
    if (!mine) p.then(() => {
      for (const [s, o] of ops.put || []) noteChange(s, o && o[KEY(s)]);
      for (const [s, id] of ops.del || []) noteChange(s, id, true);
    }, () => {});
    return p;
  };
  const applyCommit = async ops => { applying = true; try { await orig(ops); } finally { applying = false; } };

  /* ---------------- Estado (para mostrarlo en pantalla) ---------------- */
  const subs = new Set();
  const G = DX.gsync = {
    state: 'off', msg: '', last: ls.get(LS.last, 0), progress: '',
    enabled: () => !!ls.get(LS.on, false),
    clientId: () => ls.get(LS.client, '') || DEFAULT_CLIENT_ID,
    on(fn) { subs.add(fn); return () => subs.delete(fn); },
    canSignIn: () => /^https?:$/.test(location.protocol),
  };
  function setState(state, msg = '', progress = '') {
    G.state = state; G.msg = msg; G.progress = progress;
    for (const fn of [...subs]) { try { fn(G); } catch (e) { console.error(e); } }
  }

  /* ---------------- Acceso a Google (Google Identity Services) ---------------- */
  let gisP = null, tokenClient = null, token = ls.get(LS.token, null);
  const tokenOk = () => token && token.exp > Date.now() + 60000;
  function loadGIS() {
    if (window.google && google.accounts && google.accounts.oauth2) return Promise.resolve();
    if (!gisP) gisP = new Promise((res, rej) => {
      const sc = document.createElement('script'); sc.src = 'https://accounts.google.com/gsi/client'; sc.async = true;
      sc.onload = () => res(); sc.onerror = () => { gisP = null; rej(new Error('No se pudo cargar el inicio de sesión de Google (¿sin internet?).')); };
      document.head.append(sc);
    });
    return gisP;
  }
  /** Pide permiso a Google. interactive = lo pidió un toque/clic (puede abrir la ventanita de Google). */
  async function getToken(interactive) {
    if (tokenOk()) return token.v;
    if (!G.canSignIn()) throw Object.assign(new Error('Para conectarte a Google Drive, abrí la versión publicada de la página (https), no el archivo descargado.'), { auth: true });
    if (!G.clientId()) throw Object.assign(new Error('Falta el ID de cliente de Google.'), { auth: true });
    if (!interactive) throw Object.assign(new Error('Tocá «Sincronizar» para volver a conectar con Google.'), { auth: true });
    await loadGIS();
    return new Promise((resolve, reject) => {
      tokenClient = google.accounts.oauth2.initTokenClient({
        client_id: G.clientId(), scope: SCOPE,
        callback: r => {
          if (r && r.access_token) { token = { v: r.access_token, exp: Date.now() + (Number(r.expires_in) || 3600) * 1000 }; ls.set(LS.token, token); resolve(token.v); }
          else reject(Object.assign(new Error((r && (r.error_description || r.error)) || 'Google no dio permiso.'), { auth: true }));
        },
        error_callback: e => reject(Object.assign(new Error(e && e.type === 'popup_closed' ? 'Cerraste la ventana de Google antes de terminar.' : 'No se pudo abrir la ventana de Google (¿bloqueador de ventanas?).'), { auth: true })),
      });
      tokenClient.requestAccessToken({ prompt: ls.get(LS.on, false) ? '' : 'consent' });
    });
  }

  /* ---------------- Drive (carpeta privada de la app) ---------------- */
  async function api(url, opts = {}) {
    const r = await fetch(url, { ...opts, headers: { Authorization: `Bearer ${await getToken(false)}`, ...(opts.headers || {}) } });
    if (r.status === 401) { token = null; ls.del(LS.token); throw Object.assign(new Error('Se venció el permiso de Google. Tocá «Sincronizar» para seguir.'), { auth: true }); }
    if (!r.ok) { let m = ''; try { m = (await r.json()).error.message; } catch (e) { /* sin detalle */ } throw new Error(`Google Drive respondió ${r.status}${m ? `: ${m}` : ''}`); }
    return r;
  }
  const drive = {
    async list() {
      const out = []; let page = '';
      do {
        const r = await (await api(`${API}/files?spaces=appDataFolder&pageSize=1000&fields=nextPageToken,files(id,name,modifiedTime,size)${page ? `&pageToken=${encodeURIComponent(page)}` : ''}`)).json();
        out.push(...(r.files || [])); page = r.nextPageToken || '';
      } while (page);
      return out;
    },
    async getJSON(id) { return (await api(`${API}/files/${id}?alt=media`)).json(); },
    async getBlob(id) { return (await api(`${API}/files/${id}?alt=media`)).blob(); },
    async remove(id) { await api(`${API}/files/${id}`, { method: 'DELETE' }); },
    /** Crea (sin id) o reemplaza (con id) un archivo. Devuelve {id, modifiedTime}. */
    async put(name, body, id) {
      const meta = id ? {} : { name, parents: ['appDataFolder'] };
      const type = body.type || 'application/octet-stream';
      const q = 'fields=id,name,modifiedTime';
      if (body.size < 4.5e6) {
        const b = `dxs${Math.random().toString(36).slice(2)}`;
        const multi = new Blob([`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\nContent-Type: ${type}\r\n\r\n`, body, `\r\n--${b}--`]);
        return (await api(id ? `${UP}/files/${id}?uploadType=multipart&${q}` : `${UP}/files?uploadType=multipart&${q}`,
          { method: id ? 'PATCH' : 'POST', headers: { 'Content-Type': `multipart/related; boundary=${b}` }, body: multi })).json();
      }
      // Archivos grandes: subida en dos pasos
      const start = await api(id ? `${UP}/files/${id}?uploadType=resumable&${q}` : `${UP}/files?uploadType=resumable&${q}`,
        { method: id ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': type, 'X-Upload-Content-Length': String(body.size) }, body: JSON.stringify(meta) });
      const loc = start.headers.get('Location'); if (!loc) throw new Error('Google Drive no aceptó la subida del archivo grande.');
      const r = await fetch(loc, { method: 'PUT', headers: { 'Content-Type': type }, body });
      if (!r.ok) throw new Error(`Google Drive respondió ${r.status} al subir un archivo.`);
      return r.json();
    },
  };
  G._drive = drive;   // (se reemplaza en las pruebas)

  /* ---------------- Mezcla: de cada elemento queda la versión más nueva ---------------- */
  const STORES = () => ['folders', 'files', 'notes', 'tags', 'tasks', 'events', 'settings', ...(S.STUDY_STORES || []), 'blobs'];
  const idxName = s => `s_${s}.json`, blobName = id => `b_${encodeURIComponent(id)}`;
  const seen = new Map();     // nombre → modifiedTime ya mezclado
  const remoteIdx = new Map(); // store → índice remoto ya mezclado {recs}
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  async function syncStore(s, files, dirty) {
    const D = G._drive;
    const f = files.filter(x => x.name === idxName(s)).sort((a, b) => String(b.modifiedTime).localeCompare(String(a.modifiedTime)))[0];
    let remote = remoteIdx.get(s);
    if (f && (seen.get(f.name) !== f.modifiedTime || !remote)) { remote = await D.getJSON(f.id); seen.set(f.name, f.modifiedTime); }
    if (!f) remote = null;
    if (!remote && !dirty && f) return false;
    remote = remote && remote.recs ? remote : { recs: {} };
    const meta = ls.get(LS.meta, {});
    // Lo que hay en este dispositivo
    const local = new Map();
    if (s === 'blobs') for (const id of await S.blobIds()) local.set(id, null);
    else for (const r of S.all(s)) { const k = r[KEY(s)]; if (syncable(s, k)) local.set(k, r); }
    const ids = new Set([...local.keys(), ...Object.keys(remote.recs)]);
    for (const k of Object.keys(meta)) if (k.startsWith(`${s}/`) && meta[k].del) ids.add(k.slice(s.length + 1));
    const out = { recs: {} }, upd = {}, put = [], del = [], getBlobs = [], sendBlobs = [], dropBlobs = [];
    let upload = !f;
    for (const id of ids) {
      if (!syncable(s, id)) continue;
      const m = meta[`${s}/${id}`], has = local.has(id);
      const L = has ? { t: (m && !m.del && m.t) || 1, d: local.get(id) } : (m && m.del ? { t: m.t, del: 1 } : null);
      const R = remote.recs[id] || null;
      let win;
      if (L && (!R || L.t > R.t)) { win = 'L'; upload = true; }
      else if (R && (!L || R.t > L.t)) win = 'R';
      else if (R && L) win = (!R.del && !L.del && (s === 'blobs' || same(R.d, L.d))) || (R.del && L.del) ? 'same' : 'R';   // empate: queda la de Drive (un archivo con el mismo ID es el mismo archivo)
      else continue;
      const E = win === 'L' ? L : R;
      out.recs[id] = E.del ? { t: E.t, del: 1 } : s === 'blobs' ? { t: E.t } : { t: E.t, d: E.d };
      if (win === 'R') {
        if (R.del) { if (has) del.push([s, id]); if (s === 'blobs') dropBlobs.push(id); }
        else if (s === 'blobs') getBlobs.push(id);
        else put.push([s, R.d]);
        upd[`${s}/${id}`] = R.del ? { t: R.t, del: 1 } : { t: R.t };
      } else if (win === 'L' && s === 'blobs') { if (L.del) dropBlobs.push(id); else sendBlobs.push(id); }
      else if (win === 'same' && m && m.t !== R.t) upd[`${s}/${id}`] = R.del ? { t: R.t, del: 1 } : { t: R.t };
    }
    // Traer lo nuevo de Drive
    if (put.length || del.length) await applyCommit({ put, del });
    const byName = new Map(files.map(x => [x.name, x]));
    for (const [i, id] of getBlobs.entries()) {
      setState('syncing', 'Bajando archivos…', `${i + 1}/${getBlobs.length}`);
      const bf = byName.get(blobName(id));
      if (!bf) { delete upd[`blobs/${id}`]; continue; }   // todavía no terminó de subirse desde el otro dispositivo (se trae la próxima vez)
      await applyCommit({ put: [['blobs', { id, blob: await D.getBlob(bf.id) }]] });
    }
    // Subir lo nuevo de acá
    for (const [i, id] of sendBlobs.entries()) {
      setState('syncing', 'Subiendo archivos…', `${i + 1}/${sendBlobs.length}`);
      const rec = await S.getBlobRecord(id); if (!rec || !rec.blob) continue;
      const bf = byName.get(blobName(id));
      await D.put(blobName(id), rec.blob, bf && bf.id);
    }
    for (const id of dropBlobs) { const bf = byName.get(blobName(id)); if (bf && upload) await D.remove(bf.id).catch(() => {}); }
    { const cur = ls.get(LS.meta, {}); for (const k in upd) if (!cur[k] || cur[k].t <= upd[k].t) cur[k] = upd[k]; ls.set(LS.meta, cur); }   // sin pisar lo anotado mientras tanto
    if (upload) {
      const r = await D.put(idxName(s), new Blob([JSON.stringify(out)], { type: 'application/json' }), f && f.id);
      if (r && r.modifiedTime) seen.set(idxName(s), r.modifiedTime);
    }
    remoteIdx.set(s, out);
    return put.length + del.length + getBlobs.length > 0;
  }

  /* ---------------- Ciclo de sincronización ---------------- */
  let running = null, timer = 0, again = false;
  const dirtyStores = () => { flushMeta(); return null; };
  async function syncNow(interactive) {
    if (running) { again = true; return running; }
    running = (async () => {
      try {
        if (!G.enabled()) { setState('off'); return; }
        if (interactive) await getToken(true);
        setState('syncing', 'Sincronizando…');
        dirtyStores();
        const files = await G._drive.list();
        let changed = false;
        const list = STORES();
        for (const [i, s] of list.entries()) {
          setState('syncing', 'Sincronizando…', `${i + 1}/${list.length}`);
          if (await syncStore(s, files, true)) changed = true;
        }
        G.last = Date.now(); ls.set(LS.last, G.last);
        setState('ok', changed ? 'Se trajeron cambios del otro dispositivo.' : 'Todo al día.');
        if (changed) { if (DX.wm && DX.wm.applyWallpaper) DX.wm.applyWallpaper(); }
      } catch (e) {
        console.warn('dxsync', e);
        setState(e.auth ? 'auth' : 'error', e.message || String(e));
      } finally {
        running = null;
        if (again) { again = false; schedule(1500); }
      }
    })();
    return running;
  }
  function schedule(ms) {
    if (!G.enabled()) return;
    clearTimeout(timer);
    timer = setTimeout(() => { if (navigator.locks) navigator.locks.request('dxsync', () => syncNow(false)); else syncNow(false); }, ms);
  }
  G.syncNow = () => syncNow(true);
  G._sync = () => syncNow(false);   // sin pedir permiso (usa el que ya hay; también para pruebas)

  /** Conectar (desde un toque: puede abrir la ventana de Google). */
  G.connect = async clientId => {
    if (clientId != null) ls.set(LS.client, String(clientId).trim());
    try {
      await getToken(true);
      // Primera vez en este dispositivo: lo que ya estaba guardado cuenta como "viejo" (si Drive tiene algo, gana Drive)
      ls.set(LS.on, true);
      await syncNow(false);
      if (G.state === 'ok') DX.ui.toast('☁ Conectado: tus datos se sincronizan con Google Drive.', 'ok');
    } catch (e) { setState(e.auth ? 'auth' : 'error', e.message); throw e; }
  };
  G.disconnect = () => {
    try { if (window.google && google.accounts && google.accounts.oauth2 && token) google.accounts.oauth2.revoke(token.v); } catch (e) { /* nada */ }
    ls.set(LS.on, false); ls.del(LS.token); token = null;
    setState('off'); DX.ui.toast('Se desconectó Google Drive en este dispositivo. Tus datos quedan acá y en Drive.', 'info');
  };

  // Arranque: si ya estaba conectado, sincroniza al abrir, cada 2 minutos y al volver a la página
  function start() {
    if (!S.ready) { setTimeout(start, 300); return; }
    if (!G.enabled()) { setState('off'); return; }
    setState(tokenOk() ? 'ok' : 'auth', tokenOk() ? '' : 'Tocá «Sincronizar» para conectar con Google.');
    if (tokenOk()) schedule(1500);
    setInterval(() => { if (tokenOk()) schedule(0); }, 120000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && tokenOk()) schedule(500); });
    window.addEventListener('online', () => { if (tokenOk()) schedule(500); });
  }
  setTimeout(start, 0);

  /* Botón ☁ en la bandeja de la barra de tareas + aviso «tocá para seguir sincronizando» */
  function indicators() {
    if (!document.documentElement.classList.contains('dx-ready')) { setTimeout(indicators, 200); return; }
    const h = DX.util.h, tray = document.getElementById('tb-tray');
    const icon = { off: '☁', ok: '☁', syncing: '⟳', auth: '⚠', error: '⚠' };
    const btn = tray ? h('button.tb-tool.gs-tray', { type: 'button', on: { click: () => G.dialog() } }, h('b', '☁')) : null;
    if (btn) tray.prepend(btn);
    const pill = h('button#gs-pill', { type: 'button', hidden: true, on: { click: () => G.syncNow() } }, '☁ Tocá acá para seguir sincronizando con Google Drive');
    document.body.append(pill);
    const paint = () => {
      if (btn) {
        btn.firstChild.textContent = icon[G.state] || '☁';
        btn.className = `tb-tool gs-tray gs-${G.state}`;
        btn.title = G.enabled() ? `Google Drive: ${G.msg || (G.state === 'ok' ? 'todo al día' : G.state)}` : 'Sincronizar con Google Drive (celular ⇄ PC)';
      }
      pill.hidden = !(G.enabled() && G.state === 'auth');
    };
    G.on(paint); paint();
  }
  indicators();

  /* ---------------- Ventana «Sincronizar con Google Drive» ---------------- */
  G.dialog = () => {
    const U = DX.util, h = U.h;
    const box = h('div.gs-box');
    const render = () => {
      const on = G.enabled();
      const st = { off: 'Sin conectar', ok: '✓ Conectado', syncing: '⟳ Sincronizando…', auth: '⚠ Falta volver a conectar', error: '⚠ Hubo un problema' }[G.state] || '';
      const idInput = h('input.inp', { type: 'text', placeholder: '1234…apps.googleusercontent.com', value: G.clientId(), spellcheck: false, autocomplete: 'off' });
      box.replaceChildren(...[
        h('p', 'Tus pendientes, notas, archivos, eventos y ajustes se guardan en una carpeta ', h('b', 'privada y oculta de tu Google Drive'), ', y se actualizan solos en la compu y en el celular.'),
        h('div.gs-status', { class: `gs-status gs-${G.state}` }, h('b', st), G.progress ? h('span', ` ${G.progress}`) : null,
          G.msg ? h('div.small', G.msg) : null,
          G.last ? h('div.small', `Última sincronización: ${new Date(G.last).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })}`) : null),
        !G.canSignIn() ? h('p.gs-warn', 'Estás usando el archivo descargado. Para conectarte, abrí la página publicada (la dirección https que armaste con la guía).') : null,
        !on || !G.clientId() ? h('label.gs-field', h('span.small', 'ID de cliente de Google (lo creás una sola vez; ver la guía):'), idInput) : null,
        h('div.row', { style: { marginTop: '10px', gap: '8px', flexWrap: 'wrap' } },
          on
            ? h('button.btn.primary', { type: 'button', disabled: G.state === 'syncing', on: { click: () => G.syncNow().then(render, render) } }, '⟳ Sincronizar ahora')
            : h('button.btn.primary', { type: 'button', disabled: !G.canSignIn(), on: { click: () => G.connect(idInput.value).then(render, render) } }, '☁ Conectar con Google Drive'),
          on ? h('button.btn', { type: 'button', on: { click: () => { G.disconnect(); render(); } } }, 'Desconectar') : null),
        h('p.small', { style: { marginTop: '10px' } }, 'Si cambiás lo mismo en los dos dispositivos, queda el cambio más reciente. Lo propio de cada pantalla (posición de ventanas, íconos y widgets, ajustes del celular) no se comparte.')].filter(Boolean));
    };
    const off = G.on(render);
    render();
    DX.ui.dialog({ title: 'Sincronizar con Google Drive', icon: '☁', width: 520, body: box, actions: [{ label: 'Cerrar' }], onClose: off });
  };
})();
