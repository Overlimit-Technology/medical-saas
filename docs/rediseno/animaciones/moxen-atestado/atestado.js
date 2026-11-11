/* =====================================================================
   Atestado · Moxen
   Reportar un fallo desde la propia app: capturar la pantalla, marcarla con recuadros, flechas y zonas pixeladas, y adjuntar
   solo los datos técnicos útiles.

   · Funciona de verdad. La captura es la propia vista: `pintaVista()` recorre el DOM de la app y la pinta en un canvas (fondos,
     bordes, esquinas, sombras, texto palabra por palabra con sus rectángulos reales, iconos SVG con sus estilos calculados);
     así no hay diálogo de permisos. Con la opción `captura: 'pantalla'` (o el botón «Capturar la pestaña real») se usa
     `navigator.mediaDevices.getDisplayMedia()` y se toma un fotograma de la pestaña con los píxeles exactos; el navegador pide
     permiso. Si no existe o se rechaza, queda la vista pintada.
   · Las marcas se dibujan en canvas sobre la captura, en sus píxeles reales: el recuadro (con su número), la flecha (con su
     cabeza, y un fondo oscuro para que se vea sobre cualquier color) y el pixelado, que se calcula promediando cada bloque
     de píxeles (getImageData) y NO se puede deshacer en la imagen exportada: lo de debajo ya no existe. «Tapar datos
     sensibles» busca de verdad correos y teléfonos en el texto de la app (y lo marcado con data-sensible) y pixela sus
     rectángulos. Deshacer, rehacer, quitar marcas, elegir una marca con un clic y borrarla con Supr.
   · Los datos técnicos se leen del navegador: `navigator.userAgent` (navegador y sistema), `innerWidth × innerHeight` y
     `devicePixelRatio`, `navigator.language`, `location` y los últimos errores de la consola, capturados con
     `window.onerror` (evento «error»), `unhandledrejection` y un envoltorio de `console.error` que sigue llamando al original.
     Cada dato es una ficha que se puede quitar antes de enviar; solo viaja lo que queda.
   · «Enviar» compone la imagen con sus marcas, la comprime de verdad (compara PNG con WebP, o JPEG si no hay WebP, con
     `canvas.toDataURL`) y arma el informe (JSON). Aquí no se manda a ningún sitio: `alEnviar(informe, blob)` es el gancho para
     tu servidor y la tarjeta enseña lo que se habría enviado. Esc vuelve a la app sin perder lo marcado: la captura, las
     marcas y lo escrito quedan de borrador hasta enviar o descartar.
   · Accesible: el taller es un diálogo no modal con foco en la herramienta; las herramientas son un grupo de radios con
     teclas R, A y P; ⌘Z deshace; el estado se anuncia en una zona viva; con movimiento reducido no hay vuelos ni destellos.

   Montaje (se inicia solo sobre [data-atestado]; la app a reportar lleva [data-app] y el botón [data-reportar]):
     const a = Atestado(document.querySelector('[data-atestado]'), {
       captura: 'vista',             // 'vista' (pinta el DOM) | 'pantalla' (getDisplayMedia)
       direccion: null,              // texto de la ficha «Página» si no quieres enseñar location
       esc: 2,                       // resolución de la captura pintada (2 = el doble de píxeles)
       alEnviar: (informe, blob) => {},
     });
     a.abre();  a.cierra();  a.envia();  a.reinicia();  a.estado();
   Utilidades sueltas: Atestado.tecnico(), Atestado.errores(), Atestado.pintaVista(elemento, esc).

   Todo es determinista: sin Date ni azar; el tiempo sale de requestAnimationFrame y setTimeout, los resortes son curvas
   `linear()` de CSS y lo que se limpia al terminar una animación va con un setTimeout, nunca con `onfinish`. Sin dependencias.
   ===================================================================== */
(function () {
  'use strict';

  const mq = matchMedia('(prefers-reduced-motion: reduce)');
  const quieto = () => mq.matches;
  const lim = (v, a, b) => Math.max(a, Math.min(b, v));
  const h = (tag, clase, texto) => { const e = document.createElement(tag); if (clase) e.className = clase; if (texto != null) e.textContent = texto; return e; };
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const anima = (el, kf, op) => (quieto() || !el || !el.animate) ? null : el.animate(kf, op);
  const nf = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });
  const peso = b => b < 1000 ? b + ' B' : b < 1e6 ? nf.format(b / 1e3) + ' KB' : nf.format(b / 1e6) + ' MB';

  /* Un resorte convertido en curva `linear()` de CSS: devuelve la curva y lo que dura. */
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
    return { curva: APOYA ? 'linear(' + out.join(', ') + ')' : 'cubic-bezier(.34, 1.4, .64, 1)', ms: Math.round(t * 1000) };
  }
  const R1 = muelle(300, 19);     // botones y fichas
  const R2 = muelle(150, 20);     // la captura que viaja
  document.documentElement.style.setProperty('--at-r1', R1.curva);

  /* =====================================================================
     1 · Los errores de la consola, capturados de verdad
     ===================================================================== */
  const ERR = [], oyentes = new Set();
  let vigilando = false;
  function registra(tipo, mensaje, fuente, contexto) {
    const ult = ERR[ERR.length - 1];
    if (ult && ult.mensaje === mensaje && ult.fuente === fuente && ult.tipo === tipo) { ult.n++; ult.t = performance.now(); }
    else ERR.push({ tipo, mensaje: String(mensaje).slice(0, 400), fuente, contexto: contexto ? String(contexto).slice(0, 200) : '', n: 1, t: performance.now() });
    if (ERR.length > 30) ERR.shift();
    oyentes.forEach(f => f());
  }
  /* «archivo.js:123» de la primera línea de una pila que lo traiga */
  function fuenteDe(stack, saltar) {
    const lineas = String(stack || '').split('\n').slice(saltar || 0);
    for (let i = 0; i < lineas.length; i++) { const m = /([\w.-]+\.(?:m?js|html)):(\d+):\d+/.exec(lineas[i]); if (m) return m[1] + ':' + m[2]; }
    return '';
  }
  const textoDe = a => { if (a instanceof Error) return (a.name || 'Error') + ': ' + a.message; if (typeof a === 'string') return a; try { return JSON.stringify(a); } catch (e) { return String(a); } };
  function vigila() {
    if (vigilando) return;
    vigilando = true;
    const original = console.error;
    console.error = function () {
      try {
        const args = Array.prototype.slice.call(arguments), err = args.find(a => a instanceof Error);
        /* con un Error de por medio, lo que importa es «TipoDeError: mensaje»; el resto es contexto */
        const contexto = args.filter(a => a !== err).map(textoDe).join(' ');
        registra('consola', err ? textoDe(err) : contexto, err ? fuenteDe(err.stack) : fuenteDe(new Error().stack, 2), contexto && err ? contexto : '');
      } catch (e) { /* vigilar nunca estorba */ }
      return original.apply(console, arguments);
    };
    window.addEventListener('error', e => {
      if (typeof ErrorEvent !== 'undefined' && e instanceof ErrorEvent) registra('error', e.message, e.filename ? e.filename.split('/').pop().split('?')[0] + ':' + e.lineno : '');
    });
    window.addEventListener('unhandledrejection', e => registra('promesa', 'Promesa rechazada: ' + textoDe(e.reason), ''));
  }
  vigila();
  const hace = t => { const s = Math.max(0, Math.round((performance.now() - t) / 1000)); return s < 60 ? 'hace ' + s + ' s' : 'hace ' + Math.round(s / 60) + ' min'; };

  /* =====================================================================
     2 · Datos técnicos
     ===================================================================== */
  function navegador() {
    const ua = navigator.userAgent;
    let n = 'Navegador', v = '', m;
    if ((m = /Edg\/(\d+)/.exec(ua))) { n = 'Edge'; v = m[1]; }
    else if ((m = /OPR\/(\d+)/.exec(ua))) { n = 'Opera'; v = m[1]; }
    else if ((m = /Firefox\/(\d+)/.exec(ua))) { n = 'Firefox'; v = m[1]; }
    else if ((m = /(?:Chrome|CriOS)\/(\d+)/.exec(ua))) { n = 'Chrome'; v = m[1]; }
    else if ((m = /Version\/(\d+).*Safari/.exec(ua))) { n = 'Safari'; v = m[1]; }
    const so = /Windows NT/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad|iPod/.test(ua) ? 'iOS' : /Mac OS X/.test(ua) ? 'macOS' : /CrOS/.test(ua) ? 'ChromeOS' : /Linux/.test(ua) ? 'Linux' : '';
    return { nombre: n, version: v, sistema: so, texto: n + (v ? ' ' + v : '') + (so ? ' · ' + so : '') };
  }
  const corta = (s, n) => s.length <= n ? s : s.slice(0, Math.ceil(n * .4)) + '…' + s.slice(-Math.floor(n * .55));
  function paginaTexto(op) {
    if (op && op.direccion) return op.direccion;
    const p = location.pathname.split('/').filter(Boolean);
    return location.host + (p.length > 2 ? '/…/' + p.slice(-2).join('/') : location.pathname) + location.search + location.hash;
  }
  /* las fichas: lo que se puede adjuntar, cada una con su clave */
  function tecnico(op) {
    const nav = navegador(), dpr = window.devicePixelRatio || 1;
    const errs = ERR.slice(-4);
    return [
      { k: 'navegador', t: 'Navegador', v: nav.texto, dato: { nombre: nav.nombre, version: nav.version, sistema: nav.sistema, userAgent: navigator.userAgent } },
      { k: 'pantalla', t: 'Pantalla', v: window.innerWidth + ' × ' + window.innerHeight + ' · ' + nf.format(dpr) + '×', dato: { ventana: [window.innerWidth, window.innerHeight], monitor: [screen.width, screen.height], dpr } },
      { k: 'idioma', t: 'Idioma', v: navigator.language || '—', dato: { idioma: navigator.language, idiomas: Array.from(navigator.languages || []) } },
      { k: 'pagina', t: 'Página', v: corta(paginaTexto(op), 44), mono: true, dato: { direccion: op && op.direccion ? op.direccion : location.href, titulo: document.title } },
      { k: 'errores', t: 'Consola', v: errs.length ? errs.length + (errs.length === 1 ? ' error reciente' : ' errores recientes') : 'Sin errores', err: errs.length > 0, dato: errs.map(e => ({ tipo: e.tipo, mensaje: e.mensaje, contexto: e.contexto || undefined, fuente: e.fuente, veces: e.n, hace: hace(e.t) })) },
    ];
  }

  /* =====================================================================
     3 · Pintar la vista en un canvas (sin permisos)
     ===================================================================== */
  const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/;
  const TELEF = /(?:\+\d{1,3}[ -]?)?\d{3}[ -]\d{3}[ -]\d{4}\b/;
  async function pintaVista(raiz, escala) {
    const R = raiz.getBoundingClientRect();
    const W = Math.round(R.width), H = Math.round(R.height);
    const c = document.createElement('canvas');
    c.width = Math.round(W * escala); c.height = Math.round(H * escala);
    const g = c.getContext('2d');
    g.scale(escala, escala);
    const sens = [];
    const num = v => parseFloat(v) || 0;
    const sinColor = col => !col || col === 'transparent' || /rgba\(\s*\d+,\s*\d+,\s*\d+,\s*0\s*\)/.test(col);
    const trazo = (x, y, w, hh, r) => {
      const rr = Math.max(0, Math.min(r, w / 2, hh / 2));
      g.beginPath();
      if (g.roundRect) g.roundRect(x, y, w, hh, rr);
      else { g.moveTo(x + rr, y); g.arcTo(x + w, y, x + w, y + hh, rr); g.arcTo(x + w, y + hh, x, y + hh, rr); g.arcTo(x, y + hh, x, y, rr); g.arcTo(x, y, x + w, y, rr); g.closePath(); }
    };
    const rectRel = b => ({ x: b.left - R.left, y: b.top - R.top, w: b.width, h: b.height });

    async function svg(el, cs, x, y, w, hh) {
      const clon = el.cloneNode(true);
      const ori = [el].concat(Array.from(el.querySelectorAll('*'))), cl = [clon].concat(Array.from(clon.querySelectorAll('*')));
      ori.forEach((o, i) => {
        const s = getComputedStyle(o);
        cl[i].setAttribute('style', 'fill:' + s.fill + ';stroke:' + s.stroke + ';stroke-width:' + s.strokeWidth + ';stroke-linecap:' + s.strokeLinecap + ';stroke-linejoin:' + s.strokeLinejoin + ';opacity:' + s.opacity);
      });
      clon.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); clon.setAttribute('width', w); clon.setAttribute('height', hh);
      const img = new Image();
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(clon));
      try { await img.decode(); g.drawImage(img, x, y, w, hh); } catch (e) { /* un icono que no carga no rompe la captura */ }
    }

    async function visita(el, alfa) {
      if (el.nodeType !== 1 || el.hasAttribute('data-atestado-ignora')) return;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') return;
      const op = alfa * (cs.opacity === '' ? 1 : +cs.opacity);
      if (op <= 0.01) return;
      const b = el.getBoundingClientRect(), x = b.left - R.left, y = b.top - R.top, w = b.width, hh = b.height;
      if (el.hasAttribute('data-sensible')) { const rg0 = document.createRange(); rg0.selectNodeContents(el); const q0 = rectRel(rg0.getBoundingClientRect()); if (q0.w > 0) sens.push({ x: q0.x, y: q0.y, w: q0.w, h: q0.h, por: 'marcado' }); }
      const r = num(cs.borderTopLeftRadius);
      g.save(); g.globalAlpha = op;
      if (el.tagName.toLowerCase() === 'svg') { await svg(el, cs, x, y, w, hh); g.restore(); return; }
      /* fondo, con su sombra */
      if (!sinColor(cs.backgroundColor) && w > 0 && hh > 0) {
        const sh = /^(rgba?\([^)]*\))\s+(-?[\d.]+)px\s+(-?[\d.]+)px\s+([\d.]+)px/.exec(cs.boxShadow || '');
        g.save();
        if (sh) { g.shadowColor = sh[1]; g.shadowOffsetX = +sh[2] * escala; g.shadowOffsetY = +sh[3] * escala; g.shadowBlur = +sh[4] * escala; }
        g.fillStyle = cs.backgroundColor; trazo(x, y, w, hh, r); g.fill();
        g.restore();
      }
      /* bordes: uniformes con su esquina, o lado a lado */
      const bw = [num(cs.borderTopWidth), num(cs.borderRightWidth), num(cs.borderBottomWidth), num(cs.borderLeftWidth)];
      const bs = [cs.borderTopStyle, cs.borderRightStyle, cs.borderBottomStyle, cs.borderLeftStyle], bc = [cs.borderTopColor, cs.borderRightColor, cs.borderBottomColor, cs.borderLeftColor];
      if (bw.some((v, i) => v > 0 && bs[i] !== 'none')) {
        if (bw.every(v => v === bw[0]) && bs.every(v => v === bs[0])) {
          g.strokeStyle = bc[0]; g.lineWidth = bw[0]; if (bs[0] === 'dashed') g.setLineDash([4, 3]);
          trazo(x + bw[0] / 2, y + bw[0] / 2, w - bw[0], hh - bw[0], Math.max(0, r - bw[0] / 2)); g.stroke(); g.setLineDash([]);
        } else {
          [[x, y, w, bw[0]], [x + w - bw[1], y, bw[1], hh], [x, y + hh - bw[2], w, bw[2]], [x, y, bw[3], hh]].forEach((q, i) => { if (bw[i] > 0 && bs[i] !== 'none') { g.fillStyle = bc[i]; g.fillRect(q[0], q[1], q[2], q[3]); } });
        }
      }
      /* lo que recorta (overflow) */
      const recorta = cs.overflowX !== 'visible' || cs.overflowY !== 'visible';
      if (recorta) { g.save(); trazo(x, y, w, hh, r); g.clip(); }
      /* el texto de este elemento, palabra por palabra en el sitio donde el navegador la puso */
      const nodos = Array.from(el.childNodes);
      for (let i = 0; i < nodos.length; i++) {
        const n = nodos[i];
        if (n.nodeType === 3) {
          const txt = n.nodeValue;
          if (!txt.trim()) continue;
          const ancla = el.closest('[data-sensible]');
          const rg = document.createRange();
          if (!ancla && (EMAIL.test(txt) || TELEF.test(txt))) { rg.selectNodeContents(n); const q = rectRel(rg.getBoundingClientRect()); if (q.w > 0) sens.push({ x: q.x, y: q.y, w: q.w, h: q.h, por: 'texto' }); }
          g.font = cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
          g.fillStyle = cs.color; g.textBaseline = 'alphabetic'; g.textAlign = 'left';
          if ('letterSpacing' in g) g.letterSpacing = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing;
          const re = /\S+/g; let m;
          while ((m = re.exec(txt))) {
            rg.setStart(n, m.index); rg.setEnd(n, m.index + m[0].length);
            const q = rg.getBoundingClientRect();
            if (!q.width) continue;
            const palabra = cs.textTransform === 'uppercase' ? m[0].toUpperCase() : cs.textTransform === 'lowercase' ? m[0].toLowerCase() : m[0];
            const mt = g.measureText(palabra), asc = mt.fontBoundingBoxAscent != null ? mt.fontBoundingBoxAscent : mt.actualBoundingBoxAscent;
            g.fillText(palabra, q.left - R.left, q.top - R.top + asc);
          }
        } else if (n.nodeType === 1) await visita(n, op);
      }
      if (recorta) g.restore();
      g.restore();
    }
    await visita(raiz, 1);
    /* sin repetidos: lo marcado a mano y lo hallado por el texto pueden coincidir */
    const unicos = [];
    sens.forEach(s => { if (!unicos.some(u => Math.abs(u.x - s.x) < 6 && Math.abs(u.y - s.y) < 6)) unicos.push(s); });
    return { canvas: c, w: W, h: H, sensibles: unicos };
  }

  /* =====================================================================
     4 · Las marcas sobre la captura
     ===================================================================== */
  const AMARILLO = () => (getComputedStyle(document.documentElement).getPropertyValue('--at-amarillo').trim() || '#ffcf3f');
  const OSCURO = 'rgba(29, 32, 38, .62)';

  /* El pixelado de verdad: cada bloque pasa a ser la media de sus píxeles. Lo de debajo no se puede recuperar. */
  function mosaicoReal(src, r, bloque) {
    const x = Math.max(0, Math.floor(r.x)), y = Math.max(0, Math.floor(r.y));
    const w = Math.min(src.width - x, Math.ceil(r.w)), hh = Math.min(src.height - y, Math.ceil(r.h));
    if (w < 2 || hh < 2) return null;
    const d = src.getContext('2d').getImageData(x, y, w, hh).data;
    const out = document.createElement('canvas'); out.width = w; out.height = hh;
    const og = out.getContext('2d');
    for (let by = 0; by < hh; by += bloque) {
      for (let bx = 0; bx < w; bx += bloque) {
        let rr = 0, gg = 0, bb = 0, n = 0;
        const x1 = Math.min(w, bx + bloque), y1 = Math.min(hh, by + bloque);
        for (let yy = by; yy < y1; yy++) for (let xx = bx; xx < x1; xx++) { const p = (yy * w + xx) * 4; rr += d[p]; gg += d[p + 1]; bb += d[p + 2]; n++; }
        og.fillStyle = 'rgb(' + Math.round(rr / n) + ',' + Math.round(gg / n) + ',' + Math.round(bb / n) + ')';
        og.fillRect(bx, by, x1 - bx, y1 - by);
      }
    }
    return { c: out, x, y };
  }
  /* una vista previa barata mientras se arrastra (la buena se calcula al soltar) */
  const tmpMosaico = document.createElement('canvas');
  function mosaicoRapido(g, src, r, bloque) {
    const x = Math.max(0, Math.round(r.x)), y = Math.max(0, Math.round(r.y)), w = Math.min(src.width - x, Math.round(r.w)), hh = Math.min(src.height - y, Math.round(r.h));
    if (w < 2 || hh < 2) return;
    const sw = Math.max(1, Math.ceil(w / bloque)), sh = Math.max(1, Math.ceil(hh / bloque));
    tmpMosaico.width = sw; tmpMosaico.height = sh;
    const tg = tmpMosaico.getContext('2d'); tg.imageSmoothingQuality = 'high'; tg.drawImage(src, x, y, w, hh, 0, 0, sw, sh);
    g.save(); g.imageSmoothingEnabled = false; g.beginPath(); g.rect(x, y, w, hh); g.clip(); g.drawImage(tmpMosaico, 0, 0, sw, sh, x, y, sw * bloque, sh * bloque); g.restore();
  }
  const norm = m => { const x = Math.min(m.x, m.x + m.w), y = Math.min(m.y, m.y + m.h); return { x, y, w: Math.abs(m.w), h: Math.abs(m.h) }; };

  /* Dibuja la captura y todas sus marcas. `o.editor` añade lo que solo se ve al editar (selección, contorno del pixelado, pulsos). */
  function dibuja(g, base, marcas, o) {
    o = o || {};
    const K = base.esc, am = AMARILLO(), ts = o.ts || 0;
    g.clearRect(0, 0, base.canvas.width, base.canvas.height);
    g.drawImage(base.canvas, 0, 0);
    const lista = o.previa ? marcas.concat([o.previa]) : marcas;
    const visible = m => !o.editor || m.t0 == null || (m.t0 > 0 ? ts >= m.t0 + (m.d || 0) : !(m.d > 0));   // al exportar, todas
    /* primero los pixelados: quedan bajo las líneas */
    lista.forEach(m => {
      if (m.t !== 'pixel' || !visible(m)) return;
      const r = norm(m);
      if (m.mos) g.drawImage(m.mos.c, m.mos.x, m.mos.y);
      else mosaicoRapido(g, base.canvas, r, Math.max(6, Math.round(12 * K)));
      if (o.editor) { g.save(); g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 1.2 * K; g.setLineDash([5 * K, 4 * K]); g.strokeRect(r.x + .5, r.y + .5, r.w, r.h); g.restore(); }
    });
    let num = 0;
    lista.forEach((m, i) => {
      if (m.t === 'caja') num++;
      if (!visible(m)) return;
      const p = m.t0 == null || !o.editor ? 1 : lim((ts - m.t0 - (m.d || 0)) / 560, 0, 1);
      const r = norm(m);
      if (m.t === 'caja') {
        g.save();
        const crece = (1 - p) * 16 * K;
        g.fillStyle = 'rgba(255, 207, 63, .12)'; g.fillRect(r.x, r.y, r.w, r.h);
        g.strokeStyle = OSCURO; g.lineWidth = 6.4 * K; g.lineJoin = 'round'; g.strokeRect(r.x, r.y, r.w, r.h);
        g.strokeStyle = am; g.lineWidth = 3.4 * K; g.setLineDash(m === o.previa ? [8 * K, 5 * K] : []); g.strokeRect(r.x, r.y, r.w, r.h); g.setLineDash([]);
        if (p < 1) { g.globalAlpha = (1 - p) * .85; g.lineWidth = 3 * K; g.strokeRect(r.x - crece, r.y - crece, r.w + crece * 2, r.h + crece * 2); g.globalAlpha = 1; }
        /* las cuatro esquinas y el número, para poder citar «el 1» en el texto */
        g.fillStyle = am; const e = 4.2 * K;
        [[r.x, r.y], [r.x + r.w, r.y], [r.x, r.y + r.h], [r.x + r.w, r.y + r.h]].forEach(q => g.fillRect(q[0] - e, q[1] - e, e * 2, e * 2));
        if (m !== o.previa) {
          const cx = r.x + 2 * K, cy = Math.max(15 * K, r.y - 4 * K), rad = 12 * K;
          g.fillStyle = OSCURO; g.beginPath(); g.arc(cx, cy, rad + 2.2 * K, 0, Math.PI * 2); g.fill();
          g.fillStyle = am; g.beginPath(); g.arc(cx, cy, rad, 0, Math.PI * 2); g.fill();
          g.fillStyle = '#1d2026'; g.font = '700 ' + (14 * K) + 'px "Chakra Petch", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(num), cx, cy + .6 * K);
        }
        g.restore();
      } else if (m.t === 'flecha') {
        const dx = m.x2 - m.x, dy = m.y2 - m.y, L = Math.hypot(dx, dy);
        if (L < 4) return;
        const ux = dx / L, uy = dy / L, cab = Math.min(L * .6, 24 * K), an = .46;
        const bx = m.x2 - ux * cab * .86, by = m.y2 - uy * cab * .86;
        const prog = p < 1 && o.editor ? 1 - Math.pow(1 - p, 3) : 1;
        const fx = m.x + dx * prog, fy = m.y + dy * prog;
        g.save(); g.lineCap = 'round'; g.lineJoin = 'round';
        const trazoFlecha = (ancho, color) => {
          g.strokeStyle = color; g.fillStyle = color; g.lineWidth = ancho;
          g.beginPath(); g.moveTo(m.x, m.y); g.lineTo(prog < 1 ? fx : bx, prog < 1 ? fy : by); g.stroke();
          if (prog > .92) {
            g.beginPath(); g.moveTo(m.x2, m.y2);
            g.lineTo(m.x2 - cab * (ux * Math.cos(an) - uy * Math.sin(an)), m.y2 - cab * (uy * Math.cos(an) + ux * Math.sin(an)));
            g.lineTo(m.x2 - cab * (ux * Math.cos(an) + uy * Math.sin(an)), m.y2 - cab * (uy * Math.cos(an) - ux * Math.sin(an)));
            g.closePath(); g.fill(); if (ancho > 5 * K) g.stroke();
          }
        };
        trazoFlecha(7.6 * K, OSCURO);
        trazoFlecha(4 * K, am);
        g.beginPath(); g.fillStyle = am; g.arc(m.x, m.y, 4.4 * K, 0, Math.PI * 2); g.fill();
        if (p < 1 && o.editor) { g.globalAlpha = (1 - p) * .8; g.strokeStyle = am; g.lineWidth = 3 * K; g.beginPath(); g.arc(m.x2, m.y2, (1 - p) * 28 * K + 6 * K, 0, Math.PI * 2); g.stroke(); }
        g.restore();
      }
      if (o.editor && o.sel === i && m !== o.previa) {
        g.save(); g.strokeStyle = '#fff'; g.lineWidth = 1.6 * K; g.setLineDash([6 * K, 4 * K]);
        if (m.t === 'flecha') { const q = { x: Math.min(m.x, m.x2), y: Math.min(m.y, m.y2), w: Math.abs(m.x2 - m.x), h: Math.abs(m.y2 - m.y) }; g.strokeRect(q.x - 8 * K, q.y - 8 * K, q.w + 16 * K, q.h + 16 * K); }
        else g.strokeRect(r.x - 7 * K, r.y - 7 * K, r.w + 14 * K, r.h + 14 * K);
        g.restore();
      }
    });
  }
  const contarMarcas = ms => ({ cajas: ms.filter(m => m.t === 'caja').length, flechas: ms.filter(m => m.t === 'flecha').length, pixel: ms.filter(m => m.t === 'pixel').length });

  /* =====================================================================
     5 · La interfaz
     ===================================================================== */
  function Atestado(raiz, opciones) {
    const op = Object.assign({ captura: 'vista', direccion: null, esc: 2, alEnviar: null, primerCaso: 2847 }, opciones);
    const q = s => raiz.querySelector(s);
    const f = {
      app: q('[data-app]'), actualizar: q('[data-actualizar]'), avisoApp: q('[data-aviso-app]'), avisoAppT: q('[data-aviso-app-t]'), reportar: q('[data-reportar]'),
      taller: q('[data-taller]'), mesa: q('[data-mesa]'), escenario: q('[data-escenario]'), lienzo: q('[data-lienzo]'), nota: q('[data-nota-captura]'),
      form: q('[data-form]'), titulo: q('[data-titulo]'), detalle: q('[data-detalle]'), fichas: q('[data-fichas]'), errores: q('[data-errores]'), restaura: q('[data-restaura]'),
      enviar: q('[data-enviar]'), enviarT: q('[data-enviar-t]'), peso: q('[data-peso]'), descarta: q('[data-descarta]'), cerrar: q('[data-cerrar]'), borradorT: q('[data-borrador-t]'),
      sensibles: q('[data-sensibles]'), sensiblesT: q('[data-sensibles-t]'), pantalla: q('[data-pantalla]'), deshacer: q('[data-deshacer]'), rehacer: q('[data-rehacer]'), limpiar: q('[data-limpiar]'),
      caso: q('[data-caso]'), casoMini: q('[data-caso-mini]'), casoN: q('[data-caso-n]'), casoSub: q('[data-caso-sub]'), casoLista: q('[data-caso-lista]'), volver: q('[data-volver]'),
      verJson: q('[data-ver-json]'), json: q('[data-json]'), flash: q('[data-flash]'), vivo: q('[data-vivo]'),
    };
    const g = f.lienzo.getContext('2d');
    const S = {
      fase: 'app', base: null, marcas: [], rehacer: [], herr: 'caja', sel: -1, drag: null, previa: null, quitadas: new Set(), grav: 'molesta',
      caso: op.primerCaso, vuelo: false, enviando: false, raf: 0, ts: 0, timers: new Set(), informe: null, restaurado: false,
    };
    const t0Nuevo = () => quieto() ? null : 0;
    const ya = (fn, ms) => { const id = setTimeout(() => { S.timers.delete(id); fn(); }, ms); S.timers.add(id); return id; };
    const limpiaTimers = () => { S.timers.forEach(id => clearTimeout(id)); S.timers.clear(); };
    const viva = t => { f.vivo.textContent = ''; ya(() => { f.vivo.textContent = t; }, 30); };

    /* ---------- la captura ---------- */
    async function capturaVista() {
      const r = await pintaVista(f.app, Math.max(1, op.esc));
      return { canvas: r.canvas, w: r.w, h: r.h, esc: Math.max(1, op.esc), sensibles: r.sensibles, origen: 'vista' };
    }
    /* La pestaña real: un fotograma de getDisplayMedia (el navegador pide permiso). Hay que hacerlo con la app a la vista. */
    async function capturaPantalla() {
      const md = navigator.mediaDevices;
      if (!md || !md.getDisplayMedia) throw new Error('Este navegador no puede capturar la pestaña.');
      /* si el navegador no llega a mostrar su selector (una ventana sin interfaz), no se queda esperando para siempre */
      let reloj = 0;
      const espera = new Promise((ok, no) => { reloj = setTimeout(() => no(new Error('El navegador no respondió a tiempo.')), 30000); });
      const stream = await Promise.race([md.getDisplayMedia({ video: { displaySurface: 'browser' }, audio: false, preferCurrentTab: true, selfBrowserSurface: 'include', surfaceSwitching: 'exclude' }), espera]);
      clearTimeout(reloj);
      try {
        const video = document.createElement('video');
        video.muted = true; video.playsInline = true; video.srcObject = stream;
        await video.play();
        await new Promise(ok => { if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(() => ok()); else setTimeout(ok, 300); });
        const c = document.createElement('canvas'); c.width = video.videoWidth; c.height = video.videoHeight;
        c.getContext('2d').drawImage(video, 0, 0);
        return { canvas: c, w: Math.round(video.videoWidth / (video.videoWidth / window.innerWidth)), h: Math.round(video.videoHeight / (video.videoWidth / window.innerWidth)), esc: video.videoWidth / window.innerWidth, sensibles: [], origen: 'pantalla' };
      } finally { stream.getTracks().forEach(t => t.stop()); }
    }

    /* ---------- el lienzo de la mesa ---------- */
    function ajustaLienzo() {
      if (!S.base) return;
      const aw = Math.max(80, f.escenario.clientWidth - 6), ah = Math.max(80, f.escenario.clientHeight - 24);
      const asp = S.base.canvas.width / S.base.canvas.height;
      let w = Math.min(aw, ah * asp), hh = w / asp;
      if (hh > ah) { hh = ah; w = hh * asp; }
      f.lienzo.style.width = Math.round(w) + 'px'; f.lienzo.style.height = Math.round(hh) + 'px';
      if (f.lienzo.width !== S.base.canvas.width || f.lienzo.height !== S.base.canvas.height) { f.lienzo.width = S.base.canvas.width; f.lienzo.height = S.base.canvas.height; }
    }
    function redibuja(ts) {
      if (!S.base) return;
      S.ts = ts == null ? S.ts : ts;
      dibuja(g, S.base, S.marcas, { editor: true, sel: S.sel, previa: S.previa, ts: S.ts });
    }
    function animando(ts) { return S.marcas.some(m => m.t0 != null && ts < m.t0 + (m.d || 0) + 620); }
    function pide() {
      if (S.raf) return;
      S.raf = requestAnimationFrame(ts => {
        S.raf = 0; S.ts = ts;
        /* el reloj de las marcas arranca en el primer cuadro que las ve */
        S.marcas.forEach(m => { if (m.t0 === 0) m.t0 = ts; });
        redibuja(ts);
        if (animando(ts) || S.drag) pide();
      });
    }

    /* ---------- los datos técnicos en fichas ---------- */
    function pintaFichas() {
      const datos = tecnico(op);
      f.fichas.textContent = '';
      let quitadas = 0;
      datos.forEach((d, i) => {
        if (S.quitadas.has(d.k)) { quitadas++; return; }
        const li = h('li', 'at-ficha' + (d.err ? ' at-ficha--err' : '')); li.dataset.k = d.k; li.style.setProperty('--i', i);
        li.innerHTML = '<span class="at-ficha-t"><small>' + esc(d.t) + '</small><b' + (d.mono ? ' class="m"' : '') + ' title="' + esc(d.v) + '">' + esc(d.v) + '</b></span>' +
          '<button type="button" aria-label="No adjuntar ' + esc(d.t.toLowerCase()) + '"><svg viewBox="0 0 10 10" aria-hidden="true"><path d="m2 2 6 6M8 2 2 8"/></svg></button>';
        f.fichas.appendChild(li);
      });
      f.restaura.hidden = !quitadas;
      f.restaura.textContent = 'Volver a añadir' + (quitadas > 1 ? ' (' + quitadas + ')' : '');
      pintaErrores();
    }
    function pintaErrores() {
      const visible = !S.quitadas.has('errores') && ERR.length > 0;
      f.errores.hidden = !visible;
      if (!visible) return;
      f.errores.textContent = '';
      const ult = ERR.slice(-3);
      ult.forEach((e, i) => {
        const li = h('li'); li.style.setProperty('--i', i);
        li.innerHTML = '<span title="' + esc((e.contexto ? e.contexto + ' — ' : '') + e.mensaje) + '">' + (e.n > 1 ? '×' + e.n + ' ' : '') + esc(e.mensaje) + '</span><em>' + esc((e.fuente ? e.fuente + ' · ' : '') + hace(e.t)) + '</em>';
        f.errores.appendChild(li);
      });
    }
    f.fichas.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      const li = b.closest('.at-ficha'); if (!li) return;
      S.quitadas.add(li.dataset.k);
      li.classList.add('sale');
      viva('Ya no se adjunta ' + li.querySelector('small').textContent.toLowerCase());
      ya(() => { li.remove(); f.restaura.hidden = false; f.restaura.textContent = 'Volver a añadir' + (S.quitadas.size > 1 ? ' (' + S.quitadas.size + ')' : ''); pintaErrores(); }, quieto() ? 0 : 380);
    });
    f.restaura.addEventListener('click', () => { S.quitadas.clear(); pintaFichas(); });
    oyentes.add(() => { if (S.fase === 'taller') { pintaFichas(); } });

    /* ---------- herramientas, marcas y sus botones ---------- */
    function poneHerr(k) {
      S.herr = k;
      raiz.querySelectorAll('.at-h[data-h]').forEach(b => b.setAttribute('aria-checked', b.dataset.h === k ? 'true' : 'false'));
      f.lienzo.dataset.h = k;
    }
    raiz.querySelectorAll('.at-h[data-h]').forEach(b => b.addEventListener('click', () => poneHerr(b.dataset.h)));
    function botones() {
      f.deshacer.disabled = !S.marcas.length; f.rehacer.disabled = !S.rehacer.length; f.limpiar.disabled = !S.marcas.length;
      const sens = S.base ? S.base.sensibles : [];
      const cubiertos = sens.filter(s => S.marcas.some(m => m.t === 'pixel' && m.auto === s)).length;
      f.sensibles.hidden = !sens.length;
      f.sensibles.disabled = sens.length > 0 && cubiertos === sens.length;
      f.sensiblesT.textContent = sens.length && cubiertos === sens.length ? 'Sensibles tapados ✓' : 'Tapar sensibles (' + (sens.length - cubiertos) + ')';
      f.pantalla.hidden = !(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia);
      f.pantalla.querySelector('span').textContent = S.base && S.base.origen === 'pantalla' ? 'Pestaña real ✓' : 'Pestaña real';
      const n = contarMarcas(S.marcas);
      f.nota.innerHTML = (S.base ? S.base.canvas.width + ' × ' + S.base.canvas.height + ' px · ' + (S.base.origen === 'pantalla' ? 'pestaña real' : 'vista pintada') : '') +
        (S.restaurado ? ' · borrador recuperado <button type="button" data-recaptura>Volver a capturar</button>' : '') +
        (S.marcas.length ? ' · ' + [n.cajas && n.cajas + (n.cajas === 1 ? ' recuadro' : ' recuadros'), n.flechas && n.flechas + (n.flechas === 1 ? ' flecha' : ' flechas'), n.pixel && n.pixel + (n.pixel === 1 ? ' zona pixelada' : ' zonas pixeladas')].filter(Boolean).join(', ') : '');
    }
    function pon(m) { S.marcas.push(m); S.rehacer.length = 0; S.sel = -1; botones(); pide(); }
    function deshaz() { if (!S.marcas.length) return; S.rehacer.push(S.marcas.pop()); S.sel = -1; botones(); viva('Marca quitada'); pide(); }
    function rehaz() { if (!S.rehacer.length) return; const m = S.rehacer.pop(); m.t0 = t0Nuevo(); S.marcas.push(m); botones(); pide(); }
    function limpiaMarcas() { if (!S.marcas.length) return; S.rehacer = S.marcas.slice().reverse().concat(S.rehacer); S.marcas = []; S.sel = -1; botones(); viva('Todas las marcas quitadas'); pide(); }
    function borraSel() { if (S.sel < 0 || !S.marcas[S.sel]) return false; S.marcas.splice(S.sel, 1); S.sel = -1; S.rehacer.length = 0; botones(); viva('Marca borrada'); pide(); return true; }
    f.deshacer.addEventListener('click', deshaz); f.rehacer.addEventListener('click', rehaz); f.limpiar.addEventListener('click', limpiaMarcas);
    f.nota.addEventListener('click', e => { if (e.target.closest('[data-recaptura]')) recaptura(); });

    /* «Tapar datos sensibles»: los pixelados caen uno tras otro sobre cada correo y teléfono hallados */
    f.sensibles.addEventListener('click', () => {
      if (!S.base) return;
      const K = S.base.esc;
      let i = 0;
      S.base.sensibles.forEach(s => {
        if (S.marcas.some(m => m.t === 'pixel' && m.auto === s)) return;
        const m = { t: 'pixel', x: (s.x - 5) * K, y: (s.y - 3) * K, w: (s.w + 10) * K, h: (s.h + 6) * K, auto: s, t0: t0Nuevo(), d: quieto() ? 0 : i * 90 };
        m.mos = mosaicoReal(S.base.canvas, norm(m), Math.max(6, Math.round(12 * K)));
        S.marcas.push(m); i++;
      });
      S.rehacer.length = 0; botones(); pide(); viva(i + (i === 1 ? ' dato sensible tapado' : ' datos sensibles tapados'));
    });

    /* ---------- arrastrar sobre la captura ---------- */
    const aPix = e => { const r = f.lienzo.getBoundingClientRect(), k = f.lienzo.width / r.width; return { x: (e.clientX - r.left) * k, y: (e.clientY - r.top) * k, k }; };
    f.lienzo.addEventListener('pointerdown', e => {
      if (S.fase !== 'taller' || S.vuelo || e.button > 0) return;
      const p = aPix(e);
      f.lienzo.setPointerCapture(e.pointerId);
      S.drag = { x0: p.x, y0: p.y, mov: false, id: e.pointerId };
      S.previa = null;
      pide();
    });
    f.lienzo.addEventListener('pointermove', e => {
      if (!S.drag) return;
      const p = aPix(e), d = S.drag, K = S.base.esc;
      if (!d.mov && Math.hypot(p.x - d.x0, p.y - d.y0) < 6 * K) return;
      d.mov = true;
      const x = lim(p.x, 0, f.lienzo.width), y = lim(p.y, 0, f.lienzo.height);
      S.previa = S.herr === 'flecha' ? { t: 'flecha', x: d.x0, y: d.y0, x2: x, y2: y } : { t: S.herr === 'pixel' ? 'pixel' : 'caja', x: d.x0, y: d.y0, w: x - d.x0, h: y - d.y0 };
      pide();
    });
    const suelta = e => {
      const d = S.drag; if (!d) return;
      S.drag = null;
      try { f.lienzo.releasePointerCapture(d.id); } catch (err) { /* ya soltado */ }
      const m = S.previa; S.previa = null;
      if (!d.mov || !m) {
        /* un clic sin arrastrar elige la marca que haya debajo (la de arriba primero) */
        if (e.type === 'pointerup') {
          const K = S.base.esc, p = aPix(e); let hit = -1;
          for (let i = S.marcas.length - 1; i >= 0 && hit < 0; i--) {
            const mm = S.marcas[i];
            if (mm.t === 'flecha') { const L = Math.hypot(mm.x2 - mm.x, mm.y2 - mm.y) || 1; const u = lim(((p.x - mm.x) * (mm.x2 - mm.x) + (p.y - mm.y) * (mm.y2 - mm.y)) / (L * L), 0, 1); if (Math.hypot(p.x - (mm.x + u * (mm.x2 - mm.x)), p.y - (mm.y + u * (mm.y2 - mm.y))) < 12 * K) hit = i; }
            else { const r = norm(mm); if (p.x >= r.x - 6 * K && p.x <= r.x + r.w + 6 * K && p.y >= r.y - 6 * K && p.y <= r.y + r.h + 6 * K) hit = i; }
          }
          S.sel = hit; pide();
        }
        return;
      }
      const K = S.base.esc;
      const grande = m.t === 'flecha' ? Math.hypot(m.x2 - m.x, m.y2 - m.y) > 14 * K : Math.abs(m.w) > 8 * K && Math.abs(m.h) > 8 * K;
      if (!grande) { pide(); return; }
      m.t0 = t0Nuevo(); m.d = 0;
      if (m.t === 'pixel') m.mos = mosaicoReal(S.base.canvas, norm(m), Math.max(6, Math.round(12 * K)));
      pon(m);
      viva(m.t === 'caja' ? 'Recuadro añadido' : m.t === 'flecha' ? 'Flecha añadida' : 'Zona pixelada añadida');
    };
    f.lienzo.addEventListener('pointerup', suelta);
    f.lienzo.addEventListener('pointercancel', suelta);

    /* ---------- el vuelo de la captura entre la app, la mesa y la tarjeta ---------- */
    function vuelo(fuente, origen, destino, dur, radioFin, alLlegar) {
      const v = h('canvas', 'at-vuelo');
      v.width = fuente.width; v.height = fuente.height;
      v.getContext('2d').drawImage(fuente, 0, 0);
      v.style.left = origen.left + 'px'; v.style.top = origen.top + 'px'; v.style.width = origen.width + 'px'; v.style.height = origen.height + 'px';
      raiz.appendChild(v);
      const sx = destino.width / origen.width, sy = destino.height / origen.height;
      const a = anima(v, [
        { transform: 'translate(0px, 0px) scale(1, 1)', borderRadius: '14px' },
        { transform: 'translate(' + (destino.left - origen.left) + 'px, ' + (destino.top - origen.top) + 'px) scale(' + sx + ', ' + sy + ')', borderRadius: (radioFin / Math.min(sx, sy)) + 'px' },
      ], { duration: dur, easing: R2.curva, fill: 'forwards' });
      ya(() => { v.remove(); alLlegar && alLlegar(); }, a ? dur + 40 : 0);
      return v;
    }
    const compone = () => {
      const c = document.createElement('canvas'); c.width = S.base.canvas.width; c.height = S.base.canvas.height;
      dibuja(c.getContext('2d'), S.base, S.marcas, { editor: false });
      return c;
    };
    const destaca = () => { if (quieto()) return; f.flash.style.opacity = '0'; anima(f.flash, [{ opacity: .85 }, { opacity: 0 }], { duration: 320, easing: 'ease-out' }); };

    /* ---------- abrir el taller ---------- */
    async function abre() {
      if (S.fase !== 'app' || S.vuelo) return;
      S.vuelo = true;
      f.reportar.disabled = true;
      let nuevo = false;
      if (!S.base) {
        nuevo = true;
        try {
          S.base = op.captura === 'pantalla' && navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia ? await capturaPantalla().catch(() => capturaVista()) : await capturaVista();
        } catch (err) { S.base = await capturaVista(); }
        S.marcas = []; S.rehacer = []; S.sel = -1; S.restaurado = false;
      } else S.restaurado = true;
      const origen = f.app.getBoundingClientRect();
      if (nuevo) destaca();
      S.fase = 'taller';
      f.taller.hidden = false; f.taller.classList.remove('cierra', 'plegando'); f.taller.classList.add('entrando');
      pintaFichas(); botones(); poneHerr(S.herr);
      f.borradorT.textContent = S.restaurado ? 'Borrador recuperado: tus marcas siguen aquí.' : 'Marca lo que falla y cuéntalo en una línea.';
      ajustaLienzo(); redibuja(S.ts);
      const destino = f.lienzo.getBoundingClientRect();
      f.app.classList.add('fuera');
      vuelo(S.base.canvas, origen, destino, R2.ms + 160, 10, () => {
        f.taller.classList.remove('entrando');
        S.vuelo = false; f.reportar.disabled = false;
        redibuja(S.ts); pide();
        const act = raiz.querySelector('.at-h[aria-checked="true"]'); if (act) act.focus({ preventScroll: true });
        viva('Reportar un problema. Arrastra sobre la captura para marcar lo que falla.');
      });
      if (quieto()) { /* sin viaje: la mesa está lista de inmediato */ }
    }
    f.reportar.addEventListener('click', abre);

    async function recaptura() {
      if (S.fase !== 'taller' || S.vuelo) return;
      S.vuelo = true;
      f.taller.style.visibility = 'hidden'; f.app.classList.remove('fuera');
      await new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok)));
      try { S.base = await capturaVista(); } catch (e) { /* queda la anterior */ }
      S.marcas = []; S.rehacer = []; S.sel = -1; S.restaurado = false;
      f.taller.style.visibility = ''; f.app.classList.add('fuera');
      ajustaLienzo(); botones(); redibuja(S.ts); S.vuelo = false; viva('Captura nueva');
    }
    /* la pestaña real: se esconde el taller un momento para que getDisplayMedia vea la app */
    f.pantalla.addEventListener('click', async () => {
      if (S.fase !== 'taller' || S.vuelo) return;
      S.vuelo = true;
      f.taller.style.visibility = 'hidden'; f.app.classList.remove('fuera');
      await new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok)));
      let nueva = null;
      try { nueva = await capturaPantalla(); } catch (e) { viva('No se pudo capturar la pestaña: ' + (e && e.message ? e.message : 'permiso rechazado')); }
      f.taller.style.visibility = ''; f.app.classList.add('fuera');
      if (nueva) { S.base = nueva; S.marcas = []; S.rehacer = []; S.sel = -1; S.restaurado = false; ajustaLienzo(); viva('Captura de la pestaña real tomada'); }
      botones(); redibuja(S.ts); S.vuelo = false;
    });

    /* ---------- volver a la app (Esc): lo marcado se queda de borrador ---------- */
    function cierra(descarta) {
      if (S.fase !== 'taller' || S.vuelo) return;
      S.vuelo = true;
      f.taller.classList.add('cierra');
      const origen = f.lienzo.getBoundingClientRect(), destino = f.app.getBoundingClientRect();
      const fuente = compone();
      f.app.classList.remove('fuera');
      f.app.style.opacity = '0';
      const a = anima(f.app, [{ opacity: 0 }, { opacity: 1 }], { duration: 520, easing: 'ease-out', fill: 'forwards' });
      vuelo(fuente, origen, destino, R2.ms + 100, 14, () => {
        f.app.style.opacity = ''; if (a) a.cancel();
        f.taller.hidden = true; f.taller.classList.remove('cierra');
        S.fase = 'app'; S.vuelo = false;
        if (descarta) borraBorrador();
        f.reportar.focus({ preventScroll: true });
      });
      if (quieto()) f.app.style.opacity = '';
      viva(descarta ? 'Reporte descartado' : 'De vuelta en la app. Tu borrador se guarda hasta que lo envíes.');
    }
    function borraBorrador() {
      S.base = null; S.marcas = []; S.rehacer = []; S.sel = -1; S.quitadas.clear(); S.restaurado = false;
      f.titulo.value = ''; f.detalle.value = ''; f.titulo.removeAttribute('aria-invalid'); poneGrav('molesta');
    }
    f.cerrar.addEventListener('click', () => cierra(false));
    f.descarta.addEventListener('click', () => cierra(true));

    /* ---------- gravedad ---------- */
    function poneGrav(k) { S.grav = k; f.form.querySelectorAll('[data-g]').forEach(b => b.setAttribute('aria-checked', b.dataset.g === k ? 'true' : 'false')); }
    f.form.querySelectorAll('[data-g]').forEach(b => b.addEventListener('click', () => poneGrav(b.dataset.g)));
    f.titulo.addEventListener('input', () => f.titulo.removeAttribute('aria-invalid'));

    /* ---------- enviar: comprimir la captura y plegar el taller en la tarjeta del caso ---------- */
    /* Se codifica con toDataURL (síncrono) y se pasa a Blob: toBlob se queda esperando un cuadro de pantalla en algunos navegadores
       con la página quieta (se vio en Chrome sin ventana), y comprimir una vez al enviar no merece ese riesgo. */
    function toBlob(c, tipo, calidad) {
      const url = c.toDataURL(tipo, calidad), coma = url.indexOf(',');
      const real = /^data:([^;,]+)/.exec(url.slice(0, coma));
      const bin = atob(url.slice(coma + 1)), u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      return Promise.resolve(new Blob([u8], { type: real ? real[1] : tipo }));
    }
    async function comprime(c) {
      const png = await toBlob(c, 'image/png');
      let mod = await toBlob(c, 'image/webp', .82);
      if (!mod || mod.type !== 'image/webp') mod = await toBlob(c, 'image/jpeg', .86);
      const elegido = mod && mod.size < png.size ? mod : png;
      return { blob: elegido, tipo: elegido.type, bytes: elegido.size, bytesPng: png.size, ancho: c.width, alto: c.height };
    }
    const GRAV = { bloquea: 'Me bloquea', molesta: 'Molesta', detalle: 'Es un detalle' };
    function armaInforme(comp, numero) {
      const datos = tecnico(op).filter(d => !S.quitadas.has(d.k));
      const tec = {}; datos.forEach(d => { tec[d.k] = d.dato; });
      return {
        caso: 'AT-' + numero, titulo: f.titulo.value.trim(), detalle: f.detalle.value.trim(), gravedad: S.grav,
        captura: { tipo: comp.tipo, ancho: comp.ancho, alto: comp.alto, bytes: comp.bytes, bytesPng: comp.bytesPng, origen: S.base.origen, marcas: contarMarcas(S.marcas) },
        tecnico: tec,
      };
    }
    async function envia() {
      if (S.fase !== 'taller' || S.vuelo || S.enviando) return;
      const titulo = f.titulo.value.trim();
      if (!titulo) {
        f.titulo.setAttribute('aria-invalid', 'true'); f.titulo.focus();
        viva('Escribe en una línea qué falla.');
        return;
      }
      S.enviando = true; f.enviar.disabled = true; f.enviarT.textContent = 'Comprimiendo…';
      const comp = await comprime(compone());
      const numero = S.caso++;
      const informe = armaInforme(comp, numero);
      S.informe = informe;
      f.peso.innerHTML = 'Captura <b>' + peso(comp.bytesPng) + ' → ' + peso(comp.bytes) + '</b>';
      op.alEnviar && op.alEnviar(informe, comp.blob);

      /* la tarjeta del caso */
      const n = informe.captura.marcas, ahorro = Math.max(0, Math.round((1 - comp.bytes / comp.bytesPng) * 100));
      f.casoN.textContent = informe.caso;
      f.casoSub.textContent = '«' + titulo + '» · ' + GRAV[S.grav];
      const tec = tecnico(op), quitados = tec.filter(d => S.quitadas.has(d.k)).map(d => d.t.toLowerCase());
      const incl = tec.filter(d => !S.quitadas.has(d.k)).map(d => d.t.toLowerCase());
      const errs = S.quitadas.has('errores') ? 0 : ERR.slice(-4).length;
      const filas = [
        ['Captura', comp.ancho + ' × ' + comp.alto + ' · ' + (comp.tipo === 'image/webp' ? 'WebP' : comp.tipo === 'image/jpeg' ? 'JPEG' : 'PNG') + ' ' + peso(comp.bytes), 'ahorro:' + (ahorro ? '−' + ahorro + ' % frente a ' + peso(comp.bytesPng) + ' en PNG' : '')],
        ['Marcas', [n.cajas && n.cajas + (n.cajas === 1 ? ' recuadro' : ' recuadros'), n.flechas && n.flechas + (n.flechas === 1 ? ' flecha' : ' flechas'), n.pixel && n.pixel + (n.pixel === 1 ? ' zona pixelada' : ' zonas pixeladas')].filter(Boolean).join(' · ') || 'Sin marcas'],
        ['Datos técnicos', incl.length ? incl.join(', ') + (quitados.length ? ' · sin ' + quitados.join(', ') : '') : 'Ninguno'],
        ['Consola', errs ? errs + (errs === 1 ? ' error reciente' : ' errores recientes') : 'Sin errores adjuntos'],
      ];
      f.casoLista.textContent = '';
      filas.forEach((fl, i) => {
        const li = h('li'); li.style.setProperty('--i', i);
        const ah = fl[2] ? fl[2].slice(7) : '';
        li.innerHTML = '<span>' + esc(fl[0]) + '</span><b>' + esc(fl[1]) + (ah ? ' <b class="ahorro">(' + esc(ah) + ')</b>' : '') + '</b>';
        f.casoLista.appendChild(li);
      });
      const copia = Object.assign({}, informe); f.json.textContent = JSON.stringify(copia, null, 2); f.json.hidden = true; f.verJson.setAttribute('aria-expanded', 'false'); f.verJson.textContent = 'Ver lo enviado';

      /* el taller se pliega: la captura marcada viaja a la tarjeta */
      S.vuelo = true;
      const origen = f.lienzo.getBoundingClientRect();
      f.casoMini.textContent = '';
      const mini = document.createElement('canvas'); mini.width = 640; mini.height = Math.round(640 * comp.alto / comp.ancho);
      mini.getContext('2d').drawImage(compone(), 0, 0, mini.width, mini.height);
      f.casoMini.appendChild(mini); mini.style.visibility = 'hidden';
      f.taller.classList.add('plegando');
      f.caso.hidden = false; f.caso.classList.remove('listo');
      const destino = mini.getBoundingClientRect();
      S.fase = 'caso';
      vuelo(compone(), origen, destino, R2.ms + 140, 6, () => {
        mini.style.visibility = ''; S.vuelo = false; S.enviando = false;
        f.taller.hidden = true; f.taller.classList.remove('plegando');
        f.caso.classList.add('listo');
        f.volver.focus({ preventScroll: true });
        viva('Caso ' + informe.caso + ' registrado.');
      });
      if (quieto()) f.caso.classList.add('listo');
    }
    f.form.addEventListener('submit', e => { e.preventDefault(); envia(); });
    f.verJson.addEventListener('click', () => { const ab = f.json.hidden; f.json.hidden = !ab; f.verJson.setAttribute('aria-expanded', ab ? 'true' : 'false'); f.verJson.textContent = ab ? 'Ocultar lo enviado' : 'Ver lo enviado'; });
    f.volver.addEventListener('click', () => {
      if (S.fase !== 'caso') return;
      f.caso.hidden = true; f.caso.classList.remove('listo');
      f.app.classList.remove('fuera');
      anima(f.app, [{ opacity: 0, transform: 'scale(.98)' }, { opacity: 1, transform: 'none' }], { duration: 480, easing: 'cubic-bezier(.22, 1, .36, 1)' });
      S.fase = 'app'; f.enviar.disabled = false; f.enviarT.textContent = 'Enviar';
      f.peso.textContent = 'La captura se comprime al enviar.';
      borraBorrador();
      f.reportar.focus({ preventScroll: true });
    });

    /* ---------- teclado ---------- */
    document.addEventListener('keydown', e => {
      const t = e.target, tag = t && t.tagName, enCampo = tag === 'INPUT' || tag === 'TEXTAREA';
      if (S.fase === 'taller') {
        if (e.key === 'Escape') { e.preventDefault(); cierra(false); return; }
        if ((e.metaKey || e.ctrlKey) && (e.key === 'z' || e.key === 'Z')) { if (enCampo) return; e.preventDefault(); e.shiftKey ? rehaz() : deshaz(); return; }
        if (enCampo || e.metaKey || e.ctrlKey || e.altKey) return;
        const k = e.key.toLowerCase();
        if (k === 'r') { e.preventDefault(); poneHerr('caja'); }
        else if (k === 'a') { e.preventDefault(); poneHerr('flecha'); }
        else if (k === 'p') { e.preventDefault(); poneHerr('pixel'); }
        else if ((e.key === 'Delete' || e.key === 'Backspace') && borraSel()) e.preventDefault();
        return;
      }
      if (enCampo || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'r' || e.key === 'R') { e.preventDefault(); reinicia(true); }
    });
    window.addEventListener('resize', () => { if (S.fase === 'taller') { ajustaLienzo(); redibuja(S.ts); } });

    /* ---------- la app de ejemplo: «Actualizar» provoca errores de verdad ---------- */
    raiz.querySelectorAll('[data-nada]').forEach(a => a.addEventListener('click', e => e.preventDefault()));
    function cargaEnvios() {
      /* una respuesta del servidor sin el campo que la pantalla da por hecho */
      const respuesta = JSON.parse('{"envios":[{"codigo":"ENV-48212","origen":"almacén 3"}]}');
      return respuesta.envios[0].destino.estado;
    }
    /* el tropiezo de la app: dos errores de consola de verdad (uno con su Error y su pila) y el aviso en la pantalla */
    function fallaApp() {
      f.actualizar.classList.remove('carga');
      try { cargaEnvios(); } catch (err) { console.error('No se pudo pintar ENV-48212', err); }
      console.error('GET /api/envios 500 (Internal Server Error)');
      f.avisoAppT.textContent = 'El servidor respondió con un error.';
      f.avisoApp.hidden = false;
      viva('No se pudo actualizar los envíos.');
    }
    f.actualizar.addEventListener('click', () => {
      if (f.actualizar.classList.contains('carga') || S.fase !== 'app') return;
      f.actualizar.classList.add('carga');
      ya(fallaApp, quieto() ? 0 : 650);
    });

    /* ---------- arranque y reinicio ---------- */
    /* `conFallo`: con R la app vuelve a tropezar sola (así el ejemplo siempre trae errores que adjuntar); al cargar la página, no */
    function reinicia(conFallo) {
      limpiaTimers();
      cancelAnimationFrame(S.raf); S.raf = 0;
      raiz.querySelectorAll('.at-vuelo').forEach(v => v.remove());
      ERR.length = 0;
      S.fase = 'app'; S.vuelo = false; S.enviando = false; S.caso = op.primerCaso; S.informe = null; S.drag = null; S.previa = null;
      borraBorrador();
      f.taller.hidden = true; f.taller.classList.remove('entrando', 'cierra', 'plegando'); f.taller.style.visibility = '';
      f.caso.hidden = true; f.caso.classList.remove('listo');
      f.app.classList.remove('fuera'); f.app.style.opacity = '';
      f.avisoApp.hidden = true; f.actualizar.classList.remove('carga'); f.reportar.disabled = false;
      f.enviar.disabled = false; f.enviarT.textContent = 'Enviar'; f.peso.textContent = 'La captura se comprime al enviar.';
      poneHerr('caja');
      f.reportar.classList.remove('pulsa'); void f.reportar.offsetWidth; f.reportar.classList.add('pulsa');
      if (conFallo === true) ya(fallaApp, quieto() ? 0 : 360);
    }
    reinicia(false);

    return {
      abre, cierra: () => cierra(false), envia, reinicia: () => reinicia(true), falla: fallaApp,
      marca: m => { if (!S.base) return; const K = S.base.esc; const mm = Object.assign({ t0: t0Nuevo(), d: 0 }, m); ['x', 'y', 'w', 'h', 'x2', 'y2'].forEach(k => { if (mm[k] != null) mm[k] *= K; }); if (mm.t === 'pixel') mm.mos = mosaicoReal(S.base.canvas, norm(mm), Math.max(6, Math.round(12 * K))); pon(mm); },
      estado: () => ({ fase: S.fase, marcas: contarMarcas(S.marcas), quitadas: Array.from(S.quitadas), errores: ERR.length, caso: S.caso, informe: S.informe, base: S.base ? { ancho: S.base.canvas.width, alto: S.base.canvas.height, origen: S.base.origen, sensibles: S.base.sensibles.length } : null }),
      exporta: () => S.base ? compone() : null,
    };
  }

  Atestado.tecnico = tecnico;
  Atestado.errores = () => ERR.slice();
  Atestado.pintaVista = pintaVista;
  Atestado.vigila = vigila;
  window.Atestado = Atestado;

  document.querySelectorAll('[data-atestado]').forEach(el => { el.atestado = Atestado(el); });
})();
