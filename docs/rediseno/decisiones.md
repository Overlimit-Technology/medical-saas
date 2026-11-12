# Decisiones del rediseño Zensya

Cada sesión anota aquí las decisiones discutibles: qué se eligió, por qué, y qué alternativa se descartó. Regla del brief: ante la duda, lo más simple para el usuario.

## Sesión 1 · Auditoría y arquitectura · 2026-11-11

### Nombres

| # | Decisión | Por qué | Alternativa descartada |
|---|---|---|---|
| D-01 | El "CRM comercial" (leads) se llama **Interesados**. | Dice quiénes son: gente que preguntó y aún no es paciente. Una palabra, se entiende a los 60 años. | "Pacientes nuevos" (se confunde con pacientes recién inscritos, que ya son pacientes); "Leads", "Prospectos", "Contactos", "CRM" (jerga o ambiguo). |
| D-02 | WhatsApp/Instagram/Messenger se llama **Mensajes**; el chat interno se llama **Chat del equipo**. | Hoy hay "Inbox", "Chat Meta" y "Mensajeria interna" para dos cosas distintas. Con dos nombres que dicen con quién hablo, no se confunden. | Un solo "Mensajes" con pestañas (mezcla pacientes con compañeros; riesgo de escribirle a la persona equivocada). |
| D-03 | El rol `DOCTOR` se muestra como **Profesional**. | En las clínicas hay kinesiólogos, dentistas, psicólogos, podólogos; "Doctor" deja fuera a la mayoría. | "Doctor", "Médico", "Especialista". |
| D-04 | "Historial paciente" pasa a **Pacientes**; "Cita clinica" pasa a **Atenciones**; "Asistente IA" pasa a **Dictado por voz**; "Vista General" pasa a **Inicio**; "Gestionar usuarios" pasa a **Equipo**. | El nombre dice qué es o qué hace. "Asistente IA" no dice para qué sirve; "Dictado por voz" sí. | Mantener los actuales. |
| D-05 | **Liquidaciones** conserva su nombre, con el subtítulo "Pagos a profesionales". | Es la palabra que ya usan las clínicas chilenas ("liquidación de honorarios") y la que usa el brief. | "Pagos a profesionales" como nombre principal (más largo; se confunde con pagos de pacientes). |
| D-06 | **Boxes** conserva su nombre. | "Box" es la palabra cotidiana en clínicas chilenas. | "Salas", "Consultas". |
| D-07 | La palabra **"CRM" no se usa más**, ni en pantalla ni en nombres nuevos de código. | Hoy significa dos cosas (cobros y leads). | Mantenerla para una de las dos. |

### Estructura

| # | Decisión | Por qué | Alternativa descartada |
|---|---|---|---|
| D-08 | **Un solo Inicio** (`/inicio`) cuyo contenido cambia según el cargo. | Hoy hay 4 pantallas de inicio (`/dashboard`, `/dashboard/secretary`, `/dashboard/admin`, `/clinic-dashboard`) y el middleware decide a cuál mandar. Una ruta = un lugar que explicar. | Una ruta por rol (no escala a perfiles personalizados). |
| D-09 | **Rutas en español** para toda la app del equipo, con redirección permanente desde las viejas. No cambian `/login`, `/reservar/[key]` (enlace ya compartido con pacientes), `/super-admin/*` ni `/legacy-access`. | Un solo vocabulario entre menú, URL y soporte ("anda a /caja"). Las redirecciones evitan romper favoritos y correos ya enviados. | Dejar las rutas en inglés y cambiar solo etiquetas (queda la mezcla `patients`/`usuarios`/`liquidaciones`). |
| D-10 | **Boxes** y **Tratamientos y precios** viven dentro de Configuración, no en la barra lateral. | Se configuran una vez y se tocan poco; la barra lateral queda para lo de todos los días. | Ítems propios para el Administrador (menú de 14 ítems). |
| D-11 | **Seguimiento deja de ser una pantalla**: su contenido (tratamientos, medicación, servicios, métricas, pagos de un paciente) pasa a pestañas de la ficha del paciente. | Es información de un paciente; hoy obliga a salir de la ficha. Resuelve además el problema 7 del brief (ficha completa en una vista). El permiso `SEGUIMIENTO` se conserva para no quitar accesos. | Mantener el módulo y enlazarlo. |
| D-12 | **Dictado por voz** es un ítem propio del menú del Profesional y uno de sus 4 accesos en el celular. | El brief pide dictado "a un clic"; en el celular es donde más se usa la voz. | Dejarlo solo como botón dentro de la atención. |
| D-13 | **"Portal paciente" sale del menú del equipo.** | Hoy es un prototipo dentro de un iframe, visible para los 3 roles como si fuera una función. El portal real es para pacientes (sesión 9). | Dejarlo visible. |
| D-14 | Las **reservas online por confirmar** no tienen pantalla propia: son un filtro de la Agenda, un chip del Inicio y una tarea automática. | Menos lugares donde mirar. | Pantalla "Reservas online". |
| D-15 | La navegación vive en **un solo archivo** (`src/lib/navigation.ts`) que usan barra lateral, barra inferior, buscador, middleware y perfiles. | La sesión 3 (menú) va antes que la 4 (rutas): con un solo archivo, la 4 cambia las rutas en un lugar. | Listas separadas en cada componente (como hoy: `Sidebar.tsx` y `middleware.ts` repiten reglas y ya no coinciden). |

### Permisos y legal

| # | Decisión | Por qué | Alternativa descartada |
|---|---|---|---|
| D-16 | El permiso nuevo `CAJA` se entrega en el traspaso a toda **Secretaria con `AGENDA`**, y no a los Profesionales. | Hoy la caja vive dentro de la Agenda: la secretaria no pierde nada. Un profesional no necesita ver la caja de la sede (mínimo acceso); ve sus propias boletas. El Administrador se lo puede dar. | Dárselo a todo el que tenga `AGENDA` (más acceso del necesario). |
| D-17 | `PATIENTS` da acceso a **datos y trámites** (contacto, citas, pagos, documentos administrativos); la **historia clínica** exige `CLINICAL_VISITS` y cada apertura va a `AuditLog`. Sin permiso clínico, la pestaña no aparece. | Leyes 19.628, 20.584 y 21.719: mínimo acceso y trazabilidad. | Mostrar la pestaña con candado (invita a pedir acceso sin necesidad). |
| D-18 | En el traspaso **nadie pierde permisos**; los valores "por defecto" de `arquitectura.md` aplican solo a usuarios nuevos. | "No pierdas funcionalidad". Hoy, por ejemplo, la Secretaria de prueba tiene `USERS`; quitárselo es decisión del Administrador, no de una migración. | Recalcular permisos de todos según el rol. |

### Código y datos

| # | Decisión | Por qué | Alternativa descartada |
|---|---|---|---|
| D-19 | En el código, dinero = `caja` (`api/caja/*`, `src/server/caja`) y comercial = `leads`. Las rutas `api/crm/*` quedan como alias. | Separa los dos "CRM" sin romper lo que ya llama a las rutas viejas. | Renombrar sin alias. |
| D-20 | **No se renombran tablas ni modelos Prisma** (`CrmLead*`, `PaymentHistory`, `CashMovement`, `InternalAlert`). | Renombrar tablas arriesga datos de producción y el usuario no lo ve. | Renombrar para que todo coincida. |

### Proceso de esta sesión

| # | Decisión | Por qué |
|---|---|---|
| D-21 | En `CLAUDE.md` se agregó la sección pedida **sin borrar la anterior**, con una línea que dice que la sección nueva manda si hay contradicción. | La sección anterior pedía ramas aparte y pull requests; la nueva pide push directo a `rediseno`. Sin esa línea, las próximas sesiones tendrían dos reglas opuestas. |
| D-22 | **No se tocó código de la app** para arreglar el entorno (ni las migraciones). Lo que faltaba se resolvió en la base local y en el script de inicio, y quedó anotado como deuda para la sesión 4 en `progreso.md`. | La sesión 1 es solo documentos, y editar migraciones ya aplicadas en producción merece una decisión consciente. |
| D-23 | Los datos de prueba con pacientes y citas (`npm run seed:test -- --force`) se cargaron en la base local. | Las sedes de `README-USUARIOS-PRUEBAS.md` están vacías; sin datos no se puede auditar agenda, caja ni fichas. Es una base de pruebas del sandbox. |
| D-24 | El subagente de la auditoría se quedó sin cuota dos veces (límite de 5 horas). En vez de reintentarlo, la sesión principal analizó sus 10 recorridos y 363 capturas y completó las pruebas que faltaban. | Reintentar gastaba más límite sin garantía de terminar. Lo que no se alcanzó a probar quedó listado en `auditoria-ux.md`, sección 8, para la sesión 10. |

### Decisiones que salieron de la auditoría

| # | Decisión | Por qué | Alternativa descartada |
|---|---|---|---|
| D-25 | **Un error nunca se muestra como "vacío".** Cada lista tiene tres estados distintos: vacío (con el botón para crear), cargando y error (con "Reintentar"). | Hoy, si falla la conexión, Pacientes dice "No hay pacientes registrados" y la Agenda queda en blanco: invita a duplicar datos o a creer que se borró todo. | Un aviso flotante que desaparece. |
| D-26 | La Caja guarda el **medio de pago** de cada cobro y el **cierre de caja** (quién, cuándo, totales). Son campos y un modelo nuevos, opcionales para lo ya guardado. | Hoy "Cierre de caja" solo muestra un mensaje y no hay cómo cuadrar efectivo contra tarjeta. Sin eso la Caja no sirve para lo que la secretaria la necesita. | Dejar la caja como resumen informativo. |
| D-27 | **Tratamientos y precios pasan a ser por sede** (`clinicId` nuevo en `Treatment`, con traspaso que copia el catálogo a cada sede que lo usa). | Hoy todas las clínicas comparten un solo catálogo y cualquiera cambia precios de las demás. | Catálogo global solo editable por el super admin (las clínicas no podrían poner sus precios). |
| D-28 | Con el permiso `USERS` ("administra al equipo") se ve el equipo, se editan datos básicos y se gestionan vacaciones; **eliminar personas, cambiar roles y dar permisos exige rol Administrador**. | Mínimo acceso para acciones que no se deshacen. Mantiene útil el perfil "Coordinador clínico" de la sesión 8. | Que `USERS` lo permita todo (como hoy). |
| D-29 | Si un módulo no está en el menú de la persona, su ruta y su API responden "no tienes acceso" (403), con pantalla amable y botón "Volver al inicio". | Hoy varias pantallas se abren por URL y las APIs responden 400 con textos técnicos. | Redirigir en silencio al inicio (la persona no entiende qué pasó). |
| D-30 | `/legacy-access` se conserva solo para cuentas con `usesNewPlatform = false`; `/appointments/[id]` redirige al panel de la cita. | No perder funcionalidad, pero dejar de mostrar una maqueta a cualquiera con sesión. | Borrarlas. |

## Sesión 2 · Sistema de diseño · 2026-11-11

| # | Decisión | Por qué | Alternativa descartada |
|---|---|---|---|
| D-31 | Tipografía **Syne + Lexend**, aunque `index.css` de la landing importa Sora + Inter. | Las páginas reales de zensya.cl usan Syne (158 usos) y Lexend (449); Sora/Inter quedaron de una versión anterior. El brief también pide Syne + Lexend. | Sora + Inter. |
| D-32 | Turquesa en dos tokens: `accent` (#50c9d5) para fondos y `accent-strong` (#1e737b / #84d9e1 en oscuro) para texto. | #50c9d5 sobre blanco da menos de 3:1; como texto no cumple AA. La landing ya hace lo mismo con `--accent-text`. | Usar #50c9d5 para todo. |
| D-33 | **La app sigue en modo claro por defecto**; el oscuro existe en los tokens y se prueba en `/dev/design-system`, pero no se ofrece todavía en la app. | Las pantallas antiguas tienen colores escritos a mano (271 usos de #19b3bc) y se verían rotas en oscuro. Se habilita cuando estén rediseñadas. | Seguir la preferencia del sistema desde ya. |
| D-34 | Oscuro se activa con `data-theme="dark"` en `<html>`, no con `prefers-color-scheme`. | Igual que la landing: la persona elige y no cambia sola a mitad del turno. | Seguir siempre al sistema. |
| D-35 | Botones de 44 px de alto (no los 56 px de la web). | Es una app de trabajo con pantallas densas; 44 px es el mínimo táctil del brief. | 56 px como la landing. |
| D-36 | El "roll" de 1,4 s de la landing no se usa; todo dura entre 150 y 300 ms, y los momentos especiales hasta 700 ms (cifra que rueda). | El brief pide animaciones que nunca bloqueen. En una web de marketing el roll lucía; en la recepción cansa. | Copiar la curva de la landing tal cual. |
| D-37 | Los componentes nuevos viven en `src/presentation/ui/` y se importan desde `@/presentation/ui`. `Select` y los diálogos se quedan donde estaban y se reexportan. | Un solo punto de entrada sin mover archivos que usan muchas pantallas. | Mover `Select` y `dialogs` a `ui/`. |
| D-38 | `Field` exige una etiqueta visible y enlaza ayuda y error con `aria-describedby`. | La auditoría encontró formularios con solo texto de ayuda dentro del campo (M-07). | Etiqueta opcional. |
| D-39 | `KpiCard` con `value={null}` muestra "Sin datos aún", nunca 0. | Regla del brief: estado vacío, no números falsos. | Mostrar 0. |
| D-40 | El aviso (`useToast`) acepta un botón opcional (`action`), p. ej. "Deshacer"; con botón dura 8 s. | El brief pide deshacer en vez de "¿estás seguro?". Es aditivo: los usos actuales no cambian. | Componente de aviso aparte. |
| D-41 | `/dev/design-system` es pública (sin sesión) y con `noindex`; solo usa datos de ejemplo. | Sirve para revisar el diseño sin cuenta; no toca la base ni datos reales. | Protegerla con sesión de super admin. |
| D-42 | La regla global de "reducir movimiento" aplica a toda la app, incluidas las pantallas antiguas. | Accesibilidad sin esperar al rediseño de cada pantalla. | Solo en componentes nuevos. |
| D-43 | `ink-3` se oscureció a #5d6b79. | El primer valor (#667584) daba 4,4:1 sobre el fondo de la app, bajo el mínimo AA de 4,5. | Usarlo solo sobre blanco. |

## Sesión 3 · Estructura base · 2026-11-12

| # | Decisión | Por qué | Alternativa descartada |
|---|---|---|---|
| D-44 | La navegación vive en `src/lib/navigation.ts` (módulos, permisos, contadores, accesos del celular, inicio de cada rol), sin íconos ni React, para que también la use el middleware. | Un solo lugar: la sesión 4 cambia las rutas ahí y la 8 filtra por perfiles ahí. | Listas separadas en la barra lateral y el middleware (como antes, que ya no coincidían). |
| D-45 | Las rutas siguen siendo las actuales (`/patients`, `/crm`, `/usuarios`…). Solo se crearon `/inicio` y `/caja`. | El cambio de rutas con redirecciones es de la sesión 4; hacerlo a medias aquí rompería enlaces. | Renombrar todo ahora. |
| D-46 | **Tareas y Reportes no aparecen en el menú** hasta que existan (sesiones 7 y 6). | Un ítem que lleva a una pantalla vacía confunde. | Mostrarlos con "Próximamente". |
| D-47 | Mientras no exista el permiso `CAJA` (sesión 8), la Caja la ven el Administrador y la Secretaria con `AGENDA`. | Es exactamente quien la usaba dentro de la Agenda; la API de caja ya exigía Secretaria o Administrador. | Darla a todo el que tenga `AGENDA` (incluiría profesionales). |
| D-48 | "Por cobrar" = citas de hoy que **ya empezaron o ya llegaron** y siguen sin cobrar (no todas las del día). | A las 8 de la mañana mostrar 40 "por cobrar" no ayuda; el contador debe ser lo que espera acción ahora. | Todas las citas del día sin pagar. |
| D-49 | Medio de pago guardado en `PaymentHistory.method` y `CashMovement.method` (opcional); lo antiguo aparece como "Sin medio registrado". | Sin medio de pago no se puede cuadrar la caja (C-07). Opcional para no tocar datos ya guardados. | Campo obligatorio con traspaso. |
| D-50 | **Cierre de caja guardado** en el modelo nuevo `CashClosure` (uno por sede y día; volver a cerrar actualiza la misma fila) y registrado en `AuditLog`. Si entran movimientos después, la pantalla avisa y ofrece "Volver a cerrar". | Hoy el botón no guardaba nada (C-02). Bloquear la caja después del cierre frenaría a la recepción si llega un pago tarde. | Cierre que bloquea cobros posteriores. |
| D-51 | Cobrar desde cualquier pantalla con el panel `ChargePanel`, que usa la API que ya existía (`PATCH /api/appointments/[id]`) más el medio de pago; el aviso trae "Deshacer". | No duplicar la lógica de pagos (la usa también la consulta). | Una API de cobro nueva. |
| D-52 | La Agenda ya no tiene la pestaña "Caja del día": ahora muestra un botón "Ir a Caja". El panel antiguo (`DailyCashPanel`) queda sin uso y se borra en la sesión 5 al rediseñar la Agenda. | La caja tiene su pantalla; borrar el componente ahora agranda el cambio sin beneficio. | Borrarlo ya. |
| D-53 | Todos entran a `/inicio` (el super admin sigue entrando a su consola). `/dashboard` redirige a `/inicio`; `/dashboard/secretary` y `/clinic-dashboard` se dejan para que la sesión 4 los redirija. | Un solo inicio (D-08) sin romper enlaces todavía. | Borrar los inicios antiguos. |
| D-54 | Inicio del Administrador: ingresos de hoy (vs mismo día de la semana pasada), del mes (vs mismos días del mes pasado), atendidos y no vinieron (semana vs semana anterior) y ocupación de boxes (minutos agendados ÷ boxes × horario de la sede). **No se muestran** ocupación por profesional ni liquidaciones por cerrar. | No hay horarios por profesional ni un estado de "liquidación por cerrar" del que leer; regla: sin números inventados. | Estimarlos. |
| D-55 | Inicio del Profesional: "fichas sin cerrar" = atenciones de los últimos 30 días sin cierre final (sin observación FINAL). | Es la marca de cierre que ya usa la consulta; 30 días evita arrastrar atenciones viejas del flujo anterior. | Contar todas. |
| D-56 | El buscador: pacientes por nombre o RUT (con `PATIENTS`; el Profesional sin ese permiso solo encuentra a sus pacientes y abre su última atención), citas (−7 a +60 días; el Profesional solo las suyas) e interesados (`LEADS`). Solo nombres, RUT y horas. | Mínimo acceso (Ley 19.628/21.719); no devuelve nada clínico, así que no requiere `AuditLog`. | Buscar en todo para todos. |
| D-57 | Las APIs nuevas responden 401 sin sesión y 403 sin permiso (helper `apiError`), con texto para personas. | A-N6. Las antiguas se corrigen en la sesión 4. | Mantener 400. |
| D-58 | El panel de notificaciones de la derecha queda **plegado por defecto** en escritorio (una campana con el número de no leídas); cada persona puede abrirlo y se recuerda. | Quitaba 292 px a todas las pantallas (M-05). | Quitarlo. |
| D-59 | Los dos widgets de la barra lateral (atendidos y caja) se juntan en una tarjeta "Hoy" que se oculta en pantallas de menos de 780 px de alto. | Con el menú del Administrador no cabía todo en un portátil de 900 px. | Dos tarjetas siempre visibles. |
| D-60 | El chat del equipo y los mensajes de pacientes **no tienen contador** todavía. | Viven en MongoDB, que no está en este entorno; no se pudo probar. Queda pendiente. | Contador sin probar. |

## Sesión 4 · Seguridad y rutas · 2026-11-12

| # | Decisión | Por qué | Alternativa descartada |
|---|---|---|---|
| D-61 | El reporte de QA con A-02 a A-06 no está en el repo; se trabajó con A-01 (documentado en `IA-MODULOS.md`) y con los hallazgos de seguridad de la auditoría (C-01, A-N1 a A-N6). Cada uno tiene su test en `tests/`, escrito antes de corregir y con la falla registrada. | No inventar hallazgos (regla de `CLAUDE.md`). Queda bloqueado en `progreso.md` hasta que se suba el reporte. | Adivinar qué eran A-02 a A-06. |
| D-62 | A-01 (`requireRole` con 3 argumentos) ya estaba corregido en `f5b4b84`. Se movió a `src/server/auth/requireRole.ts` para poder probarlo solo; el test falla con la versión anterior (2 de 6) y pasa con la actual. | Dejar prueba de que no vuelve. | Solo confiar en el commit. |
| D-63 | Tratamientos por sede (C-01): `Treatment.clinicId` (opcional solo para no romper filas viejas) y nombre único **dentro de cada sede**. Traspaso: cada tratamiento queda en la primera sede que lo usa; las demás reciben una copia y sus registros (tratamientos de pacientes y planes) pasan a la copia. No se borra nada. La lógica queda en la función SQL `zensya_assign_treatments_to_clinics()`, que también llaman los seeds. Para revertir: volver a unir las copias por nombre (`UPDATE` de referencias al original), `DROP INDEX "Treatment_clinicId_name_key"`, borrar las copias `trt_…` y la columna. | Hoy cambiar un precio lo cambiaba para todas las clínicas. Copiar es lo único que mantiene intactos los históricos de cada sede. | Catálogo global editable solo por el super admin. |
| D-64 | Las rutas pasan al español con redirecciones **temporales (307)** desde las viejas, en `next.config.mjs` (corren antes del middleware). | Si una ruta cambia otra vez durante el rediseño, el navegador no queda pegado a la vieja. Al final (sesión 10) se pueden volver permanentes. | 308 permanentes desde ya. |
| D-65 | **Desvíos de la tabla de rutas** de `arquitectura.md`: `/dashboard/secretary` → `/sala-de-espera` (no a `/inicio`), porque tiene marcar llegada, demora y avisar al profesional, que el Inicio aún no tiene; `/clinic-dashboard` → `/configuracion/sede`, porque ahí se edita el perfil y el logo de la clínica; `/appointments/[id]` se mantiene (no pasa a `/agenda?cita=`), porque tiene las fichas clínicas con PDF y el panel de cita llega en la sesión 5. | No perder funciones. La sesión 5 los integra y entonces se redirigen a su destino final. | Redirigir ya y perder esas funciones. |
| D-66 | Una sola lista de reglas de acceso por ruta (`ROUTE_RULES` en `src/lib/navigation.ts`); el middleware la aplica y manda a `/sin-acceso` (pantalla con "Volver al inicio") en vez de redirigir en silencio. Un test comprueba que todo ítem visible del menú se puede abrir. | Antes el menú y el middleware tenían reglas distintas. | Mantener los bloques sueltos del middleware. |
| D-67 | **El chat del equipo sigue disponible para todos** (sin exigir el permiso `CHAT`). | Antes del rediseño se mostraba a todos; exigir el permiso le quitaría el chat a quien no lo tenga marcado. La sesión 8 puede volver a usarlo al crear perfiles. | Exigir `CHAT`. |
| D-68 | Quien tiene `USERS` sin ser Administrador ya **no puede eliminar personas** (403) y, si crea a alguien, lo crea **sin permisos**; el Administrador los asigna después. | D-28: eliminar y dar permisos exige Administrador. | Dejar que dé los permisos que ella misma tiene (como antes). |
| D-69 | Las APIs que devolvían el registro completo del profesional (`api/doctors`, citas, ficha del paciente) ahora devuelven solo id, correo, nombre, foto y profesión. | A-N3: mínimo necesario. Las pantallas solo usaban el nombre. El correo se mantiene porque varias pantallas lo muestran cuando falta el nombre. | Quitar también el correo. |
| D-70 | 83 bloques de error de 61 rutas pasaron a `apiError` (401 sin sesión, 403 sin permiso, el resto igual que antes). Las rutas de FHIR ya tenían su propio mapeo y no se tocaron. | A-N6 sin reescribir cada ruta a mano. | Cambiar el formato de todas las respuestas. |
| D-71 | Seguimiento exige su propio permiso `SEGUIMIENTO` (antes `TREATMENTS`, que tiene el Profesional). | A-N2: el Profesional veía tratamientos y pagos de toda la sede. | Mantener `TREATMENTS`. |
| D-72 | Se separó el "CRM": dinero en `src/server/caja` (`PagosService`, antes `CrmService`), `src/domain/caja`, `src/data/caja` y `api/caja/{resumen,movimientos,pagos,tratamientos}`; comercial en `src/presentation/interesados` y `LeadsService`. Las rutas `api/crm/*` quedan como alias que reexportan las nuevas. Se borraron `presentation/crm/Crm.tsx` y la barra lateral antigua, que nadie usaba. | Arquitectura, sección 9. Los alias evitan romper lo que todavía llame a las rutas viejas. | Renombrar sin alias. |


## Sesión 5 · Pantallas de la secretaria · 2026-11-12

| # | Decisión | Por qué | Alternativa descartada |
|---|---|---|---|
| D-73 | La Agenda se escribió de nuevo (`src/presentation/agenda/nueva/`) sobre las mismas APIs, en vez de reformar `AgendaViewModel` (1.659 líneas). Se borró la agenda vieja, incluida `DailyCashPanel`. | Era más corto y seguro que desarmar el archivo viejo; no hubo que tocar la API de citas. | Rediseñar por encima del archivo viejo. |
| D-74 | **La sala de espera vive en el panel de la cita**: llegó, demora (10/15/30 min con aviso), avisar otra vez, cobrar y "En box ahora" en la Agenda. `/sala-de-espera` y `/dashboard/secretary` redirigen a `/agenda` y se borró `SecretaryDashboard`. Los enlaces del Inicio (carriles de hoy y reservas online) abren `/agenda?cita=ID`. | D-65 lo dejaba pendiente para esta sesión. Todo lo que hacía esa pantalla está en el panel. | Mantener una pantalla aparte de recepción. |
| D-75 | `/appointments/[id]` **se mantiene** (fichas con PDF de la cita); el panel de la cita lo enlaza en "Ver detalle y fichas". | Las fichas por cita son del Profesional y se rediseñan en la sesión 6. | Redirigir ya a `/agenda?cita=`. |
| D-76 | **Se quitó la pantalla para elegir colores por estado** de la agenda. Los colores salen de los tokens del sistema (un color por estado, igual en toda la app). El dato `ClinicSettings.statusColors` y su API se conservan, sin uso. | Regla del brief: solo componentes y tokens del sistema; colores distintos por sede rompen el contraste comprobado. | Mantener colores personalizados. |
| D-77 | Arrastrar mueve la cita al tiro en pantalla y la vuelve a su lugar si la API responde que choca (409). Se arrastra solo lo que está por confirmar o confirmado, cada 15 minutos, entre carriles (cambia profesional o box). Todo cambio en la agenda deja "Deshacer" en el aviso. | Respuesta inmediata sin perder la validación de choques del servidor. | Pedir confirmación antes de cada movimiento. |
| D-78 | **Quién ve datos clínicos** queda en una sola regla, `canSeeClinical` (`src/lib/navigation.ts`): Administrador, o Profesional con `CLINICAL_VISITS`. La ficha muestra la pestaña "Historia clínica" solo con esa regla; la API de imagenología entrega a los demás la lista de estudios **sin imagen ni observación** (`restricted: true`). | Ley 20.584, mínimo acceso. Antes la secretaria veía imágenes y observaciones en la ficha. La secretaria sigue pudiendo subir estudios. | Ocultar la lista de estudios completa a la secretaria. |
| D-79 | Cada lectura clínica queda en `AuditLog` (`clinical.read`, solo ids: sede, recurso, paciente/cita/ficha) con `logClinicalAccess` en `api/clinical-records` y en imagenología cuando se entrega el contenido. Las demás lecturas clínicas (atenciones, observaciones, dictado) se cubren en la sesión 6. | Regla legal de `CLAUDE.md`. Sin contenido clínico en el registro. | Registrar también listas vacías. |
| D-80 | El buscador de pacientes busca **cada palabra** en nombre, apellidos, RUT, correo o teléfono ("alonso jorquera" encuentra a Alonso Jorquera Rojas). La lista trae la próxima cita y la última atención de cada paciente (dos consultas agrupadas por página). | Antes buscar nombre y apellido juntos no encontraba nada. | Búsqueda de texto completo en Postgres (más migraciones). |
| D-81 | La ficha del paciente es una sola pantalla con pestañas (Resumen, Citas, Tratamientos, Pagos, Documentos, Historia clínica); cada pestaña aparece solo con su permiso y carga sus datos la primera vez que se abre. "Documentos" = estudios de imagen + resumen PDF (no hay modelo de documentos ni consentimientos todavía). | Una vista, sin pantallas sueltas; no se pide lo que no se va a mostrar. | Crear un modelo de documentos ahora (fuera del alcance). |
| D-82 | Se quitó la pestaña "Imagenología" del listado de pacientes: guardaba la lista **en el navegador** (`localStorage`, con nombres de pacientes) y su "marcar como completado" no se guardaba en ninguna parte. Subir estudios quedó en la ficha de cada paciente y se guarda en la base. | Datos de pacientes en el navegador incumplen la Ley 19.628; lo que no se guardaba no era una función real. | Mantener esa pestaña. |
| D-83 | Caja: se agregó el **historial por día** (flechas para ver días anteriores, solo lectura: cobros, medios de pago, movimientos y cómo quedó el cierre, o "ese día no se cerró"). `api/caja/dia?fecha=`; una fecha futura o inválida devuelve hoy. | "Historial del día" del encargo; antes la caja solo mostraba hoy. | Pantalla aparte de historial. |
| D-84 | Mensajes se rediseñó con la misma API. Si la primera carga falla ya no consulta cada 4 segundos (antes llenaba de errores) y el detalle técnico va a la consola, no a la pantalla. Solo consulta con la pestaña visible. **Sin probar con datos** (no hay MongoDB, ver Bloqueados). | Regla: estado de error bien resuelto mientras falte la base. | Dejar la pantalla vieja hasta tener MongoDB. |
| D-85 | La campana de avisos (fija arriba a la derecha en pantallas grandes) tapaba los botones de las cabeceras; el área de contenido deja ese espacio libre (`xl:pr-20` en `AppShell`). | Se vio en la Agenda; afectaba a todas las pantallas con botones arriba a la derecha. | Mover la campana a la barra lateral (cambio de la sesión 3). |
| D-86 | Los valores viejos de sexo guardados en inglés (`female`, `male`) se muestran en español; no se cambió el dato. | No tocar datos de pacientes. | Migrar los valores. |
