// 매일 아침(KST 08:10) 채용 공고를 수집한다. RECRUIT_USER_ID가 없으면 돌지 않는다.
const cron = require('node-cron');
const { collectAll, recruitUserId } = require('./collect');

function startRecruitSchedule() {
  const userId = recruitUserId();
  if (!userId) return;
  cron.schedule('10 8 * * *', () => {
    collectAll(userId).catch((err) => console.error('[recruit] 수집 오류:', err.message));
  }, { timezone: 'Asia/Seoul' });
  console.log('[recruit] 매일 08:10 KST 채용 공고 수집 등록됨');
}

module.exports = { startRecruitSchedule };
