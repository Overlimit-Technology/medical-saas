import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { AuditService } from "@/server/audit/AuditService";
import { getEntitlements } from "@/server/plans/EntitlementsService";
import { hasFeature } from "@/lib/plans/entitlements";
import { isRateLimitedShared } from "@/server/rateLimit/sharedRateLimit";
import { API_KEY_PATTERN, isApiScope, type ApiScope } from "@/lib/api/scopes";

/**
 * F-062 · Llaves de la API por sede. La llave completa se muestra una sola vez; se guarda su SHA-256
 * (la llave tiene 240 bits al azar, así que no hace falta un hash lento). Cada llave tiene permisos y límite.
 */

export const API_RATE_PER_MINUTE = 120;
const TOUCH_EVERY_MS = 5 * 60_000;

export class ApiAuthError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

export const hashApiKey = (key: string) => createHash("sha256").update(key).digest("hex");

export function generateApiKey() {
  const key = `zk_${randomBytes(30).toString("base64url")}`;
  return { key, prefix: key.slice(0, 10), hash: hashApiKey(key) };
}

export type ApiContext = { clinicId: string; keyId: string; keyName: string; scopes: ApiScope[] };

export class ApiKeyService {
  static async list(clinicId: string) {
    const rows = await prisma.apiKey.findMany({
      where: { clinicId },
      orderBy: [{ revokedAt: { sort: "asc", nulls: "first" } }, { createdAt: "desc" }],
      select: { id: true, name: true, prefix: true, scopes: true, createdAt: true, lastUsedAt: true, revokedAt: true },
    });
    return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString(), lastUsedAt: r.lastUsedAt?.toISOString() ?? null, revokedAt: r.revokedAt?.toISOString() ?? null }));
  }

  static async create(clinicId: string, input: { name: string; scopes: string[] }, actorId: string, req?: Request) {
    const name = input.name.trim();
    if (!name) throw new ApiAuthError(400, "invalid_name", "Ponle un nombre a la llave (por ejemplo, el sistema que la usará).");
    const scopes = Array.from(new Set(input.scopes)).filter(isApiScope);
    if (!scopes.length) throw new ApiAuthError(400, "invalid_scopes", "Elige al menos un permiso.");
    const active = await prisma.apiKey.count({ where: { clinicId, revokedAt: null } });
    if (active >= 10) throw new ApiAuthError(409, "too_many_keys", "La sede ya tiene 10 llaves activas. Revoca alguna antes de crear otra.");
    const g = generateApiKey();
    const row = await prisma.apiKey.create({ data: { clinicId, name, prefix: g.prefix, keyHash: g.hash, scopes, createdById: actorId }, select: { id: true } });
    await AuditService.record(
      { clinicId, actorId, module: "configuracion", action: "api_key_created", entityType: "ApiKey", entityId: row.id, summary: `Creó la llave de API «${name}» (${scopes.join(", ")})`, security: true },
      req,
    );
    return { id: row.id, key: g.key, prefix: g.prefix };
  }

  static async revoke(clinicId: string, id: string, actorId: string, req?: Request) {
    const cur = await prisma.apiKey.findFirst({ where: { id, clinicId }, select: { name: true, revokedAt: true } });
    if (!cur) throw new ApiAuthError(404, "not_found", "No encontramos esa llave.");
    if (cur.revokedAt) return;
    await prisma.apiKey.update({ where: { id }, data: { revokedAt: new Date(), revokedById: actorId } });
    await AuditService.record(
      { clinicId, actorId, module: "configuracion", action: "api_key_revoked", entityType: "ApiKey", entityId: id, summary: `Revocó la llave de API «${cur.name}»`, security: true },
      req,
    );
  }

  /** Valida «Authorization: Bearer zk_…», el permiso, el plan y el límite por minuto. */
  static async authenticate(req: Request, scope: ApiScope): Promise<ApiContext> {
    const header = req.headers.get("authorization") ?? "";
    const key = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
    if (!API_KEY_PATTERN.test(key)) throw new ApiAuthError(401, "unauthorized", "Falta la llave de la API o no es válida.");
    const row = await prisma.apiKey.findUnique({
      where: { keyHash: hashApiKey(key) },
      select: { id: true, clinicId: true, name: true, scopes: true, revokedAt: true, lastUsedAt: true },
    });
    if (!row || row.revokedAt) throw new ApiAuthError(401, "unauthorized", "Falta la llave de la API o no es válida.");
    if (!hasFeature(await getEntitlements(row.clinicId), "api_webhooks")) throw new ApiAuthError(403, "plan", "La API no está incluida en el plan de la sede.");
    if (!row.scopes.includes(scope)) throw new ApiAuthError(403, "forbidden", `Esta llave no tiene el permiso ${scope}.`);
    if (await isRateLimitedShared(`api:${row.id}`, 60_000, API_RATE_PER_MINUTE)) throw new ApiAuthError(429, "rate_limited", `Máximo ${API_RATE_PER_MINUTE} solicitudes por minuto por llave.`);
    if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > TOUCH_EVERY_MS) {
      await prisma.apiKey.update({ where: { id: row.id }, data: { lastUsedAt: new Date() } }).catch(() => undefined);
    }
    return { clinicId: row.clinicId, keyId: row.id, keyName: row.name, scopes: row.scopes.filter(isApiScope) };
  }
}
