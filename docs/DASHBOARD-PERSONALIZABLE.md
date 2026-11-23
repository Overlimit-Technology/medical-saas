# Panel personalizable del admin

La **Vista general** (`/clinic-dashboard`, solo ADMIN) es un panel de widgets que cada admin arma a su manera. Reemplaza la vista fija de antes (`AdminOverview` y `GET /api/dashboard/clinic-overview`). Sus cifras siguen en el diseño por defecto.

El movimiento y la mecánica son los de **Parrilla**, de Moxen ([moxen.cl/recursos](https://moxen.cl/recursos)), con los colores del portal. Su licencia permite usarlo y cambiarlo en productos que se entregan o venden; no permite redistribuirlo como recurso, plantilla o biblioteca.

## Qué puede hacer el usuario

No hay modo editar: el panel siempre se puede reordenar.

| Acción | Cómo |
|---|---|
| Mover | Arrastrar el widget por su cabecera (las seis motas a la izquierda son el asa). El widget sigue al puntero, se levanta e inclina un poco, aparece la rejilla de casillas y una sombra de encaje punteada marca dónde va a caer. Los vecinos se apartan con un resorte y, al soltar, todo sube para no dejar huecos. Si se suelta fuera de la rejilla, vuelve rebotando a su sitio. Cerca del borde de arriba o de abajo, la página se desplaza sola |
| Cambiar el tamaño | Arrastrar el tirador de la esquina inferior derecha. El widget sigue al puntero y el encaje y los vecinos se mueven en pasos de casilla; el contenido se recompone con el tamaño. En el engranaje están los atajos (Pequeño, Mediano, Grande, Ancho completo, Completo alto) y el ajuste "a tu medida" |
| Quitar | La **×** que aparece al pasar el puntero (siempre visible en pantallas táctiles). El widget se apaga y los demás suben |
| Añadir | **Añadir widget** abre la galería desde abajo, agrupada por categoría y con buscador. Al tocar un widget se ve una vista previa en cada tamaño y en cada tipo de gráfico, con datos de ejemplo, y se añade al final con un toque. Con el mouse, una tarjeta de la galería se arrastra al panel: la galería baja, el widget sigue al puntero, el encaje marca su hueco y, al soltar, nace ahí con un resorte; si se suelta fuera, vuelve rebotando a la galería |
| Teclado | Con el foco en el asa, las flechas mueven el widget una casilla; con el foco en el tirador, lo agrandan o lo achican. **Supr** lo quita. Cada cambio se anuncia a los lectores de pantalla |
| Filtrar por periodo | Semana, mes, trimestre, semestre o año, con flechas para ir al periodo anterior o al siguiente. Cada cifra se compara con el periodo previo del mismo largo |
| Cambiar el gráfico | Engranaje del widget → Tipo de gráfico. Solo aparecen los gráficos que tienen sentido para esa métrica |
| Periodo propio | Un widget puede ignorar el filtro del panel y mostrar siempre, por ejemplo, el año actual |
| Meta con semáforo | En las cifras: verde al cumplirla, ámbar desde el 80 % y rojo más abajo. En las métricas donde subir es malo (inasistencias, cobros pendientes) la meta es un máximo |
| Exportar | CSV de cada widget (se abre bien en Excel) |
| Volver al inicio | **Restablecer** borra el diseño guardado: los widgets del diseño por defecto vuelan a su sitio, los que sobran se apagan y los que faltan nacen |

El diseño se guarda solo, unos instantes después de cada cambio. Queda guardado por usuario y por sede.

## La rejilla

Doce columnas, casillas de 52 px de alto y huecos de 10 px (tres filas miden 176 px). Cada widget tiene su casilla (`x`, `y`) y su tamaño (`w` de 1 a 12 columnas, `h` de 1 a 24 filas). Lo mínimo es 3×3 para las cifras (KPI, tendencia, anillo, acceso directo) y 4×3 para los gráficos (`minSpan` en `src/lib/dashboard/catalog.ts`).

`src/lib/dashboard/pack.ts` tiene el algoritmo de Parrilla:

- `compacta`: el widget que se mueve queda fijo; los demás, ordenados por fila y columna, suben cuanto pueden y, si chocan, bajan por debajo del que estorba.
- `previa`: la disposición que saldría si el widget se pusiera en una casilla. Se calcula siempre desde la disposición de cuando empezó el arrastre, así que volver con el puntero deja todo como estaba.
- `placeAll`: da casilla a los widgets que no la tienen (los nuevos y los de diseños viejos), en el primer lugar libre.
- `narrowLayout`: la disposición de las pantallas angostas.

Cómo se reparte una cifra según su tamaño (`layoutOf` en `Figure.tsx`):

| Casillas | Qué muestra |
|---|---|
| Hasta 4 filas y 3 columnas | Solo el valor; la etiqueta es el título |
| Hasta 4 filas, de 4 a 9 columnas | Valor, variación con color y minigráfica |
| Hasta 4 filas, 10 columnas o más | Valor y variación, tendencia ancha y detalle en tres zonas |
| 5 filas o más | Valor y variación, tendencia, periodo anterior y meta |

Los números y los anillos se ajustan al tamaño real de su widget con *container queries*.

## Movimiento

`CustomDashboard.tsx` escribe la posición de cada widget directo en el elemento (`transform`, `width` y `height`, con un caché para no repetir lo que no cambió) y `parrilla.css` lo anima. React solo dibuja el contenido, así que arrastrar no vuelve a dibujar los gráficos.

- Los resortes son curvas `linear()` que calcula `muelle()`: uno para los movimientos (`--pa-muelle`) y otro más suelto para los rebotes. Si el navegador no admite `linear()`, se usa una `cubic-bezier`.
- Solo se anima `transform`, `width`, `height`, `scale`, `rotate` y `opacity`.
- Al cambiar el ancho de la ventana no hay vuelos: todo se recoloca de golpe.
- Con movimiento reducido, los widgets se colocan sin resortes ni vuelos.

## Responsive

La rejilla depende del ancho real del panel, no del de la ventana:

- **12 columnas** desde 880 px de ancho útil (escritorio y laptop): se arrastra y se cambia el tamaño;
- **más angosto** (tablet y celular): los widgets fluyen en orden de lectura, los de hasta 3 columnas a media fila y los demás a fila completa. Ahí no hay asa ni tirador; se puede añadir, quitar y configurar;
- **menos de 240 px**: todos a fila completa.

Bajo 1024 px el menú lateral de la app pasa a ser un cajón que se abre con ☰. El panel de notificaciones de la derecha aparece desde 1536 px; más abajo se usa la página Notificaciones.

## Formato guardado

Versión 4: cada widget guarda `x`, `y`, `w` y `h` en casillas de la rejilla de 12 columnas, en orden de lectura. Al leer (`readLayout`) se convierten solos los diseños anteriores, que eran de 4 columnas: cada celda de entonces son 3×3 casillas y, al pasar, todo sube para no dejar huecos.

- Versión 3: `w` y `h` de 1 a 4 y, si se fijó, `x` e `y`.
- Versión 2: tamaños fijos con nombre.
- Versión 1: 12 columnas con alto libre.

Si una pestaña abierta antes del cambio manda un diseño viejo, `PUT /api/dashboard/layout` también lo convierte.

## Gráficos

Los gráficos son SVG propios en `src/presentation/dashboard/custom/charts.tsx`, sin librerías. Hay 10 tipos:

- Cifra
- Cifra con tendencia
- Anillo (para porcentajes)
- Líneas
- Área
- Columnas
- Barras
- Dona
- Tabla
- Lista

Los colores de categorías siguen un orden fijo, con el turquesa primero. La paleta se validó para daltonismo sobre blanco.

## Métricas

Hay 58 métricas en `src/lib/dashboard/catalog.ts`, cada una con su cálculo en `src/server/dashboard/DashboardMetrics.ts`. Por módulo:

- **Agenda y citas:** citas, atenciones, asistencia, inasistencias, cancelaciones, confirmación, reservas online, estado, origen, por profesional, horas por box, días y horas punta, llegadas a sala, atraso de llegada y agenda de hoy.
- **Pacientes:** nuevos, activos, atendidos, % que vuelven, por género, por edad y cuentas del portal.
- **Finanzas y caja:**
  - ingresos cobrados, cobros pendientes y ticket promedio;
  - ingresos por tratamiento y por profesional, y estado de pago;
  - ingresos, egresos y saldo de caja;
  - honorarios y boletas de honorarios por estado.
- **Tratamientos:** prestaciones, más realizados, por código Fonasa, planes nuevos, planes por estado y planes activos.
- **Atención clínica:** citas clínicas, registros clínicos, mediciones (FHIR), exámenes e imágenes, y exámenes por estado.
- **CRM:**
  - leads nuevos, conversión y leads por canal;
  - pipeline por etapa, temperatura IA y valor del pipeline;
  - seguimientos vencidos, mensajes, y mensajes recibidos y enviados.
- **Equipo:** profesionales activos, horas por profesional, alertas internas por tipo y vacaciones por aprobar.

### Próximamente

El selector también muestra 30 funciones del mapa de Miro que todavía no guardan datos, cada una con el plan donde se desbloquea. Por ejemplo:

- NPS;
- boletas del SII;
- pagos en línea;
- inventario;
- lista de espera;
- SLA de respuesta;
- telemedicina;
- Contralor IA.

La lista está en `UPCOMING`. Cuando una de esas funciones tenga tabla, se pasa a `METRICS` y se le agrega su `case` en `DashboardMetrics.compute`.

## Cómo se calcula

- `GET /api/dashboard/widgets?period=month&offset=0&metrics=a,b,c` devuelve los datos.
  - Cada fuente (citas, pagos, caja, leads…) se consulta una sola vez por pedido y por periodo.
  - Si una métrica falla, las demás igual se muestran.
- Los periodos (`src/lib/dashboard/period.ts`) usan la hora de Chile. La semana parte el lunes.
- Los tramos de los gráficos cambian según el periodo:
  - semana y mes: días;
  - trimestre: semanas;
  - semestre y año: meses.
- `GET`, `PUT` y `DELETE /api/dashboard/layout` leen, guardan y borran el diseño. Se valida con zod. Un diseño guardado con una métrica que ya no existe se limpia en vez de fallar.

## Base de datos

La migración `20261102120000_dashboard_layout` agrega `ClinicMembership.dashboardLayout` (JSONB). Hay que aplicarla antes de desplegar:

```bash
npx prisma migrate deploy
```

El paso a la versión 4 no necesita migración: los diseños se convierten al leerlos.

## Pruebas

- `npm run test:dashboard:period`: periodos (cruce de año, trimestres con semana corta, límites), catálogo y diseño por defecto (válido, con mínimos y sin widgets que se pisen), conversión de las versiones 1 a 3 y el algoritmo de la rejilla (`compacta`, `previa`, `placeAll`, `narrowLayout`).
- Se probó en la base local (PGlite de `dev-local`) con el navegador de la app, a 1280 px y 768 px:
  - un diseño guardado en la versión 3 se convierte y se ve en 12 columnas;
  - mover por la cabecera, con rejilla, encaje, vecinos que se apartan y guardado en la base;
  - soltar fuera y volver rebotando;
  - cambiar el tamaño con el tirador, empujando a los vecinos y con el contenido recompuesto;
  - traer un widget desde la galería (nace en su hueco) y soltarlo fuera (vuelve a la galería);
  - quitar con la ×, mover con las flechas y restablecer;
  - en 768 px los widgets fluyen sin asa ni tirador y sin scroll horizontal.

## Pendiente

- **Panel compartido.** Hoy el diseño es personal. Si se quiere uno común para la clínica, haría falta un diseño por sede que los admins puedan copiar.
