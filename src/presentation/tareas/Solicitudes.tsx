"use client";

/** Solicitudes de tareas que llegan por el enlace público: aprobar crea la tarea; rechazar solo la cierra. */
import { useState } from "react";
import { readableDateTime } from "@/lib/chileTime";
import { useRouter } from "next/navigation";
import { useConfirm, useToast } from "@/presentation/common/dialogs";

export type RequestRow = {
  id: string;
  title: string;
  details: string;
  requesterName: string;
  requesterContact: string;
  status: string;
  createdAt: string;
  taskId: string | null;
};

export default function Solicitudes({ publicPath, origin, pending, approved, rejected }: {
  publicPath: string;
  origin: string;
  pending: RequestRow[];
  approved: RequestRow[];
  rejected: RequestRow[];
}) {
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const [busy, setBusy] = useState<string | null>(null);
  const link = `${origin}${publicPath}`;

  async function decide(row: RequestRow, decision: "approve" | "reject") {
    if (decision === "reject") {
      const ok = await confirm({ title: "¿Rechazar la solicitud?", message: `«${row.title}» se cierra y no crea tarea.`, confirmLabel: "Rechazar" });
      if (!ok) return;
    }
    setBusy(row.id);
    try {
      const res = await fetch(`/api/crm/solicitudes/${row.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ decision }) });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !data?.ok) throw new Error(data?.error || "No se pudo resolver.");
      toast({ tone: "success", message: decision === "approve" ? "Tarea creada." : "Solicitud rechazada." });
      router.refresh();
    } catch (err) {
      toast({ tone: "error", message: err instanceof Error ? err.message : "No se pudo resolver." });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mx-auto flex max-w-[960px] flex-col gap-6 p-4">
      <header>
        <h1 className="text-[30px] font-bold tracking-tight text-ink">Solicitudes</h1>
        <p className="mt-2 text-[15px] text-slate-600">Lo que pide gente de fuera desde el enlace de la sede. Al aprobar, se crea una tarea abierta.</p>
        <div className="mt-3 rounded-xl border border-line bg-surface p-3 text-sm">
          <span className="text-slate-500">Enlace para compartir: </span>
          <code className="break-all text-ink">{origin ? link : publicPath}</code>
        </div>
      </header>

      <section aria-label="Pendientes" className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-ink">Pendientes ({pending.length})</h2>
        {pending.length === 0 ? <p className="text-sm text-slate-500">No hay solicitudes pendientes.</p> : null}
        {pending.map((r) => (
          <article key={r.id} className="rounded-2xl border border-line bg-surface p-4">
            <h3 className="font-semibold text-ink">{r.title}</h3>
            {r.details ? <p className="mt-1 whitespace-pre-line text-sm text-slate-600">{r.details}</p> : null}
            <p className="mt-2 text-xs text-slate-500">Pide: {r.requesterName}{r.requesterContact ? ` · ${r.requesterContact}` : ""} · {readableDateTime(r.createdAt)}</p>
            <div className="mt-3 flex gap-2">
              <button type="button" disabled={busy === r.id} onClick={() => decide(r, "approve")} className="rounded-full bg-ink px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-60">Aprobar y crear tarea</button>
              <button type="button" disabled={busy === r.id} onClick={() => decide(r, "reject")} className="rounded-full border border-line px-4 py-1.5 text-sm font-semibold text-ink disabled:opacity-60">Rechazar</button>
            </div>
          </article>
        ))}
      </section>

      {approved.length + rejected.length > 0 ? (
        <section aria-label="Resueltas" className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold text-ink">Resueltas recientes</h2>
          {[...approved, ...rejected].map((r) => (
            <p key={r.id} className="text-sm text-slate-600">{r.status === "APPROVED" ? "Aprobada" : "Rechazada"}: {r.title} · {r.requesterName}</p>
          ))}
        </section>
      ) : null}
    </div>
  );
}
