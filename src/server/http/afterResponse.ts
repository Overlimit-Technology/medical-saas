import { currentRoute, reportError } from "@/server/monitoring/errorMonitor";

type RequestContext = { waitUntil?: (work: Promise<unknown>) => void };

/**
 * Termina un trabajo después de responder: avisar a recepción, mandar el correo de confirmación. En Vercel el proceso
 * se congela apenas sale la respuesta, así que hay que pedirle que espere (es lo que hace `waitUntil` de
 * `@vercel/functions`, sin sumar sus 17 paquetes). Fuera de Vercel el trabajo sigue solo.
 */
export function afterResponse(work: () => Promise<unknown>): void {
  const route = currentRoute();
  const done = Promise.resolve()
    .then(work)
    .catch((error) => reportError(error, { source: "server", route }));
  const holder = (globalThis as unknown as Record<symbol, { get?: () => RequestContext | undefined } | undefined>)[Symbol.for("@vercel/request-context")];
  holder?.get?.()?.waitUntil?.(done);
}
