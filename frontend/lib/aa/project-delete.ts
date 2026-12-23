// 프로젝트 삭제 확인. 순수 함수 (런타임 import 없음, Node 테스트 대상: test/aa/project-delete.test.mjs)

/**
 * 입력한 글자가 프로젝트 이름과 같은지. 앞뒤 공백과 한글 자모 분리(NFD) 차이는 같은 것으로 본다.
 * 서버는 이름이 정확히 같아야 지우므로, 요청에는 입력값이 아니라 프로젝트 이름을 보낸다.
 */
export function confirmsDelete(input: string, projectName: string): boolean {
  const norm = (s: string) => s.normalize('NFC').trim();
  return norm(projectName) !== '' && norm(input) === norm(projectName);
}
