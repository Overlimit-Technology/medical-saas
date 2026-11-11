/* =====================================================================
   Aval · Moxen
   Una pantalla de consentimiento (el «Permitir que esta aplicación acceda a
   tu cuenta» de OAuth): lo que una aplicación externa pide, desglosado en
   alcances que se conceden de uno en uno.

   · Cada alcance es una fila con su clave (`proyectos.escribir`), su riesgo
     en tres puntos (verde, ámbar, rojo) y un interruptor de resorte. Los de
     lectura vienen marcados; el perfil es necesario y no se puede quitar.
   · Al activar uno sensible (lleva candado) su fila se despliega con lo que
     podrá y lo que no podrá hacer, el candado se abre y los puntos de riesgo
     se encienden uno tras otro con una pulsación.
   · A la derecha, un anillo de «acceso solicitado» con un segmento por alcance
     (su largo es el peso del permiso) que se rellena con el color de su
     riesgo, el porcentaje que rueda y la cadena `scope = …` que se compone
     con el alcance real que se enviaría.
   · «Autorizar» pide mantenerlo pulsado si hay algo sensible (con teclado:
     Intro o Espacio sostenidos): un sello de oro se llena y, al completarse,
     sale volando un token de ejemplo en arco hasta una ficha «Acceso
     concedido» con su caducidad. Si sueltas antes, el anillo se vacía y el
     botón se sacude. Sin alcances sensibles basta un toque.
   · «Denegar» pliega la tarjeta con un giro y deja un aviso con «Pedir de
     nuevo»; «Revocar acceso» devuelve la pantalla a como estaba.
   · Accesible: cada alcance es un interruptor con su nombre, los cambios y el
     resultado se anuncian en una región hablada y, con movimiento reducido,
     no hay vuelo ni giro: todo cambia de una vez (mantener sigue siendo
     mantener, es el seguro).

   Montaje (se inicia solo sobre [data-aval]; el HTML de esta demo es la plantilla):
     const a = Aval(document.querySelector('[data-aval]'), {
       alcances: [{ id, nombre, clave, riesgo: 1 | 2 | 3, peso, activo, fijo, sensible, detalle, no }],
       retencion: 1.1,                       // segundos que hay que mantener para autorizar
       alAutorizar: ({ scope, token }) => {},
       alDenegar: () => {},
     });
     a.alterna('escribir');  a.autorizar();  a.deniega();  a.reiniciar();

   Qué cambia qué: los colores están al principio de aval.css (--av-oro, --av-verde,
   --av-ambar, --av-rojo); los alcances salen de ALCANCES y su peso (la suma es
   100) es el largo de su segmento. Sin dependencias; el tiempo sale de
   requestAnimationFrame y WAAPI, y no hay azar: la página y el vídeo coinciden.
   ===================================================================== */
(function () {
  'use strict';

  /* ── utilidades ───────────────────────────────────────────────────── */
  const mq = matchMedia('(prefers-reduced-motion: reduce)');
  const quieto = () => mq.matches;
  const lim = (v, a, b) => Math.max(a, Math.min(b, v));
  const esc = s => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hash = s => { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; } return h >>> 0; };
  // un resorte convertido en curva CSS linear(), para lo que se mueve con CSS (interruptores, fichas)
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
  const MUELLE = { k: 330, c: 19 };
  const resorte = (x, k, c) => ({ x, v: 0, meta: x, k, c });
  function paso(r, dt) {
    const n = Math.max(1, Math.ceil(dt * 240)), h = dt / n;
    for (let i = 0; i < n; i++) { r.v += (r.k * (r.meta - r.x) - r.c * r.v) * h; r.x += r.v * h; }
    if (Math.abs(r.v) < .2 && Math.abs(r.meta - r.x) < .05) { r.x = r.meta; r.v = 0; return false; }
    return true;
  }

  /* ── los alcances de ejemplo ──────────────────────────────────────── */
  const ICONOS = {
    perfil: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.5" r="3.4"/><path d="M5.2 19.6c.7-3.5 3.3-5.3 6.8-5.3s6.1 1.8 6.8 5.3"/></svg>',
    leer: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.8 7.2a2 2 0 0 1 2-2h3.5l2 2.2h6.9a2 2 0 0 1 2 2v7.4a2 2 0 0 1-2 2H5.8a2 2 0 0 1-2-2z"/><circle cx="12" cy="13.2" r="2.2"/></svg>',
    escribir: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.8 7.2a2 2 0 0 1 2-2h3.5l2 2.2h6.9a2 2 0 0 1 2 2v1.6"/><path d="M3.8 7.2v9.4a2 2 0 0 0 2 2h5.6"/><path d="m13.4 18.6.5-2.6 5.6-5.6a1.4 1.4 0 0 1 2 2L15.9 18z"/></svg>',
    factura: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.4" y="6" width="17.2" height="12.2" rx="2.4"/><path d="M3.4 10.2h17.2M7 14.6h3.4"/></svg>',
  };
  const CANDADO = '<svg class="av-cand" viewBox="0 0 24 24" aria-hidden="true"><rect x="5.5" y="10.5" width="13" height="9" rx="2.4"/><path class="av-cand-g" d="M9 10.5V8a3 3 0 0 1 6 0v2.5"/></svg>';
  const TIC = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5.6 12.6 4 4 8.8-9.6"/></svg>';
  const NIVEL = ['', 'riesgo bajo', 'riesgo medio', 'riesgo alto'];
  const ALCANCES = [
    { id: 'perfil', nombre: 'Ver tu perfil', clave: 'perfil.leer', riesgo: 1, peso: 10, activo: true, fijo: true, icono: 'perfil' },
    { id: 'leer', nombre: 'Leer proyectos', clave: 'proyectos.leer', riesgo: 1, peso: 15, activo: true, icono: 'leer' },
    { id: 'escribir', nombre: 'Escribir proyectos', clave: 'proyectos.escribir', riesgo: 2, peso: 30, sensible: true, icono: 'escribir',
      detalle: 'Podrá crear, editar y archivar proyectos en tu nombre.', no: 'No puede borrarlos para siempre.' },
    { id: 'factura', nombre: 'Gestionar facturación', clave: 'facturacion.gestionar', riesgo: 3, peso: 45, sensible: true, icono: 'factura',
      detalle: 'Podrá ver tus facturas y cambiar el método de pago.', no: 'No puede cerrar tu cuenta.' },
  ];

  const AVISO_BASE = 'Puedes revocarlo cuando quieras desde Ajustes › Aplicaciones.';
  const AVISO_SENS = 'Mantén pulsado el botón (o Intro) un momento para autorizar los alcances sensibles.';

  function Aval(raiz, opciones) {
    const o = Object.assign({ alcances: ALCANCES, retencion: 1.1, alAutorizar: null, alDenegar: null }, opciones || {});
    const q = s => raiz.querySelector(s);
    const lista = q('[data-lista]'), pie = q('.av-pie'), btnAut = q('[data-autorizar]'), btnDen = q('[data-denegar]'), btnRev = q('[data-revocar]'), btnPedir = q('[data-pedir]');
    const autT = q('[data-aut-t]'), ayuda = q('[data-ayuda]'), avisoSens = q('[data-aviso-sens-t]');
    const anillo = q('[data-anillo]'), pctEl = q('[data-pct]'), pctT = q('[data-pct-t]'), cuentaEl = q('[data-r-cuenta]');
    const scopeEl = q('[data-scope]'), fichaEl = q('[data-ficha]'), tokenFijo = q('[data-token-fijo]');
    const sello = q('.av-sello'), denegadoEl = q('[data-denegado]'), voz = q('[data-estado-v]');
    raiz.style.setProperty('--av-muelle', muelle(MUELLE.k, MUELLE.c));
    const alc = o.alcances.map(a => Object.assign({}, a, { activo0: !!a.activo, activo: !!a.activo }));
    const TOTAL = alc.reduce((s, a) => s + a.peso, 0);
    const COLOR = ['', 'var(--av-verde)', 'var(--av-ambar)', 'var(--av-rojo)'];
    let fase = 'editar';
    let voces = 0;
    const habla = t => { clearTimeout(voces); voz.textContent = ''; voces = setTimeout(() => { voz.textContent = t; }, 60); };

    /* ── las filas ─────────────────────────────────────────────────────── */
    alc.forEach(a => {
      const li = document.createElement('li');
      li.className = 'av-fila'; li.dataset.id = a.id; li.dataset.riesgo = a.riesgo;
      if (a.sensible) li.dataset.sensible = '1';
      const puntos = [0, 1, 2].map(i => '<i class="' + (i < a.riesgo ? 'es-nivel' : '') + '" style="--n:' + i + '"></i>').join('');
      li.innerHTML = '<div class="av-fila-c">'
        + '<span class="av-f-ico">' + ICONOS[a.icono] + '</span>'
        + '<div class="av-f-tx"><p class="av-f-n">' + esc(a.nombre) + (a.sensible ? CANDADO : '') + (a.fijo ? '<span class="av-nec">Necesario</span>' : '') + '</p><p class="av-f-k">' + esc(a.clave) + '</p></div>'
        + '<span class="av-puntos" role="img" aria-label="' + NIVEL[a.riesgo].charAt(0).toUpperCase() + NIVEL[a.riesgo].slice(1) + '">' + puntos + '</span>'
        + '<button class="av-sw" type="button" role="switch" aria-checked="false" aria-label="' + esc(a.nombre) + (a.sensible ? ' (sensible)' : '') + '"' + (a.fijo ? ' disabled' : '') + '></button>'
        + '</div>'
        + (a.sensible ? '<div class="av-det"><div class="av-det-in"><div class="av-det-t"><p>' + esc(a.detalle) + '</p><p class="av-no">' + TIC + '<span>' + esc(a.no) + '</span><b class="av-nivel">' + NIVEL[a.riesgo] + '</b></p></div></div></div>' : '');
      lista.appendChild(li);
      a.el = li; a.sw = li.querySelector('.av-sw');
      a.sw.addEventListener('click', () => alterna(a.id));
    });

    /* ── el anillo: un segmento por alcance, del largo de su peso ───────── */
    const SVGNS = 'http://www.w3.org/2000/svg', R = 58, C0 = 70, HUECO = .014;
    const punto = f => { const an = (f - .25) * Math.PI * 2; return [C0 + R * Math.cos(an), C0 + R * Math.sin(an)]; };
    let acum = 0;
    alc.forEach(a => {
      const f0 = acum / TOTAL + HUECO / 2, f1 = (acum + a.peso) / TOTAL - HUECO / 2;
      acum += a.peso;
      const [x0, y0] = punto(f0), [x1, y1] = punto(f1);
      const d = 'M' + x0.toFixed(2) + ' ' + y0.toFixed(2) + ' A' + R + ' ' + R + ' 0 ' + (f1 - f0 > .5 ? 1 : 0) + ' 1 ' + x1.toFixed(2) + ' ' + y1.toFixed(2);
      const pista = document.createElementNS(SVGNS, 'path'); pista.setAttribute('d', d); pista.setAttribute('class', 'av-a-pista');
      const arco = document.createElementNS(SVGNS, 'path'); arco.setAttribute('d', d); arco.setAttribute('class', 'av-a-arco'); arco.setAttribute('pathLength', '1');
      arco.style.stroke = COLOR[a.riesgo]; arco.style.color = COLOR[a.riesgo];
      anillo.appendChild(pista); anillo.appendChild(arco);
      a.arco = arco;
    });

    /* ── el estado: qué está concedido y cómo se ve ─────────────────────── */
    const pct = resorte(0, 150, 22);
    let rafPct = 0, tPct = 0;
    const sumaPeso = () => alc.reduce((s, a) => s + (a.activo ? a.peso : 0), 0);
    const hayDeRiesgo = () => alc.some(a => a.activo && a.sensible);
    const scope = () => alc.filter(a => a.activo).map(a => a.clave);
    function rueda() {
      pct.meta = sumaPeso() / TOTAL * 100;
      if (quieto()) { pct.x = pct.meta; pctEl.textContent = Math.round(pct.x); return; }
      if (!rafPct) { tPct = 0; rafPct = requestAnimationFrame(pasoPct); }
    }
    function pasoPct(t) {
      rafPct = 0;
      const dt = tPct ? lim((t - tPct) / 1000, .001, .05) : 1 / 60;
      tPct = t;
      const vivo = paso(pct, dt);
      pctEl.textContent = Math.round(pct.x);
      if (vivo) rafPct = requestAnimationFrame(pasoPct);
    }
    function pintaChips() {
      const claves = scope();
      Array.from(scopeEl.children).forEach(li => {
        if (!claves.includes(li.dataset.clave)) {
          if (li.classList.contains('sale')) return;
          li.classList.add('sale');
          if (quieto()) li.remove(); else setTimeout(() => li.remove(), 280);
        }
      });
      claves.forEach(c => {
        if (Array.from(scopeEl.children).some(li => li.dataset.clave === c && !li.classList.contains('sale'))) return;
        const a = alc.find(x => x.clave === c);
        const li = document.createElement('li');
        li.className = 'av-chip'; li.dataset.clave = c; li.style.setProperty('--av-c', COLOR[a.riesgo]);
        li.innerHTML = '<i></i>' + esc(c);
        // en el orden de los alcances, no en el de activación
        const sig = Array.from(scopeEl.children).find(x => !x.classList.contains('sale') && alc.findIndex(y => y.clave === x.dataset.clave) > alc.indexOf(a));
        scopeEl.insertBefore(li, sig || null);
      });
    }
    function pintaTodo(anuncia) {
      alc.forEach(a => {
        a.el.classList.toggle('es-on', a.activo);
        a.sw.setAttribute('aria-checked', a.activo ? 'true' : 'false');
        a.arco.classList.toggle('es-on', a.activo);
      });
      const n = alc.filter(a => a.activo).length, max = Math.max(0, ...alc.filter(a => a.activo).map(a => a.riesgo));
      cuentaEl.textContent = n + ' de ' + alc.length + ' alcances';
      pctT.textContent = max ? NIVEL[max] : 'sin acceso';
      pctT.style.color = max ? COLOR[max] : '';
      const sens = hayDeRiesgo();
      if (sens) pie.dataset.sens = '1'; else pie.removeAttribute('data-sens');
      const ns = alc.filter(a => a.activo && a.sensible).length;
      avisoSens.textContent = ns === 1 ? 'Incluye 1 alcance sensible' : 'Incluye ' + ns + ' alcances sensibles';
      autT.textContent = sens ? 'Mantén para autorizar' : 'Autorizar';
      ayuda.textContent = sens ? AVISO_SENS : AVISO_BASE;
      pintaChips();
      rueda();
      if (anuncia) habla(anuncia + ' Acceso solicitado: ' + Math.round(sumaPeso() / TOTAL * 100) + ' por ciento.');
    }

    function alterna(id, valor) {
      const a = alc.find(x => x.id === id);
      if (!a || a.fijo || fase !== 'editar') return;
      a.activo = valor == null ? !a.activo : !!valor;
      if (hold && !hayDeRiesgo()) cancelaHold(true);
      pintaTodo(a.nombre + (a.activo ? ' activado.' : ' desactivado.'));
    }

    /* ── mantener para autorizar ───────────────────────────────────────── */
    let hold = null, rafHold = 0, tHold = 0;
    const holdP = p => btnAut.style.setProperty('--av-p', p.toFixed(4));
    function empiezaHold() {
      if (fase !== 'editar' || !hayDeRiesgo()) return;
      if (!hold) hold = { p: 0, sostiene: true }; else hold.sostiene = true;
      btnAut.dataset.sostiene = '1'; btnAut.removeAttribute('data-suelta');
      autT.textContent = 'Sigue manteniendo…';
      if (!rafHold) { tHold = 0; rafHold = requestAnimationFrame(pasoHold); }
    }
    function sueltaHold() {
      if (!hold || !hold.sostiene) return;
      hold.sostiene = false;
      btnAut.removeAttribute('data-sostiene');
      if (hold.p > .04 && hold.p < 1) { btnAut.removeAttribute('data-suelta'); void btnAut.offsetWidth; if (!quieto()) btnAut.dataset.suelta = '1'; autT.textContent = 'Un poco más…'; }
      else autT.textContent = hayDeRiesgo() ? 'Mantén para autorizar' : 'Autorizar';
    }
    function cancelaHold(sinTexto) {
      hold = null; holdP(0); btnAut.removeAttribute('data-sostiene');
      if (!sinTexto) autT.textContent = hayDeRiesgo() ? 'Mantén para autorizar' : 'Autorizar';
    }
    function pasoHold(t) {
      rafHold = 0;
      if (!hold) return;
      const dt = tHold ? lim((t - tHold) / 1000, .001, .05) : 1 / 60;
      tHold = t;
      hold.p = hold.sostiene ? Math.min(1, hold.p + dt / o.retencion) : Math.max(0, hold.p - dt * 2.6);
      holdP(hold.p);
      if (hold.p >= 1 && hold.sostiene) { hold = null; autoriza(); return; }
      if (!hold.sostiene && hold.p <= 0) {
        hold = null; btnAut.removeAttribute('data-suelta');
        autT.textContent = hayDeRiesgo() ? 'Mantén para autorizar' : 'Autorizar';
        return;
      }
      rafHold = requestAnimationFrame(pasoHold);
    }
    btnAut.addEventListener('pointerdown', e => {
      if (e.button) return;
      if (!hayDeRiesgo()) return;
      e.preventDefault();
      try { btnAut.setPointerCapture(e.pointerId); } catch (x) { /* sin captura */ }
      empiezaHold();
    });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(ev => btnAut.addEventListener(ev, sueltaHold));
    btnAut.addEventListener('keydown', e => {
      if ((e.key === 'Enter' || e.key === ' ') && hayDeRiesgo()) { e.preventDefault(); if (!e.repeat) empiezaHold(); }
    });
    btnAut.addEventListener('keyup', e => {
      if (e.key === 'Enter' || e.key === ' ') { if (hayDeRiesgo()) e.preventDefault(); sueltaHold(); }
    });
    btnAut.addEventListener('blur', sueltaHold);
    btnAut.addEventListener('click', e => { if (!hayDeRiesgo() && fase === 'editar') autoriza(); else e.preventDefault(); });
    btnAut.addEventListener('contextmenu', e => { if (hayDeRiesgo()) e.preventDefault(); });

    /* ── autorizar: el sello estalla y el token vuela hasta la ficha ────── */
    function chispas() {
      if (quieto()) return;
      for (let i = 0; i < 12; i++) {
        const c = document.createElement('i');
        c.className = 'av-chispa';
        c.style.setProperty('--a', (i / 12 * 6.283 + (i % 2) * .26) + 'rad'); c.style.setProperty('--r', (34 + (i % 3) * 14) + 'px');
        c.style.animationDelay = (i % 4) * 25 + 'ms';
        sello.appendChild(c);
        setTimeout(() => c.remove(), 1000);
      }
    }
    function centro(el) {
      const r = el.getBoundingClientRect(), e = raiz.getBoundingClientRect();
      return [r.left - e.left + r.width / 2, r.top - e.top + r.height / 2];
    }
    function autoriza() {
      if (fase !== 'editar') return;
      fase = 'vuelo';
      const sc = scope().join(' ');
      const token = 'tk_demo_' + hash(sc).toString(16).padStart(8, '0') + hash(sc + '·').toString(16).padStart(8, '0').slice(0, 4);
      tokenFijo.textContent = token;
      btnAut.dataset.ok = '1'; btnAut.setAttribute('aria-disabled', 'true'); btnAut.removeAttribute('data-sostiene'); btnAut.removeAttribute('data-suelta');
      holdP(1); autT.textContent = 'Autorizado';
      raiz.dataset.vuelo = '1';
      btnDen.disabled = true; alc.forEach(a => { if (!a.fijo) a.sw.disabled = true; });
      chispas();
      const concede = () => {
        fase = 'concedido'; raiz.dataset.fase = 'concedido'; raiz.removeAttribute('data-vuelo');
        ayuda.textContent = 'Acceso concedido. ' + AVISO_BASE;
        fichaEl.querySelector('.av-ficha-llena').setAttribute('aria-hidden', 'false');
        habla('Acceso concedido. Token de ejemplo ' + token + ', caduca en 60 minutos.');
        if (o.alAutorizar) o.alAutorizar({ scope: scope(), token });
      };
      if (quieto()) { concede(); return; }
      // el token sale del sello, sube en arco y aterriza en la ficha
      const vuelo = document.createElement('span');
      vuelo.className = 'av-vuelo';
      vuelo.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="8.5" cy="12" r="3.6"/><path d="M12 12h8M17 12v3M20 12v2"/></svg>' + token.slice(0, 11) + '…';
      raiz.appendChild(vuelo);
      const w = vuelo.offsetWidth, h = vuelo.offsetHeight;
      const a0 = centro(sello), a2 = centro(tokenFijo);
      const a1 = [a0[0] + (a2[0] - a0[0]) * .25, Math.min(a0[1], a2[1]) - 150];
      const kf = [];
      for (let i = 0; i <= 16; i++) {
        const t = i / 16, u = 1 - t;
        const x = u * u * a0[0] + 2 * u * t * a1[0] + t * t * a2[0], y = u * u * a0[1] + 2 * u * t * a1[1] + t * t * a2[1];
        kf.push({ transform: 'translate(' + (x - w / 2).toFixed(1) + 'px,' + (y - h / 2).toFixed(1) + 'px) rotate(' + (Math.sin(t * Math.PI) * -7).toFixed(1) + 'deg) scale(' + (.7 + Math.sin(t * Math.PI) * .45 + t * .2).toFixed(3) + ')', opacity: t < .08 ? t / .08 : t > .93 ? (1 - t) / .07 : 1, offset: t });
      }
      const an = vuelo.animate(kf, { duration: 950, delay: 180, easing: 'cubic-bezier(.5, 0, .2, 1)', fill: 'both' });
      an.onfinish = () => { vuelo.remove(); concede(); };
    }

    /* ── denegar, revocar y volver a empezar ────────────────────────────── */
    function deniega() {
      if (fase !== 'editar') return;
      fase = 'denegado'; raiz.dataset.fase = 'denegado';
      cancelaHold(true);
      denegadoEl.setAttribute('aria-hidden', 'false');
      habla('Acceso denegado. La aplicación no recibió nada de tu cuenta.');
      setTimeout(() => { if (fase === 'denegado') btnPedir.focus({ preventScroll: true }); }, quieto() ? 20 : 420);
      if (o.alDenegar) o.alDenegar();
    }
    function reiniciar() {
      cancelaHold(true);
      const venia = fase;
      fase = 'editar'; raiz.dataset.fase = 'editar'; raiz.removeAttribute('data-vuelo');
      denegadoEl.setAttribute('aria-hidden', 'true');
      fichaEl.querySelector('.av-ficha-llena').setAttribute('aria-hidden', 'true');
      btnAut.removeAttribute('data-ok'); btnAut.removeAttribute('aria-disabled'); holdP(0);
      btnDen.disabled = false;
      alc.forEach(a => { a.activo = a.activo0; a.sw.disabled = !!a.fijo; });
      pintaTodo(venia === 'editar' ? '' : 'Pantalla restablecida.');
      if (venia === 'denegado') btnAut.focus({ preventScroll: true });
    }
    btnDen.addEventListener('click', deniega);
    btnRev.addEventListener('click', () => { reiniciar(); });
    btnPedir.addEventListener('click', () => { reiniciar(); });
    raiz.addEventListener('keydown', e => { if (e.key === 'Escape' && fase === 'denegado') reiniciar(); });

    /* ── arranque: lo que viene marcado, ya dibujado ────────────────────── */
    pintaTodo('');
    pctEl.textContent = '0';
    // el porcentaje parte de cero y rueda hasta lo que viene concedido
    if (quieto()) { pct.x = pct.meta; pctEl.textContent = Math.round(pct.x); }

    return {
      alterna, autorizar: autoriza, deniega, reiniciar,
      scope,
    };
  }

  const el = document.querySelector('[data-aval]');
  if (el) window.aval = Aval(el);
  window.Aval = Aval;
})();
