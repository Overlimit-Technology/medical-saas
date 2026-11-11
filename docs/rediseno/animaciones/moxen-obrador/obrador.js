/* =====================================================================
   Obrador · Moxen
   Una bandeja de tareas en segundo plano (exportar, importar, copias) que
   se pliega en una sola píldora y avisa al terminar.

   · Cada botón de la aplicación lanza una tarea: la bandeja crece con
     resorte y trae una fila con su barra de progreso (que avanza a trompicones,
     como una tarea de verdad), un botón de pausa y otro para cancelar.
   · El chevron pliega la bandeja: las filas se recogen hacia la esquina en una
     píldora con un anillo que promedia el avance de todas y un contador
     «3 en curso» cuya cifra rueda al cambiar. Tocar la píldora la abre otra vez.
   · Cuando una tarea termina, su barra se encoge, el icono se vuelve un ✓ verde
     que se dibuja y un botón «Descargar» se desliza desde el borde. Si una
     falla, su fila se sacude y se tiñe de coral con «Reintentar» (que la reanuda
     donde iba) sin frenar a las demás.
   · Al acabar todas, la bandeja se recoge, la píldora dice «Todo listo» con su ✓
     y a los pocos segundos se disuelve, salvo que el cursor (o el foco) esté
     encima: entonces se queda hasta que te vayas.
   · Accesible: la bandeja es una región con la lista de tareas, cada barra es un
     progressbar con su valor, los botones llevan su etiqueta, Esc pliega y un
     aviso hablado cuenta cuándo termina o falla algo. Con movimiento reducido
     no hay resortes ni rebotes: la bandeja cambia de tamaño de una vez (el
     progreso sí avanza: es información, no adorno).

   Montaje (se inicia solo sobre [data-obrador]; el HTML de esta demo es la plantilla):
     const o = Obrador(document.querySelector('[data-obrador]'), {
       tareas: TAREAS,            // { exportar: { t, meta, tam, dur, ic, falla }, … }
       recoge: 700,               // ms desde que todo está listo hasta que se pliega
       permanece: 1400,           // ms que la píldora «Todo listo» sigue a la vista
       alTerminar: ({ tipo, titulo }) => {},      // también alFallar y alDescargar
     });
     o.lanza('exportar');  o.pliega();  o.abre();

   CONECTAR TAREAS DE VERDAD: cada tarea de TAREAS puede traer ejecuta(progreso, señal),
   una función que devuelve una promesa: llama a progreso(0…1) mientras avanza, resuelve
   al terminar y rechaza si falla (la fila muestra «Reintentar», que la vuelve a llamar).
   La señal (AbortSignal) se cancela si la persona quita la fila. Sin ejecuta, el
   avance es una simulación determinista (no hay azar: la página y el vídeo coinciden).

   Qué cambia qué: los colores y el estado están al principio de obrador.css (--ob-azul
   es el único acento, --ob-verde y --ob-coral los estados); las tareas, en TAREAS;
   los resortes, juntos en MUELLES. Sin dependencias.
   ===================================================================== */
(function () {
  'use strict';

  /* ── utilidades ───────────────────────────────────────────────────── */
  const mq = matchMedia('(prefers-reduced-motion: reduce)');
  const quieto = () => mq.matches;
  const lim = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const resorte = (x, par) => ({ x, v: 0, meta: x, k: par.k, c: par.c });
  function avanza(r, dt) {
    for (let t = dt; t > 0;) {
      const h = Math.min(t, 1 / 240);
      r.v += (r.k * (r.meta - r.x) - r.c * r.v) * h;
      r.x += r.v * h;
      t -= h;
    }
  }
  const enReposo = r => Math.abs(r.v) < .02 && Math.abs(r.meta - r.x) < .01;
  const MUELLES = {
    abre: { k: 250, c: 24 },        // el plegado y el desplegado de la bandeja
    alto: { k: 230, c: 21 },        // lo que crece o se encoge cuando llega o se va una fila
    fila: { k: 220, c: 17 },        // una fila que entra
    ok: { k: 330, c: 16 },          // el ✓ y el contador
    base: { k: 380, c: 20 },
  };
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
  const AN = { cerrada: { w: 232, h: 56, r: 28 }, abierta: { w: 392, r: 22 }, cab: 62, fila: 78, pie: 4 };
  const MAXFILAS = 4;

  /* ── los iconos y las tareas de la demostración ───────────────────── */
  const ICONOS = {
    bajar: '<path d="M12 4.8v10.2M8 11.2l4 4 4-4M5.6 19.4h12.8"/>',
    subir: '<path d="M12 15.2V5M8 8.8l4-4 4 4M5.6 19.4h12.8"/>',
    copia: '<ellipse cx="12" cy="6.8" rx="6.4" ry="2.5"/><path d="M5.6 6.8v10.4c0 1.4 2.9 2.5 6.4 2.5s6.4-1.1 6.4-2.5V6.8M5.6 12c0 1.4 2.9 2.5 6.4 2.5s6.4-1.1 6.4-2.5"/>',
  };
  const TAREAS = {
    exportar: { t: 'Exportar clientes', meta: 'CSV', tam: '2,4 MB', dur: 1.8, ic: 'bajar' },
    importar: { t: 'Importar pedidos', meta: 'XLSX', tam: '5,1 MB', dur: 2.4, ic: 'subir', falla: .55 },
    copia: { t: 'Copia de seguridad', meta: 'Completa', tam: '48 MB', dur: 3.4, ic: 'copia' },
  };

  function Obrador(raiz, opc) {
    opc = Object.assign({ tareas: TAREAS, recoge: 700, permanece: 1400, alTerminar: null, alFallar: null, alDescargar: null }, opc || {});
    const bandeja = raiz.querySelector('[data-bandeja]');
    const detalle = raiz.querySelector('[data-detalle]');
    const pildora = raiz.querySelector('[data-pildora]');
    const lista = raiz.querySelector('[data-lista]');
    const resumen = raiz.querySelector('[data-resumen]');
    const botonPlegar = raiz.querySelector('[data-plegar]');
    const arco = raiz.querySelector('[data-anillo-arco]');
    const tira = raiz.querySelector('[data-rueda] .ob-tira');
    const pildoraTx = raiz.querySelector('[data-pildora-tx]');
    const vivo = raiz.querySelector('[data-vivo]');
    const ventana = raiz.querySelector('[data-ventana]') || raiz;
    let ancho = AN.abierta.w;                   // el ancho de la bandeja abierta: 392 px, o lo que quepa en una pantalla pequeña
    function mide() {
      ancho = lim(ventana.clientWidth - 24, 280, 392);
      raiz.style.setProperty('--ob-ancho', ancho + 'px');
    }
    mide();
    addEventListener('resize', () => { mide(); aplica(); });

    raiz.style.setProperty('--ob-muelle', muelle(MUELLES.base.k, MUELLES.base.c));
    raiz.style.setProperty('--ob-muelle-ok', muelle(MUELLES.ok.k, MUELLES.ok.c));
    raiz.style.setProperty('--ob-muelle-fila', muelle(MUELLES.fila.k, MUELLES.fila.c));

    const tareas = [];                          // las tareas, en orden
    const yaFallo = {};                         // una tarea con «falla» falla la primera vez que se lanza
    const sp = { abre: resorte(1, MUELLES.abre), alto: resorte(AN.cab, MUELLES.alto) };
    let abierta = true, visible = false, secuencia = 0, raf = 0, ultimo = 0;
    let encima = false, timers = [], ultimoBoton = null;
    const espera = (f, ms) => { const id = setTimeout(f, ms); timers.push(id); return id; };
    const limpia = () => { timers.forEach(clearTimeout); timers = []; };
    const anuncia = txt => { vivo.textContent = ''; setTimeout(() => { vivo.textContent = txt; }, 40); };

    /* ── una tarea ──────────────────────────────────────────────────── */
    function creaFila(rec) {
      const d = rec.def;
      const li = document.createElement('li');
      li.className = 'ob-fila';
      li.innerHTML =
        '<span class="ob-ico" aria-hidden="true">' +
          '<svg class="ob-i-tipo" viewBox="0 0 24 24">' + ICONOS[d.ic] + '</svg>' +
          '<svg class="ob-i-ok" viewBox="0 0 24 24"><path d="m6.2 12.6 3.9 3.9 7.7-8.4" pathLength="1"/></svg>' +
          '<svg class="ob-i-err" viewBox="0 0 24 24"><path d="M12 6.6v6.4M12 16.8v.2" pathLength="1"/></svg>' +
        '</span>' +
        '<div class="ob-cuerpo"><span class="ob-titulo"></span><span class="ob-sub"></span>' +
          '<div class="ob-barra-caja"><div><div class="ob-pista" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><div class="ob-relleno"></div></div></div></div>' +
        '</div>' +
        '<div class="ob-acc">' +
          '<button class="ob-mini" type="button" data-pausa><svg class="ob-i-pausa" viewBox="0 0 24 24"><path d="M9 6.6v10.8M15 6.6v10.8"/></svg><svg class="ob-i-play" viewBox="0 0 24 24"><path d="M8.6 6.4v11.2l8.8-5.6Z"/></svg></button>' +
          '<button class="ob-mini" type="button" data-cancela><svg viewBox="0 0 24 24"><path d="m7.4 7.4 9.2 9.2M16.6 7.4l-9.2 9.2"/></svg></button>' +
          '<button class="ob-bot ob-bot-desc" type="button" data-descarga><svg viewBox="0 0 24 24"><path d="M12 5v10M8 11.4l4 4 4-4M6 19.4h12"/></svg><span>Descargar</span></button>' +
          '<button class="ob-bot ob-bot-rein" type="button" data-reintenta><svg viewBox="0 0 24 24"><path d="M5.2 12a6.8 6.8 0 1 0 2.2-5"/><path d="M5 4.6v3.8h3.8"/></svg><span>Reintentar</span></button>' +
        '</div>';
      li.querySelector('.ob-titulo').textContent = d.t;
      rec.el = li;
      rec.relleno = li.querySelector('.ob-relleno');
      rec.pista = li.querySelector('.ob-pista');
      rec.sub = li.querySelector('.ob-sub');
      rec.bPausa = li.querySelector('[data-pausa]');
      rec.bCancela = li.querySelector('[data-cancela]');
      rec.bDesc = li.querySelector('[data-descarga]');
      rec.bRein = li.querySelector('[data-reintenta]');
      rec.bPausa.setAttribute('aria-label', 'Pausar ' + d.t);
      rec.bCancela.setAttribute('aria-label', 'Cancelar ' + d.t);
      rec.bDesc.setAttribute('aria-label', 'Descargar ' + d.t);
      rec.bRein.setAttribute('aria-label', 'Reintentar ' + d.t);
      rec.bPausa.addEventListener('click', () => pausa(rec));
      rec.bCancela.addEventListener('click', () => cancela(rec));
      rec.bDesc.addEventListener('click', () => descarga(rec));
      rec.bRein.addEventListener('click', () => reintenta(rec));
      pintaSub(rec);
      return li;
    }
    const pct = rec => Math.floor(rec.prog * 100);
    function pintaSub(rec) {
      const p = pct(rec), d = rec.def;
      let t;
      if (rec.estado === 'hecha') t = 'Listo · ' + d.tam;
      else if (rec.estado === 'error') t = 'Sin red · ' + p + ' %';
      else if (rec.estado === 'pausa') t = 'En pausa · ' + p + ' %';
      else t = (p < 12 ? 'Preparando' : p < 88 ? 'Procesando' : 'Finalizando') + ' · ' + p + ' %';
      if (rec._sub !== t) { rec._sub = t; rec.sub.textContent = t; }
      rec.pista.setAttribute('aria-valuenow', String(p));
      rec.el.setAttribute('aria-label', d.t + ': ' + (rec.estado === 'hecha' ? 'listo' : rec.estado === 'error' ? 'falló' : rec.estado === 'pausa' ? 'en pausa' : p + ' por ciento'));
    }

    function lanza(tipo) {
      const def = opc.tareas[tipo];
      if (!def) return null;
      if (tareas.length >= MAXFILAS) {
        const vieja = tareas.find(r => r.estado === 'hecha');
        if (!vieja) { sacude(); return null; }
        quita(vieja);
      }
      limpia();
      bandeja.classList.remove('is-disuelve');
      const rec = { tipo, def, id: ++secuencia, prog: 0, estado: 'corre', t: 0, fase: secuencia * 1.7, fallara: !!def.falla && !yaFallo[tipo] };
      if (def.falla && !yaFallo[tipo]) yaFallo[tipo] = true;
      tareas.push(rec);
      creaFila(rec);
      lista.appendChild(rec.el);
      if (!visible) muestra();
      void rec.el.offsetWidth;
      requestAnimationFrame(() => rec.el.classList.add('is-visible'));
      if (quieto()) rec.el.classList.add('is-visible');
      recalcula(true);
      if (def.ejecuta) ejecutaReal(rec);
      anuncia(def.t + ': empezó');
      despierta();
      return rec;
    }
    function ejecutaReal(rec) {
      rec.control = new AbortController();
      rec.real = true;
      Promise.resolve(rec.def.ejecuta(p => { rec.prog = lim(p, 0, .999); }, rec.control.signal))
        .then(() => { if (tareas.indexOf(rec) > -1 && rec.estado === 'corre') termina(rec); })
        .catch(() => { if (tareas.indexOf(rec) > -1 && rec.estado === 'corre') falla(rec); });
    }
    function termina(rec) {
      rec.prog = 1; rec.estado = 'hecha';
      rec.relleno.style.transform = 'scaleX(1)';
      rec.el.classList.remove('is-pausa', 'is-error'); rec.el.classList.add('is-hecha');
      pintaSub(rec);
      anuncia(rec.def.t + ': listo');
      if (opc.alTerminar) opc.alTerminar({ tipo: rec.tipo, titulo: rec.def.t });
      recalcula();
    }
    function falla(rec) {
      rec.estado = 'error';
      rec.el.classList.remove('is-pausa'); rec.el.classList.add('is-error');
      rec.el.classList.remove('is-sacude'); void rec.el.offsetWidth; if (!quieto()) rec.el.classList.add('is-sacude');
      pintaSub(rec);
      anuncia(rec.def.t + ': falló. Puedes reintentarlo.');
      if (opc.alFallar) opc.alFallar({ tipo: rec.tipo, titulo: rec.def.t });
      recalcula();
    }
    function pausa(rec) {
      if (rec.estado === 'corre') { rec.estado = 'pausa'; rec.el.classList.add('is-pausa'); rec.bPausa.setAttribute('aria-label', 'Reanudar ' + rec.def.t); }
      else if (rec.estado === 'pausa') { rec.estado = 'corre'; rec.el.classList.remove('is-pausa'); rec.bPausa.setAttribute('aria-label', 'Pausar ' + rec.def.t); despierta(); }
      pintaSub(rec); recalcula();
    }
    function reintenta(rec) {
      if (rec.estado !== 'error') return;
      rec.estado = 'corre'; rec.fallara = false;
      rec.el.classList.remove('is-error', 'is-sacude');
      pintaSub(rec); recalcula(); despierta();
      anuncia(rec.def.t + ': reintentando');
      if (rec.def.ejecuta) ejecutaReal(rec);
    }
    function descarga(rec) {
      rec.el.classList.add('is-bajada');
      rec.bDesc.querySelector('span').textContent = 'Descargado';
      rec.bDesc.setAttribute('aria-label', rec.def.t + ' descargado');
      anuncia(rec.def.t + ' descargado');
      if (opc.alDescargar) opc.alDescargar({ tipo: rec.tipo, titulo: rec.def.t });
    }
    function cancela(rec) {
      if (rec.control) rec.control.abort();
      quita(rec);
      anuncia(rec.def.t + ': cancelado');
    }
    function quita(rec) {
      const i = tareas.indexOf(rec);
      if (i < 0) return;
      tareas.splice(i, 1);
      rec.el.classList.remove('is-visible'); rec.el.classList.add('is-sale');
      const antes = rec.el;
      setTimeout(() => { if (antes.parentNode) antes.parentNode.removeChild(antes); }, quieto() ? 0 : 320);
      recalcula();
      if (!tareas.length) espera(() => oculta(), quieto() ? 0 : 380);
    }
    function sacude() {
      bandeja.animate && !quieto() && bandeja.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-8px)' }, { transform: 'translateX(6px)' }, { transform: 'translateX(-3px)' }, { transform: 'translateX(0)' }], { duration: 380, easing: 'ease-out' });
    }

    /* ── el estado de todas juntas: el resumen, la píldora, los plazos ─ */
    function cuenta() {
      const c = { n: tareas.length, corre: 0, error: 0, hechas: 0 };
      tareas.forEach(r => { if (r.estado === 'hecha') c.hechas++; else if (r.estado === 'error') c.error++; else c.corre++; });
      return c;
    }
    function recalcula(llegada) {
      const c = cuenta();
      sp.alto.meta = AN.cab + c.n * AN.fila + (c.n ? AN.pie : 0);
      if (quieto()) sp.alto.x = sp.alto.meta;
      const todo = c.n > 0 && c.corre === 0 && c.error === 0;
      // el resumen de la cabecera
      const partes = [];
      if (todo) partes.push('Todo listo');
      else { if (c.corre) partes.push(c.corre + ' en curso'); if (c.hechas) partes.push(c.hechas + (c.hechas === 1 ? ' lista' : ' listas')); if (c.error) partes.push(c.error + ' con error'); }
      resumen.textContent = partes.length ? partes.join(' · ') : 'Nada en curso';
      // la píldora: «3 en curso», «1 con error» o «Todo listo»
      bandeja.classList.toggle('is-error', c.error > 0 && !todo);
      bandeja.classList.toggle('is-solo-error', c.error > 0 && c.corre === 0);
      bandeja.classList.toggle('is-listo', todo);
      if (todo) pildoraTx.textContent = 'Todo listo';
      else if (c.corre) { tira.style.setProperty('--d', Math.min(9, c.corre)); pildoraTx.textContent = 'en curso'; }
      else { tira.style.setProperty('--d', Math.min(9, c.error)); pildoraTx.textContent = 'con error'; }
      pildora.setAttribute('aria-label', 'Abrir la bandeja de tareas: ' + resumen.textContent);
      // plazos al terminar todo
      clearTimeout(recalcula.fin);
      if (todo) {
        recalcula.fin = espera(() => { if (todo) cierraPorFin(); }, quieto() ? 50 : opc.recoge);
      } else if (c.n && !llegada) { /* sigue trabajando: nada que programar */ }
      if (!quieto()) despierta(); else aplica();
    }
    // todo listo: se recoge en la píldora y, pasado un rato, se disuelve (si nadie la tiene encima)
    function cierraPorFin() {
      if (!tareas.length) return;
      if (abierta && !encima) pliega();
      programaDisolver();
    }
    function programaDisolver() {
      clearTimeout(programaDisolver.id);
      programaDisolver.id = espera(() => {
        const c = cuenta();
        if (!(c.n > 0 && c.corre === 0 && c.error === 0)) return;
        if (encima || bandeja.querySelector(':focus-visible')) { programaDisolver(); return; }   // con el cursor o el foco del teclado encima, se queda
        disuelve();
      }, quieto() ? 100 : opc.permanece + (abierta ? 600 : 0));
    }
    function disuelve() {
      bandeja.classList.add('is-disuelve');
      espera(() => { vacia(); }, quieto() ? 0 : 620);
    }
    function vacia() {
      tareas.length = 0; lista.innerHTML = '';
      oculta();
    }
    function oculta() {
      const teniaFoco = bandeja.contains(document.activeElement);
      visible = false; bandeja.hidden = true; bandeja.classList.remove('is-disuelve', 'is-listo', 'is-error', 'is-solo-error', 'is-hurra');
      if (teniaFoco && ultimoBoton) ultimoBoton.focus({ preventScroll: true });     // el foco no se pierde: vuelve al botón que la lanzó
      recalcula();
    }
    function muestra() {
      visible = true; bandeja.hidden = false;
      bandeja.classList.remove('is-disuelve', 'is-listo', 'is-error', 'is-solo-error', 'is-hurra');
      bandeja.classList.add('is-entra');
      abierta = true; sp.abre.x = 1; sp.abre.v = 0; sp.abre.meta = 1;
      sp.alto.x = AN.cab; sp.alto.v = 0; sp.alto.meta = AN.cab;
      aplica();
      void bandeja.offsetWidth;
      requestAnimationFrame(() => bandeja.classList.remove('is-entra'));
      if (quieto()) bandeja.classList.remove('is-entra');
      botonPlegar.setAttribute('aria-expanded', 'true');
    }

    /* ── plegar y abrir ─────────────────────────────────────────────── */
    function pliega(conFoco) {
      if (!abierta) return;
      abierta = false; sp.abre.meta = 0;
      botonPlegar.setAttribute('aria-expanded', 'false');
      const c = cuenta();
      if (c.n > 0 && c.corre === 0 && c.error === 0 && !quieto()) espera(() => { if (!abierta) bandeja.classList.add('is-hurra'); }, 460);   // la onda sale cuando la píldora ya se ve
      if (quieto()) { sp.abre.x = 0; aplica(); }
      if (conFoco !== false && bandeja.querySelector(':focus-visible')) { pildora.tabIndex = 0; setTimeout(() => pildora.focus({ preventScroll: true }), 30); }
      despierta();
    }
    function abre() {
      if (abierta) return;
      abierta = true; sp.abre.meta = 1;
      bandeja.classList.remove('is-hurra');
      botonPlegar.setAttribute('aria-expanded', 'true');
      if (quieto()) { sp.abre.x = 1; aplica(); }
      if (document.activeElement === pildora) { detalle.inert = false; botonPlegar.focus({ preventScroll: true }); }   // el foco pasa de la píldora al chevron
      despierta();
    }
    botonPlegar.addEventListener('click', () => pliega());
    pildora.addEventListener('click', () => abre());
    bandeja.addEventListener('keydown', e => { if (e.key === 'Escape' && abierta) { e.preventDefault(); pliega(); } });
    bandeja.addEventListener('pointerenter', () => { encima = true; });
    bandeja.addEventListener('pointerleave', () => { encima = false; if (cuenta().n && !cuenta().corre && !cuenta().error) programaDisolver(); });

    /* ── pintar la bandeja ──────────────────────────────────────────── */
    function aplica() {
      const t = lim(sp.abre.x, 0, 1.15), tt = lim(sp.abre.x, 0, 1);
      const w = lerp(AN.cerrada.w, ancho, t), alto = Math.max(AN.cab, sp.alto.x), h = lerp(AN.cerrada.h, alto, t), r = lerp(AN.cerrada.r, AN.abierta.r, tt);
      bandeja.style.width = w.toFixed(1) + 'px'; bandeja.style.height = Math.max(AN.cerrada.h, h).toFixed(1) + 'px'; bandeja.style.borderRadius = r.toFixed(1) + 'px';
      detalle.style.opacity = lim((tt - .35) / .55, 0, 1).toFixed(3);
      pildora.style.opacity = lim(1 - tt / .45, 0, 1).toFixed(3);
      pildora.style.pointerEvents = tt < .5 ? 'auto' : 'none';
      pildora.tabIndex = !abierta && visible ? 0 : -1;       // el que no se ve no se alcanza con Tab
      detalle.inert = !abierta;
      // el anillo: el avance medio de todas las tareas
      let s = 0; tareas.forEach(r2 => { s += r2.prog; });
      const media = tareas.length ? s / tareas.length : 0;
      arco.style.strokeDashoffset = String(1 - lim(media, 0, 1));
    }

    /* ── el bucle: progreso de las tareas y resortes de la bandeja ──── */
    function bucle(ts) {
      raf = 0;
      const dt = ultimo ? Math.min(.05, (ts - ultimo) / 1000) : 1 / 60;
      ultimo = ts;
      let sigue = false;
      for (const rec of tareas.slice()) {
        if (rec.estado !== 'corre') continue;
        sigue = true;
        if (rec.real) { rec.relleno.style.transform = 'scaleX(' + rec.prog.toFixed(4) + ')'; pintaSub(rec); continue; }
        rec.t += dt;
        // avanza a trompicones: una velocidad que sube y baja, siempre positiva (así una tarea dura más o menos lo que dice su dur)
        const v = (1 / rec.def.dur) * (1 + .55 * Math.sin(rec.t * 6.3 / Math.max(.8, rec.def.dur * .5) + rec.fase));
        rec.prog = Math.min(1, rec.prog + Math.max(.18 / rec.def.dur, v) * dt);
        if (rec.fallara && rec.prog >= rec.def.falla) { rec.prog = rec.def.falla; rec.relleno.style.transform = 'scaleX(' + rec.prog.toFixed(4) + ')'; rec.fallara = false; falla(rec); continue; }
        if (rec.prog >= 1) { termina(rec); continue; }
        rec.relleno.style.transform = 'scaleX(' + rec.prog.toFixed(4) + ')';
        pintaSub(rec);
      }
      if (!quieto()) {
        let mover = false;
        for (const k of ['abre', 'alto']) { avanza(sp[k], dt); if (!enReposo(sp[k])) mover = true; else { sp[k].x = sp[k].meta; sp[k].v = 0; } }
        if (mover) sigue = true;
      }
      aplica();
      if (sigue) raf = requestAnimationFrame(bucle); else ultimo = 0;
    }
    function despierta() { if (!raf) { ultimo = 0; raf = requestAnimationFrame(bucle); } }

    /* ── los botones de la aplicación ───────────────────────────────── */
    raiz.querySelectorAll('[data-lanza]').forEach(b => b.addEventListener('click', () => {
      b.classList.remove('is-lanza'); void b.offsetWidth; b.classList.add('is-lanza');
      ultimoBoton = b;
      lanza(b.dataset.lanza);
    }));

    aplica();
    return {
      lanza, pliega, abre,
      get tareas() { return tareas.map(r => ({ tipo: r.tipo, estado: r.estado, progreso: r.prog })); },
    };
  }

  window.Obrador = Obrador;
  window.OBRADOR_TAREAS = TAREAS;
  const raiz = document.querySelector('[data-obrador]');
  if (raiz) window.obrador = Obrador(raiz);
})();
