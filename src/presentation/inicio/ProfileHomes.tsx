"use client";

import { Calculator, Download, Flame, MessageSquareText, ReceiptText, TrendingUp, UserPlus, Users, Wallet } from "lucide-react";
import { Badge, Button, Card, CardHeader, KpiCard, formatCLP } from "@/presentation/ui";
import type { InicioData } from "@/server/inicio/InicioService";

type Secretary = Extract<InicioData, { role: "SECRETARY" }>;
type Finance = NonNullable<Secretary["finance"]>;
type Comercial = NonNullable<Secretary["comercial"]>;

/** Inicio "Finanzas" (perfil Contador, sesión 8): ingresos, cobros, liquidación del mes pasado, boletas y exportaciones. */
export function FinanceHome({ f, pendingCount }: { f: Finance; pendingCount: number }) {
  const p = f.payouts;
  return (
    <>
      <section aria-label="Indicadores" className="zs-stagger grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div style={{ ["--i" as string]: 0 }}><KpiCard highlight label="Ingresos de hoy" value={f.kpis.incomeToday.value} previous={f.kpis.incomeToday.previous} comparisonLabel="vs mismo día semana pasada" format={formatCLP} icon={Wallet} /></div>
        <div style={{ ["--i" as string]: 1 }}><KpiCard label="Ingresos del mes" value={f.kpis.incomeMonth.value} previous={f.kpis.incomeMonth.previous} comparisonLabel="vs mismos días del mes pasado" format={formatCLP} icon={TrendingUp} /></div>
        <div style={{ ["--i" as string]: 2 }}><KpiCard label="Por cobrar ahora" value={pendingCount} lowerIsBetter icon={ReceiptText} onClick={() => window.location.assign("/caja")} /></div>
        <div style={{ ["--i" as string]: 3 }}><KpiCard label={`Boletas de ${p.monthLabel} por pagar`} value={p.invoicesOpen} lowerIsBetter icon={Calculator} onClick={() => window.location.assign("/liquidaciones")} /></div>
      </section>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title={`Liquidación de ${p.monthLabel}`} description={`${p.sessions} atenciones cerradas el mes pasado.`} />
          <div className="mt-3 flex flex-wrap items-center gap-3">
            {p.closed ? <Badge tone="success" dot>Cerrada y avisada</Badge> : p.sessions ? <Badge tone="warning" dot>Por cerrar</Badge> : <Badge tone="neutral">Sin atenciones</Badge>}
            <Button size="sm" icon={Calculator} onClick={() => window.location.assign("/liquidaciones")}>{p.closed ? "Ver boletas" : p.sessions ? "Revisar y cerrar" : "Ver liquidaciones"}</Button>
          </div>
        </Card>
        <Card>
          <CardHeader title="Exportaciones" description="Para la contabilidad." />
          <ul className="mt-3 flex flex-col gap-2 text-sm">
            <li><Button size="sm" variant="secondary" icon={Download} onClick={() => window.location.assign("/liquidaciones")}>Liquidaciones a Excel</Button></li>
            <li><Button size="sm" variant="secondary" icon={Wallet} onClick={() => window.location.assign("/caja/historial")}>Caja por día (historial anterior)</Button></li>
            <li><Button size="sm" variant="secondary" icon={TrendingUp} onClick={() => window.location.assign("/reportes")}>Reportes del período</Button></li>
          </ul>
        </Card>
      </div>
    </>
  );
}

/** Inicio "Comercial" (perfil Marketing, sesión 8): interesados y mensajes. */
export function ComercialHome({ c }: { c: Comercial }) {
  return (
    <>
      <section aria-label="Indicadores" className="zs-stagger grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div style={{ ["--i" as string]: 0 }}><KpiCard highlight label="Calientes por responder" value={c.hot} icon={Flame} onClick={() => window.location.assign("/crm/interesados")} /></div>
        <div style={{ ["--i" as string]: 1 }}><KpiCard label="Nuevos esta semana" value={c.newWeek} icon={UserPlus} /></div>
        <div style={{ ["--i" as string]: 2 }}><KpiCard label="Seguimientos para hoy" value={c.followUps} icon={Users} /></div>
        <div style={{ ["--i" as string]: 3 }}><KpiCard label="Interesados activos" value={c.active} icon={Users} /></div>
      </section>
      <div className="flex flex-wrap gap-2">
        <Button icon={UserPlus} onClick={() => window.location.assign("/crm/interesados")}>Abrir Interesados</Button>
        <Button variant="secondary" icon={MessageSquareText} onClick={() => window.location.assign("/crm/conversaciones")}>Mensajes</Button>
      </div>
    </>
  );
}
