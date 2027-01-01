// 설계에 적힌 기술 글자에서 제품·버전을 뽑아 프로젝트 전체를 한 표로 모은다. 저장하지 않는 순수 함수.
// 제품 이름·확인 항목은 tech-catalog.json. 지원 종료일은 여기에 넣지 않는다 (사람이 확인해 aa_tech_lifecycles에 둔다).
const catalog = require('./tech-catalog.json');

const clean = (s) => s.normalize('NFKC').replace(/\s+/g, ' ').trim();
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '[\\s_-]*');
// 이름 바로 뒤의 버전: "17", "v3.2.1", "1.8.0_202", "19c", "2012 R2", "release 7.9", "12 SP5"
const VERSION = String.raw`(?:[\s_:-]*(?:version|ver\.?|release|rel\.?|버전|v)?[\s_.-]*(?<version>\d+(?:\.\d+)*)[\w-]*(?<r2>\s*R2\b)?(?:\s*SP\s*(?<sp>\d+))?)?`;
const known = (alias, whole) => new RegExp(whole ? `^${escape(alias)}(?![\\p{L}])${VERSION}$` : `(?<![\\p{L}\\p{N}])${escape(alias)}(?!\\p{L})${VERSION}`, 'iu');

const PRODUCTS = new Map(catalog.products.map((p) => [p.key, p]));
// 긴 이름부터 찾는다: "Oracle Linux"가 "Oracle"로 잡히지 않게
const ALIASES = catalog.products
  .flatMap((p) => [...p.aliases.map((a) => ({ p, a, whole: false })), ...(p.whole ?? []).map((a) => ({ p, a, whole: true }))])
  .sort((x, y) => y.a.length - x.a.length)
  .map(({ p, a, whole }) => ({ product: p, whole, re: known(a, whole) }));
const SOURCES = new Set(catalog.products.flatMap((p) => p.sources ?? []));

/** 적힌 버전을 지원 종료일이 갈리는 단위로 줄인다: Spring Boot 3.2.1 → 3.2, JDK 1.8.0_202 → 8 */
function cycle(product, { version, r2, sp }) {
  if (!version) return '';
  const parts = version.split('.').map((n) => String(Number(n))), named = product.versions ?? {};
  if (product.key === 'ubuntu' && parts[1]) parts[1] = parts[1].padStart(2, '0');
  if (product.key === 'sles' && sp && parts.length === 1) parts.push(sp);
  const short = parts.slice(0, product.partsBy?.[parts[0]] ?? product.parts ?? 1).join('.');
  return String(named[parts.slice(0, 2).join('.')] ?? named[short] ?? short) .slice(0, 40) + (r2 ? ' R2' : '');
}

/** 글자 하나 → 제품·버전 목록. onlyKnown이면 목록에 있는 제품만 뽑는다 */
function parseTech(text, onlyKnown = false) {
  if (typeof text !== 'string') return [];
  // "Oracle (19c)"의 괄호는 버전이고, "Next.js (브라우저)"의 괄호는 설명이다
  const inside = [];
  const outside = clean(text)
    .replace(/\/(?=v?\d)/gi, ' ')                                                         // Apache Tomcat/9.0.65
    .replace(/(\d+)[a-z]*(?:\s*(?:release|r)\s*\d+)?\s*\(\s*(\1(?:\.\d+)+)\s*\)/gi, '$2') // 12c Release 2 (12.2.0.1)
    .replace(/(?<!\p{L})win(?:dows)?\s*(?=20\d\d(?!\d))/giu, 'Windows Server ')            // Windows 2019
    .replace(/\(\s*(v?\d[^()]*)\)/gi, ' $1').replace(/\(([^()]*)\)/g, (_, s) => { inside.push(s); return ' '; });
  const found = [];
  const read = (segment, strict) => {
    let rest = clean(segment), hit = false;
    for (const { product, whole, re } of ALIASES) {
      const m = (whole && hit) ? null : rest.match(re);
      if (!m) continue;
      hit = true;
      found.push({ key: product.key, product: product.name, version: cycle(product, m.groups) });
      rest = rest.replace(re, ' | ');
    }
    if (hit || strict || !/\p{L}/u.test(rest)) return;
    const m = rest.match(/^(.*?\p{L}.*?)(?:[\s_:-]+v?|\s*v)(\d+(?:\.\d+)*)[a-z]?$/iu);
    const name = clean(m ? m[1] : rest).slice(0, 120);
    found.push({ key: `x:${name.toLowerCase()}`, product: name, version: m ? m[2].slice(0, 40) : '' });
  };
  outside.split(/[/,;+·|\n&]|\s및\s/u).forEach((s) => { if (s.trim()) read(s, onlyKnown); });
  inside.forEach((s) => read(s, true));
  return found;
}

// 자유 속성은 이름이 기술을 뜻할 때만 읽는다. 나머지는 무엇이 적혔는지 알 수 없다
const CUSTOM_KEY = /미들웨어|데이터베이스|런타임|언어|프레임워크|운영 ?체제|솔루션|엔진|웹 ?서버|middleware|database|runtime|framework|engine|(^|[^a-z])(db|dbms|os|was|web)([^a-z]|$)/i;

/** 컴포넌트에 적힌 기술 칸 → [글자, 목록에 있는 제품만 뽑을지] */
function techTexts({ type, technology, properties: p = {}, custom = {} }) {
  const text = (v) => {
    const s = typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '';
    return /^(other|기타|none|없음|unknown|미정|tbd|n\/a|-+)$/i.test(s) ? '' : s;
  };
  let name = text(technology), engine = text(p.engine);
  // Aurora와 ElastiCache의 Redis는 원래 제품과 지원 기간이 다르다
  const managed = type === 'aws.rds' && p.aurora === true ? ['Aurora', /^(postgres|mysql)/i] : type === 'aws.elasticache' ? ['ElastiCache for', /^redis/i] : null;
  if (managed) [name, engine] = [name, engine].map((v) => (managed[1].test(v) ? `${managed[0]} ${v}` : v));
  // 엔진은 몇 가지 중에서 고르는 칸이라 제품은 기술 칸이 더 정확하다. Aurora는 둘을 합쳐야 제품이 정해진다
  if (/aurora/i.test(name) && !/postgres|mysql/i.test(name) && /postgres|mysql/i.test(engine)) {
    name = name.replace(/aurora/i, `Aurora ${/mysql/i.test(engine) ? 'MySQL' : 'PostgreSQL'}`); engine = '';
  }
  const out = [[text(p.runtime)], [text(p.os)], [text(p.product)]];
  // 버전 칸은 기술 칸의 제품에, 기술이 비었으면 엔진에 붙인다. 이미 버전까지 적혀 있으면 그대로 둔다
  const version = text(p.version), main = type === 'aws.eks' ? 'Amazon EKS' : type === 'aws.msk' ? 'Amazon MSK' : name || engine;
  out.unshift([version && main && parseTech(main).every((t) => !t.version) ? `${main} ${version}` : main], [name], [engine]);
  if (type?.startsWith('ops.')) out.push([text(p.provider), true]);
  const image = text(p.image).split('@')[0].split('/').pop();
  if (image) out.push([image, true]);
  for (const [key, value] of Object.entries(custom)) {
    const v = text(value);
    if (/^v?\d/i.test(v)) out.push([`${key.replace(/버전|version/gi, '')} ${v}`, true]);
    else if (CUSTOM_KEY.test(key)) out.push([v]);
  }
  return out.filter(([v]) => v);
}

function componentTech(component, parse = parseTech) {
  const byProduct = new Map();
  for (const [text, onlyKnown] of techTexts(component)) {
    for (const t of parse(text, onlyKnown)) {
      const key = component.type === 'aws.rds' ? catalog.rds[t.key] ?? t.key : t.key;
      const entry = byProduct.get(key) ?? { key, product: PRODUCTS.get(key)?.name ?? t.product, versions: new Map() };
      if (!entry.versions.has(t.version)) entry.versions.set(t.version, clean(text));
      byProduct.set(key, entry);
    }
  }
  // 같은 제품이 버전과 함께도 적혀 있으면 버전 없는 쪽은 뺀다. "9"와 "9.6"이면 자세한 쪽만 남긴다
  return [...byProduct.values()].flatMap(({ key, product, versions }) => [...versions]
    .filter(([v]) => ![...versions.keys()].some((o) => o !== v && (v === '' || o.startsWith(`${v}.`))))
    .map(([version, text]) => ({ key, product, version, text })));
}

/** 바로 옆 컴포넌트: 호출 관계, 구현 관계, 배치안에서 위아래로 놓인 것 */
function neighborsOf(model) {
  const out = new Map();
  const add = (id, other, how) => {
    if (id === other || !model.components[id] || !model.components[other]) return;
    const list = out.get(id) ?? new Map();
    list.set(`${how}:${other}`, { id: other, name: model.components[other].name, how });
    out.set(id, list);
  };
  for (const r of Object.values(model.relations ?? {})) {
    if (r.type === 'calls' || r.type === 'depends_on') { add(r.to, r.from, 'caller'); add(r.from, r.to, 'callee'); }
    else if (r.type === 'realizes') { add(r.from, r.to, 'realizes'); add(r.to, r.from, 'realizedBy'); }
  }
  for (const v of model.views ?? []) {
    const at = new Map((v.nodes ?? []).map((n) => [n.id, n]));
    for (const n of at.values()) {
      const parent = at.get(n.parentId);
      if (n.componentId && parent?.componentId) { add(n.componentId, parent.componentId, 'host'); add(parent.componentId, n.componentId, 'hosted'); }
    }
  }
  return (id) => [...(out.get(id)?.values() ?? [])];
}

const compare = (a, b) => a.product.localeCompare(b.product, 'ko') || a.version.localeCompare(b.version, 'en', { numeric: true });
const rowKey = (key, version) => `${key}@${version}`;

/** 프로젝트들의 모델 → 제품·버전마다 한 줄. 저장한 확인 기록을 붙이고, 쓰는 곳이 없어진 기록도 남긴다 */
function techRows(projects, lifecycles = []) {
  const rows = new Map();
  const rowOf = (key, product, version) => {
    const id = rowKey(key, version), known = PRODUCTS.get(key);
    if (!rows.has(id)) {
      rows.set(id, {
        id, key, product: known?.name ?? product, version, sources: known?.sources ?? [],
        checks: [...(catalog.checks[known?.checks] ?? []), ...catalog.checks.common], uses: [], lifecycle: null,
      });
    }
    return rows.get(id);
  };
  // 같은 글자가 여러 컴포넌트에 되풀이되므로 한 번만 읽는다
  const read = new Map();
  const parse = (text, onlyKnown = false) => {
    const id = `${onlyKnown}:${text}`;
    if (!read.has(id)) read.set(id, parseTech(text, onlyKnown));
    return read.get(id);
  };
  for (const { id: projectId, model } of projects) {
    if (!model?.components) continue;
    const neighbors = neighborsOf(model);
    for (const c of Object.values(model.components)) {
      for (const t of componentTech(c, parse)) {
        rowOf(t.key, t.product, t.version).uses.push({ projectId, componentId: c.id, name: c.name, type: c.type, layer: c.layer, text: t.text, neighbors: neighbors(c.id) });
      }
    }
  }
  for (const l of lifecycles) rowOf(l.productKey, l.productName, l.version).lifecycle = l;
  return [...rows.values()].sort(compare);
}

module.exports = { parseTech, componentTech, techRows, SOURCES, CHECK_IDS: new Set(Object.values(catalog.checks).flat().map((c) => c.id)), catalog };
