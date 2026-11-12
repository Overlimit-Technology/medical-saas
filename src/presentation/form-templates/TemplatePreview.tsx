"use client";

import type { TemplateField } from "./FormTemplatesViewModel";
import { TEMPLATE_VARIABLES } from "./FormTemplatesViewModel";

type Props = {
  templateName: string;
  fields: TemplateField[];
  clinicLogo?: string | null;
  includeLogo?: boolean;
  doctorSignatureUrl?: string | null;
};

function getSampleValue(fieldType: string, options?: string | null): string {
  switch (fieldType) {
    case "TEXT":
      return "Lorem ipsum dolor sit amet";
    case "NUMBER":
      return "42";
    case "DATE":
      return "15/03/2024";
    case "SELECT": {
      const opts = (options ?? "")
        .split(",")
        .map((o) => o.trim())
        .filter(Boolean);
      return opts[0] || "Opción seleccionada";
    }
    case "TEXTAREA":
      return "Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam.";
    case "BOOLEAN":
      return "Sí";
    case "VARIABLE":
      return options ? (TEMPLATE_VARIABLES[options] ?? options) : "Variable automática";
    default:
      return "Lorem ipsum";
  }
}

function SignaturePlaceholder({
  label,
  name,
  signatureUrl,
}: {
  label: string;
  name?: string;
  signatureUrl?: string | null;
}) {
  return (
    <div className="flex flex-col items-center gap-1 pt-2">
      {signatureUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={signatureUrl}
          alt={label}
          className="h-12 w-40 border-b border-line object-contain"
        />
      ) : (
        <div className="flex h-12 w-40 items-center justify-center rounded-lg border-2 border-dashed border-line bg-surface-2">
          <span className="text-[10px] text-ink-3">{label}</span>
        </div>
      )}
      {name && <p className="text-[10px] text-ink-2">{name}</p>}
      <p className="text-[9px] text-ink-3">Nombre: ___________________________</p>
      <p className="text-[9px] text-ink-3">Fecha: ____________________________</p>
    </div>
  );
}

export default function TemplatePreview({
  templateName,
  fields,
  clinicLogo,
  includeLogo = true,
  doctorSignatureUrl,
}: Props) {
  const sortedFields = [...fields].sort((a, b) => a.position - b.position);
  const regularFields = sortedFields.filter((f) => f.fieldType !== "SIGNATURE");
  const signatureFields = sortedFields.filter((f) => f.fieldType === "SIGNATURE");

  return (
    <div className="sticky top-0">
      <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-ink-3">
        Vista previa PDF
      </p>
      <div className="rounded-xl border border-line bg-surface-2 p-3">
        <div
          className="rounded-lg bg-surface p-6 shadow-sm"
          style={{ minHeight: "480px" }}
        >
          <div className="flex flex-col justify-between" style={{ minHeight: "460px" }}>
            {/* Content */}
            <div className="space-y-4">
              {includeLogo && (
                <div className="flex justify-center">
                  {clinicLogo ? (
                    <img src={clinicLogo} alt="Logo" className="h-14 max-w-[144px] object-contain" />
                  ) : (
                    <div className="flex h-14 w-36 items-center justify-center rounded-lg border-2 border-dashed border-line bg-surface-2">
                      <span className="text-[10px] text-ink-3">Logo Clínica</span>
                    </div>
                  )}
                </div>
              )}

              <h3 className="text-center text-base font-bold text-ink">
                {templateName}
              </h3>

              <hr className="border-line" />

              <div className="space-y-0.5 text-[11px] text-ink-2">
                <p>
                  <span className="font-semibold text-ink-2">Paciente:</span> Juan Pérez González
                </p>
                <p>
                  <span className="font-semibold text-ink-2">Doctor:</span> Dra. María López Fuentes
                </p>
                <p>
                  <span className="font-semibold text-ink-2">Fecha:</span>{" "}
                  {new Date().toLocaleDateString("es-CL")}
                </p>
              </div>

              <hr className="border-line" />

              <div className="space-y-3">
                {regularFields.map((field, idx) => (
                  <div key={idx}>
                    <p className="text-[9px] font-bold uppercase tracking-wider text-ink-3">
                      {field.label || "Campo sin nombre"}
                    </p>
                    <p className="text-xs text-ink">
                      {getSampleValue(field.fieldType, field.options)}
                    </p>
                  </div>
                ))}
                {regularFields.length === 0 && signatureFields.length === 0 && (
                  <p className="text-[11px] italic text-ink-3">
                    Agrega campos para ver la previsualización
                  </p>
                )}
              </div>
            </div>

            {/* Footer area */}
            <div className="mt-6 space-y-4">
              <hr className="border-line" />

              {signatureFields.length > 0 ? (
                <div className={`flex ${signatureFields.length > 1 ? "justify-around" : "justify-center"} gap-4 pt-2`}>
                  {signatureFields.map((field, idx) => (
                    <SignaturePlaceholder
                      key={idx}
                      label={field.label || (field.options === "doctor" ? "Firma del Profesional" : "Firma del Paciente")}
                      signatureUrl={field.options === "doctor" ? doctorSignatureUrl : null}
                    />
                  ))}
                </div>
              ) : (
                <SignaturePlaceholder
                  label="Firma del Doctor"
                  name="Dra. María López Fuentes"
                  signatureUrl={doctorSignatureUrl}
                />
              )}

              <p className="text-center text-[8px] text-ink-3">
                Generado el {new Date().toLocaleString("es-CL")} — Página 1 de 1
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
