// Фоновые задания in a run of the code: the method runs at once, on copies of its parameters.
// The object ФоновыеЗадания.Выполнить gives shows the job as it was then (Активно); the one a
// wait or a search gives, as it ended. Checked in 1C 8.5.4.
import { hostRec, hSet, hStr, hOk } from './bsl-host.mjs';

const JOB_STATE = (name) => ({ k: 'enum', text: 'СостояниеФоновогоЗадания.' + name });
const JOB_UNSENT = /^(Запрос|РезультатЗапроса|ВыборкаИзРезультатаЗапроса|МенеджерВременныхТаблиц|COMОбъект|ЧтениеXML|ЗаписьXML|ЧтениеТекста|ЗаписьТекста|HTTPСоединение)$/i;
const JOB_FIELDS = {
  uuid: 'уникальныйидентификатор uuid', name: 'имяметода methodname', key: 'ключ key', title: 'наименование description',
  start: 'начало begin', end: 'конец end', error: 'информацияобошибке errorinfo', state: 'состояние state', place: 'расположение location', scheduled: 'регламентноезадание scheduledjob',
};
const jobField = (l) => Object.keys(JOB_FIELDS).find((f) => JOB_FIELDS[f].split(' ').includes(l));

const JOB = {
  closed: true,
  get(h, rec, l) {
    const f = jobField(l);
    if (!f) return undefined;
    const job = rec.job, over = rec.state.get('seen');
    if (f === 'state') return !over ? null : over.k === 'enum' ? over : null;
    if (f === 'end' || f === 'error') return over && over.text === 'СостояниеФоновогоЗадания.Активно' ? h.UNDEF : job[f];
    return job[f];
  },
  method(h, rec, l, args) {
    if (l === 'ожидатьзавершениявыполнения' || l === 'waitforexecutioncompletion') { jobWaited(h, rec); return jobRec(h, rec.job); }
    if (l === 'ожидатьзавершения' || l === 'waitforcompletion') {
      jobWaited(h, rec);
      if (rec.job.failed) h.fail(rec.job.failed, h.hostNode);
      return h.UNDEF;
    }
    if (l === 'отменить' || l === 'cancel') { jobWaited(h, rec); return h.UNDEF; }
    if (l === 'получитьсообщенияпользователю' || l === 'getusermessages') {
      const list = h.array(rec.job.messages.slice());
      list.fixed = true;
      if (args[0] && args[0].k === 'bool' && args[0].v) rec.job.messages = [];
      return list;
    }
    return undefined;
  },
};
// The object got before the job ended: whether it shows the end is not known.
function jobWaited(h, rec) { if (rec.state.get('seen').text === 'СостояниеФоновогоЗадания.Активно') hSet(h, rec, 'seen', null); }
function jobRec(h, job, seen = job.state) {
  const rec = hostRec(h, 'ФоновоеЗадание', JOB, { seen });
  rec.job = job;
  return rec;
}

// The check of the code: the method runs for its errors only; when the job ends, and as what, is not known.
function jobChecked(h, l, args) {
  if (l !== 'выполнить' && l !== 'execute') return null;
  const name = hStr(args[0]), given = hOk(args[1]) ? args[1] : null;
  if (name == null || (given && (given.k !== 'array' || given.open || (given.conds || []).some((c) => c && c.length)))) return null;
  if (!/^[^.]+\../.test(name)) h.fail(`Недопустимое значение параметра (параметр номер '1') (${name})`, h.hostNode);
  h.runJob(name, given ? given.items.map((v) => h.force(v)) : []);
  return null;
}

export const JOBS = {
  closed: true,
  method(h, rec, l, args) {
    if (h.a.options.checking) return jobChecked(h, l, args);
    const all = (h.jobs ||= []);
    if (l === 'выполнить' || l === 'execute') {
      const name = hStr(args[0]);
      if (name == null) return null;
      if (!/^[^.]+\../.test(name)) h.fail(`Недопустимое значение параметра (параметр номер '1') (${name})`, h.hostNode);
      const given = hOk(args[1]) ? args[1] : null;
      if (given && given.k !== 'array') return null;
      const values = given ? given.items.map((v) => h.force(v)) : [];
      if (values.some((v) => v.k === 'rec' && JOB_UNSENT.test(v.type || ''))) h.fail('Параметр фонового задания не поддерживает сериализацию', h.hostNode);
      const start = h.now();
      const done = h.runJob(name, values);
      if (!done) return null;
      const date = (now) => (now ? { k: 'date', v: now.local } : { k: 'unknown', text: 'ТекущаяДата' });
      const text = (x) => (hStr(x) != null ? x : h.str(''));
      const job = {
        uuid: h.uuidOf(h.newUuid()), name: h.str(name), key: text(args[2]), title: text(args[3]), start: date(start), end: date(h.now()),
        error: done.error == null ? h.UNDEF : h.errorInfo(done), failed: done.error, state: JOB_STATE(done.error == null ? 'Завершено' : 'ЗавершеноАварийно'),
        place: h.str(''), scheduled: h.UNDEF, messages: done.messages,
      };
      all.push(job);
      return jobRec(h, job, JOB_STATE('Активно'));
    }
    if (l === 'найтипоуникальномуидентификатору' || l === 'findbyuuid') {
      const id = args[0] && args[0].uuid;
      if (!id) return null;
      const job = all.find((x) => x.uuid.uuid === id);
      return job ? jobRec(h, job) : h.UNDEF;
    }
    if (/^(ожидатьзавершения(выполнения)?|waitfor(execution)?completion)$/.test(l)) {
      const list = args[0] && args[0].k === 'array' ? args[0].items.map((v) => h.force(v)) : null;
      if (!list || list.some((x) => !x.job)) return null;
      for (const x of list) jobWaited(h, x);
      if (/выполнения|execution/.test(l)) return h.array(list.map((x) => jobRec(h, x.job)));
      const failed = list.find((x) => x.job.failed);
      if (failed) h.fail(failed.job.failed, h.hostNode);
      return h.UNDEF;
    }
    if (l === 'получитьфоновыезадания' || l === 'getbackgroundjobs') {
      const filter = hOk(args[0]) ? args[0] : null;
      if (filter && (filter.k !== 'struct' || filter.open)) return null;
      const fields = filter ? [...filter.map].map(([k, f]) => [jobField(k), h.force(f.value)]) : [];
      if (fields.some(([f, v]) => !f || !['str', 'enum', 'rec'].includes(v.k) || (v.k === 'rec' && !v.uuid))) return null;
      const show = (v) => (v.k === 'enum' ? v.text : v.uuid || v.v).toLowerCase();
      // Jobs of the base itself are not known: without one of ours chosen by its key the list is not either.
      const found = all.filter((job) => fields.every(([f, v]) => job[f].k === v.k && show(job[f]) === show(v)));
      if (!fields.some(([f]) => f === 'uuid') && !found.length) return fields.some(([f]) => f === 'state' ) || fields.some(([f]) => f === 'key' || f === 'name') ? h.array([]) : null;
      return fields.length ? h.array(found.reverse().map((job) => jobRec(h, job))) : null;
    }
    return undefined;
  },
};
