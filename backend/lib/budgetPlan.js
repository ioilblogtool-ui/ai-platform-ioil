/**
 * 가계부의 저축 목표·예산·핵심 분석 계산 (순수 함수).
 * 저축은 모두 '저축 가능액'(수입 - 지출)이다. 실제로 적립한 금액이 아니다.
 */
const MAX_AMOUNT = 1_000_000_000_000; // 1조
const isAmount = (n) => Number.isSafeInteger(n) && n >= 0 && n <= MAX_AMOUNT;
const sum = (rows, pick) => rows.reduce((total, row) => total + Number(pick(row)), 0);

/** 'YYYY-MM'에서 n달 옮긴 달 */
function shiftMonth(key, n) {
  const index = Number(key.slice(0, 4)) * 12 + Number(key.slice(5, 7)) - 1 + n;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

/** 저축 목표 입력 검사. 잘못되면 { error }, 맞으면 { goal } */
function readGoal({ year, annual_amount, month_amounts = {} }) {
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return { error: '연도가 올바르지 않습니다.' };
  if (!isAmount(annual_amount) || annual_amount === 0) return { error: '연간 목표 금액을 올바르게 입력해주세요.' };
  if (!month_amounts || typeof month_amounts !== 'object' || Array.isArray(month_amounts)) return { error: '월별 목표가 올바르지 않습니다.' };
  const months = Object.entries(month_amounts);
  if (months.some(([m, amount]) => !/^([1-9]|1[0-2])$/.test(m) || !isAmount(amount))) return { error: '월별 목표가 올바르지 않습니다.' };
  const total = sum(months, ([, amount]) => amount);
  if (total > annual_amount) return { error: '월별 목표의 합이 연간 목표보다 큽니다.' };
  if (months.length === 12 && total !== annual_amount) return { error: '열두 달을 모두 정했다면 합이 연간 목표와 같아야 합니다.' };
  return { goal: { year, annual_amount, month_amounts } };
}

/** 1~12월의 목표. 따로 정하지 않은 달은 남은 금액을 고르게 나누고, 나머지는 그중 마지막 달에 더한다 */
function monthTargets(goal) {
  const own = goal.month_amounts ?? {};
  const free = Array.from({ length: 12 }, (_, i) => i + 1).filter((m) => own[m] === undefined);
  const rest = Number(goal.annual_amount) - sum(Object.values(own), (n) => n);
  const each = free.length ? Math.floor(rest / free.length) : 0;
  return Array.from({ length: 12 }, (_, i) => {
    const m = i + 1;
    if (own[m] !== undefined) return Number(own[m]);
    return m === free.at(-1) ? rest - each * (free.length - 1) : each;
  });
}

/**
 * 한 해의 누적 저축과 목표 대비 실적.
 * 기준은 이번 달까지의 달 중 내역이 있는 마지막 달(through)이다. 앞날로 적은 내역은 세지 않는다.
 */
function yearProgress({ year, months, goal, today }) {
  const [thisYear, thisMonth] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
  const limit = year < thisYear ? 12 : year > thisYear ? 0 : thisMonth;
  let through = 0;
  months.slice(0, limit).forEach((m, i) => { if (m.income || m.expense) through = i + 1; });

  const done = months.slice(0, through);
  const saved = sum(done, (m) => m.income - m.expense);
  const income = sum(done, (m) => m.income);
  const targets = goal ? monthTargets(goal) : null;
  const planned = targets ? sum(targets.slice(0, through), (n) => n) : null;
  const left = 12 - through;
  const annual = goal ? Number(goal.annual_amount) : null;
  return {
    through,
    provisional: year === thisYear && through === thisMonth,
    saved,
    savings_rate: income > 0 ? (saved / income) * 100 : null,
    forecast: through ? Math.round(saved + (saved / through) * left) : null,
    annual_amount: annual,
    targets,
    planned,
    gap: goal && through ? saved - planned : null,
    achieved_rate: goal ? (saved / annual) * 100 : null,
    needed_per_month: goal && left ? Math.max(0, Math.ceil((annual - saved) / left)) : null,
  };
}

const categoryOf = (r) => r.category?.trim() || '미분류';
const itemKey = (r) => `${categoryOf(r)}\n${r.memo?.trim() ?? ''}`;
const expenses = (records) => records.filter((r) => r.record_type === 'expense');
const byCategory = (records) => {
  const map = new Map();
  for (const r of expenses(records)) map.set(categoryOf(r), (map.get(categoryOf(r)) ?? 0) + Number(r.amount));
  return map;
};

/** 수입이 저축·고정비·변동비로 어떻게 나뉘었는지. 고정비는 '고정비 적용'으로 넣었거나 직전 두 달에 모두 있던 지출이다 */
function composition(records, previous) {
  const [a, b] = previous.map((rows) => new Set(expenses(rows).map(itemKey)));
  const spent = expenses(records);
  const income = sum(records.filter((r) => r.record_type === 'income'), (r) => r.amount);
  const fixed = sum(spent.filter((r) => r.fixed_item_id || (a?.has(itemKey(r)) && b?.has(itemKey(r)))), (r) => r.amount);
  const expense = sum(spent, (r) => r.amount);
  return { income, expense, fixed, variable: expense - fixed, saving: income - expense };
}

/** 카테고리별 예산과 지출. 정한 예산이 없으면 켜 둔 고정비의 합을 예산으로 쓴다 */
function categoryStatus(records, budgets, fixedItems) {
  const set = new Map(budgets.map((b) => [b.category, Number(b.amount)]));
  const fixed = byCategory(fixedItems.filter((i) => i.is_active));
  const spent = byCategory(records);
  return [...new Set([...spent.keys(), ...set.keys(), ...fixed.keys()])]
    .map((category) => ({
      category,
      spent: spent.get(category) ?? 0,
      budget: set.get(category) ?? fixed.get(category) ?? null,
      source: set.has(category) ? 'set' : fixed.has(category) ? 'fixed' : null,
    }))
    .sort((x, y) => y.spent - x.spent || (y.budget ?? 0) - (x.budget ?? 0));
}

function won(n) {
  const abs = Math.abs(Math.round(n));
  return abs >= 10_000 ? `${Math.round(abs / 10_000).toLocaleString('ko-KR')}만원` : `${abs.toLocaleString('ko-KR')}원`;
}

const SPIKE_RATIO = 1.5;
const SPIKE_MIN = 100_000;

/**
 * 이 달의 핵심 분석. 전월 대비 → 예산 초과 → 빠진 반복 지출 → 급증 순서로 최대 3개.
 * previous: 직전 달부터 거꾸로 세 달의 내역
 */
function insights({ records, previous, categories, provisional }) {
  if (records.length === 0) return [];
  const now = byCategory(records);
  const before = previous.map(byCategory);
  const last = before[0] ?? new Map();
  const found = [];

  if (last.size) {
    const diff = sum([...now.values()], (n) => n) - sum([...last.values()], (n) => n);
    const [driver] = [...new Set([...now.keys(), ...last.keys()])]
      .map((category) => ({ category, diff: (now.get(category) ?? 0) - (last.get(category) ?? 0) }))
      .filter((c) => c.diff * diff > 0)
      .sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff));
    found.push({
      kind: 'change',
      tone: diff === 0 ? 'same' : diff < 0 ? 'good' : 'bad',
      text: diff === 0 ? '전월과 지출이 같습니다'
        : `전월보다 지출 ${won(diff)} ${diff < 0 ? '감소' : '증가'} (${driver.category} ${won(driver.diff)} ${diff < 0 ? '감소' : '증가'})`,
    });
  }

  const over = categories.filter((c) => c.budget !== null && c.spent > c.budget).sort((x, y) => (y.spent - y.budget) - (x.spent - x.budget));
  if (over.length) {
    found.push({ kind: 'over', tone: 'bad', text: `${over[0].category} 예산보다 ${won(over[0].spent - over[0].budget)} 초과${over.length > 1 ? ` (다른 ${over.length - 1}개 카테고리도 초과)` : ''}` });
  }

  // 이름만 바뀐 지출을 빠졌다고 하지 않도록, 카테고리 합도 그 금액의 절반 넘게 줄었을 때만 알린다
  const names = new Set(expenses(records).map(itemKey));
  const earlier = new Set(expenses(previous[1] ?? []).map(itemKey));
  const missing = expenses(previous[0] ?? [])
    .filter((r) => earlier.has(itemKey(r)) && !names.has(itemKey(r)))
    .filter((r) => (last.get(categoryOf(r)) ?? 0) - (now.get(categoryOf(r)) ?? 0) > Number(r.amount) / 2)
    .sort((x, y) => y.amount - x.amount);
  if (missing.length) {
    const name = missing[0].memo?.trim() || categoryOf(missing[0]);
    found.push({ kind: 'missing', tone: 'check', text: `매달 있던 ${name} ${won(missing[0].amount)}이 ${provisional ? '아직 없습니다' : '없습니다'}${missing.length > 1 ? ` (외 ${missing.length - 1}건)` : ''}` });
  }

  if (before.length === 3 && before.every((m) => m.size)) {
    const [spike] = [...now]
      .map(([category, spent]) => ({ category, spent, average: sum(before, (m) => m.get(category) ?? 0) / 3 }))
      .filter((c) => c.category !== over[0]?.category && c.spent > c.average * SPIKE_RATIO && c.spent - c.average >= SPIKE_MIN)
      .sort((x, y) => (y.spent - y.average) - (x.spent - x.average));
    if (spike) found.push({ kind: 'spike', tone: 'bad', text: `${spike.category} 지출이 최근 3개월 평균보다 ${won(spike.spent - spike.average)} 많습니다` });
  }
  return found.slice(0, 3);
}

module.exports = { isAmount, shiftMonth, readGoal, monthTargets, yearProgress, composition, categoryStatus, insights };
