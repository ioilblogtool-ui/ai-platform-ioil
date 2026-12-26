# QUALITY_SCORE.md — 코드 품질 루브릭

> PR 생성 또는 배포 직전에 이 루브릭으로 변경사항을 자체 점검하라.
> 각 항목은 **Pass / Warn / Fail** 세 단계로 평가한다.

---

## 체크리스트

### 1. 정확성 (Correctness)

| 항목 | Pass 기준 | Fail 기준 |
|---|---|---|
| API 파라미터 직렬화 | `buildQuery()` 헬퍼 사용 | `URLSearchParams` 직접 사용 |
| JSON 파싱 | `parseJsonSafe()` 사용 (Claude 응답) | `JSON.parse()` 직접 사용 (Claude 응답) |
| 상태 전환 | 허용된 파이프라인 순서 준수 | 임의 상태 jump |
| 인증 | 모든 백엔드 라우트에 `requireAuth` 적용 | 미인증 라우트 존재 |
| DB 접근 | service role 클라이언트 사용 | anon key로 직접 접근 |

---

### 2. 프론트엔드 UI (Frontend UI)

| 항목 | Pass 기준 | Fail 기준 |
|---|---|---|
| 스타일링 | inline CSS. hover·focus·disabled만 `globals.css`의 `ui-*` 클래스 | Tailwind 클래스 사용 |
| 디자인 토큰 | 색은 `globals.css` 토큰만 사용 (`var(--surface)`, `var(--text)` 등) | 화면 파일에 HEX·rgba 직접 입력 |
| 서비스 색 | `--accent`는 서비스 이름 표시·현재 메뉴·포털 카드에만, 주요 버튼은 무채색 | 버튼이나 본문에 서비스 색 사용 |
| 글자와 상태 | 12px 이상, 상태는 점 + 글자, 아이콘은 `Icon.tsx` | 색만으로 상태 구분, 이모지를 아이콘으로 사용 |
| 컴포넌트 재사용 | `Button`, `Card`, `PageHeader`, `StatusBadge` 사용 | 중복 버튼·카드 직접 구현 |
| 새 페이지 | 해당 라우트 그룹 하위 (`(ops)`·`(my-ai)`·`(aa)`·`(casebook)`), `'use client'` 선언 | 루트 app/ 직접 생성 |
| AA 화면 (예외) | `(aa)`는 `AaShell`(공통 메뉴, Studio만 전체 화면)과 `components/aa/` 전용 컴포넌트를 쓴다. 디자인 토큰·inline CSS 규칙은 같다 | Content Ops Sidebar·탭 구조를 AA에 섞음 |
| AA 모델 변경 | `lib/aa/model-ops.ts` 순수 함수로만 변경, 삭제는 store의 `requestDelete` 한 곳 | 컴포넌트에서 모델 객체 직접 수정 |
| 탭 추가 | `[id]/layout.tsx` TABS 배열 업데이트 | 탭 추가 후 layout 미수정 |
| 빈 상태 | `EmptyState` 컴포넌트 사용 | 빈 화면에 아무것도 없음 |
| 불러오기 실패 | `LoadError`로 오류와 다시 시도 표시 | 실패를 빈 목록이나 0으로 표시 |
| 다시 부르는 화면 | 필터·달을 바꾸는 화면은 `useLatest`로 늦은 응답을 버림 | 예전 응답이 지금 화면을 덮음 |

---

### 3. 백엔드 API (Backend API)

| 항목 | Pass 기준 | Fail 기준 |
|---|---|---|
| AI 문서 생성 | `createJob()`과 `runInBackground()` 패턴 사용 | 작업 상태 갱신 누락 |
| Claude 호출 | `lib/claude.js`만 사용, `userId`·`feature` 전달, 라우트에 `aiRateLimit` | SDK 직접 호출, 사용량 누락 |
| 전체 조회·합계 | `readAll()` 사용 | 1,000행에서 조용히 잘림 |
| 활동 로그 | 상태 변경·생성 후 `logActivity()` 호출 | 이벤트 누락 |
| 오류 처리 | 적절한 HTTP 상태 코드 반환 (400/401/404/500) | 모든 오류를 200으로 반환 |
| 응답 구조 | 목록: `{ data: [...], total: N }` | 배열 직접 반환 |
| AA 오류 응답 | `lib/aa/errors.js`의 `sendError(res, status, code, message, details)` | 코드 없는 `{ error }`만 반환 |
| 새 라우트 | `app.js`의 `ROUTES`에 추가, 소유권 케이스를 `ownership.test.js`에 추가 | `app.use`로 따로 붙여 인증 검사에서 빠짐 |

---

### 4. 타입 안정성 (TypeScript)

| 항목 | Pass 기준 | Fail 기준 |
|---|---|---|
| 타입 오류 | `tsc --noEmit` 통과 | 타입 오류 있음 |
| 테스트 | 백엔드·프론트 `npm test`, E2E(`npm run test:e2e`) 통과 (CI와 같음) | 실패 또는 미실행 |
| `unknown` 타입 | 명시적 타입 가드 또는 캐스팅 | `as any` 남용 |
| API 응답 타입 | 인터페이스 정의 후 사용 | `any` 타입으로 받음 |

---

### 5. 보안 (Security)

| 항목 | Pass 기준 | Fail 기준 |
|---|---|---|
| 환경변수 | `.env` 파일 사용, 코드에 하드코딩 없음 | API 키 코드에 직접 포함 |
| 입력 검증 | 사용자 입력 서버 측 검증 | 검증 없이 DB 쿼리에 직접 사용 |
| SQL 인젝션 | Supabase SDK 파라미터 바인딩 사용 | 문자열 연결로 쿼리 생성 |
| XSS | `MarkdownPreview` 컴포넌트 사용 | `dangerouslySetInnerHTML` 직접 사용 |

→ 상세 보안 규칙은 `docs/SECURITY.md` 참조.

---

### 6. 성능 (Performance)

| 항목 | Pass 기준 | Warn 기준 |
|---|---|---|
| 폴링 간격 | 3초 이상 (현재 useJobPoller 3초, 작업 목록 4초) | 1초 이하 폴링 |
| 불필요한 리렌더 | `useCallback`/`useMemo` 적절히 사용 | 모든 렌더에 객체 재생성 |
| 대용량 목록 | 페이지네이션 구현 | 전체 데이터 한 번에 로드 |

---

## 점수 계산

| 등급 | 기준 |
|---|---|
| ✅ **Ship** | Fail 항목 0개 |
| ⚠️ **Fix Before Merge** | Fail 항목 1~2개 (사소한 것) |
| ❌ **Block** | Fail 항목 3개 이상 또는 보안 Fail 1개 이상 |

---

## PR 설명 필수 포함 항목

```markdown
## 변경 내용
- 무엇을 추가/수정/삭제했는가

## 테스트 방법
- 어떻게 검증했는가 (로컬 실행, 수동 테스트 시나리오)

## 품질 체크
- [ ] buildQuery() 헬퍼 사용 확인
- [ ] inline CSS와 디자인 토큰만 사용했는지 확인 (HEX 없음)
- [ ] requireAuth 미들웨어 적용 확인 (새 라우트는 ROUTES에 추가)
- [ ] TypeScript 오류 없음 확인
```
