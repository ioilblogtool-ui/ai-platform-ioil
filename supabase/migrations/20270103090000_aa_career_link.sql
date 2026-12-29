-- AA 프로젝트를 커리어 프로젝트에 잇는다. 경력 정보(회사·기간·역할·성과)는 커리어에만 두고 AA에는 연결만 저장한다.
-- 칸을 더하기만 하므로 이전 코드도 그대로 동작한다. 권한은 두 테이블의 것(API 전용)을 그대로 쓴다.

-- 남의 커리어 프로젝트에 이을 수 없게 (id, user_id)로 참조한다
alter table public.career_projects add constraint career_projects_id_user_key unique (id, user_id);

alter table public.aa_projects add column career_project_id uuid;
-- 커리어 프로젝트를 지워도 설계는 남고 연결만 풀린다
alter table public.aa_projects
  add constraint aa_projects_career_fk foreign key (career_project_id, user_id)
  references public.career_projects (id, user_id) on delete set null (career_project_id);
create index aa_projects_career_idx on public.aa_projects (career_project_id, user_id) where career_project_id is not null;
