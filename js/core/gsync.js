/* =====================================================================
   ☁ Sincronización con Supabase (celular ⇄ PC, sin descargar nada a mano)
   - Cuentas: Supabase Auth (correo + contraseña). Cada cuenta tiene su id (auth.uid()).
   - Los archivos reales van al depósito privado «vinny-files», dentro de la carpeta <id de usuario>/.
   - Los archivos subidos por vos (PDF, imágenes… del Explorador/Spacebook) quedan además anotados en la
     tabla «user_files» (nombre, ruta, tipo, tamaño) para poder verlos, descargarlos y borrarlos.
   - Cada cambio queda anotado con la hora en que se hizo. Al sincronizar, de cada elemento queda
     la versión más nueva (y lo que borraste se borra también en el otro dispositivo).
   - Se guarda un archivo por cada tipo de dato (pendientes, notas, eventos…) y uno por cada archivo
     subido (PDF, imagen…). Lo que es propio de cada pantalla (posición de ventanas, íconos, widgets,
     ajustes del celular) no se comparte. Cada perfil sincroniza lo suyo.
   - Se configura una sola vez: dirección del proyecto + clave pública (anon) y tu correo y contraseña
     de Supabase (ver GUIA-SINCRONIZAR.md). Funciona también abriendo el archivo descargado.
   ===================================================================== */
(function () {
  'use strict';
  const DX = window.DX, S = DX.store;
  /* Si ya tenés tu proyecto, poné acá la Project URL y la Publishable key y no hace falta escribirlas en cada dispositivo. */
  const DEFAULT_SB_URL = 'https://ptjtdrfqckyxssrvakgr.supabase.co';
  const DEFAULT_SB_KEY = 'sb_publishable_ufe-4XJb9bZkZn0rpftXew_5riPshtA';
  const BUCKET = 'vinny-files';      // depósito privado de Storage
  const TABLE = 'user_files';         // metadatos: id, user_id, name, storage_path, mime_type, size_bytes, created_at
  // 👥 Cada perfil sincroniza lo suyo (claves de este dispositivo y archivos con prefijo; el principal sin prefijo)
  const PSFX = (DX.profiles && DX.profiles.sfx) || '', PKEY = (DX.profiles && DX.profiles.syncKey()) || '';
  const LS = { meta: 'dxsync.meta' + PSFX, on: 'dxsync.on' + PSFX, last: 'dxsync.last' + PSFX, url: 'dxsync.sbUrl', key: 'dxsync.sbKey', session: 'dxsync.sbSession' };
  /** Ajustes propios de cada dispositivo (no se comparten). */
  const LOCAL_SETTING = /^(_|dxsync|phone|winBounds$|iconPos$|pinnedApps$|hiddenIcons$|fit$|stickies$|deskWidgets$|assistFabPos$|assistWalk$|dropMode$|browserHint$|bunnyBedSpot$)/;
  const KEY = s => (s === 'settings' ? 'key' : 'id');
  const syncable = (s, k) => !(s === 'settings' && LOCAL_SETTING.test(String(k)));
  const ls = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { console.warn('dxsync', e); } }, del(k) { try { localStorage.removeItem(k); } catch (e) { /* nada */ } } };

  /* ---------------- Registro de cambios locales (cada escritura queda con su hora) ---------------- */
  let applying = false;          // true mientras se guardan cambios que vinieron de la nube (no se vuelven a anotar)
  const pendingMeta = new Map(); // "store/id" → {t, del}
  let flushT = 0;
  function noteChange(s, id, del) {
    if (!syncable(s, id)) return;
    let t = Date.now();
    const prev = pendingMeta.get(`${s}/${id}`); if (prev && prev.t >= t) t = prev.t + 1;
    pendingMeta.set(`${s}/${id}`, del ? { t, del: 1 } : { t });
    clearTimeout(flushT); flushT = setTimeout(flushMeta, 400);
    unsent = true;
    if (G.enabled()) schedule(3000);   // pronto: en el celular la página puede quedar dormida al cambiar de app
  }
  let unsent = false;   // hay cambios de acá que todavía no se subieron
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
    enabled: () => !!(session && session.uid),
    url: () => String(DEFAULT_SB_URL || ls.get(LS.url, '')).trim().replace(/\/+$/, ''),
    anonKey: () => String(DEFAULT_SB_KEY || ls.get(LS.key, '')).trim(),
    account: () => (ls.get(LS.session, null) || {}).email || '',
    on(fn) { subs.add(fn); return () => subs.delete(fn); },
    canSignIn: () => true,
  };
  function setState(state, msg = '', progress = '') {
    G.state = state; G.msg = msg; G.progress = progress;
    for (const fn of [...subs]) { try { fn(G); } catch (e) { console.error(e); } }
  }

  /* ---------------- Cuenta de Supabase (Auth) ---------------- */
  let session = ls.get(LS.session, null);
  const authErr = m => Object.assign(new Error(m), { auth: true });
  const sessionOk = () => session && session.access_token && session.exp > Date.now() + 60000;
  async function authCall(path, body) {
    if (!G.url() || !G.anonKey()) throw authErr('Faltan la dirección del proyecto y la clave pública de Supabase.');
    let r;
    try {
      r = await fetch(`${G.url()}/auth/v1/${path}`, { method: 'POST', headers: { apikey: G.anonKey(), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    } catch (e) { throw Object.assign(new Error('No hay conexión a internet (o no se pudo llegar a Supabase).'), { net: true }); }
    let j = {}; try { j = await r.json(); } catch (e) { /* sin cuerpo */ }
    if (!r.ok) {
      const m = j.error_description || j.msg || j.message || j.error || `Supabase respondió ${r.status}`;
      throw authErr(/invalid login credentials/i.test(m) ? 'Ese gmail no está registrado o la contraseña no es correcta.'
        : /email not confirmed/i.test(m) ? 'Falta confirmar tu gmail: abrí el mail de confirmación que te llegó y después volvé a entrar.'
        : /already registered/i.test(m) ? 'Ese gmail ya tiene cuenta.' : /password should be|at least/i.test(m) ? 'La contraseña tiene que tener al menos 6 caracteres.' : /rate limit|too many/i.test(m) ? 'Demasiados intentos seguidos: esperá un ratito y probá de nuevo.' : /invalid.*email|email.*invalid/i.test(m) ? 'Ese gmail no es válido.' : m);
    }
    return j;
  }
  function keepSession(j) {
    if (!j || !j.access_token) return false;
    session = { access_token: j.access_token, refresh_token: j.refresh_token, exp: Date.now() + (Number(j.expires_in) || 3600) * 1000,
      uid: (j.user && j.user.id) || (session && session.uid), email: (j.user && j.user.email) || (session && session.email) || '' };
    ls.set(LS.session, session);
    return true;
  }
  /** Devuelve un permiso vigente (lo renueva solo con el «refresh token»; no hace falta volver a escribir la contraseña). */
  async function getToken() {
    if (sessionOk()) return session.access_token;
    if (session && session.refresh_token) {
      try { if (keepSession(await authCall('token?grant_type=refresh_token', { refresh_token: session.refresh_token }))) return session.access_token; }
      catch (e) { if (!e.auth) throw e; }
    }
    session = null; ls.del(LS.session);
    throw authErr('Tu sesión se venció: volvé a entrar con tu gmail y contraseña.');
  }

  /* ---------------- Storage (depósito privado «vinny-files», carpeta <id de usuario>/) ----------------
     Misma forma que antes tenía Drive: list / getJSON / getBlob / remove / put. */
  const rlsHint = () => `Revisá las políticas del depósito «${BUCKET}»: cada usuario tiene que poder leer, subir y borrar dentro de la carpeta que se llama como su id (ver GUIA-SINCRONIZAR.md).`;
  async function call(base, path, opts = {}) {
    const tok = await getToken();
    let r;
    try {
      r = await fetch(`${G.url()}/${base}/v1/${path}`, { cache: 'no-store', ...opts, headers: { apikey: G.anonKey(), Authorization: `Bearer ${tok}`, ...(opts.headers || {}) } });
    } catch (e) { throw new Error('No se pudo conectar con Supabase (¿sin internet?).'); }
    if (r.ok) return r;
    let j = {}; try { j = await r.json(); } catch (e) { /* sin detalle */ }
    const m = j.message || j.msg || j.error_description || j.error || '';
    if (r.status === 401 || /jwt|expired/i.test(m)) { session = { ...session, exp: 0 }; throw authErr('Se venció la sesión. Tocá «Sincronizar» para seguir.'); }
    const err = new Error(`Supabase respondió ${r.status}${m ? `: ${m}` : ''}`);
    err.status = r.status; err.sbCode = String(j.statusCode || j.code || ''); err.sbMsg = m;
    if (r.status === 403 || /row-level security|policy|unauthorized/i.test(m)) err.message += `. ${base === 'rest' ? `Revisá las políticas (RLS) de la tabla «${TABLE}».` : rlsHint()}`;
    throw err;
  }
  const api = (path, opts) => call('storage', path, opts);
  const dir = () => session.uid;
  const objPath = name => `${BUCKET}/${dir()}/${name}`;
  const exists = e => e && (e.status === 409 || e.sbCode === '409' || /already exists|duplicate/i.test(e.sbMsg || ''));
  const drive = {
    async list() {
      await getToken();
      const out = []; let offset = 0;
      for (;;) {
        const items = await (await api(`object/list/${BUCKET}`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prefix: dir(), limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } }) })).json();
        for (const it of items || []) if (it && it.name && it.id) out.push({ id: it.name, name: it.name, modifiedTime: it.updated_at || it.created_at || '', size: it.metadata && it.metadata.size });
        if (!items || items.length < 1000) break;
        offset += 1000;
      }
      return out;
    },
    async getJSON(name) { return (await api(`object/authenticated/${objPath(name)}`)).json(); },
    async getBlob(name) { return (await api(`object/authenticated/${objPath(name)}`)).blob(); },
    async getPath(storagePath) { return (await api(`object/authenticated/${BUCKET}/${storagePath}`)).blob(); },
    async remove(name) { await api(`object/${BUCKET}`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: [`${dir()}/${name}`] }) }); },
    /** Crea o reemplaza un archivo. Para reemplazar se borra y se vuelve a subir
        (así alcanzan las políticas de leer, subir y borrar: no hace falta una de «actualizar»). */
    async put(name, body) {
      const up = () => api(`object/${objPath(name)}`, { method: 'POST', headers: { 'Content-Type': body.type || 'application/octet-stream', 'cache-control': 'max-age=0' }, body });
      try { await up(); } catch (e) {
        if (!exists(e)) throw e;
        await drive.remove(name); await up();
      }
      return {};
    },
  };

  /* ---------------- Tabla «user_files» (metadatos de tus archivos) ---------------- */
  const rest = (path, opts = {}) => call('rest', path, { ...opts, headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) } });
  const eq = v => encodeURIComponent(v);
  const meta = {
    async list() { return (await rest(`${TABLE}?select=id,name,storage_path,mime_type,size_bytes,created_at&user_id=eq.${eq(dir())}&order=created_at.desc`)).json(); },
    async add(row) {
      const newId = (crypto.randomUUID && crypto.randomUUID()) || `${Date.now().toString(16)}-0000-4000-8000-${Math.random().toString(16).slice(2, 14).padEnd(12, '0')}`;
      await rest(TABLE, { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ id: newId, user_id: dir(), created_at: new Date().toISOString(), ...row }) });
    },
    async update(id, row) { await rest(`${TABLE}?id=eq.${eq(id)}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(row) }); },
    async remove(id) { await rest(`${TABLE}?id=eq.${eq(id)}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } }); },
  };
  G._meta = meta;   // (se reemplaza en las pruebas)
  /** Deja la tabla igual a lo que hay en el depósito: una fila por cada archivo tuyo (PDF, imagen…) que está subido. */
  async function reconcileMeta() {
    const D = G._drive, M = G._meta;
    const remote = new Map((await D.list()).map(x => [x.name, x]));
    const rows = await M.list();
    const mine = `${dir()}/${PFX}b_`;
    const byPath = new Map(rows.map(r => [r.storage_path, r]));
    const want = new Set();
    for (const f of S.all('files')) {
      if (!f || f.type !== 'file') continue;
      const name = blobName(f.id), path = `${dir()}/${name}`, obj = remote.get(name);
      if (!obj) continue;   // todavía no está subido
      want.add(path);
      const row = { name: f.name || 'archivo', storage_path: path, mime_type: f.mime || 'application/octet-stream', size_bytes: Number(obj.size || f.size || 0) };
      const cur = byPath.get(path);
      if (!cur) await M.add(row);
      else if (cur.name !== row.name || cur.mime_type !== row.mime_type || Number(cur.size_bytes) !== row.size_bytes) await M.update(cur.id, row);
    }
    for (const r of rows) if (String(r.storage_path || '').startsWith(mine) && !want.has(r.storage_path) && !remote.has(r.storage_path.slice(dir().length + 1))) await M.remove(r.id);
  }
  G.files = async () => { await getToken(); return (await G._meta.list()).filter(r => String(r.storage_path || '').startsWith(`${dir()}/${PFX}b_`)); };
  G.download = async row => G._drive.getPath(row.storage_path);
  G._drive = drive;   // (se reemplaza en las pruebas)

  /* ---------------- Mezcla: de cada elemento queda la versión más nueva ---------------- */
  const STORES = () => ['folders', 'files', 'notes', 'tags', 'tasks', 'events', 'settings', ...(S.STUDY_STORES || []), 'blobs'];
  const PFX = PKEY ? `p-${PKEY}_` : '';
  // Nombres válidos para Supabase Storage (no admite «%»): el id se codifica y los % pasan a «!»
  const safeId = id => encodeURIComponent(String(id)).replace(/!/g, '%21').replace(/~/g, '%7E').replace(/%/g, '!');
  const idxName = s => `${PFX}s_${s}.json`, blobName = id => `${PFX}b_${safeId(id)}`;
  const seen = new Map();     // nombre → modifiedTime ya mezclado
  const remoteIdx = new Map(); // store → índice remoto ya mezclado {recs}
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  async function syncStore(s, files, dirty, retry) {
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
      else if (R && L) win = (!R.del && !L.del && (s === 'blobs' || same(R.d, L.d))) || (R.del && L.del) ? 'same' : 'R';   // empate: queda la de la nube (un archivo con el mismo ID es el mismo archivo)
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
    // Traer lo nuevo de la nube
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
      // ¿El otro dispositivo subió este mismo índice mientras mezclábamos? Entonces se vuelve a mezclar con lo suyo
      // (si no, se pisaría lo que acaba de subir, por ejemplo una nota hecha en el celular).
      if (!retry) {
        const now = (await D.list()).filter(x => x.name === idxName(s)).sort((a, b) => String(b.modifiedTime).localeCompare(String(a.modifiedTime)))[0];
        if (now && (!f || now.modifiedTime !== f.modifiedTime)) { remoteIdx.delete(s); const fresh = (await D.list()); return syncStore(s, fresh, dirty, true); }
      }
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
        if (interactive) await getToken();
        setState('syncing', 'Sincronizando…');
        dirtyStores();
        unsent = false;
        const files = await G._drive.list();
        let changed = false;
        const list = STORES();
        for (const [i, s] of list.entries()) {
          setState('syncing', 'Sincronizando…', `${i + 1}/${list.length}`);
          if (await syncStore(s, files, true)) changed = true;
        }
        // Metadatos en la tabla «user_files» (si falla, la sincronización igual queda hecha y se avisa)
        let metaWarn = '';
        setState('syncing', 'Anotando tus archivos…');
        try { await reconcileMeta(); } catch (e) { if (e.auth) throw e; console.warn('dxsync meta', e); metaWarn = `Los archivos se sincronizaron, pero no se pudo actualizar la tabla «${TABLE}»: ${e.message}`; }
        G.last = Date.now(); ls.set(LS.last, G.last);
        setState('ok', metaWarn || (changed ? 'Se trajeron cambios del otro dispositivo.' : 'Todo al día.'));
        if (changed) { if (DX.wm && DX.wm.applyWallpaper) DX.wm.applyWallpaper(); }
      } catch (e) {
        unsent = true;   // se reintenta en la próxima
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
    timer = setTimeout(() => { if (navigator.locks) navigator.locks.request('dxsync' + PSFX, () => syncNow(false)); else syncNow(false); }, ms);
  }
  G.syncNow = () => syncNow(true);
  G._sync = () => syncNow(false);   // sin pedir permiso (usa la sesión que ya hay; también para pruebas)

  /* ---------------- 👤 Cuenta (se usa desde la pantalla de inicio de sesión) ---------------- */
  // Página a la que vuelve el mail de confirmación de Supabase
  const SITE = /^https:$/.test(location.protocol) ? `${location.origin}${location.pathname}` : 'https://bunnyos-beta.vercel.app/';
  const clean = e => String(e || '').trim().toLowerCase();
  G.loggedIn = () => !!(session && session.uid && (sessionOk() || session.refresh_token));
  G.callbackError = '';
  // Vuelta del mail de confirmación: #access_token=…&refresh_token=…  (o #error=…)
  (function fromLink() {
    const hs = location.hash || '';
    if (!/access_token=|error_description=/.test(hs)) return;
    const q = new URLSearchParams(hs.slice(1));
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* nada */ }
    if (q.get('error_description')) { G.callbackError = /expired/i.test(q.get('error_code') || q.get('error_description')) ? 'El link del mail ya venció. Entrá con tu gmail y contraseña (o pedí uno nuevo creando la cuenta otra vez).' : q.get('error_description'); return; }
    let user = {};
    try { const p = q.get('access_token').split('.')[1].replace(/-/g, '+').replace(/_/g, '/'); user = JSON.parse(decodeURIComponent(escape(atob(p + '==='.slice((p.length + 3) % 4))))); } catch (e) { /* nada */ }
    keepSession({ access_token: q.get('access_token'), refresh_token: q.get('refresh_token'), expires_in: q.get('expires_in'), user: { id: user.sub, email: user.email } });
  })();

  /** Los datos de este dispositivo son de una cuenta: si entra otra, se avisa antes de mezclar. */
  const OWNER = 'dxsync.owner' + PSFX;
  G.ownerEmail = () => (ls.get(OWNER, null) || {}).email || '';
  G.ownerMismatch = () => { const o = ls.get(OWNER, null); return !!(o && session && o.uid && o.uid !== session.uid); };
  /** Borra los datos de este dispositivo (sin anotarlo como «borrado»: en la nube de la otra cuenta quedan). */
  G.wipeLocal = async () => {
    const del = [];
    for (const s of STORES()) {
      if (s === 'blobs') { for (const id of await S.blobIds()) del.push(['blobs', id]); continue; }
      for (const r of S.all(s)) { const k = r[KEY(s)]; if (syncable(s, k)) del.push([s, k]); }
    }
    if (del.length) await applyCommit({ del });
    pendingMeta.clear(); ls.del(LS.meta); ls.del(LS.last); seen.clear(); remoteIdx.clear();
  };
  const adopt = () => ls.set(OWNER, { uid: session.uid, email: session.email });

  /** Entrar con gmail y contraseña. Devuelve { ok } o { error, code } (code: 'bad' | 'confirm' | 'net'). */
  G.signIn = async (email, password) => {
    try {
      keepSession(await authCall('token?grant_type=password', { email: clean(email), password }));
      return { ok: true };
    } catch (e) {
      return { error: e.message, code: e.net ? 'net' : /confirmar/i.test(e.message) ? 'confirm' : 'bad' };
    }
  };
  /** Crear cuenta. Devuelve { ok } (ya entró), { confirm } (hay que abrir el mail), o { error, code: 'exists' | 'net' | ... }. */
  G.signUp = async (email, password) => {
    try {
      const j = await authCall(`signup?redirect_to=${encodeURIComponent(SITE)}`, { email: clean(email), password });
      if (keepSession(j)) return { ok: true };
      const u = j.user || j;
      if (u && Array.isArray(u.identities) && !u.identities.length) return { error: 'Ese gmail ya está registrado: la contraseña no es correcta.', code: 'exists' };
      return { confirm: true };
    } catch (e) {
      return { error: e.message, code: e.net ? 'net' : /ya tiene cuenta/i.test(e.message) ? 'exists' : 'other' };
    }
  };
  /** Después de entrar: los datos de este dispositivo quedan a nombre de la cuenta y se sincroniza. */
  G.afterLogin = async ({ wipe } = {}) => {
    if (wipe) await G.wipeLocal();
    adopt();
    start();
    await syncNow(false);
    if (G.state === 'error') DX.ui.toast(`☁ ${G.msg}`, 'error');
  };
  /** Cerrar sesión (menú Inicio › Apagar, o el botón rojo de la pantalla de inicio). */
  G.signOut = async () => {
    try { flushMeta(); if (G.loggedIn()) await Promise.race([syncNow(false), new Promise(r => setTimeout(r, 5000))]); } catch (e) { /* igual se cierra */ }
    const tok = session && session.access_token;
    if (tok) { try { await fetch(`${G.url()}/auth/v1/logout`, { method: 'POST', headers: { apikey: G.anonKey(), Authorization: `Bearer ${tok}` } }); } catch (e) { /* sin internet: igual se cierra acá */ } }
    session = null; ls.del(LS.session);
    try { sessionStorage.setItem('dxShowLogin', '1'); } catch (e) { /* nada */ }
    location.reload();
  };

  // Arranque: si hay sesión, sincroniza al abrir, cada 2 minutos y al volver a la página
  let started = false;
  function start() {
    if (!S.ready) { setTimeout(start, 300); return; }
    if (!G.enabled()) { setState('off'); return; }
    if (started) return;
    if (G.ownerMismatch()) { setState('off'); return; }   // la pantalla de inicio pregunta primero
    if (!ls.get(OWNER, null)) adopt();   // primera vez: los datos de este dispositivo pasan a ser de esta cuenta
    started = true;
    setState('ok', '');
    schedule(1500);
    setInterval(() => { if (G.loggedIn() && document.visibilityState === 'visible') schedule(0); }, 60000);
    document.addEventListener('visibilitychange', () => {
      if (!G.loggedIn()) return;
      if (document.visibilityState === 'visible') schedule(500);
      // Al salir de la página (cambiar de app en el celular, cerrar la pestaña): lo pendiente se sube YA
      else { flushMeta(); if (unsent) { clearTimeout(timer); syncNow(false); } }
    });
    window.addEventListener('focus', () => { if (G.loggedIn()) schedule(500); });
    window.addEventListener('pagehide', () => { flushMeta(); if (unsent && G.loggedIn()) syncNow(false); });
    window.addEventListener('online', () => { if (G.loggedIn()) schedule(500); });
  }
  setTimeout(start, 0);

  /* Aviso si la sesión se venció mientras usabas el escritorio */
  function indicators() {
    if (!document.documentElement.classList.contains('dx-ready')) { setTimeout(indicators, 200); return; }
    const h = DX.util.h;
    const pill = h('button#gs-pill', { type: 'button', hidden: true, on: { click: () => G.signOut() } }, '☁ Tu sesión se venció: tocá acá para volver a entrar');
    document.body.append(pill);
    const paint = () => { pill.hidden = !(G.state === 'auth' && !document.getElementById('dx-welcome')); };
    G.on(paint); paint();
  }
  indicators();
  /* ---------------- Ventana «Mis archivos en la nube» (tabla user_files): ver, descargar y borrar ---------------- */
  const fmtSize = n => { n = Number(n) || 0; return n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`; };
  G.filesDialog = () => {
    const h = DX.util.h, UI = DX.ui;
    const box = h('div.gs-files', h('p.small', 'Cargando…'));
    const localIdOf = path => { const f = S.all('files').find(x => x && x.type === 'file' && `${dir()}/${blobName(x.id)}` === path); return f ? f.id : null; };
    const save = (blob, name) => { const a = h('a', { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); };
    const act = async (row, what, btn) => {
      btn.disabled = true;
      try {
        if (what === 'del') {
          if (!(await UI.confirm(`¿Borrar «${row.name}»? Se borra de la nube, de este dispositivo y de los demás.`))) return;
          const id = localIdOf(row.storage_path);
          if (id && DX.data && DX.data.deleteItems) { await DX.data.deleteItems([{ kind: 'file', id }]); flushMeta(); }
          else { await G._drive.remove(row.storage_path.slice(dir().length + 1)); await G._meta.remove(row.id); }
          await syncNow(false); paint();
          return;
        }
        const blob = await G.download(row);
        const typed = row.mime_type && !blob.type ? new Blob([blob], { type: row.mime_type }) : blob;
        if (what === 'get') save(typed, row.name);
        else { window.open(URL.createObjectURL(typed), '_blank'); }
      } catch (e) { UI.toast(e.message || String(e), 'error'); }
      finally { btn.disabled = false; }
    };
    async function paint() {
      let rows;
      try { rows = await G.files(); } catch (e) { box.replaceChildren(h('p.gs-warn', e.message || String(e))); return; }
      if (!rows.length) { box.replaceChildren(h('p.small', 'Todavía no hay archivos tuyos en la nube. Los PDF, imágenes y demás que subas al Explorador o al Spacebook aparecen acá después de sincronizar.')); return; }
      box.replaceChildren(h('p.small', `${rows.length} archivo${rows.length === 1 ? '' : 's'} · ${fmtSize(rows.reduce((a, r) => a + (Number(r.size_bytes) || 0), 0))}`),
        h('div.gs-flist', rows.map(r => h('div.gs-frow',
          h('div.gs-fname', h('b', r.name), h('small', `${fmtSize(r.size_bytes)}${r.created_at ? ` · ${new Date(r.created_at).toLocaleDateString('es-AR')}` : ''}`)),
          h('div.gs-fbtns',
            h('button.btn.sm', { type: 'button', title: 'Ver', on: { click: e => act(r, 'see', e.currentTarget) } }, '👁'),
            h('button.btn.sm', { type: 'button', title: 'Descargar', on: { click: e => act(r, 'get', e.currentTarget) } }, '⬇'),
            h('button.btn.sm', { type: 'button', title: 'Borrar', on: { click: e => act(r, 'del', e.currentTarget) } }, '🗑'))))));
    }
    paint();
    UI.dialog({ title: 'Mis archivos en la nube', icon: '📂', width: 520, body: box, actions: [{ label: 'Cerrar' }] });
  };
  G.dialog = () => G.filesDialog();
})();
