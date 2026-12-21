// 포털·로그인 표시 규칙 (lib/portal.ts)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cleanLoginCode, codeRequestError, codeVerifyError, contentRows, improvementRows, loginErrorMessage, relativeTime } from '../lib/portal.ts';

const values = (rows) => rows.map((r) => r.value);

describe('포털 요약', () => {
  it('콘텐츠 상태를 세 묶음으로 더한다', () => {
    assert.deepEqual(values(contentRows({ idea: 12, planned: 3, ready_dev: 2, in_dev: 3, deployed: 24, archived: 9 })), ['12', '5', '24']);
  });
  it('없는 상태는 0이다', () => assert.deepEqual(values(contentRows({})), ['0', '0', '0']));
  it('개선 항목을 상태별로 세고 검증된 항목은 뺀다', () => {
    const items = ['proposed', 'proposed', 'approved', 'applied', 'verified'].map((status) => ({ status }));
    assert.deepEqual(values(improvementRows(items)), ['2', '1', '1']);
    assert.deepEqual(values(improvementRows([])), ['0', '0', '0']);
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
  it('없는 계정은 보낸 것과 구분되지 않는다', () => {
    assert.equal(codeRequestError(null), null);
    assert.equal(codeRequestError({ code: 'otp_disabled', message: 'Signups not allowed for otp' }), null);
  });
  it('보내지 못한 이유는 알리되 서버 원문은 보이지 않는다', () => {
    assert.match(codeRequestError({ code: 'over_email_send_rate_limit', message: 'x' }), /너무 자주/);
    assert.match(codeRequestError({ message: 'Failed to fetch' }), /연결하지 못했습니다/);
    assert.doesNotMatch(codeRequestError({ code: 'unexpected_failure', message: 'smtp secret detail' }), /smtp/);
  });
  it('틀리거나 만료된 번호를 안내한다', () => {
    assert.match(codeVerifyError({ code: 'otp_expired', message: 'Token has expired or is invalid' }), /맞지 않거나 만료/);
    assert.match(codeVerifyError({ message: 'Request rate limit reached' }), /너무 많습니다/);
  });
});
