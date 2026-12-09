/* =====================================================================
   Notas adhesivas en el escritorio.
   - Muestran la nota REAL (no una copia): si la nota cambia, la adhesiva también
   - Las casillas de las listas se tildan desde la adhesiva
   - Se mueven desde la barra de arriba y se agrandan desde la esquina
   - «×» solo la quita del escritorio: la nota no se borra
   Posiciones en settings.stickies = [{id, noteId, x, y, w, h}]
   ===================================================================== */
(function () {
  'use strict';
  const DX = window.DX, U = DX.util, h = U.h, S = DX.store;
  const D = () => DX.data;
  let layer = null, topLayer = null;
  const editing = new Map();   // ventana de Notas -> id de la nota que tiene abierta
  const isOnTop = s => s.onTop !== false;   // por defecto quedan encima de las ventanas
  const els = new Map();   // stickyId -> {el, body, title}

  const list = () => S.setting('stickies', []);
  const saveList = arr => S.setSetting('stickies', arr);
  const MIN_W = 150, MIN_H = 110;

  async function patch(id, p) {
    const arr = list(); const s = arr.find(x => x.id === id); if (!s) return;
    Object.assign(s, p); await saveList(arr);
  }
  async function remove(id) { await saveList(list().filter(x => x.id !== id)); }

  function clampPos(s) {
    const W = layer.clientWidth || innerWidth, H = layer.clientHeight || innerHeight;
    s.w = Math.max(MIN_W, Math.min(s.w || 220, W)); s.h = Math.max(MIN_H, Math.min(s.h || 240, H));
    s.x = Math.max(0, Math.min(s.x, W - 60)); s.y = Math.max(0, Math.min(s.y, H - 40));
    return s;
  }

  function build(s) {
    const title = h('b.sticky-t');
    const inner = h('div.sticky-in');   // el texto de la nota (se achica para que entre TODO)
    const body = h('div.sticky-body', inner);
    const pin = h('button.sticky-pin', { type: 'button', on: { click: e => { e.stopPropagation(); const cur = list().find(x => x.id === s.id); patch(s.id, { onTop: !(cur && isOnTop(cur)) }); } } });
    const bar = h('div.sticky-bar', title, pin,
      h('button.sticky-btn', { type: 'button', title: 'Abrir en Notas', on: { click: e => { e.stopPropagation(); DX.wm.open('notes', { noteId: s.noteId }); } } }, '↗'),
      h('button.sticky-btn', { type: 'button', title: 'Quitar del escritorio (la nota no se borra)', on: { click: e => { e.stopPropagation(); remove(s.id); } } }, '×'));
    const grip = h('div.sticky-rz', { title: 'Arrastrá para agrandar' });
    const el = h('div.sticky', { dataset: { id: s.id } }, bar, body, grip);
    // Mover desde la barra
    bar.addEventListener('pointerdown', e => {
      if (e.button !== 0 || e.target.closest('button')) return;
      e.preventDefault(); toFront(el);
      const sx = e.clientX, sy = e.clientY, ox = el.offsetLeft, oy = el.offsetTop;
      bar.setPointerCapture(e.pointerId);
      const move = ev => { el.style.left = `${Math.max(0, Math.min(ox + ev.clientX - sx, layer.clientWidth - 60))}px`; el.style.top = `${Math.max(0, Math.min(oy + ev.clientY - sy, layer.clientHeight - 40))}px`; };
      const up = () => { bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', up); bar.removeEventListener('lostpointercapture', up); patch(s.id, { x: el.offsetLeft, y: el.offsetTop }); };
      bar.addEventListener('pointermove', move); bar.addEventListener('pointerup', up); bar.addEventListener('lostpointercapture', up);
    });
    // Agrandar desde la esquina
    grip.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      e.preventDefault(); e.stopPropagation(); toFront(el);
      const sx = e.clientX, sy = e.clientY, ow = el.offsetWidth, oh = el.offsetHeight;
      grip.setPointerCapture(e.pointerId);
      const move = ev => { el.style.width = `${Math.max(MIN_W, ow + ev.clientX - sx)}px`; el.style.height = `${Math.max(MIN_H, oh + ev.clientY - sy)}px`; fitSticky(parts); };
      const up = () => { grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('lostpointercapture', up); patch(s.id, { w: el.offsetWidth, h: el.offsetHeight }); };
      grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('lostpointercapture', up);
    });
    el.addEventListener('pointerdown', () => toFront(el));
    // Casillas: se tildan acá y se guardan en la nota real
    body.addEventListener('click', async e => {
      const a = e.target.closest('a');
      if (a) { e.preventDefault(); DX.openURL ? DX.openURL(a.href) : window.open(a.href, '_blank', 'noopener'); return; }
      const li = DX.noteChecks && DX.noteChecks.hit(e);
      if (!li) return;
      DX.noteChecks.toggle(li);
      const n = S.get('notes', s.noteId); if (!n) return;
      await D().saveNote({ ...n, html: inner.innerHTML });
    });
    body.addEventListener('dblclick', e => { if (!e.target.closest('ul.chk > li')) DX.wm.open('notes', { noteId: s.noteId }); });
    // Se puede arrastrar a un pendiente o a una carpeta (es la misma nota)
    DX.dnd.source(title, () => [{ kind: 'note', id: s.noteId }]);
    const parts = { el, body, inner, bar, title, pin };
    return parts;
  }
  /* Nota más chica = TODO más chico (barra y texto), pero siempre se lee todo lo escrito:
     el texto se achica justo lo necesario para entrar entero (sin cortarse ni esconderse). */
  const BASE_W = 220, MIN_K = 0.22;
  function fitSticky(p) {
    if (!p || !p.el.isConnected) return;
    const bz = Math.max(0.62, Math.min(1, p.el.offsetWidth / BASE_W));
    p.bar.style.zoom = bz < 1 ? String(bz) : '';
    const inner = p.inner, box = p.body;
    inner.style.zoom = '';
    const cs = getComputedStyle(box), availH = box.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - 2;
    const fits = () => inner.getBoundingClientRect().height <= availH + 0.5;
    if (!availH || fits()) { p.el.classList.remove('fit-small'); return; }
    let lo = MIN_K, hi = 1;
    for (let i = 0; i < 8; i++) { const mid = (lo + hi) / 2; inner.style.zoom = String(mid); if (fits()) lo = mid; else hi = mid; }
    inner.style.zoom = String(lo);
    p.el.classList.add('fit-small');
  }
  let z = 1;
  function toFront(el) { el.style.zIndex = ++z; }

  function paint(s, parts) {
    const n = S.get('notes', s.noteId); if (!n) return;
    s = clampPos({ ...s });   // si la pantalla es más chica que donde se dejó, que siga a la vista
    parts.el.style.left = `${s.x}px`; parts.el.style.top = `${s.y}px`;
    parts.el.style.width = `${s.w}px`; parts.el.style.height = `${s.h}px`;
    parts.el.style.setProperty('--note-bg', n.color || '#fff3b8');
    const top = isOnTop(s), dest = top ? topLayer : layer;
    if (parts.el.parentNode !== dest) dest.append(parts.el);
    parts.pin.classList.toggle('on', top);
    parts.pin.textContent = top ? '📌 Encima' : '⬇ Al fondo';
    parts.pin.title = top ? 'Está encima de las ventanas. Click: mandarla al fondo (detrás de las ventanas)' : 'Está en el fondo, detrás de las ventanas. Click: ponerla encima de todo';
    parts.el.classList.toggle('is-editing', [...editing.values()].includes(s.noteId));
    parts.title.textContent = n.title || 'Nota sin título';
    parts.title.title = `${n.title || 'Nota sin título'} · arrastrala a un pendiente o a una carpeta`;
    if (parts.inner.innerHTML !== (n.html || '')) parts.inner.innerHTML = n.html || '';
    requestAnimationFrame(() => fitSticky(parts));
  }

  function render() {
    if (!layer) return;
    const arr = list().filter(s => S.has('notes', s.noteId));
    const ids = new Set(arr.map(s => s.id));
    for (const [id, p] of els) if (!ids.has(id)) { p.el.remove(); els.delete(id); }
    for (const s of arr) {
      let p = els.get(s.id);
      if (!p) { p = build(s); els.set(s.id, p); }
      paint(s, p);
    }
  }

  DX.stickies = {
    init() {
      layer = document.getElementById('sticky-layer');
      topLayer = document.getElementById('sticky-top-layer') || layer;
      render();
      // Notas borradas: su adhesiva desaparece también
      const orphan = list().filter(s => !S.has('notes', s.noteId));
      if (orphan.length) saveList(list().filter(s => S.has('notes', s.noteId))).catch(() => {});
      S.on(ch => { if (ch.has('settings:stickies') || ch.has('notes')) render(); });
      window.addEventListener('resize', U.debounce(() => {
        for (const s of list()) { const p = els.get(s.id); if (p) { const c = clampPos({ ...s }); p.el.style.left = `${c.x}px`; p.el.style.top = `${c.y}px`; } }
      }, 100));
    },
    /** Pega una nota en el escritorio (si ya está, la trae al frente). */
    async add(noteId, x, y) {
      if (!S.has('notes', noteId)) return;
      const existing = list().find(s => s.noteId === noteId);
      if (existing) {
        const p = els.get(existing.id); if (p) { toFront(p.el); p.el.classList.remove('flash'); void p.el.offsetWidth; p.el.classList.add('flash'); }
        if (x != null) await patch(existing.id, clampPos({ ...existing, x: x - 20, y: y - 14 }));
        DX.ui.toast('📌 Esa nota ya está en el escritorio.', 'info');
        return;
      }
      const r = layer.getBoundingClientRect();
      const n = list().length;
      const s = clampPos({ id: U.uid('stk'), noteId, x: x != null ? x - r.left - 20 : r.width - 260 - (n % 5) * 30, y: y != null ? y - r.top - 14 : 30 + (n % 5) * 30, w: 220, h: 250 });
      await saveList([...list(), s]);
      DX.ui.toast('📌 Nota pegada en el escritorio. «×» la quita sin borrarla.', 'ok');
    },
    remove,
    render,
    /** Notas avisa qué nota está editando cada ventana (null = ninguna): esa adhesiva se esconde. */
    setEditing(key, noteId) { if (noteId) editing.set(key, noteId); else editing.delete(key); render(); },
  };
})();
