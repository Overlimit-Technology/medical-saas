/* =====================================================================
   Fardo · Moxen · el núcleo (sin pantalla)
   Convierte una tabla —tal como la ve quien la usa: filas filtradas y ordenadas, columnas elegidas y en su orden— en un
   archivo que se abre bien a la primera. Se usa solo, sin pantalla, y también corre en Node:
     const N = FardoNucleo;
     N.csv(filas, columnas, { sep: ';', bom: true, fecha: 'dmy' })   →  { texto, bytes }
     N.xlsx(filas, columnas, { fecha: 'iso', congela: true })         →  Uint8Array (un .xlsx de verdad)
     N.json(filas, columnas, { sangria: 2 })                          →  texto
     N.leeCsv(texto, ';')  ·  N.leeXlsx(bytes)                         →  lo que una hoja de cálculo leería de vuelta
     N.verifica('xlsx', filas, columnas, opciones, archivo)            →  { ok, filas, columnas, diferencias }

   · El XLSX se escribe a mano, sin librerías: un ZIP sin compresión (método «stored») con su CRC-32, y dentro
     [Content_Types].xml, las relaciones, el libro, los estilos, las cadenas compartidas y una hoja con las cifras como
     números, las fechas como número de serie (días desde 1899-12-30) con su formato de fecha, la fila de títulos fija y los
     filtros puestos. Los elementos van en el orden que exige el esquema, que es lo que hace que una hoja de cálculo no
     pida «reparar» el archivo.
   · El CSV sigue la RFC 4180: los registros acaban en CRLF y todo campo con el separador, comillas o saltos de línea va
     entre comillas, con las comillas internas dobladas. Con punto y coma o con tabulación el decimal va con coma (12,5), que
     es lo que espera una hoja de cálculo configurada en español; con coma como separador, con punto (12.5). El BOM (EF BB BF) avisa de que el
     texto es UTF-8 y evita que las tildes se rompan.
   · La comprobación no usa nada de lo que escribió el archivo: lo vuelve a leer (el CSV con su propio analizador, el XLSX
     abriendo el ZIP y leyendo cadenas, números y fechas, el JSON con JSON.parse) y lo compara celda por celda con la tabla.
   · Los datos de ejemplo son de una tabla de pedidos de almacén (sin importes) y se generan con una semilla fija: salen
     siempre iguales. Sin dependencias, sin Date.now (las fechas se calculan con días enteros).
   ===================================================================== */
(function (raiz) {
  'use strict';

  const N = {};

  /* ───────────── las columnas de la tabla de ejemplo ─────────────
     tipo: texto · entero · decimal · fecha. `clave` es el nombre que lleva en el JSON. */
  N.COLUMNAS = [
    { id: 'pedido',    clave: 'pedido',    titulo: 'Pedido',    tipo: 'texto',   ancho: 11 },
    { id: 'mercancia', clave: 'mercancia', titulo: 'Mercancía', tipo: 'texto',   ancho: 22 },
    { id: 'almacen',   clave: 'almacen',   titulo: 'Almacén',   tipo: 'texto',   ancho: 11 },
    { id: 'estado',    clave: 'estado',    titulo: 'Estado',    tipo: 'texto',   ancho: 13 },
    { id: 'unidades',  clave: 'unidades',  titulo: 'Unidades',  tipo: 'entero',  ancho: 11 },
    { id: 'peso',      clave: 'peso_kg',   titulo: 'Peso (kg)', tipo: 'decimal', ancho: 11 },
    { id: 'fecha',     clave: 'fecha',     titulo: 'Fecha',     tipo: 'fecha',   ancho: 13 },
    { id: 'nota',      clave: 'nota',      titulo: 'Nota',      tipo: 'texto',   ancho: 38, envuelve: true }
  ];
  const POR_ID = {}; N.COLUMNAS.forEach(c => { POR_ID[c.id] = c; });
  N.columna = id => POR_ID[id];

  const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  N.ESTADOS = ['Preparando', 'En ruta', 'Entregado', 'Retenido'];
  N.ALMACENES = ['Norte', 'Sur', 'Puerto', 'Centro'];

  /* ───────────── datos de ejemplo (semilla fija) ───────────── */
  function semilla(a) {            // mulberry32: el mismo número da siempre la misma secuencia
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const MERCANCIAS = ['Tornillería', 'Cajas de cartón', 'Palés de madera', 'Cinta de embalar', 'Envases de vidrio', 'Bobinas de papel',
    'Perfiles de aluminio', 'Mallas de acero', 'Sacos de arpillera', 'Bidones plásticos', 'Rollos de film', 'Cadenas y cables'];
  /* notas con lo que más rompe un CSV: comas, comillas, saltos de línea, tildes, eñes y signos de apertura */
  const NOTAS = [
    '', '', '', '',
    'Frágil, no apilar',
    'Entregar de 8 a 12 h, muelle 3',
    'La etiqueta dice "urgente"',
    'Llamar antes de llegar\nPreguntar por el encargado del turno',
    'Contiene "vidrio", ¡con cuidado!',
    'Revisión de aduana; sin sello',
    'Cambio de dirección: ¿Almacén Sur o Centro?',
    'Carga con eslinga, no con carretilla',
    'Reetiquetar: "Lote A", "Lote B"\nsegún el albarán',
    'Palé dañado; fotos en el parte',
    'Cliente pide factura por separado',
    'Peso por báscula del muelle; año 2026'
  ];
  function datosEjemplo(n) {
    const r = semilla(711), filas = [];
    const base = Date.UTC(2026, 7, 3) / 86400000;      // 3 de agosto de 2026, en días
    for (let i = 0; i < n; i++) {
      const dia = base + Math.floor(r() * 75);
      const d = new Date(dia * 86400000);
      const iso = d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
      const uni = r() < .18 ? 1 + Math.floor(r() * 9) : 12 + Math.floor(r() * 24) * 10 + Math.floor(r() * 10);
      const kg = Math.round((uni * (.35 + r() * 5.4) + r() * 4) * 4) / 4;      // cuartos de kilo: números exactos en decimal
      filas.push({
        id: 'P-' + (2401 + i), pedido: 'P-' + (2401 + i),
        mercancia: MERCANCIAS[Math.floor(r() * MERCANCIAS.length)],
        almacen: N.ALMACENES[Math.floor(r() * 4)],
        estado: N.ESTADOS[(function () { const x = r(); return x < .26 ? 0 : x < .6 ? 1 : x < .9 ? 2 : 3; })()],
        unidades: uni, peso: kg, fecha: iso,
        nota: NOTAS[Math.floor(r() * NOTAS.length)]
      });
    }
    return filas;
  }
  N.datos = datosEjemplo;

  /* ───────────── fechas ───────────── */
  const dias = iso => { const p = iso.split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]) / 86400000; };
  N.fechaSerie = iso => dias(iso) + 25569;                 // 1970-01-01 es el 25569 de una hoja de cálculo
  N.serieFecha = s => { const d = new Date(Math.round(s - 25569) * 86400000); return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0'); };
  N.FECHAS = [
    { id: 'iso',   nombre: '2026-10-14',  formato: 'yyyy-mm-dd', nota: 'ISO 8601: ordena bien como texto' },
    { id: 'dmy',   nombre: '14/10/2026',  formato: 'dd/mm/yyyy', nota: 'día, mes y año, como se escribe aquí' },
    { id: 'largo', nombre: '14 oct 2026', formato: 'd mmm yyyy', nota: 'con el mes en letras' }
  ];
  N.fechaTxt = function (iso, fmt) {
    if (!iso) return '';
    const p = iso.split('-'), y = p[0], m = +p[1], d = +p[2];
    if (fmt === 'dmy') return String(d).padStart(2, '0') + '/' + String(m).padStart(2, '0') + '/' + y;
    if (fmt === 'largo') return d + ' ' + MESES[m - 1] + ' ' + y;
    return iso;
  };
  const codigoFecha = fmt => (N.FECHAS.find(f => f.id === fmt) || N.FECHAS[0]).formato;

  /* ───────────── números ───────────── */
  /* un decimal con coma (12,5) o con punto (12.5) según el separador; los enteros sin agrupar */
  N.numTxt = (n, coma) => { const s = String(n); return coma ? s.replace('.', ',') : s; };
  N.numEs = n => { const p = String(n).split('.'); return p[0].replace(/\B(?=(\d{3})+$)/g, '\u202F') + (p[1] ? ',' + p[1] : ''); };   // para mostrar: 1 240 · 12,5
  const decimalConComa = sep => sep !== ',';          // con punto y coma o tabulación, 12,5; con coma como separador, 12.5

  /* ───────────── bytes y UTF-8 ───────────── */
  const enc = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
  const dec = typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8') : null;
  N.utf8 = s => enc ? enc.encode(s) : Uint8Array.from(Buffer.from(s, 'utf8'));
  N.deUtf8 = u => dec ? dec.decode(u) : Buffer.from(u).toString('utf8');
  function junta(partes) {
    let n = 0; partes.forEach(p => { n += p.length; });
    const o = new Uint8Array(n); let k = 0;
    partes.forEach(p => { o.set(p, k); k += p.length; });
    return o;
  }

  /* ───────────── CRC-32 y ZIP sin compresión ───────────── */
  let TABLA = null;
  N.crc32 = function (u8) {
    if (!TABLA) {
      TABLA = new Uint32Array(256);
      for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; TABLA[n] = c >>> 0; }
    }
    let c = 0xFFFFFFFF;
    for (let i = 0; i < u8.length; i++) c = TABLA[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  };
  const DOS_FECHA = ((2026 - 1980) << 9) | (10 << 5) | 17, DOS_HORA = 0;     // marca fija: el archivo sale igual cada vez
  N.zip = function (archivos) {
    const locales = [], centrales = []; let pos = 0;
    archivos.forEach(a => {
      const nombre = N.utf8(a.nombre), crc = N.crc32(a.datos), n = a.datos.length;
      const L = new DataView(new ArrayBuffer(30));
      L.setUint32(0, 0x04034b50, true); L.setUint16(4, 20, true); L.setUint16(6, 0, true); L.setUint16(8, 0, true);
      L.setUint16(10, DOS_HORA, true); L.setUint16(12, DOS_FECHA, true); L.setUint32(14, crc, true);
      L.setUint32(18, n, true); L.setUint32(22, n, true); L.setUint16(26, nombre.length, true); L.setUint16(28, 0, true);
      const C = new DataView(new ArrayBuffer(46));
      C.setUint32(0, 0x02014b50, true); C.setUint16(4, 20, true); C.setUint16(6, 20, true); C.setUint16(8, 0, true); C.setUint16(10, 0, true);
      C.setUint16(12, DOS_HORA, true); C.setUint16(14, DOS_FECHA, true); C.setUint32(16, crc, true);
      C.setUint32(20, n, true); C.setUint32(24, n, true); C.setUint16(28, nombre.length, true);
      C.setUint32(42, pos, true);
      locales.push(new Uint8Array(L.buffer), nombre, a.datos);
      centrales.push(new Uint8Array(C.buffer), nombre);
      pos += 30 + nombre.length + n;
    });
    const cd = junta(centrales);
    const F = new DataView(new ArrayBuffer(22));
    F.setUint32(0, 0x06054b50, true); F.setUint16(8, archivos.length, true); F.setUint16(10, archivos.length, true);
    F.setUint32(12, cd.length, true); F.setUint32(16, pos, true);
    return junta(locales.concat([cd, new Uint8Array(F.buffer)]));
  };
  /* lee un ZIP con entradas «stored» (el que escribe zip()): { nombre: Uint8Array } */
  N.leeZip = function (u8) {
    const v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), out = {};
    let fin = u8.length - 22;
    while (fin >= 0 && v.getUint32(fin, true) !== 0x06054b50) fin--;
    if (fin < 0) throw new Error('No es un ZIP');
    const n = v.getUint16(fin + 10, true); let p = v.getUint32(fin + 16, true);
    for (let i = 0; i < n; i++) {
      if (v.getUint32(p, true) !== 0x02014b50) throw new Error('Directorio central dañado');
      const metodo = v.getUint16(p + 10, true), crc = v.getUint32(p + 16, true), tam = v.getUint32(p + 24, true);
      const ln = v.getUint16(p + 28, true), le = v.getUint16(p + 30, true), lc = v.getUint16(p + 32, true), off = v.getUint32(p + 42, true);
      const nombre = N.deUtf8(u8.subarray(p + 46, p + 46 + ln));
      if (metodo !== 0) throw new Error('Entrada comprimida: ' + nombre);
      const ini = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true);
      const datos = u8.subarray(ini, ini + tam);
      if (N.crc32(datos) !== crc) throw new Error('CRC distinto en ' + nombre);
      out[nombre] = datos; p += 46 + ln + le + lc;
    }
    return out;
  };

  /* ───────────── el valor de cada celda ───────────── */
  /* devuelve el valor tal cual está en la tabla: texto, número o fecha ISO */
  const valor = (fila, col) => { const v = fila[col.id]; return v == null ? '' : v; };

  /* ───────────── CSV (RFC 4180) ───────────── */
  const SEPARADORES = { ';': 'punto y coma', ',': 'coma', '\t': 'tabulación' };
  N.SEPARADORES = SEPARADORES;
  const campo = (s, sep) => (s.indexOf(sep) >= 0 || /["\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s);
  N.celdaCsv = function (fila, col, o) {
    const v = valor(fila, col);
    if (col.tipo === 'fecha') return campo(N.fechaTxt(v, o.fecha), o.sep);
    if (col.tipo === 'texto') return campo(String(v), o.sep);
    return campo(v === '' ? '' : N.numTxt(v, decimalConComa(o.sep)), o.sep);
  };
  N.csv = function (filas, cols, op) {
    const o = Object.assign({ sep: ';', bom: true, fecha: 'iso' }, op);
    const lineas = [cols.map(c => campo(c.titulo, o.sep)).join(o.sep)];
    filas.forEach(f => lineas.push(cols.map(c => N.celdaCsv(f, c, o)).join(o.sep)));
    const texto = lineas.join('\r\n') + '\r\n';
    const cuerpo = N.utf8(texto);
    const bytes = o.bom ? junta([Uint8Array.of(0xEF, 0xBB, 0xBF), cuerpo]) : cuerpo;
    return { texto, bytes, lineas };
  };
  N.leeCsv = function (texto, sep) {
    if (texto.charCodeAt(0) === 0xFEFF) texto = texto.slice(1);
    const filas = []; let fila = [], c = '', q = false, i = 0;
    const n = texto.length;
    while (i < n) {
      const ch = texto[i];
      if (q) {
        if (ch === '"') { if (texto[i + 1] === '"') { c += '"'; i += 2; continue; } q = false; i++; continue; }
        c += ch; i++; continue;
      }
      if (ch === '"') { q = true; i++; continue; }
      if (ch === sep) { fila.push(c); c = ''; i++; continue; }
      if (ch === '\r' || ch === '\n') {
        fila.push(c); c = ''; filas.push(fila); fila = [];
        if (ch === '\r' && texto[i + 1] === '\n') i++;
        i++; continue;
      }
      c += ch; i++;
    }
    if (c !== '' || fila.length) { fila.push(c); filas.push(fila); }
    return filas;
  };

  /* ───────────── JSON ───────────── */
  N.json = function (filas, cols, op) {
    const o = Object.assign({ sangria: 2 }, op);
    const lista = filas.map(f => { const x = {}; cols.forEach(c => { x[c.clave] = valor(f, c); }); return x; });
    return JSON.stringify(lista, null, o.sangria || 0);
  };

  /* ───────────── XLSX ───────────── */
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const limpia = s => String(s).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');   // lo que XML 1.0 no admite
  const letra = i => { let s = ''; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s; };
  N.letra = letra;
  const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  /* los estilos de celda (cellXfs): 0 normal, 1 título a la izquierda, 2 entero, 3 decimal, 4 fecha, 5 texto con saltos, 6 título a la derecha */
  function estilos(fmt) {
    return XML + '<styleSheet xmlns="' + NS + '">' +
      '<numFmts count="1"><numFmt numFmtId="164" formatCode="' + esc(codigoFecha(fmt)) + '"/></numFmts>' +
      '<fonts count="2"><font><sz val="11"/><color rgb="FF22201C"/><name val="Arial"/><family val="2"/></font>' +
      '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Arial"/><family val="2"/></font></fonts>' +
      '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
      '<fill><patternFill patternType="solid"><fgColor rgb="FF2C3E8F"/><bgColor indexed="64"/></patternFill></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="7">' +
      '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"><alignment vertical="top"/></xf>' +
      '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>' +
      '<xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top"/></xf>' +
      '<xf numFmtId="2" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top"/></xf>' +
      '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="top"/></xf>' +
      '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>' +
      '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>' +
      '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
  }
  const NOMBRE_HOJA = 'Pedidos';
  N.xlsx = function (filas, cols, op) {
    const o = Object.assign({ fecha: 'iso', congela: true, anchos: true, hoja: NOMBRE_HOJA }, op);
    const cadenas = [], indice = new Map();
    let usos = 0;                                                // cuántas celdas apuntan a una cadena compartida (el count de sst)
    const comp = s => { usos++; s = limpia(s); let k = indice.get(s); if (k == null) { k = cadenas.length; cadenas.push(s); indice.set(s, k); } return k; };
    const celdaTxt = (r, c, texto, estilo) => '<c r="' + letra(c) + r + '" s="' + estilo + '" t="s"><v>' + comp(texto) + '</v></c>';
    const hoja = [];
    // fila 1: los títulos; los de texto van a la izquierda y los de cifras y fechas a la derecha, como sus columnas
    hoja.push('<row r="1" ht="22" customHeight="1">' + cols.map((c, j) => celdaTxt(1, j, c.titulo, c.tipo === 'texto' ? 1 : 6)).join('') + '</row>');
    filas.forEach((f, i) => {
      const r = i + 2; let x = '<row r="' + r + '">';
      cols.forEach((c, j) => {
        const v = valor(f, c);
        if (v === '') return;                                    // celda vacía: no se escribe
        const ref = letra(j) + r;
        if (c.tipo === 'texto') x += '<c r="' + ref + '" s="' + (/\n/.test(v) ? 5 : 0) + '" t="s"><v>' + comp(v) + '</v></c>';
        else if (c.tipo === 'fecha') x += '<c r="' + ref + '" s="4"><v>' + N.fechaSerie(v) + '</v></c>';
        else x += '<c r="' + ref + '" s="' + (c.tipo === 'entero' ? 2 : 3) + '"><v>' + v + '</v></c>';
      });
      hoja.push(x + '</row>');
    });
    const ref = 'A1:' + letra(cols.length - 1) + (filas.length + 1);
    const hojaXml = XML + '<worksheet xmlns="' + NS + '"><dimension ref="' + ref + '"/>' +
      '<sheetViews><sheetView workbookViewId="0"' + (o.congela ? '' : ' tabSelected="1"') + '>' +
      (o.congela ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/>' : '<selection activeCell="A1" sqref="A1"/>') +
      '</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>' +
      (o.anchos ? '<cols>' + cols.map((c, j) => '<col min="' + (j + 1) + '" max="' + (j + 1) + '" width="' + c.ancho + '" customWidth="1"/>').join('') + '</cols>' : '') +
      '<sheetData>' + hoja.join('') + '</sheetData>' +
      (o.congela ? '<autoFilter ref="' + ref + '"/>' : '') +
      '<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></worksheet>';
    const comparte = XML + '<sst xmlns="' + NS + '" count="' + usos + '" uniqueCount="' + cadenas.length + '">' +
      cadenas.map(s => '<si><t xml:space="preserve">' + esc(s) + '</t></si>').join('') + '</sst>';
    const libro = XML + '<workbook xmlns="' + NS + '" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<bookViews><workbookView xWindow="0" yWindow="0" windowWidth="24000" windowHeight="12000"/></bookViews>' +
      '<sheets><sheet name="' + esc(o.hoja) + '" sheetId="1" r:id="rId1"/></sheets>' +
      (o.congela ? '<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">' + esc(o.hoja) + '!$A$1:$' + letra(cols.length - 1) + '$' + (filas.length + 1) + '</definedName></definedNames>' : '') +
      '</workbook>';
    const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const tipos = XML + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>';
    const relsRaiz = XML + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="' + REL + '/officeDocument" Target="xl/workbook.xml"/></Relationships>';
    const relsLibro = XML + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="' + REL + '/worksheet" Target="worksheets/sheet1.xml"/>' +
      '<Relationship Id="rId2" Type="' + REL + '/styles" Target="styles.xml"/>' +
      '<Relationship Id="rId3" Type="' + REL + '/sharedStrings" Target="sharedStrings.xml"/></Relationships>';
    const u = s => N.utf8(s);
    return N.zip([
      { nombre: '[Content_Types].xml', datos: u(tipos) },
      { nombre: '_rels/.rels', datos: u(relsRaiz) },
      { nombre: 'xl/workbook.xml', datos: u(libro) },
      { nombre: 'xl/_rels/workbook.xml.rels', datos: u(relsLibro) },
      { nombre: 'xl/styles.xml', datos: u(estilos(o.fecha)) },
      { nombre: 'xl/sharedStrings.xml', datos: u(comparte) },
      { nombre: 'xl/worksheets/sheet1.xml', datos: u(hojaXml) }
    ]);
  };
  const colDeLetra = l => { let n = 0; for (let i = 0; i < l.length; i++) n = n * 26 + (l.charCodeAt(i) - 64); return n - 1; };
  const desesc = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (m, d) => String.fromCharCode(+d)).replace(/&amp;/g, '&');

  /* la hoja leída de vuelta: filas de celdas { t: 'texto' | 'numero' | 'fecha', v, ref } (las vacías, null) */
  N.leeXlsx = function (u8) {
    const z = N.leeZip(u8);
    const leer = n => { if (!z[n]) throw new Error('Falta ' + n); return N.deUtf8(z[n]); };
    leer('[Content_Types].xml');
    const estilosX = leer('xl/styles.xml');
    const personal = {};
    (estilosX.match(/<numFmt [^>]*\/>/g) || []).forEach(m => { personal[/numFmtId="(\d+)"/.exec(m)[1]] = desesc(/formatCode="([^"]*)"/.exec(m)[1]); });
    const xfs = /<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(estilosX)[1].match(/<xf [^>]*>/g) || [];
    const esFecha = xfs.map(x => {
      const id = /numFmtId="(\d+)"/.exec(x)[1];
      if (personal[id]) return /[ymd]/i.test(personal[id].replace(/\[[^\]]*\]|"[^"]*"/g, ''));
      return +id >= 14 && +id <= 22;
    });
    const comp = [];
    (leer('xl/sharedStrings.xml').match(/<si>[\s\S]*?<\/si>/g) || []).forEach(si => {
      comp.push(desesc((si.match(/<t[^>]*>([\s\S]*?)<\/t>/g) || []).map(t => t.replace(/<[^>]+>/g, '')).join('')));
    });
    const hojaX = leer('xl/worksheets/sheet1.xml');
    const nombre = desesc(/<sheet name="([^"]*)"/.exec(leer('xl/workbook.xml'))[1]);
    const filas = [];
    (hojaX.match(/<row [^>]*>[\s\S]*?<\/row>|<row [^>]*\/>/g) || []).forEach(rx => {
      const nr = +/ r="(\d+)"/.exec(rx)[1] - 1, fila = [];
      (rx.match(/<c [^>]*?(?:\/>|>[\s\S]*?<\/c>)/g) || []).forEach(cx => {
        const ref = / r="([A-Z]+)(\d+)"/.exec(cx), j = colDeLetra(ref[1]);
        const s = / s="(\d+)"/.exec(cx), t = / t="(\w+)"/.exec(cx), v = /<v>([\s\S]*?)<\/v>/.exec(cx);
        if (!v) return;
        if (t && t[1] === 's') fila[j] = { t: 'texto', v: comp[+v[1]], ref: ref[1] + ref[2] };
        else if (esFecha[s ? +s[1] : 0]) fila[j] = { t: 'fecha', v: N.serieFecha(+v[1]), serie: +v[1], ref: ref[1] + ref[2] };
        else fila[j] = { t: 'numero', v: +v[1], ref: ref[1] + ref[2] };
      });
      filas[nr] = fila;
    });
    return { hoja: nombre, filas: Array.from(filas, f => f || []) };
  };

  /* ───────────── la vista previa de una hoja: lo que se verá en cada celda ───────────── */
  N.celdasHoja = function (filas, cols, op) {
    const o = Object.assign({ fecha: 'iso' }, op);
    return filas.map(f => cols.map(c => {
      const v = valor(f, c);
      if (c.tipo === 'texto') return { tipo: 'texto', texto: String(v), valor: v };
      if (v === '') return { tipo: 'vacia', texto: '', valor: '' };
      if (c.tipo === 'fecha') return { tipo: 'fecha', texto: N.fechaTxt(v, o.fecha), valor: N.fechaSerie(v) };
      return { tipo: 'numero', texto: c.tipo === 'entero' ? String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') : N.numEs(v), valor: v };
    }));
  };

  /* ───────────── copiar como tabla: HTML y texto a la vez ───────────── */
  const escH = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  N.tablaHtml = function (filas, cols, op) {
    const o = Object.assign({ fecha: 'iso' }, op);
    const celda = (f, c) => { const v = valor(f, c); return c.tipo === 'fecha' ? N.fechaTxt(v, o.fecha) : c.tipo === 'texto' ? String(v) : v === '' ? '' : N.numEs(v); };
    return '<table><thead><tr>' + cols.map(c => '<th' + (c.tipo === 'texto' ? '' : ' style="text-align:right"') + '>' + escH(c.titulo) + '</th>').join('') + '</tr></thead><tbody>' +
      filas.map(f => '<tr>' + cols.map(c => '<td' + (c.tipo === 'texto' ? '' : ' style="text-align:right"') + '>' + escH(celda(f, c)).replace(/\n/g, '<br>') + '</td>').join('') + '</tr>').join('') + '</tbody></table>';
  };
  N.tablaTexto = function (filas, cols, op) {
    const o = Object.assign({ fecha: 'iso' }, op);
    const limpiaT = s => String(s).replace(/[\t\r\n]+/g, ' ');
    const celda = (f, c) => { const v = valor(f, c); return c.tipo === 'fecha' ? N.fechaTxt(v, o.fecha) : c.tipo === 'texto' ? limpiaT(v) : v === '' ? '' : N.numTxt(v, true); };
    return [cols.map(c => c.titulo).join('\t')].concat(filas.map(f => cols.map(c => celda(f, c)).join('\t'))).join('\n');
  };

  /* ───────────── la comprobación: ida y vuelta ───────────── */
  /* Lee el archivo recién escrito y lo compara con la tabla. Devuelve cuántas filas y columnas vuelven idénticas y, si no,
     las primeras diferencias (fila, columna, esperado, leído). */
  N.verifica = function (formato, filas, cols, op, archivo) {
    const dif = [], o = Object.assign({ sep: ';', fecha: 'iso' }, op);
    const nota = (i, j, esperado, leido) => { if (dif.length < 6) dif.push({ fila: i + 1, columna: cols[j] ? cols[j].titulo : j, esperado, leido }); };
    let leidas = 0;
    try {
      if (formato === 'csv') {
        const t = N.leeCsv(N.deUtf8(archivo.bytes), o.sep), coma = decimalConComa(o.sep);
        leidas = Math.max(0, t.length - 1);
        if (t.length !== filas.length + 1) nota(0, 0, filas.length + 1 + ' registros', t.length + ' registros');
        cols.forEach((c, j) => { if ((t[0] || [])[j] !== c.titulo) nota(-1, j, c.titulo, (t[0] || [])[j]); });
        filas.forEach((f, i) => cols.forEach((c, j) => {
          const leido = ((t[i + 1] || [])[j]);
          const v = valor(f, c);
          if (c.tipo === 'texto') { if (leido !== String(v)) nota(i, j, v, leido); }
          else if (c.tipo === 'fecha') { if (leido !== N.fechaTxt(v, o.fecha)) nota(i, j, N.fechaTxt(v, o.fecha), leido); }
          else { const num = leido === '' || leido == null ? '' : +(coma ? leido.replace(',', '.') : leido); if (num !== v) nota(i, j, v, leido); }
        }));
      } else if (formato === 'xlsx') {
        const h = N.leeXlsx(archivo.bytes);
        leidas = Math.max(0, h.filas.length - 1);
        if (h.filas.length !== filas.length + 1) nota(0, 0, filas.length + 1 + ' filas', h.filas.length + ' filas');
        cols.forEach((c, j) => { const x = (h.filas[0] || [])[j]; if (!x || x.v !== c.titulo) nota(-1, j, c.titulo, x && x.v); });
        filas.forEach((f, i) => cols.forEach((c, j) => {
          const x = (h.filas[i + 1] || [])[j], v = valor(f, c);
          if (v === '') { if (x) nota(i, j, '', x.v); return; }
          const tipo = c.tipo === 'texto' ? 'texto' : c.tipo === 'fecha' ? 'fecha' : 'numero';
          if (!x || x.t !== tipo || x.v !== (c.tipo === 'texto' ? limpia(v) : v)) nota(i, j, v, x ? x.t + ':' + x.v : 'vacía');
        }));
      } else {
        const l = JSON.parse(archivo.texto);
        leidas = l.length;
        if (l.length !== filas.length) nota(0, 0, filas.length + ' objetos', l.length + ' objetos');
        filas.forEach((f, i) => cols.forEach((c, j) => { const v = valor(f, c); if (!l[i] || l[i][c.clave] !== v) nota(i, j, v, l[i] && l[i][c.clave]); }));
      }
    } catch (e) { dif.push({ fila: 0, columna: '', esperado: 'un archivo legible', leido: String(e.message || e) }); }
    return { ok: dif.length === 0, filas: leidas, columnas: cols.length, celdas: leidas * cols.length, diferencias: dif };
  };

  /* ───────────── todo junto: lo que descarga el botón ───────────── */
  N.nombreArchivo = (alcance, formato) => 'pedidos-' + ({ todo: 'todo', filtrado: 'filtrado', seleccion: 'seleccion' }[alcance] || alcance) + '.' + formato;
  N.MIME = {
    csv: 'text/csv;charset=utf-8', json: 'application/json;charset=utf-8',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  };
  N.genera = function (formato, filas, cols, op) {
    const o = Object.assign({ sep: ';', bom: true, fecha: 'iso', congela: true, anchos: true, sangria: 2 }, op);
    if (formato === 'csv') { const c = N.csv(filas, cols, o); return { formato, bytes: c.bytes, texto: c.texto, lineas: c.lineas, mime: N.MIME.csv }; }
    if (formato === 'json') { const t = N.json(filas, cols, o); return { formato, bytes: N.utf8(t), texto: t, mime: N.MIME.json }; }
    return { formato, bytes: N.xlsx(filas, cols, o), mime: N.MIME.xlsx };
  };
  N.peso = function (n) {
    if (n < 1000) return n + ' B';
    const k = n / 1024;
    return (k < 10 ? (Math.round(k * 10) / 10).toString().replace('.', ',') : String(Math.round(k))) + ' KB';
  };

  raiz.FardoNucleo = N;
  if (typeof module !== 'undefined' && module.exports) module.exports = N;
})(typeof window !== 'undefined' ? window : globalThis);
