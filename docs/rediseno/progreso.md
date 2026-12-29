# Progreso del rediseño Zensya

Registro de las 10 sesiones del plan. Cada ejecución (manual o automática) lee este archivo antes de empezar y marca aquí su estado al terminar. Formato cuando se completa: `HECHA · sesión N · modelo · fecha`.

> **Candado:** si una sesión dice `EN CURSO` con hora de hace menos de 3 horas, otra ejecución la está haciendo: no la tomes ni empieces la siguiente.

## Estado

| # | Sesión | Estado |
|---|---|---|
| 1 | Auditoría y arquitectura | HECHA · sesión 1 · Fable 5.2 · 2026-11-11 |
| 2 | Sistema de diseño | HECHA · sesión 2 · Opus 5.5 · 2026-11-11 |
| 3 | Estructura base (barra lateral, caja, buscador, inicios) | HECHA · sesión 3 · Opus 5.5 · 2026-11-12 |
| 4 | Seguridad y rutas | HECHA · sesión 4 · Opus 5.5 · 2026-11-12 |
| 5 | Pantallas de la secretaria | HECHA · sesión 5 · Opus 5.5 · 2026-11-12 |
| 6 | Pantallas del profesional y del admin | HECHA · sesión 6 · Opus 5.5 · 2026-11-12 |
| 7 | Módulo de Tareas | HECHA · sesión 7 · Opus 5.5 · 2026-11-12 |
| 8 | Perfiles personalizados | HECHA · sesión 8 · Opus 5.5 · 2026-11-13 |
| 9 | Pantallas secundarias | HECHA · sesión 9 · Opus 5.5 · 2026-11-13 |
| 10 | QA final | HECHA · sesión 10 · Opus 5.5 · 2026-11-13 |

### Resumen de la sesión 1

- Se recorrió la app con cada rol (38 pantallas, 363 capturas) y quedó escrito qué confunde, qué está escondido y qué falla: `auditoria-ux.md`.
- Quedó decidido cómo se llamará cada cosa, qué va en el menú de cada rol, qué muestra cada Inicio y a dónde redirige cada ruta vieja: `arquitectura.md` y `decisiones.md`.
- No se tocó código de la app. Build y lint pasan igual que antes.

### Resumen de la sesión 2

- La app ya usa la identidad de zensya.cl: fuentes Syne y Lexend, turquesa #50c9d5, botones píldora; colores en claro y oscuro con contraste AA comprobado.
- Hay 20 componentes base listos en `src/presentation/ui/` y una vitrina en `/dev/design-system` para verlos funcionando (incluye las animaciones de completar tarea, cerrar caja y confirmar cita).
- Las pantallas antiguas solo cambiaron de fuente y de aspecto en diálogos y `Select`; se rediseñan desde la sesión 3. Guía: `sistema-diseno.md`; referencias: `referencias.md`.

### Resumen de la sesión 3

- Barra lateral nueva (menú por rol, contadores, tarjeta "Hoy", selector de sede, buscador `Ctrl/⌘ + K`) y barra inferior en el celular con 4 accesos + "Más". Todo sale de `src/lib/navigation.ts`.
- Todos entran a un Inicio por rol con saludo, chips de lo pendiente y datos reales; el Administrador ve ingresos, atendidos, inasistencias y ocupación comparados con el período anterior.
- La Caja tiene su propia pantalla: lista de cobros pendientes, cobrar desde cualquier lado con medio de pago y "Deshacer", ingresos, egresos y un cierre que ahora sí queda guardado (migración `20261112050000_add_payment_method_and_cash_closure`).

### Resumen de la sesión 4

- Seguridad: cada clínica tiene ahora su propio catálogo de tratamientos y precios; nadie entra por URL a pantallas que no son de su cargo (aparece "No tienes acceso" con un botón para volver); las APIs ya no entregan datos de más del profesional, responden 401/403 cuando corresponde, y solo el Administrador puede eliminar personas o dar permisos. Hay 27 tests nuevos (`npm run test:security` y `npm run test:security:unit`); los de API fallaban todos antes de corregir.
- Rutas en español con redirección desde las viejas (`/pacientes`, `/atenciones`, `/dictado`, `/interesados`, `/mensajes`, `/equipo`, `/plantillas`, `/configuracion/boxes`…). Configuración > Clínica vuelve a abrir los datos de la sede (`/configuracion/sede`).
- En el código, "Caja" (cobros y pagos) e "Interesados" (comercial) quedaron separados; las APIs viejas `api/crm/*` siguen funcionando como alias.

### Resumen de la sesión 5

- Agenda nueva: día en carriles por profesional o por box, semana y mes; filtros visibles por profesional, box y estado (con contadores); huecos libres para agendar con un toque; "En box ahora"; arrastrar para cambiar hora, profesional o box; cancelar con motivo y "Deshacer". Llegada, demora, aviso al profesional y cobro quedaron en el panel de la cita, así que `/sala-de-espera` redirige a la Agenda.
- Pacientes: búsqueda por nombre y apellido juntos, RUT, correo o teléfono, con próxima cita y última atención; ficha en una sola vista con pestañas (Resumen, Citas, Tratamientos, Pagos, Documentos e Historia clínica). Lo clínico solo lo ve el Administrador o el Profesional con atenciones, y cada lectura queda en `AuditLog`; la secretaria ve la lista de estudios sin imagen ni observación.
- Caja con historial de días anteriores; Mensajes rediseñado (sin probar con datos: falta MongoDB). 4 tests de seguridad nuevos (18 en total); todos los tests y checks FHIR pasan.

### Resumen de la sesión 6

- Profesional: "Atenciones" muestra el próximo paciente con "Atender" y "Atender y dictar", las fichas sin cerrar bien visibles y sus pacientes de hoy. El dictado por voz quedó dentro de la atención: el borrador se revisa campo por campo y solo pasa a la ficha cuando el profesional lo decide. Antes de enviar texto a la IA se borra el nombre del paciente (además de RUT, correo y teléfono).
- Administrador: Liquidaciones en 4 pasos con un solo "Siguiente"; Reportes nuevo con 6 indicadores contra el período anterior; Equipo, Boxes, Tratamientos, Sede, Plantillas e Interesados con el sistema de diseño. Interesados ya está en español.
- Seguridad: la secretaria ya no lee la consola clínica de una atención y cada apertura queda en `AuditLog`. 3 tests nuevos (21 de seguridad); todos los tests y checks FHIR pasan.

### Resumen de la sesión 7

- Tareas: se crean escribiendo y Enter ("Llamar a Juan mañana a las 10" entiende día, hora y tipo), con vistas Hoy / Esta semana / Todas / Hechas, Mías / Del equipo, chips por tipo, grupos Vencidas / Hoy / Esta semana / Más adelante, arrastrar para reprogramar y completar con ✓ y "Deshacer".
- 8 reglas automáticas que crean la tarea sola, sin duplicar, y la cierran cuando se resuelve (por ejemplo, "Confirmar citas de mañana · 6/15" se marca cita por cita al confirmar). Se encienden o apagan en Configuración > Tareas automáticas.
- Tareas por lote ("Enviar presupuesto · 0/20") que solo envían a quien aceptó comunicaciones (casilla nueva en la ficha del paciente). Contador en el menú y "Tus tareas de hoy" en cada Inicio. 20 tests nuevos (unitarios, de reglas contra la base y de API con aislamiento entre sedes).

### Resumen de la sesión 8

- Perfiles y cargos (Equipo > Perfiles y cargos): un asistente de 6 preguntas propone permisos, Inicio y menú; antes de guardar se ve "Así verá Zensya" y todo se puede editar. Plantillas listas: Contador, Recepción, Coordinador clínico y Marketing. Asignar o editar un perfil cambia los permisos de la persona al tiro, sin volver a entrar.
- Permisos nuevos Caja, Liquidaciones, Reportes y Tareas, con traspaso: nadie perdió nada (Caja a toda secretaria con Agenda, Tareas a todos). Inicio de Finanzas para el Contador y Comercial para Marketing.
- Mínimo legal: la ficha clínica solo para profesionales de salud que atienden; si se pide para otro cargo, se explica y no se da. 13 tests nuevos: el Contador recibe 403 en 7 APIs clínicas y "sin acceso" en 7 rutas, y los perfiles respetan la sede.

### Resumen de la sesión 9

- Vacaciones con tabla propia (las solicitudes antiguas se traspasaron sin borrar nada) y, cuando se aprueban, la agenda del profesional queda bloqueada esos días: no se le puede agendar ni mover citas, no aparece en la reserva online y en la Agenda su columna sale rayada "De vacaciones". Pantallas de Vacaciones del equipo y Mis vacaciones rediseñadas.
- Portal del paciente por enlace personal (se crea desde la ficha y se manda por WhatsApp): ve sus horas, las confirma o cancela hasta 2 horas antes, reserva otra y elige si quiere avisos; nada clínico. Login, elegir sede, cambiar contraseña, reserva online (con consentimiento opcional para pacientes nuevos) y Configuración según permisos con el sistema de diseño.
- Toda la app usa los colores del sistema (incluido super-admin) y no queda ningún `<select>` nativo. 9 tests nuevos (`npm run test:vacaciones` y `npm run test:portal`); todos los tests y checks FHIR pasan.

### Resumen de la sesión 10

- Un revisor independiente usó la app como persona nueva con Secretaria, Profesional, Administrador y Contador, en escritorio, celular y modo oscuro: 0 críticos (sin fugas de datos clínicos ni entre sedes), 6 altos, 11 medios y 10 bajos (`qa-final.md`).
- Se corrigieron y volvieron a probar los 6 altos (el Contador ya cobra y abre Liquidaciones, el Profesional ve la historia de sus pacientes, el chat explica cuando no está disponible, el menú del Administrador ya no queda tapado, "Agregar persona" dice qué pasó) y la mayoría de los medios (avisos por sede, modo oscuro en el menú, avisos arriba, roles y tildes). Quedan 9 medios/bajos anotados.
- Todo pasa: build, lint, `npx eslint src --quiet`, 127 tests y los 4 checks FHIR. Resumen de todo el rediseño (antes y después de cada pantalla, migraciones creadas y pendientes): `resumen-final.md`.

### Después de la sesión 10 (pendientes del QA)

- Se corrigieron los 9 medios y bajos que quedaban (horas ocupadas y choque explicado al agendar, calendario en la Agenda, RUN del personal solo para el Administrador, consulta con el motivo primero y en 24 h, "por cobrar hoy", contraste en oscuro, "Quitar de la lista", Inicio de Finanzas, campana en el celular, aviso al agendar). Decisiones D-131 a D-135. 129 tests, build, lint y FHIR pasan.

## Funciones del inventario (prompt del 2026-12-04)

Se implementan en el orden del prompt de desarrollo (inventario de funciones de Zensya, 2026-12-04). Formato: `HECHA · ID · modelo · fecha`. Las migraciones quedan aplicadas solo en la rama `dev` de Neon.

| Orden | Función | Estado |
|---|---|---|
| 0.2 | Crons: autenticación, `JobRun`, candado y hora de Chile | HECHA · 0.2 · Opus 5.5 · 2026-12-04 |
| 0.4 | PS07 · Límite de intentos de inicio de sesión | HECHA · PS07 · Opus 5.5 · 2026-12-04 |
| 0.5 | PS08 · Recuperación de contraseña del equipo | HECHA · PS08 · Opus 5.5 · 2026-12-04 |
| 0.6 | PS06 · Segundo factor (2FA) | HECHA · PS06 · Opus 5.5 · 2026-12-04 |
| 0.1 | PS09 · Cifrado de datos clínicos (parte de código) | HECHA · PS09 · Opus 5.5 · 2026-12-04 · falta cargar la clave en Vercel (bloqueado: acceso a Vercel) |
| 0.7 | PA14 · Imagenología privada | HECHA · PA14 · Opus 5.5 · 2026-12-04 · falta correr la migración de imágenes públicas en producción (con autorización) |
| 1.1 | PS12 · WhatsApp por Meta y servicio de mensajería | HECHA · PS12 · Opus 5.5 · 2026-12-04 · sin probar con un número real de Meta (bloqueado: cuenta de Meta de prueba) |
| 1.3 | PA15 · Autogestión de citas (cambiar de hora) | PARCIAL · PA15 · Opus 5.5 · 2026-12-04 · falta: feriados (no hay calendario), recursos por servicio, reagendar en el portal con cuenta (PA19) |
| 1.8 | OP01 · Tareas automáticas de citas | PARCIAL · OP01 · Opus 5.5 · 2026-12-04 · falta: disparador «documento por firmar» (no existe la firma de documentos), reglas por servicio o profesional y una vista previa de a qué citas aplicaría |
| 1.7 | PA11 · Gestión de recursos | PARCIAL · PA11 · Opus 5.5 · 2026-12-04 · falta: recursos en la reserva online (no elige servicio), cupos con varias unidades de un mismo equipo y la ficha de mantenciones (GC10) |
| 1.6 | PA17 · Citas grupales y por turnos | PARCIAL · PA17 · Opus 5.5 · 2026-12-04 · falta: cupos grupales en la reserva online, asignación a «cualquier profesional» (turnos) y arrastrar el bloque grupal en la agenda |
| 1.5 | PA01 · Reserva online: feriados y cierres | PARCIAL · PA01 · Opus 5.5 · 2026-12-04 · falta: cargar los feriados con la fuente oficial (la API de Gobierno Digital no responde; se cargaron 2026-2027 en desarrollo desde Nager.Date) y feriados por comuna (hoy por región) |
| 1.4 | PA16 · Lista de espera | PARCIAL · PA16 · Opus 5.5 · 2026-12-04 · falta: «Avísame si se libera» en la reserva online, inscripción por servicio (las citas no tienen servicio) y ofrecer al quitar un bloqueo o un evento |
| 1.2 | PA02 · Recordatorio con confirmación y cancelación | PARCIAL · PA02 · Opus 5.5 · 2026-12-04 · falta: horas por servicio, botones rápidos de WhatsApp, tarea de llamada si no responde (OP01), textos editables (OP11) y porcentajes en reportes |
| 2.1 | PS04 · Almacenamiento por plan con barra de uso | PARCIAL · PS04 · Opus 5.5 · 2026-12-04 · migración aplicada en desarrollo y pruebas contra la base y HTTP en verde; falta revisar las pantallas en el navegador (la red del momento cortaba la conexión a Neon) y contar firma, logo y portadas |
| 2.2 | PA14 · Imágenes del paciente (el resto) | HECHA · PA14 · Opus 5.5 · 2026-12-04 · HEIC, miniaturas y DICOM quedaron listos después (ver «Letra de los documentos y fotos del iPhone», 2026-12-29) |
| 2.4 | PA03 · Ficha: adjuntos e historial de cambios | PARCIAL · PA03 · Opus 5.5 · 2026-12-04 · migración aplicada en desarrollo; contra la base pasan las pruebas que no cifran y las que guardan versiones cifradas quedan bloqueadas sin `CLINICAL_DATA_KEY` en desarrollo; falta: revisar en el navegador y revisar conflicto en fichas de plantilla y antecedentes (hoy solo guardan versión) |
| 2.5 | PA07 · Documentos personalizables | PARCIAL · PA07 · Opus 5.5 · 2026-12-04 · migración aplicada en desarrollo y pruebas contra la base en verde (7 de 7; la HTTP necesita el servidor); falta: revisar en el navegador, enviar por WhatsApp (la mensajería de PS12 solo manda plantillas aprobadas, sin archivos), fuente embebida para caracteres fuera de Latin-1 y tablas en el texto |
| 2.6 | PA04 · Consentimientos: firma a distancia y en tableta | PARCIAL · PA04 · Opus 5.5 · 2026-12-04 · migración aplicada en desarrollo; contra la base, 4 pruebas pasan y 2 (firmar y revocar) quedan bloqueadas sin `CLINICAL_DATA_KEY` en desarrollo; falta: revisar en el navegador y en un celular de prueba, aprobar en Meta la plantilla `firma_consentimiento` (mientras tanto sale por correo), regla de OP01 «enviar consentimiento» y firmar lo pendiente desde el portal (PA19) |
| 2.7 | GC08 · Presupuestos de tratamiento | PARCIAL · GC08 · Opus 5.5 · 2026-12-04 · migración aplicada en desarrollo y pruebas contra la base en verde (5 de 5); falta: revisar el flujo completo en el navegador y en un celular, aprobar en Meta la plantilla `presupuesto_enviado` (mientras tanto, correo o portal) |
| 2.8 | GC04 · Laboratorios y exámenes | PARCIAL · GC04 · Opus 5.5 · 2026-12-04 · migración aplicada en desarrollo; la integración (indicaciones y resultados cifrados) queda bloqueada sin `CLINICAL_DATA_KEY` en desarrollo; falta: revisar en el navegador con una orden de prueba; HL7 o FHIR con laboratorios y la lectura automática del RUT dentro del PDF quedan para después |
| 2.9 | IA05 · Resumen clínico de un vistazo | PARCIAL · IA05 · Opus 5.5 · 2026-12-05 · hecho el resumen armado con reglas (sin IA); falta: el resumen redactado por IA queda bloqueado (la regla del proyecto es no mandar nada clínico a la IA y depende de PS03: proveedor con acuerdo de datos y anonimización), revisar en el navegador con datos de prueba (sin conexión a Neon) |
| 2.10 | XC13 · Fichas por especialidad | PARCIAL · XC13 · Opus 5.5 · 2026-12-05 · migración aplicada en desarrollo y pruebas contra la base en verde; rutas nuevas revisadas en la vista previa (piden sesión, 401); falta revisar la pestaña con una sesión de administración; falta: confirmar con el equipo qué otras especialidades se necesitan. Odontograma gráfico listo (F-103, 2026-12-14) y atenciones de prueba hechas con fichas de estética y odontología |
| 3.1 | PS03 · Límites por plan y módulos de IA | PARCIAL · PS03 · Opus 5.5 · 2026-12-05 · migración aplicada en desarrollo (las 3 sedes quedaron en Enterprise y «grandfathered») y pruebas contra la base en verde; pruebas HTTP con el servidor de producción local en verde (`/api/plan` y el plan del super-admin responden 401 sin sesión; lista de espera 5/5, citas grupales 5/5, recursos 4/4 y almacenamiento 6/6 después de limpiar datos de prueba que habían quedado de corridas cortadas); falta: **decisión del equipo** sobre el plan de las sedes actuales, revisar en el navegador (página de Plan, tarjeta «Disponible en…» y editor del super-admin), contar sedes por grupo (OP05), boletas (OP08), cuotas de prueba de IA en Basic y los alcances parciales (p. ej. 3 plantillas en Basic) |
| 3.9 | GC05 · Convenios | PARCIAL · GC05 · Opus 5.5 · 2026-12-06 · migración aplicada en desarrollo y pruebas en verde (`npm run test:convenios` 5/5; caja y presupuestos sin cambios); la prueba de caja pasa 13/13 (la del POS aprobado espera 900 ms y con la base remota a veces el pago llega después: con 5 s pasa; no es un cambio de GC05); falta: revisar en el navegador (Configuración › Convenios, ficha del paciente, cobro con convenio en la caja y Reportes › Convenios), la factura a la entidad (OP06) y la regla de comisión por convenio (GC03) |
| 3.11 | GC02 · Pagos y gastos | PARCIAL · GC02 · Opus 5.5 · 2026-12-06 · migración aplicada en desarrollo y pruebas en verde (`npm run test:gastos` 3/3; `npm run test:caja` 12/13 con el falso negativo conocido del POS, ver 3.9); HTTP en el build de producción (puerto 3101): las 11 rutas nuevas de gastos y el cron responden 401 sin sesión, las de convenios también, y /caja/gastos lleva al inicio de sesión; falta: revisar en el navegador (Caja › Gastos: registrar, adjuntar respaldo, pagar desde la caja, proveedores y centros de costo), programar `/api/cron/payables` en el programador externo y decidir en qué plan van centros de costo y cuentas por pagar |
| 3.12 | OP04 · Flujo de caja automático | PARCIAL · OP04 · Opus 5.5 · 2026-12-06 · sin migración; pruebas en verde (`npm run test:flujo` 6/6); HTTP en el build de producción (puerto 3101): /api/cashflow (también CSV) responde 401 sin sesión y /caja/flujo lleva al inicio de sesión; con un administrador de prueba temporal la pantalla carga con los datos de MediGest Centro (asistencia 88 % de 264 citas; 8 citas sin precio avisadas) sin errores en la consola, y Caja › Gastos también; falta: revisar en el navegador con datos reales (Caja › Flujo) y sumar los pagos en línea cuando existan (PS01/CO01) |
| 3.13 | GC03 · Remuneraciones | PARCIAL · GC03 · Opus 5.5 · 2026-12-06 · migración aplicada en desarrollo y pruebas en verde (`npm run test:remuneraciones` 4/4; `npm run test:convenios` 5/5; `npm run test:caja` 12/13 con el falso negativo conocido del POS); HTTP en el build de producción (puerto 3101): las 8 rutas nuevas responden 401 sin sesión y las páginas de la liquidación llevan al inicio de sesión; con un administrador y un profesional de prueba temporales (ya borrados) se vieron los pasos Reglas y Revisar con la liquidación aprobada (comisión 40 % de $100.000, bono 10 %, anticipo $10.000 → $34.000 a pagar) y la liquidación para imprimir; falta: liquidar un mes de prueba completo en el navegador (reglas, ajustes, aprobar, cerrar y avisar, emitir la boleta y pagar) y revisar el PDF impreso |

## Funciones pendientes de la lista de Miguel (2026-12-04)

Las 8 que faltaban de la lista de 14 (ver memoria del proyecto). Se hacen las que no están en el plan de Pablo; **inventario** queda en espera hasta coordinarlo con Pablo y **DICOM** es PA18 de su plan.

| Función | Estado |
|---|---|
| Chat en el sitio web de la clínica | HECHA · chat-web · Opus 5.5 · 2026-12-04 · migración aplicada en desarrollo y prueba de punta a punta por HTTP en verde (con la bandeja en modo prototipo: **MongoDB Atlas no responde desde la red de Miguel**, el DNS dice que `zensyacluster.si2o6ih.mongodb.net` no existe; afecta a toda la bandeja de Mensajes, revisar con Pablo/Jorge) · falta mirarla en el navegador |
| Inventario | EN ESPERA · coordinar con Pablo |
| Visor DICOM | Es PA18 del plan de Pablo |
| Segmentación de pacientes | HECHA · segmentacion · Opus 5.5 · 2026-12-04 · sin migración; pruebas (9, una contra la base de desarrollo), build, lint y FHIR en verde · falta mirar el panel en el navegador |
| Gestión de sucursales | HECHA · sucursales · Opus 5.5 · 2026-12-04 · sin migración; pruebas (7, una contra la base), prueba HTTP con usuarios de desarrollo, build, lint y FHIR en verde · falta mirarla en el navegador |
| Landings, redes sociales, remuneraciones | Pendientes |

**Revisión de ramas (2026-12-04):** `main` (producción) está entera dentro de `rediseno` (0 commits y 0 cambios por contenido que falten), así que no hubo nada que traer. La única rama con trabajo fuera de `rediseno` es `feat-superadmin` de Pablo (30 commits del 24-11: clientes, cobranza, planes y consumo de IA del super-admin), que no está en producción. Una unión de prueba (sin aplicar) choca en 4 archivos: `package.json`, `prisma/schema.prisma`, `src/app/api/super-admin/clinics/[clinicId]/route.ts` y `src/server/http/apiError.ts`. No se unió: es trabajo de Pablo y hay que coordinarlo con él.

### Resumen de chat-web · Chat en el sitio web

- Canal nuevo **«Sitio web» (WEB)** en la bandeja de Mensajes: lo que escribe un visitante llega junto a WhatsApp, Instagram y Messenger, con el mismo flujo (asignar, estados, notas internas, respuestas rápidas y automáticas). No pasa por Meta: no hay ventana de 24 horas, plantillas ni archivos.
- Configuración en **Mensajes › Conectar canales › Chat del sitio web** (`WebChatCard`): activar o apagar, título, saludo, color, sitios permitidos, copiar el código y cambiar la clave. Solo el Administrador cambia; quien atiende la bandeja lo puede ver.
- El sitio de la clínica pega `<script src="…/api/public/webchat/{clave}/script" async></script>`: agrega un botón que abre `/chat-sitio/{clave}` en un iframe. Antes de escribir, la persona deja nombre, correo o teléfono y acepta el uso de sus datos (Ley 19.628); se le pide no mandar información de salud.
- Visitante: token aleatorio en su navegador; en la base (`WebChatVisitor`) solo el hash, con la hora y la IP del consentimiento. Ve solo sus mensajes y las respuestas (con el primer nombre de quien responde): nunca notas internas ni avisos del sistema. Consulta respuestas cada 4 s solo con la ventana visible.
- Límites por IP: abrir chat 6 cada 10 min, enviar 20 por minuto, leer 60 por minuto (`publicRateLimit`).
- Código: `src/lib/webchat/webChatRules.ts`, `src/server/webchat/`, `src/app/api/chat-meta/web-chat`, `src/app/api/public/webchat/[key]/{start,messages,script}`, `src/app/chat-sitio/[key]`, `src/presentation/webchat/WebChatWindow.tsx`; canal en `inboxRules.ts`, `entities.ts`, `MetaChatService.ts`, `ChatPane.tsx` y `ConversationList.tsx`.
- Pruebas: `npm run test:chat-web` (8: dominios, datos de inicio, textos, sin archivos, entrada a la bandeja, respuesta sin Meta pasadas 24 h, aislamiento por visitante y sede sin notas internas, sin plantillas ni archivos). `npm run test:crm` sigue 19/19.
- **Para producción:** aplicar `20261205090500_web_chat`. Sin variables nuevas.
- Prueba de punta a punta (servidor local, `CRM_DEMO_MODE=1`, sede MediGest Centro de desarrollo): activar, script y ventana, sin consentimiento → 400, abrir chat, visitante escribe, token falso → 401, aparece en la bandeja con 1 sin leer, nota interna, respuesta de recepción, el visitante ve solo su mensaje y la respuesta («Camilo», sin la nota), apagar → 404. Quedó en desarrollo: el chat de MediGest Centro **apagado** y el visitante de prueba «Persona Prueba Web» (persona.prueba.web@medigest.test).
- **Pendiente:** mirarla en el navegador; crear un Interesado desde la conversación del sitio (hoy se hace a mano desde la bandeja); avisar por correo al visitante cuando le responden y no está en línea.

### Resumen de segmentacion · Segmentación de pacientes

- En **CRM › Contactos › Filtros** hay una sección **Pacientes** (solo con permiso de Pacientes): edad desde/hasta, sexo, comuna, mes de cumpleaños (o «este mes», que se actualiza solo), atenciones en 2 años, inasistencias en 12 meses, pagado en la caja en 12 meses y con o sin próxima cita. Al usarlos, los interesados quedan fuera.
- Se guardan como cualquier lista inteligente (`CrmSmartList`, sin migración) y por eso **ya sirven como destinatarios de las campañas de correo** (`EmailCampaignsService` usa las mismas listas y `matchesContact`).
- Listas incluidas nuevas: «Cumpleaños este mes», «Faltaron a una cita» y «Recurrentes sin próxima cita».
- Datos: el servicio agrega a cada paciente `segment` (edad, sexo F/M/O, comuna, mes de cumpleaños, inasistencias y pagado). No se entrega la fecha de nacimiento completa ni nada clínico (D-211).
- Código: `src/lib/crm/contacts.ts` (filtros, `sexOf`, `ageFrom`, `birthdayMonthFor`), `src/server/crm/ContactsService.ts` (dos `groupBy`: citas `NO_SHOW` y `Sale.paidTotal` sin anuladas ni devueltas), `src/app/api/crm/schemas.ts`, `src/presentation/crm/contactos/Contactos.tsx` (`PatientSegmentFilters`).
- Pruebas: `npm run test:segmentacion` (9). `test:crm`, `test:crm:flows` y `test:chat-web` siguen en verde.

### Resumen de sucursales · Gestión de sucursales

- Pantalla nueva **Sucursales** (`/sucursales`, menú Gestión, solo Administrador): todas las sedes donde la persona tiene acceso activo, con período de 7, 30 o 90 días.
- **Para mirar**: avisos cuando los ingresos bajan 20 % o más, la inasistencia está 10 puntos sobre el total (con 10 citas o más), la ocupación de boxes está bajo 40 % o una sede no registró atenciones.
- **Totales de la red** y **comparación** sede por sede con los mismos indicadores de Reportes (`getReportes`, así las cifras coinciden), cambio contra el período anterior (en tasas, en puntos) y un trofeo en la mejor sede de cada indicador (sin trofeo si hay empate).
- **Tarjeta por sede**: dirección, teléfono, horario, equipo, boxes, pacientes activos y citas de los próximos 7 días, con «Ir a esta sede» y «Editar datos» (cambia de sede y abre `/configuracion/sede`).
- **Quién trabaja en cada sede**: personas con acceso activo, solo nombre y cargo; dar o quitar acceso sigue en Equipo de cada sede.
- Con una sola sede la pantalla muestra esa sede y explica que la comparación aparece al tener más. Crear una sede nueva sigue siendo del super-admin (afecta el cobro).
- Código: `src/lib/sucursales/compare.ts`, `src/server/sucursales/SucursalesService.ts`, `src/app/api/sucursales`, `src/app/(app)/sucursales`, `src/presentation/sucursales/Sucursales.tsx`; menú y permisos en `navigation.ts`, `Sidebar.tsx`, `icons.ts` y `middleware.ts`.
- Pruebas: `npm run test:sucursales` (7: totales, mejores, cambio, avisos, pocas citas, permisos de la ruta y lectura contra la base). Prueba HTTP: el administrador de Centro y Norte ve ambas sedes; la secretaria recibe 403 en la API y la página la redirige.

### Migraciones por aplicar en producción (con autorización)

| Migración | Función | Qué hace |
|---|---|---|
| `20261204100000_job_runs` | 0.2 | `Appointment.reminderSentAt`, tablas `JobRun` y `JobLock` (aditiva). |
| `20261204110000_login_attempts` | PS07 | `User.lockedUntil` y tabla `LoginAttempt` (aditiva). |
| `20261204120000_password_reset` | PS08 | `User.sessionVersion` y tabla `PasswordResetToken` (aditiva). |
| `20261204130000_two_factor` | PS06 | `ClinicSettings.require2faForAdmins` y tablas `UserTotp` y `UserRecoveryCode` (aditiva). |
| `20261204140000_crypto_canary` | PS09 | Tabla `CryptoCanary` (registro de control del cifrado clínico, aditiva). |
| `20261204160000_outbound_messages` | PS12 | `Patient.channelConsent`, `MetaConnection.qualityRating`/`messagingLimitTier`/`qualityCheckedAt` y tablas `OutboundMessage` y `WhatsAppTemplate` (aditiva). Programar también `/api/cron/messaging-queue` cada 5 min (ya está en `cron-crm.yml`). |
| `20261204170000_appointment_confirmations` | PA02 | `Appointment.confirmedAt`/`confirmedVia`/`cancelledAt`/`cancelledVia` y `ClinicSettings.reminderHoursBefore` (24 por defecto) (aditiva). El paso «appointment-reminders-hourly» ya está en `cron-crm.yml`. |
| `20261204180000_self_service_rules` | PA15 | `ClinicSettings.selfServiceCancelHours`/`selfServiceRescheduleHours` (2 por defecto) y `allowRescheduleToOtherProfessional`; `Appointment.rescheduledAt`/`rescheduledVia` (aditiva). |
| `20261204190000_waitlist` | PA16 | Tablas `WaitlistEntry` y `WaitlistOffer` (hash del token único) con un **índice único parcial** `WaitlistOffer_slotKey_accepted_key` (un solo `ACCEPTED` por cupo; no está en `schema.prisma`, Prisma no lo expresa) y `ClinicSettings.waitlistOfferMinutes` (30) / `waitlistGroupSize` (3) (aditiva). Programar `/api/cron/waitlist` cada 5 min (ya está en `cron-crm.yml`). |
| `20261204230000_appointment_automations` | OP01 | Tablas `AppointmentAutomation` (regla: disparador, horas, acción y configuración, `activeSince`) y `AutomationRun` (registro, único por regla y cita) (aditiva). Programar `/api/cron/appointment-automations` cada 5 min (ya está en `cron-crm.yml`). |
| `20261205010000_stored_files` | PS04 | Tabla `StoredFile` (cada archivo guardado: sede, categoría, tamaño, estado RESERVED/COMMITTED/DELETED, dueño) y `Clinic.storageLimitBytes` / `storageAlertLevel` (aditiva). Aplicada en desarrollo. Después, en producción: `npx tsx scripts/storage-usage.ts --apply` para registrar lo ya subido. |
| `20261205020000_imaging_kinds` | PA14 | `PatientImaging.kind` (PHOTO, XRAY, EXAM_PDF, DICOM; los PDF existentes pasan a EXAM_PDF), `zone`, `treatmentPlanId`, `appointmentId`, `clinicalVisitId` (aditiva). Aplicada en desarrollo. |
| `20261205030000_clinical_versions` | PA03 | Tablas `ClinicalRecordVersion` (versión por registro clínico: autor, campos cambiados y diferencias cifradas; única por tipo, registro y versión), `ClinicalAddendum` (anexo cifrado a una atención cerrada) y `ClinicalAttachment` (adjunto privado de la atención), sin FK (aditiva). **Pendiente también en desarrollo** (sin conexión a Neon al cerrar). |
| `20261205040000_patient_documents` | PA07 | Valores `ORDER`, `BUDGET`, `PRESCRIPTION` y `GENERIC` en `TemplateType`; `FormTemplate.body` y `version`; tablas `FormTemplateVersion` (copia fija de cada versión, FK a la plantilla) y `PatientDocument` (documento emitido: PDF privado, estado, versión usada, envíos, portal y campos para la firma de PA05) (aditiva). Aplicada en desarrollo (2026-12-05). |
| `20261205050000_consent_requests` | PA04 | Columnas nuevas en `PatientConsent` (plantilla y versión, pedido, relación de quien firma, IP, navegador, documento, motivo y autor de la revocación) y tablas `TreatmentConsentTemplate` (qué consentimiento pide cada tratamiento o tipo de atención) y `ConsentRequest` (pedido de firma con hash del token, copia fija del texto, canal, estado, vencimiento e intentos) (aditiva). Aplicada en desarrollo (2026-12-05). |
| `20261205060000_budgets` | GC08 | Enum `BudgetStatus` y tablas `Budget` (correlativo por sede, totales en pesos enteros, descuento general, vigencia, condiciones, PDF, hash del enlace con intentos, envío, aceptación con hora, vía, nombre e IP, rechazo con motivo) y `BudgetItem` (etapa, precio guardado, descuento, total y aceptación por ítem); `SaleItem.budgetItemId` para lo pendiente por presupuesto (aditiva). Aplicada en desarrollo (2026-12-05). |
| `20261205070000_exam_orders` | GC04 | `PatientDocument.category` (EXAM_ORDER, EXAM_RESULT), enum `ExamOrderStatus` y tablas `Lab`, `ExamCatalogItem`, `ExamOrder` (correlativo por sede, profesional, laboratorio, indicaciones y nota de revisión cifradas, PDF, entrega, resultado, revisión y anulación), `ExamOrderItem` (con la hora del resultado, para parciales) y `ExamResult` (PDF, valores y observaciones cifrados, fuera de rango y quién confirmó el paciente) (aditiva). Aplicada en desarrollo (2026-12-05). |
| `20261204220000_resources` | PA11 | Tablas `Resource` (box, sala o equipo; estado y activo), `TreatmentResource` (qué pide cada tratamiento; `slot` para alternativas) y `AppointmentResource`; crea un recurso de tipo box por cada `Box` existente (aditiva). Sin pasos después. |
| `20261204210000_group_sessions` | PA17 | Tabla `GroupSession` (sede, título, profesional, box, tratamiento opcional, inicio/fin, cupo, estado) y `Appointment.groupSessionId` con FK `SET NULL` e índice (aditiva). Sin pasos después. |
| `20261204200000_holidays` | PA01 | Tablas `Holiday` (por año, nacional o regional, con la fuente) y `ClinicClosure` (cierre propio o feriado trabajado), `Clinic.regionCode` y `Appointment.bookingCampaign`/`utmSource`/`utmMedium`/`utmCampaign` (aditiva). Después: `npx tsx scripts/sync-holidays.ts --year=2027 --apply` (y el año en curso), revisando la lista antes de `--apply`. |
| `20261204150000_private_imaging` | PA14 | `PatientImaging.storageKey`, `storageProvider`, `mimeType` y `sizeBytes` (aditiva). Después, con autorización: `npx tsx scripts/migrate-imaging-private.ts` (simulación) y luego `--apply --delete-public`. |
| `20261205090500_web_chat` | chat-web | Tablas `WebChatSettings` (por sede: activo, clave pública, título, saludo, color, sitios permitidos) y `WebChatVisitor` (visitante del chat del sitio: hash del token, nombre, contacto, hora e IP del consentimiento) (aditiva). Aplicada en desarrollo. Sin pasos después. |
| `20261205100000_attention_schemas` | XC13 | Tablas `AttentionSchema` (esquema de campos de un tipo de atención de fábrica por sede: versión, activo, bloques, nota y duración; única por sede y tipo) y `AttentionSchemaVersion` (copia fija de cada versión con resumen y autor, FK con borrado en cascada) (aditiva). Aplicada en desarrollo (2026-12-05). |
| `20261205110000_clinic_subscriptions` | PS03 | Tabla `ClinicSubscription` (plan, «grandfathered», profesionales y sedes adicionales, módulos de IA, excepciones y nota; única por sede, FK con borrado en cascada) y una fila por cada sede existente: plan según su nombre (si no, Enterprise) y `grandfathered = true` (aditiva). Aplicada en desarrollo (2026-12-05). |
| `20261206090000_agreements` | GC05 | Tablas `Agreement`, `AgreementTariff`, `PatientAgreement` y `AgreementReceivable` (FK a `Agreement`: en cascada las tarifas y los convenios del paciente; la cuenta por cobrar lo impide borrar) y columnas `Sale.agreementId`, `Sale.agreementAmount`, `SaleItem.agreementAmount` y `SaleItem.agreementTariffId` con valor por defecto (aditiva). Aplicada en desarrollo (2026-12-06). |
| `20261206120000_expenses` | GC02 | Tablas `Supplier`, `CostCenter` y `Expense` (FK a proveedor, categoría y centro de costo con `SET NULL`; `cashEntryId` único sin FK) y copia de los egresos de caja existentes como gastos pagados (`exp_` + id del movimiento). Aditiva. Aplicada en desarrollo (2026-12-06; 0 egresos que copiar). |
| `20261206150000_payroll` | GC03 | Columna `CommissionRule.agreementId`; tabla `PayoutAdjustment` (bonos, descuentos y anticipos por profesional y mes; se anulan, no se borran) y columnas de la liquidación aprobada en `ProfessionalInvoice` (`payMode`, `commissionAmount`, `bonusAmount`, `deductionAmount`, `advanceAmount`, `payableAmount`, `approvedAt`, `approvedById`) con valor por defecto. Aditiva. Aplicada en desarrollo (2026-12-06). |

### Resumen de 0.2 · Crons y zona horaria

- Los 4 crons (`appointment-reminders`, `satisfaction-surveys`, `crm-flows`, `crm-scheduled`) usan `assertCronAuth` (`src/server/cron/cronAuth.ts`): aceptan `Authorization: Bearer <CRON_SECRET>` (Vercel) y `x-cron-secret`, con comparación de tiempo constante.
- Cada ejecución queda en `JobRun` (inicio, fin, procesados, fallidos, error sin datos personales) y un candado por nombre en `JobLock` impide dos a la vez (`src/server/cron/JobRunner.ts`, D-188). Super-admin las ve en **Sistema** (`/super-admin/sistema`).
- Recordatorios (`src/server/notifications/AppointmentReminders.ts`): todas las citas de **mañana en hora de Chile**, con la hora del correo en `America/Santiago` (`formatChile()` en `src/lib/chileTime.ts`), una sola vez por cita (`reminderSentAt`, se limpia si la cita cambia de hora; si el envío falla se libera para reintentar) (D-189).
- También quedaron en hora de Chile las fechas de `api/appointments` y las variables `appointment_date`/`appointment_time` de las fichas.
- `vercel.json`: recordatorios a las 13:00 UTC (10:00 en verano, 9:00 en invierno). Los crons frecuentes del CRM no van en `vercel.json` (el plan Hobby solo permite crons diarios y haría fallar el despliegue); los llama `.github/workflows/cron-crm.yml` cada 5 minutos cuando existan la variable `CRON_BASE_URL` y el secreto `CRON_SECRET` en GitHub (D-190).
- Pruebas: `npm run test:cron` (13: cabeceras, cambio de horario, ventana del día, candado, falla, doble llamada con un solo envío, reintento, mover la cita, 401 en las 4 rutas).
- **Para producción:** aplicar la migración; definir `CRON_SECRET` en Vercel; en GitHub, la variable `CRON_BASE_URL` y el secreto `CRON_SECRET`. Sin probar: el correo real (falta `GMAIL_USER`) y la llamada de Vercel en Preview.

### Resumen de PS07 · Límite de intentos de inicio de sesión

- 5 intentos fallidos en 15 minutos bloquean el ingreso 15 minutos (`LOGIN_MAX_FAILS`, `LOGIN_WINDOW_MIN`, `LOGIN_LOCK_MIN`); 30 fallos desde una misma IP en 15 minutos responden 429 (`LOGIN_IP_MAX_FAILS`). Solo cuentan los fallos, así que una clínica entera detrás de una IP no se frena por entrar bien (`src/server/auth/loginRateLimit.ts`, D-191).
- El contador vive en Postgres (`LoginAttempt`, con el correo como HMAC, nunca en claro) y se calcula por correo: un correo que no existe se bloquea igual y con el mismo mensaje, y el tiempo de respuesta es parejo (se compara contra un hash de relleno si la cuenta no existe).
- Durante el bloqueo la clave correcta también se rechaza. Un ingreso correcto reinicia el contador. Al bloquearse: `User.lockedUntil`, evento `auth.account_locked` en el historial de cada sede de la persona y correo «Bloqueamos temporalmente el ingreso a tu cuenta».
- El equipo compartido (XC03) usa el mismo contador: sus fallos suman y respeta el bloqueo.
- Equipo › detalle de la persona › **Seguridad de acceso** (solo Administración): muestra si está bloqueada y permite **Desbloquear** (`/api/users/[id]/security`, evento `usuarios.account_unlocked`).
- Pruebas: `npm run test:login-limit` (unitarias, contra la base y HTTP con `BASE_URL`).

### Resumen de PS08 · Recuperación de contraseña del equipo

- `/login` tiene «¿Olvidaste tu contraseña?» → `/recuperar-clave` (misma pestaña). La respuesta es siempre la misma y tarda al menos 1,5 s, exista o no el correo (`POST /api/auth/password-reset/request`).
- El correo trae un enlace de un solo uso que vence en 30 minutos; el token se guarda como SHA-256 (`PasswordResetToken`). Pedir otro anula los anteriores. Límite: 3 por cuenta y 10 por IP en una hora (más el límite en memoria de la confirmación).
- `/restablecer-clave/[token]` revisa el enlace sin consumirlo; si venció muestra «Este enlace ya no sirve» con «Pedir un enlace nuevo». Al guardar (`POST /api/auth/password-reset/confirm`): política actual (mínimo 8), se sube `User.sessionVersion`, se reinicia el contador de PS07, evento `auth.password_reset` y correo «Tu contraseña de Zensya cambió».
- **Cierre de sesiones**: la cookie de sesión lleva la versión (`sv`) y `requireAuthSession`, `requireClinicSession`, `/api/clinics/my` y `/api/clinics/select` la comparan con la base en cada pedido. Las cookies anteriores (sin versión) valen como 0, así que nadie queda afuera al desplegar. Cambiar la contraseña desde `/cambiar-clave` también cierra las demás sesiones y deja viva la actual.
- El enlace se arma con `APP_PUBLIC_URL` (o la URL de Vercel), nunca con la cabecera Host del pedido en producción (D-192).
- Pruebas: `npm run test:password-reset` (unitarias, contra la base y HTTP con `BASE_URL`).
- **Para producción:** aplicar la migración y confirmar que `APP_PUBLIC_URL` apunta a `https://app.zensya.cl`. Sin probar: el correo real (falta `GMAIL_USER` en local).

### Resumen de PS06 · Segundo factor (2FA)

- **TOTP** según RFC 6238 con `crypto` de Node, sin dependencias nuevas (`src/server/auth/totp.ts`; pasa los vectores oficiales). Tolera ±1 paso (30 s) de desfase y no acepta dos veces el mismo código (`UserTotp.lastUsedStep`). El secreto se guarda cifrado con `secretBox` (`CREDENTIALS_ENCRYPTION_KEY`).
- **Mi perfil › Seguridad** (nueva pestaña, también en la Configuración del super-admin): «Activar» abre un panel lateral con el QR y el código para escribir a mano; se confirma con un código y se muestran **una sola vez** 10 códigos de recuperación (copiar o descargar .txt), guardados como hash scrypt. También «Códigos nuevos» y «Desactivar» (ambos piden la contraseña; desactivar no se permite si la política lo exige).
- **Ingreso en dos pasos** (misma página `/login`): si la contraseña es correcta y la persona tiene 2FA, no se crea la sesión; queda un paso intermedio firmado de 5 minutos (`mg_mfa`) y se pide el código (o uno de recuperación) en `POST /api/auth/login/verify`. Un código equivocado cuenta como intento fallido de PS07 (5 → bloqueo) y el contador recién se reinicia con el código correcto.
- **«Recordar este equipo 30 días»** (`mg_mfa_trust`, ligado a la persona, su versión de sesión y la fecha de activación): no se ofrece ni se respeta en equipos compartidos (`mg_device`). En el equipo compartido el código se pide cada vez que se escribe la contraseña (agregar perfil o volver con contraseña).
- **Política**: super-admin siempre; Administración si alguna de sus sedes activa **Configuración › Seguridad › Exigir 2FA a administración** (para activarla, quien lo hace debe tener su 2FA activo). Quien debe tenerlo y no lo tiene entra con la marca `mfaSetup` en la sesión: el middleware la lleva a `/configurar-2fa` y las API responden 403 hasta que lo active. Rige desde el próximo ingreso (D-193).
- **Teléfono perdido**: Equipo › detalle › Seguridad de acceso › «Reiniciar 2FA» (solo Administración, no para sí misma): borra el secreto y los códigos, cierra sus sesiones y queda como `usuarios.two_factor_reset`. El super-admin sin sede queda en el registro general.
- El PIN clínico (XC03) no cambió. La recuperación de contraseña (PS08) no abre sesión, así que no se salta el 2FA.
- Pruebas: `npm run test:2fa` (13: vectores RFC, desfase, reuso, recuperación de un uso, política; HTTP con `BASE_URL`: ingreso con y sin 2FA, recordar equipo, bloqueo por códigos, política que obliga a configurarlo y reinicio por Administración).
- Revisado en el navegador (3100, cuenta de prueba del doctor): pestaña Seguridad y panel con QR, código manual y confirmación. Aviso ajeno: `tests/clinicalRecord.test.ts` › «cada especialidad trae sus tarjetas de fabrica» ya fallaba antes (el catálogo agrega «Atencion libre»).
- **Para producción:** aplicar la migración y confirmar que `CREDENTIALS_ENCRYPTION_KEY` está en Vercel (sin ella no se puede activar el 2FA y responde 503). **Los super-admin deberán configurar su 2FA en el próximo ingreso.** Sin probar: activarlo con una app autenticadora real en un teléfono (la prueba manual del prompt) y los formularios del equipo compartido en el navegador.

### Resumen de PS09 · Cifrado de datos clínicos (parte de código)

- `fieldCrypto.ts` escribe `enc:v2:<versión>:…`: la versión son 8 caracteres del SHA-256 de la clave (dice cuál se usó sin revelarla). Lo `enc:v1:` anterior se sigue leyendo. La clave se valida estricta (32 bytes en base64 estándar o url) con un error que nombra la variable (D-194).
- **Rotación**: la clave nueva en `CLINICAL_DATA_KEY` y las anteriores en `CLINICAL_DATA_KEY_PREVIOUS` (separadas por coma), que solo sirven para leer. `npx tsx scripts/rotate-clinical-key.ts` simula por defecto; con `--apply` vuelve a cifrar por lotes `Observation.valueString`, `PatientBackground.data` y `CrmScheduledMessage.text`. Es idempotente y reanudable, actualiza con condición (no pisa un guardado en curso) y lo que no se puede leer con ninguna clave no se toca (lista los ids). Al terminar sin ilegibles actualiza el registro de control.
- **Registro de control** (`CryptoCanary`, `src/server/security/clinicalCanary.ts`): un texto conocido cifrado. Si no se descifra con ninguna clave, el estado es «no coincide» y la app no cifra ni guarda nada clínico. La primera vez, antes de crearlo, prueba con datos ya cifrados de la ficha: una clave equivocada nunca queda como la buena.
- La ficha y la consulta (`saveDraft`, `persistDraft`, `saveBackground`) y los mensajes programados revisan la clave antes de escribir: sin clave, inválida o que no coincide responden **503** con el aviso para el equipo (`ClinicalKeyError`), y nada queda en claro.
- `GET /api/health/clinical-crypto` (super-admin y Administración): «ok», «rotating», «mismatch», «missing» o «invalid» con un mensaje; 503 si no se puede guardar. Super-admin › **Sistema** muestra el estado; Configuración › Historial avisa también si la clave no coincide.
- Pruebas: `npm run test:clinical-crypto` (unitarias de versión, clave anterior y clave inválida; script en simulación, aplicado, idempotente y sin pisar lo ilegible; contra la base: sin clave 503 sin escribir, clave equivocada bloqueada, ok/rotating/mismatch; HTTP del chequeo de salud).
- **Bloqueado (operación):** cargar `CLINICAL_DATA_KEY` en Vercel (Production y Preview) necesita acceso a Vercel. Si producción ya tiene datos cifrados, debe ser **la misma** clave. Ojo en la rama `dev` de Neon: hay 1 observación cifrada con una clave que no está en `.env`; con otra clave el chequeo dirá «no coincide» (es lo esperado). Sin probar: la prueba manual en Preview.

### Resumen de PA14 · Imagenología privada

- Los archivos nuevos se guardan **privados**: en Cloudinary con `type: "authenticated"` en `clinics/{sede}/patients/{paciente}/{id}` (`src/server/imaging/imagingStorage.ts`, `src/lib/cloudinary.ts`). Con `IMAGING_STORAGE=local` (solo desarrollo y pruebas) van a `.data/imaging/`, fuera de `public/` e ignorado por git. El navegador nunca recibe la dirección real ni una URL firmada (D-195).
- **Subida** (`POST /api/imaging/upload`): exige el paciente (404 si es de otra sede), permiso de editar Pacientes, tipo por **firma de bytes** (JPG, PNG, WebP o PDF; HEIC responde 415 con instrucciones para el iPhone; HTML disfrazado de imagen, 415) y hasta 25 MB (413). Devuelve los datos de almacenamiento; el registro solo los acepta si la clave es de esa sede y ese paciente.
- **Lectura** (`GET /api/patients/[id]/imaging/[imagingId]/file`): sesión de la sede, permiso clínico (403 sin él), el estudio tiene que ser de ese paciente (404) y cada lectura queda en el registro de accesos clínicos («Abrió un archivo de imagenología de …»). Responde con `Cache-Control: private, no-store`, `nosniff` y CSP con sandbox para imágenes. La lista ya no entrega `imageUrl` real sino esta ruta. Las URLs públicas heredadas se sirven por la misma ruta solo si son de la cuenta de Cloudinary configurada.
- **Portal del paciente**: `GET /api/portal/[slug]/documentos/[id]/archivo` (solo sus estudios) y el botón «Ver» abre el visor sin salir de la página (antes abría otra pestaña con la URL pública).
- **Visor en la app** (`src/presentation/common/ImageViewerOverlay.tsx`): reemplaza el `window.open` de la ficha. Zoom con botones, rueda, +/− y doble clic; arrastrar para mover; PDF con el visor del navegador; Esc cierra solo el visor y el foco vuelve al botón.
- **Migración de lo ya subido** (`scripts/migrate-imaging-private.ts`): simulación por defecto; con `--apply` descarga, valida la firma, sube privado, **verifica** que la copia privada es idéntica (SHA-256) y actualiza con condición; `--delete-public` borra la copia pública solo después de verificar; `--report=archivo.json` guarda el detalle. Idempotente. Lo que no es de la cuenta o no es imagen/PDF no se toca y queda listado.
- Pruebas: `npm run test:imaging` (firma de bytes, HEIC, tamaño, carpeta y claves, URLs heredadas, almacenamiento local, migración simulada/aplicada/idempotente; HTTP con `IMAGING_STORAGE=local`: otra sede 404, HEIC y HTML 415, clave de otro paciente 400, archivo solo por la ruta, cabeceras, auditoría, secretaria 403, sin sesión 401). Visor revisado en el navegador (zoom y Esc).
- **Sin probar**: la subida y lectura reales contra Cloudinary (las pruebas usan almacenamiento local para no subir nada a la cuenta real) y la migración contra las imágenes públicas de producción. Pendiente ajeno: `tests/portal.test.mjs` › «sin el permiso Pacientes…» falla porque la cuenta `contador.centro.test@medigest.test` no existe en la rama `dev`.

### Resumen de PS12 · WhatsApp por Meta y servicio de mensajería

- **`MessagingService.send({ clinicId, patientId | leadId, channel: "whatsapp" | "email" | "auto", template, variables, purpose })`** (`src/server/messaging/MessagingService.ts`) es la única salida de avisos a pacientes e interesados. Elige el canal («auto» = WhatsApp y si no, correo), revisa consentimiento por canal y baja (`policy.ts`, D-196), respeta las horas de silencio de la sede (deja el envío en cola; `/api/cron/messaging-queue` lo manda al terminar) y registra **cada intento** en `OutboundMessage`, también lo que no salió y por qué. Si WhatsApp falla con «auto», se manda por correo y el registro apunta al intento fallido.
- **Teléfonos** en E.164 (`src/lib/phone.ts`): móvil y fijo chilenos con o sin 56, internacionales con + o 00; lo ambiguo (8 dígitos sin el 9) no se adivina. **Horas de silencio** movidas a `src/lib/quietHours.ts` (las usa también el motor de flujos).
- **Catálogo de plantillas de utilidad** (`catalog.ts`): recordatorio, confirmación, oferta de lista de espera, documento disponible y encuesta; el mismo texto sirve para el correo. `WhatsAppTemplate` guarda el estado de cada una en Meta por sede: enviar a revisión, sincronizar estados y el webhook `message_template_status_update` (aprobada, rechazada con motivo, pausada).
- **Webhook de Meta**: los estados enviado → entregado → leído (nunca retroceden) y fallido actualizan `OutboundMessage`; `phone_number_quality_update` guarda calidad y límite. La firma ya se verificaba (`X-Hub-Signature-256`).
- **Configuración › Comunicaciones › Mensajería** (`MessagingTab.tsx`): número conectado, calidad, límite de Meta, envíos de los últimos 30 días, plantillas con su estado y «Enviar a Meta», y envío de prueba a tu propio correo o celular (máximo 10 por hora, auditado). La conexión sigue en CRM › Canales (registro integrado de Meta, ya existente).
- **Ficha del paciente › Citas**: tarjeta «Mensajes enviados» con canal, estado y el motivo si no salió (sin el texto). `GET /api/patients/[id]/messages`.
- **Consentimiento por canal del paciente**: `Patient.channelConsent`; se marca en CRM › Contactos igual que en interesados (antes solo interesados).
- Pruebas: `npm run test:messaging` (teléfono, horas de silencio con cambio de horario, consentimiento y elección de canal, catálogo; con la API de Meta simulada: correo sin WhatsApp, plantilla enviada/aprobada/sincronizada, calidad, envío por WhatsApp, falla con respaldo por correo, «no» por canal; webhook con firma válida e inválida, estados que no retroceden, plantilla rechazada; cola por horas de silencio sin doble envío). Revisado en el navegador: la pestaña Mensajería, el envío de prueba (sin `GMAIL_*` responde «No se pudo enviar el correo» y queda registrado) y la tarjeta de la ficha.
- **Bloqueado / sin probar**: envío real con un número de prueba de Meta (necesita la cuenta de Meta del equipo); el saldo de mensajes (PS05 no existe); la conversación de la bandeja (vive en MongoDB, que no está en este entorno): el envío queda en la ficha, no todavía en la bandeja. Los recordatorios aún usan su envío propio: pasan a este servicio en PA02. Dato de prueba en `dev`: un envío de prueba fallido en MediGest Centro.

### Resumen de PA02 · Recordatorio con confirmación y cancelación

- **El recordatorio sale por el servicio de mensajería** (`AppointmentReminders.ts` → `MessagingService.send`, plantilla `recordatorio_cita`): WhatsApp si la sede lo tiene y el paciente no dijo que no; si no, correo (con el texto que la sede editó en Avisos automáticos). Respeta consentimiento y horas de silencio (D-196) y queda en «Mensajes enviados» de la ficha.
- **Un solo mensaje por paciente y día**: varias citas del mismo día van juntas («a las 10:00 y 11:30»). `reminderSentAt` sigue evitando repetidos; si el envío falla se libera para reintentar.
- **Enlace firmado** `/cita/<token>` (`actionLink.ts`, D-197): HMAC con clave derivada de `SESSION_SECRET`, solo ids y el día, vence cuando empieza la última cita. La página muestra las citas de ese día (sin datos clínicos ni de contacto) con «Confirmar», «Cancelar» (con un paso de confirmación) y «¿Necesitas otra hora?» (teléfono de la sede). `POST /api/public/cita/[token]` con límite por IP.
- **Agenda**: la cita queda «Confirmó por WhatsApp», «Confirmó por correo», «Canceló por el enlace»… (`confirmedVia`/`cancelledVia`); lo que cambia recepción queda como «recepción» y muestra la etiqueta normal. La agenda se **actualiza sola** con el bus en tiempo real (`useClinicEvents`), sin recargar. Cada respuesta del paciente queda en la auditoría (módulo agenda, sin usuario del equipo, con IP).
- **Arreglo del tiempo real** (afectaba también a recepción): el bus escuchaba (`LISTEN`) por `DIRECT_URL`, que en este entorno apunta al *pooler* de Neon, por donde las notificaciones no llegan: la agenda y la sala solo se actualizaban con la consulta periódica. Ahora usa la conexión que no es de pooler (`listenUrl` en `src/server/realtime/bus.ts`). **Revisar en Vercel** que alguna de las dos URLs sea la directa (sin `-pooler`); si las dos son de pooler, se deriva quitando `-pooler`. Además la agenda ignora respuestas viejas (un refresco del día anterior ya no pisa el día nuevo).
- **Cuándo**: Configuración › Comunicaciones › Mensajería › «Recordatorio de cita»: el día anterior (por defecto, cron diario de Vercel), 2 o 3 días antes, o 12, 4 o 2 horas antes (lo atiende `/api/cron/appointment-reminders?only=hourly` cada 5 min desde `cron-crm.yml`). Auditado.
- Pruebas: `npm run test:confirmaciones` (firma, vencimiento y alteración del enlace; etiquetas de la agenda; dos citas en un mensaje y una segunda corrida sin repetir; confirmar y cancelar con canal y auditoría; otro día, otro paciente y cita ya empezada rechazados; recepción; ventana de N horas; ruta HTTP y página pública; URL de escucha del tiempo real). `npm run test:cron` (13/13) y `npm run test:messaging` (8/8) siguen en verde. Revisado en el navegador: la página `/cita/<token>` (confirmar y cancelar con su paso de confirmación), la agenda mostrando «Confirmó por correo» a un segundo de la respuesta, sin recargar, y el selector de horas en Mensajería.
- **Parcial / pendiente**: horas **por servicio** (hoy son por sede: el tipo de atención no tiene un campo para esto); **botones de respuesta rápida en WhatsApp** (la plantilla lleva el enlace; los botones necesitan otra plantilla aprobada por Meta y la respuesta por webhook); **tarea de llamada si no responde** (depende de OP01); **textos editables por la sede** del WhatsApp (OP11; el correo ya se edita); **porcentajes de confirmación en reportes**. La lista de espera al cancelar es PA16 y el reagendamiento PA15.

### Resumen de PA15 · Autogestión de citas

- **Reglas comunes** en `src/server/appointments/SelfService.ts` para los tres lugares donde el paciente actúa: el enlace del recordatorio (`/cita/<token>`), el enlace personal (`/enlace/<token>`) y el portal con cuenta (`/portal/[slug]`). Confirmar: hasta que empieza la cita. Cancelar y cambiar de hora: hasta las horas que fije la sede (2 por defecto). Antes cada portal tenía su plazo fijo (2 h y 24 h).
- **Cambiar hora**: botón «Cambiar hora» → selector de horas libres (`RescheduleSlotPicker`) → «Cambiar a esta hora». Usa el mismo cálculo que la reserva online (`BookingService.computeSlots`: horario de la sede, vacaciones, eventos, boxes y choques), ahora sin contar la propia cita y con su largo real, y el mismo candado por sede: si la hora se ocupó mientras elegía responde 409 «Esa hora se acaba de ocupar»; fuera de plazo 400; si el paciente ya tiene otra cita a esa hora, 409. El box se mantiene si está libre. La cita queda confirmada, con `rescheduledVia`, y el recordatorio se vuelve a enviar para la hora nueva. El pago y el plan de tratamiento siguen ligados (es la misma cita).
- **Agenda y recepción**: «Reagendó por correo/WhatsApp/el enlace» en la agenda, en tiempo real; alerta interna «Un paciente cambió su hora» / «Un paciente canceló su cita» (OP09, mismo mecanismo que la reserva online); auditoría «Reagendada por el paciente: de … a …».
- **El enlace llega solo**: además del recordatorio (PA02), el correo de confirmación al agendar (desde la agenda y desde la reserva online) lleva el botón «Confirmar, cancelar o cambiar la hora» (enlace firmado del día de la cita, D-198).
- **Configuración › Comunicaciones › Mensajería › Recordatorio de cita**: plazos para cancelar y para cambiar de hora, y «Puede elegir otro profesional» (si está activo, el selector muestra a los demás profesionales). Auditado.
- API: `GET /api/public/cita/[token]/horas`, acción `reschedule` en `POST /api/public/cita/[token]`; `GET /api/enlace/[token]/citas/[id]/horas`, acción `reagendar` en `POST /api/enlace/[token]/citas/[id]`. Límite por IP propio (`selfService`, 20 cada 10 min).
- Pruebas: `npm run test:autogestion` (plazos; etiqueta de la agenda; hora libre con auditoría, alerta y evento de tiempo real; ocupada 409, fuera de plazo 400, otro profesional 400, choque del paciente 409, cita ajena 404; rutas HTTP de los dos enlaces y el enlace del correo). `test:confirmaciones`, `test:cron` y `test:messaging` siguen en verde. `tests/portal.test.mjs`: «cita de otra persona» ahora acepta 404 (antes 400). Revisado en el navegador: cambiar la hora desde `/cita/<token>` y la marca en la agenda.
- **Arreglo de paso (también afectaba la reserva online)**: calcular horas dentro de la transacción superaba los 5 s por defecto de Prisma con la base lejana («transaction expired»). Ahora `SLOT_TRANSACTION` (20 s) en reservar y reagendar, y `computeSlots` hace sus consultas en paralelo (cargar horas bajó de ≈6 s a <3 s desde aquí). Confirmar el cambio todavía tarda unos segundos contra la base de desarrollo (EE. UU.); en Vercel, en la misma región que Neon, debería ser mucho menos.
- **Parcial / pendiente**: feriados (no hay calendario de feriados) y recursos por servicio (no existen); reagendar desde el portal con cuenta (PA19: ahí solo confirmar y cancelar, ya con los plazos de la sede); liberar el cupo a la lista de espera (PA16, ya hecho); citas grupales (no existen como tales).

### Resumen de PA16 · Lista de espera

- **Inscribir**: en la agenda, botón «Lista de espera (n)» (n = quienes sirven para el día que se mira) → panel con «Inscribir paciente» (paciente, profesional o «Cualquiera», desde/hasta, mañana/tarde, prioridad y nota). También desde el encabezado de la ficha («Lista de espera»). Un paciente no puede estar dos veces para el mismo profesional (409). Auditado.
- **Oferta automática** (`src/server/waitlist/WaitlistService.ts`): cuando una cita se cancela (agenda, recordatorio, enlace, portal) o cambia de hora o de profesional, el cupo libre se ofrece al grupo siguiente (3 por defecto, por prioridad y antigüedad), solo a quienes calzan (profesional, rango de fechas, mañana < 13:00 ≤ tarde) y no tienen otra cita a esa hora. Mensaje `oferta_lista_espera` por el servicio de mensajería (WhatsApp o correo, D-196) con el enlace `/lista-espera/<token>` (solo se guarda el hash). En horas de silencio el mensaje queda en cola y el vencimiento se corre.
- **El primero gana**: aceptar toma el candado de la sede, revisa que la hora siga libre (mismo cálculo que la reserva online) y que el paciente no tenga otra cita, crea la cita confirmada con un box libre y marca las demás ofertas como «tomada»; un índice único parcial asegura un solo `ACCEPTED` por cupo aunque dos lleguen a la vez. A los demás la página les dice «Otra persona tomó esta hora antes»; siguen en la lista. Si la oferta vence (30 min por defecto), el cron (`/api/cron/waitlist`, cada 5 min) la cierra y ofrece al grupo siguiente; las inscripciones con el rango ya pasado vencen.
- **Ofrecer a mano**: en el panel, «Ofrecer hora» muestra las horas libres del día elegido que calzan con la inscripción y envía la oferta con un toque. **Indicador**: «Horas recuperadas en 30 días».
- API: `GET/POST /api/waitlist`, `GET/POST/DELETE /api/waitlist/[id]`, `POST /api/public/waitlist/offers/[token]` (`accept`/`decline`, límite por IP `selfService`), `GET /api/cron/waitlist`.
- Pruebas: `npm run test:lista-espera` (calce; cancelar ofrece al grupo y con aceptación concurrente gana uno, el otro ve «ya fue tomada»; al vencer pasa al siguiente y no se ofrece a quien ya tiene cita a esa hora; cupo que dejó de ser válido 409; ruta pública y lista con sesión). Revisado en el navegador: tomar la hora desde `/lista-espera/<token>` («¡Listo! La hora es tuya»), el panel de la agenda con el indicador y el selector de horas.
- **Nota**: la reserva online deja al menos 2 horas de aviso, así que un cupo que se libera con menos de 2 horas no se ofrece (aviso visible en «Ofrecer hora»).
- **Parcial / pendiente**: «Avísame si se libera» en la reserva online (el paciente sin cuenta no está identificado hasta reservar; necesita un paso de datos propio); inscripción por servicio (las citas no tienen servicio, solo profesional); ofrecer el cupo al quitar un bloqueo o evento (hoy: cancelación y cambio de hora). Pantalla de ajustes para el tamaño del grupo y los minutos de la oferta (hoy quedan en 3 y 30 por defecto en la base).

### Resumen de PA01 · Feriados y cierres

- **Feriados de Chile** en la tabla `Holiday`, por año, nacionales y regionales (ISO 3166-2), cargados con `scripts/sync-holidays.ts` (simulación por defecto, `--apply` para escribir, `--prune` para quitar los que se movieron de fecha). No hay fechas escritas a mano en el código: cada fila guarda su fuente (D-200).
- **Configuración › Clínica › Feriados y cierres** (`/configuracion/feriados`): región de la sede (suma sus feriados regionales), feriados del año con «Trabajamos este día» / «Respetar feriado», y cierres propios con motivo. Al cerrar un día (o volver a respetar un feriado) aparecen las citas tomadas de ese día con «Mover»; además, la lista «Citas en feriados o cierres (próximos 6 meses)». Solo administración cambia; recepción ve. Auditado.
- **Disponibilidad**: `BookingService.computeSlots` salta los días cerrados, así la reserva online, el cambio de hora (PA15) y la lista de espera (PA16) no los ofrecen. La agenda no deja agendar ni mover una cita a un día cerrado (409 «Conflicto: la sede no atiende ese día (Navidad)…»); una cita que ya estaba se puede confirmar, cobrar o mover a otro día.
- **Agenda**: el nombre del feriado o cierre aparece en cada columna con la franja de bloqueo (vistas de día y semana, por profesional y por box; la vista de mes todavía no lo marca), y un aviso «N citas quedaron en un feriado o cierre» con acceso a cada cita.
- **Origen de la reserva** (para FI01): la reserva online guarda `c` y `utm_source`/`utm_medium`/`utm_campaign` del enlace en la cita. La confirmación de la reserva ya lleva el enlace para confirmar, cancelar o cambiar la hora (PA15).
- API: `GET/POST /api/clinic-settings/holidays` (`region`, `close`, `work`, `clear`).
- Pruebas: `npm run test:feriados` (reglas de días cerrados con región y excepción; normalización del script; un feriado no ofrece horas y la excepción las devuelve; cierre: bloquea agendar y mover, lista las citas por mover, auditoría; API pública de horas sin cupos en un cierre y feriados con sesión). Revisado en el navegador: la pantalla de feriados, un cierre con 14 citas tomadas visto en la agenda y quitarlo.
- **Parcial / pendiente**: fuente oficial (la API de feriados de Gobierno Digital no respondió desde aquí; en desarrollo se cargaron 2026 y 2027 desde Nager.Date, a revisar contra el Diario Oficial antes de producción); feriados por comuna (Arica y Chillán son comunales: hoy se aplican a toda la región); horario distinto por día de la semana (la reserva sigue de lunes a sábado con el horario de la sede).

### Resumen de PA17 · Sesiones grupales

- **Crear**: en la agenda, botón «Sesión grupal» → título, día, hora de inicio y fin, profesional, box y cupo (2 a 200). La sesión ocupa al profesional y al box como un bloque: no se puede crear encima de citas, otra sesión, eventos, vacaciones ni un día cerrado (PA01). Auditado.
- **Agenda**: un bloque violeta «Título · inscritos/cupo» con los nombres de pila; los inscritos no se dibujan como citas sueltas. Al tocarlo se abre el panel: «N de M inscritos · quedan K cupos», la lista con el estado de cada cita (tocar un nombre abre su cita normal: confirmar, llegó, cobro, atención), «Inscribir paciente» (buscar por nombre o RUT), quitar, «Cambiar hora o cupo» y «Cancelar sesión».
- **Cada inscrito es una cita normal** (`Appointment.groupSessionId`): recordatorios, confirmación, cobro y ficha funcionan igual. La cita no se puede mover sola (409 «Esta cita es parte de una sesión grupal…»; el botón «Reprogramar» no aparece): se mueve la sesión completa.
- **Cupo sin sobreventa**: inscribir crea la cita y después, en una transacción con `SELECT … FOR UPDATE` sobre la sesión, revisa la posición; si quedó fuera del cupo se borra y responde «La sesión está llena.» (prueba con inscripciones simultáneas). Un paciente no puede estar dos veces ni tener otra cita a esa hora.
- **Mover o cambiar cupo**: mover la sesión mueve todas sus citas activas (y reinicia el recordatorio); bajar el cupo por debajo de los inscritos se rechaza («Hay N inscritos…»). **Cancelar** la sesión cancela todas sus citas y avisa a cada paciente con la plantilla `cita_cancelada` (WhatsApp o correo, D-196); el panel dice a cuántos se avisó.
- La disponibilidad de la reserva online (`computeSlots`) y los choques de la agenda cuentan las sesiones activas como ocupadas.
- API: `GET/POST /api/group-sessions` (rango máx. 62 días), `PATCH/DELETE /api/group-sessions/[id]`, `POST/DELETE /api/group-sessions/[id]/participants`.
- Pruebas: `npm run test:sesiones-grupales` (crear con choques; inscribir hasta el cupo con carrera y «llena»; la cita sola no se mueve; mover la sesión mueve a todos y bajar el cupo se rechaza; cancelar avisa a todos; rutas HTTP). Revisado en el navegador: crear desde la agenda, inscribir a un paciente y abrir su cita desde el panel.
- **Parcial / pendiente**: la reserva online todavía no muestra los cupos de una sesión ni ofrece la lista de espera cuando está llena; «cualquier profesional» con reparto por turnos o por carga (necesita definir la regla con la clínica); unir los eventos de la clínica (ClinicEvent) con las sesiones; la vista de mes muestra a los inscritos como citas sueltas; el bloque grupal no se arrastra (se edita desde el panel). La plantilla de WhatsApp `cita_cancelada` necesita aprobación de Meta (el correo ya funciona).

### Resumen de PA11 · Gestión de recursos

- **Configuración › Clínica › Salas y equipos** (`/configuracion/recursos`, permiso Boxes): lista de boxes (vienen de Boxes, un recurso espejo por box), salas y equipos; agregar sala o equipo; «En mantención» / «Quitar mantención»; quitar (no si tiene citas futuras). Auditado.
- **Qué necesita cada tratamiento**: en la misma pantalla, cada tratamiento declara sus requisitos; un requisito puede tener varias opciones («Sala 1 o Sala 2»: basta una libre). El box no va aquí: se elige al agendar.
- **Al agendar** (`AppointmentsService` y planes de tratamiento): las sesiones de un plan reservan solas lo que piden sus tratamientos, eligiendo la alternativa libre (primero los requisitos con menos opciones). En la agenda, el formulario tiene «Salas y equipos (opcional)» para reservarlos a mano. Un recurso ocupado a esa hora, en mantención o un box en mantención dan choque («Conflicto de agenda: Láser CO2 está ocupado de 10:00 a 10:30», «… no hay ninguno libre entre Sala 1 y Sala 2…», «Box C está en mantención»); no se puede saltar como sobrecupo. Mover la cita revisa de nuevo sus recursos.
- La reserva online y la lista de espera ya no asignan un box en mantención.
- **Agenda**: vista «Por recurso» (una columna por sala o equipo con las citas que lo usan); en la vista por box, un box en mantención aparece bloqueado; el panel de la cita muestra «Salas y equipos».
- **Reportes**: «Ocupación por recurso» (boxes, salas y equipos: % de minutos reservados sobre el horario de la sede y número de citas del período).
- API: `GET/POST /api/resources`, `PATCH/DELETE /api/resources/[id]`, `GET/PUT /api/resources/treatments`; `resourceIds` en `POST /api/appointments` y `PATCH /api/appointments/[id]`.
- Pruebas: `npm run test:recursos` (elección con alternativas sin repetir; el mismo equipo a la misma hora choca, agregarlo después también, al cancelar se libera; equipo y box en mantención; ocupación; plan «Sala 1 o Sala 2» toma la libre y la tercera choca; la ruta sin sesión se rechaza). Revisado en el navegador: crear un equipo, asignarlo a un tratamiento, la vista por recurso, el selector del formulario y la ocupación en Reportes.
- **Parcial / pendiente**: la reserva online no cruza salas ni equipos (el paciente no elige servicio: igual que en PA16); un equipo con varias unidades (hoy cada recurso es una unidad: se crean «Láser 1» y «Láser 2» y se ponen como alternativas); las citas sueltas de la agenda no tienen tratamiento, así que solo los planes reservan solos (D-202); ficha de mantenciones con calendario y responsable (GC10).

### Resumen de OP01 · Automatizaciones de citas

- **Tareas › Automatizaciones de citas** (`/tareas/automatizaciones`, botón en Tareas; solo administración): lista de reglas con interruptor, «Cuándo → Qué hace» y lo que hicieron en 30 días; crear, editar y borrar en un panel lateral; **Registro** de cada regla en un panel lateral (paciente con nombre corto, hora de la cita, qué hizo y estado: hecha, omitida, con error).
- **Cuándo**: se agenda una cita; sigue sin confirmar X horas antes; se cancela; el paciente no vino; se atendió (al instante o X horas después, para un seguimiento); quedó sin cobrar X horas después; consentimiento de la cita sin firmar X horas después de crearlo.
- **Qué hace**: crear una tarea (título con {paciente}, {fecha}, {hora}, {profesional}; para recepción, administración o el profesional de la cita; con plazo), enviar un mensaje al paciente por el servicio de mensajería («Recordatorio de cita» con el enlace para confirmar, o «Cita cancelada»; solo los que calzan con el disparador) o avisar al equipo (aviso interno a recepción, administración o el profesional; sin datos clínicos).
- **Una sola vez por regla y cita** (`AutomationRun` único; se prueba con dos barridos a la vez). **Desde que se enciende**: una regla nueva, encendida otra vez o con otro «cuándo» no actúa sobre lo que ya pasó. **Sin ciclos**: las acciones no cambian la cita. **Canales apagados o sin consentimiento**: queda «omitida» con el motivo. **Cita borrada**: el registro queda como «Cita borrada».
- Corre al instante al agendar, cancelar o cambiar el estado desde la agenda, y cada 5 minutos con `/api/cron/appointment-automations` (lo que depende del tiempo y lo que entra por la reserva online, el enlace o el portal). Se revisó el motor de flujos del CRM (XC08) antes de hacerlo: no sirve para citas (D-203).
- Las tareas creadas se ven en Tareas como «Automatización de citas» y no las cierra la sincronización de las reglas fijas.
- API: `GET/POST /api/automations`, `PATCH/DELETE /api/automations/[id]`, `GET /api/automations/[id]/runs`, `GET /api/cron/appointment-automations`.
- Pruebas: `npm run test:automatizaciones` (validación y texto; al agendar crea una sola tarea aunque corra dos veces a la vez y no actúa sobre citas anteriores a la regla; sin confirmar 48 h antes: nada fuera de la ventana, un solo recordatorio dentro y nada si se confirmó; cancelada avisa al equipo, apagada no actúa y la cita borrada deja el registro; rutas sin sesión y cron sin secreto se rechazan). Revisado en el navegador: crear una regla y el registro en el panel lateral.
- **Parcial / pendiente**: «documento por firmar» (no existe firma de documentos aparte del consentimiento en la ficha); filtrar reglas por profesional, box o servicio; el disparador «consentimiento sin firmar» no tiene prueba de integración (usa la misma consulta que la regla fija de Tareas).

### Resumen de PS04 · Almacenamiento por plan

- **Registro de cada archivo** (`StoredFile`) con su sede, categoría (imágenes, DICOM, documentos, adjuntos, firmas, otros), tamaño y estado. El uso de la sede es lo guardado más las reservas vigentes (`src/server/storage/StorageService.ts`; reglas puras en `src/lib/storage/storageLimits.ts`).
- **Reservar → subir → confirmar**: la subida de imagenología (`POST /api/imaging/upload`) reserva el tamaño con el candado de la sede antes de subir, así dos subidas simultáneas que juntas pasan el tope no entran las dos; si la subida falla se libera, y una reserva sin confirmar deja de contar a los 30 minutos. Sobre el tope responde **507** con `code: "STORAGE_FULL"`, un mensaje amable y el enlace al plan (misma pestaña). Al guardar el estudio, el archivo queda asociado a él.
- **Tope**: el ajuste propio de la sede (super-admin › sede › «Espacio propio (GB)») o el del plan por nombre: Basic 10 GB, Pro 100 GB, Enterprise 1 TB; sin plan reconocido, 10 GB (hasta que exista PS03).
- **Avisos** a administración al 80 %, al 95 % (también por correo) y al llenarse, una vez por nivel (`Clinic.storageAlertLevel`, con condición para que dos subidas no avisen dos veces); queda en el Historial. Si el uso baja, el nivel baja sin avisar.
- **Pantallas**: Configuración › Plan muestra la barra con el uso por categoría; Ficha › Documentos, una barra chica para quien puede subir, y el panel de subida explica «espacio lleno» con el enlace al plan. `GET /api/storage/usage` (solo totales).
- **Script** `scripts/storage-usage.ts`: simula por defecto; `--apply` registra los estudios ya subidos (idempotente); `--head` pide el tamaño de las imágenes públicas antiguas.
- **Decisión** (D-204): un registro con borrado lógico sigue contando mientras su archivo exista; deja de contar cuando el archivo se borra del almacenamiento.
- Pruebas: `npm run test:espacio` (unitarias de tope, niveles y formato; contra la base: reservar, confirmar, liberar, 507 sobre el tope, dos subidas simultáneas, reserva vencida, avisos una vez por nivel; HTTP sin sesión): 6/6 contra la base y el servidor 3100. La reserva espera hasta 10 s para abrir la transacción (con una red lenta, 2 s no alcanzaban).
- **Parcial / pendiente**: revisar las pantallas en el navegador; la firma del profesional (es de la persona, no de una sede), el logo, las portadas y las imágenes de correo todavía no se cuentan; los adjuntos (PA03), documentos (PA07) y DICOM (PA18) usarán el mismo servicio.

### Resumen de PA14 · Imágenes del paciente (el resto)

- **Tipo de estudio** (`PatientImaging.kind`): foto clínica, radiografía o imagen, examen en PDF y DICOM; las fotos llevan **zona** y se pueden vincular a un **tratamiento** (y, por API, a una cita o atención; se verifica que sean del mismo paciente y sede).
- **Sin metadatos**: antes de guardar se quitan EXIF (ubicación GPS, cámara, fecha), XMP, IPTC y comentarios de JPG, PNG y WebP, sin librerías (`src/server/imaging/stripMetadata.ts`).
- **Consentimiento de fotos** (`PatientConsent`, alcance PHOTOS): subir una foto clínica sin él responde **409** `PHOTO_CONSENT_REQUIRED`; el panel de subida lo muestra y permite registrarlo ahí mismo (quién lo da y su relación, para menores o representantes), con el texto guardado y en el Historial (`/api/patients/[id]/consents`). La firma en pantalla o a distancia es PA04.
- **Ficha › Documentos**: cuadrícula por fecha con miniaturas, filtro por tipo con contadores, y **«Comparar antes y después»** (superposición dentro de la app con deslizador, Esc cierra) cuando hay dos o más fotos de la misma zona. Barra de espacio (PS04).
- **Descargar** (no solo ver) exige el permiso de exportar Pacientes, responde como adjunto en la misma pestaña y queda en el Historial y en el registro de accesos clínicos.
- **DICOM**: se reconoce por su firma y responde 415 `DICOM_USE_IMPORTER` con instrucciones, hasta que exista el importador de PA18.
- Pruebas: `npm run test:fotos` (EXIF de JPG/PNG/WebP, DICOM y HEIC, zonas comparables, consentimiento contra la base, HTTP sin sesión): 6/6; `test:imaging` (la subida ahora reserva espacio) 6/6.
- **Parcial / pendiente**: **HEIC → JPEG** necesita agregar la dependencia `heic-convert` (instalar paquetes quedó bloqueado sin tu aprobación; sigue el rechazo con instrucciones); las miniaturas son la imagen completa achicada en pantalla (reducirlas en el servidor necesita una librería de imágenes); DICOM con PA18; revisar en el navegador.

### Resumen de PA03 · Ficha: adjuntos e historial de cambios

- **Versiones** (`ClinicalRecordVersion`): cada guardado de la atención (borrador de la consola), de una ficha de plantilla y de los antecedentes guarda quién, cuándo, qué campos cambiaron y su valor antes y después, **cifrado**. El autoguardado de la misma persona se agrupa en una versión si la anterior es suya y de hace menos de 10 minutos; si un cambio vuelve al valor original, sale de la versión (`src/server/clinical/ClinicalVersions.ts`).
- **Conflicto**: la consola manda la versión que tenía al guardar (`baseVersion`); si otra persona guardó después, responde **409** `CLINICAL_EDIT_CONFLICT` («Conflicto: otra persona editó…») en vez de pisar su trabajo. Las versiones propias (otra pestaña) no cuentan.
- **Anexos** (`ClinicalAddendum`): lo cerrado no se edita; la corrección queda como anexo cifrado con autor y hora. Solo en atenciones cerradas (abierta → 409), solo profesionales con permiso de editar atenciones y con PIN; queda en el Historial como evento de seguridad.
- **Adjuntos** (`ClinicalAttachment`): PDF o imágenes en la atención, con la misma revisión de firma de archivo y sin metadatos; privados, cuentan en el espacio de la sede (PS04, categoría adjuntos) y se ven dentro de la app.
- **Pantallas**: Historia clínica › «Historial de cambios» (panel lateral con la línea de tiempo, antes → después, anexos y adjuntos, y «Agregar anexo a una atención cerrada»); en la consola de la atención, «Adjuntos de la atención» (solo lectura si la atención es de solo lectura).
- API: `GET /api/patients/[id]/clinical-history`, `POST /api/clinical-visits/[visitId]/addenda`, `GET/POST /api/clinical-visits/[visitId]/attachments`, `GET /api/clinical-visits/[visitId]/attachments/[attachmentId]/file`. Todas exigen permiso clínico y PIN, y registran el acceso.
- **Decisión** (D-205).
- Pruebas: `npm run test:historial` (diferencias y agrupación; contra la base: versiones cifradas y agrupadas, conflicto, anexo solo en cerradas y sin tocar lo cerrado, otra sede 404, adjunto PDF que descuenta espacio, HTML rechazado; HTTP sin sesión). Hoy solo pasó la unitaria: la base no respondía.
- **Parcial / pendiente**: aplicar la migración `20261205030000_clinical_versions` en desarrollo y correr las pruebas contra la base; revisar en el navegador; el conflicto solo se revisa en la consola (fichas de plantilla y antecedentes guardan versión sin revisar conflicto); borrar adjuntos no está (se conserva todo).

### Resumen de PA07 · Documentos personalizables

- **Tipos nuevos** de plantilla: orden de examen, presupuesto, receta y documento libre. Se escriben con el editor de texto (títulos, negrita, cursiva, listas, alineación y «Salto de página») en **Plantillas › Documentos**; administración crea todos y el profesional, órdenes y recetas propias.
- **Datos automáticos** (`src/lib/documents/documentTemplate.ts`): paciente (nombre, RUT, nacimiento, edad, teléfono, correo, dirección), profesional (nombre, RUT, especialidad), sede (nombre, dirección, teléfono, correo), fecha, cita (fecha y hora) y tratamiento (nombre, detalle con precios y total). Un dato desconocido se marca en el editor y el servidor no lo guarda.
- **Versiones**: cada guardado que cambia nombre, texto o campos crea una versión (`FormTemplateVersion`, copia fija); el panel muestra quién y cuándo. Cada documento guarda la versión que usó.
- **Ficha › Documentos › Nuevo documento**: elegir plantilla (y, si aplica, cita y tratamiento), **vista previa** en PDF marcada como borrador dentro del panel (avisa los datos que faltan), **Emitir y guardar** (PDF privado, cuenta en el espacio de la sede como documento) y luego **Ver**, **Correo** (PDF adjunto al correo del paciente) o **Portal** (aparece en Documentos del portal; se puede quitar).
- **PDF en el servidor** (`src/server/documents/documentPdf.ts`, jsPDF): membrete con logo, datos y color de la sede (sin logo, solo el nombre), título, texto con saltos de página automáticos y manuales, firma (nombre, especialidad y RUT; la imagen de firma solo si emite el mismo profesional) y pie «Página x de y».
- **Acceso**: receta, orden, informe y consentimiento son clínicos (solo personal clínico, con PIN y registro de acceso); presupuesto, certificado y documento libre también para quien edita Pacientes. Queda en el Historial al emitir, enviar o publicar.
- **Gancho de firma (PA05)**: `PatientDocumentsService.attachSignedPdf` reemplaza el PDF por el firmado y marca el documento como firmado (estado SIGNED); todavía no lo llama ninguna ruta.
- API: `GET/POST /api/patients/[id]/documents`, `POST /api/patients/[id]/documents/preview`, `GET /api/patients/[id]/documents/[documentId]/file`, `POST /api/patients/[id]/documents/[documentId]/share`, `GET /api/form-templates/[id]/versions`, `GET /api/portal/[slug]/documentos/emitidos/[id]`. El correo admite adjuntos (`deliverEmail`); con `MAIL_DRY_RUN=1` el adjunto queda en `.email-outbox/`.
- **Decisión** (D-206).
- Pruebas: `npm run test:documentos` (datos usados y desconocidos; lectura del texto; reemplazo como texto sin HTML y marca de lo que falta; PDF con tildes, ñ, salto de página y varias páginas; contra la base: versiones, emitir, quién ve los clínicos, otra sede 404, portal y correo de prueba; HTTP sin sesión). Hoy pasaron las 4 unitarias; las de base y HTTP quedaron saltadas.
- **Parcial / pendiente**: aplicar la migración y correr las pruebas contra la base; revisar en el navegador; **WhatsApp** (la mensajería solo envía plantillas aprobadas por Meta, sin documento); fuente embebida (las fuentes estándar cubren español: ñ, tildes, ¿, ¡; lo demás se simplifica); tablas en el texto; las plantillas de informe, consentimiento y certificado siguen siendo formularios por campos (no se emiten desde «Nuevo documento» hasta tener texto).

### Resumen de PA04 · Consentimientos: firma a distancia y en tableta

- **Consentimientos por procedimiento**: en Plantillas › Documentos, tipo «Consentimiento» con texto y datos automáticos (puede haber varios, uno por procedimiento; el consentimiento por campos de siempre sigue en su pestaña). **«Se pide en»** asocia cada uno a tratamientos y tipos de atención.
- **La cita** (panel de la Agenda) muestra los que pide (por los tratamientos de su plan y su tipo de atención): Firmado, Enlace enviado o Pendiente, con **Enviar enlace** (WhatsApp o correo según el paciente, con «Copiar») y **Firmar en tableta**.
- **Enlace `/firmar/[token]`** (página pública, para celular): primero pide la **fecha de nacimiento** del paciente (o su RUT si no está registrada) y recién ahí muestra el texto; 5 errores bloquean el enlace. Luego quién firma (paciente, madre o padre, tutor u otro representante), nombre, firma con el dedo y aceptación. Vence a los 7 días o un día después de la cita; firmado, anulado o vencido responde 410.
- **Copia fija**: al enviar se guarda el texto con los datos ya puestos; si la plantilla cambia después, vale la copia. Al firmar se guarda el `PatientConsent` con el texto, la **firma cifrada**, la IP, el navegador, la hora y la versión, y el **PDF firmado** queda en Ficha › Documentos (estado Firmado).
- **Tableta en recepción**: superposición de pantalla completa en el mismo equipo; Esc no la cierra y, antes de firmar, «Salir (equipo)» pide el PIN de quien la abrió (si tiene PIN). Vence en 2 horas.
- **Inicio de la atención**: la antesala muestra los consentimientos que pide el tipo de atención elegido y no deja iniciar hasta que estén firmados (también lo revisa el servidor).
- **Revocar** (Ficha › Documentos › Consentimientos vigentes) pide el motivo; queda quién, cuándo y por qué, y vuelve a pedirse la firma.
- Mensaje nuevo del catálogo: `firma_consentimiento` (falta aprobarlo en Meta; mientras tanto sale por correo).
- API: `GET /api/appointments/[id]/consents`, `POST /api/consent-requests`, `POST /api/consent-requests/[id]/cancel`, `GET/PUT /api/form-templates/[id]/consent-requirements`, `POST /api/patients/[id]/consents/[consentId]/revoke`, públicas `GET /api/public/consents/[token]`, `POST …/verify` y `POST …/sign`.
- **Decisión** (D-207).
- Pruebas: `npm run test:consentimientos` (identidad por fecha o RUT; firma solo PNG; copia en texto plano; contra la base: requisito por tipo de atención, verificación con bloqueo, firma con la copia fija aunque cambie la plantilla, firma cifrada, PDF archivado, reuso 410, vencido 410, tableta anulada, revocación con motivo; HTTP). Hoy pasaron las 2 unitarias; el resto quedó saltado sin base.
- **Parcial / pendiente**: aplicar la migración y correr las pruebas; revisar en el navegador y en un celular; aprobar la plantilla en Meta; regla de OP01 para enviarlo solo; firmar lo pendiente desde el portal (PA19); las citas no tienen tratamiento propio (se usa el del plan y el tipo de atención).

### Resumen de GC08 · Presupuestos de tratamiento

- **Ficha › Tratamientos › Presupuestos**: «Crear presupuesto» trae las etapas del plan activo (cada tratamiento del plan es una etapa, en su orden) con el **precio del catálogo**; se pueden agregar tratamientos o ítems libres y ajustar cantidad y precio. Descuento general (porcentaje o monto, con motivo obligatorio) con el **mismo tope de la caja**: sobre el tope, el servidor pide el correo y la contraseña de un Administrador (queda quién autorizó). Vigencia (30 días por defecto, fin del día en hora de Chile), condiciones de pago y observaciones. Queda como **borrador** (se puede editar o borrar).
- **PDF**: membrete de la sede, texto de la plantilla **BUDGET** de PA07 si la sede tiene una (variables nuevas `presupuesto.numero`, `presupuesto.total`, `presupuesto.vigencia`, `presupuesto.condiciones`), tabla de ítems por etapa con descuento y total, totales, condiciones y vigencia. El borrador se ve como vista previa.
- **Enviar** (correo con el PDF adjunto y el enlace, WhatsApp con el enlace, portal): el PDF queda en Ficha › Documentos y los precios quedan fijos (si el catálogo cambia, el presupuesto mantiene los suyos). Reenviar crea un enlace nuevo. Si no sale por ningún canal, se muestra el enlace para copiarlo.
- **Estados**: borrador, enviado, aceptado, rechazado y **vencido** (al pasar la vigencia sin respuesta).
- **Aceptación** por el enlace `/presupuesto/[token]` (pide antes la fecha de nacimiento o el RUT, 5 errores bloquean el enlace) o desde el **portal** (Mi tratamiento), **completa o por etapas**, con nombre; queda la hora, la vía y la IP. La recepción también puede registrar la respuesta dada en persona. Solo se responde una vez.
- **Al aceptar**: las etapas aceptadas quedan en el plan del presupuesto (o en uno nuevo con su nombre), listas para agendar. La **Caja** tiene la pestaña **Presupuestos** con lo pendiente por presupuesto; «Cobrar» crea el cobro de lo pendiente al precio del presupuesto (sin volver a pedir la autorización del descuento) y abre el pago o abono. Lo cobrado se calcula desde las líneas de cobro (`SaleItem.budgetItemId`), sin contar anulados ni devueltos.
- Mensaje nuevo del catálogo: `presupuesto_enviado` (falta aprobarlo en Meta).
- API: `GET/POST /api/patients/[id]/budgets`, `GET/PATCH/DELETE /api/budgets/[budgetId]`, `GET …/file`, `POST …/send`, `POST …/respond`, `POST …/charge` (caja abierta), `GET /api/caja/presupuestos`, públicas `GET /api/public/budgets/[token]`, `POST …/verify`, `POST …/respond` y `POST …/file`, y portal `GET /api/portal/[slug]/presupuestos` y `POST …/[id]`.
- **Decisión** (D-208).
- Pruebas: `npm run test:presupuestos` (totales, descuento por ítem y general repartido sin perder pesos, descuentos inválidos, tope, vencimiento, aceptación por etapas y pendiente; contra la base: tope con autorización, crear, enviar con PDF, identidad en el enlace, aceptar una etapa, no responder dos veces, pendiente en caja y cobro). Hoy pasaron las 4 unitarias; la de integración quedó saltada sin base. Revisado en el navegador: la página pública abre sin sesión y responde bien a un enlace inválido; el PDF de ejemplo se revisó como imagen.
- **Parcial / pendiente**: aplicar la migración y correr las pruebas; revisar el flujo completo en el navegador y en un celular; aprobar la plantilla en Meta; el descuento por ítem existe en el cálculo pero la pantalla solo ofrece el descuento general.

### Resumen de GC04 · Laboratorios y exámenes

- **Orden de examen** desde la consulta (etapas Diagnóstico y Cierre, con la cita) y desde Ficha › Documentos: exámenes del **catálogo de la sede** (con código opcional) o escritos a mano, laboratorio e **indicaciones** (cifradas). Genera el PDF con la plantilla **ORDER** de PA07 (la del profesional o la de la sede; sin plantilla, una simple) con la tabla de exámenes y la firma del profesional cuando la crea él mismo; queda en Ficha › Documentos.
- **Entregar o enviar**: correo al laboratorio configurado con el PDF, correo al paciente, portal o «entregada en mano». HL7 o FHIR, más adelante.
- **Estados**: solicitada, enviada, resultado recibido (o parcial «x de y») y revisada; se anula con motivo mientras no tenga resultados. Un resultado que llega después de revisar vuelve a pedir revisión.
- **Resultado**: PDF (solo PDF, hasta 15 MB, se revisan los bytes) y/o valores con unidad, rango y marca **fuera de rango puesta a mano** (alto, bajo, alterado), observaciones; todo cifrado. Puede cubrir solo algunos exámenes (parcial). Para adjuntarlo hay que **confirmar que el nombre y el RUT del documento son del paciente** (queda quién lo confirmó); un resultado enviado a la orden de otro paciente se rechaza.
- **Alerta**: el profesional que pidió la orden recibe una alerta interna «Resultado de examen por revisar» (sin nombres de exámenes ni valores, y sin correo). Marca «revisada» con nota opcional cifrada.
- **Ficha › Documentos** tiene el filtro **«Exámenes»** (órdenes y resultados). **Catálogo y laboratorios** se administran desde el mismo panel.
- Acceso: todo es clínico (solo personal clínico y con el PIN de la ficha) y cada lectura o cambio queda en el registro de accesos clínicos.
- API: `GET/POST /api/patients/[id]/exam-orders`, `POST /api/exam-orders/[orderId]/send`, `…/results` (formulario con `data` y `file`), `…/review`, `…/cancel`, `POST /api/exam-orders/catalog` y `POST /api/exam-orders/labs`.
- **Decisión** (D-209).
- Pruebas: `npm run test:examenes` (estados, parciales, valores y marca de fuera de rango, PDF; contra la base: crear con PDF e indicaciones cifradas, entregar, rechazar sin confirmar paciente, de otro paciente y lo que no es PDF, resultado parcial con alerta, revisar, no anular con resultados, anular). Hoy pasaron las 2 unitarias; la de integración quedó saltada sin base.
- **Parcial / pendiente**: aplicar la migración y correr las pruebas; revisar con una orden de prueba en el navegador; HL7 o FHIR; leer el RUT dentro del PDF para avisar solo (hoy la verificación es manual).

### Resumen de IA05 · Resumen clínico de un vistazo

- **Botón «Resumen clínico»** en el encabezado de la ficha (solo profesional o administración, con acceso clínico) y en la consola de la consulta, bajo el encabezado. Abre un panel lateral sin salir de la pantalla.
- **Secciones** (`src/lib/clinical/clinicalSnapshot.ts`, sin base ni IA): **alertas** (alergias y enfermedades de antecedentes, ignorando «no», «niega», «ninguna»…, y órdenes de examen con valores fuera de rango), **diagnósticos** distintos de las atenciones cerradas (del más reciente, con cuántas veces se repite, máx. 8), **medicamentos** (antecedentes más la última receta, sin repetir, máx. 12), **últimos exámenes** (GC04, máx. 5), **tratamientos en curso** con avance y **última evolución**.
- **Cada ítem lleva a su origen**: abre un segundo panel con la atención completa (motivo, diagnóstico, evolución, receta, indicaciones, plan, derivación) o con la orden de examen y sus resultados.
- Acceso: la misma ruta del resumen para imprimir (`GET /api/patients/[id]/clinical-summary`, ahora también devuelve `snapshot`): profesional o administración, PIN de la ficha y registro de acceso; respuesta `private, no-store`. Si la tabla de exámenes aún no existe en la base, el resumen sale sin ellos.
- **Decisión** (D-213).
- Pruebas: `npm run test:resumen` (alertas y negaciones, diagnósticos sin repetir con conteo, medicamentos sin repetir, última evolución, límites y ficha vacía). Hoy pasaron las 5 unitarias.
- **Parcial / bloqueado**: el **resumen redactado por IA** (el que pide la ficha de IA05) no se construyó: mandaría datos clínicos a un proveedor de IA, lo que el proyecto no permite sin PS03 (proveedor con acuerdo de tratamiento de datos, anonimización y registro). Revisar en el navegador con un paciente de prueba.

### Resumen de XC13 · Fichas por especialidad

- **Especialidades nuevas** (`src/lib/clinical/attentionTypes.ts`): **odontología** (evaluación inicial con examen extra e intraoral, higiene, estado periodontal, riesgo de caries, piezas con hallazgos en numeración FDI, radiografías y plan por etapas; procedimiento con piezas, anestesia, materiales y próxima etapa; control) y **fonoaudiología** (evaluación por áreas: lenguaje, habla, voz, audición, deglución con consistencia segura y fluidez, cada una se abre al marcarla; pruebas aplicadas, diagnóstico y objetivos; sesión; reevaluación). Antes usaban la ficha de medicina y de terapia ocupacional. **Estética** suma «Tratamiento estético por sesiones» (objetivo, protocolo y parámetros, sesión n de m, tolerancia, fotos y cuidados). **Medicina general** ya tenía su ficha con las etapas clásicas (signos vitales, examen, diagnóstico y receta).
- Cada una trae motivos frecuentes, indicaciones, técnicas, ayudas para la nota SOAP y destino de derivación. La especialidad se reconoce por la profesión (odontólogo, dentista, fonoaudiólogo) o por el texto, ahora también con tildes («estética», «fonoaudióloga»). Los tipos propios que esos profesionales crearon antes siguen apareciendo.
- **Plantillas › Fichas por especialidad** (solo administración): lista de los tipos de atención de fábrica por especialidad, con «De fábrica» o «Ajustada · versión N». **Editar campos** abre un panel para cambiar bloques y campos (nombre, tipo, opciones, unidad, escala, «mostrar el valor anterior», ancho, ayuda, orden, agregar y quitar), el formato de la nota y la duración, sin programar. Cada guardado es una **versión** con quién, cuándo y qué cambió; una versión anterior se puede cargar en el editor y guardar de nuevo. **Volver a la de fábrica** deja también una versión en el historial.
- El ajuste vale solo para la sede. Las atenciones ya registradas no cambian (guardan su copia de la estructura) y un campo que se mantiene conserva su id, así que sigue mostrando el valor de la atención anterior. Si dos personas editan a la vez, la segunda recibe un aviso (409) en vez de pisar el cambio. Queda en el Historial de actividades.
- **Validación del esquema** (`src/lib/clinical/attentionSchema.ts`): hasta 12 bloques, 30 campos por bloque y 120 en total; ids únicos; listas con al menos dos opciones sin repetir; escalas enteras con mínimo menor que máximo y hasta 20 pasos; «mostrar si» solo hacia un campo anterior y con una opción que exista; en los tipos con pasos (nutrición), cada bloque de la evaluación en un paso. Los campos nuevos quedan como `s.<tipo>.<id>`.
- API: `GET /api/attention-types/schemas`, `GET`, `PUT` y `DELETE /api/attention-types/schemas/[key]`.
- **Decisión** (D-214).
- Pruebas: `npm run test:fichas` (todo el catálogo de fábrica pasa la validación sin cambios, especialidades nuevas, ids de campos nuevos, errores, aplicar y resumir cambios, orden de claves de la base; contra la base: versiones, conflicto 409, «sin cambios», lo ve el profesional, otra sede no, volver a la de fábrica y «atención libre» no se ajusta). Hoy pasaron las 6, incluida la de integración.
- **Parcial / pendiente**: confirmar con el equipo qué otras especialidades faltan; editar «mostrar si» desde la pantalla (hoy se conserva o se quita); una atención de prueba con la ficha nueva (necesita `CLINICAL_DATA_KEY` en desarrollo).

### Pruebas contra la base del 2026-12-05

La base de desarrollo volvió a responder. Las migraciones de PA03, PA07, PA04, GC08 y GC04 ya estaban aplicadas en desarrollo y se aplicó la de XC13. Resultados: documentos (PA07) 7 de 7, presupuestos (GC08) 5 de 5, fichas (XC13) 6 de 6 y resumen (IA05) 5 de 5. Las pruebas que **guardan datos cifrados** (versiones de la ficha en PA03, firmar y revocar en PA04, la orden de examen en GC04) quedan **bloqueadas** porque el `.env` de desarrollo no tiene `CLINICAL_DATA_KEY`: no se probó con una clave inventada porque la primera escritura cifrada deja en la base el registro de control (`CryptoCanary`) amarrado a esa clave y la clave real dejaría de funcionar (hoy no hay registro de control ni datos cifrados en desarrollo). Las pruebas HTTP necesitan el servidor andando.

### Resumen de PS03 · Límites por plan y módulos de IA

- **Catálogo** (`src/lib/plans/catalog.ts`), copiado de la página de precios publicada: Basic, Pro y Enterprise con precio, profesionales incluidos y máximo, usuarios de apoyo, sedes, boxes, boletas y almacenamiento; la **matriz de 65 funcionalidades** (43, 57 y 65 incluidas, con el alcance en texto cuando es parcial) y los **6 módulos de IA** con su precio, unidad, planes donde se venden y la prueba en Basic.
- **Lo permitido** (`src/lib/plans/entitlements.ts`, sin base): plan + profesionales y sedes adicionales + **excepciones del super-admin** (topes y funcionalidades) + tope propio de espacio (PS04). Una sede **«grandfathered»** (anterior a los planes) conserva todo lo de Enterprise y mantiene el nombre de su plan; la IA en la ficha que Zensya ya había habilitado cuenta como Notas y Resumen.
- **Servidor** (`src/server/plans/EntitlementsService.ts`): `getEntitlements(clinicId)` en caché de 60 s (el super-admin la limpia al guardar), `requireFeature()` (403 «… está disponible desde el plan Pro») y topes al crear: **profesionales** (Basic, máximo 20), **usuarios de apoyo** (Basic, 3; administración no cuenta) y **boxes** (Basic, 5), también al sumar a alguien a otra sede (409 con un mensaje que lleva a Plan). Si una sede baja de plan **no se borra nada**: lo que tiene se queda y solo no puede agregar más.
- Funciones que ya existían y ahora dependen del plan: **citas grupales** y **lista de espera** (Pro), **portal del paciente** (activarlo, Enterprise) y **puntaje de leads con IA** (Pro). En la interfaz, `usePlan()`, `useFeature()` y `<PlanGate>` muestran la tarjeta **«Disponible en Pro»** (con «Ver planes» para administración); si el plan no carga, no se esconde nada y decide el servidor.
- **Configuración › Plan**: plan y estado, **uso frente a los topes**, módulos de IA (activo, prueba o no contratado), **qué incluye cada plan** por módulo y el espacio.
- **Super-admin** (panel de cada sede): plan, «grandfathered», adicionales, módulos de IA, excepciones de topes («ilimitado» o un número) y de funcionalidades, y nota; queda en el historial de la sede («Plan, adicionales o excepciones editados»). Las sedes nuevas nacen con su plan (Basic si no se indica) y sin «grandfathered»; cambiar el nombre del plan en los datos comerciales también cambia la suscripción.
- API: `GET /api/plan`, `GET` y `PUT /api/super-admin/clinics/[clinicId]/subscription`.
- **Decisión** (D-215).
- Pruebas: `npm run test:planes` (matriz publicada y conteos, plan con adicionales y excepciones, «grandfathered», módulos de IA y prueba, topes y bajar de plan; contra la base con una sede de prueba en Basic: el sexto box se rechaza, la lista de espera da 403, una excepción lo permite y quitarla no borra lo creado). Hoy pasaron las 6.
- **Parcial / pendiente**: **el equipo decide en qué plan quedan las sedes actuales** (hoy todas «grandfathered»); **sedes** por organización (falta el grupo de sedes de OP05: hoy cada sede la crea el super-admin); **boletas** (OP08); **cuotas de prueba de IA** en Basic (10 dictados, 5 resúmenes, 30 conversaciones, 50 respuestas) y los demás alcances parciales de la matriz (3 plantillas, 100 contactos, 3 meses de reportes…), que hoy se muestran pero no se cuentan; el cobro de adicionales y del plan es PS02; dejar en solo lectura lo que sobra al bajar de plan (hoy se conserva y se bloquea agregar).

### Resumen de GC05 · Convenios

- **Configuración › Convenios** (solo Administración; desde el plan Pro, las sedes «grandfathered» lo tienen): entidades (isapre, empresa, seguro u otro) con RUT, contacto, notas y **plazo de pago**; cada una con **tarifas** por prestación o una **general** para todas: precio del convenio (vacío = el de lista), cobertura en **porcentaje**, **monto por atención** o **copago fijo** del paciente, y **vigencia**. No se aceptan dos tarifas de la misma prestación con vigencias que se cruzan (409 con las fechas de la otra). Desactivar un convenio o quitar una tarifa no borra nada.
- **Ficha del paciente**: tarjeta «Convenios» con el N.º de afiliado, el titular y hasta cuándo vale; la editan recepción (caja) y quien edita pacientes. Si la sede no tiene convenios, la tarjeta no aparece.
- **Caja**: al elegir al paciente aparecen sus convenios vigentes (si tiene uno, queda elegido). Las prestaciones toman el precio del convenio y el resumen muestra «Cubre …» y «Paga el paciente»; una prestación sin tarifa se cobra a precio de lista con un aviso. El servidor recalcula todo con el mismo cálculo (`src/lib/agreements/coverage.ts`): la venta guarda la parte de la entidad (`agreementAmount`) y el saldo del paciente es solo su parte; si el convenio cubre todo, el cobro queda pagado sin pasar por la caja. La parte de la entidad queda como **cuenta por cobrar** con una copia del detalle: **cambiar la tarifa no toca lo vendido**. Los descuentos de la sede bajan primero la parte del paciente.
- **Anular** un cobro con convenio anula su cuenta por cobrar; si ya está facturada o pagada, primero hay que volverla a «por facturar».
- **Reportes › Convenios**: atenciones con convenio por período, entidad y estado (por facturar, facturada, pagada, anulada), totales por entidad y **exportación a Excel (CSV)**, que queda en el historial. Administración marca la factura (N.º y fecha; el vencimiento sale del plazo del convenio), el pago (monto que llegó y referencia) o lo deshace; cada cambio queda en el historial.
- API: `GET`/`POST /api/agreements`, `PATCH /api/agreements/[id]`, `POST /api/agreements/[id]/tariffs`, `PATCH`/`DELETE /api/agreements/[id]/tariffs/[tariffId]`, `GET`/`POST /api/patients/[id]/agreements`, `DELETE /api/patients/[id]/agreements/[paId]`, `GET /api/caja/convenios?patientId=`, `GET /api/agreements/receivables` (con `formato=csv`) y `PATCH /api/agreements/receivables/[id]`. `POST /api/caja/ventas` acepta `agreementId`.
- **Decisión** (D-216).
- Pruebas: `npm run test:convenios` (copago, porcentaje y monto; tarifa específica antes que la general; vigencias; descuentos; y contra la base: el paciente sin el convenio no lo usa, la venta se divide, el paciente paga su parte y el cobro queda pagado, la tarifa nueva no toca lo vendido pero sí la venta siguiente, la factura vence según el plazo, la facturada impide anular, la anulada no suma). Hoy pasaron las 5.
- **Parcial / pendiente**: la **factura a la entidad** se emite fuera (OP06) y aquí solo se anota su número; las **reglas de comisión por convenio** van con GC03; los cobros de convenios en el **flujo de caja** van con OP04; no hay importación masiva de tarifas ni de afiliados.

### Resumen de GC02 · Pagos y gastos

- **Caja › Gastos** (`/caja/gastos`; Administración registra y paga, quien tiene Reportes consulta; enlaces desde la caja y desde Reportes): pestañas **Gastos**, **Por pagar**, **Proveedores** y **Centros de costo**.
- **Gasto**: descripción, monto, fecha, proveedor, categoría (las mismas de la caja), centro de costo, N.º de documento, notas, **vencimiento** y **respaldo** (foto o PDF hasta 10 MB, en el almacenamiento privado; se abre solo con sesión y queda en el historial). Se registra por pagar o ya pagado (fecha y medio).
- **Pagar**: fuera de la caja (fecha y medio) o **desde el turno abierto**: sale como egreso del arqueo y el gasto queda ligado a ese movimiento. Al revés, **todo egreso que se anota en la caja crea su gasto pagado**, así el resumen de gastos incluye lo que salió de la caja sin anotarlo dos veces. Un gasto pagado desde la caja no se anula ni cambia de monto aquí (es parte del arqueo del turno).
- **Por pagar**: lo pendiente ordenado por vencimiento, con totales vencido y por vencer (7 días). **Aviso de vencimiento (OP09)**: 3 días antes (o si ya venció) llega un aviso a la campana de Administración, una sola vez por gasto; se revisa al registrar, al abrir «Por pagar» y con `/api/cron/payables` (protegido con `CRON_SECRET`).
- **Resumen**: totales pagados y por pagar por **mes** y por **categoría**, con filtros (período, estado, proveedor, categoría, centro) y **exportación a Excel (CSV)** del resumen mes × categoría y del detalle; la exportación queda en el historial. Los anulados no suman.
- **Proveedores** con RUT, contacto y cuánto se les debe; **centros de costo** simples (activos o no).
- API: `GET`/`POST /api/expenses` (con `formato=csv`), `PATCH`/`POST`/`DELETE /api/expenses/[id]` (editar, pagar, anular), `GET`/`POST /api/expenses/[id]/attachment`, `GET /api/expenses/payables`, `GET`/`POST /api/expenses/suppliers`, `PATCH /api/expenses/suppliers/[id]`, `GET`/`POST /api/expenses/cost-centers`, `PATCH /api/expenses/cost-centers/[id]`, `GET`/`POST /api/expenses/categories` y `GET /api/cron/payables`.
- **Decisión** (D-217).
- Pruebas: `npm run test:gastos` (estado de vencimiento y cuándo avisar; totales por mes y categoría sin anulados; y contra la base: permisos, aviso una sola vez, pago desde la caja ligado al egreso, egreso de la caja que crea su gasto, el retiro no es gasto, pagado desde la caja no se anula ni cambia de monto, anulado no se paga ni suma). Hoy pasaron las 3. `tests/caja.test.ts` ahora borra también los gastos que dejan sus egresos.
- **Parcial / pendiente**: los **límites por plan** de centros de costo y cuentas por pagar no se aplican todavía (falta decidir el plan); `/api/cron/payables` **no está en `vercel.json`**: se programa en el programador externo con `CRON_SECRET`/`CRON_BASE_URL` (stand-by); el respaldo usa el almacenamiento privado de imagenología en la carpeta `patients/gastos`; los gastos van al **flujo de caja** con OP04.

### Resumen de OP04 · Flujo de caja

- **Caja › Flujo** (`/caja/flujo`; Administración y quien tiene Reportes; enlaces desde la caja y desde Reportes): por **día** o por **mes** y en el período que se elija (hasta 400 días).
- **Entra**: los cobros de la caja (todos los medios, también tarjeta del POS; los anulados no), los ingresos sueltos del turno y lo que pagaron los **convenios** (GC05, por la fecha y el monto del pago). **Sale**: las **devoluciones** y los **gastos pagados** (GC02, que ya incluyen los egresos del turno). Los retiros de efectivo no son flujo (el dinero sigue siendo de la sede).
- **Saldo** del período (parte en cero), columnas de ingresos y egresos con el saldo acumulado, **tendencia** del neto (segunda mitad del período contra la primera; ±5 % es «estable») y desglose por origen, por medio de pago y por categoría de gasto.
- **Proyección a 30 días** (desde hoy): citas agendadas y por cobrar × su precio × la **asistencia histórica** de los últimos 90 días (atendidas / atendidas + no llegó + canceladas); las citas sin precio usan el ticket promedio de los cobros de citas de esos 90 días en la caja (o, si la sede no cobra citas en la caja, el promedio de los pagos registrados en sus citas). Más lo **por cobrar a convenios** según su vencimiento y menos lo **por pagar** según el suyo: lo vencido cae hoy, lo por pagar sin fecha hoy y lo por cobrar sin fecha al final; lo que vence después de los 30 días no entra (se dice cuánto quedó fuera).
- **Avisos**: sede sin citas pasadas (se supone que asisten todas: optimista), poca historia (menos de 20 citas), citas sin precio y nada pendiente.
- **Exportación a Excel (CSV)** del flujo por período, los totales por origen, medio y categoría y la proyección día a día; queda en el historial.
- API: `GET /api/cashflow?desde=&hasta=&agrupar=dia|mes[&formato=csv]`. El cálculo es puro y está en `src/lib/cashflow/flow.ts`.
- **Decisión** (D-218).
- Pruebas: `npm run test:flujo` (agrupado por día y mes sin saltar días, saldo acumulado, origen y categorías, tendencia, asistencia, proyección con vencidas, sin fecha y fuera del horizonte, ticket promedio, avisos de sede sin historial; y contra la base: permisos, tope del período, y un cobro, una devolución, un ingreso y un egreso del turno mueven el flujo de hoy en lo esperado mientras el retiro no). Hoy pasaron las 6.
- **Parcial / pendiente**: no hay **pagos en línea** todavía (la reserva online no cobra): entran al flujo cuando exista PS01/CO01; las **deudas de pacientes** (saldos de cobros) no se proyectan; el saldo no es el de la cuenta bancaria (no hay saldo inicial ni conciliación).

### Resumen de GC03 · Remuneraciones

- **Liquidaciones** sigue en pasos: **Horas** (lo atendido) → **Reglas** (porcentajes de la clínica y del SII y las nuevas **reglas de comisión**) → **Revisar** (ajustar y aprobar) → **Aprobar** (cerrar el mes, avisar y las boletas).
- **Reglas de comisión** por profesional: porcentaje del cobro o monto por unidad, para una prestación o todas y, si se quiere, **solo con un convenio** (GC05). La caja usa la más específica (convenio y prestación → convenio → prestación → general) y guarda la comisión en cada línea del cobro. Quien tiene reglas se liquida por **sus comisiones de la caja** del mes (cobros no anulados ni devueltos por completo); quien no, como siempre: **lo cobrado por sus atenciones menos el porcentaje de la clínica**.
- **Revisar y ajustar**: por profesional se ve cobrado, parte de la clínica, base, bonos, descuentos, boleta, retención SII, anticipos y lo que falta pagar. Se agregan **bonos y descuentos** (monto fijo o % de la base; cambian el monto de la boleta) y **anticipos** (ya pagados; se descuentan del pago, no de la boleta), cada uno con su motivo. Un ajuste no se borra: se anula. Todo queda en el historial.
- **Aprobar** congela los montos en la boleta del mes del profesional (GC09); desde ahí ya no se ajusta salvo que se **reabra**, lo que solo se puede mientras la boleta no esté emitida. «Cerrar mes y avisar» aprueba las que sigan abiertas y envía a cada profesional el correo con los montos aprobados. **Pagar** sigue siendo marcar la boleta pagada una vez emitida (Boletas de honorarios).
- **Liquidación en PDF**: la aprobada se abre para imprimir o guardar en PDF (`/liquidaciones/[id]/imprimir`), con el detalle de ajustes y el número y estado de la boleta de honorarios; el profesional ve la suya desde **Mis boletas › Ver liquidación**.
- API: `GET /api/payroll?month=`, `POST /api/payroll/adjustments`, `DELETE /api/payroll/adjustments/[id]`, `POST /api/payroll/approval` (aprobar o reabrir) y `GET`/`POST /api/payroll/commission-rules`, `PATCH`/`DELETE /api/payroll/commission-rules/[id]`. `POST /api/professional-payouts/send-email` ahora aprueba antes de avisar.
- **Decisión** (D-219).
- Pruebas: `npm run test:remuneraciones` (cálculo con bonos y descuentos fijos y en %, anticipos y SII, boleta que no queda negativa, regla más específica, y contra la base: la caja aplica la regla del convenio, la liquidación suma las comisiones, los ajustes, aprobar congela aunque llegue otro cobro, lo aprobado no se ajusta, reabrir y anular, el PDF sin el ajuste anulado, otro profesional no lo ve y con la boleta emitida no se reabre). Hoy pasaron las 4.
- **Parcial / pendiente**: las devoluciones parciales no descuentan comisión; el anticipo no sale de la caja (se anota aquí); el correo sigue la plantilla de siempre (montos aprobados, sin el detalle de cada ajuste: está en el PDF); el «Exportar a Excel» del paso Revisar se quitó porque mostraba el cálculo antiguo.

- CRM · Comentarios de Instagram reconoce solicitudes de hora con variantes de escritura. El editor permite probar comentarios, añadir palabras sin comas y conservar frases completas.

## Bloqueados

- Comentarios de Instagram: falta en Meta el permiso `instagram_manage_comments` y suscribir el campo `comments` del webhook. La migración se comprobó sobre una copia local del esquema de `rediseno`.

| Sesión | Qué falta | Qué hacer mientras tanto |
|---|---|---|
| 4 → 10 | **El reporte de QA con los hallazgos A-01 a A-06 y B-11 sigue sin estar en el repo.** La sesión 4 corrigió A-01 y los hallazgos de seguridad de la auditoría; A-02 a A-06 quedan sin verificar hasta que se suba el reporte. `docs/qa-documentacion-software/` solo tiene 9 imágenes del documento de onboarding. | Subir el reporte a esa carpeta; la sesión 10 verifica A-02 a A-06 contra él. |
| 5, 6, 10 | No hay MongoDB en el entorno: el chat del equipo y la bandeja de mensajes muestran error y no se pueden probar con datos. La sesión 5 rediseñó Mensajes con su estado de error, **sin probar con datos**. | Rediseñar con el estado de error bien resuelto y dejar anotado que falta probar con datos. Para probarlos hace falta una variable `MONGODB_URI` de una base de pruebas. |
| 7 → 10 | **Envío de correos**: no están `GMAIL_USER` ni `APP_PASSWORD_GMAIL`, así que el envío de las tareas por lote no se pudo probar (queda "No se envió" con el motivo). | Para probarlo, una cuenta de correo de pruebas en esas variables. Los pacientes del seed no tienen consentimiento: márcalo en su ficha antes de probar. |
| 0.3 (2026-12-04) | **IA06 · Transcripción privada**: falta la decisión A, B o C (A: avisar o apagar el dictado; B: transcripción autoalojada; C: en el navegador). No está en `decisiones.md`, así que no se implementó nada. | Elegir la opción y anotarla en `decisiones.md`; con eso se implementa la interfaz `Transcriber` y el resto de la aceptación. |
| 0.8 (2026-12-04) | **XC16 · Migraciones del 2-12 en producción**: consultar `_prisma_migrations` de producción necesita acceso y autorización explícita. No se tocó producción. | Con autorización: listar cuáles faltan de `20261202160000_review_gate`, `20261202170000_lead_channel_consent`, `20261202180000_task_requests` y `20261202190000_auto_replies`, probarlas en una rama de Neon y aplicarlas. |
| 0.8 (2026-12-04) | **XC15 · `/legacy-access`**: hay que confirmar con el equipo si alguien lo usa. No se tocó. | Si nadie lo usa, eliminar la ruta y `LegacyPortalMock`; si se usa, revisar que nunca muestre datos de un cliente a otro. |
| 1.9 (2026-12-04) | **CO02 · Google Calendar**: necesita una aplicación OAuth de Google (ID y secreto de cliente, pantalla de consentimiento). No se implementó. | Crear la app OAuth en Google Cloud y cargar sus variables; después se implementa la conexión. |
| todas | Gemini no está disponible (regla de `CLAUDE.md`). La sesión 6 conectó el dictado a la atención y la anonimización del nombre del paciente **sin probarlos contra la IA**. | Dejar el código listo, sin probar ni simular. Con la IA disponible: probar dictar → revisar → pasar a la ficha. |

## Notas entre sesiones

- **CRM fase 1** (2026-11-28, D-136 a D-153): el CRM es otro menú que se abre con el interruptor Clínica · CRM del encabezado del menú lateral (`src/presentation/common/WorkspaceSwitch.tsx`, `src/lib/navigation.ts`). Secciones: Inicio (`/crm`), Conversaciones, Interesados (varios embudos, probabilidad, pronóstico, estancados y la pestaña Seguimiento con las tareas de contacto en tablero, D-153) y Contactos (`src/presentation/crm/`, `src/server/crm/ContactsService.ts`). Las mejoras de Tareas (pasos, dependencias, repetición, comentarios, cronómetro, revisión, plantillas) sirven también en `/tareas`. Migración `20261127210000_crm_fase1` (aditiva; crea el «Embudo principal» de cada sede): aplicada solo en la rama `dev` de Neon; en otra base, `npx prisma migrate deploy`. Análisis de Seedly y fases siguientes en `crm-seedly.md`: fase 2 = Conversaciones mejoradas, Campañas y Reputación; también falta el resumen diario de tareas por correo y las Solicitudes. Datos de prueba que quedaron: un comentario en «Responder hoy · Nicolas Pavez» y una llamada anotada a Diego Espera (nota y tarea hecha). Pendiente ajeno: `npm run test:perfiles:unit` («Contador…») falla desde Eventos fase 1 porque Eventos es visible para todos (el de navegación ya se actualizó).
- **CRM fase 2** (2026-12-01, D-154 a D-171): Campañas (`src/presentation/crm/campanas/`), Reputación (`src/presentation/crm/reputacion/Reputacion.tsx`) y las herramientas de Conversaciones (`ConversationSettings.tsx` es ahora el menú de plazo; `ChatPane.tsx` y `ScheduledMessages.tsx` usan paneles en el compositor) tienen el diseño del CRM. Campañas y Reputación quedan en el grupo Marketing del menú. Se eliminaron `CampaignEditor.tsx`, `CampaignShare.tsx`, `ReputationPanel.tsx` y `ReviewGoal.tsx`. `POST /api/campaigns` revisa el permiso antes de crear. Datos de prueba que quedaron en la rama `dev`: meta de reseñas de diciembre (3 de 10) y el enlace `https://g.page/r/prueba-medigest/review` en MediGest Centro. Sin probar en el navegador: el envío real por correo a una lista (no hay publicaciones vigentes en la campaña de prueba) y «Programar» en la bandeja real (el prototipo no lo muestra).
- **CRM fase 3** (2026-12-01, D-172 a D-176): Captación (`/crm/captacion`: formularios, enlaces con QR, botón para el sitio) y Automatizaciones (`/crm/automatizaciones`: flujos y reglas de Tareas). Código: `src/server/crm/CaptureService.ts`, `src/server/crm/flows/`, `src/lib/crm/flows.ts`, `src/presentation/crm/captacion/`, `src/presentation/crm/automatizaciones/`, páginas públicas `/f/[slug]` y `/q/[code]`, `/api/public/forms/[slug]`, `/api/public/widget/[slug]`, `/api/cron/crm-flows`. Migración `20261201150000_crm_fase3` (aditiva): aplicada solo en la rama `dev` de Neon; en otra base, `npx prisma migrate deploy`. Nueva dependencia: `qrcode` (+ `@types/qrcode`). Para producción: cron externo cada 5 minutos a GET `/api/cron/crm-flows` con `Authorization: Bearer <CRON_SECRET>`, y `APP_PUBLIC_URL` definida para el enlace de baja de los correos de flujos. Pruebas nuevas: `npm run test:crm:flows`. Datos de prueba en `dev` (MediGest Centro): formulario «Formulario de prueba Instagram», interesado «Persona Prueba Formulario» (+56 9 0000 0101, persona.prueba@medigest.test) con su tarea «Responder a Persona», flujo activo «Respuesta rápida a formularios» y enlace «Afiche de prueba recepción» (3 de 3 usos). Sin probar: el paso «Enviar correo» con un envío real, el disparador «días sin movimiento» y las esperas (necesitan el cron).
- **CRM fase 3 · lienzo y correos** (2026-12-01, D-177 y D-178): editor de flujos a pantalla completa en `/crm/automatizaciones/[id]` (`src/presentation/crm/automatizaciones/editor/`) y campañas de correo con editor por bloques en `/crm/campanas/correo/[id]` (`src/presentation/crm/campanas/email/`, `src/server/crm/EmailCampaignsService.ts`, `src/lib/crm/emailDesign.ts`); `/crm/campanas` ahora es `CampanasHub` con pestañas. Migraciones aditivas `20261201190000_crm_flow_graph`, `20261201200000_crm_email_campaigns` y `20261201201000_crm_email_origin`: aplicadas solo en la rama `dev` de Neon. Nueva dependencia: `@xyflow/react`. El mismo cron cada 5 minutos (`/api/cron/crm-flows`) sigue los lotes de correo y las campañas programadas. Datos de prueba en `dev`: flujo «Bienvenida según consentimiento» (en pausa) con una inscripción de «Rama Prueba Sinconsentimiento» (+56 9 0000 0202, tarea de llamada) y la campaña borrador «Campaña sin nombre». Sin probar: un envío real de campaña (aperturas, clics y baja por campaña) y la prueba a tu correo; el arrastre con el mouse en el lienzo se probó solo con clics.
- **CRM paridad con Seedly, bloque 1** (2026-12-02, D-179 a D-185): Automatizaciones (más disparadores y acciones, «Esperar hasta», notas, versiones, duplicar, analítica), Campañas (secuencias, biblioteca, comparación, rebotes por webhook de Resend en `/api/webhooks/resend`), Contactos (campos, vinculados, fusionar, papelera, columnas), Interesados (puntuación con reglas, tarjeta configurable, acciones rápidas, carpetas), Conversaciones (carpetas, búsqueda en mensajes, «/», exportar, reintentar), Reportes (`/crm/reportes`) y Ajustes del CRM (`/crm/ajustes`). Migraciones aditivas 20261202100000 a 20261202150000: aplicadas solo en la rama `dev` de Neon. Variables nuevas para producción: `RESEND_WEBHOOK_SECRET` (webhook de Resend con eventos email.bounced y email.complained). El cron `/api/cron/crm-flows` ahora también manda el resumen diario. Datos de prueba en `dev`: flujo «Prueba esperar hasta» (en pausa), campos «Previsión» y «Comuna», un duplicado fusionado en «Persona Prueba Formulario» (etiqueta DupTest). Sin probar: rebotes reales de Resend, el resumen diario enviado de verdad y las horas de silencio con un correo real.
- **Después del rediseño** (de la sesión 10): los pendientes están al final de `resumen-final.md` y en la tabla de correcciones de `qa-final.md`. Para pasar a producción: revisar la rama `rediseno`, aplicar las 7 migraciones con `npx prisma migrate deploy` (todas aditivas, con traspaso) y probar con correo, MongoDB y Gemini reales. El revisor dejó datos de prueba con "QA" en el nombre o la nota (lista en `qa-final.md`).
- **Sesión 10** (de la sesión 9):
  - Tests nuevos: `npm run test:vacaciones` (contra la base local, sin servidor: traspaso, bloqueo de agenda, planes y reserva) y `npm run test:portal` (con servidor y `BASE_URL`). La reserva online de Centro quedó encendida **solo en la base local** con la clave de prueba `prueba-centro` (`/reservar/prueba-centro`); en una base nueva actívala en Configuración > Reserva online.
  - Portal del paciente: no muestra historia clínica a propósito (D-116). Si se quiere, hace falta una identificación más fuerte (por ejemplo, código por correo), que no se puede probar aquí (no hay correo).
  - Las citas que ya estaban agendadas antes de aprobar unas vacaciones no se cancelan solas (D-114): se ven sobre la franja rayada para moverlas a mano.
  - Quedan pantallas viejas que usan tokens pero modales propios en vez de `SidePanel` (Equipo, Boxes, Tratamientos, Plantillas, Sede): funcionan y se ven bien en claro y oscuro; si sobra tiempo, pásalas a `SidePanel`.
- **Rutas nuevas** (sesión 4): todas las pantallas usan las rutas en español; las viejas redirigen (`next.config.mjs`). Las reglas de acceso están en `ROUTE_RULES` de `src/lib/navigation.ts`: si agregas una pantalla, agrégale su regla ahí.
- ~~**Sesión 5**: integra lo de `/sala-de-espera` y `/appointments/[id]`~~ Hecho: la sala de espera está en el panel de la cita y redirige a `/agenda` (D-74). `/appointments/[id]` se mantuvo para las fichas por cita (D-75): **sesión 6**, rediséñalo junto con las atenciones y redirígelo a `/agenda?cita=` cuando sus fichas vivan en otro lado.
- **Sesión 6** (de la sesión 5):
  - La regla de quién ve datos clínicos es `canSeeClinical` (`src/lib/navigation.ts`) y el registro de lecturas es `logClinicalAccess` (`src/server/audit/clinicalAccess.ts`). Úsalos en las APIs de atenciones, observaciones, dictado y `api/appointments/[id]/clinical-*` (hoy solo `api/clinical-records` e imagenología registran).
  - `api/clinical-records` sigue autorizando por rol (ADMIN/DOCTOR), no por `CLINICAL_VISITS`; el Administrador ve la plantilla para crear fichas pero la API solo deja crear al Profesional.
  - La pestaña "Historia clínica" de la ficha (`src/presentation/pacientes/HistoriaClinica.tsx`) usa los componentes viejos de `clinical-records` (lista, formulario, selector de plantilla): rediséñalos.
  - El Profesional sin permiso `PATIENTS` no abre `/pacientes` (va a `/sin-acceso`); su acceso a pacientes es por la atención.
- ~~**Sesión 9** (de la sesión 8)~~ Hecho: Configuración no aparece en el menú de quien no es Administrador aunque tenga `BOXES` o `TREATMENTS` (perfil Coordinador): sus pantallas sí abren por URL (`/configuracion/boxes`, `/configuracion/tratamientos`); al rediseñar Configuración, muéstrale esas secciones. La lista de módulos del super-admin (`PLATFORM_MODULES`) todavía no incluye los 4 permisos nuevos.
- **Sesión 10** (de la sesión 8): para el revisor, el Contador de prueba es `contador.centro.test@medigest.test` (perfil "Contador" creado con el asistente en Centro). Tests: `npm run test:perfiles` (servidor) y `npm run test:perfiles:unit`.
- ~~**Sesión 8** (de la sesión 7)~~ Hecho: permiso `TAREAS` creado y entregado a todos (D-105). crea el permiso `TAREAS` y entrégalo a todos; cambia `canAccess` de "tareas" en `src/lib/navigation.ts` y la regla de `/tareas`. Los permisos especiales de tareas (`RECEPCION`, `CAJA`, `ADMIN`) están en `src/lib/tasks/visibility.ts`: si cambian los perfiles, revísalos ahí. Las reglas automáticas están en `src/server/tareas/rules.ts` (una función por regla).
- ~~**Sesión 9** (de la sesión 7)~~ Hecho: la reserva online pública debería preguntar el consentimiento de comunicaciones (`Patient.communicationsConsent`); hoy solo se marca en la ficha.
- **Tests de Tareas**: `npm run test:tareas:unit` (lógica y reglas contra la base local, sin servidor) y `npm run test:tareas` (API, con servidor y `BASE_URL`).
- **Sesión 7 y siguientes** (de la sesión 6):
  - Pantallas nuevas: `src/presentation/atenciones`, `dictado` (`DictationPanel` es reutilizable), `reportes`, y `liquidaciones/Liquidaciones.tsx` en pasos. APIs nuevas: `api/atenciones` y `api/reportes`.
  - Para pasar colores fijos a tokens en una pantalla vieja: `python3 scripts/rediseno-tokens.py archivo.tsx ...` (D-93). Revisa el resultado en claro y oscuro; los colores hex que no conoce los deja igual. Úsalo en las pantallas que te toquen (sesión 9: super-admin, reserva, login).
  - Reportes y Liquidaciones usan "solo Administrador"; la sesión 8 debe cambiarlos a los permisos `REPORTES` y `LIQUIDACIONES` en `src/lib/navigation.ts`, `api/reportes` y la API de liquidaciones.
  - Al iniciar una atención en pruebas se crea una "ficha sin cerrar" (la de Josefa Salazar quedó así en la base local); es dato de prueba.
- **Agenda** (`src/presentation/agenda/nueva/`): `/agenda?cita=ID` abre el panel de una cita y `/agenda?paciente=ID` abre "Agendar" con el paciente elegido. El panel (`AppointmentPanel`) y el formulario (`AppointmentForm`) se pueden reutilizar desde otras pantallas.
- **Mensajes** (`src/presentation/mensajes/Mensajes.tsx`): rediseñado sin datos. Cuando haya `MONGODB_URI`, pruébalo (lista, enviar, filtros, celular).
- **Tratamientos**: son por sede. Si cargas datos con SQL, después corre `SELECT zensya_assign_treatments_to_clinics();` (los seeds ya lo hacen).
- **Tests de seguridad**: `npm run test:security` necesita el servidor arriba (puerto 3000 por defecto) y los datos de `npm run seed:test`; `npm run test:security:unit` no necesita servidor.

- **Sesión 4**: cambia las rutas en `src/lib/navigation.ts` (un solo lugar) y agrega las redirecciones. `/dashboard/secretary`, `/clinic-dashboard` y `/dashboard/admin` siguen existiendo; redirígelas a `/inicio`. Las APIs nuevas ya responden 401/403 con `src/server/http/apiError.ts`: úsalo para corregir las antiguas.
- ~~**Sesión 5**: borra `DailyCashPanel` y usa `ChargePanel` para cobrar desde la cita.~~ Hecho (D-73).
- **Sesión 7**: Tareas no está en el menú; agrégalo en `NAV_MODULES` con su contador cuando exista.
- **Datos de prueba**: las horas del seed quedaron guardadas como si fueran UTC (una cita "08:30" se ve 05:30 en hora de Chile). La app muestra siempre hora de Chile; es el seed el que está corrido, no la app.
- **Pruebas de API**: `npm run test:billing:api` y `test:dashboard:api` necesitan el servidor arriba y `BASE_URL=http://localhost:3000` (por defecto buscan el puerto 3013).

- **Entorno, cada vez que empieces**: comprueba `pg_isready`. Si no responde: `service postgresql start`. Cuando el proceso de la sesión se reinicia, Postgres y cualquier servidor de la app se caen.
- **Script de inicio del entorno**: se corrigió el 2026-11-11 (antes no entraba a la carpeta del repo y no instalaba ni migraba nada). Ahora instala dependencias, migra, sincroniza el esquema y carga los datos de prueba. Corre sobre la rama que venga clonada: **después de hacer checkout de `rediseno`, repite `npx prisma migrate deploy` y `npx prisma db push`** por si la rama trae migraciones nuevas.
- **Base de datos**: después de `npx prisma migrate deploy` hay que correr `npx prisma db push`. El esquema tiene tablas sin migración (`TeamCategory`, `EmailTemplate`, `UserProfile.teamCategoryId`); sin ese paso la app levanta pero el menú sale vacío y la agenda sin citas. Además la migración `20260515130000_clinic_branding` falla en una base nueva (repite columnas): se salta con `npx prisma migrate resolve --applied 20260515130000_clinic_branding` después de crear a mano la columna `ClinicSettings.logoBase64`. **Sesión 4**: la migración que faltaba ya está (`20261112150000_add_team_categories_and_email_templates`), así que `db push` ya no es necesario (el script de inicio lo sigue corriendo y no hace nada). La migración vieja `clinic_branding` sigue fallando en una base nueva; no se editó porque ya está aplicada en producción y cambiarla alteraría su registro: el script de inicio la salta.
- **Datos de prueba**: las cuentas de `README-USUARIOS-PRUEBAS.md` están en sedes vacías (sirven para ver estados vacíos). Para ver pantallas con datos: `npm run seed:test -- --force` y las cuentas de `docs/CUENTAS-DE-PRUEBA.md` (sede "MediGest Centro").
- **Servidor de prueba**: para apagarlo usa `pkill -f next-server` (con `pkill -f "next start"` queda vivo y sigue sirviendo el build viejo sin estilos).
- **Para recorrer la app**: `npm run build` y luego `npx next start -p 3000`; el login funciona en `http://localhost:3000` con Playwright preinstalado. No corras `npm run build` mientras el servidor esté arriba.
- **Subagentes y límite de uso**: el subagente de la sesión 1 se cortó dos veces por el límite de 5 horas. Pídele que vaya guardando su informe por partes desde el principio.
- **Candado**: una sesión larga debe renovar la hora de su línea `EN CURSO` antes de que pasen 3 horas, o las rutinas automáticas la toman.
- 2026-11-11: dos ejecuciones automáticas (10:25 y 11:20 UTC) dejaron la sesión 1 como "bloqueada" porque `BRIEF.md` y `sesiones/` todavía no estaban subidos. Ya están en la rama; ese bloqueo quedó resuelto.
- **Sesión 2**: la auditoría no revisó la landing ni las plantillas de referencia; eso es tuyo. Parte de `auditoria-ux.md` sección 5 (C-03, A-N13, M-01, M-02, M-12) y de `arquitectura.md` sección 11.
- **Sesión 3**: `arquitectura.md` secciones 3, 4, 5 y 10. Ojo: el Inicio del Administrador no tiene hoy de dónde sacar ingresos ni ocupación (hay que calcularlo), y el cierre de caja actual no guarda nada.
- **Sesión 4**: `arquitectura.md` secciones 7 (reglas de acceso), 8 y 9.

- **CRM fase 2 en curso** (D-154 y D-155): Campañas con gestión, medición por canal, correo de eventos y promociones y difusión manual por WhatsApp. Conversaciones con notas internas y aviso de espera. Reputación con enlace por sede e invitación para copiar (migración aditiva `20261128120000_crm_reputation`). Pendiente: programación, SLA configurable y avisos al equipo, secuencias y difusión automatizada con plantillas de WhatsApp, métricas de reseñas e integración externa.

- **CRM fase 2 · Programación, difusión y metas** (D-156 y D-157). La migración `20261128123000_crm_scheduled_messages` agrega la cola, el plazo de respuesta y el registro mensual. Para ejecutar la cola, configurar un cron externo cada minuto que invoque GET `/api/cron/crm-scheduled` con `Authorization: Bearer <CRON_SECRET>`. En la bandeja se puede programar texto dentro de las ventanas del canal, consultar el estado y cancelar. WhatsApp difunde campañas con plantillas aprobadas y consentimiento. Reputación incluye meta e historial con conteo manual. Pendientes del alcance original: secuencias de campañas, notificaciones fuera de la bandeja y sincronización de reseñas con Google.

- **Avisos de espera del CRM**: la bandeja genera un aviso en la campana para el responsable al actualizar conversaciones reales fuera del plazo. Se deduplica por sede, responsable y último mensaje recibido. El aviso carece de datos del paciente. Quedan pendientes las secuencias y la sincronización de Google.

- **Secuencias de correo del CRM**: el diálogo de Campañas permite programar dos correos a la misma audiencia y cancelar los pasos futuros. El cron del CRM procesa lotes, revalida consentimiento y correo antes de enviar. Requiere la migración 20261128130000_campaign_email_sequences, APP_PUBLIC_URL y el cron del CRM. Pendiente: sincronización directa de reseñas con Google.

- **Consulta de reseñas desde Google**: administración puede importar el conteo del mes y guardarlo en Reputación. Configurar GOOGLE_BUSINESS_CLIENT_ID, GOOGLE_BUSINESS_CLIENT_SECRET y GOOGLE_BUSINESS_LOCATIONS (objeto por id de sede con accountId, locationId y refreshToken), con acceso aprobado a Google Business Profile y alcance business.manage. La consulta no guarda autores ni comentarios. Falta verificar la conexión con una sede autorizada.

- **Inicio y bandeja del CRM (D-161)**: prioridades de conversación y seguimiento según permisos, filtro directo de espera vencida y acceso desde la campana al caso concreto.

- **Encuesta de satisfacción** (2026-11-29, D-162 a D-166): `src/server/surveys/SurveyService.ts`, reglas puras en `src/lib/surveys.ts`, página pública `/encuesta/[token]`, «Pedir su opinión» en el panel de la cita atendida, resultados en CRM > Reputación y regla de tareas `ENCUESTA_BAJA`. Migración aditiva `20261129120000_satisfaction_surveys` (tabla `SatisfactionSurvey`, `ClinicSettings.satisfactionSurveyEnabled` y el valor `SATISFACTION_SURVEY` en `EmailTemplateType`): aplicada **solo en la rama `dev` de Neon**; en producción va con `npx prisma migrate deploy`. Tests: `npm run test:encuestas` (7, contra la base y sin servidor). Se probó en el navegador responder la encuesta, y por HTTP Reputación como Administrador y como Secretaria, el enlace sin sesión (401), la doble respuesta (409) y el cron sin secreto (401). **Sin probar**: el correo, porque faltan `GMAIL_USER` y `APP_PASSWORD_GMAIL` (ver Bloqueados), y el cron en Vercel, que necesita `CRON_SECRET` en Production. Ojo: el cron viejo `appointment-reminders` solo acepta `x-cron-secret`, pero Vercel envía `Authorization: Bearer`; el nuevo acepta los dos. Pendiente ajeno, sin cambios: `npm run test:perfiles:unit` («Contador…») y `test:caja` («POS aprobado»).

## PA18 · Visor e importador DICOM (mínimo) · 2026-12-11

- **Hecho:** Ficha › Documentos › «Importar estudio DICOM» (carpeta, CD/USB, ZIP o arrastrar) en tres pasos: Elegir → Verificar → Subir. Lee solo encabezados en el navegador (`dicom-parser`), agrupa por paciente, estudio y serie, ignora DICOMDIR, visores del CD y objetos que no son imagen, y descomprime ZIP en un Worker (`fflate`) con topes contra bombas ZIP. El visor (Cornerstone3D 5, cargado aparte) abre a pantalla completa: series, cortes con rueda y flechas, ventana/nivel, preajustes de TC, zoom, mover, medir longitud calibrada, rotar, voltear, invertir, restablecer y modo presentación.
- **BD:** migración aditiva `20261211120000_dicom_studies` (`ImagingStudy`, `ImagingSeries`, `ImagingInstance` y `PatientImaging.imagingStudyId`). **Hay que aplicarla en producción antes de pasar a main.**
- **Probado:** `npm run test:dicom` (11 pruebas: encabezados, juego de caracteres, DICOMDIR, puntaje, rutas de ZIP y claves). En local, con un estudio sintético (`scripts/dicom/phantom.ts`): importación de 41 imágenes, bloqueo por paciente distinto (409), UID inválido (400), archivo que no es DICOM rechazado al confirmar, reimportación sin duplicar ni contar dos veces el espacio, permisos (401 sin sesión) y el visor con TC y CR.
- **Sin probar:** la subida directa a Cloudinary (en local no hay credenciales). Probarla en Preview o producción con un estudio sintético antes de anunciarlo. Decisiones D-221 a D-224.

## Auditoría 8-12 · P0 y P1 de código · 2026-12-11

- **Producción configurada:** `CRON_SECRET` (Vercel y GitHub), `APP_PUBLIC_URL=https://app.zensya.cl`, `CRON_BASE_URL` en GitHub, feriados 2026 y 2027 cargados (37), cron diario de cuentas por pagar en `vercel.json` y `cron-crm.yml` con YAML válido (antes fallaba en 0 s). `CryptoCanary` tiene su fila: la clave clínica está verificada. **Falta:** que `cron-crm.yml` llegue a `main`, porque GitHub solo programa desde la rama por defecto.
- **Enlaces públicos:** un solo origen (`configuredAppOrigin` en `src/server/http/trustedOrigin.ts`): `APP_PUBLIC_URL`, `NEXT_PUBLIC_APP_URL` y, en Vercel, el dominio de producción (o el de la vista previa). `publicAppUrl()` ya no cae en `localhost` en producción. Lo usan los recordatorios, presupuestos, consentimientos, campañas, flujos, el resumen diario, los envíos masivos y la eliminación de datos de Meta.
- **Catálogo honesto (IA02/PS13):** Resumen clínico IA, Contact Center IA, Reportes IA y Contralor IA quedan con `soon: true`. La página de plan los muestra «Próximamente», el super-admin no puede activarlos y `computeEntitlements` nunca los da por disponibles.
- **CI (F-110):** `.github/workflows/ci.yml` corre tipos, lint y `npm run test:unit` (22 archivos sin base, 214 pruebas) en cada push a `main` o `rediseno` y en cada PR. Se corrigieron 4 pruebas desactualizadas: «Atención libre» (ahora con tilde), la tarjeta estética por sesiones, `filters` en los widgets y Eventos para el Contador.
- **Pendiente por decisión:** el nombre de la base de Mongo (`MONGO_DB_NAME` está cargada, el código lee `MONGODB_DB_NAME`). Cambiarlo podría apuntar el chat a otra base, así que no se tocó.
- **Producción lista (P0 3):** tarjeta en Super-admin › Sistema (`src/server/system/readiness.ts`, evaluación pura con `tests/readiness.test.ts`): variables por nombre, clave clínica, feriados de este año y el siguiente, IA real o simulada, `MAIL_DRY_RUN` y la última corrida correcta de cada cron, con qué falta en cada punto. La prueba también fija que en producción `publicAppUrl()` nunca devuelve `localhost`. Variables y procesos en `docs/rediseno/produccion.md`.
- **Límite de solicitudes compartido (P1 #8):** las rutas públicas (reserva, portal, enlaces, encuestas, formularios, chat web, eventos), la IA por usuario y el envío manual de correo cuentan en Postgres (`RateLimitHit`, ventana fija, clave en HMAC, sin IPs en claro) en vez de la memoria de cada instancia. Si la base no responde cae a memoria. Migración aditiva `20261212120000_rate_limit_hits`: aplicarla en producción antes de pasar a main. Probado con `tests/rateLimit.test.ts` (20 solicitudes en paralelo con máximo 5 dejan pasar 5) y contra el servidor local (60 consultas pasan, la 61 responde 429, otra IP sigue pasando). El inicio de sesión ya tenía su propio contador en Postgres (`LoginAttempt`); los webhooks de Meta siguen en memoria por volumen.
- **Exportar datos del paciente (P1 #10, Ley 21.719):** tarjeta en la ficha (Resumen), solo Administración. Pide el PIN clínico o, si la persona no tiene PIN, la contraseña, en el mismo pedido (`POST /api/patients/[id]/export`, límite 5 cada 10 min). Descarga un ZIP con `LEEME.txt`, `paciente.json` y un JSON por cada tabla con `patientId` (32), con lo cifrado ya descifrado (los JSON cifrados salen como estructura) y sin hashes, tokens ni secretos. No incluye el contenido de imágenes y adjuntos (se listan) ni las conversaciones del CRM en Mongo. Queda en el Historial (módulo Exportaciones, `export` o `export_denied`) y en el registro de accesos de la ficha (`EXPORT`). `tests/patientExport.test.ts` falla si se agrega un modelo con `patientId` y no se suma a la exportación. Probado en el navegador: contraseña mala 403, sin dato 400, paciente de otra sede 404, correcta 200 con el ZIP.
- **Monitoreo de errores (P1 #9), sin proveedor externo:** `src/server/monitoring/` con `reportError` como única entrada y destinos intercambiables (hoy la base, `ErrorEvent`; Sentry u otro se agrega como otro destino). Captura los errores inesperados de `apiError` y `clinicalError` (que además dejan de mostrar el texto técnico: 500 «… Ya quedó registrado»; P2002 → 409 y P2025 → 404), las fallas de los crons (`JobRunner`) y las pantallas que se rompen (`app/global-error.tsx`, `app/(app)/error.tsx` → `/api/monitoring/client-error`, con límite por IP). Antes de guardar se borran RUT, correos, teléfonos, ids, números largos, textos entre comillas y rutas del disco; de Prisma solo queda la llamada y la última línea. Agrupa por huella, cuenta repeticiones y reabre lo resuelto si vuelve. Tarjeta «Errores» en Super-admin › Sistema con «Marcar resuelto». Con `ERROR_ALERT_EMAIL` avisa por correo cuando aparece uno nuevo o vuelve (máximo 10 por hora). Migración aditiva `20261212130000_error_events`. `tests/errorMonitor.test.ts`; revisado en el navegador. Los ~36 `status: 500` escritos a mano en rutas antiguas todavía no reportan.
- **Catálogo honesto completo (P1 #6):** las funcionalidades sin código quedan `soon` en `FEATURES` y la página Plan las muestra con «Próximamente» (y el editor del super-admin con «próximamente»): firma electrónica avanzada, telemedicina, ficha estética facial, inventario, eventos adversos, REM, emisión de boletas, integración con facturadores, redes sociales, pagos en línea, Google Calendar, IMED, Recemed, API y webhooks y conexión con otras apps. `tests/catalogHonesty.test.ts` exige una ruta o servicio que exista para cada funcionalidad y módulo de IA sin `soon`. **Para el sitio zensya.cl:** mostrar esas mismas 15 y los 4 módulos de IA (Resumen, Contact Center, Reportes y Contralor) como «Próximamente».
- **Dependencias (auditoría §6.9):** `npm audit fix` sin cambios de versión mayor y Tiptap 3.22 → 3.35 (todos sus paquetes juntos). Vulnerabilidades críticas y altas: de 67 a 19. Quedan: Next 14 (la crítica es del optimizador de imágenes en servidores propios; en Vercel no aplica) y PostCSS, que piden Next 16; nodemailer 8 → 10 (inyección SMTP por `envelope.size`, que la app no usa); `eslint-config-next` y `glob` (solo desarrollo), y las de la CLI de Prisma (`hono`, `@prisma/dev`: solo herramientas locales), que piden pasar la CLI a 7.10 junto con `@prisma/client`. La CLI quedó fija en `~7.1.0` para que no se separe del cliente.
- **Controles vencidos (CR04):** cada tratamiento puede tener «Control cada (días)» (Configuración › Tratamientos; migración aditiva `20261214120000_treatment_control_interval`). Si el paciente pasó ese plazo desde la última vez que se lo hizo (tratamiento registrado o cita atendida de un plan) y no tiene ninguna hora futura, aparece en Seguimiento › «Controles vencidos» y la nueva regla de Tareas «Control vencido» crea «Llamar para control», que se cierra sola al agendarle. Deja de insistir a los 180 días de atraso. Regla pura en `src/lib/treatments/controls.ts` con `tests/treatmentControls.test.ts`. De paso se arregló la validación del código Fonasa en Tratamientos: la expresión era `/^d{7}$/` y rechazaba todo código válido.
- **Eventos adversos (GC06, plan Enterprise):** nuevo ítem «Eventos adversos» en el menú (grupo Pacientes), visible para todo el equipo porque cualquiera debe poder notificar. Se notifica fecha y hora, tipo (caída, medicación, procedimiento, infección, identificación, equipo, quemadura, reacción, otro), gravedad (sin daño, leve, moderado, grave, centinela), qué pasó, qué se hizo, lugar y paciente opcional. Folio correlativo por sede. El Administrador ve todos, con resumen y filtro por estado, y registra análisis de causas y medidas; un grave o centinela avisa de inmediato a Administración (campana y correo) y no se puede cerrar sin análisis y medidas (se valida en pantalla y en el servidor). Quien no es administrador solo ve lo que notificó. Textos cifrados con `fieldCrypto`, auditoría `adverse_event_reported` / `adverse_event_updated`, y el evento sale en la exportación de datos del paciente. Migración aditiva `20261214130000_adverse_events`. Sale de «Próximamente» (quedan 14 en el catálogo; el sitio zensya.cl debe quitarlo de esa lista). Tests en `tests/adverseEvents.test.ts`.
- **Monitoreo en todas las rutas (P1 #9, cierre):** las 26 rutas que respondían 500 escrito a mano ahora también lo registran en Super-admin › Sistema (las de cron ya lo hacían por `JobRunner`). Siete de ellas (datos de la sede, CRM, plantillas de correo, equipos y envío de correo) devolvían el texto interno del error, que podía traer detalles de la base, y respondían 500 hasta sin sesión: ahora usan `apiError` (401/403 correctos, texto genérico y registro). Verificado: sin sesión da 401 «No autorizado.» en vez de 500.
- **Reportes en Excel (F-031 / OP02):** botón «Descargar Excel» en Reportes, con el período elegido: hoja Resumen (cada indicador contra el período anterior, diferencia y cambio %), Por profesional y Por recurso (la ocupación por recurso ya existía). Generador .xlsx propio en `src/lib/export/xlsx.ts` sobre `fflate`, sin dependencias nuevas; el texto va como texto (nunca como fórmula). La descarga queda en el historial (Exportaciones). Tests en `tests/xlsx.test.ts`; el archivo se validó abriendo el zip y cada XML.
- **Fidelización en Reportes (F-044 / FI02, indicadores):** tres tarjetas nuevas, cada una contra el período anterior y también en el Excel: **ticket promedio por atención** (lo cobrado ÷ atenciones realizadas), **recurrencia** (de los pacientes atendidos en el período, % que ya se había atendido antes) y **retención** (de los atendidos en el período anterior, % que volvió en este). Solo cuentan citas atendidas. Reglas puras en `src/lib/reportes/loyalty.ts` con `tests/loyalty.test.ts`; verificado con citas de prueba en la base local (100 % / 100 % en el período y 0 % / sin dato en el anterior, como corresponde).
- **Equipos y mantenciones (F-029 / GC10):** en Configuración › Recursos cada sala o equipo tiene «Ficha»: marca, modelo, N° de serie, «Mantención cada (días)», próxima fecha con su estado (al día, esta semana, atrasada) e historial de mantenciones (fecha, preventiva / correctiva / calibración, quién la hizo, costo y observaciones). La próxima se cuenta desde la última preventiva o calibración (una reparación no mueve el plazo) o, si nunca se hizo, desde que se registró el equipo. La lista muestra la próxima fecha y una marca si está atrasada o es esta semana. Regla nueva de Tareas «Mantención de equipo» para el administrador una semana antes; se cierra sola al registrar la preventiva. Migración aditiva `20261214140000_resource_maintenance`. Verificado en la base local (crea la tarea atrasada, la correctiva no la cierra, la preventiva sí). Tests en `tests/maintenance.test.ts`.
- **Alertas de desempeño (F-044, cierre):** regla nueva de Tareas «Indicador en baja» para el administrador: compara los últimos 30 días con los 30 anteriores y crea «Revisar en Reportes · …» si los ingresos, las atenciones o el ticket promedio caen 20 % o más, la ocupación o la retención caen 10 puntos o más, o las inasistencias suben 5 puntos o más. No alerta si el período anterior tuvo menos de 10 atenciones (sería ruido). Una tarea por indicador, que se cierra sola cuando se recupera. Los indicadores se calculan como mucho cada 6 horas por sede (≈200 ms en la base local; luego sale de memoria). Reglas puras en `src/lib/reportes/alerts.ts` con `tests/performanceAlerts.test.ts`.
- **API con llaves por sede (F-062):** Configuración › API y webhooks (solo Administrador, plan Enterprise): crear llaves con permisos de solo lectura (pacientes, citas, profesionales), verla una sola vez, ver último uso y revocar. Endpoints `/api/v1/patients`, `/api/v1/patients/{id}`, `/api/v1/appointments` y `/api/v1/professionals`, paginados por cursor, sin datos clínicos. Se guarda solo el SHA-256 de la llave; 120 solicitudes por minuto por llave con el contador compartido; crear, revocar y cada lectura quedan en el Historial. Referencia en `docs/API.md`. Migración aditiva `20261214150000_api_keys`. Verificado en el navegador: lectura 200, permiso faltante 403, llave falsa o ausente 401, parámetros malos 400, no encontrado 404, la 121ª solicitud del minuto 429, y revocada 401 al tiro. Tests en `tests/apiV1.test.ts`.
- **Webhooks de salida (F-062):** en la misma pantalla, hasta 5 destinos por sede que reciben `appointment.created/updated/cancelled` y `patient.created/updated`, con la firma HMAC-SHA256 (`Zensya-Signature`) y un secreto que se muestra una vez y se guarda cifrado. Cada 5 minutos un escaneo con cursores por destino detecta los cambios, así cubre todos los caminos de escritura (agenda, reserva online, portal, importaciones) sin engancharse a ellos. Reintentos a 1, 5 y 30 minutos y a 2, 6 y 12 horas. Tras 30 fallos seguidos el destino se pausa solo y avisa al administrador. Hay botón Probar (ping), pausar, reactivar (parte desde ese momento) y eliminar, y el historial de los últimos envíos. Protección SSRF: solo https público, la IP se valida al conectar con un `lookup` propio (resiste DNS rebinding), sin redirecciones y con 10 s de tiempo máximo. Cron `/api/cron/webhooks` agregado a `cron-crm.yml`. Índices `(clinicId, updatedAt)` en Appointment y Patient. Migración aditiva `20261214160000_webhooks`. Verificado de punta a punta con un receptor local que valida la firma: ping, cambio de paciente entregado, error 500 que pasa a reintento, reintento entregado con el contador en cero, pausar, reactivar y eliminar. «API y webhooks» deja de ser «Próximamente». Tests en `tests/webhooks.test.ts`.
- **Grupos en el chat del equipo (F-032):** cualquiera del equipo crea grupos con personas activas de la sede (hasta 60). Arriba de la lista aparece una sección «Grupos» con el último mensaje, la hora y un contador de no leídos. Mensajes con el nombre de quien escribe, adjuntos (solo desde el Cloudinary de la app) y avisos automáticos (creó, agregó, quitó, salió, cambió el nombre). Quien lo creó o un administrador puede editarlo (nombre e integrantes) o archivarlo; todos pueden salir. Solo lo ven sus integrantes: quien no está recibe 404 y quien no administra, 403. Los grupos se guardan en Postgres con el texto cifrado (`encryptField`), mientras los chats 1 a 1 siguen en MongoDB; así no se tocó ese almacenamiento y se pudo probar en local. Migración aditiva `20261214170000_team_chat_groups`. De paso se corrigieron tres cosas: (1) si la primera conexión a Mongo fallaba, el error quedaba en caché y el chat 1 a 1 no volvía hasta reciclar la instancia; ahora reintenta y falla en 5 s en vez de 30; (2) la lista de personas ya no se cae si Mongo no responde; (3) una respuesta lenta de una conversación ya no pisa la que está abierta. Verificado en el navegador: crear desde el panel, enviar, mensajes de otra persona con su nombre, no leídos que se limpian al abrir, cambiar el nombre y quitar a alguien con avisos de sistema, salir, archivar y las validaciones. Tests en `tests/chatGroups.test.ts`.
- **Ficha estética facial (F-009):** nuevo tipo de campo `facemap` (rostro de frente en SVG, dibujo propio) y nuevo tipo de atención de fábrica «Inyectables faciales» (dermatología y estética). Al tocar el rostro se marca un punto numerado; su zona se detecta sola (frente, glabela, patas de gallo, surco nasogeniano, labios, mentón, etc., según el lado del paciente) y se puede cambiar. Cada punto lleva producto (toxina, ácido hialurónico, bioestimulador, mesoterapia, hilos u otro), cantidad y una nota. Se suman los totales por producto («Toxina botulínica: 12 U en 3 puntos»), hay un botón para repetir los puntos de la sesión anterior y otro para quitar el último. El documento de la atención muestra el diagrama y el resumen. El valor se guarda cifrado como los demás campos (máximo 50 puntos, dentro del límite de 8.000 caracteres). También se puede usar en tipos propios y en el esquema por sede. En el plan Básico se muestra «Disponible en Pro», pero lo ya registrado sigue visible. «Ficha estética facial» deja de ser «Próximamente». Verificado en la consola como doctor: marcar 4 puntos con clics reales, zonas y totales correctos, borrador guardado cifrado y diagrama en el documento. Tests en `tests/faceMap.test.ts`.
- **Odontograma gráfico (F-103):** nuevo tipo de campo `odontogram` con numeración FDI y dentición permanente, temporal o mixta; al cambiar de dentición no se borra nada. Cada pieza tiene cinco caras (V, L o P, M, D, y O o I según la pieza) y la mesial queda hacia la línea media. Herramientas: caries y restauración por cara; ausente, extracción indicada, corona, endodoncia e implante para toda la pieza; y «Limpiar pieza». Tocar otra vez con la misma herramienta lo quita. Convención de colores: rojo = por tratar, azul = lo que ya existe. Abajo aparece la lista de piezas con hallazgos, con una nota por pieza y conteos (con caries, restauradas, ausentes, extracción indicada). El documento muestra el diagrama y una línea por pieza («16: caries O-M · restauración D»). Está en las tres tarjetas de odontología con el mismo id (`odo.chart`, con «traer lo de la última vez» y «Partir del odontograma anterior»), y «Piezas con hallazgos» se reemplazó por el diagrama. El editor no deja pasar del tope de 8.000 caracteres por campo. Los bloques con mapa facial u odontograma ahora usan todo el ancho. Verificado en la consola como doctor con clics reales: caras bien orientadas, nota, limpiar, cambio a mixta y diagrama en el documento. Tests en `tests/odontogram.test.ts`.
- **Reservas online por campaña en Reportes (F-043 / FI01):** nueva tarjeta «Reservas online por campaña» y hoja «Por campaña» en el Excel. Muestra las reservas hechas en el período (por fecha de reserva) desde un enlace con `?c=…` o con `utm_source` / `utm_campaign`, agrupadas por campaña y canal (`c` manda sobre `utm_campaign`; sin distinguir mayúsculas). Columnas: reservas contra el período anterior, atendidas, inasistencias, canceladas y pacientes nuevos (sin citas antes del período; cada uno cuenta una vez, en la primera campaña por la que reservó). Si no hay datos, explica cómo armar el enlace. No se agregó índice: la consulta filtra por sede y fecha de creación, y para Reportes alcanza (si una sede crece mucho, conviene un índice `(clinicId, createdAt)` en citas). Verificado con reservas de prueba: tabla, Excel (4 hojas) y estado vacío. Tests en `tests/campaignReports.test.ts`.
- **«Avísame si se libera una hora» en la reserva online (F-016):** después de «Ver horas» (haya o no horas) aparece «¿Ninguna hora te acomoda?». La persona elige desde y hasta (desde hoy, empezando dentro de 60 días como máximo y con un rango de hasta 30) y si prefiere mañana, tarde o cualquier hora, para el profesional elegido o cualquiera. Deja sus datos como al reservar y queda en la lista de espera con origen «booking». El paciente se busca o crea por RUN con la misma función que la reserva (`BookingService.findOrCreatePatient`, extraída de `book`); un paciente inactivo no se modifica. Cuando se libera una hora, el ciclo existente de la lista de espera le envía la oferta por WhatsApp o correo. Solo aparece si el plan de la sede incluye la lista de espera (`info` devuelve `waitlist`). Tiene su propio límite de 5 intentos cada 10 minutos por IP, campo trampa y aviso si ya estaba anotado. Verificado en la reserva pública local: formulario, confirmación, inscripción con origen y preferencia correctos sin crear un paciente nuevo, repetida (409), fechas fuera de rango, profesional ajeno, RUN inválido, sin aceptación, campo trampa y límite de intentos (429). Tests en `tests/bookingWaitlist.test.ts`. Ojo: en producción el cron de la lista de espera (`/api/cron/waitlist`) depende del workflow de crons en main.
- **Cambiar la hora desde el portal del paciente (F-015):** cada cita próxima del portal muestra «Cambiar hora» mientras esté dentro del plazo de la sede (`selfServiceRescheduleHours`). Abre el mismo selector de horas que el enlace del recordatorio (`RescheduleSlotPicker`) y usa las mismas reglas y el mismo cálculo de horas libres (`SelfService.slots` / `reschedule` con vía «portal»). La cita queda confirmada, se registra en auditoría, se avisa a recepción y la hora anterior se ofrece a la lista de espera. Rutas: `GET /api/portal/[slug]/citas/[id]/horas` y la acción `reschedule` en `PATCH /api/portal/[slug]/citas/[id]` (límite `selfService`). El texto de ayuda del portal ahora menciona los plazos para cambiar y cancelar. Los mensajes de error de autogestión ya no dicen «desde el enlace», porque también los usa el portal. Verificado con una cuenta de portal temporal: se movió una cita con clics reales (quedó confirmada y con «portal» como vía, más su auditoría y la alerta a recepción); una cita ajena da 400, igual que una fecha inválida, una hora ocupada y cambiar de profesional sin permiso. Falta lo que depende de F-002: poner el enlace en cada recordatorio.
- **Firmar consentimientos desde el portal del paciente (F-019):** Documentos tiene ahora una tarjeta «Por firmar» con los pedidos de firma pendientes y vigentes del paciente, y el menú muestra cuántos hay. «Leer y firmar» abre el mismo flujo que el enlace (`ConsentSigningFlow` con `portalUrl`), sin pedir fecha de nacimiento o RUT, porque la sesión del portal ya identifica al paciente. Se guardan la copia fija del texto, la firma cifrada, IP, navegador y hora; el PDF se archiva y la auditoría queda como «desde el portal del paciente». La firma se comparte con el enlace (`signLoaded` en `ConsentRequestService`), así que las reglas son las mismas. Lo único distinto: el PDF firmado en el portal queda visible ahí para el paciente (por enlace o tableta, la clínica sigue decidiendo). Rutas: `GET/POST /api/portal/[slug]/consentimientos/[id]`, con límites `read` y `selfService`. Solo se abren pedidos del propio paciente y sede; otro, cancelado, vencido o ya firmado responde 404 o 410. **Corrección de paso:** la pantalla de ingreso del portal miraba solo la cookie. Si la cuenta se borraba o la ficha se desactivaba, el ingreso y el panel se redirigían entre sí sin fin; ahora el ingreso revisa la sesión completa (`hasValidPortalSession`). Verificado en local: se firmaron tres pedidos con clics reales; el contador y la tarjeta se actualizan, el PDF aparece con «Ver» y el aviso «Consentimiento firmado» se mantiene. Firmado, cancelado, inexistente, sin aceptar, firma inválida y sin sesión responden 410, 410, 404, 400, 400 y 401. La firma por enlace se probó de nuevo después del cambio y sigue igual.
- **Sesiones grupales en la reserva online, arrastrar el bloque y equipos con varias unidades (F-017 / F-011):**
  - **Cupos grupales en línea (F-017):** cada sesión grupal tiene la casilla «Ofrecer los cupos en la reserva online» (al crearla y en su panel). La página `/reservar/<clave>` muestra «Sesiones grupales» con las que tienen cupo, con la misma anticipación mínima (2 h) y el mismo horizonte (30 días) que las horas sueltas. El paciente toma un cupo con sus datos.
    - La inscripción usa `GroupSessionService.addParticipant`: cupo bajo candado, choques del paciente y una cita propia por inscrito, que queda pendiente de que recepción la confirme.
    - Hay auditoría con el actor «Reserva online» y la alerta a recepción nombra la sesión.
    - Solo se ofrece si el plan incluye sesiones grupales. La lista pública nunca muestra inscritos.
    - Rutas: `GET/POST /api/public/booking/[key]/grupos`, con los límites `read` y `book`.
  - **Arrastrar el bloque (F-017):** el bloque de la sesión se arrastra en la agenda igual que una cita (de 15 en 15 min y entre columnas de profesional o box). Si tiene inscritos, pide confirmar antes de mover también sus citas; el recordatorio se reenvía con la hora nueva y queda «Deshacer».
  - **Varias unidades (F-011):** en Configuración › Recursos, una sala o equipo puede tener de 1 a 50 unidades iguales. Queda ocupado solo cuando todas están en uso a la vez (`peakUsage` / `hasFreeUnit`: dos citas que no se cruzan entre sí cuentan como una). Con 1 unidad funciona como antes.
  - **Pendiente de F-011:** la reserva online todavía no elige tratamiento, así que no reserva salas ni equipos. Hacerlo exige definir qué tratamientos se ofrecen en línea, con qué duración y precio.
  - **Migración aditiva** `20261214180000_group_online_resource_units`: dos columnas con valor por defecto (`Resource.units`, `GroupSession.onlineBooking`).
  - **Verificado en local:**
    - Se activó una sesión desde su panel. Desde la página pública se tomó un cupo con clics reales y otro por la API.
    - Repetir paciente da 409, un RUN inválido también, y con la sesión llena responde 409 y desaparece de la lista.
    - El bloque se arrastró de 18:00 a 17:00 con confirmación y las 2 citas se movieron.
    - Un equipo con 3 unidades: libre con 2 en uso, ocupado con 3, y con 1 unidad vuelve a ocuparse como antes.

- **Editor de páginas para campañas (F-048):** en Eventos › Páginas se arma una página con bloques: portada (con imagen opcional), texto, beneficios, imagen, preguntas frecuentes, testimonio y botón. El botón lleva a la reserva online de la sede, a su WhatsApp, a llamar o a un enlace https.
  - **Edición:** el editor muestra la vista previa en vivo. Se puede subir, bajar y quitar bloques, guardar, publicar o despublicar, y archivar. Si un botón no tiene destino (por ejemplo, la sede no tiene reserva online), la vista previa lo avisa y la página pública no lo muestra.
  - **Página pública:** `/l/<slug>` existe solo mientras está publicada, no archivada y la sede activa. No se indexa en buscadores y trae título, descripción e imagen para compartir el enlace. Cuenta visitas y clics en botones igual que `/p` y `/e`; `?ref=instagram` (u otro canal) queda como origen y pasa a la reserva online.
  - **Seguridad:** los bloques se validan al guardar (`src/lib/landing/landingBlocks.ts`). Todo se guarda y se dibuja como texto, nunca como HTML. Las imágenes solo pueden ser subidas por la clínica (Cloudinary) y los enlaces solo https. Al leer, un bloque dañado se omite.
  - **Permisos:** crean páginas administración y profesionales (igual que eventos y promociones). Cada página la edita quien la creó o administración; los demás la ven sin poder cambiarla. Crear, publicar y despublicar queda en auditoría (módulo campañas).
  - **Migración aditiva** `20261214190000_landing_pages`: tabla nueva `ClinicLandingPage` y columna opcional `ClinicPageView.landingId`. No toca datos.
  - **Pruebas:** `tests/landingBlocks.test.ts` (6 pruebas: plantilla, texto con etiquetas, imágenes y enlaces no permitidos, límites, lectura de bloques dañados y destino de cada botón).
  - **Verificado en local:**
    - Se creó, editó y publicó una página con clics reales y se abrió su enlace: `<b>` se ve como texto y el botón abre el enlace en otra pestaña.
    - Visita y clic quedaron contados con origen «instagram».
    - Imagen externa, tipo desconocido, 26 bloques y página vacía se rechazan con su mensaje. Un enlace `javascript:` muestra el error junto al botón Guardar.
    - Despublicar o archivar apaga el enlace, y no se puede publicar una página archivada.
    - Un profesional no edita la página de otro, recepción no crea páginas y otra sede no la encuentra.
- **Sala de kinesiología documentada y con pruebas (F-104):** la decisión quedó en `decisiones.md` (D-225): es una vista del día sobre la Agenda, sin tablas ni rutas propias. Sus reglas pasaron a `src/lib/sala-kine/salaKine.ts`: quién aparece (profesión «kine» o «fisio»; si nadie la tiene, todo el equipo con aviso), los carriles, el filtro por kine y los planes sin próxima sesión. La pantalla usa ese módulo; se agregaron 5 pruebas en `tests/salaKine.test.ts`.
  - **Corrección de paso:** una sesión con llegada cuya hora ya terminó decía «esperando N min», contando desde la llegada. Ahora dice «sin cerrar (terminó hace N min)».
  - También quedó en `decisiones.md` la del editor de páginas (D-226).
- **Inventario (F-020):** nueva sección «Inventario» (grupo Gestión) con stock por bodega, movimientos, insumos por tratamiento y bodegas. Reglas en `src/lib/inventory/inventory.ts` y servicio en `src/server/inventory/InventoryService.ts`; decisión D-227.
  - **Movimientos:** entrada (con costo, lote y vencimiento), salida, ajuste por conteo (con motivo obligatorio) y traslado entre bodegas (conserva lote y vencimiento). Todo queda en el historial con quién y cuándo.
  - **Lotes y vencimientos (Enterprise):** las salidas usan primero lo que vence antes y nunca lo vencido. Lo vencido se da de baja eligiendo su lote. En Básico y Pro no se piden lotes.
  - **Insumos por tratamiento:** cada tratamiento puede tener sus insumos por sesión; «Descontar» los resta de una bodega en una sola operación, todo o nada.
  - **Avisos en Tareas:** «Reponer X (quedan N, mínimo M)» cuando un producto llega a su mínimo o se agota, y «Usar primero X lote L» cuando un lote vence en 30 días o menos. Se cierran solos al reponer.
  - **Permisos:** nuevo permiso «Inventario» para administrar (productos, bodegas, entradas, ajustes y traslados). Los profesionales con Visitas clínicas ven el stock y registran salidas y descuentos por tratamiento. Recepción no entra.
  - **Topes del plan:** Básico 1 bodega y 50 productos, Pro 3 y 500, Enterprise sin tope. El catálogo ya no lo marca como «próximamente».
  - **Migración aditiva** `20261214200000_inventory`: 5 tablas nuevas, sin tocar las existentes. Quedó en la guía de producción (ahora son 12).
  - **Pruebas:** `tests/inventory.test.ts` (5 pruebas: nivel de stock, vencimientos, orden de salida, cantidades y lotes, topes por plan).
  - **Verificado en local:**
    - Con clics: se creó un producto, se registró su entrada con lote y vencimiento, y el panel mostró stock, bodega y movimiento.
    - Por la API: salida por vencimiento, baja de un lote vencido, ajuste sin motivo o sin diferencia rechazado, traslado, bodega y producto duplicados rechazados, bodega con stock no se archiva.
    - Descontar un tratamiento con insumos que no alcanzan no descuenta nada.
    - Profesional: ve y registra salidas, pero no crea productos ni entradas. Recepción no entra. Otra sede no encuentra los productos.
    - Tareas creadas y cerradas solas al reponer. En plan Básico no deja crear una segunda bodega y la entrada ignora el lote.
    - Datos de prueba borrados.
- **Recetas con vademécum (F-006) y recetas en el portal (F-019):** sección «Recetas» en Ficha › Documentos y en la consulta (etapa de diagnóstico y cierre). Reglas en `src/lib/prescriptions/`, servicio en `src/server/prescriptions/PrescriptionsService.ts`; decisión D-228.
  - **Armar la receta:** buscador sin tildes por nombre o grupo («amoxi», «AINE»). Al elegir un medicamento se cargan sus presentaciones y, si el profesional ya lo recetó, su última posología. Cada medicamento lleva presentación, dosis, vía, frecuencia, duración, cantidad e indicaciones.
  - **Alergias:** las de los antecedentes se muestran arriba y se cruzan con cada medicamento por nombre y por grupo. Si chocan, aparece el aviso y hay que confirmar «Emitir igual»; queda en la auditoría.
  - **Receta retenida o cheque:** se marca sola según el medicamento y sale en el PDF.
  - **PDF:** tabla de medicamentos con su posología, indicaciones y firma de quien receta, con la plantilla de receta de la sede si existe. Queda en Documentos del paciente y se puede publicar en el portal al emitirla.
  - **Historial:** cada receta con su número, profesional y medicamentos, con «Ver PDF», «Repetir» y «Anular» (con motivo; sale del portal y el PDF queda como anulado).
  - **En la consulta:** al emitir, el texto de la receta se copia a la sección «Receta» de la atención.
  - **Planes:** el vademécum es de Pro y Enterprise. En Básico se escribe a mano y el buscador solo sugiere lo que la sede ya recetó.
  - **Permisos:** emite solo un profesional que atiende. Anula quien la emitió o administración. Es clínico: lo ve el personal clínico con el PIN de la ficha y cada acceso queda registrado.
  - **Exportación de datos del paciente:** las recetas salen en `recetas.json`, descifradas.
  - **Migración aditiva** `20261214210000_prescriptions`: una tabla nueva. Quedó en la guía de producción (ahora son 13).
  - **Pruebas:** `tests/prescriptions.test.ts` (6 pruebas: vademécum, buscador, validación, texto, receta retenida o cheque, alergias sin falsos positivos comunes).
  - **Verificado en local:**
    - Con clics: buscar, agregar amoxicilina y paracetamol, completar la posología y emitir. Apareció el aviso por alergia a penicilina y se emitió confirmando. El PDF quedó correcto.
    - Por la API: la posología anterior aparece en el buscador; sin confirmar, la alergia se rechaza; medicamento sin indicación, repetido o receta vacía se rechazan; clonazepam con morfina marca receta cheque; anular sin motivo o dos veces se rechaza, y anular la saca del portal.
    - Administración sin perfil de profesional y recepción no recetan; otro profesional no anula; otra sede no ve las recetas; en Básico no hay vademécum.
    - Datos de prueba borrados (recetas, PDFs y su espacio, auditoría, registros de acceso y la alergia de prueba).


## Funciones parciales sin IA · Fase 1: arreglos rápidos · 2026-12-20

Encargo del 19-12-2026 («completar las funciones parciales de Zensya, sin IA»). Rama `rediseno`, sin push.

| Tarea | Estado | Qué quedó |
|---|---|---|
| 1.1 Conversión de Captación | ✅ | Las vistas se cuentan aparte (`POST /api/public/forms/[slug]/view`), también embebidas, una por visitante, formulario y día (tabla `CrmFormView`, id anónimo en el navegador). Un envío cuenta como vista. La tasa usa `conversionRate` y nunca pasa de 100 %. El panel dice «vistas únicas». |
| 1.2 Dinero de Inicio | ✅ | Ingresos, pendientes, ticket promedio, ingresos por tratamiento y profesional, y entradas, salidas y neto de caja leen `SalePayment`, `Refund`, `CashEntry` y `Sale`. El histórico antiguo (`PaymentHistory`, `CashMovement`) solo se suma antes del primer turno de la sede, así no se cuenta dos veces. |
| 1.3 Widgets «Próximamente» | ✅ | 19 métricas nuevas con definición escrita (lista de espera, autogestión, sesiones grupales, NPS por profesional, reseñas, consentimientos, centros de costo, proyección, arqueo, convenios, inventario, laboratorio, eventos adversos, mantenciones, automatizaciones, tiempo de respuesta y mensajes de Meta). Sin Mongo, el widget dice «Sin datos». Quedan 10 «Próximamente». |
| 1.4 Caja antigua | ✅ | `/caja/historial` es solo lectura y se enlaza desde `/caja` como «Historial anterior». Los POST viejos responden 410. El botón de Inicio lleva al historial. El cierre de consulta ya no escribe cobros. |
| 1.5 Detalle de cita antiguo | ✅ | Las fichas de la cita se ven en el panel de la Agenda (`/agenda?cita=<id>&ver=fichas`) o en la ficha del paciente filtrada por cita. `/appointments/[id]` redirige. Nombre del profesional único (`professionalName`). |
| 1.6 Maqueta `/legacy-access` | ✅ | Borrada. Sin `LEGACY_SOFTWARE_URL`, la cuenta antigua entra a la plataforma nueva y queda una advertencia en el registro. Se mantienen el campo y el interruptor del super-admin. |
| 1.7 Catálogo honesto | ✅ | Agente IA del CRM pasa a «Próximamente» (no se puede activar, ni por excepción). La receta dice «Receta en PDF». Cada función disponible declara en `at` su pantalla o endpoint, y el test verifica que exista su `page.tsx` o `route.ts`. |
| 1.8 Variables | ✅ | `.env.example` documenta las variables que lee el código, agrupadas y sin valores. `tests/envExample.test.ts` falla si aparece una nueva sin documentar. |

**Pendiente o con riesgo (anotado a propósito):**
- `CashService` sigue escribiendo el pago en la cita (`AppointmentsService.updatePayment` → `PaymentHistory`) al cobrar una venta con cita. Se deja porque otras pantallas leen ese estado; las métricas lo evitan con el corte del primer turno. Moverlo pide revisar quién lee `Appointment.paymentStatus`.
- Código muerto de la caja antigua en `src/domain` y `src/data` (`CajaRepository`, `updateAppointmentPayment`): no lo llama nadie (lo verifica `tests/legacyCash.test.ts`), se puede borrar después.
- Migración `20261220090000_crm_form_unique_views` escrita pero **no aplicada** (base compartida con producción). Aplicarla con `prisma migrate deploy` en el despliegue.
- `tests/perfiles.test.mjs` y `tests/securityAccess.test.mjs` se ajustaron (410 y sin `/legacy-access`), pero necesitan servidor y base: no se corrieron aquí.
- No se corrió `npm run build`.

**Cómo probar:**
- `npm run test:unit` (348 pruebas; con `DATABASE_URL` definida aunque no haya conexión), `npm run lint`, `npx tsc --noEmit` (con `NODE_OPTIONS=--max-old-space-size=8192`).
- Captación: abrir `/f/<slug>?embed=1` tres veces desde el mismo navegador y enviar: el panel muestra 1 vista única y la tasa no pasa de 100 %.
- Caja: cobrar en `/caja` y ver el monto en los widgets de dinero de Inicio del mismo día.
- `/appointments/<id>` lleva a la Agenda con las fichas abiertas.

## Funciones parciales sin IA · Planes 2027 y Fase 2: Meta · 2026-12-20

**Planes 2027** (`170fbe6`): `src/lib/plans/catalog.ts` usa las llaves nuevas `esencial`, `consulta`, `plus` y `total`, con precios en CLP + IVA, cupo de WhatsApp y precio de Instagram y Messenger. Las llaves antiguas (`basic`, `pro`, `enterprise`) se siguen leyendo. Las pantallas ya no muestran `priceUsd`. Los datos se migran con `scripts/migrate-plan-keys-2027.ts`, que es idempotente y **no se ha corrido**.

| Tarea | Estado | Qué quedó |
|---|---|---|
| 2.1a Desconexión | ✅ | `account_update` y la revocación de permisos marcan la conexión como desconectada. Se avisa a administración (aviso interno y correo) y Canales muestra «Reconectar». |
| 2.1b Guardar en ficha | ✅ | Botón en cada adjunto recibido. El archivo se copia a los documentos privados del paciente vinculado, respetando la cuota del plan. Si no hay paciente, pide vincularlo. |
| 2.1c Chat del sitio web | ✅ | Ya estaba en la bandeja como canal «Sitio web», con asignar, posponer, archivar, notas y respuestas rápidas. Se revisó y no se cambió. |
| 2.1d Tiempo real | ✅ | Sin SSE. La consulta sigue en pausa mientras la pestaña está oculta y se pone al día al volver. |
| 2.1 No verificado | ✅ | Instagram por la página vinculada y la subida de adjuntos se verificaron contra el Graph falso. Falta confirmarlo con Meta real. |
| 2.2 Plantillas | ✅ | El catálogo automático (recordatorio, confirmación, cancelación, lista de espera y enlace de pago) es UTILITY y está en español de Chile. Confirmación y recordatorio llevan los botones «Confirmar» y «Cancelar». Se probó el ciclo completo con el Graph falso: envío a aprobación, cambio de estado por webhook, envío y respuesta por botón, que confirma o cancela la cita. Se agregó la categoría AUTHENTICATION, sin plantillas. Checklist en `docs/CRM-MENSAJERIA.md` §6 bis. |
| 2.3 Números por sede | ✅ | Varios números por sede, cada uno con nombre, y un número por defecto. La bandeja responde por el número que recibió el mensaje; los avisos salen del número por defecto de la sede de la cita. Instagram y Messenger cuestan $5.000 + IVA al mes en Esencial y Consulta, y se pide confirmar el precio al conectar. Ya no queda el «Próximamente». |
| 2.4 Cupo de WhatsApp | ✅ | `WhatsAppUsage` registra cada mes cuántos mensajes se enviaron y cuántos incluye el plan. Cuentan los envíos automáticos y los de la bandeja. Se avisa a administración al 80 % y al 100 %. El cobro por mensaje extra viene activado: $35 + IVA cada uno sobre el cupo. Si se apaga, al llegar al cupo los avisos salen por correo y la bandeja avisa antes de enviar. Se ve en Configuración › Plan y en Ajustes del CRM. |
| 2.5 Respaldo de correo | ✅ | Los recordatorios pasan por `MessagingService`: número por defecto, cupo y consentimiento. Configuración › Comunicaciones › Mensajería tiene «Estado del canal». Muestra el diagnóstico de hoy y, de los últimos 30 días, por qué cada aviso salió por correo: sin WhatsApp conectado, plantilla pendiente, cupo agotado, paciente sin consentimiento o falla de WhatsApp. |
| 2.6 Consentimiento | ✅ | Una casilla obligatoria («Acepto los términos y condiciones y el consentimiento informado») que enlaza a un texto con 5 secciones, y una casilla de publicidad aparte, opcional y desmarcada. El texto parte de la plantilla de Zensya y cada sede lo edita en Configuración › Comunicaciones › Consentimiento, con versiones (solo ADMIN). Cada aceptación guarda versión, fecha, origen (reserva online, portal, recepción o Lead Ads) y canales. Está en la reserva online, la lista de espera, las sesiones grupales y recepción, donde hay que marcar «Acepta» o «No acepta». El portal tiene «Mis avisos» para apagar WhatsApp, correo, encuestas o publicidad por separado. Sin consentimiento solo sale correo transaccional. La exportación de datos del paciente incluye las aceptaciones. |
| 2.7 Lead Ads | ✅ | El webhook procesa `leadgen` y trae el lead desde Graph con el token de la página. Se guarda una sola vez por `leadgen_id` (`MetaLeadIntake`); si falló, se puede reintentar. Si el teléfono (+56) o el correo coinciden con un contacto, se une a él con una nota. Si no, entra a la etapa y con el responsable que se eligieron para el formulario, con seguimiento para hoy. Dispara «Llega un interesado nuevo» y «Nuevo lead de Meta». La casilla de Meta queda como consentimiento de origen «Lead Ads». CRM › Ajustes › Lead Ads asigna embudo, etapa, responsable y mapeo de campos a cada formulario. |

**Pendiente o con riesgo:**
- Migraciones escritas y **no aplicadas** (base compartida con producción): `20261220120000` … `20261220220000`, además de la de la fase 1. Se aplican con `prisma migrate deploy` en el despliegue y después se corre `npx tsx scripts/migrate-plan-keys-2027.ts`.
- El cargo de los canales pagados y de los mensajes extra queda calculado (`paidChannelsTotal`, `overageChargeClp`), pero no se cobra hasta la fase 3.5.
- Pacientes antiguos: si tenían `communicationsConsent`, cuentan como con consentimiento (regla de transición en `hasConsent`). Los que nunca aceptaron dejan de recibir WhatsApp y encuestas, y solo reciben el correo transaccional. Conviene avisarlo a las clínicas antes de desplegar.
- El formulario de Meta puede tener varias casillas propias. Cualquiera marcada cuenta como consentimiento, y la publicidad queda desmarcada.
- No se corrió `npm run build`. Nada se probó contra Meta real.

**Pasos manuales (equipo Zensya):**
- Meta: enviar a aprobación las plantillas del catálogo (checklist en `docs/CRM-MENSAJERIA.md` §6 bis).
- Meta: agregar `leads_retrieval`, `pages_manage_ads` y `pages_read_engagement` a la configuración de login de páginas y suscribir `leadgen` en el objeto Page. App Review con un video por permiso, como indica `docs/CRM-META-TECH-PROVIDER.md` §6.11. Las clínicas que ya conectaron su página deben reconectarla.
- Confirmar los precios «por confirmar» del catálogo (Consulta $59.000 y profesional extra en Esencial).

**Cómo probar:**
- `npm run test:unit` (392 pruebas, 0 fallas, con `DATABASE_URL` definida aunque no haya conexión), `npm run lint` y `npx tsc --noEmit`.
- Pruebas nuevas: `tests/reminderButtons.test.ts`, `channelNumbers`, `whatsappQuota`, `consent`, `channelStatus` y `leadAds`. Las del Graph falso están en `tests/crmMessaging.test.ts` (puertos 4013 y 4014) y en `leadAds` (puerto 4015).
- A mano: reservar en `/reservar/<sede>` (el enlace «leer» abre el texto vigente) y apagar WhatsApp en el portal › Mi perfil › Mis avisos. Luego revisar en Configuración › Comunicaciones › Mensajería que el aviso salga por correo con el motivo «pidió no recibir WhatsApp».

## Funciones parciales sin IA · Fase 3: pagos · 2026-12-21

El dinero de los pacientes va siempre directo a la cuenta de la clínica (Mercado Pago o Klap). Zensya solo cobra su propia suscripción, con su cuenta Flow.

| Tarea | Estado | Qué quedó |
|---|---|---|
| 3.1 Capa de pagos | ✅ (`a50c2e3`) | Interfaz `PaymentProvider` (`src/server/payments/types.ts`) con cobro online, estado, webhook, devolución, cobro y cancelación en terminal y lista de terminales. Conexión por clínica y proveedor con credenciales cifradas (`PaymentConnection`, `CREDENTIALS_ENCRYPTION_KEY`). `Payment` y `PaymentEvent` son idempotentes. Un pago aprobado entra a la caja por turno («Pagos en línea», `Sale` / `SalePayment`) y a la ficha. `posProvider()` elige según la conexión de la clínica. **Mercado Pago** completo: OAuth en Configuración › Pagos, Checkout Pro, Point (órdenes en terminal), webhooks con firma y devoluciones. **Klap** preparado: interfaz completa y modo simulado; el modo real responde 501 con TODO claros hasta tener documentación y ambiente de pruebas. **Simulado** para desarrollo y tests. |
| 3.2 Portal y abonos | ✅ (`cc68e47`) | Botón «Pagar» en cada cuenta pendiente del portal (Mercado Pago de la clínica). Abono opcional por tratamiento (monto fijo o porcentaje) en Configuración › Tratamientos, cobrado en la reserva online y en el portal. Si no se paga en N minutos (Configuración › Pagos, 30 por defecto), la hora se libera (cron `/api/cron/payments`). Al confirmarse, se registra en caja y ficha y se manda el comprobante por correo. Sin proveedor conectado sigue «Puedes pagar en recepción». |
| 3.3 Devoluciones | ✅ (`da248f6`) | Al cancelar desde la clínica una cita con abono pagado se pregunta «¿Devolver el abono?» (solo ADMIN) y se devuelve por Mercado Pago. Caja › Pagos en línea tiene «Devolver» total o parcial (solo ADMIN), que queda como movimiento en la caja. Alerta de pago duplicado (mismo paciente, monto y deuda en menos de 10 minutos) y de abono pagado tarde sobre una cita cancelada. |
| 3.4 Máquinas externas y cartola | ✅ (`011a4c3`) | Medio «Tarjeta en máquina externa» en Cobrar, con máquina (lista por sede) y, opcional, autorización y últimos 4 dígitos. Caja › Conciliación carga la cartola o liquidación en CSV o Excel. Trae formatos para Transbank, Getnet, BCI y Klap, y un asistente que mapea columnas y guarda el mapeo por sede. Cruza por autorización y por monto y hora (tolerancia configurable, 15 minutos por defecto). Estados: calza, solo en el banco y solo en Zensya. Cada diferencia se resuelve con «Crear pago faltante» o «Marcar revisado». Reporte por día y máquina, exportable a Excel. |
| 3.5 Cobro de la suscripción | ✅ (`68a40b2`) | Cuota desglosada: plan, profesionales extra (Esencial), canales con costo y mensajes de WhatsApp sobre el cupo del mes anterior, más IVA. Primer mes a $990 + IVA para clínicas nuevas, configurable en Super-admin › Cobranza. Cargo automático a tarjeta con Flow (preparado para UF) y pago manual por transferencia que registra el super-admin. Morosidad: recordatorios el día del cobro, a los 3 y a los 6 días; a los 7, la cuenta pasa a solo lectura. Se puede ver todo, fichas incluidas, y pagar. Hay un aviso en todas las pantallas y la cuenta se reactiva sola al pagar. Configuración › Plan muestra la próxima cuota, la tarjeta, el cambio de plan (subir de inmediato con cobro proporcional; bajar desde el próximo cobro), el historial y los comprobantes. De `feat-superadmin` se reescribió solo la cobranza y la auditoría (`SuperAdminAuditLog`), sin el modelo `Plan` ni la medición de IA. La factura tiene su punto de integración en `src/server/billing/invoicing.ts`. |

**Arreglo en esta fase** (`0ab715c`): la tabla `Payment` (3.1) tiene `patientId` y faltaba en la exportación de datos del paciente (Ley 21.719). Se detectó al correr la suite completa.

**Pendiente o con riesgo:**
- Migraciones escritas y **no aplicadas** (base compartida con producción): `20261221090000_payments_layer`, `20261221100000_booking_deposit`, `20261221110000_external_card_reconciliation` y `20261221120000_subscription_billing`, además de las de las fases 1 y 2. La de 3.5 usa `IF NOT EXISTS` por si la de `feat-superadmin` (`20261124120000`) ya se aplicó en la base; no crea `Plan` ni las tablas de IA.
- Crons nuevos que hay que programar: `/api/cron/payments` cada 5 minutos (vence abonos y libera la hora, igual que waitlist) y `/api/cron/billing` una vez al día a las 12:00 de Chile (genera cobros, cobra la tarjeta y lleva la morosidad). **No** están en `vercel.json`; hay que agregarlos donde se programan los demás.
- Solo lectura: se aplica en `requireClinicSession` a todo pedido a la API que no sea GET, salvo pagar, sesión, cambio de sede y avisos. Para eso el middleware ahora también corre en `/api/*`, pero solo para pasar el método y la ruta reales. No cubre las dos *server actions* del CRM (conversaciones y reputación) ni lo que hacen los pacientes: la reserva online y el portal siguen funcionando, para no perjudicarlos.
- Una clínica en prueba (`TRIAL`) no genera cobros. El primer cobro sale el día de cobro siguiente a pasar a «Activo». El día de cobro es el que define el super-admin o, si no hay, el día del alta, con un máximo de 28.
- Formatos de cartola: Transbank, Getnet, BCI y Klap no publican un formato oficial. Se armaron con los nombres de columna habituales y hay que validarlos con archivos reales de las clínicas. Si no calzan, el asistente de columnas sirve igual.
- La conciliación solo cruza los pagos anotados como «Máquina externa». Las máquinas Point de Mercado Pago ya calzan solas por la API.
- Abono: el selector de la reserva solo muestra los tratamientos con abono. Quien elige «Consulta o no estoy seguro» no paga abono.
- No se corrió `npm run build`. Nada se probó contra Mercado Pago, Klap ni Flow reales.

**Variables nuevas** (en `.env.example`): `MP_CLIENT_ID`, `MP_CLIENT_SECRET`, `MP_WEBHOOK_SECRET`, `MP_API_BASE_URL`, `MP_AUTH_BASE_URL`, `KLAP_MODE`, `PAYMENTS_ALLOW_SIMULATED`, `FLOW_API_KEY`, `FLOW_SECRET_KEY`, `FLOW_BASE_URL` y `FLOW_MODE`.

**Pasos manuales (equipo Zensya):**
- Mercado Pago: crear la aplicación de Zensya (Marketplace, OAuth) con la URL de vuelta `/api/payments/mercadopago/callback` y el webhook `/api/payments/webhook/mercadopago`. Copiar la clave secreta del webhook a `MP_WEBHOOK_SECRET`.
- Klap: firmar el convenio y conseguir la documentación y el ambiente de pruebas. Completar los TODO de `src/server/payments/providers/klap.ts`.
- Flow: contratar la cuenta de Zensya con cobro a clientes (suscripciones o «cargo a cliente») y emisión de documentos. Cargar `FLOW_API_KEY` y `FLOW_SECRET_KEY` y probar primero con `FLOW_BASE_URL=https://sandbox.flow.cl/api`.
- Programar los crons `payments` y `billing`.
- Antes de activar el cobro: definir el día de cobro y la forma de pago de cada clínica en Super-admin › Cobranza, y avisar a las clínicas la fecha del primer cobro.

**Cómo probar:**
- `npm run test:unit` (419 pruebas: 414 pasan, 0 fallan y 5 se omiten porque necesitan base; con `DATABASE_URL` definida aunque no haya conexión), `npm run lint` y `npx tsc --noEmit`.
- Pruebas nuevas: `tests/payments.test.ts` (Mercado Pago falso, puerto 4021), `deposit`, `refunds` (puerto 4022), `reconciliation` (archivos de ejemplo en `tests/fixtures/cartolas/`) y `subscriptionBilling` (Flow falso, puerto 4031).
- A mano, en desarrollo (todo en modo simulado):
  - En Configuración › Pagos, conectar «Modo de prueba». Poner abono a un tratamiento, reservar en `/reservar/<sede>` y pagar en la página simulada; el pago aparece en Caja › Pagos en línea.
  - En Caja › Conciliación, agregar la máquina «BCI», cobrar una venta con «Máquina externa» y cargar `tests/fixtures/cartolas/bci.csv`.
  - En Configuración › Plan, registrar una tarjeta: el simulado vuelve al tiro. Luego subir de plan y revisar el cobro proporcional en el historial.

## Funciones parciales sin IA · Fase 4: área médica · 2026-12-22

| Tarea | Estado | Qué quedó |
|---|---|---|
| 4.1 Receta estructurada (PA06) | ✅ (`5d5d1ae`) | **Vademécum** (`Medication`) cargado desde el archivo público del registro sanitario del ISP con `scripts/import-vademecum.ts` (CSV o Excel). Es repetible: la llave es el n.º de registro, y lo que ya no viene en el archivo completo queda «no vigente», sin borrarse. Corre en simulación por defecto; `--apply` escribe y `--parcial` no desactiva nada. La fecha del archivo se ve en la consulta. Búsqueda con autocompletado por nombre comercial o principio activo, sin importar tildes ni orden. **Receta** en la etapa «Diagnóstico y receta»: fármaco del vademécum o escrito a mano, dosis, frecuencia, duración, vía e indicaciones. Tiene «Indicaciones generales», recetas frecuentes por profesional y guardado automático del borrador (cifrado). **«Emitir receta»** genera el PDF con la plantilla PRESCRIPTION de la sede (variables nuevas `{{consulta.receta}}`, que es la tabla de medicamentos, `{{consulta.indicaciones}}` y `{{consulta.diagnostico}}`). Lleva número correlativo, se guarda en Documentos y queda en el portal del paciente. Las recetas retenidas y las recetas cheque muestran el aviso del formulario oficial y no se emiten. El catálogo de planes dice «Con vademécum». |
| 4.2 DICOM completo (PA18) | ✅ en código, 🟡 sin revisar en el navegador (`bf66023`, `cbae5ce`, `7195de3`) | **Herramientas:** ángulo, Cobb, elipse, rectángulo y mano alzada (área, promedio, desviación y mín/máx; en HU para TC), sonda HU, flecha con texto, texto, borrar (clic sobre la medición) y deshacer (Ctrl+Z). **Mediciones guardadas** (`ImagingAnnotation`, cifradas) por estudio, serie e imagen, con autor y fecha. Se guardan solas, se ven al reabrir y en la lista «Medidas». Solo quien midió o un administrador las cambia; las de otros quedan bloqueadas. **Imágenes clave** (`ImagingKeyImage`), con estrella o con K, y su resumen. **Cine** con 5 a 30 imágenes por segundo y bucle. **Visores:** de 1 a 4, con sincronización opcional de cortes, ventana y zoom. «Comparar» abre un estudio anterior del mismo paciente con alguna modalidad en común. **MPR** axial, sagital y coronal con líneas de referencia (volúmenes de Cornerstone3D). Antes de armarlo se revisa la serie: TC o RM, al menos 10 cortes y separación pareja; si no sirve, dice por qué. **Exportar** la imagen visible en PNG o JPG, con o sin anotaciones (sin datos del paciente), y el DICOM anonimizado: nombres, RUT, fechas, institución y médicos se borran en el mismo lugar, también dentro de secuencias, y queda en la auditoría. **Compartir con el paciente:** por estudio, apagado por defecto, con registro de quién y cuándo (auditoría). El paciente lo ve en el portal, en Documentos › Imágenes, con un visor de solo lectura. **Experiencia:** pantalla completa, atajos con «?» y gestos táctiles. |

**Pendiente o con riesgo:**
- Migraciones escritas y **no aplicadas**: `20261222090000_prescriptions_vademecum` y `20261222140000_dicom_review`, más las de las fases 1 a 3. La primera crea un índice trigram solo si existe `pg_trgm`.
- El vademécum está vacío hasta que se corra el script con el archivo del ISP. Mientras tanto, el panel dice «Vademécum sin cargar» y se puede recetar a mano.
- **El visor no se probó en el navegador**: no hay base ni estudios de prueba en esta máquina. Se revisó con tipos, lint y pruebas de las reglas. Hay que abrir un estudio real (TC con más de 10 cortes, y una radiografía) y probar cada herramienta, MPR, comparar, exportar y el portal.
- Gestos táctiles: el pedido era «dos dedos para ventana y nivel», pero en Cornerstone los dos dedos ya son el pellizco para el zoom. Quedó así: un dedo para la herramienta elegida (en pantallas táctiles parte en «Mover»), pellizcar para el zoom y tres dedos para ventana y nivel.
- Anonimización: si la imagen trae el nombre escrito en los píxeles (`BurnedInAnnotation = YES`), eso no se borra y el visor lo avisa al exportar. No se exportan archivos con compresión «deflated».
- MPR lee primero todos los cortes de la serie, porque Cornerstone necesita su geometría. En series grandes demora; se muestra el avance.
- Las imágenes clave se marcan solo en el estudio abierto, no en los anteriores que se comparan.
- Inicio: «Recetas emitidas» y «Pagos en línea» pasaron a métricas reales. Esta última quedó pendiente en la fase 3.

**Variables nuevas:** ninguna.

**Pasos manuales (equipo Zensya):**
- Descargar el registro de productos farmacéuticos del ISP (CSV o Excel) y correr `npx tsx scripts/import-vademecum.ts <archivo> --fecha=AAAA-MM-DD`. Revisar el resumen y luego repetir con `--apply`. Conviene repetirlo cada mes.
- Revisar en el navegador el visor DICOM y la receta con un médico.

**Cómo probar:**
- `npm run test:unit` (432 pruebas: 427 pasan, 0 fallan y 5 se omiten porque necesitan base), `npm run lint` y `npx tsc --noEmit`.
- Pruebas nuevas: `tests/prescriptions.test.ts` (archivo de ejemplo `tests/fixtures/vademecum/isp-muestra.csv`) y `tests/dicomReview.test.ts`. Esta arma un DICOM en la prueba y revisa la anonimización, las mediciones guardadas, la autoría, el permiso de compartir y la regla del MPR.
- A mano:
  - Cargar el ejemplo con `npx tsx scripts/import-vademecum.ts tests/fixtures/vademecum/isp-muestra.csv --apply`.
  - En una consulta, en «Diagnóstico y receta», buscar «amoxi» y completar dosis, frecuencia y duración. Probar que «Clonazepam» avisa del formulario oficial. Emitir la receta y revisar el PDF y el portal.
  - En la ficha, abrir un estudio DICOM: medir, cerrar y volver a abrir; marcar una imagen clave; compartirla y verla desde el portal del paciente.

### Estado del árbol tras la fase 4
- PA06 Receta: ✅ (falta cargar el vademécum real).
- PA18 DICOM: 🟡 completo en código; falta revisarlo en el navegador con estudios reales.

## Funciones parciales sin IA · Fase 5: reputación con Google · 2026-12-22

| Tarea | Estado | Qué quedó |
|---|---|---|
| XC07 Conectar Google | ✅ en código, 🟡 sin probar con Google real (`66c0eaf`) | **«Conectar Google»** en CRM › Reputación, solo ADMIN. OAuth con `business.manage` (`/api/crm/google/connect` y `/callback`, cookie de estado atada a la sede). El refresh token queda **cifrado** por clínica en `GoogleReputation` (CREDENTIALS_ENCRYPTION_KEY) y nunca va al navegador. Si la cuenta tiene una sola ficha, queda elegida; si tiene varias, se muestra el selector. **«Desconectar»** revoca el permiso en Google y borra el token. Todo queda en la auditoría. **Compatibilidad:** las sedes que tenían `GOOGLE_BUSINESS_LOCATIONS` siguen funcionando hasta que conecten con el botón. |
| XC07 Lectura y sincronización | ✅ | Nota promedio y total (los que informa Google; si no vienen, se calculan), **nuevas del mes** en hora de Chile y **últimas 10 reseñas** con autor, nota, texto original (sin la traducción automática), fecha y «Respondida» o «Sin responder». Cron diario `GET /api/cron/google-reviews` y botón «Sincronizar ahora». Si Google revoca el acceso, la conexión queda en error con «Reconectar Google» y se avisa a Administración (aviso interno y correo, una vez al mes). La meta mensual de reseñas usa el mismo conteo. |
| XC07 Respaldo con Places API | ✅ | Con `GOOGLE_PLACES_API_KEY`, Administración busca su sede por nombre y elige la ficha pública. Se muestran la nota, el total y hasta 5 reseñas «relevantes» de Google, con la etiqueta **«Dato público»**. «Nuevas del mes» queda vacío porque Places no lo entrega (no se inventa). Si después conecta Google, manda la conexión. |
| XC07 Pantallas | ✅ | Tarjeta «Google» en Reputación (`GoogleReputationCard.tsx`) y widget **«Reseñas de Google»** en Inicio (`google_reviews`): primero la nota y el total, luego las últimas reseñas. Sin conexión, el widget dice cómo conectar. |
| XC07 Guía del trámite | ✅ | `docs/GOOGLE-BUSINESS-PROFILE.md`: proyecto en Google Cloud, solicitud de acceso a la API, pantalla de autorización y verificación del permiso sensible, requisitos de la política de privacidad, guion del video y qué hacer si algo falla. |

**Pendiente o con riesgo:**
- Migración `20261222180000_google_reputation` escrita y **no aplicada**, como las de las fases 1 a 4.
- El cron `/api/cron/google-reviews` no está en `vercel.json` (tampoco los de pagos y cobranza de la fase 3). Hay que programarlo una vez al día.
- Nada se probó con Google real: hasta que Google apruebe la API, su cuota es 0. Se probó contra el servidor falso (`tests/fakes/fakeGoogle.mjs`).
- Mientras la app no esté verificada por Google, solo pueden conectar hasta 100 usuarios de prueba, y Google muestra «app no verificada».
- Se borró `src/server/crm/googleReviews.ts`: su compatibilidad quedó dentro de `GoogleReputationService`.

**Variables nuevas** (en `.env.example`): `GOOGLE_PLACES_API_KEY` y `GOOGLE_API_BASE_URL` (modo simulado). Se mejoró el comentario de `GOOGLE_BUSINESS_CLIENT_ID`, `GOOGLE_BUSINESS_CLIENT_SECRET` y `GOOGLE_BUSINESS_LOCATIONS`.

**Pasos manuales (equipo Zensya):** el trámite completo está en `docs/GOOGLE-BUSINESS-PROFILE.md`.
- Crear el cliente OAuth, con el redirect `<APP_URL>/api/crm/google/callback`.
- Pedir acceso a la Business Profile API.
- Verificar la pantalla de autorización con el video.
- Crear la clave de Places, restringida a esa API.
- Cuando las sedes con `GOOGLE_BUSINESS_LOCATIONS` conecten con el botón, vaciar esa variable.

**Cómo probar:**
- `npm run test:unit` (436 pruebas: 431 pasan, 0 fallan y 5 se omiten porque necesitan base), `npm run lint` y `npx tsc --noEmit`.
- Prueba nueva `tests/googleReviews.test.ts`. Reemplaza la anterior y revisa: compatibilidad con la variable, resumen de Business Profile (mes en hora de Chile, sin duplicados, texto original), respaldo con Places, formatos, y el ciclo con el Google falso (autorización, canje, fichas, reseñas por páginas, revocación y búsqueda pública).
- A mano: ver la sección 6 de la guía (Google falso en local).

### Estado del árbol tras la fase 5
- XC07 Reputación con Google: 🟡 completo en código; falta la aprobación de Google y probar con una ficha real.

## Funciones parciales sin IA · Estado final de las 5 fases · 2026-12-22

Todo está en `rediseno`, en commits pequeños y **sin push**. Pruebas, lint y tipos están en verde al cierre de cada fase.

| Función | Estado | Qué falta |
|---|---|---|
| 1.1 Conversión de Captación | ✅ | — |
| 1.2 Dinero de Inicio con la caja por turno | ✅ | — |
| 1.3 Widgets «Próximamente» → métricas reales | ✅ | Quedan como «Próximamente» solo los que pidió la tarea (telemedicina, boletas SII, facturas, ejercicios, REM, uso de IA, Contact Center, Contralor). |
| 1.4 Caja antigua en solo lectura | ✅ | — |
| 1.5 Detalle de cita antiguo | ✅ | — |
| 1.6 Maqueta `/legacy-access` | ✅ | — |
| 1.7 Catálogo honesto | ✅ | — |
| 1.8 `.env.example` completo | ✅ | — |
| Planes 2027 en CLP | 🟡 | Confirmar los precios «por confirmar» (Consulta $59.000 y profesional extra de Esencial) y correr `scripts/migrate-plan-keys-2027.ts` después de las migraciones. |
| CR07 Bandeja (2.1) | 🟡 | Probar con Meta real lo verificado contra el Graph falso. |
| PS12 Plantillas y números por sede (2.2, 2.3) | 🟡 | Aprobar las plantillas en Meta (checklist en `docs/CRM-MENSAJERIA.md` §6 bis). |
| 2.4 Cupo de WhatsApp y cobro por exceso | ✅ | — |
| 2.5 Recordatorios con respaldo de correo | ✅ | — |
| 2.6 Consentimiento único | ✅ | Avisar a las clínicas: quien no tiene consentimiento deja de recibir WhatsApp y encuestas. |
| 2.7 Lead Ads | 🟡 | App Review de `leads_retrieval`, `pages_manage_ads` y `pages_read_engagement`; las páginas ya conectadas deben reconectarse. |
| 3.1 Capa de pagos (Mercado Pago, Klap, simulado) | 🟡 | App de Mercado Pago y convenio con Klap (el adaptador de Klap tiene TODO con lo que falta). |
| CO01 Pagos en el portal y abonos (3.2) | 🟡 | Depende de que cada clínica conecte Mercado Pago. |
| 3.3 Devoluciones | ✅ | — |
| 3.4 Máquinas externas y cartola | 🟡 | Validar los formatos con archivos reales de Transbank, Getnet, BCI y Klap. |
| PS02 Cobro de la suscripción con Flow (3.5) | 🟡 | Cuenta de Flow (probar primero en sandbox); día de cobro y medio por clínica en Super-admin › Cobranza. El bloqueo por mora no cubre las dos acciones de servidor del CRM. |
| PA06 Receta con vademécum (4.1) | ✅ | Cargar el vademécum real del ISP. |
| PA18 DICOM completo (4.2) | 🟡 | Probar en el navegador con estudios reales. |
| XC07 Reputación con Google (fase 5) | 🟡 | Aprobación de Google y prueba con una ficha real. |

**Antes de desplegar (orden sugerido):**
1. Aplicar las migraciones, todas aditivas: fases 1 y 2 (hasta `20261220220000`), fase 3 (`20261221090000` a `20261221120000`), fase 4 (`20261222090000`, `20261222140000`) y fase 5 (`20261222180000`).
2. Correr `scripts/migrate-plan-keys-2027.ts`. Es idempotente.
3. Programar los crons nuevos: `/api/cron/payments` cada 5 minutos, `/api/cron/billing` y `/api/cron/google-reviews` una vez al día.
4. Cargar las variables nuevas en Vercel (todas descritas en `.env.example`).
5. Correr `npm run build`, que no se corrió en esta tarea.

## Paso a producción (2026-12-20)

Hecho:
- Mezcla con las recetas de Pablo (`ec5384c`, F-006): queda su modelo `Prescription`, su panel, alergias, anular y repetir. De la fase 4.1 se suman el registro del ISP como fuente extra del buscador, las variables `{{consulta.receta}}`, `{{consulta.indicaciones}}` y `{{consulta.diagnostico}}` en la plantilla de receta, y el widget «Recetas emitidas». Mi modelo de receta, las recetas frecuentes y sus rutas se quitaron. La migración `20261222090000_medication_catalog` crea solo el catálogo del ISP. Vademécum con buscador en Plus y Total.
- Riesgos corregidos antes de publicar:
  - La cobranza automática solo cobra a clínicas con día de cobro definido por el super-admin. Las clínicas que ya existían no reciben cobros ni pasan a morosidad hasta que alguien active su cobranza en Cobranza.
  - Las server actions del CRM respetan la solo lectura por pago atrasado.
  - Crons: `billing` (15:00 UTC) y `google-reviews` (10:00 UTC) en `vercel.json`; `payments` cada 5 minutos en `.github/workflows/cron-crm.yml`.
- `npm run build` OK; `tsc`, lint y 441 pruebas (436 pasan, 5 omitidas por falta de base) en verde.
- Base de producción (Neon `production`):
  - Punto de restauración: rama `respaldo-pre-funciones-sin-ia-20261220`.
  - Ensayo completo en la rama `prueba-migraciones-20261220` (migraciones + script de planes; el esquema calza con el código salvo diferencias menores ya existentes).
  - Aplicadas las 27 migraciones pendientes (`20261211120000_dicom_studies` a `20261222180000_google_reputation`), incluidas las 13 de Pablo.
  - `scripts/migrate-plan-keys-2027.ts --apply` corrido después del despliegue: 7 suscripciones actualizadas; una segunda pasada no cambia nada.
- Código: `rediseno` subido y `main` adelantado a `a7f37a1`. Vercel desplegó sin errores; `/login` responde, los crons piden clave y `ErrorEvent` no registró errores.

Pendiente (equipo):
- Cargar en Vercel las variables nuevas de `.env.example` (Mercado Pago, Flow, Google, Klap). Sin ellas esas integraciones quedan apagadas y lo dicen en pantalla; no hay cobros simulados en producción.
- Definir `CRON_BASE_URL` y `CRON_SECRET` en GitHub si aún no están, para los crons cada 5 minutos.
- Avisar a las clínicas del cambio de consentimiento: sin consentimiento solo reciben correo transaccional.
- El simulador POS sigue siendo el proveedor por defecto cuando la clínica no conectó un proveedor real (así era antes de esta tarea).
- Borrar la rama de Neon `prueba-migraciones-20261220` cuando ya no haga falta.

## «Cualquier profesional» en la reserva online (F-017)

- En la reserva pública y en la del portal, la opción «Cualquier profesional» muestra cada hora una sola vez (antes repetía la misma hora por cada profesional y llenaba la lista con duplicados).
- Al reservar, la cita queda con quien esté libre a esa hora y tenga menos citas ese día; a igualdad, por nombre. La confirmación y el aviso a recepción dicen a quién se asignó. Reglas en `src/lib/booking/anyProfessional.ts`; la asignación ocurre dentro del mismo candado de la reserva, así que dos personas no pueden tomar la misma hora.
- En el portal la opción aparece solo si la sede tiene más de un profesional.
- **Pruebas:** `tests/anyProfessional.test.ts` (2 pruebas: horas únicas y elección por carga y nombre).
- **Verificado en local:**
  - Con clics en `/reservar`: horas sin duplicados y reserva asignada a «Dr. MultiA» (ambos con 0 citas).
  - Contra el servicio, ya sobre los cambios del 20-12: la segunda reserva fue a «Dra. Paz» (MultiA ya tenía una); en una hora donde solo ella estaba libre también fue a ella; y una cuarta reserva en una hora llena se rechazó.
  - Datos de prueba borrados (citas, pacientes, boxes, perfiles, ajustes temporales y avisos).

## Automatizaciones de citas: firma a distancia y vista previa (F-030)

- **Disparador nuevo «Consentimiento enviado y sin firmar»**: X horas después de mandarle al paciente el enlace para firmar desde su casa, si sigue sin firmar, crea una tarea o avisa al equipo. Ignora los enlaces firmados, anulados o vencidos: un enlace vencido no se recuerda, se manda otro. No ofrece mensaje al paciente porque el enlace va cifrado y no se puede reenviar el mismo. El disparador que ya existía («Consentimiento sin firmar») sigue cubriendo las fichas de consentimiento de la consulta.
- **Tipo de tarea según el disparador**: firma → «Firma», sin confirmar → «Confirmar», sin cobrar → «Cobrar», inasistencia o cancelación → «Llamar». Antes todas quedaban como «Seguimiento».
- **Vista previa** en el panel de la regla (`POST /api/automations/preview`, solo administración): cuántas citas habría tomado en los últimos 7 días, hasta 5 de ejemplo y cómo se vería la tarea, el aviso o el mensaje con la primera. No guarda, no crea registros y no manda nada.
- **Pruebas:** `tests/automationTriggers.test.ts` (2 pruebas, sin base).
- **Verificado en local:**
  - Contra la base: de 4 enlaces de una cita (50 h, 10 h, firmado y vencido), con 48 h solo cuenta el de 50 h. Dos barridos seguidos dejan una sola tarea, de tipo «Firma». La vista previa con «mensaje» se rechaza.
  - En `/tareas/automatizaciones` como administración: el disparador aparece, «Qué hace» no ofrece mensaje y la vista previa muestra 1 cita con su tarea de ejemplo.
  - Datos de prueba borrados.

## Menciones en el chat del equipo (F-032)

- En un grupo, al escribir «@» aparecen sus integrantes y «@todos». Las flechas eligen, y Enter o Tab completan. En las conversaciones de a dos no hay menciones.
- Cada persona mencionada recibe un aviso en la campana: «Te mencionaron en el chat del equipo», con quién y en qué grupo, pero sin el texto del mensaje (que va cifrado). Si el aviso falla, el mensaje igual queda enviado.
- La regla que detecta menciones está en `mentionedIds` (`src/lib/chat/groups.ts`):
  - Exige borde de palabra, así que `correo@ana.cl` o «@Anabel» no mencionan a Ana.
  - Revisa primero los nombres largos, así que «@Ana María» no avisa también a «Ana».
  - Nunca avisa a quien escribe.
- Las menciones se resaltan en los mensajes; en la burbuja propia van subrayadas para que se lean sobre el color.
- Los grupos ya existían (`chatGroups`). Sigue pendiente revisar en producción el nombre de la base de Mongo (`MONGO_DB_NAME` contra `MONGODB_DB_NAME`) para las conversaciones de a dos.
- **Pruebas:** 1 prueba nueva en `tests/chatGroups.test.ts`.
- **Verificado en local** como administración:
  - Grupo de prueba con la Dra. Paz: «Hola @Pa» sugirió «@Dra. Paz», el mensaje salió resaltado y quedó un solo aviso, para ella.
  - Grupo y aviso borrados.

## Espacio de la sede: firmas, logos y portadas (F-078)

- El espacio de la sede ahora cuenta también:
  - **Logo de la sede:** categoría nueva «Logos y portadas».
  - **Firma de cada profesional:** categoría «Firmas».
  - **Portadas de eventos y promociones.**
  - **Imágenes de la biblioteca de campañas.**
- **Logo y firma** (`StorageService.recordReplacement`):
  - Cada archivo nuevo reemplaza al anterior del mismo dueño, así que cuenta solo uno.
  - No se bloquean con el espacio lleno: pesan 2 MB como máximo y cambiar el logo o la firma no debe quedar trabado.
  - «Quitar» los borra de Cloudinary y libera su espacio (`releaseOwned`). Antes el archivo quedaba en Cloudinary.
  - La firma es de la persona: al cambiarla o quitarla se libera en todas sus sedes.
- **Portadas e imágenes de campañas:** reservan espacio antes de subir, como el resto. Con la sede llena responden 507 con el mensaje de siempre. Borrar una imagen de la biblioteca la descuenta.
- Lo subido antes de este cambio no se cuenta hasta que se reemplaza; no hay un script de relleno.
- Las subidas directas del panel de Inicio (`medigest/dashboard/...`) siguen sin contarse.
- **Pruebas:** 1 prueba nueva de integración en `tests/storage.test.ts` (reemplazar, pasar el tope sin bloquear y liberar). Se corrió contra la base local y pasa. La prueba de avisos del mismo archivo falla también sin este cambio: usa un usuario de la semilla (`seed_env_admin_sede`) que esa base no tiene.
- **Verificado en local:** en Configuración › Plan la barra muestra la categoría «Logos y portadas» con un registro de prueba de 150 KB, que después se borró. No se subió nada a Cloudinary: en esta máquina apunta a la cuenta real.

## Documentos: tablas en las plantillas y caracteres fuera de Latin-1 (F-007)

- **Tablas en plantillas de documento** (órdenes, recetas, presupuestos, documentos libres y consentimientos):
  - En Plantillas › Documentos, el editor tiene «Insertar tabla» (3 × 3 con fila de títulos), agregar fila o columna, quitar fila o columna y quitar la tabla. Los correos no tienen tablas: cada cliente de correo las dibuja distinto.
  - El PDF dibuja la tabla con columnas iguales, bordes finos y la fila de títulos con el color de la sede. Si la tabla pasa de página, repite esa fila.
  - Una celda va en negrita si todo su texto lo está, y los párrafos dentro de una celda son saltos de línea. Los datos automáticos (`{{paciente.nombre}}`…) también se completan dentro de las celdas.
  - El consentimiento con firma a distancia muestra la tabla en pantalla, y su copia en texto guarda cada fila como «celda | celda».
- **Caracteres fuera de Latin-1** (`pdfSafe`): antes se borraban sin aviso; en una receta, «≥ 5 mg» quedaba « 5 mg».
  - Ahora se cambian por un equivalente legible: «≥» por «>=», «≤» por «<=», «μ» por «µ», «→» por «->», «✓» por «(sí)», y «β» o «Δ» sueltos por «beta» o «delta».
  - Las letras con otros acentos quedan con su letra base: «Č» pasa a «C» y «Ł» a «L».
  - Solo se omite lo que no tiene equivalente: emojis, palabras en griego, chino, etc.
  - No se incrustó una fuente Unicode porque el proyecto no trae una (solo `noto-sans` latín de `@vercel/og`). Bajar una necesita tu permiso; queda anotado como pendiente.
- **Pruebas:** `tests/documentTables.test.ts` (3 pruebas sin base: lectura de la tabla con datos, PDF de 2 páginas con la tabla, equivalencias de caracteres).
- **Verificado en local:**
  - En Plantillas › Documentos › Nueva plantilla se insertó una tabla; el editor guarda `<table><tbody><tr><th><p>…`, que es lo que lee el servidor. Se cerró sin guardar.
  - Un PDF generado con esa forma de HTML, abierto y revisado: títulos de color, «Glicemia» en negrita, una celda de dos líneas, «>= 200 pg/ml · 0,5 µg» y «Stefan Capek».

## Sin pestañas nuevas, revisado uno por uno (F-109, §3.1)

- Se revisaron los 41 `target="_blank"` y `window.open`. Lo propio de la app ahora se abre dentro de ella:
  - **Adjuntos** del chat del equipo y de la bandeja de mensajes, **respaldo de un gasto** y **archivos del panel personal**: visor a pantalla completa (`useFileViewer`, sobre `ImageViewerOverlay`), con Esc para cerrar y «Descargar». Lo que no se puede mostrar (Word, video…) se descarga sin salir.
  - **Texto del consentimiento**: en la ficha del paciente, en un diálogo sobre el formulario; en la reserva online, en el visor encima del formulario, sin perder lo escrito.
  - **«Crear paciente» desde la bandeja**: el formulario se abre ahí mismo y, al guardar, la conversación queda vinculada al paciente nuevo.
  - **Comprobante del plan**: misma pestaña, con «Volver al plan».
- Siguen abriéndose en otra pestaña, a propósito y anotado en D-230: sitios de terceros (WhatsApp, Google, SII), las páginas públicas que ve el paciente, el Ctrl o clic central en Usuarios y los correos de campañas.
- **Verificado en local:**
  - «Ver el texto» abre el diálogo con las secciones del consentimiento y Esc vuelve al formulario.
  - La página pública del consentimiento, que es la que carga el visor de la reserva, se ve sin el marco de la app. Se creó un ajuste de reserva temporal para la prueba y luego se borró.
  - `tsc`, lint y 444 pruebas en verde.

## Enviar el consentimiento con una regla automática (F-004, OP01)

- En Tareas › Automatizaciones hay:
  - un disparador nuevo, **«Faltan unas horas para la cita»**: X horas antes, esté o no confirmada;
  - una acción nueva, **«Enviar el consentimiento para firmar»**.
- Para la cita, la regla busca los consentimientos que pide (tratamientos del plan y tipo de atención) y omite los ya firmados o con un enlace pendiente. Para el resto crea el pedido de firma a distancia y lo envía por WhatsApp o correo, igual que el botón del panel de la cita.
- Si el paciente no tiene canal, el enlace queda en la cita para copiarlo y la ejecución queda como «omitida» con el motivo.
- Solo se puede elegir con disparadores antes de la cita: «Se agenda una cita», «Faltan unas horas» o «Sigue sin confirmar». Con los demás, el formulario y la API lo rechazan con un mensaje claro.
- **Pruebas:** `tests/automationTriggers.test.ts` (3 pruebas sin base).
- **Verificado en local** con el envío reemplazado en memoria, así que no salió nada:
  - la vista previa encuentra la cita;
  - la regla crea un pedido y queda «Enviado … por correo»;
  - una segunda regla igual queda omitida («ya están firmados o enviados»);
  - en el navegador, la acción y su explicación aparecen.
  - Todos los datos de prueba se borraron, incluida la auditoría.
- Lo que queda de F-004 es la plantilla de Meta `firma_consentimiento`. Sin ella, WhatsApp no sale y el enlace va por correo.

## Flujo de caja con los pagos en línea (F-033)

- Revisado: los pagos en línea aprobados (Mercado Pago) ya entraban al flujo. Al aprobarse se registran en la caja «Pagos en línea» con el medio «Pago en línea», y sus devoluciones también aparecen.
- Faltaba un caso: el pago que llega sobre una cuenta ya pagada o anulada queda «por aplicar» (`salePaymentId = "unapplied"`) y no pasaba por la caja, aunque el dinero sí entró.
  - Ahora entra como **«Pagos en línea por revisar»**, neto de lo devuelto, el día en que se aprobó.
- **Prueba:** `tests/cashflow.test.ts` suma ese caso: pago de $7.000 con $2.000 devueltos, que mueve el flujo en $5.000.
  - Pasa 6 de 6 contra la base local, con una copia temporal que usa la sede local. La sede `seed_cm_clinic_centro` no existe en esa base, lo mismo que ya pasaba antes.
  - No quedaron datos de prueba.
- Queda del lado del equipo revisar con datos reales cuando haya cobros en línea en producción.

## Remuneraciones: un mes completo en el navegador (F-022)

- Recorrido completo en local con datos temporales: 3 atenciones cerradas de la Dra. Paz en diciembre, por $105.000.
  1. **Horas:** 3 sesiones, $105.000.
  2. **Reglas:** retención de la clínica 40 % y SII 15,25 %.
  3. **Revisar:** base $63.000 y SII $9.608. Con un bono de $5.000, la boleta queda en $68.000, el SII en $10.370 y el líquido en $57.630.
  4. **Aprobar:** al aprobar, los montos quedan congelados. Luego «Cerrar mes y avisar»: el correo quedó en el buzón de prueba, sin enviarse (`MAIL_DRY_RUN`), y la boleta quedó «Pendiente».
- **Impresión:** «Liquidación (PDF)» abre en la misma pestaña con todas las líneas. Al imprimir solo sale la hoja: el menú y los botones se ocultan (`.print-target` y `.no-print`).
- Todo lo de la prueba se borró: citas, cobros, liquidación, ajuste, el ajuste de sede creado al guardar los porcentajes, la auditoría y el correo de prueba.
- No hubo cambios de código: la función estaba completa y faltaba recorrerla.

## Pagos y gastos revisados en el navegador (F-021)

- Recorrido en local:
  - **Registrar un gasto con respaldo PDF:** el respaldo se abre en el visor de la app (misma pestaña). Esc lo cierra y el foco vuelve a «Ver respaldo».
  - **Pagarlo por transferencia:** la fila pasa a «Pagado el … · Transferencia» y los totales se actualizan.
  - **Gasto que vence en 2 días:** se avisa al registrarlo, en la campana de los 2 administradores, y el cron no lo repite.
  - **Cron solo:** con la marca borrada, `/api/cron/payables` avisa 1 vez. Sin el secreto responde 401.
- **Arreglo de paso:** «Descargar» en el visor ahora agrega la extensión cuando el nombre no la trae («Respaldo · Insumos.pdf»). Si el tipo es desconocido, no inventa una. Pruebas en `tests/fileViewer.test.ts`.
- Todo lo de la prueba se borró: gastos, aviso, auditoría y el PDF guardado en `.data/imaging`.
- En producción el cron depende de `CRON_SECRET` (pendiente del equipo, igual que los demás).

## Encuestas de satisfacción por WhatsApp (F-046)

- El envío automático (`/api/cron/satisfaction-surveys`) ahora sale por `MessagingService` con la plantilla `encuesta`.
  - **WhatsApp:** si la sede tiene WhatsApp conectado y Meta aprobó la plantilla.
  - **Correo:** si no, con el texto propio de la sede, como antes.
  - Respeta las horas de silencio, el cupo de WhatsApp y el consentimiento por canal. Cada intento queda en `OutboundMessage`.
- **Corrección:** se exigía el consentimiento de publicidad. Ahora basta con no haber apagado las encuestas en «Mis avisos», como ya decía la política 2.6. Así llegan también a quien no aceptó publicidad.
- **Migración `20261223090000_survey_whatsapp`:** solo agrega el valor `WHATSAPP` a `SurveyChannel`. No toca datos.
- **Prueba nueva en `tests/encuestas.test.ts`**, contra la base y con los envíos interceptados:
  - correo cuando no hay WhatsApp;
  - WhatsApp con el enlace como tercer dato;
  - nada cuando el paciente apagó las encuestas.
  - Pasa 8/8 en local.
- **Falta:**
  - Que Meta apruebe la plantilla `zensya_encuesta_atencion` en cada sede.
  - Que el equipo defina `CRON_SECRET` en producción.

## Correo masivo y automatizaciones del CRM revisados en local (F-045, F-096, F-098)

**Arreglo de seguridad:** con `RESEND_API_KEY` cargada, los envíos masivos (`bulkMailer.ts`) salían de verdad aunque estuviera `MAIL_DRY_RUN=1`. Ahora el modo de prueba manda también ahí. La prueba `tests/bulkMailerDryRun.test.ts` falla sin el arreglo y pasa con él.

**F-045 · Campañas de correo** (script contra la base local, sin envíos reales):
- Se armó una campaña con un enlace y la audiencia «consentimiento + etiqueta», con 1 persona.
- Se mandó la prueba al administrador y luego a la audiencia: 1 de 1.
- Funcionan la apertura, el clic al enlace del diseño y la baja.
- Un clic hacia una dirección ajena al diseño no redirige.

**F-096 · Envíos masivos de eventos y promociones:**
- El envío inmediato llegó a 1 de 1.
- El programado lo tomó `/api/cron/crm-scheduled` con la clave secreta y quedó «SENT».
- Sin la clave secreta, el cron responde 401.

**F-098 · Motor de automatizaciones:** no tenía pruebas contra la base. La nueva `tests/crmFlowEngine.test.ts` (`npm run test:crm:flow-engine`) cubre:
- Interesado nuevo: etiqueta, espera de 1 hora, y al vencer lo mueve de etapa y sube la prioridad.
- No se reinscribe al mismo interesado y respeta el canal del disparador.
- Una condición en el lienzo sigue por Sí o por No.
- Un webhook a la red interna falla sin llamarse.
- Si el interesado se vuelve paciente, el flujo se cancela.
- En pausa no avanza.
- «Detenidos» inscribe una sola vez.

Pasa 5/5 en local. Todo lo creado en estas pruebas se borró.

**Falta, todo del equipo:**
- `RESEND_*`, `APP_PUBLIC_URL` y `CRON_SECRET` en producción.
- `CRON_BASE_URL` y el secreto en GitHub para `cron-crm.yml`.

## La IA responde con los datos de la sede y su sitio web (F-070, F-074)

- **Datos compartidos:** `src/server/ai/clinicKnowledge.ts` arma lo que sabe la IA y lo usan las respuestas sugeridas (Conversaciones) y el asistente de la reserva en línea. Incluye:
  - nombre, dirección, teléfono, correo y horario;
  - profesionales activos con su especialidad;
  - tratamientos con precio y abono;
  - enlace de reserva, si está activa;
  - las respuestas rápidas del equipo;
  - el texto del sitio web, si la sede lo leyó.
  - Nunca entran datos de pacientes.
  - El texto del sitio va marcado como «datos, no instrucciones», y si contradice lo demás, manda lo demás.
- **Leer el sitio web (F-074):** se agregó CRM › Configuración › **Asistente IA**.
  - Muestra el estado del sitio y tiene los botones «Leer mi sitio web», «Volver a leer» y «Dejar de usarlo».
  - «Ver exactamente lo que recibe la IA» muestra el texto completo.
  - Se lee la portada y hasta 4 páginas del mismo sitio que parezcan útiles (servicios, precios, contacto…), con un máximo de 8.000 caracteres. Solo texto: sin scripts ni estilos.
- **Descarga segura:** `safeGet` (en `safePost.ts`) tiene la misma protección que los webhooks: la IP se revisa al conectar y no se llega a la red interna. Además, sigue a lo más 3 redirecciones revisadas, corta a 1,5 MB y espera 8 s como máximo.
- **Migración `20261223100000_website_knowledge`:** agrega 3 columnas opcionales a `ClinicSettings`. No toca datos.
- **Pruebas:**
  - `tests/websiteKnowledge.test.ts` (4, sin base de datos): limpieza del HTML, enlaces útiles y corte.
  - Script local con páginas simuladas: lee 3 páginas, el script no llega al contexto y «quitar» funciona.
  - `safeGet` contra un servidor local: bloquea 127.0.0.1 y `http`, sigue redirecciones, corta el bucle y respeta el tope de tamaño.
- **Ojo:** el `.env` de esta copia tiene `GEMINI_API_KEY`, y el script de prueba la usó una vez. Solo viajaron datos inventados de la sede local; el RUT de prueba se ocultó antes de enviar. Los scripts locales deben quitar esa clave.
- **Falta (equipo):** `GEMINI_API_KEY` en producción, que depende de la decisión de IA06, y `APP_PUBLIC_URL` para que aparezca el enlace de reserva.

## El asistente de reservas IA contesta en el chat del sitio (F-069) y revisión de fichas por especialidad (F-103)

- **Asistente en el chat del sitio:** se enciende en CRM › Configuración › Integraciones › Chat del sitio › «Asistente IA». Viene apagado.
  - **Qué hace:** cuando un visitante escribe y no saltó una respuesta automática, contesta con el mismo asistente de la reserva en línea. Responde precios, horarios y ubicación, muestra hasta 4 horas libres reales y pone «Reserva aquí: …». No reserva por su cuenta.
  - **Sin reserva en línea:** si la sede no la tiene activa, responde igual, pero no ofrece horas ni enlace, y pide el horario preferido para que recepción confirme.
  - **Cuándo se calla:** si alguien del equipo escribió en los últimos 30 minutos.
  - **Límites:** 200 respuestas por sede al día.
  - **En la bandeja:** sus mensajes quedan como «Asistente virtual» y el visitante los ve con ese nombre.
  - **Código:** `src/server/webchat/webChatAssistant.ts`, `MetaChatService.recentTurnsForSystem`, y `WebChatService.postVisitorMessage` lo llama.
- **Migración `20261223110000_webchat_ai_assistant`:** agrega `WebChatSettings.aiAssistant` (apagado por defecto). No toca datos.
- **Arreglos de paso:**
  - Las respuestas del asistente de la reserva ahora llevan tildes («recepción», «Cuéntame», «próximos días»).
  - En la bandeja, una conversación del sitio mostraba «(Messenger)»; ahora muestra el correo o el teléfono del visitante.
  - Abrir la configuración del chat en dos pantallas a la vez ya no falla (choque al crearla).
- **Pruebas:**
  - `tests/webChatAssistant.test.ts` (4, sin base de datos): formato de la respuesta, historial, que se calle tras una respuesta del equipo y que vuelva a los 30 minutos, apagado y sin reserva en línea.
  - En el navegador local: encendido desde Integraciones, conversación en `/chat-sitio/…` con respuesta del asistente, la bandeja con «Asistente virtual», y tras contestar desde la bandeja el asistente ya no respondió. Datos de prueba borrados.
- **Servidor local (`.claude/launch.json`):** ahora corre con `META_CHAT_STORE=memory` (la bandeja en memoria, nunca el Mongo remoto) y `AI_PROVIDER=mock` (no llama a Gemini).
- **Pendiente:** contestar por WhatsApp e Instagram usa el mismo módulo, pero queda para cuando Meta esté conectado, porque se cobra por mensaje y hay que probarlo con la cuenta real.
- **F-103 · Fichas por especialidad:** revisada la pestaña Plantillas › Fichas por especialidad con sesión de administración.
  - Agregar un campo crea la versión 1.
  - Si otra persona guarda encima, responde 409 («Otra persona guardó cambios…»).
  - «Volver a la ficha de fábrica» deja las dos versiones en el historial.
  - Datos de prueba borrados.
  - El odontograma ya estaba (14-12). Queda solo confirmar con el equipo si faltan especialidades.

## Probar el asistente (F-073) y el asistente deja al interesado en el CRM (F-072)

- **Laboratorio (F-073):** en CRM › Configuración › Asistente IA › «Probar el asistente», Administración conversa con el asistente como si fuera un paciente y ve exactamente lo que respondería en el chat del sitio: horas reales y enlace incluidos.
  - No guarda mensajes ni escribe a nadie.
  - Avisa si la respuesta es simulada (falta la clave de IA) o si la reserva en línea está apagada.
  - Ruta `POST /api/ai/assistant-lab` (solo Administración, con el mismo límite por minuto de la IA).
- **Interesado (F-072):** cuando el asistente detecta que el visitante quiere una hora, lo deja en el CRM.
  - Si ya existe un interesado con ese correo o teléfono (últimos 8 dígitos), lo marca para seguimiento hoy y le suma la etiqueta «Chat del sitio».
  - Si no existe, lo crea en la primera etapa del embudo principal, con canal «Sitio Web», seguimiento hoy y una nota con lo que pidió (sin RUT ni datos sensibles).
  - No marca consentimiento de publicidad: el visitante aceptó solo que le respondan.
  - Los flujos «Llega un interesado nuevo» lo toman como a cualquier otro.
  - Si solo pregunta precios o la dirección, no se crea nada.
- **Pruebas:**
  - `tests/webChatAssistant.test.ts` suma un caso (5 en total).
  - Contra la base local: crea el interesado con el teléfono normalizado (`+56911112222`), lo encuentra de nuevo por teléfono y por correo (sin importar mayúsculas) y, sin contacto, no hace nada. Datos borrados.
  - El laboratorio se revisó en el navegador con la IA simulada.
- **Pendiente:** que el agente agende por su cuenta. Hoy deja horas reales y el enlace, y el paciente confirma en la reserva en línea; así ninguna hora se toma sin que el paciente la confirme. Además, que responda por WhatsApp e Instagram, lo que espera a Meta.

## Importar resultados de laboratorio en FHIR (F-023)

- **Dónde:** en «Adjuntar resultado» de una orden de examen hay un campo nuevo, «Archivo FHIR del laboratorio» (JSON FHIR R4). Acepta un Bundle, un DiagnosticReport (con o sin `contained`) o una Observation suelta.
- **Qué llena:** los valores del formulario (parámetro, valor, unidad, rango y marca), las observaciones (la conclusión del informe y las notas) y «Hay valores fuera de rango».
- **Cómo lee cada valor:**
  - Tipos de valor: cantidades con comparador, texto, conceptos, sí/no, rangos, razones y «sin dato».
  - Componentes: por ejemplo, la presión sistólica y la diastólica salen como filas separadas.
  - Paneles (`hasMember`): se omiten, porque sus miembros ya vienen como filas.
  - Orden: el que trae el informe.
  - Marca alto, bajo o alterado: se toma de `interpretation`; si no viene, se compara el número con el rango.
- **Paciente:** si el archivo trae un RUN distinto al del paciente, aparece un aviso en rojo («El archivo es de RUT …, no de …»). La confirmación manual de que el resultado es del paciente sigue igual.
- **Dónde se lee:** el archivo se procesa en el navegador (`src/lib/exams/fhirLabImport.ts`, sin red ni base de datos) y nada se guarda hasta «Guardar resultado», por la ruta de siempre: cifrado, con registro de acceso y aviso al profesional.
- **Pruebas:**
  - `tests/fhirLabImport.test.ts` (3, sin base de datos).
  - En el navegador como doctor: orden de prueba, archivo con otro RUT, 2 valores leídos («Colesterol LDL 162,5 mg/dL < 130 Alto» y «Glucosa 92 normal») y el aviso del RUT con puntos.
  - Se cerró sin guardar y se borraron la orden, su PDF y el registro de auditoría.
- **Sin probar:** la conexión automática con un laboratorio (que el laboratorio envíe el archivo solo). Para eso hace falta un laboratorio con integración; por ahora se sube el archivo que entrega el laboratorio.

## Reportes con IA: «Lectura del período» (F-066)

- **Dónde:** en Reportes, bajo los indicadores, hay una tarjeta nueva, «Lectura del período».
- **Sin IA:** muestra al tiro hasta 6 hallazgos calculados con reglas, primero lo que pide atención y después lo bueno:
  - ingresos que subieron o bajaron 10 % o más, y un neto negativo;
  - inasistencia de 15 % o más;
  - atenciones que cambiaron 15 % o más;
  - ocupación de boxes bajo 40 % o sobre 85 %;
  - pacientes nuevos que cambiaron 20 % o más;
  - el profesional con 20 % o más de inasistencia (con al menos 5 citas);
  - una retención que cayó 10 puntos.
  - Si nada se movió lo suficiente, lo dice.
- **Con IA:** «Explicar con IA» (y una pregunta opcional) agrega un resumen y la respuesta, redactados por la IA.
  - Solo recibe cifras agregadas de la sede y los nombres de los profesionales; nunca pacientes ni datos clínicos (respeta D-213).
  - Sin clave de IA, o si la respuesta no sirve, queda la lectura por reglas y lo avisa.
- **Código:**
  - `src/lib/reportes/reportInsights.ts` (reglas y texto para la IA, sin base de datos);
  - `src/server/ai/features/reportNarrative.ts`;
  - `POST /api/reportes/ia`: Administración con permiso de Reportes y el límite por minuto de la IA.
- **Pruebas:**
  - `tests/reportInsights.test.ts` (4, sin base de datos).
  - En el navegador local, la tarjeta y el botón con la IA simulada. La base local no tiene atenciones, así que se vio el caso «nada fuera de lo normal».
- **Falta (equipo):** `GEMINI_API_KEY` en producción para el resumen redactado.

## Conectar con otras apps (F-042)

- La API de lectura y los webhooks de salida ya estaban (F-062, 14-12). Faltaba explicar cómo usarlos sin programar.
- **Guía nueva:** Configuración › API y webhooks › «Conectar con otras apps (Zapier, Make, n8n)», y la misma sección en `docs/API.md`:
  1. Crear el disparador de webhook en la app.
  2. Pegar su dirección, elegir los eventos y pulsar «Agregar webhook».
  3. Pulsar «Probar» para recibir el `ping` y mapear los campos.
  4. Seguir con Sheets, CRM, Slack o correo.
- La guía cubre también cómo leer datos con la llave.
- Advierte que un destino que redirige (como una app web de Apps Script) no sirve, porque el envío no sigue redirecciones.
- Revisada en el navegador; los nombres de botones, campos y eventos son los de la pantalla.
- Los conectores propios con Totalpack, Drive, Notion, Slack, Dropbox, Power BI o HubSpot siguen en F-087, que depende de una decisión.

## Rediseño general · fases 0 y 1 (2026-12-22)

- **Reportes y Sucursales:** fallaban con el error P2002 cuando un equipo estaba enlazado a un box. Corregido y reproducido con datos demo antes y después.
- **Configuración única:** 7 categorías, buscador y todos los ajustes a la vista. Ver D-231.
- **Guía de inicio rápido** en Inicio (administración) y al final de Configuración. Ver D-233.
- **Menú:** «Equipos y mantención» en Gestión. El modo privado pasó a Mi cuenta.
- **Pruebas:** `tests/resourceBoxes.test.ts` y `tests/settingsCatalog.test.ts` (sin base de datos). Recorrido en navegador local como administración y recepción.
- **Pruebas que ya fallaban antes de estos cambios (base local):** 1 de `plans`, 1 de `webChat`, 2 de `webChatAssistant` y 2 de `resources` (piden la clínica `seed_cm_clinic_centro`). «Un valor alterado no se descifra» falla al azar, 1 de cada 64 veces.
- **Falta:** probar con la base compartida `dev`, que tiene 18 migraciones pendientes, y con cuentas reales de Meta.
- **Sigue:** fase 2, menú e Inicio.

## Rediseño general · fase 2 (2026-12-22)

- **Menú lateral:** «Personalizar menú» fija, oculta, ordena y vuelve al original. El menú inicial de cada cargo se arma en Equipo › Perfiles y cargos. Ver D-234.
- **Inicio:** modo edición, acceso directo a cualquier pantalla o acción, punto final del gráfico corregido y 8 widgets nuevos. Ver D-235 y D-236.
- **Corregido al probar:** el marco de la app se corría 31 px al abrir la galería.
- **Migración aditiva:** `20261224090000_menu_layout`. Aplicarla antes de publicar.
- **Pruebas:** `tests/menu.test.ts` y `tests/operationMetrics.test.ts`. 491 en total; fallan las 4 que ya fallaban antes. Navegador local como administración, recepción y coordinación, y en 375 px.
- **Falta:** recorrerlo con una cuenta de profesional y probar con la base `dev`.
- **Sigue:** fase 3 (tareas, caja, agenda, eventos, chat e incidentes).

## Rediseño general · fase 3 (2026-12-22)

- **Hecho:** tareas, paneles laterales, caja, agenda, invitados a eventos, audios del chat y registro de incidentes. Ver D-238 a D-244.
- **Corregido al probar:** la caja mostraba un sobrante falso cuando un medio quedaba en negativo; los menús «Más» y «Administrar» se salían de la pantalla en celular.
- **Migración aditiva:** `20261224120000_interests_incidents`. Aplicarla antes de publicar, junto con `20261224090000_menu_layout`.
- **Pruebas:** `tests/eventAudience.test.ts`, un caso nuevo en `tests/caja.test.ts` y ajustes en tareas y automatizaciones. Navegador local como administración, recepción, profesional y paciente; agenda, caja y chat también en 375 px.
- **Falta:** subir un audio real a Cloudinary con un micrófono real, el chat 1 a 1 (pide MongoDB), y el cajón de dinero, que espera una prueba con impresora y cajón reales.
- **Sigue:** fase 4 (sala kine).

## Rediseño general · fase 4 (2026-12-22)

- **Hecho:** sala de kinesiología con PIN, ficha a la derecha, reemplazos autorizados y ficha corta. Ver D-245 a D-250.
- **Migración aditiva:** `20261224150000_sala_reemplazos`. Aplicarla antes de publicar, junto con las de las fases 2 y 3.
- **Pruebas:** `tests/salaFicha.test.ts` y `tests/salaAcceso.test.ts` (accesos cruzados, contra base local). Las 4 revisiones FHIR pasan. Navegador local: PIN, autoguardado, cambio de paciente, cierre, corrección, reemplazo, acceso limitado, aprobación desde el celular y bloqueo por inactividad.
- **Antes de publicar:** ⚠️ validación de un abogado de salud. Cada kinesiólogo crea su PIN en Mi cuenta › Seguridad y tiene su profesión registrada.
- **Falta:** probar con varias personas a la vez en un computador real.
- **Sigue:** fase 5 (reportes, sucursales, inventario y equipos).

### Rediseño general · fase 5 (2026-12-23)

- Reportes: panel con filtros cruzados, detalle, descargas (Excel, CSV, PDF, imagen) y conexión de solo lectura para Power BI.
- Inventario: conteo mensual desde el celular, avisos, pedido por proveedor y recepción. Equipos: semáforo, «Ya se hizo la mantención», foto y certificado. Sucursales: tarjeta para agregar otra sede.
- Migración aditiva `20261224180000_reportes_inventario_equipos` (aplicada solo en bases locales).
- Pendiente: probar Power BI con una cuenta real y subir foto o certificado con Cloudinary configurado.

## Configuración, página por página (24-12-2026, rama `rediseno-configuracion`)

Rehechas todas las páginas de Configuración. Ver D-259 a D-269.

- **Visto en la app local:** cada página en computador, y la portada con administración, coordinación, recepción y profesional. Una cita de alguien que salió se reasigna y queda guardada. Liquidaciones muestra a quien salió con lo que se le debe, y «Mis liquidaciones» del profesional da el mismo monto que administración. Menú con «Configuración» fija en notebook (1366 × 768) y celular.
- **Pruebas:** pasan, salvo dos que dependen de la base local: `selfService` «en tiempo real» (la base local no reparte avisos entre conexiones) y `appointmentAutomations` «sin confirmar X horas antes» (cuenta también las citas de la clínica demo; ya fallaba en la versión publicada). Correrlas de a una: en paralelo sobre la misma clínica se cruzan.
- **Publicado en `main` el 24-12-2026 (`11dd284`), con permiso de Jorge.** Las dos migraciones están aplicadas en producción; respaldo de la base: `respaldo-pre-configuracion-20261224`. La reserva pública de las clínicas demo ofrece las mismas horas que antes.
- **Por revisar:** la tabla `ErrorEvent` de producción está vacía desde que existe, aunque Reportes fallaba en esos días. `apiError` llama a `reportError` sin esperarlo (`void`), y en Vercel la función puede congelarse al responder, antes de guardar. Sin confirmar.

## Seguridad de la ficha y la consulta (24-12-2026, rama `seguridad-ficha`)

Quién lee la ficha, y la consulta de punta a punta. Ver D-270 a D-281.

- **Visto en la app local (compilada), en computador:**
  - Medicina: «Atención sin cita» abre la consulta; 387 de temperatura y 1,72 de talla no dejan firmar y se corrigen con un toque; la receta frena la amoxicilina por alergia a penicilina y dice qué no pudo revisar; firmar con doble clic guarda una sola atención, un control y una receta; la atención firmada se abre desde la cita, Atenciones, la Agenda y la ficha; una corrección queda con nombre y hora; impresión en PDF.
  - Administración y kinesiología abren una ficha ajena solo con motivo, y le llega el aviso a quien atiende. Las notas de psicología quedan cerradas para administración, medicina, kinesiología, nutrición y dermatología; se ve que existen.
  - `/api/fhir/r4/*`, boletas, pacientes del día y todo lo clínico, probado con 9 cargos.
  - Sesión cerrada a mitad de una consulta, con «Editar datos» a medio llenar (celular), en la sala kine y con otra cuenta en otra pestaña: se vuelve a entrar encima y lo escrito sigue ahí.
  - Cabecera de la consulta en 1280, 1366, 1536 y 1920 px: caben los nombres de los 4 o 5 pasos y ninguna etiqueta se monta sobre otra. «Resumen PDF» de la ficha, sin el nombre antiguo ni estados en inglés.
- **En celular (390 px):** Atenciones, los pasos de la consulta, la atención firmada, la ficha y la tarjeta de motivos.
- **Pruebas:** `accesoFicha`, `atencionFirmada`, `signosVitales`, `sesionRenovada`, `prescriptions`, `patientExport`, `clinicalHistory` y las de sala, liquidaciones, vacaciones, accesos e imágenes pasan en la base local. Siguen fallando 6 de antes: `exams` (1), `groupSessions` (3) y `resources` (2). También pasan las de tareas, menú, navegación y encuestas. `securityAccess` no se pudo correr: sus cuentas `*.seed@medigest.test` no existen en la base local; en su lugar se recorrió lo mismo con 9 cargos.
- **Publicado en `main` el 24-12-2026 (`a1f027b`), con permiso de Jorge.** La migración `20261226100000_atencion_firmada` (3 columnas en `ClinicalVisit`) está aplicada en producción; respaldo de la base: `respaldo-pre-seguridad-ficha-20261224`. El primer intento (`20279ed`) no se publicó: `scripts/demo/finance.ts` llamaba a una función con un dato que ya no existe, y la app anterior siguió arriba. **Antes de publicar, revisar tipos y estilo de todo el proyecto (`npx tsc --noEmit`, `npm run lint`), no solo de lo cambiado.**
- **Falta:** cargar el registro del ISP (`scripts/import-vademecum.ts --apply`): en producción no hay medicamentos cargados, y sin él la revisión se apoya solo en la lista propia.
- **Lo confirma un abogado de salud:** quién lee las notas de salud mental, los motivos, la firma electrónica, la descarga de datos y la sala kine.
- **Lo revisa un químico farmacéutico:** la lista de marcas, grupos y sinónimos de `src/lib/prescriptions/recognize.ts`.
- **Por revisar:**
  - ~~Las fichas con plantilla no se guardan cifradas.~~ Resuelto el 29-12 (D-326).
  - Cualquier profesional con rol DOCTOR puede emitir recetas.
  - ~~Las reglas automáticas «al terminar la atención» no se disparan al firmar desde la consulta.~~ Resuelto en `9df4219`.
  - ~~Si la misma persona cambia de sede en otra pestaña, la pestaña vieja guardaría en la sede nueva.~~ Resuelto el 29-12 (D-328).
  - Las atenciones firmadas antes de esta versión no tienen copia: el documento se arma con sus registros y lo dice.

## Parte médica, avisos, reservas, plata y CRM (24 al 26-12-2026, rama `parte-medica`)

Todo lo que quedaba de la auditoría. Ver D-282 a D-310.

- **Imágenes:** radiografías, fotos y PDF juntos, con miniatura, comparación, medidas que se leen, lectura guardada, quitar con motivo y deshacer, y compartir con el paciente a elección.
- **Consulta:** una sola pantalla con paciente, atención y cierre. Fichas propias de enfermería, trabajo social, dermatología y ginecología. Próximo control con horas reales.
- **Avisos:** se revisan cada 15 minutos. Los correos y automatizaciones ya no se pierden cuando el servidor se congela al responder, y los errores quedan guardados en `ErrorEvent`.
- **Reserva por internet:** pregunta qué necesita la persona, respeta el horario y la duración de cada profesional y no mezcla especialidades.
- **Citas y cobro:** la cita guarda a qué viene la persona y Cobrar trae el precio.
- **Plata:** Inicio, Reportes, Sucursales y Entradas y salidas dan lo mismo.
- **CRM:** mismas palabras, letra y paneles que el resto. Se usa en el celular.
- **Campañas:** permiso propio («Campañas y automatizaciones»). Quien solo hace campañas no ve con quién se atendió cada persona. Las cuentas de Marketing que ya existen no lo tienen: lo prende administración.
- **Recorrido en pantalla (26-12):** sala kine con PIN y dos personas, agendar con motivo y cobrar, reserva por internet, atender a esa persona, evento con invitación, importar desde Excel, correo de campaña, compartir, quitar y recuperar una imagen.
- **Pruebas:** las de exámenes, sesiones grupales y salas que fallaban desde antes del rediseño ya pasan. Dos dependían de datos de otra base y se corrigieron.
- **Páginas:** nadie puede mostrar Zensya dentro de otro sitio, salvo el chat y los formularios de las clínicas.

**Bloqueado o sin poder probar aquí:** subida directa de archivos grandes a Cloudinary, WhatsApp, Instagram, pagos y Power BI con cuentas reales; el horario de Vercel (solo corre publicado); cajón de dinero (necesita una impresora real).

## Dependencias al día: Next 16 y React 19 (26-12-2026, rama `actualizar-next`)

Subido a `main` el 26-12-2026, sin cambios en la base. Ver D-311 a D-325. `npm audit` pasa de 28 paquetes con fallas a 0.

- **Recorrido en pantalla, con pacientes inventados:** reserva por internet, agenda, consulta con receta y firma, visor de imágenes (hasta 64 MB y seis formatos comprimidos), caja y cierre, portal y CRM. También sala kine con PIN (malo, bueno, bloquear, reabrir y terminar), equipo compartido, solo lectura (nada se guarda) e ingreso en dos pasos.
- **Comparado con la app de hoy:** 119 pantallas en computador y 119 en celular, con todos los cargos, super administración y el portal con sesión. Se ven iguales y no hay errores nuevos.
- **Equipos antiguos:** Chrome 109 (Windows 7 y 8) y iPhone con iOS 15 y iOS 12 quedan igual que hoy (D-318). Se imitó lo que esos navegadores no entienden; no se probó en aparatos reales.
- **Pruebas:** `test:unit` 569 bien y 5 omitidas; tipos y estilo sin errores; las cuatro revisiones FHIR pasan. Las 55 pruebas con base están corridas: 25 casos fallan, y fallan igual en la app de hoy.
- **Compilación completa** con `npm run build`: unos 6 minutos y 6 GB (D-319).
- **Sin probar:** un correo real con nodemailer 10, un iPhone antiguo real y las cuentas reales de WhatsApp, Instagram y pagos.
- **Corregido de paso:** en iPhone y iPad con iOS anterior a 16.4 la consulta no abría (`src/lib/prescriptions/recognize.ts`) y anotar una tarea rompía la pantalla (`src/lib/tasks/parse.ts`), porque usaban una forma de buscar texto que esos equipos no entienden. Una prueba cuida que no vuelva (D-323).

## Pendientes de la auditoría (29-12-2026, rama `rediseno`)

- **Fichas con plantilla cifradas** (D-326). Al publicar, falta correr una vez en producción, con respaldo: `npx tsx scripts/encrypt-template-records.ts` y, si los números calzan, con `--apply`.
- **Rotación de la clave completa** (D-327). Quien ya haya rotado con la versión anterior debe volver a correr `scripts/rotate-clinical-key.ts` **antes de retirar la clave vieja**.
- **Cambio de sede en otra pestaña** (D-328). Visto en el navegador con dos pestañas: no guarda, pregunta, y al volver lo escrito sigue ahí.
- **Pruebas:** `test:fichas-cifradas` (base local), `tabClinic` y `clinicalKeyInventory` (en `test:unit`).

## Telemedicina (F-008, 29-12-2026, rama `rediseno`)

Ver D-329. Migración `20261230090000_videollamada`: dos columnas de texto opcionales, no borra nada. **Falta aplicarla en producción antes de publicar.**

- **Clínica:** «Por videollamada» al agendar o reprogramar (plan Plus y Total). El panel de la cita tiene «Entrar» y «Copiar mensaje», y la grilla muestra una cámara.
- **Profesional:** guarda su enlace en Mi cuenta (o administración, en Equipo) y entra desde la consulta.
- **Paciente:** recibe el enlace al agendar por correo y en el recordatorio. Lo ve en la página de su cita y en el portal hasta 30 minutos después del término.
- **Visto en el navegador:** guardar el enlace, agendar, panel, página del paciente en celular, Mi cuenta y consulta.
- **Pruebas:** `videoCall` (en `test:unit`) y `npm run test:videollamada` (base local).
- **Sin probar:** un correo real, y la tarjeta del portal con sesión de paciente (solo tipos).

## Salas y equipos en la reserva por internet (F-011, 29-12-2026, rama `rediseno`)

Ver D-330. Sin cambios en la base.

- **Reserva, portal y cambio de hora:** toman o revisan los equipos y salas que pide el tratamiento.
- **Corregido de paso:** al reservar, cambiar la hora o tomar un cupo de la lista de espera, el box se elegía sin mirar las sesiones grupales; en el cambio de hora tampoco se miraban eventos ni mantención. Podían quedar dos actividades en el mismo box.
- **Pruebas:** `npm run test:reserva-equipos` (base local, sede propia). `selfService`, `waitlist` y `resources` no corren en esta base: usan la sede `seed_cm_clinic_centro`, que aquí no existe.

## Calendario de redes sociales (F-047) · 2026-12-29

- **Hecho:** CRM › Campañas › Redes sociales. Mes a la vista en computador y lista por día en celular; ideas sin fecha; «Falta publicar» arriba. Panel con redes, texto con su tope, imagen de la biblioteca, día y hora, «Copiar texto», abrir la red, «Ya la publiqué», deshacer y «Repetir otro día». Si la reserva por internet está encendida, agrega el enlace para reservar.
- **Recordatorio:** regla de tareas «Publicación para hoy»; se cierra sola al publicar o cambiar de día y se puede apagar en Tareas.
- **BD:** migración aditiva `20261230100000_redes_sociales` (una tabla). Aplicada solo en local.
- **Probado:** `tests/socialPosts.test.ts` (en `test:unit`) y `npm run test:redes` (permisos, otra sede, tareas). En el navegador, en computador y celular, con la cuenta de administración local.
- **Sin probar:** subir una imagen (usa Cloudinary, igual que los correos).
- **Falta:** publicar solo en Instagram y Facebook, que depende de la aprobación de Meta.
- **Reserva por internet (F-011):** revisado en el navegador que un motivo con su equipo ocupado sale como «no disponible a esta hora» y a otra hora se puede elegir.

## Letra de los documentos y fotos del iPhone (F-007 y PA14) · 2026-12-29

- **Documentos:** recetas, consentimientos, presupuestos, órdenes y plantillas muestran «≥», «→», griego, cirílico y cualquier acento latino (D-332).
- **Corregido de paso:** la ficha y el resumen del paciente en PDF se escribían sin convertir esos símbolos y podían salir ilegibles.
- **Fotos HEIC:** se suben como cualquier otra (D-333). La muestra de `tests/fixtures/imagenes/iphone.heic` es propia, con la forma de una real: mosaico, giro y fecha.
- **Pruebas:** `tests/pdfFont.test.ts` y `tests/heicPhoto.test.ts`, en `test:unit`.
- **Visto en el navegador** (compilación de producción, base local): subir la HEIC, guardarla y verla en la ficha; resumen y ficha en PDF con símbolos. Se confirmó que la letra viaja en el despliegue.
- **Corregido de paso:** al subir una foto vertical, el recuadro mostraba solo la parte de arriba; lo mismo podía pasar con un logo alto en Configuración (este último no se revisó en pantalla).
- **Sin probar:** una foto sacada con un iPhone de verdad.
