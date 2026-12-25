-- 나만의 AI 채용: 공개 채용 페이지에서 모은 공고, 출처별 수집 상태, 관심 조건
-- 새 테이블만 추가하므로 이전 코드에 영향이 없다. 공고 전문은 저장하지 않는다 (짧은 근거 문장과 원문 링크만).

-- 1. 관심 조건 (직무·기술·지역·연차·점수 기준). 저장소가 공개라 실제 값은 여기에만 둔다
create table public.recruit_settings (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  criteria    jsonb not null default '{}',
  updated_at  timestamptz not null default now()
);

-- 2. 출처별 수집 상태
create table public.recruit_sources (
  user_id          uuid not null references auth.users(id) on delete cascade,
  source_key       text not null,
  name             text not null,
  page_url         text not null,
  last_try_at      timestamptz,
  last_success_at  timestamptz,
  error            text not null default '',
  warning          text not null default '',
  item_count       integer,
  primary key (user_id, source_key)
);

-- 3. 공고. 같은 출처의 같은 공고 번호는 한 번만 들어간다
create table public.recruit_jobs (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users(id) on delete cascade,
  source_key     text not null,
  external_id    text not null,
  company        text not null,
  title          text not null,
  category       text not null default '',
  location       text not null default '',
  employment     text not null default '',
  career         text not null default 'unknown' check (career in ('experienced','entry','any','unknown')),
  min_years      integer,
  max_years      integer,
  deadline       date,                                   -- null = 상시
  url            text not null check (url like 'https://%'),
  mark           text check (mark in ('interest','applied','hidden')),
  judgement      jsonb,                                  -- 관심 조건으로 본 점수와 근거
  changes        jsonb not null default '[]',            -- [{ at, what }]
  first_seen_at  timestamptz not null,
  last_seen_at   timestamptz not null,
  closed_at      timestamptz,                            -- 목록에서 사라진 시각
  list_hash      text,
  text_hash      text,
  rules_hash     text,
  detail_at      timestamptz,
  unique (user_id, source_key, external_id)
);

-- 4. 접근 경계: API(service_role) 전용
alter table public.recruit_settings enable row level security;
alter table public.recruit_sources  enable row level security;
alter table public.recruit_jobs     enable row level security;
revoke all on public.recruit_settings, public.recruit_sources, public.recruit_jobs from anon, authenticated;
grant all on public.recruit_settings, public.recruit_sources, public.recruit_jobs to service_role;
