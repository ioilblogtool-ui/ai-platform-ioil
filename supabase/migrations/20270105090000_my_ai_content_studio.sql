-- 나만의 AI 콘텐츠 스튜디오: 운영하는 브랜드(채널 묶음)와 소재함
-- 새 테이블만 추가하므로 이전 코드에 영향이 없다. 원문과 영상은 저장하지 않는다 (제목·링크·인기 숫자만).
-- Content Ops의 content_items·content_ideas와 다른 기능이라 studio_ 로 시작한다.

-- 1. 브랜드. 유튜브·인스타그램 같은 채널은 브랜드 안에 목록으로 둔다
create table public.studio_brands (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users(id) on delete cascade,
  name             text not null check (char_length(name) between 1 and 40),
  tagline          text not null default '' check (char_length(tagline) <= 100),
  stage            text not null default 'preparing' check (stage in ('preparing','active','paused')),
  colors           jsonb not null default '[]',   -- ['#RRGGBB']
  rules            text not null default '' check (char_length(rules) <= 2000),
  channels         jsonb not null default '[]',   -- [{ platform, name, url, status }]
  keywords         jsonb not null default '[]',   -- 수집할 때 찾을 말
  youtube          jsonb not null default '[]',   -- [{ name, id }] 새 영상을 볼 유튜브 채널
  auto_collect     boolean not null default false,
  source_results   jsonb not null default '[]',   -- 마지막 수집의 출처별 결과 [{ name, count, error }]
  last_try_at      timestamptz,
  last_success_at  timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (user_id, name)
);

-- 2. 소재. 같은 브랜드에 같은 주소는 한 번만 들어간다 (주소 없이 직접 적은 소재는 여럿 둘 수 있다)
create table public.studio_topics (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users(id) on delete cascade,
  brand_id         uuid not null references public.studio_brands(id) on delete cascade,
  origin           text not null check (origin in ('collected','manual')),
  source           text not null default '' check (char_length(source) <= 60),
  title            text not null check (char_length(title) between 1 and 200),
  url              text check (url ~ '^https?://' and char_length(url) <= 500),
  url_key          text,                            -- 추적 값을 뗀 주소
  popularity       bigint,
  popularity_unit  text not null default '',
  published_at     timestamptz,
  score            integer check (score between 0 and 100),
  status           text not null default 'new' check (status in ('new','waiting','testing','done','dropped')),
  note             text not null default '' check (char_length(note) <= 500),   -- 무엇이 좋았나
  plan             text not null default '' check (char_length(plan) <= 500),   -- 해볼 것
  first_seen_at    timestamptz not null default now(),
  last_seen_at     timestamptz not null default now(),
  unique (brand_id, url_key)
);
create index idx_studio_topics_user on public.studio_topics (user_id, brand_id);

-- 3. 접근 경계: API(service_role) 전용
alter table public.studio_brands enable row level security;
alter table public.studio_topics enable row level security;
revoke all on public.studio_brands, public.studio_topics from anon, authenticated;
grant all on public.studio_brands, public.studio_topics to service_role;
