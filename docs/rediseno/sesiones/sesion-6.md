Lee `docs/rediseno/BRIEF.md`, `progreso.md`, `arquitectura.md`, `sistema-diseno.md` y `decisiones.md`. Esta es la sesión 6: rediseñar las pantallas del profesional y del admin, usando SOLO el sistema de diseño.

Profesional: atención y ficha clínica (próximo paciente a un clic, dictado por voz a un clic, borrador IA siempre revisable antes de guardar, fichas sin cerrar bien visibles); su agenda personal y sus boletas.

Admin: equipo y usuarios (ya unificados en la sesión 4), boxes, tratamientos, sedes; liquidaciones como flujo en pasos con un solo botón "Siguiente" (Horas → Ajustes → Revisar → Aprobar); reportes y métricas con comparación contra el período anterior; leads y mensajes (CRM comercial) con los nombres nuevos.

En todas: estados vacío, cargando y error, responsive, `<select>` migrados a `Select`.

Al terminar: corre build y lint, marca la sesión 6 en `progreso.md`, haz commit y push a `rediseno`.
