// 템플릿 `web-api` (Sprint 12 Q1): Spring Boot · Redis · PostgreSQL 웹/API 기본 구성.
// Logical 5개 + calls 4개. NFR·노트·배치안 없음(인수 S12-8 "NFR 없이").
// PostgreSQL은 일부러 단일 인스턴스(ha: none)로 둔다 — 외부 AI 검토의 첫 Finding 대상(S12-2·S12-3).
const { emptyModel } = require('../empty-model');

const README = [
  '## 목적',
  '주문 API의 기본 구성(게이트웨이 · Spring Boot API · Redis · PostgreSQL)을 그리고, 외부 AI 검토로 개선점을 찾는다.',
  '',
  '## 범위',
  '- 사용자 → API Gateway → Order API → Redis(세션·조회 캐시) / PostgreSQL',
  '',
  '## 가정',
  '- PostgreSQL은 단일 인스턴스다(Replica 없음)',
  '- Order API는 상태를 갖지 않고, 세션은 Redis에 둔다',
  '',
].join('\n');

function model() {
  const m = emptyModel();
  const c = (id, type, name, technology, properties = {}) => ({
    id, type, layer: 'logical', name, technology, properties, requirementIds: [], decisionIds: [],
  });
  m.components = {
    cmp_user: c('cmp_user', 'client', '사용자', 'Web · Mobile', { channel: 'web' }),
    cmp_gateway: c('cmp_gateway', 'gateway', 'API Gateway', 'Spring Cloud Gateway', { product: 'Spring Cloud Gateway' }),
    cmp_order_api: c('cmp_order_api', 'service', 'Order API', 'Spring Boot 3', { runtime: 'Java 21', port: 8080, stateless: true, replicas: 2 }),
    cmp_redis: c('cmp_redis', 'cache', 'Redis', 'Redis 7', { engine: 'redis', purpose: 'session', ttl: '30m' }),
    cmp_postgres: c('cmp_postgres', 'database', 'PostgreSQL', 'PostgreSQL 16', { engine: 'postgres', version: '16', ha: 'none' }),
  };
  const r = (id, from, to, protocol, label = null) => ({
    id, type: 'calls', from, to, protocol, mode: 'sync', requirementIds: [], ...(label ? { label } : {}),
  });
  m.relations = {
    rel_user_gateway: r('rel_user_gateway', 'cmp_user', 'cmp_gateway', 'HTTPS'),
    rel_gateway_api: r('rel_gateway_api', 'cmp_gateway', 'cmp_order_api', 'HTTP'),
    rel_api_redis: r('rel_api_redis', 'cmp_order_api', 'cmp_redis', 'Redis', '세션·조회 캐시'),
    rel_api_postgres: r('rel_api_postgres', 'cmp_order_api', 'cmp_postgres', 'JDBC'),
  };
  m.views[0].nodes = [
    { id: 'nd_user', kind: 'component', componentId: 'cmp_user', position: { x: 0, y: 112 } },
    { id: 'nd_gateway', kind: 'component', componentId: 'cmp_gateway', position: { x: 256, y: 112 } },
    { id: 'nd_order_api', kind: 'component', componentId: 'cmp_order_api', position: { x: 512, y: 112 } },
    { id: 'nd_redis', kind: 'component', componentId: 'cmp_redis', position: { x: 800, y: 16 } },
    { id: 'nd_postgres', kind: 'component', componentId: 'cmp_postgres', position: { x: 800, y: 208 } },
  ];
  m.views[0].edges = Object.keys(m.relations).map((relationId) => ({ id: `ed_${relationId.slice(4)}`, relationId }));
  return m;
}

module.exports = { key: 'web-api', defaultName: '주문 API (Web/API)', readmeMd: README, model, requirements: Object.freeze([]) };
