"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CalendarClock } from "lucide-react";
import { Card, StatusPill } from "@/presentation/ui/zs";

type Row = { patientId: string; patientName: string; phone: string | null; treatmentName: string; lastDate: string; dueDate: string; overdueDays: number };

const day = (iso: string) => new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T12:00:00Z`));

/**
 * CR04 · Controles vencidos: pacientes que pasaron el «Control cada N días» de un tratamiento y no tienen hora.
 * No se muestra si la sede no usa controles. Tareas crea además «Llamar para control» por cada uno.
 */
export function OverdueControlsCard() {
  const [rows, setRows] = useState<Row[] | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/seguimiento/controles", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => alive && setRows(j?.ok ? (j.items as Row[]) : []))
      .catch(() => alive && setRows([]));
    return () => {
      alive = false;
    };
  }, []);

  if (!rows?.length) return null;
  return (
    <Card title={`Controles vencidos (${rows.length})`}>
      <p className="mb-3 text-sm text-slate-600">
        Pacientes que ya debían volver a control y no tienen hora agendada. Al agendarles una hora salen de la lista y su tarea se cierra sola.
      </p>
      <ul className="divide-y divide-slate-100">
        {rows.slice(0, 50).map((r) => (
          <li key={`${r.patientId}:${r.treatmentName}`} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
            <div className="flex min-w-0 items-start gap-3">
              <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden />
              <div className="min-w-0">
                <Link href={`/pacientes/${r.patientId}`} className="font-medium text-slate-900 hover:underline">
                  {r.patientName}
                </Link>
                <p className="text-[13px] text-slate-600">
                  {r.treatmentName} · última vez {day(r.lastDate)} · tocaba el {day(r.dueDate)}
                  {r.phone ? ` · ${r.phone}` : ""}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <StatusPill tone={r.overdueDays > 30 ? "err" : "warn"}>{r.overdueDays === 1 ? "1 día de atraso" : `${r.overdueDays} días de atraso`}</StatusPill>
              <Link href={`/agenda?paciente=${r.patientId}`} className="rounded-full border border-slate-200 px-3 py-1 text-[13px] font-medium text-slate-700 hover:bg-slate-50">
                Agendar
              </Link>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
