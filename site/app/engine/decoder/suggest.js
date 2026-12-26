// Result-local suggestions only. Match iOS's sampling, coverage, grade tie
// handling and abstention rules. The web has no NLLanguageRecognizer or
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

function evidence(text, language) {
  const chars = Array.from(text);
  if (chars.filter((c) => /\p{L}/u.test(c)).length < 8) return 0;
  const known = vocabulary.get(language);
  const tokens = (text.match(/\p{L}{2,}/gu) ?? []).slice(0, 4);
  const hits = tokens.filter((token) => known.has(token));
  if (new Set(hits).size < 2) return 0;
  const coverage = 1 - chars.filter((c) => /[\u2801-\u28ff]/u.test(c)).length / chars.length;
  return coverage * (0.55 + (0.45 * hits.length) / tokens.length);
}

export async function suggestTable(text, currentId, urls) {
  const current = tables.find((t) => t.id === currentId);
  if (!current) throw new RangeError("Unknown Braille code.");
  let sample = "",
    count = 0;
  for (const ch of text) {
    if (!count && /[\s\u2800]/u.test(ch)) continue;
    sample += ch;
    if (++count === 80) break;
  }
  const cells = sample.match(/[\u2801-\u283f]/gu) ?? [];
  if (cells.length < 8 || new Set(cells).size < 3) return null;

  const candidates = [];
  const seen = new Set();
  for (const table of [current, ...tables]) {
    if (table.language === "zh") continue;
    const reading = (await translate(sample, table.id, urls)).toLowerCase();
    const key = table.language + ":" + reading;
    if (seen.has(key)) continue;
    seen.add(key);
    const confidence = evidence(reading, table.language);
    if (confidence >= 0.55) candidates.push({ id: table.id, confidence });
  }
  for (const [mode, id] of [
    [4, "chinesePinyin"],
    [5, "chineseTwoCellPinyin"],
  ]) {
    const confidence = Number(await chinese(sample, mode, urls));
    if (confidence >= 0.55) candidates.push({ id, confidence });
  }
  candidates.sort((a, b) => b.confidence - a.confidence);
  const [best, second] = candidates;
  if (
    !best ||
    best.id === currentId ||
    best.confidence < 0.8 ||
    best.confidence - (second?.confidence ?? 0) < 0.15
  )
    return null;
  return best.id;
}
