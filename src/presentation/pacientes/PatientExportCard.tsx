"use client";

import { useState } from "react";
import { FileArchive, KeyRound } from "lucide-react";
import { Button, Card, Field, Input, SidePanel } from "@/presentation/ui";

/**
 * Ley 21.719 · «Exportar datos del paciente» (solo Administración). Pide el PIN clínico o la contraseña en el mismo
 * pedido y descarga un ZIP con los datos administrativos y clínicos en JSON. La ruta lo registra en el Historial.
 */
export function PatientExportCard({ patientId, patientName }: { patientId: string; patientName: string }) {
  const [open, setOpen] = useState(false);
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const close = () => {
    setOpen(false);
    setSecret("");
    setError(null);
    setDone(false);
  };

  const download = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/patients/${patientId}/export`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ secret }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => null);
        setError(json?.error ?? "No se pudo exportar los datos.");
        return;
      }
      const blob = await res.blob();
      const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "datos-paciente.zip";
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setSecret("");
      setDone(true);
    } catch {
      setError("No se pudo conectar. Intenta de nuevo.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold text-ink">Exportar datos del paciente</h2>
            <p className="text-sm text-ink-2">Cuando la persona pide sus datos (Ley 21.719): todo lo que el centro guarda de ella, en un archivo ZIP.</p>
          </div>
          <Button variant="secondary" icon={FileArchive} onClick={() => setOpen(true)}>Exportar datos…</Button>
        </div>
      </Card>
      <SidePanel
        open={open}
        onClose={close}
        title="Exportar datos del paciente"
        description={patientName}
        footer={
          done ? (
            <Button onClick={close}>Listo</Button>
          ) : (
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={close}>Cancelar</Button>
              <Button icon={FileArchive} loading={busy} disabled={secret.length < 4} onClick={() => void download()}>Descargar ZIP</Button>
            </div>
          )
        }
      >
        {done ? (
          <p className="text-sm text-ink-2" role="status">
            Se descargó el archivo. Contiene datos de salud: entrégalo a la persona por un medio seguro y no lo dejes en equipos compartidos.
            La exportación quedó en el Historial de actividades.
          </p>
        ) : (
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (secret.length >= 4 && !busy) void download();
            }}
          >
            <p className="text-sm text-ink-2">
              Incluye datos personales, citas, atenciones, fichas, exámenes, consentimientos, documentos, cobros y quién abrió la ficha, con lo clínico
              legible. No incluye contraseñas ni el contenido de las imágenes (se listan y se descargan desde la ficha).
            </p>
            <p className="text-sm text-ink-2">
              Las notas de psicología y psiquiatría van solo con su fecha: si la persona las pide, las entrega quien las escribió. Se avisa a quien la atiende.
            </p>
            <Field label="Tu PIN clínico o tu contraseña" hint="Si no tienes PIN clínico, usa la contraseña con la que entras." error={error ?? undefined}>
              <Input
                type="password"
                icon={KeyRound}
                autoComplete="current-password"
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
                invalid={Boolean(error)}
                autoFocus
              />
            </Field>
          </form>
        )}
      </SidePanel>
    </>
  );
}
