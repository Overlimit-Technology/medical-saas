/* =====================================================================
   Empalme · Moxen
   Un panel de integraciones: tarjetas de conectores genéricos a los lados, un
   núcleo en el centro y cables entre ambos que se tienden al conectar.

   · Cada tarjeta lleva un conector dibujado en línea y un interruptor «Conectar».
     Al pulsarlo, el cable se TIENDE desde la tarjeta hasta el núcleo con un pulso
     en la punta, el estado pasa de «Sin conectar» a «Conectando…» y a «Activa» (un
     punto que se enciende y late), y el núcleo responde con una onda.
   · Si la conexión falla (en el ejemplo, la primera vez del correo) el pulso se
     detiene a mitad de camino, el cable se CORTA con una chispa ámbar y se recoge;
     la tarjeta ofrece «Reintentar».
   · Una tarjeta activa se abre con resorte en su configuración: campos, permisos
     y «Probar conexión», que lanza una señal de IDA Y VUELTA por el cable y muestra
     la latencia («Respuesta en 42 ms» con un ✓ que se dibuja).
   · El buscador y los filtros (Todas, Activas, Sin conectar) atenúan las tarjetas y
     los cables que no coinciden; las cuentas se actualizan solas.
   · Los cables siguen a las tarjetas mientras se mueven: cada cuadro se mide el
     DOM y se rehacen las curvas.

   Cómo se monta (ver index.html):
     <main data-empalme> … </main>
     const e = Empalme(document.querySelector('[data-empalme]'), {
       integraciones: INTEGRACIONES,     // la lista de abajo (seis de ejemplo)
       alCambiar: ({ id, estado, activas }) => {},
     });
     e.conecta('correo');  e.desconecta('correo');  e.abre('webhook');  e.prueba('webhook');  e.estado();

   Qué se personaliza:
   · INTEGRACIONES (más abajo): nombre, descripción, glifo SVG de línea (viewBox 24),
     campos, permisos, la latencia que «mide» la prueba, cuántas veces falla al conectar
     (fallos) y si arranca activa (inicia: 'activa'). Las tarjetas se reparten a
     izquierda y derecha por orden, y el cable de cada una sale de su fila superior.
   · Los colores están al inicio del CSS: --em-carbon, --em-panel, --em-marfil, el
     acento --em-azul y --em-ambar (solo para lo que falla). ?tema=claro los redefine.
   · Sin dependencias, sin Date y sin azar: las chispas salen en direcciones fijas.
   ===================================================================== */
(function () {
  'use strict';

  const reduceMQ = matchMedia('(prefers-reduced-motion: reduce)');
  const lim = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const NS = 'http://www.w3.org/2000/svg';
  const svgEl = (t, at) => { const e = document.createElementNS(NS, t); if (at) Object.keys(at).forEach(k => e.setAttribute(k, at[k])); return e; };
  const easeIO = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  const easeIn = t => t * t * t;
  const escapa = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // un resorte convertido en curva CSS linear(), para lo que se mueve con CSS (el interruptor, la configuración)
  function muelle(k, c) {
    if (!(window.CSS && CSS.supports && CSS.supports('animation-timing-function', 'linear(0, 1)'))) return 'cubic-bezier(.34, 1.4, .64, 1)';
    const pts = [0];
    let x = 0, v = 0, t = 0;
    while (t < 3) {
      v += (k * (1 - x) - c * v) / 240; x += v / 240; t += 1 / 240;
      pts.push(x);
      if (t > .15 && Math.abs(1 - x) < .001 && Math.abs(v) < .01) break;
    }
    const out = [];
    for (let i = 0; i <= 40; i++) out.push(pts[Math.round(i / 40 * (pts.length - 1))].toFixed(4));
    out[40] = '1';
    return 'linear(' + out.join(', ') + ')';
  }

  /* =====================================================================
     Los datos: seis conectores genéricos (sin logos de servicios)
     ===================================================================== */
  const INTEGRACIONES = [
    { id: 'webhook', nombre: 'Webhook', desc: 'Recibe eventos por HTTP', lat: 42, fallos: 0, inicia: 'activa',
      glifo: '<circle cx="12" cy="6.8" r="2.7"/><circle cx="5.8" cy="17.4" r="2.7"/><circle cx="18.2" cy="17.4" r="2.7"/><path d="M10.7 9.2L7.2 15.1M13.3 9.2l3.5 5.9M8.6 17.4h6.8"/>',
      campos: [['URL de destino', 'https://api.ejemplo.dev/eventos'], ['Secreto', '••••••••••••']], permisos: [['Leer', true], ['Escribir', true], ['Eliminar', false]] },
    { id: 'base', nombre: 'Base de datos', desc: 'Lee y escribe tablas', lat: 18, fallos: 0, inicia: 'activa',
      glifo: '<ellipse cx="12" cy="6" rx="7" ry="2.9"/><path d="M5 6v12c0 1.6 3.1 2.9 7 2.9s7-1.3 7-2.9V6M5 12c0 1.6 3.1 2.9 7 2.9s7-1.3 7-2.9"/>',
      campos: [['Servidor', 'db.ejemplo.dev:5432'], ['Base', 'produccion']], permisos: [['Leer', true], ['Escribir', true], ['Eliminar', false]] },
    { id: 'enchufe', nombre: 'Enchufe en vivo', desc: 'Canal persistente de eventos', lat: 31, fallos: 0,
      glifo: '<path d="M9 3.5V8M15 3.5V8M6.5 8h11v3.3a5.5 5.5 0 0 1-11 0zM12 16.8V21"/>',
      campos: [['Canal', 'eventos/en-vivo'], ['Reintentos', '3']], permisos: [['Leer', true], ['Escribir', false]] },
    { id: 'almacen', nombre: 'Almacenamiento', desc: 'Guarda archivos y copias', lat: 67, fallos: 0,
      glifo: '<path d="M3.5 8L12 3.5 20.5 8v8L12 20.5 3.5 16zM3.5 8L12 12.5 20.5 8M12 12.5v8"/>',
      campos: [['Contenedor', 'archivos-publicos'], ['Región', 'sur-1']], permisos: [['Leer', true], ['Escribir', true], ['Eliminar', false]] },
    { id: 'correo', nombre: 'Correo saliente', desc: 'Envía avisos y recibos', lat: 88, fallos: 1,
      glifo: '<rect x="3.5" y="5.5" width="17" height="13" rx="3"/><path d="M4.2 7.6L12 13.4l7.8-5.8"/>',
      campos: [['Servidor SMTP', 'smtp.ejemplo.dev'], ['Remitente', 'hola@estudio.dev']], permisos: [['Enviar', true], ['Plantillas', false]] },
    { id: 'cola', nombre: 'Cola de mensajes', desc: 'Procesa tareas en segundo plano', lat: 24, fallos: 0,
      glifo: '<path d="M4 6.5h11M4 12h8M4 17.5h11"/><path d="M17.5 14.6l3 2.9-3 2.9M20.5 17.5H15"/>',
      campos: [['Cola', 'tareas-largas'], ['Concurrencia', '4']], permisos: [['Leer', true], ['Escribir', true]] },
  ];
  const TEXTO_ESTADO = { libre: 'Sin conectar', conectando: 'Conectando…', activa: 'Activa', error: 'Sin respuesta' };
  const STUB = 36;                                      // el largo del cable que asoma de una tarjeta desconectada, en px
  const ANGULOS = [-.62, 0, .62];                       // dónde engancha cada cable en el aro del núcleo (rad)
  const ICONO_CHEV = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9.5l6 6 6-6"/></svg>';
  const ICONO_OK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5.5 12.5l4.2 4.2 8.8-9.2" pathLength="1"/></svg>';

  /* =====================================================================
     El componente
     ===================================================================== */
  function Empalme(raiz, opciones) {
    const o = Object.assign({ integraciones: INTEGRACIONES, alCambiar: null }, opciones);
    const $ = s => raiz.querySelector(s);
    const lienzo = $('[data-lienzo]'), cables = $('[data-cables]'), colIzq = $('[data-col-izq]'), colDer = $('[data-col-der]'), nucleo = $('[data-nucleo]'), nucleoTxt = $('[data-nucleo-txt]'),
      cuentaEl = $('[data-cuenta]'), buscaEl = $('[data-busca]'), filtrosEl = $('[data-filtros]'), vivo = $('[data-vivo]');
    const reduce = () => reduceMQ.matches;
    const avisa = s => { vivo.textContent = ''; vivo.textContent = s; };
    const relojes = new Set();
    const luego = (fn, ms) => { const id = setTimeout(() => { relojes.delete(id); fn(); }, ms); relojes.add(id); return id; };
    raiz.style.setProperty('--em-muelle', muelle(220, 15));

    /* ── construir las tarjetas y sus cables ─────────────────────────── */
    const T = o.integraciones.map((d, i) => ({ d, i, lado: i % 2 ? 'der' : 'izq', pos: Math.floor(i / 2), estado: 'libre', abierta: false, ext: 0, intentos: 0, tl: null, pulso: null, resp: '' }));
    T.forEach(t => {
      const d = t.d, id = 'em-' + d.id;
      const art = document.createElement('article');
      art.className = 'em-tarjeta'; art.dataset.id = d.id; art.style.setProperty('--k', t.i);
      art.innerHTML =
        '<div class="em-t-fila">' +
          '<span class="em-t-icono" aria-hidden="true"><svg viewBox="0 0 24 24">' + d.glifo + '</svg></span>' +
          '<div class="em-t-txt"><h2 class="em-t-nom">' + escapa(d.nombre) + '</h2><p class="em-t-desc">' + escapa(d.desc) + '</p></div>' +
          '<button class="em-inter" type="button" role="switch" aria-checked="false" aria-label="Conectar ' + escapa(d.nombre) + '"><span class="em-inter-txt">Conectar</span><span class="em-inter-pista"><i class="em-inter-pomo"></i></span></button>' +
        '</div>' +
        '<div class="em-t-estado">' +
          '<span class="em-est"><i><b class="em-latido"></b></i><span data-est-txt>' + TEXTO_ESTADO.libre + '</span></span>' +
          '<button class="em-accion" type="button" data-config aria-expanded="false" aria-controls="' + id + '-cfg" hidden>Configurar ' + ICONO_CHEV + '</button>' +
          '<button class="em-accion em-accion-error" type="button" data-reintentar hidden>Reintentar</button>' +
        '</div>' +
        '<div class="em-config" id="' + id + '-cfg" role="group" aria-label="Configuración de ' + escapa(d.nombre) + '"><div class="em-config-in"><div class="em-config-cont">' +
          '<div class="em-campos">' + d.campos.map((c, k) => '<label class="em-campo"><span>' + escapa(c[0]) + '</span><input type="text" value="' + escapa(c[1]) + '" spellcheck="false" autocomplete="off" aria-label="' + escapa(c[0]) + '"></label>').join('') + '</div>' +
          '<p class="em-perm-tit">Permisos</p>' +
          '<div class="em-perms">' + d.permisos.map(p => '<button class="em-perm" type="button" aria-pressed="' + p[1] + '"><i><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5.5 12.5l4.2 4.2 8.8-9.2"/></svg></i>' + escapa(p[0]) + '</button>').join('') + '</div>' +
          '<div class="em-prueba"><button class="em-b" type="button" data-prueba><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h5l2-5 3 10 2-5h4"/></svg><span data-prueba-txt>Probar conexión</span></button><span class="em-resp" data-resp aria-live="polite"></span></div>' +
        '</div></div></div>';
      (t.lado === 'izq' ? colIzq : colDer).appendChild(art);
      t.el = art; t.inter = art.querySelector('.em-inter'); t.estTxt = art.querySelector('[data-est-txt]');
      t.cfg = art.querySelector('.em-config'); t.cfg.inert = true; t.btnCfg = art.querySelector('[data-config]'); t.btnRe = art.querySelector('[data-reintentar]'); t.btnPrueba = art.querySelector('[data-prueba]'); t.pruebaTxt = art.querySelector('[data-prueba-txt]'); t.resp = art.querySelector('[data-resp]');

      // el cable: un tramo gris que asoma, el azul que se tiende, un flujo de puntos y los dos puertos
      const g = svgEl('g', { class: 'em-cable-g' });
      t.base = svgEl('path', { class: 'em-cable-base' }); t.vivo = svgEl('path', { class: 'em-cable-vivo' }); t.flujo = svgEl('path', { class: 'em-cable-flujo' });
      t.p0 = svgEl('circle', { class: 'em-puerto', r: 5 }); t.p1 = svgEl('circle', { class: 'em-puerto', r: 5 }); t.pEnchufe = svgEl('circle', { class: 'em-puerto', r: 4 });
      t.pul = svgEl('circle', { class: 'em-pulso', r: 4.4 }); t.est1 = svgEl('circle', { class: 'em-estela', r: 3.4 }); t.est2 = svgEl('circle', { class: 'em-estela', r: 2.4 });
      g.append(t.base, t.vivo, t.flujo, t.pEnchufe, t.p0, t.p1, t.est2, t.est1, t.pul);
      cables.appendChild(g); t.g = g; t.L = 1; t.fase = 0;
      t.pul.style.opacity = 0; t.est1.style.opacity = 0; t.est2.style.opacity = 0;
    });
    // las chispas: un puñado de rayitas ámbar que salen en direcciones fijas
    const gChispas = svgEl('g'); cables.appendChild(gChispas);
    const chispas = [];
    for (let k = 0; k < 12; k++) { const l = svgEl('line', { class: 'em-chispa' }); l.style.opacity = 0; gChispas.appendChild(l); chispas.push({ l, x: 0, y: 0, vx: 0, vy: 0, vida: 0 }); }
    const destello = svgEl('circle', { r: 6, fill: 'var(--em-ambar)' }); destello.style.opacity = 0; gChispas.appendChild(destello);
    let destelloT = 0, destelloX = 0, destelloY = 0;
    function chispa(x, y) {
      chispas.forEach((c, k) => { const a = k * (Math.PI * 2 / 12) + .35, v = 170 + (k % 3) * 70; c.x = x; c.y = y; c.vx = Math.cos(a) * v; c.vy = Math.sin(a) * v; c.vida = .6 + (k % 2) * .12; });
      destelloT = .4; destelloX = x; destelloY = y;
    }

    /* ── la actividad: un registro que se escribe con cada cambio (el reloj es un contador, sin Date) ─ */
    const logEl = $('[data-log]');
    let reloj = 9 * 3600 + 40 * 60 + 52, nLog = 0;
    const dos = n => String(n).padStart(2, '0');
    function registra(nombre, texto, tipo, nuevo) {
      reloj += 3 + (nLog++ % 4) * 2;
      const li = document.createElement('li');
      li.className = (tipo === 'ok' ? 'is-ok ' : tipo === 'mal' ? 'is-mal ' : '') + (nuevo === false || reduce() ? '' : 'is-nuevo');
      li.innerHTML = '<time>' + dos(Math.floor(reloj / 3600) % 24) + ':' + dos(Math.floor(reloj / 60) % 60) + ':' + dos(reloj % 60) + '</time><span><b>' + escapa(nombre) + '</b> ' + escapa(texto) + '</span>';
      logEl.appendChild(li);
      while (logEl.children.length > 4) logEl.removeChild(logEl.firstChild);
    }
    registra('webhook', '✓ 200', 'ok', false); registra('base', '✓ 18 ms', 'ok', false); registra('webhook', '✓ 200', 'ok', false);

    /* ── el núcleo, el contador y el estado de cada tarjeta ──────────── */
    const activas = () => T.filter(t => t.estado === 'activa').length;
    function ping() {
      if (reduce()) return;
      nucleo.classList.remove('is-ping'); void nucleo.offsetWidth; nucleo.classList.add('is-ping');
      luego(() => nucleo.classList.remove('is-ping'), 950);
    }
    function ponNucleo() {
      const n = activas();
      nucleo.classList.toggle('is-vivo', n > 0);
      nucleoTxt.textContent = n + (n === 1 ? ' activa' : ' activas');
      cuentaEl.innerHTML = T.length + ' disponibles · <b>' + n + (n === 1 ? ' activa' : ' activas') + '</b>';
    }
    function ponTarjeta(t) {
      const e = t.estado;
      t.el.classList.toggle('is-activa', e === 'activa'); t.el.classList.toggle('is-conectando', e === 'conectando'); t.el.classList.toggle('is-error', e === 'error');
      t.estTxt.textContent = t.probando ? 'Probando…' : TEXTO_ESTADO[e];
      t.inter.setAttribute('aria-checked', String(e === 'activa')); t.inter.setAttribute('aria-busy', String(e === 'conectando')); t.inter.disabled = e === 'conectando';
      t.btnCfg.hidden = e !== 'activa'; t.btnRe.hidden = e !== 'error';
      t.p0.classList.toggle('is-vivo', e === 'activa' || e === 'conectando'); t.p0.classList.toggle('is-error', e === 'error');
      t.base.style.stroke = e === 'error' ? 'var(--em-ambar)' : '';
      t.pEnchufe.classList.toggle('is-error', e === 'error');
      if (e !== 'activa' && t.abierta) abre(t, false);
      ponNucleo(); ponFiltros(); aplicaFiltro();
    }

    /* ── conectar, desconectar y reintentar ──────────────────────────── */
    function conecta(t) {
      if (t.estado === 'conectando' || t.estado === 'activa') return;
      const falla = t.intentos < t.d.fallos;
      t.intentos++;
      t.estado = 'conectando'; t.probando = false;
      t.tl = { tipo: falla ? 'falla' : 'conecta', t: 0 };
      if (reduce()) { t.tl = null; finConecta(t, !falla); return; }
      ponTarjeta(t); avisa('Conectando ' + t.d.nombre + '…'); despierta();
    }
    function finConecta(t, ok) {
      t.estado = ok ? 'activa' : 'error';
      t.ext = ok ? 1 : 0; t.tl = null; t.pulso = null;
      if (ok) { ping(); if (!t.arranque) { avisa(t.d.nombre + ' activa.'); registra(t.d.id, '✓ ' + t.d.lat + ' ms', 'ok'); } t.arranque = false; } else avisa(t.d.nombre + ' no responde. Puedes reintentar.');
      ponTarjeta(t); emite(t); despierta();
    }
    function desconecta(t) {
      if (t.estado !== 'activa') return;
      t.estado = 'libre'; t.probando = false;
      if (t.abierta) abre(t, false);
      t.tl = reduce() ? null : { tipo: 'recoge', t: 0, de: t.ext };
      if (reduce()) t.ext = 0;
      ponTarjeta(t); avisa(t.d.nombre + ' desconectada.'); registra(t.d.id, '· cerrada', 'neutro'); emite(t); despierta();
    }
    T.forEach(t => {
      // pasar el cursor (o el foco) sobre una tarjeta resalta su cable
      const res = si => t.g.classList.toggle('is-resalta', si);
      t.el.addEventListener('pointerenter', () => res(true)); t.el.addEventListener('pointerleave', () => res(false));
      t.el.addEventListener('focusin', () => res(true)); t.el.addEventListener('focusout', () => res(false));
      t.inter.addEventListener('click', () => { if (t.estado === 'activa') desconecta(t); else conecta(t); });
      t.btnRe.addEventListener('click', () => conecta(t));
      t.btnCfg.addEventListener('click', () => abre(t));
    });

    /* ── la configuración se abre con resorte; los cables siguen a las tarjetas ─ */
    let layoutAnim = 0;
    function abre(t, si) {
      si = si === undefined ? !t.abierta : si;
      if (si && t.estado !== 'activa') return;
      if (si === t.abierta) return;
      t.abierta = si;
      t.el.classList.toggle('is-abierta', si); t.cfg.inert = !si;
      t.btnCfg.setAttribute('aria-expanded', String(si));
      layoutAnim = 1.1; despierta();
    }

    /* ── probar la conexión: una señal que va al núcleo y vuelve ─────── */
    T.forEach(t => t.btnPrueba.addEventListener('click', () => {
      if (t.estado !== 'activa' || t.probando) return;
      t.probando = true; t.btnPrueba.disabled = true; t.pruebaTxt.textContent = 'Probando…';
      t.resp.classList.remove('is-ok'); t.resp.textContent = '';
      t.tl = reduce() ? null : { tipo: 'prueba', t: 0, pingueado: false };
      ponTarjeta(t); avisa('Probando la conexión de ' + t.d.nombre + '…');
      if (reduce()) finPrueba(t); else despierta();
    }));
    function finPrueba(t) {
      t.probando = false; t.tl = null; t.pulso = null;
      t.btnPrueba.disabled = false; t.pruebaTxt.textContent = 'Probar conexión';
      t.resp.innerHTML = ICONO_OK + 'Respuesta en <b data-ms>' + t.d.lat + ' ms</b>'; t.resp.classList.add('is-ok');
      registra(t.d.id, '✓ eco ' + t.d.lat + ' ms', 'ok'); ponTarjeta(t); avisa('Respuesta de ' + t.d.nombre + ' en ' + t.d.lat + ' milisegundos.');
    }
    // los permisos son interruptores de verdad
    T.forEach(t => t.el.querySelectorAll('.em-perm').forEach(b => b.addEventListener('click', () => b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true')))));

    /* ── buscador y filtros ──────────────────────────────────────────── */
    const filtro = { q: '', est: 'todas' };
    const FILTROS = [{ id: 'todas', nombre: 'Todas' }, { id: 'activas', nombre: 'Activas' }, { id: 'libres', nombre: 'Sin conectar' }];
    const pildora = document.createElement('i'); pildora.className = 'em-f-pildora'; pildora.setAttribute('aria-hidden', 'true'); filtrosEl.appendChild(pildora);
    const fbtn = FILTROS.map((f, k) => {
      const b = document.createElement('button');
      b.className = 'em-filtro'; b.type = 'button'; b.dataset.est = f.id; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(f.id === filtro.est)); b.tabIndex = f.id === filtro.est ? 0 : -1;
      b.innerHTML = '<span>' + f.nombre + '</span><i></i>';
      filtrosEl.appendChild(b); return b;
    });
    const cuenta = f => f === 'todas' ? T.length : f === 'activas' ? T.filter(t => t.estado === 'activa').length : T.filter(t => t.estado !== 'activa').length;
    const prev = {};
    function ponFiltros() {
      fbtn.forEach(b => {
        const n = cuenta(b.dataset.est), i = b.querySelector('i');
        if (prev[b.dataset.est] !== n) { i.textContent = n; if (prev[b.dataset.est] !== undefined && !reduce()) { b.classList.remove('is-sube'); void b.offsetWidth; b.classList.add('is-sube'); } prev[b.dataset.est] = n; }
      });
      muevePildora(false);
    }
    function muevePildora(anima) {
      const on = fbtn.find(b => b.getAttribute('aria-checked') === 'true');
      if (!on || !on.offsetWidth) return;
      if (!anima) pildora.style.transition = 'none';
      pildora.style.width = on.offsetWidth + 'px'; pildora.style.transform = 'translateX(' + (on.offsetLeft - 4) + 'px)';
      if (!anima) { void pildora.offsetWidth; pildora.style.transition = 'transform .6s var(--em-muelle), width .4s'; }
    }
    pildora.style.transition = 'transform .6s var(--em-muelle), width .4s';
    function aplicaFiltro() {
      const q = filtro.q.trim().toLowerCase();
      let n = 0;
      T.forEach(t => {
        const coincideQ = !q || (t.d.nombre + ' ' + t.d.desc).toLowerCase().indexOf(q) > -1;
        const coincideE = filtro.est === 'todas' || (filtro.est === 'activas' ? t.estado === 'activa' : t.estado !== 'activa');
        const si = coincideQ && coincideE;
        if (si) n++;
        t.el.classList.toggle('is-apagada', !si); t.g.classList.toggle('is-apagada', !si);
      });
      return n;
    }
    function cambiaEstado(id, enfoca) {
      if (id === filtro.est) return;
      filtro.est = id;
      fbtn.forEach(b => { const on = b.dataset.est === id; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; if (on && enfoca) b.focus(); });
      muevePildora(true);
      const n = aplicaFiltro(); avisa('Mostrando ' + n + ' de ' + T.length + ' integraciones.');
    }
    fbtn.forEach((b, i) => {
      b.addEventListener('click', () => cambiaEstado(b.dataset.est));
      b.addEventListener('keydown', ev => {
        const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[ev.key];
        if (!d) return;
        ev.preventDefault(); cambiaEstado(fbtn[(i + d + fbtn.length) % fbtn.length].dataset.est, true);
      });
    });
    buscaEl.addEventListener('input', () => { filtro.q = buscaEl.value; const n = aplicaFiltro(); clearTimeout(buscaEl._t); buscaEl._t = luego(() => avisa('Mostrando ' + n + ' de ' + T.length + ' integraciones.'), 500); });

    function emite(t) { if (typeof o.alCambiar === 'function') o.alCambiar({ id: t.d.id, estado: t.estado, activas: activas() }); }

    /* =====================================================================
       Los cables: geometría medida del DOM, tendido, pulso, flujo y chispas
       ===================================================================== */
    let flujoT = 0;
    function geometria() {
      if (!cables.getClientRects().length) return false;
      const lr = lienzo.getBoundingClientRect(), nr = nucleo.getBoundingClientRect();
      const cx = nr.left + nr.width / 2 - lr.left, cy = nr.top + nr.height / 2 - lr.top, R = nr.width / 2 - 14;
      T.forEach(t => {
        const r = t.el.getBoundingClientRect(), s = t.lado === 'izq' ? -1 : 1;
        const x0 = (t.lado === 'izq' ? r.right : r.left) - lr.left, y0 = r.top - lr.top + 41;
        const a = ANGULOS[t.pos % 3];
        const x1 = cx + s * R * Math.cos(a), y1 = cy + R * Math.sin(a), xm = (x0 + x1) / 2;
        const d = 'M' + x0.toFixed(1) + ' ' + y0.toFixed(1) + 'C' + xm.toFixed(1) + ' ' + y0.toFixed(1) + ' ' + xm.toFixed(1) + ' ' + y1.toFixed(1) + ' ' + x1.toFixed(1) + ' ' + y1.toFixed(1);
        t.x0 = x0; t.y0 = y0; t.x1 = x1; t.y1 = y1;
        if (t.d_ !== d) { t.d_ = d; t.base.setAttribute('d', d); t.vivo.setAttribute('d', d); t.flujo.setAttribute('d', d); t.L = t.base.getTotalLength(); }
      });
      return true;
    }
    function dibujaCable(t, dt, geo) {
      const L = t.L, grande = 1e5;
      // la línea de tiempo del cable
      const tl = t.tl;
      if (tl) {
        tl.t += dt;
        if (tl.tipo === 'conecta') {
          const u = lim(tl.t / .95, 0, 1); t.ext = easeIO(u); t.pulso = { p: t.ext, fuerza: 1 };
          if (u >= 1) { t.pulso = null; finConecta(t, true); }
        } else if (tl.tipo === 'falla') {
          if (tl.t < .6) { const u = lim(tl.t / .6, 0, 1); t.ext = .56 * easeIO(u); t.pulso = { p: t.ext, fuerza: 1 }; }
          else {
            if (!tl.corte) { tl.corte = true; if (geo) { const p = t.vivo.getPointAtLength(L * t.ext); chispa(p.x, p.y); } t.pulso = null; t.estado = 'error'; ponTarjeta(t); avisa(t.d.nombre + ' no responde. Puedes reintentar.'); registra(t.d.id, '✕ timeout', 'mal'); emite(t); }
            const u = lim((tl.t - .6) / .5, 0, 1); t.ext = .56 * (1 - easeIn(u));
            if (u >= 1) { t.ext = 0; t.tl = null; }
          }
        } else if (tl.tipo === 'recoge') {
          const u = lim(tl.t / .55, 0, 1); t.ext = tl.de * (1 - easeIn(u));
          if (u >= 1) { t.ext = 0; t.tl = null; }
        } else if (tl.tipo === 'prueba') {
          // ida (0 – .55 s), onda en el núcleo, vuelta (.55 – 1.1 s) y la latencia
          if (tl.t < .55) t.pulso = { p: easeIO(tl.t / .55), dir: 1 };
          else if (tl.t < 1.1) { if (!tl.pingueado) { tl.pingueado = true; ping(); } t.pulso = { p: 1 - easeIO((tl.t - .55) / .55), dir: -1 }; }
          else { t.pulso = null; finPrueba(t); }
        }
      }
      if (!geo) return;
      const vis = L * t.ext, hay = t.ext > .003;
      t.base.setAttribute('stroke-dasharray', STUB + ' ' + grande);
      t.vivo.setAttribute('stroke-dasharray', (hay ? Math.max(.01, vis) : 0) + ' ' + grande);
      t.vivo.style.opacity = hay ? 1 : 0;
      t.base.style.opacity = hay && t.ext > STUB / L ? 0 : 1;
      t.flujo.style.opacity = t.estado === 'activa' && t.ext > .98 && !reduce() ? 1 : 0;
      t.flujo.setAttribute('stroke-dashoffset', (-flujoT * 26).toFixed(1));
      // los puertos y el enchufe abierto del tramo gris
      t.p0.setAttribute('cx', t.x0); t.p0.setAttribute('cy', t.y0);
      t.p1.setAttribute('cx', t.x1); t.p1.setAttribute('cy', t.y1);
      t.p1.classList.toggle('is-vivo', t.estado === 'activa'); t.p1.style.opacity = t.estado === 'activa' || t.ext > .985 ? 1 : 0;
      const e = t.base.getPointAtLength(Math.min(STUB, L));
      t.pEnchufe.setAttribute('cx', e.x.toFixed(1)); t.pEnchufe.setAttribute('cy', e.y.toFixed(1)); t.pEnchufe.style.opacity = hay || t.estado === 'activa' ? 0 : 1;
      if (t.pulso) {
        // el pulso y una estela de dos puntos que lo siguen por el cable
        const pos = (u, el, op) => { const p = t.vivo.getPointAtLength(lim(L * u, 0, L)); el.setAttribute('cx', p.x.toFixed(1)); el.setAttribute('cy', p.y.toFixed(1)); el.style.opacity = op; };
        const dir = t.pulso.dir || 1, back = 26 / Math.max(1, L);
        pos(t.pulso.p, t.pul, 1); pos(t.pulso.p - dir * back, t.est1, .55); pos(t.pulso.p - dir * back * 2, t.est2, .28);
      } else { t.pul.style.opacity = 0; t.est1.style.opacity = 0; t.est2.style.opacity = 0; }
    }
    function dibujaChispas(dt) {
      let viva = false;
      chispas.forEach(c => {
        if (c.vida <= 0) { c.l.style.opacity = 0; return; }
        c.vida -= dt; viva = true;
        c.x += c.vx * dt; c.y += c.vy * dt; c.vx *= .95; c.vy *= .95;
        c.l.setAttribute('x1', c.x.toFixed(1)); c.l.setAttribute('y1', c.y.toFixed(1)); c.l.setAttribute('x2', (c.x - c.vx * .075).toFixed(1)); c.l.setAttribute('y2', (c.y - c.vy * .075).toFixed(1));
        c.l.style.opacity = lim(c.vida * 2.4, 0, 1);
      });
      if (destelloT > 0) { destelloT -= dt; viva = true; destello.setAttribute('cx', destelloX); destello.setAttribute('cy', destelloY); destello.setAttribute('r', (6 + (.4 - destelloT) * 70).toFixed(1)); destello.style.opacity = lim(destelloT * 2.4, 0, .75); } else destello.style.opacity = 0;
      return viva;
    }

    /* ── el bucle ────────────────────────────────────────────────────── */
    let raf = 0, previo = 0;
    function cuadro(ms) {
      raf = 0;
      if (document.hidden) return;
      const dt = previo ? Math.min(.1, (ms - previo) / 1000) : 0;
      previo = ms;
      flujoT += dt;
      if (layoutAnim > 0) layoutAnim -= dt;
      let trabaja = layoutAnim > 0 || !previo;
      const geo = geometria();
      T.forEach(t => { dibujaCable(t, dt, geo); if (t.tl || t.pulso) trabaja = true; });
      if (dibujaChispas(dt)) trabaja = true;
      const flujo = !reduce() && T.some(t => t.estado === 'activa');
      if (trabaja || flujo || !dt) raf = requestAnimationFrame(cuadro);
    }
    function despierta() { if (!raf) { previo = 0; raf = requestAnimationFrame(cuadro); } }
    document.addEventListener('visibilitychange', () => { previo = 0; if (!document.hidden) despierta(); });
    if (window.ResizeObserver) new ResizeObserver(() => { layoutAnim = Math.max(layoutAnim, .1); muevePildora(false); despierta(); }).observe(lienzo);

    /* ── al empezar: las que arrancan activas tienden su cable ───────── */
    ponNucleo(); ponFiltros();
    T.forEach(t => {
      if (t.d.inicia === 'activa') {
        t.estado = 'activa'; t.ext = 1;
        if (!reduce()) { t.ext = 0; t.tl = { tipo: 'conecta', t: -.45 - t.i * .12 }; t.estado = 'conectando'; t.arranque = true; }
      }
      ponTarjeta(t);
    });
    if (!reduce()) raiz.classList.add('is-entra'), luego(() => raiz.classList.remove('is-entra'), 1700);
    ponNucleo(); ponFiltros(); muevePildora(false);
    if (document.fonts) document.fonts.ready.then(() => { muevePildora(false); layoutAnim = .2; despierta(); });
    despierta();

    return {
      conecta: id => { const t = T.find(x => x.d.id === id); if (t) conecta(t); },
      desconecta: id => { const t = T.find(x => x.d.id === id); if (t) desconecta(t); },
      abre: id => { const t = T.find(x => x.d.id === id); if (t) abre(t, true); },
      prueba: id => { const t = T.find(x => x.d.id === id); if (t) t.btnPrueba.click(); },
      estado: () => T.map(t => ({ id: t.d.id, estado: t.estado })),
    };
  }

  window.Empalme = Empalme;
})();
