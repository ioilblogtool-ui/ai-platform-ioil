-- AA Workbench: 배치안 비교와 결정 기록(ADR).
--
-- 이전 코드와 호환된다: 새 테이블과 함수만 더한다. 운영 DB에 먼저 반영해도 지금 배포된 앱은 영향받지 않는다.
-- 컴포넌트 연결은 이 테이블에 두지 않는다. 설계 모델의 components[].decisionIds가 원본이다.

create table public.aa_decisions (
  id             uuid primary key default gen_random_uuid(),
  project_id     uuid not null,
  user_id        uuid not null,
  code           text not null,
  title          text not null check (title ~ '\S' and char_length(title) <= 120),
  status         text not null default 'proposed' check (status in ('proposed', 'accepted', 'superseded')),
  context        text not null default '' check (char_length(context) <= 3000),
  -- 비교한 대안. 비교표의 값은 저장한 때의 사본이라 나중에 설계를 고쳐도 바뀌지 않는다 (모양은 API가 검사)
  options        jsonb not null default '[]'::jsonb check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) <= 3),
  -- 비교표를 계산한 Draft revision
  basis_revision integer check (basis_revision is null or basis_revision >= 1),
  decision       text not null default '' check (char_length(decision) <= 3000),
  consequences   text not null default '' check (char_length(consequences) <= 3000),
  -- 이 결정이 채택되면 대체하는 이전 결정
  supersedes_id  uuid,
  decided_at     timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  foreign key (project_id, user_id) references public.aa_projects(id, user_id) on delete cascade,
  unique (project_id, id),
  unique (project_id, code),
  constraint aa_decisions_supersedes_other check (supersedes_id <> id),
  constraint aa_decisions_decided check (status = 'proposed' or (decision ~ '\S' and decided_at is not null))
);
-- 대체 대상도 같은 프로젝트의 것이어야 한다
alter table public.aa_decisions
  add constraint aa_decisions_supersedes_fk foreign key (project_id, supersedes_id)
  references public.aa_decisions(project_id, id) on delete set null (supersedes_id);
create index aa_decisions_supersedes_idx on public.aa_decisions (project_id, supersedes_id) where supersedes_id is not null;
create trigger aa_decisions_touch before update on public.aa_decisions
  for each row execute function public.aa_touch_updated_at();

-- 채택·채택 취소. 대체되는 이전 결정의 상태를 같은 트랜잭션에서 함께 바꾼다.
-- 반환: { status: 'ok' | 'not_found' | 'changed' | 'supersede_blocked' }
create function public.aa_set_decision_status(p_project uuid, p_user uuid, p_decision uuid, p_from text, p_to text)
returns jsonb
language plpgsql
set search_path to 'public'
as $$
declare
  d public.aa_decisions;
begin
  if (p_from, p_to) not in (('proposed', 'accepted'), ('accepted', 'proposed')) then
    raise exception using errcode = '22023', message = 'INVALID_TRANSITION';
  end if;
  -- 같은 프로젝트의 상태 변경은 하나씩 처리한다
  perform 1 from public.aa_projects where id = p_project and user_id = p_user for update;
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  select * into d from public.aa_decisions where id = p_decision and project_id = p_project and user_id = p_user for update;
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  if d.status <> p_from then return jsonb_build_object('status', 'changed', 'current', d.status); end if;

  if d.supersedes_id is not null then
    update public.aa_decisions
       set status = case when p_to = 'accepted' then 'superseded' else 'accepted' end
     where id = d.supersedes_id and project_id = p_project
       and status = case when p_to = 'accepted' then 'accepted' else 'superseded' end;
    if not found then return jsonb_build_object('status', 'supersede_blocked'); end if;
  end if;
  update public.aa_decisions
     set status = p_to, decided_at = case when p_to = 'accepted' then now() end
   where id = d.id;
  return jsonb_build_object('status', 'ok');
end $$;

-- 접근 경계: API(service_role) 전용
alter table public.aa_decisions enable row level security;
revoke all on public.aa_decisions from anon, authenticated;
revoke all on function public.aa_set_decision_status(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant all on public.aa_decisions to service_role;
grant execute on function public.aa_set_decision_status(uuid, uuid, uuid, text, text) to service_role;
