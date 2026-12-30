// What the objects of the platform with a state share (XML, DOM, files, streams, HTTP,
// spreadsheet documents). Such an object is a record with host — its behaviour:
//   method(h, rec, name, args)  a value, null (unknown) or undefined (not one it has)
//   get(h, rec, name)           a property, the same way; closed: another one fails as in 1C
//   set(h, rec, name, value)    true when it took the value
//   items(h, rec)               the elements of a collection (Для Каждого, [i]) or null
//   describe(h, rec)            its content as a run shows it
// and state — a journaled box: a branch of an unknown condition puts the state back, two
// branches that leave different ones leave it unknown. h is the interpreter's side
// (hostEnv of bsl-host-objects.mjs).

export function hostRec(h, type, host, state) {
  const rec = h.newRec(type);
  rec.exactType = true;
  rec.shown = type;
  rec.host = host;
  rec.state = h.bornBox(new Map(Object.entries(state)));
  return rec;
}
// A JavaScript value in a slot: the same one on both paths, else unknown.
export const hostRaw = (v) => ({ k: 'raw', v });
export const hNum = (v) => ({ k: 'num', v });
export const hStr = (x) => (x && x.k === 'str' ? x.v : null);
// An argument given (not omitted, not Неопределено).
export const hOk = (x) => !!x && !x.omitted && x.k !== 'undef';
export function hRaw(rec, key) { const x = rec.state.get(key); return x && x.k === 'raw' ? x.v : undefined; }
export function hKnown(rec, key) { const x = rec.state.get(key); return x && (x.k === 'num' || x.k === 'str' || x.k === 'bool') ? x.v : undefined; }
// null leaves the slot unknown.
export function hSet(h, rec, key, value) { h.jset(rec.state, key, value === null ? { k: 'unknown', text: rec.type + '.' + key } : value); }
