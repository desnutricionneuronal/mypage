/* Arranque del escritorio: primero la base de datos, después la interfaz.
   Si el almacenamiento no está disponible se avisa claramente
   (nunca se simula que los datos se guardan). */
(async function boot() {
  'use strict';
  const DX = window.DX;
  try {
    await DX.store.init();
  } catch (err) {
    console.error(err);
    const msg = document.createElement('div');
    msg.className = 'boot-error';
    msg.innerHTML = '<b>No se pudo abrir el almacenamiento local (IndexedDB).</b><br>' +
      'Sin él no es posible guardar archivos, tareas ni notas. Probá abrir el escritorio en Chrome, Edge o Firefox ' +
      'y que no esté en modo incógnito con el almacenamiento bloqueado.<br><small>' + DX.util.esc(err.message || err) + '</small>';
    document.body.appendChild(msg);
    return;
  }
  DX.dnd.init();
  DX.wm.init();
  DX.stickies.init();
  if (DX.widgets) DX.widgets.init();   // widgets del escritorio: tareas pendientes, materias aprobadas
  if (DX.carrots) DX.carrots.init();   // zanahorias por consignas y trabajos terminados
  if (DX.bunnyNeeds) DX.bunnyNeeds.init();   // limpieza, energía y diversión de BunnyBuddy
  if (DX.taskAlerts) setTimeout(() => DX.taskAlerts(), 900);   // aviso: entregas con menos de 4 días
  document.documentElement.classList.add('dx-ready');
})();
