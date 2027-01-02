// Presentations the platform has for the names of rights, events of the log,
// applications and localizations, and the functions of passwords (recorded in 1C 8.5.4).
import { HASHES } from './bsl-hash.mjs';
import { fixedShift } from './bsl-timezone.mjs';
import { declined } from './bsl-declension.mjs';

// The names of a right (Russian, English) and how it is shown.
const TITLE_RIGHTS = {
  'проведение posting': 'Проведение',
  'отменапроведения undoposting': 'Отмена проведения',
  'интерактивноепроведение interactiveposting': 'Интерактивное проведение',
  'интерактивноепроведениенеоперативное interactivepostingregular': 'Интерактивное проведение неоперативное',
  'интерактивнаяотменапроведения interactiveundoposting': 'Интерактивная отмена проведения',
  'интерактивноеизменениепроведенных interactivechangeofposted': 'Интерактивное изменение проведенных',
  'использование use': 'Использование',
  'получение get': 'Получение',
  'установка set': 'Установка',
  'управлениеитогами totalscontrol': 'Управление итогами',
  'администрирование administration': 'Администрирование',
  'монопольныйрежим exclusivemode': 'Монопольный режим',
  'чтение read': 'Чтение',
  'добавление insert': 'Добавление',
  'изменение update': 'Изменение',
  'удаление delete': 'Удаление',
  'просмотр view': 'Просмотр',
  'интерактивноедобавление interactiveinsert': 'Интерактивное добавление',
  'редактирование edit': 'Редактирование',
  'интерактивноеудаление interactivedelete': 'Интерактивное удаление',
  'интерактивнаяпометкаудаления interactivesetdeletionmark': 'Интерактивная пометка на удаление',
  'интерактивноеснятиепометкиудаления interactivecleardeletionmark': 'Интерактивное снятие пометки удаления',
  'интерактивноеудалениепомеченных interactivedeletemarked': 'Интерактивное удаление помеченных',
  'вводпостроке inputbystring': 'Ввод по строке',
  'интерактивныйстарт interactivestart': 'Интерактивный старт',
  'старт start': 'Старт',
  'интерактивнаяактивация interactiveactivate': 'Интерактивная активация',
  'интерактивноевыполнение interactiveexecute': 'Интерактивное выполнение',
  'администрированиеданных dataadministration': 'Администрирование данных',
  'обновлениеконфигурациибазыданных updatedatabaseconfiguration': 'Обновление конфигурации базы данных',
  'активныепользователи activeusers': 'Активные пользователи',
  'журналрегистрации eventlog': 'Журнал регистрации',
  'тонкийклиент thinclient': 'Тонкий клиент',
  'вебклиент webclient': 'Веб-клиент',
  'мобильныйклиент mobileclient': 'Мобильный клиент',
  'толстыйклиент thickclient': 'Толстый клиент',
  'внешнеесоединение externalconnection': 'Внешнее соединение',
  'automation': 'Automation',
  'сохранениеданныхпользователя saveuserdata': 'Сохранение данных пользователя',
  'режимвсефункции allfunctionsmode': 'Режим технического специалиста',
  'администрированиерасширенийконфигурации configurationextensionsadministration': 'Администрирование расширений конфигурации',
  'интерактивноеоткрытиевнешнихобработок interactiveopenextdataprocessors': 'Интерактивное открытие внешних обработок',
  'интерактивноеоткрытиевнешнихотчетов interactiveopenextreports': 'Интерактивное открытие внешних отчетов',
  'вывод output': 'Вывод',
};
// An event of the log without the marks _$ … $_.
const TITLE_EVENTS = {
  'Session.Start': '1',
  'Session.Finish': 'Сеанс. Завершение',
  'Session.Authentication': 'Сеанс. Аутентификация',
  'Session.AuthenticationError': 'Сеанс. Ошибка аутентификации',
  'Session.AuthenticationFirstFactor': 'Сеанс. Аутентификация первый фактор',
  'Session.DataZoneChange': 'Сеанс. Изменение текущей области',
  'Session.ConfigExtensionApplyError': 'Сеанс. Ошибка применения расширения конфигурации',
  'InfoBase.InfoBaseAdmParamsUpdate': 'Информационная база. Изменение параметров информационной базы',
  'InfoBase.DBConfigUpdate': 'Информационная база. Изменение конфигурации базы данных',
  'InfoBase.DBConfigBackgroundUpdateStart': 'Информационная база. Запуск фонового обновления конфигурации базы данных',
  'InfoBase.DBConfigBackgroundUpdateFinish': 'Информационная база. Завершение фонового обновления конфигурации базы данных',
  'InfoBase.DBConfigBackgroundUpdateSuspend': 'Информационная база. Приостановка фонового обновления конфигурации базы данных',
  'InfoBase.DBConfigBackgroundUpdateResume': 'Информационная база. Продолжение фонового обновления конфигурации базы данных',
  'InfoBase.DBConfigBackgroundUpdateCancel': 'Информационная база. Отмена фонового обновления конфигурации базы данных',
  'InfoBase.DBConfigExtensionUpdate': 'Информационная база. Изменение расширения конфигурации базы данных',
  'InfoBase.ConfigUpdate': 'Информационная база. Изменение конфигурации',
  'InfoBase.ConfigExtensionUpdate': 'Информационная база. Изменение расширения конфигурации',
  'InfoBase.DumpStart': 'Информационная база. Начало выгрузки в файл',
  'InfoBase.DumpFinish': 'Информационная база. Окончание выгрузки в файл',
  'InfoBase.DumpError': 'Информационная база. Ошибка выгрузки в файл',
  'InfoBase.RestoreStart': 'Информационная база. Начало загрузки из файла',
  'InfoBase.RestoreFinish': 'Информационная база. Окончание загрузки из файла',
  'InfoBase.RestoreError': 'Информационная база. Ошибка загрузки из файла',
  'InfoBase.EraseData': 'Информационная база. Удаление данных информационной базы',
  'InfoBase.EventLogReduce': 'Информационная база. Сокращение журнала регистрации',
  'InfoBase.EventLogReduceError': 'Информационная база. Ошибка сокращения журнала регистрации',
  'InfoBase.EventLogSettingsUpdate': 'Информационная база. Изменение настроек журнала регистрации',
  'InfoBase.MasterNodeUpdate': 'Информационная база. Изменение главного узла',
  'InfoBase.TARInfo': 'Тестирование и исправление. Сообщение',
  'InfoBase.TARMess': 'Тестирование и исправление. Предупреждение',
  'InfoBase.TARImportant': 'Тестирование и исправление. Ошибка',
  'InfoBase.RegionalSettingsUpdate': 'Информационная база. Изменение региональных установок',
  'InfoBase.VerifyAndRepairInfo': 'Тестирование и исправление. Сообщение',
  'InfoBase.VerifyAndRepairImportant': 'Тестирование и исправление. Ошибка',
  'InfoBase.IntegrationServiceSettingsUpdate': 'Информационная база. Изменение настроек сервиса интеграции',
  'InfoBase.IntegrationServiceActiveUpdate': 'Информационная база. Изменение активности сервиса интеграции',
  'InfoBase.AdditionalAuthenticationSettingsUpdate': 'Информационная база. Изменение дополнительных настроек аутентификации',
  'InfoBase.UserPasswordPolicyUpdate': 'Информационная база. Изменение политики паролей пользователей',
  'Data.New': 'Структура',
  'Data.Update': 'Данные. Изменение',
  'Data.Delete': 'Данные. Удаление',
  'Data.DeletePredefinedData': 'Данные. Удаление предопределенных данных',
  'Data.NewPredefinedData': 'Данные. Добавление предопределенных данных',
  'Data.UpdatePredefinedData': 'Данные. Изменение предопределенных данных',
  'Data.Post': 'Данные. Проведение',
  'Data.Unpost': 'Данные. Отмена проведения',
  'Data.NewVersion': 'Данные. Добавление версии',
  'Data.DeleteVersions': 'Данные. Удаление версий',
  'Data.TotalsMaxPeriodUpdate': 'Данные. Изменение максимального периода рассчитанных итогов',
  'Data.TotalsMinPeriodUpdate': 'Данные. Изменение минимального периода рассчитанных итогов',
  'Transaction.Begin': 'Транзакция. Начало',
  'Transaction.Commit': 'Транзакция. Фиксация',
  'Transaction.Rollback': 'Транзакция. Отмена',
  'User.New': 'Пользователи. Добавление',
  'User.Update': 'Пользователи. Изменение',
  'User.Delete': 'Пользователи. Удаление',
  'Access.Access': 'Доступ. Доступ',
  'Access.AccessDenied': 'Доступ. Отказ в доступе',
  'Job.Start': 'Фоновое задание. Запуск',
  'Job.Succeed': 'Фоновое задание. Успешное завершение',
  'Job.Fail': 'Фоновое задание. Ошибка выполнения',
  'Job.Cancel': 'Фоновое задание. Отмена',
  'Job.Terminate': 'Фоновое задание. Принудительное завершение',
  'PerformError': 'Ошибка выполнения',
  'OpenIDProvider.PositiveAssertion': 'Провайдер OpenID. Подтверждено',
  'OpenIDProvider.NegativeAssertion': 'Провайдер OpenID. Отклонено',
};
const TITLE_APPS = {
  '1cv8': 'Толстый клиент',
  'webclient': 'Веб-клиент',
  'comconnection': 'COM-соединение',
  'designer': 'Конфигуратор',
  'wsconnection': 'WS-соединение',
  'httpserviceconnection': 'Cоединение c HTTP-сервисом',
  'odataconnection': 'Соединение с автоматическим REST API',
  'srvrconsole': 'Консоль кластера',
  'comconsole': 'COM-администратор',
  'jobscheduler': 'Планировщик заданий',
  'debugger': 'Отладчик',
  'ras': 'Сервер администрирования',
  'systembackgroundjob': 'Системное фоновое задание',
  'mobileclient': 'Мобильный клиент',
  '1cv8c': 'Тонкий клиент',
  'analyticssystemclient': 'Клиент системы аналитики',
  'webserverextension': 'Модуль расширения веб-сервера',
  'backgroundjob': 'Данные. Добавление',
};

export const TITLE_FUNCTIONS = (() => {
  const S = (v) => ({ k: 'str', v });
  const error = (text) => ({ k: 'error', text });
  const mismatch = error("Несоответствие типов (параметр номер '1')");
  const rights = new Map(Object.entries(TITLE_RIGHTS).flatMap(([names, title]) => names.split(' ').map((n) => [n, title])));
  const fns = {};
  const def = (names, fn) => { for (const n of names.split(' ')) fns[n] = fn; };
  // A function of one string; another known kind is refused.
  const ofString = (fn) => (a) => (a[0] && a[0].k === 'str' ? fn(a[0].v) : a[0] && !a[0].omitted && (['num', 'bool', 'date', 'array', 'struct', 'type', 'typedesc'].includes(a[0].k) || (a[0].k === 'undef' && !a[0].mock)) ? mismatch : null);

  def('представлениеправа rightpresentation', ofString((v) => (rights.has(v.toLowerCase()) ? S(rights.get(v.toLowerCase())) : error('Указанное право не существует: ' + v))));
  // What is not an event of the platform is shown as it is.
  def('представлениесобытияжурналарегистрации eventlogeventpresentation', ofString((v) => {
    const key = v.replace(/_\$(\w+)\$_/, '$1');
    return S(key !== v && TITLE_EVENTS[key] || v);
  }));
  def('представлениеприложения applicationpresentation', ofString((v) => S(TITLE_APPS[v.toLowerCase()] || v)));

  def('представлениекодалокализации localecodepresentation', ofString((v) => {
    const wrong = error('Ошибочное имя локализации' + (v ? " '" + v + "'" : ''));
    const m = /^([a-z]{2,3})(?:_([a-z]{2}))?$/i.exec(v);
    if (!m) return /^[a-z]{2,3}(_\w+)+$/i.test(v) ? null : wrong;
    try {
      const name = new Intl.DisplayNames(['ru'], { type: 'language', fallback: 'none' }).of(m[1].toLowerCase());
      if (!name) return wrong;
      if (!m[2]) return S(name);
      const region = m[2].toUpperCase(), shown = region === 'US' ? 'США' : new Intl.DisplayNames(['ru'], { type: 'region', fallback: 'none' }).of(region);
      return shown ? S(name + ' (' + shown + ')') : null;
    } catch { return null; }
  }));
  // A shift from GMT; the name of a zone is known to the platform alone.
  def('представлениечасовогопояса timezonepresentation', ofString((v) => {
    const shift = /^UTC$/i.test(v) ? 0 : v.trim() ? fixedShift(v) : null;
    if (shift == null) {
      try { if (v.trim() && new Intl.DateTimeFormat('en', { timeZone: v.trim() })) return null; } catch { /* no such zone */ }
      return error('Ошибочный идентификатор часового пояса' + (v ? " '" + v + "'" : ''));
    }
    const m = Math.abs(shift) / 60, two = (n) => String(Math.trunc(n)).padStart(2, '0');
    return S('GMT' + (shift < 0 ? '-' : '+') + two(m / 60) + ':' + two(m % 60));
  }));

  // The value kept of a password: SHA-1 of it and of it in capitals, in Base64.
  const sha = (text) => { let s = ''; for (const b of HASHES.sha1(new TextEncoder().encode(text))) s += String.fromCharCode(b); return btoa(s); };
  def('вычислитьсохраняемоезначениепароляпользователя evaluatestoreduserpasswordvalue', ofString((v) => S(sha(v) + ',' + sha(v.toUpperCase()))));
  def('проверитьсоответствиепароляпользователясохраняемомузначению checkuserpasswordmatchesstoredvalue', (a) => {
    if (!a[0] || a[0].k !== 'str' || !a[1] || a[1].k !== 'str') return null;
    const m = /^([\w+/]{27}=),([\w+/]{27}=)$/.exec(a[1].v);
    return m ? { k: 'bool', v: m[2] === sha(a[0].v.toUpperCase()) } : error("Недопустимое значение параметра (параметр номер '2')");
  });

  // The cases of a phrase: the phrase itself when no case is asked for, or nothing in it to decline.
  def('получитьсклонениястроки getstringdeclensions', (a) => {
    const t = a[0] && (a[0].k === 'str' ? a[0].v : a[0].k === 'num' ? String(a[0].v) : null);
    if (t == null) return null;
    if (!t) return { k: 'array', items: [], conds: [] };
    const asked = a.slice(1).filter((x) => x && !x.omitted);
    if (asked.some((x) => !['str', 'undef'].includes(x.k))) return null;
    if (asked.some((x) => x.k === 'str' && x.v.includes('='))) {
      // «Л=ru_RU; ПЛ=Мужской», «ПД=Родительный»: one case of a Russian text by the rules (bsl-declension.mjs); the rest is asked.
      const said = new Map(asked.flatMap((x) => (x.k === 'str' ? x.v.split(';') : [])).map((x) => x.split('=').map((y) => y.trim().toLowerCase())).filter((x) => x[0]));
      const by = (ru, en) => said.get(ru) ?? said.get(en), sex = by('пл', 'gn') || '', lang = by('л', 'l') || 'ru', known = ['л', 'l', 'пл', 'gn', 'пд', 'cs'];
      if (![...said.keys()].every((k) => known.includes(k)) || !/^ru/.test(lang) || !by('пд', 'cs')) return null;
      const v = declined(t, by('пд', 'cs'), /^(муж|masc)/.test(sex) ? 1 : /^(жен|fem)/.test(sex) ? 2 : 0);
      return v == null ? null : { k: 'array', items: [S(v)], conds: [null] };
    }
    return { k: 'array', items: [S(t)], conds: [null] };
  });
  def('стрнайтиивыделитьоформлением strfindandhighlightbyappearance', (a) => {
    if (!a[0] || a[0].k !== 'str' || !a[1] || a[1].k !== 'str') return null;
    return !a[1].v.trim() || !a[0].v.toLowerCase().includes(a[1].v.trim().toLowerCase().split(/\s+/)[0]) ? { k: 'undef' } : null;
  });
  return fns;
})();
