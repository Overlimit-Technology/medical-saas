import { NextResponse } from "next/server";
import { AuditService } from "@/server/audit/AuditService";
import { reportError } from "@/server/monitoring/errorMonitor";
import { ApiAuthError, ApiKeyService, type ApiContext } from "@/server/api/ApiKeyService";
import type { ApiScope } from "@/lib/api/scopes";

/** F-062 · Envoltorio de los endpoints /api/v1: llave, errores con código y registro de cada lectura. */

export class ApiInputError extends ApiAuthError {
  constructor(message: string) {
    super(400, "invalid_request", message);
  }
}

/** Respuesta en CSV (tablas para Power BI y planillas). */
export class CsvBody {
  constructor(readonly text: string) {}
}

const HEADERS = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

export function apiV1(scope: ApiScope, route: string, fn: (ctx: ApiContext, url: URL) => Promise<{ body: unknown; count: number }>) {
  return async (req: Request) => {
    try {
      const ctx = await ApiKeyService.authenticate(req, scope);
      const url = new URL(req.url);
      const { body, count } = await fn(ctx, url);
      await AuditService.record(
        { clinicId: ctx.clinicId, actorId: null, actorName: `API «${ctx.keyName}»`, module: "datos", action: "api_read", entityType: "ApiKey", entityId: ctx.keyId, summary: `API «${ctx.keyName}»: ${route} (${count} registro${count === 1 ? "" : "s"})` },
        req,
      );
      if (body instanceof CsvBody) return new NextResponse(body.text, { headers: { ...HEADERS, "Content-Type": "text/csv; charset=utf-8" } });
      return NextResponse.json(body, { headers: HEADERS });
    } catch (error) {
      if (error instanceof ApiAuthError) return NextResponse.json({ error: { code: error.code, message: error.message } }, { status: error.status, headers: HEADERS });
      await reportError(error, { source: "api", route, status: 500 });
      return NextResponse.json({ error: { code: "server_error", message: "Error inesperado. Ya quedó registrado." } }, { status: 500, headers: HEADERS });
    }
  };
}

/** Paginación por id: ?limit=1..200 (100 por omisión) y ?cursor=<último id recibido>. */
export function pageParams(url: URL) {
  const raw = url.searchParams.get("limit");
  const limit = raw === null ? 100 : Number(raw);
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw new ApiInputError("limit debe ser un entero entre 1 y 200.");
  const cursor = url.searchParams.get("cursor");
  if (cursor !== null && !/^[A-Za-z0-9_-]{1,40}$/.test(cursor)) throw new ApiInputError("cursor no es válido.");
  return { limit, cursor };
}

export function isoParam(url: URL, name: string): Date | null {
  const v = url.searchParams.get(name);
  if (v === null) return null;
  const d = new Date(v);
  if (!/^\d{4}-\d{2}-\d{2}/.test(v) || Number.isNaN(d.getTime())) throw new ApiInputError(`${name} debe ser una fecha ISO 8601 (por ejemplo 2026-12-14T00:00:00-03:00).`);
  return d;
}

export function page<T extends { id: string }>(rows: T[], limit: number) {
  const more = rows.length > limit;
  const data = more ? rows.slice(0, limit) : rows;
  return { data, nextCursor: more ? data[data.length - 1].id : null };
}
