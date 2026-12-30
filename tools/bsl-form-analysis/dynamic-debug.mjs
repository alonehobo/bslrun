// Concrete execution on a stopped 1C frame. Unlike abstract form analysis,
// an unanswered read suspends execution; no branch or loop is guessed.
import { FormAnalyzer, show } from './form-interpreter.mjs';
import { ConfigIndex, isClientMethod } from './config-index.mjs';
import { moduleOf } from './query-from-code.mjs';
import { parseModule } from './bsl-parser.mjs';
import { GLOBAL_FUNCTIONS, decNum, decText } from './bsl-builtins.mjs';
import { queryText } from './bsl-objects.mjs';
import { refTypeOf } from './mocks.mjs';
import { ddPackGraph, ddDecodeGraph, ddValueDisplay } from './dynamic-values.mjs';

const DD_ENVIRONMENT = new Set(['текущаядата', 'currentdate', 'текущаядатасеанса', 'currentsessiondate',
  'праводоступа', 'accessright', 'рольдоступна', 'isroleavailable', 'получитьфункциональнуюопцию', 'getfunctionaloption',
  'привилегированныйрежим', 'privilegedmode', 'имяпользователя', 'username', 'текущийязык', 'currentlanguage',
  'предопределенноезначение', 'predefinedvalue']);
const DD_EFFECTS = new Set(['записать', 'write', 'начатьтранзакцию', 'begintransaction', 'зафиксироватьтранзакцию', 'committransaction',
  'отменитьтранзакцию', 'rollbacktransaction', 'установитьпривилегированныйрежим', 'setprivilegedmode',
  'сообщить', 'message', 'вопрос', 'doquerybox', 'запуститьприложение', 'runapp']);
const DD_LOCAL_BUILTINS = new Set(('значениезаполнено valueisfilled типзнч typeof тип type строка string число number дата date булево boolean '
  + 'нстр nstr формат format окр round XMLстрока xmlstring XMLзначение xmlvalue описаниеошибки errordescription '
  + 'заполнитьзначениясвойств fillpropertyvalues прочитатьjson readjson записатьjson writejson').toLowerCase().split(' '));
const DD_LOCAL_TYPES = new Set(('массив array структура structure соответствие map таблицазначений valuetable списокзначений valuelist '
  + 'фиксированныймассив fixedarray фиксированнаяструктура fixedstructure фиксированноесоответствие fixedmap '
  + 'менеджервременныхтаблиц temptablesmanager temporarytablesmanager квалификаторычисла numberqualifiers запрос query описаниетипов typedescription чтениеjson jsonreader записьjson jsonwriter текстовыйдокумент textdocument').split(' '));

class DynamicPause extends Error {
  constructor(request) { super('Требуется ответ 1С'); this.request = request; }
}
class DynamicBoundary extends Error { constructor(reason = 'range') { super(reason); this.reason = reason; } }
class DynamicUnsupported extends Error {}

function dynamicRefIdentity(type, xml) {
  const aliases = { catalogref: 'справочникссылка', documentref: 'документссылка', enumref: 'перечислениессылка',
    chartofcharacteristictypesref: 'планвидовхарактеристикссылка', chartofaccountsref: 'плансчетовссылка',
    chartofcalculationtypesref: 'планвидоврасчетассылка', businessprocessref: 'бизнеспроцессссылка', taskref: 'задачассылка' };
  const parts = type.toLowerCase().split('.');
  parts[0] = aliases[parts[0]] || parts[0];
  return parts.join('.') + ':' + xml.toLowerCase();
}

function dynamicKnownRef(v) {
  if (v?.k !== 'mdenum' || v.dynamicRef) return v;
  const type = refTypeOf(v.text);
  if (!type) return v;
  const name = v.text.split('.').pop();
  const isEnum = /^(перечислениессылка|enumref)\./i.test(type);
  if (!isEnum && !/^пустаяссылка$/i.test(name)) return v;
  const xml = /^пустаяссылка$/i.test(name) ? (isEnum ? '' : '00000000-0000-0000-0000-000000000000') : name;
  return { ...v, text: dynamicRefIdentity(type, xml), dynamicRef: { type, xml } };
}

function dynamicInitialCollection(v) {
  if (v?.k === 'array') { v.dynamicInitial = true; v.items.forEach(dynamicInitialCollection); }
  if (v?.k === 'struct') { v.dynamicInitial = true; for (const f of v.map.values()) dynamicInitialCollection(f.value); }
  return v;
}

// Wire values retain decimal precision, NULL and reference identity. They
// contain no live 1C object handles and can be journaled without a serializer.
export function dynamicDecode(v) {
  if (!v || typeof v !== 'object') throw new DynamicUnsupported('Нет типизированного значения');
  switch (v.k) {
    case 'undef': case 'null': return { k: v.k };
    case 'str': case 'bool': case 'date': return { k: v.k, v: v.v };
    case 'num': {
      const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(v.v));
      if (!m) throw new DynamicUnsupported('Некорректное число: ' + v.v);
      return decNum(BigInt((m[1] || '') + m[2] + (m[3] || '')), (m[3] || '').length);
    }
    case 'ref': return { k: 'mdenum', text: dynamicRefIdentity(v.type, v.xml), dynamicRef: { type: v.type, xml: v.xml } };
    case 'array': return { k: 'array', items: v.items.map(dynamicDecode), conds: v.items.map(() => null) };
    case 'struct': return { k: 'struct', map: new Map(v.fields.map(([name, x]) => [name.toLowerCase(), { name, value: dynamicDecode(x) }])) };
    default: throw new DynamicUnsupported('Тип значения не поддерживается: ' + v.k);
  }
}

export function dynamicEncode(v, seen = new Set()) {
  if (!v || seen.has(v)) throw new DynamicUnsupported('Циклическое или неизвестное значение');
  switch (v.k) {
    case 'undef': case 'null': return { k: v.k };
    case 'str': case 'bool': case 'date': return { k: v.k, v: v.v };
    case 'num': return { k: 'num', v: v.d != null ? decText(v.d, v.s, '.', '') : String(v.v) };
    case 'mdenum':
      if (v.dynamicRef) return { k: 'ref', ...v.dynamicRef };
      throw new DynamicUnsupported('Ссылка без идентификатора');
    case 'array': case 'struct': {
      seen.add(v);
      try {
        // Rich platform collections are not a plain array snapshot.
        if (v.valueTable || v.tabular || v.valueList || v.isMap || v.open) throw new DynamicUnsupported('Специальная коллекция не переносится как массив');
        return v.k === 'array' ? { k: 'array', items: v.items.map((x) => dynamicEncode(x, seen)) }
          : { k: 'struct', fields: [...v.map.values()].map((f) => [f.name, dynamicEncode(f.value, seen)]) };
      } finally { seen.delete(v); }
    }
    default: throw new DynamicUnsupported('Не поддерживается перенос значения: ' + v.k);
  }
}

export function dynamicLiteral(v) {
  const q = (s) => '"' + String(s).replace(/"/g, '""').replace(/\r\n|\r|\n/g, '" + Символы.ПС + "') + '"';
  switch (v.k) {
    case 'undef': return 'Неопределено';
    case 'null': return 'NULL';
    case 'str': return q(v.v);
    case 'bool': return v.v ? 'Истина' : 'Ложь';
    case 'num': if (!/^-?\d+(\.\d+)?$/.test(v.v)) throw new DynamicUnsupported('Некорректное число'); return v.v;
    case 'date': if (!/^\d{14}$/.test(v.v)) throw new DynamicUnsupported('Некорректная дата'); return 'Дата(' + q(v.v) + ')';
    case 'ref': return 'XMLЗначение(Тип(' + q(v.type) + '), ' + q(v.xml) + ')';
    case 'struct':
      if (v.fields.some(([n]) => !/^[\p{L}_][\p{L}\p{N}_]*$/u.test(n))) throw new DynamicUnsupported('Имя поля структуры не является идентификатором');
      return 'Новый Структура(' + q(v.fields.map(([n]) => n).join(',')) + (v.fields.length ? ', ' + v.fields.map(([, x]) => dynamicLiteral(x)).join(', ') : '') + ')';
    default: throw new DynamicUnsupported('Аргумент типа «' + v.k + '» нельзя передать выражением отладчика');
  }
}

class DynamicAnalyzer extends FormAnalyzer {
  constructor(index, method, job, deps) {
    super(index, '', { strict: true, moduleVarsUnknown: true, maxSteps: job.maxSteps || 250_000,
      pureSteps: 250_000, callSteps: 250_000, nestedCallSteps: 250_000, pureDepth: 40, maxDepth: 40,
      // No session facts/default mock answers in concrete execution.
      mocks: { environment: Object.fromEntries([...DD_ENVIRONMENT].map((n) => [n, '<неизвестно>'])) } });
    this.dynamicMethod = method;
    this.dynamicJob = job;
    this.dynamicDeps = deps;
    this.dynamicJournal = new Map((job.journal || []).map((e) => [e.key, e]));
    this.dynamicUsed = [];
    this.dynamicVars = new Map();
    this.moduleVars = new Map();
    this.dynamicSnapshots = [];
    this.dynamicRoot = false;
    this.dynamicTargetVisits = 0;
    this.dynamicCheckpointable = true;
    this.dynamicOperation = job.restore?.operation || 0;
    this.dynamicIds = new WeakMap();
    this.dynamicNextId = 0;
    this.dynamicTrace = job.restore?.trace ? [...job.restore.trace] : [];
    this.dynamicEffects = job.restore?.effects ? [...job.restore.effects] : [];
    this.dynamicWorld = job.restore?.world ? [...job.restore.world] : [];
    this.mocks.environment.clear();
  }

  request(operation, node, onArguments, bindings) {
    const request = { ...operation, line: node?.line || this.dynamicLine || 0,
      context: this.frame?.ctx || 'server', module: this.frame?.src?.name || '', method: this.frame?.method?.name || '' };
    // Line numbers do not identify calls: current arguments and context do.
    const ordered = request.kind !== 'read' || request.volatile;
    if (ordered) request.occurrence = this.dynamicOperation++;
    request.signature = JSON.stringify([request.kind, request.context, request.module, request.expression || '', request.text || '', request.params || null, request.names || null, request.arguments || null,
      ordered ? request.occurrence : null, request.globals?.length ? request.globals : null, request.mode || null]);
    request.effectsPrefix = [...this.dynamicWorld];
    request.observations = [...this.dynamicUsed];
    request.key = JSON.stringify([request.signature, request.effectsPrefix]);
    const entry = this.dynamicJournal.get(request.key);
    if (!entry) throw new DynamicPause(request);
    this.dynamicUsed.push(request.key);
    if (request.kind === 'call') {
      const scope = ['arguments', 'db'].includes(entry.effectScope) ? entry.effectScope : 'opaque';
      this.dynamicEffects.push({ kind: 'call', target: request.target, line: request.line, signature: request.signature, scope });
      if (scope !== 'arguments') this.dynamicWorld.push(request.signature);
    }
    if (entry.error) this.fail(entry.error, node || { line: request.line });
    const wire = entry.value;
    if (wire?.format === 'bsl-outcome-1') {
      if (typeof wire.ok !== 'boolean' || (!wire.ok && typeof wire.error !== 'string') || (wire.ok && wire.value?.format !== 'bsl-graph-1')) throw new DynamicUnsupported('Неверный формат результата помощника');
      if (bindings) {
        const graph = wire.value;
        const root = graph?.nodes?.[graph.root?.id];
        const originals = root?.fields?.find(([n]) => n === 'originals')?.[1];
        const references = graph?.nodes?.[originals?.id]?.items;
        if (!references || references.length !== bindings.length) throw new DynamicUnsupported('Результат не содержит привязку исходных объектов');
        const reuse = [];
        references.forEach((ref, i) => {
          if (ref?.k !== 'node' || !Number.isInteger(ref.id) || ref.id < 0 || reuse[ref.id]) throw new DynamicUnsupported('Неверная привязка исходного объекта');
          reuse[ref.id] = bindings[i];
        });
        const outcome = this.decodeGraph(graph, reuse);
        const changed = outcome.map.get('arguments')?.value;
        if (changed?.k !== 'array') throw new DynamicUnsupported('Результат не содержит параметры вызова');
        if (onArguments) onArguments(changed);
        if (!wire.ok) this.fail(wire.error, node || { line: request.line });
        return outcome.map.get('result')?.value || { k: 'undef' };
      }
      if (wire.arguments && onArguments) onArguments(this.decodeGraph(wire.arguments));
      if (operation.envelope && wire.value) {
        const value = this.decodeGraph(wire.value);
        if (onArguments) onArguments(value);
        if (!wire.ok) this.fail(wire.error, node || { line: request.line });
        return value;
      }
      if (!wire.ok) this.fail(wire.error, node || { line: request.line });
      return this.decodeGraph(wire.value);
    }
    if (wire?.format === 'bsl-graph-1') return this.decodeGraph(wire);
    const value = dynamicDecode(wire);
    return request.kind === 'read' ? dynamicInitialCollection(value) : value;
  }

  decodeGraph(wire, reuse) {
    return ddDecodeGraph(wire, (v) => v.k === 'dynamicInput' ? v : dynamicDecode(v), (s, k) => this.keyOf(s, k),
      { reuse, namespace: 'run:' + this.dynamicOperation + ':' + this.dynamicNextId++ }).root;
  }
  packGraph(value) { return ddPackGraph(value, (v) => v.k === 'dynamicInput' ? v : dynamicEncode(this.force(v))); }
  stateGraph() {
    const fields = (map) => ({ k: 'struct', map: new Map([...map].map(([k, v]) => [k, { name: k, value: v }])) });
    return this.packGraph({ k: 'struct', map: new Map([
      ['locals', { name: 'locals', value: fields(this.dynamicVars) }], ['modules', { name: 'modules', value: fields(this.moduleVars) }]]) }).wire;
  }
  moduleVarNames(src) {
    const current = this.frame;
    if (current?.src === src && current.module?.modules) return new Set(current.module.modules().flatMap((m) => m.vars.map((v) => v.lname)));
    return super.moduleVarNames(src);
  }
  moduleVar(frame, lname, value) {
    const key = frame.module.name.toLowerCase() + ':' + lname;
    if (value !== undefined) { this.moduleVars.set(key, value); return value; }
    if (this.moduleVars.has(key)) return this.moduleVars.get(key);
    const own = frame.module.name === this.dynamicRootFrame?.module.name || frame.method === this.dynamicMethod;
    const declaration = frame.module.modules().flatMap((m) => m.vars).find((v) => v.lname === lname);
    if (!own && !declaration?.exported) throw new DynamicUnsupported('Для закрытой переменной другого модуля нужен его начальный снимок: ' + key);
    const input = this.request({ kind: 'read', expression: own ? declaration?.name || lname : frame.module.name + '.' + (declaration?.name || lname) }, { line: this.dynamicLine });
    this.moduleVars.set(key, input);
    return input;
  }
  keyOf(s, key) {
    if (s.isMap && key.k === 'num') return 'num:' + dynamicEncode(key).v;
    if (s.isMap && ['array', 'struct', 'rec'].includes(key.k)) {
      if (!key.dynamicObjectId && !this.dynamicIds.has(key)) this.dynamicIds.set(key, 'local:' + this.dynamicNextId++);
      return 'o:' + (key.dynamicObjectId || this.dynamicIds.get(key));
    }
    return super.keyOf(s, key);
  }

  execBlock(stmts) {
    if (!this.dynamicRoot && this.frame?.method === this.dynamicMethod) {
      this.dynamicRoot = true;
      if (this.dynamicJob.executionContext) this.frame.ctx = this.dynamicJob.executionContext;
      this.dynamicRootFrame = this.frame;
      const restored = this.dynamicJob.restore;
      if (restored) {
        const state = this.decodeGraph(restored.heap);
        const values = (s) => new Map([...s.map].map(([k, f]) => [k, f.value]));
        if (restored.scope === 'module-state-1') { this.frame.vars = values(state.map.get('locals').value); this.moduleVars = values(state.map.get('modules').value); }
        else this.frame.vars = values(state);
      }
      if (restored) this.dynamicUsed.push(...restored.used);
      this.dynamicVars = this.frame.vars;
      const from = restored ? restored.next : 0;
      for (let i = from; i < stmts.length; i++) {
        const st = stmts[i];
        if (st.line > this.dynamicJob.to) throw new DynamicBoundary(this.dynamicJob.nestedEndpoint ? 'not-reached' : 'range');
        const status = this.exec(st);
        this.dynamicVars = this.frame.vars;
        // Whole top-level statements only; partial loop/branch stacks are
        // never restored as if the enclosing statement had completed.
        if (status.kind !== 'normal') return status;
        if (this.dynamicCheckpointable && !this.platformErrors.size) {
          try {
            // Validate all reachable variables, including aliases. A single
            // clone preserves shared identities between variables.
            const heap = this.stateGraph();
            this.dynamicSnapshots.push({ next: i + 1, through: st.line, heap, scope: 'module-state-1', trace: [...this.dynamicTrace],
              effects: [...this.dynamicEffects], world: [...this.dynamicWorld], operation: this.dynamicOperation,
              dependencies: [...this.dynamicDeps], used: [...this.dynamicUsed] });
            this.dynamicSnapshots = this.dynamicSnapshots.slice(-40);
          } catch { /* a query/opaque object requires replay from an earlier boundary */ }
        }
      }
      return { kind: 'normal' };
    }
    return super.execBlock(stmts);
  }

  exec(st) {
    this.dynamicLine = st.line;
    if (Number.isInteger(this.dynamicJob.stopAtStep) && this.dynamicTrace.length >= this.dynamicJob.stopAtStep) throw new DynamicBoundary('step');
    if (['execute', 'goto', 'await', 'handler'].includes(st.t)) throw new DynamicUnsupported('Не поддерживается оператор в строке ' + st.line + ': ' + st.t);
    const event = { step: this.dynamicTrace.length + 1, line: st.line, module: this.frame?.src?.name || '', method: this.frame?.method?.name || '', operator: st.t };
    if (this.dynamicTrace.length >= 10000) throw new DynamicUnsupported('Трасса превышает 10000 операторов');
    this.dynamicTrace.push(event);
    try {
      const result = super.exec(st); event.status = result.kind;
      if (this.frame === this.dynamicRootFrame && this.dynamicJob.nestedEndpoint && st.line === this.dynamicJob.to
          && ++this.dynamicTargetVisits === (this.dynamicJob.targetOccurrence || 1)) throw new DynamicBoundary('line');
      return result;
    } catch (e) { event.status = e instanceof DynamicPause ? 'waiting' : e instanceof DynamicBoundary ? 'paused' : 'error'; throw e; }
  }

  emit(effect) { throw new DynamicUnsupported('Эффект формы не моделируется в этом режиме: ' + effect.op); }
  action(kind, text) {
    if (kind === 'message') { this.dynamicEffects.push({ kind, text, line: this.dynamicLine, scope: 'virtual' }); return; }
    throw new DynamicUnsupported('Внешний эффект не моделируется в этом режиме: ' + kind);
  }
  abstractLoop() { throw new DynamicUnsupported('Границы или состояние цикла не вычислены точно'); }
  invokeMethod(module, method, args, formCtx, continueCall = null, callLine = 0) {
    if (method.isAsync) throw new DynamicUnsupported('Асинхронный метод требует отдельной модели исполнения: ' + method.name);
    if (this.frame && module.kind === 'form' && (isClientMethod(method) ? 'client' : 'server') !== this.frame.ctx) throw new DynamicUnsupported('Переход между клиентом и сервером требует отдельного контекста: ' + method.name);
    return super.invokeMethod(module, method, args, formCtx, continueCall, callLine);
  }
  construct(node) {
    if (!DD_LOCAL_TYPES.has(node.ltype)) throw new DynamicUnsupported('Конструктор не поддерживается: ' + node.typeName);
    if (['менеджервременныхтаблиц', 'temptablesmanager', 'temporarytablesmanager'].includes(node.ltype)) return { ...this.newRec('МенеджерВременныхТаблиц'), tables: new Map(), closed: false };
    return super.construct(node);
  }

  resolveId(node) {
    const frame = this.frame;
    if (frame?.vars.has(node.lname)) {
      const v = frame.vars.get(node.lname);
      if (v?.k !== 'dynamicInput') return v;
      const read = this.request({ kind: 'read', expression: v.name }, node);
      frame.vars.set(node.lname, read);
      return read;
    }
    const v = super.resolveId(node);
    if (frame?.method === this.dynamicMethod && ['global', 'unknown', 'undef', 'sessionparams', 'data'].includes(v?.k)) {
      const read = this.request({ kind: 'read', expression: node.name }, node);
      frame.vars.set(node.lname, read);
      return read;
    }
    if (v?.k === 'unknown') throw new DynamicUnsupported('Неизвестное значение: ' + node.name);
    return dynamicKnownRef(v);
  }

  assign(target, value, node) {
    if (target.t === 'id' && this.frame?.src && !this.frame.vars.has(target.lname) && this.moduleVarNames(this.frame.src).has(target.lname)) return this.moduleVar(this.frame, target.lname, value);
    if (target.t === 'member' || target.t === 'index') {
      const receiver = this.force(this.eval(target.obj));
      if (receiver.dynamicInitial) throw new DynamicUnsupported('Изменение исходной коллекции требует снимка идентичности объектов');
      if (!['struct', 'array', 'rec'].includes(receiver.k) || receiver.dynamicRef) throw new DynamicUnsupported('Изменение внешнего объекта: ' + this.text(target));
      if (target.t === 'index' && receiver.k === 'struct') {
        if (receiver.fixed) this.fail('Поле объекта недоступно для записи', node);
        const key = this.force(this.eval(target.index));
        if (!receiver.isMap && key.k === 'str') return this.setMember(receiver, key.v, key.v.toLowerCase(), value, node);
        target = { ...target, index: { t: 'lit', v: key } };
      }
      target = { ...target, obj: { t: 'lit', v: receiver } };
    }
    return super.assign(target, value, node);
  }

  setMember(obj, name, l, value, node) {
    if (obj.dynamicInitial) throw new DynamicUnsupported('Изменение исходной коллекции требует снимка идентичности объектов: ' + name);
    const td = obj.owner?.columnTypes?.get(l);
    if (td?.q?.str?.fixed && td.q.str.length > 0) throw new DynamicUnsupported('Присваивание строки фиксированной длины пока не моделируется: ' + name);
    if (td?.types?.some((t) => /^(дата|date)$/i.test(t)) && td.q?.date?.parts && !/^(датавремя|datetime)$/i.test(td.q.date.parts)) throw new DynamicUnsupported('Квалификаторы части даты пока не моделируются: ' + name);
    if (td?.types?.some((t) => !/^(число|number|строка|string|дата|date|булево|boolean)$/i.test(t))) throw new DynamicUnsupported('Присваивание сложного типа колонки пока не моделируется: ' + name);
    return super.setMember(obj, name, l, value, node);
  }
  setIndex(obj, key, value, node) {
    if (obj.dynamicInitial) throw new DynamicUnsupported('Изменение исходного массива требует снимка идентичности объектов');
    if (obj.fixed) this.fail('Значение объекта недоступно для записи', node);
    return super.setIndex(obj, key, value, node);
  }
  binary(node) {
    if (['=', '<>'].includes(node.op)) {
      const a = this.force(this.eval(node.l)), b = this.force(this.eval(node.r));
      if ((a.dynamicInitial || b.dynamicInitial) && ['array', 'struct'].includes(a.k) && ['array', 'struct'].includes(b.k)) throw new DynamicUnsupported('Сравнение исходных коллекций требует идентичности объектов 1С');
      if (['array', 'struct', 'rec'].includes(a.k) && ['array', 'struct', 'rec'].includes(b.k)) return { k: 'bool', v: node.op === '=' ? a === b : a !== b };
      return super.binary({ ...node, l: { t: 'lit', v: a }, r: { t: 'lit', v: b } });
    }
    return super.binary(node);
  }

  getMember(obj, name, l, node) {
    if (obj.type === 'МенеджерВременныхТаблиц' && ['таблицы', 'tables'].includes(l)) {
      if (obj.closed) this.fail('Менеджер временных таблиц закрыт', node);
      return { ...this.newRec('ВременныеТаблицыЗапроса'), manager: obj };
    }
    if (obj.type === 'ВременнаяТаблицаЗапроса' && ['полноеимя', 'fullname'].includes(l)) return { k: 'str', v: obj.tableName };
    if (obj.dynamicRef) return this.request({ kind: 'read', volatile: true, expression: dynamicLiteral(dynamicEncode(obj)) + '.' + name }, node);
    const v = super.getMember(obj, name, l, node);
    if (v?.k === 'unknown') throw new DynamicUnsupported('Не вычислено свойство: ' + this.text(node));
    return dynamicKnownRef(v);
  }

  builtin(l, node) {
    if (['сообщить', 'message'].includes(l)) return super.builtin(l, node);
    if (DD_EFFECTS.has(l)) throw new DynamicUnsupported('Внешний эффект не выполняется: ' + this.text(node));
    if (DD_ENVIRONMENT.has(l)) {
      const args = node.args.map((n) => n ? dynamicEncode(this.force(this.eval(n))) : { k: 'undef' });
      return this.request({ kind: 'read', volatile: true, expression: node.callee.name + '(' + args.map(dynamicLiteral).join(', ') + ')' }, node);
    }
    if (['значениезаполнено', 'valueisfilled', 'типзнч', 'typeof'].includes(l) && node.args.length === 1) {
      const arg = this.force(this.eval(node.args[0]));
      if (arg.dynamicRef) return ['типзнч', 'typeof'].includes(l) ? { k: 'type', name: arg.dynamicRef.type }
        : { k: 'bool', v: !!arg.dynamicRef.xml && arg.dynamicRef.xml !== '00000000-0000-0000-0000-000000000000' };
      return super.builtin(l, { ...node, args: [{ t: 'lit', v: arg }] });
    }
    if (!DD_LOCAL_BUILTINS.has(l) && !Object.hasOwn(GLOBAL_FUNCTIONS, l)) throw new DynamicUnsupported('Функция не поддерживается: ' + this.text(node));
    const v = super.builtin(l, node);
    if (v?.k === 'unknown') throw new DynamicUnsupported('Функция не поддерживается: ' + this.text(node));
    return v;
  }

  callMethod(obj, name, l, node) {
    if (DD_EFFECTS.has(l)) throw new DynamicUnsupported('Внешний эффект не выполняется: ' + this.text(node));
    if (!['array', 'struct', 'rec', 'module', 'manager', 'mdenum', 'md', 'mdcoll', 'mdcollname', 'str', 'date', 'num', 'type'].includes(obj.k)) {
      throw new DynamicUnsupported('Вызов метода внешнего объекта: ' + this.text(node));
    }
    if (obj.dynamicInitial && !['количество', 'count', 'получить', 'get', 'найти', 'find', 'индекс', 'indexof', 'вграница', 'ubound', 'свойство', 'property'].includes(l)) {
      throw new DynamicUnsupported('Изменение исходной коллекции требует снимка идентичности объектов: ' + name);
    }
    if (obj.dynamicRef && ['пустая', 'isempty'].includes(l)) return { k: 'bool', v: !obj.dynamicRef.xml || obj.dynamicRef.xml === '00000000-0000-0000-0000-000000000000' };
    return dynamicKnownRef(super.callMethod(obj, name, l, node));
  }

  getIndex(obj, key, node) {
    if (obj.type === 'ВременныеТаблицыЗапроса') {
      if (obj.manager.closed) this.fail('Менеджер временных таблиц закрыт', node);
      const names = [...obj.manager.tables.keys()];
      const name = key.k === 'str' ? names.find((n) => n.toLowerCase() === key.v.toLowerCase()) : key.k === 'num' ? names[Math.floor(key.v)] : null;
      if (!name) this.fail('Индекс находится за границами диапазона', node);
      return { ...this.newRec('ВременнаяТаблицаЗапроса'), manager: obj.manager, tableName: name };
    }
    return super.getIndex(obj, key, node);
  }
  execForEach(st) {
    const value = this.force(this.eval(st.coll));
    if (value.type !== 'ВременныеТаблицыЗапроса') return super.execForEach({ ...st, coll: { t: 'lit', v: value } });
    const items = [...value.manager.tables.keys()].map((name) => ({ ...this.newRec('ВременнаяТаблицаЗапроса'), manager: value.manager, tableName: name }));
    return super.execForEach({ ...st, coll: { t: 'lit', v: { k: 'array', items, conds: items.map(() => null) } } });
  }

  callExternal(module, lname, argNodes, args, node) {
    if (module.kind === 'common') {
      const flags = this.index.commonModuleFlags(module.name);
      if (flags && ((this.frame?.ctx === 'client' && !flags.client) || (this.frame?.ctx === 'server' && !flags.server && !flags.externalConnection))) throw new DynamicUnsupported('Общий модуль требует другого контекста: ' + module.name);
    }
    const entry = module.get(lname);
    const body = entry && (entry.base || entry.ext || entry.change);
    // Concrete execution must not use abstract BSP answers, purity shortcuts
    // or guessed reusable session results from the form analyzer.
    if (body?.body?.length || entry?.instead?.some((m) => m.body.length)) return this.invokeEntry(module, entry, args, false, node);
    const values = args.map((a) => this.force(a?.value || { k: 'undef' }));
    if (values.some((v) => v.dynamicInitial)) throw new DynamicUnsupported('Для изменяемого аргумента нужен исходный снимок идентичности объектов');
    const packed = this.packGraph({ k: 'array', items: values, conds: values.map(() => null) });
    const name = node.callee?.name || body?.name || lname;
    const target = module.kind === 'common' ? module.name : this.text(node.callee).slice(0, -name.length - 1);
    const shown = values.map((v) => { try { return dynamicLiteral(dynamicEncode(v)); } catch { return ddValueDisplay(v, dynamicEncode, 200); } });
    return this.request({ kind: 'call', target: target + '.' + name, procedure: body ? !body.isFunc : !!node.statement, arguments: packed.wire,
      expression: target + '.' + name + '(' + shown.join(', ') + ')' }, node,
      (changed) => {
        if (changed.items.length !== args.length) throw new DynamicUnsupported('Число параметров вызова изменилось при переносе');
        changed.items.forEach((v, i) => { if (args[i]?.ref) args[i].ref(v); });
      }, packed.objects);
  }

  queryMethod(rec, l, args) {
    if (['РезультатЗапроса', 'ВыборкаИзРезультатаЗапроса'].includes(rec.type)
        && ['выбрать', 'choose', 'select', 'выгрузить', 'unload', 'следующий', 'next'].includes(l)
        && args.some((a) => a && a.k !== 'undef')) throw new DynamicUnsupported('Обход группировок и иерархии результата запроса не переносится');
    if (rec.type === 'ВременныеТаблицыЗапроса') {
      if (rec.manager.closed) this.fail('Менеджер временных таблиц закрыт', { line: this.dynamicLine });
      if (['количество', 'count'].includes(l)) return decNum(BigInt(rec.manager.tables.size), 0);
      if (['получить', 'get'].includes(l)) return this.getIndex(rec, args[0], { line: this.dynamicLine });
      if (['найти', 'find'].includes(l)) {
        const key = args[0];
        const name = key?.k === 'str' ? [...rec.manager.tables.keys()].find((n) => n.toLowerCase() === key.v.toLowerCase()) : null;
        return name ? { ...this.newRec('ВременнаяТаблицаЗапроса'), manager: rec.manager, tableName: name } : { k: 'undef' };
      }
      if (['индекс', 'indexof'].includes(l)) {
        const item = args[0];
        if (item?.type !== 'ВременнаяТаблицаЗапроса') this.fail('Несоответствие типов параметра', { line: this.dynamicLine });
        return decNum(BigInt(item.manager === rec.manager ? [...rec.manager.tables.keys()].indexOf(item.tableName) : -1), 0);
      }
      throw new DynamicUnsupported('Метод коллекции временных таблиц не поддерживается: ' + l);
    }
    if (rec.type === 'ВременнаяТаблицаЗапроса' && ['получитьданные', 'getdata'].includes(l)) {
      const table = rec.manager.tables.get(rec.tableName);
      if (!table || rec.manager.closed) this.fail('Временная таблица недоступна', { line: this.dynamicLine });
      const copy = this.decodeGraph(this.packGraph(table).wire);
      return { ...this.newRec('РезультатЗапроса'), resultTable: copy, result: copy.items.map((r) => new Map([...r.map].map(([n, f]) => [n, f.value]))) };
    }
    if (rec.type === 'МенеджерВременныхТаблиц' && ['закрыть', 'close'].includes(l)) { rec.closed = true; rec.tables.clear(); return { k: 'undef' }; }
    if (rec.type === 'Запрос' && ['выполнить', 'execute', 'выполнитьпакет', 'executebatch'].includes(l)) {
      const text = this.force(rec.props.get('текст') || rec.props.get('text'));
      if (text?.k !== 'str') throw new DynamicUnsupported('Запрос с неизвестным текстом');
      const manager = this.force(rec.props.get('менеджервременныхтаблиц') || rec.props.get('temptablesmanager') || rec.props.get('temporarytablesmanager') || { k: 'undef' });
      if (manager.k !== 'undef' && manager.type !== 'МенеджерВременныхТаблиц') throw new DynamicUnsupported('Менеджер временных таблиц не перенесён');
      if (manager.closed) this.fail('Менеджер временных таблиц закрыт', { line: this.dynamicLine });
      const values = [...rec.params].map(([name, value]) => ({ k: 'array', items: [{ k: 'str', v: name }, this.force(value)], conds: [null, null] }));
      let params = null;
      try { params = [...rec.params].map(([name, value]) => [name, dynamicEncode(this.force(value))]); } catch { /* the graph carries richer parameters */ }
      const input = this.packGraph({ k: 'struct', map: new Map([['parameters', { name: 'parameters', value: { k: 'array', items: values, conds: values.map(() => null) } }], ['manager', { name: 'manager', value: manager }]]) }).wire;
      const mode = /^(выполнитьпакет|executebatch)$/.test(l) ? 'batch' : 'execute';
      const response = this.request({ kind: 'query', text: text.v, params, arguments: input, mode, envelope: true }, { line: this.dynamicLine }, (state) => {
        const updated = state.k === 'struct' ? state.map.get('manager')?.value : null;
        if (manager.type === 'МенеджерВременныхТаблиц' && updated?.type === manager.type) { manager.tables = updated.tables; manager.closed = updated.closed; }
      });
      const result = response.k === 'struct' && response.map.has('result') ? response.map.get('result').value : response;
      if (mode === 'batch') {
        if (result.k !== 'array' || result.items.some((r) => r.k !== 'undef' && r.type !== 'РезультатЗапроса')) throw new DynamicUnsupported('Ответ пакета не содержит результаты запросов');
        return result;
      }
      if (result.k === 'undef' || result.type === 'РезультатЗапроса') return result;
      if (result.k !== 'array' || result.items.some((r) => r.k !== 'struct')) throw new DynamicUnsupported('Ответ запроса должен быть массивом строк-структур');
      const rows = result.items.map((r) => new Map([...r.map].map(([n, f]) => [n, f.value])));
      return { ...this.newRec('РезультатЗапроса'), result: rows, resultTable: result.valueTable ? result : undefined };
    }
    if (rec.resultTable && ['выгрузить', 'unload'].includes(l)) return this.decodeGraph(this.packGraph(rec.resultTable).wire);
    if (rec.resultTable && ['выбрать', 'select'].includes(l)) return { ...this.newRec('ВыборкаИзРезультатаЗапроса'), rows: rec.result, resultTable: rec.resultTable, pos: -1 };
    return super.queryMethod(rec, l, args);
  }

  eval(node) {
    const v = this.force(super.eval(node));
    if (v?.k === 'unknown') throw new DynamicUnsupported('Не вычислено: ' + this.text(node));
    return v;
  }

  decide(node) {
    const c = super.decide(node);
    if (c === null) throw new DynamicUnsupported('Не вычислено условие: ' + this.text(node));
    return c;
  }
}

export function runDynamic(index, job) {
  const deps = new Map();
  const original = index.source;
  const frozenSource = job.sourceSnapshot ? new Map(job.sourceSnapshot) : null;
  const source = Object.assign(Object.create(original), { extensions: job.sourceOwners || original.extensions,
    commonModules: () => job.moduleNames || [...index.commonModuleNames.values()], parseCache: null, cacheKey: null,
    read(owner, rel) {
      const key = JSON.stringify([owner, rel]);
      const text = owner === (job.owner || '') && rel === job.rel && typeof job.sourceText === 'string' ? job.sourceText : frozenSource ? frozenSource.get(key) ?? null : original.read(owner, rel);
      deps.set(JSON.stringify([owner, rel]), text);
      return text;
    } });
  const fresh = new ConfigIndex(source);
  const mod = moduleOf(fresh, job.rel);
  if (!mod) throw new DynamicUnsupported('Модуль не поддерживается');
  const parsed = job.owner ? mod.exts.find((x) => x.owner === job.owner) : mod.base;
  const originalParsed = parseModule(job.baselineText ?? parsed.source);
  const anchor = [...originalParsed.methods.values()].find((m) => m.line < job.from && job.from <= m.endLine);
  const method = anchor && parsed.methods.get(anchor.lname);
  if (!method || method.parseError || anchor.parseError) throw new DynamicUnsupported('Начальная остановка не в разобранном методе');
  const start = anchor.body.findIndex((st) => st.line === job.from);
  if (start < 0) throw new DynamicUnsupported('Начальная остановка должна быть в начале оператора верхнего уровня метода');
  const currentStart = method.body[start];
  const lineOffset = (text, line) => { let at = 0; for (let n = 1; n < line; n++) { const next = text.indexOf('\n', at); at = next < 0 ? text.length : next + 1; } return at; };
  const begin = lineOffset(parsed.source, method.line);
  const end = lineOffset(parsed.source, method.endLine + 1);
  const anchorBegin = lineOffset(originalParsed.source, anchor.line);
  if (!currentStart || originalParsed.source.slice(anchorBegin, anchor.body[start].s) !== parsed.source.slice(begin, currentStart.s)) {
    throw new DynamicUnsupported('Код перед начальной остановкой изменён; требуется новая остановка');
  }
  const body = method.body.slice(start);
  let nestedEndpoint = false;
  const visitEndpoint = (n) => {
    if (!n || typeof n !== 'object') return;
    if (['assign', 'expr', 'return', 'if', 'while', 'for', 'foreach', 'try', 'raise', 'break', 'continue', 'var'].includes(n.t) && n.line === job.to) nestedEndpoint = true;
    for (const [k, v] of Object.entries(n)) if (k !== 'module' && typeof v === 'object') (Array.isArray(v) ? v : [v]).forEach(visitEndpoint);
  };
  for (const st of body) {
    if (st.line > job.to) break;
    const lastLine = parsed.source.slice(0, st.en).split('\n').length;
    if (lastLine > job.to) {
      if (st.line !== job.to) visitEndpoint(st);
      if (!nestedEndpoint) throw new DynamicUnsupported('Конечная строка не является оператором; выберите строку исполнения или границу ' + lastLine);
    }
  }
  const entry = { ...method, body };
  const context = parsed.source.slice(0, begin) + parsed.source.slice(end);
  const prefix = body.map((st) => parsed.source.slice(st.s, st.en));
  const rootKey = JSON.stringify([job.owner || '', job.rel]);
  const anchorKey = JSON.stringify([method.lname, start, parsed.source.slice(begin, currentStart.s), job.executionContext || '']);
  const recorded = new Map((job.journal || []).map((e) => [e.key, e]));
  const validSnapshots = [];
  let restore = null, cacheReason = (job.snapshots || []).length ? 'Код или граница прогона изменились' : 'Подходящего снимка ещё нет';
  for (const s of job.snapshots || []) {
    if (s.anchor !== anchorKey || s.context !== context || s.method !== method.lname || s.next > body.length || !s.prefix.every((t, i) => prefix[i] === t)) continue;
    if (!s.answers.every(([k, value]) => recorded.has(k) && JSON.stringify([recorded.get(k).value, recorded.get(k).effectScope || null]) === value)) { cacheReason = 'Записанные входные данные изменились'; continue; }
    const compatible = s.dependencies.every(([k, t]) => k === rootKey || (() => { const [o, r] = JSON.parse(k); return source.read(o, r) === t; })());
    if (compatible) {
      validSnapshots.push(s);
      const completedThrough = parsed.source.slice(0, body[s.next - 1]?.en || 0).split('\n').length;
      if (completedThrough <= job.to && (!Number.isInteger(job.stopAtStep) || s.trace.length <= job.stopAtStep) && (!restore || s.next > restore.next)) restore = s;
    }
    else if (!compatible) cacheReason = 'Исходник зависимого модуля изменился';
  }
  const a = new DynamicAnalyzer(fresh, entry, { ...job, restore, nestedEndpoint }, deps);
  if (restore) for (const [k, text] of restore.dependencies) if (k !== rootKey) deps.set(k, text);
  // Locals existing at the initial stop are read lazily. Once assigned by
  // virtual execution, their real-frame values are never read again.
  const params = entry.params.map((p) => ({ value: { k: 'dynamicInput', name: p.name }, ref: null }));
  const baseExec = a.execBlock.bind(a);
  a.execBlock = function (stmts) {
    if (!this.dynamicRoot && this.frame?.method === entry && !restore) {
      if (job.executionContext) this.frame.ctx = job.executionContext;
      const names = new Map(entry.params.map((p) => [p.lname, p.name]));
      const visit = (n) => {
        if (!n || typeof n !== 'object') return;
        if (n.t === 'assign' && n.target.t === 'id') names.set(n.target.lname, n.target.name);
        if (n.lvar) names.set(n.lvar, n.var);
        for (const [k, v] of Object.entries(n)) if (k !== 'module' && typeof v === 'object') (Array.isArray(v) ? v : [v]).forEach(visit);
      };
      entry.body.forEach(visit);
      const globals = this.moduleVarNames(this.frame.src);
      for (const [lname, name] of names) if (!globals.has(lname) || entry.params.some((p) => p.lname === lname)) this.frame.vars.set(lname, { k: 'dynamicInput', name });
      if (job.capture) {
        const globalNames = this.frame.module.modules().flatMap((m) => m.vars.map((v) => v.name));
        if (entry.params.some((p) => globals.has(p.lname))) throw new DynamicUnsupported('Одноимённые локальные и модульные переменные требуют отдельных областей native-снимка');
        const initial = this.request({ kind: 'capture', names: entry.params.map((p) => p.name), globals: [...new Set(globalNames)] }, { line: job.from });
        if (initial.k !== 'struct') throw new DynamicUnsupported('Начальный снимок не является структурой');
        for (const [lname, field] of initial.map) {
          if (globals.has(lname)) this.moduleVar(this.frame, lname, field.value);
          else this.frame.vars.set(lname, field.value);
        }
      }
    }
    return baseExec(stmts);
  };
  let status = 'complete', request = null, error = '', result = { k: 'undef' };
  try { result = a.invokeMethod(mod, entry, params, mod.kind === 'form'); if (nestedEndpoint) status = 'not-reached'; }
  catch (e) {
    if (e instanceof DynamicPause) { status = 'waiting'; request = e.request; }
    else if (e instanceof DynamicBoundary) { status = ['step', 'line'].includes(e.reason) ? 'paused' : e.reason === 'not-reached' ? 'not-reached' : 'complete'; }
    else { status = e instanceof DynamicUnsupported ? 'unsupported' : 'error'; error = e.message || String(e); }
  }
  const vars = [...a.dynamicVars].map(([name, value]) => ({ name, kind: value.k, display: ddValueDisplay(value, dynamicEncode) }));
  vars.push(...[...a.moduleVars].map(([name, value]) => ({ name, scope: 'module', kind: value.k, display: ddValueDisplay(value, dynamicEncode) })));
  const snapshots = a.dynamicSnapshots.map((s) => ({ ...s, prefix: prefix.slice(0, s.next), context, method: method.lname, anchor: anchorKey,
    answers: [...new Set([...(restore?.used || []), ...s.used])].map((k) => [k, JSON.stringify([recorded.get(k)?.value, recorded.get(k)?.effectScope || null])]) }));
  let state = null;
  try { state = a.stateGraph(); } catch { /* report opaque values without inventing a transferable state */ }
  return { status, method: method.name, rel: job.rel, owner: job.owner || '', variables: vars, state, sourceSnapshot: [...deps], sourceOwners: [...source.extensions], moduleNames: source.commonModules(),
    replayBase: { rel: job.rel, owner: job.owner || '', from: job.from, to: job.to, baselineText: originalParsed.source, sourceText: parsed.source, executionContext: job.executionContext },
    errors: [...a.platformErrors.values()], error, request, effects: a.dynamicEffects,
    result: ddValueDisplay(result, dynamicEncode), trace: a.dynamicTrace,
    snapshots: [...new Map([...validSnapshots, ...snapshots].map((s) => [s.next, s])).values()].sort((x, y) => x.next - y.next).slice(-40),
    cache: { reason: restore ? 'Восстановлен неизменённый префикс' : cacheReason, statements: restore?.next || 0, journalHits: a.dynamicUsed.length },
    reusedThrough: restore?.through || null, steps: a.steps, used: a.dynamicUsed, line: a.dynamicLine || currentStart.line };
}
