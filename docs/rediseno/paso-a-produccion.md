# Paso a producción: migraciones y `rediseno` → `main`

Guía para aplicar las migraciones pendientes en la base de producción y llevar `rediseno` a `main`. Se preparó el 2026-12-14 con `rediseno` en `7bc97ea`. Si `rediseno` avanzó después, revisa el paso 1 de nuevo.

**Resumen:** primero la base y después el código. Las 13 migraciones solo agregan tablas, columnas e índices: no borran ni cambian datos. El código que hoy corre en producción sigue funcionando con la base ya migrada, así que no hay una ventana en la que algo se rompa. Al revés no sirve: si el código nuevo llega antes que las tablas, las pantallas nuevas fallan.

Tiempo estimado: 20–30 minutos. Conviene hacerlo de noche (hora de Chile), por el paso 4.

---

## 0. Antes de empezar

- [ ] **Tu copia `medigest` (en `main`) tiene trabajo sin commit.** Son 47 archivos y está 172 commits detrás de `origin/main`. Nada de esta guía la toca, pero después de subir a `main` un `git pull` ahí va a chocar:
  - La carpeta `prisma/migrations/20260925120000_add_meta_channel_credentials/` está sin seguimiento en tu copia y ya existe en `origin/main`, así que git se niega a sobrescribirla.
  - Varios archivos que modificaste también cambiaron en `main`.
  - Decide antes qué hacer con esos cambios: guardarlos en una rama, un `git stash` o descartarlos.
- [ ] Ten a mano la URL **directa** de Neon de producción (la que **no** dice `-pooler`). Está en tu archivo de credenciales.
- [ ] Revisa que el CI de `rediseno` esté en verde: https://github.com/Overlimit-Technology/medical-saas/actions (el último run, `7bc97ea`, quedó en verde).

## 1. Qué se va a aplicar

`main` no tiene ningún commit que `rediseno` no tenga, así que el paso a `main` es un avance directo: no hay merge ni conflictos.

Migraciones que `main` no tiene, en el orden en que se aplican:

| # | Migración | Qué hace | Toca tablas existentes |
| --- | --- | --- | --- |
| 1 | `20261211120000_dicom_studies` | 3 tablas de estudios DICOM | Columna opcional `PatientImaging.imagingStudyId` y su índice único (vacía: instantáneo) |
| 2 | `20261212120000_rate_limit_hits` | Tabla del límite de solicitudes | No |
| 3 | `20261212130000_error_events` | Tabla de errores agrupados | No |
| 4 | `20261214120000_treatment_control_interval` | Controles por tratamiento | Columna opcional `Treatment.controlEveryDays` |
| 5 | `20261214130000_adverse_events` | Tabla de eventos adversos | No |
| 6 | `20261214140000_resource_maintenance` | Mantenciones de equipos | Columnas opcionales en `Resource` |
| 7 | `20261214150000_api_keys` | Claves de la API | No |
| 8 | `20261214160000_webhooks` | Webhooks y su cola | **Índices nuevos en `Appointment` y `Patient`** (ver paso 4) |
| 9 | `20261214170000_team_chat_groups` | Grupos del chat del equipo | No |
| 10 | `20261214180000_group_online_resource_units` | Cupos grupales online y unidades | `Resource.units` (por defecto 1) y `GroupSession.onlineBooking` (por defecto false) |
| 11 | `20261214190000_landing_pages` | Páginas de campaña | Columna opcional `ClinicPageView.landingId` con índice y FK (vacía: instantáneo) |
| 12 | `20261214200000_inventory` | Inventario (bodegas, productos, stock, movimientos e insumos por tratamiento) | No: solo tablas nuevas que apuntan a `Clinic`, `User` y `Treatment` |
| 13 | `20261214210000_prescriptions` | Recetas con vademécum | No: una tabla nueva, sin claves foráneas |

Sobre las columnas con valor por defecto (n.º 10): en Postgres 11 y posteriores (Neon lo es) se agregan sin reescribir la tabla.

## 2. Punto de restauración en Neon

- [ ] En la consola de Neon, en el proyecto de producción: **Branches → Create branch**, desde la rama principal en el momento actual. Nómbrala, por ejemplo, `antes-rediseno-2026-12-14`.

Es la red de seguridad: si algo saliera muy mal, permite recuperar la base tal como estaba. No debería hacer falta, porque nada borra datos. Bórrala unos días después, cuando todo esté estable.

## 3. Revisar el estado (no cambia nada)

En PowerShell:

```powershell
cd C:\Users\FTEZe\Documents\Programacion\Overlimit\medigest-noche
```

```powershell
git fetch origin; git status -sb
```

Debe decir que está al día con `rediseno` (o en `7bc97ea` o después).

> ⚠️ El `.env` de esta copia ya apunta a Neon (host `ep-shy-term-aitiap6n…`). Sin el paso siguiente, Prisma usaría esa base. Confirma en Neon que ese host es el de **producción**. Igual conviene fijar la URL a mano para no depender del `.env`.

Fija la URL directa solo en esta ventana. Reemplaza el texto entre comillas; la URL no queda guardada en ningún archivo:

```powershell
$env:DATABASE_URL = "PEGA-AQUI-LA-URL-DIRECTA-DE-PRODUCCION"
```

```powershell
npx prisma migrate status
```

**Lo esperado** (el texto exacto puede variar un poco): algo como «13 migrations found in prisma/migrations have not yet been applied», con exactamente los 13 nombres de la tabla de arriba. (Es el total del repositorio, 126, menos las 113 que ya están aplicadas.)

**Detente y avísame si:**
- aparece una migración distinta a esas 13 como pendiente;
- dice que alguna migración «failed»;
- dice que la base tiene cambios que no están en las migraciones (*drift*).

## 4. Aplicar las migraciones

La n.º 8 crea dos índices en `Appointment` y `Patient` sin `CONCURRENTLY`, porque Prisma corre cada migración dentro de una transacción. Mientras se construyen, esas dos tablas no aceptan escrituras (agendar, editar pacientes); las lecturas siguen funcionando. Con el volumen actual son segundos, pero por eso conviene un horario tranquilo.

```powershell
npx prisma migrate deploy
```

**Lo esperado:** las 13 aparecen como aplicadas y termina con «All migrations have been successfully applied».

```powershell
npx prisma migrate status
```

**Lo esperado:** «Database schema is up to date!»

Borra la URL de la ventana:

```powershell
Remove-Item Env:DATABASE_URL
```

**Si una migración falla a la mitad:** no sigas con el paso 5. Copia el error y avísame. Cada migración corre en su propia transacción, así que la que falló no deja nada a medias y las anteriores quedan aplicadas (eso no es un problema: el código actual las tolera). La salida típica es corregir la causa, `npx prisma migrate resolve --rolled-back <nombre>` y volver a correr `migrate deploy`.

## 5. Llevar `rediseno` a `main`

Es un avance directo. Si `main` hubiera cambiado mientras tanto, git lo rechaza en vez de pisar nada. No usa `--force`.

```powershell
git fetch origin; git push origin refs/remotes/origin/rediseno:refs/heads/main
```

- [ ] Vercel empieza solo el despliegue de producción de `main`. Síguelo en el panel de Vercel hasta que diga **Ready**.
- [ ] El CI de `main` corre en GitHub Actions. Debe quedar en verde, como el de `rediseno`.

Con esto llegan también:
- el workflow `cron-crm.yml` corregido, con el paso nuevo de **webhooks**. GitHub solo programa los crons desde la rama por defecto, así que empiezan a correr ahora: cada 5 minutos, `crm-scheduled`, `crm-flows`, `messaging-queue`, recordatorios por hora, lista de espera, automatizaciones y webhooks;
- el cron diario `payables` en `vercel.json`;
- el workflow `ci.yml`.

## 6. Revisión después del despliegue

- [ ] **Super-admin › Sistema › Producción lista:** sin variables nuevas en rojo. Las únicas variables nuevas del código son `ERROR_ALERT_EMAIL` (opcional) y `WEBHOOKS_ALLOW_PRIVATE`, que **no** debe existir en producción (es solo para pruebas locales).
- [ ] **GitHub → Actions → cron-crm:** a los 5–10 minutos debe aparecer la primera corrida programada, con todos los pasos en verde (incluido «webhooks»). Si un paso da 401, el `CRON_SECRET` de GitHub no coincide con el de Vercel.
- [ ] **Vercel → Settings → Cron Jobs:** aparecen los 3 diarios (`appointment-reminders`, `satisfaction-surveys` y `payables`).
- [ ] Prueba rápida en https://app.zensya.cl con tu cuenta de administración. Basta con que cada pantalla abra sin error:
  - Eventos › **Páginas** (lista vacía y «Crear y editar»).
  - Configuración › **Recursos** (selector «Unidades»).
  - **Sala kine**.
  - **Eventos adversos**.
  - El panel de una **sesión grupal** en la Agenda (casilla «Ofrecer los cupos en la reserva online»).
  - Configuración › **API y webhooks**.
- [ ] Vercel → Logs: sin errores 500 nuevos en la primera media hora.

## 7. Si algo sale mal

| Qué pasa | Qué hacer |
| --- | --- |
| El build de Vercel falla | Producción sigue con el despliegue anterior (Vercel no cambia si el build no termina). Avísame con el log. La base ya migrada no molesta al código anterior. |
| El despliegue queda listo pero algo grave falla | Vercel → Deployments → el despliegue anterior → **Instant Rollback**. **No** reviertas la base: el código anterior funciona con las tablas nuevas. |
| Hay que deshacer el commit en `main` | No hagas `push --force`. Me avisas y preparo un `git revert` normal. |
| La base quedó mal (muy improbable) | Restaurar desde la rama de Neon del paso 2. Se pierde lo escrito después de crearla, así que es el último recurso. |

## 8. Después

- [ ] Actualizar tu copia `medigest` (ver paso 0) cuando hayas decidido qué hacer con sus cambios sin commit.
- [ ] Borrar la rama de Neon del paso 2 cuando todo lleve unos días estable.
- [ ] Pendientes que no bloquean este paso:
  - Rotar `CLINICAL_DATA_KEY` y `CREDENTIALS_ENCRYPTION_KEY` y volver a cifrar lo guardado.
  - Unificar `MONGO_DB_NAME` / `MONGODB_DB_NAME`.
  - Cargar `ERROR_ALERT_EMAIL` (opcional).
  - Sacar de «Próximamente» en zensya.cl lo que ya existe.
