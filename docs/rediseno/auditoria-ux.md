# Auditoría de intuitividad de Zensya (Fase 0)

Sesión 1 · 2026-11-11 · rama `rediseno` (código igual a `main` al 2026-11-03).

## Cómo se hizo

- Un subagente levantó la app (`next start` sobre el build de producción, Postgres local con datos de prueba) y la recorrió con Playwright: **10 recorridos** (Secretaria, Profesional y Administrador de sede con datos, los tres con una sede vacía, los tres en celular 390×844 y el super admin), **38 pantallas por rol** y **363 capturas**, más los flujos de la secretaria hechos de verdad (agendar, confirmar, cobrar, caja del día). El subagente se quedó sin cuota dos veces antes de escribir el informe; el análisis de sus capturas y las pruebas que faltaban (lectura por API con cada rol, estados cargando y error) las terminó la sesión principal.
- Cuentas usadas: las de `README-USUARIOS-PRUEBAS.md` (sedes vacías) y las de `docs/CUENTAS-DE-PRUEBA.md` (sede "MediGest Centro", con 23 pacientes activos y 300 citas).
- Las capturas no se subieron al repo (son datos de prueba). Cada hallazgo cita lo que se vio en pantalla o el archivo y línea del código.
- No se probó: IA (Gemini no disponible), chat interno y bandeja de mensajes con datos (no hay MongoDB), envío de correos, carga de imágenes. Ver sección 8.

## 1. Mapa actual

### 1.1 Menú lateral tal como lo ve cada rol

El menú tiene dos grupos con nombres que no dicen nada: **"ESCRITORIOS"** y **"PAGINAS"** (`src/presentation/common/Sidebar.tsx:45-135`).

| Secretaria (9 ítems) | Profesional (10 ítems) | Administrador de sede (10 ítems) |
|---|---|---|
| Vista General | Vista General | Vista General |
| Agenda | Agenda | Agenda |
| CRM | Portal paciente | CRM |
| Historial paciente | Cita clinica | Historial paciente |
| Portal paciente | Asistente IA | Seguimiento |
| Notificaciones | Mi boleta | Portal paciente |
| Mi perfil | Notificaciones | Notificaciones |
| Mensajeria interna | Mi perfil | Mi perfil |
| Configuracion | Mensajeria interna | Mensajeria interna |
| | Configuracion | Configuracion |

Abajo, para todos: "Mi Clinica" (lleva a `/clinic-dashboard`), "Cambiar sede" (solo si tiene más de una) y "Cerrar sesion". A la derecha hay un panel fijo de "Notificaciones" de unos 290 px en todas las pantallas.

**Lo que el Administrador no tiene en su menú** y solo alcanza desde las tarjetas de "Mi Clinica" o desde Configuración: Usuarios, Boxes, Tratamientos, Plantillas, Liquidaciones y Vacaciones.

### 1.2 Todas las pantallas

"Por URL" = qué pasa si la persona escribe la dirección aunque no esté en su menú. S = Secretaria, P = Profesional, A = Administrador de sede.

| Ruta | Título que muestra | Qué es | En el menú de | Por URL |
|---|---|---|---|---|
| `/dashboard` | "Hola, [nombre]" · "Panel Doctor" | Inicio del profesional | P | S → `/dashboard/secretary`; A → `/clinic-dashboard` |
| `/dashboard/secretary` | "Recepción" | Inicio de la secretaria: sala de espera, citas de hoy, caja | S | P y A redirigidos |
| `/dashboard/admin` | "Resumen" (plataforma) | Consola del super admin sin barra lateral | nadie | **A entra y ve "Acceso denegado"** con el menú del super admin |
| `/clinic-dashboard` | "Mi clínica · Santiago" | Tarjetas con conteos y enlaces a módulos | todos ("Mi Clinica") | **Entran los tres roles** |
| `/agenda` | "Calendario" | Agenda semanal + pestaña "Caja del dia" | S, P, A | — |
| `/appointments/[id]` | "Detalle cita" | Detalle viejo de una cita con sus fichas | nadie (sin enlaces) | Entran los tres |
| `/crm` | "Pipeline" | CRM comercial con pestañas Pipeline, Inbox, Dashboard, Actividades, Contactos | S, A ("CRM") | P → `/agenda` |
| `/leads` | (sin título) | La misma pestaña Pipeline, sin el marco | nadie | Igual que `/crm` |
| `/chat-meta` | "CRM" | Bandeja de WhatsApp, Instagram y Messenger | nadie (se llega desde el CRM) | S y A entran; P redirigido |
| `/chat` | "Mensajes" | Chat entre el personal | todos ("Mensajeria interna") | — |
| `/patients` | "Historial paciente" | Lista de pacientes + pestaña Imagenología | S, A | P → `/agenda` |
| `/patients/[id]` | nombre del paciente | Ficha: datos, consultas, imagenología, tratamiento, fichas clínicas | — | P → `/agenda` |
| `/seguimiento` | "Seguimiento" | Tratamientos, medicación, servicios, métricas y pagos de **toda la sede** | A | **P entra y ve todo**; S redirigida |
| `/clinical-visits` | "Iniciar cita clínica" | Elegir paciente y empezar una atención | P ("Cita clinica") | S y A redirigidos |
| `/consultation/[citaId]` | "CONSULTA CLINICA" | Consola de atención | — (desde la cita, "Ver consulta") | S y A entran en modo lectura (por diseño) |
| `/asistente-ia` | "Asistente IA (prototipo)" | Dictar o escribir notas y recibir un borrador | P | **S y A entran** |
| `/mis-boletas` | "Mi boleta de honorarios" | Boleta del mes del profesional | P ("Mi boleta") | **S y A entran** |
| `/notifications` | "Centro de notificaciones" | Historial de avisos | todos | — |
| `/profile` | — | Redirige a `/configuracion` | todos ("Mi perfil") | — |
| `/configuracion` | "Mi Cuenta" (S, P) / "Configuracion" (A) | S y P: perfil, vacaciones, fichas, liquidaciones. A: Mi Perfil, Clinica, "Contactabilidad & CRM", Seguridad de acceso | todos | — |
| `/usuarios`, `/usuarios/[id]` | "Usuarios" | Personas de la sede, sus permisos; crear, editar, eliminar | nadie | S (tiene permiso `USERS`) y A entran; P → `/agenda` |
| `/gestion-usuarios` | — | Solo redirige (super admin → consola; el resto → inicio) | super admin | — |
| `/doctors`, `/doctors/[id]` | — | Solo redirige a `/usuarios` | nadie | — |
| `/boxes`, `/boxes/[id]` | "Boxes" | Salas de atención | nadie | Solo A |
| `/treatments` | "Tratamientos" | Lista de tratamientos y precios | nadie | P y A entran; S redirigida |
| `/form-templates` | "Plantillas" | Plantillas de informe, consentimiento y certificado | nadie | P y A entran |
| `/liquidaciones` | "Liquidaciones" | Pago mensual por profesional | nadie | Solo A |
| `/vacaciones` | "Vacaciones del equipo" | Límites y solicitudes de todo el equipo | nadie | **Entran los tres**; S ve y puede editar; P ve "Acceso denegado." |
| `/portal-paciente` | (prototipo en un iframe) | Maqueta del portal del paciente | todos | — |
| `/legacy-access` | "Roadmap del proyecto" | Pantalla demo de otro producto ("Clínica Munay") | nadie | Entra cualquiera con sesión |
| `/login`, `/select-clinic`, `/change-password` | — | Entrar, elegir sede, cambiar clave temporal | — | — |
| `/reservar/[key]` | — | Reserva online pública | — | pública |
| `/super-admin/*` (9 pantallas) | "Dashboard", "Clinicas", "Usuarios", "Roles y Permisos", "Acceso a Modulos", "Trials", "Recursos", "Facturacion", "Configuracion" | Consola de la plataforma | super admin | Los demás redirigidos |

Rutas que no existen pero están protegidas en el middleware: `/appointments` (404) y `/formulario-chat` (404).

## 2. Ficha por pantalla

Para cada pantalla: a qué viene la persona, si lo logra en 3 clics, qué está escondido o confuso, y cómo se ven los estados.

| Pantalla (rol) | ¿A qué viene? | ¿3 clics o menos? | Escondido, duplicado o ambiguo | Vacío / cargando / error |
|---|---|---|---|---|
| Inicio "Recepción" (S) | Ver quién llega hoy, marcar llegadas y cobrar | Sí: "Llegó" y "Cobrar" a 1 clic | "Citas de hoy" y "Sala de espera" muestran a las mismas personas dos veces. "Avisos enviados" aparece dos veces y no se entiende. La caja dice "aparecen en la caja de la agenda" (hay que saber que la caja vive ahí). No hay citas sin confirmar, mensajes ni reservas online | Vacío: ceros sin texto que guíe. Cargando: esqueletos. Error: "Error interno · Reintentar" |
| Inicio "Panel Doctor" (P) | Ver sus pacientes de hoy | A medias: muestra **números** (5 citas, ingresos del mes) pero no la lista de pacientes ni el próximo | "+100% vs mes anterior" sin contexto. No hay acceso a la ficha del próximo paciente, ni a dictar, ni fichas sin cerrar | Igual que arriba |
| "Mi clínica" (A, y también S y P) | El Administrador viene a ver cómo va la sede | No: son conteos de módulos (Boxes 4, Tratamientos 6) y enlaces. **No hay ingresos, ocupación ni alertas** | Es la única puerta a Usuarios, Boxes, Tratamientos, Liquidaciones y Vacaciones. La tarjeta "Usuarios" puede llevar a `/gestion-usuarios`, que devuelve al inicio (`ClinicDashboard.tsx:336`) | Error: "Error interno · Reintentar" |
| Agenda (S, A) | Agendar, mover, confirmar, cancelar y cobrar | Agendar: 2 clics + 6 campos. Confirmar: 4 clics. Cancelar: 5 o más. Cobrar: 3 | No hay botón "Nueva cita": hay que saber que se hace clic en un espacio vacío. Con 3 profesionales, las tarjetas de la semana quedan en "S…", "I…", ilegibles. Solo vista semana (el profesional tiene día y semana). Filtros "General / Por box / Por profesional" sin elegir persona. El estado se cambia con un desplegable + "Aplicar"; cancelar es una opción más de ese desplegable. Arriba, 4 números ("En Tratamiento 23", "Progreso diario 20%") que no ayudan a agendar | Vacío: grilla en blanco sin texto. Cargando: esqueletos. **Error: grilla en blanco sin ningún mensaje** |
| Agenda → "Caja del dia" (S, A) | Ver cuánto se cobró, registrar ingresos y egresos, cerrar caja | 2 clics para llegar | Es una pestaña dentro de la Agenda. Muestra pagados/pendientes en total, pero **no la lista de quién falta por cobrar**. No se registra el medio de pago. **"Cierre de caja" no guarda nada** (ver C-02) | — |
| Agenda (P) | Ver su semana | Sí | Dice "Sin edicion de agenda". Falla en silencio una llamada a `/api/users` | — |
| "CRM" (S, A) | Seguir a las personas que preguntaron | Depende | Todo en inglés: Pipeline, Inbox, Dashboard, Kanban, "+ Nuevo Lead", "leads", "conversion". 17 botones sin texto. 3 `<select>` nativos. `/leads` muestra lo mismo sin marco | Cargando: "Cargando pipeline...". **Error: muestra "0 leads" como si estuviera vacío** |
| Bandeja `/chat-meta` (S, A) | Responder WhatsApp e Instagram | No verificable sin MongoDB | Se titula "CRM" y abajo "CRM Chat Meta". Texto interno a la vista: "sin alterar el chat interno actual de ZENSYA H.I.S." | Error: muestra el texto técnico **"MONGODB_URI debe estar definido."** |
| "Mensajeria interna" `/chat` | Hablar con compañeros | No verificable | En el menú se llama "Mensajeria interna" y la pantalla "Mensajes" | Mismo error técnico a la vista |
| "Historial paciente" (S, A) | Buscar un paciente | Sí (buscador y "Ver Perfil Completo") | Se llama "Historial" pero es la lista. Subtítulo "Modulo clinico". Pestaña "Imagenologia" mezclada con la lista | Vacío: bueno ("Agrega el primer paciente de esta sede" + botón). Cargando: "Cargando pacientes...". **Error: muestra "No hay pacientes registrados"**, lo que invita a crear duplicados |
| Ficha del paciente (S, A) | Ver todo de un paciente | A medias | Tiene datos, consultas, imagenología, tratamiento actual y fichas clínicas, pero **pagos y seguimiento están en otra pantalla** y no hay documentos. A la secretaria le fallan dos llamadas (fichas clínicas: acceso denegado) y ve el bloque vacío sin explicación. "Sexo asignado al nacer: male" | — |
| "Seguimiento" (A; P por URL) | Ver tratamientos en curso y pagos pendientes | Sí | Mezcla lo clínico (medicación) con lo económico (pagos) de toda la sede. Es información por paciente que debería estar en su ficha | — |
| "Cita clinica" (P) | Empezar una atención | No está claro | El nombre no dice qué hace. Pide elegir paciente de una lista con **todos** los pacientes de la sede. 2 `<select>` nativos. Texto "Solo Doctor" | — |
| Consulta `/consultation/[id]` (P) | Atender y escribir la ficha | Agenda → cita → "Ver consulta" = 3 clics | Solo se llega desde el detalle de la cita. "19 anos", "male" | — |
| "Asistente IA" (P) | Dictar la ficha | 1 clic | Está **suelto**: no parte de un paciente ni de una cita, y pide "no digas nombres ni RUN". Dice "prototipo" y "MediGest" | — |
| "Mi boleta" (P) | Ver y registrar su boleta del mes | 1 clic | Singular en el menú. Vacío claro: "Aparecera cuando la clinica cierre el mes" | Vacío: bueno |
| Configuración (S, P) | Cambiar sus datos | Sí | Se llama "Configuracion" en el menú y "Mi Cuenta" adentro; "Mi perfil" lleva al mismo lugar. A la secretaria le muestra pestañas "Fichas clinicas" y "Liquidaciones" | — |
| Configuración (A) | Ajustar la sede | No: reserva online = 3 clics bajo un nombre que no lo sugiere | "Contactabilidad & CRM" esconde correos, WhatsApp, redes, IA **y la reserva online**. "Clinica: datos institucionales, boxes y equipo" duplica entradas | — |
| Usuarios (A; S con permiso) | Crear personas y dar accesos | Crear: botón con solo ícono | No está en ningún menú. "Eliminar usuario" visible para la secretaria. Rol "Profesional" aquí, "Doctor" en otras pantallas | — |
| Boxes, Tratamientos, Plantillas (A) | Mantener catálogos | Sí, si se encuentran | Sin menú. Tratamientos: **la lista es la misma para todas las clínicas** (ver C-01) | Vacío de Boxes: "No hay boxes registrados." sin botón evidente |
| Liquidaciones (A) | Calcular y cerrar el pago del mes | Sí | Sin menú. Todo en una sola pantalla densa: porcentajes, tabla, boletas, "Cerrar mes y avisar a profesionales" junto a "Guardar" y "Restablecer" | Error: texto pequeño en línea |
| Vacaciones `/vacaciones` | A: aprobar. S y P: pedir | A: 2 clics desde "Mi Clinica". S y P: lo piden en Configuración → Vacaciones | La ruta `/vacaciones` es la vista del **equipo**; la personal vive en Configuración. Al Profesional le muestra "Acceso denegado." | — |
| Notificaciones | Ver avisos pasados | Sí | Está tres veces: ítem del menú, panel derecho fijo y "Ver bandeja completa". Texto "Feed en tiempo real" | Vacío: aceptable |
| "Portal paciente" | Nada: es una maqueta | — | Ítem del menú para los tres roles que abre un prototipo con datos ficticios | — |
| Login, elegir sede | Entrar | Sí | Dos sedes con el mismo nombre ("MediGest Norte") no se distinguen más que por la ciudad | — |
| Celular (todas) | — | **No se puede usar** | La barra lateral ocupa 240 de 390 px y no se oculta; el contenido queda cortado | — |

## 3. Clics por tarea

| Tarea | Rol | Clics reales hoy | Dónde dudaría alguien nuevo |
|---|---|---|---|
| Agendar una cita | S | 2 + 6 campos (clic en un espacio vacío, llenar, Guardar) | No hay botón "Nueva cita". Los campos solo tienen texto de ayuda adentro (desaparece al escribir). Para un paciente que ya existe hay que escribir su RUN en el primer campo y elegir la sugerencia; nada lo indica (no se verificó si también busca por nombre) |
| Confirmar una cita | S | 4 (cita → "Agendada" → "Confirmada" → "Aplicar") | Nada indica que el estado se cambia en un desplegable ni que hay que apretar "Aplicar" |
| Cancelar una cita | S | 5 o más (cita → estado → "Cancelada" → "Aplicar" → confirmar motivo) | No hay botón "Cancelar cita". Sí pide confirmación, pero **no se puede deshacer** |
| Cobrar una cita | S | 3 desde la Agenda (cita → interruptor "Pagado" → "Aplicar"); "Cobrar" a 1 clic desde Recepción | Un interruptor "Pagado" no parece cobrar. No pregunta medio de pago. No hay comprobante |
| Ver la caja y lo pendiente | S | 2 (Agenda → "Caja del dia") | Hay que saber que la caja está dentro de la Agenda. No hay lista de pendientes |
| Buscar un paciente | S | 2 (Historial paciente → escribir) | El nombre "Historial paciente" |
| Crear un paciente | S | 2 + formulario | — |
| Ver mis pacientes de hoy | P | 1 (Agenda); el inicio solo da el número | No hay lista de hoy en el inicio |
| Abrir la ficha del próximo paciente | P | 3 (Agenda → cita → "Ver consulta") | "Ver consulta" no dice que ahí se atiende |
| Dictar por voz | P | 1, pero sin paciente asociado | El resultado hay que copiarlo a mano a la ficha |
| Ver mis boletas | P | 1 | — |
| Pedir vacaciones | S, P | 3 (Configuracion → Vacaciones → pedir) | Nadie lo buscaría en Configuración |
| Crear un usuario | A | 3 o más ("Mi Clinica" → Usuarios → botón con ícono) | No hay "Usuarios" ni "Equipo" en el menú |
| Ver ingresos del mes | A | **No se puede** | No existe la pantalla para el Administrador de sede |
| Revisar liquidaciones | A | 2 ("Mi Clinica" → Liquidaciones) | Sin menú |
| Activar la reserva online | A | 3 o más (Configuracion → "Contactabilidad & CRM" → Reserva online) | El nombre de la sección |
| Aprobar vacaciones | A | 2 ("Mi Clinica" → Vacaciones) | Sin menú ni aviso de que hay solicitudes |
| Cambiar de sede | todos | 1 ("Cambiar sede") + elegir | Aceptable |

No se hicieron de punta a punta (solo por código y capturas): registrar una atención como Profesional, crear usuario y cerrar un mes como Administrador, y arrastrar citas.

## 4. Los 9 problemas del brief

| # | Problema | Resultado | Evidencia |
|---|---|---|---|
| 1 | La caja diaria está dentro de la Agenda | **Confirmado** | Pestaña "Agenda / Caja del dia" (`src/presentation/agenda/components/DailyCashPanel.tsx`). El inicio de la secretaria lo dice textual: "aparecen en la caja de la agenda". Sí se puede cobrar desde la cita, pero con un interruptor poco claro |
| 2 | "CRM" significa dos cosas | **Confirmado, y es peor**: son tres | `api/crm/*` y `src/server/crm/CrmService.ts` = cobros y caja. `/crm`, `/leads`, `api/leads/*` = comercial. Y `/chat-meta` (mensajes) también se titula "CRM". El permiso `LEADS` se muestra como "CRM" (`src/lib/permissions.ts:6`). Además existe `src/presentation/crm/Crm.tsx` ("Gestion de contactos y cobros") que nadie usa |
| 3 | Rutas duplicadas | **Confirmado** | `/doctors` y `/gestion-usuarios` solo redirigen; `/usuarios` es la real. Hay **4 inicios** (`/dashboard`, `/dashboard/secretary`, `/dashboard/admin`, `/clinic-dashboard`); `/dashboard/admin` está roto para el Administrador de sede. También `/crm` y `/leads` muestran lo mismo |
| 4 | `/asistente-ia` y `/mis-boletas` no están en el menú | **Ya no es así**: están en el menú del Profesional (`Sidebar.tsx:88-103`) | Las que sí están huérfanas: Usuarios, Boxes, Tratamientos, Plantillas, Liquidaciones, Vacaciones, la bandeja de mensajes, `/appointments/[id]` y `/legacy-access` |
| 5 | Vacaciones usa `InternalAlert` y no bloquea la agenda | **Confirmado** | `src/server/vacations/VacationsService.ts:124-270` lee y escribe en `internalAlert`. No hay ninguna mención a vacaciones en `src/server/appointments`, `src/server/booking` ni en la agenda: una persona de vacaciones se puede agendar, también desde la reserva online |
| 6 | Agenda sin vistas día y mes, sin filtros, sin confirmación al cancelar | **Parcial** | Solo semana para secretaria y administrador; el profesional tiene día y semana (`agenda.types.ts:19`); no hay mes. Hay "Por box / Por profesional" pero sin elegir persona ni estado. **Sí** hay confirmación al cancelar (`AgendaViewModel.tsx:1407`), pero escondida tras un desplegable, y no hay deshacer |
| 7 | Falta la ficha completa del paciente | **Parcial** | `/patients/[id]` reúne datos, consultas, imagenología, tratamiento y fichas. Faltan pagos, documentos y el seguimiento (están en otra pantalla) |
| 8 | Quedan `<select>` nativos | **Confirmado: 28 en 14 archivos** | LeadForm (4), LeadFilters (3), FormTemplates (3), SuperAdminDashboard (3), Crm.tsx sin uso (3), StageClosure (2), ClinicalVisits (2), ClinicalRecordForm (2), y 1 en LeadDetailPanel, ProjectsModule, SecretaryDashboard, PublicBooking, CreateClinicModal y SuperAdminClinics. No hay `alert/confirm/prompt` nativos |
| 9 | Seguridad A-01 a A-06 | **Parcial; el reporte no está en el repo** | `docs/qa-documentacion-software/` solo tiene 9 imágenes del documento de onboarding, no los hallazgos. El bug de `requireRole` con 3 argumentos **ya fue corregido** en el commit `f5b4b84` (2026-10-18), junto con usuarios, doctores, `passwordHash`, correo y fichas; falta el test que lo demuestre. Lo que sigue abierto está en la sección 5 |

## 5. Problemas priorizados

### Críticos

| # | Problema | Evidencia | Sesión |
|---|---|---|---|
| C-01 | **Los tratamientos y sus precios son los mismos para todas las clínicas.** El modelo `Treatment` no tiene `clinicId` y el nombre es único en toda la plataforma. Una sede vacía ve los 12 tratamientos de otra clínica, y si alguien edita un precio lo cambia para todos. Rompe la regla "todo filtra por `clinicId`" | `prisma/schema.prisma` (modelo `Treatment`); `src/server/treatments/*` no usa `clinicId`; visto en pantalla con una sede vacía | 4 |
| C-02 | **"Cierre de caja" no hace nada.** Muestra "Caja cerrada correctamente." y vuelve a la agenda, pero no guarda ni bloquea nada. La secretaria cree que cerró | `DailyCashPanel.tsx:275-279` | 3 y 5 |
| C-03 | **Cuando algo falla, la pantalla parece vacía.** Agenda: grilla en blanco sin mensaje. Pacientes: "No hay pacientes registrados · Agrega el primer paciente". CRM: "0 leads". Con un problema de conexión, la secretaria creería que se borró todo o crearía pacientes duplicados. Lo mismo hizo que el menú lateral saliera vacío cuando falló `/api/profile/me` | Prueba devolviendo error 500 en las APIs; `AgendaViewModel.tsx:240-311` (bloques `catch` vacíos) | 2 (componente de error) y 5-6 |
| C-04 | **En el celular no se puede usar.** La barra lateral ocupa 240 de 390 px y no se pliega sola | Capturas a 390×844 de los tres roles | 3 |
| C-05 | **El Administrador no tiene dónde ver cómo va su sede.** Su inicio son conteos de módulos; `api/dashboard/admin` solo responde al super admin; `/dashboard/admin` le muestra "Acceso denegado" | `src/app/api/dashboard/admin/route.ts:8-9` | 3 y 6 |
| C-06 | **El menú no muestra la mitad del trabajo del Administrador** (Usuarios, Boxes, Tratamientos, Plantillas, Liquidaciones, Vacaciones) | Menú real por rol (sección 1.1) | 3 |
| C-07 | **La caja está escondida y no tiene lista de pendientes ni medio de pago.** `PaymentHistory` y `CashMovement` no guardan si fue efectivo, tarjeta o transferencia, así que la caja no se puede cuadrar | `prisma/schema.prisma` (ambos modelos); pantalla "Caja del dia" | 3 y 5 |

### Altos

| # | Problema | Evidencia | Sesión |
|---|---|---|---|
| A-N1 | **Pantallas que cualquiera abre por URL**: `/clinic-dashboard`, `/asistente-ia`, `/mis-boletas`, `/vacaciones`, `/legacy-access`, `/appointments/[id]`. El middleware no tiene regla para ellas; `api/clinic-dashboard` no valida rol | `src/middleware.ts` (sin reglas); `src/app/api/clinic-dashboard/route.ts` | 4 |
| A-N2 | **El Profesional ve el seguimiento de toda la sede, incluidos pagos pendientes**, aunque el menú lo esconde. El menú pide el permiso `SEGUIMIENTO` y la API pide `TREATMENTS` | `src/app/api/seguimiento/route.ts:8` | 4 |
| A-N3 | **Las APIs devuelven datos del personal que la pantalla no necesita**: `api/patients/[id]` y `api/doctors` entregan de cada profesional el correo, RUT personal, URL de la firma, permisos, estado y último ingreso | Respuesta real con sesión de secretaria | 4 |
| A-N4 | **Quien tenga el permiso `USERS` (por ejemplo la Secretaria de prueba) ve "Eliminar usuario" y administra las vacaciones del equipo.** Eliminar personas y dar permisos son acciones delicadas que deberían exigir Administrador; falta un test que confirme qué acepta hoy la API | `src/app/api/vacations/team/route.ts:19-55`; "Eliminar usuario" visible en `/usuarios/[id]` | 4 |
| A-N5 | **El Profesional puede leer la lista completa de pacientes de la sede** (`api/patients`), no solo los suyos. Decidir si es lo mínimo necesario; hoy ningún acceso de lectura queda en `AuditLog` | Respuesta real con sesión de profesional | 4 y 8 |
| A-N6 | **Los rechazos devuelven 400** en vez de 401/403, y los mensajes técnicos llegan a la pantalla ("MONGODB_URI debe estar definido.", "Acceso denegado.") | Matriz de APIs por rol; `src/lib/mongodb.ts:15` | 4 |
| A-N7 | **El esquema de la base no coincide con las migraciones.** `TeamCategory`, `UserProfile.teamCategoryId` y `EmailTemplate` están en `schema.prisma` sin migración; una base nueva queda con el menú vacío y la agenda sin citas. Además la migración `20260515130000_clinic_branding` repite columnas y falla en una base limpia | `prisma migrate diff`; error P3018 | 4 |
| A-N8 | **Agenda ilegible con varios profesionales** y sin botón para agendar | Captura de la semana: tarjetas "S…", "I…" | 5 |
| A-N9 | **Confirmar y cancelar son un desplegable + "Aplicar"**; cancelar no se puede deshacer | Modal "Detalle actividad" | 5 |
| A-N10 | **Todo el CRM comercial está en inglés** y con 17 botones sin texto | `CrmDesktop.tsx:26-30` | 6 |
| A-N11 | **El dictado por voz no está conectado a la ficha**: es una pantalla suelta marcada "prototipo" | `/asistente-ia` | 6 |
| A-N12 | **El inicio del Profesional solo muestra números**, no sus pacientes ni el próximo | `/dashboard` | 3 |
| A-N13 | **No hay modo oscuro** (0 clases `dark:`) y el foco de teclado casi no se ve (10 usos de `focus-visible` en todo `src`) | Conteo en `src/` | 2 |

### Medios

| # | Problema | Evidencia |
|---|---|---|
| M-01 | Tres nombres de marca a la vista: "MediGest", "Medigest", "ZENSYA H.I.S.". El `<html>` dice `lang="en"` | `src/app/layout.tsx:28`; textos en pantalla |
| M-02 | Textos sin tildes ni eñes ("Configuracion", "Mensajeria", "19 anos") | Menú y pantallas |
| M-03 | Valores técnicos a la vista: "Estado: COMPLETED", "male", "Seed CM -" | `/appointments/[id]`, ficha del paciente |
| M-04 | Grupos del menú "ESCRITORIOS" y "PAGINAS" | `Sidebar.tsx` |
| M-05 | Notificaciones en tres lugares; el panel derecho fijo quita 290 px a todas las pantallas | `src/app/(app)/layout.tsx` |
| M-06 | "Mi perfil" y "Configuracion" llevan al mismo lugar; "Mi Clinica" es un tercer inicio | Menú |
| M-07 | Formulario de cita sin etiquetas (solo texto de ayuda dentro del campo); el paciente existente se busca solo escribiendo el RUN, sin que nada lo indique | Modal "Agendar cita médica" |
| M-08 | "Recepción" repite la misma lista dos veces y muestra dos veces "Avisos enviados" | Inicio de la secretaria |
| M-09 | Dos sedes con el mismo nombre no se distinguen al elegir sede | Datos de prueba "MediGest Norte" |
| M-10 | `/legacy-access` muestra una maqueta de otro producto con datos de ejemplo | `/legacy-access` |
| M-11 | Liquidaciones en una sola pantalla densa, con "Cerrar mes y avisar" al lado de "Guardar" | `/liquidaciones` |
| M-12 | Color `#19b3bc` escrito a mano en 271 lugares (no hay tokens) | Conteo en `src/` |
| M-13 | Código muerto: `src/presentation/crm/Crm.tsx`, rutas `/appointments` y `/formulario-chat` en el middleware | `src/middleware.ts` |

## 6. Renombres propuestos

Regla: el nombre dice qué es o qué hace, y lo entiende alguien de 60 años. La lista definitiva con rutas está en `arquitectura.md`.

| Hoy | Por qué confunde | Nuevo |
|---|---|---|
| Vista General / Mi Clinica / Panel Doctor / Recepción | Cuatro nombres para "mi pantalla de entrada" | **Inicio** |
| Caja del dia (pestaña de la Agenda) | Escondida | **Caja** (ítem propio) |
| CRM / Pipeline / leads | Jerga, y además significa tres cosas | **Interesados** |
| Inbox / CRM Chat Meta / Meta inbox | Jerga; "Meta" no le dice nada a una secretaria | **Mensajes** |
| Mensajeria interna / Mensajes | Se confunde con los mensajes de pacientes | **Chat del equipo** |
| Historial paciente | Es la lista, no un historial | **Pacientes** |
| Ver Perfil Completo | — | **Ver ficha** |
| Seguimiento | No dice de qué | Pestañas **Tratamientos** y **Pagos** de la ficha |
| Cita clinica / Iniciar cita clínica / Consulta clinica / Ver consulta | Cuatro nombres para atender | **Atenciones** · botón **Atender** |
| Asistente IA (prototipo) | No dice para qué sirve | **Dictado por voz** |
| Mi boleta | Hay más de una | **Mis boletas** |
| Usuarios / Gestionar usuarios / doctores · staff | Tres nombres | **Equipo** |
| Doctor / Profesional | Dos nombres para el mismo rol | **Profesional** |
| Configuracion (para quien no es admin) / Mi perfil / Mi Cuenta | Tres nombres | **Mi cuenta** |
| Contactabilidad & CRM | No dice que ahí está la reserva online | Secciones separadas: **Reserva online**, **Correos**, **WhatsApp y redes** |
| Plantillas | ¿De qué? | **Plantillas de ficha** |
| Tratamientos | Es el catálogo con precios | **Tratamientos y precios** |
| Centro de notificaciones / Feed en tiempo real | Jerga | **Notificaciones** |
| Detalle actividad | Es una cita | **Cita de [paciente]** |
| Estado "Agendada" + "Aplicar" | No dice qué hacer | Botones **Confirmar**, **Llegó**, **Atender**, **Cobrar**, **Cancelar** |
| Interruptor "Pagado" | No parece cobrar | Botón **Cobrar** con monto y medio de pago |
| + Nuevo Lead | Inglés | **Agregar interesado** |
| Kanban / Tabla | Jerga | **Tablero** / **Lista** |
| Cambiar sede / Mi Clinica | — | **Selector de sede** arriba, con el nombre de la sede |
| ESCRITORIOS / PAGINAS | No significan nada | Sin título, y **Administración** para el segundo grupo |
| MediGest / Medigest / ZENSYA H.I.S. | Tres marcas | **Zensya** |

## 7. Nueva arquitectura de información por rol (resumen)

El detalle (rutas, permisos, contadores, inicios y redirecciones) está en `arquitectura.md`.

- **Secretaria**: Inicio · Agenda · Caja · Pacientes · Tareas · Mensajes · Interesados · Chat del equipo.
- **Profesional**: Inicio · Mi agenda · Atenciones · Dictado por voz · (Pacientes, si tiene permiso) · Tareas · Mis boletas · Chat del equipo.
- **Administrador**: lo de la Secretaria + grupo Administración: Reportes · Liquidaciones · Equipo · Configuración (dentro: Boxes, Tratamientos y precios, Reserva online, Correos, Perfiles y permisos, Reglas de tareas).
- **Todos**: buscador `Ctrl/⌘ + K`, selector de sede arriba, menú de la persona abajo (Mi cuenta, Mis vacaciones, Notificaciones, tema, cerrar sesión), y en el celular una barra inferior de 4 accesos + "Más".

## 8. Lo que no se pudo verificar

| Qué | Por qué |
|---|---|
| Hallazgos A-02 a A-06 y B-11 tal como los describe el reporte QA | El reporte no está en el repo (solo se citan en `docs/IA-MODULOS.md` y `docs/BOLETAS-HONORARIOS.md`) |
| Bandeja de mensajes y chat del equipo con datos | No hay MongoDB en el entorno |
| Voz a borrador, respuestas sugeridas, análisis de leads | Gemini no disponible (regla: no probar ni simular) |
| Correos, carga de imágenes y logos | Sin SMTP ni Cloudinary |
| Registrar una atención completa, crear usuario, cerrar un mes, arrastrar citas | El subagente se quedó sin cuota antes; se revisaron por código y capturas |
| Reserva online pública `/reservar/[key]` | Requiere activarla en Configuración; no se alcanzó a probar |
| Navegación solo con teclado y lectores de pantalla | No se alcanzó; solo el conteo de `focus-visible` y `aria-label` |
| Landing `zensya.cl` y plantillas de referencia | Corresponden a la sesión 2 |
