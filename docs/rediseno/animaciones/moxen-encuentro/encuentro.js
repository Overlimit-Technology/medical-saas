/* =====================================================================
   Encuentro · Moxen
   Un planificador de reuniones entre zonas horarias. Cada zona es un
   carril con su propio cielo (noche, alba, día y ocaso dibujados en un
   degradado), su horario laboral marcado y su reloj; un bloque de una hora
   cruza todos los carriles y, al arrastrarlo, revela quién está despierto.

   · El bloque se arrastra de lado a lado con el ratón o el dedo y va a
     saltos de media hora, con un resorte que lo sigue y un pequeño «tic» en
     cada salto. También se puede pulsar en cualquier carril para llevarlo allí.
     Con teclado: ← → de media en media hora, Mayús + flecha de dos en dos horas,
     Inicio y Fin a los extremos.
   · A la derecha de cada carril una pastilla dice la hora local y el estado:
     en horario (tinta), temprano o tarde (ámbar) o durmiendo (gris con luna).
     La pastilla da una pequeña voltereta cada vez que cambia, y la cifra
     «3 de 4 en horario» rueda como un tambor.
   · «Mejor hora» calcula la franja que deja en horario a más gente (y, a igual
     número, menos gente dormida), la dibuja detrás del bloque y lo desliza
     con un resorte hasta ella; al llegar, un tic.
   · «Crear invitación» convierte el bloque en una tarjeta: vuela hasta el hueco
     de abajo y escribe, letra a letra, la hora de cada zona. «Cambiar hora» la
     devuelve al bloque. «Copiar» deja el texto de la invitación en el portapapeles.
   · Accesible: el bloque es un control deslizante (role slider) con su valor
     hablado; las pastillas y la cuenta son texto; todo se hace con teclado.
     Con movimiento reducido no hay resorte, voltereta ni vuelo: los cambios son directos.

   Montaje (se inicia solo sobre [data-encuentro]; el HTML de esta demo es la plantilla):
     const e = Encuentro(document.querySelector('[data-encuentro]'), {
       zonas: [ { id: 'oeste', nombre: 'Zona oeste', des: -3, color: '--en-coral' }, … ],   // des: horas respecto a la zona de referencia
       referencia: 'centro',             // la zona cuyo reloj marca el bloque
       hora: 13,                         // dónde empieza el bloque (0 a 23, de media en media hora)
       trabajo: [9, 17],                 // el horario laboral de todas las zonas
       alCambiar: ({ hora, enHorario, zonas }) => {},
       alCrear: ({ hora, zonas }) => {},   // al crear la invitación
     });
     e.ir(12.5);   e.mejor();   e.crear();   e.cambiar();
   Qué cambia qué: los colores de las zonas y los del cielo están al principio de
   encuentro.css (--en-noche, --en-alba, --en-dia, --en-ocaso); los resortes, juntos
   en MUELLES; las zonas, en ZONAS. Sin nombres de ciudades ni mapas: son carriles.
   Sin dependencias; el tiempo sale de requestAnimationFrame y timers, y no hay
   azar: la página y el vídeo coinciden.
   ===================================================================== */
(function () {
  'use strict';

  /* ── utilidades ───────────────────────────────────────────────────── */
  const mq = matchMedia('(prefers-reduced-motion: reduce)');
  const quieto = () => mq.matches;
  const lim = (v, a, b) => Math.max(a, Math.min(b, v));
  const mod = (v, n) => ((v % n) + n) % n;
  const suave = p => p < .5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const dos = n => String(n).padStart(2, '0');
  // la hora decimal (13.5) como «13:30»
  const hhmm = h => { const m = Math.round(mod(h, 24) * 60); return dos(Math.floor(m / 60) % 24) + ':' + dos(m % 60); };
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
    return { easing: 'linear(' + out.join(', ') + ')', duration: Math.round(t * 1000) };
  }
  const MUELLES = {
    brota: muelle(320, 19),            // lo que aparece: la franja, el sello
    cifra: muelle(420, 28),            // la cifra grande al rodar
    pulso: muelle(560, 15),            // el tic del bloque
  };
  // los resortes que siguen al bloque (rigidez y amortiguación)
  const SIGUE = { arrastre: [520, 36], teclas: [420, 32], mejor: [150, 17] };

  /* ── las zonas: cada una con su desfase respecto a la de referencia ──── */
  const ZONAS = [
    { id: 'oeste', nombre: 'Zona oeste', des: -3, color: '--en-coral' },
    { id: 'centro', nombre: 'Zona centro', des: 0, color: '--en-azul' },
    { id: 'este', nombre: 'Zona este', des: 2, color: '--en-ciruela' },
    { id: 'lejana', nombre: 'Zona lejana', des: 10, color: '--en-violeta' },
  ];
  const ICO = {
    ok: '<svg viewBox="0 0 24 24"><path d="m6 12.6 4.2 4.2 8-9"/></svg>',
    borde: '<svg viewBox="0 0 24 24"><path d="M5 17h14M8 17a4 4 0 0 1 8 0M12 6.5v2.6M5.6 10.8l1.8 1.5M18.4 10.8l-1.8 1.5"/></svg>',
    noche: '<svg viewBox="0 0 24 24"><path d="M19.5 14.2A7.8 7.8 0 0 1 9.8 4.5a7.8 7.8 0 1 0 9.7 9.7z"/></svg>',
  };
  const TXT = { ok: 'En horario', noche: 'Durmiendo' };

  const hex = c => { c = c.trim().replace('#', ''); if (c.length === 3) c = c.replace(/./g, '$&$&'); return [0, 2, 4].map(i => parseInt(c.slice(i, i + 2), 16)); };
  const mezcla = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
  const rgb = c => 'rgb(' + c.join(',') + ')';

  function Encuentro(raiz, opciones) {
    const o = Object.assign({ zonas: ZONAS, referencia: 'centro', hora: 13, trabajo: [9, 17], alCambiar: null, alCrear: null }, opciones || {});
    const zonas = o.zonas;
    const ref = zonas.find(z => z.id === o.referencia) || zonas[0];
    const [T0, T1] = o.trabajo;
    const tarjeta = raiz.querySelector('.en-tarjeta');
    const malla = raiz.querySelector('[data-malla]');
    const eje = raiz.querySelector('[data-eje]');
    const carrilesEl = raiz.querySelector('[data-carriles]');
    const capa = raiz.querySelector('[data-capa]');
    const bloque = raiz.querySelector('[data-bloque]');
    const franja = raiz.querySelector('[data-franja]');
    const etHora = raiz.querySelector('[data-et-hora]');
    const etNota = raiz.querySelector('[data-et-nota]');
    const cuentaEl = raiz.querySelector('[data-cuenta]');
    const restoEl = raiz.querySelector('[data-resto]');
    const btnMejor = raiz.querySelector('[data-mejor]');
    const btnCrear = raiz.querySelector('[data-crear]');
    const btnCopiar = raiz.querySelector('[data-copiar]');
    const btnCambiar = raiz.querySelector('[data-cambiar]');
    const invita = raiz.querySelector('.en-invita');
    const carta = raiz.querySelector('[data-carta]');
    const cartaS = raiz.querySelector('[data-carta-s]');
    const celdasEl = raiz.querySelector('[data-celdas]');
    const avisoEl = raiz.querySelector('[data-aviso]');
    raiz.style.setProperty('--en-muelle', muelle(360, 17).easing);
    const anuncia = t => { avisoEl.textContent = ''; setTimeout(() => { avisoEl.textContent = t; }, 30); };

    /* ── el cielo de cada carril: noche, alba, día y ocaso en un degradado ── */
    const css = getComputedStyle(document.documentElement);
    const col = n => hex(css.getPropertyValue(n));
    const C = { noche: col('--en-noche'), hondo: col('--en-noche-h'), alba: col('--en-alba'), dia: col('--en-dia'), ocaso: col('--en-ocaso') };
    function cielo(h) {
      h = mod(h, 24);
      const hondo = Math.max(0, 1 - Math.abs(mod(h + 12, 24) - 12 - 1.5) / 4.5);   // lo más oscuro, hacia la 1:30
      const noche = mezcla(C.noche, C.hondo, hondo);
      if (h < 5) return noche;
      if (h < 7.5) return mezcla(noche, C.alba, suave((h - 5) / 2.5));
      if (h < 9.5) return mezcla(C.alba, C.dia, suave((h - 7.5) / 2));
      if (h < 16.5) return C.dia;
      if (h < 18.5) return mezcla(C.dia, C.ocaso, suave((h - 16.5) / 2));
      if (h < 21) return mezcla(C.ocaso, mezcla(C.noche, C.hondo, 0), suave((h - 18.5) / 2.5));
      return noche;
    }

    /* ── los carriles ────────────────────────────────────────────────────── */
    const filas = zonas.map(z => {
      const el = document.createElement('div');
      el.className = 'en-carril'; el.style.setProperty('--zc', 'var(' + z.color + ')');
      const dif = z.des - ref.des;
      el.innerHTML =
        '<div class="en-et"><i></i><div><b>' + esc(z.nombre) + '</b><small>' + (z === ref ? 'zona de referencia' : (dif > 0 ? '+' : '−') + Math.abs(dif) + ' h') + '</small></div></div>' +
        '<div class="en-pista"></div>' +
        '<div class="en-pastilla" data-e="noche"><span class="en-p-ico"></span><div class="en-p-tx"><b><span data-h></span><em></em></b><i></i></div></div>';
      carrilesEl.appendChild(el);
      const pista = el.querySelector('.en-pista');
      // el degradado de día y noche, a media hora por tramo
      const stops = [];
      for (let a = 0; a <= 48; a++) stops.push(rgb(cielo(a / 2 + z.des - ref.des)) + ' ' + (a / 48 * 100).toFixed(2) + '%');
      pista.style.background = 'linear-gradient(90deg,' + stops.join(',') + ')';
      // el horario laboral (puede partirse al dar la vuelta al día)
      const s = mod(T0 - (z.des - ref.des), 24), len = T1 - T0;
      const trozos = s + len > 24 ? [[s, 24], [0, s + len - 24]] : [[s, s + len]];
      trozos.forEach(([a, b], i) => {
        const t = document.createElement('i');
        t.className = 'en-trabajo' + ((b - a) < 4 ? ' en-corta' : '');
        t.style.left = (a / 24 * 100) + '%'; t.style.width = ((b - a) / 24 * 100) + '%';
        if (trozos.length > 1 && i === 0 && (b - a) < len / 2) t.classList.add('en-corta');
        pista.insertBefore(t, pista.firstChild);
      });
      // una luna en lo más hondo de la noche de cada carril
      const luna = mod(1.5 - (z.des - ref.des), 24);
      if (luna > 1.2 && luna < 22.8) { const l = document.createElement('span'); l.className = 'en-luna'; l.style.left = (luna / 24 * 100) + '%'; l.innerHTML = ICO.noche; pista.appendChild(l); }
      // las horas locales, de tres en tres
      for (let lh = 0; lh < 24; lh += 3) {
        const a = mod(lh - (z.des - ref.des), 24);
        if (a < 1.2 || a > 22.8) continue;
        const t = document.createElement('span');
        t.className = 'en-tic'; t.textContent = dos(lh); t.style.left = (a / 24 * 100) + '%';
        pista.appendChild(t);
      }
      return { z, el, pista, marca: null, pastilla: el.querySelector('.en-pastilla'), ico: el.querySelector('.en-p-ico'), hora: el.querySelector('[data-h]'), dia: el.querySelector('em'), txt: el.querySelector('.en-p-tx i'), est: null };
    });
    // las marcas del bloque: un punto por carril, del color de su estado
    filas.forEach(f => { const m = document.createElement('span'); m.className = 'en-marca'; bloque.appendChild(m); f.marca = m; });
    // el eje de arriba: la hora de la zona de referencia
    eje.innerHTML = '<span class="en-eje-t">' + esc(ref.nombre) + '</span>';
    for (let h = 0; h <= 24; h += 3) { const s = document.createElement('span'); s.textContent = dos(h % 24 === 0 && h ? 24 : h); s.style.left = (h / 24 * 100) + '%'; if (h === 24) s.textContent = '24'; eje.appendChild(s); }

    /* ── el estado de cada zona para una hora de la referencia ───────────── */
    function estadoDe(f, t) {
      const loc = t + (f.z.des - ref.des), m = mod(loc + .5, 24);
      const e = m >= T0 + .5 && m <= T1 - .5 ? 'ok' : (m >= T0 - 2 && m < T0 + .5) || (m > T1 - .5 && m <= T1 + 4) ? 'borde' : 'noche';
      return { e, hora: mod(loc, 24), dia: Math.floor(loc / 24), txt: e === 'borde' ? (m < 12 ? 'Temprano' : 'Tarde') : TXT[e] };
    }
    const resumen = t => filas.map(f => estadoDe(f, t));
    const puntua = t => resumen(t).reduce((a, s) => a + (s.e === 'ok' ? 10 : s.e === 'borde' ? -1 : -4), 0);

    /* ── la posición del bloque: un resorte que sigue al objetivo ──────────── */
    let W = 0, hw = 30, bw = 30;
    let t = o.hora;                      // la hora (de media en media hora) a la que va el bloque
    const pos = { x: 0, v: 0, meta: 0, k: SIGUE.teclas[0], c: SIGUE.teclas[1] };
    let raf = 0, ultimo = 0, llegada = null, arrastre = null, anclado = false, creada = false, ocupado = false;
    const centroDe = tt => (tt + .5) * hw;
    function mide() {
      W = capa.clientWidth || 720; hw = W / 24; bw = Math.max(hw, 26);
      malla.style.setProperty('--en-hw', hw + 'px'); bloque.style.setProperty('--en-bw', bw + 'px');
      // cada marca se alinea con el centro de su carril
      const top = capa.getBoundingClientRect().top + (parseFloat(getComputedStyle(bloque).top) || 0);
      filas.forEach(f => { const r = f.pista.getBoundingClientRect(); f.marca.style.top = (r.top + r.height / 2 - top) + 'px'; });
      pos.x = pos.meta = centroDe(t); pos.v = 0;
      if (franjaVisible) ponFranja(franjaVisible.a, franjaVisible.b, true);
      pinta();
    }
    function pinta() {
      const cx = pos.x;
      bloque.style.transform = 'translateX(' + (cx - bw / 2).toFixed(2) + 'px)';
    }
    function avanza(dt) {
      for (let r = dt; r > 0;) {
        const h = Math.min(r, 1 / 240);
        pos.v += (pos.k * (pos.meta - pos.x) - pos.c * pos.v) * h;
        pos.x += pos.v * h;
        r -= h;
      }
    }
    function bucle(ts) {
      const dt = Math.min(.05, (ts - ultimo) / 1000 || .016); ultimo = ts;
      avanza(dt); pinta();
      if (Math.abs(pos.v) < .4 && Math.abs(pos.meta - pos.x) < .25) {
        pos.x = pos.meta; pos.v = 0; pinta(); raf = 0;
        if (llegada) { const l = llegada; llegada = null; l(); }
        return;
      }
      raf = requestAnimationFrame(bucle);
    }
    function mueve(tipo) {
      const [k, c] = SIGUE[tipo]; pos.k = k; pos.c = c;
      if (quieto()) { pos.x = pos.meta = centroDe(t); pos.v = 0; pinta(); if (llegada) { const l = llegada; llegada = null; l(); } return; }
      pos.meta = centroDe(t);
      if (!raf) { ultimo = performance.now(); raf = requestAnimationFrame(bucle); }
    }

    /* ── poner la hora: pastillas, cuenta y etiqueta ──────────────────────── */
    let cuentaAct = -1;
    function rueda(cont, a, dir) {
      // al arrastrar, los cambios llegan más deprisa de lo que rueda la cifra: si aún rueda la anterior, esta cambia de una vez
      const enVuelo = cont.children.length > 1;
      while (cont.children.length > 1) cont.firstElementChild.remove();
      const viejo = cont.firstElementChild;
      if (!viejo || viejo.textContent === String(a)) return;
      if (enVuelo || quieto()) { viejo.getAnimations().forEach(x => x.cancel()); viejo.className = ''; viejo.textContent = a; return; }
      const nuevo = document.createElement('span');
      nuevo.className = 'en-c-nuevo'; nuevo.textContent = a; cont.appendChild(nuevo);
      const s = dir >= 0 ? 1 : -1;
      // el movimiento lo hace el resorte; el cruce de opacidades es corto y parejo, para que nunca falte la cifra
      viejo.animate([{ transform: 'none' }, { transform: 'translateY(' + (-s * 100) + '%)' }], { duration: 260, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' });
      viejo.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, easing: 'linear', fill: 'forwards' });
      nuevo.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: 'linear', fill: 'backwards' });
      const an = nuevo.animate([{ transform: 'translateY(' + (s * 100) + '%)' }, { transform: 'none' }], { duration: MUELLES.cifra.duration, easing: MUELLES.cifra.easing });
      an.onfinish = () => { viejo.remove(); nuevo.className = ''; };
    }
    // una pequeña voltereta: a media vuelta se cambia el contenido
    function voltea(f, aplica) {
      if (quieto()) { aplica(); return; }
      f.pastilla.animate([{ transform: 'perspective(520px) rotateX(0)' }, { transform: 'perspective(520px) rotateX(88deg)', offset: .42 }, { transform: 'perspective(520px) rotateX(0)' }], { duration: 440, easing: 'cubic-bezier(.3,.1,.3,1)' });
      setTimeout(aplica, 440 * .42);
    }
    function ponEstado(f, s) {
      f.pastilla.dataset.e = s.e;
      f.ico.innerHTML = ICO[s.e];
      f.txt.textContent = s.txt;
      f.marca.style.setProperty('--ec', s.e === 'ok' ? 'var(--en-ok)' : s.e === 'borde' ? 'var(--en-ambar)' : 'var(--en-gris)');
    }
    function ponHora(inicial) {
      const r = resumen(t);
      let ok = 0, noche = 0, borde = 0;
      r.forEach((s, i) => {
        const f = filas[i];
        if (s.e === 'ok') ok++; else if (s.e === 'borde') borde++; else noche++;
        f.hora.textContent = hhmm(s.hora);
        f.dia.textContent = s.dia < 0 ? 'ayer' : s.dia > 0 ? 'mañana' : '';
        if (inicial) { f.est = s.e; ponEstado(f, s); }
        else if (s.e !== f.est) { f.est = s.e; voltea(f, () => ponEstado(f, s)); }
        else f.txt.textContent = s.txt;
      });
      // la cuenta grande rueda; debajo, lo que falta
      rueda(cuentaEl.querySelector('.en-c'), ok, ok >= cuentaAct ? 1 : -1);
      cuentaAct = ok;
      const partes = [];
      if (noche) partes.push(noche + (noche === 1 ? ' durmiendo' : ' durmiendo'));
      if (borde) partes.push(borde + (borde === 1 ? ' a deshoras' : ' a deshoras'));
      restoEl.textContent = partes.length ? partes.join(' · ') : 'Todas en horario';
      etHora.textContent = hhmm(t) + ' – ' + hhmm(t + 1);
      const tx = hhmm(t) + ' a ' + hhmm(t + 1) + ' en ' + ref.nombre.toLowerCase() + '. ' + ok + ' de ' + zonas.length + ' en horario.';
      bloque.setAttribute('aria-valuenow', t); bloque.setAttribute('aria-valuetext', tx);
      if (o.alCambiar) o.alCambiar({ hora: t, enHorario: ok, zonas: r.map((s, i) => ({ id: zonas[i].id, estado: s.e, hora: hhmm(s.hora) })) });
    }
    // un tic en la etiqueta y en las marcas cada vez que el bloque salta de media hora
    function tic() {
      if (quieto()) return;
      const et = bloque.querySelector('.en-b-et');
      et.animate([{ transform: 'translate(-50%,-100%) scale(1)' }, { transform: 'translate(-50%,-100%) scale(1.12)', offset: .35 }, { transform: 'translate(-50%,-100%) scale(1)' }], { duration: MUELLES.pulso.duration * .45, easing: 'ease-out' });
    }
    function ir(nt, tipo, silencioso) {
      nt = lim(Math.round(nt * 2) / 2, 0, 23);
      if (nt === t && tipo !== 'forzar') return;
      const cambio = nt !== t;
      t = nt;
      ponHora(false); if (cambio && !silencioso) tic();
      mueve(tipo === 'forzar' ? 'teclas' : tipo || 'teclas');
    }

    /* ── arrastrar: ratón, dedo o teclado ────────────────────────────────── */
    const tDesdeX = x => (x / hw - .5);
    bloque.addEventListener('pointerdown', e => {
      if (anclado || e.button) return;
      e.preventDefault();
      bloque.setPointerCapture(e.pointerId);
      const r = bloque.getBoundingClientRect();
      arrastre = { dx: e.clientX - (r.left + r.width / 2), id: e.pointerId };
      bloque.classList.add('agarrado');
      quitaFranja();
    });
    bloque.addEventListener('pointermove', e => {
      if (!arrastre || e.pointerId !== arrastre.id) return;
      const x = e.clientX - arrastre.dx - capa.getBoundingClientRect().left;
      ir(tDesdeX(x), 'arrastre');
    });
    const suelta = e => { if (!arrastre || (e && e.pointerId !== arrastre.id)) return; arrastre = null; bloque.classList.remove('agarrado'); anuncia(hhmm(t) + ' en la zona de referencia, ' + cuentaAct + ' de ' + zonas.length + ' en horario.'); };
    bloque.addEventListener('pointerup', suelta);
    bloque.addEventListener('pointercancel', suelta);
    bloque.addEventListener('lostpointercapture', () => suelta(null));
    // pulsar en un carril lleva allí el bloque y sigue como arrastre
    carrilesEl.addEventListener('pointerdown', e => {
      const p = e.target.closest('.en-pista');
      if (!p || anclado || e.button) return;
      quitaFranja();
      const x = e.clientX - capa.getBoundingClientRect().left;
      ir(tDesdeX(x), 'arrastre');
      arrastre = { dx: 0, id: e.pointerId };
      bloque.classList.add('agarrado');
      try { bloque.setPointerCapture(e.pointerId); } catch (_) { /* sin captura, sigue sin arrastre */ }
    });
    bloque.addEventListener('keydown', e => {
      if (anclado) return;
      const paso = e.shiftKey ? 2 : .5;
      let nt = null;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') nt = t - paso;
      else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') nt = t + paso;
      else if (e.key === 'PageDown') nt = t - 3;
      else if (e.key === 'PageUp') nt = t + 3;
      else if (e.key === 'Home') nt = 0;
      else if (e.key === 'End') nt = 23;
      if (nt === null) return;
      e.preventDefault(); quitaFranja();
      ir(nt, 'teclas');
    });

    /* ── la mejor hora ──────────────────────────────────────────────────── */
    let franjaVisible = null;
    function ponFranja(a, b, quieta) {
      franjaVisible = { a, b };
      franja.style.left = (a * hw + hw / 2 - bw / 2 - 5) + 'px';
      franja.style.width = ((b - a) * hw + bw + 10) + 'px';
      if (quieta) { franja.style.opacity = '1'; return; }
      if (quieto()) { franja.style.opacity = '1'; return; }
      franja.animate([{ opacity: 0, transform: 'scale(.8)' }, { opacity: 1, transform: 'none' }], { duration: MUELLES.brota.duration, easing: MUELLES.brota.easing, fill: 'forwards' });
      franja.style.opacity = '1';
    }
    function quitaFranja() {
      if (!franjaVisible) return;
      franjaVisible = null;
      franja.getAnimations().forEach(a => a.cancel());
      if (quieto()) { franja.style.opacity = '0'; return; }
      franja.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, fill: 'forwards' }).onfinish = () => { franja.getAnimations().forEach(a => a.cancel()); franja.style.opacity = '0'; };
    }
    function mejor() {
      if (anclado || ocupado) return;
      const pts = [];
      let m = -1e9;
      for (let x = 0; x <= 23; x += .5) { const s = puntua(x); pts.push([x, s]); m = Math.max(m, s); }
      // las franjas contiguas con la mejor puntuación; se elige la más cercana al bloque
      const ranges = [];
      pts.forEach(([x, s]) => { if (s !== m) return; const u = ranges[ranges.length - 1]; if (u && x - u[1] === .5) u[1] = x; else ranges.push([x, x]); });
      ranges.sort((p, q) => Math.abs((p[0] + p[1]) / 2 - t) - Math.abs((q[0] + q[1]) / 2 - t));
      const [a, b] = ranges[0];
      const destino = Math.round((a + b) / 2 * 2) / 2;
      quitaFranja();
      setTimeout(() => ponFranja(a, b), 40);
      llegada = () => {
        tic();
        etNota.textContent = 'Mejor hora';
        const g = franja.querySelector('span'); void g;
        setTimeout(() => { etNota.textContent = ''; }, 1500);
        anuncia('Mejor hora: ' + hhmm(t) + ', ' + cuentaAct + ' de ' + zonas.length + ' en horario.');
      };
      if (destino === t) { llegada(); llegada = null; return; }
      ir(destino, 'mejor', true);
    }

    /* ── la invitación: el bloque baja convertido en tarjeta ───────────────── */
    let escribe = 0;
    function textoCelda(s) { const dif = s.dia; return { rango: hhmm(s.hora) + ' – ' + hhmm(s.hora + 1), nota: s.txt + (dif ? ' · ' + (dif < 0 ? 'ayer' : 'mañana') : '') }; }
    function rellena() {
      const r = resumen(t);
      celdasEl.innerHTML = zonas.map((z, i) => '<li class="en-celda" style="--zc:var(' + z.color + ')" data-e="' + r[i].e + '"><span class="en-celda-z"><i></i>' + esc(z.nombre) + '</span><span class="en-celda-h"></span><span class="en-celda-e">' + esc(textoCelda(r[i]).nota) + '</span></li>').join('');
      cartaS.textContent = hhmm(t) + ' – ' + hhmm(t + 1) + ' · hora de ' + ref.nombre.toLowerCase();
      return r.map(s => textoCelda(s).rango);
    }
    function vuela(de, a, fin, inverso) {
      const tr = tarjeta.getBoundingClientRect();
      const el = document.createElement('div');
      el.className = 'en-vuelo';
      el.innerHTML = '<b>Reunión de equipo</b><div class="en-v-cs">' + zonas.map(z => '<i style="--zc:var(' + z.color + ')"></i>').join('') + '</div>';
      tarjeta.appendChild(el);
      const R = r => ({ x: r.left - tr.left, y: r.top - tr.top, w: r.width, h: r.height });
      const p0 = R(de), p1 = R(a);
      const dur = quieto() ? 0 : 640, k = 150, c = 19;
      let p = 0, v = 0, ultimo = null, vivo = true;
      const pon = q => {
        const x = p0.x + (p1.x - p0.x) * q, y = p0.y + (p1.y - p0.y) * q, w = p0.w + (p1.w - p0.w) * q, h = p0.h + (p1.h - p0.h) * q;
        el.style.width = Math.max(1, w) + 'px'; el.style.height = Math.max(1, h) + 'px';
        el.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)';
        // de bloque (borde de tinta, translúcido) a tarjeta (borde suave, opaca); el título y las celdas aparecen a media vuelta
        const qq = lim(inverso ? 1 - q : q, 0, 1), anillo = 100 - 86 * qq;
        el.style.borderRadius = (15 + 7 * qq) + 'px';
        el.style.boxShadow = '0 0 0 2px color-mix(in srgb, var(--en-tinta) ' + anillo.toFixed(0) + '%, transparent), 0 ' + (14 + 18 * Math.sin(Math.PI * qq)).toFixed(0) + 'px ' + (22 + 14 * Math.sin(Math.PI * qq)).toFixed(0) + 'px -16px rgba(var(--en-sombra), .5)';
        el.style.opacity = String(lim(.5 + .5 * Math.min(1, qq * 1.8), 0, 1));
        el.firstChild.style.opacity = String(lim((qq - .45) / .4, 0, 1));
        el.lastChild.style.opacity = String(lim((qq - .6) / .35, 0, 1));
      };
      pon(0);
      if (!dur) { el.remove(); fin(); return; }
      const paso = ts => {
        if (!vivo) return;
        if (ultimo === null) ultimo = ts;
        const dt = Math.min(.04, (ts - ultimo) / 1000); ultimo = ts;
        for (let r = dt; r > 0;) { const h = Math.min(r, 1 / 240); v += (k * (1 - p) - c * v) * h; p += v * h; r -= h; }
        pon(p);
        if (Math.abs(1 - p) < .012 && Math.abs(v) < .35) { vivo = false; el.remove(); fin(); return; }
        requestAnimationFrame(paso);
      };
      requestAnimationFrame(paso);
    }
    function tecleaCeldas(rangos) {
      const celdas = Array.from(celdasEl.children);
      const mi = ++escribe;
      let hechas = 0;
      celdas.forEach((cel, i) => {
        const h = cel.querySelector('.en-celda-h'), txt = rangos[i];
        if (quieto()) { h.textContent = txt; hechas++; return; }
        let ini = null, n = 0;
        setTimeout(() => {
          if (mi !== escribe) return;
          cel.classList.add('escribiendo');
          const paso = ts => {
            if (mi !== escribe) return;
            if (ini === null) ini = ts;
            n = Math.min(txt.length, Math.floor((ts - ini) / 1000 * 32));
            h.textContent = txt.slice(0, n);
            if (n < txt.length) requestAnimationFrame(paso);
            else { cel.classList.remove('escribiendo'); if (++hechas === celdas.length) acaba(); }
          };
          requestAnimationFrame(paso);
        }, i * 260);
      });
      if (quieto()) acaba();
      function acaba() { if (mi === escribe) { carta.classList.add('lista'); anuncia('Invitación creada: ' + rangos.map((r, i) => zonas[i].nombre + ' ' + r).join('. ')); } }
    }
    function crear() {
      if (creada || ocupado) return;
      ocupado = true; creada = true; anclado = true;
      quitaFranja();
      bloque.classList.add('anclado'); bloque.setAttribute('tabindex', '-1');
      btnMejor.disabled = true; btnCrear.disabled = true;
      const rangos = rellena();
      carta.classList.remove('lista');
      const de = bloque.getBoundingClientRect(), a = carta.getBoundingClientRect();
      vuela(de, a, () => {
        invita.classList.add('hay');
        ocupado = false;
        tecleaCeldas(rangos);
        if (o.alCrear) o.alCrear({ hora: t, zonas: zonas.map((z, i) => ({ id: z.id, rango: rangos[i] })) });
      });
    }
    function cambiar() {
      if (!creada || ocupado) return;
      ocupado = true; escribe++;
      const de = carta.getBoundingClientRect(), a = bloque.getBoundingClientRect();
      invita.classList.remove('hay'); carta.classList.remove('lista');
      vuela(de, a, () => {
        creada = false; anclado = false; ocupado = false;
        bloque.classList.remove('anclado'); bloque.setAttribute('tabindex', '0');
        btnMejor.disabled = false; btnCrear.disabled = false;
        bloque.focus({ preventScroll: true });
        anuncia('Bloque libre otra vez.');
      }, true);
    }
    function copiar() {
      const lineas = ['Reunión de equipo'].concat(Array.from(celdasEl.children).map((c, i) => zonas[i].nombre + ': ' + c.querySelector('.en-celda-h').textContent));
      try { navigator.clipboard && navigator.clipboard.writeText(lineas.join('\n')).catch(() => {}); } catch (_) { /* el portapapeles puede estar bloqueado */ }
      const sp = btnCopiar.querySelector('span'), svg = btnCopiar.querySelector('svg'), antes = svg.innerHTML;
      svg.innerHTML = '<path d="m5.5 12.6 4.2 4.2 9-9.6"/>'; sp.textContent = 'Copiado';
      btnCopiar.classList.add('hecho');
      setTimeout(() => { svg.innerHTML = antes; sp.textContent = 'Copiar'; btnCopiar.classList.remove('hecho'); }, 1500);
      anuncia('Invitación copiada.');
    }
    btnMejor.addEventListener('click', mejor);
    btnCrear.addEventListener('click', crear);
    btnCambiar.addEventListener('click', cambiar);
    btnCopiar.addEventListener('click', copiar);

    /* ── arranque y medidas ─────────────────────────────────────────────── */
    if (window.ResizeObserver) new ResizeObserver(mide).observe(capa); else window.addEventListener('resize', mide);
    ponHora(true);
    mide();
    (document.fonts && document.fonts.ready || Promise.resolve()).then(mide);

    return { ir: x => ir(x, 'teclas'), mejor, crear, cambiar, hora: () => t };
  }

  window.Encuentro = Encuentro;
  document.querySelectorAll('[data-encuentro]').forEach(r => { r.encuentro = Encuentro(r); });
})();
