/* =====================================================================
   Navegador interno (pestañas retro) — los enlaces se abren DENTRO del
   escritorio, así no hace falta salir de pantalla completa (F11).
   - Una sola ventana con pestañas: cada enlace nuevo abre una pestaña.
   - Google Docs / Slides / Sheets / Drive y YouTube se convierten a su
     versión que se deja mostrar dentro de otra página (vista previa/embed).
   - Google Docs: «Vista previa» o «Editar», descargar como Word / PDF / TXT
     y pasarlo a DictadoXD o al Asistente.
   Límite real: algunos sitios prohíben mostrarse dentro de otra página
   (X-Frame-Options / CSP). Ahí la pestaña queda en blanco o con error, y
   el botón «↗ Pestaña real» lo abre en el navegador de verdad.
   ===================================================================== */
(function () {
  'use strict';
  const DX = window.DX, U = DX.util, h = U.h, S = DX.store, D = DX.data, UI = DX.ui;

  /** Información de un enlace de Google (o null). */
  function google(url) {
    let m = url.match(/docs\.google\.com\/document\/(?:u\/\d+\/)?d\/([\w-]{20,})/);
    if (m) return { type: 'doc', id: m[1], label: 'Documento de Google', preview: `https://docs.google.com/document/d/${m[1]}/preview`, edit: `https://docs.google.com/document/d/${m[1]}/edit`,
      dl: { Word: `https://docs.google.com/document/d/${m[1]}/export?format=docx`, PDF: `https://docs.google.com/document/d/${m[1]}/export?format=pdf`, TXT: `https://docs.google.com/document/d/${m[1]}/export?format=txt` } };
    m = url.match(/docs\.google\.com\/presentation\/(?:u\/\d+\/)?d\/([\w-]{20,})/);
    if (m) return { type: 'slides', id: m[1], label: 'Presentación de Google', preview: `https://docs.google.com/presentation/d/${m[1]}/embed`, edit: `https://docs.google.com/presentation/d/${m[1]}/edit`, dl: { PDF: `https://docs.google.com/presentation/d/${m[1]}/export/pdf`, PowerPoint: `https://docs.google.com/presentation/d/${m[1]}/export/pptx` } };
    m = url.match(/docs\.google\.com\/spreadsheets\/(?:u\/\d+\/)?d\/([\w-]{20,})/);
    if (m) return { type: 'sheet', id: m[1], label: 'Hoja de cálculo de Google', preview: `https://docs.google.com/spreadsheets/d/${m[1]}/preview`, edit: `https://docs.google.com/spreadsheets/d/${m[1]}/edit`, dl: { Excel: `https://docs.google.com/spreadsheets/d/${m[1]}/export?format=xlsx`, PDF: `https://docs.google.com/spreadsheets/d/${m[1]}/export?format=pdf` } };
    m = url.match(/docs\.google\.com\/forms\/(?:u\/\d+\/)?d\/(?:e\/)?([\w-]{20,})/);
    if (m) return { type: 'form', id: m[1], label: 'Formulario de Google', preview: url.replace(/\/(edit|viewform)[^/]*$/, '/viewform') + (url.includes('?') ? '&' : '?') + 'embedded=true', edit: url, dl: {} };
    m = url.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:export=\w+&)?id=)([\w-]{20,})/);
    if (m) return { type: 'drive', id: m[1], label: 'Archivo de Google Drive', preview: `https://drive.google.com/file/d/${m[1]}/preview`, edit: `https://drive.google.com/file/d/${m[1]}/view`, dl: { Archivo: `https://drive.google.com/uc?export=download&id=${m[1]}` } };
    return null;
  }
  /** Dirección que realmente se carga en la pestaña. */
  function frameURL(url, mode) {
    const g = google(url);
    if (g) return mode === 'edit' ? g.edit : g.preview;
    let m = url.match(/(?:youtube\.com\/watch\?(?:.*&)?v=|youtu\.be\/|youtube\.com\/shorts\/)([\w-]{6,})/);
    if (m) return `https://www.youtube.com/embed/${m[1]}`;
    m = url.match(/vimeo\.com\/(\d+)/);
    if (m && !/player\.vimeo/.test(url)) return `https://player.vimeo.com/video/${m[1]}`;
    // Google Maps → versión para insertar
    m = url.match(/google\.[a-z.]+\/maps(?:\/place\/([^/@?]+)|\/search\/([^/@?]+)|.*[?&]q=([^&]+))?/);
    if (m && !/output=embed/.test(url)) { const q = m[1] || m[2] || m[3]; return `https://www.google.com/maps?${q ? `q=${q}&` : ''}output=embed`; }
    // Spotify → reproductor para insertar
    m = url.match(/open\.spotify\.com\/(?:intl-\w+\/)?(track|album|playlist|episode|show|artist)\/([\w]+)/);
    if (m) return `https://open.spotify.com/embed/${m[1]}/${m[2]}`;
    // Búsquedas de Google: la versión «igu» sí se deja mostrar
    if (/^https?:\/\/(?:www\.)?google\.[a-z.]+\/(?:search|webhp)?(?:\?|$)/.test(url) && !/[?&]igu=1/.test(url)) return url.replace(/\?|$/, m0 => (m0 ? '?igu=1&' : '?igu=1'));
    return url;
  }
  /** Sitios que NO se dejan mostrar dentro de otra página (lo decide el sitio: X-Frame-Options / CSP). */
  const BLOCKED = /(^|\.)(accounts\.google\.com|mail\.google\.com|classroom\.google\.com|meet\.google\.com|calendar\.google\.com|keep\.google\.com|photos\.google\.com|myaccount\.google\.com|gemini\.google\.com|facebook\.com|instagram\.com|twitter\.com|x\.com|tiktok\.com|linkedin\.com|github\.com|gitlab\.com|stackoverflow\.com|stackexchange\.com|reddit\.com|whatsapp\.com|discord\.com|netflix\.com|amazon\.[a-z.]+|mercadolibre\.[a-z.]+|mercadopago\.[a-z.]+|paypal\.com|microsoft\.com|live\.com|office\.com|outlook\.com|microsoftonline\.com|sharepoint\.com|onedrive\.live\.com|notion\.so|chatgpt\.com|openai\.com|claude\.ai|canva\.com|dropbox\.com|pinterest\.[a-z.]+|twitch\.tv|brainly\.[a-z.]+|quizlet\.com|zoom\.us|apple\.com|icloud\.com|duolingo\.com|spotify\.com|soundcloud\.com|wa\.me)$/i;
  function isBlocked(url) {
    let u; try { u = new URL(url); } catch (e) { return false; }
    const host = u.hostname.replace(/^www\./, '');
    if (/^(?:open\.spotify\.com)$/.test(host) && /\/embed\//.test(u.pathname)) return false;
    if (/(?:^|\.)google\.[a-z.]+$/.test(host) && /^\/(?:$|search|webhp|maps)/.test(u.pathname)) return false;
    if (/(?:^|\.)youtube\.com$/.test(host)) return !/^\/embed\//.test(u.pathname);
    if (/(?:^|\.)drive\.google\.com$/.test(host)) return !/\/preview|\/file\/d\//.test(u.pathname);
    if (/(?:^|\.)docs\.google\.com$/.test(host)) return /^\/(?:$|document\/u|\?)/.test(u.pathname) && !/\/d\//.test(u.pathname);
    if (/(?:^|\.)google\.[a-z.]+$/.test(host) && !/^docs\.|^drive\./.test(host)) return true;
    if (/\b(?:login|signin|sign-in|auth|oauth|homebanking)\b/i.test(u.pathname + u.hostname)) return true;
    return BLOCKED.test(host) || /(?:^|\.)(?:banco|bank|bbva|santander|galicia|macro|nacion|hsbc|icbc|brubank|uala)\w*\./i.test(host);
  }
  /** Enlaces de YouTube: {id?, q?, url (la página real)} o null.
      YouTube NO deja reproducir sus videos insertados en una página abierta desde un archivo
      de la compu (file://): muestra «Error 153» porque no llega la dirección de la página.
      Por eso YouTube se abre en una ventana flotante con el YouTube de verdad. */
  function youtube(url) {
    let u; try { u = new URL(url); } catch (e) { return null; }
    const host = u.hostname.replace(/^(www|m|music)\./, '');
    if (host !== 'youtube.com' && host !== 'youtu.be' && host !== 'youtube-nocookie.com') return null;
    let m = url.match(/(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{6,})/);
    if (m) { const tt = u.searchParams.get('t'); return { id: m[1], url: `https://www.youtube.com/watch?v=${m[1]}${tt ? `&t=${encodeURIComponent(tt)}` : ''}` }; }
    const q = u.searchParams.get('search_query');
    if (q) return { q, url: `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}` };
    return { url: host === 'youtu.be' ? 'https://www.youtube.com/' : url.replace(/^https?:\/\/(?:m|music)\./, 'https://www.') };
  }
  const READER = 'https://r.jina.ai/';
  /** Ventana flotante real del navegador (sirve para iniciar sesión y para sitios que no se dejan mostrar). */
  function popup(url) {
    const W = Math.min(1200, (screen.availWidth || 1300) - 80), H = Math.min(820, (screen.availHeight || 900) - 80);
    const win = window.open(url, 'dx-flotante', `popup=yes,width=${W},height=${H},left=${Math.round(((screen.availWidth || W) - W) / 2)},top=${Math.round(((screen.availHeight || H) - H) / 2)}`);
    if (!win) UI.toast('El navegador bloqueó la ventana flotante: permití las ventanas emergentes para esta página (ícono en la barra de direcciones).', 'error');
    else try { win.focus(); } catch (e) { /* nada */ }
    return win;
  }
  /** Markdown simple → HTML seguro (para el modo lectura). */
  function mdToHtml(md) {
    const esc = U.esc;
    const inline = s => esc(s)
      .replace(/!\[([^\]]*)\]\((https?:[^)\s]+)\)/g, (m, a, u) => `<img src="${u}" alt="${a}" loading="lazy">`)
      .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, (m, t, u) => `<a href="${u}" data-in="1">${t}</a>`).replace(/\[\s*\]\((https?:[^)\s]+)\)/g, '')
      .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|\W)_([^_]+)_(?=\W|$)/g, '$1<i>$2</i>').replace(/`([^`]+)`/g, '<code>$1</code>');
    const out = []; let list = null, code = false, para = [], bullet = false;
    const flush = () => { if (para.length) { out.push(`<p>${inline(para.join(' '))}</p>`); para = []; } if (list) { out.push(`</${list}>`); list = null; } };
    for (const raw of String(md).split('\n')) {
      const l = raw.replace(/\s+$/, '');
      if (/^```/.test(l)) { flush(); out.push(code ? '</pre>' : '<pre>'); code = !code; continue; }
      if (code) { out.push(esc(l) + '\n'); continue; }
      let m;
      if (!l.trim()) { if (!bullet) flush(); continue; }
      if (/^\s*(?:[-*+]|\d+[.)])\s*$/.test(l)) { bullet = true; continue; }
      if (bullet) { bullet = false; if (para.length) { out.push(`<p>${inline(para.join(' '))}</p>`); para = []; } if (list !== 'ul') { if (list) out.push(`</${list}>`); out.push('<ul>'); list = 'ul'; } out.push(`<li>${inline(l.trim())}</li>`); continue; }
      if ((m = l.match(/^(#{1,6})\s+(.*)$/))) { flush(); const n = Math.min(6, m[1].length + 1); out.push(`<h${n}>${inline(m[2])}</h${n}>`); continue; }
      if ((m = l.match(/^\s*(?:[-*+]|(\d+)[.)])\s+(.*)$/))) { if (para.length) { out.push(`<p>${inline(para.join(' '))}</p>`); para = []; } const t = m[1] ? 'ol' : 'ul'; if (list !== t) { if (list) out.push(`</${list}>`); out.push(`<${t}>`); list = t; } out.push(`<li>${inline(m[2])}</li>`); continue; }
      if (/^[-=_*]{3,}$/.test(l.trim())) { flush(); out.push('<hr>'); continue; }
      if ((m = l.match(/^>\s?(.*)$/))) { flush(); out.push(`<blockquote>${inline(m[1])}</blockquote>`); continue; }
      if (list) { out.push(`</${list}>`); list = null; }
      para.push(l.trim());
    }
    flush(); if (code) out.push('</pre>');
    return out.join('');
  }
  const hostOf = url => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return url; } };
  const favicon = url => { try { return `https://www.google.com/s2/favicons?sz=32&domain=${new URL(url).hostname}`; } catch (e) { return ''; } };

  DX.apps.register({
    id: 'browser', title: 'Navegador', icon: DX.appIcons.browser, accent: '#69b7e6', description: 'Abrí enlaces sin salir del escritorio',
    size: { w: 1040, h: 720 }, minSize: { w: 380, h: 300 },
    create(ctx) {
      const root = h('div.app.app-browser');
      const strip = h('div.br-tabs', { role: 'tablist' });
      const back = h('button.ibtn.sm', { type: 'button', title: 'Atrás', on: { click: () => go(-1) } }, '◀');
      const fwd = h('button.ibtn.sm', { type: 'button', title: 'Adelante', on: { click: () => go(1) } }, '▶');
      const reload = h('button.ibtn.sm', { type: 'button', title: 'Recargar', on: { click: () => { const t = cur(); if (!t) return; if (t.reader || t.blocked) show(t); else { const s = t.frame.src; t.frame.src = 'about:blank'; setTimeout(() => { t.frame.src = s; }, 30); } } } }, '⟳');
      const addr = h('input.inp.br-addr', { type: 'text', placeholder: 'Escribí una dirección o buscá en Google…', spellcheck: false, on: { keydown: e => { if (e.key === 'Enter') { e.preventDefault(); navigate(addr.value); } }, focus: () => addr.select() } });
      const real = h('button.btn.sm', { type: 'button', title: 'Abrir en una pestaña real del navegador (sale de pantalla completa)', on: { click: () => { const t = cur(); if (t) window.open(t.url, '_blank', 'noopener'); } } }, '↗');
      const floatBtn = h('button.btn.sm.blue', { type: 'button', title: 'Abrir en una ventana flotante (sirve para iniciar sesión y para sitios que «rechazan la conexión»)', on: { click: () => { const t = cur(); if (t) popup(t.url); } } }, '🪟 Flotante');
      const readBtn = h('button.btn.sm', { type: 'button', title: 'Modo lectura: muestra el texto de la página aunque el sitio no se deje mostrar (pasa por el servicio r.jina.ai)', on: { click: () => { const t = cur(); if (t) setReader(t, !t.reader); } } }, '📖 Lectura');
      const save = h('button.btn.sm.yellow', { type: 'button', title: 'Guardar este enlace en Spacebook', on: { click: saveLink } }, '⭐');
      const bar = h('div.br-bar', back, fwd, reload, addr, readBtn, floatBtn, save, real);
      const gbar = h('div.br-gbar');      // herramientas de Google Docs
      const stage = h('div.br-stage');
      const hint = h('div.br-hint', '¿La página dice «rechazó la conexión»? Ese sitio no se deja mostrar dentro de otra página (es una protección del propio sitio). Usá «📖 Lectura» para ver su texto acá, o «🪟 Flotante» para abrirlo en una ventanita encima (también sirve para iniciar sesión). ',
        h('button.br-hint-x', { type: 'button', title: 'Ocultar', on: { click: () => { hint.hidden = true; S.setSetting('browserHint', false).catch(() => {}); } } }, '×'));
      hint.hidden = S.setting('browserHint', true) === false;
      root.append(strip, bar, gbar, stage, hint);
      ctx.body.append(root);

      const tabs = []; let active = null;
      const cur = () => tabs.find(t => t.id === active);

      function newTab(url, opts = {}) {
        url = normalize(url);
        const t = { id: U.uid('tab'), url, mode: 'preview', hist: [url], hi: 0, frame: null, tabEl: null, reader: false };
        // sandbox SIN «allow-top-navigation»: ninguna página (por ejemplo el inicio de sesión de Google) puede sacarte del escritorio
        t.frame = h('iframe.br-frame', { title: url, referrerpolicy: 'no-referrer-when-downgrade',
          sandbox: 'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads allow-presentation allow-storage-access-by-user-activation',
          allow: 'autoplay; fullscreen; clipboard-read; clipboard-write; encrypted-media; picture-in-picture', allowfullscreen: true });
        t.panel = h('div.br-panel', { hidden: true });
        stage.append(t.frame, t.panel);
        tabs.push(t);
        show(t);
        if (!opts.background) select(t.id); else renderTabs();
        return t;
      }
      /** Carga la pestaña: iframe, aviso de sitio bloqueado o modo lectura. */
      function show(t) {
        const fu = frameURL(t.url, t.mode);
        U.clear(t.panel);
        if (t.reader) return renderReader(t);
        const yt = youtube(t.url);
        if (yt) return renderYouTube(t, yt);
        if (isBlocked(fu)) {
          t.frame.src = 'about:blank'; t.blocked = true;
          const host = hostOf(t.url);
          const login = /accounts\.google|signin|login|auth/i.test(t.url);
          t.panel.append(h('div.br-blocked',
            h('div.br-blocked-ic', '🌐'),
            h('h3', login ? 'Iniciar sesión' : `«${host}» no se deja mostrar acá adentro`),
            h('p', login ? 'Por seguridad, Google y otros sitios solo dejan iniciar sesión en su propia ventana. Abrí la ventana flotante, iniciá sesión y cerrala: después tocá ⟳ en la pestaña del documento.'
              : 'Ese sitio prohíbe que lo muestren dentro de otra página (por eso aparece «rechazó la conexión»). Es una protección del propio sitio, pero tenés dos opciones sin salir de pantalla completa:'),
            h('div.row', { style: { justifyContent: 'center' } },
              h('button.btn.primary', { type: 'button', on: { click: () => popup(t.url) } }, login ? '🔑 Abrir la ventana para iniciar sesión' : '🪟 Abrir en ventana flotante'),
              login ? null : h('button.btn.blue', { type: 'button', title: 'Pasa por el servicio r.jina.ai, que lee la página y devuelve su texto', on: { click: () => setReader(t, true) } }, '📖 Ver en modo lectura'),
              h('button.btn', { type: 'button', on: { click: () => window.open(t.url, '_blank', 'noopener') } }, '↗ Pestaña real')),
            login ? null : h('p.small', 'El modo lectura muestra el texto y las imágenes de la página (sin botones ni inicio de sesión). La ventana flotante es el sitio de verdad.')));
          t.panel.hidden = false; t.frame.hidden = true;
        } else {
          t.blocked = false; t.panel.hidden = true; t.frame.hidden = t.id !== active;
          if (t.frame.getAttribute('src') !== fu) t.frame.src = fu;
        }
      }
      function setReader(t, on) { t.reader = on; show(t); select(t.id); }
      /** YouTube: se abre solo en la ventana flotante (el YouTube de verdad, con tu sesión);
          en la pestaña queda la miniatura, un buscador y los botones. */
      function renderYouTube(t, yt) {
        t.frame.src = 'about:blank'; t.blocked = true;
        t.frame.hidden = true; t.panel.hidden = t.id !== active && active !== null;
        const openFloat = () => popup(yt.url);
        // Si llegaste con un clic (enlace, Enter), se abre directamente
        const act = navigator.userActivation;
        if (!t.ytShown || t.ytShown !== yt.url) { t.ytShown = yt.url; if (!act || act.isActive) openFloat(); }
        const q = h('input.inp.br-yt-q', { type: 'search', placeholder: 'Buscar en YouTube…', value: yt.q || '', on: { keydown: e => { if (e.key === 'Enter') { e.preventDefault(); doSearch(); } } } });
        const doSearch = () => { const s = q.value.trim(); if (!s) { q.focus(); return; } navigate(`https://www.youtube.com/results?search_query=${encodeURIComponent(s)}`); };
        const title = h('b.br-yt-title', yt.id ? 'Video de YouTube' : yt.q ? `Resultados de «${yt.q}»` : 'YouTube');
        const card = yt.id
          ? h('button.br-yt-thumb', { type: 'button', title: 'Ver el video en la ventana flotante', on: { click: openFloat } },
            h('img', { src: `https://i.ytimg.com/vi/${yt.id}/hqdefault.jpg`, alt: '', referrerpolicy: 'no-referrer' }), h('span.br-yt-play', '▶'))
          : h('div.br-yt-logo', h('span.br-yt-play.static', '▶'), h('b', 'YouTube'));
        if (yt.id) fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(yt.url)}`, { credentials: 'omit' })
          .then(r => (r.ok ? r.json() : null)).then(j => { if (j && j.title) { title.textContent = j.title; if (j.author_name) title.after(h('small.br-yt-author', `de ${j.author_name}`)); t.title = j.title; renderTabs(); } }).catch(() => {});
        t.panel.append(h('div.br-yt',
          h('div.br-yt-search', q, h('button.btn.primary', { type: 'button', on: { click: doSearch } }, '🔍 Buscar')),
          card, title,
          h('div.row.br-yt-btns',
            h('button.btn.primary', { type: 'button', on: { click: openFloat } }, yt.id ? '▶ Ver en ventana flotante' : '🪟 Abrir YouTube en ventana flotante'),
            h('button.btn', { type: 'button', title: 'Abrir en una pestaña real del navegador (sale de pantalla completa)', on: { click: () => window.open(yt.url, '_blank', 'noopener') } }, '↗ Pestaña real')),
          h('p.small.br-yt-why', 'ℹ YouTube no deja reproducir sus videos dentro de una página abierta desde un archivo de la compu (da «Error 153»). Por eso se abre en una ventana flotante encima del escritorio: es el YouTube de verdad, con tu cuenta, y no salís de pantalla completa. Si no aparece, permití las ventanas emergentes para esta página.')));
      }
      async function renderReader(t) {
        t.frame.hidden = true; t.panel.hidden = t.id !== active;
        const box = h('div.br-reader', h('p.small', '📖 Cargando el modo lectura…'));
        t.panel.append(box);
        try {
          const ctl = new AbortController(); const tmo = setTimeout(() => ctl.abort(), 25000);
          const res = await fetch(READER + t.url, { credentials: 'omit', signal: ctl.signal }); clearTimeout(tmo);
          if (!res.ok) throw new Error(`respuesta ${res.status}`);
          let md = await res.text();
          const title = (md.match(/^Title:\s*(.*)$/m) || [])[1] || hostOf(t.url);
          md = md.replace(/^[\s\S]*?Markdown Content:\s*/m, '');
          if (!t.reader) return;
          U.clear(box);
          box.append(h('div.br-reader-h', h('span', '📖 Modo lectura'), h('span.grow'), h('button.btn.sm', { type: 'button', on: { click: () => setReader(t, false) } }, 'Ver la página original'), h('button.btn.sm.blue', { type: 'button', on: { click: () => popup(t.url) } }, '🪟 Flotante')),
            h('h1', title), h('div.br-reader-body', { html: mdToHtml(md) }));
          box.querySelectorAll('a[data-in]').forEach(a => a.addEventListener('click', e => { if (e.ctrlKey || e.button) return; e.preventDefault(); e.stopPropagation(); navigate(a.getAttribute('href')); }));
          box.querySelectorAll('img').forEach(img => img.addEventListener('error', () => img.remove()));
        } catch (err) {
          U.clear(box);
          box.append(h('p', '⚠ No pude cargar el modo lectura', ` (${err.name === 'AbortError' ? 'tardó demasiado' : err.message}).`), h('div.row', h('button.btn.primary', { type: 'button', on: { click: () => popup(t.url) } }, '🪟 Abrir en ventana flotante'), h('button.btn', { type: 'button', on: { click: () => setReader(t, false) } }, 'Volver')));
        }
      }
      function normalize(raw) {
        const s = String(raw || '').trim();
        if (!s) return 'https://www.google.com/webhp?igu=1';
        if (/^[a-z][\w+.-]*:/i.test(s)) return s;
        if (/^[\w-]+(\.[\w-]+)+(\/|$|\?)/.test(s)) return `https://${s}`;
        return `https://www.google.com/search?igu=1&q=${encodeURIComponent(s)}`;
      }
      function navigate(raw) {
        const t = cur(); if (!t) { newTab(raw); return; }
        const url = normalize(raw);
        t.hist = t.hist.slice(0, t.hi + 1); t.hist.push(url); t.hi = t.hist.length - 1;
        load(t, url);
      }
      function load(t, url) { t.url = url; t.reader = t.reader && !isBlocked(url) ? false : t.reader && isBlocked(url); show(t); paint(); }
      function go(d) { const t = cur(); if (!t) return; const i = t.hi + d; if (i < 0 || i >= t.hist.length) return; t.hi = i; load(t, t.hist[i]); }
      function select(id) {
        active = id;
        for (const t of tabs) { const usePanel = t.reader || t.blocked; t.frame.hidden = t.id !== id || usePanel; t.panel.hidden = t.id !== id || !usePanel; }
        paint();
      }
      function closeTab(id) {
        const i = tabs.findIndex(t => t.id === id); if (i < 0) return;
        tabs[i].frame.remove(); tabs[i].panel.remove(); tabs.splice(i, 1);
        if (!tabs.length) { ctx.close(); return; }
        if (active === id) select(tabs[Math.max(0, i - 1)].id); else renderTabs();
      }
      function renderTabs() {
        U.clear(strip);
        for (const t of tabs) {
          const g = google(t.url);
          const label = g ? g.label : hostOf(t.url);
          const el = h('div.br-tab', { role: 'tab', class: `br-tab${t.id === active ? ' on' : ''}`, title: t.url, 'aria-selected': String(t.id === active), on: { click: () => select(t.id), auxclick: e => { if (e.button === 1) closeTab(t.id); } } },
            h('img.br-fav', { src: favicon(t.url), alt: '', on: { error: e => { e.target.style.visibility = 'hidden'; } } }),
            h('span.br-tab-t', label),
            h('button.br-tab-x', { type: 'button', title: 'Cerrar pestaña', on: { click: e => { e.stopPropagation(); closeTab(t.id); } } }, '×'));
          strip.append(el);
        }
        strip.append(h('button.br-tab-add', { type: 'button', title: 'Pestaña nueva', on: { click: () => { newTab(''); addr.focus(); } } }, '＋'));
      }
      function paint() {
        renderTabs();
        const t = cur(); if (!t) return;
        if (document.activeElement !== addr) addr.value = t.url;
        back.disabled = t.hi <= 0; fwd.disabled = t.hi >= t.hist.length - 1;
        const g = google(t.url);
        ctx.setTitle(g ? `Navegador · ${g.label}` : `Navegador · ${hostOf(t.url)}`);
        readBtn.classList.toggle('on', !!t.reader);
        U.clear(gbar); gbar.hidden = !g;
        if (!g) return;
        const seg = (mode, label) => h('button.br-seg', { type: 'button', class: `br-seg${t.mode === mode ? ' on' : ''}`, on: { click: () => { t.mode = mode; load(t, t.url); } } }, label);
        gbar.append(h('span.br-g-ic', g.type === 'doc' ? '📝' : g.type === 'slides' ? '📽' : g.type === 'sheet' ? '📊' : '📁'), h('b', g.label),
          h('span.br-segs', seg('preview', '👀 Vista previa'), seg('edit', '✎ Editar')),
          h('button.btn.sm', { type: 'button', title: 'Si el documento es privado: iniciá sesión en una ventanita y después tocá ⟳', on: { click: () => popup(`https://accounts.google.com/ServiceLogin?continue=${encodeURIComponent(g.edit)}`) } }, '🔑 Iniciar sesión'),
          h('span.grow'),
          ...Object.entries(g.dl).map(([k, u]) => h('button.btn.sm', { type: 'button', title: `Descargar como ${k} (con tu sesión de Google)`, on: { click: () => download(u) } }, `⬇ ${k}`)),
          g.type === 'doc' ? h('button.btn.sm.primary', { type: 'button', title: 'Pasar el texto a DictadoXD', on: { click: () => toDictado(g) } }, '🔊 A DictadoXD') : null,
          g.type === 'doc' || g.type === 'drive' ? h('button.btn.sm.blue', { type: 'button', title: 'Armar pendientes con este documento', on: { click: () => DX.wm.open('assistant', { text: t.url }) } }, 'A BunnyBuddy') : null);
      }
      function download(url) { window.open(url, '_blank', 'noopener'); }
      function toDictado(g) {
        UI.dialog({ title: 'Pasar el Doc a DictadoXD', icon: '🔊', width: 520,
          body: h('div',
            h('p', 'Google no deja que otra página lea el texto de un Doc por su cuenta, así que hay dos caminos rápidos:'),
            h('ol.as-sum',
              h('li', h('b', 'Seleccionar y arrastrar: '), 'en la vista previa, seleccioná el texto (Ctrl+A dentro del Doc) y arrastralo hasta la ventana de DictadoXD. También sirve copiar (Ctrl+C) y pegar en «✎ Editar texto».'),
              h('li', h('b', 'Descargar y soltar: '), 'tocá «⬇ Descargar Word», y arrastrá el archivo descargado a DictadoXD. Lo leo solo.'))),
          actions: [{ label: 'Cerrar' }, { label: '⬇ Descargar Word', kind: 'primary', run: () => { download(g.dl.Word); DX.wm.open('dictadoxd'); } }] });
      }
      async function saveLink() {
        const t = cur(); if (!t) return;
        const name = await UI.prompt({ title: 'Guardar enlace', icon: '⭐', label: 'Nombre', value: google(t.url) ? google(t.url).label : hostOf(t.url), okLabel: 'Elegir carpeta' });
        if (!name) return;
        const folderId = await UI.pickFolder({ title: '¿Dónde lo guardo?', okLabel: 'Guardar aquí' });
        if (folderId === undefined) return;
        await D.addLink({ url: t.url, name, folderId });
        UI.toast(`⭐ Enlace guardado en «${D.folderName(folderId)}».`, 'ok');
      }

      newTab(ctx.params.url || '');
      return {
        onMessage(p) { if (p.url) newTab(p.url); },
      };
    },
  });

  /* Todos los enlaces web del escritorio se abren en el Navegador interno.
     Ctrl+clic o clic con la rueda: pestaña real del navegador. */
  DX.openURL = url => DX.wm.open('browser', { url });
  document.addEventListener('click', e => {
    if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const a = e.composedPath().find(n => n && n.tagName === 'A');
    if (!a || a.hasAttribute('download')) return;
    const href = a.href || '';
    if (!/^https?:/i.test(href) || !DX.apps.get('browser')) return;
    e.preventDefault();
    DX.openURL(href);
  }, true);
})();
