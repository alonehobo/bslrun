// Fixed form attributes are not implicit locals: assigning an object can lose
// its type before the next member access. This rule uses the declared XML type.
const FORM_ASSIGN_PRIMITIVES = new Map([
  ['xs:boolean','булево'],['boolean','булево'],['булево','булево'],
  ['xs:decimal','число'],['xs:integer','число'],['number','число'],['число','число'],
  ['xs:string','строка'],['string','строка'],['строка','строка'],['localstringtype','строка'],
  ['xs:datetime','дата'],['xs:date','дата'],['date','дата'],['дата','дата'],
  ['undefined','неопределено'],['неопределено','неопределено'],['null','null'],
]);
const FORM_ASSIGN_SIMPLE = new Set(['булево','число','строка','дата']);
const FORM_ASSIGN_EMPTY = new Set(['неопределено','null']);

export function checkFormAssignments({method, attributes, declared, moduleVars, assigned, methods, knownTypes, platformName, displayType, usageCache={}}) {
  const normalize = raw => {
    const name=String(raw||'').trim().toLowerCase();
    if (/^cfg:\w+(ref|object|recordset|recordmanager)\..+$/.test(name)) return name;
    const plain=name.replace(/^v8:/,'');
    return FORM_ASSIGN_PRIMITIVES.get(name)||FORM_ASSIGN_PRIMITIVES.get(plain)
      || (plain==='valuelisttype'?'списокзначений':platformName(plain)) || null;
  };
  const fixedTypes = attribute => {
    const raw=attribute.types?.length?attribute.types:[attribute.type];
    const types=raw.map(normalize);
    return types.length&&types.every(t=>t&&!/^(произвольный|any|anytype)$/.test(t))?[...new Set(types)]:null;
  };
  const shadow=new Set([...declared,...moduleVars]);
  const attrName = (node, names=shadow) => {
    if(node?.t==='id'&&!names.has(node.lname)&&attributes.has(node.lname))return node.lname;
    if(node?.t==='member'&&node.obj?.t==='id'&&!names.has(node.obj.lname)
      &&/^(этаформа|thisform|этотобъект|thisobject)$/.test(node.obj.lname)&&attributes.has(node.lname))return node.lname;
    return null;
  };
  // Only unconditional, earlier local assignments prove an alias's type.
  // A branch-only or future assignment may leave the variable undefined here.
  const straightAssignments=new Set((method.body||[]).filter(n=>n.t==='assign').map(n=>n.value));
  const infer = (node, seen=new Set()) => {
    if(!node)return null;
    if(node.t==='paren'||node.t==='await')return infer(node.e,seen);
    if(node.t==='lit')return [{num:'число',str:'строка',bool:'булево',date:'дата',undef:'неопределено',null:'null'}[node.v?.k]].filter(Boolean);
    if(node.t==='tern'){
      const a=infer(node.a,new Set(seen)),b=infer(node.b,new Set(seen));
      return a&&b?[...new Set([...a,...b])]:null;
    }
    if(node.t==='id'){
      const attr=attrName(node);
      if(attr)return fixedTypes(attributes.get(attr));
      if(seen.has(node.lname))return null;
      if(assigned.has(node.lname)){
        const next=new Set(seen).add(node.lname),values=assigned.get(node.lname).map(v=>v&&!v.foreach&&straightAssignments.has(v)&&v.s<node.s?infer(v,new Set(next)):null);
        return values.length&&values.every(v=>v?.length)?[...new Set(values.flat())]:null;
      }
    }
    const types=knownTypes(node)?.map(normalize);
    return types?.length&&types.every(Boolean)?[...new Set(types)]:null;
  };
  const walk = (node, visit) => {
    if(!node||typeof node!=='object')return;
    if(Array.isArray(node)){for(const item of node)walk(item,visit);return;}
    visit(node);
    for(const [key,value]of Object.entries(node))if(key!=='module'&&value&&typeof value==='object')walk(value,visit);
  };
  const localNames = m => {
    const names=new Set([...moduleVars,...m.params.map(p=>p.lname)]);
    walk(m.body,node=>{if(node.t==='var')for(const n of node.names)names.add(String(n).toLowerCase());});
    return names;
  };
  const inContext = m => !(m.annotations||[]).some(a=>/^(насерверебезконтекста|atservernocontext|наклиентенасерверебезконтекста|atclientatservernocontext|наклиентенасервере|atclientatserver)$/.test(a.lname));
  const looksLocal = name => {
    // Build once per module/context, and only if an unknown assignment needs it.
    if(!usageCache.usage){
      const usage=new Map();
      for(const m of methods)if(inContext(m)){
        const names=localNames(m);
        walk(m.body,node=>{
          const used=attrName(node,names);
          if(used){if(!usage.has(used))usage.set(used,{methods:new Set(),objects:new Set()});usage.get(used).methods.add(m);}
          const object=(node.t==='member'||node.t==='index')&&attrName(node.obj,names);
          if(object){if(!usage.has(object))usage.set(object,{methods:new Set(),objects:new Set()});usage.get(object).objects.add(m);}
        });
      }
      usageCache.usage=usage;
    }
    const use=usageCache.usage.get(name);
    return use?.methods.size===1&&use.objects.has(method);
  };
  const compatible = (type,allowed) => allowed.includes(type)||FORM_ASSIGN_EMPTY.has(type)
    // Primitive conversions are ordinary form assignments. This is an object
    // type-loss rule, not a validator of every value's conversion/qualifiers.
    || (FORM_ASSIGN_SIMPLE.has(type)&&allowed.some(t=>FORM_ASSIGN_SIMPLE.has(t)))
    || (allowed.some(t=>/^cfg:\w+object\./.test(t)||t==='таблицазначений'||t==='деревозначений')&&/^данныеформы/.test(type));
  const out=[];
  walk(method.body,node=>{
    if(node.t!=='assign')return;
    const name=attrName(node.target),attribute=name&&attributes.get(name),allowed=attribute&&fixedTypes(attribute);
    if(!allowed)return;
    const actual=infer(node.value),declaredTypes=allowed.map(displayType),base={node:node.target,attribute:attribute.name,declared_types:declaredTypes};
    if(actual?.length){
      if(actual.some(type=>compatible(type,allowed)))return;
      const assignedTypes=actual.map(displayType);
      out.push({...base,rule:'FormAttributeTypeMismatch',severity:'error',assigned_types:assignedTypes,
        message:'Присваивание реквизиту формы «'+attribute.name+'» ('+declaredTypes.join(' | ')+') значения типа '+assignedTypes.join(' | ')+': значение будет приведено к типу реквизита. Если нужна локальная переменная, переименуйте её.'});
    }else if(node.value?.t!=='new'&&allowed.every(t=>FORM_ASSIGN_SIMPLE.has(t))&&looksLocal(name)){
      out.push({...base,rule:'FormAttributeLocalVariableRisk',severity:'warning',
        message:'Реквизит формы «'+attribute.name+'» ('+declaredTypes.join(' | ')+') используется как объект внутри одной процедуры, но тип присваиваемого значения неизвестен. Проверьте совпадение имени с предполагаемой локальной переменной; при необходимости переименуйте её.'});
    }
  });
  return out;
}
