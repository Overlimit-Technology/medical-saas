"use client";

import { CalendarCheck2, CalendarClock, CalendarDays, Hourglass, UserX, Wallet } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Skel } from "@/presentation/ui/zs";
import { useReception } from "./shared";

/** Indicadores del día: citas, confirmadas, por confirmar, en sala de espera, no vinieron y por cobrar. */
export default function KpisWidget() {
  const { data, status } = useReception();
  if (status === "loading" || !data) return <div className="grid h-full grid-cols-2 gap-3 sm:grid-cols-6">{Array.from({ length: 6 }, (_, i) => <Skel key={i} className="h-full min-h-[64px] rounded-2xl" />)}</div>;
  const k = data.kpis;
  const items: Array<{ label: string; value: number; icon: LucideIcon; href: string; alert?: boolean }> = [
    { label: "Citas de hoy", value: k.total, icon: CalendarDays, href: "/agenda" },
    { label: "Confirmadas", value: k.confirmed, icon: CalendarCheck2, href: "/agenda" },
    { label: "Por confirmar", value: k.unconfirmed, icon: CalendarClock, href: "/agenda", alert: k.unconfirmed > 0 },
    { label: "En sala de espera", value: k.waiting, icon: Hourglass, href: "/agenda" },
    { label: "No vinieron", value: k.noShow, icon: UserX, href: "/agenda", alert: k.noShow > 0 },
    ...(k.toCharge !== null ? [{ label: "Por cobrar", value: k.toCharge, icon: Wallet, href: "/caja", alert: k.toCharge > 0 }] : []),
  ];
  return (
    <div className="grid h-full grid-cols-2 gap-3 [@container(min-width:420px)]:grid-cols-3 [@container(min-width:720px)]:grid-cols-6" style={{ containerType: "inline-size" }}>
      {items.map(({ label, value, icon: Icon, href, alert }) => (
        <a key={label} href={href} className="zs-glass-inner zs-lift flex min-w-0 flex-col justify-between rounded-[16px] px-3.5 py-3">
          <span className="flex items-center gap-1.5 truncate text-[12px] font-medium text-slate-500">
            <Icon className={`h-3.5 w-3.5 shrink-0 ${alert ? "text-[#8a5a0b]" : "text-accent-deep"}`} strokeWidth={2} />
            <span className="truncate">{label}</span>
          </span>
          <b className={`font-display text-[28px] font-bold leading-none tracking-[-1px] tabular-nums ${alert ? "text-[#8a5a0b]" : "text-slate-900"}`}>{value}</b>
        </a>
      ))}
    </div>
  );
}
