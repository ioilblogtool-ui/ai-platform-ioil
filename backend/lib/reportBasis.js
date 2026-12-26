// 나만의 AI 리포트의 기준: 어느 기간의 자료로 만들었는지, 잠정인지, 무엇을 조심해 읽어야 하는지.
// AI에게 맡기지 않고 여기서 정해 프롬프트와 화면(metadata.basis)에 같은 내용을 쓴다. DB를 부르지 않는 순수 함수.

const DAY_MS = 864e5;
const STALE_DAYS = 31; // 기준일보다 이만큼 넘게 오래된 금액은 '오래된 값'으로 본다

const addDays = (date, days) => new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10);

/** 오늘을 포함한 최근 days일 ('YYYY-MM-DD') */
const recentRange = (today, days) => ({ from: addDays(today, 1 - days), to: today });

/** 말일까지 지나지 않은 달은 잠정이다. 말일 당일도 아직 끝나지 않았다 */
const isProvisional = (monthEnd, today) => monthEnd >= today;

const isStale = (date, basisDate) => Boolean(date) && addDays(date, STALE_DAYS) < basisDate;

/** 이 요청으로는 리포트를 만들 수 없을 때. 메시지를 그대로 사용자에게 보인다 */
const cannotReport = (message) => Object.assign(new Error(message), { status: 422 });

/** 같은 기준으로 이미 만든 리포트가 있으면 제목에 몇 번째인지 붙인다 */
function reportTitle(name, { provisional, version }) {
  return `${name}${provisional ? ' (잠정)' : ''}${version > 1 ? ` v${version}` : ''}`;
}

/** 투자 기록의 평가액과 수익률. 현재가는 사용자가 적은 값이다 */
function portfolioSummary(records) {
  const holdings = records.map(({ data, recorded_at }) => {
    const qty = Number(data?.qty) || 0;
    const cost = qty * (Number(data?.avg_price) || 0);
    const value = qty * (Number(data?.cur_price) || 0);
    return { name: data?.name ?? '-', type: data?.asset_type ?? '-', cost, value, recorded_at };
  });
  const sum = (key) => holdings.reduce((total, h) => total + h[key], 0);
  return { holdings, cost: sum('cost'), value: sum('value') };
}

module.exports = { recentRange, isProvisional, isStale, cannotReport, reportTitle, portfolioSummary };
