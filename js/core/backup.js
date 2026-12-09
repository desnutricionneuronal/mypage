/* =====================================================================
   Copia de seguridad: exportar / importar TODO el escritorio.
   - Exportar: un archivo .json con carpetas, materias, archivos (con su
     contenido), enlaces, notas, etiquetas, pendientes, eventos y ajustes
     (incluye el texto de DictadoXD y el fondo de pantalla).
   - Importar: suma ese contenido a este dispositivo. Los elementos con el
     mismo ID se actualizan (no se duplican) y no se borra nada de lo que ya
     tengas. Así se puede pasar todo de una PC a otra.
   Es el paso previo a una sincronización automática entre dispositivos,
   que necesitará un servidor (ver README).
   ===================================================================== */
(function () {
  'use strict';
  const DX = window.DX, U = DX.util, h = U.h, S = DX.store;
  // My Spacebook: también se guardan los cuadernos, páginas y demás herramientas de estudio.
  const STORES = ['folders', 'files', 'notes', 'tags', 'tasks', 'events', 'settings'].concat(S.STUDY_STORES || []);
  /** Archivos binarios que usan las herramientas de estudio (imágenes de cuadernos, fuentes). */
  const studyBlobIds = () => {
    const ids = [];
    for (const p of S.all('pages') || []) {
      for (const it of p.items || []) if (it && (it.type === 'image' || it.type === 'media') && it.blob) ids.push(it.blob);
      if (p.bg && p.bg.image) ids.push(p.bg.image);
    }
    for (const nb of S.all('notebooks') || []) if (nb.cover) { if (nb.cover.image) ids.push(nb.cover.image); for (const s of nb.cover.stickers || []) if (s && s.img) ids.push(s.img); }
    for (const s of S.setting('nb.stickerLib', []) || []) if (s && s.id) ids.push(s.id);   // «Mis stickers»
    { const bn = S.setting('home.banner', null); if (bn && bn.id) ids.push(bn.id); }        // banner del Inicio
    for (const f of S.all('fonts') || []) for (const k of ['blob', 'fileBlob']) if (f && f[k]) ids.push(f[k]);
    return ids;
  };
  const FORMAT = 'DictadoXD-Escritorio/backup';

  const blobToDataURL = blob => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => reject(r.error); r.readAsDataURL(blob); });
  const dataURLToBlob = async url => (await fetch(url)).blob();
  const stamp = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}`; };

  async function exportAll() {
    const data = { format: FORMAT, version: 1, exportedAt: new Date().toISOString(), stores: {}, blobs: [] };
    for (const s of STORES) data.stores[s] = S.all(s);
    const ids = S.all('files').filter(f => f.type === 'file').map(f => f.id).concat(studyBlobIds(), 'wallpaper-custom').filter((x, i, a) => a.indexOf(x) === i);
    let missing = 0;
    for (const id of ids) {
      const b = await S.getBlob(id);
      if (!b) { if (id !== 'wallpaper-custom') missing++; continue; }
      data.blobs.push({ id, type: b.type || '', data: await blobToDataURL(b) });
    }
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: `Copia DictadoXD-Escritorio ${stamp()}.json` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    const n = Object.values(data.stores).reduce((x, arr) => x + arr.length, 0);
    DX.ui.toast(`💾 Copia descargada (${U.fmtBytes(blob.size)}): ${n} elementos y ${U.plural(data.blobs.length, 'archivo', 'archivos')}.${missing ? ` ${missing} sin contenido en este dispositivo.` : ''}`, 'ok');
    return { size: blob.size, items: n, blobs: data.blobs.length };
  }

  /** Suma una copia a este dispositivo (no borra nada). Devuelve un resumen. */
  async function importData(data) {
    if (!data || data.format !== FORMAT || !data.stores) throw new Error('Ese archivo no es una copia de seguridad de DictadoXD-Escritorio.');
    const put = [];
    let n = 0;
    for (const s of STORES) for (const rec of data.stores[s] || []) {
      if (!rec || typeof rec !== 'object' || rec[s === 'settings' ? 'key' : 'id'] == null) continue;
      put.push([s, rec]); n++;
    }
    for (const b of data.blobs || []) if (b && b.id && typeof b.data === 'string' && b.data.startsWith('data:')) put.push(['blobs', { id: b.id, blob: await dataURLToBlob(b.data) }]);
    await S.commit({ put });   // todo junto: o se guarda completo o no se guarda nada
    return { items: n, blobs: (data.blobs || []).length };
  }
  function importFromFile() {
    const input = h('input', { type: 'file', accept: '.json,application/json', hidden: true });
    input.addEventListener('change', async () => {
      const f = input.files[0]; input.remove(); if (!f) return;
      let data;
      try { data = JSON.parse(await f.text()); } catch (e) { DX.ui.toast('No se pudo leer ese archivo (no es una copia válida).', 'error'); return; }
      const when = data && data.exportedAt ? U.fmtDateTime(Date.parse(data.exportedAt)) : '';
      const ok = await DX.ui.confirm({ title: 'Importar copia de seguridad', icon: '💾', okLabel: 'Importar',
        message: `Se va a sumar el contenido de «${f.name}»${when ? ` (copia del ${when})` : ''} a este dispositivo. Lo que ya tenés no se borra; si un elemento existe en los dos, queda la versión de la copia.` });
      if (!ok) return;
      try {
        const r = await importData(data);
        DX.ui.toast(`✓ Importado: ${r.items} elementos y ${U.plural(r.blobs, 'archivo', 'archivos')}.`, 'ok');
        if (DX.wm.applyWallpaper) DX.wm.applyWallpaper();
        if (DX.wm.layoutIcons) DX.wm.layoutIcons();
      } catch (err) { console.error(err); DX.ui.toast(`No se pudo importar: ${err.message}`, 'error'); }
    });
    document.body.append(input); input.click();
  }
  function dialog() {
    DX.ui.dialog({ title: 'Copia de seguridad', icon: '💾', width: 500,
      body: h('div',
        h('p', 'Tus pendientes, notas, archivos, eventos y todo lo que cargás se guardan ', h('b', 'automáticamente en este navegador'), ' (aunque cierres la página o apagues la PC).'),
        h('p.small', 'Con una copia podés pasar todo a otra computadora o a otro navegador: «Exportar» acá, y «Importar» allá. También sirve de respaldo por si se borran los datos del navegador.'),
        h('div.row', { style: { marginTop: '10px' } },
          h('button.btn.primary', { type: 'button', on: { click: () => exportAll().catch(err => DX.ui.toast(`No se pudo exportar: ${err.message}`, 'error')) } }, '⬇ Exportar copia'),
          h('button.btn.blue', { type: 'button', on: { click: importFromFile } }, '⬆ Importar copia'))),
      actions: [{ label: 'Cerrar' }] });
  }
  DX.backup = { exportAll, importData, importFromFile, dialog };
})();
