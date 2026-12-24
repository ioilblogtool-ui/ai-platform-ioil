// Casebook 전체 요약 계산 (순수 함수 → test/casebookSummary.test.js)

/** 스텝별 시간. 소요 분을 적지 않은 기록은 평균에 넣지 않는다. 평균은 그 스텝에 시간을 적은 케이스당 분 */
function minutesByStep(events) {
  const steps = new Map();
  for (const e of events) {
    if (e.minutes === null || e.minutes === undefined) continue;
    const t = steps.get(e.step_code) || { cases: new Set(), event_count: 0, total_minutes: 0 };
    t.cases.add(e.case_id);
    t.event_count += 1;
    t.total_minutes += e.minutes;
    steps.set(e.step_code, t);
  }
  return [...steps].map(([step_code, t]) => ({
    step_code,
    case_count: t.cases.size,
    event_count: t.event_count,
    total_minutes: t.total_minutes,
    avg_minutes: Math.round(t.total_minutes / t.cases.size),
  }));
}

/** 시작 월별 케이스 수와 소요 분, 최근 달부터 */
function casesByMonth(cases, events) {
  const minutes = new Map();
  for (const e of events) minutes.set(e.case_id, (minutes.get(e.case_id) || 0) + (e.minutes || 0));
  const months = new Map();
  for (const c of cases) {
    const t = months.get(c.started_month) || { total: 0, real: 0, pilot: 0, test: 0, total_minutes: 0 };
    t.total += 1;
    t[c.kind] += 1;
    t.total_minutes += minutes.get(c.id) || 0;
    months.set(c.started_month, t);
  }
  return [...months].map(([month, t]) => ({ month, ...t })).sort((a, b) => b.month.localeCompare(a.month));
}

/** cases: 요약할 케이스, events: 사용자의 전체 이벤트 (요약 대상이 아닌 케이스의 것은 뺀다) */
function summarize(cases, events) {
  const ids = new Set(cases.map(c => c.id));
  const own = events.filter(e => ids.has(e.case_id));
  return { case_count: cases.length, steps: minutesByStep(own), months: casesByMonth(cases, own) };
}

module.exports = { summarize };
