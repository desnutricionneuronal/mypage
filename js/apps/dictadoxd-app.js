/* DictadoXD como aplicación del escritorio.
   - La interfaz ORIGINAL vive en <template id="tpl-dictadoxd"> (index.html).
   - Se monta una sola vez en un shadow root: sus estilos no afectan al
     escritorio y los del escritorio no la afectan.
   - Al cerrar la ventana la instancia se conserva (no se vuelve a ejecutar
     ningún script): al reabrirla aparece igual que como quedó. */
(function () {
  'use strict';
  const DX = window.DX;
  let host = null, shadow = null, currentCtx = null;

  function ensureInstance() {
    if (host) return;
    host = document.createElement('div');
    host.className = 'dx-app-host';
    shadow = host.attachShadow({ mode: 'open' });
    shadow.appendChild(document.getElementById('tpl-dictadoxd').content.cloneNode(true));
  }

  const $ = id => shadow.getElementById(id);
  const fire = (el, type) => el.dispatchEvent(new Event(type, { bubbles: true }));
  const fmtRate = v => `${Number(v).toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 2 })}×`;

  /* Velocidad en la barra compacta (ventana chica). Es un espejo del deslizador
     original #rate: al moverlo se mueve el original y se dispara SU evento, así
     la lógica original de DictadoXD es la única que aplica la velocidad. */
  function addRateMirror() {
    const rate = $('rate'), gapCtl = shadow.querySelector('.mobile-gap-control');
    if (!rate || !gapCtl || $('mobileRate')) return;
    const box = document.createElement('div');
    box.className = 'mobile-rate-control';
    box.innerHTML = '<label for="mobileRate">Velocidad <strong id="mobileRateValue"></strong></label><input aria-label="Ajustar velocidad de la voz" id="mobileRate" type="range">';
    gapCtl.before(box);
    const mirror = $('mobileRate'), label = $('mobileRateValue');
    for (const k of ['min', 'max', 'step']) mirror.setAttribute(k, rate.getAttribute(k));
    const sync = () => { mirror.value = rate.value; label.textContent = fmtRate(rate.value); };
    rate.addEventListener('input', sync);
    mirror.addEventListener('input', () => { rate.value = mirror.value; fire(rate, 'input'); });
    sync();
  }

  /* El papel del teleprompter sigue a la palabra que se está leyendo
     (el texto se desplaza dentro del papel en vez de salirse). */
  function followActiveWord() {
    const box = $('fullText'); if (!box) return;
    let raf = 0;
    const follow = () => {
      raf = 0;
      const w = box.querySelector('.word-token.active'); if (!w) return;
      const b = box.getBoundingClientRect(), r = w.getBoundingClientRect();
      const y = r.top - b.top;
      if (y < b.height * 0.12 || y > b.height * 0.7) box.scrollTo({ top: box.scrollTop + y - b.height * 0.33, behavior: 'smooth' });
    };
    new MutationObserver(() => { if (!raf) raf = requestAnimationFrame(follow); })
      .observe(box, { subtree: true, attributes: true, attributeFilter: ['class'] });
  }

  /* Guardado: el texto del dictado y la configuración quedan en el dispositivo
     (IndexedDB, settings.dictadoxd) y vuelven al abrir el escritorio otra vez. */
  function restoreAndAutosave() {
    const S = DX.store, text = $('sourceText'), rate = $('rate'), gap = $('gap'), lang = $('languageSelect'), voice = $('voiceSelect');
    if (!text || !rate || !gap) return;
    const saved = S.setting('dictadoxd', null);
    if (saved) {
      if (typeof saved.text === 'string' && saved.text && !text.value) { text.value = saved.text; fire(text, 'input'); }
      if (saved.rate != null) { rate.value = saved.rate; fire(rate, 'input'); }
      if (saved.gap != null) { gap.value = saved.gap; fire(gap, 'input'); }
      if (saved.lang && lang && [...lang.options].some(o => o.value === saved.lang) && lang.value !== saved.lang) { lang.value = saved.lang; fire(lang, 'change'); }
      // Las voces llegan tarde (las carga el navegador): se intenta reponer la elegida unos segundos.
      if (saved.voice && voice) {
        let tries = 0;
        const t = setInterval(() => {
          const opt = [...voice.options].find(o => o.textContent === saved.voice);   // por nombre: el número de opción cambia según el idioma
          if (opt) { if (voice.value !== opt.value) { voice.value = opt.value; fire(voice, 'change'); $('applyChanges') && $('applyChanges').click(); } clearInterval(t); }
          else if (++tries > 20) clearInterval(t);
        }, 500);
      }
    }
    let last = '';
    const snapshot = () => JSON.stringify({ text: text.value, rate: rate.value, gap: gap.value, lang: lang ? lang.value : '', voice: voice && voice.selectedOptions[0] ? voice.selectedOptions[0].textContent : '' });
    last = snapshot();
    const save = () => {
      const now = snapshot(); if (now === last) return;
      last = now; S.setSetting('dictadoxd', JSON.parse(now)).catch(err => console.error('[DictadoXD] no se pudo guardar', err));
    };
    // También cubre el texto que llega por «Importar documento» (se asigna sin evento).
    setInterval(save, 2000);
    shadow.addEventListener('input', () => setTimeout(save, 400));
    shadow.addEventListener('change', () => setTimeout(save, 400));
    window.addEventListener('pagehide', save);
  }

  /* ---------- Soltar en DictadoXD: el texto pasa solo al dictado ----------
     PDF, Word (.docx), TXT y notas (desde Spacebook, el Explorador o tu computadora),
     texto seleccionado y arrastrado (también desde la vista previa de un Google Doc)
     y enlaces. Un Google Doc no se puede leer directo (Google lo bloquea): se abre en
     el Navegador interno con los pasos para pasarlo. */
  const kindOf = (name, type) => {
    const e = DX.util.extOf(name || '');
    if (e === 'pdf' || type === 'application/pdf') return 'pdf';
    if (e === 'docx') return 'docx';
    if (['txt', 'md'].includes(e) || /^text\/plain/.test(type || '')) return 'txt';
    return null;
  };
  async function textFromBlob(blob, name) {
    const k = kindOf(name, blob.type), A = DX.assistant;
    if (k === 'pdf') {
      // Los renglones del PDF se unen en párrafos: solo se corta donde termina una oración
      // o empieza una consigna («1)», «a)», «•»), así el dictado no hace pausas a mitad de frase.
      const r = await A.readPdf(await blob.arrayBuffer());
      let out = '';
      r.lines.forEach((l, i) => {
        const t = l.text, next = r.lines[i + 1];
        out += t;
        if (!next) return;
        const cut = /[.!?…:]$/.test(t) || /^(?:\d{1,3}\s*[).]|[a-zñ]\s*\)|[•●▪■◦➢►\-–])\s*\S/i.test(next.text) || next.page !== l.page && /[.!?…]$/.test(t);
        if (cut) out += '\n';
        else if (/[a-záéíóúñ]-$/i.test(t)) out = out.slice(0, -1);   // palabra cortada con guion al final del renglón
        else out += ' ';
      });
      return out;
    }
    if (k === 'docx') return A.readDocx(await blob.arrayBuffer());
    if (k === 'txt') return blob.text();
    throw new Error(`«${name}» no es un PDF, Word ni TXT.`);
  }
  async function putText(text, from) {
    text = String(text || '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
    if (abActive() && text) { abAdd(String(from).replace(/^la nota /, '').replace(/^[«"]|[»"]$/g, '') || 'Texto', text); return; }
    if (!text) { DX.ui.toast(`No encontré texto en ${from}${/pdf/i.test(from) ? ' (si es un escaneo o fotos, no tiene texto que se pueda leer)' : ''}.`, 'error'); return; }
    const ta = $('sourceText'); const old = ta.value.trim();
    let mode = 'replace';
    if (old && old !== text) {
      mode = await new Promise(res => {
        let r = null;
        DX.ui.dialog({ title: 'Pasar a DictadoXD', icon: '🔊', width: 460, body: DX.util.h('p.dlg-msg', `Ya hay un texto en DictadoXD. ¿Qué hago con lo de ${from}?`),
          actions: [{ label: 'Cancelar' }, { label: '➕ Agregar al final', kind: 'blue', run: () => { r = 'append'; } }, { label: '↺ Reemplazar', kind: 'primary', run: () => { r = 'replace'; } }],
          onClose: () => res(r) });
      });
      if (!mode) return;
    }
    DX.dictadoxd.setText(mode === 'append' ? `${ta.value.replace(/\s+$/, '')}\n\n${text}` : text);
    DX.ui.toast(`🔊 Listo: el texto de ${from} está en DictadoXD (${text.split(/\s+/).length} palabras). Tocá ▶ Reproducir.`, 'ok');
  }
  async function dropRef(ref) {
    const S = DX.store, D = DX.data;
    if (ref.kind === 'note') { const n = S.get('notes', ref.id); if (n) await putText(D.noteText(n), `la nota «${n.title || 'sin título'}»`); return; }
    const f = S.get('files', ref.id); if (!f) return;
    if (f.type === 'link') return dropURL(f.url, `«${f.name}»`);
    const blob = await S.getBlob(f.id);
    if (!blob) throw new Error('no se encontró el contenido de ese archivo en este dispositivo.');
    await putText(await textFromBlob(blob, f.name), `«${f.name}»`);
  }
  async function dropURL(url, label) {
    if (/docs\.google\.com\/document\//.test(url)) {
      if (DX.openURL) DX.openURL(url);
      DX.ui.toast('📝 Google no deja leer un Doc directamente. Lo abrí en el Navegador: seleccioná el texto y arrastralo a DictadoXD, o usá «🔊 A DictadoXD» (lo descarga como Word y lo soltás acá).', 'info');
      return;
    }
    // Otros enlaces: si es un archivo de texto/PDF accesible, se lee; si no, se abre en el Navegador.
    try {
      const res = await fetch(url, { credentials: 'omit' });
      const blob = await res.blob();
      const name = decodeURIComponent((new URL(url).pathname.split('/').pop()) || 'enlace');
      if (res.ok && kindOf(name, blob.type)) { await putText(await textFromBlob(blob, name), label || name); return; }
      if (res.ok && /^text\/html/.test(blob.type)) {
        const doc = new DOMParser().parseFromString(await blob.text(), 'text/html');
        doc.querySelectorAll('script,style,nav,header,footer,aside,noscript').forEach(n => n.remove());
        const main = doc.querySelector('article, main, #content, .mw-parser-output') || doc.body;
        await putText(main.innerText || main.textContent, label || `la página ${new URL(url).hostname}`); return;
      }
    } catch (e) { /* el sitio no deja leerlo desde otra página */ }
    if (DX.openURL) DX.openURL(url);
    DX.ui.toast('Ese sitio no deja leer su texto desde otra página: lo abrí en el Navegador. Seleccioná el texto y arrastralo a DictadoXD.', 'info');
  }
  function makeDropTarget(el) {
    DX.dnd.target(el, {
      accept: refs => (refs.some(r => r.kind === 'note' || (r.kind === 'file' && (() => { const f = DX.store.get('files', r.id); return f && (f.type === 'link' || kindOf(f.name, f.mime)); })())) ? 'attach' : null),
      label: op => (abActive() ? '🎧 Agregar al audiolibro' : op === 'web' ? '🔊 Leer este enlace en DictadoXD' : '🔊 Pasar el texto a DictadoXD'),
      files: true, web: true,
      async drop({ op, refs, files, web, event }) {
        try {
          if (op === 'upload') { const f = files.find(x => kindOf(x.name, x.type)); if (!f) { DX.ui.toast('DictadoXD lee PDF, Word (.docx) y TXT.', 'info'); return; } await putText(await textFromBlob(f, f.name), `«${f.name}»`); return; }
          if (op === 'web') { const u = (event.dataTransfer.getData('text/uri-list') || '').split(/\r?\n/).find(s => /^https?:/i.test(s)) || (web && web.url); if (u) await dropURL(u); return; }
          const r = refs.find(x => x.kind === 'note' || x.kind === 'file'); if (r) await dropRef(r);
        } catch (err) { console.error(err); DX.ui.toast(`No pude pasar el texto: ${err.message}`, 'error'); }
      },
    });
    // Texto seleccionado y arrastrado (de otra pestaña, de la vista previa de un Doc, etc.)
    const isText = e => !DX.dnd.current && e.dataTransfer && [...e.dataTransfer.types].includes('text/plain') && ![...e.dataTransfer.types].includes('Files') && ![...e.dataTransfer.types].includes('text/uri-list');
    el.addEventListener('dragover', e => { if (!e.defaultPrevented && isText(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
    el.addEventListener('drop', e => {
      if (e.defaultPrevented || !isText(e)) return;
      const inner = e.composedPath()[0];
      if (inner && inner.id === 'sourceText') return;   // soltar dentro del cuadro de edición: comportamiento normal
      e.preventDefault();
      putText(e.dataTransfer.getData('text/plain'), 'lo que arrastraste');
    });
  }

  /* ---------- 🎧 Audiolibro ----------
     Otra forma de usar DictadoXD: lee PDF, Word o TXT de corrido, con voz natural
     como un solo audio continuo (sin ir palabra por palabra como el dictado).
     Guarda una biblioteca con el punto donde quedaste en cada libro.
     settings.dxAudiobooks = { cur, rate, mode, books: [{ id, name, text, chr }] } */
  const AB = { cfg: null, chunks: [], i: 0, q: 0, utts: [], alive: 0, playing: false, token: 0, els: {} };
  const abCfg = () => AB.cfg || (AB.cfg = Object.assign({ cur: null, rate: 0.8, mode: 'dictado', books: [] }, DX.store.setting('dxAudiobooks', null) || {}));
  const abSave = () => DX.store.setSetting('dxAudiobooks', abCfg()).catch(err => console.error('[Audiolibro] no se pudo guardar', err));
  const abSaveSoon = DX.util.debounce(abSave, 1200);
  /* Velocidades: muchas opciones lentas y pocas rápidas (la voz del navegador ya lee bastante rápido en 1×) */
  const AB_RATES = [[0.4, '🐢 Muy, muy lenta'], [0.5, '🐢 Muy lenta'], [0.6, 'Lenta'], [0.7, 'Un poco lenta'], [0.8, 'Tranquila'], [0.9, 'Normal'], [1.05, 'Un poco rápida'], [1.2, '🐇 Rápida']];
  const abBook = () => abCfg().books.find(b => b.id === abCfg().cur) || null;

  function abVoice() {
    const sel = $('voiceSelect'); if (!sel || sel.value === '' || !('speechSynthesis' in window)) return null;
    const vs = speechSynthesis.getVoices().slice().sort((a, b) => a.lang.localeCompare(b.lang) || a.name.localeCompare(b.name));
    return vs[Number(sel.value)] || null;
  }
  /** Parte el texto en tramos largos (párrafos). Las voces del equipo leen tramos grandes sin cortes;
      las voces «en línea» (Google) se cortan con textos largos, así que para ellas los tramos son más cortos.
      Los tramos se encolan uno detrás del otro: suena como UN solo audio continuo. */
  function abChunks(text) {
    const v = abVoice(), MAX = v && v.localService === false ? 260 : 1400;
    const out = []; let off = 0;
    String(text || '').replace(/\r/g, '').split('\n').forEach(line => {
      const start = off; off += line.length + 1;
      const t = line.replace(/\s+/g, ' ').trim(); if (!t) return;
      const sents = t.match(/[^.!?…]*[.!?…]+["'»”)\]]*\s*|[^.!?…]+$/g) || [t];
      let buf = '', first = true;
      const push = s => { out.push({ t: s.trim(), p: first, o: start }); first = false; };
      const flush = () => { if (buf.trim()) push(buf); buf = ''; };
      for (let s of sents) {
        while (s.length > MAX) {   // oración larguísima: se corta en una coma o un espacio
          flush();
          let cut = Math.max(s.lastIndexOf(', ', MAX), s.lastIndexOf('; ', MAX));
          if (cut < MAX * 0.4) cut = s.lastIndexOf(' ', MAX); if (cut < 1) cut = MAX;
          push(s.slice(0, cut + 1)); s = s.slice(cut + 1);
        }
        if (buf && buf.length + s.length > MAX) flush();
        buf += s;
      }
      flush();
    });
    return out;
  }
  const fmtMin = s => (s < 60 ? 'menos de 1 min' : s < 3600 ? `${Math.round(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`);
  const abTotal = () => (AB.cumC && AB.cumC[AB.chunks.length]) || 1;
  const abDone = () => (AB.cumC ? AB.cumC[AB.i] : 0) + (AB.wc || 0);
  const wordsIn = s => (s.match(/\S+/g) || []).length;

  /* ---- Subrayado palabra por palabra ----
     Lo ya leído queda subrayado en amarillo. El tramo que suena se parte en palabras
     y se van marcando a medida que la voz las dice (eventos «boundary»). Las voces que
     no avisan cada palabra (p. ej. las de Google) se siguen con una estimación por tiempo. */
  function abSpanOf(k) { return AB.els.text && AB.els.text.querySelector(`.ab-s[data-i="${k}"]`); }
  /** Marca como leídos los tramos anteriores a `i` y deja sin marcar los siguientes. */
  function abMarkRead() {
    AB.els.text.querySelectorAll('.ab-s').forEach(s => {
      const k = Number(s.dataset.i);
      s.classList.toggle('read', k < AB.i);
      if (k !== AB.wk && s.querySelector('.w')) s.textContent = `${AB.chunks[k].t} `;   // vuelve a texto simple
    });
  }
  /** Parte el tramo k en palabras para poder ir marcándolas. */
  function abSplitWords(k) {
    const s = abSpanOf(k); AB.wk = k; AB.wc = 0; AB.wn = 0; AB.words = [];
    if (!s) return;
    s.classList.remove('read'); s.textContent = '';
    const text = AB.chunks[k].t, re = /\S+/g; let m, last = 0;
    while ((m = re.exec(text))) {
      if (m.index > last) s.append(text.slice(last, m.index));
      const w = document.createElement('span'); w.className = 'w'; w.textContent = m[0];
      s.append(w); AB.words.push({ el: w, o: m.index, e: m.index + m[0].length });
      last = m.index + m[0].length;
    }
    s.append(`${text.slice(last)} `);
  }
  /** Marca hasta la palabra que empieza en (o contiene) la letra `ch` del tramo actual. */
  function abWordTo(ch) {
    const W = AB.words || []; let n = AB.wn;
    while (n < W.length && W[n].o <= ch) { W[n].el.classList.add('read'); n++; }
    if (n === AB.wn) return;
    AB.wn = n; AB.wc = W[n - 1].e;
    const cur = W[n - 1].el;
    W.forEach(x => x.el.classList.remove('now')); cur.classList.add('now');
    abPaintProgress();
    // la hoja sigue a la palabra
    const bx = AB.els.paper.getBoundingClientRect(), r = cur.getBoundingClientRect();
    if (r.top < bx.top + 30 || r.bottom > bx.bottom - 30) AB.els.paper.scrollTo({ top: AB.els.paper.scrollTop + (r.top - bx.top) - bx.height * 0.3, behavior: 'smooth' });
  }
  function abPaintProgress() {
    const E = AB.els, n = AB.chunks.length;
    if (!n) return;
    const done = abDone(), pct = Math.min(100, (done / abTotal()) * 100);
    const wDone = (AB.cumW ? AB.cumW[AB.i] : 0) + (AB.wn || 0), wTot = AB.cumW ? AB.cumW[n] : 0;
    E.bar.style.width = `${pct}%`;
    E.info.textContent = `${Math.floor(pct)} % · palabra ${Math.min(wDone, wTot).toLocaleString('es-AR')} de ${wTot.toLocaleString('es-AR')} · faltan ~${fmtMin((abTotal() - done) / (14.5 * abCfg().rate))}`;
    const chip = E.shelf.querySelector('.ab-book.on .ab-bp'); if (chip) chip.textContent = `${Math.floor(pct)} %`;
  }

  function abPaint(scroll) {
    const E = AB.els, b = abBook(), n = AB.chunks.length;
    const pct = n ? Math.floor((abDone() / abTotal()) * 100) : 0;
    E.play.innerHTML = AB.playing ? '<b>❚❚</b><span>Pausar</span>' : `<b>▶</b><span>${b && AB.i > 0 ? 'Seguir' : 'Escuchar'}</span>`;
    E.play.classList.toggle('on', AB.playing);
    E.play.disabled = !n; E.prev.disabled = !n; E.next.disabled = !n;
    E.title.textContent = b ? b.name : 'Elegí o agregá un libro';
    if (n) abPaintProgress(); else { E.info.textContent = 'Agregá un PDF, Word o TXT para empezar.'; E.bar.style.width = '0%'; }
    E.empty.hidden = !!abCfg().books.length;
    const prev = E.text.querySelector('.ab-s.on'); if (prev) prev.classList.remove('on');
    const cur = E.text.querySelector(`.ab-s[data-i="${AB.i}"]`);
    if (cur) {
      cur.classList.add('on');
      if (scroll) {
        const bx = E.paper.getBoundingClientRect(), r = cur.getBoundingClientRect(), y = r.top - bx.top;
        if (y < 0 || y > bx.height * 0.6) E.paper.scrollTo({ top: E.paper.scrollTop + y - bx.height * 0.2, behavior: 'smooth' });
      }
    }
    E.shelf.querySelectorAll('.ab-book').forEach(x => {
      const on = x.dataset.id === abCfg().cur; x.classList.toggle('on', on);
      if (on && n) x.querySelector('.ab-bp').textContent = `${pct} %`;
    });
  }
  function abRenderText() {
    const E = AB.els; E.text.textContent = '';
    if (!AB.chunks.length) { E.text.append(Object.assign(document.createElement('p'), { className: 'ab-empty-t', textContent: 'Acá vas a ver el texto del libro mientras lo escuchás. Tocá cualquier párrafo para seguir desde ahí.' })); return; }
    let p = null;
    AB.chunks.forEach((c, i) => {
      if (c.p || !p) { p = document.createElement('p'); E.text.append(p); }
      const s = document.createElement('span'); s.className = 'ab-s'; s.dataset.i = i; s.textContent = `${c.t} `;
      p.append(s);
    });
  }
  function abRenderShelf() {
    const E = AB.els, cfg = abCfg(); E.shelf.textContent = '';
    for (const b of cfg.books) {
      const chip = document.createElement('div'); chip.className = 'ab-book'; chip.dataset.id = b.id; chip.title = `Escuchar «${b.name}»`;
      chip.innerHTML = '<span class="ab-bi">📘</span><span class="ab-bn"></span><span class="ab-bp"></span><button type="button" class="ab-bx" title="Sacar de mis libros">×</button>';
      chip.querySelector('.ab-bn').textContent = b.name;
      chip.querySelector('.ab-bp').textContent = `${Math.round(((b.chr || 0) / (b.text.length || 1)) * 100)} %`;
      chip.addEventListener('click', e => {
        if (e.target.closest('.ab-bx')) {
          DX.ui.confirm({ title: 'Sacar libro', icon: '🎧', okLabel: 'Sacar', message: `¿Sacar «${b.name}» de tus libros del audiolibro? El archivo original no se borra.` }).then(ok => {
            if (!ok) return; if (cfg.cur === b.id) { abPause(); cfg.cur = null; }
            cfg.books = cfg.books.filter(x => x.id !== b.id); abSave(); abLoad();
          });
          return;
        }
        abOpen(b.id);
      });
      E.shelf.append(chip);
    }
  }
  /** Guarda por dónde vas (en letras, así no depende de cómo se partió el texto). */
  function abMark() { const b = abBook(); if (b && AB.chunks[AB.i]) { b.chr = AB.chunks[AB.i].o; abSaveSoon(); } }
  function abLoad() {
    const b = abBook();
    AB.chunks = b ? abChunks(b.text) : [];
    AB.i = 0;
    if (b && b.chr) { const k = AB.chunks.findIndex(c => c.o >= b.chr); AB.i = k < 0 ? 0 : (AB.chunks[k].o > b.chr && k > 0 ? k - 1 : k); }
    // Letras y palabras acumuladas hasta cada tramo (para el % y «palabra X de Y»)
    AB.cumC = [0]; AB.cumW = [0];
    AB.chunks.forEach((c, k) => { AB.cumC.push(AB.cumC[k] + c.t.length); AB.cumW.push(AB.cumW[k] + wordsIn(c.t)); });
    AB.wk = -1; AB.wc = 0; AB.wn = 0; AB.words = []; AB.resume = 0;
    abRenderShelf(); abRenderText(); abMarkRead(); abPaint(true);
  }
  function abOpen(id) { if (abCfg().cur === id) return; abPause(); abCfg().cur = id; abSave(); abLoad(); }
  function abSetMode(mode) {
    abCfg().mode = mode; abSaveSoon();
    shadow.querySelector('.dx-root').classList.toggle('ab-mode', mode === 'audiolibro');
    shadow.querySelectorAll('.dx-modes button').forEach(x => { const on = x.dataset.mode === mode; x.classList.toggle('on', on); x.setAttribute('aria-selected', String(on)); });
    if (mode !== 'audiolibro') abPause();
  }
  /** Agrega un libro y lo deja listo para escuchar. */
  function abAdd(name, text) {
    text = String(text || '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
    if (!text) { DX.ui.toast(`No encontré texto en «${name}» (si es un escaneo o fotos, no tiene texto que se pueda leer).`, 'error'); return; }
    const cfg = abCfg();
    let b = cfg.books.find(x => x.name === name && x.text === text);
    if (!b) { b = { id: DX.util.uid('book'), name, text, chr: 0 }; cfg.books.unshift(b); }
    abPause(); cfg.cur = b.id; abSave(); abSetMode('audiolibro'); abLoad();
    DX.ui.toast(`🎧 «${name}» está listo para escuchar (${text.split(/\s+/).length} palabras).`, 'ok');
  }

  /* Lectura: los tramos se encolan de a dos en la voz del navegador, así entre uno y
     otro no hay silencio y se escucha como un único audio de corrido. */
  function abUtt(k, tok, off = 0) {
    const u = new SpeechSynthesisUtterance(AB.chunks[k].t.slice(off));
    const v = abVoice(); if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'es-ES';
    u.rate = abCfg().rate;
    u.onstart = () => {
      if (tok !== AB.token) return;
      AB.i = k; AB.alive = Date.now();
      if (AB.wk !== k) abSplitWords(k);
      abMarkRead();
      AB.boundary = false; AB.t0 = Date.now(); AB.off = off;
      if (off) abWordTo(off - 1);   // al retomar, lo anterior del párrafo ya está leído
      abMark(); abPaint(true);
    };
    u.onboundary = e => {
      if (tok !== AB.token || (e.name && e.name !== 'word')) return;
      AB.boundary = true; AB.alive = Date.now();
      abWordTo(off + e.charIndex);
    };
    u.onend = () => {
      if (tok !== AB.token || !AB.playing) return;
      AB.alive = Date.now();
      if (AB.wk === k) abWordTo(Infinity);   // el párrafo terminó: todo subrayado
      if (k >= AB.chunks.length - 1) { abFinish(); return; }
      abEnqueue(tok);
    };
    u.onerror = e => {
      if (tok !== AB.token) return;
      if (e.error === 'interrupted' || e.error === 'canceled') { AB.playing = false; abPaint(); return; }   // empezó otra lectura
      if (k >= AB.chunks.length - 1) abFinish(); else abEnqueue(tok);
    };
    return u;
  }
  function abEnqueue(tok, off = 0) {
    if (AB.q >= AB.chunks.length) return;
    const u = abUtt(AB.q++, tok, off);
    AB.utts.push(u); if (AB.utts.length > 6) AB.utts.shift();   // Chrome pierde los eventos si la frase no queda guardada
    speechSynthesis.speak(u);
  }
  function abFinish() {
    AB.playing = false; AB.token++;
    const b = abBook(); if (b) { b.chr = 0; abSave(); }
    // Queda todo subrayado (100 %) hasta que vuelvas a darle ▶, que arranca de nuevo
    AB.i = AB.chunks.length - 1; AB.wn = (AB.words || []).length; AB.wc = AB.chunks[AB.i] ? AB.chunks[AB.i].t.length : 0;
    AB.finished = true;
    abPaint(); DX.ui.toast('🎉 ¡Terminaste el libro!', 'ok');
  }
  /** Empieza a leer en el tramo i (desde la letra `off` de ese tramo). */
  function abStartAt(i, off = 0) {
    const tok = ++AB.token;
    speechSynthesis.cancel();
    AB.i = Math.max(0, Math.min(AB.chunks.length - 1, i)); AB.q = AB.i; AB.utts = []; AB.alive = Date.now();
    if (!off) { AB.wk = -1; AB.wc = 0; AB.wn = 0; AB.words = []; }
    AB.resume = 0;
    abMarkRead(); abMark(); abPaint(true);
    // Chrome a veces ignora un speak() pegado a un cancel(): se espera un instante
    setTimeout(() => { if (tok !== AB.token || !AB.playing) return; abEnqueue(tok, off); abEnqueue(tok); }, 60);
  }
  function abPlay() {
    if (!AB.chunks.length) return;
    if (!('speechSynthesis' in window)) { DX.ui.toast('Este navegador no puede leer en voz alta.', 'error'); return; }
    const play = $('play'); if (play && /Pausar/.test(play.textContent)) play.click();   // frena el dictado
    AB.playing = true;
    if (AB.finished) { AB.finished = false; abStartAt(0); return; }
    abStartAt(AB.i, AB.wk === AB.i ? AB.resume : 0);
  }
  function abPause() {
    if (!AB.playing) return;
    AB.playing = false; AB.token++;
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    // Al retomar sigue desde la palabra donde quedó (no desde el principio del párrafo)
    const W = AB.words || []; AB.resume = AB.wk === AB.i && AB.wn > 0 && W[AB.wn - 1] ? W[AB.wn - 1].o : 0;
    if (AB.resume) { AB.wn = Math.max(0, AB.wn - 1); W.slice(AB.wn).forEach(x => x.el.classList.remove('read', 'now')); AB.wc = AB.resume; }
    abMark(); abSave();
    if (AB.els.play) abPaint();
  }
  function abJump(i) {
    if (!AB.chunks.length) return;
    AB.finished = false;
    if (AB.playing) abStartAt(i);
    else { AB.i = Math.max(0, Math.min(AB.chunks.length - 1, i)); AB.wk = -1; AB.wc = 0; AB.wn = 0; AB.words = []; AB.resume = 0; abMarkRead(); abMark(); abPaint(true); }
  }
  // Voces que no avisan cada palabra: se avanza el subrayado según el tiempo que lleva hablando.
  setInterval(() => {
    if (!AB.playing || AB.boundary || AB.wk !== AB.i || !AB.t0) return;
    const el = (Date.now() - AB.t0) / 1000;
    if (el < 0.4) return;
    const est = (AB.off || 0) + el * 14.5 * abCfg().rate;
    abWordTo(Math.min(est, AB.chunks[AB.i].t.length - 1));
  }, 180);
  // Si la voz del navegador se queda trabada (pasa con las voces en línea), se retoma sola.
  setInterval(() => {
    if (!AB.playing || !('speechSynthesis' in window)) return;
    if (speechSynthesis.speaking || speechSynthesis.pending) { AB.alive = Date.now(); return; }
    if (Date.now() - AB.alive > 5000) abStartAt(AB.i);
  }, 2500);

  function setupAudiobook() {
    const left = shadow.querySelector('.left-stack');
    if (!left || shadow.querySelector('.ab-panel')) return;
    // Selector de modo: arriba de la columna izquierda
    const tabs = document.createElement('div');
    tabs.className = 'dx-modes'; tabs.setAttribute('role', 'tablist');
    tabs.innerHTML = '<button type="button" role="tab" data-mode="dictado"><b>✎</b><span>Dictado<small>palabra por palabra</small></span></button>'
      + '<button type="button" role="tab" data-mode="audiolibro"><b>🎧</b><span>Audiolibro<small>escuchar de corrido</small></span></button>';
    left.prepend(tabs);
    tabs.addEventListener('click', e => { const b = e.target.closest('button[data-mode]'); if (b) abSetMode(b.dataset.mode); });

    const panel = document.createElement('section');
    panel.className = 'panel ab-panel';
    panel.innerHTML = `<h2>𖦹.✧˚Audiolibro˚₊۶ৎ˙⋆</h2>
<div class="ab-lib">
  <div class="ab-lib-h"><span>📚 Mis libros</span><button id="abOpenFile" class="ab-add" type="button">＋ Agregar PDF, Word o TXT</button></div>
  <div class="ab-shelf" aria-label="Mis libros"></div>
  <div class="ab-empty" id="abEmpty">Todavía no hay libros. Tocá <b>＋ Agregar</b> o arrastrá un archivo a esta ventana.</div>
  <button class="ab-link" id="abFromDictado" type="button">✎ Escuchar el texto que tengo en el dictado</button>
  <input id="abFile" type="file" multiple hidden accept=".pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain">
</div>
<div class="ab-player">
  <div class="ab-now"><b id="abTitle"></b><span id="abInfo"></span></div>
  <div class="ab-prog" id="abProg" title="Tocá para saltar a esa parte"><div id="abBar"></div></div>
  <div class="ab-controls">
    <span></span>
    <div class="ab-mid">
      <button id="abPrev" class="ab-ctl" type="button" title="Párrafo anterior">⏮</button>
      <button id="abPlay" class="ab-play" type="button"></button>
      <button id="abNext" class="ab-ctl" type="button" title="Párrafo siguiente">⏭</button>
    </div>
    <label class="ab-rate" title="Velocidad de lectura">Velocidad <select id="abRate">${AB_RATES.map(([r, l]) => `<option value="${r}">${l}</option>`).join('')}</select></label>
  </div>
</div>
<div class="current ab-paper"><div class="hint ab-hint"><span id="abHintT">TU LIBRO · TOCÁ UN PÁRRAFO PARA SEGUIR DESDE AHÍ</span><button id="abEdit" class="ab-editbtn" type="button" title="Corregir o cambiar el texto del libro">✎ Editar texto</button></div><div class="ab-text" id="abText"></div><textarea id="abEditor" class="ab-editor" hidden spellcheck="true" aria-label="Texto del libro"></textarea></div>`;
    left.append(panel);

    const E = AB.els = { play: $('abPlay'), prev: $('abPrev'), next: $('abNext'), title: $('abTitle'), info: $('abInfo'), bar: $('abBar'), text: $('abText'), paper: panel.querySelector('.ab-paper'), shelf: panel.querySelector('.ab-shelf'), empty: $('abEmpty') };
    E.play.addEventListener('click', () => (AB.playing ? abPause() : abPlay()));
    E.prev.addEventListener('click', () => abJump(AB.i - 1));
    E.next.addEventListener('click', () => abJump(AB.i + 1));
    E.text.addEventListener('click', e => { const s = e.target.closest('.ab-s'); if (s) abJump(Number(s.dataset.i)); });
    /* ✎ Editar el texto del libro acá mismo (como en el reproductor del dictado).
       Se guarda solo mientras escribís; al cerrar, el libro sigue desde el mismo lugar. */
    const editBtn = $('abEdit'), editor = $('abEditor'), hintT = $('abHintT');
    let editOrig = '';
    const editSave = DX.util.debounce(() => { const b = abBook(); const v = editor.value.replace(/\r/g, ''); if (b && !editor.hidden && v.trim()) { b.text = v; abSave(); } }, 700);
    function abSetEdit(on) {
      const b = abBook();
      if (on && !b) { DX.ui.toast('Primero elegí o agregá un libro.', 'info'); return; }
      if (on) {
        abPause();
        editor.value = editOrig = b.text;
        editor.hidden = false; E.text.hidden = true;
        editBtn.textContent = '✕ Cerrar edición'; hintT.textContent = 'EDITANDO · LOS CAMBIOS SE GUARDAN SOLOS';
        E.paper.classList.add('editing');
        const at = Math.min(b.chr || 0, editor.value.length);
        editor.focus({ preventScroll: true }); editor.setSelectionRange(at, at);
        // llevar la vista al lugar donde ibas (aprox. por renglones)
        const lines = editor.value.slice(0, at).split('\n').length;
        editor.scrollTop = Math.max(0, (lines - 3) * parseFloat(getComputedStyle(editor).lineHeight || '24'));
        return;
      }
      if (editor.hidden) return;
      const txt = editor.value.replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
      editor.hidden = true; E.text.hidden = false;
      editBtn.textContent = '✎ Editar texto'; hintT.textContent = 'TU LIBRO · TOCÁ UN PÁRRAFO PARA SEGUIR DESDE AHÍ';
      E.paper.classList.remove('editing');
      if (!b) return;
      if (!txt) { b.text = editOrig || b.text; abSave(); DX.ui.toast('El libro quedó vacío: dejé el texto como estaba.', 'info'); abLoad(); return; }
      const changed = txt !== editOrig;
      b.text = txt; b.chr = Math.min(b.chr || 0, txt.length);
      abSave(); abLoad();
      if (changed) DX.ui.toast('✓ Texto del libro actualizado.', 'ok');
    }
    editBtn.addEventListener('click', () => abSetEdit(editor.hidden));
    editor.addEventListener('input', editSave);
    // Si empieza a sonar o cambiás de libro, se cierra la edición (guardando)
    E.play.addEventListener('click', () => { if (!editor.hidden) abSetEdit(false); }, true);
    E.shelf.addEventListener('click', () => { if (!editor.hidden) abSetEdit(false); }, true);
    $('abProg').addEventListener('click', e => {
      const r = e.currentTarget.getBoundingClientRect(), want = ((e.clientX - r.left) / r.width) * abTotal();
      let acc = 0, k = 0; for (; k < AB.chunks.length - 1 && acc + AB.chunks[k].t.length < want; k++) acc += AB.chunks[k].t.length;
      abJump(k);
    });
    const rate = $('abRate');
    // Una velocidad guardada que ya no está en la lista pasa a la opción más parecida
    const near = AB_RATES.reduce((a, [r]) => (Math.abs(r - abCfg().rate) < Math.abs(a - abCfg().rate) ? r : a), 0.8);
    if (near !== abCfg().rate) { abCfg().rate = near; abSaveSoon(); }
    rate.value = String(near);
    // Al cambiarla sigue desde la misma palabra, ya con la velocidad nueva
    rate.addEventListener('change', () => { abCfg().rate = Number(rate.value) || 0.8; abSave(); if (AB.playing) { abPause(); abPlay(); } else abPaint(); });
    // Otra voz elegida: los tramos se rearman (las voces en línea necesitan tramos más cortos)
    const voice = $('voiceSelect'); if (voice) voice.addEventListener('change', () => { if (!abBook()) return; const was = AB.playing; abPause(); abLoad(); if (was) abPlay(); });
    const file = $('abFile');
    $('abOpenFile').addEventListener('click', () => file.click());
    file.addEventListener('change', async () => {
      for (const f of [...file.files]) {
        try { E.info.textContent = `Leyendo «${f.name}»…`; abAdd(f.name.replace(/\.[^.]+$/, ''), await textFromBlob(f, f.name)); }
        catch (err) { console.error(err); DX.ui.toast(`No pude leer «${f.name}»: ${err.message}`, 'error'); }
      }
      file.value = ''; abPaint();
    });
    $('abFromDictado').addEventListener('click', () => {
      const t = $('sourceText').value.trim();
      if (!t) { DX.ui.toast('El dictado no tiene texto todavía.', 'info'); return; }
      abAdd(`Texto del dictado (${new Date().toLocaleDateString('es-AR')})`, t);
    });
    // Si arranca el dictado, el audiolibro se pausa
    const dPlay = $('play'); if (dPlay) dPlay.addEventListener('click', () => { if (AB.playing) abPause(); }, true);
    abLoad();
    abSetMode(abCfg().mode === 'audiolibro' ? 'audiolibro' : 'dictado');
  }
  const abActive = () => !!shadow && shadow.querySelector('.dx-root.ab-mode') !== null;

  /* ---- 📋 Importar consignas (y respuestas) de Pendientes, eligiendo cómo dictarlas ---- */
  function importFromTasks() {
    const h = DX.util.h, UI = DX.ui, S = DX.store;
    const itemsOf = t => (t.lists || []).flatMap(l => (l.items || []).filter(i => String(i.text || '').trim()));
    const tasks = S.all('tasks').filter(t => itemsOf(t).length)
      .sort((a, b) => (a.done - b.done) || String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
    if (!tasks.length) { UI.toast('Ningún pendiente tiene consignas todavía. Agregalas en Pendientes.', 'info'); return; }
    if (!DX.tasksDictation) { UI.toast('No pude leer los pendientes.', 'error'); return; }
    const info = t => { const it = itemsOf(t), n = it.filter(i => String(i.answer || '').trim()).length;
      return `${it.length} ${it.length === 1 ? 'consigna' : 'consignas'} · ${n ? `${n} con respuesta` : 'sin respuestas'}`; };
    const sel = h('select.inp', tasks.map(t => h('option', { value: t.id }, `${t.done ? '✓ ' : ''}${t.title || '(sin título)'} — ${info(t)}`)));
    const prev = h('pre.dx-imp-prev');
    let order = 'all';
    const radios = h('div.dx-imp-ord',
      [['all', '📋 Primero todas las preguntas y después todas las respuestas'], ['pair', '🔁 Cada pregunta con su respuesta abajo']].map(([v, lbl]) =>
        h('label', h('input', { type: 'radio', name: 'dxImpOrd', value: v, checked: v === order, on: { change: () => { order = v; paint(); } } }), ' ', lbl)));
    const cur = () => tasks.find(t => t.id === sel.value) || tasks[0];
    function paint() { const tx = DX.tasksDictation.text(cur(), order); prev.textContent = tx.length > 900 ? tx.slice(0, 900) + '…' : tx; }
    sel.addEventListener('change', paint); paint();
    UI.dialog({ title: 'Importar de Pendientes', icon: '📋', width: 560,
      body: h('div.dx-imp', h('label.fld', h('span', 'Pendiente'), sel), h('div.small', '¿Cómo te lo dicto?'), radios, h('div.small', 'Vista previa'), prev),
      actions: [{ label: 'Cancelar' },
        { label: '🔊 Pasar al dictado', kind: 'primary', run: () => { const t = cur(); putText(DX.tasksDictation.text(t, order), `«${t.title || 'el pendiente'}»`); } }] });
  }
  function addTasksImport() {
    const mk = extra => { const b = document.createElement('button'); b.type = 'button'; b.className = 'subtle dx-imp-btn'; b.textContent = '📋 Importar de Pendientes';
      b.title = 'Traer las consignas de un pendiente (y sus respuestas) para que te las dicte'; if (extra) b.style.cssText = extra;
      b.addEventListener('click', importFromTasks); return b; };
    const rs = $('restart'); if (rs && !rs.parentNode.querySelector('.dx-imp-btn')) rs.after(mk());
    const ib = $('dictadoxImportButton'); if (ib && !ib.parentNode.querySelector('.dx-imp-btn')) ib.after(mk('margin-left:8px'));
  }
  /* ---- Ventana chica pero APAISADA: se ve igual que en pantalla grande, solo que más chiquito ----
     El diseño de una columna (vertical) queda solo para ventanas con forma vertical o muy angostas. */
  const WIDE_W = 1000;   // ancho al que se dibuja el formato de pantalla grande
  function fitScale(root) {
    if (!host || !root) return;
    const W = host.clientWidth, H = host.clientHeight;
    const z = W / WIDE_W;
    const landscape = W >= H * 0.9;
    if (W && H && W < WIDE_W && landscape && z >= 0.45) {
      Object.assign(root.style, { zoom: String(z), width: `${WIDE_W}px`, height: `${H / z}px`, right: 'auto', bottom: 'auto' });
      root.classList.add('dx-scaled');
    } else if (root.classList.contains('dx-scaled')) {
      Object.assign(root.style, { zoom: '', width: '', height: '', right: '', bottom: '' });
      root.classList.remove('dx-scaled');
    }
  }
  let scaleObs = null;
  /** Para otras apps (p. ej. el Asistente): poner un texto en DictadoXD para escucharlo. */
  DX.dictadoxd = {
    /** Pone un texto (preguntando si reemplaza o agrega si ya había otro) y avisa. */
    async put(str, from) { DX.wm.open('dictadoxd'); await new Promise(r => setTimeout(r, 60)); return putText(str, from || 'ahí'); },
    setText(str) {
      DX.wm.open('dictadoxd');
      const text = $('sourceText'); if (!text) return false;
      text.value = String(str || ''); fire(text, 'input');
      return true;
    },
  };

  DX.apps.register({
    id: 'dictadoxd', title: 'DictadoXD', icon: DX.appIcons.dictadoxd, accent: '#8fc84e',
    description: 'Dictado de voz con velocidad regulable',
    size: { w: 1060, h: 780 }, minSize: { w: 380, h: 300 },
    create(ctx) {
      const first = !host;
      ensureInstance();
      currentCtx = ctx;
      ctx.body.classList.add('no-pad');
      ctx.body.appendChild(host);
      if (first) {
        DX.mountDictadoXD(shadow, { isActive: () => !!currentCtx && currentCtx.isActive() });
        try { addRateMirror(); } catch (err) { console.error('[DictadoXD] velocidad compacta', err); }
        try { followActiveWord(); } catch (err) { console.error('[DictadoXD] seguimiento', err); }
        try { restoreAndAutosave(); } catch (err) { console.error('[DictadoXD] guardado', err); }
        try { setupAudiobook(); } catch (err) { console.error('[DictadoXD] audiolibro', err); }
        try { addTasksImport(); } catch (err) { console.error('[DictadoXD] importar pendientes', err); }
      }
      const root = shadow.querySelector('.dx-root');
      try { makeDropTarget(ctx.body); } catch (err) { console.error('[DictadoXD] soltar', err); }
      try { if (!scaleObs) scaleObs = new ResizeObserver(() => fitScale(shadow.querySelector('.dx-root'))); scaleObs.disconnect(); scaleObs.observe(host); fitScale(root); } catch (err) { console.error('[DictadoXD] escala', err); }
      return {
        onFit(on) { root.classList.toggle('fit', on); },
        onClose() {
          // Pausa la lectura (misma acción que el botón original) y guarda la instancia.
          const play = shadow.getElementById('play');
          if (play && /Pausar/.test(play.textContent)) play.click();
          abPause();
          host.remove();
          currentCtx = null;
        },
      };
    },
  });
})();
