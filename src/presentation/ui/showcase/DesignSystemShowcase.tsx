"use client";

import { useMemo, useState } from "react";
import {
  CalendarDays,
  CalendarPlus,
  CheckSquare,
  ClipboardList,
  CreditCard,
  Home,
  MessageCircle,
  Mic,
  Plus,
  Search,
  Settings,
  UserRound,
  Users,
  Wallet,
} from "lucide-react";
import {
  ActionChip,
  AsyncContent,
  Avatar,
  Badge,
  Button,
  Card,
  CardHeader,
  Chip,
  CommandPalette,
  CompleteToggle,
  CountUp,
  EmptyState,
  ErrorState,
  Field,
  IconButton,
  Input,
  KpiCard,
  List,
  ListRow,
  MobileTabBar,
  NavGroup,
  NavItem,
  ProgressBar,
  SearchTrigger,
  Select,
  SidePanel,
  SidebarWidget,
  Skeleton,
  SkeletonRows,
  Stepper,
  SuccessCheck,
  Table,
  Textarea,
  ThemeToggle,
  formatCLP,
  useConfirm,
  useToast,
  type AsyncStatus,
  type CommandItem,
} from "@/presentation/ui";

type Row = { id: string; hora: string; paciente: string; profesional: string; estado: "Confirmada" | "Por confirmar" | "Llegó"; monto: number };
const ROWS: Row[] = [
  { id: "1", hora: "09:00", paciente: "Javiera Soto", profesional: "Klga. Paula Díaz", estado: "Llegó", monto: 25000 },
  { id: "2", hora: "09:45", paciente: "Rodrigo Muñoz", profesional: "Dr. Tomás Fuentes", estado: "Confirmada", monto: 35000 },
  { id: "3", hora: "10:30", paciente: "Ana Pérez", profesional: "Klga. Paula Díaz", estado: "Por confirmar", monto: 25000 },
];
const TONE = { Confirmada: "success", "Por confirmar": "warning", Llegó: "accent" } as const;

function Section({ id, title, description, children }: { id: string; title: string; description: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-6">
      <h2 className="font-display text-2xl font-bold text-ink">{title}</h2>
      <p className="mt-1 max-w-2xl text-sm text-ink-2">{description}</p>
      <div className="mt-5">{children}</div>
    </section>
  );
}

const SWATCHES = [
  ["canvas", "Fondo de la app"],
  ["surface", "Tarjetas"],
  ["surface-2", "Zonas hundidas"],
  ["line", "Bordes"],
  ["ink", "Texto"],
  ["ink-2", "Texto secundario"],
  ["ink-3", "Ayuda"],
  ["accent", "Turquesa marca"],
  ["accent-strong", "Turquesa texto"],
  ["accent-soft", "Turquesa suave"],
  ["success", "Éxito"],
  ["warning", "Atención"],
  ["danger", "Peligro"],
] as const;

export default function DesignSystemShowcase() {
  const confirm = useConfirm();
  const toast = useToast();
  const [chip, setChip] = useState("todas");
  const [select, setSelect] = useState("");
  const [rut, setRut] = useState("");
  const [panel, setPanel] = useState(false);
  const [step, setStep] = useState(1);
  const [done, setDone] = useState<Record<string, boolean>>({});
  const [cash, setCash] = useState(385000);
  const [closed, setClosed] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [status, setStatus] = useState<AsyncStatus>("ready");
  const [cmdk, setCmdk] = useState(false);

  const commands: CommandItem[] = useMemo(
    () => [
      { id: "p1", group: "Pacientes", label: "Ana Pérez", hint: "12.345.678-5", keywords: "123456785", icon: UserRound, onSelect: () => toast("Abrirías la ficha de Ana Pérez") },
      { id: "p2", group: "Pacientes", label: "Rodrigo Muñoz", hint: "9.876.543-2", keywords: "98765432", icon: UserRound, onSelect: () => toast("Abrirías la ficha de Rodrigo Muñoz") },
      { id: "s1", group: "Pantallas", label: "Agenda", icon: CalendarDays, onSelect: () => toast("Irías a la Agenda") },
      { id: "s2", group: "Pantallas", label: "Caja", icon: Wallet, onSelect: () => toast("Irías a la Caja") },
      { id: "a1", group: "Acciones", label: "Agendar una cita", icon: CalendarPlus, onSelect: () => toast("Abrirías el formulario de cita") },
      { id: "a2", group: "Acciones", label: "Cobrar", icon: CreditCard, onSelect: () => toast("Abrirías el cobro") },
    ],
    [toast],
  );

  const completeTask = (key: string, label: string) => (next: boolean) => {
    setDone((d) => ({ ...d, [key]: next }));
    if (next) toast({ message: `Hecho: ${label}`, tone: "success", action: { label: "Deshacer", onClick: () => setDone((d) => ({ ...d, [key]: false })) } });
  };

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="zs-glass sticky top-0 z-[700] flex items-center gap-3 px-4 py-3 sm:px-8">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent font-display text-lg font-extrabold text-on-accent">z</span>
        <div className="min-w-0 flex-1">
          <p className="font-display text-lg font-bold leading-5">Sistema de diseño</p>
          <p className="text-xs text-ink-3">Zensya · vitrina interna con datos de ejemplo</p>
        </div>
        <div className="hidden w-64 sm:block"><SearchTrigger onClick={() => setCmdk(true)} /></div>
        <ThemeToggle />
      </header>

      <main className="mx-auto flex max-w-6xl flex-col gap-14 px-4 pb-32 pt-8 sm:px-8">
        <Section id="tokens" title="Colores" description="Siempre por token (bg-surface, text-ink, bg-accent…), nunca un color escrito a mano. Cambian solos en modo oscuro.">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
            {SWATCHES.map(([name, label]) => (
              <div key={name} className="overflow-hidden rounded-xl border border-line bg-surface">
                <div className="h-14" style={{ background: `rgb(var(--zs-${name}))` }} />
                <div className="px-2.5 py-2">
                  <p className="text-xs font-semibold">{name}</p>
                  <p className="text-2xs text-ink-3">{label}</p>
                </div>
              </div>
            ))}
          </div>
          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            <Card>
              <p className="font-display text-4xl font-extrabold">Syne · títulos</p>
              <p className="mt-2 text-base">Lexend · todo lo demás. Texto de 15 px para leer cómodo en la recepción.</p>
              <p className="mt-1 text-sm text-ink-2">Secundario 14 px · <span className="text-ink-3">ayuda 14 px</span> · <span className="tabular-nums">$1.234.567</span></p>
            </Card>
            <div className="relative overflow-hidden rounded-2xl bg-[radial-gradient(circle_at_20%_20%,rgb(var(--rd-accent)/0.55),transparent_60%),radial-gradient(circle_at_80%_80%,rgb(var(--rd-accent-strong)/0.45),transparent_55%)] p-5">
              <Card glass>
                <p className="font-display text-lg font-bold">Tarjeta glass</p>
                <p className="text-sm text-ink-2">La de zensya.cl: úsala sobre fondos con color (Inicio, portal del paciente).</p>
              </Card>
            </div>
          </div>
        </Section>

        <Section id="botones" title="Botones" description="Píldora, 44 px de alto. Una sola acción principal por pantalla. Las peligrosas en rojo y con deshacer cuando se pueda.">
          <div className="flex flex-wrap items-center gap-3">
            <Button icon={CalendarPlus}>Agendar cita</Button>
            <Button variant="secondary">Ver ficha</Button>
            <Button variant="soft" icon={CreditCard}>Cobrar</Button>
            <Button variant="ghost">Cancelar</Button>
            <Button variant="danger" onClick={async () => { if (await confirm({ title: "¿Eliminar este box?", message: "Las citas que ya tiene no se borran.", tone: "danger", confirmLabel: "Eliminar box" })) toast({ message: "Box eliminado", tone: "success", action: { label: "Deshacer", onClick: () => toast("Box restaurado") } }); }}>
              Eliminar
            </Button>
            <Button loading>Guardando</Button>
            <Button size="sm" variant="secondary">Pequeño</Button>
            <IconButton icon={Settings} label="Configuración" variant="secondary" />
          </div>
        </Section>

        <Section id="formularios" title="Formularios" description="Etiqueta siempre visible, ayuda que quita dudas y error que dice cómo arreglarlo.">
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="RUT del paciente" hint="Con o sin puntos. Si ya existe, lo completamos por ti." error={rut && !/^[0-9.]+-?[0-9kK]$/.test(rut) ? "Revisa el RUT: termina en un número o K, por ejemplo 12.345.678-5." : null} required>
              <Input icon={Search} value={rut} onChange={(e) => setRut(e.target.value)} placeholder="12.345.678-5" inputMode="text" />
            </Field>
            <Field label="Profesional" hint="Solo aparecen quienes atienden en esta sede.">
              <Select value={select} onChange={setSelect} placeholder="Elige un profesional" options={[{ value: "1", label: "Klga. Paula Díaz", hint: "Kinesiología" }, { value: "2", label: "Dr. Tomás Fuentes", hint: "Odontología" }]} />
            </Field>
            <Field label="Monto" hint="Se suma a la caja del día.">
              <Input inputMode="numeric" defaultValue="25.000" trailing={<span className="pr-2 text-sm text-ink-3">CLP</span>} />
            </Field>
            <Field label="Nota" optional>
              <Textarea placeholder="Ej: paga el saldo el viernes" />
            </Field>
          </div>
        </Section>

        <Section id="chips" title="Chips y estados" description="Filtros con contador, chips accionables del Inicio y etiquetas de estado (siempre con texto, nunca solo color).">
          <div className="flex flex-wrap gap-2">
            {[["todas", "Todas", 24], ["confirmar", "Por confirmar", 5], ["llego", "Llegó", 3], ["canceladas", "Canceladas", 0]].map(([k, l, n]) => (
              <Chip key={k as string} label={l as string} count={n as number} selected={chip === k} onClick={() => setChip(k as string)} />
            ))}
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <ActionChip tone="warning" icon={CalendarDays} label="5 citas sin confirmar" />
            <ActionChip tone="accent" icon={Wallet} label="3 por cobrar" />
            <ActionChip icon={MessageCircle} label="4 mensajes sin responder" />
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Badge tone="success" dot>Confirmada</Badge>
            <Badge tone="warning" dot>Por confirmar</Badge>
            <Badge tone="accent" dot>En box</Badge>
            <Badge tone="danger" dot>No vino</Badge>
            <Badge>Borrador</Badge>
          </div>
        </Section>

        <Section id="kpi" title="Indicadores" description="Con comparación contra el período anterior. Si no hay dato, lo dice: nunca un número inventado.">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard highlight label="Ingresos de hoy" value={cash} previous={342000} comparisonLabel="vs miércoles pasado" format={formatCLP} icon={Wallet} />
            <KpiCard label="Atendidos" value={18} previous={21} comparisonLabel="vs semana pasada" icon={Users} />
            <KpiCard label="Inasistencias" value={2} previous={4} lowerIsBetter comparisonLabel="vs semana pasada" icon={CalendarDays} />
            <KpiCard label="Ocupación de boxes" value={null} />
          </div>
          <Card className="mt-4 max-w-md">
            <ProgressBar label="Atendidos hoy" value={7} max={45} detail="3 en box ahora · 35 por llegar" />
          </Card>
        </Section>

        <Section id="momentos" title="Momentos clave" description="Las animaciones más llamativas, solo donde se termina algo. Duran menos de 700 ms y nunca bloquean.">
          <div className="grid gap-4 md:grid-cols-3">
            <Card>
              <CardHeader title="Completar una tarea" description="Casilla que se llena con resorte, ✓ que se dibuja y aviso con Deshacer." />
              <List className="shadow-none">
                {["Llamar a Ana Pérez", "Enviar presupuesto a R. Muñoz"].map((t, i) => (
                  <ListRow key={t} index={i} leading={<CompleteToggle checked={!!done[t]} onChange={completeTask(t, t)} label={`Marcar como hecha: ${t}`} />} title={<span className={done[t] ? "text-ink-3 line-through" : ""}>{t}</span>} meta="Hoy" />
                ))}
              </List>
            </Card>
            <Card className="flex flex-col items-center text-center">
              <CardHeader title="Cerrar la caja" description="El total rueda y aparece el ✓." />
              <SuccessCheck play={closed} />
              <p className="mt-3 font-display text-3xl font-bold"><CountUp value={cash} format={formatCLP} /></p>
              <div className="mt-4 flex gap-2">
                <Button variant="secondary" size="sm" onClick={() => setCash((c) => c + 25000)}>+ Cobro</Button>
                <Button size="sm" onClick={() => { setClosed(true); toast({ message: "Caja cerrada. Quedó guardada con su total.", tone: "success" }); }}>Cerrar caja</Button>
              </div>
            </Card>
            <Card className="flex flex-col items-center text-center">
              <CardHeader title="Confirmar una cita" description="Mismo ✓, en el botón de la cita." />
              <SuccessCheck play={confirmed} size={48} />
              <p className="mt-3 text-sm text-ink-2">Ana Pérez · 10:30 · Box 2</p>
              <Button className="mt-4" size="sm" variant={confirmed ? "soft" : "primary"} onClick={() => setConfirmed((v) => !v)}>
                {confirmed ? "Confirmada" : "Confirmar"}
              </Button>
            </Card>
          </div>
        </Section>

        <Section id="listas" title="Tabla, lista y estados" description="Cada lista tiene tres estados distintos. Un error nunca se ve como “no hay datos”.">
          <div className="mb-3 flex flex-wrap gap-2">
            {(["ready", "loading", "empty", "error"] as AsyncStatus[]).map((s) => (
              <Chip key={s} label={{ ready: "Con datos", loading: "Cargando", empty: "Vacío", error: "Error" }[s]} selected={status === s} onClick={() => setStatus(s)} />
            ))}
          </div>
          <Table<Row>
            caption="Citas de hoy"
            status={status}
            rows={status === "empty" ? [] : ROWS}
            rowKey={(r) => r.id}
            onRowClick={() => setPanel(true)}
            onRetry={() => setStatus("ready")}
            empty={<EmptyState icon={CalendarDays} title="No hay citas para hoy" description="Cuando agendes una, aparece aquí." action={<Button icon={Plus}>Agendar cita</Button>} />}
            columns={[
              { key: "hora", header: "Hora", render: (r) => <span className="font-semibold tabular-nums">{r.hora}</span> },
              { key: "paciente", header: "Paciente", render: (r) => <span className="flex items-center gap-2.5"><Avatar name={r.paciente} size={32} />{r.paciente}</span> },
              { key: "prof", header: "Profesional", hideOnMobile: true, render: (r) => r.profesional },
              { key: "estado", header: "Estado", render: (r) => <Badge tone={TONE[r.estado]} dot>{r.estado}</Badge> },
              { key: "monto", header: "Monto", align: "right", hideOnMobile: true, render: (r) => formatCLP(r.monto) },
            ]}
          />
          <div className="mt-4 grid gap-4 md:grid-cols-3">
            <Card padded={false}><SkeletonRows rows={3} /></Card>
            <Card padded={false}><EmptyState compact icon={Users} title="Todavía no hay pacientes" description="Agrega el primero o impórtalos desde una planilla." action={<Button size="sm" icon={Plus}>Agregar paciente</Button>} /></Card>
            <Card padded={false}><ErrorState compact onRetry={() => toast("Reintentando…")} /></Card>
          </div>
          <div className="mt-4 flex gap-3"><Skeleton className="h-24 flex-1" /><Skeleton className="h-24 w-24 rounded-full" /></div>
          <div className="mt-4">
            <AsyncContent status="ready" empty={null}><p className="text-sm text-ink-3">AsyncContent elige solo entre cargando, error, vacío o contenido.</p></AsyncContent>
          </div>
        </Section>

        <Section id="flujos" title="Panel lateral y pasos" description="El panel abre detalles sin sacarte de donde estás. Los flujos largos van en pasos con un solo botón “Siguiente”.">
          <div className="flex flex-wrap gap-3">
            <Button variant="secondary" onClick={() => setPanel(true)}>Abrir panel de cita</Button>
            <Button variant="secondary" icon={Search} onClick={() => setCmdk(true)}>Abrir buscador (Ctrl + K)</Button>
          </div>
          <Card className="mt-5">
            <Stepper current={step} onStepClick={setStep} steps={[{ key: "h", label: "Horas" }, { key: "a", label: "Ajustes" }, { key: "r", label: "Revisar" }, { key: "p", label: "Aprobar" }]} />
            <div className="mt-6 flex justify-between">
              <Button variant="ghost" disabled={step === 0} onClick={() => setStep((s) => Math.max(0, s - 1))}>Atrás</Button>
              <Button onClick={() => (step === 3 ? toast({ message: "Liquidación aprobada", tone: "success" }) : setStep((s) => s + 1))}>{step === 3 ? "Aprobar" : "Siguiente"}</Button>
            </div>
          </Card>
        </Section>

        <Section id="navegacion" title="Navegación" description="Barra lateral con contadores de lo que espera acción y widget fijo. En celular, barra inferior con 4 accesos y “Más”.">
          <div className="grid gap-4 md:grid-cols-[260px_1fr]">
            <aside className="flex flex-col gap-1 rounded-2xl border border-line bg-surface p-3">
              <SearchTrigger onClick={() => setCmdk(true)} />
              <NavGroup>
                <NavItem href="#navegacion" label="Inicio" icon={Home} active />
                <NavItem href="#navegacion" label="Agenda" icon={CalendarDays} count={5} />
                <NavItem href="#navegacion" label="Caja" icon={Wallet} count={3} />
                <NavItem href="#navegacion" label="Pacientes" icon={Users} />
                <NavItem href="#navegacion" label="Tareas" icon={CheckSquare} count={2} countTone="danger" />
              </NavGroup>
              <NavGroup title="Administración">
                <NavItem href="#navegacion" label="Liquidaciones" icon={ClipboardList} />
                <NavItem href="#navegacion" label="Configuración" icon={Settings} />
              </NavGroup>
              <div className="mt-3"><SidebarWidget title="Atendidos hoy" value="7 / 45" progress={16} detail="3 en box ahora" /></div>
            </aside>
            <Card>
              <CardHeader title="Barra inferior (visible bajo 768 px)" description="Achica la ventana para verla abajo. Secretaria: Inicio, Agenda, Caja, Pacientes y Más." />
              <div className="flex items-center gap-3"><Mic className="h-4 w-4 text-ink-3" aria-hidden /><span className="text-sm text-ink-2">Profesional: Inicio, Mi agenda, Atenciones, Dictado y Más.</span></div>
            </Card>
          </div>
        </Section>
      </main>

      <MobileTabBar
        onMore={() => toast("Abriría el resto del menú")}
        items={[
          { href: "#tokens", label: "Inicio", icon: Home, active: true },
          { href: "#listas", label: "Agenda", icon: CalendarDays, count: 5 },
          { href: "#momentos", label: "Caja", icon: Wallet },
          { href: "#formularios", label: "Pacientes", icon: Users },
        ]}
      />

      <SidePanel
        open={panel}
        onClose={() => setPanel(false)}
        title="Cita de Ana Pérez"
        description="Miércoles 11 · 10:30 a 11:15 · Box 2"
        footer={
          <>
            <Button variant="ghost" onClick={() => setPanel(false)}>Cerrar</Button>
            <Button variant="soft" icon={CreditCard}>Cobrar $25.000</Button>
            <Button onClick={() => { setPanel(false); toast({ message: "Cita confirmada", tone: "success" }); }}>Confirmar</Button>
          </>
        }
      >
        <div className="flex items-center gap-3">
          <Avatar name="Ana Pérez" size={48} />
          <div>
            <p className="font-semibold">Ana Pérez</p>
            <p className="text-sm text-ink-2">12.345.678-5 · +56 9 1234 5678</p>
          </div>
          <Badge tone="warning" dot className="ml-auto">Por confirmar</Badge>
        </div>
        <dl className="mt-5 grid grid-cols-2 gap-3 text-sm">
          <div className="rounded-xl bg-surface-2 p-3"><dt className="text-ink-3">Profesional</dt><dd className="font-medium">Klga. Paula Díaz</dd></div>
          <div className="rounded-xl bg-surface-2 p-3"><dt className="text-ink-3">Tratamiento</dt><dd className="font-medium">Kinesiología · sesión 3 de 10</dd></div>
        </dl>
      </SidePanel>

      <CommandPalette items={commands} open={cmdk} onOpenChange={setCmdk} />
    </div>
  );
}
