// 내부 구성 View(Drill-down) — 저장 규칙(V20)·해시·비교·내보내기. DB 불필요
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { validateModel } = require('../../lib/aa/architecture-validator');
const { modelHash } = require('../../lib/aa/model-canon');
const { diffModels, summarize } = require('../../lib/aa/graph-diff');
const { normalizeModel } = require('../../lib/aa/normalize');
const { buildReadme } = require('../../lib/aa/readme-export');
const { buildAskAi } = require('../../lib/aa/export-builder');
const { innerOwners, viewTitle } = require('../../lib/aa/detail-views');

const NFR = '11111111-1111-4111-8111-111111111111';
const c = (id, name, type = 'service', extra = {}) => ({ id, name, type, layer: 'logical', requirementIds: [], ...extra });
const node = (id, componentId, extra = {}) => ({ id, kind: 'component', componentId, position: { x: 0, y: 0 }, ...extra });
const calls = (id, from, to) => ({ id, type: 'calls', from, to, protocol: 'HTTPS', mode: 'sync', requirementIds: [] });

function plain() {
  return {
    schemaVersion: 1,
    components: { cmp_api: c('cmp_api', '주문 API'), cmp_db: c('cmp_db', '주문 DB', 'database'), cmp_left: c('cmp_left', '남은 것') },
    relations: { rel_1: calls('rel_1', 'cmp_api', 'cmp_db') },
    views: [{ id: 'view_logical', kind: 'logical', name: 'Logical', nodes: [node('nd_api', 'cmp_api'), node('nd_db', 'cmp_db')], edges: [{ id: 'ed_1', relationId: 'rel_1' }] }],
    flows: {},
  };
}
/** 주문 API 안에 접수·규칙이 있고, 밖의 주문 DB를 함께 보여 준다 */
function withDetail() {
  const m = plain();
  m.components.cmp_in = c('cmp_in', '접수', 'service', { requirementIds: [NFR] });
  m.components.cmp_rule = c('cmp_rule', '가격 규칙');
  m.relations.rel_2 = calls('rel_2', 'cmp_in', 'cmp_rule');
  m.relations.rel_3 = calls('rel_3', 'cmp_in', 'cmp_db');
  m.views.push({
    id: 'view_det_1', kind: 'logical', name: '내부 구성', ownerComponentId: 'cmp_api',
    nodes: [{ id: 'nd_g', kind: 'group', position: { x: 0, y: 0 }, width: 300, height: 200, label: '핵심' }, node('nd_in', 'cmp_in', { parentId: 'nd_g' }), node('nd_rule', 'cmp_rule'), node('nd_db2', 'cmp_db')],
    edges: [{ id: 'ed_2', relationId: 'rel_2' }, { id: 'ed_3', relationId: 'rel_3' }],
  });
  return m;
}
const v20 = (m) => validateModel(m).errors.filter((e) => e.rule === 'V20').length;

describe('V20 내부 구성 View', () => {
  it('내부 구성이 있는 모델과 없는 모델을 모두 받는다', () => {
    assert.deepEqual(validateModel(plain()).errors, []);
    assert.deepEqual(validateModel(withDetail()).errors, []);
  });

  for (const [name, change] of [
    ['주인이 없는 Logical View', (m) => { delete m.views[1].ownerComponentId; }],
    ['없는 컴포넌트가 주인', (m) => { m.views[1].ownerComponentId = 'cmp_none'; }],
    ['주인이 문자열이 아님', (m) => { m.views[1].ownerComponentId = { id: 'cmp_api' }; }],
    ['상속 속성 이름이 주인', (m) => { m.views[1].ownerComponentId = 'constructor'; }],
    ['내부 컴포넌트가 다시 주인 (두 단계)', (m) => { m.views.push({ ...m.views[1], id: 'view_det_2', ownerComponentId: 'cmp_rule', nodes: [], edges: [] }); }],
    ['최상위에 그려지지 않은 주인', (m) => { m.views[1].ownerComponentId = 'cmp_left'; }],
    ['한 컴포넌트에 내부 구성 둘', (m) => { m.views.push({ ...m.views[1], id: 'view_det_2', nodes: [], edges: [] }); }],
    ['자기 안에 자기를 그림', (m) => { m.views[1].nodes.push(node('nd_self', 'cmp_api')); }],
    ['최상위 Logical에 주인', (m) => { m.views[0].ownerComponentId = 'cmp_db'; }],
    ['배치안에 주인', (m) => { m.views.push({ id: 'view_dep_1', kind: 'deployment', name: 'D', variant: '운영', ownerComponentId: 'cmp_db', nodes: [], edges: [] }); }],
  ]) {
    it(`${name} → 거절`, () => {
      const m = withDetail();
      change(m);
      assert.ok(v20(m) >= 1);
    });
  }

  it('서로를 밖의 컴포넌트로 보여 주는 두 내부 구성은 순환이 아니다', () => {
    const m = withDetail();
    m.views.push({ id: 'view_det_2', kind: 'logical', name: '내부 구성', ownerComponentId: 'cmp_db', nodes: [node('nd_x', 'cmp_api')], edges: [] });
    assert.deepEqual(validateModel(m).errors, []);
  });
});

describe('내부 구성: 이름·해시·비교', () => {
  it('주인에서 이름을 만들고, Logical에도 있는 컴포넌트는 내부로 보지 않는다', () => {
    const m = withDetail();
    assert.equal(viewTitle(m, m.views[1]), '주문 API 내부 구성');
    assert.deepEqual([...innerOwners(m)], [['cmp_in', 'cmp_api'], ['cmp_rule', 'cmp_api']]);
    assert.equal(innerOwners(plain()).size, 0);
  });

  it('주인이 바뀌면 해시와 요약, 변경 목록에 나온다', () => {
    const a = withDetail(), b = withDetail();
    b.views[1].ownerComponentId = 'cmp_db';
    b.views[1].nodes = b.views[1].nodes.filter((n) => n.id !== 'nd_db2');
    a.views[1].nodes = a.views[1].nodes.filter((n) => n.id !== 'nd_db2');
    assert.notEqual(modelHash(a), modelHash(b));
    const side = (model) => ({ model, snapshot: {} });
    assert.equal(summarize(side(a), side(b)).viewChanges, 1);
    assert.deepEqual(diffModels(side(a), side(b)).changes, [{ kind: 'view.renamed', viewId: 'view_det_1', viewKind: 'logical', before: '주문 API 내부 구성', after: '주문 DB 내부 구성' }]);
    const added = diffModels(side(plain()), side(withDetail())).changes.find((x) => x.kind === 'view.added');
    assert.equal(added.variant, '주문 API 내부 구성');
  });
});

describe('내부 구성: 내보내기', () => {
  const requirements = [{ id: NFR, code: 'NFR-001', kind: 'nfr', title: '접수 응답', status: 'active' }];
  const readme = (model) => buildReadme({ project: { name: 'P' }, model, revision: 1, requirements }).body;
  const ask = (model, scope, extra = {}) => buildAskAi({ project: { name: 'P' }, model, revision: 1, requirements, format: 'ai-md', scope, bundleId: 'b', readAt: 't', ...extra });

  it('README의 요약은 최상위만 세고, 내부는 따로 쓴다', () => {
    const body = readme(withDetail());
    assert.match(body, /- 컴포넌트 3개 · 관계 1개 · 그룹 0개\n- 내부 구성: 주문 API\(2개\)/);
    const [top, inner] = body.split('## 내부 구성');
    assert.ok(!top.includes('접수 |') && !top.includes('["접수"]'));
    assert.match(inner, /### 주문 API 내부 구성/);
    assert.match(inner, /\| 접수 \| Service \|.*핵심.*NFR-001/);
    assert.match(inner, /\| 접수 \| 주문 DB \|/);
    assert.match(inner, /subgraph g1 \["핵심"\]/);
    assert.match(inner, /주문 DB/);
    assert.ok(!/cmp_|nd_|view_det/.test(body));
  });

  it('내부 구성이 없으면 정규화 결과에 새 항목이 없다', () => {
    const n = normalizeModel(plain());
    assert.ok(!('details' in n) && n.components.every((x) => !('ownerRef' in x)));
    assert.ok(!readme(plain()).includes('내부 구성'));
  });

  it('AI 검토 자료: 전체 범위는 어디 안에 있는지 밝히고 그림을 나눈다', () => {
    const { content, omitted } = ask(withDetail(), { type: 'project' });
    assert.match(content, /접수 \(C1 주문 API 내부\)/);
    assert.match(content, /# 구성도 · 주문 API 내부 구성/);
    assert.equal(omitted.components, 0);
    assert.ok(!/cmp_|nd_|view_det/.test(content));
  });

  it('AI 검토 자료: 내부 구성 하나만 고를 수 있다', () => {
    const r = ask(withDetail(), { type: 'view', viewId: 'view_det_1' });
    assert.equal(r.scopeLabel, '주문 API 내부 구성');
    assert.deepEqual(r.counts, { components: 3, relations: 2 });
    assert.match(r.content, /subgraph g1 \["G1 핵심"\]/);
    assert.equal(r.content.match(/# 구성도/g).length, 1);
    assert.equal(ask(withDetail(), { type: 'view', viewId: 'view_logical' }).counts.components, 2);
    assert.equal(ask(withDetail(), { type: 'view', viewId: 'view_none' }).error, 'scope_view');
    const json = JSON.parse(ask(withDetail(), { type: 'view', viewId: 'view_det_1' }, { format: 'ai-json' }).content);
    assert.equal(json.components.find((x) => x.name === '접수').inside, '주문 API');
  });

  it('노트 대상 View는 고른 범위일 때만 범위 안이다', () => {
    const notes = [{ kind: 'note', title: 't', body_md: 'b', target_type: 'view', target_ref: 'view_det_1' }];
    assert.match(ask(withDetail(), { type: 'view', viewId: 'view_det_1' }, { notes }).content, /대상: 주문 API 내부 구성\n/);
    assert.match(ask(withDetail(), { type: 'view', viewId: 'view_logical' }, { notes }).content, /대상: 주문 API 내부 구성 \(범위 밖\)/);
  });
});
