/* =====================================================================
   Sintonía · Moxen
   Una ventana de ajustes completa, con sus detalles bien resueltos. La
   barra lateral tiene un resalte que se desliza con un resorte entre
   las secciones. En «Apariencia», elegir un tema (Claro, Oscuro o
   Auto) no lo cambia de golpe: nace una copia de toda la ventana con
   el tema nuevo y se revela en un círculo que crece desde la miniatura
   que pulsaste, con un anillo de luz en el borde. Las seis muestras de
   acento recolorean interruptores, resalte, enlaces y la malla del
   fondo con una transición de color (las variables están registradas
   con @property). Los interruptores tienen resorte y el pulgar se
   estira al pulsarlo y al viajar; uno maestro pliega a sus hijos; el
   deslizador «Tamaño del texto» escala una vista previa en vivo; y
   cada cambio hace aparecer la píldora «Guardando…» que se resuelve
   en «Guardado ✓» con el ✓ dibujándose.

     const s = Sintonia(document.querySelector('[data-sintonia]'), {
       onGuarda: ajustes => fetch(…),   // una promesa; recibe todos los ajustes
       reinicio: 0,                      // ms sin tocar nada para volver solo al inicio (0: no vuelve)
       guardaTras: 350, listoMs: 1800,   // ms hasta guardar tras un cambio / ms que se ve «Guardado»
     });
     s.reinicia(true);   s.ajustes();

   Todo se maneja con el teclado: flechas en la barra lateral, los
   temas, las muestras y los controles segmentados; Espacio en los
   interruptores. El tema inicial es oscuro; con ?tema=claro en la URL
   (o data-tema="claro" en <html>) arranca en claro. Qué cambia qué:
   --sn-acento (+ -2 y -texto) es el acento; --sn-m1..m3, la malla del
   fondo; --sn-vidrio, la ventana. Sin dependencias.
   ===================================================================== */
(function () {
  'use strict';

  /* ── resortes ─────────────────────────────────────────────────────── */
  const resorte = (x, k, c) => ({ x, v: 0, meta: x, k, c });
  function avanza(r, h) { r.v += (r.k * (r.meta - r.x) - r.c * r.v) * h; r.x += r.v * h; }

  // un resorte convertido en curva CSS linear(): lo usan las transiciones de CSS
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

  // los acentos: base, tono claro y el tono del texto en cada tema (con contraste suficiente)
  const ACENTOS = {
    indigo: { nombre: 'Índigo', a: '#5b5bf0', b: '#8a8aff', oscuro: '#a5a5ff', claro: '#4040d0' },
    azul: { nombre: 'Azul', a: '#2f7cf0', b: '#6aa6ff', oscuro: '#8ab8ff', claro: '#1a5cc8' },
    coral: { nombre: 'Coral', a: '#ee6a3f', b: '#ff9a72', oscuro: '#ff9670', claro: '#b8441a' },
    ambar: { nombre: 'Ámbar', a: '#e8a317', b: '#f5c451', oscuro: '#f0bd4a', claro: '#8f5a00' },
    rosa: { nombre: 'Rosa', a: '#e5527f', b: '#f58aa8', oscuro: '#ff8fae', claro: '#b8264f' },
    grafito: { nombre: 'Grafito', a: '#6b6b78', b: '#9a9aa6', oscuro: '#c9c9d2', claro: '#3a3a46' },
  };
  const SECCIONES = {
    general: ['General', 'Lo básico de tu espacio.'],
    apariencia: ['Apariencia', 'Cómo se ve todo, a tu manera.'],
    avisos: ['Avisos', 'Qué te contamos y por dónde.'],
    privacidad: ['Privacidad', 'Quién ve qué, y cómo te cuidamos.'],
  };

  function Sintonia(raiz, opciones) {
    const o = Object.assign({ onGuarda: null, reinicio: 0, guardaTras: 350, minimoGuarda: 650, listoMs: 1800 }, opciones);
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const oscuroSistema = matchMedia('(prefers-color-scheme: dark)');
    const $ = s => raiz.querySelector(s), $$ = s => Array.from(raiz.querySelectorAll(s));
    const anima = (el, f, opts) => reduce ? null : el.animate(f, opts);
    raiz.style.setProperty('--sn-muelle', muelle(190, 16));

    const relojes = new Set();
    const luego = (fn, ms) => { const id = setTimeout(() => { relojes.delete(id); fn(); }, ms); relojes.add(id); return id; };
    const espera = ms => new Promise(listo => luego(listo, ms));

    /* ── el estado, y sus valores iniciales (a los que vuelve reinicia()) ── */
    const tabs = $$('.sn-tab'), paneles = $$('.sn-panel');
    const interruptores = $$('.sn-sw');
    const inicial = document.documentElement.dataset.tema === 'claro' ? 'claro' : 'oscuro';
    const ajustes = {
      seccion: tabs.find(t => t.getAttribute('aria-selected') === 'true').dataset.sec,
      modo: inicial, acento: 'indigo', tam: +$('#sn-tam').value, nombre: $('#sn-nombre').value,
      idioma: 'es', visibilidad: 'todos',
      sw: interruptores.map(s => s.getAttribute('aria-checked') === 'true'),
    };
    const base = JSON.parse(JSON.stringify(ajustes));
    let resueltoActual = inicial;
    raiz.dataset.tema = inicial;

    /* ── el resalte de la barra lateral: cuatro resortes (x, y, ancho, alto) ── */
    const nav = $('[data-nav]'), resalte = $('.sn-resalte');
    const rx = resorte(0, 190, 19), ry = resorte(0, 190, 19), rw = resorte(0, 170, 18), rh = resorte(0, 170, 18);
    let rafR = 0, previoR = 0, restoR = 0, primeraVez = true;
    function pintaResalte() {
      resalte.style.transform = 'translate(' + rx.x.toFixed(2) + 'px,' + ry.x.toFixed(2) + 'px)';
      resalte.style.width = Math.max(0, rw.x).toFixed(2) + 'px'; resalte.style.height = Math.max(0, rh.x).toFixed(2) + 'px';
    }
    function metaResalte(salta) {
      const t = tabs.find(x => x.getAttribute('aria-selected') === 'true');
      if (!t || !t.offsetWidth) return;
      rx.meta = t.offsetLeft; ry.meta = t.offsetTop; rw.meta = t.offsetWidth; rh.meta = t.offsetHeight;
      if (salta || reduce || primeraVez) { [rx, ry, rw, rh].forEach(r => { r.x = r.meta; r.v = 0; }); pintaResalte(); primeraVez = false; }
      else if (!rafR) { previoR = 0; rafR = requestAnimationFrame(cuadroR); }
    }
    function cuadroR(ms) {
      rafR = 0;
      const dt = previoR ? Math.min(.05, (ms - previoR) / 1000) : 0; previoR = ms; restoR += dt;
      const rs = [rx, ry, rw, rh];
      while (restoR >= 1 / 120) { rs.forEach(r => avanza(r, 1 / 120)); restoR -= 1 / 120; }
      pintaResalte();
      if (rs.some(r => Math.abs(r.v) > .05 || Math.abs(r.meta - r.x) > .05)) rafR = requestAnimationFrame(cuadroR);
      else { rs.forEach(r => { r.x = r.meta; r.v = 0; }); pintaResalte(); }
    }
    new ResizeObserver(() => metaResalte(true)).observe(nav);

    /* ── cambiar de sección ─────────────────────────────────────────── */
    const titulo = $('[data-titulo]'), sub = $('[data-sub]');
    function seccion(id, foco) {
      if (id === ajustes.seccion && !primeraVez) { if (foco) tabs.find(t => t.dataset.sec === id).focus(); return; }
      const viejo = paneles.find(p => p.dataset.sec === ajustes.seccion), nuevo = paneles.find(p => p.dataset.sec === id);
      ajustes.seccion = id;
      tabs.forEach(t => { const on = t.dataset.sec === id; t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1; if (on && foco) t.focus(); });
      metaResalte();
      if (viejo && viejo !== nuevo) {
        viejo.inert = true; viejo.classList.remove('is-activo');
        if (reduce) viejo.hidden = true;
        else viejo.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150, fill: 'forwards' }).onfinish = () => { viejo.hidden = true; viejo.getAnimations().forEach(x => x.cancel()); };
      }
      nuevo.hidden = false; nuevo.inert = false; nuevo.classList.add('is-activo');
      nuevo.getAnimations().forEach(x => x.cancel());
      Array.from(nuevo.children).forEach((el, k) => anima(el, [{ opacity: 0, transform: 'translateY(18px)' }, { opacity: 1, transform: 'none' }], { duration: 650, delay: 90 + k * 75, easing: 'cubic-bezier(.22, 1, .36, 1)', fill: 'backwards' }));
      const [t, s] = SECCIONES[id];
      if (titulo.textContent !== t) {
        titulo.textContent = t; sub.textContent = s;
        [titulo, sub].forEach((el, k) => anima(el, [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 480, delay: k * 50, easing: 'cubic-bezier(.22, 1, .36, 1)' }));
      }
      interaccion();
    }
    tabs.forEach(t => {
      t.addEventListener('click', () => seccion(t.dataset.sec));
      t.addEventListener('keydown', e => {
        const i = tabs.indexOf(t), d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
        let j = i;
        if (d) j = (i + d + tabs.length) % tabs.length; else if (e.key === 'Home') j = 0; else if (e.key === 'End') j = tabs.length - 1; else return;
        e.preventDefault(); seccion(tabs[j].dataset.sec, true);
      });
    });

    /* ── la píldora de guardado ─────────────────────────────────────── */
    const pildora = $('[data-estado]'), eg = $('.sn-e-guarda'), el_ = $('.sn-e-listo');
    let relojGuarda = 0, relojEstado = 0;
    function anchos() { pildora.style.setProperty('--wg', eg.scrollWidth + 'px'); pildora.style.setProperty('--wl', el_.scrollWidth + 'px'); }
    function muestra(s) {
      pildora.classList.toggle('is-guarda', s === 'guarda'); pildora.classList.toggle('is-listo', s === 'listo');
      if (s === 'guarda') pildora.style.setProperty('--w', (eg.scrollWidth) + 'px');
      else if (s === 'listo') pildora.style.setProperty('--w', (el_.scrollWidth) + 'px');
    }
    function guarda() {
      clearTimeout(relojEstado);
      muestra('guarda');
      const datos = instantanea();
      Promise.all([Promise.resolve().then(() => o.onGuarda ? o.onGuarda(datos) : null), espera(reduce ? 120 : o.minimoGuarda)])
        .then(() => { muestra('listo'); relojEstado = luego(() => muestra(null), o.listoMs); }, () => muestra(null));
    }
    // cada cambio programa un guardado; si sigues cambiando, espera
    function cambio() {
      clearTimeout(relojGuarda);
      relojGuarda = luego(guarda, o.guardaTras);
      interaccion();
    }

    /* ── los interruptores (el pulgar se estira) y el maestro ───────── */
    const maestro = $('[data-maestro]'), hijos = $('[data-hijos]'), maestroSw = $('[data-maestro-sw]'), maestroD = $('[data-maestro-d]');
    function pliega(on, anim) {
      maestro.classList.toggle('is-plegado', !on);
      hijos.inert = !on;
      const panelAv = maestro.closest('.sn-panel'), sec = panelAv.querySelector('[data-sec-grupo]');
      panelAv.classList.toggle('is-apagado', !on); if (sec) sec.inert = !on;
      maestroD.textContent = on ? 'Elige por dónde te avisamos.' : 'Todo en silencio, por ahora.';
      if (anim) {
        anima(maestroD, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 400, easing: 'cubic-bezier(.22, 1, .36, 1)' });
        if (on) hijos.querySelectorAll('.sn-fila').forEach((f, k) => anima(f, [{ opacity: 0, transform: 'translateY(-12px)' }, { opacity: 1, transform: 'none' }], { duration: 600, delay: 120 + k * 70, easing: 'cubic-bezier(.22, 1, .36, 1)', fill: 'backwards' }));
      }
    }
    function pon(sw, on, anim) {
      if ((sw.getAttribute('aria-checked') === 'true') === on) return;
      sw.setAttribute('aria-checked', String(on));
      if (anim && !reduce) { sw.classList.remove('is-cambia'); void sw.offsetWidth; sw.classList.add('is-cambia'); luego(() => sw.classList.remove('is-cambia'), 700); }
      if (sw === maestroSw) pliega(on, anim);
    }
    interruptores.forEach(sw => {
      sw.addEventListener('click', () => { pon(sw, sw.getAttribute('aria-checked') !== 'true', true); cambio(); });
      const fila = sw.closest('[data-fila]');
      if (fila) fila.addEventListener('click', e => { if (!e.target.closest('.sn-sw') && !e.target.closest('a')) sw.click(); });
    });

    /* ── los controles segmentados (idioma, visibilidad) ────────────── */
    function segmentos(seg, clave) {
      const bs = Array.from(seg.querySelectorAll('button'));
      seg.style.setProperty('--n', bs.length);
      const pinta = v => { bs.forEach((b, i) => { const on = b.dataset.v === v; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; if (on) seg.style.setProperty('--i', i); }); };
      pinta(ajustes[clave]);
      bs.forEach(b => {
        b.addEventListener('click', () => { if (ajustes[clave] === b.dataset.v) return; ajustes[clave] = b.dataset.v; pinta(b.dataset.v); cambio(); });
        b.addEventListener('keydown', e => {
          const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
          if (!d) return;
          e.preventDefault(); const n = bs[(bs.indexOf(b) + d + bs.length) % bs.length]; n.click(); n.focus();
        });
      });
      return pinta;
    }
    const pintaIdioma = segmentos($('[data-seg="idioma"]'), 'idioma'), pintaVis = segmentos($('[data-seg="visibilidad"]'), 'visibilidad');

    /* ── el nombre ──────────────────────────────────────────────────── */
    const nombre = $('#sn-nombre');
    nombre.addEventListener('input', () => { ajustes.nombre = nombre.value; cambio(); });

    /* ── el acento ──────────────────────────────────────────────────── */
    const nombreAc = $('[data-nombre-ac]'), muestras = $$('.sn-ac');
    function aplicaAcento(el, id) {
      const a = ACENTOS[id], claro = (el.dataset.tema === 'claro');
      el.style.setProperty('--sn-acento', a.a); el.style.setProperty('--sn-acento-2', a.b); el.style.setProperty('--sn-acento-texto', claro ? a.claro : a.oscuro);
    }
    function eligeAcento(id, anim) {
      ajustes.acento = id;
      aplicaAcento(raiz, id);
      muestras.forEach(m => { const on = m.dataset.ac === id; m.setAttribute('aria-checked', String(on)); m.tabIndex = on ? 0 : -1; });
      nombreAc.textContent = ACENTOS[id].nombre;
      if (anim) {
        anima(nombreAc, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 380, easing: 'cubic-bezier(.22, 1, .36, 1)' });
        const m = muestras.find(x => x.dataset.ac === id);
        anima(m, [{ transform: 'scale(.82)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }], { duration: 520, easing: 'cubic-bezier(.34, 1.56, .64, 1)' });
      }
    }
    muestras.forEach(m => {
      m.addEventListener('click', () => { if (ajustes.acento !== m.dataset.ac) { eligeAcento(m.dataset.ac, true); cambio(); } });
      m.addEventListener('keydown', e => {
        const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        if (!d) return;
        e.preventDefault(); const n = muestras[(muestras.indexOf(m) + d + muestras.length) % muestras.length]; n.click(); n.focus();
      });
    });

    /* ── el tamaño del texto: la vista previa se escala en vivo ─────── */
    const rango = $('#sn-tam'), valor = $('[data-valor]'), vista = $('[data-vista]');
    function pintaTam() {
      const v = +rango.value, f = (v - +rango.min) / (+rango.max - +rango.min);
      rango.style.setProperty('--p', 'calc(14px + (100% - 28px) * ' + f.toFixed(4) + ')');
      vista.style.setProperty('--sn-texto', (v / 100).toFixed(2));
      valor.textContent = v + ' %'; rango.setAttribute('aria-valuetext', v + ' %');
    }
    rango.addEventListener('input', () => { ajustes.tam = +rango.value; pintaTam(); cambio(); });
    $$('[data-nada]').forEach(a => a.addEventListener('click', e => e.preventDefault()));

    /* ── el tema: una copia con el tema nuevo se revela en círculo ──── */
    const temas = $$('.sn-tema');
    const resuelve = modo => modo === 'auto' ? (oscuroSistema.matches ? 'oscuro' : 'claro') : modo;
    let reveal = null;
    function cambiaTema(nuevo, desde) {
      if (nuevo === resueltoActual) return;
      resueltoActual = nuevo;
      if (reveal) reveal.fin();
      if (reduce || !raiz.animate) { raiz.dataset.tema = nuevo; aplicaAcento(raiz, ajustes.acento); return; }
      // el círculo nace en el punto pulsado y crece hasta cubrir la esquina más lejana
      const r = raiz.getBoundingClientRect();
      const x = desde ? desde.x - r.left : r.width / 2, y = desde ? desde.y - r.top : r.height / 2;
      const R = Math.hypot(Math.max(x, r.width - x), Math.max(y, r.height - y)) + 20;
      const sitio = 'position:absolute;left:' + (r.left + scrollX) + 'px;top:' + (r.top + scrollY) + 'px;width:' + r.width + 'px;height:' + r.height + 'px';
      // una copia de toda la ventana, ya con el tema nuevo y el estado final
      const clon = raiz.cloneNode(true);
      clon.classList.add('sn-clon'); clon.removeAttribute('data-sintonia'); clon.dataset.tema = nuevo;
      clon.setAttribute('aria-hidden', 'true'); clon.inert = true;
      clon.querySelectorAll('[id]').forEach(e => e.removeAttribute('id'));
      clon.querySelectorAll('[tabindex]').forEach(e => e.removeAttribute('tabindex'));
      const copias = clon.querySelectorAll('input');
      $$('input').forEach((inp, i) => { copias[i].value = inp.value; });
      clon.querySelectorAll('.sn-panel').forEach(p => { p.hidden = p.dataset.sec !== ajustes.seccion; p.style.opacity = ''; });
      const cr = clon.querySelector('.sn-resalte');
      cr.style.transform = 'translate(' + rx.meta + 'px,' + ry.meta + 'px)'; cr.style.width = rw.meta + 'px'; cr.style.height = rh.meta + 'px';
      aplicaAcento(clon, ajustes.acento);
      clon.style.cssText += ';' + sitio;
      // el anillo de luz que va en el borde del círculo
      const onda = document.createElement('div');
      onda.className = 'sn-onda'; onda.style.cssText = sitio + ';--cx:' + x + 'px;--cy:' + y + 'px';
      document.body.append(clon, onda);
      const opts = { duration: 1000, easing: 'cubic-bezier(.55, .02, .15, 1)', fill: 'forwards' };
      const circulo = rad => 'circle(' + rad + 'px at ' + x + 'px ' + y + 'px)';
      const a = clon.animate([{ clipPath: circulo(0) }, { clipPath: circulo(R) }], opts);
      const b = onda.animate([{ '--sn-r': '0px', opacity: 1 }, { '--sn-r': R + 'px', opacity: 0 }], opts);
      // al terminar, el tema nuevo pasa a la ventana de verdad y la copia desaparece
      const fin = () => { a.onfinish = null; raiz.dataset.tema = nuevo; aplicaAcento(raiz, ajustes.acento); clon.remove(); onda.remove(); reveal = null; };
      a.onfinish = fin;
      reveal = { fin: () => { a.cancel(); b.cancel(); fin(); } };
    }
    function eligeModo(modo, desde) {
      if (modo === ajustes.modo) return;
      ajustes.modo = modo;
      temas.forEach(t => { const on = t.dataset.modo === modo; t.setAttribute('aria-checked', String(on)); t.tabIndex = on ? 0 : -1; });
      cambiaTema(resuelve(modo), desde);
    }
    const centroDe = el => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
    temas.forEach(t => {
      t.addEventListener('click', () => { if (ajustes.modo !== t.dataset.modo) { eligeModo(t.dataset.modo, centroDe(t.querySelector('.sn-mini'))); cambio(); } });
      t.addEventListener('keydown', e => {
        const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        if (!d) return;
        e.preventDefault(); const n = temas[(temas.indexOf(t) + d + temas.length) % temas.length]; n.click(); n.focus();
      });
    });
    // «Auto» sigue al sistema: si cambia, la ventana también (con la misma revelación)
    const siguiendo = () => { if (ajustes.modo === 'auto') cambiaTema(resuelve('auto'), null); };
    if (oscuroSistema.addEventListener) oscuroSistema.addEventListener('change', siguiendo);

    /* ── lo que se guarda ───────────────────────────────────────────── */
    function instantanea() {
      return {
        seccion: ajustes.seccion, tema: ajustes.modo, acento: ajustes.acento, tamanoTexto: ajustes.tam, nombre: ajustes.nombre,
        idioma: ajustes.idioma, visibilidad: ajustes.visibilidad,
        interruptores: interruptores.map(s => ({ id: s.getAttribute('aria-labelledby'), on: s.getAttribute('aria-checked') === 'true' })),
      };
    }

    /* ── volver al principio: solo, tras un rato sin tocar nada ─────── */
    let relojInactivo = 0;
    const difiere = conSeccion => {
      const sw = interruptores.map(s => s.getAttribute('aria-checked') === 'true');
      return (conSeccion && ajustes.seccion !== base.seccion) || ajustes.modo !== base.modo || ajustes.acento !== base.acento || ajustes.tam !== base.tam || ajustes.nombre !== base.nombre ||
        ajustes.idioma !== base.idioma || ajustes.visibilidad !== base.visibilidad || sw.some((v, i) => v !== base.sw[i]);
    };
    const botonReset = $('[data-restablece]');
    function interaccion() {
      botonReset.setAttribute('aria-disabled', String(!difiere(false)));
      clearTimeout(relojInactivo);
      if (o.reinicio > 0 && difiere(true)) relojInactivo = luego(() => reinicia(true), o.reinicio);
    }
    raiz.addEventListener('pointerdown', () => { clearTimeout(relojInactivo); });
    raiz.addEventListener('keydown', () => { clearTimeout(relojInactivo); });
    botonReset.addEventListener('click', () => {
      if (botonReset.getAttribute('aria-disabled') === 'true') return;
      botonReset.classList.remove('is-gira'); void botonReset.offsetWidth; botonReset.classList.add('is-gira');
      reinicia(false); cambio();
    });
    // vuelve a los valores de partida (y, si se pide, a la sección de partida)
    function reinicia(conSeccion) {
      clearTimeout(relojInactivo); clearTimeout(relojGuarda);
      if (conSeccion) seccion(base.seccion);
      interruptores.forEach((s, i) => pon(s, base.sw[i], true));
      ajustes.idioma = base.idioma; pintaIdioma(base.idioma); ajustes.visibilidad = base.visibilidad; pintaVis(base.visibilidad);
      nombre.value = base.nombre; ajustes.nombre = base.nombre;
      rango.value = base.tam; ajustes.tam = base.tam; pintaTam();
      if (ajustes.acento !== base.acento) eligeAcento(base.acento, true);
      if (ajustes.modo !== base.modo) {
        const t = temas.find(x => x.dataset.modo === base.modo);
        eligeModo(base.modo, t && t.offsetParent ? centroDe(t.querySelector('.sn-mini')) : null);
      }
      if (conSeccion) muestra(null);
      botonReset.setAttribute('aria-disabled', 'true');
    }

    /* ── al empezar ─────────────────────────────────────────────────── */
    aplicaAcento(raiz, ajustes.acento);
    pintaTam();
    temas.forEach(t => { const on = t.dataset.modo === ajustes.modo; t.setAttribute('aria-checked', String(on)); t.tabIndex = on ? 0 : -1; });
    pliega(maestroSw.getAttribute('aria-checked') === 'true', false);
    paneles.forEach(p => { const on = p.dataset.sec === ajustes.seccion; p.hidden = !on; p.inert = !on; p.classList.toggle('is-activo', on); });
    { const [t, s] = SECCIONES[ajustes.seccion]; titulo.textContent = t; sub.textContent = s; }
    metaResalte(true);
    anchos();
    if (document.fonts) document.fonts.ready.then(() => { metaResalte(true); anchos(); });

    return { reinicia, ajustes: instantanea, seccion };
  }

  window.Sintonia = Sintonia;
})();
