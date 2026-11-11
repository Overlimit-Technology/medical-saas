/* =====================================================================
   Anzuelo · Moxen
   Una portada que cambia según el enlace por el que llegas: el titular, la foto y el botón salen de unas reglas que se leen
   («si la campaña es escap* entonces Escapada»), y un panel dice qué llegó, qué reglas se miraron y cuál ganó. Las reglas son filas
   que se editan y se ordenan arrastrando (la primera que coincide gana); la tabla de enlaces de prueba es el examen: cada ✓ azul mar
   dice que ese enlace abre la variante que se esperaba, y se vuelve ✗ coral si reordenas las reglas y el resultado cambia.
   La portada es la de un hotel pequeño, pero sirve igual para una tienda, un curso o un evento.

   Funciona de verdad (nada está simulado, salvo el origen, que se puede fingir con ?ref=):
   · `URLSearchParams` lee `utm_campaign`, `utm_source`, `ref` y `lang` de la dirección. «Abrir» y los enlaces de prueba cambian la
     dirección con `history.pushState` (la barra de arriba es la de esta página y el botón ‹ usa el historial de verdad, con su
     `popstate`); abrir esa misma dirección en una pestaña nueva da la misma portada.
   · `document.referrer`: si no hay `?ref=`, el origen es el host de la página que te envió (vacío si llegaste directo o con
     rel="noreferrer"). `?ref=mapas.ejemplo` finge uno, y el panel dice «simulado».
   · `navigator.languages`: el interruptor «Leer el idioma del navegador» usa la primera lengua cuando el enlace no trae ?lang=;
     está apagado de partida para que la portada de ejemplo no dependa del equipo en que se abra.
   · El motor: cada regla es {campo, operador, valor, variante}; los operadores son «es» (con comodines * y ?), «contiene»,
     «empieza por» y «existe»; se miran todas, de arriba abajo, y gana la primera que coincide (si ninguna, la variante por
     defecto). Las variantes son plantillas (titular, texto, botón, foto) en un solo idioma cada una.
   · La primera llegada de la sesión se guarda en `sessionStorage`; con «Reutilizar la primera llegada» un enlace sin parámetros
     conserva la variante con la que entraste. Las reglas editadas se guardan en `localStorage`.
   · Arrastrar usa Pointer Events (ratón y dedo) y las flechas arriba y abajo sobre el asa; mientras arrastras, la portada y el panel
     ya muestran lo que pasaría con ese orden.

   Cómo se monta (ver index.html): se inicia solo sobre [data-anzuelo]; las variantes y las reglas de partida están en este archivo.
     const a = Anzuelo(document.querySelector('[data-anzuelo]'));
     a.abre('?utm_campaign=escapada');  a.estado();  a.reinicia();
   Teclado: Tab recorre los campos de las reglas; sobre el asa (⋮⋮), ↑ y ↓ mueven la regla; R vuelve a las reglas de partida y limpia
   las pruebas. ?tema=oscuro cambia de paleta y no se pierde al abrir enlaces.
   Qué se personaliza: los colores, al principio de anzuelo.css (--an-azul gana, --an-amarillo coincide, --an-coral falla); las
   variantes, las reglas, los parámetros que se leen y los enlaces de prueba, en CAMPOS, VARIANTES, REGLAS y CASOS de aquí abajo;
   las fotos, en img/. El tiempo sale de las animaciones web, requestAnimationFrame y setTimeout (sin Date para animar); lo que se
   limpia al terminar una animación va con un setTimeout, nunca con `onfinish`. Sin dependencias.
   ===================================================================== */
(function () {
  'use strict';

  const mq = matchMedia('(prefers-reduced-motion: reduce)');
  const quieto = () => mq.matches;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const h = (tag, clase, texto) => { const e = document.createElement(tag); if (clase) e.className = clase; if (texto != null) e.textContent = texto; return e; };
  const lim = (v, a, b) => Math.max(a, Math.min(b, v));
  const SVG = n => '<svg aria-hidden="true"><use href="#an-i-' + n + '"/></svg>';

  /* ── lo que se puede cambiar ───────────────────────────────────────────────────────────────────────────────────── */
  // lo que la portada sabe de quien llega: nombre en las reglas y parámetro de la dirección
  const CAMPOS = [
    { id: 'campana', nombre: 'campaña', param: 'utm_campaign' },
    { id: 'origen', nombre: 'origen', param: 'utm_source' },
    { id: 'referido', nombre: 'referido', param: 'ref' },
    { id: 'idioma', nombre: 'idioma', param: 'lang' }
  ];
  const OPERADORES = [['es', 'es'], ['contiene', 'contiene'], ['empieza', 'empieza por'], ['existe', 'existe']];
  const MAX_REGLAS = 7;
  const HOST = 'hotel.ejemplo';
  // las variantes: una plantilla por cada portada posible (un idioma por plantilla)
  const VARIANTES = {
    inicio: {
      nombre: 'Inicio', lang: 'es', idioma: 'ES', foto: 'hotel-cama', pos: '58% 50%', zoom: 1,
      nav: ['Habitaciones', 'Cómo llegar', 'Contacto'],
      ojo: 'Hotel pequeño · 18 habitaciones', h: 'Un hotel pequeño en el centro, a tu ritmo',
      p: 'Habitaciones tranquilas, desayuno hasta tarde y la estación a cinco minutos.', boton: 'Ver habitaciones',
      datos: ['18 habitaciones', 'Desayuno hasta las 11', 'Estación a 5 minutos']
    },
    escapada: {
      nombre: 'Escapada', lang: 'es', idioma: 'ES', foto: 'carretera-desierto', pos: '50% 62%', zoom: 1,
      nav: ['Habitaciones', 'Cómo llegar', 'Contacto'],
      ojo: 'Escapada de fin de semana', h: 'Desconecta este fin de semana',
      p: 'Sal el viernes y vuelve el domingo sin prisa: salida tardía y desayuno hasta las doce.', boton: 'Reservar la escapada',
      datos: ['Salida a las 16:00', 'Desayuno hasta las 12', 'Aparcamiento en la puerta']
    },
    boletin: {
      nombre: 'Boletín', lang: 'es', idioma: 'ES', foto: 'hotel-cama', pos: '92% 22%', zoom: 1.7,
      nav: ['Habitaciones', 'Cómo llegar', 'Contacto'],
      ojo: 'Para quien nos lee cada mes', h: 'Gracias por leernos',
      p: 'Este mes, quien reserva directo desde el boletín estrena antes la habitación del patio.', boton: 'Ver la habitación del patio',
      datos: ['Habitación del patio', 'Reserva directa', 'Cancelación gratuita']
    },
    ciudad: {
      nombre: 'Ciudad', lang: 'es', idioma: 'ES', foto: 'ciudad-atardecer', pos: '78% 40%', zoom: 1,
      nav: ['Habitaciones', 'Cómo llegar', 'Contacto'],
      ojo: 'Cerca de todo', h: 'Cerca de todo, sin coche',
      p: 'Museos, mercado y estación a un paseo: dejas la maleta y ya estás en la ciudad.', boton: 'Ver cómo llegar',
      datos: ['Mercado a 3 minutos', 'Museos a pie', 'Estación a 5 minutos']
    },
    ingles: {
      nombre: 'Inglés', lang: 'en', idioma: 'EN', foto: 'hotel-cama', pos: '58% 50%', zoom: 1,
      nav: ['Rooms', 'Getting here', 'Contact'],
      ojo: 'Small hotel · 18 rooms', h: 'A small hotel, at your pace',
      p: 'Quiet rooms, breakfast until late and the train station five minutes away.', boton: 'See rooms',
      datos: ['18 rooms', 'Breakfast until 11', 'Station 5 minutes away']
    }
  };
  // las reglas de partida: la primera que coincide gana; si ninguna, la variante por defecto
  const REGLAS = [
    { campo: 'origen', op: 'es', valor: 'boletin', variante: 'boletin' },
    { campo: 'campana', op: 'es', valor: 'escap*', variante: 'escapada' },
    { campo: 'referido', op: 'contiene', valor: 'mapas', variante: 'ciudad' },
    { campo: 'idioma', op: 'empieza', valor: 'en', variante: 'ingles' }
  ];
  const DEFECTO = 'inicio';
  // los enlaces de prueba: la dirección y la variante que se espera
  const CASOS = [
    { search: '', esperada: 'inicio' },
    { search: '?utm_campaign=escapada', esperada: 'escapada' },
    { search: '?utm_source=boletin', esperada: 'boletin' },
    { search: '?lang=en', esperada: 'ingles' },
    { search: '?utm_campaign=escapada&lang=en', esperada: 'escapada' },
    { search: '?ref=mapas.ejemplo', esperada: 'ciudad' }
  ];
  const CLAVES = { reglas: 'anzuelo-reglas', primera: 'anzuelo-primera', probados: 'anzuelo-probados', opciones: 'anzuelo-opciones' };

  /* ── el motor: contexto, reglas y variante (no toca el DOM) ───────────────────────────────────────────────────── */
  const guardado = {
    lee(almacen, clave, defecto) { try { const v = almacen.getItem(clave); return v == null ? defecto : JSON.parse(v); } catch (e) { return defecto; } },
    pon(almacen, clave, valor) { try { if (valor == null) almacen.removeItem(clave); else almacen.setItem(clave, JSON.stringify(valor)); } catch (e) { /* modo privado: vale mientras la página está abierta */ } }
  };
  const norm = s => String(s == null ? '' : s).trim().toLowerCase();
  function comodin(patron) {
    return new RegExp('^' + norm(patron).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$');
  }
  const nombreCampo = id => (CAMPOS.find(c => c.id === id) || {}).nombre || id;
  const textoRegla = r => nombreCampo(r.campo) + ' ' + (OPERADORES.find(o => o[0] === r.op) || [0, r.op])[1] + (r.op === 'existe' ? '' : ' ' + (r.valor || '…'));

  /* El contexto de quien llega, desde una dirección. `opc.navegador`: leer navigator.languages si no hay ?lang=. `opc.primera`: si el
     enlace no trae ningún parámetro, usar la primera llegada guardada. Devuelve los valores y de dónde salió cada uno. */
  function leeContexto(search, opc) {
    opc = opc || {};
    const p = new URLSearchParams(search);
    const ctx = { campana: norm(p.get('utm_campaign')), origen: norm(p.get('utm_source')), referido: '', idioma: norm(p.get('lang')) };
    const fuente = { campana: ctx.campana ? 'enlace' : '', origen: ctx.origen ? 'enlace' : '', referido: '', idioma: ctx.idioma ? 'enlace' : '' };
    const ref = norm(p.get('ref'));
    if (ref) { ctx.referido = ref.replace(/^https?:\/\//, '').replace(/\/.*$/, ''); fuente.referido = 'simulado'; }
    else if (opc.leeReferrer && document.referrer) {
      try { ctx.referido = new URL(document.referrer).hostname.toLowerCase(); fuente.referido = 'document.referrer'; } catch (e) { /* referrer ilegible */ }
    }
    const hay = ctx.campana || ctx.origen || ctx.referido || ctx.idioma;
    if (!hay && opc.primera) {
      const q = opc.primera;
      ['campana', 'origen', 'referido', 'idioma'].forEach(k => { ctx[k] = q.ctx[k] || ''; fuente[k] = ctx[k] ? '1.ª llegada' : ''; });
    } else if (!ctx.idioma && opc.navegador && navigator.languages && navigator.languages.length) {
      ctx.idioma = norm(navigator.languages[0]); fuente.idioma = 'navegador';
    }
    return { ctx, fuente, params: !!hay };
  }
  // una regla contra un contexto: { ok, porque }
  function evaluaRegla(r, ctx) {
    const v = ctx[r.campo] || '', n = nombreCampo(r.campo);
    if (r.op === 'existe') return { ok: v !== '', porque: v ? 'llegó «' + v + '»' : 'sin ' + n };
    if (!norm(r.valor)) return { ok: false, porque: 'la regla no tiene valor' };
    if (!v) return { ok: false, porque: 'sin ' + n };
    const q = norm(r.valor);
    const ok = r.op === 'es' ? comodin(q).test(v) : r.op === 'contiene' ? v.includes(q) : r.op === 'empieza' ? v.startsWith(q) : false;
    return { ok, porque: 'llegó «' + v + '»' };
  }
  // todas las reglas, de arriba abajo; gana la primera que coincide
  function elige(reglas, defecto, ctx) {
    const evals = reglas.map(r => evaluaRegla(r, ctx));
    const gana = evals.findIndex(e => e.ok);
    return { evals, gana, variante: gana >= 0 ? reglas[gana].variante : defecto };
  }

  /* ── la interfaz ──────────────────────────────────────────────────────────────────────────────────────────────── */
  function Anzuelo(raiz) {
    const q = (s, r) => (r || raiz).querySelector(s);
    const qa = (s, r) => Array.from((r || raiz).querySelectorAll(s));
    const portada = q('[data-portada]'), urlEl = q('[data-url]'), listaReglas = q('[data-reglas]'), tabla = q('[data-casos]');
    const llegada = q('[data-llegada]'), vistas = q('[data-vistas]'), dicha = q('[data-dicha]'), aviso = q('[data-aviso]'), anzuelo = q('.an-anzuelo');
    const capas = qa('[data-capa]');
    const T = k => q('[data-t="' + k + '"]', portada);

    // el estado: reglas, variante por defecto, opciones, pruebas y la primera llegada
    const e = {
      reglas: (guardado.lee(localStorage, CLAVES.reglas, null) || {}).reglas || REGLAS.map(r => Object.assign({}, r)),
      defecto: (guardado.lee(localStorage, CLAVES.reglas, null) || {}).defecto || DEFECTO,
      opciones: Object.assign({ navegador: false, recordar: false }, guardado.lee(localStorage, CLAVES.opciones, {})),
      probados: guardado.lee(sessionStorage, CLAVES.probados, []),
      primera: guardado.lee(sessionStorage, CLAVES.primera, null),
      variante: null, res: null, ctx: null, n: 0, nMax: 0, tentativa: null, arrastre: null
    };
    e.reglas.forEach((r, i) => { r.id = r.id || 'r' + (i + 1); });
    let idSig = e.reglas.length + 1;
    let paraQuitar = 0, tPica = 0, tAviso = 0;

    const anuncia = t => { aviso.textContent = ''; setTimeout(() => { aviso.textContent = t; }, 30); };
    const guardaReglas = () => guardado.pon(localStorage, CLAVES.reglas, { reglas: e.reglas.map(({ campo, op, valor, variante }) => ({ campo, op, valor, variante })), defecto: e.defecto });
    const optsContexto = () => ({ navegador: e.opciones.navegador, primera: e.opciones.recordar ? e.primera : null, leeReferrer: true });

    /* ── la dirección: normalizar, abrir y volver ───────────────────────────────────────────────────────────── */
    // se conservan los parámetros que lee la portada y ?tema
    function normaliza(search) {
      const p = new URLSearchParams(search), out = new URLSearchParams();
      CAMPOS.forEach(c => { const v = (p.get(c.param) || '').trim(); if (v) out.set(c.param, v); });
      const tema = new URLSearchParams(location.search).get('tema');
      if (tema) out.set('tema', tema);
      const s = out.toString();
      return s ? '?' + s : '';
    }
    // la dirección «de contenido» (sin tema), para comparar con los enlaces de prueba
    function clave(search) {
      const p = new URLSearchParams(search);
      return CAMPOS.map(c => (p.get(c.param) || '').trim() ? c.param + '=' + (p.get(c.param) || '').trim().toLowerCase() : '').filter(Boolean).join('&');
    }
    function abre(search, sinMarcar) {
      const destino = location.pathname + normaliza(search);
      // abrir un enlace que está en la tabla de pruebas cuenta como probarlo
      if (!sinMarcar) { const k = CASOS.findIndex(c => clave(c.search) === clave(search)); if (k >= 0) marca(k); }
      if (destino !== location.pathname + location.search) {
        e.n = (history.state && history.state.n || 0) + 1; e.nMax = e.n;
        history.pushState({ n: e.n }, '', destino);
      }
      aplica(true);
    }
    window.addEventListener('popstate', () => { e.n = (history.state && history.state.n) || 0; aplica(true); });

    /* ── aplicar: lee la dirección, elige la variante y lo pinta todo ───────────────────────────────────────── */
    function aplica(anima, tentativa) {
      const lec = leeContexto(location.search, optsContexto());
      // la primera llegada de la sesión: la primera dirección con parámetros
      if (lec.params && !e.primera && !tentativa) {
        const crudo = leeContexto(location.search, { leeReferrer: true });
        e.primera = { ctx: crudo.ctx, search: clave(location.search) };
        guardado.pon(sessionStorage, CLAVES.primera, e.primera);
      }
      const reglas = tentativa || e.reglas;
      e.tentativa = tentativa || null;
      const res = elige(reglas, e.defecto, lec.ctx);
      e.ctx = lec; e.res = res;
      pintaPanel(lec, res, reglas);
      pintaReglasEstado(res, reglas);
      if (!tentativa) { pintaUrl(); pintaNav(); }
      if (res.variante !== e.variante) muestra(res.variante, anima && !quieto());
      pintaCasos();
      pintaPie();
    }

    /* ── la barra de direcciones ───────────────────────────────────────────────────────────────────────────── */
    let tokensPrevios = '';
    function pintaUrl() {
      const p = new URLSearchParams(location.search);
      const previos = tokensPrevios ? tokensPrevios.split('|') : [];
      urlEl.textContent = '';
      urlEl.appendChild(h('span', 'u-host', HOST + '/'));
      const pares = [];
      p.forEach((v, k) => pares.push([k, v]));
      if (!pares.length) urlEl.appendChild(h('span', 'u-vacio', 'sin parámetros'));
      else {
        urlEl.appendChild(h('span', 'u-q', '?'));
        pares.forEach(([k, v]) => {
          const leido = CAMPOS.some(c => c.param === k);
          const s = h('span', 'u-par' + (previos.includes(k + '=' + v) ? '' : ' nuevo'));
          s.dataset.lee = leido ? '1' : '0';
          const i = h('i', null, k); s.appendChild(i); s.appendChild(document.createTextNode('=' + v));
          urlEl.appendChild(s);
        });
      }
      tokensPrevios = pares.map(([k, v]) => k + '=' + v).join('|');
      const fuera = q('[data-fuera]'); fuera.href = location.href;
    }
    function pintaNav() {
      q('[data-nav="atras"]').disabled = !(history.state && history.state.n > 0);
      q('[data-nav="adelante"]').disabled = !(history.state && history.state.n < e.nMax);
    }
    q('[data-nav="atras"]').addEventListener('click', () => history.back());
    q('[data-nav="adelante"]').addEventListener('click', () => history.forward());
    q('[data-inicio]').addEventListener('click', () => abre(''));

    /* ── la portada: texto que se relee, foto que sube como una cortina ─────────────────────────────────────── */
    const fotoRuta = id => 'img/' + id + '.jpg';
    Object.keys(VARIANTES).forEach(k => { const im = new Image(); im.src = fotoRuta(VARIANTES[k].foto); });   // precarga: nada parpadea al cambiar
    const PIEZAS = ['ojo', 'h', 'p', 'boton', 'd1', 'd2', 'd3', 'etiqueta', 'idioma', 'nav1', 'nav2', 'nav3'];
    const valorPieza = (v, k) => ({ ojo: v.ojo, h: v.h, p: v.p, boton: v.boton, d1: v.datos[0], d2: v.datos[1], d3: v.datos[2], etiqueta: v.nombre, idioma: v.idioma, nav1: v.nav[0], nav2: v.nav[1], nav3: v.nav[2] })[k];
    let tFoto = 0;
    function ponFoto(v, anima) {
      const activa = capas.find(c => c.dataset.activa === '1') || capas[0], otra = capas.find(c => c !== activa);
      const estilo = c => { c.style.objectPosition = v.pos; c.style.transformOrigin = v.pos; c.style.transform = v.zoom > 1 ? 'scale(' + v.zoom + ')' : 'none'; };
      const igual = activa.getAttribute('src') === fotoRuta(v.foto) && activa.style.objectPosition === v.pos && (activa.style.transform || 'none') === (v.zoom > 1 ? 'scale(' + v.zoom + ')' : 'none');
      if (igual) return;
      if (!anima) { activa.src = fotoRuta(v.foto); estilo(activa); activa.dataset.activa = '1'; otra.dataset.activa = '0'; return; }
      clearTimeout(tFoto);
      capas.forEach(c => c.getAnimations().forEach(a => a.cancel()));
      otra.src = fotoRuta(v.foto); estilo(otra);
      otra.style.zIndex = '2'; otra.style.opacity = '1';
      // la cortina: la foto nueva sube desde abajo y la vieja queda detrás hasta que termina
      const animacion = otra.animate([{ clipPath: 'inset(100% 0 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], { duration: 640, easing: 'cubic-bezier(.22,1,.36,1)' });
      tFoto = setTimeout(() => {
        animacion.cancel();
        activa.dataset.activa = '0'; otra.dataset.activa = '1'; otra.style.zIndex = ''; otra.style.opacity = '';
      }, 660);
    }
    function muestra(id, anima) {
      const v = VARIANTES[id];
      if (!v) return;
      portada.dataset.variante = id; portada.lang = v.lang;
      e.variante = id;
      ponFoto(v, anima);
      PIEZAS.forEach((k, i) => {
        const pieza = T(k), nuevo = valorPieza(v, k);
        if (!pieza) return;
        if (!anima) { pieza.textContent = nuevo; return; }
        if (pieza.textContent === nuevo) return;
        const fuera = pieza.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-9px)' }], { duration: 150, delay: Math.min(i, 6) * 28, easing: 'ease-in', fill: 'forwards' });
        setTimeout(() => {
          pieza.textContent = nuevo;
          fuera.cancel();
          pieza.animate([{ opacity: 0, transform: 'translateY(11px)' }, { opacity: 1, transform: 'none' }], { duration: 480, easing: 'cubic-bezier(.22,1,.36,1)' });
        }, 150 + Math.min(i, 6) * 28);
      });
      if (anima) { anzuelo.dataset.pica = '1'; clearTimeout(tPica); tPica = setTimeout(() => { delete anzuelo.dataset.pica; }, 850); }
    }

    /* ── el panel «Por qué ves esto» ───────────────────────────────────────────────────────────────────────── */
    function pintaPanel(lec, res, reglas) {
      llegada.textContent = '';
      CAMPOS.forEach(c => {
        const v = lec.ctx[c.id], d = h('div'), dt = h('dt', null, c.nombre), dd = h('dd', null, v || '—');
        d.dataset.hay = v ? '1' : '0';
        if (lec.fuente[c.id]) dt.appendChild(h('small', null, lec.fuente[c.id]));
        d.title = v ? c.nombre + ' = ' + v + ' (' + (lec.fuente[c.id] || '') + ')' : 'Sin ' + c.nombre;
        d.appendChild(dt); d.appendChild(dd); llegada.appendChild(d);
      });
      vistas.textContent = '';
      reglas.forEach((r, i) => {
        const ev = res.evals[i], li = h('li');
        const estado = i === res.gana ? 'gana' : ev.ok ? 'coincide' : 'no';
        li.dataset.v = estado;
        li.appendChild(h('span', 'v-n', String(i + 1)));
        const t = h('span', 'v-t'); t.appendChild(document.createTextNode(nombreCampo(r.campo) + ' ' + (OPERADORES.find(o => o[0] === r.op) || [0, r.op])[1] + ' '));
        if (r.op !== 'existe') t.appendChild(h('em', null, r.valor || '…'));
        t.appendChild(document.createTextNode(' → ' + (VARIANTES[r.variante] || { nombre: '?' }).nombre));
        li.appendChild(t);
        li.appendChild(h('span', 'v-e', estado === 'gana' ? 'Gana · ' + ev.porque : estado === 'coincide' ? 'Coincide, pero va después de la ' + (res.gana + 1) : 'No · ' + ev.porque));
        vistas.appendChild(li);
      });
      const d = h('li'); d.dataset.v = 'defecto'; d.dataset.gana = res.gana < 0 ? '1' : '0';
      d.appendChild(h('span', 'v-n', '·'));
      d.appendChild(h('span', 'v-t', 'Por defecto → ' + VARIANTES[e.defecto].nombre));
      d.appendChild(h('span', 'v-e', res.gana < 0 ? 'Ninguna regla coincidió' : 'No hizo falta'));
      vistas.appendChild(d);
      dicha.textContent = '';
      if (res.gana >= 0) {
        const r = reglas[res.gana];
        dicha.appendChild(h('b', null, 'Regla ' + (res.gana + 1) + ': ' + textoRegla(r)));
        dicha.appendChild(document.createTextNode(' → ' + VARIANTES[res.variante].nombre));
      } else dicha.appendChild(document.createTextNode('Ninguna regla coincide: variante por defecto, ' + VARIANTES[res.variante].nombre));
    }
    function pintaPie() {
      const l = navigator.languages && navigator.languages.length ? navigator.languages[0] : navigator.language || '—';
      q('[data-lenguas]').textContent = l;
      q('[data-primera]').textContent = e.primera ? (e.primera.search || 'sin parámetros') : 'ninguna aún';
      qa('[data-opt]').forEach(c => { c.checked = !!e.opciones[c.dataset.opt]; });
    }
    qa('[data-opt]').forEach(c => c.addEventListener('change', () => {
      e.opciones[c.dataset.opt] = c.checked;
      guardado.pon(localStorage, CLAVES.opciones, e.opciones);
      aplica(true);
    }));

    /* ── las reglas: filas editables que se ordenan arrastrando ─────────────────────────────────────────────── */
    function opcionesVar(sel, actual) {
      Object.keys(VARIANTES).forEach(k => { const o = h('option', null, VARIANTES[k].nombre); o.value = k; if (k === actual) o.selected = true; sel.appendChild(o); });
    }
    function filaRegla(r, i) {
      const li = h('li', 'an-regla'); li.dataset.id = r.id;
      const asa = h('button', 'an-asa'); asa.type = 'button'; asa.innerHTML = SVG('asa');
      asa.setAttribute('aria-label', 'Mover la regla ' + (i + 1) + ': arrastra, o usa las flechas arriba y abajo');
      const n = h('span', 'an-n', String(i + 1));
      const campo = h('select', 'an-r-campo'); campo.setAttribute('aria-label', 'Campo de la regla ' + (i + 1));
      CAMPOS.forEach(c => { const o = h('option', null, c.nombre); o.value = c.id; if (c.id === r.campo) o.selected = true; campo.appendChild(o); });
      const op = h('select', 'an-r-op'); op.setAttribute('aria-label', 'Operador de la regla ' + (i + 1));
      OPERADORES.forEach(o => { const x = h('option', null, o[1]); x.value = o[0]; if (o[0] === r.op) x.selected = true; op.appendChild(x); });
      const valor = h('input', 'an-r-valor'); valor.type = 'text'; valor.value = r.valor; valor.placeholder = 'valor, con * de comodín'; valor.spellcheck = false; valor.autocomplete = 'off';
      valor.setAttribute('aria-label', 'Valor de la regla ' + (i + 1)); valor.disabled = r.op === 'existe';
      const vr = h('select', 'an-r-var'); vr.setAttribute('aria-label', 'Variante de la regla ' + (i + 1)); opcionesVar(vr, r.variante);
      const quita = h('button', 'an-quita'); quita.type = 'button'; quita.innerHTML = SVG('cruz'); quita.setAttribute('aria-label', 'Quitar la regla ' + (i + 1));
      li.append(asa, n, h('span', 'an-si', 'si'), campo, op, valor, h('span', 'an-flecha', '→'), vr, quita);
      campo.addEventListener('change', () => { r.campo = campo.value; cambio(); });
      op.addEventListener('change', () => { r.op = op.value; valor.disabled = r.op === 'existe'; cambio(); });
      valor.addEventListener('input', () => { r.valor = valor.value; cambio(); });
      vr.addEventListener('change', () => { r.variante = vr.value; cambio(); });
      quita.addEventListener('click', () => { e.reglas = e.reglas.filter(x => x !== r); pintaReglas(); cambio(); anuncia('Regla quitada.'); });
      asa.addEventListener('pointerdown', ev => empiezaArrastre(ev, li, asa));
      asa.addEventListener('keydown', ev => {
        if (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown') return;
        ev.preventDefault();
        mueve(e.reglas.indexOf(r), e.reglas.indexOf(r) + (ev.key === 'ArrowUp' ? -1 : 1), true);
      });
      return li;
    }
    function filaDefecto() {
      const li = h('li', 'an-regla an-regla-defecto'); li.dataset.id = 'defecto';
      const vr = h('select', 'an-r-var'); vr.setAttribute('aria-label', 'Variante por defecto'); opcionesVar(vr, e.defecto);
      li.append(h('span', null, 'Si ninguna coincide →'), vr);
      vr.addEventListener('change', () => { e.defecto = vr.value; cambio(); });
      return li;
    }
    function pintaReglas() {
      listaReglas.textContent = '';
      e.reglas.forEach((r, i) => listaReglas.appendChild(filaRegla(r, i)));
      listaReglas.appendChild(filaDefecto());
      q('[data-add]').disabled = e.reglas.length >= MAX_REGLAS;
    }
    // los marcadores de cada fila (gana, coincide) sin volver a pintar los campos
    function pintaReglasEstado(res, reglas) {
      const filas = $$('.an-regla:not(.an-regla-defecto)', listaReglas);
      if (filas.length !== reglas.length) return;
      filas.forEach(f => {
        const i = reglas.findIndex(r => r.id === f.dataset.id);          // por id: al arrastrar, el orden de las filas no es el de las reglas
        f.dataset.estado = i < 0 ? 'no' : i === res.gana ? 'gana' : res.evals[i].ok ? 'coincide' : 'no';
      });
      const d = q('.an-regla-defecto', listaReglas); if (d) d.dataset.estado = res.gana < 0 ? 'gana' : 'no';
    }
    // algo cambió en las reglas: se guarda y se vuelve a elegir (las pruebas ya hechas se vuelven a calificar)
    function cambio() { guardaReglas(); aplica(true); }

    // FLIP: cada fila viaja desde donde estaba hasta donde queda
    function reordena(desde, hasta) {
      const antes = {}; $$('.an-regla:not(.an-regla-defecto)', listaReglas).forEach(f => { antes[f.dataset.id] = f.getBoundingClientRect().top; });
      const [r] = e.reglas.splice(desde, 1); e.reglas.splice(hasta, 0, r);
      pintaReglas();
      $$('.an-regla:not(.an-regla-defecto)', listaReglas).forEach(f => {
        const dy = (antes[f.dataset.id] || 0) - f.getBoundingClientRect().top;
        if (dy && !quieto()) f.animate([{ transform: 'translateY(' + dy + 'px)' }, { transform: 'none' }], { duration: 300, easing: 'cubic-bezier(.22,1,.36,1)' });
      });
      return r;
    }
    function mueve(desde, hasta, teclado) {
      if (hasta < 0 || hasta >= e.reglas.length || hasta === desde) return;
      const r = reordena(desde, hasta);
      cambio();
      if (teclado) { const asa = q('.an-regla[data-id="' + r.id + '"] .an-asa', listaReglas); if (asa) asa.focus(); }
      anuncia('Regla movida a la posición ' + (hasta + 1) + ' de ' + e.reglas.length + '.');
    }

    function empiezaArrastre(ev, li, asa) {
      if (ev.button !== 0 && ev.pointerType === 'mouse') return;
      const filas = $$('.an-regla:not(.an-regla-defecto)', listaReglas);
      const i = filas.indexOf(li), paso = filas[1] ? filas[1].offsetTop - filas[0].offsetTop : 48;
      ev.preventDefault();
      try { asa.setPointerCapture(ev.pointerId); } catch (x) { /* sin captura */ }
      li.classList.add('arrastra');
      e.arrastre = { li, i, t: i, filas, paso, y0: ev.clientY };
      const mueveA = m => {
        const a = e.arrastre; if (!a) return;
        const dy = lim(m.clientY - a.y0, -a.i * a.paso, (a.filas.length - 1 - a.i) * a.paso);
        a.li.style.transform = 'translateY(' + dy + 'px)';
        const t = lim(Math.round(a.i + dy / a.paso), 0, a.filas.length - 1);
        if (t === a.t) return;
        a.t = t;
        a.filas.forEach((f, k) => {
          if (f === a.li) return;
          f.style.transform = k > a.i && k <= t ? 'translateY(' + (-a.paso) + 'px)' : k < a.i && k >= t ? 'translateY(' + a.paso + 'px)' : '';
        });
        // lo que pasaría con este orden, a la vista antes de soltar
        const orden = e.reglas.slice(); const [x] = orden.splice(a.i, 1); orden.splice(t, 0, x);
        aplica(true, orden);
        pintaNumeros(orden);
      };
      const suelta = () => {
        const a = e.arrastre; if (!a) return;
        asa.removeEventListener('pointermove', mueveA); asa.removeEventListener('pointerup', suelta); asa.removeEventListener('pointercancel', suelta);
        e.arrastre = null;
        a.li.style.transition = 'transform .22s cubic-bezier(.22,1,.36,1)';
        a.li.style.transform = 'translateY(' + (a.t - a.i) * a.paso + 'px)';
        setTimeout(() => {
          const [r] = e.reglas.splice(a.i, 1); e.reglas.splice(a.t, 0, r);
          e.tentativa = null;
          pintaReglas(); cambio();
          if (a.t !== a.i) anuncia('Regla movida a la posición ' + (a.t + 1) + ' de ' + e.reglas.length + '.');
        }, quieto() ? 0 : 230);
      };
      asa.addEventListener('pointermove', mueveA); asa.addEventListener('pointerup', suelta); asa.addEventListener('pointercancel', suelta);
    }
    // mientras se arrastra, los números de las filas siguen al orden tentativo
    function pintaNumeros(orden) {
      orden.forEach((r, k) => { const f = q('.an-regla[data-id="' + r.id + '"] .an-n', listaReglas); if (f) f.textContent = String(k + 1); });
    }

    q('[data-add]').addEventListener('click', () => {
      if (e.reglas.length >= MAX_REGLAS) return;
      const r = { id: 'r' + (idSig++), campo: 'campana', op: 'es', valor: '', variante: 'escapada' };
      e.reglas.push(r); pintaReglas();
      const f = q('.an-regla[data-id="' + r.id + '"]', listaReglas); f.classList.add('entra');
      const v = q('.an-r-valor', f); if (v) v.focus();
      cambio(); anuncia('Regla añadida al final.');
    });
    q('[data-restablece]').addEventListener('click', () => { restablece(); anuncia('Reglas de partida.'); });
    function restablece() {
      e.reglas = REGLAS.map((r, i) => Object.assign({ id: 'r' + (i + 1) }, r)); idSig = e.reglas.length + 1; e.defecto = DEFECTO;
      pintaReglas(); cambio();
    }

    /* ── los enlaces de prueba: la tabla de casos ──────────────────────────────────────────────────────────── */
    const vigentes = () => e.tentativa || e.reglas;          // mientras arrastras, las reglas son las del orden que estás probando
    function resultadoCaso(c) { return elige(vigentes(), e.defecto, leeContexto(c.search, {}).ctx).variante; }   // sin interruptores: el enlace solo
    function estadoCaso(i) { return e.probados.includes(i) ? (resultadoCaso(CASOS[i]) === CASOS[i].esperada ? 'ok' : 'mal') : 'pend'; }
    function construyeTabla() {
      tabla.textContent = '';
      CASOS.forEach((c, i) => {
        const li = h('li'), b = h('button', 'an-caso'); b.type = 'button'; b.dataset.i = String(i);
        b.setAttribute('aria-label', 'Abrir el enlace de prueba ' + (i + 1) + ': ' + (c.search || 'sin parámetros') + ', se espera ' + VARIANTES[c.esperada].nombre);
        const u = h('span', 'c-url');
        if (!c.search) u.appendChild(h('i', null, 'sin parámetros'));
        else u.textContent = c.search.replace(/^\?/, '');
        b.append(h('span', 'c-n', String(i + 1)), u, h('span', 'c-fl', '→'), h('span', 'c-esp', VARIANTES[c.esperada].nombre));
        const es = h('span', 'c-es'); es.innerHTML = '<svg aria-hidden="true"><use href="#an-i-tilde"/></svg>'; b.appendChild(es);
        b.addEventListener('click', () => { abre(c.search); anuncia('Enlace ' + (i + 1) + ' abierto: ' + VARIANTES[e.res.variante].nombre + '.'); });
        li.appendChild(b); tabla.appendChild(li);
      });
    }
    function marca(i) { if (!e.probados.includes(i)) { e.probados.push(i); guardado.pon(sessionStorage, CLAVES.probados, e.probados); } }
    function pintaCasos() {
      const actual = clave(location.search);
      let ok = 0;
      qa('.an-caso', tabla).forEach((b, i) => {
        const s = estadoCaso(i); b.dataset.estado = s; if (s === 'ok') ok++;
        b.setAttribute('aria-current', String(clave(CASOS[i].search) === actual));
        const us = b.querySelector('use'); if (us) us.setAttribute('href', '#an-i-' + (s === 'mal' ? 'cruz' : 'tilde'));
      });
      const c = q('[data-cuenta]'); const antes = c.textContent;
      c.textContent = ok + ' de ' + CASOS.length; c.dataset.completo = ok === CASOS.length ? '1' : '0';
      if (ok === CASOS.length && antes !== c.textContent) { anzuelo.dataset.pica = '1'; clearTimeout(tPica); tPica = setTimeout(() => { delete anzuelo.dataset.pica; }, 850); }
    }
    // «Probar los seis»: cada enlace pasa por las reglas de ahora, uno tras otro
    let tProbar = [];
    function probarTodos() {
      tProbar.forEach(clearTimeout); tProbar = [];
      qa('.an-caso', tabla).forEach(b => { delete b.dataset.prueba; });
      e.probados = []; guardado.pon(sessionStorage, CLAVES.probados, e.probados); pintaCasos();
      CASOS.forEach((c, i) => {
        tProbar.push(setTimeout(() => {
          const b = qa('.an-caso', tabla)[i]; b.dataset.prueba = '1';
          marca(i); pintaCasos();
          tProbar.push(setTimeout(() => { delete b.dataset.prueba; }, 260));
        }, quieto() ? 0 : 150 + i * 170));
      });
    }
    q('[data-probar]').addEventListener('click', probarTodos);

    // el constructor: arma el enlace con lo que escribes y lo abre en la propia portada
    q('[data-constructor]').addEventListener('submit', ev => {
      ev.preventDefault();
      const f = ev.target, p = new URLSearchParams();
      [['utm_campaign', 'campana'], ['utm_source', 'origen'], ['ref', 'referido'], ['lang', 'idioma']].forEach(([param, nombre]) => { const v = f.elements[nombre].value.trim(); if (v) p.set(param, v); });
      abre(p.toString() ? '?' + p.toString() : '');
    });

    /* ── reinicio y arranque ────────────────────────────────────────────────────────────────────────────────── */
    function reinicia() {
      tProbar.forEach(clearTimeout); tProbar = [];
      qa('.an-caso', tabla).forEach(b => { delete b.dataset.prueba; });
      if (document.activeElement && document.activeElement !== document.body && document.activeElement.blur && !raiz.contains(document.activeElement.closest('input, select'))) document.activeElement.blur();
      e.probados = []; e.primera = null; e.opciones = { navegador: false, recordar: false };
      guardado.pon(sessionStorage, CLAVES.probados, null); guardado.pon(sessionStorage, CLAVES.primera, null); guardado.pon(localStorage, CLAVES.opciones, null);
      restablece(); abre('', true);
      anuncia('Todo como al empezar.');
    }
    document.addEventListener('keydown', ev => {
      if ((ev.key === 'r' || ev.key === 'R') && !ev.ctrlKey && !ev.metaKey && !ev.altKey && !/^(INPUT|TEXTAREA|SELECT)$/.test((ev.target || {}).tagName || '')) reinicia();
    });

    e.n = (history.state && history.state.n) || 0; e.nMax = e.n;
    if (history.state == null) history.replaceState({ n: 0 }, '');
    construyeTabla(); pintaReglas(); aplica(false);

    return {
      abre, reinicia,
      estado() {
        return {
          variante: e.res.variante, regla: e.res.gana + 1, reglas: e.reglas.map(r => textoRegla(r) + ' → ' + r.variante), ctx: e.ctx.ctx, fuente: e.ctx.fuente,
          casos: CASOS.map((c, i) => estadoCaso(i)), search: location.search, primera: e.primera, dicha: dicha.textContent
        };
      },
      elige: search => elige(e.reglas, e.defecto, leeContexto(search, {}).ctx).variante
    };
  }

  window.Anzuelo = Anzuelo;
  window.AnzueloMotor = { leeContexto, evaluaRegla, elige };
  const raiz = document.querySelector('[data-anzuelo]');
  if (raiz) window.anzuelo = Anzuelo(raiz);
})();
