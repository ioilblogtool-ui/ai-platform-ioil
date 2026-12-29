// 배치안의 단계와 근거: 서버와 같은 값, 바꾸기, 그림·이름·Excel·전환·점검에 나타나는 모습. 프로젝트 파일 읽기
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { BASES, BASIS_LABEL, STAGE_LABEL, STAGE_VIEW_KINDS, setBasis, setStage, withStage } from '../../lib/aa/basis.ts';
import { applyBulk } from '../../lib/aa/bulk-edit.ts';
import { fieldText, groupChanges } from '../../lib/aa/compare-format.ts';
import { designChecks } from '../../lib/aa/design-check.ts';
import { viewTitle } from '../../lib/aa/detail-views.ts';
import { buildScene } from '../../lib/aa/diagram-scene.ts';
import { relationText, toFlow } from '../../lib/aa/graph-mapper.ts';
import { inventorySheets } from '../../lib/aa/inventory.ts';
import { duplicateDeploymentView, relationSummary } from '../../lib/aa/model-ops.ts';
import { issuesOf, parseProjectFile, previewLine } from '../../lib/aa/project-file.ts';
import { defaultTransition } from '../../lib/aa/transition.ts';

const require = createRequire(import.meta.url);
const server = require('../../../backend/lib/aa/basis.js');
const registry = require('../../../backend/lib/aa/type-registry.json');
const { validateModel } = require('../../../backend/lib/aa/architecture-validator.js');

const comp = (id, type, layer = 'logical', extra = {}) => ({ id, type, layer, name: id.slice(4), properties: {}, requirementIds: [], decisionIds: [], ...extra });
const at = (componentId, x) => ({ id: `nd_${componentId}`, kind: 'component', componentId, position: { x, y: 0 } });
const model = () => ({
  schemaVersion: 1, flows: {},
  components: { cmp_api: comp('cmp_api', 'service'), cmp_db: comp('cmp_db', 'database'), cmp_run: comp('cmp_run', 'dep.process', 'deployment') },
  relations: { rel_a: { id: 'rel_a', type: 'calls', from: 'cmp_api', to: 'cmp_db', protocol: 'HTTPS', mode: 'sync', requirementIds: [] }, rel_r: { id: 'rel_r', type: 'realizes', from: 'cmp_run', to: 'cmp_api', requirementIds: [] } },
  views: [
    { id: 'view_logical', kind: 'logical', name: 'Logical', nodes: [at('cmp_api', 0), at('cmp_db', 400)], edges: [{ id: 'ed_a', relationId: 'rel_a' }] },
    { id: 'view_dep_a', kind: 'deployment', name: 'Deployment', variant: '한 대', nodes: [at('cmp_run', 0)], edges: [] },
  ],
});
const palette = new Proxy({}, { get: (_t, key) => (typeof key === 'string' ? '#112233' : undefined), has: () => true });

describe('단계와 근거', () => {
  it('값과 이름이 서버와 같다', () => {
    assert.deepEqual([STAGE_LABEL, BASIS_LABEL, [...STAGE_VIEW_KINDS]], [server.STAGE_LABEL, server.BASIS_LABEL, server.STAGE_VIEW_KINDS]);
    for (const view of [{}, { stage: 'asis' }, { stage: 'x' }]) assert.equal(withStage('안', view), server.withStage('안', view));
  });
  it('바꾼 결과를 서버가 받고, 비우면 칸이 사라진다. 같은 값이나 모르는 값이면 모델을 그대로 둔다', () => {
    const m = model();
    const next = setStage(setBasis(setBasis(m, 'components', 'cmp_api', 'check'), 'relations', 'rel_a', 'guess'), 'view_dep_a', 'asis');
    assert.deepEqual(validateModel(next).errors.filter((e) => e.rule === 'V21'), []);
    assert.deepEqual([next.components.cmp_api.basis, next.relations.rel_a.basis, next.views[1].stage], ['check', 'guess', 'asis']);
    assert.ok(!('basis' in setBasis(next, 'components', 'cmp_api', '').components.cmp_api) && !('stage' in setStage(next, 'view_dep_a', '').views[1]));
    for (const same of [setBasis(m, 'components', 'cmp_api', ''), setBasis(m, 'components', '없음', 'fact'), setBasis(m, 'components', 'cmp_api', 'toString'), setStage(m, 'view_logical', 'asis'), setStage(m, 'view_dep_a', 'x')]) assert.equal(same, m);
    assert.ok(!('basis' in m.components.cmp_api), '입력을 바꾸지 않는다');
  });
  it('이름에는 단계가 붙고, 복제한 배치안에는 옮기지 않는다', () => {
    const m = setStage(model(), 'view_dep_a', 'asis');
    assert.equal(viewTitle(m, m.views[1]), '한 대 (당시 이전)');
    let n = 0;
    const copy = duplicateDeploymentView(m, 'view_dep_a', '두 대', (kind) => `${kind}_${++n}`);
    assert.equal(copy.model.views.at(-1).variant, '두 대');
    assert.equal(copy.model.views.at(-1).stage, undefined);
  });
  it('그림에는 사실이 아닌 것만 표시하고 범례에 뜻을 적는다', () => {
    const mark = (basis) => setBasis(setBasis(model(), 'components', 'cmp_api', basis), 'relations', 'rel_a', basis);
    const scene = (m, view = 'view_logical') => buildScene(m, view, { palette, level: 'detail', registry });
    const texts = (s) => JSON.stringify(s);
    assert.match(texts(scene(mark('guess'))), /"text":"추정"/);
    assert.ok(scene(mark('check')).legend.some((l) => l.label.startsWith('확인 필요:')));
    assert.deepEqual(scene(mark('fact')), scene(model()));
    assert.ok(scene(setStage(model(), 'view_dep_a', 'proposal'), 'view_dep_a').legend.some((l) => l.label === '이 구성: 제안'));
    assert.equal(relationText(mark('guess').relations.rel_a), 'HTTPS · 추정');
    assert.equal(relationText(mark('fact').relations.rel_a), 'HTTPS');
    assert.match(relationSummary(mark('fact').relations.rel_a), /사실/);
    const { nodes } = toFlow(mark('check'), 'view_logical');
    assert.equal(nodes.find((x) => x.id === 'nd_cmp_api').data.basis, 'check');
    assert.equal(BASES.length, 3);
  });
  it('여러 개를 한 번에 바꾸고, 적지 않은 칸은 그대로 둔다', () => {
    const target = { componentIds: ['cmp_api', 'cmp_db'], relationIds: ['rel_a'] };
    const next = applyBulk(model(), registry, target, { basis: 'guess', relationBasis: 'check' });
    assert.deepEqual([next.components.cmp_api.basis, next.components.cmp_db.basis, next.relations.rel_a.basis, next.components.cmp_run.basis], ['guess', 'guess', 'check', undefined]);
  });
  it('Excel의 기술 목록과 인터페이스에 근거가 들어간다', () => {
    const m = setBasis(setBasis(model(), 'components', 'cmp_api', 'guess'), 'relations', 'rel_a', 'check');
    const text = JSON.stringify(inventorySheets(m, [], registry, []));
    assert.match(text, /근거/); assert.match(text, /추정/); assert.match(text, /확인 필요/);
  });
  it('버전 비교에 사람이 읽는 말로 나온다', () => {
    assert.equal(fieldText({ path: 'basis', before: 'guess', after: undefined }), '근거: 추정 → 적지 않음');
    const [group] = groupChanges([{ kind: 'view.stage', viewId: 'view_dep_a', before: null, after: 'tobe' }], [{ id: 'view_dep_a', kind: 'deployment', name: 'Deployment', variant: '한 대' }]);
    assert.match(JSON.stringify(group), /적지 않음 → 당시 이후/);
  });
  it('AS-IS/TO-BE의 처음 두 안은 적어 둔 단계를 이름보다 먼저 본다', () => {
    const plan = (key, label, stage) => ({ key, label, viewIds: [key], done: 1, ...(stage ? { stage } : {}) });
    const plans = [plan('a', '현재', 'proposal'), plan('b', '목표', 'asis'), plan('c', '무언가', 'tobe')];
    const pick = defaultTransition(plans);
    assert.deepEqual(Object.values(pick).slice(0, 2), ['b', 'c']);
    assert.deepEqual(Object.values(defaultTransition([plan('x', '현재'), plan('y', '목표')])).slice(0, 2), ['x', 'y']);
  });
  it('점검은 당시 구성에 남은 확인 필요만 알린다', () => {
    const ids = (m) => designChecks(m).filter((i) => i.rule === 'basis').map((i) => i.id);
    const m = setBasis(setBasis(model(), 'components', 'cmp_run', 'check'), 'relations', 'rel_a', 'check');
    assert.deepEqual(ids(m), [], '단계를 적지 않았으면 보지 않는다');
    assert.deepEqual(ids(setStage(m, 'view_dep_a', 'asis')), ['basis:cmp_run', 'basis:rel_a']);
    assert.deepEqual(ids(setStage(m, 'view_dep_a', 'proposal')), []);
  });
});

describe('프로젝트 파일 읽기', () => {
  it('JSON이 아니거나 너무 크면 이유를 알린다', () => {
    assert.deepEqual(parseProjectFile('\uFEFF{"a":1}'), { file: { a: 1 } });
    assert.match(parseProjectFile('안녕').error, /읽지 못했습니다/);
    assert.match(parseProjectFile(`"${'가'.repeat(1_400_000)}"`).error, /너무 큽니다/);
  });
  it('들어올 것을 세고, 서버가 알려 준 고칠 곳만 고른다', () => {
    const counts = { components: 2, relations: 0, views: 1, flows: 0, requirements: 3, decisions: 0 };
    assert.equal(previewLine({ counts }), '컴포넌트 2개 · 구성도 1개 · 요구사항 3개');
    assert.deepEqual(issuesOf([{ path: 'a', message: 'b' }, null, { path: 1 }]), [{ path: 'a', message: 'b' }]);
    assert.deepEqual(issuesOf({ limit: 1 }), []);
  });
});
