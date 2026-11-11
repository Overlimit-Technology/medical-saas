# Rediseño Zensya

Proyecto: rediseño completo de Zensya (repo Overlimit-Technology/medical-saas), software de gestión clínica multi-sede en Chile.

## Reglas para todas las sesiones

- Trabaja siempre en ramas que salen de `rediseno` y abre los pull requests contra `rediseno`. NUNCA toques ni hagas merge a `main`: de ahí sale la app en producción.
- Antes de empezar, lee `docs/rediseno/BRIEF.md`, `progreso.md`, `decisiones.md` y los documentos que pida tu tarea. Si `BRIEF.md` todavía no existe, eres la sesión 1.
- Haz una sola sesión del plan por conversación. No adelantes trabajo de otras sesiones.
- Usa como máximo 1 subagente a la vez para cuidar el límite de uso.
- Antes de decir que terminaste: corre `npm run build`, `npm run lint` y `npx eslint src --quiet`, más los tests y los checks FHIR si tocaste backend. Si algo falla, arréglalo.
- Al terminar: marca tu sesión en `docs/rediseno/progreso.md`, anota decisiones en `decisiones.md`, haz commit, abre el pull request contra `rediseno` y haz merge tú mismo si el build y los tests pasan.
- Si te falta algo (acceso a una web, una variable, la base de datos), NO lo inventes: anótalo en `progreso.md` como bloqueado, sigue con lo que sí puedas y avisa.
- Usa solo datos de prueba. Nunca escribas secretos en el código ni en los commits.
- Legal: Leyes 19.628, 20.584 y 21.719. Mínimo acceso necesario, todo acceso clínico en `AuditLog`, nada clínico a la IA sin anonimizar.

## Entorno en la nube

- La base es un Postgres local del sandbox (`DATABASE_URL` ya viene definida). El script de inicio lo instala, corre las migraciones y los seeds. Si la base no responde, levántala con `service postgresql start` y vuelve a correr `npx prisma migrate deploy`, `npm run db:seed` y `npm run db:clinic-seed`.
- Si falta `SESSION_SECRET`, anótalo como bloqueado; no lo inventes en el código.

## Referencias de diseño

- Pacely (clínica de kinesiología, la referencia principal para agenda y operación clínica): https://demo.codeandchill.store/pacely/#/schedule/day
- Ledra (pagos de sueldos en pasos, para liquidaciones de profesionales): https://demo.codeandchill.store/ledra/#/payroll
- Coffra (movimientos y categorización masiva, para caja y cobros): https://demo.codeandchill.store/coffra/#/money
- Covry (contratos con firmas pendientes, para documentos y consentimientos): https://demo.codeandchill.store/covry/#/contracts
- Wynlo (tareas, para el módulo de Tareas): https://demo.codeandchill.store/wynlo/#/tasks
- Nimbra (métricas, embudo y cuentas en riesgo, para el inicio del Admin): https://demo.codeandchill.store/nimbra/#/overview
- Merrin (inicio con chips accionables, para el inicio de cada rol): https://demo.codeandchill.store/merrin/
- Cirrel (panel con meta mensual y cola de trabajo): https://demo.codeandchill.store/cirrel/
- Solvik (directorio de clientes, para la ficha y el listado de pacientes): https://demo.codeandchill.store/solvik/#/customers

## Animaciones

Las referencias de movimiento están en `docs/rediseno/animaciones/` (recursos de Moxen). Se pueden usar y adaptar dentro del producto; no se redistribuyen ni se publican en un repositorio público.

## Rediseño Zensya: reglas para todas las sesiones

> Esta sección es la más reciente. Si alguna regla de más arriba la contradice (por ejemplo, lo de trabajar en ramas aparte y abrir pull requests), manda lo que dice aquí.

- Trabaja y haz push SOLO en la rama `rediseno`. NUNCA toques ni hagas merge a `main`: de ahí sale la app en producción.
- Antes de empezar, lee `docs/rediseno/BRIEF.md`, `progreso.md`, `decisiones.md` y los documentos que pida tu tarea.
- Haz solo la sesión que te pidieron. No adelantes trabajo de otras.
- Usa como máximo 1 subagente a la vez para cuidar el límite de uso.
- Antes de terminar: corre `npm run build`, `npm run lint` y `npx eslint src --quiet`, más los tests y los checks FHIR si tocaste backend. Si algo falla, arréglalo.
- Al terminar: marca tu sesión en `docs/rediseno/progreso.md`, anota las decisiones en `decisiones.md`, haz commit y push a `rediseno`.
- Si te falta algo (acceso a una web, una variable), NO lo inventes: anótalo en `progreso.md` como bloqueado y sigue con lo que sí puedas.
- La IA de Gemini no está disponible en este entorno: no la pruebes ni la simules; solo deja el código listo.
- Usa solo datos de prueba. Nunca escribas secretos en el código ni en los commits.
- Legal: Leyes 19.628, 20.584 y 21.719. Mínimo acceso necesario, todo acceso clínico queda en `AuditLog` y nada clínico va a la IA sin anonimizar.
- La carpeta de animaciones de referencia está en `docs/rediseno/animaciones/`.
