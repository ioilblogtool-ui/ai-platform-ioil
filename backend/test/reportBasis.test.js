const { test } = require('node:test');
const assert = require('node:assert/strict');
const { recentRange, isProvisional, isStale, reportTitle, portfolioSummary } = require('../lib/reportBasis');
const { goalAchievedAt } = require('../lib/assetGoals');
const { readCited } = require('../lib/claudeModels');

test('최근 N일은 오늘을 포함하고 달과 해를 넘는다', () => {
  assert.deepEqual(recentRange('2027-01-03', 7), { from: '2026-12-28', to: '2027-01-03' });
});

test('말일이 지나야 확정이다', () => {
  assert.equal(isProvisional('2026-12-31', '2026-12-31'), true);
  assert.equal(isProvisional('2026-12-31', '2027-01-01'), false);
});

test('기준일보다 31일 넘게 오래된 값만 오래된 값이다', () => {
  assert.equal(isStale('2026-11-30', '2026-12-31'), false);
  assert.equal(isStale('2026-11-29', '2026-12-31'), true);
  assert.equal(isStale(null, '2026-12-31'), false);
});

test('제목에 잠정과 몇 번째인지 붙인다', () => {
  assert.equal(reportTitle('리포트', { provisional: false, version: 1 }), '리포트');
  assert.equal(reportTitle('리포트', { provisional: true, version: 3 }), '리포트 (잠정) v3');
});

test('투자 합계: 숫자가 아닌 값은 0으로 센다', () => {
  const { cost, value } = portfolioSummary([
    { data: { name: '가', qty: 2, avg_price: 10, cur_price: 15 } },
    { data: { name: '나', qty: 1, avg_price: '10', cur_price: 'x' } },
  ]);
  assert.deepEqual([cost, value], [30, 30]);
});

test('연간 목표는 그 해 기록으로만 이룬다', () => {
  const snapshots = [
    { snapshot_date: '2026-03-01', net_worth: '120' },
    { snapshot_date: '2025-12-01', net_worth: 150 },
    { snapshot_date: '2026-02-01', net_worth: 100 },
  ];
  const annual = { goal_type: 'annual', target_year: 2026 };
  assert.equal(goalAchievedAt({ ...annual, target_amount: 100 }, snapshots), '2026-02-01');
  assert.equal(goalAchievedAt({ ...annual, target_amount: 130 }, snapshots), null);
  assert.equal(goalAchievedAt({ goal_type: 'long_term', target_year: 2030, target_amount: 130 }, snapshots), '2025-12-01');
});

test('검색 답변: 마지막 검색 뒤의 글만 쓰고 출처마다 번호를 단다', () => {
  const cite = (url) => ({ type: 'web_search_result_location', url, title: `제목 ${url}` });
  const { text, sources } = readCited({ stop_reason: 'end_turn', content: [
    { type: 'text', text: '검색해 보겠습니다.' },
    { type: 'web_search_tool_result', content: [{ url: 'https://a.test', page_age: '2026-12-26' }] },
    { type: 'web_search_tool_result', content: { error_code: 'max_uses_exceeded' } },
    { type: 'text', text: '첫 소식.\n', citations: [cite('https://a.test'), cite('https://b.test'), cite('https://a.test')] },
    { type: 'text', text: '둘째 소식.', citations: [cite('https://b.test'), cite('javascript:alert(1)')] },
  ] });
  assert.equal(text, '첫 소식. [1][2]\n둘째 소식. [2]');
  assert.deepEqual(sources, [
    { url: 'https://a.test', title: '제목 https://a.test', page_age: '2026-12-26' },
    { url: 'https://b.test', title: '제목 https://b.test', page_age: null },
  ]);
});
