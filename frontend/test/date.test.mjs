// 날짜 입력 기본값 (lib/date.ts) — 한국 시간 오전에 어제 날짜가 나오지 않아야 한다
process.env.TZ = 'Asia/Seoul';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { localDateString } from '../lib/date.ts';

describe('localDateString', () => {
  it('오전 9시 전에도 오늘 날짜 (UTC로는 아직 어제)', () => {
    const morning = new Date('2026-12-20T08:30:00+09:00');
    assert.equal(morning.toISOString().slice(0, 10), '2026-12-19'); // 예전 방식의 결과
    assert.equal(localDateString(morning), '2026-12-20');
  });

  it('자정 직전·직후와 월·연 경계', () => {
    assert.equal(localDateString(new Date('2026-12-31T23:59:59+09:00')), '2026-12-31');
    assert.equal(localDateString(new Date('2027-01-01T00:00:00+09:00')), '2027-01-01');
  });

  it('월과 일은 두 자리로 채운다', () => {
    assert.equal(localDateString(new Date('2026-03-05T12:00:00+09:00')), '2026-03-05');
  });
});
