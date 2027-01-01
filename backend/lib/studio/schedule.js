// 매일 아침(KST 07:50) 자동 수집을 켠 브랜드의 소재를 모은다. 켠 브랜드가 없으면 아무것도 부르지 않는다.
const cron = require('node-cron');
const { alertError, errorKind } = require('../errorAlert');
const { collectDue } = require('./collect');

function startStudioSchedule() {
  cron.schedule('50 7 * * *', () => collectDue().catch((err) => {
    console.error('[studio] 자동 수집 오류:', errorKind(err));
    void alertError({ where: '콘텐츠 소재 자동 수집', kind: errorKind(err) });
  }), { timezone: 'Asia/Seoul' });
  console.log('[studio] 매일 07:50 KST 콘텐츠 소재 수집 등록됨');
}

module.exports = { startStudioSchedule };
