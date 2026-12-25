// Casebook 표시 규칙 (lib/casebook/format.ts)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  codeLabel, currentMonth, emptyCodeLists, formatMinutes, inStepOrder, IMPROVEMENT_STATUSES, IMPROVEMENT_TRANSITIONS, improvementView,
  metricChange, minutesByStep, noteProblem, rawDeleteDue, rawDeleteState,
} from '../../lib/casebook/format.ts';

describe('casebook format', () => {
  it('codeLabel: 설정 라벨, 없으면 코드, 빈 값은 —', () => {
    const lists = { ...emptyCodeLists(), step: [{ code: 's1', label: '스텝 1' }] };
    assert.equal(codeLabel(lists, 'step', 's1'), '스텝 1');
    assert.equal(codeLabel(lists, 'step', 'gone'), 'gone');
    assert.equal(codeLabel(lists, 'step', null), '—');
    assert.equal(codeLabel(null, 'package', 'p'), 'p');
  });

  it('inStepOrder: 설정 순서대로, 설정에 없는 코드는 뒤에', () => {
    const steps = [{ code: 's2', label: 'B' }, { code: 's1', label: 'A' }];
    const rows = ['z', 's1', 'x', 's2'].map(code => ({ code }));
    assert.deepEqual(inStepOrder(rows, steps, r => r.code).map(r => r.code), ['s2', 's1', 'x', 'z']);
    assert.equal(rows[0].code, 'z');
  });

  it('formatMinutes', () => {
    assert.equal(formatMinutes(null), '—');
    assert.equal(formatMinutes(45), '45분');
    assert.equal(formatMinutes(60), '1시간');
    assert.equal(formatMinutes(125), '2시간 5분');
  });

  it('minutesByStep: 설정 순서대로 합계, 설정에 없는 코드는 뒤에', () => {
    const events = [
      { step_code: 's2', minutes: 10 }, { step_code: 'x', minutes: 5 },
      { step_code: 's1', minutes: 20 }, { step_code: 's2', minutes: null },
    ];
    const steps = [{ code: 's1', label: 'A' }, { code: 's2', label: 'B' }];
    assert.deepEqual(minutesByStep(events, steps), [
      { code: 's1', minutes: 20, count: 1 },
      { code: 's2', minutes: 10, count: 2 },
      { code: 'x', minutes: 5, count: 1 },
    ]);
  });

  it('metricChange', () => {
    assert.equal(metricChange(null, null), '—');
    assert.equal(metricChange(40, 32), '40 → 32 (-8)');
    assert.equal(metricChange(1.1, 1.3), '1.1 → 1.3 (+0.2)');
    assert.equal(metricChange(40, null), '40 → —');
  });

  it('rawDeleteState', () => {
    const today = '2026-12-14';
    assert.equal(rawDeleteState({ raw_delete_due_at: '2026-12-01', deleted_at: '2026-12-02T00:00:00Z' }, today), 'done');
    assert.equal(rawDeleteState({ raw_delete_due_at: null, deleted_at: null }, today), 'none');
    assert.equal(rawDeleteState({ raw_delete_due_at: '2026-12-13', deleted_at: null }, today), 'overdue');
    assert.equal(rawDeleteState({ raw_delete_due_at: '2026-12-20', deleted_at: null }, today), 'soon');
    assert.equal(rawDeleteState({ raw_delete_due_at: '2027-01-20', deleted_at: null }, today), 'ok');
  });

  it('rawDeleteDue: 지우지 않은 케이스만 기한이 빠른 순서로', () => {
    const c = (id, raw_delete_due_at, deleted_at = null) => ({ id, raw_delete_due_at, deleted_at });
    const cases = [
      c('soon', '2026-12-21'), c('ok', '2026-12-22'), c('overdue', '2026-12-13'), c('today', '2026-12-14'),
      c('none', null), c('done', '2026-12-01', '2026-12-02T00:00:00Z'), c('oldest', '2026-11-30'),
    ];
    const due = rawDeleteDue(cases, '2026-12-14');
    assert.deepEqual(due.items.map(i => i.id), ['oldest', 'overdue', 'today', 'soon']);
    assert.equal(due.overdue, 2);
    assert.equal(due.soon, 2);
    assert.equal(cases[0].id, 'soon'); // 원래 목록은 그대로 둔다
    assert.deepEqual(rawDeleteDue([], '2026-12-14'), { items: [], overdue: 0, soon: 0 });
  });

  it('noteProblem: 서버 규칙과 같은 미리 검사', () => {
    assert.equal(noteProblem('순서를 바꿨다 2026-12-14 10:30'), null);
    assert.match(noteProblem('a@b.com'), /이메일/);
    assert.match(noteProblem('010-1234-5678'), /전화번호/);
    assert.match(noteProblem('가'.repeat(301)), /300자/);
  });

  it('상태 전이 표는 모든 상태를 다룬다', () => {
    assert.deepEqual(Object.keys(IMPROVEMENT_TRANSITIONS).sort(), [...IMPROVEMENT_STATUSES].sort());
  });

  it('currentMonth', () => {
    assert.equal(currentMonth(new Date(2026, 0, 5)), '2026-01');
  });
});

describe('formatDateTime', async () => {
  const { formatDateTime } = await import('../../lib/casebook/format.ts');
  it('브라우저 시간대 기준 YYYY-MM-DD HH:mm, 잘못된 값은 그대로', () => {
    assert.match(formatDateTime('2026-12-14T09:36:00Z'), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    assert.equal(formatDateTime('nope'), 'nope');
  });
});

describe('improvementView', () => {
  const item = (status, target_type) => ({ status, target_type });
  const items = [item('proposed', 'pattern'), item('proposed', 'rubric'), item('applied', 'pattern')];

  it('상태를 골라도 다른 상태의 개수는 그대로다', () => {
    const { rows, counts } = improvementView(items, { status: 'applied', target_type: '' });
    assert.deepEqual(rows, [items[2]]);
    assert.deepEqual(counts, { proposed: 2, approved: 0, applied: 1, verified: 0 });
  });

  it('대상을 고르면 그 대상 안에서 센다', () => {
    const { rows, counts } = improvementView(items, { status: '', target_type: 'pattern' });
    assert.deepEqual(rows, [items[0], items[2]]);
    assert.deepEqual(counts, { proposed: 1, approved: 0, applied: 1, verified: 0 });
  });
});
