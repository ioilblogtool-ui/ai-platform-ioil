/**
 * 한 달의 첫날과 마지막 날 ('YYYY-MM-DD').
 * 마지막 날은 UTC로 계산한다. new Date(y, m, 0).toISOString()은 서버가 한국 시간이면 하루 이른 날짜가 된다.
 */
function monthRange(year, month) {
  const ym = `${year}-${String(month).padStart(2, '0')}`;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { from: `${ym}-01`, to: `${ym}-${String(lastDay).padStart(2, '0')}` };
}

module.exports = { monthRange };
