// 서버 표 붙여넣기: 묶기 전후의 합이 같고, 읽지 못한 줄을 숨기지 않고, 만든 배치안이 서버 검사를 통과한다
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { layoutProblems } from '../../lib/aa/auto-layout.ts';
import { guessHeader, guessMapping, insertServers, parseTable, readCount, readCpu, readMemory, readServers, serverFragment } from '../../lib/aa/server-table.ts';

const require = createRequire(import.meta.url);
const registry = require('../../../backend/lib/aa/type-registry.json');
const sample = require('../../../backend/lib/aa/templates/sample-migration.js');
const { validateModel } = require('../../../backend/lib/aa/architecture-validator.js');
let seq = 0;
const newId = (prefix) => `${prefix}_t${++seq}`;
const read = (text, fill) => { const rows = parseTable(text), h = guessHeader(rows); return readServers(rows, h, guessMapping(rows[h]), fill); };
const OPTIONS = { variant: '서버 목록', names: false, ips: false };

// 가상 서버 100줄: 시스템 5 × 환경 2 × 역할 2 × 5대
const lines = [];
for (const [s, system] of ['주문', '결제', '회원', '상품', '정산'].entries()) for (const env of ['운영', '개발']) for (const role of ['WEB', 'WAS']) for (let i = 1; i <= 5; i++) {
  lines.push([system, env, role, `${role.toLowerCase()}-${s}-${env === '운영' ? 'p' : 'd'}${i}`, `192.0.2.${lines.length + 1}`, 'RHEL 9', env === '운영' ? 8 : 2, role === 'WAS' ? 32 : 16, 1].join('\t'));
}
const HUNDRED = ['시스템\t환경\t역할\t서버명\tIP\tOS\tCPU(Core)\t메모리(GB)\t대수', ...lines].join('\r\n');

describe('표 나누기', () => {
  it('줄바꿈이 든 칸과 따옴표를 읽는다', () => {
    assert.deepEqual(parseTable('a\t"줄1\n줄2"\t"그는 ""예"""\r\n24" 모니터\tb\r\n'), [['a', '줄1 줄2', '그는 "예"'], ['24" 모니터', 'b', '']]);
    assert.deepEqual(parseTable('이름,CPU\n"a,b",4'), [['이름', 'CPU'], ['a,b', '4']]);
    assert.deepEqual(parseTable(''), []);
  });
  it('제목 줄과 열을 짐작한다. 합계 열과 모르는 열은 쓰지 않는다', () => {
    const rows = parseTable('2026년 서버 현황\t\t\t\t\n시스템명\t서버 이름\tIP 주소\tDescription\t대당 vCPU\t합계 vCPU\tMemory\n');
    assert.equal(guessHeader(rows), 1);
    assert.deepEqual(guessMapping(rows[1]), ['system', 'name', 'ip', null, 'cpu', null, 'memory']);
  });
  it('단위를 읽고, 뜻이 갈리는 값은 읽지 않는다', () => {
    assert.deepEqual(['8', '8 Core', '4vCPU', '', '-', '2 x 8', '미정'].map(readCpu), [8, 8, 4, null, null, undefined, undefined]);
    assert.deepEqual([readMemory('16'), readMemory('16GB'), readMemory('16,384', '메모리(MB)'), readMemory('1TB'), readMemory('16 GiB', 'MEM(MB)'), readMemory('16/32')], [16, 16, 16, 1024, 16, undefined]);
    assert.deepEqual(['', '3대', '0', '1.5', 'x'].map(readCount), [1, 3, undefined, undefined, undefined]);
  });
});

describe('묶기', () => {
  it('서버 100대가 묶이고 대수·CPU·메모리 합이 그대로다', () => {
    const t = read(HUNDRED);
    assert.deepEqual([t.rows, t.groups.length, t.skipped.length], [100, 20, 0]);
    const f = serverFragment(t.groups, OPTIONS, newId);
    const vms = Object.values(f.components).filter((c) => c.type === 'dep.vm').map((c) => c.properties);
    const sum = (pick) => vms.reduce((n, p) => n + pick(p), 0);
    assert.deepEqual([sum((p) => p.count), sum((p) => p.count * p.cpu), sum((p) => p.count * p.memoryGb)], [100, 50 * 8 + 50 * 2, 50 * 32 + 50 * 16]);
  });
  it('읽지 못한 줄은 이유와 줄 번호를 남긴다', () => {
    const t = read('시스템\t역할\tCPU\t대수\n주문\tWEB\t2 x 8\t1\n\t\t\t\n주문\tWEB\t4\t없음\n주문\tWEB\t4\t2\n합계\t\t12\t3\n시스템\t역할\tCPU\t대수');
    assert.deepEqual(t.skipped.map((s) => [s.line, s.reason]), [[2, 'vCPU를 읽지 못함: 2 x 8'], [4, '대수를 읽지 못함: 없음'], [6, '합계 줄'], [7, '제목 줄 반복']]);
    assert.deepEqual([t.rows, t.groups[0].count], [1, 2]);
  });
  it('병합한 셀은 고른 경우에만 위 값으로 채운다', () => {
    const text = '시스템\t역할\tCPU\n주문\tWEB\t4\n\tWEB\t4';
    assert.deepEqual([read(text).groups.length, read(text).blanks], [2, 1]);
    assert.deepEqual(read(text, true).groups.map((g) => [g.system, g.count]), [['주문', 2]]);
  });
  it('사양이나 미들웨어가 다르면 묶지 않고, 대소문자만 다르면 묶는다', () => {
    const t = read('시스템\t역할\tCPU\t미들웨어\n주문\tWAS\t4\tTomcat 9\n주문\twas\t4\ttomcat 9\n주문\tWAS\t4\tTomcat 10\n주문\tWAS\t\tTomcat 9');
    assert.deepEqual(t.groups.map((g) => g.count), [2, 1, 1]);
  });
});

describe('배치안 만들기', () => {
  it('있던 설계는 그대로 두고, 저장 검사를 통과하고, 상자가 겹치지 않는다', () => {
    const model = sample.baseModel(), before = structuredClone(model);
    const f = serverFragment(read(HUNDRED).groups, OPTIONS, newId);
    const out = insertServers(model, f);
    assert.deepEqual(model, before);
    assert.equal(out.summary.servers, 100);
    assert.deepEqual(out.model.views.slice(0, -1), before.views);
    assert.deepEqual(validateModel(out.model).errors, []);
    assert.deepEqual(layoutProblems(out.model, f.view.id, registry), { overlaps: [], outside: [] });
    assert.deepEqual(Object.values(f.components).filter((c) => c.type === 'dep.environment').map((c) => [c.name, c.properties.stage]), [['운영', 'prod'], ['개발', 'dev']]);
  });
  it('시스템·환경이 없는 표도 만들고, 모르는 사양은 적지 않는다', () => {
    const f = serverFragment(read('서버명\tOS\tCPU\nap1\tRHEL 9\t\nap2\tWindows\t4').groups, OPTIONS, newId);
    const model = insertServers(sample.baseModel(), f).model;
    assert.deepEqual(validateModel(model).errors, []);
    assert.deepEqual(layoutProblems(model, f.view.id, registry), { overlaps: [], outside: [] });
    assert.deepEqual(Object.values(f.components).map((c) => [c.name, c.properties]), [['서버', { os: 'RHEL 9', count: 1 }], ['서버 2', { os: 'Windows', cpu: 4, count: 1 }]]);
  });
  it('서버 이름과 IP는 고른 경우에만 들어간다', () => {
    const groups = read(HUNDRED).groups;
    const off = JSON.stringify(serverFragment(groups, OPTIONS, newId));
    assert.ok(!off.includes('192.0.2.') && !off.includes('web-0-p1'));
    const on = JSON.stringify(serverFragment(groups, { ...OPTIONS, names: true, ips: true }, newId));
    assert.ok(on.includes('192.0.2.1,') && on.includes('서버 이름: web-0-p1, web-0-p2'));
  });
  it('이름이 겹치거나 배치안이 가득 차면 넣지 않는다', () => {
    const model = sample.baseModel(), groups = read(HUNDRED).groups;
    const dep = model.views.find((v) => v.kind === 'deployment');
    assert.match(insertServers(model, serverFragment(groups, { ...OPTIONS, variant: dep.variant }, newId)).error, /같은 이름/);
    for (let i = 0; model.views.filter((v) => v.kind === 'deployment').length < 5; i++) model.views.push({ ...dep, id: `view_dep_x${i}`, variant: `x${i}` });
    assert.match(insertServers(model, serverFragment(groups, OPTIONS, newId)).error, /최대 5개/);
  });
});
