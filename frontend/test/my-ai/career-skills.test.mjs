import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { AREAS, LEVELS, behind, matrix, showLevel } from '../../lib/my-ai/career-skills.ts';
import { showHours, studyOf } from '../../lib/my-ai/career.ts';

const server = createRequire(import.meta.url)('../../../backend/lib/careerSkills.js');
const skill = (area, level, target) => ({ area, level, target, note: '', updated_at: '' });

test('영역과 수준이 서버와 같다', () => {
  assert.deepEqual(AREAS, server.AREAS);
  assert.deepEqual(LEVELS, server.LEVELS);
});

test('여덟 영역을 모두 보이고, 목표보다 낮은 것을 차이가 큰 순서로 고른다', () => {
  const skills = [skill('cloud', 2, 3), skill('data', 1, 4), skill('ai', 4, 3), skill('infra', null, 5), skill('security', 3, null)];
  assert.equal(matrix(skills).length, 8);
  assert.deepEqual(behind(skills).map((r) => [r.area, r.gap]), [['data', 3], ['cloud', 1]]);
  assert.deepEqual([showLevel(3), showLevel(null)], ['L3 프로젝트 적용', '정하지 않음']);
});

test('목표에 이은 과목의 공부 시간을 센다', () => {
  const study = [{ subject: 'AWS SAA', minutes: 90, last: '2026-12-01' }];
  assert.deepEqual(studyOf({ subject: 'aws saa', study_hours: 2 }, study), { minutes: 90, last: '2026-12-01', percent: 75 });
  assert.deepEqual(studyOf({ subject: 'AWS SAA', study_hours: 1 }, study).percent, 100);
  assert.deepEqual(studyOf({ subject: 'CKA', study_hours: null }, study), { minutes: 0, last: null, percent: null });
  assert.equal(studyOf({ subject: '' }, study), null);
  assert.equal(showHours(95), '1.5시간');
});
