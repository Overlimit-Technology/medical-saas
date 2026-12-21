# Reseñas de Google: trámite de Zensya con Google (XC07)

Zensya hace este trámite **una sola vez**. Después, cada clínica solo aprieta «Conectar Google» en CRM › Reputación.

Qué lee Zensya de cada ficha:

- nota promedio;
- total de reseñas;
- reseñas nuevas del mes;
- las últimas 10 reseñas (autor, nota, texto, fecha y si fue respondida).

Zensya **no** responde reseñas ni modifica la ficha.

## 1. Proyecto en Google Cloud

1. Crear (o usar) el proyecto **Zensya** en <https://console.cloud.google.com>, con una cuenta de la empresa, no personal.
2. En «APIs y servicios › Biblioteca», habilitar estas APIs:
   - My Business Account Management API (cuentas);
   - My Business Business Information API (ubicaciones);
   - Google My Business API (reseñas v4). Aparece recién cuando Google aprueba el acceso (paso 2);
   - Places API (New), solo para el respaldo público.
3. Crear la clave para Places en «Credenciales › Crear credenciales › Clave de API».
   - Restringirla a **Places API (New)** y a las IP de salida de Vercel, si aplica.
   - Guardarla como `GOOGLE_PLACES_API_KEY`.

## 2. Solicitud de acceso a la Business Profile API

Google no habilita la API de reseñas por defecto: la cuota inicial es **0** hasta que aprueba la solicitud.

1. Llenar el formulario «Business Profile APIs access request», que está enlazado desde <https://developers.google.com/my-business/content/prereqs>.
   - Elegir el tipo «Application/Platform», porque Zensya administra fichas de terceros que le dan permiso.
   - Usar el correo y el sitio de la empresa (zensya.cl). El dominio debe coincidir con el de la pantalla de autorización.
   - Caso de uso sugerido: «Plataforma de gestión para centros de salud en Chile. Cada centro conecta su propia ficha para ver su nota, sus reseñas nuevas y las últimas reseñas en su panel. Solo lectura.»
2. Google responde por correo. Suele tardar entre 1 y 3 semanas.
3. Cuando aprueba, la cuota de la API pasa a ser mayor que 0. Se ve en «APIs y servicios › Cuotas».

**Mientras no llega la aprobación:** el respaldo con Places API muestra la nota y el total públicos, marcados como «dato público». Desde ese botón también se pueden ver hasta 5 reseñas «relevantes» que elige Google. «Nuevas del mes» queda vacío, porque Places no entrega esa información.

## 3. Pantalla de autorización OAuth y verificación

`business.manage` es un **permiso sensible**, así que Google exige verificar la app antes de que la usen clínicas externas. Mientras no esté verificada, solo funciona con hasta 100 «usuarios de prueba» y Google muestra la advertencia «app no verificada».

1. En «APIs y servicios › Pantalla de consentimiento OAuth», configurar:
   - Tipo de usuario: **Externo**.
   - Nombre: «Zensya». Logo: el ícono de la marca (120×120).
   - Correo de soporte y de contacto del desarrollador: los de la empresa.
   - Dominio autorizado: `zensya.cl`, más el dominio de la app si es distinto. Debe estar verificado en Google Search Console.
   - Página de inicio, política de privacidad y términos: deben ser páginas públicas del dominio. La política de privacidad debe explicar el uso de los datos de Google (ver el punto 4).
2. Permisos (scopes):
   - `https://www.googleapis.com/auth/business.manage` (sensible);
   - `openid` y `email`, solo para mostrar con qué cuenta se conectó.
3. En «Credenciales › Crear ID de cliente OAuth», elegir el tipo «Aplicación web».
   - URI de redirección autorizado: `https://<dominio de la app>/api/crm/google/callback`.
   - Agregar también el de staging si se prueba allí.
   - Guardar el ID y el secreto como `GOOGLE_BUSINESS_CLIENT_ID` y `GOOGLE_BUSINESS_CLIENT_SECRET`.
4. Pedir la verificación con «Publicar app» y luego «Preparar verificación». Google pide:
   - la justificación de cada permiso sensible (texto sugerido abajo);
   - un **video en YouTube** (puede ser no listado), según el punto 5.

Justificación sugerida para `business.manage`:

> Zensya es un software de gestión para centros de salud. El administrador de cada centro conecta su propia ficha de Google Business Profile para ver en su panel la nota promedio, el total de reseñas, las reseñas nuevas del mes y las últimas reseñas, con indicación de si ya fueron respondidas. Usamos el permiso solo para leer las cuentas, ubicaciones y reseñas de la ficha que el usuario elige. No publicamos, respondemos ni modificamos nada. El token de actualización se guarda cifrado y el usuario puede desconectar en cualquier momento, lo que revoca el permiso. No existe un permiso más acotado que entregue las reseñas.

## 4. Requisitos de la política de privacidad

La página pública de privacidad debe decir, en una sección propia:

- qué datos de Google se leen: cuentas, ubicaciones y reseñas de la ficha elegida;
- para qué se usan: mostrarlos solo a la clínica dueña de la ficha;
- dónde se guardan: el token de forma cifrada, y la nota, el total y las últimas 10 reseñas en la base;
- que no se venden ni se comparten con terceros;
- cómo desconectar (CRM › Reputación › Desconectar, o en myaccount.google.com › Seguridad), y que al desconectar se borra el token;
- el cumplimiento de la «Google API Services User Data Policy», incluidos los requisitos de uso limitado (Limited Use).

## 5. Qué grabar en el video de verificación

Video de 2 a 4 minutos, en inglés o con subtítulos en inglés, con la URL visible en la barra del navegador:

1. Entrar a Zensya en producción con un usuario **Administrador** y mostrar el dominio.
2. Ir a CRM › Reputación y apretar **«Conectar Google»**.
3. En la pantalla de Google, mostrar con claridad:
   - el **ID de cliente OAuth**: se ve en la URL, en `client_id=...`; hacer zoom;
   - el nombre de la app;
   - el permiso «Ver, editar, crear y borrar tus perfiles de Google Business».
4. Aceptar, volver a Zensya y, si hay varias, **elegir la ficha**.
5. Mostrar el uso del dato: la nota, el total, las nuevas del mes y la lista de reseñas con «Respondida» o «Sin responder».
6. Mostrar el widget «Reseñas de Google» en Inicio.
7. Apretar **«Desconectar»** y mostrar que la tarjeta vuelve a «Sin conectar».
8. Mencionar en voz o texto que el acceso es de solo lectura y que el token se guarda cifrado.

Usar una ficha de prueba de la empresa, no de una clínica real.

## 6. Variables y puesta en marcha

| Variable | Para qué |
| --- | --- |
| `GOOGLE_BUSINESS_CLIENT_ID` / `GOOGLE_BUSINESS_CLIENT_SECRET` | Cliente OAuth de Zensya (paso 3). |
| `GOOGLE_PLACES_API_KEY` | Respaldo con datos públicos (paso 1). Opcional. |
| `GOOGLE_BUSINESS_LOCATIONS` | Compatibilidad con la configuración anterior. Vaciar cuando las clínicas que la usan conecten con el botón. |
| `GOOGLE_API_BASE_URL` | Solo para desarrollo y tests: apunta a `tests/fakes/fakeGoogle.mjs`. Vacío en producción. |
| `CREDENTIALS_ENCRYPTION_KEY` | Ya existe. Cifra el token de cada clínica. |

Pasos de puesta en marcha:

1. Aplicar la migración `20261222180000_google_reputation`. Es aditiva.
2. Programar el cron diario `GET /api/cron/google-reviews`, por ejemplo a las 08:00 de Chile (11:00 UTC), con el `CRON_SECRET` habitual.
3. Probar en local sin Google real:
   - `node tests/fakes/fakeGoogle.mjs 4040`;
   - `GOOGLE_API_BASE_URL=http://127.0.0.1:4040`, `GOOGLE_BUSINESS_CLIENT_ID=fake-google-client`, `GOOGLE_BUSINESS_CLIENT_SECRET=fake-google-secret` y `GOOGLE_PLACES_API_KEY=fake-places-key`.

   «Conectar Google» lleva al servidor falso, que no tiene pantalla de autorización. Para simular la vuelta, abrir `/api/crm/google/callback?code=codigo-ok&state=<valor de la cookie zs_google_state antes del punto>`.

## 7. Qué pasa si algo falla

| Situación | Qué ve la clínica | Qué hace Zensya |
| --- | --- | --- |
| La clínica quitó el permiso en su cuenta de Google | «Google revocó el acceso… Vuelve a conectar Google» y el botón «Reconectar Google» | Marca la conexión con error y avisa a los administradores (notificación interna y correo, una vez al mes). |
| Google aún no aprueba la API (cuota 0) | «Google aún no habilita el acceso…» | Se puede usar el respaldo público. |
| Límite de consultas (429) | Aviso de reintento | El cron vuelve a intentar al día siguiente. |
| La cuenta no administra fichas | «Esta cuenta de Google no administra ninguna ficha» | Se debe conectar con la cuenta dueña o administradora de la ficha. |
