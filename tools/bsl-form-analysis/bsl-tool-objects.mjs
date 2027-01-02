// Objects of reports and data processors a run of the code makes: Отчеты.X.Создать(), Обработки.X.Создать().
//   attributes and tabular sections   start empty, with the values of their types;
//   the methods of their module       run over the object;
//   СхемаКомпоновкиДанных             the main scheme of the report (one object for all its reads);
//   КомпоновщикНастроек               the composer with the settings of the first variant of that scheme;
//   СкомпоноватьРезультат             ПриКомпоновкеРезультата of the module, then the scheme by the settings of the composer.
// Such an object has db: { kind, coll, dir, name, ref: null, tool: true }.

import { COLLECTIONS } from './config-index.mjs';
import { dbCell } from './bsl-db-objects.mjs';
import { dcsNew } from './bsl-dcs.mjs';
import { hostMethod } from './bsl-host-objects.mjs';

const TOOL_KINDS = { Reports: ['Отчет', 'Отчеты'], DataProcessors: ['Обработка', 'Обработки'] };
const TOOL_SCHEME = /^(схемакомпоновкиданных|datacompositionschema)$/, TOOL_COMPOSER = /^(компоновщикнастроек|settingscomposer)$/;

/** A new object of a report or of a data processor; undefined: the collection is another one. */
export function toolObject(an, coll, name) {
  const dir = COLLECTIONS[String(coll).toLowerCase()], k = TOOL_KINDS[dir];
  if (!k || !an.index.objectMeta(dir, name)) return undefined;
  const rec = an.newRec(k[0] + 'Объект.' + name);
  rec.exactType = true;
  rec.db = { kind: k[0], coll: k[1], dir, name, ref: null, tool: true };
  an.newSections(rec, { coll: k[1], name }, k[0] + 'Объект');
  return rec;
}
// The main scheme of the report by its descriptor; null — it has none, or it is not read.
function toolScheme(an, rec, node) {
  for (const owner of ['', ...an.index.source.extensions]) {
    const m = /<MainDataCompositionSchema>\s*\w+\.[^.<]+\.\w+\.([^<\s]+)\s*</.exec(an.index.source.read(owner, rec.db.dir + '/' + rec.db.name + '.xml') || '');
    if (m) {
      const v = an.templateValue(rec.db.coll, rec.db.name, m[1], node), file = v && v.dc && an.index.templateXml(rec.db.coll, rec.db.name, m[1]);
      if (file && /<(\w+:)?userSettingID>/.test(file.text)) v.dc.forUser = true;
      return file ? v : null;
    }
  }
  return null;
}
export const toolOwns = (self, l) => self.db.dir === 'Reports' && (TOOL_SCHEME.test(l) || TOOL_COMPOSER.test(l));
/** A member of the object that is not there yet; undefined: none of its own. */
export function toolMember(an, rec, l, node) {
  if (l === 'этотобъект' || l === 'thisobject') return rec;
  const own = TOOL_SCHEME.test(l) ? 'схемакомпоновкиданных' : TOOL_COMPOSER.test(l) ? 'компоновщикнастроек' : null;
  if (!own || rec.db.dir !== 'Reports') return undefined;
  if (rec.props.has(own)) return an.force(rec.props.get(own));
  const keep = (v) => { rec.props.set(own, v); return v; };
  const scheme = own === 'схемакомпоновкиданных' ? toolScheme(an, rec, node) : toolMember(an, rec, 'схемакомпоновкиданных', node);
  if (!scheme || !scheme.dc) return undefined;
  if (own === 'схемакомпоновкиданных') return keep(scheme);
  const h = an.hostSide(), composer = dcsNew(h, 'компоновщикнастроеккомпоновкиданных', []);
  hostMethod(h, composer, 'инициализировать', [dcsNew(h, 'источникдоступныхнастроеккомпоновкиданных', [scheme])], node);
  const list = scheme.dc.kind === 'schema' && an.force(an.getMember(scheme, 'ВариантыНастроек', 'вариантынастроек', node)), first = list && an.force(an.getIndex(list, { k: 'num', v: 0 }, node));
  const settings = first && an.force(an.getMember(first, 'Настройки', 'настройки', node));
  if (settings && settings.dc) hostMethod(h, composer, 'загрузитьнастройки', [settings], node);
  if (scheme.dc.forUser) composer.user.short = true;
  return keep(composer);
}
/** A method of the platform of the object; undefined: not one of them, null: it is, what it gives is not known. */
export function toolMethod(an, rec, l, args, node) {
  if (l === 'получитьмакет' || l === 'gettemplate') return args[0] && args[0].k === 'str' ? an.templateValue(rec.db.coll, rec.db.name, args[0].v, node) : null;
  if (!/^(скомпоноватьрезультат|composeresult)$/.test(l) || rec.db.dir !== 'Reports' || an.cond.length) return undefined;
  const [doc, details] = args, standard = dbCell({ k: 'bool', v: true }), given = dbCell(details || { k: 'undef' });
  const module = an.index.objectModuleOf(rec.db.dir, rec.db.name), entry = module && (module.get('прикомпоновкерезультата') || module.get('oncomposeresult'));
  if (entry) an.withSelf(module, rec, () => an.force(an.invokeEntry(module, entry, [{ value: doc, ref: null }, given.arg(), standard.arg()], false, node)));
  const go = an.force(standard.value);
  if (go.k !== 'bool') return null;
  if (!go.v) return { k: 'undef' };
  const scheme = toolMember(an, rec, 'схемакомпоновкиданных', node), composer = toolMember(an, rec, 'компоновщикнастроек', node);
  if (!scheme || !composer || !composer.host) return null;
  const h = an.hostSide(), call = (r, name, ...list) => hostMethod(h, r, name, list, node);
  const settings = call(composer, 'получитьнастройки');
  if (!settings) return null;
  const layout = call(dcsNew(h, 'компоновщикмакетакомпоновкиданных', []), 'выполнить', scheme, settings), processor = dcsNew(h, 'процессоркомпоновкиданных', []);
  call(processor, 'инициализировать', layout);
  const out = dcsNew(h, 'процессорвыводарезультатакомпоновкиданныхвтабличныйдокумент', []);
  call(out, 'установитьдокумент', doc);
  call(out, 'вывести', processor);
  return { k: 'undef' };
}
