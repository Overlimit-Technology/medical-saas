Lee `docs/rediseno/BRIEF.md`, `progreso.md`, `auditoria-ux.md`, `arquitectura.md` y `decisiones.md`. Esta es la sesión 2: Fase 1 (versión reducida) + Fase 2 del brief. Trabaja con la mayor profundidad posible.

1. Identidad: extrae de la landing (https://zensya.cl y el repo `Overlimit-Technology/zensya-landing-page`, carpetas `src/framer/` y `src/index.css`) colores, tipografías (Syne + Lexend), radios, tarjetas glass, botones y animaciones. Esta identidad reemplaza la actual de la app.
2. Animaciones: revisa la carpeta `docs/rediseno/animaciones/` y elige las mejores para: entrada de página, listas, hover, completar tarea, cerrar caja, confirmar cita, primera carga del inicio, skeletons y toasts.
3. Referencias: inspecciona solo estas 3 plantillas, recorriendo sus secciones internas:
   * https://demo.codeandchill.store/pacely/#/schedule/day (agenda clínica en carriles)
   * https://demo.codeandchill.store/wynlo/#/tasks (tareas)
   * https://demo.codeandchill.store/merrin/ (inicio con chips accionables)

Si no puedes abrirlas, anótalo como bloqueado y no inventes cómo se ven.

4. Construye el sistema de diseño: tokens en `tailwind.config.ts` y `globals.css` (claro y oscuro) y los componentes base de la Fase 2 del brief. Reestiliza el `DialogProvider` existente sin reemplazarlo. Respeta `prefers-reduced-motion` y contraste AA.
5. Crea una página interna `/dev/design-system` que muestre todos los componentes y animaciones.

No rediseñes pantallas todavía. Entrega `docs/rediseno/referencias.md` y `docs/rediseno/sistema-diseno.md` (cómo usar cada componente y token).

Al terminar: corre `npm run build` y `npm run lint`, marca la sesión 2 en `progreso.md`, anota decisiones, haz commit y push a `rediseno`.
