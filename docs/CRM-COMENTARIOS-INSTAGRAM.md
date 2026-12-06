# CRM: respuestas a comentarios de Instagram

Adaptación de OpenReply (github.com/diwennee/openreply, MIT) dentro del CRM de Zensya. Quien comenta una palabra clave en una publicación o reel recibe un DM privado de la sede y, si se configura, una respuesta pública. Lo que conteste cae en Mensajes.

Dónde está: CRM › Ajustes › Respuestas automáticas › Comentarios de Instagram (ADMIN o permiso Chat).

## Cómo reconoce las solicitudes de hora

Con «hora» o «agendar» basta para reconocer solicitudes como «kiero una ora», «quieroagendar» y «¿tienen cupos?». Las reglas admiten variantes de escritura, formas de reservar y algunas palabras juntas. Omiten saludos como «holaaa», preguntas como «¿a qué hora cierran?» y rechazos explícitos como «no quiero agendar». Las frases personalizadas conservan su significado literal. En la actividad se registra la palabra configurada que coincidió.

En el editor puedes escribir «hora agendar», agregar frases como «primera visita» con Enter y probar un comentario antes de guardar. La prueba usa las mismas reglas del webhook y se ejecuta en el navegador.

## Archivos
- src/lib/chat/commentReplies.ts: reglas puras (palabras clave, campañas, plantilla, configuración).
- src/server/chat-meta/instagramComments.ts: lectura del webhook, envío a Meta, deduplicación y tope por hora.
- src/server/chat-meta/processMetaWebhook.ts: llama a processInstagramComments cuando object = instagram.
- src/app/api/crm/instagram-comments/route.ts y media/route.ts: API.
- src/presentation/crm/ajustes/ComentariosInstagram.tsx: pantalla.
- Tabla InstagramCommentReply y columna ClinicSettings.instagramCommentReplies.
- tests/instagramComments.test.ts (npm run test:crm:comments).

## Flujo
Webhook (objeto instagram, campo comments) -> sede por entry.id -> campaña (de esa publicación > general) -> si no coincide no se guarda nada -> INSERT con commentId único (reintento de Meta = se salta) -> tope por hora -> POST me/messages {recipient:{comment_id}} -> opcional POST {comment_id}/replies -> estado SENT/PARTIAL/FAILED/SKIPPED_LIMIT.

Sin Redis ni worker: se responde dentro del webhook.

## Pasos en el panel de Meta (los hace el dueño)
1. En la configuración de Facebook Login for Business de páginas (META_PAGES_LOGIN_CONFIG_ID) agregar el permiso instagram_manage_comments. Las sedes que ya conectaron Instagram deben desconectar y volver a conectar.
2. Webhooks > objeto Instagram > suscribir el campo comments (además de messages).
3. App Review de instagram_manage_comments con un video: crear campaña, comentar la palabra desde otra cuenta, recibir el DM.
4. Si la cuenta usaba ManyChat u otra herramienta, desconectarla o dar a Zensya el control de la conversación en Meta Business Suite.

## Límites de Meta
- Una respuesta privada por comentario, dentro de 7 días.
- Máximo 750 respuestas privadas por hora por cuenta.
- Cuenta profesional (Empresa o Creador) vinculada a la página conectada.

## NO VERIFICADO contra Meta real
Que la respuesta privada salga por me/messages con el token de la página vinculada, y que /{ig-user-id}/media entregue miniaturas de reels. Se valida con la primera sede piloto.

## Pendiente (fase 2)
Botones con links rastreados, exigir seguir la cuenta antes del link, disparador en Automatizaciones, cola con reintentos ante límites de Meta.
