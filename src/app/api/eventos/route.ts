import { requireClinicSession } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { subscribe } from "@/server/realtime/bus";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET /api/eventos -> eventos de la sede en tiempo real (Server-Sent Events).
 * Solo avisa "algo cambió" (tipo + id); los datos se piden aparte con los permisos de cada uno.
 */
export async function GET(req: Request) {
  let session;
  try {
    session = await requireClinicSession();
  } catch (error) {
    return apiError(error, "No autorizado.");
  }
  const clinicId = session.clinicId;
  const encoder = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (text: string) => {
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          cleanup();
        }
      };
      send(`retry: 5000\n\n`);
      const unsubscribe = subscribe(clinicId, (event) => send(`data: ${JSON.stringify({ type: event.type, id: event.id ?? null, at: event.at })}\n\n`));
      // Latido: mantiene viva la conexión detrás de proxies y detecta navegadores que se fueron.
      const beat = setInterval(() => send(`: ok\n\n`), 25_000);
      cleanup = () => {
        clearInterval(beat);
        unsubscribe();
        try {
          controller.close();
        } catch {}
        cleanup = () => {};
      };
      req.signal.addEventListener("abort", () => cleanup());
    },
    cancel() {
      cleanup();
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" },
  });
}
