"use client";

import { useEffect } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "@/presentation/ui";
import { reportClientError } from "@/presentation/common/reportClientError";

/** Una pantalla de la app falló al dibujarse: se avisa al monitoreo y se puede reintentar sin perder el menú. */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    reportClientError(error);
  }, [error]);
  return (
    <div role="alert" className="mx-auto flex max-w-md flex-col items-center gap-3 py-16 text-center">
      <AlertTriangle className="h-8 w-8 text-warning" aria-hidden />
      <h1 className="text-lg font-semibold text-ink">Esta pantalla no se pudo mostrar</h1>
      <p className="text-sm text-ink-2">El error ya quedó registrado. Intenta de nuevo; si sigue pasando, avísale a soporte.</p>
      <Button icon={RotateCcw} onClick={reset}>Reintentar</Button>
    </div>
  );
}
