/* =====================================================================
   Afluencia · Moxen
   Un mapa de calor de tus reservas por día y hora: dónde se amontonan (tu hora pico), dónde nadie llega (tu hora más
   tranquila) y qué día pesa más. Sirve para decidir turnos, horarios de atención, promociones o cuántas personas
   poner en cada franja, con tus propias reservas: un .ics de tu calendario o un CSV.

   · Cada celda es una franja de una hora de un día de la semana y su número es cuántas reservas cayeron ahí.
     El color sale de ese número sobre el máximo, con una escala sin verde: del azul frío al violeta, al naranja y al rojo.
   · Al cargar (o al cambiar de datos) las celdas se llenan en una ola diagonal y los números cuentan hasta su valor;
     al terminar, la celda más cargada se rodea con un anillo («Pico») y la hora de menos reservas se marca en azul.
   · Pasar el cursor (o moverse con las flechas) resalta la fila y la columna en cruz y abre una nota con el día, la
     hora, las reservas y su parte del total.
   · «Total / Por semana» reparte el total entre las semanas que cubren tus datos y los números ruedan hasta el promedio.
   · «Tu archivo» (o arrastrar un .ics o un CSV sobre la tarjeta) recuenta con lo tuyo; los dos ejemplos salen de datos/.

   Montaje (se inicia solo sobre [data-afluencia]; el HTML de la demo es la plantilla):
     <main data-afluencia data-ics="datos/reservas.ics" data-csv="datos/reservas.csv"> … </main>
     const a = Afluencia(document.querySelector('[data-afluencia]'), {
       ics: 'datos/reservas.ics',   // con lo que arranca (si no se puede leer, usa la muestra que se genera aquí abajo)
       csv: 'datos/reservas.csv',   // lo que carga «Ejemplo .csv»
       alCambiar: ({ total, pico, calma }) => {},
     });
     a.carga(textoDeUnIcsOCsv, 'mis-reservas.ics');  a.modo('sem');  a.enfoca(5, 13);

   Qué lee: de un .ics, el DTSTART de cada VEVENT (se ignoran los cancelados y los de día completo, que no tienen hora; las
   horas con «Z» se toman tal cual). De un CSV, en cada fila una fecha (2026-10-05 o 05/10/2026) y una hora (13:30), en
   la misma celda o en dos. Sin dependencias; la escala son cuatro variables al principio de afluencia.css (--af-e0 a --af-e3);
   el azar de la muestra tiene semilla y el tiempo viene de requestAnimationFrame (nada de Date para animar).
   ===================================================================== */
(function () {
  'use strict';

  const mq = matchMedia('(prefers-reduced-motion: reduce)');
  const quieto = () => mq.matches;
  const lim = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const suave = t => t * t * (3 - 2 * t);
  const sale = t => 1 - Math.pow(1 - t, 3);
  const NBSP = ' ';
  const DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
  const DIAS_L = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
  const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const dec = (n, d) => n.toFixed(d == null ? 1 : d).replace('.', ',');
  const pct = r => dec(r * 100) + NBSP + '%';
  const plural = (n, uno, varios) => (n === 1 ? '1 ' + uno : n + ' ' + varios);
  const h = (tag, clase, texto) => { const e = document.createElement(tag); if (clase) e.className = clase; if (texto != null) e.textContent = texto; return e; };
  const mayus = s => s.charAt(0).toUpperCase() + s.slice(1);
  function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  /* ── una muestra para la demo ────────────────────────────────────────
     Un negocio inventado, con su ritmo: el .ics es de un local con picos al mediodía y a la noche, y el CSV de un
     estudio que se llena temprano y al salir del trabajo. Cada celda de cada semana sale de una Poisson con
     media = base × peso del día × peso de la hora, con semilla, así que son siempre las mismas reservas.
     datos/reservas.ics y datos/reservas.csv se escribieron con esta misma función: si cambias algo aquí,
     vuelve a escribirlos (y la demo seguirá igual aunque se abra sin servidor, desde un archivo). */
  function muestra(tipo, semilla) {
    const csv = tipo === 'csv';
    const dias = csv ? [1.4, 1.3, 1.2, 1.1, .8, .5, .4] : [.55, .7, .8, .95, 1.25, 1.6, .9];
    const h0 = csv ? 6 : 9;
    const horas = csv ? [.9, 1.5, 1.2, .7, .4, .35, .5, .7, .45, .3, .35, .8, 1.6, 1.7, 1.1, .5] : [.55, .8, 1, 1.2, 1.5, 1.1, .7, .45, .75, 1.2, 1.55, 1.3, .6];
    const base = csv ? .9 : .8, semanas = csv ? 2 : 4;
    const lunes = csv ? Date.UTC(2026, 9, 5) : Date.UTC(2026, 8, 21);
    const r = mulberry32(semilla || (csv ? 980 : 219));
    const poisson = m => { const L = Math.exp(-m); let k = 0, p = 1; do { k++; p *= r(); } while (p > L); return k - 1; };
    const f2 = n => String(n).padStart(2, '0');
    const filas = [];
    for (let s = 0; s < semanas; s++) for (let d = 0; d < 7; d++) for (let i = 0; i < horas.length; i++) {
      const n = poisson(base * dias[d] * horas[i]);
      for (let k = 0; k < n; k++) filas.push({ dia: s * 7 + d, hora: h0 + i, min: [0, 15, 30, 45][Math.floor(r() * 4)] });
    }
    filas.sort((a, b) => a.dia - b.dia || a.hora - b.hora || a.min - b.min);
    const fecha = dia => { const t = new Date(lunes + dia * 864e5); return t.getUTCFullYear() + f2(t.getUTCMonth() + 1) + f2(t.getUTCDate()); };
    if (csv) return 'inicio,tipo\n' + filas.map(e => { const f = fecha(e.dia); return f.slice(0, 4) + '-' + f.slice(4, 6) + '-' + f.slice(6) + ' ' + f2(e.hora) + ':' + f2(e.min) + ',Clase'; }).join('\n') + '\n';
    const l = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Moxen//Afluencia//ES', 'CALSCALE:GREGORIAN'];
    filas.forEach((e, i) => l.push('BEGIN:VEVENT', 'UID:r' + String(i + 1).padStart(4, '0') + '@afluencia.ejemplo', 'DTSTAMP:20261019T090000Z',
      'DTSTART:' + fecha(e.dia) + 'T' + f2(e.hora) + f2(e.min) + '00', 'DTEND:' + fecha(e.dia) + 'T' + f2(e.hora + 1) + f2(e.min) + '00', 'SUMMARY:Reserva', 'END:VEVENT'));
    l.push('END:VCALENDAR');
    return l.join('\r\n') + '\r\n';
  }

  /* ── leer reservas ───────────────────────────────────────────────────
     Un evento es solo «cuándo empieza»: año, mes, día, hora y minuto. El día de la semana sale de una fórmula
     (nada de zonas horarias) y el número de día sirve para saber cuántas semanas cubren los datos. */
  const bisiesto = y => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const diasMes = (y, m) => [31, bisiesto(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
  function evento(y, m, d, hh, mi) {
    if (m < 1 || m > 12 || d < 1 || d > diasMes(y, m) || hh > 23 || mi > 59) return null;
    const jd = Math.round(Date.UTC(y, m - 1, d) / 864e5);
    return { y, m, d, h: hh, mi, jd, dow: ((jd % 7) + 10) % 7 };   // el 1-1-1970 fue jueves (3 si el lunes es 0)
  }
  function leeICS(texto) {
    const t = String(texto).replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '');   // las líneas largas vienen plegadas
    const ev = []; let omitidas = 0, bloques = 0, m;
    const re = /BEGIN:VEVENT([\s\S]*?)END:VEVENT/g;
    while ((m = re.exec(t))) {
      bloques++;
      const b = m[1];
      const s = b.match(/^DTSTART[^:\n]*:\s*(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})/m);
      const e = !/^STATUS:CANCELLED/mi.test(b) && s && evento(+s[1], +s[2], +s[3], +s[4], +s[5]);
      if (e) ev.push(e); else omitidas++;
    }
    if (!bloques) throw new Error('No encontré reservas: espero un .ics con eventos (BEGIN:VEVENT).');
    return { eventos: ev, omitidas };
  }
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
  function leeCSV(texto) {
    const lineas = String(texto).replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n').filter(l => l.trim());
    if (!lineas.length) throw new Error('El archivo está vacío.');
    const cuenta = s => (lineas[0].match(new RegExp(s === '\t' ? '\t' : '\\' + s, 'g')) || []).length;
    const sep = [',', ';', '\t'].map(s => [s, cuenta(s)]).sort((a, b) => b[1] - a[1])[0][0];
    const ev = []; let omitidas = 0, conFecha = 0;
    lineas.forEach(l => {
      const c = partes(l, sep);
      let f = null, hora = null;
      for (const x of c) {
        let q;
        if (!f && (q = x.match(/(\d{4})-(\d{1,2})-(\d{1,2})/))) f = [+q[1], +q[2], +q[3]];
        else if (!f && (q = x.match(/(\d{1,2})[/.](\d{1,2})[/.](\d{4})/))) f = [+q[3], +q[2], +q[1]];
        if (!hora && (q = x.match(/(?:^|[T\s])(\d{1,2}):(\d{2})/))) hora = [+q[1], +q[2]];
      }
      if (!f) return;                     // el encabezado y lo que no es una fecha
      conFecha++;
      const e = hora && evento(f[0], f[1], f[2], hora[0], hora[1]);
      if (e) ev.push(e); else omitidas++;
    });
    if (!conFecha) throw new Error('No encontré fechas: espero filas como 2026-10-05 13:30 o 05/10/2026 13:30.');
    return { eventos: ev, omitidas };
  }

  /* ── contar ───────────────────────────────────────────────────────────
     Una tabla de 7 días × las horas que aparecen en los datos (al menos 6 columnas) con cuántas reservas cayeron
     en cada celda, más los totales por día y por hora. Todo son sumas de enteros: el resto es mostrarlas. */
  function agrega(ev) {
    if (!ev.length) throw new Error('Ninguna reserva trae fecha y hora.');
    let h0 = 23, h1 = 0, j0 = Infinity, j1 = -Infinity;
    ev.forEach(e => { h0 = Math.min(h0, e.h); h1 = Math.max(h1, e.h); j0 = Math.min(j0, e.jd); j1 = Math.max(j1, e.jd); });
    while (h1 - h0 < 5 && (h0 > 0 || h1 < 23)) { if (h0 > 0) h0--; if (h1 - h0 < 5 && h1 < 23) h1++; }
    const nh = h1 - h0 + 1;
    const celdas = Array.from({ length: 7 }, () => new Array(nh).fill(0));
    ev.forEach(e => { celdas[e.dow][e.h - h0]++; });
    const porDia = celdas.map(f => f.reduce((a, b) => a + b, 0));
    const porHora = Array.from({ length: nh }, (_, i) => celdas.reduce((a, f) => a + f[i], 0));
    const dias = j1 - j0 + 1, fe = j => { const t = new Date(j * 864e5); return t.getUTCDate() + ' ' + MESES[t.getUTCMonth()]; };
    return { celdas, h0, h1, nh, porDia, porHora, total: ev.length, dias, semanas: Math.max(1, dias / 7), rango: fe(j0) + ' – ' + fe(j1) };
  }
  // la celda más cargada (la primera si empatan), la hora de menos reservas y el día con más
  function resume(a) {
    let pico = { v: -1, d: 0, i: 0 }, empates = 0;
    a.celdas.forEach((f, d) => f.forEach((v, i) => { if (v > pico.v) { pico = { v, d, i }; empates = 0; } else if (v === pico.v) empates++; }));
    const calma = a.porHora.reduce((m, v, i) => (v < a.porHora[m] ? i : m), 0);
    const dia = a.porDia.reduce((m, v, i) => (v > a.porDia[m] ? i : m), 0);
    return { pico, empates, calma, dia };
  }

  /* ── la escala de color ──────────────────────────────────────────────
     Cuatro paradas leídas de las variables CSS (azul frío, violeta, naranja y rojo). Cerca de cero se mezcla con un
     azul muy pálido para que una sola reserva no pese como diez; el número va en tinta o en blanco según el contraste. */
  const rgb = c => { const x = c.trim().replace('#', ''); return [0, 2, 4].map(i => parseInt(x.slice(i, i + 2), 16)); };
  const lum = c => { const l = c.map(v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }); return .2126 * l[0] + .7152 * l[1] + .0722 * l[2]; };
  function leeEscala() {
    const cs = getComputedStyle(document.documentElement), v = n => cs.getPropertyValue(n);
    return { stops: ['--af-e0', '--af-e1', '--af-e2', '--af-e3'].map(n => rgb(v(n))), pale: rgb(v('--af-pale')), vacio: rgb(v('--af-vacio')), tinta: rgb(v('--af-tinta')), claro: rgb(v('--af-sobre-oscuro')) };
  }
  const POS = [0, .38, .7, 1];
  /* t es el valor sobre el máximo (0 a 1); «cuenta» es el valor absoluto, y sirve solo para que una celda que va de 0 a 1
     reserva salga del color de «vacío» en vez de saltar. Una curva suave (t ^ .72) reparte mejor los colores cuando
     casi todas las celdas tienen pocas reservas y solo una o dos son muy altas. */
  function color(esc, t, cuenta) {
    if (cuenta != null && cuenta <= 0) return { fondo: 'rgb(' + esc.vacio.join(',') + ')', texto: 'rgb(' + esc.tinta.join(',') + ')' };
    t = Math.pow(lim(t, 0, 1), .72);
    let i = 0; while (i < 2 && t > POS[i + 1]) i++;
    const u = (t - POS[i]) / (POS[i + 1] - POS[i]), a = esc.stops[i], b = esc.stops[i + 1];
    const base = [0, 1, 2].map(k => lerp(a[k], b[k], u));
    const k = .35 + .65 * suave(Math.min(1, t / .26));    // cerca de cero, más pálido
    const m = cuenta == null ? 1 : lim(cuenta / .8, 0, 1);
    const c = [0, 1, 2].map(j => Math.round(lerp(esc.vacio[j], lerp(esc.pale[j], base[j], k), m)));
    const l = lum(c), conTinta = (l + .05) / (lum(esc.tinta) + .05), conBlanco = (lum(esc.claro) + .05) / (l + .05);
    return { fondo: 'rgb(' + c.join(',') + ')', texto: conTinta >= conBlanco ? 'rgb(' + esc.tinta.join(',') + ')' : 'rgb(' + esc.claro.join(',') + ')' };
  }

  function Afluencia(raiz, opciones) {
    const op = Object.assign({ ics: raiz.dataset.ics || '', csv: raiz.dataset.csv || '', alCambiar: null }, opciones);
    const $ = s => raiz.querySelector(s);
    const mapa = $('[data-mapa]'), caja = $('[data-caja]'), tip = $('[data-tip]'), estado = $('[data-estado]'), sub = $('[data-sub]');
    const conm = $('[data-conm]'), pastilla = $('.af-pastilla'), archivo = $('[data-archivo]'), tarjeta = $('[data-tarjeta]');
    const T = k => $('[data-' + k + ']');
    const esc = leeEscala();

    let datos = null, res = null;
    let fuente = 'ics', modo = 'total';
    let celdas = [], horasEl = [], diasEl = [], tdiaEl = [], barras = [];
    let foco = null;                       // { d, i } la celda en foco
    let tt = 0, tm = 0, fm = 1, fmDe = 1, fmA = 1, desde = [], hasta = [], tope = 1, raf = 0, ultimo = 0, enCurso = false;

    const DUR = .72, ESCALA = .55;
    const fmt = v => (modo === 'sem' ? (v > .0005 ? dec(v) : '') : (v >= .5 ? String(Math.round(v)) : ''));
    const hora = i => (datos.h0 + i) + ':00';

    /* ── el DOM: una sola cuadrícula plana; las celdas se colocan por su día y su hora, y en el móvil el CSS
       intercambia filas y columnas sin tocar el DOM ── */
    function construye() {
      mapa.textContent = '';
      mapa.style.setProperty('--af-nh', datos.nh);
      celdas = []; horasEl = []; diasEl = []; tdiaEl = []; barras = [];
      for (let i = 0; i < datos.nh; i++) { const e = h('span', 'af-hora', hora(i)); e.style.setProperty('--h', i); e.setAttribute('role', 'columnheader'); mapa.appendChild(e); horasEl.push(e); }
      mapa.appendChild(Object.assign(h('span', 'af-thead', 'Total'), {}));
      for (let d = 0; d < 7; d++) {
        const dia = h('span', 'af-dia', DIAS[d]); dia.style.setProperty('--d', d); dia.setAttribute('role', 'rowheader'); dia.title = mayus(DIAS_L[d]); mapa.appendChild(dia); diasEl.push(dia);
        for (let i = 0; i < datos.nh; i++) {
          const b = h('button', 'af-celda'); b.type = 'button'; b.setAttribute('role', 'gridcell');
          b.style.setProperty('--d', d); b.style.setProperty('--h', i); b.tabIndex = d === 0 && i === 0 ? 0 : -1;
          b.dataset.d = d; b.dataset.h = i; b.dataset.n = datos.celdas[d][i];
          const n = h('span', 'af-n'); b.appendChild(n);
          b.addEventListener('pointerenter', ev => { if (ev.pointerType !== 'touch') enfoca(d, i); });
          b.addEventListener('focus', () => enfoca(d, i, true));
          b.addEventListener('click', () => { enfoca(d, i, true); });
          mapa.appendChild(b);
          celdas.push({ el: b, n, d, i, txt: '', fon: '', col: '', dv: 0 });
        }
        const td = h('span', 'af-tdia', datos.porDia[d]); td.style.setProperty('--d', d); mapa.appendChild(td); tdiaEl.push(td);
      }
      mapa.appendChild(h('span', 'af-strip-etq', 'Por hora'));
      for (let i = 0; i < datos.nh; i++) {
        const s = h('span', 'af-hb'); s.style.setProperty('--h', i);
        const barra = h('i', 'af-bar'), n = h('b', '', String(datos.porHora[i]));
        s.append(n, barra); mapa.appendChild(s); barras.push({ el: s, barra, n });
      }
      mapa.onpointerleave = () => enfoca(null);
    }

    /* un cuadro: cada celda sube desde su valor anterior al nuevo con su retraso en diagonal */
    function pinta() {
      const tf = quieto() ? 1 : sale(lim(tm / ESCALA, 0, 1));
      fm = lerp(fmDe, fmA, tf);
      celdas.forEach((c, k) => {
        const p = sale(lim((tt - c.d * .05 - c.i * .035) / DUR, 0, 1));
        const dv = lerp(desde[k], hasta[k], p);
        const col = color(esc, dv / tope, dv);
        const txt = fmt(dv * fm);
        if (txt !== c.txt) { c.n.textContent = txt; c.txt = txt; }
        if (col.fondo !== c.fon) { c.el.style.background = col.fondo; c.fon = col.fondo; }
        if (col.texto !== c.col) { c.el.style.color = col.texto; c.col = col.texto; }
        c.dv = dv;
      });
    }
    const fin = () => (tt >= 6 * .05 + (datos.nh - 1) * .035 + DUR + .02) && tm >= ESCALA;
    function bucle(t) {
      const dt = lim((t - ultimo) / 1000, 0, .05); ultimo = t;
      tt += dt; tm += dt;
      pinta();
      if (!fin()) raf = requestAnimationFrame(bucle);
      else { raf = 0; enCurso = false; marca(); }
    }
    /* datos nuevos: todas las celdas suben desde cero, en ola */
    function transita() {
      const nuevos = [];
      datos.celdas.forEach(f => f.forEach(v => nuevos.push(v)));
      tope = Math.max(1, ...nuevos);
      desde = nuevos.map(() => 0);
      hasta = nuevos;
      fmDe = fmA = fm = modo === 'sem' ? 1 / datos.semanas : 1;
      tt = 0; tm = ESCALA;
      cancelAnimationFrame(raf);
      enCurso = true;
      if (quieto()) { tt = 99; pinta(); enCurso = false; marca(); return; }
      pinta(); marca(true);
      ultimo = performance.now();
      raf = requestAnimationFrame(bucle);
    }
    function ponModo(m, sinAnim) {
      if (m === modo || !datos) return;
      modo = m;
      conm.querySelectorAll('button').forEach(b => { const on = b.dataset.modo === m; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; });
      colocaPastilla();
      fmDe = fm; fmA = m === 'sem' ? 1 / datos.semanas : 1;
      tm = 0; tt = 99;
      cancelAnimationFrame(raf);
      textos(); escalaPie();
      if (quieto() || sinAnim) { tm = ESCALA; pinta(); marca(); return; }
      enCurso = true; ultimo = performance.now(); raf = requestAnimationFrame(bucle);
      if (foco) abreNota();
    }
    function colocaPastilla(sinTransicion) {
      const b = conm.querySelector('[aria-checked="true"]');
      if (!b) return;
      if (sinTransicion) pastilla.style.transition = 'none';
      pastilla.style.width = b.offsetWidth + 'px';
      pastilla.style.transform = 'translateX(' + b.offsetLeft + 'px)';
      if (sinTransicion) { pastilla.offsetWidth; pastilla.style.transition = ''; }
    }

    /* el pico (anillo), la hora tranquila (azul) y los rótulos, cuando ya terminó el recuento */
    function marca(limpia) {
      celdas.forEach(c => c.el.classList.remove('es-pico'));
      horasEl.forEach((e, i) => e.classList.toggle('es-calma', !limpia && i === res.calma));
      barras.forEach((b, i) => b.el.classList.toggle('es-calma', !limpia && i === res.calma));
      if (limpia) return;
      const c = celdas[res.pico.d * datos.nh + res.pico.i];
      c.el.classList.add('es-pico');
      celdas.forEach(x => x.el.setAttribute('aria-label', mayus(DIAS_L[x.d]) + ' ' + hora(x.i) + ': ' + plural(datos.celdas[x.d][x.i], 'reserva', 'reservas')));
      // las barras de «por hora»
      const mx = Math.max(...datos.porHora, 1);
      barras.forEach((b, i) => { b.barra.style.transform = 'scaleY(' + (datos.porHora[i] / mx).toFixed(4) + ')'; b.barra.style.background = color(esc, datos.porHora[i] / mx).fondo; });
    }

    /* ── los textos ── */
    function escalaPie() {
      const mx = Math.max(...datos.celdas.map(f => Math.max(...f)));
      fija(T('esc-max'), modo === 'sem' ? dec(mx / datos.semanas) : String(mx));
      fija(T('esc-min'), '0');
    }
    const fija = (el, txt) => { if (el && el.textContent !== txt) el.textContent = txt; };
    function textos() {
      const sem = modo === 'sem', S = datos.semanas;
      const num = n => (sem ? dec(n / S) + ' por semana' : plural(n, 'reserva', 'reservas'));
      const p = res.pico;
      fija(T('k-pico'), DIAS[p.d] + ' ' + hora(p.i));
      fija(T('k-pico-d'), num(p.v) + (sem ? '' : ' · ' + pct(p.v / datos.total)) + (res.empates ? ' · empata con ' + res.empates : ''));
      fija(T('k-calma'), hora(res.calma));
      fija(T('k-calma-d'), sem ? dec(datos.porHora[res.calma] / S) + ' por semana' : plural(datos.porHora[res.calma], 'reserva', 'reservas') + ' en total');
      fija(T('k-dia'), mayus(DIAS_L[res.dia]));
      fija(T('k-dia-d'), (sem ? dec(datos.porDia[res.dia] / S) + ' por semana' : plural(datos.porDia[res.dia], 'reserva', 'reservas')) + ' · ' + pct(datos.porDia[res.dia] / datos.total));
      const semanas = datos.dias % 7 === 0 ? plural(datos.dias / 7, 'semana', 'semanas') : plural(datos.dias, 'día', 'días');
      fija(sub, 'Reservas por día y hora · ' + semanas + ' (' + datos.rango + ') · ' + datos.total);
      tdiaEl.forEach((e, d) => fija(e, sem ? dec(datos.porDia[d] / S) : String(datos.porDia[d])));
      barras.forEach((b, i) => fija(b.n, sem ? dec(datos.porHora[i] / S) : String(datos.porHora[i])));
      raiz.dataset.pico = DIAS[p.d] + ' ' + hora(p.i);
      raiz.dataset.calma = hora(res.calma);
    }

    /* ── pasar el cursor, o el foco, por una celda ── */
    function enfoca(d, i, desdeTeclado) {
      if (!datos) return;
      foco = d == null ? null : { d, i };
      mapa.classList.toggle('hay-foco', !!foco);
      celdas.forEach(c => { c.el.classList.toggle('es-cruz', !!foco && (c.d === d || c.i === i)); c.el.classList.toggle('es-foco', !!foco && c.d === d && c.i === i); });
      diasEl.forEach((e, k) => e.classList.toggle('es-cruz', !!foco && k === d));
      horasEl.forEach((e, k) => e.classList.toggle('es-cruz', !!foco && k === i));
      if (!foco) { tip.classList.remove('es-abierta'); tip.setAttribute('aria-hidden', 'true'); return; }
      if (desdeTeclado) celdas.forEach(c => { c.el.tabIndex = c.d === d && c.i === i ? 0 : -1; });
      abreNota();
    }
    function abreNota() {
      if (!foco) return;
      const { d, i } = foco, v = datos.celdas[d][i], S = datos.semanas, sem = modo === 'sem';
      fija(T('tip-dia'), mayus(DIAS_L[d]) + ' · ' + hora(i) + ' – ' + (datos.h0 + i + 1) + ':00');
      fija(T('tip-n'), v === 0 ? 'Sin reservas' : sem ? dec(v / S) + ' por semana' : plural(v, 'reserva', 'reservas'));
      const es = res.pico.d === d && res.pico.i === i;
      fija(T('tip-d'), v === 0 ? 'Aquí nadie reservó' : pct(v / datos.total) + ' del total' + (es ? ' · hora pico' : ''));
      tip.classList.add('es-abierta'); tip.setAttribute('aria-hidden', 'false');
      const c = celdas[d * datos.nh + i].el.getBoundingClientRect(), b = caja.getBoundingClientRect();
      const w = tip.offsetWidth, alto = tip.offsetHeight;
      let x = c.left - b.left + c.width / 2 - w / 2, y = c.top - b.top - alto - 10;
      if (y < -6) y = c.bottom - b.top + 10;
      x = lim(x, 0, b.width - w);
      tip.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)';
    }
    mapa.addEventListener('keydown', e => {
      if (!foco) return;
      const mov = { ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowDown: [1, 0], ArrowUp: [-1, 0], Home: [0, -99], End: [0, 99], PageUp: [-99, 0], PageDown: [99, 0] }[e.key];
      if (!mov) return;
      e.preventDefault();
      const d = lim(foco.d + mov[0], 0, 6), i = lim(foco.i + mov[1], 0, datos.nh - 1);
      celdas[d * datos.nh + i].el.focus();
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && foco) { enfoca(null); if (document.activeElement) document.activeElement.blur(); } });

    /* ── cargar datos: un ejemplo de datos/, un archivo que eliges o uno que sueltas ── */
    function estadoMsg(txt, tipo) { estado.textContent = txt; estado.className = 'af-estado' + (tipo ? ' es-' + tipo : ''); }
    function pone(a, nombre, omitidas, origen) {
      datos = a; res = resume(a); foco = null; fuente = origen;
      tarjeta.querySelectorAll('[data-fuente]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.fuente === origen)));
      tarjeta.querySelector('.af-subir').setAttribute('aria-pressed', String(origen === 'archivo'));
      construye(); textos(); escalaPie();
      transita();
      estadoMsg('«' + nombre + '»: ' + plural(a.total, 'reserva leída', 'reservas leídas') + (omitidas ? ' · ' + plural(omitidas, 'omitida', 'omitidas') + ' (sin hora o canceladas)' : '') + '.', 'bien');
      if (op.alCambiar) op.alCambiar({ total: a.total, pico: DIAS[res.pico.d] + ' ' + hora(res.pico.i), calma: hora(res.calma) });
    }
    function carga(texto, nombre, origen) {
      try {
        const esICS = /BEGIN:VCALENDAR|BEGIN:VEVENT/i.test(texto);
        const l = esICS ? leeICS(texto) : leeCSV(texto);
        pone(agrega(l.eventos), nombre || 'archivo', l.omitidas, origen || 'archivo');
        return true;
      } catch (err) { estadoMsg(err.message, 'error'); return false; }
    }
    function lee(url, tipo) {
      return fetch(url).then(r => { if (!r.ok) throw new Error(r.status); return r.text(); }).catch(() => muestra(tipo));   // sin servidor, la muestra generada
    }
    function cargaFuente(tipo) {
      const url = tipo === 'csv' ? op.csv : op.ics;
      lee(url, tipo).then(t => carga(t, url.split('/').pop(), tipo));
    }
    function cargaArchivo(f) {
      if (!f) return;
      f.text().then(t => carga(t, f.name, 'archivo')).catch(() => estadoMsg('No pude leer ese archivo.', 'error'));
    }

    conm.querySelectorAll('button').forEach(b => {
      b.addEventListener('click', () => ponModo(b.dataset.modo));
      b.addEventListener('keydown', e => {
        const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
        if (!d) return;
        e.preventDefault(); const n = modo === 'total' ? 'sem' : 'total'; ponModo(n); conm.querySelector('[aria-checked="true"]').focus();
      });
    });
    tarjeta.querySelectorAll('[data-fuente]').forEach(b => b.addEventListener('click', () => cargaFuente(b.dataset.fuente)));
    tarjeta.querySelector('[data-elegir]').addEventListener('click', () => archivo.click());
    archivo.addEventListener('change', () => { cargaArchivo(archivo.files[0]); archivo.value = ''; });
    ['dragenter', 'dragover'].forEach(ev => raiz.addEventListener(ev, e => { if (e.dataTransfer && [].includes.call(e.dataTransfer.types || [], 'Files')) { e.preventDefault(); tarjeta.classList.add('es-arrastrando'); } }));
    ['dragleave', 'dragend'].forEach(ev => raiz.addEventListener(ev, e => { if (!raiz.contains(e.relatedTarget)) tarjeta.classList.remove('es-arrastrando'); }));
    raiz.addEventListener('drop', e => { e.preventDefault(); tarjeta.classList.remove('es-arrastrando'); cargaArchivo(e.dataTransfer && e.dataTransfer.files[0]); });
    window.addEventListener('resize', () => { colocaPastilla(true); if (foco) abreNota(); });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => colocaPastilla(true));

    // la leyenda de la escala, con las mismas paradas que las celdas
    $('[data-esc]').style.background = 'linear-gradient(90deg,' + color(esc, 0, 0).fondo + ' 0%,' + [.06, .12, .22, .38, .54, .7, .85, 1].map(t => color(esc, t).fondo + ' ' + Math.round(t * 100) + '%').join(',') + ')';
    colocaPastilla(true);
    cargaFuente('ics');

    return {
      carga: (t, n) => carga(t, n, 'archivo'), modo: ponModo, enfoca, datos: () => datos, resumen: () => res,
    };
  }

  Afluencia.leeICS = leeICS; Afluencia.leeCSV = leeCSV; Afluencia.agrega = agrega; Afluencia.resume = resume; Afluencia.muestra = muestra;
  window.Afluencia = Afluencia;
  document.querySelectorAll('[data-afluencia]').forEach(el => { window.afluencia = Afluencia(el); });
})();
