// 통합 입력: AI 응답 거르기와 지시문 (lib/quickEntry.js)
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { MODULES, MAX_ENTRIES, EXPENSE_CATEGORIES, INCOME_CATEGORIES, schemaFor, buildSystem, cleanEntries, mergeNames } = require('../lib/quickEntry');

const context = {
  modules: MODULES, today: '2026-12-28', subjects: ['CKA'], children: ['가상이름'],
  categories: { expense: EXPENSE_CATEGORIES, income: INCOME_CATEGORIES },
};
const clean = (raw, input = '', over) => cleanEntries(raw, input, { ...context, ...over });

test('글에 나온 순서로 늘어놓고 정해진 칸만 남긴다', () => {
  const input = '점심 12,000원, CKA 공부 40분';
  const { entries } = clean({
    learning: [{ source: 'CKA 공부 40분', date: '2026-12-28', subject: 'CKA', study_min: 40, progress: '', memo: '', user_id: '남의 것' }],
    budget: [{ source: '점심  12,000원', date: '2026-12-27', type: 'expense', category: '식비', amount: 12000, memo: '점심', id: 'x' }],
  }, input);
  assert.deepEqual(entries, [
    { module: 'budget', date: '2026-12-27', source: '점심  12,000원', type: 'expense', category: '식비', amount: 12000, memo: '점심' },
    { module: 'learning', date: '2026-12-28', source: 'CKA 공부 40분', subject: 'CKA', study_min: 40, progress: '', memo: '' },
  ]);
});

test('범위를 벗어난 숫자·없는 날짜·목록에 없는 값은 비우거나 기본값으로 바꾼다', () => {
  const { entries } = clean({
    budget: [{ source: '글에 없는 문장', date: '2026-02-30', type: 'gift', category: '없는 분류', amount: -5 }],
    health: [{ date: null, weight: 9999, sleep: 25, exercise_type: '격투기', exercise_min: '30' }, null],
    career: [{ type: '없음', title: 3 }],
  }, '글');
  assert.deepEqual(entries[0], { module: 'budget', date: '2026-12-28', source: '', type: 'expense', category: '기타', amount: 0, memo: '' });
  assert.deepEqual(entries[1], { module: 'health', date: '2026-12-28', source: '', weight: 0, sleep: 0, exercise_type: '', exercise_min: 0, memo: '' });
  assert.equal(entries.length, 4);
  assert.deepEqual([entries[3].type, entries[3].title], ['기타', '']);
});

test('아이 이름: 한 명이면 채우고, 여럿이면 비워 두며, 이름 뒤의 "이"를 뗀다', () => {
  const name = (child_name, children) => clean({ parenting: [{ child_name, type: 'daily', title: 't' }] }, '', { children }).entries[0].child_name;
  assert.equal(name('', ['민준']), '민준');
  assert.equal(name('', ['민준', '서연']), '');
  assert.equal(name('', []), '');
  assert.equal(name('민준이', ['민준', '서연']), '민준');
  assert.equal(name('하준', ['민준']), '하준');
});

test('꺼 둔 모듈의 결과는 버리고, 많으면 자르고 몇 건을 뺐는지 알린다', () => {
  const many = Array.from({ length: MAX_ENTRIES + 3 }, () => ({ subject: 'CKA', study_min: 1 }));
  const out = clean({ learning: many, budget: [{ amount: 1 }], skipped: [{ text: '내일 뭐 하지', reason: '질문' }, { text: '' }] }, '', { modules: ['learning'] });
  assert.equal(out.entries.length, MAX_ENTRIES);
  assert.equal(out.more, 3);
  assert.deepEqual(out.skipped, [{ text: '내일 뭐 하지', reason: '질문' }]);
  assert.deepEqual(clean(null), { entries: [], skipped: [], more: 0 });
});

test('응답 모양과 지시문은 켜 둔 모듈만 담고, 날짜를 요일과 함께 적는다', () => {
  assert.deepEqual(Object.keys(schemaFor(['health']).properties), ['health', 'skipped']);
  const all = buildSystem(context);
  assert.match(all, /오늘 2026-12-28 \(월\)\n어제 2026-12-27 \(일\)/);
  assert.doesNotMatch(all, /가상이름/); // 아이 이름은 보내지 않는다
  const some = buildSystem({ ...context, modules: ['health'] });
  assert.doesNotMatch(some, /category 목록|쓰던 과목|- budget:/);
  assert.match(some, /돈, 공부, 커리어, 육아/);
});

test('쓰던 이름을 앞에 두고 중복과 빈 값을 뺀다', () => {
  assert.deepEqual(mergeNames(['보험료', null, ' 식비 ', '보험료'], ['식비', '기타']), ['보험료', '식비', '기타']);
});
