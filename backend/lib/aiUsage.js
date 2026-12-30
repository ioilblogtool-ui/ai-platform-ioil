// AI 사용 기록의 기능 목록과 월별 집계 (DB를 부르지 않는 순수 로직). 저장은 aiUsageLog.js가 한다.
const { costUsd } = require('./claudeModels');

// Claude를 부르는 기능. 문서 생성은 generation_jobs.job_type과 같은 값을 쓴다
const AI_FEATURES = {
  chat: '채팅',
  idea_expand: '아이디어 확장',
  plan_gen: 'Plan 생성',
  design_gen: 'Design 생성',
  dev_request_gen: 'Dev Request 생성',
  similarity_check: '유사도 확인',
  auto_ideas: '자동 아이디어 (직접 실행)',
  auto_ideas_scheduled: '자동 아이디어 (매일 예약)',
  my_ai_report: '나만의 AI 리포트',
  quick_entry: '나만의 AI 통합 입력',
  career_log: '커리어 업무 기록 정리',
  career_skills: '커리어 역량 추천',
  career_document: '커리어 문서 소개 글',
  aa_intake: 'AA 요구사항 자료 분석',
  aa_assist: 'AA 내부 구성 제안',
};

// 달은 한국 시간으로 나눈다 (서버는 UTC로 돈다)
const KST_MS = 9 * 60 * 60 * 1000;
const toKstMonth = (date) => new Date(new Date(date).getTime() + KST_MS).toISOString().slice(0, 7);

/** 이번 달을 포함해 최근 count개월이 시작하는 시각 (ISO) */
function monthsAgoStart(count, now = new Date()) {
  const [year, month] = toKstMonth(now).split('-').map(Number);
  return new Date(Date.UTC(year, month - count, 1) - KST_MS).toISOString();
}

function total(rows) {
  const costs = rows.map((r) => costUsd(r.model, r.input_tokens, r.output_tokens));
  const known = costs.filter((c) => c !== null);
  return {
    calls: rows.length,
    input_tokens: rows.reduce((sum, r) => sum + r.input_tokens, 0),
    output_tokens: rows.reduce((sum, r) => sum + r.output_tokens, 0),
    // 단가를 아는 호출만 더한다. 하나도 없으면 0이 아니라 null (모름)
    cost_usd: known.length ? Math.round(known.reduce((sum, c) => sum + c, 0) * 1e6) / 1e6 : null,
    unpriced_calls: costs.length - known.length,
  };
}

const groupBy = (rows, keyOf) => [...Map.groupBy(rows, keyOf)];
const byCost = (a, b) => (b.cost_usd ?? -1) - (a.cost_usd ?? -1) || b.calls - a.calls;

/** 사용 기록 → 최근 달부터 [{ month, ...합계, features, models }] */
function summarizeUsage(rows) {
  return groupBy(rows, (r) => toKstMonth(r.created_at))
    .sort(([a], [b]) => (a < b ? 1 : -1))
    .map(([month, inMonth]) => ({
      month,
      ...total(inMonth),
      features: groupBy(inMonth, (r) => r.feature)
        .map(([feature, list]) => ({ feature, label: AI_FEATURES[feature] ?? feature, ...total(list) })).sort(byCost),
      models: groupBy(inMonth, (r) => r.model).map(([model, list]) => ({ model, ...total(list) })).sort(byCost),
    }));
}

module.exports = { AI_FEATURES, monthsAgoStart, summarizeUsage, toKstMonth };
