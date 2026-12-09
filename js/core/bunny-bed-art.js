/* Cama de BunnyBuddy (verde, su color favorito), dibujada acá mismo (SVG): marco de madera,
   colchón con sábana verde y una almohada, SIN frazadas (lo tapa su propia mantita).
   Se ve en «Cuidados», en el conejito flotante cuando duerme y en el botón «Cama».
   La cabecera está a la izquierda del dibujo (en el escenario se da vuelta para que apoye la cabeza en la almohada).
   Mide 480 × 279 (misma proporción que antes): la superficie donde se acuesta queda al 30 % de la altura. */
(function () {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 279" width="480" height="279">
  <defs>
    <linearGradient id="wd" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b07a4c"/><stop offset="1" stop-color="#875632"/></linearGradient>
    <linearGradient id="wd2" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#9a663d"/><stop offset=".5" stop-color="#b98455"/><stop offset="1" stop-color="#93603a"/></linearGradient>
    <linearGradient id="mt" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d4f3bf"/><stop offset=".55" stop-color="#a9e38a"/><stop offset="1" stop-color="#7fcb62"/></linearGradient>
    <linearGradient id="pw" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#eee6d3"/></linearGradient>
  </defs>
  <!-- patas -->
  <rect x="30" y="226" width="20" height="50" rx="5" fill="url(#wd)" stroke="#5e3b22" stroke-width="3"/>
  <rect x="430" y="226" width="20" height="50" rx="5" fill="url(#wd)" stroke="#5e3b22" stroke-width="3"/>
  <!-- cabecera (izquierda) -->
  <path d="M12 246 V96 Q12 62 46 62 Q72 62 72 96 V246 Z" fill="url(#wd2)" stroke="#5e3b22" stroke-width="3.5"/>
  <path d="M26 230 V104 Q26 80 44 80 Q58 80 58 104 V230 Z" fill="#c99566" opacity=".55"/>
  <circle cx="42" cy="98" r="6" fill="#7fcb62" stroke="#4e9a3c" stroke-width="2"/>
  <!-- pie de cama (derecha, más bajito) -->
  <path d="M428 246 V170 Q428 148 448 148 Q468 148 468 170 V246 Z" fill="url(#wd2)" stroke="#5e3b22" stroke-width="3.5"/>
  <path d="M440 232 V174 Q440 162 448 162 Q456 162 456 174 V232 Z" fill="#c99566" opacity=".55"/>
  <!-- colchón con sábana verde -->
  <rect x="58" y="172" width="378" height="50" rx="18" fill="url(#mt)" stroke="#4e9a3c" stroke-width="3.5"/>
  <path d="M74 188 H420" stroke="#ffffff" stroke-width="3" stroke-dasharray="9 7" stroke-linecap="round" opacity=".7"/>
  <path d="M66 212 Q246 222 430 212" stroke="#5fae4a" stroke-width="2.5" fill="none" opacity=".6"/>
  <!-- costado de madera -->
  <rect x="20" y="214" width="440" height="26" rx="8" fill="url(#wd)" stroke="#5e3b22" stroke-width="3.5"/>
  <path d="M34 222 H446" stroke="#c99566" stroke-width="3" stroke-linecap="round" opacity=".7"/>
  <!-- almohada (junto a la cabecera) -->
  <path d="M80 178 Q68 118 112 112 H156 Q196 118 184 178 Q186 198 156 198 H106 Q78 200 80 178 Z" fill="url(#pw)" stroke="#cbbf9f" stroke-width="3"/>
  <path d="M104 150 Q132 160 160 148" stroke="#d8ceb4" stroke-width="2.5" fill="none" stroke-linecap="round"/>
  <path d="M100 126 Q110 120 122 122" stroke="#ffffff" stroke-width="4" fill="none" stroke-linecap="round" opacity=".8"/>
</svg>`;
  window.DX.bunnyBedImg = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
})();
