# AI Platform

콘텐츠 운영과 개인 데이터 관리를 위한 플랫폼이다. 로그인 후 포털에서 Content Ops 또는 나만의 AI를 연다.

| 화면 | 기능 |
|---|---|
| `/dashboard` | 콘텐츠 기획, AI 문서 생성, 개발 요청, 배포 기록 |
| `/my-ai` | 자산, 가계부, 부동산, 육아, 개인 리포트 |
| `/chat` | Claude 채팅 |

## 폴더 구조

```
ai-platform-ioil/
├── frontend/                      # Next.js 16 App Router (Vercel 배포)
│   ├── app/
│   │   ├── page.tsx               # 루트 → /portal 리디렉트
│   │   ├── portal/                # Content Ops와 나만의 AI 선택
│   │   ├── (my-ai)/               # /my-ai 라우트 그룹
│   │   ├── layout.tsx             # 루트 레이아웃
│   │   ├── auth/page.tsx          # 로그인 / 회원가입
│   │   ├── chat/page.tsx          # 기존 채팅 UI (독립 페이지)
│   │   └── (ops)/                 # Content Ops 라우트 그룹 (공통 Sidebar 레이아웃)
│   │       ├── layout.tsx         # Sidebar + 인증 체크
│   │       ├── dashboard/         → /dashboard
│   │       ├── contents/          → /contents (목록)
│   │       │   ├── page.tsx
│   │       │   ├── new/page.tsx   → /contents/new (wizard)
│   │       │   └── [id]/
│   │       │       ├── layout.tsx  # 탭 네비게이션 + 파이프라인 스텝퍼
│   │       │       ├── overview/   → /contents/[id]/overview
│   │       │       ├── ideas/      → /contents/[id]/ideas
│   │       │       ├── plan/       → /contents/[id]/plan
│   │       │       ├── design/     → /contents/[id]/design
│   │       │       ├── dev-request/→ /contents/[id]/dev-request
│   │       │       ├── git/        → /contents/[id]/git
│   │       │       ├── deploy/     → /contents/[id]/deploy
│   │       │       └── activity/   → /contents/[id]/activity
│   │       ├── jobs/              → /jobs
│   │       ├── documents/         → /documents
│   │       ├── deployments/       → /deployments
│   │       ├── prompt-library/    → /prompt-library
│   │       ├── templates/         → /templates
│   │       └── settings/          → /settings
│   ├── components/
│   │   ├── Sidebar.tsx            # 좌측 네비게이션 (collapsible)
│   │   ├── Card.tsx               # Card, CardHeader, CardTitle, EmptyState, Divider
│   │   ├── Button.tsx             # variant: primary|secondary|ghost|danger
│   │   ├── PageHeader.tsx         # title + badge + breadcrumbs + actions
│   │   ├── StatusBadge.tsx        # ContentStatusBadge, DocStatusBadge, JobStatusBadge, DeployStatusDot
│   │   └── PipelineStepper.tsx    # 파이프라인 단계 표시
│   └── lib/
│       ├── api.ts                 # 모든 백엔드 API 호출 함수
│       └── supabase.ts            # Supabase 클라이언트
│
├── backend/                       # Node.js 24 LTS + Express (Railway 배포, 로컬 port 4000)
│   ├── index.js                   # 서버 진입점 + 라우트 등록
│   ├── middleware/
│   │   ├── auth.js                # Supabase JWT 검증
│   │   └── requestLog.js          # HTTP 요청 결과 기록
│   ├── lib/
│   │   ├── supabase.js            # Supabase 서버 클라이언트
│   │   └── activity.js            # logActivity() 헬퍼
│   └── routes/
│       ├── my-ai/                # 개인 대시보드 API
│       ├── auth.js                # 인증
│       ├── chat.js                # Claude API 프록시
│       ├── conversations.js       # 대화 CRUD
│       ├── tasks.js               # 태스크 CRUD
│       ├── contents.js            # Content Ops CRUD + /transition + /stats
│       ├── documents.js           # 문서 CRUD + /approve
│       ├── generate.js            # AI 생성 (ideas/plan/design/dev-request)
│       ├── jobs.js                # 생성 작업 조회 + retry
│       ├── git.js                 # Git 변경 기록
│       ├── deployments.js         # 배포 기록 + mark-success
│       ├── activity.js            # 활동 로그 조회
│       ├── prompts.js             # 프롬프트 라이브러리 CRUD
│       └── templates.js           # 문서 템플릿 CRUD
│
└── supabase/
    ├── config.jsonc               # Supabase CLI 설정 (로컬 스택)
    ├── migrations/                # DB 스키마 원본 (마이그레이션)
    └── legacy/                    # 예전 SQL Editor용 파일 (참고용)
```

## 빠른 시작

### 1. Node.js와 Supabase 준비

로컬에서도 Node.js 24 LTS를 사용한다. DB 스키마는 `supabase/migrations/`에 있다 ([CLAUDE.md의 DB 스키마와 마이그레이션](CLAUDE.md#db-스키마와-마이그레이션)).

- 로컬 DB(Docker 필요): `npx supabase@3.5.0 start` 후 `npx supabase@3.5.0 db reset`
- 빈 Supabase 프로젝트: `npx supabase@3.5.0 link --project-ref <ref>` 후 `npx supabase@3.5.0 db push --remote`

예전처럼 SQL Editor에서 파일을 하나씩 실행하지 않는다 (`supabase/legacy/`는 기록용).

### 2. 백엔드 실행
```bash
cd backend
cp .env.example .env   # 환경변수 입력
npm ci
npm run dev            # http://localhost:4000
```

### 3. 프론트엔드 실행
```bash
cd frontend
cp .env.example .env.local   # 환경변수 입력
npm ci
npm run dev                   # http://localhost:3000
```

운영 DB 대신 로컬 Supabase로 개발하려면 (Docker 필요, 저장소 루트에서):
```bash
npx supabase@3.5.0 start && npx supabase@3.5.0 db reset && node scripts/db-local-env.js
node scripts/dev-local.js     # 백엔드 4200 · 프론트 3200
```

## 환경변수

### backend/.env
```
PORT=4000
ANTHROPIC_API_KEY=sk-ant-...
SUPABASE_URL=https://xxx.supabase.co
SUPABASE_SERVICE_KEY=sb_secret_...
# FRONTEND_URL=https://ai-platform-ioil.vercel.app
# SCHEDULER_USER_ID=<Supabase 사용자 UUID>
# ERROR_ALERT_WEBHOOK_URL=<Slack·Discord 웹훅 주소>
```

### frontend/.env.local
```
NEXT_PUBLIC_SUPABASE_URL=https://xxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<Supabase publishable 또는 anon 키>
NEXT_PUBLIC_API_URL=http://localhost:4000
```

## Content 파이프라인

```
idea → planned → designed → ready_dev → in_dev → deployed → archived
```

| 상태 | 트리거 |
|------|--------|
| `planned` | Plan 문서 Approve |
| `designed` | Design 문서 Approve |
| `ready_dev` | Dev Request 문서 Approve 또는 수동 전환 |
| `in_dev` | Git 브랜치 연결 후 수동 전환 |
| `deployed` | 배포 등록 후 수동 전환 |

## 배포

| 서비스 | 플랫폼 |
|--------|--------|
| 프론트엔드 | [Vercel 운영 사이트](https://ai-platform-ioil.vercel.app) · `main`, 루트 `frontend/` |
| 백엔드 | [Railway 헬스체크](https://ai-platform-ioil-production.up.railway.app/health) · `main`, 루트 `backend/`, Railpack 및 Node.js 24 |
| 데이터베이스·인증 | Supabase |

- Vercel Production의 `NEXT_PUBLIC_API_URL`에는 Railway 백엔드 주소를 넣는다. 변경 후 프론트를 재배포해야 새 주소가 빌드에 반영된다.
- Railway의 `FRONTEND_URL`에는 Vercel 운영 주소를 넣고 서버용 Supabase 키와 Anthropic 키는 Railway Variables에 저장한다.
- 기존 Render 서비스는 일시 중지했다. 운영 요청은 Railway로 보낸다.
- 자정 KST 자동 아이디어 생성은 운영에서 꺼져 있다. `SCHEDULER_USER_ID`를 지정하면 서버 기동 시 등록되며, 대시보드 버튼을 통한 수동 생성은 계속 사용할 수 있다.
- Railway **Deploy Logs**에서 `http_request`로 필터링하면 메서드, API 경로 패턴, 응답 상태, 처리 시간을 확인할 수 있다. `/health`와 `OPTIONS`는 제외한다.

### 서버 오류 알림

Railway Variables에 `ERROR_ALERT_WEBHOOK_URL`을 넣으면 서버 오류를 Slack이나 Discord 채널로 알린다. 없으면 아무 일도 하지 않는다.

1. 웹훅 주소를 만든다.
   - Slack: 앱을 만들고 **Incoming Webhooks**를 켠 뒤 채널에 추가한다 (`https://hooks.slack.com/services/…`)
   - Discord: 채널 설정 → 연동 → 웹후크에서 새로 만들고 주소를 복사한다 (`https://discord.com/api/webhooks/…`)
2. 주소를 Railway Variables에 넣고 다시 배포한다. Deploy Logs에 `[alert] 오류 알림 켜짐`이 보이면 켜진 것이다. 주소를 아는 사람은 누구나 채널에 글을 보낼 수 있으므로 저장소나 채팅에 적지 않는다.
3. 알림이 오는지 미리 보려면 `backend/.env`에 주소를 잠시 넣고 `backend`에서 `npm run alert:test`를 실행한다. 확인한 뒤 지운다 (남겨 두면 로컬 개발 중 오류도 알린다).

- 알리는 것: 5xx 응답, AI 생성 작업·자동 아이디어·요구사항 자료 분석의 백그라운드 실패, 채팅 스트리밍 중 실패, 처리되지 않은 예외(알린 뒤 종료하고 Railway가 다시 시작)
- 보내는 내용은 라우트 패턴이나 작업 종류, 상태 코드, 오류 종류뿐이다. 오류 원문은 Railway **Deploy Logs**에서 같은 시각을 찾아본다.
- 같은 오류는 30분에 한 번, 전체는 30분에 10건까지 보낸다. 줄인 횟수는 다음 알림에 적는다. 이 기록은 서버가 다시 시작되면 초기화된다.
- 서버가 아예 뜨지 않거나 응답하지 않는 상태는 알리지 못한다.

### 2단계 로그인 (비밀번호 + 메일 인증번호)

`/auth`에서 비밀번호가 맞으면 그 계정의 메일로 인증번호를 보내고, 번호까지 맞아야 들어간다. 확인은 백엔드 `requireAuth`가 세션마다 한다. 로컬 메일은 http://127.0.0.1:54324 에서 본다. 운영은 Supabase 대시보드에서 한 번 설정한다.

1. Magic link 메일 양식에 `supabase/templates/login-code.html` 내용을 붙여 넣는다. `{{ .Token }}`이 없으면 번호 없이 링크만 가서 로그인할 수 없다.
2. Email OTP 만료 시간을 600초로 맞추고, 공개 가입은 끄고, 이메일 변경 시 두 주소 모두 확인(Secure email change)은 켜 둔다.
3. 조직 멤버가 아닌 계정도 쓰거나 시간당 2번보다 자주 로그인하면 custom SMTP를 연결한다 ([기본 발송 제한](https://supabase.com/docs/guides/auth/auth-smtp)).

메일 장애로 로그인할 수 없으면 Railway Variables에 `TWO_STEP_LOGIN=off`를 넣어 잠시 비밀번호만으로 로그인한다. 복구되면 지운다.

배포 후에는 `/health` 응답을 확인하고 운영 사이트에서 로그인과 콘텐츠 목록 조회를 확인한다. DB와 인증까지 확인하려면 로그인 이후 API 요청이 성공해야 한다.

## 관련 문서

- [운영 가이드](docs/dashboard-ops-guide.md)
- [아키텍처](docs/ARCHITECTURE.md)
- [보안 가이드](docs/SECURITY.md)
