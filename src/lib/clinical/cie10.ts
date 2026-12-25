/**
 * Diagnósticos frecuentes en atención ambulatoria, con el nombre que se usa a diario y su código de la CIE-10 (OMS).
 * Es una lista corta a propósito: el diagnóstico siempre se puede escribir libre y lo que cada profesional repite se
 * suma solo a sus sugerencias. Formato: código|nombre|otras formas de buscarlo.
 */
const LIST = `
A08.4|Gastroenteritis viral|infeccion intestinal viral
A09|Gastroenteritis aguda|diarrea infecciosa gastro
A46|Erisipela|
A60.0|Herpes genital|
A63.0|Condilomas anogenitales|verrugas genitales vph
B00.1|Herpes labial|herpes simple
B01.9|Varicela|peste cristal
B02.9|Herpes zóster|culebrilla
B07|Verrugas virales|verruga vulgar plantar
B08.1|Molusco contagioso|
B08.4|Enfermedad mano, pie y boca|
B34.9|Infección viral no especificada|cuadro viral
B35.0|Tiña del cuero cabelludo|hongos cabeza
B35.1|Onicomicosis|hongos en las uñas tiña ungueal
B35.3|Tiña del pie|pie de atleta hongos
B35.4|Tiña del cuerpo|hongos piel
B35.6|Tiña inguinal|hongos ingle
B36.0|Pitiriasis versicolor|
B37.0|Candidiasis oral|algorra hongos boca
B37.3|Candidiasis vulvovaginal|hongos vaginales
B80|Oxiuros|enterobiasis pidulles
B82.9|Parasitosis intestinal|parasitos
B85.0|Pediculosis del cuero cabelludo|piojos
B86|Sarna|escabiosis
D17.9|Lipoma|
D22.9|Nevo melanocítico|lunar
D25.9|Mioma uterino|leiomioma
D50.9|Anemia por falta de hierro|ferropenica ferropriva
D64.9|Anemia no especificada|
E03.9|Hipotiroidismo|
E04.1|Nódulo tiroideo|
E05.9|Hipertiroidismo|tirotoxicosis
E06.3|Tiroiditis de Hashimoto|autoinmune
E10.9|Diabetes tipo 1|dm1 mellitus
E11.9|Diabetes tipo 2|dm2 mellitus
E16.2|Hipoglicemia|
E28.2|Síndrome de ovario poliquístico|sop
E46|Desnutrición|
E53.8|Déficit de vitamina B12|
E55.9|Déficit de vitamina D|
E66.9|Obesidad|sobrepeso
E78.0|Hipercolesterolemia|colesterol alto
E78.1|Hipertrigliceridemia|trigliceridos altos
E78.2|Hiperlipidemia mixta|colesterol trigliceridos
E78.5|Dislipidemia|colesterol
E79.0|Hiperuricemia|acido urico alto
E86|Deshidratación|
F10.2|Dependencia del alcohol|alcoholismo
F17.2|Dependencia del tabaco|tabaquismo
F20.9|Esquizofrenia|
F31.9|Trastorno bipolar|
F32.0|Episodio depresivo leve|depresion
F32.1|Episodio depresivo moderado|depresion
F32.2|Episodio depresivo grave sin síntomas psicóticos|depresion severa
F32.9|Episodio depresivo no especificado|depresion
F33.9|Trastorno depresivo recurrente|depresion
F34.1|Distimia|
F40.1|Fobia social|ansiedad social
F40.2|Fobia específica|
F41.0|Trastorno de pánico|crisis de panico
F41.1|Trastorno de ansiedad generalizada|tag
F41.2|Trastorno mixto ansioso depresivo|ansiedad depresion
F41.9|Trastorno de ansiedad no especificado|
F42.9|Trastorno obsesivo compulsivo|toc
F43.0|Reacción a estrés agudo|
F43.1|Trastorno de estrés postraumático|tept
F43.2|Trastorno de adaptación|adaptativo
F45.9|Trastorno somatomorfo|somatizacion
F50.0|Anorexia nerviosa|
F50.2|Bulimia nerviosa|
F50.9|Trastorno de la conducta alimentaria|tca
F51.0|Insomnio no orgánico|
F60.3|Trastorno de personalidad emocionalmente inestable|limite borderline
F80.0|Trastorno específico de la pronunciación|dislalia
F80.1|Trastorno del lenguaje expresivo|tel
F80.2|Trastorno del lenguaje receptivo|
F81.0|Trastorno específico de la lectura|dislexia
F84.0|Autismo|tea espectro autista
F84.5|Síndrome de Asperger|
F90.0|Trastorno por déficit de atención e hiperactividad|tdah tda
F98.0|Enuresis no orgánica|
F98.5|Tartamudez|disfluencia
G20|Enfermedad de Parkinson|
G30.9|Enfermedad de Alzheimer|demencia
G35|Esclerosis múltiple|
G40.9|Epilepsia|
G43.0|Migraña sin aura|jaqueca
G43.1|Migraña con aura|jaqueca
G43.9|Migraña|jaqueca
G44.2|Cefalea tensional|dolor de cabeza
G45.9|Accidente isquémico transitorio|ait tia
G47.0|Insomnio|
G47.3|Apnea del sueño|sahos
G50.0|Neuralgia del trigémino|
G51.0|Parálisis facial periférica|bell
G56.0|Síndrome del túnel carpiano|
G57.1|Meralgia parestésica|
G57.6|Neuroma de Morton|
G62.9|Polineuropatía|
G63.2|Polineuropatía diabética|neuropatia
G80.9|Parálisis cerebral|
G81.9|Hemiplejia|hemiparesia
H00.0|Orzuelo|
H00.1|Chalazión|
H01.0|Blefaritis|
H04.1|Ojo seco|
H10.1|Conjuntivitis alérgica|atopica
H10.9|Conjuntivitis|
H11.0|Pterigión|
H26.9|Catarata|
H40.9|Glaucoma|
H52.0|Hipermetropía|
H52.1|Miopía|
H52.2|Astigmatismo|
H52.4|Presbicia|
H60.9|Otitis externa|
H61.2|Tapón de cerumen|cera oido
H65.9|Otitis media con efusión|serosa
H66.9|Otitis media|
H81.0|Enfermedad de Ménière|
H81.1|Vértigo posicional paroxístico benigno|vppb
H91.1|Presbiacusia|
H91.9|Hipoacusia|perdida auditiva sordera
H93.1|Tinnitus|acufenos zumbido
I10|Hipertensión arterial|hta presion alta
I20.9|Angina de pecho|
I21.9|Infarto agudo al miocardio|iam
I25.9|Cardiopatía isquémica crónica|coronaria
I48|Fibrilación auricular|flutter aleteo
I49.9|Arritmia|
I50.9|Insuficiencia cardíaca|
I63.9|Infarto cerebral|acv isquemico
I64|Accidente cerebrovascular|acv ave
I69.4|Secuela de accidente cerebrovascular|acv ave
I73.9|Enfermedad arterial periférica|vascular
I80.2|Trombosis venosa profunda|tvp
I83.9|Várices de extremidades inferiores|venas
I87.2|Insuficiencia venosa crónica|
I89.0|Linfedema|
I95.1|Hipotensión ortostática|
J00|Resfrío común|rinofaringitis resfriado
J01.9|Sinusitis aguda|
J02.0|Faringitis estreptocócica|
J02.9|Faringitis aguda|dolor de garganta
J03.9|Amigdalitis aguda|
J04.0|Laringitis aguda|
J05.0|Laringitis obstructiva|crup
J06.9|Infección respiratoria alta|vias respiratorias superiores
J11.1|Influenza|gripe
J18.9|Neumonía|
J20.9|Bronquitis aguda|
J21.9|Bronquiolitis aguda|
J30.4|Rinitis alérgica|
J32.9|Sinusitis crónica|
J34.2|Desviación del tabique nasal|septum
J35.0|Amigdalitis crónica|
J44.9|Enfermedad pulmonar obstructiva crónica|epoc
J45.9|Asma|
K01.1|Diente impactado|muela del juicio incluida
K02.1|Caries de la dentina|
K02.9|Caries dental|
K03.6|Sarro dental|depositos tartaro
K04.0|Pulpitis|
K04.1|Necrosis pulpar|
K04.7|Absceso periapical|dental
K05.0|Gingivitis aguda|
K05.1|Gingivitis crónica|
K05.3|Periodontitis crónica|
K07.4|Maloclusión|mordida
K07.6|Trastorno de la articulación temporomandibular|atm mandibula
K08.1|Pérdida de dientes|edentulismo
K12.0|Aftas bucales recurrentes|estomatitis aftosa
K21.0|Reflujo gastroesofágico con esofagitis|erge
K21.9|Reflujo gastroesofágico|erge
K25.9|Úlcera gástrica|
K29.7|Gastritis|
K30|Dispepsia|indigestion
K37|Apendicitis|
K40.9|Hernia inguinal|
K42.9|Hernia umbilical|
K44.9|Hernia hiatal|diafragmatica
K52.9|Colitis no infecciosa|gastroenteritis
K57.9|Enfermedad diverticular|diverticulos
K58.0|Colon irritable con diarrea|sii
K58.9|Colon irritable|sii
K59.0|Constipación|estreñimiento
K60.2|Fisura anal|
K64.9|Hemorroides|
K76.0|Hígado graso|esteatosis hepatica
K80.2|Cálculos biliares|colelitiasis vesicula
K90.0|Enfermedad celíaca|gluten
L01.0|Impétigo|
L02.9|Absceso cutáneo|furunculo
L03.9|Celulitis infecciosa|
L05.9|Quiste pilonidal|
L20.9|Dermatitis atópica|eccema
L21.9|Dermatitis seborreica|
L22|Dermatitis del pañal|
L23.9|Dermatitis alérgica de contacto|
L25.9|Dermatitis de contacto|
L30.9|Dermatitis no especificada|eccema
L40.0|Psoriasis vulgar|
L40.9|Psoriasis|
L50.9|Urticaria|ronchas
L57.0|Queratosis actínica|
L60.0|Uña encarnada|onicocriptosis
L63.9|Alopecia areata|
L64.9|Alopecia androgénica|calvicie caida de pelo
L65.0|Efluvio telógeno|caida de pelo
L70.0|Acné vulgar|
L71.9|Rosácea|
L72.0|Quiste epidérmico|
L72.1|Quiste sebáceo|tricodermico
L73.2|Hidradenitis supurativa|
L73.9|Foliculitis|
L80|Vitiligo|
L81.1|Melasma|cloasma manchas
L82|Queratosis seborreica|
L84|Callos y callosidades|
L91.0|Cicatriz hipertrófica o queloide|
L97|Úlcera de pierna|venosa
M06.9|Artritis reumatoide|
M10.9|Gota|
M13.9|Artritis no especificada|
M15.9|Poliartrosis|
M16.9|Artrosis de cadera|coxartrosis
M17.9|Artrosis de rodilla|gonartrosis
M18.9|Artrosis de la base del pulgar|rizartrosis
M19.9|Artrosis no especificada|
M20.1|Hallux valgus|juanete
M20.4|Dedo en martillo|
M21.4|Pie plano|
M22.2|Síndrome patelofemoral|dolor de rodilla
M22.4|Condromalacia rotuliana|
M23.2|Lesión meniscal antigua|menisco
M25.4|Derrame articular|
M25.5|Dolor articular|artralgia rodilla hombro cadera tobillo
M25.6|Rigidez articular|
M32.9|Lupus eritematoso sistémico|
M35.3|Polimialgia reumática|
M40.2|Cifosis|
M41.9|Escoliosis|
M43.1|Espondilolistesis|
M45|Espondilitis anquilosante|
M47.9|Espondilosis|artrosis columna
M48.0|Estenosis espinal|raquiestenosis
M50.1|Hernia cervical con radiculopatía|disco
M51.1|Hernia lumbar con radiculopatía|disco ciatica
M51.2|Hernia discal|lumbar disco
M53.1|Síndrome cervicobraquial|
M54.1|Radiculopatía|
M54.2|Cervicalgia|dolor de cuello cervical torticolis
M54.3|Ciática|
M54.4|Lumbociática|lumbago con ciatica
M54.5|Lumbago|dolor lumbar espalda baja lumbalgia
M54.6|Dolor dorsal|espalda alta dorsalgia
M54.9|Dorsalgia no especificada|dolor de espalda
M62.5|Atrofia muscular|
M62.6|Distensión muscular|
M65.3|Dedo en gatillo|
M65.4|Tenosinovitis de De Quervain|
M65.9|Sinovitis y tenosinovitis|
M67.4|Ganglión|quiste muñeca
M70.2|Bursitis del codo|olecranon
M70.6|Bursitis trocantérea|cadera
M71.2|Quiste de Baker|popliteo
M72.0|Enfermedad de Dupuytren|
M72.2|Fascitis plantar|
M75.0|Hombro congelado|capsulitis adhesiva
M75.1|Síndrome del manguito rotador|hombro
M75.2|Tendinitis bicipital|hombro biceps
M75.3|Tendinitis calcificante del hombro|
M75.4|Pinzamiento subacromial|hombro impingement
M75.5|Bursitis del hombro|
M76.0|Tendinitis glútea|
M76.3|Síndrome de la banda iliotibial|
M76.5|Tendinitis rotuliana|rodilla del saltador
M76.6|Tendinitis aquiliana|aquiles
M77.0|Epicondilitis medial|codo de golfista epitrocleitis
M77.1|Epicondilitis lateral|codo de tenista
M77.3|Espolón calcáneo|
M77.4|Metatarsalgia|
M79.1|Mialgia|dolor muscular miofascial
M79.2|Neuralgia|neuritis
M79.6|Dolor en una extremidad|brazo pierna
M79.7|Fibromialgia|
M81.9|Osteoporosis|
M84.3|Fractura por estrés|
M92.5|Osgood-Schlatter|
N10|Pielonefritis aguda|
N18.9|Enfermedad renal crónica|erc
N20.0|Cálculo renal|litiasis
N20.1|Cálculo ureteral|litiasis
N23|Cólico renal|
N30.0|Cistitis aguda|
N39.0|Infección urinaria|itu
N39.3|Incontinencia urinaria de esfuerzo|
N40|Hiperplasia de próstata|prostata
N41.0|Prostatitis aguda|
N41.1|Prostatitis crónica|
N47|Fimosis|parafimosis
N61|Mastitis|
N63|Nódulo mamario|masa mama
N64.4|Mastalgia|dolor de mama
N73.9|Enfermedad inflamatoria pélvica|epi
N76.0|Vaginitis aguda|vulvovaginitis
N80.9|Endometriosis|
N81.1|Cistocele|
N81.9|Prolapso genital|
N83.2|Quiste ovárico|
N91.2|Amenorrea|
N92.0|Menstruación abundante|menorragia
N92.6|Menstruación irregular|
N94.1|Dispareunia|
N94.3|Síndrome premenstrual|
N94.6|Dismenorrea|dolor menstrual
N95.1|Menopausia y climaterio|
N97.9|Infertilidad femenina|
O13|Hipertensión gestacional|embarazo
O20.0|Amenaza de aborto|embarazo
O21.0|Hiperemesis gravídica leve|vomitos embarazo
O24.4|Diabetes gestacional|embarazo
R00.0|Taquicardia|
R00.2|Palpitaciones|
R03.0|Presión elevada sin diagnóstico de hipertensión|
R05|Tos|
R06.0|Disnea|falta de aire
R07.4|Dolor torácico|pecho
R10.4|Dolor abdominal|
R11|Náuseas y vómitos|
R13|Disfagia|dificultad para tragar
R14|Distensión abdominal|gases flatulencia
R20.2|Parestesias|hormigueo
R21|Exantema|erupcion sarpullido
R26.2|Dificultad para caminar|marcha
R31|Hematuria|sangre orina
R32|Incontinencia urinaria|
R42|Mareo|vertigo
R47.0|Afasia|
R47.1|Disartria|
R49.0|Disfonía|ronquera
R50.9|Fiebre|
R51|Cefalea|dolor de cabeza
R52.2|Dolor crónico|
R53|Fatiga|cansancio malestar
R55|Síncope|desmayo
R60.0|Edema localizado|hinchazon
R62.0|Retraso del desarrollo|
R63.4|Baja de peso anormal|
R63.5|Aumento de peso anormal|
R73.0|Alteración de la tolerancia a la glucosa|prediabetes
R73.9|Hiperglicemia|
S06.0|Conmoción cerebral|tec leve
S13.4|Esguince cervical|latigazo
S22.3|Fractura de costilla|
S33.5|Esguince lumbar|
S42.0|Fractura de clavícula|
S42.2|Fractura de húmero proximal|hombro
S43.0|Luxación de hombro|
S43.1|Luxación acromioclavicular|
S46.0|Lesión traumática del manguito rotador|hombro
S52.5|Fractura distal de radio|muñeca colles
S61.0|Herida de dedo de la mano|
S62.0|Fractura de escafoides|muñeca
S62.6|Fractura de dedo de la mano|
S63.5|Esguince de muñeca|
S63.6|Esguince de dedo de la mano|
S72.0|Fractura del cuello del fémur|cadera
S76.3|Lesión de isquiotibiales|desgarro muslo
S80.0|Contusión de rodilla|
S82.0|Fractura de rótula|
S82.6|Fractura del maléolo externo|tobillo
S83.2|Desgarro de menisco|rodilla
S83.4|Esguince de ligamento lateral de rodilla|colateral
S83.5|Lesión de ligamento cruzado|lca rodilla
S83.6|Esguince de rodilla|
S86.0|Lesión del tendón de Aquiles|
S86.1|Desgarro de gemelos|pantorrilla
S92.3|Fractura de metatarsiano|pie
S93.4|Esguince de tobillo|
T14.1|Herida|
T16|Cuerpo extraño en el oído|
T30.0|Quemadura|
T63.4|Picadura de insecto|
T78.4|Alergia no especificada|
T81.4|Infección de herida operatoria|
U07.1|COVID-19|coronavirus
Z00.0|Examen médico general|chequeo control sano
Z00.1|Control de niño sano|
Z01.2|Examen dental|control
Z01.4|Examen ginecológico de rutina|control pap
Z02.7|Emisión de certificado médico|
Z30.0|Consejería en anticoncepción|
Z34.9|Control de embarazo normal|prenatal
Z39.1|Control de lactancia|
Z39.2|Control posparto|puerperio
Z48.0|Curación o retiro de puntos|suturas
Z50.1|Kinesiterapia|rehabilitacion terapia fisica
Z71.3|Consejería en alimentación|dieta
Z76.0|Renovación de receta|
`;

export type Diagnosis = { code: string; name: string };
type Entry = Diagnosis & { words: string[] };

/** Sin tildes ni mayúsculas: se encuentra igual aunque se escriba rápido. */
const clean = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9.]+/g, " ").trim();

export const DIAGNOSES: Entry[] = LIST.trim()
  .split("\n")
  .map((line) => {
    const [code, name, also = ""] = line.split("|");
    return { code, name, words: clean(`${name} ${also} ${code}`).split(" ") };
  });

/**
 * Busca por nombre, por cómo se dice a diario o por código. Cada palabra escrita tiene que calzar con el comienzo de
 * alguna. Primero lo que ese profesional ya usa.
 */
export function searchDiagnoses(query: string, used: Array<{ text: string; code: string }> = [], limit = 7): Diagnosis[] {
  const typed = clean(query).split(" ").filter(Boolean);
  if (!typed.length || typed.join("").length < 2) return [];
  const matches = (words: string[]) => typed.every((t) => words.some((w) => w.startsWith(t)));
  const mine = used.filter((u) => matches(clean(`${u.text} ${u.code}`).split(" "))).map((u) => ({ code: u.code, name: u.text }));
  // Lo que empieza igual que lo escrito va antes que lo que solo lo menciona.
  const rank = (e: Entry) => (clean(e.name).startsWith(typed.join(" ")) ? 0 : e.words[0].startsWith(typed[0]) ? 1 : 2);
  const listed = DIAGNOSES.filter((e) => matches(e.words)).sort((a, b) => rank(a) - rank(b) || a.name.length - b.name.length);
  const seen = new Set<string>();
  return [...mine, ...listed.map(({ code, name }) => ({ code, name }))]
    .filter((d) => {
      const key = clean(d.name);
      return seen.has(key) ? false : (seen.add(key), true);
    })
    .slice(0, limit);
}
