// 호출의 용도: 어림하는 규칙, 적은 값, 용도별로 선 숨기기
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { purposeCounts, purposeReader, showsPurposes } from '../../lib/aa/relation-purpose.ts';
import { relationAttrError, relationSummary, updateRelationAttr } from '../../lib/aa/model-ops.ts';
import { toFlow } from '../../lib/aa/graph-mapper.ts';
import { inventorySheets } from '../../lib/aa/inventory.ts';

const cmp = (id, type, name = id, layer = 'logical') => [id, { id, type, layer, name, properties: {}, requirementIds: [], decisionIds: [] }];
const rel = (id, from, to, extra = {}) => [id, { id, type: 'calls', from, to, protocol: 'HTTPS', mode: 'sync', requirementIds: [], ...extra }];
const model = () => {
  const components = Object.fromEntries([cmp('web', 'client'), cmp('api', 'service', '주문 API'), cmp('db', 'database', '회원 인증 DB'), cmp('sso', 'service', '통합 인증'), cmp('cert', 'service', '인증서 발급'), cmp('author', 'service', 'Author API'), cmp('proc', 'dep.process', 'pg-main', 'deployment')]);
  const relations = Object.fromEntries([rel('r1', 'web', 'api'), rel('r2', 'api', 'db'), rel('r3', 'web', 'sso'), rel('r4', 'api', 'cert'), rel('r5', 'api', 'author'), rel('r6', 'api', 'proc'), rel('real', 'proc', 'db', { type: 'realizes' }), rel('dep', 'api', 'db', { type: 'depends_on' })]);
  return { schemaVersion: 1, flows: {}, components, relations, views: [{ id: 'view_logical', kind: 'logical', name: 'Logical',
    nodes: ['web', 'api', 'db', 'sso'].map((id, i) => ({ id: `n_${id}`, kind: 'component', componentId: id, position: { x: i * 260, y: 0 } })),
    edges: ['r1', 'r2', 'r3', 'dep'].map((id) => ({ id: `e_${id}`, relationId: id })) }] };
};

describe('용도 어림', () => {
  const m = model(), read = purposeReader(m), of = (id) => read(m.relations[id]);
  it('받는 곳의 유형과 이름으로 정한다', () => {
    assert.deepEqual(['r1', 'r2', 'r3'].map(of), ['business', 'data', 'auth']);
  });
  it('인증서·Author처럼 글자만 겹치는 이름은 인증이 아니다', () => assert.deepEqual(['r4', 'r5'].map(of), ['business', 'business']));
  it('구현체는 구현 대상의 성격을 따른다', () => assert.equal(of('r6'), 'data'));
  it('호출이 아니면 용도가 없다', () => assert.deepEqual(['real', 'dep'].map(of), [undefined, undefined]));
  it('적은 값이 먼저다', () => assert.equal(read({ ...m.relations.r2, purpose: 'auth' }), 'auth'));
});

describe('용도별로 숨기기', () => {
  it('그려진 호출만 세고, 그 용도의 선만 숨긴다', () => {
    const m = model();
    assert.deepEqual([...purposeCounts(m, 'view_logical')].sort(), [['auth', 1], ['business', 1], ['data', 1]]);
    const hidden = toFlow(m, 'view_logical', new Set(), new Map(), new Map(), null, new Set(['data'])).edges.filter((e) => e.hidden).map((e) => e.id);
    assert.deepEqual(hidden, ['e_r2']);
  });
  it('용도가 하나뿐이면 토글을 숨기되, 꺼져 있으면 다시 켤 수 있게 보인다', () => {
    const one = new Map([['data', 2]]);
    assert.equal(showsPurposes(one, new Set()), false);
    assert.equal(showsPurposes(one, new Set(['data'])), true);
    assert.equal(showsPurposes(new Map([['data', 1], ['auth', 1]]), new Set()), true);
  });
});

describe('용도 적기', () => {
  it('정해진 값만 받고, 비우면 지운다', () => {
    const m = model();
    assert.ok(relationAttrError('purpose', 'other') && relationAttrError('purpose', 'toString'));
    assert.equal(updateRelationAttr(m, 'r1', 'purpose', 'other'), m);
    const set = updateRelationAttr(m, 'r1', 'purpose', 'data');
    assert.equal(set.relations.r1.purpose, 'data');
    assert.match(relationSummary(set.relations.r1), /용도 데이터$/);
    assert.ok(!('purpose' in updateRelationAttr(set, 'r1', 'purpose', '').relations.r1));
    assert.equal(updateRelationAttr(m, 'dep', 'purpose', 'data'), m);
  });
  it('Excel 인터페이스 시트에 용도가 나온다', () => {
    const sheet = inventorySheets(model(), [], null, []).find((s) => s.name === '인터페이스');
    const at = sheet.columns.findIndex((c) => c.title === '용도');
    assert.deepEqual([...new Set(sheet.rows.map((r) => r[at]))].sort(), [null, '데이터', '업무', '인증'].sort());
  });
});
