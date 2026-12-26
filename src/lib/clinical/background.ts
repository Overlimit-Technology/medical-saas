/** Antecedentes que se preguntan siempre, con las mismas palabras en la consulta y en la sala. «none» es lo que anota «No tiene». */
export const BACKGROUND_FIELDS = [
  { key: "allergies", label: "Alergias", none: "Sin alergias conocidas", placeholder: "Penicilina, látex…" },
  { key: "diseases", label: "Enfermedades", none: "Sin enfermedades crónicas", placeholder: "Hipertensión, diabetes…" },
  { key: "medications", label: "Medicamentos que toma", none: "Sin medicación habitual", placeholder: "Losartán 50 mg cada 24 h…" },
  { key: "surgeries", label: "Cirugías", none: "Sin cirugías", placeholder: "Apendicectomía 2015…" },
  { key: "contraindications", label: "Contraindicaciones", none: "Sin contraindicaciones", placeholder: "Marcapasos, embarazo…" },
] as const;

/** Lo que hay que saber antes de tocar a alguien: se muestra y se anota también en la sala. */
export type AlertKey = "allergies" | "contraindications";
export const ALERT_FIELDS = BACKGROUND_FIELDS.filter((f): f is Extract<(typeof BACKGROUND_FIELDS)[number], { key: AlertKey }> => f.key === "allergies" || f.key === "contraindications");
