# API y webhooks de Zensya (v1)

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

## Webhooks

Se configuran en la misma pantalla (máximo 5 destinos por sede). Zensya revisa cada 5 minutos qué citas y pacientes
se crearon o cambiaron y envía un POST por registro con su **estado actual** (si un registro cambió varias veces
entre dos revisiones llega un solo aviso).

| Evento | Cuándo |
|---|---|
| `appointment.created` | Cita nueva |
| `appointment.updated` | Cambió la hora, el estado, el pago u otro dato de la cita |
| `appointment.cancelled` | La cita se anuló |
| `patient.created` | Paciente nuevo |
| `patient.updated` | Cambió un dato del paciente |

Cuerpo: `{ "id": "<id del envío>", "type": "<evento>", "createdAt": "…", "clinicId": "…", "data": { …igual que en la API… } }`.

Cabeceras: `Zensya-Event`, `Zensya-Delivery` (sirve para descartar duplicados) y `Zensya-Signature: t=<unix>,v1=<hex>`.

**Verificar la firma:** calcula HMAC-SHA256 con el secreto (`whsec_…`, se muestra una vez al crear el destino) sobre
`"<t>.<cuerpo crudo>"`, compáralo en tiempo constante con `v1` y rechaza si `t` tiene más de 5 minutos.

```js
const [, t, v1] = header.match(/^t=(\d+),v1=([0-9a-f]{64})$/);
const ok = crypto.timingSafeEqual(crypto.createHmac("sha256", secret).update(`${t}.${rawBody}`).digest(), Buffer.from(v1, "hex"))
  && Math.abs(Date.now() / 1000 - Number(t)) < 300;
```

Responde 2xx en menos de 10 segundos para darlo por recibido. Si no, se reintenta a 1, 5 y 30 minutos, y a 2, 6 y
12 horas; después queda como fallido. Tras 30 fallos seguidos el destino se pausa y se avisa al administrador.
El botón **Probar** envía un evento `ping`. Solo se aceptan direcciones `https` públicas: la IP se revisa al conectar
(no se puede apuntar a redes internas ni con un DNS que cambie) y no se siguen redirecciones. El historial de envíos
se guarda 30 días.

El envío lo dispara `/api/cron/webhooks` desde el workflow `cron-crm` (cada 5 minutos, rama principal).

## Conectar con otras apps sin programar (Zapier, Make, n8n)

1. Crea el disparador de webhook en la app: en Zapier, **Webhooks by Zapier › Catch Hook**; en Make, **Webhooks › Custom webhook**; en n8n, el nodo **Webhook**. Copia la dirección `https` que te entrega.
2. En Zensya, en **Configuración › API y webhooks**, pega esa dirección en «Dirección (https)», elige los eventos y pulsa «Agregar webhook».
3. Pulsa **Probar**: llega un `ping` y la app ya puede mapear los campos del cuerpo (`type`, `data…`).
4. Agrega los pasos siguientes en la app (Google Sheets, CRM externo, Slack, correo).

Para consultar datos, usa un paso HTTP con `Authorization: Bearer zk_…` contra los endpoints de arriba. Si la app
permite un paso de código, verifica `Zensya-Signature` como se indica en «Verificar la firma».

No sirven destinos que respondan con una redirección (por ejemplo, una app web de Google Apps Script): el envío no
sigue redirecciones y lo daría por fallido.

