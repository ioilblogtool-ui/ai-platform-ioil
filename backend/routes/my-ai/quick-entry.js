// 나만의 AI 통합 입력 (/api/my-ai/quick-entry). 적은 글을 기록 후보로 나눠 돌려주기만 한다.
// 저장은 화면에서 확인한 뒤 가계부·육아·기록 API로 한다. 적은 글과 AI 응답은 저장하지도 로그에 남기지도 않는다.
const express = require('express');
const supabase = require('../../lib/supabase');
const claude = require('../../lib/claude');
const { ENTRY_MODEL } = require('../../lib/claudeModels');
const { requireAuth } = require('../../middleware/auth');
const { aiRateLimit } = require('../../middleware/aiRateLimit');
const { alertError, errorKind } = require('../../lib/errorAlert');
const { kstDate } = require('../../lib/kst');
const { MODULES, MAX_TEXT, EXPENSE_CATEGORIES, INCOME_CATEGORIES, schemaFor, buildSystem, cleanEntries, mergeNames } = require('../../lib/quickEntry');

const router = express.Router();
const TIMEOUT_MS = 60_000;
const AI_ERRORS = {
  AI_REFUSED: 'AI가 이 글에는 답하지 않았습니다. 내용을 바꿔 다시 시도해 주세요.',
  AI_TRUNCATED: 'AI 답이 끝까지 만들어지지 않았습니다. 글을 나눠서 다시 시도해 주세요.',
  AI_EMPTY: 'AI 답이 비어 있습니다. 다시 시도해 주세요.',
};

/** 같은 이름으로 기록되도록 최근에 쓰던 카테고리·과목·아이 이름을 모은다 */
async function usedNames(userId, modules) {
  const read = async (module, query) => {
    if (!modules.includes(module)) return [];
    const { data, error } = await query().eq('user_id', userId).order('recorded_at', { ascending: false }).limit(300);
    if (error) throw error;
    return data;
  };
  const [budget, learning, parenting] = await Promise.all([
    read('budget', () => supabase.from('budget_records').select('record_type, category')),
    read('learning', () => supabase.from('user_module_records').select('data').eq('module_key', 'learning')),
    read('parenting', () => supabase.from('parenting_records').select('child_name')),
  ]);
  const categoriesOf = (type, defaults) => mergeNames(budget.filter((r) => r.record_type === type).map((r) => r.category), defaults);
  return {
    categories: { expense: categoriesOf('expense', EXPENSE_CATEGORIES), income: categoriesOf('income', INCOME_CATEGORIES) },
    subjects: mergeNames(learning.map((r) => r.data?.subject), [], 20),
    children: mergeNames(parenting.map((r) => r.child_name), []),
  };
}

// POST /api/my-ai/quick-entry/parse { text } → { data: { entries, skipped, more, categories, subjects, children } }
router.post('/parse', requireAuth, aiRateLimit, async (req, res) => {
  const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  if (!text) return res.status(400).json({ error: '기록할 내용을 적어 주세요.' });
  if (text.length > MAX_TEXT) return res.status(400).json({ error: `한 번에 ${MAX_TEXT.toLocaleString()}자까지 적을 수 있습니다.` });

  const { data: active, error } = await supabase.from('user_modules').select('module_key').eq('user_id', req.user.id).eq('is_active', true);
  if (error) throw error;
  const modules = MODULES.filter((m) => active.some((r) => r.module_key === m));
  if (!modules.length) return res.status(422).json({ error: '가계부·학습·건강·커리어·육아 중 켜 둔 모듈이 없습니다.' });

  const names = await usedNames(req.user.id, modules);
  const context = { modules, today: kstDate(), ...names };

  // 화면을 떠나면 답을 기다리지 않는다
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
  res.once('close', () => { if (!res.writableEnded) stop.abort(); });
  try {
    const { data: raw } = await claude.askClaudeJson({
      userId: req.user.id, feature: 'quick_entry', model: ENTRY_MODEL, effort: 'low', maxTokens: 8000,
      system: buildSystem(context), prompt: text, schema: schemaFor(modules), signal: stop.signal,
    });
    res.json({ data: { ...cleanEntries(raw, text, context), ...names } });
  } catch (err) {
    if (res.destroyed) return;
    // 바깥 서비스의 문제라 500으로 답하지 않는다. 적은 글이 섞일 수 있어 오류 종류만 남긴다
    console.error('[my-ai] quick-entry', errorKind(err));
    if (!AI_ERRORS[err.code] && !stop.signal.aborted) void alertError({ where: '나만의 AI 통합 입력', kind: errorKind(err) });
    res.status(424).json({ error: AI_ERRORS[err.code] ?? (stop.signal.aborted ? 'AI 답이 너무 오래 걸려 멈췄습니다. 다시 시도해 주세요.' : 'AI 답을 받지 못했습니다. 잠시 뒤 다시 시도해 주세요.') });
  } finally {
    clearTimeout(timer);
  }
});

module.exports = router;
