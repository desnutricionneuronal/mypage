/* =====================================================================
   Motor de tinta (cuaderno digital)
   - Entrada: Pointer Events. Distingue lápiz («pen»), mouse y dedo («touch»).
   - Presión REAL: se usa event.pressure solo si el lápiz la manda de verdad
     (valores que varían). El mouse manda siempre 0.5: ahí el trazo es de
     grosor fijo (nunca se simula presión).
   - Inclinación: tiltX/tiltY o altitudeAngle, si el navegador los recibe.
   - Eventos agrupados (getCoalescedEvents) para que el trazo siga al lápiz
     aunque se mueva rápido, y eventos predichos para dibujar sin retraso.
   - Estabilizador con niveles 0–10 que al soltar alcanza la punta real
     (no queda «corto»).
   - Los trazos se guardan como vectores: [x, y, presión, inclinación].
   ===================================================================== */
(function () {
  'use strict';
  const DX = window.DX;
  const Ink = (DX.ink = {});

  /* ---------------- Herramientas ---------------- */
  // pw = cuánto cambia el grosor con la presión · pa = cuánto cambia la opacidad · tw = cuánto ensancha la inclinación
  Ink.TOOLS = {
    pencil:      { label: 'Lápiz',        icon: '✏️', size: 2.4, opacity: 0.85, hard: 0.8,  pw: 0.6,  pa: 0.45, tw: 0.9, min: 0.3 },
    pen:         { label: 'Bolígrafo',    icon: '🖊️', size: 2.8, opacity: 1,    hard: 1,    pw: 0.75, pa: 0,    tw: 0,   min: 0.25 },
    marker:      { label: 'Marcador',     icon: '🖍️', size: 8,   opacity: 0.95, hard: 0.92, pw: 0.3,  pa: 0,    tw: 0.3, min: 0.6 },
    highlighter: { label: 'Resaltador',   icon: '🟨', size: 20,  opacity: 0.38, hard: 0.9,  pw: 0,    pa: 0,    tw: 0,   min: 1, flat: true, blend: 'multiply' },
    brush:       { label: 'Pincel',       icon: '🖌️', size: 16,  opacity: 0.6,  hard: 0.35, pw: 0.85, pa: 0.6,  tw: 0.6, min: 0.15 },
    eraser:      { label: 'Borrador',     icon: '🧽', size: 16,  opacity: 1,    pw: 0.4,  pa: 0,    tw: 0,   min: 0.5 },
  };
  Ink.DRAW_TOOLS = ['pencil', 'pen', 'marker', 'highlighter', 'brush'];

  /* ---------------- Lo que el navegador recibe del dispositivo ---------------- */
  // Se completa con datos reales a medida que llegan eventos. Se guarda para mostrarlo en el cuaderno.
  Ink.caps = { pen: false, pressure: false, tilt: false, altitude: false, twist: false, barrel: false, eraserTip: false, lastPressure: null, lastTilt: null, samples: [] };
  Ink.observe = e => {
    const c = Ink.caps;
    if (e.pointerType !== 'pen') return;
    c.pen = true;
    if (e.buttons || e.type === 'pointerdown') {
      const p = e.pressure;
      c.lastPressure = p;
      if (p > 0 && p !== 0.5 && p !== 1) c.pressure = true;   // valor intermedio = presión real
      c.samples.push(p); if (c.samples.length > 60) c.samples.shift();
    }
    if (e.tiltX || e.tiltY) { c.tilt = true; c.lastTilt = [e.tiltX, e.tiltY]; }
    if (typeof e.altitudeAngle === 'number' && Math.abs(e.altitudeAngle - Math.PI / 2) > 0.01) c.altitude = true;
    if (e.twist) c.twist = true;
    if (e.buttons & 2) c.barrel = true;
    if (e.buttons & 32) c.eraserTip = true;
  };
  /** Inclinación 0 (vertical) … 1 (acostada), o 0 si no se recibe. */
  Ink.tiltOf = e => {
    if (typeof e.altitudeAngle === 'number' && (e.tiltX || e.tiltY || Math.abs(e.altitudeAngle - Math.PI / 2) > 0.01)) return Math.max(0, Math.min(1, 1 - e.altitudeAngle / (Math.PI / 2)));
    if (e.tiltX || e.tiltY) { const t = Math.max(Math.abs(e.tiltX || 0), Math.abs(e.tiltY || 0)); return Math.max(0, Math.min(1, t / 90)); }
    return 0;
  };

  /* ---------------- Geometría del trazo ---------------- */
  const r2 = v => Math.round(v * 100) / 100;
  /** Ancho en un punto: tamaño × presión (si hay presión real) × inclinación. */
  Ink.widthAt = (s, p, t) => {
    const T = Ink.TOOLS[s.tool] || Ink.TOOLS.pen;
    const sens = s.sens == null ? 1 : s.sens;
    let k = 1;
    if (s.hp && T.pw) { const pc = Math.pow(Math.max(0, Math.min(1, p)), 0.85); k = 1 - T.pw * sens + T.pw * sens * (T.min + (1 - T.min) * pc) * 1.15; }
    if (T.tw && t) k *= 1 + T.tw * t;
    return Math.max(0.3, s.size * k);
  };
  /** Opacidad efectiva del trazo (para lápiz y pincel la presión la cambia). */
  Ink.alphaOf = s => {
    const T = Ink.TOOLS[s.tool] || Ink.TOOLS.pen;
    if (!s.hp || !T.pa) return s.opacity;
    const pts = s.pts; let sum = 0; for (const q of pts) sum += q[2];
    const avg = pts.length ? sum / pts.length : 0.5;
    const sens = s.sens == null ? 1 : s.sens;
    return s.opacity * (1 - T.pa * sens + T.pa * sens * Math.min(1, avg * 1.4));
  };
  /** Suaviza puntos muy separados (Catmull-Rom) para que las curvas no se vean poligonales. */
  Ink.densify = (pts, step = 2.5) => {
    if (pts.length < 3) return pts;
    const out = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
      const d = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
      const n = Math.min(12, Math.floor(d / step));
      for (let k = 1; k <= n; k++) {
        const t = k / (n + 1), t2 = t * t, t3 = t2 * t;
        const cr = (a, b, c, e) => 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - e) * t2 + (-a + 3 * b - 3 * c + e) * t3);
        out.push([cr(p0[0], p1[0], p2[0], p3[0]), cr(p0[1], p1[1], p2[1], p3[1]), p1[2] + (p2[2] - p1[2]) * t, (p1[3] || 0) + ((p2[3] || 0) - (p1[3] || 0)) * t]);
      }
      out.push(p2);
    }
    return out;
  };
  /** Agrega al path la forma del trazo como unión de círculos y cuadriláteros (se rellena de una vez: sin manchas). */
  function addStrokeShape(ctx, s, pts, from = 0) {
    for (let i = Math.max(0, from); i < pts.length; i++) {
      const [x, y, p, t] = pts[i];
      const r = Ink.widthAt(s, p, t) / 2;
      ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, Math.PI * 2);
      if (i > 0) {
        const [x0, y0, p0, t0] = pts[i - 1];
        const r0 = Ink.widthAt(s, p0, t0) / 2;
        const dx = x - x0, dy = y - y0, L = Math.hypot(dx, dy);
        if (L < 0.01) continue;
        const nx = -dy / L, ny = dx / L;
        // mismo sentido (horario en pantalla) que los círculos: así «nonzero» los une sin huecos
        ctx.moveTo(x0 - nx * r0, y0 - ny * r0); ctx.lineTo(x - nx * r, y - ny * r); ctx.lineTo(x + nx * r, y + ny * r); ctx.lineTo(x0 + nx * r0, y0 + ny * r0); ctx.closePath();
      }
    }
  }
  /** Pincel suave: sellos con degradé a lo largo del trazo. */
  function drawSoft(ctx, s, pts, color, alpha, from = 0) {
    let carry = 0;
    for (let i = Math.max(1, from); i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const w = Ink.widthAt(s, b[2], b[3]);
      const spacing = Math.max(0.8, w * 0.18);
      let d = carry;
      while (d <= L) {
        const t = L ? d / L : 0;
        const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t, p = a[2] + (b[2] - a[2]) * t;
        const r = Ink.widthAt(s, p, b[3]) / 2;
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        const pa = s.hp ? 0.25 + 0.75 * Math.min(1, p * 1.3) : 0.6;
        g.addColorStop(0, rgba(color, alpha * 0.22 * pa)); g.addColorStop(0.55, rgba(color, alpha * 0.12 * pa)); g.addColorStop(1, rgba(color, 0));
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
        d += spacing;
      }
      carry = d - L;
    }
  }
  const hexRGB = c => { const m = /^#?([0-9a-f]{6})$/i.exec(c || ''); const n = m ? parseInt(m[1], 16) : 0; return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const rgba = (c, a) => { const [r, g, b] = hexRGB(c); return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, a))})`; };
  Ink.rgba = rgba;

  /** Dureza del trazo: 1 = borde nítido … 0 = muy blando (difuminado). */
  Ink.hardOf = s => { const T = Ink.TOOLS[s.tool] || Ink.TOOLS.pen; const v = s.hard != null ? s.hard : T.hard != null ? T.hard : 1; return Math.max(0, Math.min(1, v)); };
  /** Cuánto se difumina el borde (en unidades de página). */
  Ink.blurOf = s => { const hd = Ink.hardOf(s); return hd >= 0.99 ? 0 : (1 - hd) * Math.max(0.6, s.size) * 0.5; };
  /** Dibuja un trazo completo en ctx (coordenadas de página; ctx ya escalado).
      El trazo es UNA sola forma lisa (sin sellos ni manchas): la opacidad es pareja en todo el
      trazo y el borde blando sale de un desenfoque real según la dureza. */
  Ink.drawStroke = (ctx, s) => {
    const T = Ink.TOOLS[s.tool] || Ink.TOOLS.pen;
    const pts = s.dense || (s.dense = Ink.densify(s.pts));
    if (!pts.length) return;
    const alpha = Ink.alphaOf(s);
    ctx.save();
    if (T.blend) ctx.globalCompositeOperation = T.blend;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = s.color;
    const blur = Ink.blurOf(s);
    if (blur > 0.05) { const m = ctx.getTransform(), sc = Math.hypot(m.a, m.b) || 1; ctx.filter = `blur(${(blur * sc).toFixed(2)}px)`; }
    ctx.beginPath(); addStrokeShape(ctx, s, pts); ctx.fill('nonzero');
    ctx.restore();
  };
  /** Dibujo incremental (en la capa «en vivo», a opacidad 1: la opacidad y el difuminado los pone el CSS de la capa). */
  Ink.drawLive = (ctx, s, from) => {
    ctx.fillStyle = s.color; ctx.beginPath(); addStrokeShape(ctx, s, s.pts, from); ctx.fill('nonzero');
  };
  /** Rectángulo que ocupa el trazo. */
  Ink.bbox = s => {
    if (s.box) return s.box;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const pad = s.size * 1.6 + 2 + Ink.blurOf(s) * 2.5;
    for (const q of s.pts) { if (q[0] < x0) x0 = q[0]; if (q[1] < y0) y0 = q[1]; if (q[0] > x1) x1 = q[0]; if (q[1] > y1) y1 = q[1]; }
    return (s.box = { x: x0 - pad, y: y0 - pad, w: x1 - x0 + pad * 2, h: y1 - y0 + pad * 2 });
  };
  /** Distancia de un punto al trazo (para borrar y seleccionar). */
  Ink.hit = (s, x, y, r) => {
    const b = Ink.bbox(s);
    if (x < b.x - r || y < b.y - r || x > b.x + b.w + r || y > b.y + b.h + r) return false;
    const pts = s.pts;
    for (let i = 0; i < pts.length; i++) {
      const w = Ink.widthAt(s, pts[i][2], pts[i][3]) / 2 + r;
      if (i === 0) { if (Math.hypot(pts[0][0] - x, pts[0][1] - y) <= w) return true; continue; }
      const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
      const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
      const t = L2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)) : 0;
      if (Math.hypot(ax + dx * t - x, ay + dy * t - y) <= w) return true;
    }
    return false;
  };
  /** Borrador parcial: corta el trazo donde pasa el borrador. Devuelve los pedazos que quedan (o null si no lo tocó). */
  Ink.cut = (s, x, y, r) => {
    if (!Ink.hit(s, x, y, r)) return null;
    const parts = []; let cur = [];
    // se trabaja con el trazo «denso» para cortar también en el medio de tramos largos
    for (const q of Ink.densify(s.pts, Math.max(0.8, r / 3))) {
      if (Math.hypot(q[0] - x, q[1] - y) <= r + Ink.widthAt(s, q[2], q[3]) / 2) { if (cur.length > 1) parts.push(cur); cur = []; }
      else cur.push(q);
    }
    if (cur.length > 1) parts.push(cur);
    return parts.map(pts => ({ ...s, id: DX.util.uid('stk'), pts: Ink.round(pts), dense: null, box: null }));
  };
  Ink.round = pts => pts.map(q => [r2(q[0]), r2(q[1]), Math.round(q[2] * 1000) / 1000, Math.round((q[3] || 0) * 100) / 100]);

  /* ---------------- Estabilizador ---------------- */
  /** level 0–10. Devuelve { push(x,y,p,t) → punto suavizado, finish() → puntos para alcanzar la punta real } */
  Ink.stabilizer = level => {
    const k = 1 / (1 + Math.max(0, level) * 0.55);       // 1 = sin estabilizar
    let sx = null, sy = null, sp = null, last = null;
    return {
      push(x, y, p, t) {
        last = [x, y, p, t];
        if (sx == null) { sx = x; sy = y; sp = p; return [x, y, p, t]; }
        sx += (x - sx) * k; sy += (y - sy) * k; sp += (p - sp) * Math.min(1, k * 1.6);
        return [sx, sy, sp, t];
      },
      finish() {   // al soltar: completa el tramo hasta la punta real, sin salto
        if (!last || sx == null || k >= 1) return [];
        const out = []; const n = Math.min(8, Math.ceil(Math.hypot(last[0] - sx, last[1] - sy) / 3));
        for (let i = 1; i <= n; i++) { const t = i / n; out.push([sx + (last[0] - sx) * t, sy + (last[1] - sy) * t, sp + (last[2] - sp) * t, last[3]]); }
        return out;
      },
    };
  };

  /* ---------------- Captura del lápiz sobre un elemento ---------------- */
  /**
   * Ink.capture(el, opts) — escucha el lápiz/mouse/dedo sobre «el».
   * opts.toPage(clientX, clientY) → [x, y] en coordenadas de página
   * opts.accept(e) → true si este puntero debe dibujar (p. ej. «solo lápiz»)
   * opts.onStart(info) / onPoint(pts[], predicted[]) / onEnd(extra[]) / onCancel()
   * opts.stabilizer() → nivel actual · opts.hover(x, y, e) para mostrar el cursor
   */
  Ink.capture = (el, opts) => {
    let active = null;   // { id, stab, type }
    el.style.touchAction = 'none';
    el.style.userSelect = 'none';
    el.style.webkitUserSelect = 'none';
    const block = e => { if (e.target && e.target.closest && e.target.closest('[contenteditable="true"], input, textarea, select')) return; if (e.cancelable) e.preventDefault(); };
    el.addEventListener('contextmenu', block);           // el botón del lápiz o mantener apretado no abre menús
    el.addEventListener('selectstart', block);
    el.addEventListener('dragstart', block);
    el.addEventListener('touchstart', e => { if (opts.accept({ pointerType: 'touch' })) block(e); }, { passive: false });
    el.addEventListener('pointerdown', e => {
      Ink.observe(e);
      if (active) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (!opts.accept(e)) return;
      block(e);
      try { el.setPointerCapture(e.pointerId); } catch (err) { /* nada */ }
      active = { id: e.pointerId, type: e.pointerType, stab: Ink.stabilizer(opts.stabilizer ? opts.stabilizer(e) : 0), hp: false };
      const info = { pointerType: e.pointerType, buttons: e.buttons, eraser: !!(e.buttons & 32) || e.button === 5, barrel: !!(e.buttons & 2) };
      if (opts.onStart(info, e) === false) { active = null; return; }
      move(e, true);
    });
    const move = (e, first) => {
      if (!active || e.pointerId !== active.id) return;
      const list = (!first && e.getCoalescedEvents) ? e.getCoalescedEvents() : [e];
      const pts = [];
      for (const ev of (list.length ? list : [e])) {
        Ink.observe(ev);
        const [x, y] = opts.toPage(ev.clientX, ev.clientY);
        const real = ev.pointerType === 'pen' && ev.pressure > 0 && ev.pressure !== 0.5;
        if (real) active.hp = true;
        const p = ev.pointerType === 'pen' ? (ev.pressure || 0) : 0.5;
        pts.push(active.stab.push(x, y, p, Ink.tiltOf(ev)));
      }
      let pred = [];
      if (e.getPredictedEvents) pred = e.getPredictedEvents().slice(0, 2).map(ev => { const [x, y] = opts.toPage(ev.clientX, ev.clientY); return [x, y, ev.pressure || 0.5, Ink.tiltOf(ev)]; });
      opts.onPoint(pts, pred, active.hp);
    };
    el.addEventListener('pointermove', e => {
      if (active) { block(e); move(e); return; }
      if (opts.hover) { Ink.observe(e); const [x, y] = opts.toPage(e.clientX, e.clientY); opts.hover(x, y, e); }
    });
    const end = (e, cancel) => {
      if (!active || e.pointerId !== active.id) return;
      Ink.observe(e);
      const extra = active.stab.finish();
      const hp = active.hp;
      active = null;
      try { el.releasePointerCapture(e.pointerId); } catch (err) { /* nada */ }
      if (cancel) opts.onCancel && opts.onCancel(); else opts.onEnd(extra, hp);
    };
    el.addEventListener('pointerup', e => end(e, false));
    el.addEventListener('pointercancel', e => end(e, false));   // Windows a veces cancela al levantar el lápiz: se guarda igual
    el.addEventListener('pointerleave', e => { if (opts.hover) opts.hover(null, null, e); });
    el.addEventListener('lostpointercapture', e => { if (active && e.pointerId === active.id) end(e, false); });
    return { get drawing() { return !!active; } };
  };

  /* ---------------- Diagnóstico: «Probar mi lápiz» ---------------- */
  /** Panel con lo que el navegador recibe EN VIVO del lápiz (presión, inclinación, botones…). */
  Ink.diagnose = () => {
    const U = DX.util, h = U.h;
    const pad = h('canvas.ink-diag-pad', { width: 640, height: 260 });
    const rows = {};
    const row = (k, label) => (rows[k] = h('b', '—'), h('div.ink-diag-row', h('span', label), rows[k]));
    const verdict = h('div.ink-diag-verdict', 'Apoyá el lápiz en el recuadro y escribí algo.');
    const table = h('div.ink-diag-grid',
      row('type', 'Tipo de puntero'), row('pressure', 'Presión (event.pressure)'), row('range', 'Presión mínima / máxima'),
      row('tilt', 'Inclinación X / Y'), row('alt', 'Altitud / azimut'), row('twist', 'Giro (twist)'),
      row('buttons', 'Botones (buttons)'), row('size', 'Contacto (ancho × alto)'), row('rate', 'Eventos por segundo'), row('coal', 'Eventos agrupados por cuadro'));
    const ctx = pad.getContext('2d');
    const clear = () => { ctx.fillStyle = '#fffdf7'; ctx.fillRect(0, 0, pad.width, pad.height); ctx.fillStyle = '#c9b99a'; ctx.font = '13px sans-serif'; ctx.fillText('Escribí acá con el lápiz (el grosor sigue la presión que llega)', 12, 20); };
    clear();
    let minP = 1, maxP = 0, count = 0, t0 = performance.now(), last = null, distinct = new Set();
    const st = { pen: false, tilt: false, alt: false, twist: false, barrel: false, eraser: false };
    const upd = e => {
      rows.type.textContent = e.pointerType === 'pen' ? '✒ lápiz (pen) ✓' : e.pointerType === 'mouse' ? '🖱 mouse — el navegador NO lo ve como lápiz' : '☝ dedo (touch)';
      rows.pressure.textContent = e.pressure.toFixed(3);
      if (e.buttons) { minP = Math.min(minP, e.pressure); maxP = Math.max(maxP, e.pressure); distinct.add(Math.round(e.pressure * 100)); }
      rows.range.textContent = maxP ? `${minP.toFixed(3)} / ${maxP.toFixed(3)} (${distinct.size} valores distintos)` : '—';
      rows.tilt.textContent = `${e.tiltX ?? '—'}° / ${e.tiltY ?? '—'}°`;
      rows.alt.textContent = typeof e.altitudeAngle === 'number' ? `${(e.altitudeAngle * 180 / Math.PI).toFixed(0)}° / ${(e.azimuthAngle * 180 / Math.PI).toFixed(0)}°` : 'no disponible';
      rows.twist.textContent = e.twist != null ? `${e.twist}°` : 'no disponible';
      rows.buttons.textContent = `${e.buttons}${e.buttons & 2 ? ' · botón lateral' : ''}${e.buttons & 32 ? ' · goma del lápiz' : ''}`;
      rows.size.textContent = `${(e.width || 0).toFixed(1)} × ${(e.height || 0).toFixed(1)}`;
      if (e.pointerType === 'pen') st.pen = true;
      if (e.tiltX || e.tiltY) st.tilt = true;
      if (typeof e.altitudeAngle === 'number' && Math.abs(e.altitudeAngle - Math.PI / 2) > 0.01) st.alt = true;
      if (e.twist) st.twist = true;
      if (e.buttons & 2) st.barrel = true;
      if (e.buttons & 32) st.eraser = true;
      const realP = maxP > 0 && distinct.size >= 4 && !(minP === 0.5 && maxP === 0.5);
      U.clear(verdict);
      verdict.append(
        h('div', st.pen ? '✅ El navegador reconoce tu lápiz como lápiz digital.' : e.pointerType === 'mouse' ? '⚠ El navegador recibe tu lápiz como MOUSE. En el driver de Huion activá «Windows Ink» (Huion Tablet → configuración del lápiz) y volvé a probar.' : '…'),
        h('div', !maxP ? '…apoyá el lápiz para medir la presión.' : realP ? `✅ Presión real: llegan ${distinct.size} niveles distintos (${minP.toFixed(2)}–${maxP.toFixed(2)}). El grosor va a seguir tu presión.` : '⚠ No llega presión variable (siempre el mismo valor). El trazo va a tener grosor fijo; revisá «Windows Ink» en el driver de Huion.'),
        h('div', st.tilt || st.alt ? '✅ Llega la inclinación del lápiz (el lápiz y el pincel se ensanchan al inclinarlo).' : 'ℹ No llega inclinación (normal en muchos drivers/navegadores; no hace falta para escribir).'),
        h('div', st.barrel ? '✅ Llega el botón lateral del lápiz (por defecto: mantenelo para borrar).' : 'ℹ Botón lateral: apretalo mientras escribís para ver si llega.'));
    };
    pad.style.touchAction = 'none';
    pad.addEventListener('contextmenu', e => e.preventDefault());
    pad.addEventListener('pointerdown', e => { e.preventDefault(); pad.setPointerCapture(e.pointerId); last = null; upd(e); });
    pad.addEventListener('pointermove', e => {
      const list = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
      rows.coal.textContent = String(list.length || 1);
      count += list.length || 1;
      const dt = performance.now() - t0; if (dt > 1000) { rows.rate.textContent = `${Math.round(count * 1000 / dt)} Hz`; count = 0; t0 = performance.now(); }
      upd(e);
      if (!e.buttons) { last = null; return; }
      const r = pad.getBoundingClientRect(), sx = pad.width / r.width;
      for (const ev of (list.length ? list : [e])) {
        const x = (ev.clientX - r.left) * sx, y = (ev.clientY - r.top) * sx, p = ev.pointerType === 'pen' ? ev.pressure : 0.5;
        ctx.strokeStyle = '#5a4a8a'; ctx.lineCap = 'round'; ctx.lineWidth = 0.6 + p * 9;
        if (last) { ctx.beginPath(); ctx.moveTo(last[0], last[1]); ctx.lineTo(x, y); ctx.stroke(); }
        last = [x, y];
      }
    });
    pad.addEventListener('pointerup', () => { last = null; });
    DX.ui.dialog({ title: 'Probar mi lápiz', icon: '✒️', width: 720,
      body: h('div.ink-diag', h('p.small', 'Esto muestra exactamente lo que tu navegador recibe de la tableta (Huion Kamvas u otra). Nada se simula: si un dato no llega, dice «no disponible».'), pad, verdict, table),
      actions: [{ label: 'Borrar el recuadro', run: () => { clear(); minP = 1; maxP = 0; distinct = new Set(); return false; } }, { label: 'Listo', kind: 'primary' }] });
  };
})();
