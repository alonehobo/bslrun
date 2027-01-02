// The mocks of a base live in the folder mocks beside its export, so that the next run takes them by name:
//   E:\Проект\mocks\система.json, E:\Проект\src\cf\… -> --mocks система
// and the list of what a run lacked, which the data processor СборМока reads.
import fs from 'node:fs';
import path from 'node:path';

const isFile = (f) => { try { return fs.statSync(f).isFile(); } catch { return false; } };

/** The folders mocks of the places and of those above them, the nearest first. */
export function mockFolders(places) {
  const out = [];
  for (const place of places) {
    for (let dir = path.resolve(place); ; dir = path.dirname(dir)) {
      const folder = path.join(dir, 'mocks');
      if (!out.includes(folder) && fs.existsSync(folder) && fs.statSync(folder).isDirectory()) out.push(folder);
      if (path.dirname(dir) === dir) break;
    }
  }
  return out;
}

export const mockNames = (folder) => fs.readdirSync(folder).filter((f) => /\.json$/i.test(f)).sort((a, b) => a.localeCompare(b, 'ru'));

/** The file of --mocks: as given, else a name in a folder mocks. */
export function mockFile(name, places) {
  if (isFile(name)) return name;
  const folders = mockFolders(places);
  for (const folder of folders) for (const file of [name, name + '.json']) if (isFile(path.join(folder, file))) return path.join(folder, file);
  const names = folders.flatMap(mockNames).map((f) => f.replace(/\.json$/i, ''));
  throw new Error('нет файла ' + name + (names.length ? '; в папке mocks есть: ' + names.join(', ') : ''));
}

/** The file of --questions for СборМока: the questions as text and what to read of the base, with its conditions (mock-fill.mjs). */
export function questionsFile(result, lacked, mocks = []) {
  const list = (items) => (items.length ? '[\n' + items.map((x) => '  ' + JSON.stringify(x)).join(',\n') + '\n ]' : '[]');
  return '{\n "questions": ' + list(lackedLines(result)) + ',\n "mocks": ' + JSON.stringify(mocks) + ',\n "root": ' + JSON.stringify(lacked.root) + ',\n "needs": ' + list(lacked.needs) + '\n}\n';
}
/** The tables the base gave not all the rows of: what is computed by them may be wrong. */
export function cutTables(mocks) {
  return [...new Set((((mocks || {}).$read || {}).rows || []).filter((r) => r.cut).map((r) => r.table))];
}

/** What the run lacked, a line each: the questions, the tables taken as empty and those made up. */
export function lackedLines(result) {
  const lines = new Set();
  for (const r of result.cases || [result]) {
    for (const name of Object.keys(r.generated_tables || {})) lines.add('Таблица запроса: ' + name);
    for (const e of r.effects || []) {
      const m = e.kind === 'assumed' && /^(?:Таблица (.+): нет в данных, считается пустой|(Идентификатор\..+): объекта нет в данных.*)$/.exec(String(e.text || ''));
      if (m) lines.add('Таблица запроса: ' + (m[1] || m[2]));
    }
    for (const q of r.questions || []) lines.add(q.question.replace(/\s*\n\s*/g, ' '));
  }
  return [...lines];
}
