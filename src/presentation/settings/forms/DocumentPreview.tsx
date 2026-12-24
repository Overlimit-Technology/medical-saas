"use client";

import { useMemo, type ReactNode } from "react";
import { TEMPLATE_VARIABLES } from "@/domain/form-templates/entities/FormTemplate";
import { DOCUMENT_VARIABLES, fillBlocks, parseTemplateHtml, type Run } from "@/lib/documents/documentTemplate";
import { cn } from "@/presentation/ui";
import type { ServerField } from "./documents";

const EXAMPLES = Object.fromEntries(DOCUMENT_VARIABLES.map((v) => [v.key, v.example]));
const ANSWER: Record<string, string> = { patient_full_name: "María José Pérez Soto", patient_rut: "12.345.678-5", doctor_full_name: "Dra. Camila Rojas", doctor_specialty: "Kinesiología", appointment_date: "3 de diciembre de 2026", appointment_time: "10:30", clinic_name: "Centro Médico Norte", treatment: "Sesión de kinesiología" };

const Runs = ({ runs }: { runs: Run[] }) => (
  <>
    {runs.map((r, i) => (
      <span key={i} className={cn("whitespace-pre-line", r.bold && "font-bold", r.italic && "italic")}>{r.text}</span>
    ))}
  </>
);

/** Cómo queda el documento impreso, con datos de ejemplo. */
export function DocumentPreview({ title, clinic, logo, html, questions }: { title: string; clinic: string; logo: string | null; html?: string; questions?: ServerField[] }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white px-6 py-6 text-[13.5px] leading-relaxed text-slate-700 shadow-sm max-sm:px-4">
      <div className="flex items-center gap-3 border-b border-slate-200 pb-4">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {logo ? <img src={logo} alt="" className="h-10 max-w-[110px] object-contain" /> : null}
        <p className="font-display text-[15px] font-bold text-slate-900">{clinic || "Tu clínica"}</p>
      </div>
      <p className="mt-4 text-[17px] font-bold text-slate-900">{title || "Sin nombre todavía"}</p>
      <div className="mt-3 flex flex-col gap-2">{html !== undefined ? <TextPreview html={html} /> : <Answers questions={questions ?? []} />}</div>
    </div>
  );
}

function TextPreview({ html }: { html: string }) {
  const blocks = useMemo(() => fillBlocks(parseTemplateHtml(html), EXAMPLES).blocks, [html]);
  return (
    <>
      {blocks.map((b, i): ReactNode => {
        if (b.kind === "pagebreak") return <p key={i} className="my-3 border-t border-dashed border-slate-300 pt-1.5 text-center text-[13px] text-slate-500">Aquí empieza otra página</p>;
        if (b.kind === "table")
          return (
            <table key={i} className="w-full border-collapse text-left">
              <tbody>
                {b.rows.map((row, r) => (
                  <tr key={r}>{row.cells.map((c, k) => (row.header ? <th key={k} className="border border-slate-200 bg-slate-50 px-2 py-1 font-semibold"><Runs runs={c} /></th> : <td key={k} className="border border-slate-200 px-2 py-1 align-top"><Runs runs={c} /></td>))}</tr>
                ))}
              </tbody>
            </table>
          );
        const align = b.align === "center" ? "text-center" : b.align === "right" ? "text-right" : "";
        if (b.kind === "li") return <p key={i} className="flex gap-2" style={{ paddingLeft: 10 + b.depth * 16 }}><span aria-hidden>{b.marker}</span><span className="min-w-0 flex-1"><Runs runs={b.runs} /></span></p>;
        return <p key={i} className={cn(align, "min-h-[1em]", b.kind === "h2" && "mt-2 text-[15.5px] font-bold text-slate-900", b.kind === "h3" && "mt-1.5 text-[14.5px] font-bold text-slate-900")}><Runs runs={b.runs} /></p>;
      })}
    </>
  );
}

const sample = (f: ServerField) => {
  if (f.fieldType === "VARIABLE") return ANSWER[f.options ?? ""] ?? TEMPLATE_VARIABLES[f.options ?? ""] ?? "Se pone solo";
  if (f.fieldType === "SELECT") return (f.options ?? "").split(",")[0]?.trim() || "La que elija";
  if (f.fieldType === "BOOLEAN") return "Sí";
  if (f.fieldType === "NUMBER") return "42";
  if (f.fieldType === "DATE") return "3 de diciembre de 2026";
  return f.fieldType === "TEXTAREA" ? "Lo que escriba el profesional, en varias líneas si hace falta." : "Lo que escriba el profesional";
};

function Answers({ questions }: { questions: ServerField[] }) {
  const signs = questions.filter((q) => q.fieldType === "SIGNATURE");
  const rest = questions.filter((q) => q.fieldType !== "SIGNATURE" && q.label.trim());
  return (
    <>
      {rest.map((q, i) => (
        <p key={i}>
          <span className="font-semibold text-slate-900">{q.label}: </span>
          {sample(q)}
        </p>
      ))}
      <div className="mt-8 flex flex-wrap justify-around gap-6">
        {(signs.length ? signs.map((s) => s.label || (s.options === "doctor" ? "Firma del profesional" : "Firma del paciente")) : ["Firma del profesional"]).map((label, i) => (
          <p key={i} className="w-40 border-t border-slate-400 pt-1.5 text-center text-[13px]">{label}</p>
        ))}
      </div>
    </>
  );
}
