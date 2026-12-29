# Avance de funciones (auditoría del 8-12-2026)

Base: `entregables/2026-12-08-auditoria-pendientes-zensya.md` (Obsidian), 107 funciones. Cuenta: ✅ = 1, 🟡 = 0,5, ❌ y ❓ = 0. «Hecha» quiere decir hecha en código y probada en local; lo que depende de una cuenta o un trámite externo queda 🟡.

| Fecha | ✅ | 🟡 | ❌ | ❓ | Avance |
|---|---|---|---|---|---|
| 8-12 (auditoría) | 29 | 47 | 25 | 6 | 49 % |
| 14-12 | 41 | 40 | 21 | 5 | 57 % |
| 21-12 | 50 | 36 | 16 | 5 | 64 % |
| 21-12 (noche) | 57 | 32 | 16 | 2 | 68 % |
| 21-12 (cierre) | 68 | 25 | 12 | 2 | 75 % |
| 29-12 | 71 | 24 | 10 | 2 | 78 % |

## Cambios desde el 14-12

| Función | Antes | Ahora | Por qué |
|---|---|---|---|
| F-020 Inventario | ❌ | ✅ | `68ce725`: bodegas, lotes, movimientos, insumos por tratamiento y avisos. |
| F-006 Recetas con vademécum | ❌ | ✅ | `ec5384c` y la fase 4.1 del equipo (`5d5d1ae`, mezcladas en `cf90c0e`). Falta cargar el vademécum real del ISP. |
| F-019 Portal del paciente | 🟡 | ✅ | Ya tenía reagendar y firmar; suma recetas (`ec5384c`) y pagar deudas (`cc68e47`). |
| F-057 Pagos en línea (CO01) | ❌ | 🟡 | Fase 3 del equipo con Mercado Pago. Cada clínica debe conectar su cuenta. |
| F-076 Cobro de la suscripción (PS02) | ❌ | 🟡 | `68a40b2` con Flow. Falta la cuenta de Flow y activar la cobranza por clínica. |
| F-079 Saldo de WhatsApp (PS05) | ❌ | 🟡 | `WhatsAppUsage`: cupo mensual, avisos al 80 % y 100 % y cobro por mensaje extra. No es un saldo prepago. |
| F-017 Citas grupales y por turnos | 🟡 | ✅ | «Cualquier profesional» (`1f41a85`). Los cupos grupales en la reserva y arrastrar la sesión ya estaban (`7b33349`). |
| F-030 Tareas automáticas de citas | 🟡 | ✅ | Disparador «Consentimiento enviado y sin firmar» y vista previa. El cron ya está en `cron-crm.yml`; falta que el equipo defina `CRON_SECRET` en GitHub. |
| F-032 Chat interno | 🟡 | ✅ | Grupos (ya estaban) y ahora menciones con aviso en la campana. Queda una revisión de configuración en producción: `MONGO_DB_NAME` contra `MONGODB_DB_NAME`. |
| F-078 Almacenamiento con barra de uso | 🟡 | ✅ | Cuenta firmas, logos, portadas e imágenes de campañas; revisado en el navegador. |
| F-002 Confirmaciones de citas | 🟡 | ✅ | Lo que faltaba ya está: botones «Confirmar» y «Cancelar» en WhatsApp (fase 2.2 del equipo), texto del correo editable por sede (`resolveEmailTemplate`), tarea si no confirma (automatización «La cita sigue sin confirmar») y enlaces sin `localhost` (`publicAppUrl` falla en producción sin `APP_PUBLIC_URL`). El cron está en `vercel.json` y `cron-crm.yml`. |
| F-015 Autogestión de citas | 🟡 | ✅ | El recordatorio y el correo al agendar llevan «Confirmar, cancelar o cambiar la hora»; el portal tiene «Cambiar hora». Lo que la bloqueaba era F-002. |
| F-007 Documentos personalizables | 🟡 | 🟡 | Tablas en plantillas y, desde el 29-12, letra incrustada: «≥», griego, cirílico y todos los acentos salen tal cual (D-332). Falta el envío por WhatsApp con el archivo, que depende de Meta. |
| F-109 Regla «sin pestañas nuevas» | 🟡 | ✅ | Revisados los 41 casos: lo propio abre en visor o diálogo, y las excepciones quedan anotadas en D-230. |
| F-004 Consentimientos informados | 🟡 | ✅ | Firmar desde el portal (ya estaba) y ahora la regla de OP01 «Enviar el consentimiento para firmar». Falta solo la plantilla de Meta `firma_consentimiento`, que es de Meta. |
| F-001 Agendamiento online | 🟡 | ✅ | Feriados por región de la sede (`HolidayService`), cupos grupales, «Avísame si se libera» y «Cualquier profesional» ya están. En producción falta que el equipo cargue los feriados (`scripts/sync-holidays.ts --apply`). |
| F-105 `/legacy-access` | ❓ | ✅ | El equipo la eliminó (`679e472`, 20-12): sin `LEGACY_SOFTWARE_URL` se entra a la plataforma nueva. |
| F-089 Medición y landings | ❓ | 🟡 | En `main` del sitio ya están `VITE_MARKETING_API=https://app.zensya.cl`, las pruebas A/B y las landings. Falta publicar el sitio (hoy muestra «Próximamente») y recorrerlo. |
| F-090 Tickets de soporte | ❓ | 🟡 | El sitio tiene el formulario `/ayuda#soporte`: lo envía a un Apps Script (`docs/tickets/`) o, si no hay endpoint, abre WhatsApp o un correo. Falta definir `VITE_TICKET_ENDPOINT` y publicar el sitio. |
| F-033 Flujo de caja | 🟡 | ✅ | Los pagos en línea ya entraban por la caja; se suman los que quedaron «por aplicar». Revisar con datos reales queda para producción. |
| F-022 Remuneraciones | 🟡 | ✅ | Recorrido completo en el navegador: sesiones, reglas, bono, aprobación, cierre con aviso (sin envío) e impresión. |
| F-021 Pagos y gastos | 🟡 | ✅ | Revisado en el navegador: respaldo en el visor, pago, aviso de vencimiento y cron con secreto. En producción falta `CRON_SECRET`. |
| F-046 Encuestas de satisfacción | 🟡 | ✅ | Salen por WhatsApp o correo vía `MessagingService`, con el consentimiento de encuestas (no el de publicidad). Falta la plantilla de Meta y `CRON_SECRET`. |
| F-045 Email marketing | 🟡 | ✅ | Campaña completa en local (prueba, envío, apertura, clic, baja). El modo de prueba ahora también frena Resend. En producción faltan `RESEND_*` y `APP_PUBLIC_URL`. |
| F-096 Envíos masivos | 🟡 | ✅ | Inmediato y programado por el cron, revisados en local. En producción faltan `CRON_SECRET` y `APP_PUBLIC_URL`. |
| F-098 Automatizaciones del CRM | 🟡 | ✅ | Pruebas nuevas del motor contra la base (5/5). Falta configurar el cron en GitHub (`CRON_BASE_URL` y el secreto). |
| F-070 Respuestas sugeridas IA | 🟡 | ✅ | Usan profesionales, precios con abono, enlace de reserva, respuestas rápidas y el sitio web. Falta solo la clave de IA en producción. |
| F-074 Asistente con tu web (IA12) | ❌ | ✅ | CRM › Configuración › Asistente IA lee el sitio (portada y 4 páginas, con descarga segura) y lo suma a lo que sabe la IA. |
| F-103 Fichas por especialidad y odontograma | 🟡 | ✅ | Odontograma desde el 14-12. Ahora revisada la edición como administración: versiones, conflicto 409 y volver a fábrica. |
| F-073 Laboratorio del agente (IA11) | ❌ | ✅ | CRM › Configuración › Asistente IA › «Probar el asistente»: conversar como paciente y ver la respuesta real, sin guardar nada. |
| F-023 Laboratorios y exámenes | 🟡 | ✅ | Importar el resultado en FHIR R4 (JSON) llena el formulario, con aviso si el RUN no coincide. Revisado en el navegador. |
| F-066 Reportes IA (IA04) | ❌ | ✅ | «Lectura del período» en Reportes: hallazgos por reglas siempre, y resumen y preguntas con IA sobre cifras agregadas. Falta solo la clave de IA. |
| F-042 Conexión con otras apps (OP13) | ❌ | ✅ | La API y los webhooks (F-062) ya permitían conectar Zapier, Make o n8n. Ahora hay una guía paso a paso en la pantalla y en `docs/API.md`. |
| F-008 Telemedicina | ❌ | ✅ | `bd24840`: cada profesional pone su sala de Meet, Zoom o Teams y la cita por videollamada lleva el enlace en la agenda, el correo, el portal y la consulta. Falta aplicar su migración en producción. |
| F-011 Salas y equipos | 🟡 | ✅ | `1e0ae67`: la reserva por internet, el cambio de hora y la lista de espera respetan salas, equipos y el box de las sesiones grupales. |
| F-047 Redes sociales de la clínica | ❌ | 🟡 | Calendario de publicaciones con aviso en Tareas el día que toca. Falta que se publique solo, que depende de la aprobación de Meta. |
| F-014 Imágenes del paciente | 🟡 | ✅ | Lo último que faltaba: las fotos HEIC del iPhone se convierten solas a JPG al subirlas (D-333). |

Sin cambio de estado, pero con avance: F-069 asistente de reservas (ya contesta en el chat del sitio; WhatsApp e Instagram esperan a Meta) y F-072 agente del CRM (además deja al interesado en el CRM; falta agendar solo y los canales de Meta). Del equipo: F-018 DICOM (completo en código, falta probarlo con estudios reales), F-055 bandeja y F-086 WhatsApp por sede (falta Meta real), F-097 reputación (falta la aprobación de Google).
