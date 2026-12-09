/* =====================================================================
   Mascotas de Cuidados: BunnyBuddy (el original, siempre se llama «Bunnybud» por defecto)
   y los «newpet» que comprás en la 🛒 Tienda (versiones de BunnyBuddy de otro color).
   - ❤️ Vida: cada mascota tiene su barra con su nombre (tocá el nombre para cambiarlo).
     Los golpes, el mazo y la motosierra la bajan; se recupera sola. Si llega a 0, se muere (🪦).
   - Entre ellos: se acarician, comparten juguetes, se pelean por la comida o los juguetes,
     se enojan y se evitan un rato… después se perdonan. Si se quieren mucho se enamoran 💕
     y pueden tener bebés (minipet).
   - Si se quieren y lastimás a uno, el otro intenta salvarlo de vos. Si matás a uno, el otro
     queda triste. Si no se quieren tanto, el que mira te tiene miedo y te hace más caso.
   Datos: settings.bunnyPet = { name } (BunnyBuddy) y settings.bunnyShop.friends / .rel.
   ===================================================================== */
(function () {
  'use strict';
  const DX = window.DX, S = DX.store, h = DX.util.h;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const clamp = x => Math.max(0, Math.min(100, x));
  const PET = 'bunnyPet', MAX_PETS = 6;
  const FR_HP_RATE = 20;   // vida por hora que recuperan los amigos
  const NAMES_MINI = 'minipet';
  const BABY_MS = 24 * 3600000;   // ~24 h de novios para tener un bebé (o forzado: a dormir juntos en la cama)
  const MATE_MS = 5000;           // 💕 el mating dura 5 segundos…
  const PREG_MS = 10 * 60000;     // 🤰 …y uno de los dos queda embarazado: el bebé nace a los ~10 minutos

  /* ---------- datos ---------- */
  const inv = () => (DX.coins ? DX.coins.inv() : { friends: [], rel: {} });
  const setInv = p => (DX.coins ? DX.coins.setInv(p) : Promise.resolve());
  const mainName = () => (S.setting(PET, null) || {}).name || 'Bunnybud';
  /** Los amigos, con la vida que recuperaron desde la última vez. */
  function friends(from) {
    return ((from || inv()).friends || []).map(f => {
      if (f.dead) return Object.assign({}, f);
      const hrs = Math.max(0, (Date.now() - (f.t || Date.now())) / 3600000);
      const frail = f.defect === 'frail' && (f.grow != null ? f.grow : 1) < 1;   // nació enfermito: si no crece, se va apagando
      const sick = f.sick || 0;   // 🤒 ya no se cura solo: hay que acostarlo en una cama (si no, se va apagando y se puede morir)
      const hungry = (f.food != null ? f.food : 70) < 5;
      const rate = frail ? -25 : sick ? -20 : hungry ? -6 : FR_HP_RATE;
      const wet = f.wet && Date.now() - f.wet > 60000 ? 0 : f.wet || 0;   // se seca solo al minuto
      return Object.assign({}, f, { hp: clamp((f.hp != null ? f.hp : 100) + rate * hrs), food: clamp((f.food != null ? f.food : 70) - (f.preg ? 12 : 6) * hrs), clean: clamp((f.clean != null ? f.clean : 80) - 10 * hrs), fun: clamp((f.fun != null ? f.fun : 70) - 8 * hrs), sick, wet });
    });
  }
  function saveFriend(id, patch) {
    return setInv(cur => ({ friends: friends(cur).map(f => (f.id === id ? Object.assign(f, patch, { t: Date.now() }) : Object.assign(f, { t: Date.now() }))) }));
  }
  /** 🍼 Cuánto creció (0 = bebé … 1 = del tamaño de BunnyBuddy). */
  const gOf = f => (f.grow != null ? f.grow : (f.mini ? 0 : 1));
  /** Etapa: bebé (habla como chiquito) → niño → adolescente → adulto */
  const stageOf = f => { const g = gOf(f); return g < 0.3 ? 'bebé' : g < 0.65 ? 'niño' : g < 1 ? 'adolescente' : 'adulto'; };
  let stateFn = null;   // (lo pone el escenario) id → en qué estado está ahora
  const relKey = (a, b) => [a, b].sort().join('|');
  const rel = (a, b) => { const r = (inv().rel || {})[relKey(a, b)]; return r ? r.a : 50; };
  /** ¿Ya se conocen? Al principio son tímidos: hasta que no se conocen un poco (varias miraditas) no juegan, no comparten ni se pelean. */
  const KNOW = 6;
  const relRec = (a, b) => (inv().rel || {})[relKey(a, b)] || null;
  const known = (a, b) => { const r = relRec(a, b); return !!(r && ((r.k || 0) >= KNOW || r.a >= 65 || r.l)); };
  const lovers = (a, b) => { const r = (inv().rel || {})[relKey(a, b)]; return !!(r && r.l); };
  async function bumpRel(a, b, d, extra) {
    let r = null;
    await setInv(cur => {
      const all = Object.assign({}, cur.rel || {}), k = relKey(a, b);
      r = Object.assign({ a: 50, l: false }, all[k]);
      r.a = clamp(r.a + d); if (extra) Object.assign(r, extra);
      if (r.a < 55) r.l = false;   // se pelearon mucho: ya no son novios
      all[k] = r; return { rel: all };
    });
    return r;
  }
  async function addFriend(o = {}) {
    const list = friends();
    if (list.length >= MAX_PETS) return null;
    const used = list.map(f => f.hue);
    let hue = o.hue;
    if (hue == null) { const opts = [40, 90, 150, 200, 250, 300].filter(x => !used.includes(x)); hue = opts.length ? opts[Math.floor(Math.random() * opts.length)] : Math.round(rnd(20, 340)); }
    const f = { id: `pet${Date.now().toString(36)}${Math.floor(Math.random() * 999)}`, name: o.name || 'newpet', hue, hp: 100, trust: o.trust != null ? o.trust : 55, dead: 0, mini: !!o.mini, boxed: !!o.boxed, grow: o.grow != null ? o.grow : (o.mini ? 0 : 1), meals: 0, meatN: 0, blood: 0, parents: o.parents || [], defect: o.defect || '', sick: o.defect === 'frail' ? Date.now() : 0, wear: [], t: Date.now() };
    await setInv(cur => ({ friends: friends(cur).concat(f) }));
    return f;
  }
  function removeFriend(id) {
    return setInv(cur => {
      const all = Object.assign({}, cur.rel || {});
      for (const k of Object.keys(all)) if (k.split('|').includes(id)) delete all[k];
      return { friends: friends(cur).filter(f => f.id !== id), rel: all };
    });
  }
  async function rename(id) {
    const cur = id === 'main' ? mainName() : (friends().find(f => f.id === id) || {}).name;
    const name = await DX.ui.prompt({ title: 'Nombre de la mascota', icon: '🐰', label: '¿Cómo se llama?', value: cur || '', okLabel: 'Guardar' });
    if (!name || !name.trim()) return;
    const n = name.trim().slice(0, 24);
    if (id === 'main') await S.setSetting(PET, Object.assign({}, S.setting(PET, null) || {}, { name: n }));
    else await saveFriend(id, { name: n });
  }

  /* ---------- 📊 barras de cada pet (felicidad, hambre, higiene, amor) ---------- */
  let SEL = null;   // nadie: las barras se ven solo al tocar 📊
  const selL = new Set();
  function select(id) { SEL = SEL === id ? null : id; for (const f of selL) try { f(); } catch (e) { console.error(e); } }
  const live = new Map();   // valores más frescos que los guardados (los pone el escenario)
  function barsPanel(mainEl) {
    const mk = (k, ic, label, tip) => {
      const fill = h('i.as-need-fill'), val = h('small.as-need-v');
      const e = h('div.as-need', { class: `as-need as-need-${k}`, title: tip || '' }, h('span.as-need-l', `${ic} ${label}`), h('span.as-need-bar', fill), val);
      e.dxSet = v => { const x = Math.round(v); fill.style.width = `${x}%`; fill.classList.toggle('low', x < 25); val.textContent = `${x}%`; };
      return e;
    };
    const bars = {
      fun: mk('fun', '🎾', 'Felicidad', 'Sube con juguetes, mimos, libros y amigos. Baja si se aburre, se pelea, le sacan los juguetes o le pegás.'),
      food: mk('food', '🥕', 'Hambre', 'Panza llena = no tiene hambre. Arrastrá comida hasta él.'),
      clean: mk('clean', '🛁', 'Higiene', 'Bañalo con la esponja y la ducha (y secalo).'),
      love: mk('love', '💞', 'Amor', 'Cuánto te quiere: sube con comida, mimos y juguetes; baja si le pegás.'),
    };
    const title = h('b.as-pet-needs-t'), st = h('small.as-pet-needs-st');
    const close = h('button.ibtn.sm.as-pet-needs-x', { type: 'button', title: 'Cerrar', on: { click: () => select(null) } }, '×');
    const barsBox = h('div.as-pet-needs-bars', bars.fun, bars.food, bars.clean, bars.love);
    const box = h('div.as-needs.as-pet-needs', { hidden: true }, h('div.as-pet-needs-h', title, close), barsBox, st);
    function paint() {
      if (SEL == null) { box.hidden = true; if (mainEl) mainEl.hidden = true; return; }
      if (SEL === 'main') {   // BunnyBuddy: sus barras de siempre + etapa y estado
        const v = DX.bunnyNeeds.get(), pet = S.setting(PET, null) || {};
        box.hidden = false; barsBox.hidden = true; if (mainEl) mainEl.hidden = !!v.dead;
        title.textContent = `${v.dead ? '🪦' : '📊'} ${mainName()} · adulto`;
        const ch = [];
        if (v.dead) ch.push('💀 se murió');
        else {
          if (v.sick) ch.push(`🤒 enfermo${(v.fever || 0) >= 25 ? ` con fiebre (${Math.round(v.fever)}°)` : ''}`);
          if ((v.fever || 0) >= 75) ch.push('🥵 desmayado por la fiebre');
          if (v.sleeping) ch.push('💤 durmiendo');
          if (v.wet) ch.push('💧 mojado');
          if ((v.blood || 0) > 10) ch.push('🩸 manchado');
          if (pet.cannibal) ch.push('😈 caníbal');
          const extra = stateFn ? stateFn('main') : []; ch.push(...extra);
        }
        st.textContent = ch.join(' · ') || '😊 Está bien.';
        return;
      }
      const f0 = friends().find(x => x.id === SEL && !x.boxed);
      if (!f0) { SEL = null; box.hidden = true; if (mainEl) mainEl.hidden = true; return; }
      const f = Object.assign({}, f0, live.get(f0.id) || {});
      box.hidden = false; barsBox.hidden = false; if (mainEl) mainEl.hidden = true;
      title.textContent = `${f.dead ? '🪦' : '📊'} ${f.name} · ${f.dead ? 'murió' : stageOf(f)}${!f.dead && gOf(f) < 1 ? ` (${Math.round(gOf(f) * 100)}% crecido)` : ''}`;
      bars.fun.dxSet(f.fun != null ? f.fun : 70); bars.food.dxSet(f.food != null ? f.food : 70); bars.clean.dxSet(f.clean != null ? f.clean : 80); bars.love.dxSet(f.trust != null ? f.trust : 50);
      const chips = [];
      if (f.dead) chips.push('💀 se murió');
      if (!f.dead && f.sick) chips.push(`🤒 enfermo${(f.fever || 0) >= 25 ? ` con fiebre (${Math.round(f.fever)}°)` : ''}: acostalo en una cama para que se cure`);
      if (!f.dead && (f.fever || 0) >= 75) chips.push('🥵 desmayado por la fiebre');
      if (!f.dead && f.wet) chips.push('💧 mojado: secalo');
      if ((f.blood || 0) > 10) chips.push('🩸 manchado: bañalo');
      if (f.cannibal) chips.push('😈 caníbal');
      if (f.defect === 'deformed') chips.push('malformación');
      if (f.stance === 'maternal') chips.push('🤱 maternal con los chiquitos'); else if (f.stance === 'bully') chips.push('😏 bully con los chiquitos');
      if (!f.dead && (f.fun != null ? f.fun : 70) < 25) chips.push('😞 aburrido');
      if (!f.dead && stateFn) chips.push(...stateFn(f.id));
      st.textContent = chips.join(' · ') || '😊 Está bien.';
    }
    selL.add(paint); paint();
    S.on(ch => { if (box.isConnected && ch.has('settings:bunnyShop')) paint(); });
    const iv = setInterval(() => { if (!box.isConnected && box.dxOnce) { clearInterval(iv); return; } box.dxOnce = true; if (box.offsetParent) paint(); }, 2000);
    return box;
  }

  /* ---------- ❤️ barras de vida (con el nombre de cada mascota) ---------- */  function lifePanel() {
    const box = h('div.as-pets', { 'aria-label': 'Vida de tus mascotas' });
    function row(id, name, hp, dead, hue, mini) {
      const nameBtn = h('button.as-pet-name', { type: 'button', title: 'Cambiarle el nombre', on: { click: () => rename(id) } }, `${dead ? '🪦' : mini ? '🍼' : '❤️'} ${name}`, h('span.as-pet-ed', ' ✎'));
      const fill = h('i.as-need-fill.as-hp-fill'); const x = Math.round(hp);
      fill.style.width = `${dead ? 0 : x}%`; fill.classList.toggle('low', x < 30);
      const dot = hue != null ? h('span.as-pet-dot', { style: `filter: hue-rotate(${hue}deg)` }) : h('span.as-pet-dot');
      const selB = h('button.as-pet-sel' + (SEL === id ? '.on' : ''), { type: 'button', title: id === 'main' ? 'Ver sus barras' : 'Ver sus barras (felicidad, hambre, higiene, amor…)', on: { click: () => select(id) } }, '📊');
      return h('div.as-need.as-pet-row' + (dead ? '.dead' : '') + (SEL === id ? '.sel' : ''), dot, nameBtn, h('span.as-need-bar', fill), h('small.as-need-v', dead ? 'RIP' : `${x}%`), selB);
    }
    function paint() {
      const v = DX.bunnyNeeds.get();
      box.replaceChildren(row('main', mainName(), v.hp != null ? v.hp : 100, !!v.dead, null, false),
        ...friends().filter(f => !f.boxed).map(f => row(f.id, f.name, f.hp, !!f.dead, f.hue, gOf(f) < 1)));
    }
    paint(); selL.add(paint);
    S.on(ch => { if (box.isConnected && (ch.has('settings:bunnyNeeds') || ch.has('settings:bunnyShop') || ch.has(`settings:${PET}`))) paint(); });
    const iv = setInterval(() => { if (!box.isConnected && box.dxOnce) { clearInterval(iv); return; } box.dxOnce = true; if (box.offsetParent) paint(); }, 4000);
    return box;
  }

  /* ---------- los amigos en el escenario de Cuidados ----------
     api = { stage, bun, mainX(), mainAlive(), mainAwake(), mainHeld(), mainToy(), heartAt(x,y),
             angryMain(ms), scaredMain(ms), sadMain(), obeyMain(ms), releaseMain(), bumpMain(k,d), visible() } */
  function stageCtl(api) {
    const { stage } = api;
    const actors = new Map();
    let raf = 0, nextSocial = performance.now() + rnd(4000, 7000);
    const W = () => stage.clientWidth || 600;
    const floor = () => stage.clientHeight - 10;
    const bunH = () => api.bun.offsetHeight || 137;
    const idleSrc = () => DX.bunnyIdleImg || DX.bunnyHeadsetImg;

    function fx(x, y, txt, cls = '') {
      const e = h('i.as-pfx' + (cls ? '.' + cls : ''), { 'aria-hidden': 'true' }, txt);
      Object.assign(e.style, { left: `${x}px`, top: `${y}px` }); e.style.setProperty('--dx', `${rnd(-16, 16)}px`);
      stage.append(e); setTimeout(() => e.remove(), 1400);
    }
    /** 🍼 Los bebés hablan como chiquitos: «gacias», «tielo», «peldón»… */
    function toddler(t) {
      return String(t).replace(/([bcdfgpt])r/g, '$1').replace(/([BCDFGPT])r/g, '$1').replace(/rr/g, 'l').replace(/r/g, 'l').replace(/R/g, 'L').replace(/ll/g, 'y').replace(/qu([eéií])/g, 't$1').replace(/z/g, 's').replace(/c([eéií])/g, 's$1').replace(/j/g, 'g');
    }
    function say(A, txt, ms = 1800) {
      if (A.f && stageOf(A.f) === 'bebé' && !A.f.dead) txt = toddler(txt);   // pasada la etapa de bebé ya hablan normal
      A.bubble.textContent = txt; A.bubble.hidden = false;
      clearTimeout(A.sayT); A.sayT = setTimeout(() => { A.bubble.hidden = true; }, ms);
    }
    const headY = A => floor() - A.h - A.jump - 4;
    function setMark(A, m, ms) { A.mark.textContent = m; clearTimeout(A.markT); if (ms) A.markT = setTimeout(() => { A.mark.textContent = ''; }, ms); }

    /** Crea / saca los dibujos según la lista guardada. */
    function sync() {
      const list = friends(), ids = new Set(list.map(f => f.id));
      for (const [id, A] of actors) if (!ids.has(id)) { A.el.remove(); actors.delete(id); }
      for (const f of list) {
        let A = actors.get(f.id);
        if (!A) {
          const img = h('img.as-friend-img', { src: idleSrc(), alt: f.name, draggable: 'false' });
          const mark = h('i.as-friend-mark', { 'aria-hidden': 'true' });
          const bubble = h('span.as-friend-say', { hidden: true });
          const tomb = h('div.as-friend-tomb', { hidden: true, title: 'Lápida · ¿qué pasará si le echás algo raro? 🧪 (clic = quitar la lápida)' });
          if (DX.bunnyHealth) { /* la lápida de los amigos es más chiquita: usa el mismo dibujo */ }
          const box = h('div.as-pet-box', { hidden: true, role: 'button', title: '📦 ¡Una caja! Tocala para abrirla' }, h('i.as-pet-box-lid'), h('i.as-pet-box-tape'), h('i.as-pet-box-bow'));
          const fly = h('i.as-friend-fly', { 'aria-hidden': 'true' }, '🪰');
          const blood = h('i.as-friend-blood', { 'aria-hidden': 'true' });
          const quilt = h('div.as-pquilt', { title: 'Su frazada (clic = sacársela)' }, h('div.as-quilt-cloth'));
          const el = h('div.as-friend', img, blood, quilt, mark, bubble, tomb, box, fly);
          stage.insertBefore(el, api.bun);
          A = { id: f.id, el, img, blood, quilt, mark, bubble, tomb, box, fly, x: rnd(60, W() - 60), target: 0, face: Math.random() < 0.5 ? -1 : 1, until: 0, jump: 0, jv: 0,
            goal: null, angry: new Map(), sad: 0, scared: 0, obey: 0, petT: 0, h: 100, speed: 1 };
          A.target = A.x;
          actors.set(f.id, A);
          bind(A);
        }
        A.f = f;
        A.img.style.filter = `hue-rotate(${f.hue}deg) saturate(1.15)`;
        A.img.alt = f.name;
        A.el.classList.toggle('mini', gOf(f) < 1); A.el.classList.toggle('deformed', f.defect === 'deformed'); A.el.classList.toggle('preg', !!f.preg && !f.dead);
        if (DX.bunnyWear && !A.wearL) A.wearL = DX.bunnyWear.attach(A.img, { outfit: () => (A.f && !A.f.dead && !A.f.boxed ? (performance.now() < (A.binkyUntil || 0) ? [...(A.f.wear || []).filter(k => k !== 'binky'), 'binky'] : A.f.wear || []) : []), noFilter: true });
        if (DX.bunnyHealth && !A.healthL) A.healthL = DX.bunnyHealth.attach(A.img, { state: () => ({ sick: !!(A.f && A.f.sick && !A.f.dead && !A.f.boxed), fever: (A.f && A.f.fever) || 0, sleeping: !!A.bed }) });   // 🤧 igual que BunnyBuddy: moquito, fiebre en la frente, estornudos
        A.img.dxFriendEat = () => feedFriendFn(A, 'carrot');
        { const u = `url("${A.img.src}")`; if (A.blood.dxSrc !== u) { A.blood.dxSrc = u; A.blood.style.webkitMaskImage = u; A.blood.style.maskImage = u; } }
        A.blood.style.opacity = f.dead || f.boxed ? '0' : (Math.min(1, (f.blood || 0) / 60) * 0.9).toFixed(2); A.el.classList.toggle('dead', !!f.dead);
        A.el.classList.toggle('boxed', !!f.boxed); A.box.hidden = !f.boxed;
        const corpse = !!f.dead && !!f.corpse;
        A.el.classList.toggle('corpse', corpse); A.el.classList.toggle('cannibal', !!f.cannibal && !f.dead);
        A.tomb.hidden = !f.dead || corpse || !!f.boxed; A.img.hidden = (!!f.dead && !corpse) || !!f.boxed;
        if (f.dead && !A.tomb.firstChild) A.tomb.append(h('b', 'RIP'), h('small', f.name));
        if (f.dead) A.tomb.lastChild.textContent = f.name;
      }
      layout(); kick();
    }
    function layout() {
      for (const A of actors.values()) {
        A.h = bunH() * (0.45 + 0.55 * Math.min(1, gOf(A.f)));   // bebé chiquito … adulto del tamaño de BunnyBuddy
        A.img.style.height = `${A.h}px`;
        A.blood.style.height = `${A.h}px`; A.blood.style.width = `${A.img.offsetWidth || A.h * 0.8}px`;
        A.box.style.width = A.box.style.height = `${Math.round(A.h * 0.62)}px`;
      }
    }
    const alive = () => [...actors.values()].filter(A => !A.f.dead && !A.f.boxed);
    /** Posición de cualquier mascota (BunnyBuddy = 'main'). */
    const posOf = id => (id === 'main' ? api.mainX() : actors.has(id) ? actors.get(id).x : null);
    const awake = id => (id === 'main' ? api.mainAlive() && api.mainAwake() : actors.has(id) && !actors.get(id).f.dead && !actors.get(id).f.boxed);

    function goTo(A, id, then, fast, gap, shy) {
      A.goal = { id, then, fast, gap, shy, until: performance.now() + 9000 };
    }
    function kick() { if (!raf && api.visible()) { let last = performance.now(); const step = now => { raf = 0; if (!stage.isConnected || !api.visible()) return; frame(now, Math.min(0.05, (now - last) / 1000)); last = now; raf = requestAnimationFrame(step); }; raf = requestAnimationFrame(step); } }
    function frame(now, dt) {
      const w = W(), wx = api.weaponX ? api.weaponX() : null;
      for (const A of actors.values()) {
        if (!A.f.dead && !A.f.boxed && (A.held || A.flung || A.bed)) { physics(A, now, dt, w); continue; }
        if (A.f.dead || A.f.boxed) { A.el.style.left = `${A.x}px`; A.el.style.transform = 'translateX(-50%)'; continue; }
        lifeFx(A, now);
        if (A.f.sick && (A.f.fever || 0) >= 75) {   // 🥵 desmayado: tirado en el piso, no camina
          A.goal = null; A.fetch = null; A.jump = 0; A.tilt = 0;
          A.el.style.left = `px`; A.el.style.transform = 'translate(-50%, 0) rotate(0deg)'; A.img.style.transform = `scaleX(${-A.face})`;
          if (now > (A.zT || 0)) { A.zT = now + 2200; fx(A.x, floor() - A.h * 0.5, '🌡'); }
          continue;
        }
        // ⏱ ningún susto dura más de ~15 s; la tristeza ~15 s (más si sufrió mucho maltrato)
        if (A.scared > now + 15000) A.scared = now + 15000;
        if ((A.trauma || 0) > now + 15000) A.trauma = now + 15000;
        if (A.fear && A.fear.until > now + 15000) A.fear.until = now + 15000;
        { const cap = 15000 + Math.min(45000, (A.abuse || 0) * 3000); if (A.sad > now + cap) A.sad = now + cap; }
        if (A.abuse && now > (A.abuseT || 0)) { A.abuse = Math.max(0, A.abuse - 1); A.abuseT = now + 10000; }
        const half = A.h * 0.3;
        let speed = (A.f.mini ? 105 : 85) * (now < A.sad ? 0.45 : 1) * (A.f.sick ? 0.6 : 1) * (now < (A.dizzyT || 0) ? 0.3 : 1) * (now < (A.queasy || 0) ? 0.8 : 1) * (A.f.preg ? 0.6 : 1);   // 🤰 embarazado: más lento
        // ¿A quién está evitando? (enojados se alejan uno del otro)
        let avoidX = null;
        for (const [id, t] of A.angry) {
          if (t < now) { A.angry.delete(id); if (awake(id) && Math.random() < 0.6) A.forgive = id; continue; }
          const px = posOf(id); if (px != null && Math.abs(px - A.x) < 170) avoidX = px;
        }
        const mourning = A.mourn && now < A.mourn.until, trauma = now < (A.trauma || 0);
        if (A.mourn && !mourning) A.mourn = null;
        const jailed = A.jailX != null;
        if (A.hunt && (now > A.hunt.until || !awake(A.hunt.id) || jailed || A.f.hp < 35 || (A.f.food || 0) >= 85)) { A.hunt = null; }   // con poca vida (le pegaste) o ya lleno: deja de atacar
        // 😈 Caníbal: persigue a su presa (alguien con quien no tiene vínculo) y la ataca
        if (A.hunt) {
          const px = posOf(A.hunt.id), side = A.x < px ? -1 : 1;
          A.target = Math.max(half, Math.min(w - half, px + side * (A.h * 0.35))); speed = 210;
          if (Math.abs(A.target - A.x) < 10 && now > (A.biteT || 0)) {
            A.biteT = now + 2500; A.face = px > A.x ? 1 : -1;   // muerde de a poco: tarda un rato en matarlo
            if (A.hunt.id === 'main') { if (api.hurtMain) Promise.resolve(api.hurtMain(4, A)).then(d => { if (d) sated(A); }); }
            else { const V = actors.get(A.hunt.id); if (V) hurtFriend(V, 4, null, { ic: '🩸', blood: 10, by: A.id }); }
            A.f.food = clamp((A.f.food || 0) + 4); A.f.blood = clamp((A.f.blood || 0) + 4);   // se mancha el pelaje
            clearTimeout(A.biteSaveT); A.biteSaveT = setTimeout(() => saveFriend(A.id, { food: A.f.food, blood: A.f.blood }), 1200);
            if (Math.random() < 0.3) say(A, ['😈', 'ñam…', '¡grrr!'][Math.floor(Math.random() * 3)], 1000);
          }
        }
        // 🔪 tenés un arma en la mano: se alejan (no muy rápido, así los alcanzás)
        else if (wx != null && !A.f.cannibal && !jailed && Math.abs(wx - A.x) < A.h * 1.6 + 60) {
          let d = Math.sign(A.x - wx) || 1; if ((A.x <= half + 3 && d < 0) || (A.x >= w - half - 3 && d > 0)) d = 0;
          A.target = A.x + d * 60; speed = 95; A.goal = null; A.fetch = null;
          if (!A.wFear) { A.wFear = true; setMark(A, '😨', 2000); A.markAuto = false; if (Math.random() < 0.5) say(A, ['¡eso no! 😨', '¡alejá eso! 😰', '😨 …'][Math.floor(Math.random() * 3)], 1500); }
        }
        // 😨 Vio a otro pet matar: le huye a ese pet (y le cuesta unos segundos volver a confiar)
        else if (A.fear && now < A.fear.until && posOf(A.fear.id) != null && Math.abs(posOf(A.fear.id) - A.x) < 300) {
          A.target = posOf(A.fear.id) < A.x ? w - half : half; speed = 230;
        }
        // De luto: va hasta la lápida y llora al lado
        else if (mourning) {
          const tx = A.mourn.x, side = A.x < tx ? -1 : 1;
          A.target = Math.max(half, Math.min(w - half, tx + side * (A.h * 0.42 + 12))); speed = 60;
          if (Math.abs(A.target - A.x) < 6) {
            A.face = tx > A.x ? 1 : -1;
            if (now > (A.tearT || 0)) { A.tearT = now + rnd(500, 900); fx(A.x + A.face * A.h * 0.12 + rnd(-6, 6), headY(A) + A.h * 0.35, '💧'); }
            if (now > (A.sobT || 0)) { A.sobT = now + rnd(5000, 8000); say(A, ['😭', 'snif… snif…', '¿por qué…?', '😢 te extraño'][Math.floor(Math.random() * 4)], 2200); if (DX.bunnySound && Math.random() < 0.5) DX.bunnySound.sfx('cry'); }
          }
        }
        // Asustado de vos: se aleja del cursor (si te vio matar a alguien, de mucho más lejos)
        else if (now < A.scared && api.cursorX() != null && Math.abs(api.cursorX() - A.x) < (trauma ? 280 : 150)) { A.target = api.cursorX() < A.x ? w - half : half; speed = trauma ? 240 : 190; }
        // 💕 en pleno mating (5 s): se quedan quietitos
        else if (now < (A.mating || 0)) { A.target = A.x; speed = 0; }
        // 📖 leyendo: se queda quieto
        else if (now < (A.read || 0)) { A.target = A.x; speed = 0; }
        // 🛏 le sacaste la frazada: la va a buscar (igual que BunnyBuddy), la lleva a la cama y se vuelve a acostar
        else if (A.qWant && !jailed) { const q = quiltStep(A, now, half, w); if (q != null) speed = q; }
        // 🎾🧸 va a buscar la pelota (y la patea) o el peluche que quedó en el piso
        else if (A.fetch && now < A.fetch.until && !jailed) {
          const t = A.fetch.kind === 'ball' ? api.ballPos && api.ballPos() : api.teddyPos && api.teddyPos();
          if (!t) A.fetch = null;
          else {
            A.target = Math.max(half, Math.min(w - half, t.x)); speed = A.fetch.kind === 'ball' ? 200 : 150;
            if (Math.abs(t.x - A.x) < A.h * 0.3) {
              if (A.fetch.kind === 'ball') { if (t.carried && Math.random() < 0.5) { A.fetch = null; fight(A, 'main', '¡Prestame la pelota!'); } else if (t.y > floor() - A.h * 0.9) { const rival = [...actors.values()].find(O => O !== A && O.fetch && O.fetch.kind === 'ball' && !O.f.dead && Math.abs(O.x - A.x) < A.h * 1.3);
                if (rival && (!known(A.id, rival.id) || rel(A.id, rival.id) < 45) && Math.random() < 0.45) { rival.fetch = null; A.fetch = null; fight(A, rival.id, '¡Es mi pelota!'); A.until = now + 800; }
                else { const pal = [...actors.values()].find(O => O !== A && !O.f.dead && !O.f.boxed && !O.bed && known(A.id, O.id) && rel(A.id, O.id) >= 70 && Math.abs(O.x - A.x) < 400);
                const dir = pal ? Math.sign(pal.x - A.x) || 1 : Math.random() < 0.7 ? A.face : -A.face; api.kickBall(dir); A.jv = 220; funBump(A, 3);
                if (pal) { say(A, '¡pasala! 💚', 1300); pal.fetch = { kind: 'ball', until: now + 9000 }; bumpRel(A.id, pal.id, 1); } say(A, ['¡ahí va! ⚽', '¡pum!', '¡wiii!', '🎾'][Math.floor(Math.random() * 4)], 1200); A.fetch = Math.random() < 0.6 ? { kind: 'ball', until: now + 9000 } : null; A.until = now + 600; } } }
              else { if (api.grabTeddyPet(A.id)) gotTeddy(A); A.fetch = null; }
            }
          }
        }
        else if (A.bedTrip && !jailed) {   // 💕🥱 se va solito a la cama (con su pareja)
          const bi = bedInfo(A.bedTrip.key);
          if (!bi || now > A.bedTrip.until) A.bedTrip = null;
          else {
            A.target = Math.max(half, Math.min(w - half, bi.x)); speed *= 1.1;
            if (Math.abs(bi.x - A.x) < 12) { const k = A.bedTrip.key; A.bedTrip = null; toBed(A, { key: k, w: pbW() }); }
          }
        }
        else if (A.goal) {
          const px = posOf(A.goal.id);
          if (px == null || now > A.goal.until || !awake(A.goal.id)) A.goal = null;
          else {
            const side = A.x < px ? -1 : 1, want = px + side * (A.goal.gap || (A.h * 0.45 + 18));
            A.target = Math.max(half, Math.min(w - half, want)); speed = A.goal.fast ? 230 : A.goal.shy ? speed * 0.6 : speed * 1.2;
            if (Math.abs(A.target - A.x) < 6) { const g = A.goal; A.goal = null; A.face = px > A.x ? 1 : -1; try { g.then && g.then(); } catch (e) { console.error(e); } A.until = now + rnd(1500, 3000); }
          }
        } else if (avoidX != null) { A.target = avoidX < w / 2 ? w - half : half; }
        else if (A.forgive) { const id = A.forgive; A.forgive = null; forgive(A, id); }
        else if (careFollow(A, now, half, w)) { /* 💞 sigue a su pareja embarazada a todos lados */ }
        else if (now > A.until) {
          if (A.f.preg && Math.random() < 0.6) { A.target = A.x; A.until = now + rnd(6000, 12000); if (Math.random() < 0.25) say(A, ['uff… 😮‍💨', 'qué cansancio… 🥱', 'me quedo acá un ratito 😌'][Math.floor(Math.random() * 3)], 1600); }   // 🤰 más vago
          else { A.target = rnd(half, w - half); A.until = now + rnd(2500, 7000) * (A.f.preg ? 2 : 1); if (!A.f.preg && Math.random() < 0.25) A.jv = 260; }
        }
        if (jailed) { A.target = Math.max(A.jailX - A.jailR, Math.min(A.jailX + A.jailR, A.target)); A.x = Math.max(A.jailX - A.jailR, Math.min(A.jailX + A.jailR, A.x)); }   // 🚧 en el corralito
        if (A.wFear && (wx == null || Math.abs(wx - A.x) > A.h * 1.6 + 90)) A.wFear = false;
        const dx = A.target - A.x;
        if (Math.abs(dx) > 3) { A.x += Math.sign(dx) * Math.min(Math.abs(dx), speed * dt); A.face = dx > 0 ? 1 : -1; }
        A.jump = Math.max(0, A.jump + A.jv * dt); A.jv = A.jump > 0 || A.jv > 0 ? A.jv - 1300 * dt : 0;
        const walking = Math.abs(dx) > 3, bob = walking ? Math.abs(Math.sin(now / 95)) * 4 : 0;
        if (A.fear && now >= A.fear.until) { const fid = A.fear.id; A.fear = null; if (Math.random() < 0.5) say(A, '…bueno… 😟', 1500); void fid; }
        const shake = now < A.scared || (A.fear && now < A.fear.until) ? (trauma ? rnd(-3.5, 3.5) : rnd(-2, 2)) : 0;
        A.el.style.left = `${A.x}px`;
        A.el.style.transform = `translate(calc(-50% + ${shake.toFixed(1)}px), ${(-A.jump - bob).toFixed(1)}px)`;
        A.img.style.transform = `scaleX(${-A.face})`; A.blood.style.transform = `translateX(-50%) scaleX(${-A.face})`;
        A.el.classList.toggle('sad', now < A.sad); A.el.classList.toggle('scared', now < A.scared);
        carryToys(A, now);
        if (A.read && now >= A.read) { A.read = 0; if (A.pose === 'read') setPose(A, null); say(A, '¡qué lindo libro! 📖', 1500); }
        if (!A.mark.textContent || A.markAuto) { const m = mourning ? '😭' : (A.fear && now < A.fear.until) ? '😨' : trauma ? '😱' : now < A.scared ? '😰' : now < A.sad ? '😢' : A.angry.size ? '😤' : ''; A.mark.textContent = m; A.markAuto = true; }
      }
      paintQuilts();   // 🛏 las frazadas (una por cama) siguen a los que duermen / al que la lleva
      if (now > nextSocial) { nextSocial = now + rnd(4500, 9000); social(now); }
    }

    /* ---------- vida social ---------- */
    function pickPartner(A) {
      const opts = alive().filter(B => B !== A).map(B => B.id);
      if (api.mainAlive()) opts.push('main', 'main');   // un poco más seguido con BunnyBuddy
      return opts.length ? opts[Math.floor(Math.random() * opts.length)] : null;
    }
    function social(now) {
      // 😈 Los caníbales salen a cazar (a alguien con quien no tienen vínculo)
      for (const H of alive()) {
        if (!H.f.cannibal || H.jailX != null || H.hunt || now < H.scared || (H.f.food != null ? H.f.food : 70) >= 40 || H.f.hp < 35 || Math.random() > 0.55) continue;   // caza solo con hambre (y si no está muy lastimado)
        const prey = preyOf(H.id);
        if (prey) { H.hunt = { id: prey, until: now + 20000 }; H.goal = null; setMark(H, '😈', 2500); H.markAuto = false; say(H, '😈', 1500); }
      }
      // 🎾🧸 juguetes: la pelota suelta o el peluche en el piso los tienta
      for (const A of alive()) {
        if (A.goal || A.hunt || A.fetch || A.bed || A.held || A.flung || now < (A.read || 0) || A.jailX != null || now < A.scared || now < A.sad || (A.fear && now < A.fear.until) || (A.mourn && now < A.mourn.until)) continue;
        if (api.ballPos && api.ballPos() && Math.random() < 0.6) A.fetch = { kind: 'ball', until: now + 9000 };
        else if (api.teddyPos && api.teddyPos() && !(api.teddyHolder && api.teddyHolder()) && Math.random() < 0.3) A.fetch = { kind: 'teddy', until: now + 10000 };
      }
      // 🧸 alguien tiene el peluche: los demás lo quieren (pasárselo, pedirlo, pelearse o robárselo)
      const tH = api.teddyHolder && api.teddyHolder(), mH = api.mainHasTeddy && api.mainHasTeddy();
      if ((tH || mH) && Math.random() < 0.4) {
        const hId = tH || 'main';
        const cands = alive().filter(B => B.id !== hId && !B.goal && !B.fetch && !B.bed && !B.hunt && !B.held && !B.flung && B.jailX == null && now > B.scared && now > B.sad && !(now < (B.read || 0)) && (known(B.id, hId) || Math.random() < 0.4)).map(B => B.id);
        if (hId !== 'main' && api.mainAlive() && api.mainAwake() && Math.random() < 0.35) cands.push('main');
        if (cands.length) {
          const w = cands[Math.floor(Math.random() * cands.length)];
          if (w === 'main') { const H = actors.get(hId); if (H && !H.bed && !H.held) { goTo(H, 'main', () => toyMeet('main', hId)); return; } }
          else { goTo(actors.get(w), hId, () => toyMeet(w, hId)); return; }
        }
      }      if (nursery(now)) return;
      const list = alive().filter(A => !(now < (A.read || 0)) && !A.goal && !A.hunt && !A.fetch && !A.bed && !A.qWant && !(now < (A.mating || 0)) && A.jailX == null && now > A.scared && !(A.mourn && now < A.mourn.until)
        && !(A.f.preg && Math.random() < 0.6) && !careMom(A));   // 🤰 el embarazado es más vago · 💞 el que lo cuida no se separa
      if (!list.length) return;
      const A = list[Math.floor(Math.random() * list.length)], p = pickPartner(A);
      if (!p || A.angry.has(p) || (A.fear && now < A.fear.until && A.fear.id === p)) return;
      if (p === 'main' && !api.mainAwake()) { if (known(A.id, 'main') && Math.random() < 0.5) goTo(A, 'main', () => { const x = posOf('main'); fx(x, floor() - bunH() * 0.6, '💗'); say(A, 'shh… 💤'); }); return; }
      // Todavía no se conocen: cada uno en lo suyo; de vez en cuando, curiosidad tímida
      if (!known(A.id, p)) { if (now > A.sad && Math.random() < 0.4) curious(A, p); return; }
      const aff = rel(A.id, p), toy = p === 'main' ? api.mainToy() : null, obey = now < A.obey;
      if (now < A.sad) { if (aff >= 50 && Math.random() < 0.3) goTo(A, p, () => { say(A, '…'); hug(A, p, 1); }); return; }   // de luto / triste: no quiere jugar
      if (p !== 'main' && actors.get(p) && now < actors.get(p).sad) { goTo(A, p, () => { say(A, 'ya va a pasar… 💚'); hug(A, p, 2); }); return; }   // el otro está de luto: lo consuela
      if (toy === 'teddy' && !obey) { goTo(A, p, () => toyMeet(A.id, 'main')); return; }
      if (toy && !obey) {
        if (aff >= 55) goTo(A, p, () => share(A, p, toy));
        else goTo(A, p, () => fight(A, p, toy === 'ball' ? '¡Es mía la pelota!' : '¡Prestame el peluche!'));
        return;
      }
      if (aff >= 75 && !family(A.id, p) && Math.random() < 0.55) { goTo(A, p, () => love(A, p)); return; }   // entre familia: cariño sí, novios no
      if (aff < 35 && !obey && Math.random() < 0.35) { goTo(A, p, () => fight(A, p, ['¡Correte!', '¡Ese lugar es mío!', 'hmph!'][Math.floor(Math.random() * 3)])); return; }
      goTo(A, p, () => hug(A, p, 4));
    }
    /* ---------- 🧸 el peluche entre pets (y BunnyBuddy): se lo pasan si se quieren, si no… se pelean o se lo roban ---------- */
    const teddyOf = id => (id === 'main' ? !!(api.mainHasTeddy && api.mainHasTeddy()) : !!(api.teddyHolder && api.teddyHolder() === id));
    function sayAny(id, t, ms) { if (id === 'main') { if (api.sayMain) api.sayMain(t); } else { const A = actors.get(id); if (A) say(A, t, ms || 1900); } }
    function funAny(id, d) { if (id === 'main') api.bumpMain('fun', d); else funBump(actors.get(id), d); }
    function passTeddy(from, to) {
      if (to === 'main') { if (api.teddyToMain) api.teddyToMain(); }
      else {
        const A = actors.get(to); if (!A) return;
        if (from === 'main') api.teddyFromMain(to); else api.teddyPassPet(to);
        A.teddyUntil = performance.now() + rnd(15000, 30000);
      }
      const x = posOf(to); if (x != null) fx(x, floor() - bunH() * 0.8, '🧸');
    }
    /** w quiere el peluche que tiene hId */
    function toyMeet(w, hId) {
      if (!teddyOf(hId) || !awake(w)) return;
      const kn = known(w, hId), aff = rel(w, hId);
      sayAny(w, ['¿me prestás el peluche? 🥺', '¿me lo das un ratito?', '🧸… ¿porfa?'][Math.floor(Math.random() * 3)]);
      setTimeout(() => {
        if (!teddyOf(hId) || !awake(w)) return;
        if (kn && aff >= 70) {   // se quieren mucho: se lo pasa contento
          sayAny(hId, ['¡tomá! 💚', '¡dale, jugá vos! 💚', 'compartimos 💚'][Math.floor(Math.random() * 3)]);
          passTeddy(hId, w); bumpRel(w, hId, 4); funAny(w, 8); funAny(hId, 3);
          const b = { x: ((posOf(w) || 0) + (posOf(hId) || 0)) / 2, y: floor() - bunH() * 0.75 }; fx(b.x, b.y, '🤝');
        } else if (!kn || aff < 45) {   // no se conocen / no se quieren: pelea y capaz se lo roba
          const actor = w !== 'main' ? actors.get(w) : actors.get(hId);
          if (actor && Math.random() < 0.65) fight(actor, w !== 'main' ? hId : 'main', w !== 'main' ? '¡Dámelo!' : '¡Es mío!');
          if (Math.random() < 0.5) {
            passTeddy(hId, w); sayAny(w, ['¡ja! ¡ahora es mío! 😜', '¡mío! 😝'][Math.floor(Math.random() * 2)]);
            setTimeout(() => sayAny(hId, ['¡devolvémelo! 😭', '¡ladrón! 😠', '¡era mío! 😢'][Math.floor(Math.random() * 3)]), 700);
            funAny(hId, -10); funAny(w, 5); bumpRel(w, hId, -6);
            if (hId !== 'main') { const H = actors.get(hId); if (H) { setMark(H, '😭', 2500); H.markAuto = false; } }
          } else sayAny(hId, ['¡no! ¡es mío! 😤', '¡ni loco! 😤'][Math.floor(Math.random() * 2)]);
        } else if (Math.random() < 0.5) { sayAny(hId, 'bueno… tomá 🙂'); passTeddy(hId, w); funAny(w, 6); bumpRel(w, hId, 2); }
        else sayAny(hId, 'ahora no 😒');
      }, 1000);
    }    /* ---------- 🤱😏 los grandes con los chiquitos ajenos (no sus hijos): maternales o bullies ---------- */
    const isBaby = A => !!A && gOf(A.f) < 1 && !A.f.dead && !A.f.boxed;
    const ownKid = (adult, baby) => (baby.f.parents || []).includes(adult.id);
    function stanceOf(A) {
      if (A.f.stance) return A.f.stance;
      const s = Math.random() < (A.f.cannibal ? 0.7 : 0.4) ? 'bully' : 'maternal';
      A.f.stance = s; saveFriend(A.id, { stance: s });
      return s;
    }
    function nursery(now) {
      const bigs = alive().filter(A => gOf(A.f) >= 1 && !A.goal && !A.hunt && !A.fetch && !A.bed && !A.held && !A.flung && A.jailX == null && now > A.scared && now > A.sad && !(now < (A.read || 0)));
      for (const A of bigs) {
        const kids = alive().filter(B => isBaby(B) && !ownKid(A, B) && !B.bed && !B.held && Math.abs(B.x - A.x) < 450);
        if (!kids.length || Math.random() > 0.35) continue;
        const K = kids[Math.floor(Math.random() * kids.length)], st = stanceOf(A);
        if (st === 'maternal') goTo(A, K.id, () => {   // 🤱 lo cuida como si fuera suyo
          if (!isBaby(K)) return;
          const b = between(A, K.id); for (let i = 0; i < 3; i++) setTimeout(() => fx(b.x + rnd(-12, 12), b.y, '💗'), i * 200);
          say(A, ['¿estás bien, chiquito? 💚', 'vení que te cuido 🤱', '¿tenés hambre, bebé?', 'qué lindo que sos 💚'][Math.floor(Math.random() * 4)], 2200);
          setTimeout(() => say(K, ['¡te quielo! 💚', '¡hihi!', '¡upa!'][Math.floor(Math.random() * 3)], 1600), 900);
          bumpRel(A.id, K.id, 4, { k: Math.max(((relRec(A.id, K.id) || {}).k || 0) + 1, 0) }); funBump(K, 6); funBump(A, 3);
          if (now < K.sad) K.sad = 0;
          if (api.teddyHolder && api.teddyHolder() === A.id && Math.random() < 0.5) { passTeddy(A.id, K.id); say(A, 'tomá, jugá vos 🧸', 1600); }
        }, false, A.h * 0.45 + 10);
        else goTo(A, K.id, () => {   // 😏 lo molesta
          if (!isBaby(K)) return;
          say(A, ['¡correte, enano! 😏', 'jaja, qué chiquito 😏', '¡bu! 😜', 'esto es mío, bebé 😏'][Math.floor(Math.random() * 4)], 2000);
          const d = Math.sign(K.x - A.x) || 1;
          K.flung = true; K.soft = true; K.vx = d * rnd(140, 220); K.jv = 220; K.jump = Math.max(K.jump || 0, 4);   // un empujoncito (no lo lastima)
          setTimeout(() => { say(K, ['¡buaaa! 😭', '¡malo! 😢', '¡mamá! 😭'][Math.floor(Math.random() * 3)], 1800); setMark(K, '😢', 2500); K.markAuto = false; }, 500);
          K.sad = Math.max(K.sad || 0, performance.now() + 12000); funBump(K, -8); funBump(A, 2); bumpRel(A.id, K.id, -5);
          if (api.teddyHolder && api.teddyHolder() === K.id) { passTeddy(K.id, A.id); }   // le saca el peluche
          // 🤱 un grande maternal que lo vio sale a defenderlo
          const mom = alive().find(M => M !== A && gOf(M.f) >= 1 && (ownKid(M, K) || M.f.stance === 'maternal') && Math.abs(M.x - K.x) < 500 && !M.bed && !M.held);
          if (mom) setTimeout(() => goTo(mom, A.id, () => { fight(mom, A.id, ['¡dejalo en paz!', '¡con los chiquitos no!', '¡metete con alguien de tu tamaño!'][Math.floor(Math.random() * 3)]); }, true), 700);
        }, false, A.h * 0.4 + 6);
        return true;
      }
      return false;
    }    /** 👀 Curiosidad tímida: se acerca un poco (cada vez un poquito más), lo mira y se va; el otro se sorprende. */
    function curious(A, p) {
      const r = relRec(A.id, p), k = (r && r.k) || 0;
      const gap = k >= 4 ? A.h * 0.55 + 22 : k >= 2 ? rnd(85, 120) : rnd(120, 170);
      goTo(A, p, () => {
        const px = posOf(p); if (px == null) return;
        A.face = px > A.x ? 1 : -1;
        setMark(A, k >= 4 ? '😳' : ['👀', '❔'][Math.floor(Math.random() * 2)], 1800); A.markAuto = false;
        if (Math.random() < 0.55) say(A, k >= 4 ? ['…hola 👋', '¿jugamos? …no, mejor no', 'hehe…'][Math.floor(Math.random() * 3)] : ['¿…?', '…', '¿quién sos?', 'hmm…'][Math.floor(Math.random() * 4)], 1600);
        if (k >= 4) fx((A.x + px) / 2, floor() - A.h * 0.7, '👃');
        // el otro lo nota
        if (p === 'main') { if (api.noticeMain) api.noticeMain(A.x); }
        else { const B = actors.get(p); if (B && !B.goal) { B.face = A.x > B.x ? 1 : -1; setMark(B, Math.random() < 0.5 ? '❗' : '😳', 1500); B.markAuto = false; if (Math.random() < 0.5) { B.target = Math.max(B.h * 0.3, Math.min(W() - B.h * 0.3, B.x + (B.x < A.x ? -1 : 1) * rnd(40, 90))); B.until = performance.now() + 2500; } } }
        // y se va tímido
        setTimeout(() => { A.target = Math.max(A.h * 0.3, Math.min(W() - A.h * 0.3, A.x + (A.x < px ? -1 : 1) * rnd(70, 160))); A.until = performance.now() + rnd(3000, 5000); }, 1100);
        bumpRel(A.id, p, 1.5, { k: k + 1 });
      }, false, gap, true);
    }
    /** La presa más cercana de un caníbal: alguien con quien no tiene vínculo (y que no esté en el corralito). */
    function preyOf(id) {
      const x0 = posOf(id); if (x0 == null) return null;
      const c = alive().filter(B => B.id !== id && B.jailX == null).map(B => B.id);
      if (id !== 'main' && api.mainAlive() && api.mainAwake() && !(api.mainJailed && api.mainJailed())) c.push('main');
      const ok = c.filter(o => !(known(id, o) && rel(id, o) >= 40));
      ok.sort((a, b) => Math.abs(posOf(a) - x0) - Math.abs(posOf(b) - x0));
      return ok[0] || null;
    }
    /* 🚧 Corralito: el que está adentro no sale (ni caza); los otros lo visitan y de a poco se hacen amigos */
    let jail = null;
    function setJail(id, x, r) {
      clearJail();
      jail = { id, x, told: false };
      const A = actors.get(id); if (A) { A.jailX = x; A.jailR = r; A.hunt = null; A.goal = null; }
    }
    function clearJail() { if (jail) { const A = actors.get(jail.id); if (A) { A.jailX = null; } } jail = null; }
    const jailIv = setInterval(async () => {
      if (!stage.isConnected) { clearInterval(jailIv); return; }
      if (!jail || !api.visible()) return;
      const now = performance.now();
      const others = alive().filter(B => B.id !== jail.id).map(B => B.id);
      if (jail.id !== 'main' && api.mainAlive()) others.push('main');
      for (const o of others) { const r = relRec(jail.id, o); await bumpRel(jail.id, o, 3, { k: ((r && r.k) || 0) + 1 }); }
      const vis = alive().filter(B => B.id !== jail.id && !B.goal && !B.hunt && now > B.scared);
      if (vis.length) curious(vis[Math.floor(Math.random() * vis.length)], jail.id);
      if (others.length && !jail.told && others.every(o => known(jail.id, o) && rel(jail.id, o) >= 55)) {
        jail.told = true;
        const nm = jail.id === 'main' ? mainName() : ((actors.get(jail.id) || { f: {} }).f.name || 'tu pet');
        DX.ui.toast(`🤝 ¡${nm} ya se hizo amigo de todos! Ya lo podés sacar del corralito (tocá la cerca).`, 'ok');
      }
    }, 12000);
    function between(A, p) { const px = posOf(p); return { x: (A.x + (px != null ? px : A.x)) / 2, y: floor() - A.h * 0.75 }; }
    /** Se acarician */
    function hug(A, p, d) {
      const b = between(A, p);
      for (let i = 0; i < 3; i++) setTimeout(() => fx(b.x + rnd(-14, 14), b.y + rnd(-10, 6), '💗'), i * 220);
      if (DX.bunnySound) DX.bunnySound.sfx('pet');
      bumpRel(A.id, p, d); funBump(A, 2);
      if (p === 'main') { api.bumpMain('fun', 2); api.petMain(); }
      else { const B = actors.get(p); if (B) { say(B, '♪'); funBump(B, 2); } }
    }
    function share(A, p, toy) {
      const b = between(A, p);
      fx(b.x, b.y - 10, toy === 'ball' ? '🎾🤝' : '🧸🤝');
      say(A, '¿jugamos juntos?');
      bumpRel(A.id, p, 5); api.bumpMain('fun', 3);
      if (DX.bunnySound) DX.bunnySound.sfx('teddy');
    }
    /** Pelea: nube de polvo, se enojan y se evitan un rato */
    function fight(A, p, line) {
      const b = between(A, p);
      const cloud = h('div.as-fight', { 'aria-hidden': 'true' }, h('span', '💢'), h('span', '💥'), h('span', '⭐'));
      Object.assign(cloud.style, { left: `${b.x}px`, top: `${b.y - 10}px` }); stage.append(cloud); setTimeout(() => cloud.remove(), 1600);
      say(A, line);
      if (DX.bunnySound) DX.bunnySound.sfx('angry');
      const until = performance.now() + rnd(20000, 35000);
      A.angry.set(p, until);
      if (p === 'main') api.angryMain(2600); else { const B = actors.get(p); if (B) { B.angry.set(A.id, until); setMark(B, '💢', 2500); B.markAuto = false; } }
      setMark(A, '💢', 2500); A.markAuto = false;
      bumpRel(A.id, p, -10); funBump(A, -4); if (p === 'main') api.bumpMain('fun', -3); else funBump(actors.get(p), -4);
    }
    function forgive(A, p) {
      goTo(A, p, () => {
        const b = between(A, p); fx(b.x, b.y - 8, '🤝');
        say(A, ['perdón…', 'amigos otra vez?', 'ya fue 💚'][Math.floor(Math.random() * 3)]);
        bumpRel(A.id, p, 8);
        if (p !== 'main') { const B = actors.get(p); if (B) B.angry.delete(A.id); }
      });
    }
    /** Enamorados 💕 (y a veces… ¡un bebé!) */
    async function love(A, p) {
      const b = between(A, p);
      for (let i = 0; i < 5; i++) setTimeout(() => fx(b.x + rnd(-20, 20), b.y + rnd(-14, 8), i % 2 ? '💕' : '💗'), i * 180);
      if (DX.bunnySound) DX.bunnySound.sfx('teddy');
      const was = lovers(A.id, p), rec0 = relRec(A.id, p);
      const r = await bumpRel(A.id, p, 3, rel(A.id, p) >= 85 ? { l: true, ls: (rec0 && rec0.ls) || Date.now() } : null);
      const pName = p === 'main' ? mainName() : (actors.get(p) || { f: {} }).f.name;
      if (r.l && !was) DX.ui.toast(`💘 ¡${A.f.name} y ${pName} se enamoraron!`, 'ok');
      // 🍼 Un bebé tarda: ~24 h de novios (y los dos tienen que ser grandes)
      if (r.l && Date.now() - (r.ls || Date.now()) >= BABY_MS && Math.random() < 0.5) mate(A, p, false);
    }
    /** ¿Son familia directa? (hermanos, padres e hijos, abuelos y nietos) */
    function family(a, b) {
      const par = id => (id === 'main' ? [] : ((friends().find(f => f.id === id) || {}).parents || []));
      const pa = par(a), pb = par(b);
      if (pa.includes(b) || pb.includes(a)) return true;                                   // padre / hijo
      if (pa.some(x => pb.includes(x))) return true;                                       // hermanos
      if (pa.some(x => par(x).includes(b)) || pb.some(x => par(x).includes(a))) return true; // abuelo / nieto
      return false;
    }
    const adult = id => (id === 'main' ? true : !!actors.get(id) && gOf(actors.get(id).f) >= 1);
    /** 🤰 ¿Está embarazado? (BunnyBuddy nunca: si el pet se cruza con él, el que queda embarazado es el pet) */
    const pregOf = id => (id === 'main' ? null : (actors.get(id) && actors.get(id).f.preg) || null);
    /** 💕 Mating: dura 5 segundos y NO nace el bebé enseguida: uno de los dos (cualquiera) queda embarazado.
        forced = los pusiste a dormir juntos en la cama. Entre familia: con asco, y el bebé puede nacer mal.
        Devuelve el id del que quedó embarazado (o null). */
    async function mate(A, p, forced) {
      if (!adult(A.id) || !adult(p)) { if (forced) say(A, '…💤', 1500); return null; }   // los chiquitos todavía no
      if (pregOf(A.id) || pregOf(p)) { if (forced) say(A, '💤', 1200); return null; }     // embarazado: no hay mating
      if (A.mating > performance.now() || (p !== 'main' && actors.get(p) && actors.get(p).mating > performance.now())) return null;
      const fam = family(A.id, p);
      if (fam && !forced) return null;   // entre familia no quieren
      const B = p === 'main' ? null : actors.get(p);
      const end = performance.now() + MATE_MS;
      A.mating = end; if (B) B.mating = end;
      A.goal = null; A.fetch = null; if (B) { B.goal = null; B.fetch = null; }
      const where = () => { if (A.bed) { const bi = bedInfo(A.bed.key); if (bi) return { x: bi.x, y: floor() - bi.lift - A.h * 0.35 }; } return between(A, p); };
      if (fam) {   // los obligaste: lo hacen… con asco
        say(A, ['🤢 ¡ugh!', '🤢 …no…', '🤮'][Math.floor(Math.random() * 3)], 2500);
        bumpRel(A.id, p, -4);   // la relación baja un poquito… lo que más baja es la diversión
        disgust(A); A.sad = Math.max(A.sad, performance.now() + 150000); funBump(A, -30);
        if (p === 'main') { if (api.bumpMain) api.bumpMain('fun', -25); } else if (B) { disgust(B); B.sad = Math.max(B.sad, performance.now() + 150000); funBump(B, -30); }
      }
      if (DX.bunnySound) DX.bunnySound.sfx('teddy');
      // 💕 5 segundos de corazoncitos (o de 🤢 si son familia)
      const HEARTS = fam ? ['🤢', '💔'] : ['💕', '💗', '❤️', '💞'];
      for (let i = 0; i < Math.round(MATE_MS / 250); i++) setTimeout(() => { const c = where(); fx(c.x + rnd(-A.h * 0.5, A.h * 0.5), c.y + rnd(-14, 8), HEARTS[i % HEARTS.length], 'love'); }, i * 250);
      await new Promise(r => setTimeout(r, MATE_MS));
      A.mating = 0; if (B) B.mating = 0;
      if (A.f.dead || A.f.boxed || (B && (B.f.dead || B.f.boxed))) return null;
      // 🤰 ¿Quién queda embarazado? Cualquiera de los dos
      const momId = p === 'main' ? A.id : (Math.random() < 0.5 ? A.id : p), dadId = momId === A.id ? p : A.id;
      const M = actors.get(momId); if (!M) return null;
      const preg = { t: Date.now(), due: Date.now() + PREG_MS, by: dadId, fam: !!fam };
      M.f.preg = preg; M.el.classList.add('preg');
      await saveFriend(momId, { preg });
      await bumpRel(A.id, p, 0, { ls: Date.now() });   // el próximo, en otras ~24 h
      const c = where(); fx(c.x, c.y - 30, '🤰');
      say(M, ['¡¿eh?! 😳🤰', '…creo que va a venir un bebé 🤰💕', '🤰✨'][Math.floor(Math.random() * 3)], 2400);
      DX.ui.toast(`🤰 ¡${M.f.name} está esperando un bebé de ${nameOf(dadId)}! Va a nacer en unos ${Math.round(PREG_MS / 60000)} minutos. Mientras tanto va a tener más hambre y va a estar más vago.`, 'ok');
      return momId;
    }
    /** 🍼 Ya es hora: nace el bebé (de la mamá/papá embarazado y su pareja). */
    async function giveBirth(M) {
      const preg = M.f.preg; if (!preg) return null;
      if (friends().length >= MAX_PETS) { if (!M.birthWarn) { M.birthWarn = true; DX.ui.toast(`🤰 ${M.f.name} ya tendría que tener a su bebé, pero hay demasiadas mascotas (máx. ${MAX_PETS}). Nace cuando haya lugar.`, 'info'); } return null; }
      const p = preg.by, A = M, fam = !!preg.fam, pName = nameOf(p);
      M.f.preg = null; M.el.classList.remove('preg'); M.birthWarn = false;
      await saveFriend(M.id, { preg: null });
      const b = { x: M.x, y: floor() - M.h * 0.75 };
      for (let i = 0; i < 5; i++) setTimeout(() => fx(b.x + rnd(-20, 20), b.y + rnd(-14, 8), i % 2 ? '💕' : '💗'), i * 180);
      const pf = p === 'main' ? null : friends().find(f => f.id === p);
      const hueP = p === 'main' ? 0 : (pf ? pf.hue : A.f.hue);
      const defect = fam && Math.random() < 0.6 ? (Math.random() < 0.5 ? 'deformed' : 'frail') : '';
      const baby = await addFriend({ name: NAMES_MINI, mini: true, grow: 0, hue: Math.round((A.f.hue + hueP) / 2 + rnd(-25, 25) + 360) % 360, trust: 70, parents: [A.id, p], defect });
      if (!baby) return null;
      await bumpRel(baby.id, A.id, 40); await bumpRel(baby.id, p, 40);
      setTimeout(() => fx(b.x, b.y - 30, '🍼'), 300);
      // 🍼 ¡sorpresa! cartel para ponerle nombre (y vestirlo)
      const extra = defect === 'frail' ? `\n\n(Es el bebé de ${A.f.name} y ${pName}… nació muy enfermito 🤒)` : defect === 'deformed' ? `\n\n(Es el bebé de ${A.f.name} y ${pName}… nació con una malformación 😟)` : `\n\n(Es el bebé de ${A.f.name} y ${pName} 💕)`;
      const ask = () => { const Bb = actors.get(baby.id); if (Bb) welcomeDialog(Bb, 'Pareciera que dos de tus pets se pusieron algo traviesos en algún momento y ahora vinieron con un regalo… ¡sorpresa! ¡Un recién nacido! ¿Cómo le vas a poner?' + extra, '¡Sorpresa!'); else DX.ui.toast(`🍼 ¡${A.f.name} y ${pName} tuvieron un bebé!`, 'ok'); };
      setTimeout(ask, 1200);
      return baby;
    }

    /* ---------- lo que hacés vos ---------- */
    /** Lastimaste a una mascota: los que la quieren la defienden; los demás te tienen miedo y te hacen caso. */
    function witness(victim, by) {
      const now = performance.now(), vx = posOf(victim);
      witness.last = witness.last || {};
      if (now - (witness.last[victim] || 0) < 1800) return;   // motosierra: no reaccionan 2 veces por segundo
      witness.last[victim] = now;
      const list = alive().filter(A => A.id !== victim && A.id !== by).map(A => A.id);
      if (victim !== 'main' && by !== 'main' && api.mainAlive() && api.mainAwake()) list.push('main');
      for (const w of list) {
        const aff = rel(w, victim);
        const isParent = !by && victim !== 'main' && actors.get(victim) && gOf(actors.get(victim).f) < 1 && ((actors.get(victim).f.parents || []).includes(w));
        if (isParent) {   // 🙏 le pegaste a su bebé: te ruega que pares
          if (w === 'main') { if (api.begMain) api.begMain(vx); continue; }
          const A = actors.get(w); A.scared = 0; setMark(A, '🙏', 2500); A.markAuto = false;
          goTo(A, victim, () => {
            say(A, ['¡Por favor, no le pegues! 😭', '¡Dejalo, es mi bebé! 😭', '¡No lo mates, por favor! 🙏', '¡Ya pará, por favor! 😭'][Math.floor(Math.random() * 4)], 2500);
            setMark(A, '😭', 2500); A.markAuto = false; hugVictim(A, victim);
            saveFriend(A.id, { trust: clamp(A.f.trust - 4) });
          }, true);
          continue;
        }
        const wa = w !== 'main' ? actors.get(w) : null, va = victim !== 'main' ? actors.get(victim) : null;
        if ((known(w, victim) && aff >= 40) || (wa && va && !by && gOf(va.f) < 1 && gOf(wa.f) >= 1 && wa.f.stance === 'maternal')) {   // tiene relación (o es maternal con un chiquito): lo va a salvar
          if (w === 'main') { api.protectMain(vx); continue; }
          const A = actors.get(w); setMark(A, '❗', 1500); A.markAuto = false;
          A.scared = 0;
          goTo(A, victim, () => {
            say(A, ['¡Dejalo!', '¡No le pegues!', '¡Basta!', '¡Soltalo!'][Math.floor(Math.random() * 4)], 2200);
            setMark(A, '😠', 2500); A.markAuto = false;
            if (victim === 'main' && api.mainHeld()) api.releaseMain();
            hugVictim(A, victim);
            saveFriend(A.id, { trust: clamp(A.f.trust - 3) });
          }, true);
        } else if (by) {   // lo está lastimando otro pet: le tiene miedo a ESE pet (no a vos)
          if (w === 'main') { api.scaredMain(2000); continue; }
          const A = actors.get(w); const t = actors.get(by);
          if (A.f.cannibal) continue;   // a un caníbal no le impresiona
          A.fear = { id: by, until: now + 6000 }; A.goal = null; setMark(A, '😨', 2000); A.markAuto = false;
          void t;
        } else {           // no tanto: te tiene miedo y te hace más caso
          if (w === 'main') { api.scaredMain(2500); api.obeyMain(180000); continue; }
          const A = actors.get(w); A.scared = now + (A.f.cannibal ? 1200 : 3500); A.obey = now + 180000; A.goal = null;
          setMark(A, '😰', 3000); A.markAuto = false;
          saveFriend(A.id, { trust: clamp(A.f.trust - 2) });
        }
      }
    }
    function hugVictim(A, victim) {
      const b = between(A, victim);
      for (let i = 0; i < 3; i++) setTimeout(() => fx(b.x + rnd(-12, 12), b.y, '💗'), 300 + i * 200);
      if (victim === 'main') api.bumpMain('hurt', -4);
    }
    /** Se murió una mascota delante de los otros:
        · los que tenían un vínculo medio o alto (≥ 40) van a su lápida a llorar y quedan de luto (no quieren jugar)
        · los que no la querían tanto quedan traumados: te vieron matarla; huyen de tu cursor y tiemblan un buen rato */
    function mourn(victim, by) {
      const now = performance.now(), tx = posOf(victim);
      for (const A of alive()) {
        if (A.id === victim || A.id === by) continue;   // el que lo mató no se asusta de sí mismo
        A.goal = null; A.markAuto = true;
        if (known(A.id, victim) && rel(A.id, victim) >= 40 && tx != null) {
          A.mourn = { id: victim, x: tx, until: now + rnd(18000, 26000) }; A.sad = now + 180000; A.scared = 0; A.trauma = 0;
          say(A, ['¡¡NOOO!! 😭', '😭 ¡no!', '¿¡por qué!? 😭'][Math.floor(Math.random() * 3)], 2500);
        } else if (by) {   // 😨 vio a un pet matar a otro: le huye y le cuesta unos segundos volver a confiar
          if (A.f.cannibal) { setMark(A, '😏', 2000); A.markAuto = false; continue; }
          A.fear = { id: by, until: now + rnd(12000, 18000) }; A.goal = null;
          say(A, ['😱 ¡lo mató!', '😨 ¡aléjate!', '😱 ¡socorro!'][Math.floor(Math.random() * 3)], 2200);
          bumpRel(A.id, by, -12);
        } else if (A.f.cannibal) {   // 😈 un caníbal casi no se asusta
          A.scared = now + 4000; A.obey = now + 60000;
          say(A, '…hmm 😈', 1500);
        } else {
          A.trauma = now + 35000; A.scared = now + 35000; A.obey = now + 300000;
          say(A, ['😱 ¡¿qué hiciste?!', '😱 ¡no me hagas nada!', '😱 …'][Math.floor(Math.random() * 3)], 2500);
          saveFriend(A.id, { trust: clamp((A.f.trust || 50) - 15) });
        }
      }
      if (victim !== 'main' && api.mainAlive()) {
        if (by === 'main') { /* lo mató BunnyBuddy: no llora ni se asusta */ }
        else if (known('main', victim) && rel('main', victim) >= 40 && tx != null) (api.mournMain || api.sadMain)(tx); else if (by) api.scaredMain(12000); else (api.traumaMain || api.scaredMain)(35000);
      }
    }
    /** Revivió: los que estaban de luto por él se ponen contentos. */
    function unmourn(id) {
      const now = performance.now();
      for (const A of alive()) if (A.mourn && A.mourn.id === id) { A.mourn = null; A.sad = 0; A.tearT = 0; setTimeout(() => say(A, '¡volviste! 💚', 2500), 300); fx(A.x, headY(A), '💚'); }
      if (id !== 'main' && api.unmournMain) api.unmournMain();
      void now;
    }
    async function hurtFriend(A, dmg, e, opts = {}) {
      if (!A || A.f.dead) return;
      const now = performance.now(), hp = clamp(A.f.hp - dmg);
      A.f.hp = hp;
      if (!opts.quiet && DX.bunnySound) DX.bunnySound.sfx('hit');
      const p = e ? api.stageXY(e) : { x: A.x, y: headY(A) + A.h * 0.4 };
      fx(p.x, p.y, opts.ic || '💥', 'hit');
      bloodBurst(p.x, p.y, opts.blood ? 6 : 4); A.f.blood = clamp((A.f.blood || 0) + (opts.blood || 2)); stain(A.x + rnd(-10, 10), opts.blood ? rnd(18, 30) : rnd(10, 18));   // 🩸 cada golpe sangra (y mancha el piso)
      A.img.classList.remove('hit'); void A.img.offsetWidth; A.img.classList.add('hit');
      A.scared = now + (A.f.cannibal ? 1500 : 4000); A.goal = null; setMark(A, A.f.cannibal ? '😠' : '😰', 3000); A.markAuto = false;
      if (hp <= 0) {
        await saveFriend(A.id, { hp: 0, dead: Date.now(), corpse: true, blood: A.f.blood || 0, killedBy: opts.by || null });   // el cuerpito queda en el piso (con una mosquita)
        A.hunt = null;
        if (DX.bunnySound) DX.bunnySound.sfx('cry');
        DX.ui.toast(opts.cause || `🪦 ${A.f.name} se murió…`, 'warn');
        sync(); mourn(A.id, opts.by);
        if (opts.by && opts.by !== 'main') { const K = actors.get(opts.by); if (K) sated(K); }
        return true;
      }
      funBump(A, -Math.min(15, 2 + dmg * 0.4)); A.abuse = Math.min(15, (A.abuse || 0) + 1); A.abuseT = now + 10000; bullyRefuser(A);
      if (A.f.sick && !opts.quiet) { A.f.fever = Math.min(100, (A.f.fever || 0) + 12); saveFriend(A.id, { fever: A.f.fever }); }   // 🌡 maltratarlo enfermo le sube la fiebre
      if (!opts.noSave) saveFriend(A.id, { hp, trust: clamp(A.f.trust - dmg * 0.5), blood: A.f.blood || 0 });
      if (!opts.noWitness) witness(A.id, opts.by);
      return false;
    }
    /** 😈 El caníbal mató a alguien: queda lleno */
    function sated(K) {
      K.hunt = null; K.f.food = 100;
      saveFriend(K.id, { food: 100 });
      setTimeout(() => { say(K, '😈 …ñam. Lleno.', 2000); fx(K.x, headY(K), '🍖'); }, 600);
    }
    /** 📦 Tocaste la caja: se rompe (pedacitos de cartón) y sale el newpet. */
    async function openBox(A) {
      if (!A.f.boxed || A.opening) return;
      A.opening = true;
      A.box.classList.add('breaking');
      if (DX.bunnySound) DX.bunnySound.sfx('bonk');
      const cx = A.x, cy = floor() - A.h * 0.3;
      for (let i = 0; i < 22; i++) {
        const bit = h('i.as-box-bit', { 'aria-hidden': 'true' });
        const ang = rnd(-Math.PI, 0), sp = rnd(50, 150);
        Object.assign(bit.style, { left: `${cx + rnd(-A.h * 0.25, A.h * 0.25)}px`, top: `${cy + rnd(-A.h * 0.2, A.h * 0.2)}px`, width: `${rnd(5, 12)}px`, height: `${rnd(4, 9)}px`, background: ['#a0703f', '#8a5a2b', '#c49a6c', '#6e4520'][i % 4] });
        bit.style.setProperty('--bx', `${Math.cos(ang) * sp}px`); bit.style.setProperty('--by', `${Math.sin(ang) * sp}px`); bit.style.setProperty('--br', `${rnd(-540, 540)}deg`);
        stage.append(bit); setTimeout(() => bit.remove(), 1200);
      }
      await new Promise(r => setTimeout(r, 380));
      A.f.boxed = false; A.box.classList.remove('breaking');
      await saveFriend(A.id, { boxed: false });
      A.opening = false; sync();
      A.jv = 330; A.until = performance.now() + 1500;
      for (let i = 0; i < 6; i++) setTimeout(() => fx(A.x + rnd(-30, 30), floor() - A.h * rnd(0.5, 1.1), i % 2 ? '✨' : '⭐'), i * 120);
      if (DX.bunnySound) setTimeout(() => DX.bunnySound.sfx('teddy'), 150);
      setTimeout(() => say(A, '¡Hola! 👋', 2600), 250);
      setTimeout(() => welcomeDialog(A), 700);
    }
    /** 🎉 «¡Felicidades! Vino tu nuevo newpet»: le ponés nombre y lo podés vestir ahí mismo antes de apretar OK. */
    function welcomeDialog(A, msg, title) {
      const W8 = DX.bunnyWear, cur = new Set(A.f.wear || []);
      const input = h('input.inp', { type: 'text', maxlength: '24', value: A.f.name || '', placeholder: 'Su nombre…' });
      const pv = h('img.as-welcome-pv', { src: idleSrc(), alt: '', draggable: 'false', style: `filter: hue-rotate(${A.f.hue || 0}deg) saturate(1.15)` });
      const pvBox = h('div.as-welcome-pvbox', pv);
      if (W8) W8.attach(pv, { outfit: () => [...cur], noFilter: true });
      const apply = () => { const list = [...cur]; A.f.wear = list; saveFriend(A.id, { wear: list }); if (W8 && W8.refresh) W8.refresh(); };
      const grid = W8 ? h('div.as-welcome-wear', ...W8.items().map(it => {
        const src = it.src || (W8.img && W8.img(it.id));
        const b = h('button.as-wear-opt.as-welcome-it' + (cur.has(it.id) ? '.on' : ''), { type: 'button', title: it.label, on: { click: () => { if (cur.has(it.id)) cur.delete(it.id); else cur.add(it.id); b.classList.toggle('on', cur.has(it.id)); apply(); } } },
          src ? h('img.as-wear-thumb', { src, alt: '' }) : h('span', it.ic), ` ${it.label}`);
        return b;
      })) : null;
      const body = h('div.as-welcome',
        h('div.as-welcome-top', pvBox, h('div.as-welcome-q', h('p.dlg-msg', msg || '¡Felicidades! 🎉 ¡Vino tu nuevo newpet! ¿Cómo le vas a poner?'), input)),
        grid ? h('p.dlg-msg.small', '👕 Si querés, vestilo ahora antes de apretar OK:') : null, grid);
      DX.ui.dialog({ title: title || '¡Felicidades!', icon: title ? '🍼' : '🎉', width: 480, body,
        actions: [{ label: 'OK', kind: 'primary', value: true }],
        onClose: () => {
          const n = (input.value || '').trim().slice(0, 24);
          if (n && n !== A.f.name) { A.f.name = n; saveFriend(A.id, { name: n }); }
          DX.ui.toast(`🐰 ¡Bienvenido, ${n || A.f.name}!`, 'ok');
        } });
      setTimeout(() => { try { input.focus(); input.select(); } catch (e) { } }, 50);
    }    /** 🩸 Gotitas de sangre que salpican */
    function bloodBurst(x, y, n = 6) {
      for (let i = 0; i < n; i++) {
        const d = h('i.as-blood-bit', { 'aria-hidden': 'true' });
        const ang = rnd(-Math.PI * 0.95, -Math.PI * 0.05), sp = rnd(25, 75), s = rnd(3, 7);
        Object.assign(d.style, { left: `${x}px`, top: `${y}px`, width: `${s}px`, height: `${s}px` });
        d.style.setProperty('--bx', `${Math.cos(ang) * sp}px`); d.style.setProperty('--by', `${Math.sin(ang) * sp}px`);
        stage.append(d); setTimeout(() => d.remove(), 900);
      }
    }
    /** 🍖 Miguitas (marrones y rojas) que se le caen al comer carne */
    function crumbs(x, y, n = 8) {
      for (let i = 0; i < n; i++) {
        const bit = h('i.as-box-bit.as-crumb', { 'aria-hidden': 'true' });
        const ang = rnd(-Math.PI * 0.9, -Math.PI * 0.1) + Math.PI * 0.5, sp = rnd(18, 45), s = rnd(2.5, 5);
        Object.assign(bit.style, { left: `${x + rnd(-6, 6)}px`, top: `${y}px`, width: `${s}px`, height: `${s * rnd(0.7, 1)}px`, background: ['#7a4a22', '#a0522d', '#b3261e', '#8b1a1a', '#5e3a1a'][i % 5] });
        bit.style.setProperty('--bx', `${Math.cos(ang) * sp}px`); bit.style.setProperty('--by', `${Math.abs(Math.sin(ang)) * sp + 20}px`); bit.style.setProperty('--br', `${rnd(-360, 360)}deg`);
        stage.append(bit); setTimeout(() => bit.remove(), 1200);
      }
    }
    /** 🍼 Comer: le llena la panza y lo hace crecer. Si creció comiendo sobre todo carne… queda caníbal. */
    function feedFriendFn(A, kind) {
      if (!A || A.f.dead || A.f.boxed) return;
      const p = { x: A.x, y: headY(A) + 10 };
      if (kind === 'meat') {   // carne: cara normal + miguitas; el caníbal se sonroja (le encanta)
        const cy = headY(A) + A.h * 0.42;
        crumbs(A.x + A.face * A.h * 0.12, cy, 9); setTimeout(() => crumbs(A.x + A.face * A.h * 0.12, cy, 6), 700); setTimeout(() => crumbs(A.x + A.face * A.h * 0.12, cy, 4), 1400);
        if (A.f.cannibal) setPose(A, 'blush', 3500);
      } else for (let i = 0; i < 4; i++) setTimeout(() => fx(p.x + rnd(-14, 14), p.y, i ? '💗' : kind === 'lolli' ? '🍭' : '🥕'), i * 200);
      if (DX.bunnySound) DX.bunnySound.sfx('yum');
      say(A, kind === 'meat' && A.f.cannibal ? '😈 ñam…' : '¡gracias! 💚'); A.scared = 0; A.sad = Math.min(A.sad, performance.now() + 5000);
      const food = clamp((A.f.food != null ? A.f.food : 70) + (kind === 'meat' ? 35 : kind === 'lolli' ? 5 : 25));
      const g0 = gOf(A.f), meals = (A.f.meals || 0) + 1, meatN = (A.f.meatN || 0) + (kind === 'meat' ? 1 : 0);
      const g1 = g0 >= 1 ? 1 : Math.min(1, g0 + (kind === 'lolli' ? 0.1 : kind === 'meat' ? 0.25 : 0.2));
      const patch = { trust: clamp(A.f.trust + (kind === 'meat' ? 2 : 8)), hp: clamp(A.f.hp + 5), food, grow: g1, meals, meatN };
      A.f.food = food;
      if (g0 < 1 && g1 >= 1) {   // ¡creció!
        patch.mini = false;
        const cann = meatN * 2 >= meals;
        if (cann) patch.cannibal = true;
        setTimeout(() => { fx(A.x, headY(A), '✨'); DX.ui.toast(cann ? `😈 ${A.f.name} creció… comiendo carne. Ahora es caníbal.` : `🎉 ¡${A.f.name} ya creció!`, cann ? 'warn' : 'ok'); }, 400);
      }
      saveFriend(A.id, patch);
    }
    /* ---------- 🩸 manchas de sangre en el piso (se van con la ducha / regadera) ---------- */
    const STAIN_KEY = 'bunnyFloorBlood';
    let stains = []; try { stains = (S.setting(STAIN_KEY, null) || []).slice(); } catch (e) { stains = []; }
    const stainEls = new Map();
    function paintStains() {
      const ids = new Set(stains.map(s => s.id));
      for (const [id, el] of stainEls) if (!ids.has(id)) { el.remove(); stainEls.delete(id); }
      for (const s of stains) {
        let el = stainEls.get(s.id);
        if (!el) { el = h('i.as-floor-blood', { 'aria-hidden': 'true' }); el.style.setProperty('--r', `${Math.round(s.r || 0)}deg`); stage.insertBefore(el, stage.firstChild); stainEls.set(s.id, el); }
        el.style.left = `${(s.f * W()).toFixed(1)}px`; el.style.width = `${s.s.toFixed(1)}px`; el.style.opacity = s.o.toFixed(2);
      }
    }
    function saveStains() { clearTimeout(saveStains.t); saveStains.t = setTimeout(() => S.setSetting(STAIN_KEY, stains), 800); }
    function stain(x, size) {
      const s0 = size || rnd(16, 30), near = stains.find(s => Math.abs(s.f * W() - x) < 14);
      if (near) { near.s = Math.min(80, near.s + s0 * 0.35); near.o = Math.min(0.95, near.o + 0.25); }
      else { stains.push({ id: Math.random().toString(36).slice(2, 9), f: x / W(), s: s0, o: 0.9, r: rnd(-20, 20) }); if (stains.length > 40) stains.shift(); }
      paintStains(); saveStains();
    }
    function washFloor(x) {
      let ch = false;
      for (const s of stains) if (Math.abs(s.f * W() - x) < s.s / 2 + 26) { s.o -= 0.06; ch = true; }
      if (!ch) return;
      stains = stains.filter(s => s.o > 0.05); paintStains(); saveStains();
    }
    const bloodNear = x => stains.filter(s => Math.abs(s.f * W() - x) < 170).reduce((n, s) => n + (s.s * s.o) / 16, 0) + [...actors.values()].filter(O => !O.f.boxed && (O.f.blood || 0) > 30 && Math.abs(O.x - x) < 200).length;    /** 😊📖 Cara del pet: 'blush' (sonrojado), 'read' (leyendo) o null (normal). */
    function setPose(A, kind, ms) {
      clearTimeout(A.poseT);
      const src = kind === 'blush' ? DX.bunnyPetImg : kind === 'read' ? DX.bunnyReadingImg : null;
      if (kind && !src) return;
      A.pose = src ? kind : null;
      A.img.src = src || idleSrc();
      const u = `url("${A.img.src}")`; A.blood.dxSrc = u; A.blood.style.webkitMaskImage = u; A.blood.style.maskImage = u;
      if (src && ms) A.poseT = setTimeout(() => { if (A.pose === kind) setPose(A, null); }, ms);
    }
    /** 🎾 Felicidad de cada pet */
    function funBump(A, d) {
      if (!A || !A.f || A.f.dead) return;
      A.f.fun = clamp((A.f.fun != null ? A.f.fun : 70) + d);
      live.set(A.id, Object.assign(live.get(A.id) || {}, { fun: A.f.fun }));
      clearTimeout(A.funT); A.funT = setTimeout(() => saveFriend(A.id, { fun: A.f.fun }), 1500);
    }
    /** 🔦 Le diste la linterna: se pone contento (y con la luz apagada ya no tiene miedo). */
    function lightTo(A) {
      if (!A || A.f.dead) return;
      A.dark = 0; if (now0() < (A.scared || 0)) A.scared = now0() + 500;
      say(A, ['¡una linterna! 🔦', '¡gracias! 🔦✨', 'ya no tengo miedo 😊'][Math.floor(Math.random() * 3)], 1600); funBump(A, 5);
      fx(A.x, floor() - A.jump - A.h * 0.8, '💗');
    }
    const now0 = () => performance.now();    /** 🪮 Peinarlo (igual que a BunnyBuddy): le gusta, se pone más limpito y te quiere más. Devuelve 'no' si no se deja. */
    function comb(A) {
      if (!A || A.f.dead || A.f.boxed || A.held || A.flung) return null;
      const now = performance.now();
      if (now < (A.scared || 0) || (A.fear && now < A.fear.until) || A.hunt || now < (A.disgT || 0)) {
        if (now > (A.combRef || 0)) { A.combRef = now + 1200; say(A, ['¡no! 😣', 'dejame… 😠', 'ahora no 😖'][Math.floor(Math.random() * 3)], 1100); }
        return 'no';
      }
      if (now - (A.combT || 0) < 380) return 'ok';
      A.combT = now;
      fx(A.x + rnd(-A.h * 0.2, A.h * 0.2), floor() - A.jump - A.h * rnd(0.5, 0.85), Math.random() < 0.5 ? '✨' : '💗');
      funBump(A, 0.6);
      A.f.trust = clamp((A.f.trust != null ? A.f.trust : 50) + 0.4); A.f.clean = clamp((A.f.clean != null ? A.f.clean : 80) + 0.3);
      if (now < (A.sad || 0)) A.sad = Math.max(now, A.sad - 1500);   // peinarlo también lo consuela
      live.set(A.id, Object.assign(live.get(A.id) || {}, { trust: A.f.trust, clean: A.f.clean }));
      clearTimeout(A.combSave); A.combSave = setTimeout(() => saveFriend(A.id, { trust: A.f.trust, clean: A.f.clean }), 1500);
      if (!A.bed && Math.random() < 0.12) { say(A, ['mmm 😌', 'qué rico… 💗', '¡más! 😊'][Math.floor(Math.random() * 3)], 1300); setPose(A, 'blush', 1500); }
      if (!A.bed) { A.goal = null; A.target = A.x; A.until = now + 1200; }   // se queda quieto mientras lo peinás
      return 'ok';
    }
    /** 🍼 Binky (igual que a BunnyBuddy): deja de llorar, se le pasa el susto y se pone contento (lo usa un ratito). */
    function giveBinky(A) {
      if (!A || A.f.dead || A.f.boxed) return false;
      const now = performance.now();
      A.scared = 0; A.trauma = 0; if (A.fear) A.fear.until = now; A.sad = Math.min(A.sad || 0, now); A.abuse = Math.max(0, (A.abuse || 0) - 3);
      funBump(A, 10); A.binkyUntil = now + 20000;
      for (let i = 0; i < 3; i++) setTimeout(() => fx(A.x + rnd(-A.h * 0.25, A.h * 0.25), floor() - A.jump - A.h * 0.8, '💗'), i * 160);
      say(A, ['🍼 …', '*chup chup* 😌', 'mmm 🍼'][Math.floor(Math.random() * 3)], 1500);
      if (DX.bunnyWear && DX.bunnyWear.refresh) DX.bunnyWear.refresh();
      setTimeout(() => { if (DX.bunnyWear && DX.bunnyWear.refresh) DX.bunnyWear.refresh(); if (api.binkyBack) api.binkyBack(); }, 20100);
      return true;
    }    /** 💊 Pastilla: se cura (adiós moquito y fiebre). Devuelve true si estaba enfermo. */
    async function medicate(A) {
      if (!A || !A.f || A.f.dead || A.f.boxed || !A.f.sick) return false;
      A.f.sick = 0; A.f.fever = 0; A.sickSleep = 0; A.el.classList.remove('sick', 'collapsed');
      A.f.hp = clamp((A.f.hp != null ? A.f.hp : 100) + 10);
      await saveFriend(A.id, { sick: 0, fever: 0, hp: A.f.hp });
      live.set(A.id, Object.assign(live.get(A.id) || {}, { fever: 0 }));
      fx(A.x, floor() - A.jump - A.h * 0.6, '💚'); say(A, ['¡gracias! ya me siento mejor 💚', 'puaj, qué feo gusto… ¡pero me curé! 💚'][Math.floor(Math.random() * 2)], 2200);
      funBump(A, 5); DX.ui.toast(`💊 ${A.f.name} se tomó la pastilla… ¡y se curó! 💚`, 'ok'); kick();
      return true;
    }    /** 🤒 Se enfermó */
    function getSick(A, why) {
      if (!A || A.f.sick || A.f.dead) return;
      A.f.sick = Date.now(); saveFriend(A.id, { sick: A.f.sick });
      say(A, '¡Achís! 🤧', 1800); funBump(A, -8);
      DX.ui.toast(`🤒 ${A.f.name} se enfermó${why ? ` (${why})` : ''}… Acostalo en una cama para que se cure: si no, se va apagando y se puede morir.`, 'warn');
    }
    /** 📖 Le diste el libro: se sienta a leer un rato (le sube la felicidad) */
    function giveBook(A) {
      if (!A || A.f.dead || A.f.boxed || A.held || A.flung || A.bed) return;
      const now = performance.now();
      if (now < A.scared || (A.fear && now < A.fear.until)) { say(A, '😰 …ahora no', 1500); return; }
      if (api.teddyHolder && api.teddyHolder() === A.id) api.dropTeddyPet(A.x - A.face * A.h * 0.45);
      A.read = now + 25000; A.goal = null; A.fetch = null; setPose(A, 'read', 25000);
      say(A, ['📖 …', '¡un libro! 📖', 'mmm, interesante…'][Math.floor(Math.random() * 3)], 1600);
      funBump(A, 12); kick();
    }    /* ---------- 🤲 agarrarlo, sacudirlo, tirarlo contra las paredes, acostarlo ---------- */
    /** 💧 mojado (gotea y tiembla) · 🤧 enfermo (moquito y estornudos) · se enferma si queda mojado mucho rato */
    function lifeFx(A, now) {
      const f = A.f, wetT = f.wet ? Date.now() - f.wet : 0;
      A.el.classList.toggle('wet', !!f.wet); A.el.classList.toggle('shiver', wetT > 8000);
      A.el.classList.toggle('sick', !!f.sick); A.el.classList.toggle('collapsed', !!f.sick && (f.fever || 0) >= 75);
      if (f.wet && now > (A.dripT || 0)) { A.dripT = now + rnd(250, 500); fx(A.x + rnd(-A.h * 0.25, A.h * 0.25), floor() - A.jump - A.h * rnd(0.2, 0.7), '💧', 'drip'); }
      if (f.wet && wetT > 40000 && !f.sick) getSick(A, 'quedó mojado mucho rato');
      if (f.sick && now > (A.sneezeT || 0)) { A.sneezeT = now + rnd(12000, 22000); if (Math.random() < 0.5) say(A, ['me siento mal… 🤒', 'tengo frío… 🥶', 'me duele la panza… 🤢', '*snif*'][Math.floor(Math.random() * 4)], 1500); }   // (los «¡Achís!» los hace la capa de salud)
    }
    const lifeIv = setInterval(() => {   // los que se quedaron sin vida (p. ej. un bebé que nació enfermito) se mueren
      if (!stage.isConnected) { clearInterval(lifeIv); return; }
      if (api.mainAlive() && api.mainAwake() && !(api.mainCannibal && api.mainCannibal()) && bloodNear(api.mainX()) >= 2) { api.bumpMain('fun', -1); if (Math.random() < 0.2 && api.sayMain) api.sayMain(['¿qué es eso rojo…? 😖', 'me siento raro… 😖', 'no me gusta acá 😟'][Math.floor(Math.random() * 3)]); }
      loveNap();
      for (const f of friends()) {
        const A = actors.get(f.id); if (!A || A.f.dead || A.f.boxed) continue;        A.f.hp = f.hp; A.f.sick = f.sick; A.f.wet = f.wet; A.f.fun = f.fun; A.f.food = f.food; A.f.clean = f.clean;
        if (f.sick) {   // 🌡 fiebre (igual que BunnyBuddy): sube si no lo acostás, baja en la cama; 75° = se desmaya, 100° = se muere
          const fv0 = A.f.fever != null ? A.f.fever : (f.fever || 0);
          A.f.fever = Math.max(0, Math.min(100, fv0 + (A.bed ? -6 : f.wet ? 2 : 1)));
          if (Math.round(A.f.fever) !== Math.round(f.fever || 0)) saveFriend(A.id, { fever: A.f.fever });
          if (A.f.fever >= 75 && fv0 < 75) { DX.ui.toast(`🥵 ${A.f.name} se desmayó por la fiebre… ¡acostalo en una cama o dale un remedio!`, 'warn'); A.goal = null; }
          if (A.f.fever >= 100) { hurtFriend(A, 100, null, { ic: '💀', noWitness: true, quiet: true, cause: `🌡 ${A.f.name} se murió de fiebre…` }); continue; }
        } else if (A.f.fever) { A.f.fever = 0; saveFriend(A.id, { fever: 0 }); }
        live.set(A.id, Object.assign(live.get(A.id) || {}, { fever: A.f.fever || 0 }));
        live.set(A.id, Object.assign(live.get(A.id) || {}, { fun: f.fun }));
        if (f.hp <= 0.5) { hurtFriend(A, 100, null, { ic: '💀', noWitness: true, cause: f.sick ? `🤒 ${A.f.name} se murió de la enfermedad…` : null }); continue; }
        if (api.lightsOff && api.lightsOff() && !A.bed && !A.f.cannibal) {   // 🌑 a oscuras y sin linterna: le da miedo (igual que a BunnyBuddy)
          if (api.petHasLight && api.petHasLight(A.id)) { A.dark = 0; }
          else if (Math.random() < (A.dark ? 0.25 : 0.7)) {
            A.dark = performance.now() + 6000; A.scared = Math.max(A.scared || 0, performance.now() + 3000); funBump(A, -2);
            setMark(A, '😨', 2500); A.markAuto = false;
            if (Math.random() < 0.6) say(A, ['está muy oscuro… 😨', 'tengo miedo 😰', '¿hay alguien ahí? 😟', 'prendé la luz… 🥺'][Math.floor(Math.random() * 4)], 1800);
          }
        } else A.dark = 0;        const bn = bloodNear(A.x) - ((A.f.blood || 0) > 30 ? 1 : 0);
        if (bn >= 2 && !A.bed) {   // 🩸 mucha sangre alrededor: se siente raro (el caníbal… no)
          if (A.f.cannibal) { if (Math.random() < 0.15) say(A, ['😋 mmm…', 'huele rico… 😈'][Math.floor(Math.random() * 2)], 1500); }
          else { funBump(A, -1.5); A.queasy = performance.now() + 6000; if (Math.random() < 0.3) { say(A, ['¿qué es esto…? 😖', 'huele raro… 😖', 'no me gusta acá 😟', '🤢 …', 'me siento raro… 😵‍💫'][Math.floor(Math.random() * 5)], 2000); setMark(A, '😖', 2500); A.markAuto = false; } }
        }
        if (!f.sick && A.bed && !quiltOn(A.bed.key) && Math.random() < 0.03) getSick(A, 'durmió sin frazada');   // 🥶
        if (!f.sick && !A.bed) {   // 🤒 sucio, con hambre o muy triste: se puede enfermar
          const pr = ((f.clean != null ? f.clean : 80) < 25 ? 0.004 : 0) + ((f.food != null ? f.food : 70) < 15 ? 0.004 : 0) + ((f.fun != null ? f.fun : 70) < 15 ? 0.002 : 0);
          if (pr && Math.random() < pr) getSick(A, (f.clean != null ? f.clean : 80) < 25 ? 'está muy sucio' : (f.food != null ? f.food : 70) < 15 ? 'tiene mucha hambre' : 'está muy triste');
        }
      }
    }, 5000);
    function physics(A, now, dt, w) {
      const half = A.h * 0.3, fl = floor();
      if (A.held) {
        A.x = Math.max(half, Math.min(w - half, A.hx));
        A.jump = Math.max(0, Math.min(fl - A.h, fl - (A.hy + A.h * 0.55)));
        A.tilt = (A.tilt || 0) + (Math.max(-30, Math.min(30, (A.pvx || 0) * 0.03)) - (A.tilt || 0)) * Math.min(1, dt * 10);
      } else if (A.flung) {
        A.x += A.vx * dt;
        if (A.x < half) { A.x = half; if (Math.abs(A.vx) > 380) impact(A, Math.abs(A.vx), now); A.vx = Math.abs(A.vx) * 0.45; }
        if (A.x > w - half) { A.x = w - half; if (Math.abs(A.vx) > 380) impact(A, Math.abs(A.vx), now); A.vx = -Math.abs(A.vx) * 0.45; }
        A.jump += A.jv * dt; A.jv -= 1500 * dt;
        if (A.jump > fl - A.h) { A.jump = fl - A.h; if (A.jv > 380) impact(A, A.jv, now); A.jv = -Math.abs(A.jv) * 0.35; }
        if (A.jump <= 0) { A.jump = 0; const fall = -A.jv; if (fall > 520) { impact(A, fall, now); A.jv = fall * 0.3; } else A.jv = 0; A.vx *= Math.max(0, 1 - 6 * dt); }
        A.tilt = A.jump > 0 ? Math.max(-40, Math.min(40, (A.tilt || 0) + A.vx * dt * 0.25)) : (A.tilt || 0) * Math.max(0, 1 - 12 * dt);
        if (A.jump === 0 && A.jv === 0 && Math.abs(A.vx) < 15) { A.flung = false; A.soft = false; A.vx = 0; A.tilt = 0; A.target = A.x; A.until = now + 1500; }
      } else if (A.bed) {
        const bi = bedInfo(A.bed.key);
        if (now > A.bed.until || !bi) { A.bed = null; A.el.classList.remove('sleeping', 'quilted', 'shiver'); A.target = A.x; A.jump = 0; say(A, '¡buen día! ☀️', 1500); return; }
        A.x = bi.x + A.bed.off - A.h * 0.32; A.jump = bi.lift; A.tilt = 0;
        const qOn = quiltOn(A.bed.key); A.el.classList.toggle('quilted', qOn); A.el.classList.toggle('shiver', !qOn && A.bed.key !== 'main');   // 🛏 tapado con su frazada (sin frazada: tiembla de frío)   // acostado: la cabeza va del lado de la almohada (derecha)
        if (A.f.sick && !A.f.wet) { A.sickSleep = (A.sickSleep || 0) + dt * (qOn ? 1 : 0.4); if (A.sickSleep > 40) { A.sickSleep = 0; A.f.sick = 0; A.f.fever = 0; saveFriend(A.id, { sick: 0, fever: 0 }); fx(A.x, fl - A.jump - A.h * 0.6, '💚'); say(A, '…ya me siento mejor 💚', 2200); DX.ui.toast(`💚 ${A.f.name} se curó durmiendo.`, 'ok'); } }
        if (now > (A.zT || 0)) { A.zT = now + 1600; fx(A.x + A.h * 0.25, fl - A.jump - A.h * 0.45, 'z'); }
      }
      A.el.style.left = `${A.x}px`;
      A.el.style.transform = `translate(-50%, ${(-A.jump).toFixed(1)}px) rotate(${(A.tilt || 0).toFixed(1)}deg)`;
      A.img.style.transform = `scaleX(${-A.face})`; A.blood.style.transform = `translateX(-50%) scaleX(${-A.face})`;
      if (A.bed) { const cs = getComputedStyle(A.img), qs = A.quilt.style; qs.left = `${A.img.offsetLeft}px`; qs.top = `${A.img.offsetTop}px`; qs.bottom = 'auto'; qs.width = `${A.img.offsetWidth}px`; qs.height = `${A.img.offsetHeight}px`; qs.transform = cs.transform; qs.rotate = cs.rotate; qs.scale = cs.scale; qs.translate = cs.translate; qs.transformOrigin = cs.transformOrigin; }   // 🛏 la frazada copia al dibujo (así lo tapa bien)
      carryToys(A, now);
    }
    /** Se golpeó contra la pared, el techo o el piso: duele según la velocidad. */
    function impact(A, v, now) {
      if (A.soft) return;   // saltó él solito (no lo tiraste): no se lastima
      if (now - (A.impT || 0) < 250) return;
      A.impT = now;
      if (DX.bunnySound) DX.bunnySound.sfx('bonk');
      hurtFriend(A, Math.round(Math.min(30, v / 70)), null, { ic: '💥' });
    }
    function grab(A) {
      A.held = true; A.flung = false; A.soft = false; A.goal = null; A.hunt = null; A.fetch = null;
      if (A.read) { A.read = 0; setPose(A, null); }
      if (A.bed) { A.bed = null; A.el.classList.remove('sleeping'); say(A, '¿eh? 😪', 1200); }
      A.el.classList.add('held');
      if ((A.f.trust || 50) < 45) { setMark(A, '😰', 1500); A.markAuto = false; }
    }
    /** Lo sacudiste: queda mareado */
    function dizzy(A, now) {
      if (now < (A.dizzyT || 0)) return;
      A.dizzyT = now + 4000; setMark(A, '😵', 3500); A.markAuto = false; bullyRefuser(A);
      for (let i = 0; i < 4; i++) setTimeout(() => fx(A.x + rnd(-20, 20), floor() - A.jump - A.h * 0.9, '💫'), i * 160);
      if (DX.bunnySound) DX.bunnySound.sfx('whimper');
      saveFriend(A.id, { trust: clamp((A.f.trust || 50) - 4) });
      witness(A.id);
    }
    /* ---------- 🛏 Camas: la de BunnyBuddy y las camas para pets (una para cada uno) ---------- */
    const PB_KEY = 'bunnyPetBeds';
    const pbList = () => { try { return S.setting(PB_KEY, null) || []; } catch (e) { return []; } };
    const pbEls = new Map(), pbQ = new Map();
    const pbW = () => bunH() * 1.55;   // igual de grande que la de BunnyBuddy
    const pbX = b => Math.max(pbW() / 2 + 4, Math.min(W() - pbW() / 2 - 4, b.f * W()));
    function paintPetBeds() {
      const list = pbList(), ids = new Set(list.map(b => b.id));
      for (const [id, el] of pbEls) if (!ids.has(id)) { el.remove(); pbEls.delete(id); const qo = pbQ.get(id); if (qo) { qo.remove(); pbQ.delete(id); } }
      for (const b of list) {
        let el = pbEls.get(b.id);
        if (!el) {
          el = h('img.as-bed.as-pbed.movable', { src: DX.bunnyBedImg || '', alt: '', draggable: 'false', title: 'Cama para pets: arrastrala para moverla (a la bandeja = guardarla). Soltá un pet encima para acostarlo.' });
          el.addEventListener('pointerdown', e => pbDrag(e, b.id));
          stage.insertBefore(el, stage.querySelector('.as-friend') || api.bun); pbEls.set(b.id, el);
        }
        el.style.width = `${pbW().toFixed(1)}px`; el.style.left = `${pbX(b).toFixed(1)}px`;
        let qo = pbQ.get(b.id);   // 🧺 la frazada arrugada al pie de la cama (clic = volver a taparlo)
        if (!qo) { qo = h('div.as-pquilt-off', { title: 'La frazada: clic para volver a ponerla en la cama' }, h('div.as-quilt-cloth')); const bid = b.id; qo.addEventListener('pointerdown', e => { if (e.button !== 0) return; e.preventDefault(); e.stopPropagation(); giveQuilt(bid); }); stage.insertBefore(qo, stage.querySelector('.as-friend') || api.bun); pbQ.set(b.id, qo); }
        qo.hidden = !b.noQ; qo.style.left = `${(pbX(b) - pbW() * 0.62).toFixed(1)}px`; qo.style.width = `${(pbW() * 0.3).toFixed(1)}px`;      }
    }
    const savePB = list => S.setSetting(PB_KEY, list);
    /** 🛏 ¿La cama tiene su frazada puesta? (la de BunnyBuddy usa su propio acolchado) */
    const quiltOn = key => key === 'main' ? true : !(pbList().find(b => b.id === key) || {}).noQ;
    /** Le sacaste la frazada (dormido o despierto): se queja y tiembla de frío. La frazada queda arrugada al pie de la cama. */
    async function takeQuilt(A) {
      if (!A.bed || A.bed.key === 'main' || !quiltOn(A.bed.key)) return;
      const key = A.bed.key;
      await savePB(pbList().map(b => (b.id === key ? Object.assign({}, b, { noQ: true }) : b)));
      paintPetBeds(); if (DX.bunnySound) DX.bunnySound.sfx('shiver');
      for (const X of actors.values()) if (X.bed && X.bed.key === key) { setMark(X, '‼️', 1500); X.markAuto = false; funBump(X, -3); setTimeout(() => say(X, ['¡ey! ¡mi frazada! 😠', '¡hace frío! 🥶', '¡devolvémela! 😤', 'brrr… 🥶'][Math.floor(Math.random() * 4)], 1800), 500); }
      kick();
    }
    async function giveQuilt(key) {
      await savePB(pbList().map(b => (b.id === key ? Object.assign({}, b, { noQ: false }) : b)));
      paintPetBeds(); if (DX.bunnySound) DX.bunnySound.sfx('teddy');
      for (const X of actors.values()) if (X.bed && X.bed.key === key) { say(X, ['…gracias 💚', 'calentito 😌', '💤'][Math.floor(Math.random() * 3)], 1500); funBump(X, 2); }
      kick();
    }
    function pbDrag(e, id) {
      if (e.button !== 0) return;
      e.preventDefault(); e.stopPropagation();
      const el = pbEls.get(id); if (!el) return;
      const sr = stage.getBoundingClientRect(), b0 = pbList().find(b => b.id === id); if (!b0) return;
      const dx = e.clientX - (sr.left + pbX(b0)); let f = b0.f;
      el.classList.add('dragging');
      const move = ev => { f = (ev.clientX - dx - sr.left) / sr.width; el.style.left = `${pbX({ f }).toFixed(1)}px`; for (const A of actors.values()) if (A.bed && A.bed.key === id) A.bed.f = f; };
      const up = ev => {
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
        el.classList.remove('dragging');
        if (ev.type === 'pointerup' && api.overTray && api.overTray(ev)) { savePB(pbList().filter(b => b.id !== id)); return; }   // a la bandeja: se guarda
        savePB(pbList().map(b => (b.id === id ? Object.assign({}, b, { f: pbX({ f }) / W() }) : b)));
      };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    }
    /** 🛏 de la bandeja: arrastrás una cama nueva al cuarto (hasta una por pet). Soltada encima de un pet, lo acuesta. */
    function petBedDrag(e) {
      const n = alive().length;
      if (pbList().length >= Math.max(1, n)) { DX.ui.toast(`Ya hay una cama para cada pet (${n}). Arrastrá una a la bandeja para guardarla.`, 'info'); return; }
      const ghost = h('img.as-bed-ghost', { src: DX.bunnyBedImg || '', alt: '', draggable: 'false' });
      ghost.style.width = `${pbW()}px`; document.body.append(ghost);
      const move = ev => { ghost.style.left = `${ev.clientX}px`; ghost.style.top = `${ev.clientY}px`; };
      move(e);
      const up = async ev => {
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
        ghost.remove();
        if (ev.type !== 'pointerup') return;
        const sr = stage.getBoundingClientRect();
        if (ev.clientX < sr.left || ev.clientX > sr.right || ev.clientY < sr.top || ev.clientY > sr.bottom) return;
        const fr = friendAt(ev.clientX, ev.clientY);
        const id = 'pb' + Date.now().toString(36);
        await savePB(pbList().concat({ id, f: ((fr ? fr.x : ev.clientX - sr.left) / sr.width) }));
        paintPetBeds();
        if (fr && !fr.f.dead && !fr.f.boxed) toBed(fr, { key: id, w: pbW() });
      };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    }
    /** ¿Hay una cama donde soltaste? */
    function bedAt(ev) {
      let best = null, bd = Infinity;   // (si hay camas encimadas, la más cercana al puntero)
      for (const b of pbList()) {
        const el = pbEls.get(b.id); if (!el) continue;
        const r = el.getBoundingClientRect();
        if (ev.clientX > r.left + r.width * 0.05 && ev.clientX < r.right - r.width * 0.05 && ev.clientY > r.top - 50 && ev.clientY < r.bottom + 6) { const d = Math.abs(ev.clientX - (r.left + r.width / 2)); if (d < bd) { bd = d; best = { key: b.id, w: pbW() }; } }
      }
      if (best) return best;
      if ((api.overBed && api.overBed(ev)) || (api.mainInBed && api.mainInBed() && api.overMain && api.overMain(ev))) return { key: 'main', w: api.bedW ? api.bedW() : bunH() * 1.5 };
      return null;
    }
    /** Dónde está esa cama ahora (o null si ya no está). */
    function bedInfo(key) {
      if (key === 'main') return api.bedShown && api.bedShown() ? { x: api.bedX(), lift: api.bedLift ? api.bedLift() : 10 } : null;
      const b = pbList().find(x => x.id === key), el = pbEls.get(key); if (!b || !el) return null;
      return { x: pbX(b), lift: Math.round((el.offsetHeight || pbW() * 0.58) * 0.2) };
    }
    const nameOf = p => (p === 'main' ? mainName() : (actors.get(p) || { f: {} }).f.name || 'el otro');
    /** ¿Acepta dormir con p? Si no tienen relación se niegan… salvo que los obligues más de 3 veces. */
    function willShare(A, p) {
      // Sin relación (o familia): las primeras 3 veces se niegan; a la 4.ª se dan por vencidos (y si al que se negó le pegás
      // o lo sacudís, se rinde antes). Con relación aceptan enseguida. Una vez en la cama juntos, SIEMPRE hay cría.
      const r = relRec(A.id, p) || {}, fam = family(A.id, p);
      if (!fam && (r.l || (known(A.id, p) && rel(A.id, p) >= 60))) return 'ok';
      const fz = r.fz || 0;
      if (fz >= 3) { A.refused = null; say(A, fam ? '🤢 …si no queda otra…' : ['uh… bueno… 😣', '…está bien, ya fue 😞', 'bueno, bueno… 😣'][Math.floor(Math.random() * 3)], 1800); setTimeout(() => sayAny(p, fam ? '🤢 …' : '…está bien, pero no me gusta 😣'), 700); setMark(A, '😣', 3000); A.markAuto = false; bumpRel(A.id, p, 0, { fz: 0, k: Math.max(r.k || 0, KNOW) }); return 'forced'; }
      bumpRel(A.id, p, -2, { fz: fz + 1 });
      A.refused = { p, t: performance.now() };   // si ahora le pegás o lo sacudís, se rinde más rápido
      if (A.bed) { A.bed = null; A.el.classList.remove('sleeping'); }
      A.flung = true; A.soft = true; A.vx = (Math.random() < 0.5 ? -1 : 1) * rnd(160, 260); A.jv = 420; A.jump = Math.max(A.jump || 0, 24);   // se baja de un salto (sin lastimarse)
      // 😣 los dos están incómodos y te piden a VOS que pares
      const BEG = ['no quiero… 😣', 'uh… no 😣', '¡basta! 😖', 'no lo conozco lo suficiente. 😣', 'un café primero, ¿no? ☕'];
      const i1 = Math.floor(Math.random() * BEG.length), i2 = (i1 + 1 + Math.floor(Math.random() * (BEG.length - 1))) % BEG.length;
      say(A, fam ? ['🤢 ¡somos familia!', '🤢 ¡qué asco, no!', '🤮 ¡ni loco!'][Math.floor(Math.random() * 3)] : BEG[i1], 2600);
      setMark(A, fam ? '🤢' : '😣', 2500); A.markAuto = false; funBump(A, -4);
      setTimeout(() => { sayAny(p, fam ? '🤢 ¡no, por favor!' : BEG[i2]); funAny(p, -4); if (p !== 'main') { const Bp = actors.get(p); if (Bp) { setMark(Bp, fam ? '🤢' : '😣', 2500); Bp.markAuto = false; } } }, 700);
      DX.ui.toast(fam ? `🤢 ${A.f.name} y ${nameOf(p)} son familia: no quieren dormir juntos (${fz + 1}/3). Si insistís, a la 4.ª se dan por vencidos…` : `😤 ${A.f.name} y ${nameOf(p)} no tienen relación: no quieren dormir juntos (${fz + 1}/3). Si insistís, a la 4.ª se dan por vencidos…`, 'info');
      kick();
      return false;
    }
    /** Le pegaste o lo sacudiste después de que se negó a acostarse: se asusta y se rinde antes. */
    function bullyRefuser(A) {
      if (!A || !A.refused || performance.now() - A.refused.t > 90000) return;
      const p = A.refused.p, r = relRec(A.id, p) || {};
      if ((r.fz || 0) >= 3) return;
      bumpRel(A.id, p, 0, { fz: 3 });
      setTimeout(() => { if (!A.f.dead) say(A, ['¡está bien, está bien! 😣', 'ya… ya lo hago 😢', '¡no me pegues! …bueno 😰'][Math.floor(Math.random() * 3)], 2000); }, 600);
    }    /** Lo acostaste en una cama: duerme un rato. Si hay otro durmiendo ahí… (y se llevan) ¡puede haber bebé! */
    function toBed(A, bd) {
      const now = performance.now();
      const others = [...actors.values()].filter(B => B !== A && B.bed && B.bed.key === bd.key && !B.f.dead);
      const mainIn = bd.key === 'main' && api.mainInBed && api.mainInBed();
      const partner = mainIn ? 'main' : others.length ? others[0].id : null;
      const ok = partner ? willShare(A, partner) : 'ok';
      if (!ok) return;
      const n = others.length + (mainIn ? 1 : 0);
      A.held = false; A.flung = false;
      A.bed = { key: bd.key, until: now + rnd(60000, 90000), off: n || bd.key === 'main' ? (n % 2 ? -1 : 1) * bd.w * (0.18 + 0.08 * Math.floor(n / 2)) : 0 };
      A.el.classList.add('sleeping'); A.goal = null; A.hunt = null; A.fetch = null; setMark(A, '💤', 2500); A.markAuto = false;
      if (partner) setTimeout(() => tryBedBaby(A, partner, ok === 'forced'), 2500);
      kick();
    }
    function tryBedBaby(A, p, forced) {
      const still = p === 'main' ? (api.mainInBed() || performance.now() < (A.mainVisit || 0)) : !!(actors.get(p) && actors.get(p).bed && A.bed && actors.get(p).bed.key === A.bed.key);
      if (!A.bed || !still) return;
      const r = relRec(A.id, p) || {};
      if (Date.now() - (r.bb || 0) < 15000) { say(A, '💤', 1200); return; }   // (recién tuvieron uno hace unos segundos)
      bumpRel(A.id, p, 0, { bb: Date.now() });
      { const bi = bedInfo(A.bed.key); if (bi) { const y0 = floor() - bi.lift - A.h * 0.35; for (let i = 0; i < 12; i++) setTimeout(() => fx(bi.x + rnd(-A.h * 0.6, A.h * 0.6), y0 + rnd(-10, 10), ['💕', '💗', '❤️', '💞'][i % 4], 'love'), i * 140); if (DX.bunnySound) DX.bunnySound.sfx('teddy'); } }   // 💕 salen corazones de la cama
      makeBaby(A, p, true).then(baby => {
        if (!baby || !forced || family(A.id, p)) return;   // (entre familia el asco ya lo maneja makeBaby)
        // 🤢 Los obligaste sin que se quisieran: se llevan peor y les queda asco un rato… pero hay cría
        bumpRel(A.id, p, -12);
        disgust(A); if (p === 'main') { if (api.bumpMain) { api.bumpMain('love', -4); api.bumpMain('fun', -6); } } else disgust(actors.get(p));
      });
    }
    /** 🤢 Asco: le dura un rato (está tristón y no quiere jugar) */
    /** 📋 En qué estado está cada pet ahora (lo muestra el panel 📊) */
    stateFn = id => {
      const now = performance.now(), out = [];
      const nm = x => (x === 'main' ? mainName() : x === 'you' || x == null ? 'vos' : (actors.get(x) ? actors.get(x).f.name : (friends().find(f => f.id === x) || {}).name || 'alguien'));
      if (id === 'main') { if (api.mainStates) try { out.push(...api.mainStates()); } catch (e) { /* nada */ } if (api.teddyHolder && api.teddyHolder() === 'main') out.push('🧸 con el peluche'); return out; }
      const A = actors.get(id); if (!A || A.f.dead || A.f.boxed) return out;
      if (A.held) out.push('🤲 lo tenés agarrado');
      if (A.bed) out.push('💤 durmiendo');
      if (A.hunt) out.push(`😈 cazando a ${nm(A.hunt.id)}`);
      if (A.fear && now < A.fear.until) out.push(`😨 asustado por ${nm(A.fear.id)}`);
      else if (now < (A.trauma || 0)) out.push('😱 traumado (vio algo horrible)');
      else if (now < (A.scared || 0) && !(now < (A.dark || 0))) out.push('😰 asustado por vos');
      if (A.wFear) out.push('😨 le tiene miedo al arma');
      if (A.mourn && now < A.mourn.until) out.push(`😭 de luto por ${nm(A.mourn.id)}`);
      else if (now < (A.sad || 0)) out.push('😢 triste');
      if (now < (A.disgT || 0)) out.push('🤢 con asco');
      for (const [o, t] of A.angry || []) if (t > now) out.push(`😤 enojado con ${nm(o)}`);
      if (now < (A.dizzyT || 0)) out.push('😵 mareado');
      if (now < (A.queasy || 0)) out.push('😖 se siente raro (hay sangre)');
      if (now < (A.read || 0)) out.push('📖 leyendo');
      if (api.teddyHolder && api.teddyHolder() === A.id) out.push('🧸 con el peluche');
      if (A.jailX != null) out.push('🚧 en el corralito');
      if (now < (A.binkyUntil || 0)) out.push('🍼 con el binky');
      if (now < (A.dark || 0)) out.push('🌑 le tiene miedo a la oscuridad');
      if (api.petHasLight && api.petHasLight(A.id)) out.push('🔦 tiene la linterna');
      return out;
    };    function disgust(A) {
      if (!A) return;
      const now = performance.now();
      A.disgT = now + 60000;      A.sad = Math.max(A.sad || 0, now + rnd(45000, 70000)); setMark(A, '🤢', 4000); A.markAuto = false; funBump(A, -15);
      setTimeout(() => say(A, ['🤢 …', '🤮 puaj', '🤢 no me hables'][Math.floor(Math.random() * 3)], 2200), 900);
    }
    /** 🛏 Soltaste a BunnyBuddy en la cama de un pet (o al pet encima de BunnyBuddy acostado): si hay alguien… ¡cría! Devuelve true si había alguien. */
    function mainJoinBed(key) {
      const B = [...actors.values()].find(X => X.bed && X.bed.key === key && !X.f.dead && !X.f.boxed);
      if (!B) return false;
      B.mainVisit = performance.now() + 6000;
      const ok = willShare(B, 'main');
      setTimeout(() => tryBedBaby(B, 'main', ok === 'forced'), 2500);
      return true;
    }    /** 💕🥱 Dos pets que se quieren mucho (y no son familia directa), cuando les da sueño, se van solitos a una cama libre… y tienen cría. */
    function loveNap() {
      const now = performance.now(), dark = api.lightsOff && api.lightsOff();
      const free = pbList().filter(b => ![...actors.values()].some(X => (X.bed && X.bed.key === b.id) || (X.bedTrip && X.bedTrip.key === b.id)));
      if (!free.length) return;
      const ok = A => adult(A.id) && !A.f.dead && !A.f.boxed && !A.bed && !A.bedTrip && !A.held && !A.flung && !A.hunt && A.jailX == null && !A.f.sick && now > (A.scared || 0) && !(A.mourn && now < A.mourn.until);
      const L = [...actors.values()].filter(ok);
      for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
        const A = L[i], B = L[j], r = relRec(A.id, B.id);
        if (!r || !r.l || family(A.id, B.id) || Date.now() - (r.ab || 0) < 20 * 60000) continue;
        if (Math.random() >= (dark ? 0.3 : 0.04)) continue;   // con la luz apagada les da sueño más rápido
        const bd = free[0];
        bumpRel(A.id, B.id, 0, { ab: Date.now() });
        A.bedTrip = { key: bd.id, until: now + 25000 }; B.bedTrip = { key: bd.id, until: now + 25000 };
        A.goal = null; B.goal = null; A.fetch = null; B.fetch = null;
        say(A, ['🥱 tengo sueñito… ¿vamos? 💕', '¿a la camita? 😊💕', '🥱💕'][Math.floor(Math.random() * 3)], 2000);
        setTimeout(() => say(B, ['¡sí! 💕', 'vamos 😊', '💕'][Math.floor(Math.random() * 3)], 1600), 900);
        return;
      }
    }    /** 🛏 BunnyBuddy se acuesta en la cama de un pet: las camas son iguales, así que intercambian lugar
        (la suya queda donde estaba esa y la del pet donde estaba la suya). El pet que estaba acostado sigue ahí, con él.
        Devuelve la posición (fracción del ancho) donde va a dormir BunnyBuddy. */
    function swapToMain(key, mainF) {
      const b = pbList().find(x => x.id === key); if (!b) return null;
      const f = pbX(b) / W();
      savePB(mainF == null ? pbList().filter(x => x.id !== key) : pbList().map(x => (x.id === key ? Object.assign({}, x, { f: mainF }) : x)));
      const bw = api.bedW ? api.bedW() : pbW();
      for (const X of actors.values()) if (X.bed && X.bed.key === key) { X.bed.key = 'main'; X.bed.off = bw * 0.18; X.bed.until = Math.max(X.bed.until, performance.now() + 30000); }
      setTimeout(paintPetBeds, 0);
      return f;
    }    /** BunnyBuddy se acostó: si ya había un pet en su cama… */
    function mainWentToBed() {
      const B = [...actors.values()].find(X => X.bed && X.bed.key === 'main' && !X.f.dead);
      if (!B) return;
      const ok = willShare(B, 'main'); if (!ok) return;   // no se llevan (o son familia): el pet se baja de la cama
      setTimeout(() => tryBedBaby(B, 'main', ok === 'forced'), 2500);
    }
    /* ---------- 🧸 peluche y 🎾 pelota ---------- */
    function carryToys(A, now) {
      if (!api.teddyHolder || api.teddyHolder() !== A.id) return;
      if (A.f.dead || A.f.boxed) { api.dropTeddyPet(A.x); return; }
      api.placeTeddyAt(A.x + A.face * A.h * 0.14, floor() - A.jump - A.h * 0.42);
      if (!A.bed && !A.held && !A.flung && now > (A.teddyUntil || 0)) { api.dropTeddyPet(A.x - A.face * A.h * 0.45); A.teddyUntil = 0; }
    }
    function gotTeddy(A) {
      const now = performance.now();
      A.teddyUntil = now + rnd(20000, 35000); A.fetch = null; A.scared = 0; A.sad = Math.min(A.sad || 0, now + 3000);
      if (DX.bunnySound) DX.bunnySound.sfx('teddy');
      for (let i = 0; i < 5; i++) setTimeout(() => fx(A.x + rnd(-18, 18), headY(A) + rnd(0, 20), '💗'), i * 160);
      say(A, ['🧸💗', '¡mi peluchito!', '¡gracias! 💚'][Math.floor(Math.random() * 3)], 1800);
      if (!A.f.cannibal) setPose(A, 'blush', 3500);
      funBump(A, 10);
      saveFriend(A.id, { trust: clamp((A.f.trust || 50) + 5) });
      kick();
    }    function bind(A) {
      A.el.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); if (!A.f.dead && !A.f.boxed && api.canHit()) hurtFriend(A, 8, e); });
      A.box.addEventListener('pointerdown', e => { if (e.button === 0) { e.preventDefault(); e.stopPropagation(); openBox(A); } });
      A.img.addEventListener('pointerdown', e => {   // 💀 tocar el cuerpo: ¿enterrarlo, botarlo o… carnearlo?
        if (e.button !== 0 || !A.f.dead || !A.f.corpse || api.handBusy()) return;
        e.preventDefault(); e.stopPropagation();
        if (api.corpseMenu) api.corpseMenu(A);
      });
      A.img.addEventListener('pointerdown', e => {   // 🤲 agarrarlo (arrastrar), sacudirlo, tirarlo o acostarlo en la cama
        if (e.button !== 0 || A.f.dead || A.f.boxed || api.handBusy()) return;
        e.preventDefault(); e.stopPropagation();
        const sx = e.clientX, sy = e.clientY;
        let started = false, lx = sx, ly = sy, lt = performance.now(), lastDir = 0, flips = [];
        A.pvx = 0; A.pvy = 0;
        const move = ev => {
          if (!started) { if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return; started = true; grab(A); kick(); }
          const now = performance.now(), d = Math.max(1, now - lt) / 1000;
          A.pvx = A.pvx * 0.5 + ((ev.clientX - lx) / d) * 0.5; A.pvy = A.pvy * 0.5 + ((ev.clientY - ly) / d) * 0.5;
          lx = ev.clientX; ly = ev.clientY; lt = now;
          const p = api.stageXY(ev); A.hx = p.x; A.hy = p.y;
          if (Math.abs(A.pvx) > 500) { const dir = Math.sign(A.pvx); if (lastDir && dir !== lastDir) flips.push(now); lastDir = dir; }
          flips = flips.filter(t => now - t < 1200);
          if (flips.length >= 4) { flips = []; dizzy(A, now); }
        };
        const up = ev => {
          window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
          if (!started) return;
          A.held = false; A.el.classList.remove('held');
          const still = performance.now() - lt > 120, lim = x => Math.max(-1600, Math.min(1600, x));
          const bd = ev.type === 'pointerup' ? bedAt(ev) : null;
          if (bd) toBed(A, bd);
          else { A.flung = true; A.vx = still ? 0 : lim(A.pvx); A.jv = still ? 0 : lim(-A.pvy); }
          kick();
        };
        window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
      });
      A.img.addEventListener('pointermove', e => {
        if (A.f.dead || A.held || e.buttons || api.handBusy()) return;
        const now = performance.now();
        // ✋ Igual que con BunnyBuddy: es caricia recién cuando movés el cursor de un lado al otro (3 vaivenes en ~1 s).
        // Pasar por encima sin querer no cuenta.
        if (A.pLastX != null) { const dx = e.clientX - A.pLastX; if (Math.abs(dx) >= 2) { const d = Math.sign(dx); if (A.pDir && d !== A.pDir) (A.pFlips = A.pFlips || []).push(now); A.pDir = d; } }
        A.pLastX = e.clientX;
        A.pFlips = (A.pFlips || []).filter(t => now - t < 1300);
        const petting = now < (A.petOn || 0);
        if (A.pFlips.length < 3 && !petting) return;
        A.petOn = now + 700;   // sigue siendo caricia mientras no pare de mover la mano
        if (now - A.petT < 330) return;
        A.petT = now;
        const p = api.stageXY(e); fx(p.x, p.y - 8, '💗');
        if (DX.bunnySound) DX.bunnySound.sfx('pet');
        if (now > A.scared) { A.img.classList.add('petted'); clearTimeout(A.petT2); A.petT2 = setTimeout(() => A.img.classList.remove('petted'), 600); if (A.pose !== 'read') setPose(A, 'blush', 1000); funBump(A, 0.6); }
        if (now < A.sad) { A.sad -= 1200; if (A.mourn) A.mourn.until -= 1200; if (A.sad <= now) { A.sad = 0; A.mourn = null; say(A, '💚 …gracias', 1500); } }   // 💚 acariciarlo le saca la tristeza
        A.f.trust = clamp((A.f.trust || 50) + 0.6);
        clearTimeout(A.trustT); A.trustT = setTimeout(() => saveFriend(A.id, { trust: A.f.trust }), 800);
      });
      A.img.addEventListener('pointerleave', () => { A.pLastX = null; A.pDir = 0; A.pFlips = []; A.petOn = 0; });
      A.tomb.addEventListener('click', async () => {
        if (!A.f.dead) return;
        if (await DX.ui.confirm({ title: 'Quitar lápida', icon: '🪦', okLabel: 'Quitar', danger: true, message: `¿Quitar la lápida de ${A.f.name}? Ya no lo vas a poder revivir.` })) removeFriend(A.id);
      });
    }
    /** ¿Qué mascota (amigo) hay en ese punto de la pantalla? */
    function friendAt(cx, cy) {
      for (const A of actors.values()) {
        if (A.f.boxed) continue;
        const r = (A.f.dead && !A.f.corpse ? A.tomb : A.img).getBoundingClientRect();
        if (cx > r.left + r.width * 0.1 && cx < r.right - r.width * 0.1 && cy > r.top && cy < r.bottom) return A;
      }
      return null;
    }
    /** Le diste de comer a BunnyBuddy: los que no lo quieren tanto se pelean por la comida. */
    function onFeed() {
      const now = performance.now();
      for (const A of alive()) {
        if (now < A.obey || now < A.sad || Math.random() > 0.6) continue;
        if (!known(A.id, 'main')) { setMark(A, '👀', 1500); A.markAuto = false; continue; }   // no se conocen: solo mira
        if (rel(A.id, 'main') < 55) goTo(A, 'main', () => fight(A, 'main', '¡Yo también quiero zanahoria!'), true);
        else goTo(A, 'main', () => { say(A, '🥺 ¿y para mí?'); });
      }
    }
    S.on(ch => { if (ch.has('settings:bunnyShop') && stage.isConnected) sync(); if (ch.has('settings:' + PB_KEY) && stage.isConnected) paintPetBeds(); });
    paintPetBeds(); paintStains();
    void jailIv;
    new ResizeObserver(() => { if (actors.size) layout(); paintPetBeds(); paintStains(); }).observe(stage);
    sync();
    return {
      sync, kick, openBox, witness, mourn, unmourn, setJail, clearJail, preyOf,
      posOf, actorOf: id => actors.get(id) || null,
      bury: A => saveFriend(A.id, { corpse: false }),
      /** Los pets despiertos que están mirando hacia ese punto (x del escenario). */
      watchers: x => alive().filter(A => Math.abs(x - A.x) > 4 && Math.sign(x - A.x) === A.face && performance.now() > A.scared).map(A => A.id),
      /** Quiénes tenían vínculo (se conocían y se querían) con esa mascota. */
      bondedWith: id => alive().map(A => A.id).concat(api.mainAlive() ? ['main'] : []).filter(o => o !== id && known(o, id) && rel(o, id) >= 40),
      say: (A, t, ms) => say(A, t, ms), setMark: (A, m, ms) => { setMark(A, m, ms); A.markAuto = false; }, onFeed, friendAt, hurtFriend, fx,
      feedFriend: (A, kind) => feedFriendFn(A, kind),
      bloodBurst, crumbs, stain, washFloor, feedTargets: () => alive().map(A => A.img),
      /** 🛁 Bañarlo: la esponja lo enjabona, la ducha lo moja y lo enjuaga (si estaba enjabonado, queda limpito y sin sangre). */
      wash(A, amt, kind) {
        if (!A || A.f.dead || A.f.boxed) return;
        const p = { x: A.x + rnd(-A.h * 0.25, A.h * 0.25), y: floor() - A.jump - A.h * rnd(0.2, 0.8) };
        if (kind === 'soap') { A.soap = Math.min(100, (A.soap || 0) + amt); if (Math.random() < 0.5) fx(p.x, p.y, '🫧', 'foam'); A.f.blood = clamp((A.f.blood || 0) - amt * 0.6); A.f.clean = Math.min(100, (A.f.clean != null ? A.f.clean : 80) + amt * 0.3); }
        else {
          A.f.wet = Date.now(); if (Math.random() < 0.4) fx(p.x, p.y, '💧', 'drip');
          A.f.blood = clamp((A.f.blood || 0) - amt * 0.9);   // 🩸 el agua le va sacando la sangre
          if ((A.soap || 0) >= 25) { A.soap = 0; A.f.clean = 100; A.f.blood = 0; fx(A.x, headY(A), '✨'); say(A, '¡limpito! ✨', 1500); }
        }
        A.blood.style.opacity = (Math.min(1, (A.f.blood || 0) / 60) * 0.9).toFixed(2);
        clearTimeout(A.washT); A.washT = setTimeout(() => saveFriend(A.id, { blood: A.f.blood || 0, wet: A.f.wet || 0, clean: A.f.clean != null ? A.f.clean : 80 }), 600);
      },
      /** 💨 Secador: lo seca. */
      dry(A) {
        if (!A || !A.f.wet || A.f.dead) return;
        A.f.wet = 0; fx(A.x, headY(A), '💨'); say(A, '¡calentito! 💚', 1400);
        saveFriend(A.id, { wet: 0 });
      },
      mainWentToBed, petBedDrag, gotTeddy, paintPetBeds,
      giveBook, medicate, comb, giveBinky, lightTo, mainJoinBed, swapToMain, petBedAt: ev => { const b = bedAt(ev); return b && b.key !== 'main' ? b.key : null; }, select: id => select(id),
      teddyTaken: id => { const A = actors.get(id); if (!A) return; A.teddyUntil = 0; funBump(A, -8); say(A, '¡mi peluche! 😢', 1800); setMark(A, '😢', 2500); A.markAuto = false; A.sad = Math.max(A.sad || 0, performance.now() + 8000); },
      teddyGone: id => { const A = actors.get(id); if (A) A.teddyUntil = 0; },
      async revive(A) {
        if (!A || !A.f.dead) return false;
        await saveFriend(A.id, { dead: 0, corpse: false, hp: 70 });
        A.sad = 0; A.scared = 0;
        sync(); fx(A.x, floor() - A.h, '✨'); setTimeout(() => say(A, '¡volví! 💚', 2500), 200); unmourn(A.id);
        return true;
      },
      count: () => alive().length,
    };
  }

  DX.bunnyPets = { mainName, friends, addFriend, removeFriend, rel, known, bumpRel, saveFriendPatch: saveFriend, rename, lifePanel, barsPanel, select, stage: stageCtl, MAX_PETS };
})();
