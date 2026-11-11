/* =====================================================================
   Vestíbulo · Moxen
   El acceso «primero el correo»: un solo campo y una sola tarjeta que, según el dominio de lo que escribes, decide
   el camino (la contraseña, un enlace, la llave de acceso o el acceso de tu organización) y se transforma en él.
   Sirve para cualquier registro o inicio de sesión que quiera preguntar una sola cosa antes de saber qué más hace falta.

   · Al escribir la arroba, el dominio se separa del resto como una PÍLDORA. El texto lo escribe un <input> de verdad
     (autocompletado del navegador, pegar, seleccionar, teclado móvil), pero con el texto transparente: justo debajo, un
     espejo pinta lo mismo (mismas medidas, sin kerning) y le pone la píldora al dominio con una sombra, para que no mueva
     ni una letra. Cuando el dominio se reconoce, un círculo con el icono del camino aparece en el campo y se enciende la
     tesela correspondiente de los «cuatro caminos».
   · Continuar (o Intro) transforma la tarjeta: el correo sube y se vuelve un CHIP editable (más bajo, redondo, con su
     lápiz), el título rueda al del camino y el botón cambia de oficio. Con una cuenta personal, el campo de contraseña se
     despliega desde debajo del correo; con un dominio de organización, el botón dice «Continuar con el acceso de tu
     organización»; con una llave de acceso, ofrece entrar con ella (y «Usar contraseña en su lugar»); sin contraseña, envía
     un enlace. Pulsar el chip (o el lápiz, o Esc) vuelve al primer paso en reversa.
   · Si la cuenta no existe, SOLO la píldora del dominio tiembla, el mensaje lo dice y el botón pasa a «Crear cuenta».
   · Al entrar, el botón se resuelve en un ✓ azul acero (se estrecha en círculo, el ✓ se dibuja y sale una onda) y el
     chip estrena su propio ✓. «Repetir» devuelve todo al principio.

   Montaje (se inicia con la llamada de index.html; el HTML de esta demo es la plantilla):
     const v = Vestibulo(document.querySelector('[data-vestibulo]'), {
       dominios: DOMINIOS,            // { 'empresa.ejemplo': { tipo: 'org' }, 'buzon.ejemplo': { llave: true }, … }
       cuentas: CUENTAS,              // los correos que ya existen (el resto ofrece «Crear cuenta»)
       minClave: 6,                   // largo mínimo de la contraseña
       alContinuar: ({ correo, camino }) => {},   // ya se sabe el camino: aquí llamas a tu API de descubrimiento
       alEntrar: ({ correo, camino }) => {},      // el botón se resolvió en ✓: aquí abres la sesión
     });
     v.escribe('hola@correo.ejemplo');  v.vuelve();  v.restablece();

   Qué cambia qué: los colores, al principio de vestibulo.css (--vs-acero es todo lo que va bien, --vs-pildora el dominio
   sin clasificar, --vs-grafito el texto y el botón). Sin dependencias; el tiempo viene de requestAnimationFrame, timers,
   Web Animations y transiciones CSS (nada de Date para animar): la página y el vídeo coinciden.
   ===================================================================== */
(function () {
  'use strict';

  const mq = matchMedia('(prefers-reduced-motion: reduce)');
  const quieto = () => mq.matches;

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

  /* ── los datos de ejemplo: dominios y cuentas genéricos ──────────── */
  const DOMINIOS = {
    'empresa.ejemplo': { tipo: 'org' },
    'estudio.ejemplo': { tipo: 'org' },
    'correo.ejemplo': { tipo: 'personal' },                 // cuenta personal con contraseña
    'buzon.ejemplo': { tipo: 'personal', llave: true },     // cuenta personal con llave de acceso
    'webmail.ejemplo': { tipo: 'personal', enlace: true },  // cuenta sin contraseña: entra con un enlace
  };
  const CUENTAS = ['hola@correo.ejemplo', 'hola@buzon.ejemplo', 'hola@webmail.ejemplo'];

  /* Los iconos de cada camino (se usan en las teselas, en el círculo del campo y en el botón). */
  const IC = {
    org: '<rect x="5" y="10.5" width="14" height="9.5" rx="2.5"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/><circle cx="12" cy="15.2" r="1.2"/>',
    clave: '<rect x="2.5" y="5.5" width="19" height="13" rx="3"/><path d="M7 14.5h10M7.5 10h.01M12 10h.01M16.5 10h.01"/>',
    llave: '<circle cx="8" cy="12" r="4"/><path d="M12 12h9M17.5 12v3.5M21 12v2.5"/>',
    enlace: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  };

  /* Lo que dice y hace la tarjeta en cada camino. */
  const CAMINOS = {
    org: { icono: 'org', titulo: 'Acceso de tu organización', sub: d => d + ' gestiona cómo entras: aquí no hace falta contraseña.', boton: 'Continuar con el acceso de tu organización', pw: false, sec: 'Usar otro correo' },
    clave: { icono: null, titulo: 'Escribe tu contraseña', sub: () => 'Encontramos tu cuenta personal. Con la contraseña entras al momento.', boton: 'Entrar', pw: true, sec: 'Usar otro correo' },
    llave: { icono: 'llave', titulo: 'Entra con tu llave de acceso', sub: () => 'Tu cuenta guarda una llave en este dispositivo: sin escribir nada.', boton: 'Entrar con tu llave de acceso', pw: false, sec: 'Usar contraseña en su lugar' },
    enlace: { icono: 'enlace', titulo: 'Te enviamos un enlace', sub: () => 'Esta cuenta no usa contraseña: te mandamos un enlace de un solo uso.', boton: 'Enviar enlace al correo', pw: false, sec: 'Usar otro correo' },
    crear: { icono: null, titulo: 'Crea tu cuenta', sub: () => 'Elige una contraseña y tu cuenta queda lista con este correo.', boton: 'Crear cuenta', pw: true, sec: 'Usar otro correo' },
  };
  const EXITO = {
    org: { titulo: 'Acceso confirmado', sub: d => 'Tu organización (' + d + ') confirmó tu identidad.' },
    clave: { titulo: 'Sesión iniciada', sub: () => 'Contraseña correcta. Ya estás dentro.' },
    llave: { titulo: 'Sesión iniciada', sub: () => 'Tu dispositivo confirmó tu identidad.' },
    enlace: { titulo: 'Enlace enviado', sub: () => 'Revisa tu correo: el enlace caduca en 15 minutos.' },
    crear: { titulo: 'Cuenta creada', sub: () => 'Ya puedes entrar con este correo.' },
  };
  const INICIO = { titulo: 'Entra o crea tu cuenta', sub: 'Escribe tu correo y te llevamos por el camino que corresponde.' };
  const PISTAS = {
    org: '<b>Organización.</b> Entrarás con el acceso de tu organización.',
    clave: '<b>Cuenta personal.</b> Entrarás con tu contraseña.',
    llave: '<b>Cuenta personal.</b> Puedes entrar con tu llave de acceso.',
    enlace: '<b>Cuenta sin contraseña.</b> Te mandamos un enlace al correo.',
  };
  const MSG0 = 'Usaremos tu correo para encontrar tu cuenta.';

  function Vestibulo(raiz, opciones) {
    const op = Object.assign({ dominios: DOMINIOS, cuentas: CUENTAS, minClave: 6, ritmo: 34, alContinuar: null, alEntrar: null }, opciones);
    const $ = (s, r) => (r || raiz).querySelector(s);
    const $$ = (s, r) => Array.from((r || raiz).querySelectorAll(s));
    const el = {
      tarjeta: $('[data-tarjeta]'), titulo: $('[data-titulo]'), sub: $('[data-sub]'), form: $('[data-form]'), campo: $('[data-campo]'),
      in: $('[data-correo]'), eco: $('[data-eco]'), loc: $('[data-loc]'), dom: $('[data-dom]'), tag: $('[data-tag]'), edita: $('[data-edita]'),
      msg: $('[data-msg]'), msgC: $('[data-msg-c]'), etqC: $('[data-etq-c]'), pwC: $('[data-pw-c]'), pw: $('[data-pw]'), clave: $('[data-clave]'),
      campoPw: $('[data-campo-pw]'), claveEtq: $('[data-clave-etq]'), ver: $('[data-ver]'), msgPw: $('[data-msg-pw]'),
      btn: $('[data-btn]'), btnIc: $('[data-btn-ic]'), btnTx: $('[data-btn-tx]'), secC: $('[data-sec-c]'), sec: $('[data-sec]'), secTx: $('[data-sec-tx]'),
      tiles: $$('[data-camino]'), repite: $('[data-repite]'), vivo: $('[data-vivo]'), prueba: $('[data-prueba]'),
    };
    const EASE = muelle(330, 21);
    raiz.style.setProperty('--vs-muelle', muelle(380, 17));
    const CURVA = 'cubic-bezier(.22, 1, .36, 1)';

    let fase = 'correo', camino = null, noExiste = false, timers = [], anims = [], msgActual = '', pistaActual = null;
    const tarda = (f, ms) => { const id = setTimeout(f, quieto() ? 0 : ms); timers.push(id); return id; };
    const limpia = () => { timers.forEach(clearTimeout); timers = []; };
    const anima = (nodo, kf, o) => { const a = nodo.animate(kf, o); anims.push(a); a.onfinish = () => { const i = anims.indexOf(a); if (i > -1) anims.splice(i, 1); }; return a; };
    const cancelaAnims = () => { anims.forEach(a => { try { a.cancel(); } catch (e) { /* ya terminó */ } }); anims = []; };
    const anuncia = t => { el.vivo.textContent = ''; setTimeout(() => { el.vivo.textContent = t; }, 30); };
    const esTactil = () => matchMedia('(hover: none)').matches;

    /* ── un texto que rueda: sale hacia arriba y el nuevo entra desde abajo ── */
    function rueda(nodo, texto, html) {
      const s = nodo.firstElementChild || nodo;
      const g = nodo.__g = (nodo.__g || 0) + 1;
      const pon = () => { if (html) s.innerHTML = texto; else s.textContent = texto; };
      s.getAnimations().forEach(a => a.cancel());
      if (quieto()) { pon(); return; }
      const a = s.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-8px)' }], { duration: 150, easing: 'ease-in', fill: 'forwards' });
      anims.push(a);
      a.onfinish = () => {
        if (g !== nodo.__g) return;
        pon(); a.cancel();
        anima(s, [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 560, easing: EASE });
      };
    }
    const sacude = nodo => { if (!quieto()) anima(nodo, [{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(5px)' }, { transform: 'translateX(-4px)' }, { transform: 'translateX(2px)' }, { transform: 'translateX(0)' }], { duration: 440, easing: CURVA }); };

    /* ── lo que se entiende de lo escrito ────────────────────────────── */
    function analiza() {
      const v = el.in.value.trim(), i = v.indexOf('@');
      const dom = i >= 0 ? v.slice(i + 1).toLowerCase() : '';
      const valido = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
      const info = op.dominios[dom] || null;
      let cam = null;
      if (valido) {
        if (info && info.tipo === 'org') cam = 'org';
        else if (op.cuentas.includes(v.toLowerCase())) cam = info && info.llave ? 'llave' : info && info.enlace ? 'enlace' : 'clave';
        else cam = 'crear';
      }
      // la pista que da solo el dominio, antes de pulsar Continuar
      const pista = info ? (info.tipo === 'org' ? 'org' : info.llave ? 'llave' : info.enlace ? 'enlace' : 'clave') : null;
      return { v, dom, valido, info, cam, pista };
    }

    function setMsg(html) {
      if (html === msgActual) return;
      msgActual = html;
      el.msg.innerHTML = html;
      if (!quieto()) el.msg.animate([{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 380, easing: CURVA });
    }
    function ponBoton(texto, icono, plano) {
      rueda(el.btnTx, texto);
      el.btnIc.innerHTML = icono ? IC[icono] : '';
      el.btn.dataset.modo = plano ? 'plano' : '';
    }
    function enciende(pista) {
      el.tiles.forEach(t => t.classList.toggle('is-encendida', fase === 'correo' && t.dataset.camino === pista));
    }

    /* ── el campo: el espejo, la píldora del dominio y la pista ───────── */
    function pinta() {
      const val = el.in.value, i = val.indexOf('@'), a = analiza();
      el.loc.textContent = i < 0 ? val : val.slice(0, i);
      el.dom.textContent = i < 0 ? '' : val.slice(i);
      el.dom.classList.toggle('is-on', i >= 0);
      el.dom.classList.toggle('is-org', i >= 0 && !!a.info && a.info.tipo === 'org');
      el.eco.scrollLeft = el.in.scrollLeft;
      if (fase !== 'correo') return;
      // el círculo con el icono del camino, y la tesela que se enciende
      if (a.pista !== pistaActual) {
        pistaActual = a.pista;
        if (a.pista) { el.tag.innerHTML = '<svg viewBox="0 0 24 24">' + IC[a.pista] + '</svg>'; }
        el.tag.classList.toggle('is-on', !!a.pista);
        enciende(a.pista);
      }
      // si se toca el correo después de «no existe», vuelve a ser Continuar
      if (noExiste) { noExiste = false; ponBoton('Continuar', null, false); }
      el.btn.setAttribute('aria-disabled', a.valido ? 'false' : 'true');
      setMsg(a.pista ? PISTAS[a.pista] : MSG0);
    }
    el.in.addEventListener('input', pinta);
    el.in.addEventListener('change', pinta);
    el.in.addEventListener('scroll', () => { el.eco.scrollLeft = el.in.scrollLeft; });
    el.in.addEventListener('animationstart', e => { if (e.animationName === 'vs-autofill') pinta(); });     // el autocompletado del navegador
    el.in.addEventListener('keyup', () => { el.eco.scrollLeft = el.in.scrollLeft; });

    /* ── la tarjeta se transforma en el camino ───────────────────────── */
    function muestraCamino(cam, a) {
      const C = CAMINOS[cam];
      rueda(el.titulo, C.titulo);
      rueda(el.sub, C.sub(a.dom));
      ponBoton(C.boton, C.icono, true);
      rueda(el.secTx, C.sec);
      el.secC.classList.remove('is-cerrado');
      const nueva = cam === 'crear';
      el.claveEtq.textContent = nueva ? 'Elige una contraseña' : 'Contraseña';
      el.clave.placeholder = nueva ? 'Mínimo ' + op.minClave + ' caracteres' : 'Tu contraseña';
      el.clave.autocomplete = nueva ? 'new-password' : 'current-password';
      abrePw(C.pw);
      el.tiles.forEach(t => { t.classList.remove('is-encendida'); t.classList.toggle('is-elegida', t.dataset.camino === (cam === 'crear' ? 'clave' : cam)); t.classList.toggle('is-apagada', t.dataset.camino !== (cam === 'crear' ? 'clave' : cam)); });
    }
    function abrePw(si) {
      el.pwC.classList.toggle('is-cerrado', !si);
      if (si) { el.pw.removeAttribute('inert'); el.pw.removeAttribute('aria-hidden'); }
      else { el.pw.setAttribute('inert', ''); el.pw.setAttribute('aria-hidden', 'true'); }
    }
    function enChip(si) {
      el.etqC.classList.toggle('is-cerrado', si);
      el.msgC.classList.toggle('is-cerrado', si);
      el.in.readOnly = si; el.in.tabIndex = si ? -1 : 0;
      el.tag.classList.remove('is-on'); if (!si) pistaActual = null;
    }

    function continuar() {
      const a = analiza();
      if (!a.valido) {
        sacude(el.campo);
        setMsg('Escribe el correo completo, con su dominio: nombre@empresa.ejemplo.');
        el.in.focus();
        anuncia('Escribe el correo completo, con su dominio.');
        return;
      }
      if (a.cam === 'crear' && !noExiste) {
        // la cuenta no existe: solo tiembla la píldora del dominio y se ofrece «Crear cuenta»
        noExiste = true;
        if (!quieto()) anima(el.dom, [{ transform: 'translateX(0)' }, { transform: 'translateX(-5px)' }, { transform: 'translateX(5px)' }, { transform: 'translateX(-4px)' }, { transform: 'translateX(3px)' }, { transform: 'translateX(-1px)' }, { transform: 'translateX(0)' }], { duration: 520, easing: CURVA });
        el.dom.classList.add('is-sin-cuenta');
        tarda(() => el.dom.classList.remove('is-sin-cuenta'), 900);
        setMsg('No encontramos ninguna cuenta con <b>' + a.v + '</b>. Puedes crearla ahora.');
        ponBoton('Crear cuenta', null, true);
        enciende(null);
        anuncia('No encontramos ninguna cuenta con ' + a.v + '. Puedes crearla.');
        return;
      }
      avanza(a.cam, a);
    }
    function avanza(cam, a) {
      a = a || analiza();
      camino = cam; fase = 'metodo'; noExiste = false;
      el.tarjeta.dataset.fase = 'metodo';
      el.btn.setAttribute('aria-disabled', 'false');
      enChip(true);
      muestraCamino(cam, a);
      anuncia(CAMINOS[cam].titulo + '. ' + CAMINOS[cam].sub(a.dom));
      if (op.alContinuar) op.alContinuar({ correo: a.v, camino: cam });
      tarda(() => { if (fase === 'metodo') (CAMINOS[cam].pw ? el.clave : el.btn).focus({ preventScroll: true }); }, 380);
    }
    function vuelve(conFoco) {
      if (fase !== 'metodo') return;
      fase = 'correo'; camino = null; noExiste = false;
      el.tarjeta.dataset.fase = 'correo';
      enChip(false);
      rueda(el.titulo, INICIO.titulo); rueda(el.sub, INICIO.sub);
      abrePw(false); el.secC.classList.add('is-cerrado');
      el.clave.value = ''; el.msgPw.textContent = '';
      el.tiles.forEach(t => t.classList.remove('is-elegida', 'is-apagada'));
      ponBoton('Continuar', null, false);
      msgActual = ''; pistaActual = null;
      pinta();
      if (conFoco !== false) { el.in.focus({ preventScroll: true }); el.in.select(); }      // seleccionado: lo que escribas lo reemplaza
      anuncia('Volviste al correo. Puedes cambiarlo.');
    }

    /* ── confirmar el camino y entrar ─────────────────────────────────── */
    function confirma() {
      const C = CAMINOS[camino];
      if (C.pw && el.clave.value.length < op.minClave) {
        sacude(el.campoPw);
        el.msgPw.textContent = 'Mínimo ' + op.minClave + ' caracteres.';
        el.clave.focus();
        anuncia('La contraseña necesita al menos ' + op.minClave + ' caracteres.');
        return;
      }
      el.msgPw.textContent = '';
      fase = 'cargando';
      el.btn.classList.add('is-carga'); el.btn.setAttribute('aria-busy', 'true');
      el.clave.readOnly = true;
      tarda(ok, quieto() ? 150 : 800);
    }
    function ok() {
      if (fase !== 'cargando') return;
      const a = analiza(), E = EXITO[camino];
      fase = 'ok';
      el.tarjeta.dataset.fase = 'ok';
      el.btn.classList.remove('is-carga'); el.btn.classList.add('is-ok'); el.btn.removeAttribute('aria-busy');
      el.btn.setAttribute('aria-label', E.titulo);
      rueda(el.titulo, E.titulo); rueda(el.sub, E.sub(a.dom));
      abrePw(false); el.secC.classList.add('is-cerrado');
      el.titulo.tabIndex = -1; el.titulo.focus({ preventScroll: true });       // el foco no se pierde al plegarse la contraseña
      anuncia(E.titulo + '. ' + E.sub(a.dom));
      if (op.alEntrar) op.alEntrar({ correo: a.v, camino });
    }
    el.form.addEventListener('submit', e => {
      e.preventDefault();
      if (el.btn.getAttribute('aria-disabled') === 'true' && fase === 'correo') { continuar(); return; }
      if (fase === 'correo') continuar();
      else if (fase === 'metodo') confirma();
    });
    // el botón deshabilitado sigue siendo pulsable para explicar qué falta
    el.btn.addEventListener('click', e => { if (fase === 'ok' || fase === 'cargando') e.preventDefault(); });

    /* ── el chip, la alternativa del camino y el ojo ──────────────────── */
    el.campo.addEventListener('pointerdown', e => {
      if (fase === 'metodo') { e.preventDefault(); vuelve(); }
      else if (fase === 'correo' && e.target !== el.in) { e.preventDefault(); el.in.focus(); }
    });
    el.edita.addEventListener('click', () => vuelve());
    el.sec.addEventListener('click', () => {
      if (fase !== 'metodo') return;
      if (camino === 'llave') { camino = 'clave'; muestraCamino('clave', analiza()); anuncia('Ahora entras con contraseña.'); tarda(() => el.clave.focus({ preventScroll: true }), 300); }
      else vuelve();
    });
    el.ver.addEventListener('click', () => {
      const ver = el.clave.type === 'password';
      el.clave.type = ver ? 'text' : 'password';
      el.ver.setAttribute('aria-pressed', ver ? 'true' : 'false');
      el.ver.setAttribute('aria-label', ver ? 'Ocultar contraseña' : 'Mostrar contraseña');
      el.clave.focus({ preventScroll: true });
    });
    el.clave.addEventListener('input', () => { if (el.msgPw.textContent) el.msgPw.textContent = ''; });
    raiz.addEventListener('keydown', e => { if (e.key === 'Escape' && fase === 'metodo') { e.preventDefault(); vuelve(); } });

    /* ── los ejemplos: escriben el correo letra a letra ───────────────── */
    function escribe(texto) {
      limpia();
      if (fase === 'ok' || fase === 'cargando') restablece(true);
      else if (fase === 'metodo') vuelve(false);
      noExiste = false;
      el.in.value = ''; pinta();
      el.in.focus({ preventScroll: true });
      if (quieto()) { el.in.value = texto; pinta(); return; }
      let i = 0;
      const paso = () => { if (i >= texto.length) return; el.in.value = texto.slice(0, ++i); pinta(); timers.push(setTimeout(paso, op.ritmo)); };
      paso();
    }
    $$('[data-ejemplo]').forEach(b => b.addEventListener('click', () => escribe(b.dataset.ejemplo)));

    /* ── repetir: todo vuelve a su sitio ──────────────────────────────── */
    function restablece(sinAviso) {
      limpia(); cancelaAnims();
      fase = 'correo'; camino = null; noExiste = false;
      el.tarjeta.dataset.fase = 'correo';
      el.btn.classList.remove('is-carga', 'is-ok'); el.btn.removeAttribute('aria-busy'); el.btn.removeAttribute('aria-label');
      enChip(false);
      el.in.value = ''; el.clave.value = ''; el.clave.readOnly = false; el.clave.type = 'password';
      el.ver.setAttribute('aria-pressed', 'false');
      el.msgPw.textContent = '';
      abrePw(false); el.secC.classList.add('is-cerrado');
      [el.titulo, el.sub, el.btnTx, el.secTx].forEach(n => { n.__g = (n.__g || 0) + 1; (n.firstElementChild || n).getAnimations().forEach(a => a.cancel()); });
      el.titulo.firstElementChild.textContent = INICIO.titulo; el.sub.firstElementChild.textContent = INICIO.sub;
      el.btnTx.textContent = 'Continuar'; el.btnIc.innerHTML = ''; el.btn.dataset.modo = '';
      el.tiles.forEach(t => t.classList.remove('is-encendida', 'is-elegida', 'is-apagada'));
      msgActual = ''; pistaActual = null;
      pinta();
      el.msg.textContent = MSG0; msgActual = MSG0;
      if (!sinAviso) anuncia('El ejemplo vuelve al principio.');
      if (document.activeElement && raiz.contains(document.activeElement) && document.activeElement !== el.repite && document.activeElement.blur) document.activeElement.blur();
    }
    el.repite.addEventListener('click', () => restablece());

    restablece(true);
    el.vivo.textContent = '';
    return { escribe, vuelve: () => vuelve(), restablece: () => restablece(), continuar };
  }

  window.Vestibulo = Vestibulo;
})();
