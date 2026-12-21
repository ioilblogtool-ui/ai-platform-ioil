/** 채팅 화면의 대화 검색과 Markdown 내보내기 (화면과 무관한 순수 함수) */

type ExportMessage = { role: string; content: string };

/** 제목에 검색어의 모든 낱말이 들어 있는 대화만 남긴다. 검색어가 비면 그대로 돌려준다 */
export function filterConversations<T extends { title: string | null }>(items: T[], query: string): T[] {
  const words = query.normalize('NFC').toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return items;
  return items.filter((c) => {
    const title = (c.title ?? '').normalize('NFC').toLowerCase();
    return words.every((w) => title.includes(w));
  });
}

/** 대화 한 건을 Markdown으로. 메시지 본문은 바꾸지 않는다 */
export function conversationToMarkdown(title: string, messages: ExportMessage[]): string {
  const heading = title.replace(/\s+/g, ' ').trim() || '대화';
  const parts = messages.map((m) => `## ${m.role === 'user' ? '나' : 'AI'}\n\n${m.content.trim()}`);
  return [`# ${heading}`, ...parts].join('\n\n') + '\n';
}

/** 파일 이름에 쓸 수 없는 문자를 빼고 길이를 줄인다 */
export function markdownFileName(title: string): string {
  const safe = title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
  const short = Array.from(safe).slice(0, 60).join('').replace(/^[. ]+|[. ]+$/g, '');
  return `${short || '대화'}.md`;
}
