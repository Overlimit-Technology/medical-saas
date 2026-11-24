// Contratos compartidos entre el backend y las pantallas de gestion del super admin.
// Archivo SOLO de tipos: la UI lo importa con `import type`. Ver docs/SUPERADMIN-GESTION.md, seccion 4.
// Montos en CLP entero; fechas en ISO 8601; periodos "YYYY-MM" en hora de Chile.

export type ClientStatus = "ACTIVO" | "EN_PRUEBA" | "PAGO_VENCIDO" | "SUSPENDIDO";
export type ChargeStatus = "PENDING" | "PAID" | "OVERDUE" | "VOID";
export type PaymentMethod = "TRANSFER" | "CARD" | "CASH" | "OTHER";
export type AiQuotaRule = "AVISAR" | "PAUSAR" | "COBRAR_EXCESO";
export type SuspensionReason = "FALTA_PAGO" | "SOLICITUD_CLIENTE" | "USO_INDEBIDO" | "OTRO";
export type BillingStatus = "TRIAL" | "ACTIVE" | "PAST_DUE" | "CANCELED";
export type EmailDeliveryStatus = "ENVIADO" | "SIMULADO" | "FALLIDO";

export type PlanDto = {
  id: string;
  name: string;
  description: string | null;
  monthlyPrice: number;
  maxUsers: number | null;
  aiMonthlyTokenQuota: number | null;
  isActive: boolean;
  clinics: number;
};

export type AiQuotaDto = {
  usedTokens: number;
  quota: number | null;
  pct: number | null;
  rule: AiQuotaRule;
  ruleIsDefault: boolean;
  paused: boolean;
  overrideQuota: number | null;
  level: "ok" | "aviso" | "excedida";
  blocking: boolean;
  overageTokens: number;
  estimatedCostUsd: number | null;
  resetsAt: string;
};

export type NextChargeDto = {
  chargeId: string | null;
  dueDate: string;
  amount: number;
  status: ChargeStatus | null;
  projected: boolean;
  daysOverdue: number | null;
} | null;

export type ClientRowDto = {
  id: string;
  name: string;
  city: string;
  taxId: string | null;
  status: ClientStatus;
  statusLabel: string;
  statusNote: string | null;
  plan: { id: string | null; name: string | null };
  monthlyPrice: number | null;
  users: { active: number; max: number | null };
  trialEndsAt: string | null;
  nextCharge: NextChargeDto;
  ai: { usedTokens: number; quota: number | null; pct: number | null };
};

export type ClientListDto = {
  items: ClientRowDto[];
  total: number;
  page: number;
  pageSize: number;
  counts: { todos: number; activo: number; prueba: number; vencido: number; suspendido: number };
};

export type ClientProfileDto = {
  clinic: {
    id: string;
    name: string;
    city: string;
    taxId: string | null;
    phone: string | null;
    email: string | null;
    isActive: boolean;
    billingStatus: BillingStatus;
    status: ClientStatus;
    statusLabel: string;
    createdAt: string;
    trialEndsAt: string | null;
    subscriptionStartedAt: string | null;
    canceledAt: string | null;
    billingDay: number | null;
    billingMethod: PaymentMethod | null;
    suspension: { at: string; reason: SuspensionReason | null; note: string | null } | null;
    graceUntil: string | null;
  };
  subscription: {
    plan: { id: string | null; name: string | null };
    monthlyPrice: number | null;
    nextCharge: NextChargeDto;
    lastPayment: { paidAt: string; amount: number; method: PaymentMethod } | null;
    upToDate: boolean;
  };
  usage: {
    activeUsers: number;
    maxUsers: number | null;
    patients: number;
    appointmentsThisMonth: number;
    lastAccessAt: string | null;
  };
  ai: AiQuotaDto;
};

export type ChargeRowDto = {
  id: string;
  clinicId: string;
  clinicName: string;
  period: string;
  planName: string | null;
  amount: number;
  paidAmount: number;
  dueDate: string;
  status: ChargeStatus;
  daysOverdue: number | null;
  paidAt: string | null;
  clinicSuspended: boolean;
  lastReminderAt: string | null;
  reminderCount: number;
};

export type PaymentRowDto = {
  id: string;
  chargeId: string | null;
  period: string | null;
  amount: number;
  paidAt: string;
  method: PaymentMethod;
  reference: string | null;
  note: string | null;
  source: string;
  recordedByEmail: string;
  receiptEmailStatus: string | null;
};

export type BillingBoardDto = {
  kpis: {
    collectedThisMonth: number;
    expectedThisMonth: number;
    dueNext7Days: number;
    dueNext7DaysClients: number;
    overdueAmount: number;
    overdueClients: number;
    suspendedForNonPayment: number;
  };
  counts: { todos: number; vencidos: number; proximos: number; pagados: number };
  rows: ChargeRowDto[];
  total: number;
  page: number;
  pageSize: number;
  /** Proximas 6 semanas: saldo PENDING por semana de vencimiento (lo vencido va en kpis.overdueAmount). */
  weekly: { weekStart: string; amount: number }[];
};

export type AiSettingsDto = {
  inputUsdPerMillion: number | null;
  outputUsdPerMillion: number | null;
  defaultRule: AiQuotaRule;
  warnThresholdPct: number;
};

export type AiFeatureUsageDto = {
  feature: string;
  label: string;
  tokens: number;
  pct: number;
  estimatedCostUsd: number | null;
};

export type AiDayUsageDto = { date: string; tokens: number; weekend: boolean };

export type AiUsageBoardDto = {
  month: string;
  kpis: {
    tokens: number;
    tokensPrevMonth: number;
    estimatedCostUsd: number | null;
    clientsOverWarn: number;
    clientsOver95: number;
    avgCostPerClientUsd: number | null;
    clientsWithUsage: number;
  };
  byDay: AiDayUsageDto[];
  byFeature: AiFeatureUsageDto[];
  byClient: {
    clinicId: string;
    name: string;
    plan: string | null;
    tokens: number;
    quota: number | null;
    pct: number | null;
    estimatedCostUsd: number | null;
    mainFeature: string | null;
    rule: AiQuotaRule;
    paused: boolean;
    blocking: boolean;
  }[];
  settings: AiSettingsDto;
};

export type ClientAiUsageDto = {
  month: string;
  quota: AiQuotaDto;
  byFeature: AiFeatureUsageDto[];
  byDay: AiDayUsageDto[];
  blockedCalls: number;
};

export type ModuleRowDto = { key: string; label: string; state: "ACTIVO" | "DESACTIVADO"; source: string };

export type ActivityRowDto = {
  id: string;
  at: string;
  actor: string;
  action: string;
  summary: string;
  note: string | null;
  source: "gestion" | "auditoria" | "acceso";
};

export type RequiresActionReason =
  | "PAGO_VENCIDO"
  | "PRUEBA_TERMINA"
  | "PRUEBA_VENCIDA"
  | "IA_CUOTA"
  | "SUSPENDIDO_IMPAGO"
  | "GRACIA_VENCIDA"
  | "USUARIOS_SOBRE_PLAN";

export type ResumenDto = {
  alerts: { key: "vencidos" | "pruebas" | "ia"; count: number; text: string; href: string }[];
  kpis: {
    activos: number;
    activosDelta: number;
    enPrueba: number;
    pruebasEstaSemana: number;
    mrr: number;
    mrrDeltaPct: number | null;
    vencidoMonto: number;
    vencidoClientes: number;
  };
  /** 6 meses (computeBillingMetrics). */
  mrrSeries: { month: string; mrr: number }[];
  states: { activo: number; prueba: number; vencido: number; suspendido: number };
  requiresAction: {
    clinicId: string;
    name: string;
    reason: RequiresActionReason;
    text: string;
    cta: "REGISTRAR_PAGO" | "VER_CLIENTE" | "AJUSTAR_CUOTA" | "REACTIVAR";
    chargeId?: string;
  }[];
  ai: {
    tokens: number;
    estimatedCostUsd: number | null;
    top: { clinicId: string; name: string; tokens: number; pct: number | null }[];
  };
};
