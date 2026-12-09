/* =====================================================================
   Asistente de estudio (chat). Todo funciona en este dispositivo, sin
   inteligencia artificial externa: entiende pedidos en español con reglas.

   Qué hace:
   - DOCUMENTOS: PDF, Word (.docx), TXT, Google Docs o texto pegado →
     detecta cada trabajo («Trabajo práctico N° 1», «TP 2», «Actividad 3»,
     «Guía 4»…), sus consignas, la cantidad de preguntas y la fecha de
     entrega; los muestra para revisar y crea los pendientes. Si es un PDF,
     también lo divide: a cada pendiente le adjunta SOLO sus páginas.
   - CALENDARIO: «agendá el parcial de historia el viernes a las 10».
   - PENDIENTES: «creá un pendiente TP 4 de biología para el 20/12, 15 preguntas».
   - BUSCAR / ABRIR / MANDAR: archivos, enlaces, imágenes, notas, carpetas y
     pendientes («abrí el pdf de biología», «mandame la foto del pizarrón»).
   - AGENDA: «¿qué tengo esta semana?».

   Google Docs: Google no deja que una página lea un Doc directamente (CORS),
   así que el asistente da un botón para descargarlo como PDF o Word con TU
   sesión de Google (sirve también para Docs privados) y lo lee al soltarlo.
   Lectores pdf.js, pdf-lib y mammoth se cargan desde un CDN (como en
   DictadoXD): para leer documentos hace falta internet.
   ===================================================================== */
(function () {
  'use strict';
  const DX = window.DX, U = DX.util, h = U.h, S = DX.store, D = DX.data, UI = DX.ui;
  const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
  const PDFJS_WORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  const PDFLIB = 'https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js';
  const MAMMOTH = 'https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.8.0/mammoth.browser.min.js';

  /* Frecuencia de los comentarios que dice solo (settings.assistChatFreq). «Nunca» es lo mismo que
     pedirle «callate» (settings.assistChatter = false). min / max: minutos entre intentos;
     gap: minutos mínimos desde lo último que dijo; skip: probabilidad de quedarse callado igual. */
  DX.assistChatFreq = (() => {
    const LEVELS = [
      { id: 'off',    label: 'Habla: nunca' },
      { id: 'low',    label: 'Habla: poco',       min: 12,  max: 25, gap: 8,   skip: 0.3 },
      { id: 'normal', label: 'Habla: normal',      min: 5,   max: 12, gap: 2,   skip: 0.3 },
      { id: 'high',   label: 'Habla: seguido',     min: 2,   max: 5,  gap: 1,   skip: 0.15 },
      { id: 'max',    label: 'Habla: muy seguido', min: 0.25, max: 0.75, gap: 0.2, skip: 0 },
    ];
    const get = () => {
      if (S.setting('assistChatter', true) === false) return 'off';
      const v = S.setting('assistChatFreq', 'normal');
      return LEVELS.some(l => l.id === v && l.min) ? v : 'normal';
    };
    const level = () => LEVELS.find(l => l.id === get() && l.min) || LEVELS[2];
    async function set(id) {
      if (id === 'off') { await S.setSetting('assistChatter', false); return; }
      if (S.setting('assistChatter', true) === false) await S.setSetting('assistChatter', true);
      await S.setSetting('assistChatFreq', id);
    }
    return { LEVELS, get, level, set };
  })();

  /* Sonidito cuando Vinny dice algo (globito o mensaje en el chat). Se puede apagar o cambiar
     por un mp3 propio, como un ringtone (settings.bunnySoundOn / settings.bunnySoundFile = {name, url}). */
  DX.bunnySound = (() => {
    const MAX_BYTES = 3 * 1024 * 1024, MAX_PLAY_MS = 4000;
    let ctxA = null, last = 0, cur = null;
    const on = () => S.setting('bunnySoundOn', true) !== false;
    const file = () => S.setting('bunnySoundFile', null);
    function boop() {   // el sonido original: un balbuceo de animalito (sílabas cortitas y agudas, como una vocecita que habla rápido)
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      ctxA = ctxA || new AC();
      if (ctxA.state === 'suspended') ctxA.resume().catch(() => {});
      // Vocales (formantes F1/F2): con eso cada sílaba suena a «a», «e», «i», «o» o «u»
      const VOW = [[730, 1090], [530, 1840], [300, 2290], [570, 840], [320, 900]];
      const n = 3 + Math.floor(Math.random() * 2), syl = 0.068, step = 0.078;
      const base = 560 * (0.92 + Math.random() * 0.16);
      const t0 = ctxA.currentTime + 0.01;
      const out = ctxA.createGain(); out.gain.value = 1.15;
      const soft = ctxA.createBiquadFilter(); soft.type = 'lowpass'; soft.frequency.value = 4200;
      soft.connect(out).connect(ctxA.destination);
      for (let i = 0; i < n; i++) {
        const t = t0 + i * step, v = VOW[Math.floor(Math.random() * VOW.length)];
        // Entonación: arranca arriba, baja un poquito y la última sílaba sube (pregunta / alegría)
        const p = base * (i === n - 1 ? 1.22 : 1 - i * 0.04) * (0.95 + Math.random() * 0.1);
        const o = ctxA.createOscillator(); o.type = 'sawtooth';
        o.frequency.setValueAtTime(p * 1.08, t); o.frequency.exponentialRampToValueAtTime(p, t + syl);
        const env = ctxA.createGain();
        env.gain.setValueAtTime(0.0001, t); env.gain.exponentialRampToValueAtTime(0.5, t + 0.008);
        env.gain.setValueAtTime(0.5, t + syl * 0.55); env.gain.exponentialRampToValueAtTime(0.0001, t + syl);
        v.forEach((f, k) => {
          const bp = ctxA.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f * 1.25; bp.Q.value = 6;   // *1.25: vocecita chiquita
          const g = ctxA.createGain(); g.gain.value = k ? 0.6 : 1;
          o.connect(bp).connect(g).connect(env);
        });
        env.connect(soft); o.start(t); o.stop(t + syl + 0.01);
      }
    }
    function play(force) {
      if (!force && (!on() || Date.now() - last < 500)) return;   // varios mensajes seguidos: suena una vez
      last = Date.now();
      const f = file();
      try {
        if (f && f.url) {
          if (cur) { cur.pause(); cur = null; }
          const a = new Audio(f.url); a.volume = 0.8; cur = a;
          a.play().catch(() => {});
          setTimeout(() => { if (cur === a) { a.pause(); cur = null; } }, MAX_PLAY_MS);   // un ringtone largo: solo el principio
        } else boop();
      } catch (e) { /* sin audio */ }
    }
    function pick() {
      const inp = h('input', { type: 'file', accept: 'audio/mpeg,audio/mp3,audio/*,.mp3' });
      inp.addEventListener('change', () => {
        const f = inp.files[0]; if (!f) return;
        if (f.size > MAX_BYTES) { UI.toast('Ese audio es muy pesado (máx. 3 MB). Probá con uno más cortito.', 'error'); return; }
        const rd = new FileReader();
        rd.onload = async () => { await S.setSetting('bunnySoundFile', { name: f.name, url: rd.result }); await S.setSetting('bunnySoundOn', true); UI.toast(`🔔 Nuevo sonido: ${f.name}`); play(true); };
        rd.readAsDataURL(f);
      });
      inp.click();
    }
    /* Otros sonidos (siempre los originales, aunque hayas puesto un mp3 para cuando habla), todos con la misma
       vocecita de animalito (sílabas con vocales), cambiando la entonación según lo que siente:
       'pet'   = contento al acariciarlo («ñii-uu~», sube)
       'teddy' = feliz con el osito (tres sílabas saltarinas)
       'hit'   = asustado cuando le pegás («¡ah!» agudo y cortito + un temblorcito «i-i»)
       'cry'   = triste cuando se larga a llorar («uu… uuh…», lento y bajando) */
    const sfxLast = {};
    const VOWEL = { a: [730, 1090], e: [530, 1840], i: [300, 2290], o: [570, 840], u: [320, 900] };
    /** Una tirada de sílabas: [{ v: vocal, p: tono inicial, p2: tono final, d: arranque (s), len: duración (s), vib: [vel, prof] }] */
    function babble(syls, vol = 1) {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      ctxA = ctxA || new AC();
      if (ctxA.state === 'suspended') ctxA.resume().catch(() => {});
      const t0 = ctxA.currentTime + 0.01;
      const out = ctxA.createGain(); out.gain.value = 1.15 * vol;
      const soft = ctxA.createBiquadFilter(); soft.type = 'lowpass'; soft.frequency.value = 4200;
      soft.connect(out).connect(ctxA.destination);
      for (const s of syls) {
        const t = t0 + s.d, len = s.len;
        const o = ctxA.createOscillator(); o.type = 'sawtooth';
        o.frequency.setValueAtTime(s.p, t); o.frequency.exponentialRampToValueAtTime(s.p2 || s.p, t + len);
        if (s.vib) { const l = ctxA.createOscillator(), lg = ctxA.createGain(); l.frequency.value = s.vib[0]; lg.gain.value = s.vib[1]; l.connect(lg).connect(o.frequency); l.start(t); l.stop(t + len + 0.02); }
        const env = ctxA.createGain();
        env.gain.setValueAtTime(0.0001, t); env.gain.exponentialRampToValueAtTime(0.5, t + Math.min(0.012, len * 0.2));
        env.gain.setValueAtTime(0.5, t + len * 0.6); env.gain.exponentialRampToValueAtTime(0.0001, t + len);
        (VOWEL[s.v] || VOWEL.a).forEach((f, k) => {
          const bp = ctxA.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f * 1.25; bp.Q.value = 6;
          const g = ctxA.createGain(); g.gain.value = k ? 0.6 : 1;
          o.connect(bp).connect(g).connect(env);
        });
        env.connect(soft); o.start(t); o.stop(t + len + 0.02);
      }
    }
    function sfx(kind) {
      if (!on()) return;
      const gapMs = { pet: 2500 + Math.random() * 1500, teddy: 800, hit: 160, cry: 1900, angry: 1500, whimper: 1300, shake: 850, dizzy: 1500, vomit: 2000, bubble: 110, brush: 150, snore: 3000, sleepcoo: 900, sneeze: 1200, sniff: 900, shiver: 1600, bonk: 200, lick: 350, coin: 120, yum: 1200 }[kind] || 300;
      if (Date.now() - (sfxLast[kind] || 0) < gapMs) return;
      sfxLast[kind] = Date.now();
      const r = 0.94 + Math.random() * 0.12;   // cada vez un poquito distinto
      try {
        if (kind === 'pet') {
          // Caricias: dos notitas suaves de cajita de música (siempre de la misma escala, así nunca suena feo),
          // bajitas y cada vez distintas, para que no canse aunque lo acaricies un buen rato
          const SCALE = [784, 880, 1047, 1175, 1319, 1568];
          const i = Math.floor(Math.random() * (SCALE.length - 2)), j = i + 1 + Math.floor(Math.random() * 2);
          chime(SCALE[i], 0, 0.085); chime(SCALE[j], 0.12, 0.075);
        }
        else if (kind === 'teddy') babble([
          { v: 'o', p: 640 * r, p2: 700 * r, d: 0, len: 0.07 },
          { v: 'a', p: 760 * r, p2: 820 * r, d: 0.085, len: 0.07 },
          { v: 'i', p: 900 * r, p2: 1120 * r, d: 0.17, len: 0.15, vib: [14, 25] },
        ], 0.8);
        else if (kind === 'hit') babble([
          { v: 'a', p: 1150 * r, p2: 980 * r, d: 0, len: 0.07 },                      // «¡ah!» del susto
          { v: 'i', p: 1000 * r, p2: 960 * r, d: 0.1, len: 0.06, vib: [26, 60] },     // tiembla
          { v: 'i', p: 980 * r, p2: 900 * r, d: 0.175, len: 0.07, vib: [26, 60] },
        ], 1.1);
        else if (kind === 'angry') babble([   // enojado: un retito rapidísimo e indignado «¡ba-be-ba-BAA!»
          { v: 'a', p: 720 * r, p2: 760 * r, d: 0, len: 0.05 },
          { v: 'e', p: 780 * r, p2: 740 * r, d: 0.062, len: 0.05 },
          { v: 'a', p: 700 * r, p2: 760 * r, d: 0.124, len: 0.05 },
          { v: 'a', p: 880 * r, p2: 600 * r, d: 0.19, len: 0.14 },
        ], 0.85);
        else if (kind === 'cry') babble([
          { v: 'u', p: 600 * r, p2: 540 * r, d: 0, len: 0.2, vib: [7, 18] },
          { v: 'u', p: 560 * r, p2: 430 * r, d: 0.26, len: 0.36, vib: [6, 22] },
        ], 1.4);
        else if (kind === 'sleepcoo') babble([{ v: 'u', p: 520 * r, p2: 600 * r, d: 0, len: 0.24, vib: [6, 15] }], 0.6);   // dormido y mimado: «mmm~»
        else if (kind === 'whimper') babble([   // gimotea bajito («hn~… nnn»)
          { v: 'i', p: 700 * r, p2: 640 * r, d: 0, len: 0.12, vib: [9, 20] },
          { v: 'u', p: 650 * r, p2: 560 * r, d: 0.15, len: 0.2, vib: [8, 25] },
        ], 0.9);
        else if (kind === 'shake') babble([0, 1, 2, 3, 4].map(i => ({ v: i % 2 ? 'o' : 'a', p: (700 + (i % 2 ? -60 : 60)) * r, d: i * 0.06, len: 0.05 })), 0.8);   // «wa-wo-wa-wo-wa»
        else if (kind === 'dizzy') babble([   // mareado: «uuooo~» que se tambalea
          { v: 'u', p: 520 * r, p2: 420 * r, d: 0, len: 0.26, vib: [5, 60] },
          { v: 'o', p: 450 * r, p2: 560 * r, d: 0.3, len: 0.32, vib: [4, 70] },
        ], 1.2);
        else if (kind === 'vomit') {   // «blegh-uergh» con un borbotón
          babble([{ v: 'e', p: 320 * r, p2: 260 * r, d: 0, len: 0.1 }, { v: 'u', p: 270 * r, p2: 170 * r, d: 0.12, len: 0.38, vib: [30, 40] }], 1.1);
          noise(0.12, 0.45, { type: 'lowpass', f: 700, f2: 300, q: 0.8 }, 0.35);
        }
        else if (kind === 'bubble') {   // burbujitas que explotan
          tone(500 * r, 1500 * r, 0.05, 0.12); if (Math.random() < 0.6) tone(700 * r, 1900 * r, 0.04, 0.08, 0.06);
        }
        else if (kind === 'whoosh') noise(0, 0.18, { type: 'bandpass', f: 700 * r, f2: 3200 * r, q: 0.9 }, 0.55);   // «fssh» del machetazo
        else if (kind === 'brush') noise(0, 0.14, { type: 'bandpass', f: 2200 * r, f2: 4800 * r, q: 1.4 }, 0.5);   // «shhk» del peine
        else if (kind === 'snore') {   // ronquidito: «hrrr…» al inspirar y un «fuuu» suave al soltar el aire
          noise(0, 1.0, { type: 'bandpass', f: 380, f2: 460, q: 1.2, am: 26 }, 0.16, 0.5);
          noise(1.15, 0.7, { type: 'lowpass', f: 900, f2: 500, q: 0.7 }, 0.07, 0.4);
        }
        else if (kind === 'sneeze') {   // «a… a… ¡CHÍS!»: dos inspiraciones que suben y un estallido
          babble([
            { v: 'a', p: 560 * r, p2: 640 * r, d: 0, len: 0.12 },
            { v: 'a', p: 660 * r, p2: 780 * r, d: 0.22, len: 0.14 },
            { v: 'i', p: 1000 * r, p2: 760 * r, d: 0.48, len: 0.08 },
          ], 0.9);
          noise(0.47, 0.22, { type: 'bandpass', f: 3800 * r, f2: 2200 * r, q: 0.9 }, 0.32, 0.006);
        }
        else if (kind === 'sniff') noise(0, 0.28, { type: 'bandpass', f: 1400 * r, f2: 2600 * r, q: 2 }, 0.12, 0.08);   // *snif*
        else if (kind === 'shiver') babble([0, 1, 2, 3, 4, 5].map(i => ({ v: i % 2 ? 'u' : 'i', p: (640 + (i % 2 ? -30 : 30)) * r, d: i * 0.055, len: 0.045 })), 0.55);   // «brrrr» tiritando
        else if (kind === 'bonk') {   // ¡mazazo! golpe seco y grave + «¡ay!»
          tone(220 * r, 70, 0.18, 0.5); noise(0, 0.12, { type: 'lowpass', f: 1200, f2: 300, q: 0.7 }, 0.45, 0.003);
          babble([{ v: 'a', p: 1200 * r, p2: 900 * r, d: 0.12, len: 0.1 }], 1);
        }
        else if (kind === 'lick') { tone(900 * r, 1500 * r, 0.06, 0.08); tone(1100 * r, 1800 * r, 0.06, 0.07, 0.09); }   // lamidita a la paletita
        else if (kind === 'coin') { chime(1319, 0, 0.09); chime(1976, 0.08, 0.08); }   // compra: «ching»
        else if (kind === 'yum') babble([   // ¡qué rico! (paletita)
          { v: 'a', p: 700 * r, p2: 760 * r, d: 0, len: 0.07 },
          { v: 'u', p: 820 * r, p2: 1050 * r, d: 0.09, len: 0.18, vib: [12, 22] },
        ], 0.8);
      } catch (e) { /* sin audio */ }
    }
    /* Ayudantes de sonido: ruido filtrado (agua, peine, ronquido) y un tonito (burbuja) */
    let noiseBuf = null;
    function ctxReady() {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
      ctxA = ctxA || new AC();
      if (ctxA.state === 'suspended') ctxA.resume().catch(() => {});
      if (!noiseBuf || noiseBuf.sampleRate !== ctxA.sampleRate) {
        noiseBuf = ctxA.createBuffer(1, ctxA.sampleRate * 2, ctxA.sampleRate);
        const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      return ctxA;
    }
    /** Ruido filtrado: arranca en d (s), dura len (s). flt = { type, f, f2 (barrido), q, am (temblor en Hz) }. at = ataque (s). */
    function noise(d, len, flt, vol, at = 0.015) {
      const c = ctxReady(); if (!c) return;
      const t = c.currentTime + 0.01 + d;
      const src = c.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
      const bf = c.createBiquadFilter(); bf.type = flt.type; bf.Q.value = flt.q || 1;
      bf.frequency.setValueAtTime(flt.f, t); if (flt.f2) bf.frequency.exponentialRampToValueAtTime(flt.f2, t + len);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + at); g.gain.setValueAtTime(vol, t + Math.max(at, len * 0.6)); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      let last = g;
      if (flt.am) {   // temblor (el «rrr» del ronquido)
        const am = c.createGain(); am.gain.value = 0.6;
        const l = c.createOscillator(), lg = c.createGain(); l.frequency.value = flt.am; lg.gain.value = 0.4;
        l.connect(lg).connect(am.gain); l.start(t); l.stop(t + len + 0.05);
        g.connect(am); last = am;
      }
      src.connect(bf).connect(g); last.connect(c.destination);
      src.start(t, Math.random()); src.stop(t + len + 0.05);
    }
    /** Notita de campanita: ataque cortito y se apaga despacio (con un armónico muy suave) */
    function chime(f, d, vol) {
      const c = ctxReady(); if (!c) return;
      const t = c.currentTime + 0.01 + d;
      [[1, 1], [2, 0.18], [3, 0.05]].forEach(([m, v]) => {
        const o = c.createOscillator(), g = c.createGain(); o.type = 'sine'; o.frequency.value = f * m;
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol * v, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55 / m);
        o.connect(g).connect(c.destination); o.start(t); o.stop(t + 0.6);
      });
    }
    function tone(f1, f2, len, vol, d = 0) {
      const c = ctxReady(); if (!c) return;
      const t = c.currentTime + 0.01 + d, o = c.createOscillator(), g = c.createGain(); o.type = 'sine';
      o.frequency.setValueAtTime(f1, t); o.frequency.exponentialRampToValueAtTime(f2, t + len);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      o.connect(g).connect(c.destination); o.start(t); o.stop(t + len + 0.02);
    }
    /* Sonidos que duran mientras hacés algo (la ducha): loop('shower', true) / loop('shower', false) */
    const loops = {};
    function loop(kind, onOff) {
      if (!onOff) { const l = loops[kind]; if (l) { delete loops[kind]; try { const c = ctxA; l.g.gain.setTargetAtTime(0.0001, c.currentTime, 0.08); l.src.stop(c.currentTime + 0.4); } catch (e) { /* ya paró */ } } return; }
      if (loops[kind] || !on()) return;
      const c = ctxReady(); if (!c) return;
      try {
        if (kind === 'dryer' || kind === 'saw') {
          // Secador: soplido parejo + zumbido del motor · Motosierra: motor áspero que «ronronea» fuerte
          const saw = kind === 'saw';
          const src = c.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
          const bf = c.createBiquadFilter(); bf.type = saw ? 'bandpass' : 'lowpass'; bf.frequency.value = saw ? 900 : 1800; bf.Q.value = saw ? 0.8 : 0.5;
          const g = c.createGain(); g.gain.setValueAtTime(0.0001, c.currentTime); g.gain.setTargetAtTime(saw ? 0.16 : 0.1, c.currentTime, 0.05);
          const o = c.createOscillator(); o.type = saw ? 'sawtooth' : 'triangle'; o.frequency.value = saw ? 62 : 118;
          const og = c.createGain(); og.gain.value = saw ? 0.07 : 0.02;
          const ob = c.createBiquadFilter(); ob.type = 'lowpass'; ob.frequency.value = saw ? 1400 : 600;
          // vibración del motor (la motosierra «tartamudea»)
          const l = c.createOscillator(), lg = c.createGain(); l.frequency.value = saw ? 17 : 6; lg.gain.value = saw ? 0.06 : 0.01; l.connect(lg).connect(g.gain);
          if (saw) { const lf = c.createGain(); lf.gain.value = 9; l.connect(lf).connect(o.frequency); }
          src.connect(bf).connect(g); o.connect(ob).connect(og).connect(g); g.connect(c.destination);
          src.start(); o.start(); l.start();
          loops[kind] = { src, g, l };
          src.onended = () => { try { l.stop(); o.stop(); } catch (e) { /* */ } };
          return;
        }
        const src = c.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
        const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 900;
        const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3600; bp.Q.value = 0.6;
        const g = c.createGain(); g.gain.setValueAtTime(0.0001, c.currentTime); g.gain.setTargetAtTime(0.11, c.currentTime, 0.06);
        // el chorro no es parejo: sube y baja un poquito
        const l = c.createOscillator(), lg = c.createGain(); l.frequency.value = 3.3; lg.gain.value = 0.025; l.connect(lg).connect(g.gain); l.start();
        src.connect(hp).connect(bp).connect(g).connect(c.destination); src.start();
        loops[kind] = { src, g, l };
        src.onended = () => { try { l.stop(); } catch (e) { /* */ } };
      } catch (e) { /* sin audio */ }
    }
    return { play, pick, on, file, sfx, loop, async setOn(v) { await S.setSetting('bunnySoundOn', !!v); if (!v) Object.keys(loops).forEach(k => loop(k, false)); }, async reset() { await S.setSetting('bunnySoundFile', null); play(true); } };
  })();

  /* Menú «⋯» de Vinny (en el chat grande y en el chiquito): vaciar chat, mostrar el pet,
     cada cuánto habla y el sonidito. */
  DX.bunnyMenu = (anchor, clearChat) => {
    const r = anchor.getBoundingClientRect(), F = DX.assistChatFreq, SN = DX.bunnySound;
    const pet = S.setting('assistFab', true), cur = F.get(), snd = SN.file();
    const order = ['max', 'high', 'normal', 'low', 'off'];
    const name = { max: 'Muy seguido', high: 'Seguido', normal: 'Normal', low: 'Poco', off: 'Nunca' };
    const careOn = DX.bunnyCareOn(), C = DX.coins, price = C && C.price ? C.price('carrot') : 3, coins = C ? C.count() : 0;
    UI.menu(r.left, r.bottom + 4, [
      { icon: '🧹', label: 'Vaciar chat', run: clearChat },
      { icon: pet ? '✅' : '⬜', label: `Show pet: ${pet ? 'sí' : 'no'}`, run: async () => { await S.setSetting('assistFab', !pet); DX.assistFab && DX.assistFab.sync(); } },
      '-',
      careOn && DX.bunnyCarePanel ? { icon: '🐰', label: 'Cuidados', run: () => { DX.assistFab && DX.assistFab.close && DX.assistFab.close(); DX.wm.open('assistant', { care: true }); } } : null,
      { icon: careOn ? '✅' : '⬜', label: `Cuidados (necesidades): ${careOn ? 'sí' : 'no'}`, run: () => DX.setBunnyCare(!careOn) },
      '-',
      { icon: '💬', label: 'Regularidad del habla:', disabled: true },
      ...order.map(id => ({ icon: cur === id ? '●' : '○', label: name[id], run: () => F.set(id) })),
      '-',
      { icon: SN.on() ? '🔔' : '🔕', label: `Pet voice: ${SN.on() ? 'on' : 'off'}`, run: () => SN.setOn(!SN.on()) },
      { icon: '🎵', label: snd ? `Cambiar sonido (ahora: ${snd.name.length > 22 ? snd.name.slice(0, 21) + '…' : snd.name})` : 'Cambiar sonido (elegir un mp3)…', run: () => SN.pick() },
      snd ? { icon: '↩', label: 'Volver al sonido original', run: () => SN.reset() } : null,
      { icon: '▶', label: 'Probar sonido', run: () => SN.play(true) },
    ].filter(Boolean));
  };
  /* 🥕 Tiendita del botón de zanahorias: clic = abrir (comprar comida y elegir vestimenta); arrastrar = darle de comer. */
  DX.carrotShop = (anchor) => {
    if (anchor.dataset.dragged) { delete anchor.dataset.dragged; return; }   // fue un arrastre, no un clic
    const old = document.querySelector('.dx-mini-shop'); if (old) { const same = old.dxAnchor === anchor; old.dxClose(); if (same) return; }
    const C = DX.coins, W8 = DX.bunnyWear;
    const pop = h('div.dx-mini-shop', { role: 'dialog', 'aria-label': 'Tiendita' });
    let tab = 'food';
    const render = () => {
      const coins = C ? C.count() : 0, iv = C ? C.inv() : {};
      const food = ['carrot', 'lolli'].filter(k => C && C.ITEMS[k]);
      pop.replaceChildren(
        h('div.dx-ms-h', h('b', '🛒 Tiendita'), h('span.grow'), h('span.dx-ms-coins', { title: 'Ganás monedas terminando consignas (2), trabajos (6) y por cada hora de estudio (4)' }, `🪙 ${coins}`),
          h('button.ibtn.sm', { type: 'button', title: 'Cerrar', on: { click: () => close() } }, '×')),
        h('div.dx-ms-tabs',
          h('button', { type: 'button', class: tab === 'food' ? 'on' : '', on: { click: () => { tab = 'food'; render(); } } }, '🥕 Comida'),
          W8 ? h('button', { type: 'button', class: tab === 'wear' ? 'on' : '', on: { click: () => { tab = 'wear'; render(); } } }, '👕 Vestimenta') : null),
        tab === 'food'
          ? h('div.dx-ms-grid', food.map(k => {
              const it = C.ITEMS[k], have = k === 'carrot' ? DX.carrots.count() : iv[k] || 0, poor = coins < it.price;
              return h('div.dx-ms-it', h('span.dx-ms-ic', it.emoji), h('b', it.name), h('small', `Tenés: ${have}`),
                h('button.btn.sm.primary', { type: 'button', disabled: poor, title: poor ? 'No te alcanza' : '', on: { click: async e => {
                  e.currentTarget.disabled = true;
                  if (await C.buy(k)) { if (DX.bunnySound) DX.bunnySound.sfx('coin'); UI.toast(`${it.emoji} Compraste: ${it.name}.`, 'ok'); }
                  render();
                } } }, `Comprar · 🪙 ${it.price}`));
            }))
          : h('div.dx-ms-wear', W8.items().map(it => {
              const src = it.src || (W8.img && W8.img(it.id)), on = W8.get().includes(it.id);
              return h('button.as-wear-opt' + (on ? '.on' : ''), { type: 'button', title: it.label, on: { click: async () => { await W8.toggle(it.id); render(); } } },
                src ? h('img.as-wear-thumb', { src, alt: '' }) : h('span', it.ic), ` ${it.label}`);
            })),
        h('p.dx-ms-tip', '🥕 Para darle de comer, arrastrá una zanahoria hasta Vinny.'));
    };
    const outside = e => { if (!pop.contains(e.target) && !anchor.contains(e.target)) close(); };
    const key = e => { if (e.key === 'Escape') close(); };
    const offStore = S.on(ch => { if (ch.has('settings:carrots') || ch.has('settings:bunnyShop')) render(); });
    function close() { pop.remove(); document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', key, true); if (typeof offStore === 'function') offStore(); }
    pop.dxClose = close; pop.dxAnchor = anchor;
    render(); document.body.append(pop);
    const r = anchor.getBoundingClientRect(), pw = pop.offsetWidth, ph = pop.offsetHeight;
    const x = Math.min(window.innerWidth - pw - 8, Math.max(8, r.left + r.width / 2 - pw / 2));
    let y = r.bottom + 6; if (y + ph > window.innerHeight - 8) y = Math.max(8, r.top - ph - 6);
    pop.style.left = `${x}px`; pop.style.top = `${y}px`;
    setTimeout(() => { document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', key, true); }, 0);
  };
  /* 🐰 Cuidados se puede desactivar: sin Cuidados, Vinny no tiene necesidades (no se ensucia, no se cansa,
     no se aburre ni le da hambre). Solo se lo acaricia y se le da de comer. */
  DX.bunnyCareOn = () => S.setting('bunnyCareOn', true) !== false;
  DX.setBunnyCare = async on => {
    if (DX.bunnyNeeds && DX.bunnyNeeds.freeze) await DX.bunnyNeeds.freeze(!on);
    await S.setSetting('bunnyCareOn', !!on);
    UI.toast(on ? '🐰 Cuidados activado: Vinny vuelve a tener necesidades.' : '🐰 Cuidados desactivado: Vinny ya no tiene necesidades. Podés acariciarlo y darle de comer.', 'ok');
  };

  /* ---------------- Carga de librerías (una sola vez, compartida con DictadoXD) ---------------- */
  function loadScript(url) {
    return new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[src="${url}"]`);
      if (existing) {
        if (existing.dataset.loaded === '1') { resolve(); return; }
        existing.addEventListener('load', resolve, { once: true });
        existing.addEventListener('error', () => reject(new Error('sin conexión')), { once: true });
        return;
      }
      const s = document.createElement('script');
      s.src = url; s.async = true;
      s.onload = () => { s.dataset.loaded = '1'; resolve(); };
      s.onerror = () => { s.remove(); reject(new Error('sin conexión')); };
      document.head.appendChild(s);
    });
  }
  const NEEDS_NET = 'Para leer el documento necesito internet: uso los lectores pdf.js y mammoth (los mismos de «Importar documento» en DictadoXD), que se descargan de un CDN. Revisá la conexión y probá otra vez.';

  /* =====================================================================
     1. LEER DOCUMENTOS → líneas {text, size, page}
     ===================================================================== */
  /** pdf.js listo para usar (lo usa también el Visor para mostrar PDFs con texto seleccionable). */
  async function pdfLib() {
    try { if (!window.pdfjsLib) await loadScript(PDFJS); } catch (e) { throw new Error(NEEDS_NET); }
    if (!window.pdfjsLib) throw new Error(NEEDS_NET);
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
    return window.pdfjsLib;
  }
  async function readPdf(bytes, onProgress) {
    try { if (!window.pdfjsLib) await loadScript(PDFJS); } catch (e) { throw new Error(NEEDS_NET); }
    if (!window.pdfjsLib) throw new Error(NEEDS_NET);
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
    let pdf;
    try { pdf = await window.pdfjsLib.getDocument({ data: new Uint8Array(bytes.slice(0)) }).promise; }
    catch (e) { throw new Error(e && e.name === 'PasswordException' ? 'El PDF tiene contraseña. Abrilo, guardalo sin contraseña y probá de nuevo.' : 'No pude abrir el archivo: no parece un PDF válido.'); }
    const lines = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      onProgress && onProgress(n, pdf.numPages);
      const page = await pdf.getPage(n);
      const tc = await page.getTextContent();
      const rows = [];
      for (const it of tc.items) {
        if (!it.str || !it.transform) continue;
        const y = it.transform[5], x = it.transform[4];
        const size = Math.hypot(it.transform[2], it.transform[3]) || it.height || 10;
        let row = rows.find(r => Math.abs(r.y - y) < Math.max(2.5, size * 0.45));
        if (!row) rows.push(row = { y, parts: [], size: 0 });
        row.parts.push({ x, w: it.width || 0, s: it.str }); row.size = Math.max(row.size, size);
      }
      rows.sort((a, b) => b.y - a.y);
      const vp = page.getViewport({ scale: 1 }), pageW = vp.width || 595;
      const joinParts = parts => {
        let text = '', end = null;
        for (const p of parts) {   // espacio solo si hay hueco real entre trozos (evita «Tra bajo»)
          if (end !== null && p.x - end > 1.2 && !/\s$/.test(text) && !/^\s/.test(p.s)) text += ' ';
          text += p.s; end = p.x + p.w;
        }
        return text;
      };
      // Cada renglón se parte donde hay un hueco grande (columnas, tablas, encabezado a la izquierda y título a la derecha)
      const segRows = rows.map(r => {
        r.parts.sort((a, b) => a.x - b.x);
        const segs = []; let cur = [], end = null;
        for (const p of r.parts) { if (end !== null && p.x - end > Math.max(24, r.size * 2.5)) { segs.push(cur); cur = []; } cur.push(p); end = Math.max(end ?? -1e9, p.x + p.w); }
        if (cur.length) segs.push(cur);
        return { y: r.y, size: r.size, segs: segs.map(s => ({ x0: s[0].x, x1: Math.max(...s.map(p => p.x + p.w)), parts: s })) };
      });
      // ¿Dos columnas? muchos renglones con un trozo que empieza cerca de la mitad de la hoja
      const starts = segRows.flatMap(r => r.segs.slice(1).map(s => s.x0)).filter(x => x > pageW * 0.33 && x < pageW * 0.67).sort((a, b) => a - b);
      const splitX = starts.length >= 3 && starts.length >= segRows.length * 0.25 && (Math.max(...starts) - Math.min(...starts)) < pageW * 0.12 ? starts[Math.floor(starts.length / 2)] - 4 : null;
      const ordered = [];
      if (splitX) {
        let left = [], right = [];
        const flush = () => { ordered.push(...left, ...right); left = []; right = []; };
        for (const r of segRows) {
          const full = r.segs.length === 1 && r.segs[0].x0 < splitX - 10 && r.segs[0].x1 > splitX + 30;
          if (full) { flush(); ordered.push({ text: joinParts(r.segs[0].parts), size: r.size }); continue; }
          for (const s of r.segs) (s.x0 >= splitX ? right : left).push({ text: joinParts(s.parts), size: r.size });
        }
        flush();
      } else {
        for (const r of segRows) ordered.push({ text: r.segs.map(s => joinParts(s.parts)).join('   '), size: r.size });
      }
      for (const r of ordered) {
        let text = r.text;
        text = text.replace(/\s+/g, ' ').trim();
        text = text.replace(/(?:^|(?<=\s))(?:[A-ZÁÉÍÓÚÑ0-9°º]\s){3,}[A-ZÁÉÍÓÚÑ0-9°º](?=\s|$)/g, m => (/[A-ZÁÉÍÓÚÑ].*[A-ZÁÉÍÓÚÑ].*[A-ZÁÉÍÓÚÑ]/.test(m) ? m.replace(/\s/g, '') : m));
        if (text) lines.push({ text, size: r.size, page: n });
      }
      page.cleanup();
    }
    const numPages = pdf.numPages;
    pdf.destroy();
    return { lines, numPages };
  }
  async function readDocx(bytes) {
    try { if (!window.mammoth) await loadScript(MAMMOTH); } catch (e) { throw new Error(NEEDS_NET); }
    if (!window.mammoth) throw new Error(NEEDS_NET);
    try { const r = await window.mammoth.extractRawText({ arrayBuffer: bytes.slice(0) }); return r.value || ''; }
    catch (e) { throw new Error('No pude leer ese archivo de Word. Si es .doc (Word viejo), guardalo como .docx o PDF.'); }
  }
  /** Texto plano → líneas (todo en la «página» 1). */
  const textToLines = text => { const out = []; let gap = true; for (const raw of String(text || '').replace(/\r/g, '').split('\n')) { const t = raw.replace(/[\t ]+/g, ' ').trim(); if (!t) { gap = true; continue; } out.push({ text: t, size: 10, page: 1, gap }); gap = false; } return out; };

  /* =====================================================================
     2. DETECTAR LOS TRABAJOS
     ===================================================================== */
  const FAMILIES = [
    { id: 'tp', label: 'Trabajo práctico', re: 'trabajos?\\s*pr[aá\\ufffd]?.?cticos?|t\\.\\s?p\\.?|tp|pr[aá]ctico' },
    { id: 'act', label: 'Actividad', re: 'actividad(?:es)?' },
    { id: 'guia', label: 'Guía', re: 'gu[ií]a(?:\\s+(?:de\\s+)?(?:trabajo|actividades|estudio|ejercicios|lectura|pr[aá]ctica))?' },
    { id: 'ej', label: 'Ejercitación / tarea', re: 'ejercitaci[oó]n|tarea|laboratorio|taller|proyecto|evaluaci[oó]n|parcial' },
    { id: 'unidad', label: 'Unidad / módulo', re: 'unidad|m[oó]dulo|cap[ií]tulo|clase|semana|tema' },
  ];
  const NUM = '(?:n\\s?\\.?\\s?[°º]\\.?|n\\s?\\.|n(?=\\s*\\d)|n[uú]m(?:ero)?\\.?|nro\\.?|no\\.?(?=\\s*\\d))?\\s*[:#\\-–]?\\s*(\\d{1,3}|[ivxlc]{1,7})(?![\\wáéíóúñ])';
  const HEAD_RE = FAMILIES.map(f => new RegExp(`^(?:${f.re})\\s*${NUM}\\s*(?:[:.\\-–—)]\\s*)?(.*)$`, 'i'));
  const ROMAN = { i: 1, v: 5, x: 10, l: 50, c: 100 };
  const toNum = s => {
    if (/^\d+$/.test(s)) return Number(s);
    let n = 0; const r = s.toLowerCase();
    for (let i = 0; i < r.length; i++) { const a = ROMAN[r[i]], b = ROMAN[r[i + 1]] || 0; n += a < b ? -a : a; }
    return n;
  };
  const isIndexLine = t => /\.{4,}|…{2,}|_{4,}/.test(t) || /\s\.\s?\.\s?\./.test(t);

  /** Familia elegida por el usuario («actividad», «tp», «guía», «ejercicio»…) */
  function familyFor(word) {
    const w = fold(word);
    if (/^act/.test(w)) return FAMILIES[1];
    if (/^(?:tp|t\.p|trabajo|practico)/.test(w)) return FAMILIES[0];
    if (/^guia/.test(w)) return FAMILIES[2];
    if (/^ejercitacion/.test(w)) return { id: 'ejt', label: 'Ejercitación', re: 'ejercitaci[oó]n(?:es)?' };
    if (/^ejercicio/.test(w)) return { id: 'ejc', label: 'Ejercicio', re: 'ejercicios?' };
    if (/^unidad/.test(w)) return { id: 'uni', label: 'Unidad', re: 'unidad(?:es)?' };
    if (/^(?:modulo|capitulo|clase|semana|tema)/.test(w)) return FAMILIES[4];
    if (/^(?:tarea|proyecto|laboratorio|taller|evaluacion|parcial)/.test(w)) return FAMILIES[3];
    if (/^consigna/.test(w)) return { id: 'cons', label: 'Consigna', re: 'consignas?' };
    return null;
  }
  /** Renglón que anuncia la parte de trabajo: «Actividades», «Preguntas», «Consignas», «Para responder:»… */
  const WORK_MARK_RE = /^[\s•·*\-–—#]*(?:actividad(?:es)?|preguntas?|consignas?|ejercicios?|ejercitaci[oó]n|cuestionario|gu[ií]a\s+de\s+(?:preguntas|lectura|actividades|estudio)|para\s+(?:responder|pensar|trabajar|resolver|reflexionar|analizar)|a\s+trabajar|manos\s+a\s+la\s+obra|respond[eé]|contest[aá]|resolv[eé]|tarea|trabajo\s+pr[aá]ctico)(?![a-záéíóúñ])[^.?!]{0,50}:?\s*$/i;
  /** ¿Hay trabajo para hacer en estas líneas? (preguntas numeradas, a/b/c, «Actividades:», órdenes…) */
  function workIn(body) {
    let marks = 0, items = 0, imps = 0, qs = 0;
    for (const l of body) {
      const t = l.text.trim(); if (!t) continue;
      if (t.length < 70 && WORK_MARK_RE.test(t)) { marks++; continue; }
      const m = t.match(ITEM_RE);
      if (m && !META_RE.test(t)) { if (m.groups.c) { marks++; items++; } else if (!m.groups.b || isQuestionLine(m.groups.t) || IMPERATIVE_RE.test(m.groups.t)) items++; continue; }
      if (IMPERATIVE_RE.test(t) && /\?/.test(t)) { marks++; qs++; } else if (isQuestionLine(t)) qs++; else if (IMPERATIVE_RE.test(t)) imps++;
    }
    const n = items + qs;
    return { marks, items, qs, imps, ok: n >= 2 || (marks > 0 && n + imps >= 1) || (n >= 1 && imps >= 1), any: n + imps + marks > 0 };
  }
  /**
   * Lo que Vinny aprendió de las correcciones (se guarda en la configuración y vale para todos los PDF):
   *  yes: renglones que SÍ son títulos de actividad · no: renglones que NO lo son · ignore: renglones que no son preguntas
   *  qk: qué marcadores empiezan una pregunta (1) 1. 1- / a) a. / viñetas / renglones con ¿…?)
   * Un título con número («Eje 2: La ciudad») se aprende como patrón («eje N» → vale para Eje 1, Eje 3…); sin número, el texto exacto.
   */
  const LEARN_KEY = 'bunnyLearn';
  /*  qa: lo que aprendió buscando respuestas → heads: renglones que anuncian las respuestas · q / ans / ign: renglones exactos
      que son pregunta / respuesta / ni una ni otra · qPre / ansPre: comienzos de renglón («→», «Sol:», «Rta.») que marcan pregunta o respuesta */
  const learnDefault = () => ({ yes: [], no: [], ignore: [], qk: { num: true, let: true, bul: false, q: false }, qa: { heads: [], q: [], ans: [], ign: [], qPre: [], ansPre: [] } });
  let learnCache = null;
  function learned() {
    if (!learnCache) { let v = null; try { v = DX.store && DX.store.setting ? DX.store.setting(LEARN_KEY, null) : null; } catch (e) { v = null; } learnCache = { ...learnDefault(), ...(v || {}) }; learnCache.qk = { ...learnDefault().qk, ...(learnCache.qk || {}) }; learnCache.qa = { ...learnDefault().qa, ...(learnCache.qa || {}) }; }
    return learnCache;
  }
  function saveLearned(L) { learnCache = L; try { const p = DX.store.setSetting(LEARN_KEY, L); if (p && p.catch) p.catch(() => {}); } catch (e) { /* sin guardar */ } }
  const learnCount = () => { const L = learned(); const d = learnDefault().qk; return L.yes.length + L.no.length + L.ignore.length + Object.keys(d).filter(k => L.qk[k] !== d[k]).length; };
  const normL = t => fold(String(t || '')).replace(/\d+|\b[ivxlc]{1,6}\b/g, '#').replace(/[^a-z0-9#ñ]+/g, ' ').trim();
  function titlePattern(t) {
    const n = normL(t); const m = n.match(/^((?:[a-zñ]+ ){0,2}[a-zñ]+) #/);
    return m && m[1].length >= 2 ? { kind: 'pre', p: `${m[1]} #`, show: t.trim().slice(0, 80) } : { kind: 'exact', p: n, show: t.trim().slice(0, 80) };
  }
  const matchPat = (t, P) => { const n = normL(t); return P.kind === 'pre' ? (n === P.p || n.startsWith(`${P.p} `)) : n === P.p; };
  const isLearnedYes = t => { const L = learned(); return L.yes.length > 0 && L.yes.some(P => matchPat(t, P)); };
  const isLearnedNo = t => { const L = learned(); return L.no.length > 0 && L.no.some(P => matchPat(t, P)); };
  const ignoreKey = t => normL(String(t).replace(/^\s*(?:\d{1,3}\s*[.)\-–]|[a-zñ]\s*[.)]|[•●○▪■◦\-–*])\s*/i, '')).slice(0, 60);
  const isIgnoredItem = t => { const L = learned(); if (!L.ignore.length) return false; const k = ignoreKey(t); return k.length > 3 && L.ignore.some(p => k === p || k.startsWith(p)); };
  /* --- Lo aprendido buscando respuestas --- */
  const qaKey = t => fold(String(t || '')).replace(/[^a-z0-9ñ]+/g, ' ').trim().slice(0, 90);
  /** Comienzo de renglón que se puede aprender: un símbolo («→», «*», «»») o una palabra con dos puntos («Sol:», «Rta.:») — no números ni letras sueltas. */
  function qaPre(t) {
    const s = String(t || '').trim();
    let m = s.match(/^([^\w\s¿¡"«(\[]{1,3})\s*\S/); if (m) return m[1];
    m = s.match(/^([A-Za-zÁÉÍÓÚÑáéíóúñ]{2,10})\.?\s*:\s*\S/); return m ? `${fold(m[1])}:` : null;
  }
  const qaStripPre = (t, p) => (p ? String(t).trim().replace(/^([^\w\s¿¡"«(\[]{1,3}|[A-Za-zÁÉÍÓÚÑáéíóúñ]{2,10}\.?\s*:)\s*/, '') : t);
  /** ¿Qué me enseñaron sobre este renglón? 'ign' | 'head' | 'ans' | 'q' | null (+ el comienzo aprendido, para sacarlo) */
  function qaLearned(t) {
    const Q = learned().qa; if (!Q) return null;
    if (corpusAnswer(t) && !corpusStart(t)) return { kind: 'ans' };   // 📚 respuesta que ya está en un pendiente
    if (corpusStart(t)) return { kind: 'q' };                        // 📚 consigna que ya está en un pendiente
    if (!(Q.heads.length || Q.q.length || Q.ans.length || Q.ign.length || Q.qPre.length || Q.ansPre.length)) return null;
    const k = qaKey(t); if (k.length < 2) return null;
    if (Q.ign.includes(k)) return { kind: 'ign' };
    if (Q.heads.some(p => k === p || k.startsWith(`${p} `))) return { kind: 'head' };
    if (Q.ans.includes(k)) return { kind: 'ans' };
    if (Q.q.includes(k)) return { kind: 'q' };
    const p = qaPre(t);
    if (p && Q.ansPre.includes(p)) return { kind: 'ans', pre: p };
    if (p && Q.qPre.includes(p)) return { kind: 'q', pre: p };
    return null;
  }
  /* --- 📚 Lo que aprende de los pendientes ya armados ---
     Las consignas y respuestas que ya están en Pendientes (cortadas y corregidas por vos) le enseñan:
     · dónde EMPIEZA cada consigna (no la pega a la de arriba)
     · qué renglones son la CONTINUACIÓN de una consigna (no la corta a la mitad)
     · qué renglones son RESPUESTAS (no los toma como consignas)
     · los títulos de los trabajos y cuántas consignas tenía cada uno */
  const ck = t => fold(String(t || '')).replace(/[^a-z0-9ñ]+/g, ' ').trim();
  const bareItem = t => { const s = String(t || '').trim(); const m = s.match(ITEM_RE); return m ? m.groups.t : s; };
  let corpusCache = null, corpusHooked = false, corpusHits = 0;   // corpusHits: cuántas veces lo usé (para contarlo)
  function taskCorpus() {
    let tasks = []; try { tasks = DX.store.all('tasks') || []; } catch (e) { tasks = []; }
    if (!corpusHooked && DX.store && DX.store.on) { corpusHooked = true; DX.store.on(ch => { if (ch.has('tasks')) corpusCache = null; }); }
    if (corpusCache) return corpusCache;
    const q = new Set(), a = new Set(), titles = new Map(); let tasksUsed = 0;
    for (const t of tasks) {
      const items = (t.lists || []).flatMap(l => l.items || []).filter(i => String(i.text || '').trim());
      if (!items.length) continue;
      tasksUsed++;
      for (const i of items) {
        const k = ck(bareItem(i.text)); if (k.length >= 14) q.add(k);
        for (const part of String(i.answer || '').split(/\n+/)) { const ka = ck(bareItem(part)); if (ka.length >= 14) a.add(ka.slice(0, 70)); }
      }
      const tk = normL(t.title || ''); if (tk.length >= 4) titles.set(tk, Math.max(titles.get(tk) || 0, items.length));
    }
    for (const k of a) if (q.has(k)) a.delete(k);   // si algo figura como consigna, manda la consigna
    corpusCache = { q: [...q], a: [...a], titles, tasksUsed };
    return corpusCache;
  }
  /** ¿Este renglón es el COMIENZO de una consigna que ya está en tus pendientes? */
  function corpusStart(t) {
    const C = taskCorpus(); if (!C.q.length) return false;
    const k = ck(bareItem(t)); if (k.length < 18) return false;
    const a = k.slice(0, 60);
    return C.q.some(f => f.startsWith(a) || (f.length >= 18 && a.startsWith(f)));
  }
  /** ¿El renglón sigue la consigna de arriba (en tus pendientes van juntas)? */
  function corpusJoin(prev, t) {
    const C = taskCorpus(); if (!C.q.length) return false;
    const pk = ck(bareItem(prev)); if (pk.length < 12) return false;
    const comb = ck(`${pk} ${t}`);
    return C.q.some(f => f.length > pk.length + 2 && f.startsWith(pk) && (f.startsWith(comb) || comb.startsWith(f)));
  }
  /** ¿Es (el comienzo de) una respuesta que ya escribiste en un pendiente? */
  function corpusAnswer(t) {
    const C = taskCorpus(); if (!C.a.length) return false;
    const k = ck(bareItem(t)); if (k.length < 14) return false;
    const a = k.slice(0, 70);
    return C.a.some(f => f.startsWith(a.slice(0, Math.min(a.length, f.length))) && Math.min(a.length, f.length) >= 14);
  }
  /** Cuántas consignas tenía el pendiente con este título (o null). */
  const corpusCount = title => { const n = taskCorpus().titles.get(normL(title || '')); return n == null ? null : n; };  /** ¿Parece un título? 2 = seguro (letra más grande o MAYÚSCULAS), 1 = posible (renglón corto y suelto), 0 = no. */
  function titleScore(lines, i, med, medLen) {
    const l = lines[i], t = l.text.trim();
    if (isLearnedNo(t)) return 0;
    if (isLearnedYes(t)) return 2;
    if (t.length >= 4 && t.length <= 90 && taskCorpus().titles.has(normL(t))) return 2;   // 📚 es el título de un pendiente tuyo
    if (t.length < 3 || t.length > 90 || isIndexLine(t) || INST_RE.test(t)) return 0;   // «Colegio Nacional - 5° año», «Prof. …»: encabezado, no título
    const words = t.split(/\s+/);
    if (words.length > 13) return 0;
    if (/[.,;]$/.test(t) || ITEM_RE.test(t) || META_RE.test(t) || isQuestionLine(t) || IMPERATIVE_RE.test(t) || WORK_MARK_RE.test(t) || DUE_KEY.test(t)) return 0;
    if (!/^[«"“(]?[A-ZÁÉÍÓÚÑ0-9]/.test(t)) return 0;
    if (/^\d+[\s.,)]/.test(t) && !/[a-záéíóúñ]{3}/i.test(t)) return 0;
    const letters = t.replace(/[^A-Za-zÁÉÍÓÚÑáéíóúñ]/g, '');
    const caps = letters.length >= 4 && letters === letters.toUpperCase();
    const big = l.size > med * 1.12;
    const next = lines[i + 1] && lines[i + 1].text.trim();
    if (next && /^[a-záéíóúñ]/.test(next) && !big) return 0;   // la oración sigue en el renglón de abajo
    if (big || caps) return 2;
    const prev = lines[i - 1];
    const loose = !prev || l.gap || prev.page !== l.page || INST_RE.test(prev.text.trim()) || /[.!?:»"”)]$/.test(prev.text.trim()) || prev.size !== l.size;
    return loose && words.length <= 9 && !/:$/.test(t) && t.length < Math.max(40, medLen * 0.75) ? 1 : 0;
  }
  /**
   * Encuentra los trabajos de un documento de forma «racional»:
   *  1) títulos numerados de una familia (Clase 1, Actividad 2, TP 3, Trabajo práctico N° 4…) que tengan trabajo abajo;
   *  2) si no hay, títulos sin número («La vida de Durkheim») que tengan abajo actividades, preguntas o incisos a/b/c.
   */
  function findHeads(lines, forced) {
    // «TRABAJO PRÁCTICO» / «N° 3» partidos en dos renglones → uno solo
    for (let i = 0; i < lines.length - 1; i++) {
      const a = lines[i].text.trim(), b = lines[i + 1].text.trim();
      if (/^(?:trabajos?\s+pr[aá]cticos?|actividad|gu[ií]a|clase|unidad|tp)$/i.test(a) && /^(?:n\s?[°º.]?\s*)?(?:\d{1,3}|[ivxlc]{1,6})\b/i.test(b) && b.length < 90) {
        lines = lines.slice(); lines.splice(i, 2, { ...lines[i], text: `${a} ${b}` });
      }
    }
    const sizes = lines.map(l => l.size).sort((x, y) => x - y), med = sizes[Math.floor(sizes.length / 2)] || 10;
    const lens = lines.map(l => l.text.length).sort((x, y) => x - y), medLen = lens[Math.floor(lens.length / 2)] || 60;
    const fams = forced ? [forced] : FAMILIES;
    const res = forced ? [new RegExp(`^(?:${forced.re})\\s*${NUM}\\s*(?:[:.\\-–—)]\\s*)?(.*)$`, 'i')] : HEAD_RE;
    const byFam = fams.map(() => []);
    const tpFi = fams.findIndex(x => x.id === 'tp');
    const TP_MID = new RegExp(`(?:^|[\\s|·•\\-–—:])((?:trabajos?\\s*pr[aá]cticos?|t\\.\\s?p\\.?|tp)\\s*${NUM}\\s*(?:[:.\\-–—)]\\s*)?(.*))$`, 'i');
    const TP_BARE = /^(?:trabajo\s*pr[aá]ctico|t\.\s?p\.)\s*(?:[:\-–—]\s*(.{2,90}))?$/i;
    lines.forEach((l, idx) => {
      const t = l.text.replace(/^[\s•·*\-–—#]+/, '');
      if (t.length > 140 || isIndexLine(t)) return;
      // «Geografía 3° A — TRABAJO PRÁCTICO N° 12» (el título en el mismo renglón que otra cosa)
      if (tpFi >= 0 && t.length <= 130 && !HEAD_RE[0].test(t) && !(forced && res[0].test(t))) {
        const mm = t.match(TP_MID);
        if (mm && mm.index <= 60 && !/\b(?:del?|el|en|la|como|ver|seg[uú]n|y|al)\s*$/i.test(t.slice(0, mm.index + 1))) { const rest = (mm[3] || '').trim(); if (rest.length <= 90) byFam[tpFi].push({ idx, num: toNum(mm[2]), rest, cut: t.indexOf(mm[1]) }); return; }
      }
      if (tpFi >= 0 && t.length <= 90) {
        const cm = fold(t).replace(/\s+/g, '').match(/^(?:trabajos?pr.{0,2}cticos?|t\.?p\.?)(?:n(?:[°º.o]|ro\.?|um(?:ero)?\.?)?)?[:#\-–]?(\d{1,3})(?!\d)/);
        if (cm && !res.some(re => re.test(t)) && !TP_MID.test(t)) { byFam[tpFi].push({ idx, num: Number(cm[1]), rest: '' }); return; }
      }
      // «TRABAJO PRÁCTICO» sin número (con o sin título al lado): se numeran en orden
      if (tpFi >= 0 && TP_BARE.test(t) && (l.size > med * 1.05 || /[A-ZÁÉÍÓÚÑ]{4}/.test(t))) { byFam[tpFi].push({ idx, num: null, rest: (t.match(TP_BARE)[1] || '').trim() }); return; }
      res.forEach((re, fi) => {
        const m = t.match(re); if (!m) return;
        const rest = (m[2] || '').trim();
        if (rest.length > 110) return;               // es una oración que menciona el TP, no un título
        if (/^(y|o|e|del?|al|en|para|que|se|vimos|vamos|trabajamos|anterior|pasada)\b/i.test(rest)) return;
        if (/[.;,]$/.test(rest) && rest.split(/\s+/).length > 6) return;
        byFam[fi].push({ idx, num: toNum(m[1]), rest });
      });
    });
    const lenOf = (arr, i) => (i + 1 < arr.length ? arr[i + 1].idx : lines.length) - arr[i].idx;
    const tidy = heads => {
      // Índice / temario: entradas sin contenido entre sí cuyo número vuelve a aparecer después
      heads = heads.filter((x, i) => !((lenOf(heads, i) <= 2 || /\S\s+\d{1,3}\s*$/.test(x.rest || '')) && x.num !== null && heads.slice(i + 1).some(y => y.num === x.num)));
      // «Actividad 2 (continuación)» o el mismo número repetido: sigue siendo el mismo trabajo
      heads = heads.filter((x, i) => !(i > 0 && x.num !== null && heads.slice(0, i).some(y => y.num === x.num) && (/continuaci[oó]n|cont\.|sigue/i.test(x.rest) || lenOf(heads, i) <= 3)));
      // Mismo número seguido (encabezado de página repetido o continuación): queda el título de verdad (letra más grande)
      const merged = [];
      for (const x of heads) {
        const prev = merged[merged.length - 1];
        if (prev && x.num !== null && prev.num === x.num) { if (lines[x.idx].size > lines[prev.idx].size + 0.5 && x.idx - prev.idx <= 4) merged[merged.length - 1] = x; continue; }
        merged.push(x);
      }
      heads = merged;
      // Los que no tienen número: si casi todos tienen, afuera; si ninguno tiene, se numeran en orden
      const withNum = heads.filter(x => x.num !== null).length;
      if (withNum >= 2) heads = heads.filter(x => x.num !== null);
      else { let k = 0; heads = heads.map(x => ({ ...x, num: x.num !== null && withNum === heads.length ? x.num : ++k })); }
      return heads;
    };
    const l0 = x => lines[x.idx];
    const bodyOf = (heads, i) => lines.slice(heads[i].idx + 1, i + 1 < heads.length ? heads[i + 1].idx : lines.length);
    if (forced) { const hs = tidy(byFam[0]); return { family: hs.length ? forced : null, heads: hs, lines }; }
    // Evaluar cada familia: ¿cuántos de sus «trabajos» tienen algo para hacer abajo? ¿la numeración vuelve a empezar?
    const cands = byFam.map((arr, fi) => {
      const hs = tidy(arr); if (!hs.length) return null;
      const real = (x, i) => { const bd = bodyOf(hs, i); return workIn(bd).any || bd.filter(y => !isIndexLine(y.text)).length >= 3 || (i + 1 < hs.length ? lines[hs[i + 1].idx].page !== l0(x).page : true); };
      const ev = hs.filter(real).length / hs.length;
      const keepHs = hs.filter(real);
      const nums = hs.map(x => x.num);
      const restarts = nums.some((n, i) => i > 0 && n <= nums[i - 1] && n <= 1);
      return { fi, hs, ev, distinct: new Set(nums).size, restarts, keepHs, workN: hs.filter((x, i) => workIn(bodyOf(hs, i)).any).length };
    }).filter(Boolean);
    // Si hay «Trabajo práctico N», esos SON los trabajos (aunque se repita la numeración por unidad)
    const tpC = cands.find(c => fams[c.fi].id === 'tp' && c.keepHs.length >= 2 && c.workN >= Math.min(2, c.keepHs.length));
    if (tpC) return { family: fams[tpC.fi], heads: tpC.keepHs, lines };
    let pick = cands.filter(c => c.distinct >= 2 && c.ev >= 0.5);
    if (pick.length > 1) { const nr = pick.filter(c => !c.restarts); if (nr.length) pick = nr; }   // «Actividad 1» que se repite en cada «Clase»: manda la Clase
    if (!pick.length) pick = cands.filter(c => c.ev > 0 && c.hs.length >= 1 && !(c.restarts && c.distinct < 2));
    pick.sort((x, y) => (y.ev >= 0.6) - (x.ev >= 0.6) || (y.workN >= 2 * x.workN && x.restarts ? 1 : 0) || (y.workN >= 3 * x.workN ? 1 : x.workN >= 3 * y.workN ? -1 : 0) || x.fi - y.fi);
    if (pick.length) {
      const c = pick[0];
      // Sin trabajo abajo (portada, índice suelto): afuera, salvo que sea el único
      let hs = c.keepHs;
      if (!hs.length) hs = c.hs;
      return { family: fams[c.fi], heads: hs, lines };
    }
    // 2) Títulos sin número con trabajo abajo
    const tc = [];
    lines.forEach((l, i) => { const s = titleScore(lines, i, med, medLen); if (s) tc.push({ idx: i, s }); });
    const build = list => {
      const out = []; let group = [];
      for (let k = 0; k < list.length; k++) {
        const end = k + 1 < list.length ? list[k + 1].idx : lines.length;
        group.push(list[k]);
        if (workIn(lines.slice(list[k].idx + 1, end)).ok) {
          // De los títulos «apilados» (portada, materia, profe…) queda el último; si hubo texto en el medio, el primero
          let g = group.slice();
          const prose = (a, b) => lines.slice(a + 1, b).some(x => x.text.length >= 45 || /[.!?]$/.test(x.text.trim()));
          while (g.length > 1 && g[1].idx - g[0].idx <= 4 && !prose(g[0].idx, g[1].idx)) g.shift();
          out.push(g[0]); group = [];
        }
      }
      return out;
    };
    let heads = build(tc.filter(x => x.s === 2));
    if (!heads.length) heads = build(tc);
    if (heads.length >= 2) {
      const cnt = new Map(); heads.forEach(x => { const k = Math.round(lines[x.idx].size * 2) / 2; cnt.set(k, (cnt.get(k) || 0) + 1); });
      const mode = [...cnt.entries()].sort((a, b) => b[1] - a[1])[0][0];
      if (cnt.get(mode) >= 2) {
        const same = build(tc.filter(x => Math.abs(lines[x.idx].size - mode) < 0.6 && (x.s === 2 || lines[x.idx].size > med * 1.05 || mode <= med * 1.05)));
        if (same.length >= heads.length - 1) heads = same;
      }
    }
    if (!heads.length) return { family: null, heads: [], lines };
    return { family: { id: 'tit', label: 'Trabajo', re: '' }, heads: heads.map((x, k) => ({ idx: x.idx, num: k + 1, rest: lines[x.idx].text.trim(), untitled: true })), lines };
  }
  /* ---------------- 3. Datos de cada trabajo ---------------- */
  const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const pad = n => String(n).padStart(2, '0');
  function mkDate(d, m, y, futureIfNoYear) {
    if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
    let yr = y ? Number(y) : new Date().getFullYear(); if (yr < 100) yr += 2000;
    const dt = new Date(yr, m - 1, d);
    if (dt.getMonth() !== m - 1) return null;
    let iso = `${yr}-${pad(m)}-${pad(d)}`;
    if (!y && futureIfNoYear && iso < U.today()) iso = `${yr + 1}-${pad(m)}-${pad(d)}`;
    return iso;
  }
  function parseDate(s) {
    let m = s.match(/\b(\d{1,2})\s*[\/\-.]\s*(\d{1,2})(?:\s*[\/\-.]\s*(\d{4}|\d{2}))?(?!\d)/);
    if (m) return mkDate(+m[1], +m[2], m[3]);
    m = s.match(new RegExp(`\\b(\\d{1,2})\\s*(?:de\\s+)?(${MONTHS.join('|')}|setiembre)(?:\\s+(?:de\\s+|del\\s+)?(\\d{4}))?`, 'i'));
    if (m) { const mo = m[2].toLowerCase() === 'setiembre' ? 9 : MONTHS.indexOf(m[2].toLowerCase()) + 1; return mkDate(+m[1], mo, m[3]); }
    return null;
  }
  const DUE_KEY = /(fecha\s+de\s+entrega|entrega|entregar|vence|vencimiento|presentaci[oó]n|presentar|fecha\s+l[ií]mite|plazo|hasta\s+el)/i;
  function findDue(texts) {
    for (let i = 0; i < texts.length; i++) {
      const k = texts[i].search(DUE_KEY); if (k < 0) continue;
      const d = parseDate(texts[i].slice(k)) || (texts[i + 1] ? parseDate(texts[i + 1]) : null);
      if (d) return d;
    }
    return null;
  }
  /** Consignas: «1.», «1)», «1-», «a)», «a.», viñetas, «Ejercicio 2:», «Consigna:». */
  const ITEM_RE = /^(?:(?<n>\d{1,2})\s*[.)\-–º°](?!\d)|(?<l>[a-zñ])\s*\)|(?<l2>[a-pñ])\.(?=\s)|(?<r>[IVX]{1,4})\s*[.)\-–](?=\s)|(?<b>[•●○▪■◦➢►✓*‣⁃▪●➢]|[-–](?=\s))|(?:ejercicio|pregunta|consigna|punto|inciso)\s*(?:n[°º.]?\s*)?(?<n2>\d{1,2})\s*[:.)\-–]?|(?<c>consigna|tarea|pregunta|actividad\s+a\s+realizar)\s*:)\s*(?<t>\S.*)$/i;
  /** Línea de datos (no es consigna): «Fecha de entrega: 15/12», «Entrega: 22 de diciembre», «Puntaje: 10». */
  const META_RE = /^(?:fecha\s+(?:de\s+)?(?:entrega|l[ií]mite|presentaci[oó]n)|entrega|vence|vencimiento|plazo|presentaci[oó]n|puntaje|valor|modalidad|profesora?|prof\.|docente|alumn[oa]|curso|nombre(?:\s+y\s+apellido)?)\s*[:\-–]/i;
  /** Empieza con un verbo de consigna («Explicá», «Respondé», «Nombrá»…). */
  const IMPERATIVE_RE = /^[¿¡"«(]?\s*(?:le[eé]|lea|respond[eéa]|contest[aáe]|explic[aáe]|nombr[aáe]|defin[ia]|defin[ií]|describ[ií]|describa|indic[aáe]|compar[aáe]|mencion[aáe]|complet[aáe]|investig[aáue]|realiz[aáe]|subray[aáe]|justific[aáe]|enumer[aáe]|elabor[aáe]|redact[aáe]|analiz[aáe]|arm[aáe]|eleg[ií]|elija|escrib[ií]|escriba|dibuj[aáe]|ubic[aáe]|observ[aáe]|busc[aáe]|relacion[aáe]|clasific[aáe]|identific[aáe]|calcul[aáe]|resolv[eé]|resuelva|grafic[aáe]|marc[aáe]|un[ií]|una|orden[aáe]|traduc[ií]|copi[aáe]|reflexion[aáe]|averigu[aáe]|sintetiz[aáe]|resum[ií]|confeccion[aáe]|mir[aáe]|escuch[aáe]|reescrib[ií]|transcrib[ií]|señal[aáe]|pint[aáe]|recort[aáe]|peg[aáe]|ejemplific[aáe]|fundament[aáe]|argument[aáe]|opin[aáe]|ilustr[aáe]|cit[aáe]|extra[eé]|reconoc[eé]|interpret[aáe]|desarroll[aáe]|plante[aáe]|formul[aáe]|demostr[aáe])(?![a-záéíóúñ])/i;
  const isQuestionLine = t => /^[¿]/.test(t) || (/\?\s*$/.test(t) && /^[A-ZÁÉÍÓÚÑ0-9]/.test(t));

  /**
   * Analiza las líneas de UN trabajo y saca sus preguntas y consignas TAL CUAL están escritas (sin resumir ni renumerar).
   *  - Preguntas = las que empiezan con 1), 2), 3)… / 1. / 1- (o a), b), c)… cuando no hay números). Sus incisos a), b) van adentro.
   *  - Consignas sin número que están en la parte de actividades («Marcá en el mapa…», «Para pensar: ¿…?») se conservan, pero no se cuentan como preguntas.
   *  - La teoría (párrafos y viñetas antes de las preguntas o de «Actividades») no es consigna: va a la descripción.
   */
  function digest(lines, startTitle) {
    const items = [];   // {label, text, kind, parent, page, li, pulled, extra}
    let enumOnly = false;
    const QK = learned().qk;   // qué marcadores empiezan una pregunta (por defecto 1), 1., 1- y a), a.)
    const intro = [], introLi = []; let curNum = null, markAt = -1, curPage = null, li = -1, lastItemLi = -99;
    const last = () => items[items.length - 1];
    const push = it => { if (it.page == null) it.page = curPage; it.li = li; items.push(it); lastItemLi = li; return it; };
    const LABELED = /^([A-ZÁÉÍÓÚÑ¿][^:]{2,32}):\s*(\S.*)$/;   // «Para pensar: ¿…?», «Para entregar: Escribí…», «Consigna final: …»
    const isOrder = t => isQuestionLine(t) || IMPERATIVE_RE.test(t) || (() => { const m = t.match(LABELED); return !!(m && !META_RE.test(t) && (isQuestionLine(m[2]) || IMPERATIVE_RE.test(m[2]) || /\?/.test(m[2]))); })();
    // «Observá la imagen y respondé:» pegado arriba del primer 1)/a): es parte de la actividad (no teoría)
    const pullIntro = () => {
      const take = []; let k = intro.length - 1, expect = li - 1;
      while (k >= 0 && introLi[k] === expect && take.length < 3) {
        const t = intro[k];
        if (/^[¿¡A-ZÁÉÍÓÚÑ"«(]/.test(t) && isOrder(t)) { take.unshift({ t, li: introLi[k] }); k--; expect--; continue; }
        // renglón cortado: «Observá la línea de tiempo de la página» + «siguiente y respondé.»
        if (/^[a-záéíóúñ]/.test(t) && k > 0 && introLi[k - 1] === expect - 1 && /^[¿¡A-ZÁÉÍÓÚÑ]/.test(intro[k - 1]) && isOrder(intro[k - 1])) { take.unshift({ t: `${intro[k - 1]} ${t}`, li: introLi[k - 1] }); k -= 2; expect -= 2; continue; }
        break;
      }
      if (!take.length) return;
      intro.splice(k + 1); introLi.splice(k + 1);
      take.forEach(x => items.push({ label: '', text: x.t, kind: 'q', parent: null, page: curPage, li: x.li, pulled: true }));
    };
    for (const l of lines) {
      li++;
      const t = l.text.trim(); curPage = l.page;
      if (!t || t === startTitle) continue;
      if (META_RE.test(t)) continue;                 // fecha de entrega, puntaje, etc.: no es una consigna
      if (isIgnoredItem(t)) continue;                // me enseñaron que esto no es una pregunta
      // 📚 Lo que aprendí de tus pendientes: seguir la consigna de arriba, empezar una nueva o saltear una respuesta
      { const lt0 = last();
        if (lt0 && li - lastItemLi <= 1 && corpusJoin(lt0.text, t)) { lt0.text = `${lt0.text} ${t}`; lastItemLi = li; corpusHits++; continue; }
        if (corpusAnswer(t) && !corpusStart(t)) { lastItemLi = -99; corpusHits++; continue; }
        if (corpusStart(t) && !ITEM_RE.test(t)) { if (!items.length) pullIntro(); push({ label: '', text: t, kind: 'q', parent: null, known: true }); curNum = null; corpusHits++; continue; }
      }
      // «Actividades», «Preguntas:», «Respondé:»… marca dónde empiezan las preguntas de verdad
      if (t.length < 70 && WORK_MARK_RE.test(t) && !ITEM_RE.test(t)) { if (markAt < 0) markAt = items.length; curNum = null; continue; }
      const m = t.match(ITEM_RE);
      if (m) {
        const g = m.groups; const text = g.t.trim();
        const raw = t.slice(0, t.length - g.t.length).trim();   // el marcador tal cual: «1)», «1.», «1-», «a)», «a.», «•», «Ejercicio 2:»
        if (!items.length && (g.n || g.n2 || g.l || g.l2 || g.r)) pullIntro();
        if (g.r || g.n || g.n2) { push({ label: `${raw} `, num: g.n || g.n2 || String(toNum(g.r)), text, kind: 'num', parent: null }); curNum = items.length - 1; }
        else if (g.l || g.l2) {
          // es inciso de la numerada si viene pegado a ella (o a otro inciso suyo), o si la numerada termina en «:»
          const host = curNum !== null ? items[curNum] : null, lt = last();
          const parent = host && (lt === host || (lt && lt.parent === curNum) || /:\s*$/.test(host.text)) ? curNum : null;
          push({ label: `${raw} `, text, kind: 'let', parent });
          if (parent === null) curNum = null;
        } else if (g.b) {
          const parent = curNum !== null && /:\s*$/.test(items[curNum].text) ? curNum : null;
          push({ label: `${raw} `, text, kind: 'bul', parent });
          if (parent === null) curNum = null;
        } else push({ label: `${raw} `, text, kind: 'cons', parent: null });
        continue;
      }
      const lt = last();
      // Continuación de la consigna anterior (renglón cortado), solo si viene pegada
      if (lt && li - lastItemLi <= 1 && lt.text.length < 400 && (/^[a-záéíóúñ(«"“,;]/.test(t) || (!/[.?!:)]$/.test(lt.text) && !isOrder(t)))) { lt.text = `${lt.text} ${t}`; lastItemLi = li; continue; }
      // Pregunta o consigna sin número
      if (isQuestionLine(t) || (items.length && isOrder(t))) {
        const parent = curNum !== null && /:\s*$/.test(items[curNum].text) && (lt === items[curNum] || (lt && lt.parent === curNum)) ? curNum : null;
        push({ label: '', text: t, kind: 'q', parent });
        if (parent === null) curNum = null;
        continue;
      }
      if (!items.length) { intro.push(t); introLi.push(li); }
    }
    // Qué queda: desde «Actividades» (o desde la consigna pegada al primer 1)/a)) en adelante. Lo de antes es teoría.
    {
      const isEnum = it => it.known || (it.kind === 'num' && QK.num) || (it.kind === 'let' && QK.let) || (it.kind === 'bul' && QK.bul && it.parent === null) || (it.kind === 'q' && QK.q && it.parent === null && /\?/.test(it.text));
      const keep = items.map(() => true);
      if (markAt > 0 && items.length > markAt) for (let i = 0; i < markAt; i++) keep[i] = false;
      const firstEnum = items.findIndex((it, i) => keep[i] && isEnum(it));
      enumOnly = firstEnum >= 0;
      if (enumOnly) {
        let zone = markAt > 0 && items.length > markAt ? markAt : firstEnum;
        while (zone > 0 && items[zone - 1].pulled) zone--;
        items.forEach((it, i) => {
          if (!keep[i]) return;
          if (i < zone) { keep[i] = false; return; }
          if (isEnum(it)) return;
          // sin número: se conserva tal cual si es inciso de una numerada o una consigna (orden o pregunta); la teoría suelta no
          if (it.parent !== null || it.kind === 'cons' || isOrder(it.text)) { it.extra = true; return; }
          keep[i] = false;
        });
      } else items.forEach((it, i) => { if (keep[i] && it.kind === 'bul' && !isOrder(it.text)) keep[i] = false; });
      const map = new Map(), kept = [];
      items.forEach((it, i) => { if (keep[i]) { map.set(i, kept.length); kept.push(it); } });
      kept.forEach(it => { it.parent = it.parent !== null && map.has(it.parent) ? map.get(it.parent) : null; });
      items.length = 0; items.push(...kept);
    }
    // Incisos escritos en la misma línea: «Definí: a) ADN b) gen c) cromosoma»
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const parts = it.text.split(/\s+(?=[a-hñ]\)\s)/i);
      if (parts.length >= 3) {
        const head = parts[0].match(/^[a-h]\)\s/i) ? null : parts.shift();
        const subs = parts.map(p => { const mm = p.match(/^([a-hñ])\)\s*(.*)$/i); return mm ? { label: `${mm[1]}) `, text: mm[2], kind: 'let', parent: null, page: it.page } : null; }).filter(Boolean);
        if (subs.length >= 2) { it.text = head || it.text; items.splice(i + 1, 0, ...subs.map(s => ({ ...s, parent: i }))); for (let k = i + 1 + subs.length; k < items.length; k++) if (items[k].parent !== null && items[k].parent >= i + 1) items[k].parent += subs.length; i += subs.length; }
      }
    }
    // Sin consignas marcadas: oraciones de la descripción que son órdenes («Realizá un dibujo…»)
    if (!items.length && intro.length) {
      const sents = intro.join(' ').split(/(?<=[.!?:])\s+(?=[¿¡A-ZÁÉÍÓÚÑ])/);
      const orders = sents.filter(s => IMPERATIVE_RE.test(s) && !/:\s*$/.test(s) && !/\b(?:siguiente|siguientes)\s+(?:texto|preguntas?|consignas?)\b/i.test(s));
      orders.forEach(s => { items.push({ label: '', text: s, kind: 'q', parent: null, page: lines.length ? lines[0].page : null }); });
    }
    // Preguntas = las 1), 2), 3)… de primer nivel (y los a), b), c) que no son incisos de una numerada)
    const isQ = x => x.parent === null && (x.known || (x.kind === 'num' && QK.num) || (x.kind === 'let' && QK.let) || (x.kind === 'bul' && QK.bul) || (x.kind === 'q' && QK.q && /\?/.test(x.text)));
    const top = items.filter(isQ).length;
    const extras = items.filter(x => x.parent === null && !isQ(x)).length;
    const out = items.map(x => `${x.label}${x.text}`.replace(/\s+/g, ' ').trim().slice(0, 400));
    return { items: out.slice(0, 80), itemPages: items.slice(0, 80).map(x => x.page || null), itemKinds: items.slice(0, 80).map(x => (x.parent !== null ? 'sub' : isQ(x) ? 'q' : 'c')), questions: enumOnly ? (top || null) : null, extras, intro: intro.join(' ').replace(/\s+/g, ' ').slice(0, 420) };
  }
  /** Líneas de un PDF → texto limpio para analizar: sin encabezados/pies, sin índice, con los títulos marcados «== Título ==». */
  function pdfToText(lines) {
    const ls = cleanLines(lines).filter(l => !isIndexLine(l.text));
    if (!ls.length) return '';
    const sizes = ls.map(l => l.size).sort((a, b) => a - b); const med = sizes[Math.floor(sizes.length / 2)] || 10;
    const out = [];
    ls.forEach((l, i) => {
      const t = l.text.trim();
      const isHead = (l.size > med * 1.15 && t.length < 90 && !/[.,;]$/.test(t)) || (HEAD_RE.some(re => re.test(t)) && t.length < 90 && !/[.;]$/.test(t));
      if (isHead) out.push('', `== ${t.replace(/=/g, '')} ==`, '');
      else out.push(t);
      if (ls[i + 1] && ls[i + 1].page !== l.page && /[.!?:]$/.test(t)) out.push('');
    });
    return out.join('\n');
  }
  /** Quita encabezados y pies de página repetidos y números de página sueltos. */
  function cleanLines(lines) {
    const pages = new Set(lines.map(l => l.page)); if (pages.size < 2) return lines.filter(l => !/^(?:p[aá]g(?:ina)?\.?\s*)?\d{1,3}(?:\s*(?:de|\/)\s*\d{1,3})?$/i.test(l.text.trim()));
    const norm = t => fold(t).replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();
    const byPage = new Map(); lines.forEach((l, i) => { if (!byPage.has(l.page)) byPage.set(l.page, []); byPage.get(l.page).push(i); });
    const edge = new Set(); for (const idx of byPage.values()) { idx.slice(0, 2).forEach(i => edge.add(i)); idx.slice(-2).forEach(i => edge.add(i)); }
    const count = new Map(); for (const i of edge) { const k = norm(lines[i].text); if (!count.has(k)) count.set(k, new Set()); count.get(k).add(lines[i].page); }
    const need = Math.max(2, Math.ceil(pages.size * 0.4));
    const szs = lines.map(l => l.size).sort((a, b) => a - b), medSz = szs[Math.floor(szs.length / 2)] || 10;
    const keep = l => l.size > medSz * 1.1 || /^(?:trabajos?\s+pr[aá]cticos?|actividad|tp\b|gu[ií]a|clase|unidad|tema|consigna|ejercicio)/i.test(l.text.trim());
    return lines.filter((l, i) => {
      const t = l.text.trim();
      if (/^(?:p[aá]g(?:ina)?\.?\s*)?\d{1,3}(?:\s*(?:de|\/)\s*\d{1,3})?$/i.test(t)) return false;
      if (edge.has(i) && count.get(norm(t)).size >= need && t.length < 120 && !keep(l)) return false;
      return true;
    });
  }

  /** Renglones de encabezado de escuela/curso/docente: nunca son el título del trabajo. */
  const INST_RE = /^(?:escuela|colegio|instituto|liceo|universidad|facultad|c\.?e\.?n\.?s|e\.?e\.?s\.?t?|ipem|i\.s\.f\.d|prof(?:esor(?:a)?)?\.?|docente|alumn[oa]|estudiante|curso|a[ñn]o|divisi[oó]n|materia|asignatura|espacio\s+curricular|ciclo(?:\s+lectivo)?|nombre|apellido|fecha|p[aá]gina|turno)\b|\b\d\s*[°º]\s*(?:a[ñn]o|div)|\bprof\.\s/i;
  /**
   * El título del trabajo de un documento (o de un pedazo): el renglón con más cara de título antes de las preguntas.
   * Puntúa letra más grande, MAYÚSCULAS, palabras de trabajo («Actividades prácticas», «Trabajo práctico», «Guía»…)
   * y renglón suelto; descarta encabezados de escuela/curso/profe, oraciones y consignas.
   */
  function guessDocTitle(lines) {
    if (!lines.length) return null;
    const stop = lines.findIndex(l => { const t = l.text.trim(); const m = t.match(ITEM_RE); return (m && (m.groups.n || m.groups.l || m.groups.l2)) || isQuestionLine(t); });
    const pool = lines.slice(0, stop > 0 ? Math.min(stop, 40) : 40);
    const sizes = lines.map(l => l.size).sort((a, b) => a - b), med = sizes[Math.floor(sizes.length / 2)] || 10;
    let best = null, bs = -Infinity;
    pool.forEach((l, i) => {
      const t = l.text.trim().replace(/\s+/g, ' ');
      if (t.length < 4 || t.length > 130 || isIndexLine(t) || isLearnedNo(t)) return;
      if (isLearnedYes(t)) { if (bs < 1e6) { bs = 1e6; best = { i, t: t.replace(/:$/, '') }; } return; }
      if (/[,;]$/.test(t) || (/\.$/.test(t) && !/\b[A-ZÁÉÍÓÚ]\.$/.test(t)) || META_RE.test(t) || isQuestionLine(t) || IMPERATIVE_RE.test(t) || INST_RE.test(t) || DUE_KEY.test(t)) return;
      if (/^[a-záéíóúñ(]/.test(t) || t.split(/\s+/).length > 18) return;
      const next = pool[i + 1] ? pool[i + 1].text.trim() : '';
      if (next && /^[a-záéíóúñ]/.test(next) && next.length > 25) return;   // la oración sigue abajo: es un párrafo
      const letters = t.replace(/[^A-Za-zÁÉÍÓÚÑáéíóúñ]/g, ''); if (letters.length < 3) return;
      if (/^(?:actividades|preguntas|consignas|cuestionario)\s*:?$/i.test(t)) return;   // solo «Actividades»: es la marca, no el título
      let sc = (l.size - med) * 1.5;
      if (letters.length >= 4 && letters === letters.toUpperCase()) sc += 2.5;
      if (/\b(?:actividad(?:es)?|trabajo\s+pr[aá]ctico|pr[aá]cticos?|gu[ií]a|clase|tp|consignas|ejercitaci[oó]n|cuestionario)\b/i.test(t)) sc += 2;
      const prev = pool[i - 1];
      if (!prev || prev.page !== l.page || /[.!?:»")]$/.test(prev.text.trim()) || prev.size !== l.size || INST_RE.test(prev.text.trim())) sc += 1;
      if (t.length <= 90) sc += 0.5;
      sc -= i * 0.04;
      if (sc > bs) { bs = sc; best = { i, t: t.replace(/:$/, '') }; }
    });
    if (!best) return null;
    // «ÉMILE DURKHEIM Y EL PODER…» + «Actividades prácticas» abajo → un solo título
    const nx = pool[best.i + 1] && pool[best.i + 1].text.trim();
    if (nx && nx.length < 45 && /^(?:actividades?\s+\S|trabajo\s+pr[aá]ctico|gu[ií]a\s|consignas\s+\S|ejercitaci[oó]n|cuestionario\s)/i.test(nx) && !/[.:?]$/.test(nx) && !/\b(?:actividad|trabajo\s+pr[aá]ctico|gu[ií]a|consignas)\b/i.test(best.t)) best.t = `${best.t} - ${nx}`;
    return best;
  }
  function buildSections(lines, numPages, forced) {
    const fh = findHeads(cleanLines(lines), forced);
    let { family, heads } = fh; lines = fh.lines;
    // Lo que me enseñaron: saco los «no es título» y agrego los «sí es título»
    {
      const L = learned();
      if (L.no.length) heads = heads.filter(hd => !isLearnedNo(lines[hd.idx].text));
      if (L.yes.length && !forced) {
        const have = new Set(heads.map(x => x.idx));
        lines.forEach((l, i) => {
          const t = l.text.trim();
          if (have.has(i) || !t || t.length > 140 || isIndexLine(t) || !isLearnedYes(t)) return;
          const nm = t.match(/\d{1,3}/);
          heads.push({ idx: i, num: nm ? Number(nm[0]) : null, rest: t, untitled: true, learned: true });
        });
        heads.sort((a, b) => a.idx - b.idx);
        if (heads.some(x => x.learned) && !family) family = { id: 'learn', label: 'lo que me enseñaste' };
      }
    }
    // Sin títulos: ¿es UN solo trabajo (la numeración no vuelve a empezar)? → toma el título del trabajo.
    // ¿Varios? → los busca por sus bloques de actividades/preguntas.
    if (!heads.length && !forced && lines.length) {
      const ones = lines.filter(l => { const m = l.text.trim().match(ITEM_RE); return m && (m.groups.n === '1' || (m.groups.r || '').toUpperCase() === 'I'); }).length;
      if (ones <= 1 && workIn(lines).ok) {
        const g = guessDocTitle(lines);
        if (g) {
          const sec = makeSection({ title: g.t, from: lines[g.i].page, to: lines[lines.length - 1].page, body: lines.slice(g.i + 1), numPages });
          sec.num = 1;
          return { family: { id: 'one', label: 'Título del trabajo' }, secs: [sec], preamble: lines[g.i].page > 1 ? lines[g.i].page - 1 : 0 };
        }
      } else if (ones > 1) {
        const w = sectionsByWork(lines, numPages);
        if (w.secs.length) return w;
      }
    }
    const secs = heads.map((hd, i) => {
      const end = (i + 1 < heads.length ? heads[i + 1].idx : lines.length) - 1;
      const body = lines.slice(hd.idx + 1, end + 1);
      let title = lines[hd.idx].text.replace(/^[\s•·*\-–—#]+/, '').replace(/\s+/g, ' ');
      if (/(?:^|\s)(?:\S\s){5,}\S/.test(title) && hd.num != null) title = `Trabajo práctico N° ${hd.num}`;
      if (hd.cut > 0) title = title.slice(title.search(/(?:trabajos?\s*pr[aá]ctico|t\.\s?p\.|tp)/i) >= 0 ? title.search(/(?:trabajos?\s*pr[aá]ctico|t\.\s?p\.|tp)/i) : 0);
      title = title.replace(/^(TRABAJOS?)(PR[AÁ]CTICOS?)(N[°º])?\s*/i, (m, a, b, c) => `${a} ${b} ${c ? c + ' ' : ''}`);
      // Si el título es solo «Trabajo práctico N° 3», se suma el subtítulo de la línea siguiente
      const sub = body[0] && body[0].text.trim();
      if (!hd.rest && !hd.untitled && sub && sub.length < 60 && !/[.:;?!]$/.test(sub) && !ITEM_RE.test(sub) && !DUE_KEY.test(sub) && !META_RE.test(sub) && !IMPERATIVE_RE.test(sub) && !isQuestionLine(sub) && !(/^(?:como|en|la|el|los|las|un|una|si|para|con|por|de)\s/i.test(sub) && (sub.split(/\s+/).length > 6 || (body[0].size <= (body[1] || body[0]).size && !/^[A-ZÁÉÍÓÚÑ\s]+$/.test(sub))))) { title = `${title} — ${sub}`; body.shift(); }
      // «ÉMILE DURKHEIM Y EL PODER DE LO INVISIBLE» + «Actividades prácticas» → un solo título (el renglón queda en el cuerpo como marca)
      if (hd.untitled && sub && sub.length < 45 && /^(?:actividades?\s+\S|trabajo\s+pr[aá]ctico|gu[ií]a\s|consignas\s+\S|cuestionario\s)/i.test(sub) && !/[.:?]$/.test(sub) && !/\b(?:actividad|trabajo\s+pr[aá]ctico|gu[ií]a)\b/i.test(title)) title = `${title} - ${sub}`;
      const sec = makeSection({ title, from: lines[hd.idx].page, to: lines[end].page, body, numPages });
      sec.num = hd.num;
      return sec;
    });
    const firstPage = heads.length ? lines[heads[0].idx].page : null;
    return { family, secs, preamble: firstPage && firstPage > 1 ? firstPage - 1 : 0 };
  }
  /** Título descriptivo para una actividad que no tiene título en el documento (se marca como «generado automáticamente»). */
  const AUTO_STOP = new Set('sobre entre desde hasta donde cuando cuales quien quienes porque cuanto cuantos cuantas este esta estos estas aquel tiene tienen tenia puede pueden segun durante cada todos todas otro otra otros otras mismo misma ejemplo ejemplos texto textos imagen imagenes pregunta preguntas respuesta respuestas actividad actividades consigna consignas siguiente siguientes anterior palabras forma formas tipos parte partes significa sirve hacen tenes tienes podes vida tambien despues antes luego mientras siempre nunca mucho muchos mucha muchas pagina paginas renglones parrafo carpeta cuadro relacion diferencia diferencias principales principal importante importancia'.split(' '));
  function autoTitle(sec) {
    // 1) el tema de la primera oración de la teoría: «La Revolución de Mayo de 1810 fue…» → «Revolución de Mayo de 1810»
    const first = ((sec.intro || '').split(/(?<=[.!?])\s+/)[0] || '').trim();
    const sm = first.match(/^(.{3,80}?)\s+(?:es|son|fue|fueron|era|eran|est[aá]n?|se|tiene|tienen|ten[ií]a|comenz[oó]|surgi[oó]|naci[oó]|declar[oó]|estudi[aó]|estudian|significa|consiste|hab[ií]a|hay|ha|han|cre[oó]|form[oó]|explic[oó]|defini[oó]|propuso|plante[oó])(?![a-záéíóúñ])/i);
    if (sm) {
      const p = sm[1].replace(/^(?:en|durante|hacia|desde|a\s+fines\s+del?|a\s+principios\s+del?)\s+[^,]*?\d{2,4},?\s*/i, '').replace(/^(?:para|seg[uú]n)\s+[^,]+,\s*/i, '').replace(/^(?:el|la|los|las|un|una)\s+/i, '').trim();
      const nw = p.split(/\s+/).length;
      if (nw >= 1 && nw <= 8 && p.length >= 4 && !INST_RE.test(p) && /[A-Za-zÁÉÍÓÚÑáéíóúñ]{4}/.test(p)) return p[0].toUpperCase() + p.slice(1);
    }
    const txt = [...(sec.items || []).map(x => x.replace(/^\S{1,4}\s+/, '')), sec.intro || ''].join(' ');
    const words = txt.match(/[A-Za-zÁÉÍÓÚÑáéíóúñü]{5,}/g) || [];
    const cnt = new Map(), orig = new Map();
    words.forEach(w => { const k = fold(w); if (AUTO_STOP.has(k) || IMPERATIVE_RE.test(w) || /(?:mente|ando|iendo)$/.test(k)) return; cnt.set(k, (cnt.get(k) || 0) + 1 + (/^[A-ZÁÉÍÓÚÑ]/.test(w) ? 0.3 : 0)); if (!orig.has(k)) orig.set(k, w); });
    const top = [...cnt.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k]) => orig.get(k));
    if (!top.length) return null;
    const cap = w => w[0].toUpperCase() + w.slice(1);
    return top.length > 1 ? `${cap(top[0])} y ${/^[A-ZÁÉÍÓÚÑ]/.test(top[1]) ? top[1] : top[1].toLowerCase()}` : cap(top[0]);
  }
  function makeSection({ title, from, to, body, numPages }) {
    const texts = body.map(l => l.text);
    const dg = digest(body, title);
    const sec = { id: U.uid('sec'), include: true, title: title.slice(0, 140), from, to: Math.min(Math.max(to, from), numPages), due: findDue(texts) || '', questions: dg.questions == null ? '' : String(dg.questions), extras: dg.extras || 0, items: dg.items, itemPages: dg.itemPages, itemKinds: dg.itemKinds, intro: dg.intro };
    { const kc = corpusCount(sec.title); if (kc != null) Object.defineProperty(sec, 'knownCount', { value: kc, enumerable: false }); }   // 📚 en tu pendiente con este título había kc consignas
    Object.defineProperty(sec, 'lines', { value: body, enumerable: false });   // renglones originales (para «pasame las respuestas»); no se guardan
    return sec;
  }

  /* ---------------- Solo las preguntas / solo las respuestas de una actividad ---------------- */
  /** «Respuestas», «RESPUESTAS:», «Respuestas de la actividad 3», «Solucionario», «Clave de respuestas» (con o sin texto después de los dos puntos). */
  const ANS_HEAD_RE = /^[\s•·*\-–—#]*(respuestas?|soluci[oó]n(?:es)?|solucionario|resoluci[oó]n(?:es)?|clave\s+de\s+(?:respuestas|correcci[oó]n)|correcci[oó]n|answers?)((?:\s+(?:de|del|a|para|la|las|el|los|correctas?|esperadas?|sugeridas?|modelo|actividad(?:es)?|act\.?|tps?|t\.p\.?|ejercicios?|preguntas?|consignas?|n[°º.]?|y|e|,|\d{1,3}))*)\s*(?:[:.\-–]\s*(.*))?$/i;
  /** «R: …», «Rta: …», «Resp.: …», «Respuesta: …» debajo de una pregunta */
  const ANS_INLINE_RE = /^(?:r|rta|rtas|resp|respuesta)\s*\.?\s*[:\-–]\s*(\S.*)$/i;
  /** Subtítulo dentro de un apartado de respuestas: «Actividad 3», «TP 2:» */
  const QA_SUB_RE = /^[\s•·*\-–—#]*(?:actividad(?:es)?|act\.|trabajos?\s+pr[aá]cticos?|t\.\s?p\.?|tp|gu[ií]a|clase|unidad)\s*(?:n[°º.]?\s*)?(\d{1,3})\b/i;
  /**
   * Separa las preguntas de sus respuestas en los renglones de UNA actividad.
   *  1) Si hay un apartado «Respuestas:» (o «Solucionario»…), todo lo de abajo son respuestas (si tiene subtítulos «Actividad N», solo las de `num`).
   *  2) Si no, lo que está escrito debajo de cada pregunta numerada (o después de «R:», «Rta:») es su respuesta.
   * Devuelve { qs: [{label, text, sub, ans}], zone: [{label, text}], zoneHit }.
   */
  function qaExtract(lines, num, strict) {
    const qs = [], zone = [];
    let phase = 'q', cur = null, ansTo = null, lastNum = null, zoneOn = true, zoneSeen = false, zoneHit = false, zoneCur = null, markAt = -1, hitAt = 0, maxNum = 0;
    const closed = t => /[?:.!)]\s*$/.test(t);
    const addZone = t => {
      // strict (buscando en todo el documento): solo vale lo que está bajo «Actividad N» de ESTA actividad, y una pregunta corta (era la actividad, no la clave)
      if (strict && (!zoneSeen || (zoneOn && isQuestionLine(t.replace(ITEM_RE, '$<t>'))))) { if (zoneOn && zoneSeen) { zone.length = hitAt; zoneOn = false; } return 'x'; }
      if (!zoneOn) return 'x';
      t = t.replace(/^[→⇒➔➜➝▶►»>]+\s*/, '');   // «→ La fotosíntesis.» → «La fotosíntesis.»
      if (!t) return 'a';
      const m = t.match(ITEM_RE);
      if (m && !m.groups.b) { zoneCur = { label: t.slice(0, t.length - m.groups.t.length).trim(), text: m.groups.t.trim() }; zone.push(zoneCur); }
      else if (zoneCur && (/^[a-záéíóúñ(«"“,;]/.test(t) || !/[.?!]$/.test(zoneCur.text))) zoneCur.text += ` ${t}`;
      else { zoneCur = { label: m ? m.groups.b : '', text: m ? m.groups.t.trim() : t }; zone.push(zoneCur); }
      if (zoneSeen) zoneHit = true;
      return 'a';
    };
    let li = -1;
    const newQ = (o) => { cur = { ...o, lis: [li] }; qs.push(cur); return cur; };
    const ansLine = (t) => { const s = t.replace(/^[→⇒➔➜➝▶►»>]+\s*/, ''); if (s) cur.ans.push(s); ansTo = cur; return 'a'; };
    /** Clasifica un renglón: 'q' pregunta · 'a' respuesta · 'h' anuncia las respuestas · 'x' otra cosa (teoría, datos…) */
    const step = l => {
      const t = (l.text || '').trim(); if (!t) return 'x';
      // Primero, lo que me enseñaron
      const lk = qaLearned(t);
      if (lk) {
        if (lk.kind === 'ign') return 'x';
        if (lk.kind === 'head') { phase = 'a'; zoneCur = null; if (!zoneSeen) zoneOn = true; return 'h'; }
        const body = qaStripPre(t, lk.pre);
        if (lk.kind === 'ans') { if (phase === 'q' && cur) return ansLine(body); phase = 'a'; return addZone(body); }
        phase = 'q';
        const m = body.match(ITEM_RE);
        newQ(m && !m.groups.b ? { label: body.slice(0, body.length - m.groups.t.length).trim(), text: m.groups.t.trim(), sub: false, ans: [] } : { label: '', text: body, sub: false, ans: [] });
        ansTo = null; lastNum = m && (m.groups.n || m.groups.n2) ? cur : null;
        return 'q';
      }
      if (META_RE.test(t)) return 'x';
      const am = t.match(ANS_HEAD_RE);
      if (am) {
        const w = fold(am[1]);
        // «Respuesta 2: …» → la respuesta de la pregunta 2 (va al apartado de respuestas con su número)
        const own = /^respuesta$/.test(w) && (am[2] || '').match(/^\s*(?:n[°º.]?\s*)?(\d{1,3})\s*$/);
        if (own) { phase = 'a'; zoneCur = null; if (!zoneSeen) zoneOn = true; return addZone(`${own[1]}) ${am[3] || ''}`.trim()); }
        // «Respuesta: …» debajo de una pregunta → es SU respuesta; «Respuestas:» → empieza el apartado de respuestas
        if (phase === 'q' && cur && /^respuesta$/.test(w)) { ansTo = cur; if (am[3]) cur.ans.push(am[3].trim()); return 'a'; }
        phase = 'a'; zoneCur = null;
        const tn = (am[2] || '').match(/\d{1,3}/);
        if (tn && num != null) { zoneSeen = true; zoneOn = +tn[0] === num; hitAt = zone.length; } else if (!zoneSeen) zoneOn = true;
        if (am[3]) addZone(am[3].trim());
        return 'h';
      }
      if (phase === 'a') {
        const sh = t.length < 80 ? t.match(QA_SUB_RE) : null;
        if (sh && num != null) { zoneSeen = true; zoneOn = +sh[1] === num; zoneCur = null; hitAt = zone.length; return 'x'; }
        return addZone(t.replace(ANS_INLINE_RE, '$1'));
      }
      // Preguntas
      if (t.length < 70 && WORK_MARK_RE.test(t) && !ITEM_RE.test(t)) { if (markAt < 0) markAt = qs.length; cur = null; ansTo = null; lastNum = null; return 'x'; }
      const ia = t.match(ANS_INLINE_RE);
      if (ia && cur) return ansLine(ia[1].trim());
      const m = t.match(ITEM_RE);
      if (m) {
        const g = m.groups, text = g.t.trim();
        // La numeración vuelve a empezar después de las preguntas y ya no son preguntas: son las respuestas (sin título «Respuestas»)
        if (g.n && +g.n === 1 && maxNum >= 2 && !/\?/.test(text) && !IMPERATIVE_RE.test(text) && !qs.some(q => q.ans.length)) { phase = 'a'; zoneCur = null; return addZone(t); }
        if (!g.b || isQuestionLine(text) || IMPERATIVE_RE.test(text) || /\?/.test(text)) {
          const isLet = !!(g.l || g.l2);
          if (g.n) maxNum = Math.max(maxNum, +g.n);
          // «1) ¿Qué es la célula? Es la unidad básica…»: pregunta y respuesta en el mismo renglón
          const same = text.match(/^(.*?\?)\s+([A-ZÁÉÍÓÚÑ"«(].{2,})$/);
          if (same && !isQuestionLine(same[2]) && !/\?/.test(same[2]) && !IMPERATIVE_RE.test(same[2])) {
            newQ({ label: t.slice(0, t.length - g.t.length).trim(), text: same[1], sub: false, ans: [same[2]] }); ansTo = cur;
            lastNum = g.n || g.n2 || g.r ? cur : null;
            return 'q';
          }
          const sub = isLet && !!lastNum && (/:\s*$/.test(lastNum.text) || (cur && cur.sub) || cur === lastNum) && !lastNum.ans.length;
          newQ({ label: t.slice(0, t.length - g.t.length).trim(), text, sub, ans: [] }); ansTo = null;
          if (g.n || g.n2 || g.r) lastNum = cur; else if (!sub) lastNum = null;
          return 'q';
        }
      }
      if (isQuestionLine(t) || /[?:]\s*$/.test(t) && IMPERATIVE_RE.test(t) || (IMPERATIVE_RE.test(t) && (!cur || ansTo !== cur))) {
        if (!(cur && ansTo !== cur && !closed(cur.text) && /^[a-záéíóúñ]/.test(t))) { newQ({ label: '', text: t, sub: false, ans: [] }); ansTo = null; lastNum = null; return 'q'; }
      }
      if (!cur) return 'x';   // teoría antes de las preguntas
      if (ansTo === cur) return ansLine(t);
      const toAns = !/^[a-záéíóúñ,;(]/.test(t) && (closed(cur.text) || l.gap || cur.text.length < 55);
      if (toAns) return ansLine(t);
      cur.text += ` ${t}`; cur.lis.push(li);
      return 'q';
    };
    const cls = lines.map(l => { li++; return step(l); });
    let out = markAt > 0 && qs.length > markAt ? qs.slice(markAt) : qs;
    // «Respondé las siguientes preguntas:» arriba de las numeradas: es la consigna general, no una pregunta
    if (out.some(q => q.label)) out = out.filter(q => q.label || q.ans.length || !/:\s*$/.test(q.text));
    qs.forEach(q => { if (!out.includes(q)) q.lis.forEach(i => { cls[i] = 'x'; }); });
    return { qs: out, zone, zoneHit, cls };
  }
  /** Clave para emparejar preguntas con respuestas: «1», «1b», «b». */
  function qaKeys(list) {
    let n = null;
    return list.map(x => {
      const lb = fold(x.label || '');
      const d = lb.match(/\d{1,3}/), r = lb.match(/^([ivx]{1,4})\s*[.)\-–]/), L = lb.match(/^([a-zñ])\s*[.)]/);
      if (d) { n = d[0]; return n; }
      if (r) { n = String(toNum(r[1].toUpperCase())); return n; }
      if (L) return `${x.sub === false || n == null ? '' : n}${L[1]}`;
      return null;
    });
  }
  /** Arma el texto final: solo preguntas, solo respuestas o las dos juntas. */
  function qaText(res, mode) {
    const qs = res.qs, zone = res.zone;
    const line = (x, t) => `${x.sub ? '   ' : ''}${x.label ? `${x.label} ` : ''}${t}`.replace(/\s+$/, '');
    if (mode === 'questions') return qs.map(x => line(x, x.text)).join('\n');
    const qk = qaKeys(qs), zk = qaKeys(zone.map(z => ({ ...z, sub: /^[a-zñ]\s*[.)]/i.test(z.label || '') ? true : false })));
    const byKey = new Map(); zone.forEach((z, i) => { if (zk[i] != null && !byKey.has(zk[i])) byKey.set(zk[i], z); });
    // las letras sueltas del solucionario («a) …») sirven para «1a» si las preguntas no tienen número
    const ansOf = (x, i) => { const inl = x.ans.join(' ').replace(/\s+/g, ' ').trim(); if (inl) return inl; const k = qk[i]; const z = k != null ? (byKey.get(k) || byKey.get(k.replace(/^\d+/, ''))) : null; return z ? z.text : ''; };
    if (mode === 'answers') {
      if (zone.length && !qs.some(x => x.ans.length)) return zone.map(z => `${z.label ? `${z.label} ` : ''}${z.text}`).join('\n');
      const used = new Set();
      const rows = qs.map((x, i) => { const a = ansOf(x, i); if (!a) return null; const k = qk[i]; if (k != null) used.add(byKey.get(k)); return line(x, a); }).filter(Boolean);
      zone.forEach(z => { if (!used.has(z)) rows.push(`${z.label ? `${z.label} ` : ''}${z.text}`); });
      return rows.join('\n');
    }
    const used = new Set();
    const rows = qs.map((x, i) => { const a = ansOf(x, i); const k = qk[i]; if (k != null && byKey.get(k)) used.add(byKey.get(k)); return `${line(x, x.text)}\n${x.sub ? '   ' : ''}   → ${a || '(sin respuesta)'}`; });
    const rest = zone.filter(z => !used.has(z));
    if (rest.length && qs.length) rows.push('', 'Otras respuestas:', ...rest.map(z => `${z.label ? `${z.label} ` : ''}${z.text}`));
    else if (rest.length) rows.push(...rest.map(z => `${z.label ? `${z.label} ` : ''}${z.text}`));
    return rows.join('\n');
  }
  /** ¿Hay respuestas? (debajo de las preguntas o en un apartado «Respuestas») */
  const qaHasAnswers = res => res.zone.length > 0 || res.qs.some(x => x.ans.length);
  /** Busca en TODO el documento un apartado «Respuestas» que tenga las de la actividad `num` («Respuestas … Actividad 3: …»). */
  function qaGlobal(lines, num, single) {
    for (let i = 0; i < lines.length; i++) {
      const am = lines[i].text.trim().match(ANS_HEAD_RE);
      if (!am || /^respuesta$/i.test(fold(am[1]))) continue;
      const r = qaExtract(lines.slice(i), num, num != null && !single);
      if (r.zone.length && (r.zoneHit || single)) return r;
    }
    return null;
  }
  /**
   * Plan C («volver a analizar por las actividades»): no depende de títulos numerados.
   * Busca los BLOQUES de trabajo (renglones «Actividades/Preguntas/Consignas…» o listas 1, 2, 3 / a, b, c que vuelven a empezar)
   * y a cada bloque le pone como título el renglón con cara de título más cercano de arriba.
   */
  function sectionsByWork(lines, numPages) {
    lines = cleanLines(lines).slice();
    // «TRABAJO PRÁCTICO» / «N° 3» partidos en dos renglones → uno solo
    for (let i = 0; i < lines.length - 1; i++) {
      const a = lines[i].text.trim(), b = lines[i + 1].text.trim();
      if (/^(?:trabajos?\s+pr[aá]cticos?|actividad|gu[ií]a|clase|unidad|tp)$/i.test(a) && /^(?:n\s?[°º.]?\s*)?(?:\d{1,3}|[ivxlc]{1,6})\b/i.test(b) && b.length < 90) lines.splice(i, 2, { ...lines[i], text: `${a} ${b}` });
    }
    // Encabezados que se repiten arriba de cada página («TP N° 5 - Geografía 3° año») no son títulos
    const firstOf = new Set(); { let pg = null, k = 0; lines.forEach((l, i) => { if (l.page !== pg) { pg = l.page; k = 0; } if (k++ < 2) firstOf.add(i); }); }
    const normH = t => fold(t).replace(/\d+|\b[ivxlc]{1,6}\b/g, '#').replace(/\s+/g, ' ').trim();
    const topCount = new Map(); firstOf.forEach(i => { const k = normH(lines[i].text); topCount.set(k, (topCount.get(k) || 0) + 1); });
    const running = i => firstOf.has(i) && (topCount.get(normH(lines[i].text)) || 0) >= 3;
    const sizes = lines.map(l => l.size).sort((a, b) => a - b), med = sizes[Math.floor(sizes.length / 2)] || 10;
    const lens = lines.map(l => l.text.length).sort((a, b) => a - b), medLen = lens[Math.floor(lens.length / 2)] || 60;
    const kindOf = t => {
      const m = t.match(ITEM_RE); if (!m || META_RE.test(t)) return null; const g = m.groups;
      if (g.n || g.n2) return { k: 'num', v: Number(g.n || g.n2) };
      if (g.r) return { k: 'num', v: toNum(g.r) };
      if (g.l || g.l2) return { k: 'let', v: (g.l || g.l2).toLowerCase().charCodeAt(0) - 96 };
      return null;
    };
    const isHead = t => {
      if (isLearnedNo(t)) return false;
      if (isLearnedYes(t) && t.length <= 140) return true;
      if (t.length > 110 || isIndexLine(t) || /[.;]$/.test(t)) return false;
      const x = t.replace(/^[\s•·*\-–—#]+/, '');
      for (const re of HEAD_RE) { const m = x.match(re); if (m) return !/\S\s+\d{1,3}\s*$/.test(m[2] || '') && !/^\d{1,3}\s*$/.test((m[2] || '').trim()); }   // «… 12» al final = índice
      if (t.length < 90 && /(?:^|[\s|·•\-–—:])(?:trabajos?\s*pr[aá]cticos?|t\.\s?p\.?|tp)\s*(?:n\s?[°º.]?\s*|no\.?\s*|nro\.?\s*)?\d{1,3}(?![\d\w])/i.test(t) && !/\b(?:como|vimos|ver|seg[uú]n|del|el|la)\s+(?:trabajo|tp)\b/i.test(t)) return true;   // título en medio del renglón
      return /^(?:trabajos?pr[aá]cticos?|t\.?p\.?)(?:n[°º.]?|no\.?)?\d{1,3}/i.test(x.replace(/\s+/g, ''));   // T R A B A J O  P R Á C T I C O
    };
    const blocks = []; let cur = null, lastIdx = -99, gap = 0;
    lines.forEach((l, i) => {
      const t = l.text.trim(); if (!t) return;
      if (isHead(t) && !running(i)) { cur = { start: i, end: i, n: 0, mark: true, head: true }; blocks.push(cur); gap = 0; return; }
      const mark = t.length < 70 && WORK_MARK_RE.test(t) && !ITEM_RE.test(t);
      if (mark && cur && cur.head && cur.n === 0) { gap = 0; return; }   // «Actividades» debajo de «TP 3»: es el mismo trabajo
      const k = mark ? null : kindOf(t);
      if (mark) { cur = { start: i, end: i, n: 0, mark: true }; blocks.push(cur); gap = 0; return; }
      if (k) {
        const restart = (k.k === 'num' && k.v === 1) || (k.k === 'let' && k.v === 1 && (!cur || gap > 3));
        if (!cur || (restart && cur.n > 0 && !(k.k === 'let' && cur.lastK === 'num' && gap <= 3))) { cur = { start: i, end: i, n: 0, mark: false }; blocks.push(cur); }
        cur.n++; cur.end = i; cur.lastK = k.k; lastIdx = i; gap = 0; return;
      }
      if (cur && isQuestionLine(t) && gap <= 3) { cur.n++; cur.end = i; gap = 0; return; }
      gap++;
      if (cur && gap > 12 && (cur.n > 0 || !cur.head)) cur = null;
    });
    // Solo bloques que piden algo (no las listas de la teoría)
    const good = blocks.filter(b => b.n >= 1 && (b.mark || lines.slice(b.start, b.end + 1).some(l => { const t = l.text.trim(); const m = t.match(ITEM_RE); const x = m ? m.groups.t : t; return isQuestionLine(x) || IMPERATIVE_RE.test(x) || /\?/.test(x); })));
    // Bloques pegados (marca «Actividades» + su lista) → uno solo
    const merged = [];
    for (const b of good) { const p = merged[merged.length - 1]; if (p && p.mark && p.n === 0 && b.start - p.end <= 3) { p.end = b.end; p.n = b.n; } else if (p && !b.mark && b.start - p.end <= 1 && b.n && p.lastK === 'let') { p.end = b.end; p.n += b.n; } else merged.push({ ...b }); }
    const work = merged.filter(b => b.n >= 1);
    if (!work.length) return { family: { id: 'work', label: 'Bloques de actividades' }, secs: [], preamble: 0 };
    // Título: el renglón con cara de título más cercano arriba del bloque (sin pasarse del bloque anterior)
    let prevEnd = -1;
    const starts = work.map(b => {
      let best = -1, bestS = 0;
      if (b.head) best = b.start, bestS = 3;
      else {
        // 1) un título de trabajo («TP 3», «Actividad 2»…) arriba; 2) si no, el renglón con cara de título de letra más grande (y más cerca)
        for (let i = b.start - 1; i > prevEnd && i >= b.start - 40; i--) if (isHead(lines[i].text.trim()) && !running(i)) { best = i; bestS = 3; break; }
        if (best < 0) {
          const cands = [];
          for (let i = b.start - 1; i > prevEnd && i >= b.start - 30; i--) { if (running(i) || INST_RE.test(lines[i].text.trim())) continue; const sc = titleScore(lines, i, med, medLen); if (sc) cands.push({ i, sc }); }
          b.cands = cands;
          if (cands.length) { const big = cands.reduce((m, c) => (lines[c.i].size > lines[m.i].size + 0.4 || (c.sc > m.sc && lines[c.i].size >= lines[m.i].size - 0.4) ? c : m)); best = big.i; bestS = big.sc; }
        }
      }
      const pe = prevEnd; prevEnd = b.end;
      return { b, ti: best, ts: bestS, pe };
    });
    // El tamaño de letra de los títulos de trabajo es el que más se repite: si un bloque tiene un candidato de ese tamaño, gana (no la portada)
    { const cnt = new Map(); starts.forEach(x => { if (x.ti >= 0 && x.ts < 3) { const z = Math.round(lines[x.ti].size * 2) / 2; cnt.set(z, (cnt.get(z) || 0) + 1); } });
      const mode = [...cnt.entries()].sort((a, b) => b[1] - a[1])[0];
      if (mode && mode[1] >= 2) starts.forEach(x => { if (x.ts < 3 && x.b.cands) { const c = x.b.cands.find(c => Math.abs(lines[c.i].size - mode[0]) < 0.5); if (c) { x.ti = c.i; x.ts = c.sc; } } }); }
    let n = 0;
    const secs = starts.map((x, k) => {
      // Sin título: la actividad empieza donde terminó la anterior (así incluye su texto/teoría), salteando el encabezado de la escuela
      let from = x.ti >= 0 ? x.ti : Math.max(0, x.pe + 1);
      if (x.ti < 0) while (from < x.b.start && INST_RE.test(lines[from].text.trim())) from++;
      const next = starts[k + 1]; const end = next ? (next.ti >= 0 ? next.ti - 1 : x.b.end) : Math.min(lines.length - 1, x.b.end + 6);
      let title = x.ti >= 0 ? lines[x.ti].text.trim().replace(/\s+/g, ' ') : (x.b.mark ? `${lines[x.b.start].text.trim().replace(/:$/, '')} (pág. ${lines[x.b.start].page})` : `Actividades (pág. ${lines[x.b.start].page})`);
      title = title.replace(/^(TRABAJOS?)(PR[AÁ]CTICOS?)(N[°º])?\s*/i, (m, a, b, c) => `${a} ${b} ${c ? c + ' ' : ''}`);
      { const sp = title.match(/^((?:\S\s){5,}\S)\s{2,}(.*)$/) || (/^(?:\S\s){5,}\S$/.test(title) ? [null, title, ''] : null); if (sp) { const num = (title.match(/(\d{1,3})/) || [])[1]; title = num ? `Trabajo práctico N° ${num}` : sp[1].replace(/\s/g, ''); } }
      let body = lines.slice(from + (x.ti >= 0 ? 1 : 0), end + 1);
      // «Trabajo práctico N° 3» solo → se le suma el subtítulo de abajo
      if (x.ts === 3 && /(?:\d{1,3}|[ivxlc]{1,6})\s*[:.\-–—]?\s*$/i.test(title) && body[0] && titleScore(lines, from + 1, med, medLen)) { title = `${title} — ${body[0].text.trim()}`; body = body.slice(1); }
      const sec = makeSection({ title, from: lines[from].page, to: lines[Math.max(from, end)].page, body, numPages });
      sec.num = ++n; sec._at = x.ti >= 0 ? x.ti : x.b.start;
      if (x.ti < 0) { const at = autoTitle(sec); if (at) sec.title = at; sec.autoTitle = true; }
      return sec;
    }).filter(s => s.items.length);
    secs.forEach((s, i) => { s.num = i + 1; });
    // «Geografía 3° A  TRABAJO PRÁCTICO N° 7…» → desde «TRABAJO PRÁCTICO»
    secs.forEach(s => { const k = s.title.search(/(?:trabajos?\s*pr[aá]cticos?|t\.\s?p\.|\btp)\s*(?:n\s?[°º.]?\s*|no\.?\s*|nro\.?\s*)?\d/i); if (k > 0) s.title = s.title.slice(k); });
    // Títulos repetidos («Actividad 1» en cada clase): se les suma el título de arriba («Clase 2: Los mapas — Actividad 1»)
    const cnt = new Map(); secs.forEach(s => { const k = fold(s.title); cnt.set(k, (cnt.get(k) || 0) + 1); });
    secs.forEach(s => {
      if ((cnt.get(fold(s.title)) || 0) < 2) return;
      const at = s._at;
      for (let i = at - 1; i >= 0 && i >= at - 60; i--) { const t = lines[i].text.trim(); if (t !== s.title && isHead(t) && !running(i) && fold(t).split(/\s/)[0] !== fold(s.title).split(/\s/)[0]) { s.title = `${t} — ${s.title}`.slice(0, 140); break; } }
    });
    secs.forEach(s => { delete s._at; });
    const firstPage = secs.length ? secs[0].from : null;
    return { family: { id: 'work', label: 'Bloques de actividades' }, secs, preamble: firstPage && firstPage > 1 ? firstPage - 1 : 0 };
  }
  /**
   * «Creá pendientes de "Émile Durkheim y El Poder…" y "KARL MARX: …"»: busca cada trabajo POR SU TÍTULO.
   * Compara palabras (sin tildes ni mayúsculas) con cada renglón del documento (o renglón + el de abajo, por si el subtítulo está aparte);
   * el trabajo va desde ese título hasta el próximo título (pedido o encontrado por la lectura normal).
   */
  function sectionsByTitles(lines, numPages, wanted) {
    const ls = cleanLines(lines);
    if (!ls.length) return { secs: wanted.map(() => null), missing: wanted.slice() };
    const sizes = ls.map(l => l.size).sort((a, b) => a - b), med = sizes[Math.floor(sizes.length / 2)] || 10;
    const tok = t => fold(t).replace(/[^a-z0-9ñ ]+/g, ' ').split(/\s+/).filter(w => w.length >= 3);
    const sim = (a, b) => { const A = new Set(tok(a)), B = new Set(tok(b)); if (!A.size || !B.size) return 0; let c = 0; A.forEach(x => { if (B.has(x)) c++; }); return (2 * c) / (A.size + B.size); };
    const hasWorkAfter = i => ls.slice(i + 1, i + 70).some(l => { const m = l.text.trim().match(ITEM_RE); return m && (m.groups.n || m.groups.l || m.groups.l2); });
    // Títulos de la lectura normal (sirven de límite entre trabajos)
    const heads = new Map();
    const base = buildSections(lines, numPages);
    base.secs.forEach(s => { const ft = fold(s.title); const i = ls.findIndex(l => { const f = fold(l.text.trim()); return f.length > 3 && ft.startsWith(f.slice(0, 50)); }); if (i >= 0 && !heads.has(i)) heads.set(i, { w: null }); });
    // Cada título pedido: el renglón que más se le parece (prefiere letra grande y que tenga preguntas abajo)
    const cands = [];
    wanted.forEach((w, wi) => {
      ls.forEach((l, i) => {
        const t = l.text.trim(); if (t.length < 3 || t.length > 200 || isIndexLine(t)) return;
        const one = sim(w, t), nx = ls[i + 1] ? ls[i + 1].text.trim() : '';
        const two = nx && nx.length < 120 ? sim(w, `${t} ${nx}`) : 0;
        let sc = Math.max(one, two);
        if (sc < 0.5) return;
        if (ITEM_RE.test(t) || isQuestionLine(t)) sc -= 0.3;
        if (l.size > med * 1.1) sc += 0.08;
        if (!hasWorkAfter(i)) sc -= 0.25;
        cands.push({ wi, i, sc, two: two > one + 0.05, text: two > one + 0.05 ? `${t} - ${nx}` : t });
      });
    });
    cands.sort((a, b) => b.sc - a.sc || b.i - a.i);
    const usedW = new Set(), usedL = new Set();
    for (const c of cands) {
      if (c.sc < 0.6 || usedW.has(c.wi) || usedL.has(c.i)) continue;
      usedW.add(c.wi); usedL.add(c.i); if (c.two) usedL.add(c.i + 1);
      heads.set(c.i, { w: c.wi, two: c.two, text: c.text });
      if (c.two) heads.delete(c.i + 1);
    }
    const idx = [...heads.keys()].sort((a, b) => a - b);
    const secs = wanted.map(() => null);
    idx.forEach((i, k) => {
      const hd = heads.get(i); if (hd.w == null) return;
      const end = (k + 1 < idx.length ? idx[k + 1] : ls.length) - 1;
      const sec = makeSection({ title: hd.text.replace(/\s+/g, ' ').replace(/:$/, ''), from: ls[i].page, to: ls[Math.max(i, end)].page, body: ls.slice(i + (hd.two ? 2 : 1), end + 1), numPages });
      sec.num = hd.w + 1;
      secs[hd.w] = sec;
    });
    return { secs, missing: wanted.filter((w, wi) => !secs[wi]) };
  }
  /** Otras formas de leer el mismo documento (para «¿sigue mal? probá…»). */
  function altReadings(lines, numPages) {
    const out = [];
    const w = sectionsByWork(lines, numPages); if (w.secs.length) out.push({ key: 'work', label: 'por bloques de actividades/preguntas', r: w });
    const extra = [FAMILIES[1], FAMILIES[0], { id: 'clase', label: 'Clase', re: 'clases?' }, FAMILIES[2], { id: 'uni', label: 'Unidad', re: 'unidad(?:es)?' }, familyFor('consigna'), familyFor('ejercicio'), FAMILIES[3]];
    for (const f of extra) {
      try { const r = buildSections(lines, numPages, f); if (r.secs.length && r.secs.some(s => s.items.length)) out.push({ key: f.id, label: `por títulos «${f.label}»`, r: { ...r, family: f } }); } catch (e) { /* sigue */ }
    }
    const t = buildSections(lines, numPages); if (t.secs.length) out.push({ key: 'auto', label: 'como lo leí la primera vez', r: t });
    // sin repetidos (misma cantidad y mismos títulos)
    const sig = r => `${r.secs.length}|${r.secs.map(s => `${s.title}@${s.from}`).join('|')}`;
    const seen = new Set();
    return out.filter(o => { const k = sig(o.r); if (seen.has(k)) return false; seen.add(k); return true; });
  }
  /** Plan B: cortar cada N páginas. */
  function sectionsByPages(lines, numPages, n, baseName) {
    lines = cleanLines(lines);
    const out = []; n = Math.max(1, Math.round(n) || 1);
    for (let a = 1, k = 1; a <= numPages; a += n, k++) {
      const b = Math.min(numPages, a + n - 1);
      const chunk = lines.filter(l => l.page >= a && l.page <= b);
      const g = guessDocTitle(chunk);   // el título del trabajo de esas páginas, si tiene uno
      const sec = makeSection({ title: g ? g.t : `${baseName} — parte ${k}`, from: a, to: b, body: g ? chunk.slice(g.i + 1) : chunk, numPages });
      if (!g) { const at = autoTitle(sec); if (at) sec.title = at; sec.autoTitle = true; }
      out.push(sec);
    }
    return out;
  }

  /* ---------------- Dividir el PDF (pdf-lib) ---------------- */
  async function splitPdf(bytes, ranges) {
    try { if (!window.PDFLib) await loadScript(PDFLIB); } catch (e) { throw new Error('No se pudo cargar pdf-lib (hace falta internet para dividir el PDF).'); }
    const src = await window.PDFLib.PDFDocument.load(bytes.slice(0), { ignoreEncryption: true });
    const out = [];
    for (const [a, b] of ranges) {
      const doc = await window.PDFLib.PDFDocument.create();
      const idx = []; for (let p = a; p <= b; p++) idx.push(p - 1);
      const pages = await doc.copyPages(src, idx);
      pages.forEach(p => doc.addPage(p));
      out.push(await doc.save());
    }
    return out;
  }
  const safeName = s => String(s).replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 90) || 'Trabajo';
  const extOf = f => U.extOf((f && f.name) || '');
  const docKindOfFile = f => {
    if (!f) return null;
    if (f.type === 'application/pdf' || extOf(f) === 'pdf') return 'pdf';
    if (extOf(f) === 'docx' || f.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') return 'docx';
    if (['txt', 'md'].includes(extOf(f)) || f.type === 'text/plain') return 'txt';
    if (extOf(f) === 'doc') return 'doc';
    return null;
  };
  const docKindOfRef = r => {
    if (!r) return null;
    if (r.kind === 'note') return 'note';
    if (r.kind !== 'file') return null;
    const f = S.get('files', r.id); if (!f || f.type !== 'file') return null;
    return docKindOfFile({ name: f.name, type: f.mime });
  };
  const subjectAround = folderId => { const p = D.folderPath(folderId); for (let i = p.length - 1; i >= 0; i--) if (p[i].isSubject) return p[i].id; return folderId || null; };

  /* =====================================================================
     3. ENTENDER PEDIDOS EN ESPAÑOL (reglas, sin IA)
     ===================================================================== */
  /** Minúsculas y sin tildes, CONSERVANDO la longitud (los índices sirven para el texto original). */
  const fold = s => String(s || '').toLowerCase().replace(/[áàâä]/g, 'a').replace(/[éèêë]/g, 'e').replace(/[íìîï]/g, 'i').replace(/[óòôö]/g, 'o').replace(/[úùûü]/g, 'u').replace(/ñ/g, 'n');
  const NUMW = { un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, quince: 15, veinte: 20, treinta: 30 };
  const WD = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
  const MONTH_RE = `(${MONTHS.join('|')}|setiembre)`;

  /** Busca fecha y hora en un pedido. Devuelve {date, time, spans} (spans = partes usadas). */
  function parseWhen(raw, today = U.today()) {
    const f = fold(raw);
    const spans = []; let date = null, time = null;
    const take = (m, val) => { spans.push([m.index, m.index + m[0].length]); return val; };
    const tryRe = (re, fn) => { if (date) return; const m = f.match(re); if (m) { const v = fn(m); if (v) date = take(m, v); } };
    tryRe(/\b(?:el\s+|para\s+el\s+|hasta\s+el\s+)?(\d{1,2})\s*[\/-]\s*(\d{1,2})(?:\s*[\/-]\s*(\d{4}|\d{2}))?(?![\d:])/, m => mkDate(+m[1], +m[2], m[3], true));
    tryRe(new RegExp(`\\b(?:el\\s+|para\\s+el\\s+|hasta\\s+el\\s+)?(\\d{1,2})\\s+(?:de\\s+)?${MONTH_RE}(?:\\s+(?:de|del)\\s+(\\d{4}))?`), m => mkDate(+m[1], m[2] === 'setiembre' ? 9 : MONTHS.indexOf(m[2]) + 1, m[3], true));
    tryRe(/\b(?:para\s+)?pasado\s+manana\b/, () => U.addDays(today, 2));
    tryRe(/\b(?:para\s+)?(?<!la\s)(?<!por\s)manana\b/, () => U.addDays(today, 1));
    tryRe(/\b(?:para\s+)?hoy\b/, () => today);
    tryRe(/\b(?:en|dentro\s+de)\s+(\d{1,3}|un|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|quince|veinte|treinta)\s+(dias?|semanas?|mes(?:es)?)\b/, m => {
      const n = /^\d+$/.test(m[1]) ? +m[1] : NUMW[m[1]];
      if (m[2].startsWith('dia')) return U.addDays(today, n);
      if (m[2].startsWith('semana')) return U.addDays(today, n * 7);
      const d = U.parseISO(today); d.setMonth(d.getMonth() + n); return U.toISO(d);
    });
    tryRe(/\b(?:la\s+)?(?:semana\s+que\s+viene|proxima\s+semana)\b/, () => U.addDays(today, 7));
    tryRe(/\b(?:para\s+)?(?:el\s+|este\s+)?(?:proximo\s+)?(lunes|martes|miercoles|jueves|viernes|sabado|domingo)(?:\s+que\s+viene|\s+proximo)?\b/, m => {
      const want = WD.indexOf(m[1]), cur = U.parseISO(today).getDay();
      let diff = (want - cur + 7) % 7; if (diff === 0) diff = 7;
      return U.addDays(today, diff);
    });
    // Hora
    const tm = f.match(/\b(?:a\s+las?|tipo|desde\s+las?|a\s+eso\s+de\s+las?)\s+(\d{1,2})(?:[:.](\d{2}))?(?:\s*(?:hs?\b\.?|horas?\b))?(?:\s*(am|pm)\b|\s+de\s+la\s+(manana|tarde|noche))?/)
      || f.match(/\b(\d{1,2}):(\d{2})(?:\s*(?:hs?\b\.?))?(?:\s*(am|pm)\b)?/)
      || f.match(/\b(\d{1,2})\s*(?:hs\b|h\b|horas\b)()(?:\s*(am|pm)\b)?/)
      || f.match(/\b(\d{1,2})\s*(am|pm)\b/);
    if (tm) {
      let hh = +tm[1]; const mm = tm[2] && /^\d+$/.test(tm[2]) ? +tm[2] : 0;
      const mer = [tm[3], tm[4], tm[2]].find(x => x && /^(am|pm|manana|tarde|noche)$/.test(x));
      if ((mer === 'pm' || mer === 'tarde' || mer === 'noche') && hh < 12) hh += 12;
      if (mer === 'am' && hh === 12) hh = 0;
      if (hh <= 23 && mm <= 59) { time = `${pad(hh)}:${pad(mm)}`; take(tm); }
    }
    // Franja del día sin hora exacta: «a la tarde», «por la mañana», «a la noche»
    let part = null;
    if (!time) { const pm = f.match(/\b(?:a|por|de|en)\s+la\s+(manana|tarde|noche)\b/); if (pm) { part = { manana: 'mañana', tarde: 'tarde', noche: 'noche' }[pm[1]]; take(pm); } }
    return { date, time, part, spans };
  }
  const cutSpans = (raw, spans) => {
    let out = raw;
    for (const [a, b] of [...spans].sort((x, y) => y[0] - x[0])) out = `${out.slice(0, a)} ${out.slice(b)}`;
    return out;
  };
  const CREATE_VERB = /\b(?:cre(?:a|ame|ar|ate)|agend(?:a|ame|ar)|anot(?:a|ame|ar)|hac(?:e|eme|er)|pon(?:e|eme|er)|agreg(?:a|ame|ar)|anad(?:i|ime|ir)|record(?:a|ame|ar)|guard(?:a|ame|ar)|nuev[oa]|quiero|necesito|arm(?:a|ame|ar)|program(?:a|ame|ar)|marc(?:a|ame|ar))\b/;
  const FIND_VERB = /\b(?:abr(?:i|ime|ir|e)|busc(?:a|ame|ar)|encontr(?:a|ame|ar)|mostr(?:a|ame|ar)|pas(?:a|ame|ar)|mand(?:a|ame|ar)|envi(?:a|ame|ar)|dame|descarg(?:a|ame|ar)|donde\s+(?:esta|estan|tengo|guarde)|quiero\s+ver|necesito\s+(?:el|la|los|las|mi|mis)|ver\s+(?:el|la|los|las|mi|mis))\b/;
  const EVENT_WORD = /\b(?:evento|recordatorio|recordame|recordar|agend\w*|calendario|turno|cita|reunion|cumple\w*|examen|parcial|final|clase|charla|oral)\b/;
  const TASK_WORD = /\b(?:pendiente|tarea|tp|t\.p\.|trabajo\s+practico|practico|actividad|entrega|monografia|informe|guia)\b/;
  const AGENDA_RE = /\b(?:que\s+(?:tengo|hay|entrego|me\s+toca|vence|debo)|mis\s+(?:pendientes|tareas|eventos|entregas)|(?:mi|la)\s+agenda|que\s+tengo\s+que\s+(?:hacer|entregar|estudiar))\b/;
  const HELP_RE = /^\s*(?:ayuda|help|\?+|hola|buenas|que\s+(?:podes|sabes|puedes)\s+hacer|como\s+(?:funciona|te\s+uso)|comandos?)\b/;
  /** Comandos con «/». names[0] es el principal; el resto, sinónimos. */
  const COMMANDS = [
    { names: ['menu', 'comandos'], desc: 'Lista de todos los comandos' },
    { names: ['help', 'ayuda'], desc: 'Te pregunto en qué necesitás ayuda' },
    { names: ['newdate', 'nuevafecha'], arg: '<qué y cuándo>', desc: 'Crea una fecha nueva en el calendario', ex: '/newdate parcial de historia el viernes a las 10' },
    { names: ['movedate', 'moverfecha'], arg: '<qué> a <cuándo>', desc: 'Mueve una fecha (o un día entero) a otro día', ex: '/movedate TP 4 a la semana que viene' },
    { names: ['deldate', 'borrarfecha'], arg: '<qué>', desc: 'Borra una fecha del calendario', ex: '/deldate parcial de historia' },
    { names: ['newtask'], arg: '<qué y para cuándo>', desc: 'Crea un pendiente', ex: '/newtask informe de química para el viernes' },
    { names: ['actividades'], arg: '<desde> a <hasta>', desc: 'Un pendiente por actividad de un PDF, con consignas, preguntas y el PDF adjunto', ex: '/actividades 2 a 8' },
    { names: ['pomodoro'], arg: '[pendiente o materia] [tiempo]', desc: 'Empieza un Pomodoro: te pregunto con qué pendiente o materia y cuánto tiempo (si no lo pusiste)', ex: '/pomodoro matemática 1 hora' },
    { names: ['respuestas'], arg: '[actividad N] [del pdf…]', desc: 'Te paso SOLO las respuestas de una actividad (de un PDF, Word o texto)', ex: '/respuestas actividad 3 del pdf de biología' },
    { names: ['preguntas'], arg: '[actividad N] [del pdf…]', desc: 'Te paso SOLO las preguntas de una actividad', ex: '/preguntas tp 2' },
    { names: ['newfolder', 'carpeta'], arg: '<nombre> [en <carpeta>]', desc: 'Crea una carpeta', ex: '/newfolder Biología en Mi unidad' },
    { names: ['newnote', 'nota'], arg: '<título>: <texto>', desc: 'Crea una nota', ex: '/newnote Ideas: repasar mitosis' },
    { names: ['mover'], arg: '<archivo> a <carpeta>', desc: 'Mueve un archivo, nota o carpeta a otra carpeta', ex: '/mover pdf de biología a Historia' },
    { names: ['borrar'], arg: '<archivo, nota, carpeta o pendiente>', desc: 'Borra algo (siempre te pregunto antes)', ex: '/borrar foto del pizarrón' },
    { names: ['agenda'], arg: '[días | hoy | mañana | mes]', desc: 'Lo que tenés que hacer en las próximas 2 semanas, con los pendientes y sus adjuntos', ex: '/agenda' },
    { names: ['hoy'], desc: 'Lo que vence hoy (y lo atrasado)' },
    { names: ['pendientes', 'tareas'], desc: 'Todos tus pendientes sin terminar, con sus adjuntos' },
    { names: ['rwiki', 'wiki', 'wikipedia'], arg: '<pregunta>', desc: 'Responde preguntas con la información de Wikipedia', ex: '/rwiki ¿cuándo fue la Revolución de Mayo?' },
    { names: ['analizar', 'analiza', 'coherencia'], arg: '[texto o nombre de una nota]', desc: 'Analiza un texto: ideas clave, resumen, coherencia y preguntas de repaso', ex: '/analizar' },
    { names: ['resumir', 'resumen'], arg: '[texto]', desc: 'Resume un texto (o el último que analizamos)' },
    { names: ['preguntar', 'pregunta'], arg: '<pregunta>', desc: 'Responde una pregunta sobre el último texto o artículo', ex: '/preguntar ¿quién presidió la Primera Junta?' },
    { names: ['dictar'], arg: '[texto]', desc: 'Manda un texto (o el último analizado) a DictadoXD' },
    { names: ['buscar', 'abrir'], arg: '<palabras>', desc: 'Busca archivos, enlaces, notas y pendientes', ex: '/buscar pdf de biología' },
    { names: ['evento', 'agendar'], arg: '<qué y cuándo>', desc: 'Crea un evento en el Calendario', ex: '/evento parcial de historia el viernes a las 10' },
    { names: ['tarea', 'pendiente'], arg: '<qué y para cuándo>', desc: 'Crea un pendiente', ex: '/tarea TP 4 de biología para el 20/12, 15 preguntas' },
    { names: ['dividir', 'pdf'], desc: 'Convierte un PDF con todos los trabajos en pendientes' },
    { names: ['reanalizar', 'releer'], desc: 'Vuelve a leer el último PDF de otra forma (las veces que quieras)' },
    { names: ['corregir', 'enseñar', 'ensenar'], desc: 'Me corregís (qué es título, qué es pregunta) y lo aprendo para los próximos PDF' },
    { names: ['horario', 'clases', 'diasdeclase'], arg: '[tu horario]', desc: 'Marca qué días tenés cada materia (en sus carpetas del Spacebook)', ex: '/horario Matemática: lunes y miércoles' },
    { names: ['quehago', 'quehacer', 'siguiente', 'ahora'], desc: '¿Qué pendiente hago ahora? Te aconsejo y te explico por qué' },
    { names: ['plan', 'plandeestudio', 'organizar'], arg: '[horas por día]', desc: 'Plan de estudio: cómo repartir los próximos pendientes día por día', ex: '/plan 3' },
    { names: ['vacaciones', 'happynewyear', 'vacations', 'nuevoano'], desc: 'Borra lo del año (materias, horarios, pendientes…) menos lo marcado «respaldo»' },
    { names: ['renamepet', 'nenamepet', 'renombrar'], arg: '[nombre nuevo]', desc: 'Le cambiás el nombre a tu asistente (el que aparece en el chat)', ex: '/renamepet Copito' },
    { names: ['limpiar'], desc: 'Borra la conversación (no borra nada de lo creado)' },
  ];
  /** Nombre del asistente en el chat (grande y chico). Se cambia con /renamepet. */
  const asName = () => (String(DX.store.setting('assistantName', '') || '').trim() || 'BunnyBuddy');
  DX.assistantName = asName;
  DX.store.on(ch => { if (ch.has('settings:assistantName')) document.querySelectorAll('.as-name').forEach(el => { el.textContent = asName(); }); });
  const findCommand = name => { const n = fold(name); return COMMANDS.find(c => c.names.includes(n)) || null; };

  /* ---------- Horario de clases: «Lunes: • Sociología (3 horas)…» o «Matemática: lunes y miércoles» → días por materia ---------- */
  const WD_NUM = { domingo: 0, lunes: 1, martes: 2, miercoles: 3, jueves: 4, viernes: 5, sabado: 6 };
  const WD_ALT = '(lunes|martes|miercoles|jueves|viernes|sabados?|domingos?)';
  const wdNum = w => WD_NUM[fold(w).replace(/^(sabado|domingo)s$/, '$1')];
  const SCHED_SKIP = /^(?:recreo|almuerzo|descanso|break|merienda|hora\s+libre|libre|entrada|salida|ingreso|horario|turno|curso|division|nota|obs|prof|aula|feriado)/;
  const SUBJ_ACCENTS = { ingles: 'inglés', matematica: 'matemática', matematicas: 'matemáticas', quimica: 'química', geografia: 'geografía', biologia: 'biología', fisica: 'física', economia: 'economía', politica: 'política', sociologia: 'sociología', comunicacion: 'comunicación', ciudadania: 'ciudadanía', educacion: 'educación', filosofia: 'filosofía', psicologia: 'psicología', tecnologia: 'tecnología', informatica: 'informática', computacion: 'computación', musica: 'música', construccion: 'construcción', practicas: 'prácticas', practica: 'práctica', artistica: 'artística', plastica: 'plástica', etica: 'ética', programacion: 'programación', administracion: 'administración', gestion: 'gestión', frances: 'francés', aleman: 'alemán', biologica: 'biológica', fisicoquimica: 'fisicoquímica', catedra: 'cátedra', organizacion: 'organización', produccion: 'producción', investigacion: 'investigación', metodologia: 'metodología', antropologia: 'antropología', geometria: 'geometría', algebra: 'álgebra', analisis: 'análisis', lengua: 'lengua', taller: 'taller', expresion: 'expresión', energia: 'energía', salud: 'salud' };
  /** «Ingles» → «Inglés», «matematicas» → «Matemáticas» (para crear la materia bien escrita). */
  function prettySubject(s) {
    const t = String(s || '').replace(/[a-záéíóúñü]+/gi, w => { const r = SUBJ_ACCENTS[w.toLowerCase()]; return !r ? w : w[0] === w[0].toUpperCase() ? r[0].toUpperCase() + r.slice(1) : r; });
    return t ? t[0].toUpperCase() + t.slice(1) : t;
  }
  /** Saca viñetas, horas y cargas horarias: «• Sociologia (3 horas)» → «Sociologia». */
  function cleanSubject(s) {
    return String(s || '').replace(/^[\s•·▪◦●○■□➢➤►\-–—*+>]+/, '').replace(/^\d{1,2}\s*[).°-]\s+/, '')
      .replace(/\([^)]*\)/g, ' ')
      .replace(/\d{1,2}(?:[:.]\d{2})?\s*(?:hs?|am|pm)?\s*(?:a|-|–|hasta)\s*\d{1,2}(?:[:.]\d{2})?\s*(?:hs?\.?|horas|am|pm)?/gi, ' ')
      .replace(/[-–,:;]?\s*\d+(?:[.,]\d+)?\s*(?:horas?|hs\.?|hrs?\.?|h\.?|m[oó]dulos?)(?![a-záéíóúñ])/gi, ' ')
      .replace(/\d{1,2}[:.]\d{2}\s*(?:hs?\.?|am|pm|a\.\s?m\.|p\.\s?m\.)?/gi, ' ')
      .replace(/\s+/g, ' ').replace(/^[\s,;:.\-–]+|[\s,;:.\-–]+$/g, '').trim();
  }
  /** Lee un horario. Devuelve { entries: [{ name, days }], heads, strong } (strong = seguro que es un horario). */
  function parseSchedule(text) {
    const map = new Map(); let cur = null, heads = 0, inline = 0;
    const add = (raw, days) => {
      const name = cleanSubject(raw); const k = fold(name).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
      if (k.length < 3 || !/[a-z]{3}/.test(k) || SCHED_SKIP.test(k) || new RegExp(`^${WD_ALT}$`).test(k) || name.length > 70) return;
      const key = k.split(' ').map(w => w.replace(/(?<=..)s$/, '')).join(' ');
      const e = map.get(key) || { name, days: new Set() }; days.forEach(d => e.days.add(d)); map.set(key, e);
    };
    const DAY_RE = /(lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bados?|domingos?)(?![a-záéíóúñ])/gi;
    // Texto todo pegado («Lunes:• SociologíaMartes:• Geografía»): un renglón por viñeta y por «Día:»
    const src = String(text || '').replace(/[ \t]*[•▪◦●][ \t]*/g, '\n• ')
      .replace(/([^\s\n])[ \t]*((?:Lunes|Martes|Mi[eé]rcoles|Jueves|Viernes|S[aá]bado|Domingo|LUNES|MARTES|MI[EÉ]RCOLES|JUEVES|VIERNES|S[AÁ]BADO|DOMINGO)[ \t]*:)/g, '$1\n$2');
    for (const line of src.split(/\r?\n/)) {
      const t = line.trim(); if (!t) continue;
      const f = fold(t);
      const head = f.match(new RegExp(`^[\\s•·\\-*]*${WD_ALT}(?![a-z])\\s*[:.\\-–]?\\s*(.*)$`));
      if (head && !/^\d/.test(head[2]) && !/^(?:y|e|a|al|,)\s/.test(head[2]) && !new RegExp(`^${WD_ALT}`).test(head[2]) && !/\b(?:los|todos|cada)\b/.test(head[2])) {
        cur = wdNum(head[1]); heads++;                       // «Lunes:» → sus materias abajo (o en la misma línea, separadas por comas)
        const rest = t.slice(t.length - head[2].length).trim();
        if (rest) rest.split(/\s*[,;/]\s*|\s+[•·]\s*|\s+-\s+/).forEach(x => add(x, [cur]));
        continue;
      }
      const found = [...t.matchAll(DAY_RE)];
      if (found.length && found.some(m => /^\s*\d/.test(t.slice(m.index + m[0].length)) || /\d{1,2}\s*\/\s*\d{1,2}/.test(t))) continue;   // «Martes 15 de marzo: …» es una fecha, no un horario
      if (found.length) {                                   // «Matemática: lunes y miércoles», «tengo historia los jueves»
        const days = [...new Set(found.map(m => wdNum(m[1])))].filter(d => d != null);
        let name;
        const c = t.indexOf(':');
        if (c > 0) { const L = t.slice(0, c), R = t.slice(c + 1); DAY_RE.lastIndex = 0; name = DAY_RE.test(L) ? R : L; DAY_RE.lastIndex = 0; }
        else name = t.slice(0, found[0].index);
        name = name.replace(/^\W*(?:(?:yo\s+)?(?:tengo|tenemos|curso|cursamos|me\s+toca|nos\s+toca|hay)\s+)?(?:clases?\s+de\s+)?/i, '')
          .replace(/\s+(?:todos\s+)?(?:los|el|las|cada)(?:\s+d[ií]as?)?\s*$/i, '').replace(/\s+(?:los|el)\s*$/i, '');
        if (days.length && name.trim()) { add(name, days); inline++; }
        continue;
      }
      if (cur != null && !/:\s*\S/.test(t)) add(t, [cur]);  // materia debajo de «Lunes:»
      else if (cur != null && /:/.test(t)) { const L = fold(t.split(':')[0]); if (!SCHED_SKIP.test(L.trim())) add(t, [cur]); }
    }
    const entries = [...map.values()].map(e => ({ name: e.name, days: [...e.days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)) }));
    return { entries, heads, inline, strong: entries.length >= 2 && (heads >= 2 || inline >= 2) };
  }
  /** «de la actividad 2 a la 8», «actividades 2, 3 y 5», «TP 4 del pdf» → {word, from, to, list, multi} */
  const FAMW = '(actividad(?:es)?|act\\.?|trabajos?\\s+practicos?|tps?|t\\.\\s?p\\.?|guias?|ejercicios?|ejercitacion(?:es)?|unidad(?:es)?|consignas?|modulos?|capitulos?|tareas?|trabajos?|clases?|temas?|semanas?|ejes?)';
  const RN = '(?:n\\s?[°º.]?\\s*|numero\\s+|nro\\.?\\s*)?';
  function parseRange(raw) {
    const f = fold(raw);
    let m = f.match(new RegExp(`\\b${FAMW}\\s*(?:de(?:sde)?\\s+)?(?:la|el|los|las)?\\s*${RN}(\\d{1,3})\\s*(?:a|al|hasta|-|–)\\s*(?:la|el)?\\s*(?:${FAMW}\\s*)?${RN}(\\d{1,3})\\b`));
    if (m) { const a = +m[2], b = +m[4]; if (a !== b && Math.abs(a - b) <= 60) return { word: m[1], from: Math.min(a, b), to: Math.max(a, b), multi: true }; }
    // «los tp del pdf de geografía desde el 1 al 5»: palabras en el medio
    m = f.match(new RegExp(`\\b${FAMW}\\b[^\\d]{0,80}?\\b(?:desde|del?|entre)\\s+(?:el\\s+|la\\s+|los\\s+|las\\s+)?(?:${FAMW}\\s*)?${RN}\\d{1,3}\\s*(?:a|al|hasta(?:\\s+el|\\s+la)?|y|-|–)\\s*(?:el\\s+|la\\s+)?(?:${FAMW}\\s*)?${RN}\\d{1,3}\\b`));
    if (m) { const ns = m[0].match(/\d{1,3}/g).map(Number); const a = ns[ns.length - 2], b = ns[ns.length - 1]; if (a !== b && Math.abs(a - b) <= 60) return { word: m[1], from: Math.min(a, b), to: Math.max(a, b), multi: true }; }
    // «del 1 al 5 de los tp»
    m = f.match(new RegExp(`\\b(?:desde|del?)\\s+(?:el\\s+|la\\s+)?(\\d{1,3})\\s*(?:a|al|hasta(?:\\s+el|\\s+la)?|-|–)\\s*(?:el\\s+|la\\s+)?(\\d{1,3})\\b[^\\d]{0,40}?\\b${FAMW}`));
    if (m) { const a = +m[1], b = +m[2]; if (a !== b && Math.abs(a - b) <= 60) return { word: m[3], from: Math.min(a, b), to: Math.max(a, b), multi: true }; }
    m = f.match(new RegExp(`\\b${FAMW}\\s*${RN}(\\d{1,3}(?:\\s*(?:,|y|e)\\s*(?:la\\s+|el\\s+)?\\d{1,3})+)\\b`));
    if (m) { const list = [...new Set(m[2].match(/\d{1,3}/g).map(Number))].sort((a, b) => a - b); if (list.length >= 2) return { word: m[1], list, from: list[0], to: list[list.length - 1], multi: true }; }
    m = f.match(new RegExp(`\\b${FAMW}\\s*${RN}(\\d{1,3})\\b`));
    if (m && !/^tareas?$/.test(m[1])) return { word: m[1], from: +m[2], to: +m[2], multi: false };
    return null;
  }
  const DOC_WORDS = /\b(?:pdf|documento|cuadernillo|archivo|apunte|word|docx|del?\s+(?:la\s+)?guia|que\s+(?:te\s+)?(?:pase|mande|subi)|que\s+(?:esta|estan)\s+en)\b/;
  const B = DX.brain;

  /** Limpia un pedido para quedarse con el nombre del evento o pendiente. */
  function cleanTitle(raw, kind) {
    let t = ` ${raw} `;
    t = t.replace(/\b(?:por\s+favor|porfa|porfis|gracias)\b/gi, ' ');
    t = t.replace(/^\s*(?:(?:hola|che|asistente|oye)[\s,!]+)*/i, ' ');
    t = t.replace(/^\s*(?:(?:me\s+)?(?:pod[eé]s|podr[ií]as|puedes)\s+)?/i, ' ');
    const fT = fold(t); const m = fT.match(/^\s*(?:(?:cre(?:a|ame|ar|ate)|agend(?:a|ame|ar)|anot(?:a|ame|ar)|hac(?:e|eme|er)|pon(?:e|eme|er)|agreg(?:a|ame|ar)|anad(?:i|ime|ir)|record(?:a|ame|ar)|guard(?:a|ame|ar)|quiero|necesito|arm(?:a|ame|ar)|program(?:a|ame|ar)|marc(?:a|ame|ar))\b\s*)+/);
    if (m) t = ` ${t.slice(m[0].length)}`;
    for (let i = 0; i < 3; i++) {
      const g = fold(t);
      const lead = g.match(/^\s*(?:(?:un|una|el|la|los|las|nuevo|nueva|que|de|del|para|sobre|llamad[oa]|titulad[oa]|con\s+(?:el\s+)?(?:titulo|nombre)|:|-|,)\s+)+/)
        || (kind === 'event' ? g.match(/^\s*(?:evento|recordatorio)\b(?:\s+(?:de|del|para|que\s+diga|sobre|llamado)\b)?/) : g.match(/^\s*(?:pendiente|tarea)\b(?:\s+(?:de|del|para|que\s+diga|sobre|llamad[oa])\b)?/));
      if (lead && lead[0].trim()) t = ` ${t.slice(lead[0].length)}`;
    }
    t = t.replace(/\b(?:en|al|a)\s+(?:el\s+|mi\s+)?(?:calendario|agenda|pendientes)\b/gi, ' ');
    t = t.replace(/\s+/g, ' ').trim();
    for (let i = 0; i < 4; i++) t = t.replace(/[\s,;:.-]+(?:para|el|la|de|del|a|al|en|y|que|con|las?|hasta)$/i, '').replace(/^[\s,;:.-]+|[\s,;:.-]+$/g, '');
    return t ? t[0].toUpperCase() + t.slice(1) : '';
  }
  /** ¿Menciona una materia o carpeta? (para el color del evento o la categoría del pendiente) */
  function mentionedCategory(raw) {
    const f = ` ${fold(raw)} `;
    const cats = DX.taskCats ? DX.taskCats.categories() : D.subjects();
    let best = null;
    for (const c of cats) {
      const n = fold(c.name).trim(); if (n.length < 3) continue;
      if (new RegExp(`[^a-z0-9]${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^a-z0-9]`).test(f) && (!best || n.length > fold(best.name).length || (c.isSubject && !best.isSubject))) best = c;
    }
    return best;
  }

  /* ---------------- Búsqueda de archivos, notas, carpetas y pendientes ---------------- */
  const STOP = new Set('a al algo alguna alguno con como cual de del donde el en es esa ese eso esta este esto la las le lo los me mi mis para por que se si sin su sus te tengo tenes un una uno unos unas y ya yo vos guarde guardé subi subí ahi aca alli hay quiero necesito ver dame archivo archivos documento documentos cosa cosas favor porfa porfis'.split(' '));
  const VERB_WORDS = /^(?:abr\w*|busc\w*|encontr\w*|mostr\w*|pas(?:a|ame|ar)|mand\w*|envi\w*|descarg\w*|esta|estan|donde|abre)$/;
  const KIND_WORDS = { pdf: 'pdf', pdfs: 'pdf', imagen: 'image', imagenes: 'image', foto: 'image', fotos: 'image', captura: 'image', capturas: 'image', screenshot: 'image', link: 'link', links: 'link', enlace: 'link', enlaces: 'link', url: 'link', pagina: 'link', nota: 'note', notas: 'note', apunte: 'note', apuntes: 'note', video: 'video', videos: 'video', audio: 'audio', audios: 'audio', word: 'doc', docx: 'doc', carpeta: 'folder', carpetas: 'folder', materia: 'folder', pendiente: 'task', pendientes: 'task', tarea: 'task', tareas: 'task', presentacion: 'slides', excel: 'sheet', planilla: 'sheet' };
  function searchQuery(raw) {
    const words = fold(raw).replace(/[^a-z0-9ñ.\s-]/g, ' ').split(/\s+/).filter(Boolean);
    const terms = []; let kind = null;
    for (const w0 of words) {
      const w = w0.replace(/^[.-]+|[.-]+$/g, ''); if (!w) continue;
      if (KIND_WORDS[w]) { kind = kind || KIND_WORDS[w]; continue; }
      if (STOP.has(w) || VERB_WORDS.test(w)) continue;
      terms.push(w);
    }
    return { terms, kind };
  }
  function allSearchables() {
    const out = [];
    for (const f of S.all('files')) out.push({ ref: { kind: 'file', id: f.id }, name: f.name, kind: f.type === 'link' ? 'link' : (f.kind || U.fileKind(f.name, f.mime)), where: D.folderPath(f.folderId).map(x => x.name).join(' '), extra: f.type === 'link' ? f.url : '', at: f.updatedAt || 0 });
    for (const n of S.all('notes')) out.push({ ref: { kind: 'note', id: n.id }, name: n.title || 'Nota sin título', kind: 'note', where: D.folderPath(n.folderId).map(x => x.name).join(' '), extra: D.noteText(n).slice(0, 4000), at: n.updatedAt || 0 });
    for (const fo of S.all('folders')) out.push({ ref: { kind: 'folder', id: fo.id }, name: fo.name, kind: 'folder', where: D.folderPath(fo.parentId).map(x => x.name).join(' '), extra: '', at: fo.updatedAt || 0 });
    for (const t of S.all('tasks')) out.push({ ref: { kind: 'task', id: t.id }, name: t.title, kind: 'task', where: (t.tagIds || []).map(D.tagInfo).filter(Boolean).map(x => x.name).join(' '), extra: t.description || '', at: t.updatedAt || 0 });
    return out;
  }
  function search(raw, limit = 8) {
    const { terms, kind } = searchQuery(raw);
    let pool = allSearchables();
    if (kind) pool = pool.filter(x => x.kind === kind || (kind === 'doc' && x.kind === 'doc'));
    if (!terms.length) return { terms, kind, results: kind ? pool.sort((a, b) => b.at - a.at).slice(0, limit).map(x => ({ ...x, score: 1 })) : [] };
    const scored = [];
    for (const it of pool) {
      const name = fold(it.name), where = fold(it.where), extra = fold(it.extra);
      const nameWords = name.split(/[^a-z0-9ñ]+/);
      let score = 0, hits = 0;
      for (const t of terms) {
        let s = 0;
        if (nameWords.includes(t)) s = 6;
        else if (nameWords.some(w => w.startsWith(t) || (t.length >= 4 && t.startsWith(w) && w.length >= 4))) s = 4;
        else if (name.includes(t)) s = 3;
        else if (where.includes(t)) s = 2;
        else if (t.length >= 4 && extra.includes(t)) s = 1;
        if (s) hits++;
        score += s;
      }
      const need = terms.length <= 2 ? terms.length : Math.ceil(terms.length * 0.6);
      if (hits >= need && score > 0) scored.push({ ...it, score: score + (it.kind === 'folder' ? -0.5 : 0) });
    }
    scored.sort((a, b) => b.score - a.score || b.at - a.at);
    return { terms, kind, results: scored.slice(0, limit) };
  }

  /* =====================================================================
     4. LA APLICACIÓN (chat)
     ===================================================================== */
  /** Monta el chat del asistente en ctx.body. Lo usa la ventana completa y el chat «de bolsillo» (opts.pocket). */
  /* Los chats abiertos (la ventana grande y el chiquito del conejito) comparten la conversación:
     cada mensaje nuevo de uno aparece también en el otro (con sus botones funcionando). */
  const CHATS = new Set();
  const MSG_SRC = new Map();   // id del mensaje → el mensaje original (en el chat donde se escribió)
  function mountAssistant(ctx, opts = {}) {
      const C = DX.taskCats;
      const pocket = !!opts.pocket;
      const root = h('div.app.app-assist' + (pocket ? '.pocket' : ''));
      // Menú «⋯»: vaciar chat, mostrar el pet, cada cuánto habla y el sonidito
      const clearChat = () => { CHATS.forEach(c => c.clear()); greet(); };
      const moreBtn = h('button.btn.sm.as-more', { type: 'button', title: 'Más opciones: vaciar chat, mostrar el pet, cada cuánto habla, sonidito', 'aria-label': 'Más opciones', on: { click: e => DX.bunnyMenu(e.currentTarget, clearChat) } }, '⋯');
      // Zanahorias también desde la app: arrastrá una hasta el conejito flotante (o hasta la carita de acá arriba)
      const ava = h('span.as-ava.as-bunny', { title: 'Soltá una zanahoria acá para darle de comer' });
      let appCarrot = null;
      if (!pocket) {
        appCarrot = h('button.dx-carrot-btn', { type: 'button', title: 'Clic: comprar comida y vestimenta · Arrastrá una zanahoria hasta Vinny para darle de comer', on: { click: e => DX.carrotShop(e.currentTarget, e) } });
        appCarrot.addEventListener('pointerdown', e => { if (DX.assistFab && DX.assistFab.carrotDrag) DX.assistFab.carrotDrag(e, appCarrot, [ava, care && !care.el.hidden ? care.bun : null]); });
        const paintAppCarrot = () => { const n = DX.carrots ? DX.carrots.count() : 0; appCarrot.textContent = `🥕 ${n}`; appCarrot.classList.toggle('empty', !n); };
        paintAppCarrot();
        const offCarrots = S.on(ch => { if (ch.has('settings:carrots')) paintAppCarrot(); });
        if (ctx.onClose && typeof offCarrots === 'function') ctx.onClose(offCarrots);
      }
      const head = h('div.as-head', ava,
        h('div.as-head-t', h('b.as-name', asName()), h('small', 'Tu asistente de estudio · Pedime cosas con tus palabras, o soltá acá un PDF, un Word o un Google Doc')),
        h('span.grow'), appCarrot,
        pocket || !DX.bunnyCarePanel ? null : h('button.btn.sm.as-care-btn', { type: 'button', hidden: !DX.bunnyCareOn(), title: 'Bañarlo, llevarlo a dormir o jugar con la pelotita', on: { click: () => toggleCare() } }, '🐰 Cuidados'),
        h('button.btn.sm.as-files-btn', { type: 'button', title: 'Buscar en Spacebook y el Explorador, y arrastrar archivos al chat', on: { click: () => toggleFiles() } }, '🗂 Mis archivos'),
        moreBtn);
      const log = h('div.as-log', { role: 'log', 'aria-live': 'polite' });
      const input = h('textarea.inp.as-input', { rows: 1, placeholder: 'Escribí un pedido… (Enter para enviar, Shift+Enter nueva línea)', 'aria-label': 'Pedido para el asistente' });
      if (pocket) input.placeholder = 'Pedime algo rápido…';
      const fileInput = h('input', { type: 'file', accept: '.pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain', hidden: true, on: { change: () => { const f = fileInput.files[0]; fileInput.value = ''; const an = pendingAnalyze; pendingAnalyze = false; if (f) (an ? analyzeFile(f) : fromFile(f)); }, cancel: () => { pendingAnalyze = false; } } });
      const chips = h('div.as-chips',
        chip('🎯 ¿Qué hago ahora?', () => send('¿Qué pendiente hago ahora?')),
        chip('🗺 Plan de estudio', () => send('Plan de estudio')),
        chip('🗓 /agenda', () => send('/agenda')),
        chip('🧠 Analizar un texto', () => send('/analizar')),
        chip('📖 Preguntar a Wikipedia', () => prefill('/rwiki ')),
        chip('📄 Dividir un PDF de trabajos', () => askForDocument()),
        chip('📅 Crear un evento', () => prefill('Agendá ')),
        chip('📋 Crear un pendiente', () => prefill('Creá un pendiente ')),
        chip('🔎 Buscar un archivo', () => prefill('Abrí ')),
        chip('🕘 Mis últimas preguntas', () => showAsked()),
        chip('📜 /menu', () => send('/menu')), chip('❔ /help', () => send('/help')));
      const cmdPop = h('div.as-cmdpop', { hidden: true, role: 'listbox' });
      const composer = h('div.as-composer',
        h('button.ibtn.as-attach', { type: 'button', title: 'Elegir un PDF, Word o TXT de tu computadora', 'aria-label': 'Adjuntar documento', on: { click: e => { pendingAnalyze = false; const r = e.currentTarget.getBoundingClientRect(); UI.menu(r.left, r.top - 4, [{ icon: '💻', label: 'De la computadora', run: () => fileInput.click() }, { icon: '📘', label: 'De Spacebook o el Explorador', run: () => pickSaved() }]); } } }, '📎'),
        input, fileInput,
        h('button.btn.primary.as-send', { type: 'button', on: { click: () => send() } }, 'Enviar ➤'), cmdPop);
      // Panel lateral: buscar en Spacebook / Explorador y arrastrar al chat (o a otras ventanas)
      const filesQ = h('input.inp.sm', { type: 'search', placeholder: '🔎 Buscar archivos, notas, links…', on: { input: () => renderFiles() } });
      const filesList = h('div.as-files-list');
      const filesPanel = h('aside.as-files', { hidden: true },
        h('div.as-files-h', h('b', '🗂 Mis archivos'), h('span.grow'), h('button.ibtn.sm', { type: 'button', title: 'Cerrar', on: { click: () => toggleFiles(false) } }, '×')),
        filesQ, h('p.small.as-files-tip', 'Arrastrá cualquier cosa al chat (o tocala) para que la lea, analice, resuma o convierta en pendientes. También podés arrastrarla a otras ventanas.'),
        filesList,
        h('div.row.as-files-foot', h('button.btn.sm.blue', { type: 'button', on: { click: () => DX.wm.open('explorer', {}) } }, '📂 Explorador'), h('button.btn.sm', { type: 'button', on: { click: () => DX.wm.open('drive', {}) } }, '📘 Spacebook')));
      const care = !pocket && DX.bunnyCarePanel ? DX.bunnyCarePanel(() => toggleCare(false)) : null;
      root.append(head, log, chips, composer, filesPanel);
      if (care) root.append(care.el);
      // Con la ventana angosta los botones de arriba bajan a otra fila: los paneles (Cuidados, Mis archivos)
      // empiezan justo debajo de la cabecera, mida lo que mida.
      if (typeof ResizeObserver === 'function') new ResizeObserver(() => { if (head.offsetHeight) root.style.setProperty('--as-head-h', `${head.offsetHeight}px`); }).observe(head);
      // Clases de tamaño (ventana chica / bajita) para compactar la cabecera y Cuidados
      const sizeCls = () => {
        const w = root.clientWidth, hh = root.clientHeight; if (!w || !hh) return;
        root.classList.toggle('w640', w <= 640); root.classList.toggle('w470', w <= 470);
        root.classList.toggle('h640', hh <= 640); root.classList.toggle('h520', hh <= 520); root.classList.toggle('h440', hh <= 440);
        if (head.offsetHeight) root.style.setProperty('--as-head-h', `${head.offsetHeight}px`);
      };
      if (typeof ResizeObserver === 'function') new ResizeObserver(sizeCls).observe(root);
      else window.addEventListener('resize', sizeCls);
      requestAnimationFrame(sizeCls);
      ctx.body.append(root);
      function toggleCare(on) {
        if (!care) return;
        const show = (on === undefined ? care.el.hidden : on) && DX.bunnyCareOn();
        if (show) { toggleFiles(false); care.show(); } else care.hide();
        root.classList.toggle('care-open', show);
      }
      function toggleFiles(on) {
        if (on !== false && care && !care.el.hidden) toggleCare(false);
        filesPanel.hidden = on === undefined ? !filesPanel.hidden : !on;
        root.classList.toggle('files-open', !filesPanel.hidden);
        if (!filesPanel.hidden) { renderFiles(); setTimeout(() => filesQ.focus(), 30); }
      }
      function renderFiles() {
        if (filesPanel.hidden) return;
        const q = filesQ.value.trim();
        const items = q ? search(q, 40).results : allSearchables().filter(x => x.ref.kind === 'file' || x.ref.kind === 'note').sort((a, b) => b.at - a.at).slice(0, 40);
        U.clear(filesList);
        if (!items.length) { filesList.append(h('p.small', q ? 'No encontré nada con esas palabras.' : 'Todavía no hay archivos.')); return; }
        for (const it of items) {
          const o = it.ref.kind === 'task' ? S.get('tasks', it.ref.id) : D.item(it.ref); if (!o) continue;
          const where = it.ref.kind === 'task' ? 'Pendiente' : it.ref.kind === 'folder' ? `Carpeta · en ${D.folderName(o.parentId)}` : `en ${D.folderName(o.folderId)}`;
          const row = h('div.as-file', { tabindex: '0', title: 'Tocá para ver qué puedo hacer · arrastralo al chat', on: { click: () => refChoice(it.ref), keydown: e => { if (e.key === 'Enter') refChoice(it.ref); } } },
            h('span.as-file-ic', it.ref.kind === 'task' ? '📋' : { html: D.iconFor(it.ref) }), h('span.as-res-t', h('b', it.name), h('small', where)),
            h('button.ibtn.sm', { type: 'button', title: 'Abrir', on: { click: e => { e.stopPropagation(); openRef(it.ref); } } }, '↗'));
          if (it.ref.kind !== 'task') DX.dnd.source(row, () => [it.ref]);
          filesList.append(row);
        }
      }
      const unsubFiles = S.on(ch => { if (['files', 'notes', 'folders', 'tasks'].some(s => ch.has(s))) renderFiles(); });

      function chip(label, fn) { return h('button.as-chip', { type: 'button', on: { click: fn } }, label); }
      function prefill(t) { input.value = t; input.focus(); input.setSelectionRange(t.length, t.length); autosize(); updateCmdPop(); }
      function autosize() { input.style.height = 'auto'; input.style.height = `${Math.min(140, input.scrollHeight + 2)}px`; }
      input.addEventListener('input', () => { askIdx = -1; autosize(); updateCmdPop(); });
      input.addEventListener('keydown', e => {
        // ↑ / ↓ con el cuadro vacío: tus últimas preguntas (quedan guardadas aunque cierres todo)
        if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && cmdPop.hidden && asked.length && (askIdx >= 0 || (!input.value && e.key === 'ArrowUp'))) {
          e.preventDefault();
          if (askIdx < 0) { askDraft = input.value; askIdx = asked.length; }
          askIdx += e.key === 'ArrowUp' ? -1 : 1;
          if (askIdx < 0) askIdx = 0;
          if (askIdx >= asked.length) { askIdx = -1; input.value = askDraft; } else input.value = asked[askIdx];
          autosize(); input.setSelectionRange(input.value.length, input.value.length);
          return;
        }
        if (!cmdPop.hidden) {
          const items = [...cmdPop.querySelectorAll('.as-cmdopt')];
          let k = items.findIndex(x => x.classList.contains('on'));
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (k >= 0) items[k].classList.remove('on'); k = (k + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; items[k].classList.add('on'); return; }
          if (e.key === 'Tab' || (e.key === 'Enter' && k >= 0 && !e.shiftKey)) { e.preventDefault(); (items[k >= 0 ? k : 0]).click(); return; }
          if (e.key === 'Escape') { e.preventDefault(); cmdPop.hidden = true; const sm = input.value.match(TASK_RE) || input.value.match(DOC_RE); if (sm) sugDismissed = fold(sm[1]); return; }
        }
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
      });
      input.addEventListener('blur', () => setTimeout(() => { cmdPop.hidden = true; }, 150));
      /** Sugerencias al escribir «/». */
      function updateCmdPop() {
        const v = input.value;
        const m = v.match(/^\/([\wáéíóúñ]*)$/i);
        if (!m) { quickSuggest(); return; }
        const q = fold(m[1]);
        const list = COMMANDS.filter(c => !q || c.names.some(n => n.startsWith(q)));
        if (!list.length) { cmdPop.hidden = true; return; }
        U.clear(cmdPop);
        list.forEach(c => cmdPop.append(h('button.as-cmdopt', { type: 'button', role: 'option', on: { mousedown: e => e.preventDefault(), click: () => { cmdPop.hidden = true; if (c.arg) prefill(`/${c.names[0]} `); else { input.value = ''; autosize(); send(`/${c.names[0]}`); } } } },
          h('b', `/${c.names[0]}`), c.arg ? h('i', ` ${c.arg}`) : null, h('small', c.desc))));
        cmdPop.hidden = false;
      }
      /* ---------- Menú rápido de sugerencias mientras escribís ----------
         «resumime / analizá / dividime el pdf de …» → tus PDFs y documentos guardados.
         «abrime pendiente …» → tus materias; al elegir una, sus pendientes.
         Se elige con clic, o con ↑ ↓ y Enter. Si lo ignorás y seguís escribiendo, se cierra solo. */
      const DOC_RE = /^(.*?\b(?:resum\w*|analiz\w*|divid\w*|separ\w*)\s+(?:(?:el|la|los|las|un|una|mi)\s+)?(?:pdf|apuntes?|documentos?|archivos?|words?|textos?)?\s*(?:de(?:l)?\s+)?)(.*)$/i;
      const TASK_RE = /^(.*?\babr\w*\s+(?:el\s+|un\s+|mis\s+|los\s+|la\s+)?(?:pendientes?|tareas?|trabajos?(?:\s+practicos?)?|tps?)\s*(?:de(?:l)?\s+)?)(.*)$/i;
      let picked = [];        // lo que elegiste del menú: [{ text, kind, id, refKind }]
      let sugDismissed = '';  // con Esc, no vuelve a salir para ese mismo pedido
      function pickedFor(raw) { const r = fold(raw); return picked.find(p => r.includes(fold(p.text))) || null; }
      function sugOpt(icon, label, sub, run) {
        return h('button.as-cmdopt.as-sugopt', { type: 'button', role: 'option', on: { mousedown: e => e.preventDefault(), click: run } },
          h('b', `${icon} ${label}`), sub ? h('small', sub) : null);
      }
      function sugShow(title, opts) {
        if (!opts.length) { cmdPop.hidden = true; return; }
        U.clear(cmdPop);
        cmdPop.append(h('div.as-sughead', title), ...opts.slice(0, 7));
        cmdPop.hidden = false;
      }
      const isDocFile = f => ['pdf', 'docx', 'txt'].includes(docKindOfRef({ kind: 'file', id: f.id }));
      const pendingTasks = () => S.all('tasks').filter(t => !t.done);
      const subjOf = t => (C && C.categoryOf(t)) || null;
      function quickSuggest() {
        const v = input.value;
        if (!v.trim()) sugDismissed = '';
        if (!v.trim() || v.includes('\n') || v.length > 140) { cmdPop.hidden = true; return; }
        const tm = v.match(TASK_RE), dm = !tm && v.match(DOC_RE);
        if (!tm && !dm) { cmdPop.hidden = true; return; }
        const pre = (tm || dm)[1], rest = (tm || dm)[2];
        if (sugDismissed && fold(pre) === sugDismissed) { cmdPop.hidden = true; return; }
        const q = fold(rest).trim();
        const put = text => { input.value = pre + text; autosize(); input.focus(); input.setSelectionRange(input.value.length, input.value.length); };
        if (dm) {
          // Ya elegiste uno y no cambiaste el nombre: el menú no molesta más
          if (picked.some(p => p.kind === 'doc' && fold(p.text) === q)) { cmdPop.hidden = true; return; }
          const docs = S.all('files').filter(isDocFile)
            .map(f => ({ f, s: !q ? 1 : fold(f.name).includes(q) ? 3 : q.split(/\s+/).every(w => fold(f.name).includes(w)) ? 2 : 0 }))
            .filter(x => x.s).sort((a, b) => b.s - a.s || (b.f.updatedAt || 0) - (a.f.updatedAt || 0));
          if (!docs.length) { cmdPop.hidden = true; return; }
          return sugShow(q ? '📄 ¿Este documento?' : '📄 ¿Qué documento?', docs.map(({ f }) => sugOpt(f.name.toLowerCase().endsWith('.pdf') ? '📕' : '📄', f.name, `📁 ${D.folderName(f.folderId)}`, () => {
            const name = f.name.replace(/\.(pdf|docx|txt|md)$/i, '');
            picked = picked.filter(p => p.id !== f.id); picked.push({ text: name, kind: 'doc', id: f.id, refKind: 'file' });
            put(name); cmdPop.hidden = true;
          })));
        }
        // Pendientes: primero la materia; con «de <Materia>: » ya elegida, sus pendientes
        const tasks = pendingTasks();
        const groups = new Map();
        for (const t of tasks) { const c = subjOf(t); const k = c ? c.id : '_none'; if (!groups.has(k)) groups.set(k, { id: k, name: c ? c.name : 'Sin materia', list: [] }); groups.get(k).list.push(t); }
        const openTaskOpt = t => sugOpt('📋', t.title || 'Pendiente', [subjOf(t) && subjOf(t).name, t.dueDate ? `📅 ${U.fmtDate ? U.fmtDate(t.dueDate) : t.dueDate}` : null].filter(Boolean).join(' · '), () => {
          picked = picked.filter(p => p.id !== t.id); picked.push({ text: t.title || 'Pendiente', kind: 'task', id: t.id });
          cmdPop.hidden = true; input.value = ''; autosize(); send(`${pre}${t.title || 'Pendiente'}`.replace(/\s+/g, ' ').trim());
        });
        const byDue = (a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999');
        const sm = rest.match(/^(.+?):\s*(.*)$/);
        const g = sm && [...groups.values()].find(x => fold(x.name) === fold(sm[1]).trim());
        if (g) {
          const q2 = fold(sm[2]).trim();
          const list = g.list.filter(t => !q2 || fold(t.title || '').includes(q2)).sort(byDue);
          return sugShow(`📚 ${g.name}: ¿qué pendiente?`, list.map(openTaskOpt));
        }
        const subs = [...groups.values()].filter(x => !q || fold(x.name).includes(q)).sort((a, b) => a.name === 'Sin materia' ? 1 : b.name === 'Sin materia' ? -1 : a.name.localeCompare(b.name));
        const subjOpts = subs.map(x => sugOpt('📚', x.name, U.plural ? U.plural(x.list.length, 'pendiente', 'pendientes') : `${x.list.length}`, () => { put(`${x.name}: `); quickSuggest(); }));
        // Escribiendo un nombre: también los pendientes que coinciden, de cualquier materia
        const taskOpts = q.length >= 2 ? tasks.filter(t => fold(t.title || '').includes(q)).sort(byDue).map(openTaskOpt) : [];
        return sugShow(subs.length ? '📚 ¿De qué materia?' : '📋 ¿Qué pendiente?', [...subjOpts, ...taskOpts]);
      }

      /* ---------- Mensajes ---------- */
      // 🔴 Eric, el suplente (un Vinny rojo) (cuando Vinny se murió, en la ventana grande)
      const SUB_OPEN = [
        '*suspiro* ¿Qué querés?', 'Ajá. Sí. Ya va.', 'No me pagan lo suficiente para esto, pero bueno:', `Estoy cubriendo el turno de ${asName()}. Tomá:`,
        '*bosteza* …perdón, tercer turno seguido. Acá está:', 'Mirá, yo solo soy el suplente. Esto es lo que hay:', 'Ugh. Otra vez vos. Bueno:',
        'Me pagan en zanahorias vencidas, ¿sabías? En fin:', 'Dame un segundo que termino el café… listo:', 'No es mi trabajo, pero me obligaron. Ahí va:',
      ];
      const SUB_CLOSE = [
        '¿Algo más? Mi turno termina en 5 minutos.', 'No me pidas horas extra.', `Si buscás a ${asName()}… está en la lápida, no te puedo ayudar con eso.`,
        '*vuelve a mirar el celular*', 'Ojalá alguien compre unos químicos raros y vuelva el titular, porque yo ya no doy más.', 'Esto lo hacía mejor el otro, ya sé. No me lo digas.',
        '*se estira* ¿Ya me puedo ir?', 'Anotá que hice todo bien, así me suben el sueldo. (No me lo van a subir.)',
      ];
      const scroll = () => requestAnimationFrame(() => { log.scrollTop = log.scrollHeight; });
      function bot(...kids) {
        // Muerto: en la pantalla chiquita te habla desde el más allá 👻;
        // en la grande atiende un suplente cansado y mal pagado 😒
        const dead = histReady && DX.bunnyNeeds && DX.bunnyNeeds.isDead && DX.bunnyNeeds.isDead();
        const pick = a => a[Math.floor(Math.random() * a.length)];
        const sub = dead && !pocket;
        if (sub) {
          kids.unshift(h('p.as-sub-t', h('b', 'Eric · suplente'), ' — ', pick(SUB_OPEN)));
          if (Math.random() < 0.45) kids.push(h('p.as-sub-end', pick(SUB_CLOSE)));
        } else if (dead) kids.unshift(h('p.as-beyond-t', pick(['👻 …desde el más allá…', '👻 *voz lejana*', '👻 uuuuh… te contesto desde el otro lado:', '🕯 desde el más allá:'])));
        const el = h('div.as-msg', h('span.as-msg-ava.as-bunny' + (sub ? '.as-sub' : '')), h('div.as-bubble' + (sub ? '.sub' : dead ? '.beyond' : ''), ...kids)); log.append(el); scroll();
        if (histReady && DX.bunnySound && root.getClientRects().length) DX.bunnySound.play();   // sonidito al responder
        return el; }
      const botMid = (...kids) => { const el = bot(...kids); el.querySelector('.as-bubble').classList.add('mid'); return el; };
      function me(text) { const el = h('div.as-msg.me', h('div.as-bubble', text)); log.append(el); scroll(); return el; }
      function card() { const el = h('div.as-flow'); log.append(el); scroll(); return el; }
      const actions = (...btns) => h('div.row.as-actions', ...btns);
      const btn = (label, fn, kind = '') => h(`button.btn.sm${kind ? '.' + kind : ''}`, { type: 'button', on: { click: fn } }, label);

      /* ---------- La conversación queda guardada: los últimos mensajes y tus últimas preguntas ---------- */
      const HIST_KEY = 'assistChatLog', ASKED_KEY = 'assistAsked', HIST_MAX = 40;
      let histReady = false;
      let asked = (S.setting(ASKED_KEY, []) || []).filter(x => typeof x === 'string').slice(-50), askIdx = -1, askDraft = '';
      function remember(raw) {
        if (!raw || raw.length > 400) return;
        asked = asked.filter(x => x !== raw); asked.push(raw); asked = asked.slice(-50); askIdx = -1;
        try { const p = S.setSetting(ASKED_KEY, asked); if (p && p.catch) p.catch(() => {}); } catch (e) { /* sin guardar */ }
      }
      function showAsked() {
        const last = asked.slice(-10).reverse();
        if (!last.length) return bot(h('p', '🕘 Todavía no me preguntaste nada. Lo que me escribas queda guardado acá (y con ↑ en el cuadro de texto lo recuperás).'));
        bot(h('p', '🕘 Tus últimas preguntas (tocá una para volver a preguntarla):'),
          h('div.as-asked', last.map(q => h('button.as-chip', { type: 'button', title: 'Volver a preguntar', on: { click: () => send(q) } }, q.length > 70 ? `${q.slice(0, 70)}…` : q))),
          h('p.small', 'Tip: con ↑ / ↓ en el cuadro de texto vacío recorrés tus preguntas anteriores.'));
      }
      // Guardo una copia «quieta» de la conversación (sin botones): al volver a abrir, sigue ahí
      const saveHist = U.debounce(() => {
        if (!histReady) return;
        const items = [...log.children].filter(el => !el.classList.contains('as-nosave')).slice(-HIST_MAX).map(el => {
          const c = el.cloneNode(true);
          c.querySelectorAll('button, input, textarea, select, .as-actions, .as-progress, .as-drop, .as-cmdpop, [hidden]').forEach(x => x.remove());
          if (!c.textContent.trim()) return null;
          c.classList.add('as-old');
          const s = c.outerHTML; return s.length > 15000 ? null : s;
        }).filter(Boolean);
        try { const p = S.setSetting(HIST_KEY, items); if (p && p.catch) p.catch(() => {}); } catch (e) { /* sin guardar */ }
      }, 900);
      /* --- Compartir con el otro chat: cada mensaje propio (nuevo o que cambió) se copia allá --- */
      const pendingMirror = new Set();
      const topOf = n => { while (n && n.parentNode !== log) n = n.parentNode; return n && n.parentNode === log ? n : null; };
      const flushMirror = U.debounce(() => {
        const nodes = [...pendingMirror]; pendingMirror.clear();
        for (const n of nodes) {
          if (!n.isConnected && n.parentNode !== log) continue;
          const html = n.outerHTML;
          for (const c of CHATS) if (c !== self) c.put(n.dataset.mid, html);
        }
      }, 120);
      new MutationObserver(muts => {
        saveHist();
        for (const m of muts) {
          const tops = m.target === log ? [...m.addedNodes] : [topOf(m.target)];
          for (const n of tops) {
            if (!n || n.nodeType !== 1 || n.parentNode !== log) continue;
            if (n.classList.contains('as-mirror') || n.classList.contains('as-old') || n.classList.contains('as-nosave') || n.classList.contains('as-hist-sep')) continue;
            if (!n.dataset.mid) n.dataset.mid = U.uid('msg');
            MSG_SRC.set(n.dataset.mid, n);
            pendingMirror.add(n);
          }
        }
        if (pendingMirror.size) flushMirror();
      }).observe(log, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class', 'hidden', 'value'] });
      /** Copia (o actualiza) un mensaje que vino del otro chat. */
      function putMirror(mid, html) {
        if (!mid) return;
        const box = document.createElement('div'); box.innerHTML = html;
        const n = box.firstElementChild; if (!n) return;
        n.classList.add('as-mirror'); n.dataset.mid = mid;
        n.querySelectorAll('input, textarea, select').forEach(x => { x.disabled = true; });
        const old = [...log.children].find(x => x.dataset && x.dataset.mid === mid);
        const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 60;
        if (old) old.replaceWith(n); else log.append(n);
        if (atEnd || !old) scroll();
      }
      // Botones de un mensaje copiado: hacen lo mismo que en el chat original
      log.addEventListener('click', e => {
        const b = e.target.closest && e.target.closest('button'); if (!b) return;
        const m = b.closest('.as-mirror'); if (!m || m.parentNode !== log) return;
        e.preventDefault(); e.stopPropagation();
        const src = MSG_SRC.get(m.dataset.mid);
        const i = [...m.querySelectorAll('button')].indexOf(b);
        const ob = src && src.isConnected ? src.querySelectorAll('button')[i] : null;
        if (ob) ob.click(); else UI.toast('Ese botón era de un chat que ya se cerró. Pedímelo de nuevo 🐰', 'info');
      }, true);
      const self = { put: putMirror, log, clear: () => { U.clear(log); } };
      /** Al abrir este chat con el otro ya abierto: traigo toda la conversación de allá. */
      function seedFromPeer() {
        const peer = [...CHATS].find(c => c !== self && c.log.children.length);
        if (!peer) return false;
        for (const n of peer.log.children) {
          if (n.classList.contains('as-hist-sep')) { log.append(n.cloneNode(true)); continue; }
          if (n.classList.contains('as-old')) { log.append(n.cloneNode(true)); continue; }
          if (n.dataset.mid) putMirror(n.dataset.mid, n.outerHTML);
        }
        return true;
      }
      CHATS.add(self);
      function restoreHist() {
        const items = S.setting(HIST_KEY, null);
        if (!Array.isArray(items) || !items.length) return false;
        const box = document.createElement('div');
        box.innerHTML = items.filter(x => typeof x === 'string').join('');
        [...box.children].forEach(el => { el.classList.add('as-old'); log.append(el); });
        log.append(h('div.as-hist-sep.as-nosave', h('span', 'Lo que hablamos antes ↑')));
        return true;
      }
      function greet() {
        if (pocket) return bot(h('p', 'Hola. ¿Qué necesitás? Pedime algo rápido: «agendá…», «¿qué tengo esta semana?», «resumí el pdf de…».'), h('p.small', 'Escribí /menu para ver los comandos o soltá un archivo acá.'));
        bot(h('p', `Hola, soy ${asName()}, tu asistente de estudio. Puedo:`),
          h('ul.as-sum',
            h('li', h('b', 'Armar tus pendientes desde un PDF'), ' con todos los trabajos de una materia: lo divido, cuento las preguntas y saco las consignas. También leo Word, Google Docs y texto pegado.'),
            h('li', h('b', 'Agendar en el Calendario: '), h('i', '«agendá el parcial de historia el viernes a las 10»')),
            h('li', h('b', 'Crear pendientes: '), h('i', '«creá un pendiente TP 4 de biología para el 20/12, 15 preguntas»')),
            h('li', h('b', 'Encontrar, abrir o mandarte archivos: '), h('i', '«abrí el pdf de biología»'), ', ', h('i', '«mandame la foto del pizarrón»')),
            h('li', h('b', 'Solo las preguntas o solo las respuestas: '), h('i', '«pasame las respuestas de la actividad 3 del pdf de biología»'), ', ', h('i', '«solo las preguntas del tp 2»'), '. Busco la actividad, sus preguntas y abajo el apartado «Respuestas» (o lo que responde a cada pregunta).'),
            h('li', h('b', 'Analizar textos: '), 'ideas clave, resumen, coherencia y preguntas de repaso. Pegá un texto o escribí ', h('code', '/analizar'), '. Después preguntame lo que quieras sobre él.'),
            h('li', h('b', 'Responder con Wikipedia: '), h('code', '/rwiki ¿quién fue San Martín?')),
            h('li', h('b', 'Contarte qué tenés: '), h('code', '/agenda'), ' (próximas 2 semanas, con los pendientes y sus adjuntos)')),
          h('p.small', 'Escribí ', h('b', '/menu'), ' para ver todos los comandos o ', h('b', '/help'), ' si necesitás ayuda. Todo queda guardado en este dispositivo. Soltá un documento en cualquier parte de esta ventana o tocá 📎.'));
      }

      /* ---------- Enviar un pedido ---------- */
      function send(text) {
        const raw = (text != null ? text : input.value).trim();
        if (!raw) return;
        if (text == null) { input.value = ''; autosize(); remember(raw); }
        cmdPop.hidden = true;
        me(raw.length > 400 ? `${raw.slice(0, 400)}… (${U.plural(raw.length, 'carácter', 'caracteres')})` : raw);
        // Si Vinny está esperando una respuesta (p. ej. las consignas de un pendiente), va ahí
        if (waitAnswer && !/^\s*\/[\wáéíóúñ]/i.test(raw)) { const fn = waitAnswer; waitAnswer = null; try { fn(raw); } catch (err) { console.error(err); bot(h('p.as-err', `⚠ Algo salió mal: ${err.message}`)); } return; }
        try { handle(raw); } catch (err) { console.error(err); bot(h('p.as-err', `⚠ Algo salió mal: ${err.message}`)); }
      }
      function handle(raw) {
        // «que hacer», «qué hago», «quehacer», «quehago», «/que hacer», «/quehacer», «/quehago»: todos igual
        if (/^[\s¿?¡!/]*que\s*(?:hacer|hago)(?:\s+(?:ahora|hoy|primero))?[\s?!.]*$/.test(fold(raw))) return adviseNext();
        if (/^\s*\/[\wáéíóúñ]/i.test(raw)) return command(raw);
        const f = fold(raw);
        // Elegido en el menú de sugerencias: un documento («resumime el pdf de X») o un pendiente («abrime pendiente X»)
        {
          const asksDoc = DOC_RE.test(raw) && !TASK_RE.test(raw), asksTask = TASK_RE.test(raw);
          let pk = pickedFor(raw);
          if (pk && !(pk.kind === 'doc' ? asksDoc : asksTask)) pk = null;
          if (pk) picked = picked.filter(p => p !== pk);
          // Sin elegir del menú: «dividime el pdf de historia» → si hay un documento con ese nombre, es ese
          if (!pk && asksDoc && /\b(?:divid|separ)/.test(f)) {
            const q = fold(raw.match(DOC_RE)[2]).replace(/[^\w\s]/g, ' ').trim();
            if (q.length >= 3) {
              const docs = S.all('files').filter(isDocFile);
              const hit = docs.find(x => fold(x.name).replace(/\.(pdf|docx|txt|md)$/, '') === q) || docs.find(x => fold(x.name).includes(q)) || docs.find(x => q.split(/\s+/).every(w => fold(x.name).includes(w)));
              if (hit) pk = { kind: 'doc', id: hit.id, refKind: 'file' };
            }
          }
          if (pk && pk.kind === 'task') { const t = S.get('tasks', pk.id); if (t) { bot(h('p', `📋 Te abro «${t.title || 'Pendiente'}».`)); DX.wm.open('tasks', { taskId: t.id }); return; } }
          if (pk && pk.kind === 'doc') {
            const ref = { kind: pk.refKind, id: pk.id };
            if (/\bdivid|\bsepar|\bpendientes?\b/.test(f)) return fromRef(ref);
            if (/\bresum/.test(f) && B) return summarizeRef(ref);
            if (/\banaliz/.test(f) && B) return analyzeRef(ref);
            return fromRef(ref);
          }
        }
        const urls = U.findURLs(raw);
        const g = urls.map(googleLink).find(Boolean);
        if (g) return googleDoc(g);
        // «Empezá un pomodoro», «pomodoro de 1 hora de Matemática», «pausá el pomodoro»
        if (/\bpomodoros?\b/.test(f) && raw.length < 200 && !/\b(?:cuant\w*|historial|cuantos|racha|que\s+es)\b/.test(f)
          && (/^\W*pomodoro/.test(f) || /\b(?:empez\w*|empeza|arranc\w*|inici\w*|comenz\w*|pon\w*|hac\w*|quiero|activ\w*|start|paus\w*|termin\w*|para(?:lo)?|deten\w*|cort\w*|frena\w*|segui|reanud\w*|dale)\b/.test(f))) return pomoChat(raw);
        // «Pasame las respuestas de la actividad 3 del pdf de biología» / «solo las preguntas del tp 2» / «respuestas del texto en una nota»
        // «Pasame las respuestas de la actividad 2:» + el texto (aunque sea cortito)
        if (raw.includes('\n') || /:\s*\S[\s\S]{40,}/.test(raw)) {
          const ask = raw.match(/^\s*([^:\n]{0,80}):\s*([\s\S]+)$/), first = raw.split('\n')[0];
          const qa = (ask && qaIntent(fold(ask[1]))) ? { m: qaIntent(fold(ask[1])), req: ask[1], body: ask[2] }
            : (first.length < 160 && raw.includes('\n') && qaIntent(fold(first))) ? { m: qaIntent(fold(first)), req: first, body: raw.slice(raw.indexOf('\n') + 1) } : null;
          if (qa && qa.body.trim().length > 20) return qaFromText(qa.body, qa.req, qa.m);
        }
        if (raw.length < 220 && !raw.includes('\n')) {
          const qm = qaIntent(f);
          if (qm) {
            const rng = parseRange(raw);
            const docCtx = DOC_WORDS.test(f) || /\b(?:texto|pdf|word|cuadernillo|apunte|guia|documento|archivo)\b/.test(f);
            if (rng || docCtx || lastSource || lastText || qm === 'answers') return rangeRequest(raw, rng ? { ...rng, extract: qm } : { word: 'actividad', from: 1, to: 999, multi: true, all: true, extract: qm });
          }
        }
        // Consejero: «¿qué pendiente hago ahora?», «¿por dónde empiezo?» · «plan de estudio», «cómo me organizo»
        if (raw.length < 160) {
          // «¿Qué me conviene más? ¿Empezar con Matemática o Historia?», «¿TP 3 o el informe de química?», «¿con cuál empiezo, entre X y Y?»
          // «¿Qué pendiente de Matemática empiezo primero?», «¿con qué tarea de historia arranco?»
          if (/\b(?:que|cual|cuales)\s+(?:pendientes?|tareas?|trabajos?|tps?|actividad(?:es)?|cosas?)\b/.test(f) && /\b(?:empiezo|empezar|arranco|arrancar|primero|hago|hacer|conviene|deberia|priorizo)\b/.test(f) && !/\s(?:o|u|vs)\s/.test(f)) {
            const cat = mentionedCategory(raw);
            if (cat) return subjectNext(cat);
          }
          if ((/\b(?:conviene|convendria|mejor|deberia|preferible|priorizo|priorizar)\b/.test(f) || /\b(?:empiezo|empezar|arranco|arrancar|hago\s+primero|con\s+cual)\b/.test(f))
            && (/\s(?:o|u|vs|versus)\s/.test(f) || /\bentre\s+.+\s+y\s+/.test(f)) && compareChoice(raw)) return;
          if (/\bplan(?:es)?\s+de\s+estudios?\b|\b(?:como|ayudame\s+a)\s+(?:me\s+)?organiz\w*|\borganiza(?:me|rme)\b|\barma(?:me)?\s+un\s+plan\b|\bcronograma\s+de\s+estudio/.test(f)) { const n = f.match(/(\d+(?:[.,]\d+)?)\s*(?:h|hs|horas)\b/); return studyPlan(n ? Math.min(12, parseFloat(n[1].replace(',', '.'))) : 0); }
          if (/\b(?:que|cual)\s+(?:pendiente|tarea|trabajo|tp|cosa)\s+(?:hago|haria|deberia\s+hacer|me\s+conviene|conviene|empiezo|hacer)\b|\bque\s+(?:hago|deberia\s+hacer|me\s+conviene\s+hacer)\s+(?:ahora|primero|hoy)\b|\bpor\s+donde\s+(?:empiezo|arranco)\b|\bque\s+hago\s+primero\b/.test(f)) return adviseNext();
          if (/^\W*(?:happy\s*new\s*year|feliz\s+ano\s+nuevo|vacaciones|borra(?:r)?\s+todo\s+(?:lo\s+)?del\s+ano)\W*$/.test(f)) return yearReset();
        }
        // Horario de clases: «¿qué días tengo matemática?», «poné mis días de clase: Lunes: …», o el horario pegado solo
        {
          const qd = f.match(/^\W*(?:en\s+)?(?:que|cuales)\s+dias\s+(?:tengo|curso|cursamos|hay|me\s+toca|tenemos)\s+(.+?)\W*$/);
          if (qd && !/\b(?:libres?|pendientes?|entregas?|examen|parcial)\b/.test(qd[1])) return scheduleQuery(qd[1].replace(/^clases?\s+(?:de\s+)?(?=\S{3})/, '') || 'clases');
          const asks = /\b(?:dias?\s+(?:de\s+)?(?:clases?|cursada)|dias\s+que\s+(?:tengo|curso|cursamos)|(?:mi|el|este|nuestro|tu)\s+horario|horarios?\s+(?:de\s+)?(?:clases?|escolar(?:es)?|de\s+(?:la\s+)?(?:escuela|facu|facultad|semana|cursada)))\b/.test(f)
            && !/\b(?:pendiente|evento|tarea|parcial|examen|recordatorio)\b/.test(f);
          const single = /^\W*(?:(?:yo\s+)?(?:tengo|tenemos|curso|cursamos)\s+)?[a-z].{1,60}?\s+(?:todos\s+)?(?:los|cada)\s+(?:lunes|martes|miercoles|jueves|viernes|sabados?|domingos?)\b/.test(f) && !CAL_WORDS.test(f);
          if (asks || single || /\b(?:lunes|martes|miercoles|jueves|viernes)\b/.test(f)) {
            const sch = parseSchedule(raw);
            if (sch.entries.length && (asks || sch.strong || (single && sch.inline))) return scheduleOffer(sch, asks ? '' : 'tu horario');
            if (asks && !sch.entries.length) return scheduleAsk();
          }
        }
        // Texto largo pegado: si tiene trabajos («TP 1», «Actividad 2»…) → pendientes; si no → análisis
        if ((raw.length > 280 && raw.split('\n').length >= 4) || raw.length > 400) {
          const ask = raw.match(/^\s*([^:\n]{0,60}):\s*([\s\S]+)$/);
          // «Pasame las respuestas de la actividad 2:» + el texto (o el pedido en el primer renglón)
          {
            const first = raw.split('\n')[0];
            const qa = (ask && qaIntent(fold(ask[1]))) ? { m: qaIntent(fold(ask[1])), req: ask[1], body: ask[2] }
              : (first.length < 160 && raw.includes('\n') && qaIntent(fold(first))) ? { m: qaIntent(fold(first)), req: first, body: raw.slice(raw.indexOf('\n') + 1) } : null;
            if (qa) return qaFromText(qa.body, qa.req, qa.m);
          }
          if (B && ask && /\bresum/.test(fold(ask[1]))) return summaryCmd(ask[2]);
          if (B && ask && /\b(?:analiz|coheren)/.test(fold(ask[1]))) return analyzeText(ask[2], 'Texto');
          if (buildSections(textToLines(raw), 1).secs.length || !B) return fromText(raw, 'Texto pegado');
          return analyzeText(raw, 'Texto pegado');
        }
        const docMeta = /^\W*(?:(?:me\s+)?(?:pod[eé]s\s+)?(?:resum\w*|hace(?:me|lo)?\s+un\s+resumen|dame\s+(?:un|el)\s+resumen|analiz\w*|(?:las\s+)?palabras?\s+clave|ideas?\s+(?:principal|clave)\w*|de\s+que\s+(?:trata|habla)|que\s+tan\s+coherente|coherencia|preguntas?\s+de\s+repaso))/;
        if (B && docMeta.test(f)) {
          const after = raw.replace(/^[^:\n]*:\s*/, ''); const hasText = /:/.test(raw) && after.length > 120;
          if (hasText) return /resum/.test(f) ? summaryCmd(after) : analyzeText(after, 'Texto');
          // «analizá el pdf de biología», «resumí el apunte de historia»
          const named = raw.replace(/^\W*(?:(?:me\s+)?(?:pod[eé]s\s+)?(?:resum\w*|analiz\w*|hac\w*\s+un\s+resumen\s+(?:de(?:l)?)?|dame\s+(?:un|el)\s+resumen\s+(?:de(?:l)?)?))\s*/i, '');
          if (named.trim().length >= 3 && !/^(?:lo|la|eso|esto|el\s+texto|este\s+texto)\W*$/i.test(named.trim())) {
            const hit = search(named, 6).results.find(x => x.score >= 3 && (x.ref.kind === 'note' || ['pdf', 'docx', 'txt'].includes(docKindOfRef(x.ref))));
            if (hit) return /resum/.test(f) ? summarizeRef(hit.ref) : analyzeRef(hit.ref);
          }
          if (lastDoc) return /resum/.test(f) ? summaryCmd('') : /de\s+que\s+(?:trata|habla)|idea/.test(f) ? aboutDoc() : analyzeText(lastDoc.text, lastDoc.title, { keep: lastDoc });
          if (/analiz|coherencia/.test(f)) return analyzeCmd('');
        }
        // «act cute»: se pone tierno (sprite de vergüenza unos segundos)
        if (/^\W*(?:act\s+(?:super\s+)?cute|be\s+cute|hace(?:te)?\s+el\s+tierno|pone(?:te)?\s+tierno)\W*$/.test(f)) {
          // Cierra el chat rápido y lo dice en su globito, como cuando lo hace solo
          const F = DX.assistFab;
          if (!F || !F.actCute) return bot(h('p', 'im gonna act super cute... !! 🥺💕'));
          F.close();
          setTimeout(() => F.actCute(), 250);
          return;
        }
        // Zanahorias: «dale una zanahoria», «comé», «¿cuántas zanahorias tengo?»
        if (/\bzanahorias?\b|^\W*(?:come|comete\s+\w+|ten\s+(?:una|1))\W*$/.test(f)) {
          const n = DX.carrots ? DX.carrots.count() : 0;
          if (/\b(?:cuant\w*|tengo)\b/.test(f) && !/\b(?:da|dale|toma|come)\b/.test(f)) return bot(h('p', n ? `🥕 Tenés ${U.plural(n, 'zanahoria', 'zanahorias')}. ` : '🥕 Todavía no tenés zanahorias. ', h('span.small', `Las comprás en la 🛒 Tienda de Cuidados con monedas (tenés ${DX.coins ? DX.coins.count() : 0} 🪙).`)), n ? actions(btn('🥕 Darme una', () => send('dale una zanahoria'), 'primary')) : null);
          if (!n) return bot(h('p', `🥺 No tenés zanahorias. Comprame una en la 🛒 Tienda de Cuidados (${DX.coins ? DX.coins.price('carrot') : 3} 🪙). Ganás monedas terminando consignas y trabajos.`));
          if (DX.assistFab && DX.assistFab.feed) { DX.assistFab.feed(); return bot(h('p', ['¡Ñam ñam! Gracias 🥕😋', '¡Riquísima! Me diste energía 💪', 'Crunch crunch… 🥕✨ ¡gracias!'][Math.floor(Math.random() * 3)]), h('p.small', `Te ${n - 1 === 1 ? 'queda' : 'quedan'} ${U.plural(n - 1, 'zanahoria', 'zanahorias')}.`)); }
        }
        // «callate» / «hablá de nuevo»: los comentarios sueltos del conejito
        if (/^\W*(?:callate|calla(?:te)?|silencio|no\s+(?:hables|digas\s+nada)|deja\s+de\s+hablar)\W*$/.test(f)) { S.setSetting('assistChatter', false); return bot(h('p', '🤐 Ok, me quedo calladito. Si querés que vuelva a comentar cosas, decime «hablá de nuevo».')); }
        if (/^\W*(?:habla(?:me)?\s+de\s+nuevo|volve\s+a\s+hablar|podes\s+hablar)\W*$/.test(f)) { S.setSetting('assistChatter', true); return bot(h('p', '🐰 ¡Yay! Cada tanto te voy a decir algo cortito.')); }
        if (/^\s*(?:hola|buenas)\b/.test(f) && f.length < 25) return greet();
        if (HELP_RE.test(f) && !CREATE_VERB.test(f) && !FIND_VERB.test(f) && !AGENDA_RE.test(f)) return /\bcomandos?\b/.test(f) ? showMenu() : showHelpChat();
        const talk = B && raw.length < 60 ? B.smallTalk(raw) : null;
        if (talk) return bot(h('p', talk));
        if (urls.length && raw.replace(urls[0], '').trim().length < 3) return saveLinkOffer(urls[0]);
        if (AGENDA_RE.test(f) && !CREATE_VERB.test(f.replace(/\b(?:mi|la)\s+agenda\b/g, ''))) return agenda(raw);
        const isQuestion = /\?\s*$/.test(raw) || /^\W*(?:quien|quienes|cuando|donde|por\s?que|cual|cuales|cuant[oa]s?|como|que\s+(?:es|son|fue|fueron|significa|paso|hizo))\b/.test(f);
        if (isQuestion && lastDoc && !FIND_VERB.test(f) && !CREATE_VERB.test(f) && askDoc(raw, true)) return;
        if (/\b(?:corregi(?:r|te|rte)?|te\s+(?:corrijo|enseno|voy\s+a\s+ensenar)|ensenar(?:te)?|aprende(?:\s+esto)?|te\s+equivocaste)\b/.test(f) && lastFlow && !/\b(?:pendiente|tarea|evento|nota)\b/.test(f)) { bot(h('p', `🧑‍🏫 Dale, mostrame en qué me equivoqué con «${lastFlow.name}».`)); lastFlow.teach(); return; }
        // «creá pendiente de "Émile Durkheim y El Poder…" y "KARL MARX: …"» → busca esos trabajos en el PDF por su título
        {
          const parts = raw.split(/[«»"“”„]/);
          const titles = parts.length >= 2 ? parts.filter((p, i) => i % 2 === 1).map(x => x.replace(/\s+/g, ' ').trim()).filter(x => x.length >= 4) : [];
          if (titles.length && /\b(?:pendientes?|tareas?|trabajos?|actividad(?:es)?)\b/.test(f) && (CREATE_VERB.test(f) || /\b(?:pas\w*|met\w*|agreg\w*|arm\w*|sac\w*|hac\w*)\b/.test(f)) && !/\b(?:evento|nota|carpeta|recordatorio)\b/.test(f)) {
            const docCtx = DOC_WORDS.test(f) || /\b(?:pdf|archivo|documento|cuadernillo|apunte|word)\b/.test(f) || !!lastSource;
            if (docCtx || titles.length >= 2) return rangeRequest(raw, { titles, word: 'titulo', multi: titles.length > 1, from: 1, to: titles.length });
          }
        }
        // «volvé a analizar el pdf por las actividades», «lo separaste mal», /reanalizar
        if (/^\/(?:reanalizar|releer)\b/.test(f) || /\b(?:volv\w*\s+a\s+(?:analizar|leer|separar|dividir)\w*|re-?analiz\w*|(?:analiz|le|separ|divid)\w*\s+(?:de\s+nuevo|otra\s+vez)|(?:separaste|dividiste|leiste)\s+mal|(?:esta|quedo|quedaron|estan)\s+mal\s+(?:separad|dividid)\w*)\b/.test(f)) {
          if (lastFlow) { bot(h('p', `🔄 Vuelvo a leer «${lastFlow.name}» buscando los bloques de actividades y preguntas.`)); lastFlow.reanalyze(); return; }
          return bot(h('p', 'Todavía no leí ningún documento. Pasame el PDF (📎 o arrastralo) y te lo separo.'));
        }
        // «creá pendientes de la actividad 2 a la 8» → leer el documento y crear uno por actividad
        let rng = parseRange(raw);
        const LIST_VERB = /\b(?:enlist\w*|list(?:a|ame|alos|alas|ar|en)|mostr(?:a|ame|ar|amelos|amelas)|decime|dime|cuales\s+son|cuantos\s+(?:tps?|trabajos|actividades)\s+hay)\b/;
        const listOnly = LIST_VERB.test(f) && !/\b(?:cre\w*|pendientes?|tareas?)\b/.test(f);
        if (!rng && LIST_VERB.test(f) && /\b(?:tps?|t\.p\.?|trabajos?(?:\s+practicos?)?|actividades|clases|consignas|ejercicios|guias)\b/.test(f) && (DOC_WORDS.test(f) || /\b(?:del?|en)\s+(?:el\s+|la\s+)?(?:pdf|cuadernillo|archivo|apunte|materia)\b|\bde\s+[a-z]{4,}\b/.test(f)))
          rng = { word: (f.match(new RegExp(`\\b${FAMW}`)) || [])[1] || 'trabajos', from: 1, to: 999, multi: true, all: true };
        if (rng && listOnly && (rng.multi || DOC_WORDS.test(f))) return rangeRequest(raw, { ...rng, listOnly: true });
        if (rng && !/\b(?:hech[oa]s?|terminad[oa]s?|complet(?:o|a|ado|ada)|(?:esta|estan|quedo|quedaron)\s+list[oa]s?|borr\w*|elimin\w*|mov\w*|pas(?:a|ar|ame))\b/.test(f) && (rng.multi || DOC_WORDS.test(f) || pendingRange) && (CREATE_VERB.test(f) || /\b(?:pendientes?|tareas?|arm\w*|separ\w*|divid\w*|sac\w*)\b/.test(f))) return rangeRequest(raw, rng);
        if (fileAction(raw)) return;
        const calAct = calendarAction(raw); if (calAct) return calAct();
        const findFirst = FIND_VERB.test(f) && f.search(FIND_VERB) <= f.search(CREATE_VERB) || (FIND_VERB.test(f) && !CREATE_VERB.test(f));
        if (CREATE_VERB.test(f) && TASK_WORD.test(f) && !/\b(?:evento|recordatorio)\b/.test(f) && !findFirst) return createTask(raw);
        if (EVENT_WORD.test(f) && (CREATE_VERB.test(f) || parseWhen(raw).date) && !findFirst) return createEvent(raw);
        if (FIND_VERB.test(f)) return find(raw);
        if (CREATE_VERB.test(f) && parseWhen(raw).date) return createEvent(raw);
        if (/\b(?:pdf|dividir|divid\w*|trabajos)\b/.test(f) && /\b(?:pdf|documento|archivo)\b/.test(f)) return askForDocument();
        // Sin verbo claro: se intenta como búsqueda
        const r = search(raw);
        if (r.results.length && !(isQuestion && r.results[0].score < 4)) return showResults(raw, r, 'Esto es lo que encontré con esas palabras:');
        if (isQuestion && B) {
          return bot(h('p', '🤔 No tengo esa información guardada en tu escritorio.', lastDoc ? ` Tampoco la encontré en «${lastDoc.title}».` : ''),
            actions(btn('📖 Preguntarle a Wikipedia', () => send(`/rwiki ${raw}`), 'primary')),
            h('p.small', 'Tip: escribí ', h('code', '/rwiki'), ' delante de la pregunta para ir directo a Wikipedia.'));
        }
        bot(h('p', 'No me queda claro qué necesitás 🙈. Probá con algo como:'),
          h('ul.as-sum', h('li', '«agendá examen de inglés el 12/12 a las 9»'), h('li', '«creá un pendiente informe de química para el viernes»'), h('li', '«abrí el pdf de matemática»'), h('li', '«¿qué tengo esta semana?»')),
          h('p.small', 'O soltá un PDF, un Word o un link de Google Docs. Escribí ', h('b', '/ayuda'), ' para ver los comandos.'));
      }

      /* ---------- Evento ---------- */
      async function createEvent(raw) {
        const when = parseWhen(raw);
        const cat = mentionedCategory(raw);
        let title = cleanTitle(cutSpans(raw, when.spans), 'event') || 'Evento';
        const at = when.time || (when.part ? `a la ${when.part}` : '');
        if (at) title = `${title} · ${at}`;
        if (!when.date) return askDate(title, cat, 'event');
        const ev = await D.saveEvent({ title, date: when.date, color: cat ? D.folderColor(cat) : '#4fb7a8', description: at ? `🕒 ${at}` : '', taskIds: [], taskId: null });
        eventDone(ev);
      }
      function eventDone(ev) {
        const cd = U.countdown(ev.date);
        const msg = bot(h('p', '📅 ¡Listo! Agendé ', h('b', `«${ev.title}»`), ` para el ${U.fmtDate(ev.date, true)}`, h('span.small', ` (${cd.text.toLowerCase()})`), '.'),
          actions(btn('📅 Ver en el Calendario', () => DX.wm.open('calendar', { date: ev.date }), 'blue'),
            btn('✎ Cambiar', () => editEventDialog(ev.id)),
            btn('↶ Deshacer', async () => { if (await D.deleteEvent(ev.id)) { msg.querySelector('.as-actions').replaceWith(h('p.small', '↶ Evento borrado.')); } })));
        offerTaskFor(ev.id, true);
      }

      /* ---------- Fecha en el calendario → ¿es un pendiente? ----------
         Al anotar una fecha (acá o en la app Calendario) pregunto si es una entrega.
         Si dice que sí, pido las consignas y de qué se trata, y armo el pendiente con eso:
         tipo, materia, consignas para tildar, cantidad de preguntas y fecha de entrega. */
      let waitAnswer = null;
      /** Después de dividir un documento en pendientes: ¿tienen fecha de entrega? ¿Los anoto en el Calendario? */
      function askDues(tasks) {
        const many = tasks.length > 1;
        const msg = bot(h('p', '📅 ', many ? `¿Estos ${tasks.length} trabajos tienen fecha de entrega?` : `¿«${tasks[0].title}» tiene fecha de entrega?`,
          ' Si me decís cuándo, los anoto en el ', h('b', 'Calendario'), ' y te aviso cuando se acerque.'),
          actions(
            btn(many ? '📅 Sí, todos el mismo día' : '📅 Sí, poner la fecha', () => pickOne(), 'primary'),
            many ? btn('🗓 Cada uno tiene su fecha', () => pickEach(), 'blue') : null,
            btn('Todavía no tienen fecha', () => { clear(); me('Todavía no tienen fecha'); bot(h('p', '👍 Dale. Cuando sepas la fecha, decime «el TP 2 se entrega el viernes» o ponela desde Pendientes.')); })));
        const clear = () => { const a = msg.querySelector('.as-actions'); if (a) a.remove(); const f = msg.querySelector('.as-dues'); if (f) f.remove(); };
        async function apply(pairs) {
          waitAnswer = null;
          let n = 0;
          for (const [id, d] of pairs) if (U.isISODate(d) && S.has('tasks', id)) { await D.setTaskDue(id, d); n++; }
          clear();
          if (!n) return bot(h('p', 'No anoté ninguna fecha.'));
          const first = pairs.map(p => p[1]).filter(U.isISODate).sort()[0];
          bot(h('p', `📅 ¡Listo! Anoté ${n === 1 ? 'la entrega' : `${n} entregas`} en el Calendario.`),
            actions(btn('📅 Ver en el Calendario', () => DX.wm.open('calendar', { date: first }), 'blue'), btn('📋 Ver en Pendientes', () => DX.wm.open('tasks', {}))));
        }
        function pickOne() {
          clear(); me(many ? 'Sí, todos el mismo día' : 'Sí');
          const dt = h('input.inp.sm', { type: 'date', value: U.addDays(U.today(), 7) });
          const m2 = bot(h('p', '¿Qué día se entrega', many ? 'n?' : '?'), h('div.row.as-dues', dt,
            btn('📅 Anotar en el Calendario', () => { if (!U.isISODate(dt.value)) { dt.focus(); return; } m2.querySelector('.as-dues').remove(); apply(tasks.map(t => [t.id, dt.value])); }, 'primary')),
            h('p.small', 'También podés escribirlo: «el viernes», «18/12», «en dos semanas».'));
          const onText = text => {
            const w = parseWhen(text);
            if (w.date) { const f = m2.querySelector('.as-dues'); if (f) f.remove(); apply(tasks.map(t => [t.id, w.date])); }
            else { bot(h('p', 'No entendí la fecha 🙈. Elegila en el calendario de arriba o escribila como «18/12».')); waitAnswer = onText; }
          };
          waitAnswer = onText;
          setTimeout(() => dt.focus(), 60);
        }
        function pickEach() {
          clear(); me('Cada uno tiene su fecha');
          const rows = tasks.map(t => ({ t, dt: h('input.inp.sm', { type: 'date' }) }));
          const m2 = bot(h('p', 'Poné la fecha de cada uno (los que dejes vacíos quedan sin fecha):'),
            h('div.as-dues', rows.map(r => h('label.as-due-row', h('span', r.t.title), r.dt)),
              h('div.row', btn('📅 Anotar en el Calendario', () => { m2.querySelector('.as-dues').remove(); apply(rows.map(r => [r.t.id, r.dt.value])); }, 'primary'))));
        }
      }
      const KINDS = () => (DX.taskKinds ? DX.taskKinds.list : []);
      function offerTaskFor(evId, short) {
        const ev = S.get('events', evId); if (!ev || ev.taskId) return;
        const yes = btn('📋 Sí, hacelo pendiente', () => { done(); me('Sí, es un pendiente'); askTaskInfo(evId); }, 'primary');
        const no = btn('No, es solo un evento', () => { done(); me('No, solo el evento'); bot(h('p', '👍 Dale, queda solo en el Calendario.')); }, '');
        const msg = bot(h('p', short ? '¿' : `📅 Vi que anotaste «${ev.title}» para el ${U.fmtDate(ev.date, true)}. ¿`,
          short ? 'Es una entrega, un examen o un trabajo? ¿Querés que también lo haga un ' : 'Es una entrega, un examen o un trabajo? ¿Querés que lo haga un ', h('b', 'pendiente'), '?'),
          actions(yes, no));
        function done() { const a = msg.querySelector('.as-actions'); if (a) a.remove(); }
      }
      function askTaskInfo(evId) {
        const ev = S.get('events', evId); if (!ev) return bot(h('p', 'Ese evento ya no está en el Calendario.'));
        const cancel = () => { waitAnswer = null; const a = msg.querySelector('.as-actions'); if (a) a.remove(); };
        const msg = bot(h('p', '✍ ¡Genial! Contame del trabajo: ', h('b', 'pegá las consignas'), ' (una por renglón) o escribime de qué se trata.'),
          h('p.small', 'Si sabés de qué materia es, qué tipo es (TP, examen, exposición…) o cuántas preguntas tiene, ponelo también. Ej.: «TP de historia, 10 preguntas sobre la Revolución de Mayo».'),
          actions(btn('Sin consignas por ahora', () => { cancel(); me('Sin consignas'); buildTaskFromEvent(evId, ''); }), btn('Cancelar', () => { cancel(); me('Cancelar'); bot(h('p', 'Listo, no creo nada. El evento sigue en el Calendario.')); })));
        waitAnswer = text => { const a = msg.querySelector('.as-actions'); if (a) a.remove(); buildTaskFromEvent(evId, text); };
        setTimeout(() => input.focus(), 60);
      }
      async function buildTaskFromEvent(evId, text) {
        const ev = S.get('events', evId); if (!ev) return bot(h('p', 'Ese evento ya no está en el Calendario.'));
        text = String(text || '').trim();
        const timeNote = (ev.title.match(/\s·\s(.+)$/) || [])[1] || '';
        const title = ev.title.replace(/\s·\s.+$/, '').trim() || 'Pendiente';
        const f = fold(text);
        // Preguntas: «10 preguntas» o, si no lo dice, la cantidad de consignas
        const qm = f.match(/\b(\d{1,3})\s+(?:preguntas?|consignas?|ejercicios?|puntos?|actividades)\b/);
        // Consignas: varios renglones o una lista numerada → una consigna por ítem; una frase sola → descripción
        const lines = text.split(/\n+/).map(x => x.trim()).filter(Boolean);
        const numbered = text.match(/(?:^|\s)(?:\d{1,2}|[a-z])[).]\s+\S/gi) || [];
        const isList = lines.length >= 2 || numbered.length >= 2;
        // Tipo: lo que diga el título; si no se deduce de ahí, lo que diga el texto
        const KS = KINDS();
        const order = ['recu', 'final', 'parcial', 'defensa', 'expo', 'examen', 'tp'];
        const guess = s => order.map(id => KS.find(k => k.id === id)).find(k => k && k.re.test(s));
        const kind = (guess(title) || guess(text) || KS.find(k => k.id === 'tp') || {}).id;
        const cat = mentionedCategory(`${title} ${text}`) || mentionedCategory(ev.title);
        const t = D.newTask();
        t.title = title; if (kind) t.kind = kind;
        t.tagIds = cat && C ? C.withCategory([], cat.id) : [];
        t.description = [timeNote ? `🕒 ${timeNote}` : '', ev.description && !/^🕒/.test(ev.description) ? ev.description : '', text && !isList ? text : ''].filter(Boolean).join('\n\n');
        const today = U.today(), n = U.diffDays(today, ev.date);
        if (n >= 0) { t.startDate = today; t.duration = n; } else { t.startDate = ev.date; t.duration = 0; }
        t.unit = 'days';
        if (qm) t.questions = String(+qm[1]);
        let saved = await D.saveTask(t);
        // El pendiente ya crea su propia fecha en el Calendario: el evento suelto se quita para no duplicar
        if (S.has('events', ev.id) && !S.get('events', ev.id).taskId) await D.deleteEvent(ev.id);
        let nItems = 0;
        if (isList && DX.addConsignas) { await DX.addConsignas(saved.id, text); saved = S.get('tasks', saved.id) || saved; nItems = (saved.lists || []).reduce((a, l) => a + (l.items || []).length, 0); }
        if (!qm && nItems) { saved = await D.saveTask({ ...saved, questions: String(nItems) }); }
        const kd = DX.taskKinds ? DX.taskKinds.of(saved) : null;
        const c = C && C.categoryOf(saved);
        const msg = bot(h('p', '📋 ¡Listo! Armé el pendiente ', h('b', `«${saved.title}»`), ` con entrega el ${U.fmtDate(saved.dueDate || ev.date, true)}:`),
          h('ul.as-sum',
            kd ? h('li', `${kd.ic} Tipo: ${kd.label}`) : null,
            h('li', c ? `📚 Materia: ${C.catLabel(c)}` : '📚 Sin materia (podés elegirla en Pendientes)'),
            nItems ? h('li', `☑ ${U.plural(nItems, 'consigna', 'consignas')} para ir tildando`) : h('li', text ? '📝 Lo que me contaste quedó en la descripción' : '☑ Sin consignas todavía'),
            D.taskQuestions(saved) != null ? h('li', `❓ ${U.plural(D.taskQuestions(saved), 'pregunta', 'preguntas')}`) : null,
            h('li', '📅 Sigue en el Calendario, ahora como entrega del pendiente')),
          actions(btn('📋 Abrir el pendiente', () => DX.wm.open('tasks', { taskId: saved.id }), 'primary'),
            btn('↶ Deshacer', async () => {
              await D.deleteTask(saved.id);
              await D.saveEvent({ title: ev.title, date: ev.date, color: ev.color, description: ev.description || '', taskIds: ev.taskIds || [], taskId: null });
              msg.querySelector('.as-actions').replaceWith(h('p.small', '↶ Borré el pendiente; la fecha quedó como evento.'));
            })));
      }
      function editEventDialog(id) {
        const e = S.get('events', id); if (!e) { UI.toast('Ese evento ya no existe.', 'info'); return; }
        const ttl = h('input.inp', { type: 'text', value: e.title }); const dt = h('input.inp', { type: 'date', value: e.date });
        UI.dialog({ title: 'Cambiar evento', icon: '📅', width: 420, body: h('div.form', h('label.fld', h('span', 'Nombre'), ttl), h('label.fld', h('span', 'Fecha'), dt)),
          actions: [{ label: 'Cancelar' }, { label: 'Guardar', kind: 'primary', run: async () => { if (!ttl.value.trim() || !U.isISODate(dt.value)) return false; await D.saveEvent({ ...e, title: ttl.value, date: dt.value }); UI.toast('Evento actualizado.', 'ok'); } }] });
      }
      function askDate(title, cat, kind, extra = {}) {
        const dt = h('input.inp.sm', { type: 'date', value: U.addDays(U.today(), 1) });
        const ttl = h('input.inp.sm', { type: 'text', value: title });
        const msg = bot(h('p', kind === 'event' ? '📅 ¿Para qué día lo agendo?' : '📋 ¿Para cuándo es la entrega?', h('span.small', ' (no encontré la fecha en tu pedido)')),
          h('div.row', ttl, dt),
          actions(btn(kind === 'event' ? 'Agendar' : 'Crear pendiente', async () => {
            if (!U.isISODate(dt.value)) { dt.focus(); return; }
            msg.querySelector('.as-actions').remove();
            if (kind === 'event') eventDone(await D.saveEvent({ title: ttl.value.trim() || 'Evento', date: dt.value, color: cat ? D.folderColor(cat) : '#4fb7a8', description: '', taskIds: [], taskId: null }));
            else taskDone(await saveNewTask({ ...extra, title: ttl.value.trim() || 'Pendiente', due: dt.value, cat }));
          }, 'primary'),
          kind === 'task' ? btn('Sin fecha', async () => { msg.querySelector('.as-actions').remove(); taskDone(await saveNewTask({ ...extra, title: ttl.value.trim() || 'Pendiente', due: null, cat })); }) : null));
        setTimeout(() => dt.focus(), 50);
      }

      /* ---------- Pendiente ---------- */
      async function saveNewTask({ title, due, cat, questions, items }) {
        const t = D.newTask();
        t.title = title;
        t.tagIds = cat && C ? C.withCategory([], cat.id) : [];
        if (questions != null) t.questions = String(questions);
        if (items && items.length) t.lists = [{ id: U.uid('lst'), title: 'Consignas', items: items.map(text => ({ id: U.uid('itm'), text, done: false })) }];
        const today = U.today();
        if (U.isISODate(due)) { const n = U.diffDays(today, due); if (n >= 0) { t.startDate = today; t.duration = n; } else { t.startDate = due; t.duration = 0; } t.unit = 'days'; }
        else t.duration = '';
        return D.saveTask(t);
      }
      async function createTask(raw) {
        const when = parseWhen(raw);
        const cat = mentionedCategory(raw);
        let rest = cutSpans(raw, when.spans);
        let questions = null;
        const qm = fold(rest).match(/\b(?:con\s+)?(\d{1,3})\s+(?:preguntas?|consignas?|ejercicios?|puntos?)\b/);
        if (qm) { questions = +qm[1]; rest = cutSpans(rest, [[qm.index, qm.index + qm[0].length]]); }
        const title = cleanTitle(rest, 'task') || 'Pendiente';
        if (!when.date) return askDate(title, cat, 'task', { questions });
        taskDone(await saveNewTask({ title, due: when.date, cat, questions }));
      }
      function taskDone(t) {
        const c = C && C.categoryOf(t);
        const msg = bot(h('p', '📋 ¡Listo! Creé el pendiente ', h('b', `«${t.title}»`), c ? ` en «${C.catLabel(c)}»` : '', t.dueDate ? ` con entrega el ${U.fmtDate(t.dueDate, true)} (también quedó en el Calendario)` : ' sin fecha de entrega', D.taskQuestions(t) != null ? `, ${U.plural(D.taskQuestions(t), 'pregunta', 'preguntas')}` : '', '.'),
          !c && C ? h('p.small', 'Sin materia. Podés asignarle una desde Pendientes.') : null,
          actions(btn('📋 Abrir el pendiente', () => DX.wm.open('tasks', { taskId: t.id }), 'primary'),
            btn('↶ Deshacer', async () => { await D.deleteTask(t.id); msg.querySelector('.as-actions').replaceWith(h('p.small', '↶ Pendiente borrado.')); })));
      }

      /* ---------- Agenda ---------- */
      function agenda(raw) {
        const f = fold(raw); const today = U.today();
        let from = today, to = U.addDays(today, 7), label = 'los próximos 7 días';
        if (/\bhoy\b/.test(f)) { to = today; label = 'hoy'; }
        else if (/\bpasado\s+manana\b/.test(f)) { from = to = U.addDays(today, 2); label = 'pasado mañana'; }
        else if (/\bmanana\b/.test(f)) { from = to = U.addDays(today, 1); label = 'mañana'; }
        else if (/\bmes\b/.test(f)) { to = U.addDays(today, 30); label = 'los próximos 30 días'; }
        renderAgenda(from, to, label);
      }
      /** Agenda agrupada por día: pendientes (con materia, preguntas, consignas y adjuntos) y eventos. */
      function renderAgenda(from, to, label, intro) {
        const today = U.today();
        const tasks = S.all('tasks').filter(t => !t.done && t.dueDate && t.dueDate >= from && t.dueDate <= to).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
        const late = from <= today ? S.all('tasks').filter(t => !t.done && t.dueDate && t.dueDate < today).sort((a, b) => a.dueDate.localeCompare(b.dueDate)) : [];
        const events = S.all('events').filter(e => !e.taskId && e.date >= from && e.date <= to).sort((a, b) => a.date.localeCompare(b.date) || String(a.title).localeCompare(String(b.title)));
        if (!tasks.length && !events.length && !late.length) { bot(h('p', `🌿 No tenés entregas ni eventos para ${label}. ¡Aprovechá para adelantar algo o descansar!`)); return; }
        const days = new Map();
        for (const t of tasks) { if (!days.has(t.dueDate)) days.set(t.dueDate, { tasks: [], events: [] }); days.get(t.dueDate).tasks.push(t); }
        for (const e of events) { if (!days.has(e.date)) days.set(e.date, { tasks: [], events: [] }); days.get(e.date).events.push(e); }
        const sorted = [...days.entries()].sort((a, b) => a[0].localeCompare(b[0]));
        // Comentario «inteligente»: lo urgente y los días cargados
        const notes = [];
        const qs = tasks.reduce((a, t) => a + (D.taskQuestions(t) || 0), 0);
        notes.push(tasks.length || events.length ? `Tenés ${tasks.length ? U.plural(tasks.length, 'entrega', 'entregas') : 'ninguna entrega'}${events.length ? ` y ${U.plural(events.length, 'evento', 'eventos')}` : ''}${qs ? ` (≈ ${qs} preguntas para responder)` : ''}.` : `No tenés entregas ni eventos para ${label}.`);
        if (tasks[0]) notes.push(`Lo más urgente es «${tasks[0].title}», ${fold(U.countdown(tasks[0].dueDate).text).startsWith('hoy') ? 'que vence hoy' : `para el ${U.fmtDate(tasks[0].dueDate, true)}`}.`);
        const busy = sorted.filter(([, d]) => d.tasks.length + d.events.length >= 3);
        if (busy.length) notes.push(`Ojo: el ${U.fmtDate(busy[0][0], true)} está cargado (${busy[0][1].tasks.length + busy[0][1].events.length} cosas). Conviene adelantar algo antes.`);
        if (late.length) notes.push(`Además, ${late.length === 1 ? 'hay 1 pendiente atrasado' : `hay ${late.length} pendientes atrasados`}.`);
        botMid(h('p', intro || `🗓 Esto tenés para ${label}:`), h('p.as-verdict', notes.join(' ')),
          late.length ? h('div.as-day.late', h('div.as-day-h', '⚠ Atrasados'), late.map(taskRow)) : null,
          sorted.map(([date, d]) => h('div.as-day', h('div.as-day-h', (s => s.charAt(0).toUpperCase() + s.slice(1))(U.fmtDate(date, true)), h('small', ` · ${U.countdown(date).text}`)),
            d.tasks.map(taskRow),
            d.events.map(e => h('button.as-res.as-ev', { type: 'button', style: { '--c': e.color || '#4fb7a8' }, on: { click: () => DX.wm.open('calendar', { date: e.date }) } },
              h('span.as-res-ic', '📅'), h('span.as-res-t', h('b', e.title), e.description ? h('small', e.description) : null))))),
          actions(btn('📋 Abrir Pendientes', () => DX.wm.open('tasks', {}), 'primary'), btn('📅 Abrir el Calendario', () => DX.wm.open('calendar', { date: from }), 'blue')));
      }
      /** Un pendiente con sus adjuntos (archivos, notas y enlaces), listos para abrir. */
      function taskRow(t) {
        const c = C && C.categoryOf(t);
        const lists = t.lists || []; const all = lists.reduce((a, l) => a + l.items.length, 0), done = lists.reduce((a, l) => a + l.items.filter(i => i.done).length, 0);
        const info = [t.dueDate ? `📅 ${U.fmtDate(t.dueDate)}` : 'sin fecha', c ? `📚 ${C.catLabel(c)}` : null, D.taskQuestions(t) != null ? `❓ ${D.taskQuestions(t)} preguntas` : null, all ? `☑ ${done}/${all}` : null].filter(Boolean).join(' · ');
        const atts = (t.attachments || []).filter(r => D.item(r));
        const links = t.links || [];
        return h('div.as-task', { style: { '--c': c ? D.folderColor(c) : '#cfdcbc' } },
          h('button.as-task-h', { type: 'button', title: 'Abrir el pendiente', on: { click: () => DX.wm.open('tasks', { taskId: t.id }) } }, h('span', '📋'), h('span.as-res-t', h('b', t.title), h('small', info))),
          atts.length || links.length ? h('div.as-atts',
            atts.map(r => h('button.as-att', { type: 'button', title: 'Abrir el adjunto', on: { click: () => openRef(r) } }, h('span.as-att-ic', { html: D.iconFor(r) }), D.itemName(r))),
            links.map(l => h('button.as-att', { type: 'button', title: l.url, on: { click: () => (DX.openURL ? DX.openURL(l.url) : window.open(l.url, '_blank', 'noopener')) } }, '🔗 ', l.title || l.url))) : null);
      }

      /* =====================================================================
         CONSEJERO: «¿Qué pendiente hago ahora?» y «Plan de estudio»
         Reglas a la vista (sin IA externa): fecha de entrega, prioridad, tipo
         (examen o TP), cantidad de preguntas y consignas, lo que ya hiciste,
         cómo venís con cada materia, días de clase y días de estudio.
         ===================================================================== */
      const EXAMS = new Set(['examen', 'parcial', 'final', 'recu']);
      const kindIdOf = t => (DX.taskKinds ? DX.taskKinds.of(t).id : 'tp');
      const kindLbl = t => (DX.taskKinds ? DX.taskKinds.of(t).one : 'trabajo');
      const fmtH = x => { const m = Math.round(x * 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`; };
      /** Horas estimadas que le faltan a un pendiente (aproximado, con la regla explicada). */
      function effortOf(t) {
        const k = kindIdOf(t), q = D.taskQuestions(t);
        const items = (t.lists || []).flatMap(l => l.items || []), doneItems = items.filter(i => i.done).length;
        let hrs, why;
        if (EXAMS.has(k)) { hrs = k === 'final' ? 8 : 5; why = `un ${kindLbl(t)} lleva ≈ ${hrs} h de estudio`; if (Number(t.studyDays) > 0) { hrs = Math.max(hrs, Number(t.studyDays) * 1.2); why = `elegiste ${t.studyDays} días de estudio`; } }
        else if (k === 'expo' || k === 'defensa') { hrs = 3; why = 'una exposición lleva ≈ 3 h de preparación'; }
        else if (q != null && q > 0) { hrs = Math.max(0.5, q * 0.3); why = `${q} preguntas × ≈ 18 min`; }
        else if (items.length) { hrs = Math.max(0.5, items.length * 0.4); why = `${items.length} consignas × ≈ 25 min`; }
        else { hrs = 2; why = 'sin preguntas ni consignas cargadas, calculo ≈ 2 h'; }
        const frac = items.length ? doneItems / items.length : 0;
        const left = Math.max(0.5, Math.round(hrs * (1 - frac) * 2) / 2);
        return { hrs: left, total: hrs, frac, why, items: items.length, doneItems };
      }
      /** Cómo venís con una materia: terminados vs. vencidos sin terminar. */
      function subjectHealth(subjId) {
        if (!subjId) return null;
        const ts = S.all('tasks').filter(t => (t.tagIds || []).includes(subjId));
        const today = U.today();
        const done = ts.filter(t => t.done).length, late = ts.filter(t => !t.done && t.dueDate && t.dueDate < today).length;
        return { done, late, total: ts.length };
      }
      const nextClassIn = (subjId, from = U.today()) => {
        const cd = subjId && D.classDaysOf(subjId); if (!cd) return null;
        for (let i = 0; i < 8; i++) { const d = U.addDays(from, i); const [y, m, dd] = d.split('-').map(Number); if (cd.days.includes(new Date(y, m - 1, dd).getDay())) return { days: i, date: d, folder: cd.folder }; }
        return null;
      };
      const focusMin = taskId => (DX.pomodoro ? DX.pomodoro.sessions().filter(x => x.taskId === taskId).reduce((a, x) => a + x.minutes, 0) : 0);
      /** Puntaje de un pendiente + los motivos (cada uno con su peso). */
      function scoreTask(t) {
        const today = U.today();
        const left = t.dueDate ? U.diffDays(today, t.dueDate) : null;
        const k = kindIdOf(t), ef = effortOf(t), c = C && C.categoryOf(t);
        const reasons = []; let s = 0;
        const add = (n, text) => { s += n; if (text) reasons.push({ n, text }); };
        // 1) qué tan cerca está la entrega
        if (left == null) add(6, 'no tiene fecha de entrega, así que puede esperar un poco');
        else if (left < 0) add(100 + Math.min(25, -left * 3), `está vencido hace ${U.plural(-left, 'día', 'días')}: cuanto antes lo entregues, mejor`);
        else if (left === 0) add(95, 'se entrega HOY');
        else if (left === 1) add(85, 'se entrega mañana');
        else add(Math.max(5, 92 - left * 9), `se entrega en ${left} días (${U.fmtDate(t.dueDate, true)})`);
        // 2) cuánto trabajo es comparado con el tiempo que queda
        if (left != null && left >= 0) {
          const perDay = ef.hrs / Math.max(1, left);
          if (perDay >= 2) add(Math.min(30, perDay * 9), `es mucho trabajo para el tiempo que queda (≈ ${fmtH(ef.hrs)}, ${fmtH(perDay)} por día)`);
          else if (perDay >= 0.75) add(perDay * 8, `lleva ≈ ${fmtH(ef.hrs)} y conviene repartirlo (${fmtH(perDay)} por día)`);
          else add(perDay * 6, null);
        }
        // 3) tipo: examen / exposición / TP
        if (EXAMS.has(k)) add(12, `es un ${kindLbl(t)}: se estudia de a poco, no conviene dejarlo para el final`);
        else if (k === 'expo') add(6, 'es una exposición: necesita ensayo');
        else if (k === 'defensa') add(7, 'es una defensa oral: hay que repasar y ensayar en voz alta');
        else if (k === 'otro') add(-3, null);
        // 4) prioridad que elegiste
        if (t.priority === 'alta') add(18, 'le pusiste prioridad alta 🔥');
        else if (t.priority === 'baja') add(-12, 'le pusiste prioridad baja');
        // 5) cómo venís con la materia (pocos trabajos entregados)
        const hl = c && c.isSubject ? subjectHealth(c.id) : null;
        if (hl && hl.late >= 1) add(Math.min(16, 6 + hl.late * 4), `en ${c.name} tenés ${U.plural(hl.late, 'trabajo vencido', 'trabajos vencidos')} sin entregar`);
        else if (hl && hl.total >= 3 && hl.done / hl.total < 0.34) add(8, `de ${c.name} entregaste pocos trabajos (${hl.done} de ${hl.total})`);
        // 6) ya empezado → terminarlo cuesta menos
        if (ef.frac > 0 && ef.frac < 1) add(5, `ya hiciste ${ef.doneItems} de ${ef.items} consignas: terminarlo cuesta poco`);
        const fm = focusMin(t.id); if (fm >= 20 && !(ef.frac > 0)) add(3, `ya le dedicaste ${fmtH(fm / 60)} en el Pomodoro`);
        // 7) días de estudio que elegiste
        if (Number(t.studyDays) > 0 && left != null && left >= 0 && left <= Number(t.studyDays)) add(8, `según tus ${t.studyDays} días de estudio, ya deberías estar estudiando`);
        // 8) clase de la materia antes de la entrega (para consultar dudas)
        const nc = c ? nextClassIn(c.id) : null;
        if (nc && left != null && left >= 0 && nc.days <= 1 && nc.date <= t.dueDate) add(3, `${nc.days === 0 ? 'hoy' : 'mañana'} tenés clase de ${nc.folder.name}: si lo empezás, podés llevar dudas`);
        return { t, s, reasons: reasons.sort((a, b) => b.n - a.n), left, ef, c, k };
      }
      function adviseNext() {
        const list = S.all('tasks').filter(t => !t.done).map(scoreTask).sort((a, b) => b.s - a.s);
        if (!list.length) return bot(h('p', '🌿 No tenés pendientes sin terminar. ¡Tiempo libre! Si querés, adelantá lectura o repasá con el Pomodoro.'));
        const top = list[0], rest = list.slice(1, 4);
        const c = top.c;
        const poms = Math.max(1, Math.round(Math.min(top.ef.hrs, 2) * 60 / 25));
        botMid(h('p', '🎯 ', h('b', 'Te recomiendo hacer ahora:')),
          taskRow(top.t),
          h('p.as-verdict', `¿Por qué? Porque ${top.reasons.slice(0, 4).map(r => r.text).join('; ')}.`),
          h('p.small', `⏱ Le calculo ≈ ${fmtH(top.ef.hrs)} de trabajo (${top.ef.why}${top.ef.frac ? `, ya hiciste el ${Math.round(top.ef.frac * 100)}%` : ''}). Para arrancar: ${U.plural(poms, 'bloque', 'bloques')} de Pomodoro.`),
          rest.length ? h('div', h('p', h('b', 'Después:')), h('ol.as-sum', rest.map(r => h('li', h('b', r.t.title), ` — ${r.reasons[0] ? r.reasons[0].text : 'puede esperar'}${r.c ? ` · ${r.c.name}` : ''}`)))) : null,
          list.length > 1 && list[0].s - list[1].s < 6 ? h('p.small', `Ojo: «${list[1].t.title}» está casi igual de urgente; si te sobra tiempo, seguí con ese.`) : null,
          actions(
            DX.pomodoro ? btn('🥕 Empezar Pomodoro con esto', () => { DX.pomodoro.setTask(top.t.id); DX.pomodoro.start(); DX.study.open('pomodoro'); }, 'primary') : null,
            btn('📋 Abrir el pendiente', () => DX.wm.open('tasks', { taskId: top.t.id }), 'blue'),
            btn('🗺 Plan de estudio', () => send('Plan de estudio'))),
          h('p.small', `Lo calculo con reglas: entrega, prioridad, tipo (examen o TP), preguntas y consignas, lo que ya hiciste y cómo venís con cada materia. ${c ? '' : 'Tip: asigná una materia a tus pendientes para que pueda tener en cuenta cómo venís en cada una.'}`));
      }
      /* ---------- «Empezá un pomodoro», «/pomodoro», «pomodoro de 1 hora de Matemática», «pomodoro con el TP 3» ----------
         Si en el mensaje ya está el tiempo o el pendiente/materia, no lo pregunta. */
      const NUMW = { un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4 };
      const DUR_RE = /\b(?:(?:(\d+(?:[.,]\d+)?|una?|dos|tres|cuatro)\s*(?:h|hs|hr|hrs|horas?))(?:\s*y\s*(?:(media)|(\d+)\s*(?:m|min|mins|minutos?)))?|(media)\s+hora|(un)\s+cuarto\s+de\s+hora|(\d+)\s*(?:m|min|mins|minutos?))\b/;
      function parseMinutes(f) {
        if (/\b(?:una\s+)?hora\s+y\s+media\b/.test(f) && !/\b(?:\d+|dos|tres|cuatro)\s+horas?\s+y\s+media\b/.test(f)) return 90;
        const m = f.match(DUR_RE); if (!m) return 0;
        let min = 0;
        if (m[1]) { const n = NUMW[m[1]] || parseFloat(m[1].replace(',', '.')); min = n * 60 + (m[2] ? 30 : m[3] ? +m[3] : 0); }
        else if (m[4]) min = 30; else if (m[5]) min = 15; else if (m[6]) min = +m[6];
        return min >= 1 ? Math.max(5, Math.min(240, Math.round(min))) : 0;
      }
      const fmtMin = m => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`);
      function pomoChat(raw) {
        const P = DX.pomodoro;
        if (!P) return bot(h('p', 'El Pomodoro no está disponible.'));
        const f = fold(raw);
        // «pausá el pomodoro», «terminá / pará el pomodoro»
        if (/\b(?:paus\w*)\b/.test(f)) { if (P.state.running) { P.pause(); return bot(h('p', '⏸ Pausé el Pomodoro. Decime «seguí» o tocá ▶ en mi burbujita.')); } return bot(h('p', 'El Pomodoro no está corriendo.')); }
        if (/\b(?:segui|reanud\w*|continu\w*)\b/.test(f) && P.state.sessionStart && !P.state.running) { P.start(); return bot(h('p', '▶ ¡Seguimos!')); }
        if (/\b(?:termin\w*|para(?:lo)?|deten\w*|cort\w*|frena\w*|apaga\w*|stop)\b/.test(f) && !/\b(?:empez|arranc|inici)/.test(f)) { P.pause(); P.reset(); return bot(h('p', '⏹ Listo, paré el Pomodoro.')); }
        const ask = { min: parseMinutes(f), target: null, none: false };
        const rest = f.replace(/\b(?:una\s+)?hora\s+y\s+media\b/, ' ').replace(DUR_RE, ' ').replace(/^\W*\/pomodoro\b/, ' ')
          .replace(/\b(?:pomodoros?|empez\w*|empeza|arranc\w*|inici\w*|comenz\w*|pon\w*|hac\w*|quiero|activ\w*|start|estudi\w*|un|uno|una|de|del|con|para|sobre|la|el|los|las|mi|materia|pendiente|tarea|por\s+favor|porfa|ahora|ya|bloque|sesion|tiempo|durante|me|vamos|dale|a)\b/g, ' ')
          .replace(/[^a-z0-9ñ\s]/g, ' ').replace(/\s+/g, ' ').trim();
        if (/^(?:sin|ninguno|nada|libre)\b/.test(rest)) ask.none = true;
        else if (rest.length >= 2) {
          ask.target = resolveOption(rest);
          if (!ask.target) bot(h('p', `🤔 No encontré «${rest}» entre tus materias ni tus pendientes sin terminar.`));
        }
        const next = () => { if (!ask.target && !ask.none) return askTarget(); if (!ask.min) return askMin(); go(); };
        function askTarget() {
          const tasks = S.all('tasks').filter(t => !t.done).map(scoreTask).sort((a, b) => b.s - a.s).slice(0, 5);
          const subs = D.subjects().slice(0, 8);
          const msg = bot(h('p', '🥕 ¿Con qué pendiente o materia estudiamos?'),
            tasks.length ? h('p.small', 'Tus pendientes más urgentes:') : null,
            tasks.length ? actions(...tasks.map((x, i) => btn(`📋 ${x.t.title.slice(0, 40)}`, () => pickT({ kind: 'task', t: x.t, label: x.t.title }), i === 0 ? 'primary' : ''))) : null,
            subs.length ? h('p.small', 'O una materia:') : null,
            subs.length ? actions(...subs.map(c => btn(`📚 ${c.name}`, () => pickT({ kind: 'subj', c, label: c.name }), 'blue'))) : null,
            actions(btn('⏱ Sin pendiente', () => { done(); ask.none = true; me('Sin pendiente'); next(); })),
            h('p.small', 'O escribí el nombre del pendiente o de la materia.'));
          const done = () => { waitAnswer = null; msg.querySelectorAll('.as-actions').forEach(a => a.remove()); };
          const pickT = r => { done(); me(r.label); ask.target = r; next(); };
          const onText = text => {
            const t = fold(text).replace(/[^a-z0-9ñ\s]/g, ' ').replace(/\b(?:el|la|de|del|con|materia|pendiente)\b/g, ' ').replace(/\s+/g, ' ').trim();
            if (/^(?:sin|ninguno|nada|libre|no)\b/.test(t)) { done(); ask.none = true; return next(); }
            const r = t.length >= 2 ? resolveOption(t) : null;
            if (r) { done(); ask.target = r; if (!ask.min) ask.min = parseMinutes(fold(text)); return next(); }
            bot(h('p', `🤔 No encontré «${text}». Tocá uno de los botones o escribilo de otra forma.`)); waitAnswer = onText;
          };
          waitAnswer = onText;
        }
        function askMin() {
          const def = (P.cfg && P.cfg().focus) || 25;
          const opts = [...new Set([def, 25, 45, 60, 90])];
          const msg = bot(h('p', `⏱ ¿Cuánto tiempo estudiamos${ask.target ? ` ${ask.target.kind === 'subj' ? `${ask.target.label}` : `«${ask.target.label}»`}` : ''}?`),
            actions(...opts.map((m, i) => btn(`${fmtMin(m)}${m === def ? ' (lo de siempre)' : ''}`, () => pickM(m), i === 0 ? 'primary' : ''))),
            h('p.small', 'O escribilo: «40 min», «1 hora», «hora y media».'));
          const done = () => { waitAnswer = null; const a = msg.querySelector('.as-actions'); if (a) a.remove(); };
          const pickM = m => { done(); me(fmtMin(m)); ask.min = m; next(); };
          const onText = text => { const m = parseMinutes(fold(text)) || (/^\s*\d{1,3}\s*$/.test(text) ? Math.max(5, Math.min(240, +text)) : 0); if (m) { done(); ask.min = m; return next(); } bot(h('p', 'No entendí el tiempo 🙈. Escribilo como «40 min» o «1 hora».')); waitAnswer = onText; };
          waitAnswer = onText;
        }
        async function go() {
          const was = P.state.running;
          if (ask.target && ask.target.kind === 'task') P.setTask(ask.target.t.id);
          else { P.setTask(null); P.setSubject(ask.target && ask.target.kind === 'subj' ? ask.target.c.id : null); }
          await P.startFocus(ask.min);
          const what = ask.target ? (ask.target.kind === 'subj' ? ` de ${ask.target.label}` : ` con «${ask.target.label}»`) : '';
          bot(h('p', `🥕 ¡Arrancamos! ${fmtMin(ask.min)} de estudio${what}.${was ? ' (Corté el que estaba corriendo.)' : ''}`),
            h('p.small', 'Yo llevo la cuenta en mi burbujita, al lado mío: desde ahí pausás o te tomás el descanso. Cada tanto te cuento cómo venís.'),
            actions(btn('⏱ Ver el Pomodoro', () => DX.study.open('pomodoro'), 'blue')));
        }
        next();
      }
      /* ---------- «¿Qué pendiente de Matemática empiezo primero?» ----------
         Ordena los pendientes de esa materia con las mismas reglas que «¿qué hago ahora?», mostrando
         lo que más pesa: fecha de entrega y cantidad de preguntas/consignas (cuánto trabajo es). */
      function subjectNext(c) {
        const today = U.today();
        const list = S.all('tasks').filter(t => !t.done && (t.tagIds || []).includes(c.id)).map(scoreTask).sort((a, b) => b.s - a.s);
        if (!list.length) return bot(h('p', `🌿 No tenés pendientes de ${c.name} sin terminar.`), actions(btn('🎯 ¿Y de todo lo demás?', () => adviseNext())));
        const facts = x => {
          const q = D.taskQuestions ? D.taskQuestions(x.t) : null;
          const left = x.left;
          return [
            x.t.dueDate ? `📅 ${left < 0 ? `vencido hace ${U.plural(-left, 'día', 'días')}` : left === 0 ? 'se entrega HOY' : left === 1 ? 'se entrega mañana' : `entrega en ${left} días (${U.fmtDate(x.t.dueDate)})`}` : '📅 sin fecha',
            q != null ? `❓ ${U.plural(q, 'pregunta', 'preguntas')}` : x.ef.items ? `☑ ${U.plural(x.ef.items, 'consigna', 'consignas')}` : null,
            x.ef.frac > 0 ? `✔ hiciste ${x.ef.doneItems} de ${x.ef.items}` : null,
            `⏱ ≈ ${fmtH(x.ef.hrs)}`,
          ].filter(Boolean).join(' · ');
        };
        const top = list[0], second = list[1];
        // Por qué este y no el segundo: comparo entrega y cantidad de trabajo
        let vs = '';
        if (second) {
          const a = top, b = second;
          const qa = D.taskQuestions ? D.taskQuestions(a.t) : null, qb = D.taskQuestions ? D.taskQuestions(b.t) : null;
          const dueA = a.t.dueDate || '9999', dueB = b.t.dueDate || '9999';
          if (dueA < dueB && a.ef.hrs >= b.ef.hrs) vs = `se entrega antes que «${b.t.title}» y además es más trabajo${qa != null && qb != null ? ` (${qa} preguntas contra ${qb})` : ''}`;
          else if (dueA < dueB) vs = `se entrega antes que «${b.t.title}»${qa != null && qb != null && qa < qb ? `, y como tiene menos preguntas (${qa} contra ${qb}) lo terminás rápido` : ''}`;
          else if (dueA === dueB) vs = `se entrega el mismo día que «${b.t.title}», pero ${a.ef.hrs > b.ef.hrs ? `es más largo (≈ ${fmtH(a.ef.hrs)} contra ${fmtH(b.ef.hrs)}): conviene arrancarlo primero` : `es más corto (≈ ${fmtH(a.ef.hrs)}): te lo sacás de encima y después seguís con el otro`}`;
          else vs = `aunque «${b.t.title}» se entrega antes, este ${a.reasons[0] ? a.reasons[0].text : 'tiene más apuro'}`;
        }
        const poms = Math.max(1, Math.round(Math.min(top.ef.hrs, 2) * 60 / 25));
        botMid(h('p', '🎯 ', h('b', `De ${c.name}, empezá por «${top.t.title}».`)),
          h('p.as-verdict', `¿Por qué? ${top.reasons.slice(0, 3).map(r => r.text).join('; ')}${vs ? `. Además, ${vs}` : ''}.`),
          h('ol.as-sum.as-rank', list.slice(0, 8).map((x, i) => h('li', { class: i === 0 ? 'win' : null }, h('b', x.t.title), h('br'), h('small', facts(x))))),
          second && top.s - second.s < 6 ? h('p.small', `Ojo: «${second.t.title}» está casi igual de urgente.`) : null,
          h('p.small', `⏱ Para arrancar: ${U.plural(poms, 'bloque', 'bloques')} de Pomodoro.`),
          actions(
            DX.pomodoro ? btn('🥕 Empezar Pomodoro con esto', () => { DX.pomodoro.setTask(top.t.id); DX.pomodoro.start(); DX.study.open('pomodoro'); }, 'primary') : null,
            btn('📋 Abrir el pendiente', () => DX.wm.open('tasks', { taskId: top.t.id }), 'blue')),
          h('p.small', 'Ordeno por fecha de entrega, cantidad de preguntas y consignas (cuánto trabajo es), lo que ya hiciste, prioridad y tipo (examen o TP).'));
      }
      /* ---------- «¿Qué me conviene más? ¿Empezar con Matemática o Historia?» / «¿TP 3 o el informe?» ---------- */
      /** Saca las dos (o más) opciones del pedido: «empezar con X o Y», «entre X y Y», «X o Y?» */
      function compareParts(raw) {
        let s = fold(raw).replace(/[¿?¡!.]/g, ' ').replace(/\s+/g, ' ').trim();
        const ent = s.match(/\bentre\s+(.+?)\s+y\s+(.+)$/);
        let parts;
        if (ent) parts = [ent[1], ent[2]];
        else {
          s = s.replace(/^.*?\b(?:empezar|empiezo|arrancar|arranco|hacer|hago|estudiar|estudio|comenzar|comienzo|seguir|sigo|priorizar|terminar)\b\s*(?:con|por|a|primero)?\s*/, '')
            .replace(/^.*?\b(?:conviene|convendria|mejor|deberia|preferible)\b\s*(?:mas|empezar\s+(?:con|por))?\s*/, '');
          parts = s.split(/\s+(?:o|u|o\s+bien|o\s+mejor|versus|vs)\s+/);
        }
        const clean = p => p.replace(/\b(?:primero|ahora|hoy|mas|que\s+me\s+conviene|me\s+conviene|conviene|empezar\s+(?:con|por)|con|por)\b/g, ' ')
          .replace(/^\s*(?:el|la|los|las|mi|mis|un|una)\s+/, '').replace(/\b(?:la\s+)?materia\s+(?:de\s+)?|\b(?:el\s+)?(?:pendiente|tarea|trabajo)\s+(?:de\s+)?(?=\S)/g, ' ')
          .replace(/^\s*(?:el|la|los|las|de|del)\s+/, '').replace(/\s+/g, ' ').trim();
        return parts.map(clean).filter(p => p.length >= 2).slice(0, 4);
      }
      /** «matematica» → la materia; «tp 3 de historia» → el pendiente que más se parece. */
      function resolveOption(p) {
        const f = ` ${p} `;
        const cats = (DX.taskCats ? DX.taskCats.categories() : D.subjects()).filter(c => fold(c.name).trim().length >= 3);
        const pending = S.all('tasks').filter(t => !t.done);
        // ¿un pendiente? (palabras del título; los números pesan mucho: «tp 3»)
        const words = p.split(/\s+/).filter(w => w.length >= 2 && !/^(?:de|del|la|el|los|las|y|en|para)$/.test(w));
        let bestT = null, bestS = 0;
        for (const t of pending) {
          const tt = ` ${fold(t.title).replace(/[^a-z0-9ñ]+/g, ' ')} `;
          let sc = 0; for (const w of words) if (tt.includes(` ${w} `)) sc += /^\d+$/.test(w) ? 3 : 2; else if (w.length >= 4 && tt.includes(w)) sc += 1;
          if (fold(t.title).trim() === p) sc += 5;
          if (sc > bestS) { bestS = sc; bestT = t; }
        }
        const cat = cats.filter(c => { const n = fold(c.name).trim(); return f.includes(` ${n} `) || (p.length >= 4 && n.startsWith(p)) || (n.length >= 4 && p === n); }).sort((a, b) => (b.isSubject ? 1 : 0) - (a.isSubject ? 1 : 0) || b.name.length - a.name.length)[0];
        const taskOnlyWords = words.filter(w => !(cat && fold(cat.name).includes(w)));
        if (bestT && (bestS >= 3 && (!cat || taskOnlyWords.length >= 1))) return { kind: 'task', t: bestT, label: bestT.title };
        if (cat) return { kind: 'subj', c: cat, label: cat.name };
        if (bestT && bestS >= 2) return { kind: 'task', t: bestT, label: bestT.title };
        return null;
      }
      /** Puntaje de una materia: lo más urgente que tiene + cuánto trabajo acumula + cómo venís. */
      function scoreSubject(c) {
        const ts = S.all('tasks').filter(t => !t.done && (t.tagIds || []).includes(c.id)).map(scoreTask).sort((a, b) => b.s - a.s);
        const reasons = []; let s = 0;
        const add = (n, text) => { s += n; if (text) reasons.push({ n, text }); };
        if (!ts.length) add(-20, `no tenés pendientes de ${c.name} sin terminar`);
        else {
          const top = ts[0];
          add(top.s, `lo más urgente es «${top.t.title}»: ${top.reasons[0] ? top.reasons[0].text : 'sin apuro'}`);
          if (ts.length > 1) add(Math.min(20, ts.slice(1).reduce((a, x) => a + x.s, 0) * 0.15), `tiene ${ts.length} pendientes sin terminar`);
          const hrs = ts.reduce((a, x) => a + x.ef.hrs, 0);
          if (hrs >= 3) add(Math.min(10, hrs), `acumula ≈ ${fmtH(hrs)} de trabajo`);
        }
        const hl = c.isSubject ? subjectHealth(c.id) : null;
        if (hl && hl.late) add(Math.min(14, 5 + hl.late * 3), `tenés ${U.plural(hl.late, 'trabajo vencido', 'trabajos vencidos')}`);
        const nc = nextClassIn(c.id);
        if (nc && nc.days <= 1 && ts.length) add(4, `${nc.days === 0 ? 'hoy' : 'mañana'} tenés clase: podés llevar dudas`);
        return { s, reasons: reasons.sort((a, b) => b.n - a.n), top: ts[0] || null, n: ts.length };
      }
      function compareChoice(raw) {
        const parts = compareParts(raw);
        if (parts.length < 2) return false;
        const opts = parts.map(p => ({ p, r: resolveOption(p) }));
        const missing = opts.filter(o => !o.r);
        if (missing.length) {
          const subs = D.subjects().map(x => x.name).slice(0, 8);
          bot(h('p', `🤔 No encontré ${missing.map(o => `«${o.p}»`).join(' ni ')} entre tus materias ni tus pendientes sin terminar.`),
            subs.length ? h('p.small', `Tus materias: ${subs.join(', ')}.`) : null,
            h('p.small', 'Probá con el nombre de la materia o del pendiente, por ejemplo: «¿me conviene empezar con Matemática o Historia?».'));
          return true;
        }
        const scored = opts.map(o => {
          if (o.r.kind === 'task') { const x = scoreTask(o.r.t); return { ...o, s: x.s, reasons: x.reasons, task: o.r.t, ef: x.ef, what: 'pendiente' }; }
          const x = scoreSubject(o.r.c); return { ...o, s: x.s, reasons: x.reasons, task: x.top ? x.top.t : null, ef: x.top ? x.top.ef : null, what: 'materia', n: x.n };
        }).sort((a, b) => b.s - a.s);
        const win = scored[0], second = scored[1], close = win.s - second.s < 6;
        const name = x => `${x.what === 'materia' ? '' : '«'}${x.r.label}${x.what === 'materia' ? '' : '»'}`;
        // Casi empatados: conviene lo más corto primero (una victoria rápida) o lo que ya empezaste
        let tie = '';
        if (close && win.ef && second.ef) {
          const shorter = win.ef.hrs <= second.ef.hrs ? win : second;
          tie = `Están casi igual de urgentes. Si querés, empezá por ${name(shorter)}: lleva menos (≈ ${fmtH(shorter.ef.hrs)}) y te lo sacás de encima rápido.`;
        }
        const poms = win.ef ? Math.max(1, Math.round(Math.min(win.ef.hrs, 2) * 60 / 25)) : 2;
        botMid(h('p', '⚖️ ', h('b', `Te conviene empezar con ${name(win)}.`)),
          h('div.as-compare', scored.map((x, i) => h('div.as-cmp', { class: i === 0 ? 'as-cmp win' : 'as-cmp' },
            h('b', `${i === 0 ? '🥇' : i === 1 ? '🥈' : '🥉'} ${x.r.label}`), h('small', ` · ${x.what}${x.what === 'materia' && x.n != null ? ` (${U.plural(x.n, 'pendiente', 'pendientes')})` : ''}${x.task && x.task.dueDate ? ` · entrega ${U.fmtDate(x.task.dueDate)}` : ''}`),
            h('ul.as-sum', x.reasons.slice(0, 3).map(r => h('li', r.text)))))),
          h('p.as-verdict', `¿Por qué? Porque ${win.reasons.slice(0, 3).map(r => r.text).join('; ') || 'tiene más apuro'}${second.reasons[0] ? `, y ${name(second)} ${second.s < 0 ? 'no tiene nada urgente' : 'puede esperar un poco más'}` : ''}.`),
          tie ? h('p.small', `💡 ${tie}`) : null,
          win.what === 'materia' && win.task ? h('p.small', `📋 De ${win.r.label}, arrancá por «${win.task.title}».`) : null,
          actions(
            DX.pomodoro && win.task ? btn(`🥕 Empezar Pomodoro (${U.plural(poms, 'bloque', 'bloques')})`, () => { DX.pomodoro.setTask(win.task.id); DX.pomodoro.start(); DX.study.open('pomodoro'); }, 'primary') : null,
            win.task ? btn('📋 Abrir el pendiente', () => DX.wm.open('tasks', { taskId: win.task.id }), 'blue') : null,
            btn('🎯 ¿Y entre todos?', () => adviseNext())),
          h('p.small', 'Lo comparo con las mismas reglas que «¿qué hago ahora?»: entrega, prioridad, tipo (examen o TP), cuánto trabajo es, lo que ya hiciste y cómo venís con cada materia.'));
        return true;
      }
      /** Plan de estudio: reparte las horas de los próximos pendientes en los días que quedan. */
      function studyPlan(hoursPerDay) {
        const today = U.today();
        const cap = hoursPerDay || Number(S.setting('study.dailyHours', 2.5)) || 2.5;
        let pend = S.all('tasks').filter(t => !t.done && t.dueDate).map(scoreTask);
        const late = pend.filter(x => x.left < 0);
        const soon = pend.filter(x => x.left >= 0).sort((a, b) => a.t.dueDate.localeCompare(b.t.dueDate));
        let chosen = soon.filter(x => x.left <= 14);
        if (chosen.length < 3) chosen = soon.slice(0, Math.max(3, chosen.length));
        chosen = [...late, ...chosen];
        if (!chosen.length) return bot(h('p', '🌿 No tenés pendientes con fecha de entrega. Poneles fecha (o pedime «creá un pendiente…») y te armo el plan.'));
        // tareas a repartir: cada una debe quedar lista el día ANTES de la entrega (los exámenes, con repaso ese día)
        const jobs = chosen.map(x => ({ x, need: x.ef.hrs, deadline: x.left < 0 ? today : (x.left === 0 ? today : U.addDays(x.t.dueDate, -1)), review: EXAMS.has(x.k) && x.left >= 1 }));
        const lastDay = jobs.reduce((m, j) => (j.deadline > m ? j.deadline : m), today);
        const nDays = U.diffDays(today, lastDay) + 1;
        const days = []; for (let i = 0; i < nDays; i++) days.push({ d: U.addDays(today, i), left: cap, blocks: [] });
        // repaso corto de examen el día anterior
        for (const j of jobs) if (j.review) { const day = days.find(d => d.d === j.deadline); if (day) { const r = Math.min(0.5, j.need); day.blocks.push({ j, h: r, review: true }); day.left -= r; j.need -= r; } }
        // primero lo que vence antes (EDF), en tramos de máx. 1,5 h por pendiente y por día para no saturarte
        for (const day of days) {
          const active = jobs.filter(j => j.need > 0.01 && day.d <= j.deadline).sort((a, b) => a.deadline.localeCompare(b.deadline) || b.x.s - a.x.s);
          for (const j of active) {
            if (day.left < 0.25) break;
            const daysLeftForJob = Math.max(1, U.diffDays(day.d, j.deadline) + 1);
            const even = j.need / daysLeftForJob;
            const take = Math.min(day.left, j.need, Math.max(Math.min(1.5, Math.ceil(even * 2) / 2), day.d === j.deadline ? j.need : 0.5));
            if (take <= 0) continue;
            const ex = day.blocks.find(b => b.j === j && !b.review); if (ex) ex.h += take; else day.blocks.push({ j, h: take });
            j.need -= take; day.left -= take;
          }
        }
        // segunda pasada: si algo no entró, se usa la capacidad libre que quede antes de su entrega
        for (const j of jobs) for (const day of days) { if (j.need <= 0.01) break; if (day.d > j.deadline || day.left < 0.25) continue; const take = Math.min(day.left, j.need); const ex = day.blocks.find(b => b.j === j && !b.review); if (ex) ex.h += take; else day.blocks.push({ j, h: take }); j.need -= take; day.left -= take; }
        const short = jobs.filter(j => j.need > 0.05);
        const total = jobs.reduce((a, j) => a + j.x.ef.hrs, 0);
        const sameDay = new Map(); for (const x of chosen) if (x.left >= 0) sameDay.set(x.t.dueDate, [...(sameDay.get(x.t.dueDate) || []), x]);
        const clash = [...sameDay.entries()].filter(([, l]) => l.length >= 2);
        const busiest = days.reduce((m, d) => (cap - d.left > cap - m.left ? d : m), days[0]);
        const notes = [];
        notes.push(`Tenés ${U.plural(chosen.length, 'pendiente', 'pendientes')} cerca (≈ ${fmtH(total)} de trabajo en total) y ${U.plural(nDays, 'día', 'días')} para hacerlos, con ${fmtH(cap)} por día.`);
        if (late.length) notes.push(`Primero lo vencido: ${late.map(x => `«${x.t.title}»`).join(', ')}.`);
        if (clash.length) notes.push(`El ${U.fmtDate(clash[0][0], true)} se entregan ${clash[0][1].length} cosas juntas: por eso adelanto una de ellas antes.`);
        if (short.length) notes.push(`⚠ Con ${fmtH(cap)} por día no llegás con ${short.map(j => `«${j.x.t.title}» (faltan ≈ ${fmtH(j.need)})`).join(', ')}. Subí las horas por día, empezá hoy mismo o consultá si podés entregar más tarde.`);
        else notes.push(`✅ Con este ritmo llegás con todo. El día más cargado es el ${U.fmtDate(busiest.d, true)} (${fmtH(cap - busiest.left)}).`);
        const exams = chosen.filter(x => EXAMS.has(x.k) && x.left >= 0);
        if (exams.length) notes.push(`Para ${exams.length === 1 ? 'el examen' : 'los exámenes'}: estudiá en tramos cortos varios días y dejá un repaso el día anterior.`);
        const used = days.filter(d => d.blocks.length);
        const color = x => (x.c ? D.folderColor(x.c) : '#cfdcbc');
        const dayEls = used.map(d => {
          const cls = d.blocks.map(b => b.j.x.c && nextClassIn(b.j.x.c.id, d.d)).filter(n => n && n.days === 0).map(n => n.folder.name);
          return h('div.as-day', h('div.as-day-h', (s => s.charAt(0).toUpperCase() + s.slice(1))(U.fmtDate(d.d, true)), h('small', ` · ${fmtH(cap - d.left)}${cls.length ? ` · clase de ${[...new Set(cls)].join(', ')}` : ''}`)),
            d.blocks.map(b => h('button.as-plan', { type: 'button', style: { '--c': color(b.j.x) }, title: 'Abrir el pendiente', on: { click: () => DX.wm.open('tasks', { taskId: b.j.x.t.id }) } },
              h('b', `${b.review ? '🔁 Repaso: ' : ''}${b.j.x.t.title}`), h('small', `${fmtH(b.h)} · ≈ ${Math.max(1, Math.round(b.h * 60 / 25))} 🥕 · entrega ${U.fmtDate(b.j.x.t.dueDate)}${b.j.x.left < 0 ? ' (vencido)' : ''}`))));
        });
        const capBtns = [1.5, 2.5, 3.5, 5].map(v => btn(`${v === cap ? '✓ ' : ''}${fmtH(v)}/día`, () => { S.setSetting('study.dailyHours', v); studyPlan(v); }, v === cap ? 'blue' : ''));
        const planText = () => used.map(d => `${U.fmtDate(d.d, true)}:\n${d.blocks.map(b => `  • ${b.review ? 'Repaso: ' : ''}${b.j.x.t.title} — ${fmtH(b.h)}`).join('\n')}`).join('\n\n');
        botMid(h('p', '🗺 ', h('b', 'Tu plan de estudio')), h('p.as-verdict', notes.join(' ')), ...dayEls,
          h('p.small', '¿Cuántas horas por día podés estudiar?'), actions(...capBtns),
          actions(btn('🗒 Guardarlo en una nota', async () => {
            const n = D.newNote(null); n.title = `Plan de estudio · ${U.fmtDate(today)}`;
            n.html = `<p>${notes.mapU.esc.join(' ')}</p>` + used.map(d => `<p><b>${U.fmtDate(d.d, true)}</b></p><ul>${d.blocks.map(b => `<li>${b.review ? 'Repaso: ' : ''}${U.esc(b.j.x.t.title)} — ${fmtH(b.h)}</li>`).join('')}</ul>`).join('');
            await D.saveNote(n); UI.toast('🗒 Plan guardado en Notas.', 'ok'); DX.wm.open('notes', { noteId: n.id });
          }, 'primary'), btn('📋 Copiar', () => { navigator.clipboard && navigator.clipboard.writeText(planText()).then(() => UI.toast('Plan copiado.', 'ok')); }), btn('🎯 ¿Qué hago ahora?', () => send('¿Qué pendiente hago ahora?'))),
          h('p.small', 'Cómo lo armo: lo que vence antes va primero; cada pendiente queda listo el día anterior a la entrega; los exámenes se reparten en varios días con un repaso al final; como máximo ≈ 1 h 30 por pendiente por día. Las horas son estimadas (preguntas, consignas y tipo de trabajo).'));
      }

      /* =====================================================================
         /happynewyear · /vacaciones: borrar el año (con copia y respaldo)
         Lo que tenga la etiqueta «respaldo» (o «respaldo» en el nombre, o esté en
         una carpeta «Respaldo») NO se borra.
         ===================================================================== */
      function yearReset() {
        const isKeepName = s => /\brespaldo\b/i.test(fold(s || ''));
        const keepTagIds = new Set(S.all('tags').filter(t => isKeepName(t.name)).map(t => t.id));
        const folders = S.all('folders');
        const keepFolderIds = new Set(); for (const f of folders) if (isKeepName(f.name)) for (const id of D.descendantIds(f.id)) keepFolderIds.add(id);
        const keepTask = t => (t.tagIds || []).some(id => keepTagIds.has(id) || keepFolderIds.has(id)) || isKeepName(t.title);
        const subjects = folders.filter(f => f.isSubject && !keepFolderIds.has(f.id));
        const subjDesc = new Set(); for (const s of subjects) for (const id of D.descendantIds(s.id)) if (!keepFolderIds.has(id)) subjDesc.add(id);
        const tasksAll = S.all('tasks'), tasksDel = tasksAll.filter(t => !keepTask(t));
        const keptTasks = tasksAll.filter(keepTask);
        const eventsDel = S.all('events').filter(e => !e.taskId && !isKeepName(`${e.title} ${e.description || ''}`));
        const filesIn = S.all('files').filter(f => subjDesc.has(f.folderId)).length + S.all('notes').filter(n => subjDesc.has(n.folderId)).length;
        const withDays = folders.filter(f => Array.isArray(f.classDays) && f.classDays.length && !keepFolderIds.has(f.id));
        const nbs = S.all('notebooks').filter(n => !isKeepName(n.name));
        const looseNotes = S.all('notes').filter(n => !subjDesc.has(n.folderId) && !keepFolderIds.has(n.folderId) && !isKeepName(n.title));
        const studyRec = S.all('pomodoro').length + S.all('goals').length;
        const opt = (key, on, label, n, sub) => { const cb = h('input', { type: 'checkbox', checked: on && n > 0, disabled: !n }); cb.dataset.k = key; return h('label.as-yr-opt', cb, h('span', h('b', label), ` (${n})`, sub ? h('small', sub) : null)); };
        const opts = h('div.as-yr-opts',
          opt('subjects', true, '📚 Materias y todo lo que tienen adentro', subjects.length, `${U.plural(subjects.length, 'materia', 'materias')}, ${U.plural(filesIn, 'archivo o nota', 'archivos y notas')}`),
          opt('days', true, '🗓 Horarios (días de clase)', withDays.length, 'de las carpetas que queden'),
          opt('tasks', true, '📋 Pendientes', tasksDel.length, keptTasks.length ? `${U.plural(keptTasks.length, 'pendiente', 'pendientes')} con «respaldo» se ${keptTasks.length === 1 ? 'queda' : 'quedan'}` : 'terminados y sin terminar'),
          opt('events', true, '📅 Eventos del calendario', eventsDel.length, 'las entregas de pendientes se borran con sus pendientes'),
          opt('notebooks', false, '📓 Cuadernos digitales', nbs.length, 'con sus páginas e imágenes'),
          opt('notes', false, '🗒 Notas sueltas (fuera de las materias)', looseNotes.length),
          opt('study', false, '🥕 Historial de Pomodoro y metas', studyRec));
        const backup = h('input', { type: 'checkbox', checked: true });
        const card = botMid(h('p', '🎉 ', h('b', '¡Feliz año nuevo / felices vacaciones!'), ' Puedo dejar todo limpio para el año que viene. Elegí qué borrar:'), opts,
          h('label.as-yr-opt.bk', backup, h('span', h('b', '💾 Descargar una copia de seguridad antes'), h('small', 'Recomendado: con ella podés recuperar todo (Inicio → Copia de seguridad → Importar).'))),
          h('p.small', '🛟 No se borra lo que tenga la etiqueta «respaldo», «respaldo» en el nombre o esté en una carpeta llamada «Respaldo». Los archivos adjuntos de los pendientes que se quedan se mueven a la carpeta «Respaldo».'),
          keepTagIds.size ? null : actions(btn('🏷 Crear la etiqueta «respaldo»', async () => { await D.createTag('respaldo', '#7cbf6a'); UI.toast('🏷 Etiqueta «respaldo» creada: ponésela a los pendientes que quieras guardar y volvé a escribir /vacaciones.', 'ok'); })),
          actions(btn('🗑 Borrar lo elegido', () => run(), 'danger'), btn('Cancelar', () => { card.querySelector('.as-bubble').append(h('p.small', 'Listo, no borré nada.')); }, '')));
        async function run() {
          const pick = new Set([...opts.querySelectorAll('input:checked')].map(x => x.dataset.k));
          if (!pick.size) { UI.toast('No elegiste nada para borrar.', 'info'); return; }
          const names = { subjects: 'materias y su contenido', days: 'horarios', tasks: 'pendientes', events: 'eventos', notebooks: 'cuadernos', notes: 'notas sueltas', study: 'historial de pomodoro y metas' };
          if (!await UI.confirm({ title: 'Borrar el año', icon: '🗑', danger: true, okLabel: 'Sí, borrar', message: `Se van a borrar: ${[...pick].map(k => names[k]).join(', ')}.\n\nLo marcado como «respaldo» se queda.${backup.checked ? '\nAntes se descarga una copia de seguridad.' : '\n⚠ No elegiste descargar una copia: no se puede deshacer.'}` })) return;
          try {
            if (backup.checked && DX.backup) await DX.backup.exportAll();
            let n = 0;
            // 1) carpeta «Respaldo» para lo que se rescata
            let rescue = folders.find(f => !f.parentId && fold(f.name) === 'respaldo');
            const ensureRescue = async () => { if (!rescue) rescue = await D.createFolder({ name: 'Respaldo' }); return rescue.id; };
            // 2) pendientes que se quedan: sus adjuntos y su materia pasan a «Respaldo» si la materia se borra
            if (pick.has('subjects')) {
              const moving = [];
              for (const t of keptTasks) for (const a of t.attachments || []) { const it = D.item(a); if (it && subjDesc.has(it.folderId)) moving.push(a); }
              for (const st0 of ['files', 'notes']) for (const it of S.all(st0)) if (subjDesc.has(it.folderId) && isKeepName(it.name || it.title)) moving.push({ kind: st0 === 'files' ? 'file' : 'note', id: it.id });
              if (moving.length) await D.moveItems(moving, await ensureRescue());
              const retag = keptTasks.filter(t => (t.tagIds || []).some(id => subjDesc.has(id)));
              if (retag.length) { const rid = await ensureRescue(); await S.commit({ put: retag.map(t => ['tasks', { ...t, tagIds: [rid, ...(t.tagIds || []).filter(id => !subjDesc.has(id) && !S.has('folders', id))], subjectWas: (C && C.categoryOf(t) || {}).name || null, updatedAt: Date.now() }]) }); }
            }
            if (pick.has('tasks')) for (const t of tasksDel) { await D.deleteTask(t.id); n++; }
            if (pick.has('events')) { await S.commit({ del: eventsDel.map(e => ['events', e.id]) }); n += eventsDel.length; }
            if (pick.has('subjects')) for (const s of subjects) { if (S.has('folders', s.id)) { await D.deleteFolder(s.id); n++; } }
            if (pick.has('days')) { const put = S.all('folders').filter(f => Array.isArray(f.classDays) && f.classDays.length && !keepFolderIds.has(f.id)).map(f => ['folders', { ...f, classDays: [], updatedAt: Date.now() }]); if (put.length) await S.commit({ put }); n += put.length; }
            if (pick.has('notebooks') && DX.notebook) for (const nb of nbs) { for (const w of DX.wm.windowsOf('notebook')) if (w.ctx.params.notebookId === nb.id) DX.wm.close(w.id); await DX.notebook.remove(nb.id); n++; }
            if (pick.has('notes')) { const del = looseNotes.filter(x => S.has('notes', x.id)).map(x => ({ kind: 'note', id: x.id })); if (del.length) await D.deleteItems(del); n += del.length; }
            if (pick.has('study')) { await S.commit({ del: [...S.all('pomodoro').map(x => ['pomodoro', x.id]), ...S.all('goals').map(x => ['goals', x.id])] }); n += studyRec; }
            card.querySelector('.as-bubble').append(h('p', `✨ ¡Listo! Borré ${U.plural(n, 'cosa', 'cosas')}. ${keptTasks.length || rescue ? 'Lo de «respaldo» quedó a salvo' + (rescue ? ' (en la carpeta «Respaldo»)' : '') + '.' : ''} ¡A disfrutar! 🏖`));
          } catch (err) { console.error(err); bot(h('p.as-err', `⚠ Se cortó a mitad de camino: ${err.message}. Lo que ya se borró no vuelve, pero la copia de seguridad descargada tiene todo.`)); }
        }
      }

      /* =====================================================================
         COMANDOS «/» Y PSEUDO-IA
         ===================================================================== */
      let pendingAnalyze = false;   // el próximo archivo elegido con 📎 se analiza (en vez de convertirse en pendientes)
      let pendingRange = null;      // «de la actividad 2 a la 8» esperando que me pasen el documento
      let lastSource = null;        // último documento leído (para «ahora hacé de la 9 a la 12»)
      let lastFlow = null;          // última tarjeta de documento (para «volvé a analizarlo por actividades»)
      let lastText = null;          // último texto pegado {name, text} (para «pasame las respuestas de la actividad 2 de este texto»)
      /**
       * «Pasame las respuestas de la actividad 3 del pdf de biología», «solo las preguntas del tp 2»,
       * «preguntas y respuestas de la actividad 1» → 'answers' | 'questions' | 'both' (o null si no es eso).
       */
      function qaIntent(f) {
        if (/\b(?:repaso|cuant[oa]s?|pendientes?|agend\w*)\b/.test(f)) return null;
        if (/\bcre(?:a|ame|ar|ate)\b/.test(f) && !/\bnotas?\b/.test(f)) return null;
        const hasA = /\b(?:respuestas?|respondidas?|resueltas?|soluciones|solucionario)\b/.test(f);
        const hasQ = /\b(?:preguntas?|consignas?)\b/.test(f);
        if (!hasA && !hasQ) return null;
        const verb = /\b(?:pas\w*|dam\w*|da|decime|dime|mostr\w*|sac\w*|quiero|necesito|copi\w*|escrib\w*|list\w*|enlist\w*|extra\w*|cuales\s+(?:son|serian)|tra(?:e|eme|ime)\w*|separ\w*|solo|solamente|unicamente|busc\w*|fijate|necesitaria)\b/.test(f) || (hasA && /\b(?:cre(?:a|ame|ar|ate)|encontr\w*|reconoc\w*|identific\w*|guard\w*|anot\w*|pon\w*|hac\w*|arm\w*|corregi\w*)\b/.test(f));
        // sin verbo: «respuestas de la actividad 2», «las respuestas del pdf de historia»
        const bare = /^\W*(?:y\s+)?(?:solo\s+|solamente\s+)?(?:las\s+)?(?:respuestas?|preguntas?)\b/.test(f) || /\brespuestas?\s+(?:de|del|al?|en)\b/.test(f);
        if (!verb && !bare) return null;
        if (hasA && hasQ && /\b(?:preguntas?|consignas?)\s+(?:y|con|mas)\s+(?:sus\s+|las\s+)?respuestas?\b|\brespuestas?\s+(?:y|con)\s+(?:sus\s+|las\s+)?(?:preguntas?|consignas?)\b/.test(f)) return 'both';
        return hasA ? 'answers' : 'questions';
      }
      /** Pedido + texto pegado («Pasame las respuestas de la actividad 2: …») */
      function qaFromText(text, request, mode) {
        const rng = parseRange(request);
        lastText = { name: 'Texto pegado', text };
        const R = { fam: rng ? familyFor(rng.word) : null, from: rng ? rng.from : 1, to: rng ? rng.to : 999, list: rng && rng.list || null, word: rng ? rng.word : 'actividad', all: !rng, extract: mode };
        startFlow({ kind: 'text', name: 'Texto pegado', text, range: R });
      }

      /* ---------- Pendientes desde un rango de actividades ---------- */
      function srcFromRef(ref) {
        const k = docKindOfRef(ref); if (!k || k === 'note' || k === 'doc') return null;
        const f = S.get('files', ref.id); if (!f) return null;
        return { kind: k, name: f.name, fileId: f.id, catId: subjectAround(f.folderId), getBytes: async () => { const b = await S.getBlob(f.id); if (!b) throw new Error('No se encontró el contenido de ese archivo en este dispositivo.'); return b.arrayBuffer(); } };
      }
      function rangeRequest(raw, rng) {
        const fam = familyFor(rng.word);
        const R = { fam, from: rng.from, to: rng.to, list: rng.list || null, word: rng.word, listOnly: !!rng.listOnly, all: !!rng.all, titles: rng.titles || null, extract: rng.extract || null };
        const famPl = x => (/^trabajo práctico$/.test(x) ? 'trabajos prácticos' : /[dnlr]$/.test(x) ? `${x}es` : `${x}s`);
        const lbl = fam ? fam.label.toLowerCase() : rng.word, art = /(?:dad|ía|ión|a)$/.test(lbl) ? 'las' : 'los';
        const what = rng.extract && rng.all ? 'todas las actividades' : rng.titles ?(rng.titles.length === 1 ? `«${rng.titles[0].slice(0, 70)}»` : `${rng.titles.length} trabajos: ${rng.titles.map(t => `«${t.slice(0, 40)}${t.length > 40 ? '…' : ''}»`).join(', ')}`) : rng.all ? `todos los ${fam ? fam.label.toLowerCase().replace(/^trabajo práctico$/, 'trabajos prácticos') : 'trabajos'}` : rng.list ? `${art} ${famPl(lbl)} ${rng.list.join(', ')}` : rng.from === rng.to ? `${lbl} ${rng.from}` : `${art} ${famPl(lbl)} del ${rng.from} al ${rng.to}`;
        const cat = mentionedCategory(rng.titles ? raw.split(/[«»"“”„]/).filter((p, i) => i % 2 === 0).join(' ') : raw);   // lo que está entre comillas es el título, no la materia
        // ¿Nombró un documento? («…del cuadernillo de biología»)
        const rest = fold(rng.titles ? raw.split(/[«»"“”„]/).filter((p, i) => i % 2 === 0).join(' ') : raw).replace(new RegExp(`\\b${FAMW}[^a-z]*(?:(?:de(?:sde)?|la|el|a|al|hasta|y|e|n[°º.]?)\\s*|\\d{1,3}[,\\s]*)*`, 'g'), ' ').replace(/\b(?:desde|hasta|entre|al?|el|y)\b|\d+/g, ' ').replace(/\b(?:enlist\w*|list\w*|mostr\w*|decime|dime|cuales|son|todos|todas|me)\b/g, ' ');
        const r = search(rest.replace(/\b(?:cre\w*|hac\w*|arm\w*|pendientes?|tareas?|pdf|del?|documento|archivo|por\s+favor|un|una|uno|cada|para|con|las?|los?|desde|hasta)\b/g, ' ').replace(/\b(?:respuestas?|preguntas?|consignas?|solo|solamente|unicamente|pas\w*|dam\w*|dame|decime|dime|quiero|necesito|sac\w*|copi\w*|escrib\w*|texto|este|esta|ese|esa|notas?|guard\w*|anot\w*|pon\w*|en|encontr\w*|reconoc\w*|busc\w*)\b/g, ' '), 6).results
          .filter(x => x.ref.kind === 'file' && ['pdf', 'docx', 'txt'].includes(docKindOfRef(x.ref)));
        const strong = r.length && r[0].score >= 4;
        // «…de este texto», o solo hay un texto pegado: uso ese texto
        if (R.extract && lastText && !strong && (/\b(?:texto|esto|eso|pegue|pase)\b/.test(fold(raw)) || !lastSource)) {
          bot(h('p', `📄 Busco ${what} en «${lastText.name}» y te paso solo ${R.extract === 'answers' ? 'las respuestas' : R.extract === 'questions' ? 'las preguntas' : 'las preguntas y sus respuestas'}.`));
          startFlow({ kind: 'text', name: lastText.name, text: lastText.text, range: R });
          return;
        }
        let src = null;
        const fileAt = x => { const o = S.get('files', x.ref.id) || {}; return o.updatedAt || o.createdAt || x.at || 0; };
        // Mismo nombre y mismo puntaje (copias del mismo PDF): uso el más reciente en vez de preguntar
        if (r.length > 1 && r[0].score === r[1].score && D.itemName(r[0].ref) === D.itemName(r[1].ref)) { const top = r.filter(x => x.score === r[0].score && D.itemName(x.ref) === D.itemName(r[0].ref)).sort((a, b) => fileAt(b) - fileAt(a)); r.splice(0, top.length, ...top.slice(0, 1)); }
        if (r.length && r[0].score >= 4 && (!r[1] || r[0].score > r[1].score)) src = srcFromRef(r[0].ref);
        else if (lastSource && !(r.length && r[0].score >= 4)) src = { ...lastSource, range: null };
        else {
          const docs = S.all('files').filter(x => ['pdf', 'docx'].includes(docKindOfRef({ kind: 'file', id: x.id })));
          if (docs.length === 1) src = srcFromRef({ kind: 'file', id: docs[0].id });
        }
        if (cat && src) src.catId = cat.id;
        if (src) {
          if (R.extract) bot(h('p', `📄 Leo «${src.name}», busco ${what} y te paso solo ${R.extract === 'answers' ? 'las respuestas' : R.extract === 'questions' ? 'las preguntas' : 'las preguntas y sus respuestas'}.`), h('p.small', '¿No es ese documento? ', h('button.btn.sm', { type: 'button', on: { click: () => { pendingRange = R; pickSaved(); } } }, '☁ Elegir otro')));
          else if (R.listOnly) bot(h('p', `📄 Leo «${src.name}» y te enlisto ${what}: título, consignas y cantidad de preguntas de cada uno.`), h('p.small', '¿No es ese documento? ', h('button.btn.sm', { type: 'button', on: { click: () => { pendingRange = R; pickSaved(); } } }, '☁ Elegir otro')));
          else bot(h('p', `📄 Leo «${src.name}» y armo un pendiente por cada ${fam ? fam.label.toLowerCase() : 'trabajo'} (${what}), buscándolo${rng.titles ? ' por su título' : ''}: sus consignas como lista para tildar, la cantidad de preguntas y el PDF adjunto.`),
            h('p.small', '¿No es ese documento? Soltá el correcto acá o elegilo:', ' ', h('button.btn.sm', { type: 'button', on: { click: () => { pendingRange = R; pickSaved(); } } }, '☁ Elegir otro')));
          startFlow({ ...src, range: R });
          return;
        }
        pendingRange = R;
        bot(h('p', `📄 ¿De qué documento saco ${rng.multi || R.all ? '' : 'la '}${what}?`), h('p.small', R.extract ? 'Soltalo acá (PDF, Word o TXT), elegilo, o pegá el texto con tu pedido arriba («Pasame las respuestas de la actividad 2:» + el texto).' : 'Soltalo acá (PDF o Word) o elegilo; apenas lo tenga, creo un pendiente por cada una.'),
          h('div.as-drop', h('div.as-drop-ic', '📄'), h('b', 'Soltá acá el PDF'),
            h('div.row', { style: { justifyContent: 'center' } },
              h('button.btn.primary', { type: 'button', on: { click: () => fileInput.click() } }, '📂 De la computadora'),
              h('button.btn.blue', { type: 'button', on: { click: pickSaved } }, '📘 De Spacebook / Explorador'))));
      }
      /** Materia probable de un documento: el nombre de una materia que aparezca en el título o el comienzo. */
      function guessCategory(text) {
        const f = ` ${fold(text)} `;
        const cats = DX.taskCats ? DX.taskCats.categories() : D.subjects();
        let best = null, bestPos = Infinity;
        for (const c of cats) {
          if (!c.isSubject) continue;
          const n = fold(c.name).trim(); if (n.length < 3) continue;
          const i = f.search(new RegExp(`[^a-z0-9]${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^a-z0-9]`));
          if (i >= 0 && i < bestPos) { best = c; bestPos = i; }
        }
        return best;
      }

      /* ---------- Archivos, carpetas, notas y pendientes con palabras ---------- */
      const CAL_WORDS = /\b(?:fecha|evento|calendario|parcial|examen|turno|reunion|oral|final|recordatorio|cumple\w*)\b/;
      function findFolder(name) {
        const n = fold(name).replace(/^(?:la|el|mi|mis)\s+/, '').replace(/^carpeta\s+(?:de\s+)?/, '').trim();
        if (!n) return undefined;
        if (/^(?:mi\s+unidad|inicio|raiz|principal)$/.test(n)) return null;
        const all = S.all('folders');
        return all.find(f => fold(f.name) === n) || all.find(f => fold(f.name).startsWith(n)) || all.filter(f => fold(f.name).includes(n) || n.includes(fold(f.name))).sort((a, b) => b.name.length - a.name.length)[0];
      }
      /* ---------- Días de clase de cada materia (los mismos de Spacebook → carpeta → «🗓 Días de clase») ---------- */
      const SUBJ_COLORS = ['#e8743b', '#5b9bd5', '#9b6fd1', '#e2558f', '#3fb59a', '#f0b429', '#d9534f', '#4aa8c9', '#a0785a', '#7cc35a', '#c77dba', '#5c7cfa'];
      const normSubj = s => fold(s).replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w && !/^(?:y|e|de|del|la|el|los|las|en|a)$/.test(w)).map(w => w.replace(/(?<=...)s$/, '')).join(' ');
      const bigrams = s => { const o = new Map(); const t = s.replace(/\s+/g, ' '); for (let i = 0; i < t.length - 1; i++) { const g = t.slice(i, i + 2); o.set(g, (o.get(g) || 0) + 1); } return o; };
      function diceSim(a, b) { const A = bigrams(a), Bm = bigrams(b); let inter = 0, na = 0, nb = 0; for (const v of A.values()) na += v; for (const v of Bm.values()) nb += v; for (const [g, v] of A) inter += Math.min(v, Bm.get(g) || 0); return na + nb ? (2 * inter) / (na + nb) : 0; }
      /** La carpeta del Spacebook que corresponde a «Matematicas» (Matemática), «Ingles» (Inglés)… o null. */
      function matchSubjectFolder(name) {
        const n = normSubj(name); if (!n) return null;
        let best = null;
        for (const f of S.all('folders')) {
          const m = normSubj(f.name); if (!m) continue;
          let sc = m === n ? 1 : (n.length >= 4 && m.length >= 4 && (m.startsWith(n) || n.startsWith(m))) ? 0.86 : diceSim(n, m);
          if (sc < 0.72 && m.length >= 6 && (` ${n} `).includes(` ${m} `)) sc = 0.62;   // «Política y ciudadanía» ↔ «Ciudadanía»
          if (sc < 0.6) continue;
          sc += (f.isSubject ? 0.06 : 0) - D.folderPath(f.id).length * 0.01 + (f.classDays && f.classDays.length ? 0.005 : 0);
          if (!best || sc > best.sc) best = { f, sc };
        }
        return best ? best.f : null;
      }
      const folderLabel = f => D.folderPath(f.id).map(x => x.name).join(' › ');
      const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
      const dayShort = d => ({ 3: 'Mié', 6: 'Sáb' })[d] || D.WEEKDAYS[d].slice(0, 3).replace(/^./, c => c.toUpperCase());
      let scheduleWaiting = false;
      /** Texto de una nota respetando los renglones (cada <div>, <p>, <li> o <br> es una línea). */
      function noteLines(n) {
        if (!n) return '';
        if (!n.html) return D.noteText(n);
        const html = String(n.html).replace(/<br\s*\/?>/gi, '\n').replace(/<\/(?:div|p|li|h\d|tr)>/gi, '$&\n');
        return (new DOMParser().parseFromString(html, 'text/html').body.textContent || '').replace(/\n{3,}/g, '\n\n');
      }
      /** Tarjeta para revisar y guardar los días de clase de cada materia. */
      function scheduleOffer(parsed, src) {
        scheduleWaiting = false;
        const p = parsed && parsed.entries ? parsed : parseSchedule(parsed);
        if (!p.entries.length) return bot(h('p', '🤔 No encontré materias con días en ese texto.'), h('p.small', 'Escribilo así: «Lunes: Sociología, Literatura» (una línea por día, o las materias debajo de cada día) o «Matemática: lunes y miércoles».'));
        const folders = S.all('folders').slice().sort((a, b) => (b.isSubject - a.isSubject) || folderLabel(a).localeCompare(folderLabel(b), 'es'));
        const rows = p.entries.map(e => { const f = matchSubjectFolder(e.name); return { name: prettySubject(e.name), days: new Set(e.days), folderId: f ? f.id : '__new', on: true }; });
        const msg = bot(h('p', `🗓 Leí ${src ? `${src}: ` : ''}${U.plural(rows.length, 'materia', 'materias')} con sus días. Revisá que cada una vaya a su carpeta del Spacebook y tocá los días para cambiarlos:`));
        const bubble = msg.querySelector('.as-bubble');
        const list = h('div.as-sched');
        const colorOf = r => (r.folderId === '__new' ? '#9cda5d' : D.folderColor(S.get('folders', r.folderId)));
        const paintRow = (r, el) => {
          U.clear(el); el.style.setProperty('--fc', colorOf(r)); el.classList.toggle('off', !r.on);
          const cb = h('input', { type: 'checkbox', checked: r.on, title: 'Guardar esta materia', on: { change: () => { r.on = cb.checked; paintRow(r, el); } } });
          const sel = h('select.inp.sm', { title: 'Carpeta del Spacebook de esta materia', on: { change: () => { r.folderId = sel.value; paintRow(r, el); } } },
            h('option', { value: '__new', selected: r.folderId === '__new' }, `＋ Crear la materia «${r.name}»`),
            folders.map(f => h('option', { value: f.id, selected: f.id === r.folderId }, `${f.isSubject ? '📚' : '📁'} ${folderLabel(f)}`)));
          const f = r.folderId !== '__new' ? S.get('folders', r.folderId) : null;
          const before = f && f.classDays && f.classDays.length && [...f.classDays].sort().join() !== [...r.days].sort().join() ? D.classDaysText([...f.classDays].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))) : '';
          el.append(...[h('div.as-sched-top', cb, h('b', r.name), h('span.as-sched-arrow', '→'), sel),
            h('div.f-days.as-sched-days', DAY_ORDER.map(d => h('button.f-day', { type: 'button', class: r.days.has(d) ? 'f-day on' : 'f-day', 'aria-pressed': String(r.days.has(d)),
              on: { click: () => { r.days.has(d) ? r.days.delete(d) : r.days.add(d); paintRow(r, el); } } }, dayShort(d)))),
            before ? h('small.as-sched-before', `Antes tenía: ${before} (se reemplaza)`) : null,
            r.folderId === '__new' ? h('small.as-sched-before', 'No encontré su carpeta en el Spacebook: la creo como materia nueva (o elegí otra de la lista).') : null].filter(Boolean));
        };
        rows.forEach(r => { const el = h('div.as-sched-row'); paintRow(r, el); list.append(el); });
        const go = btn('💾 Guardar días de clase', async () => {
          const pick = rows.filter(r => r.on && r.days.size);
          if (!pick.length) return UI.toast('Tildá al menos una materia con algún día.', 'error');
          go.disabled = true;
          const used = new Set(D.subjects().map(f => (f.color || '').toLowerCase()));
          const made = new Map(), byFolder = new Map();
          for (const r of pick) {
            let id = r.folderId;
            if (id === '__new') {
              const key = fold(r.name);
              if (!made.has(key)) { const color = SUBJ_COLORS.find(c => !used.has(c)) || SUBJ_COLORS[made.size % SUBJ_COLORS.length]; used.add(color); made.set(key, await D.createFolder({ name: r.name, isSubject: true, color })); }
              id = made.get(key).id;
            }
            const set = byFolder.get(id) || new Set(); r.days.forEach(d => set.add(d)); byFolder.set(id, set);
          }
          for (const [id, set] of byFolder) await D.updateFolder(id, { classDays: [...set].sort((a, b) => a - b) });
          bubble.querySelectorAll('.as-sched, .as-actions').forEach(x => x.remove());
          bot(h('p', `✅ ¡Listo! Guardé los días de clase de ${U.plural(byFolder.size, 'materia', 'materias')}:`),
            h('ul.as-sum', [...byFolder].map(([id, set]) => { const f = S.get('folders', id); return h('li', h('span.as-sched-dot', { style: { background: D.folderColor(f) } }), h('b', f.name), `: ${D.classDaysText(DAY_ORDER.filter(d => set.has(d)))}`, made.has(fold(f.name)) && made.get(fold(f.name)).id === id ? h('small', ' (materia nueva)') : null); })),
            h('p.small', 'Cuando pongas la fecha límite de un pendiente de esas materias, esos días se ven pintados con el color de su carpeta. Los podés cambiar en Spacebook → carpeta → «🗓 Días de clase».'),
            actions(btn('📁 Ver en el Spacebook', () => DX.wm.open('drive', { folderId: [...byFolder.keys()][0] }))));
        }, 'primary');
        bubble.append(list, actions(go, btn('Cancelar', () => { bubble.querySelectorAll('.as-sched, .as-actions').forEach(x => x.remove()); bot(h('p', 'Listo, no guardé nada.')); })));
        scroll();
      }
      /** «Poné mis días de clase» sin el horario: lo pide (texto pegado o una nota arrastrada). */
      function scheduleAsk() {
        const notes = S.all('notes').map(n => ({ n, p: parseSchedule(noteLines(n)) })).filter(x => x.p.strong).slice(0, 3);
        scheduleWaiting = true;
        bot(h('p', '🗓 ¡Dale! Pasame tu horario y marco qué días tenés cada materia en su carpeta del Spacebook.'),
          h('p.small', 'Pegalo acá (por ejemplo «Lunes: • Sociología • Literatura…» o «Matemática: lunes y miércoles») o arrastrá la nota que lo tiene.'),
          notes.length ? actions(...notes.map(x => btn(`📝 Usar «${x.n.title || 'Nota sin título'}»`, () => { me(`📝 ${x.n.title || 'Nota sin título'}`); waitAnswer = null; scheduleOffer(x.p, `la nota «${x.n.title || 'Nota sin título'}»`); }))) : null);
        waitAnswer = text => { const s = parseSchedule(text); if (s.entries.length) return scheduleOffer(s, 'tu horario'); scheduleWaiting = false; handle(text); };
      }
      /** «¿Qué días tengo matemática?» / «¿qué días tengo clases?» */
      function scheduleQuery(what) {
        const w = fold(what).replace(/\b(?:de|la|el|las|los)\b/g, ' ').trim();
        if (!w || /^(?:clases?|clase\s+de\s+cada\s+materia|cada\s+materia|materias?|todas?(?:\s+las\s+materias)?)$/.test(w.replace(/\s+/g, ' '))) {
          const subs = S.all('folders').filter(f => f.classDays && f.classDays.length);
          if (!subs.length) return bot(h('p', 'Todavía no marcaste los días de clase de ninguna materia.'), actions(btn('🗓 Cargar mi horario', () => scheduleAsk(), 'primary')));
          const by = DAY_ORDER.map(d => [d, subs.filter(f => f.classDays.includes(d))]).filter(([, l]) => l.length);
          return bot(h('p', '🗓 Tus días de clase:'), h('ul.as-sum', by.map(([d, l]) => h('li', h('b', `${D.WEEKDAYS[d][0].toUpperCase()}${D.WEEKDAYS[d].slice(1)}: `), l.map(f => f.name).join(', ')))));
        }
        const f = matchSubjectFolder(what);
        if (!f) return bot(h('p', `No encontré la materia «${what}» en el Spacebook.`));
        const cd = D.classDaysOf(f.id);
        if (!cd) return bot(h('p', `Todavía no marcaste qué días tenés ${f.name}.`), actions(btn('🗓 Marcar días', () => DX.files.classDays(f.id), 'primary')));
        bot(h('p', `🗓 ${f.name}: tenés clase los `, h('b', D.classDaysText(cd.days)), '.'));
      }
      function bestItem(text, kinds) {
        const r = search(text, 6).results.filter(x => !kinds || kinds.includes(x.ref.kind));
        if (!r.length) return { item: null, others: [] };
        const clear = !r[1] || r[0].score >= r[1].score + 2 || r[0].score >= 6 && r[1].score < r[0].score;
        return { item: clear ? r[0] : null, others: r.slice(0, 5) };
      }
      function chooseBubble(intro, list, run) {
        bot(h('p', intro), h('div.as-results', list.map(it => h('button.as-res', { type: 'button', on: { click: () => run(it) } },
          h('span.as-res-ic', it.ref.kind === 'task' ? '📋' : { html: D.iconFor(it.ref) }), h('span.as-res-t', h('b', it.name), h('small', it.ref.kind === 'task' ? 'Pendiente' : U.kindLabel(it.kind)))))));
      }
      function fileAction(raw, forceDelete) {
        const f = fold(raw);
        // Crear carpeta
        let m = f.match(/\b(?:cre\w*|hac\w*|arm\w*|agreg\w*|nuev[oa])\b.*?\b(carpeta|materia)\s+(?:nueva\s+)?(?:llamada\s+|que\s+se\s+llame\s+|de\s+nombre\s+)?(.+)$/);
        if (m && !/\b(?:pendiente|tarea|evento|nota)\b/.test(f.slice(0, m.index + 10))) {
          let name = raw.slice(raw.length - m[2].length).trim(); let parentId = null; let parentTxt = '';
          const pm = fold(name).match(/\s(?:en|dentro\s+de)\s+(?:la\s+carpeta\s+)?(.+)$/);
          if (pm) { const pf = findFolder(name.slice(name.length - pm[1].length)); if (pf !== undefined) { parentId = pf ? pf.id : null; parentTxt = pf ? pf.name : 'Mi unidad'; name = name.slice(0, pm.index).trim(); } }
          name = name.replace(/^["«“']|["»”'.]$/g, '').trim(); if (!name) return false;
          name = name[0].toUpperCase() + name.slice(1);
          (async () => {
            const fo = await D.createFolder({ name, parentId, isSubject: m[1] === 'materia' });
            const msg = bot(h('p', `📁 Listo: creé la ${m[1] === 'materia' ? 'materia' : 'carpeta'} «${fo.name}» en «${parentTxt || D.folderName(parentId)}».`),
              actions(btn('📁 Abrirla', () => DX.wm.open('explorer', { folderId: fo.id }), 'blue'), btn('↶ Deshacer', async () => { await D.deleteItems([{ kind: 'folder', id: fo.id }]); msg.querySelector('.as-actions').replaceWith(h('p.small', '↶ Carpeta borrada.')); })));
          })();
          return true;
        }
        // Crear nota
        m = f.match(/\b(?:cre\w*|hac\w*|anot\w*|escrib\w*|agreg\w*|nuev[oa])\b.*?\bnota\s+(?:nueva\s+)?(?:llamada\s+|que\s+diga\s+|sobre\s+|con\s+el\s+titulo\s+)?(.*)$/s);
        if (m && !/\b(?:pendiente|tarea|evento|carpeta)\b/.test(f.slice(0, m.index + 6))) {
          let rest = raw.slice(raw.length - m[1].length).trim(); let folderId = null;
          const fm = fold(rest).match(/\s(?:en|dentro\s+de)\s+(?:la\s+carpeta\s+)?([^:]+?)(?=:|$)/);
          if (fm) { const pf = findFolder(rest.slice(fm.index + fm[0].length - fm[1].length, fm.index + fm[0].length)); if (pf) { folderId = pf.id; rest = rest.slice(0, fm.index) + rest.slice(fm.index + fm[0].length); } }
          let title = rest, body = '';
          const k = rest.indexOf(':'); if (k >= 0) { title = rest.slice(0, k).trim(); body = rest.slice(k + 1).trim(); }
          else { const q = fold(rest).match(/\s(?:que\s+diga|con\s+el\s+texto|diciendo)\s+/); if (q) { title = rest.slice(0, q.index).trim(); body = rest.slice(q.index + q[0].length).trim(); } }
          if (!title && body) title = body.split(/\s+/).slice(0, 5).join(' ');
          title = (title || 'Nota nueva').replace(/^["«“']|["»”']$/g, '');
          (async () => {
            const n = D.newNote(folderId); n.title = title[0].toUpperCase() + title.slice(1);
            n.html = body ? body.split('\n').map(l => `<p>${U.esc(l) || '<br>'}</p>`).join('') : '';
            const saved = await D.saveNote(n);
            const msg = bot(h('p', `📝 Creé la nota «${saved.title}» en «${D.folderName(folderId)}».`),
              actions(btn('📝 Abrirla', () => DX.wm.open('notes', { noteId: saved.id }), 'blue'), btn('↶ Deshacer', async () => { await D.deleteItems([{ kind: 'note', id: saved.id }]); msg.querySelector('.as-actions').replaceWith(h('p.small', '↶ Nota borrada.')); })));
          })();
          return true;
        }
        // Marcar un pendiente como hecho
        if (/\b(?:marc\w*|pon\w*|dej\w*)\b.*\b(?:como\s+)?(?:hech[oa]|terminad[oa]|completad[oa]|list[oa]|entregad[oa])\b/.test(f) || /^\W*(?:ya\s+)?(?:termine|entregue|hice|complete)\b/.test(f)) {
          const txt = raw.replace(/\b(?:marc\w*|pon\w*|dej\w*|como|hech[oa]|terminad[oa]|completad[oa]|list[oa]|entregad[oa]|ya|termin[eé]|entregu[eé]|hice|complet[eé])\b/gi, ' ');
          const { item, others } = bestItem(txt, ['task']);
          const done = async it => { const t = S.get('tasks', it.ref.id); if (!t) return; await D.saveTask({ ...t, done: true }); const msg = bot(h('p', `✅ ¡Bien ahí! Marqué «${t.title}» como hecho.`), actions(btn('↶ Deshacer', async () => { await D.saveTask({ ...S.get('tasks', t.id), done: false }); msg.querySelector('.as-actions').replaceWith(h('p.small', '↶ Volvió a pendiente.')); }))); };
          if (item) { done(item); return true; }
          if (others.length) { chooseBubble('¿Cuál marco como hecho?', others, done); return true; }
          return false;
        }
        // Mover a una carpeta
        const MV = /\b(?:mov(?:e|eme|er|elo|ela|é)|pas(?:a|ame|ar|alo|ala)|llev(?:a|ame|ar|alo|ala)|guard(?:a|alo|ala)|pon(?:e|elo|ela)|meter?|met(?:e|elo|ela))\b/;
        if (MV.test(f) && !CAL_WORDS.test(f) && !parseWhen(raw).date) {
          const re = /\s(?:a|al|en|hacia|adentro\s+de|dentro\s+de)\s+(?:la\s+|mi\s+)?(?:carpeta\s+)?(?:de\s+)?/g; let mm, cands = [];
          while ((mm = re.exec(f))) cands.push(mm);
          for (const cm of cands.reverse()) {
            const folder = findFolder(raw.slice(cm.index + cm[0].length));
            if (folder === undefined) continue;
            const what = raw.slice(0, cm.index).replace(/^\W*\S+\s+/, ' ');
            const { item, others } = bestItem(what, ['file', 'note', 'folder']);
            const doMove = async it => {
              const before = it.ref.kind === 'folder' ? (S.get('folders', it.ref.id) || {}).parentId || null : (D.item(it.ref) || {}).folderId || null;
              await D.moveItems([it.ref], folder ? folder.id : null);
              const msg = bot(h('p', `📦 Moví «${it.name}» a «${folder ? folder.name : 'Mi unidad'}».`),
                actions(btn('📍 Ver dónde quedó', () => DX.files.showLocation(it.ref), 'blue'), btn('↶ Deshacer', async () => { await D.moveItems([it.ref], before); msg.querySelector('.as-actions').replaceWith(h('p.small', '↶ Volvió a su lugar.')); })));
            };
            if (item) { doMove(item); return true; }
            if (others.length) { chooseBubble(`¿Qué muevo a «${folder ? folder.name : 'Mi unidad'}»?`, others, doMove); return true; }
          }
          return false;
        }
        // Borrar archivos, notas, carpetas o pendientes
        if ((DEL_VERB.test(f) || forceDelete) && !(CAL_WORDS.test(f) && !forceDelete && matchDated(cutSpans(raw, parseWhen(raw).spans)).length)) {
          const kinds = /\bpendientes?|tareas?\b/.test(f) ? ['task'] : /\bcarpetas?\b/.test(f) ? ['folder'] : null;
          const txt = raw.replace(DEL_VERB, ' ').replace(/^\W*\S*?(?=\s)/, ' ');
          const { item, others } = bestItem(forceDelete ? raw.replace(/^\W*borr\S*\s*/i, '') : txt, kinds);
          const ask = it => {
            const isTask = it.ref.kind === 'task';
            const used = isTask ? [] : D.usages(it.ref).map(t => t.title);
            const msg = bot(h('p', `🗑 ¿Borro ${isTask ? 'el pendiente' : it.ref.kind === 'folder' ? 'la carpeta' : it.ref.kind === 'note' ? 'la nota' : ''} «${it.name}»?`),
              it.ref.kind === 'folder' ? h('p.small', 'Se borra también todo lo que tiene adentro.') : null,
              used.length ? h('p.small', `Está adjunto en: ${used.slice(0, 4).join(', ')}.`) : null,
              h('p.small', 'No se puede deshacer.'),
              actions(btn('Sí, borrar', async () => { if (isTask) await D.deleteTask(it.ref.id); else await D.deleteItems([it.ref]); msg.querySelector('.as-actions').replaceWith(h('p.small', '🗑 Borrado.')); }, 'danger'),
                btn('No', () => msg.querySelector('.as-actions').replaceWith(h('p.small', 'Ok, no borré nada.')))));
          };
          if (item) { ask(item); return true; }
          if (others.length) { chooseBubble('¿Cuál querés borrar?', others, ask); return true; }
          return forceDelete ? false : false;
        }
        return false;
      }

      /* ---------- Calendario con palabras: borrar y mover fechas ---------- */
      const DEL_VERB = /\b(?:borr(?:a|ame|ar|alo|ala)|elimin(?:a|ame|ar|alo|ala)|quit(?:a|ame|ar|alo|ala)|sac(?:a|ame|ar|alo|ala)|cancel(?:a|ame|ar|alo|ala))\b/;
      const MOVE_VERB = /\b(?:mov(?:e|eme|er|elo|ela)|pas(?:a|ame|ar|alo|ala)|aplaz(?:a|ar|alo|ala)|posterg(?:a|ar|alo|ala)|corr(?:e|eme|er|elo|ela)|cambi(?:a|ame|ar)|reprogram(?:a|ar|alo|ala)|adelant(?:a|ar|alo|ala)|atras(?:a|ar|alo|ala))\b/;
      function matchDated(text) {
        const terms = searchQuery(text).terms.filter(t => !/^(?:fecha|evento|calendario|dia|entrega|pendiente|todo|todos|todas|lo|del|al|para|semana|viene|proxima|que|hay|paro)$/.test(t));
        if (!terms.length) return [];
        const out = [];
        for (const e of S.all('events')) {
          const n = fold(e.title); let hit = 0; for (const t of terms) if (n.includes(t)) hit++;
          if (hit && hit >= Math.ceil(terms.length * 0.6)) out.push({ e, hit, upcoming: e.date >= U.today() });
        }
        return out.sort((a, b) => b.hit - a.hit || b.upcoming - a.upcoming || a.e.date.localeCompare(b.e.date)).map(x => x.e);
      }
      function calendarAction(raw) {
        const f = fold(raw);
        const isDel = DEL_VERB.test(f) && /\b(?:fecha|evento|calendario|parcial|examen|entrega|turno|reunion|oral|final|recordatorio|cumple\w*)\b/.test(f);
        const isMove = MOVE_VERB.test(f) && !/\b(?:pasame|mandame|pasalo\s+a\s+dictado)\b/.test(f);
        if (!isDel && !isMove) return null;
        // «mové todo lo del viernes a la semana que viene», «pasá lo del 10/12 al 17/12»
        const all = f.match(/\btodo\s+(?:lo\s+)?(?:de|del)\s+/);
        if (isMove && all) {
          const parts = raw.slice(all.index + all[0].length);
          const k = fold(parts).search(/\s(?:al?|para|hasta)\s/);
          if (k > 0) {
            const fromW = parseWhen(parts.slice(0, k)), toW = parseWhen(parts.slice(k));
            let to = toW.date;
            if (/semana\s+(?:que\s+viene|siguiente|proxima)|proxima\s+semana/.test(fold(parts.slice(k))) && fromW.date) to = U.addDays(fromW.date, 7);
            if (fromW.date && to) return () => moveDayChat(fromW.date, to);
          }
          return () => bot(h('p', '📆 Para mover un día entero decime desde qué día y a cuál, por ejemplo: «mové todo lo del viernes al lunes» o «pasá todo lo del 10/12 a la semana que viene».'));
        }
        const when = parseWhen(raw);
        const target = cutSpans(raw, when.spans);
        const found = matchDated(target.replace(/\b(?:para|a|al|el|la)\s*$/i, ''));
        if (!found.length) return isDel || when.date ? () => bot(h('p', '🔎 No encontré esa fecha en el calendario.'), h('p.small', 'Decime el nombre como aparece, por ejemplo «borrá el parcial de historia» o «pasá el TP 4 al lunes».')) : null;
        const ev = found[0];
        if (isDel) return () => {
          const t = ev.taskId && S.get('tasks', ev.taskId);
          const msg = bot(h('p', `🗑 ¿${t ? 'Le saco la fecha de entrega a' : 'Borro'} «${ev.title}» (${U.fmtDate(ev.date, true)})?`), t ? h('p.small', 'Es la entrega de un pendiente: el pendiente no se borra, solo su fecha.') : null,
            found.length > 1 ? h('p.small', `También encontré: ${found.slice(1, 4).map(x => `«${x.title}» (${U.fmtDate(x.date)})`).join(', ')}.`) : null,
            actions(btn(t ? 'Sí, quitar la fecha' : 'Sí, borrar', async () => { await D.removeDate(ev.id); msg.querySelector('.as-actions').replaceWith(h('p.small', '✓ Listo, ya no está en el calendario.')); }, 'danger'), btn('No', () => msg.querySelector('.as-actions').replaceWith(h('p.small', 'Ok, no toqué nada.')))));
        };
        let to = when.date;
        // «a la semana que viene» / «una semana» al mover algo: se cuenta desde SU fecha
        if (/\b(?:semana\s+(?:que\s+viene|siguiente|proxima)|proxima\s+semana)\b/.test(f) && (!to || to === U.addDays(U.today(), 7))) to = U.addDays(ev.date, 7);
        if (/\b(?:una|1)\s+semana\b/.test(f) && /\b(?:aplaz|posterg|corr|atras|pas)/.test(f) && !when.date) to = U.addDays(ev.date, 7);
        const dm = f.match(/\b(\d{1,2}|un|una|dos|tres|cuatro|cinco)\s+dias?\s+(?:mas|despues)\b/); if (dm && !when.date) to = U.addDays(ev.date, NUMW[dm[1]] || +dm[1]);
        if (!to) return () => bot(h('p', `📆 ¿A qué fecha paso «${ev.title}»?`), actions(btn('+1 día', () => moveOneChat(ev, U.addDays(ev.date, 1))), btn('+1 semana', () => moveOneChat(ev, U.addDays(ev.date, 7)), 'primary'), btn('Elegir…', () => { const dt = h('input.inp', { type: 'date', value: ev.date }); UI.dialog({ title: 'Nueva fecha', icon: '📆', width: 380, body: dt, actions: [{ label: 'Cancelar' }, { label: 'Mover', kind: 'primary', run: () => { if (!U.isISODate(dt.value)) return false; moveOneChat(ev, dt.value); } }] }); })));
        return () => moveOneChat(ev, to);
      }
      async function moveOneChat(ev, to) {
        const from = ev.date;
        await D.saveEvent({ ...S.get('events', ev.id), date: to });
        const msg = bot(h('p', `📆 Listo: pasé «${ev.title}» del ${U.fmtDate(from)} al `, h('b', U.fmtDate(to, true)), ev.taskId ? ' (el pendiente también se actualizó).' : '.'),
          actions(btn('📅 Ver en el Calendario', () => DX.wm.open('calendar', { date: to }), 'blue'), btn('↶ Deshacer', async () => { await D.saveEvent({ ...S.get('events', ev.id), date: from }); msg.querySelector('.as-actions').replaceWith(h('p.small', '↶ Volvió a su fecha original.')); })));
      }
      async function moveDayChat(from, to) {
        const evs = S.all('events').filter(e => e.date === from);
        const extra = S.all('tasks').filter(t => t.dueDate === from && !evs.some(e => e.taskId === t.id));
        if (!evs.length && !extra.length) return bot(h('p', `🌿 El ${U.fmtDate(from, true)} no tiene nada en el calendario.`));
        const names = [...evs.map(e => e.title), ...extra.map(t => t.title)];
        const snap = [...evs.map(e => ['events', { ...e }]), ...evs.filter(e => e.taskId && S.get('tasks', e.taskId)).map(e => ['tasks', { ...S.get('tasks', e.taskId) }]), ...extra.map(t => ['tasks', { ...t }])];
        await D.moveDay(from, to);
        const msg = bot(h('p', `📆 Pasé todo lo del ${U.fmtDate(from, true)} al `, h('b', U.fmtDate(to, true)), ':'), h('ul.as-sum', names.map(n => h('li', n))),
          actions(btn('📅 Ver en el Calendario', () => DX.wm.open('calendar', { date: to }), 'blue'), btn('↶ Deshacer', async () => { await S.commit({ put: snap }); msg.querySelector('.as-actions').replaceWith(h('p.small', '↶ Todo volvió a su fecha.')); })));
      }
      let lastDoc = null;   // último texto analizado o artículo leído: {title, text, sents, url, noteId}
      function setDoc(title, text, extra = {}) { lastDoc = { title, text, sents: B.sentences(text), ...extra }; return lastDoc; }
      /** /renamepet [nombre]: cambia el nombre del asistente (el que sale en el chat grande y en el chico). */
      async function renameAssistant(arg) {
        let n = (arg || '').replace(/^["«“]|["»”]$/g, '').trim();
        if (!n) n = (await UI.prompt({ title: 'Nombre del asistente', icon: '✏', label: '¿Cómo querés que se llame tu asistente?', value: asName(), placeholder: 'BunnyBuddy', okLabel: 'Cambiar' })) || '';
        n = n.slice(0, 24).trim();
        if (!n) return;
        await S.setSetting('assistantName', n);
        bot(h('p.small', `✏ Listo: tu asistente ahora se llama «${n}».`));
      }
      function command(raw) {
        const m = raw.trim().match(/^\/([\wáéíóúñ]+)\s*([\s\S]*)$/i);
        const name = m ? m[1] : ''; const arg = m ? m[2].trim() : '';
        if (fold(name) === 'work') return workCmd();   // 🤫 secreto: no está en COMMANDS (no sale en /menu ni en las sugerencias)
        const c = findCommand(name);
        if (!c) {
          const n = fold(name);
          const lev = (a, b) => { const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; };
          const near = COMMANDS.map(x => ({ x, d: Math.min(...x.names.map(y => (y.startsWith(n) && n.length >= 2 ? 0 : lev(n, y)))) })).sort((a, b) => a.d - b.d).filter(o => o.d <= Math.max(1, Math.floor(n.length / 3)))[0]?.x;
          return bot(h('p', `🤔 No conozco el comando «/${name}».`), near ? actions(btn(`¿Quisiste decir /${near.names[0]}?`, () => (near.arg ? prefill(`/${near.names[0]} ${arg}`) : send(`/${near.names[0]}`)), 'primary'), btn('📜 Ver todos', () => showMenu())) : actions(btn('📜 Ver los comandos', () => showMenu(), 'primary')));
        }
        const needB = () => { if (!B) { bot(h('p.as-err', 'No se cargó el motor de análisis (brain.js).')); return true; } return false; };
        switch (c.names[0]) {
          case 'menu': return showMenu();
          case 'renamepet': return renameAssistant(arg);
          case 'help': return showHelpChat();
          case 'reanalizar':
            if (lastFlow) { bot(h('p', `🔄 Vuelvo a leer «${lastFlow.name}» buscando los bloques de actividades y preguntas.`)); return lastFlow.reanalyze(); }
            return bot(h('p', 'Todavía no leí ningún documento. Pasame el PDF (📎 o arrastralo) y te lo separo.'));
          case 'corregir':
            if (lastFlow) { bot(h('p', `🧑‍🏫 Dale, mostrame en qué me equivoqué con «${lastFlow.name}».`)); return lastFlow.teach(); }
            return bot(h('p', 'Todavía no leí ningún documento. Pasame el PDF (📎 o arrastralo) y, si lo leo mal, me corregís.'));
          case 'horario': { if (!arg) return scheduleAsk(); return scheduleOffer(parseSchedule(arg), 'tu horario'); }
          case 'newdate': if (!arg) return prefill('/newdate '); return createEvent(arg);
          case 'movedate': { if (!arg) return prefill('/movedate '); const a = calendarAction(/\btodo\b/i.test(arg) ? `mové ${arg}` : `mové ${arg}`); return a ? a() : bot(h('p', 'Decime qué fecha mover y a cuándo: ', h('code', '/movedate parcial de historia al lunes'))); }
          case 'deldate': { if (!arg) return prefill('/deldate '); const a = calendarAction(`borrá la fecha ${arg}`); return a ? a() : bot(h('p', 'No encontré esa fecha.')); }
          case 'newtask': if (!arg) return prefill('/newtask '); return createTask(arg);
          case 'actividades': { const r = parseRange(`actividades ${arg}`); if (!r) return prefill('/actividades '); return rangeRequest(`creá pendientes de las actividades ${arg}`, { ...r, multi: true }); }
          case 'pomodoro': return pomoChat(`pomodoro ${arg}`);
          case 'respuestas': case 'preguntas': {
            const mode = c.names[0] === 'respuestas' ? 'answers' : 'questions';
            const rr = parseRange(arg);
            return rangeRequest(`${c.names[0]} ${arg}`, rr ? { ...rr, extract: mode } : { word: 'actividad', from: 1, to: 999, multi: true, all: true, extract: mode });
          }
          case 'newfolder': if (!arg) return prefill('/newfolder '); return fileAction(`creá una carpeta ${arg}`) || bot(h('p', 'No entendí el nombre de la carpeta.'));
          case 'newnote': if (!arg) return prefill('/newnote '); return fileAction(`creá una nota ${arg}`) || bot(h('p', 'No entendí la nota.'));
          case 'mover': if (!arg) return prefill('/mover '); return fileAction(`mové ${arg}`) || bot(h('p', 'Decime qué mover y a qué carpeta: ', h('code', '/mover pdf de biología a Historia')));
          case 'borrar': if (!arg) return prefill('/borrar '); return fileAction(`borrá ${arg}`, true) || bot(h('p', `No encontré «${arg}».`));
          case 'agenda': return agendaCmd(arg);
          case 'hoy': return agendaCmd('hoy');
          case 'pendientes': return pendingCmd();
          case 'rwiki': return needB() || wikiCmd(arg);
          case 'analizar': return needB() || analyzeCmd(arg);
          case 'resumir': return needB() || summaryCmd(arg);
          case 'preguntar':
            if (needB()) return;
            if (!arg) return bot(h('p', 'Escribí la pregunta después del comando, por ejemplo: ', h('code', '/preguntar ¿quién fue el presidente?')));
            if (!lastDoc) return bot(h('p', 'Primero necesito un texto: pegalo, usá ', h('code', '/analizar'), ' o preguntá con ', h('code', '/rwiki'), '.'));
            return askDoc(arg, false);
          case 'dictar': {
            const text = arg || (lastDoc && lastDoc.text);
            if (!text) return bot(h('p', 'Pasame el texto: ', h('code', '/dictar <texto>'), ', o analizá uno primero.'));
            if (!DX.dictadoxd) return bot(h('p.as-err', 'DictadoXD no está disponible.'));
            DX.dictadoxd.setText(text); return bot(h('p', `🔊 Listo: puse ${arg ? 'el texto' : `«${lastDoc.title}»`} en DictadoXD. Tocá ▶ Reproducir.`));
          }
          case 'buscar': if (!arg) return prefill('/buscar '); return name.startsWith('abr') ? find(`abrí ${arg}`) : find(arg);
          case 'evento': if (!arg) return prefill('/evento '); return createEvent(arg);
          case 'tarea': if (!arg) return prefill('/tarea '); return createTask(arg);
          case 'dividir': return askForDocument();
          case 'quehago': return adviseNext();
          case 'plan': { const n = parseFloat(String(arg || '').replace(',', '.')); return studyPlan(n > 0 && n <= 12 ? n : 0); }
          case 'vacaciones': return yearReset();
          case 'limpiar': CHATS.forEach(c => c.clear()); lastDoc = null; return greet();
        }
      }
      /** 🤫 /work (secreto): trabajás de algo random y ganás entre 20 y 100 monedas, estilo bot de economía de Discord. */
      async function workCmd() {
        if (!DX.coins) return bot(h('p.as-err', 'La 🛒 Tienda no está disponible.'));
        const pay = 20 + Math.floor(Math.random() * 81);
        const JOBS = [
          ['🍕', 'Repartiste pizzas en bici bajo la lluvia'], ['🧹', 'Barriste el pasillo de la escuela'], ['🐕', 'Paseaste a seis perros a la vez'],
          ['🧑‍🍳', 'Lavaste platos en una cantina'], ['💻', 'Le arreglaste la compu a tu abuela'], ['🎸', 'Tocaste la guitarra en el subte'],
          ['🌱', 'Regaste las plantas del vecino'], ['📦', 'Acomodaste cajas en un depósito'], ['🍦', 'Vendiste helados en la plaza'],
          ['🧮', 'Le explicaste matemática a tu primo'], ['🎨', 'Pintaste un mural'], ['🚗', 'Lavaste autos en la estación de servicio'],
          ['🐰', 'Cuidaste conejos ajenos (Vinny se puso celoso)'], ['🛒', 'Repusiste góndolas en el súper'], ['🎮', 'Testeaste un videojuego lleno de bugs'],
        ];
        const [ic, job] = JOBS[Math.floor(Math.random() * JOBS.length)];
        await DX.coins.add(pay);
        if (DX.bunnySound) DX.bunnySound.sfx('coin');
        return bot(h('div.as-work', h('p', h('b', `${ic} ${job}`), ' y te pagaron ', h('b', `🪙 ${pay}`), ' monedas.'),
          h('p.small', `💰 Saldo: 🪙 ${DX.coins.count()}`)));
      }
      /** /menu: solo la lista de comandos. */
      function showMenu() {
        botMid(h('div.as-cmds', COMMANDS.map(c => h('button.as-cmd', { type: 'button', on: { click: () => (c.arg ? prefill(`/${c.names[0]} `) : send(`/${c.names[0]}`)) } },
          h('span.as-cmd-n', `/${c.names[0]}`, c.arg ? h('i', ` ${c.arg}`) : null), h('span.as-cmd-d', c.desc)))));
      }
      /** /help: conversación, ofrece temas. */
      function showHelpChat() {
        const topics = [
          ['📅 Calendario y fechas', 'Puedo crear fechas («agendá el parcial el viernes a las 10» o /newdate), moverlas («pasá el TP 4 a la semana que viene», «mové todo lo del viernes al lunes») y borrarlas («borrá el parcial de historia»). En el Calendario también podés arrastrar eventos, pendientes o el número de un día entero a otra fecha.'],
          ['📋 Pendientes desde un PDF', 'Pasame el PDF y decime, por ejemplo, «creá pendientes de la actividad 2 a la 8». Leo cada actividad, pongo sus consignas como lista para tildar, cuento las preguntas y le adjunto el PDF a cada pendiente.'],
          ['🧠 Analizar o resumir', 'Pegá un texto, soltá un PDF o decime «analizá el pdf de biología» o «resumí el apunte de historia». Te digo de qué trata, las ideas clave, un resumen por partes y qué tan coherente es. Después podés preguntarme cosas sobre el texto.'],
          ['🗓 Días de clase', 'Decime «poné mis días de clase» y pegame tu horario (por ejemplo «Lunes: • Sociología • Literatura…» o «Matemática: lunes y miércoles») o arrastrá la nota que lo tiene. Busco la carpeta de cada materia en el Spacebook y le marco sus días: después, al poner la fecha límite de un pendiente, esos días se ven pintados con el color de la materia. También podés preguntarme «¿qué días tengo inglés?».'],
          ['🎯 Qué hacer y plan de estudio', 'Preguntame «¿qué pendiente hago ahora?» y te digo cuál conviene y por qué: miro la fecha de entrega, la prioridad que le pusiste, si es examen o TP, cuántas preguntas y consignas tiene, lo que ya hiciste y cómo venís con cada materia. Con «plan de estudio» te reparto los próximos pendientes día por día según las horas que puedas estudiar.'],
          ['🏖 Fin de año (/vacaciones)', 'Con /vacaciones o /happynewyear te muestro qué puedo borrar (materias, horarios, pendientes, eventos…) y elegís. Antes descargo una copia de seguridad. Lo que tenga la etiqueta «respaldo», «respaldo» en el nombre o esté en una carpeta «Respaldo» no se borra.'],
          ['📁 Archivos y carpetas', 'Puedo buscar y abrir («abrí el pdf de biología»), mover («mové la foto del pizarrón a Historia»), crear carpetas o notas («creá una carpeta Química») y borrar cosas (siempre te pregunto antes).'],
          ['📖 Wikipedia', 'Escribí /rwiki y tu pregunta, por ejemplo «/rwiki ¿quién fue Belgrano?».'],
        ];
        bot(h('p', '¿En qué te puedo ayudar?'),
          h('div.as-kws', topics.map(([t, d]) => h('button.as-kw', { type: 'button', on: { click: () => { me(t); bot(h('p', d)); } } }, t))),
          h('p.small', 'Si querés ver todos los comandos, escribí ', h('b', '/menu'), '.'));
      }
      function showHelp() {
        botMid(h('p', h('b', '✿ Comandos'), ' — escribilos en el chat (tocá uno para usarlo):'),
          h('div.as-cmds', COMMANDS.map(c => h('button.as-cmd', { type: 'button', on: { click: () => (c.arg ? prefill(`/${c.names[0]} `) : send(`/${c.names[0]}`)) } },
            h('span.as-cmd-n', `/${c.names[0]}`, c.arg ? h('i', ` ${c.arg}`) : null),
            h('span.as-cmd-d', c.desc, c.names.length > 1 ? h('small', ` · también /${c.names.slice(1).join(', /')}`) : null, c.ex ? h('small.as-cmd-ex', `Ej.: ${c.ex}`) : null)))),
          h('p.small', 'También entiendo pedidos con tus palabras («agendá el parcial el viernes», «abrí el pdf de biología») y, después de analizar un texto o leer un artículo, podés hacerme preguntas sobre él («¿quién…?», «¿cuándo…?», «¿por qué…?»).'));
      }
      function agendaCmd(arg) {
        const f = fold(arg); const today = U.today();
        if (/\bhoy\b/.test(f)) return renderAgenda(today, today, 'hoy');
        if (/\bmanana\b/.test(f)) { const d = U.addDays(today, 1); return renderAgenda(d, d, 'mañana'); }
        let n = 14;
        const m = f.match(/(\d{1,3})/); if (m) n = Math.max(1, Math.min(365, +m[1]));
        else if (/\bmes\b/.test(f)) n = 30; else if (/\bsemana\b/.test(f)) n = 7;
        renderAgenda(today, U.addDays(today, n - 1), n === 14 ? 'las próximas 2 semanas' : n === 7 ? 'los próximos 7 días' : `los próximos ${n} días`);
      }
      function pendingCmd() {
        const tasks = S.all('tasks').filter(t => !t.done).sort((a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999'));
        if (!tasks.length) return bot(h('p', '🌿 No tenés pendientes sin terminar. ¡Bien ahí!'));
        bot(h('p', `📋 Tenés ${U.plural(tasks.length, 'pendiente', 'pendientes')} sin terminar:`), h('div.as-day', tasks.slice(0, 40).map(taskRow)),
          tasks.length > 40 ? h('p.small', `…y ${tasks.length - 40} más.`) : null,
          actions(btn('📋 Abrir Pendientes', () => DX.wm.open('tasks', {}), 'primary')));
      }

      /* ---------- Wikipedia ---------- */
      async function wikiCmd(q) {
        if (!q) return bot(h('p', 'Escribí la pregunta después del comando, por ejemplo:'), h('ul.as-sum', h('li', h('code', '/rwiki ¿qué es la fotosíntesis?')), h('li', h('code', '/rwiki ¿cuándo murió San Martín?')), h('li', h('code', '/rwiki ¿cuántos habitantes tiene Córdoba?'))));
        const wait = bot(h('p', '📖 Buscando en Wikipedia', h('span.as-dots')));
        let r;
        try { r = await B.wiki(q); } catch (err) { wait.remove(); return bot(h('p.as-err', `⚠ ${err.message}`)); }
        wait.remove();
        if (!r.article) {
          return bot(h('p', `📖 No encontré un artículo de Wikipedia sobre «${r.query}».`),
            r.others && r.others.length ? h('div.as-kws', r.others.map(t => h('button.as-kw', { type: 'button', on: { click: () => send(`/rwiki ${t}`) } }, t))) : h('p.small', 'Probá escribiéndolo de otra forma o con el nombre completo.'));
        }
        const a = r.article;
        setDoc(a.title, a.text, { url: a.url, kind: 'wiki' });
        const body = r.answer ? r.answer.text : r.lead.map(s => s.text).join(' ');
        const where = r.answer && r.answer.sentences[0] && r.answer.sentences[0].section;
        const cleanTxt = s => s.replace(/​/g, '').replace(/\s+([,.;:])/g, '$1');
        bot(h('p.as-answer', '💡 ', cleanTxt(body)),
          h('p.small.as-src', '📖 Según Wikipedia, artículo ', h('a', { href: a.url, on: { click: e => { e.preventDefault(); DX.openURL ? DX.openURL(a.url) : window.open(a.url, '_blank', 'noopener'); } } }, `«${a.title}»`), where ? ` (sección «${where}»)` : r.answer ? '' : ' (introducción)', '.'),
          r.answer && r.answer.derived ? h('p.small', 'Lo saqué de los datos del comienzo del artículo: ', h('i', cleanTxt(r.answer.sentences[0].text).slice(0, 240) + '…')) : null,
          !r.answer && r.type !== 'def' ? h('p.small', 'No encontré una oración que responda exactamente eso, así que te muestro lo principal del artículo.') : null,
          actions(
            btn('↗ Leer el artículo', () => (DX.openURL ? DX.openURL(a.url) : window.open(a.url, '_blank', 'noopener')), 'blue'),
            btn('🧠 Analizar / resumir', () => analyzeText(a.text, a.title, { keep: lastDoc, url: a.url })),
            DX.dictadoxd ? btn('🔊 Escuchar', () => { DX.dictadoxd.setText(cleanTxt(body)); UI.toast('🔊 La respuesta quedó en DictadoXD.', 'ok'); }) : null,
            btn('💾 Guardar como nota', () => saveAsNote(`${a.title} (Wikipedia)`, `${cleanTxt(r.lead.map(s => s.text).join(' '))}\n\n${r.answer && !r.answer.derived ? `Respuesta a «${q}»: ${cleanTxt(body)}` : ''}`, a.url))),
          r.others.length ? h('div.as-more', h('small', 'Otros artículos: '), r.others.map(t => h('button.as-kw.sm', { type: 'button', on: { click: () => send(`/rwiki ${t}`) } }, t))) : null,
          h('p.small', `Podés seguir preguntando sobre «${a.title}» sin el comando, por ejemplo «¿por qué…?» o «¿cuándo…?».`));
      }
      async function saveAsNote(title, text, url) {
        const n = D.newNote(null); n.title = String(title).slice(0, 80);
        n.html = (url ? `<p><a href="${U.esc(url)}">${U.esc(url)}</a></p>` : '') + String(text).split('\n').map(l => `<p>${U.esc(l) || '<br>'}</p>`).join('');
        const saved = await D.saveNote(n);
        UI.toast(`💾 Guardé la nota «${saved.title}» en Mi unidad.`, 'ok');
        return saved;
      }

      /* ---------- Preguntas sobre el último texto ---------- */
      function askDoc(q, quiet) {
        const r = (lastDoc.kind === 'wiki' && B.lifeAnswer(q, lastDoc.sents[0])) || B.answer(q, lastDoc.sents, { topic: lastDoc.title, leadBoost: lastDoc.kind === 'wiki' });
        if (!r || !r.text || r.confidence < (quiet ? 0.5 : 0.01)) {
          if (quiet) return false;
          bot(h('p', `🤔 No encontré la respuesta en «${lastDoc.title}».`), actions(btn('📖 Buscar en Wikipedia', () => send(`/rwiki ${q}`), 'primary')));
          return true;
        }
        bot(h('p.as-answer', '💡 ', r.text),
          h('p.small.as-src', `Según «${lastDoc.title}»${r.sentences[0] && r.sentences[0].section ? ` (sección «${r.sentences[0].section}»)` : ''}.${r.confidence < 0.6 ? ' No estoy del todo segura: revisá el contexto.' : ''}`),
          r.alternatives && r.alternatives.length ? h('details.as-det', h('summary', 'Otras partes que pueden servir'), h('ul.as-sum', r.alternatives.map(s => h('li', s.text)))) : null);
        return true;
      }
      function aboutDoc() {
        const a = B.analyze(lastDoc.text, { summaryLen: 3 });
        bot(h('p', `📌 «${lastDoc.title}» ${a.keywords.length ? `trata principalmente sobre ${a.keywords.slice(0, 4).map(k => `«${k.word}»`).join(', ')}.` : 'es muy corto para decir de qué trata.'}`),
          a.summary.length ? h('p.as-answer', a.summary.map(s => s.text).join(' ')) : null);
      }

      /* ---------- Analizar ---------- */
      async function analyzeCmd(arg) {
        if (arg.length > 120) return analyzeText(arg, 'Texto');
        if (!arg && lastDoc) return analyzeText(lastDoc.text, lastDoc.title, { keep: lastDoc });
        if (arg) {   // nombre de una nota o documento
          const r = search(arg).results.find(x => x.ref.kind === 'note' || docKindOfRef(x.ref));
          if (r) return analyzeRef(r.ref);
          if (arg.length > 25) return analyzeText(arg, 'Texto');
          return bot(h('p', `No encontré una nota o documento llamado «${arg}».`), actions(btn('📂 Elegir uno', () => pickForAnalysis(), 'primary')));
        }
        bot(h('p', '🧠 ¿Qué texto analizo? Puedo decirte de qué trata, sus ideas clave, un resumen, qué tan coherente es y armarte preguntas de repaso.'),
          h('ul.as-sum', h('li', 'Pegá el texto en el chat (con ', h('code', '/analizar'), ' adelante o solo).'), h('li', 'Soltá acá un PDF, Word, TXT o una nota.'), h('li', 'O elegí algo guardado:')),
          actions(btn('📝 Elegir una nota o documento', () => pickForAnalysis(), 'primary'), btn('📎 Desde la computadora', () => { pendingAnalyze = true; fileInput.click(); })));
      }
      async function analyzeFile(file, quiet) {
        const k = docKindOfFile(file);
        if (!quiet) me(`📎 ${file.name}`);
        if (!k || k === 'doc') return bot(h('p', `«${file.name}» no es un documento que pueda leer. Leo PDF, Word (.docx) y texto (.txt).`));
        const wait = bot(h('p', '🧠 Leyendo', h('span.as-dots')));
        try {
          const bytes = await file.arrayBuffer();
          const text = k === 'pdf' ? pdfToText((await readPdf(bytes)).lines) : k === 'docx' ? await readDocx(bytes) : new TextDecoder('utf-8').decode(bytes);
          wait.remove(); analyzeText(text, file.name);
        } catch (err) { wait.remove(); bot(h('p.as-err', `⚠ ${err.message}`)); }
      }
      function pickForAnalysis() {
        const items = [...S.all('notes').map(n => ({ ref: { kind: 'note', id: n.id }, name: n.title || 'Nota sin título', where: D.folderName(n.folderId), at: n.updatedAt || 0 })),
          ...S.all('files').filter(f => docKindOfRef({ kind: 'file', id: f.id }) && docKindOfRef({ kind: 'file', id: f.id }) !== 'doc').map(f => ({ ref: { kind: 'file', id: f.id }, name: f.name, where: D.folderName(f.folderId), at: f.updatedAt || 0 }))]
          .sort((a, b) => b.at - a.at);
        if (!items.length) { UI.toast('No hay notas ni documentos guardados todavía.', 'info'); return; }
        let dlg = null;
        const list = h('div.as-pick', items.map(it => h('button.as-pick-row', { type: 'button', on: { click: () => { dlg.close(); analyzeRef(it.ref); } } },
          h('span', { html: D.iconFor(it.ref) }), h('b', it.name), h('small', `📁 ${it.where}`))));
        dlg = UI.dialog({ title: '¿Qué analizo?', icon: '🧠', width: 520, body: list, actions: [{ label: 'Cancelar' }] });
      }
      async function textOfRef(ref) {
        const k = docKindOfRef(ref);
        if (k === 'note') { const n = S.get('notes', ref.id); return { name: n.title || 'Nota', text: D.noteText(n) }; }
        const f = S.get('files', ref.id); if (!f || !k) throw new Error('Ese elemento no tiene texto que pueda leer.');
        const b = await S.getBlob(f.id); if (!b) throw new Error('No se encontró el contenido de ese archivo en este dispositivo.');
        const bytes = await b.arrayBuffer();
        if (k === 'pdf') return { name: f.name, text: pdfToText((await readPdf(bytes)).lines) };
        if (k === 'docx') return { name: f.name, text: await readDocx(bytes) };
        return { name: f.name, text: new TextDecoder('utf-8').decode(bytes) };
      }
      async function summarizeRef(ref) {
        const wait = bot(h('p', '📌 Leyendo', h('span.as-dots')));
        try { const { name, text } = await textOfRef(ref); wait.remove(); setDoc(name, text, ref.kind === 'note' ? { noteId: ref.id } : {}); summaryCmd(''); }
        catch (err) { wait.remove(); bot(h('p.as-err', `⚠ ${err.message}`)); }
      }
      async function analyzeRef(ref) {
        const wait = bot(h('p', '🧠 Leyendo', h('span.as-dots')));
        try { const { name, text } = await textOfRef(ref); wait.remove(); analyzeText(text, name, ref.kind === 'note' ? { noteId: ref.id, ref } : { ref }); }
        catch (err) { wait.remove(); bot(h('p.as-err', `⚠ ${err.message}`)); }
      }
      function analyzeText(text, name, opts = {}) {
        text = String(text || '').trim();
        if (!text) return bot(h('p', 'No hay texto para analizar.'));
        const a = B.analyze(text);
        setDoc(name, text, opts.keep ? { url: opts.keep.url, kind: opts.keep.kind, noteId: opts.keep.noteId } : { noteId: opts.noteId || null, url: opts.url || null });
        if (a.sents.length < 2 || a.words < 20) {
          return bot(h('p', `🧠 «${name}» es muy corto para analizarlo a fondo (${U.plural(a.words, 'palabra', 'palabras')}).`), a.keywords.length ? h('p', 'Palabras importantes: ', a.keywords.map(k => `«${k.word}»`).join(', '), '.') : null);
        }
        const coh = a.coherence;
        const stat = (ic, v, l) => h('span.as-stat', h('b', `${ic} ${v}`), h('small', l));
        const sec = (title, ...kids) => h('div.as-sec', h('div.as-sec-h', title), ...kids);
        const view = h('div');
        const draw = len => {
          const sum = len ? B.summarize(a.sents, len) : a.summary;
          U.clear(view);
          view.append(sec('📌 Resumen', h('ol.as-sum', sum.map(s => h('li', s.text))),
            h('div.row.as-len', h('small', 'Largo: '), [['corto', Math.max(1, Math.round(a.summary.length / 2))], ['normal', 0], ['largo', Math.min(a.sents.length, a.summary.length * 2)]].map(([l, n]) => h(`button.as-kw.sm${(len || 0) === n ? '.on' : ''}`, { type: 'button', on: { click: () => draw(n) } }, l)))));
        };
        draw(0);
        const connTxt = Object.entries(coh.connectors).map(([k, n]) => `${n} ${k}`);
        // ¿Es un cuadernillo o guía con trabajos? (actividades, TPs…)
        const plain = text.replace(/^==\s*(.*?)\s*==$/gm, '$1');
        const works = buildSections(textToLines(plain), 1).secs;
        const isWorkbook = works.length >= 2;
        const totalQ = works.reduce((s, w) => s + (Number(w.questions) || 0), 0);
        const quiz = isWorkbook || a.genre.startsWith('una consigna');
        // Por partes: un resumen corto de cada sección del documento
        const bySec = new Map(); for (const s of a.sents) { const k = s.section || ''; if (!bySec.has(k)) bySec.set(k, []); bySec.get(k).push(s); }
        const parts = [...bySec.entries()].filter(([k, ss]) => k && ss.some(s => s.nw >= 4));
        const partsView = !isWorkbook && parts.length >= 2 ? sec(`📑 Por partes (${parts.length})`, parts.slice(0, 20).map(([k, ss]) => {
          const best = B.summarize(ss, ss.length > 6 ? 2 : 1);
          const kw = B.keywords(ss, 3).map(x => x.word);
          return h('details.as-det.as-part', h('summary', h('b', k), kw.length ? h('small', ` · ${kw.join(', ')}`) : null), h('p', best.map(s => s.text).join(' ')));
        })) : null;
        const worksView = isWorkbook ? sec(`📋 Encontré ${U.plural(works.length, 'trabajo', 'trabajos')}${totalQ ? ` · ≈ ${totalQ} preguntas` : ''}`,
          h('div.as-done-list', works.slice(0, 40).map(w => h('div.as-done-row', h('b', w.title), h('small', [w.questions ? `❓ ${w.questions} preguntas` : null, w.items.length ? `☑ ${U.plural(w.items.length, 'consigna', 'consignas')}` : null, w.due ? `📅 ${U.fmtDate(w.due)}` : null].filter(Boolean).join(' · ') || 'sin consignas detectadas')))),
          actions(btn('📋 Crear un pendiente por cada uno', () => (opts.ref && opts.ref.kind === 'file' ? fromRef(opts.ref) : fromText(plain, name)), 'primary')),
          h('p.small', 'Tip: también podés pedirme solo algunos, por ejemplo «creá pendientes de la actividad 2 a la 5».')) : null;
        if (isWorkbook && opts.ref && opts.ref.kind === 'file') { const s2 = srcFromRef(opts.ref); if (s2) lastSource = s2; }
        const topicKw = a.keywords.filter(k => !/^(activid|consign|pregunt|respond|trabaj|ejercic|leé|lee|complet|explic|nombr|realiz)/.test(fold(k.word)));
        const verdict = isWorkbook ? `Es un cuadernillo o guía con ${U.plural(works.length, 'trabajo', 'trabajos')} (${works.map(w => w.num).filter(Boolean).slice(0, 12).join(', ')})${totalQ ? ` y unas ${totalQ} preguntas en total` : ''}. ${topicKw.length ? `Los temas que más aparecen son ${topicKw.slice(0, 4).map(k => `«${k.word}»`).join(', ')}.` : ''}` : a.verdict;
        botMid(h('p.as-doc', `🧠 Análisis de «${name}»`),
          h('p.as-verdict', verdict),
          h('div.as-stats', stat('📝', a.words, 'palabras'), stat('💬', a.sents.length, 'oraciones'), stat('¶', a.paragraphs, a.paragraphs === 1 ? 'párrafo' : 'párrafos'), stat('⏱', `${a.minutes.read} min`, 'de lectura'), stat('🗣', `${a.minutes.aloud} min`, 'en voz alta'), a.readability ? stat('📖', a.readability.label, `legibilidad ${a.readability.value}/100`) : null),
          sec('🗝 Ideas clave', h('div.as-kws', a.keywords.map(k => h(`span.as-kw${k.proper ? '.p' : ''}`, k.word)))),
          worksView, isWorkbook ? null : view, partsView,
          quiz ? null : sec('🔗 Coherencia', h('div.as-meter', { style: { '--v': `${coh.score}%`, '--c': coh.label === 'alta' ? '#5cbf7a' : coh.label === 'media' ? '#e7b24a' : '#e0708e' } }, h('i'), h('b', `${coh.score}/100 · ${coh.label}`)),
            h('p.small', `${Math.round((coh.cohesion || 0) * 100)}% de las oraciones retoman algo de la anterior. `, connTxt.length ? `Conectores: ${connTxt.join(', ')}.` : 'No usa conectores.'),
            coh.tips.length ? h('ul.as-sum', coh.tips.map(t => h('li', t))) : h('p.small', '✓ No encontré problemas de coherencia.'),
            coh.offTopic.length ? h('details.as-det', h('summary', 'Ver las oraciones que se alejan del tema'), h('ul.as-sum', coh.offTopic.map(s => h('li', s.text)))) : null,
            coh.longOnes.length ? h('details.as-det', h('summary', 'Ver las oraciones muy largas'), h('ul.as-sum', coh.longOnes.map(s => h('li', s.text)))) : null),
          a.names.length || a.dates.length ? sec('👤 Datos', a.names.length ? h('p', h('b', 'Nombres: '), a.names.join(', ')) : null, a.dates.length ? h('p', h('b', 'Fechas: '), a.dates.join(', ')) : null) : null,
          a.studyQs.length && !quiz ? sec('❓ Preguntas de repaso', h('p.small', 'Completá el espacio y tocá la oración para ver la respuesta:'), a.studyQs.map(q => h('details.as-quiz', h('summary', q.q), h('span', 'Respuesta: ', h('b', q.a))))) : null,
          actions(
            DX.dictadoxd ? btn('🔊 Escuchar en DictadoXD', () => { DX.dictadoxd.setText(text); UI.toast('🔊 El texto quedó en DictadoXD: tocá ▶ Reproducir.', 'ok'); }) : null,
            btn('📋 Convertir en pendientes', () => fromText(text, name, { noteId: lastDoc && lastDoc.noteId })),
            !(opts.noteId || (opts.keep && opts.keep.noteId)) ? btn('💾 Guardar como nota', async () => { const n = await saveAsNote(name, text, opts.url || (opts.keep && opts.keep.url)); if (lastDoc) lastDoc.noteId = n.id; }) : null),
          h('p.small', '💬 Preguntame lo que quieras sobre este texto («¿quién…?», «¿cuándo…?», «¿por qué…?») o pedime «resumilo».'));
      }
      function summaryCmd(arg) {
        let title, text;
        if (arg && arg.length > 120) { title = 'Texto'; text = arg; setDoc(title, text); }
        else if (lastDoc) { title = lastDoc.title; text = lastDoc.text; }
        else return bot(h('p', 'Pasame el texto: ', h('code', '/resumir <texto>'), ', o pegalo en el chat y después pedime «resumilo».'));
        // Cuadernillo / guía de trabajos: resumen por trabajo (qué pide cada uno), no frases sueltas
        const plainW = String(text).replace(/^==\s*(.*?)\s*==$/gm, '$1');
        const worksW = buildSections(textToLines(plainW), 1).secs;
        if (worksW.length >= 2) {
          const totalQ = worksW.reduce((s, w) => s + (Number(w.questions) || 0), 0);
          const clip = (s, n) => (s.length > n ? `${s.slice(0, n).replace(/\s+\S*$/, '')}…` : s);
          const lines = worksW.slice(0, 40).map(w => {
            const its = (w.items || []).map(x => String(typeof x === 'string' ? x : (x && x.text) || '').replace(/^[•\-–]\s*|^\d+(?:\.[a-z])?[.)-]\s*|^[a-z][.)]\s*/i, '').trim()).filter(Boolean);
            const what = its.length ? clip(its.slice(0, 3).join(' · '), 170) : clip(String(w.intro || '').replace(/\s+/g, ' '), 150) || 'sin consignas claras';
            return { title: w.title, what, q: Number(w.questions) || 0, due: w.due };
          });
          const plainOut = lines.map(l => `${l.title}: ${l.what}${l.q ? ` (${l.q} preguntas)` : ''}${l.due ? ` — entrega ${U.fmtDate(l.due)}` : ''}`).join('\n');
          return bot(h('p.as-doc', `📌 Resumen de «${title}»`),
            h('p', `Es una guía con ${U.plural(worksW.length, 'trabajo', 'trabajos')}${totalQ ? ` y unas ${totalQ} preguntas` : ''}. Esto pide cada uno:`),
            h('ul.as-sum', lines.map(l => h('li', h('b', l.title), `: ${l.what}`, l.q ? h('small', ` · ❓ ${l.q}`) : null, l.due ? h('small', ` · 📅 ${U.fmtDate(l.due)}`) : null))),
            actions(btn('📋 Crear un pendiente por cada uno', () => (lastSource && lastSource.name === title ? startFlow({ ...lastSource, range: null }) : fromText(plainW, title)), 'primary'),
              DX.dictadoxd ? btn('🔊 Escuchar el resumen', () => { DX.dictadoxd.setText(plainOut); UI.toast('🔊 El resumen quedó en DictadoXD.', 'ok'); }) : null,
              btn('💾 Guardar el resumen', () => saveAsNote(`Resumen — ${title}`, plainOut, lastDoc && lastDoc.url))));
        }
        const sents = lastDoc.sents;
        const n0 = Math.max(2, Math.min(7, Math.round(Math.sqrt(sents.length))));
        const box = h('div');
        const draw = n => {
          const s = B.summarize(sents, n);
          U.clear(box);
          box.append(h('p.as-answer', s.map(x => x.text).join(' ')),
            h('div.row.as-len', h('small', 'Largo: '), [['corto', Math.max(1, Math.round(n0 / 2))], ['normal', n0], ['largo', Math.min(sents.length, n0 * 2)]].map(([l, k]) => h(`button.as-kw.sm${k === n ? '.on' : ''}`, { type: 'button', on: { click: () => draw(k) } }, l))),
            actions(DX.dictadoxd ? btn('🔊 Escuchar el resumen', () => { DX.dictadoxd.setText(s.map(x => x.text).join('\n')); UI.toast('🔊 El resumen quedó en DictadoXD.', 'ok'); }) : null,
              btn('💾 Guardar el resumen', () => saveAsNote(`Resumen — ${title}`, s.map(x => x.text).join('\n'), lastDoc && lastDoc.url))));
        };
        draw(n0);
        bot(h('p.as-doc', `📌 Resumen de «${title}»`), box);
      }

      /* ---------- Buscar / abrir / mandar ---------- */
      function find(raw) {
        const f = fold(raw);
        const r = search(raw);
        const wantsOpen = /\b(?:abr(?:i|ime|ir|e)|mostr(?:a|ame|ar)|quiero\s+ver|ver)\b/.test(f);
        const wantsSend = /\b(?:mand(?:a|ame|ar)|pas(?:a|ame|ar)|envi(?:a|ame|ar)|dame|descarg(?:a|ame|ar))\b/.test(f);
        if (!r.results.length) {
          bot(h('p', '🔎 No encontré nada', r.terms.length ? ` con «${r.terms.join(' ')}»` : '', r.kind ? ` (${kindLabel(r.kind)})` : '', '.'),
            h('p.small', 'Busco en los nombres de archivos, enlaces, notas, carpetas y pendientes, y en el texto de las notas. Probá con otra palabra del nombre.'));
          return;
        }
        const top = r.results[0], second = r.results[1];
        const clear = !second || top.score >= second.score + 2;
        if (clear && wantsOpen) { openRef(top.ref); return showResults(raw, { ...r, results: [top, ...r.results.slice(1, 5)] }, `👀 Abrí «${top.name}».`, true); }
        if (clear && wantsSend && top.ref.kind === 'file') { sendRef(top.ref); return showResults(raw, { ...r, results: [top, ...r.results.slice(1, 5)] }, `📨 Te mandé «${top.name}».`, true); }
        showResults(raw, r, r.results.length === 1 ? 'Encontré esto:' : `Encontré ${r.results.length} resultados. ¿Cuál querés?`);
      }
      const kindLabel = k => ({ task: 'pendientes', folder: 'carpetas', note: 'notas', link: 'enlaces', image: 'imágenes', pdf: 'PDF' }[k] || U.kindLabel(k).toLowerCase());
      function openRef(ref) {
        if (ref.kind === 'task') return DX.wm.open('tasks', { taskId: ref.id });
        DX.files.open(ref);
      }
      /** «Mandar»: archivos → se descargan a tu computadora; enlaces → se copian; notas → se copian como texto. */
      async function sendRef(ref) {
        const o = ref.kind === 'task' ? S.get('tasks', ref.id) : D.item(ref); if (!o) return;
        if (ref.kind === 'file' && o.type === 'link') { await copy(o.url, 'Enlace copiado: pegalo donde quieras con Ctrl+V.'); return; }
        if (ref.kind === 'note') { await copy(D.noteText(o), 'Texto de la nota copiado.'); return; }
        if (ref.kind === 'file') {
          const u = await D.blobURL(ref.id); if (!u) { UI.toast('No se encontró el contenido en este dispositivo.', 'error'); return; }
          const a = h('a', { href: u, download: o.name }); document.body.append(a); a.click(); a.remove();
          UI.toast(`⬇ «${o.name}» se descargó a tu carpeta de Descargas.`, 'ok');
        }
      }
      async function copy(text, okMsg) {
        try { await navigator.clipboard.writeText(text); UI.toast(okMsg, 'ok'); }
        catch (e) { UI.prompt({ title: 'Copiá el texto', icon: '📋', label: 'El navegador no dejó copiar solo. Seleccionalo y copialo con Ctrl+C:', value: text, okLabel: 'Listo' }); }
      }
      function showResults(raw, r, intro, already) {
        bot(h('p', intro),
          h('div.as-results', r.results.map(it => {
            const o = it.ref.kind === 'task' ? S.get('tasks', it.ref.id) : D.item(it.ref);
            const isFile = it.ref.kind === 'file', isLink = isFile && o && o.type === 'link';
            const icon = it.ref.kind === 'task' ? h('span.as-res-ic', '📋') : h('span.as-res-ic', { html: D.iconFor(it.ref) });
            const sub = it.ref.kind === 'task' ? (o && o.dueDate ? `Pendiente · entrega ${U.fmtDate(o.dueDate)}` : 'Pendiente') : `${U.kindLabel(it.kind === 'folder' && o && o.isSubject ? 'subject' : it.kind)} · en «${it.ref.kind === 'folder' ? D.folderName(o && o.parentId) : D.folderName(o && o.folderId)}»`;
            return h('div.as-res',
              icon, h('span.as-res-t', h('b', it.name), h('small', sub)),
              h('span.as-res-b',
                btn(isLink ? '↗ Abrir' : '👀 Abrir', () => openRef(it.ref), 'blue'),
                isFile && !isLink ? btn('⬇ Mandar', () => sendRef(it.ref)) : null,
                isLink ? btn('📋 Copiar', () => sendRef(it.ref)) : null,
                it.ref.kind === 'note' ? btn('📋 Copiar', () => sendRef(it.ref)) : null,
                it.ref.kind !== 'task' && it.ref.kind !== 'folder' ? btn('📍', () => DX.files.showLocation(it.ref)) : null,
                (isFile || it.ref.kind === 'note') && DX.linkToTasks ? btn('📎', () => DX.linkToTasks([it.ref])) : null));
          })),
          already ? null : h('p.small', '👀 abre · ⬇ «mandar» lo descarga a tu computadora · 📍 muestra dónde está · 📎 lo vincula con pendientes'));
      }

      /* ---------- Enlaces ---------- */
      function googleLink(url) {
        let m = url.match(/docs\.google\.com\/document\/(?:u\/\d+\/)?d\/([\w-]{20,})/);
        if (m) return { type: 'doc', id: m[1], url, pdf: `https://docs.google.com/document/d/${m[1]}/export?format=pdf`, docx: `https://docs.google.com/document/d/${m[1]}/export?format=docx`, txt: `https://docs.google.com/document/d/${m[1]}/export?format=txt` };
        m = url.match(/docs\.google\.com\/presentation\/(?:u\/\d+\/)?d\/([\w-]{20,})/);
        if (m) return { type: 'slides', id: m[1], url, pdf: `https://docs.google.com/presentation/d/${m[1]}/export/pdf` };
        m = url.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:export=\w+&)?id=)([\w-]{20,})/);
        if (m) return { type: 'drive', id: m[1], url, file: `https://drive.google.com/uc?export=download&id=${m[1]}` };
        return null;
      }
      async function googleDoc(g) {
        const wait = bot(h('p', '📝 Es un documento de Google. Intento leerlo…'));
        // 1) Lectura directa (solo funciona si Google lo permite para ese documento)
        if (g.txt) {
          try {
            const ctl = new AbortController(); const tmo = setTimeout(() => ctl.abort(), 6000);
            const res = await fetch(g.txt, { credentials: 'omit', signal: ctl.signal }); clearTimeout(tmo);
            const text = res.ok ? await res.text() : '';
            if (text.trim() && !/<html/i.test(text.slice(0, 300))) { wait.remove(); return fromText(text, 'Google Doc', { saveLink: g.url }); }
          } catch (e) { /* Google lo bloquea (CORS): seguimos con la descarga */ }
        }
        wait.remove();
        const open = (url) => window.open(url, '_blank', 'noopener');
        bot(h('p', 'Google no deja que esta página lea el documento directamente, así que hagámoslo en 2 pasos (funciona también con Docs privados, porque usa tu sesión de Google):'),
          h('ol.as-sum',
            h('li', 'Tocá un botón: el documento se descarga a tu computadora.'),
            h('li', h('b', 'Arrastrá el archivo descargado a esta ventana'), ' (o tocá 📎 y elegilo).')),
          actions(
            g.pdf ? btn('⬇ Descargar como PDF', () => open(g.pdf), 'primary') : null,
            g.docx ? btn('⬇ Descargar como Word', () => open(g.docx), 'blue') : null,
            g.file ? btn('⬇ Descargar el archivo', () => open(g.file), 'primary') : null,
            btn('📎 Ya lo descargué: elegirlo', () => fileInput.click()),
            DX.openURL ? btn('👀 Verlo acá', () => DX.openURL(g.url), 'blue') : null),
          g.type === 'doc' ? h('p.small', 'Otra opción: abrí el Doc, apretá Ctrl+A y Ctrl+C, y pegá el texto acá con Ctrl+V.') : null);
      }
      function saveLinkOffer(url) {
        const msg = bot(h('p', '🔗 ¿Querés que guarde este enlace?'), h('p.small', url),
          actions(btn('🔗 Guardar en Spacebook…', async () => {
            const folderId = await UI.pickFolder({ title: '¿Dónde guardo el enlace?', okLabel: 'Guardar aquí' });
            if (folderId === undefined) return;
            const rec = await D.addLink({ url, folderId });
            msg.querySelector('.as-actions').replaceWith(h('p.small', `✓ Guardado en «${D.folderName(folderId)}» como «${rec.name}».`));
          }, 'primary'), btn('↗ Abrirlo', () => (DX.openURL ? DX.openURL(U.normalizeURL(url)) : window.open(U.normalizeURL(url), '_blank', 'noopener')))));
      }

      /* =====================================================================
         DOCUMENTOS → PENDIENTES (flujo con revisión)
         ===================================================================== */
      function askForDocument() {
        const box = h('div.as-drop',
          h('div.as-drop-ic', '📄'), h('b', 'Soltá acá el PDF (o Word) con los trabajos'),
          h('span.small', 'desde tu computadora, desde Spacebook o el Explorador… o pegalo con Ctrl+V'),
          h('div.row', { style: { justifyContent: 'center' } },
            h('button.btn.primary', { type: 'button', on: { click: () => fileInput.click() } }, '📂 Elegir de la computadora'),
            h('button.btn.blue', { type: 'button', on: { click: pickSaved } }, '📘 Elegir de Spacebook / Explorador')));
        bot(h('p', 'Pasame el documento con ', h('b', 'todos los trabajos de una materia'), ' y lo convierto en pendientes: uno por trabajo, con sus consignas, la cantidad de preguntas y la fecha de entrega si aparece.'),
          h('p.small', 'Busco títulos como «Trabajo práctico N° 1», «TP 2», «Actividad 3» o «Guía 4». Antes de crear nada te muestro lo que encontré para que lo revises.'), box);
      }
      function pickSaved() {
        const docs = S.all('files').filter(f => docKindOfRef({ kind: 'file', id: f.id })).sort((a, b) => b.updatedAt - a.updatedAt);
        if (!docs.length) { UI.toast('No hay PDFs ni documentos de Word guardados en Spacebook o el Explorador.', 'info'); return; }
        let dlg = null;
        const list = h('div.as-pick', docs.map(f => h('button.as-pick-row', { type: 'button', on: { click: () => { dlg.close(); fromRef({ kind: 'file', id: f.id }); } } },
          h('span', { html: D.iconFor({ kind: 'file', id: f.id }) }), h('b', f.name), h('small', `📁 ${D.folderName(f.folderId)} · ${U.fmtBytes(f.size)}`))));
        dlg = UI.dialog({ title: 'Elegir un documento guardado', icon: '📄', width: 520, body: list, actions: [{ label: 'Cancelar' }] });
      }
      async function fromFile(file) {
        const k = docKindOfFile(file);
        if (!k) { me(`📎 ${file.name}`); bot(h('p', `«${file.name}» no es un documento que pueda leer. Leo PDF, Word (.docx) y texto (.txt).`), h('p.small', 'Si querés guardarlo, soltalo en una carpeta del Explorador o de Spacebook.')); return; }
        if (k === 'doc') { me(`📎 ${file.name}`); bot(h('p', 'Es un Word viejo (.doc). Abrilo y guardalo como .docx o PDF, y pasámelo de nuevo.')); return; }
        me(`📎 ${file.name}`);
        startFlow({ kind: k, name: file.name, file, getBytes: () => file.arrayBuffer(), catId: null });
      }
      async function fromRef(ref) {
        const k = docKindOfRef(ref);
        if (k === 'note') { const n = S.get('notes', ref.id); me(`📝 ${n.title || 'Nota'}`); return fromText(D.noteText(n), n.title || 'Nota', { noteId: n.id, catId: subjectAround(n.folderId) }); }
        const f = S.get('files', ref.id); if (!f || !k) return;
        me(`📎 ${f.name}`);
        if (k === 'doc') { bot(h('p', 'Es un Word viejo (.doc). Abrilo y guardalo como .docx o PDF.')); return; }
        startFlow({ kind: k, name: f.name, fileId: f.id, catId: subjectAround(f.folderId), getBytes: async () => { const b = await S.getBlob(f.id); if (!b) throw new Error('No se encontró el contenido de ese archivo en este dispositivo.'); return b.arrayBuffer(); } });
      }
      function fromText(text, name, opts = {}) {
        lastText = { name, text };
        startFlow({ kind: 'text', name, text, catId: opts.catId || null, noteId: opts.noteId || null, saveLink: opts.saveLink || null });
      }

      /** Un flujo por documento: leer → revisar → crear. Cada uno vive en su propia tarjeta del chat. */
      function startFlow(src) {
        if (src.kind !== 'text') { if (!src.range && pendingRange) { src.range = pendingRange; pendingRange = null; } lastSource = src; }
        const view = card();
        const isPdf = src.kind === 'pdf';
        const st = { name: src.name, base: src.name.replace(/\.(pdf|docx|txt|md)$/i, ''), bytes: null, text: '', lines: [], numPages: 1, family: null, secs: [], preamble: 0, mode: 'auto', every: 2, catId: src.catId || null, split: false, busy: false, readKey: 'auto', alt: null, preselect: null };
        const inner = (...kids) => { U.clear(view); view.append(h('div.as-msg', h('span.as-msg-ava.as-bunny'), h('div.as-bubble.wide', ...kids))); scroll(); };
        let refreshCount = () => {};   // la reasigna renderReview (declarada antes de leer: el texto pegado se analiza al instante)

        (async function read() {
          const bar = h('div.as-progress', h('i')); const label = h('span', 'Abriendo el documento…');
          inner(h('p', label), bar);
          try {
            // Esperar un turno: con texto pegado no hay nada que «await»-ar y se mostraba la lista
            // antes de que existieran sus ayudantes (error «Cannot access … before initialization»).
            await Promise.resolve();
            if (isPdf) {
              st.bytes = await src.getBytes();
              const r = await readPdf(st.bytes, (n, tot) => { label.textContent = `Leyendo página ${n} de ${tot}…`; bar.firstChild.style.width = `${Math.round(n / tot * 100)}%`; });
              st.lines = r.lines; st.numPages = r.numPages; st.text = r.lines.map(l => l.text).join('\n');
            } else {
              if (src.kind === 'docx') { label.textContent = 'Leyendo el Word…'; st.text = await readDocx(await src.getBytes()); }
              else if (src.kind === 'txt') st.text = new TextDecoder('utf-8').decode(await src.getBytes());
              else st.text = src.text;
              st.lines = textToLines(st.text); st.numPages = 1;
            }
            if (!st.catId && src.fileId) { const fo = S.get('files', src.fileId); const sid = fo && fo.folderId ? subjectAround(fo.folderId) : null; const sf = sid ? S.get('folders', sid) : null; if (sf && sf.isSubject) st.catId = sf.id; }   // la materia de la carpeta donde está el PDF manda
            if (!st.catId) { const g = guessCategory(`${src.name}\n${st.lines.slice(0, 25).map(l => l.text).join('\n')}`); if (g) st.catId = g.id; }
            if (src.range && await rangeCreate()) return;
            const r = buildSections(st.lines, st.numPages);
            st.family = r.family; st.preamble = r.preamble;
            if (r.secs.length) { st.mode = 'auto'; st.secs = r.secs; }
            else if (isPdf) { st.mode = 'pages'; st.every = st.numPages <= 3 ? 1 : 2; st.secs = sectionsByPages(st.lines, st.numPages, st.every, st.base); }
            else { st.mode = 'none'; st.secs = []; }
            markDuplicates();
            if (st.mode === 'auto' && st.secs.length >= 2) renderChoose(); else renderReview();
          } catch (err) { console.error(err); inner(h('p.as-err', '⚠ ', err.message)); }
        })();

        /** Modo «de la actividad A a la B»: crea un pendiente por actividad sin pasar por la revisión. */
        async function rangeCreate() {
          const R = src.range;
          if (R.extract) { showExtract(R.extract); return true; }
          if (R.titles) {
            const r = sectionsByTitles(st.lines, st.numPages, R.titles);
            const secs = r.secs.filter(Boolean);
            st.mode = 'auto'; st.split = false; st.family = { id: 'titles', label: 'Título' };
            if (!secs.length) {
              const b = buildSections(st.lines, st.numPages);
              inner(h('p.as-doc', `📄 ${st.name}`), h('p', `No encontré ${R.titles.length === 1 ? 'ese título' : 'esos títulos'} en este documento:`), h('ul.as-sum', R.titles.map(t => h('li', `«${t}»`))),
                b.secs.length ? h('p.small', `Los trabajos que sí encontré: ${b.secs.slice(0, 12).map(s => `«${s.title}»`).join(', ')}${b.secs.length > 12 ? '…' : ''}.`) : null,
                h('div.row',
                  h('button.btn.primary', { type: 'button', on: { click: () => { src.range = null; st.family = b.family; st.preamble = b.preamble; st.secs = b.secs; if (!st.secs.length && isPdf) { st.mode = 'pages'; st.secs = sectionsByPages(st.lines, st.numPages, 2, st.base); } markDuplicates(); if (st.secs.length >= 2) renderChoose(); else renderReview(); } } }, '👀 Ver lo que encontré'),
                  h('button.btn', { type: 'button', on: { click: async () => { for (const t0 of R.titles) { const t = D.newTask(); t.title = t0; t.tagIds = st.catId ? C.withCategory([], st.catId) : []; t.attachments = src.fileId ? [{ kind: 'file', id: src.fileId }] : []; t.description = `📄 De «${st.name}».`; await D.saveTask(t); } UI.toast(`📋 ${U.plural(R.titles.length, 'pendiente creado', 'pendientes creados')} (sin consignas).`, 'ok'); } } }, '📋 Crearlos igual (sin consignas)')));
              return true;
            }
            st.secs = secs; st.rangeMissing = r.missing.map(t => `«${t}»`); st.rangeNote = '';
            markDuplicates();
            st.rangeDups = st.secs.filter(s => s.dup).map(s => s.title);
            if (!st.secs.some(s => s.include)) {
              inner(h('p.as-doc', `📄 ${st.name}`), h('p', '✓ Ya tenías pendientes con esos nombres, así que no creé ninguno de nuevo.'), h('ul.as-sum', st.rangeDups.map(t => h('li', t))),
                h('div.row', h('button.btn', { type: 'button', on: { click: () => { st.secs.forEach(s => { s.include = true; }); createAll(); } } }, 'Crearlos igual')));
              return true;
            }
            await createAll();
            return true;
          }
          const inR = n => (R.list ? R.list.includes(n) : n >= R.from && n <= R.to);
          let r = buildSections(st.lines, st.numPages, R.fam || undefined), fellBack = false;
          if (!r.secs.some(s => inR(s.num)) && R.fam) { r = buildSections(st.lines, st.numPages); fellBack = !!r.secs.length; }
          const secs = r.secs.filter(s => inR(s.num));
          const want = R.all ? [] : R.list ? R.list : Array.from({ length: R.to - R.from + 1 }, (_, i) => R.from + i);
          const famLabel = (R.fam || r.family || { label: 'Trabajo' }).label.toLowerCase();
          if (!secs.length) {
            const found = [...new Set(r.secs.map(s => s.num))];
            inner(h('p.as-doc', `📄 ${st.name}`), h('p', `No encontré ${R.all ? `${famLabel === 'trabajo' ? 'trabajos' : famLabel + 's'}` : R.list ? `las ${famLabel}es ${R.list.join(', ')}` : `de la ${famLabel} ${R.from} a la ${R.to}`} en este documento.`),
              found.length ? h('p.small', `Encontré títulos de «${(r.family || {}).label}» con estos números: ${found.join(', ')}.`) : h('p.small', 'No encontré títulos numerados (tipo «Actividad 1», «TP 2»).'),
              h('div.row', h('button.btn.primary', { type: 'button', on: { click: () => { src.range = null; st.mode = 'auto'; const b = buildSections(st.lines, st.numPages); st.family = b.family; st.preamble = b.preamble; st.secs = b.secs; if (!st.secs.length && isPdf) { st.mode = 'pages'; st.secs = sectionsByPages(st.lines, st.numPages, 2, st.base); } markDuplicates(); renderReview(); } } }, '👀 Ver lo que encontré')));
            return true;
          }
          // Una sola sección por número (la primera aparición)
          const seen = new Set(); st.secs = secs.filter(s => (seen.has(s.num) ? false : seen.add(s.num)));
          // No había títulos de esa familia (p. ej. pidió «TP» y el PDF dice «Clase» o no numera): se toman en el orden en que aparecen
          const fam2 = r.family || { label: 'Trabajo', id: '' };
          const fbNote = fellBack && R.fam && fam2.id !== R.fam.id
            ? (fam2.id === 'tit' ? `No hay títulos «${R.fam.label} N°» en el documento, así que tomé cada trabajo por su título (los que tienen actividades o preguntas abajo), en el orden en que aparecen.` : `No hay títulos «${R.fam.label} N°»: los trabajos están como «${fam2.label}», así que usé esos números.`)
            : '';
          if (R.listOnly) {
            markDuplicates();
            const miss = want.filter(n => !seen.has(n));
            const pages = s => (s.from === s.to ? `pág. ${s.from}` : `págs. ${s.from}–${s.to}`);
            inner(h('p.as-doc', `📄 ${st.name}`),
              h('p', `Encontré ${U.plural(st.secs.length, 'trabajo', 'trabajos')}${R.all ? '' : ` (${R.from === R.to ? R.from : `${R.from} a ${R.to}`})`}:`),
              fbNote ? h('p.small', `ℹ ${fbNote}`) : null,
              altBar(),
              h('div.as-list', st.secs.map((s, k) => h('div.as-card',
                h('div.as-card-h', h('span.as-idx', String(s.num || k + 1)), h('span.as-title', s.title), autoBadge(s)),
                h('div.as-fields', h('span', qLabel(s)), s.due ? h('span', `📅 ${U.fmtDate(s.due)}`) : null, h('span', `📄 ${pages(s)}`), s.dup ? h('span', '✓ ya está en Pendientes') : null),
                h('div.row', pageBtn(s.from, `📄 Ver en el PDF (pág. ${s.from})`)), s.items.length ? h('details.as-det', h('summary', `☑ ${U.plural(s.items.length, 'consigna', 'consignas')}`), itemList(s)) : (s.intro ? h('p.small', s.intro.slice(0, 200)) : null)))),
              listView(st.secs),
              miss.length ? h('p.as-warn', `⚠ No encontré: ${miss.join(', ')}.`) : null,
              h('div.row', { style: { marginTop: '8px' } },
                st.secs.some(s => s.include) ? h('button.btn.primary', { type: 'button', on: { click: () => createAll() } }, `📋 Crear ${st.secs.filter(s => s.include).length === 1 ? 'el pendiente' : `estos ${st.secs.filter(s => s.include).length} pendientes`}`) : null,
                h('button.btn', { type: 'button', on: { click: () => { st.family = r.family; st.mode = 'auto'; st.split = false; renderReview(); } } }, '✎ Revisar y editar')));
            st.family = r.family; st.mode = 'auto'; st.split = false; st.rangeMissing = miss; st.rangeNote = fbNote;
            return true;
          }
          st.rangeNote = fbNote;
          st.family = r.family; st.mode = 'auto'; st.split = false; st.rangeMissing = want.filter(n => !seen.has(n));
          markDuplicates();
          st.rangeDups = st.secs.filter(s => s.dup).map(s => s.title);
          if (!st.secs.some(s => s.include)) {
            inner(h('p.as-doc', `📄 ${st.name}`), h('p', '✓ Ya tenías pendientes con esos nombres, así que no creé ninguno de nuevo.'), h('ul.as-sum', st.rangeDups.map(t => h('li', t))),
              h('div.row', h('button.btn', { type: 'button', on: { click: () => { st.secs.forEach(s => { s.include = true; }); createAll(); } } }, 'Crearlos igual')));
            return true;
          }
          await createAll();
          return true;
        }
        /**
         * «Pasame las respuestas / las preguntas de la actividad X»: 1) encuentra la actividad, 2) sus preguntas,
         * 3) abajo busca un apartado «Respuestas» (o lo que responde a cada pregunta numerada). Muestra un texto listo para copiar.
         */
        function showExtract(mode, fixed) {
          const R = src.range;
          const inR = n => (R.all ? true : R.list ? R.list.includes(n) : n >= R.from && n <= R.to);
          const all = cleanLines(st.lines);
          let r = buildSections(st.lines, st.numPages, R.fam || undefined);
          if (!r.secs.some(s => inR(s.num)) && R.fam) r = buildSections(st.lines, st.numPages);
          const numbered = r.family && !['work', 'tit', 'one', 'learn', 'titles'].includes(r.family.id);
          let units;
          if (R.all && !numbered) units = [{ title: st.base, num: null, from: 1, lines: all }];   // sin «Actividad N»: el documento entero es una sola actividad
          else { const seen = new Set(); units = r.secs.filter(s => inR(s.num) && (s.num == null || (!seen.has(s.num) && seen.add(s.num)))); }
          const famLabel = (R.fam || r.family || { label: 'Actividad' }).label.toLowerCase();
          const what = R.all ? 'todo el documento' : R.list ? `${famLabel} ${R.list.join(', ')}` : R.from === R.to ? `${famLabel} ${R.from}` : `${famLabel} ${R.from} a ${R.to}`;
          if (!units.length) {
            const found = [...new Set(r.secs.map(s => s.num).filter(n => n != null))];
            inner(h('p.as-doc', `📄 ${st.name}`), h('p', `No encontré la ${what} en este documento.`),
              found.length ? h('p.small', `Encontré «${(r.family || {}).label}» con estos números: ${found.join(', ')}.`) : h('p.small', 'No encontré títulos numerados (tipo «Actividad 1», «TP 2»).'),
              h('div.row', h('button.btn.primary', { type: 'button', on: { click: () => { R.all = true; R.list = null; showExtract(mode); } } }, '📄 Buscar en todo el documento')));
            st.qaMode = mode; st.qaUnits = null;
            return;
          }
          const single = r.secs.length <= 1;
          const res = units.map(u => {
            const x = qaExtract(u.lines || [], u.num);
            if (mode !== 'questions' && !qaHasAnswers(x)) { const g = qaGlobal(all, u.num, single); if (g) x.zone = g.zone; }
            return { u, x, has: qaHasAnswers(x) };
          });
          const head = u => (u.num != null && !new RegExp(`\\b${u.num}\\b`).test(u.title) ? `${famLabel.toUpperCase()} ${u.num}: ${u.title}` : u.title.toUpperCase());
          const blocks = res.map(({ u, x, has }) => {
            if (mode !== 'questions' && !has) return null;
            const body = qaText(x, mode).trim();
            return body ? (res.length > 1 || u.num != null ? `${head(u)}\n${body}` : body) : null;
          }).filter(Boolean);
          const missing = mode === 'questions' ? res.filter(z => !z.x.qs.length) : res.filter(z => !z.has);
          const titleWord = mode === 'answers' ? 'las respuestas' : mode === 'questions' ? 'las preguntas' : 'las preguntas con sus respuestas';
          const pre = h('pre.as-listtext', blocks.join('\n\n'));
          const modeBtn = (m, label) => h(`button.btn.sm${m === mode ? '.primary' : ''}`, { type: 'button', disabled: m === mode, on: { click: () => showExtract(m) } }, label);
          // Lo guardo en una nota (una por modo: si cambia a «solo preguntas» se ofrece guardar esa también)
          st.qaNotes = st.qaNotes || {};
          // Título: el nombre de la actividad (o actividades) de donde salieron + « - respuestas»
          const shown = res.filter(z => (mode === 'questions' ? z.x.qs.length : z.has)).map(z => z.u.title.replace(/\s+/g, ' ').trim());
          const actName = shown.length ? (shown.length > 2 ? `${shown[0]} … ${shown[shown.length - 1]}` : shown.join(' / ')) : st.base;
          const suffix = mode === 'answers' ? ' - respuestas' : mode === 'questions' ? ' - preguntas' : ' - preguntas y respuestas';
          const noteTitle = `${actName.slice(0, 120 - suffix.length)}${suffix}`;
          const noteLine = h('p.small.as-qa-note');
          const openNote = id => DX.wm.open('notes', { noteId: id });
          const paintNote = () => {
            U.clear(noteLine);
            const id = st.qaNotes[mode]; const n = id ? S.get('notes', id) : null;
            if (n) noteLine.append('🗒 Lo guardé en la nota ', h('b', `«${n.title}»`), ' ', h('button.btn.sm.blue', { type: 'button', on: { click: () => openNote(n.id) } }, 'Abrir la nota'));
            else if (blocks.length) noteLine.append(h('button.btn.sm', { type: 'button', on: { click: () => saveNote() } }, '🗒 Guardar en una nota'));
          };
          async function saveNote(update) {
            try {
              const fo = src.fileId ? S.get('files', src.fileId) : null;
              const old = update && st.qaNotes[mode] ? S.get('notes', st.qaNotes[mode]) : null;
              const n = old ? { ...old } : D.newNote(fo ? fo.folderId || null : (src.noteId && S.get('notes', src.noteId) ? S.get('notes', src.noteId).folderId || null : null));
              n.title = noteTitle;
              const esc = s => U.esc(s).replace(/ {3}/g, '&nbsp;&nbsp;&nbsp;');
              n.html = `<h2>${U.esc(noteTitle)}</h2><p><i>📄 De «${U.esc(st.name)}»</i></p>` + blocks.map(b => b.split('\n').map((l, k) => (k === 0 && /^[A-ZÁÉÍÓÚÑ0-9 :\-–.°º]+$/.test(l) && l.length > 3 ? `<h3>${esc(l)}</h3>` : `<p>${esc(l) || '<br>'}</p>`)).join('')).join('<p><br></p>');
              const saved = await D.saveNote(n);
              st.qaNotes[mode] = saved.id;
              UI.toast(old ? `🗒 Corregí la nota «${saved.title}».` : `🗒 Guardé «${saved.title}» en Notas.`, 'ok');
            } catch (e) { console.error(e); UI.toast('No pude guardar la nota.', 'error'); }
            paintNote();
          }
          paintNote();
          if (blocks.length && !st.qaNotes[mode] && !st.qaAuto) { st.qaAuto = true; saveNote(); }   // la primera vez se guarda sola
          else if (fixed && blocks.length && st.qaNotes[mode] && S.get('notes', st.qaNotes[mode])) saveNote(true);   // después de corregirme, la nota se actualiza
          st.qaMode = mode; st.qaUnits = units;
          inner(h('p.as-doc', `📄 ${st.name}`),
            blocks.length ? h('p', `Acá tenés solo ${titleWord} (${what}), copiadas tal cual del documento:`) : null,
            noteLine,
            blocks.length ? pre : null,
            missing.length ? h('p.as-warn', mode === 'questions'
              ? `⚠ No encontré preguntas en: ${missing.map(z => `«${z.u.title}»`).join(', ')}.`
              : `⚠ No encontré respuestas en ${missing.map(z => `«${z.u.title}»`).join(', ')}: no hay un apartado «Respuestas» ni texto que responda debajo de las preguntas.`) : null,
            h('div.row', { style: { marginTop: '8px', flexWrap: 'wrap', gap: '6px' } },
              blocks.length ? h('button.btn.sm.primary', { type: 'button', on: { click: async () => { try { await navigator.clipboard.writeText(pre.textContent); UI.toast('📋 Copiado.', 'ok'); } catch (e) { UI.toast('No pude copiar: seleccioná el texto y copialo a mano.', 'error'); } } } }, '📋 Copiar') : null,
              modeBtn('answers', '✅ Solo respuestas'), modeBtn('questions', '❓ Solo preguntas'), modeBtn('both', '❓✅ Las dos'),
              units[0] && units[0].from ? pageBtn(units[0].from, `📄 Ver en el PDF (pág. ${units[0].from})`) : null,
              h('button.btn.sm.yellow', { type: 'button', title: 'Marcale qué renglones son preguntas y cuáles respuestas: lo aprende para los próximos textos y PDF', on: { click: () => teachQA() } }, `🧑‍🏫 Corregir a ${asName()}`)));
        }
        /**
         * «🧑‍🏫 Corregir a Vinny» buscando respuestas: cada renglón de la actividad con lo que creí que era
         * (pregunta, respuesta, título del apartado de respuestas u otra cosa). Lo que cambies lo aprendo para siempre:
         * el renglón exacto y, si se repite, cómo empieza («→», «Sol:», «Rta.») para reconocerlo en otros documentos.
         */
        function teachQA() {
          const mode = st.qaMode || 'answers';
          const units = st.qaUnits && st.qaUnits.length ? st.qaUnits : [{ title: st.base, num: null, lines: cleanLines(st.lines) }];
          const KINDS = ['q', 'a', 'h', 'x'];
          const LBL = { q: ['❓', 'Pregunta'], a: ['✅', 'Respuesta'], h: ['📌', 'Acá empiezan las respuestas'], x: ['✖', 'Otra cosa (teoría, título, datos…)'] };
          const rows = [], state = new Map();
          const secs = units.slice(0, 20).map(u => {
            const x = qaExtract(u.lines || [], u.num);
            const items = (u.lines || []).map((l, i) => ({ t: (l.text || '').trim().replace(/\s+/g, ' '), c: x.cls[i] || 'x' })).filter(o => o.t);
            return h('details.as-det', { open: units.length === 1 || units.indexOf(u) === 0 }, h('summary', `${u.title} (${items.length} renglones)`),
              h('div.as-qa-teach', items.slice(0, 300).map(o => {
                const btns = KINDS.map(k => h('button.btn.sm.as-tg', { type: 'button', title: LBL[k][1], on: { click: () => { state.set(o, k === o.c ? null : k); o.paint(); } } }, `${LBL[k][0]} ${k === 'h' ? 'Apartado' : k === 'x' ? 'Otra' : LBL[k][1]}`));
                const row = h('div.as-teach-row.as-qa-row', h('span.as-teach-t', o.t), h('span.row', btns));
                o.paint = () => { const eff = state.get(o) || o.c; btns.forEach((b, j) => b.classList.toggle('on', KINDS[j] === eff)); row.dataset.k = eff; row.classList.toggle('chg', !!state.get(o)); };
                rows.push(o); o.paint(); return row;
              })));
          });
          const learnedBox = h('div.as-teach-learned');
          const drawLearned = () => {
            U.clear(learnedBox);
            const cur = learned(), Q = cur.qa;
            const all = [...Q.heads.map((p, i) => ({ txt: `📌 «${p}» anuncia las respuestas`, del: () => Q.heads.splice(i, 1) })),
              ...Q.ansPre.map((p, i) => ({ txt: `✅ Lo que empieza con «${p}» es respuesta`, del: () => Q.ansPre.splice(i, 1) })),
              ...Q.qPre.map((p, i) => ({ txt: `❓ Lo que empieza con «${p}» es pregunta`, del: () => Q.qPre.splice(i, 1) })),
              ...Q.ans.map((p, i) => ({ txt: `✅ «${p.slice(0, 60)}» es respuesta`, del: () => Q.ans.splice(i, 1) })),
              ...Q.q.map((p, i) => ({ txt: `❓ «${p.slice(0, 60)}» es pregunta`, del: () => Q.q.splice(i, 1) })),
              ...Q.ign.map((p, i) => ({ txt: `✖ «${p.slice(0, 60)}» no es pregunta ni respuesta`, del: () => Q.ign.splice(i, 1) }))];
            if (!all.length) { learnedBox.append(h('p.small', 'Todavía no me corregiste buscando respuestas.')); return; }
            learnedBox.append(h('ul.as-sum', all.map(a => h('li', a.txt, ' ', h('button.ibtn.sm', { type: 'button', title: 'Olvidar esto', on: { click: () => { a.del(); saveLearned(cur); drawLearned(); } } }, '×')))),
              h('button.btn.sm', { type: 'button', on: { click: () => { cur.qa = learnDefault().qa; saveLearned(cur); drawLearned(); UI.toast('Olvidé lo que aprendí sobre respuestas.', 'ok'); } } }, '🗑 Olvidar todo lo de respuestas'));
          };
          drawLearned();
          function apply() {
            const ch = rows.filter(o => state.get(o));
            if (!ch.length) { UI.toast('No cambiaste nada: tocá el botón correcto en los renglones que leí mal.', 'info'); return; }
            const L = JSON.parse(JSON.stringify(learned())); const Q = L.qa = { ...learnDefault().qa, ...(L.qa || {}) };
            // Un comienzo («→», «Sol:») se aprende si es una palabra con dos puntos o si lo corregiste en 2 renglones o más
            const pc = new Map(); ch.forEach(o => { const p = qaPre(o.t); if (p) { const k = `${state.get(o)}|${p}`; pc.set(k, (pc.get(k) || 0) + 1); } });
            ch.forEach(o => {
              const v = state.get(o), k = qaKey(o.t); if (k.length < 2) return;
              ['q', 'ans', 'ign', 'heads'].forEach(n => { Q[n] = Q[n].filter(x => x !== k); });
              (v === 'h' ? Q.heads : v === 'q' ? Q.q : v === 'a' ? Q.ans : Q.ign).push(k);
              const p = qaPre(o.t);
              if (p && (v === 'a' || v === 'q') && ((pc.get(`${v}|${p}`) || 0) >= 2 || /:$/.test(p))) {
                Q.ansPre = Q.ansPre.filter(x => x !== p); Q.qPre = Q.qPre.filter(x => x !== p);
                (v === 'a' ? Q.ansPre : Q.qPre).push(p);
              }
            });
            saveLearned(L);
            UI.toast(`🧠 Aprendí ${U.plural(ch.length, 'corrección', 'correcciones')}. Lo voy a usar también con los próximos textos y PDF.`, 'ok');
            showExtract(mode, true);
          }
          inner(h('p.as-doc', `🧑‍🏫 Corregir a ${asName()} · ${st.name}`),
            h('p.small', 'Así leí cada renglón. Tocá el botón correcto en los que me equivoqué: ❓ pregunta, ✅ respuesta, 📌 el título que anuncia las respuestas (tipo «Respuestas:», «Soluciones») o ✖ otra cosa. Lo aprendo y lo uso con todos los textos y PDF que me pases.'),
            h('div.as-teach-list', secs),
            h('details.as-det', h('summary', '🧠 Lo que ya aprendí sobre respuestas'), learnedBox),
            h('div.as-foot', h('span.grow'),
              h('button.btn', { type: 'button', on: { click: () => showExtract(mode) } }, 'Cancelar'),
              h('button.btn.primary', { type: 'button', on: { click: apply } }, '✔ Aprender y volver a buscar')));
        }
        /** Antes de crear: «¿cuáles paso a Pendientes?» (así no mete todos). Cada trabajo ya viene analizado: preguntas y consignas. */
        /** Abre el PDF original en una página, para corroborar lo que leí. */
        function openSrcAt(page) {
          if (src.fileId && S.get('files', src.fileId)) return DX.files.open({ kind: 'file', id: src.fileId }, { page });
          if (st.bytes && isPdf) { const u = URL.createObjectURL(new Blob([st.bytes], { type: 'application/pdf' })); window.open(`${u}#page=${page || 1}`, '_blank', 'noopener'); setTimeout(() => URL.revokeObjectURL(u), 60000); }
        }
        function pageBtn(page, label) { return (isPdf && page ? h('button.as-pg', { type: 'button', title: `Abrir el PDF en la página ${page} para ver si lo leí bien`, on: { click: e => { e.preventDefault(); e.stopPropagation(); openSrcAt(page); } } }, label || `📄 pág. ${page}`) : null); }
        function itemList(s) { return h('ul.as-sum', s.items.slice(0, 60).map((x, k) => h('li', { class: (s.itemKinds || [])[k] === 'sub' ? 'as-sub' : (s.itemKinds || [])[k] === 'c' ? 'as-extra' : '' }, x, ' ', pageBtn((s.itemPages || [])[k], `p. ${(s.itemPages || [])[k]}`)))); }
        /** «❓ 3 preguntas · ＋ 1 consigna sin número» */
        function qLabel(s) { return [s.questions ? `❓ ${s.questions} ${s.questions === '1' ? 'pregunta' : 'preguntas'}` : '❓ sin preguntas numeradas', s.extras ? `＋ ${U.plural(s.extras, 'consigna sin número', 'consignas sin número')}` : null].filter(Boolean).join(' · '); }
        function autoBadge(s) { return (s.autoTitle ? h('span.as-auto', { title: 'El documento no tenía título para esta actividad: lo armé a partir de su contenido. Podés cambiarlo en «Revisar».' }, '✎ título automático') : null); }
        /** Todo en el formato «ACTIVIDAD 1: Título» + sus preguntas y consignas tal cual están en el documento. */
        const listText = secs => secs.map((s, k) => [`ACTIVIDAD ${k + 1}: ${s.title}${s.autoTitle ? ' (título generado automáticamente)' : ''}`, ...s.items.map((x, j) => ((s.itemKinds || [])[j] === 'sub' ? `   ${x}` : x))].join('\n')).join('\n\n');
        function listView(secs) {
          const pre = h('pre.as-listtext', listText(secs));
          const box = h('div.as-listbox', { hidden: true }, h('div.row', h('span.small', 'Preguntas y consignas copiadas tal cual del documento.'), h('span.grow'),
            h('button.btn.sm', { type: 'button', on: { click: async () => { try { await navigator.clipboard.writeText(pre.textContent); UI.toast('📋 Lista copiada.', 'ok'); } catch (e) { UI.toast('No pude copiar: seleccioná el texto y copialo a mano.', 'error'); } } } }, '📋 Copiar')), pre);
          const btn = h('button.btn.sm', { type: 'button', title: 'Ver todas las actividades con sus preguntas en formato lista', on: { click: () => { box.hidden = !box.hidden; btn.textContent = box.hidden ? '📝 Ver como lista' : '📝 Ocultar la lista'; } } }, '📝 Ver como lista');
          return h('div.as-listwrap', btn, box);
        }
        /** Todas las formas de leer este documento, en el orden en que las voy probando (la lista da la vuelta: se puede reintentar sin fin). */
        function readings() {
          const opts = altReadings(st.lines, st.numPages).map(a => ({ ...a }));
          if (isPdf && st.numPages > 1) [1, 2, 3, 4].filter(n => n < st.numPages).forEach(n => opts.push({ key: `pages${n}`, label: n === 1 ? 'cortando página por página' : `cortando cada ${n} páginas`, pages: n, r: { family: null, secs: sectionsByPages(st.lines, st.numPages, n, st.base), preamble: 0 } }));
          return opts;
        }
        const secSig = secs => secs.map(s => `${s.title}@${s.from}-${s.to}#${s.items.length}`).join('|');
        function showReading(pick, opts) {
          st.busy = false; st.tries = (st.tries || 0) + 1;
          if (pick.pages) { st.mode = 'pages'; st.every = pick.pages; } else st.mode = 'auto';
          if (pick.r.family) st.family = pick.r.family;
          st.secs = pick.r.secs.map(x => ({ ...x, include: true })); st.allSecs = st.secs.slice(); st.preamble = pick.r.preamble || 0; st.readKey = pick.key;
          st.alt = { label: pick.label, others: opts.filter(o => o !== pick) };
          markDuplicates();
          if (view.parentNode) view.parentNode.append(view);   // la tarjeta baja al final del chat
          if (st.secs.length >= 2) renderChoose(); else renderReview();
        }
        /** «🔄 Volver a analizar»: la próxima forma de leerlo (distinta de la actual si se puede). Sin límite de intentos. */
        function reanalyze(key) {
          if (!st.lines.length) { UI.toast('Este documento no tiene texto que pueda volver a leer.', 'error'); return; }
          if (src.range && !src.range.all && !st.preselect) st.preselect = new Set(src.range.list || Array.from({ length: src.range.to - src.range.from + 1 }, (_, i) => src.range.from + i));
          const opts = readings();
          if (!opts.length) { teach(); return; }
          let pick = key ? opts.find(o => o.key === key) : null;
          if (!pick) {
            const cur = secSig(st.allSecs || st.secs), i0 = opts.findIndex(o => o.key === st.readKey);
            for (let k = 1; k <= opts.length; k++) { const o = opts[((i0 < 0 ? -1 : i0) + k) % opts.length]; if (secSig(o.r.secs) !== cur || k === opts.length) { pick = o; break; } }
          }
          showReading(pick, opts);
        }
        /** «🧑‍🏫 Corregir a Vinny»: marcás qué es título y qué no, qué cuenta como pregunta y qué ignorar. Lo aprende para siempre. */
        function teach() {
          if (!st.lines.length) { UI.toast('Este documento no tiene texto para corregir.', 'error'); return; }
          const L = JSON.parse(JSON.stringify(learned()));
          const ls = cleanLines(st.lines);
          const sizes = ls.map(l => l.size).sort((a, b) => a - b), med = sizes[Math.floor(sizes.length / 2)] || 10;
          const lens = ls.map(l => l.text.length).sort((a, b) => a - b), medLen = lens[Math.floor(lens.length / 2)] || 60;
          const curTitles = st.secs.map(s => fold(s.title));
          const isCur = t => { const f = fold(t.trim()); return f.length > 2 && curTitles.some(c => c === f || (f.length > 6 && c.startsWith(f))); };
          // Renglones candidatos: los títulos que uso ahora + los que tienen cara de título
          const seen = new Map(), list = [];
          ls.forEach((l, i) => {
            const t = l.text.trim().replace(/\s+/g, ' ');
            if (t.length < 3 || t.length > 120 || isIndexLine(t)) return;
            const cur = isCur(t);
            if (!(cur || titleScore(ls, i, med, medLen) || HEAD_RE.some(re => re.test(t)) || l.size > med * 1.1 || isLearnedYes(t) || isLearnedNo(t) || (t.length < 70 && WORK_MARK_RE.test(t)))) return;
            const k = normL(t);
            if (seen.has(k)) { seen.get(k).times++; return; }
            const c = { t, page: l.page, cur, times: 1 }; seen.set(k, c); list.push(c);
          });
          const state = new Map();
          const rows = list.slice(0, 120).map(c => {
            const tog = (v, label) => h('button.btn.sm.as-tg', { type: 'button', on: { click: () => { state.set(c, state.get(c) === v ? null : v); paint(); } } }, label);
            const by = tog('yes', '✔ Es título'), bn = tog('no', '✖ No es título');
            const P = titlePattern(c.t);
            const row = h('div.as-teach-row',
              h('span.as-teach-t', h('b', c.t), h('small', [` · pág. ${c.page}`, c.times > 1 ? ` · se repite ${c.times} veces` : '', c.cur ? ' · ahora lo uso como título' : '', P.kind === 'pre' ? ` · vale para todos los «${c.t.split(/\s*\d/)[0].trim()} N»` : ''].join(''))),
              h('span.row', by, bn));
            c.paint = () => { const v = state.get(c); const eff = v || (c.cur ? 'yes' : null); by.classList.toggle('on', eff === 'yes'); bn.classList.toggle('on', eff === 'no'); row.classList.toggle('cur', eff === 'yes'); row.classList.toggle('no', eff === 'no'); };
            return row;
          });
          const paint = () => list.slice(0, 120).forEach(c => c.paint());
          const qkBox = (k, label) => { const cb = h('input', { type: 'checkbox', checked: !!L.qk[k], on: { change: () => { L.qk[k] = cb.checked; } } }); return h('label.as-opt.chk', cb, h('span', label)); };
          const ign = new Set();
          const itemsBox = h('div.as-teach-items', st.secs.slice(0, 60).map(s => h('details.as-det', h('summary', `${s.title} (${s.items.length})`),
            h('ul.as-sum', s.items.map(x => {
              const k = ignoreKey(x);
              const li = h('li');
              li.append(h('button.ibtn.sm', { type: 'button', title: 'Esto NO es una pregunta ni una consigna', on: { click: () => { if (ign.has(k)) ign.delete(k); else ign.add(k); li.classList.toggle('off', ign.has(k)); } } }, '✖'), ' ', x);
              return li;
            })))));
          const learnedBox = h('div.as-teach-learned');
          const drawLearned = () => {
            U.clear(learnedBox);
            const cur = learned();
            const all = [...cur.yes.map((P, i) => ({ txt: `✔ «${P.show || P.p}» es título${P.kind === 'pre' ? ' (y los demás con ese comienzo)' : ''}`, del: () => cur.yes.splice(i, 1) })),
              ...cur.no.map((P, i) => ({ txt: `✖ «${P.show || P.p}» no es título`, del: () => cur.no.splice(i, 1) })),
              ...cur.ignore.map((p, i) => ({ txt: `✖ «${p}…» no es pregunta`, del: () => cur.ignore.splice(i, 1) }))];
            if (!all.length) { learnedBox.append(h('p.small', 'Todavía no me enseñaste nada.')); return; }
            learnedBox.append(h('ul.as-sum', all.map(a => h('li', a.txt, ' ', h('button.ibtn.sm', { type: 'button', title: 'Olvidar esto', on: { click: () => { a.del(); saveLearned(cur); drawLearned(); } } }, '×')))),
              h('button.btn.sm', { type: 'button', on: { click: async () => { if (UI.confirm && !(await UI.confirm('¿Olvido todo lo que me enseñaste?', { okLabel: 'Sí, olvidar' }))) return; saveLearned(learnDefault()); Object.assign(L, learnDefault()); drawLearned(); UI.toast('Listo: volví a como venía de fábrica.', 'ok'); } } }, '🗑 Olvidar todo lo aprendido'));
          };
          drawLearned();
          function apply() {
            let n = 0;
            list.forEach(c => {
              const v = state.get(c); if (!v) return;   // también lo que ya usaba: así recuerdo el patrón («Eje N») para otros PDF
              const P = v === 'no' ? { kind: 'exact', p: normL(c.t), show: c.t.slice(0, 80) } : titlePattern(c.t);   // «no» siempre exacto (no borra los demás títulos parecidos)
              const rm = arr => arr.filter(x => !(x.kind === P.kind && x.p === P.p));
              L.yes = rm(L.yes); L.no = rm(L.no); (v === 'yes' ? L.yes : L.no).push(P); n++;
            });
            ign.forEach(k => { if (k.length > 3 && !L.ignore.includes(k)) { L.ignore.push(k); n++; } });
            const d0 = learned().qk; if (Object.keys(L.qk).some(k => L.qk[k] !== d0[k])) n++;
            saveLearned(L);
            const opts = readings();
            const r = buildSections(st.lines, st.numPages);
            const pick = { key: 'auto', label: 'con lo que me enseñaste', r: r.secs.length ? r : (opts[0] ? opts[0].r : r) };
            showReading(pick, opts.filter(o => o.key !== 'auto'));
            UI.toast(n ? `🧠 Aprendí ${U.plural(n, 'cosa nueva', 'cosas nuevas')}. Lo voy a usar también con los próximos PDF.` : 'Lo volví a leer.', 'ok');
          }
          inner(h('p.as-doc', `🧑‍🏫 Corregir a ${asName()} · ${st.name}`),
            h('p.small', 'Mostrame en qué me equivoqué. Lo que me enseñes lo guardo y lo uso con todos los PDF que me pases.'),
            h('h4.as-teach-h', '1. ¿Cuáles son los títulos de las actividades?'),
            h('p.small', 'Los verdes son los que uso ahora. Tocá «✔ Es título» en los que me faltaron y «✖ No es título» en los que tomé mal (encabezados, subtítulos, nombre de la escuela…).'),
            h('div.as-teach-list', rows.length ? rows : h('p.small', 'No encontré renglones con cara de título.')),
            h('h4.as-teach-h', '2. ¿Con qué empiezan las preguntas?'),
            h('div.as-opts', qkBox('num', '1)  1.  1-  (números)'), qkBox('let', 'a)  a.  (letras)'), qkBox('bul', '•  -  (viñetas)'), qkBox('q', 'renglones con ¿…? aunque no tengan número')),
            h('h4.as-teach-h', '3. ¿Algo que tomé como pregunta y no lo es?'),
            h('p.small', 'Tocá ✖ al lado de lo que no es una pregunta ni una consigna.'),
            itemsBox,
            h('details.as-det', h('summary', `🧠 Lo que ya aprendí (${learnCount()})`), learnedBox),
            h('div.as-foot', h('span.grow'),
              h('button.btn', { type: 'button', on: { click: () => (st.secs.length >= 2 ? renderChoose() : renderReview()) } }, 'Cancelar'),
              h('button.btn.primary', { type: 'button', on: { click: apply } }, '✔ Aprender y volver a leer')));
          paint();
        }
        // «te equivocaste» / «corregí»: si lo último fue buscar respuestas, corrijo eso; si no, los títulos y preguntas de los pendientes
        lastFlow = { reanalyze, teach: () => (st.qaMode ? teachQA() : teach()), name: st.name };
        /** 📚 Lo que aprendí de tus pendientes (y si alguna actividad no coincide con la cantidad de consignas que tenías). */
        function corpusNote() {
          const C = taskCorpus(); if (!C.tasksUsed) return null;
          const off = (st.secs || []).filter(s => s.knownCount != null && s.knownCount !== (s.items || []).length);
          return h('div.as-corpus',
            h('p.small', `📚 Aprendí de ${U.plural(C.tasksUsed, 'pendiente tuyo', 'pendientes tuyos')} (${U.plural(C.q.length, 'consigna', 'consignas')}${C.a.length ? `, ${U.plural(C.a.length, 'respuesta', 'respuestas')}` : ''}) para cortar bien las preguntas.`),
            ...off.map(s => h('p.small.as-corpus-warn', `⚠ «${s.title}»: en tu pendiente tenía ${U.plural(s.knownCount, 'consigna', 'consignas')} y acá encontré ${(s.items || []).length}. Revisala.`)));
        }        /** Botones para volver a leerlo (sin límite) y para corregirme. */
        function altBar() {
          if (!st.lines.length) return null;
          const teachBtn = h('button.btn.sm', { type: 'button', title: 'Enseñale qué es un título y qué es una pregunta: lo recuerda para los próximos PDF', on: { click: () => teach() } }, `🧑‍🏫 Corregir a ${asName()}`);
          const n = learnCount();
          if (!st.alt) return h('div.as-reread', h('div.row', h('button.btn.sm.yellow', { type: 'button', title: 'Si los trabajos quedaron mal separados: lo vuelvo a leer de otra forma (podés tocarlo las veces que quieras)', on: { click: () => reanalyze() } }, '🔄 Volver a analizar por las actividades'), teachBtn, h('span.small', '¿Lo separé mal?')),
            n ? h('p.small', `🧠 Estoy usando ${U.plural(n, 'cosa que me enseñaste', 'cosas que me enseñaste')}.`) : null, corpusNote());
          return h('div.as-reread',
            h('p.small', `🔄 Lectura n.º ${st.tries}: ${st.alt.label} → ${U.plural(st.secs.length, 'trabajo', 'trabajos')}.`),
            h('div.row', h('button.btn.sm.yellow', { type: 'button', title: 'Pruebo la próxima forma de leerlo (sin límite de intentos)', on: { click: () => reanalyze() } }, '🔄 Probar otra forma'), teachBtn),
            st.alt.others.length ? h('div.row', h('span.small', 'O elegí:'), ...st.alt.others.map(a => h('button.btn.sm', { type: 'button', on: { click: () => reanalyze(a.key) } }, `${a.label} (${a.r.secs.length})`))) : null,
            st.tries >= 2 ? h('p.small', `¿Ninguna sale bien? Tocá «🧑‍🏫 Corregir a ${asName()}» y mostrame qué es un título y qué es una pregunta: lo aprendo para la próxima.`) : null, corpusNote());
        }
        function renderChoose() {
          st.qaMode = null;
          const all = st.secs;
          all.forEach((s, k) => { s.pickNum = s.num != null && s.num !== '' ? Number(s.num) : k + 1; });
          const chosen = new Set();
          const totalQ = all.reduce((n, s) => n + (Number(s.questions) || 0), 0);
          const ask = h('input.inp', { type: 'text', placeholder: 'Ej.: 1 al 5, 8, 10', 'aria-label': 'Qué trabajos pasar a Pendientes' });
          const count = h('b');
          const go = h('button.btn.primary', { type: 'button', on: { click: () => finish(true) } });
          const review = h('button.btn', { type: 'button', on: { click: () => finish(false) } }, '✎ Revisar antes de crear');
          const rows = all.map(s => {
            const cb = h('input', { type: 'checkbox', on: { change: () => { if (cb.checked) chosen.add(s); else chosen.delete(s); sync(false); } } });
            s._cb = cb;
            return h('label.as-choose-row', { class: `as-choose-row${s.dup ? ' dup' : ''}` }, cb,
              h('span.as-idx', String(s.pickNum)),
              h('span.as-choose-t', h('b', s.title, ' ', autoBadge(s)),
                h('small', [qLabel(s), s.items.length ? `☑ ${U.plural(s.items.length, 'consigna', 'consignas')}` : null, s.due ? `📅 ${U.fmtDate(s.due)}` : null, s.from ? (s.from === s.to ? `pág. ${s.from}` : `págs. ${s.from}–${s.to}`) : null, s.dup ? '✓ ya está en Pendientes' : null].filter(Boolean).join(' · ')),
                h('span.row.as-choose-act', pageBtn(s.from, `📄 Ver en el PDF (pág. ${s.from})`), s.items.length ? h('details.as-det', { on: { click: e => e.stopPropagation() } }, h('summary', s.questions ? `Ver las ${s.questions} preguntas` : `Ver las ${s.items.length} consignas`), itemList(s)) : null)));
          });
          function sync(fromText) {
            if (!fromText) all.forEach(s => { s._cb.checked = chosen.has(s); });
            const n = chosen.size, q = [...chosen].reduce((a, s) => a + (Number(s.questions) || 0), 0);
            count.textContent = n ? `${U.plural(n, 'trabajo elegido', 'trabajos elegidos')}${q ? ` · ≈ ${q} preguntas` : ''}` : 'Todavía no elegiste ninguno';
            go.textContent = n ? `📋 Crear ${n === 1 ? 'el pendiente' : `${n} pendientes`}` : '📋 Crear pendientes';
            go.disabled = review.disabled = !n;
          }
          ask.addEventListener('input', () => {
            const v = fold(ask.value); const nums = new Set();
            for (const m of v.matchAll(/(\d{1,3})\s*(?:a|al|-|–|hasta(?:\s+el)?)\s*(?:la\s+|el\s+)?(\d{1,3})/g)) { const a = +m[1], b = +m[2]; for (let k = Math.min(a, b); k <= Math.max(a, b) && k - a < 200; k++) nums.add(k); }
            v.replace(/(\d{1,3})\s*(?:a|al|-|–|hasta(?:\s+el)?)\s*(?:la\s+|el\s+)?(\d{1,3})/g, ' ').replace(/\d{1,3}/g, d => { nums.add(+d); return ' '; });
            if (/\btod[oa]s\b/.test(v)) all.forEach(s => nums.add(s.pickNum));
            chosen.clear(); all.forEach(s => { if (nums.has(s.pickNum)) chosen.add(s); });
            sync(false);
          });
          ask.addEventListener('keydown', e => { if (e.key === 'Enter' && chosen.size) { e.preventDefault(); finish(true); } });
          if (st.preselect) all.forEach(s => { if (st.preselect.has(s.pickNum)) chosen.add(s); });
          function finish(now) {
            st.secs = all.filter(s => chosen.has(s));
            st.secs.forEach(s => { s.include = true; });
            if (now) createAll(); else renderReview();
          }
          const famPl = (st.family && st.family.id !== 'tit' && st.family.id !== 'work') ? st.family.label.toLowerCase() : 'trabajo';
          inner(h('p.as-doc', `📄 ${st.name}`),
            h('p', `Leí el documento y encontré ${U.plural(all.length, famPl === 'trabajo' ? 'trabajo' : famPl, famPl === 'trabajo' ? 'trabajos' : famPl === 'actividad' ? 'actividades' : famPl === 'trabajo práctico' ? 'trabajos prácticos' : `${famPl}s`)}${totalQ ? ` con unas ${totalQ} preguntas en total` : ''}. `, h('b', '¿Cuáles paso a Pendientes?')),
            h('p.small', 'Escribí los números o tildalos. Cada uno va a tener sus preguntas como lista para tildar, la cantidad de preguntas y el documento adjunto.'),
            altBar(),
            h('div.row.as-choose-ask', ask,
              h('button.btn.sm', { type: 'button', on: { click: () => { all.forEach(s => chosen.add(s)); ask.value = ''; sync(false); } } }, 'Todos'),
              h('button.btn.sm', { type: 'button', on: { click: () => { chosen.clear(); ask.value = ''; sync(false); } } }, 'Ninguno')),
            h('div.as-choose', rows), listView(all),
            h('div.as-foot', count, h('span.grow'), review, go), listenBtn());
          sync(false);
          setTimeout(() => ask.focus(), 50);
        }
        function markDuplicates() {
          for (const s of st.secs) {
            s.dup = S.all('tasks').some(t => t.title.trim().toLowerCase() === s.title.trim().toLowerCase() && (!st.catId || (t.tagIds || []).includes(st.catId)));
            if (s.dup) s.include = false;
          }
        }
        function listenBtn() { return [st.text.trim() && DX.dictadoxd ? h('button.btn.sm', { type: 'button', title: 'Pone este texto en DictadoXD para escucharlo', on: { click: () => { DX.dictadoxd.setText(st.text); UI.toast('🔊 El texto quedó en DictadoXD: tocá ▶ Reproducir.', 'ok'); } } }, '🔊 Escuchar en DictadoXD') : null,
          st.text.trim() && B ? h('button.btn.sm', { type: 'button', title: 'Ideas clave, resumen, coherencia y preguntas de repaso', on: { click: () => analyzeText(st.text, st.name) } }, '🧠 Analizar el texto') : null]; }

        function renderReview() {
          st.qaMode = null;
          const today = U.today();
          const noText = !st.lines.length;
          let summary;
          if (noText) summary = isPdf
            ? [h('p', h('b', 'Este PDF no tiene texto que se pueda leer'), ' (probablemente son fotos o un escaneo).'), h('p.small', 'Para leer texto dentro de imágenes haría falta reconocimiento de texto (OCR), que este escritorio no incluye. Igual puedo dividirlo por páginas: elegí cada cuántas páginas cortar y poné los títulos a mano.')]
            : [h('p', 'El documento está vacío o no pude sacarle texto.')];
          else if (st.mode === 'auto') summary = [h('p', 'Encontré ', h('b', U.plural(st.secs.length, 'trabajo', 'trabajos')), isPdf ? ` en ${U.plural(st.numPages, 'página', 'páginas')}` : '', (st.family.id === 'one' ? ': el pendiente lleva el título del trabajo y las preguntas son las numeradas 1), 2), 3)…' : st.family.id === 'work' ? ' (busqué los bloques de actividades y preguntas, y el título de arriba de cada uno).' : ` (busqué títulos tipo «${st.family.label}»).`)),
            st.preamble ? h('p.small', st.preamble === 1 ? 'La primera página (portada o introducción) no forma parte de ningún trabajo.' : `Las primeras ${st.preamble} páginas (portada o introducción) no forman parte de ningún trabajo.`) : null,
            h('p.small', 'Revisá títulos, fechas, preguntas y consignas. Destildá lo que no quieras crear.')];
          else if (st.mode === 'pages') summary = [h('p', 'No encontré títulos del tipo «Trabajo práctico 1», «TP 2» o «Actividad 3».'), h('p.small', 'Lo dividí por páginas: cambiá cada cuántas páginas cortar, ajustá los rangos o agregá los trabajos a mano.')];
          else summary = [h('p', 'No encontré títulos del tipo «Trabajo práctico 1», «TP 2» o «Actividad 3» en el texto.'), h('p.small', 'Podés crear un solo pendiente con todo el documento, o agregar los trabajos a mano.')];

          const cat = st.catId ? S.get('folders', st.catId) : null;
          const catBtn = h('button.btn.sm.as-cat', { type: 'button', style: { '--c': cat ? D.folderColor(cat) : '#cfdcbc' }, on: { click: e => {
            const r = e.currentTarget.getBoundingClientRect();
            C.categoryMenu(r.left, r.bottom + 4, cat, id => { st.catId = id; markDuplicates(); renderReview(); });
          } } }, cat ? `${cat.isSubject ? '📚' : '📁'} ${C.catLabel(cat)} ▾` : '⚠ Elegir materia ▾');
          const opts = h('div.as-opts', h('label.as-opt', h('span', '📚 Materia'), catBtn));
          if (isPdf) {
            const modeSel = h('select.inp.sm', { on: { change: () => { st.mode = modeSel.value; regen(); } } },
              st.family ? h('option', { value: 'auto', selected: st.mode === 'auto' }, `Por títulos («${st.family.label}»)`) : null,
              h('option', { value: 'pages', selected: st.mode === 'pages' }, 'Cada N páginas'));
            const every = h('input.inp.sm.as-num', { type: 'number', min: 1, max: st.numPages, value: st.every, hidden: st.mode !== 'pages', on: { change: () => { st.every = Math.max(1, Number(every.value) || 1); regen(); } } });
            const splitCb = h('input', { type: 'checkbox', checked: st.split, on: { change: () => { st.split = splitCb.checked; } } });
            opts.append(h('label.as-opt', h('span', '✂ Dividir'), modeSel, every, st.mode === 'pages' ? h('span.small', 'páginas') : null),
              h('label.as-opt.chk', splitCb, h('span', 'Crear además una copia del PDF por trabajo (si no, se vincula el PDF original en su página)')));
          }
          const list = h('div.as-list');
          st.secs.forEach((s, i) => list.append(secCard(s, i, today)));
          const past = st.secs.filter(s => s.include && s.due && s.due < today).length;
          const tools = h('div.row.as-tools',
            h('button.btn.sm', { type: 'button', on: { click: () => { st.secs.push(makeSection({ title: `Trabajo ${st.secs.length + 1}`, from: 1, to: 1, body: [], numPages: st.numPages || 1 })); renderReview(); } } }, '＋ Agregar un trabajo a mano'),
            !isPdf && !st.secs.length && st.text.trim() ? h('button.btn.sm.yellow', { type: 'button', on: { click: () => { const s = makeSection({ title: st.base, from: 1, to: 1, body: st.lines, numPages: 1 }); st.secs = [s]; renderReview(); } } }, '📋 Un solo pendiente con todo') : null,
            st.secs.length ? h('button.btn.sm', { type: 'button', on: { click: () => { const all = st.secs.every(s => s.include); st.secs.forEach(s => { s.include = !all; }); renderReview(); } } }, st.secs.every(s => s.include) ? 'Destildar todos' : 'Tildar todos') : null,
            past ? h('button.btn.sm.yellow', { type: 'button', on: { click: () => { st.secs.forEach(s => { if (s.due && s.due < today) s.include = false; }); renderReview(); } } }, `Destildar los que ya vencieron (${past})`) : null,
            listenBtn());
          const n = st.secs.filter(s => s.include).length;
          const createBtn = h('button.btn.primary.as-create', { type: 'button', disabled: !n, on: { click: () => createAll() } }, n ? `✨ Crear ${U.plural(n, 'pendiente', 'pendientes')}` : 'Tildá al menos un trabajo');
          const foot = h('div.as-foot', h('span.grow'), !st.catId ? h('span.small', 'Sin materia: quedarán en «Sin categoría»') : null, createBtn);
          inner(h('p.as-doc', `📄 ${st.name}`), ...summary, altBar(), opts, tools, list, st.secs.length ? foot : null);
          refreshCount = () => {
            const k = st.secs.filter(s => s.include).length;
            createBtn.disabled = !k; createBtn.textContent = k ? `✨ Crear ${U.plural(k, 'pendiente', 'pendientes')}` : 'Tildá al menos un trabajo';
          };
        }
        function regen() {
          if (st.mode === 'auto') { const a = st.readKey !== 'auto' ? altReadings(st.lines, st.numPages).find(x => x.key === st.readKey) : null; st.secs = a ? a.r.secs : buildSections(st.lines, st.numPages).secs; }
          else st.secs = sectionsByPages(st.lines, st.numPages, st.every, st.base);
          markDuplicates(); renderReview();
        }
        function secCard(s, i, today) {
          const upd = (k, v) => { s[k] = v; };
          const inc = h('input', { type: 'checkbox', checked: s.include, title: 'Crear este pendiente', on: { change: () => { s.include = inc.checked; el.classList.toggle('off', !s.include); refreshCount(); } } });
          const title = h('input.inp.as-title', { type: 'text', value: s.title, on: { input: () => { upd('title', title.value); s.autoTitle = false; const b = el.querySelector('.as-auto'); if (b) b.remove(); } } });
          const pg = k => { const x = h('input.inp.sm.as-num', { type: 'number', min: 1, max: st.numPages, value: s[k], on: { change: () => {
            let v = Math.round(Number(x.value) || 1); v = Math.max(1, Math.min(st.numPages || 1, v)); x.value = v; s[k] = v;
            if (s.from > s.to) { if (k === 'from') s.to = s.from; else s.from = s.to; renderReview(); }
          } } }); return x; };
          const dueNote = h('span.small');
          const dueText = () => (s.due ? (s.due < today ? '⚠ ya pasó' : U.countdown(s.due).text) : 'sin fecha');
          const due = h('input.inp.sm', { type: 'date', value: s.due, on: { change: () => { upd('due', due.value); dueNote.textContent = dueText(); } } });
          dueNote.textContent = dueText();
          const q = h('input.inp.sm.as-num', { type: 'number', min: 0, value: s.questions, placeholder: '—', on: { input: () => upd('questions', q.value) } });
          const itemsLabel = () => `☑ ${U.plural(s.items.length, 'consigna', 'consignas')}`;
          const sumEl = h('span', itemsLabel());
          const ta = h('textarea.inp.as-items', { rows: Math.min(10, Math.max(3, s.items.length + 1)), placeholder: 'Una consigna por línea', on: { input: () => { s.items = ta.value.split('\n').map(x => x.trim()).filter(Boolean); sumEl.textContent = itemsLabel(); } } });
          ta.value = s.items.join('\n');
          const details = h('details.as-det', h('summary', sumEl, h('small', ' · tocá para ver y editar')), ta, s.intro ? h('p.small.as-intro', s.intro) : null);
          const el = h('div.as-card', { class: `as-card${s.include ? '' : ' off'}` },
            h('div.as-card-h', inc, h('span.as-idx', String(i + 1)), title, autoBadge(s),
              h('button.ibtn.sm', { type: 'button', title: 'Quitar de la lista', on: { click: () => { st.secs.splice(i, 1); renderReview(); } } }, '×')),
            h('div.as-fields',
              isPdf ? h('label', h('span', '📄 Páginas'), pg('from'), h('span', '–'), pg('to')) : null,
              h('label', h('span', '📅 Entrega'), due, dueNote),
              h('label', h('span', '❓ Preguntas'), q)),
            s.dup ? h('p.as-warn', '⚠ Ya tenés un pendiente con este nombre', st.catId ? ' en esta materia' : '', ': lo destildé para no duplicarlo.') : null,
            details);
          return el;
        }

        async function createAll() {
          if (st.busy) return;
          const sel = st.secs.filter(s => s.include);
          if (!sel.length) return;
          if (isPdf) { const bad = sel.find(s => !(s.from >= 1 && s.to >= s.from && s.to <= st.numPages)); if (bad) { UI.toast(`Revisá las páginas de «${bad.title}».`, 'error'); return; } }
          st.busy = true;
          const label = h('span', 'Creando…'); const bar = h('div.as-progress', h('i'));
          inner(h('p.as-doc', `📄 ${st.name}`), h('p', label), bar);
          const step = (txt, p) => { label.textContent = txt; bar.firstChild.style.width = `${Math.round(p * 100)}%`; };
          try {
            const cat = st.catId ? S.get('folders', st.catId) : null;
            step('Preparando la carpeta…', 0.05);
            let folderId = null, originalRef = null;
            const orig = src.fileId ? S.get('files', src.fileId) : null;
            if (orig) originalRef = { kind: 'file', id: orig.id };
            if (isPdf && st.split) folderId = (await D.createFolder({ name: `Trabajos — ${st.base}`.slice(0, 80), parentId: cat ? cat.id : null })).id;
            const homeId = cat ? cat.id : null;   // el original va una sola vez a la carpeta de la materia
            if (!orig && src.file) {
              const same = S.all('files').find(x => x.name === src.file.name && (x.size == null || x.size === src.file.size));
              const rec = same || (await D.addFiles([src.file], homeId))[0];
              originalRef = { kind: 'file', id: rec.id }; src.fileId = rec.id; src.file = null;
            }
            if (!orig && !src.file) {   // texto pegado o Google Doc leído directo: se guarda como nota (no se pierde)
              if (src.noteId) originalRef = { kind: 'note', id: src.noteId };
              else {
                const n = D.newNote(homeId); n.title = st.base.slice(0, 80);
                n.html = (src.saveLink ? `<p><a href="${U.esc(src.saveLink)}">${U.esc(src.saveLink)}</a></p>` : '') + st.text.split('\n').map(l => `<p>${U.esc(l) || '<br>'}</p>`).join('');
                originalRef = { kind: 'note', id: (await D.saveNote(n)).id };
              }
            }
            let parts = null, splitError = null;
            if (isPdf && st.split) {
              step('Dividiendo el PDF…', 0.15);
              try {
                const bytes = await splitPdf(st.bytes, sel.map(s => [s.from, s.to]));
                const files = bytes.map((b, i) => new File([b], `${pad(i + 1)} - ${safeName(sel[i].title)}.pdf`, { type: 'application/pdf' }));
                parts = await D.addFiles(files, folderId);
              } catch (err) { console.error(err); splitError = err.message; }
            }
            const today = U.today(); const created = [];
            for (const [i, s] of sel.entries()) {
              step(`Creando «${s.title}»…`, 0.35 + 0.6 * (i / sel.length));
              const t = D.newTask();
              t.title = s.title.trim() || `Trabajo ${i + 1}`;
              t.description = [s.autoTitle ? 'ℹ Título generado automáticamente por Vinny (el documento no tenía un título para esta actividad).' : null, s.intro, isPdf ? `📄 Páginas ${s.from}–${s.to} de «${st.name}».` : `📄 De «${st.name}».`].filter(Boolean).join('\n\n');
              t.tagIds = cat ? C.withCategory([], cat.id) : [];
              t.questions = s.questions === '' || s.questions == null ? '' : String(Math.max(0, Math.round(Number(s.questions) || 0)));
              t.lists = s.items.length ? [{ id: U.uid('lst'), title: 'Consignas', items: s.items.map(text => ({ id: U.uid('itm'), text, done: false })) }] : [];
              t.attachments = parts ? [{ kind: 'file', id: parts[i].id }] : originalRef ? [isPdf && originalRef.kind === 'file' && s.from ? { ...originalRef, page: s.from } : originalRef] : [];
              if (src.saveLink) t.links = [{ id: U.uid('url'), url: src.saveLink, title: 'Documento de Google' }];
              if (U.isISODate(s.due)) {
                const n = U.diffDays(today, s.due);
                if (n >= 0) { t.startDate = today; t.duration = n; } else { t.startDate = s.due; t.duration = 0; }
                t.unit = 'days';
              } else t.duration = '';
              created.push(await D.saveTask(t));
            }
            step('¡Listo!', 1);
            renderDone({ created, cat, folderId: folderId || (orig && orig.folderId) || null, splitError, originalRef });
          } catch (err) {
            console.error(err); st.busy = false;
            inner(h('p.as-err', `⚠ No se pudo terminar: ${err.message}`), h('div.as-foot', h('button.btn', { type: 'button', on: { click: renderReview } }, '← Volver a la revisión')));
          }
        }
        function renderDone({ created, cat, folderId, splitError, originalRef }) {
          const withDue = created.filter(t => t.dueDate).length;
          const qs = created.reduce((a, t) => a + (D.taskQuestions(t) || 0), 0);
          const undo = h('button.btn', { type: 'button', title: 'Borra los pendientes que acabo de crear', on: { click: async () => {
            if (!await UI.confirm({ title: 'Deshacer', icon: '↶', danger: true, okLabel: 'Borrarlos', message: `¿Borrar los ${created.length} pendientes que acabo de crear?` })) return;
            for (const t of created) await D.deleteTask(t.id);
            undo.replaceWith(h('span.small', '↶ Pendientes borrados.'));
          } } }, '↶ Deshacer');
          inner(h('p.as-doc', `📄 ${st.name}`),
            h('p', h('b', `¡Listo! Creé ${U.plural(created.length, 'pendiente', 'pendientes')}`), src.range ? `, uno por cada ${((st.family || {}).label || 'trabajo').toLowerCase()}` : '', cat ? ` en «${C.catLabel(cat)}».` : ' (sin materia).'),
            src.range ? h('p.small', '☑ Cada uno tiene sus consignas como lista para tildar, la cantidad de preguntas y el PDF adjunto (en la descripción dice en qué páginas está).') : null,
            st.rangeNote ? h('p.small', `ℹ ${st.rangeNote}`) : null,
            st.rangeMissing && st.rangeMissing.length ? h('p.as-warn', `⚠ No encontré: ${st.rangeMissing.join(', ')}.`) : null,
            st.rangeDups && st.rangeDups.length ? h('p.as-warn', `Ya existían (no los dupliqué): ${st.rangeDups.join(', ')}.`) : null,
            h('ul.as-sum',
              h('li', withDue ? `${U.plural(withDue, 'tiene', 'tienen')} fecha de entrega y ${withDue === 1 ? 'aparece' : 'aparecen'} en el Calendario.` : 'Ninguno tenía fecha de entrega: podés ponérsela desde Pendientes.'),
              qs ? h('li', `≈ ${qs} preguntas en total.`) : null,
              isPdf ? (splitError ? h('li.as-err', `No pude dividir el PDF (${splitError}). Cada pendiente tiene adjunto el PDF completo.`) : h('li', st.split ? 'Cada uno tiene adjuntas solo sus páginas; las partes están en la carpeta.' : 'Cada uno está vinculado al PDF original (sin copias) y lo abre en su página.'))
                : h('li', 'Cada uno tiene adjunto el documento original.')),
            h('div.row',
              h('button.btn.primary', { type: 'button', on: { click: () => DX.wm.open('tasks', { subject: cat ? cat.id : 'all' }) } }, '📋 Ver en Pendientes'),
              (() => { const fid = folderId || (originalRef && originalRef.kind === 'file' && (S.get('files', originalRef.id) || {}).folderId) || null; return fid ? h('button.btn.blue', { type: 'button', on: { click: () => DX.wm.open('drive', { folderId: fid }) } }, '📁 Abrir la carpeta') : null; })(),
              undo, listenBtn()),
            st.lines.length && st.mode === 'auto' ? h('p.small', '¿Quedaron mal separados? Tocá ↶ Deshacer y después:') : null, st.mode === 'auto' ? altBar() : null,
            h('div.as-done-list', created.map(t => h('button.as-done-row', { type: 'button', on: { click: () => DX.wm.open('tasks', { taskId: t.id }) } },
              h('b', t.title), h('small', [t.dueDate ? `📅 ${U.fmtDate(t.dueDate)}` : 'sin fecha', (t.lists[0] ? ` · ☑ ${t.lists[0].items.length}` : ''), D.taskQuestions(t) != null ? ` · ❓ ${D.taskQuestions(t)}` : ''].join(''))))));
          const noDue = created.filter(t => !t.dueDate);
          if (noDue.length) askDues(noDue);
        }
      }

      /* ---------- Soltar documentos, notas o texto en cualquier parte de la ventana ---------- */
      DX.dnd.target(root, {
        accept: refs => (refs.length ? 'attach' : null),
        label: () => 'Soltá acá',
        files: true,
        drop: ({ refs, files }) => {
          if (files) { files.slice(0, 3).forEach(f => (pendingRange || !docKindOfFile(f) || docKindOfFile(f) === 'doc' ? fromFile(f) : fileChoice(f))); return; }
          (refs || []).slice(0, 4).forEach(r => (pendingRange && docKindOfRef(r) && docKindOfRef(r) !== 'note' ? fromRef(r) : refChoice(r)));
        },
      });
      /** «¿Qué hago con esto?» para algo soltado o elegido del panel. */
      function refChoice(ref) {
        const o = ref.kind === 'task' ? S.get('tasks', ref.id) : D.item(ref); if (!o) return;
        const name = ref.kind === 'task' ? o.title : D.itemName(ref);
        if (ref.kind === 'task') return bot(h('p', `📋 «${name}»`), actions(btn('📋 Abrir', () => DX.wm.open('tasks', { taskId: ref.id }), 'primary'), btn('✅ Marcar hecho', () => send(`marcá como hecho ${name}`)), btn('🗑 Borrar', () => fileAction(`borrá el pendiente ${name}`))));
        if (pendingRange && docKindOfRef(ref) && docKindOfRef(ref) !== 'note') return fromRef(ref);
        // Una nota con el horario de clases → días de clase de cada materia
        if (ref.kind === 'note') {
          const sch = parseSchedule(noteLines(o));
          if (sch.entries.length && (scheduleWaiting || sch.strong)) { me(`📝 ${name}`); if (scheduleWaiting) waitAnswer = null; return scheduleOffer(sch, `la nota «${name}»`); }
        }
        const k = docKindOfRef(ref);
        me(`📎 ${name}`);
        if (k && k !== 'doc') {
          return bot(h('p', `¿Qué hago con «${name}»?`), actions(
            btn('📋 Crear pendientes', () => fromRef(ref), 'primary'),
            btn('🧠 Analizar a fondo', () => analyzeRef(ref), 'blue'),
            btn('📌 Resumir', () => summarizeRef(ref)),
            DX.dictadoxd ? btn('🔊 Escuchar en DictadoXD', async () => { try { const { text } = await textOfRef(ref); DX.dictadoxd.setText(text); UI.toast('🔊 El texto quedó en DictadoXD.', 'ok'); } catch (err) { UI.toast(err.message, 'error'); } }) : null,
            btn('👀 Abrir', () => openRef(ref))),
            h('p.small', 'También podés escribirme qué hacer, por ejemplo «creá pendientes de la actividad 2 a la 5».'));
        }
        bot(h('p', `¿Qué hago con «${name}»?`), actions(
          btn(ref.kind === 'folder' ? '📂 Abrir' : '👀 Abrir', () => openRef(ref), 'primary'),
          ref.kind !== 'folder' && DX.linkToTasks ? btn('📎 Adjuntar a un pendiente', () => DX.linkToTasks([ref])) : null,
          DX.files.moveTo ? btn('📦 Mover a…', () => DX.files.moveTo([ref])) : null,
          ref.kind !== 'folder' ? btn('📍 Dónde está', () => DX.files.showLocation(ref)) : null,
          btn('🗑 Borrar', () => DX.files.remove([ref]), 'danger')));
      }
      function fileChoice(file) {
        me(`📎 ${file.name}`);
        bot(h('p', `¿Qué hago con «${file.name}»?`), actions(
          btn('📋 Crear pendientes', () => startFlow({ kind: docKindOfFile(file), name: file.name, file, getBytes: () => file.arrayBuffer(), catId: null }), 'primary'),
          btn('🧠 Analizar a fondo', () => analyzeFile(file, true), 'blue'),
          btn('📌 Resumir', async () => { try { const bytes = await file.arrayBuffer(); const k = docKindOfFile(file); const text = k === 'pdf' ? pdfToText((await readPdf(bytes)).lines) : k === 'docx' ? await readDocx(bytes) : new TextDecoder('utf-8').decode(bytes); setDoc(file.name, text); summaryCmd(''); } catch (err) { bot(h('p.as-err', `⚠ ${err.message}`)); } })));
      }
      // Texto seleccionado y arrastrado desde otra pestaña (por ejemplo, desde un Google Doc)
      const isTextDrag = e => !DX.dnd.current && e.dataTransfer && [...e.dataTransfer.types].includes('text/plain') && ![...e.dataTransfer.types].includes('Files');
      root.addEventListener('dragover', e => { if (!e.defaultPrevented && isTextDrag(e) && e.target !== input) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
      root.addEventListener('drop', e => {
        if (e.defaultPrevented || !isTextDrag(e) || e.target === input) return;
        e.preventDefault();
        const t = e.dataTransfer.getData('text/plain') || '';
        if (t.trim()) { if (t.trim().length > 280) { me(`📝 Texto arrastrado (${U.plural(t.length, 'carácter', 'caracteres')})`); try { handle(t); } catch (err) { console.error(err); fromText(t, 'Texto arrastrado'); } } else send(t); }
      });

      if (seedFromPeer()) { /* el otro chat ya estaba abierto: misma conversación */ }
      else if (restoreHist()) bot(h('p', '👋 ¡Hola de nuevo! Arriba quedó lo que hablamos.'), h('p.small', 'Con ↑ en el cuadro de texto recuperás tus últimas preguntas. «🧹 Limpiar» borra la conversación.')).classList.add('as-nosave');
      else greet();
      histReady = true;
      if (ctx.params.fileId) fromRef({ kind: 'file', id: ctx.params.fileId });
      if (ctx.params.text) send(ctx.params.text);
      if (ctx.params.offerEvent) offerTaskFor(ctx.params.offerEvent);
      if (ctx.params.care) setTimeout(() => toggleCare(true), 60);
      if (!pocket) {
        // Si desactivás Cuidados: se esconde el botón y se cierra el panel
        const offCare = S.on(ch => { if (!ch.has('settings:bunnyCareOn')) return; const b = head.querySelector('.as-care-btn'); if (b) b.hidden = !DX.bunnyCareOn(); if (!DX.bunnyCareOn()) toggleCare(false); });
        if (ctx.onClose && typeof offCare === 'function') ctx.onClose(offCare);
      }
      if (!pocket && !(DX.phone && DX.phone.on)) setTimeout(() => input.focus(), 60);   // en el celular el teclado se abre solo si tocás el cuadro
      return {
        root, input, send, offerTaskFor, scrollEnd: scroll, clearChat,
        /** El mismo chat se muestra en la ventana grande o en el chat chiquito del conejito */
        setPocket(on) {
          root.classList.toggle('pocket', !!on);
          input.placeholder = on ? 'Pedime algo rápido…' : 'Escribí un pedido… (Enter para enviar, Shift+Enter nueva línea)';
          if (on) { toggleCare(false); toggleFiles(false); }
        },
        hidePanels() { toggleCare(false); toggleFiles(false); },
        onMessage(p) { if (p.fileId) fromRef({ kind: 'file', id: p.fileId }); if (p.text) send(p.text); if (p.offerEvent) offerTaskFor(p.offerEvent); if (p.care) toggleCare(true); },
        onClose() { unsubFiles(); if (care) care.hide(); CHATS.delete(self); saveHist.flush && saveHist.flush(); },
        onPaste({ files }) {
          const f = (files || []).find(x => docKindOfFile(x));
          if (!f) return false;
          fromFile(f); return true;
        },
      };
  }
  DX.apps.register({
    id: 'assistant', title: 'Asistente', icon: DX.appIcons.assistant, accent: '#7cc35a', description: 'Pendientes desde PDF, eventos, archivos y resúmenes',
    size: { w: 900, h: 680 }, minSize: { w: 360, h: 360 },
    create(ctx) { return mountAssistant(ctx); },
  });

  /* =====================================================================
     5. BURBUJA FLOTANTE + CHAT DE BOLSILLO
     ===================================================================== */
  DX.assistFab = (() => {
    let fab = null, pane = null, tail = null, grip = null, api = null, hideTimer = 0, dragging = false, corner = 'tl', pocketBody = null;
    const POS_KEY = 'assistFabPos', SIZE_KEY = 'assistPocketSize';
    const DEF = { w: 300, h: 390 }, MIN = { w: 240, h: 260 };
    const deadNow = () => !!(DX.bunnyNeeds && DX.bunnyNeeds.isDead && DX.bunnyNeeds.isDead());   // 🪦 muerto: lápida, no camina ni habla
    const tbH = () => { const tb = document.getElementById('taskbar'); if (!tb || getComputedStyle(tb).display === 'none') return 0; const r = tb.getBoundingClientRect(); return r.top >= window.innerHeight / 2 ? Math.max(0, window.innerHeight - r.top) : 0; };
    let curX = 0, curY = 0;
    const fx = () => curX, fy = () => curY;   // posición destino (no la de la animación en curso)
    function build() {
      fab = h('button.dx-fab', { type: 'button', title: 'Vinny · tocame para un chat rápido, o arrastrame para moverme', 'aria-label': 'Abrir Vinny' }, h('span.dx-fab-ic', DX.bunnyHeadsetImg ? h('img.dx-fab-img', { src: DX.bunnyIdleImg || DX.bunnyHeadsetImg, alt: '', draggable: 'false' }) : h('span', { html: DX.appIcons.assistantBubble })));
      if (DX.bunnyWear) DX.bunnyWear.attach(fab.querySelector('img.dx-fab-img'));   // moñito / gorro elegido en Cuidados
      if (DX.bunnyDirt) DX.bunnyDirt.attach(fab.querySelector('img.dx-fab-img'));   // sucio: manchas, polvo y olor
      if (DX.bunnyHealth) DX.bunnyHealth.attach(fab.querySelector('img.dx-fab-img'));   // mojado, moquito… o la lápida
      // Cola del globito: el chat sale de Vinny como si hablara
      tail = h('div.dx-pocket-tail', { hidden: true, 'aria-hidden': 'true' });
      pane = h('div.dx-pocket', { hidden: true, role: 'dialog', 'aria-label': 'Chat rápido del asistente' });
      grip = h('div.dx-pocket-grip', { title: 'Arrastrá para cambiar el tamaño' });
      carrotBtn = h('button.dx-carrot-btn', { type: 'button', title: 'Clic: comprar comida y vestimenta · Arrastrá una zanahoria hasta Vinny para darle de comer', on: { click: e => DX.carrotShop(e.currentTarget, e) } });
      carrotBtn.addEventListener('pointerdown', carrotDrag);
      const bar = h('div.dx-pocket-h', h('span.dx-pocket-ic.as-bunny'), h('b.as-name', asName()), carrotBtn, h('span.grow'),
        h('button.ibtn.sm.dx-pocket-more', { type: 'button', title: 'Más opciones: vaciar chat, mostrar el pet, cada cuánto habla, sonidito', 'aria-label': 'Más opciones', on: { click: e => DX.bunnyMenu(e.currentTarget, () => api && api.clearChat()) } }, '⋯'),
        h('button.ibtn.sm', { type: 'button', title: 'Tamaño normal', on: { click: () => { S.setSetting(SIZE_KEY, null); placePane(); } } }, '↺'),
        h('button.ibtn.sm', { type: 'button', title: 'Abrir Vinny en grande', on: { click: () => { close(); DX.wm.open('assistant', {}); } } }, '⤢'),
        h('button.ibtn.sm', { type: 'button', title: 'Cerrar (Esc)', on: { click: () => close() } }, '×'));
      const body = h('div.dx-pocket-b');
      pane.append(bar, body, grip);
      // Arrastrar la burbuja del chat (desde su barra de arriba) mueve al conejito y al chat juntos
      bar.title = 'Arrastrá para mover a Vinny y su chat';
      bar.addEventListener('pointerdown', e => {
        if (e.button !== 0 || e.target.closest('button, input, a')) return;
        e.preventDefault();
        const sx = e.clientX, sy = e.clientY, ox = fx(), oy = fy(); let movedBar = false;
        try { bar.setPointerCapture(e.pointerId); } catch (err) { /* puntero sintético */ }
        const move = ev => {
          if (!movedBar && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return;
          if (!movedBar) { movedBar = true; pane.classList.add('moving'); fab.classList.add('dragging'); }
          place(ox + ev.clientX - sx, oy + ev.clientY - sy);
          placePane(); placeSay();
        };
        const up = () => {
          bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', up); bar.removeEventListener('pointercancel', up);
          if (!movedBar) return;
          pane.classList.remove('moving'); fab.classList.remove('dragging');
          snap(); S.setSetting(POS_KEY, { x: fx(), y: fy() }); placePane(); placeSay();
        };
        bar.addEventListener('pointermove', move); bar.addEventListener('pointerup', up); bar.addEventListener('pointercancel', up);
      });
      document.body.append(pane, tail, fab);
      const pos = S.setting(POS_KEY, null);
      if (pos && typeof pos.x === 'number') place(pos.x, pos.y);
      else place(window.innerWidth - (fab.offsetWidth || 74) - 18, window.innerHeight - tbH() - (fab.offsetHeight || 117) - 8);
      // Arrastrar la burbuja por la pantalla
      let drag = null, moved = false, flungAt = 0, refuseAt = 0;
      /* Sacudidas: si lo sacudís de un lado a otro se marea. Cada vez peor si seguís:
         «AY!!» → «😵‍💫...!!» → «ugh-BLUUERGGHGGH...!🤮». Si lo dejás tranquilo unos segundos, se le pasa. */
      const shake = { flips: [], dir: 0, seg: 0, time: 0, stage: 0, last: 0 };
      const SHAKE_LINES = ['AY!!', '😵‍💫...!!', 'ugh-BLUUERGGHGGH...!🤮'];
      fab.addEventListener('pointerdown', e => {
        if (e.button !== 0) return;
        reveal();
        drag = { dx: e.clientX - fx(), dy: e.clientY - fy(), sx: e.clientX, sy: e.clientY, lx: e.clientX, ly: e.clientY, lt: performance.now(), v: 0, flung: false }; moved = false;
        // Con el dedo: deslizar = caricia; para moverlo, mantenelo apretado un momento y después arrastrá
        if (e.pointerType === 'touch') { drag.touch = true; drag.armed = false; const d0 = drag; drag.armT = setTimeout(() => { if (drag === d0 && !d0.petMode) { d0.armed = true; fab.classList.add('grab-ready'); if (navigator.vibrate) try { navigator.vibrate(15); } catch (er) { /* sin vibración */ } } }, 380); }
        try { fab.setPointerCapture(e.pointerId); } catch (err) { /* puntero sintético */ }
      });
      fab.addEventListener('pointermove', e => {
        if (!drag) return;
        if (!moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 5) return;
        if (drag.touch && !drag.armed) { drag.petMode = true; clearTimeout(drag.armT); return; }   // deslizar el dedo: caricia (la maneja touchPet)
        if (!moved) { moved = true; dragging = true; fab.classList.add('dragging'); hideSay(); setPose(rest()); }
        place(e.clientX - drag.dx, e.clientY - drag.dy);
        if (!pane.hidden) placePane();
        placeSay();   // el globito lo acompaña mientras lo movés
        const now = performance.now(), dt = Math.max(1, now - drag.lt);
        const mx = e.clientX - drag.lx, my = e.clientY - drag.ly;
        drag.v = drag.v * 0.6 + (Math.hypot(mx, my) / dt) * 0.4;   // velocidad suavizada (px/ms)
        drag.lx = e.clientX; drag.ly = e.clientY; drag.lt = now;
        // Idas y vueltas: cambios de sentido después de un tramo de al menos 25 px
        const ax = Math.abs(mx) >= Math.abs(my) ? mx : my, d = Math.sign(ax);
        if (d) {
          if (shake.dir && d !== shake.dir) { if (shake.seg >= 25) shake.flips.push(now); shake.seg = 0; }
          shake.dir = d; shake.seg += Math.abs(ax);
        }
        shake.flips = shake.flips.filter(t => now - t < 1200);
        const shaking = shake.flips.length >= 4 && !deadNow();
        if (shaking) {
          if (now - shake.last > 2500) { shake.time = 0; shake.stage = 0; }   // se le había pasado
          shake.time += Math.min(dt, 100); shake.last = now;
          if (DX.bunnySound && shake.stage < 3) DX.bunnySound.sfx(shake.stage >= 2 ? 'dizzy' : 'shake');   // «wa-wo-wa» / mareado
          // Unos 4 segundos de sacudida entre una frase y la siguiente
          const want = shake.time > 8000 ? 3 : shake.time > 4000 ? 2 : 1;
          if (want > shake.stage) {
            shake.stage = want; lastSay = SHAKE_LINES[want - 1]; lastSpoke = Date.now(); say(SHAKE_LINES[want - 1], want === 3 ? 4500 : 3800);
            if (want >= 2) setDizzy(want === 3 ? 45000 : 20000);   // se marea: al soltarlo se mueve lento un rato
            if (want === 3) {
              // Vomitó: baja la limpieza y por 15 s no se pone tierno (gimotea; las caricias suman poco)
              upsetUntil = Date.now() + 15000;
              if (DX.bunnySound) DX.bunnySound.sfx('vomit');
              if (DX.bunnyNeeds) DX.bunnyNeeds.add('clean', -30);
              fab.classList.remove('puked'); void fab.offsetWidth; fab.classList.add('puked'); setTimeout(() => fab.classList.remove('puked'), 1600);
            }
          }
          return;
        }
        // Lo moviste rápido de un lado a otro (sin sacudirlo): se queja mientras lo llevás
        if (!drag.flung && drag.v > 2.2 && !shake.flips.length && now - shake.last > 1500 && Date.now() - flungAt > 4000) {
          drag.flung = true; flungAt = Date.now(); sayFrom(LINES.fling, 2200);
        }
      });
      const endDrag = () => {
        if (!drag) return;
        const wasPet = drag.petMode; clearTimeout(drag.armT); fab.classList.remove('grab-ready');
        drag = null;
        if (wasPet) return;
        if (moved) {
          dragging = false; fab.classList.remove('dragging');
          snap(); S.setSetting(POS_KEY, { x: fx(), y: fy() });
          placeSay();
          if (!pane.hidden) setTimeout(placePane, 260);
          scheduleHide();
        } else toggle();
      };
      fab.addEventListener('pointerup', endDrag);
      fab.addEventListener('pointercancel', endDrag);
      /* Caricias: pasar el mouse de un lado a otro por encima del conejito (sin hacer clic).
         Con 3 idas y vueltas en poco más de un segundo se pone feliz y le salen corazones. */
      const pet = { lastX: null, dir: 0, flips: [] };
      let petting = false, petTimer = 0, heartT = 0, petSaidAt = 0;
      let petPoseTimer = 0, petStart = 0, petSaidShort = false, petSaidLong = false;
      const stopPet = () => {
        petting = false; fab.classList.remove('petted');
        // Al dejar de acariciarlo: casi siempre silencio; a veces se queja
        const lasted = Date.now() - petStart;
        if (lasted > 1500 && Math.random() < 0.2 && Date.now() - petSaidAt > 8000) { petSaidAt = Date.now(); setTimeout(() => { if (!petting) sayFrom(LINES.petStop, 3200); }, 500); }
        // Se queda un ratito tapándose la cara de vergüenza y después vuelve a la normalidad
        clearTimeout(petPoseTimer); petPoseTimer = setTimeout(() => { if (!petting && pose === 'pet') setPose(rest()); }, 900);
      };
      fab.addEventListener('pointermove', e => {
        if (drag || e.pointerType === 'touch' || document.querySelector('.dx-carrot-ghost')) return;
        petMove(e);
      });
      /* Con el dedo: pasarlo por encima del conejito (empiece donde empiece el toque) cuenta como caricia.
         Cada tramo de ~35 px que el dedo recorre sobre él cuenta como una pasada. */
      let touchRun = 0;
      document.addEventListener('pointermove', e => {
        if (e.pointerType !== 'touch' || !fab || fab.hidden || (drag && drag.armed) || document.querySelector('.dx-carrot-ghost')) return;
        const r = fab.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) { pet.lastX = null; pet.lastY = null; return; }
        petMove(e, true);
      }, { passive: true });
      function petMove(e, touch) {
        const now = performance.now();
        if (touch) {
          if (pet.lastX != null) { touchRun += Math.hypot(e.clientX - pet.lastX, e.clientY - (pet.lastY ?? e.clientY)); if (touchRun >= 35) { touchRun = 0; pet.flips.push(now); } }
          pet.lastY = e.clientY;
        } else if (pet.lastX != null) {
          const dx = e.clientX - pet.lastX;
          if (Math.abs(dx) >= 2) { const d = Math.sign(dx); if (pet.dir && d !== pet.dir) pet.flips.push(now); pet.dir = d; }
        }
        pet.lastX = e.clientX;
        pet.flips = pet.flips.filter(t => now - t < 1300);
        // Durmiendo: acariciarlo lo calma. Tranquilo → corazones y «mmm~»; inquieto / temblando → quejidito sin corazones
        if (asleep()) {
          if (pet.flips.length < 3 || now - heartT < 300) return;
          heartT = now;
          const v = DX.bunnyNeeds ? DX.bunnyNeeds.get() : {};
          if (v.restless || v.crying) { if (DX.bunnySound) DX.bunnySound.sfx('whimper'); }
          else { heart(e.clientX, e.clientY); if (DX.bunnySound) DX.bunnySound.sfx('sleepcoo'); }
          if (DX.bunnyNeeds && now - (fab.loveT || 0) > 3000) { fab.loveT = now; DX.bunnyNeeds.add('love', 1); }
          return;
        }
        // Después de vomitar (15 s): se deja acariciar pero no se pone tierno, solo gimotea; le salen
        // corazones y la amistad sube muy poquito
        if (Date.now() < upsetUntil) {
          if (pet.flips.length >= 3) {
            if (now - heartT > 320) { heartT = now; heart(e.clientX, e.clientY); }
            if (DX.bunnySound) DX.bunnySound.sfx('whimper');
            if (DX.bunnyNeeds && now - (fab.loveT || 0) > 9000) { fab.loveT = now; DX.bunnyNeeds.add('love', 0.3); }
          }
          return;
        }
        if (!petting && pet.flips.length >= 3) {
          petting = true; fab.classList.add('petted'); clearTimeout(petPoseTimer);
          if (pose !== 'eating') setPose('pet');
          petStart = Date.now(); petSaidShort = false; petSaidLong = false;
        }
        if (petting) {
          // Respuestas cortas y no siempre: al ratito algo mínimo; si seguís un buen rato, algo más
          const t = Date.now() - petStart, free = Date.now() - petSaidAt > 15000;
          if (!petSaidShort && t > 900) { petSaidShort = true; if (free && Math.random() < 0.3) { petSaidAt = Date.now(); sayFrom(LINES.petShort, 2600); } }
          if (!petSaidLong && t > 4500) { petSaidLong = true; if (Date.now() - petSaidAt > 3000 && Math.random() < 0.5) { petSaidAt = Date.now(); sayFrom(LINES.petLong, 3000); } }
          clearTimeout(petTimer); petTimer = setTimeout(stopPet, 650);
          if (now - heartT > 200) { heartT = now; heart(e.clientX, e.clientY); }
          if (DX.bunnySound) DX.bunnySound.sfx('pet');   // «kyuu~» (de a ratitos mientras lo acariciás)
          if (DX.bunnyNeeds && now - (fab.loveT || 0) > 3000) { fab.loveT = now; DX.bunnyNeeds.add('love', 1); }   // las caricias suman amistad
        }
      }
      fab.addEventListener('pointerleave', () => { pet.lastX = null; pet.dir = 0; pet.flips = []; });
      /* Paseo libre: de a ratos camina solo hasta otro lugar de la pantalla (dando saltitos y
         mirando hacia donde va). No camina si lo estás tocando, acariciando, con el chat abierto,
         durmiendo, comiendo o leyendo. Clic derecho → «Quedarse quieto» / «Caminar libremente». */
      const WALK_KEY = 'assistWalk';
      let walkRaf = 0, walkT = 0, hovered = false;
      fab.addEventListener('pointerenter', () => { hovered = true; if (walkRaf) stopWalk(); });
      fab.addEventListener('pointerleave', () => { hovered = false; });
      const walkOn = () => S.setting(WALK_KEY, true) !== false;
      const mayWalk = () => walkOn() && !drag && !dragging && !hovered && !petting && pane.hidden && !document.hidden && !asleep() && !deadNow() && !document.body.classList.contains('bunny-care-open') &&
        pose === 'idle' && !document.querySelector('.dx-carrot-ghost') && !fab.classList.contains('wants-carrot');
      function stopWalk() {
        cancelAnimationFrame(walkRaf); walkRaf = 0;
        fab.classList.remove('walking');
        S.setSetting(POS_KEY, { x: fx(), y: fy() }); snap();
        walkLater();
      }
      function walkLater(ms) { clearTimeout(walkT); if (walkOn()) walkT = setTimeout(startWalk, ms != null ? ms : 6000 + Math.random() * 14000); }
      function startWalk() {
        if (!mayWalk()) { walkLater(4000); return; }
        const w = fab.offsetWidth, hh = fab.offsetHeight, maxX = window.innerWidth - w, maxY = window.innerHeight - tbH() - hh;
        // Destino al azar, no demasiado lejos (para que sea un paseíto, no una corrida)
        const ang = Math.random() * Math.PI * 2, dist = 120 + Math.random() * 280;
        const tx = Math.max(0, Math.min(maxX, fx() + Math.cos(ang) * dist)), ty = Math.max(0, Math.min(maxY, fy() + Math.sin(ang) * dist * 0.6));
        if (Math.hypot(tx - fx(), ty - fy()) < 40) { walkLater(3000); return; }
        fab.classList.add('walking');
        fab.classList.toggle('walk-r', tx > fx());   // el sprite mira a la izquierda: se espeja si va a la derecha
        let last = performance.now();
        const SPEED = Date.now() < dizzyUntil ? 16 : 55;   // px por segundo (mareado: despacito)
        const step = now => {
          if (!mayWalk()) { stopWalk(); return; }
          const dt = Math.min(0.05, (now - last) / 1000); last = now;
          const dx = tx - fx(), dy = ty - fy(), d = Math.hypot(dx, dy);
          if (d < 2) { place(tx, ty); placeSay(); stopWalk(); return; }
          const k = Math.min(1, SPEED * dt / d);
          curX += dx * k; curY += dy * k;
          Object.assign(fab.style, { left: `${curX}px`, top: `${curY}px`, right: 'auto', bottom: 'auto' });
          placeSay();
          walkRaf = requestAnimationFrame(step);
        };
        walkRaf = requestAnimationFrame(step);
      }
      S.on(ch => { if (ch.has(`settings:${WALK_KEY}`)) { if (walkOn()) walkLater(1500); else { clearTimeout(walkT); if (walkRaf) stopWalk(); } } });
      walkLater(8000);
      // Clic derecho: menú para que deje de moverse (o vuelva a pasear)
      let walkMenu = null;
      const closeWalkMenu = () => { if (walkMenu) { walkMenu.remove(); walkMenu = null; } };
      fab.addEventListener('contextmenu', e => {
        e.preventDefault(); closeWalkMenu();
        const on = walkOn();
        walkMenu = h('div.dx-fab-menu', { role: 'menu' },
          h('button', { type: 'button', role: 'menuitem', on: { click: () => { closeWalkMenu(); S.setSetting(WALK_KEY, !on); } } }, on ? '🛑  Quedarse quieto' : '🐾  Caminar libremente'));
        document.body.append(walkMenu);
        const r = walkMenu.getBoundingClientRect();
        Object.assign(walkMenu.style, { left: `${Math.min(e.clientX, window.innerWidth - r.width - 6)}px`, top: `${Math.min(e.clientY, window.innerHeight - r.height - 6)}px` });
        setTimeout(() => {
          const off = ev => { if (walkMenu && walkMenu.contains(ev.target)) return; closeWalkMenu(); document.removeEventListener('pointerdown', off, true); };
          document.addEventListener('pointerdown', off, true);
        });
      });
      // Se esconde a medias cuando nadie lo toca y sale al pasar el cursor
      fab.addEventListener('pointerenter', () => reveal());
      fab.addEventListener('pointerleave', () => scheduleHide());
      fab.addEventListener('focus', () => reveal());
      fab.addEventListener('blur', () => scheduleHide());
      fab.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
      pane.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
      // Cambiar el tamaño del chat desde la esquina libre
      grip.addEventListener('pointerdown', e => {
        if (e.button !== 0) return; e.preventDefault(); e.stopPropagation();
        const r = pane.getBoundingClientRect(), sx = e.clientX, sy = e.clientY;
        try { grip.setPointerCapture(e.pointerId); } catch (err) { /* puntero sintético */ }
        const move = ev => {
          const dx = ev.clientX - sx, dy = ev.clientY - sy;
          const maxW = window.innerWidth - 16, maxH = window.innerHeight - tbH() - 16;
          let w = corner[1] === 'l' ? r.width - dx : r.width + dx;
          let hh = corner[0] === 't' ? r.height - dy : r.height + dy;
          w = Math.max(MIN.w, Math.min(maxW, w)); hh = Math.max(MIN.h, Math.min(maxH, hh));
          const x = corner[1] === 'l' ? r.right - w : r.left, y = corner[0] === 't' ? r.bottom - hh : r.top;
          Object.assign(pane.style, { left: `${Math.max(8, x)}px`, top: `${Math.max(8, y)}px`, width: `${w}px`, height: `${hh}px` });
        };
        const up = () => { grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); S.setSetting(SIZE_KEY, { w: Math.round(pane.offsetWidth), h: Math.round(pane.offsetHeight) }); };
        grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up);
      });
      window.addEventListener('resize', () => { place(fx(), fy()); snap(); if (!pane.hidden) placePane(); });
      pocketBody = body;
      api = mountAssistant({ body, params: {} }, { pocket: true });
      // Zanahorias: contador en el chat y en el conejito; cuando ganás, Vinny festeja
      paintCarrots();
      S.on(ch => { if (ch.has('settings:carrots')) paintCarrots(); });
      // Durmiendo (desde Cuidados): Zzz, más oscurito y callado hasta que se despierta
      fab.append(h('span.dx-fab-zzz', { 'aria-hidden': 'true' }, h('span', 'z'), h('span', 'z'), h('span', 'Z')));
      const applySleep = () => { const z = asleep(); fab.classList.toggle('sleeping', z); fabBed(z); fab.classList.toggle('restless', z && !!DX.bunnyNeeds.get().restless); if (z) { hideSay(); if (pose !== 'idle' && pane.hidden) setPose(rest()); } };
      /* Durmiendo: también fuera de Cuidados se lo ve en su camita, tapado con la mantita
         (si se quedó sin energía y se durmió en el piso, sin cama). */
      function fabBed(z) {
        const inBed = z && !!DX.bunnyBedImg && !(DX.bunnyNeeds && DX.bunnyNeeds.get().floor);
        fab.classList.toggle('inbed', inBed);
        const ic = fab.querySelector('.dx-fab-ic'); if (!ic) return;
        let bedEl = ic.querySelector('.dx-fab-bed'), quiltEl = ic.querySelector('.dx-fab-quilt');
        if (inBed && !bedEl) {
          bedEl = h('img.dx-fab-bed', { src: DX.bunnyBedImg, alt: '', 'aria-hidden': 'true', draggable: 'false' });
          quiltEl = h('span.dx-fab-quilt', { 'aria-hidden': 'true' }, h('span.as-quilt-cloth'));
          ic.prepend(bedEl); ic.append(quiltEl);
        }
        if (bedEl) bedEl.hidden = !inBed;
        if (quiltEl) quiltEl.hidden = !inBed;
        // Que la cama no quede cortada contra el borde de la pantalla: se corre un poco hacia adentro
        ic.style.translate = '';
        if (inBed) requestAnimationFrame(() => {
          const r = bedEl.getBoundingClientRect(); let dx = 0;
          if (r.right > window.innerWidth - 4) dx = window.innerWidth - 4 - r.right;
          else if (r.left < 4) dx = 4 - r.left;
          if (dx) ic.style.translate = `${Math.round(dx)}px 0`;
        });
      }
      applySleep();
      S.on(ch => { if (ch.has('settings:bunnyNeeds')) applySleep(); });
      if (DX.carrots) DX.carrots.onWin(onProgress);
      watchIdle();
      chatterLater(90000); poseLater(2 * 60000);
      // Cambiaste la frecuencia de comentarios: el próximo se reprograma ya con la nueva
      S.on(ch => { if (ch.has('settings:assistChatFreq') || ch.has('settings:assistChatter')) { const L = DX.assistChatFreq.level(); chatterLater((L.min + Math.random() * (L.max - L.min)) * 60000 * 0.5); } });
      setTimeout(() => { snap(); scheduleHide(600); }, 50);
    }
    function place(x, y) {
      const w = fab.offsetWidth || 54, hh = fab.offsetHeight || 54;
      x = Math.round(Math.max(0, Math.min(window.innerWidth - w, x))); y = Math.round(Math.max(0, Math.min(window.innerHeight - tbH() - hh - pomoRoom(), y)));
      curX = x; curY = y;
      Object.assign(fab.style, { left: `${x}px`, top: `${y}px`, right: 'auto', bottom: 'auto' });
    }
    /** Lugar que hay que dejar abajo del conejito para la burbujita del Pomodoro (si está a la vista). */
    function pomoRoom() { try { return pomoEl && !pomoEl.hidden && pomoEl.dataset.free !== '1' ? pomoEl.offsetHeight + 4 : 0; } catch (err) { return 0; } }
    /** Borde de la pantalla más cercano: left, right, top o bottom (la barra de tareas cuenta como borde de abajo). */
    function edge() {
      const w = fab.offsetWidth, hh = fab.offsetHeight, x = fx(), y = fy();
      const d = { left: x, right: window.innerWidth - x - w, top: y, bottom: window.innerHeight - tbH() - y - hh };
      return Object.keys(d).sort((a, b) => d[a] - d[b])[0];
    }
    /** Ya no se pega a los bordes (es una mascota: se queda donde lo dejás). Solo anota cuál
        borde le queda más cerca, para abrir el chat hacia el lado con más lugar. */
    function snap() {
      if (!fab) return;
      fab.dataset.edge = edge();
    }
    /** Antes se escondía a medias contra el borde; ahora queda siempre a la vista. */
    function hideNow() { if (fab) fab.classList.remove('tucked'); }
    function scheduleHide(ms = 1400) { clearTimeout(hideTimer); hideTimer = setTimeout(hideNow, ms); }
    function reveal() { clearTimeout(hideTimer); if (fab) fab.classList.remove('tucked'); }
    function placePane() {
      const sz = S.setting(SIZE_KEY, null) || DEF;
      const maxW = window.innerWidth - 16, maxH = window.innerHeight - tbH() - 16;
      const W = Math.max(MIN.w, Math.min(maxW, sz.w)), H = Math.max(MIN.h, Math.min(maxH, sz.h));
      const bw = fab.offsetWidth, bh = fab.offsetHeight, bx = fx(), by = fy();
      const left = bx + bw / 2 > window.innerWidth / 2;          // burbuja a la derecha → chat hacia la izquierda
      const below = by + bh / 2 < (window.innerHeight - tbH()) / 2; // burbuja arriba → chat hacia abajo
      let x = left ? bx + bw - W : bx, y = below ? by + bh + 10 : by - H - 10;
      if (fab.dataset.edge === 'left') x = bx + bw + 10; else if (fab.dataset.edge === 'right') x = bx - W - 10;
      if (fab.dataset.edge === 'left' || fab.dataset.edge === 'right') y = below ? by : by + bh - H;
      else {
        // Pegado arriba o abajo: el globo sale al costado de la cabeza (como si hablara)
        const headY = by + bh * 0.32;
        x = left ? bx - W - 14 : bx + bw + 14;
        y = below ? headY - 40 : headY - H + 46;
      }
      x = Math.max(8, Math.min(window.innerWidth - W - 8, x)); y = Math.max(8, Math.min(window.innerHeight - tbH() - H - 8, y));
      Object.assign(pane.style, { left: `${x}px`, top: `${y}px`, width: `${W}px`, height: `${H}px` });
      // La manija de tamaño va en la esquina más lejos de la burbuja
      corner = (below ? 'b' : 't') + (left ? 'l' : 'r');
      if (fab.dataset.edge === 'left') corner = corner[0] + 'r'; else if (fab.dataset.edge === 'right') corner = corner[0] + 'l';
      grip.className = `dx-pocket-grip ${corner}`; pane.dataset.grip = corner;
      placeTail(x, y, W, H, bx, by, bw, bh);
    }
    /** La cola del globito apunta a la cabeza de Vinny desde el lado del chat que lo mira. */
    function placeTail(x, y, W, H, bx, by, bw, bh) {
      if (!tail) return;
      const hx = bx + bw / 2, hy = by + bh * 0.32, L = 24, B = 30;
      const clampV = v => Math.max(y + 22, Math.min(y + H - 22, v)), clampH = v => Math.max(x + 22, Math.min(x + W - 22, v));
      let side, s;
      if (x >= bx + bw - 4) { side = 'left'; s = { left: x - L + 2, top: clampV(hy) - B / 2, width: L, height: B }; }
      else if (x + W <= bx + 4) { side = 'right'; s = { left: x + W - 2, top: clampV(hy) - B / 2, width: L, height: B }; }
      else if (y >= by + bh - 4) { side = 'top'; s = { left: clampH(hx) - B / 2, top: y - L + 2, width: B, height: L }; }
      else { side = 'bottom'; s = { left: clampH(hx) - B / 2, top: y + H - 2, width: B, height: L }; }
      tail.dataset.side = side;
      Object.assign(tail.style, { left: `${Math.round(s.left)}px`, top: `${Math.round(s.top)}px`, width: `${s.width}px`, height: `${s.height}px` });
    }
    /* ---- Personalidad de Vinny: lo que dice en su globito ----
       Es un compañero de escritorio, no un chatbot: habla poco, con voseo, sin emojis, con humor
       (a veces irónico o de internet) y muchas veces elige no decir nada. Reglas:
       - comentarios ocasionales con intervalos variables y una pausa mínima entre globitos;
       - no repite una frase que dijo hace poco (memoria de las últimas);
       - el contexto manda: si está leyendo, habla de lo que lee; si no hacés nada, te lo hace notar;
       - varias reacciones tienen probabilidad: el silencio también es una respuesta. */
    let sayEl = null, sayTimer = 0, sayHide = 0, lastSay = '', lastSpoke = 0;
    // Frases textuales de la lista de personalidad (no inventar otras)
    const LINES = {
      // 1. Comentarios espontáneos / cuidado
      care: ['Dejá de encorvarte.', 'Enderezá la espalda, parecés un camaron.', 'Mirá un rato a un punto lejos de la pantalla. Descansá los ojos.',
        'Hace cuánto que no tomás agua?', '¿Seguís vivo ahí?', 'poff: hago tarea', 'nececito un descancito...', 'Dame comidaaaaaaaa',
        'Una zanahoria. No pido tanto.', 'Se me bajo la presion Agh! .......¿alguien que tenga una zanahoria?', 'No sé cómo hacés para estar tantas horas sentado.'],
      // 2. Inactividad: comentarios generales
      idle: ['lock in, bro.', 'bro forgot he has responsibilities.', 'y vas a hacer algo o que?', 'me when no estoy haciendo absolutamente nada.',
        'this lazy ass bih...', '¿Seguimos estudiando o ya nos jubilamos?', 'La productividad abandonó el chat.', 'Hola? ¿Hay alguien?',
        'Yo esperando que hagas algo.', 'El trabajo práctico no se va a completar por ósmosis.', 'Cinco minutos más y te considero un mueble.'],
      // 2. Inactividad: mientras lee
      reading: ['...', 'como amo el old man yaoi..', 'ya casi termino y vos?', 'Shhh, estoy leyendo!', 'que me miras?',
        'me when im performative final boss', 'yo aca leyendo literatura feminista (mido 1.80)'],
      // 6. Al ponerse a leer
      readStart: ['voy a repasar un rato...'],
      // 3. Cuando lo acariciás (cortas al principio, las demás si seguís un rato)
      petShort: ['hmph...', 'Mmm.', 'teehew!'],
      petLong: ['Ahhh, sí... justo ahí!', 'No pares', 'WASH MY BELLY', 'CLEAN MY BELLY'],
      // 4. Cuando dejás de acariciarlo (y muchas veces: silencio)
      petStop: ['¿Quién te dijo que pararas?', '¿Ya está?', '.. Must have been the wind.', 'Qué rápido te aburrís.', 'No dije que terminaras.'],
      // 5. Cuando gana zanahorias (por terminar un trabajo)
      carrotsTask: ['Trabajo terminado. Ganaste {N} monedas. Creo que ya sabés qué comprar...', 'Bien. {N} monedas. Despues de todo lo que trabaje deberia recibir mi parte tambien, no?',
        'Una recompensa para vos. Una zanahoria para mí. Negocios!', 'Terminaste el trabajo. ¿Y mi parte?', 'Mirá qué bien! ..Ahora comprame una zanahoria.',
        '{N} monedas! dámelas que yo te las voy a guardar muy bien, jej'],
      // 5. Cuando gana monedas por estudiar: las mismas, sin las que hablan de «trabajo»
      carrotsStudy: ['Bien. {N} monedas. Despues de todo lo que trabaje deberia recibir mi parte tambien, no?', 'Una recompensa para vos. Una zanahoria para mí. Negocios!',
        'Mirá qué bien! ..Ahora comprame una zanahoria.', '{N} monedas! dámelas que yo te las voy a guardar muy bien, jej'],
      // 7. Al terminar una consigna
      item: ['Mirá quién está siendo productivo.', 'Ah, pero sí trabajabas.', 'No estuvo tan mal, ¿viste?', 'Estamos cocinando🔥', 'bro locked in.',
        'No voy a mentir, me sorprendiste.', '¿Ves? No era tan terrible.', 'El milagro ocurrió.', 'Esto merece una zanahoria. Digo, para mí.'],
      // 8. Cuando tiene muchas consignas pendientes
      itemMany: ['Una menos. Todavía quedan {N}.', 'Vamos reduciendo esa lista.', 'Quedan {N}. No parece tan imposible ahora.', 'Estamos recuperando terreno.', 'Una por una. No hay otra.'],
      // Cuando lo movés rápido de un lado a otro
      fling: ['Opaa', 'ay!', 'Cuidado con mis orejas!'],
      // Molesto después de vomitar: esquiva las caricias
      upset: ['hump.', 'basta.', 'no, ahora no quiero!'],
      // 9. Cuando termina todas las consignas de una materia
      subjectDone: ['¡Listo! No te quedan consignas pendientes de {Materia}.', '{Materia} quedó al día. Nada mal.', 'Por fin podemos dejar {Materia} tranquila.',
        'Una materia menos de la que preocuparse.'],
    };
    const RECENT_MS = 40 * 60000;          // no repetir una frase dentro de este rato
    const recent = new Map();              // frase → cuándo la dijo
    /** Elige una frase del grupo evitando las dichas hace poco y completa {N}, {Materia}, {zanahorias}. */
    function pickLine(pool, vars = {}) {
      const now = Date.now();
      for (const [k, t] of recent) if (now - t > RECENT_MS) recent.delete(k);
      const fresh = pool.filter(l => !recent.has(l));
      const list = fresh.length ? fresh : pool.filter(l => l !== lastSay);
      const raw = (list.length ? list : pool)[Math.floor(Math.random() * (list.length || pool.length))];
      recent.set(raw, now);
      const n = vars.N != null ? vars.N : '';
      return raw.replace(/\{N\}/g, n).replace(/\{Materia\}/g, vars.Materia || 'esa materia').replace(/\{zanahorias\}/g, n === 1 ? 'zanahoria' : 'zanahorias');
    }
    /** Dice una frase del grupo en el globito. */
    function sayFrom(pool, ms, vars) { const line = pickLine(pool, vars); lastSay = line; lastSpoke = Date.now(); say(line, ms); return line; }
    /** ¿Puede comentar algo por su cuenta ahora? (no interrumpe ni habla encima de nada) */
    function canChat() {
      return fab && !fab.hidden && !dragging && pane.hidden && !document.hidden && !deadNow() && S.setting('assistChatter', true) !== false &&
        !document.querySelector('.dlg-back') && !document.body.classList.contains('bunny-care-open') && pose !== 'eating' && !(sayEl && !sayEl.hidden) && !asleep();
    }
    function chatterLine() {
      if (pose === 'reading') return pickLine(LINES.reading);
      return pickLine(LINES.care);
    }
    /* ---- Progreso: zanahorias, consignas y materias al día (con probabilidad: no siempre comenta) ---- */
    function pendingItems(list) { let n = 0; for (const t of list) if (!t.done) for (const l of t.lists || []) for (const it of l.items || []) if (!it.done) n++; return n; }
    function onProgress({ won, tasks, study, items, taskIds = [] }) {
      if (!fab || !pane.hidden || pose === 'eating' || asleep()) return;
      const all = S.all('tasks');
      const show = (pool, vars, ms = 5000) => setTimeout(() => { if (pane.hidden && pose !== 'eating') sayFrom(pool, ms, vars); }, 700);
      // Con 1 sola zanahoria no usa las frases que dicen «N zanahorias»
      if (study) { if (Math.random() < 0.7) show(won === 1 ? LINES.carrotsStudy.filter(l => !l.includes('{N}')) : LINES.carrotsStudy, { N: won }); return; }
      if (DX.bunnyNeeds && DX.bunnyNeeds.get().dead) return;
      if (tasks) { if (Math.random() < 0.85) show(LINES.carrotsTask, { N: won }); return; }
      if (!items) return;
      // ¿Quedó al día alguna materia? (todas sus consignas terminadas)
      const C = DX.taskCats;
      if (C) {
        for (const id of taskIds) {
          const t = S.get('tasks', id), f = t && C.categoryOf(t);
          if (!f) continue;
          const same = all.filter(x => { const g = C.categoryOf(x); return g && g.id === f.id; });
          if (same.length && !pendingItems(same)) { if (Math.random() < 0.8) show(LINES.subjectDone, { Materia: f.name }); return; }
        }
      }
      const left = pendingItems(all);
      if (left >= 6 && Math.random() < 0.5) { show(LINES.itemMany, { N: left }); return; }
      if (Math.random() < 0.45) show(LINES.item);
    }
    /* ---- Inactividad: si no tocás nada por un rato (y el dictado no está leyendo), te lo hace notar ---- */
    let lastActive = Date.now(), idleSaidAt = 0, idleAfter = (3 + Math.random() * 3) * 60000;
    function watchIdle() {
      const bump = () => { lastActive = Date.now(); };
      ['pointerdown', 'keydown', 'wheel', 'pointermove'].forEach(ev => document.addEventListener(ev, bump, { passive: true, capture: true }));
      setInterval(() => {
        const now = Date.now(), quiet = now - lastActive;
        const pomo = S.setting('pomo.state', null), studying = !!(pomo && pomo.running);    // está estudiando con el Pomodoro
        // ¿Tiene un pendiente abierto a la vista? Si no, cuenta como «no estar haciendo nada» aunque use la compu
        if (studying || taskInView() || !hasPending()) noTaskSince = now;
        const noTask = now - noTaskSince >= noTaskAfter;
        if ((quiet < idleAfter && !noTask) || now - idleSaidAt < 6 * 60000 || !canChat()) return;
        if (window.speechSynthesis && speechSynthesis.speaking) return;                       // el dictado está leyendo
        if (studying) return;
        if (now - lastSpoke < 90000) return;
        idleSaidAt = now; idleAfter = (3 + Math.random() * 4) * 60000;
        if (noTask) { noTaskSince = now; noTaskAfter = (4 + Math.random() * 4) * 60000; }
        sayFrom(pose === 'reading' ? LINES.reading : LINES.idle, 6000);
      }, 30000);
    }
    /* ---- Sin pendiente abierto: si pasa un rato sin que tengas un pendiente a la vista, también te lo hace notar ---- */
    let noTaskSince = Date.now(), noTaskAfter = (4 + Math.random() * 4) * 60000;
    function taskInView() {
      return [...document.querySelectorAll('.t-editor')].some(el => el.isConnected && el.getClientRects().length && !el.closest('[hidden]'));
    }
    function hasPending() { try { return S.all('tasks').some(t => !t.done); } catch (e) { return false; } }
    /* ---- Poses: a veces Vinny se sienta a leer un libro mientras no lo usás ----
       Cuando abrís el chat (o lo arrastrás) se vuelve a parar con los auriculares para atenderte. */
    const asleep = () => !!(DX.bunnyNeeds && DX.bunnyNeeds.get().sleeping);
    // (deadNow está declarado más arriba)
    let upsetUntil = 0;   // molesto después de vomitar (se le pasa con el tiempo... o con una zanahoria)
    /* Mareado (de tanto sacudirlo): se tambalea con 💫 y camina / se acomoda despacito por un rato */
    let dizzyUntil = 0, dizzyT = 0;
    function setDizzy(ms) {
      dizzyUntil = Math.max(dizzyUntil, Date.now() + ms);
      if (fab) fab.classList.add('dizzy');
      clearTimeout(dizzyT); dizzyT = setTimeout(() => { if (fab) fab.classList.remove('dizzy'); }, dizzyUntil - Date.now());
    }
    /* Durmiendo ronca bajito (cada ~4–5 s), si se lo ve (el conejito flotante o Cuidados abierto) */
    setInterval(() => {
      if (!fab || !DX.bunnySound || document.hidden || !asleep()) return;
      const v = DX.bunnyNeeds ? DX.bunnyNeeds.get() : {};
      if (v.restless || v.crying) return;   // inquieto o llorando: no ronca
      if (fab.hidden && !document.body.classList.contains('bunny-care-open')) return;
      if (Math.random() < 0.85) DX.bunnySound.sfx('snore');
    }, 4500);
    let pose = DX.bunnyIdleImg ? 'idle' : 'headset', poseTimer = 0, carrotBtn = null, badge = null, eatTimer = 0;
    function paintCarrots() {
      const n = DX.carrots ? DX.carrots.count() : 0;
      if (carrotBtn) { carrotBtn.textContent = `🥕 ${n}`; carrotBtn.classList.toggle('empty', !n); carrotBtn.title = n ? 'Clic: comprar comida y vestimenta · Arrastrá una zanahoria hasta Vinny para darle de comer' : 'No tenés zanahorias: hacé clic para comprar con monedas 🪙'; }
      if (badge) { badge.textContent = n ? `🥕${n > 99 ? '99+' : n}` : ''; badge.hidden = !n; }
    }
    /** Corazoncito que sube desde donde lo acariciás. */
    function heart(x, y) {
      const c = h('i.dx-heart', { 'aria-hidden': 'true' }, '💗');
      Object.assign(c.style, { left: `${x + (Math.random() - 0.5) * 30}px`, top: `${y - 10}px`, fontSize: `${13 + Math.random() * 9}px` });
      c.style.setProperty('--dx', `${(Math.random() - 0.5) * 40}px`); c.style.setProperty('--rot', `${(Math.random() - 0.5) * 50}deg`);
      document.body.append(c);
      setTimeout(() => c.remove(), 1300);
    }
    /** Migajas naranjas que saltan alrededor de la cara mientras come (3 tandas, una por mordisco). */
    function crumbs(atEl) {
      const r = (atEl && atEl.isConnected ? atEl : fab).getBoundingClientRect();
      const cx = r.left + r.width * 0.5, cy = r.top + r.height * 0.42;   // más o menos la boca
      for (let bite = 0; bite < 3; bite++) setTimeout(() => {
        for (let i = 0; i < 9; i++) {
          const a = Math.random() * Math.PI * 2, d = 22 + Math.random() * 30, s = 3 + Math.random() * 5;
          const c = h('i.dx-crumb', { 'aria-hidden': 'true' });
          Object.assign(c.style, { left: `${cx + (Math.random() - 0.5) * 18}px`, top: `${cy + (Math.random() - 0.5) * 10}px`, width: `${s}px`, height: `${s * (0.7 + Math.random() * 0.5)}px`,
            background: ['#ff9a2e', '#f57c1f', '#ffb25c', '#e8691a', '#7cc35a'][i % 9 === 8 ? 4 : Math.floor(Math.random() * 4)] });
          c.style.setProperty('--dx', `${Math.cos(a) * d}px`); c.style.setProperty('--dy', `${Math.sin(a) * d * 0.6 + 18}px`); c.style.setProperty('--rot', `${Math.random() * 360}deg`);
          document.body.append(c);
          setTimeout(() => c.remove(), 950);
        }
      }, bite * 650);
    }
    /** Sonidito genérico de "crunch" sintetizado (ruido filtrado), sin archivos externos. */
    let actx = null;
    function crunch() {
      if (S.setting('assistSound', true) === false) return;
      try {
        const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
        actx = actx || new AC(); if (actx.state === 'suspended') actx.resume();
        const sr = actx.sampleRate;
        for (let bite = 0; bite < 3; bite++) for (let k = 0; k < 3; k++) {
          const t0 = actx.currentTime + bite * 0.65 + k * 0.055 + Math.random() * 0.02, len = 0.05 + Math.random() * 0.04;
          const buf = actx.createBuffer(1, Math.ceil(sr * len), sr), ch = buf.getChannelData(0);
          for (let i = 0; i < ch.length; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / ch.length, 2.5);
          const src = actx.createBufferSource(); src.buffer = buf;
          const bp = actx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1800 + Math.random() * 1800; bp.Q.value = 0.9;
          const g = actx.createGain(); g.gain.value = 0.32 - k * 0.07;
          src.connect(bp); bp.connect(g); g.connect(actx.destination); src.start(t0);
        }
      } catch (err) { /* sin audio: no pasa nada */ }
    }
    /** Agarrar una zanahoria del botón 🥕 del chat y soltarla sobre Vinny para dársela. */
    /** src: botón de donde sale la zanahoria (el del chat rápido o el de la app Vinny).
        alt: otro lugar donde soltarla (la carita de la app), por si el conejito flotante está oculto. */
    function carrotDrag(e, src, alt) {
      src = src || carrotBtn;
      if (!fab) { build(); fab.hidden = !S.setting('assistFab', true); }
      if (e.button !== 0 || !src || src.disabled) return;
      delete src.dataset.dragged;
      if (!DX.carrots || !DX.carrots.count()) return;   // sin zanahorias: el clic abre la tiendita
      e.preventDefault();
      const sx = e.clientX, sy = e.clientY;
      let ghost = null, over = false, px = sx, py = sy;
      const hit = (el, x, y) => { if (!el || el.hidden || !el.isConnected) return false; const r = el.getBoundingClientRect(); return r.width > 0 && x >= r.left - 14 && x <= r.right + 14 && y >= r.top - 14 && y <= r.bottom + 14; };
      const alts = [].concat(alt || []).filter(Boolean);
      const altAt = (x, y) => alts.find(a => hit(a, x, y)) || null;
      const onBunny = (x, y) => hit(fab, x, y) || !!altAt(x, y);
      /* Emoción: cuanto más tiempo tenés la zanahoria cerca, más se agita (más amplio, más
         rápido y un poquito más descontrolado). Si la alejás, se va calmando. */
      const img = fab.querySelector('img.dx-fab-img');
      const calm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
      let level = 0, phase = 0, last = performance.now(), raf = 0, jx = 0, jy = 0, jr = 0;
      const NEAR = 220, RAMP = 9, WAIT = 4;   // WAIT: segundos con la zanahoria enfrente antes de temblar
      let held = 0;   // px de "cerca" y segundos hasta la emoción máxima
      const tick = now => {
        const dt = Math.min(0.05, (now - last) / 1000); last = now;
        const r = fab.getBoundingClientRect();
        const dist = Math.hypot(px - (r.left + r.width / 2), py - (r.top + r.height / 2));
        const near = Math.max(0, 1 - dist / NEAR);                 // 0 lejos … 1 encima
        // Primero la mira 5 segundos; recién ahí empieza a temblar de la emoción
        if (near > 0) held += dt; else held = Math.max(0, held - dt * 2);
        if (near > 0 && held >= WAIT) level = Math.min(1, level + dt * (0.35 + near) / RAMP);
        else if (near <= 0) level = Math.max(0, level - dt * 0.8);
        const L = (calm ? 0.6 : 1) * level * level * (3 - 2 * level);       // arranca suave y después se dispara
        // Temblor durito: saltos secos de posición (sin rebote ni balanceo), cada vez
        // más seguidos y un poco más amplios; de vez en cuando un sacudón más fuerte.
        phase += dt;
        const every = 0.075 - L * 0.06;                              // de ~13 a ~65 sacudidas por segundo
        if (phase >= every) {
          phase = 0;
          const a = 0.4 + L * 4.6, kick = Math.random() < L * L * 0.2 ? 2 : 1;   // al final, desesperado: sacudones
          jx = (Math.random() * 2 - 1) * a * kick; jy = (Math.random() * 2 - 1) * a * 0.6 * kick; jr = (Math.random() * 2 - 1) * (0.3 + L * 3) * kick;
        }
        const x = jx, y = jy, rot = jr, sc = 1 + L * 0.05 + (over ? 0.04 : 0);
        if (img) img.style.transform = level > 0.003 || over ? `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) rotate(${rot.toFixed(2)}deg) scale(${sc.toFixed(3)})` : '';
        fab.dataset.excite = L > 0.66 ? '3' : L > 0.33 ? '2' : L > 0.05 ? '1' : '0';
        raf = requestAnimationFrame(tick);
      };
      const stopExcite = () => { cancelAnimationFrame(raf); if (img) img.style.transform = ''; delete fab.dataset.excite; };
      const move = ev => {
        px = ev.clientX; py = ev.clientY;
        if (!ghost) {
          if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return;
          ghost = h('div.dx-carrot-ghost', { 'aria-hidden': 'true' }, '🥕'); src.dataset.dragged = '1';
          document.body.append(ghost); reveal(); clearTimeout(hideTimer);
          fab.classList.add('wants-carrot');
          if (pose !== 'eating') setPose(rest());
          last = performance.now(); raf = requestAnimationFrame(tick);
        }
        ghost.style.left = `${ev.clientX}px`; ghost.style.top = `${ev.clientY}px`;
        const o = onBunny(ev.clientX, ev.clientY);
        if (o !== over) { over = o; fab.classList.toggle('carrot-over', o); ghost.classList.toggle('over', o); }
      };
      const up = ev => {
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
        fab.classList.remove('wants-carrot', 'carrot-over'); stopExcite();
        if (!ghost) return;
        if (ev.type === 'pointerup' && onBunny(ev.clientX, ev.clientY)) { ghost.remove(); feed(hit(fab, ev.clientX, ev.clientY) ? null : altAt(ev.clientX, ev.clientY)); return; }
        // Soltada lejos: vuelve al botón
        const r = src.getBoundingClientRect();
        ghost.classList.add('back'); ghost.style.left = `${r.left + 14}px`; ghost.style.top = `${r.top + r.height / 2}px`;
        setTimeout(() => ghost.remove(), 260);
        scheduleHide();
      };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    }
    /** Darle de comer: gasta una zanahoria y Vinny se la come (imagen comiendo unos segundos). */
    async function feed(atEl) {
      if (!fab) build();
      if (!DX.carrots || !(await DX.carrots.spend())) return false;
      if (atEl && typeof atEl.dxFriendEat === 'function') { atEl.dxFriendEat(); return true; }   // se la diste a otro pet
      upsetUntil = 0;   // soborno aceptado: con una zanahoria se le pasa el enojo
      if (atEl && typeof atEl.dxEat === 'function') atEl.dxEat();   // el conejito de Cuidados pone cara de comiendo
      if (DX.bunnyNeeds) DX.bunnyNeeds.add('food', 25).then(() => DX.bunnyNeeds.add('love', 5)).then(() => DX.bunnyNeeds.add('energy', 8));   // le llena la panza, suma amistad y le da energía
      clearTimeout(eatTimer); setPose('eating');
      setTimeout(() => { crumbs(atEl); crunch(); }, 180);
      // Mientras come no dice nada: el crunch habla por él
      eatTimer = setTimeout(() => { if (pose === 'eating') setPose(rest()); }, 6000);
      return true;
    }
    /** Pose "de descanso": con el chat abierto se pone los auriculares para atenderte; si no, tranquilo sin auriculares. */
    function rest() { return pane && !pane.hidden ? 'headset' : DX.bunnyIdleImg ? 'idle' : 'headset'; }
    function setPose(p) {
      if (p === 'idle' && !DX.bunnyIdleImg) p = 'headset';
      if (p === 'pet' && !DX.bunnyPetImg) return;
      if (!fab || p === pose || (p === 'reading' && !DX.bunnyReadingImg) || (p === 'eating' && !DX.bunnyEatingImg)) return;
      pose = p;
      const im = fab.querySelector('img.dx-fab-img'); if (!im) return;
      fab.classList.add('pose-swap');
      setTimeout(() => {
        im.src = p === 'reading' ? DX.bunnyReadingImg : p === 'eating' ? DX.bunnyEatingImg : p === 'idle' ? DX.bunnyIdleImg : p === 'pet' ? DX.bunnyPetImg : DX.bunnyHeadsetImg;
        fab.dataset.pose = p;
        fab.classList.remove('pose-swap');
      }, 160);
    }
    function poseLater(ms) { clearTimeout(poseTimer); poseTimer = setTimeout(poseTick, ms != null ? ms : (3 + Math.random() * 4) * 60000); }
    function poseTick() {
      if (!fab || fab.hidden || dragging || !pane.hidden || asleep()) { poseLater(60000); return; }
      if (pose === 'eating' || pose === 'pet') { poseLater(30000); return; }
      if (pose === 'reading') { setPose(rest()); poseLater(); return; }
      if (Math.random() < 0.55) {
        setPose('reading');
        if (Math.random() < 0.5 && canChat() && Date.now() - lastSpoke > 60000) setTimeout(() => { if (pose === 'reading' && canChat()) sayFrom(LINES.readStart, 4000); }, 500);
        poseLater((1.5 + Math.random() * 2.5) * 60000);   // lee entre 1½ y 4 minutos
      } else if (Math.random() < 0.4 && S.setting('assistChatter', true) && !document.hidden) { actCute(); poseLater(); }
      else poseLater();
    }
    /** Momento random: avisa que se va a poner tierno y se tapa la cara (sprite de vergüenza) unos segundos. */
    let cuteTimer = 0;
    function actCute(fromChat) {
      if (!fab) build();
      if (!DX.bunnyPetImg || pose === 'eating' || asleep() || (!fromChat && !pane.hidden)) return false;
      clearTimeout(cuteTimer);
      reveal(); clearTimeout(hideTimer);
      if (!fromChat) say('im gonna act super cute... !!', 2600);   // desde el chat lo dice en el chat
      cuteTimer = setTimeout(() => {
        if (pose === 'eating' || (!fromChat && !pane.hidden)) return;
        setPose('pet'); fab.classList.add('petted');
        cuteTimer = setTimeout(() => {
          fab.classList.remove('petted');
          if (pose === 'pet') setPose(rest());
          scheduleHide(1500);
        }, 3500 + Math.random() * 1500);
      }, 1800);
    }
    // Intervalos variables según la frecuencia elegida (normal: 5 a 12 min) y a veces elige no decir nada
    function chatterLater(ms) { const L = DX.assistChatFreq.level(); clearTimeout(sayTimer); sayTimer = setTimeout(chatter, ms != null ? ms : (L.min + Math.random() * (L.max - L.min)) * 60000); }
    function chatter() {
      chatterLater();
      const L = DX.assistChatFreq.level();
      if (!canChat() || Date.now() - lastSpoke < L.gap * 60000 || Math.random() < L.skip) return;
      const line = chatterLine(); lastSay = line; lastSpoke = Date.now(); say(line);
    }
    /** Muestra un globito chiquito al lado de la cabeza del conejito por unos segundos. */
    function say(text, ms = 7000) {
      if (!sayEl) {
        sayEl = h('button.dx-fab-say', { type: 'button', title: 'Tocá para hablar con Vinny', on: { click: () => { hideSay(); open(); } } });
        document.body.append(sayEl);
      }
      reveal();
      if (DX.bunnySound) DX.bunnySound.play();
      sayEl.textContent = text; sayEl.hidden = false; sayEl.classList.remove('on');
      placeSay();
      void sayEl.offsetWidth; sayEl.classList.add('on');   // forzar el dibujo para que arranque la animación
      clearTimeout(sayHide); sayHide = setTimeout(() => { hideSay(); scheduleHide(); }, ms);
    }
    /** Ubica el globito al lado de la cabeza (también mientras lo arrastrás, para que lo siga). */
    function placeSay() {
      if (pomoEl && !pomoEl.hidden) pomoPlace();   // la burbujita del Pomodoro también lo sigue
      if (!sayEl || sayEl.hidden || !fab) return;
      const bw = fab.offsetWidth, bh = fab.offsetHeight, bx = fx(), by = fy();
      const onRight = bx + bw / 2 > window.innerWidth / 2;
      const r = sayEl.getBoundingClientRect();
      let x = onRight ? bx - r.width + 6 : bx + bw - 6, y = by + bh * 0.12 - r.height;
      if (fab.dataset.edge === 'top') y = by + bh * 0.45;
      // Con la burbujita del Pomodoro a la vista, el comentario sale arriba de ella (no la tapa)
      if (pomoEl && !pomoEl.hidden) { const pr = pomoEl.getBoundingClientRect(); if (y + r.height > pr.top - 6 && y < pr.bottom) y = pr.top - r.height - 8; }
      x = Math.max(6, Math.min(window.innerWidth - r.width - 6, x)); y = Math.max(6, y);
      sayEl.dataset.side = onRight ? 'right' : 'left';
      Object.assign(sayEl.style, { left: `${Math.round(x)}px`, top: `${Math.round(y)}px` });
    }
    function hideSay() { if (!sayEl) return; sayEl.classList.remove('on'); setTimeout(() => { if (sayEl && !sayEl.classList.contains('on')) sayEl.hidden = true; }, 250); }

    function open() { if (!fab) build(); if (asleep()) DX.bunnyNeeds.wake(); hideSay(); if (pose !== 'eating') setPose('headset'); poseLater(); reveal(); placePane(); pane.hidden = false; tail.hidden = false; fab.classList.add('open'); if (api && api.scrollEnd) api.scrollEnd(); if (!(DX.phone && DX.phone.on)) setTimeout(() => api.input.focus(), 40); }
    function close() { if (!pane) return; pane.hidden = true; tail.hidden = true; fab.classList.remove('open'); if (pose === 'headset') setPose('idle'); scheduleHide(); }
    function toggle() { if (pane && !pane.hidden) close(); else open(); }
    function sync() {
      const on = S.setting('assistFab', true);
      if (on && !fab) build();
      if (fab) fab.hidden = !on;
      if (!on) close();
    }
    /* ---------- Pomodoro en la burbujita: Vinny lleva la cuenta ----------
       Mientras corre el Pomodoro, al lado del conejito aparece una burbujita con el tiempo y los botones
       (pausa / descanso / terminar). Cada 20 min de estudio comenta cómo venís: «¡Ya van 40 minutos! Terminaste 3 consignas». */
    let pomoEl = null, pomoHidden = false, pomoSess = null, pomoLastPhase = null, pomoIdleAt = 0;
    const POMO_EVERY = 20;   // minutos de estudio entre comentarios
    const mmss = ms => { const s = Math.ceil(Math.max(0, ms) / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
    const doneItemIds = () => { const out = new Set(); for (const t of S.all('tasks')) for (const l of t.lists || []) for (const it of l.items || []) if (it.done) out.add(`${t.id}|${it.id}`); return out; };
    function pomoActive() { const P = DX.pomodoro; if (!P || !P.state) return false; const s = P.state; return !!(s.running || (s.sessionStart && s.phase === 'focus')); }
    function pomoBuild() {
      const b = (cls, title, fn, txt) => h(`button.dx-pomo-b${cls}`, { type: 'button', title, on: { click: e => { e.stopPropagation(); fn(); } } }, txt);
      // Chiquita: [🍅] 24:13 [⏸][☕][⏹][×] y abajo, en letra chica, el pendiente
      pomoEl = h('div.dx-pomo-bub', { hidden: true, role: 'timer', 'aria-live': 'off', title: 'Pomodoro · arrastrala para mover a Vinny' },
        h('div.dx-pomo-top',
          h('span.dx-pomo-ph'),
          h('b.dx-pomo-time', { title: 'Abrir el Pomodoro', on: { click: () => { if (performance.now() - (pomoEl.dxJustDragged || 0) < 300) return; if (DX.study) DX.study.open('pomodoro'); } } }),
          h('span.dx-pomo-btns',
            b('.pp', 'Pausar / seguir', () => DX.pomodoro.toggle(), ''),
            b('.br', '', async () => { const P = DX.pomodoro; const toBreak = P.state.phase === 'focus'; await P.setPhase(toBreak ? 'short' : 'focus'); P.start(); say(toBreak ? 'Descanso ☕ Estirate y tomá agua.' : '¡A seguir! 🍅', 3500); }, ''),
            b('.st', 'Terminar el Pomodoro', async () => { const P = DX.pomodoro; P.pause(); await P.reset(); if (P.state.phase !== 'focus') await P.setPhase('focus'); pomoEnd(true); }, '⏹'),
            b('.x', 'Ocultar la burbujita (el Pomodoro sigue)', () => { pomoHidden = true; pomoPaint(); }, '×'))),
        h('small.dx-pomo-task'));
      pomoEl.addEventListener('pointerdown', pomoDrag);
      pomoEl.addEventListener('dblclick', e => { if (e.target.closest('button')) return; S.setSetting(POMO_POS, null); pomoPlace(); });
      document.body.append(pomoEl);
    }
    const POMO_POS = 'pomoBubPos';   // dónde la dejaste (si la moviste): { x, y } en fracciones de la pantalla
    const fabShown = () => { if (!fab || fab.hidden || !fab.offsetWidth) return false; const f = fab.getBoundingClientRect(), W = window.innerWidth; return f.left > -f.width * 0.3 && f.right < W + f.width * 0.3 && f.top < window.innerHeight && f.bottom > 0 && getComputedStyle(fab).opacity !== '0'; };
    function pomoPlace() {
      if (!pomoEl || pomoEl.hidden) return;
      const r = pomoEl.getBoundingClientRect(), W = window.innerWidth, H = window.innerHeight - tbH();
      const clampXY = (x, y) => [Math.max(4, Math.min(W - r.width - 4, x)), Math.max(4, Math.min(H - r.height - 2, y))];
      let x, y;
      if (fabShown()) {   // 🐰 abajo del conejito, como una burbujita colgando de él
        delete pomoEl.dataset.free; pomoEl.dataset.side = 'below';
        if (fy() + fab.offsetHeight + r.height + 2 > H) place(fx(), fy());   // no entra abajo: el conejito sube un poquito
        const bw = fab.offsetWidth, bx = fx(), by = fy();
        [x, y] = clampXY(bx + bw / 2 - r.width / 2, by + fab.offsetHeight + 2);
        pomoEl.style.setProperty('--tip', `${Math.round(Math.max(10, Math.min(r.width - 10, bx + bw / 2 - x)))}px`);
      } else {   // sin conejito a la vista: donde la dejaste, o abajo a la derecha
        const saved = S.setting(POMO_POS, null);
        if (saved && typeof saved.x === 'number') [x, y] = clampXY(saved.x * W, saved.y * H); else [x, y] = clampXY(W - r.width - 16, H - r.height - 16);
        pomoEl.dataset.free = '1'; pomoEl.dataset.side = 'free';
      }
      Object.assign(pomoEl.style, { left: `${Math.round(x)}px`, top: `${Math.round(y)}px` });
    }    /** ✋ La burbujita se puede arrastrar a cualquier lado (aunque el asistente no esté a la vista). Doble clic: vuelve al lado del conejito. */
    function pomoDrag(e) {
      if (e.button !== 0 || e.target.closest('button')) return;
      if (fabShown()) {   // ✋ arrastrar la burbujita mueve a Vinny (y ella va colgada abajo)
        e.preventDefault();
        const sx = e.clientX, sy = e.clientY, ox = fx(), oy = fy(); let mv = false;
        const move = ev => {
          if (!mv && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return;
          if (!mv) { mv = true; pomoEl.classList.add('dragging'); fab.classList.add('dragging'); }
          ev.preventDefault();
          place(ox + ev.clientX - sx, oy + ev.clientY - sy);
          if (pane && !pane.hidden) placePane();
          placeSay();
        };
        const up = () => {
          window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
          if (!mv) return;
          pomoEl.classList.remove('dragging'); fab.classList.remove('dragging'); pomoEl.dxJustDragged = performance.now();
          snap(); S.setSetting(POS_KEY, { x: fx(), y: fy() }); if (pane && !pane.hidden) placePane(); placeSay();
        };
        window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
        return;
      }
      const r0 = pomoEl.getBoundingClientRect(), ox = e.clientX - r0.left, oy = e.clientY - r0.top, sx = e.clientX, sy = e.clientY;
      let moved = false;
      const move = ev => {
        if (!moved && Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) < 5) return;
        if (!moved) { moved = true; pomoEl.classList.add('dragging'); }
        ev.preventDefault();
        const W = window.innerWidth, H = window.innerHeight - tbH(), r = pomoEl.getBoundingClientRect();
        const x = Math.max(6, Math.min(W - r.width - 6, ev.clientX - ox)), y = Math.max(6, Math.min(H - r.height - 4, ev.clientY - oy));
        Object.assign(pomoEl.style, { left: `${Math.round(x)}px`, top: `${Math.round(y)}px` });
      };
      const up = () => {
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
        if (!moved) return;
        pomoEl.classList.remove('dragging'); pomoEl.dxJustDragged = performance.now();
        const W = window.innerWidth, H = window.innerHeight - tbH(), r = pomoEl.getBoundingClientRect();
        S.setSetting(POMO_POS, { x: r.left / W, y: r.top / H }); pomoPlace();
      };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    }    /** Terminó (o se cortó) la sesión de estudio: un resumen cortito. */
    function pomoEnd(manual) {
      if (pomoSess && pomoSess.focusMs >= 5 * 60000) {
        const min = Math.round(pomoSess.focusMs / 60000), n = [...doneItemIds()].filter(k => !pomoSess.done0.has(k)).length;
        say(`¡Buen trabajo! Estudiaste ${min} min${n ? ` y terminaste ${n} ${n === 1 ? 'consigna' : 'consignas'}` : ''} 🥕`, 6500);
      } else if (manual) say('Listo, paré el Pomodoro.', 3000);
      pomoSess = null; pomoHidden = false; pomoPaint();
    }
    function pomoPaint() {
      const P = DX.pomodoro;
      if (!P || !P.state) return;
      const on = pomoActive();   // (se ve aunque el asistente esté oculto)
      const s = P.state, now = Date.now();
      // Sesión de estudio (sigue entre bloques; se corta si queda parado más de 15 min)
      if (on) {
        pomoIdleAt = 0;
        if (!pomoSess) pomoSess = { focusMs: 0, last: now, said: 0, done0: doneItemIds() };
        if (s.running && s.phase === 'focus') pomoSess.focusMs += Math.min(2000, now - pomoSess.last);
        pomoSess.last = now;
        // Cambio de bloque: avisa
        if (pomoLastPhase && pomoLastPhase !== s.phase && s.running) say(s.phase === 'focus' ? '¡Terminó el descanso! A seguir 🍅' : `¡Bloque terminado! ${s.phase === 'long' ? 'Descanso largo' : 'Descansá unos minutos'} ☕`, 5000);
        pomoLastPhase = s.phase;
        // Cada 20 minutos de estudio: cuánto llevás y cuántas consignas terminaste en ese tiempo
        const mins = Math.floor(pomoSess.focusMs / 60000);
        if (mins >= POMO_EVERY && Math.floor(mins / POMO_EVERY) > pomoSess.said) {
          pomoSess.said = Math.floor(mins / POMO_EVERY);
          const n = [...doneItemIds()].filter(k => !pomoSess.done0.has(k)).length, tot = pomoSess.said * POMO_EVERY;
          const t = s.taskId && S.get('tasks', s.taskId);
          const line = n ? `¡Ya van ${tot} minutos! Terminaste ${n} ${n === 1 ? 'consigna' : 'consignas'} 💪` : pick([`¡Ya van ${tot} minutos de estudio! Todavía no tildaste consignas${t ? ` de «${t.title.slice(0, 30)}»` : ''}, ¿cómo venís?`, `¡${tot} minutos estudiando! Acordate de tildar las consignas que vas terminando ✔`]);
          if (pane.hidden) say(line, 7000);
        }
      } else if (pomoSess) {
        if (!pomoIdleAt) pomoIdleAt = now;
        else if (now - pomoIdleAt > 15 * 60000) pomoEnd(false);
      }
      if (!on || pomoHidden) { if (pomoEl) pomoEl.hidden = true; if (!on) pomoHidden = false; return; }
      if (!pomoEl) pomoBuild();
      const ph = (P.PH && P.PH[s.phase]) || { ic: '🍅', label: s.phase };
      pomoEl.hidden = false;
      pomoEl.dataset.phase = s.phase; pomoEl.classList.toggle('paused', !s.running);
      const phEl = pomoEl.querySelector('.dx-pomo-ph'); phEl.textContent = ph.ic || (s.phase === 'focus' ? '🍅' : '☕'); phEl.title = s.phase === 'focus' ? 'Estudiando' : ph.label || 'Descanso';
      pomoEl.querySelector('.dx-pomo-time').textContent = mmss(P.left());
      const t = s.taskId && S.get('tasks', s.taskId);
      pomoEl.querySelector('.dx-pomo-task').textContent = t ? t.title : (pomoSess && pomoSess.focusMs >= 60000 ? `${Math.floor(pomoSess.focusMs / 60000)} min de estudio` : '');
      const pp = pomoEl.querySelector('.pp'); pp.textContent = s.running ? '⏸' : '▶'; pp.title = s.running ? 'Pausar' : 'Seguir';
      const br = pomoEl.querySelector('.br'); br.textContent = s.phase === 'focus' ? '☕' : '🍅'; br.title = s.phase === 'focus' ? 'Tomarte el descanso ahora' : 'Cortar el descanso y volver a estudiar';
      pomoPlace();
    }
    const pick = a => a[Math.floor(Math.random() * a.length)];
    (function pomoInit() {
      const go = () => { if (!DX.pomodoro) return setTimeout(go, 500); DX.pomodoro.on(pomoPaint); setInterval(pomoPaint, 1000); pomoPaint(); };
      go();
      window.addEventListener('resize', () => pomoPlace());
    })();
    return { pomoPaint, pomoPlace, get pomoSession() { return pomoSess; }, get pocketBody() { return pocketBody; }, sync, open, close, toggle, reveal, hide: hideNow, say, chatter, setPose, feed, actCute, carrotDrag, annoy: ms => { upsetUntil = Math.max(upsetUntil, Date.now() + ms); }, calm: () => { upsetUntil = 0; }, get api() { return api; }, get el() { return fab; }, get pane() { return pane; } };
  })();
  /** Otra app anotó una fecha (evento) en el Calendario: Vinny pregunta si es un pendiente.
      Usa el chat rápido del conejito si está activo; si no, abre Vinny. */
  DX.assistantOfferTask = evId => {
    const fab = DX.assistFab;
    if (S.setting('assistFab', true) && fab) { fab.open(); if (fab.api) fab.api.offerTaskFor(evId); return; }
    DX.wm.open('assistant', { offerEvent: evId });   // ya abierto: le llega por onMessage
  };
  (function initFab() {
    const go = () => { try { DX.assistFab.sync(); } catch (err) { console.error(err); } };
    if (document.documentElement.classList.contains('dx-ready')) go();
    else new MutationObserver((_, mo) => { if (document.documentElement.classList.contains('dx-ready')) { mo.disconnect(); go(); } }).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  })();

  // Para pruebas y para otras apps: análisis puro (sin interfaz)
  DX.assistant = { pdfLib, sectionsByTitles, guessDocTitle, sectionsByWork, altReadings, readPdf, readDocx, textToLines, buildSections, sectionsByPages, splitPdf, parseDate, digest, parseWhen, cleanTitle, search, fold, COMMANDS, familyFor, cleanLines, pdfToText, digest, parseSchedule, prettySubject, taskCorpus };
})();
