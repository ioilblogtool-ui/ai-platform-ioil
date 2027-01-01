// 나만의 AI 홈 (/my-ai): 켜 둔 모듈에서 확인할 일, 숫자, 추이, 위젯을 모은다. AI를 부르지 않는다
const express = require('express');
const supabase = require('../../lib/supabase');
const { requireAuth } = require('../../middleware/auth');
const { alertError, errorKind } = require('../../lib/errorAlert');
const { kstDate } = require('../../lib/kst');
const { monthRange } = require('../../lib/monthRange');
const { readAll } = require('../../lib/readAll');
const { loadRecruitToday } = require('../../lib/recruit/today');
const { loadWatches } = require('../../lib/realestate/watches');
const { categoryStatus, shiftMonth } = require('../../lib/budgetPlan');
const { recentRange } = require('../../lib/reportBasis');
const {
  TREND_MONTHS, snapshotDue, recordGaps, budgetOver, monthNumbers, netWorth, goalProgress, newTrades,
  assetTrend, budgetTrend, learningWidget, healthWidget, portfolioWidget, realestateWidget,
} = require('../../lib/myHome');

const router = express.Router();

async function must(query) {
  const { data, error } = await query;
  if (error) throw error;
  return data;
}

/** 마지막 기록. 앞날로 적은 기록은 세지 않는다 */
async function lastRecord(table, userId, today, filter = (q) => q) {
  const [row] = await must(filter(supabase.from(table).select('id, recorded_at, data').eq('user_id', userId)).lte('recorded_at', today)
    .order('recorded_at', { ascending: false }).limit(1));
  return row ? { date: row.recorded_at.slice(0, 10), title: row.data?.title ?? '' } : null;
}
const inModule = (key) => (q) => q.eq('module_key', key);
const lastOf = (key, userId, today) => lastRecord('user_module_records', userId, today, inModule(key));
const recordsSince = (key, userId, from, today) => readAll(() => supabase.from('user_module_records').select('id, recorded_at, data')
  .eq('user_id', userId).eq('module_key', key).gte('recorded_at', from).lte('recorded_at', today));

/** 모듈마다 { groups: 확인할 일, numbers: 핵심 숫자, trends: 추이, widget: 위젯의 숫자 } 중 있는 것만 준다 */
const LOADERS = {
  async assets(userId, today) {
    const [snapshots, assets, goals] = await Promise.all([
      must(supabase.from('user_asset_snapshots').select('snapshot_date, net_worth').eq('user_id', userId).order('snapshot_date', { ascending: false }).limit(60)),
      readAll(() => supabase.from('user_assets').select('id, asset_type, amount').eq('user_id', userId)),
      must(supabase.from('user_asset_goals').select('goal_type, name, target_amount, target_year, is_achieved').eq('user_id', userId)),
    ]);
    const worth = netWorth(snapshots, assets);
    return {
      groups: [snapshotDue(snapshots[0]?.snapshot_date, today)],
      numbers: { netWorth: worth, goal: goalProgress(goals, worth.value, today) },
      trends: { assets: assetTrend(snapshots) },
    };
  },
  async budget(userId, today) {
    const [year, month] = today.split('-').map(Number);
    const { from, to } = monthRange(year, month);
    const [records, goal, budgets, fixedItems, last] = await Promise.all([
      readAll(() => supabase.from('budget_records').select('id, record_type, category, amount, memo, fixed_item_id, recorded_at').eq('user_id', userId)
        .gte('recorded_at', `${shiftMonth(today.slice(0, 7), 1 - TREND_MONTHS.budget)}-01`).lte('recorded_at', to)),
      must(supabase.from('budget_savings_goals').select('year, annual_amount, month_amounts').eq('user_id', userId).eq('year', year).maybeSingle()),
      must(supabase.from('budget_category_budgets').select('category, amount').eq('user_id', userId)),
      must(supabase.from('budget_fixed_items').select('record_type, category, amount, is_active').eq('user_id', userId)),
      must(supabase.from('budget_records').select('recorded_at').eq('user_id', userId).lte('recorded_at', today).order('recorded_at', { ascending: false }).limit(1)),
    ]);
    const current = records.filter((r) => r.recorded_at >= from);
    const categories = categoryStatus(current, budgets, fixedItems);
    return {
      groups: [budgetOver(categories), recordGaps({ budget: last[0]?.recorded_at.slice(0, 10) ?? null }, today)],
      numbers: { month: monthNumbers(current, goal, today, categories) },
      trends: { budget: budgetTrend(records, today) },
    };
  },
  async learning(userId, today) {
    const [last, records] = await Promise.all([lastOf('learning', userId, today), recordsSince('learning', userId, recentRange(today, 14).from, today)]);
    return { groups: [recordGaps({ learning: last?.date ?? null }, today)], widget: last && learningWidget(records, today) };
  },
  async health(userId, today) {
    const [last, records] = await Promise.all([lastOf('health', userId, today), recordsSince('health', userId, recentRange(today, 7).from, today)]);
    return { groups: [recordGaps({ health: last?.date ?? null }, today)], widget: last && healthWidget(records) };
  },
  async career(userId, today) {
    const [last, records] = await Promise.all([lastOf('career', userId, today), recordsSince('career', userId, `${today.slice(0, 4)}-01-01`, today)]);
    return { groups: [recordGaps({ career: last?.date ?? null }, today)], widget: last && { year: records.length, last } };
  },
  async parenting(userId, today) {
    const [last, records] = await Promise.all([
      lastRecord('parenting_records', userId, today),
      readAll(() => supabase.from('parenting_records').select('id').eq('user_id', userId).gte('recorded_at', recentRange(today, 30).from).lte('recorded_at', today)),
    ]);
    return { groups: [recordGaps({ parenting: last?.date ?? null }, today)], widget: last && { recent: records.length, last } };
  },
  async portfolio(userId) {
    const records = await readAll(() => supabase.from('user_module_records').select('id, recorded_at, data').eq('user_id', userId).eq('module_key', 'portfolio'));
    return { widget: portfolioWidget(records) };
  },
  async recruit(userId) {
    const { count, groups } = await loadRecruitToday(userId, Date.now());
    return { groups, widget: { interested: count, fresh: groups.find((g) => g.kind === 'recruit_new')?.items[0]?.count ?? 0 } };
  },
  async content(userId) {
    const mine = (table, columns) => readAll(() => supabase.from(table).select(columns).eq('user_id', userId));
    const [brands, topics] = await Promise.all([mine('studio_brands', 'id'), mine('studio_topics', 'id, status')]);
    const count = (status) => topics.filter((t) => t.status === status).length;
    return { widget: brands.length ? { waiting: count('waiting'), testing: count('testing'), fresh: count('new') } : null };
  },
  async realestate(userId, today) {
    const watches = (await loadWatches(userId, today)).map((w) => ({ name: w.complex?.name ?? '', summary: w.summary }));
    return { groups: [newTrades(watches)], widget: realestateWidget(watches) };
  },
  async news(userId) {
    const [report] = await must(supabase.from('ai_reports').select('title, generated_at').eq('user_id', userId).eq('module_key', 'news').order('generated_at', { ascending: false }).limit(1));
    return { widget: report ? { title: report.title, at: report.generated_at } : null };
  },
};

// GET /api/my-ai/home → { data: { groups, numbers: { netWorth, goal, month }, trends: { assets, budget }, widgets, failed } }
// 기록이 하나도 없는 모듈의 위젯은 null이다
// 한 모듈을 못 불러와도 나머지는 보낸다. 못 불러온 모듈은 failed에 넣는다
router.get('/', requireAuth, async (req, res) => {
  const active = await must(supabase.from('user_modules').select('module_key').eq('user_id', req.user.id).eq('is_active', true));
  const modules = Object.keys(LOADERS).filter((key) => active.some((m) => m.module_key === key));
  const today = kstDate();
  const failed = [];
  const loaded = await Promise.all(modules.map(async (key) => {
    try {
      return { key, ...await LOADERS[key](req.user.id, today) };
    } catch (err) {
      console.error(`[my-ai] 홈 요약 실패: ${key}`, errorKind(err));
      void alertError({ where: `나만의 AI 홈: ${key}`, kind: errorKind(err) });
      failed.push(key);
      return { key };
    }
  }));
  res.json({ data: {
    groups: loaded.flatMap((l) => l.groups ?? []).filter((g) => g.total > 0),
    numbers: Object.assign({ netWorth: null, goal: null, month: null }, ...loaded.map((l) => l.numbers)),
    trends: Object.assign({ assets: [], budget: [] }, ...loaded.map((l) => l.trends)),
    widgets: Object.fromEntries(loaded.filter((l) => l.widget !== undefined).map((l) => [l.key, l.widget])),
    failed,
  } });
});

module.exports = router;
