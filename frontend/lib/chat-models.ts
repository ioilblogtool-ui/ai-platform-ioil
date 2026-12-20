/**
 * 채팅에서 고를 수 있는 모델. 원본은 backend/lib/claudeModels.js이고 서버가 다시 검사한다.
 * 두 목록이 같은지는 test/chat-models.test.mjs가 확인한다.
 */
export const CHAT_MODELS = [
  { key: 'fast',  label: '빠름', name: 'Haiku 5.5',  hint: '짧은 질문, 간단한 정리' },
  { key: 'basic', label: '기본', name: 'Sonnet 5.5', hint: '대부분의 대화' },
  { key: 'deep',  label: '깊게', name: 'Opus 5.5',   hint: '어려운 분석, 긴 글' },
] as const;

export type ChatModelKey = (typeof CHAT_MODELS)[number]['key'];
export const DEFAULT_CHAT_MODEL: ChatModelKey = 'basic';

const STORAGE_KEY = 'chat-model';

/** 저장된 값이 없거나 지금 목록에 없으면 기본 모델 */
export function toChatModel(value: unknown): ChatModelKey {
  return CHAT_MODELS.find((m) => m.key === value)?.key ?? DEFAULT_CHAT_MODEL;
}

export function loadChatModel(): ChatModelKey {
  try { return toChatModel(localStorage.getItem(STORAGE_KEY)); } catch { return DEFAULT_CHAT_MODEL; }
}

export function saveChatModel(key: ChatModelKey) {
  try { localStorage.setItem(STORAGE_KEY, key); } catch { /* 저장이 막힌 브라우저에서는 이번 화면에서만 쓴다 */ }
}
