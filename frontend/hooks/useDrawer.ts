import { useEffect, useRef, useState } from 'react';

/** 좁은 화면의 메뉴 서랍 (모양은 globals.css의 ui-sidebar). place가 바뀌면, 곧 다른 화면으로 가면 저절로 닫힌다 */
export function useDrawer(place: string) {
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === place;
  const drawer = useRef<HTMLElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);

  function close() {
    setOpenAt(null);
    menuButton.current?.focus();
  }

  useEffect(() => {
    if (!open) return;
    const items = () => [...drawer.current!.querySelectorAll<HTMLElement>('a, button:not(:disabled), input')].filter((el) => el.offsetParent !== null);
    items()[0]?.focus();
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') { setOpenAt(null); menuButton.current?.focus(); return; }
      if (e.key !== 'Tab') return;
      // 뒤에 가려진 본문으로 초점이 나가지 않게 서랍 안에서 돈다
      const list = items(), first = list[0], last = list[list.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
    const wide = window.matchMedia('(min-width: 721px)');
    const onWide = () => setOpenAt(null);
    document.addEventListener('keydown', onKey);
    wide.addEventListener('change', onWide);
    return () => { document.removeEventListener('keydown', onKey); wide.removeEventListener('change', onWide); };
  }, [open]);

  return { open, show: () => setOpenAt(place), close, dismiss: () => setOpenAt(null), drawer, menuButton };
}
