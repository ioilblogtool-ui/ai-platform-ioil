# SECURITY.md — 보안 규칙

> API 키·외부 링크·민감 데이터를 다루는 모든 작업 전에 이 파일을 읽어라.
> 보안 규칙은 협상 불가. 위반 시 즉시 수정 후 PR 진행.

---

## 1. 환경변수 & 시크릿 관리

### 절대 금지
```
❌ 소스 코드에 API 키, 시크릿 하드코딩
❌ .env 파일 git commit
❌ console.log(process.env.ANTHROPIC_API_KEY) 등 시크릿 출력
❌ 클라이언트 번들에 서버 시크릿 노출 (NEXT_PUBLIC_ 접두사 주의)
```

### 주요 환경변수 (선택 값은 README의 환경변수 표)

**Backend (`backend/.env`)**
```
SUPABASE_URL=
SUPABASE_SERVICE_KEY=       ← service role key (절대 공개 금지)
ANTHROPIC_API_KEY=
PORT=4000
FRONTEND_URL=               ← CORS 허용 오리진 (Vercel 도메인)
ERROR_ALERT_WEBHOOK_URL=    ← 선택. 오류 알림 웹훅 (주소 자체가 비밀값, 절대 공개 금지)
```

**AA DB 테스트 (`backend/.env.test.local`, git 제외)** — 없으면 AA DB 테스트는 건너뛴다. CI에는 넣지 않는다.
```
AA_TEST_SUPABASE_URL= AA_TEST_SUPABASE_SERVICE_KEY= AA_TEST_SUPABASE_ANON_KEY=
AA_TEST_USER_A_ID= AA_TEST_USER_B_ID= AA_TEST_USER_A_EMAIL= AA_TEST_USER_A_PASSWORD= …
```

**Frontend (`frontend/.env.local`)**
```
NEXT_PUBLIC_API_URL=        ← 백엔드 URL (공개 가능)
NEXT_PUBLIC_SUPABASE_URL=   ← 공개 가능
NEXT_PUBLIC_SUPABASE_ANON_KEY=  ← anon 또는 publishable key (공개 가능, 테이블 직접 접근 권한 없음)
```

> `SUPABASE_SERVICE_KEY`는 절대 `NEXT_PUBLIC_` 접두사 붙이지 않는다.
> service role key는 RLS를 우회하므로 서버 측에서만 사용해야 한다.

`SUPABASE_SERVICE_KEY`에는 서버용 `sb_secret_…` 키를 넣는다. Vercel의 브라우저 환경변수에는 Supabase publishable 또는 anon 키만 저장한다.

---

## 2. 인증 & 인가

### 백엔드
```javascript
// 모든 라우트에 requireAuth 미들웨어 필수
router.get('/items', requireAuth, async (req, res) => {
  const userId = req.user.id;  // Supabase user UUID
  // ...
});
```

### 프론트엔드
```typescript
// components/shell/의 서비스별 Shell이 useRequireUser()로 로그인을 확인한다
// 새 라우트 그룹도 Shell을 만들어 확인을 포함한다. 데이터를 막는 것은 백엔드 requireAuth다
```

### 2단계 로그인 (비밀번호 + 메일 인증번호)
- `requireAuth`는 비밀번호로 만든 세션(`amr`에 `password`)이면서 메일 인증번호까지 확인한 세션만 통과시킨다. 아니면 403 (`EMAIL_CODE_REQUIRED`, `PASSWORD_LOGIN_REQUIRED`)
- 확인한 세션 ID는 `app_metadata.email_verified_sessions`에 적는다 (사용자가 고칠 수 없음, 최근 20개). 판정은 `backend/lib/twoStep.js` 한 곳
- 화면의 이동 제한(`frontend/lib/session.ts`)은 안내용이다. 막는 것은 백엔드다
- public 테이블은 anon·authenticated 권한을 모두 회수했다. 새 테이블을 만드는 마이그레이션에도 REVOKE를 적는다 (`backend/test/db/direct-access.test.js`가 검사). 권한이 남으면 비밀번호만 확인한 토큰으로 우회할 수 있다
- `verifyOtp`는 공용 Supabase 클라이언트로 부르지 않는다 (`backend/lib/emailCode.js` 주석)
- 한계: 메일함을 빼앗기면 비밀번호도 메일로 재설정할 수 있으므로 막지 못한다. `TWO_STEP_LOGIN=off`는 메일 장애 때만 잠시 쓴다

### AA Workbench 접근 경계
- 프로젝트 파일은 저장할 때와 같은 검사(모델·입력 규칙·키와 토큰)를 거친다. 파일에 적힌 ID는 쓰지 않고 서버가 새로 만든다. IP·내부 도메인·이메일은 막지 않고 내보낼 때와 가져올 때 알린다. 커리어 연결은 API와 DB(`(career_project_id, user_id)` 참조)가 모두 소유자를 확인한다.
- AA 테이블(`aa_*`)과 RPC는 **API 전용**이다. `anon`·`authenticated` 권한을 회수하고 RLS를 켜되 정책을 두지 않아, 브라우저의 Supabase 클라이언트로는 읽거나 쓸 수 없다. `service_role`(백엔드)만 접근한다.
- `/api/aa/projects/:projectId/*`는 모두 `router.param('projectId', loadProject)`를 거친다. 프로젝트가 없거나 다른 사용자의 것이면 **404 `NOT_FOUND`** (존재 여부를 드러내지 않도록 403이 아님). 하위 라우터를 새로 붙일 때도 `projects.js` 안에 붙여 이 확인을 거치게 한다.
- 요구사항 자료(`/api/aa/intakes/:id`)는 `router.param`이 소유권을 확인한다(없거나 남의 것 → 404). 원본 파일은 비공개 버킷 `aa-intake`(20MB, PDF·Word만)에 두고 `storage.objects`에 정책을 만들지 않는다. 브라우저는 백엔드가 만든 주소로만 올리고(덮어쓰기 불가) 연다(1분).
- 자료는 키·토큰이 있으면 Claude로 보내지 않고, IP·내부 도메인·이메일·공개 제한 문구는 확인을 받는다. 버리면 파일과 원문을 바로 지우고, 등록하지 않은 자료는 7일 뒤 지운다. 원문과 AI 응답은 로그에 남기지 않는다.
- AI 내부 구성 제안(`/api/aa/projects/:id/assist`, 기본 꺼짐)은 고른 컴포넌트의 이름·기술·설명·속성, 이웃과 안쪽 컴포넌트의 이름·타입·기술과 관계 라벨, 연결된 요구사항, 사용자가 적은 부탁만 Claude로 보낸다. 자유 속성·노트·다른 컴포넌트와 모델 ID는 보내지 않는다. 보내기 전에 화면에서 그대로 볼 수 있고, 키·토큰은 막고 IP·내부 도메인·이메일은 확인을 받는다. 응답은 추가할 컴포넌트와 관계만 골라 쓰며, 보낸 글과 응답은 저장하거나 로그에 남기지 않는다.
- 설계 모델에 키·토큰·PEM으로 보이는 값이 있으면 저장을 거부한다(V12, `lib/aa/sensitive-scan.js`).
- 외부 AI로 보내는 내보내기(README·Ask AI 번들)도 같은 검사를 거친다. 확실한 비밀값은 차단하고, 의심 항목은 사용자가 확인해야 내보낸다.
- 붙여넣은 서버 표는 브라우저에서만 읽는다. 묶은 결과(시스템·환경·역할·OS·사양·대수)만 설계로 저장하고, 서버 이름과 IP는 사용자가 고른 경우에만 설명에 적는다.
- 구성도 이미지·PPTX와 Excel 목록 내보내기는 브라우저에서 만들고 서버나 외부로 보내지 않는다. 그림에 보이는 IP·도메인을 검사하거나 경고하지 않으므로, 밖에 줄 때는 사용자가 미리보기로 확인한다.
- 기술 현황의 날짜 후보는 백엔드가 endoflife.date에서 가져온다. `tech-catalog.json`에 정해 둔 제품 이름만 주소에 넣고(그 밖의 값은 404), 버전·컴포넌트·프로젝트 이름은 보내지 않는다. 응답은 쓰는 칸만 골라 검사하고, 출처 주소는 http(s)만 저장한다.
- Mermaid 미리보기는 `securityLevel: 'strict'`, `htmlLabels: false`로 렌더링하고 SVG를 `<img>` data URL로 표시한다 (SVG 안의 스크립트·링크 실행 불가).

### Casebook 접근 경계
- `cb_*` 테이블은 AA와 같이 **API 전용**이다 (anon·authenticated 권한 회수, RLS 켜고 정책 없음). `backend/test/db/casebook-direct-access.test.js`가 로컬 DB에서 확인한다.
- `/api/casebook/cases/:caseId/*`는 `router.param('caseId', loadCase)`를 거친다. 남의 케이스·이벤트·개선 항목·버전은 404. 개선 항목의 출처 케이스도 본인 것만 연결된다.
- 원문·개인정보를 담는 칸은 두지 않는다. 코드·숫자·월 단위 날짜와 300자 이하 메모만 저장하고, 메모에 이메일·전화번호(9자리 이상 숫자) 형태가 있으면 400으로 거부한다 (`lib/casebook/rules.js`).
- 저장소가 공개이므로 실제 코드 값(패키지·단계·스텝 등)은 코드·시드·테스트에 넣지 않고 사용자별 `cb_settings`에만 둔다.

### 체크리스트
- [ ] 신규 라우트에 `requireAuth` 적용
- [ ] `req.user.id`로 요청 대상과 관련 리소스의 소유권 확인
- [ ] 다른 사용자의 데이터 접근 차단 확인
- [ ] 새 라우트 파일은 `backend/app.js`의 `ROUTES`에 추가 (`auth.test.js`가 하위 라우터까지 순회해 401을 검사)
- [ ] 새 리소스는 `ownership.test.js`에 다른 사용자 접근 케이스 추가

---

## 3. 입력 검증 & SQL 인젝션

### 필수 규칙
```javascript
// ✅ Supabase SDK 사용 (파라미터 바인딩 자동)
const { data } = await supabase
  .from('content_items')
  .select('*')
  .eq('id', contentId)   // 안전
  .eq('user_id', userId);

// ❌ 문자열 연결 금지
supabase.rpc(`SELECT * WHERE id = '${contentId}'`);  // 위험
```

### 사용자 입력 검증
```javascript
// 상태 값: 허용된 enum만 통과
const VALID_STATUSES = ['idea', 'planned', 'designed', 'ready_dev', 'in_dev', 'deployed', 'archived'];
if (!VALID_STATUSES.includes(req.body.status)) {
  return res.status(400).json({ error: 'Invalid status' });
}

// UUID 검증
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
if (!UUID_REGEX.test(req.params.id)) {
  return res.status(400).json({ error: 'Invalid ID' });
}
```

---

## 4. XSS 방지

### 마크다운 렌더링

`MarkdownPreview`는 Marked가 생성한 HTML을 DOMPurify로 정화한다. 파싱 실패 시 원문을 React 텍스트로 표시한다.
```tsx
// ✅ MarkdownPreview 컴포넌트 사용 (sanitization 포함)
import MarkdownPreview from '@/components/MarkdownPreview';
<MarkdownPreview content={document.content} />

// ❌ 직접 HTML 삽입 금지
<div dangerouslySetInnerHTML={{ __html: userContent }} />
```

### 텍스트 표시
```tsx
// ✅ React 자동 이스케이핑 활용
<span>{userInput}</span>

// ❌ HTML 문자열 직접 렌더링 금지
```

---

## 5. CORS & 네트워크

```javascript
// backend/app.js — CORS는 허용된 오리진만
app.use(cors({
  origin: ['http://localhost:3000', process.env.FRONTEND_URL].filter(Boolean),
  credentials: true,
}));
```

프로덕션 배포 시 `FRONTEND_URL`을 실제 Vercel 도메인으로 설정.

### 화면 보안 헤더 (`frontend/next.config.ts`)
- 모든 화면에 `X-Frame-Options: DENY`와 CSP `frame-ancestors 'none'`을 붙인다. 다른 사이트가 화면을 끼워 넣어 버튼을 누르게 하는 공격을 막는다
- 스크립트와 연결을 제한하는 CSP는 `frontend/proxy.ts`가 화면을 열 때마다 새 nonce로 만들어 붙인다. 허용 목록은 `frontend/lib/csp.ts` 한 곳에 있다: 스크립트는 nonce가 붙은 것과 그것이 불러온 것만, 연결은 이 사이트·백엔드·Supabase만
- `CSP_ENFORCE=true`일 때만 막고, 없으면 브라우저 콘솔에 기록만 한다(Report-Only). 서버에서 읽는 값이라 바꾼 뒤 다시 배포해야 한다. 문제가 생기면 값을 지우고 다시 배포하면 된다
- 스타일은 inline CSS를 쓰므로 `'unsafe-inline'`을 허용한다. 이미 허용된 스크립트가 스스로 만든 스크립트는 막지 못한다(`strict-dynamic`)
- 바깥 주소에서 스크립트·이미지·글꼴을 불러오거나 새 서버로 요청을 보내면 `lib/csp.ts`에 더한다. E2E는 늘 막는 상태로 돌고 `e2e/csp.spec.ts`가 검사한다

### API 응답 헤더 (`backend/app.js`)
- 모든 응답에 `X-Content-Type-Options: nosniff`를 붙이고 서버 종류를 알리는 `X-Powered-By`는 뺀다. `test/api/http.test.js`가 검사한다

### 본문 크기 한도 (`backend/app.js`)
- 기본 100KB. AA 설계 저장(`/api/aa/projects/:id/architecture`) 2MB, AA 수동 리뷰(`.../reviews`)와 요구사항 자료(`/api/aa/intakes`) 1MB, AA 프로젝트 파일 가져오기(`/api/aa/projects/import`) 4MB만 예외. 예외 파서는 전역 파서보다 먼저 등록해야 한다.
- 초과는 413 `PAYLOAD_TOO_LARGE`, 잘못된 JSON은 400 `VALIDATION_FAILED` (500으로 덮지 않음). `test/api/http.test.js`가 검사한다.
- 5xx 응답의 `error` 문구는 `hideServerErrors`가 일반 문구로 바꾸고 원문은 서버 로그에만 남긴다.

---

## 6. Claude API 응답 처리

- 뉴스·부동산 리포트는 Claude의 웹 검색을 쓴다. 관심 키워드와 매물의 단지 이름·지역이 검색어로 나간다. 상세 주소·가격·메모는 검색어에 넣지 않도록 지시하지만 코드로 막지는 않는다.
- 나만의 AI 통합 입력은 사용자가 적은 글(건강·육아 내용이 있을 수 있음)과 최근에 쓰던 가계부 카테고리·학습 과목 이름을 Claude로 보낸다. 저장된 아이 이름·금액·메모는 보내지 않는다. 버튼을 눌렀을 때만 보내고, 적은 글과 응답은 저장하거나 로그에 남기지 않는다. 응답은 정해진 칸만 골라 화면에 보이고, 사용자가 확인한 것만 저장한다.
- 커리어 업무 기록 정리는 사용자가 적은 글과, 그 무렵 프로젝트의 공개용 이름·역할·기술을 Claude로 보낸다. 공개용이 아닌 프로젝트 이름, 회사 이름, 연봉은 보내지 않는다. 인터넷 주소·이메일·전화번호·서버 IP·비밀값으로 보이는 내용이 있으면 보내지도 저장하지도 않고 알린다. 회사와 고객사의 이름은 자동으로 알 수 없어 화면에서 업종으로 바꿔 적으라고 안내한다. 정리한 결과는 사용자가 저장을 눌러야 남는다. 월간 리포트는 사용자가 버튼을 눌렀을 때만 그달의 정리한 업무 기록(정리하지 않은 기록은 적은 글), 진행 중인 목표의 제목·기한·공부 시간, 과목별 공부 시간, 확정한 역량 수준, 공고 비교 결과(영역·기술 이름·공고 수)를 보낸다. 이력에 적은 회사 이름과 공개용이 아닌 프로젝트 이름은 바꿔 보내고, 연봉·목표의 메모·공고의 회사 이름은 보내지 않으며, 주소나 비밀값으로 보이는 줄은 뺀다. 역량 추천은 사용자가 버튼을 눌렀을 때만 프로젝트의 공개용 이름·기간·역할·기술·한 일·성과·의사결정·문제 해결, 정리한 업무 기록(원문 제외), 자격증·교육·수상 이름, 과목별 공부 시간을 보낸다. 회사 이름, 공개용이 아닌 프로젝트 이름, 연봉, 근거·회고·면접 준비는 보내지 않고, 주소나 비밀값으로 보이는 줄은 뺀다. 글 안에 직접 적은 이름은 가리지 못하므로 화면에서 알린다. 추천은 저장하지 않는다. 문서의 소개 글은 사용자가 버튼을 눌렀을 때만, 이력서·경력기술서는 고른 프로젝트의 같은 내용과 자격증·교육·수상 이름을, 성과평가는 고른 기간의 정리한 업무 기록(원문 제외)을 보낸다. 공고를 골랐으면 찾아 둔 기술 이름만 보내고 회사와 본문은 보내지 않는다. 이력에 적은 회사 이름과 공개용이 아닌 프로젝트 이름은 바꾸고, 고친 문서의 글은 보내지 않는다. 결과는 사용자가 문서에 넣어 저장해야 남는다.
- 커리어 문서에는 인터넷 주소·이메일·전화번호·서버 IP·비밀값으로 보이는 내용을 저장하지 않는다(API가 거절). Word 파일에 넣는 이름과 연락처는 브라우저 안에서만 쓰고 서버로 보내거나 저장하지 않는다. 저장하지 않은 글은 그 브라우저 탭의 sessionStorage에만 둔다.
- 검색 결과는 남이 쓴 글이다. 그 안의 지시를 따르지 않게 지시하고, 출처 주소는 `http(s)`만 저장한다.

```javascript
// Claude 응답을 DB에 저장하기 전 반드시 파싱 검증
const parsed = parseJsonSafe(claudeResponse);
if (!parsed) {
  // 실패 처리 — 원본 텍스트를 그대로 DB에 저장하지 않음
  throw new Error('Invalid Claude response format');
}
```

Claude 응답에 스크립트 인젝션이 포함될 수 있으므로 항상 `MarkdownPreview`를 통해 렌더링.

---

## 7. 민감 데이터 로깅 금지

Railway의 `http_request` 로그는 메서드, 라우트 패턴, 상태 코드, 처리 시간을 남긴다. 요청 헤더, 본문, 쿼리 값과 실제 경로 ID는 기록하지 않는다. 화면·로그를 공유할 때 `Authorization`, `Cookie`, 환경변수 값을 가린다.

```javascript
// ❌ 절대 금지
console.log('User data:', req.user);
console.log('API Key:', process.env.ANTHROPIC_API_KEY);
console.log('Request body:', req.body);  // 민감 데이터 포함 가능

// ✅ 허용
console.log('[generate] jobId:', jobId, 'type:', jobType);
console.log('[scheduler] 아이디어 생성 완료:', contentId);
```

### 외부로 보내는 오류 알림 (`backend/lib/errorAlert.js`)
- 웹훅으로 보내는 것은 라우트 패턴·작업 종류, 상태 코드, 오류 종류(예외 이름·코드)뿐이다. 요청 본문, 헤더, 쿼리, 실제 경로 ID, 사용자 정보는 보내지 않는다.
- 오류의 `message`·`details`·`stack`은 보내지 않는다. DB·외부 API 오류 문구에 사용자 값이 섞일 수 있다 (예: 중복 키 오류의 이메일). `errorKind()`가 정해진 모양의 이름·코드만 통과시킨다.
- 새 알림을 붙일 때 `alertError()`의 `where`에는 코드에 적힌 고정 문구나 `routeTemplate()` 결과만 넣는다.
- 웹훅 주소는 로그에 남기지 않는다.

---

## 8. 보안 사고 대응

의심스러운 활동 발견 시:
1. Supabase 또는 Anthropic에서 새 키를 발급하고 사용하는 서비스의 환경변수에 반영
2. 노출된 키를 공급자 대시보드에서 폐기
3. `activity_logs` 테이블에서 이상 활동 패턴 확인
4. Anthropic Console에서 API 사용량 확인

## 9. 남아 있는 보완 항목

- 문서와 연결된 콘텐츠의 소유자가 동일하도록 DB 정책이나 제약을 보강한다.
- AI 호출의 동시 실행 제한 (사용자별 요청 한도는 `aiRateLimit`으로 적용됨).
