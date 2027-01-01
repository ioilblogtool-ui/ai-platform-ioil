/** 글을 클립보드에 넣는다. 브라우저가 막으면 알리고 false를 돌려준다 ('복사됨'은 true일 때만 보인다) */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    alert('복사하지 못했습니다. 내용을 직접 선택해 복사하세요.');
    return false;
  }
}
