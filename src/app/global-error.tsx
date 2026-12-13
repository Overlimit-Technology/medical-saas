"use client";

import { useEffect } from "react";
import { reportClientError } from "@/presentation/common/reportClientError";

/** Último recurso cuando falla el layout raíz: avisa al monitoreo y ofrece reintentar (sin estilos de la app). */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    reportClientError(error);
  }, [error]);
  return (
    <html lang="es">
      <body style={{ fontFamily: "system-ui, sans-serif", display: "grid", placeItems: "center", minHeight: "100vh", margin: 0, background: "#f7f9fa", color: "#1b2a33" }}>
        <main style={{ maxWidth: 420, padding: 24, textAlign: "center" }}>
          <h1 style={{ fontSize: 20, marginBottom: 8 }}>Algo salió mal</h1>
          <p style={{ fontSize: 14, color: "#4a5a64", marginBottom: 16 }}>El error ya quedó registrado. Intenta de nuevo; si sigue pasando, avísale a soporte.</p>
          <button type="button" onClick={reset} style={{ padding: "10px 18px", borderRadius: 999, border: "none", background: "#0e88ab", color: "white", fontSize: 14, cursor: "pointer" }}>
            Reintentar
          </button>
        </main>
      </body>
    </html>
  );
}
