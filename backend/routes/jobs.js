const express = require('express');
const supabase = require('../lib/supabase');
const { requireAuth } = require('../middleware/auth');
const { aiRateLimit } = require('../middleware/aiRateLimit');
const { logActivity } = require('../lib/activity');
const { expireStaleJobs } = require('../lib/generationJobs');
const { retryGenerationJob } = require('./generate');

const router = express.Router();

// 조회·재시도 전에 끊긴 작업부터 실패로 바꾼다. 그래야 화면에 재시도 버튼이 나타난다
async function expireStale(req, res, next) {
  await expireStaleJobs(req.user.id);
  next();
}

// GET /api/jobs?status=&content_item_id=&limit=
router.get('/', requireAuth, expireStale, async (req, res) => {
  const { status, content_item_id, limit = 50, offset = 0 } = req.query;

  let query = supabase
    .from('generation_jobs')
    .select('*, content_items(title, content_type)', { count: 'exact' })
    .eq('user_id', req.user.id)
    .order('created_at', { ascending: false })
    .range(Number(offset), Number(offset) + Number(limit) - 1);

  if (status)          query = query.eq('status', status);
  if (content_item_id) query = query.eq('content_item_id', content_item_id);

  const { data, error, count } = await query;
  if (error) return res.status(500).json({ error: error.message });
  res.json({ data, total: count });
});

const JOB_STATUSES = ['queued', 'running', 'done', 'failed', 'skipped'];

// GET /api/jobs/stats — 상태별 전체 개수 (목록의 필터·limit과 무관). '/:id'보다 먼저 둔다
router.get('/stats', requireAuth, expireStale, async (req, res) => {
  const results = await Promise.all(JOB_STATUSES.map(status => supabase
    .from('generation_jobs')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', req.user.id)
    .eq('status', status)));

  const failed = results.find(r => r.error);
  if (failed) return res.status(500).json({ error: failed.error.message });
  res.json(Object.fromEntries(JOB_STATUSES.map((status, i) => [status, results[i].count ?? 0])));
});

// GET /api/jobs/:id
router.get('/:id', requireAuth, expireStale, async (req, res) => {
  const { data, error } = await supabase
    .from('generation_jobs')
    .select('*, content_items(title, content_type, category)')
    .eq('id', req.params.id)
    .eq('user_id', req.user.id)
    .single();

  if (error || !data) return res.status(404).json({ error: 'Job을 찾을 수 없습니다.' });
  res.json(data);
});

// POST /api/jobs/:id/skip — 실패/Queued job 스킵 처리
router.post('/:id/skip', requireAuth, expireStale, async (req, res) => {
  const { data: job } = await supabase
    .from('generation_jobs')
    .select('*')
    .eq('id', req.params.id)
    .eq('user_id', req.user.id)
    .single();

  if (!job) return res.status(404).json({ error: 'Job을 찾을 수 없습니다.' });
  if (!['failed', 'queued'].includes(job.status)) {
    return res.status(400).json({ error: 'Failed 또는 Queued 상태만 스킵할 수 있습니다.' });
  }

  // 조회 뒤 재시도 등으로 상태가 바뀌었으면 덮어쓰지 않는다
  const { data: updated, error: updateError } = await supabase
    .from('generation_jobs')
    .update({ status: 'skipped' })
    .eq('id', req.params.id)
    .eq('user_id', req.user.id)
    .in('status', ['failed', 'queued'])
    .select('id');

  if (updateError) {
    return res.status(500).json({ error: updateError.message });
  }
  if (!updated?.length) {
    return res.status(409).json({ error: '그사이 Job 상태가 바뀌었습니다. 새로고침 후 다시 시도하세요.' });
  }

  res.json({ success: true });
});

// POST /api/jobs/:id/retry — 실패한 job 재시도
router.post('/:id/retry', requireAuth, expireStale, aiRateLimit, async (req, res) => {
  const { data: job } = await supabase
    .from('generation_jobs')
    .select('*')
    .eq('id', req.params.id)
    .eq('user_id', req.user.id)
    .single();

  if (!job) return res.status(404).json({ error: 'Job을 찾을 수 없습니다.' });
  if (job.status !== 'failed') {
    return res.status(400).json({ error: '실패 상태의 Job만 재시도할 수 있습니다.' });
  }

  // 같은 job 레코드를 queued로 되돌리고 백그라운드에서 다시 생성
  let started;
  try {
    started = await retryGenerationJob(job);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
  if (started === 'conflict') {
    return res.status(409).json({ error: '이미 재시도 중이거나 작업 상태가 바뀌었습니다. 새로고침 후 확인하세요.' });
  }
  if (started !== 'started') {
    return res.status(400).json({ error: '이 Job은 재시도할 수 없습니다. 콘텐츠가 삭제됐거나 지원하지 않는 작업 유형입니다.' });
  }

  await logActivity({
    content_item_id: job.content_item_id,
    user_id: req.user.id,
    event_type: 'job_retried',
    description: `${job.job_type} 재시도`,
    metadata: { job_id: job.id },
  });

  res.json({ success: true, job_id: job.id, job_type: job.job_type, content_item_id: job.content_item_id });
});

module.exports = router;
