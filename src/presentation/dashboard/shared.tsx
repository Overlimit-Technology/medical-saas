import { TrendingUp, type LucideIcon } from "lucide-react";

export const STATUS_LABELS: Record<string, string> = {
  SCHEDULED: "Agendada",
  CONFIRMED: "Confirmada",
  COMPLETED: "Completada",
  CANCELLED: "Cancelada",
  NO_SHOW: "No asistio",
};

export const STATUS_COLORS: Record<string, string> = {
  SCHEDULED: "bg-accent-soft text-accent-strong",
  CONFIRMED: "bg-accent-soft text-accent-strong",
  COMPLETED: "bg-[#e8f8f9] text-accent-strong",
  CANCELLED: "bg-surface-2 text-ink-2",
  NO_SHOW: "bg-danger-soft text-danger",
};

export const PAYMENT_COLORS: Record<string, string> = {
  PAID: "text-accent-strong",
  PENDING: "text-accent-strong",
  WAIVED: "text-ink-3",
};

export function formatCurrency(n: number) {
  return new Intl.NumberFormat("es-CL", {
    style: "currency",
    currency: "CLP",
    maximumFractionDigits: 0,
  }).format(n);
}

export function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString("es-CL", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatPaymentLabel(status: string) {
  if (status === "PAID") return "Pagado";
  if (status === "PENDING") return "Pendiente";
  return "Exento";
}

export function DeltaBadge({
  value,
  positiveClassName = "text-accent-strong",
  negativeClassName = "text-danger",
}: {
  value: string;
  positiveClassName?: string;
  negativeClassName?: string;
}) {
  const positive = value.startsWith("+");
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-xs font-medium ${
        positive ? positiveClassName : negativeClassName
      }`}
    >
      {positive ? <TrendingUp size={12} /> : null}
      {value}
    </span>
  );
}

export function StatCard({
  label,
  value,
  delta,
  icon: Icon,
  iconColor,
  delay,
  highlighted = false,
}: {
  label: string;
  value: string | number;
  delta?: string;
  icon: LucideIcon;
  iconColor: string;
  delay: number;
  highlighted?: boolean;
}) {
  return (
    <div
      className={`animate-card-in rounded-2xl p-5 shadow-sm ${
        highlighted
          ? "border border-accent bg-gradient-to-br from-accent to-accent-strong text-white"
          : "border border-line bg-surface"
      }`}
      style={{ animationDelay: `${delay}ms` }}
    >
      <div className="flex items-center justify-between">
        <p
          className={`text-xs font-medium uppercase tracking-wide ${
            highlighted ? "text-white/80" : "text-ink-2"
          }`}
        >
          {label}
        </p>
        <div
          className={`flex h-8 w-8 items-center justify-center rounded-lg ${
            highlighted ? "bg-white/15 text-white" : iconColor
          }`}
        >
          <Icon size={16} />
        </div>
      </div>
      <p className={`mt-3 text-2xl font-bold ${highlighted ? "text-white" : "text-ink"}`}>
        {value}
      </p>
      {delta ? (
        <div className="mt-1">
          <DeltaBadge
            value={delta}
            positiveClassName={highlighted ? "text-white" : "text-accent-strong"}
            negativeClassName={highlighted ? "text-white/85" : "text-danger"}
          />
          <span className={`ml-1 text-[10px] ${highlighted ? "text-white/70" : "text-ink-3"}`}>
            vs mes anterior
          </span>
        </div>
      ) : null}
    </div>
  );
}

export function SkeletonCard() {
  return <div className="h-32 animate-pulse rounded-2xl bg-surface-2" />;
}

export function SkeletonBlock({ h = "h-64" }: { h?: string }) {
  return <div className={`${h} animate-pulse rounded-2xl bg-surface-2`} />;
}
