/* =====================================================================
   Compendio · el núcleo (sin DOM: corre igual en el navegador y en Node)
   Resumen extractivo, términos clave y enlaces de fragmento de texto, todo calculado aquí y sin ningún modelo.

   · Frases y palabras: `Intl.Segmenter` en español (granularidad «sentence» y «word»). El segmentador parte de más tras una
     abreviatura («p. ej.», «núm.») o ante una minúscula; esos trozos se vuelven a unir para no cortar una frase por la mitad.
   · Resumen (TextRank): cada frase es un nodo; el peso de la arista entre dos frases es el coseno de sus vectores TF-IDF (la
     raíz de cada palabra, sin tildes ni palabras vacías; el IDF sale de todas las frases del artículo, no solo de la selección).
     Sobre ese grafo se corre PageRank (amortiguación 0,85) por iteración de potencia. Las k frases con más puntuación son el
     resumen y se enseñan en el orden del texto. El grafo y las puntuaciones se devuelven enteros para poder recalcularlos fuera.
   · Términos (TF-IDF contra un corpus de fondo): la frecuencia de cada raíz en la selección (1 + ln tf) por su IDF suavizado
     en el corpus de fondo que se le pase (frases de temas ajenos), de modo que «base de datos» no puntúa por ser común y
     «diario» sí. Las secuencias de dos y tres palabras que se repiten se juntan en un solo término («diario de escritura»).
   · Explicar: para cada término busca en todo el artículo la frase que lo define: la que lo nombra antes de un verbo de
     definición («es», «consiste», «se llama»…); si no hay, la primera que lo menciona.
   · Enlaces de fragmento de texto: `base#:~:text=inicio,fin` con el inicio y el fin de la frase, lo bastante largos para
     que el inicio sea único en el artículo; `-`, `,` y `&` van codificados como pide la especificación.
   ===================================================================== */
(function (raiz, fabrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabrica(); else raiz.CompendioNucleo = fabrica();
})(this, function () {
  'use strict';

  const AMORTIGUACION = 0.85;
  const ABREVIATURAS = /(?:^|\s)(?:p\.\s?ej|núm|pág|págs|fig|cap|sr|sra|dr|dra|aprox|etc|vs|ud|uds|tel|ej)\.\s*$/i;

  /* ── palabras vacías (artículos, preposiciones, auxiliares y comodines del español) ───────────────────────────────────── */
  const VACIAS = new Set(('a al algo algun alguna algunas alguno algunos alla alli ambos ante antes aquel aquella aquellas aquello aquellos aqui asi aun aunque ' +
    'bajo bastante cada casi como con contra cual cuales cuando cuanto cuantos de del desde donde dos durante e el ella ellas ello ellos en entre era eran es esa esas ese eso esos esta estaba estan estar estas este esto estos ' +
    'fue fueron ha habia hace hacen hacer hasta hay la las le les lo los mas me mi mientras mis misma mismas mismo mismos mucha muchas mucho muchos muy nada ni no nos nosotros nuestra nuestro nuestros o otra otras otro otros para pero poco pocos por porque pues que quien quienes ' +
    'se sea sean segun ser si sido siempre sin sino sobre solo son su sus tal tambien tan tanto te tiene tienen toda todas todo todos tras tu tus un una unas uno unos usted ustedes va vamos van varias varios vez y ya yo ' +
    'puede pueden podemos puedo debe deben cuya cuyo cualquier cualquiera misma aquel cuanta ' +
    'uno dos tres cuatro cinco seis siete ocho nueve diez veces parte parecen parece forma manera cosa cosas casos caso lugar tipo ' +
    /* verbos y adverbios muy frecuentes: no dicen de qué trata un texto */
    'sera seran seria serian habra habria hubo hacia falta faltan guarda guardan deja dejan dejar queda quedan pasa pasan ocurre ocurren ocurrio llega llegan llego sirve sirven existe existen decir dice dicen ' +
    'despues luego ahora entonces ultimo ultima primer primera primero segunda segundo tercera mayor menor mejor peor nuevo nueva nuevos nuevas grande grandes pequeno pequena largo larga corto corta ' +
    'hecho hecha hechos algun cierta cierto otras mismos tener tenemos tengo hacemos conocida conocido llamadas llamada llamado llamados cuanto cuantas hacerlo hacerse ahi aca entonces dentro fuera ' +
    'demas ademas tampoco incluso nunca jamas quiza quizas apenas pronto tarde mucho todavia aun siempre cuando como mientras').split(/\s+/));
  const ENLACE = new Set(['de', 'del', 'la', 'el', 'en', 'a', 'al']);          // las que pueden ir en medio de un término («diario de escritura»)

  const sinTildes = w => w.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

  /* una raíz basta para juntar plurales y formas cercanas: quita el sufijo más largo que deje al menos cuatro letras */
  const SUFIJOS = ['amientos', 'imientos', 'amiento', 'imiento', 'aciones', 'uciones', 'adores', 'adoras', 'ancias', 'encias', 'idades', 'mente', 'acion', 'ucion', 'adora', 'ador', 'ancia', 'encia', 'ables', 'ibles', 'istas', 'idad', 'ando', 'iendo', 'ados', 'adas', 'idos', 'idas', 'aron', 'ieron', 'ado', 'ada', 'ido', 'ida', 'ores', 'ar', 'er', 'ir', 'es', 'as', 'os', 'a', 'o', 'e', 's'];
  function raiz(w) {
    if (w.length <= 4) return w;
    for (let i = 0; i < SUFIJOS.length; i++) {
      const s = SUFIJOS[i];
      if (w.length - s.length >= 4 && w.endsWith(s)) return w.slice(0, w.length - s.length);
    }
    return w;
  }

  /* ── frases y palabras ────────────────────────────────────────────────────────────────────────────────────────────── */
  let segFrases = null, segPalabras = null;
  function segmentadores() {
    if (!segFrases) {
      segFrases = new Intl.Segmenter('es', { granularity: 'sentence' });
      segPalabras = new Intl.Segmenter('es', { granularity: 'word' });
    }
  }
  /* las frases de un párrafo con su posición: [{ inicio, fin, texto }] (sin el espacio que las separa) */
  function frases(parrafo) {
    segmentadores();
    const crudas = [];
    for (const s of segFrases.segment(parrafo)) crudas.push({ inicio: s.index, fin: s.index + s.segment.length, texto: s.segment });
    const unidas = [];
    crudas.forEach(c => {
      const ant = unidas[unidas.length - 1];
      if (ant && (ABREVIATURAS.test(ant.texto) || /^[a-záéíóúñü]/.test(c.texto.trim()))) { ant.fin = c.fin; ant.texto += c.texto; } else unidas.push(c);
    });
    return unidas.map(c => {
      const t = c.texto.replace(/\s+$/, ''), lider = c.texto.length - c.texto.replace(/^\s+/, '').length;
      return { inicio: c.inicio + lider, fin: c.inicio + lider + t.length - lider, texto: t.slice(lider) };
    }).filter(c => c.texto.length);
  }
  /* las palabras de un texto, tal como están escritas */
  function palabras(texto) {
    segmentadores();
    const r = [];
    for (const s of segPalabras.segment(texto)) if (s.isWordLike) r.push({ texto: s.segment, inicio: s.index });
    return r;
  }
  /* las raíces de las palabras con contenido de una frase */
  function raices(texto) {
    return palabras(texto).map(p => sinTildes(p.texto)).filter(w => w.length >= 3 && !VACIAS.has(w) && !/^\d+$/.test(w)).map(raiz);
  }

  /* ── TF-IDF y similitud ───────────────────────────────────────────────────────────────────────────────────────────── */
  /* idf de cada raíz sobre un conjunto de frases (o de documentos): ln(1 + N / df) */
  function idfDe(listas) {
    const df = new Map();
    listas.forEach(l => new Set(l).forEach(t => df.set(t, (df.get(t) || 0) + 1)));
    const idf = new Map();
    df.forEach((n, t) => idf.set(t, Math.log(1 + listas.length / n)));
    return { idf, ancho: listas.length };
  }
  function vector(tokens, idf) {
    const tf = new Map();
    tokens.forEach(t => tf.set(t, (tf.get(t) || 0) + 1));
    const v = new Map();
    let n2 = 0;
    tf.forEach((c, t) => { const w = (1 + Math.log(c)) * (idf.idf.get(t) || Math.log(1 + idf.ancho)); v.set(t, w); n2 += w * w; });
    return { v, norma: Math.sqrt(n2) };
  }
  function coseno(a, b) {
    if (!a.norma || !b.norma) return 0;
    const [c, d] = a.v.size < b.v.size ? [a, b] : [b, a];
    let dot = 0;
    c.v.forEach((w, t) => { const x = d.v.get(t); if (x) dot += w * x; });
    return dot / (a.norma * b.norma);
  }
  /* la matriz de similitud entre las frases de la selección (n × n, diagonal en cero) */
  function grafo(textos, contexto) {
    const idf = idfDe((contexto && contexto.length ? contexto : textos).map(raices));
    const vecs = textos.map(t => vector(raices(t), idf));
    const n = textos.length, pesos = Array.from({ length: n }, () => new Array(n).fill(0));
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) pesos[i][j] = pesos[j][i] = coseno(vecs[i], vecs[j]);
    return pesos;
  }

  /* ── PageRank por iteración de potencia ───────────────────────────────────────────────────────────────────────────── */
  /* La puntuación de cada nodo de un grafo no dirigido con pesos. Un nodo sin aristas reparte su turno a todos por igual. */
  function pageRank(pesos, d) {
    d = d == null ? AMORTIGUACION : d;
    const n = pesos.length;
    if (!n) return [];
    const salida = pesos.map(f => f.reduce((s, x) => s + x, 0));
    let r = new Array(n).fill(1 / n);
    for (let it = 0; it < 200; it++) {
      let colgado = 0;
      for (let j = 0; j < n; j++) if (!salida[j]) colgado += r[j];
      const sig = new Array(n);
      for (let i = 0; i < n; i++) {
        let s = 0;
        for (let j = 0; j < n; j++) if (salida[j]) s += r[j] * pesos[j][i] / salida[j];
        sig[i] = (1 - d) / n + d * (s + colgado / n);
      }
      let delta = 0;
      for (let i = 0; i < n; i++) delta += Math.abs(sig[i] - r[i]);
      r = sig;
      if (delta < 1e-13) break;
    }
    return r;
  }

  /* Las frases de una selección, ordenadas por puntuación (de mayor a menor; a igualdad, la que va antes en el texto).
     Devuelve { orden: [índices por puntuación], puntos: [puntuación de cada frase], pesos } */
  function textRank(textos, contexto) {
    const pesos = grafo(textos, contexto), puntos = pageRank(pesos);
    /* a igualdad (con la tolerancia del error de redondeo) gana la frase que va antes en el texto */
    const orden = puntos.map((p, i) => i).sort((a, b) => (Math.abs(puntos[b] - puntos[a]) > 1e-9 ? puntos[b] - puntos[a] : a - b));
    return { orden, puntos, pesos };
  }
  /* los k elegidos, en el orden del texto */
  const elegidas = (orden, k) => orden.slice(0, k).sort((a, b) => a - b);

  /* ── términos clave ───────────────────────────────────────────────────────────────────────────────────────────────── */
  /* el corpus de fondo: una lista de textos de temas ajenos; devuelve el idf suavizado ln((N + 1) / (df + 1)) + 1 */
  function fondoDe(corpus) {
    const listas = corpus.map(raices);
    const df = new Map();
    listas.forEach(l => new Set(l).forEach(t => df.set(t, (df.get(t) || 0) + 1)));
    const N = listas.length;
    return { N, idf: t => Math.log((N + 1) / ((df.get(t) || 0) + 1)) + 1 };
  }
  /* Los términos de un conjunto de frases: [{ texto, raices, cuenta, puntos }] de mayor a menor puntuación.
     Las palabras sueltas puntúan (1 + ln tf) · idf; las secuencias repetidas puntúan por la suma de los idf de sus palabras. */
  function terminos(textos, fondo, opciones) {
    const o = Object.assign({ max: 6, minimo: null }, opciones || {});
    const filas = textos.map(t => palabras(t).map(p => ({ crudo: p.texto, base: sinTildes(p.texto) })));
    const total = filas.reduce((s, f) => s + f.length, 0);
    const minimo = o.minimo != null ? o.minimo : (total >= 70 ? 2 : 1);
    const contenido = w => w.base.length >= 3 && !VACIAS.has(w.base) && !/^\d+$/.test(w.base);
    const sueltas = new Map();                                       // raíz → { cuenta, formas }
    filas.forEach(f => f.forEach(w => {
      if (!contenido(w)) return;
      const r = raiz(w.base), e = sueltas.get(r) || { cuenta: 0, formas: new Map() };
      e.cuenta++; e.formas.set(w.base, (e.formas.get(w.base) || 0) + 1); sueltas.set(r, e);
    }));
    /* la forma más escrita de cada raíz, con su tilde (se busca en el texto, no en la versión sin tildes) */
    const bonita = (r, e) => {
      const base = Array.from(e.formas.entries()).sort((a, b) => b[1] - a[1])[0][0];
      for (const f of filas) for (const w of f) if (w.base === base) return w.crudo.toLowerCase();
      return base;
    };
    const lista = [];
    sueltas.forEach((e, r) => {
      if (e.cuenta < minimo) return;
      lista.push({ texto: bonita(r, e), raices: [r], cuenta: e.cuenta, puntos: (1 + Math.log(e.cuenta)) * fondo.idf(r), frase: false });
    });
    /* secuencias de 2 y 3 palabras: la primera y la última con contenido; en medio solo enlaces («de», «la»…) */
    const frasesN = new Map();
    filas.forEach(f => {
      for (let i = 0; i < f.length; i++) for (let n = 2; n <= 4 && i + n <= f.length; n++) {
        const tr = f.slice(i, i + n);
        if (!contenido(tr[0]) || !contenido(tr[n - 1])) continue;
        if (!tr.slice(1, -1).every(w => ENLACE.has(w.base) || contenido(w))) continue;
        if (tr.slice(1, -1).filter(w => !contenido(w)).length > 1) continue;
        const clave = tr.map(w => (contenido(w) ? raiz(w.base) : w.base)).join(' ');
        const e = frasesN.get(clave) || { cuenta: 0, texto: tr.map(w => w.crudo.toLowerCase()).join(' '), raices: tr.filter(contenido).map(w => raiz(w.base)) };
        e.cuenta++; frasesN.set(clave, e);
      }
    });
    frasesN.forEach(e => {
      if (e.cuenta < Math.max(2, minimo)) return;
      const suma = e.raices.reduce((s, r) => s + fondo.idf(r), 0);
      lista.push({ texto: e.texto, raices: e.raices, cuenta: e.cuenta, puntos: (1 + Math.log(e.cuenta)) * suma * 0.75, frase: true });
    });
    lista.sort((a, b) => (b.puntos - a.puntos) || (b.cuenta - a.cuenta) || (a.texto < b.texto ? -1 : 1));
    /* un término que ya vive dentro de otro mejor sobra: una frase dentro de otra, o una palabra que casi solo aparece en esa frase */
    const dentro = (t, e) => {
      const x = t.raices.join(' '), y = e.raices.join(' ');
      if (t.frase && e.frase) return x.indexOf(y) >= 0 || y.indexOf(x) >= 0;
      return !t.frase && e.frase && e.raices.includes(t.raices[0]) && t.cuenta <= e.cuenta + 1;
    };
    const elegidos = [];
    for (const t of lista) {
      if (elegidos.length >= o.max) break;
      if (!elegidos.some(e => dentro(t, e))) elegidos.push(t);
    }
    return elegidos;
  }

  /* ── dónde se explica un término ──────────────────────────────────────────────────────────────────────────────────── */
  const VERBOS_DEFINICION = /\b(?:es|son|se llama|se llaman|llamad[ao]s?|se conoce|se conocen|consiste|consisten|llamamos|significa|designa|sirve para|existe|se trata)\b/i;
  /* La frase que mejor explica el término: { indice, puntos } (indice -1 si ninguna lo menciona). Puntúa: menciona el término (1),
     lo nombra antes del verbo de definición («Una transacción es un grupo…») o justo después de él («La solución es el diario
     de escritura») (+4), lo nombra en la primera mitad (+1) y es la primera que lo menciona (+1). Con menos de 5 puntos no hay
     una definición de verdad, solo una mención. */
  function explicacion(termino, textos) {
    let mejor = -1, mejorP = 0, primera = true;
    textos.forEach((t, i) => {
      const toks = palabras(t).map(p => ({ r: raiz(sinTildes(p.texto)), inicio: p.inicio, fin: p.inicio + p.texto.length }));
      const util = toks.filter(x => !ENLACE.has(x.r) && !VACIAS.has(x.r));
      const k = util.findIndex((w, j) => termino.raices.every((r, m) => util[j + m] && util[j + m].r === r));
      if (k < 0) return;
      const ini = util[k].inicio, finT = util[k + termino.raices.length - 1].fin, v = VERBOS_DEFINICION.exec(t);
      let p = 1;
      if (v && ((v.index >= finT && v.index - finT <= 24) || (ini >= v.index + v[0].length && ini - (v.index + v[0].length) <= 14))) p += 4;
      if (ini < t.length * 0.5) p += 1;
      if (primera) { p += 1; primera = false; }
      if (p > mejorP) { mejorP = p; mejor = i; }
    });
    return { indice: mejor, puntos: mejorP };
  }

  /* ── enlaces de fragmento de texto ────────────────────────────────────────────────────────────────────────────────── */
  const codifica = s => encodeURIComponent(s).replace(/-/g, '%2D').replace(/'/g, '%27').replace(/\(/g, '%28').replace(/\)/g, '%29').replace(/\*/g, '%2A').replace(/!/g, '%21');
  const norma = s => s.replace(/\s+/g, ' ').trim().toLowerCase();
  /* `base#:~:text=…` para una frase. `completo` es el texto de todo el artículo: el inicio se alarga hasta ser único. */
  function enlaceFragmento(base, frase, completo) {
    const f = frase.replace(/\s+/g, ' ').trim().replace(/[.,;:]+$/, ''), pal = f.split(' ');
    if (pal.length <= 9) return base + '#:~:text=' + codifica(f);
    const texto = norma(completo || '');
    let n = 4;
    while (n < pal.length - 3 && texto.split(norma(pal.slice(0, n).join(' '))).length > 2) n++;
    const ini = pal.slice(0, n).join(' '), fin = pal.slice(-4).join(' ');
    return base + '#:~:text=' + codifica(ini) + ',' + codifica(fin);
  }
  /* lo que dice un enlace de fragmento: { inicio, fin } (decodificado), para comprobarlo contra el texto */
  function leeFragmento(url) {
    const m = /#:~:text=([^&]*)/.exec(url);
    if (!m) return null;
    const p = m[1].split(',').map(decodeURIComponent);
    return { inicio: p[0], fin: p[1] || null };
  }

  return { frases, palabras, raices, raiz, sinTildes, idfDe, grafo, pageRank, textRank, elegidas, fondoDe, terminos, explicacion, enlaceFragmento, leeFragmento, AMORTIGUACION };
});
