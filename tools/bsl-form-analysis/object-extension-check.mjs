// Source links of managed forms, independent of whether their own module exists.
import { parseFormXml } from './form-model.mjs';
import { parsePredefined, parseEnumValues } from './object-meta.mjs';

const formLinkLineAt = (text, offset) => text.slice(0, offset).split('\n').length;
const formLinkIssue = (line, message, kind = 'compile', extra = {}) => ({ line, col: 1, endCol: 0, message, kind, method: '', source: 'config', certain: true, context: [], ...extra });
const formLinkBody = text => String(text || '').split(/<BaseForm\b/)[0].replace(/<!--[\s\S]*?-->/g, m => m.replace(/[^\r\n]/g, ' '));
const formLinkProperty = (xml, name) => (new RegExp('<' + name + '\\b[^>]*>([^<]*)</' + name + '>').exec(xml || '') || [])[1] || '';
const formLinkUuid = xml => (/<(?:Form|CommonForm)\b[^>]*\buuid=["']([^"']+)["']/.exec(xml || '') || [])[1] || '';
const FORM_LINK_VALUE_DIRS = { Catalog: 'Catalogs', Enum: 'Enums', ChartOfAccounts: 'ChartsOfAccounts', ChartOfCharacteristicTypes: 'ChartsOfCharacteristicTypes', ChartOfCalculationTypes: 'ChartsOfCalculationTypes' };

export function checkFormLinks(index, { xml, rel, owner = '' }) {
  const text = formLinkBody(xml), source = index.source, errors = [], unchecked = [];
  const configuration = source.read(owner, 'Configuration.xml') || '';
  const extension = !!owner || /<ConfigurationExtensionPurpose>/.test(configuration);
  const baseAvailable = !!owner && !!source.read('', 'Configuration.xml');
  const module = rel.replace(/\/Ext\/Form\.xml$/, '/Ext/Form/Module.bsl');
  const names = new Set();
  let handlers = 0, inherited = 0, adopted = false, references = 0;
  const moduleOwners = extension ? [owner, ''] : ['', ...(source.extensions || [])];
  for (const partOwner of new Set(moduleOwners)) {
    const content = source.read(partOwner, module);
    if (content == null) continue;
    for (const match of content.matchAll(/^\s*(?:(?:Асинх|Async)\s+)?(?:Процедура|Функция|Procedure|Function)\s+([\p{L}_][\p{L}\p{N}_]*)\s*\(/gimu)) names.add(match[1].toLowerCase());
  }
  for (const h of parseFormXml(text).handlers) {
    const handler = String(h.handler || '').trim();
    if (handler) handlers++;
    if (!handler || names.has(handler.toLowerCase())) continue;
    if (extension && !baseAvailable) {
      inherited++;
      unchecked.push({ path: rel, reason: 'Cannot resolve inherited handler ' + handler + ': base configuration context is absent.' });
      continue;
    }
    const where = h.command ? 'действие команды ' + h.command : 'событие ' + h.name + (h.owner ? ' элемента ' + h.owner : ' формы');
    errors.push(formLinkIssue(formLinkLineAt(text, h.from), 'Не найден обработчик ' + handler + ' в модуле формы Ext/Form/Module.bsl (' + where + (h.callType ? ', ' + h.callType : '') + ')', 'runtime'));
  }
  if (!extension) return { errors, unchecked, extension, baseAvailable, handlers, inherited, adopted, references };

  const descriptor = rel.replace(/\/Ext\/Form\.xml$/, '.xml'), own = source.read(owner, descriptor) || '';
  adopted = formLinkProperty(own, 'ObjectBelonging') === 'Adopted';
  if (adopted) {
    const link = formLinkProperty(own, 'ExtendedConfigurationObject').trim();
    const main = baseAvailable ? source.read('', descriptor) : null;
    if (!link) errors.push(formLinkIssue(1, 'Заимствованная форма: отсутствует ExtendedConfigurationObject (' + descriptor + ')'));
    else if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(link)) errors.push(formLinkIssue(1, 'Заимствованная форма: неверный UUID ExtendedConfigurationObject (' + descriptor + ')'));
    else if (!baseAvailable) unchecked.push({ path: descriptor, reason: 'Cannot resolve ExtendedConfigurationObject: base configuration context is absent.' });
    else if (!main || !formLinkUuid(main) || formLinkUuid(main).toLowerCase() !== link.toLowerCase()) errors.push(formLinkIssue(1, 'ExtendedConfigurationObject не соответствует основной форме того же владельца (' + descriptor + ')'));
  }

  const seen = new Set();
  for (const match of text.matchAll(/<(?:[\w.-]+:)?(?:Value|value)\b[^>]*\bxsi:type=["'](?:[\w.-]+:)?DesignTimeRef["'][^>]*>\s*([^<]+)\s*<\//g)) {
    const reference = match[1].trim(), parts = reference.split('.'), [kind, name] = parts, dir = FORM_LINK_VALUE_DIRS[kind];
    const enumMember = kind === 'Enum' && parts.length === 4 && parts[2] === 'EnumValue';
    const value = enumMember ? parts[3] : parts[2];
    if (!dir || !(parts.length === 3 || enumMember) || !value || /^(EmptyRef|EmptyReference)$/i.test(value) || seen.has(reference)) continue;
    seen.add(reference);
    references++;
    const descriptorPath = dir + '/' + name + '.xml', borrowed = source.read(owner, descriptorPath);
    const values = kind === 'Enum' ? parseEnumValues(borrowed) : parsePredefined(source.read(owner, dir + '/' + name + '/Ext/Predefined.xml'));
    if (borrowed && values.some(v => v.name.toLowerCase() === value.toLowerCase())) continue;
    // The platform loads such a form (8.5.1, an enum value of the base on a borrowed form): the Designer only
    // borrows the value along with the form. A warning, not a refusal of the load.
    const message = borrowed ? 'Предопределённое значение ' + reference + ' не заимствовано в расширение' : 'Объект предопределённого значения ' + reference + ' не заимствован в расширение';
    errors.push(formLinkIssue(formLinkLineAt(text, match.index), message + ': конфигуратор заимствует его вместе с формой, загрузка проходит', 'compile', { severity: 'warning', certain: false }));
  }

  // A common picture of the form: the Designer borrows the pictures of a form it borrows; the platform loads a
  // form with a base picture not borrowed (8.5.1), so that is a warning, and a picture of no configuration a mistake.
  const pictures = new Set();
  for (const match of text.matchAll(/<xr:Ref>\s*CommonPicture\.([^<\s.]+)\s*<\/xr:Ref>/g)) {
    const name = match[1];
    if (pictures.has(name.toLowerCase())) continue;
    pictures.add(name.toLowerCase());
    if (source.read(owner, 'CommonPictures/' + name + '.xml') != null) continue;
    const inBase = baseAvailable && source.read('', 'CommonPictures/' + name + '.xml') != null;
    if (inBase) errors.push(formLinkIssue(formLinkLineAt(text, match.index), 'Общая картинка ' + name + ' не заимствована в расширение: конфигуратор заимствует её вместе с формой (borrow_object CommonPictures/' + name + '.xml), загрузка проходит', 'compile', { severity: 'warning', certain: false }));
    else if (baseAvailable) errors.push(formLinkIssue(formLinkLineAt(text, match.index), 'Общая картинка ' + name + ' не найдена ни в расширении, ни в основной конфигурации', 'compile', { certain: false }));
  }

  if (adopted) {
    // Without its main attribute a borrowed form keeps only the form's own standard commands excluded: one of the
    // attribute (Find, Write, Refresh...) names nothing, and the import refuses «Неверное имя команды элемента формы».
    const hasMain = /<MainAttribute>\s*true\s*<\/MainAttribute>/.test(text);
    const commandSet = /<CommandSet>([\s\S]*?)<\/CommandSet>/.exec(text.replace(/<ChildItems>[\s\S]*/, ''));
    // The Designer dumps a borrowed form with <Attributes/> and repeats the exclusions of the base form in its
    // BaseForm: those come from the base and load; only an exclusion of the extension's own needs the attribute.
    const baseHead = (/<BaseForm\b[\s\S]*?(?=<ChildItems>|<\/BaseForm>)/.exec(String(xml)) || [''])[0];
    const inherited = new Set([...baseHead.matchAll(/<ExcludedCommand>\s*([^<\s]+)\s*<\/ExcludedCommand>/g)].map((b) => b[1]));
    if (!hasMain && commandSet) for (const m of commandSet[1].matchAll(/<ExcludedCommand>\s*([^<\s]+)\s*<\/ExcludedCommand>/g)) {
      if (FORM_OWN_COMMANDS.has(m[1]) || inherited.has(m[1])) continue;
      errors.push(formLinkIssue(formLinkLineAt(text, commandSet.index + m.index), 'Исключена команда ' + m[1] + ' основного реквизита, а основного реквизита у заимствованной формы нет: платформа не загрузит форму («Неверное имя команды элемента формы»); перезаимствуйте форму с main_attribute или уберите команду из CommandSet'));
    }
    // A borrowed form repeats the texts of the base one: a text that differs from it only by tabs at the start of
    // its lines was re-indented as markup when borrowed (BSLEdit before 2026-11-16) and shows with those tabs.
    const baseForm = baseAvailable ? source.read('', rel) : null;
    if (baseForm) {
      const texts = (xml) => [...String(xml).matchAll(/<v8:content>([^<]*\n[^<]*)<\/v8:content>/g)].map(m => ({ value: m[1].replace(/\r\n/g, '\n'), at: m.index }));
      const strip = (s) => s.split('\n').map((l, i) => (i ? l.replace(/^\t+/, '') : l)).join('\n');
      const exact = new Set(texts(baseForm).map(t => t.value)), loose = new Set([...exact].map(strip));
      const reported = new Set();
      for (const t of texts(xml)) {
        if (exact.has(t.value) || !loose.has(strip(t.value)) || reported.has(strip(t.value))) continue;
        reported.add(strip(t.value));
        errors.push(formLinkIssue(formLinkLineAt(xml, t.at), 'Многострочный текст отличается от текста основной формы только табуляциями в начале строк: при заимствовании текст исказился и так покажется пользователю; перезаимствуйте форму', 'compile', { severity: 'warning' }));
      }
    }
  }
  return { errors, unchecked, extension, baseAvailable, handlers, inherited, adopted, references };
}

// Standard commands of a managed form itself, not of its main attribute (as metadata-extension.js keeps them).
const FORM_OWN_COMMANDS = new Set(['Close', 'Help', 'CustomizeForm', 'RestoreValues', 'SaveValues', 'ChangeForm', 'OK', 'Cancel', 'Yes', 'No', 'Abort', 'Retry', 'Ignore']);
