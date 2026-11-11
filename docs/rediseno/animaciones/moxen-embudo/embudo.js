/* =====================================================================
   Embudo · Moxen
   Un embudo de ventas que se lee de un vistazo: de las visitas a la compra, cada etapa es una barra tan ancha como
   la gente que llegó, y entre dos etapas se ve lo que pasa (el tallo azul) y lo que se cae por el camino (las alas
   magenta). Sirve para cualquier proceso que pierde gente paso a paso: ventas, altas, trámites, formularios largos.

   · Cada tasa sale de una división de las cifras de la tabla: la tasa de paso es etapa ÷ etapa anterior, la de caída
     es 1 − paso, y el acumulado es etapa ÷ primera. Nada se redondea hasta que se muestra (un decimal).
   · Pasar el cursor (o el foco) por una etapa baja el brillo del resto, enciende el tramo por el que se va la gente y
     abre en su chip cuántos se fueron; el panel lateral explica esa etapa. Un clic la fija; Esc la suelta.
   · «Octubre · Septiembre · Comparar»: el selector cambia de periodo con un resorte (las barras y las cifras ruedan) o
     dibuja el periodo anterior como una silueta punteada detrás de cada barra, con ▲/▼ en la tasa de cada paso.
   · Tus datos: suelta un CSV (o elígelo) y el embudo se redibuja con tus etapas. «Cargar el CSV de ejemplo» lee
     datos/otono.csv de la misma carpeta. Si el archivo está mal, el panel lo explica y el embudo no se rompe.

   Montaje (se inicia solo sobre [data-embudo]; el HTML de la demo es la plantilla):
     <main data-embudo data-csv="datos/embudo.csv" data-ejemplo="datos/otono.csv"> … </main>
     const e = Embudo(document.querySelector('[data-embudo]'), {
       csv: 'datos/embudo.csv',      // los datos con los que arranca (si no se puede leer, usa la copia incluida abajo)
       ejemplo: 'datos/otono.csv',   // lo que carga el botón «Cargar el CSV de ejemplo»
       alCambiar: ({ modo, periodos, etapas }) => {},
     });
     e.modo(2);  e.activa(1);  e.carga('etapa,Hoy,Ayer\nVisitas,100,90\nCompra,20,18');  e.restablece();

   Formato del CSV: la primera fila trae «etapa» y el nombre de uno o dos periodos; cada fila siguiente, una etapa con
   sus cifras (enteras, separadas por coma, punto y coma o tabulador; los miles pueden ir con punto). Un embudo solo baja:
   si una etapa supera a la anterior, el archivo se rechaza con el aviso.
   Qué cambia qué: los colores son variables al principio de embudo.css (azul = pasa, magenta = se cae, amarillo = la
   compra). Sin azar y sin dependencias; el tiempo viene de requestAnimationFrame y de transiciones CSS.
   ===================================================================== */
(function () {
  'use strict';

  const mq = matchMedia('(prefers-reduced-motion: reduce)');
  const quieto = () => mq.matches;
  const lim = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const NBSP = ' ';
  const miles = n => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const dec = (n, d) => n.toFixed(d == null ? 1 : d).replace('.', ',');
  const pct = r => dec(r * 100) + NBSP + '%';
  const h = (tag, clase, texto) => { const e = document.createElement(tag); if (clase) e.className = clase; if (texto != null) e.textContent = texto; return e; };
  const fija = (el, txt) => { if (el && el.textContent !== txt) el.textContent = txt; };
  const FLECHA = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v13M6.5 13 12 18.5 17.5 13"/></svg>';
  const OK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5.5 12.5 4.2 4.2 8.8-9.4" pathLength="1"/></svg>';

  /* Una copia de los dos CSV de datos/ para cuando la página se abre desde un archivo y el navegador no deja leer
     la carpeta: así la demo funciona igual. Si cambias los archivos de datos/, cambia también estas líneas. */
  const COPIAS = {
    'embudo.csv': 'etapa,Octubre,Septiembre\nVisitas,38420,35960\nCarrito,9873,8546\nPago,5126,4023\nCompra,3307,2511\n',
    'otono.csv': 'etapa,Otoño,Verano\nVisitas,52800,47900\nFicha de producto,21120,17244\nCarrito,8448,6897\nPago,5069,3862\nCompra,3550,2605\n'
  };

  /* ── las cuentas ─────────────────────────────────────────────────────
     De una columna de cifras salen los tramos entre etapas: cuántos pasan, cuántos se van y qué parte de la etapa
     de arriba eso significa. Son divisiones exactas; el redondeo es solo de pantalla. */
  function calcula(v) {
    return v.map((n, i) => {
      const sig = v[i + 1];
      return {
        n, acum: v[0] ? n / v[0] : 0,
        paso: i ? (v[i - 1] ? n / v[i - 1] : 0) : 1,                       // de la etapa anterior a esta
        pasa: sig == null ? null : (n ? sig / n : 0),                       // de esta a la siguiente
        cae: sig == null ? null : (n ? 1 - sig / n : 0),
        fueron: sig == null ? null : n - sig
      };
    });
  }

  /* ── el CSV ───────────────────────────────────────────────────────────
     Lo bastante tolerante para lo que sale de una hoja de cálculo (coma, punto y coma o tabulador; comillas;
     miles con punto) y lo bastante estricto para no dibujar un embudo falso. */
  function partes(linea, sep) {
    const out = []; let cur = '', q = false;
    for (let i = 0; i < linea.length; i++) {
      const c = linea[i];
      if (c === '"') { if (q && linea[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
      else if (c === sep && !q) { out.push(cur.trim()); cur = ''; }
      else cur += c;
    }
    out.push(cur.trim());
    return out;
  }
  function numero(s) {
    const t = String(s).replace(/[\s ']/g, '');
    if (/^\d{1,3}(\.\d{3})+$/.test(t)) return Number(t.replace(/\./g, ''));
    if (/^\d+([.,]\d+)?$/.test(t)) return Number(t.replace(',', '.'));
    return NaN;
  }
  function leeCSV(texto) {
    const lineas = String(texto).replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n').filter(l => l.trim());
    if (!lineas.length) throw new Error('El archivo está vacío.');
    const cuenta = s => (lineas[0].match(new RegExp(s === '\t' ? '\t' : '\\' + s, 'g')) || []).length;
    const sep = [';', '\t', ','].map(s => [s, cuenta(s)]).sort((a, b) => b[1] - a[1])[0][0];
    const filas = lineas.map(l => partes(l, sep));
    const conTitulo = filas[0].length > 1 && isNaN(numero(filas[0][1]));
    const cuerpo = conTitulo ? filas.slice(1) : filas;
    const columnas = Math.min(3, Math.max(...filas.map(f => f.length))) - 1;   // un periodo o dos
    if (columnas < 1) throw new Error('Hacen falta al menos dos columnas: la etapa y sus cifras.');
    const periodos = conTitulo ? filas[0].slice(1, 1 + columnas).map((p, i) => p || 'Periodo ' + 'AB'[i]) : ['Periodo A', 'Periodo B'].slice(0, columnas);
    if (cuerpo.length < 2) throw new Error('Un embudo necesita al menos dos etapas.');
    if (cuerpo.length > 8) throw new Error('Son demasiadas etapas (el máximo es 8).');
    const etapas = cuerpo.map((f, i) => {
      const nombre = f[0] || 'Etapa ' + (i + 1);
      const v = [];
      for (let c = 0; c < columnas; c++) {
        const n = numero(f[c + 1] == null ? '' : f[c + 1]);
        if (isNaN(n)) throw new Error('«' + nombre + '» (' + periodos[c] + '): «' + (f[c + 1] || '') + '» no es un número.');
        v.push(n);
      }
      return { nombre, v };
    });
    for (let c = 0; c < columnas; c++) {
      if (!etapas[0].v[c]) throw new Error('«' + etapas[0].nombre + '» (' + periodos[c] + ') no puede ser 0.');
      for (let i = 1; i < etapas.length; i++) {
        if (etapas[i].v[c] > etapas[i - 1].v[c]) throw new Error('«' + etapas[i].nombre + '» supera a «' + etapas[i - 1].nombre + '» en ' + periodos[c] + ': un embudo solo baja.');
      }
    }
    return { periodos, etapas };
  }

  /* ── el trazo de un tramo ───────────────────────────────────────────
     Dentro de un SVG de 100 × 100 sin proporción fija: el tallo es el ancho de la etapa de abajo, y cada ala es lo
     que sobra del ancho de la de arriba, con el borde curvado en S para que se vea caer. a y b son anchos (0 a 1). */
  function trazos(a, b) {
    const ma = a * 50, mb = Math.min(b, a) * 50, K = 14, borde = [];
    for (let k = 0; k <= K; k++) { const y = k / K, s = y * y * (3 - 2 * y); borde.push([ma + (mb - ma) * s, y * 100]); }
    const ala = lado => {
      const pt = p => (lado < 0 ? 50 - p[0] : 50 + p[0]).toFixed(2) + ' ' + p[1].toFixed(2);
      return 'M' + borde.map(pt).join('L') + 'L' + (lado < 0 ? 50 - mb : 50 + mb).toFixed(2) + ' 0Z';
    };
    return { izq: ala(-1), der: ala(1), tallo: 'M' + (50 - mb).toFixed(2) + ' -1H' + (50 + mb).toFixed(2) + 'V101H' + (50 - mb).toFixed(2) + 'Z' };
  }

  function Embudo(raiz, opciones) {
    const op = Object.assign({ csv: raiz.dataset.csv || '', ejemplo: raiz.dataset.ejemplo || '', alCambiar: null }, opciones);
    const $ = s => raiz.querySelector(s);
    const lista = $('[data-lista]'), conm = $('[data-conm]'), pastilla = $('.em-pastilla'), sub = $('[data-sub]');
    const zona = $('[data-zona]'), estado = $('[data-estado]'), archivo = $('[data-archivo]');
    const btnRestablece = $('[data-restablece]');
    const T = k => $('[data-' + k + ']');

    let datos = null, inicial = null;   // { periodos: [..], etapas: [{ nombre, v: [..] }] }
    let modo = 0;                       // 0 primer periodo · 1 segundo · 2 comparar
    let hover = null, foco = null, fijada = null;
    let filas = [], pasos = [], botones = [];
    let desde = null, hasta = null, actual = null, x = 1, v = 0, stag = 0, raf = 0, ultimo = 0;

    // los degradados del SVG, una sola vez (los comparten todos los tramos)
    raiz.insertAdjacentHTML('beforeend', '<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs>' +
      '<linearGradient id="em-gt" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--em-azul-2)"/><stop offset="1" style="stop-color:var(--em-azul)"/></linearGradient>' +
      '<linearGradient id="em-ga" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--em-magenta);stop-opacity:.92"/><stop offset="1" style="stop-color:var(--em-magenta);stop-opacity:.1"/></linearGradient></defs></svg>');

    const dosPeriodos = () => datos.periodos.length > 1;
    const periodoVisto = () => (modo === 1 && dosPeriodos() ? 1 : 0);
    const efectiva = () => (hover != null ? hover : foco != null ? foco : fijada);
    const N = () => datos.etapas.length;

    /* lo que se debe ver, sin animar: cifras, anchos (sobre la primera etapa más grande de todos los periodos, así
       cambiar de periodo se nota en el tamaño) y la silueta del otro periodo */
    function objetivo() {
      const p = periodoVisto(), q = dosPeriodos() ? 1 - p : p;
      const tope = Math.max(...datos.etapas[0].v);
      const n = datos.etapas.map(e => e.v[p]);
      return { n, w: n.map(c => c / tope), gw: datos.etapas.map(e => e.v[q] / tope) };
    }

    /* ── el selector de periodo ── */
    function construyeConmutador() {
      conm.querySelectorAll('button').forEach(b => b.remove());
      conm.hidden = !dosPeriodos();
      const rot = [datos.periodos[0], datos.periodos[1], 'Comparar'];
      rot.slice(0, dosPeriodos() ? 3 : 0).forEach((t, i) => {
        const b = h('button', '', t); b.type = 'button'; b.setAttribute('role', 'radio'); b.dataset.v = i;
        b.setAttribute('aria-checked', String(i === modo)); b.tabIndex = i === modo ? 0 : -1;
        b.addEventListener('click', () => ponModo(i));
        b.addEventListener('keydown', e => {
          const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
          if (!d) return;
          e.preventDefault(); ponModo((modo + d + 3) % 3); conm.querySelector('[aria-checked="true"]').focus();
        });
        conm.appendChild(b);
      });
      colocaPastilla(true);
    }
    function colocaPastilla(sinTransicion) {
      const b = conm.querySelector('[aria-checked="true"]');
      if (!b || conm.hidden) return;
      if (sinTransicion) pastilla.style.transition = 'none';
      pastilla.style.width = b.offsetWidth + 'px';
      pastilla.style.transform = 'translateX(' + b.offsetLeft + 'px)';
      if (sinTransicion) { pastilla.offsetWidth; pastilla.style.transition = ''; }
    }

    /* ── el DOM del embudo ── */
    function construye() {
      lista.textContent = '';
      filas = []; pasos = []; botones = [];
      const total = N();
      datos.etapas.forEach((e, i) => {
        const fila = h('div', 'em-fila'); fila.setAttribute('role', 'listitem'); fila.dataset.i = i;
        const izq = h('div', 'em-izq');
        const nom = h('span', 'em-nom', e.nombre), n = h('b', 'em-n'), dn = h('span', 'em-dn');
        izq.append(nom, n, dn);
        const centro = h('button', 'em-centro'); centro.type = 'button';
        const fan = h('i', 'em-fantasma'), barra = h('i', 'em-barra');
        if (i === total - 1) { const ok = h('span', 'em-ok'); ok.innerHTML = OK; barra.appendChild(ok); }
        centro.append(barra, fan);
        const der = h('div', 'em-der'), acum = h('span', 'em-acum'), acumT = h('span', 'em-acum-t', i ? 'de ' + datos.etapas[0].nombre.toLowerCase() : 'punto de partida');
        der.append(acum, acumT);
        fila.append(izq, centro, der);
        fila.addEventListener('pointerenter', ev => { if (ev.pointerType !== 'touch') pon('hover', i); });
        centro.addEventListener('focus', () => pon('foco', i));
        centro.addEventListener('blur', () => { if (foco === i) pon('foco', null); });
        centro.addEventListener('click', () => { fijada = fijada === i ? null : i; pon('fijada', fijada); });
        centro.addEventListener('keydown', ev => {
          const d = ev.key === 'ArrowDown' || ev.key === 'ArrowRight' ? 1 : ev.key === 'ArrowUp' || ev.key === 'ArrowLeft' ? -1 : ev.key === 'Home' ? -99 : ev.key === 'End' ? 99 : 0;
          if (d) { ev.preventDefault(); botones[lim(i + d, 0, total - 1)].focus(); }
          else if (ev.key === 'Escape') { fijada = null; hover = null; pon('fijada', null); }
        });
        lista.appendChild(fila);
        filas.push({ fila, n, dn, acum, acumT, fan, barra, centro, nom });
        botones.push(centro);

        if (i < total - 1) {
          const paso = h('div', 'em-paso'); paso.dataset.i = i; paso.setAttribute('aria-hidden', 'true');
          const pi = h('div', 'em-izq'), pasa = h('span', 'em-pasa'), pb = h('b'); pasa.append(pb, document.createTextNode(' pasa')); const dp = h('span', 'em-dp');
          pi.append(pasa, dp);
          const caja = h('div', 'em-caja');
          caja.innerHTML = '<svg class="em-tramo" viewBox="0 0 100 100" preserveAspectRatio="none"><path class="em-ala"/><path class="em-ala"/><path class="em-tallo"/></svg>';
          const dr = h('div', 'em-der-paso'), cae = h('span', 'em-cae');
          const cp = h('span', 'em-cae-p'); cp.innerHTML = FLECHA; const cb = h('b'); cp.appendChild(cb);
          const cn = h('span', 'em-cae-n');
          cae.append(cp, cn); dr.appendChild(cae);
          paso.append(pi, caja, dr);
          paso.addEventListener('pointerenter', ev => { if (ev.pointerType !== 'touch') pon('hover', i); });
          lista.appendChild(paso);
          pasos.push({ paso, pb, dp, cb, cn, trazos: caja.querySelectorAll('path') });
        }
      });
      lista.onpointerleave = () => pon('hover', null);
    }

    /* ── pintar un cuadro: mezcla «desde» y «hasta» con el avance del resorte ── */
    function pinta() {
      const total = N(), d = stag, ancho = 1 - d * (total - 1);
      const nd = [], wd = [], gd = [];
      for (let i = 0; i < total; i++) {
        const xi = (x - i * d) / ancho, xc = lim(xi, 0, 1);
        nd.push(lerp(desde.n[i], hasta.n[i], xc));
        wd.push(lim(lerp(desde.w[i], hasta.w[i], xi < 0 ? 0 : xi), 0, 1));
        gd.push(lim(lerp(desde.gw[i], hasta.gw[i], xi < 0 ? 0 : xi), 0, 1));
      }
      actual = { n: nd, w: wd, gw: gd };
      for (let i = 0; i < total; i++) {
        const f = filas[i];
        const w = (wd[i] * 100).toFixed(3) + '%';
        if (f.barra.style.width !== w) f.barra.style.width = w;
        const g = (gd[i] * 100).toFixed(3) + '%';
        if (f.fan.style.width !== g) f.fan.style.width = g;
        fija(f.n, miles(nd[i]));
        fija(f.acum, i ? pct(nd[0] ? nd[i] / nd[0] : 0) : '100' + NBSP + '%');
        if (i < total - 1) {
          const p = pasos[i], pasa = nd[i] ? nd[i + 1] / nd[i] : 0;
          fija(p.pb, pct(pasa));
          fija(p.cb, pct(1 - pasa));
          fija(p.cn, miles(nd[i] - nd[i + 1]) + ' se fueron');
          const t = trazos(wd[i], wd[i + 1]);
          p.trazos[0].setAttribute('d', t.izq); p.trazos[1].setAttribute('d', t.der); p.trazos[2].setAttribute('d', t.tallo);
        }
      }
    }

    /* el resorte: un poco subamortiguado, así las barras pasan de largo un pelo y asientan */
    function bucle(t) {
      const dt = Math.min(.05, Math.max(0, (t - ultimo) / 1000)); ultimo = t;
      let r = dt;
      while (r > 1e-6) { const s = Math.min(r, 1 / 240); v += (170 * (1 - x) - 17 * v) * s; x += v * s; r -= s; }
      if (Math.abs(1 - x) > .0004 || Math.abs(v) > .004) { pinta(); raf = requestAnimationFrame(bucle); }
      else { x = 1; v = 0; raf = 0; pinta(); }
    }
    function transita(desdeCero) {
      const nuevo = objetivo();
      const cero = nuevo.n.map(() => 0);
      desde = desdeCero || !actual || actual.n.length !== nuevo.n.length ? { n: cero, w: cero, gw: cero } : { n: actual.n.slice(), w: actual.w.slice(), gw: actual.gw.slice() };
      hasta = nuevo;
      stag = desdeCero && !quieto() ? .07 : 0;
      x = 0; v = 0;
      cancelAnimationFrame(raf);
      if (quieto()) { x = 1; raf = 0; pinta(); return; }
      pinta();
      ultimo = performance.now();
      raf = requestAnimationFrame(bucle);
    }

    /* ── los textos que no ruedan ── */
    function textos() {
      const total = N(), p = periodoVisto(), comp = modo === 2 && dosPeriodos();
      const va = datos.etapas.map(e => e.v[p]), vb = datos.etapas.map(e => e.v[dosPeriodos() ? 1 - p : p]);
      const A = calcula(va), B = calcula(vb);
      const mayor = A.slice(0, total - 1).reduce((m, c, i) => (c.cae > A[m].cae ? i : m), 0);
      raiz.classList.toggle('es-comparando', comp);
      lista.classList.toggle('es-comparando', comp);

      fija(sub, comp ? datos.periodos[0] + ' frente a ' + datos.periodos[1] + ' (punteado)' : datos.periodos[p] + ' · de «' + datos.etapas[0].nombre + '» a «' + datos.etapas[total - 1].nombre + '»');

      for (let i = 0; i < total; i++) {
        const f = filas[i], e = datos.etapas[i];
        f.fila.dataset.n = va[i];
        f.fila.dataset.acum = A[i].acum.toFixed(6);
        const dn = f.dn;
        if (comp && vb[i]) {
          const cambio = va[i] / vb[i] - 1;
          dn.className = 'em-dn ' + (cambio >= 0 ? 'em-subida' : 'em-baja');
          dn.textContent = (cambio >= 0 ? '▲ ' : '▼ ') + dec(Math.abs(cambio) * 100) + NBSP + '%';
        } else { dn.className = 'em-dn'; dn.textContent = ''; }
        f.centro.setAttribute('aria-label', e.nombre + ': ' + miles(va[i]) + (i ? '. Pasa el ' + pct(A[i].paso) + ' desde ' + datos.etapas[i - 1].nombre : '') + (i < total - 1 ? '. Se fueron ' + miles(A[i].fueron) + ' (' + pct(A[i].cae) + ')' : '. Es el final del embudo') + '. Intro la fija.');
        f.centro.setAttribute('aria-pressed', String(fijada === i));
        if (i === total - 1) f.barra.firstChild.classList.add('es-visible');
        if (i < total - 1) {
          const q = pasos[i], pa = A[i].pasa - B[i].pasa;
          q.paso.dataset.pasa = A[i].pasa.toFixed(6);
          q.paso.dataset.cae = A[i].cae.toFixed(6);
          q.paso.dataset.fueron = A[i].fueron;
          if (comp) {
            q.dp.className = 'em-dp ' + (pa >= 0 ? 'em-subida' : 'em-baja');
            q.dp.textContent = (pa >= 0 ? '▲ ' : '▼ ') + dec(Math.abs(pa) * 100) + ' pp';
          } else { q.dp.className = 'em-dp'; q.dp.textContent = ''; }
        }
      }

      // cifras de arriba a la derecha
      fija(T('k-conv'), dec(A[total - 1].acum * 100));
      const kd = T('k-delta');
      if (comp) {
        const dc = (A[total - 1].acum - B[total - 1].acum) * 100;
        kd.className = 'em-delta ' + (dc >= 0 ? 'em-subida' : 'em-baja');
        kd.textContent = (dc >= 0 ? '▲ ' : '▼ ') + dec(Math.abs(dc)) + ' pp frente a ' + datos.periodos[1];
      } else { kd.className = 'em-delta'; kd.textContent = miles(va[total - 1]) + ' de ' + miles(va[0]) + ' llegan al final'; }
      fija(T('k-mayor'), datos.etapas[mayor].nombre + ' → ' + datos.etapas[mayor + 1].nombre);
      T('k-mayor').title = T('k-mayor').textContent;
      fija(T('k-mayor-d'), 'se va el ' + pct(A[mayor].cae));

      // el panel de detalle: la etapa en foco o, en reposo, la de la mayor caída
      const e = efectiva(), i = e == null ? mayor : e, c = A[i], ult = i === total - 1;
      fija(T('d-pos'), 'Etapa ' + (i + 1) + ' de ' + total + (e == null ? ' · la mayor caída' : ''));
      fija(T('d-nom'), datos.etapas[i].nombre);
      const gr = T('d-grande'), pasa = T('d-pasa'), antes = T('d-antes-f');
      if (!ult) {
        fija(gr, miles(c.fueron));
        fija(T('d-grande-t'), 'se fueron antes de «' + datos.etapas[i + 1].nombre + '»');
        fija(T('d-pasan-t'), 'Pasan a «' + datos.etapas[i + 1].nombre + '»');
        fija(T('d-pasan'), miles(va[i + 1]) + ' · ' + pct(c.pasa));
        fija(T('d-van-t'), 'Se van');
        fija(T('d-van'), miles(c.fueron) + ' · ' + pct(c.cae));
        pasa.style.width = (c.pasa * 100).toFixed(2) + '%';
      } else {
        fija(gr, miles(c.n));
        fija(T('d-grande-t'), 'llegaron hasta el final');
        fija(T('d-pasan-t'), 'Vienen de «' + datos.etapas[i - 1].nombre + '»');
        fija(T('d-pasan'), pct(c.paso));
        fija(T('d-van-t'), 'No llegan');
        fija(T('d-van'), miles(va[0] - c.n) + ' · ' + pct(1 - c.acum));
        pasa.style.width = (c.acum * 100).toFixed(2) + '%';
      }
      antes.hidden = !comp;
      if (comp) {
        fija(T('d-antes-t'), datos.periodos[1]);
        fija(T('d-antes'), !ult ? 'se iba el ' + pct(B[i].cae) : pct(B[i].acum) + ' de las visitas');
      }
      raiz.dataset.etapa = i;

      // qué etapa se ilumina
      lista.toggleAttribute('data-activa', e != null);
      filas.forEach((f, k) => f.fila.classList.toggle('es-activa', e === k));
      pasos.forEach((q, k) => q.paso.classList.toggle('es-sale', e === k));
      filas.forEach((f, k) => f.centro.setAttribute('aria-pressed', String(fijada === k)));
    }

    function pon(que, valor) {
      if (que === 'hover') hover = valor; else if (que === 'foco') foco = valor; else fijada = valor;
      textos();
    }
    function ponModo(i) {
      if (!dosPeriodos()) i = 0;
      if (i === modo) return;
      modo = i;
      conm.querySelectorAll('button').forEach((b, k) => { b.setAttribute('aria-checked', String(k === modo)); b.tabIndex = k === modo ? 0 : -1; });
      colocaPastilla();
      textos(); transita(false);
      aviso();
    }
    function aviso() { if (op.alCambiar) op.alCambiar({ modo, periodos: datos.periodos, etapas: datos.etapas }); }

    function pone(d, mensaje, esInicial) {
      datos = d; modo = 0; hover = foco = fijada = null; actual = null;
      if (esInicial) inicial = d;
      construyeConmutador(); construye(); textos(); transita(true);
      btnRestablece.hidden = d === inicial;
      if (mensaje) estadoMsg(mensaje, 'bien');
      aviso();
    }
    function estadoMsg(txt, tipo) { estado.textContent = txt; estado.className = 'em-estado' + (tipo ? ' es-' + tipo : ''); }

    /* ── cargar datos: un texto, un archivo o una dirección de la misma carpeta ── */
    function carga(texto, nombre) {
      let d;
      try { d = leeCSV(texto); } catch (err) { estadoMsg(err.message, 'error'); return false; }
      pone(d, (nombre ? '«' + nombre + '»: ' : '') + d.etapas.length + ' etapas y ' + d.periodos.length + (d.periodos.length > 1 ? ' periodos' : ' periodo') + '.');
      return true;
    }
    function lee(url) {
      const nombre = url.split('/').pop();
      return fetch(url).then(r => { if (!r.ok) throw new Error(r.status); return r.text(); })
        .catch(() => { if (COPIAS[nombre]) return COPIAS[nombre]; throw new Error('No pude leer «' + nombre + '».'); });
    }
    function cargaArchivo(f) {
      if (!f) return;
      f.text().then(t => carga(t, f.name)).catch(() => estadoMsg('No pude leer ese archivo.', 'error'));
    }

    T('elegir').addEventListener('click', () => archivo.click());
    archivo.addEventListener('change', () => { cargaArchivo(archivo.files[0]); archivo.value = ''; });
    T('ejemplo-btn').addEventListener('click', () => { lee(op.ejemplo).then(t => carga(t, op.ejemplo.split('/').pop())).catch(err => estadoMsg(err.message, 'error')); });
    btnRestablece.addEventListener('click', () => { pone(inicial, 'Volví a los datos del inicio.'); });
    ['dragenter', 'dragover'].forEach(ev => raiz.addEventListener(ev, e => { if (e.dataTransfer && [].includes.call(e.dataTransfer.types || [], 'Files')) { e.preventDefault(); zona.classList.add('es-arrastrando'); } }));
    ['dragleave', 'dragend'].forEach(ev => raiz.addEventListener(ev, e => { if (!raiz.contains(e.relatedTarget)) zona.classList.remove('es-arrastrando'); }));
    raiz.addEventListener('drop', e => { e.preventDefault(); zona.classList.remove('es-arrastrando'); cargaArchivo(e.dataTransfer && e.dataTransfer.files[0]); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && (fijada != null || hover != null)) { fijada = null; hover = null; textos(); } });
    window.addEventListener('resize', () => colocaPastilla(true));
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => colocaPastilla(true));

    // arranque: los datos de la carpeta (o su copia) y la entrada del embudo
    lee(op.csv).then(t => { const d = leeCSV(t); pone(d, '', true); }).catch(err => estadoMsg(err.message, 'error'));

    return {
      modo: ponModo,
      activa: i => pon('hover', i),
      carga, restablece: () => pone(inicial, ''),
      datos: () => datos,
    };
  }

  Embudo.leeCSV = leeCSV;
  Embudo.calcula = calcula;
  window.Embudo = Embudo;
  document.querySelectorAll('[data-embudo]').forEach(el => { window.embudo = Embudo(el); });
})();
