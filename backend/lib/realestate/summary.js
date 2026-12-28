// 실거래 → 화면에 보일 숫자. 해제된 거래는 어디에도 넣지 않는다.
// 전세 시세에는 갱신 계약을 넣지 않는다 (인상률 상한 때문에 새 계약보다 낮게 나온다).
const RECENT_MONTHS = 6;   // 전세가율을 보는 기간
const CHANGE_MONTHS = 3;   // 앞뒤로 비교하는 기간
const MIN_TRADES = 2;      // 비교하려면 기간마다 필요한 거래 수
const NEW_DAYS = 7;

function median(values) {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
}

/** 'YYYY-MM-DD'에서 n달 전. 그 달에 없는 날이면 말일로 맞춘다 */
function monthsBefore(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  const last = new Date(Date.UTC(y, m - n, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 - n, Math.min(d, last))).toISOString().slice(0, 10);
}

const isPriceSample = (t) => t.kind === 'sale' || (t.kind === 'jeonse' && t.contract !== '갱신');
const pickLast = (t) => (t ? { price: t.price, date: t.deal_date, floor: t.floor } : null);

/**
 * 같은 단지에서 계약일·층·면적·금액이 모두 같은 전월세를 한 건으로 합친다. 한 계약이 두 번 신고되어 오는 일이 많다.
 * 갱신 표시는 한쪽에만 있을 때가 있어 있는 쪽을 남기고, 처음 본 시각은 먼저 본 것을 쓴다. 매매는 그대로 둔다
 * (매매가 겹치는 것은 대부분 해제 뒤 다시 신고한 거래라 해제 표시로 구분된다).
 */
function mergeRents(trades) {
  const seen = new Map();
  const out = [];
  for (const t of [...trades].sort((a, b) => (a.ordinal ?? 0) - (b.ordinal ?? 0))) {
    if (t.kind === 'sale') { out.push(t); continue; }
    const key = [t.complex_id, t.kind, t.deal_date, Number(t.area), t.floor, Number(t.price), Number(t.monthly_rent)].join('|');
    const kept = seen.get(key);
    if (!kept) {
      const copy = { ...t };
      seen.set(key, copy);
      out.push(copy);
      continue;
    }
    kept.contract = [kept.contract, t.contract].includes('갱신') ? '갱신' : kept.contract || t.contract;
    kept.renewal_right ||= t.renewal_right;
    // 비어 있으면 처음 받은 과거 자료이므로 가장 이르다
    if (!kept.first_seen_at || !t.first_seen_at) kept.first_seen_at = null;
    else if (new Date(t.first_seen_at) < new Date(kept.first_seen_at)) kept.first_seen_at = t.first_seen_at;
  }
  return out;
}

/** trades: 한 단지·한 면적의 apt_trades 행. today: 한국 날짜 */
function summarize(trades, today, now = new Date()) {
  const valid = trades.filter((t) => !t.canceled);
  const prices = valid.filter(isPriceSample).sort((a, b) => b.deal_date.localeCompare(a.deal_date) || b.price - a.price);
  const of = (kind, from, to = '9999') => prices.filter((t) => t.kind === kind && t.deal_date > from && t.deal_date <= to).map((t) => t.price);

  const recentFrom = monthsBefore(today, RECENT_MONTHS);
  const sale = of('sale', recentFrom);
  const jeonse = of('jeonse', recentFrom);
  const change = (kind) => {
    const middle = monthsBefore(today, CHANGE_MONTHS);
    const after = of(kind, middle);
    const before = of(kind, monthsBefore(today, CHANGE_MONTHS * 2), middle);
    if (after.length < MIN_TRADES || before.length < MIN_TRADES) return null;
    return { percent: ((median(after) - median(before)) / median(before)) * 100, before: before.length, after: after.length };
  };
  const newFrom = new Date(now.getTime() - NEW_DAYS * 864e5).toISOString();
  return {
    lastSale: pickLast(prices.find((t) => t.kind === 'sale')),
    lastJeonse: pickLast(prices.find((t) => t.kind === 'jeonse')),
    jeonseRatio: sale.length && jeonse.length ? { percent: (median(jeonse) / median(sale)) * 100, sales: sale.length, jeonses: jeonse.length } : null,
    saleChange: change('sale'),
    jeonseChange: change('jeonse'),
    newTrades: valid.filter((t) => t.first_seen_at && new Date(t.first_seen_at).toISOString() >= newFrom).length,
  };
}

/** 월별 중간값과 계약 건수. 거래가 없는 달도 빈칸으로 넣어 간격이 맞게 한다 */
function monthly(trades, today, months) {
  const out = [];
  for (let i = months - 1; i >= 0; i--) out.push({ ym: monthsBefore(`${today.slice(0, 7)}-01`, i).slice(0, 7), sale: [], jeonse: [], sales: 0, jeonses: 0, wolses: 0 });
  const byYm = new Map(out.map((m) => [m.ym, m]));
  for (const t of trades) {
    const m = byYm.get(t.deal_date.slice(0, 7));
    if (!m || t.canceled) continue;
    m[`${t.kind}s`] += 1;
    if (isPriceSample(t)) m[t.kind].push(t.price);
  }
  return out.map((m) => ({ ...m, sale: median(m.sale), jeonse: median(m.jeonse) }));
}

module.exports = { median, monthsBefore, mergeRents, summarize, monthly };
