// 나만의 AI 리포트가 맞는 기간의 자료로 만들어지고, 자료나 출처가 없으면 만들지 않는다
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { supabase, USERS, resetDb, auth, http, claudeCalls, setClaudeReply } = require('../helpers/testApp');
const { kstDate } = require('../../lib/kst');
const { recentRange } = require('../../lib/reportBasis');

const user_id = USERS.A.id;
const asA = (method, path, body) => http(method, path).set(auth(USERS.A)).send(body);
const generate = (module_key, body) => asA('post', '/api/my-ai/reports/generate', { module_key, ...body });
const prompt = () => claudeCalls.at(-1).params.messages[0].content;
const usage = { input_tokens: 10, output_tokens: 5 };
const daysAgo = (n) => recentRange(kstDate(), n + 1).from;

const cited = { type: 'text', text: '가상 소식', citations: [{ type: 'web_search_result_location', url: 'https://news.test/1', title: '가상 기사' }] };
const found = { type: 'web_search_tool_result', tool_use_id: 's1', content: [{ type: 'web_search_result', url: 'https://news.test/1', title: '가상 기사', page_age: null }] };

beforeEach(() => {
  resetDb();
  setClaudeReply({ content: [{ type: 'text', text: '리포트' }], stop_reason: 'end_turn', usage });
});

test('자산: 마지막 스냅샷의 달과 그 달의 가계부로 만들고 오래된 자산을 알린다', async () => {
  supabase.seed('user_asset_snapshots', [
    { id: 's1', user_id, snapshot_date: '2025-10-30', net_worth: 90 },
    { id: 's2', user_id, snapshot_date: '2025-11-30', net_worth: 100 },
  ]);
  supabase.seed('budget_records', [
    { id: 'nov', user_id, record_type: 'income', amount: 777, recorded_at: '2025-11-30' },
    { id: 'now', user_id, record_type: 'income', amount: 999, recorded_at: kstDate() },
  ]);
  supabase.seed('user_assets', [{ id: 'old', user_id, asset_type: 'cash', name: '가상 예금', amount: 5, recorded_at: '2025-08-01' }]);
  supabase.seed('user_asset_goals', [{ id: 'g', user_id, goal_type: 'annual', name: '올해', target_year: 2025, target_amount: 130, is_achieved: true }]);

  const { status, body: { data } } = await generate('assets');
  assert.equal(status, 201);
  assert.match(data.title, /^2025년11월_/);
  assert.equal(data.basis.key, '2025-11');
  assert.equal(data.basis.provisional, false);
  assert.ok(data.basis.notes.some((n) => n.includes('이번 달 스냅샷이 없어')));
  assert.ok(data.basis.notes.some((n) => n.includes('개별 자산 1건')));
  assert.match(prompt(), /₩777/);
  assert.doesNotMatch(prompt(), /₩999/);
  assert.match(prompt(), /남은 1개월 동안 월 ₩30 필요/);
  assert.doesNotMatch(prompt(), /\[달성\]/); // 저장된 달성 표시가 틀려도 기록으로 판단한다
});

test('가계부: 끝나지 않은 달은 잠정이고, 다시 만들면 v2가 된다', async () => {
  const [year, month] = kstDate().split('-').map(Number);
  supabase.seed('budget_records', [
    { id: 'now', user_id, record_type: 'expense', amount: 1, recorded_at: kstDate() },
    { id: 'past', user_id, record_type: 'expense', amount: 1, recorded_at: '2025-03-31' },
  ]);
  const first = (await generate('budget', { year, month })).body.data;
  assert.equal(first.basis.provisional, true);
  assert.match(first.title, / \(잠정\)$/);
  assert.match((await generate('budget', { year, month })).body.data.title, / \(잠정\) v2$/);
  const past = (await generate('budget', { year: 2025, month: 3 })).body.data;
  assert.equal(past.title, '2025년 3월 가계부 월간 리포트');

  const listed = (await asA('get', '/api/my-ai/reports')).body.data.find((r) => r.id === first.id);
  assert.equal(listed.basis.provisional, true);
});

test('주간 리포트: 7일 안의 기록만 이 기간의 일로 보낸다', async () => {
  supabase.seed('user_module_records', [
    { id: 'in', user_id, module_key: 'health', recorded_at: daysAgo(6), data: { memo: '이번주' } },
    { id: 'out', user_id, module_key: 'health', recorded_at: daysAgo(7), data: { memo: '지난주' } },
    { id: 'other', user_id, module_key: 'learning', recorded_at: daysAgo(0), data: { memo: '다른모듈' } },
  ]);
  const { body: { data } } = await generate('health');
  assert.deepEqual([data.basis.from, data.basis.to], [daysAgo(6), kstDate()]);
  const [period, earlier] = prompt().split('[그 전 기록');
  assert.match(period, /이번주/);
  assert.doesNotMatch(period, /지난주/);
  assert.match(earlier, /지난주/);
  assert.doesNotMatch(prompt(), /다른모듈/);
});

test('자료가 없으면 AI를 부르지 않고 이유를 알린다', async () => {
  supabase.seed('user_module_records', [{ id: 'old', user_id, module_key: 'health', recorded_at: daysAgo(40), data: {} }]);
  for (const key of ['assets', 'budget', 'realestate', 'news', 'parenting', 'portfolio', 'health', 'career', 'learning']) {
    const { status, body } = await generate(key);
    assert.equal(status, 422, key);
    assert.match(body.error, /않았습니다|없습니다/);
  }
  assert.equal(claudeCalls.length, 0);
  assert.equal(supabase.rows('ai_reports').length, 0);
});

test('투자: 계산한 합계를 주고 오래된 가격을 알린다', async () => {
  supabase.seed('user_module_records', [
    { id: 'p', user_id, module_key: 'portfolio', recorded_at: daysAgo(60), data: { name: '가상 종목', qty: 10, avg_price: 100, cur_price: 120 } },
  ]);
  const { body: { data } } = await generate('portfolio');
  assert.match(prompt(), /총 평가금액: ₩1,200 \(수익률 20\.00%\)/);
  assert.ok(data.basis.notes.some((n) => n.includes('1개 종목')));
});

test('뉴스: 횟수를 정해 검색하고 출처를 저장한다', async () => {
  supabase.seed('user_keywords', [{ id: 'k', user_id, keyword: '가상 키워드', priority: 1 }]);
  setClaudeReply({ content: [found, cited], stop_reason: 'end_turn', usage: { ...usage, cache_read_input_tokens: 7 } });
  const { status, body: { data } } = await generate('news');
  assert.equal(status, 201);
  assert.deepEqual(claudeCalls[0].params.tools, [{ type: 'web_search_20260318', name: 'web_search', max_uses: 5, allowed_callers: ['direct'] }]);
  assert.equal(data.content, '가상 소식 [1]');
  assert.deepEqual(data.basis.sources, [{ url: 'https://news.test/1', title: '가상 기사', page_age: null }]);
  assert.equal(supabase.rows('ai_usage')[0].input_tokens, 17);
});

test('뉴스: 출처가 없거나 끝까지 만들지 못하면 저장하지 않는다', async () => {
  supabase.seed('user_keywords', [{ id: 'k', user_id, keyword: '가상 키워드', priority: 1 }]);
  assert.equal((await generate('news')).status, 422);

  const errorLog = console.error;
  console.error = () => {};
  try {
    setClaudeReply({ content: [found, cited], stop_reason: 'pause_turn', usage });
    claudeCalls.length = 0;
    assert.equal((await generate('news')).status, 500);
  } finally { console.error = errorLog; }
  assert.equal(claudeCalls.length, 4); // 이어 달라고 하되 끝없이 부르지 않는다
  assert.deepEqual(claudeCalls[1].params.messages[1], { role: 'assistant', content: [found, cited] });
  assert.equal(supabase.rows('ai_reports').length, 0);
});

test('목표: 다른 해 기록으로 이루지 않고, 목표를 올리거나 기록을 지우면 달성이 풀린다', async () => {
  const goalRow = () => supabase.rows('user_asset_goals')[0];
  const keys = () => supabase.rows('user_asset_milestones').map((m) => `${m.milestone_key} ${m.achieved_at}`);
  // 예전 규칙이 남긴 잘못된 달성
  supabase.seed('user_asset_goals', [{ id: 'g', user_id, goal_type: 'annual', name: '목표', target_year: 2026, target_amount: 100, is_achieved: true, achieved_at: '2025-12-01' }]);
  supabase.seed('user_asset_milestones', [{ id: 'm', user_id, milestone_key: 'annual_goal_g', goal_id: 'g', achieved_at: '2025-12-01' }]);
  supabase.seed('user_asset_snapshots', [
    { id: 's25', user_id, snapshot_date: '2025-12-01', net_worth: 150 },
    { id: 's26', user_id, snapshot_date: '2026-02-01', net_worth: 90 },
  ]);
  await asA('put', '/api/my-ai/snapshots/s26', { note: '수정' });
  assert.equal(goalRow().is_achieved, false);
  assert.deepEqual(keys(), []);

  await asA('put', '/api/my-ai/goals/g', { target_amount: 80 });
  assert.equal(goalRow().achieved_at, '2026-02-01');
  assert.deepEqual(keys(), ['annual_goal_g 2026-02-01']);

  await asA('delete', '/api/my-ai/snapshots/s26');
  assert.equal(goalRow().is_achieved, false);
  assert.deepEqual(keys(), []);
});

test('커리어: 고른 달로 만들고, 계산한 숫자를 함께 저장한다', async () => {
  const career = (id, recorded_at, data, owner = user_id) => ({ id, user_id: owner, module_key: 'career', record_type: '업무', recorded_at, data });
  supabase.seed('user_module_records', [career('a', '2025-11-30', { title: '십일월 일' }), career('b', '2025-12-01', { title: '십이월 일', salary: 76543210 }), career('c', '2025-10-05', { title: '남의 일' }, USERS.B.id)]);
  setClaudeReply({ content: [{ type: 'text', text: '처리 시간 45% 단축' }], stop_reason: 'end_turn', usage });

  const { status, body: { data } } = await generate('career', { year: 2025, month: 11 });
  assert.equal(status, 201);
  assert.deepEqual([data.title, data.period, data.basis.provisional], ['2025년 11월 커리어 월간 리포트', '2025-11', false]);
  assert.ok(data.basis.notes.some((n) => n.endsWith('확인해 주세요: 45')));
  assert.equal(data.metadata.facts.logs, 1);
  assert.match(prompt(), /십일월 일/);
  assert.doesNotMatch(prompt(), /십이월 일/);

  const latest = (await generate('career')).body.data;   // 고르지 않으면 마지막 기록이 있는 달
  assert.equal(latest.period, '2025-12');
  assert.doesNotMatch(JSON.stringify(latest.metadata), /76543210/);   // 기록 원본을 리포트에 복사하지 않는다
  assert.match((await generate('career')).body.data.title, / v2$/);

  const before = claudeCalls.length;
  for (const body of [{ year: 2025, month: 10 }, { year: 2999, month: 1 }, { year: 2025, month: 13 }]) assert.equal((await generate('career', body)).status, 422);
  assert.equal(claudeCalls.length, before);
});

test('커리어 기록에 적은 연봉은 AI에 보내지 않는다', async () => {
  supabase.seed('user_module_records', [{ id: 'c1', user_id, module_key: 'career', record_type: '성과', recorded_at: daysAgo(1), data: { title: '가상 성과', salary: 76543210 } }]);
  assert.equal((await generate('career')).status, 201);
  assert.match(prompt(), /가상 성과/);
  assert.doesNotMatch(prompt(), /76543210|salary/);
});
