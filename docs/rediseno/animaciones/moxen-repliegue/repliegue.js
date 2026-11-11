/* =====================================================================
   Repliegue · Moxen
   La barra lateral de un panel, que se repliega en un riel de íconos
   con un resorte en vez de plegarse de golpe. Al replegar (botón, ⌘B /
   Ctrl+B o «[»), el borde de la barra viaja de 264 a 72 px: las
   etiquetas se desvanecen y se corren a la izquierda, escalonadas; los
   títulos de grupo pasan a rayas finas; la insignia se vuelve un punto
   en la esquina de su ícono; la píldora del activo pasa de fila ancha a
   cuadrado redondeado, y el área principal se desplaza a la vez (FLIP).
   Replegada, cada ícono muestra una etiqueta flotante que viaja de uno
   a otro con un resorte, y «Proyectos» abre sus subelementos como menú.
   La píldora viaja de fila en fila al navegar y los subelementos se
   pliegan con resorte. En el teléfono, la barra es un cajón que entra
   desde la izquierda sobre un velo (Esc, el velo o deslizar lo cierran).

     const b = Repliegue(document.querySelector('[data-repliegue]'), {
       replegada: false,                 // cómo empieza
       atajo: true,                      // ⌘B / Ctrl+B y «[»
       alCambiar: replegada => { … },
       alNavegar: ({ nombre, href }) => { … },
     });
     b.replegar(true);   b.alterna();   b.navega('#calendario');

   El HTML: .rp-lateral > .rp-panel con las filas (.rp-item); una fila
   con aria-controls abre su .rp-sub. Lo que debe seguir a la barra en el
   área principal lleva data-rp-sigue. Todo lo que se mueve es transform,
   opacity o clip-path. Sin dependencias.
   ===================================================================== */
(function () {
  'use strict';

  /* Un resorte amortiguado por cada cosa que se mueve, con el paso real
     del cuadro (dt): así va igual a 60 que a 120 Hz. */
  const resorte = (x, k, c) => ({ x, v: 0, meta: x, k, c });
  function avanza(r, dt) { r.v += (r.k * (r.meta - r.x) - r.c * r.v) * dt; r.x += r.v * dt; }
  const sujeta = (v, a, b) => Math.max(a, Math.min(b, v));
  // el de la barra: amortiguado .77, pasa un 2 % del riel y vuelve
  const BARRA = [230, 23.5];

  function Repliegue(app, opciones) {
    const o = Object.assign({ replegada: false, atajo: true, alCambiar: null, alNavegar: null, movil: 760 }, opciones);
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const $ = s => app.querySelector(s), $$ = s => Array.from(app.querySelectorAll(s));
    const lateral = $('.rp-lateral'), panel = $('.rp-panel'), borde = $('.rp-borde'), nav = $('.rp-nav');
    const pildoraEl = $('.rp-pildora'), buscaFondo = $('.rp-buscar-fondo'), boton = $('.rp-replegar');
    const botonTexto = boton.querySelector('.rp-texto'), velo = $('.rp-velo'), menuBtn = $('.rp-menu');
    const principal = $('.rp-principal');
    const globo = $('.rp-globo'), globoCaja = $('.rp-globo-caja'), globoTexto = $('.rp-globo-texto'), globoMenu = $('.rp-globo-menu');
    const css = getComputedStyle(app);
    const ANCHO = parseFloat(css.getPropertyValue('--rp-ancho')) || 264;
    const RIEL = parseFloat(css.getPropertyValue('--rp-riel')) || 72;
    const D = ANCHO - RIEL;
    const GW = globoCaja.offsetWidth, GH = globoCaja.offsetHeight;
    const enMovil = matchMedia('(max-width: ' + o.movil + 'px)');

    /* ── las filas ────────────────────────────────────────────────── */
    const filas = Array.from(nav.children).filter(el => el !== pildoraEl).map(el => ({ el, top: 0, alto: 0, subs: [] }));
    const items = $$('.rp-item');
    const enlaces = $$('.rp-nav > a.rp-item');
    const subs = $$('.rp-sub').map(el => {
      const padre = nav.querySelector('[aria-controls="' + el.id + '"]');
      return { el, padre, lista: el.firstElementChild, H: 0, L: 0, h: resorte(0, 340, 31), abierto: padre.getAttribute('aria-expanded') === 'true' };
    });
    // cada fila sabe qué subelementos tiene encima: su desplazamiento es lo que les falta por abrirse o cerrarse
    filas.forEach((f, i) => { f.subs = subs.filter(s => filas.findIndex(g => g.el === s.el) < i); });
    const desplaza = f => f.subs.reduce((a, s) => a + s.h.x - s.L, 0);
    const filaDe = el => filas.find(f => f.el === el);

    // el escalonado: --rp-i al replegar (de arriba abajo) y --rp-j al desplegar (al revés)
    const conEtiqueta = items.filter(el => el.querySelector('.rp-etq')).concat($$('.rp-grupo'))
      .sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    conEtiqueta.forEach((el, i) => el.querySelectorAll('.rp-etq').forEach(e => {
      e.style.setProperty('--rp-i', i); e.style.setProperty('--rp-j', conEtiqueta.length - 1 - i);
    }));

    /* ── estado y resortes ────────────────────────────────────────── */
    let replegada = false, movil = enMovil.matches, cajonAbierto = false;
    const p = resorte(0, BARRA[0], BARRA[1]);                 // 0 abierta, 1 replegada
    const sigue = $$('[data-rp-sigue]').map(el => ({ el, x: resorte(0, BARRA[0], BARRA[1]) }));
    const pildora = { y: resorte(0, 420, 34), fila: null };
    const G = { y: resorte(0, 460, 34), w: resorte(0, 520, 38), h: resorte(34, 520, 38), op: resorte(0, 420, 34), item: null, fijo: false };
    const cajon = resorte(0, 360, 34);
    let navTop = 0, centros = new Map(), reloj = 0, relojTexto = 0, anchoCajon = 296;

    /* ── medir (solo en los eventos, nunca dentro del bucle) ──────── */
    function mide() {
      const a = app.getBoundingClientRect();
      navTop = nav.getBoundingClientRect().top - a.top;
      filas.forEach(f => { f.top = f.el.offsetTop; f.alto = f.el.offsetHeight; });
      subs.forEach(s => { s.H = s.lista.offsetHeight; });
      anchoCajon = lateral.offsetWidth || anchoCajon;
      // las filas de fuera de la navegación no se mueven: su centro se guarda una vez
      items.filter(el => !nav.contains(el)).forEach(el => { const r = el.getBoundingClientRect(); centros.set(el, r.top - a.top + r.height / 2); });
    }
    const centro = el => {
      const f = filaDe(el);
      return f ? navTop + f.top + desplaza(f) + f.alto / 2 : centros.get(el) || 0;
    };

    /* ── los subelementos ─────────────────────────────────────────── */
    /* El alto de .rp-sub cambia de golpe (las filas de abajo se corrigen
       con su desplazamiento) y la lista se recorta con el resorte. Con la
       barra replegada no se ven: «Proyectos» los abre como menú flotante. */
    function aplicaSubs() {
      subs.forEach(s => {
        s.H = s.lista.offsetHeight;
        const ve = s.abierto && (!replegada || movil);
        const L = ve ? s.H : 0;
        if (L !== s.L) { s.L = L; s.el.style.height = L + 'px'; }
        s.h.meta = L;
        s.el.classList.toggle('is-abierto', ve);
        s.el.inert = !ve;
        s.padre.setAttribute('aria-expanded', String(s.abierto));
      });
    }

    /* ── navegar ──────────────────────────────────────────────────── */
    const activa = () => enlaces.find(a => a.hasAttribute('aria-current')) ||
      (subs.find(s => s.lista.querySelector('[aria-current]')) || {}).padre || null;

    // la píldora se mide en el espacio de su fila; al cambiar de fila conserva dónde se ve
    function llevaPildora(salta) {
      const visto = pildora.fila ? pildora.y.x + desplaza(pildora.fila) : null;
      const f = filaDe(activa());
      pildora.fila = f || null;
      if (!f) return;
      pildora.y.meta = f.top;
      if (visto === null || salta || reduce) { pildora.y.x = f.top; pildora.y.v = 0; }
      else pildora.y.x = visto - desplaza(f);
    }

    function navega(destino, desdeTeclado) {
      const el = typeof destino === 'string' ? $$('.rp-app a').find(a => a.getAttribute('href') === destino) : destino;
      if (!el) return;
      const sub = subs.find(s => s.padre === el);
      const enSub = subs.find(s => s.lista.contains(el));
      const yaActiva = activa() === el && !enSub;
      const visto = pildora.fila ? pildora.y.x + desplaza(pildora.fila) : null;
      if (sub && yaActiva && !replegada) sub.abierto = !sub.abierto;     // la segunda vez, pliega
      else {
        $$('.rp-app [aria-current]').forEach(a => { if (a.closest('.rp-lateral') || a.closest('.rp-globo')) a.removeAttribute('aria-current'); });
        el.setAttribute('aria-current', 'page');
        const gemelo = globoMenu.querySelector('[href="' + el.getAttribute('href') + '"]') || subs.reduce((r, s) => r || s.lista.querySelector('[href="' + el.getAttribute('href') + '"]'), null);
        if (gemelo && gemelo !== el) gemelo.setAttribute('aria-current', 'page');
        // se abre la sección elegida; las demás se pliegan
        subs.forEach(s => { s.abierto = s === sub ? true : s === enSub ? true : false; });
      }
      aplicaSubs();
      mide();
      pildora.fila = filaDe(activa());
      if (pildora.fila) {
        pildora.y.meta = pildora.fila.top;
        if (visto !== null && !reduce) pildora.y.x = visto - desplaza(pildora.fila);
        else pildora.y.x = pildora.y.meta;
      }
      if (replegada && !movil && sub) { muestra(el, true); if (desdeTeclado) { const a = globoMenu.querySelector('a'); if (a) a.focus(); } }
      else if (G.fijo) oculta(true);
      if (movil && !sub) cierraCajon();
      if (o.alNavegar) o.alNavegar({ nombre: nombreDe(el), href: el.getAttribute('href'), el });
      anda();
    }
    const nombreDe = el => (el.querySelector('.rp-texto b') || el.querySelector('.rp-texto') || el).textContent.trim();

    /* ── replegar y desplegar ─────────────────────────────────────── */
    function replegar(si) {
      si = !!si;
      if (movil) return si ? cierraCajon() : abreCajon();
      if (si === replegada) return;
      oculta(true);
      // FLIP: dónde se ve ahora lo que sigue a la barra, antes de cambiar la rejilla
      const antes = sigue.map(s => s.el.getBoundingClientRect().left);
      replegada = si;
      app.classList.toggle('is-replegada', si);
      sigue.forEach((s, i) => {
        const ahora = s.el.getBoundingClientRect().left - s.x.x;   // sin el desplazamiento que traía
        s.x.x = antes[i] - ahora; s.x.meta = 0;
      });
      p.meta = si ? 1 : 0;
      boton.setAttribute('aria-expanded', String(!si));
      // el texto del botón cambia cuando su etiqueta ya no se ve
      clearTimeout(relojTexto);
      relojTexto = setTimeout(() => { botonTexto.textContent = replegada ? 'Desplegar' : 'Replegar'; }, si && !reduce ? 260 : 0);
      aplicaSubs();
      mide();
      llevaPildora();
      if (reduce) sigue.forEach(s => { s.x.x = 0; s.x.v = 0; });
      pinta();
      anda();
      if (o.alCambiar) o.alCambiar(si);
    }
    const alterna = () => replegar(movil ? cajonAbierto : !replegada);

    /* ── el cajón del teléfono ────────────────────────────────────── */
    function abreCajon() {
      if (cajonAbierto) return;
      cajonAbierto = true; cajon.meta = 1;
      menuBtn.setAttribute('aria-expanded', 'true'); boton.setAttribute('aria-expanded', 'true');
      principal.inert = true;
      lateral.style.visibility = 'visible';
      anda();
      const a = activa() || items[0];
      setTimeout(() => a.focus({ preventScroll: true }), reduce ? 0 : 120);
    }
    function cierraCajon() {
      if (!cajonAbierto) return;
      cajonAbierto = false; cajon.meta = 0;
      menuBtn.setAttribute('aria-expanded', 'false'); boton.setAttribute('aria-expanded', 'false');
      principal.inert = false;
      if (lateral.contains(document.activeElement)) menuBtn.focus({ preventScroll: true });
      anda();
    }
    // deslizar el cajón hacia la izquierda lo cierra (con la velocidad del gesto)
    let arrastre = null;
    lateral.addEventListener('pointerdown', e => {
      if (!movil || !cajonAbierto || e.button > 0) return;
      arrastre = { x0: e.clientX, y0: e.clientY, x: e.clientX, t: e.timeStamp, v: 0, activo: false, id: e.pointerId };
    });
    lateral.addEventListener('pointermove', e => {
      if (!arrastre || e.pointerId !== arrastre.id) return;
      const dx = e.clientX - arrastre.x0;
      if (!arrastre.activo) {
        if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(e.clientY - arrastre.y0)) return;
        arrastre.activo = true; lateral.setPointerCapture(e.pointerId);
      }
      const dt = Math.max(1, e.timeStamp - arrastre.t);
      arrastre.v = (e.clientX - arrastre.x) / dt; arrastre.x = e.clientX; arrastre.t = e.timeStamp;
      cajon.x = cajon.meta = sujeta(1 + dx / anchoCajon, 0, 1); cajon.v = 0;
      pinta();
    });
    const suelta = e => {
      if (!arrastre || e.pointerId !== arrastre.id) return;
      const a = arrastre; arrastre = null;
      if (!a.activo) return;
      if (cajon.x < .6 || a.v < -.45) { cajon.v = a.v * 1000 / anchoCajon; cajonAbierto = true; cierraCajon(); }
      else { cajon.meta = 1; anda(); }
    };
    lateral.addEventListener('pointerup', suelta);
    lateral.addEventListener('pointercancel', suelta);
    velo.addEventListener('click', cierraCajon);
    menuBtn.addEventListener('click', abreCajon);

    /* ── la etiqueta flotante ─────────────────────────────────────── */
    // el menú flotante de cada fila con subelementos: copias de sus enlaces
    function armaMenu(s) {
      globoMenu.innerHTML = '<p><span></span><small></small></p>';
      globoMenu.firstChild.firstChild.textContent = nombreDe(s.padre);
      globoMenu.firstChild.lastChild.textContent = s.lista.children.length;
      globoMenu.setAttribute('aria-label', nombreDe(s.padre));
      s.lista.querySelectorAll('a').forEach(a => {
        const c = document.createElement('a');
        c.href = a.getAttribute('href'); c.textContent = a.textContent;
        if (a.hasAttribute('aria-current')) c.setAttribute('aria-current', 'page');
        c.addEventListener('click', e => { e.preventDefault(); navega(a); oculta(true); s.padre.focus({ preventScroll: true }); });
        globoMenu.appendChild(c);
      });
    }
    const mideTexto = document.createElement('span');
    mideTexto.className = 'rp-globo-mide';
    globo.appendChild(mideTexto);

    function muestra(el, fijo) {
      if (!replegada || movil) return;
      clearTimeout(reloj);
      const s = subs.find(x => x.padre === el);
      const nuevo = G.op.x < .05 || G.op.meta === 0;
      if (s) {
        armaMenu(s);
        globo.classList.add('is-menu');
        G.w.meta = GW; G.h.meta = 34 + s.lista.children.length * 36 + 6;
      } else {
        globo.classList.remove('is-menu');
        const span = globoTexto.children[0], cifra = globoTexto.children[1], tecla = globoTexto.children[2];
        const ins = el.querySelector('.rp-insignia'), kb = el.querySelector('kbd');
        const texto = el === boton ? 'Desplegar' : nombreDe(el).replace(/…$/, '');
        if (span.textContent !== texto) {
          span.textContent = texto;
          globoTexto.classList.remove('is-cambia'); void globoTexto.offsetWidth; globoTexto.classList.add('is-cambia');
        }
        cifra.textContent = ins ? ins.textContent : '';
        tecla.textContent = kb ? kb.textContent : '';
        mideTexto.textContent = texto;
        G.w.meta = 24 + mideTexto.offsetWidth + (ins ? 26 : 0) + (kb ? 8 + kb.offsetWidth : 0);
        G.h.meta = 34;
      }
      const sigueFijo = G.fijo && G.item === el;
      G.item = el; G.fijo = !!fijo || sigueFijo;
      G.op.meta = 1;
      globo.setAttribute('aria-hidden', s ? 'false' : 'true');
      // si no estaba, aparece ya junto a su ícono (y crece desde la izquierda)
      if (nuevo) { G.y.x = G.y.meta = centro(el) - 17; G.y.v = 0; G.w.x = G.w.meta * .7; G.h.x = Math.min(G.h.meta, 34); }
      anda();
    }
    function oculta(ya) {
      clearTimeout(reloj);
      const fuera = () => { G.op.meta = 0; G.item = null; G.fijo = false; globo.setAttribute('aria-hidden', 'true'); anda(); };
      if (ya) fuera(); else reloj = setTimeout(() => { if (!G.fijo) fuera(); }, 140);
    }
    /* Solo cuenta el puntero dentro del riel: mientras la barra se pliega,
       la parte de la fila que aún no se recorta no debe abrir etiquetas. */
    const enRiel = e => e.clientX - app.getBoundingClientRect().left < RIEL;
    items.forEach(el => {
      const ve = e => { if (e.pointerType !== 'touch' && replegada && enRiel(e) && (G.item !== el || !G.op.meta)) muestra(el); };
      el.addEventListener('pointerenter', ve);
      el.addEventListener('pointermove', ve);
      el.addEventListener('pointerleave', () => oculta());
      el.addEventListener('focus', () => { if (replegada) muestra(el); });
      el.addEventListener('blur', e => { if (!globo.contains(e.relatedTarget)) oculta(); });
    });
    globo.addEventListener('pointerenter', () => clearTimeout(reloj));
    globo.addEventListener('pointerleave', () => { G.fijo = false; oculta(); });
    globo.addEventListener('focusout', e => { if (!globo.contains(e.relatedTarget) && e.relatedTarget !== G.item) oculta(true); });

    /* ── el bucle de los resortes ─────────────────────────────────── */
    let raf = 0, previo = 0;
    function anda() { if (!raf) { previo = 0; raf = requestAnimationFrame(cuadro); } }
    function cuadro(t) {
      const dt = previo ? Math.min(1 / 30, (t - previo) / 1000) : 0;
      previo = t;
      let vivo = false;
      const mueve = (r, e) => {
        if (reduce) { r.x = r.meta; r.v = 0; return; }
        avanza(r, dt);
        if (Math.abs(r.meta - r.x) > e || Math.abs(r.v) > e) vivo = true;
      };
      mueve(p, .001);
      sigue.forEach(s => mueve(s.x, .05));
      subs.forEach(s => mueve(s.h, .05));
      mueve(pildora.y, .05);
      if (G.item) G.y.meta = centro(G.item) - 17;
      mueve(G.y, .05); mueve(G.w, .05); mueve(G.h, .05); mueve(G.op, .003);
      if (!arrastre || !arrastre.activo) mueve(cajon, .001);
      pinta();
      raf = vivo ? requestAnimationFrame(cuadro) : 0;
    }

    // el bucle solo escribe: todo lo que se lee del layout se midió en los eventos
    function pinta() {
      if (!movil) {
        // el recorte puede pasarse un poco del riel (el resorte rebota), nunca abrir de más
        const r = sujeta(p.x, 0, 1.12) * D;
        panel.style.clipPath = 'inset(0 ' + r.toFixed(2) + 'px 0 0)';
        borde.style.transform = 'translate3d(' + (ANCHO - r - 1).toFixed(2) + 'px,0,0)';
        const c = 'inset(0 ' + sujeta(p.x * D, 0, D + 4).toFixed(2) + 'px 0 0 round 10px)';
        buscaFondo.style.clipPath = c;
        pildoraEl.style.clipPath = c;
        sigue.forEach(s => { s.el.style.transform = Math.abs(s.x.x) < .05 ? '' : 'translate3d(' + s.x.x.toFixed(2) + 'px,0,0)'; });
      } else {
        lateral.style.transform = 'translate3d(' + ((cajon.x - 1) * (anchoCajon + 24)).toFixed(2) + 'px,0,0)';
        lateral.style.visibility = cajon.x < .002 && cajon.meta === 0 ? 'hidden' : 'visible';
        velo.style.opacity = sujeta(cajon.x, 0, 1).toFixed(3);
        velo.style.visibility = cajon.x < .002 && cajon.meta === 0 ? 'hidden' : 'visible';
      }
      filas.forEach(f => {
        const d = desplaza(f);
        f.el.style.transform = Math.abs(d) < .05 ? '' : 'translate3d(0,' + d.toFixed(2) + 'px,0)';
      });
      subs.forEach(s => {
        s.lista.style.clipPath = 'inset(0 0 ' + Math.max(0, s.H - s.h.x).toFixed(2) + 'px 0)';
        s.lista.style.visibility = s.h.x < .5 && s.h.meta === 0 ? 'hidden' : '';
      });
      if (pildora.fila) pildoraEl.style.transform = 'translate3d(0,' + (pildora.y.x + desplaza(pildora.fila)).toFixed(2) + 'px,0)';
      pildoraEl.style.opacity = pildora.fila ? '1' : '0';
      const op = sujeta(G.op.x, 0, 1);
      globo.style.transform = 'translate3d(' + ((1 - op) * -10).toFixed(2) + 'px,' + G.y.x.toFixed(2) + 'px,0)';
      globo.style.opacity = op.toFixed(3);
      globo.style.visibility = op < .01 && G.op.meta === 0 ? 'hidden' : 'visible';
      globoCaja.style.clipPath = 'inset(0 ' + Math.max(0, GW - G.w.x).toFixed(2) + 'px ' + Math.max(0, GH - G.h.x).toFixed(2) + 'px 0 round 10px)';
    }

    /* ── teclado y clics ──────────────────────────────────────────── */
    enlaces.concat($$('.rp-sub-lista a')).forEach(a => a.addEventListener('click', e => { navega(a, e.detail === 0); }));
    boton.addEventListener('click', alterna);
    // ↑ y ↓ recorren la barra (Tab también), Inicio y Fin van a los extremos
    lateral.addEventListener('keydown', e => {
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
      const lista = Array.from(lateral.querySelectorAll('.rp-item, .rp-sub-lista a')).filter(el => !el.closest('[inert]'));
      const i = lista.indexOf(document.activeElement);
      if (i < 0) return;
      e.preventDefault();
      const j = e.key === 'Home' ? 0 : e.key === 'End' ? lista.length - 1 : sujeta(i + (e.key === 'ArrowDown' ? 1 : -1), 0, lista.length - 1);
      lista[j].focus();
    });
    globo.addEventListener('keydown', e => {
      const lista = Array.from(globoMenu.querySelectorAll('a')), i = lista.indexOf(document.activeElement);
      if (e.key === 'Escape') { e.preventDefault(); const v = G.item; oculta(true); if (v) v.focus(); }
      else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && i >= 0) { e.preventDefault(); lista[sujeta(i + (e.key === 'ArrowDown' ? 1 : -1), 0, lista.length - 1)].focus(); }
    });
    const esCampo = el => el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        if (movil && cajonAbierto) { e.preventDefault(); cierraCajon(); }
        else if (G.op.meta) oculta(true);
        return;
      }
      if (!o.atajo || e.altKey) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') { e.preventDefault(); alterna(); }
      else if (e.key === '[' && !e.metaKey && !e.ctrlKey && !esCampo(e.target)) { e.preventDefault(); alterna(); }
    });

    // al cruzar el ancho del teléfono, la barra cambia de modo (y se acomoda sin animar)
    function modo() {
      movil = enMovil.matches;
      app.classList.toggle('is-movil', movil);
      if (movil) {
        app.classList.remove('is-replegada');
        cajonAbierto = false; cajon.x = cajon.meta = 0; principal.inert = false;
        ['clipPath', 'transform'].forEach(k => { panel.style[k] = ''; borde.style[k] = ''; });
        sigue.forEach(s => { s.x.x = s.x.meta = 0; s.el.style.transform = ''; });
        boton.setAttribute('aria-expanded', 'false'); menuBtn.setAttribute('aria-expanded', 'false');
        botonTexto.textContent = 'Cerrar';
        oculta(true);
      } else {
        lateral.style.transform = ''; lateral.style.visibility = ''; principal.inert = false;
        app.classList.toggle('is-replegada', replegada);
        p.x = p.meta = replegada ? 1 : 0;
        boton.setAttribute('aria-expanded', String(!replegada));
        botonTexto.textContent = replegada ? 'Desplegar' : 'Replegar';
      }
      aplicaSubs(); mide();
      subs.forEach(s => { s.h.x = s.h.meta; s.h.v = 0; });
      llevaPildora(true);
      pinta();
    }
    enMovil.addEventListener('change', modo);
    addEventListener('resize', () => { mide(); llevaPildora(true); pinta(); });

    replegada = !!o.replegada && !movil;
    modo();
    // la fuente llega después: se vuelve a medir sin animar
    if (document.fonts) document.fonts.ready.then(() => { aplicaSubs(); mide(); subs.forEach(s => { s.h.x = s.h.meta; }); llevaPildora(true); pinta(); });

    return {
      replegar, alterna, navega,
      replegada: () => replegada,
    };
  }

  window.Repliegue = Repliegue;
})();
