-- AA Workbench Sprint 12: 수동 리뷰 답변에서 만든 Finding (REV-M4, D-46)
-- 계획: docs/aa-workbench/exec-plans/2026-12-07_sprint12-exec-plan.md (C1~C3)
--
-- 이전 코드와 호환된다: 새 테이블·함수를 추가하고, 기존 aa_review_answers에 unique 제약 하나를 더할 뿐이다.
-- 운영 DB에 먼저 반영해도 지금 배포된 앱은 영향받지 않는다.
-- Validation·Evidence·ADR, 같은 프로젝트 요구사항 트리거, in_validation 전이는 Sprint 13에서 따로 추가한다.

-- 1. 답변이 어느 리뷰 것인지 DB가 확인할 수 있게 한다 (Finding → 답변 FK의 대상).
--    id가 이미 PK라 기존 행은 항상 만족한다.
alter table public.aa_review_answers
  add constraint aa_review_answers_review_id_id_key unique (review_id, id);

-- 2. Finding
create table public.aa_review_findings (
  id                uuid primary key default gen_random_uuid(),
  review_id         uuid not null,
  project_id        uuid not null,
  user_id           uuid not null,
  code              text not null,
  area              text not null default 'reliability'
                    check (area in ('reliability','performance','scalability','security','operations','cost','quality')),
  severity          text not null default 'medium' check (severity in ('high','medium','low')),
  title             text not null check (title ~ '\S' and char_length(title) <= 120),
  rationale         text not null default '' check (char_length(rationale) <= 2000),
  recommendation    text not null default '' check (char_length(recommendation) <= 2000),
  origin            text not null default 'external_ai' check (origin in ('external_ai','api_ai','human')),
  excerpt           text check (excerpt is null or char_length(excerpt) <= 4000),
  answer_id         uuid,
  component_ids     text[] not null default '{}',
  requirement_ids   uuid[] not null default '{}',   -- Sprint 13까지 비워 둔다 (API가 받지 않음)
  anchor            text not null default 'component' check (anchor in ('component','project')),
  status            text not null default 'open'
                    check (status in ('open','accepted','rejected','in_validation','resolved')),
  reject_reason     text check (reject_reason is null or char_length(reject_reason) <= 1000),
  resolve_reason    text check (resolve_reason is null or char_length(resolve_reason) <= 1000),
  status_changed_at timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  foreign key (project_id, user_id) references public.aa_projects(id, user_id) on delete cascade,
  foreign key (project_id, review_id) references public.aa_reviews(project_id, id) on delete cascade,
  -- 같은 리뷰의 답변만 연결된다 (같은 프로젝트의 다른 리뷰 답변은 거부)
  -- 답변이 지워져도 Finding과 발췌는 남는다(answer_id만 비움). "발췌가 있으면 answerId 필수"는 생성 시 RPC·API가 확인한다
  foreign key (review_id, answer_id) references public.aa_review_answers(review_id, id) on delete set null (answer_id),
  unique (project_id, id),
  unique (project_id, code),
  -- 공백(탭·줄바꿈 포함)만 있는 사유는 사유가 아니다. btrim은 공백 문자만 지우므로 정규식으로 본다
  constraint aa_review_findings_rejected_reason check (status <> 'rejected' or coalesce(reject_reason, '') ~ '\S'),
  -- Sprint 12: 해결은 사유로만. Sprint 13 마이그레이션에서 "passed Validation 또는 사유"로 교체한다 (D-46)
  constraint aa_review_findings_resolved_reason check (status <> 'resolved' or coalesce(resolve_reason, '') ~ '\S'),
  check (anchor = 'project' or cardinality(component_ids) > 0)
);
create index aa_review_findings_status_idx on public.aa_review_findings (project_id, status, severity);
create index aa_review_findings_review_idx on public.aa_review_findings (review_id);
create index aa_review_findings_components_idx on public.aa_review_findings using gin (component_ids);
create trigger aa_findings_touch before update on public.aa_review_findings
  for each row execute function public.aa_touch_updated_at();

-- 3. 여러 Finding을 한 번에 만든다. 하나라도 실패하면 예외 → 전체 롤백(코드 번호도 되돌아감).
--    p_findings: [{ area, severity, title, rationale, recommendation, answerId, excerpt, componentIds }]
--    컴포넌트 존재·발췌 원문 포함·민감정보 검사는 API가 먼저 한다. 여기서는 소유권과 참조 경계를 다시 확인한다.
create function public.aa_create_findings(p_project uuid, p_user uuid, p_review uuid, p_findings jsonb)
returns jsonb
language plpgsql
set search_path to 'public'
as $$
declare
  f jsonb;
  v_answer uuid;
  v_components text[];
  v_id uuid;
  v_code text;
  v_out jsonb := '[]'::jsonb;
begin
  perform 1 from public.aa_projects where id = p_project and user_id = p_user;
  if not found then raise exception using errcode = 'P0002', message = 'PROJECT_NOT_FOUND'; end if;

  perform 1 from public.aa_reviews where id = p_review and project_id = p_project;
  if not found then raise exception using errcode = 'P0002', message = 'REVIEW_NOT_FOUND'; end if;

  if jsonb_typeof(p_findings) <> 'array' or jsonb_array_length(p_findings) = 0 or jsonb_array_length(p_findings) > 20 then
    raise exception using errcode = '22023', message = 'INVALID_FINDINGS';
  end if;

  for f in select value from jsonb_array_elements(p_findings) loop
    v_answer := nullif(f->>'answerId', '')::uuid;
    if f->>'excerpt' is not null and v_answer is null then
      raise exception using errcode = '22023', message = 'EXCERPT_REQUIRES_ANSWER';
    end if;
    if v_answer is not null then
      perform 1 from public.aa_review_answers where id = v_answer and review_id = p_review;
      if not found then raise exception using errcode = '22023', message = 'ANSWER_NOT_IN_REVIEW'; end if;
    end if;

    v_components := coalesce(array(select jsonb_array_elements_text(coalesce(f->'componentIds', '[]'::jsonb))), '{}');
    v_code := public.aa_next_code(p_project, 'F');

    insert into public.aa_review_findings
      (review_id, project_id, user_id, code, area, severity, title, rationale, recommendation,
       origin, excerpt, answer_id, component_ids, anchor)
    values
      (p_review, p_project, p_user, v_code,
       coalesce(f->>'area', 'reliability'), coalesce(f->>'severity', 'medium'), regexp_replace(f->>'title', '^\s+|\s+$', '', 'g'),
       coalesce(f->>'rationale', ''), coalesce(f->>'recommendation', ''),
       'external_ai', f->>'excerpt', v_answer, v_components,
       case when cardinality(v_components) > 0 then 'component' else 'project' end)
    returning id into v_id;

    v_out := v_out || jsonb_build_object('id', v_id, 'code', v_code);
  end loop;

  return v_out;
end $$;

-- 4. 접근 경계 (D-19): API(service_role) 전용. 덤프·기본 권한에 기대지 않고 직접 적는다.
alter table public.aa_review_findings enable row level security;
revoke all on public.aa_review_findings from anon, authenticated;
revoke all on function public.aa_create_findings(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant all on public.aa_review_findings to service_role;
grant execute on function public.aa_create_findings(uuid, uuid, uuid, jsonb) to service_role;
