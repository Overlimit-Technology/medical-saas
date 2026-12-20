# CRM de mensajería (WhatsApp, Instagram y Messenger)

Bandeja unificada, conexión de canales, plantillas de WhatsApp y "Preguntar a la IA". Implementa el diseño aprobado "CRM Mensajería Zensya". Funciona hoy en **modo prototipo** (datos de ejemplo, Meta e IA simulados) y pasa a real **solo cambiando variables de entorno**.

Documentos relacionados: `docs/CRM-META-TECH-PROVIDER.md` (app de Meta, Embedded Signup, webhook, plantillas) y `docs/investigacion/05-meta-tech-provider.md` (fuentes de Meta).

---

## 1. Cómo probarlo en local (modo prototipo)

Requisitos: Node 20+, una base Postgres **local** con los datos de prueba (`npm run seed:test`, ver `docs/CUENTAS-DE-PRUEBA.md`). No hace falta MongoDB, Meta ni clave de IA.

```powershell
# En la carpeta del proyecto (PowerShell)
$env:DATABASE_URL   = "postgresql://USUARIO:CLAVE@localhost:5432/TU_BASE_LOCAL"   # solo base local
$env:SESSION_SECRET = "cualquier-texto-largo-solo-para-local-1234567890"
$env:MAIL_DRY_RUN   = "1"
$env:CRM_DEMO_MODE  = "1"
npx next dev -p 3031
```

Abrir **http://localhost:3031**, entrar y elegir la sede **Centro**.

| Cuenta (clave en `docs/CUENTAS-DE-PRUEBA.md`) | Rol | Qué ver |
|---|---|---|
| `admin.centro.test@medigest.test` | Administrador | Todo: bandeja, IA, Configuración > CRM (canales y plantillas, crear plantilla) |
| `secretaria.centro.seed@medigest.test` | Secretaria (permiso "Chat Meta") | Bandeja e IA; no ve Configuración > CRM de canales |
| `doctor.general.seed@medigest.test` | Doctor sin "Chat Meta" | No ve "Mensajes" (prueba de permisos) |

Qué probar:

- **Mensajes** (menú lateral, `/mensajes`): las 8 conversaciones de ejemplo de "Clínica Demo" (+56 9 0000 01xx). La insignia **"Modo prototipo"** aparece bajo el título; al pulsarla se ofrece **reiniciar los datos de ejemplo**.
- Pestañas Mías / Sin asignar / Todas con contadores, búsqueda, filtros por canal, estado y "No leídos".
- Chat: enviar texto (pasa a enviado ✓, a los 2 s entregado ✓✓ y a los 6 s leído ✓✓ turquesa), respuestas rápidas, adjuntar foto/audio/PDF (se valida tipo y tamaño por canal; el envío se simula), botones de estado Abierta/Pendiente/Resuelta y "Asignar" (dejan mensajes de sistema).
- **Hernán Castro**: ventana de 24 h vencida → texto libre bloqueado, selector de plantillas aprobadas con variables y vista previa.
- **Antonia Reyes** (foto y audio), **Diego Morales** (Messenger con PDF), **Catalina Vera** (Instagram, sin vincular: "Vincular a paciente" con pacientes ficticios y luego "Agendar cita").
- "Simular respuesta del contacto" (solo prototipo): reabre la ventana, suma no leídos y reabre conversaciones resueltas.
- **Preguntar a la IA** (ícono ✦ en la lista): "¿quién preguntó por precios esta semana?", "resume la conversación con Martín", "¿qué pacientes están esperando respuesta?", "¿qué reclamos hay abiertos?". Las fuentes salen como chips que abren la conversación.
- **Configuración > Contactabilidad & CRM > CRM**: tarjetas WhatsApp, Instagram y Messenger con "Estado de ejemplo (solo prototipo)" (sin conectar / conectando / conectado / error), "Simular paso siguiente", desconectar, y la tarjeta **Plantillas de WhatsApp** (filtros por estado y "Crear plantilla" con validación de nombre y vista previa).
- Celular: con menos de 700 px de ancho la bandeja se apila lista → chat → ficha (el menú de la app parte colapsado en pantallas angostas).
- Tema: botón de luna en la lista (Claro → Oscuro → Sistema; se recuerda en el navegador).

**Reiniciar los datos de ejemplo**: botón "Modo prototipo" → "Reiniciar datos de ejemplo", o reiniciar el servidor (en memoria se pierden solos).

### Pruebas automáticas

```powershell
$env:DATABASE_URL = "postgresql://...base local..."   # las unitarias no se conectan, pero el módulo la exige
npm run test:crm          # reglas (24 h, estados, asignación, adjuntos), prototipo aislado, IA simulada,
                          # seudonimización para Gemini, Instagram/Messenger contra el Graph falso
npm run test:crm:api      # HTTP contra el servidor en modo prototipo (puerto 3031, comando de arriba)
npm run test:crm:channels # HTTP en modo real contra el Graph falso (ver sección 2)
npm run test:meta         # pruebas previas de WhatsApp (siguen pasando)
```

## 2. Probar el modo real sin Meta (Graph falso)

```powershell
$env:DATABASE_URL="postgresql://...base local..."; $env:SESSION_SECRET="texto-largo-local"; $env:MAIL_DRY_RUN="1"
$env:META_CHAT_STORE="memory"                 # bandeja real en memoria (sin Mongo), solo fuera de producción
$env:META_GRAPH_BASE_URL="http://127.0.0.1:4010"
$env:META_APP_ID="123456789"; $env:META_APP_SECRET="fake-app-secret"
$env:META_EMBEDDED_SIGNUP_CONFIG_ID="999000111"; $env:META_PAGES_LOGIN_CONFIG_ID="888000111"
$env:META_WEBHOOK_VERIFY_TOKEN="verify-token-test"
$env:CREDENTIALS_ENCRYPTION_KEY = node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
npx next dev -p 3032
# Otra terminal: npm run meta:fake-graph  (o deja que npm run test:crm:channels lo levante)
```

En Configuración > CRM aparece "Modo de prueba (Graph falso)" con "Simular conexión" en las tres tarjetas. `npm run test:crm:channels` conecta Instagram (una página) y Messenger (elige entre dos), recibe mensajes firmados por el webhook, responde, envía un PDF, aplica acuses de lectura y desconecta.

## 3. Pantallas

| Pantalla | Ruta | Quién | Qué hace |
|---|---|---|---|
| Mensajes | `/mensajes` (y la pestaña Inbox de `/crm`) | ADMIN o permiso "Chat Meta" | Bandeja unificada: lista, chat, ficha lateral, IA. `/chat-meta` redirige aquí. |
| Conectar canales | Configuración > Contactabilidad & CRM > CRM | ADMIN | Conectar/desconectar WhatsApp, Instagram y Messenger; plantillas de WhatsApp. |

**Ficha lateral**: canal y teléfono/usuario; si el contacto está vinculado a un paciente de la sede, correo, edad y sus últimas 5 citas; etiquetas (agregar/quitar); estado y asignado; "Agendar cita" (crea la cita real con `AppointmentsService`, revisa choques de horario; exige permiso de Agenda) y "Abrir ficha clínica" (`/patients/{id}`, exige permiso de Pacientes). "Vincular a paciente" busca pacientes de la sede (permiso de Pacientes).

**Reglas de negocio** (`src/domain/messaging/inboxRules.ts`):
- Texto libre solo dentro de 24 h desde el último mensaje del contacto (WhatsApp, Instagram y Messenger). Fuera de ella, WhatsApp solo con plantilla aprobada (no de autenticación); Instagram/Messenger quedan bloqueados.
- Estados Abierta/Pendiente/Resuelta; un mensaje nuevo reabre una conversación Resuelta (Pendiente se mantiene). Cada cambio de estado o asignación deja un mensaje de sistema.
- Responder una conversación sin asignar la asigna a quien responde.
- Asignación solo a personas del equipo con acceso a la bandeja (ADMIN o "Chat Meta") de la misma sede.
- Adjuntos salientes: WhatsApp fotos JPG/PNG 5 MB, audio 16 MB, documentos 100 MB; Messenger 25 MB (fotos, audio, PDF/Office); Instagram fotos 8 MB y audio 25 MB (sin documentos). Además un tope del servidor `CRM_ATTACHMENT_MAX_MB` (4 MB por defecto, por el límite de 4,5 MB de Vercel). Se revisa la firma del archivo, no solo el tipo declarado.

## 4. Variables de entorno

Nada de esto lleva valores reales en el repositorio: se cargan en Vercel > Settings > Environment Variables.

### Modo prototipo

| Variable | Valor prototipo | Valor real | Qué cambia |
|---|---|---|---|
| `CRM_DEMO_MODE` | `1` | *(vacía o `0`)* | Bandeja, canales, plantillas e IA usan el almacén de ejemplo y Meta/IA simulados. Insignia "Modo prototipo". Por defecto apagado; se puede encender en Preview/producción solo con esta variable. |
| `CRM_DEMO_STORE` | `memory` (defecto) o `mongo` | — | Dónde viven los datos de ejemplo. `mongo` usa colecciones con prefijo `crm_demo_` (recomendado en Vercel, donde hay varias instancias). Nunca comparte colecciones con la bandeja real. |

### Meta (ver `docs/CRM-META-TECH-PROVIDER.md` para obtener cada valor)

| Variable | Ejemplo | Para qué |
|---|---|---|
| `META_APP_ID` | `` | ID de la app de Meta. |
| `META_APP_SECRET` | `` | Firma del webhook y canje del code. Solo servidor. |
| `META_EMBEDDED_SIGNUP_CONFIG_ID` | `` | `config_id` de Embedded Signup (WhatsApp). |
| `META_PAGES_LOGIN_CONFIG_ID` | `` | **Nueva.** `config_id` de Facebook Login for Business con permisos de páginas (`pages_show_list`, `pages_manage_metadata`, `pages_messaging`, `instagram_basic`, `instagram_manage_messages`). Sin ella, las tarjetas de Instagram y Messenger explican que falta. |
| `META_WEBHOOK_VERIFY_TOKEN` | `` | Texto que también se escribe en el panel de Meta. |
| `CREDENTIALS_ENCRYPTION_KEY` | `` | 32 bytes (base64 o hex) para cifrar los tokens de WhatsApp, páginas e Instagram. |
| `CREDENTIALS_ENCRYPTION_KEY_ID` / `CREDENTIALS_ENCRYPTION_KEYS_PREVIOUS` | `k1` / `` | Rotación de clave. |
| `META_GRAPH_API_VERSION` | `v27.0` | Versión de Graph. |
| `META_TEMPLATE_DAILY_RECIPIENTS_LIMIT` | `250` | Contactos distintos con plantilla en 24 h (se muestra en la tarjeta de WhatsApp). |
| `META_MEDIA_MAX_MB` | `16` | Tope al abrir adjuntos recibidos. |
| `META_GRAPH_BASE_URL`, `META_CHAT_STORE=memory` | — | **Solo desarrollo/pruebas**; se ignoran en producción. |

### Bandeja e IA

| Variable | Ejemplo | Para qué |
|---|---|---|
| `MONGODB_URI`, `MONGODB_DB_NAME` | `` | Bandeja real (colecciones `meta_chat_*`). Ya existían. |
| `CRM_ATTACHMENT_MAX_MB` | `4` | Tope de archivos que se envían desde la bandeja. |
| `CRM_AI_PROVIDER` | `simulado` \| `gemini` | Sin valor: simulado en prototipo y Gemini en modo real. |
| `GEMINI_API_KEY` | `` | Clave de Gemini (ya existía para otras funciones de IA). |
| `CRM_AI_MODEL` | `` | Modelo para la bandeja; si falta usa `GEMINI_MODEL` y luego `gemini-3.5-flash-lite`. |
| `CRM_AI_PATIENT_DATA_OK` | `1` | **Obligatoria para usar Gemini con chats reales.** Confirma que la clave es de un plan de pago con condiciones que no usan los datos para entrenar. Sin ella la IA responde con un error claro. |
| `CRM_AI_DAILY_LIMIT` | `200` | Preguntas por sede y día. |

## 5. IA "Preguntar a la IA"

- Interfaz `ChatAssistantProvider` (`src/server/chat-meta/assistant/types.ts`) con dos implementaciones: **simulado** (determinista; busca, filtra y resume los datos reales de la bandeja; mismas preguntas → misma respuesta) y **Gemini** (reutiliza `src/server/ai/providers/gemini.ts`).
- Contexto acotado: solo conversaciones de la sede de la sesión (máximo 60 conversaciones recientes y 30 mensajes por conversación), solo para ADMIN o "Chat Meta". La pregunta no se guarda.
- Minimización para Gemini: los contactos van como `C1`, `C2`…, sus nombres se reemplazan por `[CONTACTO]` dentro de los textos, no se envían nombres del equipo ni avisos internos, se ocultan RUT, correos, teléfonos y números largos, y los adjuntos van solo como etiqueta. El servidor traduce las referencias `[C3]` de vuelta a nombres y arma las citas.
- Límites: 6 preguntas por minuto por persona y `CRM_AI_DAILY_LIMIT` por sede y día (en memoria por instancia), pregunta de hasta 500 caracteres.

> **Importante:** la capa gratuita de Gemini **no debe usarse con chats reales de pacientes** (Google puede usar esos datos para mejorar sus productos). Úsala solo con datos sintéticos (modo prototipo). En producción hace falta una clave de **pago** (Gemini API con facturación activa o Vertex AI) cuyas condiciones excluyan el uso de los datos para entrenamiento, revisar el tratamiento de datos de salud (Ley 19.628 / 21.719) y recién entonces poner `CRM_AI_PATIENT_DATA_OK=1`.

## 6. Checklist de prototipo a producción

1. [ ] Cumplir los pasos del panel de Meta de `docs/CRM-META-TECH-PROVIDER.md` (verificación del negocio, app, Tech Provider, App Review con video por permiso).
2. [ ] Crear en Facebook Login for Business una **segunda configuración** para páginas (Messenger e Instagram) y pegar su id en `META_PAGES_LOGIN_CONFIG_ID`. Pedir en App Review `pages_messaging`, `pages_manage_metadata`, `pages_show_list`, `instagram_basic`, `instagram_manage_messages`.
3. [ ] Suscribir el webhook (`https://<dominio>/api/webhooks/meta`) a los objetos **WhatsApp Business Account** (`messages`), **Page** (`messages`, `message_deliveries`, `message_reads`) e **Instagram** (`messages`).
4. [ ] Cargar en Vercel `META_*`, `CREDENTIALS_ENCRYPTION_KEY`, `MONGODB_URI`.
5. [ ] Aplicar la migración `20261117120000_add_meta_page_fields` (aditiva: tres columnas opcionales y un índice en `MetaConnection`) con el flujo habitual de migraciones.
6. [ ] IA: clave de Gemini de pago + revisión de privacidad → `CRM_AI_PATIENT_DATA_OK=1` (o `CRM_AI_PROVIDER=simulado` mientras tanto).
7. [ ] Quitar `CRM_DEMO_MODE` (o ponerla en `0`). Comprobar que la insignia "Modo prototipo" desaparece.
8. [ ] Piloto con una sede: conectar WhatsApp, Instagram y Messenger con el botón, mandar y recibir un mensaje por canal, una foto y un PDF, enviar una plantilla fuera de 24 h.

## 6 bis. Plantillas automáticas: checklist para aprobarlas en la cuenta real (2.2)

Catálogo en `src/server/messaging/catalog.ts` (todas categoría **UTILITY**, idioma `es`, texto en español de Chile):

| Clave | Nombre en Meta | Botones |
|---|---|---|
| `recordatorio_cita` | `zensya_recordatorio_cita` | «Confirmar», «Cancelar» |
| `confirmacion_cita` | `zensya_confirmacion_cita` | «Confirmar», «Cancelar» |
| `cita_cancelada` | `zensya_cita_cancelada` | — |
| `oferta_lista_espera` | `zensya_oferta_lista_espera` | — |
| `enlace_pago` | `zensya_enlace_pago` | — (se usa en la fase 3) |
| `documento_disponible`, `firma_consentimiento`, `presupuesto_enviado`, `encuesta` | `zensya_…` | — |

La categoría `AUTHENTICATION` existe en el tipo (`TemplateCategory`) y en `WhatsAppTemplate.category`, pero no hay plantillas de ese tipo todavía.

Antes de enviar (por sede, desde Configuración › Avisos › Plantillas, botón «Enviar a Meta»):

1. WhatsApp conectado en la sede con Embedded Signup y la WABA verificada (nombre visible aprobado).
2. `templateProblems()` no reporta nada (lo revisa `tests/crmMessaging.test.ts`): variables `{{1}}…{{n}}` seguidas, ninguna al principio ni al final, un ejemplo por variable, a lo más 3 botones de hasta 25 caracteres.
3. Los ejemplos no tienen datos reales de pacientes (son los del catálogo).
4. Enviar una por una; Meta responde `PENDING`. El estado llega solo por el webhook `message_template_status_update` (suscribir ese campo en la app) o con «Actualizar estados».
5. Si Meta la rechaza: leer `rejectedReason`, ajustar el texto en el catálogo (nunca cambiar la categoría a MARKETING) y volver a enviar con otro nombre si Meta lo exige (`_v2`).
6. Probar con un número propio: recordatorio de prueba → apretar «Confirmar» → la cita queda confirmada y llega la respuesta «¡Listo! Confirmamos tu cita…». Repetir con «Cancelar» en una cita de prueba.
7. Revisar la calidad del número en Ajustes después de la primera semana.

Cómo funciona la respuesta por botón: el envío agrega a cada botón un payload `zc:c:<paciente>` o `zc:x:<paciente>`. El webhook lo lee (`whatsappButtonPayload`) y `handleReminderButton` confirma o cancela las citas ya recordadas y futuras de ese paciente, con las mismas reglas que el enlace (plazos, auditoría, aviso a recepción), solo si el teléfono que respondió es el del paciente. La respuesta al paciente queda en la bandeja como «Respuesta a botón de cita».

## 7. Archivos

| Pieza | Archivo |
|---|---|
| Reglas puras (24 h, estados, pestañas, adjuntos) | `src/domain/messaging/inboxRules.ts` |
| Entidades y cliente HTTP | `src/domain/messaging/entities.ts`, `src/data/messaging/MessagingRepository.ts` |
| Servicio de la bandeja | `src/server/chat-meta/MetaChatService.ts` |
| Almacenes real / prototipo | `src/server/chat-meta/chatStore.ts`, `crmMode.ts` |
| Transporte intercambiable (Graph real / Meta simulado) | `src/server/chat-meta/transport.ts`, `demo/demoTransport.ts` |
| Datos de ejemplo | `src/server/chat-meta/demo/demoSeed.ts`, `demo/demoData.ts` |
| Messenger e Instagram (páginas) | `src/server/chat-meta/metaPages.ts`, `src/app/api/meta/pages/*` |
| Ficha, pacientes y citas | `src/server/chat-meta/contactService.ts` |
| IA | `src/server/chat-meta/assistant/*` |
| Interfaz | `src/presentation/messaging/*` (CSS propio en `messaging.css`) |
| Pruebas | `tests/crmMessaging.test.ts`, `tests/crmDemoApi.test.mjs`, `tests/crmChannelsApi.test.mjs`, `tests/fakes/fakeGraphServer.mjs` |

## 8. Limitaciones conocidas

- Nada se probó contra Meta ni Gemini reales: solo contra el Graph falso y el proveedor simulado. El envío por Instagram con el token de la página vinculada y la subida de adjuntos para Instagram (`/me/message_attachments`) quedaron **verificados contra el Graph falso** (2026-12-20, `tests/crmMessaging.test.ts`, «Instagram por la página vinculada»). Falta confirmarlos contra Meta real con la primera sede piloto.
- Modo prototipo en memoria: los datos de ejemplo viven por proceso. En Vercel (varias instancias) usar `CRM_DEMO_STORE=mongo`. Los archivos que se adjuntan en el prototipo quedan en memoria y pueden mostrarse como "no disponible" tras reiniciar.
- La bandeja se actualiza cada 5 s (lista) y 3 s (chat abierto); no hay tiempo real por WebSocket.
- Límites de IA y de envío son por instancia (memoria), no distribuidos.
- Adjuntos enviados por Messenger/Instagram no se pueden volver a abrir desde la bandeja (Meta no entrega URL); los de WhatsApp sí.
- La app no tenía sistema de tema: el CRM trae claro/oscuro propio (por defecto claro). El menú desplegable compartido (`Select`) se ve claro también en tema oscuro.
- "Guardar en ficha" (adjuntar la foto del chat a la ficha clínica) y la categoría de plantillas "Autenticación" no se implementaron. "Crear paciente" abre la página de pacientes en otra pestaña.
- `Previsión` no existe en el modelo de pacientes: en modo real no se muestra.
- La bandeja anterior (`/chat-meta` y CRM > Inbox antiguo) se reemplazó por la nueva; `/chat-meta` redirige.
