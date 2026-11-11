Lee `docs/rediseno/BRIEF.md` (Fase 6), `progreso.md`, `arquitectura.md` y `decisiones.md`. Esta es la sesión 10: QA final.

1. Lanza UN subagente revisor que no haya participado en el diseño. Debe actuar como usuario nuevo y poco técnico, y con cada rol (Secretaria, Profesional, Admin y un perfil Contador creado con el asistente) ejecutar las 10 tareas más comunes, contar clics y anotar dónde dudaría.
2. Que revise también: nombres ambiguos, estados vacío y error, modo oscuro, celular, teclado, aislamiento entre sedes y que nadie vea datos clínicos sin permiso.
3. Entrega `docs/rediseno/qa-final.md` con los problemas priorizados.
4. Corrige los críticos y altos. Máximo 2 vueltas de revisión y corrección; lo que quede, déjalo como pendiente.
5. Corre `npm run build`, `npm run lint`, `npx eslint src --quiet`, los tests y los 3 checks FHIR. Nada puede quedar roto.
6. Entrega `docs/rediseno/resumen-final.md`: qué cambió y por qué, antes y después de cada pantalla, migraciones creadas y pendientes.

Marca la sesión 10 en `progreso.md`, haz commit y push a `rediseno`.
