# AI Platform — Content Ops Dashboard
## Project Overview

기존 AI 채팅 플랫폼에 **Content Ops Dashboard**를 추가 확장한 풀스택 프로젝트.  
콘텐츠(계산기/리포트) 기획 → 문서 작성 → AI 생성 → 개발 요청 → 배포까지의 워크플로우를 관리한다.

---

## Tech Stack

| Layer | Stack |
|---|---|
| Frontend | Next.js 16 App Router, React 19, TypeScript, inline CSS |
| Backend | Express.js, Node.js 24 LTS (로컬 포트 4000) |
| DB | Supabase (PostgreSQL) + RLS |
| Auth | Supabase Auth (JWT Bearer token) |
| AI | Anthropic Claude API (기본 `claude-sonnet-5-5`, 채팅은 빠름·기본·깊게 선택) |
| Deploy | Railway Railpack (backend) / Vercel (frontend) |

`/`는 통합 홈인 `/portal`로 이동한다. 네 서비스에서 오늘 확인할 것을 모아 보여 주고, 여기서 Content Ops, 나만의 AI, AA Workbench, Casebook을 선택한다. 개인 대시보드 라우트는 `frontend/app/(my-ai)/`, API는 `backend/routes/my-ai/`에 있다. AA Workbench(아키텍처 설계 도구)는 아래 "AA Workbench" 절을 본다. 설치 순서는 [README](README.md)를 참조한다.

---

## Monorepo Structure

```
ai-platform-ioil/
├── frontend/               # Next.js app (port 3000)
│   ├── app/
│   │   ├── (ops)/          # Content Ops 라우트 그룹 (공통 Sidebar 레이아웃)
│   │   │   ├── layout.tsx  # Sidebar + auth check
│   │   │   ├── dashboard/  → /dashboard
│   │   │   ├── contents/   → /contents, /contents/new, /contents/[id]/*
│   │   │   ├── jobs/       → /jobs
│   │   │   ├── documents/  → /documents
│   │   │   ├── deployments/→ /deployments
│   │   │   ├── prompt-library/ → /prompt-library
│   │   │   ├── templates/  → /templates
│   │   │   ├── ai-usage/   → /ai-usage
│   │   │   └── settings/   → /settings
│   │   ├── portal/         → /portal (통합 홈)
│   │   ├── (my-ai)/, (aa)/, (casebook)/ # 나머지 서비스 (아래 각 절)
│   │   ├── chat/           → /chat (기존 채팅 UI)
│   │   └── auth/           → /auth
│   ├── components/
│   │   ├── Sidebar.tsx         # 좌측 메뉴 (Content Ops·AA·Casebook 공통, 접기)
│   │   ├── shell/              # 서비스별 레이아웃 (로그인 확인 + 메뉴)
│   │   ├── ServiceNav.tsx      # 서비스 이름 표시, 서비스 전환
│   │   ├── Icon.tsx            # 이름으로 쓰는 아이콘
│   │   ├── Card.tsx            # Card, CardHeader, CardTitle, EmptyState, LoadError, Divider
│   │   ├── Button.tsx          # variant: primary|secondary|ghost|danger
│   │   ├── PageHeader.tsx      # title + badge + breadcrumbs + actions 슬롯
│   │   ├── StatusBadge.tsx     # ContentStatusBadge, DocStatusBadge, JobStatusBadge, DeployStatusDot
│   │   └── PipelineStepper.tsx # 파이프라인 스텝 표시 + 클릭 전환
│   └── lib/
│       ├── api.ts              # 모든 API 호출 함수 (buildQuery 헬퍼 포함)
│       └── supabase.ts         # Supabase 클라이언트
├── backend/
│   ├── app.js                  # Express 앱 구성 + ROUTES 목록 (테스트가 불러옴)
│   ├── index.js                # 서버 실행 + 스케줄러 시작
│   ├── lib/
│   │   ├── activity.js         # logActivity() 헬퍼
│   │   └── scheduler.js        # 선택적 자동 아이디어 생성 (매일 자정 KST)
│   └── routes/
│       ├── auth.js, chat.js, conversations.js, tasks.js
│       ├── home.js             # 통합 홈 요약
│       ├── my-ai/, aa/, casebook/ # 서비스별 라우트 (아래 각 절)
│       ├── ideas.js            # 아이디어 조회 + 선택
│       ├── contents.js         # Content Ops CRUD + /transition + /stats + /check-similarity + /auto-generate
│       ├── documents.js        # 문서 CRUD + /approve
│       ├── generate.js         # AI 생성 (ideas/plan/design/dev-request)
│       ├── jobs.js             # 생성 작업 조회 + retry + skip
│       ├── git.js              # Git 변경 기록
│       ├── deployments.js      # 배포 기록 + mark-success
│       ├── activity.js         # 활동 로그 조회
│       ├── prompts.js          # 프롬프트 라이브러리 CRUD
│       ├── templates.js        # 문서 템플릿 CRUD
│       └── ai-usage.js         # 기능별·월별 AI 사용량과 예상 비용
└── supabase/
    ├── config.jsonc            # Supabase CLI 설정 (로컬 스택)
    ├── migrations/             # DB 스키마의 원본 (baseline부터 순서대로)
    └── legacy/                 # 예전 SQL Editor용 파일 (참고용, 적용하지 않음)
```

---

## Database Tables (Content Ops)

| 테이블 | 설명 |
|---|---|
| `content_items` | 콘텐츠 아이템 (title, status, content_type, category 등) |
| `content_ideas` | AI 생성 아이디어 (content_item에 연결) |
| `documents` | 문서 (plan/design/dev_request, status: draft/reviewed/approved) |
| `generation_jobs` | AI 생성 작업 큐 (status: queued/running/done/failed/skipped) |
| `git_changes` | Git 브랜치/커밋/PR 기록 |
| `deployments` | 배포 기록 (platform, environment, deploy_url) |
| `activity_logs` | 모든 변경 이벤트 로그 |
| `prompt_library` | 재사용 가능한 프롬프트 저장소 |
| `doc_templates` | 문서 생성 템플릿 |
| `ai_usage` | Claude 호출별 사용량 (모든 서비스) |

### Content 파이프라인 상태 전환
```
idea → planned → designed → ready_dev → in_dev → deployed → archived
```
- 문서 승인은 상태를 앞으로만 옮긴다. 이미 지난 단계의 문서를 다시 승인하면 상태는 그대로 (`statusAfterApproval()`)
- Plan 승인 → `planned`
- Design 승인 → `designed`
- Dev Request 승인 또는 수동 전환 → `ready_dev`
- 파이프라인 스텝 클릭으로 앞뒤 한 단계 전환 가능 (layout.tsx에서 처리)
- `archived` 전환: `idea`·`deployed`는 헤더 보관 버튼, 모든 단계는 개요 탭의 상태 변경
- `archived` → `idea`: 헤더 복원 버튼

### generation_jobs status
`queued / running / done / failed / skipped`  
※ baseline 마이그레이션에 포함되어 있다 (예전에 운영에 수동으로 적용한 SQL):
```sql
ALTER TABLE generation_jobs DROP CONSTRAINT generation_jobs_status_check;
ALTER TABLE generation_jobs ADD CONSTRAINT generation_jobs_status_check
  CHECK (status IN ('queued','running','done','failed','skipped'));
```

---

## 구현 완료된 화면 (전체)

| Phase | 화면 | 경로 | 상태 |
|---|---|---|---|
| Phase 1 | DB Schema | `supabase/legacy/schema_content_ops.sql` (현재는 `supabase/migrations/`) | ✅ |
| Phase 2 | 백엔드 API 전체 | `backend/routes/*.js` | ✅ |
| Phase 3 | 레이아웃 + 공통 컴포넌트 | `components/`, `(ops)/layout.tsx` | ✅ |
| Phase 4 P0 | Dashboard | `/dashboard` | ✅ |
| Phase 4 P0 | Contents List | `/contents` | ✅ |
| Phase 4 P0 | New Content Wizard | `/contents/new` | ✅ |
| Phase 4 P0 | Content Overview | `/contents/[id]/overview` | ✅ |
| Phase 4 P0 | Plan 탭 | `/contents/[id]/plan` | ✅ |
| Phase 4 P0 | Design 탭 | `/contents/[id]/design` | ✅ |
| Phase 4 P0 | Dev Request 탭 | `/contents/[id]/dev-request` | ✅ |
| Phase 4 P1 | Ideas 탭 | `/contents/[id]/ideas` | ✅ |
| Phase 4 P1 | Git 탭 | `/contents/[id]/git` | ✅ |
| Phase 4 P1 | Deploy 탭 | `/contents/[id]/deploy` | ✅ |
| Phase 4 P1 | Activity 탭 | `/contents/[id]/activity` | ✅ |
| Phase 4 P1 | Jobs 목록 | `/jobs` | ✅ |
| Phase 5 | Documents 목록 | `/documents` | ✅ |
| Phase 5 | Deployments 목록 | `/deployments` | ✅ |
| Phase 5 | Prompt Library | `/prompt-library` | ✅ |
| Phase 5 | Templates | `/templates` | ✅ |
| Phase 5 | Settings | `/settings` | ✅ |
| 운영 | AI 사용량 | `/ai-usage` | ✅ |

---

## 주요 규칙 & 패턴

### API 호출 (frontend/lib/api.ts)
- `buildQuery(params)` 헬퍼 반드시 사용 — `undefined` 값이 `"undefined"` 문자열로 직렬화되는 버그 방지
- 절대 `new URLSearchParams(params as any)` 직접 사용 금지

### 백엔드 인증
- 모든 라우트에 `requireAuth` 미들웨어 적용
- 로그인은 비밀번호 + 메일 인증번호 2단계. `requireAuth`가 두 단계를 모두 마친 세션만 통과시킨다 (`backend/lib/twoStep.js`, `docs/SECURITY.md`)
- Supabase service role key로 DB 접근 (RLS 우회 가능)
- `req.user.id` = Supabase user UUID
- 라우트에서 난 예외는 `app.js`가 `ROUTES` 전체에 건 `lib/asyncRoutes.js`가 에러 핸들러로 보낸다. 라우트 파일에서 따로 감싸지 않아도 서버가 종료되지 않는다

### 화면의 CSP (`frontend/proxy.ts`, `frontend/lib/csp.ts`)
- 화면이 불러오거나 연결할 수 있는 곳은 `lib/csp.ts`의 목록뿐이다. 새 외부 주소를 쓰면 여기에 더하고 `e2e/csp.spec.ts`의 화면 목록도 맞춘다
- nonce가 필요해서 모든 화면을 요청마다 그린다(`app/layout.tsx`의 `connection()`). Vercel 함수는 서울(`vercel.json`의 `icn1`)에서 돈다
- `CSP_ENFORCE=true`면 막고, 없으면 콘솔에 기록만 한다. E2E는 늘 막는다

### UI 디자인 원칙
기준 문서는 `docs/plan/브랜드-디자인-기획서-v1.md`. 모든 화면이 아래를 따른다.
- 색은 `frontend/app/globals.css`의 토큰만 쓴다 (`var(--surface)`, `var(--text)` 등). 화면 파일에 HEX를 적지 않는다
- 토큰은 `data-theme="dark" | "light"`가 붙은 요소 안에서만 값이 있다. 테마는 경로가 정한다 (나만의 AI는 light, 나머지는 dark). `data-service`가 붙은 요소 안에서는 `--accent`가 그 서비스 색이다. 둘 다 서비스별 `layout.tsx`가 붙인다
- 서비스 색(`--accent-*`)은 서비스 이름 앞 표시, 현재 메뉴, 포털 카드 표시에만 쓴다. 주요 버튼은 무채색(`ui-btn ui-btn-primary`)
- 글라스모피즘, 그라데이션, 빛 번짐 효과를 쓰지 않는다. 글자는 12px 이상, 상태는 색과 글자를 함께 표시한다
- 아이콘은 `components/Icon.tsx`(`<Icon name="check" />`, 내부는 `lucide-react`), 로고는 `components/Brand.tsx`. 이모지와 특수문자를 아이콘으로 쓰지 않는다
- 절대 Tailwind 사용 금지. 스타일은 inline CSS로 쓰고, inline으로 안 되는 hover·focus·disabled만 `globals.css`의 `ui-*` 클래스를 쓴다 (그 요소의 배경·글자·테두리색은 inline에 적지 않는다)
- 색 토큰 뒤에 투명도를 붙이지 않는다 (`${color}30` 불가). `color-mix()`를 쓴다
- 누를 수 있는 `div`·`tr`에는 `lib/clickable.ts`의 `clickable()`·`clickableRow()`를 펼쳐 넣는다 (키보드로도 동작). 가능하면 `button`을 쓴다
- 상태 표시는 `StatusBadge.tsx`의 `StatusText`(점 + 글자). 메뉴와 버튼은 한국어, 고유명사와 기술 용어는 영어
- 차트에서 항목 구분은 무채색 농도 + 이름(예외: 가계부 지출 카테고리는 `lib/my-ai/category-color.ts`의 정해진 색 `--cat-*` + 이름), 자산 증감은 `--gain`(빨강)·`--loss`(파랑)와 부호
- 예외: AA 캔버스의 분류 색(`--aa-*`)은 아이콘에만 쓴다. Mermaid·README로 내보내는 글 안의 기호는 바꾸지 않는다
- 데스크톱이 기본이다. 720px 이하는 공통 틀만 맞춘다: 메뉴 서랍(`Sidebar.tsx`), 제목 줄 줄바꿈, 44px 버튼, 16px 입력 글자. 규칙은 `globals.css`의 "좁은 화면" 한 곳에 두고, 폭 기준을 바꾸면 `hooks/useDrawer.ts`와 `hooks/usePhoneDetail.ts`의 `matchMedia`도 고친다. AA Studio 편집은 데스크톱 전용이고, 휴대폰에서는 보기 화면이 열린다
  - 새 화면의 틀은 `ui-shell`·`PageHeader`·`ui-page-actions`, 두 칸 카드는 `ui-split`을 쓴다. 나만의 AI의 칸 나누기는 `ui-cols-*`, 입력창은 `ui-dialog`, 목록과 상세는 `ui-pair`와 `hooks/usePhoneDetail.ts`(좁으면 하나씩 보이고 뒤로 가기로 목록에 돌아온다)를 쓴다. 칸 비율을 화면이 정할 때는 `ui-grid`와 `--cols`, 표는 `ui-stack-table`(제목 칸에 `ui-cell-main`, 값만 보고 알 수 없는 칸에 `data-label`), 칸으로 만든 목록은 `ui-list`·`ui-list-row`를 쓴다. 메뉴 서랍의 동작은 `hooks/useDrawer.ts`에 있다. 좁아져도 버튼이 화면 밖으로 나가지 않게 하고, 넓은 표는 `overflow: auto` 안에 둔다 (`frontend/e2e/mobile.spec.ts`)

### Content [id] 탭 레이아웃
- `frontend/app/(ops)/contents/[id]/layout.tsx` 에서 탭 네비게이션 + 상태 전환 관리
- 새 탭 추가 시 layout.tsx의 `TABS` 배열에 추가 필요
- 파이프라인 스텝 클릭 → `handleTransition()` → `transitionContent()` API 호출

### PipelineStepperFull (PipelineStepper.tsx)
- `onTransition?: (status: ContentStatus) => void` — 클릭 핸들러
- `transitioning?: boolean` — 전환 중 비활성화
- 지금 상태에서 허용된 스텝만 버튼(`frontend/lib/content-status.ts`), 나머지는 글자. archived는 스텝에 없다

### JSON 파싱 (parseJsonSafe)
Claude API 응답이 ```json 마크다운 블록으로 감싸지는 경우 대비한 헬퍼는 `backend/lib/parseJsonSafe.js` 한 곳에 있다.
`generate.js`, `contents.js`, `scheduler.js`는 이 모듈을 `require`해서 쓴다. 파일마다 복사해 넣지 않는다.

### AI 응답 저장 (pickIdeaFields)
Claude가 만든 아이디어 JSON은 `backend/lib/ideaFields.js`의 `pickIdeaFields()`로 허용 필드만 골라 저장한다.
AI 응답을 insert에 그대로 펼쳐 넣지 않는다 (`content_item_id` 등이 프롬프트 인젝션으로 덮어써질 수 있음).

### 콘텐츠 상태 전이 규칙
허용 전이 표(`VALID_TRANSITIONS`)는 `backend/lib/contentStatus.js`에 있다 (`canTransition()`, `allowedTransitions()`).
화면용 사본은 `frontend/lib/content-status.ts`이고, 두 표가 다르면 `frontend/test/content-status.test.mjs`가 실패한다. 규칙을 바꾸면 둘 다 고친다.

### Claude 모델과 호출 (lib/claude.js)
- 모델 이름은 `backend/lib/claudeModels.js`에만 적는다. 화면용 사본은 `frontend/lib/chat-models.ts`이고, 다르면 `frontend/test/chat-models.test.mjs`가 실패한다
- 호출은 `lib/claude.js`의 `askClaude()`(스트리밍은 `streamClaude()`)만 쓴다. 응답의 첫 블록은 생각(thinking)일 수 있으므로 `content[0]`을 바로 읽지 않는다 (`readText()`)
- `maxTokens`는 생각에 쓰는 토큰까지 포함한 한도다
- 호출할 때 `userId`와 `feature`를 반드시 넘긴다. `lib/claude.js`가 호출마다 `ai_usage`에 사용량을 남긴다 (아래 AI 사용량)
- 채팅 요청의 `model`은 `fast`·`basic`·`deep`만 받는다. 없으면 `basic`, 다른 값은 400

### 통합 홈 (`/portal`, `GET /api/home`)
- 무엇을 보여 줄지는 `backend/lib/home.js`(순수 함수), 조회는 `routes/home.js`, 순서·문구·이동할 주소는 `frontend/lib/portal.ts`의 `KINDS`
- 서비스마다 따로 불러오고 실패한 서비스는 `null`로 보낸다 (나머지는 그대로 보인다)
- 금액과 메모 내용은 보이지 않는다. Casebook 개선과 새 추천 공고는 개수만 보여 준다

### AI 사용량 (`/ai-usage`, `GET /api/ai-usage`)
- `ai_usage`: 호출마다 사용자·기능·모델·입력/출력 토큰·시각 한 행. 프롬프트·응답·콘텐츠 ID는 넣지 않는다. 기록에 실패해도 로그만 남기고 AI 기능은 계속한다 (`lib/aiUsageLog.js`)
- 기능 목록은 `lib/aiUsage.js`의 `AI_FEATURES`. Claude를 부르는 기능을 더하면 여기에 이름을 더하고 `test/api/aiUsage.test.js`에 케이스를 추가한다
- 비용은 저장하지 않고 조회할 때 `claudeModels.js`의 `MODEL_PRICES`로 호출마다 계산한다. 모델을 바꾸면 공식 문서에서 단가를 확인해 같이 고친다. 단가가 없는 모델은 비용을 비워 둔다
- 이 테이블이 생기기 전의 `messages.tokens_used`·`generation_jobs.tokens_used`는 입력+출력 합계뿐이라 비용으로 바꾸지 않는다

### AI 호출 제한 (aiRateLimit)
Claude를 호출하는 라우트에는 `requireAuth` 뒤에 `aiRateLimit` 미들웨어를 붙인다.
기본 10분당 30회, `AI_RATE_LIMIT_WINDOW_MS` / `AI_RATE_LIMIT_MAX`로 조정.

### 오류 알림 (backend/lib/errorAlert.js)
- 5xx 응답은 `middleware/alertServerErrors.js`가 자동으로 알린다. 응답이 없는 백그라운드 작업의 `catch`에는 `alertError({ where, kind: errorKind(err) })`를 넣는다
- `err.message`를 알림에 넣지 않는다 (사용자 값이 섞일 수 있음). `where`에는 고정 문구만 쓴다. 규칙은 `docs/SECURITY.md` 7절

### AI 생성 패턴 (backend/routes/generate.js)
- 문서 생성은 `createJob()`으로 작업을 등록하고 `runInBackground()`로 같은 서버 프로세스에서 실행
- 도는 동안 `lib/generationJobs.js`의 `keepAlive()`가 30초마다 `updated_at`을 갱신한다. 3분 넘게 소식이 없는 작업은 `/api/jobs`를 조회할 때 `failed`로 바뀌어 재시도할 수 있다
- 생성 결과는 `documents` 테이블에 저장
- 각 생성 후 `logActivity()` 호출
- Design 생성 시 `doc_templates`에서 템플릿 조회 후 systemPrompt에 주입

### 자동 아이디어 생성 스케줄러 (backend/lib/scheduler.js)
- 활성화 시 매일 UTC 15:00 (KST 00:00) 실행
- Railway 운영에서는 `SCHEDULER_USER_ID`를 제거해 비활성화했다. 유효한 Supabase 사용자 UUID를 설정하면 서버 기동 시 등록된다.
- 계산기 1개 + 리포트 1개 생성 (Claude 1 call → 2 content_items → 2 ideas)
- 카테고리 로테이션: 최근 25개 콘텐츠에 없는 `PRIORITY_CATEGORIES` 우선 선택 (`lib/contentIdeaPolicy.js`의 `pickTodayCategory()`, 수동 `/api/contents/auto-generate`도 같은 함수)
- notes 필드: `제휴 힌트: {hint}\n확장 시리즈: {expansion}` 형식으로 저장
- activity_logs metadata: `{ scores, auto_generated: true }`

### AA Workbench (`/aa`)
아키텍처를 그리고 검증·버전 관리·외부 AI 리뷰까지 하는 도구. 구조는 `docs/ARCHITECTURE.md`, 접근 경계는 `docs/SECURITY.md`를 본다.
- 화면 `frontend/app/(aa)/aa/`, 컴포넌트 `frontend/components/aa/`, 로직 `frontend/lib/aa/`. Studio 상태는 Zustand(`studio-store.ts`), 캔버스는 `@xyflow/react`
- 모델 변경은 `lib/aa/model-ops.ts` 순수 함수로만 한다. 삭제는 store의 `requestDelete` 한 곳. 좌표는 `parentId`가 있으면 부모 그룹 기준 상대 좌표
- 레이어 연결(아래쪽 띠, 연결 현황표)은 `lib/aa/layer-links.ts`가 `realizes`·`clusterRef`·흐름 참여에서 계산하고 저장하지 않는다. 보고 있는 Logical 컴포넌트는 store의 `linkedIds`에 두고, View를 옮기면 그 짝을 고른다. `external` 타입은 실행 위치 집계에서 뺀다
- 내부 구성(Drill-down)은 `ownerComponentId`가 있는 kind `logical` View다. 최상위는 `view_logical` 하나이고 한 단계만 있다(V20). Logical View를 찾을 때 `kind === 'logical'`이 아니라 id `view_logical`을 쓴다. 이름·주인 규칙은 `backend/lib/aa/detail-views.js`와 `frontend/lib/aa/detail-views.ts`에 있고, 바꾸면 둘 다 고친다(`frontend/test/aa/detail-views.test.mjs`가 견준다)
  - 내부에만 그려진 컴포넌트는 주인과 함께 배포된다고 보고 실행 위치·구현 집계에서 뺀다. 요구사항 연결은 이은 컴포넌트에만 두고 부모로 옮기지 않는다
  - 주인을 지우면 내부 구성과 거기에만 있던 컴포넌트도 지운다. 주인은 Logical에서 노드만 뺄 수 없다
- 휴대폰 보기(`StudioViewer.tsx`): `StudioEntry.tsx`가 폭 720px 이하나 눕힌 휴대폰이면 연다. 편집 스토어의 `load()`는 끊긴 연결을 고쳐 저장할 수 있어 쓰지 않고, 읽기 API만 부른다. 캔버스 노드는 편집 Studio와 함께 쓰므로, 노드에 편집 동작을 더하면 `useViewer()`가 있을 때 막는다
- 장애 영향(Inspector의 [장애 영향 보기])은 `lib/aa/failure-impact.ts`가 고른 노드에서 관계를 거슬러 올라가며 계산하고 저장하지 않는다. 정도는 멈춤·영향·영향 가능·일부 영향이고 관계의 `onFailure`로 정한다. 일부 영향에서는 더 번지지 않는다. 배치안에서 고르면 그 실행 구성(`layerCoverage`의 plan) 안에 남은 구현체만 여유분으로 센다
- AWS·VM·K8s 노드의 사양·수량 글자와 상자(계정·VPC·AZ·환경·구역)의 합계는 `lib/aa/aws-capacity.ts`가 속성에서 계산하고 저장하지 않는다. 규격에서 vCPU·메모리를 계산하는 것은 비율이 일정한 c·m·r 5세대 이상뿐이고, 나머지는 직접 적는다
- VM·물리 서버의 대수를 비웠으면 `machineOf().counted`가 false다. 1대로 세거나 보이지 않고 '대수를 적지 않음'으로 둔다. 가상화 호스트(`isVirtualHost()`)의 CPU·메모리는 그 위의 VM과 겹치므로 합계에 넣지 않는다
- 온프레미스 타입: 물리 서버 `dep.host`(VM이나 Process를 담는다), 직접 운영 DB `dep.database`, 스토리지 `dep.storage`, 방화벽 `dep.firewall`, 전용선 `dep.line`. 관리형 서비스로 세지 않는다. DB의 `role`에서 읽기·보관은 주 DB를 대신하는 것으로 보지 않는다. 방화벽·전용선은 장애 영향에서 지나가는 길이고, 로드밸런서처럼 나머지로 돌려보낸다고 보지 않는다
- K8s 타입: Pod를 띄우는 것은 `aws-capacity.ts`의 `K8S_WORKLOADS`, 복제 수를 세는 것은 `K8S_REPLICATED`(Deployment·StatefulSet)다. CronJob·Job·DaemonSet은 '한 대뿐인 구성'으로 세지 않는다. `k8s.config`(ConfigMap·Secret)에는 종류만 적고 값을 적을 칸을 만들지 않는다
  - 직접 운영하는 클러스터는 `clusterRef`가 없는 K8s View이고 노드를 `k8s.node`로 그린다. AWS 구성도에 `aws.nodegroup`이 있으면 이어진 K8s View의 노드는 합계에 넣지 않는다
  - 장애 영향에서 Gateway는 돌려보내는 곳, Egress는 지나가는 길이다. HPA·PDB·NetworkPolicy·설정·볼륨·노드에서는 앞으로 번지지 않는다(`NOT_CALLERS`)
- AWS에서 이중화·개수를 점검하는 것만 전용 타입으로 둔다(NLB·NAT·ElastiCache·MSK). 나머지는 `aws.service`다. 인스턴스·노드·브로커 수는 `managedCount()`, 영역 하나가 멈춰도 이어지는지는 `survivesZone()`(`aws-capacity.ts`)이 정한다. 점검은 하나라고 적었거나 NAT를 영역 하나에만 그렸을 때만 알린다
  - RDS의 `aurora`를 켠 읽기 DB만 주 DB를 대신한다고 본다. RDS의 Multi-AZ 점검은 서버 경고(V16)가 맡는다
- 관계의 프로토콜 목록은 `model-ops.ts`·`importers/mermaid-flowchart.ts`·`intake-model.ts`·`backend/lib/aa/detail-assist.js`에 있고, 더하면 모두 고친다. `SFTP`·`파일`은 답을 기다리지 않는 연계라 timeout을 묻지 않고 장애 영향은 일부 영향이다. `전문`은 기다린다. 주기(`cycle`)는 `calls` 관계의 60자 이하 글이고, 상대 기관의 주소나 전문 번호를 적을 칸은 만들지 않는다
- 관계 이름의 자리는 `graph-mapper.ts`가 `placeLabels()`로 정하고, 노드와 상자 제목줄(`titles`)을 피한다. `ContainerNode.tsx`의 제목줄이나 합계 자리를 바꾸면 같이 고친다
- 자동 정렬은 `lib/aa/auto-layout.ts`(ELK 입력·AZ 줄 맞춤·검사)와 `layout-engine.ts`(Web Worker, 처음 누를 때 불러옴). store의 `alignView`가 되돌리기 한 번으로 넣고, 실패하거나 그사이 모델이 바뀌면 결과를 버린다. 선 경로는 `edge-routes.ts`가 상자 위치에서 계산하고 저장하지 않는다. 같은 두 상자를 잇는 선은 나란히 벌린다
- 표현 수준(개요·상세·기술)은 `detail-level.ts`. 브라우저에만 저장하고 모델에 넣지 않는다. 정렬은 가장 큰 기술 수준 크기로 계산한다
- 배치 초안(배치안 줄의 [초안 만들기], `lib/aa/draft-views.ts`)은 Logical을 정해진 규칙으로 Deployment(VM·PaaS)·AWS(EKS·EC2)·K8s에 옮긴다. AI를 쓰지 않는다. 기본값과 이유는 `suggest()`, 고를 수 있는 곳은 `choicesFor()`에 둔다. Logical에 없는 사양·대수·CIDR은 지어내지 않고 비워 두며, timeout·인증은 Logical 관계에만 둔다. 저장은 store의 `applyImport`
  - 있던 배치안에는 빠진 것만 오른쪽에 더하고 있던 노드는 옮기지 않는다. AWS는 빈 배치안에만 넣는다. 외부 시스템은 AWS에만 `aws.system`으로 그린다(일반 배치안은 Logical 참조 노드를 받지 않는다). Logical 타입을 더하면 `draft-views.test.mjs`가 모든 타입을 넣어 본다
- 서버 표 넣기(Deployment 탭)는 붙여넣은 표를 브라우저에서만 읽어 새 배치안 하나로 만든다(`server-table.ts`, 저장은 store의 `applyImport`). 시스템·환경·역할·OS·미들웨어·DB·사양이 같은 서버를 VM 하나로 묶고 `count`를 더한다. 읽지 못한 줄은 이유와 함께 보이고, 서버 이름·IP는 고른 경우에만 설명에 적는다. 연결은 추측하지 않는다
- Excel 목록 내보내기(Studio의 Excel)는 브라우저에서만 만든다. 시트 4개의 내용은 `inventory.ts`, 파일은 `xlsx.ts`(+`zip.ts`)다. 글자 칸은 모두 `inlineStr`로 넣어 수식이 되지 않게 한다. `xlsx.ts`를 고치면 실제 Excel에서 복구 경고 없이 열리는지 확인한다
- 이미지·PPTX 내보내기(Studio의 이미지·PPT)는 브라우저에서만 만든다. `diagram-scene.ts`가 `toFlow` 결과를 도형 목록으로 바꾸고 `diagram-export.ts`(SVG·PNG)와 `pptx.ts`(+`zip.ts`)가 같은 목록을 그린다. 캔버스 노드의 모양을 바꾸면 `diagram-scene.ts`도 같이 고친다. 상자 색은 `palette-meta.ts`의 `containerLook()`, 선은 `edge-look.ts`를 캔버스와 함께 쓴다. PPTX의 관계는 상자에 붙은 연결선이고, 꺾임이 0·2·4번이 아니면 자유형이다. PPTX 구조를 고치면 실제 PowerPoint에서 복구 경고 없이 열리는지 확인한다
  - 슬라이드 구성(표지·목록·범례·숨긴 용도 안내·쪽 번호)은 `slides.ts`의 `buildSlides()`가 정하고, `pptx.ts`와 창의 미리보기(`drawSlide`)가 같은 결과를 그린다. 범례는 그림에 실제로 쓰인 표시만 `Scene.legend`에 모은다. 선 모양이나 표시를 더하면 여기도 더한다
  - 슬라이드 글자가 7pt보다 작아지면 `diagram-split.ts`가 전체 그림 뒤에 나눈 장을 붙인다. 노드 자리는 바꾸지 않고, 다른 장과 이어지는 관계는 글로 적는다
- 연결선 용도(업무·데이터·인증)는 `calls` 관계의 `purpose`다. 비어 있으면 `relation-purpose.ts`가 양 끝의 유형·이름에서 어림하고 모델에 저장하지 않는다. 값 목록은 `architecture-validator.js`의 `PURPOSES`와 같아야 한다. 선 켜고 끄기(`LineFilterBar.tsx`)는 화면 상태이고, 용도와 운영 설계 레이어를 한 집합(`LineKey`)으로 다룬다
- 설계 점검(Studio의 점검, `lib/aa/design-check.ts`)은 적힌 값에서 한 대뿐인 구성·인증·timeout·모델 대체 경로·배치 누락·요구사항 미대응을 찾는다. 저장·발행을 막지 않고 결과를 저장하지 않는다. 적힌 값이 문제면 `risk`, 값이 없어 모르면 `blank`로 나눈다. 모양 검사와 서버 경고(V11·V16·V19)는 `architecture-validator.js`에 두고 여기서 다시 만들지 않는다. '확인함'은 항목 id로 브라우저에만 남으므로 id를 바꾸지 않는다
- API `backend/routes/aa/`. `/api/aa/projects/:projectId/*`는 `loadProject`가 소유권을 확인한다(없거나 남의 것 → 404). 하위 라우터는 `projects.js` 안에 붙인다
- 검증·정규화·해시·Diff·내보내기는 `backend/lib/aa/`. 컴포넌트 타입 정의는 `type-registry.json` 한 곳 (`/api/aa/meta/types`가 같은 객체를 `no-cache`로 내보냄)
- 타입을 더할 때는 `type-registry.json`만 고친다: `iconName`(`components/Icon.tsx`의 이름), `category`, `technologies`(추천 목록이고 직접 입력도 받는다. 버전·지원 종료일은 넣지 않는다). `version`을 올리고 `validator.test.js`의 개수를 맞춘다. 새 분류를 만들 때만 `palette-meta.ts`(순서·색)와 `globals.css`(`--aa-*`)도 고친다
- 참조 패턴은 `backend/lib/aa/patterns/*.json` 한 파일에 하나(`/api/aa/meta/patterns`). 넣기는 `frontend/lib/aa/pattern-ops.ts`의 `insertPattern()`(ID를 새로 만들고 있던 노드는 옮기지 않는다), 저장은 store의 `applyImport`. 고른 NFR 후보만 요구사항으로 등록하고, 되돌려도 요구사항은 남는다. 컴포넌트나 관계를 고치면 `cd frontend && node scripts/layout-patterns.mjs`로 좌표를 다시 계산하고 `version`을 올린다 (이미 넣은 설계는 바뀌지 않는다). 규칙은 `frontend/test/aa/patterns.test.mjs`가 검사한다
  - Logical 패턴은 최상위나 고른 컴포넌트의 내부 구성(`ownerId`, 없으면 만든다)에 넣는다. `innerOf`(어울리는 주인의 타입)가 있으면 내부 구성에만 넣는다
- AI 내부 구성 제안(`/api/aa/projects/:id/assist/detail`, `aa_assist`): 고른 컴포넌트·이웃·안쪽·연결된 요구사항만 보내고 추가할 컴포넌트와 관계만 받는다. 서버 `AA_ASSIST_ENABLED=true`, 화면 `NEXT_PUBLIC_AA_ASSIST=true`일 때만 열린다 (둘 다 기본 꺼짐)
  - 보낼 내용과 응답 거르기는 `backend/lib/aa/detail-assist.js`(순수 함수), 프롬프트·스키마는 `detail-assist-ai.js`, 모델은 `AA_ASSIST_MODEL`. 모델 ID 대신 N1·E1 같은 키를 보내고, 자유 속성(`custom`)과 노트는 보내지 않는다. 보내는 칸을 늘리면 `docs/SECURITY.md`도 고친다
  - 서버는 구성도를 바꾸지 않는다. 화면이 고른 것만 `frontend/lib/aa/detail-suggest.ts`로 조각을 만들어 `insertPattern()` → `applyImport`로 넣는다. 있던 컴포넌트는 `bound`로 잇는다
- DB는 `supabase/migrations/` (원래 블록별 정의는 `supabase/legacy/schema_aa_workbench.sql`). `aa_*` 테이블은 API 전용(anon·authenticated 권한 없음). Draft 저장은 `aa_save_draft` RPC (revision 다르면 409)
- 오류 응답은 `lib/aa/errors.js`의 `sendError()` (`{ error, code, details }`)
- 요구사항 자료 분석(Intake, `/api/aa/intakes`): PDF·Word·붙여넣기 → Markdown → Claude 2회(추출·구성) → 확인 → `aa_register_intake`로 한 번에 등록. 서버 `AA_INTAKE_ENABLED=true`일 때만 열리고 아니면 404. 화면은 `NEXT_PUBLIC_AA_INTAKE=true`일 때만 보인다 (둘 다 기본 꺼짐)
  - 화면 `/aa/intakes/new`(올리기), `/aa/intakes/[id]`(읽은 글 확인 → 분석 → 확인·등록), 컴포넌트 `components/aa/intake/`. 편집 상태·구성도 자동 배치·등록 본문은 `lib/aa/intake-model.ts` 순수 함수. 고치던 내용은 sessionStorage에만 둔다
  - E2E는 가짜 Claude 서버(`e2e/fake-claude.mjs`, 4180)가 답한다
  - `lib/aa/intake.js`(상태·백그라운드 작업·정리), `intake-read.js`(파일 읽기, 별도 스레드에서만), `intake-ai.js`(프롬프트·스키마), `intake-check.js`(원문 대조), `intake-register.js`(등록 검사). 모델은 `AA_INTAKE_MODEL`
  - 원본은 비공개 버킷 `aa-intake`에 두고 백엔드가 만든 짧은 유효 시간의 주소로만 올리고 연다. 지울 때는 파일을 먼저 지운다. 자료 원문과 AI 응답은 로그에 남기지 않는다
  - 테스트는 가상 문서(`backend/test/fixtures/intake-*`, `intake-word-*`는 Word 2021에서 저장)로만 한다. 실제 고객 자료를 넣지 않는다
- 결정 기록(ADR, `/aa/projects/[id]/decisions`): 비교표의 자동 칸은 `frontend/lib/aa/compare-plans.ts`가 설계에서 계산하고, 결정과 함께 글자로 저장한다. 나중에 설계를 고쳐도 판단 당시 값이 남고, 다르면 편집 화면이 다시 계산할지 묻는다. 길이 한도는 `backend/lib/aa/decision-rules.js`와 `compare-plans.ts` 두 곳에 있고 테스트가 견준다
  - 상태는 `proposed → accepted → superseded`. 내용은 제안일 때만 고치고 지운다. 채택·취소는 RPC `aa_set_decision_status`만 쓴다(대체되는 이전 결정의 상태를 함께 바꾼다)
  - 컴포넌트 연결의 원본은 모델의 `components[].decisionIds`다. 없는 결정은 저장할 때 `requirement-refs.js`가 뺀다. 결정은 버전에 묶이지 않는다
- AS-IS/TO-BE(`/aa/projects/[id]/transition`): 두 배치안을 Logical 컴포넌트 기준으로 `frontend/lib/aa/transition.ts`가 짝지어 계산하고 저장하지 않는다. 한쪽에만 적힌 값은 바뀐 것이 아니라 '적지 않음'이고, 위치(상자 이름)는 보여 주기만 한다. Excel은 `transitionSheets()`가 만든다. AI를 쓰지 않는다
- 단계와 근거: 배치안(deployment·aws·kubernetes View)의 `stage`는 `asis` 당시 이전·`tobe` 당시 이후·`proposal` 제안, 컴포넌트·관계의 `basis`는 `fact` 사실·`guess` 추정·`check` 확인 필요다(V21). 비우면 아무 데도 표시하지 않고 해시도 그대로다. 값과 이름은 `backend/lib/aa/basis.js`와 `frontend/lib/aa/basis.ts`에 있고 `basis.test.mjs`가 견준다
  - 배치안 이름은 `viewTitle()`이 단계를 붙여 만든다. 그림에는 추정·확인 필요만 표시한다(`BasisChip.tsx`와 `diagram-scene.ts`의 `basisTag`를 같이 고친다). 배치안을 복제하면 단계는 옮기지 않는다. AI 제안에는 보내지 않는다
- 프로젝트 파일(`.aa-project.json`, 목록 메뉴에서 내보내고 새 프로젝트 창에서 가져온다): 개요·Draft·요구사항·결정 기록만 담는다. 발행한 버전·리뷰·노트·원본 자료·커리어 연결은 넣지 않는다. 만들기와 검사는 `backend/lib/aa/project-file.js`(순수 함수), 저장은 `sample-project.js`의 `createSeededProject()`(실패하면 만든 프로젝트를 지운다)
  - 파일 안에서는 요구사항·결정을 코드로 잇고 가져올 때 새 ID로 바꾼다. 늘 새 프로젝트를 만들며 있던 것은 바꾸지 않는다. 요구사항이나 결정에 칸을 더하면 이 파일에도 더한다. 모양이 바뀌면 `VERSION`을 올리고 예전 파일도 읽게 한다
  - 실명이 든 프로젝트 파일은 저장소에 넣지 않는다 (공개 저장소)
- 커리어 연결: `aa_projects.career_project_id`만 저장하고 회사·기간·역할·성과는 개요 화면(`CareerLink.tsx`)이 볼 때마다 커리어에서 읽는다. AA에 같은 칸을 만들지 않는다. 경력을 지우면 연결만 풀린다. README·AI로 보내는 글에는 넣지 않는다
- 찾기(Ctrl+K)는 `quick-find.ts`가 모든 View의 노드·관계·API Flow와 화면 기능을 거른다. Studio에 기능 버튼을 더하면 `ArchitectureStudio.tsx`의 `commands`에도 넣는다
- 여러 개 한꺼번에 고치기는 `bulk-edit.ts`: 고른 유형이 모두 가진 속성만 보이고, 적은 칸만 `model-ops`로 바꾼다(되돌리기 한 번). 이름·설명은 넣지 않는다
- 발표 모드(`PresentMode.tsx`, 순서는 `present.ts`)는 `ViewerContext` 안에서 그려 편집하지 않는다. 밝기만 브라우저에 저장한다
- 기술 현황(`/aa/tech`, `/api/aa/tech`): 활성 프로젝트의 Draft에서 제품·버전을 `backend/lib/aa/tech-stack.js`가 볼 때마다 읽는다. 저장하는 것은 사용자별 확인 기록 `aa_tech_lifecycles`(종료일·출처·확인한 날·판단·근거)뿐이다. 표시 규칙은 `frontend/lib/aa/tech-format.ts`
  - 제품 이름·버전을 끊는 단위·확인 항목은 `tech-catalog.json`에 둔다. 지원 종료일은 넣지 않는다. `aliases`는 글 안에서 찾고, 다른 제품 이름의 앞부분이기도 한 짧은 이름(Oracle, Spring)은 칸 전체가 그 이름일 때만 맞는 `whole`에 넣는다. 제품 `key`는 저장된 기록이 쓰므로 바꾸지 않는다
  - 출처와 확인한 날이 없으면 판단은 '확인 필요'로만 남는다(API와 DB 모두 검사). 기본 지원과 연장 지원(유료)을 섞지 않는다. 호환 여부는 판정하지 않고 확인할 항목만 보인다
  - 날짜 후보는 서버가 endoflife.date에 카탈로그에 있는 제품 이름만 보내 가져온다. 설계 내용·버전·프로젝트 이름은 보내지 않는다. 자동으로 저장하지 않는다
- 배포 플래그: `NEXT_PUBLIC_AA_OPS_STRATEGY=false`면 운영 설계 팔레트·구조화 전략 폼을 숨긴다

### 나만의 AI 홈 (`/my-ai`, `GET /api/my-ai/home`)
- 확인할 일, 핵심 숫자(순자산·올해 자산 목표·이번 달 지출·저축 가능액), 추이 차트(순자산 12달, 가계부 6달), 모듈 위젯을 한 번에 받아 보인다. 모두 AI 없이 볼 때마다 계산하고 저장하지 않는다. 무엇을 언제 알릴지는 `backend/lib/myHome.js`(순수 함수), 조회는 `routes/my-ai/home.js`의 `LOADERS`, 순서·문구·이동할 주소는 `frontend/lib/my-ai/home.ts`의 `KINDS`
- 켜 둔 모듈만 모듈마다 따로 불러오고, 실패한 모듈은 `failed`에 넣어 화면에 알린다. 못 읽은 것을 '확인할 일 없음'이나 0으로 보이지 않는다
- 빠진 기록은 마지막 기록에서 7일(커리어 30일)이 지나면 알리고, 60일(커리어 180일)이 넘으면 그만 쓰는 것으로 보고 알리지 않는다. 자산 스냅샷은 월말 닷새 동안 그달 것이, 그 밖에는 지난달 것이 없을 때 알린다. 한 번도 기록하지 않은 모듈은 알리지 않는다
- 위젯은 모듈마다 대표 숫자 하나와 설명 한 줄이다. 숫자는 `myHome.js`의 `*Widget()`, 문구는 `home.ts`의 `WIDGETS`. 기록이 없는 모듈은 `null`, 못 불러온 모듈은 아예 없는 것으로 구분한다. 자산·가계부는 숫자와 차트로 보이므로 위젯이 없다. 차트는 `components/my-ai/HomeCharts.tsx`
- 공고와 관심 단지 조회는 `lib/recruit/today.js`(통합 홈과 함께)·`lib/realestate/watches.js`(부동산 화면과 함께)를 쓴다

### 나만의 AI 가계부의 목표와 예산 (`/my-ai/budget`)
- 계산은 `backend/lib/budgetPlan.js` 한 곳(월별 목표 나누기, 누적 실적, 고정비·변동비 구성, 예산 대비, 핵심 분석)이고, 화면은 `GET /api/my-ai/budget/overview`(월별)와 `/yearly`의 `progress`(연간)를 보이기만 한다. 핵심 분석은 AI를 부르지 않는다
- '저축'은 모두 수입−지출인 저축 가능액이다. 실제로 적립한 금액이 아니므로 화면에도 그렇게 적는다
- 고정비는 '고정비 적용'으로 넣었거나(`fixed_item_id`) 직전 두 달에 같은 카테고리·메모로 있던 지출이다. 카테고리 예산을 정하지 않으면 켜 둔 고정비의 합을 예산으로 쓴다
- 연간 실적은 이번 달까지 중 내역이 있는 마지막 달까지만 센다 (앞날 내역 제외)
- DB `budget_savings_goals`(`month_amounts`에는 따로 정한 달만)·`budget_category_budgets`는 API 전용. 화면은 `components/my-ai/budget/`, 입력·표시 규칙은 `lib/my-ai/budget-plan.ts`

### 나만의 AI 통합 입력 (홈, `POST /api/my-ai/quick-entry/parse`)
- 한 칸에 적은 글을 Claude(`ENTRY_MODEL`, 저렴한 모델)가 가계부·학습·건강·커리어·육아 기록 후보로 나눈다. 켜 둔 모듈만 쓴다. 서버는 저장하지 않고, 화면에서 확인하고 고친 것만 모듈마다 있던 API로 저장한다. 새 기록만 만들고 수정·삭제는 하지 않는다
- 모듈의 칸·고를 수 있는 값·지시문·응답 거르기는 `backend/lib/quickEntry.js`(순수 함수), 확인 화면의 규칙은 `frontend/lib/my-ai/quick-entry.ts`다. 칸을 바꾸면 둘 다 고친다 (`frontend/test/my-ai/quick-entry.test.mjs`가 견준다). 저장하는 모양은 그 모듈의 입력창과 같아야 한다
- 쓰던 카테고리·과목은 같은 이름으로 기록되게 함께 보낸다. 아이 이름은 보내지 않고 서버가 맞춘다. 적은 글과 응답은 저장하거나 로그에 남기지 않는다. 보내는 것을 늘리면 `docs/SECURITY.md`도 고친다

### 나만의 AI 리포트 (`routes/my-ai/reports.js`)
- 리포트마다 자료의 기간·잠정 여부·주의할 점·출처를 `metadata.basis`에 남기고 화면은 `components/my-ai/ReportBasis.tsx`로 보인다. 기간 규칙은 `backend/lib/reportBasis.js`
- 자산은 오늘이 아니라 마지막 스냅샷의 달로 만들고 가계부도 같은 달을 쓴다. 건강·학습·육아는 최근 7일, 커리어는 고른 달(없으면 마지막 업무 기록의 달). 자료가 없으면 422로 알리고 AI를 부르지 않는다
- 끝나지 않은 달은 '잠정', 같은 기준으로 다시 만들면 제목에 v2를 붙인다. 예전 리포트는 지우지 않는다
- 뉴스·부동산만 `askClaudeWithSearch()`로 웹을 검색한다(버튼을 눌렀을 때만, 최대 5번). 출처가 하나도 없으면 저장하지 않는다. 검색 요금(1,000번에 $10)은 `ai_usage`에 남지 않는다. 다른 리포트에는 시장 상황을 짐작해 쓰지 말라고 지시한다
- 목표 달성은 `lib/assetGoals.js`가 기록에서 계산한다(연간 목표는 그 해 기록만). 스냅샷·목표가 바뀌면 `syncAssetGoals()`가 달성 표시와 마일스톤을 맞춘다

### 나만의 AI 커리어 (`/my-ai/career`)
탭은 대시보드(기본), 이력(`?tab=history`, 회사·학력·자격증), 프로젝트(`projects`, 목록과 상세), 업무 기록(`records`, 월간 AI 리포트 포함), 역량(`skills`), 공고 비교(`gap`), 문서(`docs`)이다. AI는 업무 기록 정리·역량 추천·월간 리포트·문서의 소개 글에만 쓰고, 리포트를 뺀 나머지는 사람이 확인해 저장한 것만 남는다. 고른 프로젝트와 거른 조건은 주소(`project`·`company`·`missing`·`doc`)에 둔다.
- 이력은 DB `career_*`(API 전용)에, 날짜별 기록은 전처럼 `user_module_records`에 있다. 기간은 'YYYY-MM' 글자이고 `end_month`가 비면 재직·진행 중이다
- 입력 규칙은 `backend/lib/careerRules.js`(DB 제약과 같은 한도), API는 `routes/my-ai/career.js`, 화면은 `components/my-ai/career/`, 기간·빈 항목·목표 순서 계산은 `frontend/lib/my-ai/career.ts`
- 이력서 가져오기와 내보내기는 `career-markdown.ts`가 브라우저에서만 한다. 읽지 못한 줄은 이유와 함께 보이고, 인용문·연락처·연봉은 넣지 않는다. 본래 이름으로 내보낸 글은 다시 읽을 수 있어야 한다 (테스트가 왕복을 견준다)
- 프로젝트 상세(의사결정·문제 해결·근거와 회고·면접 준비)는 구역마다 따로 고친다(`ProjectPart`). 나중에 더한 칸과 목표에는 주소·이메일·전화번호·IP·비밀값을 적을 수 없다(`careerRules.js`의 `safe()`). 칸을 더하면 `career-markdown.ts`의 내보내기와 읽기도 함께 고친다
- 확인 상태는 증빙 확인·직접 적음·추정·확인 필요 넷이다. 전체 경력은 달 단위 합산이라 대외 증빙용이 아니다
- 고객사가 드러나는 프로젝트는 `public_name`(공개용 이름)을 적고, 내보내기는 공개용이 기본이다. 근거·회고·면접 준비는 공개용에 넣지 않는다
- 업무 기록: 적은 글 → `POST /api/my-ai/career/logs/draft`(AI로 정리, 저장 안 함) → 화면에서 확인하고 저장 → [이력에 넣기]로 고른 문장 한 줄이나 의사결정 하나만 프로젝트에 더한다. 정리할 때 연결할 프로젝트(그날 하고 있었거나 끝난 지 세 달이 안 된 것 중)·의사결정·역량 영역도 후보로 받는다. AI 결과를 이력에 바로 넣지 않는다
  - 지시문·응답 거르기·저장 규칙은 `backend/lib/careerLog.js`(순수 함수), 화면 규칙은 `frontend/lib/my-ai/career-log.ts`. 유형 목록은 두 곳과 `quick-entry.ts`에 있고 테스트가 견준다
  - 새 테이블 없이 `user_module_records`(`career`)의 `data`에 칸을 더했다. 예전 기록과 통합 입력으로 넣은 기록에는 `title`·`detail`·`salary`만 있다. 목록과 삭제는 `/api/my-ai/records`를 쓴다
  - 주소·이메일·전화번호·IP·비밀값이 보이면 보내지도 저장하지도 않는다. 글에 없는 기술은 버리고, 글에 없는 숫자는 `unsupported`로 알린다
- 역량: 영역 8개와 수준 L1~L5의 정의는 `backend/lib/careerSkills.js`, 화면용 사본은 `frontend/lib/my-ai/career-skills.ts`(테스트가 견준다). `career_skills`에는 본인이 확정한 값만 저장하고, 추천(`POST /skills/suggest`)은 저장하지 않는다. 없는 자료를 근거로 든 추천은 버리고, 프로젝트나 업무 기록 근거가 없으면 L2를 넘지 않는다. 영역의 키는 저장된 기록이 쓰므로 바꾸지 않는다
- 목표에 학습 과목(`subject`)을 이으면 학습 기록에서 공부 시간을 모아 보인다(`studyBySubject()`, 저장하지 않는다). %는 공부 시간 기준이고 합격 가능성이 아니다. 과목 이름은 띄어쓰기와 대소문자만 빼고 같아야 한다
- 공고 비교(`GET /api/my-ai/career/gap`): 모아 둔 공고의 요구를 내 수준·이력과 견준다. AI를 쓰지 않고 저장하지 않는다. 공고에서 찾을 말은 `backend/lib/recruit/needs.js`의 `NEEDS` 한 곳(이력을 찾을 때도 같은 말을 쓴다), 비교는 `backend/lib/careerGap.js`, 표시는 `frontend/lib/my-ai/career-gap.ts`. 요구는 수집할 때 뽑아 `recruit_jobs.judgement.needs`에 짧은 근거 문장과 함께 두므로, `NEEDS`를 바꾸면 `collect.js`의 `RULES_VERSION`을 올린다. 자격요건과 담당업무는 L3 이상을 바란다고 본다
- 월간 리포트: 그달의 숫자는 `backend/lib/careerReport.js`의 `monthFacts()`가 기록에서 계산해 `metadata.facts`에 두고, AI는 글만 쓴다. 보낼 글은 `buildReportPrompt()` 한 곳에서 만들며 본래 이름을 바꾸고 비밀값으로 보이는 줄을 뺀다. 업무 기록 원본은 리포트에 복사하지 않는다. 글에 자료에 없는 숫자가 있으면 주의할 점에 적는다. 화면은 `components/my-ai/career/MonthlyReport.tsx`, 표시는 `lib/my-ai/career-report.ts`. 목표·역량 수준·공고 비교는 예전 값이 없어 만든 날의 것이다
- 문서(이력서·경력기술서·성과평가 자료): 초안은 `frontend/lib/my-ai/career-docs.ts`의 `makeDraft()`가 이력과 업무 기록에서 규칙대로 만들고 AI를 쓰지 않는다. 빠진 것은 `checkDoc()`이 알린다. 본인이 고쳐 저장한 Markdown만 `career_documents`에 남는다. 규칙은 `backend/lib/careerDocs.js`, API는 `routes/my-ai/career-docs.js`, 화면은 `DocsTab.tsx`·`DocEditor.tsx`. 종류와 글자 수 한도는 두 곳에 있고 테스트가 견준다
  - 공고에 맞추기는 `NEEDS`의 단어가 나오는 프로젝트를 고를 뿐이고 글을 바꾸지 않는다
  - AI 소개 글(`POST /documents/intro`)은 후보만 돌려준다. 근거가 없는 문장은 버리고 자료에 없는 숫자는 알린다. 확인한 것만 `putIntro()`로 글에 넣는다
  - 연락처·주소는 저장하지 않는다. Word로 받을 때 적은 이름과 연락처는 브라우저에서 파일에만 넣는다. Word는 `career-docx.ts`(+`lib/aa/zip.ts`)가 만들고, 고치면 실제 Word에서 복구 경고 없이 열리는지 확인한다
  - 근거·회고·면접 준비·연봉은 문서에 넣지 않는다. 성과평가에는 피드백·네트워킹·목표 유형의 기록도 넣지 않는다
- 기록에 적은 연봉은 AI에 보내지 않는다. 실제 이력은 DB에만 두고 코드·테스트·문서에는 가상의 회사만 쓴다

### 나만의 AI 채용 (`/my-ai/recruit`)
회사 공식 채용 페이지의 공개 공고를 서버가 매일 모으고, 관심 조건으로 점수를 매겨 보여 준다. AI를 쓰지 않고 단어로 비교한다.
- 수집 `backend/lib/recruit/`: `sources.js`(출처별 목록·상세), `collect.js`(합치기·종료·저장), `judge.js`(점수 규칙, 바꾸면 `collect.js`의 `RULES_VERSION`을 올린다), `criteria.js`(조건 검사·단어 비교), `schedule.js`(매일 08:10 KST)
- 모은 공고를 다른 사람에게 제공하지 않도록 `RECRUIT_USER_ID`로 지정한 한 계정에서만 수집한다. 없으면 수집하지 않는다. 공고 전문은 저장하지 않는다 (짧은 근거 문장과 링크만)
- 새 출처는 robots.txt와 약관을 확인하고 로그인·차단 우회 없이 응답하는 곳만 넣는다. `recruiter.co.kr`이나 그리팅(greetinghr)을 쓰는 회사는 `sources.js`의 `recruiter()`·`greeting()` 한 줄로 더한다
- 관심 조건(직무·기술·지역·연차)은 DB `recruit_settings`(화면: `/my-ai/recruit/settings`)에만 둔다. 저장소가 공개라 코드·테스트에는 가상의 값만 쓴다
- API `backend/routes/my-ai/recruit.js`. 화면은 공고 전체를 받아 브라우저에서 거르며, 검색·필터 규칙은 `frontend/lib/my-ai/recruit.ts`
- 회사 정보(본사·임직원·매출·영업이익·복지)는 `frontend/lib/my-ai/companies.json`에 손으로 정리한다. 수집하지 않는다. `name`은 공고의 `company`와 같아야 하고, 값마다 직접 열어 본 출처와 기준 시점을 적는다. 출처끼리 크게 다르거나 확인하지 못한 값은 `null`로 두고 `note`에 이유를 적는다. 고치면 `checkedAt`도 바꾼다. 표시 규칙은 `lib/my-ai/company.ts`
- DB `recruit_*`는 API 전용. 수집할 때 `mark`(관심·지원·숨김)는 쓰지 않는다 (화면에서 바꾼 값을 덮지 않게)

### 나만의 AI 관심 단지 (`/my-ai/realestate`)
단지와 전용면적을 등록하면 국토교통부 실거래가를 모아 추이를 보여 준다. AI를 쓰지 않는다. 같은 화면의 "관심 매물"(`realestate_watchlist`)은 직접 적는 별개 기능이다.
- `backend/lib/realestate/`: `molit.js`(API 호출·해석), `complexes.js`(단지 구분), `collect.js`(수집·저장), `summary.js`(숫자 계산), `schedule.js`(매일 08:30 KST). API는 `routes/my-ai/apartments.js`, 화면은 `components/my-ai/apartments/`, 표시와 그래프 좌표는 `frontend/lib/my-ai/apartments.ts`
- `MOLIT_API_KEY`가 없으면 수집과 단지 찾기를 끈다. 키가 요청 주소에 들어가므로 주소와 원래 오류 문구를 로그에 남기지 않는다. 하루 한도는 API마다 10,000회다
- 매매와 전월세를 단지 일련번호로 잇는다. 전월세의 번호는 공개 명세에 없는 항목이라, 빠져 오면 법정동·지번·이름으로 잇는다 (`belongsTo()`)
- 계약일·층·면적·금액이 모두 같은 전월세는 한 계약이 두 번 신고된 것으로 보고 한 건으로 센다 (`summary.js`의 `mergeRents()`). DB에는 받은 그대로 두고 읽을 때 합친다
- 처음 등록하면 36개월, 이후 매일 최근 4개월(일요일 12개월)을 다시 받아 해제·정정을 반영한다. 한 달 자료를 끝까지 읽지 못하면 저장된 거래를 지우지 않는다. `first_seen_at`이 비어 있으면 처음 받은 과거 자료이고 "새 거래"로 세지 않는다
- 시세 계산에서 해제된 거래와 갱신 전세 계약은 뺀다. 거래가 부족하면 숫자를 만들지 않고 "거래 부족"으로 둔다
- 시·군·구 코드 `districts.json`은 `node scripts/realestate-districts.mjs`로 만든다. 행정구역이 바뀌면 다시 실행한다
- 매물 사이트(네이버 부동산 등)는 수집하지 않는다. 등록한 단지와 목표가는 DB에만 두고 코드·테스트에는 가상의 단지만 쓴다

### 나만의 AI 콘텐츠 스튜디오 (`/my-ai/content`)
영상 채널의 소재를 해외 공개 API와 RSS에서 모아 점수를 매기고 소재함에서 고른다. AI를 쓰지 않는다. Content Ops(`/contents`, `content_*`)와 다른 기능이라 테이블은 `studio_*`다. 대본·영상 제작·발행·성과 분석은 아직 없고, 영상은 이 저장소 밖의 로컬 폴더(Remotion)에서 만든다.
- `backend/lib/studio/`: `sources.js`(출처와 새 브랜드의 기본값), `topics.js`(거르기·점수·고르기), `collect.js`(수집·저장), `rules.js`(입력 규칙, DB 제약과 같은 한도), `schedule.js`(매일 07:50 KST, `auto_collect`를 켠 브랜드만). API는 `routes/my-ai/content.js`, 화면은 `components/my-ai/content/`, 표시 규칙은 `frontend/lib/my-ai/studio.ts`(값 목록은 테스트가 견준다)
- 점수는 수집처 안의 인기 순위 50 + 최신성 20 + 화면으로 보여 주기 좋은 말 30이다. 한 번에 새로 넣는 것은 60개, 수집처마다 12개까지
- 제목·링크·인기 숫자만 저장하고 원문과 영상은 받지 않는다. 사용자가 적은 주소를 서버가 열지 않는다. 출처는 `sources.js`에만 더하고, 공개 API나 RSS로 로그인 없이 응답하는 곳만 넣는다
- 브랜드마다 같은 주소(`url_key`, 추적 값을 뗀 주소)는 한 번만 들어간다. 다시 모을 때 `status`·`note`·`plan`은 쓰지 않고, 직접 넣은 소재는 건드리지 않는다. 고르지 않고 메모도 없는 새 소재는 목록에서 사라지고 14일 뒤 지운다
- 저장소가 공개라 실제 채널 이름과 제작 규칙은 DB에만 두고 코드·테스트에는 가상의 브랜드만 쓴다

### Casebook (`/casebook`)
반복 업무 1건을 케이스로 기록하고(단계 이벤트·소요 분·회고 3줄), 회고에서 나온 개선 항목과 대상별 버전 이력을 관리한다. 전체 요약(스텝별 평균 시간·월별 건수)은 `/casebook/summary`. 대시보드(P3)·점수 업로드(P2)는 아직 없다.
- 화면 `frontend/app/(casebook)/casebook/` (`/casebook` → `/casebook/cases`), 공통 UI `components/casebook/ui.tsx`, 표시 규칙 `lib/casebook/format.ts`
- API `backend/routes/casebook/` (`/api/casebook/settings|cases|summary|improvements|versions`). 이벤트·회고는 `cases` 라우터 안에 있고 `loadCase`(`middleware/casebook.js`)가 소유권을 확인한다
- 입력 규칙은 `backend/lib/casebook/rules.js` 한 곳: 메모(회고·method_note·change_note) 300자 + 이메일·전화번호 형태 거부, 코드 칸은 사용자 `cb_settings.codes`의 목록에 있어야 함, 개선 상태 `proposed → approved → applied → verified` 한 단계씩(applied·verified는 반영 버전 필수)
- 코드 값은 하드코딩하지 않는다. 저장소가 공개라 실제 코드·라벨은 운영 DB의 `cb_settings`(화면: `/casebook/settings`)에만 넣는다. 원문·개인정보 칸은 만들지 않는다
- DB `cb_*` (`supabase/migrations/*_casebook.sql`)는 API 전용. `cb_scores`는 P2용 테이블만 있다

### 조회 규칙
- Supabase는 한 번에 1,000행만 돌려주고 넘으면 오류 없이 자른다. 합계를 내거나 전체를 보여 주는 조회는 `backend/lib/readAll.js`의 `readAll()`로 읽는다 (`id`를 select에 넣는다). 테스트의 가짜 Supabase도 1,000행에서 자른다
- 화면에서 불러오기에 실패하면 빈 목록(`EmptyState`)이 아니라 `Card.tsx`의 `LoadError`를 보인다. 필터·달을 바꿔 다시 부르는 화면은 `hooks/useLatest.ts`로 늦은 응답을 버린다
- 자산 증감률(전월·전년 동월·CAGR)은 `backend/lib/assetStats.js` 한 곳에서 계산한다 (자산 화면과 AI 리포트가 같은 숫자)

### 콘텐츠 유사도 체크 (POST /api/contents/check-similarity)
- 새 콘텐츠 등록 전 자동 실행
- score 0~50: ok (통과), 51~75: warn (경고 배너, "그래도 계속" 가능), 76+: block (제목 수정 필요)

### 목록 페이지 패턴
- `PageHeader` + 통계 카드 + 필터 바 + 테이블/카드 그리드 구성
- 우측 Detail 패널 (prompt-library, templates): `selected` state로 분할 레이아웃

### Activity 로그 이벤트 타입
- `content_created`, `status_changed`, `idea_generated`, `document_generated`, `document_approved`, `job_failed`, `job_retried`, `git_saved`, `deployment_saved`, `deployment_success`
- 백엔드 응답: `{ data: [...], total: N }` → 프론트에서 `res?.data ?? []` 로 파싱

---

## 로컬 개발

```bash
# 백엔드
cd backend && npm run dev  # port 4000

# 프론트엔드
cd frontend && npm run dev  # port 3000
```

평소 개발 서버는 `backend/.env`·`frontend/.env.local`의 Supabase(운영)를 쓴다. 운영 데이터를 건드리지 않고 개발하려면 로컬 Supabase(Docker)로 따로 띄운다:
```bash
npx supabase@3.5.0 start && npx supabase@3.5.0 db reset && node scripts/db-local-env.js   # 처음 한 번
node scripts/dev-local.js   # 백엔드 4200 · 프론트 3200, 로그인 e2e-a@local.test / local-test-password-a
```
- Supabase 접속값만 로컬로 덮고 나머지(`ANTHROPIC_API_KEY` 등)는 `backend/.env`를 그대로 쓴다. AI 생성은 실제 Claude를 부른다. 스케줄러는 끈다
- `backend/.env.test.local`이 로컬이 아니면 띄우지 않는다. 포트는 `DEV_LOCAL_BACKEND_PORT`·`DEV_LOCAL_FRONTEND_PORT`

### 테스트와 CI
- main Ruleset 필수 체크: Backend, Frontend, DB, Migration notice 네 job 모두 (job 이름을 바꾸면 Ruleset도 같이 고쳐야 한다)
- 백엔드 테스트: `cd backend && npm test` (Node 내장 `node:test`, `backend/test/**/*.test.js`)
  - 단위 테스트 `backend/test/*.test.js`: 테스트할 순수 로직은 Supabase/Claude 클라이언트를 불러오지 않는 `backend/lib/` 모듈로 분리한다
  - API 테스트 `backend/test/api/*.test.js`: `supertest`로 `app.js`에 요청. Supabase는 메모리 가짜(`test/helpers/fakeSupabase.js`), Claude SDK는 호출 시 실패하는 가짜로 바꾼다 (`test/helpers/testApp.js`)
  - `auth.test.js`는 `app.js`의 `ROUTES`를 하위 라우터까지 순회해(`test/helpers/endpoints.js`) 모든 엔드포인트가 토큰 없이 401인지 검사한다. 새 라우트 파일은 `ROUTES`에 추가해야 앱과 검사 양쪽에 들어간다
  - `ownership.test.js`는 사용자 A가 B의 데이터를 조회·수정·삭제할 수 없는지 검사한다. 새 리소스 라우트를 만들면 여기 케이스와 `test/helpers/fixtures.js` 시드를 추가한다
  - `ownership.test.js`는 AA 프로젝트 하위 경로 전체도 자동으로 모아 다른 사용자의 프로젝트에 404인지 검사한다
  - `http.test.js`는 본문 크기 한도(기본 100KB, AA 예외)·잘못된 JSON·AA 레지스트리 캐시를 검사한다
  - 가짜 Supabase는 실제 RLS·SQL을 흉내 내지 않는다. DB 제약이나 RLS 정책은 이 테스트로 검증되지 않는다
  - Casebook DB 테스트 `backend/test/db/`(직접 접근 차단, 실제 DB 왕복)도 같은 `.env.test.local`로 돌고 없으면 건너뛴다. 테스트 사용자 B의 `cb_*` 데이터만 만들고 지운다
  - AA DB 테스트 `backend/test/aa/`는 **로컬 Supabase(Docker)**와 시드의 테스트 사용자 A·B로 돌린다. 준비: `npx supabase@3.5.0 start` → `npx supabase@3.5.0 db reset` → `node scripts/db-local-env.js`(`backend/.env.test.local` 생성). 이 파일이 없으면 스스로 건너뛴다. CI는 backend job에서 건너뛰고 DB job에서 돈다
  - `scripts/db-local-env.js`는 기존 `.env.test.local`이 운영 등 원격을 가리키면 `backend/.env.test.remote.local`로 옮겨 둔다. 원격에서 돌릴 때는 `[aa-test]` 접두사 데이터만 만들고 끝나면 `npm run test:aa:cleanup`
- 프론트 단위 테스트: `cd frontend && npm test` (`frontend/test/**/*.test.mjs`, AA·Casebook 로직)
- E2E: `cd frontend && npm run test:e2e` (Playwright, `frontend/e2e/`). 처음 한 번 `npx playwright install chromium`
  - AA DB 테스트와 같은 `backend/.env.test.local`(로컬 Supabase)을 쓴다. E2E 전용 백엔드 4100·프론트 3100을 로컬 DB 설정으로 따로 띄운다(평소 개발 서버 4000·3000과 별개)
  - 설정이 로컬 Supabase가 아니면 모두 건너뛴다. 원격을 일부러 쓰려면 `E2E_ALLOW_REMOTE=1`
  - 만드는 데이터는 `[aa-test]` 이름으로 만들고 테스트가 끝나면 API로 지운다. 실패 기록은 `frontend/test-results/`, 보고서는 `npx playwright show-report`
- `backend/app.js`가 Express 앱 구성(미들웨어·라우트), `backend/index.js`가 서버 실행과 스케줄러 시작을 맡는다
- GitHub Actions(`.github/workflows/ci.yml`)가 PR과 main push마다 실행:
  - backend: 전체 `node --check`, `npm run lint`(ESLint, 경고도 실패), `npm test`, `npm audit --audit-level=high`
  - frontend: `npm test`, `npm run lint -- --quiet`(ESLint 오류만 실패, 기존 경고는 로컬 `npm run lint`), `tsc --noEmit`, `next build` (공개 환경변수는 CI용 가짜 값), `npm audit --omit=dev --audit-level=high`
  - db(`DB (migrations, AA DB tests, E2E)`): 러너 안에 로컬 Supabase를 띄워 마이그레이션 전체·시드 적용 → `node scripts/db-local-env.js` → 백엔드 `npm test`(AA DB 테스트 포함) → Playwright E2E. 운영 Supabase·비밀값을 쓰지 않는다. 실패하면 Playwright 보고서를 artifact로 올린다
  - CodeQL(`.github/workflows/codeql.yml`, 필수 체크 아님): PR·main push·매주 월요일에 코드의 보안 취약점을 찾는다. 결과는 GitHub의 Security > Code scanning
  - Migration notice(PR만): `supabase/migrations`에 새 파일이 있으면 PR에 "운영 DB 반영 필요" 댓글을 하나 달고(이후 푸시 때 같은 댓글을 고침, 마이그레이션이 빠지면 ✅로 바꿈), 이미 main에 있는 마이그레이션을 고치거나 지우면 실패한다. `GITHUB_TOKEN`만 쓴다 (포크·Dependabot PR은 댓글 없이 검사만)

### 환경변수
- `frontend/.env.local`: `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `backend/.env`: `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `ANTHROPIC_API_KEY`, `SCHEDULER_USER_ID`, `RECRUIT_USER_ID`(선택, 채용 공고를 수집할 계정), `MOLIT_API_KEY`(선택, 아파트 실거래가 API 인증키), `DB_KEEP_WARM_MINUTES`(선택, 1~60. 넣으면 그 간격으로 DB를 가볍게 조회해 첫 요청 지연을 줄인다. `lib/dbKeepWarm.js`), `ERROR_ALERT_WEBHOOK_URL`(선택. 넣으면 서버 오류를 Slack·Discord로 알린다)
- 나머지 선택 값은 `backend/.env.example`과 README의 환경변수 표를 본다

### 기능 지도 (`docs/feature-map.html`)
- 화면·API·테이블 연결은 코드에서 읽고, 이름·설명·상태는 `scripts/feature-map/features.json`에 적는다. 화면이나 API를 더하거나 빼면 `node scripts/feature-map/build.js`로 다시 만든다 (`--check`는 최신인지 확인만)

### DB 스키마와 마이그레이션
- DB 스키마의 원본은 `supabase/migrations/`다 (Supabase CLI, 버전은 `npx supabase@3.5.0`으로 고정). 첫 파일 `*_baseline.sql`은 2026-12-04 운영 스키마 덤프다
- 스키마를 바꿀 때는 `npx supabase@3.5.0 migration new <이름>`으로 파일을 만들어 적는다. **Supabase SQL Editor에서 운영을 직접 바꾸지 않는다** (파일과 운영이 어긋난다)
- 로컬 DB(Docker): `npx supabase@3.5.0 start` → `npx supabase@3.5.0 db reset`(마이그레이션 전체 + `supabase/seed.sql`의 테스트 사용자 A·B). 끄기는 `stop`. Studio는 http://127.0.0.1:54323
- 앱과 DB는 따로 배포되므로 마이그레이션은 이전 코드와도 동작하게 짠다 (컬럼 추가 먼저, 삭제는 다음 변경에서)
- `supabase/legacy/`의 SQL 파일은 예전 SQL Editor 적용 기록이다. 새 DB에 적용하지 않는다 (baseline에 모두 들어 있음). AA 블록별 되돌리기 SQL도 여기 있다
- 새 테이블에는 anon/authenticated 권한을 막는 REVOKE를 마이그레이션에 직접 적는다 (모든 테이블이 API 전용, 덤프는 회수한 권한을 기록하지 않음)
- 이미 main에 들어간(= 운영에 반영된) 마이그레이션 파일은 고치거나 지우지 않는다. 고칠 내용은 새 파일로 만든다 (CI DB job이 실패시킴)

#### 운영 반영 절차 (수동)
운영 DB는 CI가 자동으로 바꾸지 않는다 (운영 DB 쓰기 권한을 GitHub에 두지 않기 위해, 2026-12-04 결정). 마이그레이션이 든 PR은 CI(Migration notice)가 "운영 DB 반영 필요" PR 댓글을 단다. 처음 한 번 `npx supabase@3.5.0 login` → `npx supabase@3.5.0 link --project-ref <ref>`.
1. 마이그레이션 PR을 올리고 CI DB job(로컬 Supabase에 전체 적용·테스트)이 통과하는지 확인
2. 백업 (`supabase/backups/`는 Git 제외, 데이터 덤프에는 개인 데이터가 있으니 밖으로 옮기지 않는다)
   - `npx supabase@3.5.0 db dump --remote -f supabase/backups/<YYYYMMDD>_schema.sql`
   - `npx supabase@3.5.0 db dump --remote --data-only -f supabase/backups/<YYYYMMDD>_data.sql`
3. 미리보기: `npx supabase@3.5.0 db push --remote --dry-run` — 적용될 파일이 이 PR의 새 마이그레이션뿐인지 확인
4. 반영: `npx supabase@3.5.0 db push --remote` → `npx supabase@3.5.0 migration list --remote`로 local·remote 일치 확인
5. PR 머지 (앱 배포). DB를 먼저 바꾸므로 마이그레이션은 이전 코드와도 동작해야 한다
- 되돌리기는 자동이 아니다. 문제가 생기면 고치는 마이그레이션을 새로 만들어 같은 절차로 반영한다

---

## 알려진 버그 & 해결된 이슈

| 이슈 | 상태 | 해결 |
|---|---|---|
| URLSearchParams undefined → "undefined" 문자열 직렬화 | ✅ 해결 | `buildQuery()` 헬퍼로 교체 |
| `/dashboard` 라우트 충돌 (`app/dashboard/` vs `app/(ops)/dashboard/`) | ✅ 해결 | `app/dashboard/` 디렉토리 삭제 |
| deployments 페이지 TypeScript `unknown` 타입 오류 | ✅ 해결 | `byPlatform: Record<string, number>` 명시적 타입 선언 |
| Activity 탭 "아직 활동 기록이 없습니다" | ✅ 해결 | `res?.data ?? []` 파싱 수정 |
| Activity 탭 ● 아이콘 (fallback) | ✅ 해결 | ACTION_META 키를 실제 event_type 값으로 수정 |
| Jobs skip 시 DB CHECK 제약 오류 | ✅ 해결 | ALTER TABLE로 'skipped' 추가 (수동 실행 필요) |
| Claude API JSON 응답 마크다운 블록 파싱 실패 | ✅ 해결 | `parseJsonSafe()` 헬퍼 적용 |
| Deploy 탭 배포 목록 빈 화면 | ✅ 해결 | `res?.data ?? []` 파싱 수정 |
