-- 가계부 계획: 연간 저축 목표와 카테고리별 월 예산.
-- 새 테이블만 추가하므로 지금 배포된 앱과도 함께 동작한다. 목표·예산이 없으면 가계부는 전처럼 보인다.

-- 한 해에 목표 하나. month_amounts는 따로 정한 달만 담는다 ({"1": 6000000}). 나머지 달은 남은 금액을 고르게 나눈다
create table public.budget_savings_goals (
  user_id       uuid not null references auth.users(id) on delete cascade,
  year          smallint not null check (year between 2000 and 2100),
  annual_amount bigint not null check (annual_amount > 0),
  month_amounts jsonb not null default '{}'::jsonb check (jsonb_typeof(month_amounts) = 'object'),
  updated_at    timestamptz not null default now(),
  primary key (user_id, year)
);

-- 카테고리별 한 달 예산. 매달 같은 금액을 쓴다
create table public.budget_category_budgets (
  user_id    uuid not null references auth.users(id) on delete cascade,
  category   text not null check (char_length(category) between 1 and 50),
  amount     bigint not null check (amount >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, category)
);

-- API(service_role) 전용
alter table public.budget_savings_goals enable row level security;
alter table public.budget_category_budgets enable row level security;
revoke all on public.budget_savings_goals from anon, authenticated;
revoke all on public.budget_category_budgets from anon, authenticated;
