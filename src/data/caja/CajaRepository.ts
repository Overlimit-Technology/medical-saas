import type { Treatment } from "@/domain/treatments/entities/Treatment";
import type { DailyCashItem, DailyCashSummary, PaymentHistoryItem } from "@/domain/caja/entities/Caja";
import type { CajaRepository } from "@/domain/caja/repositories/CajaRepository";

type CrmResponse = {
  ok: boolean;
  items?: Treatment[] | PaymentHistoryItem[] | DailyCashItem[];
  summary?: DailyCashSummary | null;
  error?: string;
};

export class CajaRepositoryHttp implements CajaRepository {
  async getCrmTreatments(): Promise<Treatment[]> {
    const res = await fetch("/api/caja/tratamientos");
    const data = (await res.json().catch(() => null)) as CrmResponse | null;

    if (!res.ok || !data?.ok) {
      throw new Error(data?.error ?? "No se pudieron cargar los tratamientos.");
    }

    return (data.items ?? []) as Treatment[];
  }

  async getPaymentHistory(patientId: string): Promise<PaymentHistoryItem[]> {
    const res = await fetch(`/api/caja/pagos?patientId=${encodeURIComponent(patientId)}`);
    const data = (await res.json().catch(() => null)) as CrmResponse | null;

    if (!res.ok || !data?.ok) {
      throw new Error(data?.error ?? "No se pudo cargar el historial.");
    }

    return (data.items ?? []) as PaymentHistoryItem[];
  }

  async getDailyCash(input: { from: string; to: string }): Promise<{
    summary: DailyCashSummary | null;
    items: DailyCashItem[];
  }> {
    const res = await fetch(
      `/api/caja/resumen?from=${encodeURIComponent(input.from)}&to=${encodeURIComponent(input.to)}`,
      {
        credentials: "include",
        cache: "no-store",
      }
    );
    const data = (await res.json().catch(() => null)) as CrmResponse | null;

    if (!res.ok || !data?.ok) {
      throw new Error(data?.error ?? "No se pudo cargar la caja del día.");
    }

    return {
      summary: data.summary ?? null,
      items: (data.items ?? []) as DailyCashItem[],
    };
  }

  async savePaymentHistory(input: {
    patientId: string;
    treatmentId: string;
    recordedAt?: string;
    performedAt?: string;
    status: "PENDING" | "PAID" | "WAIVED";
    amount?: number;
    notes: string | null;
  }): Promise<void> {
    const res = await fetch("/api/caja/pagos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    const data = (await res.json().catch(() => null)) as CrmResponse | null;

    if (!res.ok || !data?.ok) {
      throw new Error(data?.error ?? "No se pudo registrar el cobro.");
    }
  }

  async createCashMovement(input: {
    type: "INCOME" | "EXPENSE";
    description: string;
    amount: number;
  }): Promise<void> {
    const res = await fetch("/api/caja/movimientos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    const data = (await res.json().catch(() => null)) as CrmResponse | null;

    if (!res.ok || !data?.ok) {
      throw new Error(data?.error ?? "No se pudo registrar el movimiento.");
    }
  }
}
