// 오류 알림 시험: ERROR_ALERT_WEBHOOK_URL로 메시지를 하나 보낸다 (npm run alert:test)
require('dotenv').config();
const { alerter } = require('../lib/errorAlert');

(async () => {
  if (!alerter.enabled) {
    console.error('ERROR_ALERT_WEBHOOK_URL이 없거나 https 주소가 아닙니다.');
    process.exitCode = 1;
    return;
  }
  const sent = await alerter.alertError({ where: '알림 시험 (실제 오류 아님)' });
  console.log(sent ? '시험 알림을 보냈습니다.' : '시험 알림을 보내지 못했습니다.');
  if (!sent) process.exitCode = 1;
})();
