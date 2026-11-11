/* =====================================================================
   Casilla · Moxen
   Una bandeja de correo completa sobre un cielo de atardecer. Las filas
   se agrupan en Hoy y Ayer y, al pasar el cursor, muestran acciones
   rápidas (archivar, posponer, destacar). Pulsar una fila abre la
   lectura a la derecha y la bandeja se aprieta con un resorte. Archivar
   despide la fila hacia un lado y las demás suben a ocupar su sitio
   (FLIP); posponer abre un globo con tres momentos y el correo vuela en
   arco hasta «Pospuestos», cuyo contador sube con un destello. Los
   atajos son los de siempre: J y K se mueven, Intro abre, E archiva,
   P pospone (y 1, 2 o 3 eligen), S destaca y Esc cierra. Al vaciar la
   bandeja, un sol sale sobre un buzón con «Bandeja despejada»; pasados
   unos segundos todo vuelve a empezar.

     const c = Casilla(document.querySelector('[data-casilla]'), {
       correos: [ {
         id: 'c1', de: 'Facturación', ini: 'FA',        // remitente e iniciales del avatar
         colores: ['#6f5bff', '#a78bfa'],                // el degradado del avatar
         asunto: '…', previa: '…', hora: '09:42', dia: 'hoy',   // dia: 'hoy' | 'ayer'
         etiqueta: 'cuentas',                            // trabajo, cuentas, personal, compras o lectura
         cuerpo: ['Primer párrafo.', 'Segundo.'], adjunto: 'factura.pdf',
         leido: false, destacado: false,
         estado: 'bandeja',                              // 'bandeja' | 'enviado'
       }, … ],
       reinicio: 2200,                                    // ms desde que sale el sol hasta que todo vuelve (0 = no vuelve)
       alAccion: (tipo, correo) => {},                    // 'archivar' | 'posponer' | 'destacar' | 'leer' | 'responder' (aquí va tu backend)
     });
     c.reinicia();   c.vista('pospuestos');   c.abre('c3');

   Los textos de las etiquetas y sus colores están en el .css (--ca-<id>,
   --ca-<id>-f, --ca-<id>-p y .ca-chip--<id>); el cielo, las manchas de
   luz y el índigo de la marca, en las variables del principio. Todo es
   alcanzable con el teclado y las acciones se anuncian en una región
   aria-live. Solo se anima transform, opacity y el ancho de la columna
   de lectura; sin dependencias.
   ===================================================================== */
(function () {
  'use strict';

  /* ── resortes ─────────────────────────────────────────────────────── */
  // un resorte convertido en curva CSS linear(), para lo que se mueve con CSS o con la Web Animations API
  function muelle(k, c) {
    const pts = [0];
    let x = 0, v = 0, t = 0;
    while (t < 3) {
      v += (k * (1 - x) - c * v) / 240; x += v / 240; t += 1 / 240;
      pts.push(x);
      if (t > .15 && Math.abs(1 - x) < .001 && Math.abs(v) < .01) break;
    }
    const out = [];
    for (let i = 0; i <= 48; i++) out.push(pts[Math.round(i / 48 * (pts.length - 1))].toFixed(4));
    out[48] = '1';
    return { easing: 'linear(' + out.join(', ') + ')', duration: Math.round(t * 1000) };
  }
  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

  const ETIQUETAS = { trabajo: 'Trabajo', cuentas: 'Cuentas', personal: 'Personal', compras: 'Compras', lectura: 'Lectura' };
  const CUANDO = { tarde: 'Hoy 16:00', manana: 'Mañana 9:00', semana: 'Lun 9:00' };
  const VISTAS = ['bandeja', 'destacados', 'pospuestos', 'enviados'];
  const TITULOS = { bandeja: 'Bandeja', destacados: 'Destacados', pospuestos: 'Pospuestos', enviados: 'Enviados' };
  const VACIOS = { destacados: 'Los correos que destaques con S aparecerán aquí.', pospuestos: 'Los correos que pospongas esperan aquí hasta su hora.', enviados: 'Aún no has enviado nada.' };

  const CORREOS = [
    { id: 'c1', de: 'Facturación', ini: 'FA', colores: ['#6f5bff', '#a78bfa'], asunto: 'Tu factura de octubre ya está lista', previa: 'Adjuntamos el detalle del mes y el enlace para pagarla en línea cuando quieras.', hora: '09:42', dia: 'hoy', etiqueta: 'cuentas', adjunto: 'factura-octubre.pdf', leido: false,
      cuerpo: ['Ya está disponible la factura de octubre. En el documento adjunto encontrarás el detalle de cada cargo y el total del período.', 'Puedes pagarla en línea hasta el día 20 sin recargos. Si algo no coincide, responde a este mensaje y lo revisamos juntos.'] },
    { id: 'c2', de: 'Reservas', ini: 'RE', colores: ['#ec4899', '#f59e9e'], asunto: 'Confirmamos tu mesa del viernes', previa: 'Te esperamos a las 20:30. Si necesitas cambiar la hora, responde a este mensaje.', hora: '08:15', dia: 'hoy', etiqueta: 'personal', leido: false,
      cuerpo: ['Tu reserva para el viernes está confirmada: mesa para cuatro a las 20:30, junto a la ventana.', 'Guardaremos tu lugar durante quince minutos. Si necesitas cambiar la hora o el número de personas, solo responde aquí.'] },
    { id: 'c3', de: 'Equipo de producto', ini: 'EP', colores: ['#4a40e0', '#38bdf8'], asunto: 'Nuevo borrador para revisar', previa: 'Subimos la versión dos del documento con los cambios que comentamos ayer.', hora: '07:58', dia: 'hoy', etiqueta: 'trabajo', destacado: true, adjunto: 'borrador-v2.pdf', leido: false,
      cuerpo: ['Subimos la versión dos del documento. Incluye la nueva estructura de secciones y los ajustes de tono que comentamos.', 'Cuando puedas, revisa las páginas tres a cinco: es donde más cambió. Con tus comentarios cerramos esta ronda.'] },
    { id: 'c4', de: 'Envíos', ini: 'EN', colores: ['#f59e0b', '#fb7185'], asunto: 'Tu pedido salió del almacén', previa: 'Llegará entre mañana y el jueves. Puedes seguirlo con el código del envío.', hora: '18:22', dia: 'ayer', etiqueta: 'compras', leido: true,
      cuerpo: ['Tu pedido ya salió del almacén y va en camino. La entrega estimada es entre mañana y el jueves.', 'Con el código de seguimiento puedes ver en qué punto del recorrido va. Te avisaremos cuando llegue a tu zona.'] },
    { id: 'c5', de: 'Calendario', ini: 'CA', colores: ['#0ea5a4', '#6ee7b7'], asunto: 'Recordatorio: reunión de equipo mañana', previa: 'Mañana a las 10:00 en la sala azul. La agenda va adjunta.', hora: '16:05', dia: 'ayer', etiqueta: 'trabajo', adjunto: 'agenda.pdf', leido: true,
      cuerpo: ['Mañana a las 10:00 tienes la reunión semanal del equipo, en la sala azul.', 'Dejamos la agenda adjunta: tres puntos y diez minutos para dudas al final.'] },
    { id: 'c6', de: 'Boletín semanal', ini: 'BS', colores: ['#2a8fe0', '#a78bfa'], asunto: 'Cinco ideas para ordenar tu semana', previa: 'Una lectura corta con trucos para empezar el lunes sin prisa.', hora: '09:12', dia: 'ayer', etiqueta: 'lectura', leido: true,
      cuerpo: ['Empezar la semana con un plan pequeño ayuda más que uno perfecto. Estas cinco ideas caben en diez minutos.', 'La primera: elige tres cosas que de verdad importan y deja el resto para después de comer.'] },
    { id: 'e1', de: 'Para Reservas', ini: 'YO', colores: ['#7b6dff', '#4a40e0'], asunto: 'Re: Confirmamos tu mesa del viernes', previa: 'Perfecto, gracias. Seremos cuatro, como indicamos.', hora: '19:40', dia: 'ayer', etiqueta: 'personal', estado: 'enviado', leido: true,
      cuerpo: ['Perfecto, gracias. Seremos cuatro, como indicamos.'] },
    { id: 'e2', de: 'Para Equipo de producto', ini: 'YO', colores: ['#7b6dff', '#4a40e0'], asunto: 'Re: Comentarios del documento', previa: 'Te los envío esta tarde, junto con las capturas.', hora: '10:03', dia: 'hoy', etiqueta: 'trabajo', estado: 'enviado', leido: true,
      cuerpo: ['Te los envío esta tarde, junto con las capturas.'] },
  ];

  const IC = {
    archivar: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4" width="17" height="5" rx="1.5"/><path d="M5 9v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M10 13h4"/></svg>',
    posponer: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
    destacar: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3.6 2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8z"/></svg>',
    cerrar: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H6M11 6.5 5.5 12l5.5 5.5"/></svg>',
    clip: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m20 11-8 8a4.5 4.5 0 0 1-6.4-6.4l8-8a3 3 0 0 1 4.3 4.3l-8 8a1.5 1.5 0 0 1-2.1-2.1l7.3-7.3"/></svg>',
    estrella: '<svg class="ca-estrella" viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3.6 2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8z"/></svg>',
  };

  function Casilla(raiz, opciones) {
    const o = Object.assign({ correos: CORREOS, reinicio: 2200, alAccion: null }, opciones);
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const $ = s => raiz.querySelector(s), $$ = s => Array.from(raiz.querySelectorAll(s));
    const MUELLE = muelle(190, 21), PULGAR = muelle(170, 19), SOL = muelle(48, 8);
    raiz.style.setProperty('--ca-muelle', PULGAR.easing);
    raiz.style.setProperty('--ca-t', PULGAR.duration + 'ms');
    raiz.style.setProperty('--ca-sol', SOL.easing);

    const ventana = $('.ca-ventana'), lista = $('[data-lista]'), lectura = $('[data-lectura]'), panel = $('.ca-lectura');
    const vacia = $('[data-vacia]'), nada = $('[data-nada]'), titulo = $('[data-titulo]'), resumen = $('[data-resumen]');
    const nav = $('.ca-nav'), navs = $$('.ca-nav-it'), pop = $('[data-pop]'), vuelos = $('.ca-vuelos');
    const avisa = s => { const v = $('[data-vivo]'); v.textContent = ''; v.textContent = s; };

    let M = [], vistaActual = 'bandeja', sel = null, abierto = false, leyendo = null, relojes = [], respuestas = 0;
    const luego = (fn, ms) => { const id = setTimeout(fn, ms); relojes.push(id); return id; };

    /* ── los contadores: un número que sube o baja de su sitio ───────── */
    function Num(el) {
      let actual = el.firstElementChild;
      return n => {
        n = String(n);
        if (actual.textContent === n) return;
        const viejo = actual, nuevo = document.createElement('i');
        nuevo.textContent = n; el.appendChild(nuevo); actual = nuevo;
        if (reduce) { viejo.remove(); return; }
        const sube = +n >= +viejo.textContent, d = sube ? 100 : -100;
        viejo.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateY(' + -d + '%)', opacity: 0 }], { duration: 260, easing: 'cubic-bezier(.5, 0, .9, .5)', fill: 'forwards' }).onfinish = () => viejo.remove();
        nuevo.animate([{ transform: 'translateY(' + d + '%)', opacity: 0 }, { transform: 'none', opacity: 1 }], MUELLE);
      };
    }
    const nums = {};
    $$('[data-n]').forEach(el => { nums['v:' + el.dataset.n] = Num(el); });
    $$('[data-n-et]').forEach(el => { nums['e:' + el.dataset.nEt] = Num(el); });

    /* ── el estado ───────────────────────────────────────────────────── */
    const porId = id => M.find(c => c.id === id);
    const enVista = c => {
      if (vistaActual === 'bandeja') return c.estado === 'bandeja';
      if (vistaActual === 'destacados') return c.destacado && (c.estado === 'bandeja' || c.estado === 'pospuesto') && !c.enVuelo;
      if (vistaActual === 'pospuestos') return c.estado === 'pospuesto' && !c.enVuelo;
      return c.estado === 'enviado';
    };
    const visibles = () => M.filter(enVista);
    const filaDe = id => lista.querySelector('.ca-fila[data-id="' + id + '"]');
    const botonDe = id => { const f = filaDe(id); return f && f.querySelector('.ca-fila-btn'); };

    function cuentas() {
      const bandeja = M.filter(c => c.estado === 'bandeja');
      nums['v:bandeja'](bandeja.length || '');
      nums['v:destacados'](M.filter(c => c.destacado && (c.estado === 'bandeja' || c.estado === 'pospuesto')).length || '');
      nums['v:pospuestos'](M.filter(c => c.estado === 'pospuesto' && !c.enVuelo).length || '');
      Object.keys(ETIQUETAS).forEach(e => nums['e:' + e](bandeja.filter(c => c.etiqueta === e).length || ''));
      const v = visibles(), sin = v.filter(c => !c.leido).length;
      resumen.textContent = vistaActual === 'enviados' ? v.length + (v.length === 1 ? ' correo' : ' correos')
        : v.length === 0 ? 'Todo al día' : v.length + (v.length === 1 ? ' correo' : ' correos') + (sin ? ' · ' + sin + (sin === 1 ? ' sin leer' : ' sin leer') : '');
    }

    /* ── pintar la lista ─────────────────────────────────────────────── */
    function htmlFila(c) {
      const vista = vistaActual;
      const hora = c.estado === 'pospuesto' && c.hasta ? c.hasta : c.hora;
      const acciones = vista === 'enviados' ? '' :
        '<div class="ca-acciones" role="group" aria-label="Acciones rápidas">' +
        '<button class="ca-ib" type="button" data-acc="archivar" aria-label="Archivar (E)" title="Archivar · E">' + IC.archivar + '</button>' +
        '<button class="ca-ib" type="button" data-acc="posponer" aria-label="Posponer (P)" title="Posponer · P">' + IC.posponer + '</button>' +
        '<button class="ca-ib" type="button" data-acc="destacar" aria-pressed="' + !!c.destacado + '" aria-label="Destacar (S)" title="Destacar · S">' + IC.destacar + '</button></div>';
      return '<li class="ca-fila' + (c.leido ? ' is-leida' : '') + '" data-id="' + esc(c.id) + '">' +
        '<button class="ca-fila-btn" type="button" aria-label="' + esc((c.leido ? '' : 'Sin leer. ') + c.de + ': ' + c.asunto + '. ' + hora) + '">' +
        '<i class="ca-leido" aria-hidden="true"></i>' +
        '<span class="ca-av" aria-hidden="true" style="--ca-a:' + esc(c.colores[0]) + ';--ca-b:' + esc(c.colores[1]) + '">' + esc(c.ini) + '</span>' +
        '<span class="ca-fila-cuerpo"><span class="ca-fila-top"><b class="ca-de">' + esc(c.de) + '</b><time class="ca-hora">' + esc(hora) + '</time></span>' +
        '<span class="ca-asunto">' + esc(c.asunto) + '</span>' +
        '<span class="ca-previa-fila"><span class="ca-previa">' + esc(c.previa) + '</span>' + (c.destacado ? IC.estrella : '') + '<span class="ca-chip ca-chip--' + esc(c.etiqueta) + '">' + esc(ETIQUETAS[c.etiqueta] || c.etiqueta) + '</span></span></span>' +
        '</button>' + acciones + '</li>';
    }
    function pinta(llega) {
      const v = visibles();
      const grupos = vistaActual === 'pospuestos' ? [['Vuelven a tu bandeja', v]]
        : [['Hoy', v.filter(c => c.dia === 'hoy')], ['Ayer', v.filter(c => c.dia === 'ayer')]];
      let k = 0;
      lista.innerHTML = grupos.filter(g => g[1].length).map(g =>
        '<section class="ca-grupo"><h2 class="ca-grupo-cab">' + g[0] + '</h2><ul>' + g[1].map(c => { const h = htmlFila(c); return h.replace('<li class="', '<li style="--k:' + (k++) + '" class="'); }).join('') + '</ul></section>').join('');
      const vacio = v.length === 0;
      vacia.classList.toggle('is-visible', vacio && vistaActual === 'bandeja');
      vacia.setAttribute('aria-hidden', String(!(vacio && vistaActual === 'bandeja')));
      nada.innerHTML = vistaActual === 'bandeja' ? '' : '<span class="ca-nada-ic">' + (vistaActual === 'pospuestos' ? IC.posponer : IC.destacar) + '</span><p>' + esc(VACIOS[vistaActual] || '') + '</p>';
      nada.classList.toggle('is-visible', vacio && vistaActual !== 'bandeja');
      if (llega && !reduce) { lista.classList.add('is-llega'); luego(() => lista.classList.remove('is-llega'), 1500); }
      cuentas();
    }

    /* ── FLIP: las filas que quedan suben con un resorte ─────────────── */
    const MOVIBLES = '.ca-fila, .ca-grupo-cab';
    function flip(cambia) {
      const els = Array.from(lista.querySelectorAll(MOVIBLES));
      const antes = new Map(els.map(e => [e, e.getBoundingClientRect().top]));
      els.forEach(e => { if (e._viaje) { e._viaje.cancel(); e._viaje = null; } });
      cambia();
      if (reduce) return;
      Array.from(lista.querySelectorAll(MOVIBLES)).forEach(e => {
        if (!antes.has(e)) return;
        const dy = antes.get(e) - e.getBoundingClientRect().top;
        if (Math.abs(dy) < .5) return;
        const a = e.animate([{ transform: 'translateY(' + dy.toFixed(1) + 'px)' }, { transform: 'none' }], MUELLE);
        e._viaje = a;
        a.onfinish = a.oncancel = () => { if (e._viaje === a) e._viaje = null; };
      });
    }
    // la fila se despide hacia un lado y, al irse, las demás ocupan su sitio
    function quita(id, tipo) {
      const li = filaDe(id);
      if (!li) return;
      const fin = () => flip(() => {
        const sec = li.closest('.ca-grupo');
        li.remove();
        if (sec && !sec.querySelector('.ca-fila')) sec.remove();
      });
      if (reduce) return fin();
      li.style.pointerEvents = 'none';
      const fuera = tipo === 'posponer' ? 'translateX(-40px) scale(.94)' : 'translateX(80px) scale(.96)';
      li.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: fuera }], { duration: 260, easing: 'cubic-bezier(.5, 0, .9, .5)', fill: 'forwards' }).onfinish = fin;
    }

    /* ── seleccionar y leer ──────────────────────────────────────────── */
    function selecciona(id, foco) {
      if (sel && sel !== id) { const a = filaDe(sel); if (a) a.classList.remove('is-activa'); }
      sel = id;
      const f = id && filaDe(id);
      if (f) {
        f.classList.add('is-activa');
        if (foco) { const b = f.querySelector('.ca-fila-btn'); b.focus({ preventScroll: true }); f.scrollIntoView({ block: 'nearest' }); }
      }
    }
    function pintaLectura(c) {
      const et = ETIQUETAS[c.etiqueta] || c.etiqueta;
      lectura.innerHTML = '<div class="ca-lec is-entra">' +
        '<div class="ca-lec-barra">' +
          '<button class="ca-ib" type="button" data-acc="cerrar" aria-label="Cerrar la lectura (Esc)">' + IC.cerrar + '</button><span class="ca-lec-sep"></span>' +
          (c.estado === 'enviado' ? '' :
          '<button class="ca-ib" type="button" data-acc="archivar" aria-label="Archivar (E)">' + IC.archivar + '<kbd>E</kbd></button>' +
          '<button class="ca-ib" type="button" data-acc="posponer" aria-label="Posponer (P)">' + IC.posponer + '<kbd>P</kbd></button>' +
          '<button class="ca-ib" type="button" data-acc="destacar" aria-pressed="' + !!c.destacado + '" aria-label="Destacar (S)">' + IC.destacar + '<kbd>S</kbd></button>') +
        '</div>' +
        '<h2 class="ca-lec-asunto">' + esc(c.asunto) + '</h2>' +
        '<div class="ca-lec-de"><span class="ca-av ca-av--g" aria-hidden="true" style="--ca-a:' + esc(c.colores[0]) + ';--ca-b:' + esc(c.colores[1]) + '">' + esc(c.ini) + '</span>' +
          '<div><b>' + esc(c.de) + '</b><span>' + (c.estado === 'enviado' ? 'enviado' : 'para mí') + ' · ' + esc(c.dia === 'hoy' ? 'hoy' : 'ayer') + ' ' + esc(c.hora) + '</span></div>' +
          '<span class="ca-chip ca-chip--' + esc(c.etiqueta) + '">' + esc(et) + '</span></div>' +
        '<div class="ca-lec-cuerpo">' + c.cuerpo.map(p => '<p>' + esc(p) + '</p>').join('') + '</div>' +
        (c.adjunto ? '<div class="ca-lec-adj">' + IC.clip + esc(c.adjunto) + '</div>' : '') +
        (c.estado === 'enviado' ? '' :
        '<form class="ca-resp" novalidate><input class="ca-resp-campo" type="text" placeholder="Responder a ' + esc(c.de) + '…" aria-label="Responder a ' + esc(c.de) + '" autocomplete="off" maxlength="120">' +
        '<button class="ca-resp-env" type="submit" aria-label="Enviar la respuesta" disabled><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V6M6.5 11.5 12 6l5.5 5.5"/></svg></button></form>') +
        '</div>';
      Array.from(lectura.firstElementChild.children).forEach((ch, k) => ch.style.setProperty('--k', k));
    }
    function marcaLeido(c) {
      if (c.leido) return;
      c.leido = true;
      const f = filaDe(c.id);
      if (f) { f.classList.add('is-leida'); const b = f.querySelector('.ca-fila-btn'); b.setAttribute('aria-label', b.getAttribute('aria-label').replace('Sin leer. ', '')); }
      cuentas();
      if (o.alAccion) o.alAccion('leer', c);
    }
    function abre(id) {
      const c = porId(id);
      if (!c) return;
      selecciona(id, false);
      marcaLeido(c);
      if (!abierto || leyendo !== id) pintaLectura(c);
      leyendo = id;
      if (!abierto) {
        abierto = true;
        ventana.classList.add('is-lee');
        panel.removeAttribute('aria-hidden'); panel.inert = false;
      }
    }
    function cierra(devuelveFoco) {
      if (!abierto) return;
      abierto = false; leyendo = null;
      ventana.classList.remove('is-lee');
      panel.setAttribute('aria-hidden', 'true'); panel.inert = true;
      if (devuelveFoco && sel) { const b = botonDe(sel); if (b) b.focus({ preventScroll: true }); }
    }
    // la siguiente fila a la que pasar cuando esta se va (la de abajo o, si era la última, la de arriba)
    function vecino(id) {
      const ids = visibles().map(c => c.id), i = ids.indexOf(id);
      return ids[i + 1] || ids[i - 1] || null;
    }

    /* ── archivar, posponer, destacar ────────────────────────────────── */
    function archiva(id) {
      const c = porId(id);
      if (!c || c.estado === 'enviado') return;
      const hayFoco = lista.contains(document.activeElement) || abierto;
      const sig = vecino(id);
      c.estado = 'archivado';
      quita(id, 'archivar');
      avance(id, sig, hayFoco);
      if (o.alAccion) o.alAccion('archivar', c);
      avisa('Archivado: ' + c.asunto + '.');
    }
    // tras quitar una fila: se elige la siguiente, la lectura la sigue o se cierra, y si no queda nada, sale el sol
    function avance(id, sig, hayFoco) {
      cuentas();
      if (sel === id) sel = null;
      if (sig) {
        selecciona(sig, hayFoco);
        if (abierto) abre(sig);
      } else {
        cierra(false);
        if (vistaActual === 'bandeja') luego(despeja, reduce ? 0 : 300);
        else luego(() => pinta(false), 300);
      }
    }
    function despeja() {
      if (visibles().length) return;
      pinta(false);
      avisa('Bandeja despejada. No queda nada por responder.');
      if (o.reinicio > 0) luego(reinicia, o.reinicio);
    }

    function destaca(id) {
      const c = porId(id);
      if (!c || c.estado === 'enviado') return;
      // si estamos en Destacados, quitar la estrella saca la fila de esta carpeta: hay que saber cuál sigue
      const sig = vecino(id), hayFoco = lista.contains(document.activeElement) || abierto;
      c.destacado = !c.destacado;
      const f = filaDe(id);
      if (f) {
        const prev = f.querySelector('.ca-previa-fila'), est = prev.querySelector('.ca-estrella');
        if (c.destacado && !est) { prev.querySelector('.ca-previa').insertAdjacentHTML('afterend', IC.estrella); prev.querySelector('.ca-estrella').classList.add('is-pop'); }
        if (!c.destacado && est) est.remove();
        f.querySelector('[data-acc="destacar"]').setAttribute('aria-pressed', String(c.destacado));
      }
      const pb = lectura.querySelector('[data-acc="destacar"]');
      if (pb && sel === id) pb.setAttribute('aria-pressed', String(c.destacado));
      if (!c.destacado && vistaActual === 'destacados') { quita(id, 'archivar'); avance(id, sig, hayFoco); }
      else cuentas();
      if (o.alAccion) o.alAccion('destacar', c);
      avisa((c.destacado ? 'Destacado: ' : 'Ya no está destacado: ') + c.asunto + '.');
    }

    /* ── posponer: el globo y el vuelo ───────────────────────────────── */
    let popPara = null, popAncla = null;
    function abrePop(id, ancla) {
      const c = porId(id);
      if (!c || c.estado === 'enviado') return;
      popPara = id; popAncla = ancla || botonDe(id);
      pop.hidden = false;
      Array.from(pop.querySelectorAll('.ca-pop-op')).forEach((b, k) => b.style.setProperty('--k', k));
      const a = popAncla.getBoundingClientRect(), v = ventana.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
      let x = a.right - v.left - w + (popAncla.classList.contains('ca-fila-btn') ? -24 : 6), y = a.bottom - v.top + 8;
      if (popAncla.classList.contains('ca-fila-btn')) y = a.top - v.top + 44;
      x = Math.max(10, Math.min(v.width - w - 10, x)); y = Math.max(10, Math.min(v.height - h - 10, y));
      pop.style.setProperty('--x', x.toFixed(0) + 'px'); pop.style.setProperty('--y', y.toFixed(0) + 'px');
      pop.style.setProperty('--ox', Math.max(0, Math.min(100, (a.right - v.left - x - 16) / w * 100)).toFixed(0) + '%');
      pop.classList.remove('is-abre'); void pop.offsetWidth;
      const primero = pop.querySelector('.ca-pop-op');
      primero.focus({ preventScroll: true });
    }
    function cierraPop(devuelve) {
      if (pop.hidden) return;
      pop.hidden = true;
      if (devuelve && popAncla && popAncla.isConnected) popAncla.focus({ preventScroll: true });
      popPara = null;
    }
    pop.addEventListener('click', e => {
      const b = e.target.closest('[data-cuando]');
      if (b) pospone(popPara, b.dataset.cuando);
    });
    pop.addEventListener('keydown', e => {
      const ops = Array.from(pop.querySelectorAll('.ca-pop-op')), i = ops.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); ops[(i + 1) % ops.length].focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); ops[(i - 1 + ops.length) % ops.length].focus(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cierraPop(true); }
      else if (e.key === 'Tab') { e.preventDefault(); ops[(i + (e.shiftKey ? -1 : 1) + ops.length) % ops.length].focus(); }
      else if ('123'.includes(e.key) && e.key) { e.preventDefault(); pospone(popPara, ['tarde', 'manana', 'semana'][+e.key - 1]); }
    });
    document.addEventListener('pointerdown', e => { if (!pop.hidden && !pop.contains(e.target)) cierraPop(false); });

    function pospone(id, cuando) {
      const c = porId(id);
      if (!c || !CUANDO[cuando]) return;
      const hayFoco = lista.contains(document.activeElement) || abierto || !pop.hidden;
      const sig = vecino(id), fila = filaDe(id), av = fila && fila.querySelector('.ca-av');
      const desde = av ? av.getBoundingClientRect() : null;
      cierraPop(false);
      c.estado = 'pospuesto'; c.hasta = CUANDO[cuando]; c.enVuelo = true;
      quita(id, 'posponer');
      vuela(c, desde);
      avance(id, sig, hayFoco);
      if (o.alAccion) o.alAccion('posponer', c);
      avisa('Pospuesto hasta ' + c.hasta.toLowerCase() + ': ' + c.asunto + '.');
    }
    // el correo vuela en arco hasta «Pospuestos» y su contador sube con un destello
    function vuela(c, desde) {
      const destino = navs[VISTAS.indexOf('pospuestos')];
      const llega = () => { c.enVuelo = false; cuentas(); destino.classList.remove('is-ping'); void destino.offsetWidth; if (!reduce) destino.classList.add('is-ping'); luego(() => destino.classList.remove('is-ping'), 900); if (vistaActual === 'pospuestos') pinta(false); };
      if (reduce || !desde || !destino.offsetParent) return llega();
      const t = destino.querySelector('svg').getBoundingClientRect();
      const el = document.createElement('div');
      el.className = 'ca-vuelo';
      el.innerHTML = '<span class="ca-av" style="--ca-a:' + esc(c.colores[0]) + ';--ca-b:' + esc(c.colores[1]) + '">' + esc(c.ini) + '</span>' + esc(c.hasta);
      vuelos.appendChild(el);
      const x0 = desde.left + desde.width / 2 - 22, y0 = desde.top + desde.height / 2 - 22;
      const x1 = t.left + t.width / 2 - 22, y1 = t.top + t.height / 2 - 22;
      const mx = (x0 + x1) / 2 - 50, my = Math.min(y0, y1) - 70;
      const a = el.animate([
        { transform: 'translate(' + x0 + 'px,' + y0 + 'px) scale(1)', opacity: 1, easing: 'cubic-bezier(.3, .6, .4, 1)' },
        { transform: 'translate(' + mx + 'px,' + my + 'px) scale(1.06)', opacity: 1, offset: .42, easing: 'cubic-bezier(.6, 0, .8, .6)' },
        { transform: 'translate(' + x1 + 'px,' + y1 + 'px) scale(.3)', opacity: .95, offset: .94 },
        { transform: 'translate(' + x1 + 'px,' + y1 + 'px) scale(.2)', opacity: 0 },
      ], { duration: 900, fill: 'forwards' });
      let ya = false;
      const fin = () => { if (ya) return; ya = true; el.remove(); llega(); };
      a.onfinish = fin;
    }

    /* ── cambiar de carpeta ──────────────────────────────────────────── */
    function vista(nombre) {
      if (!VISTAS.includes(nombre)) return;
      cierraPop(false);
      const igual = nombre === vistaActual;
      vistaActual = nombre;
      cierra(false);
      sel = null;
      titulo.textContent = TITULOS[nombre];
      nav.style.setProperty('--ca-i', VISTAS.indexOf(nombre));
      navs.forEach((b, k) => { if (k === VISTAS.indexOf(nombre)) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
      if (!igual) { lista.scrollTop = 0; }
      pinta(!igual);
    }
    navs.forEach(b => b.addEventListener('click', () => vista(b.dataset.vista)));
    $('.ca-vacia-btn').addEventListener('click', () => vista('pospuestos'));

    /* ── ratón, dedo y teclado ───────────────────────────────────────── */
    lista.addEventListener('click', e => {
      const f = e.target.closest('.ca-fila');
      if (!f) return;
      const acc = e.target.closest('[data-acc]');
      if (acc) {
        const id = f.dataset.id;
        selecciona(id, false);
        if (acc.dataset.acc === 'archivar') archiva(id);
        else if (acc.dataset.acc === 'posponer') abrePop(id, acc);
        else if (acc.dataset.acc === 'destacar') destaca(id);
        return;
      }
      if (e.target.closest('.ca-fila-btn')) abre(f.dataset.id);
    });
    lista.addEventListener('focusin', e => { const f = e.target.closest('.ca-fila'); if (f && e.target.closest('.ca-fila-btn') && f.dataset.id !== sel) selecciona(f.dataset.id, false); });
    lectura.addEventListener('click', e => {
      const acc = e.target.closest('[data-acc]');
      if (!acc || !sel) return;
      const a = acc.dataset.acc;
      if (a === 'cerrar') cierra(true);
      else if (a === 'archivar') archiva(sel);
      else if (a === 'posponer') abrePop(sel, acc);
      else if (a === 'destacar') destaca(sel);
    });
    lectura.addEventListener('input', e => {
      const campo = e.target.closest('.ca-resp-campo');
      if (campo) campo.form.querySelector('.ca-resp-env').disabled = !campo.value.trim();
    });
    lectura.addEventListener('submit', e => {
      e.preventDefault();
      const form = e.target.closest('.ca-resp'), campo = form.querySelector('.ca-resp-campo'), texto = campo.value.trim(), c = porId(sel);
      if (!texto || !c) return;
      // la respuesta se guarda en Enviados y el botón se vuelve un ✓ un momento
      M.unshift({ id: 'r' + (++respuestas), de: 'Para ' + c.de, ini: 'YO', colores: ['#7b6dff', '#4a40e0'], asunto: 'Re: ' + c.asunto, previa: texto, hora: 'ahora', dia: 'hoy', etiqueta: c.etiqueta, estado: 'enviado', leido: true, cuerpo: [texto] });
      campo.value = ''; form.querySelector('.ca-resp-env').disabled = true;
      form.classList.add('is-enviada');
      luego(() => form.classList.remove('is-enviada'), 1600);
      const dest = navs[VISTAS.indexOf('enviados')];
      dest.classList.remove('is-ping'); void dest.offsetWidth; if (!reduce) dest.classList.add('is-ping'); luego(() => dest.classList.remove('is-ping'), 900);
      if (o.alAccion) o.alAccion('responder', M[0]);
      avisa('Respuesta enviada a ' + c.de + '.');
    });
    function mueve(paso) {
      const ids = visibles().map(c => c.id);
      if (!ids.length) return;
      const i = ids.indexOf(sel), destino = ids[i < 0 ? (paso > 0 ? 0 : ids.length - 1) : Math.max(0, Math.min(ids.length - 1, i + paso))];
      selecciona(destino, true);
      if (abierto) abre(destino);
    }
    document.addEventListener('keydown', e => {
      if (e.metaKey || e.ctrlKey || e.altKey || !pop.hidden) return;
      if (e.target.closest && e.target.closest('input, textarea')) {
        if (e.key === 'Escape') { e.target.value = ''; e.target.blur(); if (e.target.form) { const b = e.target.form.querySelector('.ca-resp-env'); if (b) b.disabled = true; } }
        return;
      }
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (k === 'j') mueve(1);
      else if (k === 'k') mueve(-1);
      else if (k === 'e' && sel) archiva(sel);
      else if (k === 'p' && sel) { e.preventDefault(); abrePop(sel, abierto && lectura.querySelector('[data-acc="posponer"]') || botonDe(sel)); }
      else if (k === 's' && sel) destaca(sel);
      else if (k === 'Enter' && sel && !abierto && !(e.target.closest && e.target.closest('button'))) abre(sel);
      else if (k === 'Escape') { if (abierto) cierra(true); }
      else return;
    });

    /* ── volver al principio ─────────────────────────────────────────── */
    function reinicia() {
      relojes.forEach(clearTimeout); relojes = [];
      cierraPop(false);
      vuelos.textContent = '';
      respuestas = 0;
      M = JSON.parse(JSON.stringify(o.correos)).map(c => Object.assign({ estado: 'bandeja', leido: false, destacado: false, cuerpo: [], colores: ['#6f5bff', '#a78bfa'] }, c));
      sel = null;
      cierra(false);
      vistaActual = 'bandeja';
      titulo.textContent = TITULOS.bandeja;
      nav.style.setProperty('--ca-i', 0);
      navs.forEach((b, k) => { if (k === 0) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
      pinta(true);
    }

    reinicia();
    return { reinicia, vista, abre, archiva, pospone, destaca, correos: () => M.map(c => Object.assign({}, c)) };
  }

  Casilla.CORREOS = CORREOS;
  window.Casilla = Casilla;
})();
