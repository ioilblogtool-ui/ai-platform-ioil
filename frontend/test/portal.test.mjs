// 포털·로그인 표시 규칙 (lib/portal.ts)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cleanLoginCode, codeErrorMessage, homeRows, homeTotal, loginErrorMessage, relativeTime } from '../lib/portal.ts';

describe('오늘 확인할 것', () => {
  const now = new Date(2026, 11, 20, 15, 0);
  const at = new Date(2026, 11, 19, 9, 0).toISOString();
  const services = {
    ops: { count: 1, groups: [
      { kind: 'job_failed', total: 1, items: [{ id: 'j', title: '예시 계산기', type: 'design_gen', at }] },
      { kind: 'document_pending', total: 5, items: [{ id: 'd', contentId: 'c1', title: '예시 리포트', type: 'dev_request', at }] },
    ] },
    my: { count: 1, groups: [
      { kind: 'recruit_deadline', total: 2, items: [{ id: 'r1', title: '예시회사: 개발자', deadline: '2026-12-20', daysLeft: 0 }, { id: 'r2', title: '예시회사: 운영자', deadline: '2026-12-22', daysLeft: 2 }] },
      { kind: 'recruit_new', total: 1, items: [{ count: 3, at }] },
    ] },
    aa: null,
    casebook: { count: 0, groups: [{ kind: 'improvement_approved', total: 0, items: [] }] },
  };
  const rows = homeRows(services, now);

  it('급한 순서로 놓고, 다 보여 주지 못한 종류에는 외 n건을 붙인다', () => {
    assert.deepEqual(rows.map((r) => [r.label, r.title]), [
      ['작업 실패', '예시 계산기: 디자인 문서 생성'],
      ['오늘 마감', '예시회사: 개발자'],
      ['마감 2일 전', '예시회사: 운영자'],
      ['승인 대기', '예시 리포트: 개발 요청 문서'],
      ['승인 대기', '외 4건'],
      ['새 추천 공고', '마지막으로 수집한 날 들어온 추천 공고 3건'],
    ]);
    assert.equal(new Set(rows.map((r) => r.key)).size, rows.length);
  });
  it('문서는 그 콘텐츠의 탭으로, 나머지는 걸러진 목록으로 간다', () => {
    assert.equal(rows[0].href, '/jobs?status=failed');
    assert.equal(rows[3].href, '/contents/c1/dev-request');
    assert.equal(rows[4].href, '/documents');
  });
  it('개수는 보여 주지 못한 것까지 세고, 불러오지 못한 서비스는 뺀다', () => {
    assert.equal(homeTotal(services), 9);
    assert.deepEqual(homeRows({ ops: null, my: null, aa: null, casebook: null }), []);
  });
});

describe('relativeTime', () => {
  const now = new Date(2026, 11, 20, 15, 0);
  const at = (...a) => relativeTime(new Date(...a).toISOString(), now);
  it('오늘은 분·시간으로 센다', () => {
    assert.equal(at(2026, 11, 20, 14, 59, 40), '방금');
    assert.equal(at(2026, 11, 20, 14, 30), '30분 전');
    assert.equal(at(2026, 11, 20, 12, 0), '3시간 전');
  });
  it('어제부터는 달력 날짜로 센다', () => {
    assert.equal(at(2026, 11, 19, 23, 50), '어제');
    assert.equal(at(2026, 11, 16, 9, 0), '4일 전');
    assert.equal(at(2026, 11, 8, 9, 0), '12월 8일');
    assert.equal(at(2025, 11, 8, 9, 0), '2025년 12월 8일');
  });
  it('미래 시각은 방금, 잘못된 값은 빈 문자열', () => {
    assert.equal(at(2026, 11, 20, 15, 5), '방금');
    assert.equal(relativeTime('없음', now), '');
  });
});

describe('loginErrorMessage', () => {
  it('아는 오류는 한국어로 바꾼다', () => {
    assert.equal(loginErrorMessage('Invalid login credentials'), '이메일 또는 비밀번호가 맞지 않습니다.');
    assert.match(loginErrorMessage('Failed to fetch'), /연결하지 못했습니다/);
  });
  it('모르는 오류는 원문을 남긴다', () => assert.match(loginErrorMessage('Unexpected'), /Unexpected/));
});

describe('메일 인증번호', () => {
  it('붙여 넣은 번호에서 숫자만 남긴다', () => {
    assert.equal(cleanLoginCode(' 123 456\n'), '123456');
    assert.equal(cleanLoginCode('번호: 12345678'), '12345678');
    assert.equal(cleanLoginCode('123456789012'), '1234567890');
    assert.equal(cleanLoginCode('abc'), '');
  });
  it('연결 오류만 바꾸고 백엔드 문장은 그대로 보인다', () => {
    assert.match(codeErrorMessage('Failed to fetch'), /연결하지 못했습니다/);
    assert.equal(codeErrorMessage('인증번호가 맞지 않습니다.'), '인증번호가 맞지 않습니다.');
  });
});
