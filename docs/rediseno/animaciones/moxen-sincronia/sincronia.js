/* =====================================================================
   Sincronía · Moxen
   Un panel de análisis con filtro cruzado. Tres gráficos (barras por
   canal, línea por día y anillo por dispositivo) y cuatro cifras viven
   sobre los mismos datos: pulsar una barra, pulsar una porción del
   anillo o arrastrar sobre la línea no cambia de pantalla, sino que
   filtra a la vez todo lo demás.

   Cómo se lee un filtro:
   · El gráfico donde se pulsa no se filtra a sí mismo: lo elegido queda
     en índigo y lo demás se atenúa.
   · Los otros dos se redibujan solo con esa parte (los datos son
     resortes que viajan en cascada) y el total de antes queda detrás,
     como un fantasma gris, para ver cuánto pesa lo elegido.
   · Las cifras ruedan, dígito a dígito, a su nuevo valor y dicen qué
     parte del total son.
   · Cada filtro entra arriba como un chip con resorte. Se combinan
     (canal + dispositivo + rango de días). Pulsar un chip, «Limpiar» o
     Esc los libera y los datos vuelven con una ola.

   Montaje (el HTML de index.html es la plantilla):
     const s = Sincronia(document.querySelector('[data-sincronia]'), {
       datos: genera(0x51C0),     // { canales, dispositivos, dias, S, O, R } (ver genera())
       alCambiar: ({ canal, dispositivo, rango }) => {},   // al cambiar cualquier filtro
     });
     s.filtra({ canal: 3, rango: [14, 21] });   // pone filtros desde el código
     s.limpia();                                  // libera todos

   Tus datos: S[c][d][t] son visitas, O pedidos y R ingresos, por canal c,
   dispositivo d y día t (cualquier tamaño: se leen de `datos`). Los colores
   y las medidas están en variables --sn-* del CSS. Teclado: cada barra y cada
   fila de la leyenda es un botón (flechas para moverse); en la línea, ← →
   mueven el cursor, Mayús + ← → eligen un rango, Intro elige el día, y Esc
   quita todos los filtros. Sin dependencias; el tiempo sale de
   requestAnimationFrame y de timers, y el azar lleva semilla (mulberry32).
   ===================================================================== */
(function () {
  'use strict';

  /* ── utilidades ───────────────────────────────────────────────────── */
  const mq = matchMedia('(prefers-reduced-motion: reduce)');
  const quieto = () => mq.matches;
  const lim = (v, a, b) => Math.max(a, Math.min(b, v));

  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  // un resorte con espera: `lanza` fija la meta (ahora o tras un retardo, para las cascadas)
  const resorte = (x, k, c) => ({ x, v: 0, meta: x, k, c, espera: 0, pend: x });
  function lanza(r, meta, espera) {
    if (quieto()) { r.x = r.meta = r.pend = meta; r.v = 0; r.espera = 0; return; }
    r.pend = meta; r.espera = espera || 0;
    if (!r.espera) r.meta = meta;
  }
  // avanza un resorte (subpasos de 1/240 s) y dice si sigue en movimiento
  function tira(r, dt) {
    if (r.espera > 0) { r.espera -= dt; if (r.espera <= 0) r.meta = r.pend; return true; }
    if (Math.abs(r.v) < .02 && Math.abs(r.meta - r.x) < .0008) { r.x = r.meta; r.v = 0; return false; }
    for (let h = dt; h > 1e-6; h -= 1 / 240) {
      const s = Math.min(h, 1 / 240);
      r.v += (r.k * (r.meta - r.x) - r.c * r.v) * s;
      r.x += r.v * s;
    }
    return true;
  }

  // un resorte convertido en curva CSS linear(), para lo que se anima con la Web Animations API
  function muelle(k, c) {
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
  const anima = (el, frames, o) => (quieto() || !el.animate) ? null : el.animate(frames, o);

  // un solo reloj para todo lo que se mueve: se duerme cuando nada se mueve
  const activos = new Set();
  let raf = 0, antes = 0;
  function bucle(t) {
    raf = 0;
    const dt = antes ? Math.min((t - antes) / 1000, 1 / 20) : 1 / 60; antes = t;
    for (const cb of Array.from(activos)) if (!cb(dt)) activos.delete(cb);
    if (activos.size) raf = requestAnimationFrame(bucle); else antes = 0;
  }
  function despierta(cb) { activos.add(cb); if (!raf) raf = requestAnimationFrame(bucle); }

  // 48230 → «48.230»  ·  7,4 → «7,4»
  const miles = n => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const dec = (v, n) => v.toFixed(n).replace('.', ',');

  /* =====================================================================
     Los datos de ejemplo
     Visitas, pedidos e ingresos por canal, dispositivo y día (30 días, del
     15 de septiembre al 14 de octubre). Llevan una campaña de correo
     (1–4 de octubre) y un pico en redes (23–24 de septiembre) para que los
     filtros cuenten algo. Sustitúyelos por los tuyos con la misma forma.
     ===================================================================== */
  const CANALES = ['Búsqueda', 'Directo', 'Social', 'Correo', 'Referidos'];
  const DISPS = ['Móvil', 'Escritorio', 'Tableta'];
  const DIAS = 30;
  function genera(semilla) {
    const r = mulberry32(semilla);
    const base = [610, 370, 240, 140, 96];
    const reparto = [[.52, .40, .08], [.38, .55, .07], [.82, .13, .05], [.58, .34, .08], [.40, .52, .08]];
    const conv = [.028, .046, .012, .061, .034], dconv = [.8, 1.25, .95], ticket = [46, 58, 31, 49, 64];
    const cubo = () => CANALES.map(() => DISPS.map(() => new Array(DIAS).fill(0)));
    const S = cubo(), O = cubo(), R = cubo();
    for (let t = 0; t < DIAS; t++) {
      const finde = (1 + t) % 7 >= 5;        // el día 0 (15 de septiembre) es martes
      for (let c = 0; c < CANALES.length; c++) {
        let f = 1 + t * .006;
        f *= finde ? (c === 2 ? 1.25 : .68) : 1;
        if (c === 3 && t >= 16 && t <= 19) f *= [3.2, 4.6, 3.8, 2.2][t - 16];
        if (c === 2 && t >= 8 && t <= 9) f *= 1.9;
        for (let d = 0; d < DISPS.length; d++) {
          const s = Math.round(base[c] * f * reparto[c][d] * (.86 + .28 * r()));
          const o = Math.round(s * conv[c] * dconv[d] * (.8 + .4 * r()));
          S[c][d][t] = s; O[c][d][t] = o; R[c][d][t] = Math.round(o * ticket[c] * (.9 + .2 * r()));
        }
      }
    }
    return { canales: CANALES, dispositivos: DISPS, dias: DIAS, S, O, R };
  }
  // el día t en texto: 0 → «15 sep», 16 → «1 oct»
  const fecha = t => { const d = 15 + t; return d <= 30 ? d + ' sep' : (d - 30) + ' oct'; };

  /* =====================================================================
     Los rodillos: cada cifra es una columna con una tira 0‥9 que gira
     (hacia delante si el número sube y hacia atrás si baja). Las de la
     derecha salen primero, como un odómetro; el borroso depende de la
     velocidad. Los signos ($ . , %) son fijos.
     ===================================================================== */
  function Rodillo(contenedor) {
    const raiz = document.createElement('span');
    raiz.className = 'sn-rod';
    contenedor.appendChild(raiz);
    let cols = [], texto = '', alto = 38, enCola = false;

    function creaCol(ch, nuevo) {
      const el = document.createElement('span');
      if (/\d/.test(ch)) {
        el.className = 'sn-rod-col';
        const t = document.createElement('span');
        t.className = 'sn-rod-tira';
        t.innerHTML = '<i>0</i><i>1</i><i>2</i><i>3</i><i>4</i><i>5</i><i>6</i><i>7</i><i>8</i><i>9</i><i>0</i>';
        el.appendChild(t);
        return { el, tira: t, tipo: 'd', x: 0, v: 0, meta: 0, k: 125, c: 15, espera: 0, pend: 0, nuevo };
      }
      el.className = 'sn-rod-sep'; el.textContent = ch === ' ' ? ' ' : ch;
      return { el, tipo: 's', nuevo };
    }
    function pinta(c) {
      const p = ((c.x % 10) + 10) % 10;
      c.tira.style.transform = 'translate3d(0,' + (-p * alto).toFixed(2) + 'px,0)';
      const b = Math.min(2.4, Math.abs(c.v) * alto / 800);
      c.tira.style.filter = b > .3 ? 'blur(' + b.toFixed(2) + 'px)' : '';
    }
    function tick(dt) {
      let mueve = false;
      for (const c of cols) {
        if (c.tipo !== 'd') continue;
        if (c.espera > 0) { c.espera -= dt; if (c.espera <= 0) c.meta = c.pend; mueve = true; continue; }
        if (Math.abs(c.v) < .02 && Math.abs(c.meta - c.x) < .003) {
          if (c.x !== c.meta || c.v !== 0 || c.pend !== c.meta) { c.x = c.meta = c.pend = ((c.meta % 10) + 10) % 10; c.v = 0; pinta(c); }
          continue;
        }
        for (let h = dt; h > 1e-6; h -= 1 / 240) {
          const s = Math.min(h, 1 / 240);
          c.v += (c.k * (c.meta - c.x) - c.c * c.v) * s;
          c.x += c.v * s;
        }
        pinta(c); mueve = true;
      }
      if (!mueve) enCola = false;
      return mueve;
    }
    function pon(nuevo, inicial) {
      const a = Array.from(nuevo);
      const num = s => parseInt(s.replace(/\D/g, ''), 10) || 0;
      const sube = num(nuevo) >= num(texto);
      texto = nuevo;
      contenedor.setAttribute('role', 'text');
      contenedor.setAttribute('aria-label', nuevo);
      const d0 = cols.find(c => c.tipo === 'd');
      if (d0) alto = d0.el.offsetHeight || alto;
      while (cols.length > a.length) cols.shift().el.remove();
      while (cols.length < a.length) {
        const c = creaCol(a[a.length - cols.length - 1], true);
        raiz.insertBefore(c.el, raiz.firstChild);
        cols.unshift(c);
      }
      for (let i = 0; i < a.length; i++) {
        let c = cols[i];
        const ch = a[i], dig = /\d/.test(ch);
        if (dig !== (c.tipo === 'd')) {                       // cambia el tipo de la columna: se sustituye
          const n = creaCol(ch, true);
          raiz.replaceChild(n.el, c.el); cols[i] = c = n;
        }
        c.el.setAttribute('aria-hidden', 'true');
        if (!dig) { c.el.textContent = ch === ' ' ? ' ' : ch; continue; }
        const d = +ch;
        if (c.nuevo) {
          c.nuevo = false;
          alto = c.el.offsetHeight || alto;
          if (inicial && !quieto()) { c.x = c.meta = 0; c.pend = d + 10; c.espera = .12 + i * .075; pinta(c); }
          else { c.x = c.meta = c.pend = d; pinta(c); if (!inicial && !quieto()) c.el.classList.add('sn-rod-entra'); }
          continue;
        }
        const actual = ((Math.round(c.pend) % 10) + 10) % 10;
        if (actual === d) continue;
        if (quieto()) { c.x = c.meta = c.pend = d; c.v = 0; c.espera = 0; pinta(c); continue; }
        const paso = sube ? ((d - actual + 10) % 10) : -((actual - d + 10) % 10);
        c.pend = c.pend + paso;
        c.espera = (a.length - 1 - i) * .05;
        if (!c.espera) c.meta = c.pend;
      }
      if (!enCola) { enCola = true; despierta(tick); }
    }
    return { pon };
  }

  /* =====================================================================
     El panel
     ===================================================================== */
  function Sincronia(raiz, opciones) {
    const o = Object.assign({ datos: null, alCambiar: null }, opciones);
    const D = o.datos || genera(0x51C0);
    const NC = D.canales.length, ND = D.dispositivos.length, NT = D.dias;
    const $ = s => raiz.querySelector(s);
    const $$ = s => Array.from(raiz.querySelectorAll(s));
    const vivo = $('[data-vivo]');
    const anuncia = t => { vivo.textContent = ''; setTimeout(() => { vivo.textContent = t; }, 40); };

    /* ── los filtros y la suma de los datos ─────────────────────────── */
    // f.c: canal · f.d: dispositivo · f.r: [primer día, último día] (o null cuando no hay filtro)
    const f = { c: null, d: null, r: null };
    const sin = { c: null, d: null, r: null };
    // suma visitas (s), pedidos (o) e ingresos (r) por una dimensión ('c', 'd', 't' o null = total),
    // respetando todos los filtros menos el de su propia dimensión: así un gráfico no se filtra a sí mismo
    function agg(filtro, dim) {
      const n = dim === 'c' ? NC : dim === 'd' ? ND : dim === 't' ? NT : 1;
      const out = Array.from({ length: n }, () => ({ s: 0, o: 0, r: 0 }));
      for (let c = 0; c < NC; c++) {
        if (dim !== 'c' && filtro.c != null && c !== filtro.c) continue;
        for (let d = 0; d < ND; d++) {
          if (dim !== 'd' && filtro.d != null && d !== filtro.d) continue;
          for (let t = 0; t < NT; t++) {
            if (dim !== 't' && filtro.r && (t < filtro.r[0] || t > filtro.r[1])) continue;
            const x = out[dim === 'c' ? c : dim === 'd' ? d : dim === 't' ? t : 0];
            x.s += D.S[c][d][t]; x.o += D.O[c][d][t]; x.r += D.R[c][d][t];
          }
        }
      }
      return out;
    }
    const gC = agg(sin, 'c'), gT = agg(sin, 't'), gD = agg(sin, 'd'), gTot = agg(sin, null)[0];
    const maxC = Math.max(...gC.map(x => x.s));
    const maxT = Math.max(...gT.map(x => x.s));
    const pasoY = [100, 200, 250, 400, 500, 1000, 2000].find(p => p * 5 >= maxT * 1.06) || 2000;
    const techo = pasoY * 5;
    const hayFiltros = () => f.c != null || f.d != null || !!f.r;

    /* =================================================================
       Las barras por canal
       ================================================================= */
    const listaB = $('[data-barras]');
    const barras = D.canales.map((nombre, i) => {
      const li = document.createElement('li');
      li.innerHTML = '<button class="sn-barra" type="button" aria-pressed="false" data-barra="' + i + '" tabindex="' + (i ? -1 : 0) + '">' +
        '<span class="sn-barra-n">' + nombre + '</span>' +
        '<span class="sn-pista"><i class="sn-b-fant"></i><i class="sn-b-main"></i></span>' +
        '<span class="sn-barra-v">0</span></button>';
      listaB.appendChild(li);
      const btn = li.firstChild;
      const b = { btn, fant: btn.querySelector('.sn-b-fant'), main: btn.querySelector('.sn-b-main'), val: btn.querySelector('.sn-barra-v'), v: resorte(0, 150, 17), dim: resorte(0, 170, 19) };
      b.fant.style.width = (gC[i].s / maxC * 100).toFixed(2) + '%';
      btn.addEventListener('click', () => alternaCanal(i));
      return b;
    });
    function pintaBarras() {
      barras.forEach(b => {
        const v = lim(b.v.x, 0, 1);
        b.main.style.clipPath = 'inset(0 ' + (100 - v * 100).toFixed(2) + '% 0 0 round 9px)';
        b.main.style.opacity = (1 - .72 * lim(b.dim.x, 0, 1)).toFixed(3);
        b.val.textContent = miles(Math.max(0, b.v.x) * maxC);
      });
    }
    function alternaCanal(i) { cambia({ c: f.c === i ? null : i }); }
    listaB.addEventListener('keydown', e => moverFoco(e, barras.map(b => b.btn)));

    // flechas entre los botones de una lista (el único con tabindex 0 es el último enfocado)
    function moverFoco(e, btns) {
      const claves = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };
      const i = btns.indexOf(document.activeElement);
      if (i < 0) return;
      let n = i;
      if (e.key in claves) n = (i + claves[e.key] + btns.length) % btns.length;
      else if (e.key === 'Home') n = 0;
      else if (e.key === 'End') n = btns.length - 1;
      else return;
      e.preventDefault();
      btns.forEach((b, k) => { b.tabIndex = k === n ? 0 : -1; });
      btns[n].focus();
    }

    /* =================================================================
       La línea por día, con selección de rango
       ================================================================= */
    const plot = $('[data-plot]');
    const svg = $('[data-svg]');
    const rej = $('[data-rej]');
    const elFantArea = $('[data-fant-area]'), elFant = $('[data-fant]'), elArea = $('[data-area]');
    const elLinea = $('[data-linea]'), elTenue = $('[data-linea-tenue]');
    const clip = $('[data-clip]'), banda = $('[data-banda]');
    const cursorG = $('[data-cursor]'), guia = $('[data-guia]');
    const asas = $('[data-asas]'), asaA = $('[data-asa-a]'), asaB = $('[data-asa-b]');
    const ejeX = $('[data-ejex]'), etqRango = $('[data-etq-rango]');
    const tip = $('[data-tip]'), tipValor = $('[data-tip-valor]'), tipFecha = $('[data-tip-fecha]');
    const ML = 48, MR = 12, MT = 14, MB = 30;
    let W = 0, H = 0, paso = 1;
    const pt = Array.from({ length: NT }, () => resorte(0, 130, 16));
    const rx0 = resorte(0, 230, 25), rx1 = resorte(0, 230, 25), bandaOp = resorte(0, 220, 26);
    const cur = { x: resorte(0, 520, 36), on: resorte(0, 300, 30), dia: Math.floor(NT / 2) };
    const px = i => ML + paso * (i + .5);
    const py = v => MT + (H - MT - MB) * (1 - v);
    const diaEn = x => lim(Math.floor((x - ML) / paso), 0, NT - 1);

    // curva suave (Catmull-Rom → Bézier) por los puntos; nunca por debajo de la base
    function suave(p) {
      const base = py(0);
      let d = 'M' + p[0][0].toFixed(1) + ' ' + p[0][1].toFixed(1);
      for (let i = 0; i < p.length - 1; i++) {
        const p0 = p[i - 1] || p[i], p1 = p[i], p2 = p[i + 1], p3 = p[i + 2] || p2;
        const c1y = Math.min(base, p1[1] + (p2[1] - p0[1]) / 6), c2y = Math.min(base, p2[1] - (p3[1] - p1[1]) / 6);
        d += 'C' + (p1[0] + (p2[0] - p0[0]) / 6).toFixed(1) + ' ' + c1y.toFixed(1) + ' ' + (p2[0] - (p3[0] - p1[0]) / 6).toFixed(1) + ' ' + c2y.toFixed(1) + ' ' + p2[0].toFixed(1) + ' ' + p2[1].toFixed(1);
      }
      return d;
    }
    const cierra = (d, p) => d + 'L' + p[p.length - 1][0].toFixed(1) + ' ' + py(0).toFixed(1) + 'L' + p[0][0].toFixed(1) + ' ' + py(0).toFixed(1) + 'Z';

    function mide() {
      W = plot.clientWidth; H = plot.clientHeight;
      if (!W || !H) return;
      svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
      paso = (W - ML - MR) / NT;
      // rejilla y números del eje vertical
      rej.textContent = '';
      for (let k = 0; k <= 5; k++) {
        const y = py(k / 5);
        const l = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        l.setAttribute('class', 'sn-rej-l'); l.setAttribute('x1', ML); l.setAttribute('x2', W - MR); l.setAttribute('y1', y); l.setAttribute('y2', y);
        const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        t.setAttribute('class', 'sn-rej-t'); t.setAttribute('x', ML - 10); t.setAttribute('y', y + 4); t.setAttribute('text-anchor', 'end');
        t.textContent = miles(k * pasoY);
        rej.appendChild(l); rej.appendChild(t);
      }
      // fechas del eje horizontal (la primera y cada semana)
      ejeX.textContent = '';
      const cada = W < 400 ? 14 : 7;
      for (let i = 0; i < NT; i += cada) {
        const s = document.createElement('span');
        s.style.left = px(i).toFixed(1) + 'px'; s.textContent = fecha(i);
        ejeX.appendChild(s);
      }
      // el fantasma: el total sin filtros
      const pf = gT.map((x, i) => [px(i), py(x.s / techo)]);
      const df = suave(pf);
      elFant.setAttribute('d', df); elFantArea.setAttribute('d', cierra(df, pf));
      // el rango y el cursor van a donde corresponde, sin trayecto
      posRango(true);
      cur.x.x = cur.x.meta = px(cur.dia);
      guia.setAttribute('y1', MT); guia.setAttribute('y2', py(0));
      clip.setAttribute('y', 0); clip.setAttribute('height', H);
      pintaLinea(); pintaCursor();
    }
    // la banda sigue al rango: del borde izquierdo del primer día al derecho del último
    function posRango(salta) {
      const a = f.r ? px(f.r[0]) - paso / 2 : 0, b = f.r ? px(f.r[1]) + paso / 2 : W;
      if (salta || quieto()) { rx0.x = rx0.meta = rx0.pend = a; rx1.x = rx1.meta = rx1.pend = b; rx0.v = rx1.v = 0; bandaOp.x = bandaOp.meta = bandaOp.pend = f.r ? 1 : 0; return; }
      lanza(rx0, a, 0); lanza(rx1, b, 0); lanza(bandaOp, f.r ? 1 : 0, 0);
    }
    // el rótulo de la banda: «23 sep – 5 oct» (al soltar el rango conserva el último, para fundirse con él)
    function rotuloRango() { if (f.r) etqRango.textContent = f.r[0] === f.r[1] ? fecha(f.r[0]) : fecha(f.r[0]) + ' – ' + fecha(f.r[1]); }
    function pintaLinea() {
      if (!W) return;
      const p = pt.map((r, i) => [px(i), py(lim(r.x, 0, 1.25))]);
      const d = suave(p);
      elLinea.setAttribute('d', d); elTenue.setAttribute('d', d); elArea.setAttribute('d', cierra(d, p));
      clip.setAttribute('x', rx0.x.toFixed(1)); clip.setAttribute('width', Math.max(0, rx1.x - rx0.x).toFixed(1));
      const op = lim(bandaOp.x, 0, 1);
      banda.setAttribute('x', rx0.x.toFixed(1)); banda.setAttribute('width', Math.max(0, rx1.x - rx0.x).toFixed(1));
      banda.setAttribute('y', MT - 4); banda.setAttribute('height', H - MT - MB + 8);
      banda.style.opacity = op.toFixed(3);
      const yAsa = (MT + H - MB) / 2 - 13;
      asaA.setAttribute('x', (rx0.x - 3).toFixed(1)); asaA.setAttribute('y', yAsa);
      asaB.setAttribute('x', (rx1.x - 3).toFixed(1)); asaB.setAttribute('y', yAsa);
      asas.style.opacity = op.toFixed(3);
      etqRango.style.opacity = op.toFixed(3);
      const cx = lim((rx0.x + rx1.x) / 2, 50, W - 50);
      etqRango.style.transform = 'translateX(-50%) translateX(' + cx.toFixed(1) + 'px)';
    }
    function pintaCursor() {
      if (!W) return;
      const on = lim(cur.on.x, 0, 1);
      cursorG.style.opacity = on.toFixed(3);
      const y = py(lim(pt[cur.dia].x, 0, 1.25));
      cursorG.setAttribute('transform', 'translate(' + cur.x.x.toFixed(1) + ' 0)');
      cursorG.querySelectorAll('circle').forEach(c => { c.setAttribute('cy', y.toFixed(1)); });
      tip.style.opacity = on.toFixed(3);
      const tx = lim(cur.x.x, 56, W - 56);
      tip.style.transform = 'translate(' + (tx - tipW / 2).toFixed(1) + 'px,' + (y - 62 - (1 - on) * 6).toFixed(1) + 'px)';
    }
    function textoTip() {
      const t = cur.dia, m = aT[t] ? aT[t].s : 0;
      tipValor.textContent = hayFiltrosLinea() ? miles(m) + ' de ' + miles(gT[t].s) : miles(gT[t].s);
      tipFecha.textContent = fecha(t);
      tipW = tip.offsetWidth || tipW;
    }
    // ¿hay algún filtro que cambie la línea? (el rango no la cambia a sí misma)
    const hayFiltrosLinea = () => f.c != null || f.d != null;

    // puntero: cursor, arrastre para elegir un rango y asas para ajustarlo
    let arrastre = null;
    const relX = e => e.clientX - plot.getBoundingClientRect().left;
    let tipW = 90;
    function ponCursor(dia) {
      cur.dia = dia;
      lanza(cur.x, px(dia), 0);
      lanza(cur.on, 1, 0);
      textoTip();
      despierta(tickLinea);
    }
    function mueveCursor(dia) { if (dia !== cur.dia || cur.on.meta !== 1) ponCursor(dia); }
    plot.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') mueveCursor(diaEn(relX(e))); });
    plot.addEventListener('pointerleave', () => { if (!arrastre) { lanza(cur.on, 0, 0); despierta(tickLinea); } });
    plot.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      const x = relX(e), dia = diaEn(x);
      let modo = 'nuevo';
      if (f.r) {
        if (Math.abs(x - (px(f.r[0]) - paso / 2)) < 12) modo = 'a';
        else if (Math.abs(x - (px(f.r[1]) + paso / 2)) < 12) modo = 'b';
      }
      arrastre = { modo, ancla: dia, x0: x, movido: false, r0: f.r ? f.r.slice() : null };
      try { plot.setPointerCapture(e.pointerId); } catch (err) { /* sin captura */ }
      mueveCursor(dia);
    });
    plot.addEventListener('pointermove', e => {
      const x = relX(e), dia = diaEn(x);
      if (e.pointerType === 'mouse' || arrastre) mueveCursor(dia);
      if (!arrastre) return;
      if (Math.abs(x - arrastre.x0) > 4) arrastre.movido = true;
      if (!arrastre.movido) return;
      let r;
      if (arrastre.modo === 'a') r = [Math.min(dia, arrastre.r0[1]), Math.max(dia, arrastre.r0[1])];
      else if (arrastre.modo === 'b') r = [Math.min(dia, arrastre.r0[0]), Math.max(dia, arrastre.r0[0])];
      else r = [Math.min(arrastre.ancla, dia), Math.max(arrastre.ancla, dia)];
      if (!f.r || f.r[0] !== r[0] || f.r[1] !== r[1]) cambia({ r }, { rapido: true });
    });
    const sueltaPlot = e => {
      if (!arrastre) return;
      const clic = !arrastre.movido;
      arrastre = null;
      try { plot.releasePointerCapture(e.pointerId); } catch (err) { /* ya soltado */ }
      if (clic && f.r) cambia({ r: null });          // un toque sin arrastrar suelta el rango
      if (e.pointerType !== 'mouse') { lanza(cur.on, 0, 0); despierta(tickLinea); }
    };
    plot.addEventListener('pointerup', sueltaPlot);
    plot.addEventListener('pointercancel', sueltaPlot);

    // teclado: flechas mueven el cursor; con Mayús extienden un rango; Intro elige el día
    let kAncla = null;
    plot.addEventListener('keydown', e => {
      const salto = { ArrowLeft: -1, ArrowRight: 1, ArrowDown: -1, ArrowUp: 1 }[e.key];
      if (salto || e.key === 'Home' || e.key === 'End') {
        e.preventDefault();
        const antes = cur.dia;
        const n = e.key === 'Home' ? 0 : e.key === 'End' ? NT - 1 : lim(cur.dia + salto, 0, NT - 1);
        if (e.shiftKey) {
          if (kAncla == null) kAncla = antes;
          cambia({ r: [Math.min(kAncla, n), Math.max(kAncla, n)] }, { rapido: true });
        } else kAncla = null;
        ponCursor(n);
        if (!e.shiftKey) anuncia(fecha(n) + ': ' + miles(aT[n].s) + ' visitas.');
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        const r = f.r && f.r[0] === cur.dia && f.r[1] === cur.dia ? null : [cur.dia, cur.dia];
        cambia({ r });
      }
    });
    plot.addEventListener('keyup', e => { if (e.key === 'Shift') kAncla = null; });
    plot.addEventListener('blur', () => { kAncla = null; if (!arrastre) { lanza(cur.on, 0, 0); despierta(tickLinea); } });
    plot.addEventListener('focus', () => ponCursor(cur.dia));

    function tickLinea(dt) {
      let m = false;
      pt.forEach(r => { if (tira(r, dt)) m = true; });
      [rx0, rx1, bandaOp, cur.x, cur.on].forEach(r => { if (tira(r, dt)) m = true; });
      pintaLinea(); pintaCursor();
      return m;
    }

    /* =================================================================
       El anillo por dispositivo
       ================================================================= */
    const grupo = $('[data-anillo-g]');
    const RA = 76, CA = 2 * Math.PI * RA, RF = 98, CF = 2 * Math.PI * RF;
    const NS = 'http://www.w3.org/2000/svg';
    const mk = (cls, r, ancho) => {
      const c = document.createElementNS(NS, 'circle');
      c.setAttribute('class', cls); c.setAttribute('cx', 110); c.setAttribute('cy', 110); c.setAttribute('r', r);
      if (ancho) c.setAttribute('stroke-width', ancho);
      return c;
    };
    const pista = mk('sn-pista-a', RA, 24); grupo.appendChild(pista);
    // el fantasma: el reparto del total, en un aro fino por fuera
    let acc0 = 0;
    gD.forEach(x => {
      const fr = x.s / gTot.s, len = fr * CF, gap = 7;
      const c = mk('sn-arco-f', RF, 5);
      c.setAttribute('stroke-dasharray', Math.max(.01, len - gap - 5).toFixed(2) + ' ' + CF.toFixed(2));
      c.setAttribute('stroke-dashoffset', (-(acc0 + gap / 2 + 2.5)).toFixed(2));
      grupo.appendChild(c); acc0 += len;
    });
    const leyenda = $('[data-leyenda]');
    const colores = ['var(--sn-indigo)', 'var(--sn-indigo-2)', 'var(--sn-lila)'];
    let hovD = -1;
    const anillo = D.dispositivos.map((nombre, i) => {
      const arco = mk('sn-arco', RA, 24);
      arco.style.stroke = colores[i % colores.length];
      arco.setAttribute('data-arco', i);
      arco.addEventListener('click', () => alternaDisp(i));
      arco.addEventListener('pointerenter', () => { hovD = i; refrescaPop(); });
      arco.addEventListener('pointerleave', () => { hovD = -1; refrescaPop(); });
      grupo.appendChild(arco);
      const li = document.createElement('li');
      li.innerHTML = '<button class="sn-ley" type="button" aria-pressed="false" data-disp="' + i + '" tabindex="' + (i ? -1 : 0) + '" style="--c:' + colores[i % colores.length] + '"><i></i><span class="sn-ley-n">' + nombre + '</span><span class="sn-ley-p">0 %</span><span class="sn-ley-v">0</span></button>';
      leyenda.appendChild(li);
      const btn = li.firstChild;
      btn.addEventListener('click', () => alternaDisp(i));
      btn.addEventListener('pointerenter', () => { hovD = i; refrescaPop(); });
      btn.addEventListener('pointerleave', () => { hovD = -1; refrescaPop(); });
      return { arco, btn, p: btn.querySelector('.sn-ley-p'), v: btn.querySelector('.sn-ley-v'), share: resorte(0, 110, 15), dim: resorte(0, 170, 19), pop: resorte(0, 220, 17), val: resorte(0, 100, 14) };
    });
    leyenda.addEventListener('keydown', e => moverFoco(e, anillo.map(a => a.btn)));
    function alternaDisp(i) { cambia({ d: f.d === i ? null : i }); }
    function refrescaPop() {
      anillo.forEach((a, i) => lanza(a.pop, f.d === i ? 1 : hovD === i ? .55 : 0, 0));
      despierta(tickAnillo);
    }
    function pintaAnillo() {
      const s = anillo.map(a => Math.max(0, a.share.x)), tot = s.reduce((x, y) => x + y, 0) || 1;
      let acc = 0;
      anillo.forEach((a, i) => {
        const len = s[i] / tot * CA, gap = 7, L = len - gap - 24;
        a.arco.setAttribute('stroke-dasharray', Math.max(.01, L).toFixed(2) + ' ' + CA.toFixed(2));
        a.arco.setAttribute('stroke-dashoffset', (-(acc + gap / 2 + 12)).toFixed(2));
        a.arco.style.opacity = L > .5 ? (1 - .72 * lim(a.dim.x, 0, 1)).toFixed(3) : 0;
        a.arco.setAttribute('stroke-width', (24 + 7 * lim(a.pop.x, 0, 1.3)).toFixed(2));
        a.p.textContent = dec(s[i] / tot * 100, 0) + ' %';
        a.v.textContent = miles(Math.max(0, a.val.x));
        acc += len;
      });
    }
    function tickAnillo(dt) {
      let m = false;
      anillo.forEach(a => { [a.share, a.dim, a.pop, a.val].forEach(r => { if (tira(r, dt)) m = true; }); });
      pintaAnillo();
      return m;
    }
    const centro = Rodillo($('[data-centro]'));

    /* =================================================================
       Las cuatro cifras
       ================================================================= */
    const kpis = {};
    $$('[data-kpi]').forEach(el => { kpis[el.dataset.kpi] = { el, rod: Rodillo(el.querySelector('[data-rodillo]')), pill: el.querySelector('[data-pill]') }; });
    function pintaKpis(t, inicial) {
      const conv = t.s ? t.o / t.s : 0, convG = gTot.o / gTot.s;
      const parte = v => hayFiltros() ? dec(v * 100, 1) + ' % del total' : 'Total';
      const ponPill = (k, txt) => {
        if (k.pill.textContent === txt) return;
        k.pill.textContent = txt;
        k.pill.classList.remove('is-cambia'); void k.pill.offsetWidth; if (!quieto() && !inicial) k.pill.classList.add('is-cambia');
      };
      kpis.visitas.rod.pon(miles(t.s), inicial); ponPill(kpis.visitas, parte(t.s / gTot.s));
      kpis.pedidos.rod.pon(miles(t.o), inicial); ponPill(kpis.pedidos, parte(t.o / gTot.o));
      kpis.conversion.rod.pon(dec(conv * 100, 2) + ' %', inicial);
      const dif = (conv - convG) * 100;
      ponPill(kpis.conversion, hayFiltros() ? (dif >= 0 ? '+' : '−') + dec(Math.abs(dif), 2) + ' pt' : 'Promedio');
      kpis.ingresos.rod.pon('$ ' + miles(t.r), inicial); ponPill(kpis.ingresos, parte(t.r / gTot.r));
    }

    /* =================================================================
       Los chips de los filtros
       ================================================================= */
    const chipsUl = $('[data-chips]');
    const zonaFiltros = $('[data-filtros]');
    const btnLimpiar = $('[data-limpiar]');
    const chips = {};
    const ICONO_X = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17"/></svg>';
    function textoFiltro(k) {
      if (k === 'c') return ['Canal', D.canales[f.c]];
      if (k === 'd') return ['Dispositivo', D.dispositivos[f.d]];
      const [a, b] = f.r, n = b - a + 1;
      return ['Días', (a === b ? fecha(a) : fecha(a) + ' – ' + fecha(b)) + (n > 1 ? ' · ' + n + ' días' : '')];
    }
    function sincronizaChips() {
      ['c', 'd', 'r'].forEach(k => {
        const activo = k === 'r' ? !!f.r : f[k] != null;
        if (activo) {
          const [nombre, valor] = textoFiltro(k);
          let ch = chips[k];
          if (!ch) {
            const li = document.createElement('li');
            li.className = 'sn-chip';
            li.innerHTML = '<span class="sn-chip-k"></span><b></b><button type="button">' + ICONO_X + '</button>';
            li.querySelector('button').addEventListener('click', () => cambia(k === 'r' ? { r: null } : k === 'c' ? { c: null } : { d: null }, { ola: true }));
            chipsUl.appendChild(li);
            ch = chips[k] = { li };
            anima(li, [{ opacity: 0, transform: 'translateY(-12px) scale(.55)' }, { opacity: 1, transform: 'none' }], { duration: 700, easing: muelle(300, 17) });
          }
          ch.li.querySelector('.sn-chip-k').textContent = nombre + ':';
          ch.li.querySelector('b').textContent = valor;
          ch.li.querySelector('button').setAttribute('aria-label', 'Quitar el filtro ' + nombre + ': ' + valor);
        } else if (chips[k]) {
          const li = chips[k].li; delete chips[k];
          const a = anima(li, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-6px) scale(.6)' }], { duration: 240, easing: 'cubic-bezier(.4, 0, .6, 1)', fill: 'forwards' });
          if (a) a.onfinish = () => li.remove(); else li.remove();
        }
      });
      const n = Object.keys(chips).length;
      zonaFiltros.classList.toggle('is-activo', n > 0);
      btnLimpiar.hidden = n < 2;
    }
    btnLimpiar.addEventListener('click', () => limpia());

    /* =================================================================
       El cambio de filtros: recalcula las metas y deja que todo viaje
       ================================================================= */
    let aT = agg(sin, 't');       // la línea tal como se ve ahora (sirve al tooltip)
    function cambia(parche, opc) {
      const op = opc || {};
      const antes = JSON.stringify(f);
      if ('c' in parche) f.c = parche.c;
      if ('d' in parche) f.d = parche.d;
      if ('r' in parche) f.r = parche.r;
      if (JSON.stringify(f) === antes) return;
      actualiza(op);
      sincronizaChips();
      if (o.alCambiar) o.alCambiar({ canal: f.c, dispositivo: f.d, rango: f.r });
      const partes = [];
      if (f.c != null) partes.push('canal ' + D.canales[f.c]);
      if (f.d != null) partes.push('dispositivo ' + D.dispositivos[f.d]);
      if (f.r) partes.push('días ' + fecha(f.r[0]) + ' a ' + fecha(f.r[1]));
      const tot = agg(f, null)[0];
      if (!op.rapido) anuncia((partes.length ? 'Filtros: ' + partes.join(', ') : 'Sin filtros') + '. ' + miles(tot.s) + ' visitas de ' + miles(gTot.s) + '.');
    }
    function actualiza(op, inicial) {
      const aC = agg(f, 'c'), aD = agg(f, 'd'), tot = agg(f, null)[0];
      aT = agg(f, 't');
      // la cascada: más marcada cuando los filtros se sueltan (la ola de vuelta) y nula al arrastrar
      const k = op.rapido ? 0 : op.ola ? 1.7 : 1;
      barras.forEach((b, i) => {
        lanza(b.v, aC[i].s / maxC, i * .04 * k);
        lanza(b.dim, f.c != null && f.c !== i ? 1 : 0, i * .03 * k);
        b.btn.classList.toggle('is-sel', f.c === i);
        b.btn.setAttribute('aria-pressed', f.c === i);
      });
      aT.forEach((x, i) => lanza(pt[i], x.s / techo, i * .011 * k));
      posRango(false); rotuloRango();
      const suma = aD.reduce((a, x) => a + x.s, 0) || 1;
      anillo.forEach((a, i) => {
        lanza(a.share, aD[i].s / suma, i * .07 * k);
        lanza(a.dim, f.d != null && f.d !== i ? 1 : 0, i * .05 * k);
        lanza(a.val, aD[i].s, i * .07 * k);
        a.btn.classList.toggle('is-sel', f.d === i);
        a.btn.setAttribute('aria-pressed', f.d === i);
      });
      refrescaPop();
      centro.pon(miles(suma), inicial);
      pintaKpis(tot, inicial);
      textoTip();
      despierta(tickBarras); despierta(tickLinea); despierta(tickAnillo);
    }
    function tickBarras(dt) {
      let m = false;
      barras.forEach(b => { if (tira(b.v, dt)) m = true; if (tira(b.dim, dt)) m = true; });
      pintaBarras();
      return m;
    }
    function limpia() { cambia({ c: null, d: null, r: null }, { ola: true }); }

    // Esc libera todo, esté donde esté el foco (también cuando se pulsó una porción del anillo y no hay nada enfocado)
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && hayFiltros()) { e.preventDefault(); limpia(); }
    });

    /* ── arranque ─────────────────────────────────────────────────────── */
    mide();
    if (window.ResizeObserver) new ResizeObserver(() => { mide(); }).observe(plot);
    window.addEventListener('resize', mide);
    actualiza({ ola: true }, true);
    sincronizaChips();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { mide(); pintaBarras(); });

    return {
      filtra: p => cambia({ ...('canal' in p ? { c: p.canal } : {}), ...('dispositivo' in p ? { d: p.dispositivo } : {}), ...('rango' in p ? { r: p.rango } : {}) }),
      limpia,
      get filtros() { return { canal: f.c, dispositivo: f.d, rango: f.r && f.r.slice() }; },
    };
  }

  window.Sincronia = Sincronia;
  Sincronia.genera = genera;
})();
