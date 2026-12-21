'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { User } from '@supabase/supabase-js';
import { checkLogin, getStoredUser } from '@/lib/session';

/** 로그인한 사용자를 돌려준다. 저장된 로그인이 있으면 화면을 바로 열어 자료를 불러오게 하고, 그동안 백엔드에 확인한다.
 *  로그인하지 않았거나 확인에 실패하면 /auth로 보낸다. 자료는 백엔드가 요청마다 따로 막는다 */
export function useRequireUser() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  useEffect(() => {
    let alive = true;
    (async () => {
      const stored = await getStoredUser();
      if (!alive) return;
      setUser(stored);
      if ((!stored || !(await checkLogin())) && alive) { setUser(null); router.push('/auth'); }
    })();
    return () => { alive = false; };
  }, [router]);
  return user;
}
