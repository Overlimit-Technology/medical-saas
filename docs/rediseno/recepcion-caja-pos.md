# Centro de operaciones de recepción, Caja y POS

Propuesta para revisar **antes de programar** (entregables 1, 2, 3 y 7). Fecha: 2026-11-16. Rama `rediseno`.

## 1. Análisis del estado actual (Paso 0)

### Sala de espera

| Qué | Cómo está hoy | Juicio |
|---|---|---|
| Marcar llegada | `POST /api/appointments/[id]/arrival` con `WAITING`, `ARRIVED` o `DELAYED` (+ minutos). Guarda `Appointment.arrivedAt`, `delayMinutes` y `arrivalNotifiedAt`. Solo Administrador y Secretaria, con filtro por sede. | Funciona. **Se reutiliza.** |
| Estados | No hay estado propio de sala. Se deduce: `arrivedAt` = en sala; `arrivedAt` + hora pasada = "en box". `AppointmentStatus` solo tiene agendada, confirmada, cancelada, atendida y no asistió. | **Incompleto**: faltan "llamado" y "en atención" como hechos reales, no deducidos. |
| Aviso al profesional | Crea un aviso interno (`InternalAlert` tipo `PATIENT_ARRIVED`) que el profesional ve en su campana. | **No es en tiempo real**: la campana se refresca sola cada cierto rato. Sin sonido ni push. |
| Dónde se ve | Dentro del panel de la cita en la Agenda (botón "Llegó") y como etiqueta en el Inicio. No hay lista de espera ni tiempo esperando. | **Falta** la lista, el cronómetro, el umbral y que el profesional pueda responder ("Llamar", "En atención"). |

### Panel actual de la secretaria

- `src/presentation/inicio/Inicio.tsx` + `GET /api/inicio` (`InicioService`): agenda de hoy por profesional, chips de pendientes, "Tus tareas de hoy" y "Caja del día". Fijo: no se puede reordenar ni configurar.
- Existe un **panel personalizable de widgets** (`src/presentation/dashboard/custom/`, catálogo en `src/lib/dashboard/catalog.ts`), con arrastrar, redimensionar, galería, opciones por widget y "volver al panel por defecto". Se guarda **en la base** por usuario y sede (`ClinicMembership.dashboardLayout`). Hoy es **solo para el Administrador** y sus widgets son métricas y gráficos.
- **Se reutiliza** la grilla, el guardado, la galería y el editor. **Hay que ampliarlo**: abrirlo por permisos (no por rol), permitir widgets operativos (con acciones, no solo cifras) y agregar el "layout por defecto de la clínica" que define el Administrador.

### Caja

- Modelos: `PaymentHistory` (un cobro = una cita + un tratamiento + un monto + un medio), `CashMovement` (ingresos y egresos sueltos) y `CashClosure` (cierre del día con totales por medio).
- Endpoints: `/api/caja/dia`, `/resumen`, `/movimientos`, `/pagos`, `/cierre`, `/citas/[id]`, `/tratamientos`. Permiso `CAJA`.
- **Funciona**: cobrar una cita con medio de pago y "Deshacer", ingresos y egresos, cierre del día guardado, historial.
- **Falta casi todo lo pedido**: apertura con monto inicial, varias cajas y turnos, arqueo con diferencias, varios ítems por cobro, pago mixto, abonos y deuda, vuelto, descuentos con tope, anulaciones y devoluciones con historial, categorías de egreso, adjuntos, documentos tributarios, comisiones por prestación y reportes.
- **Se reutiliza**: catálogo de tratamientos y precios por sede (con código Fonasa), planes de sesiones (`TreatmentPlan`), liquidaciones de profesionales (hoy con un porcentaje único por clínica), permisos, `AuditLog`, Tareas (regla "pago vencido").
- **No se reutiliza como base**: `PaymentHistory` no aguanta ítems, pagos mixtos ni anulaciones. Se deja intacto (historial) y los cobros nuevos van al modelo nuevo; un traspaso copia los cobros viejos para que reportes y deudas vean todo.

### Integración POS

**No encontré ninguna integración POS en el repositorio**, en ninguna de sus 17 ramas: no hay endpoints, modelos, credenciales ni llamadas a un proveedor. La única mención es un texto "Próximamente: pagos en línea (Transbank o Mercado Pago)" en el catálogo de widgets. Si la conexión existe, está en otro repositorio o servicio: **necesito saber dónde, o el proveedor y su documentación** (ver sección 5).

### Tiempo real

No hay websockets ni eventos del servidor: todo se refresca por consulta periódica. Propuesta: **Server-Sent Events** (un canal por sede, sin infraestructura nueva) alimentados por `LISTEN/NOTIFY` de Postgres, con consulta periódica como respaldo. Sirve para sala de espera, POS, caja y tareas. Los chats dependen de MongoDB (no disponible en pruebas).

## 2. Modelo de datos propuesto (caja, cobros y POS)

Todo aditivo: tablas nuevas, nada se borra. Montos en pesos enteros (`Int`), sin decimales. Todas llevan `clinicId`, `createdAt` y quién lo hizo.

### Cajas y turnos

| Modelo | Campos principales | Para qué |
|---|---|---|
| `CashRegister` | nombre ("Caja recepción 1"), sede, activa, terminal POS por defecto | Varias cajas por sede. |
| `CashShift` | caja, abierta por / a las, **monto inicial**, estado (`OPEN`, `CLOSED`), cerrada por / a las, responsable actual | Turno. Sin turno abierto no se registra nada. |
| `CashShiftHandover` | turno, de quién, a quién, efectivo contado al traspasar, nota | Traspaso entre secretarias sin cerrar. |
| `CashCount` | turno, medio de pago, **esperado**, **contado**, diferencia, detalle de billetes y monedas (JSON opcional) | Arqueo por medio de pago. |
| `CashShiftClose` | turno, total esperado, total contado, diferencia, **comentario obligatorio si hay diferencia**, informe (PDF) | Cierre e informe. |

### Cobros

| Modelo | Campos principales | Para qué |
|---|---|---|
| `Sale` | número correlativo por sede, paciente (opcional), cita (opcional), profesional, tipo (`APPOINTMENT`, `PATIENT`, `FREE`), subtotal, descuento, total, pagado, **saldo**, estado (`OPEN`, `PAID`, `PARTIAL`, `VOIDED`, `REFUNDED`), turno | El cobro. |
| `SaleItem` | cobro, prestación del catálogo (o texto libre), cantidad, precio unitario, descuento del ítem, total, profesional que atendió, sesión de pack usada | Varios ítems por cobro. |
| `SalePayment` | cobro, turno, medio de pago, monto, recibido y **vuelto** (efectivo), n.º de operación y comprobante (transferencia), transacción POS, estado (`APPROVED`, `VOIDED`) | Pago mixto, parciales y abonos. |
| `PaymentMethodConfig` | nombre, tipo base (efectivo, débito, crédito, transferencia, bono, otro), activo, pide n.º de operación, pide adjunto | Medios configurables. |
| `SaleInsurance` | cobro, previsión (Fonasa / Isapre), n.º de bono, monto del bono, copago | Bonos y copago. |

### Descuentos

| Modelo | Campos principales | Para qué |
|---|---|---|
| `DiscountPreset` | nombre ("Convenio empresa X"), porcentaje o monto, motivo, activo | Descuentos predefinidos. |
| `SaleDiscount` | cobro o ítem, porcentaje o monto, valor aplicado, **motivo obligatorio**, preset usado, autorizado por | Descuento aplicado. |
| `DiscountLimit` | perfil o rol, tope en % | Límite por cargo. Sobre el tope pide autorización. |
| `Authorization` | acción (descuento, anulación, devolución), pedido por, aprobado por, método (PIN o remoto), estado, referencia | Autorizaciones del Administrador. |

### Anulaciones, devoluciones y egresos

| Modelo | Campos principales | Para qué |
|---|---|---|
| `SaleVoid` | cobro, motivo, autorización, reversa POS (si hubo) | Anular sin borrar. |
| `Refund` | cobro, pago original, monto (total o parcial), medio, motivo, autorización, turno | Devolución, registrada como egreso ligado al cobro. |
| `CashEntry` | turno, tipo (`EXPENSE`, `WITHDRAWAL`, `DEPOSIT`, `INCOME`), categoría, monto, medio, descripción, adjunto, responsable | Egresos, caja chica, retiros para depósito. |
| `ExpenseCategory` | nombre, activa | Categorías que configura el Administrador. |

### Packs, deudas y comisiones

| Modelo | Campos principales | Para qué |
|---|---|---|
| `SessionPack` | paciente, prestación, sesiones compradas, usadas, cobro de origen, vence | Packs: se descuenta una sesión por atención. Se enlaza con `TreatmentPlan`. |
| Deuda | No es tabla: es `Sale.saldo > 0`. Vista por paciente con monto y antigüedad. | Deudas y regla de Tareas "Cobrar deuda". |
| `CommissionRule` | profesional, prestación (o todas), porcentaje o monto fijo | Comisión por prestación. |
| `CommissionEntry` | ítem del cobro, profesional, base, comisión, período, liquidación | Alimenta Liquidaciones (hoy usan un porcentaje único). |

### Documentos tributarios (estructura lista, sin proveedor)

| Modelo | Campos principales |
|---|---|
| `TaxDocument` | cobro, tipo (boleta, factura), folio, estado (`PENDING`, `ISSUED`, `FAILED`), proveedor, PDF, enviado a (correo o WhatsApp) |

### POS

| Modelo | Campos principales | Para qué |
|---|---|---|
| `PosTerminal` | sede, caja, ID o serial del proveedor, nombre, activo, último estado, visto por última vez | Terminales. |
| `PosUserDefault` | usuario, terminal | Terminal por defecto de cada secretaria. |
| `PosTransaction` | cobro, terminal, monto, **clave de idempotencia (única)**, ID del proveedor, estado (`PENDING`, `APPROVED`, `REJECTED`, `CANCELLED`, `TIMEOUT`, `ERROR`, `REVERSED`), código de autorización, últimos 4, tipo de tarjeta, vence a las | Un intento de cobro en la máquina. |
| `PosEvent` | transacción, origen (pedido, respuesta, webhook, consulta), cuerpo **sin datos de tarjeta**, ID del evento del proveedor (único) | Bitácora y defensa contra webhooks duplicados. |

Reglas clave del POS: el pago aprobado crea **un solo** `SalePayment` (la transacción guarda cuál); un webhook tardío después de un `TIMEOUT` actualiza la misma transacción y registra el pago si no existía; el navegador nunca habla con el proveedor.

### Auditoría y permisos

- `AuditLog` (ya existe): cada acción sensible con quién, qué, cuándo, caja y valor anterior y nuevo.
- Permisos nuevos, asignables por perfil: `CAJA_ABRIR_CERRAR`, `CAJA_COBRAR`, `CAJA_DESCUENTOS`, `CAJA_ANULAR`, `CAJA_DEVOLVER`, `CAJA_EGRESOS`, `CAJA_REPORTES`, `CAJA_CONFIGURAR`. Quien hoy tiene `CAJA` recibe abrir/cerrar, cobrar y egresos; el resto, solo el Administrador.
- Alertas al Administrador: diferencia de arqueo, anulación, descuento sobre el tope.

### Sala de espera (cambio chico)

`Appointment` suma `calledAt` (el profesional llamó) e `inAttentionAt` (entró a atención). El estado que se muestra sale de esos hechos: agendada → confirmada → en sala → llamado → en atención → atendida / no asistió / cancelada. No se toca `AppointmentStatus`.

## 3. Panel de recepción: layout y personalización

### Sistema

- Se generaliza el panel de widgets que ya existe: cada widget se registra con `clave`, `título`, `permiso requerido`, `tamaños permitidos`, `opciones` (con su validación) y su componente. Agregar un módulo nuevo = registrar un widget.
- Guardado por usuario y sede en la base (`ClinicMembership.dashboardLayout`, ya existe).
- Nuevo: `ClinicSettings.receptionDefaultLayout`, el layout por defecto que define el Administrador para su clínica. Orden: el mío → el de la clínica → el de fábrica.
- "Restablecer a predeterminado" vuelve al de la clínica (o al de fábrica).
- La galería solo muestra los widgets que el permiso de la persona permite.

### Layout por defecto de recepción (grilla de 4 columnas)

| Fila | Widgets |
|---|---|
| 1 | **Indicadores del día** (4×1): citas, confirmadas, por confirmar, en sala, no asistieron, por cobrar. |
| 2-3 | **Agenda del día** (2×2) · **Sala de espera** (2×2) |
| 4-5 | **Tareas** (1×2) · **Caja** (1×2) · **Chats recientes** (2×2, solo con permiso de mensajes) |

En tablet pasa a 2 columnas en el mismo orden.

### Opciones por widget

| Widget | Opciones |
|---|---|
| Agenda del día | Profesionales a mostrar, columnas o pestañas, ocultar canceladas. |
| Sala de espera | Umbral de alerta en minutos (15 por defecto), lista o tarjetas, orden por llegada o por hora de cita, profesional, sonido. |
| Tareas | Filtro por defecto (hoy, atrasadas, completadas), mías o del equipo. |
| Caja | Caja a mostrar, cuántos movimientos. |
| Chats recientes | Canal, solo no leídos. |

### Propuestas extra (mi toque)

1. **Cobro rápido al marcar llegada**: si la cita tiene copago o deuda, "Paciente llegó" ofrece cobrar en el mismo paso.
2. **Semáforo de espera** visible para todos: verde, ámbar, rojo según el umbral, y aviso a la secretaria si el profesional va atrasado, con botón "Avisar demora al paciente".
3. **Lista de reemplazo**: cuando alguien cancela, sugerir pacientes que pidieron adelantar su hora.
4. **Confirmación masiva de mañana** desde el panel (ya existe la regla de Tareas; se conecta al widget).
5. **Cierre asistido**: antes de cerrar caja, avisar citas atendidas sin cobrar y transacciones POS pendientes.
6. **Modo "hora punta"**: vista compacta de sala de espera + cobro, para pantalla táctil.

## 4. Orden de trabajo propuesto

1. Panel de recepción personalizable con Agenda, Sala de espera (con tiempo real) y Tareas.
2. Caja: turnos, cobros con ítems, pago mixto, abonos y deuda, descuentos, anulaciones, egresos, arqueo y cierre.
3. POS con un proveedor simulado (todos los estados), y luego el proveedor real en su sandbox.
4. Comisiones, reportes, documentos tributarios (estructura) y widget de chats.

Cada paso con sus pruebas y capturas antes de seguir.

## 5. Lo que necesito de tu parte

| Tema | Qué necesito |
|---|---|
| **POS** | Qué proveedor es y dónde está la conexión que dices que existe (no está en este repo). Documentación de su API, credenciales de **sandbox**, si tiene webhook (y cómo firma) o hay que consultar el estado, y si permite reversa y ver terminales en línea. |
| **Documentos tributarios** | Si habrá proveedor de boleta electrónica y cuál. Mientras tanto dejo la estructura. |
| **Autorización del Administrador** | PIN en el mismo equipo, aprobación remota, o ambas. |
| **Topes de descuento** | Tope por defecto para la secretaria (propongo 10 %). |
| **Cajas** | Si lo normal es una caja por sede o varias. |
| **Comisiones** | Si se calculan sobre lo cobrado o sobre lo atendido, y si el descuento lo absorbe la clínica o se reparte. |
| **Correo y WhatsApp** | Credenciales para enviar comprobantes (hoy no hay en pruebas). |
| **Tiempo real** | Dónde se despliega la app (si es Vercel, confirmar que acepta conexiones largas; si no, uso consulta cada pocos segundos). |
