// 커리어 이력 입력 규칙. 이력은 모두 가상이다
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { CareerError, readFields, checkPeriod, readImport } = require('../lib/careerRules');

const project = (over = {}) => ({ name: '주문 개편', start_month: '2023-08', ...over });
const rejects = (run, pattern) => assert.throws(run, (err) => err instanceof CareerError && pattern.test(err.message));

describe('칸 검사', () => {
  it('정해진 칸만 남기고 앞뒤 빈칸을 없앤다', () => {
    assert.deepEqual(readFields('employment', { company: ' 가상상점 ', start_month: '2020-01', end_month: '', user_id: 'x', id: 'y' }), { company: '가상상점', start_month: '2020-01', end_month: null });
    assert.deepEqual(readFields('project', project({ duties: [' 설계 ', ''], techs: ['Java'] })), { ...project(), duties: ['설계'], techs: ['Java'] });
  });
  it('꼭 있어야 하는 칸이 없거나 값이 틀리면 거절한다', () => {
    rejects(() => readFields('employment', { start_month: '2020-01' }), /회사/);
    rejects(() => readFields('project', { name: '이름' }), /시작 월/);
    rejects(() => readFields('credential', { name: '이름' }), /종류/);
    rejects(() => readFields('project', project({ start_month: '2020-13' })), /달을 확인/);
    rejects(() => readFields('project', project({ end_month: '2023-07' })), /빠릅니다/);
    rejects(() => readFields('project', project({ duties: '설계' })), /목록/);
    rejects(() => readFields('project', project({ duties: Array(41).fill('일') })), /40줄/);
    rejects(() => readFields('project', project({ basis: 'maybe' })), /확인 상태/);
    rejects(() => readFields('project', null), /형식/);
  });
  it('수정은 보낸 칸만 보고, 바꿀 것이 없으면 거절한다', () => {
    assert.deepEqual(readFields('project', { role: '리딩' }, { partial: true }), { role: '리딩' });
    rejects(() => readFields('project', { user_id: 'x' }, { partial: true }), /바꿀 내용/);
    rejects(() => readFields('project', { name: '' }, { partial: true }), /비어/);
    rejects(() => checkPeriod({ start_month: '2024-01', end_month: '2023-12' }), /빠릅니다/);
  });
});

describe('프로젝트 상세와 목표', () => {
  const one = (key, value) => readFields('project', { [key]: value }, { partial: true })[key];
  it('항목의 칸을 채워 넣고, 모두 빈 항목과 모르는 칸은 버린다', () => {
    assert.deepEqual(one('decisions', [{ title: ' 큐 ', reason: '순서', extra: 1 }, { title: ' ' }]), [{ title: '큐', options: '', choice: '', reason: '순서', result: '' }]);
    assert.deepEqual(one('interview', [{ question: '왜?', answer: '' }]), [{ question: '왜?', answer: '' }]);
  });
  it('첫 칸이 빈 항목, 너무 많은 항목, 잘못된 모양은 거절한다', () => {
    rejects(() => one('decisions', [{ reason: '순서' }]), /'정한 것' 칸/);
    rejects(() => one('problems', Array(21).fill({ title: '장애' })), /20개/);
    for (const bad of [{}, [null], ['글'], [{ title: 1 }]]) assert.throws(() => one('problems', bad), CareerError);
  });
  it('새로 더한 칸에는 주소와 비밀값을 적을 수 없다', () => {
    for (const [key, value] of [['scope', '담당 a@example.com'], ['evidence', ['wiki.corp 문서']], ['retro', '서버 10.0.0.1'], ['problems', [{ title: '장애', action: 'password: abc' }]]]) {
      rejects(() => one(key, value), /보이는 내용/);
    }
    rejects(() => readFields('goal', { title: 'https://example.com' }), /인터넷 주소/);
  });
  it('목표는 제목이 꼭 있고 상태는 정해진 값만 받는다', () => {
    assert.deepEqual(readFields('goal', { title: '자격증', due_month: '', status: 'doing' }), { title: '자격증', due_month: null, status: 'doing' });
    rejects(() => readFields('goal', {}), /목표/);
    rejects(() => readFields('goal', { title: '자격증', status: 'x' }), /상태/);
  });
});

describe('일괄 등록', () => {
  it('새 회사와 있던 회사를 나눈다', () => {
    const { employments, credentials } = readImport({
      employments: [{ company: '가상상점', start_month: '2020-01', projects: [project()] }, { id: 'e1', company: '무시', projects: [project()] }],
      credentials: [{ kind: 'award', name: '우수상' }],
    });
    assert.deepEqual(employments.map((e) => [e.id, e.fields?.company, e.projects.length]), [[null, '가상상점', 1], ['e1', undefined, 1]]);
    assert.deepEqual(credentials, [{ kind: 'award', name: '우수상' }]);
  });
  it('어느 항목이 틀렸는지 알리고, 빈 요청과 너무 많은 요청은 거절한다', () => {
    rejects(() => readImport({ employments: [{ company: '가상상점', start_month: '2020-01', projects: [project({ end_month: '1999-01' })] }] }), /^주문 개편 — /);
    rejects(() => readImport({}), /등록할 내용/);
    rejects(() => readImport(undefined), /등록할 내용/);
    rejects(() => readImport({ employments: [{ id: 'e1', projects: [] }] }), /등록할 내용/);
    rejects(() => readImport({ employments: {} }), /목록/);
    rejects(() => readImport({ credentials: Array(101).fill({ kind: 'award', name: '상' }) }), /100개/);
  });
});
