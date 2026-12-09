/* Utilidades compartidas: IDs, fechas, DOM, iconos. */
(function () {
  'use strict';
  const DX = (window.DX = window.DX || {});
  const U = (DX.util = {});

  /* ---------- IDs estables ---------- */
  U.uid = prefix => `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

  /* ---------- DOM ---------- */
  U.esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  /** h('div.cls#id', {attrs, on:{click}}, ...children) */
  U.h = (sel, attrs, ...children) => {
    const m = sel.match(/^([a-z0-9-]+)?((?:[.#][\w-]+)*)$/i);
    const el = document.createElement((m && m[1]) || 'div');
    if (m && m[2]) for (const part of m[2].match(/[.#][\w-]+/g)) {
      if (part[0] === '.') el.classList.add(part.slice(1)); else el.id = part.slice(1);
    }
    if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) { children.unshift(attrs); attrs = null; }
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'on') for (const [ev, fn] of Object.entries(v)) el.addEventListener(ev, fn);
      else if (k === 'html') el.innerHTML = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'style' && typeof v === 'object') {
        for (const [p, val] of Object.entries(v)) {
          if (val == null) continue;
          if (p.startsWith('--')) el.style.setProperty(p, val); else el.style[p] = val;
        }
      }
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k in el && typeof v !== 'string') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of children.flat(Infinity)) {
      if (c == null || c === false) continue;
      el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return el;
  };
  U.clear = el => { while (el.firstChild) el.removeChild(el.firstChild); return el; };
  U.debounce = (fn, ms) => { let t; const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; d.flush = (...a) => { clearTimeout(t); fn(...a); }; return d; };

  /* ---------- Fechas (siempre en hora local, formato YYYY-MM-DD) ---------- */
  const pad = n => String(n).padStart(2, '0');
  U.toISO = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  U.today = () => U.toISO(new Date());
  U.parseISO = s => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1); };
  U.addDays = (iso, n) => { const d = U.parseISO(iso); d.setDate(d.getDate() + Number(n || 0)); return U.toISO(d); };
  U.diffDays = (a, b) => { // b - a, en días
    const [y1, m1, d1] = a.split('-').map(Number), [y2, m2, d2] = b.split('-').map(Number);
    return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
  };
  U.isISODate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
  const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const DAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  U.MONTHS = MONTHS; U.DAYS = DAYS;
  U.fmtDate = (iso, long) => {
    if (!iso) return '';
    const d = U.parseISO(iso);
    return long ? `${DAYS[d.getDay()]} ${d.getDate()} de ${MONTHS[d.getMonth()]} de ${d.getFullYear()}`
      : `${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)} ${d.getFullYear()}`;
  };
  U.fmtDateTime = ts => {
    if (!ts) return '';
    const d = new Date(ts);
    return `${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)} ${d.getFullYear()} · ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };
  U.plural = (n, one, many) => `${n} ${Math.abs(n) === 1 ? one : many}`;
  /** Texto de cuenta regresiva en días o semanas. */
  U.countdown = (dueISO, unit) => {
    if (!dueISO) return { text: 'Sin fecha límite', state: 'none' };
    const n = U.diffDays(U.today(), dueISO);
    const span = Math.abs(n);
    let amount;
    if (unit === 'weeks' || span >= 14) {
      const w = Math.floor(span / 7), d = span % 7;
      amount = w ? U.plural(w, 'semana', 'semanas') + (d ? ` y ${U.plural(d, 'día', 'días')}` : '') : U.plural(d, 'día', 'días');
    } else amount = U.plural(span, 'día', 'días');
    if (n === 0) return { text: 'Vence hoy', state: 'today', days: n };
    if (n === 1) return { text: 'Vence mañana', state: 'soon', days: n };
    if (n < 0) return { text: `Venció hace ${amount}`, state: 'late', days: n };
    return { text: `Faltan ${amount}`, state: n <= 3 ? 'soon' : 'ok', days: n };
  };

  U.fmtBytes = b => {
    if (!b && b !== 0) return '';
    const u = ['B', 'KB', 'MB', 'GB']; let i = 0; let v = b;
    while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
    return `${v.toLocaleString('es-AR', { maximumFractionDigits: i ? 1 : 0 })} ${u[i]}`;
  };
  U.normalizeURL = url => {
    const s = String(url || '').trim();
    if (!s) return '';
    return /^[a-z][\w+.-]*:/i.test(s) ? s : `https://${s}`;
  };

  /* ---------- Paleta compartida (estética DictadoXD) ---------- */
  /** Texto → fragmento con los enlaces (http/https/www) convertidos en <a> clickeables. */
  const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"']+/gi;
  U.findURLs = text => (String(text || '').match(URL_RE) || []).map(u => u.replace(/[.,;:!?)\]]+$/, ''));
  U.linkify = text => {
    const frag = document.createDocumentFragment();
    const s = String(text || ''); let last = 0;
    s.replace(URL_RE, (m, idx) => {
      const url = m.replace(/[.,;:!?)\]]+$/, '');
      frag.append(s.slice(last, idx));
      const a = document.createElement('a');
      a.href = U.normalizeURL(url); a.target = '_blank'; a.rel = 'noopener'; a.textContent = url;
      frag.append(a);
      last = idx + url.length;
      return m;
    });
    frag.append(s.slice(last));
    return frag;
  };

  /** Imagen arrastrada desde OTRA página (sin descargarla): lee el DataTransfer en el momento
      del drop (después ya no se puede) y devuelve {file} o {url} o null. */
  U.isWebDrag = dt => !!dt && [...dt.types].includes('text/uri-list') && ![...dt.types].includes('Files');
  U.webDropSource = dt => {
    if (!dt) return null;
    const file = [...(dt.files || [])].find(f => f.type.startsWith('image/'));
    if (file) return { file };
    let url = '';
    const html = dt.getData('text/html');
    const m = html && html.match(/<img[^>]+src\s*=\s*["']([^"']+)["']/i);
    if (m) url = m[1].replace(/&amp;/g, '&');
    if (!url) url = (dt.getData('text/uri-list') || '').split(/\r?\n/).map(s => s.trim()).find(s => s && !s.startsWith('#')) || '';
    if (!url) { const t = (dt.getData('text/plain') || '').trim(); if (/^(https?:|data:image\/)/i.test(t)) url = t; }
    return url ? { url } : null;
  };
  /** Descarga a memoria (no a tu carpeta de Descargas) una imagen de la web para guardarla en el escritorio.
      Algunas páginas no lo permiten (CORS): en ese caso lanza un error con explicación. */
  U.fetchImageFile = async url => {
    let res;
    try { res = await fetch(url, { mode: 'cors', credentials: 'omit' }); }
    catch (err) { const e = new Error('Esa página no deja copiar la imagen directamente (protección del sitio). Probá abrir la imagen sola en otra pestaña y arrastrarla desde ahí, o copiarla y pegarla con Ctrl+V.'); e.cors = true; throw e; }
    if (!res.ok) throw new Error(`No se pudo obtener la imagen (error ${res.status}).`);
    const blob = await res.blob();
    if (!blob.type.startsWith('image/')) { const e = new Error('Lo que soltaste no es una imagen.'); e.notImage = true; throw e; }
    let name = 'imagen';
    try { name = decodeURIComponent(new URL(url, location.href).pathname.split('/').pop() || '') || 'imagen'; } catch (err) { /* data: */ }
    name = name.replace(/[\\/:*?"<>|]+/g, '_').slice(0, 80);
    const ext = (blob.type.split('/')[1] || 'png').replace('jpeg', 'jpg').replace('svg+xml', 'svg');
    if (!/\.\w{2,5}$/.test(name)) name += `.${ext}`;
    return new File([blob], name, { type: blob.type, lastModified: Date.now() });
  };

  /** Archivo pegado del portapapeles: las capturas llegan como «image.png»; se les pone un nombre con fecha. */
  U.pastedFile = f => {
    if (!/^image\.\w+$/i.test(f.name || '')) return f;
    const d = new Date(), p2 = n => String(n).padStart(2, '0');
    const name = `Captura ${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}.${p2(d.getMinutes())}.${p2(d.getSeconds())}.${(f.name.split('.').pop() || 'png')}`;
    return new File([f], name, { type: f.type, lastModified: Date.now() });
  };

  /* Paleta pastel: rosa, verde, celeste, amarillo, marrón y teal (sin violetas) */
  U.PALETTE = ['#f29bb8', '#9cda5d', '#83cadd', '#f5c84c', '#c49a74', '#4fb7a8', '#f7c1d2', '#a9dcef'];

  /* ---------- Tipos de archivo ---------- */
  const doc = (c1, c2, label) =>
    `<svg viewBox="0 0 48 48" aria-hidden="true"><defs><linearGradient id="g${label}${c1.slice(1)}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs>` +
    `<path d="M11 4h18l10 10v28a3 3 0 0 1-3 3H11a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3z" fill="#fffef8" stroke="${c2}" stroke-width="2"/>` +
    `<path d="M29 4v8a2 2 0 0 0 2 2h8" fill="#fff" stroke="${c2}" stroke-width="2"/>` +
    `<rect x="5" y="25" width="30" height="13" rx="4" fill="url(#g${label}${c1.slice(1)})"/>` +
    `<text x="20" y="34.5" text-anchor="middle" font-family="Trebuchet MS,Verdana,sans-serif" font-size="8.5" font-weight="700" fill="#fff">${label}</text></svg>`;
  const ICONS = {
    folder: c => `<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M4 12a4 4 0 0 1 4-4h11l4 5h17a4 4 0 0 1 4 4v3H4z" fill="${c || '#f5c84c'}" opacity=".85"/><path d="M4 18h40v20a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z" fill="${c || '#f5c84c'}"/><path d="M6 20h36v4H6z" fill="#fff" opacity=".45"/></svg>`,
    subject: c => `<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M4 12a4 4 0 0 1 4-4h11l4 5h17a4 4 0 0 1 4 4v3H4z" fill="${c || '#9cda5d'}" opacity=".85"/><path d="M4 18h40v20a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z" fill="${c || '#9cda5d'}"/><path d="M6 20h36v4H6z" fill="#fff" opacity=".45"/><path d="M18 26h12a2 2 0 0 1 2 2v9H20a2 2 0 0 1-2-2z" fill="#fff"/><path d="M21 30h8M21 33h6" stroke="${c || '#9cda5d'}" stroke-width="1.6"/></svg>`,
    pdf: () => doc('#ff8a9b', '#e0607a', 'PDF'),
    image: () => `<svg viewBox="0 0 48 48" aria-hidden="true"><rect x="5" y="8" width="38" height="32" rx="6" fill="#fffef8" stroke="#7cc46b" stroke-width="2"/><circle cx="17" cy="18" r="4" fill="#f5c84c"/><path d="M8 36l11-11 7 7 5-5 9 9z" fill="#9cda5d"/></svg>`,
    video: () => `<svg viewBox="0 0 48 48" aria-hidden="true"><rect x="5" y="9" width="38" height="30" rx="7" fill="#6cc3d8"/><rect x="5" y="9" width="38" height="8" rx="4" fill="#fff" opacity=".35"/><path d="M20 18l12 6-12 6z" fill="#fff"/></svg>`,
    audio: () => `<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="19" fill="#e98fb0"/><path d="M20 31V16l12-3v15" stroke="#fff" stroke-width="3" fill="none"/><circle cx="17" cy="31" r="4" fill="#fff"/><circle cx="29" cy="28" r="4" fill="#fff"/></svg>`,
    doc: () => doc('#8ccff0', '#4a9fd0', 'DOC'),
    sheet: () => doc('#9cda5d', '#5fae3a', 'XLS'),
    slides: () => doc('#ffb36b', '#ef8a3d', 'PPT'),
    text: () => doc('#c6cfbd', '#94a387', 'TXT'),
    archive: () => doc('#d8b58a', '#ac8456', 'ZIP'),
    other: () => doc('#bfe3dd', '#5aa9a0', 'FILE'),
    link: () => `<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="19" fill="#6fd3b8"/><path d="M21 27l6-6" stroke="#fff" stroke-width="3" stroke-linecap="round"/><path d="M19 23l-3 3a4.5 4.5 0 0 0 6 6l3-3M29 25l3-3a4.5 4.5 0 0 0-6-6l-3 3" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round"/></svg>`,
    note: c => `<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M9 6h30a3 3 0 0 1 3 3v22L31 42H9a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3z" fill="${c || '#fff0a8'}" stroke="#e2c45a" stroke-width="2"/><path d="M31 42V34a3 3 0 0 1 3-3h8" fill="#fff8d0" stroke="#e2c45a" stroke-width="2"/><path d="M13 15h20M13 21h20M13 27h12" stroke="#c9a640" stroke-width="2.4" stroke-linecap="round"/></svg>`,
  };
  /** Cada copia de un SVG necesita sus propios id (degradados): si dos copias comparten
      id y la primera queda oculta (p. ej. un acceso directo borrado del escritorio),
      las demás pierden los colores. Esto renombra los id de esta copia. */
  let svgSeq = 0;
  U.uniqIds = svg => {
    const s = String(svg || ''); const ids = [...new Set([...s.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]))];
    if (!ids.length) return s;
    const k = (++svgSeq).toString(36); let out = s;
    for (const id of ids) out = out.split(`id="${id}"`).join(`id="${id}-${k}"`).split(`url(#${id})`).join(`url(#${id}-${k})`).split(`href="#${id}"`).join(`href="#${id}-${k}"`);
    return out;
  };
  U.icon = (name, color) => U.uniqIds((ICONS[name] || ICONS.other)(color));

  const EXT = {
    pdf: 'pdf', png: 'image', jpg: 'image', jpeg: 'image', gif: 'image', webp: 'image', bmp: 'image', svg: 'image', avif: 'image',
    mp4: 'video', webm: 'video', mov: 'video', mkv: 'video', avi: 'video', ogv: 'video',
    mp3: 'audio', wav: 'audio', ogg: 'audio', m4a: 'audio', flac: 'audio',
    doc: 'doc', docx: 'doc', odt: 'doc', rtf: 'doc',
    xls: 'sheet', xlsx: 'sheet', ods: 'sheet', csv: 'sheet',
    ppt: 'slides', pptx: 'slides', odp: 'slides',
    txt: 'text', md: 'text', json: 'text', html: 'text', css: 'text', js: 'text', xml: 'text', log: 'text',
    zip: 'archive', rar: 'archive', '7z': 'archive', tar: 'archive', gz: 'archive',
  };
  const LABELS = { pdf: 'PDF', image: 'Imagen', video: 'Video', audio: 'Audio', doc: 'Documento', sheet: 'Hoja de cálculo', slides: 'Presentación', text: 'Texto', archive: 'Comprimido', other: 'Archivo', link: 'Enlace', note: 'Nota', folder: 'Carpeta', subject: 'Materia' };
  U.extOf = name => { const m = String(name || '').toLowerCase().match(/\.([a-z0-9]+)$/); return m ? m[1] : ''; };
  U.fileKind = (name, mime) => {
    const e = EXT[U.extOf(name)];
    if (e) return e;
    mime = mime || '';
    if (mime.startsWith('image/')) return 'image';
    if (mime.startsWith('video/')) return 'video';
    if (mime.startsWith('audio/')) return 'audio';
    if (mime === 'application/pdf') return 'pdf';
    if (mime.startsWith('text/')) return 'text';
    return 'other';
  };
  U.kindLabel = k => LABELS[k] || 'Archivo';
})();
