/* =====================================================================
   Casillero · Moxen
   Un bento que cambia de estructura. Al elegir una celda, esa pasa al
   bloque grande y la rejilla entera se re-tesela: cada celda viaja de
   su caja vieja a la nueva con FLIP (se mide antes y después) y un
   resorte propio, en ola desde la elegida. Nada se deforma por el
   camino: la celda se escala, pero cada pieza de dentro se contraescala
   anclada a su borde (arriba a la izquierda, abajo a la derecha, o se
   estira si es un gráfico), y la curva de las esquinas se corrige en
   cada cuadro. Mientras tanto, las celdas siguen vivas: un contador,
   una onda que corre, un interruptor, un anillo, tareas, un latido.

     Casillero(document.querySelector('[data-casillero]'), {
       periodo: 7400,     // ms del ciclo de las animaciones de dentro
     });

   Las formas de la rejilla están en el CSS (una por celda elegida, con
   grid-template-areas); el ancla de cada pieza también (--cs-ancla).
   Todo lo que se anima son transform y opacity. Los datos son de ejemplo.
   ===================================================================== */
(function () {
  'use strict';

  const PASO = 1 / 240;                // la física a pasos fijos, estable a cualquier fps
  const MUELLE = 250, ROCE = 25;       // las celdas: llegan con un sobrepaso corto
  const RODILLO = 1400, FRENO = 60;    // las cifras: rápidas y casi sin rebote
  const TAU = Math.PI * 2;

  const sujeta = (x, a, b) => Math.max(a, Math.min(b, x));

  function Casillero(raiz, opciones) {
    const o = Object.assign({ periodo: 7400 }, opciones);
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const P = o.periodo;
    // todo lo vivo tiene un período que divide a `periodo`: un vídeo de
    // esa duración en bucle cierra justo, empiece donde empiece
    document.documentElement.style.setProperty('--cs-periodo', P + 'ms');
    const fase = (t, n) => ((t / (P / n)) % 1 + 1) % 1;
    let radio = 22;

    /* ── las cifras que ruedan ──────────────────────────────────────── */
    /* Cada cifra es una tira 0…9 0 con su propio resorte: persigue su
       número «sin dar la vuelta» (las decenas de 1.284 son 128), así gira
       hacia adelante o hacia atrás lo que haga falta y se detiene exacta. */
    const rodillos = [];
    function cifras(el) {
      const n = el.dataset.cifra.length, cont = { el, rod: [], valor: +el.dataset.cifra };
      el.classList.add('cs-cifras');
      el.textContent = '';
      for (let k = n - 1; k >= 0; k--) {
        const col = document.createElement('span'), t = document.createElement('span');
        col.className = 'cs-col'; t.className = 'cs-tira';
        t.innerHTML = '<i>0</i><i>1</i><i>2</i><i>3</i><i>4</i><i>5</i><i>6</i><i>7</i><i>8</i><i>9</i><i>0</i>';
        col.appendChild(t); el.appendChild(col);
        if (k === 3) { const s = document.createElement('span'); s.className = 'cs-sep'; s.textContent = '.'; el.appendChild(s); }
        const r = { t, p: Math.pow(10, k), pos: 0, v: 0, meta: 0 };
        cont.rod.push(r); rodillos.push(r);
      }
      fija(cont, cont.valor, true);
      return cont;
    }
    function fija(c, v, ya) {
      c.valor = v;
      c.rod.forEach(r => { r.meta = Math.floor(v / r.p + 1e-6); if (ya || reduce) { r.pos = r.meta; r.v = 0; } });
    }
    const contadores = {};
    raiz.querySelectorAll('[data-cifra]').forEach(el => { const c = cifras(el); if (el.dataset.vida) contadores[el.dataset.vida] = c; });

    /* ── lo que vive dentro de cada celda ───────────────────────────── */
    const q = s => raiz.querySelector(s), qa = s => Array.from(raiz.querySelectorAll(s));
    const barras = qa('.cs-barras i'), altos = [.42, .56, .47, .63, .55, .71, .64, .79, .7, .86, .8, .97];
    // la onda: dos vueltas de una curva periódica (cada vuelta mide 400), para correrla sin costura
    const onda = x => 52 - 17 * Math.sin(TAU * x / 400 * 2 + .5) - 9 * Math.sin(TAU * x / 400 * 5 + 1.7) - 5 * Math.sin(TAU * x / 400 * 9 + .3);
    let d = 'M0 ' + onda(0).toFixed(1);
    for (let x = 4; x <= 800; x += 4) d += ' L' + x + ' ' + onda(x).toFixed(1);
    q('.cs-onda-trazo').setAttribute('d', d);
    q('.cs-onda-area').setAttribute('d', d + ' L800 100 L0 100 Z');
    const ondaSvg = q('.cs-onda svg'), punto = q('.cs-onda-punto'), ondaCaja = q('.cs-onda');
    const interruptor = q('.cs-interruptor'), estado = q('.cs-estado'), minis = qa('.cs-mini');
    // el anillo: 48 marcas alrededor, que se encienden según el porcentaje
    const svgAnillo = q('.cs-anillo svg');
    let marcas = '';
    for (let i = 0; i < 48; i++) {
      const a = i / 48 * TAU - Math.PI / 2, c = Math.cos(a), s = Math.sin(a);
      marcas += '<line x1="' + (60 + c * 44).toFixed(2) + '" y1="' + (60 + s * 44).toFixed(2) + '" x2="' + (60 + c * 54).toFixed(2) + '" y2="' + (60 + s * 54).toFixed(2) + '"/>';
    }
    svgAnillo.innerHTML = marcas;
    const lineas = Array.from(svgAnillo.children);
    q('.cs-uptime').innerHTML = Array.from({ length: 40 }, (_, i) => '<i' + (i === 26 ? ' class="cs-falla is-falla"' : '') + '></i>').join('');
    q('.cs-eq').innerHTML = '<i></i>'.repeat(40);
    const eq = qa('.cs-eq i'), tareas = qa('.cs-lista li');
    const estados = new Map();
    // cambia una clase solo cuando de verdad cambia (no se toca el DOM a cada cuadro)
    const marca = (el, c, si) => { const k = estados.get(el) || {}; if (k[c] !== si) { k[c] = si; estados.set(el, k); el.classList.toggle(c, si); } };

    function vive(t) {
      // A: los meses respiran
      const fa = fase(t, 2) * TAU;
      barras.forEach((b, i) => { b.style.transform = 'scaleY(' + (altos[i] * (.9 + .1 * Math.sin(fa + i * .7))).toFixed(4) + ')'; });
      // B: el contador cambia a saltos, como un dato en vivo, y la onda corre con su punto encima
      const fb = fase(t, 1) * TAU, tic = Math.floor(fase(t, 1) * 16) / 16 * TAU;
      fija(contadores.visitas, Math.round(1284 + 38 * Math.sin(tic) + 14 * Math.sin(3 * tic + 1.3)));
      const corre = fase(t, 2);
      ondaSvg.style.transform = 'translateX(' + (-corre * 50).toFixed(3) + '%)';
      punto.style.transform = 'translateY(' + (onda(corre * 400 + 336) / 100 * altoOnda).toFixed(2) + 'px)';
      // C: el interruptor cambia cada cuarto de ciclo; los de abajo, desfasados
      const fc = fase(t, 1), on = Math.floor(fc * 4) % 2 === 0;
      marca(interruptor, 'is-on', on);
      marca(estado, 'is-off', !on);
      minis.forEach((m, i) => marca(m, 'is-on', Math.floor(((fc + .12 + i * .21) % 1) * 4) % 2 === 0));
      // D: la meta oscila entre 68 y 76 %
      const pct = 72 + 4 * Math.sin(fb + .6), llenas = Math.round(pct / 100 * 48);
      lineas.forEach((l, i) => marca(l, 'is-lleno', i < llenas));
      fija(contadores.meta, Math.round(pct));
      fija(contadores.ventas, Math.round(52 * pct / 100));
      // F: las tareas se marcan una tras otra y al final se limpian juntas
      let hechas = 0;
      tareas.forEach((li, i) => { const si = fc >= .08 + i * .14 && fc < .9; if (si) hechas++; marca(li, 'is-hecha', si); });
      fija(contadores.tareas, hechas);
      // G: el ecualizador: dos ondas que se cruzan, distintas en cada barra
      const fg = fase(t, 1) * TAU;
      eq.forEach((b, i) => {
        const h = .5 + .3 * Math.sin(3 * fg + i * .55) + .2 * Math.sin(7 * fg - i * 1.3);
        b.style.transform = 'scaleY(' + sujeta(.12 + .88 * h, .08, 1).toFixed(4) + ')';
      });
      const tg = Math.floor(fase(t, 1) * 8) / 8 * TAU;
      fija(contadores.latencia, Math.round(84 + 5 * Math.sin(2 * tg) + 3 * Math.sin(5 * tg + 2)));
    }

    /* ── la rejilla ─────────────────────────────────────────────────── */
    /* Cada celda guarda su caja visible (x, y, ancho, alto, en px de la
       rejilla) y la caja que le da el grid (L). Al cambiar de forma solo
       cambia L: la caja visible sigue donde estaba y su resorte la lleva.
       Si se elige otra a medio viaje, sale desde donde va, sin saltos. */
    const celdas = qa('.cs-celda').map(el => ({ el, id: el.dataset.celda, piezas: Array.from(el.children).map(p => ({ el: p })),
      L: null, x: 0, y: 0, w: 1, h: 1, vx: 0, vy: 0, vw: 0, vh: 0, suelta: 0, quieta: false }));
    let actual = raiz.dataset.forma, altoOnda = 0;

    // lo que da el grid, más dónde queda cada pieza y a qué borde se ancla
    function mide() {
      radio = parseFloat(getComputedStyle(raiz).getPropertyValue('--cs-radio')) || 22;
      celdas.forEach(c => {
        c.L = { x: c.el.offsetLeft, y: c.el.offsetTop, w: c.el.offsetWidth || 1, h: c.el.offsetHeight || 1 };
        c.piezas.forEach(p => {
          const antes = [p.x, p.y, p.w, p.h];
          p.x = p.el.offsetLeft; p.y = p.el.offsetTop; p.w = p.el.offsetWidth; p.h = p.el.offsetHeight;
          // ¿la pieza cambió de forma con el nuevo tamaño de la celda (otra variante del CSS)?
          p.cambia = antes[0] != null && [p.x, p.y, p.w, p.h].some((v, i) => Math.abs(v - antes[i]) > 6);
          const a = getComputedStyle(p.el).getPropertyValue('--cs-ancla').trim().split(/\s+/);
          p.ax = a[0] || 'izq'; p.ay = a[1] || 'arr';
        });
        c.quieta = false;
      });
      altoOnda = ondaCaja.offsetHeight;
    }

    function elige(id) {
      if (id === actual) return;
      actual = id;
      raiz.dataset.forma = id;
      celdas.forEach(c => { const si = c.id === id; c.el.classList.toggle('is-grande', si); c.el.setAttribute('aria-pressed', si); });
      mide();
      /* La ola: la elegida sale primero y las demás según su distancia
         a ella. La elegida viaja por encima de todas. */
      const e = celdas.find(c => c.id === id), ex = e.x + e.w / 2, ey = e.y + e.h / 2, ahora = performance.now();
      celdas.forEach(c => {
        /* Las piezas que cambian de variante (el número que crece, el
           gráfico que aparece) no pueden mostrarse a medias: se apagan y
           vuelven a encenderse a medida que la celda llega a su tamaño. */
        c.d0 = Math.abs(c.w - c.L.w) + Math.abs(c.h - c.L.h);
        c.piezas.forEach(p => { if (p.cambia && !reduce && c.d0 > 8) { p.op = 0; p.el.style.opacity = 0; } });
        const dist = Math.hypot(c.x + c.w / 2 - ex, c.y + c.h / 2 - ey);
        c.suelta = ahora + (c === e ? 0 : Math.min(130, 25 + dist * .11));
        c.el.style.zIndex = c === e ? 3 : 1;
        if (reduce) { c.x = c.L.x; c.y = c.L.y; c.w = c.L.w; c.h = c.L.h; }
      });
      arranca();
    }
    celdas.forEach(c => c.el.addEventListener('click', () => elige(c.id)));

    function resortes(dt, t) {
      for (const c of celdas) {
        if (t < c.suelta) continue;
        const L = c.L;
        c.vx += (MUELLE * (L.x - c.x) - ROCE * c.vx) * dt; c.x += c.vx * dt;
        c.vy += (MUELLE * (L.y - c.y) - ROCE * c.vy) * dt; c.y += c.vy * dt;
        c.vw += (MUELLE * (L.w - c.w) - ROCE * c.vw) * dt; c.w += c.vw * dt;
        c.vh += (MUELLE * (L.h - c.h) - ROCE * c.vh) * dt; c.h += c.vh * dt;
      }
      for (const r of rodillos) { r.v += (RODILLO * (r.meta - r.pos) - FRENO * r.v) * dt; r.pos += r.v * dt; }
    }

    /* ── el FLIP ───────────────────────────────────────────────────── */
    /* La celda se lleva de su caja de grid a la visible con translate y
       scale desde la esquina. Cada pieza recibe la transformación
       inversa, más el corrimiento que la mantiene pegada a su borde:
       «izq»/«arr» quedan donde están, «der»/«aba» siguen al borde
       opuesto, «centro» al medio y «estira» se deja escalar (un gráfico
       puede estirarse; una letra no). */
    function pinta() {
      for (const c of celdas) {
        const L = c.L, sx = c.w / L.w, sy = c.h / L.h, dx = c.x - L.x, dy = c.y - L.y;
        if (Math.abs(sx - 1) < 1e-4 && Math.abs(sy - 1) < 1e-4 && Math.abs(dx) < .05 && Math.abs(dy) < .05) {
          if (!c.quieta) {
            c.quieta = true;
            c.el.style.transform = c.el.style.borderRadius = '';
            c.piezas.forEach(p => { p.el.style.transform = ''; if (p.op != null) { p.op = null; p.el.style.opacity = ''; } });
          }
          continue;
        }
        c.quieta = false;
        c.el.style.transform = 'translate(' + dx.toFixed(2) + 'px, ' + dy.toFixed(2) + 'px) scale(' + sx.toFixed(4) + ', ' + sy.toFixed(4) + ')';
        // la curva de las esquinas, corregida: si no, se aplastaría con la escala
        c.el.style.borderRadius = (radio / sx).toFixed(2) + 'px / ' + (radio / sy).toFixed(2) + 'px';
        const llega = c.d0 > 8 ? 1 - (Math.abs(c.w - L.w) + Math.abs(c.h - L.h)) / c.d0 : 1;
        for (const p of c.piezas) {
          if (p.op != null && p.op < 1) { p.op = Math.max(p.op, sujeta((llega - .25) / .45, 0, 1)); p.el.style.opacity = p.op.toFixed(3); }
          let kx = 1 / sx, ky = 1 / sy, X = p.x, Y = p.y;
          if (p.ax === 'der') X = c.w - (L.w - p.x);
          else if (p.ax === 'centro') X = p.x + (c.w - L.w) / 2;
          else if (p.ax === 'estira') { X = p.x * sx; kx = 1; }
          if (p.ay === 'aba') Y = c.h - (L.h - p.y);
          else if (p.ay === 'centro') Y = p.y + (c.h - L.h) / 2;
          else if (p.ay === 'estira') { Y = p.y * sy; ky = 1; }
          p.el.style.transform = 'translate(' + (X / sx - p.x).toFixed(2) + 'px, ' + (Y / sy - p.y).toFixed(2) + 'px) scale(' + kx.toFixed(4) + ', ' + ky.toFixed(4) + ')';
        }
      }
      for (const r of rodillos) r.t.style.transform = 'translateY(' + (-((r.pos % 10 + 10) % 10) * 100 / 11).toFixed(3) + '%)';
    }

    /* ── el cuadro ─────────────────────────────────────────────────── */
    let raf = 0, antes = 0, resto = 0, visible = true;
    function bucle(t) {
      raf = 0;
      const dt = antes ? Math.min(.05, (t - antes) / 1000) : 1 / 60;
      antes = t;
      vive(t);
      resto += dt;
      while (resto >= PASO) { resortes(PASO, t); resto -= PASO; }
      pinta();
      if (visible) raf = requestAnimationFrame(bucle);
      else antes = 0;
    }
    const arranca = () => { if (reduce) { pinta(); return; } if (!raf) raf = requestAnimationFrame(bucle); };
    if ('IntersectionObserver' in window) new IntersectionObserver(e => { visible = e[e.length - 1].isIntersecting; if (visible) arranca(); }).observe(raiz);

    // al cambiar el tamaño, las cajas se ponen en su sitio sin animar
    function asienta() {
      mide();
      celdas.forEach(c => { c.x = c.L.x; c.y = c.L.y; c.w = c.L.w; c.h = c.L.h; c.vx = c.vy = c.vw = c.vh = 0; });
      pinta();
    }
    let espera = 0;
    addEventListener('resize', () => { cancelAnimationFrame(espera); espera = requestAnimationFrame(asienta); });
    asienta();
    // con movimiento reducido, todo queda quieto en un momento que se lee bien
    if (reduce) { vive(P * .3); rodillos.forEach(r => { r.pos = r.meta; }); pinta(); }
    else arranca();
    if (document.fonts) document.fonts.ready.then(asienta);

    return { elige };
  }

  window.Casillero = Casillero;
})();
