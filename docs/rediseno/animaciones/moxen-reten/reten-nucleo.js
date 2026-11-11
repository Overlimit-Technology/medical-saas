/* =====================================================================
   Retén · Moxen — el núcleo: armar un cuadrante de turnos que cumple las reglas y explicar por qué no se puede cuando no se puede.
   Sin pantalla y sin dependencias: sirve en el navegador (window.RetenNucleo) y en Node (module.exports), para correr las mismas
   cuentas en los dos sitios.

   El problema. Siete días, tres turnos de 8 horas (mañana 06–14, tarde 14–22, noche 22–06) y N puestos. Cada puesto hace como
   mucho UN turno al día. Reglas que se ajustan: cuántas personas necesita cada turno, las horas de descanso entre un turno y el
   siguiente, el máximo de horas por semana y las casillas marcadas como «no disponible». El cuadrante se repite cada semana: el
   descanso entre el domingo y el lunes siguiente también cuenta.

   La búsqueda (busca). Búsqueda con retroceso sobre las casillas puesto × día, con estas piezas:
     · Variable más restringida primero: se elige la franja (día, turno) con menos holgura = candidatos que aún pueden cubrirla
       menos personas que le faltan. Si la holgura es 0, todos los candidatos son forzosos y no hay rama alternativa.
     · Ramificación binaria: «este puesto hace esta franja» o «ningún puesto equivalente a él la hace». Dos puestos son
       equivalentes si sus siete casillas son idénticas (mismos turnos ya puestos, mismas posibilidades): si uno no vale, el otro
       tampoco, así que se descartan juntos y no se explora el mismo cuadrante con los puestos intercambiados.
     · Propagación del descanso: al poner un turno, a las casillas vecinas del mismo puesto se les quitan los turnos que dejarían
       menos horas de descanso que el mínimo (el día anterior y el siguiente, dando la vuelta a la semana). Al llegar al máximo de
       horas, el puesto queda sin más turnos. Todo se deshace con una pila al retroceder.
     · Cotas que cortan ramas: en cada día, para cada subconjunto de turnos, las personas que faltan no pueden superar los puestos
       que aún los admiten (condición de Hall); y en total, las que faltan no pueden superar lo que los puestos aún pueden dar.
     · El orden de prueba prefiere al puesto que ya hace ese turno el día de al lado (filas que se leen de corrido) y al que menos
       carga lleva; al reacomodar prefiere lo que ya estaba puesto.
   La búsqueda deja la traza (puso, quitó) para poder verla en cámara rápida.

   El verificador (verifica) no usa nada de lo anterior: toma el cuadrante terminado y lo repasa con horas absolutas de la semana:
   cobertura de cada franja, descanso entre cada par de turnos de un puesto (también el de la vuelta del domingo), horas por puesto
   y casillas no disponibles. Es lo que marca los ✓.

   Cuando no hay cuadrante (explica): se cuentan los turnos que hacen falta contra los que dan los puestos; se prueba, regla por
   regla, cuál de ellas, sola o con otra, es la que lo impide (se relaja y se vuelve a buscar); se busca el cuadrante más completo
   que cabe, que deja sin cubrir lo que falta (el «jueves por la noche: falta 1»), y para esa franja se dice qué impide a cada
   puesto tomarla, con hechos de ese cuadrante (no disponible, ya hace otro turno, ya tiene sus horas, o el descanso que quedaría).
   Y se prueban los alivios: el descanso, las horas o la cobertura más cercanos con los que sí hay cuadrante.

   reacomoda: si ya hay un cuadrante y cambia algo (una casilla pasa a no disponible, una regla se mueve), solo se vuelven a decidir
   las casillas que hace falta: se parte de las que dejan de cumplir y se amplía el entorno (los días vecinos, luego toda la
   semana) hasta que hay solución; lo demás se queda donde estaba.

   Uso en Node o en el navegador:
     const N = RetenNucleo;
     const m = N.crea({ cobertura: [2, 2, 1], descanso: 11, maxHoras: 40, bloq: [...] });
     const r = N.busca(m);               // { ok, tabla, nodos, retro, traza }
     N.verifica(m, r.tabla).ok;          // true
     N.csv(m, r.tabla);                  // el texto del CSV
   ===================================================================== */
(function (raiz) {
  'use strict';

  const D = 7, K = 3, DUR = 8;
  const INICIO = [6, 14, 22];
  const DIAS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
  const TURNOS = ['Mañana', 'Tarde', 'Noche'];
  const HORARIO = ['06–14', '14–22', '22–06'];
  const DIA3 = ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'];
  const LIBRE = -1;

  /* ── el modelo ─────────────────────────────────────────────────────────────────────────────── */
  function crea(o) {
    o = o || {};
    const P = o.puestos || 8;
    const cobertura = (o.cobertura || [2, 2, 1]).slice(0, K);
    const nec = o.nec ? o.nec.map(f => f.slice()) : Array.from({ length: D }, () => cobertura.slice());
    const bloq = o.bloq ? o.bloq.map(f => f.slice()) : Array.from({ length: P }, () => Array(D).fill(false));
    return { P, cobertura, nec, descanso: o.descanso == null ? 11 : o.descanso, maxHoras: o.maxHoras == null ? 40 : o.maxHoras, bloq };
  }
  const copia = m => crea({ puestos: m.P, cobertura: m.cobertura, nec: m.nec, descanso: m.descanso, maxHoras: m.maxHoras, bloq: m.bloq });
  const maxTurnos = m => Math.min(D, Math.floor(m.maxHoras / DUR + 1e-9));
  const tablaVacia = P => Array.from({ length: P }, () => Array(D).fill(LIBRE));
  const copiaTabla = t => t.map(f => f.slice());
  /* horas de descanso entre el turno `a` de un día y el turno `b` del día siguiente */
  const hueco = (a, b) => 24 + INICIO[b] - (INICIO[a] + DUR);

  /* ── la búsqueda ───────────────────────────────────────────────────────────────────────────── */
  function busca(m, o) {
    o = o || {};
    const P = m.P, N = P * D, maxT = maxTurnos(m), limite = o.limite || 90000;
    const pref = o.prefiere || null;
    const wC = o.pesoCarga == null ? 5 : o.pesoCarga, wS = o.pesoSeguido == null ? 9 : o.pesoSeguido;   // balance de horas y filas que se leen de corrido
    const sigOK = [0, 0, 0], antOK = [0, 0, 0];
    for (let a = 0; a < K; a++) for (let b = 0; b < K; b++) if (hueco(a, b) >= m.descanso) { sigOK[a] |= 1 << b; antOK[b] |= 1 << a; }

    const val = new Int8Array(N).fill(-1);          // -1 abierta; 0..2 turno puesto
    const msk = new Uint8Array(N);                  // turnos que aún admite una casilla abierta (3 bits)
    for (let p = 0; p < P; p++) for (let d = 0; d < D; d++) msk[p * D + d] = m.bloq[p][d] ? 0 : 7;
    const cnt = new Int8Array(P);                   // turnos puestos a cada puesto
    const hecho = new Int8Array(D * K);             // puestos ya asignados a cada franja
    const nec = new Int8Array(D * K);
    for (let d = 0; d < D; d++) for (let k = 0; k < K; k++) nec[d * K + k] = m.nec[d][k];
    const trail = [], asg = [], traza = [];
    let nodos = 0, retro = 0, abortado = false, nAsg = 0;
    let mejorN = -1, mejor = null, peor = null;

    const setMsk = (i, nuevo) => { if (msk[i] !== nuevo) { trail.push(i, msk[i]); msk[i] = nuevo; } };
    const poda = (j, mascara) => { if (val[j] < 0) setMsk(j, msk[j] & mascara); };
    function asigna(p, d, k, emite) {
      const i = p * D + d;
      val[i] = k; cnt[p]++; hecho[d * K + k]++; asg.push(i * 4 + k); nAsg++;
      if (emite) traza.push(0, p, d, k);
      poda(p * D + (d + 1) % D, sigOK[k]);                 // el turno de mañana no puede dejar menos descanso que el mínimo
      poda(p * D + (d + D - 1) % D, antOK[k]);             // ni el de ayer
      if (cnt[p] >= maxT) for (let dd = 0; dd < D; dd++) if (val[p * D + dd] < 0) setMsk(p * D + dd, 0);
    }
    function deshaz(tr, as) {
      while (trail.length > tr) { const v = trail.pop(); msk[trail.pop()] = v; }
      while (asg.length > as) {
        const x = asg.pop(), k = x & 3, i = x >> 2, p = (i / D) | 0, d = i % D;
        val[i] = -1; cnt[p]--; hecho[d * K + k]--; nAsg--;
        traza.push(1, p, d, k);
      }
    }
    /* las cotas: false si ya no puede haber solución desde aquí */
    function revisa() {
      let falta = 0;
      for (let d = 0; d < D; d++) {
        const av = [0, 0, 0, 0, 0, 0, 0, 0];
        for (let p = 0; p < P; p++) { const i = p * D + d; if (val[i] < 0) av[msk[i]]++; }
        const r = [0, 0, 0];
        for (let k = 0; k < K; k++) { r[k] = Math.max(0, nec[d * K + k] - hecho[d * K + k]); falta += r[k]; }
        for (let S = 1; S < 8; S++) {
          let pide = 0, hay = 0;
          for (let k = 0; k < K; k++) if (S & (1 << k)) pide += r[k];
          if (!pide) continue;
          for (let mm = 1; mm < 8; mm++) if (mm & S) hay += av[mm];
          if (pide > hay) { peor = { d, S, pide, hay }; return false; }
        }
      }
      let sup = 0;
      for (let p = 0; p < P; p++) {
        let ab = 0;
        for (let d = 0; d < D; d++) if (val[p * D + d] < 0 && msk[p * D + d]) ab++;
        sup += Math.min(maxT - cnt[p], ab);
      }
      if (falta > sup) { peor = { d: -1, S: 0, pide: falta, hay: sup }; return false; }
      return true;
    }
    const firma = p => { let s = 0; for (let d = 0; d < D; d++) { const i = p * D + d; s = s * 16 + (val[i] < 0 ? msk[i] : 8 + val[i]); } return s; };

    function rec() {
      if (++nodos > limite) { abortado = true; return false; }
      if (!revisa()) { retro++; return false; }
      // franja con menos holgura
      let bd = -1, bk = -1, bSlack = 1e9, bR = 0, bC = 0;
      for (let d = 0; d < D; d++) for (let k = 0; k < K; k++) {
        const r = nec[d * K + k] - hecho[d * K + k];
        if (r <= 0) continue;
        let c = 0;
        for (let p = 0; p < P; p++) { const i = p * D + d; if (val[i] < 0 && (msk[i] & (1 << k))) c++; }
        const slack = c - r;
        if (slack < bSlack || (slack === bSlack && r > bR)) { bSlack = slack; bd = d; bk = k; bR = r; bC = c; }
      }
      if (bd < 0) return true;                          // nadie falta en ninguna franja: hay cuadrante
      // el mejor candidato
      let bp = -1, bs = 1e9;
      for (let p = 0; p < P; p++) {
        const i = p * D + bd;
        if (val[i] >= 0 || !(msk[i] & (1 << bk))) continue;
        let s = cnt[p] * wC + p * .01;
        if (val[p * D + (bd + D - 1) % D] === bk) s -= wS;
        if (val[p * D + (bd + 1) % D] === bk) s -= wS;
        if (pref && pref[p][bd] === bk) s -= 100;
        if (s < bs) { bs = s; bp = p; }
      }
      const tr = trail.length, as = asg.length;
      asigna(bp, bd, bk, true);
      if (nAsg > mejorN) { mejorN = nAsg; mejor = Array.from(val); }
      if (rec()) return true;
      deshaz(tr, as);
      if (abortado || bSlack === 0) { if (!abortado) retro++; return false; }   // con holgura 0 no había otra rama
      // la otra rama: ni este puesto ni los equivalentes hacen esta franja
      const f = firma(bp), bit = 1 << bk;
      for (let p = 0; p < P; p++) { const i = p * D + bd; if (val[i] < 0 && (msk[i] & bit) && firma(p) === f) setMsk(i, msk[i] & ~bit); }
      retro++;
      const ok = rec();
      if (!ok) deshaz(tr, as);
      return ok;
    }

    // las casillas ya fijadas (reacomodo): se ponen sin traza
    let incons = false;
    if (o.fija) {
      for (let p = 0; p < P && !incons; p++) for (let d = 0; d < D; d++) {
        const v = o.fija[p][d];
        if (v === undefined || v === null) continue;
        const i = p * D + d;
        if (v < 0) { setMsk(i, 0); continue; }
        if (!(msk[i] & (1 << v)) || cnt[p] >= maxT) { incons = true; break; }
        asigna(p, d, v, false);
      }
      if (!incons && !o.fijaSinTraza) { /* nada */ }
    }
    const ok = !incons && rec();
    const tabla = tablaVacia(P);
    if (ok) for (let p = 0; p < P; p++) for (let d = 0; d < D; d++) tabla[p][d] = val[p * D + d];
    let parcial = null;
    if (!ok && mejor) { parcial = tablaVacia(P); for (let p = 0; p < P; p++) for (let d = 0; d < D; d++) parcial[p][d] = mejor[p * D + d]; }
    return { ok, tabla: ok ? tabla : null, parcial, imposible: !ok && !abortado, abortado, nodos, retro, traza, peor };
  }

  /* ── el verificador: nada de lo de arriba, solo el cuadrante y las horas de la semana ──────── */
  function verifica(m, t) {
    const P = m.P, fallos = { cobertura: [], descanso: [], horas: [], disponibilidad: [], formato: [] };
    const inicioAbs = (d, k) => d * 24 + INICIO[k];
    for (let p = 0; p < P; p++) for (let d = 0; d < D; d++) {
      const v = t[p] && t[p][d];
      if (!(v === -1 || v === 0 || v === 1 || v === 2)) fallos.formato.push({ p, d });
    }
    // cobertura de cada franja
    const hay = Array.from({ length: D }, () => [0, 0, 0]);
    for (let p = 0; p < P; p++) for (let d = 0; d < D; d++) if (t[p][d] >= 0) hay[d][t[p][d]]++;
    for (let d = 0; d < D; d++) for (let k = 0; k < K; k++) if (hay[d][k] < m.nec[d][k]) fallos.cobertura.push({ d, k, hay: hay[d][k], pide: m.nec[d][k] });
    // descanso entre cada par de turnos de un puesto (incluida la vuelta del domingo al lunes)
    const SEM = 7 * 24;
    let huecoMin = Infinity;
    for (let p = 0; p < P; p++) {
      const ts = [];
      for (let d = 0; d < D; d++) if (t[p][d] >= 0) ts.push({ d, k: t[p][d], ini: inicioAbs(d, t[p][d]) });
      for (let a = 0; a < ts.length; a++) for (let b = a + 1; b < ts.length; b++) {
        const A = ts[a], B = ts[b];
        const g1 = B.ini - (A.ini + DUR);                  // de A a B dentro de la semana
        const g2 = (A.ini + SEM) - (B.ini + DUR);          // de B a A en la semana siguiente
        const g = Math.min(g1, g2);
        if (g < huecoMin) huecoMin = g;
        if (g < m.descanso) fallos.descanso.push({ p, d1: A.d, k1: A.k, d2: B.d, k2: B.k, hueco: g });
      }
    }
    // horas por puesto
    const horas = [];
    for (let p = 0; p < P; p++) {
      let n = 0; for (let d = 0; d < D; d++) if (t[p][d] >= 0) n++;
      horas.push(n * DUR);
      if (n * DUR > m.maxHoras) fallos.horas.push({ p, horas: n * DUR });
    }
    // casillas marcadas como no disponibles
    for (let p = 0; p < P; p++) for (let d = 0; d < D; d++) if (m.bloq[p][d] && t[p][d] >= 0) fallos.disponibilidad.push({ p, d });
    const reglas = {};
    for (const r of ['cobertura', 'descanso', 'horas', 'disponibilidad']) reglas[r] = { ok: !fallos[r].length && !fallos.formato.length, fallos: fallos[r] };
    return { ok: Object.values(reglas).every(r => r.ok), reglas, horas, cubre: hay, huecoMin: huecoMin === Infinity ? null : huecoMin };
  }

  /* ── el CSV (y su lectura, para comprobar que lo descargado es el cuadrante) ───────────────── */
  function csv(m, t) {
    const v = verifica(m, t);
    const filas = [['Puesto'].concat(DIAS, ['Horas'])];
    for (let p = 0; p < m.P; p++) filas.push(['Puesto ' + (p + 1)].concat(t[p].map(x => x < 0 ? 'Libre' : TURNOS[x] + ' ' + HORARIO[x]), [v.horas[p] + ' h']));
    return '﻿' + filas.map(f => f.join(',')).join('\r\n') + '\r\n';
  }
  function leeCsv(texto) {
    const filas = texto.replace(/^﻿/, '').trim().split(/\r?\n/).map(l => l.split(','));
    const tabla = [];
    for (const f of filas.slice(1)) {
      const celdas = f.slice(1, 1 + D);
      tabla.push(celdas.map(c => { const k = TURNOS.findIndex(n => c.indexOf(n) === 0); return k; }));
    }
    return tabla;
  }

  /* ── reacomodar: solo lo necesario ─────────────────────────────────────────────────────────── */
  function reacomoda(m, ant, o) {
    o = o || {};
    const v = verifica(m, ant);
    const sueltas = Array.from({ length: m.P }, () => Array(D).fill(false));
    const dias = new Set();
    const toca = (p, d) => { sueltas[p][d] = true; dias.add(d); };
    for (const f of v.reglas.disponibilidad.fallos) toca(f.p, f.d);
    for (const f of v.reglas.descanso.fallos) { toca(f.p, f.d1); toca(f.p, f.d2); }
    for (const f of v.reglas.horas.fallos) for (let d = 0; d < D; d++) if (ant[f.p][d] >= 0) toca(f.p, d);
    for (const f of v.reglas.cobertura.fallos) dias.add(f.d);
    if (v.ok) return { ok: true, tabla: copiaTabla(ant), cambios: [], nivel: -1, nodos: 0, retro: 0, sueltas, traza: [] };
    let total = { nodos: 0, retro: 0 };
    for (let nivel = 0; nivel <= 3; nivel++) {
      const ancho = nivel; // días de margen a cada lado
      const libres = Array.from({ length: m.P }, () => Array(D).fill(false));
      const colum = new Set();
      dias.forEach(d => { for (let w = -ancho; w <= ancho; w++) colum.add(((d + w) % D + D) % D); });
      for (let p = 0; p < m.P; p++) for (let d = 0; d < D; d++) if (nivel === 3 || colum.has(d) || sueltas[p][d]) libres[p][d] = true;
      if (nivel === 3) for (const f of v.reglas.horas.fallos) for (let d = 0; d < D; d++) libres[f.p][d] = true;
      // las que no se sueltan se quedan como estaban
      const fija = ant.map((fila, p) => fila.map((x, d) => libres[p][d] ? undefined : x));
      // a los puestos con más horas de las permitidas se les sueltan todas
      const r = busca(m, { fija, prefiere: ant, limite: nivel === 3 ? 90000 : 6000 });
      total.nodos += r.nodos; total.retro += r.retro;
      if (r.ok) {
        const cambios = [];
        for (let p = 0; p < m.P; p++) for (let d = 0; d < D; d++) if (r.tabla[p][d] !== ant[p][d]) cambios.push({ p, d, antes: ant[p][d], ahora: r.tabla[p][d] });
        return { ok: true, tabla: r.tabla, cambios, nivel, nodos: total.nodos, retro: total.retro, sueltas: libres, traza: r.traza };
      }
      if (nivel === 3) return { ok: false, imposible: r.imposible, abortado: r.abortado, nodos: total.nodos, retro: total.retro, sueltas: libres, traza: r.traza, parcial: r.parcial, peor: r.peor };
    }
  }

  /* ── cuando no hay cuadrante: por qué, qué es lo más que cabe y qué lo arreglaría ──────────── */
  const FAM = ['descanso', 'horas', 'disponibilidad'];
  function relaja(m, fams) {
    const c = copia(m);
    if (fams.indexOf('descanso') >= 0) c.descanso = 0;
    if (fams.indexOf('horas') >= 0) c.maxHoras = D * DUR;
    if (fams.indexOf('disponibilidad') >= 0) c.bloq = tablaVacia(m.P).map(f => f.map(() => false));
    return c;
  }
  const hayCuadrante = (m, limite) => { const r = busca(m, { limite: limite || 40000 }); return r.ok; };

  /* el cuadrante con menos turnos sin cubrir: se prueban, por orden, las combinaciones de f franjas a las que se les baja una persona */
  function buscaMinima(m, f0, peorDia) {
    const sl = [];
    for (let d = 0; d < D; d++) for (let k = 0; k < K; k++) if (m.nec[d][k] > 0) {
      let libres = 0; for (let p = 0; p < m.P; p++) if (!m.bloq[p][d]) libres++;
      sl.push({ d, k, slack: libres - m.nec[d][k], pe: d === peorDia ? 0 : 1 });
    }
    sl.sort((a, b) => a.pe - b.pe || a.slack - b.slack || a.k - b.k || a.d - b.d);
    let pruebas = 0;
    for (let f = f0; f <= Math.min(5, f0 + 2); f++) {
      const combos = [];
      (function gen(ini, acc, suma) {
        if (acc.length === f) { combos.push({ ids: acc.slice(), s: suma }); return; }
        for (let i = ini; i < sl.length; i++) { acc.push(i); gen(i, acc, suma + i); acc.pop(); }
      })(0, [], 0);
      combos.sort((a, b) => a.s - b.s);
      for (const cb of combos.slice(0, 90)) {
        if (pruebas++ > 220) return null;
        const c = copia(m); let valido = true; const falt = [];
        for (const i of cb.ids) {
          const x = sl[i];
          if (c.nec[x.d][x.k] <= 0) { valido = false; break; }
          c.nec[x.d][x.k]--;
          const g = falt.find(z => z.d === x.d && z.k === x.k);
          if (g) g.n++; else falt.push({ d: x.d, k: x.k, n: 1 });
        }
        if (!valido) continue;
        const r = busca(c, { limite: 4000 });
        if (r.ok) { falt.sort((a, b) => a.d - b.d || a.k - b.k); return { tabla: r.tabla, traza: r.traza, faltan: falt }; }
      }
    }
    return null;
  }

  function explica(m) {
    const maxT = maxTurnos(m);
    // 1. las cuentas gruesas
    let pide = 0; const pidePorDia = [];
    for (let d = 0; d < D; d++) { let s = 0; for (let k = 0; k < K; k++) s += m.nec[d][k]; pidePorDia.push(s); pide += s; }
    const cap = []; let oferta = 0;
    for (let p = 0; p < m.P; p++) { let libres = 0; for (let d = 0; d < D; d++) if (!m.bloq[p][d]) libres++; const c = Math.min(maxT, libres); cap.push(c); oferta += c; }
    const gruesa = { pide, oferta, maxT, porDia: pidePorDia, puestos: m.P };
    const diaLleno = pidePorDia.findIndex(s => s > m.P);
    // 2. qué reglas lo impiden: la combinación más chica que, relajada, deja que haya cuadrante
    let culpables = null;
    const combos = [[]];
    FAM.forEach(f => combos.push([f]));
    for (let i = 0; i < FAM.length; i++) for (let j = i + 1; j < FAM.length; j++) combos.push([FAM[i], FAM[j]]);
    combos.push(FAM.slice());
    for (const cb of combos) {
      if (!cb.length) continue;
      if (hayCuadrante(relaja(m, cb), 30000)) { culpables = cb; break; }
    }
    // hay que relajar solo lo que importa: se quita de la combinación lo que no hace falta
    if (culpables && culpables.length > 1) {
      culpables = culpables.filter(f => !hayCuadrante(relaja(m, culpables.filter(g => g !== f)), 30000) ? true : false);
      if (!culpables.length) culpables = null;
    }
    // 3. el cuadrante más completo: el que deja menos turnos sin cubrir. Se prueba con 1, 2, 3… turnos de menos, empezando por las
    //    franjas del día que aprieta y por las de menos holgura; si no se encuentra a tiempo, se baja de a una persona la franja
    //    que más aprieta hasta que cabe.
    const c = copia(m);
    let faltan = [];
    let mejor = null, trazaMejor = [], intentos = 0;
    const prueba = busca(m, { limite: 90000 });                // la búsqueda completa: cuántas combinaciones hizo falta descartar
    const f0 = Math.max(1, gruesa.pide - gruesa.oferta);
    const minima = f0 <= 5 ? buscaMinima(m, f0, prueba.peor && prueba.peor.d >= 0 ? prueba.peor.d : -1) : null;
    if (minima) { mejor = minima.tabla; trazaMejor = minima.traza; faltan = minima.faltan; intentos = 99; }
    while (intentos++ < 40) {
      const r = busca(c, { limite: 30000 });
      if (r.ok) { mejor = r.tabla; trazaMejor = r.traza; break; }
      let d = -1, k = -1;
      if (r.peor && r.peor.d >= 0) {
        d = r.peor.d;
        // la franja del subconjunto que aprieta: la de más personas que faltan
        let bk = -1, bv = 0;
        for (let kk = 0; kk < K; kk++) if ((r.peor.S & (1 << kk)) && c.nec[d][kk] > bv) { bv = c.nec[d][kk]; bk = kk; }
        k = bk;
      }
      if (k < 0) {
        // la cota global: se baja la franja con más gente del turno más pedido, de los últimos días
        let bv = 0;
        for (let dd = D - 1; dd >= 0; dd--) for (let kk = 0; kk < K; kk++) if (c.nec[dd][kk] > bv) { bv = c.nec[dd][kk]; d = dd; k = kk; }
      }
      if (k < 0 || c.nec[d][k] <= 0) break;
      c.nec[d][k]--;
      const f = faltan.find(x => x.d === d && x.k === k);
      if (f) f.n++; else faltan.push({ d, k, n: 1 });
    }
    faltan.sort((a, b) => a.d - b.d || a.k - b.k);
    // 4. para la primera franja sin cubrir, qué impide a cada puesto tomarla (hechos de ese cuadrante)
    let motivos = null;
    if (mejor && faltan.length) {
      const f0 = faltan[0], t = mejor;
      motivos = [];
      for (let p = 0; p < m.P; p++) {
        let motivo, clave;
        const dn = (f0.d + 1) % D, dp = (f0.d + D - 1) % D;
        let horasP = 0; for (let d = 0; d < D; d++) if (t[p][d] >= 0) horasP++;
        if (m.bloq[p][f0.d]) { clave = 'no-disponible'; motivo = 'no disponible ese día'; }
        else if (t[p][f0.d] >= 0) { clave = 'otro-turno'; motivo = t[p][f0.d] === f0.k ? 'ya está en este turno' : 'ya hace ' + TURNOS[t[p][f0.d]].toLowerCase() + ' ese día'; }
        else if (horasP >= maxT) { clave = 'horas'; motivo = 'ya tiene sus ' + horasP * DUR + ' h'; }
        else {
          const k = f0.k;
          const prev = t[p][dp], sig = t[p][dn];
          if (prev >= 0 && hueco(prev, k) < m.descanso) { clave = 'descanso'; motivo = (hueco(prev, k) ? 'solo ' + hueco(prev, k) + ' h' : 'sin descanso') + ' tras ' + TURNOS[prev].toLowerCase() + ' del ' + DIA3[dp]; }
          else if (sig >= 0 && hueco(k, sig) < m.descanso) { clave = 'descanso'; motivo = (hueco(k, sig) ? 'solo ' + hueco(k, sig) + ' h' : 'sin descanso') + ' antes de ' + TURNOS[sig].toLowerCase() + ' del ' + DIA3[dn]; }
          else { clave = 'libre'; motivo = 'cabría, pero deja otra franja corta'; }
        }
        motivos.push({ p, clave, motivo });
      }
    }
    // 5. los alivios: lo más cercano que sí deja un cuadrante
    const alivios = [];
    if (culpables) {
      if (culpables.indexOf('descanso') >= 0) {
        for (const h of [24, 16, 12, 11, 8, 0]) { if (h >= m.descanso) continue; const c2 = copia(m); c2.descanso = h; if (hayCuadrante(c2, 30000)) { alivios.push({ regla: 'descanso', valor: h }); break; } }
      }
      if (culpables.indexOf('horas') >= 0) {
        for (let h = (Math.floor(m.maxHoras / DUR) + 1) * DUR; h <= 56; h += DUR) { const c2 = copia(m); c2.maxHoras = h; if (hayCuadrante(c2, 30000)) { alivios.push({ regla: 'horas', valor: h }); break; } }
      }
      if (culpables.indexOf('disponibilidad') >= 0) {
        // la casilla marcada del día en que falta, o la primera si no hay una concreta
        const dd = faltan.length ? faltan[0].d : -1;
        const marcas = []; for (let p = 0; p < m.P; p++) for (let d = 0; d < D; d++) if (m.bloq[p][d]) marcas.push({ p, d });
        const orden = marcas.slice().sort((a, b) => (a.d === dd ? 0 : 1) - (b.d === dd ? 0 : 1));
        for (const mk of orden) { const c2 = copia(m); c2.bloq[mk.p][mk.d] = false; if (hayCuadrante(c2, 30000)) { alivios.push({ regla: 'disponibilidad', p: mk.p, d: mk.d }); break; } }
      }
    }
    // cobertura: cuántas personas menos en ese turno, para toda la semana
    if (faltan.length) {
      const k = faltan[0].k;
      for (let n = m.cobertura[k] - 1; n >= 0; n--) { const c2 = copia(m); c2.nec = c2.nec.map(f => f.slice()); for (let d = 0; d < D; d++) c2.nec[d][k] = Math.min(c2.nec[d][k], n); if (hayCuadrante(c2, 30000)) { alivios.push({ regla: 'cobertura', k, valor: n }); break; } }
    }
    return { gruesa, diaLleno, culpables, faltan, mejor, traza: trazaMejor, motivos, alivios, prueba: { nodos: prueba.nodos, retro: prueba.retro, demostrado: prueba.imposible } };
  }

  /* ── utilidades de texto que comparten el núcleo y la pantalla ─────────────────────────────── */
  const fmtH = h => String(h).replace('.', ',');
  const minuscula = s => s.charAt(0).toLowerCase() + s.slice(1);

  const API = { D, K, DUR, INICIO, DIAS, TURNOS, HORARIO, LIBRE, crea, copia, copiaTabla, tablaVacia, maxTurnos, hueco, busca, verifica, csv, leeCsv, reacomoda, explica, relaja, fmtH, minuscula };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else raiz.RetenNucleo = API;
})(typeof window !== 'undefined' ? window : globalThis);
