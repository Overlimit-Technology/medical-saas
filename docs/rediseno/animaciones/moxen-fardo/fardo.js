/* =====================================================================
   Fardo · Moxen
   Una tabla de pedidos de almacén que se exporta tal como la ve quien la usa. La tabla busca, filtra por estado y almacén, ordena
   por columna, oculta columnas y elige filas; «Exportar» abre un panel que escribe el archivo de verdad (fardo-nucleo.js, que
   también corre en Node) y lo enseña antes de bajarlo:

   · Tres formatos: CSV según la RFC 4180 (con su separador y su BOM, y una nota que explica por qué: «hojas de cálculo en español:
     punto y coma y BOM»), un .xlsx armado a mano (ZIP sin compresión con su CRC-32, cadenas compartidas, cifras como números y
     fechas como fecha de verdad) y JSON. Tres alcances (todo, lo filtrado, lo elegido) con su número de filas, las columnas que se
     marcan y se ordenan arrastrando (o con las flechas, desde el asa) y el formato de la fecha.
   · La vista previa se rehace con cada cambio: el texto del CSV con los separadores en añil, las comillas en bermellón y los saltos
     de línea dentro de una celda marcados con ↵; o la rejilla de la hoja, con el tipo de cada celda por su color y su alineación
     y una barra que dice cómo se guarda la celda sobre la que estás; o el JSON con sus claves.
   · Una comprobación aparte vuelve a leer el archivo recién escrito (el CSV con otro analizador, el XLSX abriendo el ZIP, el JSON
     con JSON.parse) y lo compara celda por celda con la tabla: el sello «ida y vuelta» solo sale si todo coincide.
   · Al exportar, las filas de la vista previa se juntan, se atan con su cuerda y el fardo cae en el andén con su peso real; en ese
     momento empieza la descarga. «Copiar como tabla» deja en el portapapeles HTML y texto a la vez (ClipboardItem; si el navegador
     no lo permite, el evento copy con las mismas dos versiones).

   Montaje (se inicia solo sobre [data-fardo]; el HTML de la demo es la plantilla):
     const f = Fardo(document.querySelector('[data-fardo]'), { filas: 96 });
     f.abre();  f.cierra();  f.exporta();  f.copia();  f.reinicia();  f.estado();
     f.genera({ formato: 'xlsx', alcance: 'filtrado' })   // → { nombre, bytes, … } sin pasar por la pantalla
   Teclado: E abre el panel, Esc lo cierra, R vuelve a empezar; en el panel, Tab recorre y las flechas cambian de opción; en la
   lista de columnas, el asa se mueve con ↑ y ↓. Qué cambia qué: los colores y medidas, al principio de fardo.css (--fa-anil lo que
   se elige y lo que sale bien, --fa-berm la cuerda y lo retenido). Los datos y las columnas, en fardo-nucleo.js (COLUMNAS y datos).
   El tiempo sale de requestAnimationFrame y setTimeout (sin Date); lo que se limpia al terminar una animación va con un
   setTimeout, nunca con `onfinish`. Sin dependencias. No hay nombres de personas ni de empresas: los pedidos son P-2401, P-2402…
   ===================================================================== */
(function () {
  'use strict';
  const N = window.FardoNucleo;
  if (!N) return;

  const mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  const quieto = () => mq.matches;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const lim = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, u) => a + (b - a) * u;
  const plural = (n, uno, otros) => n + ' ' + (n === 1 ? uno : otros);
  const sinTildes = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const ico = (id, cls) => '<svg viewBox="0 0 24 24" aria-hidden="true"' + (cls ? ' class="' + cls + '"' : '') + '><use href="#fa-i-' + id + '"/></svg>';
  const RESORTE = 'cubic-bezier(.34, 1.5, .64, 1)';
  const CURVA = 'cubic-bezier(.22, 1, .36, 1)';
  const easeOut = u => 1 - Math.pow(1 - u, 3);
  const easeInOut = u => (u < .5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
  const easeBack = u => { const c = 2.2; return 1 + (c + 1) * Math.pow(u - 1, 3) + c * Math.pow(u - 1, 2); };
  const ANCHOS = { pedido: 104, mercancia: 200, almacen: 114, estado: 152, unidades: 112, peso: 118, fecha: 136 };     // la nota se queda con lo que sobra
  const TIPO = { texto: 'texto', entero: 'entero', decimal: 'decimal', fecha: 'fecha' };

  const FORMATOS = [
    { id: 'csv', nombre: 'CSV', sub: 'Lo abre cualquier programa', ico: 'csv' },
    { id: 'xlsx', nombre: 'XLSX', sub: 'Cifras y fechas de verdad', ico: 'xlsx' },
    { id: 'json', nombre: 'JSON', sub: 'Una lista de objetos', ico: 'json' }
  ];

  function Fardo(raiz, opciones) {
    const o = opciones || {};
    const TODAS = N.datos(o.filas || 96);
    TODAS.forEach((f, i) => { f._i = i; f._txt = sinTildes([f.pedido, f.mercancia, f.almacen, f.estado, f.nota, N.fechaTxt(f.fecha, 'largo'), f.fecha].join(' ')); });

    const E = {
      q: '', qn: '', estado: -1, almacen: -1, orden: null, sel: new Set(), vis: new Set(N.COLUMNAS.map(c => c.id)),
      abierto: false, ocupado: false, timers: [], raf: 0, filas: {}, ultima: null, copia: null
    };
    const X = { formato: 'csv', alcance: 'todo', cols: [], sep: ';', bom: true, fecha: 'iso', congela: true, anchos: true, sangria: 2, arch: null, ver: null, rows: [], colsAct: [] };

    /* ── referencias ─────────────────────────────────────────────────── */
    const cabeza = $('[data-cabeza]', raiz), cuerpo = $('[data-cuerpo]', raiz), scroll = $('[data-scroll]', raiz), vacio = $('[data-vacio]', raiz);
    const velo = $('[data-velo]', raiz), dialogo = $('[data-dialogo]', raiz), escenaEl = $('[data-escena]', raiz), vivo = $('[data-vivo]', raiz);
    const previa = $('[data-previa]', raiz), previaPie = $('[data-previa-pie]', raiz);
    const btnExporta = $('[data-exporta]', raiz), btnYa = $('[data-exporta-ya]', raiz), btnCopia = $('[data-copia]', raiz);
    const pie = $('[data-pie]', raiz), popCols = $('[data-cols-pop]', raiz), btnCols = $('[data-cols-btn]', raiz);
    const bandeja = $('[data-bandeja]', raiz), anden = $('[data-anden]', raiz);

    const despues = (fn, ms) => { const id = setTimeout(() => { E.timers = E.timers.filter(t => t !== id); fn(); }, ms); E.timers.push(id); return id; };
    const limpiaTimers = () => { E.timers.forEach(clearTimeout); E.timers = []; };
    const anuncia = t => { vivo.textContent = ''; despues(() => { vivo.textContent = t; }, 30); };
    const anima = (el, kf, op) => (quieto() || !el || !el.animate ? null : el.animate(kf, Object.assign({ fill: 'backwards', easing: CURVA }, op)));

    /* ── lo que se ve en la tabla: filtros, orden y columnas ──────────── */
    const colsVisibles = () => N.COLUMNAS.filter(c => E.vis.has(c.id));
    const filtroActivo = () => !!(E.q || E.estado >= 0 || E.almacen >= 0);
    function pasa(f, ignora) {
      if (E.qn && f._txt.indexOf(E.qn) < 0) return false;
      if (ignora !== 'estado' && E.estado >= 0 && f.estado !== N.ESTADOS[E.estado]) return false;
      if (ignora !== 'almacen' && E.almacen >= 0 && f.almacen !== N.ALMACENES[E.almacen]) return false;
      return true;
    }
    function ordenadas(lista) {
      if (!E.orden) return lista;
      const c = N.columna(E.orden.id), d = E.orden.dir;
      return lista.slice().sort((a, b) => {
        let r;
        if (c.tipo === 'texto') r = String(a[c.id]).localeCompare(String(b[c.id]), 'es', { numeric: true, sensitivity: 'base' });
        else if (c.tipo === 'fecha') r = a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0;
        else r = a[c.id] - b[c.id];
        return r * d || a._i - b._i;
      });
    }
    const visibles = () => ordenadas(TODAS.filter(f => pasa(f)));
    const nombreOrden = () => (E.orden ? N.columna(E.orden.id).titulo + (E.orden.dir > 0 ? ' ↑' : ' ↓') : 'el de origen');

    /* ── la tabla ─────────────────────────────────────────────────────── */
    function celda(f, c) {
      const v = f[c.id];
      if (c.id === 'pedido') return '<td class="fa-t-pedido" data-r>' + esc(v) + '</td>';
      if (c.id === 'estado') {
        const k = N.ESTADOS.indexOf(v);
        return '<td><span class="fa-est fa-est-' + k + '"><i>' + (k === 2 ? ico('tilde') : '') + '</i>' + esc(v) + '</span></td>';
      }
      if (c.tipo === 'entero') return '<td class="fa-der">' + N.numEs(v) + '</td>';
      if (c.tipo === 'decimal') return '<td class="fa-der">' + N.numEs(v.toFixed(2)) + '</td>';
      if (c.tipo === 'fecha') return '<td>' + N.fechaTxt(v, 'largo') + '</td>';
      if (c.id === 'nota') {
        if (!v) return '<td class="fa-t-vacio">—</td>';
        const l = v.split('\n');
        return '<td class="fa-t-nota" data-r title="' + esc(v) + '"><div><span class="fa-nt">' + esc(l[0]) + '</span>' + (l.length > 1 ? '<u>↵ +' + (l.length - 1) + '</u>' : '') + '</div></td>';
      }
      return '<td data-r>' + esc(v) + '</td>';
    }
    const fila = (f, cols) => '<tr data-id="' + f.id + '"><td class="fa-c-sel"><label class="fa-casilla"><input type="checkbox" data-sel aria-label="Elegir el pedido ' + f.pedido + '"><i>' + ico('tilde') + '</i></label></td>' + cols.map(c => celda(f, c)).join('') + '</tr>';

    function construye() {
      const cols = colsVisibles();
      $('[data-colgrupo]', raiz).innerHTML = '<col style="width:46px">' + cols.map(c => '<col' + (ANCHOS[c.id] ? ' style="width:' + ANCHOS[c.id] + 'px"' : '') + '>').join('');
      cabeza.innerHTML = '<tr><th class="fa-c-sel" scope="col"><label class="fa-casilla"><input type="checkbox" data-todas aria-label="Elegir todos los pedidos que se ven"><i>' + ico('tilde') + '</i></label></th>' +
        cols.map(c => '<th scope="col" class="' + (c.tipo === 'texto' || c.tipo === 'fecha' ? '' : 'fa-der') + '" data-col="' + c.id + '" aria-sort="none"><button type="button" class="fa-ord" data-ord="' + c.id + '">' + esc(c.titulo) + ico('orden') + '</button></th>').join('') + '</tr>';
      cuerpo.innerHTML = TODAS.map(f => fila(f, cols)).join('');
      // el pie: lo que suman las filas que se ven (y es lo que saldría en el archivo)
      pie.innerHTML = '<tr><td class="fa-c-sel"></td>' + cols.map((c, k) => k === 0 ? '<td class="fa-pie-n" data-tot="n"></td>' : c.id === 'unidades' || c.id === 'peso' ? '<td class="fa-der" data-tot="' + c.id + '"></td>' : '<td></td>').join('') + '</tr>';
      E.filas = {};
      $$('tr', cuerpo).forEach(tr => { E.filas[tr.dataset.id] = tr; });
      TODAS.forEach(f => { if (E.sel.has(f.id)) { E.filas[f.id].classList.add('fa-elegida'); $('[data-sel]', E.filas[f.id]).checked = true; } });
      marcaOrden();
    }
    function marcaOrden() {
      $$('th[data-col]', cabeza).forEach(th => { th.setAttribute('aria-sort', E.orden && E.orden.id === th.dataset.col ? (E.orden.dir > 0 ? 'ascending' : 'descending') : 'none'); });
    }
    function posiciones() {
      const m = new Map();
      TODAS.forEach(f => { const tr = E.filas[f.id]; if (!tr.hidden) m.set(f.id, tr.getBoundingClientRect().top); });
      return m;
    }
    /* aplica filtros y orden; cada fila viaja de su sitio viejo al nuevo (FLIP) y las que aparecen entran escalonadas */
    function aplica(animado) {
      const antes = animado && !quieto() ? posiciones() : null;
      const lista = visibles(), en = new Set(lista.map(f => f.id));
      const frag = document.createDocumentFragment();
      lista.forEach(f => { E.filas[f.id].hidden = false; frag.appendChild(E.filas[f.id]); });
      TODAS.forEach(f => { if (!en.has(f.id)) E.filas[f.id].hidden = true; });
      cuerpo.appendChild(frag);
      vacio.hidden = lista.length > 0;
      if (antes) {
        let k = 0;
        lista.forEach(f => {
          const tr = E.filas[f.id], a = antes.get(f.id), d = tr.getBoundingClientRect().top;
          if (a == null) { if (k < 14) anima(tr, [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 420, delay: k * 24 }); k++; return; }
          if (Math.abs(a - d) > 1) anima(tr, [{ transform: 'translateY(' + (a - d) + 'px)' }, { transform: 'none' }], { duration: 520, easing: RESORTE });
        });
      }
      marcaOrden();
      cuentas(lista);
    }
    /* el texto que se busca se marca en cada celda; sin tildes ni mayúsculas, igual que la búsqueda (cada letra conserva su largo) */
    function resalta(lista) {
      const q = E.qn;
      lista.forEach(f => $$('td[data-r]', E.filas[f.id]).forEach(td => {
        const el = $('.fa-nt', td) || td, t = el.dataset.t || (el.dataset.t = el.textContent);
        if (!q) { if (el.dataset.m) { el.textContent = t; el.dataset.m = ''; } return; }
        const norm = Array.from(t).map(ch => sinTildes(ch)).join(''), partes = [];
        let i = 0, k;
        while ((k = norm.indexOf(q, i)) >= 0) { partes.push(esc(t.slice(i, k)) + '<mark class="fa-marca-b">' + esc(t.slice(k, k + q.length)) + '</mark>'); i = k + q.length; }
        if (!partes.length) { if (el.dataset.m) { el.textContent = t; el.dataset.m = ''; } return; }
        el.innerHTML = partes.join('') + esc(t.slice(i)); el.dataset.m = '1';
      }));
    }
    function cuentas(lista) {
      lista = lista || visibles();
      resalta(lista);
      const uni = lista.reduce((a, f) => a + f.unidades, 0), kg = lista.reduce((a, f) => a + f.peso, 0);
      const tot = { unidades: N.numEs(uni), peso: N.numEs((Math.round(kg * 100) / 100).toFixed(2)) };
      $$('[data-tot]', pie).forEach(td => { td.textContent = td.dataset.tot === 'n' ? 'Σ ' + lista.length + (lista.length === 1 ? ' pedido' : ' pedidos') : tot[td.dataset.tot]; });
      const base = TODAS.filter(f => pasa(f, 'estado'));
      $$('[data-estados] .fa-chip').forEach(b => {
        const k = +b.dataset.k;
        b.querySelector('em').textContent = k < 0 ? base.length : base.filter(f => f.estado === N.ESTADOS[k]).length;
        b.setAttribute('aria-pressed', String(k === E.estado));
      });
      $$('[data-almacenes] button').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.k === E.almacen)));
      colocaSeg();
      $('[data-n-vis]', raiz).textContent = lista.length;
      $('[data-n-tot]', raiz).textContent = TODAS.length;
      $('[data-total]', raiz).textContent = TODAS.length;
      const ns = E.sel.size;
      $('[data-elegidos]', raiz).hidden = ns === 0;
      $('[data-n-sel]', raiz).textContent = ns;
      const todas = $('[data-todas]', raiz);
      if (todas) {
        const n = lista.filter(f => E.sel.has(f.id)).length;
        todas.checked = lista.length > 0 && n === lista.length; todas.indeterminate = n > 0 && n < lista.length;
      }
      $('[data-cols-n]', raiz).textContent = E.vis.size;
    }
    function colocaSeg() {
      const caja = $('[data-almacenes]', raiz), p = $('.fa-seg-p', caja), b = $('button[aria-pressed="true"]', caja);
      if (!p || !b) return;
      p.style.width = b.offsetWidth + 'px'; p.style.transform = 'translateX(' + (b.offsetLeft - 3) + 'px)';
    }
    function construyeFiltros() {
      $('[data-estados]', raiz).innerHTML = [{ k: -1, n: 'Todos' }].concat(N.ESTADOS.map((n, k) => ({ k, n }))).map(e =>
        '<button type="button" class="fa-chip" data-k="' + e.k + '" aria-pressed="false">' + (e.k >= 0 ? '<i class="fa-pt-' + e.k + '" aria-hidden="true"></i>' : '') + e.n + '<em>0</em></button>').join('');
      $('[data-almacenes]', raiz).innerHTML = '<i class="fa-seg-p" aria-hidden="true"></i>' + [{ k: -1, n: 'Todos' }].concat(N.ALMACENES.map((n, k) => ({ k, n }))).map(e =>
        '<button type="button" data-k="' + e.k + '" aria-pressed="false">' + e.n + '</button>').join('');
      popCols.innerHTML = N.COLUMNAS.map(c => '<label><span class="fa-casilla"><input type="checkbox" data-vcol="' + c.id + '"' + (E.vis.has(c.id) ? ' checked' : '') + '><i>' + ico('tilde') + '</i></span>' + esc(c.titulo) + '<small>' + TIPO[c.tipo] + '</small></label>').join('');
    }
    function cambiaVisibles(id, on) {
      if (!on && E.vis.size <= 1) return false;
      if (on) E.vis.add(id); else E.vis.delete(id);
      if (E.orden && !E.vis.has(E.orden.id)) E.orden = null;
      construye(); aplica(false);
      $$('[data-vcol]', popCols).forEach(i => { i.checked = E.vis.has(i.dataset.vcol); i.disabled = E.vis.size === 1 && i.checked; });
      return true;
    }

    /* ── eventos de la tabla ──────────────────────────────────────────── */
    $('[data-busca]', raiz).addEventListener('input', e => { E.q = e.target.value.trim(); E.qn = sinTildes(E.q); aplica(true); });
    $('[data-estados]', raiz).addEventListener('click', e => { const b = e.target.closest('.fa-chip'); if (!b) return; const k = +b.dataset.k; E.estado = E.estado === k ? -1 : k; aplica(true); });
    $('[data-almacenes]', raiz).addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; E.almacen = +b.dataset.k; aplica(true); });
    cabeza.addEventListener('click', e => {
      const b = e.target.closest('[data-ord]'); if (!b) return;
      const id = b.dataset.ord;
      if (!E.orden || E.orden.id !== id) E.orden = { id, dir: 1 }; else if (E.orden.dir > 0) E.orden = { id, dir: -1 }; else E.orden = null;
      aplica(true);
      anuncia(E.orden ? 'Ordenado por ' + N.columna(id).titulo + (E.orden.dir > 0 ? ', de menor a mayor' : ', de mayor a menor') : 'Orden de origen');
    });
    function eligeFila(id, on) {
      if (on) E.sel.add(id); else E.sel.delete(id);
      const tr = E.filas[id]; tr.classList.toggle('fa-elegida', on); $('[data-sel]', tr).checked = on;
    }
    cuerpo.addEventListener('change', e => { const i = e.target.closest('[data-sel]'); if (!i) return; eligeFila(i.closest('tr').dataset.id, i.checked); cuentas(); });
    cuerpo.addEventListener('click', e => {
      const td = e.target.closest('td'); if (!td || e.target.closest('label') || td.classList.contains('fa-c-sel')) return;
      const tr = td.closest('tr'); eligeFila(tr.dataset.id, !E.sel.has(tr.dataset.id)); cuentas();
    });
    cabeza.addEventListener('change', e => {
      if (!e.target.matches('[data-todas]')) return;
      visibles().forEach(f => eligeFila(f.id, e.target.checked)); cuentas();
    });
    $('[data-limpia-sel]', raiz).addEventListener('click', () => { Array.from(E.sel).forEach(id => eligeFila(id, false)); cuentas(); });
    btnCols.addEventListener('click', e => { e.stopPropagation(); const abre = popCols.hidden; popCols.hidden = !abre; btnCols.setAttribute('aria-expanded', String(abre)); });
    popCols.addEventListener('change', e => { const i = e.target.closest('[data-vcol]'); if (i && !cambiaVisibles(i.dataset.vcol, i.checked)) i.checked = true; });
    document.addEventListener('click', e => { if (!popCols.hidden && !e.target.closest('.fa-colmenu')) { popCols.hidden = true; btnCols.setAttribute('aria-expanded', 'false'); } });

    /* ── el panel de exportar ─────────────────────────────────────────── */
    function filasAlcance(a) {
      if (a === 'todo') return ordenadas(TODAS);
      if (a === 'seleccion') return ordenadas(TODAS).filter(f => E.sel.has(f.id));
      return visibles();
    }
    const nSeleccion = () => E.sel.size;

    function abre() {
      if (E.abierto || E.ocupado) return;
      E.abierto = true; E.foco = document.activeElement && document.activeElement !== document.body ? document.activeElement : btnExporta;
      popCols.hidden = true; btnCols.setAttribute('aria-expanded', 'false');
      // las columnas, tal como se ven en la tabla: primero las visibles, en su orden, y después las ocultas apagadas
      X.cols = colsVisibles().map(c => ({ id: c.id, on: true })).concat(N.COLUMNAS.filter(c => !E.vis.has(c.id)).map(c => ({ id: c.id, on: false })));
      X.alcance = nSeleccion() ? 'seleccion' : filtroActivo() ? 'filtrado' : 'todo';
      $$('.fa-barra, .fa-filtros, .fa-caja', raiz).forEach(el => { el.inert = true; });
      velo.hidden = false; velo.classList.remove('fa-cierre');
      construyePanel(); actualiza(true);
      despues(() => { const r = $('input[name="fa-formato"]:checked', dialogo); if (r) r.focus({ preventScroll: true }); }, quieto() ? 0 : 520);
      anuncia('Panel de exportación abierto');
    }
    function cierra(ya) {
      if (!E.abierto || (E.ocupado && !ya)) return;
      const fin = () => {
        velo.hidden = true; velo.classList.remove('fa-cierre'); E.abierto = false;
        $$('.fa-barra, .fa-filtros, .fa-caja', raiz).forEach(el => { el.inert = false; });
        if (E.foco && E.foco.focus && !ya) E.foco.focus({ preventScroll: true });
      };
      if (ya || quieto()) { fin(); return; }
      velo.classList.add('fa-cierre');
      despues(fin, 270);
    }

    function construyePanel() {
      $('[data-formatos]', dialogo).innerHTML = FORMATOS.map(f =>
        '<label class="fa-opc"><input type="radio" name="fa-formato" value="' + f.id + '"' + (X.formato === f.id ? ' checked' : '') + '><span class="fa-opc-ico">' + ico(f.ico) + '</span><span class="fa-opc-t"><b>' + f.nombre + '</b><em>' + f.sub + '</em></span></label>').join('');
      const nTodo = TODAS.length, nFil = visibles().length, nSel = nSeleccion();
      const A = [
        { id: 'todo', t: 'Todo', s: 'Todos los pedidos', n: nTodo },
        { id: 'filtrado', t: 'Lo filtrado', s: filtroActivo() ? 'Lo que se ve ahora' : 'Sin filtros: lo mismo', n: nFil },
        { id: 'seleccion', t: 'Lo elegido', s: nSel ? 'Las filas marcadas' : 'Marca filas en la tabla', n: nSel }
      ];
      $('[data-alcances]', dialogo).innerHTML = A.map(a =>
        '<label class="fa-opc"><input type="radio" name="fa-alcance" value="' + a.id + '"' + (X.alcance === a.id ? ' checked' : '') + (a.id === 'seleccion' && !nSel ? ' disabled' : '') + '><span class="fa-opc-r"></span><span class="fa-opc-t"><b>' + a.t + '</b><em>' + a.s + '</em></span><span class="fa-opc-n">' + a.n + '<small>' + (a.n === 1 ? 'fila' : 'filas') + '</small></span></label>').join('');
      $('[data-fechas]', dialogo).innerHTML = N.FECHAS.map(f =>
        '<label class="fa-opc"><input type="radio" name="fa-fecha" value="' + f.id + '"' + (X.fecha === f.id ? ' checked' : '') + '>' + f.nombre + '</label>').join('');
      listaCols(); construyeOpciones();
    }

    /* la lista de columnas: casilla, asa y tipo; se ordena arrastrando el asa o con ↑ ↓ */
    function listaCols(foco) {
      const ul = $('[data-lista-cols]', dialogo);
      ul.innerHTML = X.cols.map((k, i) => {
        const c = N.columna(k.id);
        return '<li class="fa-ci' + (k.on ? '' : ' fa-apagada') + '" data-id="' + c.id + '">' +
          '<button type="button" class="fa-asa" aria-label="Mover ' + esc(c.titulo) + ': posición ' + (i + 1) + ' de ' + X.cols.length + '. Flechas arriba y abajo">' + ico('asa') + '</button>' +
          '<label class="fa-ci-l"><span class="fa-casilla"><input type="checkbox" data-ccol="' + c.id + '"' + (k.on ? ' checked' : '') + '><i>' + ico('tilde') + '</i></span><span class="fa-ci-n">' + esc(c.titulo) + '</span><span class="fa-ci-t">' + TIPO[c.tipo] + '</span></label></li>';
      }).join('');
      if (foco) { const a = $('[data-id="' + foco + '"] .fa-asa', ul); if (a) a.focus({ preventScroll: true }); }
    }
    function mueve(id, a) {
      const i = X.cols.findIndex(k => k.id === id), j = lim(a, 0, X.cols.length - 1);
      if (i === j) return false;
      const ul = $('[data-lista-cols]', dialogo), antes = {};
      $$('.fa-ci', ul).forEach(li => { antes[li.dataset.id] = li.getBoundingClientRect().top; });
      const k = X.cols.splice(i, 1)[0]; X.cols.splice(j, 0, k);
      listaCols(id);
      $$('.fa-ci', ul).forEach(li => { const d = antes[li.dataset.id] - li.getBoundingClientRect().top; if (Math.abs(d) > 1) anima(li, [{ transform: 'translateY(' + d + 'px)' }, { transform: 'none' }], { duration: 320, easing: RESORTE }); });
      return true;
    }
    const lista = () => $('[data-lista-cols]', dialogo);
    lista().addEventListener('keydown', e => {
      const a = e.target.closest('.fa-asa'); if (!a || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
      e.preventDefault();
      const id = a.closest('.fa-ci').dataset.id, i = X.cols.findIndex(k => k.id === id);
      if (mueve(id, i + (e.key === 'ArrowUp' ? -1 : 1))) { actualiza(); anuncia(N.columna(id).titulo + ': posición ' + (X.cols.findIndex(k => k.id === id) + 1) + ' de ' + X.cols.length); }
    });
    lista().addEventListener('change', e => {
      const i = e.target.closest('[data-ccol]'); if (!i) return;
      const k = X.cols.find(x => x.id === i.dataset.ccol); k.on = i.checked; i.closest('.fa-ci').classList.toggle('fa-apagada', !k.on);
      actualiza();
    });
    /* arrastrar con el puntero: el elemento sigue al dedo y los demás se apartan; al soltar cae en su hueco */
    lista().addEventListener('pointerdown', e => {
      const asa = e.target.closest('.fa-asa'); if (!asa || e.button > 0) return;
      const li = asa.closest('.fa-ci'), ul = lista(), items = $$('.fa-ci', ul), idx = items.indexOf(li), n = items.length;
      const h = items[1] ? items[1].getBoundingClientRect().top - items[0].getBoundingClientRect().top : 39;
      const y0 = e.clientY; let nuevo = idx, dy = 0;
      try { asa.setPointerCapture(e.pointerId); } catch (x) { /* sin captura */ }
      li.classList.add('fa-agarrada');
      items.forEach(x => { if (x !== li) x.style.transition = 'transform .24s ' + CURVA; });
      const mueveP = ev => {
        dy = lim(ev.clientY - y0, -idx * h, (n - 1 - idx) * h);
        li.style.transform = 'translateY(' + dy + 'px)';
        nuevo = lim(Math.round(idx + dy / h), 0, n - 1);
        items.forEach((x, k) => { if (x === li) return; x.style.transform = nuevo > idx && k > idx && k <= nuevo ? 'translateY(' + -h + 'px)' : nuevo < idx && k < idx && k >= nuevo ? 'translateY(' + h + 'px)' : ''; });
      };
      const suelta = () => {
        asa.removeEventListener('pointermove', mueveP); asa.removeEventListener('pointerup', suelta); asa.removeEventListener('pointercancel', suelta);
        const id = li.dataset.id, resto = dy - (nuevo - idx) * h;
        items.forEach(x => { x.style.transition = ''; x.style.transform = ''; });
        li.classList.remove('fa-agarrada');
        const k = X.cols.splice(idx, 1)[0]; X.cols.splice(nuevo, 0, k);
        listaCols();
        const nli = $('[data-id="' + id + '"]', lista());
        if (Math.abs(resto) > 1) anima(nli, [{ transform: 'translateY(' + resto + 'px)' }, { transform: 'none' }], { duration: 260, easing: RESORTE });
        if (nuevo !== idx) { actualiza(); anuncia(N.columna(id).titulo + ': posición ' + (nuevo + 1) + ' de ' + n); }
      };
      asa.addEventListener('pointermove', mueveP); asa.addEventListener('pointerup', suelta); asa.addEventListener('pointercancel', suelta);
      e.preventDefault();
    });

    dialogo.addEventListener('change', e => {
      const t = e.target;
      if (t.name === 'fa-formato') { X.formato = t.value; construyeOpciones(); actualiza(); }
      else if (t.name === 'fa-alcance') { X.alcance = t.value; actualiza(); }
      else if (t.name === 'fa-fecha') { X.fecha = t.value; actualiza(); }
      else if (t.name === 'fa-sep') { X.sep = t.value === 'tab' ? '\t' : t.value; construyeNota(); actualiza(); }
      else if (t.name === 'fa-enc') { X.bom = t.value === 'bom'; construyeNota(); actualiza(); }
      else if (t.name === 'fa-sangria') { X.sangria = +t.value; actualiza(); }
      else if (t.matches('[data-congela]')) { X.congela = t.checked; actualiza(); }
      else if (t.matches('[data-anchos]')) { X.anchos = t.checked; actualiza(); }
    });
    $$('[data-cierra]', dialogo).forEach(b => b.addEventListener('click', () => cierra()));
    velo.addEventListener('pointerdown', e => { if (e.target === velo) cierra(); });
    btnExporta.addEventListener('click', abre);
    btnYa.addEventListener('click', () => exporta());
    btnCopia.addEventListener('click', () => copia());

    /* las opciones de cada formato y la nota que explica la elección */
    function construyeOpciones() {
      const caja = $('[data-opciones]', dialogo);
      const radios = (nombre, lista, actual) => '<div class="fa-ops" role="radiogroup">' + lista.map(x =>
        '<label class="fa-opc"><input type="radio" name="' + nombre + '" value="' + x.v + '"' + (x.v === actual ? ' checked' : '') + '>' + (x.k ? '<kbd>' + x.k + '</kbd>' : '') + x.t + '</label>').join('') + '</div>';
      if (X.formato === 'csv') {
        caja.innerHTML =
          '<div class="fa-fila-o"><span>Separador</span>' + radios('fa-sep', [{ v: ';', k: ';', t: 'Punto y coma' }, { v: ',', k: ',', t: 'Coma' }, { v: 'tab', k: '⇥', t: 'Tabulación' }], X.sep === '\t' ? 'tab' : X.sep) + '</div>' +
          '<div class="fa-fila-o"><span>Codificación</span>' + radios('fa-enc', [{ v: 'bom', t: 'UTF-8 con BOM' }, { v: 'sin', t: 'UTF-8 sin BOM' }], X.bom ? 'bom' : 'sin') + '</div>' +
          '<p class="fa-nota" data-nota></p>';
        construyeNota();
      } else if (X.formato === 'xlsx') {
        caja.innerHTML =
          '<label class="fa-sw"><span class="fa-casilla"><input type="checkbox" data-congela' + (X.congela ? ' checked' : '') + '><i>' + ico('tilde') + '</i></span>Títulos fijos y filtros en la hoja <em>(fila 1)</em></label>' +
          '<label class="fa-sw"><span class="fa-casilla"><input type="checkbox" data-anchos' + (X.anchos ? ' checked' : '') + '><i>' + ico('tilde') + '</i></span>Ajustar el ancho de las columnas <em>(a lo que cabe)</em></label>' +
          '<p class="fa-nota">Es un <b>.xlsx de verdad</b>: un ZIP con su CRC-32 y siete partes XML. Las <b>cifras</b> van como números y las <b>fechas</b> como fecha (un número de serie con formato), así que se puede sumar, ordenar y filtrar sin convertir nada, y la hoja no pide «reparar» el archivo.</p>';
      } else {
        caja.innerHTML =
          '<div class="fa-fila-o"><span>Sangría</span>' + radios('fa-sangria', [{ v: '2', t: 'Dos espacios' }, { v: '0', t: 'Compacto' }], String(X.sangria)) + '</div>' +
          '<p class="fa-nota">Una <b>lista de objetos</b>, uno por fila, con el nombre de cada columna como clave. Las cifras son números, no texto, y el peso lleva su unidad en la clave (<code>peso_kg</code>).</p>';
      }
    }
    function construyeNota() {
      const n = $('[data-nota]', dialogo); if (!n) return;
      const es = X.sep === ';', tab = X.sep === '\t', dec = X.sep === ',' ? '<code>194.75</code>' : '<code>194,75</code>';
      let t, aviso = false;
      if (es && X.bom) t = '<b>Para hojas de cálculo en español.</b> Con punto y coma, la coma queda libre para los decimales, como ' + dec + ', y el BOM (<code>EF BB BF</code>) avisa de que el texto es UTF-8: las tildes y las eñes llegan bien.';
      else if (es) { t = '<b>Sin BOM</b>, algunas hojas de cálculo leen el archivo con una codificación antigua y rompen las tildes (<code>Ã³</code> en lugar de <code>ó</code>). El decimal va con coma, como ' + dec + '.'; aviso = true; }
      else if (tab) { t = '<b>Tabulación:</b> no choca con las comas de los textos. El decimal va con coma, como ' + dec + (X.bom ? ', y el BOM protege las tildes.' : '. Sin BOM, las tildes pueden romperse.'); aviso = !X.bom; }
      else if (!X.bom) { t = '<b>Estándar de la RFC 4180.</b> Lo leen bien los programas y las bases de datos; en una hoja de cálculo en español la coma es el decimal y puede juntar todo en <b>una sola columna</b>. El decimal va con punto, como ' + dec + '.'; aviso = true; }
      else { t = 'Con coma, una hoja de cálculo en español puede juntar todo en <b>una sola columna</b>, aunque las tildes se vean bien. El decimal va con punto, como ' + dec + '.'; aviso = true; }
      n.innerHTML = t; n.classList.toggle('fa-aviso', aviso);
    }

    /* ── lo que se exporta y su comprobación ───────────────────────────── */
    function genera(op) {
      const f = Object.assign({}, { formato: X.formato, alcance: X.alcance, sep: X.sep, bom: X.bom, fecha: X.fecha, congela: X.congela, anchos: X.anchos, sangria: X.sangria }, op);
      const cols = (op && op.cols ? op.cols : X.cols.filter(k => k.on).map(k => k.id)).map(N.columna);
      const rows = filasAlcance(f.alcance);
      const arch = N.genera(f.formato, rows, cols, f);
      const ver = N.verifica(f.formato, rows, cols, f, arch);
      return { nombre: N.nombreArchivo(f.alcance, f.formato), formato: f.formato, bytes: arch.bytes, texto: arch.texto, lineas: arch.lineas, mime: arch.mime, filas: rows, columnas: cols, verificacion: ver, peso: N.peso(arch.bytes.length) };
    }
    function actualiza(inicial) {
      const act = X.cols.filter(k => k.on);
      X.colsAct = act.map(k => N.columna(k.id));
      X.rows = filasAlcance(X.alcance);
      const caja = $('[data-previa-caja]', dialogo);
      if (!X.colsAct.length) {
        X.arch = null; X.ver = null;
        previa.innerHTML = '<p class="fa-vacio">Marca al menos una columna.</p>'; previaPie.innerHTML = '';
        btnYa.disabled = true; btnCopia.disabled = true;
        $('[data-resumen]', dialogo).innerHTML = 'Sin columnas elegidas';
        return;
      }
      btnYa.disabled = false; btnCopia.disabled = false;
      const g = genera();
      X.arch = g; X.ver = g.verificacion;
      $('[data-resumen]', dialogo).innerHTML = '<b>' + plural(X.rows.length, 'fila', 'filas') + '</b> · <b>' + plural(X.colsAct.length, 'columna', 'columnas') + '</b> · orden: ' + esc(nombreOrden()) + (X.alcance === 'seleccion' ? ' · solo lo elegido' : '');
      // formato y alcance que se ven: el icono, el nombre, el peso y el sello
      $('[data-arch-nombre]', dialogo).textContent = g.nombre;
      $('[data-arch-ico]', dialogo).setAttribute('href', '#fa-i-' + (X.formato === 'json' ? 'json' : X.formato === 'xlsx' ? 'xlsx' : 'csv'));
      $('[data-arch-peso]', dialogo).textContent = g.peso;
      const sello = $('[data-sello]', dialogo), st = $('[data-sello-t]', dialogo);
      const antes = sello.dataset.ok;
      sello.classList.toggle('fa-mal', !g.verificacion.ok);
      st.textContent = g.verificacion.ok ? 'ida y vuelta · ' + g.verificacion.celdas + ' celdas idénticas' : 'difiere en ' + g.verificacion.diferencias.length + ' celdas';
      sello.dataset.ok = g.verificacion.ok ? '1' : '0';
      if (!inicial && antes !== '1' && g.verificacion.ok) { sello.classList.remove('fa-nuevo'); void sello.offsetWidth; sello.classList.add('fa-nuevo'); }
      $('[data-exporta-t]', dialogo).textContent = 'Exportar ' + X.formato.toUpperCase() + ' · ' + plural(X.rows.length, 'fila', 'filas');
      // lo que cambia con el formato: la fecha
      const fin = $$('input[name="fa-fecha"]', dialogo);
      fin.forEach(i => { i.disabled = X.formato === 'json'; });
      const fn = $('[data-fecha-nota]', dialogo), fx = N.FECHAS.find(f => f.id === X.fecha);
      fn.innerHTML = X.formato === 'json' ? 'El JSON lleva la fecha siempre en <b>ISO 8601</b> (<code>2026-10-14</code>), para que cualquier programa la entienda.'
        : X.formato === 'xlsx' ? 'En la hoja es una <b>fecha de verdad</b>: el <code>14/10/2026</code> se guarda como <code>46309</code> con formato <code>' + fx.formato + '</code>, y se puede ordenar y restar.'
        : 'En el CSV la fecha va como <b>texto</b> (' + esc(fx.nombre) + '): ' + esc(fx.nota) + '.';
      if (X.formato === 'csv') construyeNota();
      if (X.formato === 'csv') previaCsv(g); else if (X.formato === 'xlsx') previaXlsx(g); else previaJson(g);
      previa.scrollTop = 0;
    }

    /* ── las tres vistas previas ───────────────────────────────────────── */
    function tokensCsv(linea) {
      // el separador va en añil, las comillas en bermellón y un salto dentro de comillas se marca con ↵ y sigue en la línea de abajo
      let h = '', q = false;
      for (let i = 0; i < linea.length; i++) {
        const ch = linea[i];
        if (q) {
          if (ch === '"') { if (linea[i + 1] === '"') { h += '<span class="fa-q">""</span>'; i++; } else { q = false; h += '<span class="fa-q">"</span>'; } }
          else if (ch === '\n') h += '<span class="fa-nl">↵</span>\n';
          else h += esc(ch);
        } else if (ch === '"') { q = true; h += '<span class="fa-q">"</span>'; }
        else if (ch === X.sep) h += '<span class="fa-s">' + (ch === '\t' ? '⇥' : esc(ch)) + '</span>';
        else h += esc(ch);
      }
      return h;
    }
    function previaCsv(g) {
      const L = g.lineas, quedan = L.length - 1 - 10;
      previa.innerHTML = '<div class="fa-csv">' + L.slice(0, 11).map((l, i) =>
        '<div class="fa-reg' + (i === 0 ? ' fa-reg-t' : '') + '"><span class="fa-reg-n">' + (i === 0 ? '' : i) + '</span><code>' + (i === 0 && X.bom ? '<span class="fa-bom" title="Tres bytes al principio: EF BB BF">BOM</span>' : '') + tokensCsv(l) + '</code></div>').join('') +
        (quedan > 0 ? '<div class="fa-mas">… y ' + plural(quedan, 'registro más', 'registros más') + '</div>' : '') + '</div>';
      previaPie.innerHTML = '<span><b>' + plural(L.length - 1, 'registro', 'registros') + '</b> + títulos, cada uno acaba en CRLF</span>';
    }
    function previaXlsx(g) {
      const cols = X.colsAct, rows = X.rows.slice(0, 11), cel = N.celdasHoja(rows, cols, X);
      const th = '<th class="fa-n"></th>' + cols.map((c, j) => '<th>' + N.letra(j) + '</th>').join('');
      const cab = '<tr class="fa-h"><td class="fa-n">1</td>' + cols.map(c => '<td class="' + (c.tipo === 'texto' ? '' : 'fa-d') + '">' + esc(c.titulo) + '</td>').join('') + '</tr>';
      const cuerpoX = cel.map((fila, i) => '<tr><td class="fa-n">' + (i + 2) + '</td>' + fila.map((c, j) => {
        const ref = N.letra(j) + (i + 2), k = c.tipo === 'numero' ? 'fa-tn' : c.tipo === 'fecha' ? 'fa-tf' : 'fa-tt';
        const l = c.texto.split('\n'), txt = esc(l[0]) + (l.length > 1 ? '<u>↵</u>' : '');
        return '<td class="' + k + '" data-ref="' + ref + '" data-tipo="' + c.tipo + '" data-val="' + esc(c.tipo === 'texto' ? c.texto : c.valor) + '" data-j="' + j + '">' + txt + '</td>';
      }).join('') + '</tr>').join('');
      previa.innerHTML = '<div class="fa-formula"><b data-f-ref>A1</b><i data-f-tipo>título</i><code data-f-val></code></div><table class="fa-hoja"><thead><tr>' + th + '</tr></thead><tbody>' + cab + cuerpoX + '</tbody></table>';
      const quedan = X.rows.length - rows.length;
      previaPie.innerHTML = '<span class="fa-leyenda"><i style="background:var(--fa-tinta-2)"></i>texto</span><span class="fa-leyenda"><i style="background:var(--fa-anil)"></i>número</span><span class="fa-leyenda"><i style="background:var(--fa-berm)"></i>fecha</span>' +
        '<span style="margin-left:auto">' + (quedan > 0 ? '… y ' + plural(quedan, 'fila más', 'filas más') : plural(X.rows.length, 'fila', 'filas')) + '</span>';
      const primera = $('td[data-tipo="fecha"]', previa) || $('td[data-ref]', previa);
      if (primera) formula(primera);
    }
    function formula(td) {
      $$('.fa-sobre', previa).forEach(x => x.classList.remove('fa-sobre')); td.classList.add('fa-sobre');
      const t = td.dataset.tipo, v = td.dataset.val, fx = N.FECHAS.find(f => f.id === X.fecha);
      $('[data-f-ref]', previa).textContent = td.dataset.ref;
      $('[data-f-tipo]', previa).textContent = t === 'fecha' ? 'fecha' : t === 'numero' ? 'número' : t === 'vacia' ? 'vacía' : 'texto';
      $('[data-f-val]', previa).textContent = t === 'fecha' ? 'se guarda como ' + N.numEs(v) + ' con formato ' + fx.formato : t === 'numero' ? 'se guarda como ' + v + ' (se puede sumar)' : t === 'vacia' ? 'sin celda en el archivo' : 'cadena compartida: «' + v.split('\n')[0] + '»';
    }
    previa.addEventListener('mouseover', e => { const td = e.target.closest('td[data-ref]'); if (td) formula(td); });
    function previaJson(g) {
      const todo = JSON.parse(g.texto), muestra = todo.slice(0, 3);
      let t = JSON.stringify(muestra, null, X.sangria || 0);
      if (!X.sangria) t = t.replace(/\},\{/g, '},\n{');
      const h = esc(t).replace(/(&quot;[^&]*?&quot;)(:)/g, '<span class="fa-j-k">$1</span>$2').replace(/(: )(-?\d+(?:\.\d+)?)/g, '$1<span class="fa-j-n">$2</span>').replace(/([\[\]{},])(?=\n|$)/g, '<span class="fa-j-p">$1</span>');
      previa.innerHTML = '<pre class="fa-json" style="margin:0">' + h + (todo.length > 3 ? '\n<span class="fa-j-p">… y ' + plural(todo.length - 3, 'objeto más', 'objetos más') + '</span>' : '') + '</pre>';
      previaPie.innerHTML = '<span><b>' + plural(todo.length, 'objeto', 'objetos') + '</b> con ' + plural(X.colsAct.length, 'clave', 'claves') + ' cada uno</span>';
    }

    /* ── exportar: el fardo ───────────────────────────────────────────── */
    function descarga(g) {
      const url = URL.createObjectURL(new Blob([g.bytes], { type: g.mime }));
      const a = document.createElement('a');
      a.href = url; a.download = g.nombre; a.style.display = 'none';
      document.body.appendChild(a); a.click(); a.remove();
      despues(() => URL.revokeObjectURL(url), 5000);
    }
    function exporta() {
      if (E.ocupado || !E.abierto || !X.arch) return;
      const g = genera();                              // se vuelve a escribir en el momento: lo que baja es lo que se ve
      E.ocupado = true; btnYa.disabled = true;
      $('[data-anden-vacio]', dialogo).hidden = false; $('[data-anden-arch]', dialogo).hidden = true; $('[data-anden-arch]', dialogo).classList.remove('fa-listo');
      const llega = () => {
        E.ultima = { nombre: g.nombre, bytes: g.bytes.length, peso: g.peso, formato: g.formato, filas: g.filas.length, columnas: g.columnas.length, verificacion: g.verificacion.ok };
        window.__fardoUltima = E.ultima;
        descarga(g);
        $('[data-anden-vacio]', dialogo).hidden = true;
        const ar = $('[data-anden-arch]', dialogo); ar.hidden = false;
        $('[data-anden-nombre]', dialogo).textContent = g.nombre; $('[data-anden-peso]', dialogo).textContent = g.peso + ' · ' + plural(g.filas.length, 'fila', 'filas');
        anden.classList.add('fa-recibe');
        anuncia('Descargado ' + g.nombre + ', ' + g.peso);
      };
      const listo = () => { $('[data-anden-arch]', dialogo).classList.add('fa-listo'); };
      const fin = () => {
        E.ocupado = false; btnYa.disabled = false; anden.classList.remove('fa-recibe');
        despues(() => { cierra(); despues(() => muestraBandeja(g), quieto() ? 0 : 280); }, quieto() ? 700 : 520);
      };
      if (quieto()) { llega(); listo(); fin(); return; }
      escena(g, llega, listo, fin);
    }
    function muestraBandeja(g) {
      $('[data-b-nombre]', raiz).textContent = g.nombre; $('[data-b-peso]', raiz).textContent = g.peso + ' · ' + plural(g.filas.length, 'fila', 'filas');
      bandeja.classList.remove('fa-sale'); bandeja.hidden = false;
      despues(() => { bandeja.classList.add('fa-sale'); despues(() => { bandeja.hidden = true; bandeja.classList.remove('fa-sale'); }, 380); }, 3000);
    }

    /* la escena: las filas de la vista previa se juntan en un fardo, tres tiras de cuerda lo atan, se levanta y cae en el andén.
       Todo sale de una sola línea de tiempo (t, en segundos) que se dibuja en cada cuadro: no depende de eventos de animación. */
    const T = { reune: .46, cuerda0: .36, nudo: .86, aprieta: 1.02, alza: 1.2, cae0: 1.3, cae1: 1.72, fin: 2.45 };
    function escena(g, llega, listo, fin) {
      cancelAnimationFrame(E.raf);
      const rd = dialogo.getBoundingClientRect(), rel = el => { const r = el.getBoundingClientRect(); return { x: r.left - rd.left, y: r.top - rd.top, w: r.width, h: r.height }; };
      const P = rel(previa), A = rel(anden);
      const n = lim(g.filas.length + 1, 4, 11), BW = 216, BH = 150;
      const cx = P.x + P.w / 2, cy = P.y + P.h / 2 - 6, fx = cx - BW / 2, fy = cy - BH / 2;
      const th = BH / n, h0 = Math.min(24, (P.h - 24) / n), w0 = P.w - 22;
      escenaEl.innerHTML = '';
      const tiras = [];
      for (let i = 0; i < n; i++) {
        const t = document.createElement('i'); t.className = 'fa-tira';
        t.style.cssText = 'width:' + BW + 'px;height:' + th + 'px;left:' + fx + 'px;top:' + (fy + i * th) + 'px';
        escenaEl.appendChild(t);
        tiras.push({ el: t, dx: (P.x + 11) - fx, dy: (P.y + 12 + i * h0) - (fy + i * th), sx: w0 / BW, sy: (h0 * .78) / th });
      }
      const gr = document.createElement('div'); gr.className = 'fa-fardo';
      gr.style.cssText = 'position:absolute;left:' + fx + 'px;top:' + fy + 'px;width:' + BW + 'px;height:' + BH + 'px;transform-origin:50% 100%;will-change:transform';
      gr.innerHTML = '<div class="fa-bulto" style="width:' + BW + 'px;height:' + BH + 'px"><div class="fa-bulto-e"><b>' + g.formato.toUpperCase() + '</b><small>' + plural(g.filas.length, 'fila', 'filas') + '</small></div></div>' +
        '<svg class="fa-cuerda" width="' + BW + '" height="' + BH + '" viewBox="0 0 ' + BW + ' ' + BH + '" style="opacity:1">' +
        '<path class="fa-cu-b" d="M62 -5C58 38 68 104 64 156" data-c/><path class="fa-cu-b" d="M152 -5C156 52 148 106 152 156" data-c/><path class="fa-cu-b" d="M-5 80C48 75 158 85 221 78" data-c/>' +
        '<path class="fa-cu-f" d="M62 -5C58 38 68 104 64 156" data-c/><path class="fa-cu-f" d="M152 -5C156 52 148 106 152 156" data-c/><path class="fa-cu-f" d="M-5 80C48 75 158 85 221 78" data-c/>' +
        '<g class="fa-nudo-g"><path class="fa-cu-b" d="M64 80c-12 8-22 18-26 34M64 80c8 12 18 20 22 36" data-nc/><circle class="fa-nudo" cx="64" cy="80" r="9"/></g></svg>';
      escenaEl.appendChild(gr);
      const bulto = $('.fa-bulto', gr), nudo = $('.fa-nudo-g', gr);
      const trazos = $$('path[data-c]', gr).map(p => { const L = p.getTotalLength(); p.style.strokeDasharray = L; p.style.strokeDashoffset = L; return { el: p, L }; });
      const colas = $$('path[data-nc]', gr); colas.forEach(c => { c.style.opacity = 0; });
      const polvo = [];
      for (let i = 0; i < 7; i++) { const d = document.createElement('i'); d.className = 'fa-polvo'; escenaEl.appendChild(d); polvo.push(d); }
      // adónde cae: el costado del andén, donde se ve la miniatura del fardo
      const tx = A.x + 14 + 20, ty = A.y + A.h / 2 + 15, ex = tx - cx, ey = ty - (cy + BH / 2), sF = 40 / BW;
      previa.style.transition = 'none'; previa.style.opacity = 1;
      const dib = t => {
        // las filas se juntan
        tiras.forEach((r, i) => {
          const p = easeInOut(lim((t - i * .018) / T.reune, 0, 1));
          r.el.style.transform = 'translate(' + (r.dx * (1 - p)) + 'px,' + (r.dy * (1 - p)) + 'px) scale(' + lerp(r.sx, 1, p) + ',' + lerp(r.sy, 1, p) + ')';
          r.el.style.opacity = t < .2 ? lim((t - i * .018) / .06, 0, 1) : 1;
        });
        previa.style.opacity = lerp(1, .16, lim(t / .3, 0, 1));
        const ub = lim((t - .4) / .12, 0, 1);
        bulto.style.opacity = ub; tiras.forEach(r => { if (ub >= 1) r.el.style.opacity = 0; });
        // la cuerda: dos bandas verticales y una horizontal, y el nudo
        const u = [lim((t - T.cuerda0) / .2, 0, 1), lim((t - T.cuerda0 - .12) / .2, 0, 1), lim((t - T.cuerda0 - .24) / .24, 0, 1)];
        trazos.forEach((z, k) => { z.el.style.strokeDashoffset = z.L * (1 - easeOut(u[k % 3])); });
        const un = lim((t - T.nudo) / .26, 0, 1);
        nudo.style.opacity = un ? 1 : 0; nudo.style.transformOrigin = '64px 80px'; nudo.style.transform = 'scale(' + (un ? easeBack(un) : 0) + ')';
        colas.forEach(c => { c.style.opacity = un ? 1 : 0; });
        // el fardo: se aprieta, se levanta con un impulso y cae al andén
        let x = 0, y = 0, sx = 1, sy = 1, rot = 0;
        if (t >= T.aprieta && t < T.alza) { const s = Math.sin((t - T.aprieta) * 30) * Math.exp(-(t - T.aprieta) * 11) * .06; sy = 1 - s; sx = 1 + s * .7; }
        if (t >= T.alza && t < T.cae0) { const w = easeOut((t - T.alza) / (T.cae0 - T.alza)); y = -14 * w; rot = -3 * w; }
        if (t >= T.cae0) {
          const w = lim((t - T.cae0) / (T.cae1 - T.cae0), 0, 1), g2 = w * w;
          x = lerp(0, ex, easeInOut(w)); y = lerp(-14, ey, g2); rot = lerp(-3, 1.5, w);
          const s = lerp(1, sF, Math.pow(w, 1.35)); sx = s; sy = s;
          if (t > T.cae1) { const q = (t - T.cae1) / .2; const sq = Math.sin(lim(q, 0, 1) * Math.PI) * .22; sx = sF * (1 + sq); sy = sF * (1 - sq * 1.1); }
        }
        gr.style.transform = 'translate(' + x + 'px,' + y + 'px) rotate(' + rot + 'deg) scale(' + sx + ',' + sy + ')';
        const gone = t > T.cae1 + .14; gr.style.opacity = gone ? 0 : 1;
        // el polvo al caer
        polvo.forEach((d, i) => {
          const q = lim((t - T.cae1) / .5, 0, 1);
          if (q <= 0 || q >= 1) { d.style.opacity = 0; return; }
          const a = (i / (polvo.length - 1)) * Math.PI, dir = i % 2 ? 1 : -1, rr = 16 + 22 * easeOut(q) + (i % 3) * 7;
          d.style.transform = 'translate(' + (tx + Math.cos(a) * rr * dir * .9 - 4) + 'px,' + (ty - 6 - Math.sin(a) * rr * .5 * (1 - q * .4)) + 'px) scale(' + (1 - q * .7) + ')';
          d.style.opacity = (1 - q) * .8;
        });
      };
      let t0 = null, aterrizo = false, listo1 = false;
      const paso = ts => {
        if (t0 == null) t0 = ts;
        const t = (ts - t0) / 1000;
        dib(t);
        if (!aterrizo && t >= T.cae1) { aterrizo = true; llega(); }
        if (!listo1 && t >= T.cae1 + .22) { listo1 = true; listo(); }
        if (t < T.fin) { E.raf = requestAnimationFrame(paso); return; }
        escenaEl.innerHTML = ''; previa.style.opacity = ''; previa.style.transition = '';
        fin();
      };
      E.raf = requestAnimationFrame(paso);
    }

    /* ── copiar como tabla: HTML y texto a la vez ──────────────────────── */
    async function copia() {
      if (!X.arch) return;
      const cols = X.colsAct, rows = X.rows, op = { fecha: X.fecha };
      const html = N.tablaHtml(rows, cols, op), txt = N.tablaTexto(rows, cols, op);
      let modo = '';
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([txt], { type: 'text/plain' }) })]);
        modo = 'ClipboardItem';
      } catch (e) {
        // respaldo: el evento copy con las mismas dos versiones, que no pide permisos
        const alCopiar = ev => { ev.clipboardData.setData('text/html', html); ev.clipboardData.setData('text/plain', txt); ev.preventDefault(); };
        document.addEventListener('copy', alCopiar, { once: true });
        let ok = false; try { ok = document.execCommand('copy'); } catch (x) { ok = false; }
        document.removeEventListener('copy', alCopiar);
        modo = ok ? 'evento copy' : '';
      }
      E.copia = { html, texto: txt, modo, filas: rows.length, columnas: cols.length };
      const t = $('[data-copia-t]', dialogo);
      if (!modo) { t.textContent = 'No se pudo copiar'; despues(() => { t.textContent = 'Copiar como tabla'; }, 2200); return; }
      btnCopia.classList.add('fa-copia-ok'); t.textContent = '✓ Copiado: ' + plural(rows.length, 'fila', 'filas');
      anuncia('Tabla copiada como HTML y como texto: ' + plural(rows.length, 'fila', 'filas'));
      despues(() => { btnCopia.classList.remove('fa-copia-ok'); t.textContent = 'Copiar como tabla'; }, 2200);
    }

    /* ── volver a empezar ──────────────────────────────────────────────── */
    function reinicia() {
      cancelAnimationFrame(E.raf); limpiaTimers();
      if (document.activeElement && document.activeElement !== document.body && document.activeElement.blur) document.activeElement.blur();
      E.ocupado = false; escenaEl.innerHTML = ''; previa.style.opacity = ''; previa.style.transition = '';
      if (E.abierto) { velo.hidden = true; E.abierto = false; $$('.fa-barra, .fa-filtros, .fa-caja', raiz).forEach(el => { el.inert = false; }); }
      bandeja.hidden = true; popCols.hidden = true; btnCols.setAttribute('aria-expanded', 'false');
      E.q = ''; E.qn = ''; E.estado = -1; E.almacen = -1; E.orden = null; E.sel = new Set(); E.vis = new Set(N.COLUMNAS.map(c => c.id));
      X.formato = 'csv'; X.sep = ';'; X.bom = true; X.fecha = 'iso'; X.congela = true; X.anchos = true; X.sangria = 2;
      $('[data-busca]', raiz).value = '';
      $$('[data-vcol]', popCols).forEach(i => { i.checked = true; i.disabled = false; });
      btnYa.disabled = false; anden.classList.remove('fa-recibe');
      $('[data-anden-vacio]', dialogo).hidden = false; $('[data-anden-arch]', dialogo).hidden = true;
      construye(); aplica(false); scroll.scrollTop = 0; entrada();
    }
    function entrada() {
      if (quieto()) return;
      $$('tbody tr:not([hidden])', raiz).slice(0, 16).forEach((tr, k) => anima(tr, [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { duration: 480, delay: 60 + k * 26 }));
    }

    /* ── teclado ───────────────────────────────────────────────────────── */
    document.addEventListener('keydown', e => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const escribiendo = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target.tagName || '')) && e.target.type !== 'checkbox' && e.target.type !== 'radio';
      if (e.key === 'Escape') {
        if (!popCols.hidden) { popCols.hidden = true; btnCols.setAttribute('aria-expanded', 'false'); btnCols.focus(); return; }
        if (E.abierto) { e.preventDefault(); cierra(); }
        return;
      }
      if (E.abierto && e.key === 'Tab') {
        const f = $$('input:not(:disabled), button:not(:disabled)', dialogo).filter(x => x.offsetParent !== null && !x.closest('[hidden]'));
        if (!f.length) return;
        const a = f[0], z = f[f.length - 1];
        if (e.shiftKey && (document.activeElement === a || !dialogo.contains(document.activeElement))) { e.preventDefault(); z.focus(); }
        else if (!e.shiftKey && (document.activeElement === z || !dialogo.contains(document.activeElement))) { e.preventDefault(); a.focus(); }
        return;
      }
      if (escribiendo) return;
      if ((e.key === 'e' || e.key === 'E') && !E.abierto) { e.preventDefault(); abre(); }
      else if (e.key === 'r' || e.key === 'R') { e.preventDefault(); reinicia(); }
    });
    window.addEventListener('resize', colocaSeg);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(colocaSeg);

    /* ── arranque ──────────────────────────────────────────────────────── */
    construyeFiltros(); construye(); aplica(false); entrada();
    construyeOpciones();

    return {
      abre, cierra: () => cierra(), exporta, copia, reinicia, genera,
      estado: () => ({
        filas: visibles().length, total: TODAS.length, seleccion: E.sel.size, orden: E.orden, columnas: colsVisibles().map(c => c.id), abierto: E.abierto,
        formato: X.formato, alcance: X.alcance, panel: { columnas: X.cols.filter(k => k.on).map(k => k.id), verificacion: X.ver, archivo: X.arch && { nombre: X.arch.nombre, bytes: X.arch.bytes.length, peso: X.arch.peso } },
        ultima: E.ultima, copia: E.copia
      })
    };
  }

  window.Fardo = Fardo;
  const raiz = document.querySelector('[data-fardo]');
  if (raiz) window.fardo = Fardo(raiz);
})();
