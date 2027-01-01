// 설계에서 뽑는 목록 다섯 장: 기술, 서버 사양, 인터페이스, 요구사항 추적, 결정 기록. 적힌 값만 쓰고 저장하지 않는다.
import type { ArchitectureModel, Component, Decision, Requirement, TypeRegistry, View } from './architecture-types';
import { ACCESS_LABEL, DB_ROLE_LABEL, jobLine, K8S_WORKLOADS, machineOf, managedCount, NODE_ROLE_LABEL, rdsEngine, RDS_ROLE_LABEL, REDUNDANCY_LABEL, REPLICATION_LABEL, scheduleLine, STORAGE_LABEL } from './aws-capacity.ts';
import { BASIS_LABEL } from './basis.ts';
import { DECISION_STATUS, decisionsFor, EFFORT_LABEL, linkedComponents } from './decision-format.ts';
import { componentPath, innerOwners, viewTitle } from './detail-views.ts';
import { realizesTargets } from './model-ops.ts';
import { PURPOSE_LABEL, purposeReader } from './relation-purpose.ts';
import { computeTrace } from './trace.ts';
import { columnName, type Cell, type Sheet } from './xlsx.ts';

type Column<T> = { title: string; width: number; value: (row: T) => Cell | undefined };
const sheet = <T>(name: string, rows: T[], columns: Column<T>[]): Sheet => ({
  name, columns: columns.map(({ title, width }) => ({ title, width })), rows: rows.map((r) => columns.map((c) => c.value(r) ?? null)),
});
const lines = (values: (string | null | undefined | false)[]) => [...new Set(values.filter(Boolean))].join('\n');
const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : '');

const LAYER_ORDER = ['logical', 'deployment', 'aws', 'kubernetes', 'ops', 'general'];
const LAYER_LABEL: Record<string, string> = { logical: 'Logical', deployment: 'Deployment', aws: 'AWS', kubernetes: 'K8s', ops: '운영 설계', general: '기타' };
const MODE = { sync: '동기', async: '비동기' };
const ON_FAILURE = { propagate: '오류 전달', fallback: '대체 동작', queue_retry: '쌓아 두고 재시도', ignore: '무시' };
const DATA_CLASS = { public: '공개', internal: '내부', personal: '개인', sensitive: '민감' };
const PRIORITY = { must: '필수', should: '권장', could: '선택' };
const BACKOFF = { none: '', fixed: ' (고정 간격)', exponential: ' (간격 늘림)' };

/** 배포안 이름까지 적은 View 이름: "Deployment · 현재 · VM" */
const viewLabel = (model: ArchitectureModel, v: View) => {
  const kind = LAYER_LABEL[v.kind] ?? v.kind;
  if (v.kind === 'logical') return v.ownerComponentId ? viewTitle(model, v) : kind;
  return v.variant ? `${kind} · ${viewTitle(model, v)}` : kind;
};

/** 서버 사양에 넣는 타입. 직접 운영하는 장비도 함께 적는다 */
export const SERVER_TYPES = new Set(['dep.host', 'dep.vm', 'dep.database', 'dep.storage', 'dep.firewall', 'dep.line', 'dep.managed_db', 'aws.ec2', 'aws.nodegroup', 'aws.rds', 'aws.elasticache', 'aws.msk', 'k8s.node', ...K8S_WORKLOADS, 'k8s.pvc']);

type ServerRow = { view: View; component: Component; place: string; runs: string };
function serverRows(model: ArchitectureModel): ServerRow[] {
  return model.views.flatMap((view) => {
    const byId = new Map(view.nodes.map((n) => [n.id, n]));
    const nameOf = (n: View['nodes'][number]) => (n.componentId ? model.components[n.componentId]?.name : n.label) ?? '';
    return view.nodes.flatMap((node): ServerRow[] => {
      const component = node.componentId ? model.components[node.componentId] : undefined;
      if (!component || !SERVER_TYPES.has(component.type)) return [];
      const path: string[] = [], seen = new Set([node.id]);
      for (let p = node.parentId ? byId.get(node.parentId) : undefined; p && !seen.has(p.id); p = p.parentId ? byId.get(p.parentId) : undefined) { seen.add(p.id); path.unshift(nameOf(p)); }
      const inside = view.nodes.filter((n) => n.parentId === node.id && n.componentId).map(nameOf);
      const realized = realizesTargets(model, component.id).map((id) => model.components[id]?.name);
      return [{ view, component, place: path.filter(Boolean).join(' / '), runs: lines(inside.length ? inside : realized) }];
    });
  });
}

function servers(model: ArchitectureModel, label: (type: string) => string): Sheet {
  const spec = (c: Component) => {
    const p = c.properties ?? {};
    return text(p.instanceType) || text(p.instanceClass) || text(p.nodeType) || text(p.plan) || text(p.capacity) || text(p.bandwidth);
  };
  const machine = (r: ServerRow) => machineOf(r.component);
  // EC2·워커 노드는 규격만 적었으면 캔버스와 같이 1대로 본다. VM·물리 서버의 대수를 비웠으면 비워 둔다. 관리형 서비스는 적은 인스턴스·노드·브로커 수를 쓴다.
  // K8s는 복제 수를 적되 사양은 워커 노드와 겹치므로 비고에만 둔다
  const count = (r: ServerRow) => {
    const p = r.component.properties ?? {}, m = machine(r);
    const written = [p.count, p.replicas, p.instances].find((v) => typeof v === 'number') as number | undefined;
    return written ?? managedCount(r.component) ?? (m?.counted && (m.cpu !== null || m.memoryGb !== null) ? m.count : null);
  };
  const note = ({ component: { type, properties: p = {} } }: ServerRow) => lines([
    type === 'dep.host' && (p.usage === 'hypervisor' ? '가상화 호스트' : p.usage === 'baremetal' && 'VM 없이 사용'), type === 'dep.host' && text(p.product),
    type === 'dep.database' && DB_ROLE_LABEL[text(p.role)], type === 'dep.database' && REPLICATION_LABEL[text(p.replication)],
    type === 'dep.storage' && [STORAGE_LABEL[text(p.kind)], text(p.sharing)].filter(Boolean).join(' · '),
    type === 'dep.firewall' && [text(p.product), REDUNDANCY_LABEL[text(p.redundancy)]].filter(Boolean).join(' · '), type === 'dep.line' && text(p.counterpart),
    type === 'aws.rds' && RDS_ROLE_LABEL[text(p.role)], (type === 'aws.rds' || type === 'aws.elasticache') && p.multiAz === true && 'Multi-AZ', type === 'aws.msk' && typeof p.zones === 'number' && `가용 영역 ${p.zones}곳`,
    type === 'k8s.node' && NODE_ROLE_LABEL[text(p.role)], (type === 'k8s.cronjob' || type === 'k8s.job') && [scheduleLine(p), jobLine(p)].filter(Boolean).join(' · '),
    type === 'k8s.statefulset' && text(p.volumeSize) && `Pod마다 볼륨 ${text(p.volumeSize)}`, type === 'k8s.pvc' && [ACCESS_LABEL[text(p.accessMode)], text(p.storageClass)].filter(Boolean).join(' · '),
    K8S_WORKLOADS.has(type) && (text(p.cpuRequest) || text(p.memoryRequest)) && `요청 CPU ${text(p.cpuRequest) || '-'} / 메모리 ${text(p.memoryRequest) || '-'}`,
    K8S_WORKLOADS.has(type) && (text(p.cpuLimit) || text(p.memoryLimit)) && `한도 CPU ${text(p.cpuLimit) || '-'} / 메모리 ${text(p.memoryLimit) || '-'}`,
  ]);
  const columns: Column<ServerRow & { line: number }>[] = [
    { title: '배치안', width: 26, value: (r) => viewLabel(model, r.view) },
    { title: '위치', width: 34, value: (r) => r.place },
    { title: '이름', width: 24, value: (r) => r.component.name },
    { title: '유형', width: 16, value: (r) => label(r.component.type) },
    { title: '규격', width: 16, value: (r) => spec(r.component) },
    { title: '대수', width: 8, value: count },
    { title: '대당 vCPU', width: 11, value: (r) => machine(r)?.cpu },
    { title: '대당 메모리(GiB)', width: 15, value: (r) => machine(r)?.memoryGb },
    { title: '합계 vCPU', width: 11, value: (r) => total(r, '대당 vCPU', machine(r)?.cpu) },
    { title: '합계 메모리(GiB)', width: 15, value: (r) => total(r, '대당 메모리(GiB)', machine(r)?.memoryGb) },
    { title: 'OS·엔진', width: 18, value: (r) => text(r.component.properties?.os) || (r.component.type === 'aws.rds' && rdsEngine(r.component.properties ?? {})) || (r.component.type === 'aws.msk' && ['Kafka', text(r.component.properties?.version)].filter(Boolean).join(' ')) || [text(r.component.properties?.engine), text(r.component.properties?.version)].filter(Boolean).join(' ') || r.component.technology },
    { title: '올라가는 것', width: 28, value: (r) => r.runs },
    { title: '비고', width: 30, value: note },
  ];
  const at = (title: string, line: number) => `${columnName(columns.findIndex((c) => c.title === title))}${line}`;
  // 대수를 고치면 합계도 따라가도록 식으로 넣는다
  const total = (r: ServerRow & { line: number }, unit: string, each: number | null | undefined): Cell => {
    const m = machine(r), n = m?.counted ? m.count : null;
    return typeof each === 'number' && typeof n === 'number' ? { formula: `${at('대수', r.line)}*${at(unit, r.line)}`, value: n * each } : null;
  };
  return sheet('서버 사양', serverRows(model).map((r, i) => ({ ...r, line: i + 2 })), columns);
}

/** 대안 하나를 한 묶음으로: 이름, 직접 적은 값, 설계에서 계산한 값 */
const optionText = (o: Decision['options'][number]) => [
  `[${o.name}]${o.chosen ? ' 선택' : ''}`,
  o.effort && `전환 난이도: ${EFFORT_LABEL[o.effort]}`, o.cost && `운영비: ${o.cost}`, o.pros && `장점: ${o.pros}`, o.cons && `단점: ${o.cons}`,
  ...o.facts.map((f) => `${f.label}: ${f.value}`),
].filter(Boolean).join('\n');

function decisionSheet(model: ArchitectureModel, decisions: Decision[]): Sheet {
  const codeOf = new Map(decisions.map((d) => [d.id, d.code]));
  return sheet('결정 기록', [...decisions].sort((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true })), [
    { title: '코드', width: 11, value: (d) => d.code },
    { title: '제목', width: 32, value: (d) => d.title },
    { title: '상태', width: 10, value: (d) => DECISION_STATUS[d.status].label },
    { title: '채택일', width: 12, value: (d) => d.decidedAt?.slice(0, 10) },
    { title: '배경', width: 40, value: (d) => d.context },
    { title: '고른 안', width: 22, value: (d) => d.options.find((o) => o.chosen)?.name },
    { title: '결정', width: 40, value: (d) => d.decision },
    { title: '결과', width: 40, value: (d) => d.consequences },
    { title: '비교한 대안', width: 60, value: (d) => d.options.map(optionText).join('\n\n') },
    { title: '컴포넌트', width: 26, value: (d) => lines(linkedComponents(model, d.id).map((c) => c.name)) },
    { title: '대체 대상', width: 11, value: (d) => d.supersedesId && codeOf.get(d.supersedesId) },
  ]);
}

export function inventorySheets(model: ArchitectureModel, requirements: Requirement[], registry: TypeRegistry | null, decisions: Decision[]): Sheet[] {
  const inner = innerOwners(model);
  const name = (id: string) => componentPath(model, id, inner);
  const label = (type: string) => registry?.types[type]?.label ?? type;
  const codes = new Map(requirements.map((r) => [r.id, r.code]));
  const codeList = (ids: string[] | undefined) => lines((ids ?? []).map((id) => codes.get(id)));
  const viewsOf = (has: (v: View) => boolean) => lines(model.views.filter(has).map((v) => viewLabel(model, v)));

  const components = Object.values(model.components).sort((a, b) => LAYER_ORDER.indexOf(a.layer) - LAYER_ORDER.indexOf(b.layer) || name(a.id).localeCompare(name(b.id), 'ko'));
  const purposeOf = purposeReader(model);
  const calls = Object.values(model.relations).filter((r) => (r.type === 'calls' || r.type === 'depends_on') && model.components[r.from] && model.components[r.to])
    .sort((a, b) => name(a.from).localeCompare(name(b.from), 'ko') || name(a.to).localeCompare(name(b.to), 'ko'));

  return [
    sheet('기술 목록', components, [
      { title: '구분', width: 13, value: (c) => LAYER_LABEL[c.layer] ?? c.layer },
      { title: '이름', width: 28, value: (c) => name(c.id) },
      { title: '유형', width: 20, value: (c) => label(c.type) },
      { title: '기술', width: 28, value: (c) => c.technology },
      { title: '그려진 곳', width: 30, value: (c) => viewsOf((v) => v.nodes.some((n) => n.componentId === c.id)) },
      { title: '구현 대상', width: 24, value: (c) => lines(realizesTargets(model, c.id).map(name)) },
      { title: '요구사항', width: 14, value: (c) => codeList(c.requirementIds) },
      { title: '근거', width: 11, value: (c) => c.basis && BASIS_LABEL[c.basis] },
      { title: '설명', width: 50, value: (c) => c.description },
    ]),
    servers(model, label),
    sheet('인터페이스', calls, [
      { title: '보내는 곳', width: 26, value: (r) => name(r.from) },
      { title: '받는 곳', width: 26, value: (r) => name(r.to) },
      { title: '관계', width: 10, value: (r) => (r.type === 'calls' ? '호출' : '의존') },
      { title: '이름', width: 24, value: (r) => r.label },
      { title: '용도', width: 9, value: (r) => { const p = purposeOf(r); return p && PURPOSE_LABEL[p]; } },
      { title: '프로토콜', width: 12, value: (r) => r.protocol },
      { title: '방식', width: 9, value: (r) => r.mode && MODE[r.mode] },
      { title: '주기', width: 16, value: (r) => r.cycle },
      { title: 'Timeout(ms)', width: 13, value: (r) => r.timeoutMs },
      { title: '재시도', width: 18, value: (r) => r.retry && `${r.retry.max}회${BACKOFF[r.retry.backoff] ?? ''}` },
      { title: '실패 시 동작', width: 18, value: (r) => r.onFailure && ON_FAILURE[r.onFailure] },
      { title: '인증', width: 16, value: (r) => (r.credential === 'none' ? '없음' : r.credential) },
      { title: '데이터 등급', width: 12, value: (r) => r.dataClass && DATA_CLASS[r.dataClass] },
      { title: '그려진 곳', width: 26, value: (r) => viewsOf((v) => v.edges.some((e) => e.relationId === r.id)) },
      { title: '요구사항', width: 14, value: (r) => codeList(r.requirementIds) },
      { title: '근거', width: 11, value: (r) => r.basis && BASIS_LABEL[r.basis] },
    ]),
    sheet('요구사항 추적', requirements.map((r) => ({ r, t: computeTrace(r, model) })), [
      { title: '코드', width: 11, value: ({ r }) => r.code },
      { title: '구분', width: 8, value: ({ r }) => r.kind.toUpperCase() },
      { title: '제목', width: 36, value: ({ r }) => r.title },
      { title: '우선순위', width: 10, value: ({ r }) => PRIORITY[r.priority] },
      { title: '상태', width: 11, value: ({ r }) => (r.status === 'active' ? '사용' : '사용 중단') },
      { title: '목표', width: 24, value: ({ r }) => r.target },
      { title: '컴포넌트', width: 28, value: ({ t }) => lines(t.components.map((c) => c.name)) },
      { title: '관계', width: 32, value: ({ t }) => lines(t.relations.map((x) => `${x.from} → ${x.to}`)) },
      { title: 'API Flow', width: 24, value: ({ t }) => lines(t.flows.map((f) => f.name)) },
      { title: '배포 기준', width: 26, value: ({ t }) => lines(t.strategyGates.map((g) => `${g.variant}: ${g.name}`)) },
      { title: '설계 결정', width: 24, value: ({ t }) => lines(decisionsFor(t.components.map((c) => c.id), model, decisions).map((d) => `${d.code} ${d.title}`)) },
      { title: '연결', width: 10, value: ({ r, t }) => (t.components.length || t.relations.length || t.strategyGates.length || t.flows.some((f) => f.linked) ? '있음' : r.status === 'active' ? '없음' : '') },
    ]),
    decisionSheet(model, decisions),
  ];
}
