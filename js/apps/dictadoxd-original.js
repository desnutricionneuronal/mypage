/* =====================================================================
   DictadoXD — aplicación ORIGINAL integrada en el escritorio.
   Los bloques de abajo son los <script> originales, copiados sin cambios.
   Se ejecutan UNA sola vez, dentro del shadow root de la ventana:
   - `document` es un intermediario que busca los elementos dentro de la
     aplicación (getElementById / querySelector) y delega todo lo demás
     en el document real (createElement, head, scripts…).
   - Los atajos de teclado originales solo actúan cuando la ventana de
     DictadoXD es la ventana activa, y ven el elemento real que tiene el foco.
   ===================================================================== */
window.DX = window.DX || {};
DX.mountDictadoXD = function mountDictadoXD(dxRoot, dxHost) {
  if (dxRoot.__dxMounted) return;
  dxRoot.__dxMounted = true;
  const realDocument = window.document;
  const wrapKeyHandler = fn => function (e) {
    if (!dxHost.isActive()) return;
    const real = e.composedPath ? e.composedPath()[0] : e.target;
    const ev = new Proxy(e, { get(t, p) {
      if (p === 'target') return real;
      const v = Reflect.get(t, p, t);
      return typeof v === 'function' ? v.bind(t) : v;
    } });
    return fn.call(this, ev);
  };
  // eslint-disable-next-line no-shadow
  const document = new Proxy(realDocument, { get(target, prop) {
    if (prop === 'getElementById') return id => dxRoot.getElementById(id);
    if (prop === 'querySelector') return sel => dxRoot.querySelector(sel);
    if (prop === 'querySelectorAll') return sel => dxRoot.querySelectorAll(sel);
    if (prop === 'addEventListener') return (type, fn, opts) =>
      realDocument.addEventListener(type, type === 'keydown' ? wrapKeyHandler(fn) : fn, opts);
    const v = Reflect.get(target, prop, target);
    return typeof v === 'function' ? v.bind(target) : v;
  } });
  /* ----- <script > original #1 ----- */
  try {

(() => {
  const $ = id => document.getElementById(id);
  const textEl=$('sourceText'), voiceEl=$('voiceSelect'), rateEl=$('rate'), gapEl=$('gap');
  let voices=[], words=[], tokenMeta=[], wordSpans=[], index=0, playing=false, paused=false, timer=null, utterance=null, runToken=0;
  let waitingNext=false;
  let boundaryPending=false;
  let navigationQueue=[];
  let navigationBurst=false;
  let appliedSettings={language:'es',voice:'',rate:1,gap:.6};

  // Cada palabra y cada signo son un paso independiente. Usar escapes Unicode
  // reales (\p{L}/\p{N}) evita que el lector reconozca solo unas pocas letras.
  const TOKEN_RE = /[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*|…|\.{3}|[^\s]/gu;
  function tokenize(text){
    const matches=[...text.matchAll(TOKEN_RE)];
    tokenMeta=matches.map((m,i)=>({
      token:m[0],
      kind:/^[\p{L}\p{N}]/u.test(m[0])?'word':'punct',
      after:text.slice(m.index+m[0].length,i+1<matches.length?matches[i+1].index:text.length)
    }));
    return tokenMeta.map(item=>item.token);
  }
  function renderFullText(){
    const container=$('fullText');
    container.replaceChildren();
    wordSpans=[];
    if(!words.length){
      container.textContent='Pegá un texto para verlo acá.';
      return;
    }
    // Crear un span por token, no por bloque separado por espacios, para que
    // el resaltado y los clics coincidan exactamente con el índice del narrador.
    let cursor=0;
    for(const match of textEl.value.matchAll(TOKEN_RE)){
      if(match.index>cursor) container.appendChild(document.createTextNode(textEl.value.slice(cursor,match.index)));
      const span=document.createElement('span');
      span.className='word-token';
      span.textContent=match[0];
      span.dataset.wordIndex=String(wordSpans.length);
      container.appendChild(span);
      wordSpans.push(span);
      cursor=match.index+match[0].length;
    }
    if(cursor<textEl.value.length) container.appendChild(document.createTextNode(textEl.value.slice(cursor)));
  }
  function stats(){
    words=tokenize(textEl.value);
    $('textStats').textContent=`${tokenMeta.filter(item=>item.kind==='word').length.toLocaleString('es-AR')} palabras · ${textEl.value.length.toLocaleString('es-AR')} caracteres`;
    renderFullText();
    if(!playing){index=Math.min(index,words.length); update();}
  }
  const languageNames={es:'español',en:'inglés',pt:'portugués',fr:'francés',it:'italiano',de:'alemán',ja:'japonés',zh:'chino',ru:'ruso',other:'otro idioma'};
  let detectedLanguage='es';

  function detectLanguage(text){
    const sample=text.toLowerCase();
    if(!sample.trim()) return 'es';
    const scores={es:0,en:0,pt:0,fr:0,it:0,de:0};
    const patterns={
      es:[/\b(el|la|los|las|de|que|y|en|un|una|por|para|con|del|es|está|son|como)\b/g,/[¿¡ñáéíóúü]/g],
      en:[/\b(the|and|is|are|you|that|this|of|to|in|for|with|was|were|have|it)\b/g],
      pt:[/\b(não|uma|umas|uns|que|com|para|por|você|vocês|está|são|mais|como)\b/g,/[ãõç]/g],
      fr:[/\b(le|la|les|des|une|et|est|que|dans|pour|avec|vous|nous|pas|sur)\b/g,/[àâçéèêëîïôùûüÿœ]/g],
      it:[/\b(il|lo|gli|della|una|che|con|per|sono|come|non|questo|questa)\b/g,/[ìò]/g],
      de:[/\b(der|die|das|und|ist|nicht|mit|ein|eine|für|ich|sie|auf|werden)\b/g,/[äöüß]/g]
    };
    for(const [lang, regs] of Object.entries(patterns)){
      for(const re of regs){const matches=sample.match(re);if(matches)scores[lang]+=matches.length;}
    }
    const ranked=Object.entries(scores).sort((a,b)=>b[1]-a[1]);
    return ranked[0][1] ? ranked[0][0] : 'es';
  }

  function selectedLanguage(){
    const chosen=$('languageSelect').value;
    return chosen==='auto'?detectedLanguage:chosen;
  }
  function activeLanguage(){ return appliedSettings.language; }

  function normalizeVoiceLanguage(tag){
    return String(tag||'').trim().replace(/_/g,'-').toLowerCase();
  }

  function refreshVoiceOptions(){
    const lang=selectedLanguage();
    const matchesLanguage=(voice,target)=>{
      const tag=normalizeVoiceLanguage(voice.lang);
      if(target==='other') return false;
      // Match language subtags such as es-ES, es-MX, es-419 and es_US.
      return tag===target || tag.startsWith(target+'-');
    };
    const matching=voices.map((v,i)=>({v,i})).filter(({v})=>matchesLanguage(v,lang));
    const previous=voiceEl.value;
    voiceEl.innerHTML='';

    if(!voices.length){
      voiceEl.add(new Option('Esperando voces del dispositivo…',''));
      $('voiceHelp').textContent='El navegador todavía no informó sus voces. Se actualizará automáticamente.';
      return;
    }

    if(!matching.length){
      voiceEl.add(new Option(`No hay voces de ${languageNames[lang]||'ese idioma'}`,''));
      // [Escritorio] Indicaciones concretas: la voz la instala Windows, no la página.
      $('voiceHelp').textContent=`No hay voces de ${languageNames[lang]||lang} instaladas en este dispositivo (solo: ${[...new Set(voices.map(v=>v.lang))].join(', ')}). `+
        `Para agregar una: Configuración de Windows › Hora e idioma › Voz › «Agregar voces» › elegí ${languageNames[lang]||lang} (por ejemplo España o México) y después recargá esta página. `+
        `También podés abrir el escritorio en Chrome o Edge, que traen voces en línea (Google / Microsoft Natural). No se mezclan voces de otros idiomas para evitar una pronunciación incorrecta.`;
      return;
    }

    // Keep the selected voice when possible; otherwise prefer the system default.
    matching.sort((a,b)=>{
      const aDefault=a.v.default?0:1, bDefault=b.v.default?0:1;
      return aDefault-bDefault || a.v.name.localeCompare(b.v.name);
    });
    matching.forEach(({v,i})=>{
      const label=`${v.name} (${v.lang})${v.default?' · predeterminada':''}`;
      voiceEl.add(new Option(label,String(i)));
    });
    if(previous && matching.some(item=>String(item.i)===previous)){
      voiceEl.value=previous;
    }else{
      const preferred=matching.find(({v})=>v.default)||matching[0];
      voiceEl.value=String(preferred.i);
    }
    $('voiceHelp').textContent=`${matching.length} voz/ voces de ${languageNames[lang]||lang} disponibles. Se incluyen todas las variantes regionales.`;
  }

  function updateLanguage(){
    const lang=selectedLanguage();
    $('languageHelp').textContent=$('languageSelect').value==='auto'
      ? `Detectado: ${languageNames[detectedLanguage]||'español'}${textEl.value.trim()?' · podés cambiarlo manualmente.':' · pegá un texto para detectarlo.'}`
      : `Seleccionaste ${languageNames[lang]||'otro idioma'}.`;
    refreshVoiceOptions();
  }

  function loadVoices(){
    if(!('speechSynthesis' in window)){
      voiceEl.innerHTML='<option>Este navegador no admite lectura en voz alta</option>';
      $('play').disabled=true;return;
    }
    voices=speechSynthesis.getVoices();
    voices.sort((a,b)=>a.lang.localeCompare(b.lang)||a.name.localeCompare(b.name));
    updateLanguage();
  }
  function formatRemainingTime(seconds){
    const total=Math.max(0,Math.ceil(Number.isFinite(seconds)?seconds:0));
    const hours=Math.floor(total/3600);
    const minutes=Math.floor((total%3600)/60);
    const secs=total%60;
    if(window.remainingTimeWords){
      const parts=[];
      if(hours) parts.push(`${hours} h`);
      if(minutes || hours) parts.push(`${minutes} min`);
      if(secs || (!hours && !minutes)) parts.push(`${secs} seg`);
      return parts.join(' ');
    }
    return [hours,minutes,secs].map(n=>String(n).padStart(2,'0')).join(':');
  }
  function estimateRemainingSeconds(){
    // Estimación orientativa: sí incluye la velocidad y las pausas configuradas,
    // pero nunca cuenta pausas manuales del usuario.
    const rate=Math.max(.1,Number(appliedSettings.rate)||1);
    const baseGap=(rate>=2)?0:Math.max(0,Number(appliedSettings.gap)||0)*1000;
    let seconds=0;
    for(let i=index;i<words.length;i++){
      const token=words[i];
      const spoken=speechFor(i);
      if(spoken){
        const syllables=estimateSyllables(spoken);
        seconds+=(Math.max(1,syllables)*0.22)/rate;
      }
      const writing=writingPauseMs(i,baseGap,rate);   // [Escritorio] pausas para escribir
      if(writing!=null){ seconds+=writing/1000; continue; }
      if(/^[.!?…]+$/u.test(token)) seconds+=.30;
      else if(/^[,;:،؛]$/u.test(token)) seconds+=.12;
      if(i<words.length-1 && /[\p{L}\p{N}]/u.test(token)){
        seconds+=naturalWordGap(token,baseGap)/1000;
      }
    }
    return seconds;
  }
  // Puente para el reloj externo: mantiene el cálculo dentro del lector.
  window.__dictadoEstimateRemainingSeconds=estimateRemainingSeconds;
  window.__dictadoFormatRemainingTime=formatRemainingTime;
  function update(){
    const total=words.length;
    $('position').textContent=`Paso ${total?Math.min(index+1,total):0} de ${total.toLocaleString('es-AR')}`;
    const pct=total?(index/total)*100:0;
    $('progress').style.width=`${pct}%`;
    const mobileFill=$('mobileProgressFill');
    if(mobileFill) mobileFill.style.width=`${pct}%`;
    $('percent').textContent=`${Math.round(pct)} %`;
    $('remaining').textContent=total?`Tiempo restante · ${formatRemainingTime(estimateRemainingSeconds())}`:'Tiempo restante · 00:00:00';
    $('prev').disabled=!total||index<=0;
    $('next').disabled=!total||index>=total;
    $('restart').disabled=!total;
    $('play').disabled=!total;
    $('play').textContent=playing?(paused?'▶ Reanudar':'Ⅱ Pausar'):'▶ Reproducir';

    wordSpans.forEach((span,i)=>{
      const active=playing && i===index;
      span.classList.toggle('active',active);
      if(active){
        // Restart the little bounce when a new word becomes active.
        span.style.animation='none';
        void span.offsetWidth;
        span.style.animation='';
      }
    });
  }
  function setStatus(s){$('status').textContent=s;}
  function clearWait(){if(timer!==null){clearTimeout(timer);timer=null;}}
  /* [Escritorio] Chrome: si se corta la voz (cancel) y enseguida se larga otra palabra, a veces la nueva
     sale cortada, pisada o muda. Por eso cada corte se anota y la palabra siguiente espera un instante. */
  let lastCancelAt=0, navTimer=null;
  const SPEAK_AFTER_CANCEL_MS=120;
  function cancelSpeech(){
    if(!('speechSynthesis'in window))return;
    if(speechSynthesis.speaking||speechSynthesis.pending) lastCancelAt=performance.now();
    speechSynthesis.cancel();
  }
  function speakSafely(u){
    const wait=Math.max(0,SPEAK_AFTER_CANCEL_MS-(performance.now()-lastCancelAt));
    if(!wait){speechSynthesis.speak(u);return;}
    setTimeout(()=>{ if(utterance===u) speechSynthesis.speak(u); },wait);
  }
  function stopSpeech(){
    clearWait();
    if(navTimer!==null){clearTimeout(navTimer);navTimer=null;}
    cancelSpeech();
    utterance=null;
  }
  function stopAll(message){
    runToken++;
    stopSpeech();
    playing=false;paused=false;waitingNext=false;boundaryPending=false;navigationQueue=[];navigationBurst=false;
    setStatus(message);update();
  }
  function scheduleNext(delayMs, token){
    waitingNext=true;
    timer=setTimeout(()=>{
      timer=null;
      if(token!==runToken||!playing||paused)return;
      waitingNext=false;
      index++;
      speakCurrent();
    },Math.max(0,delayMs));
  }
  // La voz también nombra los signos de puntuación, sin modificar el texto visible.
  function textForSpeech(token){
    const lang=activeLanguage();
    const namesByLanguage={
      es:{',':'coma','.':'punto',';':'punto y coma',':':'dos puntos','?':'signo de interrogación de cierre','¿':'signo de interrogación de apertura','!':'signo de exclamación de cierre','¡':'signo de exclamación de apertura','…':'puntos suspensivos','...':'puntos suspensivos','(':'abre paréntesis',')':'cierra paréntesis','[':'abre corchete',']':'cierra corchete','{':'abre llave','}':'cierra llave','“':'abre comillas','”':'cierra comillas','«':'abre comillas','»':'cierra comillas','—':'raya','–':'raya','-':'guion','/':'barra'},
      en:{',':'comma','.':'period',';':'semicolon',':':'colon','?':'question mark','¿':'opening inverted question mark','!':'exclamation mark','¡':'opening inverted exclamation mark','…':'ellipsis','...':'ellipsis','(':'open parenthesis',')':'close parenthesis','[':'open bracket',']':'close bracket','{':'open brace','}':'close brace','“':'open quotation mark','”':'close quotation mark','«':'open quotation mark','»':'close quotation mark','—':'dash','–':'dash','-':'hyphen','/':'slash'},
      pt:{',':'vírgula','.':'ponto',';':'ponto e vírgula',':':'dois pontos','?':'ponto de interrogação','¿':'ponto de interrogação invertido','!':'ponto de exclamação','¡':'ponto de exclamação invertido','…':'reticências','...':'reticências','(':'abre parêntese',')':'fecha parêntese'},
      fr:{',':'virgule','.':'point',';':'point-virgule',':':'deux-points','?':'point d’interrogation','!':'point d’exclamation','…':'points de suspension','...':'points de suspension','(':'parenthèse ouvrante',')':'parenthèse fermante'},
      it:{',':'virgola','.':'punto',';':'punto e virgola',':':'due punti','?':'punto interrogativo','!':'punto esclamativo','…':'puntini di sospensione','...':'puntini di sospensione'},
      de:{',':'Komma','.':'Punkt',';':'Semikolon',':':'Doppelpunkt','?':'Fragezeichen','!':'Ausrufezeichen','…':'Auslassungspunkte','...':'Auslassungspunkte'}
    };
    const dictionary=namesByLanguage[lang]||namesByLanguage.es;
    return dictionary[token]||token;
  }
  function estimateSyllables(word){
    const clean=String(word).toLocaleLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-zñ]/g,'');
    if(!clean) return 1;
    // Approximation: vowel nuclei, with common Spanish diphthongs/triphthongs grouped.
    const nuclei=clean.match(/[aeiouy]+/g);
    return Math.max(1,nuclei?nuclei.length:1);
  }
  function naturalWordGap(word, baseMs){
    if(baseMs<=0 || !/[\p{L}\p{N}]/u.test(String(word))) return 0;
    const syllables=estimateSyllables(word);
    if(syllables<3) return Math.max(0,baseMs*0.65);
    if(syllables===3) return baseMs;
    return Math.min(2000,baseMs+Math.ceil((syllables-3)/2)*180);
  }
  /* [Escritorio] Pausas pensadas para escribir a mano el dictado:
     - coma / punto y coma / dos puntos: CERO pausa antes de nombrarlos (ya era así)
       y una pausa DESPUÉS, para terminar de escribir la palabra anterior;
     - «1)», «2)», «a)», «1.» al comienzo de un renglón: pausa más larga (cambiar de lapicera);
     - fin de un punto (punto + salto de renglón, o justo antes del siguiente «2)»):
       dice «punto y aparte» y hace una pausa larga (bajar de renglón y descansar).
     Todas se suman a la «Pausa entre palabras» elegida; en ×2 se acortan. */
  const newLineAfter=i=>!!tokenMeta[i]&&/\n/.test(tokenMeta[i].after);
  const lineStart=i=>i<=0||newLineAfter(i-1);
  function isListMarker(i){
    const t=tokenMeta[i], prev=tokenMeta[i-1];
    if(!t||!prev||!/^[).]$/.test(t.token)) return false;
    return /^(\d{1,3}|[a-zA-ZñÑ])$/.test(prev.token)&&lineStart(i-1)&&!/\n/.test(prev.after);
  }
  function endsPoint(i){
    if(i>=words.length-1||!newLineAfter(i)||isListMarker(i)) return false;
    return /^(?:[.!?…]|\.\.\.)$/u.test(words[i])||isListMarker(i+2);
  }
  function speechFor(i){
    if(words[i]==='.'&&activeLanguage()==='es'&&endsPoint(i)) return 'punto y aparte';
    return textForSpeech(words[i]);
  }
  function writingPauseMs(i, baseGapMs, rate){
    const fast=Number(rate)>=2;
    if(endsPoint(i)) return fast?900:2400+baseGapMs;
    if(isListMarker(i)) return fast?700:1600+baseGapMs;
    if(/^[,;:،؛]$/u.test(words[i])) return fast?400:800+baseGapMs;
    return null;
  }
  function speakCurrent(){
    if(!playing||paused)return;
    if(index>=words.length){
      stopAll('Dictado terminado. ¡Buen trabajo!');
      $('progress').style.width='100%';
      if($('mobileProgressFill')) $('mobileProgressFill').style.width='100%';
      $('percent').textContent='100 %';
      $('position').textContent=`Paso ${words.length} de ${words.length}`;
      return;
    }
    update();
    const current=words[index];
    const thisToken=runToken;
    const spokenText=speechFor(index);   // [Escritorio] «punto y aparte» al terminar un punto
    if(!spokenText){
      const configuredGap=Number(appliedSettings.gap);
      const punctuationMs=/^(?:[.!?…]|\.\.\.)$/u.test(current)?300:/^(?:[,;:،؛])$/u.test(current)?120:0;
      scheduleNext((navigationBurst||Number(appliedSettings.rate)>=2?0:configuredGap*1000)+punctuationMs,thisToken);
      navigationBurst=false;
      return;
    }
    const nextUtterance=new SpeechSynthesisUtterance(spokenText);
    const selected=appliedSettings.voice;
    const language=activeLanguage();
    const localeByLanguage={es:'es-ES',en:'en-US',pt:'pt-BR',fr:'fr-FR',it:'it-IT',de:'de-DE',ja:'ja-JP',zh:'zh-CN',ru:'ru-RU'};
    if(selected!==''&&voices[Number(selected)]){
      nextUtterance.voice=voices[Number(selected)];
      nextUtterance.lang=nextUtterance.voice.lang;
    }else{
      nextUtterance.lang=localeByLanguage[language]||'es-ES';
    }
    nextUtterance.rate=navigationBurst?2:Number(appliedSettings.rate);
    utterance=nextUtterance;
    waitingNext=false;
    nextUtterance.onend=()=>{
      if(thisToken!==runToken||!playing||paused)return;
      utterance=null;
      if(navigationQueue.length){
        index=navigationQueue.shift();
        speakCurrent();
        return;
      }
      const configuredGap=Number(appliedSettings.gap);
      const baseGapMs=(navigationBurst||Number(appliedSettings.rate)>=2)?0:configuredGap*1000;
      const nextIsPunctuation=tokenMeta[index+1]?.kind==='punct';
      const gapMs=nextIsPunctuation?0:naturalWordGap(current,baseGapMs);
      // Punctuation adds a phrase break on top of the syllable-sensitive word gap.
      const punctuationMs=/^(?:[.!?…]|\.\.\.)$/u.test(current)?300:/^(?:[,;:،؛])$/u.test(current)?120:0;
      // [Escritorio] pausas para escribir (coma, «1)», fin de punto); no aplican al saltar palabras
      const writing=navigationBurst?null:writingPauseMs(index,(Number(appliedSettings.rate)>=2?0:configuredGap*1000),appliedSettings.rate);
      navigationBurst=false;
      scheduleNext(writing!=null?writing:gapMs+punctuationMs,thisToken);
    };
    nextUtterance.onerror=(event)=>{
      if(thisToken!==runToken)return;
      if(event.error!=='canceled'&&event.error!=='interrupted'){
        setStatus('No se pudo reproducir esta palabra. Probá con otra voz.');
        stopAll('Lectura detenida.');
      }
    };
    // A zero gap means advance immediately after the browser reports the word ended.
    speakSafely(nextUtterance);
  }
  function start(){
    if(!words.length){setStatus('Primero escribí o pegá un texto.');return;}
    if(playing&&paused){resume();return;}
    if(playing)return;
    if(index>=words.length)index=0;
    runToken++;
    playing=true;paused=false;waitingNext=false;navigationBurst=false;
    setStatus('Reproduciendo…');update();speakCurrent();
  }
  function pause(){
    if(!playing||paused)return;
    paused=true;
    const wasWaiting=waitingNext;
    clearWait();
    // Cancel instead of using the browser's pause queue, which can stall on some systems.
    if(navTimer!==null){clearTimeout(navTimer);navTimer=null;}
    cancelSpeech();
    utterance=null;
    waitingNext=wasWaiting;
    setStatus('En pausa. Podés reanudar o elegir otra palabra.');update();
  }
  function resume(){
    if(!playing||!paused)return;
    paused=false;
    setStatus('Reproduciendo…');update();
    const token=runToken;
    if(waitingNext){
      waitingNext=false;
      index=navigationQueue.length?navigationQueue.shift():index+1;
      if(token===runToken&&playing&&!paused)speakCurrent();
    }else{
      if(token===runToken&&playing&&!paused)speakCurrent();
    }
  }
  function jump(nextIndex, beginPlayback=false){
    if(!words.length)return;
    const shouldPlay=beginPlayback||playing;
    runToken++;
    stopSpeech();
    navigationQueue=[];
    paused=false;playing=shouldPlay;waitingNext=false;navigationBurst=false;
    index=Math.max(0,Math.min(words.length-1,nextIndex));
    update();
    if(shouldPlay){
      setStatus('Reproduciendo desde la palabra seleccionada…');
      speakCurrent();
    }else{
      setStatus('Posición actualizada.');
    }
  }
  function previewWhilePaused(chosen){
    runToken++;
    const token=runToken;
    clearWait();
    cancelSpeech();
    navigationQueue=[];
    navigationBurst=false;
    waitingNext=false;
    index=Math.max(0,Math.min(words.length-1,chosen));
    playing=true;
    paused=true;
    update();
    const preview=new SpeechSynthesisUtterance(words[index]);
    const selected=appliedSettings.voice;
    const language=activeLanguage();
    const localeByLanguage={es:'es-ES',en:'en-US',pt:'pt-BR',fr:'fr-FR',it:'it-IT',de:'de-DE',ja:'ja-JP',zh:'zh-CN',ru:'ru-RU'};
    if(selected!==''&&voices[Number(selected)]){
      preview.voice=voices[Number(selected)];
      preview.lang=preview.voice.lang;
    }else{
      preview.lang=localeByLanguage[language]||'es-ES';
    }
    preview.rate=Number(appliedSettings.rate);
    utterance=preview;
    setStatus('En pausa · reproduciendo la palabra seleccionada…');
    preview.onend=()=>{
      if(token!==runToken)return;
      utterance=null;
      waitingNext=true;
      setStatus('En pausa. Podés elegir otra palabra o reanudar para continuar.');
      update();
    };
    preview.onerror=(event)=>{
      if(token!==runToken)return;
      utterance=null;
      if(event.error!=='canceled'&&event.error!=='interrupted')setStatus('En pausa. No se pudo reproducir esa palabra.');
    };
    speakSafely(preview);
  }
  $('fullText').addEventListener('click',event=>{
    const span=event.target.closest('.word-token');
    if(!span)return;
    const chosen=Number(span.dataset.wordIndex);
    if(!Number.isInteger(chosen))return;
    if(playing&&paused) previewWhilePaused(chosen);
    else jump(chosen,true);
  });
  $('play').addEventListener('click',()=>{
    if(playing&&!paused) pause();
    else start();
  });
  $('applyChanges').addEventListener('click',()=>{
    const wasPlaying=playing;
    const wasPaused=paused;
    appliedSettings={
      language:selectedLanguage(), voice:voiceEl.value,
      rate:Number(rateEl.value), gap:Number(gapEl.value)
    };
    navigationQueue=[];
    if(wasPlaying){
      runToken++;
      stopSpeech();
      paused=wasPaused;
      playing=true;
      setStatus(wasPaused?'Cambios aplicados. Reanudá cuando quieras.':'Cambios aplicados.');
      update();
      if(!wasPaused){
        const token=runToken;
        timer=setTimeout(()=>{timer=null;if(token===runToken&&playing&&!paused)speakCurrent();},0);
      }
    }else{
      setStatus('Cambios aplicados. Ya están listos para el próximo dictado.');
    }
  });
  function navigateBy(delta){
    if(!words.length)return;
    if(playing&&paused){
      const target=Math.max(0,Math.min(words.length-1,index+delta));
      if(target!==index) previewWhilePaused(target);
      return;
    }
    if(!playing){
      jump(index+delta,true);
      return;
    }
    /* [Escritorio] Grabación corriendo + flecha: se corta la palabra que suena, se salta DIRECTO a la
       elegida (sin leer las del medio ni acelerar la voz) y, si apretás varias veces seguidas, espera a
       que termines de moverte para decir la palabra una sola vez, clara y a la velocidad elegida. */
    const target=Math.max(0,Math.min(words.length-1,Math.min(index,words.length-1)+delta));
    runToken++;
    stopSpeech();
    navigationQueue=[];navigationBurst=false;waitingNext=false;
    index=target;
    update();
    setStatus('Reproduciendo desde la palabra elegida…');
    const token=runToken;
    navTimer=setTimeout(()=>{navTimer=null;if(token===runToken&&playing&&!paused)speakCurrent();},300);
  }
  $('prev').addEventListener('click',()=>navigateBy(-1));
  $('next').addEventListener('click',()=>navigateBy(1));
  $('restart').addEventListener('click',()=>{stopAll('Dictado reiniciado.');index=0;update();});
  $('clearText').addEventListener('click',()=>{stopAll('Texto borrado.');textEl.value='';index=0;stats();});
  textEl.addEventListener('input',()=>{
    if(playing) stopAll('Texto actualizado. Listo para reproducir.');
    index=0;
    stats();
    detectedLanguage=detectLanguage(textEl.value);
    if($('languageSelect').value==='auto') updateLanguage();
  });
  $('languageSelect').addEventListener('change',updateLanguage);
  gapEl.addEventListener('input',()=>{
    const value=Number(gapEl.value);
    $('gapValue').textContent=value.toLocaleString('es-AR',{minimumFractionDigits:1,maximumFractionDigits:1})+' s';
    appliedSettings.gap=value; update();
    if($('mobileGap')) $('mobileGap').value=String(value);
    if($('mobileGapValue')) $('mobileGapValue').textContent=value.toLocaleString('es-AR',{minimumFractionDigits:1,maximumFractionDigits:1})+' s';
  });
  $('mobileGap').addEventListener('input',()=>{
    const value=Number($('mobileGap').value);
    gapEl.value=String(value);
    appliedSettings.gap=value;
    $('gapValue').textContent=value.toLocaleString('es-AR',{minimumFractionDigits:1,maximumFractionDigits:1})+' s';
    $('mobileGapValue').textContent=value.toLocaleString('es-AR',{minimumFractionDigits:1,maximumFractionDigits:1})+' s';
  });
  rateEl.addEventListener('input',()=>{appliedSettings.rate=Number(rateEl.value);$('rateValue').textContent=Number(rateEl.value).toLocaleString('es-AR',{maximumFractionDigits:2})+'×';update();});
  document.addEventListener('keydown',e=>{
    const target=e.target;
    const typing=target && (
      target.isContentEditable ||
      ['TEXTAREA','INPUT','SELECT','BUTTON'].includes(target.tagName)
    );
    if(typing)return;
    if(e.code==='Space'){
      e.preventDefault();
      if(playing&&!paused)pause();else start();
    }else if(e.code==='ArrowLeft'){
      e.preventDefault();
      navigateBy(-1);
    }else if(e.code==='ArrowRight'){
      e.preventDefault();
      navigateBy(1);
    }
  });
  if('speechSynthesis'in window){loadVoices();speechSynthesis.onvoiceschanged=loadVoices;}
  detectedLanguage=detectLanguage(textEl.value);
  stats();updateLanguage();
  appliedSettings={language:selectedLanguage(),voice:voiceEl.value,rate:Number(rateEl.value),gap:Number(gapEl.value)};
  $('gapValue').textContent=Number(gapEl.value).toLocaleString('es-AR',{minimumFractionDigits:1,maximumFractionDigits:1})+' s';
  $('mobileGap').value=gapEl.value;
  $('mobileGapValue').textContent=$('gapValue').textContent;
  update();
})();
  } catch (err) { console.error('[DictadoXD] script original #1', err); }
  /* ----- <script > original #2 ----- */
  try {

(()=>{const panel=document.querySelector('.player-panel');const editor=document.getElementById('inlineTextEditor');const toggle=document.getElementById('toggleTextEdit');const save=document.getElementById('saveTextEdit');if(!panel||!editor||!toggle||!save)return;function setEdit(on){editor.hidden=!on;panel.classList.toggle('editing',on);toggle.textContent=on?'✕ Cerrar edición':'✎ Editar texto';if(on){const ta=document.getElementById('sourceText');ta.focus();}}toggle.addEventListener('click',()=>setEdit(editor.hidden));save.addEventListener('click',()=>setEdit(false));})();
  } catch (err) { console.error('[DictadoXD] script original #2', err); }
  /* ----- <script id="remaining-time-placement"> original #3 ----- */
  try {

(()=>{
 const remaining=document.getElementById('remaining');
 const teleprompter=document.getElementById('fullText');
 if(!remaining||!teleprompter)return;
 const box=document.createElement('div');
 box.id='remainingTimeDisplay';
 box.appendChild(remaining);
 const teleprompterBox=teleprompter.closest('.current')||teleprompter.parentNode;
 teleprompterBox.parentNode.insertBefore(box,teleprompterBox);
 remaining.setAttribute('aria-live','off');
 // Refresca el reloj cada segundo; el cálculo usa la palabra actual y la velocidad aplicada.
 window.setInterval(()=>{
   if(typeof estimateRemainingSeconds==='function' && typeof index!=='undefined' && typeof words!=='undefined'){
     remaining.textContent=words.length?`Tiempo restante · ${formatRemainingTime(estimateRemainingSeconds())}`:'Tiempo restante · 00:00:00';
   }
 },1000);
})();
  } catch (err) { console.error('[DictadoXD] script original #3', err); }
  /* ----- <script id="timer-format-toggle"> original #4 ----- */
  try {

(function(){
  const timer=document.getElementById('remaining');
  if(!timer || timer.dataset.formatToggleReady) return;
  timer.dataset.formatToggleReady='1';
  window.remainingTimeWords=false;
  timer.setAttribute('role','button');
  timer.setAttribute('tabindex','0');
  timer.setAttribute('aria-label','Cambiar formato del tiempo restante');
  timer.setAttribute('title','Tocá para cambiar el formato del tiempo');
  function toggleFormat(){
    window.remainingTimeWords=!window.remainingTimeWords;
    const seconds=window.__dictadoEstimateRemainingSeconds?window.__dictadoEstimateRemainingSeconds():0;
    timer.textContent=`Tiempo restante · ${window.__dictadoFormatRemainingTime?window.__dictadoFormatRemainingTime(seconds):'00:00:00'}`;
    timer.classList.remove('timer-bop');
    void timer.offsetWidth;
    timer.classList.add('timer-bop');
  }
  timer.addEventListener('click',toggleFormat);
  timer.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();toggleFormat();}});
  window.setInterval(()=>{
    const seconds=window.__dictadoEstimateRemainingSeconds?window.__dictadoEstimateRemainingSeconds():0;
    const formatted=window.__dictadoFormatRemainingTime?window.__dictadoFormatRemainingTime(seconds):'00:00:00';
    timer.textContent=`Tiempo restante · ${formatted}`;
  },1000);
})();
  } catch (err) { console.error('[DictadoXD] script original #4', err); }
  /* ----- <script id="dictadox-document-import"> original #5 ----- */
  try {

(function(){
  const input=document.getElementById('dictadoxDocumentInput');
  const button=document.getElementById('dictadoxImportButton');
  const textarea=document.getElementById('sourceText');
  const status=document.getElementById('dictadoxImportStatus');
  if(!input||!button||!textarea||!status||button.dataset.ready)return;
  button.dataset.ready='1';

  function loadScript(url){
    return new Promise((resolve,reject)=>{
      const existing=[...document.scripts].find(s=>s.src===url);
      if(existing){
        if(existing.dataset.loaded==='1'){resolve();return;}
        existing.addEventListener('load',resolve,{once:true});
        existing.addEventListener('error',()=>reject(new Error('No se pudo cargar el lector de documentos.')),{once:true});
        return;
      }
      const script=document.createElement('script');
      script.src=url; script.async=true;
      script.onload=()=>{script.dataset.loaded='1';resolve();};
      script.onerror=()=>reject(new Error('No se pudo cargar el lector. Revisá tu conexión e intentá otra vez.'));
      document.head.appendChild(script);
    });
  }

  async function extractPdf(file){
    const src='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
    await loadScript(src);
    if(!window.pdfjsLib) throw new Error('No se pudo iniciar el lector de PDF.');
    window.pdfjsLib.GlobalWorkerOptions.workerSrc='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    const data=await file.arrayBuffer();
    const pdf=await window.pdfjsLib.getDocument({data}).promise;
    const pages=[];
    for(let n=1;n<=pdf.numPages;n++){
      const page=await pdf.getPage(n);
      const content=await page.getTextContent();
      const lines=[];
      let line='', lastY=null;
      for(const item of content.items){
        if(!item.str) continue;
        const y=item.transform ? item.transform[5] : null;
        if(lastY!==null && y!==null && Math.abs(y-lastY)>4 && line.trim()){
          lines.push(line.trim()); line='';
        }
        line+=(line?' ':'')+item.str;
        lastY=y;
      }
      if(line.trim()) lines.push(line.trim());
      pages.push(lines.join('\n'));
    }
    return pages.join('\n\n').trim();
  }

  async function extractDocx(file){
    await loadScript('https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.8.0/mammoth.browser.min.js');
    if(!window.mammoth) throw new Error('No se pudo iniciar el lector de Word.');
    const result=await window.mammoth.extractRawText({arrayBuffer:await file.arrayBuffer()});
    return (result.value||'').trim();
  }

  button.addEventListener('click',()=>input.click());
  input.addEventListener('change',async()=>{
    const file=input.files&&input.files[0];
    if(!file)return;
    const ext=(file.name.split('.').pop()||'').toLowerCase();
    button.disabled=true;
    status.textContent='Importando '+file.name+'…';
    try{
      let text='';
      if(ext==='txt'||ext==='md'){
        text=await file.text();
      }else if(ext==='pdf'){
        text=await extractPdf(file);
      }else if(ext==='docx'){
        text=await extractDocx(file);
      }else{
        throw new Error('Formato no compatible. Usá PDF, DOCX o TXT.');
      }
      if(!text.trim()) throw new Error('No encontré texto seleccionable en ese archivo. Si es un PDF escaneado, necesitás convertirlo con OCR primero.');
      textarea.value=text;
      textarea.dispatchEvent(new Event('input',{bubbles:true}));
      status.textContent='¡Documento importado! Ya podés revisar y editar el texto.';
      textarea.focus();
    }catch(error){
      status.textContent=error&&error.message?error.message:'No se pudo importar el documento.';
    }finally{
      button.disabled=false;
      input.value='';
    }
  });
})();
  } catch (err) { console.error('[DictadoXD] script original #5', err); }
  /* ----- <script id="dictadox-button-row"> original #6 ----- */
  try {

(function () {
  const edit = document.getElementById('toggleTextEdit');
  const restart = document.getElementById('restart');
  if (!edit || !restart || edit.parentElement?.classList.contains('action-buttons-row')) return;
  const row = document.createElement('div');
  row.className = 'action-buttons-row';
  edit.parentNode.insertBefore(row, edit);
  row.append(edit, restart);
})();
  } catch (err) { console.error('[DictadoXD] script original #6', err); }
};
