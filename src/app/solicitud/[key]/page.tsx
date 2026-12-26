import type { Metadata } from "next";
import { TaskRequestService } from "@/server/crm/TaskRequestService";
import TaskRequestForm from "@/presentation/crm/solicitud/TaskRequestForm";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Pedir una tarea", robots: { index: false, follow: false } };

/** Formulario público: alguien de fuera pide una tarea a la sede; la administración la aprueba. */
export default async function SolicitudPage(props: { params: Promise<{ key: string }> }) {
  const params = await props.params;
  const info = await TaskRequestService.publicInfo(params.key).catch(() => null);
  return <TaskRequestForm clave={params.key} clinicName={info?.clinicName ?? null} />;
}
