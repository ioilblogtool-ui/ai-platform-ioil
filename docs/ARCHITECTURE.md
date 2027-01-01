# ARCHITECTURE.md — 코드 구조 전체 지도

> 새 파일을 추가하거나 기존 파일을 수정하기 전에 이 파일을 먼저 읽어라.
> 각 레이어의 역할과 경계를 명확히 이해한 뒤 작업하라.

---

## 시스템 개요

```
Browser (Next.js 16)
      │  HTTP + Supabase Auth JWT
      ▼
Express.js API (port 4000)
      │  Supabase service role
      ▼
PostgreSQL (Supabase)
      │  Anthropic API
      ▼
Claude claude-sonnet-5-5 (채팅은 선택)
```

---

## 디렉토리 구조 전체 지도

```
ai-platform-ioil/
│
├── frontend/                        ← Next.js 16 App Router
│   ├── app/
│   │   ├── layout.tsx               ← 루트 레이아웃 (폰트·전역 CSS)
│   │   ├── page.tsx                 ← / 루트 (→ /portal 리디렉트)
│   │   ├── portal/                  ← /portal 통합 홈 (오늘 확인할 것 + 서비스 선택)
│   │   ├── (my-ai)/                 ← 나만의 AI: /my-ai 홈, assets, budget, realestate(+[id] 관심 단지), parenting, news, portfolio, health, career, learning, recruit(+settings), content(+discovery, ideas, brands), reports, setup
│   │   ├── (aa)/                    ← AA Workbench
│   │   │   ├── aa/projects/         ← /aa/projects (목록), [id]/ 개요·architecture(Studio, 전체 화면)·requirements·reviews·decisions·versions·compare·transition(AS-IS/TO-BE)
│   │   │   ├── aa/intakes/          ← 요구사항 자료: new(올리기), [id](분석·등록)
│   │   │   └── aa/tech/             ← /aa/tech 기술 현황 (제품·버전과 지원 종료일)
│   │   ├── (casebook)/              ← Casebook: /casebook → cases, cases/[id], summary, improvements, versions, settings
│   │   ├── auth/                    ← /auth (비밀번호 + 메일 인증번호 로그인. 공개 가입은 막혀 있다)
│   │   ├── chat/                    ← /chat (기존 채팅 UI — Content Ops와 독립)
│   │   └── (ops)/                   ← Content Ops 라우트 그룹
│   │       ├── layout.tsx           ← 테마·서비스 표시 + OpsShell (인증 확인과 메뉴)
│   │       ├── dashboard/           ← /dashboard
│   │       ├── contents/
│   │       │   ├── page.tsx         ← /contents (목록)
│   │       │   ├── new/             ← /contents/new (위자드)
│   │       │   └── [id]/
│   │       │       ├── layout.tsx   ← 탭 네비게이션 + 파이프라인 스텝 + 상태 전환
│   │       │       ├── overview/    ← 콘텐츠 상세 개요
│   │       │       ├── ideas/       ← AI 생성 아이디어
│   │       │       ├── plan/        ← Plan 문서 생성·조회
│   │       │       ├── design/      ← Design 문서 생성·조회
│   │       │       ├── dev-request/ ← Dev Request 문서 생성·조회
│   │       │       ├── git/         ← Git 브랜치·PR 기록
│   │       │       ├── deploy/      ← 배포 기록
│   │       │       └── activity/    ← 활동 로그
│   │       ├── jobs/                ← /jobs (생성 작업 큐)
│   │       ├── documents/           ← /documents (전체 문서 목록)
│   │       ├── deployments/         ← /deployments (전체 배포 목록)
│   │       ├── prompt-library/      ← /prompt-library (프롬프트 저장소)
│   │       ├── templates/           ← /templates (문서 템플릿)
│   │       ├── ai-usage/            ← /ai-usage (Claude 사용량과 예상 비용)
│   │       └── settings/            ← /settings
│   │
│   ├── components/                  ← 공용 UI 컴포넌트
│   │   ├── Sidebar.tsx              ← 좌측 접이식 네비게이션
│   │   ├── shell/                   ← 서비스별 틀: OpsShell·MyAiShell·AaShell·CasebookShell, useRequireUser(로그인 확인)
│   │   ├── ServiceNav.tsx, Brand.tsx, Icon.tsx ← 서비스 전환, 로고, 아이콘
│   │   ├── Card.tsx                 ← Card, CardHeader, CardTitle, EmptyState, LoadError(불러오기 실패 + 다시 시도), Divider
│   │   ├── Button.tsx               ← variant: primary|secondary|ghost|danger
│   │   ├── PageHeader.tsx           ← title + badge + breadcrumbs + actions 슬롯
│   │   ├── StatusBadge.tsx          ← ContentStatusBadge, DocStatusBadge, JobStatusBadge, DeployStatusDot
│   │   ├── PipelineStepper.tsx      ← 파이프라인 스텝 표시 + 클릭 전환
│   │   ├── MarkdownPreview.tsx      ← marked 기반 마크다운 렌더링
│   │   ├── Skeleton.tsx             ← 로딩 스켈레톤
│   │   ├── aa/                      ← AA 모달(Publish·AskAi·README 등), studio/ (React Flow 캔버스·노드·Inspector·팔레트), intake/ (자료 확인·등록)
│   │   ├── casebook/ui.tsx          ← Casebook 공통 UI
│   │   └── my-ai/                   ← 홈(확인할 일·차트·통합 입력), 리포트 기준 표시, 연간 요약·대출 상환 카드, budget/·apartments/·career/
│   │
│   ├── lib/
│   │   ├── api.ts                   ← 모든 API 호출 함수 + buildQuery() 헬퍼
│   │   ├── supabase.ts, session.ts  ← Supabase 클라이언트(인증용), 로그인 확인
│   │   ├── portal.ts                ← 통합 홈 항목의 순서·문구·이동할 주소
│   │   ├── content-status.ts, chat-models.ts ← 백엔드 규칙의 화면용 사본 (다르면 테스트 실패)
│   │   ├── my-ai/, casebook/        ← 서비스별 계산·표시 규칙
│   │   └── aa/                      ← AA API 클라이언트, studio-store(Zustand), model-ops(모델 변경 순수 함수), pattern-ops(패턴 넣기), detail-suggest(AI 제안 넣기), quick-find(Ctrl+K 찾기), bulk-edit(여러 개 한꺼번에 고치기), present(발표 모드 순서), auto-layout·edge-routes(자동 정렬·선 경로), diagram-scene·diagram-export·slides·diagram-split·pptx(이미지·PPTX 내보내기, 범례·표지·장 나누기), relation-purpose(연결선 용도), design-check(설계 점검), failure-impact(장애 영향), inventory·xlsx(Excel 목록), server-table(서버 표 → 배치안), draft-views(Logical → 배치 초안), transition(AS-IS/TO-BE 대응표), basis(배치안 단계·근거), project-file(프로젝트 파일 가져오기), layer-links, aws-capacity 등
│   │
│   ├── test/                        ← 단위 테스트 (node:test, *.test.mjs). aa/, casebook/, my-ai/와 공통
│   ├── e2e/                         ← 화면 테스트 (Playwright, 로컬 Supabase)
│   ├── next.config.ts               ← 보안 헤더
│   │
│   └── hooks/
│       ├── useJobPoller.ts          ← 생성 작업 3초 폴링
│       ├── useDrawer.ts             ← 휴대폰 메뉴 서랍
│       ├── usePhoneDetail.ts        ← 휴대폰에서 목록과 상세를 하나씩 보이기
│       ├── useWidth.ts              ← 요소의 실제 폭 (차트 그리기)
│       └── useLatest.ts             ← 필터·달을 바꿔 다시 부를 때 늦게 온 응답을 버린다
│
├── backend/                         ← Express.js (port 4000)
│   ├── app.js                       ← createApp(): 미들웨어·본문 한도·에러 처리 + ROUTES 목록 (테스트가 불러옴)
│   ├── index.js                     ← 서버 실행(listen) + 아이디어 생성·채용 수집·실거래 수집·자료 정리·DB 깨워 두기 시작
│   ├── middleware/
│   │   ├── auth.js                  ← requireAuth (Supabase로 토큰 검증 + 2단계 로그인 확인 → req.user)
│   │   ├── aa-project.js            ← loadProject: AA 프로젝트 소유권 확인 (없거나 남의 것 → 404)
│   │   ├── casebook.js              ← Casebook: loadCase(케이스 소유권, 남의 것 → 404)·설정 코드 읽기·오류 응답
│   │   ├── aiRateLimit.js           ← Claude 호출 라우트의 사용자별 요청 한도
│   │   ├── hideServerErrors.js      ← 5xx 응답의 내부 오류 문구 숨김
│   │   ├── alertServerErrors.js     ← 5xx로 끝난 응답을 웹훅으로 알림
│   │   └── requestLog.js            ← 요청 로그 (경로 패턴·상태·시간만)
│   ├── lib/
│   │   ├── supabase.js              ← Supabase 서비스 롤 클라이언트
│   │   ├── activity.js              ← logActivity({ user_id, event_type, ... }) 헬퍼
│   │   ├── claude.js, claudeModels.js ← Claude 호출은 여기로만, 모델 이름과 단가
│   │   ├── aiUsage.js, aiUsageLog.js ← AI 기능 목록·비용 계산, 사용량 기록
│   │   ├── generationJobs.js        ← 생성 작업 유지·끊긴 작업 실패 처리·진행 중 작업 찾기
│   │   ├── readAll.js               ← 1,000행이 넘는 조회를 끝까지 읽기
│   │   ├── asyncRoutes.js           ← 라우트 예외를 에러 핸들러로 보내기
│   │   ├── home.js                  ← 통합 홈에 보여 줄 것을 고르는 규칙
│   │   ├── assetStats.js            ← 자산 증감률 (자산 화면과 AI 리포트 공용)
│   │   ├── assetGoals.js, syncAssetGoals.js ← 자산 목표 달성 계산과 마일스톤 맞추기
│   │   ├── myHome.js, quickEntry.js ← 나만의 AI 홈의 알림·위젯 규칙, 통합 입력의 칸과 응답 거르기
│   │   ├── budgetPlan.js            ← 가계부 목표·예산·핵심 분석 계산
│   │   ├── career*.js               ← 커리어 입력 규칙·업무 기록 정리·역량·공고 비교·월간 리포트·문서
│   │   ├── reportBasis.js           ← 리포트 자료의 기간·잠정 여부
│   │   ├── twoStep.js, emailCode.js ← 2단계 로그인 판정, 메일 인증번호
│   │   ├── dbKeepWarm.js            ← 주기적으로 DB 조회 (DB_KEEP_WARM_MINUTES)
│   │   ├── parseJsonSafe.js, ideaFields.js, contentStatus.js ← 순수 로직 (단위 테스트 대상)
│   │   ├── errorAlert.js            ← 오류 알림 전송·묶기, 처리되지 않은 예외 알림 (ERROR_ALERT_WEBHOOK_URL이 있을 때만)
│   │   ├── scheduler.js             ← 활성화 시 매일 자정 KST에 아이디어 생성
│   │   ├── aa/                      ← AA 검증(V1~V21)·정규화·의미 해시·Diff·내보내기·민감정보 검사, 프로젝트 파일, 기술 현황(tech-*), type-registry.json, patterns/(참조 패턴), detail-assist*.js(AI 내부 구성 제안), intake*.js(요구사항 자료 읽기·분석·등록)
│   │   ├── realestate/              ← 아파트 실거래 API·단지 구분·수집·요약·매일 08:30 KST 실행
│   │   ├── recruit/                 ← 채용 공고 출처·수집·점수·관심 조건·매일 08:10 KST 실행
│   │   ├── studio/                  ← 콘텐츠 소재 출처·점수·수집·입력 규칙·매일 07:50 KST 실행
│   │   └── casebook/                ← rules.js(메모·코드·개선 상태 규칙), summary.js(전체 요약 계산)
│   └── routes/
│       ├── home.js                  ← GET /api/home (통합 홈 요약)
│       ├── auth.js                  ← /api/auth (me, 메일 인증번호 보내기·확인)
│       ├── chat.js                  ← POST /api/chat, /api/chat/stream
│       ├── conversations.js         ← /api/conversations (목록·검색·메시지·삭제·통계·프로젝트)
│       ├── tasks.js                 ← /api/tasks (CRUD)
│       ├── contents.js              ← /api/contents (CRUD + transition + stats + similarity)
│       ├── documents.js             ← /api/documents (CRUD + approve)
│       ├── generate.js              ← /api/generate (ideas/plan/design/dev-request)
│       ├── jobs.js                  ← /api/jobs (조회 + retry + skip)
│       ├── ideas.js                 ← /api/ideas
│       ├── git.js                   ← /api/git
│       ├── deployments.js           ← /api/deployments (CRUD + mark-success)
│       ├── activity.js              ← /api/activity
│       ├── prompts.js               ← /api/prompts (프롬프트 라이브러리 CRUD)
│       ├── templates.js             ← /api/templates (문서 템플릿 CRUD)
│       ├── ai-usage.js              ← /api/ai-usage (기능별·월별 토큰과 예상 비용. 기록은 lib/claude.js → lib/aiUsageLog.js)
│       ├── my-ai/                   ← /api/my-ai/* (홈·통합 입력·모듈 설정·자산·스냅샷·목표·가계부·부동산·관심 단지·육아·기록·뉴스 키워드·채용·커리어·리포트)
│       ├── aa/                      ← /api/aa/projects (+ 하위: requirements·decisions·notes·reviews·findings·export·assist·architecture/versions·compare), /api/aa/meta, /api/aa/intakes (요구사항 자료 분석), /api/aa/tech (기술 현황)
│       └── casebook/                ← /api/casebook/{settings,cases(+events·retro),summary,improvements,versions}
│
├── scripts/                         ← 로컬 DB 설정(db-local-env)·로컬 개발 서버(dev-local), 기능 지도 생성(feature-map/), 시·군·구 코드 생성
│
└── supabase/
    ├── config.jsonc                 ← Supabase CLI 설정 (로컬 스택)
    ├── migrations/                  ← DB 스키마 원본 (baseline = 2026-12-04 운영 덤프, 이후 변경은 새 파일)
    └── legacy/                      ← 예전 SQL Editor용 파일: 채팅·Content Ops·나만의 AI·AA(P1~P2c 블록, rollback) — 기록용
```

---

## 데이터 플로우

### AI 문서 생성 (Plan / Design / Dev Request)

```
Frontend (탭 페이지)
  → POST /api/generate/{type}  (contentItemId)
  → generate.js: 같은 작업이 진행 중이면 그 job_id를 돌려줌, 아니면 createJob() → runInBackground()
      ├── generation_jobs 에 'queued' 레코드 삽입
      ├── 비동기: Claude API 호출 (claude-sonnet-5-5)
      ├── 아이디어만 parseJsonSafe()로 파싱 (문서는 Markdown 그대로)
      ├── documents (아이디어는 content_ideas) 테이블에 저장
      ├── logActivity() 호출
      └── generation_jobs status → 'done' | 'failed'
Frontend (useJobPoller)
  → 3초마다 GET /api/jobs/{jobId} 폴링
  → done 확인 후 문서 렌더링
```

### 콘텐츠 상태 전환

```
PipelineStepperFull (클릭)
  → layout.tsx: handleTransition(newStatus)
  → POST /api/contents/{id}/transition  { status }
  → contents.js: status 업데이트 + logActivity()
  → 프론트 상태 갱신
```

### AA Studio 저장·발행

```
Studio (studio-store, Zustand)   ※ 휴대폰은 StudioViewer(보기 전용)가 열리고 읽기 API만 부른다
  → 모든 모델 변경은 lib/aa/model-ops.ts 순수 함수로
  → autosave: PUT /api/aa/projects/{id}/architecture/draft  { baseRevision, model }   (본문 한도 2MB, 모델 1MB)
      ├── loadProject: 소유권 확인 (router.param)
      ├── architecture-validator: 크기 초과 413, 오류 400 VALIDATION_FAILED, 경고는 응답 warnings에 포함
      └── RPC aa_save_draft: revision 비교 후 저장 (다르면 409 REVISION_CONFLICT)
  → 발행: POST .../architecture/versions → RPC aa_publish_version (잠금·번호 할당·스냅샷 한 트랜잭션)
      버전 행은 aa_versions_immutable 트리거로 수정 불가
```

---

## 데이터베이스 테이블 관계

```
content_items (1)
  ├──< content_ideas        (M)  AI 아이디어
  ├──< documents            (M)  plan/design/dev_request 문서
  ├──< generation_jobs      (M)  AI 생성 작업 큐
  ├──< git_changes          (M)  Git 브랜치·PR
  ├──< deployments          (M)  배포 기록
  └──< activity_logs        (M)  모든 이벤트 로그

prompt_library              독립 테이블 (재사용 프롬프트)
doc_templates               독립 테이블 (문서 생성 템플릿)
ai_usage                    독립 테이블 (Claude 호출별 사용량, 모든 서비스)

projects (1) ──< conversations ──< messages   채팅
tasks                       채팅 화면의 할 일
users                       로그인 사용자 프로필

나만의 AI (모두 user_id로 구분)
  user_assets, user_asset_snapshots, user_asset_goals, user_asset_milestones   자산
  budget_records, budget_fixed_items                                           가계부
  budget_savings_goals, budget_category_budgets                                저축 목표·카테고리 예산 (API 전용)
  realestate_watchlist, parenting_records, user_module_records, user_keywords  부동산·육아·공용 기록·뉴스 키워드
  user_modules, ai_reports                                                     모듈 설정, AI 리포트
  apt_complexes, apt_watches, apt_trades                                       관심 단지와 실거래 (API 전용)
  recruit_settings, recruit_sources, recruit_jobs                              채용 (API 전용)
  studio_brands, studio_topics                                                 콘텐츠 스튜디오 (API 전용)
  career_profiles, career_employments, career_projects, career_credentials, career_goals, career_skills, career_documents     커리어 이력 (API 전용)
  my_ai_scheduler_logs                                                         아직 쓰지 않음 (리포트 자동 생성용 자리)

aa_tech_lifecycles                      제품·버전별 지원 종료일 확인 기록 (사용자별, 설계와는 제품·버전 글자로 이어짐)
aa_projects (1)                         AA Workbench (API 전용 — 아래 SECURITY.md 참고)
  │    career_project_id → career_projects  이어 둔 경력 (선택, 경력을 지우면 연결만 풀림)
  ├──1 aa_architecture_drafts           현재 Draft (revision으로 낙관적 잠금)
  ├──< aa_architecture_versions         발행된 버전 (불변)
  ├──< aa_requirements                  요구사항
  ├──< aa_reviews ──< aa_review_answers 외부 AI 수동 리뷰
  │              └──< aa_review_findings 리뷰 지적 사항
  ├──< aa_notes                         메모·질문·결정
  ├──< aa_decisions                     결정 기록(ADR)과 배치안 비교 (컴포넌트 연결은 모델의 decisionIds)
  └──< aa_intakes                       요구사항 자료와 분석 결과 (등록 전에는 프로젝트 없음, 원본 파일은 Storage aa-intake)

cb_cases (1)                            Casebook (API 전용, 사용자별 코드 목록은 cb_settings)
  ├──< cb_events                        단계 이벤트 (스텝 코드·분·결과 코드)
  ├──1 cb_retros                        회고 3줄
  ├──< cb_scores                        점수 (P2용 자리, API 없음)
  └──< cb_improvements (source_case_id) 개선 항목 — 케이스가 지워지면 출처만 비움
cb_versions                             대상별 버전 이력
```

---

## 콘텐츠 파이프라인 상태 머신

```
idea
  │  Plan 문서 approve
  ▼
planned
  │  Design 문서 approve
  ▼
designed
  │  Dev Request 승인 API 또는 수동 전환
  ▼
ready_dev
  │  개발 시작 수동 전환
  ▼
in_dev
  │  배포 성공 처리(자동) 또는 수동 전환
  ▼
deployed
  │  헤더 [보관] 버튼
  ▼
archived
  │  헤더 [복원] 버튼
  ▼
idea  (재순환)
```

보관은 모든 단계에서 할 수 있다(개요 탭). 배포됨을 뺀 단계는 한 단계 뒤로 돌릴 수 있다. 문서 승인은 상태를 앞으로만 옮긴다. 규칙은 `backend/lib/contentStatus.js`.

---

## 핵심 헬퍼 & 패턴

### `buildQuery(params)` — `frontend/lib/api.ts`
`undefined` 값을 자동 제거하여 URLSearchParams 직렬화 버그 방지.
```ts
// 반드시 이 헬퍼 사용
const qs = buildQuery({ status, page, limit });
fetch(`/api/contents?${qs}`)
```

### `createJob()`과 `runInBackground()` — `backend/routes/generate.js`

작업을 등록한 뒤 서버 프로세스에서 Claude 호출, 결과 저장, 상태 갱신을 처리한다.

### `parseJsonSafe(text)` — `backend/lib/parseJsonSafe.js`
Claude 응답의 ```json 마크다운 블록 제거 후 JSON 파싱. `generate.js`, `contents.js`, `scheduler.js`가 불러 쓴다.

### `logActivity({ content_item_id, user_id, event_type, description, metadata })` — `backend/lib/activity.js`
모든 상태 변경·생성 이벤트 기록. 백엔드 라우트에서 직접 호출. 기록에 실패해도 요청은 계속한다.

### `readAll(() => query)` — `backend/lib/readAll.js`
Supabase는 한 번에 1,000행만 돌려준다. 합계나 전체 목록은 이 함수로 끝까지 읽는다 (`id`를 select에 넣는다).

---

## 의존성

### Backend
| 패키지 | 버전 | 용도 |
|---|---|---|
| express | ^4.22.3 | HTTP 서버 |
| @anthropic-ai/sdk | ^1.23.0 | Claude API |
| @supabase/supabase-js | ^2.43.0 | DB 접근 |
| node-cron | ^4.2.1 | 스케줄러 |
| mammoth, turndown, jszip, @xmldom/xmldom | ^1.13.1, ^7.2.5, ^3.10.2, ^0.8.15 | AA 자료: Word 읽기, Markdown 변환 |
| unpdf | ^3.1.0 | AA 자료: PDF 읽기 |

### Frontend
| 패키지 | 버전 | 용도 |
|---|---|---|
| next | 16.4.6 | 프레임워크 |
| react | 19.3.1 | UI |
| @supabase/ssr | 0.12.7 | Supabase 브라우저 클라이언트 구성 |
| lucide-react | 1.94.0 | 아이콘 (`components/Icon.tsx`) |
| pretendard | 1.3.9 | 글꼴 |
| marked | 18.2.1 | 마크다운 파싱 |
| dompurify | 3.5.0 | 미리보기 HTML 정화 |
| @xyflow/react | 12.12.1 | AA Studio 캔버스 (React Flow) |
| @dagrejs/dagre | ^1.1.8 | AA Mermaid 가져오기 자동 배치 |
| elkjs | 0.12.2 | AA Studio 자동 정렬 (Web Worker, EPL-2.0, `frontend/THIRD_PARTY_NOTICES.md`) |
| mermaid | 12.4.1 | AA Mermaid 미리보기 (securityLevel strict) |
| zustand | 5.1.0 | AA Studio 상태 저장소 |
