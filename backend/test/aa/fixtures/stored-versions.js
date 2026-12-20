// 예전 Sprint 형식으로 저장된 버전의 고정 픽스처 (hash-regression.test.js).
// modelHash는 각 Sprint 당시의 model-canon 코드로 계산한 값이다. 지금 코드로 다시 뽑아 맞추지 않는다.
// 값이 달라졌다면 저장된 버전의 해시와 어긋난다는 뜻이므로 model-canon을 고치거나 HASH_VERSION을 올린다.
const R1 = '11111111-1111-4111-8111-111111111111';
const R2 = '22222222-2222-4222-8222-222222222222';
const STRATEGY = '## 롤백\n- 앱만 직전 버전으로';

const comp = (id, type, layer, name, extra = {}) => ({ id, type, layer, name, properties: {}, requirementIds: [], decisionIds: [], ...extra });
const node = (id, componentId, extra = {}) => ({ id, kind: 'component', componentId, position: { x: 0, y: 0 }, ...extra });

/** Sprint 6: Logical View 하나. 빈 tags·custom, 중복·역순 requirementIds, 좌표·viewport를 일부러 넣는다 */
function logical() {
  return {
    schemaVersion: 1,
    components: {
      cmp_web: comp('cmp_web', 'client', 'logical', 'Web', { technology: 'Next.js', tags: [], custom: {} }),
      cmp_api: comp('cmp_api', 'service', 'logical', '주문 API', {
        technology: 'Express', properties: { runtime: 'Node.js 24', stateless: true }, requirementIds: [R2, R1, R2], tags: ['core', 'api'],
      }),
      cmp_db: comp('cmp_db', 'database', 'logical', '주문 DB', { properties: { engine: 'postgres' }, custom: { owner: 'team-a' } }),
    },
    relations: {
      rel_web_api: { id: 'rel_web_api', type: 'calls', from: 'cmp_web', to: 'cmp_api', protocol: 'HTTPS', mode: 'sync', requirementIds: [R1] },
      rel_api_db: { id: 'rel_api_db', type: 'calls', from: 'cmp_api', to: 'cmp_db', protocol: 'JDBC', mode: 'sync', label: '주문 저장', requirementIds: [] },
    },
    views: [{
      id: 'view_logical', kind: 'logical', name: 'Logical', viewport: { x: 10, y: -20, zoom: 0.8 },
      nodes: [
        node('nd_web', 'cmp_web'),
        { id: 'nd_back', kind: 'group', label: 'Backend', position: { x: 300, y: 40 }, width: 520, height: 200 },
        node('nd_api', 'cmp_api', { parentId: 'nd_back', position: { x: 24, y: 60 } }),
        node('nd_db', 'cmp_db', { parentId: 'nd_back', position: { x: 280, y: 60 } }),
        { id: 'nd_memo', kind: 'note', text: '결제는 범위 밖', position: { x: 0, y: 300 } },
      ],
      edges: [
        { id: 'ed_web_api', relationId: 'rel_web_api', sourceHandle: 'r', targetHandle: 'l' },
        { id: 'ed_api_db', relationId: 'rel_api_db' },
      ],
    }],
  };
}

/** Sprint 7: 배치안과 배포 전략 글(strategyMd) */
function deployment(strategyMd) {
  const m = logical();
  m.components.cmp_zone = comp('cmp_zone', 'dep.zone', 'deployment', 'internal', { properties: { trust: 'internal' } });
  m.components.cmp_proc = comp('cmp_proc', 'dep.process', 'deployment', 'api (node)', { properties: { port: 4000, instances: 2 } });
  m.relations.rel_rz = { id: 'rel_rz', type: 'realizes', from: 'cmp_proc', to: 'cmp_api', requirementIds: [] };
  m.views.push({
    id: 'view_dep_a', kind: 'deployment', name: 'Deployment', variant: '현재 · VM', strategyMd,
    nodes: [node('nd_zone', 'cmp_zone', { width: 400, height: 300 }), node('nd_proc', 'cmp_proc', { parentId: 'nd_zone' })],
    edges: [],
  });
  return m;
}

/** Sprint 8: 관계의 운영·보안 속성과 API Flow */
function apiFlow() {
  const m = deployment(STRATEGY);
  Object.assign(m.relations.rel_api_db, {
    timeoutMs: 2000, retry: { max: 1, backoff: 'fixed' }, onFailure: 'propagate', credential: 'service-role', dataClass: 'personal',
  });
  m.flows = {
    flw_order: {
      id: 'flw_order', name: '주문 생성', endpoint: { method: 'POST', path: '/api/orders' },
      participantIds: ['cmp_web', 'cmp_api', 'cmp_db'],
      outcomes: [
        { id: 'out_ok', kind: 'success', label: '201 Created' },
        { id: 'out_bad', kind: 'failure', label: '409 Conflict', cause: 'conflict' },
      ],
      requirementIds: [R2, R1],
      mermaid: 'sequenceDiagram\n  participant cmp_web\n  participant cmp_api\n  cmp_web->>cmp_api: POST /api/orders',
    },
  };
  return m;
}

/** Sprint 10: AWS·Kubernetes View와 clusterRef */
function infrastructure() {
  const m = apiFlow();
  m.components.cmp_eks = comp('cmp_eks', 'aws.eks', 'infrastructure', 'prod-eks');
  m.components.cmp_deploy = comp('cmp_deploy', 'k8s.deployment', 'infrastructure', 'order-api', { properties: { replicas: 2 } });
  m.views.push(
    { id: 'view_aws_a', kind: 'aws', name: 'AWS', nodes: [node('nd_eks', 'cmp_eks')], edges: [] },
    { id: 'view_k8s_a', kind: 'kubernetes', name: 'Kubernetes', clusterRef: 'cmp_eks', nodes: [node('nd_deploy', 'cmp_deploy')], edges: [] },
  );
  return m;
}

module.exports = [
  { name: 'Sprint 6 · Logical만', model: logical(), modelHash: '38a8bb06699ba15b3ad3543605505071427a3624983c62e07203690be3454ca3' },
  { name: 'Sprint 7 · 배치안과 배포 전략 글', model: deployment(STRATEGY), modelHash: 'e341d753c0adebf4291e829b16b2d13100e009e049ff68853b7b4a23a3b39cb7' },
  { name: 'Sprint 7 · 배포 전략 글이 빈 문자열', model: deployment(''), modelHash: '8d7da85d17726ea23560aa149200b142c8dca6cda56bd60fdfaddbe787e51824' },
  { name: 'Sprint 8 · 관계 속성과 API Flow', model: apiFlow(), modelHash: '25d25ee9abe91639de6ff9b0f9c2915f4dcb610fe58c7df6bc53b0dbcffee5ad' },
  { name: 'Sprint 10 · AWS·K8s View와 clusterRef', model: infrastructure(), modelHash: '1dc59bc8dc67eac167004abdbf005b4429d157cfe57c289cff26c596c0d833ad' },
];
