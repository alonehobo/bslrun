// The properties of a form item as Form.xml gives them, for the code that reads them before it sets any:
// Элементы.Товары.ПоложениеКоманднойПанели, Элементы.Склад.Заголовок. What Form.xml leaves out is the platform's default.

// Property in lower case, both languages -> [tag of Form.xml, kind]. b — a boolean, its default after it; t — no value of its
// own is Неопределено (Авто); s — a text; n — a number; e:Имя — an enumeration; c, f, p — a colour, a font, a picture.
const ITEM_PROPS = new Map(Object.entries({
  Title: 'заголовок title|s', ToolTip: 'подсказка tooltip|s', InputHint: 'подсказкаввода inputhint|s', WarningOnEdit: 'предупреждениеприредактировании warningonedit|s',
  FooterText: 'текстподвала footertext|s', Mask: 'маска mask|s', CollapsedRepresentationTitle: 'заголоксвернутогоотображения заголовоксвернутогоотображения collapsedrepresentationtitle|s',
  Format: 'формат format|s', EditFormat: 'форматредактирования editformat|s',
  TextColor: 'цветтекста textcolor|c', BackColor: 'цветфона backcolor|c', BorderColor: 'цветрамки bordercolor|c', TitleTextColor: 'цветтекстазаголовка titletextcolor|c', TitleBackColor: 'цветфоназаголовка titlebackcolor|c',
  FooterTextColor: 'цветтекстаподвала footertextcolor|c', FooterBackColor: 'цветфонаподвала footerbackcolor|c',
  Font: 'шрифт font|f', TitleFont: 'шрифтзаголовка titlefont|f', FooterFont: 'шрифтподвала footerfont|f',
  Picture: 'картинка picture|p', HeaderPicture: 'картинкашапки headerpicture|p', FooterPicture: 'картинкаподвала footerpicture|p', RowsPicture: 'картинкастрок rowspicture|p', ValuesPicture: 'картинказначений valuespicture|p',
  Hyperlink: 'гиперссылка hyperlink|b', MarkIncomplete: 'отметканезаполненного markincomplete|b', Check: 'пометка check|b', ShowTitle: 'отображатьзаголовок showtitle|b1', MultiLine: 'многострочныйрежим multiline|t', PasswordMode: 'режимпароля passwordmode|t',
  AutoMarkIncomplete: 'автоотметканезаполненного automarkincomplete|t', AutoChoiceIncomplete: 'автовыборнезаполненного autochoiceincomplete|t', HorizontalStretch: 'растягиватьпогоризонтали horizontalstretch|t', VerticalStretch: 'растягиватьповертикали verticalstretch|t',
  SkipOnInput: 'пропускатьпривводе skiponinput|t', ChoiceButton: 'кнопкавыбора choicebutton|t', ClearButton: 'кнопкаочистки clearbutton|t', OpenButton: 'кнопкаоткрытия openbutton|t', CreateButton: 'кнопкасоздания createbutton|t',
  DropListButton: 'кнопкавыпадающегосписка droplistbutton|t', SpinButton: 'кнопкарегулирования spinbutton|t', ListChoiceMode: 'режимвыбораизсписка listchoicemode|b', QuickChoice: 'быстрыйвыбор quickchoice|t', TextEdit: 'редактированиетекста textedit|b1',
  DefaultButton: 'кнопкапоумолчанию defaultbutton|b', DefaultItem: 'активизироватьпоумолчанию defaultitem|b', OnlyInAllActions: 'тольковменюеще тольковвсехдействиях onlyinallactions|t', EnableContentChange: 'разрешитьизменениесостава enablecontentchange|b1',
  ChangeRowSet: 'изменятьсоставстрок changerowset|b1', ChangeRowOrder: 'изменятьпорядокстрок changeroworder|b1', AutoInsertNewRow: 'автовводновойстроки autoinsertnewrow|b', AutoMaxWidth: 'автомаксимальнаяширина automaxwidth|b1', AutoMaxHeight: 'автомаксимальнаявысота automaxheight|b1',
  Header: 'шапка header|b1', Footer: 'подвал footer|b', ShowInHeader: 'отображатьвшапке showinheader|b1', ShowInFooter: 'отображатьвподвале showinfooter|b1', ChoiceMode: 'режимвыбора choicemode|b', MultipleChoice: 'множественныйвыбор multiplechoice|b', Wrap: 'переноспословам wrap|b1', ExtendedEdit: 'расширенноередактирование extendededit|t',
  Width: 'ширина width|n', Height: 'высота height|n', TitleHeight: 'высотазаголовка titleheight|n', MaxWidth: 'максимальнаяширина maxwidth|n', MaxHeight: 'максимальнаявысота maxheight|n', MaxLength: 'максимальнаядлина maxlength|n',
  CommandBarLocation: 'положениекоманднойпанели commandbarlocation|e:ПоложениеКоманднойПанелиЭлементаФормы', ToolTipRepresentation: 'отображениеподсказки tooltiprepresentation|e:ОтображениеПодсказки',
  WarningOnEditRepresentation: 'отображениепредупрежденияприредактировании warningoneditrepresentation|e:ОтображениеПредупрежденияПриРедактировании', TitleLocation: 'положениезаголовка titlelocation|e:ПоложениеЗаголовкаЭлементаФормы',
  HorizontalAlign: 'горизонтальноеположение horizontalalign|e:ГоризонтальноеПоложениеЭлемента', VerticalAlign: 'вертикальноеположение verticalalign|e:ВертикальноеПоложениеЭлемента',
  GroupHorizontalAlign: 'горизонтальноеположениевгруппе grouphorizontalalign|e:ГоризонтальноеПоложениеЭлемента', GroupVerticalAlign: 'вертикальноеположениевгруппе groupverticalalign|e:ВертикальноеПоложениеЭлемента',
  PagesRepresentation: 'отображениестраниц pagesrepresentation|e:ОтображениеСтраницФормы', EditMode: 'режимредактирования editmode|e:РежимРедактированияКолонки', Behavior: 'поведение behavior|e:ПоведениеОбычнойГруппы',
  ChoiceButtonRepresentation: 'отображениекнопкивыбора choicebuttonrepresentation|e:ОтображениеКнопкиВыбора', LocationInCommandBar: 'положениевкоманднойпанели locationincommandbar|e:ПоложениеКнопкиВКоманднойПанели',
  Representation: 'отображение representation|e:?', Group: 'группировка group|e:?',
}).flatMap(([tag, text]) => { const [names, kind] = text.split('|'); return names.split(' ').map((n) => [n, [tag, kind]]); }));

const ITEM_ENUMS = {
  ПоложениеКоманднойПанелиЭлементаФормы: 'Auto=Авто None=Нет Top=Верх Bottom=Низ', ОтображениеПодсказки: 'Auto=Авто None=Нет Balloon=Всплывающая Button=Кнопка ShowAuto=ОтображатьАвто ShowTop=ОтображатьСверху ShowLeft=ОтображатьСлева ShowBottom=ОтображатьСнизу ShowRight=ОтображатьСправа',
  ОтображениеПредупрежденияПриРедактировании: 'Auto=Авто Show=Отображать DontShow=НеОтображать', ПоложениеЗаголовкаЭлементаФормы: 'Auto=Авто None=Нет Left=Лево Right=Право Top=Верх Bottom=Низ',
  ГоризонтальноеПоложениеЭлемента: 'Auto=Авто Left=Лево Center=Центр Right=Право', ВертикальноеПоложениеЭлемента: 'Auto=Авто Top=Верх Center=Центр Bottom=Низ',
  ОтображениеСтраницФормы: 'None=Нет TabsOnTop=ЗакладкиСверху TabsOnBottom=ЗакладкиСнизу TabsOnLeftHorizontal=ЗакладкиСлеваГоризонтально TabsOnRightHorizontal=ЗакладкиСправаГоризонтально Swipe=Пролистывание', РежимРедактированияКолонки: 'Enter=Вход EnterOnInput=ВходПриВводе Directly=Непосредственно',
  ПоведениеОбычнойГруппы: 'Auto=Авто Usual=Обычное Collapsible=Свертываемая PopUp=Всплывающая', ОтображениеКнопкиВыбора: 'Auto=Авто ShowInDropList=ОтображатьВВыпадающемСписке ShowInInputField=ОтображатьВПолеВвода ShowInDropListAndInInputField=ОтображатьВВыпадающемСпискеИВПолеВвода',
  ПоложениеКнопкиВКоманднойПанели: 'Auto=Авто InCommandBar=ВКоманднойПанели InAdditionalSubmenu=ВДополнительномПодменю InCommandBarAndInAdditionalSubmenu=ВКоманднойПанелиИВДополнительномПодменю',
  ОтображениеКнопки: 'Auto=Авто Text=Текст Picture=Картинка PictureAndText=КартинкаИТекст', ОтображениеОбычнойГруппы: 'None=Нет WeakSeparation=СлабоеВыделение NormalSeparation=ОбычноеВыделение StrongSeparation=СильноеВыделение', ОтображениеГруппыКнопок: 'Auto=Авто Usual=Обычное Compact=Компактное',
  ОтображениеТаблицы: 'List=Список Tree=Дерево HierarchicalList=ИерархическийСписок', ГруппировкаПодчиненныхЭлементовФормы: 'Vertical=Вертикальная Horizontal=Горизонтальная HorizontalIfPossible=ГоризонтальнаяЕслиВозможно AlwaysHorizontal=ГоризонтальнаяВсегда', ГруппировкаКолонок: 'Horizontal=Горизонтальная Vertical=Вертикальная InCell=ВЯчейке',
};
// The value of an enumeration Form.xml leaves out, where it is not Авто.
const ITEM_ENUM_DEFAULT = { ОтображениеСтраницФормы: 'TabsOnTop', РежимРедактированияКолонки: 'EnterOnInput', ОтображениеОбычнойГруппы: 'NormalSeparation', ОтображениеТаблицы: 'List', ГруппировкаПодчиненныхЭлементовФормы: 'Vertical', ГруппировкаКолонок: 'Vertical' };
const ITEM_KIND_ENUM = {
  Representation: { Button: 'ОтображениеКнопки', Popup: 'ОтображениеКнопки', UsualGroup: 'ОтображениеОбычнойГруппы', ButtonGroup: 'ОтображениеГруппыКнопок', Table: 'ОтображениеТаблицы' },
  Group: { UsualGroup: 'ГруппировкаПодчиненныхЭлементовФормы', Page: 'ГруппировкаПодчиненныхЭлементовФормы', ColumnGroup: 'ГруппировкаКолонок' },
};

// The own properties of an item: tag -> [attributes, text], the nested items and their properties left out.
const ITEM_OWN = new WeakMap();
function ownOfItem(body, node) {
  if (ITEM_OWN.has(node)) return ITEM_OWN.get(node);
  const out = new Map(), re = /<(\/?)([A-Za-z][\w:.-]*)([^>]*?)(\/?)>/g;
  re.lastIndex = node.from;
  let depth = 0, open = null, m;
  while ((m = re.exec(body))) {
    if (m[1]) {
      if (--depth < 0) break;
      if (!depth && open) { if (!/\sname="/.test(open.attrs) && !out.has(open.tag)) out.set(open.tag, [open.attrs, body.slice(open.at, m.index)]); open = null; }
    } else if (m[4]) { if (!depth && !out.has(m[2])) out.set(m[2], [m[3], '']); } else if (depth++ === 0) open = { tag: m[2], attrs: m[3], at: re.lastIndex };
  }
  ITEM_OWN.set(node, out);
  return out;
}

const itemText = (s) => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const itemEnum = (type, value) => { const m = (ITEM_ENUMS[type] || '').split(' ').map((x) => x.split('=')).find(([en]) => en === value); return m ? { k: 'enum', text: type + '.' + m[1] } : null; };

/** A property of an item by Form.xml: a value of the interpreter, { rec: 'Шрифт' | 'Цвет' | 'Картинка', text } for an
 * object of the platform; null — not one known here. given — whether Form.xml has it. */
export function itemPropOfXml(body, node, l) {
  const at = ITEM_PROPS.get(l);
  if (!at) return null;
  const [tag, kind] = at, own = body && node.from !== undefined ? ownOfItem(body, node).get(tag) : undefined, text = own ? own[1] : null, given = own !== undefined;
  const make = (value) => value && { value, given };
  switch (kind[0]) {
    case 's': { const ru = text && /<v8:lang>ru<\/v8:lang>\s*<v8:content>([^<]*)</.exec(text); return make({ k: 'str', v: !text ? '' : ru ? itemText(ru[1]) : /</.test(text) ? '' : itemText(text) }); }
    case 'b': return make({ k: 'bool', v: given ? text.trim() === 'true' : kind === 'b1' });
    case 't': return make(given && /^(true|false)$/.test(text.trim()) ? { k: 'bool', v: text.trim() === 'true' } : { k: 'undef' });
    case 'n': return make({ k: 'num', v: given ? Number(text) || 0 : 0 });
    case 'e': {
      const type = kind === 'e:?' ? (ITEM_KIND_ENUM[tag] || {})[node.tag] : kind.slice(2);
      return type ? make(itemEnum(type, given ? text.trim() : ITEM_ENUM_DEFAULT[type] || 'Auto')) : null;
    }
    case 'c': return make({ rec: 'Цвет', text: given ? text.trim() : '' });
    case 'f': return make({ rec: 'Шрифт', text: given ? own[0].trim() : '' });
    default: return make({ rec: 'Картинка', text: given ? (/<xr:Ref>([^<]*)</.exec(text || '') || [])[1] || '' : '' });
  }
}
