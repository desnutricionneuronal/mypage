/* =====================================================================
   Salud de BunnyBuddy (capa encima del dibujo, como la ropa y la suciedad):
   - 💧 Mojado (después de la ducha): azulado, gotea, tirita y lloriquea. Se seca con el
     secador; si no, se seca solo a los 30 s… con chances de enfermarse.
   - 🤧 Enfermo: más pálido, moquito en la nariz (una burbujita que se infla) y estornuda.
   - 🪦 Muerto: en vez del conejito aparece una lápida.
   Se ve en «Cuidados» y en el conejito flotante.
   DX.bunnyHealth.attach(img) → le pone la capa a ese <img>.
   ===================================================================== */
(function () {
  'use strict';
  const DX = window.DX;
  const st = () => { try { return DX.bunnyNeeds.get(); } catch (e) { return {}; } };
  const NOSE = [0.33, 0.37];   // dónde está la nariz (fracción del dibujo; el conejito mira a la izquierda)
  const TOMB = '<svg viewBox="0 0 100 130" width="100%" height="100%" preserveAspectRatio="xMidYMax meet" aria-hidden="true">' +
    '<ellipse cx="50" cy="124" rx="46" ry="6" fill="#6b4a2b" opacity=".55"/>' +
    '<path d="M14 124 V48 Q14 10 50 10 Q86 10 86 48 V124 Z" fill="#a9adb5" stroke="#6e737c" stroke-width="3"/>' +
    '<path d="M22 120 V50 Q22 20 50 18" fill="none" stroke="#c9ccd2" stroke-width="4" stroke-linecap="round" opacity=".8"/>' +
    '<text x="50" y="62" text-anchor="middle" font-family="Georgia, serif" font-weight="700" font-size="22" fill="#5b6068">RIP</text>' +
    '<text x="50" y="84" text-anchor="middle" font-family="system-ui, sans-serif" font-weight="700" font-size="11" fill="#5b6068">BunnyBuddy</text>' +
    '<path d="M40 100 h20 M50 92 v18" stroke="#5b6068" stroke-width="3" stroke-linecap="round"/>' +
    '<path d="M6 126 q6 -10 10 0 q4 -12 9 0 M74 126 q5 -11 9 0 q4 -9 9 0" fill="#5fae4a" stroke="#3f8a33" stroke-width="1.5"/>' +
    '<circle cx="30" cy="121" r="3.5" fill="#f28db2"/><circle cx="70" cy="121" r="3.5" fill="#ffd34d"/></svg>';

  const layers = new Set();
  /** opts.state = () => ({ sick, fever, sleeping, … }): la salud de OTRO pet (si no, la de BunnyBuddy) */
  function attach(img, opts = {}) {
    if (!img || !img.parentNode) return null;
    if (img.dxHealth) return img.dxHealth;
    const layer = document.createElement('div'); layer.className = 'dx-health'; layer.setAttribute('aria-hidden', 'true'); layer.hidden = true;
    const tint = document.createElement('div'); tint.className = 'dx-hl-tint';
    const snot = document.createElement('div'); snot.className = 'dx-snot'; snot.textContent = '💧';   // gotita verde (el emoji, teñido)
    const fev = document.createElement('div'); fev.className = 'dx-fever';
    const blood = document.createElement('div'); blood.className = 'dx-blood';   // 🩸 manchas (hasta que lo bañes)   // 🌡 frente roja (fiebre)
    const fly = document.createElement('i'); fly.className = 'dx-fly'; fly.textContent = '🪰';   // mosquita sobre el cuerpo
    const tomb = document.createElement('div'); tomb.className = 'dx-tomb'; tomb.innerHTML = TOMB;
    const fx = document.createElement('div'); fx.className = 'dx-hl-fx';
    layer.append(tint, blood, fev, snot, tomb, fly, fx);
    img.after(layer);
    const L = { img, layer, tint, blood, fev, snot, tomb, fly, fx, stateFn: opts.state || null, src: '', nextDrip: 0, nextSneeze: performance.now() + 4000 + Math.random() * 5000, nextShiver: 0 };
    img.dxHealth = L; layers.add(L); kick();
    return L;
  }
  let raf = 0;
  function kick() { if (!raf) raf = requestAnimationFrame(frame); }
  /** ¿Este dibujo es el que está a la vista? (con Cuidados abierto, el flotante se esconde: suena uno solo) */
  const visible = L => L.img.offsetParent !== null && L.img.naturalWidth > 0;
  function frame(now) {
    raf = 0;
    const main = st();
    let any = false;
    for (const L of layers) {
      if (!L.img.isConnected) { L.layer.remove(); layers.delete(L); continue; }
      let v = main; if (L.stateFn) { try { v = L.stateFn() || {}; } catch (e) { v = {}; } }
      const wet = !!v.wet, sick = !!v.sick, dead = !!v.dead, corpse = dead && !!v.corpse, gone = dead && !!v.gone;
      L.img.classList.toggle('dx-dead', dead && !corpse); L.img.classList.toggle('dx-corpse', corpse);
      L.img.classList.toggle('dx-wet', wet && !dead && Date.now() - v.wet >= (DX.bunnyNeeds.WET_COLD_MS || 8000));   // tiembla de frío a los 8 s
      const on = (wet || sick || (v.blood > 0 && !dead) || (dead && !gone)) && (visible(L) || corpse);
      if (L.layer.hidden === on) L.layer.hidden = !on;
      if (!on) { L.fx.replaceChildren(); continue; }
      any = true; sync(L, v, now);
    }
    if (any) kick();
  }
  function sync(L, v, now) {
    const im = L.img, cs = getComputedStyle(im), s = L.layer.style;
    const bw = im.offsetWidth, bh = im.offsetHeight;
    s.left = `${im.offsetLeft}px`; s.top = `${im.offsetTop}px`; s.width = `${bw}px`; s.height = `${bh}px`;
    s.transformOrigin = cs.transformOrigin;
    const dead = !!v.dead && !v.corpse, corpse = !!v.dead && !!v.corpse;
    L.layer.classList.toggle('corpse', corpse);
    L.layer.classList.toggle('dead', dead); L.layer.classList.toggle('wet', !!v.wet && !dead); L.layer.classList.toggle('sick', !!v.sick && !dead);
    if (dead) {
      // La lápida no copia el giro ni el espejado (si no, el «RIP» se leería al revés)
      const m = /matrix\(([^)]+)\)/.exec(cs.transform || ''), p = m ? m[1].split(',').map(Number) : null;
      s.transform = p ? `translate(${p[4]}px, ${p[5]}px)` : cs.transform; s.translate = 'none'; s.rotate = 'none'; s.scale = 'none';
      if (/^-?[\d.]+%/.test(cs.translate)) s.translate = cs.translate.split(' ')[0] + ' 0';   // (el flotante se centra con translate)
      L.fx.replaceChildren();
      return;
    }
    s.transform = cs.transform; s.translate = cs.translate; s.rotate = cs.rotate; s.scale = cs.scale;
    if (corpse) {   // el cuerpo tirado: la capa toma la caja que se ve (ya girada) y la mosquita vuela por arriba
      const op = im.offsetParent, r = im.getBoundingClientRect(), pr = op ? op.getBoundingClientRect() : { left: 0, top: 0 };
      s.transform = 'none'; s.translate = 'none'; s.rotate = 'none'; s.scale = 'none';
      s.left = `${r.left - pr.left - (op ? op.clientLeft : 0)}px`; s.top = `${r.top - pr.top - (op ? op.clientTop : 0)}px`; s.width = `${r.width}px`; s.height = `${r.height}px`;
      L.fx.replaceChildren(); return;
    }
    // rectángulo real del dibujo (object-fit: contain deja márgenes)
    const nw = im.naturalWidth, nh = im.naturalHeight, k = cs.objectFit === 'contain' ? Math.min(bw / nw, bh / nh) : 0;
    const cw = k ? nw * k : bw, ch = k ? nh * k : bh, ox = (bw - cw) / 2, oy = (bh - ch) / 2;
    const ts = L.tint.style;
    ts.left = `${ox}px`; ts.top = `${oy}px`; ts.width = `${cw}px`; ts.height = `${ch}px`;
    const bs = L.blood.style; bs.left = ts.left; bs.top = ts.top; bs.width = ts.width; bs.height = ts.height;
    bs.opacity = (Math.min(1, (v.blood || 0) / 60) * 0.9).toFixed(2);
    const fs = L.fev.style; fs.left = ts.left; fs.top = ts.top; fs.width = ts.width; fs.height = ts.height;
    const fever = v.sick ? (v.fever || 0) : 0, FS = DX.bunnyNeeds.FEVER_SHOW || 25;
    fs.opacity = fever >= FS ? (0.45 + 0.5 * Math.min(1, (fever - FS) / (100 - FS))).toFixed(2) : '0';
    const src = im.currentSrc || im.src;
    if (src !== L.src) { L.src = src; const u = `url("${src}")`; ts.webkitMaskImage = u; ts.maskImage = u; fs.webkitMaskImage = u; fs.maskImage = u; bs.webkitMaskImage = u; bs.maskImage = u; }
    // moquito en la nariz
    const sn = L.snot.style, sz = Math.max(5, cw * 0.11);
    L.snot.hidden = !v.sick;
    sn.left = `${ox + cw * NOSE[0] - sz / 2}px`; sn.top = `${oy + ch * NOSE[1] - sz * 0.15}px`; sn.fontSize = `${sz}px`;
    const show = visible(L), lead = !document.body.classList.contains('bunny-care-open') || !!L.img.closest('.as-care');
    // gotitas (mojado)
    if (v.wet && now >= L.nextDrip) {
      L.nextDrip = now + 160 + Math.random() * 260;
      const d = document.createElement('i'); d.className = 'dx-drip';
      d.style.cssText = `left:${(ox + cw * (0.2 + Math.random() * 0.6)).toFixed(1)}px;top:${(oy + ch * (0.3 + Math.random() * 0.6)).toFixed(1)}px;--fall:${(ch * 0.35 + 10).toFixed(0)}px`;
      puff(L, d, 900);
      if (show && lead && now >= L.nextShiver && Date.now() - v.wet >= (DX.bunnyNeeds.WET_COLD_MS || 8000)) {   // con frío: tirita y lloriquea
        L.nextShiver = now + 2600 + Math.random() * 1800;
        if (DX.bunnySound) DX.bunnySound.sfx(Math.random() < 0.55 ? 'shiver' : 'whimper');
      }
    }
    // estornudos (enfermo)
    if (v.sick && now >= L.nextSneeze) {
      L.nextSneeze = now + (v.sleeping ? 14000 : 6000) + Math.random() * 8000;
      if (show && lead) {
        if (DX.bunnySound) DX.bunnySound.sfx(v.sleeping || Math.random() < 0.25 ? 'sniff' : 'sneeze');
        if (!v.sleeping) setTimeout(() => sneezeFx(L, ox, oy, cw, ch), 470);
      }
    }
  }
  function sneezeFx(L, ox, oy, cw, ch) {
    if (L.layer.hidden) return;
    L.img.classList.remove('dx-sneeze'); void L.img.offsetWidth; L.img.classList.add('dx-sneeze');
    setTimeout(() => L.img.classList.remove('dx-sneeze'), 450);
    const t = document.createElement('i'); t.className = 'dx-achis'; t.textContent = '¡Achís!';
    t.style.cssText = `left:${(ox + cw * NOSE[0] - cw * 0.35).toFixed(1)}px;top:${(oy + ch * NOSE[1] - ch * 0.16).toFixed(1)}px`;
    puff(L, t, 1100);
    for (let i = 0; i < 5; i++) {
      const d = document.createElement('i'); d.className = 'dx-spray';
      d.style.cssText = `left:${(ox + cw * NOSE[0]).toFixed(1)}px;top:${(oy + ch * NOSE[1]).toFixed(1)}px;--dx:${(-10 - Math.random() * cw * 0.35).toFixed(1)}px;--dy:${((Math.random() - 0.4) * ch * 0.15).toFixed(1)}px`;
      puff(L, d, 700);
    }
  }
  function puff(L, el, ms) { L.fx.append(el); setTimeout(() => el.remove(), ms); if (L.fx.childElementCount > 40) L.fx.firstElementChild.remove(); }

  /* Se seca solo a los 30 s (a tiempo, aunque Cuidados esté cerrado) y avisa si se enfermó / se curó / se murió */
  let prev = null, wetBusy = false;
  setInterval(() => {
    const v = st(); kick();
    if (v.wet && !v.dead && Date.now() - v.wet >= DX.bunnyNeeds.WET_SICK_MS && !wetBusy) {
      wetBusy = true;
      Promise.resolve(DX.bunnyNeeds.wetTick()).finally(() => { wetBusy = false; });
    }
  }, 1000);
  function watch() {
    try { DX.store.setting('bunnyNeeds', null); } catch (e) { return; }   // todavía no cargaron los datos
    const v = st(), now = { sick: !!v.sick, dead: !!v.dead };
    document.body.classList.toggle('bunny-dead', now.dead);   // foto en blanco y negro con moño de luto
    const nm = DX.bunnyPets ? DX.bunnyPets.mainName() : 'BunnyBuddy';
    for (const L of layers) { const t = L.tomb.querySelectorAll('text')[1]; if (t && t.textContent !== nm) t.textContent = nm.slice(0, 14); }
    if (prev && DX.ui) {
      if (now.dead && !prev.dead) DX.ui.toast('💀 BunnyBuddy se murió… Su cuerpito quedó en Cuidados: tocalo para decidir qué hacer.', 'warn');
      else if (now.sick && !prev.sick) DX.ui.toast('🤧 BunnyBuddy se enfermó. Metelo en la cama bien tapadito y tratalo bien unos minutos para que se cure (si no, le sube la fiebre 🌡).', 'warn');
      else if (!now.sick && prev.sick && !now.dead) DX.ui.toast('💚 ¡BunnyBuddy se curó!', 'ok');
    }
    prev = now;
  }
  if (DX.store && DX.store.on) DX.store.on(ch => { if (!ch.has || ch.has('settings:bunnyNeeds') || ch.has('settings:bunnyPet')) { watch(); kick(); } });
  setTimeout(watch, 2500);   // (después de que cargan los datos: así no avisa cosas viejas al abrir)
  setInterval(() => { if (prev) watch(); }, 2000);

  DX.bunnyHealth = { attach };
})();
