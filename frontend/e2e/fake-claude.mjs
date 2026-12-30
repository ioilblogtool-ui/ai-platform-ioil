// E2E용 가짜 Claude 서버. 요구사항 자료 분석(Intake)의 두 호출, 내부 구성 제안, 커리어 업무 기록 정리·역량 추천·문서 소개 글에 정해진 답을 스트리밍으로 돌려준다.
// 백엔드는 ANTHROPIC_BASE_URL로 이 서버만 부른다 (e2e/env.ts). 문장은 가상 문서 backend/test/fixtures/intake-main.*에 있는 것이다.
import http from 'node:http';

const req = (key, externalId, quote, over) => ({
  key, externalId, section: '3.1 기능 요구사항', quote, kind: 'fr', category: 'other', area: 'design', title: externalId, description: quote, target: '', priority: 'must', ...over,
});
const EXTRACT = {
  overview: { projectName: '통합 주문·물류 플랫폼 (가상)', summary: '주문과 물류를 한 플랫폼으로 합친다.', goals: ['주문 통합'], inScope: ['주문'], outOfScope: [] },
  requirements: [
    req('R1', 'FUN-001', '온라인몰, 매장 단말, 콜센터에서 들어온 주문을 하나의 주문번호 체계로 접수한다', { title: '통합 주문 접수' }),
    req('R2', '', '원문에 없는 문장을 근거로 적은 항목입니다', { title: '근거 없는 항목' }),
  ],
  questions: [{ kind: 'undecided', title: '목표 DBMS 미확정', detail: '분석 단계에서 확정한다고 적혀 있습니다.', quotes: [] }],
  decisions: [],
};
const COMPOSE = {
  components: [
    { key: 'C1', type: 'client', name: '온라인몰', technology: '', basis: 'stated', requirementKeys: ['R1'] },
    { key: 'C2', type: 'service', name: '주문 서비스', technology: '', basis: 'inferred', requirementKeys: ['R1'] },
  ],
  relations: [{ from: 'C1', to: 'C2', label: '주문 접수', protocol: 'HTTPS', mode: 'sync' }],
};

// 내부 구성 제안. N1은 고른 컴포넌트의 첫 이웃이다
const DETAIL = {
  summary: '요청 처리와 저장을 나눴습니다.',
  components: [
    { key: 'C1', type: 'service', name: '주문 접수', technology: '', description: '주문을 받아 확인합니다.', reason: '바깥 요청을 받는 곳이라 따로 둡니다.', requirementCodes: [] },
    { key: 'C2', type: 'worker', name: '주문 후처리', technology: '', description: '접수한 주문을 나중에 처리합니다.', reason: '실패해도 접수를 막지 않습니다.', requirementCodes: [] },
    { key: 'C3', type: 'cache', name: '임시 저장', technology: '', description: '중복 요청을 거릅니다.', reason: '재시도가 두 번 처리되지 않게 합니다.', requirementCodes: [] },
  ],
  relations: [
    { from: 'N1', to: 'C1', label: '주문 요청', protocol: 'HTTPS', mode: 'sync' },
    { from: 'C1', to: 'C2', label: '접수된 주문', protocol: '', mode: 'async' },
    { from: 'C1', to: 'C3', label: '중복 확인', protocol: '', mode: 'sync' },
  ],
  assumptions: ['주문은 한 번만 처리해야 한다고 가정했습니다.'],
  cautions: ['후처리가 밀렸을 때의 알림을 정하세요.'],
};

// 커리어 업무 기록 정리. 40은 적은 글에 없는 숫자, Kafka는 적은 글에 없는 기술이다 (서버가 알리거나 버린다)
const CAREER_LOG = {
  type: '성과', title: '배치 처리 시간 단축', role: '설계', sentence: '배치 작업 분리로 처리 시간 40% 단축', outcomes: ['처리 시간 30분 → 10분'],
  skills: ['성능 개선'], techs: ['Spring Batch', 'Kafka'], questions: ['처리 대상은 몇 건이었나요?', '검토한 다른 방법이 있었나요?'],
  project: 'P1', areas: ['application'], decisions: [{ title: '배치 분리', options: '서버 증설', choice: '작업 단위로 나눔', reason: '실패한 것만 다시 돌리려고', result: '' }],
};
const CAREER_SKILLS = { skills: [{ area: 'application', level: 3, reason: '배치를 나눠 처리 구조를 바꿨습니다.', evidence: ['P1', 'P99'], next: '여러 프로젝트가 쓰는 기준을 세워 보세요.' }] };

// 커리어 문서 소개 글. 77은 자료에 없는 숫자, P99는 없는 근거다 (서버가 알리거나 버린다)
const CAREER_INTRO = { summary: '주문 서비스를 설계했고 처리량을 77% 늘렸습니다.', points: [{ text: '주문 API를 설계했습니다.', evidence: ['P1'] }, { text: '근거 없는 문장입니다.', evidence: ['P99'] }] };

http.createServer((request, response) => {
  if (request.method !== 'POST') { response.end('ok'); return; }
  let body = '';
  request.on('data', (chunk) => { body += chunk; });
  request.on('end', () => {
    const { model, output_config: config } = JSON.parse(body);
    const fields = config?.format?.schema?.properties ?? {};
    const answer = fields.points ? CAREER_INTRO : fields.sentence ? CAREER_LOG : fields.skills ? CAREER_SKILLS : fields.assumptions ? DETAIL : fields.components ? COMPOSE : EXTRACT;
    const usage = { input_tokens: 10, output_tokens: 10 };
    const events = [
      { type: 'message_start', message: { id: 'msg_e2e', type: 'message', role: 'assistant', model, content: [], stop_reason: null, stop_sequence: null, usage } },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: JSON.stringify(answer) } },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage },
      { type: 'message_stop' },
    ];
    response.writeHead(200, { 'Content-Type': 'text/event-stream' });
    response.end(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''));
  });
}).listen(Number(process.env.FAKE_CLAUDE_PORT), '127.0.0.1');
