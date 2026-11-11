/* =====================================================================
   Permisos · Moxen
   Una matriz de roles y permisos como las de un panel de administración
   de verdad: los roles en columnas, los permisos en filas y, en cada
   cruce, un interruptor con resorte que se aprieta al pulsarlo (la
   perilla se estira) y se ilumina con el color de su rol. Lo que se ve
   al usarla:

     · dos bandas de luz —una de fila y otra de columna— siguen al puntero
       (o al foco del teclado) para no perderte en la cuadrícula;
     · cada cabecera de rol cuenta sus permisos activos con cifras que
       ruedan y una regleta de marcas (una por permiso); su botón
       «Seleccionar todo» enciende la columna en ola, de arriba abajo,
       mientras un barrido de luz la recorre;
     · cada cambio sin guardar deja un punto ámbar junto al interruptor,
       y la barra «3 cambios · Guardar» sube desde el pie; al guardar, un
       anillo gira, se resuelve en ✓ y los puntos estallan y se van;
     · el rol bloqueado (Dueño) no se mueve: tocarlo lo sacude y explica
       por qué en la leyenda.

     const p = Permisos(document.querySelector('[data-permisos]'), {
       roles, grupos,                     // la matriz (por defecto, las de abajo)
       alGuardar: cambios => fetch(…),    // una promesa; cambios = [{ rol, permiso, valor }]
       reinicio: 0,                       // demo: ms tras guardar para volver al inicio (0 = nunca)
     });
     p.estado();      // { admin: { ver: true, … }, … }
     p.guarda();  p.descarta();  p.reinicia();

   Se personaliza en dos sitios. La matriz: las listas ROLES y GRUPOS de
   abajo (id, nombre, color —ambar, azul, menta o gris—, icono, bloqueado;
   cada permiso dice en `por` qué roles lo tienen al principio). Los
   colores: las variables --pm-* al principio de permisos.css. Teclado:
   flechas para moverse por la cuadrícula, Espacio o Intro para activar,
   Esc descarta, Ctrl/Cmd+S guarda. Solo se anima transform y opacity.
   Sin dependencias.
   ===================================================================== */
(function () {
  'use strict';

  const sinMov = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ── un resorte convertido en curva CSS linear() ──────────────────── */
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
    return { easing: 'linear(' + out.join(', ') + ')', duracion: Math.round(t * 1000) };
  }
  const MUELLE_SW = muelle(520, 27);     // la perilla: viva, con un solo rebote
  const MUELLE_ROD = muelle(300, 24);    // las cifras que ruedan
  const MUELLE_BARRA = muelle(260, 21);  // la barra que sube

  const esperar = ms => new Promise(r => setTimeout(r, ms));

  /* ── los roles y los permisos (lo que se personaliza) ─────────────── */
  const ROLES = [
    { id: 'dueno', nombre: 'Dueño', color: 'ambar', icono: 'corona', bloqueado: true },
    { id: 'admin', nombre: 'Admin', color: 'azul', icono: 'escudo' },
    { id: 'editor', nombre: 'Editor', color: 'menta', icono: 'lapiz' },
    { id: 'lector', nombre: 'Lector', color: 'gris', icono: 'ojo' },
  ];
  const GRUPOS = [
    { nombre: 'Contenido', permisos: [
      { id: 'ver', nombre: 'Ver páginas', desc: 'Leer todo lo publicado', por: ['admin', 'editor', 'lector'] },
      { id: 'editar', nombre: 'Editar', desc: 'Crear y cambiar borradores', por: ['admin', 'editor'] },
      { id: 'publicar', nombre: 'Publicar', desc: 'Pasar un borrador a producción', por: ['admin'] },
      { id: 'borrar', nombre: 'Eliminar', desc: 'Borrar páginas para siempre', por: [] },
    ] },
    { nombre: 'Equipo', permisos: [
      { id: 'invitar', nombre: 'Invitar personas', desc: 'Enviar invitaciones por correo', por: ['admin'] },
      { id: 'roles', nombre: 'Cambiar roles', desc: 'Subir o bajar el rol de alguien', por: ['admin'] },
      { id: 'factura', nombre: 'Ver facturación', desc: 'Consultar planes y recibos', por: [] },
      { id: 'enlaces', nombre: 'Conectar servicios', desc: 'Integraciones y claves de API', por: ['admin'] },
    ] },
  ];

  const ICONOS = {
    corona: '<path d="m4 8.5 4.2 3.8L12 5.5l3.8 6.8L20 8.5 18.4 18H5.6z"/>',
    escudo: '<path d="M12 3.2 5 6v5.2c0 4.2 2.8 7.8 7 9.8 4.2-2 7-5.6 7-9.8V6z"/><path d="m9 12.2 2.2 2.2 3.8-4.4"/>',
    lapiz: '<path d="m4.5 19.5.9-3.9L16.3 4.7a2.1 2.1 0 0 1 3 3L8.4 18.6z"/><path d="m14.6 6.4 3 3"/>',
    ojo: '<path d="M2.8 12S6.1 5.8 12 5.8 21.2 12 21.2 12 17.9 18.2 12 18.2 2.8 12 2.8 12z"/><circle cx="12" cy="12" r="2.9"/>',
    candado: '<rect x="5" y="11" width="14" height="9" rx="2.2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  };
  const svg = (d, cl) => '<svg' + (cl ? ' class="' + cl + '"' : '') + ' viewBox="0 0 24 24" aria-hidden="true">' + d + '</svg>';
  const TIC = '<path d="M5.5 12.6 10 17l8.5-9.4"/>';

  /* ── cifras que ruedan: la vieja sale hacia arriba y la nueva entra ─ */
  function Rodillo(el) {
    let txt = el.textContent.trim();
    const nodo = t => { const s = document.createElement('span'); s.className = 'pm-rod-d'; s.textContent = t; return s; };
    let hijo = nodo(txt);
    el.textContent = '';
    el.appendChild(hijo);
    return {
      fija(t) { t = String(t); txt = t; el.querySelectorAll('.pm-rod-d').forEach(n => n.remove()); hijo = nodo(t); el.appendChild(hijo); },
      pon(t) {
        t = String(t);
        if (t === txt) return;
        const sube = Number(t) > Number(txt), viejo = hijo;
        hijo = nodo(t); el.appendChild(hijo); txt = t;
        if (sinMov()) { viejo.remove(); return; }
        const o = { duration: MUELLE_ROD.duracion, easing: MUELLE_ROD.easing, fill: 'both' };
        const a = viejo.animate([{ transform: 'translateY(0)', opacity: 1 }, { transform: 'translateY(' + (sube ? -100 : 100) + '%)', opacity: 0 }], { duration: 260, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'both' });
        a.onfinish = () => viejo.remove();
        hijo.animate([{ transform: 'translateY(' + (sube ? 100 : -100) + '%)', opacity: 0 }, { transform: 'translateY(0)', opacity: 1 }], o);
        // por si una animación no llegara a terminar, no se acumulan dígitos viejos
        const sobran = el.querySelectorAll('.pm-rod-d');
        if (sobran.length > 3) sobran[0].remove();
      },
    };
  }

  /* =====================================================================
     La matriz
     ===================================================================== */
  function Permisos(raiz, opciones) {
    const o = Object.assign({ roles: ROLES, grupos: GRUPOS, alGuardar: null, reinicio: +raiz.dataset.reinicio || 0 }, opciones);
    const roles = o.roles, perms = o.grupos.flatMap(g => g.permisos);
    const caja = raiz.querySelector('.pm-caja'), tabla = raiz.querySelector('.pm-tabla');
    const bFila = raiz.querySelector('.pm-banda--fila'), bCol = raiz.querySelector('.pm-banda--col');
    const barra = raiz.querySelector('.pm-barra');
    const aviso = raiz.querySelector('[data-aviso]');
    const avisoInicial = aviso.innerHTML;
    raiz.style.setProperty('--pm-muelle', MUELLE_SW.easing);
    raiz.style.setProperty('--pm-muelle-ms', MUELLE_SW.duracion + 'ms');
    raiz.style.setProperty('--pm-muelle-barra', MUELLE_BARRA.easing);
    raiz.style.setProperty('--pm-muelle-barra-ms', MUELLE_BARRA.duracion + 'ms');

    /* el estado: lo que se ve, lo guardado y lo de partida (para reiniciar) */
    const inicial = {}, estado = {}, base = {};
    roles.forEach(r => {
      inicial[r.id] = {}; estado[r.id] = {}; base[r.id] = {};
      perms.forEach(p => { const v = !!r.bloqueado || p.por.indexOf(r.id) > -1; inicial[r.id][p.id] = estado[r.id][p.id] = base[r.id][p.id] = v; });
    });
    const copia = e => JSON.parse(JSON.stringify(e));
    const celda = {}, marcas = {}, cuentas = {}, todos = {};
    let ocupado = false, temporizadores = [], avisoT = 0;
    const pon_t = (f, ms) => { const id = setTimeout(f, ms); temporizadores.push(id); return id; };

    /* ── se pinta la tabla ─────────────────────────────────────────── */
    let h = '<thead><tr><th class="pm-th-perm" scope="col"><span class="pm-sr">Permiso</span></th>';
    roles.forEach(r => {
      h += '<th scope="col" class="pm-th-rol" data-rol="' + r.id + '" data-color="' + r.color + '"><div class="pm-rol">' +
        '<span class="pm-rol-ico">' + svg(ICONOS[r.icono]) + '</span>' +
        '<span class="pm-rol-nombre">' + r.nombre + '</span>' +
        '<span class="pm-marcas" aria-hidden="true">' + perms.map(() => '<i></i>').join('') + '</span>' +
        '<span class="pm-rol-cuenta"><b class="pm-rod" data-cuenta="' + r.id + '">0</b><span>/' + perms.length + '</span></span>' +
        (r.bloqueado
          ? '<span class="pm-fijo">' + svg(ICONOS.candado) + '<span>Siempre todo</span></span>'
          : '<button type="button" class="pm-todo" data-todo="' + r.id + '" aria-label="Seleccionar todos los permisos de ' + r.nombre + '">Seleccionar todo</button>') +
        '</div></th>';
    });
    h += '</tr></thead><tbody>';
    let fi = 0;
    o.grupos.forEach(g => {
      h += '<tr class="pm-grupo"><th scope="rowgroup" colspan="' + (roles.length + 1) + '">' + g.nombre + '</th></tr>';
      g.permisos.forEach(p => {
        h += '<tr class="pm-fila" data-perm="' + p.id + '"><th scope="row" class="pm-th-perm"><span class="pm-perm-nombre">' + p.nombre + '</span><span class="pm-perm-desc">' + p.desc + '</span></th>';
        roles.forEach(r => {
          h += '<td class="pm-celda" data-rol="' + r.id + '" data-color="' + r.color + '"><button type="button" class="pm-sw' + (r.bloqueado ? ' is-fijo' : '') + '" role="switch" aria-checked="' + estado[r.id][p.id] + '"' +
            (r.bloqueado ? ' aria-disabled="true"' : '') + ' data-rol="' + r.id + '" data-perm="' + p.id + '" tabindex="-1" aria-label="' + r.nombre + ': ' + p.nombre + '">' +
            '<span class="pm-pomo">' + svg(r.bloqueado ? ICONOS.candado : TIC) + '</span></button><i class="pm-punto" aria-hidden="true"></i></td>';
        });
        h += '</tr>'; fi++;
      });
    });
    tabla.innerHTML = h + '</tbody>';

    roles.forEach(r => {
      celda[r.id] = {};
      const th = tabla.querySelector('.pm-th-rol[data-rol="' + r.id + '"]');
      marcas[r.id] = Array.from(th.querySelectorAll('.pm-marcas i'));
      cuentas[r.id] = Rodillo(th.querySelector('[data-cuenta]'));
      todos[r.id] = th.querySelector('.pm-todo');
      perms.forEach(p => {
        const td = tabla.querySelector('.pm-celda[data-rol="' + r.id + '"]' + ' .pm-sw[data-perm="' + p.id + '"]').parentElement;
        celda[r.id][p.id] = { td, sw: td.querySelector('.pm-sw') };
      });
    });
    const total = Rodillo(raiz.querySelector('[data-total]'));
    raiz.querySelector('[data-de]').textContent = roles.length * perms.length;
    const rodN = Rodillo(barra.querySelector('[data-n]')), pal = barra.querySelector('[data-pal]');
    // un solo tabindex=0 en la cuadrícula (el último con foco); el resto se alcanza con las flechas
    let activo = celda[roles[1] ? roles[1].id : roles[0].id][perms[0].id].sw;
    activo.tabIndex = 0;

    /* ── lo que cuenta ─────────────────────────────────────────────── */
    const nCambios = () => { let n = 0; roles.forEach(r => perms.forEach(p => { if (estado[r.id][p.id] !== base[r.id][p.id]) n++; })); return n; };
    const nActivos = r => perms.filter(p => estado[r.id][p.id]).length;

    function pinta(modo) {   // cabeceras y total (modo 'fija': sin rodar)
      let suma = 0;
      roles.forEach(r => {
        const n = nActivos(r); suma += n;
        modo === 'fija' ? cuentas[r.id].fija(n) : cuentas[r.id].pon(n);
        perms.forEach((p, i) => marcas[r.id][i].classList.toggle('is-on', estado[r.id][p.id]));
        if (todos[r.id]) {
          todos[r.id].textContent = n === perms.length ? 'Quitar todo' : 'Seleccionar todo';
          todos[r.id].dataset.modo = n === perms.length ? 'quita' : 'pon';
        }
      });
      modo === 'fija' ? total.fija(suma) : total.pon(suma);
    }
    function barraEstado(est) { barra.dataset.estado = est; raiz.dataset.barra = est; }
    function refrescaBarra() {
      const n = nCambios();
      const e = barra.dataset.estado;
      if (e === 'guardando' || e === 'listo') return;
      if (n) { e === 'oculta' ? rodN.fija(n) : rodN.pon(n); pal.textContent = n === 1 ? 'cambio' : 'cambios'; if (e === 'oculta') barraEstado('visible'); }
      else if (e !== 'oculta') barraEstado('oculta');
    }

    /* ── cambiar un interruptor ────────────────────────────────────── */
    function pon(r, p, valor, mudo) {
      const c = celda[r][p];
      if (estado[r][p] === valor) return;
      estado[r][p] = valor;
      c.sw.setAttribute('aria-checked', valor);
      c.td.classList.toggle('is-cambio', !mudo && valor !== base[r][p]);
      if (!sinMov()) {   // un pequeño pulso en la perilla (la transición hace el resto)
        c.sw.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.07)', offset: .35 }, { transform: 'scale(1)' }], { duration: 380, easing: 'ease-out' });
      }
      pinta();
      if (!mudo) refrescaBarra();
    }
    function alterna(r, p) {
      const rol = roles.find(x => x.id === r);
      if (rol.bloqueado) return rechaza(r, p);
      if (ocupado) return;
      pon(r, p, !estado[r][p]);
    }
    function rechaza(r, p) {
      const c = celda[r][p];
      if (!sinMov()) c.sw.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-4px)' }, { transform: 'translateX(4px)' }, { transform: 'translateX(-3px)' }, { transform: 'translateX(2px)' }, { transform: 'translateX(0)' }], { duration: 360, easing: 'ease-out' });
      avisa('El dueño conserva siempre todos los permisos.');
    }
    function avisa(txt) {
      clearTimeout(avisoT);
      aviso.textContent = txt; aviso.classList.add('is-aviso');
      avisoT = setTimeout(() => { aviso.innerHTML = avisoInicial; aviso.classList.remove('is-aviso'); }, 2400);
    }

    /* ── seleccionar la columna: se enciende en ola, de arriba abajo ── */
    function columna(r, valor, opciones) {
      const ops = Object.assign({ paso: 62, mudo: false }, opciones);
      const pendientes = perms.filter(p => estado[r][p.id] !== valor);
      const paso = sinMov() ? 0 : ops.paso;
      pendientes.forEach((p, i) => pon_t(() => pon(r, p.id, valor, ops.mudo), i * paso));
      if (!sinMov()) barrido(r, Math.max(1, pendientes.length) * paso);
      return pendientes.length * paso;
    }
    function barrido(r, ms) {   // una franja de luz del color del rol que baja por la columna
      const td = celda[r][perms[0].id].td, ult = celda[r][perms[perms.length - 1].id].td;
      const el = document.createElement('i');
      el.className = 'pm-barrido'; el.dataset.color = td.dataset.color; el.setAttribute('aria-hidden', 'true');
      el.style.left = td.offsetLeft + 'px'; el.style.width = td.offsetWidth + 'px';
      caja.appendChild(el);
      const y0 = td.parentElement.offsetTop - 60, y1 = ult.parentElement.offsetTop + ult.parentElement.offsetHeight - 70;
      const a = el.animate([{ transform: 'translateY(' + y0 + 'px)', opacity: 0 }, { opacity: 1, offset: .15 }, { opacity: 1, offset: .8 }, { transform: 'translateY(' + y1 + 'px)', opacity: 0 }], { duration: ms + 380, easing: 'cubic-bezier(.4,.1,.3,1)', fill: 'both' });
      a.onfinish = () => el.remove();
    }

    /* ── guardar, descartar y volver al inicio ─────────────────────── */
    function guarda() {
      if (ocupado || !nCambios()) return;
      ocupado = true;
      barraEstado('guardando');
      const cambios = [];
      roles.forEach(r => perms.forEach(p => { if (estado[r.id][p.id] !== base[r.id][p.id]) cambios.push({ rol: r.id, permiso: p.id, valor: estado[r.id][p.id] }); }));
      const pide = o.alGuardar ? Promise.resolve(o.alGuardar(cambios)) : Promise.resolve();
      Promise.all([pide, esperar(900)]).then(() => {
        barraEstado('listo');
        cambios.forEach(c => {   // los puntos estallan y se van
          const td = celda[c.rol][c.permiso].td;
          td.classList.remove('is-cambio'); td.classList.add('is-guardado');
          pon_t(() => td.classList.remove('is-guardado'), 700);
          base[c.rol][c.permiso] = c.valor;
        });
        pon_t(() => { barraEstado('oculta'); ocupado = false; }, 1250);
        if (o.reinicio) pon_t(reinicia, o.reinicio);
      }, err => {
        ocupado = false; barraEstado('visible');
        avisa((err && err.mensaje) || 'No se pudo guardar. Inténtalo de nuevo.');
      });
    }
    function descarta() {
      if (ocupado || !nCambios()) return;
      let i = 0;
      roles.forEach(r => perms.forEach(p => {
        if (estado[r.id][p.id] !== base[r.id][p.id]) { const v = base[r.id][p.id]; pon_t(() => pon(r.id, p.id, v), (sinMov() ? 0 : i * 45)); i++; }
      }));
    }
    function reinicia() {   // todo a su sitio, con la ola al revés
      temporizadores.forEach(clearTimeout); temporizadores = [];
      ocupado = true; barraEstado('oculta');
      let i = 0;
      roles.forEach(r => perms.forEach(p => {
        if (estado[r.id][p.id] !== inicial[r.id][p.id]) { const v = inicial[r.id][p.id]; pon_t(() => pon(r.id, p.id, v, true), (sinMov() ? 0 : i * 40)); i++; }
      }));
      pon_t(() => { roles.forEach(r => perms.forEach(p => { base[r.id][p.id] = inicial[r.id][p.id]; celda[r.id][p.id].td.classList.remove('is-cambio'); })); ocupado = false; refrescaBarra(); }, (sinMov() ? 0 : i * 40) + 60);
    }

    /* ── las bandas que siguen al puntero y al foco ────────────────── */
    function bandas(td) {
      if (!td) { caja.classList.remove('is-bandas'); return; }
      const tr = td.parentElement;
      bFila.style.transform = 'translateY(' + tr.offsetTop + 'px)'; bFila.style.height = tr.offsetHeight + 'px';
      bCol.style.transform = 'translateX(' + td.offsetLeft + 'px)'; bCol.style.width = td.offsetWidth + 'px';
      caja.classList.add('is-bandas');
    }
    caja.addEventListener('pointerover', e => {
      if (e.pointerType === 'touch') return;
      const td = e.target.closest('.pm-celda');
      if (td) bandas(td); else if (e.target.closest('.pm-fila')) bandas(e.target.closest('.pm-fila').querySelector('.pm-celda'));
    });
    caja.addEventListener('pointerleave', () => { if (!caja.contains(document.activeElement) || !document.activeElement.matches(':focus-visible')) bandas(null); });
    caja.addEventListener('focusin', e => {
      const sw = e.target.closest('.pm-sw');
      if (!sw) return;
      activo.tabIndex = -1; activo = sw; sw.tabIndex = 0;
      if (sw.matches(':focus-visible')) bandas(sw.parentElement);
    });
    caja.addEventListener('focusout', e => { if (!caja.contains(e.relatedTarget)) bandas(null); });

    /* ── ratón, dedo y teclado ─────────────────────────────────────── */
    caja.addEventListener('click', e => {
      const sw = e.target.closest('.pm-sw');
      if (sw) { alterna(sw.dataset.rol, sw.dataset.perm); return; }
      const todo = e.target.closest('.pm-todo');
      if (todo && !ocupado) columna(todo.dataset.todo, todo.dataset.modo === 'pon');
    });
    caja.addEventListener('keydown', e => {
      const sw = e.target.closest('.pm-sw');
      if (!sw) return;
      const mueve = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[e.key];
      let ri = roles.findIndex(r => r.id === sw.dataset.rol), pi = perms.findIndex(p => p.id === sw.dataset.perm);
      if (mueve) { ri = Math.max(0, Math.min(roles.length - 1, ri + mueve[0])); pi = Math.max(0, Math.min(perms.length - 1, pi + mueve[1])); }
      else if (e.key === 'Home') ri = 0; else if (e.key === 'End') ri = roles.length - 1;
      else return;
      e.preventDefault();
      celda[roles[ri].id][perms[pi].id].sw.focus();
    });
    barra.querySelector('[data-guardar]').addEventListener('click', guarda);
    barra.querySelector('[data-descartar]').addEventListener('click', descarta);
    raiz.addEventListener('keydown', e => {
      if (e.key === 'Escape' && nCambios() && !ocupado) { e.preventDefault(); descarta(); }
      if ((e.key === 's' || e.key === 'S') && (e.metaKey || e.ctrlKey)) { e.preventDefault(); guarda(); }
    });

    pinta('fija');
    barraEstado('oculta');
    return {
      estado: () => copia(estado), guarda, descarta, reinicia,
      pon: (r, p, v) => { if (celda[r] && celda[r][p]) pon(r, p, !!v); },
      columna: (r, v) => columna(r, v !== false),
    };
  }

  window.Permisos = Permisos;
  document.querySelectorAll('[data-permisos]').forEach(el => { el.permisos = Permisos(el); });
})();
