-- 커리어 문서: 이력서·경력기술서·성과평가 자료. 이력에서 만든 초안을 본인이 고쳐 저장한 것이다.
-- 새 테이블만 더하므로 지금 배포된 앱과도 함께 동작한다. 입력 규칙은 backend/lib/careerDocs.js

create table public.career_documents (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  kind       text not null check (kind in ('resume', 'experience', 'review')),
  title      text not null check (char_length(title) between 1 and 200),
  content    text not null check (char_length(content) <= 30000),   -- Markdown
  settings   jsonb not null default '{}'::jsonb check (jsonb_typeof(settings) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index career_documents_user_idx on public.career_documents (user_id, updated_at desc);
comment on table public.career_documents is '사용자가 저장한 커리어 문서. 연락처는 파일을 받을 때만 넣고 저장하지 않는다';
comment on column public.career_documents.settings is '초안을 만들 때 고른 것: project_ids, open(공개용 이름), from, to, job_id';

-- API(service_role) 전용
alter table public.career_documents enable row level security;
revoke all on public.career_documents from anon, authenticated;
