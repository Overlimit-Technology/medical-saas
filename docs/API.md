# API de Zensya (v1)

API de solo lectura para que otro sistema de la sede (ERP, planilla, sitio web) lea sus datos administrativos.
Plan Enterprise (funcionalidad `api_webhooks`). Nunca entrega datos clínicos.

## Llaves

- Se crean en **Configuración › API y webhooks** (solo Administrador). La llave completa se muestra una vez; se guarda su SHA-256.
- Formato `zk_` + 40 caracteres. Se envía en `Authorization: Bearer zk_…`.
- Cada llave tiene permisos: `patients:read`, `appointments:read`, `professionals:read`.
- Máximo 10 llaves activas por sede y 120 solicitudes por minuto por llave (contador compartido entre instancias).
- Revocar la corta al tiro. Crear, revocar y cada lectura quedan en el Historial de actividades.

## Endpoints

| Método y ruta | Permiso | Parámetros |
|---|---|---|
| `GET /api/v1/patients` | `patients:read` | `updatedSince` (ISO 8601), `limit` (1–200, 100 por omisión), `cursor` |
| `GET /api/v1/patients/{id}` | `patients:read` | — |
| `GET /api/v1/appointments` | `appointments:read` | `from` y `to` obligatorios (ISO 8601, máximo 93 días), `status`, `patientId`, `limit`, `cursor` |
| `GET /api/v1/professionals` | `professionals:read` | — |

Las listas responden `{ "data": [...], "nextCursor": "…" | null }`. Si `nextCursor` no es null, se pide la página siguiente con `?cursor=`.

Paciente: `id, run, firstName, lastName, secondLastName, email, phone, birthDate (AAAA-MM-DD), gender, city, active, communicationsConsent, createdAt, updatedAt`.
Cita: `id, patientId, professionalId, boxId, startAt, endAt, status, paymentStatus, confirmedAt, cancelledAt, createdAt, updatedAt`.

## Errores

`{ "error": { "code": "…", "message": "…" } }` con `400 invalid_request`, `401 unauthorized`, `403 forbidden | plan`, `404 not_found`, `429 rate_limited` o `500 server_error` (queda registrado en Super-admin › Sistema).
