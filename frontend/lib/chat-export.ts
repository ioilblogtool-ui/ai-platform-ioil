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

/** 본문 검색어. 서버(backend/lib/messageSearch.js normalizeQuery)와 같이 공백을 정리하고 2~100자만. 아니면 null */
export function bodySearchQuery(query: string): string | null {
  const text = query.trim().replace(/\s+/g, ' ');
  return text.length >= 2 && text.length <= 100 ? text : null;
}

/**
 * 제목이 맞거나 본문이 맞은 대화를 목록 순서대로. 제목은 안 맞고 본문만 맞은 대화에는 본문 한 줄(snippet)을 붙인다.
 * bodyMatches: 대화 id → 서버가 준 본문 한 줄
 */
export function withBodyMatches<T extends { id: string; title: string | null }>(
  items: T[], query: string, bodyMatches: Record<string, string>,
): { item: T; snippet: string | null }[] {
  const byTitle = new Set(filterConversations(items, query));
  return items
    .filter((c) => byTitle.has(c) || Object.prototype.hasOwnProperty.call(bodyMatches, c.id))
    .map((c) => ({ item: c, snippet: byTitle.has(c) ? null : bodyMatches[c.id] }));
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
