/* =====================================================================
   Traslado · Moxen
   Reprogramar una cita en dos toques: la arrastras a otro día u hora y la
   agenda decide si cabe. Si choca con otra cita o cae fuera del horario de
   atención, la devuelve con un aviso que dice por qué y te propone los tres
   huecos libres más cercanos a lo que pediste. Al confirmar muestra el
   antes → después y entrega la actualización de calendario (.ics) con el
   mismo UID y un SEQUENCE mayor, que es lo que hace que el calendario
   ajeno mueva la cita en vez de duplicarla.

   Qué es real (nada está simulado):
   · Solapes: dos citas chocan si [inicio, fin) de una cruza el de la otra;
     que una termine justo cuando empieza la otra está permitido.
   · Horario de atención por día, en tramos (el viernes cierra antes y hay
     pausa a mediodía): la cita tiene que caber entera en un solo tramo.
   · Huecos: se recorren todos los días a pasos de `paso` minutos, se
     agrupan los inicios válidos seguidos en «huecos» y de cada hueco se
     toma el inicio más cercano a lo pedido. La cercanía cuenta los minutos
     de diferencia en la hora más `pesoDia` minutos por cada día de
     diferencia (así un hueco del día siguiente a la misma hora compite con
     uno de hoy tres horas después). Salen los tres más cercanos.
   · El .ics lleva UID fijo, SEQUENCE = número de traslados confirmados,
     DTSTART/DTEND en hora local flotante y DESCRIPTION con el antes.

   Cómo se monta (ver index.html):
     <div data-traslado data-estado="reposo"> … </div>
     const t = Traslado(document.querySelector('[data-traslado]'), {
       lunes: '2026-11-09',        // el lunes de la semana que se muestra (AAAA-MM-DD)
       hoy: 0,                     // índice del día de hoy en esa semana
       uid: 'cita-0417@agenda.ejemplo',
       horario: [ [[540, 780], [840, 1080]], … ],   // por día, tramos de atención en minutos
       citas: [ { titulo, dia, ini, dur } ],        // las demás citas (ini y dur en minutos)
       mia: { titulo, dia, ini, dur },              // la cita que se mueve
       paso: 15, pesoDia: 120,
       sello: null,                // DTSTAMP fijo para pruebas; si no, la hora al descargar
       alConfirmar: ({ antes, despues, sequence }) => {},
     });
     t.estado();  t.ics();  t.icsInicial();  t.restablece();

   Teclado: Intro toma la cita, las flechas la mueven (Re Pág y Av Pág, una
   hora), Intro la suelta y Esc la deja donde estaba. Con el puntero (ratón o
   dedo) se arrastra directamente. Qué se personaliza: los colores están al
   principio del CSS (--tr-coral es tu cita, --tr-lila los huecos).
   Sin dependencias, sin Date para animar (solo para el sello del .ics).
   ===================================================================== */
(function () {
  'use strict';

  const reduceMQ = matchMedia('(prefers-reduced-motion: reduce)');
  const lim = (v, a, b) => Math.max(a, Math.min(b, v));
  const dos = n => (n < 10 ? '0' : '') + n;
  const hhmm = m => dos(Math.floor(m / 60)) + ':' + dos(m % 60);
  const rango = (ini, dur) => hhmm(ini) + ' – ' + hhmm(ini + dur);
  const escapa = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const DIAS = ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'];
  const DIAS_L = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
  const MESES_C = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const durTxt = m => m < 60 ? m + ' min' : Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + (m % 60) + ' min' : '');

  // un resorte convertido en curva CSS linear() para WAAPI
  function muelle(k, c) {
    if (!(window.CSS && CSS.supports && CSS.supports('animation-timing-function', 'linear(0, 1)'))) return 'cubic-bezier(.34, 1.4, .64, 1)';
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

  function Traslado(raiz, opc) {
    const o = Object.assign({ paso: 15, pesoDia: 120, hoy: 0, uid: 'cita-0001@agenda.ejemplo', sello: null, alConfirmar() {} }, opc);
    const $ = s => raiz.querySelector(s);
    const lienzo = $('[data-lienzo]'), mia = document.createElement('div');
    const nd = o.horario.length, dur = o.mia.dur;
    const tramos = o.horario.flat();
    const INI = Math.min(...tramos.flat()), FIN = Math.max(...tramos.flat()), MIN = FIN - INI;
    const CURVA = muelle(230, 21);
    const [ly, lm, ld] = o.lunes.split('-').map(Number);
    const base = Date.UTC(ly, lm - 1, ld);
    const fechaDe = i => { const f = new Date(base + i * 864e5); return { a: f.getUTCFullYear(), m: f.getUTCMonth(), d: f.getUTCDate(), w: (f.getUTCDay() + 6) % 7 }; };
    const corta = i => { const f = fechaDe(i); return DIAS[f.w] + ' ' + f.d + ' ' + MESES_C[f.m]; };
    const larga = i => { const f = fechaDe(i); return DIAS_L[f.w] + ' ' + f.d + ' de ' + MESES[f.m]; };

    raiz.style.setProperty('--tr-n', nd);
    raiz.style.setProperty('--tr-t0', INI);
    raiz.style.setProperty('--tr-min', MIN);

    /* ── el estado ─────────────────────────────────────────────────── */
    const S = { mia: null, origen: null, fase: 'reposo', seq: 0, intento: null, props: [], ultimo: null, lev: null };
    const inicial = () => ({ dia: o.mia.dia, ini: o.mia.ini });
    S.mia = inicial(); S.origen = inicial();
    let arr = null;                        // el arrastre en curso
    let choca = null;                      // la cita que estorbó, para marcarla

    /* ── las reglas ────────────────────────────────────────────────── */
    // ¿cabe la cita en ese día y hora? Devuelve el motivo si no.
    function valida(dia, ini) {
      const fin = ini + dur, tr = o.horario[dia];
      if (!tr.some(t => ini >= t[0] && fin <= t[1])) {
        for (let i = 0; i < tr.length - 1; i++) {
          if (ini < tr[i + 1][0] && fin > tr[i][1]) return { ok: false, razon: 'pausa', motivo: 'Cruza la pausa de ' + hhmm(tr[i][1]) + ' a ' + hhmm(tr[i + 1][0]) + '.' };
        }
        return { ok: false, razon: 'horario', motivo: 'Fuera del horario: el ' + DIAS_L[fechaDe(dia).w] + ' se atiende ' + tr.map(t => hhmm(t[0]) + ' – ' + hhmm(t[1])).join(' y ') + '.' };
      }
      // choca si los intervalos [ini, fin) se cruzan; terminar justo cuando otra empieza no choca
      const otra = o.citas.find(c => c.dia === dia && ini < c.ini + c.dur && fin > c.ini);
      if (otra) return { ok: false, razon: 'solape', otra, motivo: 'Choca con «' + otra.titulo + '» (' + rango(otra.ini, otra.dur) + ').' };
      return { ok: true };
    }
    const lejos = (d, s, d0, s0) => Math.abs(d - d0) * o.pesoDia + Math.abs(s - s0);

    // los huecos libres más cercanos a (dia0, ini0): el mejor inicio de cada hueco, los n primeros
    function huecos(dia0, ini0, n) {
      const mejores = [];
      for (let d = 0; d < nd; d++) {
        let tramo = [];
        const cierra = () => {
          const lista = tramo.filter(s => !(d === S.origen.dia && s === S.origen.ini));
          if (lista.length) {
            const s = lista.reduce((a, b) => lejos(d, b, dia0, ini0) < lejos(d, a, dia0, ini0) ? b : a);
            mejores.push({ dia: d, ini: s, lejos: lejos(d, s, dia0, ini0) });
          }
          tramo = [];
        };
        for (let s = INI; s + dur <= FIN; s += o.paso) {
          if (valida(d, s).ok) tramo.push(s); else cierra();
        }
        cierra();
      }
      return mejores.sort((a, b) => a.lejos - b.lejos || a.dia - b.dia || a.ini - b.ini).slice(0, n || 3);
    }

    /* ── la grilla ─────────────────────────────────────────────────── */
    const fija = (el, dia, ini, d) => { el.style.setProperty('--dia', dia); el.style.setProperty('--ini', ini); if (d != null) el.style.setProperty('--dur', d); };
    const nuevo = (clase, dia, ini, d, html, tag) => {
      const el = document.createElement(tag || 'div');
      el.className = clase; fija(el, dia, ini, d);
      if (html) el.innerHTML = html;
      return el;
    };

    $('[data-dias]').innerHTML = '<span></span>' + o.horario.map((_, i) => {
      const f = fechaDe(i);
      return '<div class="tr-dia' + (i === o.hoy ? ' is-hoy' : '') + '"><small>' + DIAS[f.w] + '</small><b>' + f.d + '</b></div>';
    }).join('');
    let horas = '';
    for (let m = INI; m <= FIN; m += 60) horas += '<span style="--ini:' + m + '">' + hhmm(m) + '</span>';
    $('[data-horas]').innerHTML = horas;
    const f0 = fechaDe(0), f1 = fechaDe(nd - 1);
    $('[data-semana]').textContent = 'Semana del ' + f0.d + (f0.m !== f1.m ? ' de ' + MESES[f0.m] : '') + ' al ' + f1.d + ' de ' + MESES[f1.m] + ' de ' + f1.a;
    $('[data-nombre]').textContent = o.mia.titulo;

    // las zonas cerradas: antes de abrir, la pausa y después de cerrar
    o.horario.forEach((tr, d) => {
      const huecosCerrados = [];
      if (tr[0][0] > INI) huecosCerrados.push([INI, tr[0][0], '']);
      for (let i = 0; i < tr.length - 1; i++) huecosCerrados.push([tr[i][1], tr[i + 1][0], 'pausa']);
      if (tr[tr.length - 1][1] < FIN) huecosCerrados.push([tr[tr.length - 1][1], FIN, 'cerrado']);
      huecosCerrados.forEach(([a, b, txt]) => lienzo.appendChild(nuevo('tr-cerrado', d, a, b - a, txt ? '<span>' + txt + '</span>' : '')));
    });
    const citas = o.citas.map(c => {
      const el = nuevo('tr-cita' + (c.dur < 40 ? ' is-corta' : ''), c.dia, c.ini, c.dur, '<b>' + escapa(c.titulo) + '</b><small>' + rango(c.ini, c.dur) + '</small>');
      el.title = c.titulo + ' · ' + rango(c.ini, c.dur);
      lienzo.appendChild(el);
      return el;
    });

    const origen = nuevo('tr-origen', S.origen.dia, S.origen.ini, dur, '<span>antes</span>');
    const destino = nuevo('tr-destino', 0, INI, dur, '<span></span>');
    mia.className = 'tr-mia';
    mia.tabIndex = 0;
    mia.setAttribute('role', 'button');
    mia.setAttribute('aria-pressed', 'false');
    mia.innerHTML = '<i class="tr-asa" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg></i>' +
      '<span class="tr-mia-tx"><b>' + escapa(o.mia.titulo) + '</b><small data-hora></small></span>';
    fija(mia, S.mia.dia, S.mia.ini, dur);
    lienzo.append(origen, destino, mia);
    const horaMia = mia.querySelector('[data-hora]');
    const voz = $('[data-voz]');
    const anuncia = t => { voz.textContent = t; };

    /* ── pintar según el estado ────────────────────────────────────── */
    let huecoEls = [];
    const cambioHTML = (a, d) =>
      '<div class="tr-cambio"><div class="tr-antes"><small>Antes</small><b>' + corta(a.dia) + '</b><span>' + rango(a.ini, dur) + '</span></div>' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 12h15m-5.5-5.5L19.5 12 14 17.5"/></svg>' +
      '<div class="tr-despues"><small>Después</small><b>' + corta(d.dia) + '</b><span>' + rango(d.ini, dur) + '</span></div></div>';

    function pintaMia() {
      fija(mia, S.mia.dia, S.mia.ini, dur);
      horaMia.textContent = rango(S.mia.ini, dur);
      mia.setAttribute('aria-label', o.mia.titulo + ', ' + larga(S.mia.dia) + ', ' + rango(S.mia.ini, dur).replace(' – ', ' a ') + '. Intro para tomarla y moverla con las flechas.');
    }
    function pintaOrigen() {
      const fuera = S.fase === 'reposo' || S.fase === 'listo' || (S.mia.dia === S.origen.dia && S.mia.ini === S.origen.ini);
      fija(origen, S.origen.dia, S.origen.ini, dur);
      origen.classList.toggle('is-visible', !fuera || !!arr);
    }
    function pintaDestino(dia, ini, v, etiqueta) {
      destino.style.setProperty('--dia', dia); destino.style.setProperty('--ini', ini);
      destino.classList.add('is-visible');
      destino.classList.toggle('is-mal', !v.ok);
      destino.firstChild.textContent = etiqueta || '';
    }
    const quitaDestino = () => destino.classList.remove('is-visible');
    function marcaChoque(otra) {
      citas.forEach((el, i) => el.classList.toggle('is-choca', o.citas[i] === otra));
    }

    function pintaPropuestas() {
      huecoEls.forEach(e => e.remove());
      huecoEls = [];
      const ops = $('[data-ops]');
      ops.innerHTML = '';
      S.props.forEach((h, i) => {
        const e = nuevo('tr-hueco', h.dia, h.ini, dur, '<b>' + (i + 1) + '</b><span>' + hhmm(h.ini) + '</span>', 'button');
        e.type = 'button'; e.style.setProperty('--k', i);
        e.setAttribute('aria-label', 'Hueco ' + (i + 1) + ': ' + larga(h.dia) + ', ' + rango(h.ini, dur).replace(' – ', ' a '));
        lienzo.appendChild(e);
        huecoEls.push(e);
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'tr-op'; b.style.setProperty('--k', i);
        b.innerHTML = '<i>' + (i + 1) + '</i><span><b>' + corta(h.dia) + ' · ' + rango(h.ini, dur) + '</b><small>' + cerca(h) + '</small></span>';
        ops.appendChild(b);
        [e, b].forEach(x => {
          x.addEventListener('click', () => toma(h));
          x.addEventListener('pointerenter', () => { e.classList.add('is-resalta'); b.classList.add('is-resalta'); });
          x.addEventListener('pointerleave', () => { e.classList.remove('is-resalta'); b.classList.remove('is-resalta'); });
          x.addEventListener('focus', () => { e.classList.add('is-resalta'); b.classList.add('is-resalta'); });
          x.addEventListener('blur', () => { e.classList.remove('is-resalta'); b.classList.remove('is-resalta'); });
        });
      });
    }
    // cuánto se aleja un hueco de lo que se pidió, dicho con palabras
    function cerca(h) {
      const p = S.intento;
      if (!p) return '';
      if (h.dia === p.dia) { const d = h.ini - p.ini; return durTxt(Math.abs(d)) + (d > 0 ? ' más tarde' : ' más temprano') + ', el mismo día'; }
      const n = Math.abs(h.dia - p.dia);
      return n + (n === 1 ? ' día ' : ' días ') + (h.dia > p.dia ? 'después' : 'antes');
    }

    function render() {
      raiz.dataset.estado = arr || S.lev ? 'reposo' : S.fase;
      pintaMia();
      pintaOrigen();
      mia.classList.toggle('is-prop', S.fase === 'propuesta');
      mia.classList.toggle('is-firme', S.fase === 'listo');
      $('[data-ahora]').textContent = corta(S.origen.dia) + ' · ' + rango(S.origen.ini, dur) + ' · ' + durTxt(dur);
      if (S.fase !== 'rechazo') { choca = null; marcaChoque(null); }
      if (S.fase === 'propuesta') $('[data-cambio-prop]').innerHTML = cambioHTML(S.origen, S.mia);
      if (S.fase === 'listo' && S.ultimo) {
        $('[data-cambio-listo]').innerHTML = cambioHTML(S.ultimo.antes, S.ultimo.despues);
        $('[data-uid]').textContent = o.uid.split('@')[0];
        $('[data-seq]').textContent = (S.seq - 1) + ' → ' + S.seq;
      }
      if (S.fase !== 'rechazo' && !arr && !S.lev) quitaDestino();
      if (S.fase !== 'rechazo') { huecoEls.forEach(e => e.remove()); huecoEls = []; }
    }

    /* ── animaciones: FLIP con resorte ─────────────────────────────── */
    const medidas = () => { const L = lienzo.getBoundingClientRect(); return { L, colW: L.width / nd, pm: L.height / MIN }; };
    function vuela(el, desdeT, extra) {
      if (reduceMQ.matches) return;
      el.getAnimations().forEach(a => a.cancel());
      el.animate([{ transform: desdeT }, { transform: 'none' }], Object.assign({ duration: 640, easing: CURVA }, extra));
    }
    function sacude() {
      if (reduceMQ.matches) return;
      mia.animate([
        { transform: 'translateX(0)' }, { transform: 'translateX(-7px)', offset: .18 }, { transform: 'translateX(6px)', offset: .38 },
        { transform: 'translateX(-4px)', offset: .58 }, { transform: 'translateX(2px)', offset: .78 }, { transform: 'translateX(0)' },
      ], { duration: 420, easing: 'ease-in-out', delay: 260 });
    }

    /* ── las transiciones ──────────────────────────────────────────── */
    // la cita queda en (dia, ini): sin confirmar todavía
    function acepta(dia, ini, desdeT) {
      const m0 = medidas(), antes = { dia: S.mia.dia, ini: S.mia.ini };
      S.mia = { dia, ini };
      S.fase = (dia === S.origen.dia && ini === S.origen.ini) ? 'reposo' : 'propuesta';
      S.props = []; S.intento = null;
      render();
      const dx = (dia - antes.dia) * m0.colW, dy = (ini - antes.ini) * m0.pm;
      vuela(mia, desdeT ? 'translate(' + (desdeT[0] - dx) + 'px,' + (desdeT[1] - dy) + 'px) rotate(-1.2deg) scale(1.03)' : 'translate(' + (-dx) + 'px,' + (-dy) + 'px)');
      anuncia(S.fase === 'propuesta' ? 'La cita quedaría el ' + larga(dia) + ', ' + rango(ini, dur).replace(' – ', ' a ') + '. Falta confirmar.' : 'La cita sigue donde estaba.');
    }
    function rechaza(dia, ini, v, desdeT) {
      S.intento = { dia, ini };
      S.props = huecos(dia, ini, 3);
      S.fase = 'rechazo';
      choca = v.otra || null;
      $('[data-motivo]').textContent = v.motivo;
      $('[data-intento]').textContent = corta(dia) + ' · ' + hhmm(ini);
      pintaPropuestas();
      render();
      // si chocó con otra cita, ella misma se marca con rayas; si cayó fuera de horario, queda el contorno rayado donde se pidió
      if (v.razon === 'solape') quitaDestino(); else pintaDestino(dia, ini, v, '');
      marcaChoque(choca);
      if (desdeT) vuela(mia, 'translate(' + desdeT[0] + 'px,' + desdeT[1] + 'px) rotate(-1.2deg) scale(1.03)', { duration: 560 });
      sacude();
      anuncia('No cabe: ' + v.motivo + ' Hay ' + S.props.length + ' huecos libres cerca: ' + S.props.map(h => larga(h.dia) + ' ' + hhmm(h.ini)).join('; ') + '.');
    }
    function evalua(dia, ini, desdeT) {
      if (dia === S.mia.dia && ini === S.mia.ini && S.fase !== 'rechazo') {
        quitaDestino(); render();
        if (desdeT) vuela(mia, 'translate(' + desdeT[0] + 'px,' + desdeT[1] + 'px) rotate(-1.2deg) scale(1.03)', { duration: 480 });
        return;
      }
      const v = valida(dia, ini);
      if (v.ok) { quitaDestino(); acepta(dia, ini, desdeT); } else rechaza(dia, ini, v, desdeT);
    }
    // elegir uno de los huecos propuestos
    function toma(h) { quitaDestino(); acepta(h.dia, h.ini); }
    function confirma() {
      if (S.fase !== 'propuesta') return;
      S.seq++;
      S.ultimo = { antes: Object.assign({}, S.origen), despues: Object.assign({}, S.mia) };
      S.origen = Object.assign({}, S.mia);
      S.fase = 'listo';
      render();
      raiz.classList.remove('is-pop'); void raiz.offsetWidth; raiz.classList.add('is-pop');
      anuncia('Cita trasladada al ' + larga(S.mia.dia) + '. Ya puedes descargar la actualización del calendario.');
      o.alConfirmar({ antes: S.ultimo.antes, despues: S.ultimo.despues, sequence: S.seq });
    }
    function deshace() {
      if (S.fase !== 'propuesta') return;
      const m0 = medidas(), dx = (S.origen.dia - S.mia.dia) * m0.colW, dy = (S.origen.ini - S.mia.ini) * m0.pm;
      S.mia = Object.assign({}, S.origen); S.fase = 'reposo';
      render();
      vuela(mia, 'translate(' + (-dx) + 'px,' + (-dy) + 'px)');
      anuncia('La cita sigue donde estaba.');
    }
    function restablece() {
      const m0 = medidas(), antes = Object.assign({}, S.mia), ini = inicial();
      const dx = (ini.dia - antes.dia) * m0.colW, dy = (ini.ini - antes.ini) * m0.pm;
      S.mia = ini; S.origen = inicial(); S.fase = 'reposo'; S.seq = 0; S.intento = null; S.props = []; S.ultimo = null; S.lev = null;
      mia.setAttribute('aria-pressed', 'false'); mia.classList.remove('is-levantada');
      $('[data-descarga]').classList.remove('is-on');
      quitaDestino();
      render();
      if (dx || dy) vuela(mia, 'translate(' + (-dx) + 'px,' + (-dy) + 'px)');
      anuncia('Agenda restablecida.');
    }

    /* ── arrastrar con el puntero ──────────────────────────────────── */
    mia.addEventListener('pointerdown', e => {
      if (e.button > 0 || arr) return;
      e.preventDefault();
      mia.getAnimations().forEach(a => a.cancel());
      const r = mia.getBoundingClientRect(), m = medidas();
      arr = { id: e.pointerId, ox: e.clientX - r.left, oy: e.clientY - r.top, r, m, tx: 0, ty: 0, sin: S.fase };
      mia.setPointerCapture(e.pointerId);
      mia.classList.add('is-arrastra');
      if (S.fase === 'rechazo' || S.fase === 'listo') { S.fase = S.fase === 'listo' ? 'reposo' : S.fase; }
      huecoEls.forEach(x => x.classList.add('is-quieto'));
      render();
      mueve(e);
    });
    function mueve(e) {
      const { r, m, ox, oy } = arr;
      const x = e.clientX - ox, y = e.clientY - oy;
      arr.tx = lim(x - r.left, m.L.left - r.left - 12, m.L.right - r.left - r.width + 12);
      arr.ty = lim(y - r.top, m.L.top - r.top - 12, m.L.bottom - r.top - r.height + 12);
      mia.style.transform = 'translate(' + arr.tx + 'px,' + arr.ty + 'px) rotate(-1.2deg) scale(1.03)';
      const dia = lim(Math.floor((e.clientX - m.L.left) / m.colW), 0, nd - 1);
      const ini = lim(INI + Math.round((y - m.L.top) / m.pm / o.paso) * o.paso, INI, FIN - dur);
      const v = valida(dia, ini);
      arr.dest = { dia, ini, v };
      horaMia.textContent = rango(ini, dur);
      mia.classList.toggle('is-mal', !v.ok);
      pintaDestino(dia, ini, v, '');
      if (S.fase !== 'rechazo') marcaChoque(v.otra || null);
    }
    mia.addEventListener('pointermove', e => { if (arr && e.pointerId === arr.id) mueve(e); });
    function suelta(e, cancela) {
      if (!arr || (e && e.pointerId !== arr.id)) return;
      const a = arr; arr = null;
      mia.classList.remove('is-arrastra', 'is-mal');
      mia.style.transform = '';
      try { mia.releasePointerCapture(a.id); } catch (er) {}
      marcaChoque(null);
      huecoEls.forEach(x => x.classList.remove('is-quieto'));
      const d = a.dest, t = [a.tx, a.ty];
      if (cancela || !d) { quitaDestino(); render(); vuela(mia, 'translate(' + t[0] + 'px,' + t[1] + 'px) rotate(-1.2deg) scale(1.03)', { duration: 480 }); return; }
      // a coordenadas del reposo: la cita está en S.mia, y la animación parte de donde la soltaron
      evalua(d.dia, d.ini, t);
    }
    mia.addEventListener('pointerup', e => suelta(e, false));
    mia.addEventListener('pointercancel', e => suelta(e, true));
    mia.addEventListener('keydown', e => {
      if (arr) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (!S.lev) {
          S.lev = { dia: S.mia.dia, ini: S.mia.ini };
          mia.setAttribute('aria-pressed', 'true'); mia.classList.add('is-levantada');
          pintaDestino(S.lev.dia, S.lev.ini, { ok: true }, '');
          render();
          anuncia('Cita tomada. Mueve con las flechas y suéltala con Intro.');
        } else {
          const l = S.lev; S.lev = null;
          mia.setAttribute('aria-pressed', 'false'); mia.classList.remove('is-levantada');
          quitaDestino();
          evalua(l.dia, l.ini, null);
        }
        return;
      }
      if (!S.lev) return;
      if (e.key === 'Escape') {
        S.lev = null; mia.setAttribute('aria-pressed', 'false'); mia.classList.remove('is-levantada');
        quitaDestino(); render(); anuncia('Cancelado.');
        return;
      }
      const mov = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1], PageUp: [0, -4], PageDown: [0, 4] }[e.key];
      if (!mov) return;
      e.preventDefault();
      S.lev.dia = lim(S.lev.dia + mov[0], 0, nd - 1);
      S.lev.ini = lim(S.lev.ini + mov[1] * o.paso, INI, FIN - dur);
      const v = valida(S.lev.dia, S.lev.ini);
      pintaDestino(S.lev.dia, S.lev.ini, v, '');
      horaMia.textContent = rango(S.lev.ini, dur);
      marcaChoque(v.otra || null);
      anuncia(larga(S.lev.dia) + ', ' + rango(S.lev.ini, dur).replace(' – ', ' a ') + (v.ok ? '. Libre.' : '. ' + v.motivo));
    });
    mia.addEventListener('blur', () => {
      if (!S.lev) return;
      S.lev = null; mia.setAttribute('aria-pressed', 'false'); mia.classList.remove('is-levantada');
      quitaDestino(); marcaChoque(null); pintaMia();
    });

    /* ── el .ics de la actualización ───────────────────────────────── */
    const esc = s => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
    const dobla = l => { const t = []; let r = l; while (r.length > 70) { t.push(r.slice(0, 70)); r = ' ' + r.slice(70); } t.push(r); return t.join('\r\n'); };
    const local = (dia, min) => { const f = fechaDe(dia); return f.a + dos(f.m + 1) + dos(f.d) + 'T' + dos(Math.floor(min / 60)) + dos(min % 60) + '00'; };
    function icsDe(seq, donde, antes) {
      const sello = o.sello || new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');   // la hora real de la descarga: no anima nada
      return [
        'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Moxen//Traslado//ES', 'CALSCALE:GREGORIAN', 'METHOD:REQUEST',
        'BEGIN:VEVENT',
        'UID:' + o.uid,
        'SEQUENCE:' + seq,                         // mayor que el anterior: el calendario ajeno la toma como actualización
        'DTSTAMP:' + sello,
        'DTSTART:' + local(donde.dia, donde.ini),
        'DTEND:' + local(donde.dia, donde.ini + dur),
        'SUMMARY:' + esc(o.mia.titulo),
        'DESCRIPTION:' + esc(antes ? 'Cita reprogramada. Antes: ' + larga(antes.dia) + ', ' + rango(antes.ini, dur) + '.' : 'Cita agendada.'),
        'STATUS:CONFIRMED',
        'END:VEVENT', 'END:VCALENDAR',
      ].map(dobla).join('\r\n') + '\r\n';
    }
    function descarga() {
      if (!S.ultimo) return;
      const blob = new Blob([icsDe(S.seq, S.mia, S.ultimo.antes)], { type: 'text/calendar;charset=utf-8' });
      const url = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = url; a.download = 'cita-actualizada.ics';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      const msg = $('[data-descarga]');
      msg.classList.add('is-on');
      setTimeout(() => msg.classList.remove('is-on'), 2600);
      anuncia('Actualización descargada: cita-actualizada.ics.');
    }

    $('[data-confirmar]').addEventListener('click', confirma);
    $('[data-deshacer]').addEventListener('click', deshace);
    $('[data-descargar]').addEventListener('click', descarga);
    $('[data-restablecer]').addEventListener('click', restablece);

    render();
    return {
      estado: () => ({ fase: S.fase, mia: Object.assign({}, S.mia), origen: Object.assign({}, S.origen), sequence: S.seq, propuestas: S.props.map(h => Object.assign({}, h)) }),
      ics: () => icsDe(S.seq, S.mia, S.ultimo && S.ultimo.antes),
      icsInicial: () => icsDe(0, inicial(), null),
      valida, huecos, restablece, confirma,
    };
  }

  window.Traslado = Traslado;
})();
