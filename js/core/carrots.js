/* =====================================================================
   Monedas 🪙 y zanahorias 🥕.
   Avanzar con los pendientes ahora da MONEDAS (antes daba zanahorias):
   - Terminar una consigna (tildarla)        → 2 monedas
   - Terminar un trabajo completo            → 6 monedas
   - Cada hora de estudio (Pomodoro)         → 4 monedas
   Cada consigna y cada trabajo pagan UNA sola vez (destildar y volver a
   tildar no suma de nuevo). Con las monedas comprás en la 🛒 Tienda de
   Cuidados: zanahorias, paletitas, mazo, machete y «newpet».
   Se guarda en settings.carrots = { n (zanahorias), coins, fed, got: { clave: 1 } }
   y lo comprado (que no son zanahorias) en settings.bunnyShop.
   ===================================================================== */
(function () {
  'use strict';
  const DX = window.DX, S = DX.store;
  const KEY = 'carrots', SHOP = 'bunnyShop';
  const PAY = { item: 2, task: 6, hour: 4 };
  const read = () => Object.assign({ n: 0, coins: 0, fed: 0, got: {} }, S.setting(KEY, null) || {});
  let prev = null;   // foto de qué estaba terminado (para notar lo que se termina ahora)
  const listeners = new Set();
  const coinTxt = n => `${n} ${n === 1 ? 'moneda' : 'monedas'}`;

  function snapshot() {
    const m = new Map();
    for (const t of S.all('tasks')) {
      m.set(`t:${t.id}`, !!t.done);
      for (const l of t.lists || []) for (const it of l.items || []) m.set(`i:${t.id}:${it.id}`, !!it.done);
    }
    return m;
  }
  async function check() {
    const now = snapshot();
    const before = prev; prev = now;
    if (!before) return;
    // Solo la pestaña que está a la vista reparte (si hay dos abiertas no se duplica)
    if (document.visibilityState === 'hidden') return;
    const c = read();
    let items = 0, tasks = 0;
    const taskIds = new Set();   // trabajos donde se terminó algo (para que BunnyBuddy comente por materia)
    for (const [k, done] of now) {
      if (!done || before.get(k) || c.got[k]) continue;
      if (!before.has(k)) { c.got[k] = 1; continue; }   // algo nuevo que ya llegó terminado: no cuenta
      c.got[k] = 1;
      if (k.startsWith('t:')) tasks++; else items++;
      taskIds.add(k.split(':')[1]);
    }
    const won = items * PAY.item + tasks * PAY.task;
    if (!won) return;
    c.coins = (c.coins || 0) + won;
    await S.setSetting(KEY, c);
    const why = tasks && items ? `${tasks === 1 ? 'un trabajo terminado' : `${tasks} trabajos terminados`} y ${items === 1 ? '1 consigna' : `${items} consignas`}`
      : tasks ? (tasks === 1 ? '¡trabajo terminado!' : `¡${tasks} trabajos terminados!`) : (items === 1 ? 'consigna terminada' : `${items} consignas terminadas`);
    DX.ui.toast(`🪙 +${coinTxt(won)} (${why}). Tenés ${c.coins}.`, 'ok');
    listeners.forEach(fn => { try { fn({ won, items, tasks, total: c.coins, taskIds: [...taskIds] }); } catch (e) { console.error(e); } });
  }

  /* Estudio: monedas por cada hora de enfoque registrada en el Pomodoro.
     Cuenta desde que existe esta función (studyBase = minutos que ya había). */
  const studyMin = () => S.all('pomodoro').reduce((a, x) => a + (x && x.minutes || 0), 0);
  async function checkStudy() {
    const c = read(), total = studyMin();
    if (typeof c.studyBase !== 'number') { c.studyBase = total; c.studyHours = 0; await S.setSetting(KEY, c); return; }
    const hours = Math.floor(Math.max(0, total - c.studyBase) / 60), h = hours - (c.studyHours || 0);
    if (h <= 0) return;
    if (document.visibilityState === 'hidden') return;
    const won = h * PAY.hour;
    c.studyHours = hours; c.coins = (c.coins || 0) + won;
    await S.setSetting(KEY, c);
    DX.ui.toast(`🪙 +${coinTxt(won)} por ${h === 1 ? 'una hora' : `${h} horas`} de estudio. Tenés ${c.coins}.`, 'ok');
    listeners.forEach(fn => { try { fn({ won, items: 0, tasks: 0, study: won, total: c.coins }); } catch (e) { console.error(e); } });
  }

  DX.carrots = {
    init() { prev = snapshot(); checkStudy(); S.on(ch => { if (ch.has('tasks')) check(); if (ch.has('pomodoro')) checkStudy(); }); },
    count: () => read().n,
    fed: () => read().fed,
    /** Gasta una zanahoria (darle de comer a BunnyBuddy). Devuelve false si no hay. */
    async spend() {
      const c = read(); if (c.n <= 0) return false;
      c.n -= 1; c.fed = (c.fed || 0) + 1;
      await S.setSetting(KEY, c);
      return true;
    },
    /** fn({ won, items, tasks, total }) cuando se ganan monedas. */
    onWin(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };

  /* ---- 🛒 Tienda ---- */
  const ITEMS = {
    carrot: { price: 3, emoji: '🥕', name: 'Zanahorias', desc: '¡Las favoritas de todo pet!' },
    lolli: { price: 5, emoji: '🍭', name: 'Paletita', desc: '¡Mmmm! Nunca es mal momento para una cosita dulce.' },
    mallet: { price: 25, emoji: '🔨', name: 'Mazo', desc: '¡Perfecto para arreglar viejos muebles!' },
    saw: { price: 60, emoji: '🔪', img: () => DX.macheteImg || DX.sawImg, name: 'Machete', desc: 'Ideal para abrirse paso en la selva… Aunque aquí no hay ninguna selva. Ni plantas. Hmm.' },
    flash: { price: 15, emoji: '🔦', name: 'Linterna', desc: 'Siempre es bueno tener una de estas. ¿Quizás puedas hacer un fuerte de almohadas y contar historias bajo las sábanas con BunnyBuddy?' },
    pills: { price: 12, emoji: '💊', name: 'Pastillas', desc: 'Remedio para cuando un pet (o BunnyBuddy) se enferma: se le va el moquito y la fiebre. Una pastilla por paciente.' },
    potion: { price: 80, emoji: '🧪', name: 'Químicos sospechosos', desc: '¿¡Qué hace esto en una tienda de conveniencia?!' },
    fence: { price: 30, emoji: '🚧', name: 'Corralito', desc: 'Ideal para que los más chiquitos no se escapen… o para separar a alguien que se está portando muy, muy mal.' },
    newpet: { price: 20, emoji: '📦', name: 'Newpet', desc: 'Hace ruiditos… y se mueve sola. ¿Qué habrá adentro?' },
  };
  let invChain = Promise.resolve();
  const inv = () => Object.assign({ lolli: 0, potion: 0, pills: 0, mallet: false, saw: false, friends: [], rel: {} }, S.setting(SHOP, null) || {});
  DX.coins = {
    ITEMS,
    count: () => read().coins || 0,
    price: k => ITEMS[k] ? ITEMS[k].price : 0,
    async add(d) { const c = read(); c.coins = Math.max(0, (c.coins || 0) + d); await S.setSetting(KEY, c); return c.coins; },
    inv,
    /** Guarda cambios del inventario EN FILA (si no, dos guardados seguidos se pisan).
        patch puede ser un objeto o una función (inventario actual) → objeto. */
    setInv(patch) {
      const run = invChain.then(async () => { const cur = inv(); const v = Object.assign(cur, typeof patch === 'function' ? patch(inv()) : patch); await S.setSetting(SHOP, v); return v; });
      invChain = run.catch(() => {});
      return run;
    },
    /** Compra: descuenta monedas y entrega el producto. Devuelve false si no alcanza. */
    async buy(k) {
      const it = ITEMS[k], c = read(); if (!it || (c.coins || 0) < it.price) return false;
      if ((k === 'mallet' || k === 'saw' || k === 'flash' || k === 'fence') && inv()[k]) return false;   // ya lo tenés
      c.coins -= it.price;
      if (k === 'carrot') c.n += 1;
      await S.setSetting(KEY, c);
      if (k === 'lolli' || k === 'potion' || k === 'pills') await DX.coins.setInv(cur => ({ [k]: (cur[k] || 0) + 1 }));
      if (k === 'mallet' || k === 'saw' || k === 'fence') await DX.coins.setInv({ [k]: true });
      if (k === 'flash') await DX.coins.setInv({ flash: 'tray' });   // linterna: 'tray' (la tenés vos) · 'bunny' (la tiene él)
      return true;
    },
  };
})();
