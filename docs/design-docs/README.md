# 설계 문서 인덱스 (design-docs)

> 구현 전에 설계 문서를 먼저 확인하라.
> 기획 문서(`docs/plan/`) 승인 후 설계 문서를 작성하고, 설계 승인 후 구현한다.

---

## 문서 목록

| 문서 | 설명 | 상태 | 날짜 |
|---|---|---|---|
| _(상위 디렉토리)_ `../plan/AI Platform — Content Ops Dashboard IA + 화면설계서 v1.md` | Content Ops 전체 IA + 화면 설계 | ✅ 완료 | 2026-04-10 |
| _(상위 디렉토리)_ `../plan/나만의-AI-대시보드-기획서-v1.md` | 나만의 AI 기획과 단계별 계획 | Phase 1~5 완료, Phase 6 예정 | 2026-04-17 |
| _(상위 디렉토리)_ `../plan/자산관리-모듈-고도화-기획.md` | 자산 모듈 고도화 | ✅ 완료 | 2026-04-17 |
| _(상위 디렉토리)_ `../plan/브랜드-디자인-기획서-v1.md` | 모든 화면의 디자인 기준 | ✅ 1~3단계 구현 | 2026-12-20 |

---

## 새 설계 문서 작성 가이드

### 파일 명명 규칙
```
YYYY-MM-DD_{기능명}-design.md
예: 2026-12-30_kanban-board-design.md
```

### 설계 문서 필수 포함 항목

```markdown
## 관련 기획 문서
링크: ../plan/{파일명}

## 데이터 모델 변경
새 테이블 또는 컬럼 추가 여부, ERD

## API 설계
새 엔드포인트 또는 변경되는 엔드포인트 명세

## 컴포넌트 설계
새 컴포넌트 또는 변경되는 컴포넌트

## 화면 설계
주요 화면 와이어프레임 또는 설명

## 상태 관리
새로운 상태 플로우 (있는 경우)

## 기술 결정 사항
왜 이 방식을 선택했는가 (트레이드오프 포함)

## 영향 범위
변경으로 인해 영향받는 기존 기능
```

---

## 설계 원칙 (현재 프로젝트)

### UI
- 스타일은 inline CSS, 색은 `frontend/app/globals.css`의 토큰만 사용 (`var(--bg)`, `var(--surface)` 등). 규칙은 `CLAUDE.md`의 "UI 디자인 원칙"
- 글라스모피즘, 그라데이션, 빛 번짐 효과를 쓰지 않는다
- 공통 컴포넌트 최대한 재사용 (`Button`, `Card`, `PageHeader`, `StatusBadge`)

### API
- RESTful 설계, 표준 HTTP 동사 사용
- 목록 응답: `{ data: [...], total: N }` 형식 유지
- 모든 라우트에 `requireAuth` 미들웨어

### DB
- 새 테이블: `supabase/migrations/`에 새 마이그레이션 추가 (`npx supabase@3.5.0 migration new <이름>`, SQL Editor에서 직접 바꾸지 않는다)
- `user_id` 컬럼 필수. 백엔드가 모든 조회에서 `user_id`로 거른다
- 모든 테이블은 API 전용이다. 마이그레이션에 RLS 켜기와 anon·authenticated 권한 회수(REVOKE)를 적는다
- `created_at`, `updated_at` 타임스탬프 표준 포함

---

## 설계 검토 체크리스트

- [ ] `docs/ARCHITECTURE.md` 의 기존 구조와 일관성 확인
- [ ] `docs/SECURITY.md` 보안 요구사항 충족
- [ ] 기존 공통 컴포넌트 재사용 가능 여부 검토
- [ ] DB 스키마 변경이 기존 쿼리에 영향 없음 확인
- [ ] API 응답 형식 일관성 확인
