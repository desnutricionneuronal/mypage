/* =====================================================================
   Almacenamiento compartido (IndexedDB)
   Una única base de datos para TODAS las aplicaciones. Cada registro tiene
   un ID estable. La caché en memoria se actualiza solo cuando la
   transacción terminó bien: lo que se ve en pantalla es lo que quedó
   guardado en el dispositivo.
   Preparado para un backend futuro: todas las escrituras pasan por
   commit(), que es el único punto que habría que sincronizar.
   ===================================================================== */
(function () {
  'use strict';
  const DX = window.DX;
  // Base de datos de la versión con My Spacebook. La versión anterior usaba 'DictadoXD-Escritorio':
  // la primera vez se copian (solo lectura) sus datos; esa base vieja nunca se modifica.
  // 👥 Cada perfil tiene su propia base (el principal usa la de siempre)
  const PROFILE = (DX.profiles && DX.profiles.current) || '';
  const DB_NAME = PROFILE ? `DictadoXD-Escritorio-MyDrive-${PROFILE}` : 'DictadoXD-Escritorio-MyDrive';
  const ORIGINAL_DB = 'DictadoXD-Escritorio';
  const DB_VERSION = 2;   // v2: + 'goals' (metas)
  const BASE_STORES = ['folders', 'files', 'blobs', 'notes', 'tags', 'tasks', 'events', 'settings'];
  // Espacio de estudio: cuadernos y páginas, fuentes propias, flashcards, mapas, repasos, pomodoro, metas, etc.
  const STUDY_STORES = ['notebooks', 'pages', 'fonts', 'decks', 'cards', 'maps', 'reviews', 'countdowns', 'classes', 'pomodoro', 'courses', 'achievements', 'goals'];
  const STORES = [...BASE_STORES, ...STUDY_STORES];
  const KEY = s => (s === 'settings' ? 'key' : 'id');
  let db = null;
  const cache = {};
  const listeners = new Set();
  let pending = null;
  let channel = null;

  function openDB() {
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) { reject(new Error('Este navegador no permite IndexedDB.')); return; }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const d = req.result;
        for (const s of STORES) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s, { keyPath: KEY(s) });
      };
      let note = null;
      req.onsuccess = () => { if (note) note.remove(); const d = req.result; d.onversionchange = () => { d.close(); }; resolve(d); };
      req.onerror = () => { if (note) note.remove(); reject(req.error); };
      // Otra pestaña con la versión anterior tiene la base abierta: se espera (sin fallar) a que la cierres.
      req.onblocked = () => {
        if (note || !document.body) return;
        note = document.createElement('div');
        note.style.cssText = 'position:fixed;inset:auto 20px 20px 20px;z-index:99999;background:#fff4d6;border:2px solid #f0c060;border-radius:14px;padding:14px 18px;font:15px Segoe UI,sans-serif;color:#5a4a20;box-shadow:0 8px 24px rgba(0,0,0,.2)';
        note.textContent = '⏳ Hay otra pestaña abierta con la versión anterior de DictadoXD-Escritorio. Cerrala y esta se abre sola con la versión nueva.';
        document.body.append(note);
      };
    });
  }
  /** Copia (una sola vez) los datos de la base de la versión original. Nunca la modifica ni la crea. */
  async function importOriginal(since = 0) {
    try {
      if (!indexedDB.databases) return 0;
      const list = await indexedDB.databases();
      if (!list.some(d => d.name === ORIGINAL_DB)) return 0;
      const src = await new Promise((resolve, reject) => {
        const r = indexedDB.open(ORIGINAL_DB);
        r.onupgradeneeded = () => { r.transaction.abort(); };   // si no existiera, no se crea
        r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
      });
      let n = 0;
      try {
        const ts = r => (r && (r.updatedAt || r.modifiedAt || r.createdAt)) || 0;
        const names = BASE_STORES.filter(s => src.objectStoreNames.contains(s) && (!since || (s !== 'settings' && s !== 'blobs')));
        const newFiles = [];
        for (const s of names) {
          let rows = await reqP(src.transaction(s, 'readonly').objectStore(s).getAll());
          if (since) {
            // Puesta al día: solo lo que se creó o cambió en la versión anterior DESPUÉS de la primera copia,
            // y solo si acá no hay una versión más nueva del mismo registro.
            const local = new Map((await reqP(db.transaction(s, 'readonly').objectStore(s).getAll())).map(r => [r.id, r]));
            rows = rows.filter(r => ts(r) > since && (!local.has(r.id) || ts(local.get(r.id)) < ts(r)));
            if (s === 'files') newFiles.push(...rows.filter(r => r.type === 'file').map(r => r.id));
          }
          if (!rows.length) continue;
          await new Promise((res, rej) => { const t = db.transaction(s, 'readwrite'); const os = t.objectStore(s); for (const r of rows) os.put(r); t.oncomplete = res; t.onerror = () => rej(t.error); });
          n += rows.length;
        }
        // contenido de los archivos nuevos de la puesta al día
        if (newFiles.length && src.objectStoreNames.contains('blobs')) {
          for (const id of newFiles) {
            const b = await reqP(src.transaction('blobs', 'readonly').objectStore('blobs').get(id));
            if (b) await reqP(db.transaction('blobs', 'readwrite').objectStore('blobs').put(b));
          }
        }
      } finally { src.close(); }
      return n;
    } catch (e) { console.warn('No se pudieron importar los datos de la versión original:', e); return 0; }
  }
  const reqP = req => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
  async function readAll(s) { return reqP(db.transaction(s, 'readonly').objectStore(s).getAll()); }
  async function reload(names) {
    for (const s of names) {
      if (s === 'blobs' || !cache[s]) continue;
      const map = new Map();
      for (const r of await readAll(s)) map.set(r[KEY(s)], r);
      cache[s] = map;
    }
  }
  function emit(names) {
    if (!pending) {
      pending = new Set();
      queueMicrotask(() => {
        const changed = pending; pending = null;
        for (const fn of [...listeners]) { try { fn(changed); } catch (e) { console.error(e); } }
      });
    }
    for (const n of names) pending.add(n);
  }
  const clone = o => (typeof structuredClone === 'function' ? structuredClone(o) : JSON.parse(JSON.stringify(o)));

  const S = (DX.store = {
    STUDY_STORES,
    ready: false,
    persisted: false,
    async init() {
      db = await openDB();
      // Primera vez en esta copia: traer los datos de la original
      const flag = await reqP(db.transaction('settings', 'readonly').objectStore('settings').get('_myDriveImport'));
      if (!flag) {
        S.imported = PROFILE ? 0 : await importOriginal();
        await reqP(db.transaction('settings', 'readwrite').objectStore('settings').put({ key: '_myDriveImport', value: { at: Date.now(), count: S.imported } }));
      } else {
        // Al pasar My Spacebook a ser la versión principal (2026-12-07): una sola vez, traer lo que se haya
        // agregado o cambiado en la versión anterior mientras se probaba esta.
        const done = await reqP(db.transaction('settings', 'readonly').objectStore('settings').get('_promoteSync'));
        if (!done) {
          S.caughtUp = PROFILE ? 0 : await importOriginal((flag.value && flag.value.at) || Date.now());
          await reqP(db.transaction('settings', 'readwrite').objectStore('settings').put({ key: '_promoteSync', value: { at: Date.now(), count: S.caughtUp } }));
        }
      }
      for (const s of STORES) if (s !== 'blobs') cache[s] = new Map();
      await reload(STORES);
      S.ready = true;
      try { if (navigator.storage && navigator.storage.persist) S.persisted = await navigator.storage.persist(); } catch (e) { /* opcional */ }
      // Otras pestañas abiertas del mismo escritorio: recargar lo que cambió.
      if ('BroadcastChannel' in window) {
        channel = new BroadcastChannel(`dxd-store-mydrive${PROFILE ? `-${PROFILE}` : ''}`);
        channel.onmessage = async ev => { const names = ev.data && ev.data.stores; if (Array.isArray(names)) { await reload(names); emit([...names, ...(ev.data.keys || [])]); } };
      }
    },
    /** Copias de los registros (modificar la copia y guardarla con put). */
    all(s) { return [...cache[s].values()].map(clone); },
    get(s, id) { const v = cache[s].get(id); return v ? clone(v) : null; },
    has(s, id) { return cache[s].has(id); },
    count(s) { return cache[s].size; },
    /** Escritura atómica: {put:[[store,obj],...], del:[[store,id],...]} */
    commit(ops) {
      const puts = (ops.put || []).map(([s, o]) => [s, s === 'blobs' ? o : clone(o)]);
      const dels = ops.del || [];
      const names = [...new Set([...puts, ...dels].map(x => x[0]))];
      if (!names.length) return Promise.resolve();
      return new Promise((resolve, reject) => {
        let t;
        try { t = db.transaction(names, 'readwrite'); } catch (e) { reject(e); return; }
        for (const [s, o] of puts) t.objectStore(s).put(o);
        for (const [s, id] of dels) t.objectStore(s).delete(id);
        t.oncomplete = () => {
          for (const [s, o] of puts) if (s !== 'blobs') cache[s].set(o[KEY(s)], o);
          for (const [s, id] of dels) if (s !== 'blobs') cache[s].delete(id);
          // Además de 'settings', se avisa qué ajuste cambió ('settings:clave'): así una app
          // que usa un solo ajuste no se redibuja entera cada vez que se guarda otro.
          const keys = puts.filter(p => p[0] === 'settings').map(p => `settings:${p[1].key}`);
          emit([...names, ...keys]);
          if (channel) channel.postMessage({ stores: names, keys });
          resolve();
        };
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error || new Error('La transacción se canceló (¿espacio insuficiente?).'));
      });
    },
    put(s, o) { return S.commit({ put: [[s, o]] }); },
    del(s, id) { return S.commit({ del: [[s, id]] }); },
    /** IDs de todos los archivos binarios guardados (para la sincronización). */
    blobIds() { return reqP(db.transaction('blobs', 'readonly').objectStore('blobs').getAllKeys()); },
    getBlobRecord(id) { return reqP(db.transaction('blobs', 'readonly').objectStore('blobs').get(id)); },
    getBlob(id) { return reqP(db.transaction('blobs', 'readonly').objectStore('blobs').get(id)).then(r => (r ? r.blob : null)); },
    setting(key, def) { const r = cache.settings.get(key); return r ? clone(r.value) : def; },
    setSetting(key, value) { return S.put('settings', { key, value }); },
    /** fn(Set<storeName>) se llama después de cada cambio guardado. */
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    async estimate() { try { return navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate() : null; } catch (e) { return null; } },
  });
})();
