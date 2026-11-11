/* =====================================================================
   Retén · Moxen
   Un cuadrante de guardia que se arma solo y no miente: siete días, tres turnos y ocho puestos numerados. Las reglas se ajustan a
   mano (cuántas personas por turno, las horas de descanso, el máximo por semana, las casillas no disponibles) y «Resolver» llena la
   tabla casilla a casilla con una búsqueda con retroceso de verdad (reten-nucleo.js, que también corre en Node):

   · Se ve cómo prueba y retrocede, en cámara rápida: cada casilla que se prueba lleva un aro amarillo y cada retroceso parpadea; la
     curva de abajo es cuántas casillas hay puestas en cada paso, y sus dientes de sierra son los retrocesos.
   · Marcar una casilla como no disponible (clic, o Intro con el teclado) y pulsar «Reacomodar» no rehace la semana: solo se vuelven
     a decidir las casillas que hacía falta (se ven con borde discontinuo), y lo demás se queda donde estaba.
   · Cada ✓ sale de un verificador aparte, que no usa nada de la búsqueda: cuenta las personas de cada franja, mide el descanso entre
     cada par de turnos de un puesto (también del domingo al lunes, porque el cuadrante se repite) y suma las horas.
   · Si las reglas no caben, la tabla se detiene en el cuadrante más completo que sí cabe, el día y el turno que se quedan cortos se
     marcan en amarillo y el panel dice qué regla lo impide, qué le impide a cada puesto tomar ese turno y qué ajuste lo arregla
     (con un botón que lo aplica y vuelve a resolver).
   · «Exportar CSV» descarga el cuadrante tal cual está en la tabla (con tilde y BOM para que lo abra cualquier hoja de cálculo).

   Montaje (se inicia solo sobre [data-reten]; el HTML de la demo es la plantilla):
     const r = Reten(document.querySelector('[data-reten]'), { cobertura: [2, 2, 1], descanso: 11, maxHoras: 40, marcas: [[2, 6], [7, 1], [6, 5]] });
     r.resuelve();  r.reinicia();  r.exporta();  r.estado();   // estado() → { fase, tabla, verificacion, … }
   Teclado: Intro resuelve o reacomoda, R reinicia, E exporta; en la tabla, las flechas se mueven y Intro o Espacio marcan la casilla.
   Qué cambia qué: los colores y medidas, al principio de reten.css (--rt-marino es la estructura y el turno de noche, --rt-coral lo que
   sale bien, --rt-amarillo lo que se prueba y lo que no cabe). Los pasos de los controles, en PASOS. El tiempo sale de
   requestAnimationFrame y setTimeout (sin Date); lo que se limpia al terminar una animación va con un setTimeout, nunca con
   `onfinish`. Sin dependencias. Los puestos son «Puesto 1» a «Puesto 8»: no hay nombres de personas.
   ===================================================================== */
(function () {
  'use strict';
  const N = window.RetenNucleo;
  if (!N) return;
  const { D, K, DIAS, TURNOS, HORARIO, INICIO } = N;
  const DIA3 = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
  const ICONO = ['manana', 'tarde', 'noche'];
  const PASOS = { descanso: [0, 8, 11, 12, 16, 24], horas: [24, 32, 40, 48, 56] };

  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const quieto = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const lim = (v, a, b) => (v < a ? a : v > b ? b : v);
  const sep = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const ico = (id, cls) => '<svg viewBox="0 0 24 24" aria-hidden="true"' + (cls ? ' class="' + cls + '"' : '') + '><use href="#rt-i-' + id + '"/></svg>';
  const bajas = s => s.charAt(0).toLowerCase() + s.slice(1);
  const plural = (n, uno, otros) => (n === 1 ? uno : otros);
  const suma = a => a.reduce((x, y) => x + y, 0);

  function Reten(raiz, opciones) {
    const o = opciones || {};
    const P = o.puestos || 8;
    // las casillas que ya vienen marcadas (permisos de la semana): [puesto, día], contando desde 0
    const MARCAS = o.marcas || [[2, 6], [7, 1], [6, 5]];
    const nuevoModelo = () => {
      const m = N.crea({ puestos: P, cobertura: o.cobertura || [2, 2, 1], descanso: o.descanso == null ? 11 : o.descanso, maxHoras: o.maxHoras == null ? 40 : o.maxHoras });
      MARCAS.forEach(x => { if (x[0] < P) m.bloq[x[0]][x[1]] = true; });
      return m;
    };
    const E = { exportando: false, m: nuevoModelo(), tabla: null, vista: N.tablaVacia(P), fase: 'vacio', exp: null, ver: null, info: null, cambios: null, rep: null, timers: [], ultimoCsv: '' };

    /* ── referencias ───────────────────────────────────────────────── */
    const celdas = [], filas = [], horasEl = [], cobC = [], cobTot = [], diaEl = [], cobEl = [];
    const btnRes = $('[data-resuelve]', raiz), btnResT = $('[data-resuelve-t]', raiz), btnExp = $('[data-exporta]', raiz), btnExpT = $('[data-exporta-t]', raiz);
    const panel = $('[data-panel]', raiz), vivo = $('[data-vivo]', raiz), det = $('[data-det]', raiz), dial = $('[data-dial]', raiz);
    const reglasEl = {}; $$('[data-regla]', raiz).forEach(li => { reglasEl[li.dataset.regla] = li; });

    const despues = (fn, ms) => { const id = setTimeout(() => { E.timers = E.timers.filter(t => t !== id); fn(); }, ms); E.timers.push(id); return id; };
    const limpiaTimers = () => { E.timers.forEach(clearTimeout); E.timers = []; };
    const anuncia = t => { vivo.textContent = ''; despues(() => { vivo.textContent = t; }, 30); };

    /* ── la tabla, la cobertura y el reloj ─────────────────────────── */
    function construye() {
      const cab = $('[data-cab]', raiz);
      cab.innerHTML = '<span class="rt-etq-v" role="presentation"></span>' +
        DIA3.map((n, d) => '<span class="rt-dia" role="columnheader" data-dia="' + d + '" title="' + DIAS[d] + '"><b>' + n + '</b><i data-falta></i></span>').join('') +
        '<span class="rt-hh" role="columnheader">Horas</span>';
      $$('[data-dia]', cab).forEach(el => { diaEl[+el.dataset.dia] = el; });
      const cuerpo = $('[data-filas]', raiz);
      let h = '';
      for (let p = 0; p < P; p++) {
        h += '<div class="rt-fila" role="row" data-fila="' + p + '"><span class="rt-puesto" role="rowheader">Puesto ' + (p + 1) + '</span>';
        for (let d = 0; d < D; d++) h += '<div class="rt-gc" role="gridcell"><button type="button" class="rt-celda" data-p="' + p + '" data-d="' + d + '" tabindex="' + (p === 0 && d === 0 ? 0 : -1) + '"></button></div>';
        h += '<span class="rt-horas" data-horas="' + p + '"><b>0<span>h</span></b><i></i></span></div>';
      }
      cuerpo.innerHTML = h;
      $$('[data-fila]', cuerpo).forEach(f => { const p = +f.dataset.fila; filas[p] = f; horasEl[p] = $('[data-horas]', f); celdas[p] = $$('.rt-celda', f); });
      // cobertura: un renglón por turno, con su control a la cabeza
      const cob = $('[data-cobertura]', raiz);
      let c = '';
      for (let k = 0; k < K; k++) {
        c += '<div class="rt-cob-f" role="row" data-cob="' + k + '"><div class="rt-cob-cab" role="rowheader">' + ico(ICONO[k]) + '<b>' + TURNOS[k] + '</b>' +
          '<div class="rt-paso" role="group" aria-label="Personas por turno de ' + bajas(TURNOS[k]) + '">' +
          '<button type="button" data-cob-paso="' + k + '" data-dir="-1" aria-label="Una persona menos en ' + bajas(TURNOS[k]) + '">' + ico('menos') + '</button>' +
          '<output data-cob-val="' + k + '">2</output>' +
          '<button type="button" data-cob-paso="' + k + '" data-dir="1" aria-label="Una persona más en ' + bajas(TURNOS[k]) + '">' + ico('mas') + '</button></div></div>';
        for (let d = 0; d < D; d++) c += '<div class="rt-cob-c" role="cell" data-cc="' + k + '-' + d + '"></div>';
        c += '<span class="rt-cob-t" data-cob-t="' + k + '"></span></div>';
      }
      cob.innerHTML = c;
      for (let k = 0; k < K; k++) { cobEl[k] = $('[data-cob="' + k + '"]', cob); cobC[k] = []; for (let d = 0; d < D; d++) cobC[k][d] = $('[data-cc="' + k + '-' + d + '"]', cob); cobTot[k] = $('[data-cob-t="' + k + '"]', cob); }
      construyeDial();
    }
    function arco(cx, cy, r, h0, h1) {
      const a = h => (h / 24) * Math.PI * 2 - Math.PI / 2;
      const x0 = cx + r * Math.cos(a(h0)), y0 = cy + r * Math.sin(a(h0)), x1 = cx + r * Math.cos(a(h1)), y1 = cy + r * Math.sin(a(h1));
      return 'M' + x0.toFixed(2) + ' ' + y0.toFixed(2) + ' A' + r + ' ' + r + ' 0 0 1 ' + x1.toFixed(2) + ' ' + y1.toFixed(2);
    }
    function construyeDial() {
      let s = '<circle cx="75" cy="75" r="52" fill="none" stroke="var(--rt-linea)" stroke-width="15"/>';
      for (let k = 0; k < K; k++) s += '<path class="arco" data-k="' + k + '" d="' + arco(75, 75, 52, INICIO[k] + .25, INICIO[k] + 8 - .25) + '"/>';
      [0, 6, 12, 18].forEach(h => {
        const a = (h / 24) * Math.PI * 2 - Math.PI / 2;
        s += '<line class="marca" x1="' + (75 + 61 * Math.cos(a)).toFixed(1) + '" y1="' + (75 + 61 * Math.sin(a)).toFixed(1) + '" x2="' + (75 + 66 * Math.cos(a)).toFixed(1) + '" y2="' + (75 + 66 * Math.sin(a)).toFixed(1) + '"/>' +
          '<text x="' + (75 + 74 * Math.cos(a)).toFixed(1) + '" y="' + (75 + 74 * Math.sin(a)).toFixed(1) + '">' + h + '</text>';
      });
      s += '<line class="aguja" data-aguja x1="75" y1="75" x2="75" y2="26" style="opacity:0"/>' +
        '<text class="centro" x="75" y="73">24 h</text><text class="centro-2" x="75" y="88">3 turnos</text>';
      dial.innerHTML = s;
    }

    /* ── pintar ────────────────────────────────────────────────────── */
    function etiquetaCelda(p, d) {
      const v = E.vista[p][d], bl = E.m.bloq[p][d];
      return 'Puesto ' + (p + 1) + ', ' + DIAS[d] + ': ' + (v >= 0 ? TURNOS[v] + ' ' + HORARIO[v] : 'libre') + (bl ? ', no disponible' : '') + '. ' + (bl ? 'Intro para quitar la marca.' : 'Intro para marcar como no disponible.');
    }
    const fichaHtml = k => '<span class="rt-ficha" data-k="' + k + '"><span class="nm"><span class="l">' + TURNOS[k].charAt(0) + '</span><span class="r">' + TURNOS[k].slice(1) + '</span></span><small>' + HORARIO[k] + '</small></span>';
    function ponFicha(p, d, v, anim) {
      const c = celdas[p][d];
      const viejo = c.querySelector('.rt-ficha:not(.sale)');
      if (viejo) {
        if (anim && +viejo.dataset.k !== v) {
          const fan = viejo.cloneNode(true); fan.classList.add('sale'); c.appendChild(fan);
          despues(() => fan.remove(), 380);
        }
        viejo.remove();
      }
      if (v >= 0) {
        c.insertAdjacentHTML('beforeend', fichaHtml(v));
        if (anim) c.lastElementChild.classList.add('entra');
      }
    }
    function pintaCeldas(anim, tocadas) {
      for (let p = 0; p < P; p++) for (let d = 0; d < D; d++) {
        const c = celdas[p][d], v = E.vista[p][d], bl = E.m.bloq[p][d];
        if (c._v !== v) { ponFicha(p, d, v, anim && (!tocadas || tocadas.has(p * D + d))); c._v = v; c._et = null; }
        if (c._b !== bl) { if (bl) c.setAttribute('data-no', ''); else c.removeAttribute('data-no'); c._b = bl; c._et = null; }
        const ch = bl && v >= 0;
        if (c._ch !== ch) { if (ch) c.setAttribute('data-choque', ''); else c.removeAttribute('data-choque'); c._ch = ch; }
        if (c._et == null) { c.setAttribute('aria-label', etiquetaCelda(p, d)); c._et = 1; }
      }
    }
    function pintaHoras() {
      const maxT = N.maxTurnos(E.m);
      for (let p = 0; p < P; p++) {
        let n = 0; for (let d = 0; d < D; d++) if (E.vista[p][d] >= 0) n++;
        const h = n * N.DUR, clave = h + '|' + E.m.maxHoras;
        if (horasEl[p]._k === clave) continue;
        horasEl[p]._k = clave;
        horasEl[p].querySelector('b').innerHTML = h + '<span>h</span>';
        horasEl[p].style.setProperty('--w', lim(h / Math.max(8, E.m.maxHoras), 0, 1) * 100 + '%');
        horasEl[p].classList.toggle('tope', n > 0 && n === maxT);
        horasEl[p].classList.toggle('excede', n > maxT);
      }
    }
    function pintaCobertura() {
      const hay = Array.from({ length: D }, () => [0, 0, 0]);
      let hayAlgo = false;
      for (let p = 0; p < P; p++) for (let d = 0; d < D; d++) if (E.vista[p][d] >= 0) { hay[d][E.vista[p][d]]++; hayAlgo = true; }
      const juzga = E.fase === 'resuelto' || E.fase === 'cambiado' || E.fase === 'imposible';
      for (let k = 0; k < K; k++) {
        $('[data-cob-val="' + k + '"]', raiz).textContent = E.m.cobertura[k];
        let tot = 0, nec = 0;
        for (let d = 0; d < D; d++) {
          const n = hay[d][k], need = E.m.nec[d][k], el = cobC[k][d];
          tot += Math.min(n, need); nec += need;
          const clave = n + '/' + need + '/' + (juzga ? 1 : 0);
          if (el._k === clave) continue;
          el._k = clave;
          const pts = Math.max(need, n, 1);
          let dots = ''; for (let i = 0; i < pts; i++) dots += '<u class="' + (i < n ? 'on' : '') + '"></u>';
          el.innerHTML = need === 0 && n === 0 ? '<span>—</span>' : '<i>' + dots + '</i><span>' + n + '/' + need + '</span>';
          el.className = 'rt-cob-c' + (juzga && need > 0 ? (n >= need ? ' ok' : ' mal') : '');
        }
        cobTot[k].textContent = hayAlgo ? tot + '/' + nec : nec + ' turnos';
        const bajar = $('[data-cob-paso="' + k + '"][data-dir="-1"]', raiz), subir = $('[data-cob-paso="' + k + '"][data-dir="1"]', raiz);
        bajar.disabled = E.m.cobertura[k] <= 0; subir.disabled = E.m.cobertura[k] >= 3;
      }
    }
    const lista = (nombre, actual) => { const l = PASOS[nombre].slice(); if (l.indexOf(actual) < 0) l.push(actual); return l.sort((a, b) => a - b); };
    function pintaReglas(retraso) {
      const m = E.m, maxT = N.maxTurnos(m), marcas = suma(m.bloq.map(f => f.filter(Boolean).length));
      $('[data-txt-cobertura]', raiz).textContent = m.cobertura.join(' · ') + ' por turno';
      $('[data-txt-descanso]', raiz).textContent = m.descanso + ' h como mínimo';
      $('[data-val-descanso]', raiz).textContent = m.descanso + ' h';
      $('[data-txt-horas]', raiz).textContent = maxT + ' ' + plural(maxT, 'turno', 'turnos') + ' de ' + N.DUR + ' h';
      $('[data-val-horas]', raiz).textContent = m.maxHoras + ' h';
      $('[data-txt-disp]', raiz).textContent = marcas ? marcas + ' ' + plural(marcas, 'casilla marcada', 'casillas marcadas') : 'ninguna casilla marcada';
      $('[data-nota-disp]', raiz).textContent = marcas ? 'clic las quita' : 'clic en la tabla';
      ['descanso', 'horas'].forEach(r => {
        const l = lista(r, r === 'descanso' ? m.descanso : m.maxHoras), i = l.indexOf(r === 'descanso' ? m.descanso : m.maxHoras);
        $('[data-paso="' + r + '"][data-dir="-1"]', raiz).disabled = i <= 0;
        $('[data-paso="' + r + '"][data-dir="1"]', raiz).disabled = i >= l.length - 1;
      });
      // los ✓ salen del verificador, no de la búsqueda
      const v = E.ver, juzga = v && E.fase !== 'buscando';
      const estado = {
        cobertura: juzga ? (v.reglas.cobertura.ok ? 'ok' : 'mal') : '',
        descanso: juzga ? (v.reglas.descanso.ok ? 'ok' : 'mal') : '',
        horas: juzga ? (v.reglas.horas.ok ? 'ok' : 'mal') : '',
        unico: juzga ? 'ok' : '',
        disponibilidad: juzga ? (v.reglas.disponibilidad.ok ? 'ok' : 'mal') : ''
      };
      const orden = ['cobertura', 'descanso', 'horas', 'unico', 'disponibilidad'];
      orden.forEach((r, i) => {
        const el = $('[data-estado]', reglasEl[r]);
        const poner = () => { if (el.dataset.e !== estado[r]) { el.dataset.e = estado[r]; if (estado[r]) { el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); } } };
        if (retraso && estado[r] === 'ok' && !quieto()) { el.dataset.e = ''; despues(poner, 160 + i * 130); } else poner();
        reglasEl[r].classList.toggle('culpa', !!(E.exp && E.fase === 'imposible' && E.exp.culpables && E.exp.culpables.indexOf(r) >= 0));
      });
      const n = juzga ? orden.filter(r => estado[r] === 'ok').length : 0;
      $('[data-reglas-n]', raiz).textContent = juzga ? n + ' de 5 se cumplen' : '5 reglas';
    }
    function pintaBoton() {
      const f = E.fase;
      const txt = f === 'buscando' ? 'Buscando…' : f === 'resuelto' ? 'Volver a resolver' : (f === 'cambiado' || f === 'imposible') ? 'Reacomodar' : 'Resolver';
      btnResT.textContent = txt;
      btnRes.dataset.modo = (f === 'cambiado' || f === 'imposible') ? 'reacomodar' : 'resolver';
      btnRes.disabled = f === 'buscando';
      btnExp.disabled = !(f === 'resuelto' && E.ver && E.ver.ok);
      btnExpT.textContent = E.exportando ? 'Descargado' : 'Exportar CSV';
      btnExp.querySelector('use').setAttribute('href', E.exportando ? '#rt-i-tilde' : '#rt-i-csv');
      raiz.dataset.fase = f;
    }
    function pintaDias() {
      const falta = {};
      if (E.exp && E.fase === 'imposible') E.exp.faltan.forEach(x => { falta[x.d] = (falta[x.d] || 0) + x.n; });
      for (let d = 0; d < D; d++) {
        const n = falta[d] || 0;
        diaEl[d].classList.toggle('falta', n > 0);
        $('[data-falta]', diaEl[d]).innerHTML = n ? '<span class="d">falta </span>' + n : '';
      }
    }
    function pinta(anim, tocadas, retraso) {
      pintaCeldas(anim, tocadas); pintaHoras(); pintaCobertura(); pintaReglas(retraso); pintaBoton(); pintaDias();
    }
    function recalcula() { E.ver = E.tabla ? N.verifica(E.m, E.tabla) : null; }

    /* ── el panel de abajo ─────────────────────────────────────────── */
    function ponPanel(html) { panel.innerHTML = '<div class="rt-p">' + html + '</div>'; }
    function panelVacio() {
      ponPanel('<div class="rt-p-fila"><b>Sin cuadrante todavía</b><span class="rt-etiq">Pulsa Resolver o Intro</span></div>' +
        '<ol class="rt-pasos">' +
        '<li><i>1</i><span>Toma la franja con menos candidatos para las personas que le faltan.</span></li>' +
        '<li><i>2</i><span>Prueba un puesto y quita, a sus días vecinos, los turnos que dejarían menos descanso que el mínimo.</span></li>' +
        '<li><i>3</i><span>Si una franja se queda sin gente, retrocede y prueba otro. Si no hay camino, te dice qué regla lo impide.</span></li>' +
        '</ol><p class="rt-nota">Haz clic en una casilla para marcarla como no disponible.</p>');
    }
    function panelBusca(titulo, total) {
      ponPanel('<div class="rt-p-fila"><b>' + titulo + '</b><span class="rt-etiq">' + ico('resolver') + 'en cámara rápida</span></div>' +
        '<svg class="rt-traza" viewBox="0 0 560 92" preserveAspectRatio="none" aria-hidden="true"><g class="rejilla-g"></g>' +
        '<line class="rejilla" x1="0" y1="86" x2="560" y2="86"/><line class="meta" x1="0" y1="' + yTraza(total, total) + '" x2="560" y2="' + yTraza(total, total) + '"/>' +
        '<text x="2" y="' + (yTraza(total, total) - 4) + '">' + total + ' turnos</text><path class="area" data-t-area d=""/><path class="linea" data-t-linea d=""/><circle class="punto" data-t-punto r="4" cx="0" cy="86"/></svg>' +
        '<div class="rt-cuentas"><div><em data-c-llenas>0</em><span>casillas puestas</span></div><div><em data-c-pone>0</em><span>intentos</span></div><div><em data-c-quita>0</em><span>retrocesos</span></div></div>' +
        '<p class="rt-paso-t" data-paso-t>Elige la franja con menos candidatos…</p>');
    }
    const yTraza = (v, total) => (86 - (v / (total + 2)) * 76).toFixed(1);
    function panelOk(extra) {
      const v = E.ver, m = E.m;
      const turnos = suma(E.tabla.map(f => f.filter(x => x >= 0).length));
      const hmin = Math.min.apply(null, v.horas), hmax = Math.max.apply(null, v.horas);
      const marcas = suma(m.bloq.map(f => f.filter(Boolean).length));
      const it = [
        '<b>' + turnos + ' turnos</b> puestos: cada franja llega a su mínimo (' + m.cobertura.join(' · ') + ').',
        v.huecoMin == null ? 'Nadie repite turno en la semana.' : 'El descanso más corto es de <b>' + v.huecoMin + ' h</b> (la regla pide ' + m.descanso + ' h), contando domingo y lunes.',
        'De <b>' + hmin + ' a ' + hmax + ' h</b> por puesto, con el máximo en ' + m.maxHoras + ' h.',
        'Un turno por día y ' + (marcas ? '<b>' + marcas + '</b> ' + plural(marcas, 'casilla no disponible respetada', 'casillas no disponibles respetadas') : 'ninguna casilla marcada') + '.'
      ];
      const info = E.info || { intentos: 0, retro: 0 };
      ponPanel('<div class="rt-p-fila"><b>' + (extra ? 'Reacomodado: solo lo necesario' : 'Cuadrante verificado') + '</b><span class="rt-etiq rt-etiq-coral">' + ico('tilde') + 'cumple las 5 reglas</span></div>' +
        (extra || '') +
        '<ul class="rt-verif">' + it.map((t, i) => '<li style="--i:' + i + '">' + ico('tilde') + '<span>' + t + '</span></li>').join('') + '</ul>' +
        '<div class="rt-pie"><span>' + (info.reacomodo ? 'Se volvieron a decidir ' + info.sueltas + ' de ' + (P * D) + ' casillas · ' + sep(info.intentos) + ' intentos' : sep(info.intentos) + ' intentos · ' + sep(info.retro) + ' retrocesos') + ' · verificado aparte de la búsqueda</span><span>E exporta el CSV</span></div>');
    }
    function panelCambiado() {
      const v = E.ver, f = [];
      v.reglas.disponibilidad.fallos.forEach(x => f.push('<b>Puesto ' + (x.p + 1) + '</b> trabaja el ' + bajas(DIAS[x.d]) + ' y está marcado como no disponible'));
      v.reglas.cobertura.fallos.slice(0, 3).forEach(x => f.push('<b>' + DIAS[x.d] + ' · ' + bajas(TURNOS[x.k]) + '</b>: ' + x.hay + ' de ' + x.pide + ' personas'));
      v.reglas.descanso.fallos.slice(0, 2).forEach(x => f.push('<b>Puesto ' + (x.p + 1) + '</b> descansa ' + x.hueco + ' h entre ' + bajas(DIAS[x.d1]) + ' y ' + bajas(DIAS[x.d2])));
      v.reglas.horas.fallos.slice(0, 2).forEach(x => f.push('<b>Puesto ' + (x.p + 1) + '</b> hace ' + x.horas + ' h (máximo ' + E.m.maxHoras + ' h)'));
      ponPanel('<div class="rt-p-fila"><b>El cuadrante ya no cumple</b><span class="rt-etiq rt-etiq-amarilla">pulsa Reacomodar</span></div>' +
        '<ul class="rt-verif" style="grid-template-columns:1fr">' + f.map((t, i) => '<li style="--i:' + i + '">' + ico('cruz', 'mal') + '<span>' + t + '</span></li>').join('') + '</ul>' +
        '<p class="rt-nota">Reacomodar no rehace la semana: parte de las casillas que dejan de cumplir y amplía el entorno solo si hace falta.</p>');
    }
    function causas(exp) {
      const m = E.m, marcas = suma(m.bloq.map(f => f.filter(Boolean).length)), c = [];
      c.push('Cobertura · ' + m.cobertura.join(' · '));
      (exp.culpables || []).forEach(r => {
        if (r === 'descanso') c.push('Descanso · ' + m.descanso + ' h');
        if (r === 'horas') c.push('Máximo · ' + m.maxHoras + ' h');
        if (r === 'disponibilidad') c.push(marcas + ' ' + plural(marcas, 'casilla marcada', 'casillas marcadas'));
      });
      return c;
    }
    function titularImposible(exp) {
      const m = E.m, g = exp.gruesa, tot = suma(exp.faltan.map(f => f.n));
      if (exp.diaLleno >= 0) return { t: DIAS[exp.diaLleno] + ': piden ' + g.porDia[exp.diaLleno] + ' personas y hay ' + P + ' puestos', lead: 'Cada puesto hace un solo turno al día, así que los tres turnos de ese día no pueden sumar más que los puestos.', tipo: 'dia' };
      if (g.pide > g.oferta) {
        const f = g.pide - g.oferta, marcas = suma(m.bloq.map(x => x.filter(Boolean).length));
        const base = P * g.maxT;
        return { t: (tot === f ? 'Faltan ' : 'Faltan al menos ') + f + ' ' + plural(f, 'turno', 'turnos') + ': la semana pide ' + g.pide + ' y los puestos dan ' + g.oferta,
          lead: 'Con <b>' + m.maxHoras + ' h</b> como máximo, cada puesto hace ' + g.maxT + ' turnos de ' + N.DUR + ' h: ' + P + ' × ' + g.maxT + ' = <b>' + base + '</b>' + (g.oferta < base ? ', y las casillas marcadas restan ' + (base - g.oferta) : '') + '. La cobertura pide <b>' + g.pide + '</b>. No es un día ni un descanso: son las horas.', tipo: 'cuenta' };
      }
      if (!exp.faltan.length) return { t: 'No hay cuadrante con estas reglas', lead: 'La búsqueda no encontró ni uno parcial.', tipo: 'nada' };
      const f0 = exp.faltan[0], partes = [];
      (exp.culpables || []).forEach(r => {
        if (r === 'descanso') partes.push('romper el descanso de ' + m.descanso + ' h');
        if (r === 'horas') partes.push('pasar de ' + m.maxHoras + ' h');
        if (r === 'disponibilidad') { const n = suma(m.bloq.map(x => x.filter(Boolean).length)); partes.push('usar ' + (n === 1 ? 'la casilla marcada' : 'las ' + n + ' casillas marcadas')); }
      });
      const sin = partes.length ? ' sin ' + partes[0] + partes.slice(1).map(x => ' ni ' + x).join('') : '';
      const mas = tot - f0.n;
      return { t: DIAS[f0.d] + ' · ' + bajas(TURNOS[f0.k]) + ': falta ' + f0.n + ' ' + plural(f0.n, 'persona', 'personas') + sin + (mas > 0 ? ' (y ' + mas + ' más)' : ''), lead: '', tipo: 'franja' };
    }
    function panelImposible(exp) {
      const T = titularImposible(exp), cs = causas(exp);
      let izq = '';
      if (T.tipo === 'franja' && exp.motivos) {
        const f0 = exp.faltan[0];
        izq = '<small>Qué impide a cada puesto tomar ' + bajas(DIAS[f0.d]) + ' · ' + bajas(TURNOS[f0.k]) + '</small><ul class="rt-motivos">' +
          exp.motivos.map(x => '<li class="' + (x.clave === 'libre' ? 'libre' : x.clave === 'otro-turno' && /este turno/.test(x.motivo) ? 'dentro' : '') + '"><b>Puesto ' + (x.p + 1) + '</b><span>' + x.motivo + '</span></li>').join('') + '</ul>';
      } else {
        izq = '<small>La cuenta</small><p class="rt-explica">' + T.lead + '</p>';
      }
      if (T.tipo === 'franja' && exp.faltan.length > 1) izq += '<p class="rt-explica" style="margin-top:6px">Sin cubrir en lo más completo que cabe: ' + exp.faltan.map(x => '<b>' + DIA3[x.d] + ' · ' + bajas(TURNOS[x.k]) + '</b>' + (x.n > 1 ? ' (×' + x.n + ')' : '')).join(', ') + '.</p>';
      let der = '<small>Lo que sí cabe</small>';
      if (exp.alivios.length) {
        der += '<div class="rt-alivios">' + exp.alivios.map((a, i) => '<button type="button" data-alivio="' + i + '"><span>' + textoAlivio(a) + '</span><i>' + ico('flecha') + 'aplicar</i></button>').join('') + '</div>';
      } else der += '<p class="rt-explica">Ningún ajuste cercano lo arregla: hay que sumar puestos o pedir menos gente.</p>';
      ponPanel('<div class="rt-imp-cab"><span class="rt-sello">' + ico('cruz') + '</span><div><small>Imposible con estas reglas · ' + sep(exp.prueba.nodos) + ' ' + plural(exp.prueba.nodos, 'combinación revisada', 'combinaciones revisadas') + '</small><h3>' + T.t + '</h3></div></div>' +
        '<div class="rt-causas">' + cs.map(c => '<span>' + c + '</span>').join('') + '</div>' +
        '<div class="rt-imp-cuerpo"><div>' + izq + '</div><div>' + der + '</div></div>');
    }
    function textoAlivio(a) {
      if (a.regla === 'descanso') return 'Descanso de <b>' + a.valor + ' h</b>';
      if (a.regla === 'horas') return 'Máximo de <b>' + a.valor + ' h</b> por semana';
      if (a.regla === 'disponibilidad') return 'Quitar la marca de <b>Puesto ' + (a.p + 1) + '</b> el ' + bajas(DIAS[a.d]);
      return TURNOS[a.k] + ': <b>' + a.valor + '</b> ' + plural(a.valor, 'persona', 'personas') + ' por turno';
    }

    /* ── la reproducción de la búsqueda, en cámara rápida ──────────── */
    function cancelaRep() { if (E.rep) { E.rep.activo = false; cancelAnimationFrame(E.rep.raf); E.rep = null; } }
    function reproduce(traza, titulo, fin, tope) {
      cancelaRep();
      const n = traza.length / 4, total = suma(E.m.nec.map(f => suma(f)));
      const dur = quieto() || n === 0 ? 0 : lim(500 + n * 12, 1000, tope || 2400);
      const rep = { activo: true, raf: 0 };
      E.rep = rep;
      E.fase = 'buscando'; E.vista = N.tablaVacia(P); E.ver = null; E.exp = E.exp;
      pinta(false);
      panelBusca(titulo, total);
      const elArea = $('[data-t-area]', panel), elLinea = $('[data-t-linea]', panel), elPunto = $('[data-t-punto]', panel), cL = $('[data-c-llenas]', panel), cP = $('[data-c-pone]', panel), cQ = $('[data-c-quita]', panel), pasoT = $('[data-paso-t]', panel);
      const prof = [0]; let i = 0, t0 = null, llenas = 0, pones = 0, quitas = 0, probando = [];
      function aplica(hasta) {
        const tocadas = new Set(); let ult = null, ultQuita = null;
        for (; i < hasta; i++) {
          const tipo = traza[4 * i], p = traza[4 * i + 1], d = traza[4 * i + 2], k = traza[4 * i + 3];
          if (tipo === 0) { E.vista[p][d] = k; llenas++; pones++; ult = { p, d, k }; } else { E.vista[p][d] = -1; llenas--; quitas++; ultQuita = { p, d, k }; }
          tocadas.add(p * D + d); prof.push(llenas);
        }
        probando.forEach(c => c.classList.remove('probando')); probando = [];
        pintaCeldas(true, tocadas.size <= 16 ? tocadas : new Set());
        pintaHoras(); pintaCobertura();
        if (ult) { const c = celdas[ult.p][ult.d]; if (E.vista[ult.p][ult.d] >= 0) { c.classList.add('probando'); probando.push(c); } pasoT.innerHTML = '<b>' + DIAS[ult.d] + ' · ' + bajas(TURNOS[ult.k]) + '</b>: prueba el Puesto ' + (ult.p + 1); }
        if (ultQuita && tocadas.size <= 16) {
          const c = celdas[ultQuita.p][ultQuita.d]; c.classList.remove('retro'); void c.offsetWidth; c.classList.add('retro'); despues(() => c.classList.remove('retro'), 540);
          pasoT.innerHTML = '<b>Retrocede</b>: el Puesto ' + (ultQuita.p + 1) + ' deja ' + bajas(DIAS[ultQuita.d]) + ' · ' + bajas(TURNOS[ultQuita.k]);
        }
        cL.textContent = llenas; cP.textContent = sep(pones); cQ.textContent = sep(quitas);
        dibujaTraza(prof, Math.max(n, 1), total, elArea, elLinea, elPunto);
      }
      function termina() {
        rep.activo = false; E.rep = null;
        probando.forEach(c => c.classList.remove('probando'));
        fin({ pones, quitas });
      }
      if (!dur) { aplica(n); termina(); return; }
      function cuadro(ts) {
        if (!rep.activo) return;
        if (t0 === null) t0 = ts;
        const u = lim((ts - t0) / dur, 0, 1);
        aplica(Math.round(n * u));
        if (u < 1) rep.raf = requestAnimationFrame(cuadro); else termina();
      }
      rep.raf = requestAnimationFrame(cuadro);
    }
    function dibujaTraza(prof, n, total, elArea, elLinea, elPunto) {
      const W = 560, paso = Math.max(1, Math.ceil(prof.length / 260));
      let d = '', ult = [0, 86];
      for (let j = 0; j < prof.length; j += paso) { ult = [(j / n) * W, +yTraza(prof[j], total)]; d += (j ? 'L' : 'M') + ult[0].toFixed(1) + ' ' + ult[1]; }
      const j = prof.length - 1; ult = [(j / n) * W, +yTraza(prof[j], total)]; d += 'L' + ult[0].toFixed(1) + ' ' + ult[1];
      elLinea.setAttribute('d', d); elArea.setAttribute('d', d + 'L' + ult[0].toFixed(1) + ' 86L0 86Z');
      elPunto.setAttribute('cx', ult[0].toFixed(1)); elPunto.setAttribute('cy', ult[1]);
    }

    /* ── acciones ──────────────────────────────────────────────────── */
    /* los restos visuales de la acción anterior (el borde de lo que cambió, los fantasmas de las fichas que salieron) */
    function quitaMarcas() {
      $$('.rt-celda', raiz).forEach(c => c.classList.remove('probando', 'retro', 'suelta', 'cambio'));
      $$('.rt-ficha.sale', raiz).forEach(f => f.remove());
    }
    function resuelve() {
      if (E.fase === 'buscando') return;
      quitaMarcas();
      E.exp = null;
      if (!E.tabla || E.fase === 'resuelto') completo(); else repara();
    }
    function completo() {
      const r = N.busca(E.m);
      if (!r.ok) { imposible(); return; }
      E.tabla = null;
      reproduce(r.traza, 'Buscando el cuadrante', c => {
        E.tabla = N.copiaTabla(r.tabla); E.vista = N.copiaTabla(r.tabla); E.fase = 'resuelto'; E.info = { intentos: c.pones, retro: c.quitas };
        recalcula();
        if (!E.ver.ok) E.fase = 'cambiado';
        pinta(false, null, true);
        if (E.fase === 'resuelto') { panelOk(); btnExp.classList.remove('listo'); void btnExp.offsetWidth; btnExp.classList.add('listo'); despues(() => btnExp.classList.remove('listo'), 1000); anuncia('Cuadrante resuelto: ' + suma(E.tabla.map(f => f.filter(x => x >= 0).length)) + ' turnos y las cinco reglas se cumplen.'); }
        else panelCambiado();
      });
    }
    function repara() {
      const rr = N.reacomoda(E.m, E.tabla);
      if (!rr.ok) { imposible(); return; }
      if (rr.nivel < 0) { E.fase = 'resuelto'; recalcula(); pinta(false); panelOk(); return; }
      E.fase = 'buscando'; pintaBoton();
      ponPanel('<div class="rt-p-fila"><b>Reacomodando solo lo necesario</b><span class="rt-etiq">' + ico('resolver') + 'entorno de ' + (rr.nivel === 3 ? 'toda la semana' : rr.nivel === 0 ? 'los días afectados' : 'los días de al lado') + '</span></div>' +
        '<p class="rt-explica">Se parte de las casillas que dejan de cumplir y se amplía el entorno solo si hace falta. Las demás no se tocan.</p>');
      // 1. las casillas que se vuelven a decidir
      const marcadas = [];
      for (let p = 0; p < P; p++) for (let d = 0; d < D; d++) if (rr.sueltas[p][d]) { celdas[p][d].classList.add('suelta'); marcadas.push(celdas[p][d]); }
      despues(() => {
        marcadas.forEach(c => c.classList.remove('suelta'));
        // 2. solo cambian las que cambian
        const tocadas = new Set(rr.cambios.map(c => c.p * D + c.d));
        E.tabla = N.copiaTabla(rr.tabla); E.vista = N.copiaTabla(rr.tabla); E.fase = 'resuelto';
        E.info = { reacomodo: true, sueltas: suma(rr.sueltas.map(f => f.filter(Boolean).length)), intentos: rr.nodos, retro: rr.retro };
        recalcula();
        pinta(true, tocadas, true);
        rr.cambios.forEach(c => { const el = celdas[c.p][c.d]; el.classList.add('cambio'); despues(() => el.classList.remove('cambio'), 1700); });
        const lis = rr.cambios.slice(0, 8).map(c => '<li><b>Puesto ' + (c.p + 1) + '</b> · ' + DIA3[c.d] + ' <s>' + (c.antes < 0 ? 'libre' : bajas(TURNOS[c.antes])) + '</s>' + ico('flecha') + '<b>' + (c.ahora < 0 ? 'libre' : bajas(TURNOS[c.ahora])) + '</b></li>').join('');
        panelOk('<ul class="rt-cambios">' + lis + '</ul>');
        anuncia('Reacomodado: cambiaron ' + rr.cambios.length + ' ' + plural(rr.cambios.length, 'casilla', 'casillas') + ' y las cinco reglas se cumplen.');
      }, quieto() ? 0 : 520);
    }
    function imposible() {
      const exp = N.explica(E.m);
      E.exp = exp;
      const fin = c => {
        E.tabla = exp.mejor ? N.copiaTabla(exp.mejor) : null; E.vista = exp.mejor ? N.copiaTabla(exp.mejor) : N.tablaVacia(P);
        E.fase = 'imposible'; E.info = c; recalcula();
        pinta(false); panelImposible(exp);
        anuncia('No hay cuadrante con estas reglas. ' + titularImposible(exp).t + '.');
      };
      if (exp.mejor) reproduce(exp.traza, 'Probando lo más completo que cabe', fin, 1100);
      else { E.fase = 'imposible'; fin({}); }
    }
    function aplicaAlivio(i) {
      const a = E.exp && E.exp.alivios[i]; if (!a) return;
      E.exp = null;
      if (a.regla === 'descanso') E.m.descanso = a.valor;
      else if (a.regla === 'horas') E.m.maxHoras = a.valor;
      else if (a.regla === 'disponibilidad') E.m.bloq[a.p][a.d] = false;
      else { for (let d = 0; d < D; d++) E.m.nec[d][a.k] = Math.min(E.m.nec[d][a.k], a.valor); E.m.cobertura[a.k] = a.valor; }
      recalcula(); E.fase = E.tabla ? 'cambiado' : 'vacio';
      pinta(false);
      resuelve();
    }
    function tras(cambio) {
      // algo de las reglas cambió: la explicación de antes ya no vale y el cuadrante, si lo hay, se vuelve a juzgar
      if (E.fase === 'buscando') return;
      cambio();
      E.exp = null;
      if (E.tabla) { recalcula(); E.fase = E.ver.ok ? 'resuelto' : 'cambiado'; } else E.fase = 'vacio';
      pinta(false);
      if (E.fase === 'cambiado') panelCambiado(); else if (E.fase === 'resuelto') panelOk(); else panelVacio();
    }
    function cambiaPaso(regla, dir) {
      tras(() => {
        const l = lista(regla, regla === 'descanso' ? E.m.descanso : E.m.maxHoras), i = l.indexOf(regla === 'descanso' ? E.m.descanso : E.m.maxHoras);
        const v = l[lim(i + dir, 0, l.length - 1)];
        if (regla === 'descanso') E.m.descanso = v; else E.m.maxHoras = v;
      });
    }
    function cambiaCobertura(k, dir) {
      tras(() => {
        const v = lim(E.m.cobertura[k] + dir, 0, 3);
        E.m.cobertura[k] = v;
        for (let d = 0; d < D; d++) E.m.nec[d][k] = v;
      });
    }
    function marca(p, d) { tras(() => { E.m.bloq[p][d] = !E.m.bloq[p][d]; }); }
    function reinicia(sinEntrada) {
      cancelaRep(); limpiaTimers();
      E.m = nuevoModelo(); E.tabla = null; E.vista = N.tablaVacia(P); E.fase = 'vacio'; E.exp = null; E.ver = null; E.info = null;
      quitaMarcas();
      pinta(false); panelVacio();
      det.innerHTML = 'Pasa por una casilla para ver su descanso.';
      if (!sinEntrada) entrada();
      anuncia('Cuadrante reiniciado.');
    }
    function entrada() {
      if (quieto()) return;
      $$('.rt-fila, .rt-cob-f, .rt-tarjeta', raiz).forEach((el, i) => el.style.setProperty('--i', i % 14));
      raiz.classList.remove('entra'); void raiz.offsetWidth; raiz.classList.add('entra');
      despues(() => raiz.classList.remove('entra'), 1500);
    }
    function exporta() {
      if (!(E.fase === 'resuelto' && E.ver && E.ver.ok)) return '';
      const txt = N.csv(E.m, E.tabla); E.ultimoCsv = txt;
      try {
        const url = URL.createObjectURL(new Blob([txt], { type: 'text/csv;charset=utf-8' }));
        const a = document.createElement('a'); a.href = url; a.download = 'cuadrante-reten.csv'; document.body.appendChild(a); a.click(); a.remove();
        despues(() => URL.revokeObjectURL(url), 2000);
      } catch (e) { /* sin descargas (vista previa): el texto queda en estado().csv */ }
      E.exportando = true; pintaBoton();
      btnExp.classList.remove('listo'); void btnExp.offsetWidth; btnExp.classList.add('listo');
      clearTimeout(E.tExp);
      E.tExp = setTimeout(() => { E.exportando = false; btnExp.classList.remove('listo'); pintaBoton(); }, 1900);   // fuera de `despues`: reiniciar no debe dejar el rótulo a medias
      anuncia('Descargado cuadrante-reten.csv con ' + P + ' puestos.');
      return txt;
    }
    function caso(nombre) {
      if (E.fase === 'buscando') return;
      cancelaRep(); limpiaTimers();
      E.m = nuevoModelo(); E.tabla = null; E.vista = N.tablaVacia(P); E.exp = null; E.ver = null; E.fase = 'vacio';
      if (nombre === 'jueves') for (let p = 0; p < 4; p++) E.m.bloq[p][3] = true;
      if (nombre === 'descanso') { E.m.cobertura = [2, 2, 2]; E.m.nec = E.m.nec.map(() => [2, 2, 2]); E.m.maxHoras = 48; E.m.descanso = 24; }
      if (nombre === 'noche') { E.m.cobertura = [2, 2, 2]; E.m.nec = E.m.nec.map(() => [2, 2, 2]); }
      pinta(false); resuelve();
    }

    /* ── detalle al pasar por una casilla ──────────────────────────── */
    function detalle(p, d) {
      const v = E.vista[p][d], dp = (d + D - 1) % D, dn = (d + 1) % D, t = E.vista[p];
      const cab = '<b>Puesto ' + (p + 1) + ' · ' + DIAS[d] + '</b> ';
      dial.removeAttribute('data-k'); $$('.rt-leyenda li', raiz).forEach(li => li.classList.remove('on'));
      const aguja = $('[data-aguja]', dial); aguja.style.opacity = 0;
      if (E.m.bloq[p][d]) return cab + 'está marcada como no disponible.';
      if (v < 0) return cab + 'libre. Un clic la marca como no disponible.';
      dial.setAttribute('data-k', v); $('.rt-leyenda li[data-k="' + v + '"]', raiz).classList.add('on');
      aguja.style.opacity = 1; aguja.style.transform = 'rotate(' + (INICIO[v] / 24 * 360) + 'deg)';
      const antes = t[dp] >= 0 ? N.hueco(t[dp], v) + ' h' : 'día libre', desp = t[dn] >= 0 ? N.hueco(v, t[dn]) + ' h' : 'día libre';
      return cab + TURNOS[v] + ' ' + HORARIO[v] + '. Descanso antes: <b>' + antes + '</b>; después: <b>' + desp + '</b>.';
    }
    function fuera() { det.innerHTML = 'Pasa por una casilla para ver su descanso.'; dial.removeAttribute('data-k'); $$('.rt-leyenda li', raiz).forEach(li => li.classList.remove('on')); $('[data-aguja]', dial).style.opacity = 0; $$('.rt-fila.hover', raiz).forEach(f => f.classList.remove('hover')); }

    /* ── eventos ───────────────────────────────────────────────────── */
    btnRes.addEventListener('click', resuelve);
    btnExp.addEventListener('click', exporta);
    $('[data-reinicia]', raiz).addEventListener('click', () => reinicia());
    raiz.addEventListener('click', e => {
      const t = e.target.closest('button'); if (!t) return;
      if (t.dataset.paso) cambiaPaso(t.dataset.paso, +t.dataset.dir);
      else if (t.dataset.cobPaso != null) cambiaCobertura(+t.dataset.cobPaso, +t.dataset.dir);
      else if (t.dataset.caso) caso(t.dataset.caso);
      else if (t.dataset.alivio != null) aplicaAlivio(+t.dataset.alivio);
      else if (t.classList.contains('rt-celda')) { if (E.fase !== 'buscando') marca(+t.dataset.p, +t.dataset.d); }
    });
    const grid = $('[data-grid]', raiz);
    grid.addEventListener('pointerover', e => { const c = e.target.closest('.rt-celda'); if (!c) return; const p = +c.dataset.p, d = +c.dataset.d; det.innerHTML = detalle(p, d); $$('.rt-fila.hover', raiz).forEach(f => f.classList.remove('hover')); filas[p].classList.add('hover'); });
    grid.addEventListener('pointerleave', fuera);
    grid.addEventListener('focusin', e => { const c = e.target.closest('.rt-celda'); if (!c) return; $$('.rt-celda[tabindex="0"]', grid).forEach(x => { x.tabIndex = -1; }); c.tabIndex = 0; det.innerHTML = detalle(+c.dataset.p, +c.dataset.d); });
    grid.addEventListener('focusout', fuera);
    grid.addEventListener('keydown', e => {
      const c = e.target.closest('.rt-celda'); if (!c) return;
      let p = +c.dataset.p, d = +c.dataset.d;
      if (e.key === 'ArrowRight') d = Math.min(D - 1, d + 1); else if (e.key === 'ArrowLeft') d = Math.max(0, d - 1);
      else if (e.key === 'ArrowDown') p = Math.min(P - 1, p + 1); else if (e.key === 'ArrowUp') p = Math.max(0, p - 1);
      else if (e.key === 'Home') d = 0; else if (e.key === 'End') d = D - 1;
      else return;
      e.preventDefault(); celdas[p][d].focus();
    });
    document.addEventListener('keydown', e => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const enCampo = /^(input|textarea|select)$/i.test(e.target.tagName);
      if (enCampo) return;
      if (e.key === 'r' || e.key === 'R') { reinicia(); }
      else if (e.key === 'e' || e.key === 'E') { exporta(); }
      else if (e.key === 'Enter' && !e.target.closest('button')) { e.preventDefault(); resuelve(); }
    });

    /* ── arranque ──────────────────────────────────────────────────── */
    construye();
    $('[data-sub]', raiz).textContent = P + ' puestos, ' + D + ' días, ' + K + ' turnos';
    pinta(false); panelVacio(); entrada();

    const api = {
      resuelve, reinicia, exporta, caso,
      estado() { return { fase: E.fase, tabla: E.tabla && N.copiaTabla(E.tabla), vista: N.copiaTabla(E.vista), modelo: E.m, verificacion: E.ver, explicacion: E.exp, csv: E.ultimoCsv }; },
      modelo: () => E.m,
      marca,
      nucleo: N
    };
    raiz.__reten = api;
    return api;
  }

  window.Reten = Reten;
  $$('[data-reten]').forEach(el => { if (!el.__reten) Reten(el); });
})();
