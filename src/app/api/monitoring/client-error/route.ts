import { NextResponse } from "next/server";
import { z } from "zod";
import { clientIp } from "@/server/booking/publicRateLimit";
import { isRateLimitedShared } from "@/server/rateLimit/sharedRateLimit";
import { reportError } from "@/server/monitoring/errorMonitor";

export const dynamic = "force-dynamic";

const schema = z.object({
  name: z.string().max(80).optional(),
  message: z.string().max(2000),
  stack: z.string().max(8000).optional(),
  path: z.string().max(300).optional(),
  digest: z.string().max(80).optional(),
});

/**
 * P1 #9 · Errores de la pantalla (los límites de error de React los mandan aquí). Sin sesión obligatoria, porque
 * una pantalla puede romperse antes de entrar; con límite por IP y tamaño. Se limpian igual que los del servidor.
 */
export async function POST(req: Request) {
  if (await isRateLimitedShared(`client-error:${clientIp(req)}`, 10 * 60_000, 20)) return new NextResponse(null, { status: 204 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return new NextResponse(null, { status: 204 });
  const { name, message, stack, path, digest } = parsed.data;
  const error = new Error(digest ? `${message} (digest ${digest})` : message);
  error.name = name || "ClientError";
  error.stack = stack;
  // La ruta va sin la parte variable: /pacientes/:id en vez del id del paciente.
  const route = path?.split("?")[0].replace(/\/c[a-z0-9]{20,30}(?=\/|$)/g, "/:id").replace(/\/\d+(?=\/|$)/g, "/:n") ?? null;
  await reportError(error, { source: "client", route });
  return new NextResponse(null, { status: 204 });
}
