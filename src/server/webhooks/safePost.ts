import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { request as httpsRequest } from "node:https";
import { request as httpRequest } from "node:http";
import type { LookupFunction } from "node:net";
import { checkWebhookUrl, isBlockedAddress } from "@/lib/webhooks/webhooks";

/**
 * POST a un destino externo sin poder alcanzar redes internas: la IP se valida al conectar (no antes), así un
 * DNS que cambia entre la revisión y la conexión no sirve para saltarse el filtro. No sigue redirecciones.
 * WEBHOOKS_ALLOW_PRIVATE=1 lo relaja solo fuera de producción (pruebas locales).
 */

export const allowPrivateWebhooks = () => process.env.WEBHOOKS_ALLOW_PRIVATE === "1" && process.env.NODE_ENV !== "production";

const safeLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, "", 4);
    const list = addresses as unknown as LookupAddress[];
    const bad = list.find((a) => isBlockedAddress(a.address));
    if (!list.length || bad) return callback(Object.assign(new Error("Destino no permitido (red interna)."), { code: "EBLOCKED" }), "", 4);
    if (options.all) return (callback as unknown as (e: null, a: LookupAddress[]) => void)(null, list);
    callback(null, list[0].address, list[0].family);
  });
};

export type PostResult = { status: number | null; error: string | null; ms: number };

export function safePost(rawUrl: string, body: string, headers: Record<string, string>, timeoutMs = 10_000): Promise<PostResult> {
  const allowPrivate = allowPrivateWebhooks();
  const checked = checkWebhookUrl(rawUrl, allowPrivate);
  if (!checked.ok) return Promise.resolve({ status: null, error: checked.error, ms: 0 });
  const url = checked.url;
  const started = Date.now();
  return new Promise((resolve) => {
    let done = false;
    const finish = (r: Omit<PostResult, "ms">) => {
      if (done) return;
      done = true;
      resolve({ ...r, ms: Date.now() - started });
    };
    const req = (url.protocol === "https:" ? httpsRequest : httpRequest)(
      url,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "User-Agent": "Zensya-Webhooks/1", "Content-Length": Buffer.byteLength(body).toString(), ...headers },
        lookup: allowPrivate ? undefined : safeLookup,
        timeout: timeoutMs,
      },
      (res) => {
        // Solo interesa el código; se descarta el cuerpo (máximo 64 KB leídos).
        let seen = 0;
        res.on("data", (c: Buffer) => {
          seen += c.length;
          if (seen > 65_536) res.destroy();
        });
        res.on("end", () => finish({ status: res.statusCode ?? null, error: null }));
        res.on("close", () => finish({ status: res.statusCode ?? null, error: null }));
      },
    );
    req.on("timeout", () => req.destroy(Object.assign(new Error(`Sin respuesta en ${timeoutMs / 1000} s.`), { code: "ETIMEOUT" })));
    req.on("error", (e: NodeJS.ErrnoException) => finish({ status: null, error: e.code === "EBLOCKED" || e.code === "ETIMEOUT" ? e.message : `No se pudo conectar (${e.code ?? "error"}).` }));
    req.end(body);
  });
}
