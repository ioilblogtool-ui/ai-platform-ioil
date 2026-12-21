-- AA Workbench Intake: 요구사항 자료(PDF·Word·붙여넣기)로 프로젝트 만들기
-- 이전 코드와 호환된다: 새 테이블·함수·버킷과 aa_requirements의 기본값 있는 열 하나만 추가한다.

-- 1. 자료 한 건의 분석 내역
create table public.aa_intakes (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users(id) on delete cascade,
  project_id     uuid,                                -- 등록한 뒤에만
  status         text not null
                 check (status in ('uploading','extracting','extracted','running','ready','registered','failed','discarded')),
  source_kind    text not null check (source_kind in ('pdf','docx','text')),
  source_name    text check (char_length(source_name) <= 200),
  source_path    text,                                -- Storage 경로. 붙여넣기는 null
  source_size    integer,
  source_sha256  text,
  source_text    text,                                -- 뽑은 Markdown. 근거 대조의 기준
  source_pages   jsonb not null default '[]',         -- PDF: [{ page, offset }]
  extractor      text,                                -- 읽기 라이브러리 버전
  result         jsonb,                               -- { extract, compose, checks, composeError }
  model          text,
  usage          jsonb,
  error          jsonb,                               -- { code, message }
  run_id         uuid,                                -- 지금 도는 작업. 다르면 그 작업의 결과는 버린다
  runs           integer not null default 0,          -- Claude 분석 횟수 (하루 한도 계산)
  heartbeat_at   timestamptz,
  analyzed_at    timestamptz,
  created_at     timestamptz not null default now(),
  registered_at  timestamptz,
  -- 프로젝트가 지워지면 내역만 남고, 서버가 원본 파일과 함께 정리한다
  foreign key (project_id, user_id) references public.aa_projects(id, user_id) on delete set null (project_id)
);
create index aa_intakes_user_idx on public.aa_intakes (user_id, created_at desc);
create index aa_intakes_project_idx on public.aa_intakes (project_id);
create index aa_intakes_cleanup_idx on public.aa_intakes (created_at);
-- 분석은 사용자당 동시에 1건
create unique index aa_intakes_one_running on public.aa_intakes (user_id) where status = 'running';

-- 2. 요구사항의 출처: { intakeId, externalIds, section, quote, page, area }. 직접 만든 요구사항은 {}
alter table public.aa_requirements add column source jsonb not null default '{}';

-- 3. 등록: 프로젝트 + Draft + 요구사항 + 노트를 한 트랜잭션으로. 이미 등록했으면 그 프로젝트를 돌려준다.
--    입력값 검사와 별칭 → uuid 변환은 API가 먼저 한다.
create function public.aa_register_intake(
  p_intake uuid, p_user uuid, p_name text, p_description text, p_readme_md text,
  p_model jsonb, p_requirements jsonb, p_notes jsonb
) returns jsonb
language plpgsql
set search_path to 'public'
as $$
declare
  v_intake public.aa_intakes;
  v_project uuid;
  r jsonb;
  v_order int := 0;
begin
  select * into v_intake from public.aa_intakes where id = p_intake and user_id = p_user for update;
  if not found then raise exception using errcode = 'P0002', message = 'INTAKE_NOT_FOUND'; end if;
  if v_intake.status = 'registered' and v_intake.project_id is not null then
    return jsonb_build_object('projectId', v_intake.project_id, 'created', false);
  end if;
  if v_intake.status <> 'ready' then
    raise exception using errcode = '55000', message = 'INTAKE_NOT_READY';
  end if;

  v_project := (public.aa_create_project(p_user, p_name, p_description, p_readme_md, p_model)).id;

  for r in select value from jsonb_array_elements(p_requirements) loop
    insert into public.aa_requirements
      (id, project_id, user_id, code, kind, category, title, description, target, priority, sort_order, source)
    values
      ((r->>'id')::uuid, v_project, p_user, public.aa_next_code(v_project, upper(r->>'kind')),
       r->>'kind', r->>'category', r->>'title', r->>'description', r->>'target', r->>'priority',
       v_order, r->'source');
    v_order := v_order + 1;
  end loop;

  insert into public.aa_notes (project_id, user_id, target_type, kind, status, title, body_md, source)
  select v_project, p_user, 'project', n->>'kind',
         case when n->>'kind' in ('question','todo') then 'open' end,
         n->>'title', coalesce(n->>'bodyMd', ''), n->>'source'
    from jsonb_array_elements(p_notes) n;

  update public.aa_intakes
     set status = 'registered', project_id = v_project, registered_at = now()
   where id = p_intake;

  return jsonb_build_object('projectId', v_project, 'created', true);
end $$;

-- 4. 접근 경계: API(service_role) 전용
alter table public.aa_intakes enable row level security;
revoke all on public.aa_intakes from anon, authenticated;
revoke all on function public.aa_register_intake(uuid, uuid, text, text, text, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant all on public.aa_intakes to service_role;
grant execute on function public.aa_register_intake(uuid, uuid, text, text, text, jsonb, jsonb, jsonb) to service_role;

-- 5. 원본 파일을 두는 비공개 버킷 (20MB, PDF·Word만).
--    storage.objects에 정책을 만들지 않으므로 브라우저는 백엔드가 만든 짧은 유효 시간의 주소로만 접근한다.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('aa-intake', 'aa-intake', false, 20971520, array[
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
])
on conflict (id) do update
  set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
