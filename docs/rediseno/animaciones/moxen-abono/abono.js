/* =====================================================================
   Abono · Moxen
   Un panel de suscripción hecho con las piezas que casi todo producto de pago
   necesita: el plan actual, un cambio de plan con el cobro prorrateado, el
   uso del periodo y la lista de facturas. Cambias de plan en una escalera de
   tres peldaños y el panel se recalcula en vivo: la cifra del próximo cobro
   rueda dígito a dígito, una barra partida dibuja el ajuste por el cambio
   (a favor en ocre, a cobrar en azul rayado), y las funciones que ganas o
   pierdes se encienden o se apagan una tras otra. «Confirmar cambio» pasa por
   «aplicando» a un ✓, la tarjeta del plan elegido viaja hasta la cabecera
   (FLIP) y aparece un aviso con «Deshacer». El medidor de uso se llena con una
   ola; si el plan elegido se queda corto, el tramo que lo rebasa se marca en
   coral y se sugiere el plan siguiente con un destello. Cada factura se abre
   en un recibo que sale de una ranura y se imprime hacia abajo a tirones;
   «Descargar» baja un archivo de texto y se vuelve ✓.

   · El prorrateo es el de siempre: (precio nuevo − precio actual) × días que
     quedan ÷ días del ciclo. El próximo cobro es el precio nuevo más ese
     ajuste (positivo si subes, negativo si bajas). La barra reparte el
     próximo cobro: plan nuevo + ajuste, o plan nuevo con el crédito ya
     descontado y a la vista.
   · La cifra es un cuentakilómetros: cada dígito es una tira del 0 al 9 que
     se desplaza con una curva suave, con un pequeño retraso entre columnas.
   · El medidor es un camino SVG cuyo borde de ataque es una onda: la amplitud
     sale de la velocidad del resorte del relleno, así que la ola crece cuando
     se mueve y se aplana al llegar. Su rango es max(límite del plan, uso): el
     tramo de más queda a la derecha de la marca del límite.
   · Accesible: la escalera es un grupo de radios con flechas; la cifra tiene
     su texto completo en aria-label; las funciones, el medidor y el recibo
     tienen texto; un aviso hablado cuenta cada cambio. Con movimiento reducido
     no ruedan las cifras, no hay ola ni vuelo ni impresión por tirones.

   Montaje (se inicia solo sobre [data-abono]; el HTML de esta demo es la plantilla):
     const a = Abono(document.querySelector('[data-abono]'), {
       usoGB: 64,                 // lo que lleva usado el periodo
       diasTotal: 31, diasQuedan: 17,   // el ciclo, para el prorrateo
       facturas: [...],           // [{ n, fecha, periodo, total, items: [[texto, importe, detalle]] }]
       alCambiar: ({ tipo, plan }) => {},   // 'elegir' | 'confirmar' | 'deshacer'
     });
     a.elegir(2);                 // previsualiza el plan 3 (0 Básico, 1 Equipo, 2 Negocio)
     a.confirmar();               // aplica el plan elegido
     a.recibo(0);                 // abre la primera factura
   Qué cambia qué: los planes son los botones .ab-peldano (data-nombre,
   data-precio, data-gb, data-gbtxt); las funciones, los <li> de .ab-funciones
   (data-desde = primer plan que la incluye, o data-valores = el texto de cada
   plan); los resortes, MUELLES; los colores, al principio de abono.css. Sin
   dependencias; el tiempo sale de requestAnimationFrame y timers, y no hay azar.
   ===================================================================== */
(function () {
  'use strict';

  /* ── utilidades ───────────────────────────────────────────────────── */
  const mq = matchMedia('(prefers-reduced-motion: reduce)');
  const quieto = () => mq.matches;
  const lim = (v, a, b) => Math.max(a, Math.min(b, v));
  const fmt = n => n.toFixed(2).replace('.', ',');
  const dinero = n => '$' + fmt(Math.abs(n));
  // un resorte: x es el valor, meta a dónde va, k la rigidez, c la amortiguación y e la precisión de reposo
  const resorte = (x, par, e) => ({ x, v: 0, meta: x, k: par.k, c: par.c, e: e || .05 });
  function avanza(r, dt) {
    for (let t = dt; t > 0;) {
      const h = Math.min(t, 1 / 240);
      r.v += (r.k * (r.meta - r.x) - r.c * r.v) * h;
      r.x += r.v * h;
      t -= h;
    }
  }
  const enReposo = r => Math.abs(r.v) < r.e * 10 && Math.abs(r.meta - r.x) < r.e;
  const fija = r => { r.x = r.meta; r.v = 0; };
  // un resorte convertido en curva CSS linear(): lo usan los botones, la barra y las funciones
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
  const MUELLES = {
    relleno: { k: 70, c: 11 },     // el medidor: llega con un poco de rebote
    limite: { k: 90, c: 14 },      // la marca del límite
    barra: [200, 17],              // los tramos de la barra (curva CSS)
    boton: [320, 19],              // peldaños, etiquetas y botones (curva CSS)
    fila: [230, 23],               // el vuelo de la tarjeta del plan
  };

  const FACTURAS = [
    { n: 'F-0412', fecha: '1 oct 2026', periodo: '1 oct – 31 oct', total: 49, items: [['Plan Equipo', 49, 'Octubre']] },
    { n: 'F-0388', fecha: '1 sep 2026', periodo: '1 sep – 30 sep', total: 61.45, items: [['Plan Equipo', 49, 'Septiembre'], ['Ajuste por el cambio', 12.45, 'Prorrateo de 11 días']] },
    { n: 'F-0361', fecha: '1 ago 2026', periodo: '1 ago – 31 ago', total: 49, items: [['Plan Equipo', 49, 'Agosto']] },
    { n: 'F-0334', fecha: '1 jul 2026', periodo: '1 jul – 31 jul', total: 19, items: [['Plan Básico', 19, 'Julio']] },
  ];

  /* ── la cifra que rueda ───────────────────────────────────────────── */
  // $ + tres dígitos enteros (los ceros de la izquierda se esconden) + coma + dos decimales
  function Cifra(cont) {
    cont.textContent = '';
    const signo = document.createElement('span');
    signo.className = 'ab-signo'; signo.textContent = '$'; signo.setAttribute('aria-hidden', 'true');
    cont.appendChild(signo);
    const cols = [];
    const nueva = () => {
      const d = document.createElement('span'), t = document.createElement('span');
      d.className = 'ab-d'; d.setAttribute('aria-hidden', 'true'); t.className = 'ab-tira';
      for (let i = 0; i < 10; i++) { const n = document.createElement('i'); n.textContent = i; t.appendChild(n); }
      d.appendChild(t); cont.appendChild(d);
      cols.push({ d, t, v: -1 });
    };
    nueva(); nueva(); nueva();
    const coma = document.createElement('span');
    coma.className = 'ab-coma'; coma.textContent = ','; coma.setAttribute('aria-hidden', 'true');
    cont.appendChild(coma);
    nueva(); nueva();
    return function (valor, animar) {
      const c = String(Math.round(valor * 100)).padStart(5, '0');
      cont.setAttribute('aria-label', '$' + fmt(valor));
      cols.forEach((col, i) => {
        const dig = +c[i];
        const oculto = i < 2 && /^0+$/.test(c.slice(0, i + 1));
        col.d.classList.toggle('is-oculto', oculto);
        col.t.style.transitionDelay = animar ? (i * 40) + 'ms' : '0ms';
        col.t.style.transitionDuration = animar ? '' : '0s';
        col.t.style.transform = 'translateY(' + (-dig * 10) + '%)';
        col.v = dig;
      });
    };
  }

  /* ── el componente ────────────────────────────────────────────────── */
  function Abono(raiz, opc) {
    opc = Object.assign({ usoGB: 64, diasTotal: 31, diasQuedan: 17, facturas: FACTURAS, alCambiar: null }, opc || {});
    const q = s => raiz.querySelector(s), qa = s => Array.from(raiz.querySelectorAll(s));
    const peldanos = qa('.ab-peldano'), cajaPel = q('[data-peldanos]'), etqActual = q('[data-etq-actual]');
    const planes = peldanos.map(b => ({ nombre: b.dataset.nombre, precio: +b.dataset.precio, gb: +b.dataset.gb, gbtxt: b.dataset.gbtxt }));
    const cabActual = q('[data-actual]'), actualNombre = q('[data-actual-nombre]'), actualPrecio = q('[data-actual-precio]');
    const dias = q('[data-dias]');
    const segBase = q('[data-seg-base]'), segExtra = q('[data-seg-extra]'), segCredito = q('[data-seg-credito]');
    const nombreNuevo = q('[data-nombre-nuevo]'), lBase = q('[data-l-base]'), lAjuste = q('[data-l-ajuste]'), lAjusteT = q('[data-l-ajuste-t]'), lAjusteFila = q('.ab-l-ajuste');
    const totalEl = q('[data-total]'), totalNota = q('[data-total-nota]');
    const lisFn = qa('.ab-funciones li');
    const bConfirmar = q('[data-confirmar]'), confTxt = q('[data-conf-txt]'), pieNota = q('[data-pie-nota]');
    const uso = q('.ab-uso'), usoN = q('[data-uso-n]'), usoLimite = q('[data-uso-limite]'), usoPct = q('[data-uso-pct]');
    const medidor = q('[data-medidor]'), ola = q('[data-ola]'), olaRelleno = q('[data-ola-relleno]'), olaRayas = q('[data-ola-rayas]');
    const g1 = q('[data-g1]'), g2 = q('[data-g2]'), degradado = q('#ab-g-med');
    const marca = q('[data-marca]'), marcaTxt = q('[data-marca-txt]');
    const msg = q('[data-uso-msg]'), msgTxt = q('[data-msg-txt]'), bSugerir = q('[data-sugerir]');
    const lista = q('[data-lista]'), fcuerpo = q('[data-fcuerpo]'), papel = q('[data-papel]'), cajaPapel = q('[data-papel-caja]');
    const fTitulo = q('[data-f-titulo]'), fSub = q('[data-f-sub]'), bVolver = q('[data-volver]'), bDescargar = q('[data-descargar]'), descTxt = q('[data-desc-txt]');
    const toast = q('[data-toast]'), toastTxt = q('[data-toast-txt]'), bDeshacer = q('[data-deshacer]');
    const vivo = q('[data-vivo]');
    const pintaTotal = Cifra(totalEl);

    raiz.style.setProperty('--ab-muelle', muelle(...MUELLES.boton));
    const CURVA_BARRA = muelle(...MUELLES.barra), CURVA_FILA = muelle(...MUELLES.fila);
    segBase.style.transitionTimingFunction = segExtra.style.transitionTimingFunction = segCredito.style.transitionTimingFunction = CURVA_BARRA;

    let proxMonto = null;
    let actual = Math.max(0, peldanos.findIndex(b => b.getAttribute('aria-checked') === 'true'));
    let sel = actual, anterior = -1, ocupado = false, tToast = 0, primera = true;
    const f = opc.diasQuedan / opc.diasTotal;
    // la barra se dibuja a una escala fija: la del mayor cobro posible entre dos planes
    let maxBarra = 0;
    planes.forEach(a => planes.forEach(b => { maxBarra = Math.max(maxBarra, b.precio + Math.max(0, (b.precio - a.precio) * f)); }));
    maxBarra *= 1.04;

    // los días del ciclo: los pasados en azul y, al previsualizar un cambio, los que quedan (donde se prorratea) resaltados
    for (let i = 0; i < opc.diasTotal; i++) {
      const t = document.createElement('i');
      t.className = i < opc.diasTotal - opc.diasQuedan ? 'is-pasado' : 'is-resto';
      t.style.transitionDelay = (i * 8) + 'ms';
      dias.appendChild(t);
    }

    // las funciones: cada <li> recibe su icono, su texto, su valor y su etiqueta de «nuevo» / «se pierde»
    lisFn.forEach(li => {
      const texto = li.textContent.trim();
      li.className = 'ab-fn is-off';
      li.innerHTML = '<span class="ab-fn-i"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5.2 10.4 3.2 3.2 6.4-6.8"/></svg></span><span class="ab-fn-t"></span><span class="ab-fn-v"></span><span class="ab-fn-etq"></span>';
      li.querySelector('.ab-fn-t').textContent = texto;
      li._f = { valores: li.dataset.valores ? li.dataset.valores.split('|') : null, desde: +li.dataset.desde || 0, estado: null, valor: '' };
    });

    /* ── el cálculo ─────────────────────────────────────────────────── */
    function calcula(i) {
      const pn = planes[i].precio, pa = planes[actual].precio;
      const ajuste = i === actual ? 0 : Math.round((pn - pa) * f * 100) / 100;
      return { pn, pa, ajuste, total: Math.round((pn + ajuste) * 100) / 100 };
    }

    /* ── pintar todo lo que depende del plan elegido ────────────────── */
    function pinta(animar) {
      animar = animar && !quieto();
      const c = calcula(sel), cambia = sel !== actual;
      peldanos.forEach((b, i) => { b.setAttribute('aria-checked', i === sel ? 'true' : 'false'); b.tabIndex = i === sel ? 0 : -1; });
      colocaEtiqueta();
      dias.classList.toggle('is-prorrata', cambia);
      // la barra partida
      const pc = v => (Math.max(0, v) / maxBarra * 100).toFixed(2) + '%';
      segBase.style.width = pc(c.ajuste >= 0 ? c.pn : c.pn + c.ajuste);
      segExtra.style.width = pc(c.ajuste > 0 ? c.ajuste : 0);
      segCredito.style.width = pc(c.ajuste < 0 ? -c.ajuste : 0);
      nombreNuevo.textContent = planes[sel].nombre;
      lBase.textContent = dinero(c.pn);
      lAjusteFila.classList.toggle('is-credito', c.ajuste < 0);
      lAjusteFila.classList.toggle('is-nada', c.ajuste === 0);
      if (c.ajuste > 0) { lAjusteT.textContent = 'Prorrateo de ' + opc.diasQuedan + ' días'; lAjuste.textContent = '+' + dinero(c.ajuste); }
      else if (c.ajuste < 0) { lAjusteT.textContent = 'Crédito de ' + opc.diasQuedan + ' días'; lAjuste.textContent = '−' + dinero(c.ajuste); }
      else { lAjusteT.textContent = 'Sin ajuste'; lAjuste.textContent = '$0,00'; }
      pintaTotal(c.total, animar);
      if (proxMonto) proxMonto.textContent = dinero(c.total);
      if (c.ajuste > 0) totalNota.innerHTML = 'Incluye <b>' + dinero(c.ajuste) + '</b> por subir de plan a mitad de ciclo.';
      else if (c.ajuste < 0) totalNota.innerHTML = 'Incluye un crédito de <b>' + dinero(c.ajuste) + '</b> por los días que ya pagaste.';
      else totalNota.textContent = 'Tu cobro de siempre, sin cambios.';
      // las funciones: las que cambian se encienden o se apagan en cascada
      let orden = 0;
      lisFn.forEach(li => {
        const d = li._f;
        let on, era, valor = '', etq = '', tipo = '';
        if (d.valores) {
          on = true; era = true; valor = d.valores[sel];
          if (cambia && d.valores[sel] !== d.valores[actual]) { tipo = sel > actual ? 'gana' : 'pierde'; etq = sel > actual ? 'Más' : 'Menos'; }
        } else {
          on = sel >= d.desde; era = actual >= d.desde;
          if (cambia && on && !era) { tipo = 'gana'; etq = 'Nuevo'; }
          if (cambia && !on && era) { tipo = 'pierde'; etq = 'Se pierde'; }
        }
        const hubo = d.estado !== null && d.estado !== on;
        const demora = tipo || hubo ? (orden++) * 70 : 0;
        li.style.setProperty('--d', animar ? demora + 'ms' : '0ms');
        li.classList.toggle('is-on', on); li.classList.toggle('is-off', !on);
        if (hubo && animar) { setTimeout(() => { li.classList.add('is-pop'); setTimeout(() => li.classList.remove('is-pop'), 260); }, demora + 120); }
        d.estado = on;
        const v = li.querySelector('.ab-fn-v');
        if (v.textContent !== valor) {
          v.textContent = valor;
          if (animar && valor) v.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 420, delay: demora, easing: CURVA_BARRA, fill: 'backwards' });
        }
        const e = li.querySelector('.ab-fn-etq');
        e.textContent = etq || e.textContent;
        e.className = 'ab-fn-etq' + (tipo ? ' is-' + tipo + ' is-visible' : (e.classList.contains('is-gana') ? ' is-gana' : ' is-pierde'));
      });
      // el botón y su nota
      if (!ocupado) {
        bConfirmar.disabled = !cambia;
        confTxt.textContent = cambia ? 'Confirmar cambio' : 'Sin cambios';
        pieNota.textContent = cambia
          ? 'Se aplica hoy: los ' + opc.diasQuedan + ' días que quedan se prorratean.'
          : 'Elige otro plan para ver cuánto cambia tu cobro.';
      }
      pintaUso(animar);
    }

    // la etiqueta «Actual» se posa en el peldaño del plan vigente (y sube un poco con él si está elegido)
    function colocaEtiqueta() {
      const b = peldanos[actual];
      const x = b.offsetLeft + 12, y = b.offsetTop - 11 - (sel === actual ? 4 : 0);
      etqActual.style.transform = 'translate(' + x + 'px,' + y + 'px)';
    }

    /* ── el medidor de uso, con su ola ──────────────────────────────── */
    const med = { W: 400, H: 36, front: resorte(0, MUELLES.relleno, .1), lim: resorte(0, MUELLES.limite, .1), amp: 0, fase: 0, raf: 0, ultimo: 0, puesto: false };
    function mideMedidor() {
      med.W = medidor.clientWidth || 400; med.H = medidor.clientHeight || 36;
      ola.setAttribute('viewBox', '0 0 ' + med.W + ' ' + med.H);
      degradado.setAttribute('x2', med.W);
      objetivoMedidor(false);
    }
    function sugerido() { const i = planes.findIndex(p => p.gb >= opc.usoGB); return i < 0 ? planes.length - 1 : i; }
    function objetivoMedidor(animar) {
      const p = planes[sel], rango = Math.max(p.gb, opc.usoGB);
      med.front.meta = opc.usoGB / rango * med.W;
      med.lim.meta = p.gb / rango * med.W;
      if (!animar || quieto() || !med.puesto) { fija(med.front); fija(med.lim); med.amp = 0; dibujaOla(); med.puesto = true; }
      else arrancaOla();
    }
    function dibujaOla() {
      const { W, H } = med, xf = med.front.x, xl = med.lim.x;
      g1.setAttribute('offset', lim(xl / W, 0, 1)); g2.setAttribute('offset', lim(xl / W, 0, 1));
      marca.style.left = xl.toFixed(1) + 'px';
      marca.classList.toggle('is-der', xl > W - 60);
      if (xf < .5) { olaRelleno.setAttribute('d', 'M0 0'); olaRayas.setAttribute('d', 'M0 0'); return; }
      const lleno = xf >= W - .5, amp = lleno ? 0 : med.amp;
      const pts = [];
      for (let i = 0; i <= 18; i++) { const y = H * i / 18; pts.push((lleno ? W + 2 : xf + amp * Math.sin(med.fase + i * .62)).toFixed(1) + ' ' + y.toFixed(1)); }
      olaRelleno.setAttribute('d', 'M0 0 L' + pts.join(' L') + ' L0 ' + H + ' Z');
      // el tramo que pasa del límite lleva rayas
      if (xf > xl + 1) olaRayas.setAttribute('d', 'M' + xl.toFixed(1) + ' 0 L' + pts.join(' L') + ' L' + xl.toFixed(1) + ' ' + H + ' Z');
      else olaRayas.setAttribute('d', 'M0 0');
    }
    function cuadroMedidor(t) {
      const dt = lim((t - med.ultimo) / 1000, 0, .05);
      med.ultimo = t;
      avanza(med.front, dt); avanza(med.lim, dt);
      med.fase += dt * 7.5;
      const objetivo = Math.min(6.5, Math.abs(med.front.v) * .03 + Math.abs(med.lim.v) * .01);
      med.amp += (objetivo - med.amp) * Math.min(1, dt * 7);
      dibujaOla();
      if (enReposo(med.front) && enReposo(med.lim) && med.amp < .06) { fija(med.front); fija(med.lim); med.amp = 0; dibujaOla(); med.raf = 0; return; }
      med.raf = requestAnimationFrame(cuadroMedidor);
    }
    function arrancaOla() { if (!med.raf) { med.ultimo = performance.now(); med.raf = requestAnimationFrame(cuadroMedidor); } }

    let pasabaAntes = null;
    function pintaUso(animar) {
      const p = planes[sel], pasa = opc.usoGB > p.gb, libre = p.gb - opc.usoGB;
      usoLimite.textContent = p.gbtxt;
      usoPct.textContent = Math.round(opc.usoGB / p.gb * 100) + ' %';
      marcaTxt.textContent = 'límite ' + p.gbtxt;
      uso.classList.toggle('is-pasa', pasa);
      if (pasa) {
        const s = planes[sugerido()];
        msgTxt.innerHTML = 'Con <b>' + p.nombre + '</b> superas el límite por <b>' + (opc.usoGB - p.gb) + ' GB</b>. ' + s.nombre + ' se ajusta a tu uso.';
        bSugerir.textContent = 'Elegir ' + s.nombre;
        bSugerir.hidden = false;
        if (pasabaAntes === false || pasabaAntes === null) destella(animar);
      } else {
        msgTxt.innerHTML = 'Con <b>' + p.nombre + '</b> te quedan <b>' + libre + ' GB</b> libres.';
        bSugerir.hidden = true;
      }
      pasabaAntes = pasa;
      objetivoMedidor(animar);
    }
    // el destello de la sugerencia: un barrido de luz y una estrella
    function destella(animar) {
      if (!animar || quieto() || primera) return;
      msg.classList.remove('is-brilla'); void msg.offsetWidth; msg.classList.add('is-brilla');
    }

    /* ── elegir y confirmar ─────────────────────────────────────────── */
    const dice = txt => { vivo.textContent = ''; setTimeout(() => { vivo.textContent = txt; }, 30); };
    const avisa = (tipo, plan) => { if (opc.alCambiar) opc.alCambiar({ tipo, plan: planes[plan].nombre }); };
    function elige(i, desdeTeclado) {
      if (i === sel || ocupado) return;
      sel = i;
      pinta(true);
      const c = calcula(i);
      dice('Plan ' + planes[i].nombre + '. Próximo cobro ' + dinero(c.total) + (c.ajuste ? ', con un ajuste de ' + (c.ajuste < 0 ? 'menos ' : '') + dinero(c.ajuste) : '') + '.');
      avisa('elegir', i);
      if (desdeTeclado) peldanos[i].focus();
    }
    peldanos.forEach((b, i) => b.addEventListener('click', () => elige(i)));
    cajaPel.addEventListener('keydown', e => {
      const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (!d) return;
      e.preventDefault();
      elige(lim(sel + d, 0, planes.length - 1), true);
    });
    bSugerir.addEventListener('click', () => elige(sugerido()));

    function confirma() {
      if (sel === actual || ocupado) return;
      ocupado = true;
      bConfirmar.disabled = true;
      bConfirmar.classList.add('is-aplicando');
      pieNota.textContent = 'Aplicando el cambio…';
      setTimeout(() => {
        bConfirmar.classList.remove('is-aplicando'); bConfirmar.classList.add('is-listo');
        pieNota.textContent = 'Listo: el plan ' + planes[sel].nombre + ' ya está activo.';
        aplica(sel);
        muestraToast('Cambiaste a ' + planes[actual].nombre);
        avisa('confirmar', actual);
        dice('Plan cambiado a ' + planes[actual].nombre + '. Puedes deshacerlo.');
        setTimeout(() => {
          bConfirmar.classList.remove('is-listo'); ocupado = false; confTxt.textContent = 'Sin cambios'; pinta(true);
        }, quieto() ? 50 : 1500);
      }, quieto() ? 0 : 650);
    }
    // el plan elegido pasa a ser el actual: su tarjeta viaja hasta la cabecera (FLIP) y todo se recalcula contra él
    function aplica(nuevo) {
      const desde = peldanos[nuevo];
      if (!quieto()) vuela(desde, cabActual);
      anterior = actual; actual = nuevo; sel = nuevo;
      if (quieto()) { actualNombre.textContent = planes[actual].nombre; actualPrecio.textContent = '$' + planes[actual].precio; }
      else {
        // mientras la tarjeta viaja, la cabecera se apaga; al llegar, se enciende con el plan nuevo
        cabActual.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards' });
        setTimeout(() => {
          actualNombre.textContent = planes[actual].nombre; actualPrecio.textContent = '$' + planes[actual].precio;
          cabActual.getAnimations().forEach(x => x.cancel());
          cabActual.animate([{ opacity: 0, transform: 'translateY(8px) scale(.98)' }, { opacity: 1, transform: 'none' }], { duration: 560, easing: CURVA_FILA });
        }, 460);
      }
      pinta(true);
    }
    function vuela(de, a) {
      const r1 = de.getBoundingClientRect(), r2 = a.getBoundingClientRect();
      const clon = de.cloneNode(true);
      clon.removeAttribute('role'); clon.removeAttribute('aria-checked'); clon.tabIndex = -1; clon.setAttribute('aria-hidden', 'true'); clon.classList.add('ab-vuelo');
      clon.style.cssText = 'position:fixed;left:' + r1.left + 'px;top:' + r1.top + 'px;width:' + r1.width + 'px;height:' + r1.height + 'px;margin:0;z-index:30;pointer-events:none;transform-origin:0 0;transform:none';
      raiz.appendChild(clon);
      const dx = r2.left - r1.left, dy = r2.top - r1.top, sx = r2.width / r1.width, sy = r2.height / r1.height;
      const an = clon.animate([
        { transform: 'translate(0,0) scale(1,1)', opacity: 1, offset: 0 },
        { transform: 'translate(' + dx + 'px,' + dy + 'px) scale(' + sx + ',' + sy + ')', opacity: 1, offset: .74 },
        { transform: 'translate(' + dx + 'px,' + dy + 'px) scale(' + sx + ',' + sy + ')', opacity: 0, offset: 1 },
      ], { duration: 720, easing: CURVA_FILA });
      an.onfinish = () => clon.remove();
    }
    bConfirmar.addEventListener('click', confirma);

    function muestraToast(txt) {
      toastTxt.textContent = txt;
      toast.classList.add('is-visible');
      clearTimeout(tToast);
      tToast = setTimeout(ocultaToast, 7000);
    }
    function ocultaToast() { toast.classList.remove('is-visible'); clearTimeout(tToast); }
    bDeshacer.addEventListener('click', () => {
      if (anterior < 0 || ocupado) return;
      const volver = anterior;
      ocultaToast();
      aplica(volver);
      avisa('deshacer', actual);
      dice('Cambio deshecho: de vuelta al plan ' + planes[actual].nombre + '.');
      confTxt.textContent = 'Sin cambios';
    });

    /* ── las facturas y el recibo ───────────────────────────────────── */
    const ICONO_DOC = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3.5h7.5L19 8v12.5H7z"/><path d="M14 3.8V8.5h4.8M10 13h6M10 16.5h6"/></svg>';
    opc.facturas.forEach((fa, i) => {
      const li = document.createElement('li');
      li.innerHTML = '<button class="ab-fila" type="button"><span class="ab-fila-i">' + ICONO_DOC + '</span>' +
        '<span class="ab-fila-t"><b></b><small></small></span><span class="ab-fila-m"></span><span class="ab-pagada"><i></i>Pagada</span>' +
        '<svg class="ab-fila-flecha" viewBox="0 0 24 24" aria-hidden="true"><path d="M9.5 6l6 6-6 6"/></svg></button>';
      const b = li.querySelector('button');
      li.querySelector('b').textContent = fa.fecha;
      li.querySelector('small').textContent = fa.n;
      li.querySelector('.ab-fila-m').textContent = dinero(fa.total);
      b.setAttribute('aria-label', 'Abrir el recibo ' + fa.n + ', ' + fa.fecha + ', ' + dinero(fa.total) + ', pagada');
      b.addEventListener('click', () => abreRecibo(i));
      lista.appendChild(li);
    });
    // la próxima factura: su importe es el del próximo cobro de arriba
    const prox = document.createElement('li');
    prox.className = 'ab-prox';
    prox.innerHTML = '<div class="ab-fila" aria-label="Próxima factura, programada"><span class="ab-fila-i"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/></svg></span>' +
      '<span class="ab-fila-t"><b>1 nov 2026</b><small>Próxima factura</small></span><span class="ab-fila-m" data-prox-monto></span><span class="ab-programada"><i></i>Programada</span><svg class="ab-fila-flecha" viewBox="0 0 24 24" aria-hidden="true"></svg></div>';
    lista.appendChild(prox);
    proxMonto = prox.querySelector('[data-prox-monto]');
    proxMonto.textContent = dinero(calcula(sel).total);
    let abierta = -1, animPapel = null;
    function contenidoRecibo(fa) {
      const it = fa.items.map(x => '<div class="ab-p-it"><span>' + x[0] + (x[2] ? '<small>' + x[2] + '</small>' : '') + '</span><span>' + dinero(x[1]) + '</span></div>').join('');
      return '<div class="ab-p-cab"><div><small>Recibo</small><b>' + fa.n + '</b></div><span class="ab-sello">PAGADA</span></div>' +
        '<p class="ab-p-fecha">' + fa.fecha + ' · ' + fa.periodo + '</p><hr class="ab-p-linea">' + it + '<hr class="ab-p-linea">' +
        '<div class="ab-p-total"><span>Total</span><span>' + dinero(fa.total) + '</span></div>' +
        '<p class="ab-p-pago">Pagada con la tarjeta •••• ejemplo</p>';
    }
    // el papel sale de la ranura de golpe en golpe, como una impresora: once tirones que se van frenando
    function tirones(alto) {
      const N = 11, kf = [{ transform: 'translateY(' + -alto + 'px)', offset: 0 }];
      for (let k = 1; k <= N; k++) {
        const y = -alto * Math.pow(1 - k / N, 2.1);
        kf.push({ transform: 'translateY(' + y.toFixed(1) + 'px)', offset: Math.min(1, (k - 1) / N + .62 / N), easing: 'cubic-bezier(.3,.6,.4,1)' });
        if (k < N) kf.push({ transform: 'translateY(' + y.toFixed(1) + 'px)', offset: k / N });
      }
      kf[kf.length - 1].offset = 1;
      return kf;
    }
    function abreRecibo(i) {
      if (abierta === i) return;
      abierta = i;
      papel.innerHTML = contenidoRecibo(opc.facturas[i]);
      papel.classList.remove('is-sellado');
      fcuerpo.classList.add('is-recibo');
      fTitulo.hidden = true; fSub.hidden = true; bVolver.hidden = false; bDescargar.hidden = false;
      bDescargar.classList.remove('is-listo'); descTxt.textContent = 'Descargar';
      if (animPapel) animPapel.cancel();
      if (quieto()) { papel.classList.add('is-sellado'); }
      else {
        fcuerpo.classList.add('is-imprime');
        const alto = papel.offsetHeight + 10;
        animPapel = papel.animate(tirones(alto), { duration: 1250, fill: 'both' });
        animPapel.onfinish = () => { fcuerpo.classList.remove('is-imprime'); papel.classList.add('is-sellado'); };
      }
      dice('Recibo ' + opc.facturas[i].n + ' abierto.');
      bVolver.focus({ preventScroll: true });
    }
    function cierraRecibo() {
      if (abierta < 0) return;
      const i = abierta; abierta = -1;
      const termina = () => {
        fcuerpo.classList.remove('is-recibo', 'is-imprime');
        fTitulo.hidden = false; fSub.hidden = false; bVolver.hidden = true; bDescargar.hidden = true;
        if (animPapel) { animPapel.cancel(); animPapel = null; }
        const b = lista.children[i] && lista.children[i].querySelector('button');
        if (b) b.focus({ preventScroll: true });
      };
      if (quieto() || !animPapel) { termina(); return; }
      animPapel.onfinish = null; animPapel.pause();
      const alto = papel.offsetHeight + 10;
      const salida = papel.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(' + -alto + 'px)' }], { duration: 420, easing: 'cubic-bezier(.5,0,.8,.4)', fill: 'both' });
      fcuerpo.classList.add('is-imprime');
      salida.onfinish = () => { salida.cancel(); termina(); };
    }
    bVolver.addEventListener('click', cierraRecibo);
    raiz.addEventListener('keydown', e => { if (e.key === 'Escape' && abierta >= 0) { e.preventDefault(); cierraRecibo(); } });
    bDescargar.addEventListener('click', () => {
      if (abierta < 0 || bDescargar.classList.contains('is-listo')) return;
      const fa = opc.facturas[abierta];
      const txt = ['RECIBO ' + fa.n, fa.fecha + ' · ' + fa.periodo, ''].concat(fa.items.map(x => x[0] + (x[2] ? ' (' + x[2] + ')' : '') + '  ' + dinero(x[1])), ['', 'TOTAL  ' + dinero(fa.total), 'Pagada con la tarjeta •••• ejemplo', ''], []).join('\n');
      try {
        const url = URL.createObjectURL(new Blob([txt], { type: 'text/plain' }));
        const a = document.createElement('a');
        a.href = url; a.download = 'recibo-' + fa.n + '.txt';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } catch (e) { /* sin descarga: el ✓ igualmente confirma que el recibo está listo */ }
      bDescargar.classList.add('is-listo'); descTxt.textContent = 'Descargado';
      dice('Recibo ' + fa.n + ' descargado.');
      setTimeout(() => { bDescargar.classList.remove('is-listo'); descTxt.textContent = 'Descargar'; }, 2000);
    });

    /* ── arranque ──────────────────────────────────────────────────── */
    actualNombre.textContent = planes[actual].nombre; actualPrecio.textContent = '$' + planes[actual].precio;
    pinta(false);
    mideMedidor();
    primera = false;
    if (window.ResizeObserver) new ResizeObserver(() => { mideMedidor(); colocaEtiqueta(); }).observe(medidor);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { colocaEtiqueta(); mideMedidor(); });
    window.addEventListener('resize', colocaEtiqueta);

    return {
      elegir: i => elige(lim(i | 0, 0, planes.length - 1)),
      confirmar: confirma,
      recibo: i => abreRecibo(lim(i | 0, 0, opc.facturas.length - 1)),
    };
  }

  window.Abono = Abono;
  document.querySelectorAll('[data-abono]').forEach(r => Abono(r));
})();
