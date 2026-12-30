// 학습 화면의 과목별 시간 (lib/my-ai/study-subjects.ts)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ofSubject, sameSubject, studySubjects, studyTime } from '../../lib/my-ai/study-subjects.ts';
import careerSkills from '../../../backend/lib/careerSkills.js';

const rec = (recorded_at, subject, study_min) => ({ recorded_at, data: { subject, study_min } });
const TODAY = '2026-12-30';

describe('studySubjects', () => {
  it('전체 시간과 최근 30일 시간을 따로 더한다. 앞날의 기록은 최근에 넣지 않는다', () => {
    const [english] = studySubjects([
      rec('2026-12-31', '영어', 5), rec('2026-12-30', '영어', 30), rec('2026-12-01', '영어', 20), rec('2026-11-30', '영어', 100),
    ], TODAY);
    assert.deepEqual(english, { subject: '영어', minutes: 155, recent: 50, last: '2026-12-31' });
  });

  it('띄어쓰기와 대소문자만 다르면 한 과목이고, 마지막에 적은 이름을 쓴다', () => {
    const rows = studySubjects([rec('2026-12-01', 'aws saa', 10), rec('2026-12-20', 'AWS SAA', 20), rec('2026-12-10', 'AWSSAA', 30)], TODAY);
    assert.deepEqual(rows.map((r) => [r.subject, r.minutes]), [['AWS SAA', 60]]);
  });

  it('최근에 공부한 과목이 먼저다', () => {
    const rows = studySubjects([rec('2026-10-01', '수학', 500), rec('2026-12-29', '영어', 10)], TODAY);
    assert.deepEqual(rows.map((r) => r.subject), ['영어', '수학']);
  });

  it('과목이 없는 기록은 빼고, 시간이 없거나 숫자가 아니면 0분으로 센다', () => {
    const rows = studySubjects([rec(TODAY, ' ', 10), rec(TODAY, undefined, 10), rec(TODAY, '영어', null), rec(TODAY, '영어', 'x')], TODAY);
    assert.deepEqual(rows.map((r) => [r.subject, r.minutes]), [['영어', 0]]);
    assert.deepEqual(studySubjects([], TODAY), []);
  });
});

it('ofSubject: 이름을 조금 다르게 적은 기록도 함께 고른다', () => {
  const records = [rec(TODAY, 'AWS SAA', 1), rec(TODAY, 'aws saa', 2), rec(TODAY, 'AWS', 3), rec(TODAY, undefined, 4)];
  assert.deepEqual(ofSubject(records, 'Aws Saa').map((r) => r.data.study_min), [1, 2]);
});

it('같은 과목인지 보는 규칙이 커리어(백엔드)와 같다', () => {
  for (const [a, b] of [['AWS SAA', 'awssaa'], ['영 어', '영어'], ['AWS', 'AWS SAA'], ['C++', 'C']]) {
    assert.equal(sameSubject(a, b), careerSkills.sameSubject(a, b), `${a} / ${b}`);
  }
});

it('studyTime', () => {
  assert.deepEqual([0, 45, 60, 125].map(studyTime), ['0분', '45분', '1h 0m', '2h 5m']);
});
