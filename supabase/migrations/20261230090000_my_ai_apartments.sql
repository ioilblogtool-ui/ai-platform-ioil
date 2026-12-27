-- 나만의 AI 부동산: 관심 단지와 국토교통부 실거래 이력
-- 새 테이블만 추가하므로 이전 코드에 영향이 없다. 기존 realestate_watchlist(직접 적은 매물)는 그대로 둔다.

-- 1. 단지. 공개 자료라 사용자끼리 함께 쓴다 (누가 등록했는지는 apt_watches에만 있다)
create table public.apt_complexes (
  id               uuid primary key default gen_random_uuid(),
  lawd_cd          text not null check (lawd_cd ~ '^\d{5}$'),   -- 시·군·구
  umd              text not null,                                -- 법정동
  jibun            text not null default '',
  apt_key          text not null,                                -- 단지 일련번호, 없으면 다듬은 이름
  apt_seq          text,                                         -- 매매 자료에만 있다
  name             text not null,
  names            jsonb not null default '[]',                  -- 자료에 나온 이름들 (다듬은 값). 전월세를 잇는 데 쓴다
  sole_on_lot      boolean not null default false,               -- 그 지번에 단지가 하나뿐인지
  build_year       integer,
  areas            jsonb not null default '[]',                  -- 전용면적 정수 목록
  backfilled_at    timestamptz,                                  -- 과거 자료를 모두 받은 시각
  last_try_at      timestamptz,
  last_success_at  timestamptz,
  error            text not null default '',
  created_at       timestamptz not null default now(),
  unique (lawd_cd, umd, jibun, apt_key)
);

-- 2. 관심 등록: 단지 + 전용면적
create table public.apt_watches (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  complex_id    uuid not null references public.apt_complexes(id) on delete cascade,
  area_group    integer not null check (area_group between 1 and 999),
  role          text not null default 'interest' check (role in ('own','interest')),
  target_kind   text not null default 'sale' check (target_kind in ('sale','jeonse')),
  target_price  bigint check (target_price > 0),
  note          text not null default '' check (char_length(note) <= 300),
  created_at    timestamptz not null default now(),
  unique (user_id, complex_id, area_group)
);
create index apt_watches_complex_idx on public.apt_watches (complex_id);

-- 3. 실거래. 금액은 원 단위
create table public.apt_trades (
  id             uuid primary key default gen_random_uuid(),
  complex_id     uuid not null references public.apt_complexes(id) on delete cascade,
  source         text not null check (source in ('sale','rent')),
  deal_ym        text not null check (deal_ym ~ '^\d{6}$'),
  kind           text not null check (kind in ('sale','jeonse','wolse')),
  deal_date      date not null,
  area           numeric(9,4) not null check (area > 0),
  floor          integer not null default 0,                     -- 0 = 자료에 없음
  price          bigint not null check (price >= 0),             -- 매매가 또는 보증금
  monthly_rent   bigint not null default 0 check (monthly_rent >= 0),
  ordinal        integer not null default 0,                     -- 내용이 모두 같은 거래의 순번
  canceled       boolean not null default false,
  contract       text not null default '',                       -- 신규·갱신
  renewal_right  boolean not null default false,
  dealing        text not null default '',                       -- 중개거래·직거래
  first_seen_at  timestamptz,                                    -- 비어 있으면 등록할 때 받은 과거 자료
  unique (complex_id, kind, deal_date, area, floor, price, monthly_rent, ordinal)
);
create index apt_trades_month_idx on public.apt_trades (complex_id, source, deal_ym);

-- 4. 접근 경계: API(service_role) 전용
alter table public.apt_complexes enable row level security;
alter table public.apt_watches   enable row level security;
alter table public.apt_trades    enable row level security;
revoke all on public.apt_complexes, public.apt_watches, public.apt_trades from anon, authenticated;
grant all on public.apt_complexes, public.apt_watches, public.apt_trades to service_role;
