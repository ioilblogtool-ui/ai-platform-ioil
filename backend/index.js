// 환경변수는 라우트 모듈을 불러오기 전에 읽어야 한다 (Claude 클라이언트·rate limit 설정이 로드 시점에 읽음)
require('dotenv').config();
const { createApp } = require('./app');
const { startScheduler } = require('./lib/scheduler');
const { startCleanup } = require('./lib/aa/intake');
const { startRecruitSchedule } = require('./lib/recruit/schedule');
const { startApartmentSchedule } = require('./lib/realestate/schedule');
const { startStudioSchedule } = require('./lib/studio/schedule');
const { startDbKeepWarm } = require('./lib/dbKeepWarm');
const { alerter, installCrashAlert } = require('./lib/errorAlert');
const supabase = require('./lib/supabase');

const PORT = process.env.PORT || 4000;
const app = createApp();
installCrashAlert(alerter);

app.listen(PORT, '0.0.0.0', () => {
  console.log(`서버 실행 중: http://0.0.0.0:${PORT}`);
  if (alerter.enabled) console.log('[alert] 오류 알림 켜짐');
  startScheduler();
  startCleanup();
  startRecruitSchedule();
  startApartmentSchedule();
  startStudioSchedule();
  startDbKeepWarm(supabase);
});
