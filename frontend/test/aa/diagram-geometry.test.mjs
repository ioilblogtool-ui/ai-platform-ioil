// 구성도 글자 겹침·이름 잘림 방지: 줄 나누기, 상자 크기, 관계 이름 자리, AI 제안 표시
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { componentSize, curvePoint, labelSize, placeLabels, textWidth, wrapText } from '../../lib/aa/diagram-geometry.ts';
import { AI_SUGGESTED_TAG, confirmSuggestion, isAiSuggested } from '../../lib/aa/ai-suggestion.ts';
import { relationText, toFlow } from '../../lib/aa/graph-mapper.ts';
import { buildModel, initialReview } from '../../lib/aa/intake-model.ts';

const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** 가상 구성도: 긴 이름, 한 상자로 몰리는 관계, 열을 건너뛰는 관계 */
function compose() {
  const names = ['사용자 웹 화면', '관리자 화면', '모바일 앱', 'API 게이트웨이', '통합 인증 및 권한 관리 서비스', '콘텐츠 등록·승인 처리 서비스', '알림 발송 서비스',
    '검색 서비스', '통계 집계 배치', '운영 데이터베이스', '검색 색인 저장소', '메시지 큐', '파일 저장소', '외부 본인확인 연계 시스템', '감사 로그 수집기', '모니터링', '백업 저장소'];
  const links = [[1, 4], [2, 4], [3, 4], [4, 5], [4, 6], [4, 8], [5, 10], [5, 14], [6, 10], [6, 12], [6, 13], [8, 11], [9, 10], [12, 7], [12, 9], [7, 3], [15, 17], [4, 15], [5, 15]];
  return {
    components: names.map((name, i) => ({ key: `C${i + 1}`, type: 'service', name, technology: i % 4 ? '' : 'Spring Boot', basis: i % 3 ? 'stated' : 'inferred', requirementKeys: [] })),
    relations: links.map(([a, b], i) => ({ from: `C${a}`, to: `C${b}`, label: i % 2 ? '요청 전달' : '처리 결과 저장 및 이력 기록', protocol: i % 3 ? 'HTTPS' : 'MQTT', mode: i % 4 ? 'sync' : 'async' })),
  };
}
const result = () => ({ extract: { overview: { projectName: '가상' }, requirements: [], questions: [], decisions: [] }, checks: {}, compose: compose() });
const model = () => buildModel(result(), initialReview(result(), ''));

function rects(flow, m) {
  const nodes = new Map(flow.nodes.map((n) => {
    const s = componentSize(n.data.name, n.data.technology || n.data.type, n.data.aiSuggested ? 1 : 0);
    return [n.id, { x: n.position.x, y: n.position.y, w: s.width, h: s.height }];
  }));
  const labels = flow.edges.filter((e) => e.data.text).map((e) => {
    const a = nodes.get(e.source), b = nodes.get(e.target);
    const p = curvePoint({ x: a.x + a.w, y: a.y + a.h / 2 }, { x: b.x, y: b.y + b.h / 2 }, e.data.spot.t);
    const s = labelSize(e.data.text);
    return { id: e.data.text, x: p.x - s.width / 2, y: p.y + e.data.spot.dy - s.height / 2, w: s.width, h: s.height };
  });
  return { nodes: [...nodes.values()], labels, m };
}

describe('구성도 크기와 글자 자리', () => {
  it('폭을 넘지 않게 줄을 나누고 글자를 잃지 않는다', () => {
    for (const text of ['통합 인증 및 권한 관리 서비스', '띄어쓰기없이아주길게이어지는구성요소이름', 'very-long-component-name-without-spaces', '']) {
      const lines = wrapText(text, 118, 13);
      for (const line of lines) assert.ok(textWidth(line, 13) <= 118, line);
      assert.equal(lines.join('').replace(/\s/g, ''), text.replace(/\s/g, ''));
    }
  });

  it('이름이 길거나 표시가 붙으면 상자가 높아진다', () => {
    const short = componentSize('주문', 'service').height;
    assert.ok(componentSize('통합 인증 및 권한 관리 서비스', 'service').height > short);
    assert.ok(componentSize('주문', 'service', 1).height > short);
  });

  it('곡선의 양 끝은 두 상자의 손잡이다', () => {
    for (const to of [{ x: 300, y: 80 }, { x: -200, y: 40 }]) {
      assert.deepEqual(curvePoint({ x: 0, y: 0 }, to, 0), { x: 0, y: 0 });
      assert.deepEqual(curvePoint({ x: 0, y: 0 }, to, 1), to);
    }
  });

  it('가운데가 상자에 가리면 관계 이름을 옮기고, 비어 있으면 가운데 둔다', () => {
    const line = { id: 'a', from: { x: 0, y: 0 }, to: { x: 600, y: 0 }, width: 80, height: 20 };
    assert.deepEqual(placeLabels([line], []).get('a'), { t: 0.5, dy: 0 });
    const block = { x: 250, y: -40, w: 100, h: 80 };
    const spot = placeLabels([line], [block]).get('a');
    const p = curvePoint(line.from, line.to, spot.t);
    assert.ok(!hit({ x: p.x - 40, y: p.y + spot.dy - 10, w: 80, h: 20 }, block));
  });

  it('구성요소 17개 구성도에서 상자·관계 이름이 서로 겹치지 않는다', () => {
    const m = model();
    const { nodes, labels } = rects(toFlow(m, 'view_logical'), m);
    assert.equal(nodes.length, 17);
    assert.equal(labels.length, 19);
    const clashes = [];
    nodes.forEach((a, i) => nodes.slice(i + 1).forEach((b) => { if (hit(a, b)) clashes.push('상자끼리'); }));
    labels.forEach((a, i) => labels.slice(i + 1).forEach((b) => { if (hit(a, b)) clashes.push(`${a.id} / ${b.id}`); }));
    labels.forEach((a) => nodes.forEach((b) => { if (hit(a, b)) clashes.push(`${a.id} / 상자`); }));
    assert.deepEqual(clashes, []);
  });

  it("관계 글자: 이름이 있으면 'Other'는 빼고 async와 timeout을 붙인다", () => {
    assert.equal(relationText({ protocol: 'Other', label: '전송 (MQTT)', mode: 'async' }), '전송 (MQTT) · async');
    assert.equal(relationText({ protocol: 'Other' }), 'Other');
    assert.equal(relationText({ protocol: 'HTTPS', timeoutMs: 3000 }), 'HTTPS · 3s');
    assert.equal(relationText({ mode: 'async' }), '');
  });
});

describe('AI 제안 표시', () => {
  it('원문에 없는 구성요소에만 붙고, 확인하면 그 항목만 사라진다', () => {
    const m = model();
    const marked = Object.values(m.components).filter(isAiSuggested);
    assert.equal(marked.length, compose().components.filter((c) => c.basis === 'inferred').length);
    const next = confirmSuggestion(m, marked[0].id);
    assert.equal('tags' in next.components[marked[0].id], false);
    assert.equal(Object.values(next.components).filter(isAiSuggested).length, marked.length - 1);
    assert.equal(confirmSuggestion(next, marked[0].id), next);
    const mixed = { ...m, components: { cmp_x: { ...marked[0], id: 'cmp_x', tags: ['핵심', AI_SUGGESTED_TAG] } } };
    assert.deepEqual(confirmSuggestion(mixed, 'cmp_x').components.cmp_x.tags, ['핵심']);
  });
});
