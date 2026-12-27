// 기술 현황 화면 규칙: 지원 상태, 거르기, 날짜 후보, 화면이 그리는 아이콘·이름
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { FILTERS, matchReleases, narrowRows, neighborGroups, SUPPORT, supportOf, TECH_STATUS, today } from '../../lib/aa/tech-format.ts';

const require = createRequire(import.meta.url);
const { STATUSES } = require('../../../backend/lib/aa/tech-lifecycle.js');
const DAY = '2026-12-27';
const life = (over = {}) => ({ sourceUrl: 'https://example.com', checkedAt: '2026-12-01', supportEnd: null, extendedEnd: null, status: 'check', ...over });
const support = (over, version = '1') => supportOf({ version, lifecycle: over && life(over) }, DAY);

describe('지원 상태', () => {
  it('출처나 확인한 날이 없으면 날짜가 있어도 확인 필요다', () => {
    assert.equal(support(null), 'unknown');
    assert.equal(support({ supportEnd: '2020-01-01', sourceUrl: null }), 'unknown');
    assert.equal(support({ supportEnd: '2030-01-01', checkedAt: null }), 'unknown');
    assert.equal(support({ supportEnd: '2030-01-01' }, ''), 'unversioned');
  });
  it('기본 지원과 연장 지원을 나눠 본다. 종료일 당일까지는 지원 중이다', () => {
    assert.equal(support({ supportEnd: '2026-12-26' }), 'ended');
    assert.equal(support({ supportEnd: '2026-06-30', extendedEnd: '2032-06-30' }), 'extended');
    assert.equal(support({ supportEnd: '2026-06-30', extendedEnd: '2026-12-26' }), 'ended');
    assert.equal(support({ supportEnd: DAY }), 'soon');
    assert.equal(support({ supportEnd: '2027-12-27' }), 'soon');
    assert.equal(support({ supportEnd: '2027-12-28' }), 'active');
    assert.equal(support({}), 'open');
  });
  it('이 기기의 날짜를 쓴다', () => assert.equal(today(new Date(2026, 0, 5, 0, 30)), '2026-01-05'));
  it('판단 값이 서버와 같다', () => assert.deepEqual(Object.keys(TECH_STATUS).sort(), [...STATUSES].sort()));
});

describe('거르기', () => {
  const use = (projectId, name, text) => ({ projectId, componentId: name, name, text, type: 'service', layer: 'logical', neighbors: [] });
  const rows = [
    { id: 'a', product: 'Tomcat', version: '9.0', uses: [use('P', '조회 API', 'tomcat 9'), use('Q', '정산', 'Tomcat 9')], lifecycle: life({ status: 'review' }) },
    { id: 'b', product: 'Redis', version: '', uses: [use('Q', '캐시', 'Redis')], lifecycle: null },
    { id: 'c', product: 'Old', version: '1', uses: [], lifecycle: life() },
  ];
  it('프로젝트를 고르면 그 프로젝트가 쓰는 것만, 쓰는 곳도 그 프로젝트 것만', () => {
    assert.deepEqual(narrowRows(rows, 'P', '').map((r) => [r.id, r.uses.map((u) => u.name)]), [['a', ['조회 API']]]);
    assert.deepEqual(narrowRows(rows, '', '').map((r) => r.id), ['a', 'b', 'c']);
  });
  it('제품·컴포넌트·적힌 글자로 찾는다', () => {
    assert.deepEqual(narrowRows(rows, '', ' TOMCAT ').map((r) => r.id), ['a']);
    assert.deepEqual(narrowRows(rows, '', '캐시').map((r) => r.id), ['b']);
  });
  it('묶음마다 맞는 상태만 센다', () => {
    const count = (key) => rows.filter((r) => FILTERS[key].test(supportOf(r, DAY), r)).map((r) => r.id);
    assert.deepEqual([count('all').length, count('review'), count('unversioned'), count('unknown')], [3, ['a'], ['b'], []]);
    assert.deepEqual(Object.keys(SUPPORT).filter((s) => FILTERS.ending.test(s)), ['ended', 'extended', 'soon']);
  });
});

describe('날짜 후보', () => {
  const rel = (...names) => names.map((n) => (Array.isArray(n) ? { name: n[0], label: n[1] } : { name: n, label: n }));
  const match = (list, v) => matchReleases(list, v).map((r) => r.name);
  it('같은 버전 하나, 덜 적힌 버전은 여러 개', () => {
    const boot = rel('4.0', '3.5', '3.4', '2.7');
    assert.deepEqual(match(boot, '3.5'), ['3.5']);
    assert.deepEqual(match(boot, '3'), ['3.5', '3.4']);
    assert.deepEqual(match(rel('18', '1'), '8'), []);
  });
  it('이름과 표시가 다른 제품', () => {
    assert.deepEqual(match(rel(['13.0-sp3', '2016 SP3'], ['13.0', '2016'], ['15.0', "2019 'Aris'"]), '2016'), ['13.0-sp3', '13.0']);
    assert.deepEqual(match(rel('2012-r2', '2012'), '2012 R2'), ['2012-r2']);
    assert.deepEqual(match(rel(['10.50', '2008 R2'], ['10.00', '2008']), '2008'), ['10.00']);
  });
});

it('이웃은 관계 종류별로 묶는다', () => {
  assert.deepEqual(neighborGroups([{ id: '1', name: 'DB', how: 'callee' }, { id: '2', name: 'Web', how: 'caller' }, { id: '3', name: 'MQ', how: 'callee' }]).map((g) => [g.how, g.names]), [['caller', ['Web']], ['callee', ['DB', 'MQ']]]);
});
