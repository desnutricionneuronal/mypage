/* =====================================================================
   My Spacebook · Flashcards
   Arma tarjetas de estudio con lo que ya está subido en el Spacebook:
   notas, PDF, Word (.docx), TXT y los textos de los cuadernos de una
   materia o carpeta (y sus subcarpetas).
   Cómo se arman (sin IA, con reglas, usando el «cerebro» DX.brain):
     - Definiciones: «X es/son/fue… Y» → ¿Qué es X? / Y
     - «Se denomina X a Y» → ¿Cómo se llama Y? / X
     - Glosario: «Término: explicación» → ¿Qué es Término?
     - Fechas: oraciones con una fecha → completar la fecha
     - Ideas clave: oraciones centrales (resumen) → completar la palabra clave
   Siempre se pueden revisar y editar antes de guardar, y después también.
   Estudio con repaso espaciado (cajas de Leitner): lo que no sabés vuelve
   antes; lo que sabés, cada vez más espaciado.
   Los mazos se guardan en este dispositivo (ajuste 'flash.decks', que
   entra en la copia de seguridad).
   ===================================================================== */
(function () {
  'use strict';
  const DX = window.DX, U = DX.util, h = U.h, S = DX.store, D = DX.data, UI = DX.ui;
  if (!DX.study) return;
  const ST = DX.study;
  const DAY = 86400000;
  const BOX_DAYS = [0, 1, 3, 7, 14, 30];   // cada cuánto vuelve una tarjeta según su caja

  /* ---------------- Mazos ---------------- */
  const decks = () => (S.setting('flash.decks', []) || []).filter(d => d && d.id && Array.isArray(d.cards));
  const saveDecks = list => S.setSetting('flash.decks', list);
  const getDeck = id => decks().find(d => d.id === id) || null;
  const putDeck = async deck => { const l = decks(); const i = l.findIndex(d => d.id === deck.id); deck.updatedAt = Date.now(); if (i >= 0) l[i] = deck; else l.unshift(deck); await saveDecks(l); return deck; };
  const removeDeck = async id => saveDecks(decks().filter(d => d.id !== id));
  const isDue = (c, t = Date.now()) => !c.due || c.due <= t;
  const dueOf = deck => deck.cards.filter(c => isDue(c));
  const folderColorOf = id => { const f = id ? S.get('folders', id) : null; return f ? D.folderColor(f) : '#7fb8e8'; };

  /* ---------------- Fuentes (lo subido en una carpeta) ---------------- */
  const DOC_EXT = /\.(pdf|docx|txt|md)$/i;
  const extKind = name => { const m = String(name || '').toLowerCase().match(/\.(pdf|docx|txt|md)$/); return m ? (m[1] === 'md' ? 'txt' : m[1]) : null; };
  /** Todo lo que se puede leer dentro de una carpeta (null = todo el Spacebook). */
  function sourcesIn(folderId) {
    const inSet = folderId ? D.descendantIds(folderId) : null;
    const inside = o => !inSet || inSet.has(o.folderId) || (o.linkFolderIds || []).some(x => inSet.has(x));
    const out = [];
    for (const n of S.all('notes')) if (inside(n)) out.push({ key: `note:${n.id}`, kind: 'note', id: n.id, name: n.title || 'Nota sin título', ic: '📝' });
    for (const f of S.all('files')) if (f.type === 'file' && DOC_EXT.test(f.name || '') && inside(f)) { const k = extKind(f.name); out.push({ key: `file:${f.id}`, kind: k, id: f.id, name: f.name, ic: k === 'pdf' ? '📕' : k === 'docx' ? '📘' : '📄' }); }
    const NB = DX.notebook;
    if (NB) for (const nb of NB.list()) { const fid = NB.folderOf(nb); if (!inSet || inSet.has(fid)) out.push({ key: `nb:${nb.id}`, kind: 'notebook', id: nb.id, name: nb.name, ic: nb.icon || '📓' }); }
    return out;
  }
  /** Texto de una fuente. PDF y Word usan los lectores del asistente (necesitan internet la primera vez). */
  async function textOf(src) {
    if (src.kind === 'note') {
      const n = S.get('notes', src.id); if (!n) return '';
      // Cada párrafo / título / renglón en su propia línea (si no, las oraciones quedan pegadas)
      const html = String(n.html || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|h[1-6]|tr|blockquote|pre)>/gi, '\n');
      const txt = (new DOMParser().parseFromString(html, 'text/html').body.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
      return `${n.title ? n.title + '\n\n' : ''}${txt}`;
    }
    if (src.kind === 'notebook') {
      const nb = S.get('notebooks', src.id); if (!nb) return '';
      const parts = [];
      for (const pid of nb.pageIds || []) { const p = S.get('pages', pid); if (!p) continue; if (p.title) parts.push(p.title + '.'); for (const it of p.items || []) if (it && it.type === 'text' && it.text) parts.push(String(it.text)); }
      return parts.join('\n');
    }
    const blob = await S.getBlob(src.id); if (!blob) return '';
    if (src.kind === 'txt') return blob.text();
    const A = DX.assistant; if (!A) throw new Error('No está el lector de documentos.');
    const bytes = await blob.arrayBuffer();
    if (src.kind === 'pdf') return A.pdfToText((await A.readPdf(bytes)).lines);
    if (src.kind === 'docx') return A.readDocx(bytes);
    return '';
  }

  /* ---------------- Generador de tarjetas ---------------- */
  const clean = s => String(s || '').replace(/\s+/g, ' ').replace(/^[\s•●▪■◦\-–—*·>\d.)]+(?=[A-Za-zÁÉÍÓÚÑáéíóúñ¿¡«"])/, '').trim();
  const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;
  const endDot = s => (/[.!?…]$/.test(s) ? s : s + '.');
  const noDot = s => s.replace(/[\s.;:,]+$/, '');
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const fold = s => (DX.brain ? DX.brain.fold(s) : String(s).toLowerCase());
  const nWords = s => (String(s).match(/[A-Za-zÁÉÍÓÚÑáéíóúñü0-9]+/g) || []).length;
  const ART = /^(?:el|la|los|las|un|una|unos|unas|lo)\s+/i;
  const BAD_TERM = /^(?:esto|esta|este|eso|esa|ese|ello|él|ella|ellos|ellas|que|quien|cual|donde|cuando|como|también|además|aquí|allí|hay|todo|toda|nada|algo|cada|otro|otra|su|sus|mi|tu|nos|se|no|sí|si|y|o|pero)\b/i;

  function defCard(sent) {
    const s = clean(sent);
    let m = s.match(/^(?:(?:El|La|Los|Las|Un|Una|Lo)\s+)?([A-ZÁÉÍÓÚÑa-záéíóúñü][\wÁÉÍÓÚÑáéíóúñü\s'-]{1,48}?)\s+(es|son|era|eran|fue|fueron|consiste en|consisten en|se define como|se definen como|significa|se refiere a|se refieren a|se conoce como)\s+(.{12,})$/);
    if (m) {
      const term = noDot(m[1]).replace(ART, ''), verb = m[2], rest = noDot(m[3]);
      if (nWords(term) > 5 || nWords(term) < 1 || BAD_TERM.test(term) || nWords(rest) < 3 || nWords(rest) > 60) return null;
      // «fue formulada…», «son producidos…»: voz pasiva, no es una definición
      if (/^(?:es|son|era|eran|fue|fueron)$/.test(verb) && /^(?:muy\s+|más\s+|bien\s+)?[a-záéíóúñ]+(?:ado|ada|ados|adas|ido|ida|idos|idas|ito|ita|cho|cha|esto|esta)\b/i.test(rest)) return null;
      const proper = /^[A-ZÁÉÍÓÚÑ]/.test(m[1]) && !/^(?:El|La|Los|Las|Un|Una|Lo)\s/.test(s) && /^(?:fue|era|fueron|eran)$/.test(verb);
      const plural = /^(?:son|eran|fueron|consisten en|se definen como|se refieren a)$/.test(verb);
      const art = (s.match(/^(El|La|Los|Las|Lo)\s/) || [])[1];
      const subj = art ? `${art.toLowerCase()} ${term}` : term;
      const v = /^se defin|^se refier/.test(verb) ? (plural ? 'son' : 'es') : verb;
      const q = /^(?:consiste|consisten)/.test(verb) ? `¿En qué ${plural ? 'consisten' : 'consiste'} ${subj}?`
        : verb === 'significa' ? `¿Qué significa «${term}»?`
        : verb === 'se conoce como' ? `¿Cómo se conoce ${subj}?`
        : proper ? `¿Quién ${verb} ${term}?`
        : `¿Qué ${v} ${subj}?`;
      return { q: q.replace(/\s+/g, ' '), a: endDot(cap(rest)), type: 'def' };
    }
    m = s.match(/^Se\s+(?:denomina|denominan|llama|llaman|conoce como|define como)\s+(.{2,48}?)\s+(a|al|a la|a los|a las)\s+(.{10,})$/i);
    if (m && nWords(m[1]) <= 6) return { q: `¿Cómo se llama ${m[2].toLowerCase()} ${noDot(m[3])}?`, a: endDot(cap(noDot(m[1]))), type: 'def' };
    return null;
  }
  function glossaryCards(text) {
    const out = [];
    for (const line of String(text).split(/\n+/)) {
      const m = clean(line).match(/^([A-ZÁÉÍÓÚÑa-záéíóúñü][^:]{1,45}):\s+(.{12,})$/);
      if (!m) continue;
      const term = noDot(m[1]).replace(ART, '');
      if (nWords(term) > 5 || BAD_TERM.test(term) || /^(?:ej|ejemplo|nota|fecha|tema|consigna|actividad|pregunta|respuesta|nombre|curso|profesor|profesora|materia|alumno|alumna|página|pag)\b/i.test(term)) continue;
      out.push({ q: `¿Qué es «${term}»?`, a: endDot(cap(noDot(m[2]))), type: 'def' });
    }
    return out;
  }
  function dateCard(sent) {
    const B = DX.brain; if (!B) return null;
    const s = clean(sent); if (nWords(s) < 6 || nWords(s) > 40) return null;
    const ds = B.dates(s); if (!ds.length) return null;
    const d = ds.sort((a, b) => b.length - a.length)[0];
    const re = new RegExp(`(?:en\\s+(?:el\\s+)?(?:año\\s+)?)?${esc(d)}`, 'i');
    if (!re.test(s)) return null;
    const blank = s.replace(re, m => (/^en\s/i.test(m) ? 'en ______' : '______'));
    if (blank === s) return null;
    return { q: `¿Cuándo? Completá: «${noDot(blank)}»`, a: d, type: 'date' };
  }
  const FILLER = /^(?:partir|través|embargo|mismo|misma|mismos|mismas|manera|forma|formas|parte|partes|tipo|tipos|ejemplo|ejemplos|mediante|durante|entre|según|sobre|hacia|desde|cosa|cosas|veces|vez|lugar|caso|casos|modo|hecho|además|también|todos|todas|otros|otras|puede|pueden|tiene|tienen|hace|hacen)$/i;
  function clozeCard(sent, kws, usage) {
    const s = clean(sent); if (nWords(s) < 7 || nWords(s) > 40) return null;
    if (/^[^:]{1,45}:\s/.test(s)) return null;   // renglón de glosario: ya tiene su tarjeta
    for (const k of kws) {
      if (FILLER.test(k.word) || (usage.get(fold(k.word)) || 0) >= 1) continue;
      const re = new RegExp(`(^|[^A-Za-zÁÉÍÓÚÑáéíóúñü])(${esc(k.word)}[a-záéíóúñ]{0,3})(?=$|[^A-Za-zÁÉÍÓÚÑáéíóúñü])`, 'i');
      const m = s.match(re); if (!m) continue;
      const blank = s.replace(re, `$1______`);
      usage.set(fold(k.word), (usage.get(fold(k.word)) || 0) + 1);
      return { q: `Completá: «${noDot(blank)}»`, a: m[2], type: 'cloze' };
    }
    return null;
  }
  /** Tarjetas de un texto. max = cuántas como mucho por documento. */
  function makeCards(text, srcName, max = 30) {
    const B = DX.brain; if (!B || !String(text || '').trim()) return [];
    const sents = B.sentences(text).filter(s => s.nw >= 4 && s.nw <= 60);
    const out = [], seen = new Set(), usedS = new Set();
    const add = (c, i) => { if (!c || out.length >= max) return; const k = fold(c.q).replace(/\W+/g, ''); if (seen.has(k) || !c.a || c.a.length < 2) return; seen.add(k); if (i != null) usedS.add(i); out.push({ ...c, src: srcName }); };
    sents.forEach(s => add(defCard(s.text), s.i));
    glossaryCards(text).forEach(c => add(c));
    sents.forEach(s => { if (!usedS.has(s.i)) add(dateCard(s.text), s.i); });
    const kws = B.keywords(sents, 24).filter(k => k.word.length >= 4 && !FILLER.test(k.word));
    const usage = new Map();
    const summ = B.summarize(sents, Math.min(18, Math.max(4, Math.round(sents.length / 4))));
    // Primero las oraciones centrales (resumen) y después el resto
    const inSumm = new Set(summ.map(s => s.i));
    [...summ, ...sents.filter(s => !inSumm.has(s.i))].forEach(s => { if (!usedS.has(s.i)) add(clozeCard(s.text, kws, usage), s.i); });
    return out;
  }

  /* ---------------- Interfaz ---------------- */
  const folderLabel = f => D.folderPath(f.id).map(x => x.name).join(' › ');
  const folderSelect = sel => h('select.inp', [h('option', { value: '' }, '☁ Todo mi Spacebook'),
    ...D.subjects().map(f => h('option', { value: f.id, selected: f.id === sel }, `📚 ${f.name}`)),
    ...S.all('folders').filter(f => !f.isSubject).sort((a, b) => folderLabel(a).localeCompare(folderLabel(b), 'es')).map(f => h('option', { value: f.id, selected: f.id === sel }, `📁 ${folderLabel(f)}`))]);

  /** Crear un mazo: elegir materia/carpeta → elegir documentos → revisar tarjetas → guardar. */
  function createDialog(folderId = null) {
    return new Promise(resolve => {
      let made = null, dlg = null;
      const where = folderSelect(folderId);
      const list = h('div.fc-srcs');
      const info = h('p.small.fc-info');
      const paintSrcs = () => {
        U.clear(list);
        const srcs = sourcesIn(where.value || null);
        if (!srcs.length) { list.append(h('p.small.fc-empty', 'No hay notas, PDF, Word, TXT ni cuadernos en esta carpeta. Subí tus apuntes al Spacebook y volvé.')); return; }
        for (const s of srcs) list.append(h('label.fc-src', h('input', { type: 'checkbox', checked: true, value: s.key, dataset: { kind: s.kind, id: s.id, name: s.name } }), h('span.fc-src-ic', s.ic), h('span.fc-src-n', s.name)));
        info.textContent = `${U.plural(srcs.length, 'documento', 'documentos')}. Destildá los que no quieras usar.`;
      };
      where.addEventListener('change', paintSrcs);
      paintSrcs();
      const body = h('div.form.fc-create',
        h('label.fld', h('span', '¿De qué materia o carpeta?'), where),
        h('div.fld', h('span', 'Usar estos documentos'), list, info),
        h('p.small.fc-how', 'Armo preguntas con las definiciones («X es…»), los glosarios («Término: …»), las fechas y las ideas clave de tus textos. Después las podés revisar y corregir. Los PDF escaneados (fotos) no tienen texto para leer.'));
      dlg = UI.dialog({ title: 'Flashcards nuevas', icon: '🃏', width: 620, body,
        actions: [{ label: 'Cancelar' }, { label: '✨ Armar flashcards', kind: 'primary', run: async () => {
          const picked = [...list.querySelectorAll('input:checked')].map(i => ({ key: i.value, kind: i.dataset.kind, id: i.dataset.id, name: i.dataset.name }));
          if (!picked.length) { UI.toast('Elegí al menos un documento.', 'info'); return false; }
          const fid = where.value || null;
          const res = await generate(picked);
          if (res === null) return false;
          const deck = await reviewDialog({ name: fid ? `Flashcards de ${D.folderName(fid)}` : 'Mis flashcards', folderId: fid, cards: res.cards, problems: res.problems });
          if (deck) made = deck; else return false;
        } }],
        onClose: () => resolve(made) });
    });
  }
  /** Lee los documentos y arma las tarjetas, con una barrita de progreso. */
  function generate(picked) {
    return new Promise(resolve => {
      const label = h('p', 'Leyendo…'), bar = h('div.fc-bar', h('i'));
      const d = UI.dialog({ title: 'Armando tus flashcards', icon: '🃏', width: 420, body: h('div.fc-progress', label, bar), actions: [] });
      (async () => {
        const cards = [], problems = [];
        for (let i = 0; i < picked.length; i++) {
          const s = picked[i];
          label.textContent = `Leyendo «${s.name}» (${i + 1} de ${picked.length})…`; bar.firstChild.style.width = `${Math.round(i / picked.length * 100)}%`;
          try {
            const text = await textOf(s);
            const got = makeCards(text, s.name, Math.max(8, Math.round(60 / picked.length)));
            if (!got.length) problems.push(`${s.name}: no encontré definiciones, fechas ni ideas clave${String(text || '').trim().length < 40 ? ' (tiene muy poco texto o es un escaneo)' : ''}.`);
            cards.push(...got);
          } catch (err) { problems.push(`${s.name}: ${err.message}`); }
        }
        bar.firstChild.style.width = '100%';
        d.close(); resolve({ cards, problems });
      })();
    });
  }
  /** Revisar las tarjetas generadas antes de guardarlas (se pueden editar o descartar). */
  function reviewDialog({ name, folderId, cards, problems = [], deck = null }) {
    return new Promise(resolve => {
      let saved = null;
      const items = cards.map(c => ({ ...c, keep: true }));
      const nameIn = h('input.inp', { type: 'text', value: deck ? deck.name : name });
      const box = h('div.fc-review');
      const count = h('span.small');
      const paintCount = () => { count.textContent = `${items.filter(x => x.keep).length} de ${items.length} tarjetas elegidas`; };
      const row = it => {
        const q = h('textarea.inp.fc-q', { rows: 2, value: it.q, on: { input: () => { it.q = q.value; } } }); q.value = it.q;
        const a = h('textarea.inp.fc-a', { rows: 2, value: it.a, on: { input: () => { it.a = a.value; } } }); a.value = it.a;
        const chk = h('input', { type: 'checkbox', checked: it.keep, title: 'Usar esta tarjeta', on: { change: () => { it.keep = chk.checked; el.classList.toggle('off', !it.keep); paintCount(); } } });
        const el = h('div.fc-rv', h('div.fc-rv-top', chk, h('span.fc-type', it.type === 'def' ? '📖 Definición' : it.type === 'date' ? '📅 Fecha' : it.type === 'cloze' ? '🧩 Completar' : '✍ Propia'), it.src ? h('span.small.fc-srcname', it.src) : null),
          h('div.fc-rv-qa', h('label', h('small', 'Frente (pregunta)'), q), h('label', h('small', 'Dorso (respuesta)'), a)));
        return el;
      };
      const paint = () => { U.clear(box); items.forEach(it => box.append(row(it))); if (!items.length) box.append(h('p.small.fc-empty', 'No salió ninguna tarjeta automática. Podés escribirlas vos con «＋ Tarjeta».')); paintCount(); };
      paint();
      const addBtn = h('button.btn.sm', { type: 'button', on: { click: () => { const it = { q: '', a: '', type: 'own', keep: true }; items.push(it); const el = row(it); box.append(el); el.querySelector('textarea').focus(); el.scrollIntoView({ block: 'nearest' }); paintCount(); } } }, '＋ Tarjeta');
      const body = h('div.fc-rv-wrap',
        h('label.fld', h('span', 'Nombre del mazo'), nameIn),
        problems.length ? h('details.fc-problems', h('summary', `⚠ ${U.plural(problems.length, 'documento', 'documentos')} con problemas`), h('ul', problems.map(p => h('li.small', p)))) : null,
        h('div.row.fc-rv-bar', count, h('span.grow'), addBtn), box);
      UI.dialog({ title: deck ? `Editar «${deck.name}»` : 'Revisá tus flashcards', icon: '🃏', width: 760, body,
        actions: [{ label: 'Cancelar' }, { label: deck ? 'Guardar cambios' : 'Guardar mazo', kind: 'primary', run: async () => {
          const keep = items.filter(x => x.keep && x.q.trim() && x.a.trim());
          if (!keep.length) { UI.toast('Dejá al menos una tarjeta con pregunta y respuesta.', 'info'); return false; }
          const old = deck ? new Map(deck.cards.map(c => [c.id, c])) : new Map();
          const d = deck ? { ...deck } : { id: U.uid('deck'), folderId: folderId || null, createdAt: Date.now() };
          d.name = nameIn.value.trim() || name || 'Mis flashcards';
          d.cards = keep.map(x => { const prev = x.id && old.get(x.id); return { id: x.id || U.uid('card'), q: x.q.trim(), a: x.a.trim(), type: x.type || 'own', src: x.src || '', box: prev ? prev.box : 0, due: prev ? prev.due : 0, right: prev ? prev.right : 0, wrong: prev ? prev.wrong : 0 }; });
          saved = await putDeck(d);
          UI.toast(`🃏 «${d.name}»: ${U.plural(d.cards.length, 'tarjeta', 'tarjetas')}.`, 'ok');
        } }],
        onClose: () => resolve(saved) });
    });
  }

  /* ---------------- Estudiar ---------------- */
  function studyView(el, deck, opts, back) {
    let queue = opts.ids ? opts.ids.slice() : (opts.all ? deck.cards.slice() : dueOf(deck)).map(c => c.id);
    if (!queue.length) queue = deck.cards.map(c => c.id);
    for (let i = queue.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [queue[i], queue[j]] = [queue[j], queue[i]]; }
    const total = queue.length; let done = 0, flipped = false;
    const tally = { right: 0, mid: 0, wrong: 0 }, missed = new Set();
    U.clear(el);
    const prog = h('span.fc-prog'), bar = h('div.fc-bar.slim', h('i'));
    const card = h('div.fc-card', { tabindex: '0', title: 'Tocá (o barra espaciadora) para dar vuelta' });
    const front = h('div.fc-face.fc-front'), backF = h('div.fc-face.fc-back');
    card.append(h('div.fc-inner', front, backF));
    const grade = h('div.fc-grade', { hidden: true },
      h('button.btn.fc-g0', { type: 'button', on: { click: () => answer(0) } }, h('b', '😕'), ' No la sabía', h('small', '1')),
      h('button.btn.fc-g1', { type: 'button', on: { click: () => answer(1) } }, h('b', '🙂'), ' Más o menos', h('small', '2')),
      h('button.btn.fc-g2', { type: 'button', on: { click: () => answer(2) } }, h('b', '😎'), ' La sabía', h('small', '3')));
    const hint = h('p.small.fc-hint', 'Pensá la respuesta y tocá la tarjeta para darla vuelta.');
    const stage = h('div.fc-stage', card, hint, grade);
    el.append(h('div.st-head', h('button.btn.sm', { type: 'button', on: { click: back } }, '← Mazos'), h('h2', `🃏 ${deck.name}`), h('span.grow'), prog), bar, stage);
    const cur = () => deck.cards.find(c => c.id === queue[0]);
    const flip = () => { if (!queue.length) return; flipped = !flipped; card.classList.toggle('flipped', flipped); grade.hidden = !flipped; hint.hidden = flipped; };
    card.addEventListener('click', flip);
    function show() {
      prog.textContent = `${Math.min(done + 1, total)} / ${total}`; bar.firstChild.style.width = `${Math.round(done / total * 100)}%`;
      const c = cur();
      if (!c) return finish();
      flipped = false; card.classList.remove('flipped'); grade.hidden = true; hint.hidden = false;
      U.clear(front); U.clear(backF);
      front.append(h('small.fc-side', 'Pregunta'), h('div.fc-txt', c.q));
      backF.append(h('small.fc-side', 'Respuesta'), h('div.fc-txt', c.a), c.src ? h('small.fc-from', `De: ${c.src}`) : null);
      card.focus({ preventScroll: true });
    }
    async function answer(g) {
      const c = cur(); if (!c) return;
      if (g === 0) { c.box = 0; c.due = Date.now(); c.wrong = (c.wrong || 0) + 1; tally.wrong++; missed.add(c.id); queue.push(queue.shift()); if (queue.filter(x => x === c.id).length > 1) queue.splice(queue.lastIndexOf(c.id), 1); }
      else {
        c.box = g === 2 ? Math.min(BOX_DAYS.length - 1, (c.box || 0) + 1) : Math.max(1, c.box || 0);
        c.due = Date.now() + BOX_DAYS[c.box] * DAY; c.right = (c.right || 0) + (g === 2 ? 1 : 0);
        if (g === 2) tally.right++; else tally.mid++;
        queue.shift(); done++;
      }
      deck.lastStudied = Date.now();
      await putDeck(deck);
      ST.bump && ST.bump('flashcards');
      show();
    }
    function finish() {
      bar.firstChild.style.width = '100%'; prog.textContent = `${total} / ${total}`;
      U.clear(stage);
      const next = deck.cards.filter(c => c.due && c.due > Date.now()).sort((a, b) => a.due - b.due)[0];
      stage.append(h('div.fc-done', h('div.fc-done-ic', '🎉'), h('h3', '¡Terminaste el repaso!'),
        h('p', `${tally.right} sabías · ${tally.mid} más o menos · ${tally.wrong} para repasar`),
        next ? h('p.small', `La próxima tarjeta vuelve el ${U.fmtDate(U.toISO(new Date(next.due)))}.`) : null,
        h('div.row', missed.size ? h('button.btn.primary', { type: 'button', on: { click: () => studyView(el, deck, { ids: [...missed] }, back) } }, missed.size === 1 ? 'Repasar la que no sabía' : `Repasar las ${missed.size} que no sabía`) : null,
          h('button.btn', { type: 'button', on: { click: () => studyView(el, deck, { all: true }, back) } }, 'Repasar todo otra vez'),
          h('button.btn', { type: 'button', on: { click: back } }, '← Volver a los mazos'))));
    }
    const onKey = e => {
      if (!el.isConnected) { document.removeEventListener('keydown', onKey); return; }
      if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (!stage.contains(card)) return;
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); flip(); }
      else if (flipped && ['1', '2', '3'].includes(e.key)) { e.preventDefault(); answer(Number(e.key) - 1); }
    };
    document.addEventListener('keydown', onKey);
    show();
    return () => document.removeEventListener('keydown', onKey);
  }

  /* ---------------- Sección «Flashcards» ---------------- */
  const FC = (DX.flash = { decks, sourcesIn, makeCards, textOf, createDialog, pending: null,
    /** Abrir Flashcards en el Spacebook, y si se pasa una carpeta, crear un mazo de ahí. */
    openFor(folderId, api) { FC.pending = { folderId: folderId || null }; if (api && api.show) api.show('flashcards'); else ST.open('flashcards'); },
  });
  ST.register({ id: 'flashcards', group: 'general', label: 'Flashcards', icon: '🃏', order: 5, render: (el, api) => {
    let cleanupStudy = null;
    const wrap = h('div.fc-home'); el.append(wrap);
    const paint = () => {
      if (cleanupStudy) { cleanupStudy(); cleanupStudy = null; }
      U.clear(wrap);
      const list = decks();
      wrap.append(h('div.st-head', h('h2', '🃏 Flashcards'), h('span.grow'), h('button.btn.primary', { type: 'button', on: { click: newDeck } }, '＋ Armar con mis archivos')));
      if (!list.length) {
        wrap.append(h('section.st-card.fc-intro', h('h3', 'Tarjetas de estudio con tus apuntes'),
          h('p', 'Elegí una materia o carpeta y armo flashcards con lo que tenés subido ahí: notas, PDF, Word, TXT y los textos de tus cuadernos.'),
          h('p.small', 'Busco definiciones, glosarios, fechas e ideas clave. Antes de guardar las revisás y corregís. Al estudiar, las que no sabés vuelven antes y las que sabés, cada vez más espaciadas.'),
          h('button.btn.primary', { type: 'button', on: { click: newDeck } }, '✨ Armar mis primeras flashcards')));
        return;
      }
      const grid = h('div.fc-decks');
      for (const d of list) {
        const due = dueOf(d).length;
        grid.append(h('section.st-card.fc-deck', { style: { '--fc': folderColorOf(d.folderId) } },
          h('div.fc-deck-top', h('span.fc-deck-ic', '🃏'), h('div.grow', h('b.fc-deck-n', d.name), h('small', `${d.folderId ? D.folderName(d.folderId) + ' · ' : ''}${U.plural(d.cards.length, 'tarjeta', 'tarjetas')}`))),
          h('div.fc-deck-due', due ? `📌 ${U.plural(due, 'tarjeta', 'tarjetas')} para repasar hoy` : '✅ Al día'),
          h('div.row', h('button.btn.primary.sm', { type: 'button', on: { click: () => study(d.id, !due) } }, due ? '▶ Estudiar' : '▶ Repasar todo'),
            h('button.btn.sm', { type: 'button', on: { click: async () => { const cur = getDeck(d.id); if (cur && await reviewDialog({ deck: cur, cards: cur.cards })) paint(); } } }, '✎ Editar'),
            h('button.btn.sm', { type: 'button', title: 'Más opciones', on: { click: e => { const r = e.currentTarget.getBoundingClientRect(); UI.menu(r.left, r.bottom, [
              { icon: '➕', label: 'Agregar más desde mis archivos…', run: () => addMore(d.id) },
              { icon: '↺', label: 'Empezar de cero el progreso', run: async () => { const cur = getDeck(d.id); cur.cards.forEach(c => { c.box = 0; c.due = 0; }); await putDeck(cur); paint(); } },
              '-',
              { icon: '🗑', label: 'Eliminar mazo', danger: true, run: async () => { if (await UI.confirm({ title: 'Eliminar mazo', icon: '🗑', danger: true, okLabel: 'Eliminar', message: `¿Eliminar «${d.name}» y sus ${U.plural(d.cards.length, 'tarjeta', 'tarjetas')}? Tus archivos no se tocan.` })) { await removeDeck(d.id); paint(); } } }]); } } }, '⋯'))));
      }
      wrap.append(grid);
    };
    const study = (id, all) => { const d = getDeck(id); if (!d) return; U.clear(wrap); cleanupStudy = studyView(wrap, d, { all }, paint); };
    async function newDeck(folderId) { const d = await createDialog(typeof folderId === 'string' ? folderId : null); if (d) paint(); }
    async function addMore(id) {
      const d = getDeck(id); if (!d) return;
      const srcs = sourcesIn(d.folderId);
      if (!srcs.length) { UI.toast('No hay documentos en esa carpeta.', 'info'); return; }
      const res = await generate(srcs); if (!res) return;
      const have = new Set(d.cards.map(c => fold(c.q).replace(/\W+/g, '')));
      const fresh = res.cards.filter(c => !have.has(fold(c.q).replace(/\W+/g, '')));
      if (!fresh.length) { UI.toast('No encontré tarjetas nuevas: ya tenés todas.', 'info'); return; }
      if (await reviewDialog({ deck: d, cards: [...d.cards, ...fresh], problems: res.problems })) paint();
    }
    paint();
    if (FC.pending) { const p = FC.pending; FC.pending = null; setTimeout(() => newDeck(p.folderId || ''), 50); }
    return () => { if (cleanupStudy) cleanupStudy(); };
  } });

  /* Tarjeta en el Inicio: cuántas hay para repasar hoy */
  ST.widget({ id: 'flashcards', order: 7, render: api => {
    const list = decks(); if (!list.length) return h('section.st-card', h('h3', '🃏 Flashcards'), h('p.small', 'Armá tarjetas de estudio con los apuntes de una materia.'), h('button.btn.sm', { type: 'button', on: { click: () => FC.openFor(null, api) } }, '✨ Armar flashcards'));
    const due = list.reduce((n, d) => n + dueOf(d).length, 0);
    return h('section.st-card', h('h3', '🃏 Flashcards'), h('p', due ? `${U.plural(due, 'tarjeta', 'tarjetas')} para repasar hoy` : '✅ Estás al día'), h('p.small', `${U.plural(list.length, 'mazo', 'mazos')} · ${U.plural(list.reduce((n, d) => n + d.cards.length, 0), 'tarjeta', 'tarjetas')}`),
      h('button.btn.sm', { type: 'button', on: { click: () => api.show('flashcards') } }, due ? '▶ Estudiar' : 'Ver mazos'));
  } });
})();
