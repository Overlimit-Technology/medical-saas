Lee `docs/rediseno/BRIEF.md`, `progreso.md`, `arquitectura.md`, `sistema-diseno.md` y `decisiones.md`. Esta es la sesión 5: rediseñar las pantallas de la secretaria usando SOLO los componentes y tokens del sistema de diseño (si falta un componente, agrégalo al sistema).

1. Agenda: vistas día (en carriles por profesional o box, estilo Pacely), semana y mes; filtros visibles por profesional, box y estado; "huecos libres"; "en box ahora"; arrastrar para mover; confirmación clara al cancelar con opción de deshacer.
2. Pacientes: listado con búsqueda por nombre y RUT, y ficha completa en una sola vista (datos, citas, tratamientos, pagos, documentos), mostrando datos clínicos solo a quien tenga permiso.
3. Caja: pulir la pantalla creada en la sesión 3 (cobrar, cierre de caja con su animación, historial del día).
4. Reservas online pendientes y mensajes, si quedan bajo la secretaria según `arquitectura.md`.
5. Migra los `<select>` nativos de estas pantallas al componente `Select`.
6. Cada pantalla con estados vacío, cargando y error, y responsive.

Al terminar: corre build y lint, marca la sesión 5 en `progreso.md`, haz commit y push a `rediseno`.
