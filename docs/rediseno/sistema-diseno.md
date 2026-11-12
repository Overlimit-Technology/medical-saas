# Sistema de diseño Zensya

Cómo usar los tokens y los componentes. La vitrina está en **`/dev/design-system`**: muestra todo funcionando, en claro y oscuro (botón arriba a la derecha) y en celular.

```ts
import { Button, Field, Input, Select, KpiCard, EmptyState } from "@/presentation/ui";
```

## Reglas

1. **Nunca un color escrito a mano** (`#19b3bc`, `bg-slate-100`, `text-gray-500`). Siempre un token: `bg-surface`, `text-ink-2`, `border-line`, `bg-accent`. Así el modo oscuro funciona solo.
2. **Turquesa como texto: `text-accent-strong`**, nunca `text-accent` (no alcanza contraste AA sobre blanco).
3. **Una acción principal por pantalla** (`<Button>` sin variante = primario).
4. **Vacío, cargando y error siempre distintos.** Un error nunca se muestra como "no hay datos". Usa `AsyncContent` o `Table status`.
5. **Toda etiqueta visible** (`<Field label>`), y todo botón de solo ícono con `label`.
6. **Áreas táctiles de 44 px**: botones `md`, filas de lista de 60 px, `CompleteToggle` de 44 px.
7. **Deshacer antes que "¿estás seguro?"** cuando se pueda: `toast({ message, action: { label: "Deshacer", onClick } })`. Para lo que no se puede deshacer, `confirm({ tone: "danger" })`.
8. **Movimiento**: 150 a 300 ms y nunca bloquea. Lo llamativo (`SuccessCheck`, `CountUp`) solo al terminar algo: completar una tarea, cerrar la caja, confirmar una cita, primera carga del Inicio. Con "reducir movimiento" todo se desactiva (regla global en `globals.css`).
9. **No uses `<select>`, `alert`, `confirm` ni `prompt` nativos.**

## Tokens

Definidos en `src/app/globals.css` (`:root` claro y `:root[data-theme="dark"]`) y expuestos en `tailwind.config.ts`.

### Color

Contraste comprobado (WCAG AA, mínimo 4,5:1 para texto): todos los pares de texto de la tabla lo cumplen en claro y en oscuro; el más justo es `ink-3` sobre `canvas` (5,0:1).

| Token Tailwind | Claro | Oscuro | Para qué |
|---|---|---|---|
| `bg-canvas` | `#f4f7f9` | `rgb(2,6,23)` | Fondo de la app |
| `bg-surface` | `#ffffff` | `#0d1626` | Tarjetas, paneles, campos |
| `bg-surface-2` | `#eef4f7` | `#152131` | Zonas hundidas, hover, cabecera de tabla |
| `border-line` | `#dce3e8` | `#344256` | Bordes y separadores |
| `text-ink` | `#0d1b2a` (17,4:1) | `#ffffff` | Texto principal |
| `text-ink-2` | `#4a5c6d` (6,9:1) | `#c4cedb` | Texto secundario |
| `text-ink-3` | `#5d6b79` (5,0:1 sobre el fondo) | `#96a5b9` | Ayuda, placeholders |
| `bg-accent` | `#50c9d5` | igual | Botón principal, barras, rellenos |
| `text-accent-strong` | `#1e737b` (5,5:1) | `#84d9e1` | Turquesa para texto, enlaces, foco |
| `bg-accent-soft` | `#e0f5f7` | `#0f343e` | Fondo suave del acento (ítem activo) |
| `text-on-accent` | `#080b04` | `rgb(2,6,23)` | Texto encima de `bg-accent` |
| `success` / `success-soft` | `#047857` | `#34d399` | Hecho, confirmado, cobrado |
| `warning` / `warning-soft` | `#a14806` | `#fbbf24` | Por confirmar, pendiente |
| `danger` / `danger-soft` | `#be123c` | `#fb7185` | Error, vencido, eliminar |

Todos aceptan opacidad: `bg-accent/20`.

### Tipografía

- `font-display` (Syne, 600-800): títulos `h1-h3` (ya aplicado globalmente), cifras grandes.
- `font-sans` (Lexend): todo lo demás. Texto base 15 px; secundario 14 px.
- Cifras alineadas: `tabular-nums`.
- Geist se mantiene cargada solo para las pantallas antiguas que la nombran directo; se quita cuando se rediseñen.

### Radios, sombras y movimiento

| Token | Valor | Uso |
|---|---|---|
| `rounded-md` / `rounded-xl` / `rounded-2xl` / `rounded-full` | 12 / 20 / 24 px / píldora | Campos / mosaicos / tarjetas / botones y chips |
| `shadow-card` | sombra suave | Tarjetas |
| `shadow-pop` | sombra elevada | Diálogos, paneles, menús, avisos |
| `shadow-ring` | anillo turquesa | Paso actual, foco especial |
| `duration-fast` / `duration-base` / `duration-slow` | 150 / 200 / 300 ms | Hover / cambios / entradas |
| `ease-out` | `cubic-bezier(.22,1,.36,1)` | Entradas, paneles |
| `ease-spring` | `cubic-bezier(.34,1.56,.64,1)` | Rebote al marcar o confirmar |
| `ease-brand` | `cubic-bezier(.27,0,.51,1)` | Hovers (de zensya.cl) |
| `animate-rise` · `animate-pop` · `animate-fade` · `animate-slide-in` | | Entrada de contenido · aparición con rebote · fundido · panel |
| `.zs-stagger` | hijos con `--i` | Listas que entran escalonadas |
| `.zs-glass` | blur 20 px | Tarjeta glass |
| `.zs-skeleton` | brillo | Bloques de carga |

## Componentes

Todos en `src/presentation/ui/`.

| Componente | Para qué | Ejemplo |
|---|---|---|
| `Button` | Acciones. Variantes `primary` (por defecto), `secondary`, `soft`, `ghost`, `danger`; tamaños `sm`, `md`, `lg`; `icon`, `iconRight`, `loading`, `fullWidth` | `<Button icon={CalendarPlus}>Agendar cita</Button>` |
| `IconButton` | Botón de solo ícono; `label` obligatorio | `<IconButton icon={X} label="Cerrar" />` |
| `Field` | Envuelve un control con etiqueta, ayuda y error, enlazados para lectores de pantalla | `<Field label="RUT" hint="Con o sin puntos" error={err}><Input /></Field>` |
| `Input`, `Textarea` | Campos de 44 px; `icon` a la izquierda, `trailing` a la derecha | `<Input icon={Search} />` |
| `Select` | El de siempre (`@/presentation/common/Select`), reestilizado con tokens | `<Select value options onChange />` |
| `Chip` | Filtro con contador; `selected` | `<Chip label="Por confirmar" count={5} selected />` |
| `ActionChip` | Chip del Inicio que lleva a resolver algo. No lo muestres si el número es 0 | `<ActionChip tone="warning" label="5 citas sin confirmar" href="/agenda?f=porconfirmar" />` |
| `Badge` | Estado con texto (y punto opcional) | `<Badge tone="success" dot>Confirmada</Badge>` |
| `CountBadge` | Contador de la barra lateral (oculto si es 0) | `<CountBadge value={3} />` |
| `Card`, `CardHeader` | Tarjeta; `glass` para la translúcida | `<Card><CardHeader title="Caja del día" /></Card>` |
| `KpiCard` | Indicador con comparación; `value={null}` muestra "Sin datos aún" | `<KpiCard label="Ingresos" value={385000} previous={342000} format={formatCLP} />` |
| `ProgressBar` | "Atendidos hoy 7 / 45" | `<ProgressBar label="Atendidos hoy" value={7} max={45} />` |
| `EmptyState` | Vacío: qué pasa, qué hacer y el botón que lo resuelve | `<EmptyState title="No hay citas hoy" action={<Button>Agendar</Button>} />` |
| `ErrorState` | Error con "Reintentar" y texto que tranquiliza | `<ErrorState onRetry={reload} />` |
| `Skeleton`, `SkeletonRows` | Carga con la forma del contenido | `<SkeletonRows rows={5} />` |
| `AsyncContent` | Elige entre cargando, error, vacío o contenido | `<AsyncContent status={s} empty={<EmptyState …/>}>…</AsyncContent>` |
| `Table` | Tabla con cabecera fija, filas clicables, `hideOnMobile` por columna y los 3 estados | ver vitrina |
| `List`, `ListRow`, `Avatar` | Listas de 60 px con entrada escalonada | `<List><ListRow title="Ana Pérez" meta="10:30 · Box 2" /></List>` |
| `SidePanel` | Detalle o acción sin salir de la pantalla (cita, cobrar). Escape y clic fuera lo cierran | `<SidePanel open title="Cita de Ana" footer={…}>…</SidePanel>` |
| `Stepper` | Flujos en pasos con un solo "Siguiente" fuera | `<Stepper steps={…} current={1} onStepClick={…} />` |
| `CommandPalette`, `SearchTrigger` | Buscador `Ctrl/⌘ + K`. Recibe los resultados ya filtrados por permisos y sede | ver vitrina |
| `NavItem`, `NavGroup`, `SidebarWidget` | Piezas de la barra lateral | ver vitrina |
| `MobileTabBar` | Barra inferior del celular (4 + "Más"), visible bajo 768 px | ver vitrina |
| `ThemeToggle` | Claro u oscuro; guarda la elección en el navegador | `<ThemeToggle />` |
| `CountUp`, `formatCLP` | Cifra que rueda; formato `$385.000` | `<CountUp value={total} format={formatCLP} />` |
| `SuccessCheck` | ✓ que se dibuja con anillo: cerrar caja, confirmar cita | `<SuccessCheck play={closed} />` |
| `CompleteToggle` | Casilla redonda de completar (tareas, pasos) | `<CompleteToggle checked onChange label="Marcar como hecha" />` |

### Diálogos (sin cambios en cómo se usan)

`useConfirm`, `useAlert`, `usePrompt` y `useToast` siguen igual (ver `docs/UI-DIALOGOS.md`); solo cambió su aspecto. Novedad, opcional: el aviso acepta un botón.

```ts
const toast = useToast();
toast({ message: "Cita cancelada", tone: "success", action: { label: "Deshacer", onClick: restaurar } });
```

Con `action`, el aviso dura 8 s en vez de 4,5 s.

## Modo oscuro

Se activa con `<html data-theme="dark">` (lo pone `ThemeToggle`). **Por ahora la app sigue en claro**: las pantallas antiguas tienen colores escritos a mano y se verían mal en oscuro. El interruptor se agrega al menú de la persona cuando las pantallas estén rediseñadas (sesiones 3 a 9).

## Qué cambió en las pantallas actuales

Solo lo global: fuente Lexend (Syne en títulos), idioma `es`, fondo `canvas`, barras de desplazamiento, foco visible con contorno turquesa, la regla de "reducir movimiento", y el aspecto de diálogos, avisos y `Select`. El resto de cada pantalla se rediseña en las sesiones 3 a 9.

## Estructura de la app (sesión 3)

| Pieza | Archivo | Qué hace |
|---|---|---|
| Navegación | `src/lib/navigation.ts` | Módulos, quién los ve, contador de cada uno, accesos del celular e inicio de cada rol |
| Armazón | `src/presentation/shell/AppShell.tsx` | Barra lateral (se achica a íconos y lo recuerda), barra inferior + "Más" en el celular y buscador |
| Datos del armazón | `src/presentation/shell/useShell.ts` | Perfil, sedes, menú visible y contadores (cada minuto y al volver a la pestaña). Llama `refreshShell()` después de cobrar o cambiar algo que mueva un contador |
| Fechas | `src/presentation/shell/format.ts` | Hora y fecha siempre en hora de Chile, y el saludo según la hora |
| Cobrar | `src/presentation/caja/ChargePanel.tsx` | `<ChargePanel appointmentId={id} onClose onCharged />` desde cualquier pantalla |

