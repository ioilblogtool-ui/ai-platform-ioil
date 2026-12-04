-- Baseline: 운영 Supabase(public 스키마)를 2026-12-04에 덤프한 것 (supabase db dump --linked).
-- 이전 SQL 파일(supabase/legacy/)을 순서대로 적용한 결과와 비교해 차이는 1건뿐이었다:
--   deployments_platform_check에 'render'가 운영에만 있음 → 운영 기준으로 이 파일에 포함.
-- 운영에는 이 마이그레이션을 "이미 적용됨"으로만 표시했다 (supabase migration repair). 운영에서 다시 실행하지 않는다.
-- 이후 스키마 변경은 SQL Editor가 아니라 새 마이그레이션 파일로만 한다 (supabase migration new <이름>).




SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;


COMMENT ON SCHEMA "public" IS 'standard public schema';



CREATE EXTENSION IF NOT EXISTS "pg_stat_statements" WITH SCHEMA "extensions";






CREATE EXTENSION IF NOT EXISTS "pgcrypto" WITH SCHEMA "extensions";






CREATE EXTENSION IF NOT EXISTS "supabase_vault" WITH SCHEMA "vault";






CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA "extensions";






CREATE OR REPLACE FUNCTION "public"."aa_create_manual_review"("p_project" "uuid", "p_user" "uuid", "p_draft_revision" integer, "p_bundle_id" "text", "p_bundle_scope" "jsonb", "p_bundle_md" "text", "p_tool" "text", "p_answer_md" "text", "p_client_request_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$
declare v_review uuid; v_answer uuid;
begin
  if p_client_request_id is not null then
    select r.id into v_review from public.aa_reviews r
     where r.project_id = p_project and r.user_id = p_user and r.client_request_id = p_client_request_id;
    if found then
      select a.id into v_answer from public.aa_review_answers a
       where a.project_id = p_project and a.review_id = v_review order by a.created_at, a.id limit 1;
      return jsonb_build_object('review_id', v_review, 'answer_id', v_answer, 'existing', true);
    end if;
  end if;

  insert into public.aa_reviews (project_id, user_id, version_id, draft_revision, mode, status,
                                 bundle_id, bundle_scope, bundle_md, finished_at, client_request_id)
  values (p_project, p_user, null, p_draft_revision, 'manual', 'done',
          p_bundle_id, p_bundle_scope, p_bundle_md, now(), p_client_request_id)
  returning id into v_review;

  insert into public.aa_review_answers (review_id, project_id, user_id, tool, answer_md)
  values (v_review, p_project, p_user, p_tool, p_answer_md)
  returning id into v_answer;

  return jsonb_build_object('review_id', v_review, 'answer_id', v_answer, 'existing', false);
exception when unique_violation then
  -- 같은 요청이 동시에 두 번 들어온 경우: 먼저 커밋된 것을 돌려준다 (이 블록의 insert는 모두 취소됨)
  select r.id into v_review from public.aa_reviews r
   where r.project_id = p_project and r.user_id = p_user and r.client_request_id = p_client_request_id;
  if not found then raise; end if;
  select a.id into v_answer from public.aa_review_answers a
   where a.project_id = p_project and a.review_id = v_review order by a.created_at, a.id limit 1;
  return jsonb_build_object('review_id', v_review, 'answer_id', v_answer, 'existing', true);
end $$;


ALTER FUNCTION "public"."aa_create_manual_review"("p_project" "uuid", "p_user" "uuid", "p_draft_revision" integer, "p_bundle_id" "text", "p_bundle_scope" "jsonb", "p_bundle_md" "text", "p_tool" "text", "p_answer_md" "text", "p_client_request_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."aa_create_manual_review_at"("p_project" "uuid", "p_user" "uuid", "p_draft_revision" integer, "p_version" "uuid", "p_bundle_id" "text", "p_bundle_scope" "jsonb", "p_bundle_md" "text", "p_tool" "text", "p_answer_md" "text", "p_client_request_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$
declare v_review uuid; v_answer uuid; v_ver uuid; v_rev int;
begin
  if (p_draft_revision is null) = (p_version is null) then
    raise exception 'exactly one of p_draft_revision, p_version is required' using errcode = '22023';
  end if;

  if p_client_request_id is not null then
    select r.id, r.version_id, r.draft_revision into v_review, v_ver, v_rev from public.aa_reviews r
     where r.project_id = p_project and r.user_id = p_user and r.client_request_id = p_client_request_id;
    if found then
      select a.id into v_answer from public.aa_review_answers a
       where a.project_id = p_project and a.review_id = v_review order by a.created_at, a.id limit 1;
      return jsonb_build_object('status', 'ok', 'review_id', v_review, 'answer_id', v_answer, 'existing', true,
                                'version_id', v_ver, 'draft_revision', v_rev);
    end if;
  end if;

  if p_version is not null and not exists (
    select 1 from public.aa_architecture_versions where project_id = p_project and user_id = p_user and id = p_version
  ) then
    return jsonb_build_object('status', 'version_not_found');
  end if;

  insert into public.aa_reviews (project_id, user_id, version_id, draft_revision, mode, status,
                                 bundle_id, bundle_scope, bundle_md, finished_at, client_request_id)
  values (p_project, p_user, p_version, p_draft_revision, 'manual', 'done',
          p_bundle_id, p_bundle_scope, p_bundle_md, now(), p_client_request_id)
  returning id into v_review;

  insert into public.aa_review_answers (review_id, project_id, user_id, tool, answer_md)
  values (v_review, p_project, p_user, p_tool, p_answer_md)
  returning id into v_answer;

  return jsonb_build_object('status', 'ok', 'review_id', v_review, 'answer_id', v_answer, 'existing', false,
                            'version_id', p_version, 'draft_revision', p_draft_revision);
exception when unique_violation then
  select r.id, r.version_id, r.draft_revision into v_review, v_ver, v_rev from public.aa_reviews r
   where r.project_id = p_project and r.user_id = p_user and r.client_request_id = p_client_request_id;
  if not found then raise; end if;
  select a.id into v_answer from public.aa_review_answers a
   where a.project_id = p_project and a.review_id = v_review order by a.created_at, a.id limit 1;
  return jsonb_build_object('status', 'ok', 'review_id', v_review, 'answer_id', v_answer, 'existing', true,
                            'version_id', v_ver, 'draft_revision', v_rev);
end $$;


ALTER FUNCTION "public"."aa_create_manual_review_at"("p_project" "uuid", "p_user" "uuid", "p_draft_revision" integer, "p_version" "uuid", "p_bundle_id" "text", "p_bundle_scope" "jsonb", "p_bundle_md" "text", "p_tool" "text", "p_answer_md" "text", "p_client_request_id" "uuid") OWNER TO "postgres";

SET default_tablespace = '';

SET default_table_access_method = "heap";


CREATE TABLE IF NOT EXISTS "public"."aa_projects" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "name" "text" NOT NULL,
    "description" "text",
    "status" "text" DEFAULT 'active'::"text" NOT NULL,
    "readme_md" "text" DEFAULT ''::"text" NOT NULL,
    "ai_settings" "jsonb" DEFAULT '{"apiReview": false, "maxInputTokens": 60000, "monthlyRunLimit": 0}'::"jsonb" NOT NULL,
    "seq_counters" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "aa_projects_name_check" CHECK ((("char_length"("name") >= 1) AND ("char_length"("name") <= 120))),
    CONSTRAINT "aa_projects_readme_md_check" CHECK (("octet_length"("readme_md") <= 65536)),
    CONSTRAINT "aa_projects_status_check" CHECK (("status" = ANY (ARRAY['active'::"text", 'archived'::"text"])))
);


ALTER TABLE "public"."aa_projects" OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."aa_create_project"("p_user" "uuid", "p_name" "text", "p_description" "text", "p_readme_md" "text", "p_model" "jsonb") RETURNS "public"."aa_projects"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$
declare v public.aa_projects;
begin
  insert into public.aa_projects (user_id, name, description, readme_md)
  values (p_user, p_name, p_description, coalesce(p_readme_md, ''))
  returning * into v;

  insert into public.aa_architecture_drafts (project_id, user_id, model, revision)
  values (v.id, p_user, p_model, 1);

  return v;
end $$;


ALTER FUNCTION "public"."aa_create_project"("p_user" "uuid", "p_name" "text", "p_description" "text", "p_readme_md" "text", "p_model" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."aa_next_code"("p_project" "uuid", "p_prefix" "text") RETURNS "text"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$
declare n int;
begin
  update public.aa_projects
     set seq_counters = jsonb_set(seq_counters, array[p_prefix],
                          to_jsonb(coalesce((seq_counters->>p_prefix)::int, 0) + 1))
   where id = p_project
  returning (seq_counters->>p_prefix)::int into n;
  if n is null then raise exception 'project not found'; end if;
  return p_prefix || '-' || lpad(n::text, 3, '0');
end $$;


ALTER FUNCTION "public"."aa_next_code"("p_project" "uuid", "p_prefix" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."aa_publish_version"("p_project" "uuid", "p_user" "uuid", "p_base_revision" integer, "p_expected_latest" "uuid", "p_label" "text", "p_note" "text", "p_model_hash" "text", "p_requirements_snapshot" "jsonb", "p_diff_summary" "jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$
declare
  v_draft public.aa_architecture_drafts;
  v_latest_id uuid; v_latest_no int; v_latest_label text; v_latest_hash text; v_latest_snap jsonb;
  v_id uuid; v_no int; v_created timestamptz;
begin
  select * into v_draft from public.aa_architecture_drafts
   where project_id = p_project and user_id = p_user
   for update;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;
  if v_draft.revision <> p_base_revision then
    return jsonb_build_object('status', 'conflict', 'revision', v_draft.revision);
  end if;

  select v.id, v.version_no, v.label, v.model_hash, v.requirements_snapshot
    into v_latest_id, v_latest_no, v_latest_label, v_latest_hash, v_latest_snap
    from public.aa_architecture_versions v
   where v.project_id = p_project
   order by v.version_no desc
   limit 1;
  if v_latest_id is distinct from p_expected_latest then
    return jsonb_build_object('status', 'version_changed', 'latest_id', v_latest_id, 'latest_label', v_latest_label);
  end if;
  if v_latest_id is not null and v_latest_hash = p_model_hash
     and v_latest_snap = coalesce(p_requirements_snapshot, '{}'::jsonb) then
    return jsonb_build_object('status', 'no_changes', 'latest_id', v_latest_id, 'latest_label', v_latest_label);
  end if;
  if exists (select 1 from public.aa_architecture_versions where project_id = p_project and label = p_label) then
    return jsonb_build_object('status', 'label_taken');
  end if;

  v_no := coalesce(v_latest_no, 0) + 1;
  insert into public.aa_architecture_versions
    (project_id, user_id, version_no, label, note, model, requirements_snapshot, readme_md,
     model_hash, diff_summary, source_revision)
  select p_project, p_user, v_no, p_label, p_note, v_draft.model, coalesce(p_requirements_snapshot, '{}'::jsonb),
         p.readme_md, p_model_hash, p_diff_summary, v_draft.revision
    from public.aa_projects p
   where p.id = p_project and p.user_id = p_user
  returning id, created_at into v_id, v_created;

  update public.aa_architecture_drafts set base_version_id = v_id
   where project_id = p_project and user_id = p_user;

  return jsonb_build_object('status', 'ok', 'id', v_id, 'version_no', v_no, 'label', p_label,
                            'created_at', v_created, 'revision', v_draft.revision);
exception when unique_violation then
  -- 같은 라벨이 경합으로 먼저 들어온 경우 (version_no는 Draft 잠금 아래에서 계산하므로 겹치지 않음)
  return jsonb_build_object('status', 'label_taken');
end $$;


ALTER FUNCTION "public"."aa_publish_version"("p_project" "uuid", "p_user" "uuid", "p_base_revision" integer, "p_expected_latest" "uuid", "p_label" "text", "p_note" "text", "p_model_hash" "text", "p_requirements_snapshot" "jsonb", "p_diff_summary" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."aa_restore_version"("p_project" "uuid", "p_user" "uuid", "p_version" "uuid", "p_base_revision" integer, "p_model" "jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$
declare v_rev int; v_at timestamptz;
begin
  select revision into v_rev from public.aa_architecture_drafts
   where project_id = p_project and user_id = p_user
   for update;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;
  if not exists (select 1 from public.aa_architecture_versions
                  where project_id = p_project and user_id = p_user and id = p_version) then
    return jsonb_build_object('status', 'version_not_found');
  end if;
  if v_rev <> p_base_revision then
    return jsonb_build_object('status', 'conflict', 'revision', v_rev);
  end if;

  update public.aa_architecture_drafts
     set model = p_model, revision = revision + 1, base_version_id = p_version
   where project_id = p_project and user_id = p_user
  returning revision, updated_at into v_rev, v_at;

  return jsonb_build_object('status', 'ok', 'revision', v_rev, 'updated_at', v_at);
end $$;


ALTER FUNCTION "public"."aa_restore_version"("p_project" "uuid", "p_user" "uuid", "p_version" "uuid", "p_base_revision" integer, "p_model" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."aa_save_draft"("p_project" "uuid", "p_user" "uuid", "p_base_revision" integer, "p_model" "jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$
declare v_rev int; v_at timestamptz;
begin
  update public.aa_architecture_drafts
     set model = p_model, revision = revision + 1
   where project_id = p_project and user_id = p_user and revision = p_base_revision
  returning revision, updated_at into v_rev, v_at;

  if found then
    return jsonb_build_object('conflict', false, 'revision', v_rev, 'updated_at', v_at);
  end if;

  select revision, updated_at into v_rev, v_at
    from public.aa_architecture_drafts
   where project_id = p_project and user_id = p_user;

  if not found then
    return jsonb_build_object('conflict', false, 'not_found', true);
  end if;

  return jsonb_build_object('conflict', true, 'revision', v_rev, 'updated_at', v_at);
end $$;


ALTER FUNCTION "public"."aa_save_draft"("p_project" "uuid", "p_user" "uuid", "p_base_revision" integer, "p_model" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."aa_touch_updated_at"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$
begin
  new.updated_at = now();
  return new;
end $$;


ALTER FUNCTION "public"."aa_touch_updated_at"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."aa_versions_immutable"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$
begin
  if tg_op = 'DELETE' and not exists (select 1 from public.aa_projects where id = old.project_id) then
    return old;
  end if;
  raise exception 'aa_architecture_versions is immutable' using errcode = 'P0001';
end $$;


ALTER FUNCTION "public"."aa_versions_immutable"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."handle_new_user"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    AS $$
begin
  insert into public.users (id, email, name)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'name', split_part(new.email, '@', 1))
  );
  return new;
end;
$$;


ALTER FUNCTION "public"."handle_new_user"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."set_updated_at"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
begin
  new.updated_at = now();
  return new;
end;
$$;


ALTER FUNCTION "public"."set_updated_at"() OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."aa_architecture_drafts" (
    "project_id" "uuid" NOT NULL,
    "user_id" "uuid" NOT NULL,
    "model" "jsonb" NOT NULL,
    "revision" integer DEFAULT 1 NOT NULL,
    "base_version_id" "uuid",
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "aa_architecture_drafts_revision_check" CHECK (("revision" >= 1))
);


ALTER TABLE "public"."aa_architecture_drafts" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."aa_architecture_versions" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "user_id" "uuid" NOT NULL,
    "version_no" integer NOT NULL,
    "label" "text" NOT NULL,
    "note" "text",
    "model" "jsonb" NOT NULL,
    "requirements_snapshot" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "readme_md" "text" DEFAULT ''::"text" NOT NULL,
    "model_hash" "text" NOT NULL,
    "diff_summary" "jsonb",
    "source_revision" integer NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "aa_architecture_versions_label_check" CHECK ((("char_length"("label") >= 1) AND ("char_length"("label") <= 40))),
    CONSTRAINT "aa_architecture_versions_note_check" CHECK ((("note" IS NULL) OR ("char_length"("note") <= 2000))),
    CONSTRAINT "aa_architecture_versions_readme_md_check" CHECK (("octet_length"("readme_md") <= 65536)),
    CONSTRAINT "aa_architecture_versions_version_no_check" CHECK (("version_no" >= 1))
);


ALTER TABLE "public"."aa_architecture_versions" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."aa_notes" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "user_id" "uuid" NOT NULL,
    "target_type" "text" NOT NULL,
    "target_ref" "text",
    "target_version_id" "uuid",
    "kind" "text" DEFAULT 'memo'::"text" NOT NULL,
    "status" "text",
    "title" "text",
    "body_md" "text" DEFAULT ''::"text" NOT NULL,
    "source" "text",
    "pinned" boolean DEFAULT false NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "aa_notes_body_md_check" CHECK (("octet_length"("body_md") <= 65536)),
    CONSTRAINT "aa_notes_check" CHECK ((("kind" = ANY (ARRAY['question'::"text", 'todo'::"text"])) = ("status" IS NOT NULL))),
    CONSTRAINT "aa_notes_kind_check" CHECK (("kind" = ANY (ARRAY['memo'::"text", 'question'::"text", 'todo'::"text", 'decision'::"text", 'ai_answer'::"text"]))),
    CONSTRAINT "aa_notes_source_check" CHECK ((("source" IS NULL) OR ("char_length"("source") <= 200))),
    CONSTRAINT "aa_notes_status_check" CHECK (("status" = ANY (ARRAY['open'::"text", 'done'::"text"]))),
    CONSTRAINT "aa_notes_target_ref_check" CHECK ((("target_ref" IS NULL) OR ("char_length"("target_ref") <= 100))),
    CONSTRAINT "aa_notes_target_type_check" CHECK (("target_type" = ANY (ARRAY['project'::"text", 'stage'::"text", 'view'::"text", 'component'::"text", 'relation'::"text", 'flow'::"text", 'requirement'::"text", 'finding'::"text", 'validation'::"text", 'version'::"text"]))),
    CONSTRAINT "aa_notes_title_check" CHECK ((("title" IS NULL) OR ("char_length"("title") <= 120)))
);


ALTER TABLE "public"."aa_notes" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."aa_requirements" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "user_id" "uuid" NOT NULL,
    "code" "text" NOT NULL,
    "kind" "text" NOT NULL,
    "category" "text",
    "title" "text" NOT NULL,
    "description" "text",
    "target" "text",
    "metric" "text",
    "measurement" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "priority" "text" DEFAULT 'should'::"text" NOT NULL,
    "status" "text" DEFAULT 'active'::"text" NOT NULL,
    "sort_order" integer DEFAULT 0 NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "aa_requirements_category_check" CHECK (("category" = ANY (ARRAY['availability'::"text", 'performance'::"text", 'scalability'::"text", 'security'::"text", 'operability'::"text", 'cost'::"text", 'other'::"text"]))),
    CONSTRAINT "aa_requirements_kind_check" CHECK (("kind" = ANY (ARRAY['fr'::"text", 'nfr'::"text"]))),
    CONSTRAINT "aa_requirements_priority_check" CHECK (("priority" = ANY (ARRAY['must'::"text", 'should'::"text", 'could'::"text"]))),
    CONSTRAINT "aa_requirements_status_check" CHECK (("status" = ANY (ARRAY['active'::"text", 'deprecated'::"text"])))
);


ALTER TABLE "public"."aa_requirements" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."aa_review_answers" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "review_id" "uuid" NOT NULL,
    "project_id" "uuid" NOT NULL,
    "user_id" "uuid" NOT NULL,
    "tool" "text" NOT NULL,
    "answer_md" "text" NOT NULL,
    "follow_up_of" "uuid",
    "follow_up_question" "text",
    "client_request_id" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "aa_review_answers_answer_md_check" CHECK (("octet_length"("answer_md") <= 262144)),
    CONSTRAINT "aa_review_answers_follow_up_question_check" CHECK ((("follow_up_question" IS NULL) OR ("char_length"("follow_up_question") <= 2000))),
    CONSTRAINT "aa_review_answers_tool_check" CHECK ((("char_length"("tool") >= 1) AND ("char_length"("tool") <= 60)))
);


ALTER TABLE "public"."aa_review_answers" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."aa_reviews" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "user_id" "uuid" NOT NULL,
    "version_id" "uuid",
    "draft_revision" integer,
    "mode" "text" DEFAULT 'manual'::"text" NOT NULL,
    "model_snapshot" "jsonb",
    "bundle_id" "text",
    "bundle_scope" "jsonb",
    "bundle_md" "text",
    "requirements_snapshot" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "model_hash" "text",
    "areas" "text"[] DEFAULT '{}'::"text"[] NOT NULL,
    "status" "text" DEFAULT 'queued'::"text" NOT NULL,
    "worker_id" "text",
    "heartbeat_at" timestamp with time zone,
    "error" "text",
    "ai_model" "text",
    "input_tokens" integer,
    "output_tokens" integer,
    "summary" "text",
    "started_at" timestamp with time zone,
    "finished_at" timestamp with time zone,
    "client_request_id" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "aa_reviews_bundle_id_check" CHECK ((("bundle_id" IS NULL) OR ("char_length"("bundle_id") <= 40))),
    CONSTRAINT "aa_reviews_bundle_md_check" CHECK ((("bundle_md" IS NULL) OR ("octet_length"("bundle_md") <= 524288))),
    CONSTRAINT "aa_reviews_check" CHECK ((("version_id" IS NOT NULL) OR ("draft_revision" IS NOT NULL))),
    CONSTRAINT "aa_reviews_check1" CHECK ((("mode" <> 'api'::"text") OR (("model_snapshot" IS NOT NULL) AND ("model_hash" IS NOT NULL)))),
    CONSTRAINT "aa_reviews_mode_check" CHECK (("mode" = ANY (ARRAY['manual'::"text", 'api'::"text"]))),
    CONSTRAINT "aa_reviews_status_check" CHECK (("status" = ANY (ARRAY['queued'::"text", 'running'::"text", 'done'::"text", 'failed'::"text"])))
);


ALTER TABLE "public"."aa_reviews" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."activity_logs" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "content_item_id" "uuid",
    "user_id" "uuid" NOT NULL,
    "event_type" "text" NOT NULL,
    "description" "text",
    "metadata" "jsonb" DEFAULT '{}'::"jsonb",
    "created_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "activity_logs_event_type_check" CHECK (("event_type" = ANY (ARRAY['content_created'::"text", 'status_changed'::"text", 'idea_generated'::"text", 'idea_selected'::"text", 'document_generated'::"text", 'document_approved'::"text", 'git_saved'::"text", 'deployment_saved'::"text", 'deployment_success'::"text", 'job_failed'::"text", 'job_retried'::"text"])))
);


ALTER TABLE "public"."activity_logs" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."ai_reports" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "module_key" "text" NOT NULL,
    "report_type" "text" NOT NULL,
    "title" "text" NOT NULL,
    "content" "text" NOT NULL,
    "metadata" "jsonb" DEFAULT '{}'::"jsonb",
    "generated_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "ai_reports_report_type_check" CHECK (("report_type" = ANY (ARRAY['daily'::"text", 'weekly'::"text", 'monthly'::"text"])))
);


ALTER TABLE "public"."ai_reports" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."budget_fixed_items" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "record_type" "text" DEFAULT 'expense'::"text" NOT NULL,
    "category" "text" NOT NULL,
    "subcategory" "text",
    "person" "text",
    "amount" numeric DEFAULT 0 NOT NULL,
    "memo" "text" NOT NULL,
    "sort_order" integer DEFAULT 0,
    "is_active" boolean DEFAULT true,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "budget_fixed_items_record_type_check" CHECK (("record_type" = ANY (ARRAY['income'::"text", 'expense'::"text"])))
);


ALTER TABLE "public"."budget_fixed_items" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."budget_records" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "record_type" "text" NOT NULL,
    "category" "text",
    "amount" numeric NOT NULL,
    "memo" "text",
    "recorded_at" "date" DEFAULT CURRENT_DATE NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "fixed_item_id" "uuid",
    CONSTRAINT "budget_records_record_type_check" CHECK (("record_type" = ANY (ARRAY['income'::"text", 'expense'::"text"])))
);


ALTER TABLE "public"."budget_records" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."content_ideas" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "content_item_id" "uuid" NOT NULL,
    "model" "text" NOT NULL,
    "result_summary" "text",
    "suggested_titles" "jsonb",
    "suggested_outline" "jsonb",
    "seo_keywords" "jsonb",
    "strengths" "text",
    "weaknesses" "text",
    "score" integer,
    "is_selected" boolean DEFAULT false,
    "generation_job_id" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "content_ideas_model_check" CHECK (("model" = ANY (ARRAY['claude'::"text", 'gpt'::"text", 'gemini'::"text", 'codex'::"text"])))
);


ALTER TABLE "public"."content_ideas" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."content_items" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "title" "text" NOT NULL,
    "content_type" "text" NOT NULL,
    "category" "text" NOT NULL,
    "seo_keyword" "text",
    "priority" integer DEFAULT 1,
    "status" "text" DEFAULT 'idea'::"text" NOT NULL,
    "raw_idea" "text",
    "target_repo" "text",
    "target_path" "text",
    "notes" "text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "content_items_content_type_check" CHECK (("content_type" = ANY (ARRAY['calculator'::"text", 'report'::"text"]))),
    CONSTRAINT "content_items_priority_check" CHECK (("priority" = ANY (ARRAY[0, 1, 2]))),
    CONSTRAINT "content_items_status_check" CHECK (("status" = ANY (ARRAY['idea'::"text", 'planned'::"text", 'designed'::"text", 'ready_dev'::"text", 'in_dev'::"text", 'deployed'::"text", 'archived'::"text"])))
);


ALTER TABLE "public"."content_items" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."conversations" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "user_id" "uuid" NOT NULL,
    "title" "text" DEFAULT '새 대화'::"text",
    "agent_type" "text" DEFAULT 'general'::"text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "conversations_agent_type_check" CHECK (("agent_type" = ANY (ARRAY['general'::"text", 'planning'::"text", 'design'::"text", 'development'::"text", 'ops'::"text"])))
);


ALTER TABLE "public"."conversations" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."deployments" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "content_item_id" "uuid" NOT NULL,
    "user_id" "uuid" NOT NULL,
    "platform" "text" NOT NULL,
    "environment" "text" DEFAULT 'prod'::"text" NOT NULL,
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "deploy_url" "text",
    "deployed_at" timestamp with time zone,
    "notes" "text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "deployments_environment_check" CHECK (("environment" = ANY (ARRAY['prod'::"text", 'staging'::"text", 'dev'::"text"]))),
    CONSTRAINT "deployments_platform_check" CHECK (("platform" = ANY (ARRAY['cloudflare'::"text", 'vercel'::"text", 'railway'::"text", 'render'::"text", 'other'::"text"]))),
    CONSTRAINT "deployments_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'success'::"text", 'failed'::"text"])))
);


ALTER TABLE "public"."deployments" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."doc_templates" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "name" "text" NOT NULL,
    "doc_type" "text" NOT NULL,
    "content_type" "text",
    "content" "text" NOT NULL,
    "is_default" boolean DEFAULT false,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "doc_templates_content_type_check" CHECK (("content_type" = ANY (ARRAY['calculator'::"text", 'report'::"text"]))),
    CONSTRAINT "doc_templates_doc_type_check" CHECK (("doc_type" = ANY (ARRAY['plan'::"text", 'design'::"text", 'dev_request'::"text"])))
);


ALTER TABLE "public"."doc_templates" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."documents" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "content_item_id" "uuid" NOT NULL,
    "user_id" "uuid" NOT NULL,
    "doc_type" "text" NOT NULL,
    "version" "text" DEFAULT 'v1'::"text" NOT NULL,
    "file_path" "text",
    "content" "text",
    "status" "text" DEFAULT 'draft'::"text" NOT NULL,
    "generated_by" "text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "documents_doc_type_check" CHECK (("doc_type" = ANY (ARRAY['plan'::"text", 'design'::"text", 'dev_request'::"text"]))),
    CONSTRAINT "documents_status_check" CHECK (("status" = ANY (ARRAY['draft'::"text", 'reviewed'::"text", 'approved'::"text"])))
);


ALTER TABLE "public"."documents" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."generation_jobs" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "content_item_id" "uuid",
    "user_id" "uuid" NOT NULL,
    "job_type" "text" NOT NULL,
    "model" "text" NOT NULL,
    "status" "text" DEFAULT 'queued'::"text" NOT NULL,
    "prompt" "text",
    "result" "text",
    "error_message" "text",
    "tokens_used" integer DEFAULT 0,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "generation_jobs_job_type_check" CHECK (("job_type" = ANY (ARRAY['idea_expand'::"text", 'plan_gen'::"text", 'design_gen'::"text", 'dev_request_gen'::"text"]))),
    CONSTRAINT "generation_jobs_model_check" CHECK (("model" = ANY (ARRAY['claude'::"text", 'gpt'::"text", 'gemini'::"text", 'codex'::"text"]))),
    CONSTRAINT "generation_jobs_status_check" CHECK (("status" = ANY (ARRAY['queued'::"text", 'running'::"text", 'done'::"text", 'failed'::"text", 'skipped'::"text"])))
);


ALTER TABLE "public"."generation_jobs" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."git_changes" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "content_item_id" "uuid" NOT NULL,
    "branch_name" "text",
    "commit_sha" "text",
    "pr_url" "text",
    "merge_status" "text" DEFAULT 'open'::"text",
    "notes" "text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "git_changes_merge_status_check" CHECK (("merge_status" = ANY (ARRAY['open'::"text", 'merged'::"text", 'closed'::"text"])))
);


ALTER TABLE "public"."git_changes" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."messages" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "conversation_id" "uuid" NOT NULL,
    "role" "text" NOT NULL,
    "content" "text" NOT NULL,
    "tokens_used" integer DEFAULT 0,
    "created_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "messages_role_check" CHECK (("role" = ANY (ARRAY['user'::"text", 'assistant'::"text"])))
);


ALTER TABLE "public"."messages" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."my_ai_scheduler_logs" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "job_name" "text" NOT NULL,
    "status" "text" NOT NULL,
    "detail" "jsonb" DEFAULT '{}'::"jsonb",
    "ran_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "my_ai_scheduler_logs_status_check" CHECK (("status" = ANY (ARRAY['success'::"text", 'failed'::"text"])))
);


ALTER TABLE "public"."my_ai_scheduler_logs" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."parenting_records" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "child_name" "text",
    "birth_date" "date",
    "record_type" "text" NOT NULL,
    "data" "jsonb" DEFAULT '{}'::"jsonb",
    "recorded_at" "date" DEFAULT CURRENT_DATE NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "parenting_records_record_type_check" CHECK (("record_type" = ANY (ARRAY['growth'::"text", 'milestone'::"text", 'health'::"text", 'daily'::"text"])))
);


ALTER TABLE "public"."parenting_records" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."projects" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "name" "text" NOT NULL,
    "description" "text",
    "stage" "text" DEFAULT 'planning'::"text",
    "system_prompt" "text" DEFAULT '당신은 1인 기업 운영을 돕는 AI 어시스턴트입니다. 사용자의 비즈니스를 효율적으로 지원하세요.'::"text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "projects_stage_check" CHECK (("stage" = ANY (ARRAY['planning'::"text", 'design'::"text", 'development'::"text", 'testing'::"text", 'deployed'::"text"])))
);


ALTER TABLE "public"."projects" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."prompt_library" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "title" "text" NOT NULL,
    "target_model" "text" NOT NULL,
    "usage_type" "text" NOT NULL,
    "category" "text",
    "content" "text" NOT NULL,
    "last_used_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "prompt_library_target_model_check" CHECK (("target_model" = ANY (ARRAY['claude'::"text", 'gpt'::"text", 'gemini'::"text", 'codex'::"text"]))),
    CONSTRAINT "prompt_library_usage_type_check" CHECK (("usage_type" = ANY (ARRAY['idea'::"text", 'plan'::"text", 'design'::"text", 'dev_request'::"text"])))
);


ALTER TABLE "public"."prompt_library" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."realestate_watchlist" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "name" "text" NOT NULL,
    "address" "text",
    "area_sqm" numeric,
    "interest" "text",
    "price" numeric,
    "note" "text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "realestate_watchlist_interest_check" CHECK (("interest" = ANY (ARRAY['buy'::"text", 'rent'::"text"])))
);


ALTER TABLE "public"."realestate_watchlist" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."tasks" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "title" "text" NOT NULL,
    "description" "text",
    "status" "text" DEFAULT 'todo'::"text",
    "assigned_agent" "text" DEFAULT 'general'::"text",
    "priority" integer DEFAULT 0,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "tasks_status_check" CHECK (("status" = ANY (ARRAY['todo'::"text", 'in_progress'::"text", 'done'::"text"])))
);


ALTER TABLE "public"."tasks" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."user_asset_goals" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "goal_type" "text" NOT NULL,
    "name" "text" NOT NULL,
    "target_amount" numeric NOT NULL,
    "target_year" integer NOT NULL,
    "is_achieved" boolean DEFAULT false NOT NULL,
    "achieved_at" "date",
    "sort_order" integer DEFAULT 0 NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "description" "text",
    CONSTRAINT "user_asset_goals_goal_type_check" CHECK (("goal_type" = ANY (ARRAY['annual'::"text", 'longterm'::"text"])))
);


ALTER TABLE "public"."user_asset_goals" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."user_asset_milestones" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "milestone_key" "text" NOT NULL,
    "label" "text" NOT NULL,
    "net_worth" numeric NOT NULL,
    "achieved_at" "date" NOT NULL,
    "goal_id" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."user_asset_milestones" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."user_asset_snapshots" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "snapshot_date" "date" NOT NULL,
    "stock" numeric DEFAULT 0 NOT NULL,
    "real_estate" numeric DEFAULT 0 NOT NULL,
    "cash" numeric DEFAULT 0 NOT NULL,
    "pension" numeric DEFAULT 0 NOT NULL,
    "gold" numeric DEFAULT 0 NOT NULL,
    "crypto" numeric DEFAULT 0 NOT NULL,
    "other" numeric DEFAULT 0 NOT NULL,
    "loan_mortgage" numeric DEFAULT 0 NOT NULL,
    "loan_credit" numeric DEFAULT 0 NOT NULL,
    "loan_minus" numeric DEFAULT 0 NOT NULL,
    "note" "text",
    "detail" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "total_assets" numeric GENERATED ALWAYS AS ((((((("stock" + "real_estate") + "cash") + "pension") + "gold") + "crypto") + "other")) STORED,
    "total_debt" numeric GENERATED ALWAYS AS ((("loan_mortgage" + "loan_credit") + "loan_minus")) STORED,
    "net_worth" numeric GENERATED ALWAYS AS (((((((((("stock" + "real_estate") + "cash") + "pension") + "gold") + "crypto") + "other") - "loan_mortgage") - "loan_credit") - "loan_minus")) STORED
);


ALTER TABLE "public"."user_asset_snapshots" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."user_assets" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "asset_type" "text" NOT NULL,
    "name" "text" NOT NULL,
    "amount" numeric DEFAULT 0 NOT NULL,
    "metadata" "jsonb" DEFAULT '{}'::"jsonb",
    "recorded_at" "date" DEFAULT CURRENT_DATE NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "user_assets_asset_type_check" CHECK (("asset_type" = ANY (ARRAY['real_estate'::"text", 'stock'::"text", 'cash'::"text", 'pension'::"text", 'gold'::"text", 'crypto'::"text", 'loan_mortgage'::"text", 'loan_credit'::"text", 'loan_minus'::"text", 'debt'::"text", 'other'::"text"])))
);


ALTER TABLE "public"."user_assets" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."user_keywords" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "keyword" "text" NOT NULL,
    "category" "text",
    "priority" integer DEFAULT 1,
    "created_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."user_keywords" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."user_module_records" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "module_key" "text" NOT NULL,
    "record_type" "text",
    "data" "jsonb" DEFAULT '{}'::"jsonb",
    "recorded_at" "date" DEFAULT CURRENT_DATE NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."user_module_records" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."user_modules" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "module_key" "text" NOT NULL,
    "is_active" boolean DEFAULT true,
    "config" "jsonb" DEFAULT '{}'::"jsonb",
    "schedule" "jsonb" DEFAULT '{}'::"jsonb",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."user_modules" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."users" (
    "id" "uuid" NOT NULL,
    "email" "text" NOT NULL,
    "name" "text",
    "plan" "text" DEFAULT 'free'::"text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "users_plan_check" CHECK (("plan" = ANY (ARRAY['free'::"text", 'pro'::"text"])))
);


ALTER TABLE "public"."users" OWNER TO "postgres";


ALTER TABLE ONLY "public"."aa_architecture_drafts"
    ADD CONSTRAINT "aa_architecture_drafts_pkey" PRIMARY KEY ("project_id");



ALTER TABLE ONLY "public"."aa_architecture_versions"
    ADD CONSTRAINT "aa_architecture_versions_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."aa_architecture_versions"
    ADD CONSTRAINT "aa_architecture_versions_project_id_id_key" UNIQUE ("project_id", "id");



ALTER TABLE ONLY "public"."aa_architecture_versions"
    ADD CONSTRAINT "aa_architecture_versions_project_id_label_key" UNIQUE ("project_id", "label");



ALTER TABLE ONLY "public"."aa_architecture_versions"
    ADD CONSTRAINT "aa_architecture_versions_project_id_version_no_key" UNIQUE ("project_id", "version_no");



ALTER TABLE ONLY "public"."aa_notes"
    ADD CONSTRAINT "aa_notes_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."aa_projects"
    ADD CONSTRAINT "aa_projects_id_user_id_key" UNIQUE ("id", "user_id");



ALTER TABLE ONLY "public"."aa_projects"
    ADD CONSTRAINT "aa_projects_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."aa_requirements"
    ADD CONSTRAINT "aa_requirements_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."aa_requirements"
    ADD CONSTRAINT "aa_requirements_project_id_code_key" UNIQUE ("project_id", "code");



ALTER TABLE ONLY "public"."aa_requirements"
    ADD CONSTRAINT "aa_requirements_project_id_id_key" UNIQUE ("project_id", "id");



ALTER TABLE ONLY "public"."aa_review_answers"
    ADD CONSTRAINT "aa_review_answers_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."aa_review_answers"
    ADD CONSTRAINT "aa_review_answers_project_id_client_request_id_key" UNIQUE ("project_id", "client_request_id");



ALTER TABLE ONLY "public"."aa_review_answers"
    ADD CONSTRAINT "aa_review_answers_project_id_id_key" UNIQUE ("project_id", "id");



ALTER TABLE ONLY "public"."aa_reviews"
    ADD CONSTRAINT "aa_reviews_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."aa_reviews"
    ADD CONSTRAINT "aa_reviews_project_id_client_request_id_key" UNIQUE ("project_id", "client_request_id");



ALTER TABLE ONLY "public"."aa_reviews"
    ADD CONSTRAINT "aa_reviews_project_id_id_key" UNIQUE ("project_id", "id");



ALTER TABLE ONLY "public"."activity_logs"
    ADD CONSTRAINT "activity_logs_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."ai_reports"
    ADD CONSTRAINT "ai_reports_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."budget_fixed_items"
    ADD CONSTRAINT "budget_fixed_items_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."budget_records"
    ADD CONSTRAINT "budget_records_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."content_ideas"
    ADD CONSTRAINT "content_ideas_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."content_items"
    ADD CONSTRAINT "content_items_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."conversations"
    ADD CONSTRAINT "conversations_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."deployments"
    ADD CONSTRAINT "deployments_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."doc_templates"
    ADD CONSTRAINT "doc_templates_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."documents"
    ADD CONSTRAINT "documents_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."generation_jobs"
    ADD CONSTRAINT "generation_jobs_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."git_changes"
    ADD CONSTRAINT "git_changes_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."messages"
    ADD CONSTRAINT "messages_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."my_ai_scheduler_logs"
    ADD CONSTRAINT "my_ai_scheduler_logs_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."parenting_records"
    ADD CONSTRAINT "parenting_records_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."projects"
    ADD CONSTRAINT "projects_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."prompt_library"
    ADD CONSTRAINT "prompt_library_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."realestate_watchlist"
    ADD CONSTRAINT "realestate_watchlist_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."tasks"
    ADD CONSTRAINT "tasks_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."user_asset_goals"
    ADD CONSTRAINT "user_asset_goals_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."user_asset_milestones"
    ADD CONSTRAINT "user_asset_milestones_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."user_asset_milestones"
    ADD CONSTRAINT "user_asset_milestones_user_id_milestone_key_key" UNIQUE ("user_id", "milestone_key");



ALTER TABLE ONLY "public"."user_asset_snapshots"
    ADD CONSTRAINT "user_asset_snapshots_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."user_asset_snapshots"
    ADD CONSTRAINT "user_asset_snapshots_user_id_snapshot_date_key" UNIQUE ("user_id", "snapshot_date");



ALTER TABLE ONLY "public"."user_assets"
    ADD CONSTRAINT "user_assets_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."user_keywords"
    ADD CONSTRAINT "user_keywords_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."user_keywords"
    ADD CONSTRAINT "user_keywords_user_id_keyword_key" UNIQUE ("user_id", "keyword");



ALTER TABLE ONLY "public"."user_module_records"
    ADD CONSTRAINT "user_module_records_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."user_modules"
    ADD CONSTRAINT "user_modules_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."user_modules"
    ADD CONSTRAINT "user_modules_user_id_module_key_key" UNIQUE ("user_id", "module_key");



ALTER TABLE ONLY "public"."users"
    ADD CONSTRAINT "users_email_key" UNIQUE ("email");



ALTER TABLE ONLY "public"."users"
    ADD CONSTRAINT "users_pkey" PRIMARY KEY ("id");



CREATE INDEX "aa_drafts_base_version_idx" ON "public"."aa_architecture_drafts" USING "btree" ("project_id", "base_version_id") WHERE ("base_version_id" IS NOT NULL);



CREATE INDEX "aa_notes_open_idx" ON "public"."aa_notes" USING "btree" ("project_id", "kind", "status") WHERE ("status" = 'open'::"text");



CREATE INDEX "aa_notes_target_idx" ON "public"."aa_notes" USING "btree" ("project_id", "target_type", "target_ref");



CREATE INDEX "aa_projects_user_status_idx" ON "public"."aa_projects" USING "btree" ("user_id", "status", "updated_at" DESC);



CREATE INDEX "aa_requirements_project_kind_idx" ON "public"."aa_requirements" USING "btree" ("project_id", "kind", "sort_order");



CREATE INDEX "aa_review_answers_review_idx" ON "public"."aa_review_answers" USING "btree" ("review_id", "created_at");



CREATE INDEX "aa_reviews_active_status_idx" ON "public"."aa_reviews" USING "btree" ("status") WHERE ("status" = ANY (ARRAY['queued'::"text", 'running'::"text"]));



CREATE INDEX "aa_reviews_project_created_idx" ON "public"."aa_reviews" USING "btree" ("project_id", "created_at" DESC);



CREATE INDEX "aa_reviews_project_version_idx" ON "public"."aa_reviews" USING "btree" ("project_id", "version_id") WHERE ("version_id" IS NOT NULL);



CREATE INDEX "activity_logs_content_item_id_created_at_idx" ON "public"."activity_logs" USING "btree" ("content_item_id", "created_at" DESC);



CREATE INDEX "activity_logs_user_id_created_at_idx" ON "public"."activity_logs" USING "btree" ("user_id", "created_at" DESC);



CREATE INDEX "content_ideas_content_item_id_idx" ON "public"."content_ideas" USING "btree" ("content_item_id");



CREATE INDEX "content_items_user_id_content_type_idx" ON "public"."content_items" USING "btree" ("user_id", "content_type");



CREATE INDEX "content_items_user_id_status_idx" ON "public"."content_items" USING "btree" ("user_id", "status");



CREATE INDEX "content_items_user_id_updated_at_idx" ON "public"."content_items" USING "btree" ("user_id", "updated_at" DESC);



CREATE INDEX "deployments_user_id_status_idx" ON "public"."deployments" USING "btree" ("user_id", "status");



CREATE INDEX "documents_content_item_id_doc_type_idx" ON "public"."documents" USING "btree" ("content_item_id", "doc_type");



CREATE INDEX "documents_user_id_status_idx" ON "public"."documents" USING "btree" ("user_id", "status");



CREATE INDEX "generation_jobs_content_item_id_idx" ON "public"."generation_jobs" USING "btree" ("content_item_id");



CREATE INDEX "generation_jobs_user_id_status_idx" ON "public"."generation_jobs" USING "btree" ("user_id", "status");



CREATE INDEX "idx_asset_goals_user" ON "public"."user_asset_goals" USING "btree" ("user_id", "goal_type", "target_year");



CREATE INDEX "idx_asset_milestones_user" ON "public"."user_asset_milestones" USING "btree" ("user_id", "achieved_at" DESC);



CREATE INDEX "idx_asset_snapshots_user_date" ON "public"."user_asset_snapshots" USING "btree" ("user_id", "snapshot_date" DESC);



CREATE INDEX "idx_user_module_records_user" ON "public"."user_module_records" USING "btree" ("user_id", "module_key");



CREATE OR REPLACE TRIGGER "aa_drafts_touch" BEFORE UPDATE ON "public"."aa_architecture_drafts" FOR EACH ROW EXECUTE FUNCTION "public"."aa_touch_updated_at"();



CREATE OR REPLACE TRIGGER "aa_notes_touch" BEFORE UPDATE ON "public"."aa_notes" FOR EACH ROW EXECUTE FUNCTION "public"."aa_touch_updated_at"();



CREATE OR REPLACE TRIGGER "aa_projects_touch" BEFORE UPDATE ON "public"."aa_projects" FOR EACH ROW EXECUTE FUNCTION "public"."aa_touch_updated_at"();



CREATE OR REPLACE TRIGGER "aa_requirements_touch" BEFORE UPDATE ON "public"."aa_requirements" FOR EACH ROW EXECUTE FUNCTION "public"."aa_touch_updated_at"();



CREATE OR REPLACE TRIGGER "aa_versions_no_delete" BEFORE DELETE ON "public"."aa_architecture_versions" FOR EACH ROW EXECUTE FUNCTION "public"."aa_versions_immutable"();



CREATE OR REPLACE TRIGGER "aa_versions_no_update" BEFORE UPDATE ON "public"."aa_architecture_versions" FOR EACH ROW EXECUTE FUNCTION "public"."aa_versions_immutable"();



CREATE OR REPLACE TRIGGER "budget_fixed_items_updated_at" BEFORE UPDATE ON "public"."budget_fixed_items" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "content_items_updated_at" BEFORE UPDATE ON "public"."content_items" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "deployments_updated_at" BEFORE UPDATE ON "public"."deployments" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "doc_templates_updated_at" BEFORE UPDATE ON "public"."doc_templates" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "documents_updated_at" BEFORE UPDATE ON "public"."documents" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "generation_jobs_updated_at" BEFORE UPDATE ON "public"."generation_jobs" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "git_changes_updated_at" BEFORE UPDATE ON "public"."git_changes" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "prompt_library_updated_at" BEFORE UPDATE ON "public"."prompt_library" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "realestate_watchlist_updated_at" BEFORE UPDATE ON "public"."realestate_watchlist" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "user_asset_goals_updated_at" BEFORE UPDATE ON "public"."user_asset_goals" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "user_asset_snapshots_updated_at" BEFORE UPDATE ON "public"."user_asset_snapshots" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "user_assets_updated_at" BEFORE UPDATE ON "public"."user_assets" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "user_modules_updated_at" BEFORE UPDATE ON "public"."user_modules" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



ALTER TABLE ONLY "public"."aa_architecture_drafts"
    ADD CONSTRAINT "aa_architecture_drafts_project_id_user_id_fkey" FOREIGN KEY ("project_id", "user_id") REFERENCES "public"."aa_projects"("id", "user_id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."aa_architecture_versions"
    ADD CONSTRAINT "aa_architecture_versions_project_id_user_id_fkey" FOREIGN KEY ("project_id", "user_id") REFERENCES "public"."aa_projects"("id", "user_id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."aa_architecture_drafts"
    ADD CONSTRAINT "aa_drafts_base_version_fkey" FOREIGN KEY ("project_id", "base_version_id") REFERENCES "public"."aa_architecture_versions"("project_id", "id") ON DELETE SET NULL ("base_version_id");



ALTER TABLE ONLY "public"."aa_notes"
    ADD CONSTRAINT "aa_notes_project_id_target_version_id_fkey" FOREIGN KEY ("project_id", "target_version_id") REFERENCES "public"."aa_architecture_versions"("project_id", "id") ON DELETE SET NULL ("target_version_id");



ALTER TABLE ONLY "public"."aa_notes"
    ADD CONSTRAINT "aa_notes_project_id_user_id_fkey" FOREIGN KEY ("project_id", "user_id") REFERENCES "public"."aa_projects"("id", "user_id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."aa_projects"
    ADD CONSTRAINT "aa_projects_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."aa_requirements"
    ADD CONSTRAINT "aa_requirements_project_id_user_id_fkey" FOREIGN KEY ("project_id", "user_id") REFERENCES "public"."aa_projects"("id", "user_id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."aa_review_answers"
    ADD CONSTRAINT "aa_review_answers_project_id_review_id_fkey" FOREIGN KEY ("project_id", "review_id") REFERENCES "public"."aa_reviews"("project_id", "id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."aa_review_answers"
    ADD CONSTRAINT "aa_review_answers_project_id_user_id_fkey" FOREIGN KEY ("project_id", "user_id") REFERENCES "public"."aa_projects"("id", "user_id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."aa_reviews"
    ADD CONSTRAINT "aa_reviews_project_id_user_id_fkey" FOREIGN KEY ("project_id", "user_id") REFERENCES "public"."aa_projects"("id", "user_id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."aa_reviews"
    ADD CONSTRAINT "aa_reviews_version_fkey" FOREIGN KEY ("project_id", "version_id") REFERENCES "public"."aa_architecture_versions"("project_id", "id") ON DELETE SET NULL ("version_id");



ALTER TABLE ONLY "public"."activity_logs"
    ADD CONSTRAINT "activity_logs_content_item_id_fkey" FOREIGN KEY ("content_item_id") REFERENCES "public"."content_items"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."activity_logs"
    ADD CONSTRAINT "activity_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."ai_reports"
    ADD CONSTRAINT "ai_reports_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."budget_fixed_items"
    ADD CONSTRAINT "budget_fixed_items_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."budget_records"
    ADD CONSTRAINT "budget_records_fixed_item_id_fkey" FOREIGN KEY ("fixed_item_id") REFERENCES "public"."budget_fixed_items"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."budget_records"
    ADD CONSTRAINT "budget_records_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."content_ideas"
    ADD CONSTRAINT "content_ideas_content_item_id_fkey" FOREIGN KEY ("content_item_id") REFERENCES "public"."content_items"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."content_ideas"
    ADD CONSTRAINT "content_ideas_generation_job_id_fkey" FOREIGN KEY ("generation_job_id") REFERENCES "public"."generation_jobs"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."content_items"
    ADD CONSTRAINT "content_items_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."conversations"
    ADD CONSTRAINT "conversations_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."conversations"
    ADD CONSTRAINT "conversations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."deployments"
    ADD CONSTRAINT "deployments_content_item_id_fkey" FOREIGN KEY ("content_item_id") REFERENCES "public"."content_items"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."deployments"
    ADD CONSTRAINT "deployments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."doc_templates"
    ADD CONSTRAINT "doc_templates_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."documents"
    ADD CONSTRAINT "documents_content_item_id_fkey" FOREIGN KEY ("content_item_id") REFERENCES "public"."content_items"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."documents"
    ADD CONSTRAINT "documents_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."generation_jobs"
    ADD CONSTRAINT "generation_jobs_content_item_id_fkey" FOREIGN KEY ("content_item_id") REFERENCES "public"."content_items"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."generation_jobs"
    ADD CONSTRAINT "generation_jobs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."git_changes"
    ADD CONSTRAINT "git_changes_content_item_id_fkey" FOREIGN KEY ("content_item_id") REFERENCES "public"."content_items"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."messages"
    ADD CONSTRAINT "messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."parenting_records"
    ADD CONSTRAINT "parenting_records_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projects"
    ADD CONSTRAINT "projects_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."prompt_library"
    ADD CONSTRAINT "prompt_library_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."realestate_watchlist"
    ADD CONSTRAINT "realestate_watchlist_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."tasks"
    ADD CONSTRAINT "tasks_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."user_asset_goals"
    ADD CONSTRAINT "user_asset_goals_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."user_asset_milestones"
    ADD CONSTRAINT "user_asset_milestones_goal_id_fkey" FOREIGN KEY ("goal_id") REFERENCES "public"."user_asset_goals"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."user_asset_milestones"
    ADD CONSTRAINT "user_asset_milestones_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."user_asset_snapshots"
    ADD CONSTRAINT "user_asset_snapshots_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."user_assets"
    ADD CONSTRAINT "user_assets_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."user_keywords"
    ADD CONSTRAINT "user_keywords_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."user_module_records"
    ADD CONSTRAINT "user_module_records_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."user_modules"
    ADD CONSTRAINT "user_modules_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."users"
    ADD CONSTRAINT "users_id_fkey" FOREIGN KEY ("id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE "public"."aa_architecture_drafts" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."aa_architecture_versions" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."aa_notes" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."aa_projects" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."aa_requirements" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."aa_review_answers" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."aa_reviews" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."activity_logs" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "activity_logs_own" ON "public"."activity_logs" USING (("auth"."uid"() = "user_id"));



ALTER TABLE "public"."ai_reports" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."budget_fixed_items" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."budget_records" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."content_ideas" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "content_ideas_own" ON "public"."content_ideas" USING ((EXISTS ( SELECT 1
   FROM "public"."content_items"
  WHERE (("content_items"."id" = "content_ideas"."content_item_id") AND ("content_items"."user_id" = "auth"."uid"())))));



ALTER TABLE "public"."content_items" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "content_items_own" ON "public"."content_items" USING (("auth"."uid"() = "user_id"));



ALTER TABLE "public"."conversations" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "conversations_own" ON "public"."conversations" USING (("auth"."uid"() = "user_id"));



ALTER TABLE "public"."deployments" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "deployments_own" ON "public"."deployments" USING (("auth"."uid"() = "user_id"));



ALTER TABLE "public"."doc_templates" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "doc_templates_own" ON "public"."doc_templates" USING (("auth"."uid"() = "user_id"));



ALTER TABLE "public"."documents" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "documents_own" ON "public"."documents" USING (("auth"."uid"() = "user_id"));



ALTER TABLE "public"."generation_jobs" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "generation_jobs_own" ON "public"."generation_jobs" USING (("auth"."uid"() = "user_id"));



ALTER TABLE "public"."git_changes" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "git_changes_own" ON "public"."git_changes" USING ((EXISTS ( SELECT 1
   FROM "public"."content_items"
  WHERE (("content_items"."id" = "git_changes"."content_item_id") AND ("content_items"."user_id" = "auth"."uid"())))));



ALTER TABLE "public"."messages" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "messages_own" ON "public"."messages" USING ((EXISTS ( SELECT 1
   FROM "public"."conversations"
  WHERE (("conversations"."id" = "messages"."conversation_id") AND ("conversations"."user_id" = "auth"."uid"())))));



ALTER TABLE "public"."my_ai_scheduler_logs" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."parenting_records" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."projects" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "projects_own" ON "public"."projects" USING (("auth"."uid"() = "user_id"));



ALTER TABLE "public"."prompt_library" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "prompt_library_own" ON "public"."prompt_library" USING (("auth"."uid"() = "user_id"));



ALTER TABLE "public"."realestate_watchlist" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."tasks" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "tasks_own" ON "public"."tasks" USING ((EXISTS ( SELECT 1
   FROM "public"."projects"
  WHERE (("projects"."id" = "tasks"."project_id") AND ("projects"."user_id" = "auth"."uid"())))));



ALTER TABLE "public"."user_asset_goals" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."user_asset_milestones" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."user_asset_snapshots" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."user_assets" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."user_keywords" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."user_module_records" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."user_modules" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."users" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "users_own" ON "public"."users" USING (("auth"."uid"() = "id"));





ALTER PUBLICATION "supabase_realtime" OWNER TO "postgres";


GRANT USAGE ON SCHEMA "public" TO "postgres";
GRANT USAGE ON SCHEMA "public" TO "anon";
GRANT USAGE ON SCHEMA "public" TO "authenticated";
GRANT USAGE ON SCHEMA "public" TO "service_role";






















































































































































REVOKE ALL ON FUNCTION "public"."aa_create_manual_review"("p_project" "uuid", "p_user" "uuid", "p_draft_revision" integer, "p_bundle_id" "text", "p_bundle_scope" "jsonb", "p_bundle_md" "text", "p_tool" "text", "p_answer_md" "text", "p_client_request_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."aa_create_manual_review"("p_project" "uuid", "p_user" "uuid", "p_draft_revision" integer, "p_bundle_id" "text", "p_bundle_scope" "jsonb", "p_bundle_md" "text", "p_tool" "text", "p_answer_md" "text", "p_client_request_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."aa_create_manual_review_at"("p_project" "uuid", "p_user" "uuid", "p_draft_revision" integer, "p_version" "uuid", "p_bundle_id" "text", "p_bundle_scope" "jsonb", "p_bundle_md" "text", "p_tool" "text", "p_answer_md" "text", "p_client_request_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."aa_create_manual_review_at"("p_project" "uuid", "p_user" "uuid", "p_draft_revision" integer, "p_version" "uuid", "p_bundle_id" "text", "p_bundle_scope" "jsonb", "p_bundle_md" "text", "p_tool" "text", "p_answer_md" "text", "p_client_request_id" "uuid") TO "service_role";



GRANT ALL ON TABLE "public"."aa_projects" TO "service_role";



REVOKE ALL ON FUNCTION "public"."aa_create_project"("p_user" "uuid", "p_name" "text", "p_description" "text", "p_readme_md" "text", "p_model" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."aa_create_project"("p_user" "uuid", "p_name" "text", "p_description" "text", "p_readme_md" "text", "p_model" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."aa_next_code"("p_project" "uuid", "p_prefix" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."aa_next_code"("p_project" "uuid", "p_prefix" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."aa_publish_version"("p_project" "uuid", "p_user" "uuid", "p_base_revision" integer, "p_expected_latest" "uuid", "p_label" "text", "p_note" "text", "p_model_hash" "text", "p_requirements_snapshot" "jsonb", "p_diff_summary" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."aa_publish_version"("p_project" "uuid", "p_user" "uuid", "p_base_revision" integer, "p_expected_latest" "uuid", "p_label" "text", "p_note" "text", "p_model_hash" "text", "p_requirements_snapshot" "jsonb", "p_diff_summary" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."aa_restore_version"("p_project" "uuid", "p_user" "uuid", "p_version" "uuid", "p_base_revision" integer, "p_model" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."aa_restore_version"("p_project" "uuid", "p_user" "uuid", "p_version" "uuid", "p_base_revision" integer, "p_model" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."aa_save_draft"("p_project" "uuid", "p_user" "uuid", "p_base_revision" integer, "p_model" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."aa_save_draft"("p_project" "uuid", "p_user" "uuid", "p_base_revision" integer, "p_model" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."aa_touch_updated_at"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."aa_touch_updated_at"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."aa_versions_immutable"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."aa_versions_immutable"() TO "service_role";



GRANT ALL ON FUNCTION "public"."handle_new_user"() TO "anon";
GRANT ALL ON FUNCTION "public"."handle_new_user"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."handle_new_user"() TO "service_role";



GRANT ALL ON FUNCTION "public"."set_updated_at"() TO "anon";
GRANT ALL ON FUNCTION "public"."set_updated_at"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."set_updated_at"() TO "service_role";


















GRANT ALL ON TABLE "public"."aa_architecture_drafts" TO "service_role";



GRANT ALL ON TABLE "public"."aa_architecture_versions" TO "service_role";



GRANT ALL ON TABLE "public"."aa_notes" TO "service_role";



GRANT ALL ON TABLE "public"."aa_requirements" TO "service_role";



GRANT ALL ON TABLE "public"."aa_review_answers" TO "service_role";



GRANT ALL ON TABLE "public"."aa_reviews" TO "service_role";



GRANT ALL ON TABLE "public"."activity_logs" TO "anon";
GRANT ALL ON TABLE "public"."activity_logs" TO "authenticated";
GRANT ALL ON TABLE "public"."activity_logs" TO "service_role";



GRANT ALL ON TABLE "public"."ai_reports" TO "anon";
GRANT ALL ON TABLE "public"."ai_reports" TO "authenticated";
GRANT ALL ON TABLE "public"."ai_reports" TO "service_role";



GRANT ALL ON TABLE "public"."budget_fixed_items" TO "anon";
GRANT ALL ON TABLE "public"."budget_fixed_items" TO "authenticated";
GRANT ALL ON TABLE "public"."budget_fixed_items" TO "service_role";



GRANT ALL ON TABLE "public"."budget_records" TO "anon";
GRANT ALL ON TABLE "public"."budget_records" TO "authenticated";
GRANT ALL ON TABLE "public"."budget_records" TO "service_role";



GRANT ALL ON TABLE "public"."content_ideas" TO "anon";
GRANT ALL ON TABLE "public"."content_ideas" TO "authenticated";
GRANT ALL ON TABLE "public"."content_ideas" TO "service_role";



GRANT ALL ON TABLE "public"."content_items" TO "anon";
GRANT ALL ON TABLE "public"."content_items" TO "authenticated";
GRANT ALL ON TABLE "public"."content_items" TO "service_role";



GRANT ALL ON TABLE "public"."conversations" TO "anon";
GRANT ALL ON TABLE "public"."conversations" TO "authenticated";
GRANT ALL ON TABLE "public"."conversations" TO "service_role";



GRANT ALL ON TABLE "public"."deployments" TO "anon";
GRANT ALL ON TABLE "public"."deployments" TO "authenticated";
GRANT ALL ON TABLE "public"."deployments" TO "service_role";



GRANT ALL ON TABLE "public"."doc_templates" TO "anon";
GRANT ALL ON TABLE "public"."doc_templates" TO "authenticated";
GRANT ALL ON TABLE "public"."doc_templates" TO "service_role";



GRANT ALL ON TABLE "public"."documents" TO "anon";
GRANT ALL ON TABLE "public"."documents" TO "authenticated";
GRANT ALL ON TABLE "public"."documents" TO "service_role";



GRANT ALL ON TABLE "public"."generation_jobs" TO "anon";
GRANT ALL ON TABLE "public"."generation_jobs" TO "authenticated";
GRANT ALL ON TABLE "public"."generation_jobs" TO "service_role";



GRANT ALL ON TABLE "public"."git_changes" TO "anon";
GRANT ALL ON TABLE "public"."git_changes" TO "authenticated";
GRANT ALL ON TABLE "public"."git_changes" TO "service_role";



GRANT ALL ON TABLE "public"."messages" TO "anon";
GRANT ALL ON TABLE "public"."messages" TO "authenticated";
GRANT ALL ON TABLE "public"."messages" TO "service_role";



GRANT ALL ON TABLE "public"."my_ai_scheduler_logs" TO "anon";
GRANT ALL ON TABLE "public"."my_ai_scheduler_logs" TO "authenticated";
GRANT ALL ON TABLE "public"."my_ai_scheduler_logs" TO "service_role";



GRANT ALL ON TABLE "public"."parenting_records" TO "anon";
GRANT ALL ON TABLE "public"."parenting_records" TO "authenticated";
GRANT ALL ON TABLE "public"."parenting_records" TO "service_role";



GRANT ALL ON TABLE "public"."projects" TO "anon";
GRANT ALL ON TABLE "public"."projects" TO "authenticated";
GRANT ALL ON TABLE "public"."projects" TO "service_role";



GRANT ALL ON TABLE "public"."prompt_library" TO "anon";
GRANT ALL ON TABLE "public"."prompt_library" TO "authenticated";
GRANT ALL ON TABLE "public"."prompt_library" TO "service_role";



GRANT ALL ON TABLE "public"."realestate_watchlist" TO "anon";
GRANT ALL ON TABLE "public"."realestate_watchlist" TO "authenticated";
GRANT ALL ON TABLE "public"."realestate_watchlist" TO "service_role";



GRANT ALL ON TABLE "public"."tasks" TO "anon";
GRANT ALL ON TABLE "public"."tasks" TO "authenticated";
GRANT ALL ON TABLE "public"."tasks" TO "service_role";



GRANT ALL ON TABLE "public"."user_asset_goals" TO "anon";
GRANT ALL ON TABLE "public"."user_asset_goals" TO "authenticated";
GRANT ALL ON TABLE "public"."user_asset_goals" TO "service_role";



GRANT ALL ON TABLE "public"."user_asset_milestones" TO "anon";
GRANT ALL ON TABLE "public"."user_asset_milestones" TO "authenticated";
GRANT ALL ON TABLE "public"."user_asset_milestones" TO "service_role";



GRANT ALL ON TABLE "public"."user_asset_snapshots" TO "anon";
GRANT ALL ON TABLE "public"."user_asset_snapshots" TO "authenticated";
GRANT ALL ON TABLE "public"."user_asset_snapshots" TO "service_role";



GRANT ALL ON TABLE "public"."user_assets" TO "anon";
GRANT ALL ON TABLE "public"."user_assets" TO "authenticated";
GRANT ALL ON TABLE "public"."user_assets" TO "service_role";



GRANT ALL ON TABLE "public"."user_keywords" TO "anon";
GRANT ALL ON TABLE "public"."user_keywords" TO "authenticated";
GRANT ALL ON TABLE "public"."user_keywords" TO "service_role";



GRANT ALL ON TABLE "public"."user_module_records" TO "anon";
GRANT ALL ON TABLE "public"."user_module_records" TO "authenticated";
GRANT ALL ON TABLE "public"."user_module_records" TO "service_role";



GRANT ALL ON TABLE "public"."user_modules" TO "anon";
GRANT ALL ON TABLE "public"."user_modules" TO "authenticated";
GRANT ALL ON TABLE "public"."user_modules" TO "service_role";



GRANT ALL ON TABLE "public"."users" TO "anon";
GRANT ALL ON TABLE "public"."users" TO "authenticated";
GRANT ALL ON TABLE "public"."users" TO "service_role";









ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "service_role";
































-- 덤프는 '회수한 권한'을 기록하지 않는다. Supabase 기본 권한(ALTER DEFAULT PRIVILEGES) 때문에 위 CREATE만으로는
-- aa_* 테이블·함수에 anon/authenticated 권한이 생기므로, 운영과 같게 회수한다 (AA는 API 전용, service_role만 접근).
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname = 'public' AND c.relkind IN ('r', 'v', 'S') AND c.relname LIKE 'aa\_%'
  LOOP
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', r.relname);
  END LOOP;
  FOR r IN SELECT p.oid::regprocedure AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'public' AND p.proname LIKE 'aa\_%'
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.sig);
  END LOOP;
END
$$;

-- auth 스키마의 트리거는 public 덤프에 들어가지 않아 따로 둔다 (운영에 같은 트리거가 있음을 확인).
CREATE OR REPLACE TRIGGER "on_auth_user_created"
  AFTER INSERT ON "auth"."users"
  FOR EACH ROW EXECUTE FUNCTION "public"."handle_new_user"();
