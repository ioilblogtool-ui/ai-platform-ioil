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
│   │   ├── portal/                  ← Content Ops·나만의 AI·AA Workbench·Casebook 선택
│   │   ├── (my-ai)/                 ← 개인 대시보드
│   │   ├── (aa)/                    ← AA Workbench (독립 레이아웃: 인증 체크 + 아이콘 레일)
│   │   │   └── aa/projects/         ← /aa/projects (목록), [id]/ 개요·architecture(Studio)·requirements·reviews·versions·compare
│   │   ├── (casebook)/              ← Casebook (인증 체크 + 아이콘 레일): /casebook → cases, cases/[id], summary, improvements, versions, settings
│   │   ├── auth/                    ← /auth (로그인·회원가입)
│   │   ├── chat/                    ← /chat (기존 채팅 UI — Content Ops와 독립)
│   │   └── (ops)/                   ← Content Ops 라우트 그룹
│   │       ├── layout.tsx           ← Sidebar + 인증 체크 (공통 래퍼)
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
│   │       └── settings/            ← /settings
│   │
│   ├── components/                  ← 공용 UI 컴포넌트
│   │   ├── Sidebar.tsx              ← 좌측 접이식 네비게이션
│   │   ├── Card.tsx                 ← Card, CardHeader, CardTitle, EmptyState, Divider
│   │   ├── Button.tsx               ← variant: primary|secondary|ghost|danger
│   │   ├── PageHeader.tsx           ← title + badge + breadcrumbs + actions 슬롯
│   │   ├── StatusBadge.tsx          ← ContentStatusBadge, DocStatusBadge, JobStatusBadge, DeployStatusDot
│   │   ├── PipelineStepper.tsx      ← 파이프라인 스텝 표시 + 클릭 전환
│   │   ├── MarkdownPreview.tsx      ← marked 기반 마크다운 렌더링
│   │   └── Skeleton.tsx             ← 로딩 스켈레톤
│   │
│   │   └── aa/                      ← AA 모달(Publish·AskAi·README 등), studio/ (React Flow 캔버스·노드·Inspector·팔레트)
│   │
│   ├── lib/
│   │   ├── api.ts                   ← 모든 API 호출 함수 + buildQuery() 헬퍼
│   │   ├── supabase.ts              ← Supabase 클라이언트 (인증용)
│   │   └── aa/                      ← AA API 클라이언트, studio-store(Zustand), model-ops(모델 변경 순수 함수), pattern-ops(패턴 넣기) 등
│   │
│   ├── test/aa/                     ← AA 프론트 단위 테스트 (node:test, *.test.mjs)
│   ├── test/casebook/               ← Casebook 표시 규칙 테스트 (lib/casebook/format.ts)
│   │
│   └── hooks/
│       └── useJobPoller.ts          ← 생성 작업 4초 폴링
│
├── backend/                         ← Express.js (port 4000)
│   ├── app.js                       ← createApp(): 미들웨어·본문 한도·에러 처리 + ROUTES 목록 (테스트가 불러옴)
│   ├── index.js                     ← 서버 실행(listen) + 스케줄러 시작
│   ├── middleware/
│   │   ├── auth.js                  ← requireAuth (JWT 검증 → req.user)
│   │   ├── aa-project.js            ← loadProject: AA 프로젝트 소유권 확인 (없거나 남의 것 → 404)
│   │   ├── casebook.js              ← Casebook: loadCase(케이스 소유권, 남의 것 → 404)·설정 코드 읽기·오류 응답
│   │   ├── aiRateLimit.js           ← Claude 호출 라우트의 사용자별 요청 한도
│   │   ├── hideServerErrors.js      ← 5xx 응답의 내부 오류 문구 숨김
│   │   ├── alertServerErrors.js     ← 5xx로 끝난 응답을 웹훅으로 알림
│   │   └── requestLog.js            ← 요청 로그 (경로 패턴·상태·시간만)
│   ├── lib/
│   │   ├── supabase.js              ← Supabase 서비스 롤 클라이언트
│   │   ├── activity.js              ← logActivity(supabase, userId, ...) 헬퍼
│   │   ├── parseJsonSafe.js, ideaFields.js, contentStatus.js ← 순수 로직 (단위 테스트 대상)
│   │   ├── errorAlert.js            ← 오류 알림 전송·묶기, 처리되지 않은 예외 알림 (ERROR_ALERT_WEBHOOK_URL이 있을 때만)
│   │   ├── scheduler.js             ← 활성화 시 매일 자정 KST에 아이디어 생성
│   │   ├── aa/                      ← AA 검증(V1~V20)·정규화·의미 해시·Diff·내보내기·민감정보 검사, type-registry.json, patterns/(참조 패턴), intake*.js(요구사항 자료 읽기·분석·등록)
│   │   └── casebook/rules.js        ← Casebook 입력 규칙 (메모 길이·이메일/전화번호 거부, 설정 코드 검사, 개선 상태 전이)
│   └── routes/
│       ├── auth.js                  ← POST /api/auth/*
│       ├── chat.js                  ← POST /api/chat
│       ├── conversations.js         ← GET|POST|DELETE /api/conversations/*
│       ├── tasks.js                 ← GET|POST /api/tasks/*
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
│       ├── my-ai/                   ← /api/my-ai/* (자산·가계부·목표·리포트 등)
│       ├── aa/                      ← /api/aa/projects (+ 하위: requirements·notes·reviews·export·architecture/versions·compare), /api/aa/meta, /api/aa/intakes (요구사항 자료 분석)
│       └── casebook/                ← /api/casebook/{settings,cases(+events·retro),summary,improvements,versions}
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
  → generate.js: createJob() → runInBackground()
      ├── generation_jobs 에 'queued' 레코드 삽입
      ├── 비동기: Claude API 호출 (claude-sonnet-5-5)
      ├── parseJsonSafe() 로 응답 파싱
      ├── documents 테이블에 저장
      ├── logActivity() 호출
      └── generation_jobs status → 'done' | 'failed'
Frontend (useJobPoller)
  → 4초마다 GET /api/jobs/{jobId} 폴링
  → done 확인 후 문서 렌더링
```

### 콘텐츠 상태 전환

```
PipelineStepperFull (클릭)
  → layout.tsx: handleTransition(newStatus)
  → PATCH /api/contents/{id}/transition  { status }
  → contents.js: status 업데이트 + logActivity()
  → 프론트 상태 갱신
```

### AA Studio 저장·발행

```
Studio (studio-store, Zustand)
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

aa_projects (1)                         AA Workbench (API 전용 — 아래 SECURITY.md 참고)
  ├──1 aa_architecture_drafts           현재 Draft (revision으로 낙관적 잠금)
  ├──< aa_architecture_versions         발행된 버전 (불변)
  ├──< aa_requirements                  요구사항
  ├──< aa_reviews ──< aa_review_answers 외부 AI 수동 리뷰
  ├──< aa_notes                         메모·질문·결정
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
  │  배포 완료 수동 전환
  ▼
deployed
  │  헤더 Archive 버튼
  ▼
archived
  │  헤더 Restore 버튼
  ▼
idea  (재순환)
```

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

### `logActivity(supabase, userId, contentItemId, eventType, meta)` — `backend/lib/activity.js`
모든 상태 변경·생성 이벤트 기록. 백엔드 라우트에서 직접 호출.

---

## 의존성

### Backend
| 패키지 | 버전 | 용도 |
|---|---|---|
| express | ^4.19.2 | HTTP 서버 |
| @anthropic-ai/sdk | ^0.24.0 | Claude API |
| @supabase/supabase-js | ^2.43.0 | DB 접근 |
| node-cron | ^4.2.1 | 스케줄러 |
| jsonwebtoken | ^9.0.2 | JWT 검증 |

### Frontend
| 패키지 | 버전 | 용도 |
|---|---|---|
| next | 16.4.6 | 프레임워크 |
| react | 19.3.1 | UI |
| @supabase/ssr | 0.12.7 | Supabase 브라우저 클라이언트 구성 |
| marked | 18.2.1 | 마크다운 파싱 |
| dompurify | 3.5.0 | 미리보기 HTML 정화 |
| @xyflow/react | 12.12.1 | AA Studio 캔버스 (React Flow) |
| @dagrejs/dagre | ^1.1.8 | AA Mermaid 가져오기 자동 배치 |
| elkjs | 0.12.2 | AA Studio 자동 정렬 (Web Worker, EPL-2.0, `frontend/THIRD_PARTY_NOTICES.md`) |
| mermaid | 11.17.2 | AA Mermaid 미리보기 (securityLevel strict) |
| zustand | 5.1.0 | AA Studio 상태 저장소 |
