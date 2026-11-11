/* =====================================================================
   Ausencia · Moxen
   El calendario de vacaciones y ausencias de un equipo, con la cobertura de cada área a la vista. Cada persona es una fila; al
   arrastrar sobre ella se pide una ausencia y, ANTES de aprobarla, el calendario muestra qué pasa: la fila de cobertura de su
   área recalcula cuántas personas quedan cada día, los días que bajan del mínimo se marcan en rojo (en la fila, en la columna y
   en la cabecera) y el recuadro de abajo lo dice con palabras. Si la solicitud deja un día sin gente, propone las fechas más
   cercanas que sí cuadran.

   Funciona de verdad (nada simulado salvo las ausencias de ejemplo de AUSENCIAS):
   · Presentes por día y por área = personas del área − las que tienen una ausencia aprobada ese día (− la de la solicitud, si la
     hay). Cada punto de la fila de cobertura es una persona: lleno, presente; vacío, ausente; ámbar con borde, la que se perdería
     por la solicitud.
   · Cobertura mínima por área (AREAS). Presentes por debajo del mínimo → «bajo» (rojo); justo en el mínimo → «justo» (ámbar).
   · La solicitud se calcula sobre las ausencias aprobadas y no las cambia hasta «Aprobar». «Aprobar igual» deja pasar una
     solicitud con alerta, y «Descartar» (o Esc) la quita.
   · «Mover» busca la ausencia del mismo largo más cercana (a la derecha antes que a la izquierda) donde la persona está libre y
     ningún día queda bajo el mínimo; si no existe, lo dice.
   · Una persona no puede pedir un día en que ya está ausente: el arrastre se detiene antes. Las ausencias aprobadas se quitan con su ×.

   Cómo se monta (ver index.html): se inicia solo sobre [data-ausencia].
     const a = Ausencia(document.querySelector('[data-ausencia]'));
     a.pide('Soporte 2', 2, 3);  a.sugiere();  a.mueve();  a.aprueba();  a.descarta();  a.quita('Soporte 2', 5);  a.reinicia();  a.estado();
   Teclado: cada persona es una fila enfocable (← → mueven el día; Intro marca el inicio, las flechas estiran y Intro lo fija; Esc
   descarta; ↑ ↓ cambian de persona; Supr quita la ausencia del día marcado) y R lo reinicia todo. Con el dedo, una pulsación
   larga levanta la solicitud (así la tabla sigue desplazándose con un deslizamiento normal).
   Qué se personaliza: los colores, al principio de ausencia.css (--ae-indigo, --ae-ambar y --ae-rojo); el equipo y los días,
   en AREAS, DIAS y AUSENCIAS ([persona, primer día, último día], índices de DIAS). Las personas son roles («Ventas 1»), no
   nombres. Nada de Date: los días son índices y el tiempo sale de transiciones, animaciones CSS y setTimeout. Sin dependencias.
   ===================================================================== */
(function () {
  'use strict';

  const mq = matchMedia('(prefers-reduced-motion: reduce)');
  const quieto = () => mq.matches;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const h = (tag, clase, html) => { const e = document.createElement(tag); if (clase) e.className = clase; if (html != null) e.innerHTML = html; return e; };

  // los días hábiles del calendario (dos semanas de noviembre de 2026)
  const DIAS = [['lun', 16], ['mar', 17], ['mié', 18], ['jue', 19], ['vie', 20], ['lun', 23], ['mar', 24], ['mié', 25], ['jue', 26], ['vie', 27]];
  const N = DIAS.length;
  // las áreas: cuántas personas tienen y cuántas tienen que estar presentes como mínimo cada día
  const AREAS = [
    { id: 'ventas', nombre: 'Ventas', gente: 4, min: 2 },
    { id: 'soporte', nombre: 'Soporte', gente: 4, min: 3 },
    { id: 'operaciones', nombre: 'Operaciones', gente: 3, min: 2 },
  ];
  // [persona, primer día, último día]: las vacaciones y ausencias ya aprobadas
  const AUSENCIAS = [
    ['Ventas 1', 0, 1], ['Ventas 2', 3, 4], ['Ventas 3', 6, 8], ['Ventas 4', 8, 9],
    ['Soporte 1', 0, 1], ['Soporte 4', 2, 4], ['Soporte 3', 8, 8],
    ['Operaciones 1', 4, 5], ['Operaciones 3', 7, 8],
  ];

  const dia = d => DIAS[d][0] + ' ' + DIAS[d][1];
  const rangoTxt = (a, b) => (a === b ? dia(a) + ' nov' : dia(a) + ' – ' + dia(b) + ' nov');
  const plural = (n, uno, varios) => n + ' ' + (n === 1 ? uno : varios);
  const lista = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' y ' + a[a.length - 1]);
  const SVG_OK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  const SVG_ALERTA = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 7.5v5.6M12 16.6v.1"/><circle cx="12" cy="12" r="9"/></svg>';
  const SVG_X = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17"/></svg>';

  function Ausencia(raiz, opciones) {
    const o = Object.assign({ areas: AREAS, ausencias: AUSENCIAS }, opciones);
    const tabla = $('[data-tabla]', raiz), resumen = $('[data-resumen]', raiz), solTxt = $('[data-sol-txt]', raiz);
    const bSug = $('[data-sug]', raiz), bOk = $('[data-aprueba]', raiz), bNo = $('[data-descarta]', raiz);
    let aus = [], pend = null, info = null, car = null, ancla = null, g = null, sugerida = null;
    const gente = a => Array.from({ length: a.gente }, (_, i) => a.nombre + ' ' + (i + 1));
    const areaDe = p => o.areas.find(a => p.indexOf(a.nombre + ' ') === 0);
    const filas = new Map(), celdas = new Map(), marcas = [], barras = new Map();
    let pendEl = null;

    /* ── la cuenta: quién está presente cada día ────────────────────────────────────── */
    const ausente = (p, d) => aus.some(x => x.p === p && x.d1 <= d && d <= x.d2);
    const enSolicitud = (p, d, s) => !!s && s.p === p && s.d1 <= d && d <= s.d2;
    // presentes de un área ese día, con una solicitud hipotética `s` (o sin ninguna)
    const presentes = (area, d, s) => gente(area).filter(p => !ausente(p, d) && !enSolicitud(p, d, s)).length;
    const nivel = (area, n) => (n < area.min ? 'bajo' : n === area.min ? 'justo' : 'ok');
    // qué le pasa a su área a una solicitud: los días que quedan bajo el mínimo y los que quedan justo en él
    function impacto(s) {
      const area = areaDe(s.p), bajos = [], justos = [];
      for (let d = s.d1; d <= s.d2; d++) {
        const n = presentes(area, d, s);
        if (n < area.min) bajos.push({ d, n }); else if (n === area.min) justos.push({ d, n });
      }
      return { area, bajos, justos };
    }
    // la ausencia del mismo largo más cercana donde la persona está libre y ningún día baja del mínimo
    function sugerencia(s) {
      const L = s.d2 - s.d1, area = areaDe(s.p);
      for (let k = 1; k < N; k++) {
        for (const sg of [1, -1]) {
          const a = s.d1 + sg * k, b = a + L;
          if (a < 0 || b >= N) continue;
          let libre = true, cabe = true;
          for (let d = a; d <= b; d++) {
            if (ausente(s.p, d)) libre = false;
            if (presentes(area, d, { p: s.p, d1: a, d2: b }) < area.min) cabe = false;
          }
          if (libre && cabe) return [a, b];
        }
      }
      return null;
    }
    // los días y áreas por debajo del mínimo con la solicitud puesta (o sin ella)
    function cuentaBajos(conSolicitud) {
      const r = [];
      o.areas.forEach(a => { for (let d = 0; d < N; d++) if (presentes(a, d, conSolicitud ? pend : null) < a.min) r.push({ area: a.id, d }); });
      return r;
    }

    /* ── la tabla, dibujada una vez ─────────────────────────────────────────────────── */
    function construye() {
      tabla.textContent = '';
      const lienzo = h('div', 'ae-lienzo');
      const cab = h('div', 'ae-dias');
      cab.appendChild(h('div', 'ae-esq', '<span>Equipo</span>'));
      const dg = h('div', 'ae-diasg');
      DIAS.forEach((d, i) => { const c = h('div', 'ae-dia', '<small>' + d[0] + '</small><b>' + d[1] + '</b><i class="ae-marca" aria-hidden="true"></i>'); marcas.push(c); dg.appendChild(c); });
      cab.appendChild(dg); lienzo.appendChild(cab);
      o.areas.forEach(a => {
        const bloque = h('div', 'ae-area'); bloque.dataset.area = a.id;
        const cob = h('div', 'ae-cob');
        cob.appendChild(h('div', 'ae-nom-area', '<b>' + a.nombre + '</b><small>mínimo ' + a.min + ' de ' + a.gente + '</small>'));
        const cg = h('div', 'ae-cobg');
        for (let d = 0; d < N; d++) {
          const c = h('div', 'ae-celda', '<span class="ae-pts">' + gente(a).map(() => '<i class="ae-pt"></i>').join('') + '</span><span class="ae-num"></span><em class="ae-resta"></em>');
          c.dataset.d = d; celdas.set(a.id + '|' + d, c); cg.appendChild(c);
        }
        cob.appendChild(cg); bloque.appendChild(cob);
        gente(a).forEach(p => {
          const f = h('div', 'ae-fila'); f.tabIndex = 0; f.setAttribute('role', 'group'); f.dataset.p = p;
          f.appendChild(h('div', 'ae-nom', p));
          const pista = h('div', 'ae-pista'); pista.dataset.p = p;
          pista.appendChild(h('div', 'ae-bandas'));
          f.appendChild(pista); bloque.appendChild(f); filas.set(p, f);
        });
        lienzo.appendChild(bloque);
      });
      tabla.appendChild(lienzo);
    }
    const pistaDe = p => $('.ae-pista', filas.get(p));

    /* ── lo que se ve: barras, cobertura, bandas rojas y recuadro ───────────────────── */
    const pos = (el, d1, d2) => { el.style.left = 'calc(' + d1 * 100 / N + '% + 2px)'; el.style.width = 'calc(' + (d2 - d1 + 1) * 100 / N + '% - 4px)'; };
    function creaBarra(x) {
      const b = h('div', 'ae-barra', '<span>Vacaciones</span><button type="button" class="ae-quita" aria-label="Quitar la ausencia de ' + x.p + ', ' + rangoTxt(x.d1, x.d2) + '" title="Quitar">' + SVG_X + '</button>');
      b.dataset.k = x.p + '|' + x.d1 + '|' + x.d2; pos(b, x.d1, x.d2);
      return b;
    }
    function pintaBarras(nace) {
      const claves = new Set(aus.map(x => x.p + '|' + x.d1 + '|' + x.d2));
      barras.forEach((b, k) => { if (!claves.has(k)) { b.remove(); barras.delete(k); } });
      aus.forEach(x => {
        const k = x.p + '|' + x.d1 + '|' + x.d2;
        if (barras.has(k)) return;
        const b = creaBarra(x); pistaDe(x.p).appendChild(b); barras.set(k, b);
        if (nace === k && !quieto()) b.classList.add('nace');
      });
      // la solicitud: una barra que se queda (y se desliza) mientras se decide
      if (pend && (!pendEl || pendEl.dataset.p !== pend.p)) {
        if (pendEl) pendEl.remove();
        pendEl = h('div', 'ae-barra ae-pend', '<span>Solicitud</span>'); pendEl.dataset.p = pend.p;
        pos(pendEl, pend.d1, pend.d2); pistaDe(pend.p).appendChild(pendEl);
        if (!quieto()) pendEl.classList.add('nace');
      } else if (pend) pos(pendEl, pend.d1, pend.d2);
      else if (pendEl) { pendEl.remove(); pendEl = null; }
      $$('.ae-pend', tabla).forEach(e => e.classList.toggle('alerta', !!pend && impacto(pend).bajos.length > 0));
    }
    function pintaCobertura() {
      const bajosDia = new Array(N).fill(false);
      o.areas.forEach(a => {
        const gs = gente(a);
        for (let d = 0; d < N; d++) {
          const base = presentes(a, d, null), n = presentes(a, d, pend), lvl = nivel(a, n), c = celdas.get(a.id + '|' + d);
          const pts = $$('.ae-pt', c);
          gs.forEach((p, i) => { pts[i].className = 'ae-pt ' + (enSolicitud(p, d, pend) && !ausente(p, d) ? 'perdida' : ausente(p, d) ? 'off' : 'on'); });
          $('.ae-num', c).textContent = n + ' de ' + a.gente;
          $('.ae-resta', c).textContent = base > n ? '−' + (base - n) : '';
          const sig = n + lvl + (base > n ? 'p' : '');
          const cambio = c.dataset.sig !== undefined && c.dataset.sig !== sig;
          c.dataset.sig = sig; c.dataset.n = lvl;
          const txt = a.nombre + ', ' + dia(d) + ': ' + n + ' de ' + a.gente + ' presentes (mínimo ' + a.min + ')' + (lvl === 'bajo' ? ', por debajo del mínimo' : lvl === 'justo' ? ', justo en el mínimo' : '');
          c.setAttribute('aria-label', txt); c.title = txt;
          if (cambio && !quieto() && c.animate) c.animate([{ transform: 'scale(.94)' }, { transform: 'scale(1.03)', offset: .55 }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.34, 1.5, .64, 1)' });
          if (lvl === 'bajo') bajosDia[d] = true;
          // la banda roja baja por las filas de esa área
          $$('.ae-fila', $('[data-area="' + a.id + '"]', tabla)).forEach(f => {
            const bandas = $('.ae-bandas', f);
            let r = $('[data-b="' + d + '"]', bandas);
            if (lvl === 'bajo' && !r) { r = h('i', 'ae-rojo'); r.dataset.b = d; r.style.left = d * 100 / N + '%'; r.style.width = 100 / N + '%'; bandas.appendChild(r); }
            else if (lvl !== 'bajo' && r) r.remove();
          });
        }
      });
      marcas.forEach((m, d) => { m.classList.toggle('bajo', bajosDia[d]); });
    }
    function pintaFilas() {
      filas.forEach((f, p) => {
        const mias = aus.filter(x => x.p === p).map(x => rangoTxt(x.d1, x.d2));
        f.setAttribute('aria-label', p + (mias.length ? ': ausente ' + lista(mias) : ': sin ausencias') + (pend && pend.p === p ? '; solicitud ' + rangoTxt(pend.d1, pend.d2) : '') + '. Flechas para elegir el día, Intro para pedir una ausencia.');
      });
    }
    function pintaCursor() {
      $$('.ae-cursor', tabla).forEach(e => e.remove());
      if (!car || !car.visible) return;
      const c = h('i', 'ae-cursor'); c.style.left = car.d * 100 / N + '%'; c.style.width = 100 / N + '%';
      pistaDe(car.p).appendChild(c);
    }
    function mostrar(btn, si) { btn.classList.toggle('vis', si); btn.disabled = !si; btn.tabIndex = si ? 0 : -1; }
    function pintaSol() {
      sugerida = null;
      if (!pend) {
        mostrar(bSug, false); mostrar(bOk, false); mostrar(bNo, false);
        solTxt.className = 'ae-sol-txt' + (info ? ' ' + info.tipo : '');
        solTxt.innerHTML = info ? '<p class="ae-t1">' + (info.tipo === 'ok' ? SVG_OK : info.tipo === 'alerta' ? SVG_ALERTA : '') + '<span></span></p><p class="ae-t2"></p>'
          : '<p class="ae-t1"><span>Arrastra sobre la fila de una persona para pedir una ausencia.</span></p><p class="ae-t2">Antes de aprobar verás cómo cambia la cobertura de su área.</p>';
        if (info) { $('.ae-t1 span', solTxt).textContent = info.t1; $('.ae-t2', solTxt).textContent = info.t2; }
        return;
      }
      const im = impacto(pend), n = pend.d2 - pend.d1 + 1, a = im.area;
      const titulo = '<b>' + pend.p + '</b> · ' + rangoTxt(pend.d1, pend.d2) + ' · ' + plural(n, 'día', 'días');
      let msg, tipo;
      if (im.bajos.length) {
        const mismos = im.bajos.every(x => x.n === im.bajos[0].n);
        msg = 'Deja a ' + a.nombre + ' bajo el mínimo (' + a.min + '): ' + (mismos ? lista(im.bajos.map(x => dia(x.d))) + (im.bajos.length > 1 ? ' quedan' : ' queda') + ' con ' + im.bajos[0].n + ' de ' + a.gente
          : lista(im.bajos.map(x => dia(x.d) + ' con ' + x.n + ' de ' + a.gente))) + '.';
        tipo = 'alerta';
        sugerida = sugerencia(pend);
      } else {
        const minN = Math.min(...Array.from({ length: n }, (_, i) => presentes(a, pend.d1 + i, pend)));
        msg = 'Sin alertas: ' + a.nombre + ' queda con ' + (im.justos.length ? minN + ' de ' + a.gente + ', justo en el mínimo' : 'al menos ' + minN + ' de ' + a.gente) + '.';
        tipo = 'ok';
      }
      solTxt.className = 'ae-sol-txt ' + tipo;
      solTxt.innerHTML = '<p class="ae-t1">' + titulo + '</p><p class="ae-t2">' + (tipo === 'alerta' ? SVG_ALERTA : SVG_OK) + '<span></span></p>';
      $('.ae-t2 span', solTxt).textContent = msg + (tipo === 'alerta' && !sugerida ? ' No hay fechas cercanas sin alerta.' : '');
      mostrar(bSug, !!sugerida); mostrar(bOk, true); mostrar(bNo, true);
      if (sugerida) $('b', bSug).textContent = 'Mover al ' + (sugerida[0] === sugerida[1] ? dia(sugerida[0]) : DIAS[sugerida[0]][1] + ' – ' + DIAS[sugerida[1]][1]) + ' nov';
      bOk.textContent = im.bajos.length ? 'Aprobar igual' : 'Aprobar';
      bOk.classList.toggle('riesgo', im.bajos.length > 0);
    }
    function pintaResumen() {
      const b = cuentaBajos(false).length;
      resumen.className = 'ae-resumen' + (b ? ' bajo' : '');
      resumen.innerHTML = b ? '<i aria-hidden="true"></i><b>' + plural(b, 'día', 'días') + '</b> bajo el mínimo' : '<i aria-hidden="true"></i>Cobertura <b>sin alertas</b>';
    }
    function pinta(nace) {
      pintaBarras(nace); pintaCobertura(); pintaFilas(); pintaCursor(); pintaSol(); pintaResumen();
    }

    /* ── las acciones ───────────────────────────────────────────────────────────────── */
    function pide(p, d1, d2) {
      if (!areaDe(p)) return false;
      d1 = Math.max(0, Math.min(N - 1, d1)); d2 = Math.max(d1, Math.min(N - 1, d2));
      for (let d = d1; d <= d2; d++) if (ausente(p, d)) return false;
      pend = { p, d1, d2 }; info = null; pinta(); return true;
    }
    function descarta() {
      if (!pend) return false;
      const p = pend.p; pend = null; ancla = null; info = { tipo: '', t1: 'Solicitud descartada.', t2: 'Las ausencias aprobadas no cambiaron.' };
      pinta(); return p;
    }
    function aprueba() {
      if (!pend) return false;
      const im = impacto(pend), s = pend, k = s.p + '|' + s.d1 + '|' + s.d2;
      // la barra de la solicitud pasa a ser una ausencia aprobada
      aus.push({ p: s.p, d1: s.d1, d2: s.d2 });
      if (pendEl) {
        const b = creaBarra(s); b.className = 'ae-barra nace';
        pendEl.replaceWith(b); pendEl = null; barras.set(k, b);
        if (quieto()) b.classList.remove('nace');
      }
      pend = null; ancla = null;
      const a = im.area, rojo = im.bajos.length > 0;
      info = rojo
        ? { tipo: 'alerta', t1: 'Aprobada con alerta: ' + s.p + ', ' + rangoTxt(s.d1, s.d2) + '.', t2: a.nombre + ' queda bajo el mínimo de ' + a.min + ' el ' + lista(im.bajos.map(x => dia(x.d))) + '.' }
        : { tipo: 'ok', t1: 'Aprobada: ' + s.p + ', ' + rangoTxt(s.d1, s.d2) + '.', t2: a.nombre + ' mantiene al menos ' + Math.min(...Array.from({ length: s.d2 - s.d1 + 1 }, (_, i) => presentes(a, s.d1 + i, null))) + ' de ' + a.gente + ' esos días.' };
      pinta(k); return true;
    }
    function mueve() {
      if (!pend || !sugerida) return false;
      pend.d1 = sugerida[0]; pend.d2 = sugerida[1]; pinta(); return true;
    }
    function quita(p, d) {
      const i = aus.findIndex(x => x.p === p && x.d1 <= d && d <= x.d2); if (i < 0) return false;
      const x = aus.splice(i, 1)[0];
      info = { tipo: '', t1: 'Quitaste la ausencia de ' + p + ': ' + rangoTxt(x.d1, x.d2) + '.', t2: 'La cobertura de ' + areaDe(p).nombre + ' se recalculó.' };
      pinta(); return true;
    }
    function reinicia() {
      aus = o.ausencias.map(([p, d1, d2]) => ({ p, d1, d2 })); pend = null; info = null; ancla = null; car = null; g = null;
      barras.forEach(b => b.remove()); barras.clear();
      if (pendEl) { pendEl.remove(); pendEl = null; }
      celdas.forEach(c => { delete c.dataset.sig; });
      pinta();
    }

    /* ── el arrastre (ratón y dedo) ─────────────────────────────────────────────────── */
    const diaEn = (pista, x) => { const r = pista.getBoundingClientRect(); return Math.max(0, Math.min(N - 1, Math.floor((x - r.left) / r.width * N))); };
    // el rango entre el ancla y el día señalado, que se detiene antes de un día en que la persona ya está ausente
    function rango(p, a, d) {
      let lo = a, hi = a;
      if (d < a) while (lo > d && !ausente(p, lo - 1)) lo--; else while (hi < d && !ausente(p, hi + 1)) hi++;
      return [lo, hi];
    }
    function cancelaGesto() { if (g) { clearTimeout(g.timer); g = null; } }
    function abajo(e) {
      if (e.button > 0 || g) return;
      if (e.target.closest('.ae-quita')) return;
      const pista = e.target.closest('.ae-pista'); if (!pista) return;
      const p = pista.dataset.p, d = diaEn(pista, e.clientX);
      if (ausente(p, d)) { info = { tipo: 'alerta', t1: p + ' ya está ausente el ' + dia(d) + '.', t2: 'Elige otro día: una persona no puede tener dos ausencias a la vez.' }; if (!pend) pintaSol(); return; }
      const touch = e.pointerType === 'touch';
      g = { id: e.pointerId, p, ancla: d, touch, x0: e.clientX, y0: e.clientY, activo: false };
      if (touch) g.timer = setTimeout(() => { if (g) arranca(); }, 300); else arranca();
      try { tabla.setPointerCapture(e.pointerId); } catch (_) { /* ya no está activo */ }
    }
    function arranca() {
      if (!g || g.activo) return;
      g.activo = true; pend = { p: g.p, d1: g.ancla, d2: g.ancla }; info = null; ancla = null; pinta();
      if (g.touch && navigator.vibrate) { try { navigator.vibrate(8); } catch (_) { /* sin vibración */ } }
    }
    function mueveP(e) {
      if (!g || e.pointerId !== g.id) return;
      if (!g.activo) { if (Math.hypot(e.clientX - g.x0, e.clientY - g.y0) < 10) return; cancelaGesto(); return; }
      if (tabla.scrollWidth > tabla.clientWidth + 1) {
        const rc = tabla.getBoundingClientRect();
        if (e.clientX < rc.left + 150) tabla.scrollLeft -= 10; else if (e.clientX > rc.right - 30) tabla.scrollLeft += 10;
      }
      const [lo, hi] = rango(g.p, g.ancla, diaEn(pistaDe(g.p), e.clientX));
      if (pend && (lo !== pend.d1 || hi !== pend.d2)) { pend.d1 = lo; pend.d2 = hi; pinta(); }
    }
    function arribaP(e) { if (g && e.pointerId === g.id) cancelaGesto(); }
    tabla.addEventListener('pointerdown', abajo);
    tabla.addEventListener('pointermove', mueveP);
    tabla.addEventListener('pointerup', arribaP);
    tabla.addEventListener('pointercancel', cancelaGesto);
    tabla.addEventListener('lostpointercapture', e => { if (g && e.pointerId === g.id && !g.activo) cancelaGesto(); });
    tabla.addEventListener('touchmove', e => { if (g && g.activo && e.cancelable) e.preventDefault(); }, { passive: false });
    tabla.addEventListener('contextmenu', e => { if (g && g.touch) e.preventDefault(); });
    tabla.addEventListener('click', e => {
      const q = e.target.closest('.ae-quita'); if (!q) return;
      const b = q.closest('.ae-barra'), [p, d1] = b.dataset.k.split('|');
      quita(p, +d1);
    });

    /* ── el teclado ─────────────────────────────────────────────────────────────────── */
    tabla.addEventListener('focusin', e => {
      const f = e.target.closest('.ae-fila'); if (!f || e.target !== f) return;
      const p = f.dataset.p;
      car = { p, d: car ? car.d : 0, visible: f.matches(':focus-visible') };
      if (ancla !== null && (!pend || pend.p !== p)) ancla = null;
      pintaCursor();
    });
    tabla.addEventListener('focusout', e => { if (e.target.closest('.ae-fila') && car) { car.visible = false; pintaCursor(); } });
    tabla.addEventListener('keydown', e => {
      const f = e.target.closest('.ae-fila'); if (!f || e.target !== f || e.ctrlKey || e.metaKey || e.altKey) return;
      const p = f.dataset.p; car = car || { p, d: 0 }; car.p = p; car.visible = true;
      const sig = (dir) => { const fs = $$('.ae-fila', tabla), i = fs.indexOf(f), n = fs[i + dir]; if (n) n.focus(); };
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault(); car.d = Math.max(0, Math.min(N - 1, car.d + (e.key === 'ArrowRight' ? 1 : -1)));
        if (ancla !== null && pend && pend.p === p) { const [lo, hi] = rango(p, ancla, car.d); pend.d1 = lo; pend.d2 = hi; pinta(); } else pintaCursor();
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); sig(e.key === 'ArrowDown' ? 1 : -1); }
      else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (ancla !== null && pend && pend.p === p) { ancla = null; pintaSol(); }          // fija el rango
        else if (!ausente(p, car.d)) { ancla = car.d; pend = { p, d1: car.d, d2: car.d }; info = null; pinta(); }
        else { info = { tipo: 'alerta', t1: p + ' ya está ausente el ' + dia(car.d) + '.', t2: 'Elige otro día.' }; if (!pend) pintaSol(); }
      } else if (e.key === 'Escape') { if (pend) { e.preventDefault(); descarta(); } }
      else if (e.key === 'Delete' || e.key === 'Backspace') { if (quita(p, car.d)) e.preventDefault(); }
    });
    bSug.addEventListener('click', mueve);
    bOk.addEventListener('click', aprueba);
    bNo.addEventListener('click', descarta);
    $('[data-reinicio]', raiz).addEventListener('click', reinicia);
    raiz.addEventListener('keydown', e => {
      if ((e.key === 'r' || e.key === 'R') && !e.ctrlKey && !e.metaKey && !e.altKey && !e.target.closest('input, textarea')) reinicia();
    });

    construye(); reinicia();

    const api = {
      pide, descarta, aprueba, mueve, quita, reinicia, sugiere: () => (pend ? sugerencia(pend) : null),
      estado: () => ({
        ausencias: aus.map(x => ({ p: x.p, d1: x.d1, d2: x.d2 })), solicitud: pend && { p: pend.p, d1: pend.d1, d2: pend.d2 },
        areas: o.areas.map(a => ({
          id: a.id, min: a.min, gente: a.gente,
          dias: Array.from({ length: N }, (_, d) => { const n = presentes(a, d, pend); return { d, presentes: n, nivel: nivel(a, n), marcado: celdas.get(a.id + '|' + d).dataset.n }; }),
        })),
        bajos: cuentaBajos(false).length, bajosConSolicitud: cuentaBajos(true).length,
      }),
    };
    raiz.__ausencia = api;
    return api;
  }

  window.Ausencia = Ausencia;
  $$('[data-ausencia]').forEach(el => Ausencia(el));
})();
