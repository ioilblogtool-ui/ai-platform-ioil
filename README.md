# AI Platform

콘텐츠 운영, 개인 데이터 관리, 아키텍처 설계, 반복 업무 기록을 한곳에서 하는 플랫폼이다. 로그인하면 통합 홈(`/portal`)에서 오늘 확인할 것을 보고 서비스를 고른다.

| 서비스 | 시작 화면 | 기능 |
|---|---|---|
| 통합 홈 | `/portal` | 네 서비스에서 오늘 확인할 것, 서비스 선택 |
| Content Ops | `/dashboard` | 콘텐츠 기획, AI 문서 생성, 개발 요청, 배포 기록, AI 사용량 |
| 나만의 AI | `/my-ai` | 확인할 일과 추이를 모은 홈, 자산·가계부·부동산·투자, 건강·학습·육아·커리어 기록, 채용 공고, 콘텐츠 소재, 뉴스, AI 리포트 |
| AA Workbench | `/aa` | 아키텍처 설계·검증·버전 관리, 외부 AI 리뷰, 요구사항 자료 분석, 결정 기록, AS-IS/TO-BE 비교, 기술 현황 |
| Casebook | `/casebook` | 반복 업무 기록, 회고, 개선 로그 |
| 채팅 | `/chat` | 모델을 골라 Claude와 대화 |

화면별 상태(완료·일부·미개발)와 연결된 API·테이블은 [기능 지도](docs/feature-map.html)를 브라우저로 열어 본다.

## 폴더 구조

```
ai-platform-ioil/
├── frontend/     # Next.js 16 App Router (Vercel 배포, 로컬 3000)
├── backend/      # Node.js 24 LTS + Express (Railway 배포, 로컬 4000)
├── supabase/     # DB 마이그레이션과 로컬 DB 설정
├── scripts/      # 로컬 DB·개발 서버 실행, 기능 지도 생성
└── docs/         # 구조·보안·운영 문서와 기획서
```

자세한 폴더와 파일 설명은 [아키텍처](docs/ARCHITECTURE.md)에 있다.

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
```

선택 값(모두 비워 두면 꺼짐 또는 기본값). 자세한 설명은 `backend/.env.example`에 있다.

| 이름 | 하는 일 |
|---|---|
| `ERROR_ALERT_WEBHOOK_URL` | 서버 오류를 Slack·Discord로 알린다 ([설정 방법](#서버-오류-알림)) |
| `DB_KEEP_WARM_MINUTES` | 1~60분마다 DB를 조회해 첫 요청 지연을 줄인다 |
| `MOLIT_API_KEY` | 공공데이터포털의 아파트 매매(15126468)·전월세(15126474) 실거래가 API 인증키. 넣으면 관심 단지를 등록할 수 있고 매일 08:30(한국 시간)에 실거래를 모은다 |
| `RECRUIT_USER_ID` | 이 계정으로 매일 08:10(한국 시간)에 채용 공고를 모은다 |
| `SCHEDULER_USER_ID` | 이 계정으로 매일 자정(한국 시간)에 아이디어를 만든다 |
| `AA_INTAKE_ENABLED`, `AA_INTAKE_MODEL` | AA 요구사항 자료 분석을 켜고 모델을 정한다 |
| `AA_ASSIST_ENABLED`, `AA_ASSIST_MODEL` | AA 내부 구성 AI 제안을 켜고 모델을 정한다 (한 번에 약 $0.03) |
| `AI_RATE_LIMIT_WINDOW_MS`, `AI_RATE_LIMIT_MAX` | 사용자별 AI 호출 한도 (기본 10분당 30회) |
| `TWO_STEP_LOGIN` | 메일 장애 때만 `off` ([2단계 로그인](#2단계-로그인-비밀번호--메일-인증번호)) |

### frontend/.env.local
```
NEXT_PUBLIC_SUPABASE_URL=https://xxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<Supabase publishable 또는 anon 키>
NEXT_PUBLIC_API_URL=http://localhost:4000
```

선택 값: `NEXT_PUBLIC_AA_INTAKE=true`면 AA 요구사항 자료 화면이 보인다 (백엔드 `AA_INTAKE_ENABLED=true`와 함께 켠다). `NEXT_PUBLIC_AA_ASSIST=true`면 AA Studio에 [AI 제안 받기]가 보인다 (백엔드 `AA_ASSIST_ENABLED=true`와 함께 켠다). `NEXT_PUBLIC_AA_OPS_STRATEGY`, `NEXT_PUBLIC_AA_INFRA_VIEWS`, `NEXT_PUBLIC_AA_FINDINGS`는 `false`로 두면 AA의 해당 기능을 숨긴다 (기본 켜짐). `CSP_ENFORCE=true`면 허용하지 않은 스크립트와 연결을 막고, 없으면 브라우저 콘솔에 기록만 한다 ([docs/SECURITY.md](docs/SECURITY.md)). 프론트 값은 빌드에 들어가므로 바꾸면 다시 배포한다.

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
| `deployed` | 배포를 성공 처리하면 자동 전환, 또는 수동 전환 |

문서를 다시 승인해도 이미 지난 단계로 돌아가지 않는다.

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
- [품질 점검표](docs/QUALITY_SCORE.md)
- [기능 지도](docs/feature-map.html)
