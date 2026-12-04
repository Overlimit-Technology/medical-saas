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
| 1.2 | PA02 · Recordatorio con confirmación y cancelación | PARCIAL · PA02 · Opus 5.5 · 2026-12-04 · falta: horas por servicio, botones rápidos de WhatsApp, tarea de llamada si no responde (OP01), textos editables (OP11) y porcentajes en reportes |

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
| `20261204150000_private_imaging` | PA14 | `PatientImaging.storageKey`, `storageProvider`, `mimeType` y `sizeBytes` (aditiva). Después, con autorización: `npx tsx scripts/migrate-imaging-private.ts` (simulación) y luego `--apply --delete-public`. |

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

## Bloqueados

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
