/* =====================================================================
   «Cerebro» del asistente: una pseudo-IA que funciona en este dispositivo,
   sin servicios externos (salvo /rwiki, que consulta Wikipedia).

   - Analiza textos en español: ideas clave, resumen (TextRank), nombres y
     fechas, legibilidad (INFLESZ), estilo y COHERENCIA (conexión entre
     oraciones, conectores, desvíos del tema, repeticiones, oraciones largas).
   - Responde preguntas sobre un texto eligiendo las oraciones más
     relevantes según el tipo de pregunta (quién, cuándo, dónde, por qué…).
   - Genera preguntas de repaso para completar.
   - Consulta Wikipedia en español y responde con la parte del artículo
     que mejor contesta la pregunta.
   ===================================================================== */
(function () {
  'use strict';
  const DX = window.DX || (window.DX = {});

  /* ---------------- Utilidades de texto ---------------- */
  const fold = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const STOP = new Set(('a al algo algun alguna algunas alguno algunos ante antes aquel aquella aquellas aquellos aqui asi aun aunque bajo bien cada casi como con contra cual cuales cualquier cuando de del desde donde dos durante e el ella ellas ello ellos en entre era eran eres es esa esas ese eso esos esta estaba estaban estan estar este esto estos fue fueron fui ha habia habian han has hasta hay he la las le les lo los mas me mi mis mientras mucho muchos muy nada ni no nos nosotros nuestra nuestro o os otra otras otro otros para pero poco por porque pues que quien quienes se sea segun ser si sido siempre sin sino sobre solo son su sus tal tambien tan tanto te tenia tiene tienen todo todos tras tu tus un una uno unos unas usted ustedes y ya yo vos sus suya suyo cuyo cuya donde adonde mediante hacia esto estas misma mismo mismos mismas tanto toda todas cual cuanto puede pueden podia hacer hace hacen hecho cosa vez veces asimismo ademas luego entonces embargo tanto parte dentro ser estar haber tener ir sera seran habra seria serian otro sido siendo cada sea sean etc').split(' '));
  const Q_WORDS = new Set('que quien quienes cuando donde cual cuales cuanto cuanta cuantos cuantas como por porque para explica explicame explicar contame cuentame decime dime defini define definicion significa significado hablame sobre acerca info informacion dato datos saber quiero queria podes puedes podrias'.split(' '));
  const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'setiembre', 'octubre', 'noviembre', 'diciembre'];

  /** Raíz aproximada de una palabra (ya en minúsculas y sin tildes). */
  function stem(w) {
    if (w.length <= 4) return w;
    const SUF = ['amientos', 'imientos', 'amiento', 'imiento', 'aciones', 'iciones', 'uciones', 'idades', 'mente', 'ciones', 'siones', 'cion', 'sion', 'idad', 'ancias', 'encias', 'ancia', 'encia', 'istas', 'ismos', 'ista', 'ismo', 'ables', 'ibles', 'able', 'ible', 'osas', 'osos', 'osa', 'oso', 'ivas', 'ivos', 'iva', 'ivo', 'aron', 'ieron', 'aban', 'ando', 'iendo', 'ados', 'adas', 'idos', 'idas', 'ada', 'ado', 'ida', 'ido', 'ar', 'er', 'ir', 'es', 's', 'a', 'o', 'e'];
    for (const s of SUF) if (w.endsWith(s) && w.length - s.length >= 4) { w = w.slice(0, -s.length); break; }
    return w.slice(0, 6);
  }
  const WORD_RE = /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9]+(?:[-'][A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9]+)*/g;
  const words = s => String(s || '').match(WORD_RE) || [];
  /** Palabras con contenido → raíces. */
  function contentStems(s) {
    const out = [];
    for (const w of words(s)) {
      const f = fold(w);
      if (f.length < 3 && !/^\d+$/.test(f)) continue;
      if (STOP.has(f)) continue;
      out.push(/^\d+$/.test(f) ? f : stem(f));
    }
    return out;
  }
  const syllables = w => { const f = fold(w).replace(/[^a-z]/g, ''); if (!f) return 0; const g = f.match(/[aeiouy]+/g); let n = g ? g.length : 1; for (const v of (g || [])) if (/[aeo][aeo]/.test(v)) n += (v.match(/[aeo](?=[aeo])/g) || []).length; return Math.max(1, n); };

  /* ---------------- Oraciones y párrafos ---------------- */
  const ABBR = /(?:^|\s)(?:sr|sra|srta|dr|dra|lic|ing|prof|etc|ej|pag|pág|cap|art|num|núm|nro|vol|ed|aprox|av|gral|cia|cía|p\.ej|ee\.uu|a\.c|d\.c|s|n)\.$/i;
  const LIST_START = /^\s*(?:\d{1,3}\s*[.)\-–]|[a-zñ]\s*\)|[•●○▪■◦➢►✓*\-–])\s+/i;
  function paragraphs(text) {
    const lines = String(text || '').replace(/\r/g, '').split('\n');
    const paras = []; let cur = '';
    const flush = () => { if (cur.trim()) paras.push(cur.replace(/\s+/g, ' ').trim()); cur = ''; };
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i].trim();
      if (!l) { flush(); continue; }
      if (/^==+.*==+$/.test(l)) { flush(); paras.push({ heading: l.replace(/=/g, '').trim() }); continue; }
      if (cur && (LIST_START.test(l) || /[.!?…:;]["»”')\]]?$/.test(cur.trim()) || (cur.trim().length < 70 && !/[,]$/.test(cur.trim()) && /^[¿¡"«“(]?[A-ZÁÉÍÓÚÑ0-9]/.test(l)))) flush();
      if (cur && /[a-záéíóúñ]-$/.test(cur)) cur = cur.slice(0, -1) + l;   // palabra cortada al final de línea
      else cur += (cur ? ' ' : '') + l;
    }
    flush();
    return paras;
  }
  /** Divide en oraciones: [{text, para, i, section}] */
  function sentences(text) {
    const out = []; let p = 0, section = '';
    for (const para of paragraphs(text)) {
      if (typeof para === 'object') { section = para.heading; continue; }
      let start = 0;
      const re = /([.!?…]+)["»”')\]]*\s+(?=[¿¡"«“(]?[A-ZÁÉÍÓÚÑ0-9])/g; let m;
      while ((m = re.exec(para))) {
        const chunk = para.slice(start, m.index + m[0].length).trim();
        if (m[1] === '.' && ABBR.test(para.slice(Math.max(0, m.index - 8), m.index + 1))) continue;
        if (chunk) out.push({ text: chunk, para: p, section });
        start = m.index + m[0].length;
      }
      const rest = para.slice(start).trim(); if (rest) out.push({ text: rest, para: p, section });
      p++;
    }
    out.forEach((s, i) => { s.i = i; s.stems = contentStems(s.text); s.set = new Set(s.stems); s.nw = words(s.text).length; });
    return out;
  }

  /* ---------------- Ideas clave ---------------- */
  const CONNECT = '(?:de|del|la|las|los|el|da|do|dos|van|von)';
  const PROPER_RE = new RegExp(`[A-ZÁÉÍÓÚÑ][a-záéíóúüñ]+(?:[-][A-ZÁÉÍÓÚÑ][a-záéíóúüñ]+)?(?:\\s+(?:${CONNECT}\\s+){0,2}[A-ZÁÉÍÓÚÑ][a-záéíóúüñ]+)*`, 'g');
  function properNames(sents) {
    const count = new Map();
    for (const s of sents) {
      let m; PROPER_RE.lastIndex = 0;
      while ((m = PROPER_RE.exec(s.text))) {
        let name = m[0].replace(new RegExp(`\\s+${CONNECT}$`, 'i'), '');
        const first = s.text.slice(0, m.index).replace(/[¿¡"«“(\s\d.)\-–•]/g, '') === '';
        const parts = name.split(/\s+/);
        if (first && parts.length === 1) continue;   // primera palabra de la oración: no se sabe si es nombre propio
        if (first && STOP.has(fold(parts[0]))) { name = parts.slice(1).join(' ').replace(new RegExp(`^${CONNECT}\\s+`, 'i'), ''); if (!name || !/^[A-ZÁÉÍÓÚÑ]/.test(name)) continue; }
        if (STOP.has(fold(name)) || Q_WORDS.has(fold(name)) || MONTHS.includes(fold(name))) continue;
        if (name.length < 3) continue;
        const k = fold(name);
        const e = count.get(k) || { name, n: 0 }; e.n++; count.set(k, e);
      }
    }
    return [...count.values()].sort((a, b) => b.n - a.n || b.name.length - a.name.length);
  }
  function keywords(sents, n = 8) {
    const freq = new Map(), surf = new Map();
    for (const s of sents) for (const w of words(s.text)) {
      const f = fold(w); if (f.length < 4 || STOP.has(f) || /^\d+$/.test(f)) continue;
      const st = stem(f); freq.set(st, (freq.get(st) || 0) + 1);
      const m = surf.get(st) || new Map(); const key = w.toLowerCase() === w ? w : w; m.set(key, (m.get(key) || 0) + 1); surf.set(st, m);
    }
    const names = properNames(sents).filter(x => x.n >= 2 || x.name.includes(' ')).slice(0, 6);
    const used = new Set(); const out = [];
    for (const x of names) { if (out.length >= Math.ceil(n / 2)) break; out.push({ word: x.name, n: x.n, proper: true }); contentStems(x.name).forEach(s => used.add(s)); }
    const ranked = [...freq.entries()].filter(([st]) => !used.has(st)).map(([st, c]) => {
      const forms = [...surf.get(st).entries()].sort((a, b) => b[1] - a[1]);
      let word = forms[0][0]; const lower = forms.find(([w]) => w === w.toLowerCase()); if (lower && lower[1] >= forms[0][1] / 2) word = lower[0];
      return { word, n: c, st, score: c * (1 + Math.min(word.length, 12) / 24) };
    }).sort((a, b) => b.score - a.score);
    for (const r of ranked) { if (out.length >= n) break; if (r.n < 2 && out.length >= 3) continue; out.push({ word: r.word, n: r.n }); }
    return out;
  }

  /* ---------------- Resumen (TextRank) ---------------- */
  const simTR = (a, b) => { if (!a.set.size || !b.set.size) return 0; let c = 0; for (const x of a.set) if (b.set.has(x)) c++; return c ? c / (Math.log(a.set.size + 1) + Math.log(b.set.size + 1)) : 0; };
  const cosine = (a, b) => { if (!a.set.size || !b.set.size) return 0; let c = 0; for (const x of a.set) if (b.set.has(x)) c++; return c / Math.sqrt(a.set.size * b.set.size); };
  function rank(sents) {
    const N = sents.length; if (!N) return [];
    const W = sents.map(a => sents.map(b => (a === b ? 0 : simTR(a, b))));
    const out = W.map(r => r.reduce((x, y) => x + y, 0));
    let pr = new Array(N).fill(1 / N);
    for (let it = 0; it < 30; it++) {
      const nx = new Array(N).fill((1 - 0.85) / N);
      for (let j = 0; j < N; j++) { if (!out[j]) continue; for (let i = 0; i < N; i++) if (W[j][i]) nx[i] += 0.85 * pr[j] * W[j][i] / out[j]; }
      pr = nx;
    }
    return pr;
  }
  function summarize(sents, n) {
    const pool = sents.filter(s => s.nw >= 4);
    if (!pool.length) return sents.slice(0, n || 2);
    n = n || Math.max(2, Math.min(7, Math.round(Math.sqrt(pool.length) * 1.1)));
    if (pool.length <= n) return pool;
    const sub = pool.length > 400 ? pool.slice(0, 400) : pool;
    const pr = rank(sub);
    const scored = sub.map((s, k) => {
      let sc = pr[k];
      if (s.i === 0 || (s.para === 0 && k < 2)) sc *= 1.35;
      if (s.nw > 55) sc *= 0.7;
      if (/\?\s*$/.test(s.text)) sc *= 0.75;
      return { s, sc };
    }).sort((a, b) => b.sc - a.sc);
    const pick = [];
    for (const x of scored) { if (pick.length >= n) break; if (pick.some(p => cosine(p, x.s) > 0.55)) continue; pick.push(x.s); }
    return pick.sort((a, b) => a.i - b.i);
  }

  /* ---------------- Fechas y datos ---------------- */
  function dates(text) {
    const out = new Map();
    const re = new RegExp(`\\b(\\d{1,2}\\s+de\\s+(?:${MONTHS.join('|')})(?:\\s+de(?:l)?\\s+\\d{3,4})?|(?:${MONTHS.join('|')})\\s+de(?:l)?\\s+\\d{3,4}|siglo\\s+[IVXLC]+|(?:a[ñn]o\\s+)?\\b(?:1[0-9]{3}|20[0-9]{2})\\b)`, 'gi');
    let m; while ((m = re.exec(text))) { const k = m[1].trim(); out.set(fold(k), k); }
    // Si un año ya está dentro de una fecha completa, no se repite suelto
    const all = [...out.values()];
    return all.filter(d => !(/^\d{4}$/.test(d) && all.some(x => x !== d && x.includes(d)))).slice(0, 10);
  }

  /* ---------------- Coherencia y estilo ---------------- */
  const CONNECTORS = {
    'de suma': /\b(?:ademas|tambien|asimismo|incluso|por otra parte|por otro lado|a su vez|del mismo modo)\b/g,
    'de contraste': /\b(?:sin embargo|pero|no obstante|aunque|en cambio|a pesar de|por el contrario|mientras que|sino)\b/g,
    'de causa': /\b(?:porque|ya que|debido a|puesto que|dado que|a causa de|gracias a|por eso de que)\b/g,
    'de consecuencia': /\b(?:por lo tanto|por eso|por ende|asi que|en consecuencia|por consiguiente|de modo que|por ello|de ahi que|como resultado)\b/g,
    'de tiempo u orden': /\b(?:primero|luego|despues|finalmente|mas tarde|antes|al principio|por ultimo|en primer lugar|en segundo lugar|a continuacion|mientras|entonces)\b/g,
    'de ejemplo o aclaración': /\b(?:por ejemplo|es decir|o sea|en otras palabras|como por ejemplo|tal como)\b/g,
    'de conclusión': /\b(?:en conclusion|en resumen|en sintesis|para concluir|en definitiva|en suma)\b/g,
  };
  const REF_START = /^(?:¿|¡|"|«)?\s*(?:este|esta|estos|estas|esto|ese|esa|esos|esas|eso|dicho|dicha|dichos|dichas|ello|el|ella|ellos|ellas|su|sus|tal|asi|alli|ahi|aquel|aquella|ademas|tambien|sin embargo|pero|por eso|por lo tanto|luego|despues|entonces|finalmente|ademas|asimismo|en cambio|no obstante|por otra parte|a su vez|de esta (?:forma|manera)|por ello|como resultado|en consecuencia|por ejemplo|es decir)\b/;
  function coherence(sents, kws) {
    const res = { score: 0, label: '', connected: 0, pairs: 0, connectors: {}, offTopic: [], longOnes: [], repeats: [], tips: [] };
    if (sents.length < 2) { res.score = 100; res.label = 'no aplica'; return res; }
    const kwStems = new Set(kws.flatMap(k => contentStems(k.word)));
    for (let i = 1; i < sents.length; i++) {
      const a = sents[i - 1], b = sents[i];
      if (a.para !== b.para && b.section !== a.section) continue;
      res.pairs++;
      let shared = 0; for (const x of b.set) if (a.set.has(x)) shared++;
      const near = i >= 2 ? [...b.set].some(x => sents[i - 2].set.has(x)) : false;
      if (shared || near || REF_START.test(fold(b.text))) res.connected++;
    }
    const ft = fold(sents.map(s => s.text).join(' '));
    let totalConn = 0;
    for (const [k, re] of Object.entries(CONNECTORS)) { const n = (ft.match(re) || []).length; if (n) { res.connectors[k] = n; totalConn += n; } }
    // Desvíos: oraciones largas sin ninguna palabra clave ni relación con sus vecinas
    if (sents.length >= 5 && kwStems.size) {
      for (let i = 0; i < sents.length; i++) {
        const s = sents[i]; if (s.nw < 8) continue;
        const hasKw = [...s.set].some(x => kwStems.has(x));
        const nb = [sents[i - 1], sents[i + 1]].filter(Boolean).some(o => [...s.set].some(x => o.set.has(x)));
        if (!hasKw && !nb) res.offTopic.push(s);
      }
    }
    res.longOnes = sents.filter(s => s.nw > 45);
    // Repeticiones muy seguidas
    const seen = new Map();
    for (let i = 0; i < sents.length; i++) {
      const win = [...sents[i].stems, ...(sents[i + 1] ? sents[i + 1].stems : [])];
      const c = new Map(); for (const x of win) if (!/^\d+$/.test(x)) c.set(x, (c.get(x) || 0) + 1);
      for (const [st, n] of c) if (n >= 3 && !seen.has(st)) {
        const w = words(sents[i].text + ' ' + (sents[i + 1] ? sents[i + 1].text : '')).find(x => stem(fold(x)) === st);
        if (w && !kws.slice(0, 2).some(k => contentStems(k.word).includes(st))) seen.set(st, w.toLowerCase());
      }
    }
    res.repeats = [...seen.values()].slice(0, 5);
    const nw = sents.reduce((a, s) => a + s.nw, 0);
    const cohesion = res.pairs ? res.connected / res.pairs : 1;
    const connDensity = Math.min(1, (totalConn / Math.max(1, nw)) * 100 / 2.5);
    const offRatio = res.offTopic.length / sents.length;
    let score = 55 * cohesion + 25 * connDensity + 20 * (1 - Math.min(1, offRatio * 3));
    score -= Math.min(10, res.longOnes.length * 3) + Math.min(6, res.repeats.length * 2);
    res.score = Math.max(0, Math.min(100, Math.round(score)));
    res.label = res.score >= 72 ? 'alta' : res.score >= 48 ? 'media' : 'baja';
    res.cohesion = cohesion; res.totalConn = totalConn;
    if (cohesion < 0.5) res.tips.push('Varias oraciones seguidas no retoman nada de la anterior: uní las ideas repitiendo el tema o usando «esto», «dicho proceso», «por eso»…');
    if (!totalConn && sents.length >= 4) res.tips.push('Casi no hay conectores: probá con «además», «sin embargo», «por lo tanto», «finalmente».');
    else if (!res.connectors['de causa'] && !res.connectors['de consecuencia'] && sents.length >= 6) res.tips.push('No hay conectores de causa o consecuencia («porque», «por lo tanto»): ayudan a explicar el porqué de las cosas.');
    if (res.longOnes.length) res.tips.push(`${res.longOnes.length === 1 ? 'Hay una oración muy larga' : `Hay ${res.longOnes.length} oraciones muy largas`} (más de 45 palabras): conviene cortarla${res.longOnes.length === 1 ? '' : 's'} en dos.`);
    if (res.repeats.length) res.tips.push(`Se repite muy seguido: ${res.repeats.map(w => `«${w}»`).join(', ')}. Podés usar un sinónimo o un pronombre.`);
    if (res.offTopic.length) res.tips.push(`${res.offTopic.length === 1 ? 'Una oración parece' : `${res.offTopic.length} oraciones parecen`} alejarse del tema principal.`);
    return res;
  }
  /** Legibilidad INFLESZ (Szigriszt-Pazos, adaptada al español). */
  function readability(sents) {
    const ws = sents.flatMap(s => words(s.text)).filter(w => /[a-záéíóúñ]/i.test(w));
    if (ws.length < 20) return null;
    const syl = ws.reduce((a, w) => a + syllables(w), 0);
    const v = 206.835 - 62.3 * (syl / ws.length) - ws.length / sents.length;
    const label = v < 40 ? 'muy difícil' : v < 55 ? 'algo difícil' : v < 65 ? 'normal' : v < 80 ? 'bastante fácil' : 'muy fácil';
    return { value: Math.round(v), label };
  }
  function genre(sents, text) {
    const f = fold(text);
    const q = sents.filter(s => /\?\s*$/.test(s.text)).length;
    const imper = (f.match(/\b(?:explica|explique|responde|responda|nombra|nombre|defini|defina|describi|describa|indica|indique|compara|compare|menciona|mencione|completa|complete|investiga|investigue|realiza|realice|lee|lea|subraya|justifica|justifique|enumera|elabora|redacta|analiza)\b/g) || []).length;
    const past = (f.match(/\b\w{3,}(?:aron|ieron|aba|aban)\b/g) || []).length + (f.match(/\b\w{3,}o\b(?=\s+(?:a|en|el|la|que|su|con|de)\b)/g) || []).length * 0.3;
    const def = (f.match(/\b(?:es un|es una|son los|son las|se define|se denomina|se llama|consiste en|se conoce como)\b/g) || []).length;
    const first = (f.match(/\b(?:yo|me|mi|nosotros|creo|pienso|opino|considero)\b/g) || []).length;
    if (q >= Math.max(2, sents.length * 0.3) || imper >= Math.max(3, sents.length * 0.25)) return 'una consigna o cuestionario';
    if (first >= Math.max(3, sents.length * 0.3) && /\b(?:creo|pienso|opino|considero)\b/.test(f)) return 'un texto de opinión';
    if (def >= 2 && def >= past / 4) return 'un texto expositivo (explica o define)';
    if (past >= sents.length * 0.6) return 'un relato o texto histórico (cuenta hechos en pasado)';
    return 'un texto informativo';
  }

  /** Análisis completo de un texto. */
  function analyze(text, opts = {}) {
    const sents = sentences(text);
    const nw = sents.reduce((a, s) => a + s.nw, 0);
    const paras = new Set(sents.map(s => s.para)).size;
    const kws = keywords(sents, 8);
    const summary = summarize(sents, opts.summaryLen);
    const names = properNames(sents).slice(0, 8).map(x => x.name);
    const dts = dates(text);
    const coh = coherence(sents, kws);
    const read = readability(sents);
    const g = genre(sents, text);
    const questions = sents.filter(s => /\?\s*$/.test(s.text)).length;
    const verdict = verdictText({ sents, nw, kws, coh, read, g, names, dts, questions });
    return { sents, words: nw, chars: String(text).length, paragraphs: paras, keywords: kws, summary, names, dates: dts, coherence: coh, readability: read, genre: g, questions, verdict, minutes: { read: Math.max(1, Math.round(nw / 200)), aloud: Math.max(1, Math.round(nw / 130)) }, studyQs: studyQuestions(sents, kws, summary) };
  }
  const listJoin = a => (a.length <= 1 ? a.join('') : `${a.slice(0, -1).join(', ')} y ${a[a.length - 1]}`);
  function verdictText({ sents, nw, kws, coh, read, g, names, dts, questions }) {
    if (!sents.length) return 'No encontré texto para analizar.';
    const out = [];
    const main = kws.slice(0, 3).map(k => `«${k.word}»`);
    out.push(`Parece ${g}${main.length ? ` que gira en torno a ${listJoin(main)}` : ''}.`);
    if (questions >= 2 && g.startsWith('una consigna')) out.push(`Tiene ${questions} preguntas.`);
    if (names.length && dts.length) out.push(`Menciona nombres como ${listJoin(names.slice(0, 3))} y fechas como ${listJoin(dts.slice(0, 2))}.`);
    else if (names.length) out.push(`Aparecen nombres como ${listJoin(names.slice(0, 3))}.`);
    else if (dts.length) out.push(`Aparecen fechas como ${listJoin(dts.slice(0, 2))}.`);
    if (sents.length >= 2) {
      if (coh.label === 'alta') out.push('Las ideas están bien encadenadas: cada oración retoma algo de la anterior y el tema se mantiene.');
      else if (coh.label === 'media') out.push('La coherencia es aceptable, aunque hay saltos entre algunas ideas.');
      else out.push('Cuesta seguir el hilo: varias oraciones no se conectan entre sí.');
    }
    if (read) out.push(`Se lee de forma ${read.label}${nw > 400 ? ` (unos ${Math.max(1, Math.round(nw / 200))} min)` : ''}.`);
    return out.join(' ');
  }

  /* ---------------- Preguntas de repaso (para completar) ---------------- */
  function studyQuestions(sents, kws, summary, max = 5) {
    const out = []; const usedAns = new Set();
    const pool = [...summary, ...sents.filter(s => !summary.includes(s))].filter(s => s.nw >= 6 && s.nw <= 45 && !/\?\s*$/.test(s.text));
    const kwList = kws.map(k => k.word).sort((a, b) => b.length - a.length);
    for (const s of pool) {
      if (out.length >= max) break;
      let ans = null;
      const dm = s.text.match(new RegExp(`\\b(\\d{1,2}\\s+de\\s+(?:${MONTHS.join('|')})(?:\\s+de\\s+\\d{3,4})?|(?:1[0-9]{3}|20[0-9]{2}))\\b`, 'i'));
      if (dm) ans = dm[1];
      if (!ans) for (const k of kwList) { const re = new RegExp(`(^|[^\\wáéíóúñ])(${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})(?![\\wáéíóúñ])`, 'i'); const m = s.text.match(re); if (m && m.index > 3) { ans = m[2]; break; } }
      if (!ans || usedAns.has(fold(ans))) continue;
      usedAns.add(fold(ans));
      out.push({ q: s.text.replace(ans, '_____'), a: ans });
    }
    return out;
  }

  /* ---------------- Responder preguntas sobre un texto ---------------- */
  function qType(q) {
    const f = fold(q);
    if (/\b(?:cuando|en que (?:ano|anos|fecha|siglo|dia|mes|epoca|momento)|que (?:ano|fecha|dia))\b/.test(f)) return 'when';
    if (/\b(?:quien(?:es)?|a quien|de quien|con quien)\b/.test(f)) return 'who';
    if (/\b(?:donde|adonde|en que (?:lugar|pais|ciudad|provincia|region|continente|parte)|de donde)\b/.test(f)) return 'where';
    if (/\b(?:cuant[oa]s?)\b/.test(f)) return 'howmany';
    if (/\b(?:por ?que|para que|cual(?:es)? (?:fue|fueron|es|son) (?:la|las|el|los) (?:causa|causas|motivo|motivos|razon|razones|consecuencia|consecuencias)|causas?|motivos?|razon(?:es)?|consecuencias?)\b/.test(f)) return 'why';
    if (/\b(?:como (?:se|fue|es|era|funciona|ocurrio|hizo|hace))\b/.test(f)) return 'how';
    if (/^\W*(?:que (?:es|son|significa|era|fue|fueron)|que (?:fue|es) (?:el|la|los|las)|defin\w*|significado)\b/.test(f) || /\bque significa\b/.test(f)) return 'def';
    return 'what';
  }
  const TYPE_FEATURES = {
    when: s => new RegExp(`\\b(?:1[0-9]{3}|20[0-9]{2}|siglo|${MONTHS.join('|')})\\b`, 'i').test(s.text),
    who: s => /[a-záéíóúñ,]\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+(?:\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+)/.test(s.text),
    where: s => /\b(?:en|de|desde|hacia)\s+(?:la\s+|el\s+)?[A-ZÁÉÍÓÚÑ]/.test(s.text),
    howmany: s => /\b\d+|\b(?:dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|cien|mil|millones?)\b/i.test(s.text),
    why: s => /\b(?:porque|ya que|debido|causa|motivo|razon|razón|por eso|por lo tanto|provoc|origin|consecuencia|gracias a|a raíz|a raiz)\b/i.test(s.text),
    how: s => /\b(?:mediante|a través|a traves|por medio|proceso|consiste|se produce|se realiza|primero|luego)\b/i.test(s.text),
    def: s => /\b(?:es|son|fue|fueron|era)\s+(?:un|una|el|la|los|las|uno)\b|\b(?:se (?:define|denomina|llama|conoce)|consiste)\b/i.test(s.text),
    what: () => false,
  };
  function answer(question, sents, opts = {}) {
    const type = qType(question);
    const qs = [...new Set(contentStems(question).filter(st => !Q_WORDS.has(st) && !['fue', 'fuer', 'era', 'eran', 'ocurr', 'ocurri', 'pas', 'pasa', 'paso', 'suced', 'sucedi', 'hizo', 'hicier', 'tien', 'tiene', 'tenia', 'hub', 'hubo'].includes(st)))];
    const topic = new Set(opts.topic ? contentStems(opts.topic) : []);
    if (!sents.length) return null;
    const N = sents.length, df = new Map();
    for (const s of sents) for (const x of s.set) df.set(x, (df.get(x) || 0) + 1);
    const avg = sents.reduce((a, s) => a + s.stems.length, 0) / N || 1;
    const idf = x => Math.log(1 + (N - (df.get(x) || 0) + 0.5) / ((df.get(x) || 0) + 0.5));
    const focus = qs.filter(x => !topic.has(x));
    const scored = sents.map(s => {
      if (s.nw < 4) return { s, sc: 0, hit: 0 };
      let sc = 0, hit = 0;
      const tf = new Map(); for (const x of s.stems) tf.set(x, (tf.get(x) || 0) + 1);
      for (const x of qs) {
        const t = tf.get(x) || 0; if (!t) continue;
        const w = topic.has(x) ? 0.35 : 1;
        sc += w * idf(x) * (t * 2.2) / (t + 1.2 * (0.25 + 0.75 * s.stems.length / avg));
        if (!topic.has(x)) hit++;
      }
      if (TYPE_FEATURES[type](s)) sc *= 1.45; else if (type !== 'what') sc *= 0.8;
      if (type === 'why' && /\b(?:causas?|motivos?|razon|razones|raz[oó]n|se debi[oó]|origen)\b/i.test(s.text)) sc *= 1.6;
      if (s.i < 3) sc *= 1.1;
      if (opts.leadBoost && !s.section) sc *= 1.5;   // en Wikipedia, la introducción habla del tema principal
      if (s.nw > 70) sc *= 0.8;
      return { s, sc, hit };
    }).sort((a, b) => b.sc - a.sc);
    const best = scored[0];
    if (!best || best.sc <= 0) return { type, confidence: 0, sentences: [], text: '' };
    const conf = focus.length ? best.hit / focus.length : (best.sc > 0 ? 0.6 : 0);
    const pick = [best.s];
    const next = sents[best.s.i + 1];
    if (next && next.para === best.s.para && (best.s.nw < 12 || /:\s*$/.test(best.s.text) || REF_START.test(fold(next.text)) || (scored[1] && scored[1].s === next && scored[1].sc > best.sc * 0.6)) && best.s.text.length + next.text.length < 600) pick.push(next);
    else if (scored[1] && scored[1].sc > best.sc * 0.85 && cosine(scored[1].s, best.s) < 0.5 && best.s.text.length < 260) pick.push(scored[1].s);
    pick.sort((a, b) => a.i - b.i);
    return { type, confidence: Math.min(1, conf), sentences: pick, text: pick.map(s => s.text).join(' '), alternatives: scored.slice(1, 4).filter(x => x.sc > 0 && !pick.includes(x.s)).map(x => x.s) };
  }

  /* ---------------- Charla ---------------- */
  const pickOne = a => a[Math.floor(Math.random() * a.length)];
  function smallTalk(raw) {
    const f = fold(raw).replace(/[!¡?¿.,]+/g, ' ').trim();
    if (/^(?:muchas\s+)?gracias|^(?:mil\s+)?gracias|^genial gracias|^te pasaste|^sos (?:una )?genia?l?/.test(f)) return pickOne(['¡De nada! ✿ Cualquier cosa, acá estoy.', '¡Un placer! Si necesitás algo más, escribime.', '¡Para eso estoy! 🌿']);
    if (/^(?:como (?:estas|andas|va|te va)|que tal|todo bien)\b/.test(f)) return pickOne(['¡Muy bien, gracias! Lista para ayudarte a estudiar. ¿Qué necesitás?', 'Todo tranqui por acá ✿ ¿En qué te ayudo?']);
    if (/^(?:quien sos|que sos|sos (?:una )?(?:ia|robot|humana?|persona)|como te llamas)\b/.test(f)) return 'Soy BunnyBuddy, tu asistente de estudio: un programa que vive en este escritorio. No soy una IA conectada a internet, pero sé leer y analizar textos, organizar tus pendientes y buscar en Wikipedia con /rwiki. Escribí /ayuda para ver todo lo que puedo hacer.';
    if (/^(?:buen(?:os)? (?:dia|dias|tardes|noches))\b/.test(f)) return pickOne(['¡Buenas! ✿ ¿Qué estudiamos hoy?', '¡Hola, hola! ¿En qué te ayudo?']);
    if (/^(?:chau|adios|nos vemos|hasta luego|bye)\b/.test(f)) return pickOne(['¡Chau! Mucha suerte con lo que tengas que hacer 🍀', '¡Nos vemos! Todo queda guardado.']);
    if (/^(?:ja){2,}|^jsjs|^lol\b|^xd\b/.test(f)) return pickOne(['Jaja ✿', '😄']);
    if (/^(?:ok|oka|okey|dale|listo|perfecto|buenisimo|bien)$/.test(f)) return pickOne(['👍', '¡Dale!', 'Perfecto ✿']);
    if (/^(?:estoy (?:cansad[oa]|estresad[oa]|aburrid[oa])|no tengo ganas)\b/.test(f)) return pickOne(['Te entiendo 💚. Probá estudiar 25 minutos y descansar 5: con /agenda vemos qué es lo más urgente y empezamos por ahí.', 'Un paso a la vez 🌿. ¿Querés que veamos qué vence primero? Escribí /agenda.']);
    return null;
  }

  /* ---------------- Wikipedia ---------------- */
  const WIKI = 'https://es.wikipedia.org/w/api.php';
  async function wget(params, ms = 12000) {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
    try {
      const res = await fetch(`${WIKI}?${new URLSearchParams({ format: 'json', formatversion: '2', origin: '*', ...params })}`, { signal: ctl.signal, credentials: 'omit' });
      if (!res.ok) throw new Error(`Wikipedia respondió ${res.status}`);
      return await res.json();
    } catch (e) {
      if (e.name === 'AbortError') throw new Error('Wikipedia tardó demasiado en responder.');
      if (e instanceof TypeError) throw new Error('No pude conectarme con Wikipedia. Revisá la conexión a internet.');
      throw e;
    } finally { clearTimeout(t); }
  }
  /** Del texto de la pregunta, lo que conviene buscar. */
  function wikiQuery(q) {
    let s = String(q || '').replace(/[¿?¡!]/g, ' ').trim();
    const ws = words(s);
    // Nombres propios (en mayúscula, sin contar palabras de pregunta)
    const caps = []; let cur = [];
    ws.forEach((w, i) => {
      const f = fold(w);
      const isCap = /^[A-ZÁÉÍÓÚÑ0-9]/.test(w) && !Q_WORDS.has(f) && !(i === 0 && STOP.has(f));
      if (isCap || (cur.length && /^(?:de|del|la|las|los|y)$/.test(f) && ws[i + 1] && /^[A-ZÁÉÍÓÚÑ]/.test(ws[i + 1]))) cur.push(w);
      else { if (cur.length) caps.push(cur.join(' ')); cur = []; }
    });
    if (cur.length) caps.push(cur.join(' '));
    const content = ws.filter(w => { const f = fold(w); return !STOP.has(f) && !Q_WORDS.has(f) && !/^(?:fue|era|es|son|murio|nacio|ocurrio|paso|sucedio|significa|tiene|tienen|tenia|hizo|hicieron|invento|descubrio|creo|escribio|vivio|vive|queda|esta|estan|mide|pesa|dura|duro|empezo|termino|comenzo|termina|empieza|se|llama|llamaba)$/.test(f); });
    const strongCaps = caps.filter(c => c.length > 2 && !/^\d+$/.test(c));
    return { query: strongCaps.length ? strongCaps.join(' ') : content.join(' ') || s, all: content.join(' ') || s, caps: strongCaps };
  }
  async function wikiSearch(text, limit = 6) {
    const j = await wget({ action: 'query', list: 'search', srsearch: text, srlimit: String(limit), srprop: 'snippet', srinfo: 'suggestion' });
    return { results: (j.query && j.query.search) || [], suggestion: j.query && j.query.searchinfo && j.query.searchinfo.suggestion };
  }
  async function wikiArticle(title) {
    const j = await wget({ action: 'query', prop: 'extracts|info', explaintext: '1', exsectionformat: 'wiki', inprop: 'url', redirects: '1', titles: title });
    const p = j.query && j.query.pages && j.query.pages[0];
    if (!p || p.missing || !p.extract) return null;
    let text = p.extract;
    // Se quitan las secciones finales (referencias, enlaces…)
    const cut = text.search(/\n==+\s*(?:Referencias|Notas|Bibliografía|Enlaces externos|Véase también|Fuentes|Notas y referencias|Lecturas adicionales)\s*==+/);
    if (cut > 0) text = text.slice(0, cut);
    if (text.length > 90000) text = text.slice(0, 90000);
    return { title: p.title, url: p.fullurl || `https://es.wikipedia.org/wiki/${encodeURIComponent(p.title.replace(/ /g, '_'))}`, text, disambig: /puede referirse a|puede hacer referencia a/i.test(text.slice(0, 400)) };
  }
  function lifeFacts(s) {
    if (!s) return null;
    const m = s.match(/\(([^()]{6,260})\)/); if (!m) return null;
    const D = '(\\d{1,2}\\s+de\\s+[a-záéíóú]+\\s+de\\s+\\d{1,4}(?:\\s*(?:a\\.\\s?C\\.|d\\.\\s?C\\.))?|\\d{3,4})';
    const inside = m[1].replace(/[​]/g, '');
    const d1 = inside.match(new RegExp(D, 'i')); if (!d1) return null;
    const after = d1.index + d1[0].length;
    const dash = inside.slice(after).search(/[–-]/); if (dash < 0) return null;
    const halves = [inside.slice(0, after + dash), inside.slice(after + dash + 1)];
    const part = x => { const dm = x.match(new RegExp(D, 'i')); if (!dm) return null; const place = x.replace(dm[0], '').replace(/^[\s,;]+|[\s,;]+$/g, '').replace(/\s*,\s*,/g, ','); return { date: dm[1], place: place || null }; };
    const born = part(halves[0]), died = part(halves[1]);
    return born || died ? { born, died } : null;
  }
  /** «¿Cuándo/dónde nació/murió?» respondido con los datos entre paréntesis de la primera oración. */
  function lifeAnswer(question, sent) {
    if (!sent) return null;
    const life = lifeFacts(sent.text); if (!life) return null;
    const type = qType(question), fq = fold(question);
    const askBorn = /\b(?:naci\w*|nace)\b/.test(fq), askDied = /\b(?:muri\w*|muere|muerte|fallec\w*)\b/.test(fq);
    if (!(askBorn || askDied) || !['when', 'where', 'what'].includes(type)) return null;
    const k = askDied ? life.died : life.born; const verb = askDied ? 'Murió' : 'Nació';
    if (!k) return null;
    const txt = type === 'where' ? `${verb} en ${k.place || '(lugar no indicado)'}${k.date ? `, el ${k.date}` : ''}.` : `${verb} el ${k.date}${k.place ? ` en ${k.place}` : ''}.`;
    return { type, confidence: 1, sentences: [sent], text: txt, derived: true };
  }
  /** Pregunta → {article, answer, lead, others, query}. */
  async function wiki(question) {
    const wq = wikiQuery(question);
    let { results, suggestion } = await wikiSearch(wq.query);
    if (!results.length && wq.all !== wq.query) ({ results, suggestion } = await wikiSearch(wq.all));
    if (!results.length && suggestion) ({ results } = await wikiSearch(suggestion));
    if (!results.length) return { query: wq.query, article: null, others: [] };
    // Elegir el artículo cuyo título mejor coincide con lo buscado
    const qst = new Set(contentStems(wq.query));
    const scoreT = (r, k) => { const ts = contentStems(r.title); let hit = 0; for (const x of ts) if (qst.has(x)) hit++; return hit / Math.max(1, ts.length) * 2 + hit + (k === 0 ? 1.2 : 0) - k * 0.15 - (/\(desambiguación\)/i.test(r.title) ? 3 : 0); };
    const ordered = results.map((r, k) => ({ r, sc: scoreT(r, k) })).sort((a, b) => b.sc - a.sc).map(x => x.r);
    let art = null;
    for (const r of ordered.slice(0, 3)) { art = await wikiArticle(r.title); if (art && !art.disambig) break; }
    if (!art) return { query: wq.query, article: null, others: ordered.map(r => r.title) };
    const sents = sentences(art.text);
    const lead = []; for (const s of sents) { if (s.section) break; if (lead.length >= 3 || lead.join(' ').length > 650) break; if (s.nw >= 3) lead.push(s); }
    const type = qType(question);
    const focus = contentStems(question).filter(x => !Q_WORDS.has(x) && !contentStems(art.title).includes(x) && !contentStems(wq.query).includes(x));
    let ans = null;
    // Biografías: «(Lugar, fecha – Lugar, fecha)» al comienzo del artículo
    ans = lifeAnswer(question, lead[0]);
    if (!ans && type !== 'def' && focus.length) ans = answer(question, sents, { topic: `${art.title} ${wq.query}`, leadBoost: true });
    const useLead = !ans || ans.confidence < 0.34 || !ans.text;
    return { query: wq.query, article: art, sents, lead, type, answer: useLead ? null : ans, others: ordered.map(r => r.title).filter(t => t !== art.title).slice(0, 5) };
  }

  DX.brain = { lifeAnswer, fold, stem, words, contentStems, sentences, paragraphs, keywords, summarize, properNames, dates, coherence, readability, analyze, answer, qType, studyQuestions, smallTalk, wiki, wikiQuery, wikiSearch, wikiArticle };
})();
