Lee `docs/rediseno/BRIEF.md` (en especial la Fase 5), `progreso.md`, `arquitectura.md`, `sistema-diseno.md` y `decisiones.md`. Esta es la sesión 7: el módulo de Tareas completo, frontend y backend. Trabaja con la mayor profundidad posible.

1. Diseña primero el modelo en Prisma (tarea, tarea por lote con sus ítems, vínculos a paciente/cita/lead/pago/ficha/documento, asignación a persona o rol, origen manual o automático, regla que la creó). Migración aditiva.
2. Reglas automáticas del brief: reserva online sin confirmar, cita de mañana sin confirmar, pago vencido, lead caliente, ficha sin cerrar, consentimiento sin firmar, solicitud de vacaciones, liquidación lista. Cada regla se activa o desactiva en Configuración. Evita duplicados y cierra la tarea sola cuando lo pendiente se resuelve.
3. Tarea por lote: por ejemplo "Enviar presupuesto · 0/20" con la lista de pacientes, enviar a uno o a todos, y cada ítem se marca solo al enviarse.
4. Interfaz con referencia de https://demo.codeandchill.store/wynlo/#/tasks: crear con escribir y Enter, lenguaje natural opcional, vistas Hoy / Esta semana / Todas / Hechas, "Mías" y "Del equipo", chips por tipo con contador, agrupación Vencidas / Hoy / Esta semana / Más adelante, arrastrar para reprogramar, completar con animación y deshacer.
5. Contador en la barra lateral y tareas de hoy en el inicio de cada rol.
6. Legal: cada persona solo ve lo que sus permisos permiten (sin acceso clínico, solo "Llamar a paciente · J. Pérez"), todo queda en `AuditLog`, y los envíos masivos respetan el consentimiento de comunicaciones.
7. Tests para las reglas automáticas, los permisos y el aislamiento entre sedes.

Al terminar: corre build, lint y tests, marca la sesión 7 en `progreso.md`, anota decisiones, haz commit y push a `rediseno`.
