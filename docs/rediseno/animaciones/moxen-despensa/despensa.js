/* =====================================================================
   Despensa · Moxen
   Un inventario que avisa antes de que algo se acabe: cada producto muestra cuántos días le quedan, dónde está su
   punto de pedido y cuánto pedir, y la lista se ordena sola por urgencia. Sirve para una cocina, una tienda, un taller
   o cualquier cosa que se gasta y se repone con un plazo. No maneja dinero: solo cantidades y días.

   Las cuentas (las que pide el oficio, sin vueltas):
     · cobertura        = stock ÷ consumo diario promedio                       (cuántos días alcanza)
     · punto de pedido  = consumo diario × plazo de reposición + stock de seguridad
     · estado           = quiebre si la cobertura es menor que el plazo (se agota antes de que llegue un pedido hecho hoy);
                          pedir si el stock ya está en el punto de pedido o por debajo; al día en cualquier otro caso.
                          Con un pedido en camino: sigue en quiebre si se agota antes de que llegue; si no, queda «en camino».
     · urgencia         = primero los quiebres, luego los que ya tocan pedir, luego los pedidos en camino y por último los
                          que están al día; dentro de cada grupo, el que menos margen tiene, que es (stock − punto de pedido)
                          ÷ consumo, los días que faltan para llegar al punto de pedido. Bajar el stock de un producto nunca
                          lo baja de lugar en la lista.
     · pedir            = lo que falta para llegar al nivel objetivo (consumo × días de cobertura objetivo), y siempre al
                          menos una semana de consumo por encima del punto de pedido.

   · Arrastrar la barra de un producto (o usar ← → con ella en foco) cambia su stock: la cobertura, el color, el aviso
     y su lugar en la lista se rehacen al instante, y la fila sube o baja deslizándose.
   · «Pedir» deja el pedido en camino (un ✓) y llega pasados los días del plazo; «+1 día» y «+7 días» gastan el consumo de
     cada producto y hacen llegar los pedidos; el círculo de flecha vuelve al inicio.
   · El control de cobertura objetivo cambia cuánto se sugiere pedir. «Cargar tu CSV» (o soltarlo sobre la tarjeta) usa tus
     productos; la demo parte de datos/inventario.csv.

   Montaje (se inicia solo sobre [data-despensa]; el HTML de la demo es la plantilla):
     <main data-despensa data-csv="datos/inventario.csv"> … </main>
     const d = Despensa(document.querySelector('[data-despensa]'), {
       csv: 'datos/inventario.csv',  // con lo que arranca (si no se puede leer, usa la copia incluida abajo)
       objetivo: 30,                 // días de cobertura que se buscan al pedir
       alCambiar: ({ productos, quiebres }) => {},
     });
     d.stock('cafe', 5);  d.pide('cafe');  d.avanza(7);  d.restablece();

   Formato del CSV: producto, unidad, stock, consumo_diario, plazo_dias, seguridad (la primera fila puede ser el
   encabezado y las columnas pueden ir en otro orden si lo traen). Qué cambia qué: los colores son variables al principio de
   despensa.css (rojo = quiebre, mostaza = pedir, crema = al día). Sin azar ni dependencias; el tiempo viene de transiciones
   CSS y de requestAnimationFrame.
   ===================================================================== */
(function () {
  'use strict';

  const mq = matchMedia('(prefers-reduced-motion: reduce)');
  const quieto = () => mq.matches;
  const lim = (v, a, b) => Math.max(a, Math.min(b, v));
  const NBSP = ' ';
  const dec = n => n.toFixed(1).replace('.', ',');
  const num = n => (Math.abs(n - Math.round(n)) < 1e-9 ? String(Math.round(n)) : dec(n));   // 36 · 16,6
  const h = (tag, clase, texto) => { const e = document.createElement(tag); if (clase) e.className = clase; if (texto != null) e.textContent = texto; return e; };
  const fija = (el, txt) => { if (el && el.textContent !== txt) el.textContent = txt; };
  const slug = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const OK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5.5 12.5 4.2 4.2 8.8-9.4"/></svg>';
  const ALERTA = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6.5v6.5M12 17.2v.1"/></svg>';

  /* La copia del CSV de datos/, para cuando la página se abre desde un archivo y el navegador no deja leer la carpeta.
     Si cambias datos/inventario.csv, cambia también este texto. */
  const COPIA = 'producto,unidad,stock,consumo_diario,plazo_dias,seguridad\nHarina de trigo,kg,22,6,4,12\nArroz,kg,96,7.5,6,18\nAceite,L,9,2.4,5,6\nAzúcar,kg,30,3.2,3,8\nCafé,kg,14,1.8,7,4\nLentejas,kg,51,2.2,5,6\nPasta,kg,40,5.5,4,10\nLeche en polvo,kg,13,1.6,6,4\n';

  /* ── las cuentas ───────────────────────────────────────────────────── */
  const RANGO = { quiebre: 0, pedir: 1, camino: 2, ok: 3 };
  function calcula(p, objetivo) {
    const cob = p.stock / p.consumo;
    const pp = p.consumo * p.plazo + p.seguridad;
    let estado;
    if (p.camino) estado = cob < p.camino.dias ? 'quiebre' : 'camino';
    else estado = cob < p.plazo ? 'quiebre' : (p.stock <= pp ? 'pedir' : 'ok');
    const pos = p.stock + (p.camino ? p.camino.qty : 0);
    const nivel = Math.max(p.consumo * objetivo, pp + p.consumo * 7);
    return { cob, pp, estado, rango: RANGO[estado], margen: (p.stock - pp) / p.consumo, qty: Math.max(1, Math.ceil(nivel - pos - 1e-9)) };
  }
  // los productos de más a menos urgentes (si empatan, se queda el orden del archivo)
  function ordena(prods, objetivo) {
    return prods.map((p, k) => ({ p, k, c: calcula(p, objetivo) }))
      .sort((a, b) => a.c.rango - b.c.rango || a.c.margen - b.c.margen || a.c.cob - b.c.cob || a.k - b.k);
  }

  /* ── el CSV ──────────────────────────────────────────────────────────── */
  function partes(linea, sep) {
    const out = []; let cur = '', q = false;
    for (let i = 0; i < linea.length; i++) {
      const c = linea[i];
      if (c === '"') { if (q && linea[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
      else if (c === sep && !q) { out.push(cur.trim()); cur = ''; }
      else cur += c;
    }
    out.push(cur.trim());
    return out;
  }
  function numero(s) {
    const t = String(s).replace(/[\s ']/g, '');
    if (/^\d{1,3}(\.\d{3})+$/.test(t)) return Number(t.replace(/\./g, ''));
    if (/^-?\d+([.,]\d+)?$/.test(t)) return Number(t.replace(',', '.'));
    return NaN;
  }
  const norm = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '');
  function leeCSV(texto) {
    const lineas = String(texto).replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n').filter(l => l.trim());
    if (!lineas.length) throw new Error('El archivo está vacío.');
    const cuenta = s => (lineas[0].match(new RegExp(s === '\t' ? '\t' : '\\' + s, 'g')) || []).length;
    const sep = [',', ';', '\t'].map(s => [s, cuenta(s)]).sort((a, b) => b[1] - a[1])[0][0];
    const filas = lineas.map(l => partes(l, sep));
    const cab = filas[0].map(norm);
    const col = (claves, def) => { const i = cab.findIndex(c => claves.some(k => c.startsWith(k))); return i >= 0 ? i : def; };
    const conTitulo = cab.some(c => /^(producto|nombre|articulo|item)/.test(c)) && cab.some(c => /^(stock|existencia)/.test(c));
    const ix = conTitulo
      ? { nom: col(['producto', 'nombre', 'articulo', 'item'], 0), uni: col(['unidad', 'medida'], 1), stk: col(['stock', 'existencia'], 2), con: col(['consumo', 'venta', 'salida'], 3), pla: col(['plazo', 'demora', 'reposicion', 'lead'], 4), seg: col(['seguridad', 'reserva', 'colchon'], 5) }
      : { nom: 0, uni: 1, stk: 2, con: 3, pla: 4, seg: 5 };
    const cuerpo = conTitulo ? filas.slice(1) : filas;
    if (!cuerpo.length) throw new Error('No hay productos: después del encabezado vienen las filas.');
    if (cuerpo.length > 12) throw new Error('Son demasiados productos (el máximo es 12).');
    const usados = {};
    const productos = cuerpo.map((f, i) => {
      const nombre = f[ix.nom] || 'Producto ' + (i + 1);
      const val = (k, etq, obligatorio, positivo) => {
        const crudo = f[ix[k]];
        if ((crudo == null || crudo === '') && !obligatorio) return 0;
        const n = numero(crudo == null ? '' : crudo);
        if (isNaN(n)) throw new Error('«' + nombre + '»: «' + (crudo || '') + '» no es un número en ' + etq + '.');
        if (positivo ? n <= 0 : n < 0) throw new Error('«' + nombre + '»: ' + etq + (positivo ? ' tiene que ser mayor que 0.' : ' no puede ser negativo.'));
        return n;
      };
      let id = slug(nombre) || 'producto-' + (i + 1);
      if (usados[id]) id += '-' + (++usados[id]); else usados[id] = 1;
      return { id, nombre, unidad: f[ix.uni] || 'un', stock: val('stk', 'el stock', true, false), consumo: val('con', 'el consumo diario', true, true), plazo: val('pla', 'el plazo', true, false), seguridad: val('seg', 'el stock de seguridad', false, false) };
    });
    return { productos };
  }

  function Despensa(raiz, opciones) {
    const op = Object.assign({ csv: raiz.dataset.csv || '', objetivo: 30, alCambiar: null }, opciones);
    const $ = s => raiz.querySelector(s);
    const lista = $('[data-lista]'), sub = $('[data-sub]'), estado = $('[data-estado]'), archivo = $('[data-archivo]'), tarjeta = $('[data-tarjeta]');
    const rangoObj = $('[data-objetivo]'), rangoVal = $('[data-objetivo-v]');
    const T = k => $('[data-' + k + ']');

    let base = null, prods = [], filas = {}, dia = 0, objetivo = op.objetivo, escala = 30;
    rangoObj.value = objetivo; fija(rangoVal, objetivo + ' días');
    const copia = ps => ps.map(p => Object.assign({}, p, { camino: null, llego: 0 }));
    const maxStock = p => Math.floor(escala * p.consumo + 1e-9);

    /* el alto de cada fila reparte lo que sobra de la tarjeta entre los productos (en el móvil cada fila es una tarjeta y manda el CSS) */
    const ancho = matchMedia('(max-width: 900px)');
    function ajusta() {
      if (ancho.matches) { lista.style.removeProperty('--paso'); return; }
      const tabla = lista.parentNode, cab = tabla.querySelector('.ds-tcab');
      const libre = tabla.clientHeight - cab.offsetHeight - 8;
      lista.style.setProperty('--paso', lim(Math.floor(libre / Math.max(1, prods.length)), 48, 60) + 'px');
    }
    window.addEventListener('resize', ajusta);

    /* ── el DOM de una fila ── */
    function construye() {
      lista.textContent = ''; filas = {};
      escala = Math.max(30, Math.ceil(Math.max(...prods.map(p => p.stock / p.consumo)) * 1.25 / 5) * 5);
      lista.style.setProperty('--n', prods.length); ajusta();
      prods.forEach((p, k) => {
        const f = h('div', 'ds-fila'); f.setAttribute('role', 'listitem'); f.dataset.id = p.id; f.style.setProperty('--k', k); f.style.setProperty('--i', k);
        const nom = h('div', 'ds-nom'), punto = h('i', 'ds-punto'); punto.innerHTML = ALERTA;
        const nt = h('div', 'ds-nt'), nb = h('b', '', p.nombre), meta = h('span', 'ds-meta');
        nt.append(nb, meta); nom.append(punto, nt);
        const stock = h('div', 'ds-stock'), sn = h('b'), su = h('span', '', p.unidad); stock.append(sn, su);
        const barra = h('div', 'ds-barra'), pista = h('div', 'ds-pista');
        const plazo = h('i', 'ds-plazo'), rell = h('i', 'ds-relleno'), pp = h('i', 'ds-pp'), asa = h('button', 'ds-asa');
        asa.type = 'button'; asa.setAttribute('role', 'slider'); asa.setAttribute('aria-label', 'Stock de ' + p.nombre); asa.setAttribute('aria-valuemin', 0);
        const globo = h('span', 'ds-globo'); asa.appendChild(globo);
        pista.append(plazo, rell, pp, asa); barra.appendChild(pista);
        const cob = h('div', 'ds-cob'), cn = h('b'), cu = h('span', '', 'días'); cob.append(cn, cu);
        const ppn = h('div', 'ds-ppn'), pn = h('b'), pu = h('span', '', p.unidad); ppn.append(pn, pu);
        const acc = h('div', 'ds-acc');
        f.append(nom, stock, barra, cob, ppn, acc);
        lista.appendChild(f);
        filas[p.id] = { f, punto, meta, sn, pista, plazo, rell, pp, asa, globo, cn, pn, acc, boton: null, chip: null, estado: '', visto: false };
        enlaza(p, filas[p.id]);
      });
    }

    /* arrastrar la barra (un puntero, sea ratón o dedo) y las flechas con la barra en foco */
    function enlaza(p, r) {
      let arrastra = false;
      const desde = x => {
        const b = r.pista.getBoundingClientRect();
        pon(p, Math.round(lim((x - b.left) / b.width, 0, 1) * escala * p.consumo));
      };
      r.pista.addEventListener('pointerdown', e => {
        if (e.button) return;
        arrastra = true; r.f.classList.add('es-arrastre'); r.pista.setPointerCapture(e.pointerId);
        desde(e.clientX);
      });
      r.pista.addEventListener('pointermove', e => { if (arrastra) desde(e.clientX); });
      const suelta = () => { if (!arrastra) return; arrastra = false; r.f.classList.remove('es-arrastre'); };
      r.pista.addEventListener('pointerup', suelta); r.pista.addEventListener('pointercancel', suelta); r.pista.addEventListener('lostpointercapture', suelta);
      r.asa.addEventListener('keydown', e => {
        const paso = e.shiftKey ? 5 : 1;
        const d = { ArrowRight: paso, ArrowUp: paso, ArrowLeft: -paso, ArrowDown: -paso, PageUp: Math.max(1, Math.round(p.consumo)), PageDown: -Math.max(1, Math.round(p.consumo)) }[e.key];
        if (d != null) { e.preventDefault(); pon(p, p.stock + d); }
        else if (e.key === 'Home') { e.preventDefault(); pon(p, 0); }
        else if (e.key === 'End') { e.preventDefault(); pon(p, maxStock(p)); }
      });
    }

    function pon(p, valor) {
      const v = lim(Math.round(valor), 0, maxStock(p));
      if (v === p.stock) return;
      p.stock = v; p.llego = 0;
      pinta(); aviso();
    }
    function pide(p) {
      if (p.camino) return;
      const c = calcula(p, objetivo);
      p.camino = { qty: c.qty, dias: p.plazo }; p.llego = 0;
      pinta(); aviso();
      const r = filas[p.id];
      r.f.classList.remove('es-recien'); r.f.offsetWidth; r.f.classList.add('es-recien');
    }
    function avanza(n) {
      for (let i = 0; i < n; i++) {
        prods.forEach(p => {
          p.stock = Math.max(0, Math.round(p.stock - p.consumo));
          p.llego = 0;
          if (p.camino && --p.camino.dias <= 0) { p.stock += p.camino.qty; p.llego = p.camino.qty; p.camino = null; }
        });
        dia++;
      }
      pinta(); aviso();
    }

    /* ── pintar: los números, la barra y el aviso de cada fila, los contadores y el orden ── */
    function pinta() {
      const ord = ordena(prods, objetivo);
      const cuenta = { quiebre: 0, pedir: 0, camino: 0, ok: 0 };
      ord.forEach(({ p, c }, i) => {
        const r = filas[p.id];
        cuenta[c.estado]++;
        r.f.style.setProperty('--i', i);
        r.f.dataset.situacion = c.estado; r.f.dataset.cobertura = c.cob.toFixed(6); r.f.dataset.pp = c.pp.toFixed(6); r.f.dataset.stock = p.stock; r.f.dataset.pos = i;
        const cambio = r.estado !== c.estado;
        if (cambio) { r.f.classList.remove('es-quiebre', 'es-pedir', 'es-camino', 'es-ok'); r.f.classList.add('es-' + c.estado); r.estado = c.estado; }
        fija(r.sn, num(p.stock));
        fija(r.cn, dec(c.cob));
        fija(r.pn, num(c.pp));
        // la barra: llega hasta la cobertura; el plazo es una franja y el punto de pedido, una marca
        const pc = d => (lim(d / escala, 0, 1) * 100).toFixed(3) + '%';
        r.rell.style.width = pc(c.cob); r.asa.style.left = pc(c.cob);
        r.plazo.style.width = pc(p.plazo); r.pp.style.left = pc(c.pp / p.consumo);
        r.pp.title = 'Punto de pedido: ' + num(c.pp) + ' ' + p.unidad;
        r.asa.setAttribute('aria-valuemax', maxStock(p));
        r.asa.setAttribute('aria-valuenow', p.stock);
        r.asa.setAttribute('aria-valuetext', num(p.stock) + ' ' + p.unidad + ', ' + dec(c.cob) + ' días de cobertura');
        fija(r.globo, num(p.stock) + ' ' + p.unidad + ' · ' + dec(c.cob) + ' d');
        // la línea de abajo del nombre dice lo que importa en cada estado
        let m;
        if (c.estado === 'quiebre') m = p.camino ? 'llega en ' + p.camino.dias + ' d pero se agota en ' + dec(c.cob) + ' d' : (p.stock <= 0 ? 'sin stock' : 'se agota en ' + dec(c.cob) + ' d') + ' · el pedido tarda ' + p.plazo + ' d';
        else if (c.estado === 'pedir') m = 'ya toca pedir · el pedido tarda ' + p.plazo + ' d';
        else if (c.estado === 'camino') m = 'llegan ' + num(p.camino.qty) + ' ' + p.unidad + ' en ' + p.camino.dias + ' d';
        else m = p.llego ? 'llegaron ' + num(p.llego) + ' ' + p.unidad : 'consumo ' + num(p.consumo) + ' ' + p.unidad + '/día · plazo ' + p.plazo + ' d';
        fija(r.meta, m);
        accion(p, r, c);
        r.f.setAttribute('aria-label', p.nombre + ': ' + num(p.stock) + ' ' + p.unidad + ', cobertura ' + dec(c.cob) + ' días, punto de pedido ' + num(c.pp) + '. ' + m);
      });
      fija(T('k-quiebre'), String(cuenta.quiebre)); fija(T('k-pedir'), String(cuenta.pedir)); fija(T('k-ok'), String(cuenta.camino + cuenta.ok));
      T('k-quiebre').parentNode.classList.toggle('es-cero', !cuenta.quiebre);
      T('k-pedir').parentNode.classList.toggle('es-cero', !cuenta.pedir);
      fija(T('dia'), String(dia));
      fija(sub, prods.length + ' productos · ' + (cuenta.quiebre + cuenta.pedir ? (cuenta.quiebre + cuenta.pedir) + ' piden atención' : 'todo al día'));
      raiz.dataset.orden = ord.map(o => o.p.id).join(',');
    }
    // el botón de la derecha: pedir, pedido en camino o al día
    function accion(p, r, c) {
      const hace = c.estado === 'quiebre' || c.estado === 'pedir';
      const pideBtn = hace && !p.camino;
      if (pideBtn) {
        if (!r.boton) {
          r.acc.textContent = '';
          r.boton = h('button', 'ds-pedir'); r.boton.type = 'button';
          r.boton.addEventListener('click', () => pide(p));
          r.acc.appendChild(r.boton); r.chip = null;
        }
        const t = 'Pedir ' + num(c.qty) + ' ' + p.unidad;
        if (r.boton.textContent !== t) r.boton.textContent = t;
        r.boton.setAttribute('aria-label', 'Pedir ' + num(c.qty) + ' ' + p.unidad + ' de ' + p.nombre);
      } else {
        const txt = p.camino ? 'En camino' : 'Al día';
        if (!r.chip) { r.acc.textContent = ''; r.boton = null; r.chip = h('span', 'ds-chip'); r.acc.appendChild(r.chip); }
        r.chip.innerHTML = (p.camino ? OK : '') + '<span></span>';
        r.chip.lastChild.textContent = p.camino ? 'En camino · ' + p.camino.dias + ' d' : txt;
        r.chip.classList.toggle('es-camino', !!p.camino);
      }
    }
    function aviso() {
      if (!op.alCambiar) return;
      const o = ordena(prods, objetivo);
      op.alCambiar({ productos: prods, quiebres: o.filter(x => x.c.estado === 'quiebre').map(x => x.p.id) });
    }

    /* ── cargar datos ── */
    function estadoMsg(txt, tipo) { estado.textContent = txt; estado.className = 'ds-estado' + (tipo ? ' es-' + tipo : ''); }
    function pone(d, nombre) {
      base = d.productos; prods = copia(base); dia = 0;
      construye(); pinta();
      if (nombre) estadoMsg('«' + nombre + '»: ' + prods.length + ' productos leídos.', 'bien');
      entra();
      aviso();
    }
    // las barras crecen desde cero cuando entra la lista
    function entra() {
      if (quieto()) return;
      lista.classList.add('es-entrando');
      requestAnimationFrame(() => requestAnimationFrame(() => lista.classList.remove('es-entrando')));
    }
    function carga(texto, nombre) {
      let d;
      try { d = leeCSV(texto); } catch (err) { estadoMsg(err.message, 'error'); return false; }
      pone(d, nombre);
      return true;
    }
    function cargaArchivo(f) { if (f) f.text().then(t => carga(t, f.name)).catch(() => estadoMsg('No pude leer ese archivo.', 'error')); }
    const lee = url => fetch(url).then(r => { if (!r.ok) throw new Error(r.status); return r.text(); }).catch(() => COPIA);

    raiz.querySelectorAll('[data-avanza]').forEach(b => b.addEventListener('click', () => avanza(+b.dataset.avanza)));
    T('reset').addEventListener('click', () => { prods = copia(base); dia = 0; pinta(); aviso(); estadoMsg('', ''); });
    T('elegir').addEventListener('click', () => archivo.click());
    archivo.addEventListener('change', () => { cargaArchivo(archivo.files[0]); archivo.value = ''; });
    rangoObj.addEventListener('input', () => { objetivo = +rangoObj.value; fija(rangoVal, objetivo + ' días'); pinta(); });
    ['dragenter', 'dragover'].forEach(ev => raiz.addEventListener(ev, e => { if (e.dataTransfer && [].includes.call(e.dataTransfer.types || [], 'Files')) { e.preventDefault(); tarjeta.classList.add('es-arrastrando'); } }));
    ['dragleave', 'dragend'].forEach(ev => raiz.addEventListener(ev, e => { if (!raiz.contains(e.relatedTarget)) tarjeta.classList.remove('es-arrastrando'); }));
    raiz.addEventListener('drop', e => { e.preventDefault(); tarjeta.classList.remove('es-arrastrando'); cargaArchivo(e.dataTransfer && e.dataTransfer.files[0]); });

    lee(op.csv).then(t => { try { pone(leeCSV(t), ''); } catch (err) { estadoMsg(err.message, 'error'); } });

    return {
      stock: (id, v) => { const p = prods.find(x => x.id === id); if (p) pon(p, v); },
      pide: id => { const p = prods.find(x => x.id === id); if (p) pide(p); },
      avanza, carga, restablece: () => T('reset').click(), productos: () => prods, objetivo: () => objetivo,
    };
  }

  Despensa.calcula = calcula; Despensa.ordena = ordena; Despensa.leeCSV = leeCSV;
  window.Despensa = Despensa;
  document.querySelectorAll('[data-despensa]').forEach(el => { window.despensa = Despensa(el); });
})();
