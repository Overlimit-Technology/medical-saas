/* =====================================================================
   Pastillero · Moxen
   El seguimiento de dosis y rutinas diarias de una app de salud o de
   bienestar: las tomas de hoy con su hora, un botón para marcar cada una,
   la adherencia de la semana y los avisos diarios en un archivo .ics.

   · La hora es simulada: un círculo sobre la línea del día (06:00 a 24:00)
     se arrastra, se mueve con las flechas o corre solo con ▶. Cada toma
     lee esa hora y decide su estado:
       pendiente   falta más de 30 min para su hora
       toca ahora  faltan 30 min o menos (o es justo su hora)
       atrasada    ya pasó su hora y no está marcada
       tomada      marcada (guarda la hora simulada en que se marcó)
       saltada     marcada como «Saltar»
     Atrasar el reloj deshace las marcas hechas «en el futuro», así que la
     pantalla nunca muestra una toma tomada a una hora que aún no llegó.
   · La adherencia es tomadas ÷ (tomadas + saltadas + atrasadas) de todos
     los días hasta hoy. Las tomas que aún no tocan no cuentan. Es la
     misma cuenta que se ve en el anillo, en las fichas y en data-pct.
   · El mapa de la semana es editable: tocar una celda de un día pasado la
     cambia entre tomada, saltada y atrasada, y la adherencia se recalcula.
   · «Descargar .ics» arma un evento diario (RRULE:FREQ=DAILY) por cada
     toma con aviso y le pone una alarma (VALARM) a la hora o 10 min antes.
   · Teclado: Tab llega a cada botón; Intro o Espacio marcan; en la línea
     del día, ←/→ mueven 5 min, RePág/AvPág una hora, Inicio/Fin los
     extremos; en el mapa, las flechas recorren las celdas. Movimiento
     reducido: nada se anima, todo cambia de golpe y la información queda.

   · La hora de cada toma se cambia de 15 en 15 min (− y + al pasar por la
     fila, ↑ ↓ en la hora, RePág y AvPág de hora en hora). No puede cruzar a
     la toma de al lado. El estado, el aviso y el .ics se rehacen con la
     hora nueva.

   Montaje (se inicia solo sobre [data-pastillero]; index.html es la plantilla):
     const p = Pastillero(document.querySelector('[data-pastillero]'), {
       tomas: TOMAS,          // [{ id, nombre, dosis, detalle, min (minutos desde las 00:00), icono }]
       dias: DIAS,            // los 7 días de la semana (letra, número y fecha AAAAMMDD)
       hoy: 3,                // posición de hoy en la semana (0 = lunes)
       historial: HISTORIAL,  // por cada día pasado y toma: 't' tomada, 's' saltada, 'a' atrasada
       ahora: 765,            // la hora simulada de partida, en minutos
       marcas: MARCAS,        // lo ya marcado hoy: { id: { e: 't' | 's', min } }
       anticipo: 10,          // 0 (a la hora) o 10 (minutos antes) para las alarmas
       alDescargar: ({ ics }) => {},
     });
     p.marca('v');  p.salta('b');  p.ponHora(1245);  p.cambiaHora('b', 15);  p.estado('b');  p.adherencia();  p.ics();

   Qué se personaliza: los colores y las tipografías, en las variables
   --pa-* de pastillero.css; las tomas, la semana y los historiales, en las
   constantes de aquí abajo. Los nombres son genéricos a propósito («Toma A»,
   «Vitamina»): pon los de tu app. Sin dependencias. El tiempo sale de
   requestAnimationFrame, de transiciones y de la Web Animations API; no se
   usa Date en ningún sitio (ni siquiera para sellar el .ics), así la página
   y el vídeo coinciden.
   ===================================================================== */
(function () {
  'use strict';

  const mq = matchMedia('(prefers-reduced-motion: reduce)');
  const quieto = () => mq.matches;
  const p2 = n => String(n).padStart(2, '0');
  const lim = (v, a, b) => Math.max(a, Math.min(b, v));
  const hhmm = m => p2(Math.floor(m / 60) % 24) + ':' + p2(m % 60);
  // «45 min», «2 h», «7 h 15 min»
  const dura = m => m < 60 ? m + ' min' : (m % 60 ? Math.floor(m / 60) + ' h ' + (m % 60) + ' min' : Math.floor(m / 60) + ' h');
  const plural = (n, uno, varios) => n + ' ' + (n === 1 ? uno : varios);
  const CURVA = 'cubic-bezier(.22, 1, .36, 1)';
  const NS = 'http://www.w3.org/2000/svg';

  /* ── los datos de ejemplo ─────────────────────────────────────────── */
  const DIA0 = 6 * 60, DIA1 = 24 * 60;   // la línea del día va de 06:00 a 24:00
  const ANTES = 30;                      // minutos antes de su hora en que una toma «toca»
  const PASO_HORA = 15;                  // lo que se mueve la hora de una toma con − y +
  const TOMAS = [
    { id: 'a', nombre: 'Toma A',   dosis: '1 comprimido', detalle: 'Con el desayuno',   min: 8 * 60,       icono: 'redonda' },
    { id: 'v', nombre: 'Vitamina', dosis: '1 cápsula',    detalle: 'Con el almuerzo',   min: 13 * 60,      icono: 'capsula' },
    { id: 'b', nombre: 'Toma B',   dosis: '1 comprimido', detalle: 'Tras la cena',        min: 20 * 60,     icono: 'ovalo' },
    { id: 'c', nombre: 'Toma C',   dosis: '10 gotas',     detalle: 'Antes de dormir',   min: 22 * 60 + 30, icono: 'gota' },
  ];
  // la semana del lunes 26 de octubre al domingo 1 de noviembre de 2026 (hoy es jueves)
  const DIAS = [
    { l: 'L', n: 26, largo: 'lunes',     fecha: '20261026' }, { l: 'M', n: 27, largo: 'martes',  fecha: '20261027' },
    { l: 'X', n: 28, largo: 'miércoles', fecha: '20261028' }, { l: 'J', n: 29, largo: 'jueves',  fecha: '20261029' },
    { l: 'V', n: 30, largo: 'viernes',   fecha: '20261030' }, { l: 'S', n: 31, largo: 'sábado',  fecha: '20261031' },
    { l: 'D', n: 1,  largo: 'domingo',   fecha: '20261101' },
  ];
  // lo ocurrido lunes, martes y miércoles (una letra por toma, en el orden de TOMAS)
  const HISTORIAL = [['t', 't', 't', 't'], ['t', 's', 't', 't'], ['t', 't', 'a', 't']];
  const MARCAS = { a: { e: 't', min: 8 * 60 + 2 } };   // la Toma A de hoy ya se marcó a las 08:02
  const AHORA = 12 * 60 + 45;

  const ICONOS = {
    redonda: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.2"/><path d="M8.4 15.6 11 13M14.3 9.7l1.3-1.3"/><path class="pa-rell" d="M12 3.8a8.2 8.2 0 0 1 0 16.4z"/></svg>',
    capsula: '<svg viewBox="0 0 24 24"><g transform="rotate(-45 12 12)"><rect x="2.8" y="7.6" width="18.4" height="8.8" rx="4.4"/><path d="M12 7.6v8.8"/><path class="pa-rell" d="M12 7.6h4.8a4.4 4.4 0 0 1 0 8.8H12z"/></g></svg>',
    ovalo: '<svg viewBox="0 0 24 24"><ellipse cx="12" cy="12" rx="9.2" ry="5.6" transform="rotate(-35 12 12)"/><path d="M8.3 15.9 15.7 8.1"/></svg>',
    gota: '<svg viewBox="0 0 24 24"><path d="M12 3.4c3.3 4 5.6 6.9 5.6 9.9a5.6 5.6 0 0 1-11.2 0c0-3 2.3-5.9 5.6-9.9Z"/><path d="M9.6 14a2.6 2.6 0 0 0 2.1 2.4"/></svg>',
  };
  const GLIFOS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="pa-g-t" d="M7.2 12.6l3.1 3.1 6.4-6.8"/><path class="pa-g-s" d="M8.5 12h7"/><path class="pa-g-a" d="M12 7.4v5.4M12 16.3v.2"/></svg>';

  function Pastillero(raiz, opciones) {
    const o = Object.assign({ tomas: TOMAS, dias: DIAS, hoy: 3, historial: HISTORIAL, ahora: AHORA, marcas: MARCAS, anticipo: 10, alDescargar: null }, opciones);
    const T = o.tomas.map(t => Object.assign({}, t)), N = T.length, HOY = o.hoy;   // copia: cambiar una hora no toca las constantes
    const $ = s => raiz.querySelector(s);
    const copia = x => JSON.parse(JSON.stringify(x));

    /* ── el estado: la hora simulada, las marcas de hoy y el historial ── */
    let ahora = o.ahora, marcas = copia(o.marcas), hist = copia(o.historial), anticipo = o.anticipo;
    const avisa = {};
    T.forEach(t => { avisa[t.id] = true; });

    /* El estado de una toma de hoy sale SOLO de la hora simulada y de las marcas, nunca de lo que se ve en pantalla. */
    function estadoHoy(i) {
      const t = T[i], m = marcas[t.id];
      if (m) return m.e === 't' ? 'tomada' : 'saltada';
      if (ahora > t.min) return 'atrasada';              // ya pasó su hora y nadie la marcó
      if (t.min - ahora <= ANTES) return 'ahora';        // la ventana de «toca»: 30 min antes y hasta su hora
      return 'pendiente';
    }
    // lo que cuenta la semana: t tomada, s saltada, a atrasada, p aún sin resolver (hoy), f futuro
    const DE_HOY = { tomada: 't', saltada: 's', atrasada: 'a', ahora: 'p', pendiente: 'p' };
    function estadoSem(d, i) {
      if (d < HOY) return hist[d][i];
      if (d === HOY) return DE_HOY[estadoHoy(i)];
      return 'f';
    }
    /* La adherencia: tomadas ÷ (tomadas + saltadas + atrasadas). Una toma «tomada con retraso» cuenta como tomada;
       las que todavía no tocan (p) y los días que no llegan (f) no entran ni suman ni restan. */
    function adherencia() {
      const c = { t: 0, s: 0, a: 0 };
      for (let d = 0; d <= HOY; d++) for (let i = 0; i < N; i++) { const e = estadoSem(d, i); if (e === 't' || e === 's' || e === 'a') c[e]++; }
      c.total = c.t + c.s + c.a;
      c.pct = c.total ? c.t * 100 / c.total : 0;
      return c;
    }

    /* ── la plantilla: las tomas, las marcas del día, el mapa y las fichas ── */
    const lista = $('[data-lista]'), plantilla = $('[data-fila]');
    const filas = T.map((t, i) => {
      const li = plantilla.content.firstElementChild.cloneNode(true);
      li.dataset.id = t.id;
      li.querySelector('.pa-ico').innerHTML = ICONOS[t.icono];
      li.querySelector('.pa-nombre').textContent = t.nombre;
      li.querySelector('.pa-detalle').textContent = t.dosis + ' · ' + t.detalle.toLowerCase();
      lista.appendChild(li);
      const check = li.querySelector('.pa-check'), saltar = li.querySelector('.pa-saltar'), hora = li.querySelector('.pa-hora');
      // la hora de cada toma se cambia de 15 en 15 min: con − y +, con ↑ ↓ (RePág y AvPág, de hora en hora) o con la rueda
      hora.setAttribute('aria-label', 'Hora de ' + t.nombre + ' (flechas arriba y abajo para cambiarla)');
      li.querySelector('.pa-hmenos').addEventListener('click', () => cambiaHora(i, -PASO_HORA));
      li.querySelector('.pa-hmas').addEventListener('click', () => cambiaHora(i, PASO_HORA));
      hora.addEventListener('keydown', e => {
        const d = { ArrowUp: PASO_HORA, ArrowRight: PASO_HORA, ArrowDown: -PASO_HORA, ArrowLeft: -PASO_HORA, PageUp: 60, PageDown: -60 }[e.key];
        if (d) { e.preventDefault(); cambiaHora(i, d); }
      });
      check.addEventListener('click', () => { if (estadoHoy(i) === 'pendiente') return avisaTemprano(i); alterna(i); });
      saltar.addEventListener('click', () => salta(i));
      return { li, chip: li.querySelector('.pa-chip'), check, saltar, hora, e: null };
    });

    const pista = $('[data-pista]'), asa = $('[data-asa]'), burbuja = $('[data-burbuja]'), pasado = $('[data-pasado]'), marcasEl = $('[data-marcas]');
    const puntos = T.map(t => {
      const i = document.createElement('i');
      i.className = 'pa-pt-dia';
      marcasEl.appendChild(i);
      return i;
    });
    asa.setAttribute('aria-valuemin', DIA0); asa.setAttribute('aria-valuemax', DIA1);

    const rejilla = $('[data-rejilla]');
    const celdas = [];       // celdas[d][i]: el botón de cada toma y día
    (function monta() {
      const cab = document.createElement('div'); cab.className = 'pa-fila pa-fila-cab'; cab.setAttribute('role', 'row');
      cab.innerHTML = '<span role="presentation"></span>';
      o.dias.forEach((d, k) => {
        const s = document.createElement('span');
        s.className = 'pa-dia-cab' + (k === HOY ? ' es-hoy es-primera' : '');
        s.setAttribute('role', 'columnheader'); s.setAttribute('aria-label', d.largo + ' ' + d.n);
        s.innerHTML = '<b>' + d.l + '</b><i>' + d.n + '</i>';
        cab.appendChild(s);
      });
      rejilla.appendChild(cab);
      T.forEach((t, i) => {
        const fila = document.createElement('div'); fila.className = 'pa-fila'; fila.setAttribute('role', 'row');
        const et = document.createElement('span'); et.className = 'pa-fila-et'; et.setAttribute('role', 'rowheader'); et.textContent = t.nombre; fila.appendChild(et);
        o.dias.forEach((d, k) => {
          const td = document.createElement('span'); td.className = 'pa-celda' + (k === HOY ? ' es-hoy' + (i === N - 1 ? ' es-ultima' : '') : ''); td.setAttribute('role', 'gridcell');
          const b = document.createElement('button'); b.type = 'button'; b.className = 'pa-cel'; b.dataset.d = k; b.dataset.i = i; b.innerHTML = GLIFOS; b.tabIndex = -1;
          b.addEventListener('click', () => celda(k, i));
          b.addEventListener('keydown', e => teclaCelda(e, k, i));
          td.appendChild(b); fila.appendChild(td);
          (celdas[k] = celdas[k] || [])[i] = b;
        });
        rejilla.appendChild(fila);
      });
      celdas[0][0].tabIndex = 0;
    })();

    const fichas = $('[data-fichas]');
    const fichasEl = T.map(t => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'pa-ficha'; b.dataset.id = t.id; b.setAttribute('aria-pressed', 'true');
      b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.4a1.3 1.3 0 0 1 1.3 1.3v.4c2.5.6 4 2.7 4 5.3v2.7l1.6 2.5v.7H5.1v-.7l1.6-2.5v-2.7c0-2.6 1.5-4.7 4-5.3v-.4A1.3 1.3 0 0 1 12 3.4Z"/><path d="M9.8 19a2.3 2.3 0 0 0 4.4 0"/></svg>' + t.nombre;
      b.addEventListener('click', () => { avisa[t.id] = !avisa[t.id]; pinta(); });
      fichas.appendChild(b);
      return b;
    });
    $('[data-titulo]').textContent = o.dias[HOY].largo + ' ' + o.dias[HOY].n + ' de octubre';

    /* ── pintar: todo lo que se ve sale de las funciones de arriba ───── */
    const el = { ahora: $('[data-ahora]'), pct: $('[data-pct]'), anillo: $('[data-anillo]'), n: $('[data-adh-n]'), c: $('[data-adh-c]'), prox: $('[data-prox]'), vivo: $('[data-vivo]'), completo: $('[data-completo]') };
    const CIRC = 2 * Math.PI * 50;
    let anchoPista = 1, pctMostrado = null, rafPct = 0;
    const previo = { semana: {}, ficha: {} };

    function voz(texto) { el.vivo.textContent = ''; setTimeout(() => { el.vivo.textContent = texto; }, 30); }

    function textoChip(i, e) {
      const t = T[i], m = marcas[t.id];
      if (e === 'tomada') return 'Tomada ' + hhmm(m.min);
      if (e === 'saltada') return 'Saltada';
      if (e === 'atrasada') return 'Atrasada · ' + dura(ahora - t.min);
      if (e === 'ahora') return ahora === t.min ? 'Toca ahora' : 'Toca en ' + dura(t.min - ahora);
      return 'En ' + dura(t.min - ahora);
    }

    function pinta() {
      const p = (ahora - DIA0) / (DIA1 - DIA0);
      el.ahora.textContent = burbuja.textContent = hhmm(ahora);
      asa.style.transform = 'translateX(' + (p * anchoPista) + 'px)';
      pasado.style.transform = 'scaleX(' + p + ')';
      asa.setAttribute('aria-valuenow', ahora); asa.setAttribute('aria-valuetext', hhmm(ahora));

      let tomadas = 0;
      T.forEach((t, i) => {
        const e = estadoHoy(i), f = filas[i], m = marcas[t.id];
        if (e === 'tomada') tomadas++;
        f.li.dataset.e = e; puntos[i].dataset.e = DE_HOY[e];
        puntos[i].style.left = ((t.min - DIA0) / (DIA1 - DIA0) * 100) + '%';
        f.hora.textContent = hhmm(t.min);
        const lo = limites(i);
        f.hora.setAttribute('aria-valuemin', lo[0]); f.hora.setAttribute('aria-valuemax', lo[1]); f.hora.setAttribute('aria-valuenow', t.min); f.hora.setAttribute('aria-valuetext', hhmm(t.min));
        f.chip.textContent = textoChip(i, e);
        f.check.setAttribute('aria-pressed', e === 'tomada' ? 'true' : 'false');
        f.check.setAttribute('aria-disabled', e === 'pendiente' ? 'true' : 'false');
        f.check.setAttribute('aria-label', e === 'tomada' ? 'Deshacer: ' + t.nombre + ' tomada a las ' + hhmm(m.min)
          : e === 'saltada' ? 'Deshacer: ' + t.nombre + ' saltada'
          : e === 'pendiente' ? t.nombre + ': aún no toca, faltan ' + dura(t.min - ahora)
          : 'Marcar ' + t.nombre + ' como tomada');
        f.saltar.disabled = !(e === 'ahora' || e === 'atrasada');
        f.saltar.setAttribute('aria-label', 'Saltar ' + t.nombre);
        if (f.e !== null && f.e !== e) efectoFila(f, e);
        f.e = e;
      });
      const completo = tomadas === N;
      el.completo.hidden = !completo;
      raiz.dataset.completo = completo ? '1' : '0';

      // el mapa de la semana
      for (let d = 0; d < o.dias.length; d++) for (let i = 0; i < N; i++) {
        const b = celdas[d][i], e = estadoSem(d, i), antes = previo.semana[d + '-' + i];
        b.dataset.e = e;
        b.disabled = e === 'f';
        b.setAttribute('aria-label', o.dias[d].largo + ', ' + T[i].nombre + ': ' + ({ t: 'tomada', s: 'saltada', a: 'atrasada', p: 'pendiente', f: 'aún no llega' }[e]) + (d <= HOY ? '. Pulsa para cambiar.' : ''));
        if (antes !== undefined && antes !== e) efectoCelda(b);
        previo.semana[d + '-' + i] = e;
      }

      // la adherencia
      const c = adherencia(), pct = Math.round(c.pct);
      raiz.dataset.adherencia = c.pct.toFixed(6);
      raiz.dataset.tomadas = c.t; raiz.dataset.total = c.total;
      el.anillo.style.strokeDashoffset = CIRC * (1 - c.pct / 100);
      pintaPct(pct);
      el.n.innerHTML = '<span class="pa-sr">' + pct + ' %, </span>' + c.t + ' de ' + plural(c.total, 'toma', 'tomas');
      el.c.textContent = [plural(c.t, 'tomada', 'tomadas'), plural(c.s, 'saltada', 'saltadas'), plural(c.a, 'atrasada', 'atrasadas')].join(' · ');

      // los avisos
      T.forEach((t, i) => { fichasEl[i].setAttribute('aria-pressed', avisa[t.id] ? 'true' : 'false'); });
      $('[data-seg]').querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', (+b.dataset.anticipo === anticipo) ? 'true' : 'false'));
      const px = proximo();
      el.prox.innerHTML = px ? '<b>' + px.t.nombre + '</b> ' + hhmm((px.t.min - anticipo + 1440) % 1440) + ' · ' + (px.cuando <= 0 ? 'suena ahora' : 'en ' + dura(px.cuando)) + (px.manana ? ' (mañana)' : '') : 'Sin avisos elegidos';
      $('[data-descargar]').disabled = !T.some(t => avisa[t.id]);
    }

    // el siguiente aviso: la primera toma con aviso que sigue sin resolver y cuya hora no pasó; si no hay, la de mañana
    function proximo() {
      for (let i = 0; i < N; i++) {
        const t = T[i];
        if (avisa[t.id] && !marcas[t.id] && t.min >= ahora) return { t, cuando: t.min - anticipo - ahora, manana: false };
      }
      const t = T.find(x => avisa[x.id]);
      return t ? { t, cuando: t.min - anticipo + 1440 - ahora, manana: true } : null;
    }

    // el número del anillo rueda hasta el nuevo valor
    function pintaPct(v) {
      cancelAnimationFrame(rafPct);
      if (pctMostrado === null || quieto()) { pctMostrado = v; el.pct.textContent = v; return; }
      const desde = pctMostrado, t0 = performance.now();
      const paso = ahoraRaf => {
        const u = lim((ahoraRaf - t0) / 700, 0, 1), e = 1 - Math.pow(1 - u, 3);
        pctMostrado = Math.round(desde + (v - desde) * e);
        el.pct.textContent = pctMostrado;
        if (u < 1) rafPct = requestAnimationFrame(paso); else { pctMostrado = v; el.pct.textContent = v; }
      };
      rafPct = requestAnimationFrame(paso);
    }

    /* ── los pequeños efectos (con movimiento reducido no hay ninguno) ── */
    function efectoFila(f, e) {
      if (quieto()) return;
      const k = f.check, onda = k.querySelector('.pa-onda');
      if (e === 'tomada') {
        k.animate([{ transform: 'scale(.78)' }, { transform: 'scale(1.14)', offset: .55 }, { transform: 'scale(1)' }], { duration: 520, easing: CURVA });
        onda.animate([{ transform: 'scale(1)', opacity: .55 }, { transform: 'scale(2.1)', opacity: 0 }], { duration: 700, easing: 'ease-out' });
      } else if (e === 'atrasada') {
        f.li.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-5px)' }, { transform: 'translateX(4px)' }, { transform: 'translateX(0)' }], { duration: 380, easing: 'ease-out' });
      } else {
        k.animate([{ transform: 'scale(.92)' }, { transform: 'scale(1)' }], { duration: 320, easing: CURVA });
      }
    }
    function efectoCelda(b) {
      if (quieto()) return;
      b.animate([{ transform: 'scale(.55)' }, { transform: 'scale(1.18)', offset: .6 }, { transform: 'scale(1)' }], { duration: 460, easing: CURVA });
    }
    function avisaTemprano(i) {
      const t = T[i], f = filas[i];
      voz(t.nombre + ': aún no toca, faltan ' + dura(t.min - ahora) + '.');
      if (!quieto()) f.check.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-4px)' }, { transform: 'translateX(4px)' }, { transform: 'translateX(0)' }], { duration: 300, easing: 'ease-out' });
    }

    /* ── las acciones ─────────────────────────────────────────────────── */
    function alterna(i) {
      const t = T[i], e = estadoHoy(i);
      if (e === 'tomada' || e === 'saltada') { delete marcas[t.id]; voz(t.nombre + ': marca deshecha.'); }
      else { marcas[t.id] = { e: 't', min: ahora }; voz(t.nombre + ' tomada a las ' + hhmm(ahora) + '.'); }
      pinta(); anuncia();
    }
    function salta(i) {
      const t = T[i];
      if (marcas[t.id]) return;
      marcas[t.id] = { e: 's', min: ahora };
      voz(t.nombre + ' saltada.'); pinta(); anuncia();
    }
    function anuncia() { const c = adherencia(); setTimeout(() => voz('Adherencia de la semana: ' + Math.round(c.pct) + ' %, ' + c.t + ' de ' + c.total + ' tomas.'), 900); }

    // un día pasado se edita: tomada → saltada → atrasada → tomada; hoy se comporta como el botón de la toma
    function celda(d, i) {
      if (d > HOY) return;
      if (d === HOY) { if (estadoHoy(i) === 'pendiente') return avisaTemprano(i); return alterna(i); }
      hist[d][i] = { t: 's', s: 'a', a: 't' }[hist[d][i]];
      voz(o.dias[d].largo + ', ' + T[i].nombre + ': ' + ({ t: 'tomada', s: 'saltada', a: 'atrasada' }[hist[d][i]]) + '.');
      pinta();
    }
    // el mapa es una cuadrícula con una sola celda en el orden de tabulación (la que tiene el foco) y las flechas para moverse
    function teclaCelda(e, d, i) {
      const D = o.dias.length; let nd = d, ni = i;
      if (e.key === 'ArrowRight') nd = Math.min(D - 1, d + 1);
      else if (e.key === 'ArrowLeft') nd = Math.max(0, d - 1);
      else if (e.key === 'ArrowDown') ni = Math.min(N - 1, i + 1);
      else if (e.key === 'ArrowUp') ni = Math.max(0, i - 1);
      else if (e.key === 'Home') nd = 0;
      else if (e.key === 'End') nd = D - 1;
      else return;
      e.preventDefault();
      celdas.forEach(c => c.forEach(b => { b.tabIndex = -1; }));
      let b = celdas[nd][ni];
      b.tabIndex = 0; b.focus();
    }

    // una toma no puede pasar a la anterior ni a la siguiente: cada una queda a 15 min de sus vecinas, dentro de la línea del día
    function limites(i) { return [i ? T[i - 1].min + PASO_HORA : DIA0, i < N - 1 ? T[i + 1].min - PASO_HORA : DIA1 - PASO_HORA]; }
    function cambiaHora(i, d) {
      const t = T[i], lo = limites(i), nueva = lim(t.min + d, lo[0], lo[1]);
      if (nueva === t.min) { voz(t.nombre + ': no puede pasar de las ' + hhmm(t.min) + ' sin chocar con su vecina.'); if (!quieto()) filas[i].hora.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-4px)' }, { transform: 'translateX(4px)' }, { transform: 'translateX(0)' }], { duration: 300, easing: 'ease-out' }); return; }
      t.min = nueva; pinta(); voz(t.nombre + ': nueva hora ' + hhmm(t.min) + '.');
    }

    function ponHora(m) {
      m = lim(Math.round(m / 5) * 5, DIA0, DIA1);
      if (m === ahora) return;
      ahora = m;
      const deshechas = [];
      Object.keys(marcas).forEach(id => { if (marcas[id].min > ahora) { deshechas.push(T.find(t => t.id === id).nombre); delete marcas[id]; } });
      pinta();
      if (deshechas.length) voz('Se deshizo la marca de ' + deshechas.join(' y ') + ', hecha después de las ' + hhmm(ahora) + '.');
    }

    /* La hora corre sola con ▶: 5 minutos simulados cada 380 ms, medidos con el tiempo de rAF. */
    const playBtn = $('[data-play]');
    let juega = false, rafJuego = 0, acum = 0, ultimo = 0;
    function juego(t) {
      if (!juega) return;
      acum += t - ultimo; ultimo = t;
      while (acum >= 380 && ahora < DIA1) { acum -= 380; ponHora(ahora + 5); }
      if (ahora >= DIA1) return para();
      rafJuego = requestAnimationFrame(juego);
    }
    function corre() { juega = true; acum = 0; ultimo = performance.now(); playBtn.setAttribute('aria-pressed', 'true'); playBtn.setAttribute('aria-label', 'Detener la hora simulada'); rafJuego = requestAnimationFrame(juego); }
    function para() { juega = false; cancelAnimationFrame(rafJuego); playBtn.setAttribute('aria-pressed', 'false'); playBtn.setAttribute('aria-label', 'Avanzar la hora simulada'); }
    playBtn.addEventListener('click', () => { if (juega) para(); else { if (ahora >= DIA1) ponHora(DIA0); corre(); } });

    $('[data-reiniciar]').addEventListener('click', reinicia);
    function reinicia() {
      para(); ahora = o.ahora; marcas = copia(o.marcas); hist = copia(o.historial); anticipo = o.anticipo;
      T.forEach((t, i) => { t.min = o.tomas[i].min; });
      T.forEach(t => { avisa[t.id] = true; });
      pinta(); voz('Día reiniciado: ' + hhmm(ahora) + '.');
    }

    /* La línea del día: tocar o arrastrar en cualquier punto mueve la hora (pointer events: ratón y dedo). */
    let arrastra = false;
    const alX = e => { const r = pista.getBoundingClientRect(); ponHora(DIA0 + lim((e.clientX - r.left) / r.width, 0, 1) * (DIA1 - DIA0)); };
    pista.addEventListener('pointerdown', e => {
      if (e.button) return;
      para(); arrastra = true; pista.setPointerCapture(e.pointerId); pista.classList.add('es-arrastre'); alX(e); asa.focus({ preventScroll: true });
    });
    pista.addEventListener('pointermove', e => { if (arrastra) alX(e); });
    const suelta = () => { arrastra = false; pista.classList.remove('es-arrastre'); };
    pista.addEventListener('pointerup', suelta); pista.addEventListener('pointercancel', suelta);
    asa.addEventListener('keydown', e => {
      const paso = { ArrowLeft: -5, ArrowDown: -5, ArrowRight: 5, ArrowUp: 5, PageDown: -60, PageUp: 60 }[e.key];
      if (paso) ponHora(ahora + paso);
      else if (e.key === 'Home') ponHora(DIA0);
      else if (e.key === 'End') ponHora(DIA1);
      else return;
      e.preventDefault(); para();
    });
    // el ancho de la pista, para mover el círculo con transform (sin tocar left en cada cuadro)
    const mide = () => { anchoPista = pista.getBoundingClientRect().width; pinta(); };
    if (window.ResizeObserver) new ResizeObserver(mide).observe(pista); else window.addEventListener('resize', mide);

    $('[data-seg]').addEventListener('click', e => {
      const b = e.target.closest('[data-anticipo]'); if (!b) return;
      anticipo = +b.dataset.anticipo; pinta();
    });

    /* ── el archivo .ics: un evento diario por toma, con su alarma ───── */
    // en iCalendar las comas, los punto y coma y las barras se escapan
    const esc = s => s.replace(/[\\;,]/g, m => '\\' + m).replace(/\n/g, '\\n');
    function ics() {
      const dia = o.dias[HOY].fecha;
      const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Moxen//Pastillero//ES', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
      T.filter(t => avisa[t.id]).forEach(t => {
        L.push('BEGIN:VEVENT',
          'UID:toma-' + t.id + '-' + dia + '@pastillero.ejemplo',
          'DTSTAMP:' + o.dias[0].fecha + 'T000000Z',       // un sello fijo: la demo no lee el reloj del sistema
          'DTSTART:' + dia + 'T' + p2(Math.floor(t.min / 60)) + p2(t.min % 60) + '00',
          'DURATION:PT15M',
          'RRULE:FREQ=DAILY',                             // todos los días, sin fecha de fin
          'SUMMARY:' + esc(t.nombre),
          'DESCRIPTION:' + esc(t.dosis + ' · ' + t.detalle),
          'BEGIN:VALARM',
          'TRIGGER:' + (anticipo ? '-PT' + anticipo + 'M' : 'PT0M'),   // negativo = antes del inicio; PT0M = a la hora
          'ACTION:DISPLAY',
          'DESCRIPTION:' + esc(t.nombre + ' · ' + hhmm(t.min)),
          'END:VALARM',
          'END:VEVENT');
      });
      L.push('END:VCALENDAR');
      return L.join('\r\n') + '\r\n';
    }
    const bajar = $('[data-descargar]'), bajarT = $('[data-descargar-t]');
    let rotulo = 0;
    bajar.addEventListener('click', () => {
      const texto = ics();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([texto], { type: 'text/calendar;charset=utf-8' }));
      a.download = 'avisos-diarios.ics';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      const n = T.filter(t => avisa[t.id]).length;
      bajarT.textContent = 'Listo: ' + plural(n, 'aviso diario', 'avisos diarios') + ' ✓'; bajar.classList.add('es-listo');
      clearTimeout(rotulo); rotulo = setTimeout(() => { bajarT.textContent = 'Descargar .ics'; bajar.classList.remove('es-listo'); }, 1700);
      voz('Archivo descargado con ' + plural(n, 'aviso diario', 'avisos diarios') + '.');
      if (o.alDescargar) o.alDescargar({ ics: texto });
    });

    mide();
    return {
      marca: id => { const i = T.findIndex(t => t.id === id); if (i > -1 && estadoHoy(i) !== 'tomada') alterna(i); },
      salta: id => { const i = T.findIndex(t => t.id === id); if (i > -1) salta(i); },
      ponHora, reinicia, ics, adherencia, cambiaHora: (id, d) => cambiaHora(T.findIndex(t => t.id === id), d),
      estado: id => estadoHoy(T.findIndex(t => t.id === id)),
      hora: () => ahora,
    };
  }

  window.Pastillero = Pastillero;
  const raiz = document.querySelector('[data-pastillero]');
  if (raiz) window.pastillero = Pastillero(raiz);
})();
