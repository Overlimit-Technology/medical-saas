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
