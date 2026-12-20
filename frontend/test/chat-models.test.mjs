// 채팅 모델 목록 (lib/chat-models.ts)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { CHAT_MODELS, DEFAULT_CHAT_MODEL, toChatModel } from '../lib/chat-models.ts';

const backend = createRequire(import.meta.url)('../../backend/lib/claudeModels.js');

describe('chat models', () => {
  it('matches the backend list, default and model names', () => {
    const toId = (name) => `claude-${name.toLowerCase().replace(/[ .]/g, '-')}`;
    assert.deepEqual(
      Object.fromEntries(CHAT_MODELS.map((m) => [m.key, toId(m.name)])),
      Object.fromEntries(Object.entries(backend.CHAT_MODELS).map(([key, m]) => [key, m.model])),
    );
    assert.equal(DEFAULT_CHAT_MODEL, backend.DEFAULT_CHAT_MODEL);
  });

  it('falls back to the default for a missing or unknown saved value', () => {
    assert.equal(toChatModel('deep'), 'deep');
    assert.equal(toChatModel(null), DEFAULT_CHAT_MODEL);
    assert.equal(toChatModel('old-model'), DEFAULT_CHAT_MODEL);
  });
});
