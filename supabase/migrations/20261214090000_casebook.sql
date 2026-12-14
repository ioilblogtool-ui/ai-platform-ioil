-- Casebook P1: 반복 업무 케이스 기록 + 회고 + 개선 로그 + 버전 이력
-- 새 테이블만 추가한다. 기존 테이블·함수는 건드리지 않으므로 지금 배포된 앱과도 함께 동작한다.
--
-- 저장 원칙
--  - 원문·개인정보를 담는 칸은 두지 않는다. 코드·숫자·구간·월 단위 날짜와 짧은 메모(300자)만 저장한다.
--  - 코드 값(패키지·단계·스텝 등)은 사용자별 cb_settings.codes에서 읽고 API가 검사한다.
--    DB는 코드 형식만 확인한다(목록 값은 사용자마다 다르므로 CHECK로 고정하지 않는다).
--  - 메모의 이메일·전화번호 형태 거부는 API(lib/casebook/rules.js)가 맡는다. DB는 길이만 막는다.
--  - cb_* 는 API(service_role) 전용이다. anon·authenticated 권한을 회수하고 RLS를 켜되 정책은 두지 않는다.

-- 0. updated_at 갱신 트리거 함수
create function public.cb_touch_updated_at() returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- 1. 사용자별 코드 목록
--    codes 형태: { "package": [{ "code": "...", "label": "..." }], "stage": [...], "step": [...],
--                 "career_band": [...], "role_group": [...], "result": [...] }
create table public.cb_settings (
  user_id    uuid primary key,
  codes      jsonb not null default '{}'::jsonb check (jsonb_typeof(codes) = 'object' and octet_length(codes::text) <= 65536),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger cb_settings_touch before update on public.cb_settings
  for each row execute function public.cb_touch_updated_at();

-- 2. 케이스 (반복 업무 1건)
create table public.cb_cases (
  id                    uuid primary key default gen_random_uuid(),
  user_id               uuid not null,
  kind                  text not null default 'real' check (kind in ('real','pilot','test')),
  package_code          text not null check (package_code ~ '^[A-Za-z0-9_.-]{1,40}$'),
  career_band           text check (career_band is null or career_band ~ '^[A-Za-z0-9_.-]{1,40}$'),
  role_group            text check (role_group is null or role_group ~ '^[A-Za-z0-9_.-]{1,40}$'),
  stage                 text not null check (stage ~ '^[A-Za-z0-9_.-]{1,40}$'),
  ai_used               boolean not null default false,
  started_month         text not null check (started_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  purchase_confirmed_at date,
  raw_delete_due_at     date,                 -- 로컬 원문 삭제 기한
  deleted_at            timestamptz,          -- 로컬 원문 삭제를 마친 시각 (케이스 행 자체는 남는다)
  local_ref_removed     boolean not null default false,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (id, user_id)                        -- 하위 테이블이 같은 사용자의 케이스만 가리키게 한다
);
create index cb_cases_user_idx on public.cb_cases (user_id, started_month desc);
create trigger cb_cases_touch before update on public.cb_cases
  for each row execute function public.cb_touch_updated_at();

-- 3. 단계 이벤트 (케이스 타임라인)
create table public.cb_events (
  id              uuid primary key default gen_random_uuid(),
  case_id         uuid not null,
  user_id         uuid not null,
  step_code       text not null check (step_code ~ '^[A-Za-z0-9_.-]{1,40}$'),
  occurred_at     timestamptz not null default now(),
  tool_version    text check (tool_version is null or tool_version ~ '^[A-Za-z0-9_.+-]{1,40}$'),
  pattern_version text check (pattern_version is null or pattern_version ~ '^[A-Za-z0-9_.+-]{1,40}$'),
  minutes         integer check (minutes is null or (minutes >= 0 and minutes <= 10000)),
  result_code     text check (result_code is null or result_code ~ '^[A-Za-z0-9_.-]{1,40}$'),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  foreign key (case_id, user_id) references public.cb_cases(id, user_id) on delete cascade
);
create index cb_events_case_idx on public.cb_events (case_id, occurred_at);
create trigger cb_events_touch before update on public.cb_events
  for each row execute function public.cb_touch_updated_at();

-- 4. 회고 3줄 (케이스당 1개)
create table public.cb_retros (
  id          uuid primary key default gen_random_uuid(),
  case_id     uuid not null unique,
  user_id     uuid not null,
  went_well   text check (went_well is null or char_length(went_well) <= 300),
  blocked     text check (blocked is null or char_length(blocked) <= 300),
  next_change text check (next_change is null or char_length(next_change) <= 300),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  foreign key (case_id, user_id) references public.cb_cases(id, user_id) on delete cascade
);
create trigger cb_retros_touch before update on public.cb_retros
  for each row execute function public.cb_touch_updated_at();

-- 5. 버전 이력 (대상별 버전)
create table public.cb_versions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null,
  target_type text not null check (target_type in ('rubric','pattern','command','template')),
  version     text not null check (version ~ '^[A-Za-z0-9_.+-]{1,40}$'),
  released_at date not null default current_date,
  change_note text check (change_note is null or char_length(change_note) <= 300),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (user_id, target_type, version)
);
create trigger cb_versions_touch before update on public.cb_versions
  for each row execute function public.cb_touch_updated_at();

-- 6. 개선 로그 (회고에서 나온 개선 항목)
create table public.cb_improvements (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null,
  source_case_id  uuid,
  target_type     text not null check (target_type in ('rubric','pattern','command','template')),
  status          text not null default 'proposed' check (status in ('proposed','approved','applied','verified')),
  applied_version text check (applied_version is null or applied_version ~ '^[A-Za-z0-9_.+-]{1,40}$'),
  before_metric   numeric,
  after_metric    numeric,
  method_note     text not null check (method_note ~ '\S' and char_length(method_note) <= 300),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  -- 케이스가 지워져도 개선 항목은 남는다 (출처만 비움)
  foreign key (source_case_id, user_id) references public.cb_cases(id, user_id) on delete set null (source_case_id),
  -- 반영(applied)·검증(verified) 상태는 반영 버전이 있어야 한다
  constraint cb_improvements_applied_version check (status in ('proposed','approved') or applied_version is not null)
);
create index cb_improvements_user_idx on public.cb_improvements (user_id, status);
create index cb_improvements_case_idx on public.cb_improvements (source_case_id);
create trigger cb_improvements_touch before update on public.cb_improvements
  for each row execute function public.cb_touch_updated_at();

-- 7. 점수 (P2 업로드용 자리. P1 API는 쓰지 않는다)
create table public.cb_scores (
  id               uuid primary key default gen_random_uuid(),
  case_id          uuid not null,
  user_id          uuid not null,
  run_no           integer not null default 1 check (run_no between 1 and 100),
  rubric_code      text not null check (rubric_code ~ '^[A-Za-z0-9_.+-]{1,40}$'),
  item_code        text not null check (item_code ~ '^[A-Za-z0-9_.-]{1,40}$'),
  ai_score         numeric,
  final_score      numeric,
  evidence_level   text check (evidence_level is null or evidence_level ~ '^[A-Za-z0-9_.-]{1,40}$'),
  diff_reason_code text check (diff_reason_code is null or diff_reason_code ~ '^[A-Za-z0-9_.-]{1,40}$'),
  created_at       timestamptz not null default now(),
  foreign key (case_id, user_id) references public.cb_cases(id, user_id) on delete cascade,
  unique (case_id, run_no, rubric_code, item_code)
);

-- 8. 접근 경계: API(service_role) 전용. 덤프·기본 권한에 기대지 않고 직접 적는다.
alter table public.cb_settings     enable row level security;
alter table public.cb_cases        enable row level security;
alter table public.cb_events       enable row level security;
alter table public.cb_retros       enable row level security;
alter table public.cb_versions     enable row level security;
alter table public.cb_improvements enable row level security;
alter table public.cb_scores       enable row level security;

revoke all on public.cb_settings, public.cb_cases, public.cb_events, public.cb_retros,
              public.cb_versions, public.cb_improvements, public.cb_scores
  from anon, authenticated;
revoke all on function public.cb_touch_updated_at() from public, anon, authenticated;

grant all on public.cb_settings, public.cb_cases, public.cb_events, public.cb_retros,
             public.cb_versions, public.cb_improvements, public.cb_scores
  to service_role;
