// The client's part of the platform in a run of the code: the methods Начать… that call a procedure
// when they are done, the functions …Асинх that give an Обещание, the dialogs whose answer the mocks
// hold (mocks.values by the question) and the state of the client's window.
import { platformEntry } from './bsl-arg-types.mjs';
import { mockKey, answerValue } from './mocks.mjs';

// As DIALOG_QUESTION of the interpreter, which imports this module.
const DIALOG_ANSWER = 'Ответ на вопрос: ';
const CL_UNDEF = { k: 'undef' };
const clStr = (v) => ({ k: 'str', v });
const clBool = (v) => ({ k: 'bool', v });
const clPromise = (value, error = null) => ({ k: 'promise', value: value || CL_UNDEF, error });

// What a method Начать… does, by the noun of its name: the method without waiting.
const CL_VERBS = {
  'чтение': 'прочитать', 'запись': 'записать', 'закрытие': 'закрыть', 'открытие': 'открыть', 'создание': 'создать', 'переход': 'перейти', 'пропуск': 'пропустить', 'разделение': 'разделить',
  'копированиев': 'копироватьв', 'сбросбуферов': 'сброситьбуферы', 'разделениеначастипо': 'разделитьначастипо', 'чтениевбуфердвоичныхданных': 'прочитатьвбуфердвоичныхданных',
  'чтениесимволов': 'прочитатьсимволы', 'записьсимволов': 'записатьсимволы', 'записьбуферадвоичныхданных': 'записатьбуфердвоичныхданных', 'записьвложений': 'записатьвложения', 'записьотображаемогообъекта': 'записатьотображаемыйобъект',
  'записьстроки': 'записатьстроку', 'чтениестроки': 'прочитатьстроку', 'созданиевременногофайла': 'создатьвременныйфайл', 'записьфайладляпечати': 'записатьфайлдляпечати',
  'проверкусуществования': 'существует', 'проверкуэтофайл': 'этофайл', 'проверкуэтокаталог': 'этокаталог', 'получениеразмера': 'размер', 'получениетолькочтения': 'получитьтолькочтение',
  'получениеневидимости': 'получитьневидимость', 'получениевремениизменения': 'получитьвремяизменения', 'получениеуниверсальноговремениизменения': 'получитьуниверсальноевремяизменения',
  'установкуразмера': 'установитьразмер', 'установкутолькочтения': 'установитьтолькочтение', 'установкуневидимости': 'установитьневидимость', 'установкувремениизменения': 'установитьвремяизменения',
  'установкууниверсальноговремениизменения': 'установитьуниверсальноевремяизменения', 'получениедвоичныхданных': 'получитьдвоичныеданные', 'получениебуферадвоичныхданных': 'получитьбуфердвоичныхданных',
};
// A noun with a tail the verb keeps: ЧтениеЦелого16 — ПрочитатьЦелое16.
const CL_STEMS = [['чтениецелого', 'прочитатьцелое'], ['записьцелого', 'записатьцелое'], ['чтениебайта', 'прочитатьбайт'], ['записьбайта', 'записатьбайт'], ['чтение', 'прочитать'], ['запись', 'записать'], ['открытие', 'открыть'], ['пропуск', 'пропустить']];
const CL_GLOBAL = {
  'поискфайлов': 'найтифайлы', 'копированиефайла': 'копироватьфайл', 'перемещениефайла': 'переместитьфайл', 'удалениефайлов': 'удалитьфайлы', 'созданиекаталога': 'создатькаталог',
  'получениекаталогавременныхфайлов': 'каталогвременныхфайлов', 'получениекаталогадокументов': 'каталогдокументов', 'получениерабочегокаталогаданныхпользователя': 'рабочийкаталогданныхпользователя',
  'созданиедвоичныхданныхизфайла': 'создатьдвоичныеданныеизфайла', 'подключениерасширенияработысфайлами': 'подключитьрасширениеработысфайлами', 'установкурасширенияработысфайлами': 'установитьрасширениеработысфайлами',
  'подключениерасширенияработыскриптографией': 'подключитьрасширениеработыскриптографией', 'установкурасширенияработыскриптографией': 'установитьрасширениеработыскриптографией',
  'запросразрешенияпользователя': 'запроситьразрешениепользователя', 'запускприложения': 'запуститьприложение',
};
// Those that give the path they were given to write to.
const CL_PATH = { 'копироватьфайл': 1, 'переместитьфайл': 1, 'создатькаталог': 0 };
// Записать of a document or of data tells that the writing took place.
const CL_WROTE = /^(табличныйдокумент|текстовыйдокумент|графическаясхема|форматированныйдокумент|документpdf)$/;

// The Russian name of a platform's method, in lower case; '' when it is not one of the type.
function clName(type, l) {
  const catalog = globalThis.BslPlatformCatalog;
  if (!type) {
    if (!catalog) return l;
    if (!catalog.clientNames) { catalog.clientNames = new Map(); for (const [ru, m] of Object.entries(catalog.g.m)) { catalog.clientNames.set(ru, ru); catalog.clientNames.set(String(m[1]).toLowerCase(), ru); } }
    return catalog.clientNames.get(l) || '';
  }
  const entry = platformEntry(type), m = entry && entry.methods.get(l);
  return m ? m[0].toLowerCase() : '';
}

// The method called with the other arguments of the call, as if it stood there itself.
function clCall(a, obj, name, node, list, from) {
  const args = node.args.slice(from).map((x, i) => (x ? { ...x, given: list[from + i] } : x));
  const call = { ...node, awaited: true, args, callee: { ...node.callee, name, lname: name } };
  return a.force(obj ? a.callMethod(obj, name, name, call) : clGlobal(a, name, list.slice(from), call) ?? a.builtin(name, call));
}

// The functions of the client the interpreter has not elsewhere; undefined — another one.
function clGlobal(a, l, list, node) {
  const at = (i) => (list[i] && list[i].value ? a.force(list[i].value) : CL_UNDEF);
  const state = (a.clientState ||= {});
  switch (l) {
    case 'подключитьрасширениеработысфайлами': case 'подключитьрасширениеработыскриптографией': case 'запроситьразрешениепользователя': {
      const given = clAnswer(a, a.text(node));
      if (given) return given;
      a.note('assumption', a.text(node) + ': Истина, как в тонком клиенте');
      return clBool(true);
    }
    case 'установитьрасширениеработысфайлами': case 'установитьрасширениеработыскриптографией': return CL_UNDEF;
    case 'каталогдокументов': return clFolder(a, node, 'C:\\Users\\User\\Documents\\');
    case 'рабочийкаталогданныхпользователя': return clFolder(a, node, 'C:\\Users\\User\\AppData\\Roaming\\1C\\1cv8\\App\\');
    case 'текущийвариантинтерфейсаклиентскогоприложения': return clAnswer(a, a.text(node)) || { k: 'enum', text: 'ВариантИнтерфейсаКлиентскогоПриложения.Такси' };
    case 'создатьдвоичныеданныеизфайла': return a.force(a.construct({ t: 'new', name: 'ДвоичныеДанные', ltype: 'двоичныеданные', type: 'ДвоичныеДанные', args: node.args, line: node.line }));
    case 'установитьзаголовокклиентскогоприложения': state.title = at(0); return CL_UNDEF;
    case 'получитьзаголовокклиентскогоприложения': return state.title;
    case 'установитькраткийзаголовокприложения': state.short = at(0); return CL_UNDEF;
    case 'получитькраткийзаголовокприложения': return state.short;
    case 'установитьзапретзасыпаниякомпьютера': state.awake = at(0); return CL_UNDEF;
    case 'получитьзапретзасыпаниякомпьютера': return state.awake || clBool(false);
    case 'текущийсеанстестируется': case 'запрещенооткрытиеформ': return clAnswer(a, a.text(node)) || clBool(false);
    case 'основнойсервердоступен': return clAnswer(a, a.text(node)) || clBool(true);
    case 'сигнал': case 'состояние': case 'обработкапрерыванияпользователя': case 'закрытьсправку': return CL_UNDEF;
    default: return undefined;
  }
}

// A folder of the user's computer: the one the mocks give, else the usual one.
function clFolder(a, node, path) {
  const given = clAnswer(a, a.text(node));
  if (given) return given;
  a.note('assumption', a.text(node) + ': ' + path);
  return clStr(path);
}

// КлиентскоеПриложение: what the code set is what it reads.
function clApplication(a, ru, list, node) {
  const at = (i) => (list[i] && list[i].value ? list[i].value : CL_UNDEF), held = (a.clientState ||= {});
  const set = /^установить(.+)$/.exec(ru), get = /^получить(.+)$/.exec(ru);
  if (set) { held[set[1]] = at(0); return CL_UNDEF; }
  if (get) return clAnswer(a, a.text(node)) || held[get[1]];
  if (ru === 'текущийвариантинтерфейса') return clAnswer(a, a.text(node)) || { k: 'enum', text: 'ВариантИнтерфейсаКлиентскогоПриложения.Такси' };
  if (ru === 'текущийвариантосновногошрифта') return clAnswer(a, a.text(node)) || { k: 'enum', text: 'ВариантОсновногоШрифтаКлиентскогоПриложения.Обычный' };
  return undefined;
}

// ---------- files between the client and the server ----------
const clValue = (list, i) => (list[i] && list[i].value && list[i].value.k !== 'undef' ? list[i].value : null);
const clNode = (v) => ({ t: 'lit', given: { value: v, ref: null } });
function clMade(a, type, props) {
  const rec = Object.assign(a.newRec(type), { exactType: true, ownText: type });
  for (const [names, v] of props) for (const n of names.split(' ')) rec.props.set(n, v);
  return rec;
}
const clName1 = (path) => path.slice(Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/')) + 1);
/** ОписаниеПередаваемогоФайла(Имя, Хранение): what it is made with, as its properties. */
export const clientFileToMove = (a, name, place) => Object.assign(clMade(a, 'ОписаниеПередаваемогоФайла', [['имя name', name || clStr('')], ['хранение location', place || clStr('')]]), { clMove: true });
// A reference to a file: its name, its bytes.
function clFileRef(a, path, data) {
  const name = clName1(path), dot = name.lastIndexOf('.');
  return Object.assign(clMade(a, 'СсылкаНаФайл', [['имя name', clStr(name)], ['расширение extension', clStr(dot < 0 ? '' : name.slice(dot))]]), { clPath: path, clData: data });
}
function clRefMethod(a, obj, ru, node) {
  const file = { ...node, args: [], callee: { ...node.callee } };
  if (ru === 'размер') return a.force(a.callMethod(obj.clData, 'Размер', 'размер', file));
  if (ru === 'получитькакдвоичныеданныеасинх') return clPromise(obj.clData);
  if (ru === 'получитькакстрокуасинх') return clPromise(a.force(a.builtin('получитьстрокуиздвоичныхданных', { ...node, args: [clNode(obj.clData), ...node.args] })));
  return undefined;
}
// A file put to the temporary storage: its address and its reference.
function clPut(a, node, path, address, owner) {
  const line = { line: node.line };
  const data = a.force(a.construct({ t: 'new', typeName: 'ДвоичныеДанные', ltype: 'двоичныеданные', args: [clNode(clStr(path))], ...line }));
  const where = address && address.k === 'str' && address.v ? address : owner;
  const put = a.force(a.builtin('поместитьвовременноехранилище', { ...node, args: [clNode(data), ...(where ? [clNode(where)] : [])] }));
  return { address: put, ref: clFileRef(a, path, data) };
}
const clPlaced = (a, x) => clMade(a, 'ОписаниеПомещенногоФайла', [['адрес address', x.address], ['ссылканафайл fileref', x.ref], ['помещениефайлаотменено putfilecanceled', clBool(false)]]);
const clMoved = (a, path, place) => clMade(a, 'ОписаниеПереданногоФайла', [['имя name', clStr(clName1(path))], ['полноеимя fullname', clStr(path)], ['хранение location', place]]);
// Data of the temporary storage written to a file of the client.
function clGet(a, node, address, path) {
  const data = a.force(a.builtin('получитьизвременногохранилища', { ...node, args: [clNode(address)] }));
  if (data.k === 'unknown') return null;
  a.callMethod(data, 'Записать', 'записать', { ...node, statement: true, args: [clNode(clStr(path))], callee: { ...node.callee, name: 'Записать', lname: 'записать' } });
  return clMoved(a, path, address);
}
// The name and the place of ОписаниеПередаваемогоФайла.
function clToMove(a, v) {
  if (v.k === 'str') return { name: v.v, place: CL_UNDEF };
  const f = (n) => (v.props && v.props.has(n) ? a.force(v.props.get(n)) : CL_UNDEF), name = f('имя');
  return name.k === 'str' ? { name: name.v, place: f('хранение') } : null;
}
const clArray = (items) => ({ k: 'array', items, conds: items.map(() => null) });

// undefined — not one of them, null — its value is not known; else the values of the continuation.
function clTransfer(a, name, list, node) {
  const many = (v) => (v && v.k === 'array' && !(v.conds || []).some(Boolean) ? v.items.map((x) => clToMove(a, a.force(x))) : null);
  const asked = (i) => { const v = clValue(list, i); return !v || v.k !== 'bool' || v.v; };
  switch (name) {
    // ХодВыполнения, ПередНачалом, Адрес, Путь, Форма
    case 'поместитьфайлнасервер': {
      const path = clValue(list, 3);
      if (!path || path.k !== 'str') return null;
      return [clPlaced(a, clPut(a, node, path.v, clValue(list, 2), clValue(list, 4)))];
    }
    case 'поместитьфайлынасервер': {
      const files = many(clValue(list, 2));
      return files && files.every(Boolean) ? [clArray(files.map((f) => clPlaced(a, clPut(a, node, f.name, null, clValue(list, 3)))))] : null;
    }
    // Адрес, Файл, Интерактивно, Форма: the result, the address, the file chosen.
    case 'поместитьфайл': {
      const path = clValue(list, 1);
      if (asked(2) || !path || path.k !== 'str') return null;
      return [clBool(true), clPut(a, node, path.v, clValue(list, 0), clValue(list, 3)).address, path];
    }
    case 'поместитьфайлы': {
      const files = many(clValue(list, 0));
      if (asked(1) || !files || !files.every(Boolean)) return null;
      return [clArray(files.map((f) => { const x = clPut(a, node, f.name, null, clValue(list, 2)); return clMoved(a, f.name, x.address); }))];
    }
    case 'получитьфайлссервера': {
      const address = clValue(list, 0), path = clValue(list, 1);
      if (!address || !path || path.k !== 'str' || clName1(path.v) === path.v) return null;
      const got = clGet(a, node, address, path.v);
      return got && [got];
    }
    case 'получитьфайлы': case 'получитьфайлыссервера': {
      const files = many(clValue(list, 0)), folder = clValue(list, 1);
      if ((name === 'получитьфайлы' && asked(2)) || !files || !files.every(Boolean) || !folder || folder.k !== 'str') return null;
      const got = files.map((f) => clGet(a, node, f.place, folder.v.replace(/\\?$/, '\\') + clName1(f.name)));
      return got.every(Boolean) ? [clArray(got)] : null;
    }
    default: return undefined;
  }
}
const CL_TRANSFER = { 'помещениефайланасервер': 'поместитьфайлнасервер', 'помещениефайловнасервер': 'поместитьфайлынасервер', 'помещениефайла': 'поместитьфайл', 'помещениефайлов': 'поместитьфайлы', 'получениефайлассервера': 'получитьфайлссервера', 'получениефайлов': 'получитьфайлы', 'получениефайловссервера': 'получитьфайлыссервера' };

// The answer of the mocks by a question; null — none given.
function clAnswer(a, question) {
  const key = mockKey(question), values = a.mocks.values;
  return a.dialogAnswers.has(key) ? answerValue(a.dialogAnswers.get(key), question) : values && values.has(key) ? answerValue(values.get(key), question) : null;
}

// A question of a dialog: its answer, else what «ОК» gives at once (own), else unknown till it is given.
function clAsk(a, node, question, { title = '', variants = [], own = null, shown = '' } = {}) {
  const key = DIALOG_ANSWER + question.replace(/\s+/g, ' ').trim().slice(0, 150);
  const given = clAnswer(a, key);
  if (a.probe) {
    const was = (a.probe.dialogs ||= new Map()).get(key), mine = !!(a.frame && a.frame.method === a.probe.method);
    if (was) was.own = was.own || mine;
    else a.probe.dialogs.set(key, { question: key, text: question, title, variants, default: shown, own: mine });
  }
  if (given) return given;
  if (a.options.dialogs === 'unknown') return { k: 'unknown', text: key };
  if (own) { a.note('assumption', 'диалог «' + question + '»: ' + (shown || 'значение, с которым он открыт')); return own; }
  return { k: 'unknown', text: key };
}
const clText = (a, x) => { const v = x && x.value ? a.force(x.value) : null; return v && v.k === 'str' ? v.v.trim() : ''; };

// ВвестиЧисло and the like: [the value shown, the words of the question].
const CL_INPUT = { 'числа': 'Число', 'число': 'Число', 'строки': 'Строка', 'строку': 'Строка', 'даты': 'Дата', 'дату': 'Дата', 'значения': 'Значение', 'значение': 'Значение' };
function clInput(a, ru, list, node) {
  const m = /^(ввести|показатьввод)(числ[ао]|строк[иу]|дат[ыу]|значени[яе])(асинх)?$/.exec(ru);
  if (!m) return undefined;
  const from = m[1] === 'показатьввод' ? 1 : 0, shownValue = list[from] && list[from].value ? a.force(list[from].value) : CL_UNDEF;
  const hint = clText(a, list[from + 1]);
  const own = shownValue.k === 'undef' || shownValue.k === 'unknown' ? null : shownValue;
  const value = clAsk(a, node, (hint || 'Введите ' + CL_INPUT[m[2]].toLowerCase()), { own });
  if (from) return a.continueWith(list[0] && a.force(list[0].value), [value], 'ввод значения');
  if (m[3]) return clPromise(value);
  // The modal one puts the value into the variable and tells whether it was given.
  if (value.k === 'undef') return clBool(false);
  if (list[0] && list[0].ref) list[0].ref(value);
  return value.k === 'unknown' ? { k: 'unknown', text: a.text(node) } : clBool(true);
}

// The items of a list of values by their presentations.
function clItems(a, list) {
  return list.items.map((item) => {
    const f = (k) => (item && item.k === 'struct' && item.map.get(k) ? a.force(item.map.get(k).value) : CL_UNDEF);
    const title = f('представление'), value = f('значение');
    return { item, value, text: title.k === 'str' && title.v ? title.v : String(a.stringOf(value) ?? '') };
  });
}
function clChoice(a, ru, list, what, node, from, at) {
  const title = clText(a, list[from]), items = clItems(a, what), start = list[at] && list[at].value ? a.force(list[at].value) : null;
  const first = items.find((x) => x.item === start) || items[0];
  const answer = clAsk(a, node, title || 'Выберите элемент', { variants: items.map((x) => ({ value: x.text, text: x.text })), own: first ? first.item : CL_UNDEF, shown: first ? first.text : '' });
  if (answer.k !== 'str' && !items.some((x) => x.item === answer)) { const hit = items.find((x) => x.value.k === answer.k && String(x.value.text ?? x.value.v) === String(answer.text ?? answer.v)); return hit ? hit.item : answer; }
  if (answer.k !== 'str') return answer;
  const hit = items.find((x) => x.text.toLowerCase() === answer.v.toLowerCase());
  return hit ? hit.item : { k: 'unknown', text: a.text(node) };
}
function clValueList(a, obj, ru, list, node) {
  if (obj.conds && obj.conds.some(Boolean)) return undefined;
  const callback = /^показать/.test(ru), from = callback ? 1 : 0;
  const give = (value) => (callback ? a.continueWith(list[0] && a.force(list[0].value), [value], 'выбор из списка') : /асинх$/.test(ru) ? clPromise(value) : value);
  if (/^(выбратьэлемент(асинх)?|показатьвыборэлемента)$/.test(ru)) return give(clChoice(a, ru, list, obj, node, from, from + 1));
  if (/^(отметитьэлементы(асинх)?|показатьотметкуэлементов)$/.test(ru)) {
    const answer = clAsk(a, node, clText(a, list[from]) || 'Отметьте элементы', { variants: clItems(a, obj).map((x) => ({ value: x.text, text: x.text })), own: obj, shown: 'пометки списка' });
    if (answer.k === 'array' && answer !== obj) {
      const names = answer.items.map((x) => a.force(x)).filter((x) => x.k === 'str').map((x) => x.v.toLowerCase());
      for (const x of clItems(a, obj)) a.setMember(x.item, 'Пометка', 'пометка', clBool(names.includes(x.text.toLowerCase())), node);
    }
    const ok = answer.k !== 'undef';
    return ru === 'отметитьэлементы' ? clBool(ok) : give(ok ? obj : CL_UNDEF);
  }
  return undefined;
}

// ДиалогВыбораФайла: the files chosen, as an array; the dialog keeps the first.
function clFileDialog(a, obj, ru, list, node) {
  const callback = ru === 'показать';
  if (!callback && ru !== 'выбрать' && ru !== 'выбратьасинх') return undefined;
  const prop = (l) => { const v = obj.props.get(l); return v ? a.force(v) : CL_UNDEF; };
  const title = prop('заголовок'), mode = prop('режим').k === 'enum' ? prop('режим').text : String((obj.args && obj.args[0] && a.force(obj.args[0]).text) || '');
  const folder = /ВыборКаталога|ChooseDirectory/i.test(mode), before = prop('полноеимяфайла');
  const answer = clAsk(a, node, (title.k === 'str' && title.v.trim()) || (folder ? 'Выбор каталога' : 'Выбор файла'), {});
  let files = answer;
  if (answer.k === 'str') files = { k: 'array', items: [answer], conds: [null] };
  if (files.k === 'array' && files.items.length) {
    a.setMember(obj, folder ? 'Каталог' : 'ПолноеИмяФайла', folder ? 'каталог' : 'полноеимяфайла', files.items[0], node);
    if (!folder) obj.props.set('выбранныефайлы', { ...files, fixed: true });
  } else if (files.k === 'unknown') for (const l of folder ? ['каталог'] : ['полноеимяфайла', 'выбранныефайлы']) obj.props.set(l, { k: 'unknown', text: files.text });
  else if (before.k === 'undef') obj.props.delete('полноеимяфайла');
  if (callback) return a.continueWith(list[0] && a.force(list[0].value), [files], 'выбор файла');
  if (ru === 'выбратьасинх') return clPromise(files);
  return files.k === 'unknown' ? { k: 'unknown', text: a.text(node) } : clBool(files.k !== 'undef');
}

// The dialogs of a period, a colour, a font: what they were opened with, or the answer.
const CL_EDIT = { 'диалогредактированиястандартногопериода': 'период', 'диалогвыборацвета': 'цвет', 'диалогвыборашрифта': 'шрифт', 'диалограсписаниярегламентногозадания': 'расписание', 'конструкторформатнойстроки': 'текст', 'конструкторзапроса': 'текст' };
function clEditDialog(a, obj, type, ru, list, node) {
  if (!/^(показать|редактировать|выбрать|открыть(модально)?)(асинх)?$/.test(ru)) return undefined;
  const l = CL_EDIT[type], held = obj.props.get(l), own = held ? a.force(held) : null;
  const answer = clAsk(a, node, ({ 'период': 'Выберите период', 'цвет': 'Выбор цвета', 'шрифт': 'Выбор шрифта', 'расписание': 'Расписание', 'текст': 'Конструктор' })[l], { own: own && own.k !== 'unknown' ? own : null });
  if (answer.k !== 'undef' && answer.k !== 'unknown') obj.props.set(l, answer);
  if (ru === 'показать') return a.continueWith(list[0] && a.force(list[0].value), [answer], 'диалог закрыт');
  if (/асинх$/.test(ru)) return clPromise(answer);
  return answer.k === 'unknown' ? { k: 'unknown', text: a.text(node) } : clBool(answer.k !== 'undef');
}

/** A method or a function of the client; undefined — not one of them, the usual way goes on. */
export function clientCall(a, obj, type, l, node) {
  if (obj && !type) return undefined;
  const ru = clName(type, l);
  if (!ru) return undefined;
  const starts = /^начать/.test(ru), async = /асинх$/.test(ru);
  if (!obj) {
    const plain = !starts && !async && !/^(ввести|показатьввод)/.test(ru);
    if (plain && !/^(подключитьрасширение|установитьрасширение|запроситьразрешение|установить(краткий)?заголовок|получить(краткий)?заголовок|установитьзапрет|получитьзапрет|каталогдокументов$|рабочийкаталогданныхпользователя$|текущийвариантинтерфейса|текущийсеанс|запрещенооткрытие|основнойсервер|сигнал$|состояние$|обработкапрерывания|закрытьсправку)/.test(ru)) return undefined;
    if (/^(вопрос|предупреждение|открытьформу)асинх$/.test(ru)) return undefined;
  } else if (!starts && !async && !(type === 'списокзначений' && /^(выбратьэлемент|отметитьэлементы|показать)/.test(ru)) && type !== 'диалогвыборафайла' && type !== 'клиентскоеприложение' && type !== 'ссылканафайл' && !CL_EDIT[type]) return undefined;

  const list = a.argList(node.args);
  for (const x of list) if (x.value) x.value = a.force(x.value);
  if (type === 'клиентскоеприложение') { const r = clApplication(a, ru, list, node); return r !== undefined ? r : { again: { ...node, args: node.args.map((x, i) => (x ? { ...x, given: list[i] } : x)) } }; }
  if (type === 'ссылканафайл') { const r = obj.clData && clRefMethod(a, obj, ru, node); if (r) return r; }
  const redo = () => ({ ...node, args: node.args.map((x, i) => (x ? { ...x, given: list[i] } : x)) });
  if (!obj) {
    const input = clInput(a, ru, list, node);
    if (input !== undefined) return input;
    if (!starts && !async) { const r = clGlobal(a, ru, list, node); return r !== undefined ? r : { again: redo() }; }
  } else {
    const r = type === 'списокзначений' ? clValueList(a, obj, ru, list, node) : type === 'диалогвыборафайла' ? clFileDialog(a, obj, ru, list, node) : CL_EDIT[type] ? clEditDialog(a, obj, type, ru, list, node) : undefined;
    if (r !== undefined) return r;
  }

  const noun = starts ? ru.slice(6) : '';
  const stem = starts && CL_STEMS.find(([n]) => noun.startsWith(n));
  const moves = obj ? '' : async ? ru.slice(0, -5) : CL_TRANSFER[noun];
  if (moves && Object.values(CL_TRANSFER).includes(moves)) {
    const notify = starts && list[0] && list[0].value && list[0].value.k === 'notify' ? list[0].value : null;
    const from = starts ? 1 : 0;
    try {
      const got = clTransfer(a, moves, list.slice(from), node);
      if (got) return async ? clPromise(got[0]) : a.continueWith(notify, got, 'файл передан');
    } catch (e) {
      if (!(e && e.constructor && e.constructor.name === 'BslException')) throw e;
      if (async) return clPromise(CL_UNDEF, e.message);
      if (!notify) throw e;
      return a.continueFailed(notify, e);
    }
    return { again: redo() };
  }
  const name = async ? ru.slice(0, -5) : obj ? CL_VERBS[noun] || (stem ? stem[1] + noun.slice(stem[0].length) : '') : CL_GLOBAL[noun];
  // Cryptography, add-ins, the devices: what they give is asked, and the continuation goes on with it.
  if (starts && !name && !/^начатьтранзакцию$/.test(ru)) {
    const notify = list[0] && list[0].value;
    if (!notify || notify.k !== 'notify') return { again: redo() };
    const question = a.text(node), count = a.notifyCount(notify);
    a.note('assumption', question + ': результат задаётся ответом');
    return a.continueWith(notify, count === 1 ? [] : [clAnswer(a, question) || { k: 'unknown', text: question }, ...Array.from({ length: Math.max(0, count - 2) }, (x, i) => ({ k: 'unknown', text: question + ' #' + (i + 2) }))], 'завершено');
  }
  if (!name || (obj && !clName(type, name)) || (!obj && !clName('', name) && !/^(создатьдвоичныеданныеизфайла|запуститьприложение)$/.test(name))) return { again: redo() };
  // The application started: its code is known only when it is waited for.
  const value = (given, r) => {
    if (!obj && Object.hasOwn(CL_PATH, name)) return given[CL_PATH[name]] && given[CL_PATH[name]].value || CL_UNDEF;
    if (obj && name === 'записать' && CL_WROTE.test(type)) return clBool(true);
    return r;
  };
  const run = (from) => {
    if (!obj && name === 'запуститьприложение') {
      a.action('run', 'ЗапуститьПриложение ' + (clText(a, list[from]) || ''), node);
      const wait = list[from + 2] && list[from + 2].value;
      return wait && wait.k === 'bool' && wait.v ? clAnswer(a, a.text(node)) || { k: 'unknown', text: a.text(node) } : CL_UNDEF;
    }
    return value(list.slice(from), clCall(a, obj, name, node, list, from));
  };
  if (async) {
    try { return clPromise(run(0)); } catch (e) {
      // The client adds the words of the system to an absent file.
      if (e && e.constructor && e.constructor.name === 'BslException') return clPromise(CL_UNDEF, e.message.replace(/(Файл не обнаружен '[^']*')$/, name === 'создатьдвоичныеданныеизфайла' ? '$1. 2(0x00000002): Не удается найти указанный файл. ' : '$1'));
      throw e;
    }
  }
  const notify = list[0] && list[0].value;
  if (!notify || notify.k !== 'notify') { if (notify && notify.k === 'unknown') return { again: redo() }; run(1); return CL_UNDEF; }
  let r;
  try { r = run(1); } catch (e) {
    if (!(e && e.constructor && e.constructor.name === 'BslException')) throw e;
    a.continueFailed(notify, e, ru);
    return CL_UNDEF;
  }
  const silent = r.k === 'undef' && (obj ? !/^получить|^найти/.test(name) : /^(удалитьфайлы|установить)/.test(name));
  return a.continueWith(notify, silent ? [] : [r], 'завершено ' + name);
}
