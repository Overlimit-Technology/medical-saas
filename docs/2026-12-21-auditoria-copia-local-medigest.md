---
titulo: "Auditoría de la copia local medigest frente al árbol de funciones de Zensya"
fecha: 2026-12-21
---

# Auditoría de la copia local `medigest` frente al árbol de funciones de Zensya

**Qué revisé:** la copia local `C:\Users\FTEZe\Documents\Programacion\Overlimit\medigest`, que es la que tiene trabajo sin subir. Está en `main`, parada en `f5b4b84` (18-10-2026) y va 243 commits atrás de `origin/main`. La comparé con `origin/rediseno` (`ff78720`). Solo leí: no cambié código ni hice commits.

## 1. Resumen

De las 233 funciones del árbol:

| Estado | Cantidad |
|---|---|
| ✅ Hecha, tu trabajo no la toca | 185 |
| 🔧 Mejorando | 1 |
| 🚧 Haciendo | 0 |
| ✔️ Terminada por ti | 0 |
| ⚠️ En riesgo al juntar con `rediseno` | 2 hechas, más 4 parciales del mismo frente |
| ❌ No la estás haciendo (parciales o pendientes) | 19 🟡 y 25 ❌ |

**La conclusión:** el trabajo local son dos cosas. Una es una versión antigua de la conexión con Meta, que `rediseno` ya reemplazó por otra más completa. La otra es una función nueva (ficha armada al momento) que no está en el árbol. Ninguna de las dos completa una función parcial o pendiente.

Esta copia es tan antigua que la mayoría de las ✅ ni siquiera existen aquí. Las confirmé contra `origin/rediseno`, no contra esta copia.

## 2. Lo que estás haciendo

**🔧 Canales y números de Meta por sede (`PS12`), antes 🟡**
- **Archivos:** `src/lib/secretBox.ts`, `src/app/api/webhooks/meta/[webhookKey]/route.ts` y `src/server/chat-meta/` (`metaChannelConfig.ts`, `metaGraph.ts`, `metaWebhook.ts`, `processMetaWebhook.ts`). También `CrmSettingsService.ts`, `CrmTab.tsx` (+463 líneas) y `MetaChatService.ts`.
- **Qué hace:** cada sede pone su propia app de Meta (tokens y App Secret cifrados) y tiene su propio webhook. Configuración › CRM muestra un diagnóstico y tiene un botón para probar la conexión (`/api/clinic-settings/crm/test`).
- **Estado frente a `rediseno`: quedó obsoleto.** `rediseno` ya tiene:
  - la misma migración, idéntica (`20260925120000_add_meta_channel_credentials`);
  - versiones más nuevas y más grandes de los mismos archivos (`secretBox.ts` 48 → 174 líneas, `metaWebhook.ts` 233 → 418, `processMetaWebhook.ts` 87 → 277);
  - un modelo distinto: `MetaConnection` con registro integrado de Meta (embedded signup), webhook central `/api/webhooks/meta` y 5 migraciones más de Meta.
- **Qué falta:** nada que valga la pena terminar aquí. Lo útil sería rescatar, si `rediseno` no lo tiene, el diagnóstico visible y el botón de probar conexión.

**Ficha armada al momento, guardable como plantilla (no está en el árbol)**
- **Archivos:**
  - `src/presentation/consultation/components/QuickRecordBuilder.tsx` y `src/app/api/consultations/[appointmentId]/quick-record/route.ts`;
  - `createQuickRecord` en `ConsultationsService.ts`, más cambios en `StageRecords.tsx` (+251 líneas), `Consultation.ts` y `consultationSchemas.ts`;
  - `ClinicalRecordsList.tsx` y `ClinicalRecordsViewModel.tsx`, con el botón «guardar como plantilla».
- **Qué hace:** en la consulta, el profesional arma una ficha sin plantilla previa. Elige los campos (texto, número, fecha, sí/no, selección) y su orden, y puede guardar esa estructura como plantilla. Por debajo usa una plantilla inactiva de un solo uso.
- **Lo más cercano del árbol:** «Tipos de atención por especialidad» (`XC13`) y «Plantillas de fichas» (`PA07`). `rediseno` solo tiene el tipo «Libre» (motivo y nota con tus palabras), no un armador de campos.
- **Qué falta:** ❓ no pude verificar que funcione. No la ejecuté, y no tiene tests propios.

## 3. Lo que falta y nadie está haciendo

Sigue igual que en el árbol. Tu trabajo local no toca nada de esto:

- **Área médica:**
  - detalle de cita antiguo;
  - DICOM, solo con visor mínimo;
  - FEA, telemedicina y grabar la sesión (`IA06`).
- **Administrativa:** máquinas POS, `/caja/historial`, boletas del SII, facturadores y REM.
- **CRM:**
  - bandeja omnicanal, plantillas y ventana de 24 h de WhatsApp, y Lead Ads (todas necesitan configuración externa ⚙️);
  - bug del 300 % de conversión;
  - Google Calendar, Ads, píxel por clínica y correo propio por sede.
- **Marketing:**
  - mensajería por WhatsApp de Meta;
  - conteo de reseñas desde Google;
  - publicar en redes sociales.
- **IA:** dictado, nota sugerida, «Preguntar a la IA», asistente de reserva, agente del CRM y los pendientes `IA01`, `IA02`, `IA04`, `IA05`, `IA11` e `IA12`.
- **Portal:** pagos en línea (`CO01`).
- **Configuración:** IMED, Recemed y conexión con otras apps.
- **Plataforma:**
  - cobro de la suscripción;
  - `/legacy-access`;
  - widgets «Próximamente» desactualizados;
  - saldo prepago de WhatsApp y respaldos con restauración.

**Dato aparte:** dos ❌ del árbol ya quedaron hechas en `rediseno` el 20-12, en el commit `ec5384c`. Son «Recetas con vademécum» (`PA06`) y «Descargar recetas desde el portal» (`PA19`).

## 4. Riesgos al juntar con `rediseno`

1. **⚠️ Borras archivos que `rediseno` sigue usando.** Son `src/app/api/webhooks/meta/instagram/route.ts`, `src/app/api/webhooks/meta/whatsapp/route.ts` y `src/server/leads/integrations/meta.ts`. Si ese borrado entra al merge, podrían romperse:
   - comentarios de Instagram con respuesta pública y mensaje privado (✅);
   - reconocer solicitudes de hora en comentarios (✅);
   - Lead Ads, la bandeja omnicanal y la mensajería por WhatsApp (🟡).
2. **Choques seguros en archivos muy tocados en `rediseno`:**
   - `MetaChatService.ts`: ±1.342 líneas de diferencia;
   - `ConsultationsService.ts`: ±509;
   - `CrmTab.tsx`;
   - `StageRecords.tsx`;
   - `secretBox.ts`, `metaGraph.ts`, `metaWebhook.ts` y `processMetaWebhook.ts`, con contenido distinto al de `rediseno`.
3. **Migraciones:** no hay riesgo. La única es idéntica a la de `rediseno`. Tampoco tocas `src/lib/plans/catalog.ts`.
4. **Recomendación:** no mezclar esta copia tal cual. Si quieres conservar la ficha al momento, conviene rehacerla sobre `rediseno`, y dejar fuera los borrados y los archivos de Meta.

## 5. Trabajo sin commit (se puede perder)

**Todo el trabajo local está sin commit:**
- 27 archivos modificados o borrados;
- 14 archivos de código sin seguimiento (rutas, servicios, `QuickRecordBuilder.tsx`, `secretBox.ts` y la migración);
- `docs/qa/`, `docs/investigacion/`, tres documentos de políticas y fichas, scripts de la landing y dos imágenes de marca.

**Hay además un stash antiguo, del 22-08:** «backup pre-switch-main». Tiene cambios en `Sidebar.tsx`, en el seed SQL y en `.claude/settings.local.json`.

**Fuera de la auditoría:** hay 10 ramas locales `feat/*` en otras copias (`medigest-meta`, `medigest-lab`, `medigest-correos`, etc.). Varias van más de 200 commits atrás de `origin/main`; `feat/laboratorio-bot` tiene 2 commits sin subir.

## 6. Tabla completa (solo las filas que cambian)

No repito las 185 filas ✅ que tu trabajo no toca: quedan igual que en el árbol.

| Área › Módulo | Función | Código | Antes | Ahora | Evidencia |
|---|---|---|---|---|---|
| CRM › Integraciones | Canales y números de Meta por sede | `PS12` | 🟡 | 🔧 (obsoleto frente a `rediseno`) | `[webhookKey]/route.ts`, `metaChannelConfig.ts`, `CrmTab.tsx` |
| CRM › Respuestas automáticas | Comentarios de Instagram con respuesta y mensaje privado | | ✅ | ⚠️ | borra `webhooks/meta/instagram/route.ts` |
| CRM › Respuestas automáticas | Reconocer solicitudes de hora en comentarios | | ✅ | ⚠️ | mismo borrado |
| CRM › Chat unificado | WhatsApp, Instagram y Messenger en una bandeja | `CR07` | 🟡 | 🟡 + choque | `MetaChatService.ts` y borrado de `whatsapp/route.ts` |
| CRM › Integraciones | Formularios de Lead Ads de Meta | | 🟡 | 🟡 + choque | borra `leads/integrations/meta.ts` |
| Automatizaciones › Recordatorios | Mensajería por WhatsApp de Meta | `PS12` | 🟡 | 🟡 + choque | `metaGraph.ts` distinto |
| CRM › Chat unificado | Plantillas aprobadas y ventana de 24 h | `PS12` | 🟡 | 🟡 + choque | `metaGraph.ts` distinto |
| Área médica › Consulta guiada | Ficha armada al momento y guardar como plantilla | (no está en el árbol) | — | ❓ hecha en local, no verificada | `QuickRecordBuilder.tsx`, `quick-record/route.ts`, `createQuickRecord` |
