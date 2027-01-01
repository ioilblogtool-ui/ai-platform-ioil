'use client';

// 콘텐츠 스튜디오의 탭들이 함께 쓰는 자료. 탭을 옮겨도 다시 불러오지 않는다
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { getStudio, startStudioCollect, updateStudioTopic } from '@/lib/api';
import { useLatest } from '@/hooks/useLatest';
import type { Brand, StudioData, Topic, TopicPatch } from '@/lib/my-ai/studio';

const POLL_MS = 3000;

interface Studio {
  data: StudioData | null; error: string; notice: string; brand: Brand | null; topics: Topic[];
  load: () => Promise<void>; selectBrand: (id: string) => void; setNotice: (text: string) => void;
  collect: () => Promise<void>; patchTopic: (topic: Topic, patch: TopicPatch) => Promise<boolean>;
}
const Context = createContext<Studio | null>(null);

export function useStudio() {
  const studio = useContext(Context);
  if (!studio) throw new Error('StudioProvider 안에서만 쓸 수 있습니다');
  return studio;
}

export function StudioProvider({ children }: { children: React.ReactNode }) {
  const begin = useLatest();
  const [data, setData] = useState<StudioData | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [brandId, selectBrand] = useState('');

  const load = useCallback(async () => {
    const isLatest = begin();
    try {
      const res = await getStudio();
      if (isLatest()) { setData(res.data); setError(''); }
    } catch (e) {
      if (isLatest()) setError((e as Error).message);
    }
  }, [begin]);
  useEffect(() => { load(); }, [load]);

  const brand = data?.brands.find((b) => b.id === brandId) ?? data?.brands[0] ?? null;
  const topics = useMemo(() => (data?.topics ?? []).filter((t) => t.brand_id === brand?.id), [data, brand?.id]);

  // 수집하는 동안 끝났는지 확인한다. 잠시 끊겨도 다시 확인한다
  const running = !!data?.brands.some((b) => b.running);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(load, POLL_MS);
    return () => clearInterval(timer);
  }, [running, load]);

  const collect = useCallback(async () => {
    if (!brand) return;
    setNotice('');
    try {
      await startStudioCollect(brand.id);
      setData((d) => d && { ...d, brands: d.brands.map((b) => (b.id === brand.id ? { ...b, running: true } : b)) });
    } catch (e) { setNotice((e as Error).message); }
  }, [brand]);

  const patchTopic = useCallback(async (topic: Topic, patch: TopicPatch) => {
    const put = (value: Topic) => setData((d) => d && { ...d, topics: d.topics.map((t) => (t.id === topic.id ? value : t)) });
    begin(); // 저장하기 전에 떠난 조회가 늦게 와서 방금 바꾼 값을 되돌리지 않게
    setNotice('');
    put({ ...topic, ...patch });
    try { put((await updateStudioTopic(topic.id, patch)).data); return true; }
    catch (e) { put(topic); setNotice(`저장하지 못했습니다. ${(e as Error).message}`); return false; }
  }, [begin]);

  const value = { data, error, notice, brand, topics, load, selectBrand, setNotice, collect, patchTopic };
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
