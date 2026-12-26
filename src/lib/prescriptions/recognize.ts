import { VADEMECUM, type DrugControl, type VademecumEntry } from "./vademecum";

/**
 * Reconoce qué medicamento es aunque el nombre traiga la dosis, la forma, una marca o un error de tipeo, para revisar
 * alergias y receta retenida o cheque. Regla de fondo: lo que no se reconoce se dice, nunca se da por revisado.
 *
 * Orden: nombre exacto (vademécum, sinónimos y marcas) → terminación internacional del principio activo («-cilina»,
 * «cef-», «-floxacino»…) → parecido con un solo error de tipeo, que se pregunta y no se asume.
 */

/** Minúsculas, sin tildes ni signos: sirve para buscar y comparar nombres. */
export function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9ñ ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export type DrugFacts = {
  /** Principios activos reconocidos, con su nombre legible. */
  ingredients: string[];
  /** Grupos del vademécum a los que pertenece (Penicilinas, AINE…). */
  families: string[];
  control: DrugControl | null;
  /** La parte del nombre que no se reconoció. null = se reconoció todo. */
  unknown: string | null;
  /** El nombre parece tener un error de tipeo: «¿Quisiste decir Amoxicilina?». */
  suggestion: string | null;
  /** Se sabe el grupo pero no está en el vademécum: el tipo de receta hay que confirmarlo. */
  unsure: boolean;
};

type Drug = { ingredient: string; families: string[]; control: DrugControl | null };
type Phrase = { words: string[]; drugs: Drug[] };
type Token = { w: string; sep: boolean; depth: number };

/** Palabras del nombre que no identifican un medicamento: formas, vías, dosis y adornos de la caja. */
const FILLER = new Set(
  ("comprimido comprimidos tableta tabletas capsula capsulas jarabe suspension solucion gotas gota ampolla ampollas frasco frascos sobre sobres crema gel " +
    "unguento pomada locion champu colirio spray inhalador supositorio supositorios ovulo ovulos parche parches lapiz polvo granulado efervescente " +
    "masticable masticables dispersable bucodispersable sublingual recubierto recubiertos recubierta cubierta enterica enterico pelicula liberacion " +
    "prolongada retard forte infantil pediatrico pediatrica adulto adultos nino ninos lactante lactantes oral topico topica nasal oftalmico oftalmica " +
    "otico otica vaginal rectal inyectable intramuscular endovenoso endovenosa subcutanea capilar dosis cada hora horas unidad unidades gramo gramos " +
    "generico generica bioequivalente laboratorio caja blister para uso aplicador azucar libre").split(" "),
);

/** Palabras comunes a muchos nombres: solas no identifican un medicamento ni una alergia. */
export const STOP = new Set(
  ("alergia alergias alergico alergica a al la el los las de del y o no sin con por refiere conocidas conocida niega medicamentos medicamento farmacos " +
    "acido sulfato carbonato cloruro sodio potasio bromuro vitamina insulina solucion fisiologica nasal oral lagrimas artificiales hialuronato " +
    "micronizada emergencia anticoncepcion probiotico liberacion prolongada").split(" "),
);

/** Otros nombres del mismo medicamento: sinónimos y marcas de composición conocida. Lo demás sale del registro del ISP. */
const ALIASES: Record<string, string[]> = {
  acetaminofen: ["Paracetamol"], acetaminofeno: ["Paracetamol"], panadol: ["Paracetamol"], tylenol: ["Paracetamol"], kitadol: ["Paracetamol"],
  dipirona: ["Metamizol"], novalgina: ["Metamizol"],
  aspirina: ["Ácido acetilsalicílico"], cardioaspirina: ["Ácido acetilsalicílico"], aas: ["Ácido acetilsalicílico"], acetilsalicilico: ["Ácido acetilsalicílico"],
  advil: ["Ibuprofeno"], motrin: ["Ibuprofeno"], nurofen: ["Ibuprofeno"], actron: ["Ibuprofeno"], ibuprofen: ["Ibuprofeno"],
  naprosyn: ["Naproxeno"], aleve: ["Naproxeno"], apronax: ["Naproxeno"], profenid: ["Ketoprofeno"], voltaren: ["Diclofenaco"], cataflam: ["Diclofenaco"],
  celebra: ["Celecoxib"], celebrex: ["Celecoxib"], arcoxia: ["Etoricoxib"], mobic: ["Meloxicam"], mobex: ["Meloxicam"],
  tramal: ["Tramadol"], zaldiar: ["Tramadol", "Paracetamol"], oxycontin: ["Oxicodona"], lyrica: ["Pregabalina"], neurontin: ["Gabapentina"],
  augmentin: ["Amoxicilina con ácido clavulánico"], clavinex: ["Amoxicilina con ácido clavulánico"], ambilan: ["Amoxicilina con ácido clavulánico"], clavulin: ["Amoxicilina con ácido clavulánico"],
  zithromax: ["Azitromicina"], zitromax: ["Azitromicina"], klaricid: ["Claritromicina"], ciproxin: ["Ciprofloxacino"], baycip: ["Ciprofloxacino"], tavanic: ["Levofloxacino"],
  bactrim: ["Cotrimoxazol (sulfametoxazol con trimetoprima)"], bactrimel: ["Cotrimoxazol (sulfametoxazol con trimetoprima)"], septrin: ["Cotrimoxazol (sulfametoxazol con trimetoprima)"],
  flagyl: ["Metronidazol"], diflucan: ["Fluconazol"], cozaar: ["Losartán"], lipitor: ["Atorvastatina"], crestor: ["Rosuvastatina"], plavix: ["Clopidogrel"], xarelto: ["Rivaroxabán"],
  coumadin: ["Warfarina"], neosintrom: ["Acenocumarol"], sintrom: ["Acenocumarol"], glucophage: ["Metformina"], januvia: ["Sitagliptina"], jardiance: ["Empagliflozina"], lantus: ["Insulina glargina"], eutirox: ["Levotiroxina"],
  losec: ["Omeprazol"], nexium: ["Esomeprazol"], buscapina: ["Butilescopolamina"], ventolin: ["Salbutamol"], symbicort: ["Budesonida con formoterol"], singulair: ["Montelukast"],
  claritin: ["Loratadina"], clarityne: ["Loratadina"], zyrtec: ["Cetirizina"], xyzal: ["Levocetirizina"], aerius: ["Desloratadina"],
  zoloft: ["Sertralina"], altruline: ["Sertralina"], prozac: ["Fluoxetina"], lexapro: ["Escitalopram"], seroxat: ["Paroxetina"], seroquel: ["Quetiapina"], risperdal: ["Risperidona"], abilify: ["Aripiprazol"],
  rivotril: ["Clonazepam"], ravotril: ["Clonazepam"], xanax: ["Alprazolam"], ativan: ["Lorazepam"], valium: ["Diazepam"], stilnox: ["Zolpidem"], ambien: ["Zolpidem"],
  ritalin: ["Metilfenidato"], ritalina: ["Metilfenidato"], concerta: ["Metilfenidato"],
  lamictal: ["Lamotrigina"], keppra: ["Levetiracetam"], tegretol: ["Carbamazepina"], tegretal: ["Carbamazepina"], topamax: ["Topiramato"],
  viagra: ["Sildenafil"], cialis: ["Tadalafilo"], roaccutan: ["Isotretinoína"], roacutan: ["Isotretinoína"],
};

/** Componentes que van junto a otro medicamento, o nombres generales que sí dicen qué es. */
const PARTNERS: Array<[string, string, string[]]> = [
  ["acido clavulanico", "Ácido clavulánico", []], ["clavulanico", "Ácido clavulánico", []], ["clavulanato", "Ácido clavulánico", []],
  ["codeina", "Codeína", ["Opioides"]], ["formoterol", "Formoterol", []], ["trimetoprima", "Trimetoprima", []], ["trimetoprim", "Trimetoprima", []],
  ["etinilestradiol", "Etinilestradiol", []], ["vitamina d", "Vitamina D", []], ["vitamina c", "Vitamina C", []], ["acido ascorbico", "Vitamina C", []], ["insulina", "Insulina", []], ["cafeina", "Cafeína", []],
];

/** Principios activos de uso común que no están en el vademécum base, sin receta especial ni grupo con alergia cruzada. */
const KNOWN =
  ("duloxetina|desvenlafaxina|bupropion|citalopram|olanzapina|litio|candesartan|telmisartan|irbesartan|olmesartan|metoprolol|nebivolol|diltiazem|verapamilo|clortalidona|indapamida|doxazosina|" +
    "simvastatina|pitavastatina|ezetimiba|fenofibrato|gemfibrozilo|apixaban|dabigatran|glimepirida|gliclazida|linagliptina|vildagliptina|dapagliflozina|semaglutida|liraglutida|" +
    "beclometasona|ciclesonida|salmeterol|tiotropio|bilastina|ebastina|rupatadina|ketotifeno|carbocisteina|bromhexina|metilprednisolona|deflazacort|triamcinolona|" +
    "ranitidina|sucralfato|pargeverina|mosaprida|itoprida|mesalazina|dutasterida|solifenacina|tolterodina|mirabegron|letrozol|clomifeno|drospirenona|dienogest|medroxiprogesterona|estradiol|" +
    "itraconazol|sertaconazol|ciclopirox|nitazoxanida|praziquantel|pirantel|oseltamivir|ivermectina|biotina|zinc|calcitriol|hidroxicloroquina|metotrexato|leflunomida|alendronato|ibandronato|" +
    "ergotamina|propinoxato|betahistina|dimenhidrinato|cinarizina|flunarizina|memantina|donepezilo|levodopa|pramipexol").split("|");

/** Terminaciones internacionales (DCI) que dicen a qué grupo pertenece un principio activo. */
const STEMS: Array<[RegExp, string]> = [
  [/cilina$/, "Penicilinas"],
  [/^cef(?!al(ea|eas|ico|ica)$)/, "Cefalosporinas"],
  [/floxacin[ao]?$/, "Quinolonas"],
  [/^sulfa(?!to)/, "Sulfonamidas"],
  [/tromicina$/, "Macrólidos"],
  [/ciclina$/, "Tetraciclinas"],
  [/(profeno|fenaco|oxicam|coxib)$/, "AINE"],
  [/(azepam|azolam|bazam)$/, "Benzodiazepinas"],
  [/nidazol$/, "Nitroimidazoles"],
  // Omeprazol sí, aripiprazol no. Sin `(?<!…)`: Safari anterior a 16.4 no lo entiende y la consulta no abre.
  [/^(?!.*piprazol$).*prazol$/, "Inhibidores de la bomba de protones"],
  [/caina$/, "Anestésicos locales"],
  [/pril$/, "Antihipertensivos (IECA)"],
];
/** Grupos donde todo lo del vademécum se vende con receta retenida. */
const RETAINED = new Set(["Penicilinas", "Cefalosporinas", "Macrólidos", "Quinolonas", "Benzodiazepinas"]);

/** Grupos que se piden evitar aunque el vademécum los ordene en otro: el metamizol se comporta como antiinflamatorio. */
const EXTRA_FAMILIES: Record<string, string[]> = { Metamizol: ["AINE"] };

// ---------------------------------------------------------------- índice de nombres

const drugOf = (e: VademecumEntry): Drug => ({ ingredient: e.name.replace(/\s*\(.*\)$/, ""), families: [e.group, ...(EXTRA_FAMILIES[e.name] ?? [])], control: e.control ?? null });
const QUALIFIER = new Set(["nasal", "oral", "micronizada"]);
const phraseWords = (text: string) => normalize(text).split(" ").filter((w) => w && !/^\d+$/.test(w) && !QUALIFIER.has(w));

const PHRASES: Phrase[] = [];
const byEntry = new Map(VADEMECUM.map((e) => [e.name, e]));
for (const e of VADEMECUM) {
  const drugs = [drugOf(e)];
  const inside = /\((.*)\)/.exec(e.name)?.[1] ?? "";
  for (const text of [e.name.replace(/\s*\(.*\)$/, ""), inside, ...inside.split(" con ")]) {
    const words = phraseWords(text);
    if (words.length) PHRASES.push({ words, drugs });
  }
}
for (const [alias, names] of Object.entries(ALIASES)) PHRASES.push({ words: [alias], drugs: names.map((n) => drugOf(byEntry.get(n)!)) });
for (const [text, ingredient, families] of PARTNERS) PHRASES.push({ words: text.split(" "), drugs: [{ ingredient, families, control: null }] });
for (const name of KNOWN) PHRASES.push({ words: [name], drugs: [{ ingredient: name[0].toUpperCase() + name.slice(1), families: [], control: null }] });

const byFirstWord = new Map<string, Phrase[]>();
for (const p of PHRASES) byFirstWord.set(p.words[0], [...(byFirstWord.get(p.words[0]) ?? []), p]);
/** Nombres de una sola palabra, para reconocer un error de tipeo. */
const SINGLE = PHRASES.filter((p) => p.words.length === 1 && p.words[0].length >= 6);

// ---------------------------------------------------------------- lectura de un texto

function tokensOf(text: string): Token[] {
  const out: Token[] = [];
  let depth = 0;
  for (const piece of text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().match(/[a-z0-9]+|[+/,;&()]/g) ?? []) {
    if (piece === "(") depth += 1;
    out.push({ w: piece, sep: /^[+/,;&()]$/.test(piece) || piece === "con" || piece === "y" || piece === "mas", depth });
    if (piece === ")") depth = Math.max(0, depth - 1);
  }
  return out;
}

/** Nombres conocidos que aparecen en el texto. El más largo gana: «amoxicilina con ácido clavulánico» no cuenta además como «amoxicilina». */
function exactMatches(tokens: Token[]): Array<{ at: number; length: number; drugs: Drug[] }> {
  const found: Array<{ at: number; length: number; drugs: Drug[] }> = [];
  tokens.forEach((t, at) => {
    for (const p of byFirstWord.get(t.w) ?? []) {
      const ok = p.words.every((w, k) => {
        const token = tokens[at + k];
        return token && (w === "con" ? token.sep && token.w !== "(" && token.w !== ")" : token.w === w);
      });
      if (ok) found.push({ at, length: p.words.length, drugs: p.drugs });
    }
  });
  found.sort((a, b) => b.length - a.length || a.at - b.at);
  const used = new Set<number>();
  return found.filter((m) => {
    const span = Array.from({ length: m.length }, (_, k) => m.at + k);
    if (span.some((i) => used.has(i))) return false;
    span.forEach((i) => used.add(i));
    return true;
  });
}

const stemFamily = (word: string) => (word.length >= 6 ? STEMS.find(([re]) => re.test(word))?.[1] ?? null : null);

/** true si hay un solo error de tipeo entre dos palabras: una letra de más, de menos, cambiada o dos vecinas al revés. */
export function oneTypoAway(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i += 1;
  const rest = (s: string, from: number) => s.slice(from);
  if (a.length === b.length) return rest(a, i + 1) === rest(b, i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && rest(a, i + 2) === rest(b, i + 2));
  return a.length > b.length ? rest(a, i + 1) === rest(b, i) : rest(a, i) === rest(b, i + 1);
}

const isMeaningful = (w: string) => w.length >= 4 && /^[a-z]+$/.test(w) && !FILLER.has(w) && !STOP.has(w);
const uniq = (list: string[]) => Array.from(new Set(list));
const strictest = (list: Array<DrugControl | null>): DrugControl | null => (list.includes("cheque") ? "cheque" : list.includes("retenida") ? "retenida" : null);

/** Lo que se sabe de un medicamento a partir de su nombre, tal como lo escribió el profesional. */
export function drugFacts(name: string): DrugFacts {
  const tokens = tokensOf(name);
  const used = new Set<number>();
  const drugs: Drug[] = [];
  let unsure = false;
  for (const m of exactMatches(tokens)) {
    for (let k = 0; k < m.length; k += 1) used.add(m.at + k);
    drugs.push(...m.drugs);
  }
  tokens.forEach((t, i) => {
    if (used.has(i) || t.sep) return;
    const family = stemFamily(t.w);
    if (!family) return;
    used.add(i);
    unsure = true;
    drugs.push({ ingredient: t.w[0].toUpperCase() + t.w.slice(1), families: [family], control: RETAINED.has(family) ? "retenida" : null });
  });

  // Un error de tipeo se pregunta, pero mientras tanto se avisa como si fuera ese medicamento.
  let suggestion: string | null = null;
  let typo: string | null = null;
  tokens.forEach((t, i) => {
    if (used.has(i) || t.sep || t.w.length < 6 || !isMeaningful(t.w)) return;
    const near = SINGLE.filter((p) => oneTypoAway(t.w, p.words[0]));
    if (!near.length) return;
    used.add(i);
    typo = typo ?? t.w;
    suggestion = suggestion ?? near[0].drugs[0].ingredient;
    drugs.push(...near.flatMap((p) => p.drugs));
  });

  // Por partes («paracetamol + clorzoxazona»): cada una tiene que decir algo conocido.
  const parts: Array<{ words: string[]; known: boolean; depth: number }> = [{ words: [], known: false, depth: 0 }];
  tokens.forEach((t, i) => {
    if (t.sep && !used.has(i)) {
      parts.push({ words: [], known: false, depth: t.w === ")" ? 0 : t.depth });
      return;
    }
    const part = parts[parts.length - 1];
    if (used.has(i)) part.known = true;
    else if (isMeaningful(t.w)) part.words.push(t.w);
  });
  let unknown: string | null = null;
  if (!drugs.length) unknown = name.trim();
  else if (typo) unknown = typo;
  else {
    // Una marca explicada entre paréntesis, o un comentario entre paréntesis, no es algo sin revisar.
    const depths = new Set(parts.filter((p) => p.known).map((p) => (p.depth ? 1 : 0)));
    const missing = parts.find((p) => !p.known && p.words.length && depths.has(p.depth ? 1 : 0));
    unknown = missing ? missing.words.join(" ") : null;
  }
  return {
    ingredients: uniq(drugs.map((d) => d.ingredient)),
    families: uniq(drugs.flatMap((d) => d.families)),
    control: strictest(drugs.map((d) => d.control)),
    unknown,
    suggestion,
    unsure,
  };
}

/** Suma lo que dice el registro del ISP (marca → principio activo y condición de venta) a lo que se leyó en el nombre. */
export function withCatalog(facts: DrugFacts, rows: Array<{ activeIngredient: string; saleCondition: string }>): DrugFacts {
  if (!rows.length) return facts;
  const inner = rows.map((r) => drugFacts(r.activeIngredient));
  const sale = rows.map((r) => (r.saleCondition === "CHEQUE" ? "cheque" : r.saleCondition === "RETENIDA" ? "retenida" : null) as DrugControl | null);
  return {
    ingredients: uniq([...facts.ingredients, ...inner.flatMap((f) => f.ingredients), ...rows.map((r) => r.activeIngredient)]),
    families: uniq([...facts.families, ...inner.flatMap((f) => f.families)]),
    control: strictest([facts.control, ...sale, ...inner.map((f) => f.control)]),
    // El registro oficial dice qué tiene: queda revisado.
    unknown: null,
    suggestion: null,
    unsure: rows.every((r) => r.saleCondition === "DESCONOCIDA"),
  };
}

/** Marcas y sinónimos que empiezan con lo escrito: «ravo» → «Ravotril (Clonazepam)». */
export function searchAliases(q: string, limit = 5): Array<{ name: string; entry: VademecumEntry }> {
  const needle = normalize(q);
  if (needle.length < 3) return [];
  return Object.entries(ALIASES)
    .filter(([alias]) => alias.startsWith(needle))
    .slice(0, limit)
    .map(([alias, names]) => ({ name: `${alias[0].toUpperCase()}${alias.slice(1)} (${names.map((n) => n.replace(/\s*\(.*\)$/, "")).join(" + ")})`, entry: byEntry.get(names[0])! }));
}

// ---------------------------------------------------------------- alergias

/** Palabras de una alergia que apuntan a un grupo completo (en singular). */
const FAMILY_WORDS: Record<string, string[]> = {
  pnc: ["Penicilinas"], penicilinico: ["Penicilinas"], penicilina: ["Penicilinas"], betalactamico: ["Penicilinas", "Cefalosporinas"], cefalosporina: ["Cefalosporinas"],
  sulfa: ["Sulfonamidas"], sulfamida: ["Sulfonamidas"], sulfonamida: ["Sulfonamidas"], macrolido: ["Macrólidos"], quinolona: ["Quinolonas"], fluoroquinolona: ["Quinolonas"], tetraciclina: ["Tetraciclinas"],
  aine: ["AINE"], antiinflamatorio: ["AINE"], inflamatorio: ["AINE"], salicilato: ["AINE"], opioide: ["Opioides"], opiaceo: ["Opioides"],
  benzodiazepina: ["Benzodiazepinas"], benzodiacepina: ["Benzodiazepinas"], ieca: ["Antihipertensivos (IECA)"], anestesia: ["Anestésicos locales"], anestesico: ["Anestésicos locales"],
};
/** Grupos donde ser alérgico a uno obliga a mirar los demás. */
const CROSS_REACTIVE = new Set(["Penicilinas", "Cefalosporinas", "Sulfonamidas", "Macrólidos", "Quinolonas", "Tetraciclinas", "Nitroimidazoles", "AINE", "Opioides", "Benzodiazepinas", "Antihipertensivos (IECA)", "Anestésicos locales", "Inhibidores de la bomba de protones"]);
/** Grupos distintos con posible reacción cruzada. */
const RELATED: Record<string, string> = { Penicilinas: "Cefalosporinas", Cefalosporinas: "Penicilinas" };

type Target = { word: string; families: string[]; ingredients: string[] };

const singular = (w: string) => (w.length > 4 && w.endsWith("s") ? w.slice(0, -1) : w);

/** A qué es alérgica la persona, según lo que se escribió (con sus errores de tipeo). */
function allergyTargets(text: string): Target[] {
  const tokens = tokensOf(text);
  const out: Target[] = [];
  const used = new Set<number>();
  for (const m of exactMatches(tokens)) {
    const word = tokens.slice(m.at, m.at + m.length).map((t) => t.w).join(" ");
    for (let k = 0; k < m.length; k += 1) used.add(m.at + k);
    // Solo el grupo propio: ser alérgico al metamizol no obliga a evitar todos los antiinflamatorios.
    out.push({ word, families: m.drugs.map((d) => d.families[0]).filter((f) => f && CROSS_REACTIVE.has(f)), ingredients: m.drugs.map((d) => d.ingredient) });
  }
  tokens.forEach((t, i) => {
    if (used.has(i) || t.sep) return;
    const w = singular(t.w);
    const exact = FAMILY_WORDS[w] ?? (stemFamily(w) ? [stemFamily(w)!] : null);
    if (exact) return void out.push({ word: t.w, families: exact, ingredients: [] });
    if (w.length < 6 || STOP.has(t.w)) {
      if (t.w.length >= 4 && !STOP.has(t.w)) out.push({ word: t.w, families: [], ingredients: [] });
      return;
    }
    const familyKey = Object.keys(FAMILY_WORDS).find((k) => k.length >= 6 && oneTypoAway(w, k));
    const near = familyKey ? [] : SINGLE.filter((p) => oneTypoAway(w, p.words[0]));
    out.push({
      word: t.w,
      families: familyKey ? FAMILY_WORDS[familyKey] : uniq(near.flatMap((p) => p.drugs.map((d) => d.families[0]))).filter((f) => f && CROSS_REACTIVE.has(f)),
      ingredients: near.flatMap((p) => p.drugs.map((d) => d.ingredient)),
    });
  });
  return out;
}

const NOTHING = new Set("no niega sin ninguna ninguno alergia alergias alergica alergico conocida conocidas refiere tiene presenta registra a al la el de del ni que sepa momento hasta fecha medicamento medicamentos farmaco farmacos alimento alimentos nada".split(" "));

/** «Sin alergias conocidas», «Niega», «No refiere»…: se preguntó y no hay. */
export function saysNoAllergies(text: string): boolean {
  const words = normalize(text).split(" ").filter(Boolean);
  return words.length > 0 && /^(no|niega|sin|ningun[ao]|nada)$/.test(words[0]) && words.every((w) => NOTHING.has(w));
}

export type RxWarning = {
  /** Medicamento tal como se escribió. */
  item: string;
  reason: string;
  /** allergy = posible alergia; unknown = no se pudo revisar. */
  kind: "allergy" | "unknown";
  /** El mismo nombre, con el error de tipeo corregido. */
  suggestion?: string | null;
};

/** «amoxicilna 500 mg» → «Amoxicilina 500 mg». */
export function correctedName(name: string, ingredient: string): string {
  const target = normalize(ingredient).split(" ")[0];
  const parts = name.trim().split(/(\s+)/);
  const at = parts.findIndex((w) => oneTypoAway(normalize(w), target));
  if (at < 0) return ingredient;
  parts[at] = ingredient;
  return parts.join("");
}

/** Por qué este medicamento choca con las alergias registradas (null si no choca con lo que sabemos). */
function allergyReason(name: string, facts: DrugFacts, targets: Target[]): string | null {
  const words = uniq([name, ...facts.ingredients].flatMap((n) => normalize(n).split(" "))).filter((w) => w.length >= 4 && !STOP.has(w) && !FILLER.has(w));
  for (const t of targets) {
    const typed = t.word.split(" ").filter((w) => w.length >= 4 && !STOP.has(w) && !FILLER.has(w));
    if (t.ingredients.some((i) => facts.ingredients.includes(i)) || typed.some((w) => words.some((n) => n.startsWith(w) || w.startsWith(n)))) return `Alergia registrada: «${t.word}».`;
  }
  for (const t of targets) {
    const family = t.families.find((f) => facts.families.includes(f));
    if (family) return `Es del grupo ${family} y hay alergia registrada a «${t.word}».`;
  }
  for (const t of targets) {
    const near = t.families.find((f) => RELATED[f] && facts.families.includes(RELATED[f]));
    if (near) return `Es del grupo ${RELATED[near]} y hay alergia registrada a «${t.word}»: puede haber reacción cruzada.`;
  }
  return null;
}

/**
 * Cruza las alergias escritas en la ficha con los medicamentos: por nombre, por grupo (p. ej. «penicilina» avisa en
 * amoxicilina) y por grupos parecidos. Lo que no se reconoce también se avisa. Es una ayuda, no un filtro: el
 * profesional confirma y queda registrado.
 */
export function allergyWarnings(items: Array<{ name: string }>, allergiesText: string | null | undefined, factsOf: (name: string) => DrugFacts = drugFacts): RxWarning[] {
  const text = (allergiesText ?? "").trim();
  if (!text || saysNoAllergies(text)) return [];
  const targets = allergyTargets(text);
  return items.flatMap((item): RxWarning[] => {
    const facts = factsOf(item.name);
    const reason = allergyReason(item.name, facts, targets);
    if (reason) return [{ item: item.name, reason, kind: "allergy" }];
    if (!facts.unknown) return [];
    if (facts.suggestion) return [{ item: item.name, reason: `¿Quisiste decir ${facts.suggestion}? Con este nombre no pudimos revisar alergias.`, kind: "unknown", suggestion: correctedName(item.name, facts.suggestion) }];
    const whole = normalize(facts.unknown) === normalize(item.name);
    return [{ item: item.name, reason: whole ? "No pudimos revisar alergias: no está en la lista de medicamentos." : `No pudimos revisar alergias: no reconocemos «${facts.unknown}».`, kind: "unknown" }];
  });
}

/** Medicamentos con alergia registrada que aparecen dentro de un texto libre (p. ej. las indicaciones). */
export function allergyMentions(text: string, allergiesText: string | null | undefined): RxWarning[] {
  const allergies = (allergiesText ?? "").trim();
  if (!text.trim() || !allergies || saysNoAllergies(allergies)) return [];
  const targets = allergyTargets(allergies);
  const tokens = tokensOf(text);
  const names = exactMatches(tokens).map((m) => tokens.slice(m.at, m.at + m.length).map((t) => t.w).join(" "));
  tokens.forEach((t) => {
    if (!t.sep && stemFamily(t.w) && !FAMILY_WORDS[singular(t.w)]) names.push(t.w);
  });
  return uniq(names).flatMap((name): RxWarning[] => {
    const reason = allergyReason(name, drugFacts(name), targets);
    return reason ? [{ item: name, reason, kind: "allergy" }] : [];
  });
}
