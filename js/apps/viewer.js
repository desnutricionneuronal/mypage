/* Visor de archivos: abre el archivo guardado (mismo ID) en su propia ventana.
   PDF, imágenes, video, audio y texto se muestran dentro del escritorio;
   otros formatos se pueden descargar o abrir con el navegador. */
(function () {
  'use strict';
  const DX = window.DX, U = DX.util, h = U.h, S = DX.store, D = DX.data;

  DX.apps.register({
    id: 'viewer', title: 'Visor', icon: DX.appIcons.viewer, accent: '#69b7e6', hidden: true,
    size: { w: 820, h: 620 }, minSize: { w: 340, h: 240 },
    instanceKey: p => p.fileId,
    create(ctx) {
      const root = h('div.app.app-viewer');
      ctx.body.append(root);
      const ref = { kind: 'file', id: ctx.params.fileId };
      let page = Number(ctx.params.page) || 0;   // PDF: abrir directo en esa página
      let taskId = ctx.params.taskId || null;      // abierto desde un pendiente: ahí se puede dejar un 📌
      const bar = h('div.v-bar');
      const stage = h('div.v-stage');
      root.append(bar, stage);

      function renderBar() {
        const f = S.get('files', ref.id);
        U.clear(bar);
        if (!f) return;
        ctx.setTitle(f.name);
        const used = D.usages(ref).length;
        bar.append(
          h('span.v-ic', { html: D.iconFor(ref) }),
          h('div.v-info', h('b', f.name), h('small', `${U.kindLabel(D.kindOf(ref))} · ${U.fmtBytes(f.size)} · en «${D.folderName(f.folderId)}»${used ? ` · adjunto en ${U.plural(used, 'tarea', 'tareas')}` : ''}`)),
          h('span.grow'),
          h('button.btn.sm.blue', { type: 'button', on: { click: () => DX.files.showLocation(ref) } }, '📍 Ubicación'),
          h('button.btn.sm', { type: 'button', on: { click: async () => { const u = await D.blobURL(ref.id); if (u) window.open(u, '_blank', 'noopener'); } } }, '↗ Pestaña nueva'),
          h('button.btn.sm.yellow', { type: 'button', on: { click: async () => {
            const u = await D.blobURL(ref.id); if (!u) return;
            const a = h('a', { href: u, download: f.name }); document.body.append(a); a.click(); a.remove();
          } } }, '⬇ Descargar'));
      }
      async function renderStage() {
        const f = S.get('files', ref.id);
        U.clear(stage);
        if (!f) { stage.append(h('div.v-msg', 'Este archivo fue eliminado.')); return; }
        const url = await D.blobURL(ref.id);
        if (!url) { stage.append(h('div.v-msg', 'No se encontró el contenido del archivo en este dispositivo.')); return; }
        const kind = D.kindOf(ref);
        if (kind === 'image') stage.append(h('img.v-img', { src: url, alt: f.name }));
        else if (kind === 'pdf' && !nativeMode) await renderPdfReader(url);
        else if (kind === 'pdf') stage.append(h('iframe.v-frame', { src: page ? `${url}#page=${page}` : url, title: f.name }));
        else if (kind === 'video') stage.append(h('video.v-media', { src: url, controls: true }));
        else if (kind === 'audio') stage.append(h('div.v-msg', h('audio', { src: url, controls: true })));
        else if (kind === 'text' || /^text\//.test(f.mime)) {
          const blob = await S.getBlob(ref.id);
          stage.append(h('pre.v-text', (await blob.text()).slice(0, 2_000_000)));
        } else {
          stage.append(h('div.v-msg', h('div.v-big', { html: D.iconFor(ref) }), h('b', f.name),
            h('p', 'Este formato no se puede mostrar dentro del escritorio. Podés descargarlo o abrirlo en una pestaña nueva; si tu navegador lo admite, se verá allí.')));
        }
      }
      /* PDF con un lector propio (pdf.js): se ve igual que el PDF (hojas, letras, imágenes)
         pero el texto se puede seleccionar y ARRASTRAR — por ejemplo a «☑ Consignas» de un
         pendiente. El visor de Chrome no deja sacar texto arrastrando. «Visor de Chrome»
         vuelve al visor común (sirve para imprimir o anotar). */
      let nativeMode = false, pdfDoc = null, zoom = 1, pdfObs = null;
      async function renderPdfReader(url) {
        if (pdfObs) { pdfObs.disconnect(); pdfObs = null; }
        const wrap = h('div.v-pdf');
        const pages = h('div.v-pdf-pages');
        const pageInfo = h('span.v-pdf-n');
        let zoomBy = () => {};   // (lo arma el lector cuando termina de abrir el PDF)
        /* ✋ Manito: arrastrás la hoja para moverla (útil con el PDF agrandado). Se prende con el botón,
           o mientras mantenés apretada la barra espaciadora. Con la manito no se selecciona texto. */
        let handOn = false, spaceHeld = false;
        /* 📌 Pin: si abriste el PDF desde un pendiente, podés clavar un pin en una hoja (o en un título).
           Cada vez que abras este PDF desde ESE pendiente, se abre justo ahí. */
        const pinKey = taskId ? `${taskId}|${ref.id}` : null;
        const pinTask = () => (taskId && S.get('tasks', taskId)) || null;
        let pinNow;   // (lo último que elegiste, mientras se termina de guardar)
        const getPin = () => (pinNow !== undefined ? pinNow : (pinKey && (S.setting('pdfPins', {}) || {})[pinKey])) || null;
        const setPin = v => { pinNow = v || null; const all = { ...(S.setting('pdfPins', {}) || {}) }; if (v) all[pinKey] = v; else delete all[pinKey]; S.setSetting('pdfPins', all); };
        let pinMode = false, placePin = () => {}, goPin = () => {};
        const pinBtn = pinKey ? h('button.ibtn.sm.v-pin-btn', { type: 'button', title: `Clavar un 📌 en esta hoja: tocá el lugar (una página o un título). Al abrir el PDF desde «${(pinTask() || {}).title || 'este pendiente'}» se abre ahí.`,
          on: { click: () => { pinMode = !pinMode; paintPinMode(); } } }, '📌 Anclar') : null;
        const pinGo = pinKey ? h('button.ibtn.sm.v-pin-go', { type: 'button', title: 'Ir a tu 📌', hidden: !getPin(), on: { click: () => goPin(true) } }, '↪ Ir al pin') : null;
        function paintPinMode() { wrap.classList.toggle('v-pinning', pinMode); if (pinBtn) { pinBtn.classList.toggle('on', pinMode); pinBtn.textContent = pinMode ? '📌 Tocá la hoja…' : getPin() ? '📌 Mover pin' : '📌 Anclar'; } if (pinGo) pinGo.hidden = !getPin(); }
        const handBtn = h('button.ibtn.sm.v-hand-btn', { type: 'button', title: 'Manito: arrastrá la hoja para moverla (o mantené apretada la barra espaciadora, o arrastrá con el clic derecho apretado)', 'aria-pressed': 'false',
          on: { click: () => { handOn = !handOn; paintHand(); } } }, '✋');
        const paintHand = () => { const on = handOn || spaceHeld; wrap.classList.toggle('v-hand', on); handBtn.classList.toggle('on', handOn); handBtn.setAttribute('aria-pressed', String(handOn)); };
        /* Manito: con ✋ / barra espaciadora (botón izquierdo o rueda), o SIEMPRE arrastrando con el CLIC DERECHO apretado.
           Si con el clic derecho no movés, sale el menú de siempre. */
        let rightMoved = false;
        pages.addEventListener('contextmenu', e => { if (rightMoved) { e.preventDefault(); rightMoved = false; } });
        pages.addEventListener('pointerdown', e => {
          const right = e.button === 2;
          if (!right && (!(handOn || spaceHeld) || (e.button !== 0 && e.button !== 1))) return;
          if (!right) e.preventDefault();
          rightMoved = false;
          const sx = e.clientX, sy = e.clientY, l0 = pages.scrollLeft, t0 = pages.scrollTop;
          try { pages.setPointerCapture(e.pointerId); } catch (err) { /* sintético */ }
          if (!right) wrap.classList.add('v-hand-drag');
          const mv = ev => {
            if (right && !rightMoved) { if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return; rightMoved = true; wrap.classList.add('v-hand-drag'); }
            pages.scrollLeft = l0 - (ev.clientX - sx); pages.scrollTop = t0 - (ev.clientY - sy);
          };
          const up = () => { wrap.classList.remove('v-hand-drag'); pages.removeEventListener('pointermove', mv); pages.removeEventListener('pointerup', up); pages.removeEventListener('pointercancel', up); };
          pages.addEventListener('pointermove', mv); pages.addEventListener('pointerup', up); pages.addEventListener('pointercancel', up);
        });
        const typing = () => { const a = document.activeElement; return !!a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable); };
        const onKey = e => {
          if (!wrap.isConnected) { window.removeEventListener('keydown', onKey, true); window.removeEventListener('keyup', onKey, true); window.removeEventListener('blur', onBlur); return; }
          if (e.code !== 'Space' || typing() || !ctx.isActive()) return;
          e.preventDefault(); e.stopPropagation();   // (que no baje de página ni pause otra cosa)
          const down = e.type === 'keydown';
          if (down === spaceHeld) return;
          spaceHeld = down; paintHand();
        };
        const onBlur = () => { if (spaceHeld) { spaceHeld = false; paintHand(); } };
        window.addEventListener('keydown', onKey, true); window.addEventListener('keyup', onKey, true); window.addEventListener('blur', onBlur);
        const tools = h('div.v-pdf-tools',
          h('button.ibtn.sm', { type: 'button', title: 'Achicar', on: { click: () => zoomBy(1 / 1.15) } }, '−'),
          h('button.ibtn.sm', { type: 'button', title: 'Agrandar', on: { click: () => zoomBy(1.15) } }, '＋'),
          handBtn,
          pinBtn, pinGo,
          pageInfo,
          h('span.v-pdf-tip', '✋ Seleccioná texto y arrastralo a «☑ Consignas» de un pendiente'));
        wrap.append(tools, pages);
        stage.append(h('div.v-msg.v-loading', '⏳ Abriendo el PDF…'));
        try {
          const lib = await DX.assistant.pdfLib();
          if (!pdfDoc) { const blob = await S.getBlob(ref.id); pdfDoc = await lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise; }
          U.clear(stage); stage.append(wrap);
          const first = await pdfDoc.getPage(1), baseW = first.getViewport({ scale: 1 }).width;
          const scaleNow = () => Math.max(0.4, ((pages.clientWidth || 700) - 40) / baseW) * zoom;
          // Cada hoja se dibuja recién cuando aparece en pantalla (PDFs largos abren rápido)
          const slots = [];
          const sz = first.getViewport({ scale: scaleNow() });
          for (let n = 1; n <= pdfDoc.numPages; n++) {
            const slot = h('div.v-pg', { dataset: { n: String(n) }, style: { width: `${sz.width}px`, height: `${sz.height}px` } });
            slots.push(slot); pages.append(slot);
          }
          const drawn = new Map();
          async function draw(slot) {
            const n = Number(slot.dataset.n), sc = scaleNow();
            if (drawn.get(n) === sc) return; drawn.set(n, sc);
            const pg = await pdfDoc.getPage(n), vp = pg.getViewport({ scale: sc });
            const dpr = window.devicePixelRatio || 1;
            const canvas = h('canvas.v-pg-cv', { width: Math.floor(vp.width * dpr), height: Math.floor(vp.height * dpr), style: { width: `${vp.width}px`, height: `${vp.height}px` } });
            const layer = h('div.textLayer');
            layer.style.setProperty('--scale-factor', String(sc));
            slot.style.width = `${vp.width}px`; slot.style.height = `${vp.height}px`;
            U.clear(slot); slot.append(canvas, layer);
            await pg.render({ canvasContext: canvas.getContext('2d'), viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null }).promise;
            const tc = await pg.getTextContent();
            const task = lib.renderTextLayer({ textContentSource: tc, container: layer, viewport: vp, textDivs: [] });
            await (task.promise || task);
          }
          pdfObs = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) draw(e.target).catch(err => console.error('[Visor] hoja', err)); }, { root: pages, rootMargin: '600px 0px' });
          slots.forEach(s => pdfObs.observe(s));
          // Página actual en la barra
          const paintN = () => {
            const top = pages.scrollTop + pages.clientHeight * 0.3;
            const cur = slots.find(s => s.offsetTop + s.offsetHeight > top) || slots[slots.length - 1];
            pageInfo.textContent = `Página ${cur ? cur.dataset.n : 1} de ${pdfDoc.numPages}`;
          };
          pages.addEventListener('scroll', U.debounce(paintN, 80)); paintN();
          zoomBy = f => setZoom(zoom * f);
          function setZoom(z) {
            const keep = pages.scrollTop / (pages.scrollHeight || 1);
            zoom = Math.min(3, Math.max(0.5, z)); drawn.clear();
            const w = first.getViewport({ scale: scaleNow() });
            slots.forEach(s => { U.clear(s); s.style.width = `${w.width}px`; s.style.height = `${w.height}px`; });
            pages.scrollTop = keep * pages.scrollHeight;
            slots.forEach(s => { pdfObs.unobserve(s); pdfObs.observe(s); });
            placePin();
          }
          // Si cambia el ancho de la ventana, las hojas se acomodan
          let lastW = pages.clientWidth;
          new ResizeObserver(U.debounce(() => { if (Math.abs(pages.clientWidth - lastW) > 30) { lastW = pages.clientWidth; setZoom(zoom); } }, 200)).observe(pages);
          // 📌 el pin del pendiente
          const pinEl = h('button.v-pin', { type: 'button', hidden: true, on: { click: e => { e.stopPropagation(); const r = pinEl.getBoundingClientRect();
            DX.ui.menu(r.left, r.bottom, [
              { label: 'Mover el pin', icon: '📌', run: () => { pinMode = true; paintPinMode(); } },
              { label: 'Quitar el pin', icon: '🗑', danger: true, run: () => { setPin(null); placePin(); paintPinMode(); DX.ui.toast('Saqué el 📌.', 'info'); } }]); } } }, '📌');
          pages.append(pinEl);
          placePin = () => {
            const p = getPin(), sl = p && slots[p.page - 1];
            pinEl.hidden = !sl; if (!sl) return;
            const t = pinTask(); pinEl.title = `Tu pin${t ? ` de «${t.title}»` : ''} · página ${p.page} (tocalo para moverlo o quitarlo)`;
            Object.assign(pinEl.style, { left: `${sl.offsetLeft + p.x * sl.offsetWidth}px`, top: `${sl.offsetTop + p.y * sl.offsetHeight}px` });
          };
          goPin = smooth => {
            const p = getPin(), sl = p && slots[p.page - 1]; if (!sl) return false;
            pages.scrollTo({ top: sl.offsetTop + p.y * sl.offsetHeight - pages.clientHeight * 0.25, left: sl.offsetLeft + p.x * sl.offsetWidth - pages.clientWidth / 2, behavior: smooth ? 'smooth' : 'auto' });
            return true;
          };
          pages.addEventListener('click', e => {
            if (!pinMode) return;
            const sl = e.target.closest('.v-pg'); if (!sl) return;
            const r = sl.getBoundingClientRect();
            const x = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), y = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
            setPin({ page: Number(sl.dataset.n), x, y });
            pinMode = false; paintPinMode(); placePin();
            const t = pinTask();
            DX.ui.toast(`📌 Listo: cada vez que abras este PDF desde «${t ? t.title : 'el pendiente'}» se abre acá (página ${sl.dataset.n}).`, 'ok');
          }, true);
          placePin(); paintPinMode();
          if (!goPin(false) && page && slots[page - 1]) pages.scrollTop = slots[page - 1].offsetTop - 10;
        } catch (err) {
          console.error(err);
          nativeMode = true; U.clear(stage);
          stage.append(h('iframe.v-frame', { src: page ? `${url}#page=${page}` : url, title: S.get('files', ref.id).name }));
          DX.ui.toast(`No pude abrir el lector con texto arrastrable (${err.message}). Lo muestro con el visor de Chrome.`, 'info');
          renderBar();
        }
      }
      const baseRenderBar = renderBar;
      renderBar = function () {
        baseRenderBar();
        const f = S.get('files', ref.id);
        if (!f || D.kindOf(ref) !== 'pdf') return;
        const tg = h('button.btn.sm', { type: 'button', title: nativeMode ? 'Volver al lector donde podés arrastrar texto a Consignas' : 'Abrir con el visor de PDF de Chrome (para imprimir o anotar)',
          on: { click: () => { nativeMode = !nativeMode; renderBar(); renderStage(); } } }, nativeMode ? '✋ Lector con arrastre' : '🖨 Visor de Chrome');
        const anchor = bar.querySelector('.grow'); if (anchor) anchor.after(tg); else bar.append(tg);
      };      renderBar(); renderStage();
      const unsub = S.on(ch => { if (ch.has('files') || ch.has('tasks') || ch.has('folders')) { renderBar(); if (!S.has('files', ref.id)) renderStage(); } });
      return { onClose() { unsub(); if (pdfObs) pdfObs.disconnect(); if (pdfDoc) pdfDoc.destroy(); }, onMessage(p) { if (p && (p.taskId || null) !== taskId) { taskId = p.taskId || null; if (p.page) page = Number(p.page); renderStage(); return; } if (p && p.page && Number(p.page) !== page) { page = Number(p.page); renderStage(); } } };
    },
  });
})();
