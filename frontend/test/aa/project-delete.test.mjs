// 프로젝트 삭제 확인 (lib/aa/project-delete.ts)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { confirmsDelete } from '../../lib/aa/project-delete.ts';

describe('confirmsDelete', () => {
  it('이름이 같으면 허용하고 앞뒤 공백은 무시한다', () => {
    assert.equal(confirmsDelete('주문 API', '주문 API'), true);
    assert.equal(confirmsDelete('  주문 API ', '주문 API'), true);
  });

  it('자모가 분리된 한글(macOS 파일 이름 등)도 같은 이름으로 본다', () => {
    assert.equal(confirmsDelete('주문', '주문'.normalize('NFD')), true);
  });

  it('비었거나 일부만 같거나 대소문자·안쪽 공백이 다르면 막는다', () => {
    for (const input of ['', '   ', '주문', '주문 api', '주문  API', '주문 API 2']) {
      assert.equal(confirmsDelete(input, '주문 API'), false, JSON.stringify(input));
    }
  });

  it('이름이 비어 있으면 빈 입력으로 지울 수 없다', () => {
    assert.equal(confirmsDelete('', ''), false);
    assert.equal(confirmsDelete(' ', ' '), false);
  });
});
