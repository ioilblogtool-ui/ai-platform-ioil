-- 나만의 AI 커리어: 프로필, 회사, 프로젝트, 학력·자격증.
-- 새 테이블만 추가하므로 지금 배포된 앱과도 함께 동작한다. 날짜별 커리어 기록(user_module_records)은 그대로 둔다.
-- 기간은 달까지만 안다: 'YYYY-MM' 글자. 글자 순서가 곧 시간 순서다

create table public.career_profiles (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  headline   text not null default '' check (char_length(headline) <= 200),
  goal       text not null default '' check (char_length(goal) <= 1000),
  updated_at timestamptz not null default now()
);

create table public.career_employments (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users(id) on delete cascade,
  company      text not null check (char_length(company) between 1 and 100),
  department   text not null default '' check (char_length(department) <= 100),
  position     text not null default '' check (char_length(position) <= 100),
  job          text not null default '' check (char_length(job) <= 100),
  start_month  text not null check (start_month ~ '^(19|20)[0-9]{2}-(0[1-9]|1[0-2])$'),
  end_month    text check (end_month ~ '^(19|20)[0-9]{2}-(0[1-9]|1[0-2])$'),   -- 비어 있으면 재직 중
  summary      text not null default '' check (char_length(summary) <= 2000),
  basis        text not null default 'self' check (basis in ('proof', 'self', 'check')),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (end_month is null or end_month >= start_month),
  unique (id, user_id)
);
comment on column public.career_employments.basis is 'proof: 증빙으로 확인, self: 직접 적음, check: 확인 필요';
create index career_employments_user on public.career_employments (user_id, start_month desc);

create table public.career_projects (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users(id) on delete cascade,
  employment_id  uuid not null,
  name           text not null check (char_length(name) between 1 and 200),
  public_name    text not null default '' check (char_length(public_name) <= 200),
  role           text not null default '' check (char_length(role) <= 200),
  start_month    text not null check (start_month ~ '^(19|20)[0-9]{2}-(0[1-9]|1[0-2])$'),
  end_month      text check (end_month ~ '^(19|20)[0-9]{2}-(0[1-9]|1[0-2])$'),
  overview       text not null default '' check (char_length(overview) <= 2000),
  duties         text[] not null default '{}',
  outcomes       text[] not null default '{}',
  techs          text[] not null default '{}',
  basis          text not null default 'self' check (basis in ('proof', 'self', 'check')),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  check (end_month is null or end_month >= start_month),
  -- 다른 사용자의 회사에 붙일 수 없다
  foreign key (employment_id, user_id) references public.career_employments (id, user_id) on delete cascade
);
comment on column public.career_projects.public_name is '밖에 보일 이름. 비어 있으면 name을 쓴다';
create index career_projects_user on public.career_projects (user_id, start_month desc);
create index career_projects_employment on public.career_projects (employment_id);

create table public.career_credentials (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  kind        text not null check (kind in ('education', 'certificate', 'training', 'award')),
  name        text not null check (char_length(name) between 1 and 200),
  issuer      text not null default '' check (char_length(issuer) <= 100),
  start_month text check (start_month ~ '^(19|20)[0-9]{2}-(0[1-9]|1[0-2])$'),
  end_month   text check (end_month ~ '^(19|20)[0-9]{2}-(0[1-9]|1[0-2])$'),
  note        text not null default '' check (char_length(note) <= 500),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (end_month is null or start_month is null or end_month >= start_month)
);
create index career_credentials_user on public.career_credentials (user_id);

-- API(service_role) 전용
alter table public.career_profiles enable row level security;
alter table public.career_employments enable row level security;
alter table public.career_projects enable row level security;
alter table public.career_credentials enable row level security;
revoke all on public.career_profiles from anon, authenticated;
revoke all on public.career_employments from anon, authenticated;
revoke all on public.career_projects from anon, authenticated;
revoke all on public.career_credentials from anon, authenticated;
