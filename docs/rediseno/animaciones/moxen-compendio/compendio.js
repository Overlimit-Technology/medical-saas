/* =====================================================================
   Compendio · Moxen
   Un artículo técnico largo donde, al seleccionar un párrafo, sube una barra flotante anclada a la selección con tres acciones:
   «Resumir», «Ideas clave» y «Explicar términos». Sirve para un lector de documentación, un centro de ayuda o una herramienta
   de lectura que quiera resumir sin enviar el texto a ningún servidor. Lo que hace de verdad:

   · La barra sigue a la selección: se ancla con `Range.getClientRects()` a la primera línea visible, sube si hay sitio y, si no,
     baja bajo la última; se desplaza para no salirse de la pantalla (con el piquito apuntando todavía a la selección), sigue la
     selección al hacer scroll o cambiar el tamaño y se va cuando la selección sale de la vista. Mientras arrastras no aparece;
     sale al soltar. En una pantalla táctil va siempre debajo, para no taparse con el menú del sistema.
   · Las frases y las palabras salen de `Intl.Segmenter`; al cargar, cada frase del artículo se envuelve en un <span class="cp-f">
     con un rango del DOM, así que se puede subrayar y numerar en el propio texto original. Una selección vale por las frases que
     cubre al menos en un 30 %; con menos de tres frases «Resumir» queda desactivado.
   · «Resumir» corre TextRank (compendio-nucleo.js): grafo de similitud coseno TF-IDF entre las frases de la selección y PageRank
     por iteración de potencia. Las k frases con más puntuación (3 por defecto) se subrayan en el texto con su número, las demás
     se atenúan y el deslizador «Más corto · Más largo» cambia k al instante. Los arcos de debajo dibujan el grafo: el grosor es
     la similitud y el tamaño del nodo, la puntuación. «Copiar con cita» deja en el portapapeles el resumen con un enlace de
     fragmento de texto (`#:~:text=`) por frase, que abre este artículo con esa frase resaltada.
   · «Ideas clave» reparte términos por TF-IDF contra un corpus de fondo (datos/fondo.js), juntando las secuencias repetidas
     («diario de escritura»). Pulsar un término lo ilumina en el texto con la API de resaltado de CSS (`CSS.highlights`), sin
     tocar el DOM; si el navegador no la tiene, el término se cuenta pero no se ilumina.
   · «Explicar términos» busca en todo el artículo la frase que define cada término (lo nombra junto a un verbo de definición) y la
     enseña con su enlace al texto; los términos que el artículo no explica se dicen aparte, sin inventarlos.
   · Nada sale del navegador y ningún modelo interviene: lo dice el pie de la ficha.

   Cómo se monta (ver index.html): se inicia solo sobre [data-compendio]; el artículo es HTML corriente y cada <p data-parrafo>
   se parte en frases. Cambia el texto de <article data-articulo> y funciona igual.
     const c = Compendio(document.querySelector('[data-compendio]'));
     c.selecciona(2);  c.resumir();  c.ideas();  c.terminos();  c.estado();  c.limpiar();   // selecciona(i, j) elige del párrafo i al j
   Teclado: con una selección o un resultado, 1, 2 y 3 hacen lo mismo que la barra; Esc o R limpian; las flechas cambian de
   pestaña; el botón «Seleccionar un párrafo de ejemplo» sirve para quien no puede arrastrar. El resto es la navegación normal.
   Qué se personaliza: los colores, al principio de compendio.css (--cp-marino, --cp-lacre, --cp-ambar); el corpus de fondo, en
   datos/fondo.js; el número de frases por defecto y el máximo, K_INICIAL y K_MAXIMO aquí. El tiempo sale de requestAnimationFrame
   y setTimeout (sin Date); lo que se limpia al terminar una animación va con un setTimeout, nunca con `onfinish`. Sin dependencias.
   ===================================================================== */
(function () {
  'use strict';

  const N = window.CompendioNucleo;
  const mq = matchMedia('(prefers-reduced-motion: reduce)');
  const quieto = () => mq.matches;
  const tactil = matchMedia('(pointer: coarse)');
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const h = (tag, clase, texto) => { const e = document.createElement(tag); if (clase) e.className = clase; if (texto != null) e.textContent = texto; return e; };
  const plural = (n, uno, otros) => n + ' ' + (n === 1 ? uno : otros);
  const coma = (x, d) => x.toFixed(d == null ? 2 : d).replace('.', ',');
  const limita = (x, a, b) => Math.max(a, Math.min(b, x));
  const CURVA = 'cubic-bezier(.22, 1, .36, 1)';
  const K_INICIAL = 3;             // frases del resumen al principio
  const K_MAXIMO = 6;              // lo más largo que puede ser
  const MIN_FRASES = 3;            // menos frases que estas no se resumen
  const SOLAPE = 0.3;              // fracción de una frase que tiene que cubrir la selección para contarla
  const SVG = 'http://www.w3.org/2000/svg';
  const sv = (tag, atr) => { const e = document.createElementNS(SVG, tag); Object.keys(atr || {}).forEach(k => e.setAttribute(k, atr[k])); return e; };
  const icono = id => { const s = sv('svg'); const u = sv('use', { href: '#' + id }); s.appendChild(u); return s; };

  function Compendio(raiz, opciones) {
    const o = Object.assign({ fondo: window.CompendioFondo || [] }, opciones || {});
    const fondo = N.fondoDe(o.fondo);
    const tela = $('.cp-tela', raiz), hoja = $('[data-articulo]', raiz), ficha = $('[data-ficha]', raiz);
    const barra = $('[data-barra]', raiz), barraIn = $('.cp-barra-in', barra), barraN = $('[data-barra-n]', raiz);
    const vacio = $('[data-vacio]', raiz), cuerpo = $('[data-cuerpo]', raiz), fuenteEl = $('[data-fuente]', raiz);
    const lista = $('[data-lista]', raiz), largo = $('[data-largo]', raiz), cuenta = $('[data-cuenta]', raiz), arcos = $('[data-arcos]', raiz);
    const fichas = $('[data-fichas]', raiz), defs = $('[data-defs]', raiz), sin = $('[data-sin]', raiz);
    const copiarBtn = $('[data-copiar]', raiz), sello = $('[data-sello]', raiz), selloT = $('[data-sello-t]', raiz), aviso = $('[data-aviso]', raiz);
    const tabs = $$('[data-modo]', raiz);
    const TITULO = $('h1', hoja).textContent.trim();

    /* ── 1 · las frases del artículo, envueltas una a una ─────────────────────────────────────────────────────────── */
    const parrafos = $$('[data-parrafo]', hoja);
    const F = [];                                              // { i, p, el, texto }: todas las frases, en orden
    parrafos.forEach((p, pi) => {
      const fr = N.frases(p.textContent);
      const nodos = [];
      const tw = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
      let pos = 0, nodo;
      while ((nodo = tw.nextNode())) { nodos.push({ n: nodo, ini: pos, fin: pos + nodo.length }); pos += nodo.length; }
      const punto = (off, fin) => {
        for (let k = 0; k < nodos.length; k++) if (off < nodos[k].fin || (fin && off <= nodos[k].fin)) return [nodos[k].n, off - nodos[k].ini];
        const u = nodos[nodos.length - 1]; return [u.n, u.n.length];
      };
      const spans = [];
      /* de atrás hacia delante: envolver una frase parte nodos de texto, pero nunca los que quedan antes */
      for (let k = fr.length - 1; k >= 0; k--) {
        const r = document.createRange(), a = punto(fr[k].inicio, false), b = punto(fr[k].fin, true);
        r.setStart(a[0], a[1]); r.setEnd(b[0], b[1]);
        const s = h('span', 'cp-f');
        s.appendChild(r.extractContents()); r.insertNode(s);
        spans[k] = s;
      }
      fr.forEach((f, k) => F.push({ i: F.length, p: pi, el: spans[k], texto: f.texto }));
    });
    const TODAS = F.map(f => f.texto);
    const COMPLETO = hoja.textContent;

    /* ── 2 · el estado ────────────────────────────────────────────────────────────────────────────────────────────── */
    let ultima = null;           // { ids }: la última selección válida (los botones de la ficha trabajan con ella)
    let est = null;              // el resultado en pantalla: { ids, textos, rk, k, modo, terms, … }
    let arrastrando = false;
    let pendiente = 0, selloT1 = 0, copiaT1 = 0, pulsoT = 0;
    const timers = new Map();
    const pronto = (clave, f, ms) => { clearTimeout(timers.get(clave)); timers.set(clave, setTimeout(f, ms)); };

    const avisa = t => { aviso.textContent = ''; setTimeout(() => { aviso.textContent = t; }, 40); };
    const mismos = (a, b) => a && b && a.length === b.length && a.every((x, i) => x === b[i]);
    const elegidasLocal = () => (est && est.rk ? N.elegidas(est.rk.orden, est.k) : []);

    /* ── 3 · la selección: qué frases cubre y dónde poner la barra ────────────────────────────────────────────────── */
    /* la fracción de la frase que cubre el rango (0 si no la toca) */
    function cubierta(r, f) {
      const rs = document.createRange();
      rs.selectNodeContents(f.el);
      if (r.compareBoundaryPoints(Range.START_TO_END, rs) <= 0 || r.compareBoundaryPoints(Range.END_TO_START, rs) >= 0) return 0;
      const x = rs.cloneRange();
      if (r.compareBoundaryPoints(Range.START_TO_START, rs) > 0) x.setStart(r.startContainer, r.startOffset);
      if (r.compareBoundaryPoints(Range.END_TO_END, rs) < 0) x.setEnd(r.endContainer, r.endOffset);
      return x.toString().length / Math.max(1, f.texto.length);
    }
    function lee() {
      const sel = getSelection();
      if (!sel || !sel.rangeCount || sel.isCollapsed) return null;
      const r = sel.getRangeAt(0);
      if (!r.intersectsNode(hoja)) return null;
      const cand = [];
      F.forEach(f => { if (r.intersectsNode(f.el)) { const c = cubierta(r, f); if (c > 0) cand.push({ i: f.i, c }); } });
      let ids = cand.filter(x => x.c >= SOLAPE).map(x => x.i);
      if (!ids.length && cand.length) ids = [cand.slice().sort((a, b) => b.c - a.c)[0].i];
      return ids.length ? ids : null;
    }

    function ocultaBarra() { barra.classList.remove('visible'); }
    function colocaBarra() {
      const sel = getSelection();
      if (!sel || !sel.rangeCount || sel.isCollapsed) return ocultaBarra();
      /* las líneas de la selección: los rectángulos que caen en la misma altura se unen en uno solo */
      const lineas = [];
      Array.from(sel.getRangeAt(0).getClientRects()).filter(x => x.width > 1 && x.height > 1 && x.height < 46).forEach(x => {
        const l = lineas.find(y => Math.abs(y.top - x.top) < 6 && Math.abs(y.bottom - x.bottom) < 8);
        if (l) { l.left = Math.min(l.left, x.left); l.right = Math.max(l.right, x.right); } else lineas.push({ left: x.left, right: x.right, top: x.top, bottom: x.bottom });
      });
      const rects = lineas.sort((a, b) => a.top - b.top || a.left - b.left);
      /* en pantallas estrechas la ficha es una hoja fija abajo: la barra no se mete debajo de ella */
      const lado = $('.cp-lado', raiz), fija = getComputedStyle(lado).position === 'fixed';
      const vh = fija ? lado.getBoundingClientRect().top - 4 : innerHeight, vw = innerWidth, M = 10, GAP = 13;
      const vis = rects.filter(x => x.bottom > 6 && x.top < vh - 6);
      if (!vis.length) return ocultaBarra();                    // la selección salió de la pantalla: la barra se va con ella
      const bw = barraIn.offsetWidth, bh = barraIn.offsetHeight;
      const primero = vis[0], ultimo = vis[vis.length - 1];
      let abajo = tactil.matches, y, cx = (primero.left + primero.right) / 2;
      if (!abajo) { y = primero.top - GAP - bh; if (y < M) abajo = true; }
      if (abajo) { y = ultimo.bottom + GAP; cx = (ultimo.left + ultimo.right) / 2; if (y + bh > vh - M) { abajo = false; y = Math.max(M, primero.top - GAP - bh); cx = (primero.left + primero.right) / 2; } }
      const x = limita(cx - bw / 2, M, Math.max(M, vw - bw - M));
      barra.style.transform = 'translate3d(' + Math.round(x) + 'px,' + Math.round(y) + 'px,0)';
      barra.style.setProperty('--pico', Math.round(limita(cx - x, 24, Math.max(24, bw - 24))) + 'px');
      barra.classList.toggle('abajo', abajo);
      if (!barra.classList.contains('visible')) requestAnimationFrame(() => barra.classList.add('visible'));
    }
    function actualiza() {
      pendiente = 0;
      if (arrastrando) return ocultaBarra();
      const ids = lee();
      if (!ids) return ocultaBarra();
      ultima = { ids };
      const textos = ids.map(i => F[i].texto);
      barraN.textContent = plural(ids.length, 'frase', 'frases');
      const rb = $('[data-accion="resumen"]', barra);
      rb.disabled = ids.length < MIN_FRASES;
      rb.title = ids.length < MIN_FRASES ? 'Selecciona al menos ' + MIN_FRASES + ' frases para resumir' : 'Resumir (1)';
      $$('[data-accion]', barra).forEach(b => b.classList.toggle('activa', !!est && mismos(est.ids, ids) && b.dataset.accion === est.modo));
      colocaBarra();
    }
    const programa = () => { if (!pendiente) pendiente = requestAnimationFrame(actualiza); };
    const reubica = () => { if (barra.classList.contains('visible')) requestAnimationFrame(colocaBarra); };

    document.addEventListener('selectionchange', programa);
    hoja.addEventListener('pointerdown', () => { arrastrando = true; ocultaBarra(); });
    ['pointerup', 'pointercancel'].forEach(t => document.addEventListener(t, () => { if (arrastrando) { arrastrando = false; programa(); } }, true));
    addEventListener('scroll', reubica, { passive: true });
    addEventListener('resize', () => { reubica(); });
    barra.addEventListener('mousedown', e => e.preventDefault());       // la selección sigue en pie al pulsar un botón

    /* ── 4 · abrir un resultado ───────────────────────────────────────────────────────────────────────────────────── */
    function abre(ids) {
      limpiaMarcas(); limpiaResaltado();
      const textos = ids.map(i => F[i].texto);
      est = { ids, textos, rk: ids.length >= MIN_FRASES ? N.textRank(textos, TODAS) : null, k: 0, modo: 'resumen', terms: null, activos: new Set() };
      est.k = est.rk ? Math.min(K_INICIAL, ids.length - 1) : 0;
      tela.dataset.estado = 'activo';
      vacio.hidden = true; cuerpo.hidden = false;
      const palabras = N.palabras(textos.join(' ')).length;
      fuenteEl.textContent = plural(ids.length, 'frase', 'frases') + ' · ' + plural(palabras, 'palabra', 'palabras');
      construyeArcos();
    }
    function ejecuta(modo, deBarra, porTeclado) {
      const vivo = lee();                                          // lo que está seleccionado ahora, sin esperar al evento
      if (vivo) ultima = { ids: vivo };
      const ids = (ultima && ultima.ids) || (est && est.ids);
      if (!ids) return;
      if (modo === 'resumen' && ids.length < MIN_FRASES) { avisa('Selecciona al menos ' + MIN_FRASES + ' frases para resumir'); return; }
      if (!est || !mismos(est.ids, ids)) abre(ids);
      muestra(modo);
      if (deBarra) {
        const sel = getSelection(); if (sel) sel.removeAllRanges();   // el subrayado del resumen se ve mejor sin la selección encima
        ocultaBarra();
        if (porTeclado) { const t = tabs.find(b => b.dataset.modo === modo); if (t) t.focus({ preventScroll: true }); }
      }
    }
    function muestra(modo) {
      if (!est) return;
      if (modo === 'resumen' && !est.rk) modo = 'ideas';
      est.modo = modo;
      cuerpo.dataset.modo = modo;
      tabs.forEach(b => { const on = b.dataset.modo === modo; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; });
      $$('[data-vista]', cuerpo).forEach(v => {
        const on = v.dataset.vista === modo;
        if (on && v.hidden) { v.hidden = false; v.style.animation = 'none'; void v.offsetWidth; v.style.animation = ''; }
        else v.hidden = !on;
      });
      tabs.find(b => b.dataset.modo === 'resumen').disabled = !est.rk;
      limpiaResaltado(); ocultaSello();
      if (modo === 'resumen') { renderResumen(true); avisa(plural(est.k, 'frase elegida', 'frases elegidas') + ' de ' + est.ids.length); }
      else { limpiaMarcas(); if (modo === 'ideas') renderIdeas(); else renderTerminos(); }
      copiarBtn.hidden = modo !== 'resumen';
      $('.cp-vistas', cuerpo).scrollTop = 0;
    }

    /* ── 5 · resumen: marcas en el texto, lista y arcos ───────────────────────────────────────────────────────────── */
    function limpiaMarcas() {
      F.forEach(f => { f.el.classList.remove('fuente', 'elegida', 'apagada'); f.el.removeAttribute('data-n'); f.el.style.removeProperty('--ret'); });
    }
    function pintaMarcas(primera) {
      const el = elegidasLocal();
      est.ids.forEach((id, j) => {
        const f = F[id], on = el.includes(j), n = el.indexOf(j);
        f.el.classList.add('fuente');
        if (on) { f.el.dataset.n = n + 1; f.el.style.setProperty('--ret', quieto() ? '0ms' : (primera ? n * 170 : 0) + 'ms'); } else { f.el.removeAttribute('data-n'); f.el.style.removeProperty('--ret'); }
        f.el.classList.toggle('elegida', on);
        f.el.classList.toggle('apagada', !on);
      });
    }
    function renderResumen(primera) {
      const n = est.ids.length, max = Math.min(K_MAXIMO, n - 1);
      largo.min = 1; largo.max = max; largo.value = est.k;
      largo.style.setProperty('--p', max > 1 ? ((est.k - 1) / (max - 1) * 100) + '%' : '100%');
      cuenta.innerHTML = '';
      cuenta.append(h('b', null, est.k), ' de ' + n + ' frases');
      pintaMarcas(primera);
      renderLista(primera);
      pintaArcos();
    }
    function renderLista(primera) {
      const el = elegidasLocal(), maxP = Math.max.apply(null, est.rk.puntos);
      const antes = new Map();
      Array.from(lista.children).forEach(li => antes.set(li._id, li.getBoundingClientRect().top));
      const por = new Map(Array.from(lista.children).map(li => [li._id, li]));
      const quedan = new Set(el.map(j => est.ids[j]));
      por.forEach((li, id) => { if (!quedan.has(id)) li.remove(); });
      let previo = null;
      el.forEach((j, n) => {
        const id = est.ids[j];
        let li = por.get(id);
        if (!li) {
          li = h('li', 'cp-r' + (quieto() ? '' : ' entra'));
          li._id = id; li._nuevo = true;
          li.style.setProperty('--ret', (primera ? n * 150 + 120 : 0) + 'ms');
          const num = h('span', 'cp-r-n'); num.setAttribute('aria-hidden', 'true');
          const puntos = h('span', 'cp-r-s');
          const medidor = h('span', 'cp-r-m'); medidor.setAttribute('aria-hidden', 'true'); medidor.appendChild(h('i'));
          const t = h('p', 'cp-r-t', F[id].texto);
          const ir = h('button', 'cp-r-ir'); ir.type = 'button'; ir.appendChild(icono('cp-i-ir'));
          ir.addEventListener('click', () => irA(id));
          li.append(medidor, num, puntos, t, ir);
          li.addEventListener('mouseenter', () => foco(id, true));
          li.addEventListener('mouseleave', () => foco(id, false));
          pronto('entra' + id, () => li.classList.remove('entra'), 900 + (primera ? n * 150 + 120 : 0));
        }
        $('.cp-r-n', li).textContent = n + 1;
        const v = est.rk.puntos[j], ps = $('.cp-r-s', li);
        $('.cp-r-m i', li).style.setProperty('--v', (v / maxP).toFixed(3));
        ps.textContent = coma(v, 2); ps.title = 'Centralidad ' + coma(v, 2) + ' (la más alta gana)';
        const ir = $('.cp-r-ir', li);
        ir.setAttribute('aria-label', 'Ir a la frase ' + (n + 1) + ' en el texto'); ir.title = 'Ir a la frase en el texto';
        if (lista.children[n] !== li) lista.insertBefore(li, lista.children[n] || null);
        previo = li;
      });
      /* FLIP: lo que ya estaba se desliza a su sitio nuevo en vez de saltar */
      if (!quieto()) Array.from(lista.children).forEach(li => {
        if (li._nuevo) { li._nuevo = false; return; }
        const d = antes.get(li._id) - li.getBoundingClientRect().top;
        if (Math.abs(d) > 1) li.animate([{ transform: 'translateY(' + d + 'px)' }, { transform: 'none' }], { duration: 420, easing: CURVA });
      });
      Array.from(lista.children).forEach(li => { li._nuevo = false; });
    }
    largo.addEventListener('input', () => {
      if (!est || !est.rk) return;
      est.k = +largo.value;
      renderResumen(false);
      avisa(plural(est.k, 'frase elegida', 'frases elegidas'));
    });

    /* los arcos: un nodo por frase, un arco por pareja que se parece */
    const ARC = { x0: 22, x1: 318, y: 38 };
    function construyeArcos() {
      arcos.innerHTML = '';
      if (!est.rk) return;
      const n = est.ids.length, W = est.rk.pesos, maxP = Math.max.apply(null, est.rk.puntos);
      const xs = est.ids.map((_, i) => n === 1 ? 170 : ARC.x0 + i * (ARC.x1 - ARC.x0) / (n - 1));
      const pares = [];
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (W[i][j] >= 0.05) pares.push({ i, j, w: W[i][j] });
      pares.sort((a, b) => b.w - a.w);
      const gA = sv('g'), gN = sv('g'), gE = sv('g');
      pares.slice(0, Math.max(6, n * 3)).sort((a, b) => a.w - b.w).forEach(p => {
        const rx = (xs[p.j] - xs[p.i]) / 2, ry = Math.min(rx * 0.9, 30);
        const a = sv('path', { d: 'M' + xs[p.i].toFixed(1) + ' ' + ARC.y + ' A' + rx.toFixed(1) + ' ' + ry.toFixed(1) + ' 0 0 1 ' + xs[p.j].toFixed(1) + ' ' + ARC.y, class: 'cp-ar-a' });
        a.style.strokeWidth = (0.7 + Math.min(1, p.w / 0.5) * 2.6).toFixed(2);
        a.style.opacity = (0.2 + Math.min(1, p.w / 0.5) * 0.55).toFixed(2);
        a._i = p.i; a._j = p.j;
        gA.appendChild(a);
      });
      est.ids.forEach((id, i) => {
        const c = sv('circle', { cx: xs[i].toFixed(1), cy: ARC.y, r: (3.4 + 6 * est.rk.puntos[i] / maxP).toFixed(2), class: 'cp-ar-n' });
        c._i = i;
        c.addEventListener('mouseenter', () => foco(id, true));
        c.addEventListener('mouseleave', () => foco(id, false));
        c.addEventListener('click', () => irA(id));
        gN.appendChild(c);
        if (n <= 14) { const t = sv('text', { x: xs[i].toFixed(1), y: ARC.y + 17, class: 'cp-ar-e' }); t.textContent = i + 1; gE.appendChild(t); }
      });
      arcos.append(gA, gN, gE);
    }
    function pintaArcos() {
      if (!est.rk) return;
      const el = elegidasLocal();
      $$('.cp-ar-a', arcos).forEach(a => a.classList.toggle('on', el.includes(a._i) && el.includes(a._j)));
      $$('.cp-ar-n', arcos).forEach(c => c.classList.toggle('on', el.includes(c._i)));
    }

    /* pasar por una frase del resumen la ilumina en el texto, y al revés */
    function foco(id, on) {
      F[id].el.classList.toggle('foco', on);
      $$('.cp-r', lista).forEach(li => li.classList.toggle('foco', on && li._id === id));
      $$('.cp-ar-n', arcos).forEach(c => c.classList.toggle('foco', on && est && est.ids[c._i] === id));
    }
    hoja.addEventListener('mouseover', e => {
      const f = e.target.closest && e.target.closest('.cp-f.elegida');
      if (!f) return;
      const id = F.findIndex(x => x.el === f);
      $$('.cp-r', lista).forEach(li => li.classList.toggle('foco', li._id === id));
    });
    hoja.addEventListener('mouseout', e => { if (e.target.closest && e.target.closest('.cp-f.elegida')) $$('.cp-r', lista).forEach(li => li.classList.remove('foco')); });

    /* llevar la vista a una frase y señalarla un momento */
    function irA(id) {
      const el = F[id].el;
      el.scrollIntoView({ behavior: quieto() ? 'auto' : 'smooth', block: 'center' });
      el.classList.remove('pulso'); void el.offsetWidth; el.classList.add('pulso');
      pronto('pulso', () => el.classList.remove('pulso'), 1600);
    }

    /* ── 6 · ideas clave y términos ───────────────────────────────────────────────────────────────────────────────── */
    const terminos = () => est.terms || (est.terms = N.terminos(est.textos, fondo, { max: 7 }));
    function renderIdeas() {
      fichas.innerHTML = '';
      const ts = terminos();
      if (!ts.length) { fichas.appendChild(h('li', 'cp-nota', 'La selección es demasiado corta para encontrar términos. Prueba con un párrafo entero.')); return; }
      ts.forEach((t, i) => {
        const li = h('li'), b = h('button', i === 0 ? 't1' : i < 3 ? 't2' : 't3');
        b.type = 'button'; b.setAttribute('aria-pressed', est.activos.has(t.texto));
        b.style.setProperty('--ret', quieto() ? '0ms' : i * 70 + 'ms');
        b.append(h('span', null, t.texto), h('b', null, t.cuenta));
        b.setAttribute('aria-label', t.texto + ', ' + plural(t.cuenta, 'vez', 'veces') + ' en la selección');
        b.addEventListener('click', () => {
          const on = !est.activos.has(t.texto);
          if (on) est.activos.add(t.texto); else est.activos.delete(t.texto);
          b.setAttribute('aria-pressed', on);
          resalta();
          if (on) avisa(plural(rangosDe(t).length, 'aparición', 'apariciones') + ' de «' + t.texto + '»');
        });
        li.appendChild(b); fichas.appendChild(li);
      });
      resalta();
    }
    function renderTerminos() {
      defs.innerHTML = ''; sin.textContent = '';
      const filas = [], faltan = [];
      terminos().slice(0, 6).forEach(t => {
        const e = N.explicacion(t, TODAS);
        if (e.indice >= 0 && e.puntos >= 5) { let f = filas.find(x => x.i === e.indice); if (!f) filas.push(f = { i: e.indice, terms: [] }); f.terms.push(t); } else faltan.push(t.texto);
      });
      filas.forEach((f, k) => {
        const li = h('li'), t = h('p', 'cp-d-t');
        li.style.setProperty('--ret', quieto() ? '0ms' : k * 110 + 'ms');
        f.terms.forEach((x, m) => { if (m) t.append(' · '); t.appendChild(h('span', null, x.texto)); });
        const sec = seccionDe(F[f.i].p);
        t.appendChild(h('em', null, sec ? 'en «' + sec + '»' : 'al principio'));
        const ir = h('button', 'cp-d-ir'); ir.type = 'button'; ir.append('Ver en el texto', icono('cp-i-ir'));
        ir.addEventListener('click', () => irA(f.i));
        li.append(t, h('p', 'cp-d-f', F[f.i].texto), ir);
        defs.appendChild(li);
      });
      if (!filas.length) defs.appendChild(h('li', 'cp-nota', 'El artículo no define ninguno de los términos de esta selección.'));
      if (filas.length && faltan.length) sin.textContent = 'El artículo no explica: ' + faltan.join(', ') + '.';
    }

    /* el título del apartado en el que está un párrafo (null si va antes del primero) */
    function seccionDe(p) {
      let e = parrafos[p].previousElementSibling;
      while (e && e.tagName !== 'H2') e = e.previousElementSibling;
      return e ? e.textContent.trim() : null;
    }
    /* los rangos del DOM de un término en las frases de la selección (para resaltar sin tocar el texto) */
    function rangoEn(el, ini, fin) {
      const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let pos = 0, nodo, a = null, b = null;
      while ((nodo = tw.nextNode())) {
        const f = pos + nodo.length;
        if (!a && ini < f) a = [nodo, ini - pos];
        if (a && fin <= f) { b = [nodo, fin - pos]; break; }
        pos = f;
      }
      if (!a || !b) return null;
      const r = document.createRange(); r.setStart(a[0], a[1]); r.setEnd(b[0], b[1]);
      return r;
    }
    function rangosDe(t) {
      const sec = t.texto.split(/\s+/).map(w => N.raiz(N.sinTildes(w))), rs = [];
      est.ids.forEach(id => {
        const pal = N.palabras(F[id].texto), ra = pal.map(p => N.raiz(N.sinTildes(p.texto)));
        for (let i = 0; i + sec.length <= ra.length; i++) {
          if (!sec.every((s, m) => ra[i + m] === s)) continue;
          const u = pal[i + sec.length - 1], r = rangoEn(F[id].el, pal[i].inicio, u.inicio + u.texto.length);
          if (r) rs.push(r);
        }
      });
      return rs;
    }
    function resalta() {
      if (!('highlights' in CSS)) return;
      CSS.highlights.delete('cp-termino');
      if (!est || !est.activos.size) return;
      const rs = [];
      terminos().filter(t => est.activos.has(t.texto)).forEach(t => rs.push.apply(rs, rangosDe(t)));
      if (rs.length) CSS.highlights.set('cp-termino', new Highlight(...rs));
    }
    function limpiaResaltado() { if ('highlights' in CSS) CSS.highlights.delete('cp-termino'); if (est) est.activos.clear(); }

    /* ── 7 · copiar con cita ──────────────────────────────────────────────────────────────────────────────────────── */
    function textoCopia() {
      const el = elegidasLocal(), base = location.href.split('#')[0];
      const l = ['Resumen de «' + TITULO + '» (' + el.length + ' de ' + est.ids.length + ' frases)', ''];
      el.forEach((j, n) => { const t = F[est.ids[j]].texto; l.push((n + 1) + '. ' + t, '   ' + N.enlaceFragmento(base, t, COMPLETO)); });
      return l.join('\n');
    }
    async function copia(texto) {
      try { await navigator.clipboard.writeText(texto); return true; } catch (e) { /* sin permiso: se prueba el camino antiguo */ }
      try {
        const ta = h('textarea'); ta.value = texto; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
        document.body.appendChild(ta); ta.select();
        const ok = document.execCommand('copy'); ta.remove(); return ok;
      } catch (e) { return false; }
    }
    function ocultaSello() {
      ['selloVa', 'selloFin'].forEach(k => clearTimeout(timers.get(k)));
      sello.hidden = true; sello.classList.remove('se-va', 'estampa');
      $('span', copiarBtn).textContent = 'Copiar con cita';
    }
    async function copiar() {
      if (!est || !est.rk || est.modo !== 'resumen') return false;
      const texto = textoCopia();
      const ok = await copia(texto);
      est.copiado = ok ? texto : null;
      ficha.classList.add('apretada'); pronto('apretada', () => ficha.classList.remove('apretada'), 110);
      const etiqueta = $('span', copiarBtn);
      if (ok) {
        selloT.textContent = 'Copiado · ' + plural(elegidasLocal().length, 'enlace', 'enlaces');
        sello.hidden = false; sello.classList.remove('se-va', 'estampa'); void sello.getBoundingClientRect(); sello.classList.add('estampa');
        etiqueta.textContent = 'Copiado';
        pronto('selloVa', () => { sello.classList.add('se-va'); }, 2300);
        pronto('selloFin', () => { sello.hidden = true; sello.classList.remove('se-va', 'estampa'); etiqueta.textContent = 'Copiar con cita'; }, 2750);
        avisa('Resumen copiado con ' + plural(elegidasLocal().length, 'enlace', 'enlaces') + ' al texto');
      } else {
        avisa('No se pudo copiar: el navegador no lo permite aquí');
        etiqueta.textContent = 'No se pudo copiar';
        pronto('selloFin', () => { etiqueta.textContent = 'Copiar con cita'; }, 2200);
      }
      return ok;
    }

    /* ── 8 · limpiar y volver al principio ────────────────────────────────────────────────────────────────────────── */
    function limpiar() {
      limpiaMarcas(); limpiaResaltado();
      est = null; ultima = null;
      const sel = getSelection(); if (sel) sel.removeAllRanges();
      ocultaBarra();
      tela.dataset.estado = 'vacio';
      cuerpo.hidden = true; vacio.hidden = false; sello.hidden = true;
      lista.innerHTML = ''; arcos.innerHTML = ''; fichas.innerHTML = ''; defs.innerHTML = '';
      cuerpo.dataset.modo = 'resumen';
      tabs.forEach(b => { const on = b.dataset.modo === 'resumen'; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; b.disabled = false; });
      $$('[data-vista]', cuerpo).forEach(v => { v.hidden = v.dataset.vista !== 'resumen'; });
      copiarBtn.hidden = false;
      $('span', copiarBtn).textContent = 'Copiar con cita';
      fuenteEl.textContent = '';
      avisa('Resultado borrado');
    }

    /* ── 9 · los mandos ───────────────────────────────────────────────────────────────────────────────────────────── */
    $$('[data-accion]', barra).forEach(b => b.addEventListener('click', e => ejecuta(b.dataset.accion, true, e.detail === 0)));
    tabs.forEach(b => {
      b.addEventListener('click', () => ejecuta(b.dataset.modo, false));
      b.addEventListener('keydown', e => {
        const i = tabs.indexOf(b), d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (!d) return;
        e.preventDefault();
        const s = tabs[(i + d + tabs.length) % tabs.length];
        s.focus(); if (!s.disabled) ejecuta(s.dataset.modo, false);
      });
    });
    copiarBtn.addEventListener('click', copiar);
    $$('[data-limpiar]', raiz).forEach(b => b.addEventListener('click', limpiar));
    $('[data-ejemplo]', raiz).addEventListener('click', () => { selecciona(1); });
    document.addEventListener('keydown', e => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target.closest && e.target.closest('input[type="text"], textarea, select')) return;
      if (e.key === 'Escape' && (est || barra.classList.contains('visible'))) { limpiar(); return; }
      if ((e.key === 'r' || e.key === 'R') && !(e.target.closest && e.target.closest('button'))) { limpiar(); return; }
      const m = { 1: 'resumen', 2: 'ideas', 3: 'terminos' }[e.key];
      if (m && (barra.classList.contains('visible') || est)) { e.preventDefault(); ejecuta(m, barra.classList.contains('visible'), true); }
    });

    /* ── 10 · lo que se puede llamar desde fuera ──────────────────────────────────────────────────────────────────── */
    function selecciona(i, j) {
      const a = parrafos[i], b = parrafos[j == null ? i : j];
      if (!a || !b) return;
      const r = document.createRange();
      r.selectNodeContents(a); r.setEnd(b, b.childNodes.length);
      const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
      a.scrollIntoView({ block: 'center', behavior: 'auto' });
      actualiza();
    }
    function estado() {
      if (!est) return { modo: null, n: 0 };
      const el = elegidasLocal();
      return {
        modo: est.modo, n: est.ids.length, k: est.k, ids: est.ids.slice(), frases: est.textos.slice(),
        puntos: est.rk ? est.rk.puntos.slice() : [], orden: est.rk ? est.rk.orden.slice() : [], pesos: est.rk ? est.rk.pesos : null,
        elegidas: el.map(j => est.ids[j]), textos: el.map(j => est.textos[j]),
        terminos: est.terms ? est.terms.map(t => ({ texto: t.texto, cuenta: t.cuenta })) : null, copiado: est.copiado || null
      };
    }
    function resumir(k) { ejecuta('resumen', false); if (k && est && est.rk) { est.k = limita(k, 1, Math.min(K_MAXIMO, est.ids.length - 1)); renderResumen(false); } return estado(); }
    const ideas = () => { ejecuta('ideas', false); return estado(); };
    const explica = () => { ejecuta('terminos', false); return estado(); };

    tela.dataset.estado = 'vacio';
    return { selecciona, resumir, ideas, terminos: explica, estado, limpiar, copiar, frases: () => F.map(f => f.texto), enlace: id => N.enlaceFragmento(location.href.split('#')[0], F[id].texto, COMPLETO) };
  }

  window.Compendio = Compendio;
  const raiz = document.querySelector('[data-compendio]');
  if (raiz) window.compendio = Compendio(raiz);
})();
