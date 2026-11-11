/* =====================================================================
   Tesorería · Moxen
   Un panel financiero claro y sobrio. Arriba, el saldo neto del periodo
   en cifras grandes que ruedan como un odómetro y, debajo, un gráfico de
   línea con área en degradado que se TRAZA al cargar: un punto con anillo
   y una etiqueta con el valor y la fecha viajan por la cabeza del trazo y
   se quedan al final. Después el gráfico responde al puntero, al dedo
   (se arrastra) y al teclado (flechas ← →, Inicio y Fin): una guía vertical
   y un punto sobre la línea siguen al cursor con un resorte.

   El selector de periodo (7 d · 30 d · 12 m) tiene una píldora que se
   desliza con resorte. Al cambiar, la línea MORFA punto a punto (los 32
   puntos van hacia sus nuevos valores con un resorte, en cascada de
   izquierda a derecha), el área acompaña, los ejes cambian y todas las
   cifras ruedan. Ingresos y Gastos llevan su variación en una píldora y su
   propio sparkline, que se traza y morfa igual. También hay una lista de
   movimientos recientes y un botón para pasar al tema oscuro.

   Cómo se monta (ver index.html):
     <main data-tesoreria> … </main>
     const t = Tesoreria(document.querySelector('[data-tesoreria]'), {
       periodo: '30d',        // '7d' | '30d' | '12m'
       semilla: 11,           // semilla del azar: los datos de ejemplo salen siempre iguales
       alCambiar: ({ periodo, neto }) => { … },
     });
     t.periodo('12m');        // cambia de periodo
     t.cursor(0.5);           // mueve el cursor del gráfico (0 = inicio, 1 = final)

   Qué se personaliza:
   · Los datos: el objeto PERIODOS (más abajo) trae, por periodo, el neto, los
     ingresos, los gastos, sus variaciones y el calendario de ejes. Con datos
     reales, reemplaza serie() por tus puntos (siempre 32, entre 0 y el neto).
   · Los colores están al inicio del CSS: --ts-marfil (fondo), --ts-azul (azul
     de lo que sube y de la línea), --ts-amb (gastos y avisos), --ts-tinta
     (texto). ?tema=oscuro los redefine en azul noche.
   · Solo se anima transform, opacity y los trazos del SVG. Sin dependencias,
     sin Date: el azar usa semilla (mulberry32).
   ===================================================================== */
(function () {
  'use strict';

  /* ── resortes: el mismo solver de la familia Moxen ───────────────── */
  const resorte = (x, k, c) => ({ x, v: 0, meta: x, k, c });
  function avanza(r, h) { r.v += (r.k * (r.meta - r.x) - r.c * r.v) * h; r.x += r.v * h; }
  const reposo = r => Math.abs(r.v) < .002 && Math.abs(r.meta - r.x) < .0008;
  const entre = (v, a, b) => Math.max(a, Math.min(b, v));

  // un resorte convertido en curva CSS linear(), para lo que se mueve con CSS (la píldora)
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

  // azar con semilla
  function mulberry32(s) {
    return () => {
      s = s + 0x6D2B79F5 | 0;
      let t = Math.imul(s ^ s >>> 15, 1 | s);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  // 48230.5 → «$ 48.230,50»  ·  sin decimales: «$ 48.231»
  const miles = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const dinero = v => { const c = Math.round(v * 100); return '$ ' + miles(Math.floor(c / 100)) + ',' + String(c % 100).padStart(2, '0'); };
  const dinero0 = v => '$ ' + miles(Math.round(v));
  const porcentaje = v => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(1).replace('.', ',') + ' %';
  const abrevia = v => v >= 1e6 ? (v / 1e6).toFixed(1).replace('.', ',').replace(',0', '') + ' M' : v >= 1000 ? Math.round(v / 1000) + ' k' : String(Math.round(v));

  /* =====================================================================
     Las cifras que ruedan
     Cada dígito es una columna recortada con una tira del 0 al 9; para
     cambiarlo solo se mueve la tira (--d). Los dígitos del final salen
     antes (--i), como un odómetro. Los decimales van en un tono más suave.
     ===================================================================== */
  function Cifras(el) {
    let cols = [], pre = null;
    el.textContent = '';
    function columna(ch) {
      const c = document.createElement('span'), dig = /\d/.test(ch);
      c.dataset.tipo = dig ? 'd' : 's';
      if (dig) {
        c.className = 'ts-col';
        const t = document.createElement('span');
        t.className = 'ts-tira';
        t.innerHTML = '0<br>1<br>2<br>3<br>4<br>5<br>6<br>7<br>8<br>9';
        c.appendChild(t);
      } else { c.className = 'ts-sep'; c.textContent = ch; }
      c.setAttribute('aria-hidden', 'true');
      return c;
    }
    function pon(texto, anima) {
      el.setAttribute('role', 'text');
      el.setAttribute('aria-label', texto);
      const m = /^(\D*)([\s\S]*)$/.exec(texto), resto = Array.from(m[2]);
      if (!pre) { pre = document.createElement('span'); pre.className = 'ts-sig'; pre.setAttribute('aria-hidden', 'true'); el.appendChild(pre); }
      pre.textContent = m[1];
      while (cols.length > resto.length) el.removeChild(cols.shift());
      while (cols.length < resto.length) {
        const c = columna(resto[resto.length - cols.length - 1]);
        el.insertBefore(c, pre.nextSibling); cols.unshift(c);
        if (anima && c.dataset.tipo === 'd') c.style.setProperty('--d', 0);
      }
      resto.forEach((ch, i) => {
        if (cols[i].dataset.tipo === (/\d/.test(ch) ? 'd' : 's')) return;
        const c = columna(ch);
        el.replaceChild(c, cols[i]); cols[i] = c;
        if (anima && c.dataset.tipo === 'd') c.style.setProperty('--d', 0);
      });
      if (anima) void el.offsetWidth;
      const coma = resto.lastIndexOf(',');
      resto.forEach((ch, i) => {
        const c = cols[i];
        c.classList.toggle('ts-dec', coma > -1 && i > coma);
        if (c.dataset.tipo === 'd') { c.style.setProperty('--i', resto.length - 1 - i); c.style.setProperty('--d', ch); }
        else if (c.textContent !== ch) c.textContent = ch;
      });
    }
    return { pon };
  }

  /* =====================================================================
     Los datos de ejemplo
     serie() devuelve 32 valores crecientes entre 0 y el neto del periodo,
     con un vaivén suave (sumas de senos con fases al azar) para que parezca
     un flujo de caja de verdad: sube, tiene bajadas y llega al neto exacto.
     ===================================================================== */
  const N = 32;
  const DIAS7 = [['mié', 7], ['jue', 8], ['vie', 9], ['sáb', 10], ['dom', 11], ['lun', 12], ['mar', 13]];
  const MESES12 = [['nov', 2025], ['dic', 2025], ['ene', 2026], ['feb', 2026], ['mar', 2026], ['abr', 2026], ['may', 2026], ['jun', 2026], ['jul', 2026], ['ago', 2026], ['sep', 2026], ['oct', 2026]];
  const DIAS30 = (() => { const a = []; for (let d = 14; d <= 30; d++) a.push([d, 'sep']); for (let d = 1; d <= 13; d++) a.push([d, 'oct']); return a; })();

  const PERIODOS = {
    '7d':  { id: '7d', txt: 'frente a los 7 días anteriores', aria: '7 días', neto: 12480, ing: 18940, gas: 6460, dNeto: 3.6, dIng: 6.2, dGas: -3.1, sem: 3, alt: 1.15, amp: 1.5,
             cal: DIAS7.map(([d, n]) => ({ eje: d + ' ' + n, tip: d + ' ' + n + ' oct' })), ejeCada: 1 },
    '30d': { id: '30d', txt: 'frente a los 30 días anteriores', aria: '30 días', neto: 48230.5, ing: 79320, gas: 31089.5, dNeto: 4.2, dIng: 8.4, dGas: 2.1, sem: 7, alt: .92, amp: 1,
             cal: DIAS30.map(([d, m]) => ({ eje: d + ' ' + m, tip: d + ' ' + m })), ejeEn: [0, 6, 12, 18, 24, 29] },
    '12m': { id: '12m', txt: 'frente a los 12 meses anteriores', aria: '12 meses', neto: 312900, ing: 912400, gas: 599500, dNeto: 11.8, dIng: 14.7, dGas: 9.3, sem: 11, alt: 1.22, amp: .8,
             cal: MESES12.map(([m, a]) => ({ eje: m, tip: m + ' ' + a })), ejeCada: 1 },
  };

  function serie(semilla, n, objetivo, forma, ruido) {
    const r = mulberry32(semilla), f1 = 2 + r() * 1.4, f2 = 5 + r() * 2.4, f3 = 11 + r() * 4, p1 = r() * 6.28, p2 = r() * 6.28, p3 = r() * 6.28;
    const v = [];
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1), taper = Math.min(1, t / .2), taper2 = taper * taper * (3 - 2 * taper);
      const onda = (Math.sin(f1 * 6.283 * t + p1) * .06 + Math.sin(f2 * 6.283 * t + p2) * .035 + Math.sin(f3 * 6.283 * t + p3) * .018) * ruido;
      v.push(Math.pow(t, forma) + onda * taper2);
    }
    const a = v[0], b = v[n - 1];
    return v.map(y => Math.max(0, (y - a) / (b - a) * objetivo));
  }
  const sparkSerie = (semilla, n, sube, ruido) => {
    const r = mulberry32(semilla), p = r() * 6.28, q = r() * 6.28, v = [];
    for (let i = 0; i < n; i++) { const t = i / (n - 1); v.push(.34 + sube * t + Math.sin(t * 9 + p) * .1 * ruido + Math.sin(t * 17 + q) * .05 * ruido + (r() - .5) * .05 * ruido); }
    const lo = Math.min(...v), hi = Math.max(...v);
    return v.map(y => .12 + (y - lo) / (hi - lo) * .72);
  };
  // el máximo «bonito» del eje: cuatro tramos iguales
  function eje(max) {
    const paso0 = max * 1.06 / 4, mag = Math.pow(10, Math.floor(Math.log10(paso0)));
    const paso = [1, 2, 2.5, 5, 10].map(m => m * mag).find(p => p >= paso0);
    return { paso, max: paso * 4 };
  }

  /* =====================================================================
     Una línea que morfa
     Mantiene un resorte por punto (valores 0–1, 1 = arriba), construye la
     curva (Catmull-Rom → Bézier, con la x uniforme) y el área, y sabe a qué
     altura está la línea en cualquier punto (para que el cursor la siga).
     ===================================================================== */
  function Linea(svg, o) {
    const q = Object.assign({ n: N, izq: 0, der: 0, arr: 0, aba: 0, k: 120, c: 15, retardo: .012, tasa: 1.9 }, o);
    const linea = svg.querySelector('[data-linea]'), area = svg.querySelector('[data-area]'), brillo = svg.querySelector('[data-brillo]'),
      rev = svg.querySelector('[data-rev]'), punto = svg.querySelector('[data-punto]'), aro = svg.querySelector('[data-aro]');
    const pts = Array.from({ length: q.n }, () => Object.assign(resorte(0, q.k, q.c), { espera: 0 }));
    const traza = { x: 0, espera: 0, hecho: false };
    let W = 0, H = 0, P = [];

    function mide() { const r = svg.getBoundingClientRect(); W = r.width; H = r.height; }
    function geometria() {
      const w = Math.max(1, W - q.izq - q.der), h = Math.max(1, H - q.arr - q.aba);
      P = pts.map((p, i) => ({ x: q.izq + w * i / (q.n - 1), y: q.arr + h * (1 - p.x) }));
      return { base: q.arr + h, w, h };
    }
    function trozo(i) {
      const n = q.n, dx = P[1].x - P[0].x;
      const p0 = P[i - 1] || { x: P[0].x - dx, y: 2 * P[0].y - P[1].y }, p1 = P[i], p2 = P[i + 1], p3 = P[i + 2] || { x: P[n - 1].x + dx, y: 2 * P[n - 1].y - P[n - 2].y };
      return [p1, { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 }, { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 }, p2];
    }
    function curva() {
      let d = 'M' + P[0].x.toFixed(1) + ' ' + P[0].y.toFixed(1);
      for (let i = 0; i < q.n - 1; i++) { const [, c1, c2, p2] = trozo(i); d += 'C' + c1.x.toFixed(1) + ' ' + c1.y.toFixed(1) + ' ' + c2.x.toFixed(1) + ' ' + c2.y.toFixed(1) + ' ' + p2.x.toFixed(1) + ' ' + p2.y.toFixed(1); }
      return d;
    }
    // la altura (px) de la línea en el índice fraccionario f (la x del trozo es lineal en t)
    function yEn(f) {
      const i = Math.min(q.n - 2, Math.max(0, Math.floor(f))), t = entre(f - i, 0, 1), [p1, c1, c2, p2] = trozo(i), u = 1 - t;
      return u * u * u * p1.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * p2.y;
    }
    const xEn = f => q.izq + Math.max(1, W - q.izq - q.der) * f / (q.n - 1);

    function dibuja() {
      if (!W) return;
      const g = geometria(), d = curva(), p = traza.x;
      linea.setAttribute('d', d);
      if (brillo) brillo.setAttribute('d', d);
      area.setAttribute('d', d + 'L' + P[q.n - 1].x.toFixed(1) + ' ' + g.base.toFixed(1) + 'L' + P[0].x.toFixed(1) + ' ' + g.base.toFixed(1) + 'Z');
      linea.style.strokeDashoffset = (1 - p).toFixed(4); linea.style.opacity = Math.min(1, p * 30).toFixed(3);
      if (brillo) { brillo.style.strokeDashoffset = (1 - p).toFixed(4); brillo.style.opacity = (Math.min(1, p * 30) * .16).toFixed(3); }
      rev.setAttribute('width', (q.izq + g.w * Math.min(1, p * 1.002) + 2).toFixed(1)); rev.setAttribute('height', H + 4);
      if (punto) {
        punto.setAttribute('cx', P[q.n - 1].x.toFixed(1)); punto.setAttribute('cy', P[q.n - 1].y.toFixed(1));
        punto.style.opacity = entre((p - .92) * 12, 0, 1).toFixed(2);
        if (aro) { aro.setAttribute('cx', P[q.n - 1].x.toFixed(1)); aro.setAttribute('cy', P[q.n - 1].y.toFixed(1)); aro.style.display = p > .96 ? '' : 'none'; }
      }
    }
    // los puntos van hacia sus valores nuevos, en cascada (el primero sale ya, el último, después)
    function datos(vs, anima) {
      vs.forEach((v, i) => {
        const r = pts[i];
        r.meta = v;
        if (anima) r.espera = i * q.retardo; else { r.x = v; r.v = 0; r.espera = 0; }
      });
    }
    function paso(h) {
      let vivo = false;
      pts.forEach(r => {
        if (r.espera > 0) { r.espera -= h; vivo = true; return; }
        avanza(r, h);
        if (!reposo(r)) vivo = true; else { r.x = r.meta; r.v = 0; }
      });
      if (!traza.hecho) {
        if (traza.espera > 0) traza.espera -= h;
        else { traza.x += (1 - traza.x) * (1 - Math.exp(-q.tasa * h * 2.2)); if (1 - traza.x < .0008) { traza.x = 1; traza.hecho = true; } }
        vivo = true;
      }
      return vivo;
    }
    function salta() { pts.forEach(r => { r.x = r.meta; r.v = 0; r.espera = 0; }); traza.x = 1; traza.hecho = true; }
    function empieza(espera) { traza.x = 0; traza.hecho = false; traza.espera = espera || 0; }
    return { mide, dibuja, datos, paso, salta, empieza, yEn, xEn, traza, geometria, get W() { return W; }, get H() { return H; }, q, linea };
  }

  /* =====================================================================
     El panel
     ===================================================================== */
  function Tesoreria(raiz, opciones) {
    const o = Object.assign({ periodo: '30d', semilla: 11, alCambiar: null }, opciones);
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const $ = s => raiz.querySelector(s), $$ = s => Array.from(raiz.querySelectorAll(s));
    const vivo = $('[data-vivo]');
    const avisa = s => { vivo.textContent = ''; vivo.textContent = s; };
    raiz.style.setProperty('--ts-muelle', muelle(230, 17));

    const relojes = new Set();
    const luego = (fn, ms) => { const id = setTimeout(() => { relojes.delete(id); fn(); }, ms); relojes.add(id); return id; };

    /* ── los datos de los tres periodos ─────────────────────────────── */
    const D = {};
    Object.keys(PERIODOS).forEach((id, k) => {
      const p = PERIODOS[id], base = o.semilla * 100 + k * 17;
      const val = serie(base, N, p.neto, p.alt, p.amp), ej = eje(Math.max(...val));
      D[id] = {
        p, val, ej, norm: val.map(v => v / ej.max),
        spIng: sparkSerie(base + 1, 16, .34, 1), spGas: sparkSerie(base + 2, 16, .04, 1.25),
      };
    });
    let periodo = D[o.periodo] ? o.periodo : '30d';

    /* ── el gráfico principal ───────────────────────────────────────── */
    const grafico = $('[data-grafico]'), svg = $('[data-svg]'), ejesEl = $('[data-ejex]'), rej = $('[data-rej]'), cursorG = $('[data-cursor]');
    const guia = $('[data-guia]'), anillo = $('[data-anillo]'), puntoC = cursorG.querySelector('.ts-punto'), columna = $('[data-columna]');
    const etiqueta = $('[data-etiqueta]'), etValor = $('[data-et-valor]'), etFecha = $('[data-et-fecha]');
    const IZQ = 46, DER = 10, ARR = 14, ABA = 34;
    const gran = Linea(svg, { izq: IZQ, der: DER, arr: ARR, aba: ABA, k: 118, c: 15.5, retardo: .011, tasa: 1.15 });
    const ETW = 142, ETH = 58;
    const cur = resorte(N - 1, 230, 25);         // el cursor, en índice fraccionario de 0 a N-1
    let manual = false, guiado = true;           // si el usuario lo movió, el trazo ya no lo arrastra
    let ultimoTxt = '';

    // los rótulos de los ejes y la rejilla se rehacen al cambiar de periodo
    for (let i = 0; i < 5; i++) { const l = document.createElementNS('http://www.w3.org/2000/svg', 'line'); rej.appendChild(l); }
    function ponRejilla() {
      const g = gran.geometria ? gran.geometria() : { base: 0, h: 0 };
      Array.from(rej.children).forEach((l, i) => {
        const y = Math.round(ARR + (g.h || 0) * i / 4) + .5;
        l.setAttribute('x1', IZQ); l.setAttribute('x2', gran.W - DER); l.setAttribute('y1', y); l.setAttribute('y2', y);
      });
    }
    function ponEjes(anima) {
      const d = D[periodo], g = gran.geometria(), cal = d.p.cal, w = g.w;
      const y = Array.from(ejesEl.querySelectorAll('.ts-ey'));
      // eje Y: cinco rótulos
      if (!y.length) for (let i = 0; i < 5; i++) { const s = document.createElement('span'); s.className = 'ts-ey'; ejesEl.appendChild(s); y.push(s); }
      y.forEach((s, i) => {
        const v = d.ej.paso * (4 - i);
        s.style.left = '0px'; s.style.width = (IZQ - 12) + 'px'; s.style.top = Math.round(ARR + g.h * i / 4) + 'px';
        const txt = i === 4 ? '0' : abrevia(v);
        if (s.textContent !== txt) {
          s.textContent = txt;
          if (anima && !reduce) s.animate([{ opacity: 0, translate: '-4px 0' }, { opacity: 1, translate: '0 0' }], { duration: 380, easing: 'cubic-bezier(.22, 1, .36, 1)' });
        }
      });
      // eje X: según el periodo, todos o solo algunos; en pantallas estrechas, uno de cada dos
      ejesEl.querySelectorAll('.ts-ex').forEach(s => s.remove());
      const estrecho = w < 360;
      let idx2 = d.p.ejeEn || cal.map((_, i) => i);
      if (estrecho) {
        // uno de cada dos y, para que no se pisen, sin el penúltimo (queda pegado al último)
        idx2 = idx2.filter((_, k) => k % 2 === 0 || k === idx2.length - 1);
        if (idx2.length > 2 && cal.length > 1 && (idx2[idx2.length - 1] - idx2[idx2.length - 2]) / (cal.length - 1) * w < 56) idx2.splice(idx2.length - 2, 1);
      }
      idx2.forEach((ci, k) => {
        const s = document.createElement('span'); s.className = 'ts-ex'; s.textContent = cal[ci].eje;
        s.style.left = (IZQ + w * ci / (cal.length - 1)) + 'px'; s.style.top = (ARR + g.h + 12) + 'px';
        ejesEl.appendChild(s);
        if (anima && !reduce) s.animate([{ opacity: 0, translate: '0 6px' }, { opacity: 1, translate: '0 0' }], { duration: 520, delay: 80 + k * 40, easing: 'cubic-bezier(.22, 1, .36, 1)', fill: 'backwards' });
      });
      // el primer rótulo no se sale por la izquierda
      const primero = ejesEl.querySelector('.ts-ex');
      if (primero) primero.style.transform = 'translateX(-14px)';
    }

    /* ── valor y fecha en un punto del gráfico ──────────────────────── */
    function valorEn(f) {
      const v = D[periodo].val, i = Math.min(N - 2, Math.max(0, Math.floor(f))), t = entre(f - i, 0, 1);
      return v[i] + (v[i + 1] - v[i]) * t;
    }
    function fechaEn(f) {
      const cal = D[periodo].p.cal, k = Math.round(f / (N - 1) * (cal.length - 1));
      return cal[entre(k, 0, cal.length - 1)].tip;
    }

    /* ── cifras y píldoras ──────────────────────────────────────────── */
    const saldoC = Cifras($('[data-saldo]')), saldoDelta = $('[data-saldo-delta]'), periodoTxt = $('[data-periodo-txt]');
    const kpis = $$('[data-kpi]').map(el => {
      const clave = el.dataset.kpi, sp = el.querySelector('[data-spark]');
      return { el, clave, cifra: Cifras(el.querySelector('[data-k-cifra]')), pill: el.querySelector('[data-k-pill]'), linea: Linea(sp, { n: 16, izq: 14, der: 14, arr: 10, aba: 10, k: 105, c: 14, retardo: .02, tasa: 1.1 }) };
    });
    function ponPill(el, v) {
      el.textContent = porcentaje(v);
      el.classList.toggle('is-baja', v < 0);
    }
    function ponCifras(anima) {
      const d = D[periodo], p = d.p;
      saldoC.pon(dinero(p.neto), anima);
      ponPill(saldoDelta, p.dNeto); saldoDelta.classList.toggle('ts-pill-ok', p.dNeto >= 0);
      periodoTxt.textContent = p.txt;
      kpis.forEach(k => {
        const ing = k.clave === 'ingresos', v = ing ? p.ing : p.gas, dv = ing ? p.dIng : p.dGas;
        k.cifra.pon(dinero0(v), anima);
        ponPill(k.pill, dv);
        // ingresos que suben o gastos que bajan: azul; gastos que suben: ámbar
        const bueno = ing ? dv >= 0 : dv <= 0;
        k.pill.classList.toggle('ts-pill-ok', bueno); k.pill.classList.toggle('ts-pill-am', !bueno);
        k.linea.datos(ing ? d.spIng : d.spGas, anima);
      });
    }

    /* ── el selector de periodo con su píldora ──────────────────────── */
    const seg = $('[data-seg]'), pildora = $('.ts-pildora'), botones = Array.from(seg.querySelectorAll('button'));
    function mideSeg() {
      const b = botones.find(x => x.dataset.p === periodo);
      pildora.style.setProperty('--x', b.offsetLeft - 4 + 'px'); pildora.style.setProperty('--w', b.offsetWidth + 'px');
    }

    /* ── el cursor ──────────────────────────────────────────────────── */
    let aria = -1;
    function dibujaCursor() {
      if (!gran.W) return;
      const f = cur.x, x = gran.xEn(f), y = gran.yEn(f), g = gran.geometria();
      cursorG.setAttribute('transform', 'translate(' + x.toFixed(1) + ' 0)');
      guia.setAttribute('y1', ARR - 4); guia.setAttribute('y2', g.base);
      columna.setAttribute('y', ARR - 4); columna.setAttribute('height', Math.max(0, g.base - ARR + 4));
      anillo.setAttribute('cy', y.toFixed(1)); puntoC.setAttribute('cy', y.toFixed(1));
      // la etiqueta: encima del punto (debajo si no cabe) y siempre dentro del gráfico
      const W = gran.W, lx = entre(x - ETW / 2, 0, W - ETW), arriba = y - ETH - 18, ly = arriba < -36 ? y + 20 : arriba;   // si no cabe encima, sale un poco por arriba del gráfico (hay aire) antes que taparlo
      etiqueta.style.transform = 'translate(' + lx.toFixed(1) + 'px,' + ly.toFixed(1) + 'px)';
      const txt = dinero(valorEn(f)) + '|' + fechaEn(f);
      if (txt !== ultimoTxt) { ultimoTxt = txt; const [a, b] = txt.split('|'); etValor.textContent = a; etFecha.textContent = b; }
      const i = Math.round(f);
      if (i !== aria) { aria = i; grafico.setAttribute('aria-valuenow', i); grafico.setAttribute('aria-valuetext', fechaEn(i) + ': ' + dinero(valorEn(i))); }
    }

    /* ── el bucle: se duerme cuando todo está quieto ─────────────────── */
    let raf = 0, previo = 0, resto = 0;
    const PASO = 1 / 120;
    function cuadro(ms) {
      raf = 0;
      if (document.hidden) return;
      const dt = previo ? Math.min(.1, (ms - previo) / 1000) : 0;
      previo = ms; resto += dt;
      let n = 0, vivo = false;
      while (resto >= PASO && n < 24) {
        vivo = gran.paso(PASO) || vivo;
        kpis.forEach(k => { vivo = k.linea.paso(PASO) || vivo; });
        avanza(cur, PASO); n++; resto -= PASO;
      }
      if (n === 24) resto = 0;
      // un cuadro sin pasos de física (el primero tras despertar, o en pantallas de 120 Hz) no dice que todo esté quieto: se sigue
      if (!n) vivo = true;
      // mientras se traza, el cursor viaja por la cabeza de la línea
      if (guiado && !manual) {
        const f = entre(gran.traza.x, 0, 1) * (N - 1);
        // la cabeza del trazo va por la longitud de la curva; aquí la x se aproxima con el mismo avance
        cur.x = cur.meta = f; cur.v = 0;
        cursorG.classList.toggle('is-vivo', gran.traza.x > .004);
        etiqueta.style.opacity = gran.traza.x > .004 ? '1' : '0';
        if (gran.traza.hecho) guiado = false;
      }
      gran.dibuja(); kpis.forEach(k => k.linea.dibuja());
      dibujaCursor();
      if (vivo || !reposo(cur) || guiado) raf = requestAnimationFrame(cuadro);
    }
    function despierta() { if (!raf) { previo = 0; raf = requestAnimationFrame(cuadro); } }
    document.addEventListener('visibilitychange', () => { previo = 0; if (!document.hidden) despierta(); });

    /* ── puntero, dedo y teclado sobre el gráfico ────────────────────── */
    let volver = 0, arrastra = false;
    const fDesde = ev => { const r = svg.getBoundingClientRect(); return entre((ev.clientX - r.left - IZQ) / Math.max(1, r.width - IZQ - DER), 0, 1) * (N - 1); };
    function muestra() { cursorG.classList.add('is-vivo'); etiqueta.style.opacity = '1'; }
    function mueve(f) {
      manual = true; guiado = false;
      cur.meta = entre(f, 0, N - 1);
      if (reduce) { cur.x = cur.meta; cur.v = 0; }
      muestra(); clearTimeout(volver); despierta();
    }
    function cuelga(ms) { clearTimeout(volver); volver = setTimeout(() => { cur.meta = N - 1; despierta(); }, ms); }
    grafico.addEventListener('pointermove', ev => { if (ev.pointerType === 'touch' && !arrastra) return; mueve(fDesde(ev)); });
    grafico.addEventListener('pointerenter', ev => { if (ev.pointerType !== 'touch') { mueve(fDesde(ev)); } });
    grafico.addEventListener('pointerleave', ev => { if (!arrastra) cuelga(900); });
    grafico.addEventListener('pointerdown', ev => { arrastra = true; try { grafico.setPointerCapture(ev.pointerId); } catch (_) { /* sin captura */ } mueve(fDesde(ev)); });
    const suelta = () => { if (!arrastra) return; arrastra = false; cuelga(1400); };
    grafico.addEventListener('pointerup', suelta); grafico.addEventListener('pointercancel', suelta);
    grafico.addEventListener('keydown', ev => {
      const g = ev.shiftKey ? 5 : 1;
      let f = Math.round(cur.meta);
      if (ev.key === 'ArrowLeft' || ev.key === 'ArrowDown') f -= g;
      else if (ev.key === 'ArrowRight' || ev.key === 'ArrowUp') f += g;
      else if (ev.key === 'Home') f = 0; else if (ev.key === 'End') f = N - 1;
      else return;
      ev.preventDefault(); mueve(f);
    });
    grafico.addEventListener('blur', () => cuelga(1600));
    // con el foco en la página (sin estar en un control), ← y → también mueven el cursor
    document.addEventListener('keydown', ev => {
      if (ev.altKey || ev.ctrlKey || ev.metaKey || ev.target !== document.body) return;
      if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') { ev.preventDefault(); mueve(Math.round(cur.meta) + (ev.key === 'ArrowRight' ? 1 : -1)); cuelga(2200); }
      else if (/^[123]$/.test(ev.key)) cambia(['7d', '30d', '12m'][+ev.key - 1]);
    });

    /* ── cambiar de periodo ──────────────────────────────────────────── */
    function cambia(id, enfoca) {
      if (!D[id] || id === periodo) return;
      periodo = id;
      botones.forEach(b => { const on = b.dataset.p === id; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; });
      if (enfoca) botones.find(b => b.dataset.p === id).focus();
      mideSeg();
      const d = D[id];
      gran.datos(d.norm, !reduce);
      ponCifras(true);
      ponEjes(true);
      ultimoTxt = '';
      avisa('Periodo: ' + d.p.aria + '. Saldo neto ' + dinero(d.p.neto) + ', ingresos ' + dinero0(d.p.ing) + ', gastos ' + dinero0(d.p.gas) + '.');
      if (typeof o.alCambiar === 'function') o.alCambiar({ periodo: id, neto: d.p.neto });
      if (reduce) { gran.salta(); kpis.forEach(k => k.linea.salta()); }
      despierta();
    }
    botones.forEach(b => {
      b.addEventListener('click', () => cambia(b.dataset.p));
      b.addEventListener('keydown', ev => {
        const i = botones.indexOf(b), d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[ev.key];
        if (!d) return;
        ev.preventDefault(); cambia(botones[(i + d + botones.length) % botones.length].dataset.p, true);
      });
    });

    /* ── el tema ─────────────────────────────────────────────────────── */
    const temaBtn = $('[data-tema-btn]');
    const oscuro = () => document.documentElement.dataset.tema === 'oscuro';
    function ponTemaTxt() { temaBtn.setAttribute('aria-label', oscuro() ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'); }
    temaBtn.addEventListener('click', () => { document.documentElement.dataset.tema = oscuro() ? 'claro' : 'oscuro'; ponTemaTxt(); });
    ponTemaTxt();

    /* ── tamaño ──────────────────────────────────────────────────────── */
    function mide() {
      gran.mide(); kpis.forEach(k => k.linea.mide());
      ponRejilla(); ponEjes(false); mideSeg();
      gran.dibuja(); kpis.forEach(k => k.linea.dibuja()); dibujaCursor();
    }
    new ResizeObserver(() => { mide(); despierta(); }).observe(grafico);
    kpis.forEach(k => new ResizeObserver(() => { k.linea.mide(); k.linea.dibuja(); }).observe(k.el));

    /* ── al empezar: todo entra escalonado, la línea se traza y el cursor viaja con ella ─ */
    $$('.ts-lateral, .ts-cab, .ts-card').forEach((el, k) => el.style.setProperty('--k', k));
    if (!reduce) raiz.classList.add('is-entra');
    mide();
    gran.datos(D[periodo].norm, false);
    kpis.forEach(k => k.linea.datos(periodo && (k.clave === 'ingresos' ? D[periodo].spIng : D[periodo].spGas), false));
    ponCifras(false);
    ponEjes(false);
    if (reduce) {
      gran.salta(); kpis.forEach(k => k.linea.salta());
      cur.x = cur.meta = N - 1; guiado = false; muestra();
    } else {
      saldoC.pon(dinero(0), false);
      gran.empieza(.45); kpis.forEach((k, i) => k.linea.empieza(.9 + i * .22));
      luego(() => saldoC.pon(dinero(D[periodo].p.neto), true), 520);
      kpis.forEach(k => k.cifra.pon(dinero0(0), false));
      luego(() => { const p = D[periodo].p; kpis.forEach(k => k.cifra.pon(dinero0(k.clave === 'ingresos' ? p.ing : p.gas), true)); }, 900);
    }
    if (document.fonts) document.fonts.ready.then(() => { mide(); despierta(); });
    despierta();

    return {
      periodo: cambia,
      cursor: u => { mueve(entre(u, 0, 1) * (N - 1)); },
      get actual() { return periodo; },
    };
  }

  window.Tesoreria = Tesoreria;
})();
