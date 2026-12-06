/** Formas de pedir atención en los comentarios. La entrada ya está en minúsculas y sin tildes. */
const BOOKING_KEYWORDS = new Set([
  "hora", "horas", "cita", "citas", "turno", "turnos", "cupo", "cupos", "agenda", "agendar",
  "agendamiento", "reserva", "reservas", "reservar", "reservacion", "disponibilidad",
]);

export function isBookingKeyword(word: string): boolean {
  return BOOKING_KEYWORDS.has(word);
}

const SLOT_WORDS = new Set([
  "hora", "horas", "ora", "oras", "hra", "hras", "hroa", "hroas", "hoar", "ohra", "horra", "horita", "horitas", "orita", "oritas",
  "cita", "citas", "sita", "sitas", "turno", "turnos", "cupo", "cupos",
]);

const BOOKING_ACTIONS = [
  "agenda", "agendar", "agendamiento", "agendarme", "agendarla", "agendarle", "agendo", "agendan",
  "agendame", "agendes", "agendenme", "agendemos", "agendamos", "reserva", "reservar", "reservas", "reservacion",
  "reservarme", "reservarla", "reservame", "reservo", "reservan", "reservamos", "disponibilidad",
];

// Una letra omitida, agregada, cambiada o transpuesta. Solo se aplica a términos suficientemente largos.
function withinOneEdit(left: string, right: string): boolean {
  if (Math.abs(left.length - right.length) > 1) return false;
  let i = 0;
  while (i < left.length && left[i] === right[i]) i++;
  if (i === left.length || i === right.length) return true;
  if (left.length < right.length) return left.slice(i) === right.slice(i + 1);
  if (left.length > right.length) return left.slice(i + 1) === right.slice(i);
  if (left.slice(i + 1) === right.slice(i + 1)) return true;
  return left[i] === right[i + 1] && left[i + 1] === right[i] && left.slice(i + 2) === right.slice(i + 2);
}

// Unión acotada de palabras que suelen quedar pegadas al escribir desde el celular.
const greeting = "(?:hola|ola|buenas)?";
const interest = "(?:quiero|kiero|qiero|kero|quisiera|necesito|nesesito|puedo|gustaria)";
const requestPrefix = "(?:como(?:puedo|se)?|(?:me)?" + interest + "|(?:me)?(?:dan|darian)|tienen|tendran|quedan|hay)?";
const slot = "(?:hor(?:a|ita)s?|oras?|hras?|citas?|turnos?|cupos?)";
const joinedRequest = new RegExp("^" + greeting + requestPrefix + "(?:pedir|sacar|tomar|reservar|agendar)?(?:una?|la|las)?"
  + "(?:" + slot + "|a[gj]endar(?:me)?|reser[bv]ar(?:me)?)(?:disponibles?|libres?|porfa|porfavor)?$");

const INDIRECT_REQUESTS = [
  /\b(?:me (?:quiero|kiero|puedo)|me (?:pueden|podrian)|quisiera|quiero|kiero|necesito|puedo|gustaria) (?:atenderme|atender|(?:una? )?(?:atencion|consulta))\b/,
  /\b(?:tienen|hay|quedan?) (?:algo |(?:algun |un )?espacio )?(?:libre|disponible)s?\b/,
  /\b(?:tienen|hay|tendran|queda) (?:algo |(?:algun |un )?espacio )?(?:pa|para) (?:el )?(?:hoy|manana|lunes|martes|miercoles|jueves|viernes|sabado|domingo)\b/,
  /\b(?:cuando|cuando me) (?:tienen|hay|queda) (?:algun |un )?(?:espacio|cupo)\b/,
  /\b(?:quisiera|quiero|kiero|necesito|me interesa(?:ria)?|me gustaria) (?:pedir |tomar )?una (?:evaluacion|consulta|atencion)\b/,
  /\b(?:quiero|kiero|necesito|pedir|sacar|reservar|agendar) (?:una? |1 )?(?:hr|hrs)\b/,
];

const OTHER_MEANINGS = [
  /\b(?:que|q|ke) (?:h?ora es|h?oras? (?:abren|cierran|empiezan|terminan|atienden|es|empieza|termina|abre|cierra))\b/g,
  /\b(?:h?oras?|horario) (?:de (?:atencion|apertura|cierre|espera|trabajo|almuerzo|colacion)|de la (?:tarde|manana|noche))\b/g,
  /\b(?:hace|duro|dura|demora|espere) (?:\w+ ){0,2}h?oras?\b/g,
  /\bcuantas? h?oras? (?:dura|tarda|demora)\w*\b/g,
  /\ba (?:que|q|ke) h?ora (?:hay que|debo|tengo que) (?:llegar|estar|salir)\b/g,
  /\b(?:agenda de (?:papel|cuero)|turnos? de (?:noche|trabajo))\b/g,
  /\b(?:cita (?:textual|bibliografica)|reserva (?:natural|nacional)|agenda (?:politica|cultural)|ora por)\b/g,
];

function isBookingAction(word: string): boolean {
  const spelling = word.replace(/^h(?=a[gj]end)/, "").replace(/^aj(?=[en])/, "ag").replace(/^reserb/, "reserv");
  return BOOKING_ACTIONS.some((action) => {
    if (spelling === action) return true;
    if (spelling.length < 5 || action.length < 6) return false;
    // Exige un inicio compatible para que, por ejemplo, «preserva» no se lea como «reserva».
    const compatibleStart = spelling[0] === action[0] || (spelling.length < action.length && spelling[0] === action[1]);
    return compatibleStart && withinOneEdit(spelling, action);
  });
}

// Las expresiones de rechazo se evalúan con el término ya normalizado, incluso si dice «hroa».
const NOT_REQUESTED = [
  /\bno TURNO\b/,
  /\bno (?:me )?(?:den|reserv[ae]n|agenden) (?:una? )?TURNO\b/,
  /\bno (?:me )?(?:quiero|kiero|qiero|kero|necesito|nesesito|deseo|interesa|puedo) (?:(?:que|me|pedir|sacar|tomar|una?|1|mas|otra?) )*TURNO\b/,
  /\b(?:cancelar|anular|cancelo|cancelen|anulen|confirmar|reprogramar|cambiar) (?:(?:me|la|el|las|los|mi|mis|una?|de) )*TURNO\b/,
  /\bya (?:TURNO|(?:tengo|tome|pedi) (?:(?:mi|una?|la) )?TURNO)\b/,
];

export function requestsBooking(clause: string): boolean {
  let body = clause.replace(/([a-z])\1{2,}/g, "$1").replace(/([aeiou])\1+/g, "$1");
  for (const expression of OTHER_MEANINGS) body = body.replace(expression, " ");
  const marked = body.split(/\s+/).map((word) => {
    if (SLOT_WORDS.has(word) || isBookingAction(word) || joinedRequest.test(word)) return "TURNO";
    return word;
  }).join(" ").trim();
  if (!marked || NOT_REQUESTED.some((pattern) => pattern.test(marked))) return false;
  return marked.split(" ").includes("TURNO") || INDIRECT_REQUESTS.some((pattern) => pattern.test(body)) ||
    joinedRequest.test(body.replace(/ /g, ""));
}
