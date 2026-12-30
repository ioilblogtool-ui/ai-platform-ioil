// 커리어 월간 리포트의 달·숫자·보낼 글. 회사와 기록은 모두 가상이다
const test = require('node:test');
const assert = require('node:assert/strict');
const { reportMonth, monthFacts, buildReportPrompt, unsupportedNumbers } = require('../lib/careerReport');
const { isSafe } = require('../lib/careerRules');

const log = (recorded_at, data, record_type = '업무') => ({ recorded_at, record_type, data });
const study = (recorded_at, subject, study_min) => ({ recorded_at, data: { subject, study_min } });
const noGap = { total: 0, unread: 0, scope: 'good', areas: [] };
const base = (over) => ({ year: 2026, month: 1, logs: [], learning: [], goals: [], skills: [], projects: [], employments: [], gap: noGap, ...over });

test('고르지 않으면 마지막 기록이 있는 달, 앞날과 틀린 달은 거절한다', () => {
  const logs = [log('2025-11-03'), log('2025-12-31'), log('2026-02-01')];
  assert.deepEqual(reportMonth({}, logs, '2026-01-02'), { year: 2025, month: 12 });
  assert.deepEqual(reportMonth({}, [], '2026-01-02'), { year: 2026, month: 1 });
  assert.deepEqual(reportMonth({ year: 2026, month: 1 }, logs, '2026-01-01'), { year: 2026, month: 1 });
  for (const bad of [{ year: 2026, month: 2 }, { year: 2025, month: 13 }, { year: '2025', month: 1 }, { year: 2025 }, { month: 1 }]) assert.equal(reportMonth(bad, logs, '2026-01-31'), null, JSON.stringify(bad));
});

test('그달과 지난달을 해가 바뀌어도 나눠 세고, 목표의 공부 시간은 그달 말까지 모은다', () => {
  const facts = monthFacts(base({
    logs: [log('2025-12-31', { title: '지난달' }), log('2026-01-01', { outcomes: ['a'], areas: ['infra', 'ai'], project_id: 'p' }), log('2026-01-31', { areas: ['infra'], questions: ['?'], decisions: [{}, {}] }, '성과'), log('2026-02-01', {}), log('2026-01-05', null)],
    learning: [study('2025-12-01', 'CKA', 60), study('2026-01-10', 'cka', 90), study('2026-02-01', 'CKA', 600)],
    goals: [{ title: '나중', due_month: null, status: 'todo' }, { title: '시험', due_month: '2025-12', status: 'doing', subject: 'C K A', study_hours: 10 }, { title: '끝', status: 'done' }],
    skills: [{ area: 'infra', level: 2, target: 4 }], projects: [{ id: 'p', name: '정산' }],
  }));
  assert.deepEqual([facts.logs, facts.prev_logs, facts.outcomes, facts.questions, facts.decisions], [3, 1, 1, 1, 2]);
  assert.deepEqual(facts.types, [{ name: '업무', count: 2 }, { name: '성과', count: 1 }]);
  assert.deepEqual(facts.projects, [{ name: '정산', count: 1 }]);
  assert.deepEqual(facts.areas, [{ area: 'infra', count: 2, level: 2, target: 4 }, { area: 'ai', count: 1, level: null, target: null }]);
  assert.deepEqual([facts.study.minutes, facts.study.prev_minutes], [90, 60]);
  assert.deepEqual(facts.goals.map((g) => [g.title, g.overdue, g.minutes]), [['시험', true, 150], ['나중', false, null]]);
  assert.equal(facts.gap, null);
});

test('공고 비교는 필수로 요구하는데 부족한 영역만 세 개까지 넣는다', () => {
  const area = (name, must, status, have = null) => ({ area: name, must, level: 2, status, words: [{ name: `${name}어`, have }] });
  const areas = [area('infra', 3, 'short'), area('cloud', 0, 'unset'), area('data', 2, 'ok', {}), area('ai', 2, 'ok'), area('security', 1, 'short', {}), area('integration', 1, 'ok')];
  const { gap } = monthFacts(base({ gap: { scope: 'marked', total: 4, unread: 1, areas } }));
  assert.deepEqual([gap.jobs, gap.areas.map((a) => [a.area, a.missing])], [3, [['infra', ['infra어']], ['ai', ['ai어']], ['security', []]]]);
  assert.equal(monthFacts(base({ gap: { scope: 'marked', total: 2, unread: 2, areas } })).gap, null);
});

test('본래 이름·연봉·원문·비밀값을 빼고 그달 기록만 보낸다', () => {
  const input = base({
    employments: [{ company: '가상전자' }, { company: '가상전자서비스' }],
    projects: [{ id: 'p', name: '비공개 정산망', public_name: '제조사 정산' }, { id: 'q', name: '이름만 있는 일', public_name: '' }],
    goals: [{ title: '가상전자서비스에서 이름만 있는 일 끝내기', status: 'todo' }],
    logs: [
      log('2026-01-03', { title: '가상전자 배치 개선', sentence: '비공개 정산망 처리 시간 단축', detail: '원문 내용', salary: 76543210, project_id: 'p', outcomes: ['서버 10.20.30.40 교체', '30분에서 10분'] }),
      log('2026-01-04', { title: '예전 기록', detail: '정리하지 않은 글' }), log('2025-12-04', { title: '지난달 일' }),
    ],
  });
  const text = buildReportPrompt({ ...input, facts: monthFacts(input) }, isSafe);
  assert.match(text, /제목: 회사 배치 개선[\s\S]*프로젝트: 제조사 정산[\s\S]*내용: 제조사 정산 처리 시간 단축/);
  assert.match(text, /회사에서 프로젝트 끝내기/);
  assert.match(text, /내용: 정리하지 않은 글/);
  assert.doesNotMatch(text, /가상전자|비공개 정산망|이름만 있는|76543210|원문 내용|10\.20\.30\.40|지난달 일/);
});

test('자료에 없는 숫자만 알린다', () => {
  assert.deepEqual(unsupportedNumbers('10. 첫째\n응답 1,200건, 40% 단축, 3가지, 2026년', '1200건 2026-01'), ['40']);
});
