const NAMES: Record<string, string> = { female: "Femenino", f: "Femenino", male: "Masculino", m: "Masculino", other: "Otro", o: "Otro" };

/** El sexo anotado en la ficha, como se lee: las fichas antiguas y las importadas lo traen como «F», «female» o «Femenino». */
export function genderName(value: string | null | undefined): string {
  const text = value?.trim() ?? "";
  return NAMES[text.toLowerCase()] ?? text;
}
