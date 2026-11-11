/* =====================================================================
   Salvoconducto · Moxen
   El panel «Compartir» de un documento, visto desde el enlace: quién entra, con qué permiso, hasta cuándo, con o
   sin contraseña, y las solicitudes de acceso que esperan respuesta. Lo que decide el enlace se lee de un vistazo
   en un sello de lacre.

   · El sello resume el alcance (restringido, cualquiera con el enlace, público). Al cambiarlo, la moneda GIRA y
     enseña su cara nueva: dos caras con backface-visibility, la oculta se pinta antes del giro y un resorte la
     asienta con un pequeño rebote. Cada alcance tiene su lacre: burdeos (cerrado), topo (con el enlace) y crema
     (abierto). Un anillo de texto sobre el borde dice qué es, y el permiso se lee bajo el símbolo.
   · El permiso (ver, comentar, editar) y el alcance son pastillas que se deslizan con dos resortes, uno por borde:
     el que va delante corre y el de atrás se estira, así que la pastilla se alarga y se encoge al moverse.
   · «Caduca» abre una regla de 30 días: una aguja con detentes por día (los ticks de al lado se levantan como en un
     dock) que se arrastra o se mueve con ← → (Mayús: de 7 en 7). La fecha se imprime en el sello como una banda
     de tinta; al soltar la aguja se ESTAMPA de nuevo con un golpe. La contraseña deja caer un candadito sobre él.
   · «Solicitudes de acceso» se despliega: aprobar hace volar el avatar hasta la lista de miembros (con la fila
     que se abre para recibirlo); rechazar desliza la fila hacia fuera y la cierra. «Copiar enlace» dibuja un ✓
     burdeos y barre el enlace con una selección de color.

   Montaje (se inicia con la llamada de index.html; el HTML de esta demo es la plantilla):
     const s = Salvoconducto(document.querySelector('[data-salvoconducto]'), {
       alCambiar: ({ alcance, permiso, caduca, dias, clave }) => {},   // cada vez que algo del enlace cambia
       alCopiar: ({ enlace }) => {},                                   // «Copiar enlace»
       alResolver: ({ id, aprobada, rol }) => {},                      // una solicitud se aprueba o se rechaza
     });
     s.estado();  s.reinicia();

   Qué cambia qué: ALCANCES y PERMISOS (más abajo) son los textos y los símbolos del sello; los lacres y todos los
   colores, al principio de salvoconducto.css (--sv-burdeos es lo que se pulsa y el lacre cerrado; --sv-arena, el
   fondo). «Hoy» es fijo (17 de octubre) para que la página y el vídeo coincidan: sin Date y con resortes propios.
   ===================================================================== */
(function () {
  'use strict';

  const mq = matchMedia('(prefers-reduced-motion: reduce)');
  const quieto = () => mq.matches;
  const lim = (v, a, b) => Math.max(a, Math.min(b, v));
  const mulberry32 = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const h = (tag, clase, texto) => { const e = document.createElement(tag); if (clase) e.className = clase; if (texto != null) e.textContent = texto; return e; };

  /* Un resorte convertido en curva `linear()`: sirve para CSS y para Web Animations. */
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

  /* ── fechas: «hoy» es fijo, así no hace falta Date ─────────────────── */
  const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const MESES_L = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const LARGO = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const HOY = { d: 17, m: 9 };
  function en(dias) {
    let d = HOY.d + dias, m = HOY.m;
    while (d > LARGO[m % 12]) { d -= LARGO[m % 12]; m++; }
    return { d, m: m % 12 };
  }
  const corta = f => f.d + ' ' + MESES[f.m];
  const larga = f => f.d + ' de ' + MESES_L[f.m];

  /* ── los símbolos (de línea, 24 × 24) ─────────────────────────────── */
  const IC = {
    candado: '<rect x="5" y="10.5" width="14" height="9.5" rx="2.6"/><path d="M8.2 10.5V8a3.8 3.8 0 0 1 7.6 0v2.5"/>',
    enlace: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
    globo: '<circle cx="12" cy="12" r="8.3"/><path d="M3.8 12h16.4M12 3.7c2.3 2.4 3.4 5.2 3.4 8.3s-1.1 5.9-3.4 8.3c-2.3-2.4-3.4-5.2-3.4-8.3S9.7 6.1 12 3.7z"/>',
    ojo: '<path d="M2.8 12S6.2 5.8 12 5.8 21.2 12 21.2 12 17.8 18.2 12 18.2 2.8 12 2.8 12z"/><circle cx="12" cy="12" r="2.7"/>',
    burbuja: '<path d="M5 6.5h14a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5h-7l-4.2 3v-3H5A1.5 1.5 0 0 1 3.5 15V8A1.5 1.5 0 0 1 5 6.5z"/>',
    lapiz: '<path d="M5 19l3.6-.9L19 7.7a2.3 2.3 0 0 0-3.2-3.2L5.4 14.9z"/><path d="m14 6.3 3.7 3.7"/>',
    reloj: '<circle cx="12" cy="12" r="8.3"/><path d="M12 7.4V12l3 2"/>',
  };
  const ic = (k, c) => '<svg' + (c ? ' class="' + c + '"' : '') + ' viewBox="0 0 24 24" aria-hidden="true">' + IC[k] + '</svg>';

  /* ── lo que dice el sello según el alcance y el permiso ─────────── */
  const ALCANCES = [
    { id: 'restringido', nombre: 'Restringido', corto: 'Restringido', glifo: 'candado', ayuda: 'Solo la lista de miembros.', desc: 'Solo entran quienes están en la lista de miembros, con su cuenta.', anillo: 'ENLACE RESTRINGIDO · SOLO MIEMBROS · CON CUENTA · ', enlace: 'ejemplo.dev/d/guia-de-estilo', rol: 'MIEMBROS' },
    { id: 'enlace', nombre: 'Cualquiera con el enlace', corto: 'Con el enlace', glifo: 'enlace', ayuda: 'Quien tenga el enlace.', desc: 'Entra cualquiera que tenga el enlace, sin necesidad de iniciar sesión.', anillo: 'CUALQUIERA CON EL ENLACE · SIN CUENTA · ', enlace: 'ejemplo.dev/s/7f3a-92kq' },
    { id: 'publico', nombre: 'Público en la web', corto: 'Público', glifo: 'globo', ayuda: 'Todo el mundo.', desc: 'Cualquiera puede encontrarlo en la web y abrirlo.', anillo: 'PÚBLICO EN LA WEB · VISIBLE PARA TODOS · ', enlace: 'ejemplo.dev/p/guia-de-estilo' },
  ];
  const PERMISOS = [
    { id: 'ver', nombre: 'Ver', icono: 'ojo', sello: 'LECTURA', chip: 'Lectura', ayuda: 'Puede leer, sin tocar nada.' },
    { id: 'comentar', nombre: 'Comentar', icono: 'burbuja', sello: 'COMENTARIOS', chip: 'Comentarios', ayuda: 'Puede leer y dejar comentarios.' },
    { id: 'editar', nombre: 'Editar', icono: 'lapiz', sello: 'EDICIÓN', chip: 'Edición', ayuda: 'Puede cambiar el contenido.' },
  ];

  /* ── el sello: una cara en SVG (el lacre, el anillo de texto, el símbolo, la banda de la fecha y el candado) ── */
  function lacre() {
    // el borde del lacre no es un círculo: 17 lóbulos suaves y un poco de irregularidad, siempre los mismos
    const r = mulberry32(61), n = 17, ph = r() * 6.28, pts = [];
    for (let i = 0; i < 150; i++) {
      const a = i / 150 * Math.PI * 2;
      const rad = 103 + 3.3 * Math.sin(n * a + ph) + 2.1 * Math.sin(5 * a + ph * 1.7) + 1.3 * Math.sin(11 * a + ph * .6);
      pts.push((120 + rad * Math.cos(a)).toFixed(1) + ' ' + (120 + rad * Math.sin(a)).toFixed(1));
    }
    return 'M' + pts.join('L') + 'Z';
  }
  const LACRE = lacre();
  let ID = 0;
  function svgCara(a, e) {
    const id = 'svc' + (++ID);
    const G = ALCANCES[a].glifo;
    const glifo = '<g transform="translate(120 104) scale(2.05) translate(-12 -12)" stroke-linecap="round" stroke-linejoin="round" fill="none" stroke-width="1.9">' + IC[G] + '</g>';
    return '<svg class="sv-svg" viewBox="0 0 240 240" aria-hidden="true">' +
      '<defs>' +
        '<radialGradient id="' + id + 'c" cx=".36" cy=".28" r=".95"><stop offset="0" style="stop-color:var(--cera-1)"/><stop offset=".58" style="stop-color:var(--cera-2)"/><stop offset="1" style="stop-color:var(--cera-3)"/></radialGradient>' +
        '<radialGradient id="' + id + 'b" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#fff" stop-opacity=".5"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>' +
        '<path id="' + id + 'a" d="M46 120a74 74 0 1 1 148 0a74 74 0 1 1-148 0"/>' +
      '</defs>' +
      '<path class="sv-lacre" d="' + LACRE + '" fill="url(#' + id + 'c)"/>' +
      '<path class="sv-lacre-filo" d="' + LACRE + '" fill="none"/>' +
      '<circle class="sv-aro-s" cx="121" cy="121.2" r="92" fill="none"/><circle class="sv-aro-l" cx="120" cy="120" r="92" fill="none"/>' +
      '<circle class="sv-aro-s" cx="121" cy="121" r="64" fill="none"/><circle class="sv-aro-l" cx="120" cy="120" r="64" fill="none"/>' +
      '<text class="sv-anillo sv-t-s" dy="1.1" dx=".8"><textPath href="#' + id + 'a" textLength="462" lengthAdjust="spacing">' + ALCANCES[a].anillo + '</textPath></text>' +
      '<text class="sv-anillo sv-t-l"><textPath href="#' + id + 'a" textLength="462" lengthAdjust="spacing">' + ALCANCES[a].anillo + '</textPath></text>' +
      '<g class="sv-glifo-s" transform="translate(1.1 1.4)">' + glifo + '</g><g class="sv-glifo-l">' + glifo + '</g>' +
      '<text class="sv-rol sv-t-s" x="121" y="153.4" text-anchor="middle" data-rol-s></text><text class="sv-rol sv-t-l" x="120" y="152" text-anchor="middle" data-rol></text>' +
      '<ellipse cx="84" cy="62" rx="52" ry="26" transform="rotate(-30 84 62)" fill="url(#' + id + 'b)" opacity=".55"/>' +
      '<g transform="translate(120 188) rotate(-6)" class="sv-fecha"><g class="sv-fecha-a">' +
        '<circle class="sv-tinta" r="30" cx="0" cy="0"/>' +
        '<rect class="sv-banda" x="-66" y="-16" width="132" height="32" rx="7"/><rect class="sv-banda-i" x="-62" y="-12" width="124" height="24" rx="4.5"/>' +
        '<text class="sv-fecha-t" x="0" y="5" text-anchor="middle" data-fecha-t></text></g></g>' +
      '<g transform="translate(176 60)" class="sv-candado"><g class="sv-candado-a">' +
        '<path class="sv-cand-aro" d="M-8.5 -2V-8a8.5 8.5 0 0 1 17 0V-2" transform="translate(0 2)"/><rect class="sv-cand-cuerpo" x="-14" y="0" width="28" height="22" rx="6"/><circle class="sv-cand-ojo" cx="0" cy="9.5" r="3"/><path class="sv-cand-ojo" d="M0 11v5" stroke-width="3" stroke-linecap="round"/></g></g>' +
      '</svg>';
  }

  /* ── los avatares son formas, nunca caras ──────────────────────────── */
  const FORMAS = { circulo: 'sv-av-circulo', cuadro: 'sv-av-cuadro', rombo: 'sv-av-rombo', triangulo: 'sv-av-triangulo', mitad: 'sv-av-mitad' };

  function Salvoconducto(raiz, opciones) {
    const op = Object.assign({ alCambiar: null, alCopiar: null, alResolver: null }, opciones);
    const $ = (s, r) => (r || raiz).querySelector(s);
    const $$ = (s, r) => Array.from((r || raiz).querySelectorAll(s));
    const el = {
      sello: $('[data-sello]'), giro: $('[data-giro]'), moneda: $('[data-moneda]'), sombraSello: $('[data-sombra-sello]'), caras: $$('[data-cara]'),
      nombre: $('[data-alcance-nombre]'), desc: $('[data-alcance-desc]'), chips: $('[data-chips]'), ayudaAlcance: $('[data-alcance-ayuda]'),
      ayudaPermiso: $('[data-permiso-ayuda]'), filaPermiso: $('[data-fila-permiso]'), ayudaCaduca: $('[data-caduca-ayuda]'), ayudaClave: $('[data-clave-ayuda]'), chipClave: $('[data-clave-chip]'),
      miembros: $('[data-miembros]'), nMiembros: $('[data-n-miembros]'), vivo: $('[data-vivo]'),
      intCaduca: $('[data-int="caduca"]'), intClave: $('[data-int="clave"]'),
      reglaCaja: $('[data-regla-caja]'), regla: $('[data-regla]'), pista: $('[data-regla-pista]'), ticks: $('[data-ticks]'), aguja: $('[data-aguja]'), agujaTxt: $('[data-aguja-txt]'),
      solic: $('[data-solic]'), solicN: $('[data-solic-n]'), solicT: $('[data-solic-t]'), solicCaja: $('[data-solic-caja]'), pedidos: $('[data-pedidos]'),
      enlace: $('[data-enlace]'), enlaceT: $('[data-enlace-t]'), copiar: $('[data-copiar]'), copiarT: $('[data-copiar-t]'), reinicia: $('[data-reinicia]'),
      tarjeta: $('.sv-tarjeta'),
    };
    const EASE_GIRO = muelle(105, 11.5), EASE_POP = muelle(420, 20), EASE_SUAVE = muelle(220, 24);
    raiz.style.setProperty('--sv-muelle', muelle(380, 18));
    raiz.style.setProperty('--sv-muelle-suave', muelle(200, 24));

    const est = { alcance: 0, permiso: 0, caduca: false, dias: 7, clave: false, pendientes: 2 };
    const plantillaPedidos = el.pedidos.innerHTML, plantillaMiembros = el.miembros.innerHTML;
    let timers = [], girado = 0, activa = 0, copiadoId = 0, estampadoDias = 7;
    const tarda = (f, ms) => { const id = setTimeout(f, ms); timers.push(id); return id; };
    const anuncia = t => { el.vivo.textContent = ''; setTimeout(() => { el.vivo.textContent = t; }, 30); };
    const notifica = () => { if (op.alCambiar) op.alCambiar({ alcance: ALCANCES[est.alcance].id, permiso: PERMISOS[est.permiso].id, caduca: est.caduca, dias: est.dias, clave: est.clave }); };
    const anima = (e, kf, o) => (quieto() || !e.animate) ? null : e.animate(kf, o);

    /* ── el motor de resortes: un solo bucle para todo lo que tiene masa ─ */
    const motores = new Set();
    let raf = 0, tPrev = 0;
    function mueveMotor(m) { motores.add(m); if (!raf) { tPrev = 0; raf = requestAnimationFrame(tick); } }
    function tick(t) {
      raf = 0;
      const dt = tPrev ? Math.min(.034, Math.max(.001, (t - tPrev) / 1000)) : 1 / 60;
      tPrev = t;
      motores.forEach(m => { if (!m.paso(dt)) motores.delete(m); });
      if (motores.size) raf = requestAnimationFrame(tick);
    }
    function integra(s, dt) {
      const n = Math.ceil(dt * 240), hh = dt / n;
      for (let i = 0; i < n; i++) { s.v += (s.k * (s.t - s.x) - s.c * s.v) * hh; s.x += s.v * hh; }
      return Math.abs(s.t - s.x) > .2 || Math.abs(s.v) > 2;
    }

    /* ── el sello ─────────────────────────────────────────────────── */
    function pintaCara(fi) {
      const cara = el.caras[fi];
      cara.innerHTML = svgCara(est.alcance, est);
      cara.dataset.alcance = ALCANCES[est.alcance].id;
      textoCara(fi);
    }
    function textoCara(fi) {
      const cara = el.caras[fi], a = ALCANCES[est.alcance];
      const rol = est.alcance === 0 ? a.rol : PERMISOS[est.permiso].sello;
      cara.querySelectorAll('[data-rol], [data-rol-s]').forEach(t => { t.textContent = rol; });
      const f = en(est.dias);
      cara.querySelectorAll('[data-fecha-t]').forEach(t => { t.textContent = 'CADUCA ' + corta(f).toUpperCase(); });
      cara.toggleAttribute('data-fecha', est.caduca);
      cara.toggleAttribute('data-clave', est.clave);
    }
    const caraViva = () => el.caras[activa];
    function gira() {
      const sig = 1 - activa;
      pintaCara(sig);
      const de = girado, a = girado + 180;
      girado = a; activa = sig;
      el.moneda.style.transform = 'rotateY(' + a + 'deg)';
      if (quieto()) return;
      el.moneda.animate([{ transform: 'rotateY(' + de + 'deg)' }, { transform: 'rotateY(' + a + 'deg)' }], { duration: 1000, easing: EASE_GIRO });
      // la moneda se levanta al girar y su sombra se achica y se aclara
      el.giro.animate([{ transform: 'translateY(0) scale(1)' }, { transform: 'translateY(-9px) scale(1.09)', offset: .38 }, { transform: 'translateY(0) scale(1)' }], { duration: 1000, easing: 'cubic-bezier(.35,0,.3,1)' });
      el.sombraSello.animate([{ transform: 'translateX(-50%) scale(1)', opacity: 1 }, { transform: 'translateX(-50%) scale(.72)', opacity: .5, offset: .38 }, { transform: 'translateX(-50%) scale(1)', opacity: 1 }], { duration: 1000, easing: 'cubic-bezier(.35,0,.3,1)' });
    }
    function estampa() {
      const f = caraViva().querySelector('.sv-fecha-a');
      if (!f) return;
      anima(f, [
        { transform: 'scale(1.9) rotate(-14deg)', opacity: 0 },
        { transform: 'scale(.94) rotate(2deg)', opacity: 1, offset: .38 },
        { transform: 'scale(1) rotate(0)', opacity: 1 },
      ], { duration: 520, easing: EASE_POP });
      const t = f.querySelector('.sv-tinta');
      if (t) anima(t, [{ transform: 'scale(.5)', opacity: .5 }, { transform: 'scale(2.7)', opacity: 0 }], { duration: 700, easing: 'cubic-bezier(.2,.7,.3,1)' });
      // un golpecito de todo el sello
      anima(el.giro, [{ transform: 'translateY(0) scale(1)' }, { transform: 'translateY(3px) scale(.975)', offset: .3 }, { transform: 'translateY(0) scale(1)' }], { duration: 420, easing: EASE_SUAVE });
    }
    function cae() {
      const c = caraViva().querySelector('.sv-candado-a');
      if (!c) return;
      anima(c, [
        { transform: 'translateY(-84px) rotate(28deg) scale(1.25)', opacity: 0 },
        { transform: 'translateY(0) rotate(-6deg) scale(1)', opacity: 1, offset: .46 },
        { transform: 'translateY(-9px) rotate(3deg) scale(1)', opacity: 1, offset: .64 },
        { transform: 'translateY(0) rotate(0) scale(1)', opacity: 1 },
      ], { duration: 780, easing: 'cubic-bezier(.4,0,.5,1)' });
      anima(el.giro, [{ transform: 'translateY(0) scale(1)' }, { transform: 'translateY(2px) scale(.985)', offset: .46 }, { transform: 'translateY(0) scale(1)' }], { duration: 780, easing: EASE_SUAVE });
    }
    function quitaCandado(fin) {
      const c = caraViva().querySelector('.sv-candado-a');
      const a = c && anima(c, [{ transform: 'translateY(0) rotate(0)', opacity: 1 }, { transform: 'translateY(-46px) rotate(22deg)', opacity: 0 }], { duration: 360, easing: 'cubic-bezier(.5,0,.8,.5)' });
      if (a) { a.onfinish = fin; } else fin();
    }

    /* ── el resumen de la izquierda ───────────────────────────────── */
    function textoAlcance() {
      const a = ALCANCES[est.alcance];
      if (el.nombre.textContent === a.nombre) return;
      swap(el.nombre, a.nombre); swap(el.desc, a.desc);
    }
    function swap(e, texto) {
      if (e.textContent === texto) return;
      if (quieto()) { e.textContent = texto; return; }
      const a = e.animate([{ opacity: 1, transform: 'translateY(0)' }, { opacity: 0, transform: 'translateY(-6px)' }], { duration: 140, easing: 'ease-in' });
      a.onfinish = () => { e.textContent = texto; e.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'translateY(0)' }], { duration: 300, easing: EASE_SUAVE }); };
    }
    function chipsDeseados() {
      const l = [];
      if (est.alcance > 0) l.push({ k: 'permiso', t: PERMISOS[est.permiso].chip, i: PERMISOS[est.permiso].icono });
      if (est.caduca) l.push({ k: 'caduca', t: 'Hasta ' + corta(en(est.dias)), i: 'reloj' });
      if (est.clave) l.push({ k: 'clave', t: 'Contraseña', i: 'candado' });
      if (!l.length) l.push({ k: 'vacio', t: 'Sin límite de tiempo ni contraseña', i: null });
      return l;
    }
    function pintaChips() {
      const deseados = chipsDeseados();
      const actuales = $$('.sv-chip', el.chips);
      actuales.forEach(c => {
        const d = deseados.find(x => x.k === c.dataset.k);
        if (!d) {
          if (c.dataset.sale) return;
          c.dataset.sale = '1';
          // se quita con un timer (no con onfinish): así también ocurre aunque el reloj de la página esté controlado desde fuera
          anima(c, [{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(.7)', opacity: 0 }], { duration: 200, easing: 'ease-in', fill: 'forwards' });
          setTimeout(() => c.remove(), quieto() ? 0 : 210);
        } else {
          const t = c.querySelector('.sv-chip-t');
          if (t.textContent !== d.t) { t.textContent = d.t; anima(c, [{ transform: 'scale(1)' }, { transform: 'scale(1.08)', offset: .35 }, { transform: 'scale(1)' }], { duration: 380, easing: EASE_POP }); }
        }
      });
      deseados.forEach(d => {
        if (actuales.some(c => c.dataset.k === d.k && !c.dataset.sale)) return;
        const c = h('li', 'sv-chip' + (d.k === 'vacio' ? ' sv-chip-vacio' : ''));
        c.dataset.k = d.k;
        c.innerHTML = (d.i ? ic(d.i) : '') + '<span class="sv-chip-t"></span>';
        c.querySelector('.sv-chip-t').textContent = d.t;
        el.chips.appendChild(c);
        anima(c, [{ transform: 'scale(.6)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: 520, easing: EASE_POP });
      });
    }
    function pintaAyudas() {
      const a = ALCANCES[est.alcance];
      swap(el.ayudaAlcance, a.ayuda);
      const ap = est.alcance === 0 ? 'Los miembros usan el suyo.' : PERMISOS[est.permiso].ayuda;
      swap(el.ayudaPermiso, ap);
      swap(el.ayudaCaduca, est.caduca ? 'El ' + larga(en(est.dias)) + ' · en ' + est.dias + (est.dias === 1 ? ' día' : ' días') : 'Nunca');
      swap(el.ayudaClave, est.clave ? 'Se pide al abrir el enlace' : 'Sin contraseña');
    }
    function pintaEnlace() { swap(el.enlaceT, ALCANCES[est.alcance].enlace); }

    /* ── las pastillas elásticas (alcance y permiso) ─────────────────── */
    function segmento(caja, items, inicial, alElegir, opc) {
      const past = h('i', 'sv-pastilla'); caja.appendChild(past);
      const btns = items.map((it, i) => {
        const b = h('button', 'sv-seg-b'); b.type = 'button'; b.setAttribute('role', 'radio');
        b.innerHTML = (it.icono ? ic(it.icono) : '') + '<span></span>';
        b.querySelector('span').textContent = it.nombre;
        caja.appendChild(b);
        b.addEventListener('click', () => elige(i, true));
        b.addEventListener('keydown', e => {
          const n = items.length;
          let d = 0;
          if (e.key === 'ArrowRight' || e.key === 'ArrowDown') d = 1; else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') d = -1; else return;
          e.preventDefault(); const j = (sel + d + n) % n; btns[j].focus(); elige(j, true);
        });
        return b;
      });
      let sel = inicial;
      // dos bordes, dos resortes: el que va delante corre y el de atrás se queda estirado
      const P = { l: { x: 0, v: 0, t: 0, k: 300, c: 30 }, r: { x: 0, v: 0, t: 0, k: 300, c: 30 }, base: 1, ancho: 1 };
      function mide() { const b = btns[sel]; return { l: b.offsetLeft, r: b.offsetLeft + b.offsetWidth }; }
      function pinta() {
        const w = Math.max(10, P.r.x - P.l.x);
        past.style.width = w + 'px';
        past.style.transform = 'translateX(' + P.l.x + 'px) scaleY(' + (1 - lim(w / P.base - 1, -.2, .6) * .2).toFixed(3) + ')';
      }
      const motor = { paso(dt) { const a = integra(P.l, dt), b = integra(P.r, dt); pinta(); return a || b; } };
      function va(inmediato) {
        const m = mide(); P.base = m.r - m.l;
        const hacia = m.l >= P.l.t ? 1 : -1;
        P.l.t = m.l; P.r.t = m.r;
        const [kRapido, kLento] = opc.elastica ? [440, 110] : [300, 240];
        const par = k => [k, 2 * Math.sqrt(k) * (opc.elastica ? .66 : .82)];
        const delante = hacia > 0 ? P.r : P.l, detras = hacia > 0 ? P.l : P.r;
        [delante.k, delante.c] = par(kRapido); [detras.k, detras.c] = par(kLento);
        if (inmediato || quieto()) { P.l.x = m.l; P.r.x = m.r; P.l.v = P.r.v = 0; pinta(); } else mueveMotor(motor);
      }
      function marca() {
        btns.forEach((b, i) => { b.setAttribute('aria-checked', i === sel ? 'true' : 'false'); b.tabIndex = i === sel && !caja.dataset.apagado ? 0 : -1; });
      }
      function elige(i, usuario) {
        if (caja.dataset.apagado) return;
        if (i === sel && usuario) return;
        sel = i; marca(); va(false);
        if (usuario) alElegir(i);
      }
      function pon(i, inmediato) { sel = i; marca(); va(inmediato); }
      function apaga(si) {
        if (si) caja.dataset.apagado = '1'; else delete caja.dataset.apagado;
        btns.forEach(b => { b.disabled = !!si; });
        marca();
      }
      marca();
      if (window.ResizeObserver) new ResizeObserver(() => va(true)).observe(caja);
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => va(true));
      return { pon, apaga, btns };
    }
    const segAlcance = segmento($('[data-seg="alcance"]'), ALCANCES.map(a => ({ nombre: a.corto, icono: a.glifo })), 0, i => cambiaAlcance(i), { elastica: false });
    const segPermiso = segmento($('[data-seg="permiso"]'), PERMISOS, 0, i => cambiaPermiso(i), { elastica: true });
    segPermiso.apaga(true);

    function cambiaAlcance(i) {
      est.alcance = i;
      segPermiso.apaga(i === 0);
      gira(); textoAlcance(); pintaAyudas(); pintaChips(); pintaEnlace();
      anuncia('Alcance: ' + ALCANCES[i].nombre + '. ' + ALCANCES[i].desc);
      notifica();
    }
    function cambiaPermiso(i) {
      est.permiso = i;
      textoCara(activa); textoCara(1 - activa);
      const r = caraViva().querySelector('[data-rol]');
      if (r) anima(r.parentNode, [{ transform: 'scale(1)' }, { transform: 'scale(1.025)', offset: .4 }, { transform: 'scale(1)' }], { duration: 360, easing: EASE_POP });
      swap(el.ayudaPermiso, PERMISOS[i].ayuda); pintaChips();
      anuncia('Permiso del enlace: ' + PERMISOS[i].nombre);
      notifica();
    }

    /* ── los interruptores ──────────────────────────────────────────── */
    function conmuta(b, valor) { b.setAttribute('aria-checked', valor ? 'true' : 'false'); }
    el.intCaduca.addEventListener('click', () => poneCaduca(el.intCaduca.getAttribute('aria-checked') !== 'true', true));
    el.intClave.addEventListener('click', () => poneClave(el.intClave.getAttribute('aria-checked') !== 'true', true));
    function abre(caja, si) { si ? caja.setAttribute('data-abierto', '') : caja.removeAttribute('data-abierto'); caja.inert = !si; }

    function poneCaduca(si, usuario) {
      est.caduca = si; conmuta(el.intCaduca, si);
      abre(el.reglaCaja, si);
      textoCara(activa); textoCara(1 - activa);
      if (si) {
        estampadoDias = est.dias; posicionaAguja(true);
        tarda(estampa, quieto() ? 0 : 260);
        // la regla abre con la aguja ya en su sitio; se recoloca cuando termina de abrirse
        tarda(() => posicionaAguja(true), 560);
      }
      pintaAyudas(); pintaChips();
      anuncia(si ? 'El enlace caduca el ' + larga(en(est.dias)) : 'El enlace no caduca');
      if (usuario) notifica();
    }
    function poneClave(si, usuario) {
      est.clave = si; conmuta(el.intClave, si);
      el.chipClave.toggleAttribute('data-on', si);
      if (si) { textoCara(activa); textoCara(1 - activa); cae(); }
      else quitaCandado(() => { textoCara(activa); textoCara(1 - activa); });
      pintaAyudas(); pintaChips();
      anuncia(si ? 'El enlace pide contraseña' : 'El enlace ya no pide contraseña');
      if (usuario) notifica();
    }

    /* ── la regla de días ───────────────────────────────────────────── */
    const DIAS = 30, MARGEN = 48;
    const ticks = [];
    for (let d = 1; d <= DIAS; d++) {
      const t = h('i', 'sv-tick' + (d === 1 || d % 7 === 0 || d === DIAS ? ' sv-tick-m' : '')); t.style.left = ((d - 1) / (DIAS - 1) * 100) + '%';
      el.ticks.appendChild(t); ticks.push(t);
    }
    const ejes = h('div', 'sv-regla-ejes'); ejes.setAttribute('aria-hidden', 'true');
    [[1, '1 día'], [7, '1 sem.'], [14, '2 sem.'], [21, '3 sem.'], [30, '30 días']].forEach(([d, t]) => { const s = h('span', '', t); s.style.left = ((d - 1) / (DIAS - 1) * 100) + '%'; ejes.appendChild(s); });
    el.regla.appendChild(ejes);
    const ag = { x: 0, v: 0, t: 0, k: 1100, c: 58 };
    let anchoUtil = 0;
    const xDe = d => MARGEN + (d - 1) / (DIAS - 1) * anchoUtil;
    function mideRegla() { anchoUtil = Math.max(40, el.pista.clientWidth - 2 * MARGEN); el.regla.style.setProperty('--sv-m', MARGEN + 'px'); }
    function pintaAguja() {
      el.aguja.style.transform = 'translateX(' + ag.x.toFixed(2) + 'px)';
      // los ticks cercanos a la aguja se levantan, como en un dock
      for (let i = 0; i < ticks.length; i++) {
        const d = (xDe(i + 1) - ag.x) / (anchoUtil / (DIAS - 1));
        const f = Math.exp(-(d * d) / 3.2);
        ticks[i].style.transform = 'scaleY(' + (1 + f * .9).toFixed(3) + ')';
        ticks[i].style.opacity = (.55 + f * .45).toFixed(2);
      }
    }
    const motorAguja = { paso(dt) { const m = integra(ag, dt); pintaAguja(); return m; } };
    function posicionaAguja(inmediato) {
      mideRegla(); ag.t = xDe(est.dias);
      if (inmediato || quieto()) { ag.x = ag.t; ag.v = 0; pintaAguja(); } else mueveMotor(motorAguja);
    }
    function poneDias(d, soltado) {
      d = lim(Math.round(d), 1, DIAS);
      const cambio = d !== est.dias;
      est.dias = d;
      el.aguja.setAttribute('aria-valuenow', d);
      el.aguja.setAttribute('aria-valuetext', d + (d === 1 ? ' día' : ' días') + ', el ' + larga(en(d)));
      el.agujaTxt.textContent = corta(en(d)) + ' · ' + d + (d === 1 ? ' día' : ' d');
      ag.t = xDe(d); if (quieto()) { ag.x = ag.t; ag.v = 0; pintaAguja(); } else mueveMotor(motorAguja);
      if (cambio) {
        textoCara(activa); textoCara(1 - activa);
        pintaAyudas(); pintaChips();
        if (op.alCambiar) notifica();
      }
      if (soltado) { if (estampadoDias !== d) { estampadoDias = d; estampa(); anuncia('Caduca el ' + larga(en(d))); } }
    }
    let arrastraRegla = null;
    el.pista.addEventListener('pointerdown', e => {
      if (e.button) return;
      e.preventDefault();
      el.pista.setPointerCapture(e.pointerId);
      arrastraRegla = e.pointerId;
      el.aguja.focus({ preventScroll: true });
      el.regla.setAttribute('data-arrastra', '');
      mideRegla();
      poneDias(1 + (e.clientX - el.pista.getBoundingClientRect().left - MARGEN) / anchoUtil * (DIAS - 1), false);
    });
    el.pista.addEventListener('pointermove', e => {
      if (arrastraRegla !== e.pointerId) return;
      poneDias(1 + (e.clientX - el.pista.getBoundingClientRect().left - MARGEN) / anchoUtil * (DIAS - 1), false);
    });
    const suelta = e => {
      if (arrastraRegla !== e.pointerId) return;
      arrastraRegla = null; el.regla.removeAttribute('data-arrastra');
      poneDias(est.dias, true);
    };
    el.pista.addEventListener('pointerup', suelta);
    el.pista.addEventListener('pointercancel', suelta);
    let idEstampa = 0;
    el.aguja.addEventListener('keydown', e => {
      let d = 0;
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') d = e.shiftKey ? 7 : 1;
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') d = e.shiftKey ? -7 : -1;
      else if (e.key === 'PageUp') d = 7; else if (e.key === 'PageDown') d = -7;
      else if (e.key === 'Home') d = 1 - est.dias; else if (e.key === 'End') d = DIAS - est.dias;
      else return;
      e.preventDefault();
      poneDias(est.dias + d, false);
      clearTimeout(idEstampa); idEstampa = tarda(() => poneDias(est.dias, true), 380);
    });

    /* ── las solicitudes ────────────────────────────────────────────── */
    el.solic.addEventListener('click', () => despliegaSolic(el.solic.getAttribute('aria-expanded') !== 'true'));
    function despliegaSolic(si) {
      el.solic.setAttribute('aria-expanded', si ? 'true' : 'false');
      abre(el.solicCaja, si);
    }
    function textoSolic() {
      const n = est.pendientes;
      el.solicN.textContent = n || '✓';
      el.solic.toggleAttribute('data-hecho', !n);
      el.solicT.textContent = n === 0 ? 'Sin solicitudes pendientes' : (n === 1 ? 'solicitud de acceso' : 'solicitudes de acceso');
      anima(el.solicN, [{ transform: 'scale(1)' }, { transform: 'scale(1.3)', offset: .35 }, { transform: 'scale(1)' }], { duration: 420, easing: EASE_POP });
    }
    function colapsaFila(li, retardo, fin) {
      const alto = li.offsetHeight;
      li.style.overflow = 'hidden';
      const a = anima(li, [{ height: alto + 'px', opacity: 1 }, { height: '0px', opacity: 0, paddingTop: '0px', paddingBottom: '0px' }], { duration: 420, delay: retardo, easing: 'cubic-bezier(.5,0,.2,1)', fill: 'both' });
      const termina = () => { li.remove(); if (fin) fin(); };
      if (a) a.onfinish = termina; else termina();
    }
    function desplaza(caja, destino) {
      if (quieto()) { caja.scrollTop = destino; return; }
      const sc = { x: caja.scrollTop, v: 0, t: destino, k: 170, c: 26 };
      mueveMotor({ paso(dt) { const m = integra(sc, dt); caja.scrollTop = sc.x; if (!m) caja.scrollTop = sc.t; return m; } });
    }
    function resuelve(li, aprobada) {
      if (li.dataset.listo) return;
      li.dataset.listo = '1';
      const rol = li.dataset.rol, id = li.dataset.id;
      est.pendientes--; textoSolic();
      if (aprobada) {
        // el miembro nuevo se crea primero (con su avatar oculto): así se sabe a dónde vuela el de la solicitud
        const m = h('li', 'sv-m sv-m-nuevo');
        m.innerHTML = '<span class="sv-av ' + FORMAS[li.dataset.forma] + '" aria-hidden="true"></span><span class="sv-m-t"><b></b><i></i></span><span class="sv-rol"></span>';
        m.querySelector('b').textContent = id; m.querySelector('i').textContent = li.dataset.area; m.querySelector('.sv-rol').textContent = rol;
        if (rol === 'Lectura') m.querySelector('.sv-rol').classList.add('sv-rol-lec');
        el.miembros.appendChild(m);
        el.nMiembros.textContent = el.miembros.children.length;
        // si la fila nueva queda fuera de la vista, la lista se desplaza con un resorte mientras el avatar vuela
        const lr = el.miembros.getBoundingClientRect(), mr0 = m.getBoundingClientRect();
        const dsc = Math.max(0, mr0.bottom - lr.bottom + 4);
        if (dsc > 0) desplaza(el.miembros, el.miembros.scrollTop + dsc);
        anima(el.nMiembros, [{ transform: 'scale(1)' }, { transform: 'scale(1.35)', offset: .4 }, { transform: 'scale(1)' }], { duration: 480, easing: EASE_POP });
        const orig = li.querySelector('.sv-av'), dest = m.querySelector('.sv-av');
        const ro = orig.getBoundingClientRect(), rd = dest.getBoundingClientRect();
        const vuelo = orig.cloneNode(); vuelo.classList.add('sv-av-vuelo');
        Object.assign(vuelo.style, { position: 'fixed', left: ro.left + 'px', top: ro.top + 'px', width: ro.width + 'px', height: ro.height + 'px', zIndex: 60, margin: 0 });
        document.body.appendChild(vuelo);
        orig.style.visibility = 'hidden';
        const dx = rd.left - ro.left, dy = rd.top - dsc - ro.top;
        const fin = () => { vuelo.remove(); m.classList.remove('sv-m-nuevo'); m.classList.add('sv-m-recien'); tarda(() => m.classList.remove('sv-m-recien'), 1600); };
        const a = anima(vuelo, [
          { transform: 'translate(0, 0) scale(1) rotate(0)' },
          { transform: 'translate(' + (dx * .45) + 'px, ' + (dy * .35 - 70) + 'px) scale(1.7) rotate(14deg)', offset: .45 },
          { transform: 'translate(' + dx + 'px, ' + dy + 'px) scale(1) rotate(0)' },
        ], { duration: 820, easing: 'cubic-bezier(.3,.1,.25,1)' });
        if (a) a.onfinish = fin; else fin();
        colapsaFila(li, 120, hechas);
      } else {
        const a = anima(li, [{ transform: 'translateX(0)', opacity: 1 }, { transform: 'translateX(70px)', opacity: 0 }], { duration: 340, easing: 'cubic-bezier(.5,0,.8,.4)', fill: 'forwards' });
        const sigue = () => colapsaFila(li, 0, hechas);
        if (a) a.onfinish = sigue; else sigue();
      }
      if (op.alResolver) op.alResolver({ id, aprobada, rol });
      anuncia(aprobada ? 'Solicitud de ' + id + ' aprobada: ahora tiene ' + rol : 'Solicitud de ' + id + ' rechazada');
    }
    function hechas() { if (!est.pendientes) tarda(() => despliegaSolic(false), 700); }
    el.pedidos.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      const li = b.closest('.sv-ped'); if (!li) return;
      if (b.hasAttribute('data-si')) resuelve(li, true); else if (b.hasAttribute('data-no')) resuelve(li, false);
    });

    /* ── copiar el enlace ───────────────────────────────────────────── */
    function copia() {
      const url = 'https://' + ALCANCES[est.alcance].enlace;
      try { if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).catch(() => {}); } catch (e) { /* sin portapapeles: el aviso se muestra igual */ }
      el.copiar.setAttribute('data-ok', '1');
      el.copiarT.textContent = 'Enlace copiado';
      el.enlace.removeAttribute('data-barre'); void el.enlace.offsetWidth; el.enlace.setAttribute('data-barre', '1');
      anima(el.copiar, [{ transform: 'scale(1)' }, { transform: 'scale(.95)', offset: .25 }, { transform: 'scale(1)' }], { duration: 420, easing: EASE_POP });
      clearTimeout(copiadoId);
      copiadoId = tarda(() => { el.copiar.removeAttribute('data-ok'); el.copiarT.textContent = 'Copiar enlace'; el.enlace.removeAttribute('data-barre'); }, 2600);
      anuncia('Enlace copiado');
      if (op.alCopiar) op.alCopiar({ enlace: url });
    }
    el.copiar.addEventListener('click', copia);

    /* ── reiniciar la demostración ──────────────────────────────────── */
    function reinicia() {
      timers.forEach(clearTimeout); timers = [];
      clearTimeout(copiadoId);
      el.copiar.removeAttribute('data-ok'); el.copiarT.textContent = 'Copiar enlace'; el.enlace.removeAttribute('data-barre');
      const vuelta = est.alcance !== 0;
      est.alcance = 0; est.permiso = 0; est.caduca = false; est.dias = 7; est.clave = false; est.pendientes = 2;
      conmuta(el.intCaduca, false); conmuta(el.intClave, false); el.chipClave.removeAttribute('data-on');
      abre(el.reglaCaja, false); despliegaSolic(false);
      segAlcance.pon(0, false); segPermiso.pon(0, true); segPermiso.apaga(true);
      el.pedidos.innerHTML = plantillaPedidos; el.miembros.innerHTML = plantillaMiembros;
      el.nMiembros.textContent = el.miembros.children.length; el.miembros.scrollTop = 0;
      el.solic.removeAttribute('data-hecho'); el.solicN.textContent = 2; el.solicT.textContent = 'solicitudes de acceso';
      estampadoDias = 7; ag.t = ag.x = xDe(7); poneDias(7, false); pintaAguja();
      if (vuelta) gira(); else { textoCara(activa); textoCara(1 - activa); }
      textoAlcance(); pintaAyudas(); pintaChips(); pintaEnlace();
      anuncia('Panel reiniciado');
      notifica();
    }
    el.reinicia.addEventListener('click', reinicia);

    /* ── el arranque ────────────────────────────────────────────────── */
    pintaCara(0); pintaCara(1);
    el.caras[1].dataset.alcance = ALCANCES[0].id;
    el.moneda.style.transform = 'rotateY(0deg)';
    abre(el.reglaCaja, false); abre(el.solicCaja, false);
    mideRegla(); poneDias(7, false); ag.x = ag.t; pintaAguja();
    pintaChips();
    if (window.ResizeObserver) new ResizeObserver(() => { mideRegla(); ag.t = xDe(est.dias); ag.x = ag.t; pintaAguja(); }).observe(el.pista);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { mideRegla(); ag.t = ag.x = xDe(est.dias); pintaAguja(); });

    return { estado: () => Object.assign({}, est), reinicia, copia };
  }

  window.Salvoconducto = Salvoconducto;
})();
