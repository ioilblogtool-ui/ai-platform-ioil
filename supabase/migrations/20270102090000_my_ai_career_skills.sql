-- 커리어: 아키텍트 역량 매트릭스, 목표와 학습 기록·역량의 연결.
-- 새 테이블과 비어 있어도 되는 칸을 더할 뿐이라, 지금 배포된 앱과도 함께 동작한다.
-- 영역 목록은 backend/lib/careerSkills.js가 검사한다 (영역을 바꿀 때 DB를 고치지 않게)

create table public.career_skills (
  user_id    uuid not null references auth.users(id) on delete cascade,
  area       text not null check (char_length(area) between 1 and 40),
  level      smallint check (level between 1 and 5),    -- 비어 있으면 아직 정하지 않음
  target     smallint check (target between 1 and 5),
  note       text not null default '' check (char_length(note) <= 1000),
  updated_at timestamptz not null default now(),
  primary key (user_id, area)
);
comment on table public.career_skills is '사용자가 확정한 역량 수준. AI 추천은 저장하지 않는다';

alter table public.career_goals
  add column area        text not null default '' check (char_length(area) <= 40),
  add column subject     text not null default '' check (char_length(subject) <= 100),
  add column study_hours integer check (study_hours between 1 and 5000);
comment on column public.career_goals.subject is '학습 기록(user_module_records, learning)의 과목 이름';
comment on column public.career_goals.study_hours is '목표 공부 시간';

-- API(service_role) 전용
alter table public.career_skills enable row level security;
revoke all on public.career_skills from anon, authenticated;
