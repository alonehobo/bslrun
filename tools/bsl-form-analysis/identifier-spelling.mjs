// Typos in names. ЗаказПокпателя written the same in every place compiles and runs, the static check
// finds each use, and a search by the right spelling finds none of them. A name is split into words
// (ЗаказПокпателя → Заказ, Покпателя); a word is suspect when neither the language's dictionary nor the
// names of the platform and the configuration know it, and one letter (inserted, dropped, replaced, two
// swapped) makes a word they know. A Latin letter among Cyrillic ones (а/a, о/o, р/p, с/c …) is a typo
// outright: the word looks right and no search finds it.
//
// spell(words) -> Map(word -> { known, suggest: [] }) | null: the dictionary of the host — Windows' spell
// checker (ISpellChecker, ru-RU) through the native hosts' batch verb 'spell', a PowerShell helper in node
// (win-spell.mjs). null: no dictionary; then the Latin lookalikes alone: a word one letter from a name of
// the platform or the configuration is as often a word of its own (AT, 2026-10-11: Описать / Дописать,
// Разница / Розница, Отчетного / Ответного among the typos).

// Latin letters drawn like Cyrillic ones, and back.
const SPELL_LATIN_LOOK = { A: 'А', a: 'а', B: 'В', C: 'С', c: 'с', E: 'Е', e: 'е', H: 'Н', K: 'К', M: 'М', O: 'О', o: 'о', P: 'Р', p: 'р', T: 'Т', X: 'Х', x: 'х', y: 'у' };
const SPELL_CYRILLIC_LOOK = Object.fromEntries(Object.entries(SPELL_LATIN_LOOK).map(([l, c]) => [c, l]));
const SPELL_CYR = /[А-Яа-яЁё]/;
const SPELL_LAT = /[A-Za-z]/;
// The shortest word the dictionary rule judges: shorter ones are abbreviations (Стр, Колво, Табл).
const SPELL_MIN = 5;

// The language's words a module writes but no name of the platform holds.
const SPELL_KEYWORDS = ['Если', 'Тогда', 'ИначеЕсли', 'Иначе', 'КонецЕсли', 'Для', 'Каждого', 'Из', 'По', 'Цикл', 'КонецЦикла', 'Пока',
  'Процедура', 'Функция', 'КонецПроцедуры', 'КонецФункции', 'Возврат', 'Продолжить', 'Прервать', 'Перем', 'Экспорт', 'Знач', 'Новый',
  'Попытка', 'Исключение', 'ВызватьИсключение', 'КонецПопытки', 'Истина', 'Ложь', 'Неопределено', 'НаКлиенте', 'НаСервере',
  'НаСервереБезКонтекста', 'НаКлиентеНаСервереБезКонтекста', 'НаКлиентеНаСервере', 'Асинх', 'Ждать', 'Выполнить', 'ДобавитьОбработчик',
  'УдалитьОбработчик', 'Перейти', 'Область', 'КонецОбласти', 'Вставка', 'КонецВставки', 'Удаление', 'КонецУдаления', 'Перед', 'После',
  'Вместо', 'ИзменениеИКонтроль', 'ПриОшибкеРасширенияМетодаНеПредупреждать', 'ПриОшибкеРасширенияМетодаЗапрещатьИзменениеМодуля',
  'ПриОшибкеРасширенияМетодаЗапрещатьПрименениеРасширения', 'Клиент', 'Сервер', 'ВнешнееСоединение', 'ТолстыйКлиентОбычноеПриложение', 'ТолстыйКлиентУправляемоеПриложение',
  'ТонкийКлиент', 'ВебКлиент', 'МобильноеПриложениеКлиент', 'МобильноеПриложениеСервер', 'МобильныйКлиент', 'МобильныйАвтономныйСервер'];

// A name's words: runs of one case pattern (Заказ, Покупателя, НДС, QR), digits and _ apart.
export function nameWords(name) {
  const out = [];
  const s = String(name);
  for (const m of s.matchAll(/[\p{Lu}\p{Ll}]+/gu)) {
    const run = m[0];
    // ЗаказПокупателя → Заказ|Покупателя; QRКод → QR|Код; ПокупАтеля (a Latin А among Cyrillic) → Покуп|Ателя.
    for (const w of run.matchAll(/\p{Lu}+(?=\p{Lu}\p{Ll})|\p{Lu}?\p{Ll}+|\p{Lu}+/gu)) {
      const x = { text: w[0], start: m.index + w.index }, prev = out[out.length - 1];
      // An acronym of one alphabet before a word of the other (COMпорт, XDTOиз, СБПc2b): the acronym's last
      // capital is not the word's — COM|порт, not CO|Mпорт.
      if (prev && prev.start + prev.text.length === x.start && /^\p{Lu}+$/u.test(prev.text) && x.text.length > 1 && /^\p{Lu}\p{Ll}/u.test(x.text)
        && SPELL_CYR.test(x.text[0]) === SPELL_CYR.test(prev.text) && SPELL_CYR.test(x.text[0]) !== SPELL_CYR.test(x.text[1])) {
        prev.text += x.text[0];
        out.push({ text: x.text.slice(1), start: x.start + 1 });
        continue;
      }
      out.push(x);
    }
  }
  return out;
}

const spellNorm = (w) => w.toLowerCase().replace(/ё/g, 'е');

// A word with letters of the other alphabet drawn alike, fixed: Покупaтеля → Покупателя (null: none, or a
// letter of no twin — an acronym of both alphabets, ЭДОAPI, is no typo). A word written in capitals is
// not judged (ЕГАИСTTN).
export function lookalikeWord(word) {
  if (!SPELL_CYR.test(word) || !SPELL_LAT.test(word) || !/\p{Ll}/u.test(word)) return null;
  const cyr = (word.match(/[А-Яа-яЁё]/g) || []).length, lat = (word.match(/[A-Za-z]/g) || []).length;
  const map = cyr >= lat ? SPELL_LATIN_LOOK : SPELL_CYRILLIC_LOOK;
  const fixed = [...word].map((ch) => (cyr >= lat ? SPELL_LAT : SPELL_CYR).test(ch) ? map[ch] || null : ch);
  return fixed.includes(null) ? null : fixed.join('');
}

// The distance of two words: insertions, deletions, substitutions and swaps of neighbours (cap + 1 beyond cap).
export function spellDistance(a, b, cap = 2) {
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  let prev2 = null, prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      let d = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, prev2[j - 2] + 1);
      cur.push(d);
      if (d < best) best = d;
    }
    if (best > cap) return cap + 1;
    prev2 = prev; prev = cur;
  }
  return prev[b.length];
}

// The words of names that are right: the platform's (types, methods, properties, values), the language's
// and the configuration's. Its words one letter from a word: a delete index (each word and each of it
// with a letter dropped), so a lookup costs the word's length.
// A word counts the names that hold it: without(names) is the lexicon less those names (an object's own
// name is no proof of its spelling).
export class SpellLexicon {
  constructor(parent = null) { this.parent = parent; this.words = new Map(); this.drops = null; this.sorted = null; }
  addName(name) {
    for (const w of new Set(nameWords(name).filter((x) => SPELL_CYR.test(x.text) && !SPELL_LAT.test(x.text)).map((x) => spellNorm(x.text)))) this.words.set(w, (this.words.get(w) || 0) + 1);
    this.drops = null;
    this.sorted = null;
    return this;
  }
  count(w) { return (this.words.get(w) || 0) + (this.parent ? this.parent.count(w) : 0); }
  has(w) { return this.count(w) > 0; }
  without(names) {
    const less = new SpellLexicon();
    for (const n of names) less.addName(n);
    const base = this;
    return {
      count: (w) => base.count(w) - (less.words.get(w) || 0),
      has(w) { return this.count(w) > 0; },
      near(w) { return base.near(w).filter((v) => this.has(v)); },
      extending(w, limit = 4) { return base.extending(w, limit + 4).filter((v) => this.has(v)).slice(0, limit); },
    };
  }
  // Up to limit known words that begin with w and are longer (the shortest first in the order of the
  // alphabet): a sorted list of the words, searched by halves.
  extending(w, limit = 4) {
    if (!this.sorted) this.sorted = [...this.words.keys()].sort();
    const list = this.sorted;
    let lo = 0, hi = list.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid] <= w) lo = mid + 1; else hi = mid; }
    const out = [];
    for (let i = lo; i < list.length && out.length < limit && list[i].startsWith(w); i++) out.push(list[i]);
    if (this.parent && out.length < limit) for (const v of this.parent.extending(w, limit - out.length)) if (!out.includes(v)) out.push(v);
    return out;
  }
  index() {
    if (!this.drops) {
      this.drops = new Map();
      for (const w of this.words.keys()) {
        if (w.length < SPELL_MIN - 1) continue;
        for (let i = -1; i < w.length; i++) {
          const k = i < 0 ? w : w.slice(0, i) + w.slice(i + 1);
          const list = this.drops.get(k);
          if (list) { if (!list.includes(w)) list.push(w); } else this.drops.set(k, [w]);
        }
      }
    }
    return this.drops;
  }
  // The known words one edit from w.
  near(w) {
    const out = new Set(this.parent ? this.parent.near(w) : []);
    const drops = this.index();
    for (let i = -1; i < w.length; i++) {
      for (const v of drops.get(i < 0 ? w : w.slice(0, i) + w.slice(i + 1)) || []) if (v !== w && spellDistance(w, v, 1) === 1) out.add(v);
    }
    return [...out];
  }
}

let spellPlatform = null;
// The platform's and the language's words (bsl-platform-catalog.js), once.
export function platformLexicon() {
  if (spellPlatform) return spellPlatform;
  const lex = new SpellLexicon();
  for (const k of SPELL_KEYWORDS) lex.addName(k);
  const catalog = globalThis.BslPlatformCatalog;
  if (catalog) {
    const members = (table) => { for (const x of Object.values(table || {})) if (x && x[0]) lex.addName(x[0]); };
    members(catalog.g && catalog.g.m); members(catalog.g && catalog.g.p);
    for (const t of Object.values(catalog.t || {})) { if (t.n) lex.addName(t.n); members(t.m); members(t.p); }
  }
  for (const n of globalThis.BslSystemEnums || []) lex.addName(n);
  // Without the catalog the lexicon is the language's: kept for the next call only when complete.
  if (catalog) spellPlatform = lex;
  return lex;
}

const SPELL_CONSONANT_END = /[бвгджзклмнпрстфхцчшщ]$/;

// A cut word, no typo: a known word longer by its ending (Добавл / добавлю, Отклон / отклоню) or shorter
// (Асинхр / асинх), the letter that differs the last one, the word ending in a consonant (Текущ / текуч,
// Транз / транс). A typo of the ending keeps its vowel or sign: Удаленияя, Хочеть, Организацияй.
function spellCut(w, v) {
  if (!SPELL_CONSONANT_END.test(w)) return false;
  let i = 0;
  while (i < w.length && i < v.length && w[i] === v[i]) i++;
  return i >= Math.min(w.length, v.length) - 1;
}

// The correction of each unknown word: the first of its options — a name's word one letter off, then the
// dictionary's guesses — that is the platform's or that the dictionary knows small, as a common word. A
// word of the configuration's names may be a typo itself (a catalog Поставшики would make ЦенаПоставшика
// → ЦенаПоставшики), a guess may be a proper name (Колво → Колов).
// A word ending in a consonant that begins a known word of names is cut, no typo, whatever is one letter off
// (Получ / получить, not «Ползуч»; Соотв / соответствие, not «Сотов»; Обраб / обработка, not «Обруб»).
// items: [{ nw, options, longer }] -> [to | undefined].
function spellPick(items, spell) {
  const platform = platformLexicon();
  const ask = new Set();
  for (const it of items) for (const v of [...it.options, ...it.longer]) if (!platform.has(v)) ask.add(v);
  let dict = null;
  if (ask.size && spell) { try { dict = spell([...ask]); } catch { dict = null; } }
  // Known small: a guess of the word with a capital (петров → Петров) is a proper name's.
  const common = (v) => {
    if (platform.has(v)) return true;
    const a = dict && dict.get(v);
    return !!a && (a.known || (a.suggest || []).some((s) => s.replace(/ё/g, 'е') === v));
  };
  return items.map((it) => (it.longer.some(common) ? undefined : it.options.find((v) => !spellCut(it.nw, v) && common(v))));
}
const spellOptions = (nw, near, answer) => [...new Set([...near, ...(answer.suggest || []).map(spellNorm).filter((s) => /^[а-я]+$/.test(s) && spellDistance(nw, s, 1) === 1)])];
const spellLonger = (nw, lexicon) => (SPELL_CONSONANT_END.test(nw) ? lexicon.extending(nw) : []);

// The suspect words of names: [{ name, word, start, fixed: the name corrected, to: the word corrected,
// basis: 'lookalike' | 'dictionary' }], a name once (the first suspect word).
//   names: [{ name, ... }] — extra fields are kept in the result;
//   lexicon: SpellLexicon; spell: the dictionary (above) or null.
// The configuration's jargon the dictionary does not know (Колво, Сводно, Тикет) is reported: the user's
// dictionary takes it (BSLEdit, «Добавить в словарь»). Counting the words of every module to tell jargon by
// its frequency hid widespread typos too (AT: Расчитать in 142 names) and cost a pass over the configuration.
export function suspectNames(names, { lexicon, spell = null }) {
  const plan = [];
  const ask = new Set();
  for (const n of names) {
    const words = nameWords(n.name);
    const look = words.map((w) => lookalikeWord(w.text));
    const i = look.findIndex(Boolean);
    if (i >= 0) { plan.push({ n, words, look: i }); continue; }
    const unknown = words.filter((w) => w.text.length >= SPELL_MIN && SPELL_CYR.test(w.text) && !SPELL_LAT.test(w.text) && !/^\p{Lu}+$/u.test(w.text)
      && !lexicon.has(spellNorm(w.text)));
    if (!unknown.length) continue;
    for (const w of unknown) ask.add(spellKey(w.text));
    plan.push({ n, words, unknown });
  }
  let dict = null;
  if (ask.size && spell) { try { dict = spell([...ask]); } catch { dict = null; } }
  // The words to report: the dictionary does not know them, a known word is one letter off, no cut word.
  const unknown = [];
  const out = [];
  for (const p of plan) {
    if (p.look != null) {
      const w = p.words[p.look], to = lookalikeWord(w.text);
      out.push({ ...p.n, word: w.text, start: w.start, to, fixed: p.n.name.slice(0, w.start) + to + p.n.name.slice(w.start + w.text.length), basis: 'lookalike' });
      continue;
    }
    for (const w of p.unknown) {
      const nw = spellNorm(w.text);
      const answer = dict ? dict.get(spellKey(w.text)) : null;
      if (!answer || spellKnown(nw, answer)) continue;
      // A known word one letter off: the configuration's or the platform's first, else the dictionary's guess.
      const options = spellOptions(nw, lexicon.near(nw), answer);
      if (options.length) unknown.push({ p, w, nw, options, longer: spellLonger(nw, lexicon) });
    }
  }
  const picked = spellPick(unknown, spell);
  const named = new Set();
  unknown.forEach((u, i) => {
    if (!picked[i] || named.has(u.p)) return;
    named.add(u.p);
    const { p, w } = u, cased = spellCase(w.text, picked[i]);
    out.push({ ...p.n, word: w.text, start: w.start, to: cased, fixed: p.n.name.slice(0, w.start) + cased + p.n.name.slice(w.start + w.text.length), basis: 'dictionary' });
  });
  return out;
}

// A word as the dictionary is asked: as a name writes it, a capital first (Москва, Покупателя), the rest
// small (a name's word in capitals is not asked).
export function spellKey(word) {
  return /^\p{Lu}/u.test(word) ? word[0] + word.slice(1).toLowerCase() : word.toLowerCase();
}

// The dictionary knows the word, or guesses the word itself (another case, ё for е).
function spellKnown(nw, answer) {
  return answer.known || (answer.suggest || []).some((s) => spellNorm(s) === nw);
}

// A word corrected in the case of the word it replaces: Покпателя → Покупателя, ПОКПАТЕЛЯ → ПОКУПАТЕЛЯ.
function spellCase(from, to) {
  if (/^\p{Lu}+$/u.test(from)) return to.toUpperCase();
  if (/^\p{Lu}/u.test(from)) return to[0].toUpperCase() + to.slice(1);
  return to;
}

const spellXmlText = (s) => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, '\'').replace(/&amp;/g, '&');
const spellLineAt = (text, offset) => text.slice(0, offset).split('\n').length;

// Typos in a metadata descriptor (Documents/Заказ.xml, Forms/Х.xml …): the names it declares — the object,
// attributes, tabular sections, dimensions, resources, values, commands — and their Russian synonyms.
// A word of a name and a word of its synonym one letter apart (ЗаказПокпателя / «Заказ покупателя») are a
// typo in one of the two: the one the dictionary does not know; both unknown — they differ, both shown;
// both known — two forms of a word (Покупатель / «покупателя»), none. A synonym's other words are judged
// as a name's. -> [{ line, message, suggest, basis, word, to }]
//   lexicon: the words of names right here (the object's own name not among them); spell as above.
export function metadataSpelling(text, { lexicon, spell = null }) {
  const src = String(text || '');
  const blocks = [];
  for (const m of src.matchAll(/<Properties>\s*(?:<ObjectBelonging>[^<]*<\/ObjectBelonging>\s*)?<Name>([^<]+)<\/Name>(?:\s*<Synonym>([\s\S]*?)<\/Synonym>)?/g)) {
    const ru = m[2] ? /<v8:lang>ru<\/v8:lang>\s*<v8:content>([^<]*)<\/v8:content>/.exec(m[2]) : null;
    blocks.push({ name: m[1].trim(), synonym: ru ? spellXmlText(ru[1]) : '', line: spellLineAt(src, m.index + m[0].indexOf('<Name>')),
      synonymLine: ru ? spellLineAt(src, m.index + m[0].indexOf('<Synonym>')) : 0 });
  }
  const out = [];
  const judged = new Set();
  // The words of synonyms, and of names paired with them, asked of the dictionary at once.
  const pairs = [], loose = [], ask = new Set();
  const asked = (w) => w.length >= SPELL_MIN && !/^\p{Lu}+$/u.test(w) && !lexicon.has(spellNorm(w));
  for (const b of blocks) {
    if (!b.synonym) continue;
    const syn = [...b.synonym.matchAll(/[А-Яа-яЁё]+/g)].map((m) => m[0]);
    const synSet = new Set(syn.map(spellNorm));
    const nameSet = new Set();
    for (const w of nameWords(b.name)) {
      if (!SPELL_CYR.test(w.text) || SPELL_LAT.test(w.text)) continue;
      const nw = spellNorm(w.text);
      nameSet.add(nw);
      if (nw.length < SPELL_MIN || synSet.has(nw)) continue;
      const sw = syn.find((s) => spellNorm(s).length >= SPELL_MIN && spellDistance(nw, spellNorm(s), 1) === 1);
      if (!sw) continue;
      pairs.push({ b, w, sw });
      if (asked(w.text)) ask.add(spellKey(w.text));
      if (asked(sw)) ask.add(spellKey(sw));
    }
    for (const s of syn) if (!nameSet.has(spellNorm(s)) && asked(s)) { loose.push({ b, s }); ask.add(spellKey(s)); }
  }
  let dict = null;
  if (ask.size && spell) { try { dict = spell([...ask]); } catch { dict = null; } }
  const knows = (w) => {
    const nw = spellNorm(w);
    if (lexicon.has(nw)) return true;
    const a = dict && dict.get(spellKey(w));
    return a ? spellKnown(nw, a) : null; // null: nobody to ask
  };
  for (const { b, w, sw } of pairs) {
    if (judged.has(b)) continue;
    const kn = knows(w.text), ks = knows(sw);
    if (kn && ks) continue;
    // No dictionary: a letter in the last three is an ending's (Товар / «Товары»).
    if (kn === null && ks === null) {
      const a = spellNorm(w.text), z = spellNorm(sw);
      let i = 0;
      while (i < a.length && i < z.length && a[i] === z[i]) i++;
      if (i >= Math.min(a.length, z.length) - 3) continue;
    }
    judged.add(b);
    if (ks && kn === false) {
      const to = spellCase(w.text, spellNorm(sw));
      const fixed = b.name.slice(0, w.start) + to + b.name.slice(w.start + w.text.length);
      out.push({ line: b.line, message: 'Возможна опечатка в имени ' + b.name + ': ' + w.text + ' → ' + to + ' (синоним «' + b.synonym + '»)', suggest: [fixed], basis: 'synonym', word: w.text, to });
    } else if (kn && ks === false) {
      out.push({ line: b.synonymLine, message: 'Возможна опечатка в синониме «' + b.synonym + '» (' + b.name + '): ' + sw + ' → ' + spellCase(sw, spellNorm(w.text)), suggest: [], basis: 'synonym', word: sw, to: spellCase(sw, spellNorm(w.text)) });
    } else {
      out.push({ line: b.line, message: 'Имя ' + b.name + ' и синоним «' + b.synonym + '» расходятся в одной букве: ' + w.text + ' / ' + sw, suggest: [], basis: 'synonym', word: w.text, to: sw });
    }
  }
  const looseUnknown = [];
  for (const { b, s } of loose) {
    if (judged.has(b)) continue;
    const ns = spellNorm(s);
    const a = dict && dict.get(spellKey(s));
    if (!a || spellKnown(ns, a)) continue;
    const options = spellOptions(ns, lexicon.near(ns), a);
    if (options.length) looseUnknown.push({ b, s, nw: ns, options, longer: spellLonger(ns, lexicon) });
  }
  const loosePicked = spellPick(looseUnknown, spell);
  for (let i = 0; i < looseUnknown.length; i++) {
    const { b, s } = looseUnknown[i], to = loosePicked[i];
    if (!to || judged.has(b)) continue;
    judged.add(b);
    out.push({ line: b.synonymLine, message: 'Возможна опечатка в синониме «' + b.synonym + '» (' + b.name + '): ' + s + ' → ' + spellCase(s, to), suggest: [], basis: 'dictionary', word: s, to: spellCase(s, to) });
  }
  // The names: as a module's (suspectNames), those not judged with their synonym.
  for (const f of suspectNames(blocks.filter((b) => !judged.has(b)), { lexicon, spell })) {
    out.push({ line: f.line, message: 'Возможна опечатка в имени ' + f.name + ': ' + f.word + ' → ' + f.to, suggest: [f.fixed], basis: f.basis, word: f.word, to: f.to });
  }
  return out.sort((x, y) => x.line - y.line);
}

// The names parsed modules (bsl-parser.mjs; the compilations of one text) declare: lower -> { name, kind:
// 'var' | 'method' | 'local', exported, scopes: Set(the lower names of the methods it is local to; '' the
// module's body) }. A local is a parameter, a Перем or a variable assigned or counted by a loop.
export function declaredNames(mods) {
  const out = new Map();
  const add = (name, kind, exported, scope) => {
    const l = String(name).toLowerCase();
    let d = out.get(l);
    if (!d) out.set(l, d = { name: String(name), kind, exported: false, scopes: new Set() });
    // A module's variable or method outranks a local of the same name.
    if (kind !== 'local' && d.kind === 'local') { d.kind = kind; d.name = String(name); }
    if (exported) d.exported = true;
    if (kind === 'local') d.scopes.add(scope);
  };
  const walk = (list, scope) => {
    for (const st of list || []) {
      if (!st) continue;
      switch (st.t) {
        case 'var': for (const n of st.names) add(n, 'local', false, scope); break;
        case 'assign': if (st.target && st.target.t === 'id') add(st.target.name, 'local', false, scope); break;
        case 'for': case 'foreach': add(st.var, 'local', false, scope); walk(st.body, scope); break;
        case 'if': for (const b of st.branches) walk(b.body, scope); walk(st.elseBody, scope); break;
        case 'while': walk(st.body, scope); break;
        case 'try': walk(st.body, scope); walk(st.except, scope); break;
        default:
      }
    }
  };
  for (const mod of mods) {
    for (const v of mod.vars) add(v.name, 'var', v.exported, '');
    for (const [l, m] of mod.methods) {
      if (l.includes('#')) continue;
      add(m.name, 'method', m.exported, '');
      for (const p of m.params) add(p.name, 'local', false, m.lname);
      walk(m.body, m.lname);
    }
    walk(mod.body, '');
  }
  return out;
}

// The identifiers of a module's text with their places, past its comments, strings and dates:
// [{ l, text, s, line, col, member }] (member: after a dot — a property, no name of the module); and its
// methods' lines: [{ l, from, to }].
export function moduleIdentifiers(source) {
  const src = String(source || '');
  const ids = [];
  const methods = [];
  let line = 1, bol = 0, prev = '', open = null;
  for (let i = 0; i < src.length;) {
    const c = src[i];
    if (c === '\n') { line++; bol = i + 1; i++; continue; }
    if (c === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === '"' || c === '\'') {
      // A string (its "" is a quote, it goes on past line ends), a date.
      i++;
      while (i < src.length) {
        if (src[i] === '\n') { line++; bol = i + 1; }
        if (src[i] === c) { if (c === '"' && src[i + 1] === '"') { i += 2; continue; } i++; break; }
        i++;
      }
      prev = c;
      continue;
    }
    if (c === '#' || c === '&') {
      // A preprocessor line or an annotation: its words are the language's.
      if (c === '#' || /[\p{L}]/u.test(src[i + 1] || '')) { while (i < src.length && src[i] !== '\n' && src[i] !== '(') i++; prev = ''; continue; }
    }
    const m = /^[\p{L}_][\p{L}\d_]*/u.exec(src.slice(i, i + 200));
    if (m) {
      const text = m[0], l = text.toLowerCase();
      if (open === true) { open = { l, from: line }; methods.push(open); }
      else if (l === 'процедура' || l === 'функция' || l === 'procedure' || l === 'function') { if (prev !== '.') open = true; }
      else if (l === 'конецпроцедуры' || l === 'конецфункции' || l === 'endprocedure' || l === 'endfunction') { if (open && open !== true) open.to = line; open = null; }
      ids.push({ l, text, s: i, line, col: i - bol + 1, member: prev === '.' });
      i += text.length;
      prev = 'a';
      continue;
    }
    if (!/\s/.test(c)) prev = c;
    i++;
  }
  for (const m of methods) if (!m.to) m.to = line;
  return { ids, methods };
}
