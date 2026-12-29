// 커리어 역량: 보낼 글, AI 추천 거르기, 과목별 공부 시간
const test = require('node:test');
const assert = require('node:assert/strict');
const { AREAS, AREA_KEYS, LEVELS, SYSTEM, buildPrompt, cleanSkills, studyBySubject } = require('../lib/careerSkills');
const { isSafe } = require('../lib/careerRules');

const project = (over) => ({ id: 'p', name: '본래 이름', public_name: '', start_month: '2020-01', end_month: null, duties: ['30대 이전'], ...over });
const build = (over) => buildPrompt({ projects: [], credentials: [], logs: [], study: [], ...over }, isSafe);

test('지시문에 모든 영역과 수준이 있다', () => {
  for (const [key, name] of AREAS) assert.ok(SYSTEM.includes(`${key}: ${name}`), key);
  LEVELS.forEach((name, i) => assert.ok(SYSTEM.includes(`${i + 1}: ${name}`), name));
});

test('자료마다 키를 붙이고, 학력과 주소가 든 줄은 뺀다', () => {
  const { prompt, refs } = build({
    projects: [project({ duties: ['설계', 'jenkins.internal 점검'] })], credentials: [{ id: 'c1', kind: 'education', name: '학교' }, { id: 'c2', kind: 'certificate', name: '기사' }],
    logs: [{ id: 'w', record_type: '업무', data: null }, { id: 'w2', record_type: '업무', data: { title: '검토' } }],
  });
  assert.deepEqual([...refs.keys()], ['P1', 'W2', 'C1']);
  assert.ok(prompt.includes('설계') && !/internal|학교|본래 이름/.test(prompt), prompt);
});

test('없는 근거는 버리고, 근거가 없으면 수준을 비우고, 학습만으로는 2를 넘지 않는다', () => {
  const input = build({ projects: [project()], study: [{ subject: 'CKA', minutes: 600 }] });
  const out = cleanSkills({ skills: [
    { area: 'infra', level: 4, reason: 'P1에서 30대를 옮겨 50% 줄였다', evidence: ['P1', 'P9', 'P1'], next: 'x' },
    { area: 'Cloud', level: 5, evidence: ['S1'] }, { area: 'data', level: 3, reason: '짐작', evidence: ['W7'] }, { area: 'ai', level: 9, evidence: ['P1'] }, { area: '없는 영역', level: 1 },
  ] }, input);
  assert.deepEqual(out.map((s) => s.area), AREA_KEYS);
  const by = Object.fromEntries(out.map((s) => [s.area, s]));
  assert.deepEqual([by.infra.level, by.infra.evidence.length, by.infra.unsupported], [4, 1, ['50']]);
  assert.deepEqual([by.cloud.level, by.data.level, by.ai.level, by.security.level], [2, null, null, null]);
  assert.equal(cleanSkills(null, input).length, 8);
});

test('띄어쓰기와 대소문자만 다른 과목은 합친다', () => {
  const r = (subject, study_min, recorded_at) => ({ data: { subject, study_min }, recorded_at });
  assert.deepEqual(studyBySubject([r('영어', '30', '2026-01-02'), r('AWS SAA', 60, '2026-01-01'), r('aws saa', 30, '2026-01-03'), r('', 5, '2026-01-04'), r('영어', '모름', '2026-01-01'), { data: null, recorded_at: '2026-01-01' }]),
    [{ subject: 'aws saa', minutes: 90, last: '2026-01-03' }, { subject: '영어', minutes: 30, last: '2026-01-02' }]);
});
