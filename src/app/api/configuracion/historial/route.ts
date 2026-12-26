import { chileDateString } from "@/lib/chileTime";
import { NextResponse } from "next/server";
import { AUDIT_MODULES, type AuditModule } from "@/lib/audit/catalog";
import { requireClinicSession } from "@/server/auth/requireSession";
import { AuditService } from "@/server/audit/AuditService";
import { auditActors, exportAuditCsv, listAudit, type AuditFilters } from "@/server/audit/AuditTimeline";
import { clinicalCryptoStatus } from "@/server/security/clinicalCanary";
import { mapErrorToHttpStatus } from "@/server/fhir/r4/response";

export const dynamic = "force-dynamic";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Historial de actividades de la sede (Configuración → Historial). Solo administración.
 * GET ?usuario=&modulo=&accion=&desde=&hasta=&q=&seguridad=1&offset=  → filas
 * GET ...&formato=csv → archivo CSV (queda registrado como exportación)
 * No hay PUT, PATCH ni DELETE: el historial no se edita ni se borra desde la app.
 */
export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    if (session.role !== "ADMIN" && !session.isSuperAdmin) {
      return NextResponse.json({ ok: false, error: "Solo la administración puede ver el historial." }, { status: 403 });
    }
    const url = new URL(req.url);
    const p = (k: string) => url.searchParams.get(k)?.trim() || null;
    const modulo = p("modulo");
    const filters: AuditFilters = {
      actorId: p("usuario"),
      module: modulo && (AUDIT_MODULES as readonly string[]).includes(modulo) ? (modulo as AuditModule) : null,
      action: p("accion"),
      from: p("desde") && DATE.test(p("desde")!) ? p("desde") : null,
      to: p("hasta") && DATE.test(p("hasta")!) ? p("hasta") : null,
      q: p("q")?.slice(0, 100) ?? null,
      securityOnly: p("seguridad") === "1",
    };

    if (p("formato") === "csv") {
      const { csv, count } = await exportAuditCsv(session.clinicId, filters);
      await AuditService.record(
        { clinicId: session.clinicId, actorId: session.userId, module: "datos", action: "export", security: true, entityType: "historial", summary: `Exportó el historial de actividades (${count} ${count === 1 ? "fila" : "filas"})` },
        req
      );
      const day = chileDateString(new Date());
      return new NextResponse(csv, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="historial-${day}.csv"`,
          "Cache-Control": "no-store",
        },
      });
    }

    const offset = Math.max(0, Math.min(100_000, Number(p("offset") ?? 0) || 0));
    const [page, actors] = await Promise.all([
      listAudit(session.clinicId, filters, { limit: 50, offset }),
      offset === 0 ? auditActors(session.clinicId) : Promise.resolve(null),
    ]);
    return NextResponse.json({ ok: true, rows: page.rows, hasMore: page.hasMore, actors, keyStatus: await clinicalCryptoStatus().catch(() => "missing" as const) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "No se pudo cargar el historial.";
    const status = mapErrorToHttpStatus(message);
    console.error("Error en el historial de actividades:", error);
    return NextResponse.json({ ok: false, error: message }, { status: status === 400 ? 500 : status });
  }
}
