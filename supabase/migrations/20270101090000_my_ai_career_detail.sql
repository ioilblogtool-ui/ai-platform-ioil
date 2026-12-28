-- 커리어: 프로젝트 상세(의사결정·문제 해결·근거·회고·면접), 커리어 경로, 목표.
-- 칸과 테이블을 더하고 확인 상태에 '추정'을 더할 뿐이라, 지금 배포된 앱과도 함께 동작한다.

alter table public.career_projects
  add column category     text not null default '' check (char_length(category) <= 50),
  add column scope       text not null default '' check (char_length(scope) <= 500),
  add column own_techs   text[] not null default '{}',
  add column decisions   jsonb not null default '[]' check (jsonb_typeof(decisions) = 'array'),
  add column problems    jsonb not null default '[]' check (jsonb_typeof(problems) = 'array'),
  add column evidence    text[] not null default '{}',
  add column retro       text not null default '' check (char_length(retro) <= 2000),
  add column interview   jsonb not null default '[]' check (jsonb_typeof(interview) = 'array');
comment on column public.career_projects.own_techs is '쓰기만 한 것이 아니라 직접 설계한 기술';
comment on column public.career_projects.decisions is '[{ title, options, choice, reason, result }]';
comment on column public.career_projects.problems is '[{ title, action, result }]';
comment on column public.career_projects.evidence is '산출물 이름이나 확인한 방법. 주소는 적지 않는다';
comment on column public.career_projects.interview is '[{ question, answer }]';

alter table public.career_profiles
  add column stages text[] not null default '{}',
  add column stage  text not null default '' check (char_length(stage) <= 60);
comment on column public.career_profiles.stages is '커리어 경로. 앞에서부터 순서대로';
comment on column public.career_profiles.stage is '지금 단계 (stages 중 하나)';

-- 확인 상태에 추정(guess)을 더한다
alter table public.career_employments drop constraint career_employments_basis_check;
alter table public.career_employments add constraint career_employments_basis_check check (basis in ('proof', 'self', 'guess', 'check'));
alter table public.career_projects drop constraint career_projects_basis_check;
alter table public.career_projects add constraint career_projects_basis_check check (basis in ('proof', 'self', 'guess', 'check'));
comment on column public.career_employments.basis is 'proof: 증빙으로 확인, self: 직접 적음, guess: 추정, check: 확인 필요';

create table public.career_goals (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  title      text not null check (char_length(title) between 1 and 200),
  due_month  text check (due_month ~ '^(19|20)[0-9]{2}-(0[1-9]|1[0-2])$'),   -- 비어 있으면 기한 없음
  status     text not null default 'planned' check (status in ('planned', 'doing', 'done')),
  note       text not null default '' check (char_length(note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index career_goals_user on public.career_goals (user_id);

-- API(service_role) 전용
alter table public.career_goals enable row level security;
revoke all on public.career_goals from anon, authenticated;
