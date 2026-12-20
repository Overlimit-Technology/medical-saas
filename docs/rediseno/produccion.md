# Producción: variables y procesos

La fuente de verdad en vivo es **Super-admin › Sistema › Producción lista**: muestra cada variable por nombre (nunca su valor), el estado de la clave clínica, los feriados del año en curso y del siguiente, el proveedor de IA y la última corrida correcta de cada cron, con qué falta en cada punto. Esta página explica dónde se carga cada cosa.

## Vercel (Production)

| Variable | Para qué | Estado al 2026-12-11 |
| --- | --- | --- |
| `DATABASE_URL`, `DIRECT_URL` | Base Neon | Cargadas |
| `SESSION_SECRET` | Firma de sesiones | Cargada |
| `CLINICAL_DATA_KEY` (+ `CLINICAL_DATA_KEY_PREVIOUS` mientras dure una rotación) | Cifrado de la ficha | Cargadas; rotación pendiente de terminar |
| `CREDENTIALS_ENCRYPTION_KEY` (+ `_ID`, `_KEYS_PREVIOUS`) | Tokens de Meta y segundo factor | Cargadas; rotación pendiente de terminar |
| `APP_PUBLIC_URL=https://app.zensya.cl` | Enlaces de correos y mensajes | Cargada el 11-12 |
| `CRON_SECRET` | Autoriza `/api/cron/*` | Cargada el 11-12 (la misma que en GitHub) |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Imágenes, documentos y DICOM privados | Cargadas |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `RESEND_WEBHOOK_SECRET` | Correo de campañas, rebotes | **Faltan** (sin ellas el correo sale por Gmail) |
| `GEMINI_API_KEY` | IA real | **No cargar** hasta decidir IA06 (transcripción privada) |
| `UNSUBSCRIBE_SECRET`, `PATIENT_PORTAL_SECRET` | Firmas propias de baja y portal | Opcionales (si faltan se usa `SESSION_SECRET`) |
| `MONGODB_URI` | Chat del equipo | Cargada. Ojo: también hay `MONGO_DB_NAME`, pero el código lee `MONGODB_DB_NAME` |
| Variables de Meta y WhatsApp | Canales | Faltan (las conexiones son por sede) |

## GitHub (repositorio)

- Variable `CRON_BASE_URL=https://app.zensya.cl` y secreto `CRON_SECRET`: cargados el 11-12.
- `.github/workflows/cron-crm.yml` llama cada 5 minutos a `crm-scheduled`, `crm-flows`, `messaging-queue`, `appointment-reminders?only=hourly`, `waitlist` y `appointment-automations`. **GitHub solo programa `schedule` desde la rama por defecto**: hasta que el YAML corregido llegue a `main`, estos crons no corren.
- `.github/workflows/ci.yml`: tipos, lint y `npm run test:unit` en cada push a `main` o `rediseno` y en cada PR.

## Vercel Cron (`vercel.json`, diarios)

`appointment-reminders` (13:00 UTC), `satisfaction-surveys` (23:30 UTC) y `payables` (12:00 UTC).

## Datos

- Feriados: `npx tsx scripts/sync-holidays.ts --year=AAAA` (simulación) y `--apply`. Cargados 2026 (18) y 2027 (19) el 11-12.
- Clave clínica: `CryptoCanary` tiene su fila (verificada el 11-12).
- **Paso a producción:** seguir [`paso-a-produccion.md`](paso-a-produccion.md) (base primero, después `main`).
- Migraciones de `rediseno` que faltan en producción antes de pasar a main (todas solo agregan tablas o columnas): `20261211120000_dicom_studies`, `20261212120000_rate_limit_hits`, `20261212130000_error_events`, `20261214120000_treatment_control_interval`, `20261214130000_adverse_events`, `20261214140000_resource_maintenance`, `20261214150000_api_keys`, `20261214160000_webhooks`, `20261214170000_team_chat_groups`, `20261214180000_group_online_resource_units`, `20261214190000_landing_pages`, `20261214200000_inventory` y `20261214210000_prescriptions`. Sin la segunda el límite de solicitudes sigue funcionando, pero en memoria; sin la tercera los errores solo quedan en el log de Vercel.
- Opcional: `ERROR_ALERT_EMAIL` (Vercel) para recibir un correo cuando aparece un error nuevo.
