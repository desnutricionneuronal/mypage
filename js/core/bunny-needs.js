/* =====================================================================
   Necesidades de BunnyBuddy (la mascota): limpieza, energía, diversión y hambre.
   Van bajando solas con el tiempo y las subís desde el apartado «Cuidados»
   de la app BunnyBuddy: bañándolo, llevándolo a dormir o jugando con la pelotita.
   - Limpieza: baja ~10 por hora.
   - Diversión: baja ~8 por hora.
   - Hambre (panza llena): baja ~6 por hora; cada zanahoria que le das suma 25.
   - Energía: baja ~24 por hora despierto; durmiendo se recupera (lleno en ~12 min)
     y se despierta solo cuando llega a 100.
   - Amistad: sube cuando le das de comer, jugás con él o lo acariciás; baja cuando le pegás
     (y muy despacito sola, ~1 por hora, si no le das bola).
   - Dolido (hurt, oculto): sube con los golpes y baja solo con el tiempo (~4 por minuto) y con
     comida, caricias, juego y el peluche. Junto con la amistad decide cómo se porta en Cuidados.
   - Con muy poca energía (< 20) anda lento y bosteza «z»; si llega a 0 se acuesta en el piso y se duerme.
   - Jugar lo ensucia. Cada tarea que terminás baja limpieza (5) y energía (6).
   - A veces le cuesta dormir (restless): se mueve, hace ruiditos y recupera energía más despacio;
     con el peluche se duerme tranquilo.
   - Suben la energía: dormir, comer (cada zanahoria +8) y un baño completo (+12).
   Se guarda en settings.bunnyNeeds = { clean, energy, fun, food, love, hurt, t, sleeping, floor }.
   ===================================================================== */
(function () {
  'use strict';
  const DX = window.DX, S = DX.store;
  const KEY = 'bunnyNeeds';
  const RATE = { clean: -10, fun: -8, energy: -24, food: -6, love: -1, hurt: -240 };   // por hora, despierto
  const SLEEP_GAIN = 100 / 12;                          // energía por minuto durmiendo
  const TASK = { clean: 5, energy: 6 };                 // lo que baja por cada tarea terminada
  const RESTLESS_P = 0.5;                               // sin el peluche, 50% de que le cueste dormir (duerme mal hasta que se lo das)
  const RESTLESS_GAIN = 0.4;                            // durmiendo mal recupera energía más despacio
  const JOLT_MS = 10 * 60000, JOLT_P = 0.85, JOLT_TEDDY_P = 0.3;   // si lo despertaste pegándole, volver a dormir le cuesta
  const CRY_GAIN = 0.15;                                // llorando (le sacaste el peluche) casi no descansa
  const clamp = x => Math.max(0, Math.min(100, x));
  const raw = () => Object.assign({ clean: 80, energy: 75, fun: 70, food: 65, love: 60, t: Date.now(), sleeping: false }, S.setting(KEY, null) || {});

  /* Mojado / enfermo / muerto:
     - wet: cuándo se mojó (0 = seco). Con el secador se seca; si no, se seca solo a los 30 s,
       pero con WET_SICK_P de chances de enfermarse (se quedó mojado mucho rato).
     - sick: desde cuándo está enfermo (0 = sano). Estornuda, tiene moquito y le baja la energía y
       la felicidad. Se cura solo después de SICK_HEAL_MS de buen trato (sickCare acumula ese tiempo).
     - sickBad: maltrato estando enfermo (golpes, sacarle la frazada o el peluche dormido, despertarlo,
       no dejarlo dormir, motosierra). Pasado SICK_DIE_AT, cada maltrato tiene chances de matarlo.
     - dead: se murió: aparece una lápida y no se puede hacer nada (salvo comprar «newpet»). */
  // Mojado: gotea enseguida, a los 8 s tiembla de frío, a los 40 s (sin secarlo) se enferma y al minuto se seca solo
  const WET_MS = 60000, WET_COLD_MS = 8000, WET_SICK_MS = 40000, WET_SICK_P = 0;
  const SICK_RATE = { energy: -40, fun: -35, love: -6 };   // por hora, además de lo normal
  const HP_RATE = { awake: 12, sleep: 40, sick: -8 };   // vida por hora
  const SICK_HEAL_MS = 4 * 60000, SICK_DIE_AT = 6, BAD_DECAY = 1 / 60000;   // sickBad baja 1 por minuto
  // 🌡 Fiebre (0–100): se ve desde FEVER_SHOW; desde FEVER_COLLAPSE se tira al piso y no camina; a 100 se muere
  const FEVER_SHOW = 25, FEVER_COLLAPSE = 75, FEVER_ABUSE = 12, FEVER_HOLD_MS = 3 * 60000;

  /** Valores actuales (aplica lo que bajó/subió desde la última vez que se guardó). */
  /* 🐰 Cuidados desactivado (settings.bunnyCareOn = false): sin necesidades. Siempre limpio, descansado,
     contento, despierto y sano; solo cuentan la comida y la amistad (acariciarlo y darle de comer). */
  const careOff = () => S.setting('bunnyCareOn', true) === false;
  function frozen(r) {
    return { clean: 100, energy: 100, fun: 100, food: clamp(r.food != null ? r.food : 65), love: clamp(r.love != null ? r.love : 60), hurt: 0, hp: 100,
      sleeping: false, floor: false, restless: false, crying: false, jolt: 0, wet: 0, sick: 0, sickCare: 0, sickBad: 0, badAt: 0,
      dead: 0, corpse: false, gone: false, blood: 0, fever: 0, feverHold: 0, coldN: 0, coldAt: 0, t: Date.now() };
  }
  function get() {
    const r = raw();
    if (careOff() && !r.dead) return frozen(r);
    if (r.dead) return Object.assign({}, r, { dead: r.dead, corpse: !!r.corpse, gone: !!r.gone, sleeping: false, wet: 0, t: Date.now() });   // congelado
    const hrs = Math.max(0, (Date.now() - r.t) / 3600000), sk = r.sick ? hrs : 0;
    return {
      clean: clamp(r.clean + RATE.clean * hrs),
      fun: clamp(r.fun + RATE.fun * hrs + SICK_RATE.fun * sk),
      food: clamp((r.food != null ? r.food : 65) + RATE.food * hrs),
      love: clamp((r.love != null ? r.love : 60) + RATE.love * hrs + SICK_RATE.love * sk),
      hurt: clamp((r.hurt || 0) + RATE.hurt * hrs),
      energy: clamp(r.sleeping ? r.energy + SLEEP_GAIN * (r.restless ? (r.crying ? CRY_GAIN : RESTLESS_GAIN) : 1) * (r.sick ? 0.5 : 1) * (S.setting('bunnyRoomLight', true) !== false ? 0.75 : 1) * hrs * 60 : r.energy + RATE.energy * hrs + SICK_RATE.energy * sk),
      sleeping: !!r.sleeping, floor: !!(r.sleeping && r.floor), restless: !!(r.sleeping && r.restless), crying: !!(r.sleeping && r.restless && r.crying), jolt: r.jolt || 0,
      // ❤️ Vida: los golpes la bajan; se recupera sola (más rápido durmiendo). Enfermo, en cambio, baja de a poco.
      hp: clamp((r.hp != null ? r.hp : 100) + (r.sick ? HP_RATE.sick : r.sleeping ? HP_RATE.sleep : HP_RATE.awake) * hrs),
      wet: r.wet || 0, sick: r.sick || 0, sickCare: r.sickCare || 0,
      sickBad: Math.max(0, (r.sickBad || 0) - (Date.now() - r.t) * BAD_DECAY), badAt: r.badAt || 0, dead: 0, corpse: false, gone: false,
      blood: r.blood || 0,   // 🩸 manchas de sangre (se van bañándolo)
      fever: r.sick ? (r.fever || 0) : 0, feverHold: r.feverHold || 0, coldN: r.coldN || 0, coldAt: r.coldAt || 0,
      t: Date.now(),
    };
  }
  // Sin Cuidados se guarda sobre lo que había (así, si lo volvés a activar, sigue como estaba)
  async function save(patch) {
    if (careOff() && !raw().dead) { const keep = { food: patch.food, love: patch.love }; Object.keys(keep).forEach(k => keep[k] === undefined && delete keep[k]); const v = Object.assign(raw(), keep, { t: Date.now() }); await S.setSetting(KEY, v); return frozen(v); }
    const v = Object.assign(get(), patch); await S.setSetting(KEY, v); return v;
  }

  DX.bunnyNeeds = {
    get,
    /** Suma (o resta) a una necesidad: add('clean', 10). */
    add: (k, d) => save({ [k]: clamp(get()[k] + d) }),
    /** Terminaste una tarea: te acompañó, así que se cansa y se ensucia un poco. */
    didTask() { const v = get(); return save({ clean: clamp(v.clean - TASK.clean), energy: clamp(v.energy - TASK.energy) }); },
    sleepy: () => get().energy < 50,
    /** Dormir: en la cama, o en el piso (floor) si se quedó sin energía. */
    sleep(floor, calm) {
      const jolted = Date.now() - (get().jolt || 0) < JOLT_MS;   // lo despertaste de un golpe hace poco
      // 💡 Con la luz del cuarto prendida le cuesta más dormir
      const lit = S.setting('bunnyRoomLight', true) !== false;
      const p = Math.min(1, (calm ? (jolted ? JOLT_TEDDY_P : 0) : (jolted ? JOLT_P : RESTLESS_P)) + (lit ? 0.35 : 0));
      return save({ sleeping: true, floor: !!floor, restless: Math.random() < p, crying: false, jolt: 0 });
    },
    /** Le diste el peluche: se duerme tranquilo. */
    calm: () => save({ restless: false, crying: false }),
    /** Le sacaste el peluche mientras dormía: llora y le cuesta mucho dormir. */
    cry: () => save({ restless: true, crying: true }),
    /** Despertarlo (hit = de un golpe: después le cuesta volver a dormirse). */
    wake: hit => save({ sleeping: false, floor: false, restless: false, crying: false, ...(hit ? { jolt: Date.now() } : {}) }),
    /** Si se quedó sin energía, se acuesta en el piso y se duerme. Devuelve true si se durmió. */
    async exhaust() { const v = get(); if (v.sleeping || v.energy > 0) return false; await save({ sleeping: true, floor: true, energy: 0, restless: Math.random() < RESTLESS_P, crying: false }); return true; },
    /* ---- Mojado / enfermo / muerto ---- */
    isDead: () => { try { return !!raw().dead; } catch (e) { return false; } },   // (antes de que carguen los datos: no)
    /** Lo mojaste (ducha): queda mojado hasta que lo secás o pasan 30 s. */
    setWet() { const v = get(); if (v.dead) return v; return save({ wet: v.wet || Date.now() }); },
    /** Secarlo con el secador: sin riesgo de enfermarse. */
    dry() { return save({ wet: 0 }); },
    /** Se secó solo (o lo sacaste del todo seco): con chances de enfermarse. Devuelve true si se enfermó. */
    async airDry() {
      const v = get(); if (!v.wet) return false;
      const sick = !v.sick && Math.random() < WET_SICK_P;
      await save({ wet: 0, ...(sick ? { sick: Date.now(), sickCare: 0, sickBad: 0 } : {}) });
      return sick;
    },
    /** Maltrato (w = cuánto). Si está enfermo y ya lo maltrataste mucho, puede morirse. Devuelve true si se murió. */
    async abuse(w = 1) {
      const v = get(); if (!v.sick || v.dead) return false;
      const bad = v.sickBad + w;
      const die = bad >= SICK_DIE_AT && Math.random() < Math.min(0.6, (bad - SICK_DIE_AT + 1) * 0.12);
      const fever = Math.min(100, (v.fever || 0) + FEVER_ABUSE * w);   // 🌡 maltratarlo enfermo le sube la fiebre (y no le baja por un rato)
      if (die || fever >= 100) { await save({ dead: Date.now(), corpse: true, sleeping: false, wet: 0, sickBad: bad, fever }); return true; }
      await save({ sickBad: bad, badAt: Date.now(), sickCare: Math.max(0, v.sickCare - 20000 * w), fever, feverHold: Date.now() + FEVER_HOLD_MS });
      return false;
    },
    /** Le sacás vida (golpes, mazo, motosierra). Enfermo duele el doble y cuenta como maltrato.
        Si la vida llega a 0, se muere. Devuelve true si se murió. */
    async damage(d) {
      const v = get(); if (v.dead) return false;
      const hp = clamp(v.hp - d * (v.sick ? 2 : 1));
      if (hp <= 0) { await save({ hp: 0, dead: Date.now(), corpse: true, sleeping: false, wet: 0 }); return true; }
      await save({ hp });
      if (v.sick) return DX.bunnyNeeds.abuse(Math.min(2, d / 6));
      return false;
    },
    /** BunnyBuddy nuevo (newpet que reemplaza al que se murió): empieza de cero. */
    revive: () => S.setSetting(KEY, { clean: 90, energy: 90, fun: 80, food: 80, love: 50, hurt: 0, hp: 100, t: Date.now(), sleeping: false }),
    /** 🧪 Poción: revive al MISMO BunnyBuddy (con lo que tenía, pero sano y con vida). */
    async potion() {
      const r = raw(); if (!r.dead) return false;
      if (r.gone) return false;   // no hay cuerpo: no se puede revivir
      await S.setSetting(KEY, Object.assign({}, r, { dead: 0, corpse: false, gone: false, fever: 0, feverHold: 0, hp: 70, sick: 0, sickBad: 0, sickCare: 0, wet: 0, sleeping: false, hurt: 0, energy: Math.max(40, r.energy || 0), t: Date.now() }));
      return true;
    },
    /** 💊 Remedio: si está enfermo, se cura (se le va la fiebre y el moquito). Devuelve true si estaba enfermo. */
    async medicine() {
      const v = get(); if (v.dead || !v.sick) return false;
      await save({ sick: 0, sickCare: 0, sickBad: 0, fever: 0, feverHold: 0, hp: clamp((v.hp != null ? v.hp : 100) + 10) });
      return true;
    },
    WET_MS, WET_COLD_MS, WET_SICK_MS, FEVER_SHOW, FEVER_COLLAPSE,
    /** 🩸 Se manchó de sangre (motosierra, mordidas…). Se va con un baño. */
    addBlood(d) { const v = get(); if (v.dead) return v; return save({ blood: clamp((v.blood || 0) + d) }); },
    clearBlood() { return save({ blood: 0 }); },
    /** 🪦 Enterrar el cuerpo (queda la lápida). */
    bury() { const r = raw(); if (!r.dead) return false; return S.setSetting(KEY, Object.assign({}, r, { corpse: false })); },
    /** 🗑 Ya no hay cuerpo (lo botaste o lo carneaste): no queda ni lápida. */
    dispose() { const r = raw(); if (!r.dead) return false; return S.setSetting(KEY, Object.assign({}, r, { corpse: false, gone: true })); },
    /** 🥶 Durmió sin acolchado: le cuesta dormir y, si pasa seguido, se puede enfermar. Devuelve true si se enfermó. */
    async coldNight() {
      const v = get(); if (v.dead) return false;
      const n = (Date.now() - (v.coldAt || 0) > 3600000 ? 0 : v.coldN || 0) + 1;
      const sick = !v.sick && Math.random() < Math.min(0.6, (n - 1) * 0.15);
      await save({ coldN: n, coldAt: Date.now(), restless: true, ...(sick ? { sick: Date.now(), sickCare: 0, sickBad: 0, fever: 0 } : {}) });
      return sick;
    },
    /** Cada segundo mientras está mojado: si pasó mucho tiempo sin secarlo se enferma; al minuto se seca solo. */
    async wetTick() {
      const v = get(); if (!v.wet || v.dead) return;
      const t = Date.now() - v.wet;
      if (t >= WET_MS) { await save({ wet: 0 }); return; }
      if (t >= WET_SICK_MS && !v.sick) await save({ sick: Date.now(), sickCare: 0, sickBad: 0 });
    },
    /** Apagar/prender Cuidados. Al apagar se guarda cómo estaba; al prender sigue desde ahí (sin descontar el tiempo apagado). */
    async freeze(off) {
      if (off) { await save({}); return; }
      const r = raw(); await S.setSetting(KEY, Object.assign({}, r, { t: Date.now() }));
    },
    init() {
      if (!S.setting(KEY, null)) save({});
      // Se despierta solo cuando ya descansó del todo; si llega a 0 de energía, se duerme en el piso
      setInterval(() => {
        const v = get(); if (v.dead || careOff()) return;
        if (v.wet && Date.now() - v.wet >= WET_SICK_MS && !DX.bunnyHealth) { DX.bunnyNeeds.wetTick(); return; }
        if (v.sick) {
          // Buen trato = no lo maltrataste en el último medio minuto (durmiendo tranquilo cuenta doble)
          const good = Date.now() - (v.badAt || 0) > 30000, step = good ? (v.sleeping && !v.restless ? 30000 : 15000) : 0;
          // No dejarlo dormir estando enfermo y sin energía también es maltrato
          if (!v.sleeping && v.energy < 8 && Math.random() < 0.5) { DX.bunnyNeeds.abuse(0.5); return; }
          // 🌡 Fiebre: si no lo cuidás (en la cama, tapadito y durmiendo tranquilo) le sube; maltratado, sigue subiendo sola
          {
            const quilt = S.setting('bunnyQuilt', 'bed') !== 'tray';
            const care = v.sleeping && !v.floor && !v.restless && quilt, held = Date.now() < (v.feverHold || 0);
            let f = v.fever || 0;
            if (f >= FEVER_COLLAPSE && !care) f += 2;                 // tirado en el piso: empeora solo
            else if (held) f += 1;                                     // lo maltrataste: la fiebre sigue un rato
            else if (care) f -= 6;
            else if (Date.now() - v.sick > 90000) f = Math.min(60, f + 2.5);   // sin cuidarlo: fiebre (sin cuidados no pasa de 60)
            f = Math.max(0, f);
            if (f >= 100) { save({ dead: Date.now(), corpse: true, sleeping: false, wet: 0, fever: 100 }); return; }
            if (f !== (v.fever || 0)) { v.fever = f; DX.bunnyNeeds._fever = f; }
          }
          if (v.sickCare + step >= SICK_HEAL_MS && (v.fever || 0) < FEVER_SHOW) { save({ sick: 0, sickCare: 0, sickBad: 0, fever: 0, feverHold: 0 }); return; }
          if (!step) { save({ fever: v.fever || 0 }); return; }
          if (step) {
            const p = { sickCare: v.sickCare + step, fever: v.fever || 0 };
            if (v.sleeping && v.energy >= 100) Object.assign(p, { sleeping: false, floor: false, restless: false, crying: false, energy: 100 });
            else if (!v.sleeping && v.energy <= 0) Object.assign(p, { sleeping: true, floor: true, energy: 0, restless: false, crying: false });
            save(p); return;
          }
        }
        if (v.sleeping && v.energy >= 100) save({ sleeping: false, floor: false, restless: false, crying: false, energy: 100 }); else DX.bunnyNeeds.exhaust();
      }, 15000);
    },
  };
})();
