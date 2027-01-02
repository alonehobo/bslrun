// ПолучитьСклоненияСтроки by the rules of the language: names of people, and a phrase whose definitions and first noun are
// declined while the rest stays («Ведущий инженер по охране труда» → «Ведущего инженера по охране труда»), as 8.3.27 does.
// What the rules are not sure of is null: then the code asks. Cases: 1 Р, 2 Д, 3 В, 4 Т, 5 П (0 — as it is).
const DC_HISS = /[жшчщ]$/i, DC_VELAR = /[гкхжшчщ]$/i, DC_VOWEL = /[аеёиоуыэюя]$/i;
// A stem with the five endings written through a slash; «=» — the word itself, «~» — as the genitive.
function dcEnds(word, stem, ends) { return (c) => { const e = ends.split(' ')[c - 1]; return e === '=' ? word : stem + (e === '-' ? '' : e); }; }
const dcOrdinary = (stem, live) => { const em = DC_HISS.test(stem) || /ц$/i.test(stem) ? 'ем' : 'ом'; return `а у ${live ? 'а' : '='} ${em} е`; };

// ---------- people ----------
const DC_NAMES = { павел: 'Павл', пётр: 'Петр', петр: 'Петр', лев: 'Льв' };
function dcFirst(word, man) {
  const l = word.toLowerCase(), cut = word.slice(0, -1);
  if (man && DC_NAMES[l]) return dcEnds(word, DC_NAMES[l], 'а у а ом е');
  if (/а$/.test(l)) return dcEnds(word, cut, (DC_VELAR.test(cut) ? 'и' : 'ы') + ' е у ' + (DC_HISS.test(cut) || /ц$/i.test(cut) ? 'ей' : 'ой') + ' е');
  if (/ия$/.test(l)) return dcEnds(word, cut, 'и и ю ей и');
  if (/я$/.test(l)) return dcEnds(word, cut, l === 'илья' ? 'и е ю ёй е' : 'и е ю ей е');
  if (!man) return /ь$/.test(l) ? dcEnds(word, cut, 'и и ь ью и') : /[^аеёиоуыэюяй]$/.test(l) || /[еёиоуыэю]$/.test(l) ? () => word : null;
  if (/ий$/.test(l)) return dcEnds(word, cut, 'я ю я ем и');
  if (/[йь]$/.test(l)) return dcEnds(word, cut, 'я ю я ем е');
  if (/[^аеёиоуыэюя]ек$/.test(l) && l.length > 4) return dcEnds(word, word.slice(0, -2) + 'к', 'а у а ом е');
  return DC_VOWEL.test(l) ? () => word : dcEnds(word, word, dcOrdinary(word, true));
}
function dcSurname(word, man) {
  const l = word.toLowerCase(), cut = word.slice(0, -1), cut2 = word.slice(0, -2);
  if (/([иы]х|[еёиоуыэю])$/.test(l)) return () => word;
  if (!man) {
    if (/(ов|ев|ёв|ин|ын)а$/.test(l)) return dcEnds(word, cut, 'ой ой у ой ой');
    if (/ая$/.test(l)) return dcEnds(word, cut2, DC_HISS.test(cut2) ? 'ей ей ую ей ей' : 'ой ой ую ой ой');
    if (/яя$/.test(l)) return dcEnds(word, cut2, 'ей ей юю ей ей');
    return /[ая]$/.test(l) ? dcFirst(word, false) : () => word;
  }
  if (/(ов|ев|ёв|ин|ын)$/.test(l) && l.length > 3) return dcEnds(word, word, 'а у а ым е');
  if (/([кц]|[гхжшчщ])ий$/.test(l)) return dcEnds(word, cut2, /[кгх]ий$/.test(l) ? 'ого ому ого им ом' : 'его ему его им ем');
  if (/[ыо]й$/.test(l) && l.length > 4) return dcEnds(word, cut2, 'ого ому ого ' + (DC_VELAR.test(cut2) ? 'им' : 'ым') + ' ом');
  if (/[^аеёиоуыэюя]ец$/.test(l) && l.length > 4) return dcEnds(word, cut2 + (/лец$/.test(l) ? 'ь' : '') + 'ц', 'а у а ем е');
  if (/[аеёиоуыэюя]ец$/.test(l) && l.length > 4) return dcEnds(word, cut2 + 'йц', 'а у а ем е');
  if (/[^аеёиоуыэюя]ок$/.test(l) && l.length > 4) return dcEnds(word, cut2 + 'к', 'а у а ом е');
  return dcFirst(word, true);
}
const DC_WORD = /^[А-ЯЁ][а-яё]+(-[А-ЯЁа-яё][а-яё]+)*$|^[А-ЯЁ]+(-[А-ЯЁ]+)*$/;
function dcPerson(words, man) {
  const caps = words[0] === words[0].toUpperCase();
  const back = (f) => f && ((c) => (caps ? f(c).toUpperCase() : f(c)));
  const part = (w, fn) => { const ps = w.split('-').map((p) => back(fn(p, man))); return ps.includes(null) ? null : (c) => ps.map((f) => f(c)).join('-'); };
  const out = [part(words[0], dcSurname)];
  if (words[1]) out.push(/\./.test(words[1]) ? () => words[1] : part(words[1], dcFirst));
  if (words[2]) out.push(/\./.test(words[2]) || /^(оглы|кызы|угли)$/i.test(words[2]) ? () => words[2]
    : /ич$/i.test(words[2]) ? back(dcEnds(words[2], words[2], /^(иль|лук|фом|кузьм|савв|никит)ич$/i.test(words[2]) ? 'а у а ом е' : 'а у а ем е')) : /на$/i.test(words[2]) ? back(dcEnds(words[2], words[2].slice(0, -1), 'ы е у ой е')) : null);
  return out.includes(null) ? null : out;
}
function dcPersonOf(text, sex) {
  const w = text.trim().split(/\s+/);
  if (w.length === 3 && DC_WORD.test(w[0]) && DC_WORD.test(w[1]) && /(вич|ьич|мич|кич|вна|чна|оглы|кызы)$/i.test(w[2]) && DC_WORD.test(w[2])) return dcPerson(w, /(ич|оглы)$/i.test(w[2]));
  // Initials tell nothing of a woman whose surname has no ending of one.
  const two = /^(\S+)\s+([А-ЯЁ]\.)\s*([А-ЯЁ]\.)?$/.exec(text.trim());
  if (two && DC_WORD.test(two[1])) {
    const woman = sex === 2 || (!sex && /(ова|ева|ёва|ина|ына|ая)$/i.test(two[1])), man = sex === 1 || (!sex && /(ов|ев|ёв|ин|ын|[кц]ий)$/i.test(two[1]));
    if (woman || man || /([иы]х|[еоуию])$/i.test(two[1])) return dcPerson(w, man);
  }
  return null;
}

// ---------- phrases ----------
// Nouns told by their ends: who it is (the accusative is the genitive) and what.
const DC_WHO = /(тель|сульт|перт|ртик|итик|етик|тчик|влик|няк|арь|ист|ник|щик|чик|ер|ёр|ор|лог|граф|ент|ант|хан|вар|янин|вед|авт|рач|тёр|метр|дир|аммист|ачальник|эколог|маркшейдер|юрист|слесарь|токарь|повар|технолог|механик|конструктор|секретарь|сторож|дворник|геодезист|курьер|водитель)$/;
const DC_WHAT_ER = /(договор|номер|размер|характер|центр|мотор|набор|простор|сектор|прибор|компрессор|генератор|трактор|контейнер|бункер|буфер|документ|инструмент|элемент|фрагмент|момент|департамент|цемент|ассортимент|вариант|метр|прейскурант|коммутатор|принтер|компьютер|сервер|фундамент|патент|процент|контракт|параметр|спектр|реестр|регистр|трансформатор|аккумулятор|договор|коридор|отбор|забор|двор|взор|спор|хор|мир|товар|вечер|семестр|квартер|монитор|процессор|индикатор|^датчик|источник|справочник|ежемесячник|двигатель|показатель|заменитель|выключатель|нагреватель|огнетушитель|погрузчик|экскаватор|праздник|день|ящик|ключ|счётчик|счетчик|памятник|бульдозер|грейдер|контроллер|календарь|словарь|инвентарь|январь|фонарь|сухарь|комментарий|транспортер|бампер|стартер|экземпляр)$/;
const DC_MALE_SOFT = /(тель|арь|день|уголь|рубль|гвоздь|июнь|июль|апрель|ноябрь|декабрь|октябрь|сентябрь|февраль|огонь|корень|камень|уровень|кабель|штемпель|профиль|модуль|вексель|автомобиль|стиль|контроль|пароль|ремень|перечень|бюллетень|картофель|дизель|ноль|нуль|консоль)$/;
function dcNoun(word) {
  const l = word.toLowerCase(), cut = word.slice(0, -1), cut2 = word.slice(0, -2);
  if (!/^[а-яё]{3,}$/.test(l) || (word.length > 1 && word === word.toUpperCase()) || /(ов|ев|ёв|ин|ова|ева|ёва|ина|ын|ына)$/.test(l) && !/(магазин|бензин|терминал|машина|картина|причина|комбин|основа)/.test(l)) return null;
  if (/(ие|ье)$/.test(l)) return { gender: 'n', ends: dcEnds(word, cut, /ие$/.test(l) ? 'я ю е ем и' : 'я ю е ем е') };
  if (/[аеёиоуыэюя]о$/.test(l)) return null;
  if (/(ство|дство|место|право|дело|слово|средство|письмо|число|правило|чество|лицо|звено|депо)$/.test(l)) return l === 'депо' ? { gender: 'n', ends: () => word } : { gender: 'n', ends: dcEnds(word, cut, (/ц$/i.test(cut) ? 'а у о ом е' : 'а у о ом е')) };
  if (/ия$/.test(l)) return { gender: 'f', ends: dcEnds(word, cut, 'и и ю ей и') };
  if (/[аеёиоуыэюя]я$/.test(l)) return null;
  if (/[а-яё]а$/.test(l)) return DC_SHE.test(l) && !DC_OF_HIM.test(l) ? { gender: 'f', live: false, ends: dcFirst(word, false) } : null;
  if (/ость$/.test(l) || /(часть|запись|печать|связь|сеть|подпись|роспись|очередь|область|власть|цель|модель|деталь|болезнь|жизнь|дверь|площадь|ведомость)$/.test(l)) return { gender: 'f', ends: dcEnds(word, cut, 'и и ь ью и') };
  if (/ь$/.test(l)) return DC_MALE_SOFT.test(l) ? { gender: 'm', live: DC_WHO.test(l) && !DC_WHAT_ER.test(l), ends: dcEnds(word, cut, `я ю ${DC_WHO.test(l) && !DC_WHAT_ER.test(l) ? 'я' : 'ь'} ${/(секретарь|словарь|календарь|инвентарь|январь|февраль|фонарь|сухарь|рубль|уголь|огонь|ремень|ноль|нуль|день)$/.test(l) && !/(день|уголь|огонь|ремень)$/.test(l) ? 'ём' : 'ем'} е`) } : null;
  if (/ий$/.test(l)) return null;
  if (/[аеуо]й$/.test(l)) return l.length > 4 ? { gender: 'm', live: false, ends: dcEnds(word, cut, 'я ю й ем е') } : null;
  if (/[^аеёиоуыэюяйьъ]$/.test(l)) {
    // A vowel that runs away is told by the lists alone.
    if (/(ок|ек|ёк|ец|ол|ел|ёл)$/.test(l)) return DC_FLEET[l] ? { gender: 'm', live: /ец$/.test(l), ends: dcEnds(word, word.slice(0, -2) + DC_FLEET[l], /ец$/.test(l) ? 'а у а ем е' : 'а у = ом е') } : /(ток|рок|лок)$/.test(l) && DC_KEPT.has(l) ? { gender: 'm', live: false, ends: dcEnds(word, word, dcOrdinary(word, false)) } : null;
    const live = DC_WHO.test(l) && !DC_WHAT_ER.test(l);
    if (!live && !DC_WHAT_ER.test(l) && !DC_THING.test(l)) return null;
    return { gender: 'm', live, ends: dcEnds(word, word, dcOrdinary(word, live)) };
  }
  return null;
}
const DC_THING = /(дел|мент|цех|склад|филиал|архив|приказ|указ|отказ|заказ|показ|акт|ход|воз|порт|комплекс|устав|состав|завод|банк|фонд|план|журнал|билет|комитет|совет|отчет|отчёт|расчет|расчёт|счет|счёт|учет|учёт|зачет|зачёт|пункт|узел|парк|гараж|офис|объект|проект|предмет|агрегат|аппарат|паспорт|сертификат|аттестат|диплом|закон|кодекс|регламент|стандарт|товар|груз|материал|комбинат|институт|университет|техникум|колледж|отпуск|график|режим|период|год|месяц|класс|разряд|оклад|тариф|налог|взнос|штраф|аванс|долг|кредит|процесс|анализ|синтез|монтаж|ремонт|сервис|маркетинг|инжиниринг|лизинг|мониторинг|тренинг|магазин|персонал|штат|контроль|чертёж|чертеж|этаж|город|район|округ|край|адрес|телефон|список|бланк|лист|том|раздел|параграф|абзац|протокол|табель)$/;
// On «а» are the genitives of what he is as well: «Отдела …», «Участка …».
const DC_SHE = /(ка|служба|группа|база|ура|ота|рта|грамма|смена|школа|касса|рама|схема|тема|бригада|программа|ница|машина|причина|картина|основа|команда|анкета|премия|оплата|доплата|выплата|комната|палата|аптека|неделя|заявка|задача|дача|смета|ставка)$/, DC_OF_HIM = /(участка|порядка|рынка|остатка|списка|заголовка|срока|потока|блока|щика|чика|ника|лика|тика|века|банка|парка|диска|риска|знака|ка\.)$/;
const DC_FLEET = { участок: 'к', остаток: 'к', порядок: 'к', список: 'к', подарок: 'к', рынок: 'к', заголовок: 'к', отдел: '', специалист: '', продавец: 'ц', покупатель: '', торговец: 'ц', агент: '', боец: 'йц', владелец: 'ьц', образец: 'ц' };
for (const k of Object.keys(DC_FLEET)) if (!DC_FLEET[k]) delete DC_FLEET[k];
const DC_KEPT = new Set(['отдел', 'раздел', 'поток', 'срок', 'блок', 'урок', 'водосток', 'исток', 'передел', 'протокол', 'стол', 'пол']);
DC_KEPT.forEach((k) => { if (/(ол|ел)$/.test(k)) DC_FLEET[k] = k.slice(-2); });
// A definition: its stem and kind.
function dcAdjective(word) {
  const l = word.toLowerCase(), m = /^([а-яё]{2,})(ый|ий|ой|ая|яя|ое|ее)(ся)?$/.exec(l);
  if (!m) return null;
  const stem = word.slice(0, m[1].length), e = m[2], gender = /й$/.test(e) ? 'm' : /я$/.test(e) ? 'f' : 'n';
  const soft = /(ий|яя|ее)$/.test(e) && !/[гкхжшчщ]$/.test(m[1]), hiss = /[жшчщ]$/.test(m[1]);
  if (e === 'ий' && !/([гкхжшчщ]|[шнд]н|вн|жн|тн|сн|рн)$/.test(m[1])) return null;
  const io = soft || DC_VELAR.test(m[1]) ? 'и' : 'ы', o = soft || (hiss && e !== 'ой') ? 'е' : 'о', u = soft ? 'юю' : 'ую', tail = m[3] || '';
  const forms = gender === 'f' ? [o + 'й', o + 'й', u, o + 'й', o + 'й'] : [o + 'го', o + 'му', null, io + 'м', o + 'м'];
  return { gender, ends: (c, live) => stem + (forms[c - 1] ?? (live ? forms[0] : e)) + tail };
}
const DC_OF_ADJ = /^(заведующ|управляющ|горнорабоч|дежурн|рабоч|котельн|бухгалтерск|диспетчерск|мастерск|кладов|проходн|столов|доверенн|уполномоченн)(ий|ый|ая)$/;
function dcPhrase(text) {
  const words = text.split(/( )/), at = [];
  for (let i = 0; i < words.length; i += 2) {
    const w = words[i], parts = w.split('-');
    if (!w) return null;
    const last = parts[parts.length - 1];
    if (DC_OF_ADJ.test(w.toLowerCase()) && (i + 2 >= words.length || /(ом|ем|ой|ей|ым|им|ами|ями)$/.test(words[i + 2]) || !dcLooksNoun(words[i + 2]))) { const a = dcAdjective(w), live = /(ующ|ющ|рабоч|дежурн|доверенн|уполномоченн)/i.test(w); at.push([i, (c) => a.ends(c, live)]); return dcPut(words, at, i); }
    const adj = dcAdjective(last);
    if (adj) { at.push([i, (c, live) => parts.slice(0, -1).concat(adj.ends(c, live)).join('-'), adj.gender]); continue; }
    const nouns = parts.map(dcNoun);
    if (nouns.includes(null) || (parts.length > 1 && nouns.some((n) => n.gender !== nouns[0].gender && !n.live))) return null;
    const n = nouns[nouns.length - 1];
    if (at.some((x) => x[2] && x[2] !== n.gender)) return null;
    // «Бизнес-направление», «пресс-служба»: the first part is as it is.
    const still = parts.length > 1 && /^(бизнес|пресс|веб|интернет|генерал|вице|экс|мини|офис|ит|ип)$/i.test(parts[0]);
    at.push([i, (c) => nouns.map((x, k) => (still && k === 0 ? parts[0] : x.ends(c))).join('-')]);
    // «Мастер горный», «Слесарь дежурный».
    for (; i + 2 < words.length; i += 2) { const a = dcAdjective(words[i + 2]); if (!a || a.gender !== n.gender || /ой$/.test(words[i + 2])) break; at.push([i + 2, a.ends, a.gender]); }
    return dcPut(words, at, i, n.live);
  }
  return null;
}
const dcLooksNoun = (w) => { const last = w.split('-').pop(); return !dcAdjective(last) && !!dcNoun(last) && !/^(на|по|с|со|в|и|из|от|до|для|при)$/i.test(w); };
function dcPut(words, at, end, live = false) {
  // What goes after is as it is when it is words in small letters or in brackets and quotes; a name or the second noun after «и» may be declined too.
  const rest = words.slice(end + 1).join('');
  if (/^ (и|,|-|или) /.test(rest) || (/(^| )[А-ЯЁ][а-яё]/.test(rest.replace(/["«(/].*$/, '')) && !/^ (по|на|в|с|к|от|для|при|из)( |$)/.test(rest))) return null;
  if (/\(\s*[А-ЯЁа-яё]|^,/.test(rest)) return null;
  return (c) => words.map((w, i) => { const f = at.find((x) => x[0] === i); return f ? f[1](c, live) : w; }).join('');
}

const DC_CASES = { именительный: 0, nominative: 0, родительный: 1, genitive: 1, дательный: 2, dative: 2, винительный: 3, accusative: 3, творительный: 4, instrumental: 4, предложный: 5, prepositional: 5 };
/** A text in a case (its name in Russian or English); sex: 1 — a man, 2 — a woman. null — not known. */
export function declined(text, name, sex = 0) {
  const c = DC_CASES[String(name).toLowerCase()];
  if (c === undefined) return null;
  if (c === 0) return text;
  // Abbreviations, and what is said in the genitive already.
  if (/^[А-ЯЁ]{2,5}$/.test(text) || /^(устава|доверенности|положения|приказа|договора)$/i.test(text)) return text;
  const person = dcPersonOf(text, sex);
  if (person) { let i = 0; return text.replace(/\S+/g, () => { const f = person[i++]; return f ? f(c) : ''; }); }
  if (/^\S+\s+[А-ЯЁ]\./.test(text.trim())) return null;
  const phrase = dcPhrase(text);
  return phrase ? phrase(c) : null;
}
