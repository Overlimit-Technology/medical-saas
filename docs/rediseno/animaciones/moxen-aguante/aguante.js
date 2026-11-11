/* =====================================================================
   Aguante · Moxen
   Un botón de pago que se confirma AGUANTÁNDOLO: mientras lo mantienes
   pulsado, un líquido dorado sube por dentro con su oleaje (un canvas), y la
   etiqueta cambia de color justo por donde pasa la superficie (la copia oscura
   del texto se recorta con la misma curva que el líquido). Si sueltas antes,
   el líquido baja con un resorte, rebota en el fondo y chapotea; el borde se
   enrojece un instante y el botón se sacude. Si llegas hasta arriba, el botón
   estalla: un aro de luz, gotas de oro con gravedad y un ✓ que se dibuja
   mientras se encoge hasta ser un círculo. La barra del total se pliega y, de
   una ranura, sale un recibo línea a línea con su importe contando.

   · Mantener: ratón, dedo o la tecla Espacio / Intro. Un lector de pantalla,
     que activa el botón sin mantener nada, lo hace solo: el líquido sube en
     una fracción de segundo.
   · El líquido es un resorte (nivel) más un segundo resorte (el chapoteo: la
     superficie se inclina como un modo estacionario) y dos olas que se
     desplazan. Mientras más lo aguantas, más se agita; cerca del final el
     botón tiembla. Las burbujas, de azar con semilla, solo viven dentro.
   · El importe de la barra se calienta hacia el oro con el nivel.
   · Al terminar, la demo se reinicia sola (opción reinicio); con 0 espera a
     que pulses el ✓ o Esc.

   Cómo se monta (el HTML de index.html es la plantilla):
     const a = Aguante(document.querySelector('[data-aguante]'), {
       mantener: 1000,      // ms que hay que aguantar (el líquido llega un poco después: sigue a un resorte)
       reinicio: 2100,      // ms, desde que se confirma, hasta que vuelve sola al pago (0 = no vuelve)
       alConfirmar: ({ importe }) => {},   // aquí va tu cobro de verdad
     });
     a.aprieta(); a.suelta(); a.reinicia();   // por si quieres dirigirlo desde fuera
   Qué se personaliza: los colores y las tipografías al principio de
   aguante.css (--ag-oro* tiñen el líquido); el tiempo en `mantener`; las
   constantes NIVEL (resortes del líquido) y OLAS (amplitud del oleaje).
   Solo se anima transform, opacity, el clip-path de la etiqueta y el canvas.
   Sin dependencias y sin Date: el reloj es el de requestAnimationFrame.
   ===================================================================== */
(function () {
  'use strict';

  // resortes del líquido: [rigidez, amortiguación]. Subir sigue al dedo casi sin rebote;
  // bajar es subamortiguado (rebota); llenar es seco, para el estallido.
  const NIVEL = { sube: [130, 20], baja: [64, 8.5], llena: [340, 27] };
  // el oleaje, en px: amplitud en reposo y lo que suma la agitación; el máximo fija el margen del nivel
  const OLAS = { reposo: 1.7, agita: 5.4, maximo: 10 };
  const IMPORTE = 273.4;

  const entre = (v, a, b) => Math.max(a, Math.min(b, v));
  const suave = (a, b, v) => { const t = entre((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  const resorte = (x, k, c) => ({ x, v: 0, meta: x, k, c });
  function avanza(r, h) { r.v += (r.k * (r.meta - r.x) - r.c * r.v) * h; r.x += r.v * h; }

  // un resorte convertido en curva CSS linear(), para lo que se mueve con CSS (la tarjeta, el recibo, el botón)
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
  const dinero = n => n.toFixed(2).replace('.', ',');

  /* =====================================================================
     El líquido: un canvas dentro del botón. Dos olas (la de atrás, más honda
     y opaca; la de delante, con la cresta clara), un brillo de menisco y
     burbujas. Devuelve también el polígono de la superficie para recortar la
     etiqueta oscura.
     ===================================================================== */
  function Liquido(canvas, tinta, colores, quieto) {
    const ctx = canvas.getContext('2d');
    const az = mulberry32(7);
    const burbujas = Array.from({ length: 14 }, () => ({ x: az(), f: az(), r: 1.6 + az() * 3, v: 28 + az() * 62, ph: az() * 6.28, sw: 2 + az() * 4 }));
    let W = 0, H = 0, dpr = 1, sucio = true;
    // el tamaño solo se lee cuando el botón cambió de medida (al ensancharse o encogerse), no en cada cuadro
    if ('ResizeObserver' in window) new ResizeObserver(() => { sucio = true; }).observe(canvas);
    function ajusta() {
      if (!sucio && W) return;
      sucio = !('ResizeObserver' in window);
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (w === W && h === H) return;
      W = w; H = h; dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    }
    // n: nivel 0..1 · ola: inclinación de la superficie (px) · agita: 0..1 · t: segundos
    function dibuja(n, ola, agita, t, dt) {
      ajusta();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      if (!W || n < .004) { tinta.style.clipPath = 'inset(100% 0 0 0)'; return; }
      const base = quieto() ? 0 : (OLAS.reposo + OLAS.agita * agita) * suave(0, .12, n) * (1 - suave(.86, 1, n));
      const y0 = H * (1 - n) - OLAS.maximo * n;
      const paso = Math.max(4, W / 90), xs = [], yf = [], yb = [];
      for (let x = -paso; x <= W + paso + .1; x += paso) {
        const c = quieto() ? 0 : ola * Math.cos(Math.PI * entre(x, 0, W) / W);
        xs.push(x);
        yf.push(y0 + base * Math.sin(x * .031 + t * 2.7) + base * .55 * Math.sin(x * .067 - t * 3.6 + 1.1) + c);
        yb.push(y0 + 3.2 + base * 1.2 * Math.sin(x * .026 - t * 2.2 + 2.3) + base * .5 * Math.sin(x * .071 + t * 3.1) + c);
      }
      const trazo = ys => {
        ctx.beginPath(); ctx.moveTo(xs[0], H + 4);
        for (let i = 0; i < xs.length; i++) ctx.lineTo(xs[i], ys[i]);
        ctx.lineTo(xs[xs.length - 1], H + 4); ctx.closePath();
      };
      const techo = Math.min(y0 - base * 2.2 - 8, H);
      // atrás: más hondo y opaco
      let g = ctx.createLinearGradient(0, techo, 0, H);
      g.addColorStop(0, colores.hondo); g.addColorStop(1, colores.fondo);
      trazo(yb); ctx.fillStyle = g; ctx.fill();
      // delante: del claro de la cresta al oro y al hondo
      g = ctx.createLinearGradient(0, techo, 0, H);
      g.addColorStop(0, colores.claro); g.addColorStop(.22, colores.oro); g.addColorStop(1, colores.hondo);
      trazo(yf); ctx.fillStyle = g; ctx.fill();
      // el brillo del menisco: una línea clara en la cresta y otra tenue debajo
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.beginPath(); xs.forEach((x, i) => i ? ctx.lineTo(x, yf[i]) : ctx.moveTo(x, yf[i]));
      ctx.strokeStyle = 'rgba(255, 250, 232, .85)'; ctx.lineWidth = 1.6; ctx.stroke();
      ctx.beginPath(); xs.forEach((x, i) => i ? ctx.lineTo(x, yf[i] + 5) : ctx.moveTo(x, yf[i] + 5));
      ctx.strokeStyle = 'rgba(255, 244, 214, .28)'; ctx.lineWidth = 3; ctx.stroke();
      // burbujas: suben solo dentro del líquido y vuelven al fondo al llegar a la superficie
      if (!quieto()) {
        burbujas.forEach(b => {
          if (b.py === undefined) b.py = H * (.25 + b.f * .75);
          b.py -= b.v * dt * (.5 + n);
          const bx = b.x * W + Math.sin(t * 2 + b.ph) * b.sw;
          if (b.py < y0 + 6 + base * 2 + b.r || b.py < -4) { b.py = H + b.r + az() * 22; b.x = az(); }
          if (n >= .995) return;
          ctx.beginPath(); ctx.arc(bx, b.py, b.r, 0, 6.2832);
          ctx.fillStyle = 'rgba(255, 244, 214, .26)'; ctx.fill();
          ctx.beginPath(); ctx.arc(bx - b.r * .3, b.py - b.r * .32, b.r * .34, 0, 6.2832);
          ctx.fillStyle = 'rgba(255, 255, 255, .55)'; ctx.fill();
        });
      }
      // la etiqueta oscura se recorta con la unión de las dos olas
      if (n > .995 && !quieto()) { tinta.style.clipPath = 'none'; return; }
      let pol = '';
      for (let i = 0; i < xs.length; i++) pol += (i ? ', ' : '') + xs[i].toFixed(1) + 'px ' + Math.min(H + 2, Math.min(yf[i], yb[i])).toFixed(1) + 'px';
      pol += ', ' + (W + paso).toFixed(1) + 'px ' + (H + 2) + 'px, ' + (-paso).toFixed(1) + 'px ' + (H + 2) + 'px';
      tinta.style.clipPath = 'polygon(' + pol + ')';
    }
    return { dibuja, tamano: ajusta };
  }

  /* =====================================================================
     Las gotas del estallido: un canvas aparte sobre toda la escena, con
     gravedad. Son del mismo oro del líquido, más unas pocas blancas.
     ===================================================================== */
  function Chispas(canvas, colores) {
    const ctx = canvas.getContext('2d');
    const az = mulberry32(31);
    let ps = [], raf = 0, tPrev = 0, W = 0, H = 0, dpr = 1;
    function ajusta() {
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (w === W && h === H) return;
      W = w; H = h; dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    }
    function paso(ts) {
      raf = 0;
      const dt = Math.min(.04, Math.max(0, (ts - tPrev) / 1000)); tPrev = ts;
      ajusta();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
      ps = ps.filter(p => p.vida > 0);
      ps.forEach(p => {
        p.vy += 980 * dt; p.vx *= (1 - 1.1 * dt); p.x += p.vx * dt; p.y += p.vy * dt; p.vida -= dt;
        const a = entre(p.vida / p.tope * 1.6, 0, 1), vel = Math.hypot(p.vx, p.vy);
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(Math.atan2(p.vy, p.vx));
        ctx.globalAlpha = a; ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.ellipse(0, 0, p.r * (1 + vel / 520), p.r, 0, 0, 6.2832); ctx.fill();
        ctx.restore();
      });
      if (ps.length) raf = requestAnimationFrame(paso); else ctx.clearRect(0, 0, W, H);
    }
    function emite(x, y, n) {
      for (let i = 0; i < n; i++) {
        const ang = -Math.PI * (.08 + az() * .84), v = 260 + az() * 560;
        const vida = .8 + az() * .9;
        ps.push({ x: x + (az() - .5) * 90, y: y + (az() - .5) * 20, vx: Math.cos(ang) * v * 1.15, vy: Math.sin(ang) * v, r: 2 + az() * 3.6, vida, tope: vida, color: az() < .22 ? '#fffaf0' : (az() < .5 ? colores.claro : colores.oro) });
      }
      if (!raf) { tPrev = performance.now(); raf = requestAnimationFrame(paso); }
    }
    return { emite };
  }

  /* =====================================================================
     Código de barras del recibo: barras de ancho variable, con semilla
     ===================================================================== */
  function barras(el) {
    const az = mulberry32(4821);
    let x = 0, r = '';
    while (x < 138) { const w = az() < .55 ? 1.5 : (az() < .6 ? 3 : 2.2); if (az() < .72) r += '<rect x="' + x.toFixed(1) + '" y="0" width="' + w + '" height="40"/>'; x += w + (az() < .5 ? 1.4 : 2.3); }
    el.innerHTML = '<svg viewBox="0 0 138 40" preserveAspectRatio="none">' + r + '</svg>';
  }

  function Aguante(raiz, opciones) {
    const o = Object.assign({ mantener: 1000, reinicio: 2100, alConfirmar: null }, opciones);
    const mq = matchMedia('(prefers-reduced-motion: reduce)');
    const quieto = () => mq.matches;
    const $ = s => raiz.querySelector(s);
    const tarjeta = $('[data-tarjeta]'), boton = $('[data-boton]'), canvas = $('[data-liquido]'), vivo = $('[data-vivo]'), pista = $('[data-pista]');
    const base = $('[data-eti-base]'), tinta = $('[data-eti-tinta]');
    const txts = Array.from(raiz.querySelectorAll('[data-txt]')), pcts = Array.from(raiz.querySelectorAll('[data-pct]'));
    const recibo = $('[data-recibo]'), lista = $('[data-lista]'), plTotal = $('[data-pl-total]'), cifraRec = $('[data-cifra-rec]');
    const ondas = Array.from(raiz.querySelectorAll('.ag-onda'));
    const estilo = getComputedStyle(raiz);
    const col = n => estilo.getPropertyValue(n).trim();
    const colores = { oro: col('--ag-oro') || '#f2b84b', claro: col('--ag-oro-claro') || '#ffdc8f', hondo: col('--ag-oro-hondo') || '#d98d22', fondo: '#b87414' };
    const liquido = Liquido(canvas, tinta, colores, quieto);
    const chispas = Chispas($('[data-chispas]'), colores);
    barras($('[data-barras]'));
    raiz.style.setProperty('--ag-muelle', muelle(150, 15));
    raiz.style.setProperty('--ag-papel-mu', muelle(95, 15));
    const avisa = s => { vivo.textContent = ''; vivo.textContent = s; };
    const PISTAS = {
      reposo: 'Mantén pulsado <b>un segundo</b> <span aria-hidden="true">·</span> o mantén <kbd>Espacio</kbd>',
      aprieta: 'Sigue pulsando…',
      corto: 'Un poco más: mantén pulsado un segundo',
      recibo: 'Pulsa el ✓ para volver <span aria-hidden="true">·</span> <kbd>Esc</kbd>',
    };
    const ponPista = (k, aviso) => { pista.innerHTML = PISTAS[k]; pista.classList.toggle('is-aviso', !!aviso); };

    let estado = 'pago', espera = false, aprieta = false, hecho = false, p = 0, raf = 0, tPrev = 0, reloj = 0, vivoHasta = 0, cortoId = 0, finId = 0, ciclo = 0;
    const nivel = resorte(0, NIVEL.sube[0], NIVEL.sube[1]), ola = resorte(0, 90, 6), prensa = resorte(1, 260, 22);
    let etiqueta = '', pct = '';

    function ponEtiqueta(t, c) {
      if (t !== etiqueta) { etiqueta = t; txts.forEach(e => { e.textContent = t; }); }
      if (c !== pct) { pct = c; pcts.forEach(e => { e.textContent = c; }); }
    }
    function fase() {
      if (!aprieta) return ['Mantén pulsado para reservar', ''];
      const n = entre(nivel.x, 0, 1);
      return [n < .4 ? 'Reservando…' : (n < .8 ? 'Sigue pulsando' : 'Ya casi'), Math.round(n * 100) + ' %'];
    }

    /* ── el bucle de cada cuadro: física del líquido y dibujo ───────────── */
    function paso(ts) {
      raf = 0;
      const dt = Math.min(.05, Math.max(0, (ts - tPrev) / 1000)); tPrev = ts; reloj += dt;
      if (aprieta && !hecho) {
        p = Math.min(1, p + dt * 1000 / o.mantener);
        nivel.meta = p;
        ola.meta = quieto() ? 0 : 2.6 * Math.sin(reloj * 2.7) * (1 - p * .6);
      } else { ola.meta = 0; }
      const pasos = Math.max(1, Math.ceil(dt * 240)), h = dt / pasos;
      for (let i = 0; i < pasos; i++) {
        avanza(nivel, h); avanza(ola, h); avanza(prensa, h);
        if (nivel.x < 0) { ola.v += -nivel.v * 7; nivel.x = 0; nivel.v = -nivel.v * .34; }   // rebote en el fondo
        if (nivel.x > 1.02) { nivel.x = 1.02; nivel.v = Math.min(0, nivel.v); }
      }
      if (quieto()) { nivel.x = nivel.meta; nivel.v = 0; ola.x = 0; ola.v = 0; }
      const n = entre(nivel.x, 0, 1);
      raiz.style.setProperty('--ag-n', n.toFixed(3));
      const agita = entre(Math.abs(nivel.v) * .5 + Math.abs(ola.x) * .16 + (aprieta ? .22 + n * .5 : 0), 0, 1);
      liquido.dibuja(n, ola.x, agita, reloj, dt);
      // el botón se hunde al pulsar y, cerca del final, tiembla
      const tiembla = aprieta && !hecho && !quieto() ? entre((n - .72) / .28, 0, 1) * 1.5 : 0;
      boton.style.transform = tiembla || Math.abs(prensa.x - 1) > .001 ? 'translate(' + (Math.sin(reloj * 71) * tiembla).toFixed(2) + 'px,' + (Math.cos(reloj * 83) * tiembla * .7).toFixed(2) + 'px) scale(' + prensa.x.toFixed(4) + ')' : '';
      const f = fase(); ponEtiqueta(f[0], f[1]);
      if (aprieta && !hecho && p >= 1 && nivel.x >= .985) completa();
      const activo = aprieta || ts < vivoHasta || nivel.x > .004 && !hecho || Math.abs(nivel.v) > .02 || Math.abs(ola.x) > .05 || Math.abs(ola.v) > .4 || Math.abs(prensa.x - 1) > .0015;
      if (activo) raf = requestAnimationFrame(paso);
      else { boton.style.transform = ''; liquido.dibuja(entre(nivel.x, 0, 1), 0, 0, reloj, 0); }
    }
    function arranca(extra) { vivoHasta = Math.max(vivoHasta, performance.now() + (extra || 0)); if (!raf) { tPrev = performance.now(); raf = requestAnimationFrame(paso); } }

    /* ── mantener y soltar ──────────────────────────────────────────────── */
    function empieza(origen) {
      if (estado !== 'pago' || hecho || aprieta || espera) return;
      aprieta = origen || true;
      clearTimeout(cortoId); boton.classList.remove('is-corto');
      p = entre(nivel.x, 0, 1);                       // si el líquido aún baja, se sigue desde donde está
      nivel.k = NIVEL.sube[0]; nivel.c = NIVEL.sube[1];
      prensa.meta = .972; ola.v += 60;
      boton.classList.add('is-aprieta');
      ponPista('aprieta');
      arranca();
    }
    function termina(origen) {
      if (!aprieta || (origen && aprieta !== origen)) return;
      aprieta = false;
      boton.classList.remove('is-aprieta');
      prensa.meta = 1;
      if (hecho) { arranca(); return; }
      // soltar antes de tiempo: baja con rebote y chapotea
      const tanto = entre(nivel.x, 0, 1);
      nivel.k = NIVEL.baja[0]; nivel.c = NIVEL.baja[1]; nivel.meta = 0;
      ola.v -= 240 * Math.max(.35, tanto);
      p = 0;
      ponPista('corto', true);
      avisa('Soltaste antes de tiempo. Mantén pulsado un segundo.');
      boton.classList.remove('is-corto'); void boton.offsetWidth; boton.classList.add('is-corto');
      clearTimeout(cortoId);
      cortoId = setTimeout(() => { boton.classList.remove('is-corto'); if (estado === 'pago' && !aprieta) ponPista('reposo'); }, 1700);
      arranca();
    }

    boton.addEventListener('pointerdown', ev => {
      if (ev.pointerType === 'mouse' && ev.button !== 0) return;
      if (estado === 'recibo') { reinicia(); return; }
      ev.preventDefault();
      try { boton.setPointerCapture(ev.pointerId); } catch (e) { /* sin captura también sirve */ }
      toque(); empieza('puntero');
    });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(n => boton.addEventListener(n, () => { toque(); termina('puntero'); }));
    boton.addEventListener('contextmenu', ev => ev.preventDefault());
    boton.addEventListener('keydown', ev => {
      if (ev.key === 'Escape' && estado === 'recibo') { ev.preventDefault(); reinicia(); return; }
      if (ev.key !== ' ' && ev.key !== 'Enter') return;
      ev.preventDefault();
      if (estado === 'recibo') { if (!ev.repeat) reinicia(); return; }
      if (!ev.repeat) { toque(); empieza('tecla'); }
    });
    boton.addEventListener('keyup', ev => { if (ev.key === ' ' || ev.key === 'Enter') { ev.preventDefault(); toque(); termina('tecla'); } });
    boton.addEventListener('blur', () => termina('tecla'));
    // un lector de pantalla activa el botón sin mantener nada (un clic sin puntero ni tecla recientes): se llena solo, rápido
    let ultimo = -1e9;
    const toque = () => { ultimo = performance.now(); };
    boton.addEventListener('click', ev => {
      ev.preventDefault();
      if (ev.detail === 0 && performance.now() - ultimo > 900 && estado === 'pago' && !hecho && !aprieta && !espera) {
        const k = o.mantener; o.mantener = 420; empieza('auto'); setTimeout(() => { o.mantener = k; }, 900);
      }
    });
    document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && estado === 'recibo') reinicia(); });

    /* ── completar: estallido, ✓, plegado y recibo ──────────────────────── */
    function completa() {
      hecho = true; aprieta = false; p = 1;
      nivel.k = NIVEL.llena[0]; nivel.c = NIVEL.llena[1]; nivel.meta = 1;
      boton.classList.remove('is-aprieta'); boton.classList.add('is-listo');
      prensa.meta = 1;
      ponPista('recibo');
      avisa('Reserva confirmada. Total pagado, ' + dinero(IMPORTE) + '. Te enviamos el recibo por correo.');
      if (!quieto()) {
        const r = boton.getBoundingClientRect();
        chispas.emite(r.left + r.width / 2, r.top + r.height / 2, 30);
        ondas.forEach((w, i) => w.animate([{ transform: 'scale(.9)', opacity: .85 }, { transform: 'scale(' + (3.6 + i * 1.5) + ')', opacity: 0 }], { duration: 1000 + i * 200, delay: 60 + i * 150, easing: 'cubic-bezier(.2, .7, .3, 1)' }));
        tarjeta.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.014)', offset: .22 }, { transform: 'scale(1)' }], { duration: 700, easing: 'cubic-bezier(.3, 1.4, .5, 1)' });
      }
      arranca(1800);
      const mi = ++ciclo;
      setTimeout(() => { if (mi === ciclo) tarjeta.classList.add('is-circulo'); }, quieto() ? 0 : 90);
      setTimeout(() => { if (mi !== ciclo) return; ponEstado('recibo'); cuenta(mi); }, quieto() ? 0 : 420);
      if (typeof o.alConfirmar === 'function') o.alConfirmar({ importe: IMPORTE });
      clearTimeout(finId);
      if (o.reinicio) finId = setTimeout(() => { if (mi === ciclo) reinicia(); }, o.reinicio);
    }
    function ponEstado(e) {
      estado = e;
      tarjeta.dataset.estado = e;
      const rec = e === 'recibo';
      lista.inert = rec; plTotal.inert = rec; recibo.inert = !rec;
      recibo.setAttribute('aria-hidden', rec ? 'false' : 'true');
      boton.setAttribute('aria-label', rec ? 'Reserva confirmada: pulsa para volver al pago' : 'Mantén pulsado para reservar');
    }
    // el importe del recibo cuenta desde cero mientras se imprime
    function cuenta(mi) {
      if (quieto()) { cifraRec.textContent = dinero(IMPORTE); return; }
      cifraRec.textContent = '0,00';
      let t0 = null;
      (function f(ts) {
        if (mi !== ciclo) return;
        if (t0 === null) t0 = ts + 420;
        const u = entre((ts - t0) / 760, 0, 1), e = 1 - Math.pow(1 - u, 3);
        cifraRec.textContent = dinero(IMPORTE * e);
        if (u < 1) requestAnimationFrame(f); else cifraRec.textContent = dinero(IMPORTE);
      })(performance.now());
    }
    function reinicia() {
      clearTimeout(finId); clearTimeout(cortoId);
      const mi = ++ciclo;
      aprieta = false; p = 0;
      tarjeta.classList.remove('is-circulo');
      boton.classList.remove('is-listo', 'is-aprieta', 'is-corto');
      ponEstado('pago');
      ponPista('reposo');
      avisa('Volvemos al pago.');
      // primero el botón se ensancha, todavía lleno de oro; después el líquido baja despacio
      espera = true;
      const baja = () => { if (mi !== ciclo) return; espera = false; hecho = false; nivel.k = 62; nivel.c = 15.5; nivel.meta = 0; ola.v -= 90; arranca(1600); };
      if (quieto()) baja(); else { arranca(2200); setTimeout(baja, 430); }
    }

    ponEstado('pago');
    ponPista('reposo');
    liquido.dibuja(0, 0, 0, 0, 0);

    return {
      aprieta: () => empieza('api'), suelta: () => termina('api'), reinicia,
      get estado() { return estado; },
    };
  }

  window.Aguante = Aguante;
})();
