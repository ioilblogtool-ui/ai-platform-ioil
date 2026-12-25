// 통합 홈(/portal)의 '오늘 확인할 것'을 고르는 규칙. DB를 부르지 않는 순수 함수 (조회는 routes/home.js)
const { statusAfterApproval } = require('./contentStatus');

const MAX_ITEMS = 3;       // 종류마다 보여 줄 최대 개수. 나머지는 total로 알린다
const DEADLINE_DAYS = 3;   // 마감이 며칠 남았을 때부터 알릴지

const newest = (a, b) => String(b.at).localeCompare(String(a.at));
const kstDate = (time) => new Date(new Date(time).getTime() + 9 * 3600e3).toISOString().slice(0, 10);
const addDays = (date, days) => new Date(Date.parse(date) + days * 864e5).toISOString().slice(0, 10);
const group = (kind, items) => ({ kind, total: items.length, items: items.slice(0, MAX_ITEMS) });

/**
 * 아직 처리하지 않은 생성 실패. 같은 콘텐츠의 같은 작업은 한 번만 알리고,
 * 실패한 뒤 다시 만들었으면(진행 중 포함) 뺀다. 건너뛴 작업은 다시 만든 것이 아니므로 비교하지 않는다.
 */
function failedJobs(jobs) {
  const key = (j) => (j.content_item_id ? `${j.content_item_id}:${j.job_type}` : j.id);
  const latest = new Map();
  for (const j of jobs) {
    if (j.status === 'skipped') continue;
    const old = latest.get(key(j));
    if (!old || j.updated_at > old.updated_at) latest.set(key(j), j);
  }
  return group('job_failed', [...latest.values()]
    .filter((j) => j.status === 'failed' && j.content_items?.status !== 'archived')
    .map((j) => ({ id: j.id, title: j.content_items?.title ?? '', type: j.job_type, at: j.updated_at }))
    .sort(newest));
}

/** 승인을 기다리는 문서. 콘텐츠·종류마다 최신 문서만 보고, 콘텐츠가 이미 그 단계를 지났으면 뺀다 */
function pendingDocuments(documents) {
  const latest = new Map();
  for (const d of documents) {
    const key = `${d.content_item_id}:${d.doc_type}`;
    const old = latest.get(key);
    if (!old || d.updated_at > old.updated_at) latest.set(key, d);
  }
  return group('document_pending', [...latest.values()]
    .filter((d) => d.status !== 'approved' && d.content_items && statusAfterApproval(d.content_items.status, d.doc_type))
    .map((d) => ({ id: d.id, contentId: d.content_item_id, title: d.content_items.title, type: d.doc_type, at: d.updated_at }))
    .sort(newest));
}

/** 아직 지원할 수 있는 공고 (한국 날짜 기준) */
const isOpen = (job, now) => !job.closed_at && (!job.deadline || job.deadline >= kstDate(now));

/** 관심 표시한 공고 중 마감이 가까운 것 (한국 날짜 기준) */
function deadlineJobs(jobs, now) {
  const today = kstDate(now);
  const until = addDays(today, DEADLINE_DAYS);
  return group('recruit_deadline', jobs
    .filter((j) => isOpen(j, now) && j.deadline && j.deadline <= until)
    .map((j) => ({ id: j.id, title: `${j.company}: ${j.title}`, deadline: j.deadline, daysLeft: Math.round((Date.parse(j.deadline) - Date.parse(today)) / 864e5) }))
    .sort((a, b) => a.deadline.localeCompare(b.deadline)));
}

/**
 * 마지막으로 수집한 날에 새로 들어온 추천 공고. 여러 건이어도 한 줄로 묶는다.
 * @param initialSources 그날 처음 수집한 출처. 모든 공고가 새로 보이므로 뺀다
 */
function newRecommended(jobs, lastCollectedAt, initialSources, now) {
  const found = jobs.filter((j) => j.judgement?.verdict === '추천' && !j.mark && isOpen(j, now) && !initialSources.has(j.source_key));
  return { kind: 'recruit_new', total: found.length ? 1 : 0, items: found.length ? [{ count: found.length, at: lastCollectedAt }] : [] };
}

/** 승인했지만 반영하지 않은 개선. 메모 내용은 홈에 보이지 않게 개수만 준다 */
function approvedImprovements(rows) {
  const items = rows.map((r) => ({ at: r.updated_at })).sort(newest);
  return { kind: 'improvement_approved', total: items.length ? 1 : 0, items: items.length ? [{ count: items.length, at: items[0].at }] : [] };
}

/** 한국 날짜가 시작하는 시각 */
const kstDayStart = (time) => new Date(Date.parse(`${kstDate(time)}T00:00:00+09:00`)).toISOString();

module.exports = { MAX_ITEMS, failedJobs, pendingDocuments, deadlineJobs, newRecommended, approvedImprovements, isOpen, kstDayStart };
