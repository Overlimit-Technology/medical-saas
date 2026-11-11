# Arquitectura de información de Zensya (decisión final)

Sesión 1 · 2026-11-11. Este documento manda sobre nombres, rutas, menú e inicios para las sesiones 2 a 10. La evidencia de cada problema está en `auditoria-ux.md`; el porqué de las decisiones discutibles está en `decisiones.md`.

## 1. Principios

1. **El nombre dice qué es o qué hace**, en español de clínica chilena, y lo entiende alguien de 60 años. Nada de "CRM", "Pipeline", "Inbox", "Dashboard", "Leads".
2. **Una cosa, un lugar, un nombre.** Cada módulo tiene una sola ruta y una sola etiqueta, igual en el menú, en el título de la pantalla, en el buscador y en los permisos.
3. **Lo que se usa todos los días va arriba; lo que se configura una vez va en Configuración.**
4. **El menú sale de los permisos**, no del rol escrito a mano: si la persona tiene el permiso, ve el ítem. Así los perfiles personalizados (sesión 8) funcionan sin tocar el menú.
5. **Mínimo acceso necesario** (Leyes 19.628, 20.584 y 21.719): los datos de contacto y de agenda no son lo mismo que la ficha clínica. La ficha clínica solo la ve quien tiene permiso clínico, y cada lectura queda en `AuditLog`.
6. **No se pierde nada**: toda ruta vieja redirige a la nueva y toda API vieja sigue respondiendo.

## 2. Nombres definitivos de módulos y rutas

Los tres roles base se muestran como **Secretaria**, **Profesional** (hoy "Doctor": también hay kinesiólogos, dentistas, psicólogos) y **Administrador**. En el código siguen siendo `SECRETARY`, `DOCTOR` y `ADMIN`.

| Módulo (nombre visible) | Ruta nueva | Qué hace, en una frase | Hoy se llama / está en | Permiso |
|---|---|---|---|---|
| **Inicio** | `/inicio` | Lo que tengo que hacer hoy, según mi cargo | "Vista General": `/dashboard`, `/dashboard/secretary`, `/dashboard/admin`, `/clinic-dashboard` | (todos) |
| **Agenda** | `/agenda` | Ver, agendar, mover, confirmar y cancelar citas | `/agenda`, `/appointments/[id]` | `AGENDA` |
| **Caja** | `/caja` | Cobrar, ver el total del día, lo que falta por cobrar y cerrar la caja | Panel "Caja diaria" dentro de la Agenda; `api/crm/*` | `CAJA` (nuevo) |
| **Pacientes** | `/pacientes` y `/pacientes/[id]` | Buscar un paciente y ver su ficha completa | "Historial paciente" `/patients`; "Seguimiento" `/seguimiento` | `PATIENTS` (datos y trámites) + `CLINICAL_VISITS` (parte clínica) |
| **Atenciones** | `/atenciones` y `/atenciones/[citaId]` | Atender al paciente y escribir su ficha | "Cita clinica" `/clinical-visits`; `/consultation/[appointmentId]` | `CLINICAL_VISITS` |
| **Dictado por voz** | `/dictado` | Dictar la ficha y revisar el borrador antes de guardar | "Asistente IA" `/asistente-ia` | `CLINICAL_VISITS` |
| **Tareas** | `/tareas` | Pendientes míos y del equipo | No existe (hoy se reparte entre notificaciones y alertas) | `TAREAS` (nuevo) |
| **Mensajes** | `/mensajes` | Responder WhatsApp, Instagram y Messenger de pacientes | Pestaña "Inbox" del "CRM"; `/chat-meta` | `CHAT_META` |
| **Interesados** | `/interesados` | Personas que preguntaron y todavía no son pacientes | "CRM" `/crm` (pestañas Pipeline, Dashboard, Actividades, Contactos); `/leads` | `LEADS` |
| **Chat del equipo** | `/chat` | Conversar con los compañeros de la clínica | "Mensajeria interna" `/chat` | `CHAT` |
| **Mis boletas** | `/mis-boletas` | Mis boletas de honorarios y pagos recibidos | "Mi boleta" `/mis-boletas` | Solo Profesional |
| **Reportes** | `/reportes` | Ingresos, ocupación e inasistencias, comparados con el período anterior | Repartido entre `/clinic-dashboard` y `/dashboard/admin` | `REPORTES` (nuevo) |
| **Liquidaciones** | `/liquidaciones` | Calcular y aprobar el pago a cada profesional | `/liquidaciones` (sin ítem de menú) | `LIQUIDACIONES` (nuevo) |
| **Equipo** | `/equipo` y `/equipo/[id]` | Personas que trabajan en la sede, sus accesos y vacaciones | "Gestionar usuarios" `/gestion-usuarios`, `/usuarios`, `/doctors` | `USERS` |
| **Vacaciones** | `/vacaciones` | Pedir días libres (cada persona) y aprobarlos (Administrador) | `/vacaciones` (sin ítem de menú) | (todos piden; aprueba `USERS`) |
| **Configuración** | `/configuracion` | Datos de la sede, horarios, reserva online, correos y reglas | "Configuracion" `/configuracion` | Solo Administrador |
| ↳ Boxes | `/configuracion/boxes` | Salas de atención de la sede | `/boxes`, `/boxes/[id]` | `BOXES` |
| ↳ Tratamientos y precios | `/configuracion/tratamientos` | Lista de tratamientos con su precio | `/treatments` | `TREATMENTS` |
| ↳ Perfiles y permisos | `/configuracion/perfiles` | Crear cargos a medida (Contador, Recepción…) | No existe | Solo Administrador |
| ↳ Reglas de tareas | `/configuracion/tareas` | Encender o apagar las tareas automáticas | No existe | Solo Administrador |
| **Plantillas de ficha** | `/plantillas` | Formularios que se llenan en la atención (informe, consentimiento, certificado) | `/form-templates` | Administrador y Profesional |
| **Mi cuenta** | `/mi-cuenta` | Mis datos, mi contraseña y mi firma | "Mi perfil" `/profile` (ya redirige) y la parte personal de `/configuracion` | (todos) |
| **Notificaciones** | `/notificaciones` | Avisos que ya pasaron (historial) | `/notifications` + panel derecho | (todos) |
| Elegir sede | `/elegir-sede` | Escoger en qué sede voy a trabajar | `/select-clinic` | (todos) |
| Cambiar contraseña | `/cambiar-clave` | Cambio obligatorio de la clave temporal | `/change-password` | (todos) |
| Entrar | `/login` | Inicio de sesión | `/login` | público |
| Reserva online | `/reservar/[key]` | El paciente pide su hora (**no cambia**: el enlace ya está compartido) | `/reservar/[key]` | público |
| Portal del paciente | `/portal` | App del paciente (sesión 9) | `/portal-paciente` (prototipo dentro del menú del equipo) | paciente |
| Plataforma | `/super-admin/*` | Consola interna de Zensya (**no cambia de nombre**) | `/super-admin/*` | super admin |

### Qué desaparece como pantalla suelta

| Hoy | Dónde queda |
|---|---|
| "Seguimiento" (`/seguimiento`) | Dentro de la ficha del paciente, en las pestañas Tratamientos y Pagos. Es información de un paciente, no un módulo. |
| Detalle de cita (`/appointments/[id]`) | Panel lateral de la cita, que se abre sobre la Agenda, el Inicio o la ficha sin cambiar de pantalla. |
| "Portal paciente" en el menú del equipo | Sale del menú. Es un prototipo; el portal real es para pacientes (`/portal`). Mientras no exista, se abre desde Configuración → Reserva online y portal. |
| "Mi perfil" y "Notificaciones" como ítems del menú | Pasan al menú de la persona (abajo en la barra lateral) y a la campana de arriba. |
| `/dashboard/admin` con un diseño sin barra lateral | Se elimina el caso especial; el Administrador usa `/inicio` y `/reportes`. |

## 3. Barra lateral

### Estructura (igual para todos)

1. **Arriba**: logo de Zensya y **selector de sede** (nombre de la sede; si la persona tiene más de una, se despliega la lista; si tiene una sola, es solo texto).
2. **Buscar** (`Ctrl/⌘ + K`): botón visible con el atajo escrito.
3. **Menú del día a día** (ver tablas).
4. **Administración** (solo si la persona tiene alguno de esos permisos).
5. **Widget fijo de progreso** (uno o dos datos del día; al hacer clic lleva a la pantalla).
6. **Menú de la persona** (foto, nombre y cargo): Mi cuenta · Mis vacaciones · Notificaciones · Tema claro/oscuro · Cambiar de sede · Cerrar sesión.

Los contadores muestran **solo lo que espera una acción de esa persona**; si es cero, no se muestra nada.

### Secretaria

| # | Ítem | Contador | Condición |
|---|---|---|---|
| 1 | Inicio | — | siempre |
| 2 | Agenda | citas de hoy y mañana sin confirmar | `AGENDA` |
| 3 | Caja | cobros pendientes de hoy | `CAJA` |
| 4 | Pacientes | — | `PATIENTS` |
| 5 | Tareas | vencidas + de hoy | `TAREAS` |
| 6 | Mensajes | conversaciones sin responder | `CHAT_META` |
| 7 | Interesados | nuevos sin contactar | `LEADS` |
| 8 | Chat del equipo | mensajes sin leer | `CHAT` |

Widget: **Atendidos hoy 7/45** y **Caja del día $ 385.000 · 3 por cobrar**.

### Profesional

| # | Ítem | Contador | Condición |
|---|---|---|---|
| 1 | Inicio | — | siempre |
| 2 | Mi agenda | — | `AGENDA` (solo sus citas) |
| 3 | Atenciones | fichas sin cerrar | `CLINICAL_VISITS` |
| 4 | Dictado por voz | — | `CLINICAL_VISITS` |
| 5 | Pacientes | — | solo si tiene `PATIENTS` |
| 6 | Tareas | vencidas + de hoy | `TAREAS` |
| 7 | Mis boletas | — | rol Profesional |
| 8 | Chat del equipo | mensajes sin leer | `CHAT` |

Widget: **Atendidos hoy 3/12** (y, si hay, **Próximo: 10:30 · J. Pérez**).

### Administrador

| # | Ítem | Contador | Condición |
|---|---|---|---|
| 1 | Inicio | — | siempre |
| 2 | Agenda | citas sin confirmar | `AGENDA` |
| 3 | Caja | cobros pendientes | `CAJA` |
| 4 | Pacientes | — | `PATIENTS` |
| 5 | Tareas | vencidas + de hoy | `TAREAS` |
| 6 | Mensajes | sin responder | `CHAT_META` |
| 7 | Interesados | nuevos | `LEADS` |
| 8 | Chat del equipo | sin leer | `CHAT` |
| — | **Administración** | | |
| 9 | Reportes | — | `REPORTES` |
| 10 | Liquidaciones | por cerrar este mes | `LIQUIDACIONES` |
| 11 | Equipo | solicitudes de vacaciones por responder | `USERS` |
| 12 | Configuración | — | Administrador |

Widget: **Ingresos de hoy** (con flecha contra el mismo día de la semana pasada) y **Ocupación de boxes hoy**.

### Perfiles personalizados (sesión 8)

El menú se arma con la misma lista, mostrando solo los ítems cuyo permiso tenga el perfil, en el mismo orden. Ejemplo Contador: Inicio · Caja · Tareas · Reportes · Liquidaciones (sin Agenda clínica, sin Pacientes, sin Atenciones).

### Celular: barra inferior de 4 accesos + "Más"

| Rol | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|
| Secretaria | Inicio | Agenda | Caja | Pacientes | Más |
| Profesional | Inicio | Mi agenda | Atenciones | Dictado | Más |
| Administrador | Inicio | Agenda | Caja | Tareas | Más |
| Perfil personalizado | Inicio | sus 3 primeros ítems del menú | | | Más |

"Más" abre el resto del menú, el selector de sede y el menú de la persona.

## 4. Qué va en cada Inicio

Todos empiezan con **"Buenos días, [nombre]"**, la fecha y la sede, y una fila de **chips accionables** (cada chip es una frase con número que lleva directo a resolverlo; si el número es cero, el chip no aparece). Los números salen de datos reales; donde todavía no exista el dato se muestra un estado vacío con texto, nunca un número inventado.

### Inicio de la Secretaria

| Bloque | Contenido | De dónde sale hoy |
|---|---|---|
| Chips | "5 citas sin confirmar" · "3 por cobrar" · "4 mensajes sin responder" · "2 reservas online nuevas" | `api/dashboard/secretary`, `api/appointments`, `api/crm/daily-cash`, `api/chat-meta`, `api/internal-alerts` |
| Agenda de hoy en carriles | Una columna por profesional (o por box), con la hora actual marcada; clic en una cita abre su panel lateral (confirmar, llegó, cobrar, mover, cancelar) | `api/appointments` |
| Caja del día | Total cobrado, por cobrar, botón **Cobrar** y enlace "Ir a Caja" | `api/crm/daily-cash` |
| Mensajes sin responder | Últimas 3 conversaciones | `api/chat-meta` |
| Reservas online por confirmar | Lista corta con "Confirmar" y "Llamar" | citas creadas por `/reservar` |
| Tareas de hoy | Las suyas y las de su rol | módulo Tareas (sesión 7); antes, estado vacío |

### Inicio del Profesional

| Bloque | Contenido | De dónde sale hoy |
|---|---|---|
| Chips | "Próximo: 10:30 · Juan Pérez → Abrir ficha" · "2 fichas sin cerrar" · "Dictar por voz" | `api/dashboard/doctor`, `api/consultations` |
| Mis pacientes de hoy | Lista por hora con estado (por llegar, en sala de espera, atendido) y botón **Atender** | `api/appointments` (solo las suyas) |
| Próximo paciente | Tarjeta grande con acceso directo a la ficha y a "Atender" | `api/dashboard/doctor` |
| Fichas sin cerrar | Atenciones empezadas y no terminadas, con "Continuar" | `api/clinical-records` |
| Tareas de hoy | Las suyas | módulo Tareas |

### Inicio del Administrador

| Bloque | Contenido | De dónde sale hoy |
|---|---|---|
| Chips | "2 liquidaciones por cerrar" · "1 solicitud de vacaciones" · "3 pagos vencidos" | `api/professional-payouts`, `api/vacations/team`, `api/crm/payment-history` |
| KPIs con comparación | Ingresos de hoy y del mes, ocupación de boxes, ocupación de profesionales, inasistencias; cada uno contra el período anterior | **No existe para el Administrador de sede**: `api/dashboard/admin` solo responde al super admin y `api/clinic-dashboard` entrega conteos. La sesión 3 crea el cálculo a partir de citas, cobros (`PaymentHistory`) y boxes de la sede; lo que no se pueda calcular queda como estado vacío |
| Liquidaciones por cerrar | Profesional, período, monto y botón "Revisar" | `api/professional-payouts` |
| Salud de la sede | Lo que falta configurar o está fallando (sin boxes, sin horarios, correo sin configurar, reserva online apagada) | `api/clinic-dashboard`, `api/clinic-settings` |
| Alertas del equipo | Vacaciones pedidas, personas sin acceso activado | `api/vacations/team`, `api/users` |
| Tareas | Del equipo, vencidas primero | módulo Tareas |

## 5. Piezas que cruzan toda la app

- **Buscador global (`Ctrl/⌘ + K`)**: pacientes por nombre o RUT (`PATIENTS`), citas (`AGENDA`), interesados (`LEADS`), pantallas del menú de la persona y acciones rápidas ("Nueva cita", "Cobrar", "Nuevo paciente"). Solo busca en la sede activa y solo en lo que la persona puede ver.
- **Panel de cita**: la cita siempre se abre como panel lateral, con las mismas acciones en todas partes: Confirmar · Llegó · Atender · **Cobrar** · Mover · Cancelar (con deshacer).
- **Cobrar sin salir**: "Cobrar" abre un panel sobre la pantalla en la que está la persona (Agenda, Inicio, ficha del paciente o Caja) y al terminar la deja donde estaba.
- **Caja (`/caja`)**, de arriba hacia abajo: resumen del día (cobrado, por cobrar, egresos, saldo) · **lista de cobros pendientes de hoy** con botón Cobrar en cada fila · movimientos del día · botones Ingreso, Egreso y **Cerrar caja**. Tres cosas que hoy no existen y hay que construir (ver `auditoria-ux.md`, C-02 y C-07): el **medio de pago** en cada cobro (efectivo, débito, crédito, transferencia; campo nuevo y opcional para no romper lo ya guardado), el **cierre de caja guardado** (quién cerró, cuándo, totales por medio de pago; hoy el botón solo muestra un mensaje) y la lista de pendientes.
- **Reservas online por confirmar**: no es una pantalla nueva. Es un chip-filtro en la Agenda, un chip en el Inicio y una tarea automática.
- **Documentos y consentimientos**: pestaña "Documentos" de la ficha del paciente; lo pendiente de firma aparece como tarea automática.
- **Vacaciones**: una sola pantalla (`/vacaciones`). La persona ve "Mis vacaciones" y el botón "Pedir días"; el Administrador ve además las solicitudes del equipo (también se llega desde Equipo). Las aprobadas bloquean la agenda (sesión 9).
- **Notificaciones**: campana arriba a la derecha con panel; lo que exige una acción se convierte en Tarea (sesión 7) y deja de ser solo un aviso.

## 6. Ficha del paciente en una sola vista (`/pacientes/[id]`)

Encabezado fijo con nombre, RUT, edad, teléfono, previsión, y los botones **Agendar** y **Cobrar**. Pestañas:

| Pestaña | Contenido | Quién la ve |
|---|---|---|
| Resumen | Próxima cita, saldo pendiente, tratamiento en curso, últimos documentos | `PATIENTS` |
| Citas | Pasadas y futuras, con estado | `PATIENTS` o `AGENDA` |
| Tratamientos | Planes, sesiones y avance (lo que hoy está en "Seguimiento") | `PATIENTS` |
| Pagos | Cobros, abonos y saldo | `CAJA` o `PATIENTS` |
| Documentos | Consentimientos, certificados, archivos | `PATIENTS` (el contenido clínico, solo con permiso clínico) |
| Historia clínica | Atenciones, evoluciones, diagnósticos, imágenes | Solo `CLINICAL_VISITS`; cada apertura queda en `AuditLog` |

Quien no tiene permiso clínico **no ve la pestaña** (no un candado ni un error).

## 7. Permisos

Lista final: los 10 actuales (`AGENDA`, `CLINICAL_VISITS`, `CHAT`, `CHAT_META`, `LEADS`, `PATIENTS`, `USERS`, `TREATMENTS`, `BOXES`, `SEGUIMIENTO`) más 4 nuevos (`CAJA`, `LIQUIDACIONES`, `REPORTES`, `TAREAS`). Las etiquetas visibles cambian a los nombres de este documento (hoy `LEADS` se muestra como "CRM" y `USERS` como "Usuario").

| Permiso | Nombre visible | Secretaria (por defecto) | Profesional (por defecto) | Administrador |
|---|---|---|---|---|
| `AGENDA` | Agenda | ✔ | ✔ (solo sus citas) | ✔ |
| `CAJA` | Caja y cobros | ✔ | — | ✔ |
| `PATIENTS` | Pacientes (datos y trámites) | ✔ | — | ✔ |
| `CLINICAL_VISITS` | Ficha clínica y atenciones | — | ✔ | ✔ |
| `TAREAS` | Tareas | ✔ | ✔ | ✔ |
| `CHAT_META` | Mensajes de pacientes | ✔ | — | ✔ |
| `LEADS` | Interesados | ✔ | — | ✔ |
| `CHAT` | Chat del equipo | ✔ | ✔ | ✔ |
| `TREATMENTS` | Tratamientos y precios | — | ✔ | ✔ |
| `BOXES` | Boxes | — | — | ✔ |
| `USERS` | Equipo | — | — | ✔ |
| `LIQUIDACIONES` | Liquidaciones | — | — | ✔ |
| `REPORTES` | Reportes | — | — | ✔ |
| `SEGUIMIENTO` | (se conserva para no perder accesos; equivale a ver Tratamientos y Pagos en la ficha) | según tenga hoy | según tenga hoy | ✔ |

Reglas de traspaso (migración aditiva con backfill, sesión 8): nadie pierde lo que ya tiene. `CAJA` se entrega a toda Secretaria que hoy tenga `AGENDA` (hoy la caja vive dentro de la agenda). `TAREAS` se entrega a todos. `LIQUIDACIONES` y `REPORTES` quedan solo para el Administrador (que ya tiene todo). Los permisos que cada persona tiene hoy se respetan tal cual; la columna "por defecto" aplica solo a usuarios nuevos.

### Reglas de acceso que hoy faltan (sesión 4)

La auditoría encontró pantallas que cualquiera abre escribiendo la dirección. Con la navegación en un solo archivo, la regla es una sola: **si el módulo no está en el menú de la persona, la ruta y su API responden "no tienes acceso"** (pantalla amable con botón "Volver al inicio"; la API responde 403, no 400).

| Ruta | Hoy | Debe quedar |
|---|---|---|
| `/inicio` (antes `/clinic-dashboard`) | Entra cualquier rol y ve el panel del Administrador | Cada quien ve su propio Inicio |
| `/dictado`, `/mis-boletas` | Entran Secretaria y Administrador | Solo quien tiene `CLINICAL_VISITS` / solo Profesional |
| `/vacaciones` | A todos se les abre la pantalla del equipo (al Profesional le dice "Acceso denegado.") | Cada persona ve "Mis vacaciones"; la parte del equipo (aprobar, cambiar límites) solo aparece con `USERS` |
| Seguimiento (ahora pestañas de la ficha) | El Profesional ve tratamientos y pagos de toda la sede | Tratamientos: con `PATIENTS` o `CLINICAL_VISITS`. Pagos: con `CAJA` o `PATIENTS` |
| `/equipo/[id]` → Eliminar | Visible para quien tenga `USERS`, aunque no sea Administrador | Con `USERS` se ve el equipo y se editan datos básicos; **eliminar, cambiar de rol y dar permisos** exige rol Administrador |
| `/appointments/[id]`, `/legacy-access` | Entra cualquiera | La primera redirige al panel de cita; la segunda solo para cuentas con `usesNewPlatform = false` |
| `api/patients/[id]`, `api/doctors` | Devuelven correo, RUT, firma, permisos y último ingreso de cada profesional | Solo nombre, profesión y foto, salvo en Equipo |
| Tratamientos y precios | Un solo catálogo para todas las clínicas (`Treatment` sin `clinicId`) | Catálogo por sede: `clinicId` nuevo con traspaso que copia el catálogo actual a cada sede que lo usa |

## 8. Rutas viejas → rutas nuevas

Redirecciones permanentes (en `next.config.mjs` → `redirects()`, que corre antes del middleware), conservando parámetros.

| Ruta vieja | Ruta nueva |
|---|---|
| `/dashboard`, `/dashboard/secretary`, `/dashboard/admin`, `/clinic-dashboard` | `/inicio` |
| `/appointments/[id]` | `/agenda?cita=[id]` |
| `/patients` | `/pacientes` |
| `/patients/[id]` | `/pacientes/[id]` |
| `/seguimiento` | `/pacientes` (con `?patientId=X` → `/pacientes/X?tab=tratamientos`) |
| `/clinical-visits` | `/atenciones` |
| `/consultation/[appointmentId]` | `/atenciones/[appointmentId]` |
| `/asistente-ia` | `/dictado` |
| `/crm`, `/leads` | `/interesados` |
| `/chat-meta` | `/mensajes` |
| `/usuarios`, `/gestion-usuarios`, `/doctors` | `/equipo` |
| `/usuarios/[id]`, `/doctors/[id]` | `/equipo/[id]` |
| `/boxes`, `/boxes/[id]` | `/configuracion/boxes`, `/configuracion/boxes/[id]` |
| `/treatments` | `/configuracion/tratamientos` |
| `/form-templates` | `/plantillas` |
| `/profile` | `/mi-cuenta` |
| `/notifications` | `/notificaciones` |
| `/portal-paciente` | `/portal` (cuando exista; mientras tanto se mantiene) |
| `/select-clinic` | `/elegir-sede` |
| `/change-password` | `/cambiar-clave` |

No cambian: `/agenda`, `/chat`, `/mis-boletas`, `/liquidaciones`, `/vacaciones`, `/configuracion`, `/login`, `/reservar/[key]`, `/legacy-access`, `/super-admin/*`.

El super admin que hoy cae en `/super-admin/usuarios` desde `/gestion-usuarios` sigue igual: dentro de una sede usa `/equipo`; en la consola de plataforma usa `/super-admin/usuarios`.

## 9. Nombres en el código (separar los dos "CRM")

| Hoy | Nuevo | Nota |
|---|---|---|
| `src/app/api/crm/daily-cash` | `src/app/api/caja/resumen` | La ruta vieja queda como alias que reexporta la nueva |
| `src/app/api/crm/daily-cash/movement` | `src/app/api/caja/movimientos` | ídem |
| `src/app/api/crm/payment-history` | `src/app/api/caja/pagos` | ídem |
| `src/app/api/crm/treatments` | usar `api/treatments` | alias |
| `src/server/crm/CrmService.ts` | `src/server/caja/CajaService.ts` | cobros, pagos y movimientos de caja |
| `src/domain/crm`, `src/data/crm` | `src/domain/caja`, `src/data/caja` | |
| `src/presentation/agenda/components/DailyCashPanel.tsx` | `src/presentation/caja/*` | la Agenda solo conserva el botón "Cobrar" |
| `src/presentation/crm/Crm.tsx` ("Gestion de contactos y cobros") | se retira | no lo importa nadie; verificar antes de borrar |
| `src/presentation/leads/CrmDesktop.tsx` y pestañas `Crm*` | `src/presentation/interesados/*` | el "Inbox" pasa a `src/presentation/mensajes/*` |
| `src/server/leads/LeadsCrmService.ts` | `src/server/leads/LeadsService.ts` | `api/leads/*` y `api/chat-meta/*` no cambian de URL |
| Modelos Prisma `CrmLead*`, `LeadColumn`, `PaymentHistory`, `CashMovement` | **no se renombran** | renombrar tablas arriesga datos y no le sirve al usuario |

Regla desde ahora: **"CRM" no se usa más**, ni en pantalla ni en nombres nuevos de código. Dinero = `caja`. Comercial = `leads` (código) / "Interesados" (pantalla). Conversaciones con pacientes = `chat-meta` (código) / "Mensajes" (pantalla).

## 10. Una sola fuente de verdad para la navegación

Para que las sesiones 3, 4 y 8 no se pisen, la navegación vive en **un solo archivo** (propuesto: `src/lib/navigation.ts`) con, por cada módulo: clave, etiqueta, ruta, ícono, permiso, grupo (día a día / administración), orden y qué contador usa. De ahí leen la barra lateral, la barra inferior del celular, el buscador `Ctrl+K`, el middleware y el creador de perfiles.

Orden de trabajo:

- **Sesión 3** crea ese archivo, la barra lateral nueva, `/inicio` y `/caja`. Para los módulos que aún no se renombran apunta a las rutas actuales.
- **Sesión 4** mueve las carpetas a las rutas nuevas, agrega las redirecciones de la sección 8, separa `caja` de `leads` en el código y cambia las rutas en ese archivo (un solo lugar).
- **Sesión 8** agrega los 4 permisos nuevos y hace que los perfiles personalizados filtren esa misma lista.

## 11. Qué problema resuelve cada sesión

Los códigos (C-, A-N, M-) son los de `auditoria-ux.md`, sección 5.

| Sesión | Resuelve |
|---|---|
| 2 · Sistema de diseño | C-03 (componentes de estado vacío, cargando y **error** distintos entre sí), A-N13 (modo oscuro y foco visible), M-01, M-02, M-12 (tokens, una sola marca "Zensya", textos con tildes) |
| 3 · Estructura base | C-04 (celular), C-05 (Inicio del Administrador con datos reales), C-06 (menú completo), C-02 y C-07 (Caja propia, pendientes, medio de pago, cierre guardado), A-N12 (Inicio del Profesional), M-04, M-05, M-06 |
| 4 · Seguridad y rutas | C-01 (tratamientos por sede), A-N1 a A-N7 (accesos por URL, datos de más en las APIs, acciones delicadas solo para Administrador, 403 en vez de 400, migraciones que faltan), problema 3 (rutas duplicadas), M-10, M-13. Tests para lo ya corregido en `f5b4b84` |
| 5 · Pantallas de la secretaria | A-N8, A-N9 (agenda legible, botón Agendar, botones de acción en la cita, deshacer al cancelar), problemas 6 y 7 (vistas día y mes, ficha completa), M-03, M-07, M-08 |
| 6 · Profesional y Administrador | A-N10 (Interesados en español), A-N11 (dictado dentro de la atención), M-11 (liquidaciones en pasos) |
| 7 · Tareas | Convierte en tareas lo que hoy son avisos sueltos (reservas online, citas sin confirmar, pagos vencidos, vacaciones) |
| 8 · Perfiles | Los 4 permisos nuevos y A-N5 (qué pacientes ve cada perfil; lecturas clínicas a `AuditLog`) |
| 9 · Pantallas secundarias | Problema 5 (vacaciones con modelo propio que bloquea la agenda y la reserva online), M-09 |
| 10 · QA final | Lo que la auditoría no pudo verificar (sección 8 de `auditoria-ux.md`) |

