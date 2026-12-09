/* =====================================================================
   👥 Perfiles (cuentas) de este dispositivo.
   - Cada perfil tiene sus propios datos (su propia base: pendientes, notas, archivos, ajustes, contraseña…).
   - El perfil principal es el de siempre (id ''); los nuevos se crean desde el menú Inicio › «👤 Nuevo perfil».
   - En la pantalla de inicio de sesión, tocando la foto elegís con qué perfil entrar.
   - La lista (nombre + foto chiquita de cada uno) se guarda en este dispositivo (localStorage), porque se
     necesita ANTES de abrir la base del perfil.
   Se carga antes que store.js: la base de datos depende del perfil elegido.
   ===================================================================== */
(function () {
  'use strict';
  const DX = window.DX = window.DX || {};
  // 🔗 Dirección limpia: se sacan las etiquetas de seguimiento que agregan otros sitios (?utm_source=chatgpt.com, ?fbclid=…)
  try {
    const u = new URL(location.href);
    const junk = [...u.searchParams.keys()].filter(k => /^(utm_\w+|fbclid|gclid|msclkid|ref)$/i.test(k));
    if (junk.length) { junk.forEach(k => u.searchParams.delete(k)); history.replaceState(history.state, '', u.pathname + u.search + u.hash); }
  } catch (e) { /* nada */ }
  const LS_LIST = 'dxProfiles', LS_CUR = 'dxProfile';
  const get = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
  const set = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { console.warn('perfiles', e); } };
  const slug = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'perfil';

  const list = () => {
    const l = get(LS_LIST, []).filter(p => p && typeof p.id === 'string');
    if (!l.some(p => p.id === '')) l.unshift({ id: '', name: '', pic: '' });
    return l;
  };
  let cur = get(LS_CUR, '');
  if (!list().some(p => p.id === cur)) cur = '';

  const PR = DX.profiles = {
    current: cur,
    /** Sufijo para claves de este dispositivo que son de cada perfil ('' en el principal). */
    sfx: cur ? `.${cur}` : '',
    list,
    me: () => list().find(p => p.id === PR.current) || { id: '', name: '', pic: '' },
    /** Clave de sincronización (nube) del perfil: los perfiles con el mismo nombre se sincronizan entre dispositivos. */
    syncKey: () => (PR.current ? (PR.me().syncKey || slug(PR.me().name)) : ''),
    /** Guarda nombre y foto chiquita del perfil actual en la lista (para mostrarlos sin abrir su base). */
    updateMe(patch) {
      const l = list(); const i = l.findIndex(p => p.id === PR.current); if (i < 0) return;
      l[i] = { ...l[i], ...patch }; set(LS_LIST, l);
    },
    /** Entrar con otro perfil: se recarga la página con sus datos. */
    switchTo(id, { showLogin = true } = {}) {
      set(LS_CUR, id);
      try { if (showLogin) sessionStorage.setItem('dxShowLogin', '1'); } catch (e) { /* nada */ }
      location.reload();
    },
    create(name) {
      const nm = String(name || '').trim().slice(0, 40); if (!nm) return null;
      const id = `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      const l = list(); l.push({ id, name: nm, pic: '', syncKey: slug(nm), createdAt: Date.now() }); set(LS_LIST, l);
      return id;
    },
    /** Borra un perfil de la lista y su base de datos (no el principal ni el actual). */
    async remove(id) {
      if (!id || id === PR.current) return false;
      set(LS_LIST, list().filter(p => p.id !== id));
      try { indexedDB.deleteDatabase(`DictadoXD-Escritorio-MyDrive-${id}`); } catch (e) { /* nada */ }
      return true;
    },
  };
})();
