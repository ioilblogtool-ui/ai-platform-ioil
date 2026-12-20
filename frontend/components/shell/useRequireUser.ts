'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { User } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase';

/** 로그인한 사용자를 돌려준다. 확인 중에는 null이고, 로그인하지 않았으면 /auth로 보낸다 */
export function useRequireUser() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  useEffect(() => {
    createClient().auth.getUser().then(({ data }) => {
      if (!data.user) { router.push('/auth'); return; }
      setUser(data.user);
    });
  }, [router]);
  return user;
}
