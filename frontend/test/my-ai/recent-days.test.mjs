// 건강·학습 화면의 최근 7일 통계 (lib/my-ai/recent-days.ts)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { countDays, withinDays } from '../../lib/my-ai/recent-days.ts';

const on = (...dates) => dates.map(recorded_at => ({ recorded_at }));
const dates = (records) => records.map(r => r.recorded_at);

describe('withinDays', () => {
  it('오래된 기록은 개수가 적어도 넣지 않는다', () => {
    assert.deepEqual(withinDays(on('2026-11-02', '2026-10-30'), '2026-12-24'), []);
  });

  it('오늘을 포함해 7일: 6일 전은 넣고 7일 전과 앞날은 뺀다', () => {
    const records = on('2026-12-25', '2026-12-24', '2026-12-18', '2026-12-17');
    assert.deepEqual(dates(withinDays(records, '2026-12-24')), ['2026-12-24', '2026-12-18']);
  });

  it('7일 안의 기록은 7개가 넘어도 모두 넣는다', () => {
    assert.equal(withinDays(on(...Array(9).fill('2026-12-23')), '2026-12-24').length, 9);
  });

  it('월과 해가 바뀌는 때', () => {
    assert.deepEqual(dates(withinDays(on('2027-01-02', '2026-12-27', '2026-12-26'), '2027-01-02')), ['2027-01-02', '2026-12-27']);
  });
});

describe('countDays', () => {
  it('같은 날의 기록은 하루로 센다', () => {
    assert.equal(countDays(on('2026-12-24', '2026-12-24', '2026-12-23')), 2);
    assert.equal(countDays([]), 0);
  });
});
