// 나만의 AI 홈의 확인할 일 목록 (lib/my-ai/home.ts)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasWidget, shortWon, todoRows, widgetView } from '../../lib/my-ai/home.ts';

const g = (kind, items, total = items.length) => ({ kind, total, items });

test('급한 순서로 늘어놓고, 빠진 기록은 오래된 것부터 보인다', () => {
  const rows = todoRows([
    g('record_gap', [{ module: 'health', last: '2026-12-20', days: 8 }]),
    g('record_gap', [{ module: 'career', last: '2026-11-20', days: 38 }]),
    g('snapshot_due', [{ month: '2026-12', last: '2026-11-30', closing: true }]),
    g('recruit_deadline', [{ id: 'a', title: '예시회사: 개발자', deadline: '2026-12-30', daysLeft: 2 }], 3),
    g('budget_over', [{ category: '식비', over: 120000, count: 2 }]),
  ]);
  assert.deepEqual(rows.map((r) => [r.label, r.title, r.when, r.href]), [
    ['마감 2일 전', '예시회사: 개발자', '12월 30일', '/my-ai/recruit?f=interest&sort=due'],
    ['', '외 2건', '', '/my-ai/recruit?f=interest&sort=due'],
    ['예산 초과', '이번 달 식비 12만 원 초과 (다른 카테고리 1개도 초과)', '', '/my-ai/budget'],
    ['자산 정산', '12월 자산 스냅샷을 넣을 때입니다', '마지막 11월 30일', '/my-ai/assets'],
    ['빠진 기록', '커리어 기록이 38일째 없습니다', '마지막 11월 20일', '/my-ai/career?tab=records'],
    ['빠진 기록', '건강 기록이 8일째 없습니다', '마지막 12월 20일', '/my-ai/health'],
  ]);
  assert.equal(new Set(rows.map((r) => r.key)).size, rows.length);
});

test('관심 단지와 지난달 스냅샷 문구, 빈 목록', () => {
  const [snapshot, apt] = todoRows([g('apt_new', [{ title: '가상단지', more: 1, count: 3 }]), g('snapshot_due', [{ month: '2026-11', last: '2026-10-31', closing: false }])]);
  assert.equal(apt.title, '가상단지 외 1곳에서 3건');
  assert.equal(snapshot.title, '11월 자산 스냅샷이 없습니다');
  assert.deepEqual(todoRows([]), []);
});

test('금액을 짧게 적는다', () => {
  assert.deepEqual([123456789, -3400000, 9000, 0].map(shortWon), ['1.2억 원', '−340만 원', '9,000원', '0원']);
});

test('위젯: 숫자와 변화량을 적고, 못 불러온 것과 기록이 없는 것을 구분한다', () => {
  const view = (key, data) => { const { label, value, note, tone } = widgetView(key, { widgets: { [key]: data } }); return [label, value, note, tone]; };
  assert.deepEqual(view('learning', { minutes: 130, days: 3, before: 160 }), ['최근 7일', '2시간 10분', '3일 학습 · 그 전 7일보다 −30분', undefined]);
  assert.deepEqual(view('learning', { minutes: 0, days: 0, before: 0 }).slice(1, 3), ['0분', '0일 학습 · 그 전 7일과 같음']);
  assert.deepEqual(view('health', { exerciseDays: 2, sleep: 6.75, weight: 70.5 }).slice(1, 3), ['2일', '평균 수면 6.8시간 · 체중 70.5kg']);
  assert.deepEqual(view('portfolio', { count: 3, value: 12_000_000, profit: -240_000, rate: -1.96 }), ['평가 수익률', '−2.0%', '평가액 1,200만 원 · 종목 3개', 'loss']);
  assert.deepEqual(view('realestate', { count: 2, sale: { name: '가상단지', price: 980_000_000, date: '2026-12-03' } }).slice(1, 3), ['9.8억 원', '가상단지 · 12월 3일 · 관심 단지 2곳']);
  assert.equal(view('realestate', { count: 2, sale: null })[1], '2곳');
  assert.equal(view('career', { year: 4, last: { date: '2026-12-01', title: '발표' } })[2], '마지막 12월 1일 · 발표');
  assert.deepEqual(view('content', { waiting: 3, testing: 1, fresh: 48 }).slice(0, 3), ['대기 소재', '3건', '실험 중 1건 · 새 소재 48건']);
  assert.equal(view('career', null)[2], '첫 기록을 남겨 보세요');
  assert.equal(view('career', undefined)[2], '불러오지 못했습니다');
  assert.equal(widgetView('career', null).note, '불러오는 중');
  assert.deepEqual(['assets', 'budget', 'recruit', 'toString'].map(hasWidget), [false, false, true, false]);
});
