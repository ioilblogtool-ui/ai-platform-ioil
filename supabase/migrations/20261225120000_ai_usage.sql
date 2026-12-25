-- AI 사용 기록: Claude 호출 한 번에 한 행. 기능별·월별 토큰과 예상 비용을 계산하는 데만 쓴다.
-- 새 테이블만 추가하므로 지금 배포된 앱과도 함께 동작한다.
--  - 프롬프트와 응답 내용, 어떤 콘텐츠·대화였는지는 저장하지 않는다.
--  - 비용은 저장하지 않는다. 단가표(backend/lib/claudeModels.js)로 조회할 때 계산한다.
--  - feature 목록은 backend/lib/aiUsage.js에 있다. 기능을 더할 때마다 DB를 바꾸지 않도록 형식만 확인한다.
create table public.ai_usage (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  feature       text not null check (feature ~ '^[a-z0-9_]{1,40}$'),
  model         text not null check (char_length(model) between 1 and 100),
  input_tokens  integer not null check (input_tokens >= 0),
  output_tokens integer not null check (output_tokens >= 0),
  created_at    timestamptz not null default now()
);
create index ai_usage_user_idx on public.ai_usage (user_id, created_at);

-- API(service_role) 전용
alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from anon, authenticated;
