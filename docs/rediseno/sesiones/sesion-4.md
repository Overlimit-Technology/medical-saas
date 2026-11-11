Lee `docs/rediseno/BRIEF.md`, `progreso.md`, `arquitectura.md` y `decisiones.md`, y los hallazgos en `docs/qa-documentacion-software/`. Esta es la sesión 4: seguridad y orden de rutas. No cambies diseño en esta sesión.

1. Corrige los hallazgos de seguridad A-01 a A-06, incluido el bug de `requireRole` con 3 argumentos. Para cada uno agrega un test en `tests/` que falle antes y pase después.
2. Unifica rutas duplicadas según `arquitectura.md`: `usuarios` / `gestion-usuarios` / `doctors` y `dashboard` / `clinic-dashboard`. Deja redirecciones desde las rutas viejas.
3. Separa en el código el "CRM" de cobros (`api/crm/*`) del CRM comercial (leads, chat-meta), con los nombres de `arquitectura.md`. Mantén compatibilidad con lo que ya llama a las rutas viejas.
4. Agrega al menú `/asistente-ia` y `/mis-boletas` donde corresponda según rol.
5. Verifica que todo siga filtrando por `clinicId` y sede activa.

Al terminar: corre build, lint, los tests y `npm run fhir:check-mapping`, `fhir:check-conformance` y `fhir:check-validation`. Marca la sesión 4 en `progreso.md`, haz commit y push a `rediseno`.
