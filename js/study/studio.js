/* =====================================================================
   My Spacebook · espacio de estudio
   Registro de secciones que aparecen en el panel lateral del Spacebook
   (General · Productividad · Personalización).
   Cada herramienta se registra sola desde su archivo: si una herramienta
   no está, no aparece (nada de botones decorativos).
   ===================================================================== */
(function () {
  'use strict';
  const DX = window.DX, U = DX.util, h = U.h, S = DX.store;

  const GROUPS = [
    { id: 'general', label: 'General' },
    { id: 'productivity', label: 'Productividad' },
    { id: 'personal', label: 'Personalización' },
  ];
  const sections = [];
  const widgets = [];
  const ST = (DX.study = {
    GROUPS,
    /** { id, group, label, icon, order, render(el, api) → cleanup?, action?() } */
    register(sec) { const i = sections.findIndex(s => s.id === sec.id); if (i >= 0) sections.splice(i, 1, sec); else sections.push(sec); },
    get: id => sections.find(s => s.id === id) || null,
    list: () => sections.slice().sort((a, b) => (a.order || 50) - (b.order || 50)),
    /** Tarjetas del Inicio: { id, label, order, render(el, api) → elemento o null } */
    widget(w) { const i = widgets.findIndex(x => x.id === w.id); if (i >= 0) widgets.splice(i, 1, w); else widgets.push(w); },
    widgets: () => widgets.slice().sort((a, b) => (a.order || 50) - (b.order || 50)),
    /** Abre el Spacebook en una sección del espacio de estudio. */
    open(id, params = {}) { return DX.wm.open('drive', { studio: id, ...params }); },
    /** Cuenta acciones para logros y estadísticas (lo usa «Logros»). */
    bump(key, n = 1) { const c = S.setting('study.counters', {}) || {}; c[key] = (c[key] || 0) + n; return S.setSetting('study.counters', c).then(() => { document.dispatchEvent(new CustomEvent('dx-study', { detail: { key } })); }); },
    counter: key => ((S.setting('study.counters', {}) || {})[key] || 0),
  });

  /* ---------------- General ---------------- */
  ST.register({ id: 'home', group: 'general', label: 'Inicio', icon: '🏠', order: 1, render: (el, api) => renderHome(el, api) });
  ST.register({ id: 'subjects', group: 'general', label: 'Mis materias', icon: '📚', order: 2, action: api => api.navigate(null) });
  ST.register({ id: 'calendar', group: 'general', label: 'Calendario', icon: '📅', order: 3, action: () => DX.wm.open('calendar', {}) });
  ST.register({ id: 'mytasks', group: 'general', label: 'Mis tareas', icon: '✅', order: 4, action: () => DX.wm.open('tasks', {}) });

  /* ---------------- Inicio ---------------- */
  function renderHome(el, api) {
    const wrap = h('div.st-home');
    /* Banner personalizable: una imagen tuya (JPG, PNG…) arriba del Inicio. Sin imagen, solo
       queda un botoncito para ponerla. Se guarda en este dispositivo (y entra en la copia de seguridad). */
    const BANNER_ID = 'home-banner';
    const POS = [['top', 'Arriba'], ['center', 'Centro'], ['bottom', 'Abajo']];
    let bannerURL = null;
    const pickBanner = () => {
      const inp = h('input', { type: 'file', accept: 'image/*', hidden: true });
      inp.addEventListener('change', async () => {
        const f = inp.files[0]; inp.remove(); if (!f) return;
        if (!/^image\//.test(f.type || '')) { UI.toast('Elegí una imagen (JPG, PNG, GIF o WEBP).', 'info'); return; }
        await S.put('blobs', { id: BANNER_ID, blob: f }); await S.setSetting('home.banner', { id: BANNER_ID, at: Date.now() });
        paint();
      });
      document.body.append(inp); inp.click();
    };
    const bannerEl = () => {
      const cfgB = S.setting('home.banner', null);
      if (!cfgB) return h('div.st-banner-add', h('button.btn.sm', { type: 'button', title: 'Poner una imagen tuya arriba del Inicio', on: { click: pickBanner } }, '🖼 Poner un banner'));
      const pos = S.setting('home.bannerPos', 'center');
      const img = h('img', { alt: '', draggable: 'false', style: { objectPosition: `center ${pos}` } });
      S.getBlob(cfgB.id).then(b => { if (!b) return; if (bannerURL) URL.revokeObjectURL(bannerURL); bannerURL = URL.createObjectURL(b); img.src = bannerURL; });
      const nextPos = POS[(POS.findIndex(p => p[0] === pos) + 1) % POS.length];
      return h('div.st-banner', img, h('div.st-banner-gloss'),
        h('div.st-banner-tools',
          h('button.btn.sm', { type: 'button', on: { click: pickBanner } }, '🖼 Cambiar'),
          h('button.btn.sm', { type: 'button', title: 'Qué parte de la imagen se ve', on: { click: async () => { await S.setSetting('home.bannerPos', nextPos[0]); paint(); } } }, `↕ ${POS.find(p => p[0] === pos)[1]}`),
          h('button.btn.sm', { type: 'button', on: { click: async () => { await S.setSetting('home.banner', null); paint(); } } }, 'Quitar')));
    };
    const paint = () => {
      U.clear(wrap);
      wrap.append(bannerEl());
      const grid = h('div.st-widgets');
      for (const w of ST.widgets()) { try { const card = w.render(api); if (card) grid.append(card); } catch (err) { console.error(err); } }
      // Accesos a las herramientas que ya existen
      const tools = ST.list().filter(s => s.group !== 'general' && s.id !== 'home');
      if (tools.length) grid.append(h('section.st-card.st-shortcuts', h('h3', '🧰 Herramientas'),
        h('div.st-short-grid', tools.map(s => h('button.st-short', { type: 'button', on: { click: () => api.show(s.id) } }, h('span.st-short-ic', s.icon), h('span', s.label))))));
      wrap.append(grid);
    };
    paint();
    el.append(wrap);
    const off = S.on(ch => { if (['notebooks', 'pages', 'countdowns', 'reviews', 'tasks', 'events', 'settings', 'goals', 'pomodoro'].some(s => ch.has(s))) paint(); });
    return off;
  }
})();
