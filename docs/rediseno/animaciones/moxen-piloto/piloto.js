/* =====================================================================
   Piloto · Moxen
   Un panel de banderas de funcionalidad: cada función tiene un interruptor, una
   barra de despliegue gradual (0 a 100 %) y reglas que acotan a quién llega.
   A la derecha, un enjambre de usuarios (canvas) enseña el efecto en vivo.

   · El INTERRUPTOR es un carril y un pomo con resorte (rebasa y vuelve; se
     estira con la velocidad).
   · La BARRA de despliegue se arrastra (o se maneja con el teclado): el tirador
     sigue al puntero con un resorte, la cifra rueda como un odómetro y los puntos
     del enjambre que quedan dentro se encienden de a poco con un pequeño «pop».
     Imanta en 25, 50, 75 y 100.
   · Las REGLAS son fichas («plan: equipo», «región: sur»…). Al añadir una, los
     puntos que no la cumplen se apagan con una onda que sale del centro. Reglas
     de la misma clase suman (o) y de clases distintas se combinan (y).
   · Al llegar a 100 % se enciende «Lanzada» y la fila baja a «Estables» con FLIP
     (resortes en todas las filas que se mueven). Si baja de 100, vuelve a subir.
   · El INTERRUPTOR MAESTRO lo apaga todo de un golpe seco (los pomos saltan sin
     resorte, el panel tiembla y el enjambre se apaga de golpe) y sube un aviso
     «Revertido» con «Deshacer», que lo devuelve todo a como estaba.

   Cómo se monta (ver index.html):
     const p = Piloto(document.querySelector('[data-piloto]'), {
       poblacion: 12400,                              // usuarios que representa el enjambre
       banderas: [{ id, nombre, clave, activa, pct, reglas: ['plan:equipo'] }, …],
       alCambiar: ({ id, activa, pct, reglas }) => {},
     });
     p.pon('panel', { pct: 70 });  p.pausa(true);  p.restablece();

   Qué se personaliza:
   · Los colores están al inicio del CSS (--pi-lila lo que está activo, --pi-ambar lo que se pausa);
     el canvas los lee de ahí. ?tema=claro los redefine.
   · REGLAS_DEF lista las reglas disponibles (cada una dice qué usuarios cumplen) y MUELLE reúne los resortes.
   · Se anima transform, opacity y el canvas. Los usuarios del enjambre salen de un azar con semilla y no hay
     Date: la página y el vídeo coinciden.
   ===================================================================== */
(function () {
  'use strict';

  const reduceMQ = matchMedia('(prefers-reduced-motion: reduce)');
  const lim = (v, a, b) => Math.max(a, Math.min(b, v));
  const miles = n => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const mulberry32 = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

  // un resorte: x es el valor, meta a dónde va, k la rigidez y c la amortiguación
  const resorte = (x, par) => ({ x, v: 0, meta: x, k: par[0], c: par[1] });
  function avanza(r, h) { for (let i = 0; i < 2; i++) { r.v += (r.k * (r.meta - r.x) - r.c * r.v) * h / 2; r.x += r.v * h / 2; } }
  const reposo = (r, e) => Math.abs(r.v) < 2 * (e || .004) && Math.abs(r.meta - r.x) < (e || .004);
  const MUELLE = {
    interr: [520, 23],     // el pomo del interruptor
    pulgar: [560, 40],     // el tirador de la barra: sigue al puntero de cerca
    numero: [190, 19],     // la cifra que rueda
    alcance: [105, 17],    // el número de usuarios
    punto: [230, 13],      // cada punto del enjambre (rebasa un poco al encenderse)
    flip: [210, 21]        // las filas que se mueven de grupo
  };
  const SEMILLA = 41113, PUNTOS = 640;
  const ONDA = { regla: 520, cambio: 1500, golpe: 5200, vuelta: 950 };   // px por segundo del frente de la onda

  // un resorte convertido en curva CSS linear(), para animar con la API de animaciones (FLIP, avisos)
  function muelleCss(k, c) {
    const ok = window.CSS && CSS.supports && CSS.supports('animation-timing-function', 'linear(0, 1)');
    let x = 0, v = 0, t = 0, fin = 1.2;
    const pts = [0];
    while (t < 2.5) {
      v += (k * (1 - x) - c * v) / 240; x += v / 240; t += 1 / 240; pts.push(x);
      if (t > .15 && Math.abs(1 - x) < .002 && Math.abs(v) < .02) { fin = t; break; }
    }
    if (!ok) return { easing: 'cubic-bezier(.34, 1.4, .64, 1)', ms: 700 };
    const out = [];
    for (let i = 0; i <= 44; i++) out.push(pts[Math.round(i / 44 * (pts.length - 1))].toFixed(4));
    out[44] = '1';
    return { easing: 'linear(' + out.join(', ') + ')', ms: Math.round(fin * 1000) };
  }

  /* ── las reglas: quién las cumple ─────────────────────────────────── */
  const REGLAS_DEF = {
    'plan:equipo': { grupo: 'plan', txt: 'plan: equipo', cumple: d => d.plan === 1 },
    'plan:empresa': { grupo: 'plan', txt: 'plan: empresa', cumple: d => d.plan === 2 },
    'region:sur': { grupo: 'región', txt: 'región: sur', cumple: d => d.region === 2 },
    'region:norte': { grupo: 'región', txt: 'región: norte', cumple: d => d.region === 0 },
    'dispositivo:movil': { grupo: 'dispositivo', txt: 'dispositivo: móvil', cumple: d => d.disp === 1 },
    'version:nueva': { grupo: 'versión', txt: 'versión: 2.4 o más', cumple: d => d.ver }
  };
  // reglas del mismo grupo suman (o); de grupos distintos se combinan (y)
  function cumple(reglas, d) {
    if (!reglas.length) return true;
    const por = {};
    for (const k of reglas) { const r = REGLAS_DEF[k]; if (r) por[r.grupo] = (por[r.grupo] || false) || r.cumple(d); }
    for (const g in por) if (!por[g]) return false;
    return true;
  }

  /* =====================================================================
     El panel
     ===================================================================== */
  function Piloto(raiz, opciones) {
    const op = Object.assign({ poblacion: 12400, banderas: [], alCambiar: null }, opciones || {});
    const q = s => raiz.querySelector(s);
    const ventana = q('[data-ventana]'), lista = q('[data-lista]'), gDesp = q('[data-grupo-desp]'), gEst = q('[data-grupo-est]');
    const nDesp = q('[data-n-desp]'), nEst = q('[data-n-est]');
    const bMaestro = q('[data-maestro]'), maestroTxt = q('[data-maestro-txt]');
    const lienzo = q('[data-lienzo]'), dNombre = q('[data-d-nombre]'), dAlcance = q('[data-alcance]'), dPob = q('[data-poblacion]');
    const menu = q('[data-menu]'), aviso = q('[data-aviso]'), avisoTxt = q('[data-aviso-txt]'), bDeshacer = q('[data-deshacer]');
    const bReset = q('[data-restablecer]'), vivo = q('[data-vivo]');
    const anuncia = t => { vivo.textContent = ''; setTimeout(() => { vivo.textContent = t; }, 30); };
    dPob.textContent = miles(op.poblacion);

    let pausado = false, sel = null, tAviso = 0, menuDe = null, tFlip = 0;
    const maestroKn = resorte(1, MUELLE.interr);

    /* ── los usuarios: una espiral de girasol con atributos al azar ── */
    const azar = mulberry32(SEMILLA);
    const U = [];
    for (let i = 0; i < PUNTOS; i++) {
      const u = Math.sqrt((i + .5) / PUNTOS), a = i * 2.399963229728653;
      const p = azar(), pl = azar(), rg = azar(), dv = azar(), vr = azar();
      U.push({
        ux: Math.cos(a) * u, uy: Math.sin(a) * u, u,
        r: azar(), ph: azar() * 6.283,
        plan: pl < .5 ? 0 : pl < .8 ? 1 : 2, region: rg < .34 ? 0 : rg < .67 ? 1 : 2, disp: dv < .55 ? 0 : 1, ver: vr < .65,
        lv: 0, v: 0, meta: 0, obj: -1, cambia: -1, nuevo: 0, p
      });
    }
    const share = clave => { const r = REGLAS_DEF[clave]; return Math.round(U.filter(r.cumple).length / PUNTOS * 100); };

    /* ── el lienzo ───────────────────────────────────────────────── */
    const ctx = lienzo.getContext('2d');
    let S = 372, DPR = 1, punteroX = -999, punteroY = -999;
    const color = n => getComputedStyle(raiz).getPropertyValue(n).trim() || '#b8a3ff';
    let cLila = color('--pi-lila'), cGris = color('--pi-gris'), cAmbar = color('--pi-ambar'), golpeT0 = -1;
    function mideLienzo() {
      const r = lienzo.getBoundingClientRect();
      S = Math.max(120, r.width); DPR = Math.min(2, window.devicePixelRatio || 1);
      lienzo.width = Math.round(S * DPR); lienzo.height = Math.round(S * DPR);
      cLila = color('--pi-lila'); cGris = color('--pi-gris'); cAmbar = color('--pi-ambar');
    }
    lienzo.addEventListener('pointermove', e => { const r = lienzo.getBoundingClientRect(); punteroX = e.clientX - r.left - r.width / 2; punteroY = e.clientY - r.top - r.height / 2; });
    lienzo.addEventListener('pointerleave', () => { punteroX = punteroY = -999; });

    function pintaEnjambre(ts) {
      const quieto = reduceMQ.matches, k = S / 372, R = S / 2 * .93;
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      ctx.clearRect(0, 0, S, S);
      ctx.translate(S / 2, S / 2);
      const t = ts;
      // tres pasadas: los que no llegan (gris), los que les tocaría (lila apagada) y los que ya lo ven (lila)
      const pasadas = [[0, cGris], [1, cLila], [2, cLila]];
      for (const [grado, col] of pasadas) {
        ctx.fillStyle = col;
        for (let i = 0; i < PUNTOS; i++) {
          const d = U[i], lv = d.lv, g = lv <= .2 ? 0 : lv < .7 ? 1 : 2;
          if (g !== grado) continue;
          let x = d.ux * R, y = d.uy * R;
          if (!quieto) {
            x += Math.sin(t * .0006 + d.ph) * 1.3 * k; y += Math.cos(t * .0007 + d.ph * 1.3) * 1.3 * k;
            const dx = x - punteroX, dy = y - punteroY, d2 = dx * dx + dy * dy, rr = 56 * k;
            if (d2 < rr * rr) { const dd = Math.sqrt(d2) || 1, f = Math.pow(1 - dd / rr, 2) * 15 * k; x += dx / dd * f; y += dy / dd * f; }
          }
          const m = lim(lv, 0, 1.3);
          const rad = (1.1 + Math.min(m, 1.3) * 1.9 * (g === 1 ? .75 : 1)) * k * (g === 2 ? 1 + Math.sin(t * .004 + d.ph) * .05 : 1);
          if (g === 2) {
            ctx.globalAlpha = lim(m, 0, 1) * .16; ctx.beginPath(); ctx.arc(x, y, rad * 2.5, 0, 6.2832); ctx.fill();
            ctx.globalAlpha = lim(.3 + (m - .5) * 1.4, .3, 1);
          } else ctx.globalAlpha = g === 1 ? .38 : lim(.18 + m * .5, 0, .35);
          ctx.beginPath(); ctx.arc(x, y, Math.max(.4, rad), 0, 6.2832); ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
      // el golpe seco deja un anillo ámbar que se abre desde el centro
      if (golpeT0 >= 0) {
        const e = (ts - golpeT0) / 520;
        if (e >= 1) golpeT0 = -1;
        else if (e >= 0) { ctx.strokeStyle = cAmbar; ctx.lineWidth = 3 * k * (1 - e) + .6; ctx.globalAlpha = (1 - e) * .85; ctx.beginPath(); ctx.arc(0, 0, R * (.12 + .95 * (1 - Math.pow(1 - e, 3))), 0, 6.2832); ctx.stroke(); ctx.globalAlpha = 1; }
      }
    }

    // lo que debe ser cada punto para la bandera mirada: 0 apagado o fuera de reglas, .42 le tocaría y aún no, 1 lo ve
    const efectiva = f => f.on && !pausado;
    function nivelDe(f, d) {
      if (!f || !efectiva(f)) return 0;
      if (!cumple(f.reglas, d)) return 0;
      return d.r < f.pct / 100 ? 1 : .42;
    }
    /* modo: 'directo' (ya), o una velocidad (px/s) con la que un frente de onda sale del centro */
    function recalcula(modo) {
      const ahora = performance.now();
      let activos = 0;
      for (let i = 0; i < PUNTOS; i++) {
        const d = U[i], n = nivelDe(sel, d);
        if (n === 1) activos++;
        if (n === d.obj) continue;
        d.obj = n;
        if (modo === 'directo' || reduceMQ.matches) { d.meta = n; d.cambia = -1; if (reduceMQ.matches) { d.lv = n; d.v = 0; } }
        else if (modo === ONDA.golpe) { d.meta = n; d.cambia = -1; d.lv = Math.min(d.lv, n + .06); d.v = 0; }     // el golpe seco: se apagan de golpe
        else { d.cambia = ahora + (d.u * (S / 2) / modo) * 1000; d.nuevo = n; }
      }
      alc.meta = activos / PUNTOS * op.poblacion;
    }
    const alc = resorte(0, MUELLE.alcance);

    /* ── las banderas: sus filas ─────────────────────────────────── */
    const ICONO_X = '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="m1.5 1.5 7 7m0-7-7 7"/></svg>';
    const ICONO_MAS = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 1.5v9M1.5 6h9"/></svg>';
    const banderas = op.banderas.map((def, i) => {
      const li = document.createElement('li');
      li.className = 'pi-fila'; li.dataset.id = def.id;
      li.innerHTML =
        '<div class="pi-f1">' +
          '<button class="pi-sw" type="button" role="switch" aria-checked="false"><i class="pi-pu"></i></button>' +
          '<div class="pi-tit"><b></b><code></code></div>' +
          '<span class="pi-marca"></span>' +
          '<div class="pi-num" aria-hidden="true"><span class="pi-rueda"><span class="pi-cinta">' + Array.from({ length: 101 }, (_, n) => '<i>' + n + '</i>').join('') + '</span></span><small>%</small></div>' +
        '</div>' +
        '<div class="pi-barra" role="slider" tabindex="0" aria-valuemin="0" aria-valuemax="100"><div class="pi-pista"><i class="pi-relleno"></i></div><i class="pi-pulgar"></i></div>' +
        '<div class="pi-reglas"><ul class="pi-fichas"></ul><button class="pi-mas" type="button" aria-haspopup="menu" aria-expanded="false">' + ICONO_MAS + 'Regla</button></div>';
      li.querySelector('.pi-tit b').textContent = def.nombre;
      li.querySelector('.pi-tit code').textContent = def.clave;
      const f = {
        def, id: def.id, nombre: def.nombre, on: !!def.activa, pct: def.pct, reglas: (def.reglas || []).slice(), li,
        sw: li.querySelector('.pi-sw'), marca: li.querySelector('.pi-marca'), cinta: li.querySelector('.pi-cinta'),
        barra: li.querySelector('.pi-barra'), relleno: li.querySelector('.pi-relleno'), pulgar: li.querySelector('.pi-pulgar'),
        fichas: li.querySelector('.pi-fichas'), mas: li.querySelector('.pi-mas'),
        kn: resorte(0, MUELLE.interr), pv: resorte(def.pct, MUELLE.pulgar), nv: resorte(def.pct, MUELLE.numero),
        W: 400, trK: '', trP: '', trN: '', tMover: 0, lanzada: def.pct === 100
      };
      f.sw.setAttribute('aria-label', 'Activar ' + def.nombre);
      f.barra.setAttribute('aria-label', 'Despliegue de ' + def.nombre);
      return f;
    });

    function fichaEl(f, clave) {
      const r = REGLAS_DEF[clave], el = document.createElement('li');
      el.className = 'pi-ficha'; el.dataset.clave = clave;
      el.innerHTML = '<span></span><button type="button">' + ICONO_X + '</button>';
      el.firstChild.textContent = r.txt;
      el.querySelector('button').setAttribute('aria-label', 'Quitar la regla ' + r.txt);
      el.querySelector('button').addEventListener('click', () => quita(f, clave));
      return el;
    }

    /* ── pintar el estado de una bandera ─────────────────────────── */
    function etiqueta(f) {
      let txt, cl;
      if (pausado && f.on) { txt = 'Pausada'; cl = 'es-pausada'; }
      else if (!f.on) { txt = 'Apagada'; cl = ''; }
      else if (f.pct === 100) { txt = 'Lanzada'; cl = 'es-lanzada'; }
      else { txt = 'En despliegue'; cl = 'es-curso'; }
      f.marca.className = 'pi-marca ' + cl + (f.marca.classList.contains('is-estalla') ? ' is-estalla' : '');
      if (f.marca.textContent !== txt) f.marca.textContent = txt;
    }
    function pintaFila(f) {
      const ef = efectiva(f);
      f.sw.setAttribute('aria-checked', f.on ? 'true' : 'false');
      f.sw.classList.toggle('is-golpe', f.golpe === true);
      f.li.classList.toggle('es-off', !ef);
      f.li.classList.toggle('is-sel', f === sel);
      f.barra.setAttribute('aria-valuenow', f.pct); f.barra.setAttribute('aria-valuetext', f.pct + ' por ciento');
      f.barra.classList.toggle('is-bloqueada', pausado);
      f.barra.tabIndex = pausado ? -1 : 0;
      f.mas.disabled = pausado;
      etiqueta(f);
    }
    function cuentas() { nDesp.textContent = gDesp.children.length; nEst.textContent = gEst.children.length; }

    /* ── mover filas entre grupos con FLIP (resortes) ────────────── */
    function flip(mut, llega) {
      const filas = banderas.map(f => f.li), antes = new Map(filas.map(e => [e, e.getBoundingClientRect().top]));
      const foco = document.activeElement;
      mut();
      // mover un nodo en el DOM le quita el foco: se lo devolvemos
      if (foco && foco !== document.body && foco.isConnected && document.activeElement !== foco) foco.focus({ preventScroll: true });
      const cur = muelleCss(MUELLE.flip[0], MUELLE.flip[1]);
      filas.forEach(e => {
        const d = antes.get(e) - e.getBoundingClientRect().top;
        if (Math.abs(d) < 1 || reduceMQ.matches) return;
        e.style.zIndex = 3;
        const a = e.animate([{ transform: 'translateY(' + d.toFixed(1) + 'px)' }, { transform: 'none' }], { duration: cur.ms, easing: cur.easing });
        a.onfinish = () => { e.style.zIndex = ''; };
        if (e === llega) { e.classList.remove('is-llega'); void e.offsetWidth; e.classList.add('is-llega'); setTimeout(() => e.classList.remove('is-llega'), 1300); }
        setTimeout(() => { e.style.zIndex = ''; }, cur.ms + 80);
      });
      cuentas();
    }
    function ubica(f, ahora) {
      const debeEst = f.pct === 100, estaEst = f.li.parentNode === gEst;
      if (debeEst === estaEst) return;
      flip(() => (debeEst ? gEst : gDesp).appendChild(f.li), f.li);
    }
    function programaMover(f) {
      clearTimeout(f.tMover);
      const debeEst = f.pct === 100;
      if (debeEst === (f.li.parentNode === gEst)) return;
      // una pausa breve: primero se ve encenderse «Lanzada» y luego baja
      f.tMover = setTimeout(() => { if ((f.pct === 100) === debeEst) ubica(f); }, debeEst ? 650 : 140);
    }

    /* ── las acciones ────────────────────────────────────────────── */
    function avisaCambio(f) { if (op.alCambiar) op.alCambiar({ id: f.id, activa: f.on, pct: f.pct, reglas: f.reglas.slice() }); }
    function ponActiva(f, v, silencio) {
      if (f.on === v) return;
      f.on = v; f.kn.meta = efectiva(f) ? 1 : 0; f.golpe = false;
      pintaFila(f);
      if (f === sel) recalcula(ONDA.cambio);
      if (!silencio) { anuncia(f.nombre + (v ? ' activada' : ' apagada')); avisaCambio(f); }
      arranca();
    }
    function ponPct(f, v, silencio) {
      v = lim(Math.round(v), 0, 100);
      if (v === f.pct) return;
      const antes = f.pct;
      f.pct = v; f.pv.meta = v; f.nv.meta = v;
      f.barra.setAttribute('aria-valuenow', v); f.barra.setAttribute('aria-valuetext', v + ' por ciento');
      if (f === sel) recalcula('directo');
      if (v === 100 && antes < 100) { etiqueta(f); f.marca.classList.remove('is-estalla'); void f.marca.offsetWidth; f.marca.classList.add('is-estalla'); setTimeout(() => f.marca.classList.remove('is-estalla'), 900); if (!silencio) anuncia(f.nombre + ': lanzada al cien por ciento'); }
      etiqueta(f);
      programaMover(f);
      if (!silencio) avisaCambio(f);
      arranca();
    }
    function selecciona(f) {
      if (sel === f) return;
      sel = f;
      banderas.forEach(pintaFila);
      dNombre.textContent = f.nombre;
      recalcula(ONDA.cambio);
      arranca();
    }

    /* ── reglas: añadir y quitar fichas ──────────────────────────── */
    function antesDespues(f, mut) {
      const els = Array.from(f.li.querySelectorAll('.pi-ficha, .pi-mas')), antes = new Map(els.map(e => [e, e.getBoundingClientRect()]));
      mut();
      if (reduceMQ.matches) return;
      const cur = muelleCss(MUELLE.flip[0], MUELLE.flip[1]);
      Array.from(f.li.querySelectorAll('.pi-ficha, .pi-mas')).forEach(e => {
        const a0 = antes.get(e); if (!a0) return;
        const r = e.getBoundingClientRect(), dx = a0.left - r.left, dy = a0.top - r.top;
        if (Math.abs(dx) + Math.abs(dy) < 1) return;
        e.animate([{ transform: 'translate(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px)' }, { transform: 'none' }], { duration: cur.ms, easing: cur.easing });
      });
    }
    function anade(f, clave, silencio) {
      if (f.reglas.includes(clave) || !REGLAS_DEF[clave]) return;
      f.reglas.push(clave);
      const el = fichaEl(f, clave);
      antesDespues(f, () => f.fichas.appendChild(el));
      if (!reduceMQ.matches) { const cur = muelleCss(300, 17); el.animate([{ transform: 'scale(.4)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: cur.ms, easing: cur.easing }); }
      if (f === sel) recalcula(ONDA.regla);
      if (!silencio) { anuncia('Regla añadida: ' + REGLAS_DEF[clave].txt); avisaCambio(f); }
      arranca();
    }
    function quita(f, clave, silencio) {
      const i = f.reglas.indexOf(clave); if (i < 0) return;
      f.reglas.splice(i, 1);
      const el = f.fichas.querySelector('[data-clave="' + clave + '"]');
      if (el) {
        const sale = () => antesDespues(f, () => el.remove());
        if (reduceMQ.matches) sale();
        else { el.style.pointerEvents = 'none'; el.animate([{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(.6)', opacity: 0 }], { duration: 160, easing: 'ease-in' }).onfinish = sale; }
      }
      if (f === sel) recalcula(ONDA.regla);
      if (!silencio) { anuncia('Regla quitada: ' + REGLAS_DEF[clave].txt); avisaCambio(f); }
      arranca();
    }

    /* ── el menú de reglas ───────────────────────────────────────── */
    function cierraMenu() {
      if (menu.hidden) return;
      menu.classList.remove('is-abierto');
      if (menuDe) menuDe.mas.setAttribute('aria-expanded', 'false');
      const fin = () => { if (!menu.classList.contains('is-abierto')) menu.hidden = true; };
      if (reduceMQ.matches) fin(); else setTimeout(fin, 180);
      menuDe = null;
    }
    function abreMenu(f, teclado) {
      if (!menu.hidden && menuDe === f) { cierraMenu(); return; }
      cierraMenu(); menuDe = f; f.mas.setAttribute('aria-expanded', 'true');
      const grupos = {};
      Object.keys(REGLAS_DEF).forEach(k => { (grupos[REGLAS_DEF[k].grupo] = grupos[REGLAS_DEF[k].grupo] || []).push(k); });
      menu.innerHTML = Object.keys(grupos).map(g => '<h3>' + g + '</h3>' + grupos[g].map(k => '<button class="pi-opcion" type="button" role="menuitem" data-k="' + k + '"' + (f.reglas.includes(k) ? ' disabled' : '') + '><span>' + REGLAS_DEF[k].txt.split(': ')[1] + '</span><small>' + share(k) + ' %</small></button>').join('')).join('');
      menu.hidden = false; menu.style.visibility = 'hidden';
      const vr = ventana.getBoundingClientRect(), br = f.mas.getBoundingClientRect(), w = menu.offsetWidth, h = menu.offsetHeight;
      let l = br.left - vr.left, t = br.bottom - vr.top + 8;
      if (t + h > vr.height - 8) t = br.top - vr.top - h - 8;
      l = lim(l, 8, vr.width - w - 8); t = lim(t, 8, vr.height - h - 8);
      menu.style.left = l + 'px'; menu.style.top = t + 'px'; menu.style.visibility = '';
      void menu.offsetWidth; menu.classList.add('is-abierto');
      if (teclado) menu.querySelector('.pi-opcion:not(:disabled)').focus();
    }
    menu.addEventListener('click', e => {
      const b = e.target.closest('.pi-opcion'); if (!b || b.disabled || !menuDe) return;
      const f = menuDe; cierraMenu(); anade(f, b.dataset.k); f.mas.focus({ preventScroll: true });
    });
    document.addEventListener('pointerdown', e => { if (!menu.hidden && !e.target.closest('.pi-menu') && !e.target.closest('.pi-mas')) cierraMenu(); });
    raiz.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !menu.hidden) { const f = menuDe; cierraMenu(); if (f) f.mas.focus({ preventScroll: true }); e.preventDefault(); return; }
      if (e.target.closest && e.target.closest('.pi-menu') && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        const its = Array.from(menu.querySelectorAll('.pi-opcion:not(:disabled)')), i = its.indexOf(document.activeElement);
        its[(i + (e.key === 'ArrowDown' ? 1 : its.length - 1)) % its.length].focus(); e.preventDefault();
      }
    });

    /* ── el interruptor maestro y el golpe seco ──────────────────── */
    function pausa(v, silencio) {
      if (pausado === v) return;
      pausado = v;
      clearTimeout(tAviso);
      ventana.classList.toggle('is-pausado', v);
      bMaestro.setAttribute('aria-checked', v ? 'false' : 'true');
      maestroTxt.textContent = v ? 'Todo el despliegue está en pausa' : 'Todo el despliegue está activo';
      maestroKn.meta = v ? 0 : 1;
      let n = 0;
      banderas.forEach(f => {
        if (f.on) n++;
        f.kn.meta = efectiva(f) ? 1 : 0;
        if (v) { f.kn.x = f.kn.meta; f.kn.v = 0; f.golpe = true; } else f.golpe = false;     // el golpe seco: sin resorte
        pintaFila(f);
      });
      if (v) { maestroKn.x = 0; maestroKn.v = 0; bMaestro.classList.add('is-golpe'); } else bMaestro.classList.remove('is-golpe');
      recalcula(v ? ONDA.golpe : ONDA.vuelta);
      if (v) {
        golpeT0 = performance.now();
        // un golpe seco en todo el panel
        if (!reduceMQ.matches) ventana.animate([{ transform: 'translate(0, 0)' }, { transform: 'translate(-7px, 2px)', offset: .14 }, { transform: 'translate(6px, -1px)', offset: .3 }, { transform: 'translate(-4px, 1px)', offset: .5 }, { transform: 'translate(2px, 0)', offset: .72 }, { transform: 'translate(0, 0)' }], { duration: 340, easing: 'cubic-bezier(.2, .8, .3, 1)' });
        avisoTxt.textContent = n + (n === 1 ? ' función pausada' : ' funciones pausadas');
        aviso.hidden = false; void aviso.offsetWidth; aviso.classList.add('is-visible');
        tAviso = setTimeout(() => cierraAviso(), 9000);
      } else cierraAviso();
      if (!silencio) anuncia(v ? 'Revertido: ' + n + ' funciones pausadas' : 'Despliegue reactivado');
      arranca();
    }
    function cierraAviso() {
      aviso.classList.remove('is-visible');
      setTimeout(() => { if (!aviso.classList.contains('is-visible')) aviso.hidden = true; }, reduceMQ.matches ? 0 : 260);
    }
    bMaestro.addEventListener('click', () => pausa(!pausado));
    bDeshacer.addEventListener('click', () => pausa(false));

    /* ── eventos de cada fila ────────────────────────────────────── */
    banderas.forEach(f => {
      f.sw.addEventListener('click', () => { if (!pausado) ponActiva(f, !f.on); });
      f.li.addEventListener('pointerdown', () => selecciona(f));
      f.li.addEventListener('focusin', () => selecciona(f));
      f.mas.addEventListener('click', e => abreMenu(f, e.detail === 0));
      // la barra: arrastrar (con imán en 25, 50, 75 y 100) o usar el teclado
      const desde = e => {
        const r = f.barra.getBoundingClientRect();
        let v = lim((e.clientX - r.left) / r.width, 0, 1) * 100;
        for (const m of [0, 25, 50, 75, 100]) if (Math.abs(v - m) < 1.6) v = m;
        ponPct(f, v);
      };
      let arrastra = false;
      f.barra.addEventListener('pointerdown', e => {
        if (pausado || (e.pointerType === 'mouse' && e.button !== 0)) return;
        try { f.barra.setPointerCapture(e.pointerId); } catch (_) {}
        arrastra = true; f.barra.classList.add('is-arrastra'); selecciona(f); desde(e); arranca();
      });
      f.barra.addEventListener('pointermove', e => { if (arrastra) desde(e); });
      const fin = () => { arrastra = false; f.barra.classList.remove('is-arrastra'); };
      f.barra.addEventListener('pointerup', fin); f.barra.addEventListener('pointercancel', fin); f.barra.addEventListener('lostpointercapture', fin);
      f.barra.addEventListener('keydown', e => {
        if (pausado) return;
        const paso = e.shiftKey ? 10 : 1; let v = null;
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') v = f.pct + paso;
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') v = f.pct - paso;
        else if (e.key === 'PageUp') v = f.pct + 10; else if (e.key === 'PageDown') v = f.pct - 10;
        else if (e.key === 'Home') v = 0; else if (e.key === 'End') v = 100;
        if (v !== null) { e.preventDefault(); ponPct(f, v); }
      });
    });

    /* ── restablecer: de vuelta al estado de ejemplo ─────────────── */
    function restablece() {
      cierraMenu(); cierraAviso(); clearTimeout(tAviso);
      if (pausado) pausa(false, true);
      banderas.forEach(f => {
        const d = f.def;
        ponActiva(f, !!d.activa, true);
        ponPct(f, d.pct, true);
        f.reglas.slice().forEach(k => { if (!(d.reglas || []).includes(k)) quita(f, k, true); });
        (d.reglas || []).forEach(k => anade(f, k, true));
        clearTimeout(f.tMover);
      });
      // cada fila a su grupo y en su orden de partida
      flip(() => banderas.forEach(f => (f.pct === 100 ? gEst : gDesp).appendChild(f.li)));
      selecciona(banderas[0]);
      anuncia('Panel restablecido');
    }
    bReset.addEventListener('click', restablece);

    /* ── el bucle: los resortes, la cifra y el enjambre ──────────── */
    let raf = 0, ultimo = 0;
    function mideFilas() { banderas.forEach(f => { f.W = f.barra.clientWidth || 400; }); }
    function tick(ts) {
      raf = 0;
      const dt = lim((ts - (ultimo || ts)) / 1000, 0, .05); ultimo = ts;
      const quieto = reduceMQ.matches;
      const sw = (b, kn, g) => {
        const rec = g ? 28 : 20;
        const x = kn.x * rec, estira = 1 + lim(Math.abs(kn.v) * (g ? .0009 : .0011), 0, .32);
        return 'translate3d(' + x.toFixed(2) + 'px,0,0) scaleX(' + estira.toFixed(3) + ')';
      };
      avanza(maestroKn, dt); if (quieto) { maestroKn.x = maestroKn.meta; maestroKn.v = 0; }
      const tm = sw(bMaestro, maestroKn, true); if (tm !== bMaestro.firstChild.__t) { bMaestro.firstChild.style.transform = tm; bMaestro.firstChild.__t = tm; }
      banderas.forEach(f => {
        avanza(f.kn, dt); avanza(f.pv, dt); avanza(f.nv, dt);
        if (quieto) { f.kn.x = f.kn.meta; f.pv.x = f.pv.meta; f.nv.x = f.nv.meta; f.kn.v = f.pv.v = f.nv.v = 0; }
        const tk = sw(f.sw, f.kn, false); if (tk !== f.trK) { f.sw.firstChild.style.transform = tk; f.trK = tk; }
        const p = lim(f.pv.x, -2, 102) / 100, tp = 'translate3d(' + (p * f.W).toFixed(2) + 'px,0,0)';
        if (tp !== f.trP) { f.pulgar.style.transform = tp; f.relleno.style.transform = 'scaleX(' + lim(p, 0, 1).toFixed(4) + ')'; f.trP = tp; }
        const tn = 'translate3d(0,' + (-lim(f.nv.x, 0, 100) * 1.1).toFixed(3) + 'em,0)';
        if (tn !== f.trN) { f.cinta.style.transform = tn; f.trN = tn; }
      });
      // los puntos: cada uno es un resorte hacia su nivel, con la onda como retraso
      const ahora = performance.now();
      for (let i = 0; i < PUNTOS; i++) {
        const d = U[i];
        if (d.cambia >= 0 && ahora >= d.cambia) { d.meta = d.nuevo; d.cambia = -1; if (d.meta > d.lv + .2) d.v += 2.2; }
        if (quieto) { d.lv = d.meta; d.v = 0; continue; }
        d.v += (MUELLE.punto[0] * (d.meta - d.lv) - MUELLE.punto[1] * d.v) * dt; d.lv += d.v * dt;
      }
      avanza(alc, dt); if (quieto) { alc.x = alc.meta; alc.v = 0; }
      const txt = miles(Math.max(0, alc.x)); if (txt !== dAlcance.textContent) dAlcance.textContent = txt;
      pintaEnjambre(ts);
      raf = requestAnimationFrame(tick);
    }
    function arranca() { if (!raf) raf = requestAnimationFrame(tick); }

    /* ── el estado de partida ────────────────────────────────────── */
    banderas.forEach(f => {
      (f.def.pct === 100 ? gEst : gDesp).appendChild(f.li);
      f.reglas.forEach(k => f.fichas.appendChild(fichaEl(f, k)));
      f.kn.x = f.kn.meta = f.on ? 1 : 0;
    });
    mideLienzo(); mideFilas();
    if (window.ResizeObserver) { new ResizeObserver(() => { mideLienzo(); mideFilas(); }).observe(lienzo); new ResizeObserver(mideFilas).observe(lista); }
    else addEventListener('resize', () => { mideLienzo(); mideFilas(); });
    sel = banderas[0]; dNombre.textContent = sel.nombre;
    banderas.forEach(pintaFila);
    cuentas();
    recalcula('directo');
    U.forEach(d => { d.lv = d.meta; }); alc.x = alc.meta;
    tick(0); ultimo = 0;

    return {
      pon(id, c) { const f = banderas.find(x => x.id === id); if (!f) return; if (c.activa !== undefined) ponActiva(f, !!c.activa); if (c.pct !== undefined) ponPct(f, c.pct); },
      anade(id, k) { const f = banderas.find(x => x.id === id); if (f) anade(f, k); },
      pausa, restablece,
      estado: () => banderas.map(f => ({ id: f.id, activa: f.on, pct: f.pct, reglas: f.reglas.slice() }))
    };
  }

  window.Piloto = Piloto;
})();
