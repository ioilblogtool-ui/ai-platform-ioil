// Ctrl+K 찾기: 모든 View의 컴포넌트·관계·메모, View, API Flow, 화면 기능을 한 목록으로 만들고 거른다.
import type { ArchitectureModel, TypeRegistry, View, ViewKind, ViewNode } from './architecture-types';
import { isDetailView, viewTitle } from './detail-views.ts';

export type QuickKind = 'component' | 'view' | 'flow' | 'action' | 'relation' | 'note';
export type QuickTarget =
  | { type: 'node'; viewId: string; nodeId: string }
  | { type: 'relation'; relationId: string }
  | { type: 'view'; viewId: string }
  | { type: 'flow'; flowId: string }
  | { type: 'action'; id: string };
export type QuickItem = { key: string; kind: QuickKind; label: string; hint: string; /** 이름 말고 함께 찾을 글자 */ words: string; here?: boolean; componentType?: string; target: QuickTarget };
export type QuickAction = { id: string; label: string; hint?: string; words?: string };

export const QUICK_LABEL: Record<QuickKind, string> = { component: '컴포넌트', view: '화면', flow: 'API Flow', action: '기능', relation: '연결', note: '메모' };
export const QUICK_LIMIT = 40;
const ORDER: QuickKind[] = ['component', 'view', 'flow', 'action', 'relation', 'note'];
const KIND_LABEL: Partial<Record<ViewKind, string>> = { deployment: 'Deployment', aws: 'AWS', kubernetes: 'K8s' };

/** 목록에서 어느 화면인지 알 수 있는 이름 */
export function viewLabel(model: ArchitectureModel, view: View): string {
  if (view.kind === 'logical') return isDetailView(view) ? viewTitle(model, view) : 'Logical';
  return [KIND_LABEL[view.kind], viewTitle(model, view)].filter(Boolean).join(' · ');
}

const oneLine = (text: string, max = 60) => { const t = text.replace(/\s+/g, ' ').trim(); return t.length > max ? `${t.slice(0, max - 1)}…` : t; };

export function quickItems(model: ArchitectureModel, viewId: string, { registry = null, actions = [], infra = true }: { registry?: TypeRegistry | null; actions?: QuickAction[]; infra?: boolean } = {}): QuickItem[] {
  const items: QuickItem[] = [];
  const shown = model.views.filter((v) => infra || (v.kind !== 'aws' && v.kind !== 'kubernetes'));
  // 여러 View에 있는 관계는 한 번만. 지금 View에 있으면 그것을 쓴다 (store의 focusRelation과 같은 순서)
  const views = [...shown.filter((v) => v.id === viewId), ...shown.filter((v) => v.id !== viewId)];
  const seen = new Set<string>();
  for (const view of views) {
    const place = viewLabel(model, view), here = view.id === viewId;
    items.push({ key: `v:${view.id}`, kind: 'view', label: place, hint: here ? '지금 화면' : '화면 열기', words: view.name, here, target: { type: 'view', viewId: view.id } });
    // 이름이 같은 노드를 구별하도록 담고 있는 상자 이름을 붙인다
    const byId = new Map(view.nodes.map((n) => [n.id, n]));
    const boxOf = (node?: ViewNode) => { const p = node?.parentId ? byId.get(node.parentId) : undefined; return p && (p.componentId ? model.components[p.componentId]?.name : p.label); };
    for (const node of view.nodes) {
      const target: QuickTarget = { type: 'node', viewId: view.id, nodeId: node.id };
      const c = node.componentId ? model.components[node.componentId] : undefined;
      if (c) {
        const def = registry?.types[c.type];
        items.push({
          key: `n:${view.id}:${node.id}`, kind: 'component', label: c.name, componentType: c.type, here,
          hint: [def?.label ?? c.type, c.technology && oneLine(c.technology, 40), place, boxOf(node)].filter(Boolean).join(' · '),
          words: [c.type, def?.label, ...(def?.aliases ?? []), c.technology, place, ...(c.tags ?? [])].filter(Boolean).join(' '), target,
        });
      } else if (node.label || node.text) {
        items.push({ key: `n:${view.id}:${node.id}`, kind: 'note', label: oneLine(node.label || node.text!), hint: `${node.kind === 'group' ? 'Boundary' : '메모'} · ${place}`, words: node.text ?? '', here, target });
      }
    }
    for (const edge of view.edges) {
      const r = model.relations[edge.relationId];
      if (!r || seen.has(r.id)) continue;
      seen.add(r.id);
      items.push({
        key: `r:${r.id}`, kind: 'relation', label: `${model.components[r.from]?.name ?? '?'} → ${model.components[r.to]?.name ?? '?'}`, here,
        hint: [r.label && oneLine(r.label, 40), r.protocol, place, boxOf(view.nodes.find((n) => n.componentId === r.to))].filter(Boolean).join(' · '), words: [r.label, r.protocol, r.type].filter(Boolean).join(' '),
        target: { type: 'relation', relationId: r.id },
      });
    }
  }
  for (const f of Object.values(model.flows ?? {})) {
    const endpoint = f.endpoint ? `${f.endpoint.method} ${f.endpoint.path}` : '';
    items.push({ key: `f:${f.id}`, kind: 'flow', label: f.name, hint: ['API Flow', endpoint].filter(Boolean).join(' · '), words: endpoint, target: { type: 'flow', flowId: f.id } });
  }
  for (const a of actions) items.push({ key: `a:${a.id}`, kind: 'action', label: a.label, hint: a.hint ?? '기능', words: a.words ?? '', target: { type: 'action', id: a.id } });
  return items;
}

const plain = (text: string) => text.toLowerCase().normalize('NFC');
const tight = (text: string) => plain(text).replace(/\s+/g, '');

/** 낮을수록 앞. 맞지 않으면 null */
function rank(item: QuickItem, words: string[], whole: string): number | null {
  const label = tight(item.label);
  if (label === whole) return 0;
  if (label.startsWith(whole)) return 1;
  if (label.includes(whole)) return 2;
  if (words.every((w) => label.includes(w))) return 3;
  const all = `${label} ${plain(item.words)} ${plain(item.hint)}`;
  return words.every((w) => all.includes(w)) ? 4 : null;
}

/** 빈 검색어면 옮겨 갈 화면과 기능을 보인다. 띄어쓰기는 가리지 않고, 여러 단어는 모두 맞아야 한다 */
export function findQuick(items: QuickItem[], query: string, limit = QUICK_LIMIT): { items: QuickItem[]; total: number } {
  const words = plain(query).split(/\s+/).filter(Boolean);
  if (!words.length) {
    const start = items.filter((i) => (i.kind === 'view' && !i.here) || i.kind === 'flow' || i.kind === 'action');
    return { items: start.slice(0, limit), total: start.length };
  }
  const whole = tight(query);
  const hits = items.flatMap((item) => { const score = rank(item, words, whole); return score === null ? [] : [{ item, score }]; })
    .sort((a, b) => a.score - b.score || Number(b.item.here ?? false) - Number(a.item.here ?? false)
      || ORDER.indexOf(a.item.kind) - ORDER.indexOf(b.item.kind) || a.item.label.localeCompare(b.item.label, 'ko'));
  return { items: hits.slice(0, limit).map((h) => h.item), total: hits.length };
}
