// 나만의 AI 콘텐츠 스튜디오: 브랜드, 소재함, 지금 수집
const express = require('express');
const supabase = require('../../lib/supabase');
const { readAll } = require('../../lib/readAll');
const { requireAuth } = require('../../middleware/auth');
const { StudioError, newBrand, brandPatch, newTopic, topicPatch } = require('../../lib/studio/rules');
const { DEFAULTS } = require('../../lib/studio/sources');
const { collectInBackground, isRunning, isTooSoon } = require('../../lib/studio/collect');

const router = express.Router();

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DUPLICATE = '23505';
const BRAND_COLUMNS = ['id', 'name', 'tagline', 'stage', 'colors', 'rules', 'channels', 'keywords', 'youtube', 'auto_collect', 'source_results', 'last_try_at', 'last_success_at', 'created_at'];
const TOPIC_COLUMNS = ['id', 'brand_id', 'origin', 'source', 'title', 'url', 'popularity', 'popularity_unit', 'published_at', 'score', 'status', 'note', 'plan', 'first_seen_at'];
const only = (columns) => (row) => Object.fromEntries(columns.map((c) => [c, row[c] ?? null]));
const toBrand = (row) => ({ ...only(BRAND_COLUMNS)(row), running: isRunning(row.id) });
const toTopic = only(TOPIC_COLUMNS);

// 입력 오류만 여기서 답한다. 나머지 예외는 app.js의 오류 처리로 간다
const checked = (handler) => async (req, res) => {
  try {
    await handler(req, res);
  } catch (err) {
    if (err instanceof StudioError) return res.status(400).json({ error: err.message, code: 'VALIDATION_FAILED' });
    throw err;
  }
};
const notFound = (res, what) => res.status(404).json({ error: `${what} 찾을 수 없습니다.`, code: 'NOT_FOUND' });
const duplicate = (res, message) => res.status(409).json({ error: message, code: 'DUPLICATE' });

async function findBrand(userId, id) {
  if (typeof id !== 'string' || !UUID_RE.test(id)) return null;
  const { data, error } = await supabase.from('studio_brands').select('*').eq('id', id).eq('user_id', userId).maybeSingle();
  if (error) throw error;
  return data;
}

// GET /api/my-ai/content → 브랜드와 소재 전체 (화면에서 바로 거른다)
router.get('/', requireAuth, async (req, res) => {
  const mine = (table, columns) => readAll(() => supabase.from(table).select(columns.join(', ')).eq('user_id', req.user.id));
  const [brands, topics] = await Promise.all([mine('studio_brands', BRAND_COLUMNS), mine('studio_topics', TOPIC_COLUMNS)]);
  brands.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  res.json({ data: { brands: brands.map(toBrand), topics: topics.map(toTopic), defaults: DEFAULTS } });
});

// POST /api/my-ai/content/brands
router.post('/brands', requireAuth, checked(async (req, res) => {
  const { data, error } = await supabase.from('studio_brands').insert({ ...newBrand(req.body), user_id: req.user.id }).select().single();
  if (error?.code === DUPLICATE) return duplicate(res, '같은 이름의 브랜드가 있습니다.');
  if (error) throw error;
  res.status(201).json({ data: toBrand(data) });
}));

// PATCH /api/my-ai/content/brands/:id
router.patch('/brands/:id', requireAuth, checked(async (req, res) => {
  const patch = brandPatch(req.body);
  if (!UUID_RE.test(req.params.id)) return notFound(res, '브랜드를');
  const { data, error } = await supabase.from('studio_brands').update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', req.params.id).eq('user_id', req.user.id).select().maybeSingle();
  if (error?.code === DUPLICATE) return duplicate(res, '같은 이름의 브랜드가 있습니다.');
  if (error) throw error;
  if (!data) return notFound(res, '브랜드를');
  res.json({ data: toBrand(data) });
}));

// DELETE /api/my-ai/content/brands/:id → 그 브랜드의 소재도 함께 지워진다
router.delete('/brands/:id', requireAuth, async (req, res) => {
  const brand = await findBrand(req.user.id, req.params.id);
  if (!brand) return notFound(res, '브랜드를');
  if (isRunning(brand.id)) return res.status(409).json({ error: '수집이 끝난 뒤에 지울 수 있습니다.', code: 'ALREADY_RUNNING' });
  const { error } = await supabase.from('studio_brands').delete().eq('id', brand.id).eq('user_id', req.user.id);
  if (error) throw error;
  res.json({ data: { id: brand.id } });
});

// POST /api/my-ai/content/brands/:id/collect → 뒤에서 수집을 시작한다
router.post('/brands/:id/collect', requireAuth, async (req, res) => {
  const brand = await findBrand(req.user.id, req.params.id);
  if (!brand) return notFound(res, '브랜드를');
  if (isRunning(brand.id)) return res.status(409).json({ error: '이미 수집하고 있습니다.', code: 'ALREADY_RUNNING' });
  if (isTooSoon(brand)) return res.status(429).json({ error: '방금 수집했습니다. 5분 뒤에 다시 시도해 주세요.', code: 'TOO_SOON' });
  void collectInBackground(brand);
  res.status(202).json({ data: { running: true } });
});

// POST /api/my-ai/content/topics { brand_id, title, url?, source?, note?, plan? }
router.post('/topics', requireAuth, checked(async (req, res) => {
  const topic = newTopic(req.body);
  const brand = await findBrand(req.user.id, req.body.brand_id);
  if (!brand) return notFound(res, '브랜드를');
  const sameUrl = () => duplicate(res, '같은 주소의 소재가 이미 있습니다. 소재함이나 트렌드 발굴에서 찾아보세요.');
  if (topic.url_key) {
    const { data: found, error } = await supabase.from('studio_topics').select('id').eq('brand_id', brand.id).eq('url_key', topic.url_key).maybeSingle();
    if (error) throw error;
    if (found) return sameUrl();
  }
  const now = new Date().toISOString();
  const { data, error } = await supabase.from('studio_topics').insert({ ...topic, user_id: req.user.id, brand_id: brand.id, first_seen_at: now, last_seen_at: now }).select().single();
  if (error?.code === DUPLICATE) return sameUrl();
  if (error) throw error;
  res.status(201).json({ data: toTopic(data) });
}));

// PATCH /api/my-ai/content/topics/:id { status?, note?, plan? }
router.patch('/topics/:id', requireAuth, checked(async (req, res) => {
  const patch = topicPatch(req.body);
  if (!UUID_RE.test(req.params.id)) return notFound(res, '소재를');
  const { data, error } = await supabase.from('studio_topics').update(patch).eq('id', req.params.id).eq('user_id', req.user.id).select().maybeSingle();
  if (error) throw error;
  if (!data) return notFound(res, '소재를');
  res.json({ data: toTopic(data) });
}));

// DELETE /api/my-ai/content/topics/:id → 직접 넣은 소재만. 모은 소재는 지우면 다시 들어오므로 '버림'으로 둔다
router.delete('/topics/:id', requireAuth, async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return notFound(res, '소재를');
  const mine = (q) => q.eq('id', req.params.id).eq('user_id', req.user.id).eq('origin', 'manual');
  const { data, error } = await mine(supabase.from('studio_topics').select('id')).maybeSingle();
  if (error) throw error;
  if (!data) return notFound(res, '직접 넣은 소재를');
  const { error: failed } = await mine(supabase.from('studio_topics').delete());
  if (failed) throw failed;
  res.json({ data: { id: data.id } });
});

module.exports = router;
