// 복사가 막혔을 때의 안내 (lib/copy-text.ts)
import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { copyText } from '../lib/copy-text.ts';

describe('copyText', () => {
  const navigatorBefore = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const use = (clipboard) => Object.defineProperty(globalThis, 'navigator', { value: { clipboard }, configurable: true });
  let alerts;
  beforeEach(() => { alerts = []; globalThis.alert = (message) => alerts.push(message); });
  afterEach(() => { Object.defineProperty(globalThis, 'navigator', navigatorBefore); delete globalThis.alert; });

  it('복사하면 true이고 알리지 않는다', async () => {
    const copied = [];
    use({ writeText: async (text) => { copied.push(text); } });
    assert.equal(await copyText('가상 글'), true);
    assert.deepEqual(copied, ['가상 글']);
    assert.deepEqual(alerts, []);
  });

  it('권한이 막히면 알리고 false', async () => {
    use({ writeText: async () => { throw new DOMException('막힘', 'NotAllowedError'); } });
    assert.equal(await copyText('가상 글'), false);
    assert.deepEqual(alerts, ['복사하지 못했습니다. 내용을 직접 선택해 복사하세요.']);
  });

  it('https가 아니라 클립보드가 없는 브라우저도 알린다', async () => {
    use(undefined);
    assert.equal(await copyText('가상 글'), false);
    assert.equal(alerts.length, 1);
  });
});
