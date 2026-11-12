"use client";

import type { TemplateOption } from "./ClinicalRecordsViewModel";

type Props = {
  templates: TemplateOption[];
  onSelect: (templateId: string) => void;
};

export default function TemplateSelector({ templates, onSelect }: Props) {
  if (templates.length === 0) {
    return (
      <p className="text-sm text-ink-3">No hay plantillas disponibles.</p>
    );
  }

  return (
    <div className="flex flex-wrap gap-2">
      {templates.map((t) => (
        <button
          key={t.id}
          type="button"
          onClick={() => onSelect(t.id)}
          className="rounded-full border border-line px-3.5 py-1.5 text-sm font-medium text-ink-2 transition-colors hover:border-line hover:bg-surface-2 hover:text-ink"
        >
          + {t.name}
        </button>
      ))}
    </div>
  );
}
