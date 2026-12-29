// 커리어 업무 기록: AI 응답 거르기, 밖에 보내면 안 되는 내용 막기, 저장 규칙
const test = require('node:test');
const assert = require('node:assert/strict');
const { LOG_TYPES, SCHEMA, SYSTEM, readText, candidatesFor, buildPrompt, cleanSuggestion, readLog, readApply, forReport } = require('../lib/careerLog');

const log = (over) => ({ type: '업무', title: '배포 절차 정리', recorded_at: '2026-12-28', ...over });

test('지시문과 응답 모양이 유형 목록과 같다', () => {
  for (const type of LOG_TYPES) assert.ok(SYSTEM.includes(type), type);
  assert.deepEqual(SCHEMA.required, Object.keys(SCHEMA.properties));
});

test('글에 없는 기술은 버리고, 글에 없는 숫자는 알린다', () => {
  const text = 'spring boot 배치를 나눠 1,200건 처리가 30분에서 10분이 됐다';
  const out = cleanSuggestion({
    type: '없는 유형', title: ' 배치 개선 ', role: 3, sentence: '배치 분리로 처리 시간 67% 단축', outcomes: ['30분 → 10분 (1200건)', '30분 → 10분 (1200건)', 7],
    skills: ['성능 개선'], techs: ['Spring Boot', 'Kafka'], questions: Array(9).fill(0).map((_, i) => `질문 ${i}`), hidden: 'x',
  }, text);
  assert.deepEqual(out, {
    type: '기타', title: '배치 개선', role: '', sentence: '배치 분리로 처리 시간 67% 단축', outcomes: ['30분 → 10분 (1200건)'],
    skills: ['성능 개선'], techs: ['Spring Boot'], questions: ['질문 0', '질문 1', '질문 2', '질문 3', '질문 4'],
    project_id: null, areas: [], decisions: [], unsupported: ['67'],
  });
  assert.equal(cleanSuggestion(null, text).title, '');
});

test('주소·연락처·비밀값은 보내기 전에 막고, 값은 되풀이하지 않는다', () => {
  for (const [text, label] of [
    ['https://wiki.example.com/a 참고', '인터넷 주소'], ['jenkins.internal 점검', '인터넷 주소'], ['kim@example.com 요청', '이메일'],
    ['담당자 010-1234-5678', '전화번호'], ['서버 10.20.30.40 증설', '서버 IP'], ['password: hunter2', '비밀번호'], ['키 sk-abcdefghijklmnop', '비밀번호'],
  ]) assert.throws(() => readText({ text }), (e) => e.message.includes(label) && !/hunter2|1234|example/.test(e.message), text);
  for (const text of ['Java 21, Spring 3.2.1로 올림', '2026-12-28 배포, 0.5초 개선', '1,234,567건 처리', 'SK-계열 표준 검토']) assert.equal(readText({ text }), text);
  assert.throws(() => readText({ text: ' ' }), /적어 주세요/);
  assert.throws(() => readText({ text: '가'.repeat(2001) }), /2,000자/);
});

test('저장할 칸만 고르고 잘못된 값은 막는다', () => {
  const read = readLog(log({ techs: [' Redis ', '', 'Redis'], applied: { x: 1 }, unsupported: ['9'], salary: 100 }));
  assert.deepEqual(read, {
    record_type: '업무', recorded_at: '2026-12-28',
    data: { detail: '', title: '배포 절차 정리', role: '', sentence: '', outcomes: [], skills: [], techs: ['Redis'], questions: [], areas: [], decisions: [], salary: 100 },
  });
  for (const bad of [{ type: '업무2' }, { recorded_at: '2026-02-30' }, { recorded_at: undefined }, { title: ' ' }, { title: {} }, { techs: 'Redis' }, { techs: [1] },
    { salary: -1 }, { salary: '100' }, { outcomes: Array.from({ length: 11 }, (_, i) => `성과 ${i}`) }, { detail: 'http://a.b' }, { outcomes: ['a@b.co'] },
    { areas: ['없음'] }, { areas: 'cloud' }, { decisions: [{ choice: '제목 없음' }] }, { decisions: [{ title: 'http://a.b' }] }, { decisions: Array(4).fill({ title: 'a' }) }]) {
    assert.throws(() => readLog(log(bad)), { constructor: require('../lib/careerRules').CareerError }, JSON.stringify(bad));
  }
  assert.throws(() => readLog(null));
});

test('후보에 없는 프로젝트와 역량, 이유 없는 의사결정은 버린다', () => {
  const two = [{ id: 'a' }, { id: 'b' }];
  const pick = (project) => cleanSuggestion({ project }, '글', two).project_id;
  assert.deepEqual([pick('P2'), pick('P3'), pick('P0'), pick('b'), pick(1)], ['b', null, null, null, null]);
  const out = cleanSuggestion({ areas: ['data', 'x', 'Cloud', null], decisions: [{ title: '큐', reason: '3배 빨라서' }, { title: '이유 없음' }, { reason: '제목 없음' }] }, '글');
  assert.deepEqual([out.areas, out.decisions, out.unsupported], [['cloud', 'data'], [{ title: '큐', options: '', choice: '', reason: '3배 빨라서', result: '' }], ['3']]);
});

test('그 무렵의 프로젝트만 공개용 이름으로 보낸다', () => {
  const p = (name, start_month, end_month = null, over = {}) => ({ name, start_month, end_month, ...over });
  const found = candidatesFor([p('진행', '2026-01'), p('막 끝남', '2026-02', '2026-09'), p('오래됨', '2020-01', '2026-08'), p('아직', '2027-01')], '2026-12-31');
  assert.deepEqual(found.map((x) => x.name), ['막 끝남', '진행']);
  const prompt = buildPrompt('글', [p('본래', '2026-01', null, { public_name: '공개', role: 'AA', techs: ['Java'] }), p('http://a.b', '2026-01', null, { role: 'PL' }), p('이름뿐', '2026-01')]);
  assert.ok(prompt.includes('P1: 공개 | AA | Java\nP2: PL\n</projects>') && !/본래|a\.b|이름뿐/.test(prompt), prompt);
});

test('이력에 넣을 문장은 한 줄이고, 리포트에는 연봉과 연결 값을 보내지 않는다', () => {
  assert.deepEqual(readApply({ section: 'outcomes', text: ' 1초로 단축 ' }), { section: 'outcomes', text: '1초로 단축' });
  for (const bad of [{ section: 'techs', text: 'a' }, { section: 'decisions', index: '0' }, { section: 'decisions', index: -1 }, { section: 'constructor', text: 'a' }, { section: 'duties', text: '' }, { section: 'duties', text: 'a\nb' }, { section: 'duties', text: '가'.repeat(501) }, null]) {
    assert.throws(() => readApply(bad), { constructor: require('../lib/careerRules').CareerError });
  }
  assert.deepEqual(forReport({ title: 'a', detail: null, techs: [], salary: 5, project_id: 'p', applied: {} }), { title: 'a' });
});
