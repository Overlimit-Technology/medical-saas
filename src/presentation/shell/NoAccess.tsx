"use client";

import { Home, Lock } from "lucide-react";
import { Button, Card } from "@/presentation/ui";

/** Pantalla amable cuando alguien entra por URL a algo que no está en su menú. */
export default function NoAccess() {
  return (
    <div className="mx-auto max-w-lg pt-10 animate-rise">
      <Card className="flex flex-col items-center gap-3 py-10 text-center">
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-surface-2 text-ink-2">
          <Lock className="h-6 w-6" aria-hidden />
        </span>
        <h1 className="font-display text-2xl font-bold text-ink">No tienes acceso a esta pantalla</h1>
        <p className="max-w-sm text-sm text-ink-2">
          Tu cargo no incluye esta parte de Zensya. Si la necesitas para tu trabajo, pídele al administrador de tu clínica que te dé el permiso.
        </p>
        <Button icon={Home} className="mt-2" onClick={() => window.location.assign("/inicio")}>
          Volver al inicio
        </Button>
      </Card>
    </div>
  );
}
