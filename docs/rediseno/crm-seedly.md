# CRM de contactabilidad: análisis de Seedly y propuesta para Zensya

Revisión de Seedly CRM (seedly-crm-web-pi.vercel.app, sub-cuenta de demostración) hecha el 2026-11-28, solo lectura.
Se toma **qué hace** cada función, no su apariencia: el diseño sigue siendo el de Zensya (minimalista, D-142).

Leyenda del cruce con Zensya: **✔** ya existe · **◐** existe en parte · **✚** nuevo · **—** no aplica a una clínica.

---

## 1. Inventario de Seedly (17 módulos)

### 1.1 Dashboard (8 vistas)
- **Resumen**: hoy (leads nuevos, conversaciones sin responder, citas de hoy, oportunidades que necesitan seguimiento, reseñas por pedir, facturas vencidas), totales del mes (contactos, conversaciones, citas, ganados y monto), gráfico por día con series activables, citas de hoy, oportunidades por origen y por día.
- **Pipeline**: valor del embudo, pronóstico (valor × probabilidad), velocidad de venta (días promedio al cierre), días promedio en etapa, tabla por etapa (cantidad, valor, días promedio, % de paso desde la etapa anterior), guía para encontrar dónde se cae el embudo, oportunidades en riesgo ordenadas por días en la etapa.
- **Audience**: crecimiento de listas de correo, desglose y avance hacia metas de suscriptores.
- **Paid Ads**: gasto, conversiones y ROAS de Google Ads; registro de conversiones offline enviadas (formulario, flujo o llamada).
- **Organic**: tráfico y engagement del sitio (GA4).
- **SEO**: visibilidad en Google Business Profile y consultas de Search Console.
- **Maps**: ranking local por cuadrícula (geo-grid) por palabra clave.
- **Call Report**: llamadas por dirección, resultado, fuente y agente; tasa de conexión, perdidas, buzón, bloqueadas, tiempo hablado, duración promedio, ranking de agentes, grabaciones.

### 1.2 Contacts (5 vistas)
- **Contactos**: búsqueda, filtro avanzado, filtros por origen, etapa, puntuación, etiqueta y fecha; **listas inteligentes** (filtros guardados); columnas configurables (nombre, correo, teléfono, empresa, estado, origen, engagement, alta).
- **Acciones masivas**: enviar SMS, enviar correo, pedir reseña, agregar etiqueta, actualizar campo, fusionar, buscar duplicados, exportar, importar, papelera.
- **Ficha (panel lateral)**: datos, campos personalizados, **consentimiento por canal** (correo, SMS, SMS de marketing), notas, actividad (todo o solo mensajes); acciones: SMS, correo, pedir reseña, link al portal, presupuesto, factura, documento, cita; pestaña **Vinculados**: oportunidades, citas, documentos, presupuestos, facturas y tareas.
- **Listas**: manuales, inteligentes, de suscripción y transaccionales, archivadas, con suscriptores.
- **Empresas**: organizaciones con sus contactos.
- **Puntuación de engagement**: puntos por evento (correo abierto/clic, formulario, cita agendada/atendida, oportunidad creada/ganada, respuesta, pago, correo no abierto, llamada conectada), tramos fría/fresca/tibia/caliente, **decaimiento** por inactividad, distribución.
- **Ciclo de vida**: etapas Lead → Calificado → Cliente → Recurrente → Inactivo con reglas automáticas de entrada y bloqueos (p. ej. "Cliente" nunca baja solo).

### 1.3 Conversations (2 vistas)
- Bandeja unificada (SMS, correo, redes): carpetas Todas, Mías, No leídas, Destacadas, Archivo, Spam; búsqueda en el contenido; filtro por canal; acciones masivas.
- Hilo con estado de cada mensaje (fallido con "Reintentar"), **notas internas**, llamadas registradas, **mensajes programados** (con cancelar), vista "este canal / todos".
- Compositor: canal, **respuestas rápidas** (snippets con "/"), adjuntos, programar envío.
- Panel derecho: abierta/cerrada, destacar, **asignada a**, etiquetas, campos, registrar llamada, **exportar transcripción**.
- **SLA de respuesta**: objetivo por canal, aviso antes de vencer, notificación al equipo al incumplirse.

### 1.4 Dialer
- Sesiones de **llamadas en cola**: se trabaja una lista de contactos uno por uno (hechas, saltadas, pendientes).

### 1.5 Calendar
- Calendarios por tipo, vistas calendario / lista / equipo, colores por profesional, sin asignar; **enlaces de reserva de un solo uso** con límite de usos.

### 1.6 Tasks (6 vistas)
- **Panel**: progreso por estado (por hacer, en revisión, completadas, canceladas, vencidas), lo que necesita atención (sin responsable, sin fecha), vencidas, para hoy, próximas, completadas recientemente, resumen de tiempo.
- **Tareas**: proyectos, vista lista y **tablero**, **recurrentes**, filtros (fecha, estado, prioridad, responsable, etiqueta), cronómetro por tarea.
- Tarea: proyecto, título, descripción enriquecida (imágenes, listas), estado, prioridad, fecha, **tiempo estimado**, etiquetas, **varios responsables**, contacto; subtareas, **dependencias**, comentarios con **@menciones**.
- **Solicitudes**: pedidos de tareas desde afuera (enlace para compartir) con aprobar o rechazar.
- **Tiempo**: horas por proyecto, por mes y por persona; exportar.
- **Plantillas**: conjuntos de tareas que se aplican de una vez (por disparador o tipo de plan).
- **Ajustes**: exigir subtareas o dependencias completas, proyecto por defecto, qué muestra la tarjeta, correos (asignada, **resumen diario** de vencidas y del día, mención, solicitud aprobada/rechazada).

### 1.7 Pipelines (4 vistas)
- **Varios embudos**, vista tablero o lista, filtro por responsable y rango de valor, exportar; cifras: total, valor, conversión (ganados/perdidos), antigüedad promedio, **estancadas** (> 14 días sin movimiento); listas inteligentes compartidas y mías.
- Tarjeta: **puntuación de la oportunidad**, antigüedad, valor, responsable y **acciones rápidas** (abrir conversación, etiquetar, agregar tarea, agendar cita); menú: editar, nota, marcar ganada o perdida.
- **Puntuación de oportunidades** con reglas y distribución; **gestión** de embudos en carpetas; **ajustes** de qué dato va en cada zona de la tarjeta y campos personalizados de la oportunidad.

### 1.8 Automation (3 vistas)
- **Flujos** en carpetas, con borrador / publicado, duplicar y mover.
- Constructor visual con **~60 disparadores**: contacto (creado, actualizado, etiqueta, respondió, nota, tarea, puntuación, etapa de ciclo de vida), correo/SMS (entregado, abierto, clic, rebote, fallido), oportunidad (creada, cambio de etapa o estado, estancada), formulario, pagos, documentos y presupuestos, citas (agendada, confirmada, cancelada, reagendada, no asistió, atendida), llamadas y reseñas (perdida, reseña positiva/negativa, link de reseña), redes y anuncios (formulario de Facebook, comentarios), sistema (webhook, programado, fecha/hora, recurrente, campo de fecha).
- **~90 acciones**: comunicación (correo, SMS, llamada, buzón, Messenger, Instagram, pedir reseña, notificación interna), CRM (actualizar, etiquetar, asignar, nota, no molestar, puntuación, crear tarea, aplicar plantilla de tareas), calendario (crear cita, cambiar estado, crear link de reserva), embudo (crear, mover, quitar oportunidad), lógica (condición, multi-rama, prueba A/B, esperar, esperar respuesta, esperar condición, ir a, variables, goteo), datos (fórmulas, formatos), **IA**, integraciones (webhook, Google, Stripe, conversiones de Google Ads y Meta), flujos (meter o sacar de otro flujo, objetivo, inscribir en campaña).
- Ajustes del flujo: permitir re-entrada, **detener al responder**, horario hábil, remitente, **salidas automáticas** (se volvió cliente, se dio de baja), **historial de versiones**, exportar.
- **Analítica**: flujos, publicados, inscripciones por día, revisión de errores.
- **Chat web**: widget con apariencia, saludo, mensaje automático, mensaje fuera de horario, formulario previo, código para insertar; **respuesta automática con IA** por canal y por etiquetas.

### 1.9 Forms
- Formularios en carpetas; constructor **multipaso** con campos vinculados al contacto, 15 tipos de campo (incluye firma, calificación, archivo, matriz, suscripción a lista), bloques de contenido, estilos, página de gracias o redirección, **precargar desde la URL**, envíos firmados con certificado, seguimiento de vistas y **conversiones a Google Ads, Meta y GA4**, compartir/insertar, envíos.

### 1.10 Campaigns (correo, 6 vistas)
- **Analítica**: enviados, entrega, apertura, clic, rebote, reclamos, bajas (con metas), **salud de entregabilidad**, embudo de engagement, comparar con el periodo anterior, comparación entre campañas.
- **Campañas**: secuencias (goteo) y envíos únicos, con estados y métricas.
- **Listas**, **plantillas** (biblioteca: anuncios, eventos, seguimiento, newsletter, promociones, reactivación, solicitud de reseña, bienvenida), **supresiones** (rebotes, bajas, spam) y **respuestas automáticas** (fuera de horario, palabra clave, siempre).

### 1.11 Broadcasts (SMS, 5 vistas)
- Analítica (entrega, clic, fallas), campañas, listas, **respuestas rápidas**, respuestas automáticas.

### 1.12 QR Codes
- Códigos QR **dinámicos** con link corto y destino editable, escaneos por día, el más escaneado, estado.

### 1.13 Social (3 vistas)
- **Planificador** de publicaciones en calendario, borradores, carga masiva; analítica (impresiones, alcance, engagement, seguidores, mejor hora para publicar, mejores publicaciones); historial.

### 1.14 Documents (3 vistas)
- Contratos y acuerdos con firma, estados, documentos con pago al firmar, plantillas, ajustes.

### 1.15 Payments (7 vistas)
- Resumen (ingresos recurrentes, embudo de presupuestos, transacciones), presupuestos, facturas, suscripciones, productos, plantillas, ajustes.

### 1.16 Reputation (3 vistas)
- Reseñas (total, promedio, del mes, tasa de respuesta, distribución por estrellas, **meta**, por semana, por plataforma con respuesta), pedir reseña, historial de solicitudes.
- **Filtro inteligente**: el paciente califica primero; 4–5★ va a Google, 1–3★ a un formulario privado; página con la marca; recordatorios y envío automático.

### 1.17 Dispatch (8 vistas)
- Trabajos en terreno: técnicos, visitas, rutas, mapa, "mi día", listas de trabajo, horas trabajadas y de traslado.

### 1.18 Settings y barra superior
- Datos del negocio, **deduplicación** de contactos, zona horaria, moneda, **horas de silencio** para SMS, horario de atención, dominio propio, pie de correo global, **centro de preferencias y baja**; estilos, accesos, integraciones, etiquetas, **valores personalizados** (variables), campos, facturación, registros.
- Arriba: selector de cuenta, buscador ⌘K, llamadas, **desenfoque de privacidad** (oculta datos en pantalla), notificaciones.

---

## 2. Cruce con Zensya

| Seedly | Zensya hoy | Estado | Qué haríamos |
|---|---|---|---|
| Dashboard resumen | Inicio del CRM (4 cifras, módulos, próximos pasos) | ◐ | Sumar "sin responder", "citas de hoy de interesados", "reseñas por pedir" y gráfico por día |
| Reporte de embudo | Interesados > Resumen | ◐ | % de paso por etapa, días promedio, pronóstico, velocidad y lista en riesgo |
| Audiencia | — | ✚ | Crecimiento de listas y metas |
| Anuncios / orgánico / SEO / mapas | Píxel, GA4 y Google Ads en el sitio (super-admin) | ◐ | Reporte en el CRM al conectar cuentas (fase de integraciones) |
| Reporte de llamadas | — | ✚ | Desde llamadas registradas (sin telefonía todavía) |
| Contactos | Interesados > Contactos y Pacientes por separado | ◐ | Directorio único de contactabilidad (interesados + pacientes, sin datos clínicos) |
| Listas inteligentes, acciones masivas, fusionar, importar CSV | Importar/exportar JSON | ✚ | Listas guardadas, acciones masivas, duplicados, CSV |
| Consentimiento por canal | `PatientConsent` (pacientes), `communicationsConsent` | ◐ | Consentimiento por canal también para interesados |
| Puntuación de engagement | Puntuación IA de interesados (`aiScore`) | ◐ | Puntos por eventos + decaimiento, junto a la IA |
| Ciclo de vida | Convertir interesado en paciente | ◐ | Interesado → Calificado → Paciente → Recurrente → Inactivo, con reglas |
| Empresas | — | ✚ | Empresas y convenios (opcional) |
| Bandeja unificada | Mensajes (WhatsApp, Instagram, Messenger, plantillas, IA) | ✔ | Se mantiene |
| Notas internas, respuestas rápidas, programar, asignar, abierta/cerrada, carpetas | Notas solo en la ficha del interesado | ✚ | En la bandeja |
| SLA de respuesta | — | ✚ | Objetivo por canal y aviso al equipo |
| Respuestas automáticas, chat web, bot con IA | — | ✚ | Fuera de horario y palabra clave; widget web; IA después (Gemini no disponible aquí) |
| Llamadas en cola | — | ✚ | Recorrer una lista llamando (tel: o WhatsApp) y registrar el resultado |
| Calendario | Agenda | ✔ | Se usa la Agenda; desde el CRM solo "Agendar" |
| Enlaces de reserva de un uso | Reserva online | ◐ | Links personales con límite de usos |
| Tareas | Tareas (tipos, reglas automáticas, por lote, vistas Mías/Equipo) | ◐ | Ver §3 |
| Embudos | Un embudo por sede, etapas, ganado/perdido, valor | ◐ | Varios embudos, puntuación, estancados, pronóstico, campos y tarjeta configurable |
| Automatizaciones | 8 reglas fijas que crean tareas | ◐ | Constructor de flujos; las 8 reglas pasan a ser flujos predefinidos |
| Formularios | Plantillas clínicas, inscripción a eventos, reserva online | ◐ | Formularios de captación (multipaso, consentimiento, conversiones) |
| Campañas de correo | Envíos masivos de eventos y promociones, `ClinicCampaign` (en curso) | ◐ | Secuencias, listas, plantillas, supresiones y analítica |
| Difusión SMS | Envío de plantillas de WhatsApp (tope 250/día) | ◐ | Difusión por WhatsApp con analítica; SMS cuando haya proveedor |
| Códigos QR | — | ✚ | QR dinámico con link corto y escaneos |
| Redes sociales | — | ✚ | Planificador y analítica (requiere permisos de Meta) |
| Documentos | Consentimientos y plantillas con firma | ✔ | Quedan en lo clínico |
| Pagos | Caja (ventas, cobros, cierre) | ✔ | Queda en Caja; en el CRM solo presupuestos de tratamiento (opcional) |
| Reputación | — | ✚ | Pedir reseñas, filtro 4–5★ a Google, metas |
| Dispatch | — | — | Trabajo en terreno: no aplica |
| Ajustes | Configuración > Contactabilidad & CRM | ◐ | Ajustes propios del CRM |
| Desenfoque de privacidad | — | ✚ | "Modo privado" que oculta nombres y teléfonos al compartir pantalla |

---

## 3. Tareas: qué tiene Seedly que no tienen nuestras Tareas

Zensya ya tiene lo que Seedly no tiene: **tareas automáticas por reglas** (reserva sin confirmar, citas de mañana, pago vencido, interesado caliente, ficha sin cerrar, consentimiento, vacaciones, liquidación), **tareas por lote** (un envío a muchos con el resultado de cada uno), asignar a un **rol** y visibilidad por **permiso**, vínculo con paciente, cita, pago o ficha, y reprogramar arrastrando.

Lo que falta y se propone agregar (mejorado):

1. **Vista tablero** por estado, con el mismo arrastre del embudo.
2. **Subtareas** (lista de pasos) y **dependencias** ("no se puede cerrar hasta que…").
3. **Comentarios con @menciones** y aviso a la persona mencionada.
4. **Varios responsables** y **etiquetas**.
5. **Tareas recurrentes** (cada día, semana o mes; p. ej. "llamar a inactivos cada lunes").
6. **Plantillas de tareas**: un conjunto que se aplica de una vez (p. ej. "Post-evaluación": llamar al día 1, escribir al 7, ofrecer control al 30).
7. **Tiempo estimado y cronómetro**, con horas por persona.
8. **Panel**: progreso, sin responsable, sin fecha, vencidas, para hoy, completadas.
9. **Resumen diario** por correo (vencidas y del día) y aviso al asignar.
10. **Solicitudes**: pedidos que llegan del portal del paciente o de un formulario y se aprueban o rechazan.
11. **Estado "En revisión"** para lo que necesita visto bueno.

---

## 4. Organización propuesta del CRM

### Entrada
En el encabezado del menú lateral, donde hoy se elige la sede ("MediGest Centro ⇕"), un interruptor **Clínica · CRM**. Al pasar a CRM el menú lateral entero cambia por el del CRM (casi otro software, con su propio inicio); el cambio de sede sigue en el mismo lugar. El botón CRM de la barra superior se quita.

### Secciones (menú del CRM)
1. **Inicio**: panel de contactabilidad y reportes (embudo, campañas, audiencia, llamadas, anuncios).
2. **Conversaciones**: bandeja unificada con notas internas, respuestas rápidas, programar, asignar, SLA, respuestas automáticas y chat web.
3. **Interesados**: embudos (el tablero actual), puntuación, estancados, pronóstico.
4. **Contactos**: directorio de contactabilidad, listas inteligentes, etiquetas, puntuación, ciclo de vida, consentimientos, acciones masivas, importar.
5. **Seguimiento**: tareas de contactabilidad (las mismas Tareas, filtradas) y llamadas en cola.
6. **Campañas**: correo y WhatsApp (secuencias y envíos únicos), listas, plantillas, supresiones, analítica; eventos y promociones actuales.
7. **Automatizaciones**: constructor de flujos con sus disparadores, acciones y analítica.
8. **Captación**: formularios, códigos QR, enlaces de reserva, chat web y landing pages.
9. **Reputación**: reseñas, filtro inteligente, metas.
10. **Redes y anuncios**: planificador, analítica social, anuncios (al conectar Meta o Google).
11. **Ajustes**: canales, embudos y etapas, campos, etiquetas, variables, puntuaciones, ciclo de vida, horario y horas de silencio, preferencias y baja, integraciones.

Lo que sale del CRM: Caja, Reportes financieros y Liquidaciones vuelven al lado Clínica (el CRM queda solo para contactabilidad). Pacientes sigue en Clínica; el CRM ve a los pacientes como contactos, sin datos clínicos (Ley 20.584).

### Fases
1. **Base**: entrada Clínica · CRM, navegación propia, Inicio, Contactos, Interesados (varios embudos, puntuación, estancados) y Seguimiento con las mejoras de Tareas.
2. **Comunicación**: Conversaciones mejoradas, Campañas de correo y WhatsApp, Reputación.
3. **Automatización y captación**: constructor de flujos, formularios, QR, enlaces de reserva, chat web.
4. **Integraciones externas**: anuncios, redes, GA4, Google Business, SMS y telefonía (necesitan cuentas y credenciales que no hay en este entorno).

---

## 5. Animaciones (mejor que Seedly, sin perder sobriedad)

Seedly casi no anima. Referencias de `docs/rediseno/animaciones/` (Moxen) por uso:

| Momento | Referencia | Qué hace |
|---|---|---|
| Pasar de Clínica a CRM | Repliegue, Horma | El menú cambia con un deslizamiento y las etiquetas entran en cascada |
| Mover interesados | (ya existe) FLIP + latido de etapa | Se mantiene |
| Reportes que cargan | Tesorería, Sincronía, Embudo | Cifras que ruedan, líneas que se dibujan, filtros cruzados entre gráficos |
| Activar una automatización | Eslabón, Empalme, Piloto | Un pulso recorre los cables del flujo y cada paso se enciende con ✓ |
| Enviar una campaña | Obrador | Bandeja de progreso que se pliega en una píldora |
| Bandeja de conversaciones | Casilla | Filas que se despiden y las demás suben; acciones al pasar el cursor |
| Importar contactos | Encaje | Columnas del CSV unidas a los campos con cables |
| Listas y permisos | Permisos, Acta | Encendido en ola; reordenar con FLIP |
| Completar tareas | Despegue | ✓ que se dibuja y la barra que se llena |
| Reagendar desde el CRM | Traslado | Arrastrar la cita con validación |

Reglas: 150–300 ms para la interfaz, lo llamativo solo al terminar algo, y todo se apaga con "reducir movimiento".
