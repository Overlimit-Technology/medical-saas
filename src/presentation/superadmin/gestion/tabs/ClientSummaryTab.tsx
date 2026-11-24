"use client";

import type { ClientProfileDto } from "@/server/super-admin/gestion/dto";
import { ProgressBar } from "../../SuperAdminPrimitives";
import { clp, num } from "../../dashboard/format";
import { btnGhost } from "../../dashboard/ui";
import { InfoList, Panel } from "../GestionUi";
import {
  AI_RULE_LABEL,
  PAYMENT_METHOD_LABEL,
  aiBarTone,
  chileDate,
  chileDateTime,
  formatPct,
  formatTokens,
  formatUsd,
} from "../labels";

function nextChargeText(p: ClientProfileDto) {
  const c = p.clinic;
  if (c.status === "EN_PRUEBA") return c.trialEndsAt ? `Fin de prueba: ${chileDate(c.trialEndsAt)}` : "En prueba";
  const next = p.subscription.nextCharge;
  if (!next) return "—";
  const overdue = next.daysOverdue !== null && next.daysOverdue > 0;
  return (
    <span className={overdue ? "text-warning" : ""}>
      {chileDate(next.dueDate)}
      {overdue ? ` · vencido hace ${next.daysOverdue} ${next.daysOverdue === 1 ? "día" : "días"}` : ""}
      {next.projected ? " · estimado" : ""}
    </span>
  );
}

function aiRuleText(ai: ClientProfileDto["ai"]) {
  if (ai.paused) return "La IA de este cliente está pausada a mano: sus llamadas de IA se rechazan hasta reanudarla.";
  if (ai.quota === null) return "Sin cuota mensual: la IA no se limita.";
  const where = ai.pct === null ? "" : `Al ${formatPct(ai.pct)} de la cuota. `;
  if (ai.rule === "PAUSAR") return `${where}Al llegar al 100 % la IA se pausa hasta el próximo ciclo o hasta ampliar la cuota.`;
  if (ai.rule === "COBRAR_EXCESO") return `${where}Al pasar la cuota la IA sigue y el exceso queda marcado (no se cobra nada automáticamente).`;
  return `${where}Al llegar a la cuota solo se avisa: la IA sigue funcionando.`;
}

export default function ClientSummaryTab({ profile, onAdjustAi }: { profile: ClientProfileDto; onAdjustAi: () => void }) {
  const { subscription: s, usage: u, ai } = profile;
  const last = s.lastPayment;
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Panel title="Suscripción">
        <InfoList
          items={[
            { label: "Plan", value: s.plan.name ?? "Sin plan" },
            { label: "Precio mensual", value: s.monthlyPrice !== null ? clp(s.monthlyPrice) : "—" },
            { label: profile.clinic.status === "EN_PRUEBA" ? "Prueba" : "Próximo cobro", value: nextChargeText(profile) },
            { label: "Forma de pago", value: profile.clinic.billingMethod ? PAYMENT_METHOD_LABEL[profile.clinic.billingMethod] : "—" },
            {
              label: "Último pago",
              value: last ? (
                <span>
                  {chileDate(last.paidAt, false)} · {clp(last.amount)}
                  <span className={`block text-xs ${s.upToDate ? "text-success" : "text-warning"}`}>
                    {s.upToDate ? "Al día" : "Con cobros vencidos"}
                  </span>
                </span>
              ) : (
                <span className={s.upToDate ? "" : "text-warning"}>{s.upToDate ? "Sin pagos registrados" : "Con cobros vencidos"}</span>
              ),
            },
            ...(profile.clinic.billingDay ? [{ label: "Día de cobro", value: `Día ${profile.clinic.billingDay} de cada mes` }] : []),
            ...(profile.clinic.graceUntil ? [{ label: "Activo hasta", value: chileDate(profile.clinic.graceUntil) }] : []),
          ]}
        />
      </Panel>

      <Panel title="Uso de la plataforma">
        <InfoList
          items={[
            {
              label: "Usuarios",
              value: (
                <span className={u.maxUsers !== null && u.activeUsers > u.maxUsers ? "text-warning" : ""}>
                  {u.maxUsers !== null ? `${u.activeUsers} de ${u.maxUsers}` : `${u.activeUsers} (sin límite)`}
                </span>
              ),
            },
            { label: "Pacientes", value: num(u.patients) },
            { label: "Citas este mes", value: num(u.appointmentsThisMonth) },
            { label: "Último acceso", value: u.lastAccessAt ? chileDateTime(u.lastAccessAt) : "Nunca" },
          ]}
        />
      </Panel>

      <Panel title="IA este mes">
        <p className="text-3xl font-bold leading-none text-ink">
          {formatTokens(ai.usedTokens)}
          <span className="ml-1 text-sm font-medium text-ink-2">
            {ai.quota !== null ? `de ${formatTokens(ai.quota)} tokens` : "tokens"}
          </span>
        </p>
        {ai.quota !== null && (
          <div className="mt-3" aria-hidden="true">
            <ProgressBar value={ai.pct ?? 0} tone={aiBarTone(ai.pct)} />
          </div>
        )}
        <p className="mt-3 text-sm text-ink-2">{aiRuleText(ai)}</p>
        <p className="mt-2 text-xs text-ink-3">
          Regla: {AI_RULE_LABEL[ai.rule]}
          {ai.ruleIsDefault ? " (global)" : " (propia)"} · Costo estimado: {formatUsd(ai.estimatedCostUsd)}
          {ai.overageTokens > 0 ? ` · Exceso: ${formatTokens(ai.overageTokens)}` : ""}
        </p>
        <button type="button" className={`${btnGhost} mt-4`} onClick={onAdjustAi}>
          Ajustar cuota
        </button>
      </Panel>
    </div>
  );
}
