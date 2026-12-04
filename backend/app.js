// Express 앱 구성 (미들웨어 + 라우트). 서버 실행과 스케줄러 시작은 index.js가 맡는다.
// 테스트는 이 파일을 불러와 포트를 열지 않고 요청을 보낸다 (backend/test/api/).
const express = require('express');
const cors = require('cors');
const requestLog = require('./middleware/requestLog');
const hideServerErrors = require('./middleware/hideServerErrors');

// [마운트 경로, 라우터] — 새 라우트 파일은 여기에 추가한다.
// API 테스트가 이 목록을 순회해 모든 엔드포인트의 인증 여부를 검사한다.
const ROUTES = [
  // 기존
  ['/api/auth',          require('./routes/auth')],
  ['/api/chat',          require('./routes/chat')],
  ['/api/conversations', require('./routes/conversations')],
  ['/api/tasks',         require('./routes/tasks')],

  // Content Ops
  ['/api/contents',      require('./routes/contents')],
  ['/api/documents',     require('./routes/documents')],
  ['/api/generate',      require('./routes/generate')],
  ['/api/ideas',         require('./routes/ideas')],
  ['/api/jobs',          require('./routes/jobs')],
  ['/api/git',           require('./routes/git')],
  ['/api/deployments',   require('./routes/deployments')],
  ['/api/activity',      require('./routes/activity')],
  ['/api/prompts',       require('./routes/prompts')],
  ['/api/templates',     require('./routes/templates')],

  // 나만의 AI
  ['/api/my-ai/modules',    require('./routes/my-ai/modules')],
  ['/api/my-ai/assets',     require('./routes/my-ai/assets')],
  ['/api/my-ai/budget',     require('./routes/my-ai/budget')],
  ['/api/my-ai/realestate', require('./routes/my-ai/realestate')],
  ['/api/my-ai/keywords',   require('./routes/my-ai/keywords')],
  ['/api/my-ai/parenting',  require('./routes/my-ai/parenting')],
  ['/api/my-ai/reports',    require('./routes/my-ai/reports')],
  ['/api/my-ai/records',    require('./routes/my-ai/records')],
  ['/api/my-ai/snapshots',  require('./routes/my-ai/snapshots')],
  ['/api/my-ai/goals',      require('./routes/my-ai/goals')],
];

function createApp() {
  const app = express();

  // 미들웨어
  app.use(requestLog);
  app.use(cors({
    origin: [
      'http://localhost:3000',
      process.env.FRONTEND_URL  // 배포 후 Vercel URL 추가
    ].filter(Boolean),
    credentials: true
  }));
  app.use(express.json());
  app.use(hideServerErrors);

  // 헬스체크
  app.get('/health', (req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  for (const [path, router] of ROUTES) app.use(path, router);

  // 에러 핸들러
  app.use((err, req, res, next) => {
    console.error(err.stack);
    res.status(500).json({ error: '서버 오류가 발생했습니다.' });
  });

  return app;
}

module.exports = { createApp, ROUTES };
