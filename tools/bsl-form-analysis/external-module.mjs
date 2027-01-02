// An external data processor or report (<Name>.xml beside <Name>/, src/epf of a
// project) checked in the configuration it is bound to: its files read as a
// processor (report) of that configuration's dump. Shared by the worker
// (browser-api.mjs) and the CLI (check.mjs); the binding is found the way the
// BSLEdit host finds it (analyzer.cpp ExternalProject).

// <dir>/<Name>/Ext/ObjectModule.bsl, <dir>/<Name>/Forms/<Form>/Ext/Form/Module.bsl ...:
// { dir, name, tail } — the shape only; whether <dir>/<Name>.xml is an external one is read later.
export function externalLocation(modulePath) {
  const m = /^(.*?)[\\/]([^\\/]+)[\\/]((?:Ext[\\/](?:ObjectModule|ManagerModule)|Forms[\\/][^\\/]+[\\/]Ext[\\/]Form[\\/]Module)\.bsl)$/.exec(String(modulePath));
  return m ? { dir: m[1], name: m[2], tail: m[3].replace(/\\/g, '/') } : null;
}

// The kind of an external object by the text of <Name>.xml: 'processor' | 'report' | null.
export function externalKind(xml) {
  const head = String(xml || '').slice(0, 4000);
  return /<ExternalDataProcessor\b/.test(head) ? 'processor' : /<ExternalReport\b/.test(head) ? 'report' : null;
}

const EXTERNAL = {
  processor: { dir: 'DataProcessors', tag: 'ExternalDataProcessor', inner: 'DataProcessor' },
  report: { dir: 'Reports', tag: 'ExternalReport', inner: 'Report' },
};

// The rel of the module of an external object once mounted (DataProcessors/<Name>/<tail>).
export function externalRel(kind, name, tail) {
  return EXTERNAL[kind].dir + '/' + name + '/' + tail;
}

// A source whose DataProcessors/<Name>(.xml) (Reports/ of a report) of the configuration are the
// files of the external object, read from the source's owner `from` (its folder); the rest is the
// configuration's — none when the source has no root for it.
export function mountExternal(source, { name, kind, from = '#ext' }) {
  const { dir, tag, inner } = EXTERNAL[kind];
  const head = dir + '/' + name;
  const map = (owner, rel) => (owner !== '' ? null : rel === head + '.xml' ? name + '.xml' : rel.startsWith(head + '/') ? rel.slice(dir.length + 1) : null);
  const rename = new RegExp('(</?)' + tag + '\\b', 'g');
  const read = (owner, rel) => {
    const m = map(owner, rel);
    if (m == null) return source.read(owner, rel);
    const text = source.read(from, m);
    return text != null && m === name + '.xml' ? text.replace(rename, '$1' + inner) : text;
  };
  const cacheKey = source.cacheKey ? (owner, rel) => { const m = map(owner, rel); return m == null ? source.cacheKey(owner, rel) : source.cacheKey(from, m); } : source.cacheKey;
  const originalDescriptor = (owner, rel) => {
    const mapped = map(owner, rel);
    return mapped === name + '.xml' ? source.read(from, mapped) : null;
  };
  // external: the object is the syntax helper's ВнешняяОбработка (ВнешнийОтчет) too — ИспользуемоеИмяФайла.
  const external = { dir, name: name.toLowerCase(), type: kind === 'report' ? 'внешнийотчет' : 'внешняяобработка' };
  return Object.assign(Object.create(source), { read, cacheKey, external, originalDescriptor });
}

// Code outside any export (a fragment, a .bsl file of no dump) is checked as a common module of
// the configuration given (or of none): server, or client with context 'client'.
export const LOOSE_MODULE = 'ПроверкаКода';
export const LOOSE_REL = 'CommonModules/' + LOOSE_MODULE + '/Ext/Module.bsl';

export function mountLoose(source, { context = 'server' } = {}) {
  const xml = '<MetaDataObject><CommonModule><Properties><Name>' + LOOSE_MODULE + '</Name>'
    + (context === 'client' ? '<Server>false</Server><ClientManagedApplication>true</ClientManagedApplication>' : '<Server>true</Server>')
    + '</Properties></CommonModule></MetaDataObject>';
  const read = (owner, rel) => (owner === '' && rel === 'CommonModules/' + LOOSE_MODULE + '.xml' ? xml : source.read(owner, rel));
  // Listed, or its flags (the client) are not read.
  const commonModules = () => [...(source.commonModules ? source.commonModules() : []), LOOSE_MODULE];
  // loose: checked against the configuration given — its findings of names depend on it.
  return Object.assign(Object.create(source), { read, commonModules, loose: true });
}

// A fragment of statements (no Процедура / Функция of its own) runs in a procedure: { text, shift }
// — shift lines to take off the lines reported.
export function wrapFragment(code) {
  const text = String(code || '');
  if (/^[ \t]*(?:Асинх[ \t]+)?(?:Процедура|Функция|Procedure|Function)[ \t]/im.test(text)) return { text, shift: 0 };
  return { text: 'Процедура ПроверкаФрагмента()\n' + text + '\nКонецПроцедуры\n', shift: 1 };
}

// The same for a value computed at a line: statements run in a procedure opened on the line of the first
// one, so every line keeps its number.
export function wrapInPlace(code) {
  const { text, shift } = wrapFragment(code);
  if (!shift) return text;
  const lines = String(code || '').split('\n');
  const first = Math.max(0, lines.findIndex((l) => l.trim() && !/^\s*#/.test(l)));
  lines[first] = 'Процедура ФрагментКода() ' + lines[first];
  return lines.join('\n') + '\nКонецПроцедуры\n';
}

// The errors of a check result within lines [from, to] (1-based, inclusive), shifted back by shift.
export function pickLines(result, { lines, shift = 0 } = {}) {
  const [from, to] = Array.isArray(lines) && lines.length ? [+lines[0] || 1, +(lines[1] ?? lines[0]) || Infinity] : [1, Infinity];
  const keep = (e) => {
    const line = (+e.line || 1) - shift;
    return line >= from && line <= to;
  };
  const back = (e) => ({ ...e, line: Math.max(1, (+e.line || 1) - shift) });
  return { ...result, errors: (result.errors || []).filter(keep).map(back), parseErrors: (result.parseErrors || []).filter(keep).map(back) };
}

// Node: a source of an external object's module — its folder `dir` as owner '#ext', over the bound
// configuration's dump `root` (and its extensions) or over nothing. { source, rel, kind } or null when
// <dir>/<name>.xml is no external object. fsSource: config-index.mjs's.
export function nodeExternalSource(fs, path, fsSource, { modulePath, root, extensionDirs = [] }) {
  const loc = externalLocation(modulePath);
  if (!loc) return null;
  let xml = null;
  try { xml = fs.readFileSync(path.join(loc.dir, loc.name + '.xml'), 'utf8'); } catch { return null; }
  const kind = externalKind(xml);
  if (!kind) return null;
  const base = root ? fsSource(fs, path, root, extensionDirs) : { extensions: [], read: () => null, commonModules: () => [] };
  const source = Object.assign(Object.create(base), {
    read: (owner, rel) => {
      if (owner !== '#ext') return base.read(owner, rel);
      try { return fs.readFileSync(path.join(loc.dir, rel), 'utf8'); } catch { return null; }
    },
  });
  return { source: mountExternal(source, { name: loc.name, kind }), rel: externalRel(kind, loc.name, loc.tail), kind, dir: loc.dir, name: loc.name };
}

// Node: the extensions of a dump <base>/src/cf — the folders of <base>/src/cfe with a Configuration.xml
// (the ones the host lists for the base).
export function nodeExtensionDirs(fs, path, root) {
  const cfe = path.join(path.dirname(root), 'cfe');
  let list = [];
  try { list = fs.readdirSync(cfe, { withFileTypes: true }); } catch { return []; }
  return list.filter((e) => e.isDirectory() && fs.existsSync(path.join(cfe, e.name, 'Configuration.xml'))).map((e) => path.join(cfe, e.name));
}

// Node io of externalBinding: files, the .be of a folder, and the base of
// HKCU\Software\BSLEdit\Analyzer\Projects (reg.exe).
export function nodeBindingIo(fs, execFileSync) {
  return {
    exists: (p) => fs.existsSync(p),
    readText: (p) => fs.readFileSync(p, 'utf8'),
    // project-binding.h BaseFileInDir: dbsettings.be, else <folder name>.be, else any *.be.
    baseFileIn: (dir) => {
      const sep = dir.includes('\\') ? '\\' : '/';
      for (const name of ['dbsettings.be', pathName(dir) + '.be']) if (fs.existsSync(dir + sep + name)) return dir + sep + name;
      if (!fs.readdirSync) return null;
      try {
        const found = fs.readdirSync(dir, { withFileTypes: true }).find((e) => e.isFile() && /\.be$/i.test(e.name));
        return found ? dir + sep + found.name : null;
      } catch { return null; }
    },
    registryBase: (projectRoot) => {
      if (process.platform !== 'win32') return null;
      try {
        const out = execFileSync('reg', ['query', 'HKCU\\Software\\BSLEdit\\Analyzer\\Projects\\' + projectRoot.replace(/\\/g, '/'), '/v', 'Base'],
          { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
        const m = /\sBase\s+REG_SZ\s+(.+)/.exec(out);
        return m ? m[1].trim() : null;
      } catch { return null; }
    },
  };
}

const pathParent = (p) => { const i = Math.max(p.lastIndexOf('\\'), p.lastIndexOf('/')); return i > 0 ? p.slice(0, i) : ''; };
const pathName = (p) => p.slice(Math.max(p.lastIndexOf('\\'), p.lastIndexOf('/')) + 1);

// The branch checked out in the Git work tree holding `dir` (a .git folder, or the gitdir file of a
// worktree), as project-binding.h GitBranch reads it; null when HEAD is detached or there is none.
function gitBranch(dir, io, sep) {
  for (let d = dir; d; d = pathParent(d)) {
    const git = d + sep + '.git';
    if (!io.exists(git)) continue;
    let head = git + sep + 'HEAD';
    if (!io.exists(head)) {
      let link;
      try { link = io.readText(git); } catch { return null; }
      const m = /gitdir:\s*(.+?)\s*$/m.exec(link || '');
      if (!m) return null;
      head = (/^[A-Za-z]:[\\/]|^[\\/]{2}/.test(m[1]) ? m[1] : d + sep + m[1]) + sep + 'HEAD';
    }
    let text;
    try { text = io.readText(head); } catch { return null; }
    const m = /^ref: refs\/heads\/(.+?)\s*$/.exec(text || '');
    return m ? m[1] : null;
  }
  return null;
}

// A branches[] entry against a Git branch: `*` any run of characters (slashes too), `?` one.
const branchMatches = (pattern, branch) =>
  new RegExp('^' + pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 's').test(branch);

const branchEntries = (db) => (Array.isArray(db.branches) ? db.branches.filter((b) => typeof b === 'string') : []);

// How a .v8-project.json chooses its base with no name given (project-binding.h SelectsByBranch):
// databaseSelection "branch" or "manual"; without it a file that maps branches chooses by branch.
export function selectsByBranch(json) {
  const mode = String(json.databaseSelection || '').toLowerCase();
  if (mode === 'branch') return true;
  if (mode === 'manual') return false;
  return (json.databases || []).some((db) => db && typeof db === 'object' && Array.isArray(db.branches) && db.branches.length > 0);
}

// The database a .v8-project.json chooses with no name given (project-binding.h ChooseDatabase): in
// a project that chooses by branch the one whose branches[] holds the checked-out branch (an exact
// entry before a pattern), else selectedDatabase, else default; null when none or several are chosen.
export function chooseDatabase(json, branch) {
  const dbs = (json.databases || []).filter((x) => x && typeof x === 'object');
  const one = (found) => (found.length === 1 ? found[0] : found.length > 1 ? false : undefined);
  if (branch && selectsByBranch(json)) {
    for (const glob of [false, true]) {
      const r = one(dbs.filter((db) => branchEntries(db).some((e) => (/[*?]/.test(e) ? glob && branchMatches(e, branch) : !glob && e === branch))));
      if (r !== undefined) return r || null;
    }
  }
  const wanted = String(json.selectedDatabase || json.default || '').toLowerCase();
  if (!wanted) return null;
  return one(dbs.filter((db) => String(db.id || '').toLowerCase() === wanted)) || null;
}

// The project of an export directory and the base bound to it, as the hosts find them (the twin of
// packages/1c-form-viewer/native/project-binding.h Bind): the project folder is the one above the
// nearest src (a repository root ends the walk), else the directory itself; the folder of a
// .v8-project.json above it wins. Its base: HKCU\Software\BSLEdit\Analyzer\Projects\<folder>\Base
// (a folder with src/cf or with Configuration.xml), else the database .v8-project.json chooses
// (chooseDatabase: Git branch, selectedDatabase, default; baseRoot + configSrc, src\cf by default,
// inside baseRoot only), else the base of «Базы 1С» whose folder holds the export (its .be above it: a task's object in <base>\tasks).
// { projectRoot, registry, base, root, baseFile? } — base: the folder bound (as set, else baseRoot,
// else the .be's folder); root: its dump, null when not bound or not found; registry: the base is
// the registry's (.v8-project.json unread). io: { exists(path), readText(path),
// registryBase(projectRoot), baseFileIn?(dir) } of Node; without baseFileIn the .be of a folder is
// dbsettings.be or <folder name>.be.
export function projectBinding(dir, io) {
  const sep = dir.includes('\\') ? '\\' : '/';
  let projectRoot = dir;
  for (let d = dir; d; d = pathParent(d)) {
    if (pathName(d).toLowerCase() === 'src' && pathParent(d)) { projectRoot = pathParent(d); break; }
    if (io.exists(d + sep + '.git')) break;
  }
  let descriptor = null;
  for (let d = dir; d; d = pathParent(d)) if (io.exists(d + sep + '.v8-project.json')) { descriptor = d + sep + '.v8-project.json'; break; }
  if (descriptor) projectRoot = pathParent(descriptor);
  const cfOf = (b) => (io.exists(b + sep + 'src' + sep + 'cf' + sep + 'Configuration.xml') ? b + sep + 'src' + sep + 'cf'
    : io.exists(b + sep + 'Configuration.xml') ? b : null);
  const registry = io.registryBase ? io.registryBase(projectRoot) : null;
  if (registry) return { projectRoot, registry: true, base: registry, root: cfOf(registry.replace(/[\\/]+$/, '')) };
  // The nearest folder up holding a .be (project-binding.h FindBaseFile), when nothing else bound a base.
  const inBase = () => {
    const baseFileIn = io.baseFileIn || ((d) => [d + sep + 'dbsettings.be', d + sep + pathName(d) + '.be'].find((p) => io.exists(p)) || null);
    for (let d = dir, depth = 0; d && depth < 32; d = pathParent(d), depth++) {
      const baseFile = baseFileIn(d);
      if (baseFile) return { projectRoot, registry: false, base: d, root: cfOf(d), baseFile };
    }
    return { projectRoot, registry: false, base: null, root: null };
  };
  if (!descriptor) return inBase();
  let json;
  try { json = JSON.parse(io.readText(descriptor).replace(/^﻿/, '')); } catch { return { ...inBase(), error: 'не читается ' + descriptor }; }
  const db = chooseDatabase(json, gitBranch(projectRoot, io, sep));
  if (!db || !db.baseRoot) return inBase();
  // A full path as GetFullPathNameW makes it: relative to `from`, without . and .. segments.
  const abs = (from, p) => {
    const full = /^[A-Za-z]:[\\/]|^[\\/]{2}/.test(p) ? p : from + sep + p;
    const out = [];
    for (const part of full.split(/[\\/]+/)) {
      if (part === '..') { if (out.length > 1) out.pop(); } else if (part !== '.' && part !== '') out.push(part);
    }
    return (/^[\\/]{2}/.test(full) ? sep + sep : '') + out.join(sep);
  };
  const b = abs(projectRoot, db.baseRoot);
  const cf = abs(b, db.configSrc || 'src\\cf');
  // The host takes a configSrc inside baseRoot only.
  if ((cf.toLowerCase() !== b.toLowerCase() && !cf.toLowerCase().startsWith(b.toLowerCase() + sep)) || !io.exists(cf + sep + 'Configuration.xml')) return inBase();
  return { projectRoot, registry: false, base: b, root: cf };
}

// The dump of the configuration a project of an external object is bound to, as the host finds it:
// An external export below src/epf or src/erf uses the main configuration beside it.
// { projectRoot, root } — root null when not bound.
export function externalBinding(dir, io) {
  const sep = dir.includes('\\') ? '\\' : '/';
  for (let scope = dir; scope; scope = pathParent(scope)) {
    const src = pathParent(scope);
    if (!/^e[pr]f$/i.test(pathName(scope)) || pathName(src).toLowerCase() !== 'src' || !pathParent(src)) continue;
    const root = src + sep + 'cf';
    if (io.exists(root + sep + 'Configuration.xml')) return { projectRoot: pathParent(src), root };
    break;
  }
  const b = projectBinding(dir, io);
  return { projectRoot: b.projectRoot, root: b.root, ...(b.error ? { error: b.error } : {}) };
}

// The configuration an extension dumped in `root` extends, as the hosts find it before searching around
// it (context-batch.h FindBaseConfigurations): <X>/src/cf beside <X>/src/cfe/<N>, else the base bound
// to its project (projectBinding). { projectRoot, root } — root null when neither.
export function extensionBinding(root, io) {
  const sep = root.includes('\\') ? '\\' : '/';
  const dir = root.replace(/[\\/]+$/, '');
  const kindDir = pathParent(dir), src = pathParent(kindDir);
  if (pathName(kindDir).toLowerCase() === 'cfe' && pathName(src).toLowerCase() === 'src' && pathParent(src)
      && io.exists(src + sep + 'cf' + sep + 'Configuration.xml')) return { projectRoot: pathParent(src), root: src + sep + 'cf' };
  const b = projectBinding(dir, io);
  return { projectRoot: b.projectRoot, root: b.root };
}
