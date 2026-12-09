/* =====================================================================
   «Cuidados» de BunnyBuddy (dentro de la app BunnyBuddy).
   - Barras: limpieza, energía, diversión y hambre (bunny-needs.js).
   - 🧽 Bañar, en dos pasos:
       1) Enjabonar: pasás la esponja por encima y se llena de espuma.
       2) Enjuagar: la herramienta pasa a ser la ducha; el agua va sacando la
          espuma. Cuando no queda espuma, queda limpio y brilla.
   - 🛏 Dormir: solo si tiene sueño (energía < 50). Duerme también el conejito
     flotante; se despierta solo cuando descansó o cuando lo despertás.
   - 🎾 Pelotita:
       · Vos la podés agarrar y tirar.
       · Si la tenés agarrada y no se la das, se desespera (salta y tiembla cada vez más).
       · Él la persigue, la agarra, la lleva de acá para allá y de vez en cuando la tira.
       · Lo podés molestar: sacándole la pelotita cuando la tiene o pegándole (clic
         sobre él). Se enoja (💢), baja la diversión y el conejito flotante queda ofendido un rato.
   - Le podés dar de comer arrastrando una 🥕 hasta él (botón de zanahorias de la app).
   - Bandeja de objetos arrastrables (en vez de botones): 🥕 🧽 🚿 🎾 🧸 📖 🛏.
   - 🧸 Peluche: arrastralo hasta él y lo abraza (suma amistad). Si se lo sacás, te persigue
     y, si llega a agarrarlo, te lo roba. Con la pelotita pasa lo mismo: si pasa por delante
     de la pelota que tenés en la mano, te la saca. Si ya tiene algo y te ve con el otro, igual
     lo quiere, pero se cansa enseguida y se conforma con lo que tiene. Asustado también acepta
     el peluche: sigue temblando, pero mientras lo tiene no huye. Puede tener los dos a la vez
     (uno en cada mano).
   - 📖 Libro: arrastralo hasta él y se pone a leer (baja la energía, sube la diversión).
   - Ánimo de fondo (persiste): las emociones no se cortan de golpe. Los golpes lo dejan
     «dolido» (se le pasa de a poco) y, junto con la barra de Amistad, cambian cómo se porta:
       · Miedo (confianza muy baja): no juega, se aleja del cursor y no se deja acariciar;
         solo acepta comida (mientras come sí se deja acariciar).
       · Desconfiado: juega más lento y agarra menos la pelota.
       · Feliz (mucha amistad): más rápido y saltarín.
     Se recupera esperando un rato, dándole de comer, acariciándolo, jugando y con el peluche.
   DX.bunnyCarePanel(onClose) → { el, bun, show(), hide() }
   ===================================================================== */
(function () {
  'use strict';
  const DX = window.DX, S = DX.store, U = DX.util, h = U.h;
  const N = () => DX.bunnyNeeds;
  const rnd = (a, b) => a + Math.random() * (b - a);

  DX.bunnyCarePanel = function (onClose) {
    let mode = 'idle';            // idle | soap | rinse | done | play
    let raf = 0, pending = {}, flushT = 0;

    /* ---------- barras ---------- */
    const bars = {};
    const need = (k, ic, label, tip) => {
      const fill = h('i.as-need-fill'), val = h('small.as-need-v');
      bars[k] = { fill, val };
      return h('div.as-need', { class: `as-need as-need-${k}`, title: tip || '' }, h('span.as-need-l', `${ic} ${label}`), h('span.as-need-bar', fill), val);
    };
    const status = h('p.small.as-care-status');
    const bun = h('img.as-stage-bun', { src: DX.bunnyIdleImg || DX.bunnyHeadsetImg, alt: 'BunnyBuddy', draggable: 'false', title: 'Arrastralo para levantarlo y tirarlo · frotalo para acariciarlo · clic derecho = pegarle' });
    const mark = h('div.as-stage-mark', { 'aria-hidden': 'true' });            // 💢 cuando se enoja
    const zzz = h('div.as-stage-zzz', { 'aria-hidden': 'true' }, h('span', 'z'), h('span', 'z'), h('span', 'Z'));
    const tool = h('div.as-tool', { 'aria-hidden': 'true' });                  // 🧽 o 🚿 que sigue al cursor
    const ball = h('div.as-ball', { title: 'Agarrá la pelotita y tirala' });
    const teddy = h('div.as-teddy', { title: 'Peluche: arrastralo hasta él', hidden: true }, '🧸');
    // Cama verde: el conejito duerme ARRIBA del colchón, con la cabeza en la almohada,
    // tapado con una mantita que sigue su mismo giro (también cuando se mueve inquieto).
    const bed = h('img.as-bed', { src: DX.bunnyBedImg || '', alt: '', 'aria-hidden': 'true', draggable: 'false', hidden: true });
    const quilt = h('div.as-quilt', { 'aria-hidden': 'true', hidden: true }, h('div.as-quilt-cloth'));
    const qItem = h('div.as-qitem', { hidden: true, title: 'El acolchado (agarralo para volver a taparlo)' });   // el acolchado tirado en el piso / en sus patitas
    const Q = { where: S.setting('bunnyQuilt', 'bed') === 'tray' ? 'tray' : 'bed', x: 0 };   // bed · held (vos) · floor · bun (él) · tray
    const saveQ = () => S.setSetting('bunnyQuilt', Q.where === 'tray' ? 'tray' : 'bed');
    const QPAT = id => `<defs><pattern id="${id}" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="8" height="8" fill="#7bd06b"/><path d="M0 0H8M0 0V8" stroke="rgba(255,255,255,.5)" stroke-width="1.3"/></pattern></defs>`;
    const QUILT_HANG_SVG = `<svg viewBox="0 0 60 92" width="100%" aria-hidden="true">${QPAT('qhp')}<path d="M27 4 Q30 0 33 4 L36 11 Q46 40 52 70 Q55 84 48 88 Q42 84 37 89 Q31 84 25 90 Q18 85 13 88 Q6 84 9 70 Q14 40 24 11 Z" fill="url(#qhp)" stroke="#3f8f3a" stroke-width="2" stroke-linejoin="round"/><path d="M29 9 Q24 45 20 86 M33 10 Q38 45 41 86 M31 12 Q31 50 31 84" fill="none" stroke="#3f8f3a" stroke-width="1.3" opacity=".45"/><path d="M10 76 Q30 71 51 76" stroke="#e9f8df" stroke-width="5" fill="none" opacity=".85"/><path d="M26 5 Q30 9 34 5" stroke="#3f8f3a" stroke-width="2" fill="none"/></svg>`;
    const QUILT_CRUMPLE_SVG = `<svg viewBox="0 0 110 46" width="100%" aria-hidden="true">${QPAT('qcp')}<path d="M4 40 Q2 33 12 31 Q19 21 30 25 Q37 9 52 14 Q61 3 72 12 Q85 9 88 22 Q100 21 104 32 Q110 38 102 42 Q80 46 56 44 Q30 46 10 44 Q3 43 4 40 Z" fill="url(#qcp)" stroke="#3f8f3a" stroke-width="2" stroke-linejoin="round"/><path d="M30 26 Q37 34 33 43 M52 15 Q49 28 58 41 M72 13 Q79 26 74 37 M88 23 Q85 32 92 41" fill="none" stroke="#3f8f3a" stroke-width="1.4" opacity=".5"/><path d="M6 41 Q30 39 56 41 Q80 43 103 40" stroke="#e9f8df" stroke-width="3.5" fill="none" opacity=".85"/></svg>`;
    const stage = h('div.as-stage', bed, bun, mark, zzz, ball, teddy, tool, quilt, qItem);
    if (DX.bunnyWear) DX.bunnyWear.attach(bun);   // moñito / gorro encima del dibujo
    if (DX.bunnyDirt) DX.bunnyDirt.attach(bun);   // manchas, polvo y olor cuando está sucio (debajo de la ropa)
    if (DX.bunnyHealth) DX.bunnyHealth.attach(bun);   // mojado, moquito y la lápida
    /* Bandeja de objetos (reemplaza a los botones): todos se ARRASTRAN al escenario.
       🥕 y 🛏 se sueltan sobre él · 🧽 y 🚿 se pasan por encima mientras los arrastrás ·
       🎾 y 🧸 se sacan al escenario y se guardan arrastrándolos de vuelta a la bandeja. */
    const isDead = () => N().isDead();
    const slot = (ic, label, down, evenDead) => {
      const b = h('button.as-slot', { type: 'button' }, h('span.as-slot-ic', ic), h('small.as-slot-l', label));
      b.addEventListener('pointerdown', e => { if (isDead() && !evenDead) return; down(e); });   // muerto: no se puede hacer nada (salvo la tienda y la poción)
      return b;
    };
    const setSlot = (b, label, on, disabled, title) => { b.lastChild.textContent = label; b.classList.toggle('on', !!on); b.disabled = !!disabled; b.title = title; };
    const spongeSlot = slot('🧽', 'Esponja', e => toolDrag(e, 'soap'), true);
    const showerSlot = slot('🚿', 'Ducha', e => toolDrag(e, 'rinse'), true);
    const petsOut = () => { try { return !!DX.bunnyPets && DX.bunnyPets.friends().some(f => !f.dead && !f.boxed); } catch (e) { return false; } };
    const ballSlot = slot('🎾', 'Pelota', e => ballSlotDown(e));
    const teddySlot = slot('🧸', 'Peluche', e => teddySlotDown(e));
    const bookSlot = slot('📖', 'Libro', e => bookSlotDown(e));
    const bedSlot = slot('🛏', 'Cama', e => bedSlotDown(e));
    const petBedSlot = slot('🛏', 'Cama para pets', e => { if (e.button === 0 && pets && pets.petBedDrag) { e.preventDefault(); pets.petBedDrag(e); } });
    petBedSlot.classList.add('as-petbed-slot'); petBedSlot.hidden = true;
    const quiltSlot = slot('', 'Acolchado', e => quiltSlotDown(e));
    quiltSlot.firstChild.innerHTML = QUILT_CRUMPLE_SVG; quiltSlot.classList.add('as-quilt-slot');
    // 🪮 Peine (dibujado, para que se vea igual en todas las compus)
    const COMB_SVG = '<svg viewBox="0 0 40 40" width="26" height="26" aria-hidden="true"><rect x="4" y="9" width="32" height="9" rx="4" fill="#f29bb8" stroke="#b05479" stroke-width="1.5"/>' +
      Array.from({ length: 9 }, (_, i) => `<rect x="${6.2 + i * 3.25}" y="16" width="1.9" height="${i % 2 ? 13 : 15}" rx=".9" fill="#f6b5cb" stroke="#b05479" stroke-width=".8"/>`).join('') + '</svg>';
    if (DX.bunnyBedImg) bedSlot.firstChild.replaceChildren(h('img.as-slot-img.as-slot-bed', { src: DX.bunnyBedImg, alt: '' }));   // la cama de verdad
    const combSlot = slot('', 'Peine', e => combDrag(e));
    combSlot.firstChild.innerHTML = COMB_SVG;
    // 💨 Secador de pelo (dibujado)
    const DRYER_SVG = '<svg viewBox="0 0 40 40" width="26" height="26" aria-hidden="true"><path d="M5 9 h20 a8 8 0 0 1 0 16 h-20 z" fill="#8fd3f4" stroke="#3a7ea3" stroke-width="1.6"/>' +
      '<rect x="1.5" y="11" width="5" height="12" rx="1.6" fill="#3a7ea3"/><path d="M19 24 l-3 13 h6 l2 -13 z" fill="#8fd3f4" stroke="#3a7ea3" stroke-width="1.6"/>' +
      '<circle cx="25" cy="17" r="4" fill="#fff" stroke="#3a7ea3" stroke-width="1.3"/><rect x="18" y="29" width="5" height="2" rx="1" fill="#ff8fb1"/></svg>';
    const dryerSlot = slot('', 'Secador', e => dryerDrag(e));
    dryerSlot.firstChild.innerHTML = DRYER_SVG;
    // 🛒 Tienda (se puede usar siempre, también si se murió: para comprar la poción o un newpet)
    const shopSlot = slot('🛒', 'Tienda', e => { if (e.button === 0) { e.preventDefault(); openShop(); } }, true);
    shopSlot.classList.add('as-shop-slot');
    // Lo que compraste: 🍭 paletitas y 🧪 pociones (se gastan), 🔨 mazo y 🪚 motosierra (quedan)
    const lolliSlot = slot('🍭', 'Paletita', e => lolliDrag(e));
    const potionSlot = slot('🧪', 'Químicos', e => potionDrag(e), true);
    const pillSlot = slot('💊', 'Pastillas', e => pillDrag(e), true);
    const malletSlot = slot('🔨', 'Mazo', e => weaponDrag(e, 'mallet'));
    const meatSlot = slot('🍖', 'Carne', e => meatDrag(e), true);
    const fenceSlot = slot('🚧', 'Corralito', e => fenceDrag(e), true);
    const sawSlot = slot('🔪', 'Machete', e => weaponDrag(e, 'saw'));
    if (DX.macheteImg) sawSlot.firstChild.replaceChildren(h('img.as-slot-img', { src: DX.macheteImg, alt: '' }));
    /* 👕 Vestimenta: menú para ponerle prendas (se acumulan: podés ponerle varias a la vez).
       Se ve acá y en el mini asistente. */
    const W8 = DX.bunnyWear;
    const wearSlot = slot('👕', 'Vestimenta', e => { if (e.button === 0) { e.preventDefault(); toggleWearMenu(); } });
    if (W8 && W8.icon) wearSlot.firstChild.replaceChildren(h('img.as-slot-img', { src: W8.icon, alt: '' }));
    /* Ajustar una prenda: mover, agrandar / achicar, aplastar / estirar.
       Cada botón hace un paso; si lo mantenés apretado sigue repitiendo. */
    let adjId = null;
    const adjTitle = h('b.as-wear-t');
    const adjInfo = h('span.as-adj-info');
    function adjBtn(ic, label, d) {
      let t1 = 0, t2 = 0;
      const step = () => { if (adjId) { W8.adjust(adjId, d); paintAdj(); } };
      const stop = () => { clearTimeout(t1); clearInterval(t2); t1 = t2 = 0; };
      return h('button.as-adj-b', { type: 'button', title: label, 'aria-label': label, on: {
        pointerdown: e => { if (e.button !== 0) return; e.preventDefault(); stop(); step(); t1 = setTimeout(() => { t2 = setInterval(step, 70); }, 350); },
        pointerup: stop, pointerleave: stop, pointercancel: stop,
        click: e => { if (e.detail === 0) step(); },   // con teclado (Enter / espacio)
      } }, ic);
    }
    const MV = 0.01, SZ = 1.04, SH = 1.04, ROT = 3;
    const adjPanel = h('div.as-adj', { hidden: true },
      adjTitle,
      h('div.as-adj-sec.as-adj-mv', h('span.as-adj-l', 'Mover'),
        h('div.as-adj-pad',
          h('span'), adjBtn('⬆', 'Subir', { y: -MV }), h('span'),
          adjBtn('⬅', 'Izquierda', { x: -MV }), h('span.as-adj-dot', '•'), adjBtn('➡', 'Derecha', { x: MV }),
          h('span'), adjBtn('⬇', 'Bajar', { y: MV }), h('span'))),
      h('div.as-adj-sec.as-adj-sz', h('span.as-adj-l', 'Tamaño'),
        h('div.as-adj-row', adjBtn('➖', 'Achicar', { s: 1 / SZ }), adjBtn('➕', 'Agrandar', { s: SZ }))),
      h('div.as-adj-sec.as-adj-sh', h('span.as-adj-l', 'Forma'),
        h('div.as-adj-row', adjBtn('↔', 'Aplastar (más ancha y más baja)', { q: SH }), adjBtn('↕', 'Estirar (más alta y más angosta)', { q: 1 / SH }))),
      h('div.as-adj-sec.as-adj-rt', h('span.as-adj-l', 'Girar'),
        h('div.as-adj-row', adjBtn('↺', 'Girar a la izquierda', { r: -ROT }), adjBtn('↻', 'Girar a la derecha', { r: ROT }))),
      h('div.as-adj-sec.as-adj-ly', h('span.as-adj-l', 'Capa'),
        h('div.as-adj-row',
          h('button.as-wear-opt.as-ly-down', { type: 'button', title: 'Mover abajo: queda detrás de la prenda de abajo', on: { click: () => layer(-1) } }, '⤓ Mover abajo'),
          h('button.as-wear-opt.as-ly-up', { type: 'button', title: 'Mover arriba: queda delante de la prenda de arriba', on: { click: () => layer(1) } }, '⤒ Mover arriba'))),
      // Animación de la prenda (por ahora solo el binky: chupa el chupete). Se prende / apaga acá.
      h('div.as-adj-sec.as-adj-an', { hidden: true }, h('span.as-adj-l', 'Animación'),
        h('div.as-adj-row', h('button.as-wear-opt.as-anim-t', { type: 'button', title: 'Prender / apagar la animación de esta prenda', on: { click: () => { if (adjId) W8.setAnim(adjId, !W8.animOn(adjId)).then(paintAdj); } } }, ''))),
      adjInfo,
      h('div.as-adj-row.as-adj-end',
        h('button.as-wear-opt.as-adj-reset', { type: 'button', on: { click: () => { if (adjId) { W8.resetAdj(adjId); paintAdj(); } } } }, 'Como estaba'),
        h('button.as-wear-opt.as-adj-done', { type: 'button', on: { click: () => closeAdj() } }, '✓ Listo')));
    function paintAdj() {
      if (!adjId) return;
      const a = W8.getAdj(adjId);
      const cur = WW.get(), n = cur.length, i = cur.indexOf(adjId);
      adjInfo.textContent = `Tamaño ${Math.round(a.s * 100)}% · forma ${a.q > 1.001 ? 'aplastada' : a.q < 0.999 ? 'estirada' : 'normal'} · giro ${a.r}° · capa ${i + 1} de ${n}`;
      adjPanel.querySelector('.as-adj-reset').disabled = !W8.isAdjusted(adjId);
      adjPanel.querySelector('.as-ly-down').disabled = i <= 0;        // ya está abajo de todo
      adjPanel.querySelector('.as-ly-up').disabled = i < 0 || i >= n - 1;   // ya está arriba de todo
      const an = W8.hasAnim(adjId), on = an && W8.animOn(adjId), ab = adjPanel.querySelector('.as-anim-t');
      adjPanel.querySelector('.as-adj-an').hidden = !an;
      ab.textContent = on ? 'Animación: on' : 'Animación: off'; ab.classList.toggle('on', on);
    }
    function layer(dir) { if (adjId) WW.moveLayer(adjId, dir).then(paintAdj); }
    function openAdj(id) {
      const it = W8.items().find(x => x.id === id); if (!it) return;
      adjId = id; adjTitle.textContent = `${it.ic} Ajustar: ${it.label}`;
      wearMenu.classList.add('adjusting'); adjPanel.hidden = false; paintAdj();
    }
    function closeAdj() { adjId = null; wearMenu.classList.remove('adjusting'); adjPanel.hidden = true; paintWear(); }

    /* ＋ Prendas propias con una imagen. Si no es PNG, o es un PNG con fondo,
       pregunta si sacarle el fondo automáticamente (y muestra cómo queda). */
    const fileIn = h('input', { type: 'file', accept: 'image/*', hidden: true, on: { change: () => { const f = fileIn.files && fileIn.files[0]; fileIn.value = ''; if (f) addFromFile(f); } } });
    function askBackground(orig, clean, notPng) {
      const pv = (c, cap) => h('figure.as-bg-pv', h('div.as-bg-box', h('img', { src: c.toDataURL('image/png'), alt: cap })), h('figcaption', cap));
      return new Promise(resolve => {
        DX.ui.dialog({ title: 'Sacar el fondo', icon: '🪄', width: 460,
          body: h('div.as-bg-ask',
            h('p.dlg-msg', notPng ? 'La imagen no es PNG, así que tiene fondo.' : 'Este PNG tiene fondo.'),
            h('p.dlg-msg', '¿Querés que le saque el fondo automáticamente?'),
            h('div.as-bg-pvs', pv(orig, 'Así como está'), pv(clean, 'Sin fondo'))),
          actions: [{ label: 'Cancelar', value: null }, { label: 'Dejarle el fondo', value: false }, { label: 'Sí, sacar el fondo', kind: 'primary', value: true }],
          onClose: v => resolve(v === undefined ? null : v) });
      });
    }
    async function addFromFile(file) {
      const IM = W8.image;
      if (!/^image\//.test(file.type || '') && !/\.(png|jpe?g|webp|gif|bmp|avif|svg)$/i.test(file.name || '')) { DX.ui.toast('Eso no es una imagen.', 'warn'); return; }
      let c;
      try { c = await IM.loadFile(file); } catch (err) { DX.ui.toast('No se pudo abrir esa imagen.', 'warn'); return; }
      const notPng = !IM.isPng(file);
      if (notPng || IM.hasBackground(c)) {
        const copy = document.createElement('canvas'); copy.width = c.width; copy.height = c.height; copy.getContext('2d').drawImage(c, 0, 0);
        IM.removeBackground(copy);
        const ans = await askBackground(c, copy, notPng);
        if (ans === null) return;   // canceló
        if (ans) c = copy;
      }
      const src = IM.toDataUrl(c);
      if (!src) { DX.ui.toast('La imagen quedó vacía (era todo fondo).', 'warn'); return; }
      const name = await DX.ui.prompt({ title: 'Nueva prenda', icon: '👕', label: '¿Cómo se llama?', value: (file.name || 'Prenda').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 40) || 'Prenda', okLabel: 'Agregar' });
      if (!name) return;
      const id = await W8.addCustom(name, src);
      if (wearWho === 'main') await W8.set(W8.get().concat(id)); else await WW.setF(WW.get().concat(id));   // se la pone enseguida…
      renderWearList(); wearMenu.hidden = false; openAdj(id);   // …y abre el ajuste para acomodarla
      DX.ui.toast(`Listo: «${name}» está en Vestimenta. Acomodala con las flechas.`, 'ok');
    }
    async function delCustom(it) {
      if (!await DX.ui.confirm({ title: 'Borrar prenda', icon: '🗑', danger: true, okLabel: 'Borrar', message: `¿Borrar «${it.label}» de Vestimenta?` })) return;
      if (adjId === it.id) closeAdj();
      await W8.removeCustom(it.id); renderWearList();
    }
    /* 👕 ¿A quién vestís? BunnyBuddy o cualquiera de los otros pets (cada uno tiene su ropa). */
    let wearWho = 'main';
    const BP = () => DX.bunnyPets;
    const wearPets = () => (BP() ? BP().friends().filter(f => !f.dead && !f.boxed) : []);
    const whoF = () => (wearWho === 'main' ? null : wearPets().find(f => f.id === wearWho) || null);
    const WW = {
      get: () => { if (wearWho === 'main') return W8.get(); const f = whoF(); return f ? (f.wear || []).slice() : []; },
      async setF(list) { const f = whoF(); if (!f) return; await BP().saveFriendPatch(f.id, { wear: list }); if (W8.refresh) W8.refresh(); },
      toggle(id) { if (wearWho === 'main') return W8.toggle(id); const cur = WW.get(); return WW.setF(cur.includes(id) ? cur.filter(x => x !== id) : cur.concat(id)); },
      clear() { return wearWho === 'main' ? W8.clear() : WW.setF([]); },
      moveLayer(id, dir) {
        if (wearWho === 'main') return W8.moveLayer(id, dir);
        const cur = WW.get(), i = cur.indexOf(id), j = i + dir; if (i < 0 || j < 0 || j >= cur.length) return Promise.resolve();
        [cur[i], cur[j]] = [cur[j], cur[i]]; return WW.setF(cur);
      },
    };
    const wearWhoRow = h('div.as-wear-who.as-wear-list');
    function renderWho() {
      const list = wearPets();
      if (wearWho !== 'main' && !list.some(f => f.id === wearWho)) wearWho = 'main';
      wearWhoRow.hidden = !list.length;
      const b = (id, label) => h('button.as-wear-opt.as-who-b' + (wearWho === id ? '.on' : ''), { type: 'button', on: { click: () => { wearWho = id; renderWearList(); } } }, label);
      wearWhoRow.replaceChildren(h('span.as-adj-l', 'Vestir a:'), b('main', `🐰 ${typeof petName === 'function' ? petName() : 'BunnyBuddy'}`), ...list.map(f => b(f.id, `${f.grow != null && f.grow < 1 ? '🍼' : '🐇'} ${f.name || 'pet'}`)));
    }
    const wearList = h('div.as-wear-items.as-wear-list');
    function renderWearList() {
      renderWho();
      wearList.replaceChildren(...(W8 ? W8.items() : []).map(it => h('div.as-wear-row',
        h('button.as-wear-opt', { type: 'button', role: 'menuitemcheckbox', 'data-id': it.id, on: { click: () => { Promise.resolve(WW.toggle(it.id)).then(paintWear); } } },
          h('span.as-wear-ck', { 'aria-hidden': 'true' }), it.src || (it.id === 'binky' && W8.img && W8.img('binky')) ? h('img.as-wear-thumb', { src: it.src || W8.img('binky'), alt: '' }) : h('span', it.ic), ` ${it.label}`),
        h('button.as-wear-edit', { type: 'button', 'data-id': it.id, title: `Ajustar ${it.label}: mover, tamaño, forma, giro`, 'aria-label': `Ajustar ${it.label}`, on: { click: () => openAdj(it.id) } }, '✎'),
        it.custom ? h('button.as-wear-del', { type: 'button', title: `Borrar ${it.label}`, 'aria-label': `Borrar ${it.label}`, on: { click: () => delCustom(it) } }, '🗑') : null)));
      paintWear();
    }
    const wearMenu = h('div.as-wear-menu', { hidden: true, role: 'menu' },
      h('b.as-wear-t.as-wear-list', 'Vestimenta · se pueden combinar'),
      wearWhoRow, wearList,
      h('div.as-wear-row.as-wear-list',
        h('button.as-wear-opt.as-wear-add', { type: 'button', title: 'Agregar una prenda con una imagen de la compu (PNG, JPG…)', on: { click: () => fileIn.click() } }, h('span', '＋'), ' Agregar con imagen…'),
        h('button.as-wear-opt.as-wear-add.as-wear-paste', { type: 'button', title: 'Pegar una imagen copiada (también: Ctrl+V)', on: { click: () => pasteButton() } }, h('span', '📋'), ' Pegar')),
      h('span.as-wear-hint.as-wear-list', 'También podés arrastrar una imagen hasta acá o pegarla con Ctrl+V.'),
      h('button.as-wear-opt.as-wear-clear.as-wear-list', { type: 'button', on: { click: () => { Promise.resolve(WW.clear()).then(paintWear); } } }, h('span', '✖'), ' Quitar todo'),
      adjPanel, fileIn);
    function paintWear() {
      const cur = W8 ? WW.get() : [];
      for (const b of wearMenu.querySelectorAll('.as-wear-opt[data-id]')) { const on = cur.includes(b.dataset.id); b.classList.toggle('on', on); b.setAttribute('aria-checked', on ? 'true' : 'false'); }
      for (const b of wearMenu.querySelectorAll('.as-wear-edit')) { b.hidden = !cur.includes(b.dataset.id); b.classList.toggle('moved', !!(W8 && W8.isAdjusted(b.dataset.id))); }
      wearMenu.querySelector('.as-wear-clear').disabled = !cur.length;
      wearSlot.classList.toggle('on', W8 ? W8.get().length > 0 : false);
      if (adjId && !cur.includes(adjId)) closeAdj();
    }
    function toggleWearMenu() { wearMenu.hidden = !wearMenu.hidden; if (wearMenu.hidden) closeAdj(); else renderWearList(); paintWear(); }
    if (W8) S.on(ch => { if (ch.has(`settings:${W8.CKEY}`) && !wearMenu.hidden) renderWearList(); });   // prendas propias agregadas / borradas
    const flashSlot = slot('🔦', 'Linterna', e => flashSlotDown(e));
    const binkySlot = slot('🍼', 'Binky', e => binkySlotDown(e));
    if (DX.bunnyWear && DX.bunnyWear.img && DX.bunnyWear.img('binky')) binkySlot.firstChild.replaceChildren(h('img.as-slot-img', { src: DX.bunnyWear.img('binky'), alt: '' }));
    const tray = h('div.as-tray', shopSlot, flashSlot, binkySlot, spongeSlot, showerSlot, dryerSlot, combSlot, ballSlot, teddySlot, bookSlot, bedSlot, petBedSlot, quiltSlot, wearSlot, lolliSlot, pillSlot, potionSlot, meatSlot, fenceSlot, malletSlot, sawSlot);
    const coinTag = h('span.as-coins', { title: 'Tus monedas: las ganás terminando consignas (2), trabajos (6) y por cada hora de estudio (4)' });
    const mainNeeds = h('div.as-needs', need('clean', '🛁', 'Limpieza'), need('energy', '😴', 'Energía'), need('fun', '🎾', 'Felicidad'),
        need('food', '🥕', 'Hambre', 'Panza llena = no tiene hambre. Arrastrá una zanahoria hasta él para darle de comer.'),
        need('love', '💞', 'Amistad', 'Sube cuando le das de comer, jugás con él o lo acariciás. Baja cuando le pegás.'));
    const el = h('aside.as-care', { hidden: true },
      h('div.as-files-h', h('b', '🐰 Cuidados'), h('span.grow'), coinTag, h('button.ibtn.sm', { type: 'button', title: 'Cerrar', on: { click: () => onClose && onClose() } }, '×')),
      DX.bunnyPets ? DX.bunnyPets.lifePanel() : null,
      mainNeeds, DX.bunnyPets && DX.bunnyPets.barsPanel ? DX.bunnyPets.barsPanel(mainNeeds) : null,
      status, stage, tray, wearMenu);
    stage.addEventListener('pointerdown', () => { if (!adjId) wearMenu.hidden = true; });   // tocar el escenario cierra el menú (no mientras ajustás una prenda)

    /* Agregar prendas también pegando (📋 / Ctrl+V) o arrastrando una imagen hasta Cuidados
       (de la compu o de otra página web). Pasa por lo mismo: pregunta si sacar el fondo. */
    const pastedName = f => {
      const ext = ((f.type || '').split('/')[1] || 'png').replace('jpeg', 'jpg').replace(/\+.*$/, '');
      return /^image\.\w+$/i.test(f.name || '') || !f.name ? new File([f], `Imagen pegada.${ext}`, { type: f.type }) : f;
    };
    async function pasteButton() {
      if (!navigator.clipboard || !navigator.clipboard.read) { DX.ui.toast('Copiá una imagen y apretá Ctrl+V acá en Cuidados.', 'info'); return; }
      try {
        for (const it of await navigator.clipboard.read()) {
          const type = it.types.find(t => t.startsWith('image/'));
          if (type) { const b = await it.getType(type); addFromFile(new File([b], `Imagen pegada.${type.split('/')[1].replace('jpeg', 'jpg')}`, { type })); return; }
        }
        DX.ui.toast('No hay ninguna imagen copiada. Copiá una imagen y volvé a tocar 📋 Pegar.', 'warn');
      } catch (err) { DX.ui.toast('No pude leer lo copiado. Probá con Ctrl+V acá en Cuidados.', 'info'); }
    }
    // Ctrl+V: solo si lo último que tocaste fue este panel (así no le roba el pegado a otras ventanas)
    let lastHere = false;
    document.addEventListener('pointerdown', e => { lastHere = el.contains(e.target); }, true);
    window.addEventListener('paste', e => {
      if (!W8 || !lastHere || el.hidden || !el.isConnected || el.offsetParent === null || !e.clipboardData) return;
      const t = e.composedPath()[0] || e.target;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;   // escribiendo en un campo
      const f = [...e.clipboardData.files].find(x => (x.type || '').startsWith('image/'));
      if (!f) return;
      e.preventDefault(); e.stopPropagation();
      addFromFile(pastedName(f));
    }, true);
    // Arrastrar y soltar una imagen sobre Cuidados
    if (W8 && DX.dnd && DX.dnd.target) {
      DX.dnd.target(el, {
        files: e => [...(e.dataTransfer && e.dataTransfer.items || [])].some(i => i.kind === 'file' && (!i.type || i.type.startsWith('image/'))),
        web: true,
        accept: () => null,   // lo que se arrastra dentro del escritorio (archivos de la app) no
        label: () => '👕 Soltá la imagen para agregarla a Vestimenta',
        drop: async ({ files, web }) => {
          let f = files && files.find(x => (x.type || '').startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|avif|svg)$/i.test(x.name || ''));
          if (!f && web) {
            const r = await DX.dnd.resolveWeb(web);
            if (r.file) f = r.file;
            else { DX.ui.toast('Esa página no deja copiar la imagen. Guardala en la compu y arrastrala desde ahí (o copiala y pegala con Ctrl+V).', 'warn'); return; }
          }
          if (!f) { DX.ui.toast('Eso no es una imagen.', 'warn'); return; }
          addFromFile(f);
        },
      });
    }
    /** ¿El puntero está sobre la bandeja? (para guardar la pelota o el peluche) */
    const overTray = ev => { const r = tray.getBoundingClientRect(); return ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top - 6 && ev.clientY <= r.bottom; };

    /* ---------- Ánimo de fondo ----------
       confianza = amistad − dolido/2 → miedo (<15) · desconfiado (<40) · bien · feliz (≥70 y sin dolor) */
    const moodC = { t: 0, v: null };
    function mood() {
      const now = performance.now();
      if (!moodC.v || now - moodC.t > 400) {
        const v = N().get(), love = v.love + (pending.love || 0), hurt = Math.max(0, (v.hurt || 0) + (pending.hurt || 0)), trust = love - hurt * 0.5;
        moodC.v = { love, hurt, trust, sleeping: v.sleeping, energy: v.energy + (pending.energy || 0), tier: trust < 15 ? 'fear' : trust < 40 ? 'wary' : trust >= 70 && hurt < 10 ? 'happy' : 'ok', sick: !!v.sick, fever: v.sick ? (v.fever || 0) : 0 };
        moodC.t = now;
      }
      return moodC.v;
    }

    function paint() {
      const v = N().get();
      for (const k of Object.keys(bars)) {
        const x = Math.round(Math.max(0, Math.min(100, v[k] + (pending[k] || 0))));
        bars[k].fill.style.width = `${x}%`; bars[k].val.textContent = `${x}%`;
        bars[k].fill.classList.toggle('low', x < 30);
      }
      paintShopSlots();
      const dead = !!v.dead;
      stage.classList.toggle('dead', dead);
      if (dead) {   // 🪦 se murió: lápida en el medio y no se puede hacer nada (salvo la tienda)
        if (!stage.dxDead) { stage.dxDead = true; deathCleanup(); }
        for (const b of tray.querySelectorAll('.as-slot')) b.disabled = ![shopSlot, potionSlot, pillSlot, meatSlot, fenceSlot, lolliSlot, malletSlot, sawSlot].includes(b);
        const corpse = !!v.corpse;
        stage.classList.toggle('corpse', corpse); stage.classList.toggle('floor', corpse); bun.classList.toggle('lying', corpse);
        stage.classList.remove('cold', 'collapsed', 'inbed'); quilt.hidden = true; qItem.hidden = true;
        if (corpse) { status.textContent = `💀 ${petName()} se murió… su cuerpito quedó tirado en el piso. Tocalo para decidir qué hacer.`; return; }
        if (v.gone) { status.textContent = `${petName()} ya no está… Comprá un 🐰 newpet en la 🛒 Tienda para tener un BunnyBuddy nuevo.`; return; }
        status.textContent = `🪦 ${petName()} se murió… Ya no podés hacer nada con él. En la 🛒 Tienda: unos 🧪 químicos sospechosos quizás hagan algo sobre la lápida o un 🐰 newpet te da un BunnyBuddy nuevo.`;
        return;
      }
      if (stage.dxDead) { stage.dxDead = false; stage.classList.remove('corpse'); for (const b of tray.querySelectorAll('.as-slot')) b.disabled = false; }
      const asleep = v.sleeping, bathing = mode === 'soap' || mode === 'rinse';
      if (asleep) B.hide = false;
      const hiding = !asleep && !!B.hide;   // muy asustado: en la cama, tapado y temblando, sin dormir
      if (asleep || hiding) B.tucked = false;
      const tucked = !asleep && !hiding && !!B.tucked;   // lo metiste en la cama a la fuerza (despierto)
      stage.classList.toggle('night', (asleep || hiding) && S.setting('bunnyRoomLight', true) === false);   // de noche solo si apagaste la luz
      // Durmiendo: acostado, horizontal contra el piso (en la cama o porque se quedó sin energía)
      const collapsed = !asleep && !!v.sick && (v.fever || 0) >= (N().FEVER_COLLAPSE || 75) && !B.held && !B.flung;   // 🥵 fiebre muy alta: tirado en el piso
      stage.classList.toggle('floor', asleep || collapsed); bun.classList.toggle('lying', asleep || hiding || tucked || collapsed); stage.classList.toggle('collapsed', collapsed);
      stage.classList.toggle('hiding', hiding);
      stage.classList.toggle('tucked', tucked);
      // En la cama (si se quedó sin energía, en el piso, sin cama)
      const inBed = (asleep && !v.floor || hiding || tucked) && !!DX.bunnyBedImg;
      // Dormido usa el dibujo normal (con la carita de mimos / comiendo / leyendo la imagen tiene otro ancho)
      const idleSrc = DX.bunnyIdleImg || DX.bunnyHeadsetImg;
      if (asleep && bun.src !== idleSrc && [DX.bunnyPetImg, DX.bunnyEatingImg, DX.bunnyReadingImg].includes(bun.src)) bun.src = idleSrc;
      layLie();
      stage.classList.toggle('inbed', inBed); bed.hidden = !(inBed || (BED.placed && !!DX.bunnyBedImg));
      bed.classList.toggle('movable', BED.placed && !inBed && !asleep);
      const qOn = inBed && Q.where === 'bed';
      if (quilt.hidden === qOn) { quilt.hidden = !qOn; if (qOn) syncQuilt(); }
      // 🥶 Durmiendo en la cama sin acolchado: frío (y si pasa seguido, se puede enfermar)
      const coldBed = asleep && inBed && Q.where === 'tray';
      stage.classList.toggle('cold', coldBed); bun.classList.toggle('shiver', hiding || coldBed);
      if (coldBed && !wasAsleep) Promise.resolve(N().coldNight()).then(() => { moodC.v = null; paint(); });
      showQItem();
      if (!bed.hidden) layoutBed();
      // La cama está donde la pusiste (si no la pusiste, al medio); acostado, él también
      const bx = bedX();
      bed.style.left = `${bx}px`;
      if (inBed) { bun.style.left = `${bx}px`; bun.style.transform = ''; zzz.style.left = `${bx + (bun.offsetHeight || 137) * 0.35}px`; }
      else zzz.style.left = '';
      // A veces le cuesta dormir: se mueve y hace ruiditos (con el peluche se duerme tranquilo)
      const restless = asleep && v.restless;
      stage.classList.toggle('restless', restless); bun.classList.toggle('restless', restless);
      const crying = restless && v.crying;   // le sacaste el peluche: llora
      stage.classList.toggle('sobbing', crying); bun.classList.toggle('sobbing', crying);   // («crying» es el llanto despierto)
      if (!asleep && wasAsleep && T.bun && T.inBed) { T.inBed = false; T.keepUntil = performance.now() + rnd(8000, 15000); teddy.classList.remove('inbed'); ensureLoop(); }   // se despertó abrazado al peluche
      if (asleep && !wasAsleep && inBed && pets && pets.mainWentToBed) pets.mainWentToBed();   // 🛏 ¿ya había un pet acostado?
      wasAsleep = asleep;
      if (!asleep && v.energy + (pending.energy || 0) <= 0) fallAsleep();
      setSlot(spongeSlot, 'Esponja', mode === 'soap', (asleep || hiding) && !petsOut(), bathing ? 'Arrastrá la esponja y pasala por encima de él (clic = terminar el baño)' : 'Arrastrá la esponja y pasala por encima de él para enjabonarlo');
      setSlot(showerSlot, 'Ducha', mode === 'rinse', (asleep || hiding) && !petsOut(), 'Arrastrá la ducha por encima de él para sacarle la espuma');
      setSlot(combSlot, 'Peine', false, asleep || hiding, 'Arrastrá el peine y pasalo por encima de él para peinarlo');
      setSlot(ballSlot, 'Pelota', mode === 'play', asleep || hiding, mode === 'play' ? 'Arrastrá la pelota de vuelta a la bandeja (o clic) para guardarla' : 'Arrastrá la pelota al escenario y tirásela');
      setSlot(teddySlot, 'Peluche', T.out, (asleep && T.out) || bathing,
        restless && !T.out ? 'Le cuesta dormir: arrastrá el peluche hasta él para que se duerma tranquilo'
          : asleep && !T.out ? 'Está durmiendo: arrastrá el peluche hasta él para que duerma abrazado (sube la felicidad y la amistad)'
          : T.out ? 'Arrastrá el peluche de vuelta a la bandeja (o clic) para guardarlo' : 'Arrastrá el peluche hasta él para dárselo');
      setSlot(bookSlot, 'Libro', B.read > performance.now(), asleep || hiding || bathing, B.read > performance.now() ? 'Está leyendo (clic = sacarle el libro)' : 'Arrastrá el libro hasta él y se pone a leer: lo relaja (baja la energía) y lo entretiene (sube la diversión)');
      const terror = terrorNow();
      setSlot(bedSlot, asleep ? 'Despertar' : hiding || tucked ? 'Sacarlo' : BED.placed ? 'Guardar cama' : 'Cama', asleep || hiding || tucked || BED.placed, !asleep && !hiding && !tucked && bathing,
        asleep ? 'Clic para despertarlo' : hiding || tucked ? 'Clic para sacarlo de la cama'
          : BED.placed ? 'La cama está en el escenario: arrastrala para moverla, o clic acá para guardarla. Arrastrá a BunnyBuddy hasta la cama para acostarlo.'
          : terror ? 'Está aterrado: arrastrá la cama hasta él y se mete a temblar bajo la mantita'
          : 'Arrastrá la cama al escenario y ponela donde quieras. Si la soltás encima de él y tiene sueño, se duerme; si no, arrastralo vos hasta la cama.');
      const md = mood();
      setSlot(dryerSlot, 'Secador', !!v.wet, false, v.wet ? '¡Está mojado! Arrastrá el secador y pasalo por encima de él para secarlo (si no, se puede enfermar)' : 'Secador de pelo: arrastralo por encima de él (sirve después de bañarlo o mojarlo)');
      const wetT = v.wet ? Date.now() - v.wet : 0, cold = wetT >= N().WET_COLD_MS;
      const healthTxt = v.wet && !asleep ? (cold
        ? (v.sick ? 'Está empapado 💧 y temblando… se enfermó por estar mojado tanto tiempo 🤧 ¡Secalo con el secador! '
          : `Está mojado 💧 y tiembla de frío 🥶. ¡Secalo con el secador! Si sigue así ${Math.max(0, Math.ceil((N().WET_SICK_MS - wetT) / 1000))} s más, se enferma. `)
        : 'Está mojado 💧 (gotea). Secalo con el secador antes de que le dé frío. ')
        : v.sick && (v.fever || 0) >= (N().FEVER_COLLAPSE || 75) && !asleep ? '🥵 ¡Tiene muchísima fiebre! Se tiró al piso y no puede caminar. Llevalo a la cama (arrastralo) y tapalo con el acolchado. Si lo seguís maltratando, se muere. '
        : v.sick && (v.fever || 0) >= (N().FEVER_SHOW || 25) ? '🌡 Tiene fiebre (mirá su frente): metelo en la cama bien tapadito y dejalo dormir para que le baje. '
        : v.sick ? `Está enfermo 🤧 (estornuda y tiene moquito): le baja la energía y la felicidad y camina más lento. Metelo en la cama tapadito y tratalo bien unos minutos y se cura. Si lo seguís lastimando, se puede morir. ` : '';
      status.textContent = healthTxt + (crying ? `Está llorando porque le sacaste el peluche 😭 y así casi no descansa (energía ${Math.round(v.energy)}%). Devolvéselo para que se calme.`
        : restless ? `Le está costando dormir… 😣 (energía ${Math.round(v.energy)}%, descansa poco). Dale el 🧸 peluche para que se duerma tranquilo.`
        : hiding && performance.now() < (B.binkyHideUntil || 0) ? 'Se escondió en la cama a llorar porque le sacaste el binky 😭. Devolvéselo (arrastrá el chupete hasta él) y mimalo para que se le pase más rápido.'
        : hiding ? 'Está aterrado 😰: se metió en la cama y tiembla bajo la mantita, pero no puede dormir. Dale el 🧸 peluche, comida o caricias para que se calme.'
        : tucked ? (performance.now() < (B.obeyUntil || 0) ? 'Está en la cama quietito 😶… si lo dejás un rato, se va a terminar durmiendo.' : 'Lo metiste en la cama pero no tiene sueño 😤: va a intentar salirse. Volvé a acostarlo.')
        : asleep && Q.where === 'tray' && inBed ? `Durmiendo sin acolchado: tiene frío 🥶 y duerme mal. Arrastrá el acolchado desde la bandeja hasta la cama para taparlo.`
        : asleep ? `Durmiendo${T.inBed ? ' abrazado a su peluche 🧸' : ''}… energía ${Math.round(v.energy)}%. Se despierta solo cuando descansó.`
        : mode === 'soap' ? (soap >= 100 ? 'Ya está enjabonado: arrastrá la 🚿 ducha por encima y sacale toda la espuma.' : `Arrastrá la 🧽 esponja por encima de él (${Math.round(soap)}%).`)
        : mode === 'rinse' ? (soap < 100 ? `Primero enjabonalo con la 🧽 esponja (${Math.round(soap)}%).` : `Enjuagalo con la 🚿 ducha hasta sacarle toda la espuma (quedan ${foam.length}).`)
        : terror ? 'Está MUY asustado 😰: no quiere sus juguetes, se esconde en un rincón y huye del cursor. Podés llevarlo a la cama, darle de comer y acariciarlo mientras come.'
        : md.tier === 'fear' ? 'Te tiene miedo, pero igual quiere sus juguetes. Tratalo bien: dale de comer y acaricialo mientras come.'
        : mode === 'play' ? 'Tirale la pelotita (si la alcanza, te la saca de la mano). Arrastralo para levantarlo y tirarlo, frotalo para acariciarlo; clic derecho = pegarle. Para guardarla, arrastrala a la bandeja.'
        : v.food < 30 ? 'Tiene hambre. Arrastrale una zanahoria.' : v.energy < 30 ? 'Tiene mucho sueño.' : v.clean < 15 ? 'Está muy sucio y huele feo 🤢 Bañalo con la 🧽 esponja y la 🚿 ducha.' : v.clean < 30 ? 'Está bastante sucio: le salen manchas y polvo.'
        : md.hurt >= 45 ? 'Está dolido por los golpes… se le va pasando de a poco.' : md.tier === 'wary' ? 'Todavía desconfía un poco de vos: tratalo bien.'
        : v.fun < 30 ? 'Está aburrido.' : v.energy < 50 ? 'Tiene un poco de sueño.' : md.tier === 'happy' ? 'Está feliz con vos 💕' : 'Está bien.');
      if (healthTxt && !status.textContent.endsWith(' ')) status.textContent = status.textContent.replace(/(Está bien\.|Está feliz con vos 💕)$/, '').trim();
      ensureLoop(); idleMark();
    }
    /** Acostado: corrimiento exacto según lo que mide el dibujo (girado 90°, el centro queda donde estaba). */
    function layLie() {
      const lw = bun.offsetWidth, lh = bun.offsetHeight;
      if (lw && lh) bun.style.setProperty('--lie-x', `${(-(lw + lh) / 2).toFixed(1)}px`);
    }
    bun.addEventListener('load', () => { layLie(); if (!quilt.hidden) syncQuilt(); });
    /* Los cambios se juntan y se guardan cada medio segundo */
    function bump(k, d) { pending[k] = (pending[k] || 0) + d; moodC.v = null; paint(); if (!flushT) flushT = setTimeout(flush, 500); }
    async function flush() {
      flushT = 0; const p = pending; pending = {};
      for (const k of Object.keys(p)) if (p[k]) await N().add(k, p[k]);
      moodC.v = null; paint();
    }
    const stageXY = e => { const r = stage.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    function moveTool(e) { const p = stageXY(e); tool.style.left = `${p.x}px`; tool.style.top = `${p.y}px`; }

    /* ======================= BAÑO ======================= */
    let foam = [], soap = 0, lastFx = 0;
    function startBath() {
      stopMode(); hideTeddy(); stopReading(); mode = 'soap'; soap = 0;
      stage.classList.add('bath'); pickTool('soap');
      bun.style.left = '50%'; paint();
    }
    function onBun(e, pad = 0.15) {
      const br = bun.getBoundingClientRect();
      return e.clientX > br.left + br.width * pad && e.clientX < br.right - br.width * pad && e.clientY > br.top + br.height * 0.05 && e.clientY < br.bottom;
    }
    function soapMove(e) {
      const now = performance.now();
      if (!onBun(e) || now - lastFx < 45) return;
      lastFx = now;
      const p = stageXY(e), s = rnd(10, 26);
      const f = h('i.as-foam', { 'aria-hidden': 'true' });
      Object.assign(f.style, { left: `${p.x + rnd(-16, 16)}px`, top: `${p.y + rnd(-12, 12)}px`, width: `${s}px`, height: `${s}px` });
      stage.append(f); foam.push(f);
      if (DX.bunnySound) DX.bunnySound.sfx('bubble');   // burbujitas
      if (foam.length > 85) foam.shift().remove();
      soap = Math.min(100, soap + 0.75);   // el baño dura más: hay que enjabonarlo un buen rato
      washBlood(0.6);   // 🩸 el jabón le va sacando la sangre
      if (N().get().clean + (pending.clean || 0) < 70) bump('clean', 0.5); else paint();
    }
    /** Elegir herramienta del menú de baño. */
    function pickTool(k) {
      if (mode !== 'soap' && mode !== 'rinse') return;
      mode = k; stage.classList.toggle('rinse', k === 'rinse'); tool.textContent = k === 'rinse' ? '🚿' : '🧽';
      paint();
    }
    /** Arrastrar la esponja o la ducha desde la bandeja: mientras la tenés agarrada, la pasás por encima.
        Al soltarla vuelve a la bandeja (el baño queda a medias hasta que lo termines).
        Un clic sin arrastrar, con el baño empezado, lo termina. */
    let toolOn = false;
    /** 🧽🚿 Bañar solo a los otros pets (BunnyBuddy duerme, se escondió o no está) */
    function petToolDrag(e, k) {
      e.preventDefault();
      toolOn = true; tool.textContent = k === 'rinse' ? '🚿' : '🧽'; stage.classList.add('tooling'); moveTool(e);
      if (k === 'rinse' && DX.bunnySound) DX.bunnySound.loop('shower', true);
      let fxT = 0;
      const move = ev => {
        moveTool(ev);
        const fr = pets && (pets.friendAt(ev.clientX, ev.clientY) || (k === 'rinse' ? pets.friendAt(ev.clientX, ev.clientY + 60) : null));
        if (fr) pets.wash(fr, 3, k === 'soap' ? 'soap' : 'rinse');
        const p = stageXY(ev), now = performance.now();
        if (k === 'rinse') { if (pets) pets.washFloor(p.x); if (now - fxT > 40) { fxT = now; for (let i = 0; i < 2; i++) { const d = h('i.as-drop', { 'aria-hidden': 'true' }); Object.assign(d.style, { left: `${p.x + rnd(-14, 14)}px`, top: `${p.y + 12}px` }); d.style.setProperty('--fall', `${Math.max(30, stage.clientHeight - p.y - 20)}px`); stage.append(d); setTimeout(() => d.remove(), 700); } } }
        else if (fr && now - fxT > 60) { fxT = now; if (DX.bunnySound) DX.bunnySound.sfx('bubble'); }
      };
      const up = () => {
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
        toolOn = false; stage.classList.remove('tooling'); tool.textContent = '';
        if (DX.bunnySound) DX.bunnySound.loop('shower', false);
      };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    }    function toolDrag(e, k) {
      if (e.button !== 0) return;
      if (isDead() || N().get().sleeping || B.hide) { if (petsOut()) petToolDrag(e, k); return; }   // él no puede: igual bañás a los otros pets
      e.preventDefault();
      if (k === 'rinse' && mode === 'play') { sprayDrag(e); return; }   // jugando: no es un baño, es mojarlo
      const wasBath = mode === 'soap' || mode === 'rinse', sx = e.clientX, sy = e.clientY;
      let moved = false;
      if (!wasBath) startBath();
      pickTool(k); toolOn = true; stage.classList.add('tooling'); moveTool(e);
      if (k === 'rinse' && DX.bunnySound) DX.bunnySound.loop('shower', true);   // sonido de ducha mientras la tenés
      const move = ev => {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) > 4) moved = true;
        moveTool(ev);
        if (mode === 'soap') soapMove(ev); else if (mode === 'rinse') { rinseMove(ev); if (pets) pets.washFloor(stageXY(ev).x); }
        if (pets) { const fr = pets.friendAt(ev.clientX, ev.clientY); if (fr) pets.wash(fr, k === 'soap' ? 3 : 3, k === 'soap' ? 'soap' : 'rinse'); }   // también limpia a los otros pets (la sangre se va)
      };
      const up = () => {
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
        toolOn = false; stage.classList.remove('tooling');
        if (DX.bunnySound) DX.bunnySound.loop('shower', false);
        if (!moved && wasBath && (mode === 'soap' || mode === 'rinse')) stopMode(); else paint();
      };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    }
    function rinseMove(e) {
      const now = performance.now();
      if (now - lastFx < 35) return;
      lastFx = now;
      const p = stageXY(e);
      { const bw0 = bun.offsetWidth || 120; if (Math.abs(p.x - bunX()) < bw0 * 0.5) washBlood(1.2); }   // 🩸 el agua le saca la sangre
      // Gotas de agua que caen desde la ducha
      for (let i = 0; i < 3; i++) {
        const d = h('i.as-drop', { 'aria-hidden': 'true' });
        Object.assign(d.style, { left: `${p.x + rnd(-14, 14)}px`, top: `${p.y + 12}px` });
        d.style.setProperty('--fall', `${Math.max(30, stage.clientHeight - p.y - 20)}px`);
        stage.append(d); setTimeout(() => d.remove(), 700);
      }
      // Si el agua le cae encima, queda mojado (gotea; hay que secarlo)
      const wbr = bun.getBoundingClientRect();
      if (e.clientX > wbr.left + wbr.width * 0.1 && e.clientX < wbr.right - wbr.width * 0.1 && e.clientY < wbr.bottom && !N().get().wet && !rinseMove.wetting) {
        rinseMove.wetting = true; Promise.resolve(N().setWet()).finally(() => { rinseMove.wetting = false; paint(); });
      }
      // El agua saca la espuma que está debajo de la ducha
      let removed = 0;
      foam = foam.filter(f => {
        const fx = parseFloat(f.style.left), fy = parseFloat(f.style.top);
        if (Math.abs(fx - p.x) < 24 && fy > p.y - 12) { f.classList.add('pop'); setTimeout(() => f.remove(), 260); removed++; return false; }
        return true;
      });
      if (removed) bump('clean', removed * 0.6);
      else paint();
      if (!foam.length && soap >= 100) finishBath();
    }
    /* 🚿 Mojarlo con la ducha mientras juega (sin enjabonar, no es un baño): le molesta (💢),
       escapa del chorro y baja un poco la diversión y la amistad. Al soltarla vuelve a jugar. */
    let sprayFx = 0, sprayHurt = 0;
    function sprayDrag(e) {
      toolOn = true; tool.textContent = '🚿'; stage.classList.add('tooling'); moveTool(e);
      if (DX.bunnySound) DX.bunnySound.loop('shower', true);
      // aunque no muevas el mouse, el agua sigue cayendo
      let lastEv = e; const hold = setInterval(() => sprayMove(lastEv), 60);
      const move = ev => { lastEv = ev; moveTool(ev); sprayMove(ev); if (pets) pets.washFloor(stageXY(ev).x); if (pets) { const fr = pets.friendAt(ev.clientX, ev.clientY + 60) || pets.friendAt(ev.clientX, ev.clientY); if (fr) pets.wash(fr, 3, 'rinse'); } };   // 💦 mojar a los otros pets
      const up = () => {
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
        clearInterval(hold); toolOn = false; stage.classList.remove('tooling'); paint();
        if (DX.bunnySound) DX.bunnySound.loop('shower', false);
      };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
      sprayMove(e);
    }
    function sprayMove(e) {
      if (mode !== 'play') return;
      const now = performance.now();
      if (now - sprayFx < 35) return;
      sprayFx = now;
      const p = stageXY(e);
      if (p.x < -20 || p.x > stage.clientWidth + 20 || p.y > stage.clientHeight) return;   // fuera del escenario no moja
      for (let i = 0; i < 3; i++) {
        const d = h('i.as-drop', { 'aria-hidden': 'true' });
        Object.assign(d.style, { left: `${p.x + rnd(-14, 14)}px`, top: `${p.y + 12}px` });
        d.style.setProperty('--fall', `${Math.max(30, stage.clientHeight - p.y - 20)}px`);
        stage.append(d); setTimeout(() => d.remove(), 700);
      }
      // ¿el chorro le cae encima? (el agua cae: alcanza con que esté debajo)
      const bw = bun.offsetWidth || 120, bh = bun.offsetHeight || 150, floor = stage.clientHeight - 10;
      if (Math.abs(p.x - B.x) < bw * 0.45 && p.y < floor - B.jump - bh * 0.15 && !B.held) {
        if (now > (B.splashUntil || 0)) { B.escape = 0; B.splashDir = 0; surprised(500); }
        B.splashX = p.x; B.splashUntil = now + 900; washBlood(1);
        if (now - sprayHurt > 700) {   // le molesta: de a poquito, mientras lo sigas mojando
          sprayHurt = now; B.angry = Math.max(B.angry, now + 1600);   // 💢 un ratito (no es un golpe: el flotante no se ofende)
          bump('fun', -1.5); bump('love', -0.6);
          if (!N().get().wet && !rinseMove.wetting) { rinseMove.wetting = true; Promise.resolve(N().setWet()).finally(() => { rinseMove.wetting = false; }); }   // lo mojaste
        }
      } else if (now < (B.splashUntil || 0)) B.splashX = p.x;   // sigue escapando del chorro mientras lo tengas cerca
    }
    /* 🪮 Peinarlo: arrastrá el peine desde la bandeja y pasalo por encima de él («shhk» de cepillo).
       Le gusta: sube un poquito la amistad, la diversión y lo deja más prolijo. Enojado o asustado no se deja. */
    function combDrag(e) {
      if (e.button !== 0) return;   // (dormido no lo podés peinar a él, pero sí a los otros pets)
      e.preventDefault();
      toolOn = true; tool.innerHTML = COMB_SVG; stage.classList.add('tooling'); moveTool(e);
      let lx = e.clientX, ly = e.clientY, sndT = 0, fxT = 0, refT = 0;
      const move = ev => {
        moveTool(ev);
        const d = Math.hypot(ev.clientX - lx, ev.clientY - ly); if (d < 6) return;
        lx = ev.clientX; ly = ev.clientY;
        if (!onBun(ev, 0.12) || N().get().sleeping || isDead()) {   // 🪮 peinar a los otros pets
          const fr = pets && pets.comb && pets.friendAt(ev.clientX, ev.clientY);
          if (!fr) return;
          const r0 = pets.comb(fr); if (r0 !== 'ok') return;
          const now0 = performance.now();
          if (now0 - sndT > 150) { sndT = now0; if (DX.bunnySound) DX.bunnySound.sfx('brush'); }
          if (now0 - (combDrag.hairT || 0) > 90) {
            combDrag.hairT = now0;
            const p = stageXY(ev), hr = h('i.as-hair', { 'aria-hidden': 'true' });
            Object.assign(hr.style, { left: `${p.x + rnd(-14, 14)}px`, top: `${p.y + rnd(-6, 8)}px`, filter: `hue-rotate(${fr.f.hue || 0}deg)` });
            hr.style.setProperty('--r', `${rnd(-70, 70)}deg`); hr.style.setProperty('--dx', `${rnd(-26, 26)}px`);
            hr.style.setProperty('--fall', `${Math.max(30, Math.min(140, stage.clientHeight - p.y - 14))}px`);
            hr.style.setProperty('--c', ['#7fdc6a', '#5fc94f', '#9be67f', '#4fb83f'][Math.floor(Math.random() * 4)]);
            stage.append(hr); setTimeout(() => hr.remove(), 1500);
          }
          return;
        }        const now = performance.now();
        if (upsetNow() || fearNow(now)) { if (now - refT > 900) { refT = now; refuse(); } return; }
        if (now - sndT > 150) { sndT = now; if (DX.bunnySound) DX.bunnySound.sfx('brush'); }
        // Pelitos verdes que se le caen al peinarlo
        if (now - (combDrag.hairT || 0) > 90) {
          combDrag.hairT = now;
          const p = stageXY(ev);
          for (let i = 0, n = 1 + (Math.random() < 0.5 ? 1 : 0); i < n; i++) {
            const hr = h('i.as-hair', { 'aria-hidden': 'true' });
            Object.assign(hr.style, { left: `${p.x + rnd(-14, 14)}px`, top: `${p.y + rnd(-6, 8)}px` });
            hr.style.setProperty('--r', `${rnd(-70, 70)}deg`); hr.style.setProperty('--dx', `${rnd(-26, 26)}px`);
            hr.style.setProperty('--fall', `${Math.max(30, Math.min(140, stage.clientHeight - p.y - 14))}px`);
            hr.style.setProperty('--c', ['#7fdc6a', '#5fc94f', '#9be67f', '#4fb83f'][Math.floor(Math.random() * 4)]);
            stage.append(hr); setTimeout(() => hr.remove(), 1500);
          }
        }
        if (now - fxT > 380) {
          fxT = now;
          const p = stageXY(ev), s = h('i.as-sparkle', { 'aria-hidden': 'true' }, Math.random() < 0.5 ? '✨' : '💗');
          Object.assign(s.style, { left: `${p.x + rnd(-10, 10)}px`, top: `${p.y - 10}px` }); stage.append(s); setTimeout(() => s.remove(), 900);
          bump('love', 0.3); bump('fun', 0.2); bump('hurt', -0.3);
          if (N().get().clean + (pending.clean || 0) < 90) bump('clean', 0.25);
        }
      };
      const up = () => {
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
        toolOn = false; stage.classList.remove('tooling'); tool.textContent = ''; paint();
      };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    }
    /** 🩸 Bañándolo se le va la sangre de a poco (se guarda cada tanto) */
    let bloodWash = 0;
    function washBlood(d) {
      if (!(N().get().blood > 0)) return;
      bloodWash += d;
      if (!washBlood.t) washBlood.t = setTimeout(() => { washBlood.t = 0; const x = bloodWash; bloodWash = 0; if (x) Promise.resolve(N().addBlood(-x)).then(() => { if (!(N().get().blood > 0)) quiltSay('✨ ¡limpito!'); }); }, 300);
    }
    async function finishBath() {
      mode = 'done'; stage.classList.remove('bath', 'rinse');
      await flush(); await N().add('clean', 100); await N().add('energy', 12); await N().clearBlood();   // 🩸 el baño le saca la sangre   // bañado como corresponde: queda fresquito y con energía
      if (!N().get().wet) await N().setWet();   // …pero mojado: hay que secarlo
      sparkle(); paint();
      setTimeout(() => { if (mode === 'done') { mode = 'idle'; paint(); } }, 1300);
    }
    function sparkle() {
      const sr = stage.getBoundingClientRect(), br = bun.getBoundingClientRect();
      for (let i = 0; i < 10; i++) setTimeout(() => {
        const s = h('i.as-sparkle', { 'aria-hidden': 'true' }, '✨');
        Object.assign(s.style, { left: `${br.left - sr.left + Math.random() * br.width}px`, top: `${br.top - sr.top + Math.random() * br.height * 0.8}px` });
        stage.append(s); setTimeout(() => s.remove(), 1000);
      }, i * 70);
    }

    /* ======================= DORMIR ======================= */
    /** Sin energía: deja todo, se acuesta en el piso y se duerme (zzz). */
    let fainting = false;
    async function fallAsleep() {
      if (fainting) return;
      fainting = true;
      try {
        if (B.held) { B.held = false; stage.classList.remove('grabbing'); bun.classList.remove('held'); }
        stopReading(); hideTeddy(); stopMode();
        if (flushT) { clearTimeout(flushT); await flush(); }
        await N().exhaust();
        moodC.v = null; paint();
      } finally { fainting = false; }
    }
    /* Muy cansado (energía < 20): de vez en cuando le sale una «z» */
    const yawnIv = setInterval(() => {
      if (!el.isConnected) { clearInterval(yawnIv); return; }
      if (el.hidden || mode === 'soap' || mode === 'rinse') return;
      const v = N().get();
      if (v.dead || v.sleeping || v.energy >= 20 || Math.random() > 0.35) return;
      const sr = stage.getBoundingClientRect(), br = bun.getBoundingClientRect();
      const z = h('i.as-yawn', { 'aria-hidden': 'true' }, Math.random() < 0.5 ? 'z' : 'zᶻ');
      Object.assign(z.style, { left: `${br.left - sr.left + br.width * 0.62}px`, top: `${br.top - sr.top + br.height * 0.12}px` });
      stage.append(z); setTimeout(() => z.remove(), 1900);
    }, 1200);
    async function toggleSleep() {
      stopMode();
      if (N().get().sleeping) await N().wake();
      else if (N().sleepy()) {
        // Si estaba jugando con el peluche (abrazado o tirado por ahí), se lo lleva a la cama y se duerme tranquilo
        const hug = T.bun || (T.out && !T.held); stopReading();
        if (!hug) hideTeddy();
        await N().sleep(false, hug);
        if (hug) teddyToBed();
      }
      moodC.v = null; paint();
    }
    let wasAsleep = false;
    /* La cama se puede dejar puesta en el escenario (donde quieras, y moverla). f = posición (fracción del ancho). */
    const BED_KEY = 'bunnyBedSpot';
    const BED = Object.assign({ placed: false, f: 0.78 }, S.setting(BED_KEY, null) || {});
    const bedW = () => (bun.offsetHeight || 137) * 1.55;
    function bedX() {
      const W = stage.clientWidth || 600; if (!BED.placed) return W / 2;
      const half = bedW() / 2 + 6; return Math.max(half, Math.min(W - half, BED.f * W));
    }
    const saveBed = () => S.setSetting(BED_KEY, { placed: BED.placed, f: BED.f });
    const BED_LIFT = 0.1;   // altura del colchón (fracción del alto de la cama): duerme arriba de la cama
    /** Tamaño de la cama según el conejito (acostado mide lo que mide parado). */
    function layoutBed() {
      const bh = bun.offsetHeight || 137, w = bh * 1.55;
      const ratio = bed.naturalWidth ? bed.naturalHeight / bed.naturalWidth : 0.58;
      bed.style.width = `${w.toFixed(1)}px`;
      stage.style.setProperty('--bed-lift', `${(w * ratio * BED_LIFT).toFixed(1)}px`);   // apoyado sobre el colchón
      if (T.inBed) placeTeddyInBed();
    }
    /** Posición del peluche durmiendo: abrazado contra el pecho, cerca de la cabeza (sobre la mantita). */
    function placeTeddyInBed() {
      const bh = bun.offsetHeight || 137, bw = bun.offsetWidth || 110, W = stage.clientWidth, floor = stage.clientHeight - 10;
      const ratio = bed.naturalWidth ? bed.naturalHeight / bed.naturalWidth : 0.58;
      const lift = stage.classList.contains('inbed') ? bh * 1.55 * ratio * BED_LIFT : 0;   // en el piso, sin cama
      T.x = (stage.classList.contains('inbed') ? bedX() : W / 2) + bh * 0.12; T.y = floor - lift - bw * 0.42; placeTeddy();
    }
    /** La mantita copia la caja y el giro del conejito cuadro a cuadro (así lo tapa aunque se mueva). */
    let quiltRaf = 0;
    function syncQuilt() {
      cancelAnimationFrame(quiltRaf); quiltRaf = 0;
      if (quilt.hidden || !bun.isConnected) return;
      const cs = getComputedStyle(bun), st = quilt.style;
      st.left = `${bun.offsetLeft}px`; st.top = `${bun.offsetTop}px`; st.width = `${bun.offsetWidth}px`; st.height = `${bun.offsetHeight}px`;
      st.transform = cs.transform; st.translate = cs.translate; st.rotate = cs.rotate; st.scale = cs.scale; st.transformOrigin = cs.transformOrigin;
      quiltRaf = requestAnimationFrame(syncQuilt);
    }
    new ResizeObserver(() => { if (stage.classList.contains('inbed')) layoutBed(); }).observe(stage);
    bed.addEventListener('load', () => { if (stage.classList.contains('inbed')) layoutBed(); });
    /** El peluche queda en la cama, abrazado, sobre la frazada. */
    function teddyToBed() {
      T.out = true; T.bun = true; T.held = false; T.chase = 0; T.inBed = true; T.keepUntil = Infinity;
      teddy.hidden = false; teddy.classList.remove('held', 'drop'); teddy.classList.add('hug', 'inbed');
      placeTeddyInBed();
    }
    /** Duerme mal: ruiditos de vez en cuando. */
    const NOISES = ['mmh…', 'hmm…', 'ñiii…', '*snif*', 'uff…', '😣', 'mnn…', '*se da vuelta*'];
    const SOBS = ['😭', 'buaaa…', '*snif snif*', '¿mi peluche…?', '💧💧', 'buuu…', '😢'];
    const noiseIv = setInterval(() => {
      if (!el.isConnected) { clearInterval(noiseIv); return; }
      const sob = stage.classList.contains('sobbing');   // llorando: más seguido y con lágrimas
      if (el.hidden || !stage.classList.contains('restless') || (!sob && Math.random() < 0.3)) return;
      const sr = stage.getBoundingClientRect(), br = bun.getBoundingClientRect();
      const LIST = stage.classList.contains('cold') ? ['🥶', 'brrr…', '*tirita*', '¿mi mantita…?', 'qué frío…'] : sob ? SOBS : NOISES;
      const n = h('i.as-noise', { 'aria-hidden': 'true' }, LIST[Math.floor(Math.random() * LIST.length)]);
      Object.assign(n.style, { left: `${br.right - sr.left - br.width * rnd(0.05, 0.3)}px`, top: `${br.top - sr.top - 8}px` });
      stage.append(n); setTimeout(() => n.remove(), 2200);
    }, 2000);
    /** Le sacaste el peluche mientras dormía: se pone a llorar y le cuesta mucho dormir. */
    async function takeTeddyAsleep() {
      T.inBed = false; T.bun = false; T.keepUntil = 0; B.hug = 0;
      teddy.classList.remove('hug', 'inbed');
      await flush(); sickAbuse(2); await N().cry();
      bump('love', -6); bump('fun', -6);
      moodC.v = null; paint();
    }
    /** Le diste el peluche mientras le costaba dormir: lo abraza y se duerme tranquilo. */
    async function teddyWhileAsleep() {
      if (DX.bunnySound) DX.bunnySound.sfx('teddy');
      const was = N().get().restless;
      teddyToBed();
      if (was) { await flush(); await N().calm(); }
      // Dormir abrazado al peluche lo pone contento: sube la amistad y la felicidad (diversión)
      bump('love', 8); bump('fun', 6); bump('hurt', -5);
      const br = bun.getBoundingClientRect();
      for (let i = 0; i < 6; i++) setTimeout(() => stageHeart({ clientX: br.left + br.width * rnd(0.25, 0.75), clientY: br.top + br.height * rnd(0.1, 0.5) }), i * 170);
      moodC.v = null; paint();
    }

    /* ======================= PELOTITA ======================= */
    // Pelota: libre | held (la tenés vos) | carried (la tiene él)
    const P = { x: 0, y: 0, vx: 0, vy: 0, r: 15, held: false, carried: false, lx: 0, ly: 0, lt: 0, pvx: 0, pvy: 0, heldSince: 0 };
    // Conejito: estado y animación
    const B = { x: 0, face: -1,   // -1 = mira a la izquierda (como el sprite), 1 = a la derecha
 jump: 0, jv: 0, jx: 0, jy: 0, jr: 0, shakeT: 0, state: 'chase', until: 0, target: 0, kickAt: 0, angry: 0, scared: 0, sad: 0, sadThen: false, cry: 0, surprised: 0, confused: 0, highT: 0, cursorX: null, hits: [],
      held: false, flung: false, vx: 0, hx: 0, hy: 0, grabX: 0, grabY: 0, pvx: 0, pvy: 0, lx: 0, ly: 0, lt: 0, tilt: 0, impactAt: 0,
      hug: 0, eatUntil: 0, lastHit: 0, hitsNoPet: 0, read: 0, wantT: 0, content: 0 };
    // Peluche: out (está en el escenario) · held (lo tenés vos) · bun (lo tiene él) · chase (hasta cuándo te lo persigue)
    const T = { out: false, held: false, bun: false, chase: 0, x: 0, y: 0, keepUntil: 0, lastGift: -1e9 };
    // Binky (chupete) que le sacaste: held (lo tenés vos) · chase (hasta cuándo te persigue) · kind (cómo estaba cuando se lo sacaste)
    const BK = { held: false, x: 0, y: 0, heldSince: 0, chase: 0, kind: '', t: 0, floor: null };   // floor = { x, el }: lo tiraste al piso
    /** Le tiene miedo (confianza muy baja), salvo mientras come. (Con el peluche sigue con miedo, pero no huye.) */
    const fearNow = (now = performance.now()) => mood().tier === 'fear' && now > B.eatUntil;
    /* MUY asustado (aterrado): recién ahí no quiere sus juguetes. Pasa cuando el miedo sube mucho
       (confianza bajo TERROR) o justo después de muchos golpes seguidos. Se esconde en un rincón,
       huye del cursor y tiembla. Con miedo «normal», enojado o triste igual va por sus juguetes. */
    const TERROR = 0;
    const terrorNow = (now = performance.now()) => now > B.eatUntil && (now < B.scared || mood().trust < TERROR);
    /** El peluche está tirado en el piso (no lo tiene nadie): va a buscarlo. */
    /** 🔪🔨 ¿Tenés un arma en la mano? (x en el escenario) */
    const weaponX = () => (toolOn && (tool.classList.contains('as-tool-machete') || tool.classList.contains('as-tool-mallet')) ? parseFloat(tool.style.left) || 0 : null);
    const teddyLying = () => T.out && !T.bun && !T.held && !T.inBed && !T.pet;   // (T.pet = lo tiene otro pet)
    /** Fuera del juego, el loop sigue andando si tiene que esconderse, perseguir, buscar o abrazar el peluche. */
    const needRoam = now => mode === 'idle' && !mood().sleeping && !isDead() && !B.hide && !B.tucked && ((BK.held && BK.chase > now) || (BK.floor && !BK.held) || B.stroll || !!B.hunt || Q.where === 'floor' || Q.where === 'bun' || B.qBack || B.qResign || (B.qWant && Q.where === 'held') || (B.mourn && B.mourn.until > now) || (B.protect && B.protect.until > now) || weaponX() != null || B.bedTrip || terrorNow(now) || teddyLying() || T.bun || T.held || T.chase > now || B.hug > now || B.sad > now);
    /* Si ya tiene algo (la pelota o el peluche) y te ve con el otro en la mano, igual lo quiere y te
       persigue, pero se cansa mucho más rápido y se conforma con lo que tiene (hasta que lo vuelvas a
       agarrar). Si se lo sacaste a él, en cambio, te persigue con todo (eso va por otro lado). */
    const PATIENCE = 3.5;   // segundos
    const PLAY_DIRT = 0.4;  // limpieza que pierde por segundo correteando (≈ 24 por minuto de juego)
    function wantMore(dt, heldSince) {
      B.wantT += dt;
      if (B.wantT > PATIENCE) { B.content = heldSince; B.wantT = 0; }
    }
    function ensureLoop() {
      const now = performance.now();
      if (raf || el.hidden || !needRoam(now)) return;
      if (!B.held && !B.flung) { B.x = bunX() || stage.clientWidth / 2; B.jump = 0; B.jv = 0; }
      loop();
    }
    /** Ánimo de fondo (cuando no hay una emoción fuerte): clases y cartelito que quedan. */
    function residual(now, acute) {
      const m = mood(), off = acute || m.sleeping || mode === 'soap' || mode === 'rinse';
      const fear = !off && fearNow(now), sore = !off && !fear && m.hurt >= 45;
      bun.classList.toggle('afraid', fear); bun.classList.toggle('sore', sore);
      if (off) return '';
      return B.hug > now ? '🥰' : now < B.eatUntil - 6000 ? '😋' : fear ? '😰' : sore ? '😢' : m.hurt >= 15 ? '😟' : '';
    }
    /** Fuera del juego (y sin el loop andando) muestra el ánimo de fondo sobre su cabeza. */
    function idleMark() {
      if (mode === 'play' || raf) return;
      const now = performance.now();
      if (Math.max(B.angry, B.scared, B.cry, B.surprised, B.confused) > now) return;   // eso lo maneja markLater
      const r = residual(now, false);
      mark.textContent = r;
      if (r) { const sr = stage.getBoundingClientRect(), br = bun.getBoundingClientRect(); mark.style.left = `${br.left - sr.left + br.width * 0.2}px`; mark.style.top = `${br.top - sr.top + 4}px`; }
    }
    /** El llanto / el miedo no se cortan de golpe: se van apagando en `ms`. */
    function easeCry(ms) {
      const now = performance.now(); if (B.cry <= now) return;
      B.cry = Math.min(B.cry, now + ms);
      clearTimeout(cry.t); cry.t = setTimeout(() => { clearInterval(cry.iv); bun.classList.remove('crying'); idleMark(); }, B.cry - now);
      fearFade();
    }
    function easeScared(ms) {
      const now = performance.now(); if (B.scared <= now) return;
      B.scared = Math.min(B.scared, now + ms);
      clearTimeout(scared.t); scared.t = setTimeout(() => { bun.classList.remove('scared'); idleMark(); }, B.scared - now);
      fearFade();
    }
    /** Con miedo se aleja del cursor; si le acercás una zanahoria, se acerca despacito (la comida sí la acepta). */
    function fleeSpeed(W, bw, acute) {
      // Con el peluche en brazos (o si te acercás con el peluche en la mano) sigue temblando, pero no huye
      if (T.bun || T.held) return 0;
      const carrot = document.querySelector('.dx-carrot-ghost:not(.back)');
      if (carrot) {
        if (acute) return 0;
        const sr = stage.getBoundingClientRect(), r = carrot.getBoundingClientRect(), cx = r.left + r.width / 2 - sr.left;
        if (cx < 0 || cx > W) return 0;
        const dx = cx - B.x; return Math.abs(dx) > 30 ? Math.sign(dx) * 55 : 0;
      }
      /* Aterrado: no anda dando vueltas, se va a un rincón y se queda ahí temblando.
         Si el cursor se le acerca, se escapa corriendo al otro rincón. */
      const L = bw / 2 + 2, R = W - bw / 2 - 2;
      if (B.corner !== L && B.corner !== R) B.corner = B.x < W / 2 ? L : R;
      const c = B.cursorX;
      if (c != null && Math.abs(c - B.x) < bw * 1.3 && Math.abs(c - B.corner) < bw * 1.6) B.corner = B.corner === L ? R : L;
      const dx = B.corner - B.x;
      return Math.abs(dx) < 4 ? 0 : Math.sign(dx) * 210;
    }
    function startPlay() {
      stopMode(); mode = 'play'; stage.classList.add('play'); ball.hidden = false;
      const W = stage.clientWidth;
      // Las emociones NO se borran al empezar a jugar: siguen su curso
      Object.assign(B, { x: bunX() || W / 2, jump: 0, jv: 0, vx: 0, held: false, flung: false, state: 'chase', until: 0, sadThen: false, highT: 0 });
      Object.assign(P, { x: W * 0.2, y: 30, vx: 120, vy: 0, held: false, carried: false });
      paint(); loop();
    }
    function angry(ms) {
      if (performance.now() >= B.angry && DX.bunnySound) setTimeout(() => DX.bunnySound.sfx('angry'), 280);   // al enojarse
      // Si sigue enojado un rato, se vuelve a quejar cada 2,5–3,5 s
      clearTimeout(angry.snd);
      const again = () => { angry.snd = setTimeout(() => { if (performance.now() < B.angry - 400 && !el.hidden) { if (DX.bunnySound) DX.bunnySound.sfx('angry'); again(); } }, rnd(2500, 3500)); };
      again();
      B.angry = performance.now() + ms; mark.textContent = '💢';
      if (DX.assistFab && DX.assistFab.annoy) DX.assistFab.annoy(30000);   // el flotante también queda ofendido
    }
    /** 1er golpe: sorprendido (😲, da un respingo). */
    function surprised(ms) {
      B.surprised = performance.now() + ms; mark.textContent = '😲';
      bun.classList.remove('surprised'); void bun.offsetWidth; bun.classList.add('surprised');
      setTimeout(() => bun.classList.remove('surprised'), 600);
    }
    /** 5º golpe: lloriquea (😭, lágrimas, cabizbajo). */
    function cry(ms) {
      const now = performance.now();
      if (now >= B.cry && DX.bunnySound) setTimeout(() => DX.bunnySound.sfx('cry'), 380);   // al empezar a llorar: «uu… uuh…»
      // Mientras siga llorando de verdad (lágrimas cayendo) solloza cada 2–3 s; un lloriqueo corto suena una vez
      clearTimeout(cry.snd);
      const sob = () => { cry.snd = setTimeout(() => { if (performance.now() < B.cry - 600 && bun.classList.contains('crying') && !el.hidden) { if (DX.bunnySound) DX.bunnySound.sfx('cry'); sob(); } }, rnd(2000, 3000)); };
      sob();
      B.angry = 0; B.cry = now + ms; mark.textContent = '😭';
      bun.classList.add('crying'); clearTimeout(cry.t); clearInterval(cry.iv); fearFade();
      cry.iv = setInterval(() => {   // lagrimitas que caen
        if (performance.now() > B.cry || el.hidden) return;
        const sr = stage.getBoundingClientRect(), br = bun.getBoundingClientRect();
        for (const side of [0.36, 0.6]) {
          const d = h('i.as-tear', { 'aria-hidden': 'true' }, '💧');
          Object.assign(d.style, { left: `${br.left - sr.left + br.width * side}px`, top: `${br.top - sr.top + br.height * 0.3}px` });
          stage.append(d); setTimeout(() => d.remove(), 900);
        }
      }, 450);
      cry.t = setTimeout(() => { clearInterval(cry.iv); bun.classList.remove('crying'); idleMark(); }, ms);
      if (DX.assistFab && DX.assistFab.annoy) DX.assistFab.annoy(30000);
    }
    /** Tristeza natural: ~15 s, más si sufrió mucho maltrato hace poco */
    function sadFor() { const now = performance.now(); return 15000 + Math.min(45000, B.hits.filter(t => now - t < 120000).length * 3000); }
    function scared(ms) {
      ms = Math.min(ms, 15000);   // ningún susto dura más de ~15 s
      B.angry = 0; B.cry = 0; bun.classList.remove('crying'); clearInterval(cry.iv);
      B.scared = performance.now() + ms; mark.textContent = '😰'; B.corner = null;   // elige rincón de nuevo
      bun.classList.add('scared'); clearTimeout(scared.t); fearFade();
      scared.t = setTimeout(() => { bun.classList.remove('scared'); idleMark(); }, ms);
      if (DX.assistFab && DX.assistFab.annoy) DX.assistFab.annoy(30000);
    }
    function dropBall(vx, vy) { P.carried = false; P.vx = vx; P.vy = vy; }
    /** ¿Llega a agarrar algo que está en (x, y)? (saltando llega más alto) */
    const reaches = (x, y, bw, bh, floor) => Math.abs(x - B.x) < bw * 0.34 && y > floor - B.jump - bh * 0.95 && y < floor - B.jump + 5;
    function sparkleAt(x, y) {
      const s = h('i.as-sparkle', { 'aria-hidden': 'true' }, '✨');
      Object.assign(s.style, { left: `${x}px`, top: `${y - 10}px` }); stage.append(s); setTimeout(() => s.remove(), 900);
    }
    /** ¡Te sacó la pelota de la mano! y se va contento con ella. */
    function snatchBall(now, W, bw) {
      if (B.steal && B.steal.phase === 'cry') easeCry(2500);
      B.steal = null; B.angry = 0; B.highT = 0;
      P.held = false; P.carried = true; B.state = 'carry'; B.until = now + rnd(3000, 5500); B.target = rnd(bw / 2, W - bw / 2);
      B.jv = 240; bump('fun', 5); sparkleAt(P.x, P.y);
    }
    /** El temblor de miedo (y el sollozo) se va apagando de a poco en sus últimos segundos. */
    function fearFade() {
      clearInterval(fearFade.iv);
      fearFade.iv = setInterval(() => {
        const now = performance.now(), end = Math.max(B.scared, B.cry);
        const k = Math.max(0, Math.min(1, (end - now) / 2500));
        bun.style.setProperty('--fear', k.toFixed(2));
        if (k <= 0) { clearInterval(fearFade.iv); bun.style.removeProperty('--fear'); }
      }, 100);
    }
    /* Si dejás de pegarle unos segundos, se le pasa la emoción fuerte, pero los golpes se siguen
       contando un minuto y lo dejan dolido (ánimo de fondo). Si fueron 2 o 3 golpes rápidos, queda
       confundido (❓): como si no hubiera pasado nada y se lo hubiera imaginado. */
    function scheduleCalm() {
      clearTimeout(scheduleCalm.t);
      const end = Math.max(B.angry, B.scared, B.cry, B.surprised, B.confused), wait = Math.max(0, end - performance.now()) + 400;
      scheduleCalm.t = setTimeout(calmDown, wait);
    }
    /** Pegarle justo después de acariciarlo: queda confundido y raro (❓, inclina la cabeza, se queda duro). */
    function weird(now) {
      B.confused = now + 3200; mark.textContent = '❓';
      bun.classList.remove('confused'); void bun.offsetWidth; bun.classList.add('confused', 'weird');
      setTimeout(() => { bun.classList.remove('confused', 'weird'); if (mode !== 'play' && mark.textContent === '❓' && performance.now() >= B.confused) mark.textContent = ''; }, 3200);
    }
    /** Acariciarlo después de pegarle: se larga a llorar. */
    function comfortCry(now) {
      B.scared = 0; bun.classList.remove('scared', 'confused', 'weird'); B.confused = 0;
      B.comforted = true; cry(5500); bump('love', 2);
      markLater(now); scheduleCalm();
    }
    function calmDown() {
      const now = performance.now();
      if (Math.max(B.angry, B.scared, B.cry, B.surprised, B.confused) > now) { scheduleCalm(); return; }   // le pegaste de nuevo (o sigue con lo suyo)
      const n = B.hits.length, quick = !B.comforted && n >= 2 && n <= 3 && B.hits[n - 1] - B.hits[0] < 4000;
      B.comforted = false;
      B.angry = B.scared = B.cry = 0;
      bun.classList.remove('scared', 'crying'); clearInterval(cry.iv);
      if (quick) {
        B.hits = [];   // «me lo habré imaginado»: esos golpes no cuentan
        B.confused = now + 2600; mark.textContent = '❓';
        bun.classList.add('confused'); markLater(now);
        if (DX.assistFab && DX.assistFab.calm) DX.assistFab.calm();   // el flotante tampoco queda ofendido
        setTimeout(() => { bun.classList.remove('confused'); if (mode !== 'play' && mark.textContent === '❓') idleMark(); }, 2600);
      } else idleMark();
    }
    /** Centro horizontal actual del conejito dentro del escenario. */
    function bunX() { const sr = stage.getBoundingClientRect(), br = bun.getBoundingClientRect(); return br.width ? br.left - sr.left + br.width / 2 : 0; }
    function loop() {
      cancelAnimationFrame(raf);
      let last = performance.now();
      const step = now => {
        if (el.hidden || (B.tucked && !B.held && !B.flung) || (mode !== 'play' && !B.held && !B.flung && !needRoam(now))) {
          raf = 0; bun.classList.remove('sad');
          if (mood().sleeping || B.tucked) { paint(); }   // dormido / acostado: en su cama
          idleMark(); return;
        }
        const dt = Math.min(0.033, (now - last) / 1000); last = now;
        const W = stage.clientWidth, H = stage.clientHeight, floor = H - 10;
        const bw = bun.offsetWidth || 120, bh = bun.offsetHeight || 150;
        // ---- pelota ----
        if (mode !== 'play') { /* sin pelota */ } else if (P.carried) {   // la lleva en las patitas
          P.x = B.x + B.face * bw * 0.18; P.y = floor - bh * 0.42 - B.jump; P.vx = P.vy = 0;
        } else if (!P.held) {
          P.vy += 1400 * dt; P.x += P.vx * dt; P.y += P.vy * dt;
          if (P.y + P.r > floor) { P.y = floor - P.r; P.vy = Math.abs(P.vy) > 120 ? -P.vy * 0.55 : 0; P.vx *= 0.985; }
          if (P.x - P.r < 0) { P.x = P.r; P.vx = Math.abs(P.vx) * 0.7; }
          if (P.x + P.r > W) { P.x = W - P.r; P.vx = -Math.abs(P.vx) * 0.7; }
          if (P.y - P.r < 0) { P.y = P.r; P.vy = Math.abs(P.vy) * 0.5; }
        }
        // ---- conejito ----
        if (B.sadThen && now > B.sad) { B.sadThen = false; bun.classList.remove('sad'); angry(4500); }   // triste → enojado
        const isAngry = now < B.angry, isScared = now < B.scared, isSad = now < B.sad, isCry = now < B.cry, isSurp = now < B.surprised;
        const hugging = now < B.hug, reading = now < B.read, fearful = fearNow(now), terror = terrorNow(now), m = mood();
        if (!P.held && !T.held) B.wantT = 0;
        const contentBall = P.held && T.bun && B.content === P.heldSince;      // ya tiene el peluche: no quiere tu pelota
        const contentTeddy = T.held && P.carried && B.content === T.heldSince;   // ya tiene la pelota: no quiere tu peluche
        // Si le pegaste 7 u 8 veces seguidas, llorando ya no quiere saber nada con la pelota
        const beaten = B.hits.filter(t => now - t < 60000).length >= 7;
        bun.classList.toggle('sad', isSad);
        const resid = residual(now, isScared || isCry || isAngry || isSurp || isSad);
        mark.textContent = isScared ? '😰' : isCry ? '😭' : isSad ? '😢' : isAngry ? '💢' : isSurp ? '😲' : now < B.confused ? '❓' : resid;
        // Ritmo según cómo se siente: llorando, dolido o desconfiado va más lento; si te adora, más rápido
        const collapsed = m.sick && m.fever >= (N().FEVER_COLLAPSE || 75) && !m.sleeping;
        const mul = (m.sick ? 0.55 : 1) * (isCry ? 0.6 : 1) * (m.hurt >= 45 ? 0.8 : 1) * (m.tier === 'wary' ? 0.75 : m.tier === 'happy' ? 1.15 : 1);
        let speed = 0, desperate = 0, qs = null;
        if (B.state === 'hurt' && now > B.until) B.state = 'chase';
        // Peluche: lo suelta cuando se cansa de tenerlo (puede tenerlo junto con la pelota)
        if (T.bun && now > T.keepUntil) letTeddy();
        if (T.chase && !T.bun && now > T.chase) { T.chase = 0; B.sad = now + 4000; bump('hurt', 3); bump('love', -1); }   // no te lo pudo sacar: queda triste
        // Robo de pelota: sorpresa → te persigue → lloriquea → se enoja (se corta si se la devolvés)
        if (!B.held) B.awayT = Math.max(0, (B.awayT || 0) - dt * 0.25);   // se le va pasando si lo dejás jugar
        if (terror) B.steal = null;   // aterrado no se anima a reclamártela
        let stealChase = false;
        if (B.steal && !B.held && !B.flung) {
          const S2 = B.steal;
          if (!P.held) {   // se la devolviste: no se le pasa de golpe
            if (S2.phase === 'cry') easeCry(3500);   // sigue lloriqueando un rato, pero va por la pelota
            if (S2.phase === 'mad') angry(6000);
            B.steal = null;
          } else if (S2.phase === 'mad') {
            B.angry = now + 600;   // enojado mientras no se la devuelvas
          } else if (now > S2.until) {
            if (S2.phase === 'surp') { S2.phase = 'chase'; S2.until = now + 7000; }
            else if (S2.phase === 'chase') { S2.phase = 'cry'; S2.until = now + 7000; cry(7000); }
            else { S2.phase = 'mad'; B.cry = 0; clearInterval(cry.iv); bun.classList.remove('crying'); angry(600); bump('hurt', 4); }
          }
          stealChase = !!B.steal && B.steal.phase !== 'surp';
        }
        if (stealChase && B.steal.phase === 'chase') mark.textContent = '❗';
        else if (stealChase && B.steal.phase === 'mad') mark.textContent = '💢';
        else if (T.chase > now && !T.bun && !terror) mark.textContent = '❗';
        if (B.held) {
          // Lo tenés agarrado: cuelga del cursor
          B.x = Math.max(bw / 2, Math.min(W - bw / 2, B.hx));
          B.jump = Math.max(0, Math.min(floor - bh, floor - B.hy));
          /* Jugando: si lo alejás a propósito de la pelota, se enoja (💢) y patalea hacia ella;
             si seguís un rato, lloriquea (😭) pero sigue intentando agarrarla. */
          let wig = 0;
          if (mode === 'play' && !terror && !P.held && !P.carried && Math.abs(P.x - B.x) > bw * 0.5) {
            B.awayT = (B.awayT || 0) + dt;
            if (B.awayT > 6) { if (B.cry < now + 500) cry(4000); B.cryChase = true; }
            else if (B.awayT > 1.5) { if (B.angry < now) angry(1500); else B.angry = now + 1500; }
            if (B.awayT > 1.5) { wig = Math.sin(now / 60) * 12; B.face = P.x > B.x ? 1 : -1; }
          }
          B.tilt += (Math.max(-30, Math.min(30, B.pvx * 0.03)) + wig - B.tilt) * Math.min(1, dt * 10);
        } else if (B.flung) {
          // Volando: gravedad, rebota contra las paredes, el techo y el piso
          B.x += B.vx * dt;
          if (B.x < bw / 2) { B.x = bw / 2; if (Math.abs(B.vx) > 380) impact(0, floor - B.jump - bh * 0.5, Math.abs(B.vx)); B.vx = Math.abs(B.vx) * 0.45; }
          if (B.x > W - bw / 2) { B.x = W - bw / 2; if (Math.abs(B.vx) > 380) impact(W, floor - B.jump - bh * 0.5, Math.abs(B.vx)); B.vx = -Math.abs(B.vx) * 0.45; }
          B.jump += B.jv * dt; B.jv -= 1500 * dt;
          if (B.jump > floor - bh) { B.jump = floor - bh; if (B.jv > 380) impact(B.x, 4, B.jv); B.jv = -Math.abs(B.jv) * 0.35; }
          if (B.jump <= 0) {
            B.jump = 0;
            const fall = -B.jv;
            if (B.thrown) {
              // Lo tiraste con fuerza contra el piso: duele según la velocidad
              if (fall > 480) { impact(B.x, floor, fall); B.jv = fall * 0.32; } else B.jv = 0;
            } else if (B.dropH >= H * 0.37) {
              // Lo soltaste desde muy alto: se golpea al caer
              impact(B.x, floor, Math.max(800, fall)); B.jv = fall * 0.25;
            } else B.jv = 0;   // desde abajo: cae parado, sin lastimarse
            B.thrown = false; B.dropH = 0;
          }
          if (B.jump === 0) B.vx *= Math.max(0, 1 - 6 * dt);
          B.tilt = B.jump > 0 ? Math.max(-40, Math.min(40, B.tilt + B.vx * dt * 0.25)) : B.tilt * Math.max(0, 1 - 12 * dt);
          if (B.jump === 0 && B.jv === 0 && Math.abs(B.vx) < 15) { B.flung = false; B.vx = 0; B.tilt = 0; B.state = 'chase'; }
        } else if (BK.held && now < BK.chase) {
          // Le sacaste el binky: te persigue (torpemente, a los saltitos) para recuperarlo
          B.state = 'want';
          const max = BK.kind === 'angry' ? 260 : BK.kind === 'crying' || BK.kind === 'fear' ? 140 : 190;
          const dx = BK.x - B.x; speed = Math.sign(dx) * Math.min(Math.abs(dx) / dt, max * mul);
          if (now - BK.heldSince > 700 && reaches(BK.x, BK.y, bw, bh, floor)) { speed = 0; binkyBack(true); }
          else if (B.jump <= 0 && Math.random() < (BK.kind === 'angry' ? 0.08 : 0.05)) B.jv = rnd(240, 440);
        } else if (BK.floor && !BK.held && !B.hide && !B.tucked && mode === 'idle' && !mood().sleeping && !isDead()) {
          // Tiraste el binky al piso: va a buscarlo
          B.state = 'want';
          const dx = BK.floor.x - B.x;
          if (Math.abs(dx) < 12 && B.jump <= 0) { speed = 0; pickFloorBinky(); }
          else speed = Math.sign(dx) * Math.min(Math.abs(dx) / dt, 175 * mul);
        } else if ((qs = huntStep(now, dt, mul)) !== null) {
          speed = qs;   // 😈 caníbal: va a morder a su presa
        } else if (collapsed) {
          // 🥵 Mucha fiebre: tirado en el piso, no camina (solo se deja patear)
          speed = 0; B.state = 'collapsed';
        } else if ((qs = quiltStep(now, dt, mul)) !== null) {
          speed = qs;   // 🛏 el acolchado: buscarlo, llevarlo a la cama o resignarse
        } else if (B.bedTrip && mode === 'idle') {
          // Tiene sueño y la cama está puesta: va solito a acostarse
          B.state = 'bed';
          const dx = bedX() - B.x;
          if (Math.abs(dx) < 8 && B.jump <= 0) { B.bedTrip = false; speed = 0; setTimeout(() => { if (!B.held && !N().get().sleeping && N().sleepy()) toggleSleep(); }, 0); }
          else speed = Math.sign(dx) * Math.min(Math.abs(dx) / dt, 95 * mul);
        } else if (mode === 'play' && now < B.splashUntil) {
          // Lo estás mojando con la ducha mientras juega: le molesta y escapa del chorro.
          // Si quedó arrinconado, pega un salto y se escapa por debajo del agua hacia el otro lado.
          B.state = 'splash';
          const dx = B.x - B.splashX;
          // con el chorro justo encima sigue hacia el lado que ya venía escapando (no titubea)
          let dir = Math.abs(dx) < bw * 0.25 ? (B.splashDir || (B.x < W / 2 ? 1 : -1)) : Math.sign(dx);
          B.splashDir = dir;
          if ((B.x <= bw / 2 + 4 && dir < 0) || (B.x >= W - bw / 2 - 4 && dir > 0)) {
            if (Math.abs(dx) < bw * 0.7) { B.escape = -dir; if (B.jump <= 0) B.jv = rnd(380, 480); }
          }
          if (B.escape && Math.abs(dx) > bw * 0.9) B.escape = 0;
          if (B.escape) { dir = B.escape; B.splashDir = dir; }
          speed = dir * 250 * mul;
        } else if (weaponX() != null && Math.abs(weaponX() - B.x) < bw * 1.8 && !(S.setting('bunnyPet', null) || {}).cannibal && B.state !== 'hurt' && !B.hide && !B.tucked && mode !== 'soap' && mode !== 'rinse') {
          // 😨 le tiene miedo al arma: se aleja (no muy rápido: lo podés alcanzar)
          B.state = 'scared'; const wx = weaponX(); let d = Math.sign(B.x - wx) || 1;
          if ((B.x <= bw / 2 + 4 && d < 0) || (B.x >= W - bw / 2 - 4 && d > 0)) d = 0;   // arrinconado: tiembla
          speed = d * 100 * mul; if (mark.textContent !== '😨') { mark.textContent = '😨'; markLater(now); }
        } else if (B.protect && now < B.protect.until && !terror && B.state !== 'hurt') {
          // 😠 Le pegaste a un amigo suyo: va corriendo a protegerlo y protesta
          const side = B.x < B.protect.x ? -1 : 1, tx = Math.max(bw / 2, Math.min(W - bw / 2, B.protect.x + side * (bw * 0.5 + 8)));
          const dx = tx - B.x;
          if (Math.abs(dx) < 8) { speed = 0; B.state = 'want'; B.face = B.protect.x > B.x ? 1 : -1; if (!B.protect.said) { B.protect.said = true; quiltSay(['¡No le pegues! 😠', '¡Dejalo en paz! 😤', '¡Basta! ¡Es mi amigo! 😠'][Math.floor(Math.random() * 3)]); mark.textContent = '😠'; markLater(now); } }
          else { B.state = 'stroll'; speed = Math.sign(dx) * Math.min(Math.abs(dx) / dt, 230 * mul); }
        } else if (B.mourn && now < B.mourn.until && !terror && B.state !== 'hurt') {
          // De luto: va hasta la lápida del amigo y llora al lado
          B.state = 'cry';
          if (P.carried) dropBall(rnd(-80, 80), -rnd(150, 250));
          const side = B.x < B.mourn.x ? -1 : 1, tx = Math.max(bw / 2, Math.min(W - bw / 2, B.mourn.x + side * (bw * 0.55 + 10)));
          const dx = tx - B.x;
          if (Math.abs(dx) < 6) { speed = 0; B.face = B.mourn.x > B.x ? 1 : -1; if (now > (B.mourn.tearT || 0)) { B.mourn.tearT = now + rnd(1200, 2200); if (pets) pets.fx(B.x + B.face * bw * 0.1, floor - bh * 0.7, '💧'); } }
          else speed = Math.sign(dx) * Math.min(Math.abs(dx) / dt, 70 * mul);
        } else if (mode === 'play' && now < (B.mournSad || 0)) {
          // De luto: no quiere jugar
          speed = 0; B.state = 'sad';
          if (P.carried) dropBall(rnd(-80, 80), -rnd(150, 250));
        } else if (B.stroll && mode === 'idle' && !terror && !teddyLying() && !(T.chase > now) && !T.held && !hugging && !reading && !isSad && !isCry && B.state !== 'hurt') {
          // Sin nada que hacer: pasea un tramito, tranquilo, de un lado para otro
          B.state = 'stroll';
          const dx = B.stroll.x - B.x;
          if ((Math.abs(dx) < 6 && B.jump <= 0) || now > B.stroll.until) { B.stroll = null; speed = 0; }
          else speed = Math.sign(dx) * Math.min(Math.abs(dx) / dt, B.stroll.v * mul);
          if (B.stroll && B.jump <= 0 && m.tier === 'happy' && Math.random() < 0.004) B.jv = rnd(200, 300);   // contento: algún saltito
        } else if (mode !== 'play' && !(mode === 'idle' && (terror || teddyLying() || T.chase > now || T.held || hugging || isSad))) {
          speed = 0;
        } else if (hugging) {
          // Abraza el peluche: se queda quieto, chocho (si tiene la pelota, no la suelta)
          speed = 0; B.state = 'hug';
        } else if (reading) {
          // Leyendo: no se mueve ni le importa la pelota
          speed = 0; B.state = 'read';
          if (P.carried) dropBall(rnd(-80, 80), -rnd(150, 250));
        } else if (B.steal && B.steal.phase === 'surp') {
          speed = 0; B.state = 'surprised';
        } else if (stealChase) {
          // Te persigue (a vos y a la pelota) para que se la devuelvas: primero a los saltitos,
          // después lloriqueando (más lento) y al final enojado (más rápido)
          B.state = 'want';
          const ph = B.steal.phase, max = ph === 'cry' ? 140 : ph === 'mad' ? 270 : 230;
          const dx = P.x - B.x; speed = Math.sign(dx) * Math.min(Math.abs(dx) / dt, max);
          // Si te alcanza, ¡te la saca de la mano! y se va contento con ella
          if (reaches(P.x, P.y, bw, bh, floor)) { snatchBall(now, W, bw); stealChase = false; }
          else if (B.jump <= 0 && Math.random() < (ph === 'cry' ? 0.03 : 0.09)) B.jv = ph === 'cry' ? rnd(180, 300) : rnd(320, 520);
        } else if (T.chase > now && !T.bun && !terror && !(isCry && beaten)) {
          // Le sacaste el peluche: lo persigue y, si llega a agarrarlo, ¡te lo saca de la mano!
          B.state = 'want';
          const dx = T.x - B.x; speed = Math.sign(dx) * Math.min(Math.abs(dx) / dt, 210 * mul);
          if ((!T.held || now - T.heldSince > 700) && reaches(T.x, T.y, bw, bh, floor)) grabTeddy(now);
          else if (B.jump <= 0 && Math.random() < 0.06) B.jv = rnd(300, 480);
        } else if (T.held && !terror && !(isCry && beaten) && B.state !== 'hurt' && !contentTeddy) {
          // Te ve con el peluche en la mano: lo quiere. Si ya tiene la pelota, se cansa enseguida.
          B.state = 'want';
          if (P.carried) wantMore(dt, T.heldSince);
          const dx = T.x - B.x; speed = Math.sign(dx) * Math.min(Math.abs(dx) / dt, (P.carried ? 150 : 200) * mul);
          if (now - T.heldSince > 700 && reaches(T.x, T.y, bw, bh, floor)) grabTeddy(now);   // se queda con los dos
          else if (B.jump <= 0 && Math.random() < (P.carried ? 0.02 : 0.05)) B.jv = rnd(260, 420);
        } else if (teddyLying() && !terror && !(isCry && beaten) && B.state !== 'hurt' && !P.held && now > (T.fetchAt || 0)) {
          // El peluche quedó tirado: va a buscarlo (contento, enojado o triste: siempre lo quiere)
          B.state = 'want';
          const dx = T.x - B.x; speed = Math.sign(dx) * Math.min(Math.abs(dx) / dt, 150 * mul);
          if (reaches(T.x, T.y, bw, bh, floor)) grabTeddy(now);
        } else if (isCry && beaten) {
          // Le pegaste 7 u 8 veces seguidas: llora quieto y no quiere jugar
          speed = 0; B.state = 'cry';
          if (P.carried) dropBall(rnd(-80, 80), -rnd(150, 250));
        } else if (isSad && mode !== 'play') {
          // Triste (no pudo recuperar el peluche): se queda quieto, cabizbajo (jugando, igual va por la pelota)
          speed = 0; B.state = 'sad';
        } else if (B.state === 'hurt') {
          speed = 0;
        } else if (terror) {
          // MUY asustado: no quiere saber nada con los juguetes, se esconde en un rincón y huye del cursor
          B.state = 'scared';
          if (P.carried) dropBall(rnd(-120, 120), -rnd(200, 320));
          speed = fleeSpeed(W, bw, isScared);
        } else if (mode !== 'play') {
          speed = 0;
        } else if (contentBall) {
          // Se conformó con el peluche: pasea tranquilo con él y ya no te persigue
          B.state = 'content';
          if (Math.abs(B.target - B.x) < 12 || !B.target) B.target = rnd(bw / 2, W - bw / 2);
          speed = Math.sign(B.target - B.x) * 55 * mul;
        } else if (P.held) {
          /* La tenés vos: salta para agarrarla y, si la alcanza, te la saca de la mano.
             Si la mantenés MUY ARRIBA (fuera de su alcance) y no la soltás, se desespera;
             a los pocos segundos le molesta (💢, baja diversión y amistad). Llorando también la busca. */
          B.state = 'want';
          if (T.bun) wantMore(dt, P.heldSince);   // ya tiene el peluche: se cansa enseguida
          const high = P.y < floor - bh - 25;
          B.highT = high ? B.highT + dt : Math.max(0, B.highT - dt * 2);
          desperate = Math.min(1, B.highT / 4);
          const dx = P.x - B.x; speed = Math.sign(dx) * Math.min(Math.abs(dx) / dt, (120 + desperate * 160) * mul);
          if (now - P.heldSince > 700 && reaches(P.x, P.y, bw, bh, floor)) snatchBall(now, W, bw);
          else if (B.jump <= 0 && Math.random() < (0.03 + desperate * 0.12)) B.jv = 260 + desperate * 300;
          if (B.highT > 4) {
            if (now > B.angry) B.angry = now + 800;   // fastidiado mientras no la bajes
            if (Math.random() < dt * 1.2) { bump('fun', -1); bump('love', -1); bump('hurt', 0.5); }
          }
        } else if (P.carried) {
          // La lleva de acá para allá y de vez en cuando la tira
          if (Math.abs(B.target - B.x) < 12 || !B.target) B.target = rnd(bw / 2, W - bw / 2);
          speed = Math.sign(B.target - B.x) * 110 * mul;
          if (now > B.until) {
            const toss = Math.random();
            dropBall((toss < 0.5 ? B.face : -B.face) * rnd(220, 520), -rnd(450, 850));
            B.kickAt = now; B.state = 'chase'; B.jv = 220; bump('fun', 3);
          }
        } else {
          // Persigue la pelota cuando está cerca del piso (llorando también, más despacio)
          B.state = 'chase';
          const grounded = P.y > floor - 80, dx = P.x - B.x;
          if (grounded && Math.abs(dx) > 18) speed = Math.sign(dx) * 170 * mul;
          if (m.tier === 'happy' && B.jump <= 0 && Math.random() < 0.008) B.jv = rnd(250, 380);   // contento: saltitos
          if (grounded && Math.abs(dx) < bw * 0.3 && Math.abs(P.vx) < 280 && now - B.kickAt > 800) {
            const keep = m.tier === 'wary' ? 0.35 : m.tier === 'happy' ? 0.8 : 0.65;
            if (isCry) {   // llorando igual la agarra: el llanto se le va pasando de a poco
              easeCry(2500); B.awayT = 0;
              P.carried = true; B.state = 'carry'; B.until = now + rnd(2200, 5200); B.target = rnd(bw / 2, W - bw / 2); bump('fun', 4); bump('hurt', -1);
            } else if (isAngry) {   // enojado: igual la agarra (con cara de pocos amigos) y se le va pasando
              B.angry = Math.min(B.angry, now + 1500);
              P.carried = true; B.state = 'carry'; B.until = now + rnd(2200, 5200); B.target = rnd(bw / 2, W - bw / 2); bump('fun', 3);
            } else if (Math.random() < keep) { P.carried = true; B.state = 'carry'; B.until = now + rnd(2200, 5200); B.target = rnd(bw / 2, W - bw / 2); bump('fun', 4); bump('love', 1); bump('hurt', -1); }
            else { B.kickAt = now; dropBall((B.x > W / 2 ? -1 : 1) * rnd(260, 580), -rnd(520, 900)); B.jv = 200; bump('fun', 4); }
          }
        }
        if (m.energy < 20) speed *= 0.5;   // muy cansado: anda lento
        // Jugar ensucia: corretear y revolcarse con la pelota le va bajando la limpieza
        if (mode === 'play' && !B.held && (Math.abs(speed) > 5 || B.jump > 0 || B.flung)) {
          B.dirtAcc = (B.dirtAcc || 0) + dt * PLAY_DIRT;
          if (B.dirtAcc >= 1) { bump('clean', -Math.floor(B.dirtAcc)); B.dirtAcc %= 1; }
        }
        B.x += speed * dt;
        B.x = Math.max(bw / 2, Math.min(W - bw / 2, B.x));
        if (JAIL.id === 'main' && !B.held) { const r = jailR(); B.x = Math.max(JAIL.x - r, Math.min(JAIL.x + r, B.x)); }   // 🚧 en el corralito
        /* Si pasa por delante de la pelota que tenés en la mano, ¡te la saca! (salvo que te tenga
           miedo, esté asustado, dolorido por un golpe o le hayas pegado 7 u 8 veces seguidas) */
        if (mode === 'play' && P.held && now - P.heldSince > 700 && !B.held && !B.flung && !terror && !(isCry && beaten) && B.state !== 'hurt'
          && !hugging && !reading && !contentBall
          && Math.abs(P.x - B.x) < bw * 0.4 && P.y > floor - B.jump - bh * 0.95 && P.y < floor - B.jump + 8) snatchBall(now, W, bw);
        if (Math.abs(speed) > 5) B.face = speed < 0 ? -1 : 1;
        // salto
        if (!B.held && !B.flung && (B.jv || B.jump > 0)) { B.jump += B.jv * dt; B.jv -= 1500 * dt; if (B.jump <= 0) { B.jump = 0; B.jv = 0; } }
        const walking = Math.abs(speed) > 5 && B.jump === 0;
        // temblor de desesperación o de enojo
        B.shakeT += dt;
        const fadeTo = end => Math.max(0, Math.min(1, (end - now) / 2500));   // los últimos 2,5 s se va calmando
        const shake = B.held || B.flung ? 0 : terror ? 0.55 : mode !== 'play' ? 0 : isScared ? 0.75 * fadeTo(B.scared) : isCry ? 0.15 * fadeTo(B.cry) : desperate > 0.25 ? desperate : isAngry ? 0.35 * fadeTo(B.angry) : 0;
        if (shake && B.shakeT > 0.07 - shake * 0.05) { B.shakeT = 0; const a = 1 + shake * 4; B.jx = rnd(-a, a); B.jy = rnd(-a, a) * 0.5; B.jr = rnd(-1, 1) * (1 + shake * 4); }
        if (!shake) { B.jx = B.jy = B.jr = 0; }
        const bob = walking ? Math.abs(Math.sin(now / 90)) * 6 : 0;
        bun.style.left = `${B.x}px`;
        bun.style.transform = `translate(calc(-50% + ${B.jx.toFixed(1)}px), ${(-B.jump - bob + B.jy).toFixed(1)}px) rotate(${(B.jr + B.tilt).toFixed(1)}deg) scaleX(${-B.face})`;   // los sprites miran a la izquierda: se espeja cuando va a la derecha
        mark.style.left = `${B.x + B.face * bw * 0.3}px`; mark.style.top = `${floor - bh - B.jump - 6}px`;
        if (mode === 'play') ball.style.transform = `translate(${P.x - P.r}px, ${P.y - P.r}px) rotate(${(P.x * 3) % 360}deg)`;
        // El peluche va en sus brazos; si además tiene la pelota, cada cosa en una mano
        if (T.bun) { T.x = B.x + B.face * bw * (P.carried && mode === 'play' ? -0.16 : 0.12); T.y = floor - bh * 0.4 - B.jump; placeTeddy(); }
        raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    }
    // Agarrar y tirar la pelotita (si se la sacás cuando la tiene él, se enoja)
    ball.addEventListener('pointerdown', e => {
      if (mode !== 'play' || e.button !== 0) return;
      e.preventDefault(); e.stopPropagation();
      if (P.carried) {
        /* Se la sacaste de las patitas: se sorprende, te persigue 7 s para que se la devuelvas,
           después lloriquea 7 s y al final se enoja. Si la soltás o se la tirás antes, se le pasa. */
        const now = performance.now();
        P.carried = false; B.angry = 0; B.sad = 0; B.sadThen = false; bun.classList.remove('sad');
        B.steal = { phase: 'surp', until: now + 800 }; surprised(800); bump('fun', -8);   // sacarle los juguetes es lo que más lo aburre
      }
      holdBall(e);
    });
    /** La pelota queda en tu mano y sigue al puntero; al soltarla sale con la velocidad que le diste.
        Si la soltás sobre la bandeja, se guarda (termina el juego). */
    function holdBall(e) {
      P.held = true; P.heldSince = performance.now(); P.vx = P.vy = 0; B.highT = 0;
      P.lx = e.clientX; P.ly = e.clientY; P.lt = performance.now(); P.pvx = P.pvy = 0;
      const move = ev => {
        if (!P.held) return;   // te la robó
        const now = performance.now(), dt = Math.max(1, now - P.lt) / 1000;
        P.pvx = P.pvx * 0.5 + ((ev.clientX - P.lx) / dt) * 0.5; P.pvy = P.pvy * 0.5 + ((ev.clientY - P.ly) / dt) * 0.5;
        P.lx = ev.clientX; P.ly = ev.clientY; P.lt = now;
        const p = stageXY(ev);
        P.x = Math.max(P.r, Math.min(stage.clientWidth - P.r, p.x)); P.y = Math.max(P.r, Math.min(stage.clientHeight - 10 - P.r, p.y));
      };
      move(e);
      const up = ev => {
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
        if (!P.held || mode !== 'play') return;   // te la había sacado él: no hay tiro
        if (ev.type === 'pointerup' && overTray(ev)) { P.held = false; B.steal = null; stopMode(); return; }   // guardada en la bandeja
        P.held = false; B.state = 'chase';
        const lim = v => Math.max(-1400, Math.min(1400, v));
        P.vx = lim(P.pvx); P.vy = lim(P.pvy);
        B.highT = 0;
        // Se la devolviste: no se le pasa de golpe (llora un rato más mientras va por ella / sigue enojado)
        if (B.steal && B.steal.phase === 'cry') easeCry(3500);
        if (B.steal && B.steal.phase === 'mad') angry(6000);
        B.steal = null;
        if (Math.hypot(P.vx, P.vy) > 250 && !fearNow()) { bump('fun', 3); bump('love', 1.5); bump('hurt', -0.5); }   // ¡le encanta que se la tires!
      };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    }
    /** 🎾 de la bandeja: si no está afuera, la sacás agarrada (empieza el juego); si ya está, clic = guardarla. */
    function ballSlotDown(e) {
      if (e.button !== 0 || N().get().sleeping) return;
      e.preventDefault();
      if (mode === 'play') { if (!isDead()) bump('fun', -6); stopMode(); return; }   // le guardaste la pelota: se aburre
      startPlay(); holdBall(e);
    }

    /* ======================= PELUCHE ======================= */
    const teddyFloor = () => stage.clientHeight - 10 - 17;
    function placeTeddy() { teddy.style.left = `${T.x}px`; teddy.style.top = `${T.y}px`; }
    function hideTeddy() {
      if (T.pet && pets && pets.teddyGone) pets.teddyGone(T.pet);
      Object.assign(T, { out: false, bun: false, held: false, chase: 0, inBed: false, pet: null }); B.hug = 0;
      teddy.hidden = true; teddy.classList.remove('hug', 'held', 'drop', 'inbed');
    }
    /** Cae al piso donde lo soltaste. */
    function dropTeddy() {
      teddy.classList.add('drop'); T.x = Math.max(18, Math.min(stage.clientWidth - 18, T.x)); T.y = teddyFloor(); placeTeddy();
      setTimeout(() => teddy.classList.remove('drop'), 400);
    }
    /** Se cansa de tenerlo (o agarra la pelota): lo deja en el piso, a su lado. */
    function letTeddy() {
      T.bun = false; B.hug = 0; teddy.classList.remove('hug');
      T.x = B.x - B.face * (bun.offsetWidth || 120) * 0.45; dropTeddy();
      T.fetchAt = performance.now() + rnd(6000, 12000);   // al rato lo vuelve a buscar
    }
    /** Lo agarra él: del piso o ¡de tu mano! si llegó a alcanzarlo. */
    function grabTeddy(now) {
      const stole = T.held;
      T.held = false; T.bun = true; T.chase = 0; T.keepUntil = now + rnd(15000, 25000);
      B.hug = now + 2500; teddy.classList.remove('held'); teddy.classList.add('hug'); bump('fun', 3);
      if (stole) { sparkleAt(T.x, T.y); B.jv = 240; }
    }
    /** Se lo diste (lo soltaste encima de él): lo abraza. Aunque te tenga miedo lo acepta: sigue
        temblando, pero mientras lo tiene ya no huye de vos. */
    function giveTeddy() {
      const now = performance.now();
      if (DX.bunnySound) DX.bunnySound.sfx('teddy');
      stopReading();
      T.bun = true; T.chase = 0; T.keepUntil = now + rnd(15000, 25000);
      B.hug = now + 4500; teddy.classList.add('hug');
      B.sad = 0; easeCry(1500);
      const first = now - T.lastGift > 90000; T.lastGift = now;
      bump('love', first ? 6 : 1); bump('hurt', first ? -15 : -2);
      const br = bun.getBoundingClientRect();
      for (let i = 0; i < 5; i++) setTimeout(() => stageHeart({ clientX: br.left + br.width * rnd(0.25, 0.75), clientY: br.top + br.height * rnd(0.15, 0.5) }), i * 160);
      // Muy asustado no se pone tierno (sin la carita de vergüenza): solo le salen corazones
      const afraid = fearNow(now) || now < B.scared || !!B.hide;
      if (DX.bunnyPetImg && !afraid) { bun.src = DX.bunnyPetImg; setTimeout(() => { if (!pet.on && performance.now() >= B.hug) bun.src = DX.bunnyIdleImg || DX.bunnyHeadsetImg; }, 4600); }
      ensureLoop();
    }
    /** Lo tenés en la mano: sigue al puntero. Soltado encima de él = regalo; sobre la bandeja = se guarda. */
    function holdTeddy(e) {
      T.held = true; T.heldSince = performance.now(); teddy.classList.add('held'); teddy.classList.remove('drop');
      const move = ev => {
        if (!T.held) return;   // te lo sacó
        const p = stageXY(ev);
        T.x = Math.max(18, Math.min(stage.clientWidth - 18, p.x)); T.y = Math.max(18, Math.min(teddyFloor(), p.y)); placeTeddy();
      };
      move(e);
      const up = ev => {
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
        teddy.classList.remove('held');
        if (!T.held) return;   // te lo sacó de la mano
        T.held = false;
        if (ev.type === 'pointerup' && overTray(ev)) { if (!isDead() && !N().get().sleeping) bump('fun', -5); hideTeddy(); paint(); return; }   // le guardaste el peluche: se aburre
        const toPet = ev.type === 'pointerup' && !onBun(ev, 0.05) && pets ? pets.friendAt(ev.clientX, ev.clientY) : null;
        if (toPet && !toPet.f.dead && !toPet.f.boxed) { T.pet = toPet.id; teddy.classList.add('hug'); pets.gotTeddy(toPet); return; }   // 🧸 se lo diste a otro pet: lo abraza
        if (ev.type === 'pointerup' && onBun(ev, 0.05)) { if (N().get().sleeping) teddyWhileAsleep(); else if (B.hide) teddyWhileHiding(); else giveTeddy(); }
        else { dropTeddy(); T.fetchAt = performance.now() + 600; ensureLoop(); }   // lo dejaste en el piso: va a buscarlo
      };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
      ensureLoop();
    }
    // Agarrar el peluche del escenario. Si lo tenía él, te persigue para recuperarlo (si no te tiene miedo).
    teddy.addEventListener('pointerdown', e => {
      const asleep = N().get().sleeping;
      if (e.button !== 0 || !(canTouch() || asleep)) return;   // durmiendo también lo podés agarrar
      e.preventDefault(); e.stopPropagation();
      if (T.pet) { const who = T.pet; T.pet = null; teddy.classList.remove('hug'); if (pets && pets.teddyTaken) pets.teddyTaken(who); holdTeddy(e); return; }   // se lo sacaste a otro pet
      if (asleep) { if (T.inBed) takeTeddyAsleep(); holdTeddy(e); return; }
      const now = performance.now();
      if (T.bun) {
        T.bun = false; B.hug = 0; teddy.classList.remove('hug');
        if (!terrorNow(now)) { T.chase = now + 9000; surprised(700); bump('fun', -7); }
      }
      holdTeddy(e);
    });
    /** 🧸 de la bandeja: lo sacás agarrado; si ya está afuera, clic = guardarlo. */
    function teddySlotDown(e) {
      const v = N().get();
      if (e.button !== 0 || !(canTouch() || (v.sleeping && !T.out))) return;   // durmiendo también se lo podés dar
      e.preventDefault();
      if (T.out) { hideTeddy(); paint(); return; }
      T.out = true; teddy.hidden = false; holdTeddy(e); paint();
    }

    /** Arrastra un objeto de la bandeja (lo dibuja siguiendo al puntero); si lo soltás encima de él, onDrop(). */
    function ghostDrag(e, ic, onDrop) {
      const ghost = h('div.as-ghost', { 'aria-hidden': 'true' }, ic);
      document.body.append(ghost);
      const move = ev => { ghost.style.left = `${ev.clientX}px`; ghost.style.top = `${ev.clientY}px`; ghost.classList.toggle('over', onBun(ev, 0.05)); };
      move(e);
      const up = ev => {
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
        ghost.remove();
        if (ev.type === 'pointerup' && onBun(ev, 0.05)) onDrop();
      };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    }

    /* ======================= CAMA ======================= */
    /** 🛏 de la bandeja: arrastrala hasta él para que se duerma (si tiene sueño). Dormido: clic = despertarlo. */
    function bedSlotDown(e) {
      if (e.button !== 0) return;
      e.preventDefault();
      if (N().get().sleeping) { const sleepy = BED.placed && N().get().energy < 50; sickAbuse(1.5); toggleSleep(); if (sleepy) bedBlocked(); return; }   // lo despertás con sueño: va a querer volver (enfermo: no lo dejás descansar)
      if (B.hide) { unhide(); return; }
      if (B.tucked) { escapeBed(true); return; }
      if (BED.placed) { BED.placed = false; B.bedTrip = false; saveBed(); paint(); return; }   // clic: guardar la cama
      // Arrastrar la cama al escenario: queda donde la sueltes. Encima de él: aterrado se mete a temblar,
      // con sueño se duerme; si no tiene sueño queda puesta y lo tenés que acostar vos (arrastrándolo).
      const ghost = h('img.as-bed-ghost', { src: DX.bunnyBedImg, alt: '', draggable: 'false' });
      ghost.style.width = `${bedW()}px`; document.body.append(ghost);
      const move = ev => { ghost.style.left = `${ev.clientX}px`; ghost.style.top = `${ev.clientY}px`; };
      move(e);
      const up = ev => {
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
        ghost.remove();
        if (ev.type !== 'pointerup') return;
        const sr = stage.getBoundingClientRect();
        if (ev.clientX < sr.left || ev.clientX > sr.right || ev.clientY < sr.top || ev.clientY > sr.bottom) return;
        const onHim = onBun(ev, 0.05);
        BED.placed = true; BED.f = (onHim ? bunX() : ev.clientX - sr.left) / sr.width; saveBed();
        if (onHim && terrorNow()) hideInBed();
        else if (onHim && N().sleepy()) toggleSleep();
        else paint();
      };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    }
    /* Mover la cama que está en el escenario (arrastrándola). Soltada sobre la bandeja, se guarda. */
    bed.addEventListener('pointerdown', e => {
      if (e.button !== 0 || !bed.classList.contains('movable') || onBun(e, 0.12)) return;
      e.preventDefault(); e.stopPropagation();
      const sr = stage.getBoundingClientRect(), dx = e.clientX - (sr.left + bedX());
      bed.classList.add('dragging');
      const move = ev => { BED.f = (ev.clientX - dx - sr.left) / sr.width; bed.style.left = `${bedX()}px`; };
      const up = ev => {
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
        bed.classList.remove('dragging');
        const tr = tray.getBoundingClientRect();
        if (ev.clientY > tr.top && ev.clientY < tr.bottom && ev.clientX > tr.left && ev.clientX < tr.right) BED.placed = false;   // a la bandeja: se guarda
        BED.f = bedX() / sr.width; saveBed(); paint();
      };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    });
    /* Con sueño y la cama puesta, se va a dormir solito. Si no lo dejás (lo agarrás en el camino o lo
       despertás), lo vuelve a intentar: al 2º intento se enoja y si no lo dejás por 4ª vez, llora. */
    function bedBlocked() {
      if (performance.now() - (B.bedBlockedAt || 0) > 120000) B.bedBlocked = 0;   // hace rato que no lo molestás: empieza de cero
      B.bedBlocked = (B.bedBlocked || 0) + 1; B.bedNext = performance.now() + 2500; B.bedBlockedAt = performance.now();
      if (B.bedBlocked >= 4) cry(8000);
    }
    const bedIv = setInterval(() => {
      if (!el.isConnected) { clearInterval(bedIv); return; }
      const now = performance.now();
      if (el.hidden || !BED.placed || B.bedTrip || B.held || B.flung || B.tucked || B.hide || mode !== 'idle' || T.held || P.held) return;
      if (isDead() || N().get().sleeping || !N().sleepy() || terrorNow(now) || now < (B.bedNext || 0)) return;
      B.bedTrip = true;
      if (now - (B.bedBlockedAt || 0) > 120000) B.bedBlocked = 0;
      const n = (B.bedBlocked || 0) + 1;
      if (n >= 2 && n < 4) angry(3200);   // ya no lo dejaste antes: va enojado
      ensureLoop();
    }, 1000);
    /** ¿Lo estás soltando encima de la cama? */
    function overBed(ev) {
      if (bed.hidden || !BED.placed) return false;
      const r = bed.getBoundingClientRect();
      return ev.clientX > r.left + r.width * 0.08 && ev.clientX < r.right - r.width * 0.08 && ev.clientY > r.top - 40 && ev.clientY < r.bottom;
    }
    /* Acostarlo a la fuerza: lo arrastrás hasta la cama y lo soltás ahí.
       Con sueño se duerme. Sin sueño se queda un ratito y trata de salirse (lo podés volver a acostar).
       Si después de escaparse varias veces le pegás, se queda quieto un buen rato… y si pasa
       suficiente tiempo, se termina durmiendo. */
    let tuckT = 0;
    function tuckIn() {
      stopMode(); stopReading();
      cancelAnimationFrame(raf); raf = 0;
      Object.assign(B, { held: false, flung: false, vx: 0, jv: 0, jump: 0, tilt: 0 });
      if (terrorNow()) { hideInBed(); return; }
      if (N().sleepy()) { toggleSleep(); return; }
      if (N().get().sick && (N().get().fever || 0) >= N().FEVER_SHOW) { sleepNow(); return; }   // con fiebre: se queda en la cama
      B.tucked = true; B.tuckedAt = performance.now();
      if (T.bun || teddyLying()) teddyToBed();
      paint(); tuckLater();
    }
    function tuckLater() {
      clearTimeout(tuckT);
      if (!B.tucked) return;
      if (performance.now() < (B.obeyUntil || 0)) tuckT = setTimeout(async () => {   // se queda quieto… y se duerme
        if (!B.tucked) return;
        B.tucked = false; await flush(); await N().sleep(false, T.inBed); moodC.v = null; paint();
      }, rnd(35000, 60000));
      else tuckT = setTimeout(() => escapeBed(false), rnd(2500, 5000));
    }
    /** Se sale de la cama de un salto (o lo sacás vos con el botón). */
    function escapeBed(byYou) {
      clearTimeout(tuckT);
      if (!B.tucked) return;
      B.tucked = false;
      if (!byYou) { B.escapes = (B.escapes || 0) + 1; B.escapedAt = performance.now(); }
      if (T.inBed) { T.inBed = false; T.keepUntil = performance.now() + rnd(8000, 15000); teddy.classList.remove('inbed'); }
      paint();
      const W = stage.clientWidth;
      Object.assign(B, { x: bedX(), jump: 6, jv: rnd(330, 420), vx: (bedX() < W / 2 ? 1 : -1) * rnd(170, 260), flung: true, thrown: false, dropH: 0, tilt: 0 });
      if (!byYou && DX.bunnySound && B.escapes >= 2) DX.bunnySound.sfx('angry');
      loop();
    }
    /* Muy asustado en la cama: se tapa con la mantita y tiembla, con los ojos abiertos (no duerme).
       Cuando se le pasa el miedo: si tiene sueño se duerme; si no, se levanta. */
    function hideInBed() {
      stopMode(); stopReading();
      cancelAnimationFrame(raf); raf = 0;
      B.hide = true; B.corner = null;
      if (T.bun || teddyLying()) teddyToBed(); else if (T.held) { /* lo tenés vos */ } else hideTeddy();
      bun.style.left = '50%'; bun.style.transform = '';
      moodC.v = null; paint();
    }
    function unhide() {
      if (!B.hide) return;
      B.hide = false;
      if (T.inBed) { T.inBed = false; T.keepUntil = performance.now() + rnd(8000, 15000); teddy.classList.remove('inbed'); }
      moodC.v = null; paint(); ensureLoop();
    }
    /** Le das el peluche escondido en la cama: lo abraza y se va calmando. */
    function teddyWhileHiding() {
      if (DX.bunnySound) DX.bunnySound.sfx('teddy');
      teddyToBed();
      bump('love', 6); bump('hurt', -12);
      const br = bun.getBoundingClientRect();
      for (let i = 0; i < 4; i++) setTimeout(() => stageHeart({ clientX: br.left + br.width * rnd(0.25, 0.75), clientY: br.top + br.height * rnd(0.1, 0.5) }), i * 170);
      moodC.v = null; paint();
    }
    // Se fija cada segundo si ya se le pasó el miedo (el susto agudo se termina solo, sin avisar)
    const hideIv = setInterval(async () => {
      if (!el.isConnected) { clearInterval(hideIv); return; }
      if (!B.hide) return;
      if (N().get().sleeping) { B.hide = false; return; }
      moodC.v = null;
      if (terrorNow() || performance.now() < (B.binkyHideUntil || 0)) return;   // (escondido llorando por el binky: hasta que se le pase)
      if (N().sleepy()) { B.hide = false; await flush(); await N().sleep(false, T.inBed); moodC.v = null; paint(); }
      else unhide();
    }, 1000);

    /* ======================= LIBRO ======================= */
    /* 📖 Arrastrá el libro hasta él y se pone a leer (con su dibujo leyendo). Leer lo relaja (baja la
       energía) y lo entretiene (sube la diversión). Lee un rato (~25 s) o hasta que lo interrumpas:
       pegarle, levantarlo, darle de comer o el peluche, bañarlo, dormirlo, o clic en el libro. */
    let readIv = 0;
    const isReading = () => performance.now() < B.read;
    function startReading() {
      const now = performance.now();
      if (fearNow(now) || upsetNow()) { refuse(); return; }   // con miedo o mal no se pone a leer
      if (T.bun) letTeddy();
      B.read = now + 25000;
      if (DX.bunnyReadingImg) bun.src = DX.bunnyReadingImg;
      clearInterval(readIv);
      readIv = setInterval(() => {
        if (!isReading() || el.hidden) { stopReading(); return; }
        bump('energy', -0.6); bump('fun', 0.7); bump('hurt', -0.2);   // relaja y entretiene
      }, 1000);
      paint();
    }
    function stopReading() {
      clearInterval(readIv); readIv = 0;
      if (!B.read) return;
      B.read = 0;
      if (bun.src === DX.bunnyReadingImg) bun.src = DX.bunnyIdleImg || DX.bunnyHeadsetImg;
      paint();
    }
    function bookSlotDown(e) {
      if (e.button !== 0 || !canTouch()) return;
      e.preventDefault();
      if (isReading()) { stopReading(); return; }
      dropDrag(e, '📖', (who, fr) => { if (who === 'main') startReading(); else if (fr && pets && pets.giveBook) pets.giveBook(fr); });   // 📖 a él o a otro pet
    }
    /* ---- Acariciar y pegar (en cualquier momento, menos bañándolo o durmiendo) ----
       Acariciar: pasar el mouse de un lado a otro por encima de él (con o sin el botón apretado).
       Pegar: un clic sobre él. Si está enojado, esquiva las caricias. */
    const pet = { lastX: null, dir: 0, flips: [], on: false, timer: 0, heartT: 0, down: null };
    const upsetNow = () => { const n = performance.now(); return n < B.angry || n < B.scared || n < B.cry; };
    const canTouch = () => mode !== 'soap' && mode !== 'rinse' && !N().get().sleeping && !isDead();
    function petStart() {
      pet.on = true;
      { const now = performance.now(); if (B.sad > now || (B.mournSad || 0) > now) {   // 💚 acariciarlo le saca la tristeza
        B.sad = Math.max(0, B.sad - 5000); B.mournSad = Math.max(0, (B.mournSad || 0) - 5000);
        if (B.sad <= now && (B.mournSad || 0) <= now) { B.sad = 0; B.mournSad = 0; bun.classList.remove('sad'); quiltSay('💚 …gracias'); } } }
      if (upsetNow()) return;
      if (DX.bunnyPetImg && !isReading()) bun.src = DX.bunnyPetImg;   // leyendo se deja mimar sin soltar el libro
      bun.classList.add('petted');
    }
    function petStop() {
      pet.on = false; bun.classList.remove('petted');
      setTimeout(() => { if (!pet.on && bun.src === DX.bunnyPetImg) bun.src = (isReading() && DX.bunnyReadingImg) || DX.bunnyIdleImg || DX.bunnyHeadsetImg; }, 900);
    }
    function stageHeart(e) {
      const p = stageXY(e), c = h('i.as-heart', { 'aria-hidden': 'true' }, '💗');
      Object.assign(c.style, { left: `${p.x + rnd(-14, 14)}px`, top: `${p.y - 8}px` });
      c.style.setProperty('--dx', `${rnd(-20, 20)}px`); stage.append(c); setTimeout(() => c.remove(), 1200);
    }
    function refuse() {
      bun.classList.remove('refuse'); void bun.offsetWidth; bun.classList.add('refuse');
      setTimeout(() => bun.classList.remove('refuse'), 650);
    }
    /* Acariciarlo mientras duerme para calmarlo: tranquilo → corazones y un «mmm~»;
       si duerme inquieto / temblando porque lo maltrataste → solo un quejidito (sin corazones),
       pero igual sube la amistad, y si seguís un ratito se tranquiliza. */
    const sleepPet = { lastX: null, dir: 0, flips: [], t: 0, since: 0 };
    function sleepPetMove(e) {
      if (!onBun(e, 0.05) || (e.buttons & 1)) { sleepPet.lastX = null; sleepPet.dir = 0; return; }
      const now = performance.now();
      if (sleepPet.lastX != null) { const dx = e.clientX - sleepPet.lastX; if (Math.abs(dx) >= 2) { const d = Math.sign(dx); if (sleepPet.dir && d !== sleepPet.dir) sleepPet.flips.push(now); sleepPet.dir = d; } }
      sleepPet.lastX = e.clientX;
      sleepPet.flips = sleepPet.flips.filter(t => now - t < 1300);
      if (sleepPet.flips.length < 3) return;
      if (now - sleepPet.t > 1400) sleepPet.since = now;   // empezó una tanda de caricias
      if (now - sleepPet.t < 300) return;
      sleepPet.t = now;
      const v = N().get(), sore = v.restless || v.crying || mood().hurt >= 45 || (B.lastHit && now - B.lastHit < 60000);
      if (sore) {
        if (DX.bunnySound) DX.bunnySound.sfx('whimper');
        bump('love', 0.35); bump('hurt', -0.5);
        if (v.restless && now - sleepPet.since > 5000) { sleepPet.since = now; Promise.resolve(N().calm()).then(() => { moodC.v = null; paint(); }); }   // se tranquilizó
      } else {
        stageHeart(e);
        if (DX.bunnySound) DX.bunnySound.sfx('sleepcoo');
        bump('love', 0.3);
      }
    }
    stage.addEventListener('pointermove', e => { if (N().get().sleeping && !P.held && !B.held) sleepPetMove(e); });
    stage.addEventListener('pointermove', e => {
      // Con la mano vacía se lo puede acariciar siempre (también en pleno baño); con la esponja, la ducha,
      // el peine, la pelota o el peluche en la mano, no. Dormido lo maneja sleepPetMove.
      if (N().get().sleeping || isDead() || toolOn || T.held || P.held || B.held || B.flung || (e.buttons & 1)) return;   // con el botón apretado lo agarrás; sin apretar, lo acariciás
      if (!onBun(e, 0.1)) { pet.lastX = null; pet.dir = 0; return; }
      const now = performance.now();
      if (pet.lastX != null) { const dx = e.clientX - pet.lastX; if (Math.abs(dx) >= 2) { const d = Math.sign(dx); if (pet.dir && d !== pet.dir) pet.flips.push(now); pet.dir = d; } }
      pet.lastX = e.clientX;
      pet.flips = pet.flips.filter(t => now - t < 1300);
      if (pet.flips.length < 3 && !pet.on) return;
      /* Acariciarlo después de pegarle: SOLO se larga a llorar si antes le pegaste más de 12 veces
         (sin caricias en el medio). Si no, mientras siga mal esquiva la mano. */
      const recentHit = B.lastHit && now - B.lastHit < 12000;   // hasta 12 s después del último golpe
      if ((upsetNow() || recentHit) && B.hitsNoPet > 12) {
        if (pet.flips.length >= 3 && now >= B.cry) { pet.flips = []; B.hitsNoPet = 0; comfortCry(now); }
        return;
      }
      // Enojado: no se deja acariciar (esquiva la mano)
      if (now < B.angry) {
        if (pet.flips.length >= 3 && now - (pet.refuseAt || 0) > 900) { pet.refuseAt = now; pet.flips = []; refuse(); }
        return;
      }
      // Asustado, triste, llorando o con miedo de vos: se deja, pero no se pone tierno (sin la carita de
      // vergüenza): le salen corazones y sube un poquito la amistad y la felicidad
      if (now < B.scared || now < B.cry || now < B.sad || fearNow(now) || B.hide) {
        pet.lastAt = now; B.hitsNoPet = 0;
        if (now - pet.heartT > 320) {
          pet.heartT = now; stageHeart(e); bump('love', 0.4); bump('fun', 0.25); bump('hurt', -0.4); if (DX.bunnySound) DX.bunnySound.sfx('pet');
          if (B.binkyHideUntil > now) { B.binkyHideUntil -= 700; if (B.cry > now) easeCry(Math.max(300, B.cry - now - 700)); }   // tratarlo bien: se le pasa más rápido
        }
        return;
      }
      pet.lastAt = now; B.hitsNoPet = 0;
      if (!pet.on) petStart();
      clearTimeout(pet.timer); pet.timer = setTimeout(petStop, 650);
      const every = mood().tier === 'wary' ? 440 : 220;   // desconfiado: se deja, pero le gusta menos
      if (DX.bunnySound) DX.bunnySound.sfx('pet');   // «kyuu~» contento
      if (now - pet.heartT > every) { pet.heartT = now; stageHeart(e); bump('fun', 0.4); bump('love', 0.4); bump('hurt', -0.6); }
    });
    stage.addEventListener('pointermove', e => { B.cursorX = stageXY(e).x; });
    stage.addEventListener('pointerleave', () => { B.cursorX = null; });
    // En Cuidados el clic derecho no abre ningún menú (ni el del navegador): así, si al pegarle
    // le errás y tocás el fondo, no aparece nada
    el.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); });
    // Pegarle: CLIC DERECHO sobre él (así no le pegás sin querer al sacarle la pelota)
    stage.addEventListener('contextmenu', e => {
      if (!onBun(e, 0.2)) return;
      e.preventDefault();
      if (canTouch()) hitBunny(e);
      else if (N().get().sleeping) hitAwake(e);
    });
    /** Pegarle mientras duerme: se despierta de golpe (y después le cuesta volver a dormirse). */
    async function hitAwake(e) {
      await flush(); sickAbuse(1.5); await N().wake(true);
      moodC.v = null; paint();
      hitBunny(e);
    }
    /* Retrocede, se pone rojo y 💥. Las primeras veces se enoja (💢); si le seguís pegando
       (3 golpes en poco tiempo) ya no se enoja: le da miedo (😰), tiembla y se aleja de vos. */
    function hitBunny(e, dmg = 4, quiet = false) {
      const now = performance.now();
      if (pet.on) { clearTimeout(pet.timer); petStop(); }
      stopReading();
      B.hits.push(now);
      if (pets) { const sp = stageXY(e); pets.bloodBurst(sp.x, sp.y, 4); pets.stain(sp.x, 12); } N().addBlood(2);   // 🩸 cada golpe sangra un poquito
      if (mode === 'play') {
        if (P.carried) dropBall(rnd(-200, 200), -rnd(300, 500));
        const from = e.clientX < bun.getBoundingClientRect().left + bun.offsetWidth / 2 ? 1 : -1;
        B.x += from * 40; B.jv = 180; B.state = 'hurt'; B.until = now + 600 + B.hits.length * 300;
      }
      bun.classList.remove('hit'); void bun.offsetWidth; bun.classList.add('hit');
      const p = stageXY(e), s = h('i.as-sparkle.as-hit', { 'aria-hidden': 'true' }, '💥');
      Object.assign(s.style, { left: `${p.x}px`, top: `${p.y}px` }); stage.append(s); setTimeout(() => s.remove(), 700);
      hurtMood(now, dmg, quiet);
      bump('fun', -8);
    }
    /** Cada golpe cuenta (los del último minuto) y baja la amistad:
        1º sorprendido · 2º–4º se enoja un poco · 5º–6º lloriquea · 7º en adelante tiembla de miedo. */
    function hurtMood(now, dmg = 4, quiet) {
      if (!quiet && DX.bunnySound) DX.bunnySound.sfx('hit');   // quejidito triste
      hurtHp(dmg);
      B.hits = B.hits.filter(t => now - t < 60000);
      if (B.hits[B.hits.length - 1] !== now) B.hits.push(now);
      B.lastHit = now; B.hitsNoPet = (B.hitsNoPet || 0) + 1;
      // Se escapó de la cama varias veces y le pegaste: por un buen rato ya no se anima a salirse
      if ((B.escapes || 0) >= 2 && now - (B.escapedAt || 0) < 30000) { B.obeyUntil = now + 240000; B.escapes = 0; if (B.tucked) tuckLater(); }
      B.sad = 0; B.sadThen = false; bun.classList.remove('sad');
      const n = B.hits.length, afterPet = now - (pet.lastAt || 0) < 4000;
      bump('love', -(n >= 5 ? 5 : 3));
      bump('hurt', n >= 7 ? 14 : n >= 5 ? 11 : 8);   // lo deja dolido: se le pasa de a poco
      if (afterPet && n < 5) weird(now);   // le pegaste justo después de acariciarlo: no entiende nada
      else if (n >= 7) scared(7000 + (n - 7) * 2000);
      else if (n >= 5) cry(6500);
      else if (n >= 2) angry(2200 + n * 700);
      else surprised(1600);
      if (!(afterPet && n < 5)) { B.confused = 0; bun.classList.remove('confused', 'weird'); }
      markLater(now); scheduleCalm();
    }
    // Fuera del juego el 💢 / 😰 se ubica sobre su cabeza y se borra solo (en el juego lo maneja el loop)
    function markLater(now) {
      if (mode === 'play') return;
      const sr = stage.getBoundingClientRect(), br = bun.getBoundingClientRect();
      mark.style.left = `${br.left - sr.left + br.width * 0.2}px`; mark.style.top = `${br.top - sr.top + 4}px`;
      clearTimeout(markLater.t); markLater.t = setTimeout(idleMark, Math.max(B.angry, B.scared, B.cry, B.surprised, B.confused) - now + 50);
    }
    /* Golpe contra una pared, el techo o el piso cuando lo tirás: 💥 y se pone rojo.
       Si fue fuerte, cuenta como un golpe (se enoja y, si seguís, le da miedo). */
    function impact(x, y, v) {
      const now = performance.now();
      if (now - B.impactAt < 220) return;
      B.impactAt = now;
      const s = h('i.as-sparkle.as-hit', { 'aria-hidden': 'true' }, v > 700 ? '💥' : '💫');
      Object.assign(s.style, { left: `${Math.max(14, Math.min(stage.clientWidth - 14, x))}px`, top: `${Math.max(14, y)}px` });
      stage.append(s); setTimeout(() => s.remove(), 700);
      bun.classList.remove('hit'); void bun.offsetWidth; bun.classList.add('hit');
      if (v > 700) { B.hits.push(now); hurtMood(now, 3); bump('fun', -5); }
      else bump('fun', -1);
    }
    /* Agarrarlo: mantené apretado el botón sobre él y movelo; al soltar sale volando
       con la velocidad que le diste (rebota contra las paredes y cae al piso). */
    stage.addEventListener('pointerdown', e => {
      const inBath = (mode === 'soap' || mode === 'rinse') && !toolOn && !isDead() && !N().get().sleeping;   // con el baño empezado pero sin nada en la mano: también lo podés agarrar
      if (e.button !== 0 || e.target === ball || P.held || !(canTouch() || inBath) || B.hide || !onBun(e, 0.12)) return;   // escondido en la cama no se lo levanta
      e.preventDefault();
      if (inBath) { const kx = bunX(); stopMode(); bun.style.left = `${kx}px`; }   // lo sacaste del baño (queda a medias), sin que salte de lugar
      if (B.tucked) { clearTimeout(tuckT); B.tucked = false; if (T.inBed) { T.inBed = false; teddy.classList.remove('inbed'); } paint(); B.x = bedX(); }   // lo sacás de la cama
      if (B.bedTrip) { B.bedTrip = false; bedBlocked(); }   // iba a acostarse y no lo dejaste
      const p = stageXY(e), floor = stage.clientHeight - 10;
      if (!B.held && !B.flung && mode !== 'play') { B.x = bunX(); B.jump = 0; B.jv = 0; }
      if (P.carried) dropBall(rnd(-150, 150), -rnd(250, 400));
      if (pet.on) { clearTimeout(pet.timer); petStop(); }
      stopReading();   // lo levantaste: suelta el libro
      Object.assign(B, { held: true, flung: false, vx: 0, jv: 0, pvx: 0, pvy: 0, grabX: p.x - B.x, grabY: (floor - B.jump) - p.y, lx: e.clientX, ly: e.clientY, lt: performance.now() });
      B.hx = B.x; B.hy = floor - B.jump;
      stage.classList.add('grabbing'); bun.classList.add('held');
      try { stage.setPointerCapture(e.pointerId); } catch (err) { /* puntero sintético */ }
      loop();
    });
    stage.addEventListener('pointermove', e => {
      if (!B.held) return;
      const now = performance.now(), dt = Math.max(1, now - B.lt) / 1000;
      B.pvx = B.pvx * 0.5 + ((e.clientX - B.lx) / dt) * 0.5; B.pvy = B.pvy * 0.5 + ((e.clientY - B.ly) / dt) * 0.5;
      B.lx = e.clientX; B.ly = e.clientY; B.lt = now;
      const p = stageXY(e);
      B.hx = p.x - B.grabX; B.hy = p.y + B.grabY;
    });
    const letGo = ev => {
      if (!B.held) return;
      if (ev && ev.type === 'pointerup' && overBed(ev) && !N().get().sleeping) { B.held = false; stage.classList.remove('grabbing'); bun.classList.remove('held'); tuckIn(); return; }   // ¡a la cama!
      if (ev && ev.type === 'pointerup' && pets && pets.petBedAt && !isDead()) {   // 🛏 lo soltaste en la cama de un pet: si hay alguien acostado… ¡cría!
        const key = pets.petBedAt(ev);
        if (key && !N().get().sleeping && pets.swapToMain) {   // 🛏 BunnyBuddy también duerme en la cama de un pet (todas las camas son iguales)
          const f = pets.swapToMain(key, BED.placed ? BED.f : null);
          if (f != null) { BED.placed = true; BED.f = f; saveBed(); B.held = false; stage.classList.remove('grabbing'); bun.classList.remove('held'); tuckIn(); if (!N().get().sleeping) pets.mainJoinBed('main'); return; }   // (si no se duerme, igual: ¡cría!)
        }
      }
      const lim = v => Math.max(-1600, Math.min(1600, v));
      // Si hace rato que no movés el mouse, cae derecho
      const still = performance.now() - B.lt > 120;
      B.held = false; B.flung = true; B.vx = still ? 0 : lim(B.pvx); B.jv = still ? 0 : lim(-B.pvy);
      B.dropH = B.jump; B.thrown = Math.hypot(B.vx, B.jv) > 400;   // soltado (cuenta la altura) o tirado con fuerza (cuenta la velocidad)
      stage.classList.remove('grabbing'); bun.classList.remove('held');
      loop();
    };
    stage.addEventListener('pointerup', letGo);
    stage.addEventListener('pointercancel', letGo);

    function stopMode() {
      if (B.tucked) { B.tucked = false; clearTimeout(tuckT); }
      cancelAnimationFrame(raf); raf = 0;
      if (mode === 'soap' || mode === 'rinse') { foam.forEach(f => f.remove()); foam = []; }
      mode = 'idle';
      stage.classList.remove('bath', 'rinse', 'play'); ball.hidden = true; mark.textContent = '';
      bun.classList.remove('hit', 'sad', 'held'); bun.style.left = '50%'; bun.style.transform = '';
      Object.assign(B, { held: false, flung: false, vx: 0, jv: 0, jump: 0, tilt: 0, sad: 0, sadThen: false, highT: 0, steal: null }); stage.classList.remove('grabbing');
      P.held = false; P.carried = false;
      paint();
    }

    /* 🚶 Paseíto: aunque no tenga nada (ni pelota, ni peluche, ni cama…) camina un poco de a tramos.
       💤 Aburrimiento: sin nada que hacer (o con el cuarto vacío) la diversión baja de a poquito. */
    let nextStroll = performance.now() + rnd(3000, 6000), boredAcc = 0;
    const strollIv = setInterval(() => {
      if (!el.isConnected) { clearInterval(strollIv); return; }
      if (el.hidden || el.offsetParent === null) return;
      const now = performance.now(), v = N().get();
      const free = mode === 'idle' && !v.sleeping && !isDead() && !B.hide && !B.tucked && !B.held && !B.flung && !toolOn && !pet.on && !B.bedTrip && !BK.held && !BK.floor && now > B.read && now > B.eatUntil;
      // aburrimiento (solo con la ventana abierta y sin jugar)
      if (free && !T.out) {
        const empty = !BED.placed && !(W8 && W8.get().length);
        boredAcc += empty ? 1 / 75 : 1 / 120;   // -1 de diversión cada ~75 s (cuarto vacío) o ~2 min
        if (boredAcc >= 1) { boredAcc -= 1; bump('fun', -1); }
      }
      if (!free || raf || B.stroll || now < nextStroll) return;
      const W = stage.clientWidth, bw = bun.offsetWidth || 120, x0 = bunX() || W / 2;
      const lo = bw / 2 + 4, hi = W - bw / 2 - 4;
      if (hi <= lo) return;
      let x = x0 + (Math.random() < 0.5 ? -1 : 1) * rnd(70, Math.max(90, W * 0.45));
      if (x < lo || x > hi) x = x0 + (x0 - x);   // si se pasa del borde, va para el otro lado
      x = Math.max(lo, Math.min(hi, x));
      if (Math.abs(x - x0) < 30) { nextStroll = now + 2000; return; }
      B.stroll = { x, v: rnd(45, 75), until: now + 9000 };
      nextStroll = now + rnd(5000, 12000);
      ensureLoop();
    }, 1000);

    S.on(ch => { if (ch.has('settings:bunnyNeeds') && !el.hidden) paint(); });
    const tick = setInterval(() => { if (!el.isConnected) { clearInterval(tick); openCare(false); return; } if (!el.hidden) paint(); }, 5000);
    /* Mientras Cuidados está abierto, el conejito flotante y su globito se esconden (si no, habría DOS en pantalla) */
    function openCare(on) {
      const set = DX._careOpen = DX._careOpen || new Set();
      if (on) set.add(el); else set.delete(el);
      document.body.classList.toggle('bunny-care-open', set.size > 0);
      if (on && DX.assistFab && DX.assistFab.close) DX.assistFab.close();
    }
    // Si minimizás o cerrás la ventana con Cuidados abierto, el flotante vuelve a aparecer
    const visTick = setInterval(() => {
      if (!el.isConnected) { clearInterval(visTick); openCare(false); return; }
      if (el.hidden) return;
      const win = el.closest('.win'), vis = el.getClientRects().length > 0 && !(win && win.classList.contains('minimized')), had = DX._careOpen && DX._careOpen.has(el);
      if (vis !== had) openCare(vis);
    }, 600);
    /* 🥕 de la bandeja: arrastrá la zanahoria hasta él (o Enter sobre el casillero) */
    const feedBtn = h('button.as-slot.as-feed-btn', { type: 'button', title: 'Arrastrá una zanahoria hasta él para darle de comer',
      on: { click: e => { if (e.detail === 0 && DX.assistFab) DX.assistFab.feed(bun); } } }, h('span.as-slot-ic', '🥕'), h('small.as-slot-l', 'Zanahorias'));
    feedBtn.addEventListener('pointerdown', e => { if (DX.assistFab && DX.assistFab.carrotDrag) DX.assistFab.carrotDrag(e, feedBtn, [bun].concat(pets ? pets.feedTargets() : [])); });
    const paintFeed = () => { const n = DX.carrots ? DX.carrots.count() : 0; feedBtn.lastChild.textContent = `Zanahorias (${n})`; feedBtn.disabled = !n || N().get().sleeping || N().isDead(); feedBtn.title = n ? 'Arrastrá una zanahoria hasta él para darle de comer' : 'No tenés zanahorias: compralas en la 🛒 Tienda con monedas 🪙'; };
    paintFeed();
    S.on(ch => { if (ch.has('settings:carrots') || ch.has('settings:bunnyNeeds')) paintFeed(); });
    tray.prepend(feedBtn);
    // Cuando se la come: cara de comiendo unos segundos. La comida la acepta siempre (aunque te tenga
    // miedo): mientras come se calma y se deja acariciar, y se le va pasando un poco el dolor.
    bun.dxEat = kind => {
      if (mode === 'soap' || mode === 'rinse') return;
      const now = performance.now();
      stopReading(); B.eatUntil = now + 9000; easeScared(2000); easeCry(2000); bump('hurt', -10);
      B.angry = 0; mark.textContent = '';   // soborno: se le pasa el enojo
      clearTimeout(bun.dxEatT);
      if (kind === 'meat') {   // 🍖 carne: no pone la cara de la zanahoria; caníbal = sonrojado (le encanta), normal = cara de siempre + miguitas
        const br = bun.getBoundingClientRect(), p = stageXY({ clientX: br.left + br.width * (B.face > 0 ? 0.62 : 0.38), clientY: br.top + br.height * 0.42 });
        if (pets && pets.crumbs) { pets.crumbs(p.x, p.y, 10); setTimeout(() => pets.crumbs(p.x, p.y, 7), 700); setTimeout(() => pets.crumbs(p.x, p.y, 5), 1400); }
        if ((S.setting('bunnyPet', null) || {}).cannibal && DX.bunnyPetImg) { bun.src = DX.bunnyPetImg; bun.dxEatT = setTimeout(() => { if (bun.src === DX.bunnyPetImg && !pet.on) bun.src = DX.bunnyIdleImg || DX.bunnyHeadsetImg; }, 3500); }
      } else if (DX.bunnyEatingImg) bun.src = DX.bunnyEatingImg;
      bun.dxEatT = setTimeout(() => { if (bun.src === DX.bunnyEatingImg) bun.src = DX.bunnyIdleImg || DX.bunnyHeadsetImg; }, 6000);
      if (pets) pets.onFeed();   // los otros pets: ¿se pelean por la comida?
    };
    ball.hidden = true;

    /* ======================= VIDA, SALUD, TIENDA Y MASCOTAS ======================= */
    const petName = () => (DX.bunnyPets ? DX.bunnyPets.mainName() : 'BunnyBuddy');
    const INV = () => (DX.coins ? DX.coins.inv() : { lolli: 0, potion: 0 });
    function paintShopSlots() {
      const iv = INV();
      lolliSlot.hidden = !(iv.lolli > 0); lolliSlot.lastChild.textContent = `Paletita (${iv.lolli || 0})`;
      lolliSlot.title = 'Arrastrá la paletita hasta él (o hasta otra mascota) para dársela';
      pillSlot.hidden = !(iv.pills > 0); pillSlot.lastChild.textContent = `Pastillas (${iv.pills || 0})`;
      pillSlot.title = 'Arrastrá la pastilla hasta un pet enfermo (o hasta BunnyBuddy) para curarlo';
      potionSlot.hidden = !(iv.potion > 0); potionSlot.lastChild.textContent = `Químicos (${iv.potion || 0})`;
      potionSlot.title = 'Químicos sospechosos… ¿y si los probás sobre una lápida 🪦?';
      const meat = (iv.meat || []).length; meatSlot.hidden = !meat; meatSlot.lastChild.textContent = `Carne (${meat})`; meatSlot.title = 'Carne… arrastrala hasta una mascota para dársela';
      if (typeof paintFence === 'function' && fenceSlot) try { paintFence(); } catch (e) { /* todavía no */ }
      malletSlot.hidden = !iv.mallet; malletSlot.title = 'Arrastrá el mazo y soltalo encima de una mascota para pegarle (¡fuerte!)';
      sawSlot.hidden = !iv.saw; sawSlot.title = 'Agarrá el machete y pasalo rápido por encima de una mascota (un machetazo) para lastimarla';
      shopSlot.title = 'Tienda: comprá zanahorias, paletitas, pociones, mazo, machete y newpets con tus monedas 🪙';
      coinTag.textContent = `🪙 ${DX.coins ? DX.coins.count() : 0}`;
    }
    S.on(ch => { if (ch.has('settings:bunnyShop') || ch.has('settings:carrots')) paintShopSlots(); });
    /** Se murió: se corta todo lo que estaba pasando. */
    function deathCleanup() {
      stopReading(); hideTeddy(); clearTimeout(tuckT); B.tucked = false; B.hide = false; B.bedTrip = false;
      clearTimeout(angry.snd); clearTimeout(cry.snd); clearInterval(cry.iv); clearInterval(fearFade.iv);
      Object.assign(B, { angry: 0, scared: 0, cry: 0, sad: 0, surprised: 0, confused: 0, eatUntil: 0 });
      bun.classList.remove('crying', 'scared', 'sad', 'afraid', 'sore', 'petted', 'confused', 'weird', 'hit', 'refuse');
      if (DX.bunnySound) { DX.bunnySound.loop('shower', false); DX.bunnySound.loop('dryer', false); }
      bun.src = DX.bunnyIdleImg || DX.bunnyHeadsetImg;
      stopMode(); mark.textContent = '';
    }
    async function onMainDied() {
      if (DX.bunnySound) DX.bunnySound.sfx('cry');
      moodC.v = null; paint();
      if (pets) pets.mourn('main', (S.setting('bunnyPet', null) || {}).killedBy || null);
    }
    /** Le sacás vida (y los otros pets reaccionan) */
    function hurtHp(dmg) {
      Promise.resolve(N().damage(dmg)).then(died => { if (died) onMainDied(); else paint(); });
      if (pets) pets.witness('main');
    }
    /** Maltrato estando enfermo (despertarlo, sacarle el peluche o la frazada): puede matarlo */
    function sickAbuse(w) {
      if (!N().get().sick) return;
      Promise.resolve(N().abuse(w)).then(died => { if (died) onMainDied(); });
    }
    // Mientras está mojado, el cartelito cuenta los segundos
    const wetIv = setInterval(() => { if (!el.isConnected) { clearInterval(wetIv); return; } if (!el.hidden && N().get().wet) paint(); }, 1000);

    /* 💨 Secador: pasalo por encima de él. Si está mojado, lo seca (sin riesgo de enfermarse). */
    function dryerDrag(e) {
      if (e.button !== 0) return;
      e.preventDefault();
      toolOn = true; tool.innerHTML = DRYER_SVG; tool.classList.add('as-tool-dryer'); stage.classList.add('tooling'); moveTool(e);
      if (DX.bunnySound) DX.bunnySound.loop('dryer', true);
      let lastEv = e, dried = 0, lastT = performance.now(), airT = 0, likeT = 0;
      const tickF = () => {
        const now = performance.now(), dt = now - lastT; lastT = now;
        const ev = lastEv, p = stageXY(ev);
        if (pets) { const fr = pets.friendAt(ev.clientX - 40, ev.clientY) || pets.friendAt(ev.clientX, ev.clientY); if (fr && fr.f.wet) pets.dry(fr); }   // 💨 también seca a los otros pets
        if (now - airT > 70) {   // aire caliente que sale del secador (hacia la izquierda)
          airT = now;
          const a = h('i.as-air', { 'aria-hidden': 'true' }, '〰');
          Object.assign(a.style, { left: `${p.x - 22}px`, top: `${p.y - 6 + rnd(-6, 6)}px` }); stage.append(a); setTimeout(() => a.remove(), 650);
        }
        const br = bun.getBoundingClientRect();
        const near = ev.clientX > br.left - 10 && ev.clientX < br.right + 90 && ev.clientY > br.top && ev.clientY < br.bottom;
        if (!near) return;
        const v = N().get();
        if (v.wet) {
          dried += dt;
          if (dried > 2200) { dried = -1e9; N().dry().then(() => { sparkle(); paint(); }); if (DX.bunnySound) DX.bunnySound.sfx('yum'); bump('love', 2); bump('fun', 2); }
          else if (now - likeT > 500) { likeT = now; const s = h('i.as-sparkle', { 'aria-hidden': 'true' }, '💨'); Object.assign(s.style, { left: `${p.x - 40}px`, top: `${p.y}px` }); stage.append(s); setTimeout(() => s.remove(), 800); }
        } else if (now - likeT > 900 && !v.sleeping) { likeT = now; stageHeart({ clientX: br.left + br.width * rnd(0.3, 0.7), clientY: br.top + br.height * 0.3 }); bump('fun', 0.4); }   // calentito: le gusta
      };
      const iv = setInterval(tickF, 50);
      const move = ev => { lastEv = ev; moveTool(ev); };
      const up = () => {
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
        clearInterval(iv); toolOn = false; stage.classList.remove('tooling'); tool.classList.remove('as-tool-dryer'); tool.textContent = '';
        if (DX.bunnySound) DX.bunnySound.loop('dryer', false);
        paint();
      };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    }

    /** Arrastrar algo de la bandeja y soltarlo sobre BunnyBuddy u otra mascota (o una lápida). */
    function dropDrag(e, ic, onDrop) {
      if (e.button !== 0) return;
      e.preventDefault();
      const ghost = h('div.as-ghost', { 'aria-hidden': 'true' }, ic);
      document.body.append(ghost);
      const move = ev => { ghost.style.left = `${ev.clientX}px`; ghost.style.top = `${ev.clientY}px`; ghost.classList.toggle('over', onBun(ev, 0.05) || !!(pets && pets.friendAt(ev.clientX, ev.clientY))); };
      move(e);
      const up = ev => {
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
        ghost.remove();
        if (ev.type !== 'pointerup') return;
        const fr = pets && pets.friendAt(ev.clientX, ev.clientY);
        if (fr) onDrop('friend', fr, ev); else if (onBun(ev, 0.05)) onDrop('main', null, ev);
      };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    }
    const useItem = k => DX.coins.setInv(cur => ({ [k]: Math.max(0, (cur[k] || 0) - 1) }));
    /* 🍭 Paletita: un mimo dulce (sube mucho la diversión y la amistad). La acepta siempre, como la comida. */
    function lolliDrag(e) {
      dropDrag(e, '🍭', (who, fr) => {
        if (who === 'friend') { if (fr.f.dead) return; useItem('lolli'); pets.feedFriend(fr, 'lolli'); return; }
        if (N().get().sleeping || isDead()) return;
        useItem('lolli');
        const now = performance.now();
        stopReading(); B.eatUntil = now + 6000; easeScared(1500); easeCry(1500); B.angry = 0;
        if (DX.bunnySound) { DX.bunnySound.sfx('lick'); setTimeout(() => DX.bunnySound.sfx('lick'), 380); setTimeout(() => DX.bunnySound.sfx('yum'), 800); }
        if (DX.bunnyPetImg) { bun.src = DX.bunnyPetImg; setTimeout(() => { if (bun.src === DX.bunnyPetImg && !pet.on) bun.src = DX.bunnyIdleImg || DX.bunnyHeadsetImg; }, 3500); }
        const br = bun.getBoundingClientRect();
        const lol = h('i.as-sparkle.as-lolli', { 'aria-hidden': 'true' }, '🍭'); const sp = stageXY({ clientX: br.left + br.width * 0.3, clientY: br.top + br.height * 0.42 });
        Object.assign(lol.style, { left: `${sp.x}px`, top: `${sp.y}px` }); stage.append(lol); setTimeout(() => lol.remove(), 2400);
        for (let i = 0; i < 6; i++) setTimeout(() => stageHeart({ clientX: br.left + br.width * rnd(0.2, 0.8), clientY: br.top + br.height * rnd(0.1, 0.5) }), i * 170);
        bump('fun', 15); bump('love', 5); bump('hurt', -8); bump('food', 3);
      });
    }
    /* 💊 Pastillas: curan al que está enfermo (pet o BunnyBuddy). Si no está enfermo, no la gasta. */
    function pillDrag(e) {
      dropDrag(e, '💊', async (who, fr) => {
        if (who === 'friend') {
          if (fr.f.dead) return;
          if (await pets.medicate(fr)) useItem('pills'); else DX.ui.toast(`${fr.f.name} no está enfermo: guardá la pastilla para cuando la necesite.`, 'info');
          return;
        }
        if (isDead()) return;
        if (!N().get().sick) { DX.ui.toast(`${petName()} no está enfermo: guardá la pastilla para cuando la necesite.`, 'info'); return; }
        if (await N().medicine()) {
          useItem('pills'); moodC.v = null; paint(); sparkle();
          if (DX.bunnySound) DX.bunnySound.sfx('yum');
          DX.ui.toast(`💊 ${petName()} se tomó la pastilla… ¡y se curó! 💚`, 'ok');
        }
      });
    }    /* 🧪 Poción: soltala sobre una lápida y esa mascota revive */
    function potionDrag(e) {
      dropDrag(e, '🧪', async (who, fr) => {
        if (who === 'friend') { if (fr.f.dead && await pets.revive(fr)) { useItem('potion'); if (DX.bunnySound) DX.bunnySound.sfx('teddy'); DX.ui.toast(`✨ ¡${fr.f.name} revivió!`, 'ok'); } return; }
        if (!isDead()) { DX.ui.toast('Nada pasó… ¿Y si los probás sobre una lápida 🪦?', 'info'); return; }
        if (await N().potion()) {
          useItem('potion'); moodC.v = null; paint(); sparkle(); if (pets) pets.unmourn('main');
          if (DX.bunnySound) DX.bunnySound.sfx('teddy');
          DX.ui.toast(`✨ ¡${petName()} revivió!`, 'ok');
        }
      });
    }
    /* 🔨 Mazo (se suelta encima = mazazo) y 🪚 motosierra (mientras la pasás por encima, lo lastima) */
    function weaponDrag(e, kind) {
      if (e.button !== 0) return;
      e.preventDefault();
      const saw = kind === 'saw';
      toolOn = true; if (saw && DX.macheteImg) tool.replaceChildren(h('img.as-tool-img', { src: DX.macheteImg, alt: '' })); else tool.textContent = saw ? '🔪' : '🔨'; tool.classList.add(saw ? 'as-tool-machete' : 'as-tool-mallet'); stage.classList.add('tooling'); moveTool(e);
      ensureLoop();
      let lastEv = e, cutT = 0, n = 0, fastT = 0, mx = e.clientX, my = e.clientY, mt = performance.now();   // 🔪 machete: corta solo con un movimiento rápido (machetazo)
      const iv = saw ? setInterval(() => {
        const now = performance.now(), ev = lastEv; if (now - cutT < 450 || now - fastT > 160) return;
        const fr = pets && pets.friendAt(ev.clientX, ev.clientY);
        if (fr && !fr.f.dead) { cutT = now; n++; pets.hurtFriend(fr, 5, ev, { ic: n % 2 ? '✴️' : '💥', quiet: n % 2 === 0, blood: 6 }); return; }
        if (!onBun(ev, 0.1) || isDead()) return;
        cutT = now; n++;
        if (N().get().sleeping) { hitAwake(ev); return; }
        if (canTouch()) { hitBunny(ev, 4, n % 2 === 0); bleedMain(ev, 6); }
      }, 60) : 0;
      const move = ev => {
        lastEv = ev; moveTool(ev);
        if (saw) { const t = performance.now(), sp = Math.hypot(ev.clientX - mx, ev.clientY - my) / Math.max(1, t - mt) * 1000; mx = ev.clientX; my = ev.clientY; mt = t; if (sp > 650) { if (t - fastT > 300) { const left = ev.movementX < 0; tool.classList.remove('slash', 'slash-l'); void tool.offsetWidth; tool.classList.add(left ? 'slash-l' : 'slash'); const p = stageXY(ev), fxS = h('i.as-slash-fx' + (left ? '.l' : ''), { 'aria-hidden': 'true' }); Object.assign(fxS.style, { left: `${p.x}px`, top: `${p.y}px` }); stage.append(fxS); setTimeout(() => fxS.remove(), 380); if (DX.bunnySound) DX.bunnySound.sfx('whoosh'); } fastT = t; } }
      };
      const up = ev => {
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
        clearInterval(iv); toolOn = false;
        const endTool = () => { stage.classList.remove('tooling'); tool.classList.remove('as-tool-saw', 'as-tool-machete', 'slash', 'slash-l', 'as-tool-mallet', 'smash'); tool.textContent = ''; };
        if (!saw && ev.type === 'pointerup') {   // ¡mazazo! (se ve el golpe y pega aunque no apuntes justo al píxel)
          moveTool(ev); tool.classList.remove('smash'); void tool.offsetWidth; tool.classList.add('smash'); setTimeout(endTool, 260);
          const pts = [[0, 0], [0, 22], [-24, 0], [24, 0], [0, -22], [-24, 22], [24, 22], [0, 44]];
          let fr = null, onMain = false;
          { const f0 = pets && pets.friendAt(ev.clientX, ev.clientY); if (f0 && !f0.f.dead) fr = f0; else if (onBun(ev, 0.1)) onMain = true; }   // lo que está justo debajo gana
          if (!fr && !onMain) for (const [dx, dy] of pts) { const p = { clientX: ev.clientX + dx, clientY: ev.clientY + dy }; const f = pets && pets.friendAt(p.clientX, p.clientY); if (f && !f.f.dead) { fr = f; break; } if (onBun(p, 0.05)) { onMain = true; break; } }
          if (!fr && !onMain && DX.bunnySound) DX.bunnySound.sfx('whoosh');
          if (fr) { if (DX.bunnySound) DX.bunnySound.sfx('bonk'); pets.hurtFriend(fr, 25, ev, { ic: '💫', quiet: true }); }
          else if (onMain && !isDead()) {
            if (DX.bunnySound) DX.bunnySound.sfx('bonk');
            bun.classList.remove('bonked'); void bun.offsetWidth; bun.classList.add('bonked'); setTimeout(() => bun.classList.remove('bonked'), 700);
            if (N().get().sleeping) { sickAbuse(1.5); N().wake(true).then(() => { moodC.v = null; paint(); hitBunny(ev, 15, true); }); }
            else if (canTouch()) hitBunny(ev, 15, true);
          }
        } else endTool();
        paint();
      };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    }

    /* ======================= 🛏 ACOLCHADO =======================
       Mientras duerme, agarrá el acolchado: queda colgando de tu mano. Soltalo:
       · en el piso → queda arrugado; él se despierta (‼), se queja, se levanta, lo va a buscar,
         se lo lleva colgando hasta la cama, se acuesta y queda tapado de nuevo.
       · sobre la cama → lo volvés a tapar.
       · en la bandeja → se queja, se resigna y se acuesta SIN acolchado: tiene frío (🥶) y, si pasa
         seguido, se puede enfermar. Desde la bandeja lo podés volver a poner (arrastralo a la cama). */
    function onBedArea(ev) {
      if (bed.hidden) return false;
      const r = bed.getBoundingClientRect();
      return ev.clientX > r.left + r.width * 0.05 && ev.clientX < r.right - r.width * 0.05 && ev.clientY > r.top - 50 && ev.clientY < r.bottom + 6;
    }
    function quiltSay(txt) {
      const sr = stage.getBoundingClientRect(), br = bun.getBoundingClientRect();
      const n = h('i.as-noise.as-qsay', { 'aria-hidden': 'true' }, txt);
      Object.assign(n.style, { left: `${br.left - sr.left + br.width * 0.5}px`, top: `${br.top - sr.top - 14}px` });
      stage.append(n); setTimeout(() => n.remove(), 2200);
    }
    function showQItem() {
      const on = Q.where === 'floor' || Q.where === 'bun';
      qItem.hidden = !on; if (!on) return;
      const bh = bun.offsetHeight || 137, floorY = stage.clientHeight - 10;
      if (Q.where === 'floor') {
        if (qItem.dxKind !== 'floor') { qItem.innerHTML = QUILT_CRUMPLE_SVG; qItem.dxKind = 'floor'; qItem.className = 'as-qitem floor'; }
        const w = bh * 0.85; Object.assign(qItem.style, { width: `${w}px`, left: `${Q.x - w / 2}px`, top: `${floorY - w * 0.42}px` });
      } else {
        if (qItem.dxKind !== 'bun') { qItem.innerHTML = QUILT_HANG_SVG; qItem.dxKind = 'bun'; qItem.className = 'as-qitem hang'; }
        const w = bh * 0.42, bw = bun.offsetWidth || 110;
        Object.assign(qItem.style, { width: `${w}px`, left: `${B.x + B.face * bw * 0.32 - w / 2}px`, top: `${floorY - (B.jump || 0) - bh * 0.62}px` });
      }
    }
    function paintQuiltSlot() { quiltSlot.hidden = Q.where !== 'tray'; quiltSlot.title = 'El acolchado de BunnyBuddy: arrastralo hasta la cama para taparlo'; }
    /** Lo agarrás vos (de la cama, del piso, de sus patitas o de la bandeja): cuelga de tu mano. */
    function dragQuilt(e) {
      const from = Q.where;
      Q.where = 'held'; showQItem(); paintQuiltSlot(); paint();
      const g = h('div.as-qghost', { 'aria-hidden': 'true' }); g.innerHTML = QUILT_HANG_SVG;
      const w = (bun.offsetHeight || 137) * 0.42; g.style.width = `${w}px`;
      document.body.append(g);
      const move = ev => { g.style.left = `${ev.clientX - w / 2}px`; g.style.top = `${ev.clientY - 6}px`; };
      move(e);
      const up = ev => {
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
        g.remove();
        if (ev.type !== 'pointerup') { Q.where = from === 'held' ? 'bed' : from; showQItem(); paintQuiltSlot(); paint(); return; }
        const sr = stage.getBoundingClientRect();
        const inStage = ev.clientX >= sr.left && ev.clientX <= sr.right && ev.clientY >= sr.top && ev.clientY <= sr.bottom;
        if (overTray(ev) || !inStage) { Q.where = 'tray'; saveQ(); quiltGone(); }
        else if (onBedArea(ev) || (stage.classList.contains('inbed') && onBun(ev, 0.02))) { Q.where = 'bed'; saveQ(); quiltBack(); }
        else { Q.where = 'floor'; Q.x = Math.max(30, Math.min(sr.width - 30, ev.clientX - sr.left)); quiltFloor(); }
        showQItem(); paintQuiltSlot(); paint();
      };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    }
    /** Se lo sacaste durmiendo: se despierta (‼, todavía acostado), se queja y después se levanta. */
    async function quiltWake() {
      clearTimeout(quiltWake.t1); clearTimeout(quiltWake.t2);
      B.qWant = true; B.qResign = false;
      sickAbuse(1.5); bump('love', -3); bump('fun', -3);
      B.tucked = true; B.tuckedAt = performance.now(); clearTimeout(tuckT);   // despierto pero todavía acostado
      await flush(); await N().wake(true); moodC.v = null; paint();
      if (isDead()) return;
      mark.textContent = '‼️'; markLater(performance.now());
      if (DX.bunnySound) DX.bunnySound.sfx('shiver');
      quiltWake.t1 = setTimeout(() => {
        if (!B.qWant || isDead()) return;
        angry(2600); quiltSay(['¡ey! 😤', '¡mi mantita!', '¡hace frío! 😠', 'grrr…'][Math.floor(Math.random() * 4)]); markLater(performance.now());
      }, 1100);
      quiltWake.t2 = setTimeout(() => {
        if (!B.tucked || isDead()) return;
        B.tucked = false; paint(); B.x = bedX(); ensureLoop();   // se levanta (y va a buscarlo)
      }, 2400);
    }
    /** Tirado en el piso: él (si no está durmiendo) lo va a buscar. */
    function quiltFloor() { if (DX.bunnySound) DX.bunnySound.sfx('teddy'); ensureLoop(); }
    /** Lo volviste a poner en la cama. */
    function quiltBack() {
      if (DX.bunnySound) DX.bunnySound.sfx('teddy');
      if (N().get().sleeping) { paint(); return; }   // durmiendo con frío: ahora queda tapadito
      if (B.tucked && B.qWant) { B.qWant = false; sleepNow(); return; }   // todavía acostado: se vuelve a dormir
      if (B.qWant) { B.qBack = true; ensureLoop(); }   // ya se había levantado: vuelve a la cama
    }
    /** Lo guardaste en la bandeja: se queja… y se resigna (se acuesta sin acolchado). */
    function quiltGone() {
      if (!B.qWant || isDead()) return;
      clearTimeout(quiltGone.t);
      angry(3500); quiltSay(['¿¡mi mantita!? 😢', '¡devolvémela! 😠', 'noo… 😭'][Math.floor(Math.random() * 3)]); markLater(performance.now());
      quiltGone.t = setTimeout(() => {
        if (!B.qWant || Q.where !== 'tray' || isDead()) return;
        quiltSay('*suspiro* 😔'); B.qWant = false; B.qResign = true; B.tucked = false; paint(); ensureLoop();
      }, 3800);
    }
    async function sleepNow() {
      B.qBack = false; B.qResign = false; B.qWant = false; B.tucked = false; clearTimeout(tuckT);
      if (isDead()) return;
      stopMode(); await flush(); await N().sleep(false, T.inBed); moodC.v = null; paint();
    }
    /** Movimiento (desde el loop): ir a buscarlo, llevarlo a la cama, o resignarse. Devuelve la velocidad o null. */
    function quiltStep(now, dt, mul) {
      if (mode !== 'idle' || N().get().sleeping || isDead() || B.tucked || B.hide) return null;
      const near = (x, d = 10) => Math.abs(x - B.x) < d && B.jump <= 0;
      const walk = (x, v) => Math.sign(x - B.x) * Math.min(Math.abs(x - B.x) / dt, v * mul);
      if (Q.where === 'floor') {   // va a buscarlo
        B.state = 'want';
        if (near(Q.x, 14)) { Q.where = 'bun'; if (DX.bunnySound) DX.bunnySound.sfx('teddy'); B.qBack = true; return 0; }
        return walk(Q.x, 130);
      }
      if (Q.where === 'bun' || ((B.qBack || B.qResign) && (Q.where === 'bed' || Q.where === 'tray'))) {   // a la cama
        B.state = 'bed';
        if (near(bedX(), 8)) {
          const want = B.qWant || B.qResign || N().sleepy();
          if (Q.where === 'bun') { Q.where = 'bed'; saveQ(); }
          B.qBack = false;
          if (want) sleepNow(); else { B.qWant = false; B.qResign = false; }
          return 0;
        }
        return walk(bedX(), 95);
      }
      if (Q.where === 'held' && B.qWant) { B.state = 'want'; if (now > (B.qNag || 0)) { B.qNag = now + 3000; angry(1500); } return 0; }   // lo tenés vos: se queja
      return null;
    }
    // Agarrar el acolchado: de la cama (durmiendo), del piso o de sus patitas
    stage.addEventListener('pointerdown', e => {
      if (e.button !== 0 || toolOn || isDead() || Q.where !== 'bed' || !stage.classList.contains('inbed') || !onBun(e, 0.02)) return;   // en la cama: dormido o despierto
      e.preventDefault(); e.stopImmediatePropagation();
      if (N().get().sleeping) { dragQuilt(e); quiltWake(); }
      else { dragQuilt(e); B.qWant = true; angry(2500); quiltSay(['¡ey! ¡mi mantita! 😤', '¡hace frío! 🥶', '¡devolvémela! 😠'][Math.floor(Math.random() * 3)]); markLater(performance.now()); }
    }, true);
    qItem.addEventListener('pointerdown', e => {
      if (e.button !== 0 || toolOn) return;
      e.preventDefault(); e.stopPropagation();
      if (Q.where === 'bun') { B.qWant = true; angry(2500); quiltSay('¡ey! ¡es mío! 😤'); }
      dragQuilt(e);
    });
    // 🥵 Tirado por la fiebre: solo se deja patear (y patearlo enfermo es maltrato: le sube la fiebre)
    stage.addEventListener('pointerdown', e => {
      if (e.button !== 0 || toolOn || isDead() || !stage.classList.contains('collapsed') || !onBun(e, 0)) return;
      e.preventDefault(); e.stopImmediatePropagation();
      const br = bun.getBoundingClientRect(), dir = e.clientX < br.left + br.width / 2 ? 1 : -1;
      cancelAnimationFrame(raf); raf = 0;
      B.x = bunX() || B.x; Object.assign(B, { flung: true, vx: dir * rnd(380, 560), jv: rnd(200, 320), jump: 4, thrown: false, dropH: 0 });
      if (DX.bunnySound) DX.bunnySound.sfx('hit');
      bump('hurt', 4); bump('love', -2); sickAbuse(0.8);
      paint(); loop();
    }, true);
    function quiltSlotDown(e) { if (e.button !== 0 || Q.where !== 'tray') return; e.preventDefault(); dragQuilt(e); }
    paintQuiltSlot();

    /* 🛒 Tienda */
    async function buyNewpet() {
      const P2 = DX.bunnyPets;
      if (isDead()) {
        const choice = await new Promise(res => DX.ui.dialog({ title: 'Newpet', icon: '🐰', width: 440,
          body: h('div', h('p.dlg-msg', `${petName()} se murió. ¿Qué querés que sea el newpet?`),
            h('p.dlg-msg.small', `Si lo hacés tu BunnyBuddy nuevo, ${petName()} ya no vuelve (para revivirlo, probá con unos 🧪 químicos sospechosos en vez de esto).`)),
          actions: [{ label: 'Cancelar', value: null }, { label: 'Un amiguito más', value: 'friend' }, { label: 'Mi BunnyBuddy nuevo', kind: 'primary', value: 'main' }],
          onClose: v => res(v || null) }));
        if (!choice) return false;
        if (!await DX.coins.buy('newpet')) return false;
        if (choice === 'main') {
          await N().revive(); await S.setSetting('bunnyPet', { name: 'newpet' });
          stage.dxDead = false; for (const b of tray.querySelectorAll('.as-slot')) b.disabled = false;
          moodC.v = null; paint(); sparkle();
          DX.ui.toast('🐰 ¡Llegó tu BunnyBuddy nuevo! Se llama «newpet» (tocá su nombre para cambiarlo).', 'ok');
          return true;
        }
      } else if (!await DX.coins.buy('newpet')) return false;
      await P2.addFriend({ boxed: true, grow: 0 });   // 🍼 viene bebé: crece comiendo
      DX.ui.toast('📦 ¡Llegó una caja! Tocala para abrirla…', 'ok');
      return true;
    }
    function openShop() {
      const body = h('div.as-shop');
      const render = () => {
        const coins = DX.coins.count(), iv = INV(), full = DX.bunnyPets && DX.bunnyPets.friends().length >= DX.bunnyPets.MAX_PETS;
        body.replaceChildren(
          h('p.as-shop-coins', `Tenés 🪙 ${coins} ${coins === 1 ? 'moneda' : 'monedas'}`, h('small', ' · Ganás monedas terminando consignas (2), trabajos (6) y por cada hora de estudio (4).')),
          h('div.as-shop-grid', Object.entries(DX.coins.ITEMS).map(([k, it]) => {
            const owned = (k === 'mallet' || k === 'saw' || k === 'fence') && iv[k];
            const have = k === 'carrot' ? DX.carrots.count() : k === 'lolli' || k === 'potion' || k === 'pills' ? iv[k] || 0 : null;
            const why = owned ? 'Ya lo tenés' : k === 'newpet' && full ? 'Ya tenés muchas mascotas' : coins < it.price ? 'No te alcanza' : '';
            return h('div.as-shop-it',
              h('span.as-shop-ic', it.img && it.img() ? h('img', { src: it.img(), alt: '' }) : it.emoji), h('b', it.name), h('small', it.desc),
              have != null ? h('small.as-shop-have', `Tenés: ${have}`) : null,
              h('button.btn.sm.primary', { type: 'button', disabled: !!why, title: why, on: { click: async ev => {
                ev.currentTarget.disabled = true;
                const ok = k === 'newpet' ? await buyNewpet() : await DX.coins.buy(k);
                if (ok) { if (DX.bunnySound) DX.bunnySound.sfx('coin'); if (k !== 'newpet') DX.ui.toast(`${it.emoji} Compraste: ${it.name}.`, 'ok'); }
                render(); paint(); paintFeed();
              } } }, owned ? `Ya lo tenés · 🪙 ${it.price}` : `Comprar · 🪙 ${it.price}`));   // siempre dice el precio; si no alcanza, queda gris
          })));
      };
      render();
      DX.ui.dialog({ title: 'Tienda', icon: '🛒', width: 620, body, actions: [{ label: 'Cerrar', value: null }] });
    }

    /* 🐰 Las otras mascotas en el escenario */
    let pets = null;
    if (DX.bunnyPets) pets = DX.bunnyPets.stage({
      stage, bun, stageXY,
      visible: () => !el.hidden && el.isConnected && el.offsetParent !== null,
      mainX: () => bunX(),
      mainAlive: () => !isDead(),
      mainAwake: () => !N().get().sleeping,
      mainHeld: () => B.held,
      mainToy: () => (T.bun ? 'teddy' : mode === 'play' && P.carried ? 'ball' : null),
      cursorX: () => B.cursorX,
      canHit: () => !toolOn || tool.classList.contains('as-tool-mallet'),
      handBusy: () => toolOn || T.held || P.held || B.held,
      // 🎾🧸 juguetes para los otros pets
      ballPos: () => (mode === 'play' && !P.held && !ball.hidden ? { x: P.carried ? B.x : P.x, y: P.carried ? stage.clientHeight - 30 : P.y, carried: P.carried } : null),
      kickBall: dir => { if (mode !== 'play' || P.held) return; if (P.carried) { dropBall(0, 0); surprised(700); B.state = 'chase'; } P.vx = dir * rnd(380, 650); P.vy = -rnd(320, 520); ensureLoop(); },   // si la tenía BunnyBuddy, ¡se la sacan!
      teddyPos: () => (teddyLying() ? { x: T.x, y: T.y } : null),
      teddyHolder: () => T.pet || null,
      grabTeddyPet: id => { if (!teddyLying()) return false; T.pet = id; teddy.classList.add('hug'); teddy.classList.remove('drop'); return true; },
      placeTeddyAt: (x, y) => { if (!T.pet) return; T.x = x; T.y = y; placeTeddy(); },
      dropTeddyPet: x => { if (!T.pet) return; T.pet = null; teddy.classList.remove('hug'); T.x = x; dropTeddy(); T.fetchAt = performance.now() + rnd(4000, 9000); ensureLoop(); },
      overTray: ev => overTray(ev),
      // 📋 En qué estado está BunnyBuddy (para el panel 📊, igual que los pets)
      mainStates: () => {
        const now = performance.now(), out = [];
        if (isDead()) return out;
        if (B.hunt && B.hunt.until > now) out.push('😈 cazando');
        if (now < B.scared) out.push('😰 asustado');
        else if (fearNow(now)) out.push('😟 con miedo (no te tiene confianza)');
        if (weaponX() != null && Math.abs(weaponX() - B.x) < 300) out.push('😨 le tiene miedo al arma');
        if (B.mourn && B.mourn.until > now) out.push('😭 de luto');
        else if (now < B.sad) out.push('😢 triste');
        if (now < B.angry) out.push('😤 enojado');
        if (now < B.cry) out.push('😭 llorando');
        if (now < B.read) out.push('📖 leyendo');
        if (now < B.hug) out.push('🤗 abrazando');
        if (B.protect && B.protect.until > now) out.push('🛡 protegiendo a un amigo');
        if (B.hide) out.push('🙈 escondido');
        if (now < B.eatUntil) out.push('😋 comiendo');
        if (binkyOn()) out.push('🍼 con el binky');
        return out;
      },
      binkyBack: () => paintBinky(),
      lightsOff: () => !lightOn(),
      petHasLight: id => flashWhere() === `pet:${id}` && !FL.held && !FL.floor,      weaponX: () => weaponX(),
      mainCannibal: () => !!(S.setting('bunnyPet', null) || {}).cannibal,
      mainHasTeddy: () => T.bun && !T.inBed && !isDead(),
      teddyToMain: () => { if (isDead() || N().get().sleeping) return; const now = performance.now(); T.pet = null; T.bun = true; T.held = false; T.chase = 0; T.keepUntil = now + rnd(15000, 25000); B.hug = now + 2500; teddy.hidden = false; teddy.classList.remove('drop', 'held'); teddy.classList.add('hug'); bump('fun', 6); ensureLoop(); },
      teddyFromMain: id => { if (!T.bun || T.inBed) return; T.bun = false; B.hug = 0; T.pet = id; teddy.classList.add('hug'); },
      teddyPassPet: id => { if (!T.pet) return; T.pet = id; },
      sayMain: txt => { if (!isDead()) quiltSay(txt); },
      bedGhostW: () => bedW(),
      overMain: ev => onBun(ev, 0.05),
      overBed: ev => !!DX.bunnyBedImg && (!bed.hidden ? onBedArea(ev) : false),
      bedShown: () => !bed.hidden,
      bedX: () => bedX(),
      bedW: () => bed.offsetWidth || 200,
      bedLift: () => Math.round((bed.offsetHeight || 80) * 0.22),
      mainInBed: () => !isDead() && !!N().get().sleeping && stage.classList.contains('inbed'),
      begMain: x => { if (isDead() || N().get().sleeping) return; quiltSay(['¡Por favor, no le pegues! 😭', '¡Dejalo! ¡es mi bebé! 😭', '¡No lo mates, por favor! 🙏', '¡Ya pará! 😭'][Math.floor(Math.random() * 4)]); mark.textContent = '🙏'; markLater(performance.now()); if (x != null) { B.protect = { x, until: performance.now() + 5000, said: true }; ensureLoop(); } },
      angryMain: ms => { if (isDead() || N().get().sleeping) return; angry(ms); markLater(performance.now()); scheduleCalm(); },
      scaredMain: ms => { if (isDead() || N().get().sleeping) return; scared(ms); markLater(performance.now()); scheduleCalm(); },
      protectMain: x => { if (isDead() || N().get().sleeping || B.held) return; const now = performance.now(); if (B.protect && now < B.protect.until) { B.protect.x = x; return; } angry(3000); mark.textContent = '❗'; markLater(now); scheduleCalm(); if (x != null) { B.protect = { x, until: now + 5000 }; B.stroll = null; ensureLoop(); } },
      sadMain: () => { if (isDead()) return; B.sad = performance.now() + sadFor(); bump('fun', -10); ensureLoop(); },
      /** Su amigo murió y lo quería: va a la lápida, llora y queda de luto (no quiere jugar). */
      mournMain: x => {
        if (isDead() || N().get().sleeping) return;
        const now = performance.now(), ms = rnd(18000, 26000);
        B.mourn = { x, until: now + ms }; B.mournSad = now + sadFor(); B.sad = now + sadFor(); B.stroll = null;
        if (B.held) { B.held = false; B.flung = true; B.vx = 0; B.jv = 0; B.dropH = 0; B.thrown = false; stage.classList.remove('grabbing'); bun.classList.remove('held'); }
        cry(ms); bump('fun', -15); bump('hurt', 10); markLater(now); ensureLoop();
      },
      /** No lo quería tanto: te vio matarlo. Te tiene pánico: huye de tu cursor y tiembla. */
      traumaMain: ms => {
        if (isDead() || N().get().sleeping) return;
        scared(ms); bump('love', -8); bump('hurt', 6); B.obeyUntil = Math.max(B.obeyUntil || 0, performance.now() + 300000);
        markLater(performance.now()); scheduleCalm(); ensureLoop();
      },
      noticeMain: () => { if (isDead() || N().get().sleeping || B.held || mark.textContent) return; mark.textContent = Math.random() < 0.5 ? '❗' : '😳'; const sr = stage.getBoundingClientRect(), br = bun.getBoundingClientRect(); mark.style.left = `${br.left - sr.left + br.width * 0.2}px`; mark.style.top = `${br.top - sr.top + 4}px`; setTimeout(() => { if (mark.textContent === '❗' || mark.textContent === '😳') idleMark(); }, 1500); },
      unmournMain: () => { if (!B.mourn && !B.mournSad) return; B.mourn = null; B.mournSad = 0; B.sad = 0; bun.classList.remove('sad'); easeCry(800); bump('fun', 6); idleMark(); },
      obeyMain: ms => { B.obeyUntil = Math.max(B.obeyUntil || 0, performance.now() + ms); },
      releaseMain: () => { if (!B.held) return; B.held = false; B.flung = true; B.vx = 0; B.jv = 0; B.dropH = 0; B.thrown = false; stage.classList.remove('grabbing'); bun.classList.remove('held'); loop(); },
      bumpMain: (k, d) => { if (!isDead()) bump(k, d); },
      petMain: () => {},
      /** Lo muerde un pet caníbal. */
      hurtMain: (dmg, A) => {
        if (isDead()) return;
        if (B.held) api2.releaseMain();
        const br = bun.getBoundingClientRect();
        const p = stageXY({ clientX: br.left + br.width * rnd(0.3, 0.7), clientY: br.top + br.height * rnd(0.3, 0.6) });
        if (pets) { pets.bloodBurst(p.x, p.y, 7); pets.stain(p.x); } N().addBlood(5);
        if (DX.bunnySound) DX.bunnySound.sfx('hit');
        bun.classList.remove('hit'); void bun.offsetWidth; bun.classList.add('hit'); setTimeout(() => bun.classList.remove('hit'), 400);
        scared(2500); markLater(performance.now()); scheduleCalm(); bump('hurt', 6); bump('love', 0);
        return Promise.resolve(N().damage(dmg)).then(async died => {
          if (died) { if (A) await S.setSetting('bunnyPet', Object.assign({}, S.setting('bunnyPet', null) || {}, { killedBy: A.id })); onMainDied(); } else paint();
          return !!died;
        });
      },
      mainJailed: () => JAIL.id === 'main',
      corpseMenu: A => corpseMenu(A),
    });
    const api2 = { releaseMain: () => { if (!B.held) return; B.held = false; B.flung = true; B.vx = 0; B.jv = 0; B.dropH = 0; B.thrown = false; stage.classList.remove('grabbing'); bun.classList.remove('held'); loop(); } };

    /* ======================= 💀 EL CUERPO · 🍖 CARNE · 😈 CANÍBALES · 🚧 CORRALITO ======================= */
    /** 🩸 Lo cortaste (machete): salpica sangre y le queda el pelaje manchado hasta que lo bañes. */
    function bleedMain(ev, d) {
      if (isDead()) return;
      const p = stageXY(ev);
      if (pets) { pets.bloodBurst(p.x, p.y, 6); pets.stain(p.x); }
      N().addBlood(d);
    }
    /** Tocaste un cuerpo (A = amigo, o nada = BunnyBuddy): enterrarlo, botarlo o… carnearlo. */
    async function corpseMenu(A) {
      const id = A ? A.id : 'main', name = A ? A.f.name : petName();
      const x = A ? A.x : bunX();
      const choice = await new Promise(res => DX.ui.dialog({ title: name, icon: '💀', width: 460,
        body: h('div', h('p.dlg-msg', `${name} está tirado en el piso… y ya tiene una mosquita dando vueltas. ¿Qué hacés con el cuerpo?`),
          h('p.dlg-msg.small', '🪦 Enterrar: queda su lápida. · 🗑 Botar: desaparece para siempre. · 🍖 Carnear: …conseguís carne.')),
        actions: [{ label: 'Cancelar', value: null }, { label: '🍖 Carnear', value: 'meat' }, { label: '🗑 Botar el cuerpo', value: 'trash' }, { label: '🪦 Enterrar', kind: 'primary', value: 'bury' }],
        onClose: v => res(v || null) }));
      if (!choice) return;
      if (choice === 'bury') {
        if (A) await pets.bury(A); else await N().bury();
        if (DX.bunnySound) DX.bunnySound.sfx('teddy');
        DX.ui.toast(`🪦 Enterraste a ${name}. Descansa en paz.`, 'info');
      } else if (choice === 'trash') {
        if (A) await DX.bunnyPets.removeFriend(A.id); else await N().dispose();
        DX.ui.toast(`🗑 Botaste el cuerpo de ${name}.`, 'info');
      } else {
        // 👀 ¿Quién te está mirando justo ahora? No van a querer comer esa carne (salvo con muchísima hambre)
        const saw = pets ? pets.watchers(x) : [];
        if (!isDead() && !N().get().sleeping && id !== 'main') { const bx = bunX(); if (Math.abs(x - bx) > 4 && Math.sign(x - bx) === B.face) saw.push('main'); }
        const bonded = pets ? pets.bondedWith(id) : [];
        const killer = A ? A.f.killedBy || null : (S.setting('bunnyPet', null) || {}).killedBy || null;   // si lo mató un caníbal, su carne es "de él"
        await DX.coins.setInv(cur => ({ meat: (cur.meat || []).concat([{ src: id, name, bonded, killer }, { src: id, name, bonded, killer }]) }));
        for (const w of saw) {
          if (w === 'main') { await S.setSetting('bunnyPet', Object.assign({}, S.setting('bunnyPet', null) || {}, { sawBut: true })); scared(6000); mark.textContent = '😨'; markLater(performance.now()); scheduleCalm(); bump('love', -10); bump('hurt', 8); continue; }
          const W = pets.actorOf(w); if (!W) continue;
          await DX.bunnyPets.saveFriendPatch(w, { sawBut: true });
          pets.say(W, ['😨 …', '🤢', '¿¡qué hiciste!?'][Math.floor(Math.random() * 3)], 2500); pets.setMark(W, '😨', 3000);
        }
        if (A) await DX.bunnyPets.removeFriend(A.id); else await N().dispose();
        if (DX.bunnySound) DX.bunnySound.sfx('bonk');
        DX.ui.toast(`🍖 Carneaste a ${name}… conseguiste 2 porciones de carne.${saw.length ? ' Alguien te estaba mirando 😨' : ''}`, 'warn');
      }
      if (!A) await S.setSetting('bunnyPet', Object.assign({}, S.setting('bunnyPet', null) || {}, { killedBy: null }));
      moodC.v = null; paint(); if (pets) pets.sync();
    }
    // Tocar el cuerpo de BunnyBuddy
    stage.addEventListener('pointerdown', e => {
      if (e.button !== 0 || !isDead() || !N().get().corpse || !onBun(e, 0)) return;
      e.preventDefault(); e.stopImmediatePropagation();
      corpseMenu(null);
    }, true);

    /** 🍖 Darle carne a una mascota (target = 'main' o el amigo). */
    async function feedMeat(target) {
      const iv = INV(), list = iv.meat || [];
      if (!list.length) return;
      const item = list[0], isMain = target === 'main';
      if (isMain ? (isDead() || N().get().sleeping) : (target.f.dead || target.f.boxed)) return;
      const eater = isMain ? 'main' : target.id, name = isMain ? petName() : target.f.name;
      const sawBut = isMain ? !!(S.setting('bunnyPet', null) || {}).sawBut : !!target.f.sawBut;
      const food0 = isMain ? N().get().food : (target.f.food != null ? target.f.food : 70), hungry = food0 < 20;
      const cann = isMain ? !!(S.setting('bunnyPet', null) || {}).cannibal : !!target.f.cannibal;
      if (cann) {   // 😈 Un caníbal: come tranquilo la carne de desconocidos (o de su propia presa)… pero no la de alguien que quería
        const friendMeat = item.src !== eater && item.killer !== eater && (item.bonded || []).includes(eater);
        if (friendMeat && food0 >= 8) {
          if (isMain) { bun.classList.remove('refuse'); void bun.offsetWidth; bun.classList.add('refuse'); setTimeout(() => bun.classList.remove('refuse'), 900); mark.textContent = '😢'; markLater(performance.now()); scheduleCalm(); }
          else pets.say(target, '😢 ¡no! ¡era mi amigo!', 2200);
          DX.ui.toast(`😢 ${name} no quiere comer a ${item.name}… lo quería mucho (solo con MUCHÍSIMA hambre).`, 'info');
          return;
        }
        await DX.coins.setInv(cur => ({ meat: (cur.meat || []).slice(1) }));
        if (isMain) { bun.dxEat('meat'); bump('food', 35); bump('energy', 6); if (DX.bunnySound) DX.bunnySound.sfx('yum'); quiltSay(friendMeat ? '😢 …perdón…' : '😈 ñam…'); }
        else { pets.feedFriend(target, 'meat'); if (friendMeat) setTimeout(() => pets.say(target, '😢 …perdón…', 2200), 900); }
        return;
      }
      if (sawBut && !hungry) {   // te vio carnear: no quiere (salvo que tenga muchísima hambre)
        if (isMain) { bun.classList.remove('refuse'); void bun.offsetWidth; bun.classList.add('refuse'); setTimeout(() => bun.classList.remove('refuse'), 900); mark.textContent = '🤢'; markLater(performance.now()); scheduleCalm(); }
        else { pets.say(target, '🤢 ¡no!', 1800); }
        DX.ui.toast(`🤢 ${name} no quiere comer eso… te vio cómo lo conseguiste.`, 'info');
        return;
      }
      await DX.coins.setInv(cur => ({ meat: (cur.meat || []).slice(1) }));
      if (isMain) { bun.dxEat('meat'); bump('food', 35); bump('energy', 6); if (DX.bunnySound) DX.bunnySound.sfx('yum'); }
      else pets.feedFriend(target, 'meat');
      // 😈 Comer carne de alguien con quien no tenía vínculo… le puede gustar demasiado
      const noBond = item.src !== eater && !(item.bonded || []).includes(eater);
      if (noBond && Math.random() < 0.6) {
        if (isMain) await S.setSetting('bunnyPet', Object.assign({}, S.setting('bunnyPet', null) || {}, { cannibal: true }));
        else await DX.bunnyPets.saveFriendPatch(eater, { cannibal: true });
        setTimeout(() => DX.ui.toast(`😈 Parece que a ${name} le gustó… demasiado.`, 'warn'), 1500);
      } else if (!noBond && item.src !== eater) {
        if (isMain) { cry(4000); } else pets.say(target, '😢 …', 2500);
      }
    }
    function meatDrag(e) { dropDrag(e, '🍖', (who, fr) => feedMeat(who === 'main' ? 'main' : fr)); }

    /* 😈 BunnyBuddy caníbal: sale a cazar a quien no conoce */
    const huntIv = setInterval(() => {
      if (!el.isConnected) { clearInterval(huntIv); return; }
      if (el.hidden || !pets || isDead() || B.hunt || JAIL.id === 'main') return;
      if (!(S.setting('bunnyPet', null) || {}).cannibal) return;
      const v = N().get(); if (v.sleeping || mode !== 'idle' || B.held || B.flung || B.tucked || B.hide || v.food >= 40 || v.hp < 35 || Math.random() > 0.5) return;   // caza solo cuando tiene hambre
      const prey = pets.preyOf('main'); if (!prey) return;
      B.hunt = { id: prey, until: performance.now() + 20000, biteT: 0 };
      mark.textContent = '😈'; markLater(performance.now()); ensureLoop();
    }, 4000);
    function huntStep(now, dt, mul) {
      if (!B.hunt) return null;
      const A = pets && pets.actorOf(B.hunt.id);
      const nv = N().get();
      if (!A || A.f.dead || A.jailX != null || now > B.hunt.until || isDead() || nv.sleeping || mode !== 'idle' || nv.hp < 35 || nv.food >= 85) { B.hunt = null; return null; }   // con poca vida (o ya lleno) deja de atacar
      B.state = 'want';
      const dx = A.x - B.x, bw = bun.offsetWidth || 110;
      if (Math.abs(dx) < bw * 0.5 && B.jump <= 0) {
        if (now > B.hunt.biteT) { B.hunt.biteT = now + 2500; B.face = dx > 0 ? 1 : -1; Promise.resolve(pets.hurtFriend(A, 4, null, { ic: '🩸', blood: 10, by: 'main' })).then(d => { if (d) { B.hunt = null; bump('food', 100); quiltSay('😈 …ñam. Lleno.'); } }); bump('food', 4); N().addBlood(4); mark.textContent = '😈'; }   // muerde de a poco (tarda en matarlo)
        return 0;
      }
      return Math.sign(dx) * Math.min(Math.abs(dx) / dt, 200 * mul);
    }

    /* 🚧 Corralito: soltalo encima de una mascota y queda encerrada (no sale ni caza) hasta que la saques */
    const JAIL = { id: '', x: 0 };
    const fenceEl = h('div.as-fence', { hidden: true, title: 'Corralito (clic = sacarlo de ahí)' });
    fenceEl.innerHTML = '<svg viewBox="0 0 120 60" width="100%" height="100%" preserveAspectRatio="none" aria-hidden="true">' +
      '<rect x="0" y="22" width="120" height="6" rx="2" fill="#c98a4b" stroke="#7a4f24"/><rect x="0" y="42" width="120" height="6" rx="2" fill="#c98a4b" stroke="#7a4f24"/>' +
      [4, 24, 44, 64, 84, 104].map(x => `<path d="M${x} 58 V8 L${x + 6} 2 L${x + 12} 8 V58 Z" fill="#e0a868" stroke="#7a4f24" stroke-width="1.5"/>`).join('') + '</svg>';
    stage.append(fenceEl);
    const jailR = () => (bun.offsetHeight || 137) * 0.55;
    function paintFence() {
      const iv = INV();
      try { const nP = DX.bunnyPets ? DX.bunnyPets.friends().filter(f => !f.dead && !f.boxed).length : 0; petBedSlot.hidden = !nP || !DX.bunnyBedImg; petBedSlot.title = 'Cama para pets: arrastrala al cuarto (una para cada pet). Soltá un pet encima para acostarlo; dos en la misma cama… 💕'; } catch (e) { }
      fenceSlot.hidden = !iv.fence || !!JAIL.id; fenceSlot.title = 'Arrastrá el corralito hasta una mascota para encerrarla (así no lastima a nadie hasta que se hagan amigos)';
      fenceEl.hidden = !JAIL.id;
      if (!JAIL.id) return;
      const w = jailR() * 2 + (bun.offsetWidth || 110) * 0.9, hgt = (bun.offsetHeight || 137) * 0.42;
      Object.assign(fenceEl.style, { left: `${JAIL.x - w / 2}px`, width: `${w}px`, height: `${hgt}px` });
    }
    async function setJail(id, x) {
      JAIL.id = id; JAIL.x = x;
      if (pets) pets.setJail(id, x, jailR());
      if (id === 'main') B.hunt = null;
      await DX.coins.setInv({ jail: { id, f: x / (stage.clientWidth || 600) } });
      if (DX.bunnySound) DX.bunnySound.sfx('bonk');
      paintFence(); ensureLoop();
    }
    async function freeJail() {
      JAIL.id = ''; if (pets) pets.clearJail();
      await DX.coins.setInv({ jail: null });
      paintFence(); ensureLoop();
    }
    fenceEl.addEventListener('pointerdown', e => { if (e.button !== 0) return; e.preventDefault(); e.stopPropagation(); freeJail(); });
    function fenceDrag(e) {
      dropDrag(e, '🚧', (who, fr) => {
        if (who === 'main') { if (!isDead()) setJail('main', bunX()); }
        else if (fr && !fr.f.dead) setJail(fr.id, fr.x);
      });
    }
    {   // al abrir: el corralito sigue donde lo dejaste
      const j = INV().jail;
      if (j && j.id) setTimeout(() => { JAIL.id = j.id; JAIL.x = j.f * (stage.clientWidth || 600); if (pets) pets.setJail(j.id, JAIL.x, jailR()); paintFence(); }, 300);
    }
    new ResizeObserver(() => paintFence()).observe(stage);

    /* ======================= 💡 LUZ DEL CUARTO Y 🔦 LINTERNA =======================
       - Prendida mientras duerme: le cuesta más dormir. Apagada sin la cama puesta: es más probable que le dé miedo.
       - La linterna: se la das y la guarda; la prende solo cuando apagás la luz. Se la podés sacar de la mano:
         intenta torpemente agarrarla de nuevo; si la guardás en tu bandeja con la luz apagada, llora un rato. */
    const LIGHT_KEY = 'bunnyRoomLight';
    const lightOn = () => S.setting(LIGHT_KEY, true) !== false;
    const darkEl = h('div.as-dark', { 'aria-hidden': 'true' });
    const flashEl = h('div.as-flash', { hidden: true, title: 'La linterna: agarrala para sacársela' }, '🔦');
    const lightSw = h('button.as-lightsw', { type: 'button', on: { click: () => toggleLight() } }, h('span.as-lightsw-k'));
    const beamEl = h('div.as-beam', { 'aria-hidden': 'true' });
    stage.append(darkEl, beamEl, flashEl, lightSw);
    const FL = { held: false, floor: false, x: 0, y: 0, wantT: 0, cryAt: 0 };
    const flashWhere = () => INV().flash || '';   // '' (no hay) · 'tray' (la tenés vos) · 'bunny' (la tiene él)
    async function toggleLight() {
      if (flushT) { clearTimeout(flushT); await flush(); }
      await N().add('energy', 0);   // guarda lo que descansó hasta ahora con la luz como estaba
      const on = !lightOn();
      await S.setSetting(LIGHT_KEY, on);
      if (DX.bunnySound) DX.bunnySound.sfx('coin');
      paintLight();
      if (!on) darkFear(true);
    }
    /** ¿Tiene luz propia? (la linterna en la mano, prendida) */
    const hasLight = () => flashWhere() === 'bunny' && !FL.held && !FL.floor;
    /** A oscuras y sin linterna: le da miedo (más si no está la cama puesta). */
    function darkFear(first) {
      if (lightOn() || isDead() || N().get().sleeping || el.hidden || hasLight() || B.hide || B.tucked) return;
      const p = first ? (BED.placed ? 0.3 : 0.75) : (BED.placed ? 0.08 : 0.22);
      if (Math.random() >= p) return;
      scared(first ? 6000 : 3500); markLater(performance.now()); scheduleCalm();
      if (DX.bunnySound) DX.bunnySound.sfx('whimper');
      bump('fun', -2); bump('hurt', 1);
    }
    const darkIv = setInterval(() => { if (!el.isConnected) { clearInterval(darkIv); return; } darkFear(false); }, 4000);
    function paintLight() {
      const on = lightOn();
      stage.classList.toggle('lights-off', !on);
      lightSw.classList.toggle('off', !on);
      lightSw.title = on ? 'Apagar la luz del cuarto (con la luz prendida le cuesta más dormir)' : 'Prender la luz del cuarto';
      lightSw.setAttribute('aria-label', lightSw.title);
      const w = flashWhere();
      if (w.startsWith('pet:') && pets && pets.actorOf) { const PA = pets.actorOf(w.slice(4)); if (!PA || PA.f.dead || PA.f.boxed) { DX.coins.setInv({ flash: 'tray' }); } }   // el pet que la tenía ya no está: vuelve a tu bandeja
      flashSlot.hidden = w !== 'tray';
      flashSlot.title = 'Arrastrá la linterna hasta él: la guarda y la prende cuando apagás la luz';
      placeFlash();
    }
    /** Dónde se dibuja la linterna y hacia dónde alumbra */
    function placeFlash() {
      const w = flashWhere(), dark = !lightOn(), asleep = N().get().sleeping;
      const PA = w.startsWith('pet:') && pets && pets.actorOf ? pets.actorOf(w.slice(4)) : null;   // 🔦 la tiene un pet
      const petLit = !!(PA && dark && !PA.bed && !PA.f.dead && !PA.f.boxed);
      const show = FL.held || FL.floor || petLit || (!isDead() && w === 'bunny' && dark && !asleep);
      flashEl.hidden = !show;
      const lit = show && dark;
      stage.classList.toggle('flash-lit', lit);
      if (!show) return;
      if (petLit && !FL.held && !FL.floor) {
        const sr = stage.getBoundingClientRect(), br = PA.img.getBoundingClientRect(), face = PA.face || -1;
        FL.x = br.left - sr.left + br.width * (face < 0 ? 0.25 : 0.75); FL.y = br.top - sr.top + br.height * 0.5;
        flashEl.style.scale = face < 0 ? '1 1' : '-1 1';
      } else if (w === 'bunny' && !FL.held && !FL.floor) {
        const sr = stage.getBoundingClientRect(), br = bun.getBoundingClientRect(), face = B.face || -1;
        FL.x = br.left - sr.left + br.width * (face < 0 ? 0.25 : 0.75); FL.y = br.top - sr.top + br.height * 0.5;
        flashEl.style.scale = face < 0 ? '1 1' : '-1 1';
      }
      flashEl.style.left = `${FL.x}px`; flashEl.style.top = `${FL.y}px`;
      const dir = flashEl.style.scale === '-1 1' ? 1 : -1;
      // una sola luz: un haz que sale de la linterna y termina en un círculo de luz (en la misma dirección)
      const BL = 120;
      stage.style.setProperty('--lx', `${FL.x + dir * (BL + 25)}px`); stage.style.setProperty('--ly', `${FL.y + 8}px`);
      Object.assign(beamEl.style, { left: `${dir > 0 ? FL.x : FL.x - BL}px`, top: `${FL.y - 40}px`, width: `${BL}px`, height: '96px', scale: dir > 0 ? '1 1' : '-1 1' });
    }
    // Sigue a sus manitos cuadro a cuadro (y torpemente intenta recuperarla si se la sacaste)
    const flashIv = setInterval(() => {
      if (!el.isConnected) { clearInterval(flashIv); return; }
      if (el.hidden) return;
      placeFlash();
      const now = performance.now(), awake = !N().get().sleeping && !isDead();
      bun.classList.toggle('grabby', awake && !lightOn() && (FL.held || FL.floor) && flashWhere() === 'bunny');
      if (!awake || flashWhere() !== 'bunny') return;
      if (FL.floor && now - FL.floorAt > 1400) { FL.floor = false; sparkleAt(FL.x, FL.y); if (DX.bunnySound) DX.bunnySound.sfx('teddy'); return; }   // la levantó del piso
      if (FL.held) {
        const br = bun.getBoundingClientRect(), sr = stage.getBoundingClientRect();
        const cx = br.left - sr.left + br.width / 2, d = Math.hypot(FL.x - cx, FL.y - (br.top - sr.top + br.height * 0.5));
        B.face = FL.x > cx ? 1 : -1;
        if (now - (FL.markT || 0) > 1500) { FL.markT = now; mark.textContent = Math.random() < 0.5 ? '❗' : '🥺'; markLater(now); }
        if (d < br.width * 0.75) { FL.wantT += 50; if (FL.wantT > 650) { FL.held = false; FL.wantT = 0; flashEl.classList.remove('held'); sparkleAt(FL.x, FL.y); if (DX.bunnySound) DX.bunnySound.sfx('teddy'); } }   // ¡te la sacó!
        else FL.wantT = Math.max(0, FL.wantT - 25);
      }
    }, 50);
    /** Agarrar la linterna de sus manos */
    flashEl.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      e.preventDefault(); e.stopPropagation();
      FL.held = true; FL.floor = false; FL.wantT = 0; flashEl.classList.add('held');
      if (!lightOn() && !N().get().sleeping) { surprised(700); markLater(performance.now()); }
      const move = ev => { if (!FL.held) return; const p = stageXY(ev); FL.x = Math.max(10, Math.min(stage.clientWidth - 10, p.x)); FL.y = Math.max(10, Math.min(stage.clientHeight - 14, p.y)); };
      move(e);
      const up = async ev => {
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
        flashEl.classList.remove('held');
        if (!FL.held) return;   // te la volvió a sacar
        FL.held = false;
        if (ev.type === 'pointerup' && overTray(ev)) {   // a tu bandeja: ya no la puede agarrar
          await DX.coins.setInv({ flash: 'tray' }); paintLight();
          if (!lightOn() && !N().get().sleeping && !isDead()) { cry(10000); markLater(performance.now()); scheduleCalm(); bump('fun', -6); bump('love', -3); }
          return;
        }
        { const fr = ev.type === 'pointerup' && pets ? pets.friendAt(ev.clientX, ev.clientY) : null;   // 🔦 a un pet
          if (fr && !fr.f.dead) { await DX.coins.setInv({ flash: `pet:${fr.id}` }); sparkleAt(FL.x, FL.y); if (pets.lightTo) pets.lightTo(fr); paintLight(); return; } }
        if (ev.type === 'pointerup' && onBun(ev, 0.05)) { if (flashWhere() !== 'bunny') await DX.coins.setInv({ flash: 'bunny' }); sparkleAt(FL.x, FL.y); paintLight(); return; }   // se la devolviste (o se la diste a él)
        if (flashWhere().startsWith('pet:')) { paintLight(); return; }   // si era de un pet, vuelve a sus manos
        FL.floor = true; FL.floorAt = performance.now(); FL.y = stage.clientHeight - 24;   // cae al piso: va a buscarla
      };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    });
    /** 🔦 de tu bandeja: arrastrala hasta él para dársela */
    function flashSlotDown(e) {
      dropDrag(e, '🔦', async (who, fr) => {
        if (who === 'friend') { if (fr.f.dead) return; await DX.coins.setInv({ flash: `pet:${fr.id}` }); if (pets.lightTo) pets.lightTo(fr); paintLight(); return; }
        if (who !== 'main' || isDead()) return;
        await DX.coins.setInv({ flash: 'bunny' });
        if (DX.bunnySound) DX.bunnySound.sfx('teddy');
        easeScared(1500); easeCry(1500);
        const br = bun.getBoundingClientRect();
        for (let i = 0; i < 3; i++) setTimeout(() => stageHeart({ clientX: br.left + br.width * rnd(0.3, 0.7), clientY: br.top + br.height * 0.3 }), i * 180);
        bump('love', 2);
        DX.ui.toast(lightOn() ? '🔦 La guardó: la va a prender cuando apagues la luz.' : '🔦 ¡La prendió! Ya no tiene tanto miedo.', 'ok');
        paintLight();
      });
    }
    S.on(ch => { if (ch.has(`settings:${LIGHT_KEY}`) || ch.has('settings:bunnyShop')) paintLight(); });
    paintLight();

    /* ======================= 🍼 BINKY: sacárselo y ponérselo =======================
       Ponérselo: deja de llorar y se pone contento. Sacárselo, según cómo estaba:
       · feliz: no pasa nada · normal: se queja un par de segundos · enojado: se enoja más y te persigue
       · con miedo: llora y trata de sacártelo ~5 s; después se rinde (o se mete a llorar en la cama)
       · llorando: lo intenta agarrar ~5 s, después tiembla y se esconde en la cama a llorar ~15 s
         (si se lo devolvés y lo tratás bien, se le pasa mucho más rápido) */
    let bkGhost = null;
    function binkyOn() { return !!(W8 && W8.has('binky')); }
    function binkySrc() { return (W8 && W8.img && W8.img('binky')) || ''; }
    function paintBinky() {
      binkySlot.hidden = !W8 || !binkySrc() || binkyOn() || BK.held || !!BK.floor;
      binkySlot.title = 'Arrastrá el binky hasta él para ponérselo: deja de llorar y se pone contento';
    }
    function binkyMoodNow() {
      const now = performance.now();
      if (N().get().sleeping) return 'asleep';
      if (now < B.cry || bun.classList.contains('crying')) return 'crying';
      if (terrorNow(now) || now < B.scared || fearNow(now) || B.hide) return 'fear';
      if (now < B.angry) return 'angry';
      return mood().tier === 'happy' ? 'happy' : 'normal';
    }
    async function takeBinky(e) {
      const kind = binkyMoodNow(), now = performance.now();
      Object.assign(BK, { held: true, heldSince: now, kind, chase: 0 }); clearTimeout(BK.t);
      if (pet.on) { clearTimeout(pet.timer); petStop(); }
      bkGhost = h('img.as-binky-held', { src: binkySrc(), alt: '', draggable: 'false' }); document.body.append(bkGhost);
      const move = ev => {
        if (bkGhost) { bkGhost.style.left = `${ev.clientX}px`; bkGhost.style.top = `${ev.clientY}px`; }
        const p = stageXY(ev); BK.x = Math.max(10, Math.min(stage.clientWidth - 10, p.x)); BK.y = Math.max(10, Math.min(stage.clientHeight - 14, p.y));
      };
      move(e);
      const up = ev => {
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
        if (bkGhost) { bkGhost.remove(); bkGhost = null; }
        if (!BK.held) return;   // te lo sacó él
        BK.held = false;
        if (ev.type === 'pointerup' && onBun(ev, 0.05) && !isDead()) { giveBinky(false); return; }
        const wasChasing = BK.chase > performance.now(); BK.chase = 0;
        // Lo soltaste dentro de la habitación: queda tirado en el piso (y él va a buscarlo)
        if (binkyDropFloor(ev)) { clearTimeout(BK.t); return; }
        // Lo soltaste en la barra de inventario (o afuera): queda guardado en la bandeja
        if (BK.kind === 'crying' || BK.kind === 'fear') { clearTimeout(BK.t); if (wasChasing) binkyGiveUp(); }
        else if (BK.kind === 'angry') { angry(5000); markLater(performance.now()); scheduleCalm(); }
        paintBinky();
      };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
      await W8.set(W8.get().filter(x => x !== 'binky'));
      paintBinky();
      if (DX.bunnySound && kind !== 'happy' && kind !== 'asleep') DX.bunnySound.sfx(kind === 'crying' || kind === 'fear' ? 'cry' : 'angry');
      if (kind === 'asleep') {   // dormido: se lo sacás y llora dormido
        sickAbuse(1); if (flushT) { clearTimeout(flushT); await flush(); } await N().cry(); bump('love', -3); moodC.v = null; paint();
      } else if (kind === 'normal') {   // se queja un ratito y se le pasa
        angry(2000); markLater(now); scheduleCalm(); bump('fun', -1);
      } else if (kind === 'angry') {   // ¡más enojado! te persigue para que se lo devuelvas
        angry(9000); BK.chase = now + 20000; bump('fun', -3); bump('love', -1); stopReading(); ensureLoop();
      } else if (kind === 'fear' || kind === 'crying') {   // llora y trata de recuperarlo ~5 s
        if (B.hide) { cry(8000); B.binkyHideUntil = Math.max(B.binkyHideUntil || 0, now + 8000); }
        else {
          cry(7000); BK.chase = now + 5000; stopReading(); ensureLoop();
          BK.t = setTimeout(() => { if (BK.held) binkyGiveUp(); }, 5000);
        }
        bump('fun', -3); bump('hurt', 2);
      }
    }
    /** ¿Lo soltó dentro de la habitación (y no sobre la bandeja)? Queda tirado en el piso. */
    function binkyDropFloor(ev) {
      if (ev.type !== 'pointerup') return false;
      const tr = tray.getBoundingClientRect(), sr = stage.getBoundingClientRect();
      const inTray = ev.clientX >= tr.left && ev.clientX <= tr.right && ev.clientY >= tr.top && ev.clientY <= tr.bottom;
      const inStage = ev.clientX >= sr.left && ev.clientX <= sr.right && ev.clientY >= sr.top && ev.clientY <= sr.bottom;
      if (inTray || !inStage) return false;
      const x = Math.max(16, Math.min(stage.clientWidth - 16, ev.clientX - sr.left));
      const img = h('img.as-binky-floor', { src: binkySrc(), alt: 'Binky', title: 'Binky tirado en el piso (agarralo o arrastralo a la bandeja para guardarlo)', draggable: 'false' });
      img.style.left = `${x}px`;
      img.addEventListener('pointerdown', e2 => { if (e2.button !== 0 || toolOn) return; e2.preventDefault(); e2.stopPropagation(); liftFloorBinky(e2); });
      stage.append(img);
      BK.floor = { x, el: img };
      if (DX.bunnySound) DX.bunnySound.sfx('bonk');
      paintBinky(); ensureLoop();
      return true;
    }
    function clearFloorBinky() { if (BK.floor) { BK.floor.el.remove(); BK.floor = null; } }
    /** Él llegó hasta el binky del piso: lo agarra y se lo pone. */
    function pickFloorBinky() {
      if (!BK.floor || isDead() || N().get().sleeping) return;
      BK.x = BK.floor.x; BK.y = stage.clientHeight - 20;
      clearFloorBinky(); giveBinky(true);
    }
    /** Lo levantás vos del piso (sin que él reaccione): lo podés tirar en otro lado, dárselo o guardarlo. */
    function liftFloorBinky(e) {
      clearFloorBinky();
      Object.assign(BK, { held: true, heldSince: performance.now(), kind: 'happy', chase: 0 }); clearTimeout(BK.t);
      bkGhost = h('img.as-binky-held', { src: binkySrc(), alt: '', draggable: 'false' }); document.body.append(bkGhost);
      const move = ev => { if (bkGhost) { bkGhost.style.left = `${ev.clientX}px`; bkGhost.style.top = `${ev.clientY}px`; } };
      move(e);
      const up = ev => {
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
        if (bkGhost) { bkGhost.remove(); bkGhost = null; }
        if (!BK.held) return;
        BK.held = false;
        if (ev.type === 'pointerup' && onBun(ev, 0.05) && !isDead()) { giveBinky(false); return; }
        if (binkyDropFloor(ev)) return;
        paintBinky();
      };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
      paintBinky();
    }
    /** Se rinde: con miedo, se sienta a llorar (o se mete a llorar a la cama); llorando, tiembla y se esconde en la cama ~15 s. */
    function binkyGiveUp() {
      const now = performance.now(); BK.chase = 0;
      if (binkyOn() || isDead() || N().get().sleeping) return;
      const ms = BK.kind === 'crying' ? 15000 : 9000;
      if (BED.placed && !B.hide) { hideInBed(); B.binkyHideUntil = now + ms; cry(ms); }
      else { cry(ms); B.sad = now + ms; ensureLoop(); }
      markLater(now); scheduleCalm();
    }
    /** Ponerle el binky (o se lo sacó él de la mano): deja de llorar y se pone contento. */
    async function giveBinky(byHim) {
      const now = performance.now();
      clearTimeout(BK.t); BK.chase = 0; BK.held = false; clearFloorBinky();
      if (bkGhost) { bkGhost.remove(); bkGhost = null; }
      if (!binkyOn()) await W8.set(W8.get().concat('binky'));
      if (DX.bunnySound) DX.bunnySound.sfx('teddy');
      B.sad = 0; bun.classList.remove('sad'); easeCry(500); easeScared(1500); B.angry = Math.min(B.angry, now + 300);
      if (B.binkyHideUntil > now) B.binkyHideUntil = now + 2500;   // escondido en la cama: sale mucho antes
      const v = N().get();
      if (v.sleeping && (v.crying || v.restless)) { if (flushT) { clearTimeout(flushT); await flush(); } await N().calm(); }
      bump('fun', 8); bump('love', byHim ? 0.5 : 2); bump('hurt', -5);
      const br = bun.getBoundingClientRect();
      for (let i = 0; i < 4; i++) setTimeout(() => stageHeart({ clientX: br.left + br.width * rnd(0.3, 0.7), clientY: br.top + br.height * rnd(0.2, 0.45) }), i * 170);
      if (byHim) sparkleAt(BK.x, BK.y);
      moodC.v = null; paint(); paintBinky(); idleMark();
    }
    /** ¡Te lo sacó de la mano! */
    function binkyBack() { if (!BK.held) return; giveBinky(true); }
    // Agarrar el binky de su boca (antes que agarrarlo a él)
    stage.addEventListener('pointerdown', e => {
      if (e.button !== 0 || toolOn || isDead() || !e.target.classList || !e.target.classList.contains('dx-wear-binky')) return;
      e.preventDefault(); e.stopPropagation();
      takeBinky(e);
    }, true);
    /** 🍼 de la bandeja: arrastralo hasta él para ponérselo */
    function binkySlotDown(e) { dropDrag(e, binkySrc() ? h('img.as-ghost-img', { src: binkySrc(), alt: '' }) : '🍼', (who, fr) => { if (who === 'main' && !isDead()) giveBinky(false); else if (who === 'friend' && pets && pets.giveBinky && pets.giveBinky(fr)) { binkySlot.hidden = true; } }); }
    if (W8) S.on(ch => { if (ch.has('settings:bunnyOutfit')) paintBinky(); });
    paintBinky();

    el.dxDebug = () => ({ mode, B, P, T, BK, mood: mood(), pets });   // solo para diagnosticar (no se usa en la interfaz)

    return {
      el, bun,
      show() { el.hidden = false; paint(); paintFeed(); paintShopSlots(); openCare(true); if (pets) { pets.sync(); setTimeout(() => pets.kick(), 50); } },
      hide() { stopReading(); stopMode(); if (flushT) { clearTimeout(flushT); flush(); } el.hidden = true; openCare(false); },
    };
  };
})();
