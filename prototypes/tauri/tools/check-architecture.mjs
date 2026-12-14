// No network or native SDK. Parse production TS imports, exports, dynamic imports and state writes.
import ts from 'typescript';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const root = fileURLToPath(new URL('../src/', import.meta.url));
const layer = f => f.includes('/') ? f.split('/')[0] : f;
const feature = f => f.split('/')[1];
const pure = new Set(['domain', 'demo', 'shared']);
const filename = f => path.posix.basename(f);
const edges = {
  app: ['app', 'features', 'state', 'platform', 'ui', 'shared', 'domain', 'demo'],
  features: ['features', 'state', 'platform', 'ui', 'shared', 'domain', 'demo'],
  ui: ['ui', 'state', 'shared', 'domain'],
  state: ['state', 'platform', 'domain'],
  platform: ['platform', 'domain'],
  demo: ['demo', 'domain'],
  domain: ['domain'],
  shared: ['shared', 'domain'],
};
function analyze(files, { nativeCommands } = {}) {
  const errors = [], graph = new Map(), fail = (file, code, detail) => errors.push({ file, code, detail });
  let mappedCommands = [];
  for (const [file, source] of files) {
    const from = layer(file), edgesOut = []; graph.set(file, edgesOut);
    const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
    if (!(from in edges) && file !== 'main.ts') fail(file, 'unknown-layer', from);
    const isView = from === 'features' && (filename(file) === 'view.ts' || feature(file) === 'directory' && ['index.ts','model.ts','cards.ts','virtual-grid.ts'].includes(filename(file)));
    const dependency = (specifier, onlyTypes) => {
      if (!specifier.startsWith('.')) {
        if (!(file === 'platform/native.ts' && specifier === '@tauri-apps/api/core')) fail(file, 'external-import', specifier);
        return;
      }
      const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier));
      if (file === 'main.ts' && !['app/compose.ts','style.css'].includes(resolved)) fail(file, 'entry-import', resolved);
      if (resolved.endsWith('.css')) {
        if (file !== 'main.ts' || resolved !== 'style.css') fail(file, 'style-owner', resolved);
        return;
      }
      if (resolved === 'services.json' && file === 'shared/catalog.ts') return;
      if (!files.has(resolved)) { fail(file, 'unresolved-import', resolved); return; }
      if (!onlyTypes) edgesOut.push(resolved);
      if (file === 'main.ts') return;
      const to = layer(resolved);
      if (!edges[from]?.includes(to)) fail(file, 'layer-direction', resolved);
      if (from === 'features' && to === 'features' && feature(file) !== feature(resolved)) fail(file, 'cross-feature', resolved);
      if (from === 'app' && to === 'features' && file !== 'app/compose.ts') fail(file, 'feature-wiring', resolved);
      if (to === 'platform' && !onlyTypes && from !== 'platform' && !['app/startup.ts','app/compose.ts'].includes(file) && !(from === 'features' && filename(file) === 'effects.ts')) fail(file, 'platform-effect', resolved);
      if (to === 'state' && from === 'ui' && !onlyTypes) fail(file, 'ui-state', resolved);
    };
    const visit = n => {
      if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) {
        const spec = n.moduleSpecifier;
        if (spec && ts.isStringLiteralLike(spec)) {
          if (file !== 'app/compose.ts' && spec.text.endsWith('state/model.ts') && n.importClause?.namedBindings) {
            const b=n.importClause.namedBindings;
            if (ts.isNamespaceImport(b) && !n.importClause.isTypeOnly || b.elements?.some(e=>(e.propertyName ?? e.name).text === 'createState')) fail(file,'state-owner','state factory is private to composition');
          }
          const clause = n.importClause, bindings = clause?.namedBindings;
          const named = ts.isExportDeclaration(n) ? n.exportClause : bindings;
          const onlyTypes = n.isTypeOnly || clause?.isTypeOnly || !!(!clause?.name && named?.elements?.length && named.elements.every(e => e.isTypeOnly));
          dependency(spec.text, onlyTypes);
        }
      }
      if (ts.isImportTypeNode(n) && ts.isLiteralTypeNode(n.argument) && ts.isStringLiteralLike(n.argument.literal)) dependency(n.argument.literal.text, true);
      if (ts.isCallExpression(n) && (n.expression.kind === ts.SyntaxKind.ImportKeyword || ts.isIdentifier(n.expression) && n.expression.text === 'require')) {
        const arg = n.arguments[0];
        if (arg && ts.isStringLiteralLike(arg)) dependency(arg.text, false); else fail(file,'opaque-import', 'nonliteral import/require');
      }
      if (ts.isIdentifier(n)) {
        const k = n.text;
        if (['localStorage','sessionStorage'].includes(k) && file !== 'platform/preview.ts') fail(file,'storage-owner',k);
        if (['__TAURI_INTERNALS__','__TAURI__'].includes(k)) fail(file,'raw-native',k);
        if (['fetch','XMLHttpRequest','WebSocket','EventSource'].includes(k) && from !== 'platform') fail(file,'network-owner',k);
        if (pure.has(from) && ['window','document','navigator'].includes(k)) fail(file,'pure-domain',k);
        if (k === 'createState' && ts.isCallExpression(n.parent) && n.parent.expression === n && file !== 'app/compose.ts') fail(file,'state-owner',k);
      }
      const lhs = ts.isBinaryExpression(n) && n.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && n.operatorToken.kind <= ts.SyntaxKind.LastAssignment ? n.left :
        (ts.isPrefixUnaryExpression(n) || ts.isPostfixUnaryExpression(n)) && [ts.SyntaxKind.PlusPlusToken,ts.SyntaxKind.MinusMinusToken].includes(n.operator) ? n.operand :
        ts.isDeleteExpression(n) ? n.expression : null;
      if (isView && lhs && /^state(?:\.|\[)/.test(lhs.getText(ast))) fail(file,'view-write',lhs.getText(ast));
      if (file === 'platform/native.ts' && ts.isInterfaceDeclaration(n) && n.name.text === 'InvokeContract') mappedCommands=n.members.map(m=>m.name.getText(ast));
      ts.forEachChild(n,visit);
    };
    visit(ast);
  }
  const done = new Set(), active = new Set();
  function walk(file, chain) {
    if (active.has(file)) { fail(file,'runtime-cycle',[...chain,file].join(' -> ')); return; }
    if (done.has(file)) return;
    active.add(file); for (const next of graph.get(file) ?? []) walk(next,[...chain,file]); active.delete(file); done.add(file);
  }
  for (const file of graph.keys()) walk(file,[]);
  if (nativeCommands) {
    if (!mappedCommands.length) fail('platform/native.ts','missing-commands','InvokeContract');
    for (const command of mappedCommands) if (!nativeCommands.has(command)) fail('platform/native.ts','unregistered-command',command);
  }
  return errors;
}
function fixture(code, source, expected, others=[]) {
  const errors=analyze(new Map([[code,source],...others]));
  assert.deepEqual(errors.map(e=>e.code),expected);
}
fixture('features/grades/view.ts', "import type { Grade } from '../../domain/grade.ts';", [], [['domain/grade.ts','export type Grade = number;']]);
fixture('features/grades/view.ts', "export { view } from '../card/view.ts';", ['cross-feature'], [['features/card/view.ts','export const view = 1;']]);
fixture('features/grades/view.ts', "import { call } from '../../platform/native.ts';", ['platform-effect'], [['platform/native.ts','export function call() {}']]);
fixture('domain/grade.ts', "const get = () => import('../app/startup.ts');", ['layer-direction'], [['app/startup.ts','export const value = 1;']]);
fixture('domain/grade.ts', 'window.fetch("/");', ['pure-domain','network-owner']);
fixture('features/grades/effects.ts', 'localStorage.setItem("test", "x");', ['storage-owner']);
fixture('features/grades/view.ts', 'state.grades.status = "ready";', ['view-write']);
fixture('features/grades/effects.ts', 'createState(true);', ['state-owner']);
fixture('features/grades/effects.ts', "import { createState as duplicate } from '../../state/model.ts';", ['state-owner'], [['state/model.ts','export function createState() {}']]);
fixture('domain/a.ts', "import './b.ts';", ['runtime-cycle'], [['domain/b.ts',"import './a.ts';"]]);
assert.deepEqual(analyze(new Map([['platform/native.ts','interface InvokeContract { missing: unknown }']]),{nativeCommands:new Set(['other'])}).map(e=>e.code),['unregistered-command']);
function walk(dir) {
  return readdirSync(dir,{ withFileTypes:true }).flatMap(entry => {
    const loc=path.join(dir,entry.name);
    return entry.isDirectory() ? walk(loc) : loc.endsWith('.ts') ? [[path.relative(root,loc).split(path.sep).join('/'),readFileSync(loc,'utf8')]] : [];
  });
}
const native = readFileSync(new URL('../src-tauri/src/lib.rs',import.meta.url),'utf8');
const commands = native.match(/tauri::generate_handler!\s*\[([^\]]+)\]/)?.[1];
assert.ok(commands,'Could not locate the actual Rust command registration.');
// The Tauri plugin surface is shared by Android and iOS. Check all literal calls and the
// statically enumerable cleanup loop. Refuse a new opaque dispatch rather than silently skipping it.
function mobileCalls(rust) {
  const commands=new Set(), loops=new Set();
  for (const m of rust.matchAll(/for command in \[([^\]]+)\]/g)) for (const x of m[1].matchAll(/"(\w+)"/g)) loops.add(x[1]);
  for (const m of rust.matchAll(/\.run_mobile_plugin\w*(?:::<[^>]+>)?\(\s*(?:window\.as_ref\(\),\s*)?("[A-Za-z0-9_]+"|\w+)/g)) {
    const target=m[1];
    if (target.startsWith('"')) commands.add(target.slice(1,-1));
    else if (target==='command' && loops.size) for (const key of loops) commands.add(key);
    else throw new Error('Cannot check Rust mobile dispatch: '+target);
  }
  assert.equal([...rust.matchAll(/\.run_mobile_plugin/g)].length,[...rust.matchAll(/\.run_mobile_plugin\w*(?:::<[^>]+>)?\(\s*(?:window\.as_ref\(\),\s*)?("[A-Za-z0-9_]+"|\w+)/g)].length,'Unrecognized mobile plugin call');
  return commands;
}
function nativePorts(commandSet, kotlin, swift) {
  const android=new Set([...kotlin.matchAll(/@Command\s+fun\s+(\w+)\s*\(/g)].map(m=>m[1]));
  const ios=new Set([...swift.matchAll(/@objc\s+public\s+func\s+(\w+)\s*\(\s*_\s+invoke:\s*Invoke/g)].map(m=>m[1]));
  return [...commandSet].flatMap(k=>[...(!android.has(k)?['Android: '+k]:[]),...(!ios.has(k)?['iOS: '+k]:[])]);
}
assert.deepEqual(nativePorts(new Set(['getA']), '@Command fun getA(invoke: Invoke) {}',''),['iOS: getA']);
const nativeFile = f => readFileSync(new URL('../src-tauri/'+f,import.meta.url),'utf8');
const calls=mobileCalls(nativeFile('src/mobile_session.rs'));
assert.ok(calls.size,'Rust mobile plugin dispatch not found');
assert.deepEqual(nativePorts(calls,nativeFile('gen/android/app/src/main/java/cn/neu/portal/desktop/SessionCookiesPlugin.kt'),nativeFile('ios/Sources/SessionCookiesPlugin.swift')),[]);
const files=new Map(walk(root)), issues=analyze(files,{nativeCommands:new Set(commands.split(',').map(x=>x.trim()))});
for (const {file,code,detail} of issues) console.error(file+' ['+code+'] '+detail);
if (issues.length) process.exitCode=1;
else console.log('Architecture OK: '+files.size+' TypeScript modules; dependency graph, state/native/storage ownership and Rust registration checked; '+calls.size+' Rust→Android/iOS adapter names checked; positive and negative fixtures passed.');
