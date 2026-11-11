/* =====================================================================
   Horma · Moxen
   Un onboarding que personaliza: eliges tu rol y lo que vas a usar, y la vista previa del espacio de trabajo se arma en
   vivo con lo que vas a necesitar, como una horma que toma la forma del pie.

   · A la izquierda, cuatro roles (uno solo, con flechas) y seis usos (los que quieras). A la derecha, la maqueta de la
     app: barra lateral y paneles. Cada rol y cada uso aportan sus piezas: «Publicar versiones» añade «Despliegues» a la
     barra lateral y un panel; el rol de Desarrollo trae «Repositorios», «Cambios abiertos» y «Compilaciones».
   · Cada cambio es una reconciliación con FLIP: las piezas que se quedan vuelan a su nuevo sitio con resorte (una Web
     Animation de `transform` desde la diferencia entre antes y después), las que se van se desvanecen como fantasmas y
     las nuevas entran escalando. La plantilla sugerida de la cabecera y el saludo cambian con el rol.
   · Un HILO une la elección con lo que aportó: una curva de Bézier que se dibuja desde la ficha elegida hasta la pieza
     nueva (con un punto al llegar y un pulso en la pieza) y se apaga después. Es un trazo SVG con stroke-dashoffset.
   · «Empezar» hace crecer la maqueta hasta llenar la pantalla (un resorte sobre posición, tamaño y radio) y volverse la
     app: el panel de preguntas se aparta, un ✓ arcilla se dibuja en el centro y vuela hasta la insignia «Listo» de la
     barra. «Cambiar preferencias» (o Esc) la devuelve a su sitio con las elecciones intactas; «Borrar elecciones» deja
     la maqueta en blanco.
   · Accesible: los roles son un radiogrupo con flechas, los usos son botones con `aria-pressed`, la maqueta es decorativa
     y lo que cambia se anuncia en una zona de estado; con movimiento reducido no hay hilos ni vuelos: todo cambia de golpe.

   Montaje (se inicia solo sobre [data-horma]):
     const h = Horma(document.querySelector('[data-horma]'), {
       alElegir: ({ rol, usos }) => {},      // cada vez que cambian las elecciones (rol: 'dev'|'dis'|'prod'|'sop'|null)
       alEmpezar: ({ rol, usos }) => {},     // al pulsar «Empezar»
     });
     h.rol('dev');  h.uso('medir');  h.empieza();  h.vuelve();  h.borra();
   Los roles y los usos salen de ROLES y USOS (qué accesos y qué paneles aporta cada uno) y los paneles, de PANELES: cada uno
   es un trozo de HTML dentro de un marco de 108 px. Para usar los tuyos, cambia esas tres tablas; el resto no sabe qué
   piezas hay. Los colores salen de las variables --hm-* de horma.css (--hm-arcilla es la que importa). Todo es
   determinista: sin Date ni azar; el tiempo es de requestAnimationFrame y setTimeout, los resortes son curvas `linear()` y
   lo que se limpia al terminar una animación va con un setTimeout, nunca con `onfinish`. Sin dependencias.
   ===================================================================== */
(function () {
  'use strict';

  const mq = matchMedia('(prefers-reduced-motion: reduce)');
  const quieto = () => mq.matches;
  const h = (tag, clase, texto) => { const e = document.createElement(tag); if (clase) e.className = clase; if (texto != null) e.textContent = texto; return e; };
  const anima = (el, kf, op) => (quieto() || !el.animate) ? null : el.animate(kf, op);

  /* Un resorte convertido en curva `linear()` de CSS (y de Web Animations): devuelve la curva y lo que dura. */
  const APOYA = !!(window.CSS && CSS.supports && CSS.supports('transition-timing-function', 'linear(0, 1)'));
  function muelle(k, c) {
    const pts = [0];
    let x = 0, v = 0, t = 0;
    while (t < 3) {
      v += (k * (1 - x) - c * v) / 240; x += v / 240; t += 1 / 240;
      pts.push(x);
      if (t > .15 && Math.abs(1 - x) < .001 && Math.abs(v) < .01) break;
    }
    const n = 40, out = [];
    for (let i = 0; i < n + 1; i++) out.push(pts[Math.round(i / n * (pts.length - 1))].toFixed(4));
    out[n] = '1';
    return { curva: 'linear(' + out.join(', ') + ')', ms: Math.round(t * 1000) };
  }
  const R1 = APOYA ? muelle(280, 21) : { curva: 'cubic-bezier(.34, 1.4, .64, 1)', ms: 520 };   // las piezas
  const R2 = APOYA ? muelle(150, 19) : { curva: 'cubic-bezier(.3, 1.15, .5, 1)', ms: 780 };    // la maqueta que llena la pantalla
  const R3 = APOYA ? muelle(380, 22) : { curva: 'cubic-bezier(.34, 1.5, .64, 1)', ms: 440 };   // el sello, la ficha

  /* =====================================================================
     Las tablas: qué aporta cada rol y cada uso
     ===================================================================== */
  const IC = {
    inicio: '<path d="M2.500 7.500 8 3l5.500 4.500V13a.8.8 0 0 1-.8.8H3.300a.8.8 0 0 1-.8-.8Z"/>',
    equipo: '<circle cx="6" cy="6" r="2.200"/><circle cx="11" cy="7" r="1.700"/><path d="M2.200 13c.3-2.100 1.800-3.300 3.800-3.300s3.500 1.200 3.800 3.300M10 10.200c1.700-.2 3 .7 3.500 2.600"/>',
    ajustes: '<circle cx="8" cy="8" r="2.200"/><path d="M8 2.200v1.600M8 12.200v1.600M2.200 8h1.600M12.200 8h1.600M3.900 3.900l1.100 1.100M11 11l1.100 1.100M12.100 3.900 11 5M5 11l-1.100 1.100"/>',
    repos: '<circle cx="4.500" cy="4" r="1.500"/><circle cx="4.500" cy="12" r="1.500"/><circle cx="11.500" cy="6.500" r="1.500"/><path d="M4.500 5.500v5M11.500 8c0 2-2 2.500-5.500 3"/>',
    biblioteca: '<path d="M3 3.500h3.200c1 0 1.800.8 1.800 1.800v7.500c0-.8-.7-1.300-1.500-1.300H3ZM13 3.500H9.800C8.800 3.500 8 4.300 8 5.300v7.500c0-.8.7-1.300 1.500-1.300H13Z"/>',
    ruta: '<path d="M4 14V2.500M4 3h8l-1.800 3L12 9H4"/>',
    casos: '<path d="M4 4h8a1.200 1.200 0 0 1 1.200 1.200v4.600A1.200 1.200 0 0 1 12 11H8.500L5.500 13.200V11H4a1.200 1.200 0 0 1-1.200-1.200V5.200A1.200 1.200 0 0 1 4 4Z"/>',
    revisiones: '<circle cx="8" cy="8" r="5.500"/><path d="m5.500 8.200 1.800 1.800 3.200-3.600"/>',
    despliegues: '<path d="M8 13V3.500M4.500 7 8 3.500 11.500 7M3 13.500h10"/>',
    lienzos: '<rect x="2.500" y="3" width="11" height="10" rx="1.800"/><path d="M2.500 6.500h11M6 6.500V13"/>',
    tareas: '<path d="m3 4.500 1.200 1.200L6.200 3.500M3 9.500l1.200 1.200 2-2.200M8.500 4.800h4.500M8.500 9.800h4.500"/>',
    bandeja: '<path d="M2.500 9h3.300l.7 1.700h3l.7-1.700h3.300M3.500 3h9l1 6v3.200a.8.800 0 0 1-.8.800H3.300a.8.8 0 0 1-.8-.8V9Z"/>',
    metricas: '<path d="M3 13V8M6.500 13V4M10 13V9.500M13.500 13V6"/>',
  };
  const NAV = {
    inicio: 'Inicio', equipo: 'Equipo', ajustes: 'Ajustes', repos: 'Repositorios', biblioteca: 'Biblioteca', ruta: 'Hoja de ruta', casos: 'Casos',
    revisiones: 'Revisiones', despliegues: 'Despliegues', lienzos: 'Lienzos', tareas: 'Tareas', bandeja: 'Bandeja', metricas: 'Métricas',
  };

  const barras = (v, cap) => '<div class="fig barras">' + v.map((x, i) => '<i style="height:' + x + '%"' + (i === v.length - 1 ? ' class="hoy"' : '') + '></i>').join('') + '</div><small>' + cap + '</small>';
  const num = (n, cap, extra) => '<div class="fig num"><strong>' + n + '</strong>' + (extra || '') + '</div><small>' + cap + '</small>';
  const lista = filas => '<div class="fig lista">' + filas.map(f => '<p><i class="d' + (f[2] ? ' ' + f[2] : '') + '"></i><span>' + f[0] + '</span><em>' + f[1] + '</em></p>').join('') + '</div>';
  const prog = filas => '<div class="fig prog">' + filas.map(f => '<p><span>' + f[0] + '</span><u><s style="width:' + f[1] + '%"></s></u></p>').join('') + '</div>';
  const tiles = (clase, cap) => '<div class="fig tiles ' + clase + '"><i></i><i></i><i></i></div><small>' + cap + '</small>';
  const linea = (pts, cap, extra) => {
    const w = 118, p = pts.map((y, i) => (i ? 'L' : 'M') + (i * w / (pts.length - 1)).toFixed(1) + ' ' + (26 - y * 22).toFixed(1)).join(' ');
    return '<div class="fig num"><svg class="lin" viewBox="0 0 118 28" aria-hidden="true"><path class="a" d="' + p + ' L118 28 L0 28Z"/><path d="' + p + '"/></svg>' + (extra || '') + '</div><small>' + cap + '</small>';
  };
  const checks = filas => '<div class="fig lista">' + filas.map(f => '<p><i class="ck' + (f[1] ? ' ok' : '') + '"></i><span>' + f[0] + '</span></p>').join('') + '</div>';
  const matriz = () => '<div class="fig matriz"><i style="left:18%;top:62%"></i><i style="left:64%;top:22%" class="g"></i><i style="left:38%;top:30%"></i><i style="left:78%;top:68%"></i></div><small>Esfuerzo frente a impacto</small>';

  const PANELES = {
    prs: { t: 'Cambios abiertos', h: lista([['Ajusta el límite de peticiones', '2 h'], ['Corrige el foco del menú', '5 h'], ['Actualiza las plantillas', '1 d']]) },
    builds: { t: 'Compilaciones', h: barras([42, 58, 50, 72, 64, 82, 60], '3 min 12 s de media') },
    versiones: { t: 'Versiones', h: tiles('t1', '3 propuestas por revisar') },
    comentarios: { t: 'Comentarios', h: lista([['Margen del botón', 'abierto', 'a'], ['Contraste del título', 'abierto', 'a'], ['Icono del menú', 'listo']]) },
    ruta: { t: 'Hoja de ruta', h: prog([['Base', 86], ['Beta', 52], ['Lanzamiento', 18]]) },
    prioridades: { t: 'Prioridades', h: matriz() },
    casos: { t: 'Casos abiertos', h: num('18', '4 sin responder') },
    respuesta: { t: 'Tiempo de respuesta', h: num('1 h 20', 'mediana de hoy') },
    revisiones: { t: 'Por revisar', h: lista([['Rama «filtros»', 'hoy', 'a'], ['Rama «menú»', 'ayer']]) },
    despliegues: { t: 'Despliegues', h: lista([['v2.4 · producción', 'hoy', 'ok'], ['v2.5 · preparación', 'mañana']]) },
    lienzos: { t: 'Lienzos', h: tiles('t2', '4 pantallas en curso') },
    tareas: { t: 'Tareas de hoy', h: checks([['Revisar accesos', true], ['Actualizar la guía', false], ['Responder al equipo', false]]) },
    bandeja: { t: 'Bandeja', h: num('7', 'mensajes nuevos') },
    metricas: { t: 'Uso semanal', h: linea([.3, .5, .42, .66, .6, .84, .78], 'últimos 7 días', '<b class="sube">+8 %</b>') },
  };
  const ROLES = {
    dev: { nombre: 'Desarrollo', espacio: 'Espacio de desarrollo', plantilla: 'Equipo de ingeniería', nav: ['repos'], paneles: ['prs', 'builds'] },
    dis: { nombre: 'Diseño', espacio: 'Espacio de diseño', plantilla: 'Estudio de diseño', nav: ['biblioteca'], paneles: ['versiones', 'comentarios'] },
    prod: { nombre: 'Producto', espacio: 'Espacio de producto', plantilla: 'Equipo de producto', nav: ['ruta'], paneles: ['ruta', 'prioridades'] },
    sop: { nombre: 'Soporte', espacio: 'Espacio de soporte', plantilla: 'Mesa de ayuda', nav: ['casos'], paneles: ['casos', 'respuesta'] },
  };
  const USOS = {
    codigo: { nombre: 'Revisar código', nav: 'revisiones', panel: 'revisiones' },
    versiones: { nombre: 'Publicar versiones', nav: 'despliegues', panel: 'despliegues' },
    pantallas: { nombre: 'Diseñar pantallas', nav: 'lienzos', panel: 'lienzos' },
    tareas: { nombre: 'Gestionar tareas', nav: 'tareas', panel: 'tareas' },
    atender: { nombre: 'Atender usuarios', nav: 'bandeja', panel: 'bandeja' },
    medir: { nombre: 'Medir uso', nav: 'metricas', panel: 'metricas' },
  };
  const svgIco = k => '<svg viewBox="0 0 16 16" aria-hidden="true">' + (IC[k] || IC.inicio) + '</svg>';

  /* =====================================================================
     El montaje
     ===================================================================== */
  function Horma(raiz, op) {
    op = op || {};
    const q = s => raiz.querySelector(s);
    const izq = q('[data-izq]'), slot = q('[data-slot]'), maq = q('[data-maq]'), hilos = q('[data-hilos]');
    const roles = q('[data-roles]'), usos = q('[data-usos]'), nav = q('[data-nav]'), grid = q('[data-grid]'), vacio = q('[data-vacio]');
    const saludo = q('[data-saludo]'), saludo2 = q('[data-saludo2]'), plantilla = q('[data-plantilla-t]'), anuncio = q('[data-anuncio]');
    const sello = q('[data-sello]'), ok = q('[data-ok]'), cambiar = q('[data-cambiar]');
    const btnEmpezar = q('[data-empezar]'), btnBorrar = q('[data-borrar]');
    const botonesRol = [...roles.querySelectorAll('[data-rol]')], botonesUso = [...usos.querySelectorAll('[data-uso]')];
    const E = { rol: null, usos: [], app: false, ocupado: false };
    let tPlantilla = 0, tSello = [];

    raiz.style.setProperty('--hm-r1', R1.curva); raiz.style.setProperty('--hm-r2', R2.curva); raiz.style.setProperty('--hm-r3', R3.curva);

    /* ---------- las piezas: crear, reconciliar con FLIP ---------- */
    function creaNav(k) {
      const e = h('div', 'hm-ni'); e.dataset.k = k; e.innerHTML = svgIco(k) + '<span>' + NAV[k] + '</span>';
      if (k === 'inicio') e.classList.add('act');
      if (k === 'ajustes') e.classList.add('abajo');
      return e;
    }
    function creaPanel(k) {
      const p = PANELES[k], e = h('div', 'hm-w'); e.dataset.k = k;
      e.innerHTML = '<header>' + p.t + '</header>' + p.h;
      return e;
    }
    /* Pone `cont` con los hijos de `claves` (en ese orden): los que ya estaban vuelan a su sitio, los nuevos entran
       escalando y los que sobran se van como fantasmas (una copia fija que se desvanece). Devuelve los nuevos. */
    function reconcilia(cont, claves, crea, entrada) {
      const actuales = new Map([...cont.children].filter(e => e.dataset.k).map(e => [e.dataset.k, e]));
      const antes = new Map();
      actuales.forEach((e, k) => antes.set(k, e.getBoundingClientRect()));
      actuales.forEach((e, k) => {
        if (claves.indexOf(k) >= 0) return;
        const r = antes.get(k);
        e.remove(); actuales.delete(k);
        if (quieto()) return;
        const g = e.cloneNode(true);
        g.removeAttribute('data-k'); g.classList.add('fantasma');
        g.style.cssText = 'position:fixed;left:' + r.left + 'px;top:' + r.top + 'px;width:' + r.width + 'px;height:' + r.height + 'px;margin:0;z-index:7;pointer-events:none;';
        raiz.append(g);
        anima(g, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.86)' }], { duration: 260, easing: 'ease-in', fill: 'forwards' });
        setTimeout(() => g.remove(), 300);
      });
      const nuevos = [];
      let ref = cont.firstElementChild;
      claves.forEach(k => {
        let e = actuales.get(k);
        if (!e) { e = crea(k); nuevos.push(e); }
        if (e === ref) ref = ref.nextElementSibling; else cont.insertBefore(e, ref);
      });
      const despues = new Map();
      claves.forEach(k => despues.set(k, cont.querySelector(':scope > [data-k="' + k + '"]').getBoundingClientRect()));
      nuevos.forEach(e => despues.set(e.dataset.k, e.getBoundingClientRect()));
      if (quieto()) return nuevos;
      claves.forEach(k => {
        const e = cont.querySelector(':scope > [data-k="' + k + '"]'), a = antes.get(k), d = despues.get(k);
        if (!a) return;
        const dx = a.left - d.left, dy = a.top - d.top;
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
        anima(e, [{ transform: 'translate(' + dx + 'px, ' + dy + 'px)' }, { transform: 'none' }], { duration: R1.ms, easing: R1.curva });
      });
      nuevos.forEach((e, i) => {
        anima(e, entrada === 'nav' ? [{ opacity: 0, transform: 'translateX(-16px) scale(.94)' }, { opacity: 1, transform: 'none' }] : [{ opacity: 0, transform: 'translateY(18px) scale(.84)' }, { opacity: 1, transform: 'none' }],
          { duration: R1.ms, delay: 60 + i * 80, easing: R1.curva, fill: 'backwards' });
        if (entrada === 'nav') anima(e, [{ backgroundColor: 'rgba(196, 106, 63, .3)' }, { backgroundColor: 'rgba(196, 106, 63, 0)' }], { duration: 1100, delay: 200 + i * 80, easing: 'ease-out' });
      });
      return nuevos;
    }

    /* ---------- el hilo que une una elección con lo que aportó ---------- */
    const NS = 'http://www.w3.org/2000/svg';
    /* los hilos viejos se apagan en cuanto nace otro lote: así nunca se amontonan */
    function apagaHilos(rapido) {
      hilos.querySelectorAll(':scope > g').forEach(g => {
        if (g.dataset.apagado) return;
        g.dataset.apagado = '1';
        g.getAnimations().forEach(a => a.cancel());
        if (quieto() || rapido) { g.remove(); return; }
        anima(g, [{ opacity: 1 }, { opacity: 0 }], { duration: 220, fill: 'forwards' });
        setTimeout(() => g.remove(), 240);
      });
    }
    function hilo(src, dst, retardo) {
      if (quieto()) return;
      const sr = raiz.getBoundingClientRect(), a = src.getBoundingClientRect(), b = dst.getBoundingClientRect();
      const apilado = matchMedia('(max-width: 900px)').matches;
      let x1, y1, x2, y2, d;
      if (apilado) {
        x1 = a.left + a.width / 2 - sr.left; y1 = a.bottom - sr.top; x2 = b.left + Math.min(b.width / 2, 40) - sr.left; y2 = b.top - sr.top;
        const dy = Math.max(40, (y2 - y1) * .5);
        d = 'M' + x1 + ' ' + y1 + ' C' + x1 + ' ' + (y1 + dy) + ' ' + x2 + ' ' + (y2 - dy) + ' ' + x2 + ' ' + y2;
      } else {
        x1 = a.right - sr.left; y1 = a.top + a.height / 2 - sr.top; x2 = b.left - sr.left; y2 = b.top + Math.min(b.height / 2, 28) - sr.top;
        const dx = Math.max(60, Math.abs(x2 - x1) * .5);
        d = 'M' + x1 + ' ' + y1 + ' C' + (x1 + dx) + ' ' + y1 + ' ' + (x2 - dx) + ' ' + y2 + ' ' + x2 + ' ' + y2;
      }
      const g = document.createElementNS(NS, 'g'), p = document.createElementNS(NS, 'path'), c0 = document.createElementNS(NS, 'circle'), c1 = document.createElementNS(NS, 'circle');
      p.setAttribute('d', d); p.setAttribute('class', 'hilo');
      c0.setAttribute('cx', x1); c0.setAttribute('cy', y1); c0.setAttribute('r', 4); c0.setAttribute('class', 'hilo-p');
      c1.setAttribute('cx', x2); c1.setAttribute('cy', y2); c1.setAttribute('r', 5); c1.setAttribute('class', 'hilo-p');
      g.append(p, c0, c1); hilos.append(g);
      const L = p.getTotalLength();
      p.style.strokeDasharray = L; p.style.strokeDashoffset = L;
      const dur = 620;
      anima(c0, [{ opacity: 0, transform: 'scale(.2)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 260, delay: retardo, easing: 'ease-out', fill: 'both' });
      p.animate([{ strokeDashoffset: L }, { strokeDashoffset: 0 }], { duration: dur, delay: retardo + 80, easing: 'cubic-bezier(.55, .05, .2, 1)', fill: 'forwards' });
      anima(c1, [{ opacity: 0, transform: 'scale(.2)' }, { opacity: 1, transform: 'scale(1.25)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 420, delay: retardo + 80 + dur - 120, easing: R3.curva, fill: 'both' });
      // al llegar, la pieza da un pulso
      anima(dst, [{ boxShadow: '0 0 0 0 rgba(196, 106, 63, .6)' }, { boxShadow: '0 0 0 12px rgba(196, 106, 63, 0)' }], { duration: 800, delay: retardo + 80 + dur - 60, easing: 'ease-out' });
      anima(g, [{ opacity: 1 }, { opacity: 0 }], { duration: 420, delay: retardo + 80 + dur + 520, easing: 'ease-in', fill: 'forwards' });
      setTimeout(() => g.remove(), retardo + 80 + dur + 520 + 460);
    }

    /* ---------- lo que hay en la maqueta según las elecciones ---------- */
    function claves() {
      const r = E.rol ? ROLES[E.rol] : null;
      return {
        nav: ['inicio'].concat(r ? r.nav : [], E.usos.map(u => USOS[u].nav), ['equipo', 'ajustes']),
        paneles: (r ? r.paneles : []).concat(E.usos.map(u => USOS[u].panel)),
      };
    }
    function ponTextos() {
      const r = E.rol ? ROLES[E.rol] : null, k = claves();
      const t = r ? 'Plantilla · ' + r.plantilla : (E.usos.length ? 'Plantilla · Espacio a medida' : 'Elige un rol para ver una plantilla');
      if (!E.app) {
        saludo.textContent = r ? r.espacio : (E.usos.length ? 'Espacio a medida' : 'Tu espacio');
        saludo2.textContent = k.paneles.length ? k.paneles.length + (k.paneles.length === 1 ? ' panel' : ' paneles') + ' y ' + (k.nav.length - 3) + (k.nav.length - 3 === 1 ? ' acceso nuevo' : ' accesos nuevos') : 'Aquí verás lo que necesitas cada día.';
      }
      if (plantilla.textContent !== t) {
        clearTimeout(tPlantilla);
        const viejo = plantilla.cloneNode(true), padre = plantilla.parentNode;
        plantilla.textContent = t;
        if (!quieto()) {
          viejo.removeAttribute('data-plantilla-t'); viejo.classList.add('viejo'); padre.append(viejo);
          anima(viejo, [{ opacity: 1, transform: 'translateY(0)' }, { opacity: 0, transform: 'translateY(-60%)' }], { duration: 300, easing: 'ease-in', fill: 'forwards' });
          anima(plantilla, [{ opacity: 0, transform: 'translateY(70%)' }, { opacity: 1, transform: 'none' }], { duration: R3.ms, easing: R3.curva });
          tPlantilla = setTimeout(() => viejo.remove(), 330);
        }
      }
    }
    function actualiza(fuente) {
      const k = claves();
      const nn = reconcilia(nav, k.nav, creaNav, 'nav');
      const nw = reconcilia(grid, k.paneles, creaPanel, 'panel');
      maq.classList.toggle('esta-vacia', k.paneles.length === 0);
      ponTextos();
      apagaHilos(false);
      if (fuente) {
        const dest = nw.concat(nn).slice(0, 3);
        dest.forEach((e, i) => hilo(fuente, e, i * 140));
      }
      if (op.alElegir) op.alElegir({ rol: E.rol, usos: E.usos.slice() });
    }

    /* ---------- elegir ---------- */
    function ponRol(id, fuente) {
      if (E.ocupado) return;
      if (id === E.rol) return;
      E.rol = id;
      botonesRol.forEach(b => { const s = b.dataset.rol === id; b.setAttribute('aria-checked', s); b.tabIndex = s || (!id && b === botonesRol[0]) ? 0 : -1; });
      const r = ROLES[id];
      actualiza(fuente || botonesRol.find(b => b.dataset.rol === id));
      anunciar('Rol: ' + r.nombre + '. Se añadieron ' + r.nav.map(n => NAV[n]).join(', ') + ' a la barra lateral y los paneles ' + r.paneles.map(p => PANELES[p].t).join(' y ') + '.');
    }
    function ponUso(id, fuente) {
      if (E.ocupado) return;
      const i = E.usos.indexOf(id), activo = i < 0;
      if (activo) E.usos.push(id); else E.usos.splice(i, 1);
      botonesUso.forEach(b => b.setAttribute('aria-pressed', E.usos.indexOf(b.dataset.uso) >= 0));
      actualiza(activo ? (fuente || botonesUso.find(b => b.dataset.uso === id)) : null);
      const u = USOS[id];
      anunciar(activo ? u.nombre + ': se añadieron ' + NAV[u.nav] + ' a la barra lateral y el panel ' + PANELES[u.panel].t + '.' : u.nombre + ': se quitaron ' + NAV[u.nav] + ' y el panel ' + PANELES[u.panel].t + '.');
    }
    function borra() {
      if (E.ocupado) return;
      E.rol = null; E.usos = [];
      apagaHilos(false);
      botonesRol.forEach((b, i) => { b.setAttribute('aria-checked', 'false'); b.tabIndex = i === 0 ? 0 : -1; });
      botonesUso.forEach(b => b.setAttribute('aria-pressed', 'false'));
      actualiza(null);
      anunciar('Elecciones borradas: la vista previa vuelve a estar en blanco.');
    }
    botonesRol.forEach(b => b.addEventListener('click', () => ponRol(b.dataset.rol)));
    roles.addEventListener('keydown', e => {
      const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return;
      const act = botonesRol.findIndex(b => b === document.activeElement), i = (act + d + botonesRol.length) % botonesRol.length;
      botonesRol[i].focus(); ponRol(botonesRol[i].dataset.rol, botonesRol[i]); e.preventDefault();
    });
    botonesUso.forEach(b => b.addEventListener('click', () => ponUso(b.dataset.uso)));
    btnBorrar.addEventListener('click', borra);
    btnEmpezar.addEventListener('click', empieza);
    cambiar.addEventListener('click', vuelve);

    /* ---------- «Empezar»: la maqueta llena la pantalla y se vuelve la app ---------- */
    const px = r => ({ left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    function empieza() {
      if (E.ocupado || E.app) return;
      if (!E.rol && !E.usos.length) {
        anima(roles, [{ transform: 'none' }, { transform: 'translateX(-8px)' }, { transform: 'translateX(7px)' }, { transform: 'translateX(-4px)' }, { transform: 'none' }], { duration: 420, easing: 'ease-out' });
        anunciar('Elige un rol o algo que vayas a usar para empezar.');
        return;
      }
      E.ocupado = true; E.app = true;
      apagaHilos(true);
      const r = maq.getBoundingClientRect(), k = claves();
      maq.classList.add('fija'); Object.assign(maq.style, px(r), { borderRadius: '26px' });
      raiz.classList.add('en-app');
      saludo.textContent = 'Tu espacio está listo';
      saludo2.textContent = 'Todo se puede cambiar después, en Ajustes.';
      cambiar.tabIndex = 0; botonesRol.concat(botonesUso, [btnEmpezar, btnBorrar]).forEach(b => { b.tabIndex = -1; });
      const full = { left: 0, top: 0, width: innerWidth, height: innerHeight };
      const termina = () => {
        maq.getAnimations().forEach(a => a.cancel());
        maq.style.cssText = ''; maq.classList.remove('fija'); maq.classList.add('llena');
        E.ocupado = false; cambiar.focus({ preventScroll: true });
      };
      if (quieto()) { termina(); ok.classList.add('ver'); }
      else {
        maq.animate([Object.assign(px(r), { borderRadius: '26px' }), Object.assign(px(full), { borderRadius: '0px' })], { duration: R2.ms, easing: R2.curva, fill: 'forwards' });
        setTimeout(termina, R2.ms + 40);
        tSello.push(setTimeout(() => ponSello(), 480));
      }
      anunciar('Tu espacio está listo con ' + k.paneles.length + ' paneles. Pulsa «Cambiar preferencias» para volver.');
      if (op.alEmpezar) op.alEmpezar({ rol: E.rol, usos: E.usos.slice() });
    }
    /* el ✓ se dibuja en el centro y vuela hasta la insignia «Listo» de la barra */
    function ponSello() {
      sello.style.opacity = ''; sello.classList.remove('on'); void sello.offsetWidth; sello.classList.add('on');
      const c = 'translate(-50%, -50%)';
      anima(sello, [{ opacity: 0, transform: c + ' scale(.5)' }, { opacity: 1, transform: c + ' scale(1.06)', offset: .55 }, { opacity: 1, transform: c + ' scale(1)' }], { duration: R3.ms + 120, easing: 'ease-out', fill: 'forwards' });
      tSello.push(setTimeout(() => {
        const b = ok.getBoundingClientRect(), s = sello.querySelector('svg').getBoundingClientRect();
        const dx = (b.left + 12) - (s.left + s.width / 2), dy = (b.top + b.height / 2) - (s.top + s.height / 2);
        anima(sello, [{ opacity: 1, transform: c + ' scale(1)' }, { opacity: 1, transform: c + ' translate(' + dx + 'px, ' + dy + 'px) scale(.18)', offset: .8 }, { opacity: 0, transform: c + ' translate(' + dx + 'px, ' + dy + 'px) scale(.14)' }], { duration: 720, easing: 'cubic-bezier(.6, 0, .3, 1)', fill: 'forwards' });
        tSello.push(setTimeout(() => { ok.classList.add('ver'); sello.classList.remove('on'); sello.style.opacity = '0'; }, 640));
      }, 700));
    }
    function vuelve() {
      if (E.ocupado || !E.app) return;
      E.ocupado = true;
      const sr = slot.getBoundingClientRect();
      const r0 = { left: 0, top: 0, width: innerWidth, height: innerHeight };
      maq.classList.remove('llena'); maq.classList.add('fija'); Object.assign(maq.style, px(r0), { borderRadius: '0px' });
      tSello.forEach(clearTimeout); tSello = [];
      sello.getAnimations().forEach(a => a.cancel());
      ok.classList.remove('ver'); sello.style.opacity = '0'; sello.classList.remove('on');
      raiz.classList.remove('en-app');
      saludo.textContent = ''; ponTextosForzado();
      cambiar.tabIndex = -1;
      botonesRol.forEach(b => { b.tabIndex = b.getAttribute('aria-checked') === 'true' || (!E.rol && b === botonesRol[0]) ? 0 : -1; });
      botonesUso.concat([btnEmpezar, btnBorrar]).forEach(b => { b.tabIndex = 0; });
      E.app = false;
      const termina = () => {
        maq.getAnimations().forEach(a => a.cancel());
        maq.style.cssText = ''; maq.classList.remove('fija');
        E.ocupado = false;
        (botonesRol.find(b => b.tabIndex === 0) || btnEmpezar).focus({ preventScroll: true });
      };
      if (quieto()) termina();
      else {
        maq.animate([Object.assign(px(r0), { borderRadius: '0px' }), Object.assign(px(sr), { borderRadius: '26px' })], { duration: Math.round(R2.ms * .85), easing: R2.curva, fill: 'forwards' });
        setTimeout(termina, Math.round(R2.ms * .85) + 40);
      }
      anunciar('Vuelves a las preferencias; tus elecciones siguen ahí.');
    }
    function ponTextosForzado() { E.app = false; ponTextos(); }

    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && E.app) vuelve();
    });

    function anunciar(s) { anuncio.textContent = ''; setTimeout(() => { anuncio.textContent = s; }, 30); }

    // el estado inicial: la maqueta en blanco, con sus accesos de siempre
    reconcilia(nav, claves().nav, creaNav, null);
    maq.classList.add('esta-vacia');
    raiz.classList.add('entra');
    setTimeout(() => raiz.classList.remove('entra'), 1400);

    return {
      rol: ponRol, uso: id => ponUso(id), empieza, vuelve, borra,
      get estado() { return { rol: E.rol, usos: E.usos.slice(), app: E.app }; },
    };
  }

  document.querySelectorAll('[data-horma]').forEach(r => { r._horma = Horma(r); });
  window.Horma = Horma;
})();
