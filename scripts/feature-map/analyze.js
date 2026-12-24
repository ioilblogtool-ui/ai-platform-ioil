// 코드에서 화면 → API → DB 테이블 연결을 찾는다. 코드를 실행하지 않고 구문만 읽는다.
//
// - 화면: frontend/app/**/page.tsx. 화면이 실제로 쓰는 함수만 따라가 lib/api.ts·aa-client.ts의 요청을 모은다
// - API: backend/app.js의 ROUTES와 각 라우터 파일
// - 테이블: 핸들러가 닿는 .from('…') / .rpc('…'). RPC는 마이그레이션의 함수 본문에서 테이블을 찾는다
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../..');
const ts = loadTypeScript();

function loadTypeScript() {
  try {
    return require(path.join(ROOT, 'frontend/node_modules/typescript'));
  } catch {
    throw new Error('frontend/node_modules에 typescript가 없습니다. 먼저 `cd frontend && npm ci`를 실행하세요.');
  }
}

const abs = (rel) => path.join(ROOT, rel);
const rel = (file) => path.relative(ROOT, file).split(path.sep).join('/');

const API_FILE = abs('frontend/lib/api.ts');
const AA_CLIENT_FILE = abs('frontend/lib/aa/aa-client.ts');
const AA_API_FILE = abs('frontend/lib/aa/architecture-api.ts');
const AI_PACKAGE = '@anthropic-ai/sdk';
const HTTP_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete']);
const WRITE_METHODS = new Set(['insert', 'update', 'upsert', 'delete']);

// ── 모듈 읽기 ─────────────────────────────────────────────────
const modules = new Map();

function resolveModule(from, spec) {
  let base;
  if (spec.startsWith('@/')) base = path.join(ROOT, 'frontend', spec.slice(2));
  else if (spec.startsWith('.')) base = path.resolve(path.dirname(from), spec);
  else return null;
  const candidates = [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, path.join(base, 'index.ts'), path.join(base, 'index.tsx'), path.join(base, 'index.js')];
  return candidates.find((c) => /\.(tsx?|js)$/.test(c) && fs.existsSync(c)) ?? null;
}

const requireSpec = (node) =>
  node && ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'require'
  && node.arguments[0] && ts.isStringLiteralLike(node.arguments[0]) ? node.arguments[0].text : null;

const isModuleExports = (node) => ts.isPropertyAccessExpression(node) && node.expression.getText() === 'module' && node.name.text === 'exports';
const isExported = (node) => (ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Export) !== 0;

/** locals: 최상위 이름 → 노드, imports: 이름 → { file, pkg, name }, exports: 내보낸 이름 → 노드 */
function loadModule(file) {
  if (modules.has(file)) return modules.get(file);
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const mod = { file, source, locals: new Map(), imports: new Map(), exports: new Map() };
  modules.set(file, mod);
  const addImport = (local, spec, name) => mod.imports.set(local, { file: resolveModule(file, spec), pkg: spec, name });

  for (const st of source.statements) {
    if (ts.isImportDeclaration(st) && st.importClause && !st.importClause.isTypeOnly) {
      const spec = st.moduleSpecifier.text;
      const { name, namedBindings } = st.importClause;
      if (name) addImport(name.text, spec, 'default');
      if (namedBindings && ts.isNamespaceImport(namedBindings)) addImport(namedBindings.name.text, spec, '*');
      if (namedBindings && ts.isNamedImports(namedBindings)) {
        for (const el of namedBindings.elements) if (!el.isTypeOnly) addImport(el.name.text, spec, (el.propertyName ?? el.name).text);
      }
    } else if (ts.isVariableStatement(st)) {
      for (const d of st.declarationList.declarations) {
        const spec = requireSpec(d.initializer);
        if (spec && ts.isIdentifier(d.name)) addImport(d.name.text, spec, '*');
        else if (spec && ts.isObjectBindingPattern(d.name)) {
          for (const el of d.name.elements) addImport(el.name.getText(), spec, (el.propertyName ?? el.name).getText());
        } else if (ts.isObjectBindingPattern(d.name) && d.initializer && mod.imports.get(d.initializer.getText())?.name === '*') {
          // const intake = require('…'); const { must } = intake;
          const whole = mod.imports.get(d.initializer.getText());
          for (const el of d.name.elements) mod.imports.set(el.name.getText(), { ...whole, name: (el.propertyName ?? el.name).getText() });
        } else {
          for (const name of bindingNames(d.name)) {
            mod.locals.set(name, d);
            if (isExported(d)) mod.exports.set(name, d);
          }
        }
      }
    } else if ((ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st))) {
      if (st.name) mod.locals.set(st.name.text, st);
      const flags = ts.getCombinedModifierFlags(st);
      if (flags & ts.ModifierFlags.Default) mod.exports.set('default', st);
      else if (flags & ts.ModifierFlags.Export) mod.exports.set(st.name.text, st);
    } else if (ts.isExportAssignment(st)) {
      mod.exports.set('default', st.expression);
    } else if (ts.isExportDeclaration(st) && st.exportClause && ts.isNamedExports(st.exportClause) && !st.isTypeOnly) {
      for (const el of st.exportClause.elements) {
        const name = (el.propertyName ?? el.name).text;
        if (st.moduleSpecifier) mod.exports.set(el.name.text, { reexport: { file: resolveModule(file, st.moduleSpecifier.text), name } });
        else mod.exports.set(el.name.text, { local: name });
      }
    } else if (ts.isExpressionStatement(st) && ts.isBinaryExpression(st.expression)) {
      const { left, right } = st.expression;
      if (isModuleExports(left)) {
        if (ts.isObjectLiteralExpression(right)) {
          for (const p of right.properties) {
            if (ts.isShorthandPropertyAssignment(p)) mod.exports.set(p.name.text, { local: p.name.text });
            else if (ts.isPropertyAssignment(p)) mod.exports.set(p.name.getText(), p.initializer);
          }
        } else mod.exports.set('default', right);
      } else if (ts.isPropertyAccessExpression(left) && isModuleExports(left.expression)) {
        mod.exports.set(left.name.text, right);
      }
    }
  }
  return mod;
}

function bindingNames(name) {
  if (ts.isIdentifier(name)) return [name.text];
  return name.elements.flatMap((el) => (ts.isOmittedExpression(el) ? [] : bindingNames(el.name)));
}

// ── 쓰는 것만 따라가기 ────────────────────────────────────────
/** node에서 출발해 실제로 참조하는 최상위 이름을 재귀로 따라가며 effects를 모은다 */
function trace(startNodes, file, ctx) {
  const effects = { requests: new Map(), tables: new Map(), ai: false, problems: new Set() };
  const seen = new Set();

  const addTable = (table, write) => effects.tables.set(table, effects.tables.get(table) || write);

  function followExport(targetFile, name) {
    if (!targetFile || !/\.(tsx?|js)$/.test(targetFile)) return;
    if (targetFile === AA_API_FILE && ctx.aaAliases?.has(name)) return addRequest(ctx.aaAliases.get(name));
    const mod = loadModule(targetFile);
    const target = mod.exports.get(name) ?? (name === '*' ? mod.exports.get('default') : undefined);
    if (!target) {
      if (name === '*') for (const key of mod.exports.keys()) followExport(targetFile, key);
      return;
    }
    if (target.reexport) return followExport(target.reexport.file, target.reexport.name);
    if (target.local) return followName(mod, target.local);
    followNode(target, mod);
  }

  function followName(mod, name) {
    const imported = mod.imports.get(name);
    if (imported) {
      if (imported.pkg === AI_PACKAGE) effects.ai = true;
      return followExport(imported.file, imported.name);
    }
    const local = mod.locals.get(name);
    if (local) followNode(local, mod);
  }

  function addRequest(request) {
    if (request) effects.requests.set(`${request.method} ${request.path}`, request);
  }

  function followNode(node, mod) {
    const key = `${mod.file}:${node.pos}:${node.end}`;
    if (seen.has(key)) return;
    seen.add(key);
    walk(node, mod, []);
  }

  function walk(node, mod, scopes) {
    if (ts.isTypeNode(node) && !ts.isExpressionWithTypeArguments(node)) return;
    if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) return;

    if (ts.isFunctionLike(node)) scopes = [...scopes, new Set((node.parameters ?? []).flatMap((p) => bindingNames(p.name)))];
    else if (ts.isBlock(node)) scopes = [...scopes, blockNames(node)];

    if (ts.isIdentifier(node)) {
      if (!scopes.some((s) => s.has(node.text))) followName(mod, node.text);
      return;
    }
    if (ts.isCallExpression(node)) {
      inspectCall(node, mod);
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments[0] && ts.isStringLiteralLike(node.arguments[0])) {
        followExport(resolveModule(mod.file, node.arguments[0].text), 'default');
      }
    }
    if (ts.isPropertyAccessExpression(node)) {
      // 네임스페이스처럼 쓰는 모듈(R.foo, aaApi.foo)은 그 이름만 따라간다
      if (ts.isIdentifier(node.expression) && !scopes.some((s) => s.has(node.expression.text))) {
        const imported = mod.imports.get(node.expression.text);
        if (imported?.file === AA_API_FILE && imported.name === 'aaApi') {
          const request = ctx.aaMethods.get(node.name.text);
          if (request) addRequest(request);
          else effects.problems.add(`aaApi.${node.name.text}를 aa-client.ts에서 찾지 못함 (${rel(mod.file)})`);
          return;
        }
        if (imported?.name === '*' && imported.file && loadModule(imported.file).exports.has(node.name.text)) {
          return followExport(imported.file, node.name.text);
        }
      }
      return walk(node.expression, mod, scopes);
    }
    if (ts.isPropertyAssignment(node)) return walk(node.initializer, mod, scopes);
    if (ts.isJsxAttribute(node)) return node.initializer && walk(node.initializer, mod, scopes);
    if (ts.isBindingElement(node) || ts.isVariableDeclaration(node) || ts.isParameter(node)) {
      if (!ts.isIdentifier(node.name)) walk(node.name, mod, scopes);
      if (node.initializer) walk(node.initializer, mod, scopes);
      return;
    }
    ts.forEachChild(node, (child) => { walk(child, mod, scopes); });
  }

  function inspectCall(node, mod) {
    if (mod.file === API_FILE && ts.isIdentifier(node.expression) && node.expression.text === 'apiFetch') {
      addRequest(readRequest(node, new Map()));
    }
    if (!ts.isPropertyAccessExpression(node.expression)) return;
    const method = node.expression.name.text;
    const arg = node.arguments[0];
    // db.storage.from(버킷)은 테이블이 아니다
    if (method === 'from' && !/\.storage$/.test(node.expression.expression.getText())) {
      if (arg && ts.isStringLiteralLike(arg)) {
        addTable(arg.text, isWrite(node));
      } else if (!/^(Array|Buffer|Object)$/.test(node.expression.expression.getText())) {
        effects.problems.add(`테이블 이름이 문자열이 아님: ${rel(mod.file)} ${node.getText().slice(0, 60)}`);
      }
    }
    if (method === 'rpc' && arg && ts.isStringLiteralLike(arg)) {
      const fn = ctx.sqlFunctions?.get(arg.text);
      if (!fn) effects.problems.add(`DB 함수 ${arg.text}가 마이그레이션에 없음 (${rel(mod.file)})`);
      else for (const [table, write] of fn) addTable(table, write);
    }
  }

  const mod = loadModule(file);
  for (const node of startNodes) followNode(node, mod);
  return effects;
}

/** supabase.from('t').insert(…) 또는 const t = supabase.from('t'); t.insert(…) */
function isWrite(fromCall) {
  const { parent } = fromCall;
  if (ts.isPropertyAccessExpression(parent)) return WRITE_METHODS.has(parent.name.text);
  if (!ts.isVariableDeclaration(parent) || !ts.isIdentifier(parent.name)) return false;
  let found = false;
  const find = (n) => {
    if (ts.isPropertyAccessExpression(n) && n.expression.getText() === parent.name.text && WRITE_METHODS.has(n.name.text)) found = true;
    ts.forEachChild(n, find);
  };
  find(parent.parent.parent.parent); // 선언이 들어 있는 블록
  return found;
}

function blockNames(block) {
  const names = new Set();
  for (const st of block.statements) {
    if (ts.isVariableStatement(st)) for (const d of st.declarationList.declarations) bindingNames(d.name).forEach((n) => names.add(n));
    else if (ts.isFunctionDeclaration(st) && st.name) names.add(st.name.text);
  }
  return names;
}

// ── 프론트 요청 읽기 ──────────────────────────────────────────
/** 템플릿 문자열 경로 → '/api/contents/:/transition'. 슬래시 뒤 값만 경로 변수로 보고, 그 밖은 쿼리로 버린다 */
function pathText(node, helpers) {
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && helpers.has(node.expression.text)) return helpers.get(node.expression.text);
  if (!ts.isTemplateExpression(node)) return null;
  let text = node.head.text;
  for (const span of node.templateSpans) {
    const e = span.expression;
    if (ts.isCallExpression(e) && ts.isIdentifier(e.expression) && helpers.has(e.expression.text)) text += helpers.get(e.expression.text);
    else if (text.endsWith('/')) text += ':';
    text += span.literal.text;
  }
  return text;
}

function readRequest(call, helpers) {
  const text = pathText(call.arguments[0], helpers);
  if (!text) return null;
  const options = call.arguments[1];
  let method = 'GET';
  if (options && ts.isObjectLiteralExpression(options)) {
    const p = options.properties.find((prop) => ts.isPropertyAssignment(prop) && prop.name.getText() === 'method');
    if (p) method = p.initializer.text;
  } else if (options && ts.isCallExpression(options) && options.expression.getText() === 'json') method = options.arguments[0].text;
  return { method, path: normalizePath(text) };
}

const normalizePath = (p) => p.split('?')[0].replace(/:[A-Za-z_]+/g, ':').replace(/\/+$/, '');

/** createAaClient가 돌려주는 객체의 메서드 → 요청 */
function readAaMethods() {
  const methods = new Map();
  const helpers = new Map();
  const visit = (node) => {
    // const p = (id) => `/api/aa/projects/${…}`처럼 주소를 만드는 도우미
    if (ts.isVariableDeclaration(node) && node.initializer && ts.isArrowFunction(node.initializer)) {
      const text = pathText(node.initializer.body, new Map());
      if (text?.startsWith('/api/')) helpers.set(node.name.getText(), text);
    }
    if (ts.isMethodDeclaration(node)) {
      const find = (n) => {
        if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'request') methods.set(node.name.getText(), readRequest(n, helpers));
        ts.forEachChild(n, find);
      };
      find(node);
    }
    ts.forEachChild(node, visit);
  };
  visit(loadModule(AA_CLIENT_FILE).source);
  return methods;
}

/** architecture-api.ts의 `export const { listProjects: listAaProjects, … } = aaApi` */
function readAaAliases(methods) {
  const aliases = new Map();
  for (const st of loadModule(AA_API_FILE).source.statements) {
    if (!ts.isVariableStatement(st)) continue;
    for (const d of st.declarationList.declarations) {
      if (!ts.isObjectBindingPattern(d.name) || d.initializer?.getText() !== 'aaApi') continue;
      for (const el of d.name.elements) aliases.set(el.name.getText(), methods.get((el.propertyName ?? el.name).getText()));
    }
  }
  return aliases;
}

// ── 화면 ──────────────────────────────────────────────────────
function listFiles(dir, name) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    return e.isDirectory() ? listFiles(full, name) : e.name === name ? [full] : [];
  });
}

function readScreens(ctx) {
  const app = abs('frontend/app');
  return listFiles(app, 'page.tsx').map((file) => {
    const segments = path.relative(app, path.dirname(file)).split(path.sep).filter(Boolean);
    const page = trace([loadModule(file).exports.get('default')], file, ctx);
    const layoutRequests = new Map();
    const problems = new Set(page.problems);
    for (let i = 0; i <= segments.length; i += 1) {
      const layout = path.join(app, ...segments.slice(0, i), 'layout.tsx');
      if (!fs.existsSync(layout)) continue;
      const found = trace([loadModule(layout).exports.get('default')], layout, ctx);
      for (const [key, r] of found.requests) if (!page.requests.has(key)) layoutRequests.set(key, r);
      found.problems.forEach((p) => problems.add(p));
    }
    return {
      route: `/${segments.filter((s) => !/^\(.*\)$/.test(s)).join('/')}`,
      file: rel(file),
      requests: [...page.requests.values()],
      layoutRequests: [...layoutRequests.values()],
      problems: [...problems],
    };
  }).sort((a, b) => a.route.localeCompare(b.route, 'en'));
}

// ── API ───────────────────────────────────────────────────────
function readEndpoints(ctx) {
  const appMod = loadModule(abs('backend/app.js'));
  const endpoints = [];
  for (const row of appMod.locals.get('ROUTES').initializer.elements) {
    readRouter(resolveModule(appMod.file, requireSpec(row.elements[1])), row.elements[0].text, [], endpoints, ctx);
  }
  return endpoints;
}

function readRouter(file, prefix, inherited, endpoints, ctx) {
  const mod = loadModule(file);
  // inherited: { param: 이름 또는 null(항상), node, file } — 핸들러보다 먼저 도는 미들웨어
  const before = [...inherited];
  const add = (method, routePath, nodes) => {
    const full = `${prefix}${routePath}`.replace(/\/+$/, '');
    const effects = trace(nodes, file, ctx);
    for (const b of before) {
      if (b.param && !full.includes(`:${b.param}`)) continue;
      const extra = trace([b.node], b.file, ctx);
      for (const [t, w] of extra.tables) effects.tables.set(t, effects.tables.get(t) || w);
    }
    endpoints.push({
      method: method.toUpperCase(),
      path: full,
      group: prefix,
      file: rel(file),
      ai: effects.ai,
      tables: [...effects.tables].map(([name, write]) => ({ name, write })).sort((a, b) => a.name.localeCompare(b.name, 'en')),
      problems: [...effects.problems],
    });
  };
  const routerCall = (node) => ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
    && node.expression.expression.getText() === 'router' ? node.expression.name.text : null;

  for (const st of mod.source.statements) {
    if (!ts.isExpressionStatement(st) || !ts.isCallExpression(st.expression)) continue;
    const call = st.expression;
    const args = [...call.arguments];
    const name = routerCall(call);
    if (name === 'use') {
      const nested = args.map(requireSpec).find(Boolean);
      if (nested) readRouter(resolveModule(file, nested), prefix + args[0].text, before, endpoints, ctx);
      else before.push(...args.map((node) => ({ param: null, node, file })));
    } else if (name === 'param') {
      before.push({ param: args[0].text, node: args[1], file });
    } else if (HTTP_METHODS.has(name)) {
      add(name, args[0].text, args.slice(1));
    } else if (ts.isIdentifier(call.expression)) {
      // registerGenerateRoute('/plan', preparePlan)처럼 라우트를 등록하는 함수
      const fn = mod.locals.get(call.expression.text);
      if (!fn || !ts.isFunctionDeclaration(fn)) continue;
      const find = (n) => {
        const method = routerCall(n);
        if (HTTP_METHODS.has(method) && ts.isIdentifier(n.arguments[0])) {
          const index = fn.parameters.findIndex((p) => p.name.getText() === n.arguments[0].text);
          add(method, args[index].text, [...n.arguments.slice(1), ...args]);
        }
        ts.forEachChild(n, find);
      };
      find(fn);
    }
  }
}

// ── DB ────────────────────────────────────────────────────────
function readDatabase() {
  const dir = abs('supabase/migrations');
  const sql = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()
    .map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n')
    .replace(/--.*$/gm, '').replace(/"/g, '');
  const tables = new Set();
  for (const m of sql.matchAll(/\b(create|drop)\s+table\s+(?:if\s+(?:not\s+)?exists\s+)?(?:public\.)?(\w+)/gi)) {
    if (m[1].toLowerCase() === 'create') tables.add(m[2]);
    else tables.delete(m[2]);
  }

  const bodies = new Map();
  for (const m of sql.matchAll(/create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?(\w+)\s*\([\s\S]*?\$(\w*)\$([\s\S]*?)\$\2\$/gi)) bodies.set(m[1], m[3]);
  const functions = new Map();
  const read = (name, stack = []) => {
    const used = new Map();
    const body = bodies.get(name);
    for (const m of body.matchAll(/\b(from|join|insert\s+into|update|delete\s+from)\s+(?:only\s+)?(?:public\.)?(\w+)/gi)) {
      if (tables.has(m[2])) used.set(m[2], used.get(m[2]) || !/^(from|join)$/i.test(m[1]));
    }
    for (const other of bodies.keys()) {
      if (other === name || stack.includes(other) || !new RegExp(`\\b${other}\\s*\\(`).test(body)) continue;
      for (const [t, w] of read(other, [...stack, name])) used.set(t, used.get(t) || w);
    }
    return used;
  };
  for (const name of bodies.keys()) functions.set(name, read(name));
  return { tables: [...tables].sort(), functions };
}

// ── 합치기 ────────────────────────────────────────────────────
function analyze() {
  const db = readDatabase();
  const aaMethods = readAaMethods();
  const ctx = { aaMethods, aaAliases: readAaAliases(aaMethods), sqlFunctions: db.functions };
  const endpoints = readEndpoints(ctx);
  const screens = readScreens(ctx);

  const index = new Map(endpoints.map((e, i) => [`${e.method} ${normalizePath(e.path)}`, i]));
  const problems = new Set(endpoints.flatMap((e) => e.problems));
  const link = (screen, requests) => requests.flatMap((r) => {
    const i = index.get(`${r.method} ${r.path}`);
    if (i === undefined) { problems.add(`${screen.route}: ${r.method} ${r.path}에 맞는 API가 없음`); return []; }
    return [i];
  }).sort((a, b) => a - b);

  const linked = screens.map((s) => {
    s.problems.forEach((p) => problems.add(p));
    return { route: s.route, file: s.file, apis: link(s, s.requests), layoutApis: link(s, s.layoutRequests) };
  });

  const schedulerFile = abs('backend/lib/scheduler.js');
  const scheduler = trace([loadModule(schedulerFile).exports.get('startScheduler')].map((e) => loadModule(schedulerFile).locals.get(e.local)), schedulerFile, ctx);

  const known = new Set(db.tables);
  for (const e of endpoints) for (const t of e.tables) if (!known.has(t.name)) problems.add(`${e.method} ${e.path}: 테이블 ${t.name}이 마이그레이션에 없음`);

  const usedApis = new Set(linked.flatMap((s) => [...s.apis, ...s.layoutApis]));
  const usedTables = new Set([...endpoints.flatMap((e) => e.tables.map((t) => t.name)), ...scheduler.tables.keys()]);
  return {
    screens: linked,
    endpoints: endpoints.map(({ problems: _p, ...e }) => e),
    tables: db.tables,
    schedulerTables: [...scheduler.tables.keys()].sort(),
    unusedApis: endpoints.map((_, i) => i).filter((i) => !usedApis.has(i)),
    unusedTables: db.tables.filter((t) => !usedTables.has(t)),
    problems: [...problems].sort(),
  };
}

module.exports = { analyze, ROOT };
