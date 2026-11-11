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

