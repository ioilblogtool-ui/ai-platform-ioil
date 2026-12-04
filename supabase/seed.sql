-- 로컬 Supabase 전용 시드 (supabase db reset 때 마이그레이션 다음에 실행된다). 운영에는 적용되지 않는다.
-- 테스트 사용자 A·B: AA DB 테스트(backend/test/aa)와 Playwright E2E(frontend/e2e)가 쓴다.
-- 로컬에서만 쓰는 계정이라 비밀번호를 여기 적는다. 값은 scripts/db-local-env.js의 LOCAL_USERS와 같아야 한다.
--   A: e2e-a@local.test / local-test-password-a
--   B: e2e-b@local.test / local-test-password-b
-- public.users 행은 auth.users의 on_auth_user_created 트리거가 만든다.

INSERT INTO auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change
) VALUES
  ('00000000-0000-0000-0000-000000000000', 'aaaaaaaa-0000-4000-8000-00000000000a', 'authenticated', 'authenticated',
   'e2e-a@local.test', extensions.crypt('local-test-password-a', extensions.gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}', '{"name":"테스트 사용자 A"}', now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'bbbbbbbb-0000-4000-8000-00000000000b', 'authenticated', 'authenticated',
   'e2e-b@local.test', extensions.crypt('local-test-password-b', extensions.gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}', '{"name":"테스트 사용자 B"}', now(), now(), '', '', '', '');

INSERT INTO auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
SELECT gen_random_uuid(), u.id, u.id::text, 'email',
       jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
       now(), now(), now()
  FROM auth.users u
 WHERE u.email IN ('e2e-a@local.test', 'e2e-b@local.test');
