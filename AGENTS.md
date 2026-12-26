# Agent Guide — AI Platform Content Ops

이 파일은 Claude Code가 이 프로젝트를 이어받을 때 빠르게 컨텍스트를 복원하기 위한 가이드다.  
상세 아키텍처는 `CLAUDE.md` 참조.

---

## 현재 작업 상태

Content Ops, 나만의 AI, AA Workbench, Casebook과 통합 홈(`/portal`)이 운영 중이다. 배포와 실행 방법은 [README](README.md)를 본다.

화면별 완료·일부·미개발 상태와 다음 후보는 [기능 지도](docs/feature-map.html)에 있다. 상태와 설명은 `scripts/feature-map/features.json`에서 고치고 `node scripts/feature-map/build.js`로 다시 만든다.

---

## 새 페이지 만들 때 체크리스트

- [ ] 서비스에 맞는 라우트 그룹(`(ops)`·`(my-ai)`·`(aa)`·`(casebook)`) 하위에 디렉토리 생성
- [ ] `'use client'` 선언 필수
- [ ] API 함수는 `frontend/lib/api.ts`의 기존 함수 사용 (`buildQuery` 헬퍼 확인)
- [ ] 인라인 CSS만 사용 (Tailwind 금지)
- [ ] `PageHeader` 컴포넌트로 상단 헤더 구성
- [ ] 불러오기 실패는 `LoadError`로 표시 (빈 목록으로 보이지 않게)
- [ ] `scripts/feature-map/features.json`에 화면을 더하고 기능 지도를 다시 만든다
- [ ] Content [id] 탭 추가 시 `layout.tsx`의 `TABS` 배열에도 추가

---

## 공통 컴포넌트 사용법

```tsx
// Card
import Card, { CardHeader, CardTitle, EmptyState, LoadError } from '@/components/Card';
<Card style={{ padding: '16px 20px' }}>...</Card>
<EmptyState icon="list" text="데이터가 없습니다" />  // icon은 components/Icon.tsx의 이름
<LoadError what="작업을" message={error} onRetry={load} />  // "작업을 불러오지 못했습니다" + 다시 시도

// Button
import Button from '@/components/Button';
// variant: 'primary' | 'secondary' | 'ghost' | 'danger'
// size: 'sm' | 'md' | 'lg'
<Button variant="primary" size="sm" onClick={fn}>텍스트</Button>

// PageHeader
import PageHeader from '@/components/PageHeader';
<PageHeader title="작업" badge="12개" actions={<Button>...</Button>} />

// StatusBadge
import { ContentStatusBadge, DocStatusBadge, JobStatusBadge, DeployStatusDot } from '@/components/StatusBadge';
<ContentStatusBadge value={item.status} size="sm" />
<JobStatusBadge value={job.status} />
<DeployStatusDot value={dep.status} />
```

---

## 디자인 토큰

색은 `frontend/app/globals.css`의 토큰만 쓴다. 화면 파일에 HEX나 rgba를 적지 않는다. 전체 규칙은 `CLAUDE.md`의 "UI 디자인 원칙", 기준 문서는 `docs/plan/브랜드-디자인-기획서-v1.md`다.

```
배경 / 카드 / 강조 면:   var(--bg) / var(--surface) / var(--surface-raised)
보더 / 입력칸 보더:      var(--border) / var(--border-strong)
텍스트 주 / 보조 / 희미: var(--text) / var(--text-secondary) / var(--text-muted)
주요 버튼 (무채색):      <Button variant="primary"> 또는 ui-btn ui-btn-primary
상태:                    var(--success) / var(--warning) / var(--danger) / var(--info)
자산 증감:               var(--gain) / var(--loss)
서비스 색:               var(--accent)  (서비스 이름 표시, 현재 메뉴, 포털 카드에만)
```

---

## 알려진 패턴

### 목록 페이지 레이아웃 구조
```tsx
<div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
  <PageHeader title="..." badge="..." actions={...} />
  <div style={{ flex: 1, overflow: 'auto', padding: '24px 32px 40px', display: 'flex', flexDirection: 'column', gap: 16 }}>
    {/* 통계 카드 */}
    {/* 필터 바 */}
    {/* 테이블 or 카드 그리드 */}
  </div>
</div>
```

### 마스터-디테일 레이아웃 (prompt-library, templates)
```tsx
<div style={{ flex: 1, overflow: 'hidden', display: 'flex' }}>
  <div style={{ flex: selected ? '0 0 400px' : 1, ... }}>  {/* 목록 */}
  {selected && <div style={{ flex: 1, ... }}>...</div>}     {/* 디테일 */}
</div>
```

### Content [id] 탭 추가 방법
1. `frontend/app/(ops)/contents/[id]/<tab-name>/page.tsx` 생성
2. `frontend/app/(ops)/contents/[id]/layout.tsx` → `TABS` 배열에 `{ label: '탭명', href: 'tab-name' }` 추가

---

## 알려진 버그 & 해결된 이슈

| 이슈 | 상태 | 해결 |
|---|---|---|
| URLSearchParams undefined → "undefined" 직렬화 | ✅ | `buildQuery()` 헬퍼 사용 |
| `/dashboard` 라우트 충돌 | ✅ | `app/dashboard/` 디렉토리 삭제 |
| deployments `Record<string, number>` 타입 추론 오류 | ✅ | 명시적 타입 선언 |
