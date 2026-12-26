// 기술 현황: 내 프로젝트들의 제품·버전과 지원 종료일 확인 기록. 프로젝트가 아니라 사용자에게 속한다.
const express = require('express');
const db = require('../../lib/supabase');
const { readAll } = require('../../lib/readAll');
const { requireAuth } = require('../../middleware/auth');
const { sendError, wrap, UUID_RE } = require('../../lib/aa/errors');
const { scanForSecrets } = require('../../lib/aa/sensitive-scan');
const { techRows, SOURCES } = require('../../lib/aa/tech-stack');
const { parseLifecycle, serializeLifecycle, readReleases } = require('../../lib/aa/tech-lifecycle');

const router = express.Router();
router.use(requireAuth);

const MODELS_AT_ONCE = 10; // 모델 하나가 1MB까지 커질 수 있어 나눠 읽는다
const CACHE_MS = 12 * 3600 * 1000;
const cache = new Map(); // 제품 이름 → { at, data }. 제품 목록에 있는 이름만 들어와 크기가 정해져 있다
const CHANGED = '다른 곳에서 먼저 바뀌었습니다. 새로 불러온 뒤 다시 시도하세요.';

router.get('/', wrap(async (req, res) => {
  const mine = (table, columns) => db.from(table).select(columns).eq('user_id', req.user.id);
  const [projects, lifecycles] = await Promise.all([
    readAll(() => mine('aa_projects', 'id, name').eq('status', 'active')),
    readAll(() => mine('aa_tech_lifecycles', '*')),
  ]);
  projects.sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  const models = new Map();
  for (let i = 0; i < projects.length; i += MODELS_AT_ONCE) {
    const { data, error } = await mine('aa_architecture_drafts', 'project_id, model').in('project_id', projects.slice(i, i + MODELS_AT_ONCE).map((p) => p.id));
    if (error) throw error;
    for (const d of data) models.set(d.project_id, d.model);
  }
  res.json({ data: { projects, rows: techRows(projects.map((p) => ({ id: p.id, model: models.get(p.id) })), lifecycles.map(serializeLifecycle)) } });
}));

// 날짜 후보. 목록에 정해 둔 제품 이름만 보내고, 설계 내용이나 버전은 보내지 않는다
router.get('/releases/:source', wrap(async (req, res) => {
  const { source } = req.params;
  if (!SOURCES.has(source)) return sendError(res, 404, 'NOT_FOUND', '날짜 후보를 찾을 수 없는 제품입니다.');
  const saved = cache.get(source);
  if (saved && Date.now() - saved.at < CACHE_MS) return res.json({ data: saved.data });
  let data = null;
  try {
    const r = await fetch(`https://endoflife.date/api/v1/products/${source}/`, { signal: AbortSignal.timeout(8000) });
    if (r.ok) data = readReleases(await r.json(), source);
  } catch (err) { console.error('[aa] endoflife.date', source, err.name); }
  // 바깥 서비스의 문제라 서버 오류(5xx)로 알리지 않는다
  if (!data) return sendError(res, 424, 'SOURCE_UNAVAILABLE', 'endoflife.date에서 날짜를 가져오지 못했습니다. 잠시 뒤 다시 시도하거나 공식 문서를 보고 직접 적어 주세요.');
  cache.set(source, { at: Date.now(), data });
  res.json({ data });
}));

// { productKey, productName, version, …, updatedAt } — updatedAt은 화면이 읽은 값, 처음 저장이면 null
router.put('/lifecycles', wrap(async (req, res) => {
  const { row, error: problem } = parseLifecycle(req.body);
  if (problem) return sendError(res, 400, 'VALIDATION_FAILED', problem.message, [problem]);
  const hits = scanForSecrets(row);
  if (hits.length) return sendError(res, 400, 'SENSITIVE_DATA_DETECTED', '키·토큰으로 보이는 값이 있어 저장하지 않았습니다.', hits);
  const { updatedAt = null } = req.body;
  if (updatedAt !== null && (typeof updatedAt !== 'string' || Number.isNaN(Date.parse(updatedAt)))) return sendError(res, 400, 'VALIDATION_FAILED', '수정 시각(updatedAt)이 올바르지 않습니다.');
  const { data, error } = updatedAt === null
    ? await db.from('aa_tech_lifecycles').insert({ ...row, user_id: req.user.id }).select('*').single()
    : await db.from('aa_tech_lifecycles').update(row).eq('user_id', req.user.id)
      .eq('product_key', row.product_key).eq('version', row.version).eq('updated_at', updatedAt).select('*').maybeSingle();
  if (error?.code === '23505' || (!error && !data)) return sendError(res, 409, 'LIFECYCLE_CHANGED', CHANGED);
  if (error) throw error;
  res.json({ data: serializeLifecycle(data) });
}));

router.delete('/lifecycles/:id', wrap(async (req, res) => {
  const { id } = req.params;
  const { data, error } = UUID_RE.test(id)
    ? await db.from('aa_tech_lifecycles').delete().eq('id', id).eq('user_id', req.user.id).select('id').maybeSingle()
    : { data: null };
  if (error) throw error;
  if (!data) return sendError(res, 404, 'NOT_FOUND', '확인 기록을 찾을 수 없습니다.');
  res.status(204).end();
}));

module.exports = router;
