// Express 앱 구성 (미들웨어 + 라우트). 서버 실행과 스케줄러 시작은 index.js가 맡는다.
// 테스트는 이 파일을 불러와 포트를 열지 않고 요청을 보낸다 (backend/test/api/).
const express = require('express');
const cors = require('cors');
const requestLog = require('./middleware/requestLog');
const hideServerErrors = require('./middleware/hideServerErrors');
const alertServerErrors = require('./middleware/alertServerErrors');
const { errorKind } = require('./lib/errorAlert');
const { forwardAsyncErrors } = require('./lib/asyncRoutes');

// [마운트 경로, 라우터] — 새 라우트 파일은 여기에 추가한다.
// API 테스트가 이 목록을 순회해 모든 엔드포인트의 인증 여부를 검사한다.
const ROUTES = [
  // 기존
  ['/api/auth',          require('./routes/auth')],
  ['/api/chat',          require('./routes/chat')],
  ['/api/conversations', require('./routes/conversations')],
  ['/api/tasks',         require('./routes/tasks')],

  // 통합 홈 (모든 서비스의 요약)
  ['/api/home',          require('./routes/home')],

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

  // AI 사용량 (모든 서비스의 Claude 호출)
  ['/api/ai-usage',      require('./routes/ai-usage')],

  // 나만의 AI
  ['/api/my-ai/modules',    require('./routes/my-ai/modules')],
  ['/api/my-ai/assets',     require('./routes/my-ai/assets')],
  ['/api/my-ai/budget',     require('./routes/my-ai/budget')],
  ['/api/my-ai/realestate', require('./routes/my-ai/realestate')],
  ['/api/my-ai/apartments', require('./routes/my-ai/apartments')],
  ['/api/my-ai/keywords',   require('./routes/my-ai/keywords')],
  ['/api/my-ai/parenting',  require('./routes/my-ai/parenting')],
  ['/api/my-ai/reports',    require('./routes/my-ai/reports')],
  ['/api/my-ai/records',    require('./routes/my-ai/records')],
  ['/api/my-ai/home',       require('./routes/my-ai/home')],
  ['/api/my-ai/quick-entry', require('./routes/my-ai/quick-entry')],
  ['/api/my-ai/snapshots',  require('./routes/my-ai/snapshots')],
  ['/api/my-ai/goals',      require('./routes/my-ai/goals')],
  ['/api/my-ai/recruit',    require('./routes/my-ai/recruit')],
  ['/api/my-ai/content',    require('./routes/my-ai/content')],
  ['/api/my-ai/career/documents', require('./routes/my-ai/career-docs')],
  ['/api/my-ai/career',     require('./routes/my-ai/career')],

  // AA Workbench (버전·리뷰·내보내기 등은 projects 라우터 안에 중첩)
  ['/api/aa/projects', require('./routes/aa/projects')],
  ['/api/aa/meta',     require('./routes/aa/meta')],
  ['/api/aa/intakes',  require('./routes/aa/intakes')],   // 요구사항 자료 분석 (AA_INTAKE_ENABLED=true일 때만 열림)
  ['/api/aa/tech',     require('./routes/aa/tech')],      // 기술 현황·지원 종료일

  // Casebook (케이스 기록·개선 로그). 이벤트·회고는 cases 라우터 안에 중첩
  ['/api/casebook/settings',     require('./routes/casebook/settings')],
  ['/api/casebook/cases',        require('./routes/casebook/cases')],
  ['/api/casebook/summary',      require('./routes/casebook/summary')],
  ['/api/casebook/improvements', require('./routes/casebook/improvements')],
  ['/api/casebook/versions',     require('./routes/casebook/versions')],
];

function createApp() {
  const app = express();
  app.disable('x-powered-by');

  // 미들웨어
  app.use((req, res, next) => { res.setHeader('X-Content-Type-Options', 'nosniff'); next(); });
  app.use(requestLog);
  app.use(alertServerErrors);
  app.use(cors({
    origin: [
      'http://localhost:3000',
      process.env.FRONTEND_URL  // 배포 후 Vercel URL 추가
    ].filter(Boolean),
    credentials: true
  }));
  // AA Workbench 설계 저장 경로만 본문 2MB (모델 한도 1MB는 validator가 별도로 검사).
  // 전역 파서보다 먼저 등록해야 한다 — body-parser는 이미 파싱된 요청을 건너뛴다.
  app.use('/api/aa/projects/:projectId/architecture', express.json({ limit: '2mb' }));
  // 프로젝트 파일 가져오기: 설계 1MB + 요구사항·결정. 항목별 한도는 lib/aa/project-file.js가 검사한다
  app.use('/api/aa/projects/import', express.json({ limit: '4mb' }));
  // 외부 AI 수동 리뷰 저장: 답변 256KiB + 번들 원문 512KiB가 들어오므로 1MB (Sprint 5 Q7). 값별 한도는 라우트가 검사한다
  app.use('/api/aa/projects/:projectId/reviews', express.json({ limit: '1mb' }));
  // 요구사항 자료 분석: 붙여넣은 글(5만 자)과 등록할 결과 1MB
  app.use('/api/aa/intakes', express.json({ limit: '1mb' }));
  app.use(express.json());   // 그 외 경로는 기본 100KB
  app.use(hideServerErrors);

  // 헬스체크
  app.get('/health', (req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  for (const [path, router] of ROUTES) {
    forwardAsyncErrors(router);
    app.use(path, router);
  }

  // 에러 핸들러 — 본문 파서 오류는 500으로 덮지 않고 413/400으로 돌려준다.
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err); // 이미 응답 중이면 Express가 연결을 끊게 한다
    if (err.type === 'entity.too.large') {
      return res.status(413).json({ error: '요청 본문이 너무 큽니다.', code: 'PAYLOAD_TOO_LARGE', details: { limit: err.limit } });
    }
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: '잘못된 JSON 형식입니다.', code: 'VALIDATION_FAILED' });
    }
    // 해석할 수 없는 주소·인코딩 등 Express가 정한 4xx만. Claude·Supabase 오류도 status가 있지만 서버 오류로 알려야 한다
    if ((err instanceof URIError || err.expose === true) && err.status >= 400 && err.status < 500) {
      return res.status(err.status).json({ error: '잘못된 요청입니다.', code: 'BAD_REQUEST' });
    }
    console.error(err.stack);
    res.locals.errorKind = errorKind(err);
    res.status(500).json({ error: '서버 오류가 발생했습니다.' });
  });

  return app;
}

module.exports = { createApp, ROUTES };
