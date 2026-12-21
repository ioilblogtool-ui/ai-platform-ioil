-- 브라우저 세션(anon 키 + 로그인 토큰)으로 테이블을 직접 읽고 쓰는 길을 막는다.
-- 2단계 로그인은 백엔드가 확인하므로, 비밀번호만 확인한 토큰으로 Supabase API를 직접 부르면 우회할 수 있다.
-- 앱은 모든 데이터를 백엔드(service_role)로만 다루고 화면은 Supabase Auth만 직접 쓴다. 이전 코드에도 영향이 없다.
revoke all on all tables in schema public from anon, authenticated;
