# Referencias de diseño (sesión 2)

Revisado el 2026-11-11 abriendo los sitios con un navegador real (no de memoria). Las capturas no se suben al repo.

## 1. Identidad: zensya.cl (repo `zensya-landing-page`)

Fuentes: `src/index.css`, `src/framer/fx.css`, `src/framer/LEEME.md`.

| Elemento | Landing | Cómo queda en la app |
|---|---|---|
| Acento | `#50c9d5` (98 usos) | `accent`. Solo para fondos y rellenos: como texto sobre blanco no alcanza contraste AA |
| Acento para texto | `--accent-text: #1e737b` (claro) y `#84d9e1` (oscuro) | `accent-strong` |
| Texto sobre turquesa | `#080b04` / `rgb(2,6,23)` | `on-accent` |
| Fondo | `#ffffff` como base; `#f4f7f9` en zonas | `surface` blanco y `canvas` `#f4f7f9` |
| Texto | `#0d1b2a` (navy) · secundario `#4a5c6d` | `ink` · `ink-2` |
| Bordes | `#dce3e8` | `line` |
| Oscuro | fondo `rgb(2,6,23)`, superficies `#152131`/`#182536`, bordes `#344256`, texto secundario `#c4cedb` | Tokens de `[data-theme="dark"]` |
| Tipografía | Syne (títulos, 158 usos) + Lexend (texto, 449 usos). Ojo: `index.css` también importa Sora + Inter, pero las páginas reales usan Syne y Lexend | Syne en `h1-h3` y `font-display`; Lexend en todo lo demás |
| Botones | Píldora (`border-radius: 40px`), 56 px de alto en la web, turquesa con texto oscuro | Píldora, 44 px (más denso para una app de trabajo) |
| Tarjetas glass | `backdrop-filter: blur(20px)`, borde de 1 px, radio 24 px | Clase `.zs-glass` y `<Card glass>` |
| Chips | Altura 40 px, radio 40 px, borde `--fx-line` | `<Chip>`, 36 px |
| Movimiento | Curva de marca `cubic-bezier(0.27, 0, 0.51, 1)` a 200 ms en hovers; "roll" con resorte de 1,4 s en la portada | `ease-brand` para hovers. El roll de 1,4 s no se usa: es para una web de marketing, en una app de trabajo cansa |
| Tema | `html[data-theme="dark"]`, sin seguir la preferencia del sistema | Igual: `data-theme` en `<html>` |

## 2. Animaciones de `docs/rediseno/animaciones/` (Moxen)

Son 38 demos. Las que sirven y para qué:

| Demo | Qué hace | Dónde se usa en Zensya | Qué se tomó |
|---|---|---|---|
| **despegue** | Pasos que se abren de a uno; cada confirmación dibuja el ✓ y llena la barra con resorte | `Stepper` (liquidaciones), completar tarea | ✓ que se dibuja (`stroke-dashoffset`, 300 ms), barra con resorte |
| **casilla** | Bandeja con filas que se despiden mientras las demás suben con resorte | Lista de tareas, citas del día | Entrada escalonada de filas (`.zs-stagger`, 40 ms entre filas) |
| **tesoreria** | Saldo que rueda como odómetro; tarjetas con sparkline | Caja, KPIs | `CountUp` (cifra que rueda, 700 ms, curva cúbica) |
| **traslado** | Arrastrar una cita; si choca, vuelve con un aviso y propone 3 huecos libres | Agenda (sesión 5) | Idea completa para la agenda; curva `cubic-bezier(.22,1,.36,1)` = `ease-out` |
| **repliegue** | Barra lateral que pasa a riel de íconos con resorte; la insignia baja a un punto | Barra lateral (sesión 3) | Contador que pasa a punto rojo al plegar (`NavItem collapsed`) |
| **ausencia** | Calendario de vacaciones con cobertura por área | Vacaciones (sesión 9) | Idea para aprobar vacaciones sin dejar un área vacía |
| **horma** | Eliges rol y se arma la vista previa del espacio | Creador de perfiles (sesión 8) | Vista previa en vivo de "así verá Zensya esta persona" |
| **permisos** | Matriz roles × permisos con interruptores | Perfiles y permisos (sesión 8) | Interruptores con resorte; marca de cambios sin guardar |
| **amanuense** | Dictado en vivo: provisional en gris, definitivo en tinta | Dictado por voz (sesión 6) | Patrón de texto provisional y definitivo |
| **parangon** | Rango de fechas con comparación contra el período anterior | Reportes (sesión 6) | Banda fantasma del período anterior |
| **sintonia** | El tema se revela en un círculo desde la miniatura | Cambio a modo oscuro | Queda como idea; por ahora el cambio es instantáneo |
| **obrador** | Bandeja de procesos con progreso que se pliega en una píldora | Exportaciones (sesión 6) | Idea |

Curvas usadas (las tres aparecen en las demos de Moxen):

- `ease-out` `cubic-bezier(0.22, 1, 0.36, 1)`: entradas, paneles.
- `ease-spring` `cubic-bezier(0.34, 1.56, 0.64, 1)`: rebote corto al marcar o confirmar.
- `ease-brand` `cubic-bezier(0.27, 0, 0.51, 1)`: hovers (de la landing).

Todas las demos respetan `prefers-reduced-motion`, y el sistema también.

## 3. Plantillas SaaS

Las tres abrieron sin problema.

### Pacely: agenda en carriles (`/pacely/#/schedule/day`)

- **Barra lateral**: grupos "CLINIC" y "PRACTICE", contadores en píldora roja (Schedule 35, Billing 4, Messages 3), submenú plegable, y abajo un **widget fijo "Seen today 7 / 45 · 3 in the clinic now · 35 still to come"** con barra de progreso.
- **Barra superior**: buscador "Search patients, visits, claims… ⌘K", **"Next · 10:15 am · Tomás / Bilal Saleh"** (próximo paciente siempre visible), modo oscuro, campana y botón "New".
- **Agenda del día**: una fila por profesional con su box y su barra de ocupación; citas como bloques con estado (✓ atendido, ● en box, ○ por llegar, ✕ no vino, tachado = cancelada); **línea roja de la hora actual** con la hora en una píldora; filtros Mañana / Tarde / Todo el día; "Drag to move · arrow keys nudge a focused visit by 15 min".
- **Fila de días** con número de citas y barra de ocupación por día; vista "Lanes / List".
- **Panel derecho**: "Today so far" (7 atendidos, 3 en box, 1 no vino), **quién está en box ahora** con hasta qué hora, y **"Open gaps"**: huecos libres con botón "+" para meter a alguien de lista de espera.
- **Leyenda de colores** por tipo de atención.

### Wynlo: tareas (`/wynlo/#/tasks`)

- Título y subtítulo que dice para qué sirve: "Calls, emails, meetings and follow-ups — what needs doing, and when."
- Resumen en una línea: **"3 tasks due today · 1 overdue · 2 done today"**, y a la derecha el selector **"Mine / Everyone"**.
- **Chips por tipo con contador**: All 5 · Calls 1 · Emails 1 · Meetings 2 · Follow-ups 1.
- Grupos **Overdue (en rojo) · Today · This week · Done (plegado)**, cada uno con su contador.
- Cada tarea: círculo para completar, ícono del tipo, título, **chips del cliente y del negocio vinculados**, y la hora a la derecha (en rojo si está vencida).
- Barra lateral con **widget de meta del mes** ("$76,096 of $92,000 · 83% there · 4 days left").

### Merrin: inicio con chips (`/merrin/`)

- **"Good morning, Elena"** grande, y debajo una fila de **chips accionables**: "5 orders to pack before the 2 pm pickup", "4 replies waiting", "2 invoices overdue", "Brightwell Legal proposal closes Nov 3".
- **4 KPIs con comparación**: valor grande y "↑ 3.2% vs Sep 1–28" en verde o rojo; el primero destacado con borde.
- Gráfico por canal con **línea de ritmo para llegar a la meta**; panel "Where it sells" con barras y variación.
- **"Warehouse today"** con 4 mosaicos (To pack 5 · Packed 3 · On the road 7 · Delivered 5) y un botón de acción masiva ("Pack all").
- Barra superior con el **próximo compromiso** ("11:00 AM Brightwell — gift box sign-off").

### Patrones comunes adoptados

| Patrón | Dónde quedó |
|---|---|
| Buscador `⌘K` siempre visible con el atajo escrito | `SearchTrigger` + `CommandPalette` |
| Contadores en la barra lateral solo de lo que espera acción | `NavItem count` + `CountBadge` (no se muestra con 0) |
| Widget de progreso fijo abajo en la barra lateral | `SidebarWidget` |
| "Buenos días, [nombre]" + chips accionables | `ActionChip` (Inicio, sesión 3) |
| KPIs con comparación contra el período anterior, uno destacado | `KpiCard previous / highlight / lowerIsBetter` |
| Próximo paciente visible arriba | Queda para la barra superior (sesión 3) |
| Agenda en carriles con hora actual, "en box ahora" y huecos libres | Sesión 5 (ver Pacely) |
| Tareas agrupadas Vencidas / Hoy / Esta semana / Hechas, chips por tipo, "Mías / Del equipo" | `Chip` + `CompleteToggle` (sesión 7) |
| Estados de cita con ícono además de color | `Badge` con texto y punto (nunca solo color) |

### Lo que no se copia

- Los tres usan Urbanist y fondos beige; Zensya mantiene su identidad (Syne + Lexend, blanco y turquesa).
- Los colores por tipo de atención de Pacely son 6; en Zensya el color va por **estado** (confirmada, por confirmar, en box, no vino), que es lo que la secretaria necesita leer de un vistazo.
