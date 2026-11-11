/* =====================================================================
   Despegue · Moxen
   Una lista de activación (onboarding) clara y sobria: una tarjeta blanca
   con una barra de avance y cuatro pasos. Solo el paso activo está abierto
   y muestra su contenido (un campo, un enlace, tres fuentes de datos, un
   proyecto por publicar).

   · Completar un paso (su botón, o Intro) dibuja el ✓ con un trazo, el nodo
     se rellena de azul con un rebote, el hilo hasta el siguiente se enciende,
     la barra se llena con un resorte (con un brillo que la recorre), el
     contador cambia de cifra, el paso se pliega y se abre el siguiente, con
     su nodo latiendo.
   · Al terminar el último, la lista se atenúa y un cohete de papel aparece en
     la tarjeta, tiembla (anticipación) y enciende la llama. Despega con
     aceleración dejando una estela de humo y un estallido de confeti azul; la
     tarjeta se recoge y queda un resumen con ✓. Pasados unos segundos todo
     vuelve a empezar (o con «Volver a empezar»).

   Montaje (se inicia solo sobre [data-despegue]; el HTML de esta demo es la plantilla):
     const d = Despegue(document.querySelector('[data-despegue]'), {
       semilla: 7,        // el confeti y el humo salen siempre iguales
       reinicio: 2400,    // ms tras el despegue hasta volver a empezar solos (0 = no se reinicia)
       alCompletar: ({ paso, hechos }) => {},   // cada vez que se completa un paso
       alDespegar: () => {},                    // al encender el cohete
     });
     d.completa();       // completa el paso activo, como su botón
     d.reinicia();
   Para tus pasos, duplica un <li data-paso> en el HTML (su botón lleva [data-hecho]):
   la barra, el contador y el final se ajustan al número de pasos. Qué cambia qué: los
   colores, en --de-* de despegue.css (el naranja es solo del cohete); el confeti, en
   COLORES; la aceleración y el humo, en despega(). Sin dependencias; el tiempo sale
   de rAF, timers y animaciones web.
   ===================================================================== */
(function () {
  'use strict';

  /* ── utilidades ───────────────────────────────────────────────────── */
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const lim = (v, a, b) => Math.max(a, Math.min(b, v));
  // un resorte convertido en curva CSS linear(); `ms` es lo que tarda en asentarse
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
    return { ease: 'linear(' + out.join(', ') + ')', ms: Math.round(t * 1000) };
  }
  // azar con semilla: el confeti sale siempre igual (la página y el vídeo coinciden)
  function mulberry32(s) {
    return () => {
      s = s + 0x6D2B79F5 | 0;
      let t = Math.imul(s ^ s >>> 15, 1 | s);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  // los colores del confeti: solo azules, el naranja es del cohete
  const COLORES = ['#3b82f6', '#60a5fa', '#93c5fd', '#1d4ed8', '#bfdbfe', '#2563eb'];
  const SUB = ['Cuatro pasos y estás dentro', 'Tres pasos más', 'Dos pasos más', 'Solo falta uno', 'Todo listo para despegar'];

  function Despegue(raiz, opciones) {
    const o = Object.assign({ semilla: 7, reinicio: 2400, alCompletar: null, alDespegar: null }, opciones);
    const azar = mulberry32(o.semilla);
    const $ = s => raiz.querySelector(s), $$ = s => Array.from(raiz.querySelectorAll(s));
    const tarjeta = $('[data-tarjeta]'), barra = $('[data-barra]'), barraCaja = $('[data-barra-caja]'), nEl = $('[data-n]'), sub = $('[data-sub]');
    const cohete = $('[data-cohete]'), lienzo = $('[data-lienzo]'), g = lienzo.getContext('2d'), vivo = $('[data-vivo]');
    const pasos = $$('[data-paso]'), TOTAL = pasos.length;
    const avisa = s => { vivo.textContent = ''; vivo.textContent = s; };
    let hechos = 0, estado = 'pasos', relojes = [], parts = [], raf = 0, ultimo = null;

    const SALTO = muelle(140, 13);
    raiz.style.setProperty('--de-muelle', SALTO.ease);
    raiz.style.setProperty('--de-muelle-ms', SALTO.ms + 'ms');
    const luego = (f, ms) => { const id = setTimeout(f, ms); relojes.push(id); return id; };
    const anima = (e, kf, ms, ease, extra) => { if (reduce || !e.animate) return null; return e.animate(kf, Object.assign({ duration: ms, easing: ease || 'ease' }, extra)); };
    $('.de-cuenta-de').textContent = '/ ' + TOTAL;
    barraCaja.setAttribute('aria-valuemax', TOTAL);

    /* ── la barra, el contador y el subtítulo ───────────────────────── */
    function pintaProgreso(anim) {
      barra.style.transform = 'translateX(' + ((hechos / TOTAL - 1) * 100) + '%)';
      barraCaja.setAttribute('aria-valuenow', hechos);
      if (String(hechos) !== nEl.textContent) {
        nEl.textContent = hechos;
        if (anim) anima(nEl, [{ transform: 'translateY(55%)', opacity: 0 }, { transform: 'none', opacity: 1 }], 520, SALTO.ease);
      }
      const txt = hechos >= TOTAL ? SUB[SUB.length - 1] : (TOTAL === 4 ? SUB[hechos] : (hechos === 0 ? 'Empieza por el primero' : 'Faltan ' + (TOTAL - hechos)));
      const viejo = sub.firstElementChild;
      if (viejo.textContent === txt) return;
      const nuevo = document.createElement('span'); nuevo.textContent = txt; sub.appendChild(nuevo);
      const a = anima(viejo, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-8px)' }], 220, 'ease-in', { fill: 'forwards' });
      if (a) { a.onfinish = () => viejo.remove(); anima(nuevo, [{ opacity: 0, transform: 'translateY(9px)' }, { opacity: 1, transform: 'none' }], 420, 'cubic-bezier(.22, 1, .36, 1)', { delay: 80, fill: 'backwards' }); } else viejo.remove();
    }

    /* ── los pasos ──────────────────────────────────────────────────── */
    function activa(i) {
      pasos.forEach((p, k) => {
        p.classList.toggle('is-activo', k === i);
        if (k === i) p.setAttribute('aria-current', 'step'); else p.removeAttribute('aria-current');
        const cuerpo = p.querySelector('.de-cuerpo-in');
        cuerpo.inert = k !== i;
      });
    }
    // lo que pide cada paso antes de poder completarse (el nombre no vacío, una fuente)
    const nombre = $('[data-nombre]'), fuentes = $$('[data-fuente]');
    const btn = i => pasos[i].querySelector('[data-hecho]');
    function validaNombre() { btn(0).disabled = !nombre.value.trim(); }
    nombre.addEventListener('input', validaNombre);
    function cuentaFuentes() {
      const n = fuentes.filter(f => f.getAttribute('aria-pressed') === 'true').length;
      const b = btn(2); b.disabled = n === 0;
      b.querySelector('[data-txt]').textContent = n === 0 ? 'Elige una fuente' : 'Conectar ' + n + (n === 1 ? ' fuente' : ' fuentes');
    }
    fuentes.forEach(f => f.addEventListener('click', () => { f.setAttribute('aria-pressed', f.getAttribute('aria-pressed') !== 'true'); cuentaFuentes(); }));

    function completa() {
      if (estado !== 'pasos' || hechos >= TOTAL) return;
      const i = hechos, p = pasos[i];
      if (btn(i).disabled) return;
      p.classList.add('is-hecho');
      hechos++;
      pintaProgreso(true);
      avisa('Paso ' + hechos + ' de ' + TOTAL + ' completado');
      anima(p.querySelector('.de-nodo'), [{ transform: 'scale(1)' }, { transform: 'scale(1.22)', offset: .35 }, { transform: 'scale(1)' }], 600, 'ease-out');
      if (i === 1) { const t = p.querySelector('[data-txt]'); t.textContent = '¡Copiado!'; }
      if (i === 3) { const e = p.querySelector('[data-estado]'); e.textContent = 'Publicado'; e.classList.add('is-publicado'); }
      if (o.alCompletar) o.alCompletar({ paso: i, hechos });
      if (hechos >= TOTAL) { activa(-1); luego(despega, reduce ? 0 : 420); return; }
      activa(hechos);
      const sig = btn(hechos);
      if (!reduce) luego(() => { try { sig.focus({ preventScroll: true }); } catch (e) {} }, 300);   // el teclado sigue en el siguiente paso
    }
    pasos.forEach((p, i) => p.querySelector('[data-hecho]').addEventListener('click', () => { if (i === hechos) completa(); }));
    // copiar de verdad el enlace del paso 2, si el navegador lo permite
    pasos[1].querySelector('[data-hecho]').addEventListener('click', () => { try { navigator.clipboard && navigator.clipboard.writeText(pasos[1].querySelector('.de-enlace span').textContent).catch(() => {}); } catch (e) {} });

    /* ── las partículas: confeti y humo en un lienzo de pantalla completa ── */
    let W = 0, H = 0, dpr = 1;
    function ajusta() { dpr = Math.min(2, window.devicePixelRatio || 1); W = innerWidth; H = innerHeight; lienzo.width = W * dpr; lienzo.height = H * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0); }
    ajusta(); addEventListener('resize', ajusta);
    function confeti(x, y, n) {
      for (let k = 0; k < n; k++) {
        const a = -Math.PI / 2 + (azar() - .5) * 2.5, v = 260 + azar() * 640, forma = azar();
        parts.push({ t: 'c', x: x + (azar() - .5) * 120, y: y + (azar() - .5) * 30, vx: Math.cos(a) * v, vy: Math.sin(a) * v, rot: azar() * 6.28, vr: (azar() - .5) * 14,
          w: 6 + azar() * 7, h: forma < .55 ? 3 + azar() * 3 : (forma < .8 ? 6 + azar() * 6 : 3 + azar() * 3), redondo: forma > .8, col: COLORES[Math.floor(azar() * COLORES.length)], vida: 0, max: 2.6 + azar() * 1.6, fase: azar() * 6.28 });
      }
    }
    function humo(x, y, escala) {
      parts.push({ t: 'h', x: x + (azar() - .5) * 18, y, vx: (azar() - .5) * 60, vy: 40 + azar() * 70, r: (10 + azar() * 10) * escala, vida: 0, max: .9 + azar() * .6 });
    }
    function dibuja(dt) {
      g.clearRect(0, 0, W, H);
      const oscuro = document.documentElement.dataset.tema === 'oscuro';
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i]; p.vida += dt;
        if (p.vida >= p.max || p.y > H + 40) { parts.splice(i, 1); continue; }
        const u = p.vida / p.max;
        if (p.t === 'h') {
          p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= .98;
          const r = p.r * (1 + u * 2.4);
          g.globalAlpha = (1 - u) * (1 - u) * (oscuro ? .3 : .85);   // de noche el humo es una bruma, no una bola
          g.fillStyle = oscuro ? '#b5cdf5' : '#ffffff';
          g.shadowColor = oscuro ? 'rgba(0,0,0,0)' : 'rgba(80,120,200,.25)'; g.shadowBlur = 10;
          g.beginPath(); g.arc(p.x, p.y, r, 0, 6.2832); g.fill(); g.shadowBlur = 0;
        } else {
          p.vy += 900 * dt; p.vx *= Math.pow(.3, dt); p.vy *= Math.pow(.55, dt);   // el aire frena al confeti: cae flotando
          p.x += (p.vx + Math.sin(p.vida * 4 + p.fase) * 38) * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
          g.globalAlpha = u > .78 ? (1 - u) / .22 : 1;
          g.save(); g.translate(p.x, p.y); g.rotate(p.rot); g.scale(1, Math.cos(p.vida * 7 + p.fase));   // el giro en 3D: se aplana y se abre
          g.fillStyle = p.col;
          if (p.redondo) { g.beginPath(); g.arc(0, 0, p.w * .5, 0, 6.2832); g.fill(); } else g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          g.restore();
        }
      }
      g.globalAlpha = 1;
    }
    function bucle(t) {
      if (ultimo == null) ultimo = t;
      const dt = Math.min(.05, Math.max(0, (t - ultimo) / 1000)); ultimo = t;
      volando(dt);
      dibuja(dt);
      if (parts.length || vuelo) raf = requestAnimationFrame(bucle); else { raf = 0; ultimo = null; g.clearRect(0, 0, W, H); }
    }
    const enciende = () => { if (!raf) { ultimo = null; raf = requestAnimationFrame(bucle); } };

    /* ── el despegue: aparece, tiembla, enciende la llama y sube acelerando ── */
    let vuelo = null;
    // la base del cohete, justo debajo de la llama, para que el humo no la tape
    const base = () => { const r = cohete.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height * .97]; };
    function poseCohete(y, rot, esc) { cohete.style.transform = 'translate3d(0,' + y.toFixed(1) + 'px,0) rotate(' + rot.toFixed(2) + 'deg) scale(' + esc.toFixed(3) + ')'; }
    function volando(dt) {
      if (!vuelo) return;
      const v = vuelo; v.t += dt;
      if (v.fase === 'tiembla') {
        const k = v.t / v.dura, a = Math.min(1, k * 1.6);
        poseCohete(Math.sin(v.t * 70) * 1.6 * a + 4 * Math.min(1, k * 3), Math.sin(v.t * 53) * 1.8 * a, 1 - .02 * a);
        if (((v.t * 60) | 0) % 3 === 0 && ((v.t * 60) | 0) !== v.ult) { v.ult = (v.t * 60) | 0; const [bx, by] = base(); humo(bx, by, .7); }
        if (v.t >= v.dura) { v.fase = 'sube'; v.t = 0; v.v = -40; v.y = 4; const [bx, by] = base(); confeti(bx, by - 140, 150); onDespegue(); }
      } else if (v.fase === 'sube') {
        v.v -= 2300 * dt; v.y += v.v * dt;
        poseCohete(v.y, Math.sin(v.t * 9) * .8 * Math.min(1, v.t * 2), 1 + Math.min(.12, v.t * .1));
        v.acum += dt;
        while (v.acum > .016) { v.acum -= .016; const [bx, by] = base(); humo(bx, by + 4, .9 + v.t * .6); }
        if (v.y < -(innerHeight + 420)) { vuelo = null; cohete.style.opacity = 0; cohete.classList.remove('is-fuego'); }
      }
    }
    function onDespegue() {
      tarjeta.classList.add('is-final');
      $('[data-final]').setAttribute('aria-hidden', 'false'); $('[data-repite]').tabIndex = 0;
      avisa('Todo listo: tu espacio está en marcha');
      if (o.alDespegar) o.alDespegar();
      if (o.reinicio) luego(reinicia, o.reinicio);
    }
    function despega() {
      estado = 'despega';
      tarjeta.classList.add('is-despega');
      if (reduce) { onDespegue(); estado = 'final'; return; }
      cohete.style.opacity = 1;
      poseCohete(30, 0, .6);
      anima(cohete, [{ opacity: 0 }, { opacity: 1 }], 260, 'ease-out');
      // el cohete aparece con un resorte y, un instante después, empieza a temblar
      const a = anima(cohete, [{ scale: '.6', translate: '0 40px' }, { scale: '1', translate: '0 0' }], SALTO.ms + 150, SALTO.ease);
      luego(() => { cohete.classList.add('is-fuego'); vuelo = { fase: 'tiembla', t: 0, dura: .7, y: 0, v: 0, acum: 0, ult: -1 }; poseCohete(0, 0, 1); enciende(); }, 460);
      void a;
    }

    /* ── reiniciar: todo vuelve al principio ───────────────────────── */
    function reinicia() {
      relojes.forEach(clearTimeout); relojes = [];
      estado = 'pasos'; hechos = 0; vuelo = null;
      tarjeta.classList.remove('is-final', 'is-despega');
      cohete.style.opacity = 0; cohete.classList.remove('is-fuego'); cohete.style.transform = '';
      $('[data-final]').setAttribute('aria-hidden', 'true'); $('[data-repite]').tabIndex = -1;
      pasos.forEach(p => p.classList.remove('is-hecho'));
      const t2 = pasos[1].querySelector('[data-txt]'); t2.textContent = 'Copiar enlace';
      const e = pasos[3].querySelector('[data-estado]'); e.textContent = 'Borrador'; e.classList.remove('is-publicado');
      activa(0); validaNombre(); cuentaFuentes();
      pintaProgreso(true);
      avisa('De nuevo desde el primer paso');
    }
    $('[data-repite]').addEventListener('click', reinicia);

    /* ── teclado ───────────────────────────────────────────────────── */
    document.addEventListener('keydown', e => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Enter' && estado === 'pasos') {
        const t = e.target;
        if (t.matches && t.matches('button, a')) return;     // el botón enfocado ya reacciona al Intro
        e.preventDefault(); completa();
      }
    });

    /* ── al empezar ────────────────────────────────────────────────── */
    activa(0); validaNombre(); cuentaFuentes();
    pintaProgreso(false);
    $('[data-final]').setAttribute('aria-hidden', 'true');
    return { completa, reinicia };
  }

  window.Despegue = Despegue;
  const raiz = document.querySelector('[data-despegue]');
  if (raiz) window.despegue = Despegue(raiz);
})();
