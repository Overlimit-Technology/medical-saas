/* =====================================================================
   Acta · Moxen
   Un registro de auditoría: quién hizo qué, sobre qué recurso y cuándo, con el antes y el después de cada
   cambio. Sirve para el panel de administración de un producto, el historial de un proyecto o la bitácora de
   una cuenta de empresa.

   · Los eventos llegan agrupados por día («Hoy», «Ayer»…), con un ícono por acción y el actor como identificador
     (`usr_7f3a`, «clave ···4821» o «sistema»: nunca un nombre).
   · Los filtros de actor, acción y recurso son píldoras: dentro de un grupo suman (o), entre grupos se cruzan (y),
     y cada una lleva su recuento según los demás filtros. Al cambiarlos la lista se reordena con FLIP: lo que
     sigue se desliza a su sitio, lo que sobra se desvanece y los títulos de día aparecen o se van.
   · Pulsar un evento lo despliega en una tabla de cambios campo a campo: el valor anterior se tacha (una raya
     que se dibuja) y el nuevo entra desde la derecha. «Copiar ID del evento» se vuelve ✓.
   · Dos clics en la tira de fechas fijan un rango (primer y último día): lo que queda fuera se retira con un
     barrido de arriba abajo.
   · Teclado: j / k (o ↑ ↓) recorren los eventos, Intro o Espacio abren, Esc cierra. Un solo tope de tabulación.
   · «Exportar CSV» empaqueta las filas visibles: sus tiras viajan hasta el botón, el recuento sube y el botón se
     vuelve un archivo con su ✓ pizarra y el número de filas.

   Montaje (se inicia con la llamada de index.html; el HTML de esta demo es la plantilla):
     const a = Acta(document.querySelector('[data-acta]'), {
       eventos: EVENTOS,                // [id, día, hora, actor, acción, recurso, objeto, origen, ip, cambios]
       alExportar: ({ csv, filas, nombre }) => {},      // el texto del CSV de lo que se ve
     });
     a.filtra({ actor: ['clave'], accion: [], recurso: [] });   a.abre('evt_8f2c1a');   a.limpia();   a.exporta();

   Qué cambia qué: DIAS y EVENTOS (cada evento lleva sus cambios como [campo, antes, después]), ACCIONES y
   RECURSOS (lo que ofrecen los filtros y cómo se escribe cada frase); los colores, al principio de acta.css
   (--ac-pizarra es lo que se elige y se completa, --ac-ocre lo destructivo). Sin dependencias; el tiempo viene de
   requestAnimationFrame, timers, Web Animations y transiciones CSS (nada de Date): la página y el vídeo coinciden.
   ===================================================================== */
(function () {
  'use strict';

  const mq = matchMedia('(prefers-reduced-motion: reduce)');
  const quieto = () => mq.matches;
  const lim = (v, a, b) => Math.max(a, Math.min(b, v));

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
  const h = (tag, clase, texto) => { const e = document.createElement(tag); if (clase) e.className = clase; if (texto != null) e.textContent = texto; return e; };
  const plural = (n, u, p) => n + ' ' + (n === 1 ? u : p);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  /* ── los días, las acciones y los recursos ────────────────────────── */
  const DIAS = [   // 0 es hoy; la tira de fechas los muestra del más antiguo al más reciente
    { tit: 'Hoy', sub: 'vie 16 oct', l: 'V', num: 16 },
    { tit: 'Ayer', sub: 'jue 15 oct', l: 'J', num: 15 },
    { tit: 'Miércoles', sub: 'mié 14 oct', l: 'X', num: 14 },
    { tit: 'Martes', sub: 'mar 13 oct', l: 'M', num: 13 },
    { tit: 'Lunes', sub: 'lun 12 oct', l: 'L', num: 12 },
    { tit: 'Domingo', sub: 'dom 11 oct', l: 'D', num: 11 },
    { tit: 'Sábado', sub: 'sáb 10 oct', l: 'S', num: 10 },
  ];
  const GRUPOS = [
    { k: 'actor', et: 'Actor', vals: [['cuenta', 'Cuentas'], ['clave', 'Claves de API'], ['sistema', 'Sistema']] },
    { k: 'accion', et: 'Acción', vals: [['crear', 'Crear'], ['editar', 'Editar'], ['eliminar', 'Eliminar'], ['permisos', 'Permisos'], ['acceso', 'Acceso']] },
    { k: 'recurso', et: 'Recurso', vals: [['proyecto', 'Proyectos'], ['clave', 'Claves de API'], ['miembro', 'Miembros'], ['factura', 'Facturas'], ['dominio', 'Dominios'], ['sesion', 'Sesiones']] },
  ];
  const FRASE = {
    crear: { proyecto: 'creó el proyecto', clave: 'creó la clave de API', miembro: 'invitó a', factura: 'emitió la factura', dominio: 'añadió el dominio', sesion: 'abrió la' },
    editar: { proyecto: 'editó el proyecto', clave: 'editó la clave de API', miembro: 'editó a', factura: 'editó la factura', dominio: 'editó el dominio', sesion: 'editó la' },
    eliminar: { proyecto: 'eliminó el proyecto', clave: 'eliminó la clave de API', miembro: 'quitó a', factura: 'eliminó la factura', dominio: 'quitó el dominio', sesion: 'cerró la' },
    permisos: { proyecto: 'cambió el acceso a', clave: 'cambió el alcance de', miembro: 'cambió los permisos de', factura: 'cambió el acceso a', dominio: 'cambió el acceso a', sesion: 'cambió la' },
    acceso: { proyecto: 'entró en', clave: 'usó la clave', miembro: 'entró como', factura: 'abrió la factura', dominio: 'entró en', sesion: 'inició la' },
  };
  const IC = {
    crear: '<svg viewBox="0 0 24 24"><path d="M12 6v12M6 12h12"/></svg>',
    editar: '<svg viewBox="0 0 24 24"><path d="M5.2 18.8l.9-3.7 9.6-9.6a1.8 1.8 0 0 1 2.6 0l.2.2a1.8 1.8 0 0 1 0 2.6l-9.6 9.6zM14 7.4l2.6 2.6"/></svg>',
    eliminar: '<svg viewBox="0 0 24 24"><path d="M5.5 7.5h13M10 7.5V5.6h4v1.9M7.3 7.5l.8 11h7.8l.8-11M10.3 11v4.8M13.7 11v4.8"/></svg>',
    permisos: '<svg viewBox="0 0 24 24"><path d="M12 4.2l6 2.3v4.9c0 3.9-2.5 6.5-6 8.1-3.5-1.6-6-4.2-6-8.1V6.5z"/><circle cx="12" cy="10.8" r="1.5"/><path d="M12 12.4v2.4"/></svg>',
    acceso: '<svg viewBox="0 0 24 24"><path d="M10.2 5.5H7a1.3 1.3 0 0 0-1.3 1.3v10.4A1.3 1.3 0 0 0 7 18.5h3.2M13.5 8l4 4-4 4M17.5 12H9.6"/></svg>',
    cuenta: '<svg viewBox="0 0 24 24"><circle cx="12" cy="9" r="3.1"/><path d="M5.6 19c.7-3.2 3.2-4.9 6.4-4.9s5.7 1.7 6.4 4.9"/></svg>',
    clave: '<svg viewBox="0 0 24 24"><circle cx="8.4" cy="12" r="3.4"/><path d="M11.8 12H19M16.4 12v2.6M19 12v2"/></svg>',
    sistema: '<svg viewBox="0 0 24 24"><rect x="6.5" y="6.5" width="11" height="11" rx="2"/><path d="M9.5 3.8v2.7M14.5 3.8v2.7M9.5 17.5v2.7M14.5 17.5v2.7M3.8 9.5h2.7M3.8 14.5h2.7M17.5 9.5h2.7M17.5 14.5h2.7"/></svg>',
    chev: '<svg viewBox="0 0 24 24"><path d="M9.5 6.5 15 12l-5.5 5.5"/></svg>',
    copia: '<svg viewBox="0 0 24 24"><rect x="8.5" y="8.5" width="10" height="10" rx="2"/><path d="M15.5 8.5V6.6a1.6 1.6 0 0 0-1.6-1.6H6.6A1.6 1.6 0 0 0 5 6.6v7.3a1.6 1.6 0 0 0 1.6 1.6h1.9"/></svg>',
    tilde: '<svg viewBox="0 0 24 24"><path d="M6.6 12.6l3.8 3.8 7.2-8.2" pathLength="1"/></svg>',
    x: '<svg viewBox="0 0 24 24"><path d="M7.5 7.5l9 9M16.5 7.5l-9 9"/></svg>',
  };

  // [id, día, hora, actor, acción, recurso, objeto, origen, ip, cambios]
  const EVENTOS = [
    ['evt_8f2c1a', 0, '14:32:07', 'usr_7f3a', 'editar', 'proyecto', 'atlas', 'panel web', '203.0.113.24', [['nombre', 'Atlas', 'Atlas · v2'], ['visibilidad', 'privado', 'equipo'], ['límite_diario', '1 000', '5 000']]],
    ['evt_5d03be', 0, '13:58:41', 'clave ···4821', 'crear', 'dominio', 'app.ejemplo.dev', 'API', '198.51.100.7', [['estado', '—', 'pendiente'], ['tipo', '—', 'CNAME'], ['certificado', '—', 'automático']]],
    ['evt_c91e27', 0, '12:10:03', 'sistema', 'editar', 'clave', '···4821', 'rotación programada', '—', [['estado', 'activa', 'rotada'], ['vence', '30 días', '90 días']]],
    ['evt_2a76d0', 0, '10:41:55', 'usr_21c9', 'permisos', 'miembro', 'usr_b04e', 'panel web', '203.0.113.9', [['rol', 'lector', 'editor'], ['puede_exportar', 'no', 'sí']]],
    ['evt_a40f93', 0, '09:05:12', 'usr_b04e', 'acceso', 'sesion', 'sesión 7c2e', 'panel web', '192.0.2.44', [['sesión', '—', 'iniciada'], ['método', '—', 'llave de acceso'], ['dispositivo', '—', 'navegador de escritorio']]],
    ['evt_7be5c8', 1, '18:22:30', 'usr_7f3a', 'eliminar', 'clave', '···09fd', 'panel web', '203.0.113.24', [['estado', 'activa', 'eliminada'], ['último_uso', 'hace 41 días', '—']]],
    ['evt_30d8aa', 1, '16:47:18', 'clave ···4821', 'editar', 'proyecto', 'balanza', 'API', '198.51.100.7', [['descripción', 'Piloto', 'Producción'], ['región', 'eu-1', 'eu-2']]],
    ['evt_e1f204', 1, '11:30:44', 'usr_21c9', 'crear', 'miembro', 'usr_9d1e', 'panel web', '203.0.113.9', [['rol', '—', 'lector'], ['invitado_por', '—', 'usr_21c9']]],
    ['evt_64ab19', 1, '08:15:02', 'sistema', 'editar', 'factura', 'fac_0188', 'cobro automático', '—', [['estado', 'pendiente', 'pagada'], ['conciliada', 'no', 'sí']]],
    ['evt_19c7f6', 2, '17:03:51', 'usr_b04e', 'editar', 'dominio', 'app.ejemplo.dev', 'panel web', '192.0.2.44', [['https', 'desactivado', 'activado'], ['redirección', '—', 'www → raíz']]],
    ['evt_b8230d', 2, '15:20:09', 'usr_7f3a', 'permisos', 'miembro', 'usr_21c9', 'panel web', '203.0.113.24', [['rol', 'editor', 'administrador']]],
    ['evt_f5a66e', 2, '09:44:27', 'clave ···09fd', 'crear', 'proyecto', 'balanza', 'API', '198.51.100.7', [['nombre', '—', 'Balanza'], ['visibilidad', '—', 'privado']]],
    ['evt_0d94b2', 3, '16:12:36', 'sistema', 'eliminar', 'factura', 'fac_0150', 'limpieza de borradores', '—', [['estado', 'borrador', 'eliminada'], ['antigüedad', '45 días', '—']]],
    ['evt_93e1a7', 3, '10:00:15', 'usr_7f3a', 'crear', 'clave', '···4821', 'panel web', '203.0.113.24', [['alcance', '—', 'lectura y escritura'], ['vence', '—', '30 días']]],
    ['evt_47c0de', 4, '12:30:58', 'usr_21c9', 'editar', 'miembro', 'usr_b04e', 'panel web', '203.0.113.9', [['equipo', 'Diseño', 'Producto']]],
    ['evt_c2b855', 5, '20:05:40', 'sistema', 'editar', 'dominio', 'app.ejemplo.dev', 'renovación', '—', [['certificado', 'vence en 7 días', 'renovado'], ['válido_hasta', '18 oct', '16 ene']]],
  ];

  function Acta(raiz, opciones) {
    const op = Object.assign({ eventos: EVENTOS, alExportar: null }, opciones);
    const $ = (s, r) => (r || raiz).querySelector(s);
    const el = {
      filtros: $('[data-filtros]'), dias: $('[data-dias]'), rango: $('[data-rango]'), todasFechas: $('[data-todas-fechas]'), quita: $('[data-quita]'), lista: $('[data-lista]'),
      vacio: $('[data-vacio]'), fin: $('[data-fin]'), barrido: $('[data-barrido]'), cuenta: $('[data-cuenta]'), exportar: $('[data-exportar]'), expTxt: $('[data-exp-txt]'), expN: $('[data-exp-n]'), vivo: $('[data-vivo]'),
    };
    const EASE = muelle(260, 22);
    raiz.style.setProperty('--ac-muelle', muelle(250, 21));
    raiz.style.setProperty('--ac-blando', muelle(180, 20));
    const timers = [];
    const tarda = (f, ms) => { const id = setTimeout(f, ms); timers.push(id); return id; };
    const anuncia = t => { el.vivo.textContent = ''; setTimeout(() => { el.vivo.textContent = t; }, 30); };

    const evs = op.eventos.map(a => ({ id: a[0], dia: a[1], hora: a[2], actor: a[3], accion: a[4], recurso: a[5], objeto: a[6], origen: a[7], ip: a[8], cambios: a[9],
      tipo: /^usr_/.test(a[3]) ? 'cuenta' : /^clave/.test(a[3]) ? 'clave' : 'sistema' }));
    const E = { f: { actor: new Set(), accion: new Set(), recurso: new Set() }, rango: null, ini: null, abierto: null, cursor: null, tecla: false, exp: null, tCopia: 0 };
    const porId = new Map(evs.map(e => [e.id, e]));
    const clave = { actor: e => e.tipo, accion: e => e.accion, recurso: e => e.recurso };

    /* ── qué eventos se ven ───────────────────────────────────────────── */
    const enRango = e => !E.rango || (e.dia >= E.rango[0] && e.dia <= E.rango[1]);
    const pasa = (e, ignora) => enRango(e) && GRUPOS.every(g => g.k === ignora || !E.f[g.k].size || E.f[g.k].has(clave[g.k](e)));
    const visibles = () => evs.filter(e => pasa(e));
    const hayFiltros = () => !!E.rango || GRUPOS.some(g => E.f[g.k].size);

    /* ── el DOM: filtros, tira de fechas y eventos ────────────────────── */
    const pils = {};
    GRUPOS.forEach(g => {
      const s = h('section', 'ac-grupo'); s.setAttribute('aria-labelledby', 'ac-f-' + g.k);
      const cab = h('div', 'ac-g-cab'); const t = h('h2', null, g.et); t.id = 'ac-f-' + g.k; cab.appendChild(t); s.appendChild(cab);
      const ul = h('div', 'ac-pils'); ul.setAttribute('role', 'group'); ul.setAttribute('aria-labelledby', t.id);
      g.vals.forEach(([v, et]) => {
        const b = h('button', 'ac-pil'); b.type = 'button'; b.setAttribute('aria-pressed', 'false'); b.dataset.g = g.k; b.dataset.v = v;
        b.innerHTML = '<span class="t"></span><span class="n"><span></span></span>';
        b.firstChild.textContent = et;
        b.addEventListener('click', () => alternaPil(g.k, v));
        pils[g.k + ':' + v] = { b, n: b.querySelector('.n span'), v: -1 };
        ul.appendChild(b);
      });
      s.appendChild(ul); el.filtros.appendChild(s);
    });
    const celdas = DIAS.slice().reverse().map(d => {
      const i = DIAS.indexOf(d);
      const b = h('button', 'ac-celda'); b.type = 'button'; b.dataset.d = i; b.setAttribute('aria-pressed', 'false');
      const n = evs.filter(e => e.dia === i).length;
      b.setAttribute('aria-label', d.sub + ', ' + plural(n, 'evento', 'eventos'));
      b.innerHTML = '<span class="l">' + d.l + '</span><span class="num">' + d.num + '</span><span class="pt">' + Array.from({ length: Math.min(n, 5) }, () => '<i></i>').join('') + '</span>';
      b.addEventListener('click', () => clicDia(i));
      b.addEventListener('pointerenter', () => { if (E.ini != null) pintaFechas(i); });
      b.addEventListener('pointerleave', () => { if (E.ini != null) pintaFechas(); });
      el.dias.appendChild(b);
      return b;
    });

    const dias = DIAS.map((d, i) => {
      const s = h('section', 'ac-dia'); s.dataset.d = i;
      const t = h('h3', 'ac-dia-t'); t.innerHTML = '<b></b><span></span><em></em>';
      t.children[0].textContent = d.tit; t.children[1].textContent = d.sub;
      const ol = h('ol', 'ac-dia-l');
      s.append(t, ol); el.lista.appendChild(s);
      return { s, t, ol, n: t.children[2], d };
    });
    const filas = new Map();
    evs.forEach(e => {
      const li = h('li', 'ac-ev'); li.dataset.id = e.id;
      const cuerpoId = 'ac-c-' + e.id;
      const cambios = e.cambios.map(([c, a, d], i) =>
        '<tr class="ac-cambio" style="--i:' + i + '"><th scope="row"><code>' + esc(c) + '</code></th><td class="ant"><span class="v' + (a === '—' ? ' sin' : '') + '">' + esc(a) + '</span></td><td class="des"><span class="v' + (d === '—' ? ' sin' : '') + '">' + esc(d) + '</span></td></tr>').join('');
      li.innerHTML =
        '<button class="ac-fila" type="button" tabindex="-1" aria-expanded="false" aria-controls="' + cuerpoId + '">' +
          '<time class="ac-hora">' + e.hora.slice(0, 5) + '</time>' +
          '<span class="ac-ic" data-a="' + e.accion + '">' + IC[e.accion] + '</span>' +
          '<span class="ac-txt"><span class="ac-quien"><span class="ac-actor" data-t="' + e.tipo + '">' + IC[e.tipo] + '<code>' + esc(e.actor) + '</code></span> ' + esc(FRASE[e.accion][e.recurso]) + ' <code class="ac-obj">' + esc(e.objeto) + '</code></span>' +
            '<span class="ac-meta">' + esc(e.origen) + '</span></span>' +
          '<span class="ac-nc">' + plural(e.cambios.length, 'campo', 'campos') + '</span>' +
          '<span class="ac-chev">' + IC.chev + '</span>' +
        '</button>' +
        '<div class="ac-detalle" id="' + cuerpoId + '"><div class="ac-detalle-int" inert>' +
          '<div class="ac-card"><div class="ac-ev-cab"><span class="ac-ev-id"><span>Evento</span><code>' + e.id + '</code></span><span class="ac-ev-m">' + e.hora + ' · ' + esc(e.origen) + (e.ip !== '—' ? ' · <code>' + e.ip + '</code>' : '') + '</span>' +
            '<button class="ac-copia" type="button" tabindex="-1" data-id="' + e.id + '"><span class="ac-copia-a">' + IC.copia + '<span>Copiar ID del evento</span></span><span class="ac-copia-b">' + IC.tilde + '<span>ID copiado</span></span></button></div>' +
          '<table class="ac-tabla"><thead><tr><th scope="col">Campo</th><th scope="col">Antes</th><th scope="col">Después</th></tr></thead><tbody>' + cambios + '</tbody></table></div>' +
        '</div></div>';
      dias[e.dia].ol.appendChild(li);
      filas.set(e.id, { e, li, fila: li.firstChild, cuerpo: li.children[1], int: li.children[1].firstChild, copia: li.querySelector('.ac-copia') });
      li.querySelector('.ac-fila').addEventListener('click', () => { E.tecla = false; alternaAbierto(e.id); });
      li.querySelector('.ac-copia').addEventListener('click', ev => { ev.stopPropagation(); copia(e.id); });
    });

    /* ── números que ruedan (recuentos de las píldoras y del encabezado) ── */
    function rueda(span, v) {
      const txt = String(v);
      if (span.textContent === txt) return;
      const nuevo = span.textContent !== '';
      span.textContent = txt;
      if (nuevo && !quieto()) span.animate([{ translate: '0 70%', opacity: 0 }, { translate: '0 0', opacity: 1 }], { duration: 420, easing: EASE });
    }
    function pintaCuentas() {
      GRUPOS.forEach(g => g.vals.forEach(([v]) => {
        const n = evs.filter(e => pasa(e, g.k) && clave[g.k](e) === v).length, p = pils[g.k + ':' + v];
        rueda(p.n, n); p.b.classList.toggle('is-cero', n === 0 && !E.f[g.k].has(v));
        p.b.setAttribute('aria-pressed', E.f[g.k].has(v) ? 'true' : 'false');
      }));
      const vis = visibles().length;
      el.cuenta.innerHTML = '<b></b> de ' + evs.length + ' eventos';
      const b = el.cuenta.firstChild; b.textContent = String(vis);
      if (el.cuenta.__v !== vis) { if (el.cuenta.__v != null && !quieto()) b.animate([{ translate: '0 60%', opacity: 0 }, { translate: '0 0', opacity: 1 }], { duration: 420, easing: EASE }); el.cuenta.__v = vis; }
      dias.forEach((d, i) => { const n = evs.filter(e => e.dia === i && pasa(e)).length; d.n.textContent = plural(n, 'evento', 'eventos'); });
      celdas.forEach(c => {
        const i = +c.dataset.d, n = evs.filter(e => e.dia === i && GRUPOS.every(g => !E.f[g.k].size || E.f[g.k].has(clave[g.k](e)))).length;
        c.querySelectorAll('.pt i').forEach((p, k) => { p.style.opacity = k < n ? '' : '0'; });
        c.classList.toggle('is-vacia', n === 0);
      });
      el.quita.hidden = !hayFiltros();
      el.fin.textContent = plural(vis, 'evento', 'eventos') + ' en ' + plural(new Set(visibles().map(e => e.dia)).size, 'día', 'días');
    }

    /* ── la tira de fechas ────────────────────────────────────────────── */
    function pintaFechas(previo) {
      let a = null, b = null;
      if (E.rango) { a = E.rango[0]; b = E.rango[1]; }
      if (E.ini != null) { a = E.ini; b = previo != null ? previo : E.ini; if (a > b) { const t = a; a = b; b = t; } }
      celdas.forEach(c => {
        const i = +c.dataset.d, dentro = a != null && i >= a && i <= b;
        c.classList.toggle('is-dentro', dentro); c.classList.toggle('is-borde', dentro && (i === a || i === b));
        c.setAttribute('aria-pressed', dentro && E.ini == null ? 'true' : 'false');
        c.classList.toggle('is-pend', E.ini != null && i === E.ini);
      });
      const r = E.rango;
      el.rango.textContent = E.ini != null ? 'Elige el último día' : !r ? 'Todo el periodo · 7 días' : r[0] === r[1] ? DIAS[r[0]].sub : DIAS[r[1]].sub.replace(/^\S+ /, '') + ' → ' + DIAS[r[0]].sub.replace(/^\S+ /, '');
      el.todasFechas.hidden = !r && E.ini == null;
    }
    function clicDia(i) {
      if (E.ini == null) { E.ini = i; E.rango = null; pintaFechas(); anuncia('Primer día: ' + DIAS[i].sub + '. Elige el último.'); return; }
      const a = Math.min(E.ini, i), b = Math.max(E.ini, i);
      E.ini = null; E.rango = [a, b];
      pintaFechas(); aplica({ barrido: true });
      anuncia('Fechas: ' + el.rango.textContent);
    }
    el.todasFechas.addEventListener('click', () => { E.ini = null; E.rango = null; pintaFechas(); aplica({ barrido: true }); });

    function alternaPil(g, v) {
      const s = E.f[g]; if (s.has(v)) s.delete(v); else s.add(v);
      aplica({});
    }
    el.quita.addEventListener('click', () => limpia());
    function limpia() {
      GRUPOS.forEach(g => E.f[g.k].clear()); E.rango = null; E.ini = null;
      pintaFechas(); aplica({});
    }

    /* ── aplicar los filtros: FLIP de lo que queda, desvanecer lo que sobra ── */
    function elementosVivos() {
      const out = [];
      dias.forEach(d => { if (!d.s.hidden) out.push(d.t); d.ol.querySelectorAll('.ac-ev:not([hidden])').forEach(li => out.push(li)); });
      return out;
    }
    function aplica(o) {
      o = o || {};
      cierraExport(true);
      const antes = new Map(), cont = el.lista, cr = cont.getBoundingClientRect(), st = cont.scrollTop;
      const previos = elementosVivos();
      previos.forEach(x => antes.set(x, x.getBoundingClientRect().top));
      const fantasmas = [];
      previos.forEach(x => { if (x.classList.contains('ac-ev') || x.classList.contains('ac-dia-t')) { const r = x.getBoundingClientRect(); fantasmas.push({ x, top: r.top - cr.top + st, h: r.height, w: r.width, left: r.left - cr.left }); } });
      // lo nuevo: quién se ve, quién se abre
      const vis = new Set(visibles().map(e => e.id));
      if (E.abierto && !vis.has(E.abierto)) { cierraCuerpo(E.abierto, true); E.abierto = null; }
      filas.forEach(f => { f.li.hidden = !vis.has(f.e.id); });
      dias.forEach((d, i) => { d.s.hidden = !evs.some(e => e.dia === i && vis.has(e.id)); });
      if (E.cursor && !vis.has(E.cursor)) E.cursor = null;
      const lista = evs.filter(e => vis.has(e.id));
      if (!E.cursor && lista.length) E.cursor = lista[0].id;
      filas.forEach(f => { f.fila.tabIndex = f.e.id === E.cursor && !f.li.hidden ? 0 : -1; });
      pintaCuentas();
      el.vacio.hidden = lista.length > 0;
      const ahora = elementosVivos(), quedan = new Set(ahora);
      if (!quieto()) {
        // los que se van: una copia en su sitio que se desvanece (con barrido, de arriba abajo)
        fantasmas.forEach(g => {
          if (quedan.has(g.x)) return;
          const c = g.x.cloneNode(true);
          c.hidden = false; c.classList.add('ac-fantasma'); c.removeAttribute('id'); c.setAttribute('aria-hidden', 'true'); c.inert = true;
          c.querySelectorAll('[id]').forEach(n => n.removeAttribute('id')); c.querySelectorAll('button').forEach(n => { n.tabIndex = -1; });
          c.style.cssText = 'position:absolute;left:' + g.left + 'px;top:' + g.top + 'px;width:' + g.w + 'px;height:' + g.h + 'px;margin:0;pointer-events:none;';
          cont.appendChild(c);
          const retardo = o.barrido ? Math.max(0, (g.top - st) / Math.max(1, cont.clientHeight)) * 340 : 0;
          const an = c.animate([{ opacity: 1, translate: '0 0', filter: 'blur(0)' }, { opacity: 0, translate: o.barrido ? '28px 0' : '0 -6px', filter: 'blur(2px)' }], { duration: 360, delay: retardo, easing: 'ease-out', fill: 'both' });
          an.onfinish = () => c.remove();
          tarda(() => c.remove(), 900 + retardo);
        });
        // los que se quedan se deslizan a su sitio; los que vuelven entran
        ahora.forEach((x, i) => {
          const t0 = antes.get(x), t1 = x.getBoundingClientRect().top;
          if (t0 == null) x.animate([{ opacity: 0, translate: '0 10px' }, { opacity: 1, translate: '0 0' }], { duration: 480, delay: Math.min(i, 8) * 28, easing: EASE, fill: 'backwards' });
          else if (Math.abs(t0 - t1) > .5) x.animate([{ translate: '0 ' + (t0 - t1) + 'px' }, { translate: '0 0' }], { duration: 560, easing: EASE });
        });
        if (o.barrido) barre();
      }
      anuncia(plural(lista.length, 'evento', 'eventos') + ' de ' + evs.length + (hayFiltros() ? ' con esos filtros' : ''));
    }
    // una línea de pizarra que baja por la lista mientras lo de fuera se retira
    function barre() {
      const b = el.barrido; b.classList.remove('is-on'); void b.offsetWidth; b.classList.add('is-on');
      tarda(() => b.classList.remove('is-on'), 700);
    }

    /* ── abrir un evento: la tabla campo a campo ──────────────────────── */
    function cierraCuerpo(id, directo) {
      const f = filas.get(id); if (!f) return;
      f.li.classList.remove('is-abierto'); f.fila.setAttribute('aria-expanded', 'false'); f.int.inert = true;
      f.copia.classList.remove('is-ok'); f.copia.tabIndex = -1;
    }
    function alternaAbierto(id) {
      const f = filas.get(id); if (!f || f.li.hidden) return;
      cierraExport(true);
      E.cursor = id; filas.forEach(x => { x.fila.tabIndex = x.e.id === id ? 0 : -1; });
      if (E.abierto === id) { cierraCuerpo(id); E.abierto = null; pintaCursor(); return; }
      if (E.abierto) cierraCuerpo(E.abierto);
      E.abierto = id;
      f.li.classList.add('is-abierto'); f.fila.setAttribute('aria-expanded', 'true'); f.int.inert = false; f.copia.tabIndex = 0;
      pintaCursor();
      muestra(f);
      anuncia('Evento ' + id + ' abierto: ' + plural(f.e.cambios.length, 'campo cambiado', 'campos cambiados') + '.');
    }
    // si el evento abierto queda debajo de lo que se ve, la lista baja con él (a mano, para que el vídeo coincida)
    let rafScroll = 0;
    function muestra(f) {
      tarda(() => {
        const cont = el.lista, cr = cont.getBoundingClientRect(), r = f.li.getBoundingClientRect();
        let meta = cont.scrollTop;
        if (r.bottom > cr.bottom - 12) meta += r.bottom - cr.bottom + 16;
        if (r.top < cr.top + 4) meta -= cr.top - r.top + 4;
        meta = lim(meta, 0, Math.max(0, cont.scrollHeight - cont.clientHeight));
        if (Math.abs(meta - cont.scrollTop) < 2) return;
        if (quieto()) { cont.scrollTop = meta; return; }
        cancelAnimationFrame(rafScroll);
        const t0 = performance.now(), s0 = cont.scrollTop;
        const paso = t => { const u = lim((t - t0) / 480, 0, 1), e = 1 - Math.pow(1 - u, 3); cont.scrollTop = s0 + (meta - s0) * e; if (u < 1) rafScroll = requestAnimationFrame(paso); };
        rafScroll = requestAnimationFrame(paso);
      }, quieto() ? 0 : 260);
    }
    function copia(id) {
      const f = filas.get(id); if (!f) return;
      try { if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(id).catch(() => {}); } catch (er) { /* sin portapapeles */ }
      f.copia.classList.add('is-ok');
      anuncia('ID del evento copiado: ' + id);
      clearTimeout(E.tCopia); E.tCopia = setTimeout(() => f.copia.classList.remove('is-ok'), 2200);
    }

    /* ── teclado: j / k (y las flechas) recorren, Intro abre, Esc cierra ── */
    function pintaCursor() {
      filas.forEach(f => f.li.classList.toggle('is-cursor', E.tecla && f.e.id === E.cursor));
    }
    function mueve(d) {
      const lista = evs.filter(e => !filas.get(e.id).li.hidden); if (!lista.length) return;
      const i = Math.max(0, lista.findIndex(e => e.id === E.cursor));
      const e = lista[lim(i + d, 0, lista.length - 1)];
      E.cursor = e.id; E.tecla = true;
      filas.forEach(f => { f.fila.tabIndex = f.e.id === e.id ? 0 : -1; });
      const f = filas.get(e.id);
      f.fila.focus({ preventScroll: true });
      pintaCursor();
      // que el evento se vea entero dentro de la lista
      const cont = el.lista, cr = cont.getBoundingClientRect(), r = f.fila.getBoundingClientRect(), cab = 44;
      if (r.top < cr.top + cab) cont.scrollTop -= cr.top + cab - r.top; else if (r.bottom > cr.bottom - 8) cont.scrollTop += r.bottom - cr.bottom + 8;
    }
    raiz.addEventListener('keydown', e => {
      const t = e.target;
      if (t.matches('input, textarea, select') || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'j' || e.key === 'ArrowDown') { if (e.key === 'ArrowDown' && !t.closest('.ac-lista')) return; e.preventDefault(); mueve(1); }
      else if (e.key === 'k' || e.key === 'ArrowUp') { if (e.key === 'ArrowUp' && !t.closest('.ac-lista')) return; e.preventDefault(); mueve(-1); }
      else if (e.key === 'Escape') { if (E.abierto) { const id = E.abierto; cierraCuerpo(id); E.abierto = null; const f = filas.get(id); if (f) f.fila.focus({ preventScroll: true }); } else if (E.exp) cierraExport(); }
      else if ((e.key === 'Enter' || e.key === ' ') && E.tecla && !t.closest('.ac-copia, .ac-pil, .ac-celda, .ac-exp')) { if (!t.closest('.ac-fila')) { e.preventDefault(); if (E.cursor) alternaAbierto(E.cursor); } }
    });
    raiz.addEventListener('pointerdown', () => { if (E.tecla) { E.tecla = false; pintaCursor(); } });

    /* ── exportar: las filas visibles se empaquetan en un CSV ─────────── */
    const csvDe = lista => {
      const q = s => '"' + String(s).replace(/"/g, '""') + '"';
      const cab = ['id', 'dia', 'hora', 'actor', 'accion', 'recurso', 'objeto', 'origen', 'ip', 'cambios'].join(',');
      return [cab].concat(lista.map(e => [e.id, DIAS[e.dia].sub, e.hora, e.actor, e.accion, e.recurso, e.objeto, e.origen, e.ip, e.cambios.map(c => c[0] + ': ' + c[1] + ' → ' + c[2]).join(' | ')].map(q).join(','))).join('\n');
    };
    // el botón cambia de ancho entre sus estados con un resorte (se mide antes y después)
    function morf(cambia) {
      const b = el.exportar;
      if (quieto()) { cambia(); return; }
      const w0 = b.getBoundingClientRect().width;
      b.style.transition = 'none'; b.style.width = '';
      cambia();
      const w1 = b.getBoundingClientRect().width;
      b.style.width = w0 + 'px'; void b.offsetWidth; b.style.transition = '';
      b.style.width = w1 + 'px';
      clearTimeout(b.__t); b.__t = setTimeout(() => { b.style.width = ''; }, 800);
    }
    function cierraExport() {
      if (!E.exp) return;
      const b = el.exportar; E.exp = null;
      clearTimeout(E.tExp);
      morf(() => { b.dataset.e = 'reposo'; b.setAttribute('aria-label', 'Exportar CSV'); });
      if (b.__url) { const u = b.__url; b.__url = null; tarda(() => URL.revokeObjectURL(u), 1000); }
    }
    function exporta() {
      const b = el.exportar;
      if (E.exp) return;
      const lista = visibles();
      if (!lista.length) { if (!quieto()) b.animate([{ translate: '0 0' }, { translate: '-5px 0' }, { translate: '4px 0' }, { translate: '0 0' }], { duration: 320, easing: 'ease-out' }); return; }
      E.exp = 'empaqueta';
      b.dataset.e = 'empaqueta';
      el.expN.textContent = '0';
      const csv = csvDe(lista), nombre = 'acta-vie-16-oct.csv';
      const final = () => {
        E.exp = 'listo';
        el.expTxt.textContent = plural(lista.length, 'fila', 'filas') + ' · ' + nombre;
        morf(() => { b.dataset.e = 'listo'; });
        try { b.__url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })); b.__nombre = nombre; } catch (er) { b.__url = null; }
        b.setAttribute('aria-label', 'CSV listo: ' + plural(lista.length, 'fila', 'filas') + '. Pulsa para descargarlo.');
        anuncia('CSV listo: ' + plural(lista.length, 'fila', 'filas') + '.');
        if (op.alExportar) op.alExportar({ csv, filas: lista.length, nombre });
        E.tExp = setTimeout(() => cierraExport(), 4800);
      };
      if (quieto()) { final(); return; }
      // las tiras de las filas que se ven viajan hasta el botón
      const cr = el.lista.getBoundingClientRect(), br = b.getBoundingClientRect();
      const vistas = lista.map(e => filas.get(e.id)).filter(f => { const r = f.fila.getBoundingClientRect(); return r.bottom > cr.top + 30 && r.top < cr.bottom; }).slice(0, 8);
      const tx = br.left + br.width / 2, ty = br.top + br.height / 2;
      vistas.forEach((f, i) => {
        const r = f.fila.getBoundingClientRect();
        const s = h('div', 'ac-tira-v'); s.setAttribute('aria-hidden', 'true');
        s.innerHTML = '<span class="h">' + f.e.hora.slice(0, 5) + '</span><code>' + esc(f.e.actor) + '</code><span class="o">' + esc(f.e.objeto) + '</span>';
        s.style.cssText = 'left:' + r.left + 'px;top:' + (r.top + r.height / 2 - 17) + 'px;width:' + Math.min(r.width, 560) + 'px;';
        raiz.appendChild(s);
        const dx = tx - (r.left + Math.min(r.width, 560) / 2), dy = ty - (r.top + r.height / 2);
        f.li.animate([{ opacity: 1 }, { opacity: .45, offset: .3 }, { opacity: 1 }], { duration: 720, delay: i * 70, easing: 'ease-in-out' });
        const an = s.animate([{ opacity: 0, transform: 'translate(0,0) scale(1)' }, { opacity: 1, transform: 'translate(0,0) scale(1)', offset: .12 }, { opacity: 1, transform: 'translate(' + dx * .55 + 'px,' + dy * .6 + 'px) scale(.5)', offset: .66 }, { opacity: 0, transform: 'translate(' + dx + 'px,' + dy + 'px) scale(.08)' }], { duration: 760, delay: 80 + i * 70, easing: 'cubic-bezier(.5,0,.4,1)', fill: 'both' });
        an.onfinish = () => s.remove();
        tarda(() => { s.remove(); b.classList.remove('is-bota'); void b.offsetWidth; b.classList.add('is-bota'); rueda(el.expN, String(i + 1)); }, 900 + i * 70);
      });
      const total = 80 + (vistas.length - 1) * 70 + 760 + 80;
      tarda(final, Math.max(300, total));
    }
    el.exportar.addEventListener('click', () => {
      if (E.exp === 'listo') {   // la descarga real: solo cuando la persona pulsa el archivo ya listo
        const b = el.exportar;
        if (b.__url) { const a = document.createElement('a'); a.href = b.__url; a.download = b.__nombre || 'acta.csv'; document.body.appendChild(a); a.click(); a.remove(); }
        return;
      }
      exporta();
    });

    /* ── arranque ─────────────────────────────────────────────────────── */
    pintaFechas();
    aplica({});
    const lista0 = evs[0]; E.cursor = lista0.id; filas.forEach(f => { f.fila.tabIndex = f.e.id === E.cursor ? 0 : -1; });
    // una API pequeña, para quien lo integre
    return {
      filtra: o => { GRUPOS.forEach(g => { E.f[g.k] = new Set((o && o[g.k]) || []); }); aplica({}); },
      rango: (a, b) => { E.rango = a == null ? null : [Math.min(a, b), Math.max(a, b)]; E.ini = null; pintaFechas(); aplica({ barrido: true }); },
      abre: id => alternaAbierto(id), exporta, limpia,
      visibles: () => visibles().map(e => e.id),
    };
  }

  window.Acta = Acta;
})();
