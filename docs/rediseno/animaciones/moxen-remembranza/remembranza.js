/* =====================================================================
   Remembranza · Moxen
   La memoria de un asistente: lo que recuerda de ti, de qué conversación lo sacó y la posibilidad de corregirlo, olvidarlo
   o pausar la memoria. Lo que hace de verdad:

   · Aprende de lo que escribes. Cada mensaje se parte en oraciones y se busca en ellas lo que dice algo de ti: una
     preferencia («prefiero…», «no quiero…», «me gusta…»), una herramienta («uso…», «trabajo con…»), un hábito del equipo
     («mi equipo…», «desplegamos…», «escribimos…»). Las reglas entienden el español: no distinguen tildes, pasan los verbos de
     primera persona a segunda («prefiero» → «prefieres») o a tercera si habla el equipo («usamos» → «tu equipo usa»), y
     cambian «mi» por «tu». Lo que sale es una ficha con su texto y su origen exacto (conversación, mensaje y la frase que
     lo dijo). Una oración con una pregunta o con algo antes del verbo que no es una muletilla («por cierto», «además») se
     guarda literal, como «Dijiste que…», para no inventar. Si lo aprendido ya estaba (se comparan las palabras), la ficha
     que existe se ilumina y el asistente dice que ya lo tenía. Con la memoria en pausa no se guarda nada y el asistente lo
     dice.
   · Cada ficha lleva su origen: «de la conversación del martes». Pulsarlo abre esa conversación, se desplaza hasta el
     mensaje, lo enmarca con un trazo que se dibuja y marca la frase exacta. Las frases que sostienen un recuerdo quedan
     subrayadas en la conversación, y dejan de estarlo cuando el recuerdo se olvida.
   · Doble clic (o «Corregir», o Intro) edita la ficha en su sitio: Intro la guarda y la sella con un ✓ violeta y «corregido»;
     Esc la deja como estaba.
   · «Olvidar» deshace la ficha en grano de verdad: un filtro SVG (ruido de turbulencia, umbral que sube y desplazamiento)
     la va comiendo píxel a píxel mientras la lista se cierra, con «Deshacer» durante 5 s (la ficha vuelve a juntarse). «Olvidar
     todo» las deshace en cascada y da 10 s para deshacer. «Pausar memoria» corre una cortina sobre la lista con «No se
     guardará nada nuevo»; el buscador filtra con las coincidencias marcadas y sin tildes.
   · Teclado: ↑/↓ recorren las fichas, Intro corrige, Supr olvida, O abre el origen, / busca, P pausa y R vuelve a empezar.

   Montaje (se inicia solo sobre [data-remembranza]; el HTML de la demo es la plantilla):
     const m = Remembranza(document.querySelector('[data-remembranza]'), {
       conversaciones: { hoy: { etiqueta: 'Hoy', titulo: '…', mensajes: [ { r: 'u' | 'a', t: '…' } ] }, … },
       memorias: [ { id: 'r1', texto: 'Tu equipo despliega los viernes.', origen: { conv: 'jueves', msg: 2, frase: 'Mi equipo despliega los viernes' } } ],
       alCambiar: ({ accion, memoria }) => {},   // aprender, corregir, olvidar, restaurar, pausar, olvidar-todo
     });
     m.envia('Prefiero el código primero.');  m.olvida('r2');  m.restaura();  m.corrige('r1', 'Texto nuevo');  m.pausa(true);
     m.abreOrigen('r3');  m.busca('tipos');  m.estado();  m.reinicia();  Remembranza.detecta('Prefiero…')

   Todo es determinista: el tiempo sale de requestAnimationFrame, setTimeout y animaciones (sin Date), los resortes son curvas
   `linear()` y lo que se limpia al terminar una animación va con un setTimeout, nunca con `onfinish`. Sin dependencias.
   ===================================================================== */
(function () {
  'use strict';

  const mq = matchMedia('(prefers-reduced-motion: reduce)');
  const quieto = () => mq.matches;
  const h = (tag, clase, texto) => { const e = document.createElement(tag); if (clase) e.className = clase; if (texto != null) e.textContent = texto; return e; };
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const anima = (el, kf, op) => (quieto() || !el || !el.animate) ? null : el.animate(kf, op);
  const esperar = (ms, f) => setTimeout(f, ms);
  const lim = (v, a, b) => Math.max(a, Math.min(b, v));
  const CURVA = 'cubic-bezier(.22, 1, .36, 1)';

  /* Un resorte convertido en curva `linear()` de CSS (y de Web Animations): devuelve la curva y lo que dura. */
  const APOYA = !!(window.CSS && CSS.supports && CSS.supports('transition-timing-function', 'linear(0, 1)'));
  function muelle(k, c) {
    const pts = [0];
    let x = 0, v = 0, t = 0;
    while (t < 3) {
      v += (k * (1 - x) - c * v) / 240; x += v / 240; t += 1 / 240;
      pts.push(x);
      if (t > .15 && Math.abs(1 - x) < .001 && Math.abs(v) < .01) break;
    }
    const n = 40, out = [];
    for (let i = 0; i < n + 1; i++) out.push(pts[Math.round(i / n * (pts.length - 1))].toFixed(4));
    out[n] = '1';
    return { curva: 'linear(' + out.join(', ') + ')', ms: Math.round(t * 1000) };
  }
  const R1 = APOYA ? muelle(300, 24) : { curva: 'cubic-bezier(.34, 1.4, .64, 1)', ms: 440 };
  const R2 = APOYA ? muelle(240, 13) : { curva: 'cubic-bezier(.34, 1.8, .64, 1)', ms: 640 };

  /* Minúsculas y sin tildes, carácter por carácter: el texto normalizado mide lo mismo que el original. */
  const cacheCar = new Map();
  function norm(s) {
    let o = '';
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      let n = cacheCar.get(c);
      if (n === undefined) { const d = c.normalize('NFD').charAt(0).toLowerCase(); n = d.length === 1 ? d : c; cacheCar.set(c, n); }
      o += n;
    }
    return o;
  }

  /* =====================================================================
     Las reglas que entienden lo que dices de ti
     ===================================================================== */
  const V1 = { prefiero: 'prefieres', uso: 'usas', utilizo: 'utilizas', trabajo: 'trabajas', quiero: 'quieres', necesito: 'necesitas', tengo: 'tienes', estoy: 'estás',
    hago: 'haces', escribo: 'escribes', reviso: 'revisas', despliego: 'despliegas', publico: 'publicas', pruebo: 'pruebas', programo: 'programas', mantengo: 'mantienes',
    sigo: 'sigues', manejo: 'manejas', suelo: 'sueles', migro: 'migras', leo: 'lees', miro: 'miras', busco: 'buscas', prefería: 'preferías', gusta: 'gusta', puedo: 'puedes', debo: 'debes', voy: 'vas', soy: 'eres',
    empiezo: 'empiezas', termino: 'terminas', cuido: 'cuidas', evito: 'evitas', elijo: 'eliges', guardo: 'guardas', comparto: 'compartes', documento: 'documentas', diseño: 'diseñas' };
  const V2 = { usamos: 'usa', utilizamos: 'utiliza', trabajamos: 'trabaja', queremos: 'quiere', necesitamos: 'necesita', tenemos: 'tiene', estamos: 'está', hacemos: 'hace',
    escribimos: 'escribe', revisamos: 'revisa', desplegamos: 'despliega', publicamos: 'publica', probamos: 'prueba', programamos: 'programa', mantenemos: 'mantiene',
    seguimos: 'sigue', preferimos: 'prefiere', migramos: 'migra', guardamos: 'guarda', compartimos: 'comparte', documentamos: 'documenta', medimos: 'mide', evitamos: 'evita', elegimos: 'elige' };
  const POS = { mi: 'tu', mis: 'tus', me: 'te', yo: 'tú', nuestro: 'su', nuestra: 'su', nuestros: 'sus', nuestras: 'sus', nos: 'se', conmigo: 'contigo' };
  const MULETILLAS = /^(?:por cierto|otra cosa|ademas|bueno|ah|mira|oye|pues|entonces|y|tambien|ojo|ah y|por si acaso|para que lo sepas)$/;
  // lo que dispara una regla: de yo (singular) o de nosotros (el equipo). Se busca el primero que aparezca en la oración.
  const YO = /\b(no quiero|no me gusta|me gusta|prefiero|trabajo con|uso|utilizo|necesito|quiero|tengo|estoy (?:migrando|usando|construyendo|trabajando)|suelo|sigo|manejo|escribo|reviso|despliego|publico|pruebo|programo|mantengo|siempre|nunca|evito|guardo)\b/;
  const NOS = /\b(mi equipo|nuestro equipo|nuestra empresa|trabajamos con|usamos|utilizamos|desplegamos|publicamos|probamos|escribimos|revisamos|tenemos|estamos (?:migrando|usando|construyendo|trabajando)|preferimos|seguimos|mantenemos|programamos|migramos|guardamos|medimos|evitamos|elegimos|documentamos)\b/;
  const mayus = s => s.charAt(0).toUpperCase() + s.slice(1);
  const minus = s => s.charAt(0).toLowerCase() + s.slice(1);
  function trasforma(frag, plural) {
    return frag.replace(/[\p{L}\p{M}]+/gu, w => {
      const k = w.toLowerCase();
      const n = norm(k);
      const mapa = plural ? Object.assign({}, V2, POS) : Object.assign({}, V1, POS);
      const hit = mapa[k] || mapa[n];
      if (!hit) return w;
      return w[0] === w[0].toUpperCase() && w.length > 1 && w[1] === w[1].toLowerCase() ? mayus(hit) : hit;
    });
  }
  /* Devuelve [{ texto, frase, tipo }] con lo que se puede recordar de un mensaje (puede salir más de uno). */
  function detecta(mensaje) {
    const out = [];
    String(mensaje).split(/(?<=[.!?¡¿])\s+|\n+/).forEach(s0 => {
      const s = s0.trim().replace(/[.!\s]+$/, '');
      if (s.length < 12 || /\?/.test(s)) return;
      const n = norm(s);
      const ym = YO.exec(n), nm = NOS.exec(n);
      let m = null, plural = false;
      if (ym && (!nm || ym.index <= nm.index)) m = ym; else if (nm) { m = nm; plural = true; }
      if (!m) return;
      const antes = n.slice(0, m.index).replace(/[,;:¡!¿?]/g, ' ').replace(/\s+/g, ' ').trim();
      const frag = s.slice(m.index);
      let texto, frase;
      const solo = antes.split(/\s*,\s*|\s+/).join(' ').trim();
      if (!solo || MULETILLAS.test(solo)) {
        frase = frag;
        const t = trasforma(frag, plural);
        texto = plural && !/^(?:mi|nuestro|nuestra)\s/i.test(frag) ? 'Tu equipo ' + minus(t) : t;
        if (plural && /^mi equipo|^nuestro equipo|^nuestra empresa/i.test(frag)) texto = t.replace(/^tu equipo|^su equipo|^su empresa/i, x => x.toLowerCase().indexOf('empresa') > -1 ? 'Tu empresa' : 'Tu equipo');
        texto = mayus(texto) + '.';
      } else {
        frase = s;
        texto = 'Dijiste que ' + minus(s) + '.';
      }
      out.push({ texto, frase, tipo: plural ? 'equipo' : 'tu' });
    });
    return out;
  }
  const palabrasDe = t => new Set((norm(t).match(/[a-z0-9]+/g) || []).filter(w => w.length > 2));
  function parecido(a, b) {
    const A = palabrasDe(a), B = palabrasDe(b);
    if (!A.size || !B.size) return false;
    let k = 0;
    A.forEach(w => { if (B.has(w)) k++; });
    return k / Math.max(A.size, B.size) >= .8;
  }

  /* =====================================================================
     Los datos de ejemplo: tres conversaciones técnicas y seis recuerdos, escritos a mano
     ===================================================================== */
  const CONVS = {
    martes: { etiqueta: 'Martes', sup: 'Martes 13 de octubre', titulo: 'Revisión de la API de pedidos', cuando: 'del martes', mensajes: [
      { r: 'u', t: 'Estoy revisando la API de pedidos. ¿Me ayudas con los tipos de las respuestas?' },
      { r: 'a', t: 'Claro. Pásame el esquema de la respuesta y compruebo que cada campo opcional esté marcado como tal, sin `null` escondidos.' },
      { r: 'u', t: 'Trabajo con TypeScript y prefiero que los ejemplos vayan tipados, con los tipos a la vista.' },
      { r: 'a', t: 'Perfecto: desde ahora los ejemplos irán con tipos explícitos.' },
      { r: 'u', t: 'Otra cosa: no quiero sumar dependencias nuevas al proyecto, que ya son demasiadas.' },
      { r: 'a', t: 'Entendido. Lo resolveré con lo que ya hay en el proyecto.' },
      { r: 'u', t: 'Cuando compares opciones, prefiero una tabla antes que una lista larga.' },
      { r: 'a', t: 'Anotado: tablas para comparar. ¿Seguimos con el campo `estado`?' },
    ] },
    jueves: { etiqueta: 'Jueves', sup: 'Jueves 15 de octubre', titulo: 'Despliegue de la versión 2', cuando: 'del jueves', mensajes: [
      { r: 'u', t: 'Mañana sale la versión 2. ¿Qué reviso antes de desplegar?' },
      { r: 'a', t: 'Lo esencial: que las migraciones corran en una copia, que haya un plan de vuelta atrás y que alguien vigile los registros durante la primera hora.' },
      { r: 'u', t: 'Mi equipo despliega los viernes por la mañana, así que hay tiempo de reaccionar.' },
      { r: 'a', t: 'Buena práctica: viernes temprano deja la tarde para corregir lo que aparezca.' },
      { r: 'u', t: 'Los mensajes de commit los escribimos en español, con el porqué en el cuerpo.' },
      { r: 'a', t: 'Lo tendré en cuenta al redactar los mensajes.' },
    ] },
    hoy: { etiqueta: 'Hoy', sup: 'Hoy · sábado 17 de octubre', titulo: 'Migración del panel de métricas', cuando: 'de hoy', mensajes: [
      { r: 'u', t: 'Vamos a migrar el panel de métricas a la base nueva. ¿Cómo lo planteamos?' },
      { r: 'a', t: 'Separaría las lecturas de las escrituras: el panel solo lee, así que puede apuntar a la base nueva en cuanto los datos históricos estén copiados. Luego se migran los procesos que escriben, de uno en uno.' },
      { r: 'u', t: 'Tiene sentido. Los datos viven en SQL con migraciones versionadas, así que cada paso puede ir en su propia migración.' },
      { r: 'a', t: 'Exacto: una migración por etapa y una copia de seguridad antes de cada una. ¿Quieres que redacte la primera?' },
    ] },
  };
  const ORDEN_CONVS = ['martes', 'jueves', 'hoy'];
  const MEMORIAS = [
    { id: 'r5', texto: 'El panel lee de una base SQL con migraciones versionadas.', origen: { conv: 'hoy', msg: 2, frase: 'Los datos viven en SQL con migraciones versionadas' } },
    { id: 'r4', texto: 'Los mensajes de commit van en español, con el porqué en el cuerpo.', origen: { conv: 'jueves', msg: 4, frase: 'Los mensajes de commit los escribimos en español, con el porqué en el cuerpo' } },
    { id: 'r2', texto: 'Tu equipo despliega los viernes por la mañana.', origen: { conv: 'jueves', msg: 2, frase: 'Mi equipo despliega los viernes por la mañana' } },
    { id: 'r6', texto: 'Prefieres una tabla antes que una lista larga al comparar opciones.', origen: { conv: 'martes', msg: 6, frase: 'prefiero una tabla antes que una lista larga' } },
    { id: 'r3', texto: 'No quieres sumar dependencias nuevas al proyecto.', origen: { conv: 'martes', msg: 4, frase: 'no quiero sumar dependencias nuevas al proyecto' } },
    { id: 'r1', texto: 'Trabajas con TypeScript y prefieres los ejemplos con tipos explícitos.', origen: { conv: 'martes', msg: 2, frase: 'Trabajo con TypeScript y prefiero que los ejemplos vayan tipados' } },
  ];
  const SUGERIDAS = ['Prefiero el código primero y luego la explicación.', 'Mi equipo despliega los viernes por la mañana.', 'Uso pruebas de integración antes de cada entrega.'];

  /* =====================================================================
     El componente
     ===================================================================== */
  const ICO = {
    chat: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3.500h10a1 1 0 0 1 1 1v5.500a1 1 0 0 1-1 1H8l-3 2.500v-2.500H3a1 1 0 0 1-1-1V4.500a1 1 0 0 1 1-1z"/></svg>',
    lapiz: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m10.700 3.300 2 2L5.500 12.500l-2.800.8.8-2.800zM9.300 4.700l2 2"/></svg>',
    goma: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m9.300 2.800 3.900 3.900a1 1 0 0 1 0 1.400L8.700 12.600H5.300L2.800 10.100a1 1 0 0 1 0-1.400l5.100-5.900a1 1 0 0 1 1.400 0zM6.200 5.900l4 4M8.700 12.600h5"/></svg>',
    sello: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3.500 8.500 3 3 6-6.500"/></svg>',
  };

  function Remembranza(raiz, opciones) {
    const op = Object.assign({ conversaciones: CONVS, memorias: MEMORIAS, alCambiar: null }, opciones || {});
    const $ = s => raiz.querySelector(s);
    const mensajesEl = $('[data-mensajes]'), listaEl = $('[data-lista]'), buscarEl = $('[data-buscar]'), cuentaEl = $('[data-cuenta]');
    const pausaEl = $('[data-pausa]'), cortinaEl = $('[data-cortina]'), avisoEl = $('[data-aviso]'), vaciaEl = $('[data-vacia]'), anuncioEl = $('[data-anuncio]');
    const tabsEl = $('[data-tabs]'), componeEl = $('[data-compone]'), escribeEl = $('[data-escribe]'), sugeridasEl = $('[data-sugeridas]'), todoEl = $('[data-todo]');
    const defs = $('.rm-defs defs'), subtituloEl = $('[data-subtitulo]'), pieEl = $('[data-pie]'), ventanaEl = $('[data-ventana]'), cuentaMEl = $('[data-cuenta-m]');
    if (!mensajesEl || !listaEl) return null;

    const est = { convs: {}, mems: [], olvidadas: [], abierta: 'hoy', pausada: false, consulta: '', contador: 0, nuevo: 0, ocupado: false, foco: null };
    const fichas = new Map();          // id → <li>, reutilizado para que el FLIP mueva la misma ficha
    let aviso = null, avisoAnim = null, nFiltros = 0, tmMarco = null, tmEnvio = [];

    const anuncia = txt => { anuncioEl.textContent = ''; esperar(30, () => { anuncioEl.textContent = txt; }); };
    const notifica = (accion, memoria) => { if (op.alCambiar) op.alCambiar({ accion, memoria }); };
    const mem = id => est.mems.find(m => m.id === id);
    const cuandoDe = id => (est.convs[id] || {}).cuando || '';
    const origenTxt = m => 'de la conversación ' + (est.convs[m.origen.conv] ? est.convs[m.origen.conv].cuando : '');

    function carga() {
      est.convs = {};
      Object.keys(op.conversaciones).forEach(k => { const c = op.conversaciones[k]; est.convs[k] = Object.assign({}, c, { id: k, mensajes: c.mensajes.map(m => Object.assign({}, m)) }); });
      est.mems = op.memorias.map(m => ({ id: m.id, texto: m.texto, origen: Object.assign({}, m.origen), corregido: false }));
      est.olvidadas = []; est.abierta = 'hoy'; est.pausada = false; est.consulta = ''; est.contador = 0; est.nuevo = 0; est.ocupado = false;
      fichas.clear();
      tmEnvio.forEach(t => clearTimeout(t)); tmEnvio = [];
    }

    /* ── la conversación: mensajes con las frases que sostienen un recuerdo ── */
    function cuerpoMensaje(c, i) {
      const m = c.mensajes[i];
      const frases = est.mems.filter(x => x.origen.conv === c.id && x.origen.msg === i && m.t.indexOf(x.origen.frase) > -1)
        .map(x => ({ id: x.id, ini: m.t.indexOf(x.origen.frase), fin: m.t.indexOf(x.origen.frase) + x.origen.frase.length }))
        .sort((a, b) => a.ini - b.ini).filter((f, k, arr) => k === 0 || f.ini >= arr[k - 1].fin);
      let html = '', p = 0;
      const plano = t => t.split(/(`[^`]+`)/).map(s => (s.length > 2 && s[0] === '`') ? '<code>' + esc(s.slice(1, -1)) + '</code>' : esc(s)).join('');
      frases.forEach(f => { html += plano(m.t.slice(p, f.ini)) + '<span class="rm-frase" data-mem="' + f.id + '">' + plano(m.t.slice(f.ini, f.fin)) + '</span>'; p = f.fin; });
      return html + plano(m.t.slice(p));
    }
    function mensajeEl(c, i) {
      const m = c.mensajes[i];
      const el = h('article', 'rm-msg rm-msg--' + m.r);
      el.dataset.i = i;
      el.innerHTML = '<div class="rm-msg-c"><div class="rm-msg-r">' + (m.r === 'u' ? 'Tú' : 'Asistente') + '</div><div class="rm-msg-t">' + cuerpoMensaje(c, i) + '</div></div>';
      return el;
    }
    function pintaChat(id, opts) {
      opts = opts || {};
      const c = est.convs[id];
      est.abierta = id;
      $('[data-sup]').textContent = c.sup;
      $('[data-titulo]').textContent = c.titulo;
      mensajesEl.replaceChildren();
      c.mensajes.forEach((_, i) => mensajesEl.appendChild(mensajeEl(c, i)));
      tabsEl.querySelectorAll('[data-conv]').forEach(b => b.setAttribute('aria-selected', b.dataset.conv === id ? 'true' : 'false'));
      colocaPestana();
      if (opts.intro) mensajesEl.querySelectorAll('.rm-msg').forEach((el, i) => anima(el, [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { duration: 520, delay: 60 + i * 70, easing: CURVA, fill: 'backwards' }));
      else if (opts.cambio) anima(mensajesEl, [{ opacity: 0 }, { opacity: 1 }], { duration: 260 });
      mensajesEl.scrollTop = id === 'hoy' ? mensajesEl.scrollHeight : 0;
    }
    function colocaPestana() {
      const sel = tabsEl.querySelector('[aria-selected="true"]'), fondo = tabsEl.querySelector('.rm-tab-fondo');
      if (!sel || !fondo) return;
      fondo.style.setProperty('--x', sel.offsetLeft + 'px');
      fondo.style.setProperty('--w', sel.offsetWidth + 'px');
    }
    function quitaMarco() { mensajesEl.querySelectorAll('.rm-marco').forEach(m => m.remove()); mensajesEl.querySelectorAll('.es-foco').forEach(m => m.classList.remove('es-foco')); mensajesEl.querySelectorAll('.es-marcado').forEach(m => m.classList.remove('es-marcado')); }
    function enmarca(i, memId) {
      quitaMarco();
      const el = mensajesEl.querySelector('.rm-msg[data-i="' + i + '"]');
      if (!el) return;
      const c = el.querySelector('.rm-msg-c');
      const w = c.offsetWidth + 20, hh = c.offsetHeight + 20;
      const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      s.setAttribute('class', 'rm-marco'); s.setAttribute('width', w); s.setAttribute('height', hh); s.setAttribute('viewBox', '0 0 ' + w + ' ' + hh); s.setAttribute('aria-hidden', 'true');
      s.innerHTML = '<rect x="1.500" y="1.500" width="' + (w - 3) + '" height="' + (hh - 3) + '" rx="18" pathLength="1"/>';
      c.appendChild(s);
      el.classList.add('es-marcado');
      const f = el.querySelector('.rm-frase[data-mem="' + memId + '"]');
      if (f) f.classList.add('es-foco');
    }
    let tmScroll = null;
    function desplaza(el, hasta, ms) {
      hasta = lim(hasta, 0, el.scrollHeight - el.clientHeight);
      const desde = el.scrollTop;
      cancelAnimationFrame(tmScroll);
      if (quieto() || Math.abs(hasta - desde) < 2) { el.scrollTop = hasta; return; }
      let t0 = null;
      const paso = t => {
        if (t0 == null) t0 = t;
        const u = lim((t - t0) / ms, 0, 1), e = 1 - Math.pow(1 - u, 4);
        el.scrollTop = desde + (hasta - desde) * e;
        if (u < 1) tmScroll = requestAnimationFrame(paso);
      };
      tmScroll = requestAnimationFrame(paso);
    }
    function abreOrigen(id) {
      const m = mem(id);
      if (!m) return;
      const cambia = est.abierta !== m.origen.conv;
      if (cambia) pintaChat(m.origen.conv, { cambio: true });
      const el = mensajesEl.querySelector('.rm-msg[data-i="' + m.origen.msg + '"]');
      if (!el) return;
      const top = el.offsetTop - Math.max(40, (mensajesEl.clientHeight - el.offsetHeight) * .35);
      mensajesEl.scrollTop = cambia ? 0 : mensajesEl.scrollTop;
      esperar(cambia ? 60 : 0, () => { desplaza(mensajesEl, top, 760); enmarca(m.origen.msg, id); });
      fichas.forEach(li => li.classList.toggle('es-origen', li.dataset.id === id));
      clearTimeout(tmMarco); tmMarco = esperar(4200, () => fichas.forEach(li => li.classList.remove('es-origen')));
      anuncia('Abierto: ' + origenTxt(m));
    }

    /* ── las fichas ──────────────────────────────────────────────────── */
    function fichaEl(m) {
      let li = fichas.get(m.id);
      if (!li) {
        li = h('li', 'rm-ficha');
        li.dataset.id = m.id;
        li.setAttribute('role', 'listitem');
        li.innerHTML = '<div class="rm-ficha-c">' +
          '<p class="rm-texto" tabindex="0" title="Doble clic para corregir"></p>' +
          '<div class="rm-ficha-pie">' +
            '<button type="button" class="rm-origen" data-accion="origen" title="Abre el mensaje de donde lo saqué">' + ICO.chat + '<span></span></button>' +
            '<span class="rm-sello" aria-hidden="true">' + ICO.sello + '<i>corregido</i></span>' +
            '<span class="rm-acc" role="group" aria-label="Acciones del recuerdo">' +
              '<button type="button" data-accion="corregir" aria-label="Corregir este recuerdo" title="Corregir (Intro)">' + ICO.lapiz + '</button>' +
              '<button type="button" data-accion="olvidar" aria-label="Olvidar este recuerdo" title="Olvidar (Supr)">' + ICO.goma + '</button>' +
            '</span></div></div>';
        fichas.set(m.id, li);
      }
      const t = li.querySelector('.rm-texto');
      if (!li.querySelector('.rm-edita')) t.innerHTML = est.consulta.trim() ? marcaBusqueda(m.texto) : esc(m.texto);
      li.querySelector('.rm-origen span').textContent = origenTxt(m);
      li.classList.toggle('es-corregido', !!m.corregido);
      li.classList.remove('es-disuelve', 'es-llega');
      li.getAnimations().forEach(a => a.cancel());
      li.inert = false;
      li.style.filter = ''; li.style.overflow = '';
      li.setAttribute('aria-label', m.texto);
      return li;
    }
    function marcaBusqueda(texto) {
      const q = norm(est.consulta.trim());
      if (!q) return esc(texto);
      const n = norm(texto);
      let out = '', p = 0, i;
      while ((i = n.indexOf(q, p)) > -1) { out += esc(texto.slice(p, i)) + '<mark>' + esc(texto.slice(i, i + q.length)) + '</mark>'; p = i + q.length; }
      return out + esc(texto.slice(p));
    }
    const coincide = m => { const q = norm(est.consulta.trim()); return !q || norm(m.texto).indexOf(q) > -1 || norm(origenTxt(m)).indexOf(q) > -1; };
    const visibles = () => est.mems.filter(coincide);

    function pintaLista() {
      const vis = visibles();
      const frag = document.createDocumentFragment();
      vis.forEach(m => frag.appendChild(fichaEl(m)));
      listaEl.replaceChildren(frag);
      pintaCuenta();
      // vacíos
      const hayMems = est.mems.length > 0;
      vaciaEl.hidden = vis.length > 0;
      if (!vis.length) {
        vaciaEl.innerHTML = '<svg viewBox="0 0 56 56" aria-hidden="true"><path d="M13 8h26a4 4 0 0 1 4 4v34H17a4 4 0 0 1-4-4z"/><path d="M43 14h2a2 2 0 0 1 2 2v28a2 2 0 0 1-2 2H17M20 18h14M20 24h10M20 30h6"/></svg><p class="rm-vacia-t">' +
          (hayMems ? 'Ningún recuerdo coincide con «' + esc(est.consulta.trim()) + '»' : 'Todavía no recuerdo nada de ti') + '</p><p>' +
          (hayMems ? 'Prueba con una sola palabra: «tipos», «viernes», «SQL».' : 'Lo que me cuentes en la conversación («Prefiero…», «Mi equipo…») aparecerá aquí, con su origen.') + '</p>';
      }
      todoEl.disabled = !hayMems;
      subtituloEl.textContent = est.pausada ? 'Memoria en pausa: nada nuevo se guarda' : 'Lo que sé de ti, y de dónde lo saqué';
    }
    function pintaCuenta() {
      const n = est.mems.length, v = visibles().length;
      const txt = est.consulta.trim() ? v + ' de ' + n : String(n);
      const i = cuentaEl.querySelector('i');
      if (i.textContent !== txt) {
        const ya = i.textContent !== '';
        i.textContent = txt;
        if (ya) anima(i, [{ transform: 'translateY(.8em)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: R1.ms, easing: R1.curva });
      }
      if (cuentaMEl) cuentaMEl.textContent = n;
      pieEl.textContent = n === 0 ? 'No hay nada guardado' : n + (n === 1 ? ' recuerdo guardado' : ' recuerdos guardados') + ' en esta página';
    }

    /* FLIP: se mide dónde estaba cada ficha y dónde queda, y se anima la diferencia */
    function flip(mutar, opts) {
      opts = opts || {};
      const antes = new Map();
      if (!quieto()) listaEl.querySelectorAll('.rm-ficha').forEach(li => antes.set(li.dataset.id, li.getBoundingClientRect()));
      mutar();
      if (quieto()) return;
      listaEl.querySelectorAll('.rm-ficha').forEach(li => {
        const id = li.dataset.id, a = antes.get(id), b = li.getBoundingClientRect();
        if (!a) { if (opts.entra === id) anima(li, [{ opacity: 0, transform: 'translateY(-14px) scale(.97)' }, { opacity: 1, transform: 'none' }], { duration: 480, easing: CURVA }); return; }
        const dy = a.top - b.top;
        if (Math.abs(dy) < .5) return;
        anima(li, [{ transform: 'translateY(' + dy + 'px)' }, { transform: 'none' }], { duration: R1.ms + 60, easing: R1.curva });
      });
    }

    /* ── aprender: lo que dices se vuelve una ficha que vuela a la lista ── */
    function envia(texto, opts) {
      opts = opts || {};
      texto = String(texto || '').trim();
      if (!texto || est.ocupado) return false;
      if (est.abierta !== 'hoy') pintaChat('hoy', { cambio: true });
      const c = est.convs.hoy;
      quitaMarco();
      c.mensajes.push({ r: 'u', t: texto });
      const iU = c.mensajes.length - 1;
      const elU = mensajeEl(c, iU);
      mensajesEl.appendChild(elU);
      anima(elU, [{ opacity: 0, transform: 'translateY(14px) scale(.98)' }, { opacity: 1, transform: 'none' }], { duration: R1.ms + 80, easing: R1.curva });
      desplaza(mensajesEl, mensajesEl.scrollHeight, 420);
      est.ocupado = true;
      const hallazgos = detecta(texto);
      let nuevo = null, dup = null;
      for (const hz of hallazgos) {
        const ya = est.mems.find(m => parecido(m.texto, hz.texto));
        if (ya) { dup = dup || ya; continue; }
        nuevo = hz; break;
      }
      let respuesta;
      if (est.pausada && (hallazgos.length)) { respuesta = 'Lo tengo en cuenta en esta conversación, pero la memoria está en pausa: no lo guardaré.'; nuevo = null; dup = null; }
      else if (nuevo) respuesta = 'Anotado: ' + minus(nuevo.texto) + ' Lo verás en «Recuerdo».';
      else if (dup) respuesta = 'Eso ya lo tenía anotado.';
      else respuesta = 'Entendido. Si quieres que lo recuerde, cuéntamelo como una preferencia o un hábito: «Prefiero…», «Mi equipo…».';
      // el asistente «escribe» (tres puntos) y luego su respuesta se va revelando
      tmEnvio.push(esperar(quieto() ? 0 : 300, () => {
        const puntos = h('article', 'rm-msg rm-msg--a rm-msg--puntos');
        puntos.innerHTML = '<div class="rm-msg-c"><div class="rm-msg-r">Asistente</div><div class="rm-puntos"><i></i><i></i><i></i></div></div>';
        mensajesEl.appendChild(puntos);
        anima(puntos, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 300, easing: CURVA });
        desplaza(mensajesEl, mensajesEl.scrollHeight, 300);
        tmEnvio.push(esperar(quieto() ? 0 : 420, () => {
          puntos.remove();
          c.mensajes.push({ r: 'a', t: respuesta });
          const iA = c.mensajes.length - 1;
          const elA = mensajeEl(c, iA);
          mensajesEl.appendChild(elA);
          desplaza(mensajesEl, mensajesEl.scrollHeight, 300);
          revela(elA.querySelector('.rm-msg-t'), respuesta);
          if (nuevo) tmEnvio.push(esperar(quieto() ? 0 : 160, () => aprende(nuevo, iU, elU)));
          else {
            if (dup) tmEnvio.push(esperar(quieto() ? 0 : 200, () => iluminaFicha(dup.id)));
            est.ocupado = false;
          }
          anuncia(respuesta);
        }));
      }));
      return true;
    }
    /* el texto del asistente se va revelando (con movimiento reducido aparece entero) */
    function revela(el, texto) {
      el.textContent = texto;
      if (quieto()) return;
      const n = texto.length;
      el.textContent = '';
      let t0 = null;
      const paso = t => {
        if (t0 == null) t0 = t;
        const k = Math.min(n, Math.floor((t - t0) / 1000 * 95));
        el.textContent = texto.slice(0, k);
        if (k < n) requestAnimationFrame(paso);
      };
      requestAnimationFrame(paso);
    }
    function iluminaFicha(id) {
      const li = fichas.get(id);
      if (!li) return;
      li.scrollIntoView({ block: 'nearest' });
      li.classList.add('es-ilumina');
      anima(li, [{ transform: 'scale(1)' }, { transform: 'scale(1.025)', offset: .3 }, { transform: 'scale(1)' }], { duration: R2.ms, easing: R2.curva });
      esperar(1800, () => li.classList.remove('es-ilumina'));
    }
    function aprende(hz, iU, elU) {
      const c = est.convs.hoy;
      const m = { id: 'n' + (++est.nuevo), texto: hz.texto, origen: { conv: 'hoy', msg: iU, frase: hz.frase }, corregido: false };
      // la frase se subraya en el mensaje: se vuelve a pintar el mensaje con su marca y se dibuja
      est.mems.unshift(m);
      const nuevoMsg = mensajeEl(c, iU);
      elU.replaceWith(nuevoMsg);
      const frase = nuevoMsg.querySelector('.rm-frase[data-mem="' + m.id + '"]');
      if (frase) frase.classList.add('es-dibuja');
      // la ficha entra en la lista (invisible) y las demás se apartan; mientras, una copia vuela desde la frase
      const limpiaBusq = est.consulta.trim() && !coincide(m);
      if (limpiaBusq) { buscarEl.value = ''; est.consulta = ''; }
      listaEl.scrollTop = 0;
      let li;
      flip(() => { pintaLista(); li = fichas.get(m.id); li.classList.add('es-llega'); });
      tmEnvio.push(esperar(quieto() ? 0 : 420, () => {
        vuela(li, frase || nuevoMsg.querySelector('.rm-msg-t'), () => {
          li.classList.remove('es-llega');
          li.classList.add('es-nueva');
          anima(li, [{ transform: 'scale(.96)' }, { transform: 'scale(1.025)', offset: .4 }, { transform: 'scale(1)' }], { duration: R2.ms, easing: R2.curva });
          esperar(2200, () => li.classList.remove('es-nueva'));
          est.ocupado = false;
          notifica('aprender', m);
        });
      }));
      anuncia('Nuevo recuerdo: ' + m.texto);
    }
    /* una copia de la ficha sale de la frase subrayada y cruza hasta su sitio en la lista, con un arco */
    function vuela(li, origenEl, fin) {
      if (quieto() || !li.isConnected || !li.offsetParent) { fin(); return; }
      const dst = li.getBoundingClientRect();
      const src = origenEl.getBoundingClientRect();
      const copia = li.cloneNode(true);
      copia.classList.remove('es-llega');
      copia.classList.add('rm-vuelo');
      copia.style.cssText = 'left:' + dst.left + 'px;top:' + dst.top + 'px;width:' + dst.width + 'px;height:' + dst.height + 'px;';
      raiz.appendChild(copia);
      const sx = lim(Math.min(src.width, 300) / dst.width, .4, .75);
      const x0 = src.left + Math.min(src.width, 260) / 2 - (dst.left + dst.width / 2), y0 = src.top + src.height / 2 - (dst.top + dst.height / 2);
      const arco = -56;
      anima(copia, [
        { transform: 'translate(' + x0 + 'px,' + y0 + 'px) scale(' + sx + ') rotate(-5deg)', opacity: 0 },
        { transform: 'translate(' + x0 * .72 + 'px,' + (y0 * .5 + arco) + 'px) scale(' + (sx + .18) + ') rotate(-3deg)', opacity: 1, offset: .16 },
        { transform: 'translate(' + x0 * .12 + 'px,' + (y0 * .06 + arco * .3) + 'px) scale(1.04) rotate(1deg)', opacity: 1, offset: .74 },
        { transform: 'none', opacity: 1 },
      ], { duration: 940, easing: 'cubic-bezier(.3, .6, .2, 1)', fill: 'forwards' });
      esperar(980, () => { copia.remove(); fin(); });
    }

    /* ── corregir una ficha en su sitio ──────────────────────────────── */
    function corrige(id, nuevo) {
      const m = mem(id), li = fichas.get(id);
      if (!m) return false;
      const aplica = t => {
        t = (t || '').replace(/\s+/g, ' ').trim();
        if (!t || t === m.texto) return false;
        m.texto = t; m.corregido = true;
        if (li) {
          li.querySelector('.rm-texto').innerHTML = est.consulta.trim() ? marcaBusqueda(t) : esc(t);
          li.classList.add('es-corregido', 'es-sella');
          esperar(1700, () => li.classList.remove('es-sella'));
          li.setAttribute('aria-label', t);
        }
        pintaLista();
        anuncia('Recuerdo corregido: ' + t);
        notifica('corregir', m);
        return true;
      };
      if (typeof nuevo === 'string') return aplica(nuevo);
      if (!li || !li.isConnected || li.querySelector('.rm-edita')) return false;
      const p = li.querySelector('.rm-texto');
      const ta = h('textarea', 'rm-edita');
      ta.value = m.texto; ta.rows = 2; ta.spellcheck = false; ta.setAttribute('aria-label', 'Corregir el recuerdo');
      li.classList.add('es-edita');
      p.hidden = true;
      p.after(ta);
      const ajusta = () => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; };
      ajusta(); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
      let listo = false;
      const fin = ok => {
        if (listo) return;
        listo = true;
        const v = ta.value;
        ta.remove(); p.hidden = false; li.classList.remove('es-edita');
        if (ok) aplica(v);
        const b = li.querySelector('.rm-texto'); if (b) b.focus({ preventScroll: true });
      };
      ta.addEventListener('input', ajusta);
      ta.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); fin(true); } else if (e.key === 'Escape') { e.preventDefault(); fin(false); } });
      ta.addEventListener('blur', () => fin(true));
      return true;
    }

    /* ── olvidar: la ficha se deshace en grano y la lista se cierra ─── */
    function disuelve(el, opts, fin) {
      if (quieto() || !defs) { if (fin) fin(); return; }
      const base = defs.querySelector('#rm-grano');
      const f = base.cloneNode(true);
      f.id = 'rm-g' + (++nFiltros);
      f.querySelector('feTurbulence').setAttribute('seed', String(3 + (nFiltros * 11) % 53));
      defs.appendChild(f);
      const umbral = f.querySelector('feFuncA'), desp = f.querySelector('feDisplacementMap');
      const reversa = !!opts.reversa, dur = opts.dur || 760, retardo = opts.retardo || 0;
      const pon = p => { umbral.setAttribute('intercept', (.5 - 26 * (.1 + 1.05 * p)).toFixed(3)); desp.setAttribute('scale', (p * 18).toFixed(2)); };
      el.style.filter = 'url(#' + f.id + ')';
      pon(reversa ? 1 : 0);
      let t0 = null;
      const paso = ts => {
        if (t0 == null) t0 = ts;
        const u = (ts - t0 - retardo) / dur;
        if (u < 0) { requestAnimationFrame(paso); return; }
        const p = reversa ? 1 - lim(u, 0, 1) : lim(u, 0, 1);
        pon(p);
        el.style.setProperty('--rm-sube', (-p * 7).toFixed(2) + 'px');
        if (u < 1) requestAnimationFrame(paso);
        else { el.style.filter = ''; el.style.removeProperty('--rm-sube'); f.remove(); if (fin) fin(); }
      };
      requestAnimationFrame(paso);
    }
    /* el hueco de una ficha que se deshace se cierra: su alto baja a cero y las de abajo suben sin esperar al final */
    function colapsa(li, despues) {
      esperar(despues, () => {
        if (!li.isConnected || !li.classList.contains('es-disuelve')) return;
        const alto = li.offsetHeight;
        li.style.overflow = 'hidden';
        anima(li, [{ height: alto + 'px', marginBottom: '12px', borderWidth: '1px' }, { height: '0px', marginBottom: '0px', borderWidth: '0px' }], { duration: 440, easing: CURVA, fill: 'forwards' });
      });
    }
    function olvida(id) {
      const m = mem(id), li = fichas.get(id);
      if (!m) return false;
      const i = est.mems.indexOf(m);
      est.mems.splice(i, 1);
      est.olvidadas = [{ m, i }];
      quitaSubrayado(m);
      if (li && li.isConnected && !quieto()) {
        li.classList.add('es-disuelve'); li.inert = true;
        disuelve(li, { dur: 780 });
        colapsa(li, 520);
        pintaCuenta();
        esperar(520 + 440, () => { if (!est.mems.includes(m)) pintaLista(); });
      } else pintaLista();
      avisa('Recuerdo olvidado', m.texto, 5000, () => restaura());
      anuncia('Olvidado: ' + m.texto + '. Hay un botón para deshacer');
      notifica('olvidar', m);
      return true;
    }
    function restaura() {
      const o = est.olvidadas;
      if (!o.length) return false;
      est.olvidadas = [];
      const orden = o.slice().sort((a, b) => a.i - b.i);
      orden.forEach(x => est.mems.splice(Math.min(x.i, est.mems.length), 0, x.m));
      cierraAviso();
      const nuevas = new Set(orden.map(x => x.m.id));
      // las fichas vuelven a juntarse (el grano al revés), una tras otra
      flip(() => { pintaLista(); });
      let k = 0;
      orden.forEach(x => {
        const li = fichas.get(x.m.id);
        if (!li) return;
        if (!quieto()) { li.inert = true; disuelve(li, { reversa: true, dur: 640, retardo: k * 110 }, () => { li.inert = false; }); k++; }
      });
      anuncia(orden.length === 1 ? 'Recuerdo recuperado' : orden.length + ' recuerdos recuperados');
      orden.forEach(x => { refrescaSubrayado(x.m); notifica('restaurar', x.m); });
      return nuevas.size > 0;
    }
    function olvidaTodo() {
      if (!est.mems.length) return false;
      const todas = est.mems.map((m, i) => ({ m, i }));
      est.mems = []; est.olvidadas = todas;
      todas.forEach(x => quitaSubrayado(x.m));
      const lis = Array.from(listaEl.querySelectorAll('.rm-ficha'));
      if (quieto() || !lis.length) pintaLista();
      else {
        // en cascada: cada ficha se deshace en grano y, cuando va por la mitad, su hueco se cierra para que las de abajo suban
        lis.forEach((li, k) => { li.classList.add('es-disuelve'); li.inert = true; disuelve(li, { dur: 700, retardo: k * 130 }); colapsa(li, k * 130 + 420); });
        pintaCuenta();
        esperar((lis.length - 1) * 130 + 420 + 440, () => { if (!est.mems.length) pintaLista(); });
      }
      avisa(todas.length + (todas.length === 1 ? ' recuerdo olvidado' : ' recuerdos olvidados'), 'Tienes 10 segundos para deshacerlo', 10000, () => restaura());
      anuncia('Olvidé todo. Tienes diez segundos para deshacerlo');
      todas.forEach(x => notifica('olvidar-todo', x.m));
      return true;
    }
    /* las frases subrayadas de la conversación siguen a la memoria: se van al olvidar y vuelven al restaurar */
    function quitaSubrayado(m) { mensajesEl.querySelectorAll('.rm-frase[data-mem="' + m.id + '"]').forEach(f => f.classList.add('es-olvida')); }
    function refrescaSubrayado() { const c = est.convs[est.abierta]; const y = mensajesEl.scrollTop; mensajesEl.replaceChildren(); c.mensajes.forEach((_, i) => mensajesEl.appendChild(mensajeEl(c, i))); mensajesEl.scrollTop = y; }

    /* ── el aviso con «Deshacer» y su barra de tiempo ───────────────── */
    function avisa(titulo, detalle, ms, deshacer) {
      cierraAviso(true);
      if (avisoAnim) { avisoAnim.cancel(); avisoAnim = null; }
      avisoEl.hidden = false;
      avisoEl.innerHTML = '<span class="rm-aviso-t"><b></b><small></small></span><button type="button" class="rm-aviso-b">Deshacer</button><i class="rm-aviso-barra" style="animation-duration:' + ms + 'ms"></i>';
      avisoEl.querySelector('b').textContent = titulo;
      avisoEl.querySelector('small').textContent = detalle;
      avisoEl.querySelector('.rm-aviso-b').addEventListener('click', () => { const f = aviso && aviso.f; cierraAviso(); if (f) f(); });
      anima(avisoEl, [{ opacity: 0, transform: 'translateY(16px) scale(.97)' }, { opacity: 1, transform: 'none' }], { duration: R1.ms, easing: R1.curva });
      aviso = { f: deshacer, tm: esperar(ms, () => { est.olvidadas = []; cierraAviso(); }) };
    }
    function cierraAviso(sinAnim) {
      if (!aviso && avisoEl.hidden) return;
      if (aviso) clearTimeout(aviso.tm);
      aviso = null;
      if (sinAnim || quieto()) { avisoEl.hidden = true; return; }
      avisoAnim = anima(avisoEl, [{ opacity: 1 }, { opacity: 0, transform: 'translateY(10px)' }], { duration: 220, easing: 'ease-in', fill: 'forwards' });
      esperar(240, () => { if (!aviso) { avisoEl.hidden = true; if (avisoAnim) { avisoAnim.cancel(); avisoAnim = null; } } });
    }

    /* ── pausar la memoria: una cortina corre sobre la lista ─────────── */
    let tmCortina = null;
    function pausa(si) {
      si = si == null ? !est.pausada : !!si;
      if (si === est.pausada) return;
      est.pausada = si;
      pausaEl.setAttribute('aria-checked', si ? 'true' : 'false');
      clearTimeout(tmCortina);
      if (si) {
        cortinaEl.hidden = false;
        void cortinaEl.offsetWidth;
        cortinaEl.classList.add('es-cerrada');
        listaEl.inert = true;
        cortinaEl.querySelector('[data-reanuda]').tabIndex = 0;
      } else {
        cortinaEl.classList.remove('es-cerrada');
        listaEl.inert = false;
        tmCortina = esperar(quieto() ? 0 : 900, () => { if (!est.pausada) cortinaEl.hidden = true; });
      }
      subtituloEl.textContent = si ? 'Memoria en pausa: nada nuevo se guarda' : 'Lo que sé de ti, y de dónde lo saqué';
      anuncia(si ? 'Memoria en pausa. No se guardará nada nuevo.' : 'Memoria activa de nuevo.');
      notifica('pausar', null);
    }

    /* ── buscar ──────────────────────────────────────────────────────── */
    function busca(q) {
      buscarEl.value = q;
      est.consulta = q;
      flip(() => pintaLista());
    }

    /* ── eventos ─────────────────────────────────────────────────────── */
    listaEl.addEventListener('click', e => {
      const b = e.target.closest('[data-accion]');
      const li = e.target.closest('.rm-ficha');
      if (!b || !li) return;
      const a = b.dataset.accion, id = li.dataset.id;
      if (a === 'origen') abreOrigen(id);
      else if (a === 'corregir') corrige(id);
      else if (a === 'olvidar') olvida(id);
    });
    listaEl.addEventListener('dblclick', e => { const t = e.target.closest('.rm-texto'); if (t) corrige(t.closest('.rm-ficha').dataset.id); });
    listaEl.addEventListener('keydown', e => {
      const li = e.target.closest && e.target.closest('.rm-ficha');
      if (!li || e.target.closest('.rm-edita') || e.metaKey || e.ctrlKey || e.altKey) return;
      const id = li.dataset.id;
      const todas = Array.from(listaEl.querySelectorAll('.rm-ficha:not(.es-disuelve)'));
      const i = todas.indexOf(li);
      if (e.key === 'ArrowDown' && i < todas.length - 1) { e.preventDefault(); todas[i + 1].querySelector('.rm-texto').focus(); }
      else if (e.key === 'ArrowUp' && i > 0) { e.preventDefault(); todas[i - 1].querySelector('.rm-texto').focus(); }
      else if (e.key === 'Enter' && e.target.matches('.rm-texto')) { e.preventDefault(); corrige(id); }
      else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); const sig = todas[i + 1] || todas[i - 1]; olvida(id); if (sig) esperar(40, () => { const t = sig.querySelector('.rm-texto'); if (t) t.focus({ preventScroll: true }); }); }
      else if (e.key === 'o' || e.key === 'O') { e.preventDefault(); abreOrigen(id); }
    });
    mensajesEl.addEventListener('click', e => { const f = e.target.closest('.rm-frase'); if (f) { const li = fichas.get(f.dataset.mem); if (li) { li.scrollIntoView({ block: 'nearest' }); iluminaFicha(f.dataset.mem); } } });
    tabsEl.addEventListener('click', e => { const b = e.target.closest('[data-conv]'); if (b && b.dataset.conv !== est.abierta) { quitaMarco(); pintaChat(b.dataset.conv, { cambio: true }); } });
    buscarEl.addEventListener('input', () => { est.consulta = buscarEl.value; flip(() => pintaLista()); });
    buscarEl.addEventListener('keydown', e => { if (e.key === 'Escape' && buscarEl.value) { e.preventDefault(); busca(''); } });
    pausaEl.addEventListener('click', () => pausa());
    $('[data-reanuda]').addEventListener('click', () => pausa(false));
    todoEl.addEventListener('click', olvidaTodo);
    componeEl.addEventListener('submit', e => { e.preventDefault(); const t = escribeEl.value; if (envia(t)) escribeEl.value = ''; });
    sugeridasEl.addEventListener('click', e => { const b = e.target.closest('button'); if (b) { escribeEl.value = b.textContent; escribeEl.focus(); } });
    document.addEventListener('keydown', e => {
      const t = e.target;
      const enCampo = t && t.matches && t.matches('input, textarea, select, [contenteditable="true"]');
      if (enCampo || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'r' || e.key === 'R') { e.preventDefault(); reinicia(); }
      else if (e.key === '/') { e.preventDefault(); buscarEl.focus(); }
      else if (e.key === 'p' || e.key === 'P') { if (!(t && t.closest && t.closest('.rm-ficha'))) { e.preventDefault(); pausa(); } }
    });
    window.addEventListener('resize', colocaPestana);
    raiz.querySelectorAll('[data-ver]').forEach(b => b.addEventListener('click', () => {
      ventanaEl.dataset.vista = b.dataset.ver;
      raiz.querySelectorAll('[data-ver]').forEach(x => x.setAttribute('aria-pressed', x === b ? 'true' : 'false'));
      colocaPestana();
    }));

    /* ── entrada y reinicio ──────────────────────────────────────────── */
    function intro() {
      if (quieto()) return;
      listaEl.querySelectorAll('.rm-ficha').forEach((li, i) => anima(li, [{ opacity: 0, transform: 'translateX(26px)' }, { opacity: 1, transform: 'none' }], { duration: 620, delay: 120 + i * 70, easing: CURVA, fill: 'backwards' }));
      raiz.querySelectorAll('.rm-mem-tit > *, .rm-mem-ctl > *').forEach((el, i) => anima(el, [{ opacity: 0, transform: 'translateY(-8px)' }, { opacity: 1, transform: 'none' }], { duration: 500, delay: i * 50, easing: CURVA, fill: 'backwards' }));
    }
    function reinicia() {
      cierraAviso(true);
      carga();
      buscarEl.value = ''; escribeEl.value = '';
      pausaEl.setAttribute('aria-checked', 'false');
      cortinaEl.classList.remove('es-cerrada'); cortinaEl.hidden = true; listaEl.inert = false;
      pintaChat('hoy', { intro: true });
      pintaLista();
      listaEl.scrollTop = 0;
      intro();
      anuncia('Memoria restablecida');
    }
    function estado() {
      return { memorias: est.mems.map(m => ({ id: m.id, texto: m.texto, origen: m.origen.conv + ':' + m.origen.msg, corregido: m.corregido })), pausada: est.pausada, abierta: est.abierta, consulta: est.consulta,
        olvidadas: est.olvidadas.length, mensajes: Object.fromEntries(Object.keys(est.convs).map(k => [k, est.convs[k].mensajes.length])), visibles: visibles().length, ocupado: est.ocupado };
    }

    sugeridasEl.innerHTML = SUGERIDAS.map(s => '<button type="button">' + esc(s) + '</button>').join('');
    carga();
    pintaChat('hoy', { intro: true });
    pintaLista();
    intro();
    esperar(60, colocaPestana);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(colocaPestana);

    const api = { envia, olvida, restaura, olvidaTodo, corrige, pausa, busca, abreOrigen, estado, reinicia };
    raiz.remembranza = api;
    return api;
  }
  Remembranza.detecta = detecta;
  window.Remembranza = Remembranza;
  document.querySelectorAll('[data-remembranza]').forEach(r => Remembranza(r));
})();
