# CRM con Meta: ZENSYA como Tech Provider (metodo B)

> Actualizacion (rama feat/crm-ui-prototipo): la bandeja nueva, el envio de medios, Messenger e Instagram, el modo prototipo y la IA de la bandeja estan en `docs/CRM-MENSAJERIA.md`. Donde este documento dice "pendiente" para esos puntos, manda ese otro.

Cada clinica conecta su WhatsApp con un boton ("Conectar WhatsApp", Embedded Signup de Meta). ZENSYA tiene **una sola app de Meta** y **un solo webhook** para todas las sedes. Este documento reemplaza como camino principal a `CRM-META-CONECTAR-SEDE.md` (metodo A, cada sede pega sus credenciales; vive en el trabajo sin commitear de la carpeta principal y no forma parte de esta rama), solo como referencia.

Fuente de los datos de Meta: `docs/investigacion/05-meta-tech-provider.md` (fuentes oficiales, 9-nov-2026). Lo que alli figura como **[NO VERIFICADO]** tambien lo es aqui.

## 1. Arquitectura

```
Navegador (ADMIN)                 ZENSYA (Next.js)                         Meta
  Configuracion > CRM
  [Conectar WhatsApp] -- FB.login(config_id, response_type=code) ------> Embedded Signup
        <---- postMessage WA_EMBEDDED_SIGNUP (FINISH: waba_id, phone_number_id, business_id) ----
        <---- code (vive 30 s) ----
  POST /api/meta/embedded-signup/complete {code, ids} -->
                                   1 GET  /oauth/access_token (code -> token)   -->
                                   2 GET  /{waba}/phone_numbers (el token da acceso a ese numero?)
                                   3 POST /{waba}/subscribed_apps               -->
                                   4 POST /{phone}/register (pin de 6 digitos)  -->
                                   5 guarda token cifrado, estado CONNECTED, AuditLog META_CONNECT

Meta --> POST /api/webhooks/meta (firma HMAC-SHA256 con el App Secret global)
         enruta por phone_number_id -> sede -> bandeja (MongoDB meta_chat_*)
Bandeja --> POST /{phone_number_id}/messages con el token de la sede
```

Piezas (todas en `src/server/chat-meta/` salvo indicacion):

| Pieza | Archivo |
|---|---|
| Variables globales y fallos claros | `metaEnv.ts` |
| Cliente de Graph API (fetch nativo, errores traducidos) | `metaGraph.ts` |
| Conexiones por sede (modelo `MetaConnection`) y enrutamiento | `metaConnections.ts` |
| Embedded Signup / reintento / desconexion | `embeddedSignup.ts`, `src/app/api/meta/*` |
| Webhook unico y compatibilidad | `webhookHandler.ts`, `src/app/api/webhooks/meta/**` |
| Interpretacion de eventos y firma | `metaWebhook.ts`, `processMetaWebhook.ts` |
| Bandeja, dedupe, estados, ventana de 24 h | `MetaChatService.ts` |
| Cifrado de tokens | `src/lib/secretBox.ts` |
| Interfaz | `src/presentation/settings/tabs/WhatsAppConnectionCard.tsx` |
| Plantillas de WhatsApp (listar, crear, enviar, limites) | `metaTemplates.ts`, `src/app/api/chat-meta/templates/**`, `WhatsAppTemplatesCard.tsx` |
| Medios recibidos (descarga bajo demanda) | `metaMedia.ts`, `src/app/api/chat-meta/media/route.ts` |
| Eliminacion de datos (pagina y callback) | `dataDeletion.ts`, `src/app/api/meta/data-deletion/route.ts`, `src/app/eliminacion-de-datos/page.tsx` |
| Indicador de 24 h, selector de plantillas y adjuntos (ambas bandejas) | `src/presentation/chat-meta/MetaWindow.tsx` |

### Modelo de datos

Tabla `MetaConnection` (migracion `20261110120000_add_meta_connections`, aditiva): una fila por numero. Campos: `clinicId`, `channel` (WHATSAPP/MESSENGER/INSTAGRAM), `status` (PENDING/CONNECTED/DISCONNECTED/ERROR), `wabaId`, `phoneNumberId` (unico), `pageId` (unico), `instagramAccountId` (unico), `businessId`, `displayPhoneNumber`, `verifiedName`, `accessTokenEnc`, `twoStepPinEnc` (cifrados), `tokenExpiresAt`, `webhookSubscribed`, `numberRegistered`, `connectedAt`, `disconnectedAt`, `connectedByUserId`, `lastError`, `lastErrorAt`, `lastEventAt`. Una sede puede tener 1 o mas numeros (la UI muestra el primero; el envio ya elige la conexion segun el numero que recibio la conversacion).

La migracion `20260925120000_add_meta_channel_credentials` (columnas del metodo A en `ClinicSettings`) ya esta aplicada en produccion; se incluye sin cambios para que el historial coincida. El metodo B no lee esas columnas.

## 2. Variables de entorno

| Variable | Obligatoria | Para que |
|---|---|---|
| `META_APP_ID` | si | ID de la app (Configuracion de la app > Basica). Lo usa `FB.init`. |
| `META_APP_SECRET` | si | Clave secreta de la app. Firma del webhook y canje del `code`. Solo servidor. |
| `META_EMBEDDED_SIGNUP_CONFIG_ID` | si | `config_id` de la configuracion de Facebook Login for Business (Embedded Signup). |
| `META_WEBHOOK_VERIFY_TOKEN` | si | Texto aleatorio que tambien se escribe en el panel de Meta al registrar el webhook. |
| `CREDENTIALS_ENCRYPTION_KEY` | si | 32 bytes aleatorios en base64 o hex (64). Genera: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` |
| `CREDENTIALS_ENCRYPTION_KEY_ID` | no | Id de la clave actual (por defecto `k1`). Se guarda en cada valor cifrado (`enc:v2:<id>:...`). |
| `CREDENTIALS_ENCRYPTION_KEYS_PREVIOUS` | no | Claves anteriores para rotacion: `k1:<clave>,k0:<clave>`. |
| `META_GRAPH_API_VERSION` | no | Por defecto `v27.0` (version recomendada por la documentacion al 9-nov-2026). |
| `META_GRAPH_BASE_URL` | no | **Solo desarrollo/pruebas**: apunta al Graph falso. Se ignora si `NODE_ENV=production`. |
| `META_WEBHOOK_RATE_LIMIT_PER_MIN` | no | Limite por IP del webhook (600 por defecto, por instancia). |
| `PRIVACY_CONTACT_EMAIL` | no | Correo que muestra `/eliminacion-de-datos` (por defecto `privacidad@zensya.cl`). |
| `APP_PUBLIC_URL` | no | URL publica del SaaS (`https://app.zensya.cl`); arma la `url` que el callback de eliminacion devuelve a Meta. Si falta se usa el host de la peticion. |
| `NEXT_PUBLIC_LEGAL_BASE_URL` | no | Base de los enlaces legales (por defecto `https://zensya.cl`). |
| `META_TEMPLATE_DAILY_RECIPIENTS_LIMIT` | no | Contactos distintos por sede en 24 h con plantillas (250 por defecto, el limite inicial de Meta; sube a 2.000 al verificar la empresa). |
| `META_MEDIA_MAX_MB` | no | Tope de tamano al abrir adjuntos (16 por defecto). |
| `META_CHAT_STORE` | no | `memory` usa un MongoDB en memoria (solo no productivo; pruebas y desarrollo sin Mongo). |

Si falta algo: el webhook responde **503** con `META_NOT_CONFIGURED` y el nombre de la variable; las rutas `/api/meta/*` responden 503 con la lista; en Configuracion > CRM el boton aparece deshabilitado y se explica al ADMIN que falta. Nunca un 500 generico. No pongas valores reales en archivos versionados (Vercel > Settings > Environment Variables).

**Rotacion de la clave de cifrado**: (1) pon la clave nueva en `CREDENTIALS_ENCRYPTION_KEY` con otro `..._KEY_ID` (`k2`); (2) mueve la anterior a `CREDENTIALS_ENCRYPTION_KEYS_PREVIOUS="k1:<clave anterior>"`; lo viejo se sigue leyendo y lo nuevo se cifra con `k2`; (3) cuando las sedes se reconecten (o un script re-guarde los tokens), retira la clave anterior. Los valores `enc:v1:` antiguos se leen con la clave actual (derivacion SHA-256 heredada).

## 3. Webhook unico y compatibilidad

URL para el panel de Meta: `https://<dominio>/api/webhooks/meta`.

- **GET** (verificacion): `hub.verify_token` se compara en tiempo constante con `META_WEBHOOK_VERIFY_TOKEN`; 403 si no coincide.
- **POST**: limite por IP (429), tope de cuerpo de 3 MB (413), firma `X-Hub-Signature-256` HMAC-SHA256 con el App Secret global sobre el cuerpo crudo (401 si falta o no coincide), JSON valido (400).
- **Enrutamiento**: WhatsApp por `metadata.phone_number_id` (y se verifica que el `entry.id` coincida con el WABA guardado); Messenger/Instagram por `entry.id` (pagina / cuenta). Solo conexiones `CONNECTED`. Los IDs deben ser numericos (`^\d+$`). Los `statuses` de WhatsApp tambien se enrutan y validan por numero, asi un estado de una sede no toca mensajes de otra.
- **Eventos de numeros no conectados**: se ignoran con **200** y solo se registra un contador (sin telefonos, nombres ni textos).
- Se guarda por mensaje solo el mensaje (no el lote completo). El 200 se responde tras guardar; si guardar falla se responde 500 y Meta reintenta (el dedupe lo hace seguro). Las consultas de perfil (Messenger/Instagram) tienen limite de 2,5 s.
- `account_update`: hoy solo se registra el tipo de evento.

**Compatibilidad con las URLs antiguas** (`/api/webhooks/meta/whatsapp` y `/api/webhooks/meta/instagram`, creadas con `META_WEBHOOK_VERIFY_TOKEN` y `META_DEFAULT_CLINIC_ID`): siguen respondiendo y **reenvian al mismo procesador** (GET de verificacion y POST). Cambios de comportamiento a conocer antes de desplegar: (1) ahora exigen firma con `META_APP_SECRET` (antes aceptaban cualquier POST); si la app de Meta que usa produccion hoy es otra, hay que cargar el secreto de esa app o apuntar al webhook nuevo; (2) ya **no** se asignan los eventos a `META_DEFAULT_CLINIC_ID`: se enrutan por numero, y lo que no este conectado se ignora con 200. Quien use hoy el numero de prueba con la sede por defecto debe conectar esa sede con el boton. `META_DEFAULT_CLINIC_ID` queda sin uso y se puede borrar.

## 4. Flujo de conexion paso a paso

1. El ADMIN abre Configuracion > Contactabilidad y CRM > CRM y pulsa **Conectar WhatsApp**. El SDK de Facebook (`connect.facebook.net`) se carga solo en ese momento.
2. `FB.login` con `config_id`, `response_type: "code"` y `override_default_response_type: true` (en v4/v5 la version y los productos se definen en la configuracion, `extras` va vacio).
3. El navegador escucha `message` solo desde `*.facebook.com` y espera el evento `WA_EMBEDDED_SIGNUP` (`FINISH` con `phone_number_id`, `waba_id`, `business_id`; `CANCEL`; `ERROR`).
4. Con el `code` (30 s de vida) y los ids, llama a `POST /api/meta/embedded-signup/complete`.
5. El servidor (ADMIN y mismo origen): valida formas; si el numero ya esta CONNECTED en otra sede responde 409; canjea el `code`; **comprueba con `GET /{waba}/phone_numbers` que el token da acceso a ese numero** (evita reclamar numeros ajenos con ids falsificados); guarda el token cifrado; `POST /{waba}/subscribed_apps`; `POST /{phone}/register` con un PIN aleatorio de 6 digitos (guardado cifrado; se omite si el evento indica coexistencia, ver riesgos); marca CONNECTED; escribe `AuditLog` `META_CONNECT`.
6. Repetir el flujo con el mismo numero ya conectado no vuelve a llamar a Meta (idempotente).
7. Si falla un paso (por ejemplo la suscripcion), la conexion queda en `ERROR` con el diagnostico y aparece **Reintentar** (`POST /api/meta/embedded-signup/retry`, reutiliza el token guardado) o **Conectar de nuevo**.
8. **Desconectar** (`POST /api/meta/disconnect`): desuscribe la app del WABA (si ningun otro numero de la sede lo comparte), borra token y PIN, estado DISCONNECTED, `AuditLog` `META_DISCONNECT`. Si Meta rechaza la desuscripcion (token ya revocado) igual se desconecta localmente.
9. `GET /api/meta/connection`: estado y diagnostico de la sede (sin tokens), solo ADMIN. Todo filtrado por `clinicId` de la sesion.

### Bandeja

- Las respuestas salen con el token y el `phone_number_id` de la conexion de la sede; si el token no se puede descifrar se muestra el motivo, no un 500.
- Ventana de 24 h: la lista de conversaciones trae `windowExpiresAt`; la UI muestra el tiempo restante y **deshabilita el compositor** fuera de ella (el servidor tambien lo exige).
- Idempotencia: la UI envia un `clientMessageId` estable por intento; repetir el envio devuelve el mismo mensaje sin reenviar a Meta.
- Estados de entrega: el ID externo se guarda antes de pasar a SENT y SENT solo se aplica desde QUEUED; si el estado llega antes que la respuesta del envio queda pendiente y se aplica al terminar. Nunca se retrocede DELIVERED/READ.
- Deduplicacion: indice unico parcial `{clinicId, externalMessageId}` y manejo del error de duplicado; el contador de no leidos solo suma si el insert tuvo exito. Si la coleccion ya tuviera duplicados el indice no se crea (se registra un aviso) y se sigue con buscar-e-insertar.
### Plantillas de WhatsApp

Fuera de la ventana de 24 h solo se puede escribir con una plantilla aprobada por Meta.

- **Listar**: `GET /api/chat-meta/templates` (ADMIN o permiso CHAT_META) consulta `GET /{WABA}/message_templates` con el token de la sede; cache de 30 s (`?fresh=1` la salta). Estados: Aprobada, En revision, Rechazada (con motivo), Pausada, Deshabilitada.
- **Crear**: `POST /api/chat-meta/templates` (**solo ADMIN**, mismo origen). Campos: nombre (minusculas, numeros y guion bajo), categoria UTILIDAD o MARKETING, idioma `es` o `es_CL`, cuerpo de hasta 1.024 caracteres con variables `{{1}}`, `{{2}}`... consecutivas y un ejemplo por variable (Meta lo exige para revisar). Nace `PENDING`; la revision de Meta la aprueba o rechaza. Limite: 10 creaciones por minuto por sede. Auditoria `META_TEMPLATE_CREATE`.
- **Enviar**: `POST /api/chat-meta/templates/send` (ADMIN o CHAT_META): solo plantillas `APPROVED` del mismo idioma y con la cantidad exacta de variables; los valores se limpian (sin saltos de linea ni espacios repetidos). Es idempotente por `clientMessageId`. El mensaje queda en la bandeja con el texto renderizado y la etiqueta "Plantilla: nombre". Limites: 60 envios/min por sede y **250 contactos distintos en 24 h** por sede (`META_TEMPLATE_DAILY_RECIPIENTS_LIMIT`). Auditoria `META_TEMPLATE_SEND` (solo nombre de plantilla y conversacion; nunca telefono ni variables).
- **Interfaz**: Configuracion > CRM > "Plantillas de WhatsApp" (lista, estado, crear) y, en las dos bandejas (Chat Meta y CRM > Inbox), un aviso de la ventana de 24 h con el tiempo restante; cuando se cierra, el compositor se deshabilita y aparece **Enviar plantilla** (selector con vista previa y variables).
- Reglas marcadas **NO VERIFICADO** en el codigo (no estan en el informe 05, salen de la documentacion general de la API): que Meta rechaza cuerpos que empiezan o terminan con una variable, y que las variables no admiten saltos de linea.
- Formato de la categoria "Autenticacion" no se ofrece (requiere componentes especiales).

### Medios recibidos

El webhook guarda solo el id del medio (imagen, audio, video, documento, sticker) y su tipo. La bandeja los abre con `GET /api/chat-meta/media?messageId=..&index=0` (ADMIN o CHAT_META, solo mensajes de la sede): el servidor pide `GET /{MEDIA_ID}` a Meta con el token de la sede, valida el tipo (lista cerrada: JPEG/PNG/WebP, audio OGG/MP3/MP4/AAC/AMR, MP4/3GPP, PDF, texto y Office; se rechaza lo demas con 415), el tamano declarado y el real mientras lo lee (tope 16 MB, 413), exige que la URL de descarga sea un host de Meta (anti SSRF) y entrega el archivo con `nosniff`, `Cache-Control: no-store` y CSP `sandbox`. No se guarda en disco ni se registra su contenido. **Envio de medios (imagen, audio, documento) desde la bandeja: pendiente** (requiere subir con `POST /{PHONE}/media`).

### Eliminacion de datos y paginas legales

- Pagina publica **`https://app.zensya.cl/eliminacion-de-datos`**: como pedir la eliminacion (paciente, profesional o clinica), plazo maximo de 30 dias corridos desde verificar identidad, lo que se elimina y lo que debe conservarse (fichas clinicas por ley, registros tributarios) y el correo de contacto (`PRIVACY_CONTACT_EMAIL`). Con `?codigo=<codigo>` muestra el estado de una solicitud recibida desde Meta.
- **Data Deletion Request Callback**: `POST https://app.zensya.cl/api/meta/data-deletion` (publica, 30 solicitudes/min por IP). Recibe `signed_request`, valida la firma HMAC-SHA256 con `META_APP_SECRET` y el algoritmo, registra la solicitud en `AuditLog` (evento `META_DATA_DELETION_REQUEST`, sin tabla nueva) y responde `{url, confirmation_code}`. ZENSYA no guarda datos de la cuenta personal de Facebook (solo ids de las sedes), asi que la solicitud la procesa a mano el contacto de privacidad. El formato sigue la documentacion de Meta para apps con Facebook Login y **no esta en el informe 05**: confirmar al configurarlo en el panel.
- **Privacidad y terminos**: el SaaS no tiene paginas propias; no se duplican. La landing de Zensya ya publica `https://zensya.cl/legal/privacidad` y `https://zensya.cl/legal/terminos`: usar esas URLs en la app de Meta.

## 5. Como probar sin Meta real

```powershell
# Terminal 1: servidor de la app (base local medigest_superadmin; sin Mongo se usa uno en memoria)
$env:MAIL_DRY_RUN="1"; $env:META_CHAT_STORE="memory"; $env:META_GRAPH_BASE_URL="http://127.0.0.1:4010"
$env:META_APP_ID="123456789"; $env:META_APP_SECRET="fake-app-secret"
$env:META_EMBEDDED_SIGNUP_CONFIG_ID="999000111"; $env:META_WEBHOOK_VERIFY_TOKEN="verify-token-test"
npx next dev -p 3024

# Terminal 2: pruebas (levantan solos el Graph falso en 127.0.0.1:4010)
npm run test:meta        # unitarias: firma, enrutamiento, dedupe, cifrado/rotacion, validadores, carrera de estados
npm run test:meta:api    # HTTP: 401/403/200, aislamiento entre sedes, firma invalida, numero desconocido, desconexion
```

- `tests/fakes/fakeGraphServer.mjs` imita `oauth/access_token`, `subscribed_apps`, `phone_numbers`, `register`, `messages` (texto y plantilla), `GET/POST /{waba}/message_templates` y la descarga de medios (`GET /{media_id}` y `/__media/<id>`). Codigos de prueba: `FAKE_CODE_A` (WABA `1000000000000001`, numero `2000000000000001`) y `FAKE_CODE_B` (WABA ...02, numero ...02), de un solo uso. Tambien se puede levantar a mano: `npm run meta:fake-graph`.
- Para ver la tarjeta en la interfaz con el Graph falso: el SDK real de Facebook no carga contra el falso, asi que, **solo fuera de produccion y con `META_GRAPH_BASE_URL` definido**, `GET /api/meta/connection` devuelve `testMode: true` y la tarjeta muestra "Modo de prueba" con botones **Simular conexion (numero A/B)**, que disparan `/api/meta/embedded-signup/complete` con `FAKE_CODE_A/B`. Para forzar el estado Error: `curl -X POST localhost:4010/__control/config -d '{"failSubscribe":true}'` (y `false` para que Reintentar funcione). Para probar plantillas: el Graph falso trae 4 plantillas de ejemplo, las nuevas nacen `PENDING` y `POST /__control/approve {"name":".."}` las aprueba.
- Capturas de la interfaz verificada en el navegador (No conectado, Conectado, dialogo de desconexion, Error y Reintentar, plantillas, selector con vista previa, ventana cerrada en Chat Meta y CRM): `docs/meta-capturas/`.
- Las pruebas HTTP usan cuentas locales de `docs/CUENTAS-DE-PRUEBA.md` y borran sus propias conexiones; se pueden repetir.

## 6. Lo que debe hacer el dueno en el panel de Meta

Todo en el orden del informe 05 (secciones 1 a 3 y 7). Los plazos de Meta son los que no controlamos.

1. **Portafolio comercial** de ZENSYA en business.facebook.com y **Business Verification** (razon social exacta como en SII, direccion, telefono, correo con dominio propio, sitio web que muestre el nombre de la empresa). Un administrador del portafolio debe completarla. La verificacion debe estar lista antes de App Review. (Documentos aceptados para Chile y plazo: no hay fuente oficial, informe 05 s.1.)
2. **Crear la app tipo Business** en developers.facebook.com, conectada al portafolio verificado. Icono (1024x1024), URL de **politica de privacidad** y categoria.
3. **Agregar el producto WhatsApp** a la app e iniciar el **Tech Provider onboarding** (Casos de uso > Personalizar). Aceptar los terminos de Tech Provider dentro del panel (el texto exacto no esta verificado). Si aparece Access Verification, completarla (el informe tiene una discrepancia: una pagina dice que ya no es obligatoria).
4. **Agregar Facebook Login for Business** y crear la **configuracion "WhatsApp Embedded Signup"**: elegir los productos (WhatsApp; Messenger e Instagram quedan para una etapa posterior). Copiar el **`config_id`** a `META_EMBEDDED_SIGNUP_CONFIG_ID`.
5. En Configuracion de la app > Basica: **URL de la politica de privacidad** (`https://zensya.cl/legal/privacidad`), **URL de las condiciones del servicio** (`https://zensya.cl/legal/terminos`) y **eliminacion de datos de usuario**: pegar `https://app.zensya.cl/api/meta/data-deletion` como "Data deletion request callback URL" (o, si el panel lo prefiere, la URL de instrucciones `https://app.zensya.cl/eliminacion-de-datos`).
5b. En la configuracion de Facebook Login for Business: **dominios permitidos del SDK** ("Allowed domains") y **Valid OAuth redirect URIs** con `https://app.zensya.cl` (y el dominio de preview si se prueba ahi). Activar el login con el SDK de JavaScript.
6. **Webhook**: en WhatsApp > Configuracion, URL `https://app.zensya.cl/api/webhooks/meta` y el mismo texto de `META_WEBHOOK_VERIFY_TOKEN`. **Suscribir los campos** `messages` y `account_update` del objeto WhatsApp Business Account. (El webhook de la app recibe los eventos de todos los clientes; no hace falta uno por sede.)
7. Copiar **App ID** y **App Secret** (Configuracion > Basica) a `META_APP_ID` y `META_APP_SECRET` en Vercel, junto con la clave `CREDENTIALS_ENCRYPTION_KEY` generada.
8. **App Review** (acceso avanzado), un envio formal con texto y **un video por permiso** (grabacion de pantalla, sin mezclar permisos; no pedir permisos de mas):
   - `whatsapp_business_management`: video creando una plantilla desde Configuracion > CRM > Plantillas de WhatsApp (ya implementado) y viendo su estado de aprobacion.
   - `whatsapp_business_messaging`: video enviando un mensaje desde la app y recibiendolo en WhatsApp.
   - `business_management` figura entre los permisos que requieren estatus de Tech Provider verificado.
   - Plazo medio ~24 h por revision, con posibles rechazos.
9. **Cada clinica** agrega su propio medio de pago en WhatsApp Manager: Meta cobra por mensaje directamente a la clinica (ZENSYA no paga ni factura). Limite inicial 250 destinatarios unicos/24 h para mensajes con plantilla; sube a 2.000 verificando la empresa de la clinica. Tope de onboarding por defecto: 10 clientes nuevos cada 7 dias hasta completar verificacion y App Review.
10. Messenger e Instagram (despues): requieren `pages_messaging`, `pages_manage_metadata`, `pages_show_list` / `instagram_manage_messages`, con instrucciones al revisor, credenciales de prueba y un screencast por permiso. El detalle de assets y suscripcion con el token del flujo v4/v5 **no esta verificado** (informe 05 s.3).
11. **Lead Ads (2.7)**. En la configuracion de Facebook Login for Business de paginas (`META_PAGES_LOGIN_CONFIG_ID`) agregar los permisos **`leads_retrieval`**, **`pages_manage_ads`** y **`pages_read_engagement`** (ademas de `pages_show_list` y `pages_manage_metadata`). En Webhooks, objeto **Page**, suscribir el campo **`leadgen`** (el codigo ya lo pide al suscribir cada pagina: `PAGE_SUBSCRIBED_FIELDS`). Las clinicas que conectaron su pagina antes de este cambio deben **reconectarla** para aceptar los permisos nuevos (Ajustes del CRM › Lead Ads lo avisa si falta el permiso).
    - **App Review de `leads_retrieval`**: video en que el ADMIN conecta la pagina, abre CRM › Ajustes › Lead Ads, elige embudo, etapa y responsable de un formulario, envia un lead de prueba con la [herramienta de prueba de Lead Ads](https://developers.facebook.com/tools/lead-ads-testing) y muestra el contacto nuevo en Interesados con su nota y origen «Lead Ads». Texto: «Leemos los leads de los formularios de la propia pagina de la clinica para crearlos en su CRM; no se comparten con terceros».
    - **App Review de `pages_manage_ads`**: video mostrando la lista de formularios de la pagina en Ajustes (se usa para leer `/{page}/leadgen_forms`) y la suscripcion de la pagina al campo `leadgen`.
    - Probar sin Meta real: `tests/leadAds.test.ts` (Graph falso: formularios, lead, permiso faltante, duplicado y union por telefono).

## 7. Riesgos y limites conocidos

- Nada de esto se ha probado contra Meta real: la forma exacta de los eventos `WA_EMBEDDED_SIGNUP` y de las respuestas de Graph sigue la documentacion citada en el informe; la primera clinica piloto (con la app en modo desarrollo y usuarios de prueba) es la validacion real.
- Coexistencia: el informe dice que el registro se omite; el nombre del evento (`FINISH_WHATSAPP_BUSINESS_APP_ONBOARD`) **no esta en el informe** y se usa como suposicion. Si Meta usa otro nombre, el registro se intentara y fallara de forma visible (estado ERROR con Reintentar).
- El PIN de 6 digitos se genera y se guarda cifrado; si el numero ya tenia verificacion en dos pasos con otro PIN, Meta devolvera el error 133005 (mensaje traducido) y el ADMIN debera desactivarla en WhatsApp Manager.
- El limite de peticiones del webhook es por instancia (memoria), no distribuido.
- `account_update` no cambia estados todavia (por ejemplo, revocacion del cliente): hoy el efecto se vera como error de token al enviar.
- Envio de medios desde la bandeja no esta hecho (solo recepcion); Messenger e Instagram no tienen plantillas.
- Lo probado contra el Graph falso (plantillas, medios, eliminacion de datos) valida nuestra logica, no el comportamiento real de Meta: la revision de plantillas, los codigos de error 132xxx y la forma exacta de los medios se confirman con la primera sede piloto.
- Los limites de plantillas por minuto estan en memoria por instancia (como el del webhook); el de 250 contactos/24 h se calcula desde la bandeja y es el limite de Meta.
- Un solo token por fila: si una sede conecta dos numeros, cada fila guarda su copia.
