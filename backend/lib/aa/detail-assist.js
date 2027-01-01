// AI 내부 구성 제안: 보낼 내용 만들기와 응답 검사 (DB·Claude를 부르지 않는 순수 로직).
// 고른 컴포넌트와 이웃, 연결된 요구사항만 보낸다. 자유 속성(custom)과 노트는 서버 이름·주소가 들어 있을 수 있어 보내지 않는다.
const { detailViews, innerOwners, ROOT_VIEW } = require('./detail-views');
const REGISTRY = require('./type-registry.json');

const LIMITS = { ask: 500, neighbors: 30, inside: 60, requirements: 30, text: 2000, components: 15, relations: 40, notes: 8 };
// 화면과 외부 시스템은 컴포넌트의 안쪽이 될 수 없다. 이웃으로만 나온다
const TYPES = Object.entries(REGISTRY.types).filter(([type, d]) => d.layer === 'logical' && d.nodeKind === 'component' && type !== 'client' && type !== 'external').map(([type]) => type);
const PROTOCOLS = ['HTTP', 'HTTPS', 'gRPC', 'TCP', 'AMQP', 'Kafka', 'JDBC', 'RESP', 'SFTP', '파일', '전문', 'Other'];

const clip = (value, max = LIMITS.text) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const nameKey = (name) => name.trim().replace(/\s+/g, ' ').toLowerCase();
/** 빈 값은 보내지 않는다 */
const filled = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '' && !(Array.isArray(v) && !v.length)));

/**
 * → { context, refs: Map(키 → 컴포넌트 ID), requirementIds: Map(코드 → ID), omitted } 또는 null(내부 구성을 둘 수 없는 컴포넌트).
 * context만 Claude에 보낸다. 모델의 ID는 보내지 않고 N1·E1 같은 짧은 키로 바꾼다.
 */
function buildContext(model, ownerId, requirements, ask = '') {
  const owner = Object.hasOwn(model.components ?? {}, ownerId) ? model.components[ownerId] : null;
  const inRoot = (id) => model.views.find((v) => v.id === ROOT_VIEW)?.nodes.some((n) => n.componentId === id);
  if (!owner || owner.layer !== 'logical' || owner.type === 'external' || !inRoot(ownerId)) return null;

  const inner = innerOwners(model);
  const calls = Object.values(model.relations).filter((r) => r.type === 'calls');
  const brief = (c) => filled({ name: c.name, type: c.type, technology: clip(c.technology, 200) });
  const refs = new Map(), keyOf = new Map();
  const refer = (prefix, ids) => ids.map((id, i) => { const key = `${prefix}${i + 1}`; refs.set(key, id); keyOf.set(id, key); return { key, ...brief(model.components[id]) }; });

  const view = detailViews(model).find((v) => v.ownerComponentId === ownerId);
  const drawn = [...new Set((view?.nodes ?? []).flatMap((n) => n.componentId ?? []))].filter((id) => model.components[id]);
  const insideAll = drawn.filter((id) => inner.get(id) === ownerId);
  // 이웃: 주인과 이어진 것, 이미 내부 구성에 그려 둔 바깥 컴포넌트. 다른 컴포넌트의 안쪽 것은 뺀다
  const around = calls.filter((r) => r.from === ownerId || r.to === ownerId);
  const neighborsAll = [...new Set([...around.map((r) => (r.from === ownerId ? r.to : r.from)), ...drawn])]
    .filter((id) => id !== ownerId && !inner.has(id) && model.components[id]?.layer === 'logical');
  const inside = refer('E', insideAll.slice(0, LIMITS.inside));
  const neighbors = refer('N', neighborsAll.slice(0, LIMITS.neighbors)).map((n) => ({
    ...n,
    links: around.filter((r) => r.from === refs.get(n.key) || r.to === refs.get(n.key))
      .map((r) => filled({ direction: r.from === ownerId ? 'target_calls_this' : 'this_calls_target', label: clip(r.label, 200), protocol: r.protocol, mode: r.mode })),
  }));
  const insideRelations = calls.filter((r) => keyOf.has(r.from) && keyOf.has(r.to) && (inner.has(r.from) || inner.has(r.to)))
    .map((r) => filled({ from: keyOf.get(r.from), to: keyOf.get(r.to), label: clip(r.label, 200) }));

  const linked = new Set([...(owner.requirementIds ?? []), ...insideAll.flatMap((id) => model.components[id].requirementIds ?? []), ...around.flatMap((r) => r.requirementIds ?? [])]);
  const needed = requirements.filter((r) => linked.has(r.id));
  const sent = needed.slice(0, LIMITS.requirements);
  const defs = new Map((REGISTRY.types[owner.type]?.properties ?? []).map((d) => [d.key, d.label]));
  const properties = Object.fromEntries(Object.entries(owner.properties ?? {}).filter(([k, v]) => defs.has(k) && v !== '' && v !== null).map(([k, v]) => [defs.get(k), v]));

  return {
    context: filled({
      target: filled({ ...brief(owner), description: clip(owner.description), ...(Object.keys(properties).length ? { properties } : {}) }),
      neighbors, inside, insideRelations,
      requirements: sent.map((r) => filled({ code: r.code, title: r.title, description: clip(r.description), target: clip(r.target, 200), priority: r.priority })),
      ask: clip(ask, LIMITS.ask),
    }),
    refs, requirementIds: new Map(sent.map((r) => [r.code, r.id])),
    omitted: { neighbors: neighborsAll.length - neighbors.length, inside: insideAll.length - inside.length, requirements: needed.length - sent.length },
  };
}

/**
 * AI 응답에서 쓸 수 있는 것만 남긴다. 컴포넌트·관계 추가만 있고, 수정과 삭제는 받을 칸이 없다.
 * 관계의 from·to는 새 컴포넌트면 C1 같은 키, 있던 것이면 컴포넌트 ID다. 버린 것은 이유를 dropped에 남긴다.
 */
function cleanSuggestion(raw, { context, refs, requirementIds }) {
  const list = (v) => (Array.isArray(v) ? v : []);
  const lines = (v) => list(v).map((s) => clip(s, 500)).filter(Boolean).slice(0, LIMITS.notes);
  const dropped = [];
  const taken = new Map((context.inside ?? []).map((c) => [nameKey(c.name), c.key]));
  const keys = new Map([...refs].map(([key, id]) => [key, id]));   // AI가 쓴 키 → 화면에 줄 값
  const components = [];
  for (const c of list(raw?.components)) {
    const name = clip(c?.name, 120);
    if (!name || !TYPES.includes(c.type)) { dropped.push(`${name || '이름 없는 컴포넌트'}: 쓸 수 없는 타입입니다.`); continue; }
    const same = taken.get(nameKey(name));
    // 이미 있는 것을 또 제안하면 있는 것에 잇는다
    if (same) { if (!keys.has(c.key)) keys.set(c.key, refs.get(same) ?? same); dropped.push(`${name}: 같은 이름이 이미 있습니다.`); continue; }
    if (nameKey(name) === nameKey(context.target.name)) { dropped.push(`${name}: 고른 컴포넌트 자신입니다.`); continue; }
    if (components.length >= LIMITS.components) { dropped.push(`${name}: 한 번에 ${LIMITS.components}개까지만 받습니다.`); continue; }
    const key = `C${components.length + 1}`;
    if (typeof c.key === 'string' && !keys.has(c.key)) keys.set(c.key, key);
    taken.set(nameKey(name), key);
    components.push({
      key, type: c.type, name, technology: clip(c.technology, 200), description: clip(c.description, 1000), reason: clip(c.reason, 500),
      requirementIds: [...new Set(list(c.requirementCodes).flatMap((code) => requirementIds.get(code) ?? []))],
    });
  }
  const made = new Set(components.map((c) => c.key)), seen = new Set(), relations = [];
  for (const r of list(raw?.relations)) {
    const from = keys.get(r?.from), to = keys.get(r?.to), label = clip(r?.label, 200);
    if (!from || !to || from === to) { dropped.push(`관계 ${label || '(이름 없음)'}: 양 끝을 찾을 수 없습니다.`); continue; }
    // 있던 것끼리의 관계는 고른 컴포넌트의 안쪽이 아니다
    if (!made.has(from) && !made.has(to)) { dropped.push(`관계 ${label || '(이름 없음)'}: 새 컴포넌트와 이어지지 않습니다.`); continue; }
    const id = `${from}>${to}>${label}`;
    if (seen.has(id) || relations.length >= LIMITS.relations) continue;
    seen.add(id);
    relations.push({ from, to, label, protocol: PROTOCOLS.includes(r.protocol) ? r.protocol : '', mode: r.mode === 'async' ? 'async' : 'sync' });
  }
  // 글에 남은 키(N3, C1)는 읽는 사람이 모르므로 이름으로 바꾼다
  const names = new Map([...(context.neighbors ?? []), ...(context.inside ?? [])].map((c) => [c.key, c.name]));
  for (const c of list(raw?.components)) if (typeof c?.key === 'string' && !names.has(c.key) && clip(c.name, 120)) names.set(c.key, clip(c.name, 120));
  const plain = (text) => text.replace(/(?<![A-Za-z0-9])[CNE]\d{1,2}(?![A-Za-z0-9])/g, (key) => names.get(key) ?? key);
  for (const c of components) { c.description = plain(c.description); c.reason = plain(c.reason); }
  return {
    summary: plain(clip(raw?.summary, 1000)), components, relations,
    assumptions: lines(raw?.assumptions).map(plain), cautions: lines(raw?.cautions).map(plain), dropped,
  };
}

module.exports = { LIMITS, TYPES, PROTOCOLS, buildContext, cleanSuggestion };
