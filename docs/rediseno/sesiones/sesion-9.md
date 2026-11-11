Lee `docs/rediseno/BRIEF.md`, `progreso.md`, `arquitectura.md`, `sistema-diseno.md` y `decisiones.md`. Esta es la sesión 9: rediseñar las pantallas que faltan usando SOLO el sistema de diseño.

1. Login, selección de sede y cambio de contraseña.
2. Reserva online pública `/reservar/[key]`: lo más simple posible para un paciente desde el celular.
3. Portal del paciente (referencia: `docs/prototipos/portal-paciente/index.html`).
4. Configuración (incluida la activación de reglas de Tareas).
5. Vacaciones: dale un modelo propio en vez de `InternalAlert` (migración con traspaso de datos) y haz que las vacaciones aprobadas bloqueen la agenda (hallazgo B-11).
6. Super-admin y pantallas FHIR: solo aplicar el sistema visual, sin rediseño profundo.
7. Revisa cualquier pantalla de `src/app/(app)` que todavía no use el sistema nuevo.

Al terminar: corre build, lint, tests y los checks FHIR, marca la sesión 9 en `progreso.md`, haz commit y push a `rediseno`.
