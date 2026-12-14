// Casebook 입력 규칙 (lib/casebook/rules.js)
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const R = require('../lib/casebook/rules');

describe('findPersonalPattern', () => {
  it('이메일 형태를 찾는다', () => {
    assert.equal(R.findPersonalPattern('연락 someone@example.com 로'), 'email');
    assert.equal(R.findPersonalPattern('someone (at) example.com'), 'email');
    assert.equal(R.findPersonalPattern('a.b+c@sub.example.co.kr'), 'email');
  });

  it('전화번호 형태를 찾는다', () => {
    for (const s of ['010-1234-5678', '01012345678', '010 1234 5678', '+82 10-1234-5678', '02-123-4567', '(02) 1234-5678', '010.1234.5678']) {
      assert.equal(R.findPersonalPattern(s), 'phone', s);
    }
  });

  it('날짜·시각·버전·짧은 숫자는 통과시킨다', () => {
    for (const s of ['2026-12-14 10:30 회의', '2026.12.14', 'v1.2.3 반영', '점수 72 → 81', '30분 단축, 3건', '12.5% 개선', '2026-12-01~2026-12-14']) {
      assert.equal(R.findPersonalPattern(s), null, s);
    }
  });
});

describe('checkNote', () => {
  it('빈 값은 null, 앞뒤 공백을 지운다', () => {
    assert.equal(R.checkNote(undefined, 'n'), null);
    assert.equal(R.checkNote('   ', 'n'), null);
    assert.equal(R.checkNote('  메모 ', 'n'), '메모');
  });

  it('필수 칸이 비면 오류', () => {
    assert.throws(() => R.checkNote('', 'n', { required: true }), R.RuleError);
  });

  it('300자까지 받고 넘으면 오류', () => {
    assert.equal(R.checkNote('가'.repeat(300), 'n').length, 300);
    assert.throws(() => R.checkNote('가'.repeat(301), 'n'), /300자/);
  });

  it('이메일·전화번호 형태는 거부', () => {
    assert.throws(() => R.checkNote('x@y.com 에게 보냄', 'went_well'), (e) => e instanceof R.RuleError && e.field === 'went_well' && /이메일/.test(e.message));
    assert.throws(() => R.checkNote('010-1234-5678 통화', 'blocked'), /전화번호/);
  });

  it('문자열이 아니면 오류', () => {
    assert.throws(() => R.checkNote(123, 'n'), /문자열/);
  });
});

describe('normalizeCodes', () => {
  it('목록을 정규화하고 없는 목록은 빈 배열', () => {
    const out = R.normalizeCodes({ package: [{ code: ' p1 ', label: '패키지' }], step: [{ code: 's1' }] });
    assert.deepEqual(out.package, [{ code: 'p1', label: '패키지' }]);
    assert.deepEqual(out.step, [{ code: 's1', label: 's1' }]);
    assert.deepEqual(out.stage, []);
    assert.deepEqual(Object.keys(out).sort(), [...R.CODE_LISTS].sort());
  });

  it('형식 오류: 알 수 없는 목록, 잘못된 코드, 중복, 개인정보 형태 라벨', () => {
    assert.throws(() => R.normalizeCodes(null), R.RuleError);
    assert.throws(() => R.normalizeCodes({ other: [] }), /알 수 없는/);
    assert.throws(() => R.normalizeCodes({ package: 'x' }), /배열/);
    assert.throws(() => R.normalizeCodes({ package: [{ code: '한글' }] }), /code/);
    assert.throws(() => R.normalizeCodes({ package: [{ code: 'a' }, { code: 'a' }] }), /중복/);
    assert.throws(() => R.normalizeCodes({ package: [{ code: 'a', label: 'x@y.com' }] }), /이메일/);
    assert.throws(() => R.normalizeCodes({ package: [{ code: 'a', label: '가'.repeat(41) }] }), /40자/);
  });
});

describe('checkCode', () => {
  const sets = R.codeSets({ package: [{ code: 'p1', label: 'P1' }] });

  it('설정 목록에 있는 코드만 통과', () => {
    assert.equal(R.checkCode('p1', 'package_code', 'package', sets), 'p1');
    assert.throws(() => R.checkCode('p2', 'package_code', 'package', sets), /코드 목록에 없습니다/);
    assert.throws(() => R.checkCode('s1', 'step_code', 'step', sets), /코드 목록에 없습니다/);
  });

  it('빈 값: 선택 칸은 null, 필수 칸은 오류', () => {
    assert.equal(R.checkCode('', 'role_group', 'role_group', sets), null);
    assert.throws(() => R.checkCode(undefined, 'package_code', 'package', sets, { required: true }), /필수/);
  });

  it('저장된 codes 형식이 어긋나도 codeSets는 실패하지 않는다', () => {
    const s = R.codeSets({ package: 'broken', step: [null, { code: 's1' }] });
    assert.equal(s.package.size, 0);
    assert.ok(s.step.has('s1'));
  });
});

describe('기타 칸', () => {
  it('월·날짜·버전 형식', () => {
    assert.equal(R.checkMonth('2026-12', 'm'), '2026-12');
    assert.throws(() => R.checkMonth('2026-13', 'm'), /YYYY-MM/);
    assert.throws(() => R.checkMonth('2026-12-01', 'm'), /YYYY-MM/);
    assert.equal(R.checkDate('2026-12-14', 'd'), '2026-12-14');
    assert.throws(() => R.checkDate('2026-12', 'd'), /YYYY-MM-DD/);
    assert.equal(R.checkVersion('v1.2.0+b', 'v'), 'v1.2.0+b');
    assert.throws(() => R.checkVersion('v 1', 'v'), R.RuleError);
  });

  it('정수·숫자·불리언', () => {
    assert.equal(R.checkInt('30', 'minutes'), 30);
    assert.equal(R.checkInt(null, 'minutes'), null);
    assert.throws(() => R.checkInt(1.5, 'minutes'), /정수/);
    assert.throws(() => R.checkInt(-1, 'minutes'), /정수/);
    assert.throws(() => R.checkInt(10001, 'minutes'), /정수/);
    assert.equal(R.checkNumber('72.5', 'm'), 72.5);
    assert.throws(() => R.checkNumber('abc', 'm'), /숫자/);
    assert.equal(R.checkBool(undefined, 'b'), undefined);
    assert.throws(() => R.checkBool('true', 'b'), /true\/false/);
  });
});

describe('개선 항목 상태 전이', () => {
  it('한 단계 앞으로, 한 단계 뒤로만 옮긴다', () => {
    assert.ok(R.canTransitionImprovement('proposed', 'approved'));
    assert.ok(R.canTransitionImprovement('approved', 'applied'));
    assert.ok(R.canTransitionImprovement('applied', 'verified'));
    assert.ok(R.canTransitionImprovement('applied', 'approved'));
    assert.ok(R.canTransitionImprovement('verified', 'verified'));
    assert.ok(!R.canTransitionImprovement('proposed', 'applied'));
    assert.ok(!R.canTransitionImprovement('proposed', 'verified'));
    assert.ok(!R.canTransitionImprovement('verified', 'proposed'));
  });

  it('반영·검증 상태는 반영 버전이 필요', () => {
    assert.deepEqual(R.IMPROVEMENT_STATUSES.filter(R.needsAppliedVersion), ['applied', 'verified']);
  });
});

describe('pickFields', () => {
  const spec = { a: (v) => R.checkNote(v, 'a'), b: (v) => R.checkBool(v, 'b') };
  it('정해진 칸만 뽑고 모르는 칸은 버린다', () => {
    assert.deepEqual(R.pickFields({ a: 'x', b: true, user_id: 'evil' }, spec), { a: 'x', b: true });
  });
  it('partial이면 들어온 칸만 검사한다', () => {
    assert.deepEqual(R.pickFields({ b: false }, spec, { partial: true }), { b: false });
    assert.deepEqual(R.pickFields({ a: '' }, spec, { partial: true }), { a: null });
  });
});
