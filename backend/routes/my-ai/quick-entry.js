// 나만의 AI 통합 입력 (/api/my-ai/quick-entry). 적은 글을 기록 후보로 나눠 돌려주기만 한다.
// 저장은 화면에서 확인한 뒤 가계부·육아·기록 API로 한다. 적은 글과 AI 응답은 저장하지도 로그에 남기지도 않는다.
const express = require('express');
const supabase = require('../../lib/supabase');
const { ENTRY_MODEL } = require('../../lib/claudeModels');
const { requireAuth } = require('../../middleware/auth');
const { aiRateLimit } = require('../../middleware/aiRateLimit');
const { answerForm } = require('../../lib/answerForm');
const { kstDate } = require('../../lib/kst');
const { MODULES, MAX_TEXT, EXPENSE_CATEGORIES, INCOME_CATEGORIES, schemaFor, buildSystem, cleanEntries, mergeNames } = require('../../lib/quickEntry');

const router = express.Router();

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

  await answerForm(res, {
    where: '나만의 AI 통합 입력',
    ask: { userId: req.user.id, feature: 'quick_entry', model: ENTRY_MODEL, effort: 'low', maxTokens: 8000, system: buildSystem(context), prompt: text, schema: schemaFor(modules) },
    toData: (raw) => ({ ...cleanEntries(raw, text, context), ...names }),
  });
});

module.exports = router;
