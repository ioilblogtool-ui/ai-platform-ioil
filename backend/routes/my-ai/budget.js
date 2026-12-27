const { createHash } = require('node:crypto');
const express = require('express');
const supabase = require('../../lib/supabase');
const { requireAuth } = require('../../middleware/auth');
const { monthRange } = require('../../lib/monthRange');
const { readAll } = require('../../lib/readAll');
const { kstDate } = require('../../lib/kst');
const { isAmount, shiftMonth, readGoal, monthTargets, yearProgress, composition, categoryStatus, insights } = require('../../lib/budgetPlan');

const router = express.Router();

// ─── 헬퍼 ─────────────────────────────────────────────────────────────────────

async function getMonthSummary(userId, year, month) {
  const { from, to } = monthRange(year, month);
  const data = await readAll(() => supabase
    .from('budget_records')
    .select('id, record_type, amount')
    .eq('user_id', userId)
    .gte('recorded_at', from)
    .lte('recorded_at', to));
  const income  = data.filter(r => r.record_type === 'income' ).reduce((s, r) => s + Number(r.amount), 0);
  const expense = data.filter(r => r.record_type === 'expense').reduce((s, r) => s + Number(r.amount), 0);
  return { income, expense, balance: income - expense };
}

/** 고정비 항목과 달로 정해지는 기록 id (UUID 모양). 동시에 두 번 적용해도 기본 키가 같아 한 번만 저장된다 */
function fixedRecordId(itemId, from) {
  const h = createHash('sha256').update(`budget-fixed:${itemId}:${from}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

// ─── 고정비 CRUD (순서 중요: /:id 보다 먼저 등록) ─────────────────────────────

// GET /api/my-ai/budget/fixed
router.get('/fixed', requireAuth, async (req, res) => {
  const { data, error } = await supabase
    .from('budget_fixed_items')
    .select('*')
    .eq('user_id', req.user.id)
    .order('sort_order')
    .order('created_at');
  if (error) return res.status(500).json({ error: error.message });
  res.json({ data });
});

// POST /api/my-ai/budget/fixed/apply — 이번 달 고정비 일괄 적용
router.post('/fixed/apply', requireAuth, async (req, res) => {
  const { year, month } = req.body;
  if (!year || !month) return res.status(400).json({ error: 'year, month는 필수입니다.' });

  const { from, to } = monthRange(year, month);

  const existing = await readAll(() => supabase
    .from('budget_records')
    .select('id, fixed_item_id')
    .eq('user_id', req.user.id)
    .gte('recorded_at', from)
    .lte('recorded_at', to)
    .not('fixed_item_id', 'is', null));

  const appliedIds = new Set(existing.map(r => r.fixed_item_id));

  const { data: fixedItems, error: fixedError } = await supabase
    .from('budget_fixed_items')
    .select('*')
    .eq('user_id', req.user.id)
    .eq('is_active', true);

  if (fixedError) return res.status(500).json({ error: fixedError.message });
  if (fixedItems.length === 0) {
    return res.status(400).json({ error: '적용할 고정비 항목이 없습니다.' });
  }

  const toInsert = fixedItems
    .filter(item => !appliedIds.has(item.id))
    .map(item => ({
      id:            fixedRecordId(item.id, from),
      user_id:       req.user.id,
      record_type:   item.record_type,
      category:      item.category,
      amount:        item.amount,
      memo:          item.memo,
      recorded_at:   from,
      fixed_item_id: item.id,
    }));

  if (toInsert.length === 0) {
    return res.json({ applied: 0, message: '이미 모든 고정비가 적용되어 있습니다.' });
  }

  const { data: inserted, error } = await supabase
    .from('budget_records')
    .upsert(toInsert, { onConflict: 'id', ignoreDuplicates: true })
    .select();

  if (error) return res.status(500).json({ error: error.message });
  res.json({ applied: inserted.length, data: inserted });
});

// POST /api/my-ai/budget/fixed
router.post('/fixed', requireAuth, async (req, res) => {
  const { category, subcategory, person, amount, memo, record_type, sort_order } = req.body;
  if (!category || amount === undefined || !memo) {
    return res.status(400).json({ error: 'category, amount, memo는 필수입니다.' });
  }
  const { data, error } = await supabase
    .from('budget_fixed_items')
    .insert({
      user_id: req.user.id,
      category,
      subcategory: subcategory || null,
      person:      person      || null,
      amount:      Number(amount),
      memo,
      record_type: record_type || 'expense',
      sort_order:  sort_order  || 0,
    })
    .select()
    .single();
  if (error) return res.status(500).json({ error: error.message });
  res.status(201).json({ data });
});

// PUT /api/my-ai/budget/fixed/:id
router.put('/fixed/:id', requireAuth, async (req, res) => {
  const fields = ['category', 'subcategory', 'person', 'amount', 'memo', 'record_type', 'sort_order', 'is_active'];
  const update = {};
  fields.forEach(f => { if (req.body[f] !== undefined) update[f] = req.body[f]; });
  if (update.amount !== undefined) update.amount = Number(update.amount);
  update.updated_at = new Date().toISOString();

  const { data, error } = await supabase
    .from('budget_fixed_items')
    .update(update)
    .eq('id', req.params.id)
    .eq('user_id', req.user.id)
    .select()
    .maybeSingle();
  if (error) return res.status(500).json({ error: error.message });
  if (!data) return res.status(404).json({ error: '고정 항목을 찾을 수 없습니다.' });
  res.json({ data });
});

// DELETE /api/my-ai/budget/fixed/:id
router.delete('/fixed/:id', requireAuth, async (req, res) => {
  const { error } = await supabase
    .from('budget_fixed_items')
    .delete()
    .eq('id', req.params.id)
    .eq('user_id', req.user.id);
  if (error) return res.status(500).json({ error: error.message });
  res.json({ success: true });
});

// ─── 저축 목표와 카테고리 예산 ────────────────────────────────────────────────

/** 오류면 던진다. 빈 값으로 계산한 숫자를 보이지 않기 위해서다 */
async function mustRead(buildQuery) {
  const { data, error } = await buildQuery();
  if (error) throw error;
  return data;
}

const readSavingsGoal = (userId, year) => mustRead(() => supabase
  .from('budget_savings_goals')
  .select('year, annual_amount, month_amounts')
  .eq('user_id', userId)
  .eq('year', year)
  .maybeSingle());

const readBudgets = (userId) => mustRead(() => supabase
  .from('budget_category_budgets')
  .select('category, amount')
  .eq('user_id', userId)
  .order('category'));

// GET /api/my-ai/budget/goal?year=
router.get('/goal', requireAuth, async (req, res) => {
  const goal = await readSavingsGoal(req.user.id, Number(req.query.year) || Number(kstDate().slice(0, 4)));
  res.json({ data: goal && { ...goal, targets: monthTargets(goal) } });
});

// PUT /api/my-ai/budget/goal — { year, annual_amount, month_amounts: { "1": 6000000 } }
router.put('/goal', requireAuth, async (req, res) => {
  const { goal, error: invalid } = readGoal(req.body);
  if (invalid) return res.status(400).json({ error: invalid });
  const { data, error } = await supabase
    .from('budget_savings_goals')
    .upsert({ user_id: req.user.id, ...goal, updated_at: new Date().toISOString() }, { onConflict: 'user_id,year' })
    .select('year, annual_amount, month_amounts')
    .single();
  if (error) return res.status(500).json({ error: error.message });
  res.json({ data: { ...data, targets: monthTargets(data) } });
});

// DELETE /api/my-ai/budget/goal/:year
router.delete('/goal/:year', requireAuth, async (req, res) => {
  const { error } = await supabase
    .from('budget_savings_goals')
    .delete()
    .eq('user_id', req.user.id)
    .eq('year', Number(req.params.year));
  if (error) return res.status(500).json({ error: error.message });
  res.json({ success: true });
});

// PUT /api/my-ai/budget/category-budgets — { items: [{ category, amount }] }. amount가 null이면 그 예산을 지운다
router.put('/category-budgets', requireAuth, async (req, res) => {
  const items = Array.isArray(req.body.items) ? req.body.items : [];
  const valid = items.length > 0 && items.length <= 100 && items.every((i) => i
    && typeof i.category === 'string' && i.category.trim() && i.category.trim().length <= 50
    && (i.amount === null || isAmount(i.amount)));
  const names = valid ? items.map((i) => i.category.trim()) : [];
  if (!valid || new Set(names).size !== names.length) return res.status(400).json({ error: '카테고리 예산을 올바르게 입력해주세요.' });

  const updated_at = new Date().toISOString();
  const saved = items.filter((i) => i.amount !== null).map((i) => ({ user_id: req.user.id, category: i.category.trim(), amount: i.amount, updated_at }));
  const removed = items.filter((i) => i.amount === null).map((i) => i.category.trim());
  if (saved.length) await mustRead(() => supabase.from('budget_category_budgets').upsert(saved, { onConflict: 'user_id,category' }));
  if (removed.length) await mustRead(() => supabase.from('budget_category_budgets').delete().eq('user_id', req.user.id).in('category', removed));
  res.json({ data: await readBudgets(req.user.id) });
});

// GET /api/my-ai/budget/overview?year=&month= — 월별 화면 위쪽: 달 목표, 구성, 예산, 최근 12개월, 핵심 분석
router.get('/overview', requireAuth, async (req, res) => {
  const today = kstDate();
  const year  = Number(req.query.year)  || Number(today.slice(0, 4));
  const month = Number(req.query.month) || Number(today.slice(5, 7));
  const key = `${year}-${String(month).padStart(2, '0')}`;
  const keys = Array.from({ length: 12 }, (_, i) => shiftMonth(key, i - 11));
  const userId = req.user.id;

  const [records, goal, budgets, fixedItems] = await Promise.all([
    readAll(() => supabase
      .from('budget_records')
      .select('id, record_type, category, amount, memo, recorded_at, fixed_item_id')
      .eq('user_id', userId)
      .gte('recorded_at', `${keys[0]}-01`)
      .lte('recorded_at', monthRange(year, month).to)),
    readSavingsGoal(userId, year),
    readBudgets(userId),
    mustRead(() => supabase.from('budget_fixed_items').select('record_type, category, amount, is_active').eq('user_id', userId)),
  ]);

  const inMonth = new Map(keys.map((k) => [k, []]));
  for (const r of records) inMonth.get(r.recorded_at.slice(0, 7))?.push(r);
  const current = inMonth.get(key);
  const previous = [11, 10, 9].map((i) => inMonth.get(keys[i - 1]));
  const categories = categoryStatus(current, budgets, fixedItems);
  const provisional = key === today.slice(0, 7);

  res.json({
    data: {
      target: goal ? monthTargets(goal)[month - 1] : null,
      provisional,
      composition: composition(current, previous),
      categories,
      insights: key > today.slice(0, 7) ? [] : insights({ records: current, previous, categories, provisional }),
      trend: keys.map((k) => {
        const { income, expense, saving } = composition(inMonth.get(k), []);
        return { month: k, income, expense, balance: saving };
      }),
    },
  });
});

// ─── 연간 요약 ─────────────────────────────────────────────────────────────────

// GET /api/my-ai/budget/yearly?year= — progress는 누적 저축과 목표 대비 실적
router.get('/yearly', requireAuth, async (req, res) => {
  const year = Number(req.query.year) || new Date().getFullYear();
  const from = `${year}-01-01`;
  const to   = `${year}-12-31`;

  const [data, goal] = await Promise.all([
    readAll(() => supabase
      .from('budget_records')
      .select('id, record_type, amount, recorded_at')
      .eq('user_id', req.user.id)
      .gte('recorded_at', from)
      .lte('recorded_at', to)),
    readSavingsGoal(req.user.id, year),
  ]);

  const months = Array.from({ length: 12 }, (_, i) => ({
    month: i + 1, income: 0, expense: 0, balance: 0,
  }));

  data.forEach(r => {
    const m = Number(r.recorded_at.slice(5, 7)) - 1;
    if (r.record_type === 'income')  months[m].income  += Number(r.amount);
    if (r.record_type === 'expense') months[m].expense += Number(r.amount);
  });

  months.forEach(m => { m.balance = m.income - m.expense; });

  const total = {
    income:  months.reduce((s, m) => s + m.income,  0),
    expense: months.reduce((s, m) => s + m.expense, 0),
  };
  total.balance = total.income - total.expense;

  res.json({ year, months, total, progress: yearProgress({ year, months, goal, today: kstDate() }) });
});

// ─── 전월/작년 비교 ────────────────────────────────────────────────────────────

// GET /api/my-ai/budget/compare?year=&month=
router.get('/compare', requireAuth, async (req, res) => {
  const year  = Number(req.query.year)  || new Date().getFullYear();
  const month = Number(req.query.month) || new Date().getMonth() + 1;

  const prevYear  = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;

  const [prev, lastYear] = await Promise.all([
    getMonthSummary(req.user.id, prevYear, prevMonth),
    getMonthSummary(req.user.id, year - 1, month),
  ]);

  res.json({ prev, lastYear });
});

// ─── 기본 CRUD ─────────────────────────────────────────────────────────────────

// GET /api/my-ai/budget?year=&month=&record_type=
router.get('/', requireAuth, async (req, res) => {
  const { year, month, record_type } = req.query;

  const data = await readAll(() => {
    let query = supabase
      .from('budget_records')
      .select('*')
      .eq('user_id', req.user.id)
      .order('recorded_at', { ascending: false });

    if (record_type) query = query.eq('record_type', record_type);
    if (year && month) {
      const { from, to } = monthRange(year, month);
      query = query.gte('recorded_at', from).lte('recorded_at', to);
    }
    return query;
  });

  const summary = {
    income:  data.filter(r => r.record_type === 'income' ).reduce((s, r) => s + Number(r.amount), 0),
    expense: data.filter(r => r.record_type === 'expense').reduce((s, r) => s + Number(r.amount), 0),
  };
  summary.balance = summary.income - summary.expense;

  res.json({ data, summary });
});

// POST /api/my-ai/budget
router.post('/', requireAuth, async (req, res) => {
  const { record_type, category, amount, memo, recorded_at } = req.body;
  if (!record_type || amount === undefined)
    return res.status(400).json({ error: 'record_type, amount는 필수입니다.' });
  if (!['income', 'expense'].includes(record_type))
    return res.status(400).json({ error: 'record_type은 income 또는 expense입니다.' });

  const { data, error } = await supabase
    .from('budget_records')
    .insert({ user_id: req.user.id, record_type, category, amount, memo, recorded_at })
    .select()
    .single();
  if (error) return res.status(500).json({ error: error.message });
  res.status(201).json({ data });
});

// DELETE /api/my-ai/budget/:id
router.delete('/:id', requireAuth, async (req, res) => {
  const { error } = await supabase
    .from('budget_records')
    .delete()
    .eq('id', req.params.id)
    .eq('user_id', req.user.id);
  if (error) return res.status(500).json({ error: error.message });
  res.json({ success: true });
});

module.exports = router;
