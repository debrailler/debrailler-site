// Result-local suggestions only. Use iOS's sample size, coverage, grade tie
// handling and abstention thresholds. The web has no NLLanguageRecognizer or
// system spellchecker. Use a small, deliberately conservative vocabulary of
// common prose and public signs instead of sending text to a service.
import { tables, translate, chinese } from "./translation.js";

const words = {
  en: "the of and to in is it you that this my your at with as by was be on for he she our me their there are from they or but have an can will all not no when where what how one two first last next page book chapter read braille english please open close push pull exit entrance emergency fire alarm door floor stairs elevator lift up down left right room accessible restroom toilets men women stop station train bus platform street road library office telephone hours welcome hello world information help service name number only do keep out use before after water food danger warning",
  fr: "le la les de du des un une et ou où est ce que dans sur par avec pour au aux pas qui il elle nous ils vous en ma mon son sont se sa ne pour tout comme plus mais sera cette entre vers quand comment premier dernier page livre chapitre lire braille français entrée sortie secours urgence incendie porte ouverte fermé escalier étage ascenseur gauche droite salle toilettes hommes femmes arrêt gare train bus quai rue bibliothèque bureau téléphone bienvenue bonjour monde information informations aide service nom numéro interdit accès accessible attention danger eau avant après",
  de: "der die das den dem des ein eine und oder zu auf mit von im am an in aus für ist sind er sie es wir ihr als was wie kann sich ich nicht auch nach vor über nur bei noch kein wo wenn mein meine hat hier bitte erste seite buch kapitel lesen braille deutsch eingang ausgang notausgang notruf feuer tür aufzug treppe stock etage links rechts raum zimmer toilette toiletten damen herren halt haltestelle bahnhof zug bus gleis straße bibliothek büro telefon willkommen hallo welt information hilfe name nummer geschlossen offen achtung gefahr wasser schule haus",
  es: "el la los las un una unos unas de del al en que es se por para con su como está son lo más no sí yo mi tu sus este esta hay todo sin pero también dónde cómo aquí primera página libro capítulo leer braille español entrada salida emergencia incendio puerta abierto cerrado escalera piso planta ascensor izquierda derecha sala habitación baño mujeres hombres parada estación tren autobús andén calle biblioteca oficina teléfono bienvenido hola mundo información ayuda servicio nombre número sólo prohibido acceso accesible atención peligro agua antes después",
  ru: "на и не что он она как по для из это его её от так но во все мы ты вы их за до при то если есть или только уже из под где когда было который может надо они мой ваш здесь будет чтобы без при ещё очень меня была первый два страница книга глава читать брайль русский вход выход запасной аварийный пожар дверь этаж лестница лифт налево направо комната зал туалет остановка станция поезд автобус трамвай улица библиотека телефон добро пожаловать здравствуйте привет мир информация помощь служба номер открыто закрыто запрещено внимание опасно вода перед после",
};
const vocabulary = new Map(
  Object.entries(words).map(([lang, list]) => [lang, new Set(list.split(" "))]),
);

// A long Cyrillic reading may contain no short dictionary words. A Cyrillic
// rendering alone proves nothing: every table maps the same cells. Require
// distinctive cells *and* a range of familiar letter pairs throughout the text.
const russianPairs = new Set(
  "ст но на ен то ов ни ра во ко ро по ос не ал ли го ре пр ор та те ла ле од ка ть ан ер ол от ет ри до ве ва де ме ло ел ом че ск ит ых ие ес ыл да ил ой ин об ят ий ти тс ях ая кн ми им ог ат ви тр ей ма ег ру со ид ля лу ту ез аз уг бл сы он ча из ед ыв сл ны за ик бо ки се су мо ии мь ав ый нн".split(
    " ",
  ),
);

function russianProse(text) {
  if (/[\u2801-\u28ff]/u.test(text)) return false;
  const letters = text.match(/[а-яё]/gu) ?? [];
  if (letters.length < 40 || new Set(text.match(/[ёйшъыьэюя]/gu)).size < 3) return false;
  const familiar = new Set();
  for (let i = 0; i < text.length - 1; i++) {
    const pair = text.slice(i, i + 2);
    if (russianPairs.has(pair)) familiar.add(pair);
  }
  return familiar.size >= 14;
}

// In longer prose the first words can all be names or specialized terms.
// Count distinct common letter groups as supporting evidence only when we
// also recognize several words. Shared Latin characters alone tell us little.
const triples = {
  en: new Set(
    "the and ing ion ent her for tha nth int ere tio ter est ers ati hat ate all eth hes ver his rea wit are was you hav one ill men ess thi out our but igh ome oul ble ich een ous eve oft ive any not ght ted red ine ell abl ove ort ong tin".split(
      " ",
    ),
  ),
  de: new Set(
    "der die und ein ich sch den nde che ung hen das cht ten gen ber sie end ver mit ist ine ern auf aus für von wie war ren ehr ges ite men rei wer ent ter bei des sta ier ese hin nte ort dem nen kei ben mer ach ers nis hei len ste ies nge".split(
      " ",
    ),
  ),
};

function evidence(text, language) {
  const chars = Array.from(text);
  const letters = chars.filter((c) => /\p{L}/u.test(c)).length;
  if (letters < 8) return 0;
  const coverage = 1 - chars.filter((c) => /[\u2801-\u28ff]/u.test(c)).length / chars.length;
  const known = vocabulary.get(language);
  const tokens = text.match(/\p{L}{2,}/gu) ?? [];
  const first = tokens.slice(0, 4);
  const hits = first.filter((token) => known.has(token));
  const lexical = new Set(hits).size >= 2 ? 0.55 + (0.45 * hits.length) / first.length : 0;
  if (language === "ru" && russianProse(text)) return Math.max(0.85, lexical);
  const groups = triples[language];
  if (groups && letters >= 40 && new Set(tokens.filter((word) => known.has(word))).size >= 2) {
    const recognized = new Set();
    for (let i = 0; i + 2 < text.length; i++) {
      const triple = text.slice(i, i + 3);
      if (groups.has(triple)) recognized.add(triple);
    }
    if (recognized.size >= 5) return coverage * Math.max(lexical, 0.95);
  }
  return coverage * lexical;
}

// An ordered alphabet is useful on literacy worksheets, where isolated letters
// can otherwise look like a string of English whole-word contractions.
function russianAlphabet(text) {
  const alphabet = "абвгдеёжзийклмнопрстуфхцчшщъыьэюя";
  const letters = text.toLowerCase().replace(/\s/gu, "");
  for (let i = 0; i <= alphabet.length - 10; i++)
    if (letters.includes(alphabet.slice(i, i + 10))) return true;
  return false;
}

const wordSigns = new Set(["englishContracted", "frenchContracted"]);

async function candidatesFor(sample, current, urls) {
  const candidates = [];
  // Word signs can turn a list of letters into very convincing prose.
  // Exclude such readings before ranking, so they cannot mask real evidence.
  const isolated = /(?:^|[\s\u2800])(?:[\u2801-\u283f][\s\u2800]+){4}/u.test(sample);
  const seen = new Map();
  for (const table of [current, ...tables.filter((t) => t !== current)]) {
    if (table.language === "zh") continue;
    if (isolated && wordSigns.has(table.id)) continue;
    const reading = await translate(sample, table.id, urls);
    const key = table.language + ":" + reading;
    if (seen.has(key)) {
      seen.get(key).equivalentGrades = true;
      continue;
    }
    const confidence =
      table.language === "ru" && russianAlphabet(reading)
        ? 1
        : evidence(reading.toLowerCase(), table.language);
    const candidate = { id: table.id, confidence, unresolved: /[\u2801-\u28ff]/u.test(reading) };
    // Contracted tables can turn random cells into common words amid symbols.
    // Do not count such a window as independent confirmation of prose.
    if (wordSigns.has(table.id)) {
      const compact = reading.replace(/[\s\u2800]/gu, "");
      candidate.noisy = (compact.match(/\p{L}/gu) ?? []).length < 0.9 * compact.length;
    }
    seen.set(key, candidate);
    if (confidence >= 0.55) candidates.push(candidate);
  }
  for (const [mode, id] of [
    [4, "chinesePinyin"],
    [5, "chineseTwoCellPinyin"],
  ]) {
    const confidence = Number(await chinese(sample, mode, urls));
    if (confidence >= 0.55) candidates.push({ id, confidence });
  }
  return candidates.sort((a, b) => b.confidence - a.confidence);
}

const sampleSize = 80;

async function rankSample(sample, current, urls, minimum = 8) {
  if (/[^\s\u2800-\u283f]/u.test(sample)) return { reason: "unsupported" };
  const cells = sample.match(/[\u2801-\u283f]/gu) ?? [];
  if (cells.length < minimum || new Set(cells).size < 3) return { reason: "short" };
  const [best, second] = await candidatesFor(sample, current, urls);
  if (!best || best.confidence < 0.8)
    return { reason: "uncertain", confidence: best?.confidence, weakId: best?.id };
  if (best.confidence - (second?.confidence ?? 0) < 0.15)
    return { reason: "ambiguous", confidence: best.confidence };
  return best;
}

// A heading or an unusual first paragraph can exhaust the opening sample.
// Check two non-overlapping windows without cutting through word signs.
// Each must independently pass the same thresholds to rescue a missing hint.
async function checkPage(text, start, first, current, urls) {
  const last = text.length - sampleSize;
  const support = [];
  for (const offset of [Math.floor((start + last) / 2), last]) {
    let sample = text.slice(offset, offset + sampleSize);
    if (!/[\s\u2800]/u.test(text[offset - 1])) sample = sample.replace(/^[\u2801-\u283f]+/u, "");
    if (offset !== last && !/[\s\u2800]/u.test(text[offset + sampleSize]))
      sample = sample.replace(/[\u2801-\u283f]+$/u, "");
    // A few words surrounded by blank cells are not a second prose sample.
    const reading = await rankSample(sample, current, urls, 32);
    if (reading.reason === "unsupported") return { reason: "uncertain" };
    if (!reading.id) continue;
    const expected = first.id ?? first.weakId ?? support[0]?.id;
    if (expected && reading.id !== expected)
      return { reason: "ambiguous", confidence: reading.confidence };
    if (!reading.unresolved && !reading.noisy) support.push(reading);
  }
  if (first.id) {
    // A noisy string of whole-word contractions can look convincing by chance.
    if (wordSigns.has(first.id) && support.length < (first.unresolved || first.noisy ? 2 : 1))
      return { reason: "uncertain", confidence: first.confidence };
    return first;
  }
  if (support.length !== 2) return first;
  return {
    id: support[0].id,
    confidence: Math.min(...support.map((r) => r.confidence)),
    equivalentGrades: support.every((r) => r.equivalentGrades),
  };
}

// Confidence is a local evidence score, not a calibrated probability.
export async function detectTable(text, currentId, urls, { automatic = true } = {}) {
  const current = tables.find((t) => t.id === currentId);
  if (!current) throw new RangeError("Unknown Braille code.");
  const fallback = (reason, confidence = 0) => ({
    language: currentId,
    detection: { confidence, fallback: true, reason },
  });
  const start = text.search(/[^\s\u2800]/u);
  if (start < 0) return fallback("short");
  // All supported cells and whitespace fit in one UTF-16 code unit.
  const end = start + sampleSize;
  let best = await rankSample(text.slice(start, end), current, urls);
  if (best.reason === "unsupported") return fallback("uncertain");
  if (!automatic && text.length - start >= 3 * sampleSize && best.reason !== "ambiguous")
    best = await checkPage(text, start, best, current, urls);
  if (best.reason) return fallback(best.reason, best.confidence);
  const { confidence, equivalentGrades = false } = best;

  if (automatic) {
    // A few familiar whole-word contractions are easy to obtain by accident.
    // Require the native high-confidence threshold for an automatic switch.
    if (best.unresolved || (wordSigns.has(best.id) && confidence < 0.92))
      return fallback("uncertain", confidence);
    // Matching grades can be interchanged only when we checked every cell.
    // When their full outputs match, use the preferred grade (else grade 1)
    // and expose the tie. Never infer a grade from the language alone.
    if (equivalentGrades && end < text.length) return fallback("ambiguous", confidence);
  }
  return {
    language: best.id,
    detection: { confidence, fallback: false, reason: "detected", equivalentGrades },
  };
}

export async function suggestTable(text, currentId, urls) {
  const { language } = await detectTable(text, currentId, urls, { automatic: false });
  return language === currentId ? null : language;
}
