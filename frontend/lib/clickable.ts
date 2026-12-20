// button으로 바꾸기 어려운 div·행을 키보드로도 누를 수 있게 한다 (Tab 이동, Enter·Space 실행)
import type React from 'react';

type Handler = ((e: React.MouseEvent | React.KeyboardEvent) => void) | (() => void);

function keyHandler(onClick: Handler) {
  return (e: React.KeyboardEvent) => {
    // 안쪽 입력창·버튼에서 누른 키는 건드리지 않는다
    if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    onClick(e);
  };
}

export function clickable(onClick?: Handler | false | null) {
  if (!onClick) return {};
  return { role: 'button' as const, tabIndex: 0, onClick, onKeyDown: keyHandler(onClick) };
}

/** 표의 행: role을 바꾸면 표 구조가 깨지므로 그대로 둔다 */
export function clickableRow(onClick?: Handler | false | null) {
  if (!onClick) return {};
  return { tabIndex: 0, onClick, onKeyDown: keyHandler(onClick) };
}
