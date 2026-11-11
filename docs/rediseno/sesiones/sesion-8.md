Lee `docs/rediseno/BRIEF.md` (en especial la Fase 3, "Creador de perfiles personalizados"), `progreso.md`, `arquitectura.md`, `sistema-diseno.md` y `decisiones.md`. Esta es la sesión 8: perfiles personalizados.

1. Modelo en Prisma para perfiles personalizados (nombre del cargo, rol base, permisos, configuración de menú e inicio), con migración aditiva y backfill. Integra con `src/lib/permissions.ts`, el middleware y la barra lateral. Agrega los permisos que falten: CAJA, LIQUIDACIONES, REPORTES y TAREAS.
2. Asistente para el Admin con 4 a 6 preguntas simples. Con las respuestas, propone permisos, menú e inicio partiendo del rol base más parecido.
3. Vista previa de "así verá Zensya esta persona" antes de guardar, con todo editable después.
4. Plantillas listas: Contador (sin acceso clínico; inicio de caja, cobros, liquidaciones, boletas y exportaciones), Recepción, Coordinador clínico y Marketing.
5. Si una respuesta implica acceso a datos clínicos, avisarlo en lenguaje simple y aplicar el mínimo legal.
6. Tests: un Contador no puede ver ni por URL ni por API ninguna ficha clínica; los perfiles respetan la sede.

Al terminar: corre build, lint y tests, marca la sesión 8 en `progreso.md`, haz commit y push a `rediseno`.
