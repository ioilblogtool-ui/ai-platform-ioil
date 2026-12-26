// 설계 목록과 XLSX: 행 수가 모델과 같고, 적지 않은 값을 만들지 않고, 글자가 수식이 되지 않는다
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { inventorySheets, SERVER_TYPES } from '../../lib/aa/inventory.ts';
import { buildXlsx, columnName } from '../../lib/aa/xlsx.ts';

const require = createRequire(import.meta.url);
const registry = require('../../../backend/lib/aa/type-registry.json');
const sample = require('../../../backend/lib/aa/templates/sample-migration.js');
const REQ = '11111111-1111-4111-8111-111111111111';
const requirement = (id, code, over = {}) => ({ id, code, kind: 'nfr', title: `${code} 제목`, category: null, description: null, target: 'p95 300ms', metric: null, priority: 'must', status: 'active', sortOrder: 0, ...over });
const requirements = [requirement(REQ, 'NFR-001'), requirement('22222222-2222-4222-8222-222222222222', 'FR-001', { kind: 'fr' })];
const build = (m, reqs = requirements, decisions = []) => Object.fromEntries(inventorySheets(m, reqs, registry, decisions).map((s) => [s.name, s]));
const cell = (sheet, row, title) => row[sheet.columns.findIndex((c) => c.title === title)];
const rowOf = (sheet, title, value) => sheet.rows.find((r) => cell(sheet, r, title) === value);
const xmlOf = (sheets) => Buffer.from(buildXlsx(sheets)).toString('utf8');

describe('목록 다섯 장', () => {
  it('행 수가 모델과 같다', () => {
    const m = sample.model({ nfr_query_latency: REQ });
    const s = build(m);
    assert.deepEqual(Object.keys(s), ['기술 목록', '서버 사양', '인터페이스', '요구사항 추적', '결정 기록']);
    assert.equal(s['기술 목록'].rows.length, Object.keys(m.components).length);
    assert.equal(s['서버 사양'].rows.length, m.views.flatMap((v) => v.nodes).filter((n) => SERVER_TYPES.has(m.components[n.componentId]?.type)).length);
    assert.equal(s['인터페이스'].rows.length, Object.values(m.relations).filter((r) => ['calls', 'depends_on'].includes(r.type)).length);
    assert.equal(s['요구사항 추적'].rows.length, 2);
    for (const sheet of Object.values(s)) for (const row of sheet.rows) assert.equal(row.length, sheet.columns.length);
  });

  it('서버는 배치안·위치와 함께 나오고 합계는 식이다. 모르는 사양은 비운다', () => {
    const m = sample.baseModel();
    m.components.cmp_vm_1.properties = { cpu: 4, memoryGb: 16, count: 3, os: 'RHEL 9' };
    const sheet = build(m)['서버 사양'];
    const vm = rowOf(sheet, '이름', 'VM 1'), line = sheet.rows.indexOf(vm) + 2;
    assert.equal(cell(sheet, vm, '배치안'), 'Deployment · 현재 · VM');
    assert.equal(cell(sheet, vm, '올라가는 것'), '조회 API');
    assert.deepEqual(cell(sheet, vm, '합계 vCPU'), { formula: `F${line}*G${line}`, value: 12 });
    assert.deepEqual(cell(sheet, vm, '합계 메모리(GiB)'), { formula: `F${line}*H${line}`, value: 48 });
    const empty = rowOf(sheet, '이름', 'VM 2');
    assert.deepEqual([cell(sheet, empty, '대당 vCPU'), cell(sheet, empty, '합계 vCPU'), cell(sheet, empty, '대수')], [null, null, null]);
    const rds = rowOf(sheet, '이름', '공유 조회 RDS');
    assert.equal(cell(sheet, rds, '위치'), '서울 리전 / 목표 VPC / AZ c / private-data');
    assert.match(cell(sheet, rds, '비고'), /Multi-AZ/);
    assert.equal(cell(sheet, rowOf(sheet, '이름', 'query-api'), '대수'), 3);
  });

  it('인터페이스와 요구사항은 사람이 읽는 말로 나온다', () => {
    const m = sample.baseModel();
    Object.assign(m.relations.rel_client_query, { mode: 'sync', timeoutMs: 3000, retry: { max: 2, backoff: 'fixed' }, onFailure: 'fallback', credential: 'none', dataClass: 'personal', requirementIds: [REQ] });
    const s = build(m), sheet = s['인터페이스'], row = rowOf(sheet, '보내는 곳', 'Web Client');
    assert.deepEqual(['방식', 'Timeout(ms)', '재시도', '실패 시 동작', '인증', '데이터 등급', '요구사항'].map((t) => cell(sheet, row, t)), ['동기', 3000, '2회 (고정 간격)', '대체 동작', '없음', '개인', 'NFR-001']);
    const trace = s['요구사항 추적'];
    assert.equal(cell(trace, trace.rows[0], '관계'), 'Web Client → 조회 API');
    assert.deepEqual(trace.rows.map((r) => cell(trace, r, '연결')), ['있음', '없음']);
  });

  it('빈 설계도 만든다', () => {
    const s = build({ components: {}, relations: {}, views: [], flows: {} }, []);
    assert.deepEqual(Object.values(s).map((x) => x.rows.length), [0, 0, 0, 0, 0]);
    assert.ok(xmlOf(Object.values(s)).startsWith('PK'));
  });
});

describe('XLSX', () => {
  it('열 이름을 만든다', () => assert.deepEqual([0, 25, 26, 51, 52, 702].map(columnName), ['A', 'Z', 'AA', 'AZ', 'BA', 'AAA']));

  it('글자는 수식이 되지 않고, 특수문자와 긴 글을 견딘다', () => {
    const out = xmlOf([{ name: '표', columns: [{ title: '값', width: 10 }], rows: [['=1+1'], ['<a & "b">\u0001'], ['x'.repeat(40000)], ['a_x000D_b'], [7], [null], [{ formula: 'A6*2', value: 14 }], [Number.NaN]] }]);
    assert.ok(out.includes('t="inlineStr"><is><t xml:space="preserve">=1+1</t>'));
    assert.ok(out.includes('&lt;a &amp; &quot;b&quot;&gt;</t>'));
    assert.ok(!out.includes('x'.repeat(32767)) && out.includes(`${'x'.repeat(32766)}…`));
    assert.ok(out.includes('a_x005F_x000D_b'));
    assert.ok(out.includes('<f>A6*2</f><v>14</v>') && !out.includes('NaN'));
    assert.equal(out.match(/<f>/g).length, 1);
  });
});
