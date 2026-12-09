/* =====================================================================
   Cuaderno digital
   - Varios cuadernos (nombre, color, icono, materia) con páginas.
   - Páginas con fondo propio (blanco, rayado, cuadriculado, punteado,
     cuadrícula matemática, libre que crece, personalizado).
   - Tinta vectorial con el motor DX.ink (lápiz digital con presión real).
   - Imágenes (insertar, arrastrar, pegar, mover, redimensionar, rotar,
     recortar) y cuadros de texto con formato.
   - Seleccionar, mover, copiar, pegar, duplicar; deshacer/rehacer.
   - Guardado automático en IndexedDB (stores 'notebooks', 'pages', 'blobs').
   ===================================================================== */
(function () {
  'use strict';
  const DX = window.DX, U = DX.util, h = U.h, S = DX.store, UI = DX.ui, Ink = DX.ink;
  const NB = (DX.notebook = {});
  const PAGE_W = 1000, PAGE_H = 1414;   // proporción A4
  NB.PAGE_W = PAGE_W; NB.PAGE_H = PAGE_H;
  NB.BGS = { blank: 'Blanco', lined: 'Rayado', grid: 'Cuadriculado', dots: 'Punteado', math: 'Cuadrícula matemática', free: 'Libre (crece hacia abajo)', custom: 'Personalizado' };
  NB.ICONS = ['📓', '📒', '📕', '📗', '📘', '📙', '📔', '✍️', '🧪', '🧮', '🌍', '🏛️', '🎨', '🎵', '💻', '🧬', '📐', '⚖️', '🌱', '⭐', '🐰', '💡', '🗺️', '📊'];
  NB.COLORS = ['#f29bb8', '#f7b267', '#f5d76e', '#9cda5d', '#7fd1c7', '#83cadd', '#9fb4f5', '#c3a6f0', '#e8a0d8', '#c9b99a', '#a7a7a7', '#5b9bd5'];
  const SYSTEM_FONTS = [
    { css: 'Segoe UI, Arial, sans-serif', label: 'Clara (Segoe UI)' }, { css: 'Arial, Helvetica, sans-serif', label: 'Arial' },
    { css: 'Georgia, serif', label: 'Georgia' }, { css: '"Times New Roman", serif', label: 'Times New Roman' },
    { css: 'Verdana, sans-serif', label: 'Verdana' }, { css: '"Trebuchet MS", sans-serif', label: 'Trebuchet' },
    { css: '"Comic Sans MS", cursive', label: 'Comic Sans' }, { css: '"Courier New", monospace', label: 'Courier (máquina)' },
    { css: '"Segoe Print", cursive', label: 'Segoe Print (manuscrita)' }, { css: '"Segoe Script", cursive', label: 'Segoe Script' }, { css: '"Ink Free", cursive', label: 'Ink Free' },
  ];
  /** Fuentes para los cuadros de texto: las del sistema + las creadas en «My Handwriting». */
  NB.fontList = () => [...((DX.handwriting && DX.handwriting.fontList && DX.handwriting.fontList()) || []), ...SYSTEM_FONTS];
  const DEFAULT_TEXT = { font: 'Segoe UI, Arial, sans-serif', size: 26, color: '#3d3a4a', bold: false, italic: false, underline: false, align: 'left', lh: 1.4, ls: 0 };

  /* =================== Datos =================== */
  const now = () => Date.now();
  NB.list = () => S.all('notebooks').sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  NB.pagesOf = nb => (nb.pageIds || []).map(id => S.get('pages', id)).filter(Boolean);
  const newPage = (nbId, bg) => ({ id: U.uid('pg'), notebookId: nbId, title: '', bg: bg ? { ...bg } : { type: 'lined' }, w: PAGE_W, h: PAGE_H, items: [], thumb: '', createdAt: now(), updatedAt: now() });
  NB.create = async ({ name, color, icon, subjectId, bg }) => {
    const nb = { id: U.uid('nb'), name: (name || 'Cuaderno nuevo').trim(), color: color || '#f29bb8', icon: icon || '📓', subjectId: subjectId || null, pageIds: [], defaultBg: bg || { type: 'lined' }, createdAt: now(), updatedAt: now() };
    const p = newPage(nb.id, nb.defaultBg); nb.pageIds.push(p.id);
    await S.commit({ put: [['notebooks', nb], ['pages', p]] });
    DX.study && DX.study.bump('notebooks');
    return nb;
  };
  /** Marca el cuaderno como modificado (lee el registro recién, para no pisar páginas agregadas). Una vez por segundo como mucho. */
  const touched = new Map();
  NB.touch = async id => { const t = now(); if (t - (touched.get(id) || 0) < 1000) return; touched.set(id, t); const nb = S.get('notebooks', id); if (nb) { nb.updatedAt = t; await S.put('notebooks', nb); } };
  NB.update = async (id, patch) => { const nb = S.get('notebooks', id); if (!nb) return null; Object.assign(nb, patch, { updatedAt: now() }); await S.put('notebooks', nb); return nb; };
  NB.addPage = async (nbId, { after = null, bg = null } = {}) => {
    const nb = S.get('notebooks', nbId); if (!nb) return null;
    const ref = after ? S.get('pages', after) : null;
    const p = newPage(nbId, bg || (ref && ref.bg) || nb.defaultBg);
    const i = after ? nb.pageIds.indexOf(after) + 1 : nb.pageIds.length;
    nb.pageIds.splice(i, 0, p.id); nb.updatedAt = now();
    await S.commit({ put: [['notebooks', nb], ['pages', p]] });
    return p;
  };
  NB.duplicatePage = async pageId => {
    const p = S.get('pages', pageId); if (!p) return null;
    const nb = S.get('notebooks', p.notebookId); if (!nb) return null;
    const c = { ...p, id: U.uid('pg'), title: p.title ? `${p.title} (copia)` : '', items: p.items.map(it => ({ ...it, id: U.uid(it.type === 'stroke' ? 'stk' : it.type === 'image' ? 'img' : 'txt') })), createdAt: now(), updatedAt: now() };
    nb.pageIds.splice(nb.pageIds.indexOf(pageId) + 1, 0, c.id); nb.updatedAt = now();
    await S.commit({ put: [['notebooks', nb], ['pages', c]] });
    return c;
  };
  const blobIdsOf = p => [...(p.items || []).filter(i => i.type === 'image' || i.type === 'media').map(i => i.blob), p.bg && p.bg.image].filter(Boolean);
  /** Borra blobs de imágenes que ya no usa ninguna página. */
  async function gcBlobs(candidates, ignorePages = new Set()) {
    if (!candidates.length) return;
    const used = new Set();
    for (const p of S.all('pages')) if (!ignorePages.has(p.id)) blobIdsOf(p).forEach(b => used.add(b));
    for (const f of S.all('fonts')) (f.blobs || []).forEach(b => used.add(b));
    const del = [...new Set(candidates)].filter(b => !used.has(b)).map(b => ['blobs', b]);
    if (del.length) await S.commit({ del });
  }
  NB.deletePage = async pageId => {
    const p = S.get('pages', pageId); if (!p) return;
    const nb = S.get('notebooks', p.notebookId);
    const put = [];
    if (nb) { nb.pageIds = nb.pageIds.filter(x => x !== pageId); if (!nb.pageIds.length) { const np = newPage(nb.id, nb.defaultBg); nb.pageIds.push(np.id); put.push(['pages', np]); } nb.updatedAt = now(); put.push(['notebooks', nb]); }
    await S.commit({ put, del: [['pages', pageId]] });
    await gcBlobs(blobIdsOf(p));
  };
  NB.movePage = async (nbId, from, to) => {
    const nb = S.get('notebooks', nbId); if (!nb || from === to) return;
    const [x] = nb.pageIds.splice(from, 1); nb.pageIds.splice(to, 0, x); nb.updatedAt = now();
    await S.put('notebooks', nb);
  };
  NB.duplicate = async id => {
    const nb = S.get('notebooks', id); if (!nb) return null;
    const c = { ...nb, id: U.uid('nb'), name: `${nb.name} (copia)`, pageIds: [], createdAt: now(), updatedAt: now() };
    const put = [];
    for (const p of NB.pagesOf(nb)) { const q = { ...p, id: U.uid('pg'), notebookId: c.id }; c.pageIds.push(q.id); put.push(['pages', q]); }
    put.push(['notebooks', c]);
    await S.commit({ put });
    return c;
  };
  NB.remove = async id => {
    const nb = S.get('notebooks', id); if (!nb) return;
    const pages = NB.pagesOf(nb);
    await S.commit({ del: [['notebooks', id], ...pages.map(p => ['pages', p.id])] });
    await gcBlobs(pages.flatMap(blobIdsOf));
  };

  /* =================== Imágenes =================== */
  const imgCache = new Map();   // blobId -> { bmp, w, h } | Promise
  NB.loadImage = blobId => {
    const c = imgCache.get(blobId);
    if (c) return c instanceof Promise ? c : Promise.resolve(c);
    const p = S.getBlob(blobId).then(async b => { if (!b) throw new Error('Imagen no encontrada'); const bmp = await createImageBitmap(b); const v = { bmp, w: bmp.width, h: bmp.height }; imgCache.set(blobId, v); return v; })
      .catch(err => { imgCache.delete(blobId); throw err; });
    imgCache.set(blobId, p);
    return p;
  };
  const imgNow = blobId => { const c = imgCache.get(blobId); return c && !(c instanceof Promise) ? c : null; };
  NB.storeImage = async file => {
    const id = U.uid('nbimg');
    await S.put('blobs', { id, blob: file });
    const v = await NB.loadImage(id);
    return { id, w: v.w, h: v.h };
  };

  /* =================== Mis stickers (imágenes que subís vos) ===================
     Se guardan una vez en este dispositivo (setting «nb.stickerLib») y se usan en la
     tapa y en las páginas. Lo ideal: PNG con fondo transparente (también GIF o JPG). */
  NB.stickerLib = () => (S.setting('nb.stickerLib', []) || []).filter(x => x && x.id);
  NB.addStickers = async files => {
    const imgs = [...files].filter(f => /^image\//.test(f.type || '') || /\.(png|gif|webp|jpe?g|svg)$/i.test(f.name || ''));
    if (!imgs.length) { UI.toast('Elegí imágenes (PNG, GIF, JPG, WEBP o SVG).', 'info'); return []; }
    const added = [];
    for (const f of imgs) { const id = U.uid('nbst'); await S.put('blobs', { id, blob: f }); added.push({ id, name: (f.name || 'sticker').replace(/\.[^.]+$/, ''), gif: f.type === 'image/gif', at: Date.now() }); }
    await S.setSetting('nb.stickerLib', [...added, ...NB.stickerLib()]);
    UI.toast(`✨ ${U.plural(added.length, 'sticker guardado', 'stickers guardados')} en «Mis stickers».`, 'ok');
    return added;
  };
  /** Fotos de la compu como stickers. Devuelve los stickers agregados. */
  NB.stickerFromPC = () => new Promise(resolve => {
    const inp = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true });
    inp.addEventListener('change', async () => { const fs = [...inp.files]; inp.remove(); resolve(fs.length ? await NB.addStickers(fs) : []); });
    window.addEventListener('focus', () => setTimeout(() => { if (inp.isConnected && !inp.files.length) { inp.remove(); resolve([]); } }, 600), { once: true });
    document.body.append(inp); inp.click();
  });
  /** Una foto del Spacebook como sticker (se copia a «Mis stickers»). */
  NB.stickerFromDrive = () => new Promise(resolve => {
    const files = S.all('files').filter(f => f.type === 'file' && (/^image\//.test(f.mime || '') || f.kind === 'image' || /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(f.name || '')));
    if (!files.length) { UI.toast('Todavía no hay fotos en el Spacebook. Subilas a cualquier carpeta y aparecen acá.', 'info'); resolve([]); return; }
    const urls = []; let got = [];
    const g2 = h('div.nb-dpick', files.slice(0, 80).map(f => { const t = h('div.nb-dpick-img'); S.getBlob(f.id).then(b => { if (b) { const u = URL.createObjectURL(b); urls.push(u); t.style.backgroundImage = `url("${u}")`; } }); return h('button.nb-dpick-it', { type: 'button', title: f.name, on: { click: async () => { const b = await S.getBlob(f.id); if (b) got = await NB.addStickers([new File([b], f.name, { type: b.type || f.mime || 'image/png' })]); d2.close(); } } }, t, h('small', f.name)); }));
    const d2 = UI.dialog({ title: 'Elegí una foto del Spacebook para usar de sticker', icon: '📘', width: 600, body: g2, actions: [{ label: 'Cerrar' }], onClose: () => { urls.forEach(u => URL.revokeObjectURL(u)); resolve(got); } });
  });
  NB.removeSticker = async id => { await S.setSetting('nb.stickerLib', NB.stickerLib().filter(x => x.id !== id)); };
  const stURLs = new Map();
  NB.stickerURL = id => { if (stURLs.has(id)) return Promise.resolve(stURLs.get(id)); return S.getBlob(id).then(b => { if (!b) return null; const u = URL.createObjectURL(b); stURLs.set(id, u); return u; }); };
  /** Elegir un sticker de «Mis stickers» (o subir nuevos). Devuelve el id o null. */
  NB.pickSticker = ({ title = 'Mis stickers', multi = false } = {}) => new Promise(resolve => {
    let done = false, dlg = null;
    const grid = h('div.nb-stlib');
    const finish = v => { if (done) return; done = true; resolve(v); if (dlg) dlg.close(); };
    // Una foto nueva (de la compu o del Spacebook) se usa directamente
    const upload = async () => { const add = await NB.stickerFromPC(); if (add.length === 1) finish(add[0].id); else paint(); };
    const fromDrive = async () => { const add = await NB.stickerFromDrive(); if (add[0]) finish(add[0].id); else paint(); };
    function paint() {
      U.clear(grid);
      const lib = NB.stickerLib();
      grid.append(h('button.nb-stlib-add', { type: 'button', title: 'Subir imágenes (podés elegir varias)', on: { click: upload } }, h('b', '💻'), h('small', 'Foto de la compu')));
      grid.append(h('button.nb-stlib-add', { type: 'button', title: 'Elegir una foto que ya está en el Spacebook', on: { click: fromDrive } }, h('b', '📘'), h('small', 'Foto del Spacebook')));
      for (const s of lib) {
        const im = h('img', { alt: s.name, draggable: 'false' });
        NB.stickerURL(s.id).then(u => { if (u) im.src = u; });
        grid.append(h('div.nb-stlib-it', { title: s.name },
          h('button.nb-stlib-pick', { type: 'button', on: { click: () => finish(s.id) } }, im),
          h('button.nb-stlib-x', { type: 'button', title: 'Quitar de «Mis stickers» (no se borra de donde ya lo pegaste)', on: { click: async e => { e.stopPropagation(); await NB.removeSticker(s.id); paint(); } } }, '×')));
      }
      if (!lib.length) grid.append(h('p.small.nb-stlib-empty', 'Tus stickers son fotos: elegí una de la compu (💻) o del Spacebook (📘). Cualquier foto sirve; si es un PNG con fondo transparente queda recortada, y los GIF se mueven. Quedan guardadas acá para usarlas en todos tus cuadernos.'));
    }
    paint();
    dlg = UI.dialog({ title, icon: '✨', width: 620, body: grid,
      actions: [{ label: 'Cerrar' }], onClose: () => finish(null) });
  });

  /* =================== Tapa del libro (decorable) =================== */
  NB.COVER_PATTERNS = {
    none: 'Lisa',
    stripes: 'Rayas',
    dots: 'Lunares',
    grid: 'Cuadros',
    linen: 'Tela',
    confetti: 'Confeti',
    waves: 'Ondas',
    hearts: 'Corazones',
    stars: 'Estrellas',
  };
  const PAT_CSS = {
    none: '',
    stripes: 'repeating-linear-gradient(45deg, rgba(255,255,255,.2) 0 12px, transparent 12px 26px)',
    dots: 'radial-gradient(circle, rgba(255,255,255,.42) 0 2.6px, transparent 3.2px) 0 0 / 20px 20px',
    grid: 'linear-gradient(rgba(255,255,255,.22) 1.5px, transparent 1.5px) 0 0 / 22px 22px, linear-gradient(90deg, rgba(255,255,255,.22) 1.5px, transparent 1.5px) 0 0 / 22px 22px',
    linen: 'repeating-linear-gradient(0deg, rgba(0,0,0,.05) 0 1px, transparent 1px 3px), repeating-linear-gradient(90deg, rgba(255,255,255,.07) 0 1px, transparent 1px 4px)',
    confetti: 'radial-gradient(circle at 20% 30%, rgba(255,255,255,.5) 0 3px, transparent 3.5px) 0 0 / 60px 60px, radial-gradient(circle at 70% 60%, rgba(255,240,150,.55) 0 2.5px, transparent 3px) 0 0 / 50px 50px, radial-gradient(circle at 40% 80%, rgba(150,220,255,.5) 0 2.5px, transparent 3px) 0 0 / 70px 70px',
    waves: 'radial-gradient(circle at 50% 120%, transparent 0 14px, rgba(255,255,255,.22) 15px 18px, transparent 19px) 0 0 / 36px 22px',
    hearts: `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><path d="M20 30 C8 22 6 14 12 11 C16 9 19 12 20 14 C21 12 24 9 28 11 C34 14 32 22 20 30Z" fill="white" fill-opacity=".3"/></svg>')}") 0 0 / 40px 40px`,
    stars: `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="46" height="46"><path d="M23 9l3.6 8.3 9 .8-6.8 6 2 8.8L23 28.3 15.2 33l2-8.8-6.8-6 9-.8z" fill="white" fill-opacity=".33"/></svg>')}") 0 0 / 46px 46px`,
  };
  /** Tapa con valores por defecto (a partir del color, icono y nombre del cuaderno). */
  NB.coverOf = nb => {
    const c = nb.cover || {};
    return { color: c.color || nb.color || '#f29bb8', color2: c.color2 || c.color || nb.color || '#f29bb8', pattern: c.pattern || 'linen', title: c.title != null ? c.title : nb.name, subtitle: c.subtitle || '',
      titleColor: c.titleColor || '#4a3f5c', font: c.font || '"Segoe Print", "Segoe UI", cursive', label: c.label !== false, labelY: c.labelY != null ? c.labelY : 30,
      stickers: Array.isArray(c.stickers) ? c.stickers : [], image: c.image || null, imageAlpha: c.imageAlpha != null ? c.imageAlpha : 1 };
  };
  const coverURLs = new Map();
  const coverImgURL = id => { if (coverURLs.has(id)) return Promise.resolve(coverURLs.get(id)); return S.getBlob(id).then(b => { if (!b) return null; const u = URL.createObjectURL(b); coverURLs.set(id, u); return u; }); };
  /** Elemento de la tapa (se adapta al ancho: todo está en % y unidades del contenedor). */
  NB.coverEl = (nb, cv = NB.coverOf(nb), opts = {}) => {
    const el = h('div.nb-bk', { style: { '--c1': cv.color, '--c2': cv.color2 } });
    const img = h('div.nb-bk-img', { style: { opacity: String(cv.imageAlpha) } });
    if (cv.image) coverImgURL(cv.image).then(u => { if (u) img.style.backgroundImage = `url("${u}")`; }).catch(() => {});
    const pat = h('div.nb-bk-pat'); if (PAT_CSS[cv.pattern]) pat.style.background = PAT_CSS[cv.pattern];
    el.append(img, pat, h('div.nb-bk-spine'), h('div.nb-bk-shine'));
    if (cv.title || cv.subtitle) {
      el.append(h('div.nb-bk-label', { class: cv.label ? 'nb-bk-label' : 'nb-bk-label bare', style: { top: `${cv.labelY}%`, color: cv.titleColor, fontFamily: cv.font } },
        cv.title ? h('b', cv.title) : null, cv.subtitle ? h('small', cv.subtitle) : null));
    }
    cv.stickers.forEach((s, i) => {
      const cls = `nb-bk-st${s.img ? ' img' : ''}${opts.selSticker === i ? ' on' : ''}`;
      const style = { left: `${s.x}%`, top: `${s.y}%`, transform: `translate(-50%,-50%) rotate(${s.r || 0}deg)` };
      if (s.img) { const im = h('img', { class: cls, dataset: { i: String(i) }, alt: '', draggable: 'false', style: { ...style, width: `${s.s * 1.6}cqw` } }); NB.stickerURL(s.img).then(u => { if (u) im.src = u; }); el.append(im); }
      else el.append(h('span.nb-bk-st', { dataset: { i: String(i) }, class: cls, style: { ...style, fontSize: `${s.s}cqw` } }, s.e));   // stickers viejos (emoji)
    });
    return el;
  };
  /** Decorar la tapa: colores, diseño, título, foto y stickers (arrastrables). */
  NB.coverDialog = nbId => new Promise(resolve => {
    const nb = S.get('notebooks', nbId); if (!nb) { resolve(null); return; }
    const cv = JSON.parse(JSON.stringify(NB.coverOf(nb)));
    let selSt = -1;
    const prevBox = h('div.nb-cvd-prev');
    const paint = () => {
      U.clear(prevBox);
      const el = NB.coverEl(nb, cv, { selSticker: selSt });
      prevBox.append(el);
      // mover stickers y el título arrastrando
      el.querySelectorAll('.nb-bk-st').forEach(st => st.addEventListener('pointerdown', e => {
        e.preventDefault(); selSt = +st.dataset.i; paintStCtl();
        const r = el.getBoundingClientRect(); const s = cv.stickers[selSt];
        el.querySelectorAll('.nb-bk-st').forEach(x => x.classList.toggle('on', x === st));
        const mv = ev => { s.x = Math.max(0, Math.min(100, ((ev.clientX - r.left) / r.width) * 100)); s.y = Math.max(0, Math.min(100, ((ev.clientY - r.top) / r.height) * 100)); st.style.left = `${s.x}%`; st.style.top = `${s.y}%`; };
        const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
        window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
      }));
      const lab = el.querySelector('.nb-bk-label');
      if (lab) lab.addEventListener('pointerdown', e => {
        e.preventDefault(); const r = el.getBoundingClientRect();
        const mv = ev => { cv.labelY = Math.max(2, Math.min(85, ((ev.clientY - r.top) / r.height) * 100 - 5)); lab.style.top = `${cv.labelY}%`; };
        const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
        window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
      });
    };
    const colorBtn = (key, label) => {
      const b = h('button.nb-cvd-col', { type: 'button', title: label, style: { background: cv[key] } });
      b.addEventListener('click', () => {
        const pk = NB.colorPicker(cv[key], c => { cv[key] = c; b.style.background = c; paint(); });
        UI.dialog({ title: label, icon: '🎨', width: 340, body: pk.el, actions: [{ label: 'Listo', kind: 'primary' }] });
      });
      return h('label.nb-cvd-c', b, h('span.small', label));
    };
    const patRow = h('div.nb-cvd-pats', Object.entries(NB.COVER_PATTERNS).map(([k, l]) => {
      const b = h('button.nb-cvd-pat', { type: 'button', title: l, class: cv.pattern === k ? 'nb-cvd-pat on' : 'nb-cvd-pat', style: { '--c1': cv.color, '--c2': cv.color2 } }, h('i', { style: { background: PAT_CSS[k] || 'none' } }), h('small', l));
      b.addEventListener('click', () => { cv.pattern = k; patRow.querySelectorAll('.nb-cvd-pat').forEach(x => x.classList.toggle('on', x === b)); paint(); });
      return b;
    }));
    const title = h('input.inp', { type: 'text', value: cv.title, placeholder: 'Título de la tapa', on: { input: () => { cv.title = title.value; paint(); } } });
    const sub = h('input.inp', { type: 'text', value: cv.subtitle, placeholder: 'Ej.: 3er año · 2027', on: { input: () => { cv.subtitle = sub.value; paint(); } } });
    const font = h('select.inp', { on: { change: () => { cv.font = font.value; paint(); } } }, NB.fontList().map(f => h('option', { value: f.css, selected: f.css === cv.font, style: { fontFamily: f.css } }, f.label)));
    const tcol = h('input', { type: 'color', value: cv.titleColor, title: 'Color del título', on: { input: () => { cv.titleColor = tcol.value; paint(); } } });
    const label = h('input', { type: 'checkbox', checked: cv.label, on: { change: () => { cv.label = label.checked; paint(); } } });
    const imgAlpha = h('input', { type: 'range', min: '0.1', max: '1', step: '0.05', value: String(cv.imageAlpha), on: { input: () => { cv.imageAlpha = +imgAlpha.value; paint(); } } });
    const setImage = async blob => { const id = U.uid('nbcov'); await S.put('blobs', { id, blob }); cv.image = id; paint(); };
    const pickPC = () => { const inp = h('input', { type: 'file', accept: 'image/*', hidden: true }); inp.addEventListener('change', () => { const f = inp.files[0]; inp.remove(); if (f) setImage(f); }); document.body.append(inp); inp.click(); };
    const pickDrive = () => {
      const files = S.all('files').filter(f => f.type === 'file' && (/^image\//.test(f.mime || '') || f.kind === 'image' || /\.(png|jpe?g|gif|webp|bmp)$/i.test(f.name || '')));
      if (!files.length) { UI.toast('No hay fotos en el Spacebook todavía.', 'info'); return; }
      const urls = [];
      const grid = h('div.nb-dpick', files.slice(0, 60).map(f => { const t = h('div.nb-dpick-img'); S.getBlob(f.id).then(b => { if (b) { const u = URL.createObjectURL(b); urls.push(u); t.style.backgroundImage = `url("${u}")`; } }); return h('button.nb-dpick-it', { type: 'button', title: f.name, on: { click: async () => { d.close(); const b = await S.getBlob(f.id); if (b) setImage(b); } } }, t, h('small', f.name)); }));
      const d = UI.dialog({ title: 'Foto del Spacebook para la tapa', icon: '📘', width: 600, body: grid, actions: [{ label: 'Cerrar' }], onClose: () => urls.forEach(u => URL.revokeObjectURL(u)) });
    };
    const stCtl = h('div.nb-cvd-stctl');
    const paintStCtl = () => {
      U.clear(stCtl);
      const s = cv.stickers[selSt];
      if (!s) { stCtl.append(h('span.small', 'Tocá un sticker de «Mis stickers» para pegarlo. En la tapa, arrastralos para moverlos.')); return; }
      const size = h('input', { type: 'range', min: '5', max: '60', step: '1', value: String(s.s), on: { input: () => { s.s = +size.value; paint(); } } });
      const rot = h('input', { type: 'range', min: '-45', max: '45', step: '1', value: String(s.r || 0), on: { input: () => { s.r = +rot.value; paint(); } } });
      stCtl.append(h('span', 'Sticker elegido:'), h('label.small', 'Tamaño ', size), h('label.small', 'Giro ', rot),
        h('button.btn.sm.danger', { type: 'button', on: { click: () => { cv.stickers.splice(selSt, 1); selSt = -1; paint(); paintStCtl(); } } }, '🗑 Quitar'));
    };
    // «Mis stickers»: imágenes que subiste (se pegan con un toque)
    const stickers = h('div.nb-cvd-sts');
    const addSt = id => { cv.stickers.push({ img: id, x: 30 + Math.random() * 40, y: 55 + Math.random() * 30, s: 16, r: Math.round(Math.random() * 20 - 10) }); selSt = cv.stickers.length - 1; paint(); paintStCtl(); };
    const paintLib = () => {
      U.clear(stickers);
      for (const s of NB.stickerLib()) { const im = h('img', { alt: s.name, draggable: 'false' }); NB.stickerURL(s.id).then(u => { if (u) im.src = u; }); stickers.append(h('button.nb-cvd-st.img', { type: 'button', title: `Pegar «${s.name}»`, on: { click: () => addSt(s.id) } }, im)); }
    };
    const stFrom = src => async () => { const add = await (src === 'pc' ? NB.stickerFromPC() : NB.stickerFromDrive()); paintLib(); for (const a of add) addSt(a.id); };
    paintLib();
    const body = h('div.nb-cvd',
      prevBox,
      h('div.nb-cvd-ctl',
        h('div.nb-cvd-sec', h('b', '🎨 Colores'), h('div.row', colorBtn('color', 'Color principal'), colorBtn('color2', 'Color del degradé'))),
        h('div.nb-cvd-sec', h('b', '🧵 Diseño'), patRow),
        h('div.nb-cvd-sec', h('b', '🏷 Título'), title, sub, h('div.row', font, tcol, h('label.small', label, ' Etiqueta'))),
        h('div.nb-cvd-sec', h('b', '🖼 Foto de tapa'), h('div.row', h('button.btn.sm', { type: 'button', on: { click: pickPC } }, '💻 De la compu'), h('button.btn.sm', { type: 'button', on: { click: pickDrive } }, '📘 Del Spacebook'), h('button.btn.sm', { type: 'button', on: { click: () => { cv.image = null; paint(); } } }, 'Quitar')), h('label.small', 'Transparencia ', imgAlpha)),
        h('div.nb-cvd-sec', h('b', '✨ Stickers (fotos)'), h('p.small', 'Pegá fotos encima de la tapa como stickers: de la compu o del Spacebook. Las que ya usaste quedan abajo para volver a pegarlas con un toque.'),
          h('div.row', h('button.btn.sm', { type: 'button', on: { click: stFrom('pc') } }, '💻 Foto de la compu'), h('button.btn.sm', { type: 'button', on: { click: stFrom('drive') } }, '📘 Foto del Spacebook'),
            h('button.btn.sm', { type: 'button', title: 'Ver y quitar fotos guardadas en «Mis stickers»', on: { click: async () => { const id = await NB.pickSticker({ title: 'Mis stickers · elegí uno para la tapa' }); paintLib(); if (id) addSt(id); } } }, '✨ Mis stickers…')), stickers, stCtl)));
    paint(); paintStCtl();
    let saved = false;
    UI.dialog({ title: `Tapa de «${nb.name}»`, icon: '📕', width: 860, body,
      actions: [{ label: 'Cancelar' }, { label: 'Guardar tapa', kind: 'primary', run: async () => { const n = await NB.update(nbId, { cover: cv }); saved = true; resolve(n); } }],
      onClose: () => { if (!saved) resolve(null); } });
  });

  /* =================== Selector de color (cualquier color) =================== */
  const hex2rgb = c => { const n = parseInt(c.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const rgb2hex = (r, g, b) => `#${[r, g, b].map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;
  const rgb2hsv = (r, g, b) => { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; let hh = 0; if (d) { hh = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; hh *= 60; if (hh < 0) hh += 360; } return [hh, mx ? d / mx : 0, mx]; };
  const hsv2rgb = (hh, s, v) => { const c = v * s, x = c * (1 - Math.abs(((hh / 60) % 2) - 1)), m = v - c; const [r, g, b] = hh < 60 ? [c, x, 0] : hh < 120 ? [x, c, 0] : hh < 180 ? [0, c, x] : hh < 240 ? [0, x, c] : hh < 300 ? [x, 0, c] : [c, 0, x]; return [(r + m) * 255, (g + m) * 255, (b + m) * 255]; };
  /** Cuadro de saturación/brillo + barra de tono + código hex. { el, get(), set(hex) } */
  NB.colorPicker = (initial, onChange) => {
    let [H, Sv, V] = rgb2hsv(...hex2rgb(initial || '#2f3a5a'));
    const sv = h('canvas.cp-sv', { width: 260, height: 160 });
    const svDot = h('i.cp-dot');
    const hue = h('input.cp-hue', { type: 'range', min: '0', max: '360', step: '1', title: 'Tono' });
    const hexIn = h('input.inp.sm.cp-hex', { type: 'text', maxlength: '7', spellcheck: 'false', title: 'Código del color (ej.: #ff88aa)' });
    const sw = h('span.cp-sw');
    const native = h('input', { type: 'color', title: 'Selector del sistema (con cuentagotas si tu navegador lo tiene)' });
    const cur = () => rgb2hex(...hsv2rgb(H, Sv, V));
    function paintSV() {
      const x = sv.getContext('2d'), W = sv.width, Hh = sv.height;
      x.fillStyle = `hsl(${H},100%,50%)`; x.fillRect(0, 0, W, Hh);
      const g1 = x.createLinearGradient(0, 0, W, 0); g1.addColorStop(0, '#fff'); g1.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g1; x.fillRect(0, 0, W, Hh);
      const g2 = x.createLinearGradient(0, 0, 0, Hh); g2.addColorStop(0, 'rgba(0,0,0,0)'); g2.addColorStop(1, '#000'); x.fillStyle = g2; x.fillRect(0, 0, W, Hh);
    }
    function paint(fromHex) {
      const c = cur();
      svDot.style.left = `${Sv * 100}%`; svDot.style.top = `${(1 - V) * 100}%`; svDot.style.background = c;
      hue.value = String(Math.round(H)); sw.style.background = c; native.value = c;
      if (!fromHex) hexIn.value = c;
      onChange && onChange(c);
    }
    let drag = false;
    const pick = e => { const r = sv.getBoundingClientRect(); Sv = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); V = Math.max(0, Math.min(1, 1 - (e.clientY - r.top) / r.height)); paint(); };
    const svWrap = h('div.cp-svwrap', sv, svDot);
    svWrap.addEventListener('pointerdown', e => { drag = true; try { svWrap.setPointerCapture(e.pointerId); } catch (err) { /* nada */ } pick(e); e.preventDefault(); });
    svWrap.addEventListener('pointermove', e => { if (drag) pick(e); });
    svWrap.addEventListener('pointerup', () => { drag = false; });
    hue.addEventListener('input', () => { H = +hue.value; paintSV(); paint(); });
    hexIn.addEventListener('input', () => { let v = hexIn.value.trim(); if (!v.startsWith('#')) v = `#${v}`; if (/^#[0-9a-f]{6}$/i.test(v)) { [H, Sv, V] = rgb2hsv(...hex2rgb(v)); paintSV(); paint(true); } else if (/^#[0-9a-f]{3}$/i.test(v)) { const f = `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`; [H, Sv, V] = rgb2hsv(...hex2rgb(f)); paintSV(); paint(true); } });
    native.addEventListener('input', () => api.set(native.value));
    const el = h('div.cp', svWrap, h('div.cp-row', sw, hue), h('div.cp-row', h('span.small', 'Código:'), hexIn, h('span.grow'), h('label.small.cp-native', '🎯 Sistema ', native)));
    const api = { el, get: cur, set(c) { if (!/^#[0-9a-f]{6}$/i.test(c)) return; [H, Sv, V] = rgb2hsv(...hex2rgb(c)); paintSV(); paint(); } };
    paintSV(); paint();
    return api;
  };

  /* =================== Dibujo de una página =================== */
  /** Fondo (ctx en unidades de página). */
  NB.drawBackground = (ctx, page) => {
    const W = page.w, H = page.h, bg = page.bg || { type: 'blank' };
    ctx.fillStyle = bg.color || '#ffffff'; ctx.fillRect(0, 0, W, H);
    if (bg.type === 'custom' && bg.image) {
      const im = imgNow(bg.image);
      if (im) { const k = Math.max(W / im.w, H / im.h); ctx.globalAlpha = bg.imageAlpha == null ? 1 : bg.imageAlpha; ctx.drawImage(im.bmp, (W - im.w * k) / 2, (H - im.h * k) / 2, im.w * k, im.h * k); ctx.globalAlpha = 1; }
    }
    const pattern = bg.type === 'custom' ? (bg.pattern || 'none') : bg.type;
    const line = bg.lineColor || '#c9dcef';
    ctx.lineWidth = 1;
    if (pattern === 'lined') {
      ctx.strokeStyle = line; ctx.beginPath();
      for (let y = 140; y < H - 30; y += 38) { ctx.moveTo(0, y + 0.5); ctx.lineTo(W, y + 0.5); }
      ctx.stroke();
      ctx.strokeStyle = bg.marginColor || '#f2a6b6'; ctx.beginPath(); ctx.moveTo(100.5, 0); ctx.lineTo(100.5, H); ctx.stroke();
    } else if (pattern === 'grid') {
      ctx.strokeStyle = line; ctx.beginPath();
      for (let x = 25; x < W; x += 25) { ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, H); }
      for (let y = 25; y < H; y += 25) { ctx.moveTo(0, y + 0.5); ctx.lineTo(W, y + 0.5); }
      ctx.stroke();
    } else if (pattern === 'dots') {
      ctx.fillStyle = bg.lineColor || '#b9c7d6';
      for (let x = 25; x < W; x += 25) for (let y = 25; y < H; y += 25) { ctx.beginPath(); ctx.arc(x, y, 1.6, 0, Math.PI * 2); ctx.fill(); }
    } else if (pattern === 'math') {
      ctx.strokeStyle = bg.lineColor || '#dbe7f3'; ctx.beginPath();
      for (let x = 10; x < W; x += 10) { ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, H); }
      for (let y = 10; y < H; y += 10) { ctx.moveTo(0, y + 0.5); ctx.lineTo(W, y + 0.5); }
      ctx.stroke();
      ctx.strokeStyle = '#a9c4e0'; ctx.lineWidth = 1.4; ctx.beginPath();
      for (let x = 50; x < W; x += 50) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
      for (let y = 50; y < H; y += 50) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
      ctx.stroke();
    }
  };
  /** Rectángulo de un elemento (para seleccionar). */
  NB.bboxOf = it => {
    if (it.type === 'stroke') return Ink.bbox(it);
    if (it.type === 'text') return { x: it.x, y: it.y, w: it.w, h: it.h || 40 };
    const a = (it.rot || 0) * Math.PI / 180, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
    const W = it.w * c + it.h * s, H = it.w * s + it.h * c;
    return { x: it.x + it.w / 2 - W / 2, y: it.y + it.h / 2 - H / 2, w: W, h: H };
  };
  function drawImageItem(ctx, it) {
    const im = imgNow(it.blob); if (!im) return false;
    const cr = it.crop || { x: 0, y: 0, w: 1, h: 1 };
    ctx.save();
    ctx.translate(it.x + it.w / 2, it.y + it.h / 2); ctx.rotate((it.rot || 0) * Math.PI / 180);
    ctx.drawImage(im.bmp, cr.x * im.w, cr.y * im.h, cr.w * im.w, cr.h * im.h, -it.w / 2, -it.h / 2, it.w, it.h);
    ctx.restore();
    return true;
  }
  /** GIF, video o link en una imagen fija (PNG/PDF y miniaturas): el GIF con su primer cuadro, el video y el link como tarjeta. */
  function drawMediaStill(ctx, it) {
    ctx.save();
    ctx.translate(it.x + it.w / 2, it.y + it.h / 2); ctx.rotate((it.rot || 0) * Math.PI / 180);
    const x = -it.w / 2, y = -it.h / 2, w = it.w, hh = it.h;
    const rr = (fill, stroke) => { ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, w, hh, 14); else ctx.rect(x, y, w, hh); ctx.fillStyle = fill; ctx.fill(); if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 2; ctx.stroke(); } };
    const im = it.blob && imgNow(it.blob);
    if (it.type === 'media' && it.kind === 'gif' && im) { ctx.drawImage(im.bmp, x, y, w, hh); ctx.restore(); return; }
    ctx.textBaseline = 'middle';
    if (it.type === 'link') {
      rr('#ffffff', '#d9cfe6');
      ctx.fillStyle = '#3d3a4a'; ctx.font = '700 22px Segoe UI, Arial, sans-serif';
      ctx.fillText(String(it.title || it.url).slice(0, 48), x + 18, y + Math.min(hh / 2 - 12, 34));
      ctx.fillStyle = '#7a6a90'; ctx.font = '16px Segoe UI, Arial, sans-serif';
      ctx.fillText(`🔗 ${String(it.url).slice(0, 64)}`, x + 18, y + Math.min(hh / 2 + 16, 64));
    } else {
      rr('#2b2838');
      ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.beginPath(); const s = Math.min(w, hh) * 0.16; ctx.moveTo(-s * 0.7, -s); ctx.lineTo(s, 0); ctx.lineTo(-s * 0.7, s); ctx.closePath(); ctx.fill();
      ctx.font = '16px Segoe UI, Arial, sans-serif'; ctx.fillText(it.kind === 'gif' ? 'GIF' : `Video${it.name ? `: ${it.name}` : ''}`.slice(0, 50), x + 14, y + hh - 20);
    }
    ctx.restore();
  }
  /** Imágenes y trazos, en orden. opts.move = {ids:Set, dx, dy}; opts.override = {id: item}. Devuelve las imágenes que faltaba cargar. */
  NB.drawItems = (ctx, items, opts = {}) => {
    const missing = [];
    for (let it of items) {
      if (it.type === 'text') continue;
      if (opts.override && opts.override[it.id]) it = opts.override[it.id];
      const mv = opts.move && opts.move.ids.has(it.id);
      if (mv) { ctx.save(); ctx.translate(opts.move.dx, opts.move.dy); }
      if (it.type === 'stroke') Ink.drawStroke(ctx, it);
      else if (it.type === 'image' && !drawImageItem(ctx, it)) missing.push(it.blob);
      else if ((it.type === 'media' || it.type === 'link') && opts.export) drawMediaStill(ctx, it);   // en pantalla son elementos vivos
      if (mv) ctx.restore();
    }
    return missing;
  };
  /* --- Texto en canvas (para exportar y miniaturas) --- */
  NB.fontCSS = st => `${st.italic ? 'italic ' : ''}${st.bold ? '700' : '400'} ${st.size}px ${st.font}`;
  NB.layoutText = (ctx, it) => {
    const st = { ...DEFAULT_TEXT, ...(it.style || {}) };
    ctx.font = NB.fontCSS(st);
    try { ctx.letterSpacing = `${st.ls || 0}px`; } catch (e) { /* navegadores viejos */ }
    const lines = [];
    for (const para of String(it.text || '').split('\n')) {
      const words = para.split(/(\s+)/); let cur = '';
      for (const w of words) {
        const test = cur + w;
        if (cur && ctx.measureText(test).width > it.w && w.trim()) { lines.push({ t: cur.replace(/\s+$/, ''), last: false }); cur = w.replace(/^\s+/, ''); }
        else cur = test;
      }
      lines.push({ t: cur, last: true });
    }
    return { st, lines, lh: st.size * st.lh };
  };
  NB.drawText = (ctx, it) => {
    if (DX.handwriting && DX.handwriting.drawText && DX.handwriting.handles(it)) return DX.handwriting.drawText(ctx, it);
    const { st, lines, lh } = NB.layoutText(ctx, it);
    ctx.save(); ctx.fillStyle = st.color; ctx.textBaseline = 'alphabetic';
    lines.forEach((ln, i) => {
      const y = it.y + lh * i + (lh - st.size) / 2 + st.size * 0.82;
      const w = ctx.measureText(ln.t).width;
      let x = it.x;
      if (st.align === 'center') x = it.x + (it.w - w) / 2; else if (st.align === 'right') x = it.x + it.w - w;
      if (st.align === 'justify' && !ln.last && ln.t.includes(' ')) {
        const parts = ln.t.split(' '), wsum = parts.reduce((a, p) => a + ctx.measureText(p).width, 0), gap = (it.w - wsum) / (parts.length - 1);
        let xx = it.x; for (const p of parts) { ctx.fillText(p, xx, y); xx += ctx.measureText(p).width + gap; }
      } else ctx.fillText(ln.t, x, y);
      if (st.underline && ln.t) { ctx.fillRect(st.align === 'justify' && !ln.last ? it.x : x, y + st.size * 0.12, st.align === 'justify' && !ln.last ? it.w : w, Math.max(1, st.size / 16)); }
    });
    ctx.restore();
  };
  /** Página completa en un canvas (exportar / miniatura). scale = píxeles por unidad. */
  NB.renderPage = async (page, scale = 1, opts = {}) => {
    const blobs = blobIdsOf(page);
    await Promise.all(blobs.map(b => NB.loadImage(b).catch(() => null)));
    if (DX.handwriting && DX.handwriting.ready) await DX.handwriting.ready();
    try { await document.fonts.ready; } catch (e) { /* nada */ }
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(page.w * scale)); c.height = Math.max(1, Math.round((opts.height || page.h) * scale));
    const ctx = c.getContext('2d');
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    if (opts.offsetY) ctx.translate(0, -opts.offsetY);
    NB.drawBackground(ctx, page);
    NB.drawItems(ctx, page.items || [], { export: true });
    for (const it of page.items || []) if (it.type === 'text') NB.drawText(ctx, it);
    return c;
  };

  /* =================== Preferencias del cuaderno =================== */
  const PREF_KEY = 'nb.prefs';
  const defPrefs = () => ({
    tool: 'pen', tools: Object.fromEntries(Object.entries(Ink.TOOLS).map(([k, t]) => [k, { size: t.size, opacity: t.opacity, hard: t.hard, color: k === 'highlighter' ? '#f7e34f' : '#2f3a5a' }])),
    favs: ['#2f3a5a', '#1f6fd1', '#d0304f', '#2f9e5b', '#8a4fd1', '#f08a24', '#f7e34f', '#7fd1c7'], palette: [],
    stab: 3, sens: 1, eraser: 'partial', penOnly: 'auto', barrel: 'eraser', zoom: 0, thumbs: true,
  });
  const prefs = () => { const p = S.setting(PREF_KEY, null); const d = defPrefs(); return p ? { ...d, ...p, tools: { ...d.tools, ...(p.tools || {}) } } : d; };
  const savePrefs = p => S.setSetting(PREF_KEY, p);

  /* =================== Ventana del cuaderno =================== */
  function createNotebookView(ctx) {
    let nb = S.get('notebooks', ctx.params.notebookId);
    if (!nb) { ctx.body.append(h('div.app-error', 'Ese cuaderno ya no existe.')); return {}; }
    const P = prefs();
    let pageIdx = Math.max(0, Math.min((nb.pageIds || []).length - 1, nb.pageIds.indexOf(ctx.params.pageId)));
    let page = null, items = [];
    let undo = [], redo = [];
    let zoom = 1, sel = new Set(), activeText = null;
    const dpr = () => Math.min(3, window.devicePixelRatio || 1);

    const root = h('div.app.nb-app', { tabindex: '-1', style: { '--nbc': nb.color } });
    ctx.body.append(root);

    /* ---------- Barra de herramientas (compacta) ---------- */
    const toolBtns = {};
    const toolBtn = (id, icon, title) => (toolBtns[id] = h('button.nb-tool', { type: 'button', title, dataset: { tool: id }, on: { click: () => setTool(id) } }, icon));
    const drawGroup = h('div.nb-group', ...Ink.DRAW_TOOLS.map(k => toolBtn(k, Ink.TOOLS[k].icon, Ink.TOOLS[k].label)), toolBtn('eraser', Ink.TOOLS.eraser.icon, 'Borrador (también: la goma del lápiz o el botón lateral)'));
    const editGroup = h('div.nb-group', toolBtn('select', '⬚', 'Seleccionar, mover, copiar (V)'), toolBtn('text', '𝐓', 'Cuadro de texto (T)'), h('button.nb-tool', { type: 'button', title: 'Insertar: foto, GIF, video (de la compu o del Spacebook) o link', on: { click: e => insertMenu(e.currentTarget) } }, '🖼️'), toolBtn('hand', '✋', 'Mover la hoja (también: barra espaciadora o dos dedos)'));
    const colorDot = h('button.nb-colordot', { type: 'button', title: 'Paleta de colores', on: { click: e => openPalette(e.currentTarget) } });
    const favBox = h('div.nb-favs');
    const sizeIn = h('input.nb-range', { type: 'range', min: '0.5', max: '60', step: '0.5', title: 'Grosor', on: { input: () => { curTool().size = +sizeIn.value; sizeLbl.textContent = (+sizeIn.value).toFixed(1); savePrefsSoon(); paintPreview(); } } });
    const sizeLbl = h('span.nb-val');
    const opIn = h('input.nb-range.sm', { type: 'range', min: '0.05', max: '1', step: '0.05', title: 'Opacidad', on: { input: () => { curTool().opacity = +opIn.value; opLbl.textContent = `${Math.round(opIn.value * 100)}%`; savePrefsSoon(); paintPreview(); } } });
    const opLbl = h('span.nb-val');
    // Dureza: 100 % = borde nítido · 0 % = muy blando (difuminado)
    const hdIn = h('input.nb-range.sm', { type: 'range', min: '0', max: '1', step: '0.05', title: 'Dureza del borde (blando ↔ duro)', on: { input: () => { curTool().hard = +hdIn.value; hdLbl.textContent = `${Math.round(hdIn.value * 100)}%`; savePrefsSoon(); paintPreview(); } } });
    const hdLbl = h('span.nb-val');
    const prevC = h('canvas.nb-preview', { width: 150, height: 44, title: 'Así se ve tu trazo' });
    const undoBtn = h('button.nb-tool', { type: 'button', title: 'Deshacer (Ctrl+Z)', on: { click: () => doUndo() } }, '↶');
    const redoBtn = h('button.nb-tool', { type: 'button', title: 'Rehacer (Ctrl+Y)', on: { click: () => doRedo() } }, '↷');
    const zoomLbl = h('button.nb-zoomlbl', { type: 'button', title: 'Ajustar', on: { click: () => (isBook() ? fitBook() : fitWidth()) } });
    const bookBtn = h('button.btn.sm.nb-bookbtn', { type: 'button', on: { click: () => { P.bookMode = !isBook(); savePrefsSoon(); applyBookMode(); } } });
    const penChip = h('button.nb-penchip', { type: 'button', title: 'Qué recibe el navegador de tu lápiz (clic para probarlo)', on: { click: () => Ink.diagnose() } });
    const saveChip = h('span.nb-saved', '✓ Guardado');
    const bar = h('div.nb-bar',
      h('button.nb-tool', { type: 'button', title: 'Mostrar u ocultar las páginas', on: { click: () => { P.thumbs = !P.thumbs; side.hidden = !P.thumbs; savePrefsSoon(); } } }, '☰'),
      h('button.nb-tool', { type: 'button', title: 'Cerrar el libro (ver y decorar la tapa)', on: { click: () => closeBook() } }, '📕'),
      drawGroup, editGroup,
      h('div.nb-group.nb-colors', colorDot, favBox),
      h('div.nb-group.nb-sliders', h('label.nb-sl', h('span', '⌀'), sizeIn, sizeLbl), h('label.nb-sl', h('span', '◐'), opIn, opLbl), h('label.nb-sl', { title: 'Dureza: blando ↔ duro' }, h('span', '◌'), hdIn, hdLbl), prevC),
      h('div.nb-group', undoBtn, redoBtn),
      h('div.nb-group', h('button.nb-tool', { type: 'button', title: 'Alejar', on: { click: () => setZoom(zoom / 1.2) } }, '－'), zoomLbl, h('button.nb-tool', { type: 'button', title: 'Acercar', on: { click: () => setZoom(zoom * 1.2) } }, '＋')),
      bookBtn,
      h('span.grow'), penChip, saveChip,
      h('button.nb-tool', { type: 'button', title: 'Fondo de la página, presión, estabilizador, borrador…', on: { click: e => settingsMenu(e.currentTarget) } }, '⚙'),
      h('button.nb-tool', { type: 'button', title: 'Exportar (PNG / PDF)', on: { click: e => exportMenu(e.currentTarget) } }, '⬇'));

    /* ---------- Cuerpo: miniaturas + hoja ---------- */
    const side = h('aside.nb-side'); side.hidden = !P.thumbs;
    const view = h('div.nb-view');
    const stage = h('div.nb-stage');
    const pageEl = h('div.nb-page');
    const bgC = h('canvas.nb-c'), inkC = h('canvas.nb-c'), liveC = h('canvas.nb-c.nb-live');
    const textLayer = h('div.nb-texts'), selLayer = h('div.nb-sellayer'), cursor = h('div.nb-cursor');
    // GIFs, videos y links: DOM debajo de la tinta (se puede dibujar encima) y sus botones arriba de todo
    const mediaLayer = h('div.nb-media'), actLayer = h('div.nb-acts');
    pageEl.append(bgC, mediaLayer, inkC, liveC, textLayer, actLayer, selLayer, cursor);
    // Libro abierto: la hoja de al lado (la otra mitad de la doble página). Tocala para escribir en ella.
    const partnerEl = h('div.nb-partner'); partnerEl.hidden = true;
    stage.append(partnerEl, pageEl);
    view.append(stage);
    const textbar = h('div.nb-textbar'); textbar.hidden = true;
    const viewWrap = h('div.nb-viewwrap', view);
    root.append(bar, h('div.nb-body', side, viewWrap), textbar);
    const bgX = bgC.getContext('2d'), inkX = inkC.getContext('2d'), liveX = liveC.getContext('2d');

    /* ---------- Preferencias ---------- */
    const savePrefsSoon = U.debounce(() => savePrefs(P), 400);
    const curTool = () => P.tools[P.tool] || P.tools.pen;
    function setTool(id) {
      if (id !== 'select') clearSel();
      if (activeText && id !== 'text' && id !== 'select') activeText.blur();
      P.tool = id; savePrefsSoon(); paintTools();
    }
    function paintTools() {
      for (const [k, b] of Object.entries(toolBtns)) b.classList.toggle('on', k === P.tool);
      const t = curTool(), isInk = Ink.TOOLS[P.tool];
      sizeIn.disabled = opIn.disabled = !isInk;
      hdIn.disabled = !isInk || P.tool === 'eraser';
      if (isInk) {
        sizeIn.value = t.size; sizeLbl.textContent = (+t.size).toFixed(1); opIn.value = t.opacity; opLbl.textContent = `${Math.round(t.opacity * 100)}%`;
        const hd = t.hard != null ? t.hard : (Ink.TOOLS[P.tool].hard != null ? Ink.TOOLS[P.tool].hard : 1); hdIn.value = hd; hdLbl.textContent = `${Math.round(hd * 100)}%`;
      }
      paintPreview();
      colorDot.style.background = isInk && P.tool !== 'eraser' ? t.color : '#ddd';
      U.clear(favBox);
      P.favs.forEach((c, i) => favBox.append(h('button.nb-fav', { type: 'button', title: `${c} (clic derecho: reemplazar por el color actual)`, style: { background: c }, class: isInk && t.color === c ? 'nb-fav on' : 'nb-fav',
        on: { click: () => setColor(c), contextmenu: e => { e.preventDefault(); P.favs[i] = curTool().color; savePrefsSoon(); paintTools(); } } })));
      textLayer.classList.toggle('editable', P.tool === 'text' || P.tool === 'select');
      pageEl.dataset.tool = P.tool;
      undoBtn.disabled = !undo.length; redoBtn.disabled = !redo.length;
      paintPenChip();
    }
    /** Muestra cómo queda el trazo con la herramienta, color, tamaño, opacidad y dureza actuales. */
    function paintPreview() {
      const x = prevC.getContext('2d'), W = prevC.width, H = prevC.height;
      x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, W, H); x.fillStyle = '#fffdf8'; x.fillRect(0, 0, W, H);
      const T = Ink.TOOLS[P.tool];
      if (!T || P.tool === 'eraser') { x.fillStyle = '#b8aec8'; x.font = '12px sans-serif'; x.fillText(P.tool === 'eraser' ? 'Borrador' : '—', 10, 26); return; }
      const t = curTool(), k = Math.min(1, 26 / Math.max(1, t.size));
      const pts = []; for (let i = 0; i <= 40; i++) { const u = i / 40; pts.push([12 + u * (W - 24), H / 2 + Math.sin(u * Math.PI * 2) * 9, 0.2 + 0.8 * Math.sin(u * Math.PI), 0]); }
      Ink.drawStroke(x, { tool: P.tool, color: t.color, size: t.size * k, opacity: t.opacity, hard: t.hard, sens: P.sens, hp: true, pts });
    }
    function setColor(c) {
      if (activeText) { styleText({ color: c }); return; }
      if (P.tool === 'eraser' || !Ink.TOOLS[P.tool]) setTool('pen');
      curTool().color = c; savePrefsSoon(); paintTools();
    }
    function paintPenChip() {
      const c = Ink.caps;
      penChip.textContent = c.pen ? `✒ presión ${c.pressure ? '✓' : '✗'} · incl. ${c.tilt || c.altitude ? '✓' : '✗'}` : '✒ Probar mi lápiz';
      penChip.classList.toggle('ok', c.pen && c.pressure);
    }
    function openPalette() {
      const t = curTool();
      const start = /^#[0-9a-f]{6}$/i.test(t.color || '') ? t.color : '#2f3a5a';
      const picker = NB.colorPicker(start);
      const extra = (P.palette || []);
      const cols = [...new Set([...NB.COLORS, '#2f3a5a', '#000000', '#ffffff', '#1f6fd1', '#d0304f', '#2f9e5b', '#8a4fd1', '#f08a24', '#f7e34f', ...extra])];
      const box = h('div.nb-palette', cols.map(c => h('button.nb-fav', { type: 'button', style: { background: c }, title: c, on: { click: () => picker.set(c) } })));
      const use = c => { setColor(c); if (!NB.COLORS.includes(c) && !P.palette.includes(c)) P.palette = [...P.palette, c].slice(-16); savePrefsSoon(); };
      UI.dialog({ title: 'Elegí cualquier color', icon: '🎨', width: 420, body: h('div.nb-colorpick', picker.el, h('p.small', 'Rápidos y recientes:'), box,
        h('p.small', 'Los favoritos están en la barra. Clic derecho sobre un favorito lo reemplaza por el color que estás usando.')),
      actions: [{ label: '★ Usar y agregar a favoritos', run: () => { const c = picker.get(); P.favs = [c, ...P.favs.filter(x => x !== c)].slice(0, 8); use(c); } }, { label: 'Cancelar' }, { label: 'Usar este color', kind: 'primary', run: () => use(picker.get()) }] });
    }

    /* ---------- Página: tamaño y zoom ---------- */
    function layout() {
      const W = page.w * zoom, H = page.h * zoom;
      pageEl.style.width = `${W}px`; pageEl.style.height = `${H}px`;
      const ratio = Math.min(dpr() * zoom, Math.sqrt(16e6 / (page.w * page.h)));
      for (const c of [bgC, inkC, liveC]) { c.width = Math.round(page.w * ratio); c.height = Math.round(page.h * ratio); c.style.width = `${W}px`; c.style.height = `${H}px`; }
      for (const x of [bgX, inkX, liveX]) x.setTransform(ratio, 0, 0, ratio, 0, 0);
      for (const l of [textLayer, selLayer, mediaLayer, actLayer]) { l.style.width = `${page.w}px`; l.style.height = `${page.h}px`; l.style.transform = `scale(${zoom})`; }
      pageEl.style.setProperty('--z', zoom);
      zoomLbl.textContent = `${Math.round(zoom * 100)}%`;
      drawBg(); redraw(); renderTexts(); paintSel();
      paintPartner();
    }

    /* ---------- Modo libro: doble página abierta (como un libro de verdad) ----------
       Páginas de a pares: a la izquierda las impares (2, 4, 6… contando desde 1) y a la derecha
       las otras; la página 1 va a la derecha con el interior de la tapa a la izquierda.
       Se escribe en la hoja que tocás; la otra se ve igual, y al tocarla pasás a escribir ahí. */
    const isBook = () => P.bookMode !== false;
    let spread = false, partnerKey = null;
    const spreadOf = i => Math.floor((i + 1) / 2);
    const partnerIdx = () => (pageIdx % 2 === 0 ? pageIdx - 1 : pageIdx + 1);
    const editorLeft = () => spread && pageIdx % 2 === 1;
    function nextTarget() { return spread ? 2 * spreadOf(pageIdx) + 1 : pageIdx + 1; }
    function prevTarget() { return spread ? Math.max(0, 2 * (spreadOf(pageIdx) - 1)) : pageIdx - 1; }
    function slotClasses() {
      const left = editorLeft();
      pageEl.classList.toggle('slot-l', spread && left); pageEl.classList.toggle('slot-r', spread && !left);
      partnerEl.classList.toggle('slot-l', spread && !left); partnerEl.classList.toggle('slot-r', spread && left);
      partnerEl.style.order = left ? '2' : '0'; pageEl.style.order = '1';
    }
    function paintPartner(idx) {
      partnerEl.hidden = !spread; slotClasses();
      if (!spread || !page) return;
      if (idx == null) idx = partnerIdx();
      partnerEl.style.width = pageEl.style.width; partnerEl.style.height = pageEl.style.height;
      const p = idx >= 0 && idx < nb.pageIds.length ? S.get('pages', nb.pageIds[idx]) : null;
      const key = `${idx}:${p ? `${p.id}:${p.updatedAt || ''}` : ''}:${zoom.toFixed(3)}:${nb.pageIds.length}:${nb.updatedAt || ''}`;
      if (key === partnerKey) return;
      partnerKey = key;
      U.clear(partnerEl);
      partnerEl.classList.toggle('inside', idx < 0); partnerEl.classList.toggle('blank', idx >= 0 && !p);
      if (idx < 0) {
        const cv = NB.coverOf(nb);
        partnerEl.style.setProperty('--c1', cv.color || nb.color);
        partnerEl.title = 'Interior de la tapa (tocá para cerrar el libro)';
        partnerEl.append(h('div.nb-inside', h('span.nb-inside-ic', nb.icon || '📓'), h('b', nb.name), h('small', 'Este cuaderno es mío ♡')));
        return;
      }
      if (!p) { partnerEl.title = 'Agregar una página nueva'; partnerEl.append(h('div.nb-blankp', h('span', '＋'), h('small', 'Agregar una página'))); return; }
      partnerEl.title = `Página ${idx + 1} · tocala para escribir en ella`;
      if (p.thumb) partnerEl.append(h('img.nb-partner-img', { src: p.thumb, alt: '' }));
      NB.renderPage(p, Math.min(2.5, zoom * dpr())).then(c => { if (partnerKey !== key) return; c.classList.add('nb-partner-img'); U.clear(partnerEl); partnerEl.append(c); }).catch(() => {});
    }
    partnerEl.addEventListener('click', () => {
      if (!spread || flipping) return;
      const idx = partnerIdx();
      if (idx < 0) { closeBook(); return; }
      if (idx >= nb.pageIds.length) { addPageAfter(); return; }
      jumpPage(idx);
    });
    function fitBook() {
      if (!page) return;
      spread = view.clientWidth >= 640;
      const avW = view.clientWidth - (spread ? 150 : 110), avH = view.clientHeight - 74;
      const ph = Math.min(page.h, page.w * 1.5);
      const z = Math.min(avH / ph, avW / (page.w * (spread ? 2 : 1)));
      partnerKey = null;
      setZoom(Math.max(0.12, Math.min(2.5, z)));
      view.scrollTop = 0; view.scrollLeft = 0;
      paintTurn();
    }
    function applyBookMode(initial) {
      const on = isBook();
      stage.classList.toggle('book', on);
      bookBtn.textContent = on ? '🔍 Agrandar para escribir' : '📖 Ver como libro';
      bookBtn.title = on ? 'Una sola hoja grande, para escribir cómodo en los renglones' : 'Volver a ver el cuaderno abierto como un libro (doble página)';
      bookBtn.classList.toggle('primary', on); bookBtn.classList.toggle('blue', !on);
      if (on) { fitBook(); return; }
      spread = false; partnerEl.hidden = true; slotClasses();
      if (initial && P.zoom) setZoom(P.zoom); else fitWidth();
      paintTurn();
    }
    function setZoom(z, anchor) {
      z = Math.max(0.12, Math.min(4, z));
      const r = view.getBoundingClientRect();
      const ax = anchor ? anchor[0] - r.left : view.clientWidth / 2, ay = anchor ? anchor[1] - r.top : view.clientHeight / 2;
      const px = (view.scrollLeft + ax - pageEl.offsetLeft) / zoom, py = (view.scrollTop + ay - pageEl.offsetTop) / zoom;
      zoom = z; layout();
      view.scrollLeft = px * zoom + pageEl.offsetLeft - ax; view.scrollTop = py * zoom + pageEl.offsetTop - ay;
    }
    function fitWidth() { setZoom(Math.max(0.25, Math.min(2.5, (view.clientWidth - 48) / page.w))); }
    function drawBg() {
      bgX.save(); bgX.clearRect(0, 0, page.w, page.h); NB.drawBackground(bgX, page); bgX.restore();
      if (page.bg && page.bg.image && !imgNow(page.bg.image)) NB.loadImage(page.bg.image).then(drawBg).catch(() => {});
    }
    let moveState = null, overrideState = null;
    function redraw() {
      inkX.clearRect(0, 0, page.w, page.h);
      const missing = NB.drawItems(inkX, items, { move: moveState, override: overrideState });
      for (const b of new Set(missing)) NB.loadImage(b).then(() => redrawSoon()).catch(() => {});
      renderMedia();
    }

    /* ---------- GIFs, videos y links (clickeables) ---------- */
    const mediaURLs = new Map();   // id del archivo -> objectURL
    async function srcOf(it) {
      const key = it.blob || it.fileId; if (!key) return null;
      if (mediaURLs.has(key)) return mediaURLs.get(key);
      const b = await S.getBlob(key); if (!b) return null;
      const u = URL.createObjectURL(b); mediaURLs.set(key, u); return u;
    }
    const openURL = url => { if (!url) return; if (DX.openURL) DX.openURL(url); else window.open(url, '_blank', 'noopener'); };
    const sigOf = it => [it.type, it.kind, it.blob, it.fileId, it.url, it.title, it.href, it.thumb].join('|');
    function buildMedia(it) {
      const el = h('div.nb-m', { dataset: { id: it.id, sig: sigOf(it) } });
      if (it.type === 'link') {
        el.classList.add('nb-m-link');
        let host = ''; try { host = new URL(it.url).hostname.replace(/^www\./, ''); } catch (e) { host = it.url; }
        if (it.thumb) el.append(h('div.nb-m-thumb', h('img', { src: it.thumb, alt: '', draggable: 'false', referrerpolicy: 'no-referrer' }), h('span.nb-m-play', '▶')));
        el.append(h('div.nb-m-lt', h('b', it.title || host), h('small', `🔗 ${host}`)));
        return el;
      }
      const miss = () => { U.clear(el); el.append(h('div.nb-m-miss', it.kind === 'video' ? '🎬 Video no encontrado' : '🖼 GIF no encontrado')); };
      if (it.kind === 'gif') { const im = h('img', { alt: '', draggable: 'false' }); el.append(im); srcOf(it).then(u => { if (u) im.src = u; else miss(); }).catch(miss); }
      else if (it.kind === 'video') {
        const v = h('video', { playsinline: 'true', preload: 'auto', loop: 'true' }); el.append(v);
        srcOf(it).then(u => { if (u) v.src = `${u}#t=0.1`; else miss(); }).catch(miss);
      }
      return el;
    }
    function buildAct(it) {
      const parts = [];
      const stop = e => { e.stopPropagation(); };
      if (it.type === 'link') {
        parts.push(h('div.nb-act-link', { title: `Abrir ${it.url}`, on: { pointerdown: stop, click: () => openURL(it.url) } }));
      }
      if (it.type === 'media' && it.kind === 'video') {
        const play = h('button.nb-act-b', { type: 'button', title: 'Reproducir / pausar', on: { pointerdown: stop, click: e => { e.stopPropagation(); const v = mediaLayer.querySelector(`[data-id="${it.id}"] video`); if (!v) return; if (v.paused) { v.play().catch(() => {}); } else v.pause(); } } }, '▶');
        const snd = h('button.nb-act-b', { type: 'button', title: 'Sonido', on: { pointerdown: stop, click: e => { e.stopPropagation(); const v = mediaLayer.querySelector(`[data-id="${it.id}"] video`); if (!v) return; v.muted = !v.muted; snd.textContent = v.muted ? '🔇' : '🔊'; } } }, '🔊');
        parts.push(h('div.nb-act-ctrls', play, snd));
      }
      if (it.href && it.type !== 'link') parts.push(h('button.nb-act-href', { type: 'button', title: `Abrir ${it.href}`, on: { pointerdown: stop, click: e => { e.stopPropagation(); openURL(it.href); } } }, '🔗'));
      if (!parts.length) return null;
      return h('div.nb-act', { dataset: { id: it.id, sig: sigOf(it) } }, ...parts);
    }
    function placeEl(el, it, dx, dy) {
      Object.assign(el.style, { left: `${it.x + dx}px`, top: `${it.y + dy}px`, width: `${it.w}px`, height: `${it.h}px`, transform: it.rot ? `rotate(${it.rot}deg)` : '' });
    }
    function renderMedia() {
      const want = new Set();
      for (const it0 of items) {
        const isM = it0.type === 'media' || it0.type === 'link';
        if (!isM && !(it0.type === 'image' && it0.href)) continue;
        const it = (overrideState && overrideState[it0.id]) || it0;
        const mv = moveState && moveState.ids.has(it.id), dx = mv ? moveState.dx : 0, dy = mv ? moveState.dy : 0;
        want.add(it.id);
        if (isM) {
          let el = mediaLayer.querySelector(`[data-id="${it.id}"]`);
          if (el && el.dataset.sig !== sigOf(it)) { el.remove(); el = null; }
          if (!el) { el = buildMedia(it); mediaLayer.append(el); }
          placeEl(el, it, dx, dy);
        }
        let a = actLayer.querySelector(`[data-id="${it.id}"]`);
        if (a && a.dataset.sig !== sigOf(it)) { a.remove(); a = null; }
        if (!a) { a = buildAct(it); if (a) actLayer.append(a); }
        if (a) placeEl(a, it, dx, dy);
      }
      for (const el of [...mediaLayer.children, ...actLayer.children]) if (!want.has(el.dataset.id)) el.remove();
      // los videos actualizan el botón ▶/⏸
      for (const v of mediaLayer.querySelectorAll('video')) {
        if (v.dataset.wired) continue; v.dataset.wired = '1';
        const id = v.closest('.nb-m').dataset.id;
        const sync = () => { const b = actLayer.querySelector(`[data-id="${id}"] .nb-act-b`); if (b) b.textContent = v.paused ? '▶' : '⏸'; };
        v.addEventListener('play', sync); v.addEventListener('pause', sync);
      }
    }
    let raf = 0; const redrawSoon = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; redraw(); paintSel(); }); };
    const toPage = (cx, cy) => { const r = pageEl.getBoundingClientRect(); return [(cx - r.left) / zoom, (cy - r.top) / zoom]; };

    /* ---------- Guardado automático ---------- */
    const strip = it => (it.type === 'stroke' ? { id: it.id, type: 'stroke', tool: it.tool, color: it.color, size: it.size, opacity: it.opacity, hard: it.hard, sens: it.sens, hp: it.hp, pts: it.pts } : { ...it });
    let dirty = false;
    const mark = s => { saveChip.className = `nb-saved ${s}`; saveChip.textContent = { ok: '✓ Guardado', busy: '✎ Guardando…', err: '⚠ No se pudo guardar' }[s]; };
    async function savePage() {
      if (!dirty || !page) return;
      dirty = false;
      const rec = { ...page, items: items.map(strip), updatedAt: now() };
      try { await S.put('pages', rec); page = rec; mark(dirty ? 'busy' : 'ok'); thumbSoon(); await NB.touch(nb.id); }
      catch (err) { console.error(err); dirty = true; mark('err'); UI.toast(`No se pudo guardar la página: ${err.message}`, 'error'); }
    }
    const saveSoon = U.debounce(savePage, 450);
    const changed = () => { dirty = true; mark('busy'); saveSoon(); };
    const thumbSoon = U.debounce(async () => {
      const p = page; if (!p) return;
      try {
        const c = await NB.renderPage({ ...p, items }, 160 / p.w);
        const url = c.toDataURL('image/webp', 0.7);
        const cur = S.get('pages', p.id); if (cur) { cur.thumb = url; await S.put('pages', cur); }
      } catch (err) { console.warn(err); }
    }, 1200);

    /* ---------- Historial ---------- */
    const snapshot = () => items.slice();
    function pushHistory() { undo.push(snapshot()); if (undo.length > 150) undo.shift(); redo = []; undoBtn.disabled = false; redoBtn.disabled = true; }
    function doUndo() { if (!undo.length) return; redo.push(snapshot()); items = undo.pop(); afterHistory(); }
    function doRedo() { if (!redo.length) return; undo.push(snapshot()); items = redo.pop(); afterHistory(); }
    function afterHistory() { clearSel(); redraw(); renderTexts(); changed(); undoBtn.disabled = !undo.length; redoBtn.disabled = !redo.length; }

    /* ---------- Escribir y borrar con el lápiz ---------- */
    let live = null, liveFrom = 0, erasing = null;
    const isInkTool = t => Ink.TOOLS[t] && true;
    function penOnly() { return P.penOnly === 'pen' || (P.penOnly === 'auto' && Ink.caps.pen); }
    let spaceDown = false;
    Ink.capture(pageEl, {
      toPage,
      stabilizer: () => P.stab,
      accept: e => {
        if (spaceDown || P.tool === 'hand') return false;
        if (e.pointerType === 'pen' && e.buttons & 32) return true;                       // goma del lápiz
        if (e.pointerType === 'pen' && e.buttons & 2) return P.barrel === 'eraser';        // botón lateral
        if (!isInkTool(P.tool)) return false;
        if (e.pointerType === 'touch' && penOnly()) return false;                           // con lápiz: el dedo mueve la hoja
        if (e.pointerType === 'mouse' && P.penOnly === 'pen') return false;
        return true;
      },
      onStart: (info) => {
        if (activeText) activeText.blur();
        const erase = P.tool === 'eraser' || info.eraser || (info.barrel && P.barrel === 'eraser');
        if (erase) { erasing = { before: snapshot(), changed: false, r: (P.tools.eraser.size || 16) / 2 }; cursor.hidden = true; return true; }
        const t = curTool();
        const T = Ink.TOOLS[P.tool];
        live = { id: U.uid('stk'), type: 'stroke', tool: P.tool, color: t.color, size: t.size, opacity: t.opacity, hard: t.hard != null ? t.hard : T.hard, sens: P.sens, hp: false, pts: [] };
        liveFrom = 0;
        liveC.style.opacity = String(live.opacity);
        // el borde blando se ve igual mientras escribís que cuando terminás
        const bl = Ink.blurOf(live); liveC.style.filter = bl > 0.05 ? `blur(${(bl * zoom).toFixed(2)}px)` : 'none';
        liveC.style.mixBlendMode = T.blend || 'normal';
        liveX.clearRect(0, 0, page.w, page.h);
        cursor.hidden = true;
        return true;
      },
      onPoint: (pts, pred, hp) => {
        if (erasing) {
          // entre un evento y otro se borra todo el camino (no solo los puntos)
          for (const q of pts) {
            const L = erasing.last ? Math.hypot(q[0] - erasing.last[0], q[1] - erasing.last[1]) : 0;
            const n = Math.min(40, Math.floor(L / Math.max(1, erasing.r / 2)));
            for (let k = 1; k <= n; k++) { const t = k / (n + 1); eraseAt(erasing.last[0] + (q[0] - erasing.last[0]) * t, erasing.last[1] + (q[1] - erasing.last[1]) * t, q[2]); }
            eraseAt(q[0], q[1], q[2]); erasing.last = q;
          }
          return;
        }
        if (!live) return;
        live.hp = hp;
        for (const q of pts) live.pts.push(q);
        Ink.drawLive(liveX, live, liveFrom);
        liveFrom = Math.max(0, live.pts.length - 1);
      },
      onEnd: (extra, hp) => {
        if (erasing) {
          if (erasing.changed) { undo.push(erasing.before); redo = []; changed(); renderTexts(); }
          erasing = null; paintTools(); return;
        }
        if (!live) return;
        for (const q of extra) live.pts.push(q);
        live.hp = hp;
        if (live.pts.length === 1) { const q = live.pts[0]; live.pts.push([q[0] + 0.2, q[1] + 0.2, q[2], q[3]]); }
        live.pts = Ink.round(live.pts);
        const s = live; live = null;
        pushHistory();
        items.push(s);
        liveX.clearRect(0, 0, page.w, page.h);
        Ink.drawStroke(inkX, s);
        growFree(Ink.bbox(s));
        changed(); paintPenChip();
        DX.study && DX.study.bump('strokes');
      },
      onCancel: () => { live = null; erasing = null; liveX.clearRect(0, 0, page.w, page.h); },
      hover: (x, y, e) => {
        if (x == null || !isInkTool(P.tool) || e.pointerType === 'touch') { cursor.hidden = true; return; }
        const size = P.tool === 'eraser' ? P.tools.eraser.size : curTool().size;
        cursor.hidden = false;
        cursor.style.width = cursor.style.height = `${Math.max(3, size * zoom)}px`;
        cursor.style.left = `${x * zoom}px`; cursor.style.top = `${y * zoom}px`;
        cursor.classList.toggle('erase', P.tool === 'eraser' || !!(e.buttons & 32));
      },
    });
    function eraseAt(x, y, p) {
      // con presión real, apretar más borra más ancho (60 % a 140 % del tamaño)
      const r = erasing.r * (Ink.caps.pressure && p > 0 && p !== 0.5 ? 0.6 + 0.8 * p : 1);
      let any = false; const out = [];
      for (const it of items) {
        if (it.type !== 'stroke') { out.push(it); continue; }
        if (P.eraser === 'stroke') { if (Ink.hit(it, x, y, r)) { any = true; continue; } out.push(it); continue; }
        const parts = Ink.cut(it, x, y, r);
        if (parts) { any = true; out.push(...parts); } else out.push(it);
      }
      if (any) { items = out; erasing.changed = true; redrawSoon(); }
      cursor.hidden = false; cursor.classList.add('erase');
      cursor.style.width = cursor.style.height = `${r * 2 * zoom}px`; cursor.style.left = `${x * zoom}px`; cursor.style.top = `${y * zoom}px`;
    }
    /** Página libre: crece hacia abajo cuando escribís cerca del final. */
    function growFree(b) {
      if (!page.bg || page.bg.type !== 'free') return;
      if (b.y + b.h > page.h - 260) { page.h = Math.ceil((b.y + b.h + 700) / 100) * 100; const sl = view.scrollTop; layout(); view.scrollTop = sl; }
    }

    /* ---------- Mover la hoja (mano, espacio, rueda del medio, dedos) ---------- */
    let pan = null;
    view.addEventListener('pointerdown', e => {
      const wantPan = P.tool === 'hand' || spaceDown || e.button === 1 || (e.pointerType === 'touch' && (penOnly() || !isInkTool(P.tool)) && P.tool !== 'select' && P.tool !== 'text') || (e.pointerType === 'pen' && e.buttons & 2 && P.barrel === 'pan');
      if (!wantPan) return;
      e.preventDefault();
      pan = { id: e.pointerId, x: e.clientX, y: e.clientY, sl: view.scrollLeft, st: view.scrollTop };
      try { view.setPointerCapture(e.pointerId); } catch (err) { /* nada */ }
      view.classList.add('panning');
    }, true);
    view.addEventListener('pointermove', e => { if (!pan || e.pointerId !== pan.id) return; view.scrollLeft = pan.sl - (e.clientX - pan.x); view.scrollTop = pan.st - (e.clientY - pan.y); });
    const endPan = e => { if (pan && e.pointerId === pan.id) { pan = null; view.classList.remove('panning'); } };
    view.addEventListener('pointerup', endPan); view.addEventListener('pointercancel', endPan);
    view.addEventListener('wheel', e => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); setZoom(zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1), [e.clientX, e.clientY]); } }, { passive: false });

    /* ---------- Seleccionar ---------- */
    let marquee = null, drag = null;
    function clearSel() { sel.clear(); paintSel(); }
    const selItems = () => items.filter(it => sel.has(it.id));
    function selBox() {
      const list = selItems(); if (!list.length) return null;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const it of list) { const b = NB.bboxOf(overrideState && overrideState[it.id] || it); x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); }
      return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
    function paintSel() {
      U.clear(selLayer);
      if (marquee) selLayer.append(h('div.nb-marquee', { style: { left: `${Math.min(marquee.x0, marquee.x1)}px`, top: `${Math.min(marquee.y0, marquee.y1)}px`, width: `${Math.abs(marquee.x1 - marquee.x0)}px`, height: `${Math.abs(marquee.y1 - marquee.y0)}px` } }));
      const b = selBox(); if (!b) { hideSelBar(); return; }
      const dx = moveState ? moveState.dx : 0, dy = moveState ? moveState.dy : 0;
      const box = h('div.nb-selbox', { style: { left: `${b.x + dx}px`, top: `${b.y + dy}px`, width: `${b.w}px`, height: `${b.h}px` } });
      const list = selItems();
      if (list.length === 1 && ['image', 'media', 'link'].includes(list[0].type)) {
        for (const c of ['nw', 'ne', 'sw', 'se']) box.append(h(`div.nb-h.nb-h-${c}`, { dataset: { h: c } }));
        if (list[0].type !== 'link') box.append(h('div.nb-h.nb-h-rot', { dataset: { h: 'rot' }, title: 'Rotar' }));
      }
      if (list.length === 1 && list[0].type === 'text') box.append(h('div.nb-h.nb-h-e', { dataset: { h: 'e' }, title: 'Ancho del cuadro' }));
      selLayer.append(box);
      showSelBar(b);
    }
    const selbar = h('div.nb-selbar'); selbar.hidden = true; root.append(selbar);
    function showSelBar(b) {
      const list = selItems();
      U.clear(selbar);
      const B = (label, fn, title) => h('button.btn.sm', { type: 'button', title: title || '', on: { click: fn } }, label);
      selbar.append(B('⧉ Copiar', () => copySel()), B('⎘ Duplicar', () => duplicateSel()), B('⬆ Al frente', () => reorderSel(1)), B('⬇ Atrás', () => reorderSel(-1)));
      if (list.length === 1 && list[0].type === 'image') selbar.append(B('✂ Recortar', () => cropImage(list[0])), B('↺ 90°', () => rotateSel(-90)), B('↻ 90°', () => rotateSel(90)));
      if (list.length === 1 && (list[0].type === 'image' || list[0].type === 'media')) selbar.append(B(list[0].href ? '🔗 Cambiar link' : '🔗 Hacer clickeable', () => editHref(list[0]), 'Al tocar el 🔗 se abre la página que elijas'));
      if (list.length === 1 && list[0].type === 'link') selbar.append(B('✎ Editar link', () => linkDialog(list[0])), B('↗ Abrir', () => openURL(list[0].url)));
      selbar.append(B('🗑', () => deleteSel(), 'Eliminar (Supr)'));
      selbar.hidden = false;
      const pr = pageEl.getBoundingClientRect(), rr = root.getBoundingClientRect();
      selbar.style.left = `${Math.max(6, Math.min(rr.width - 360, pr.left - rr.left + b.x * zoom))}px`;
      selbar.style.top = `${Math.max(46, pr.top - rr.top + (b.y + b.h) * zoom + 10)}px`;
      if (parseFloat(selbar.style.top) > rr.height - 50) selbar.style.top = `${Math.max(46, pr.top - rr.top + b.y * zoom - 46)}px`;
    }
    function hideSelBar() { selbar.hidden = true; }
    view.addEventListener('scroll', () => { if (sel.size) paintSel(); positionTextbar(); });
    const hitItem = (x, y) => {
      for (let i = items.length - 1; i >= 0; i--) {
        const it = items[i];
        if (it.type === 'stroke') { if (Ink.hit(it, x, y, 6 / zoom)) return it; }
        else { const b = NB.bboxOf(it); if (x >= b.x && y >= b.y && x <= b.x + b.w && y <= b.y + b.h) return it; }
      }
      return null;
    };
    pageEl.addEventListener('pointerdown', e => {
      if (P.tool !== 'select' && P.tool !== 'text') return;
      if (spaceDown || e.button === 1) return;
      if (e.target.closest('.nb-text.editing')) return;
      const [x, y] = toPage(e.clientX, e.clientY);
      const handle = e.target.closest('.nb-h');
      if (P.tool === 'text' && !handle) {
        const tEl = e.target.closest('.nb-text');
        if (tEl) { editText(tEl.dataset.id); return; }
        e.preventDefault(); createText(x, y); return;
      }
      e.preventDefault();
      try { pageEl.setPointerCapture(e.pointerId); } catch (err) { /* puntero ya liberado */ }
      const b = selBox();
      if (handle && b) { startHandle(handle.dataset.h, x, y, e); return; }
      if (b && x >= b.x && y >= b.y && x <= b.x + b.w && y <= b.y + b.h) { drag = { x, y, moved: false }; return; }
      const hit = hitItem(x, y);
      if (hit) { if (!e.shiftKey) sel.clear(); sel.add(hit.id); paintSel(); drag = { x, y, moved: false }; return; }
      if (!e.shiftKey) sel.clear();
      marquee = { x0: x, y0: y, x1: x, y1: y }; paintSel();
    });
    pageEl.addEventListener('pointermove', e => {
      if (P.tool !== 'select' && P.tool !== 'text') return;
      const [x, y] = toPage(e.clientX, e.clientY);
      if (handleDrag) { moveHandle(x, y, e); return; }
      if (marquee) { marquee.x1 = x; marquee.y1 = y; paintSel(); return; }
      if (drag) { const dx = x - drag.x, dy = y - drag.y; if (Math.hypot(dx, dy) * zoom > 2) drag.moved = true; if (drag.moved) { moveState = { ids: new Set(sel), dx, dy }; redrawSoon(); renderTexts(); } }
    });
    pageEl.addEventListener('pointerup', e => {
      if (handleDrag) { endHandle(); return; }
      if (marquee) {
        const x0 = Math.min(marquee.x0, marquee.x1), y0 = Math.min(marquee.y0, marquee.y1), x1 = Math.max(marquee.x0, marquee.x1), y1 = Math.max(marquee.y0, marquee.y1);
        if (x1 - x0 > 2 || y1 - y0 > 2) for (const it of items) {
          if (it.type === 'stroke') { if (it.pts.some(q => q[0] >= x0 && q[0] <= x1 && q[1] >= y0 && q[1] <= y1)) sel.add(it.id); }
          else { const b = NB.bboxOf(it); if (b.x < x1 && b.x + b.w > x0 && b.y < y1 && b.y + b.h > y0) sel.add(it.id); }
        }
        marquee = null; paintSel(); return;
      }
      if (drag) {
        if (drag.moved && moveState) { pushHistory(); const { dx, dy } = moveState; items = items.map(it => (sel.has(it.id) ? translate(it, dx, dy) : it)); moveState = null; redraw(); renderTexts(); changed(); const b = selBox(); if (b) growFree(b); }
        drag = null; paintSel();
      }
    });
    const translate = (it, dx, dy) => (it.type === 'stroke' ? { ...it, pts: it.pts.map(q => [Math.round((q[0] + dx) * 100) / 100, Math.round((q[1] + dy) * 100) / 100, q[2], q[3]]), dense: null, box: null } : { ...it, x: it.x + dx, y: it.y + dy });
    /* Manijas: redimensionar/rotar imágenes, ancho del texto */
    let handleDrag = null;
    function startHandle(kind, x, y) { const it = selItems()[0]; if (!it) return; handleDrag = { kind, it, x, y }; overrideState = { [it.id]: { ...it } }; }
    function moveHandle(x, y, e) {
      const { kind, it } = handleDrag; const o = overrideState[it.id];
      if (kind === 'rot') { const cx = it.x + it.w / 2, cy = it.y + it.h / 2; let a = Math.atan2(y - cy, x - cx) * 180 / Math.PI + 90; if (e.shiftKey) a = Math.round(a / 15) * 15; o.rot = Math.round(a); }
      else if (kind === 'e') { o.w = Math.max(60, x - it.x); }
      else {
        const ratio = it.w / it.h, cx = it.x + it.w / 2, cy = it.y + it.h / 2;
        const dist = Math.hypot(x - cx, y - cy), d0 = Math.hypot(it.w / 2, it.h / 2);
        const k = Math.max(0.05, dist / d0);
        o.w = it.w * k; o.h = o.w / ratio; o.x = cx - o.w / 2; o.y = cy - o.h / 2;
      }
      if (it.type === 'text') renderTexts(); else redrawSoon();
      paintSel();
    }
    function endHandle() {
      const { it } = handleDrag; const o = overrideState[it.id];
      handleDrag = null; overrideState = null;
      pushHistory(); items = items.map(x => (x.id === it.id ? o : x));
      redraw(); renderTexts(); paintSel(); changed();
    }
    /* Copiar / pegar / duplicar / borrar / orden */
    function copySel() { const list = selItems(); if (!list.length) return; NB.clipboard = list.map(strip); UI.toast(`⧉ Copiado (${list.length}).`, 'ok'); }
    function pasteClip(offset = 24) {
      if (!NB.clipboard || !NB.clipboard.length) return false;
      pushHistory(); sel.clear();
      for (const it of NB.clipboard) { const c = translate({ ...it, id: U.uid(it.type === 'stroke' ? 'stk' : it.type === 'image' ? 'img' : 'txt') }, offset, offset); items.push(c); sel.add(c.id); }
      NB.clipboard = NB.clipboard.map(it => translate(it, offset, offset));
      setTool('select'); sel = new Set(sel); redraw(); renderTexts(); paintSel(); changed();
      return true;
    }
    function duplicateSel() { const keep = NB.clipboard; copySel(); pasteClip(); NB.clipboard = keep; }
    function deleteSel() { if (!sel.size) return; pushHistory(); items = items.filter(it => !sel.has(it.id)); clearSel(); redraw(); renderTexts(); changed(); }
    function reorderSel(dir) {
      if (!sel.size) return; pushHistory();
      const a = items.filter(it => sel.has(it.id)), b = items.filter(it => !sel.has(it.id));
      items = dir > 0 ? [...b, ...a] : [...a, ...b]; redraw(); renderTexts(); changed();
    }
    function rotateSel(deg) { pushHistory(); items = items.map(it => (sel.has(it.id) && (it.type === 'image' || it.type === 'media') ?{ ...it, rot: ((it.rot || 0) + deg + 360) % 360 } : it)); redraw(); paintSel(); changed(); }

    /* ---------- Imágenes ---------- */
    function pickImage() {
      const inp = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true });
      inp.addEventListener('change', () => { addImages([...inp.files]); inp.remove(); });
      document.body.append(inp); inp.click();
    }
    function pickVideo() {
      const inp = h('input', { type: 'file', accept: 'video/*', hidden: true });
      inp.addEventListener('change', () => { addImages([...inp.files]); inp.remove(); });
      document.body.append(inp); inp.click();
    }
    function insertMenu(anchor) {
      const r = anchor.getBoundingClientRect();
      UI.menu(r.left, r.bottom + 4, [
        { icon: '✨', label: 'Sticker: una foto de la compu o del Spacebook…', run: () => pickStickerToPage() },
        '-',
        { icon: '💻', label: 'Foto o GIF de la computadora…', run: () => pickImage() },
        { icon: '📘', label: 'Foto, GIF o video del Spacebook…', run: () => pickFromDrive() },
        { icon: '🎬', label: 'Video de la computadora…', run: () => pickVideo() },
        { icon: '🔗', label: 'Link clickeable (página, YouTube…)…', run: () => linkDialog(null) },
      ]);
    }
    /** Pegar un sticker de «Mis stickers» en la hoja (se puede mover, agrandar y girar como una foto). */
    async function pickStickerToPage() {
      const id = await NB.pickSticker({ title: 'Mis stickers · tocá uno para pegarlo en la hoja' });
      if (!id) return;
      const b = await S.getBlob(id); if (!b) { UI.toast('Ese sticker ya no está en este dispositivo.', 'error'); return; }
      const s = NB.stickerLib().find(x => x.id === id);
      await addImages([new File([b], `${(s && s.name) || 'sticker'}.${(b.type.split('/')[1] || 'png').replace('svg+xml', 'svg')}`, { type: b.type || 'image/png' })], null, { sticker: true });
    }
    /** Tamaño real de un GIF o video. */
    async function mediaDims(blob, kind) {
      if (kind !== 'video') { try { const b = await createImageBitmap(blob); const d = [b.width, b.height]; if (b.close) b.close(); return d; } catch (e) { return [480, 360]; } }
      return new Promise(res => {
        const v = document.createElement('video'), u = URL.createObjectURL(blob); let done = false;
        const fin = d => { if (done) return; done = true; URL.revokeObjectURL(u); res(d); };
        v.preload = 'metadata'; v.muted = true; v.onloadedmetadata = () => fin([v.videoWidth || 640, v.videoHeight || 360]); v.onerror = () => fin([640, 360]); v.src = u; setTimeout(() => fin([640, 360]), 4000);
      });
    }
    const centerAt = (w, hh, at, k) => { const vr = view.getBoundingClientRect(), [cx, cy] = at || toPage(vr.left + vr.width / 2, vr.top + vr.height / 2); return { x: Math.max(0, cx - w / 2 + k * 20), y: Math.max(0, cy - hh / 2 + k * 20) }; };
    /** Inserta fotos, GIFs (se mueven) y videos. src = { fileId } para usar un video del Spacebook sin copiarlo. */
    async function addImages(files, at, opts = {}) {
      const list = files.filter(f => /^(image|video)\//.test(f.type));
      if (!list.length) return;
      pushHistory(); sel.clear();
      let k = 0;
      for (const f of list) {
        try {
          const isGif = f.type === 'image/gif', isVid = /^video\//.test(f.type);
          let it;
          if (isGif || isVid) {
            const kind = isGif ? 'gif' : 'video';
            const [mw, mh] = await mediaDims(f, kind);
            const w = Math.min(page.w * (opts.sticker ? 0.28 : 0.6), mw), hh = w * mh / mw;
            let blob = null, fileId = null;
            if (isVid && opts.fileId) fileId = opts.fileId;     // video del Spacebook: se usa el mismo archivo (no se duplica)
            else { blob = U.uid('nbmed'); await S.put('blobs', { id: blob, blob: f }); }
            it = { id: U.uid('med'), type: 'media', kind, blob, fileId, name: f.name || '', ...centerAt(w, hh, at, k), w, h: hh, rot: 0 };
          } else {
            const im = await NB.storeImage(f);
            const w = Math.min(page.w * (opts.sticker ? 0.28 : 0.7), im.w), hh = w * im.h / im.w;
            it = { id: U.uid('img'), type: 'image', blob: im.id, ...centerAt(w, hh, at, k), w, h: hh, rot: 0 };
          }
          items.push(it); sel.add(it.id); k++;
        } catch (err) { UI.toast(`No se pudo insertar «${f.name}»: ${err.message}`, 'error'); }
      }
      setTool('select'); sel = new Set(sel); redraw(); paintSel(); changed();
      DX.study && DX.study.bump('images');
    }
    /** Elegir fotos, GIFs o videos guardados en el Spacebook / Explorador. */
    function pickFromDrive() {
      const isMedia = f => f.type === 'file' && (/^(image|video)\//.test(f.mime || '') || ['image', 'video'].includes(f.kind) || /\.(png|jpe?g|gif|webp|bmp|svg|mp4|webm|mov|m4v|ogv)$/i.test(f.name || ''));
      const all = S.all('files').filter(isMedia).sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
      const urls = [];
      const q = h('input.inp', { type: 'search', placeholder: '🔎 Buscar por nombre o carpeta…' });
      const grid = h('div.nb-dpick');
      const isVideo = f => /^video\//.test(f.mime || '') || f.kind === 'video' || /\.(mp4|webm|mov|m4v|ogv)$/i.test(f.name || '');
      const paint = () => {
        U.clear(grid);
        const s = q.value.trim().toLowerCase();
        const list = all.filter(f => !s || `${f.name} ${DX.data.folderName(f.folderId)}`.toLowerCase().includes(s));
        if (!list.length) { grid.append(h('p.small', all.length ? 'No hay nada con ese nombre.' : 'Todavía no tenés fotos ni videos en el Spacebook. Arrastralos a una carpeta del Spacebook y aparecen acá.')); return; }
        for (const f of list.slice(0, 80)) {
          const thumb = h('div.nb-dpick-img', isVideo(f) ? '🎬' : '');
          if (!isVideo(f)) S.getBlob(f.id).then(b => { if (!b) return; const u = URL.createObjectURL(b); urls.push(u); thumb.style.backgroundImage = `url("${u}")`; }).catch(() => {});
          grid.append(h('button.nb-dpick-it', { type: 'button', title: `${f.name} · en ${DX.data.folderName(f.folderId)}`, on: { click: async () => {
            dlg.close();
            const b = await S.getBlob(f.id); if (!b) { UI.toast('No se encontró el contenido de ese archivo en este dispositivo.', 'error'); return; }
            const mime = b.type || f.mime || (isVideo(f) ? 'video/mp4' : /\.gif$/i.test(f.name) ? 'image/gif' : 'image/png');
            const file = new File([b], f.name, { type: mime });
            addImages([file], null, isVideo(f) ? { fileId: f.id } : {});
          } } }, thumb, h('small', f.name), h('small.dim', `📁 ${DX.data.folderName(f.folderId)}`)));
        }
      };
      q.addEventListener('input', paint);
      const dlg = UI.dialog({ title: 'Fotos, GIFs y videos del Spacebook', icon: '📘', width: 640, body: h('div', q, grid, h('p.small', 'Las fotos y GIFs se copian al cuaderno (siguen aunque borres el archivo del Spacebook). Los videos del Spacebook se usan sin copiarlos, para no ocupar el doble.')),
        actions: [{ label: 'Cerrar' }], onClose: () => urls.forEach(u => URL.revokeObjectURL(u)) });
      paint(); setTimeout(() => q.focus(), 50);
    }
    /** Link clickeable: una tarjeta en la hoja (si es de YouTube, con la miniatura del video). */
    function linkDialog(it) {
      const url = h('input.inp', { type: 'url', value: it ? it.url : '', placeholder: 'https://…' });
      const title = h('input.inp', { type: 'text', value: it ? it.title || '' : '', placeholder: 'Ej.: Video de la clase, Apunte del profe…' });
      UI.dialog({ title: it ? 'Editar link' : 'Agregar un link', icon: '🔗', width: 460,
        body: h('div.form', h('label.fld', h('span', 'Dirección'), url), h('label.fld', h('span', 'Texto (opcional)'), title),
          h('p.small', 'En la hoja se ve como una tarjeta: tocala para abrir la página (con la herramienta «Seleccionar» la movés o cambiás de tamaño). Los links de YouTube muestran la miniatura del video.')),
        actions: [{ label: 'Cancelar' }, { label: it ? 'Guardar' : 'Agregar', kind: 'primary', run: () => {
          let u = url.value.trim(); if (!u) { UI.toast('Escribí la dirección.', 'error'); return false; }
          if (!/^[a-z]+:\/\//i.test(u)) u = `https://${u}`;
          try { const p = new URL(u); if (!/^https?:$/.test(p.protocol)) throw new Error(); } catch (e) { UI.toast('Esa dirección no parece válida.', 'error'); return false; }
          const yt = u.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{11})/i);
          const thumb = yt ? `https://i.ytimg.com/vi/${yt[1]}/hqdefault.jpg` : '';
          pushHistory();
          if (it) items = items.map(x => (x.id === it.id ? { ...x, url: u, title: title.value.trim(), thumb, h: thumb && !x.thumb ? x.w * 0.75 : x.h } : x));
          else {
            const w = 420, hh = thumb ? 330 : 96;
            const n = { id: U.uid('lnk'), type: 'link', url: u, title: title.value.trim(), thumb, ...centerAt(w, hh, null, 0), w, h: hh, rot: 0 };
            items.push(n); sel.clear(); sel.add(n.id); setTool('select'); sel = new Set(sel);
          }
          redraw(); paintSel(); changed();
        } }] });
      setTimeout(() => url.focus(), 50);
    }
    async function editHref(it) {
      const v = await UI.prompt({ title: 'Link de esta imagen', icon: '🔗', label: 'Dirección (dejala vacía para quitar el link)', value: it.href || '', placeholder: 'https://…', okLabel: 'Guardar' });
      if (v == null) return;
      let u = v.trim(); if (u && !/^[a-z]+:\/\//i.test(u)) u = `https://${u}`;
      if (u) { try { if (!/^https?:$/.test(new URL(u).protocol)) throw new Error(); } catch (e) { UI.toast('Esa dirección no parece válida.', 'error'); return; } }
      pushHistory(); items = items.map(x => (x.id === it.id ? { ...x, href: u || undefined } : x)); redraw(); paintSel(); changed();
    }
    pageEl.addEventListener('dragover', e => { if ([...(e.dataTransfer && e.dataTransfer.types || [])].includes('Files')) { e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'copy'; } });
    pageEl.addEventListener('drop', e => {
      const files = [...(e.dataTransfer && e.dataTransfer.files || [])];
      if (!files.length) return;
      e.preventDefault(); e.stopPropagation();
      addImages(files, toPage(e.clientX, e.clientY));
    });
    function cropImage(it) {
      const im = imgNow(it.blob); if (!im) return;
      const maxW = 560, k = Math.min(maxW / im.w, 420 / im.h);
      const W = im.w * k, H = im.h * k;
      const cv = h('canvas', { width: Math.round(W), height: Math.round(H) });
      cv.getContext('2d').drawImage(im.bmp, 0, 0, W, H);
      let cr = { ...(it.crop || { x: 0, y: 0, w: 1, h: 1 }) };
      const rect = h('div.nb-croprect');
      const wrap = h('div.nb-cropwrap', { style: { width: `${W}px`, height: `${H}px` } }, cv, rect, ...['nw', 'ne', 'sw', 'se'].map(c => h(`div.nb-crop-h.nb-h-${c}`, { dataset: { h: c } })));
      const paint = () => {
        Object.assign(rect.style, { left: `${cr.x * W}px`, top: `${cr.y * H}px`, width: `${cr.w * W}px`, height: `${cr.h * H}px` });
        wrap.querySelectorAll('.nb-crop-h').forEach(hd => { const c = hd.dataset.h; hd.style.left = `${(c.includes('w') ? cr.x : cr.x + cr.w) * W}px`; hd.style.top = `${(c.includes('n') ? cr.y : cr.y + cr.h) * H}px`; });
      };
      let dragC = null;
      wrap.addEventListener('pointerdown', e => { const hd = e.target.closest('.nb-crop-h'); const r = wrap.getBoundingClientRect(); dragC = { h: hd ? hd.dataset.h : 'move', x: (e.clientX - r.left) / W, y: (e.clientY - r.top) / H, c0: { ...cr } }; try { wrap.setPointerCapture(e.pointerId); } catch (err) { /* nada */ } e.preventDefault(); });
      wrap.addEventListener('pointermove', e => {
        if (!dragC) return; const r = wrap.getBoundingClientRect(); const x = Math.max(0, Math.min(1, (e.clientX - r.left) / W)), y = Math.max(0, Math.min(1, (e.clientY - r.top) / H));
        const c0 = dragC.c0;
        if (dragC.h === 'move') { cr.x = Math.max(0, Math.min(1 - c0.w, c0.x + x - dragC.x)); cr.y = Math.max(0, Math.min(1 - c0.h, c0.y + y - dragC.y)); }
        else {
          let x0 = c0.x, y0 = c0.y, x1 = c0.x + c0.w, y1 = c0.y + c0.h;
          if (dragC.h.includes('w')) x0 = Math.min(x, x1 - 0.03); else x1 = Math.max(x, x0 + 0.03);
          if (dragC.h.includes('n')) y0 = Math.min(y, y1 - 0.03); else y1 = Math.max(y, y0 + 0.03);
          cr = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
        }
        paint();
      });
      wrap.addEventListener('pointerup', () => { dragC = null; });
      paint();
      UI.dialog({ title: 'Recortar imagen', icon: '✂', width: 640, body: h('div', h('p.small', 'Arrastrá las esquinas o el recuadro. Lo de afuera no se borra: podés volver a recortar cuando quieras.'), wrap),
        actions: [{ label: 'Sin recorte', run: () => { cr = { x: 0, y: 0, w: 1, h: 1 }; apply(); } }, { label: 'Cancelar' }, { label: 'Recortar', kind: 'primary', run: () => apply() }] });
      function apply() {
        const old = it.crop || { x: 0, y: 0, w: 1, h: 1 };
        // mantiene la escala: el tamaño en la hoja cambia en proporción al recorte
        const sx = it.w / old.w, sy = it.h / old.h;
        const nw = cr.w * sx, nh = cr.h * sy;
        pushHistory();
        items = items.map(x => (x.id === it.id ? { ...x, crop: { ...cr }, w: nw, h: nh, x: x.x + (cr.x - old.x) * sx, y: x.y + (cr.y - old.y) * sy } : x));
        redraw(); paintSel(); changed();
      }
    }

    /* ---------- Cuadros de texto ---------- */
    function renderTexts() {
      const keepFocus = activeText && activeText.dataset.id;
      for (const el of [...textLayer.children]) if (!items.some(it => it.id === el.dataset.id && it.type === 'text')) el.remove();
      for (const it0 of items) {
        if (it0.type !== 'text') continue;
        const it = (overrideState && overrideState[it0.id]) || it0;
        let el = textLayer.querySelector(`[data-id="${it.id}"]`);
        if (!el) {
          el = h('div.nb-text', { dataset: { id: it.id }, spellcheck: 'true' });
          el.addEventListener('input', () => onTextInput(el));
          el.addEventListener('focus', () => onTextFocus(el));
          el.addEventListener('blur', () => onTextBlur(el));
          el.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); el.blur(); } e.stopPropagation(); });
          el.addEventListener('paste', e => { e.preventDefault(); const t = (e.clipboardData || window.clipboardData).getData('text/plain'); document.execCommand('insertText', false, t); });
          textLayer.append(el);
        }
        const st = { ...DEFAULT_TEXT, ...(it.style || {}) };
        const mv = moveState && moveState.ids.has(it.id);
        Object.assign(el.style, { left: `${it.x + (mv ? moveState.dx : 0)}px`, top: `${it.y + (mv ? moveState.dy : 0)}px`, width: `${it.w}px`, fontFamily: st.font, fontSize: `${st.size}px`, color: st.color,
          fontWeight: st.bold ? '700' : '400', fontStyle: st.italic ? 'italic' : 'normal', textDecoration: st.underline ? 'underline' : 'none', textAlign: st.align, lineHeight: String(st.lh), letterSpacing: `${st.ls || 0}px` });
        if (DX.handwriting && DX.handwriting.styleBox) DX.handwriting.styleBox(el, it);
        if (document.activeElement !== el && el.textContent !== it.text) el.textContent = it.text;
        el.classList.toggle('sel', sel.has(it.id));
      }
      if (keepFocus && activeText && !activeText.isConnected) activeText = null;
    }
    let textBefore = null;
    function createText(x, y) {
      pushHistory();
      const it = { id: U.uid('txt'), type: 'text', x, y: y - 14, w: Math.min(520, page.w - x - 20), h: 40, text: '', style: { ...DEFAULT_TEXT, ...(P.textStyle || {}) } };
      items.push(it); renderTexts();
      editText(it.id, true);
    }
    function editText(id, fresh) {
      const el = textLayer.querySelector(`[data-id="${id}"]`); if (!el) return;
      if (!fresh) textBefore = snapshot();
      el.contentEditable = 'true'; el.classList.add('editing'); el.focus();
      const r = document.createRange(); r.selectNodeContents(el); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    }
    function onTextFocus(el) { activeText = el; el.classList.add('editing'); el.contentEditable = 'true'; if (!textBefore) textBefore = snapshot(); showTextbar(); }
    function onTextInput(el) {
      const id = el.dataset.id;
      items = items.map(it => (it.id === id ? { ...it, text: el.innerText.replace(/\n$/, ''), h: el.offsetHeight } : it));
      changed(); positionTextbar();
    }
    function onTextBlur(el) {
      setTimeout(() => {
        if (textbar.contains(document.activeElement)) return;   // se está usando la barra de formato
        el.contentEditable = 'false'; el.classList.remove('editing');
        const id = el.dataset.id, it = items.find(x => x.id === id);
        if (it && !it.text.trim()) { items = items.filter(x => x.id !== id); el.remove(); changed(); }
        else if (it) { items = items.map(x => (x.id === id ? { ...x, h: el.offsetHeight } : x)); }
        if (textBefore && JSON.stringify(textBefore.find(x => x.id === id) || null) !== JSON.stringify(items.find(x => x.id === id) || null)) { undo.push(textBefore); redo = []; paintTools(); }
        textBefore = null;
        if (activeText === el) activeText = null;
        hideTextbar();
      }, 0);
    }
    function styleText(patch) {
      const el = activeText || (sel.size === 1 && textLayer.querySelector(`[data-id="${[...sel][0]}"]`));
      if (!el) return;
      const id = el.dataset.id;
      items = items.map(it => (it.id === id ? { ...it, style: { ...DEFAULT_TEXT, ...(it.style || {}), ...patch } } : it));
      P.textStyle = { ...(P.textStyle || {}), ...patch }; savePrefsSoon();
      renderTexts(); changed(); showTextbar();
      const it = items.find(x => x.id === id); if (it) { items = items.map(x => (x.id === id ? { ...x, h: el.offsetHeight } : x)); }
      if (activeText) activeText.focus();
    }
    function showTextbar() {
      const el = activeText; if (!el) return;
      const it = items.find(x => x.id === el.dataset.id); if (!it) return;
      const st = { ...DEFAULT_TEXT, ...(it.style || {}) };
      U.clear(textbar);
      const keep = e => e.preventDefault();   // no sacar el foco del texto
      const fontSel = h('select.inp.sm', { title: 'Tipografía', on: { change: () => styleText({ font: fontSel.value }) } },
        NB.fontList().map(f => h('option', { value: f.css, selected: f.css === st.font, style: { fontFamily: f.css } }, f.label)));
      const num = (val, min, max, step, title, key, fmt) => { const i = h('input.inp.sm.nb-num', { type: 'number', min, max, step, value: val, title, on: { change: () => styleText({ [key]: Math.max(+min, Math.min(+max, +i.value || +min)) }) } }); return h('label.nb-tb-l', { title }, fmt, i); };
      const tg = (label, on, patch, title) => h('button.nb-tb', { type: 'button', class: on ? 'nb-tb on' : 'nb-tb', title, on: { mousedown: keep, click: () => styleText(patch) } }, label);
      const color = h('input', { type: 'color', value: st.color, title: 'Color del texto', on: { input: () => styleText({ color: color.value }) } });
      textbar.append(fontSel, num(st.size, 8, 160, 1, 'Tamaño', 'size', 'Aa'), color,
        tg('B', st.bold, { bold: !st.bold }, 'Negrita'), tg('I', st.italic, { italic: !st.italic }, 'Cursiva'), tg('U', st.underline, { underline: !st.underline }, 'Subrayado'),
        tg('⯇', st.align === 'left', { align: 'left' }, 'Alinear a la izquierda'), tg('≡', st.align === 'center', { align: 'center' }, 'Centrar'), tg('⯈', st.align === 'right', { align: 'right' }, 'Alinear a la derecha'), tg('☰', st.align === 'justify', { align: 'justify' }, 'Justificar'),
        num(st.lh, 0.8, 3, 0.1, 'Interlineado', 'lh', '↕'), num(st.ls, -5, 30, 0.5, 'Espaciado entre letras', 'ls', '↔'),
        h('button.nb-tb', { type: 'button', title: 'Listo', on: { mousedown: keep, click: () => activeText && activeText.blur() } }, '✓'));
      textbar.querySelectorAll('select, input').forEach(x => x.addEventListener('focus', () => { /* se mantiene abierta */ }));
      textbar.hidden = false; positionTextbar();
    }
    function positionTextbar() {
      if (textbar.hidden || !activeText) return;
      const r = activeText.getBoundingClientRect(), rr = root.getBoundingClientRect();
      textbar.style.left = `${Math.max(6, Math.min(rr.width - textbar.offsetWidth - 6, r.left - rr.left))}px`;
      textbar.style.top = `${Math.max(46, r.top - rr.top - textbar.offsetHeight - 8)}px`;
    }
    function hideTextbar() { textbar.hidden = true; }
    textbar.addEventListener('focusout', () => setTimeout(() => { if (activeText && !textbar.contains(document.activeElement) && document.activeElement !== activeText) activeText.blur(); }, 0));

    /* ---------- Miniaturas y páginas ---------- */
    function renderSide() {
      U.clear(side);
      const head = h('div.nb-side-h', h('b', `${nb.icon} ${nb.name}`), h('button.btn.sm.primary', { type: 'button', title: 'Página nueva después de esta', on: { click: () => addPageAfter() } }, '＋ Página'));
      const list = h('div.nb-thumbs');
      nb.pageIds.forEach((pid, i) => {
        const p = S.get('pages', pid); if (!p) return;
        const t = h('div.nb-thumb', { class: `nb-thumb${i === pageIdx ? ' on' : ''}`, draggable: 'true', dataset: { i: String(i) }, title: 'Clic: ir · arrastrar: cambiar el orden · clic derecho: más opciones',
          on: { click: () => goPage(i), contextmenu: e => { e.preventDefault(); pageMenu(i, e.clientX, e.clientY); },
            dragstart: e => { e.dataTransfer.setData('text/x-nb-page', String(i)); e.dataTransfer.effectAllowed = 'move'; },
            dragover: e => { if ([...e.dataTransfer.types].includes('text/x-nb-page')) { e.preventDefault(); t.classList.add('dz'); } },
            dragleave: () => t.classList.remove('dz'),
            drop: async e => { t.classList.remove('dz'); const from = +e.dataTransfer.getData('text/x-nb-page'); if (Number.isNaN(from)) return; e.preventDefault(); await flush(); const curId = nb.pageIds[pageIdx]; await NB.movePage(nb.id, from, i); nb = S.get('notebooks', nb.id); pageIdx = nb.pageIds.indexOf(curId); renderSide(); } } },
          p.thumb ? h('img', { src: p.thumb, alt: '' }) : h('div.nb-thumb-empty', NB.BGS[(p.bg || {}).type] || ''),
          h('span.nb-thumb-n', `${i + 1}${p.title ? ` · ${p.title}` : ''}`));
        list.append(t);
      });
      side.append(head, list);
    }
    function pageMenu(i, x, y) {
      const pid = nb.pageIds[i];
      UI.menu(x, y, [
        { icon: '📄', label: 'Ir a esta página', run: () => goPage(i) },
        { icon: '✎', label: 'Renombrar', run: async () => { const p = S.get('pages', pid); const t = await UI.prompt({ title: 'Nombre de la página', label: 'Nombre', value: p.title || `Página ${i + 1}` }); if (t != null) { await flush(); const q = S.get('pages', pid); q.title = t; await S.put('pages', q); if (pid === page.id) page.title = t; renderSide(); } } },
        { icon: '⎘', label: 'Duplicar', run: async () => { await flush(); await NB.duplicatePage(pid); nb = S.get('notebooks', nb.id); renderSide(); } },
        { icon: '＋', label: 'Página nueva después', run: async () => { await flush(); await NB.addPage(nb.id, { after: pid }); nb = S.get('notebooks', nb.id); goPage(i + 1); } },
        { icon: '⬆', label: 'Mover arriba', disabled: i === 0, run: async () => { await flush(); const cur = nb.pageIds[pageIdx]; await NB.movePage(nb.id, i, i - 1); nb = S.get('notebooks', nb.id); pageIdx = nb.pageIds.indexOf(cur); renderSide(); } },
        { icon: '⬇', label: 'Mover abajo', disabled: i === nb.pageIds.length - 1, run: async () => { await flush(); const cur = nb.pageIds[pageIdx]; await NB.movePage(nb.id, i, i + 1); nb = S.get('notebooks', nb.id); pageIdx = nb.pageIds.indexOf(cur); renderSide(); } },
        { icon: '🖼', label: 'Exportar como PNG', run: async () => { await flush(); exportPNG(S.get('pages', pid), i); } },
        '-',
        { icon: '🗑', label: 'Eliminar página', danger: true, run: async () => {
          if (!await UI.confirm({ title: 'Eliminar página', icon: '🗑', danger: true, okLabel: 'Eliminar', message: `¿Eliminar la página ${i + 1}? No se puede deshacer.` })) return;
          await flush(); await NB.deletePage(pid); nb = S.get('notebooks', nb.id); pageIdx = Math.min(pageIdx >= i ? Math.max(0, pageIdx - (pageIdx > i ? 1 : 0)) : pageIdx, nb.pageIds.length - 1); loadPage(); } },
      ]);
    }
    async function addPageAfter() { await flush(); await NB.addPage(nb.id, { after: page.id }); nb = S.get('notebooks', nb.id); goPage(pageIdx + 1); }
    /** Cambiar de página sin animación. */
    async function jumpPage(i) { if (i === pageIdx && page) return; await flush(); pageIdx = Math.max(0, Math.min(nb.pageIds.length - 1, i)); loadPage(); }
    /** Cambiar de página dándola vuelta (como un libro). */
    function goPage(i) { i = Math.max(0, Math.min(nb.pageIds.length - 1, i)); if (i === pageIdx && page) return Promise.resolve(); return flipTo(i).then(() => { if (pageIdx !== i && !flipping) return jumpPage(i); }); }
    async function flush() { if (activeText) activeText.blur(); saveSoon.flush(); await savePage(); }
    function loadPage() {
      page = S.get('pages', nb.pageIds[pageIdx]);
      if (!page) { page = null; return; }
      items = page.items || []; undo = []; redo = []; sel.clear(); activeText = null;
      U.clear(textLayer);
      layout(); renderSide(); paintTools(); paintTurn();
      view.scrollTop = 0;
      ctx.setTitle(`${nb.icon} ${nb.name} · pág. ${pageIdx + 1}`);
      S.setSetting(`nb.last.${nb.id}`, page.id);
    }

    /* ---------- Ajustes ---------- */
    function settingsMenu(anchor) {
      const r = anchor.getBoundingClientRect();
      const bgItems = Object.entries(NB.BGS).map(([k, label]) => ({ icon: (page.bg || {}).type === k ? '●' : '○', label: `Fondo: ${label}`, run: () => setBg(k) }));
      UI.menu(r.left - 200, r.bottom + 4, [
        ...bgItems,
        { icon: '⧉', label: 'Usar este fondo en todas las páginas', run: () => bgAll() },
        '-',
        { icon: '✒', label: 'Lápiz: presión, estabilizador y botones…', run: () => penSettings() },
        { icon: '🧪', label: 'Probar mi lápiz (qué recibe el navegador)', run: () => Ink.diagnose() },
        '-',
        { icon: '📕', label: 'Decorar la tapa…', run: async () => { const n = await NB.coverDialog(nb.id); if (n) { nb = n; UI.toast('📕 Tapa guardada. Tocá 📕 para verla.', 'ok'); } } },
        { icon: P.coverOnOpen !== false ? '☑' : '☐', label: 'Mostrar la tapa al abrir el cuaderno', run: () => { P.coverOnOpen = P.coverOnOpen === false; savePrefsSoon(); } },
        { icon: P.flipSound !== false ? '☑' : '☐', label: 'Sonido al pasar de página', run: () => { P.flipSound = P.flipSound === false; savePrefsSoon(); } },
        '-',
        { icon: '✎', label: 'Editar cuaderno (nombre, color, icono, materia)', run: () => NB.editDialog(nb.id).then(() => { nb = S.get('notebooks', nb.id); root.style.setProperty('--nbc', nb.color); renderSide(); ctx.setTitle(`${nb.icon} ${nb.name} · pág. ${pageIdx + 1}`); }) },
      ]);
    }
    async function setBg(type) {
      if (type === 'custom') return customBg();
      pushHistoryBg(); page.bg = { type, color: (page.bg || {}).color && type !== 'blank' ? page.bg.color : undefined };
      if (type !== 'free' && page.h > PAGE_H) { const maxY = items.reduce((m, it) => Math.max(m, (b => b.y + b.h)(NB.bboxOf(it))), 0); page.h = Math.max(PAGE_H, Math.ceil(maxY / 100) * 100); }
      layout(); changed();
    }
    function pushHistoryBg() { /* el fondo no entra en deshacer: se cambia de nuevo desde el menú */ }
    async function bgAll() {
      await flush();
      const put = NB.pagesOf(nb).map(p => ['pages', { ...p, bg: { ...page.bg } }]);
      await S.commit({ put }); await NB.update(nb.id, { defaultBg: { ...page.bg } }); nb = S.get('notebooks', nb.id);
      UI.toast('✓ Fondo aplicado a todas las páginas.', 'ok'); renderSide(); thumbSoon();
    }
    function customBg() {
      const bg = { type: 'custom', color: (page.bg || {}).color || '#fffaf0', pattern: (page.bg || {}).pattern || 'none', image: (page.bg || {}).image || null, imageAlpha: (page.bg || {}).imageAlpha ?? 0.35, lineColor: (page.bg || {}).lineColor || '#c9dcef' };
      const color = h('input', { type: 'color', value: bg.color });
      const lineColor = h('input', { type: 'color', value: bg.lineColor });
      const pat = h('select.inp', ['none', 'lined', 'grid', 'dots', 'math'].map(k => h('option', { value: k, selected: bg.pattern === k }, k === 'none' ? 'Sin líneas' : NB.BGS[k])));
      const alpha = h('input', { type: 'range', min: '0.05', max: '1', step: '0.05', value: bg.imageAlpha });
      const imgName = h('span.small', bg.image ? 'Imagen elegida ✓' : 'Sin imagen');
      const pick = h('button.btn.sm', { type: 'button', on: { click: () => { const inp = h('input', { type: 'file', accept: 'image/*', hidden: true }); inp.addEventListener('change', async () => { const f = inp.files[0]; inp.remove(); if (!f) return; const im = await NB.storeImage(f); bg.image = im.id; imgName.textContent = `«${f.name}» ✓`; }); document.body.append(inp); inp.click(); } } }, '🖼 Elegir imagen…');
      UI.dialog({ title: 'Fondo personalizado', icon: '🎨', width: 420,
        body: h('div.form', h('label.fld', h('span', 'Color del papel'), color), h('label.fld', h('span', 'Líneas'), pat), h('label.fld', h('span', 'Color de las líneas'), lineColor),
          h('label.fld', h('span', 'Imagen de fondo'), h('div.row', pick, imgName, bg.image ? h('button.btn.sm', { type: 'button', on: { click: () => { bg.image = null; imgName.textContent = 'Sin imagen'; } } }, 'Quitar') : null)),
          h('label.fld', h('span', 'Transparencia de la imagen'), alpha)),
        actions: [{ label: 'Cancelar' }, { label: 'Aplicar', kind: 'primary', run: () => { Object.assign(bg, { color: color.value, pattern: pat.value, lineColor: lineColor.value, imageAlpha: +alpha.value }); page.bg = bg; layout(); changed(); } }] });
    }
    function penSettings() {
      const stab = h('input', { type: 'range', min: '0', max: '10', step: '1', value: P.stab });
      const stabL = h('b', String(P.stab));
      stab.addEventListener('input', () => { stabL.textContent = stab.value; });
      const sens = h('input', { type: 'range', min: '0', max: '1', step: '0.05', value: P.sens });
      const sensL = h('b', `${Math.round(P.sens * 100)}%`);
      sens.addEventListener('input', () => { sensL.textContent = `${Math.round(sens.value * 100)}%`; });
      const er = h('select.inp', h('option', { value: 'partial', selected: P.eraser === 'partial' }, 'Borra solo donde pasa (parcial)'), h('option', { value: 'stroke', selected: P.eraser === 'stroke' }, 'Borra el trazo entero'));
      const po = h('select.inp', h('option', { value: 'auto', selected: P.penOnly === 'auto' }, 'Automático: si hay lápiz, el dedo mueve la hoja'), h('option', { value: 'pen', selected: P.penOnly === 'pen' }, 'Solo el lápiz escribe (mouse y dedo mueven)'), h('option', { value: 'all', selected: P.penOnly === 'all' }, 'Lápiz, mouse y dedo escriben'));
      const ba = h('select.inp', h('option', { value: 'eraser', selected: P.barrel === 'eraser' }, 'Mantenerlo apretado = borrar'), h('option', { value: 'pan', selected: P.barrel === 'pan' }, 'Mantenerlo apretado = mover la hoja'), h('option', { value: 'none', selected: P.barrel === 'none' }, 'No hace nada'));
      const c = Ink.caps;
      UI.dialog({ title: 'Lápiz digital', icon: '✒', width: 480,
        body: h('div.form',
          h('p.small', c.pen ? `Tu lápiz: presión ${c.pressure ? 'real ✓' : 'no llega (grosor fijo)'} · inclinación ${c.tilt || c.altitude ? '✓' : 'no llega'} · botón lateral ${c.barrel ? '✓' : 'sin probar'} · goma ${c.eraserTip ? '✓' : 'sin probar'}` : 'Todavía no se usó un lápiz digital en esta sesión. Escribí algo con el lápiz o tocá «Probar mi lápiz».'),
          h('label.fld', h('span', 'Estabilizador (0 = sin suavizar, 10 = muy suave) '), h('div.row', stab, stabL)),
          h('p.small', 'Suaviza el temblor. Con niveles altos el trazo sigue un poco detrás de la punta y al levantar el lápiz se completa solo.'),
          h('label.fld', h('span', 'Sensibilidad a la presión '), h('div.row', sens, sensL)),
          h('label.fld', h('span', 'Borrador'), er),
          h('label.fld', h('span', 'Quién escribe'), po),
          h('label.fld', h('span', 'Botón lateral del lápiz'), ba)),
        actions: [{ label: '🧪 Probar mi lápiz', run: () => { Ink.diagnose(); return false; } }, { label: 'Cancelar' }, { label: 'Guardar', kind: 'primary', run: () => { P.stab = +stab.value; P.sens = +sens.value; P.eraser = er.value; P.penOnly = po.value; P.barrel = ba.value; savePrefs(P); paintTools(); } }] });
    }

    /* ---------- Exportar ---------- */
    function exportMenu(anchor) {
      const r = anchor.getBoundingClientRect();
      UI.menu(r.left - 180, r.bottom + 4, [
        { icon: '🖼', label: 'Esta página como PNG', run: async () => { await flush(); exportPNG(S.get('pages', page.id), pageIdx); } },
        { icon: '📄', label: 'Cuaderno (o algunas páginas) como PDF…', run: async () => { await flush(); NB.exportPDFDialog(nb.id, pageIdx); } },
      ]);
    }
    async function exportPNG(p, i) { try { await NB.exportPNG(p, `${nb.name} - página ${i + 1}`); } catch (err) { UI.toast(`No se pudo exportar: ${err.message}`, 'error'); } }

    /* =====================================================================
       LIBRO: tapa que se abre, páginas que se dan vuelta (botones, teclado,
       arrastrando la esquina) y contador de páginas.
       ===================================================================== */
    const reduceMotion = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
    let flipping = false;
    /** Foto instantánea de la hoja actual (fondo, tinta, GIF/links y textos). */
    function snapSync() {
      const c = document.createElement('canvas'); c.width = bgC.width; c.height = bgC.height;
      const x = c.getContext('2d'); x.drawImage(bgC, 0, 0);
      const r = c.width / page.w; x.setTransform(r, 0, 0, r, 0, 0);
      for (const it of items) if (it.type === 'media' || it.type === 'link') { try { drawMediaStill(x, it); } catch (e) { /* nada */ } }
      x.setTransform(1, 0, 0, 1, 0, 0); x.drawImage(inkC, 0, 0); x.setTransform(r, 0, 0, r, 0, 0);
      for (const it of items) if (it.type === 'text') { try { NB.drawText(x, it); } catch (e) { /* nada */ } }
      return c;
    }
    /** Hoja que gira (frente = una página, dorso = papel). */
    function makeSheet(face, w, hh, back, x) {
      face.classList && face.classList.add('nb-sheet-img');
      if (back && back.classList) back.classList.add('nb-sheet-img');
      const sheet = h('div.nb-sheet', { style: { left: `${x != null ? x : pageEl.offsetLeft}px`, top: `${pageEl.offsetTop}px`, width: `${w}px`, height: `${hh}px` } },
        h('div.nb-sheet-f', face), h('div.nb-sheet-b', back || null), h('div.nb-sheet-sh'));
      stage.append(sheet);
      return sheet;
    }
    /** Copia de lo que se ve en la hoja de al lado (para la hoja que gira). */
    function partnerCopy() {
      const src = partnerEl.querySelector('canvas, img');
      if (src && src.tagName === 'CANVAS') { const c = document.createElement('canvas'); c.width = src.width; c.height = src.height; c.getContext('2d').drawImage(src, 0, 0); return c; }
      if (src) return src.cloneNode(true);
      const d = partnerEl.cloneNode(true); d.hidden = false; d.removeAttribute('style'); d.className = 'nb-partner nb-sheet-img' + (partnerEl.classList.contains('inside') ? ' inside' : '') + (partnerEl.classList.contains('blank') ? ' blank' : '');
      d.style.setProperty('--c1', partnerEl.style.getPropertyValue('--c1'));
      return d;
    }
    const rightSlot = () => (editorLeft() ? partnerEl : pageEl);
    const leftSlotCopy = () => (editorLeft() ? snapSync() : partnerCopy());
    const rightSlotCopy = () => (editorLeft() ? partnerCopy() : snapSync());
    /** Doble página: la hoja de la derecha (adelante) o la de la izquierda (atrás) gira sobre el lomo. */
    async function flipSpread(target) {
      const W = pageEl.offsetWidth, H = pageEl.offsetHeight;
      const tp = S.get('pages', nb.pageIds[target]);
      const img = tp ? await NB.renderPage(tp, Math.min(2.5, (W / tp.w) * dpr())).catch(() => null) : null;
      if (target > pageIdx) {
        // la hoja que gira tapa la derecha; abajo ya se arma la doble página nueva
        const sheet = makeSheet(rightSlotCopy(), W, H, img, rightSlot().offsetLeft); setAngle(sheet, 0);
        await jumpPage(target);
        flipSound(); await animateSheet(sheet, -180); sheet.remove();
      } else {
        const sheet = makeSheet(img || h('div'), W, H, leftSlotCopy(), rightSlot().offsetLeft); setAngle(sheet, -180);
        await jumpPage(target);
        flipSound(); await animateSheet(sheet, 0); sheet.remove();
      }
    }
    const setAngle = (sheet, a) => { sheet.style.transform = `perspective(2600px) rotateY(${a}deg)`; sheet.style.setProperty('--shade', String(Math.sin(Math.abs(a) * Math.PI / 180) * 0.35)); };
    function animateSheet(sheet, to, ms = 650) {
      return new Promise(res => {
        sheet.style.transition = `transform ${ms}ms cubic-bezier(.33,.0,.2,1)`;
        requestAnimationFrame(() => { setAngle(sheet, to); });
        setTimeout(res, ms + 30);
      });
    }
    function flipSound() {
      if (P.flipSound === false) return;
      try {
        const A = NB._actx || (NB._actx = new (window.AudioContext || window.webkitAudioContext)());
        if (A.state === 'suspended') A.resume();
        const len = Math.floor(A.sampleRate * 0.32), buf = A.createBuffer(1, len, A.sampleRate), d = buf.getChannelData(0);
        for (let i = 0; i < len; i++) { const t = i / len; d[i] = (Math.random() * 2 - 1) * Math.pow(Math.sin(Math.PI * t), 1.6) * (0.55 + 0.45 * Math.sin(t * 40)); }
        const src = A.createBufferSource(), f = A.createBiquadFilter(), g = A.createGain();
        f.type = 'bandpass'; f.frequency.value = 2400; f.Q.value = 0.7; g.gain.value = 0.11;
        src.buffer = buf; src.connect(f).connect(g).connect(A.destination); src.start();
      } catch (e) { /* sin audio */ }
    }
    /** Ir a otra página dándola vuelta como un libro. */
    async function flipTo(target) {
      if (!page || flipping || target === pageIdx || target < 0 || target >= nb.pageIds.length) return;
      if (reduceMotion()) return jumpPage(target);
      if (spread && spreadOf(target) === spreadOf(pageIdx)) return jumpPage(target);   // misma doble página: no se da vuelta nada
      flipping = true;
      try {
        if (spread) { await flipSpread(target); return; }
        const W = pageEl.offsetWidth, H = pageEl.offsetHeight;
        if (target > pageIdx) {
          const sheet = makeSheet(snapSync(), W, H); setAngle(sheet, 0);
          await jumpPage(target);
          sheet.style.left = `${pageEl.offsetLeft}px`;
          flipSound(); await animateSheet(sheet, -180); sheet.remove();
        } else {
          await flush();
          const pr = S.get('pages', nb.pageIds[target]);
          const img = await NB.renderPage(pr, Math.min(2.5, (W / pr.w) * dpr()));
          const sheet = makeSheet(img, W, pr.h * zoom); setAngle(sheet, -180);
          flipSound(); await animateSheet(sheet, 0);
          await jumpPage(target); sheet.remove();
        }
      } finally { flipping = false; }
    }
    /* Esquinas: arrastrá la punta de la hoja para darla vuelta (o tocala). */
    const cornerR = h('div.nb-corner.r', { title: 'Arrastrá (o tocá) para pasar a la página siguiente' });
    const cornerL = h('div.nb-corner.l', { title: 'Arrastrá (o tocá) para volver a la página anterior' });
    pageEl.append(cornerR, cornerL);
    function cornerDrag(e, dir) {
      e.stopPropagation(); e.preventDefault();
      if (flipping || !page) return;
      const target = pageIdx + dir;
      const x0 = e.clientX; let moved = false, sheet = null, angle = 0, ready = false, from = pageIdx;
      const W = pageEl.offsetWidth;
      const start = async () => {
        flipping = true;
        if (dir > 0) { sheet = makeSheet(snapSync(), W, pageEl.offsetHeight); setAngle(sheet, 0); await jumpPage(target); sheet.style.left = `${pageEl.offsetLeft}px`; }
        else {
          await flush();
          const pr = S.get('pages', nb.pageIds[target]);
          const face = pr.thumb ? h('img', { src: pr.thumb, alt: '' }) : h('div');
          sheet = makeSheet(face, W, pr.h * zoom); setAngle(sheet, -180 + angle);
          NB.renderPage(pr, Math.min(2.5, (W / pr.w) * dpr())).then(c => { const f = sheet && sheet.querySelector('.nb-sheet-f'); if (f) { c.classList.add('nb-sheet-img'); U.clear(f); f.append(c); } }).catch(() => {});
        }
        ready = true; flipSound();
      };
      const mv = ev => {
        const dx = (ev.clientX - x0) * -dir;
        if (!moved && Math.abs(dx) > 6) { if (target < 0 || target >= nb.pageIds.length) return; moved = true; start(); }
        if (!moved) return;
        angle = Math.max(0, Math.min(180, (dx / W) * 200));
        if (sheet) { sheet.style.transition = 'none'; setAngle(sheet, dir > 0 ? -angle : -180 + angle); }
      };
      const up = async () => {
        window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
        if (!moved) { if (dir > 0 && target >= nb.pageIds.length) addPageAfter(); else flipTo(target); return; }
        const wait = () => new Promise(r => { const t = setInterval(() => { if (ready) { clearInterval(t); r(); } }, 20); });
        await wait();
        const done = angle > 55;
        if (dir > 0) { await animateSheet(sheet, done ? -180 : 0, 380); if (!done) await jumpPage(from); }
        else { await animateSheet(sheet, done ? 0 : -180, 380); if (done) await jumpPage(target); }
        sheet.remove(); flipping = false;
      };
      window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    }
    cornerR.addEventListener('pointerdown', e => cornerDrag(e, 1));
    cornerL.addEventListener('pointerdown', e => cornerDrag(e, -1));

    /* Flechas a los costados y contador */
    const turnPrev = h('button.nb-turn.prev', { type: 'button', title: 'Página anterior (Re Pág)', on: { click: () => flipTo(prevTarget()) } }, '‹');
    const turnNext = h('button.nb-turn.next', { type: 'button', title: 'Página siguiente (Av Pág)', on: { click: () => (nextTarget() >= nb.pageIds.length ? addPageAfter() : flipTo(nextTarget())) } }, '›');
    const pageCount = h('div.nb-pagecount');
    viewWrap.append(turnPrev, turnNext, pageCount);
    function paintTurn() {
      const last = nextTarget() >= nb.pageIds.length;
      turnPrev.hidden = spread ? spreadOf(pageIdx) === 0 : pageIdx <= 0;
      turnNext.textContent = last ? '＋' : '›'; turnNext.title = last ? 'Agregar una página nueva' : 'Página siguiente (Av Pág)';
      cornerL.hidden = spread || pageIdx <= 0; cornerR.hidden = spread;
      cornerR.classList.toggle('add', last); cornerR.title = last ? 'Tocá para agregar una página nueva' : 'Arrastrá (o tocá) para pasar a la página siguiente';
      if (spread) {
        const s = spreadOf(pageIdx), a = 2 * s - 1, b = 2 * s, n = nb.pageIds.length;
        const shown = [a, b].filter(i => i >= 0 && i < n).map(i => i + 1);
        pageCount.textContent = `${shown.length > 1 ? `Páginas ${shown[0]}–${shown[1]}` : `Página ${shown[0]}`} de ${n} · escribís en la ${pageIdx + 1}`;
      } else pageCount.textContent = `Página ${pageIdx + 1} de ${nb.pageIds.length}`;
    }

    /* Tapa: se ve al abrir el cuaderno; tocala para abrir el libro */
    const coverScreen = h('div.nb-coverscreen'); coverScreen.hidden = true;
    root.append(coverScreen);
    function showCover(closing) {
      if (activeText) activeText.blur();
      U.clear(coverScreen);
      const under = h('div.nb-cs-under', page && page.thumb ? h('img', { src: page.thumb, alt: '' }) : null);
      const front = h('div.nb-cs-front', NB.coverEl(nb));
      const back = h('div.nb-cs-back');
      const lid = h('div.nb-cs-lid', { title: 'Abrir el libro', on: { click: () => openBook() } }, front, back);
      const book = h('div.nb-cs-book', { style: { '--nbc': NB.coverOf(nb).color } }, under, lid);
      const show = h('input', { type: 'checkbox', checked: P.coverOnOpen !== false, on: { change: e => { P.coverOnOpen = e.target.checked; savePrefsSoon(); } } });
      coverScreen.append(h('div.nb-cs-stage', book),
        h('div.nb-cs-actions',
          h('button.btn.primary', { type: 'button', on: { click: () => openBook() } }, '📖 Abrir'),
          h('button.btn', { type: 'button', on: { click: async () => { const n = await NB.coverDialog(nb.id); if (n) { nb = n; showCover(); } } } }, '🎨 Decorar la tapa'),
          h('label.small.nb-cs-chk', show, ' Mostrar la tapa al abrir el cuaderno')));
      coverScreen.hidden = false;
      if (closing && !reduceMotion()) { lid.classList.add('open'); flipSound(); requestAnimationFrame(() => requestAnimationFrame(() => lid.classList.remove('open'))); }
    }
    function openBook() {
      const lid = coverScreen.querySelector('.nb-cs-lid');
      if (!lid || reduceMotion()) { coverScreen.hidden = true; return; }
      lid.classList.add('open'); flipSound();
      coverScreen.classList.add('opening');
      setTimeout(() => { coverScreen.hidden = true; coverScreen.classList.remove('opening'); }, 900);
    }
    async function closeBook() { await flush(); showCover(true); }

    /* ---------- Teclado ---------- */
    const onKey = e => {
      if (!ctx.isActive()) return;
      if (e.target.closest && e.target.closest('.nb-text.editing, input, textarea, select')) return;
      const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
      if (e.key === ' ' && !e.repeat) { spaceDown = true; view.classList.add('can-pan'); e.preventDefault(); return; }
      if (mod && k === 'z' && !e.shiftKey) { e.preventDefault(); doUndo(); }
      else if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); doRedo(); }
      else if (mod && k === 'c') { if (sel.size) { e.preventDefault(); copySel(); } }
      else if (mod && k === 'x') { if (sel.size) { e.preventDefault(); copySel(); deleteSel(); } }
      else if (mod && k === 'd') { if (sel.size) { e.preventDefault(); duplicateSel(); } }
      else if (mod && k === 'a') { e.preventDefault(); setTool('select'); sel = new Set(items.map(i => i.id)); paintSel(); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && sel.size) { e.preventDefault(); deleteSel(); }
      else if (e.key === 'Escape') { clearSel(); }
      else if (!mod && !e.altKey) {
        const map = { b: 'pen', p: 'pencil', m: 'marker', h: 'highlighter', s: 'brush', e: 'eraser', v: 'select', t: 'text' };
        if (map[k]) { setTool(map[k]); e.preventDefault(); }
        else if (e.key === 'PageDown' || (e.altKey && e.key === 'ArrowRight')) flipTo(nextTarget()); else if (e.key === 'PageUp' || (e.altKey && e.key === 'ArrowLeft')) flipTo(prevTarget());
      }
    };
    const onKeyUp = e => { if (e.key === ' ') { spaceDown = false; view.classList.remove('can-pan'); } };
    document.addEventListener('keydown', onKey); document.addEventListener('keyup', onKeyUp);
    const onVis = () => { if (document.visibilityState === 'hidden') { saveSoon.flush(); savePage(); } };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', onVis);

    // Otras pestañas o el Spacebook cambiaron el cuaderno (páginas, nombre…)
    const unsub = S.on(ch => {
      if (ch.has('notebooks')) { const n = S.get('notebooks', nb.id); if (!n) { ctx.close(); return; } const changedOrder = n.pageIds.join() !== nb.pageIds.join(); nb = n; if (changedOrder) { if (!nb.pageIds.includes(page && page.id)) { pageIdx = Math.min(pageIdx, nb.pageIds.length - 1); loadPage(); } else { pageIdx = nb.pageIds.indexOf(page.id); renderSide(); } } }
      if (ch.has('pages')) renderSide();
    });

    loadPage();
    requestAnimationFrame(() => applyBookMode(true));
    // En modo libro, el libro se acomoda solo al tamaño de la ventana
    let roRaf = 0;
    const ro = new ResizeObserver(() => { if (!isBook() || !page || flipping) return; cancelAnimationFrame(roRaf); roRaf = requestAnimationFrame(() => fitBook()); });
    ro.observe(view);
    paintTools();
    if (P.coverOnOpen !== false && !ctx.params.noCover) showCover();
    setTimeout(() => { if (!Ink.caps.pen) penChip.classList.add('pulse'); }, 600);
    const onResize = U.debounce(() => { if (sel.size) paintSel(); }, 100);
    window.addEventListener('resize', onResize);

    return {
      onPaste({ files }) { const imgs = (files || []).filter(f => /^image\//.test(f.type)); if (imgs.length) { addImages(imgs.map(U.pastedFile || (f => f))); return true; } if (NB.clipboard && NB.clipboard.length && !activeText) return pasteClip(); return false; },
      onMessage(p) { if (p.pageId && nb.pageIds.includes(p.pageId)) goPage(nb.pageIds.indexOf(p.pageId)); },
      onClose() { saveSoon.flush(); savePage(); unsub(); ro.disconnect(); document.removeEventListener('keydown', onKey); document.removeEventListener('keyup', onKeyUp); document.removeEventListener('visibilitychange', onVis); window.removeEventListener('pagehide', onVis); window.removeEventListener('resize', onResize); selbar.remove(); for (const u of mediaURLs.values()) URL.revokeObjectURL(u); },
      // para las pruebas
      _debug: () => ({ page, items, undo: undo.length, redo: redo.length, zoom, sel: [...sel], P }),
    };
  }

  DX.apps.register({ id: 'notebook', title: 'Cuaderno', icon: DX.appIcons.notes || DX.appIcons.drive, accent: '#f29bb8', hidden: true, description: 'Cuaderno digital',
    size: { w: 1100, h: 720 }, minSize: { w: 560, h: 380 }, instanceKey: p => p.notebookId, create: ctx => createNotebookView(ctx) });
  NB.open = (notebookId, pageId) => DX.wm.open('notebook', { notebookId, pageId: pageId || S.setting(`nb.last.${notebookId}`, null) });

  /* =================== Exportar =================== */
  const download = (blob, name) => { const url = URL.createObjectURL(blob); const a = h('a', { href: url, download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 15000); };
  const safeName = s => String(s || 'cuaderno').replace(/[\\/:*?"<>|]+/g, '-').trim().slice(0, 90);
  NB.exportPNG = async (page, name, scale = 2.5) => {
    const c = await NB.renderPage(page, scale);
    const blob = await new Promise(r => c.toBlob(r, 'image/png'));
    download(blob, `${safeName(name)}.png`);
    UI.toast(`🖼 Página exportada (${c.width}×${c.height} px).`, 'ok');
    return blob;
  };
  const PDFLIB = 'https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js';
  function loadScript(src) { return new Promise((res, rej) => { if ([...document.scripts].some(s => s.src === src)) { const t = setInterval(() => { if (window.PDFLib) { clearInterval(t); res(); } }, 50); setTimeout(() => { clearInterval(t); window.PDFLib ? res() : rej(new Error('no cargó')); }, 15000); return; } const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Sin conexión: para crear el PDF se descarga la librería pdf-lib.')); document.head.append(s); }); }
  NB.pdfLib = async () => { if (window.PDFLib) return window.PDFLib; await loadScript(PDFLIB); return window.PDFLib; };
  const SIZES = { a4: { label: 'A4', w: 595.28, h: 841.89 }, letter: { label: 'Carta', w: 612, h: 792 }, legal: { label: 'Oficio', w: 612, h: 1008 }, page: { label: 'Igual a la hoja', w: null, h: null } };
  /** PDF de las páginas elegidas. Cada página va como imagen de alta resolución (los trazos, imágenes y fuentes se ven igual que en pantalla). */
  NB.exportPDF = async (nbId, idxs, { size = 'a4', quality = 2.5 } = {}) => {
    const nb = S.get('notebooks', nbId); if (!nb) throw new Error('Cuaderno no encontrado');
    const pages = idxs.map(i => S.get('pages', nb.pageIds[i])).filter(Boolean);
    if (!pages.length) throw new Error('No elegiste páginas');
    const PDFLib = await NB.pdfLib();
    const doc = await PDFLib.PDFDocument.create();
    doc.setTitle(nb.name); doc.setCreator('DictadoXD-Escritorio · Cuaderno digital');
    for (const p of pages) {
      const sz = SIZES[size] || SIZES.a4;
      const pw = sz.w || p.w * 0.75, phFull = sz.h || PAGE_H * 0.75;
      // páginas libres (más largas): se cortan en hojas del tamaño elegido
      const unitsPerSheet = phFull * (p.w / pw);
      const sheets = Math.max(1, Math.ceil(p.h / unitsPerSheet - 0.02));
      for (let s = 0; s < sheets; s++) {
        const hUnits = Math.min(unitsPerSheet, p.h - s * unitsPerSheet);
        const c = await NB.renderPage(p, quality, { offsetY: s * unitsPerSheet, height: hUnits });
        const png = await new Promise(r => c.toBlob(r, 'image/png'));
        const img = await doc.embedPng(await png.arrayBuffer());
        const pg = doc.addPage([pw, sz.h ? phFull : hUnits * (pw / p.w)]);
        pg.drawImage(img, { x: 0, y: pg.getHeight() - hUnits * (pw / p.w), width: pw, height: hUnits * (pw / p.w) });
      }
    }
    const bytes = await doc.save();
    const blob = new Blob([bytes], { type: 'application/pdf' });
    download(blob, `${safeName(nb.name)}.pdf`);
    return { blob, pages: doc.getPageCount() };
  };
  NB.exportPDFDialog = (nbId, curIdx = 0) => {
    const nb = S.get('notebooks', nbId); if (!nb) return;
    const n = nb.pageIds.length;
    const range = h('input.inp', { type: 'text', value: `1-${n}`, placeholder: 'Ej.: 1-3, 5' });
    const size = h('select.inp', Object.entries(SIZES).map(([k, v]) => h('option', { value: k }, v.label)));
    const q = h('select.inp', h('option', { value: '2' }, 'Normal (más liviano)'), h('option', { value: '2.5', selected: true }, 'Alta'), h('option', { value: '3.3' }, 'Muy alta (pesa más)'));
    const parse = () => { const out = new Set(); for (const part of range.value.split(',')) { const m = part.trim().match(/^(\d+)\s*(?:-\s*(\d+))?$/); if (!m) continue; const a = +m[1], b = +(m[2] || m[1]); for (let i = Math.min(a, b); i <= Math.max(a, b); i++) if (i >= 1 && i <= n) out.add(i - 1); } return [...out].sort((a, b) => a - b); };
    UI.dialog({ title: `Exportar «${nb.name}» como PDF`, icon: '📄', width: 440,
      body: h('div.form', h('label.fld', h('span', `Páginas (de 1 a ${n})`), range),
        h('div.row', h('button.btn.sm', { type: 'button', on: { click: () => { range.value = `1-${n}`; } } }, 'Todas'), h('button.btn.sm', { type: 'button', on: { click: () => { range.value = String(curIdx + 1); } } }, 'Solo la actual')),
        h('label.fld', h('span', 'Tamaño de hoja'), size), h('label.fld', h('span', 'Calidad'), q),
        h('p.small', 'Cada página se guarda en alta resolución con sus trazos, imágenes y tipografías (incluida tu letra). Necesita internet la primera vez (librería pdf-lib).')),
      actions: [{ label: 'Cancelar' }, { label: 'Exportar PDF', kind: 'primary', run: async () => {
        const idxs = parse(); if (!idxs.length) { UI.toast('Escribí qué páginas, por ejemplo «1-3, 5».', 'error'); return false; }
        UI.toast('📄 Armando el PDF…', 'info');
        try { const r = await NB.exportPDF(nbId, idxs, { size: size.value, quality: +q.value }); UI.toast(`📄 PDF listo: ${U.plural(r.pages, 'hoja', 'hojas')}.`, 'ok'); }
        catch (err) { console.error(err); UI.toast(`No se pudo crear el PDF: ${err.message}`, 'error'); }
      } }] });
  };

  /* =================== Cuadernos dentro de carpetas (como las notas) ===================
     Un cuaderno vive en una carpeta o materia (nb.folderId; null = Mi unidad).
     Los cuadernos viejos usan su materia (nb.subjectId) como carpeta. */
  NB.folderOf = nb => {
    const id = nb.folderId !== undefined ? nb.folderId : (nb.subjectId || null);
    return id && S.has('folders', id) ? id : null;
  };
  NB.inFolder = folderId => NB.list().filter(nb => NB.folderOf(nb) === (folderId || null));
  const subjectOfFolder = fid => { const p = fid ? DX.data.folderPath(fid) : []; const s = [...p].reverse().find(f => f.isSubject); return s ? s.id : null; };
  NB.moveTo = (id, folderId) => NB.update(id, { folderId: folderId || null, subjectId: subjectOfFolder(folderId) });
  const folderLabel = f => DX.data.folderPath(f.id).map(x => x.name).join(' › ');
  const folderOptions = sel => [h('option', { value: '' }, 'Mi unidad (sin carpeta)'),
    ...DX.data.subjects().map(f => h('option', { value: f.id, selected: f.id === sel }, `📚 ${f.name}`)),
    ...S.all('folders').filter(f => !f.isSubject).sort((a, b) => folderLabel(a).localeCompare(folderLabel(b), 'es')).map(f => h('option', { value: f.id, selected: f.id === sel }, `📁 ${folderLabel(f)}`))];

  /* =================== Crear / editar cuadernos =================== */
  NB.editDialog = (id, opts = {}) => new Promise(resolve => {
    const nb = id ? S.get('notebooks', id) : null;
    const st = { name: nb ? nb.name : '', color: nb ? nb.color : NB.COLORS[Math.floor(Math.random() * NB.COLORS.length)], icon: nb ? nb.icon : '📓', folderId: nb ? NB.folderOf(nb) : (opts.folderId || null), bg: (nb && nb.defaultBg && nb.defaultBg.type) || 'lined' };
    const name = h('input.inp', { type: 'text', value: st.name, placeholder: 'Ej.: Biología — apuntes' });
    const icons = h('div.nb-iconpick', NB.ICONS.map(ic => h('button', { type: 'button', class: ic === st.icon ? 'on' : '', on: { click: e => { st.icon = ic; icons.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.currentTarget)); } } }, ic)));
    const colors = UI.colorRow(st.color, c => { st.color = c; });
    const where = h('select.inp', folderOptions(st.folderId));
    const bg = h('select.inp', Object.entries(NB.BGS).filter(([k]) => k !== 'custom').map(([k, v]) => h('option', { value: k, selected: k === st.bg }, v)));
    let done = null;
    UI.dialog({ title: nb ? 'Editar cuaderno' : 'Cuaderno nuevo', icon: '📓', width: 460,
      body: h('div.form', h('label.fld', h('span', 'Nombre'), name), h('label.fld', h('span', 'Icono'), icons), h('label.fld', h('span', 'Color'), colors), h('label.fld', h('span', 'Guardarlo en (carpeta o materia)'), where), nb ? null : h('label.fld', h('span', 'Hojas'), bg)),
      actions: [{ label: 'Cancelar' }, { label: nb ? 'Guardar' : 'Crear', kind: 'primary', run: async () => {
        const n = name.value.trim(); if (!n) { name.focus(); return false; }
        const fid = where.value || null;
        if (nb) done = await NB.update(nb.id, { name: n, color: st.color, icon: st.icon, folderId: fid, subjectId: subjectOfFolder(fid) });
        else { done = await NB.create({ name: n, color: st.color, icon: st.icon, subjectId: subjectOfFolder(fid), bg: { type: bg.value } }); if (done) done = await NB.update(done.id, { folderId: fid }); }
      } }],
      onClose: () => resolve(done) });
  });
  /** Crear un cuaderno en una carpeta y abrirlo. */
  NB.newIn = async folderId => { const nb = await NB.editDialog(null, { folderId }); if (nb) NB.open(nb.id); return nb; };

  /** Menú de un cuaderno (en el Spacebook / Explorador). */
  NB.itemMenu = (nb, x, y) => UI.menu(x, y, [
    { icon: '📖', label: 'Abrir', run: () => NB.open(nb.id) },
    { icon: '✎', label: 'Editar (nombre, color, icono, carpeta)', run: () => NB.editDialog(nb.id) },
    { icon: '📕', label: 'Decorar la tapa…', run: () => NB.coverDialog(nb.id) },
    { icon: '➜', label: 'Mover a…', run: async () => { const target = await UI.pickFolder({ title: `Mover «${nb.name}» a…`, okLabel: 'Mover aquí' }); if (target === undefined) return; await NB.moveTo(nb.id, target); UI.toast(`📓 «${nb.name}» ahora está en «${DX.data.folderName(target)}».`, 'ok'); } },
    { icon: '⎘', label: 'Duplicar', run: () => NB.duplicate(nb.id) },
    { icon: '📄', label: 'Exportar como PDF…', run: () => NB.exportPDFDialog(nb.id) },
    { icon: '🧪', label: 'Probar mi lápiz', run: () => Ink.diagnose() },
    '-',
    { icon: '🗑', label: 'Eliminar', danger: true, run: async () => { if (await UI.confirm({ title: 'Eliminar cuaderno', icon: '🗑', danger: true, okLabel: 'Eliminar', message: `¿Eliminar «${nb.name}» y sus ${U.plural(nb.pageIds.length, 'página', 'páginas')}? No se puede deshacer.` })) { for (const w of DX.wm.windowsOf('notebook')) if (w.ctx.params.notebookId === nb.id) DX.wm.close(w.id); await NB.remove(nb.id); } } },
  ]);
  /** Tarjeta de un cuaderno para las carpetas (vista de íconos) o fila (vista de detalles). */
  NB.itemEl = (nb, { view = 'grid', extra = null } = {}) => {
    const open = () => NB.open(nb.id);
    const ctxm = e => { e.preventDefault(); e.stopPropagation(); NB.itemMenu(nb, e.clientX, e.clientY); };
    const meta = `Cuaderno · ${U.plural(nb.pageIds.length, 'página', 'páginas')}`;
    if (view !== 'grid') {
      return h('div.fi.f-row.nb-fi', { tabindex: '-1', title: 'Doble clic para abrir', on: { dblclick: open, keydown: e => { if (e.key === 'Enter') open(); }, contextmenu: ctxm } },
        h('span.fi-ic.nb-fi-ic', { style: { color: nb.color } }, nb.icon || '📓'), h('span.fi-name', { title: nb.name }, nb.name),
        extra ? h('span.fi-type.fi-homes', extra) : h('span.fi-type', 'Cuaderno'), h('span.fi-size', U.plural(nb.pageIds.length, 'pág.', 'págs.')), h('span.fi-date', U.fmtDateTime(nb.updatedAt)));
    }
    return h('div.fi.card.nb-fi', { tabindex: '-1', title: 'Doble clic para abrir', style: { '--nbc': nb.color }, on: { dblclick: open, keydown: e => { if (e.key === 'Enter') open(); }, contextmenu: ctxm } },
      h('div.fi-thumb.nb-fi-thumb', NB.coverEl(nb)),
      h('div.fi-name', { title: nb.name }, h('span.fi-mini', nb.icon || '📓'), h('span', nb.name)),
      h('div.fi-meta', meta),
      extra ? h('div.fi-homes', extra) : null,
      h('button.nb-fi-more', { type: 'button', title: 'Más opciones', on: { click: e => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); NB.itemMenu(nb, r.left, r.bottom); } } }, '⋯'));
  };
})();
