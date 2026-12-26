"use client";

import OpenFromLink from "@/presentation/shell/OpenFromLink";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Search, UserPlus, Users } from "lucide-react";
import { Avatar, Button, EmptyState, Input, Table, useToast, type Column } from "@/presentation/ui";
import { chileShortDate, chileTime } from "@/presentation/shell/format";
import PatientForm from "./PatientForm";
import { fullName, type PatientListItem } from "./types";

const PAGE_SIZE = 25;

function relative(iso: string | null, future: boolean) {
  if (!iso) return <span className="text-ink-3">{future ? "Sin hora" : "Todavía no"}</span>;
  return (
    <span className="whitespace-nowrap text-ink-2">
      {chileShortDate(iso)}
      {future ? (
        <span className="max-sm:block">
          <span className="max-sm:hidden"> · </span>
          {chileTime(iso)}
        </span>
      ) : null}
    </span>
  );
}

/**
 * Lista de pacientes de la sede (rediseño, sesión 5): buscar por nombre, RUT, correo o teléfono,
 * ver próxima cita y última atención, y abrir la ficha. Solo datos administrativos.
 */
export default function PacientesLista() {
  const router = useRouter();
  const toast = useToast();
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<PatientListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<"loading" | "error" | "ready">("loading");
  const [loadingMore, setLoadingMore] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const reqId = useRef(0);
  const timer = useRef<number | undefined>(undefined);

  const load = useCallback(async (q: string, p: number) => {
    const id = ++reqId.current;
    if (p === 1) setStatus("loading");
    else setLoadingMore(true);
    try {
      const params = new URLSearchParams({ page: String(p), pageSize: String(PAGE_SIZE) });
      if (q.trim()) params.set("q", q.trim());
      const res = await fetch(`/api/patients?${params}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error();
      if (id !== reqId.current) return;
      setItems((prev) => (p === 1 ? json.items : [...prev, ...json.items]));
      setTotal(json.total ?? 0);
      setPage(p);
      setStatus("ready");
    } catch {
      if (id === reqId.current && p === 1) setStatus("error");
      else if (id === reqId.current) toast({ tone: "error", message: "No se pudieron cargar más pacientes. Prueba de nuevo." });
    } finally {
      if (id === reqId.current) setLoadingMore(false);
    }
  }, [toast]);

  // Búsqueda inicial desde la URL (?q=) y con pausa mientras se escribe.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("q") ?? "";
    setQuery(q);
    void load(q, 1);
  }, [load]);

  const onSearch = (value: string) => {
    setQuery(value);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const url = value.trim() ? `/pacientes?q=${encodeURIComponent(value.trim())}` : "/pacientes";
      window.history.replaceState(null, "", url);
      void load(value, 1);
    }, 250);
  };

  const columns: Column<PatientListItem>[] = [
    {
      key: "nombre",
      header: "Paciente",
      render: (p) => (
        <div className="flex min-w-0 items-center gap-3">
          <Avatar name={fullName(p)} size={34} />
          <div className="min-w-0">
            <div className="truncate font-medium text-ink">{fullName(p)}</div>
            <div className="truncate text-xs text-ink-3 sm:hidden">{p.run}</div>
            {p.email ? <div className="hidden truncate text-xs text-ink-3 sm:block">{p.email}</div> : null}
          </div>
        </div>
      ),
    },
    { key: "rut", header: "RUT", hideOnMobile: true, render: (p) => <span className="whitespace-nowrap tabular-nums text-ink-2">{p.run}</span> },
    { key: "fono", header: "Teléfono", hideOnMobile: true, render: (p) => <span className="whitespace-nowrap text-ink-2">{p.phone || "—"}</span> },
    { key: "proxima", header: "Próxima cita", render: (p) => relative(p.nextAppointmentAt, true) },
    { key: "ultima", header: "Última atención", hideOnMobile: true, render: (p) => relative(p.lastVisitAt, false) },
  ];

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-[40px] font-bold leading-[1.12] tracking-[-1.5px] text-ink max-sm:text-[30px] max-sm:tracking-[-1px]">Pacientes</h1>
          <p className="mt-3 max-w-[640px] font-display text-[17px] font-medium leading-relaxed text-slate-600 max-sm:text-[15.5px]">
            {status === "ready" ? `${total.toLocaleString("es-CL")} ${query.trim() ? "encontrados" : "en esta sede"}. ` : ""}
            Toca uno para ver su ficha.
          </p>
        </div>
        <OpenFromLink onOpen={() => setFormOpen(true)} />
        <Button icon={UserPlus} onClick={() => setFormOpen(true)}>Agregar paciente</Button>
      </header>

      <div className="max-w-xl">
        <Input
          icon={Search}
          type="search"
          value={query}
          onChange={(e) => onSearch(e.target.value)}
          placeholder="Buscar por nombre, RUT, correo o teléfono"
          aria-label="Buscar paciente"
        />
      </div>

      <Table
        caption="Pacientes de la sede"
        columns={columns}
        rows={items}
        rowKey={(p) => p.id}
        onRowClick={(p) => router.push(`/pacientes/${p.id}`)}
        status={status}
        onRetry={() => void load(query, 1)}
        empty={
          query.trim() ? (
            <EmptyState
              icon={Search}
              title={`No encontramos a "${query.trim()}"`}
              description="Prueba solo con el apellido o con los números del RUT. Si es nuevo, agrégalo."
              action={<Button icon={UserPlus} onClick={() => setFormOpen(true)}>Agregar paciente</Button>}
            />
          ) : (
            <EmptyState
              icon={Users}
              title="Todavía no hay pacientes en esta sede"
              description="Agrega el primero. También se crean solos cuando alguien reserva online."
              action={<Button icon={UserPlus} onClick={() => setFormOpen(true)}>Agregar paciente</Button>}
            />
          )
        }
      />

      {status === "ready" && items.length < total ? (
        <div className="flex justify-center">
          <Button variant="secondary" loading={loadingMore} onClick={() => void load(query, page + 1)}>
            Ver más ({total - items.length} restantes)
          </Button>
        </div>
      ) : null}

      <PatientForm
        open={formOpen}
        patient={null}
        onClose={() => setFormOpen(false)}
        onSaved={(p, warning) => {
          setFormOpen(false);
          toast({ tone: "success", message: `${p.firstName} ${p.lastName} quedó agregado.` });
          if (warning) toast({ tone: "info", message: `No se pudo enviar el correo de bienvenida: ${warning}` });
          router.push(`/pacientes/${p.id}`);
        }}
      />
    </div>
  );
}
