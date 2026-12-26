import { useEffect, useLayoutEffect, useRef, useState } from 'react';

/**
 * 좁은 화면에서 목록과 상세를 한 번에 하나만 보여 준다 (`ui-pair`). 넓은 화면에서는 아무 일도 하지 않는다.
 * 상세를 열 때 기록을 하나 쌓아, 휴대폰의 뒤로 가기로도 보던 목록 위치로 돌아온다.
 */
export function usePhoneDetail(onClose?: () => void) {
  const [open, setOpen] = useState(false);
  const listTop = useRef<number | null>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const closed = useRef(onClose);
  useEffect(() => { closed.current = onClose; });

  function show() {
    if (open || !window.matchMedia('(max-width: 720px)').matches) return;
    listTop.current = window.scrollY;
    window.history.pushState(null, '', window.location.href);
    setOpen(true);
  }

  useEffect(() => {
    if (!open) return;
    const onPop = () => { setOpen(false); closed.current?.(); };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [open]);

  useLayoutEffect(() => {
    if (open) { window.scrollTo(0, 0); backRef.current?.focus(); }
    else if (listTop.current !== null) { window.scrollTo(0, listTop.current); listTop.current = null; }
  }, [open]);

  return { open, show, close: () => { if (open) window.history.back(); }, backRef };
}
