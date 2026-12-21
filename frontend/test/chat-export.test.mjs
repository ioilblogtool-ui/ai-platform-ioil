// 채팅 검색과 Markdown 내보내기 (lib/chat-export.ts)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { conversationToMarkdown, filterConversations, markdownFileName } from '../lib/chat-export.ts';

describe('filterConversations', () => {
  const items = [{ title: 'React 상태 관리' }, { title: '전세 대출 정리' }, { title: null }];

  it('returns everything for an empty or blank query', () => {
    assert.equal(filterConversations(items, '').length, 3);
    assert.equal(filterConversations(items, '   ').length, 3);
  });

  it('matches every word in the title, ignoring case and order', () => {
    assert.deepEqual(filterConversations(items, '관리 react'), [items[0]]);
    assert.deepEqual(filterConversations(items, 'react 대출'), []);
  });

  it('matches a title stored with decomposed Hangul', () => {
    const decomposed = { title: '전세 대출'.normalize('NFD') };
    assert.deepEqual(filterConversations([decomposed], '대출'), [decomposed]);
  });
});

describe('conversationToMarkdown', () => {
  it('writes the title and each message in order without changing code blocks', () => {
    const code = '```js\nconst a = 1;\n```';
    assert.equal(
      conversationToMarkdown('첫\n대화', [{ role: 'user', content: '예시 줘' }, { role: 'assistant', content: code }]),
      `# 첫 대화\n\n## 나\n\n예시 줘\n\n## AI\n\n${code}\n`,
    );
  });

  it('still produces a heading without a title or messages', () => {
    assert.equal(conversationToMarkdown(' ', []), '# 대화\n');
  });
});

describe('markdownFileName', () => {
  it('drops characters Windows does not allow and trailing dots', () => {
    assert.equal(markdownFileName('a/b: "c"?...'), 'a b c.md');
    assert.equal(markdownFileName('???'), '대화.md');
  });

  it('limits the length without splitting an emoji', () => {
    assert.equal(markdownFileName('😀'.repeat(80)), `${'😀'.repeat(60)}.md`);
  });
});
