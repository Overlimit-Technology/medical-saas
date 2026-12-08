# Cuentas de demostración

Datos ficticios para mostrar Zensya completo en producción (`app.zensya.cl`). Los crea el script
`scripts/demo/seed-demo.ts`. No hay personas reales: correos `@demo.zensya.cl` (no reciben correo), teléfonos
`+56 9 0000 XXXX`, RUT inventados. Las demás clínicas y cuentas de producción no se tocan.

**Contraseña:** la misma de las cuentas de prueba `@test.cl` (no se escribe aquí). Sirve para el equipo y para el
portal del paciente.

## Clínicas

| Clínica | Plan | Para mostrar |
| --- | --- | --- |
| Centro Médico Demo Zensya (Santiago) | Enterprise, con todos los módulos de IA | Todo: agenda, ficha por especialidad, caja, convenios, gastos, liquidaciones, CRM, marketing |
| Centro Médico Demo Zensya · Viña | Enterprise | Varias sedes: la dueña, la recepción y el médico trabajan en las dos |
| Clínica Demo Básica (Concepción) | Basic, en prueba (vence en ~18 días) | Límites del plan, módulos bloqueados y aviso de prueba |

## Cuentas del equipo

| Correo | Quién | Qué muestra |
| --- | --- | --- |
| direccion@demo.zensya.cl | Carolina Fuentes · Administradora (dueña) | Todo, en Santiago y Viña. Panel, reportes, configuración, convenios, gastos, liquidaciones |
| recepcion@demo.zensya.cl | Valentina Soto · cargo Recepción | Agenda, sala de espera de hoy, caja abierta, cobros, deudas, lista de espera |
| contador@demo.zensya.cl | Felipe Araya · cargo Contador | Caja, flujo, gastos y por pagar, cuentas por cobrar a convenios, liquidaciones y boletas |
| coordinacion@demo.zensya.cl | Daniela Muñoz · cargo Coordinación | Tareas del equipo, avisos internos, vacaciones |
| marketing@demo.zensya.cl | Ignacio Rojas · cargo Marketing | CRM (embudos, interesados con puntaje IA), campañas, formulario, evento, promoción, encuestas |
| medicina@demo.zensya.cl | Dr. Andrés Contreras · Medicina general | Consulta por etapas, recetas, órdenes de examen, documentos. Se liquida por comisión |
| odontologia@demo.zensya.cl | Dra. Josefina Vergara · Odontología | Presupuesto por etapas, radiografías, consentimiento firmado |
| kinesiologia@demo.zensya.cl | Matías Herrera · Kinesiología | Plan de 12 sesiones, sesiones grupales de pilates (miércoles), ficha con EVA y rango |
| psicologia@demo.zensya.cl | Antonia Lagos · Psicología | Notas DAP, evaluación de riesgo, nota privada |
| nutricion@demo.zensya.cl | Camila Bravo · Nutrición | Peso y minuta. Se liquida por % de la clínica |
| dermatologia@demo.zensya.cl | Dra. Isidora Pérez · Dermatología y estética | Fotos clínicas antes/después, presupuesto de sesiones, consentimiento pendiente |
| admin.basica@demo.zensya.cl | Rodrigo Pizarro · Administrador (plan Basic) | Cómo se ve una clínica con plan Basic |
| medico.basica@demo.zensya.cl | Dr. Tomás Silva · Medicina (plan Basic) | Agenda y ficha en el plan Basic |

No hay super admin de demo: el panel de super admin se muestra con las cuentas de los socios.

## Pacientes vitrina (Centro Médico Demo)

| Paciente | Con quién | Qué tiene |
| --- | --- | --- |
| Marcela Díaz Fuentes | Medicina | Hipotiroidismo: varias consultas, exámenes con resultado fuera de rango y revisado, orden pendiente, ecografía en PDF, informe y certificado. **Portal** |
| Javier Morales Tapia | Odontología | Presupuesto aceptado en parte, 2 radiografías, consentimiento de endodoncia firmado por enlace |
| Francisca Torres Reyes | Kinesiología | Plan de 12 sesiones en curso, Isapre Colmena (cobro con convenio), radiografía y ecografía, orden de kine. **Portal** |
| Sofía Castillo Núñez | Dermatología | Melasma: fotos de cada sesión, presupuesto de 6 sesiones, consentimiento estético pendiente de firma. **Portal** |

Portal del paciente: `app.zensya.cl/portal/demo-zensya`, con el correo de la paciente (se ve en su ficha) y la
contraseña común.

## Enlaces públicos

- Reserva online: `app.zensya.cl/reservar/demo-zensya-centro`
- Opinión (filtro de reseñas): `app.zensya.cl/opinion/demo-zensya-opinion`
- Formulario de captación: `app.zensya.cl/f/demo-zensya-evaluacion-estetica`

## Qué hay en los datos

- ~2 meses de historia y 3 semanas de agenda futura, con citas atendidas, no asistidas, canceladas, confirmadas,
  reservas que llegaron por la web y un sobrecupo. Hoy: pacientes en sala y uno en atención (según la hora en que se
  cargó).
- Fichas cerradas con el flujo real de consulta (datos clínicos cifrados).
- Caja por día con cobros, pagos mixtos, descuentos, 3 deudas, una devolución, egresos y retiros; la caja de hoy queda
  abierta. Cada cobro marca la cita como pagada.
- Convenios (Colmena, Banmédica y una empresa) con tarifas y cuentas por cobrar facturadas y pagadas.
- Gastos de 3 meses con proveedores y centros de costo, uno por vencer y uno vencido.
- Liquidaciones: hace 2 meses aprobadas, con boleta emitida y pagada; el mes pasado aprobadas y con parte de las
  boletas emitidas; el mes actual abierto con un descuento.
- CRM, campañas enviadas y en borrador, encuestas respondidas, tareas, lista de espera, vacaciones y un día cerrado.

Nada queda programado para enviarse: las citas futuras figuran con el recordatorio ya enviado, la encuesta automática
está apagada, las automatizaciones están apagadas y no hay conexión con WhatsApp o Meta.

## Volver a cargarla

Las fechas quedan fijas desde el día en que se carga: con los días, las citas «futuras» pasan a ser pasadas sin
atender. Para refrescarla se vuelve a correr el script, que primero borra todo lo de la demo (solo `demo_clinic_*`,
`demo_u_*` y sus archivos en Cloudinary) y la crea de nuevo con fecha de hoy:

```
DEMO_TARGET=prod MAIL_DRY_RUN=1 RESEND_API_KEY= GEMINI_API_KEY= APP_PUBLIC_URL=https://app.zensya.cl \
  DATABASE_URL=… CLINICAL_DATA_KEY=… CLOUDINARY_CLOUD_NAME=… CLOUDINARY_API_KEY=… CLOUDINARY_API_SECRET=… \
  npx tsx scripts/demo/seed-demo.ts
```

`--reset-only` solo la borra. Tarda alrededor de una hora (la carga del 2026-12-08 tomó 61 minutos: cada ficha y cada
cobro pasan por los servicios reales).

En producción el script se detiene antes de borrar o escribir nada si la `CLINICAL_DATA_KEY` local no descifra el
registro de control del cifrado (`CryptoCanary`) que crea producción: así no puede dejar fichas cifradas con otra
clave. Si producción aún no lo crea, basta con abrir Super-admin › Sistema una vez.
