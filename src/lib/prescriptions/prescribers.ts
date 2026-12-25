/**
 * Quién puede recetar medicamentos, según su profesión: médicos, dentistas y matronas (Código Sanitario). Si la
 * profesión no está anotada, no se bloquea a nadie: se pide completarla. (D-283: validar con asesoría legal.)
 */
export type PrescriberStatus = "yes" | "no" | "unknown";

type ProfileLike = { specialty?: string | null; profession?: { slug?: string | null; name?: string | null } | null } | null | undefined;

const YES = new Set(["medico", "psiquiatra", "odontologo", "dentista", "matron", "matrona"]);
const NO = new Set(["enfermero", "kinesiologo", "nutricionista", "psicologo", "psicopedagogo", "trabajador-social", "terapeuta-ocupacional", "fonoaudiologo", "podologo"]);

const plain = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function prescriberStatus(profile: ProfileLike): PrescriberStatus {
  const slug = profile?.profession?.slug ?? "";
  if (YES.has(slug)) return "yes";
  if (NO.has(slug)) return "no";
  const text = plain(`${profile?.profession?.name ?? ""} ${profile?.specialty ?? ""}`);
  if (/\bmedic[oa]\b|medicina|psiquiatr|dermatolog|ginecolog|obstetr|pediatr|cardiolog|cirujan|traumatolog|neurolog|internista|odontolog|dentista|\bmatron/.test(text)) return "yes";
  if (/enfermer|kinesiolog|nutricionista|psicolog|psicopedagog|trabajador[a]? social|terapeuta ocupacional|terapia ocupacional|fonoaudiolog|podolog|cosmetolog|masoterap|tecnic/.test(text)) return "no";
  return "unknown";
}
