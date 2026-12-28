// 관심 단지와 실거래 요약 조회: 부동산 화면과 나만의 AI 홈이 같은 숫자를 쓴다
const supabase = require('../supabase');
const { readAll } = require('../readAll');
const { areaGroup } = require('./complexes');
const { monthsBefore, mergeRents, summarize } = require('./summary');

const LIST_MONTHS = 12;           // 목록의 숫자는 최근 1년 거래로 계산한다
const TRADE_COLUMNS = 'id, complex_id, kind, deal_date, area, floor, price, monthly_rent, ordinal, canceled, contract, renewal_right, dealing, first_seen_at';

function check({ data, error }) {
  if (error) throw error;
  return data;
}

async function loadComplexes(ids) {
  return ids.length ? check(await supabase.from('apt_complexes').select('*').in('id', ids)) : [];
}
const loadTrades = async (complexIds, from) => mergeRents(await readAll(() => supabase.from('apt_trades').select(TRADE_COLUMNS).in('complex_id', complexIds).gte('deal_date', from)));

/** 등록한 순서의 [{ watch, complex, summary }] */
async function loadWatches(userId, today) {
  const watches = check(await supabase.from('apt_watches').select('*').eq('user_id', userId).order('created_at'));
  const ids = [...new Set(watches.map((w) => w.complex_id))];
  const [complexes, trades] = await Promise.all([loadComplexes(ids), ids.length ? loadTrades(ids, monthsBefore(today, LIST_MONTHS)) : []]);
  const byId = new Map(complexes.map((c) => [c.id, c]));
  const groups = Map.groupBy(trades, (t) => `${t.complex_id}|${areaGroup(t.area)}`);
  return watches.map((watch) => ({ watch, complex: byId.get(watch.complex_id), summary: summarize(groups.get(`${watch.complex_id}|${watch.area_group}`) ?? [], today) }));
}

module.exports = { loadComplexes, loadTrades, loadWatches };
