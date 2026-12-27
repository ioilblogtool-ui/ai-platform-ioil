// 매일 아침(KST 08:30) 관심 단지의 실거래를 수집한다. MOLIT_API_KEY가 없으면 돌지 않는다.
const cron = require('node-cron');
const { collectInBackground } = require('./collect');
const { isEnabled } = require('./molit');

function startApartmentSchedule() {
  if (!isEnabled()) return;
  cron.schedule('30 8 * * *', () => collectInBackground(), { timezone: 'Asia/Seoul' });
  console.log('[apartments] 매일 08:30 KST 아파트 실거래 수집 등록됨');
}

module.exports = { startApartmentSchedule };
