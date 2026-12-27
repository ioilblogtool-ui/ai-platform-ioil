-- AA Workbench: 제품·버전별 지원 종료일과 확인 기록.
--
-- 이전 코드와 호환된다: 새 테이블만 더한다. 운영 DB에 먼저 반영해도 지금 배포된 앱은 영향받지 않는다.
-- 어느 컴포넌트가 쓰는지는 저장하지 않는다. 설계 모델에 적힌 기술에서 볼 때마다 계산한다.

create table public.aa_tech_lifecycles (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  -- 제품 구분 값. 제품 목록에 있으면 그 key, 없으면 'x:' + 설계에 적힌 이름(소문자)
  product_key   text not null check (product_key ~ '\S' and char_length(product_key) <= 160),
  product_name  text not null check (product_name ~ '\S' and char_length(product_name) <= 160),
  version       text not null check (version ~ '\S' and char_length(version) <= 40),
  -- 기본 지원 종료일. 오픈소스는 무료 지원, 상용 제품은 기본 계약 지원이 끝나는 날
  support_end   date,
  -- 따로 비용을 내는 연장 지원 종료일
  extended_end  date,
  source_url    text check (source_url is null or (source_url ~ '^https?://' and char_length(source_url) <= 500)),
  checked_at    date,
  status        text not null default 'check' check (status in ('check', 'review', 'done')),
  note          text not null default '' check (char_length(note) <= 2000),
  -- 호환성 확인 항목별 근거 { 항목 id: 글 } (모양은 API가 검사)
  evidence      jsonb not null default '{}'::jsonb check (jsonb_typeof(evidence) = 'object'),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (user_id, product_key, version),
  -- 출처와 확인한 날이 없으면 '확인 필요'로만 남는다
  constraint aa_tech_lifecycles_judged check (status = 'check' or (source_url is not null and checked_at is not null)),
  constraint aa_tech_lifecycles_order check (support_end is null or extended_end is null or extended_end >= support_end)
);
create trigger aa_tech_lifecycles_touch before update on public.aa_tech_lifecycles
  for each row execute function public.aa_touch_updated_at();

-- 접근 경계: API(service_role) 전용
alter table public.aa_tech_lifecycles enable row level security;
revoke all on public.aa_tech_lifecycles from anon, authenticated;
grant all on public.aa_tech_lifecycles to service_role;
