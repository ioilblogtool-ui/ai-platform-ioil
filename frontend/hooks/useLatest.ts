import { useCallback, useRef } from 'react';

/**
 * 필터나 달을 빠르게 바꿀 때 늦게 온 예전 응답이 지금 화면을 덮지 않게 한다.
 * 요청 전에 `const isLatest = begin()`을 부르고, 응답을 화면에 넣기 전에 `isLatest()`를 확인한다.
 */
export function useLatest() {
  const counter = useRef(0);
  return useCallback(() => {
    const mine = ++counter.current;
    return () => mine === counter.current;
  }, []);
}
