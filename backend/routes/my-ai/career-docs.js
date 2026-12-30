// 나만의 AI 커리어 문서: 저장한 문서, 공고에 맞는 프로젝트, AI 소개 글. AI는 소개 글만 쓰고 그 결과는 저장하지 않는다
const express = require('express');
const supabase = require('../../lib/supabase');
const { requireAuth } = require('../../middleware/auth');
const { aiRateLimit } = require('../../middleware/aiRateLimit');
const { readAll } = require('../../lib/readAll');
const { answerForm } = require('../../lib/answerForm');
const { CAREER_MODEL } = require('../../lib/claudeModels');
const { kstDate } = require('../../lib/kst');
const { CareerError } = require('../../lib/careerRules');
const docs = require('../../lib/careerDocs');

const router = express.Router();

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LIST = 'id, kind, title, created_at, updated_at';
const FULL = `${LIST}, content, settings`;
const PROJECT = 'id, name, public_name, role, start_month, end_month, overview, duties, outcomes, techs, category, scope, own_techs, decisions, problems';

function check({ data, error }) {
  if (error) throw error;
  return data;
}
const notFound = (res) => res.status(404).json({ error: '문서를 찾을 수 없습니다.' });
/** 입력 오류는 400으로, 나머지는 공통 에러 처리로 */
const handle = (run) => async (req, res) => {
  try {
    await run(req, res);
  } catch (err) {
    if (!(err instanceof CareerError)) throw err;
    res.status(400).json({ error: err.message });
  }
};
const mine = (table, columns, userId) => readAll(() => supabase.from(table).select(columns).eq('user_id', userId));

router.param('id', (req, res, next, id) => (UUID_RE.test(id) ? next() : notFound(res)));

// GET /api/my-ai/career/documents → 문서 목록. 글은 싣지 않는다
router.get('/', requireAuth, async (req, res) => {
  const list = await mine('career_documents', LIST, req.user.id);
  res.json({ data: list.sort((a, b) => b.updated_at.localeCompare(a.updated_at)) });
});

// GET /api/my-ai/career/documents/jobs → 견줄 공고와, 공고가 바라는 단어가 나오는 내 프로젝트
router.get('/jobs', requireAuth, async (req, res) => {
  const [jobs, projects] = await Promise.all([
    mine('recruit_jobs', 'id, company, title, mark, deadline, closed_at, judgement', req.user.id), mine('career_projects', PROJECT, req.user.id),
  ]);
  res.json({ data: docs.jobMatches({ jobs, projects, today: kstDate() }) });
});

// POST /api/my-ai/career/documents/intro { kind, settings } → 소개 글 후보와 근거. 저장하지 않는다
router.post('/intro', requireAuth, aiRateLimit, handle(async (req, res) => {
  const userId = req.user.id;
  const { kind } = req.body ?? {};
  if (!docs.KINDS.includes(kind)) throw new CareerError('문서 종류를 골라 주세요.');
  const settings = docs.readSettings(req.body.settings);
  const [projects, employments, credentials, logs, job] = await Promise.all([
    mine('career_projects', PROJECT, userId), mine('career_employments', 'id, company', userId), mine('career_credentials', 'id, kind, name', userId),
    readAll(() => supabase.from('user_module_records').select('id, record_type, data, recorded_at').eq('user_id', userId).eq('module_key', 'career').order('recorded_at', { ascending: false })),
    settings.job_id ? supabase.from('recruit_jobs').select('id, judgement').eq('id', settings.job_id).eq('user_id', userId).maybeSingle().then(check) : null,
  ]);
  const input = docs.introPrompt({ kind, settings, projects, employments, credentials, logs, job });
  if (!input.refs.size) return res.status(422).json({ error: kind === 'review' ? '이 기간에 업무 기록이 없습니다.' : '프로젝트를 하나 이상 골라 주세요.' });
  await answerForm(res, {
    where: '커리어 문서 소개 글',
    ask: { userId, feature: 'career_document', model: CAREER_MODEL, effort: 'low', maxTokens: 6000, system: docs.systemFor(kind), prompt: input.prompt, schema: docs.SCHEMA },
    toData: (raw) => docs.cleanIntro(raw, input),
  });
}));

router.get('/:id', requireAuth, async (req, res) => {
  const data = check(await supabase.from('career_documents').select(FULL).eq('id', req.params.id).eq('user_id', req.user.id).maybeSingle());
  if (!data) return notFound(res);
  res.json({ data });
});

router.post('/', requireAuth, handle(async (req, res) => {
  const fields = docs.readDocument(req.body);
  const data = check(await supabase.from('career_documents').insert({ ...fields, user_id: req.user.id }).select(FULL).single());
  res.status(201).json({ data });
}));

router.patch('/:id', requireAuth, handle(async (req, res) => {
  const fields = docs.readDocument(req.body, { partial: true });
  const data = check(await supabase.from('career_documents').update({ ...fields, updated_at: new Date().toISOString() })
    .eq('id', req.params.id).eq('user_id', req.user.id).select(FULL).maybeSingle());
  if (!data) return notFound(res);
  res.json({ data });
}));

router.delete('/:id', requireAuth, async (req, res) => {
  const found = check(await supabase.from('career_documents').select('id').eq('id', req.params.id).eq('user_id', req.user.id).maybeSingle());
  if (!found) return notFound(res);
  check(await supabase.from('career_documents').delete().eq('id', found.id).eq('user_id', req.user.id));
  res.json({ success: true });
});

module.exports = router;
