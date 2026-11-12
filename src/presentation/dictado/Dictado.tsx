"use client";

import { Stethoscope } from "lucide-react";
import { Button, Card } from "@/presentation/ui";
import DictationPanel from "./DictationPanel";

/**
 * Dictado por voz suelto (sesión 6). Para que el borrador quede en la ficha, se dicta desde la
 * atención ("Dictar por voz" en la consola); aquí sirve para preparar un texto y copiarlo.
 */
export default function Dictado() {
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <header>
        <h1 className="font-display text-3xl font-bold text-ink">Dictado por voz</h1>
        <p className="mt-1 text-sm text-ink-2">Dicta o escribe tus notas y recibe un borrador ordenado. Tú lo revisas y decides qué se guarda.</p>
      </header>
      <Card className="flex flex-wrap items-center gap-3 bg-accent-soft/50">
        <Stethoscope className="h-5 w-5 shrink-0 text-accent-strong" aria-hidden />
        <p className="min-w-0 flex-1 text-sm text-ink">
          <strong>¿Es para la ficha de un paciente?</strong> Abre su atención y toca “Dictar por voz”: el borrador pasa directo a la ficha para revisarlo.
        </p>
        <Button size="sm" variant="secondary" onClick={() => window.location.assign("/atenciones")}>Ir a Atenciones</Button>
      </Card>
      <Card>
        <DictationPanel />
      </Card>
    </div>
  );
}
