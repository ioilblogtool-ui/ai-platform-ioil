// 나만의 AI 채용: 수집한 공고 조회, 관심·숨김 표시, 관심 조건, 지금 수집
const express = require('express');
const supabase = require('../../lib/supabase');
const { requireAuth } = require('../../middleware/auth');
const { collectInBackground, fetchAllJobs, isRunning, isEnabled } = require('../../lib/recruit/collect');
const { errorKind } = require('../../lib/errorAlert');
const { normalizeCriteria, CriteriaError } = require('../../lib/recruit/criteria');

const router = express.Router();

const MARKS = ['interest', 'applied', 'hidden'];
const COOLDOWN_MS = 10 * 60 * 1000; // 채용 사이트를 자주 부르지 않게
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const JOB_COLUMNS = 'id, source_key, company, title, category, location, employment, career, min_years, max_years, deadline, url, mark, judgement, changes, first_seen_at, last_seen_at, closed_at';
const pick = (row) => {
  const job = Object.fromEntries(JOB_COLUMNS.split(', ').map((c) => [c, row[c] ?? null]));
  // 요구 역량은 커리어의 공고 비교만 쓴다. 공고 전체를 보내는 이 응답에는 넣지 않는다
  if (job.judgement) job.judgement = { ...job.judgement, needs: undefined };
  return job;
};

// Express 4는 async 핸들러의 예외를 넘기지 않으므로 직접 잡는다
const wrap = (handler) => async (req, res) => {
  try {
    await handler(req, res);
  } catch (err) {
    if (res.headersSent) return;
    if (err instanceof CriteriaError) return res.status(400).json({ error: err.message, code: 'VALIDATION_FAILED' });
    res.locals.errorKind = errorKind(err);
    res.status(500).json({ error: err.message });
  }
};

async function loadSources(userId) {
  const { data, error } = await supabase.from('recruit_sources')
    .select('source_key, name, page_url, last_try_at, last_success_at, error, warning, item_count').eq('user_id', userId).order('source_key');
  if (error) throw error;
  return data;
}
async function loadSettings(userId) {
  const { data, error } = await supabase.from('recruit_settings').select('criteria, updated_at').eq('user_id', userId).maybeSingle();
  if (error) throw error;
  return data;
}
const statusOf = (userId, sources) => ({ sources, running: isRunning(userId), enabled: isEnabled(userId) });

// GET /api/my-ai/recruit → 공고 전체(화면에서 바로 검색한다) + 수집 상태
router.get('/', requireAuth, wrap(async (req, res) => {
  const [jobs, sources, settings] = await Promise.all([fetchAllJobs(req.user.id, JOB_COLUMNS), loadSources(req.user.id), loadSettings(req.user.id)]);
  const criteria = settings?.criteria;
  res.json({ data: { jobs: jobs.map(pick), ...statusOf(req.user.id, sources), hasCriteria: !!criteria?.fields?.length, links: criteria?.links ?? [] } });
}));

// GET /api/my-ai/recruit/status → 수집이 끝났는지 확인용
router.get('/status', requireAuth, wrap(async (req, res) => {
  res.json({ data: statusOf(req.user.id, await loadSources(req.user.id)) });
}));

// POST /api/my-ai/recruit/collect → 뒤에서 수집을 시작한다
router.post('/collect', requireAuth, wrap(async (req, res) => {
  const userId = req.user.id;
  if (!isEnabled(userId)) return res.status(403).json({ error: '이 계정은 채용 공고 수집이 켜져 있지 않습니다.', code: 'RECRUIT_DISABLED' });
  if (isRunning(userId)) return res.status(409).json({ error: '이미 수집하고 있습니다.', code: 'ALREADY_RUNNING' });
  const [sources, settings] = await Promise.all([loadSources(userId), loadSettings(userId)]);
  const lastTry = Math.max(0, ...sources.map((s) => Date.parse(s.last_try_at) || 0));
  const criteriaChanged = settings && Date.parse(settings.updated_at) > lastTry; // 조건을 바꿨으면 바로 다시 판단할 수 있게
  if (!criteriaChanged && Date.now() - lastTry < COOLDOWN_MS) {
    return res.status(429).json({ error: '방금 수집했습니다. 10분 뒤에 다시 시도해 주세요.', code: 'TOO_SOON' });
  }
  collectInBackground(userId);
  res.status(202).json({ data: { running: true } });
}));

// PATCH /api/my-ai/recruit/jobs/:id { mark: 'interest' | 'applied' | 'hidden' | null }
router.patch('/jobs/:id', requireAuth, wrap(async (req, res) => {
  const mark = req.body?.mark;
  if (mark !== null && !MARKS.includes(mark)) return res.status(400).json({ error: '표시 값이 올바르지 않습니다.', code: 'VALIDATION_FAILED' });
  const notFound = () => res.status(404).json({ error: '공고를 찾을 수 없습니다.', code: 'NOT_FOUND' });
  if (!UUID_RE.test(req.params.id)) return notFound();
  const { data, error } = await supabase.from('recruit_jobs').update({ mark })
    .eq('id', req.params.id).eq('user_id', req.user.id).select('id, mark').maybeSingle();
  if (error) throw error;
  if (!data) return notFound();
  res.json({ data: { id: data.id, mark: data.mark } });
}));

// GET /api/my-ai/recruit/settings
router.get('/settings', requireAuth, wrap(async (req, res) => {
  const settings = await loadSettings(req.user.id);
  res.json({ data: { criteria: normalizeCriteria(settings?.criteria ?? {}), saved: !!settings } });
}));

// PUT /api/my-ai/recruit/settings { criteria } → 전체 교체. 점수는 다음 수집에서 다시 매긴다
router.put('/settings', requireAuth, wrap(async (req, res) => {
  const criteria = normalizeCriteria(req.body?.criteria);
  const { error } = await supabase.from('recruit_settings')
    .upsert({ user_id: req.user.id, criteria, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
  if (error) throw error;
  res.json({ data: { criteria, saved: true } });
}));

module.exports = router;
