# QA final · Sesión 10

**Fecha:** 13 nov 2026 (la app marca "jueves 12 de noviembre" por la zona horaria).
**Cómo se probó:** Playwright + Chromium contra http://localhost:3000 (build de producción), como usuario nuevo y poco técnico.
- Cuentas: Secretaria (Camila, sede Centro), Profesional (Emilia), Administrador (Sofía, Centro y Norte), Contador (Rodrigo, perfil creado con el asistente) y, para estados vacíos, Secretaria y Profesional de la sede "MediGest Central".
- Pantallas: escritorio 1440×900 y celular 390×844 (27 pantallas revisadas sin desborde horizontal).
- Modo oscuro: la app del personal no tiene botón para activarlo (ver QA-09). Se forzó `data-theme="dark"` y se midió contraste en 18 pantallas.
- Clics: se cuentan desde Inicio, sin contar el tecleo. Las horas corridas del seed no se reportan (problema conocido).
- No se corrió build, migraciones ni seeds; no se tocó código.

## Resumen

- **Crítico: 0.** No hay fuga de datos clínicos ni entre sedes. Secretaria y Contador reciben "No tienes acceso" o 403 en historia clínica y atenciones; el Administrador en Norte recibe 404 en pacientes y citas de Centro.
- **Alto: 6.** El Contador no puede cobrar ni abrir Liquidaciones, el Profesional no tiene cómo ver la historia de un paciente, el Chat del equipo muestra un texto técnico, el Administrador no ve "Equipo" ni "Configuración" sin desplazar el menú, y "Agregar persona" falla con un mensaje poco claro.
- **Medio: 11**, **Bajo: 10**. Casi todo son textos (tildes, inglés, nombres), avisos que tapan botones y mensajes poco claros.
- Lo cotidiano funciona y es corto: agendar 10 clics, llegada 3, cobrar 6, agregar paciente 3, aprobar vacaciones 2, cerrar una consulta 5.

## Tareas por rol

### Secretaria

| # | Tarea | Clics | ¿Lo logró? | Dónde dudaría |
|---|-------|-------|-----------|---------------|
| 1 | Agendar una cita | 10 (Agenda, Agendar cita, paciente, profesional ×2, box ×2, hora ×2, Agendar) | Sí | La lista de horas no marca las ocupadas; el choque dice solo "Conflicto de cita" (QA-14). Tras agendar a otro día la agenda queda en el día anterior. |
| 2 | Confirmar una cita | 3 si es hoy (Agenda, cita, Confirmar cita); 11 si es otro día (8 flechas, ver QA-15) | Sí | El aviso verde confirma bien, pero tapa el botón siguiente (QA-08). |
| 3 | Marcar llegada | 3 (Agenda, cita, "Llegó") | Sí | Tras "Llegó" el botón destacado sigue siendo "Confirmar cita" (QA-21). |
| 4 | Cobrar | 6 (Agenda, cita, Cobrar, tratamiento ×2, Cobrar) | Sí | El monto se completa solo (bien). La lista de tratamientos es larga y sin buscador. |
| 5 | Buscar un paciente | 1 tecla (Ctrl+K) + escribir + Enter; o 2 clics por Pacientes | Sí | Ninguna. Es lo mejor de la app. |
| 6 | Agregar paciente | 3 (Pacientes, Agregar paciente, Agregar) | Sí | Ninguna; los errores salen en rojo y claros. |
| 7 | Ver la agenda de mañana | 2 (Agenda, flecha ">") | Sí | No hay selector de fecha: para un día lejano se hacen muchas flechas (QA-15). |
| 8 | Reprogramar | Cita + "Mover o cambiar" + fecha + Guardar cambios | Sí | El nombre "Mover o cambiar" no dice reprogramar (QA-22). El aviso tapa "Guardar cambios". |
| 9 | Cancelar | Cita + "Cancelar cita…" + "Cancelar la cita" | Sí | Bien: pregunta el motivo y avisa que la hora queda libre. El aviso vuelve a tapar el botón rojo. |
| 10 | Ver lo pendiente / tareas | 1 (Tareas); crear tarea: escribir + Enter | Sí | "Cobros 16" en Tareas no cuadra con "9/10 por cobrar" en Caja (QA-23). |

### Profesional

| # | Tarea | Clics | ¿Lo logró? | Dónde dudaría |
|---|-------|-------|-----------|---------------|
| 1 | Ver su próximo paciente | 0 (Inicio lo muestra) | Sí | En Atenciones dice "No te quedan pacientes por atender hoy" con 5 botones "Atender" debajo (QA-10). |
| 2 | Atender | 2 (Atender, Iniciar consulta) | Sí | La primera caja de texto es "Alergias", no el motivo de consulta; un usuario nuevo escribe ahí. |
| 3 | Ver ficha / historia de un paciente | no logrado | No | No hay pantalla para eso (QA-03). |
| 4 | Cerrar ficha | 5 (Cierre, Cerrar consulta, Confirmar cierre, más Atender + Iniciar) | Sí | Pide confirmar dos veces (bien). Termina con "Sin diagnóstico registrado" en amarillo, claro. |
| 5 | Ver su agenda | 1 ("Mi agenda") | Sí | Ninguna. |
| 6 | Pedir vacaciones | 4 (menú de usuario, Mis vacaciones, pestaña Vacaciones, fechas + Pedir) | Sí | "Mis vacaciones" cae en la pestaña Perfil, hay que ir a Vacaciones (QA-16). |
| 7 | Dictar por voz | 1 (menú) | Se vio la pantalla (Gemini no disponible, no se probó) | Texto claro. |
| 8 | Ver sus boletas | 1 | Sí (vacío) | Faltan tildes (QA-12). |
| 9 | Ver sus notificaciones | 1 (campana) | Sí | Ninguna. |
| 10 | Buscar un paciente (Ctrl+K) | 1 tecla + Enter | Parcial | Enter abre la consulta futura, no la ficha (QA-03). |

### Administrador

| # | Tarea | Clics | ¿Lo logró? | Dónde dudaría |
|---|-------|-------|-----------|---------------|
| 1 | Ver cómo va la sede | 0 (Inicio con cifras) | Sí | Muy claro. |
| 2 | Aprobar vacaciones | 2 (chip "1 solicitud de vacaciones", Aprobar) | Sí | Ninguna. |
| 3 | Agregar persona al equipo | 3 (Equipo, Agregar persona, Guardar) | No | "No se pudo enviar el correo." y no se crea el usuario (QA-06). El botón dice "Agregar persona" pero el formulario "Nuevo usuario". |
| 4 | Crear perfil | 3 para abrir el asistente + 7 pasos | Se abrió y se leyó, no se guardó | Asistente claro; plantillas listas ayudan. |
| 5 | Ir a Equipo / Configuración | sin ver el enlace | Con scroll | Quedan tapados por el widget del menú (QA-05). |
| 6 | Liquidaciones | 1 | Sí (asistente de 4 pasos) | Claro. |
| 7 | Reportes | 1 | Sí | Claro. |
| 8 | Tratamientos y precios | Configuración + tarjeta | Sí | Depende de encontrar Configuración (QA-05). |
| 9 | Cambiar de sede | 2 (selector de sede, Norte) | Sí | Ninguna. |
| 10 | Ver cobros pendientes | 1 (chip "10 por cobrar") | Sí | Ninguna. |

### Contador

| # | Tarea | Clics | ¿Lo logró? | Dónde dudaría |
|---|-------|-------|-----------|---------------|
| 1 | Caja del día | 1 (Caja) | Sí | Claro; el aviso "Caja cerrada… vuelve a cerrar" se entiende. |
| 2 | Cobrar una cita | 2 | **No** | "No pudimos abrir esta cita. Puede ser la conexión a internet" (QA-01). |
| 3 | Ver reportes | 1 | Sí | Claro. |
| 4 | Liquidaciones | 1 | **No** | Vuelve a Inicio sin decir nada (QA-02). |
| 5 | Ingreso / Egreso manual | 2 | Solo se vieron los botones (no se registró) | – |
| 6 | Ver tareas de cobro | 1 | Sí | – |
| 7 | Boletas | no hay entrada | No aplica a este perfil | El perfil se describe con "boletas" pero no hay pantalla. |
| 8 | Buscar paciente | – | Bloqueado a propósito | OK (sin acceso clínico). |
| 9 | Ver historia clínica | – | Bloqueado | OK (403 y "No tienes acceso"). |
| 10 | Inicio | 0 | Sí | Gran hueco vacío a la izquierda (QA-26). |

## Problemas priorizados

| ID | Prioridad | Rol | Pantalla / ruta | Problema | Cómo reproducir | Sugerencia |
|----|-----------|-----|-----------------|----------|-----------------|------------|
| QA-01 | Alto | Contador | `/caja` > Cobrar | El panel de cobro dice "No pudimos abrir esta cita. Puede ser la conexión a internet" y nunca abre. El Contador no puede cobrar. Reintentar no sirve. | Entrar como Contador, Caja, clic en "Cobrar" de cualquier fila. Causa: `GET /api/appointments/<id>` responde 403 al Contador. | Que el panel de cobro cargue solo lo que el Contador puede ver (monto, tratamiento, paciente) o, si no corresponde, ocultar "Cobrar" y explicar. Nunca culpar a internet por un 403. |
| QA-02 | Alto | Contador | Menú "Liquidaciones" > `/liquidaciones` | Hacer clic en "Liquidaciones" devuelve a Inicio sin mensaje (el perfil Contador dice incluir Liquidaciones). | Entrar como Contador y hacer clic en Liquidaciones del menú. | Dar acceso al perfil, o quitar el enlace; si no hay permiso, ir a "No tienes acceso" como las otras rutas. |
| QA-03 | Alto | Profesional | `/pacientes/<id>` (sin acceso), Ctrl+K, "Ver ficha" en Atenciones | El Profesional no puede ver la historia/ficha de un paciente. "Ver ficha" de una cita atendida abre "Iniciar consulta"; Ctrl+K sobre un paciente abre su próxima consulta, rotulada "HOY" aunque sea el 26 nov. La pantalla dice "Sin registro clínico" aunque ya se cerró y firmó una consulta ("1 atenciones previas"). En la consulta, la pestaña "Ficha clínica" solo muestra fichas de esa cita. | Profesional > Atenciones > "Ver ficha" en una cita atendida; o Ctrl+K "Jorq" + Enter; o ir a `/pacientes/seed_cm_pat_ctro_18`. | Dar al Profesional una vista de solo lectura de la historia de sus pacientes (con registro en AuditLog), y que "Ver ficha" abra eso. Corregir "Sin registro clínico" y el rótulo "HOY". |
| QA-04 | Alto | Todos | `/chat` | Franja roja con texto técnico "MONGODB_URI debe estar definido." sobre una pantalla vacía. (Mensajes sí muestra un error entendible.) | Abrir "Chat del equipo" con cualquier rol. | Mostrar un error amable como en Mensajes ("No pudimos abrir el chat. Prueba de nuevo en unos minutos") y no exponer nombres de variables. |
| QA-05 | Alto | Administrador | Menú lateral (pantalla 1440×900 o más baja) | "Equipo" y "Configuración" quedan debajo del cuadro "Atendidos hoy / Caja del día"; solo se ven "Reportes" y "Liquidaciones". Nada indica que el menú se desplaza. En pantallas de ~680 px de alto el cuadro desaparece y el menú queda cortado igual. | Entrar como Administrador a 1440×900 y mirar el grupo "Administración". | Fijar los enlaces de administración sobre el cuadro, o pasar el cuadro dentro del área desplazable; agregar indicador de scroll. |
| QA-06 | Alto | Administrador | `/equipo` > Agregar persona > Guardar | Sale "No se pudo enviar el correo." al fondo del formulario (fuera de la vista), no se crea el usuario y no dice si quedó creado ni qué hacer. En este entorno no hay correo, pero el texto no ayuda a nadie. | Equipo > Agregar persona, llenar nombre, apellido, correo y RUN > Guardar. | Decir "No pudimos enviar el correo. La persona NO se creó / se creó, pero hay que enviarle la clave" y mostrar el aviso junto al botón Guardar. |
| QA-07 | Medio | Todos | Cuenta del Administrador en sede Norte, campana | Estando en "MediGest Norte" el panel de notificaciones muestra "Paciente: Alonso Jorquera Rojas" (de Centro). Pantallas y API sí están aisladas. | Como admin hacer acciones en Centro, cambiar a Norte, abrir la campana. | Filtrar notificaciones por la sede activa (mínimo acceso, Ley 19.628). |
| QA-08 | Medio | Secretaria, Profesional | Panel de cita (Mover, Cancelar) | Después de otra acción, el aviso verde (~6 s) queda justo sobre el botón principal del panel ("Guardar cambios", "Cancelar la cita") y no deja hacer clic. | Confirmar una cita y enseguida "Mover o cambiar": el botón queda tapado. | Subir el aviso, o ubicarlo arriba, o descartarlo al abrir otro panel. |
| QA-09 | Medio | Personal | Toda la app | No existe botón de modo oscuro en el menú ni en el menú de usuario; no sigue el modo del sistema (el botón solo existe en portal/showcase). Forzado a oscuro se ve bien, salvo QA-24. | Buscar "Modo oscuro" en cualquier rol; con colorScheme dark la app sigue clara. | Agregar el interruptor al menú de usuario y a "Más" en celular. |
| QA-10 | Medio | Profesional | `/atenciones` | Dice "No te quedan pacientes por atender hoy. Aprovecha de cerrar las fichas…" con 5 pacientes "Atrasado" y botón "Atender" justo abajo. | Entrar como Profesional (con citas atrasadas). | Contar los atrasados como pendientes; el mensaje vacío solo cuando no haya ninguno. |
| QA-11 | Medio | Todos | Consulta (`/atenciones/<id>`), Chat, Reservar, Boletas, Notificaciones, Configuración | Tildes y ñ faltantes y un texto en inglés: "CONSULTA CLINICA", "SESION", "Atencion puntual", "Recepcion", "Diagnostico", "Examen fisico", "Proximo control", "Cobro de la atencion", "36 anos", "female"; Chat: "mas", "aqui", "En linea"; Reservar: "Cuentanos", "sabado", "Telefono", "confirmacion"; Boletas: "numero", "Aparecera"; Notificaciones: "Se libero", "cancelacion". Fechas: "Viernes, 13 De Noviembre". | Abrir una consulta; `/chat`; `/reservar/prueba-centro`. | Revisar textos en español de Chile con tildes; traducir el sexo ("Femenino"); minúscula en "de". |
| QA-12 | Medio | Todos | Configuración > Perfil, menú lateral | El rol se ve distinto en cada lugar: "SECRETARY", "DOCTOR" (Perfil) vs "Secretaria", "Profesional" (menú). | Configuración > Perfil, campo Rol. | Usar el mismo nombre en español. |
| QA-13 | Medio | Contador | Menú de usuario, Equipo | El Contador (perfil creado con el asistente) aparece como "Secretaria" en el menú y en Equipo. | Entrar como Contador; ver abajo a la izquierda. | Mostrar el nombre del perfil ("Contador") en vez del rol base. |
| QA-14 | Medio | Secretaria | Agendar cita | Si el horario choca sale "Ese horario ya está ocupado: Conflicto de cita." sin decir si es el profesional, el box o el paciente; la lista de horas no marca las ocupadas. | Agendar a Emilia, Box A, 14-nov a las 08:45. | Marcar horas ocupadas y decir "Emilia ya tiene una cita a esa hora". |
| QA-15 | Medio | Secretaria | Agenda | No hay selector de fecha: para ir a una fecha lejana hay que apretar la flecha muchas veces (8 para llegar al 20-nov). Clic en el título no hace nada. | Agenda > intentar ir al 20-nov. | Agregar calendario al tocar la fecha. |
| QA-16 | Medio | Profesional, Secretaria | Menú de usuario > Mis vacaciones | Cae en la pestaña "Perfil" y hay que buscar "Vacaciones". "Configuración" no está en el menú del Profesional. | Menú de usuario > Mis vacaciones. | Abrir directo en la pestaña Vacaciones. |
| QA-17 | Medio | Secretaria | `/equipo` | La Secretaria ve el listado del equipo con RUN y cantidad de permisos del personal. Puede ser más de lo necesario. | Secretaria > Equipo. | Mostrar solo nombre y cargo, o pedir el permiso. |
| QA-18 | Bajo | Profesional | Consulta | La primera caja de texto es "Alergias", no el motivo; la gente escribe ahí. | Atender > primera caja. | Poner "Motivo de consulta" primero. |
| QA-19 | Bajo | Profesional | Consulta | "1 atenciones previas" (concordancia) y hora "09:00 p. m." en una app que usa 24 h. | Abrir una consulta. | "1 atención previa"; usar 24 h. |
| QA-20 | Bajo | Administrador | `/equipo` | Botón "Agregar persona" abre "Nuevo usuario"; columna "Fecha" no dice de qué. | Equipo. | Un solo nombre; columna "Desde". |
| QA-21 | Bajo | Secretaria | Panel de cita | Tras "Llegó", el botón destacado sigue siendo "Confirmar cita". | Marcar llegada. | Ocultarlo o pasar a "Cobrar". |
| QA-22 | Bajo | Secretaria | Panel de cita | "Mover o cambiar" no dice reprogramar. | Panel de cita. | "Reprogramar". |
| QA-23 | Bajo | Secretaria, Contador | Tareas vs Caja | Tareas dice "Cobros 16" y Caja "10 por cobrar"; no se explica la diferencia. | Comparar `/tareas` y `/caja`. | Misma cuenta o aclarar (citas de días anteriores). |
| QA-24 | Bajo | Secretaria | Configuración (modo oscuro forzado) | La etiqueta de sede "MediGest Centro (Santiago)" casi no se lee (contraste 1.2:1); "Eliminar…" blanco sobre rosado 2.7:1. | Forzar tema oscuro. | Subir contraste. |
| QA-25 | Bajo | Secretaria | Ficha del paciente | Botón rojo "Eliminar paciente" visible para la Secretaria (pide confirmación). | Pacientes > un paciente. | Confirmar que es intencional. |
| QA-26 | Bajo | Contador | `/inicio` | Hueco enorme a la izquierda (donde iría la agenda). En celular, la campana flotante tapa parte de las listas. | Inicio como Contador; Inicio en 390 px. | Reacomodar. |
| QA-27 | Bajo | Secretaria | Aviso al agendar | "Cita agendada: 20-11-2026 a las 14:00." sin nombre del paciente ni día de la semana. | Agendar. | "Cita de Alonso Jorquera agendada el vie 20 nov, 14:00". |

## Revisiones transversales

- **Nombres:** problemas con tildes, un texto en inglés y rótulos de rol distintos → QA-11, QA-12, QA-13, QA-20, QA-22. Jerga técnica solo en Chat → QA-04. "Mensajes" es el título de la pantalla de Chat del equipo y también el menú de pacientes (se puede confundir).
- **Estados vacío y error:**
  - Vacíos OK en sede vacía (Inicio "Todo al día", Agenda "La sede todavía no tiene boxes… el administrador los agrega", Pacientes "Agrega el primero", Tareas, Atenciones, Mis boletas). Pantallas sin permiso llevan a "No tienes acceso" con texto claro.
  - Error: Mensajes OK ("No pudimos abrir los mensajes… prueba de nuevo"); Chat del equipo problema QA-04; cobro del Contador QA-01; agregar persona QA-06.
- **Modo oscuro:** sin botón → QA-09; forzado, 18 pantallas legibles salvo QA-24.
- **Celular (390×844):** OK, sin desborde horizontal en 27 pantallas; menú inferior y "Más" funcionan; formulario "Agendar cita" con botón visible; reserva pública `/reservar/prueba-centro` funciona de punta a punta (elegir hora, formulario) sin desborde. Detalle QA-26. Portal con token falso: "Este enlace ya no sirve… Pide uno nuevo" OK. `/reservar/no-existe` → "La reserva online no está disponible" OK.
- **Teclado:** Tab muestra foco visible (anillo de 2 px) en menú y botones; Esc cierra paneles y formularios de cita; Ctrl+K abre el buscador y Esc lo cierra. OK. No hay enlace "saltar al contenido" (menor).
- **Aislamiento entre sedes (Admin en Norte):** `GET /api/patients/seed_cm_pat_ctro_18` 404; `GET /api/appointments/seed_cm_appt_ctro_general_12_2` 404; `/api/patients` y `/api/appointments` sin registros de Centro; `/api/clinical-records?patientId=…` lista vacía; `/pacientes/seed_cm_pat_ctro_18` "No encontramos a este paciente"; `/atenciones/<cita de Centro>` "Cita no encontrada"; `/agenda?cita=<id Centro>` sin panel. Único hallazgo: QA-07 (notificaciones).
- **Datos clínicos sin permiso:**
  - Secretaria: `/api/clinical-records?patientId=…` 403, `/api/atenciones` 403, `/atenciones`, `/dictado`, `/mis-boletas` → "No tienes acceso a esta pantalla"; la ficha del paciente no tiene pestaña "Historia clínica" y `GET /api/patients/<id>` no trae campos clínicos. OK.
  - Contador: `/api/clinical-records`, `/api/atenciones`, `/api/patients/<id>`, `/api/appointments/<id>` 403; `/pacientes/<id>`, `/atenciones` → "No tienes acceso". OK (con el efecto colateral QA-01).
  - Profesional: no ve `/reportes`, `/liquidaciones`, `/equipo`, `/mensajes` ("No tienes acceso"). OK.

## Datos creados durante la prueba

Todo en la sede MediGest Centro (ninguno se borró; se puede filtrar buscando "QA").

- Paciente **QA Prueba Paciente** (RUN 11.111.111-1).
- Cita QA A: Alonso Jorquera, 20-nov 14:00 (Emilia Navarro, Box A), nota "QA prueba": confirmada, movida al 21-nov y cancelada.
- Cita QA B: Alonso Jorquera, hoy 17:00, nota "QA prueba B": llegó y cobrada $25.000 en efectivo (Desparunizamiento Sesion 1). Subió la caja del día de $47.000 a $72.000.
- Cita QA C: QA Prueba Paciente, hoy 18:00, nota "QA prueba C": atendida y consulta cerrada por Emilia (Alergias "QA dolor de prueba"), queda con cobro pendiente.
- Tarea "QA llamar a paciente de prueba mañana a las 10" (Secretaria).
- Solicitud de vacaciones de Emilia Navarro 1–3 mar 2027, comentario "QA prueba vacaciones", aprobada por el Administrador.
- Notificaciones generadas por esas acciones. No se cerró la caja del día. El intento de crear usuario "QA Persona" falló (no se creó nada). El cobro del Contador no se guardó.

## Correcciones de la sesión 10 (vuelta 1 y verificación en la vuelta 2)

Se corrigieron **los 6 altos** y la mayoría de los medios. La vuelta 2 los volvió a probar en la app (Playwright, mismas cuentas) y con las pruebas automáticas: build, lint, `npx eslint src --quiet`, 127 tests y los 4 checks FHIR pasan. Decisiones en `decisiones.md` (D-124 a D-130).

| ID | Estado | Qué se hizo | Verificado |
|---|---|---|---|
| QA-01 | **Corregido** | Nuevo `GET/POST /api/caja/citas/[id]` que pide solo el permiso Caja y devuelve solo lo necesario para cobrar (sin nada clínico). El panel de cobro lo usa. | El Contador abre "Cobrar a Fernanda Soto"; sigue recibiendo 403 en `/api/appointments/[id]` y en fichas. Test nuevo en `npm run test:perfiles`. |
| QA-02 | **Corregido** | Liquidaciones deja entrar a quien tiene el permiso `LIQUIDACIONES`; sin permiso va a "No tienes acceso" (antes volvía al Inicio sin aviso). | El Contador queda en `/liquidaciones`. |
| QA-03 | **Corregido** | El Profesional que atiende abre la ficha de un paciente (`/pacientes/[id]`, la API ya lo permitía); la lista completa sigue pidiendo Pacientes. "Ver ficha" de una atención cerrada y el buscador `Ctrl+K` abren la ficha en "Historia clínica"; la flecha de volver lleva a Atenciones. | Ficha de Alonso Jorquera con Historia clínica; `/pacientes` sigue en "No tienes acceso". |
| QA-04 | **Corregido** | Si falta un servicio externo (MongoDB), las APIs responden 503 con "Esta sección no está disponible en este momento…" en vez del texto técnico. La pantalla se titula "Chat del equipo". | Sin "MONGODB" en pantalla. |
| QA-05 | **Corregido** | Con un menú largo (Administrador), el cuadro "Hoy" solo aparece en pantallas de 1000 px de alto o más. | A 1440×900 se ven Equipo y Configuración. |
| QA-06 | **Corregido** | El error sale arriba del formulario y dice qué pasó y qué hacer ("No agregamos a … no pudimos enviarle el correo con su clave…"). El formulario se llama "Agregar persona". | Mensaje visible al guardar. |
| QA-07 | Corregido | La campana muestra solo los avisos de la sede activa. | — |
| QA-08 | Corregido | Los avisos (toasts) salen arriba, ya no tapan los botones de los paneles. | — |
| QA-09 | Corregido | "Modo oscuro" en el menú de la persona; la elección se recuerda en todas las páginas (script en `layout.tsx`). Sigue claro por defecto. | La Agenda queda oscura tras navegar. |
| QA-10 | Corregido | Atenciones dice "Tienes N pacientes atrasados sin atender" cuando corresponde. | — |
| QA-11 | Corregido en lo principal | Tildes y eñes en consulta, chat, reserva pública, boletas, configuración, super-admin e interesados (~150 textos); "female/male" se muestra en español. Pueden quedar textos sueltos. | — |
| QA-12 | Corregido | Configuración > Perfil muestra "Secretaria / Profesional / Administrador". | — |
| QA-13 | Pendiente (dato de prueba; el Inicio ya se corrigió, ver QA-26) | El menú ya muestra el nombre del perfil cuando la persona lo tiene asignado; el Contador de prueba quedó sin perfil asignado porque `npm run test:perfiles` lo desasigna al terminar. | — |
| QA-16 | Corregido | "Mis vacaciones" abre directo la pestaña Vacaciones (también para el Administrador, en "Mi cuenta"). | — |
| QA-20 | Corregido | "Agregar persona" en botón y formulario; rol "Administrador". | — |
| QA-21 | Corregido | Tras "Llegó" ya no se ofrece "Confirmar cita". | — |
| QA-22 | Corregido | "Mover o cambiar" pasó a "Reprogramar". | — |
| QA-14 | Corregido (después de la sesión 10) | Al agendar, la lista de horas marca "Profesional ocupado" o "Box ocupado"; si igual choca, el mensaje dice con quién y a qué hora ("Emilia Navarro ya tiene una cita de 08:30 a 09:00"). | Test en `npm run test:vacaciones`; captura del formulario. |
| QA-15 | Corregido (después) | Tocar la fecha de la Agenda abre un calendario para saltar a cualquier día. | — |
| QA-17 | Corregido (después) | El RUN, teléfono y firma del personal solo los recibe el Administrador (API y pantalla); la columna "Fecha" pasó a "Desde". | Test en `npm run test:perfiles`. |
| QA-18 | Corregido (después) | El motivo de consulta va primero en la consulta; alergias y fármacos después. | — |
| QA-19 | Corregido | "1 atención previa" en singular; consulta e Historia clínica en 24 h y hora de Chile. | — |
| QA-23 | Corregido (después) | Caja, Inicio y barra lateral dicen "por cobrar hoy"; Caja enlaza "Cobros de otros días" (Tareas). | — |
| QA-24 | Corregido (después) | Etiqueta de sede con fondo suave; botones rojos con texto oscuro en modo oscuro (token `on-danger`, 7,3:1); panel de avisos sin colores fijos. | Contraste calculado. |
| QA-25 | Corregido (después) | "Eliminar paciente" pasó a "Quitar de la lista" (botón secundario): explica que la historia, citas y pagos se conservan (ya era así en el servidor). | — |
| QA-26 | Corregido (después) | Quien no tiene Agenda pero sí Caja, sin perfil asignado, ve el Inicio de Finanzas. En el celular la campana va arriba a la derecha. | Capturas. |
| QA-27 | Corregido (después) | "Cita de Alonso Jorquera agendada: viernes 20 de noviembre, 14:00." | — |
