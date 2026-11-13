# Resumen final del rediseño de Zensya

Sesiones 1 a 10 · 2026-11-11 a 2026-11-13 · rama `rediseno` (no se tocó `main`).

Este documento cuenta **qué cambió, por qué, cómo era cada pantalla antes y cómo es ahora**, y qué migraciones se crearon o quedan pendientes. El detalle de cada decisión está en `decisiones.md` (D-01 a D-130), la evidencia del "antes" en `auditoria-ux.md` y el resultado de la revisión final en `qa-final.md`.

## 1. Qué cambió y por qué

La auditoría (sesión 1) encontró que Zensya funcionaba, pero costaba usarlo: la caja estaba escondida dentro de la agenda, "CRM" significaba tres cosas, había cuatro inicios, la mitad del trabajo del Administrador no estaba en el menú, no se podía usar en el celular, todo estaba en un solo color fijo sin modo oscuro, los errores parecían pantallas vacías y había problemas de seguridad (tratamientos y precios compartidos entre clínicas, pantallas abiertas por URL, APIs que entregaban datos de más). El rediseño siguió estos principios (`arquitectura.md` §1):

1. **Cada cosa con un nombre claro, en español de clínica chilena** (Caja, Interesados, Atenciones, Tareas; nada de "CRM", "Pipeline", "Dashboard").
2. **Una cosa, un lugar**: rutas únicas en español, las viejas redirigen (`next.config.mjs`).
3. **El menú sale de los permisos** (`src/lib/navigation.ts`), así los perfiles a medida funcionan sin tocar el menú.
4. **Mínimo acceso necesario** (Leyes 19.628, 20.584 y 21.719): datos de contacto ≠ ficha clínica; la ficha solo la ve quien atiende (`canSeeClinical`) y cada lectura queda en `AuditLog`. Nada clínico va a la IA sin anonimizar.
5. **No se pierde nada**: migraciones aditivas, con traspaso y sin borrar datos; APIs viejas siguen respondiendo.
6. **Un solo sistema de diseño** (`src/presentation/ui/`, `sistema-diseno.md`): identidad de zensya.cl (Syne + Lexend, turquesa), colores por tokens con modo claro y oscuro AA, componentes con estados de carga, vacío y error, y movimiento suave.

## 2. Lo que hizo cada sesión

| # | Sesión | Resultado principal |
|---|---|---|
| 1 | Auditoría y arquitectura | Recorrido con cada rol (38 pantallas), problemas priorizados y la arquitectura final de nombres, rutas, menú e inicios. |
| 2 | Sistema de diseño | 20 componentes base, tokens claro/oscuro, vitrina en `/dev/design-system`, animaciones (completar, cerrar caja, confirmar). |
| 3 | Estructura base | Barra lateral por permisos con contadores, buscador `Ctrl/⌘ K`, barra inferior en el celular, Inicio por rol y pantalla de Caja con cierre que sí se guarda. |
| 4 | Seguridad y rutas | Tratamientos por sede, reglas de acceso por ruta y API (401/403), rutas en español con redirecciones, 27 tests de seguridad. |
| 5 | Pantallas de la secretaria | Agenda nueva (día/semana/mes, carriles, filtros, arrastrar, "Deshacer"), lista y ficha única del paciente, Caja con historial, Mensajes. |
| 6 | Profesional y Administrador | Atenciones con próximo paciente y dictado dentro de la atención, Liquidaciones en 4 pasos, Reportes, pantallas de administración e Interesados en español. |
| 7 | Tareas | Módulo de Tareas con lenguaje natural, 8 reglas automáticas, tareas por lote con consentimiento y contador en el menú. |
| 8 | Perfiles personalizados | Asistente de 6 preguntas, plantillas (Contador, Recepción, Coordinador, Marketing), permisos nuevos Caja, Liquidaciones, Reportes y Tareas, Inicio de Finanzas y Comercial. |
| 9 | Pantallas secundarias | Vacaciones con tabla propia que bloquean la agenda, portal del paciente por enlace, login, elegir sede, contraseña, reserva online, Configuración por permisos, super-admin con el sistema visual. |
| 10 | QA final | Revisión independiente con 4 roles (`qa-final.md`), corrección de críticos y altos, este resumen. |

## 3. Antes y después de cada pantalla

| Pantalla (ruta) | Antes | Después | Por qué |
|---|---|---|---|
| **Entrar** (`/login`) | Formulario propio con botón negro, textos sin tildes. | Sistema de diseño: campos con ícono, mostrar/ocultar contraseña, panel de marca; mismo bloqueo de equipo compartido. | Primera impresión y coherencia (D-115). |
| **Elegir sede** (`/elegir-sede`) | Tarjeta turquesa con botones de colores fijos. | "¿Dónde trabajas hoy?": una fila grande por sede con ciudad, "Cerrar sesión" abajo. | Fácil de tocar, igual en claro y oscuro (D-115). |
| **Cambiar contraseña** (`/cambiar-clave`) | Marca "MediGest", "contrasena" sin eñe, botón negro. | "Crea tu contraseña" con campos del sistema y ayuda "Mínimo 8 caracteres". | M-01, M-02 (D-115). |
| **Barra lateral y menú** | Menú escrito a mano por rol, grupos "ESCRITORIOS / PAGINAS", la mitad de lo del Administrador sin ítem, no se plegaba en el celular. | Menú calculado desde permisos, contadores (agenda, caja, tareas), tarjeta "Hoy", selector de sede, buscador `Ctrl/⌘ K`, barra inferior de 4 accesos + "Más" en el celular. | C-04, C-06, M-04 (sesión 3). |
| **Inicio** (`/inicio`) | Cuatro inicios distintos (`/dashboard`, `/dashboard/secretary`, `/dashboard/admin` roto, `/clinic-dashboard`), solo números. | Un Inicio por rol con saludo y chips de lo pendiente: Recepción, Profesional (próximo paciente), Administración (ingresos, atendidos, inasistencias y ocupación contra el período anterior), Finanzas y Comercial; "Tus tareas de hoy". | C-05, A-N12 (sesiones 3 y 8). |
| **Agenda** (`/agenda`) | Solo semana para secretaria, tarjetas ilegibles ("S…"), confirmar/cancelar con desplegable + "Aplicar", caja metida en una pestaña. | Día en carriles por profesional o box, semana y mes; filtros visibles con contadores; huecos libres para agendar con un toque; arrastrar para mover; panel de la cita con llegada, demora, aviso, cobro y cancelar con motivo y "Deshacer"; vacaciones rayadas. | Problemas 1 y 6, A-N8, A-N9, B-11 (sesiones 5 y 9). |
| **Sala de espera** (`/sala-de-espera`) | Pantalla aparte. | Integrada al panel de la cita ("Llegó", demora, "En box ahora"); la ruta redirige a la Agenda. | Una cosa, un lugar (D-74). |
| **Caja** (`/caja`) | Pestaña "Caja del día" dentro de la Agenda, sin medio de pago, el cierre no guardaba nada. | Pantalla propia: pendientes por cobrar, cobrar desde cualquier lado con medio de pago y "Deshacer" (también el Contador, sin ver la agenda), ingresos y egresos, cierre guardado con animación, historial de días anteriores. | C-02, C-07, problema 1 (sesiones 3 y 5). |
| **Pacientes** (`/pacientes`) | "Historial paciente", búsqueda limitada, error = "No hay pacientes". | Buscar por nombre y apellido, RUT, correo o teléfono, próxima cita y última atención, estados de carga/vacío/error distintos. | C-03, problema 7 (sesión 5). |
| **Ficha del paciente** (`/pacientes/[id]`) | Datos repartidos entre ficha, "Seguimiento" y detalle de cita; valores técnicos ("male", "COMPLETED"). | Una vista con pestañas Resumen, Citas, Tratamientos, Pagos, Documentos e Historia clínica (solo para quien atiende, con `AuditLog`); el Profesional la abre desde Atenciones o el buscador aunque no tenga la lista de pacientes; consentimiento de comunicaciones; botón "Portal del paciente". | Problema 7, M-03, Ley 20.584 (sesiones 5, 7, 9 y 10). |
| **Atenciones** (`/atenciones`) | "Cita clínica" con lista plana; dictado en pantalla aparte marcada "prototipo". | Próximo paciente con "Atender" y "Atender y dictar", fichas sin cerrar bien visibles, pacientes de hoy; consola de atención con el sistema y registro de lecturas. | A-N11, A-N12 (sesión 6). |
| **Dictado por voz** (`/dictado`) | Pantalla suelta, sin conexión a la ficha. | Dentro de la atención: borrador revisable campo por campo; se borra nombre, RUT, correo y teléfono antes de enviar a la IA. **Sin probar contra Gemini** (no disponible). | A-N11, regla de anonimizar (sesión 6). |
| **Tareas** (`/tareas`) | No existía (pendientes repartidos en avisos). | Crear escribiendo ("Llamar a Juan mañana a las 10"), vistas Hoy/Semana/Todas/Hechas, Mías/Del equipo, arrastrar para reprogramar, reglas automáticas y tareas por lote. | Fase 5 del brief (sesión 7). |
| **Interesados** (`/interesados`) | "CRM" en inglés (Pipeline, Inbox, Leads), 17 botones sin texto. | En español: Embudo, Conversaciones, Resumen, Actividad, Contactos; botones con nombre y `Select`. | Problema 2, A-N10 (sesión 6). |
| **Mensajes** (`/mensajes`) | Pestaña "Inbox" del CRM. | Pantalla propia con error entendible si no hay conexión. **Sin probar con datos** (falta MongoDB). | Problema 2, C-03 (sesión 5). |
| **Chat del equipo** (`/chat`) | "Mensajeria interna". | Tokens del sistema, nombre claro. Sin probar con datos (MongoDB). | M-02 (sesiones 6 y 9). |
| **Reportes** (`/reportes`) | Repartido entre dos inicios. | 6 indicadores contra el período anterior, permiso `REPORTES`. | C-05 (sesiones 6 y 8). |
| **Liquidaciones** (`/liquidaciones`) | Una pantalla densa, "Cerrar mes y avisar" junto a "Guardar". | 4 pasos (Horas → Ajustes → Revisar → Aprobar) con un solo "Siguiente"; permiso `LIQUIDACIONES`. | M-11 (sesiones 6 y 8). |
| **Mis boletas** (`/mis-boletas`) | "Mi boleta" sin sistema. | Sistema de diseño, solo Profesional. | Sesión 6. |
| **Equipo** (`/equipo`) | "Gestionar usuarios" en 3 rutas; la Secretaria con `USERS` podía eliminar personas. | Una ruta, cabecera con buscador y "Agregar persona"; eliminar y dar permisos solo Administrador. | Problema 3, A-N4 (sesiones 4 y 6). |
| **Perfiles y cargos** (`/equipo/perfiles`) | No existía. | Asistente de 6 preguntas, plantillas, vista previa "Así verá Zensya", mínimo legal aplicado por la API. | Fase 3 del brief (sesión 8). |
| **Vacaciones** (`/vacaciones` y Configuración → Mis vacaciones) | Guardadas como JSON en avisos internos, no bloqueaban nada, textos sin tildes. | Tabla propia; solicitudes por revisar primero, "Aprobar" explica que bloquea la agenda; saldo y días seguidos por persona. | Problema 5, B-11 (sesión 9). |
| **Configuración** (`/configuracion`) | Igual para todos, mezclaba lo personal con lo de la sede; "Mi perfil" llevaba al mismo lugar. | Según permisos: Administrador (sede, reserva, correos, perfiles, tareas automáticas), Profesional (perfil, vacaciones, fichas, liquidaciones), Coordinador (boxes y tratamientos). | M-06, nota de la sesión 8 (D-119). |
| **Boxes, Tratamientos, Sede, Plantillas** (`/configuracion/*`, `/plantillas`) | Colores fijos, tratamientos compartidos entre clínicas. | Tokens del sistema, cabecera con buscador y botón con texto; tratamientos y precios por sede. | C-01, M-12 (sesiones 4 y 6). |
| **Reserva online** (`/reservar/[key]`) | Formulario con `<select>` nativo, sin consentimiento. | `Select` del sistema, casilla opcional de avisos (solo pacientes nuevos), no ofrece días de vacaciones; funciona en el celular. | Problema 8, Ley 19.628 (D-118). |
| **Portal del paciente** (`/portal/[token]`) | Maqueta dentro del menú del equipo (`/portal-paciente`). | Portal real por enlace personal: confirmar o cancelar horas, reservar otra, pagos pendientes, preferencia de avisos; sin datos clínicos. La ruta vieja redirige. | Fase 4 del brief (D-116). |
| **Notificaciones** (`/notificaciones`) | Tres lugares; panel derecho fijo de 290 px. | Campana arriba e historial; tokens del sistema. | M-05 (sesión 3). |
| **Super-admin** (`/super-admin/*`) | Colores fijos y `<select>` nativos. | Solo sistema visual (tokens, `Select`), módulos con los permisos nuevos y nombres de roles del rediseño. | Encargo de la sesión 9 (D-122). |

## 4. Migraciones

### Creadas por el rediseño (todas aditivas, idempotentes y con traspaso; ninguna borra datos)

| Migración | Qué hace | Traspaso | Cómo revertir |
|---|---|---|---|
| `20261112050000_add_payment_method_and_cash_closure` | Medio de pago opcional en pagos y movimientos; tabla `CashClosure` para el cierre de caja. | No hace falta (columnas nuevas opcionales). | En el encabezado del archivo. |
| `20261112140000_treatments_per_clinic` | Cada sede tiene su catálogo de tratamientos y precios (C-01). | `zensya_assign_treatments_to_clinics()`: asigna y copia tratamientos por sede y reapunta tratamientos de pacientes y planes. | D-63. |
| `20261112150000_add_team_categories_and_email_templates` | Crea tablas que estaban en el esquema sin migración (A-N7). | No cambia nada si ya existen (producción). | No aplica. |
| `20261112210000_add_tasks` | Tareas (`Task`, `TaskItem`, `TaskRuleSetting`) y consentimiento de comunicaciones del paciente. | Consentimiento en `null` para todos (no se supone). | En el encabezado del archivo. |
| `20261113010000_access_profiles_and_new_permissions` | `AccessProfile`, `User.accessProfileId` y permisos `CAJA`, `LIQUIDACIONES`, `REPORTES`, `TAREAS`. | `zensya_backfill_permissions()`: Caja a toda Secretaria con Agenda, Tareas a todos. | En el encabezado del archivo. |
| `20261113020000_vacation_requests` | `VacationRequest` y `VacationLimit`. | `zensya_backfill_vacations()`: copia solicitudes y límites desde `InternalAlert` (los avisos viejos se quedan). | `DROP TABLE` de ambas; los datos originales siguen en `InternalAlert`. |
| `20261113030000_patient_portal_access` | `PatientPortalAccess` (enlaces del portal, solo hash del token). | No hace falta. | `DROP TABLE "PatientPortalAccess"`. |

Al pasar a producción: `npx prisma migrate deploy` aplica las 7 en orden. Las funciones de traspaso también las llaman los seeds (`prisma/clinic-seed.ts`), así que una base de prueba nueva queda igual.

### Pendientes y deuda de base de datos

- **`20260515130000_clinic_branding`** (anterior al rediseño) falla en una base **nueva** porque repite columnas. No se editó porque ya está aplicada en producción; el script de inicio del entorno la marca como aplicada. Si se crea una base desde cero, hay que hacer lo mismo (`progreso.md`, Notas).
- **Avisos viejos de vacaciones** (`InternalAlert` tipo `VACATION` / `VACATION_LIMIT`): quedan como respaldo. Se pueden borrar más adelante con una migración aparte, después de comprobar el traspaso en producción.
- No queda ninguna tabla del esquema sin migración.

## 5. Pruebas y checks

| Comando | Qué cubre | Necesita servidor |
|---|---|---|
| `npm run test:security` / `test:security:unit` | Acceso por rol y por sede, rutas y APIs (401/403). | Sí / No |
| `npm run test:tareas` / `test:tareas:unit` | Tareas, reglas automáticas y aislamiento entre sedes. | Sí / No (base local) |
| `npm run test:perfiles` / `test:perfiles:unit` | Perfiles, mínimo legal y Contador sin datos clínicos. | Sí / No |
| `npm run test:vacaciones` | Traspaso de vacaciones y bloqueo de agenda, planes y reserva. | No (base local) |
| `npm run test:portal` | Portal del paciente: sin datos clínicos, enlace falso, revocar, permisos y sedes. | Sí |
| `npm run test:emails`, `test:billing`, `test:dashboard` | Correos, métricas de facturación e Inicio. | No |
| `npm run test:billing:api`, `test:dashboard:api` | APIs de facturación e Inicio. | Sí |
| `npm run fhir:check-mapping`, `fhir:check-conformance`, `fhir:check-validation`, `fhir:check-security` | Interoperabilidad FHIR R4. | No |

Las pruebas con servidor usan `BASE_URL=http://localhost:3000` y los datos de `npm run seed:test` (cuentas en `docs/CUENTAS-DE-PRUEBA.md`).

## 6. Lo que no se pudo probar en este entorno

- **Gemini** (dictado e IA): no disponible; el código quedó listo y anonimiza antes de enviar, sin probar ni simular.
- **MongoDB** (Mensajes y Chat del equipo): no hay `MONGODB_URI`; las pantallas muestran su estado de error.
- **Correo** (`GMAIL_USER`, `APP_PASSWORD_GMAIL`): el envío de tareas por lote queda "No se envió" con el motivo.
- **WhatsApp**: no hay integración de salida; el portal arma un enlace `wa.me` que abre la persona del equipo.
- **Reporte de QA A-02 a A-06**: no está en el repo (`docs/qa-documentacion-software/`); A-01 y los hallazgos de seguridad de la auditoría sí se corrigieron.

## 7. Revisión final (sesión 10)

Un revisor independiente (que no participó en el diseño) usó la app como persona nueva con Secretaria, Profesional, Administrador y un Contador creado con el asistente, en escritorio, celular (390 px) y modo oscuro. Informe completo y estado de cada hallazgo: `qa-final.md`.

- **0 críticos**: no hubo fuga de datos clínicos ni entre sedes (Secretaria y Contador reciben "No tienes acceso" o 403 en lo clínico; el Administrador en otra sede recibe 404). Sin desborde horizontal en 27 pantallas a 390 px.
- **6 altos, todos corregidos y verificados**: el Contador no podía cobrar ni abrir Liquidaciones, el Profesional no podía ver la historia de un paciente, el chat mostraba un texto técnico, el menú del Administrador quedaba tapado y "Agregar persona" fallaba sin explicar (D-124 a D-130).
- **Medios y bajos**: todos corregidos salvo uno (QA-13, un dato de prueba): avisos por sede, modo oscuro, toasts que tapaban botones, pacientes atrasados, roles en español, "Reprogramar", "Mis vacaciones", ~150 textos con tildes, horas ocupadas al agendar, calendario en la Agenda, RUN del personal solo para el Administrador, horas en 24 h, "Quitar de la lista", Inicio de Finanzas por defecto y contraste en oscuro (D-131 a D-135).
- Clics desde el Inicio: agendar 10, marcar llegada 3, cobrar 6, agregar paciente 3, aprobar vacaciones 2, cerrar una consulta 5, pedir vacaciones 4 (ahora uno menos: "Mis vacaciones" abre directo la pestaña).

### Pendientes para después del rediseño

1. Probar con servicios reales: correo (`GMAIL_USER`, `APP_PASSWORD_GMAIL`), MongoDB (`MONGODB_URI`) y Gemini.
2. Subir el reporte de QA original y verificar A-02 a A-06.
3. Asignar el perfil "Contador" al usuario de prueba (QA-13) si se quiere que el menú diga "Contador".
4. Pasar los modales propios de Equipo, Boxes, Tratamientos, Plantillas y Sede a `SidePanel`.
5. Corregir las horas del seed de prueba (se guardaron como UTC).
6. Revisar con el equipo legal si el portal del paciente debe mostrar la historia clínica (requiere identificación más fuerte).
