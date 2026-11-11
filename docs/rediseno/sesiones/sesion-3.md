Lee `docs/rediseno/BRIEF.md`, `progreso.md`, `arquitectura.md`, `sistema-diseno.md` y `decisiones.md`. Esta es la sesión 3: la estructura base que ve cada usuario.

1. Barra lateral nueva según `arquitectura.md`: menú por rol, contadores de lo que espera acción, widget de progreso fijo ("Atendidos hoy 7/45", "Caja del día") y selector de sede claro.
2. Caja: sácala de la Agenda y dale su propio ítem en la barra lateral, con resumen siempre visible (total del día, cobros pendientes) y la opción de cobrar desde cualquier cita sin salir de la pantalla. Mueve la lógica sin romper `api/crm/*`, o renómbrala con redirecciones.
3. Buscador global Ctrl/⌘+K: pacientes (nombre y RUT), citas, leads y pantallas. Respeta permisos y sede.
4. Inicio por rol (Secretaria, Profesional, Admin) según el brief, con saludo, chips accionables y KPIs con comparación. Usa datos reales de los servicios existentes; donde falte un dato, deja estado vacío, no números falsos.
5. Barra inferior en el celular con 4 accesos + "Más".
6. Verifica con los 3 usuarios de prueba que cada rol ve solo lo suyo.

Al terminar: corre build y lint, marca la sesión 3 en `progreso.md`, anota decisiones, haz commit y push a `rediseno`.
