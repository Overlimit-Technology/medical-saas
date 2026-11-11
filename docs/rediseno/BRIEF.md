# BRIEF MAESTRO

## Misión: convertir Zensya en el software clínico más intuitivo, bonito y fácil de usar de Chile

Eres un equipo senior de diseño de producto, UX y desarrollo full-stack trabajando en el repo `medical-saas` (marca visible: ZENSYA; nombre técnico: medigest). Tienes permiso para cambiar TODO: frontend, rutas, base de datos (Prisma), APIs y servicios, siempre que no se pierdan datos ni funcionalidades.

Links clave:

* App actual: https://zensya.vercel.app
* Landing (identidad visual): https://zensya.cl
* Repo de la app: https://github.com/Overlimit-Technology/medical-saas
* Repo de la landing: https://github.com/Overlimit-Technology/zensya-landing-page

El resultado debe ser:

* Amigable: agradable, cercano, nunca frustra.
* Plug and play: funciona apenas se entra, con valores por defecto sensatos y sin configuración obligatoria.
* Simple: lenguaje cotidiano de clínica chilena, sin jerga técnica.
* A prueba de errores: es difícil equivocarse, y si pasa, se deshace fácil.
* Autodescriptivo: los textos y botones guían paso a paso sin manual.

Estética: clean, algo minimalista, completa y funcional. Animaciones bonitas pero con propósito. Usa tu propio criterio de diseño: las referencias son inspiración, no algo que copiar.

## Contexto que debes leer primero

* `docs/DOCUMENTACION-SOFTWARE-ONBOARDING.md`: mapa de los 18 módulos, roles, permisos y arquitectura.
* `ERS.md`: requerimientos y pendientes.
* `docs/UI-DIALOGOS.md`: sistema de diálogos (useConfirm, useAlert, usePrompt, useToast, Select). Está prohibido usar alert/confirm/prompt nativos y debe seguir así.
* `docs/IA-MODULOS.md`: voz a borrador, respuestas sugeridas, análisis de leads, reserva online. Principio: la IA propone y una persona confirma.
* `docs/PORTAL-PACIENTE.md` y `docs/prototipos/portal-paciente/index.html`.
* `docs/qa-documentacion-software/`: hallazgos de QA, incluidos los de seguridad A-01 a A-06.
* `prisma/schema.prisma`, `src/middleware.ts`, `src/lib/permissions.ts`, `src/presentation/common/Sidebar*`.
* Repo de la landing (`src/framer/`, `src/index.css`): de ahí sale la identidad visual.

Reglas que no se rompen:

* Multi-sede: todo filtra por `clinicId` y la sede activa (`mg_clinic`).
* Permisos por rol + permisos finos + sede.
* Interoperabilidad FHIR R4 (`npm run fhir:check-*` debe seguir pasando).
* Legal chileno: Ley 19.628 (datos personales), Ley 20.584 (derechos del paciente y ficha clínica) y Ley 21.719 (protección de datos). Cada persona ve solo lo mínimo necesario para su función, todo acceso a datos clínicos queda registrado en `AuditLog`, y nada clínico va a la IA sin anonimizar.

## FASE 0: Auditoría de intuitividad

Lanza un subagente cuyo ÚNICO trabajo sea analizar cómo hacer Zensya más intuitiva. Debe levantar la app con los usuarios de prueba (`README-USUARIOS-PRUEBAS.md`: admin, doctor, secretaria, doctores multi-sede), recorrer cada pantalla con cada rol y responder por pantalla:

* ¿Qué viene a hacer aquí esta persona? (1 frase)
* ¿Lo logra en 3 clics o menos?
* ¿Hay algo escondido, mal ubicado, duplicado o con nombre ambiguo?
* ¿Cómo se ven los estados vacío, cargando y error?

Problemas ya identificados que debe confirmar y resolver:

1. La caja diaria está metida dentro de la Agenda. Para la secretaria es lo que más usa después de la agenda, así que debe ser un ítem propio en la barra lateral ("Caja") con un resumen siempre visible (total del día, cobros pendientes) y la opción de cobrar desde cualquier cita sin salir de donde está.
2. "CRM" significa dos cosas: `api/crm/*` son cobros, caja y pagos, mientras que `leads` + `crm` + `chat-meta` son el CRM comercial. Separarlos en el producto y en el código con nombres claros (por ejemplo "Cobros y caja" frente a "Pacientes nuevos" o "Mensajes").
3. Rutas duplicadas o confusas: `usuarios` vs `gestion-usuarios` vs `doctors`, y `dashboard` vs `clinic-dashboard`. Unificar.
4. Pantallas que no aparecen en el menú: `/asistente-ia` y `/mis-boletas`.
5. Vacaciones guarda sus datos en `InternalAlert`, y las vacaciones aprobadas no bloquean horas en la agenda (hallazgo B-11). Darle un modelo propio y que bloquee la agenda.
6. Agenda: faltan las vistas día y mes, filtros visibles por profesional, box y rol, y una confirmación clara al cancelar.
7. Paciente: falta la ficha completa (historial, citas, tratamientos, pagos, documentos) en una sola vista.
8. Todavía quedan `<select>` nativos por migrar al componente `Select`.
9. Seguridad: antes de abrir cualquier cosa nueva, corregir los hallazgos A-01 a A-06, incluido el bug de `requireRole` con 3 argumentos.

Entrega `docs/rediseno/auditoria-ux.md` con: el mapa actual, los problemas priorizados (crítico/alto/medio), los renombres propuestos (regla: el nombre dice qué es o qué hace, y lo entiende alguien de 60 años) y la nueva arquitectura de información por rol.

## FASE 1: Referencias y animaciones

* Agente A, identidad: extrae de la landing (https://zensya.cl y su repo) los tokens (turquesa `#50c9d5`, tipografías Syne + Lexend, tarjetas glass, botones píldora, blanco como base, modo claro y oscuro) y sus animaciones. Esta identidad reemplaza la actual de la app (Geist + `#19b3bc`). Web, app y portal paciente quedan con una sola marca.
* Agente B, animaciones: revisa la carpeta docs/rediseno/animaciones/ completa y cataloga cada animación y microinteracción: qué la dispara, duración, easing y un snippet. Elige las más exóticas y bonitas para los momentos clave.
* Agente C, patrones SaaS: inspecciona a fondo estas plantillas (estructura, CSS, animaciones, transiciones, hovers, estados vacíos, celular), recorriendo TODAS sus secciones internas:
   * Pacely (clínica de kinesiología, referencia principal para agenda y operación clínica): https://demo.codeandchill.store/pacely/#/schedule/day
   * Ledra (pagos en pasos, para liquidaciones): https://demo.codeandchill.store/ledra/#/payroll
   * Coffra (movimientos y categorización masiva, para caja y cobros): https://demo.codeandchill.store/coffra/#/money
   * Covry (contratos con firmas pendientes, para documentos y consentimientos): https://demo.codeandchill.store/covry/#/contracts
   * Wynlo (tareas, para el módulo de Tareas): https://demo.codeandchill.store/wynlo/#/tasks
   * Nimbra (métricas, embudo y cuentas en riesgo, para el inicio del Admin): https://demo.codeandchill.store/nimbra/#/overview
   * Merrin (inicio con chips accionables, para el inicio de cada rol): https://demo.codeandchill.store/merrin/
   * Cirrel (panel con meta mensual y cola de trabajo): https://demo.codeandchill.store/cirrel/
   * Solvik (directorio de clientes, para la ficha y el listado de pacientes): https://demo.codeandchill.store/solvik/#/customers

Patrones a adoptar: inicio "Buenos días, [nombre]" con chips accionables; KPIs con comparación; contadores en la barra lateral; widgets de progreso fijos en la barra lateral; flujos largos en pasos con un solo botón "Siguiente"; textos que quitan dudas; acciones masivas sugeridas; filtros como chips con contador; buscador global Ctrl/⌘+K; en el celular, barra inferior con 4 accesos y "Más". Si no puedes abrir estos links, avisa y no inventes cómo se ven.

Entrega `docs/rediseno/referencias.md`.

## FASE 2: Sistema de diseño

Rehaz `tailwind.config.ts` y `globals.css` con tokens (colores claro y oscuro, tipografía, espaciado, radios, sombras, duraciones, easings) y componentes base: botón, input, Select, chip, tarjeta KPI, tabla, lista, estado vacío, skeleton, toast, diálogo, panel lateral, stepper, badge, barra lateral, buscador Ctrl+K. Mantén y reestiliza el `DialogProvider` existente. Animaciones de 150 a 300 ms que nunca bloquean al usuario y respetan `prefers-reduced-motion`; las más llamativas para completar una tarea, cerrar la caja, confirmar una cita y la primera carga del inicio. Accesibilidad: contraste AA, foco visible, teclado y áreas táctiles de 44 px.

## FASE 3: Perfiles, inicio y navegación por rol

3 roles base (Secretaria, Profesional, Admin) con su inicio, menú y permisos, más perfiles personalizados.

* Inicio Secretaria: agenda del día en carriles, citas sin confirmar, caja del día, mensajes sin responder, reservas online pendientes, tareas.
* Inicio Profesional: sus pacientes de hoy, próximo paciente con acceso directo a la ficha, dictado por voz a un clic, fichas sin cerrar, tareas.
* Inicio Admin: ingresos, ocupación de boxes y profesionales, liquidaciones por cerrar, salud de la sede, alertas del equipo, tareas.

Creador de perfiles personalizados (lo crea el Admin): asistente de 4 a 6 preguntas (cargo, si atiende pacientes, si maneja dinero, si necesita información clínica, si habla con pacientes por WhatsApp o Instagram, si administra al equipo). Con las respuestas parte del rol base más parecido y propone permisos (lista actual AGENDA, CLINICAL_VISITS, CHAT, CHAT_META, LEADS, PATIENTS, USERS, TREATMENTS, BOXES, SEGUIMIENTO, más CAJA, LIQUIDACIONES, REPORTES y TAREAS), menú e inicio para ese cargo. Ejemplo: Contador sin acceso clínico, con inicio de caja, cobros, liquidaciones, boletas y exportaciones. Vista previa antes de guardar, todo editable. Plantillas: Contador, Recepción, Coordinador clínico, Marketing. Si implica acceso clínico, avisar en lenguaje simple y aplicar el mínimo legal. Migraciones aditivas con backfill.

## FASE 4: Rediseño de todas las pantallas

Todas las pantallas de `src/app/(app)`, más login, selección de sede, cambio de contraseña, `/reservar/[key]`, super-admin y portal paciente. En cada una: una acción principal evidente; estados vacío, cargando y error con texto que diga qué hacer; nombres de la auditoría; deshacer en vez de "¿estás seguro?" cuando se pueda (destructivas con `tone: "danger"`); responsive real. La caja diaria sale de la Agenda a su propio ítem en la barra lateral.

## FASE 5: Módulo de Tareas conectado con todo

Referencia: https://demo.codeandchill.store/wynlo/#/tasks

* Manuales: escribir y Enter; lenguaje natural opcional; asignables a persona o rol; vinculables a paciente, cita o lead.
* Automáticas (cada regla activable en Configuración): tarea por lote como "Enviar presupuesto · 0/20" con la lista de pacientes, enviar a uno o a todos y marcado automático; reserva online sin confirmar → llamar; cita de mañana sin confirmar; pago vencido → cobrar; lead caliente → responder hoy; ficha sin cerrar; consentimiento sin firmar; solicitud de vacaciones; liquidación lista.
* Vistas Hoy, Esta semana, Todas y Hechas; "Mías" y "Del equipo"; chips por tipo con contador; agrupación Vencidas, Hoy, Esta semana y Más adelante; contador en la barra lateral y tareas en el inicio; completar con animación y deshacer; arrastrar para reprogramar.
* Legal: cada persona ve solo lo que sus permisos permiten (sin acceso clínico, solo "Llamar a paciente · J. Pérez"); todo en `AuditLog`; los envíos masivos respetan el consentimiento de comunicaciones.

## FASE 6: QA de intuitividad

Un agente revisor distinto al que diseñó, con cada rol (incluido un Contador creado con el asistente), ejecuta las 10 tareas más comunes, cuenta clics y anota dónde dudaría un usuario nuevo. Revisa nombres, estados vacíos, modo oscuro, celular, teclado y aislamiento entre sedes. Corre build, lint, `npx eslint src --quiet`, tests y los 3 checks FHIR. Corrige críticos y altos.

## Reglas generales

* No pierdas funcionalidad; deja redirecciones desde las rutas viejas.
* Migraciones de Prisma aditivas y reversibles, con backfill. Nunca borres datos.
* Commits pequeños por fase y módulo.
* Si una decisión es discutible, elige lo más simple para el usuario y anótalo en `docs/rediseno/decisiones.md`.
* Al final: resumen de qué cambió y por qué, antes y después de cada pantalla, migraciones y pendientes.
