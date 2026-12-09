/* =====================================================================
   Suciedad de BunnyBuddy: cuando la Limpieza está baja se le ven manchas marrones
   en el cuerpo, le vuelan partículas de polvo alrededor y, si está muy sucio, huele feo
   (rayitas de olor que suben). Cuanto más sucio, más se nota. Al bañarlo se va.
   Se ve en «Cuidados» y en el mini asistente (el conejito flotante del chat).
   Igual que la ropa, es una capa encima del dibujo que copia su posición y sus movimientos;
   las manchas usan el mismo dibujo como máscara, así que quedan solo sobre el conejito.
   DX.bunnyDirt.attach(img) → le pone la capa a ese <img>.
   ===================================================================== */
(function () {
  'use strict';
  const DX = window.DX;
  const DIRTY = 35;   // por debajo de esta limpieza empieza a ensuciarse
  const STINK = 18;   // por debajo, además huele feo
  /** 0 = limpio … 1 = sucísimo */
  function level() {
    const N = DX.bunnyNeeds; if (!N) return 0;
    let c = 100; try { c = N.get().clean; } catch (err) { return 0; }
    return c >= DIRTY ? 0 : Math.min(1, (DIRTY - c) / (DIRTY - 4));
  }
  const clean = () => { try { return DX.bunnyNeeds.get().clean; } catch (err) { return 100; } };

  // Manchas marrones (posiciones en fracciones del dibujo: panza, cabeza, patas, brazos…)
  const SPOTS = [
    [0.38, 0.62, 7, 5], [0.6, 0.7, 9, 6], [0.46, 0.8, 6, 4], [0.63, 0.36, 5, 4], [0.33, 0.3, 4, 3],
    [0.3, 0.9, 6, 4], [0.7, 0.9, 5, 3.5], [0.26, 0.55, 4, 5], [0.74, 0.55, 4, 5], [0.52, 0.52, 5, 3],
    [0.42, 0.1, 3, 4], [0.58, 0.14, 3, 3],
  ];
  function spotsBg(n) {
    return SPOTS.slice(0, n).map(([x, y, rx, ry], i) =>
      `radial-gradient(ellipse ${rx}% ${ry}% at ${x * 100}% ${y * 100}%, rgba(${i % 2 ? '96,62,28' : '120,80,36'},.75) 0 55%, rgba(110,72,32,.35) 75%, transparent 100%)`).join(',');
  }

  const layers = new Set();
  function attach(img) {
    if (!img || !img.parentNode) return null;
    if (img.dxDirt) return img.dxDirt;
    const layer = document.createElement('div'); layer.className = 'dx-dirt'; layer.setAttribute('aria-hidden', 'true'); layer.hidden = true;
    const spots = document.createElement('div'); spots.className = 'dx-dirt-spots';
    const fx = document.createElement('div'); fx.className = 'dx-dirt-fx';
    layer.append(spots, fx);
    img.after(layer);
    const L = { img, layer, spots, fx, src: '', n: -1, nextDust: 0, nextStink: 0 };
    img.dxDirt = L; layers.add(L); kick();
    return L;
  }
  let raf = 0;
  function kick() { if (!raf) raf = requestAnimationFrame(frame); }
  function frame(now) {
    raf = 0;
    const lv = level(), c = clean(); let any = false;
    for (const L of layers) {
      if (!L.img.isConnected) { L.layer.remove(); layers.delete(L); continue; }
      const on = lv > 0 && L.img.offsetParent !== null && L.img.naturalWidth > 0;
      if (L.layer.hidden === on) L.layer.hidden = !on;
      if (!on) { L.fx.replaceChildren(); continue; }
      any = true; sync(L, lv, c, now);
    }
    if (any) kick();
  }
  function sync(L, lv, c, now) {
    const im = L.img, cs = getComputedStyle(im), st = L.layer.style;
    const bw = im.offsetWidth, bh = im.offsetHeight;
    st.left = `${im.offsetLeft}px`; st.top = `${im.offsetTop}px`; st.width = `${bw}px`; st.height = `${bh}px`;
    st.transform = cs.transform; st.translate = cs.translate; st.rotate = cs.rotate; st.scale = cs.scale;
    st.transformOrigin = cs.transformOrigin; st.opacity = cs.opacity;
    // rectángulo real del dibujo (object-fit: contain deja márgenes)
    const nw = im.naturalWidth, nh = im.naturalHeight, k = cs.objectFit === 'contain' ? Math.min(bw / nw, bh / nh) : 0;
    const cw = k ? nw * k : bw, ch = k ? nh * k : bh, ox = (bw - cw) / 2, oy = (bh - ch) / 2;
    const ss = L.spots.style;
    ss.left = `${ox}px`; ss.top = `${oy}px`; ss.width = `${cw}px`; ss.height = `${ch}px`;
    // máscara = el mismo dibujo (cambia con la pose)
    const src = im.currentSrc || im.src;
    if (src !== L.src) { L.src = src; const u = `url("${src}")`; ss.webkitMaskImage = u; ss.maskImage = u; }
    // más sucio = más manchas y más marcadas
    const n = Math.max(3, Math.round(3 + lv * (SPOTS.length - 3)));
    if (n !== L.n) { L.n = n; ss.backgroundImage = spotsBg(n); }
    ss.opacity = (0.35 + lv * 0.6).toFixed(2);
    // polvo: más seguido cuanto más sucio
    if (now >= L.nextDust) {
      L.nextDust = now + 900 - lv * 650 + Math.random() * 300;
      dust(L, ox, oy, cw, ch);
    }
    // olor feo
    if (c < STINK && now >= L.nextStink) {
      L.nextStink = now + 1300 + Math.random() * 700;
      stink(L, ox, oy, cw, ch);
    }
  }
  function puff(L, el, ms) {
    L.fx.append(el);
    setTimeout(() => el.remove(), ms);
    if (L.fx.childElementCount > 40) L.fx.firstElementChild.remove();
  }
  function dust(L, ox, oy, cw, ch) {
    const d = document.createElement('span'); d.className = 'dx-dust';
    const size = 2 + Math.random() * 4;
    // alrededor del cuerpo (a veces un poco afuera)
    const x = ox + cw * (0.12 + Math.random() * 0.76), y = oy + ch * (0.25 + Math.random() * 0.7);
    d.style.cssText = `left:${x.toFixed(1)}px;top:${y.toFixed(1)}px;width:${size.toFixed(1)}px;height:${size.toFixed(1)}px;` +
      `--dx:${((Math.random() - 0.5) * cw * 0.5).toFixed(1)}px;--dy:${(-ch * (0.12 + Math.random() * 0.25)).toFixed(1)}px;` +
      `animation-duration:${(2 + Math.random() * 1.4).toFixed(2)}s;background:${Math.random() < 0.5 ? '#8a5a2b' : '#a87a4a'}`;
    puff(L, d, 3600);
  }
  function stink(L, ox, oy, cw, ch) {
    const s = document.createElement('span'); s.className = 'dx-stink';
    const w = Math.max(9, cw * 0.11), hgt = w * 2.6;
    const x = ox + cw * (0.2 + Math.random() * 0.6) - w / 2, y = oy + ch * (0.05 + Math.random() * 0.35);
    s.style.cssText = `left:${x.toFixed(1)}px;top:${y.toFixed(1)}px;width:${w.toFixed(1)}px;height:${hgt.toFixed(1)}px;--sx:${((Math.random() - 0.5) * 14).toFixed(1)}px`;
    s.innerHTML = '<svg viewBox="0 0 12 32" width="100%" height="100%"><path d="M6 31 Q1 27 6 23 T6 15 T6 7 T6 1" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"/></svg>';
    puff(L, s, 2600);
  }
  setInterval(kick, 1000);   // por si se ensucia o vuelve a aparecer el conejito
  if (DX.store && DX.store.on) DX.store.on(() => kick());

  DX.bunnyDirt = { attach, level };
})();
