/* =====================================================================
   Encaje · Moxen
   Un asistente para importar un CSV, contado con cables. Sueltas un
   archivo en la zona (o lo arrastras desde el ejemplo): su primera fila
   sale como fichas de columna, una tras otra, y debajo esperan los campos
   del sistema, que son a la vez la cabecera de la vista previa. Unes cada
   ficha con su campo de tres maneras: arrastrando un cable desde el punto
   de la ficha (con imán: se encaja al acercarte), pulsando la ficha y
   luego el campo, o con «Adivinar», que los empareja por parecido de
   nombre y dibuja una onda de cables con su porcentaje. Cada cable que
   llega encaja con un aro de luz y su columna se rellena de arriba abajo.
   Cuando están los campos obligatorios, una línea de luz revisa las cinco
   filas de la vista previa: las correctas se marcan con ✓ y las celdas que
   no pasan la validación, en ámbar, con su motivo al pasar o enfocar.
   «Importar» hace volar las filas válidas a la tabla de destino y el
   contador rueda.

     const e = Encaje(document.querySelector('[data-encaje]'), {
       campos: CAMPOS,        // [{ id, nombre, requerido, alias: [[texto, peso 0–1]], valida: v => mensaje | null }]
       total: 148,            // filas que ya tiene la tabla de destino (el contador parte de ahí)
       ritmo: 1,              // multiplica todas las duraciones (2 = el doble de lento)
       reinicio: 0,           // demo: ms tras importar para volver al inicio (0 = nunca)
       alImportar: ({ validas, conAviso }) => fetch(…),   // opcional: promesa; validas y conAviso son listas de { campo: valor }
     });
     e.carga({ nombre, columnas, filas });   // cargar datos propios sin pasar por el archivo
     e.adivina();   e.importa();   e.reinicia();   e.fase();

   Los archivos de verdad también funcionan: suelta un .csv (coma, punto y
   coma o tabulador) o elígelo; se lee en el navegador, no se sube a ningún
   sitio. Qué se personaliza: los colores y las tipografías, en las
   variables --ec-* de encaje.css; los campos, sus alias y sus reglas, en
   CAMPOS de aquí abajo; el archivo de ejemplo, en EJEMPLO.
   Teclado: Tab recorre fichas y campos; Intro en una ficha la «arma» y
   Intro en un campo la une; Supr quita la unión del campo; Esc desarma.
   Movimiento reducido: no hay vuelos ni cables que se dibujan; cada paso
   se ve como un cambio de estado. Se anima solo transform, opacity y el
   trazo de los cables; el tiempo sale de requestAnimationFrame y timers
   (nada de Date) y no hay azar: la página y el vídeo coinciden.
   Sin dependencias.
   ===================================================================== */
(function () {
  'use strict';

  /* ── utilidades ───────────────────────────────────────────────────── */
  const mq = matchMedia('(prefers-reduced-motion: reduce)');
  const quieto = () => mq.matches;
  const estrecho = () => matchMedia('(max-width: 900px)').matches;
  const lim = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const sale = t => 1 - Math.pow(1 - t, 3);
  const suave = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  const entra = t => t * t * (3 - 2 * t);
  // un resorte integrado una vez: ease(u) con u de 0 a 1 sobre ms milisegundos (rebota un poco al final)
  function muelle(k, c) {
    const pts = [0];
    let x = 0, v = 0, t = 0;
    while (t < 3) {
      v += (k * (1 - x) - c * v) / 240; x += v / 240; t += 1 / 240;
      pts.push(x);
      if (t > .15 && Math.abs(1 - x) < .001 && Math.abs(v) < .01) break;
    }
    const n = pts.length - 1;
    return { ms: Math.round(t * 1000), ease: u => { if (u >= 1) return 1; const p = u * n, i = Math.floor(p); return lerp(pts[i], pts[i + 1], p - i); } };
  }
  const MUELLES = { cable: muelle(190, 20), vuelo: muelle(150, 18) };
  const norm = s => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  function bigramas(s) { const m = new Map(), t = s.replace(/ /g, '_'); for (let i = 0; i < t.length - 1; i++) { const g = t.slice(i, i + 2); m.set(g, (m.get(g) || 0) + 1); } return m; }
  // el parecido de dos nombres (coeficiente de Dice sobre pares de letras): 1 = iguales
  function dice(a, b) {
    if (a === b) return 1;
    if (a.length < 2 || b.length < 2) return 0;
    const A = bigramas(a), B = bigramas(b);
    let c = 0, na = 0, nb = 0;
    A.forEach((v, k) => { na += v; if (B.has(k)) c += Math.min(v, B.get(k)); });
    B.forEach(v => { nb += v; });
    return 2 * c / (na + nb);
  }

  /* ── los campos del sistema, con sus alias y sus reglas ──────────── */
  const diasMes = (a, m) => [31, (a % 4 === 0 && a % 100 !== 0) || a % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
  function fechaOk(v) {
    let r, a, m, d;
    v = v.trim();
    if ((r = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(v))) { a = +r[1]; m = +r[2]; d = +r[3]; }
    else if ((r = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(v))) { d = +r[1]; m = +r[2]; a = +r[3]; }
    else return 'Fecha no válida';
    return (m >= 1 && m <= 12 && d >= 1 && d <= diasMes(a, m)) ? null : 'Fecha no válida';
  }
  const CAMPOS = [
    { id: 'sku', nombre: 'SKU', requerido: true, alias: [['sku', 1], ['referencia', .96], ['ref', .94], ['codigo', .9]], valida: v => v.trim() ? null : 'Falta el SKU' },
    { id: 'producto', nombre: 'Producto', requerido: true, alias: [['producto', 1], ['nombre producto', .98], ['nombre', .9], ['articulo', .88]], valida: v => v.trim() ? null : 'Falta el nombre' },
    { id: 'categoria', nombre: 'Categoría', alias: [['categoria', 1], ['cat', .91], ['familia', .8], ['tipo', .7]] },
    { id: 'stock', nombre: 'Stock', requerido: true, alias: [['stock', 1], ['existencias', .95], ['unidades', .96], ['cantidad', .9]], valida: v => /^\d+$/.test(v.trim()) ? null : 'Debe ser un número entero' },
    { id: 'alta', nombre: 'Fecha de alta', alias: [['fecha de alta', 1], ['fecha', .92], ['alta', .89], ['creado', .8]], valida: fechaOk },
    { id: 'estado', nombre: 'Estado', alias: [['estado', 1], ['status', .85], ['activo', .83]], valida: v => /^(si|sí|no|activo|inactivo|true|false|1|0)$/i.test(v.trim()) ? null : 'Usa sí o no' },
  ];

  // el archivo de ejemplo: siete columnas (una, «notas», no tiene campo) y veinticuatro filas, tres con aviso
  const EJEMPLO = {
    nombre: 'inventario.csv',
    columnas: ['nombre_producto', 'ref', 'unidades', 'cat', 'activo', 'alta', 'notas'],
    filas: [
      ['Lámpara de mesa', 'LM-1042', '48', 'Hogar', 'sí', '2026-03-14', 'reponer'],
      ['Silla de roble', 'SL-2210', 'doce', 'Muebles', 'sí', '2026-03-14', ''],
      ['Estante de pared', 'ES-0387', '26', 'Muebles', 'sí', '2026-03-19', ''],
      ['Alfombra tejida', 'AL-5521', '7', 'Hogar', 'sí', '31/02/2026', 'revisar'],
      ['Vaso de vidrio', 'VA-0914', '120', 'Cocina', 'no', '2026-04-02', ''],
      ['Jarrón de barro', 'JB-3308', '15', 'Hogar', 'sí', '2026-04-05', ''],
      ['Mesa auxiliar', 'MA-1176', '9', 'Muebles', 'sí', '2026-04-11', ''],
      ['Espejo redondo', 'ER-2045', '14', 'Hogar', 'sí', '2026-04-11', ''],
      ['Cojín de lino', 'CL-7710', '64', 'Textil', 'sí', '2026-04-18', ''],
      ['Manta de lana', 'ML-0623', '31', 'Textil', 'no', '2026-04-22', ''],
      ['Taza de cerámica', 'TC-4402', '210', 'Cocina', 'sí', '2026-05-02', ''],
      ['Plato hondo', 'PH-0158', '180', 'Cocina', 'sí', '2026-05-02', ''],
      ['Cuenco de madera', 'CM-5934', '52', 'Cocina', 'sí', '2026-05-09', ''],
      ['Tabla de cortar', 'TD-2271', '38', 'Cocina', 'sí', '2026-05-09', ''],
      ['Banco de pino', 'BP-8801', '6', 'Muebles', 'no', '2026-05-16', ''],
      ['Perchero de pared', 'PP-3092', '22', 'Muebles', 'sí', '2026-05-21', ''],
      ['Cesta de mimbre', '', '40', 'Hogar', 'sí', '2026-05-21', ''],
      ['Reloj de pared', 'RP-6615', '11', 'Hogar', 'sí', '2026-05-28', ''],
      ['Maceta de barro', 'MB-1429', '75', 'Hogar', 'sí', '2026-06-03', ''],
      ['Cortina de algodón', 'CA-9087', '18', 'Textil', 'sí', '2026-06-03', ''],
      ['Biombo plegable', 'BL-2734', '4', 'Muebles', 'no', '2026-06-10', ''],
      ['Butaca tapizada', 'BT-5560', '8', 'Muebles', 'sí', '2026-06-17', ''],
      ['Cómoda baja', 'CB-0471', '5', 'Muebles', 'sí', '2026-06-24', ''],
      ['Servilletero de lino', 'SV-7348', '90', 'Textil', 'sí', '2026-06-30', ''],
    ],
  };

  // un CSV a columnas y filas (comillas, comas dentro de comillas, y coma, punto y coma o tabulador)
  function parseaCSV(texto) {
    texto = texto.replace(/^﻿/, '');
    const primera = texto.split(/\r?\n/, 1)[0] || '';
    const sep = [',', ';', '\t'].map(s => [s, primera.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
    const filas = [];
    let fila = [], cel = '', q = false;
    for (let i = 0; i < texto.length; i++) {
      const c = texto[i];
      if (q) { if (c === '"') { if (texto[i + 1] === '"') { cel += '"'; i++; } else q = false; } else cel += c; }
      else if (c === '"') q = true;
      else if (c === sep) { fila.push(cel); cel = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && texto[i + 1] === '\n') i++; fila.push(cel); cel = ''; if (fila.some(x => x !== '')) filas.push(fila); fila = []; }
      else cel += c;
    }
    if (cel !== '' || fila.length) { fila.push(cel); if (fila.some(x => x !== '')) filas.push(fila); }
    if (!filas.length || filas[0].length < 1) return null;
    const columnas = filas[0].map(s => s.trim()).slice(0, 12);
    return { columnas, filas: filas.slice(1, 5001).map(f => columnas.map((_, i) => (f[i] || '').trim())) };
  }

  const SVG = 'http://www.w3.org/2000/svg';
  const ICO_OK = '<svg viewBox="0 0 24 24"><path d="M6 12.8 10.2 17 18 8"/></svg>';
  const ICO_AV = '<svg viewBox="0 0 24 24"><path d="M12 6.5v7M12 17.4h.01"/></svg>';
  const ICO_X = '<svg viewBox="0 0 12 12"><path d="M3 3l6 6M9 3 3 9"/></svg>';

  /* ── el componente ────────────────────────────────────────────────── */
  function Encaje(raiz, opciones) {
    const o = Object.assign({ campos: CAMPOS, ritmo: 1, reinicio: 0, total: 148, alImportar: null }, opciones);
    const campos = o.campos;
    const $ = s => raiz.querySelector(s);
    const E = {
      panel: $('[data-panel]'), soltar: $('[data-soltar]'), zona: $('[data-zona]'), entrada: $('[data-entrada]'), ejemplo: $('[data-ejemplo]'), doc: $('[data-doc]'),
      archivo: $('[data-archivo]'), nombre: $('[data-nombre]'), medidas: $('[data-medidas]'), chips: $('[data-chips]'),
      campos: $('[data-campos]'), filas: $('[data-filas]'), cables: $('[data-cables]'), confs: $('[data-confs]'),
      resumen: $('[data-resumen]'), pista: $('[data-pista]'), nOk: $('[data-n-ok]'), nAviso: $('[data-n-aviso]'),
      adivinar: $('[data-accion="adivinar"]'), importar: $('[data-accion="importar"]'), importarTxt: $('[data-importar-txt]'), cambiar: $('[data-accion="cambiar"]'),
      destino: $('[data-destino]'), hueco: $('[data-hueco]'), cifras: $('[data-cifras]'), mas: $('[data-mas]'),
      aviso: $('[data-aviso]'), vuelo: $('[data-vuelo]'), pasos: $('[data-pasos]'),
    };
    const NFILAS = 5;
    let gen = 0, datos = null, revisado = false, importado = false, ocupado = false, armada = null, revTimer = 0, revGen = 0, total = o.total, cacheVal = null;
    const union = new Map();     // id de campo → índice de columna
    const conf = new Map();      // id de campo → porcentaje (solo en las que adivina «Adivinar»)
    const cables = new Map();    // id de campo → { g, sombra, hilo, luz, pill, largo }
    let vivo = null;             // el cable que se está arrastrando

    /* ── tiempo ─────────────────────────────────────────────────────── */
    function anima(ms, f, ease) {
      const mi = gen;
      if (quieto()) return new Promise(res => setTimeout(() => { if (mi !== gen) return res(false); f(ease ? ease(1) : 1, 1); res(true); }, 0));
      ms = Math.max(1, ms * o.ritmo);
      return new Promise(res => {
        let t0 = null;
        const paso = t => {
          if (mi !== gen) return res(false);
          if (t0 === null) t0 = t;
          const u = lim((t - t0) / ms, 0, 1);
          f(ease ? ease(u) : u, u);
          if (u < 1) requestAnimationFrame(paso); else res(true);
        };
        requestAnimationFrame(paso);
      });
    }
    function espera(ms) {
      const mi = gen;
      return new Promise(r => setTimeout(() => r(mi === gen), quieto() ? Math.min(ms, 140) : ms * o.ritmo));
    }

    /* ── el aviso hablado, los pasos y los botones ──────────────────── */
    function di(texto) {
      if (E.aviso.textContent === texto) return;
      E.aviso.textContent = texto;
      if (!quieto() && E.aviso.animate) E.aviso.animate([{ opacity: 0, transform: 'translateY(5px)' }, { opacity: 1, transform: 'none' }], { duration: 380, easing: 'cubic-bezier(.22, 1, .36, 1)' });
    }
    function pasos(n, todos) {
      Array.from(E.pasos.children).forEach((li, i) => { li.dataset.estado = (todos || i + 1 < n) ? 'hecho' : (i + 1 === n ? 'activo' : ''); });
    }
    function fase(f) { raiz.dataset.fase = f; }
    // un solo punto de tabulación por grupo (fichas, campos): Tab salta de grupo en grupo y las flechas recorren dentro
    function ajustaTab() {
      const chips = Array.from(E.chips.children), fs = Array.from(E.campos.querySelectorAll('.ec-campo'));
      const act = c => c.find(x => x.tabIndex === 0) || c[0];
      const a1 = act(chips), a2 = act(fs);
      chips.forEach(x => { x.tabIndex = x === a1 ? 0 : -1; });
      fs.forEach(x => { x.tabIndex = (datos && x === a2) ? 0 : -1; });
    }
    function botones() {
      ajustaTab();
      E.adivinar.setAttribute('aria-disabled', (!datos || ocupado || importado) ? 'true' : 'false');
      const v = revisado ? validaTodo() : null;
      const puede = !!(datos && revisado && !importado && !ocupado && v && v.ok > 0);
      E.importar.setAttribute('aria-disabled', puede ? 'false' : 'true');
      E.importarTxt.textContent = importado ? 'Importado' : (v ? 'Importar ' + v.ok + (v.ok === 1 ? ' fila' : ' filas') : 'Importar');
      E.cambiar.textContent = importado ? 'Importar otro archivo' : 'Cambiar archivo';
      raiz.toggleAttribute('data-ocupado', ocupado);
    }

    /* ── la construcción de los campos y de la vista previa ─────────── */
    E.campos.innerHTML = '<span class="ec-campos-vacio"></span>' + campos.map(c =>
      '<button type="button" class="ec-campo" data-campo="' + c.id + '"><b>' + c.nombre + (c.requerido ? '<i title="obligatorio"></i>' : '') + '</b><span>' + (c.requerido ? 'obligatorio' : 'opcional') + '</span><i class="ec-puerto"></i><i class="ec-campo-x" aria-hidden="true">' + ICO_X + '</i></button>').join('');
    E.filas.innerHTML = '<i class="ec-barrido" data-barrido></i>' + Array.from({ length: NFILAS }, (_, r) =>
      '<div class="ec-fila" data-r="' + r + '"><div class="ec-celda ec-estado" aria-hidden="true"><i class="ec-est ec-est--ok">' + ICO_OK + '</i><i class="ec-est ec-est--aviso">' + ICO_AV + '</i></div>' +
      campos.map(c => '<div class="ec-celda" data-campo="' + c.id + '" data-etq="' + c.nombre + '"><span class="ec-v"></span><i class="ec-sk"></i></div>').join('') + '</div>').join('');
    E.barrido = $('[data-barrido]');
    E.panel.style.setProperty('--ec-m', campos.length);
    E.cables.setAttribute('width', '100%');
    const campoEl = id => E.campos.querySelector('[data-campo="' + id + '"]');
    const celdas = (id) => Array.from(E.filas.querySelectorAll('.ec-celda[data-campo="' + id + '"]'));
    const chipEl = i => E.chips.children[i];

    /* ── cuentas con las uniones ────────────────────────────────────── */
    const campoDeCol = i => { for (const [f, c] of union) if (c === i) return f; return null; };
    const faltan = () => campos.filter(c => c.requerido && !union.has(c.id));
    function avisosFila(r) {
      const av = [];
      campos.forEach(c => {
        if (!union.has(c.id)) return;
        const v = (datos.filas[r] && datos.filas[r][union.get(c.id)]) || '';
        if (!c.requerido && !v.trim()) return;
        const m = c.valida ? c.valida(v) : null;
        if (m) av.push({ f: c.id, msg: m });
      });
      return av;
    }
    function validaTodo() {
      if (cacheVal) return cacheVal;
      let ok = 0, avisos = 0;
      const filasAviso = [];
      for (let r = 0; r < datos.filas.length; r++) { if (avisosFila(r).length) { avisos++; filasAviso.push(r); } else ok++; }
      return (cacheVal = { ok, avisos, filasAviso, total: datos.filas.length });
    }

    /* ── medidas y trazo de los cables ──────────────────────────────── */
    function centro(el, pr) { const r = el.getBoundingClientRect(); return [r.left - pr.left + r.width / 2, r.top - pr.top + r.height / 2]; }
    function geom(i, f, fin) {
      const pr = E.panel.getBoundingClientRect();
      const a = centro(chipEl(i).querySelector('.ec-puerto'), pr);
      const b = fin ? [fin[0] - pr.left, fin[1] - pr.top] : centro(campoEl(f).querySelector('.ec-puerto'), pr);
      let c1, c2;
      if (estrecho()) { const k = Math.max(22, Math.abs(b[0] - a[0]) * .5); c1 = [a[0] + k, a[1]]; c2 = [b[0] - k, b[1]]; }
      else { const k = Math.max(34, Math.abs(b[1] - a[1]) * .55); c1 = [a[0], a[1] + k]; c2 = [b[0], b[1] - k]; }
      const t = .8, m = 1 - t;   // la etiqueta va cerca del campo: donde se cruzan los cables, los puntos medios coinciden
      return { a, b, c1, c2, mid: [m * m * m * a[0] + 3 * m * m * t * c1[0] + 3 * m * t * t * c2[0] + t * t * t * b[0], m * m * m * a[1] + 3 * m * m * t * c1[1] + 3 * m * t * t * c2[1] + t * t * t * b[1]] };
    }
    const dDe = g => 'M' + g.a[0].toFixed(1) + ' ' + g.a[1].toFixed(1) + ' C' + g.c1[0].toFixed(1) + ' ' + g.c1[1].toFixed(1) + ' ' + g.c2[0].toFixed(1) + ' ' + g.c2[1].toFixed(1) + ' ' + g.b[0].toFixed(1) + ' ' + g.b[1].toFixed(1);
    function nuevoCable(clase) {
      const g = document.createElementNS(SVG, 'g');
      g.setAttribute('class', 'ec-cable' + (clase ? ' ' + clase : ''));
      const mk = c => { const p = document.createElementNS(SVG, 'path'); p.setAttribute('class', c); return p; };
      const sombra = mk('ec-c-sombra'), hilo = mk('ec-c-hilo'), luz = mk('ec-c-luz');
      g.append(sombra, hilo, luz);
      E.cables.appendChild(g);
      return { g, sombra, hilo, luz, pill: null, largo: 0, vivo: !!clase };
    }
    // dibuja el cable hasta el progreso p (0 a 1); con p = 1 queda entero
    function trazo(cb, g, p) {
      const d = dDe(g);
      cb.sombra.setAttribute('d', d); cb.hilo.setAttribute('d', d); cb.luz.setAttribute('d', d);
      cb.largo = cb.hilo.getTotalLength ? cb.hilo.getTotalLength() : 200;
      if (cb.vivo) { cb.luz.style.opacity = '0'; return; }   // el cable que se arrastra: punteado, sin trazo animado
      const L = cb.largo;
      [cb.hilo, cb.sombra].forEach(pa => { pa.style.strokeDasharray = L.toFixed(1) + ' ' + (L + 4).toFixed(1); pa.style.strokeDashoffset = (L * (1 - p)).toFixed(1); });
      // la punta luminosa que va delante mientras se dibuja
      const cola = Math.min(46, L * .3);
      cb.luz.style.strokeDasharray = cola.toFixed(1) + ' ' + (L * 3).toFixed(1);
      cb.luz.style.strokeDashoffset = (-(p * L - cola)).toFixed(1);
      cb.luz.style.opacity = (p > 0 && p < .985) ? '1' : '0';
    }
    function pintaConf(f, g) {
      const cb = cables.get(f);
      if (!cb || !cb.pill) return;
      cb.pill.style.transform = 'translate(' + (g.mid[0] - 22).toFixed(1) + 'px,' + (g.mid[1] - 11).toFixed(1) + 'px)';
    }
    // vuelve a trazar todos los cables enteros (al cambiar el tamaño, o cuando algo se movió)
    function redibuja() {
      if (!datos) return;
      cables.forEach((cb, f) => { const g = geom(union.get(f), f); trazo(cb, g, 1); pintaConf(f, g); });
    }

    /* ── los efectos: aro de luz y vaivén ───────────────────────────── */
    function aro(x, y, panel) {
      if (quieto() || !E.confs.animate) return;
      const el = document.createElement('i');
      el.className = 'ec-onda';
      el.style.left = x + 'px'; el.style.top = y + 'px';
      (panel ? E.confs : E.vuelo).appendChild(el);
      el.animate([{ transform: 'scale(.4)', opacity: .9 }, { transform: 'scale(4.2)', opacity: 0 }], { duration: 620, easing: 'cubic-bezier(.2, .8, .3, 1)' }).onfinish = () => el.remove();
    }
    function vaiven(el) {
      if (quieto() || !el.animate) return;
      el.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(4px)', offset: .25 }, { transform: 'translateY(-1.5px)', offset: .6 }, { transform: 'translateY(0)' }], { duration: 480, easing: 'ease-out' });
    }

    /* ───────────────────────── CARGAR EL ARCHIVO ─────────────────────── */
    async function carga(d, ejemploUsado) {
      if (ocupado) return false;
      const mi = ++gen;
      limpiaUniones(true);
      datos = d; revisado = false; importado = false; ocupado = true; cacheVal = null;
      const n = d.columnas.length;
      E.nombre.textContent = d.nombre;
      E.medidas.textContent = d.filas.length + (d.filas.length === 1 ? ' fila' : ' filas') + ' · ' + n + (n === 1 ? ' columna' : ' columnas');
      E.chips.style.setProperty('--ec-n', n);
      E.chips.innerHTML = d.columnas.map((nom, i) =>
        '<button type="button" class="ec-chip" data-i="' + i + '" style="--i:' + i + '" aria-label="Columna ' + nom.replace(/"/g, '') + ', ejemplo ' + ((d.filas[0] && d.filas[0][i]) || 'vacío').replace(/"/g, '') + '"><b>' + esc(nom) + '</b><span>' + esc((d.filas[0] && d.filas[0][i]) || '—') + '</span><i class="ec-puerto"></i></button>').join('');
      const enSoltar = E.soltar.contains(document.activeElement);
      fase('cargado'); pasos(2);
      di('Archivo leído: ' + n + (n === 1 ? ' columna' : ' columnas') + ' y ' + d.filas.length + ' filas. Une cada columna con su campo o pulsa «Adivinar».');
      E.pista.textContent = 'Faltan campos obligatorios por emparejar.';
      botones();
      if (enSoltar && chipEl(0)) chipEl(0).focus({ preventScroll: true });
      if (!(await espera(n * 50 + 520))) return false;
      ocupado = false; botones(); redibuja();
      return true;
    }
    const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

    /* ───────────────────────── UNIR Y DESUNIR ────────────────────────── */
    function marcaUnion(f, i, si) {
      const ch = chipEl(i), ca = campoEl(f);
      if (si) {
        ch.setAttribute('data-union', ''); ca.setAttribute('data-union', '');
        ca.querySelector('span').textContent = '← ' + datos.columnas[i];
        ca.setAttribute('aria-label', campos.find(c => c.id === f).nombre + ', unido a la columna ' + datos.columnas[i] + '. Pulsa Supr para quitar la unión.');
      } else {
        ch.removeAttribute('data-union'); ca.removeAttribute('data-union');
        const c = campos.find(x => x.id === f);
        ca.querySelector('span').textContent = c.requerido ? 'obligatorio' : 'opcional';
        ca.setAttribute('aria-label', c.nombre + (c.requerido ? ', obligatorio' : ', opcional') + ', sin unir. Pulsa Intro para unirlo a la columna elegida.');
      }
    }
    function llenaColumna(f) {
      const i = union.get(f);
      celdas(f).forEach((cel, r) => {
        const v = cel.querySelector('.ec-v');
        cel.removeAttribute('data-lleno');
        if (!datos.filas[r]) return;
        v.textContent = datos.filas[r][i] || '';
        cel.style.setProperty('--r', r);
        void cel.offsetWidth;
        cel.setAttribute('data-lleno', '');
      });
      if (revisado) marcaAvisos();
    }
    function vaciaColumna(f) {
      celdas(f).forEach(cel => { cel.removeAttribute('data-lleno'); cel.removeAttribute('data-aviso'); cel.removeAttribute('tabindex'); cel.removeAttribute('aria-label'); const t = cel.querySelector('.ec-tip'); if (t) t.remove(); cel.querySelector('.ec-v').textContent = ''; });
    }
    function quitaCable(f) {
      const cb = cables.get(f);
      if (!cb) return;
      cables.delete(f);
      const fuera = () => { cb.g.remove(); if (cb.pill) cb.pill.remove(); };
      if (quieto()) return fuera();
      cb.g.style.transition = 'opacity .3s'; cb.g.style.opacity = '0';
      if (cb.pill) cb.pill.removeAttribute('data-on');
      setTimeout(fuera, 320);
    }
    function desune(f, aviso) {
      if (!union.has(f)) return;
      const i = union.get(f);
      union.delete(f); conf.delete(f);
      marcaUnion(f, i, false);
      vaciaColumna(f);
      quitaCable(f);
      invalida();
      if (aviso) di('Unión quitada: «' + datos.columnas[i] + '» vuelve a quedar libre.');
    }
    function limpiaUniones(rapido) {
      Array.from(union.keys()).forEach(f => { cables.get(f) && cables.get(f).g.remove(); cables.get(f) && cables.get(f).pill && cables.get(f).pill.remove(); cables.delete(f); });
      union.clear(); conf.clear();
      campos.forEach(c => { const ca = campoEl(c.id); ca.removeAttribute('data-union'); ca.removeAttribute('data-objetivo'); ca.removeAttribute('data-cerca'); ca.querySelector('span').textContent = c.requerido ? 'obligatorio' : 'opcional'; ca.setAttribute('aria-label', c.nombre + (c.requerido ? ', obligatorio' : ', opcional') + ', sin unir. Pulsa Intro para unirlo a la columna elegida.'); vaciaColumna(c.id); });
      E.filas.querySelectorAll('.ec-fila').forEach((fi, r) => { fi.removeAttribute('data-revisada'); fi.removeAttribute('data-res'); fi.removeAttribute('data-importada'); fi.hidden = false; });
      E.resumen.removeAttribute('data-revisado'); E.resumen.removeAttribute('data-hay-avisos');
      E.barrido.style.opacity = '0';
      armada = null; clearTimeout(revTimer); revGen++;
    }
    // une la columna i con el campo f: el cable se dibuja, encaja y la columna se rellena
    async function une(i, f, extra) {
      if (!datos || importado) return;
      extra = extra || {};
      const antes = campoDeCol(i);
      if (antes && antes !== f) desune(antes);
      if (union.has(f) && union.get(f) !== i) desune(f);
      if (union.get(f) === i) return;
      union.set(f, i);
      if (extra.conf) conf.set(f, extra.conf); else conf.delete(f);
      marcaUnion(f, i, true);
      limpiaArmada();
      const cb = nuevoCable();
      cables.set(f, cb);
      const mi = gen;
      const m = MUELLES.cable;
      // el cable cuelga sobre su sitio mientras llega: una curva con rebote suave
      const ok = await anima(quieto() ? 1 : 520, (e, u) => { const g = geom(i, f); trazo(cb, g, lim(e, 0, 1)); }, sale);
      if (!ok || mi !== gen || cables.get(f) !== cb) return;
      const g = geom(i, f); trazo(cb, g, 1);
      if (extra.conf) {
        const p = document.createElement('span');
        p.className = 'ec-conf'; p.textContent = extra.conf + ' %';
        E.confs.appendChild(p); cb.pill = p; pintaConf(f, g);
        requestAnimationFrame(() => p.setAttribute('data-on', ''));
      }
      aro(g.b[0], g.b[1], true);
      vaiven(campoEl(f));
      llenaColumna(f);
      invalida();
      botones();
      if (!ocupado) di('«' + datos.columnas[i] + '» → ' + campos.find(c => c.id === f).nombre + '.' + (faltan().length ? '' : ' Campos obligatorios listos: revisando la vista previa.'));
    }

    /* ───────────────────────── ADIVINAR ──────────────────────────────── */
    // empareja por parecido de nombre: primero lo más seguro; cada ficha y cada campo, una sola vez
    function propuestas() {
      const libres = datos.columnas.map((_, i) => i).filter(i => campoDeCol(i) === null);
      const cand = [];
      libres.forEach(i => campos.forEach(c => {
        if (union.has(c.id)) return;
        let mejor = 0;
        c.alias.forEach(([a, peso]) => { mejor = Math.max(mejor, dice(norm(datos.columnas[i]), a) * peso); });
        if (mejor >= .6) cand.push({ i, f: c.id, p: mejor });
      }));
      cand.sort((a, b) => b.p - a.p);
      const usadasC = new Set(), usadosF = new Set(), res = [];
      cand.forEach(c => { if (usadasC.has(c.i) || usadosF.has(c.f)) return; usadasC.add(c.i); usadosF.add(c.f); res.push(c); });
      // se dibujan en el orden de las fichas, para que la onda recorra la fila de izquierda a derecha
      return res.sort((a, b) => a.i - b.i);
    }
    async function adivina() {
      if (!datos || ocupado || importado) return;
      const lista = propuestas();
      if (!lista.length) { di('No encontré parecidos: une las columnas a mano, arrastrando un cable.'); return; }
      ocupado = true; botones();
      const mi = gen;
      di('Adivinando por parecido de nombre…');
      lista.forEach((c, k) => setTimeout(() => { if (mi === gen) une(c.i, c.f, { conf: Math.round(c.p * 100) }); }, k * (quieto() ? 40 : 100 * o.ritmo)));
      const ok = await espera(lista.length * 100 + 620);
      if (!ok) return;
      ocupado = false; botones();
      if (!revTimer && !revisado) programaRevision(200);
      const quedan = datos.columnas.length - union.size;
      di(lista.length + (lista.length === 1 ? ' unión adivinada' : ' uniones adivinadas') + (quedan ? ' · ' + quedan + (quedan === 1 ? ' columna se omite' : ' columnas se omiten') + ' (sin campo).' : '.'));
    }

    /* ───────────────────────── REVISAR ───────────────────────────────── */
    // las fichas que no tienen campo se marcan «no se importa» cuando la revisión termina
    function chipsLibres(si) {
      Array.from(E.chips.children).forEach((ch, i) => { if (si && campoDeCol(i) === null) ch.setAttribute('data-omitida', ''); else ch.removeAttribute('data-omitida'); });
    }
    function invalida() {
      cacheVal = null;
      chipsLibres(false);
      if (revisado) {
        revisado = false;
        E.filas.querySelectorAll('.ec-fila').forEach(fi => { fi.removeAttribute('data-revisada'); fi.removeAttribute('data-res'); });
        E.filas.querySelectorAll('.ec-celda[data-aviso]').forEach(c => { c.removeAttribute('data-aviso'); c.removeAttribute('tabindex'); c.removeAttribute('aria-label'); const t = c.querySelector('.ec-tip'); if (t) t.remove(); });
        E.resumen.removeAttribute('data-revisado'); E.resumen.removeAttribute('data-hay-avisos');
        pasos(2);
      }
      clearTimeout(revTimer); revTimer = 0; revGen++;
      const f = faltan();
      E.pista.textContent = f.length ? 'Falta emparejar: ' + f.map(c => c.nombre).join(', ') + '.' : 'Revisando la vista previa…';
      botones();
      if (!f.length && datos) programaRevision(380);
    }
    function programaRevision(ms) {
      clearTimeout(revTimer);
      const mi = gen, rg = revGen;
      revTimer = setTimeout(() => { revTimer = 0; if (mi === gen && rg === revGen) revisa(); }, ms * (quieto() ? .3 : o.ritmo));
    }
    function marcaAvisos(r0) {
      // pone en ámbar las celdas con aviso de las filas ya revisadas (con su motivo)
      E.filas.querySelectorAll('.ec-fila').forEach((fi, r) => {
        if (!fi.hasAttribute('data-revisada') && r !== r0) return;
        const av = datos.filas[r] ? avisosFila(r) : [];
        fi.setAttribute('data-res', av.length ? 'aviso' : 'ok');
        av.forEach(a => {
          const cel = fi.querySelector('.ec-celda[data-campo="' + a.f + '"]');
          if (!cel || cel.hasAttribute('data-aviso')) return;
          cel.setAttribute('data-aviso', ''); cel.setAttribute('tabindex', '0'); cel.setAttribute('aria-label', 'Aviso: ' + a.msg);
          const t = document.createElement('span'); t.className = 'ec-tip'; t.setAttribute('role', 'tooltip'); t.textContent = a.msg; cel.appendChild(t);
        });
      });
    }
    function contar(el, hasta, ms) {
      if (quieto()) { el.textContent = hasta; return Promise.resolve(); }
      return anima(ms, e => { el.textContent = Math.round(hasta * e); }, sale).then(() => { el.textContent = hasta; });
    }
    async function revisa() {
      if (!datos || revisado || faltan().length) return;
      const rg = ++revGen, mi = gen;
      fase('revisando'); pasos(3);
      const n = Math.min(NFILAS, datos.filas.length);
      const filas = Array.from(E.filas.querySelectorAll('.ec-fila'));
      const alto = filas[0] ? filas[0].getBoundingClientRect().height : 38;
      const horizontal = !estrecho();
      let hecho = -1;
      E.barrido.style.opacity = horizontal ? '1' : '0';
      const ok = await anima(n * 100 + 160, (e, u) => {
        if (horizontal) E.barrido.style.transform = 'translateY(' + (e * n * alto).toFixed(1) + 'px)';
        const k = Math.min(n - 1, Math.floor(u * n * 1.02));
        while (hecho < k) { hecho++; filas[hecho].setAttribute('data-revisada', ''); marcaAvisos(hecho); }
      }, suave);
      if (!ok || rg !== revGen || mi !== gen) return;
      E.barrido.style.opacity = '0';
      for (let r = hecho + 1; r < n; r++) { filas[r].setAttribute('data-revisada', ''); marcaAvisos(r); }
      revisado = true; cacheVal = null;
      const v = validaTodo();
      E.nOk.textContent = '0'; E.nAviso.textContent = '0';
      $('[data-t-ok]').textContent = v.ok === 1 ? 'lista' : 'listas'; $('[data-t-aviso]').textContent = v.avisos === 1 ? 'fila con aviso' : 'filas con aviso';
      E.resumen.toggleAttribute('data-hay-avisos', v.avisos > 0);
      E.resumen.setAttribute('data-revisado', '');
      fase('revisado'); pasos(3);
      chipsLibres(true);
      botones();
      di('Revisión lista: ' + v.ok + (v.ok === 1 ? ' fila se puede importar' : ' filas se pueden importar') + (v.avisos ? ' y ' + v.avisos + (v.avisos === 1 ? ' tiene aviso.' : ' tienen aviso.') : '.'));
      contar(E.nOk, v.ok, 520); contar(E.nAviso, v.avisos, 520);
    }

    /* ───────────────────────── IMPORTAR ──────────────────────────────── */
    function pintaContador(n, rueda) {
      const txt = String(n).padStart(3, '0');
      if (E.cifras.children.length !== txt.length) E.cifras.innerHTML = Array.from(txt).map(() => '<span class="ec-cifra"><span class="ec-rodillo">' + Array.from({ length: 10 }, (_, i) => '<b>' + i + '</b>').join('') + '</span></span>').join('');
      Array.from(E.cifras.children).forEach((c, i) => { const r = c.firstElementChild; r.style.setProperty('--retraso', (rueda ? (txt.length - 1 - i) * 90 : 0) + 'ms'); r.style.setProperty('--d', txt[i]); });
      E.cifras.parentNode.setAttribute('aria-label', n + ' productos');
    }
    async function importa() {
      if (!datos || !revisado || importado || ocupado) return;
      const v = validaTodo();
      if (v.ok < 1) return;
      const mi = ++gen;
      ocupado = true; fase('importando'); pasos(4); botones();
      di('Importando ' + v.ok + (v.ok === 1 ? ' fila…' : ' filas…'));
      // las filas válidas de la vista previa se levantan y vuelan a la tabla de destino
      const filas = Array.from(E.filas.querySelectorAll('.ec-fila')).filter(fi => !fi.hidden && fi.getAttribute('data-res') === 'ok');
      const colSku = union.has('sku') ? union.get('sku') : 0, colNom = union.has('producto') ? union.get('producto') : 1;
      const dest = E.hueco.getBoundingClientRect();
      const fantasmas = filas.map((fi, k) => {
        const r = datos.filas[+fi.dataset.r], rect = fi.getBoundingClientRect();
        const el = document.createElement('div');
        el.className = 'ec-fantasma';
        el.innerHTML = esc(r[colSku] || '—') + ' <i>' + esc(r[colNom] || '') + '</i>';
        el.style.opacity = '0';
        E.vuelo.appendChild(el);
        const w = el.getBoundingClientRect().width;
        return { el, fi, w, x0: rect.left + 52, y0: rect.top + rect.height / 2 - 17, x1: dest.left + dest.width / 2 - w / 2 + (k - (filas.length - 1) / 2) * 16, y1: dest.top + dest.height / 2 - 17 };
      });
      if (o.alImportar) {
        const validas = [], conAviso = [];
        datos.filas.forEach((fila, r) => { const obj = {}; campos.forEach(c => { if (union.has(c.id)) obj[c.id] = fila[union.get(c.id)]; }); (v.filasAviso.indexOf(r) < 0 ? validas : conAviso).push(obj); });
        try { await o.alImportar({ validas, conAviso }); } catch (e) { /* el aviso de error lo da quien integra el componente */ }
        if (mi !== gen) return;
      }
      const vuelos = fantasmas.map((f, k) => espera(k * 130).then(ok => {
        if (!ok) return false;
        f.fi.setAttribute('data-importada', '');
        return anima(MUELLES.vuelo.ms * .9, (e, u) => {
          const x = lerp(f.x0, f.x1, entra(u)), y = lerp(f.y0, f.y1, e) - Math.sin(u * Math.PI) * 26;
          f.el.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px) scale(' + lerp(1, .5, entra(u)).toFixed(3) + ')';
          f.el.style.opacity = (lim(u * 8, 0, 1) * (1 - lim((u - .78) / .22, 0, 1))).toFixed(3);
        }, MUELLES.vuelo.ease);
      }));
      await Promise.all(vuelos);
      if (mi !== gen) return;
      fantasmas.forEach(f => f.el.remove());
      // llegaron: el destino se enciende y el contador rueda
      E.mas.textContent = '+' + v.ok;
      E.destino.setAttribute('data-recibe', '');
      aro(dest.left + dest.width / 2, dest.top + dest.height / 2, false);
      total += v.ok;
      pintaContador(total, true);
      importado = true; ocupado = false;
      fase('importado'); pasos(4, true);
      botones();
      di('Listo: ' + v.ok + (v.ok === 1 ? ' producto importado.' : ' productos importados.') + (v.avisos ? ' Las ' + v.avisos + ' filas con aviso se quedaron fuera.' : ''));
      if (o.reinicio > 0) { if (!(await espera(o.reinicio))) return; reinicia(); }
    }

    /* ───────────────────────── REINICIAR ─────────────────────────────── */
    function reinicia() {
      gen++; revGen++; clearTimeout(revTimer);
      const eraCargado = !!datos;
      ocupado = false;
      const hazlo = () => {
        limpiaUniones(true);
        datos = null; revisado = false; importado = false; cacheVal = null;
        E.chips.innerHTML = '';
        cables.forEach(cb => { cb.g.remove(); cb.pill && cb.pill.remove(); }); cables.clear();
        E.cables.innerHTML = ''; E.confs.innerHTML = ''; E.vuelo.innerHTML = '';
        E.destino.removeAttribute('data-recibe');
        total = o.total;
        E.cifras.setAttribute('data-sin', ''); pintaContador(total, false); void E.cifras.offsetWidth; E.cifras.removeAttribute('data-sin');
        E.pista.textContent = 'Suelta un archivo para empezar.';
        E.panel.removeAttribute('data-sale');
        E.ejemplo.removeAttribute('data-arrastrando');
        fase('vacio'); pasos(1);
        di('Suelta un archivo CSV: sus columnas se emparejan con los campos del inventario.');
        botones();
      };
      if (!eraCargado || quieto()) return hazlo();
      E.panel.setAttribute('data-sale', '');
      const mi = gen;
      setTimeout(() => { if (mi === gen) hazlo(); }, 380 * o.ritmo);
    }

    /* ───────────────────────── ARMAR, ARRASTRAR ──────────────────────── */
    function limpiaArmada() {
      if (armada !== null && chipEl(armada)) chipEl(armada).removeAttribute('data-armada');
      armada = null;
      E.campos.querySelectorAll('[data-objetivo]').forEach(c => c.removeAttribute('data-objetivo'));
    }
    function armaChip(i) {
      if (armada === i) { limpiaArmada(); di('Columna suelta. Elige otra, o arrastra su cable.'); return; }
      limpiaArmada();
      armada = i;
      chipEl(i).setAttribute('data-armada', '');
      campos.forEach(c => { if (!union.has(c.id) || union.get(c.id) !== i) campoEl(c.id).setAttribute('data-objetivo', ''); });
      di('Columna «' + datos.columnas[i] + '» en mano: elige su campo.');
    }
    function campoBajo(x, y) {
      let mejor = null, d0 = 1e9;
      campos.forEach(c => {
        const r = campoEl(c.id).getBoundingClientRect(), m = 22;
        if (x < r.left - m || x > r.right + m || y < r.top - m || y > r.bottom + m) return;
        const d = Math.hypot(x - (r.left + r.width / 2), y - (r.top + r.height / 2));
        if (d < d0) { d0 = d; mejor = c.id; }
      });
      return mejor;
    }
    function finCableVivo() {
      if (!vivo) return;
      vivo.cb.g.remove(); vivo = null;
      E.campos.querySelectorAll('[data-cerca]').forEach(c => c.removeAttribute('data-cerca'));
    }
    E.chips.addEventListener('pointerdown', e => {
      const ch = e.target.closest('.ec-chip');
      if (!ch || e.button > 0 || ocupado || importado) return;
      const i = +ch.dataset.i;
      const arr = { i, x0: e.clientX, y0: e.clientY, mov: false };
      const mover = ev => {
        if (!arr.mov && Math.hypot(ev.clientX - arr.x0, ev.clientY - arr.y0) > 6) {
          arr.mov = true;
          limpiaArmada();
          ch.setAttribute('data-agarrada', '');
          vivo = { cb: nuevoCable('ec-cable--vivo'), i, f: null };
          // si la ficha ya estaba unida, el arrastre suelta ese cable para llevarlo a otro campo
          const f0 = campoDeCol(i);
          if (f0) desune(f0);
          campos.forEach(c => { if (!union.has(c.id)) campoEl(c.id).setAttribute('data-objetivo', ''); });
        }
        if (!arr.mov) return;
        const f = campoBajo(ev.clientX, ev.clientY);
        if (f !== vivo.f) {
          if (vivo.f) campoEl(vivo.f).removeAttribute('data-cerca');
          if (f) campoEl(f).setAttribute('data-cerca', '');
          vivo.f = f;
        }
        const fin = f ? (() => { const r = campoEl(f).querySelector('.ec-puerto').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })() : [ev.clientX, ev.clientY];
        trazo(vivo.cb, geom(i, f, fin), 1);
      };
      const soltar = ev => {
        window.removeEventListener('pointermove', mover); window.removeEventListener('pointerup', soltar); window.removeEventListener('pointercancel', soltar);
        ch.removeAttribute('data-agarrada');
        if (arr.mov) {
          const f = vivo && vivo.f;
          finCableVivo();
          E.campos.querySelectorAll('[data-objetivo]').forEach(c => c.removeAttribute('data-objetivo'));
          if (f && ev.type === 'pointerup') une(i, f); else di('El cable volvió a su ficha: suéltalo sobre un campo.');
        } else armaChip(i);
        arr.suelto = true;
      };
      window.addEventListener('pointermove', mover); window.addEventListener('pointerup', soltar); window.addEventListener('pointercancel', soltar);
    });
    // con teclado: Intro o Espacio sobre una ficha la arma (los clics de ratón ya los resolvió pointerdown)
    E.chips.addEventListener('click', e => {
      const ch = e.target.closest('.ec-chip');
      if (ch && e.detail === 0 && !ocupado && !importado) armaChip(+ch.dataset.i);
    });
    E.campos.addEventListener('click', e => {
      const ca = e.target.closest('.ec-campo');
      if (!ca || ocupado || importado || !datos) return;
      const f = ca.dataset.campo;
      if (e.target.closest('.ec-campo-x')) { desune(f, true); return; }
      if (armada !== null) une(armada, f);
      else if (!union.has(f)) di('Primero pulsa una columna del archivo y luego este campo, o arrastra su cable hasta aquí.');
    });
    [E.chips, E.campos].forEach(cont => cont.addEventListener('focusin', e => {
      const it = e.target.closest('.ec-chip, .ec-campo');
      if (!it || !datos) return;
      cont.querySelectorAll('.ec-chip, .ec-campo').forEach(x => { x.tabIndex = x === it ? 0 : -1; });
    }));
    // flechas para moverse entre fichas y entre campos; Supr quita la unión del campo
    function flechas(e, lista) {
      const i = lista.indexOf(document.activeElement);
      if (i < 0) return;
      const d = (e.key === 'ArrowRight' || e.key === 'ArrowDown') ? 1 : (e.key === 'ArrowLeft' || e.key === 'ArrowUp') ? -1 : 0;
      if (!d) return;
      e.preventDefault();
      const s = lista[lim(i + d, 0, lista.length - 1)];
      if (s) s.focus();
    }
    E.chips.addEventListener('keydown', e => flechas(e, Array.from(E.chips.children)));
    E.campos.addEventListener('keydown', e => {
      flechas(e, Array.from(E.campos.querySelectorAll('.ec-campo')));
      const ca = e.target.closest && e.target.closest('.ec-campo');
      if (ca && (e.key === 'Delete' || e.key === 'Backspace') && union.has(ca.dataset.campo) && !ocupado && !importado) { e.preventDefault(); desune(ca.dataset.campo, true); }
    });
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      if (vivo) { finCableVivo(); return; }
      if (armada !== null) { limpiaArmada(); di('Columna suelta.'); }
    });

    /* ── soltar un archivo: del equipo o el de ejemplo ──────────────── */
    async function leeArchivo(file) {
      if (!file || ocupado) return;
      if (file.size > 6e6) { di('El archivo es muy grande para esta vista: prueba con uno de menos de 6 MB.'); return; }
      const texto = await (file.text ? file.text() : new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsText(file); }));
      const d = parseaCSV(texto);
      if (!d || !d.columnas.length) { di('No pude leer columnas en ese archivo. Revisa que sea un CSV con una fila de títulos.'); return; }
      d.nombre = file.name;
      carga(d);
    }
    E.entrada.addEventListener('change', () => { leeArchivo(E.entrada.files[0]); E.entrada.value = ''; });
    ['dragenter', 'dragover'].forEach(t => E.soltar.addEventListener(t, e => { if (datos) return; e.preventDefault(); E.zona.setAttribute('data-sobre', ''); }));
    E.soltar.addEventListener('dragleave', e => { if (!E.soltar.contains(e.relatedTarget)) E.zona.removeAttribute('data-sobre'); });
    E.soltar.addEventListener('drop', e => { e.preventDefault(); E.zona.removeAttribute('data-sobre'); const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f) leeArchivo(f); });
    // el archivo de ejemplo se arrastra con puntero (ratón o dedo) a la zona; un toque o Intro lo carga directamente
    E.ejemplo.addEventListener('pointerdown', e => {
      if (e.button > 0 || datos || ocupado) return;
      e.preventDefault();
      const r = E.doc.getBoundingClientRect();
      const arr = { x0: e.clientX, y0: e.clientY, ox: e.clientX - r.left, oy: e.clientY - r.top, mov: false, g: null, x: r.left, y: r.top };
      const sobreZona = (x, y) => { const z = E.zona.getBoundingClientRect(); return x > z.left - 12 && x < z.right + 12 && y > z.top - 12 && y < z.bottom + 12; };
      const mover = ev => {
        if (!arr.mov && Math.hypot(ev.clientX - arr.x0, ev.clientY - arr.y0) > 5) {
          arr.mov = true;
          arr.g = E.doc.cloneNode(true); arr.g.removeAttribute('data-doc');
          E.vuelo.appendChild(arr.g);
          E.ejemplo.setAttribute('data-arrastrando', '');
        }
        if (!arr.mov) return;
        arr.x = ev.clientX - arr.ox; arr.y = ev.clientY - arr.oy;
        arr.g.style.transform = 'translate(' + arr.x.toFixed(1) + 'px,' + arr.y.toFixed(1) + 'px) rotate(-2deg) scale(1.04)';
        E.zona.toggleAttribute('data-sobre', sobreZona(ev.clientX, ev.clientY));
      };
      const soltar = async ev => {
        window.removeEventListener('pointermove', mover); window.removeEventListener('pointerup', soltar); window.removeEventListener('pointercancel', soltar);
        E.zona.removeAttribute('data-sobre');
        if (!arr.mov) { carga(EJEMPLO); return; }
        const hit = ev.type === 'pointerup' && sobreZona(ev.clientX, ev.clientY);
        const g = arr.g;
        if (hit) {
          // la zona lo «inhala»: el archivo se encoge hacia su centro y desaparece mientras salen las fichas
          const z = E.zona.getBoundingClientRect(), x1 = z.left + z.width / 2 - g.offsetWidth / 2, y1 = z.top + z.height / 2 - g.offsetHeight / 2, x0 = arr.x, y0 = arr.y;
          carga(EJEMPLO);
          await anima(260, (e, u) => { g.style.transform = 'translate(' + lerp(x0, x1, e).toFixed(1) + 'px,' + lerp(y0, y1, e).toFixed(1) + 'px) scale(' + lerp(1.04, .55, e).toFixed(3) + ')'; g.style.opacity = (1 - lim((u - .5) / .5, 0, 1)).toFixed(2); }, suave);
        } else {
          const r0 = E.ejemplo.getBoundingClientRect(), x1 = r0.left + (E.doc.getBoundingClientRect().left - r0.left), y1 = E.doc.getBoundingClientRect().top, x0 = arr.x, y0 = arr.y;
          await anima(300, (e, u) => { g.style.transform = 'translate(' + lerp(x0, x1, e).toFixed(1) + 'px,' + lerp(y0, y1, e).toFixed(1) + 'px) scale(' + lerp(1.04, 1, e).toFixed(3) + ')'; }, MUELLES.vuelo.ease);
          di('El archivo volvió a su sitio: suéltalo dentro de la zona punteada.');
        }
        g.remove();
        E.ejemplo.removeAttribute('data-arrastrando');
      };
      window.addEventListener('pointermove', mover); window.addEventListener('pointerup', soltar); window.addEventListener('pointercancel', soltar);
    });
    E.ejemplo.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && !datos && !ocupado) { e.preventDefault(); carga(EJEMPLO); } });

    /* ── los botones ────────────────────────────────────────────────── */
    E.adivinar.addEventListener('click', () => { if (E.adivinar.getAttribute('aria-disabled') !== 'true') adivina(); });
    E.importar.addEventListener('click', () => { if (E.importar.getAttribute('aria-disabled') !== 'true') importa(); });
    E.cambiar.addEventListener('click', () => reinicia());
    // los cables se miden otra vez cuando cambia el tamaño de la ventana
    if (window.ResizeObserver) new ResizeObserver(() => redibuja()).observe(E.panel); else window.addEventListener('resize', redibuja);
    window.addEventListener('resize', redibuja);

    pintaContador(total, false);
    pasos(1); botones();
    raiz.dataset.listo = '';

    return {
      carga: d => carga(d), adivina, importa, reinicia, fase: () => raiz.dataset.fase,
      une: (col, campo) => une(col, campo),
    };
  }

  window.Encaje = Encaje;
  document.querySelectorAll('[data-encaje]').forEach(r => { r.encaje = Encaje(r, { reinicio: +r.dataset.reinicio || 0 }); });
})();
