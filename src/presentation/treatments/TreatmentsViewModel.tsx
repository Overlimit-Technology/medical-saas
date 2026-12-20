"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AuthRepositoryHttp } from "@/data/auth/AuthRepository";
import { TreatmentsRepositoryHttp } from "@/data/treatments/TreatmentsRepository";
import { GetCurrentSessionUseCase } from "@/domain/auth/usecases/GetCurrentSessionUseCase";
import type { Treatment } from "@/domain/treatments/entities/Treatment";
import {
  DeleteTreatmentUseCase,
  GetTreatmentsUseCase,
  SaveTreatmentUseCase,
} from "@/domain/treatments/usecases/TreatmentsUseCases";

export type { Treatment };

export type FormState = {
  name: string;
  price: string;
  fonasaCode: string;
  /** CR04: control cada N días ("" = sin control). */
  controlEveryDays: string;
  /** 3.2: abono al reservar ("" = sin abono). */
  depositMode: "" | "FIXED" | "PERCENT";
  depositValue: string;
};

export type FormErrors = Partial<Record<keyof FormState, string>>;

const EMPTY_FORM: FormState = {
  name: "",
  price: "",
  fonasaCode: "",
  controlEveryDays: "",
  depositMode: "",
  depositValue: "",
};

function validateForm(form: FormState): FormErrors {
  const errors: FormErrors = {};
  if (!form.name.trim()) errors.name = "Nombre obligatorio.";
  if (!form.price.trim()) {
    errors.price = "Precio obligatorio.";
  } else {
    const parsed = Number(form.price);
    if (Number.isNaN(parsed)) {
      errors.price = "Precio inválido.";
    } else if (parsed < 0) {
      errors.price = "El precio debe ser mayor o igual a 0.";
    }
  }
  if (form.fonasaCode.trim() && !/^\d{7}$/.test(form.fonasaCode.trim())) {
    errors.fonasaCode = "El código Fonasa tiene 7 números.";
  }
  const control = form.controlEveryDays.trim();
  if (control && (!/^\d+$/.test(control) || Number(control) < 1 || Number(control) > 1095)) {
    errors.controlEveryDays = "Escribe un número de días entre 1 y 1095, o déjalo vacío.";
  }
  if (form.depositMode) {
    const v = Number(form.depositValue.trim());
    if (!form.depositValue.trim() || !Number.isInteger(v) || v <= 0) errors.depositValue = "Escribe el monto o el porcentaje del abono.";
    else if (form.depositMode === "PERCENT" && v > 100) errors.depositValue = "El porcentaje va de 1 a 100.";
  }
  return errors;
}

export function formatPrice(value: number) {
  return new Intl.NumberFormat("es-CL", {
    style: "currency",
    currency: "CLP",
    maximumFractionDigits: 0,
  }).format(value);
}

export function useTreatmentsViewModel() {
  const [items, setItems] = useState<Treatment[]>([]);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Treatment | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [errors, setErrors] = useState<FormErrors>({});
  const [role, setRole] = useState<string | null>(null);
  const [roleLoading, setRoleLoading] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Treatment | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const { getCurrentSessionUseCase, getTreatmentsUseCase, saveTreatmentUseCase, deleteTreatmentUseCase } =
    useMemo(() => {
      const authRepo = new AuthRepositoryHttp();
      const repo = new TreatmentsRepositoryHttp();
      return {
        getCurrentSessionUseCase: new GetCurrentSessionUseCase(authRepo),
        getTreatmentsUseCase: new GetTreatmentsUseCase(repo),
        saveTreatmentUseCase: new SaveTreatmentUseCase(repo),
        deleteTreatmentUseCase: new DeleteTreatmentUseCase(repo),
      };
    }, []);

  const filteredItems = useMemo(() => {
    if (!query.trim()) return items;
    const term = query.toLowerCase();
    return items.filter((item) => item.name.toLowerCase().includes(term) || (item.fonasaCode ?? "").includes(term));
  }, [items, query]);

  const totalLabel = `${items.length} tratamiento${items.length === 1 ? "" : "s"}`;

  const headerHint = useMemo(() => {
    if (!query.trim()) return null;
    return `${filteredItems.length} resultado${filteredItems.length === 1 ? "" : "s"} para "${query}"`;
  }, [filteredItems.length, query]);

  const isSubmitDisabled = saving || Object.keys(validateForm(form)).length > 0;

  const loadRole = useCallback(async () => {
    try {
      const session = await getCurrentSessionUseCase.execute();
      setRole(session.role);
    } catch {
      setRole(null);
    } finally {
      setRoleLoading(false);
    }
  }, [getCurrentSessionUseCase]);

  const loadTreatments = useCallback(async () => {
    setLoading(true);
    setApiError(null);
    try {
      setItems(await getTreatmentsUseCase.execute());
    } catch (error) {
      setApiError(error instanceof Error ? error.message : "No se pudieron cargar los tratamientos.");
    } finally {
      setLoading(false);
    }
  }, [getTreatmentsUseCase]);

  useEffect(() => {
    void loadRole();
  }, [loadRole]);

  useEffect(() => {
    if (!successMessage) return;
    const timeout = window.setTimeout(() => setSuccessMessage(null), 2500);
    return () => window.clearTimeout(timeout);
  }, [successMessage]);

  useEffect(() => {
    if (roleLoading) return;
    if (role !== "ADMIN" && role !== "DOCTOR" && role !== "SECRETARY") {
      window.location.assign("/inicio");
      return;
    }
    void loadTreatments();
  }, [loadTreatments, role, roleLoading]);

  const openCreateModal = () => {
    setSelected(null);
    setForm(EMPTY_FORM);
    setErrors({});
    setApiError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (treatment: Treatment) => {
    setSelected(treatment);
    setForm({
      name: treatment.name,
      price: `${treatment.price}`,
      fonasaCode: treatment.fonasaCode ?? "",
      controlEveryDays: treatment.controlEveryDays ? String(treatment.controlEveryDays) : "",
      depositMode: treatment.depositMode === "FIXED" || treatment.depositMode === "PERCENT" ? treatment.depositMode : "",
      depositValue: treatment.depositValue ? String(treatment.depositValue) : "",
    });
    setErrors({});
    setApiError(null);
    setIsModalOpen(true);
  };

  const closeModal = () => {
    setIsModalOpen(false);
    setSelected(null);
    setForm(EMPTY_FORM);
    setErrors({});
    setApiError(null);
  };

  const handleFieldChange = (key: keyof FormState, value: string) => {
    setForm((current) => ({ ...current, [key]: value }));
    if (errors[key]) {
      const next = { ...errors };
      delete next[key];
      setErrors(next);
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const nextErrors = validateForm(form);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSaving(true);
    setApiError(null);

    try {
      await saveTreatmentUseCase.execute({
        id: selected?.id,
        name: form.name.trim(),
        price: Number(form.price),
        fonasaCode: form.fonasaCode.trim() || null,
        controlEveryDays: form.controlEveryDays.trim() ? Number(form.controlEveryDays.trim()) : null,
        depositMode: form.depositMode || null,
        depositValue: form.depositMode ? Number(form.depositValue.trim()) : null,
      });
      const editing = Boolean(selected);
      closeModal();
      setSuccessMessage(editing ? "Tratamiento actualizado." : "Tratamiento creado.");
      await loadTreatments();
    } catch (error) {
      setApiError(error instanceof Error ? error.message : "No se pudo guardar el tratamiento.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleteError(null);
    try {
      await deleteTreatmentUseCase.execute(deleteTarget.id);
      setDeleteTarget(null);
      setDeleteError(null);
      setSuccessMessage("Tratamiento eliminado.");
      await loadTreatments();
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : "No se pudo eliminar el tratamiento.");
    }
  };

  const dismissDeleteModal = () => {
    setDeleteTarget(null);
    setDeleteError(null);
  };

  const hasAccess = role === "ADMIN" || role === "DOCTOR" || role === "SECRETARY";

  return {
    state: {
      items,
      query,
      selected,
      filteredItems,
      form,
      errors,
      roleLoading,
      loading,
      saving,
      apiError,
      successMessage,
      hasAccess,
      isModalOpen,
      deleteTarget,
      deleteError,
      totalLabel,
      headerHint,
      isSubmitDisabled,
    },
    actions: {
      setQuery,
      openCreateModal,
      openEditModal,
      closeModal,
      handleFieldChange,
      handleSubmit,
      handleDelete,
      setDeleteTarget,
      dismissDeleteModal,
    },
  };
}
