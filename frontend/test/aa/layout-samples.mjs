// 자동 정렬 검증용 가상 구성도. 같은 seed면 항상 같은 모델이 나온다.
export const VIEW = 'view_x';

export function rng(seed) {
  let a = seed;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export function builder(kind) {
  const model = { schemaVersion: 1, components: {}, relations: {}, views: [{ id: VIEW, kind, name: 'x', nodes: [], edges: [] }] };
  const view = model.views[0];
  let n = 0;
  return {
    model, view,
    add(id, type, parent, properties = {}, box = false) {
      model.components[`cmp_${id}`] = { id: `cmp_${id}`, type, layer: kind === 'aws' ? 'aws' : 'logical', name: id, properties, requirementIds: [], decisionIds: [] };
      // 처음 자리는 일부러 겹치게 둔다
      view.nodes.push({ id, kind: 'component', componentId: `cmp_${id}`, position: { x: (n % 7) * 30, y: (n % 5) * 25 }, ...(parent ? { parentId: parent } : {}), ...(box ? { width: 360, height: 240 } : {}) });
      n++;
      return id;
    },
    link(from, to, extra = {}) {
      const id = `rel_${Object.keys(model.relations).length}`;
      model.relations[id] = { id, type: 'calls', from: `cmp_${from}`, to: `cmp_${to}`, requirementIds: [], ...extra };
      view.edges.push({ id: `ed_${id}`, relationId: id });
    },
  };
}

/** Logical 구성도: 앞쪽에서 뒤쪽으로 흐르는 관계와 일부 되돌아오는 관계 */
export function logical(count, seed = 1) {
  const r = rng(seed), b = builder('logical');
  const ids = Array.from({ length: count }, (_, i) => b.add(`n${i}`, i % 6 === 5 ? 'database' : 'service', null, { runtime: 'Java 21', port: 8080 }));
  for (let i = 1; i < count; i++) b.link(ids[Math.floor(r() * Math.min(i, 12)) + Math.max(0, i - 12)], ids[i], { protocol: 'HTTPS', ...(i % 5 ? {} : { label: '요청 전달' }) });
  for (let i = 0; i < count / 6; i++) { const x = Math.floor(r() * count), y = Math.floor(r() * count); if (x !== y) b.link(ids[x], ids[y], { protocol: 'gRPC' }); }
  return b.model;
}

/** 계정 → VPC → AZ → 서브넷 → 자원 (상자 4겹). leaves는 자원 수의 어림값 */
export function aws(leaves, seed = 1, azCount = 2) {
  const r = rng(seed), b = builder('aws');
  b.add('onprem', 'aws.onprem', null, {}, true);
  b.add('user', 'aws.system', 'onprem'); b.add('admin', 'aws.system', 'onprem');
  b.add('net', 'aws.account', null, { purpose: 'network' }, true);
  b.add('dx', 'aws.dx', 'net', { bandwidth: '1 Gbps' }); b.add('tgw', 'aws.tgw', 'net');
  b.link('user', 'dx'); b.link('admin', 'dx'); b.link('dx', 'tgw');
  const accounts = Math.max(1, Math.round(leaves / 45));
  const per = Math.max(1, Math.round((leaves - 4 - accounts * 4) / accounts / azCount / 2));
  for (let a = 0; a < accounts; a++) {
    const acc = b.add(`acc${a}`, 'aws.account', null, { purpose: 'prod' }, true), vpc = b.add(`vpc${a}`, 'aws.vpc', acc, {}, true);
    const alb = b.add(`alb${a}`, 'aws.alb', vpc, { scheme: 'internal' }), eks = b.add(`eks${a}`, 'aws.eks', vpc, { version: '1.34' });
    const s3 = b.add(`s3${a}`, 'aws.s3', acc), ecr = b.add(`ecr${a}`, 'aws.ecr', acc);
    b.link('tgw', alb); b.link(alb, eks); b.link(ecr, eks);
    let firstDb = null;
    for (let z = 0; z < azCount; z++) {
      const az = b.add(`az${a}${z}`, 'aws.az', vpc, {}, true);
      const app = b.add(`app${a}${z}`, 'aws.subnet', az, { tier: 'private-app' }, true), db = b.add(`db${a}${z}`, 'aws.subnet', az, { tier: 'private-data' }, true);
      // 두 번째 AZ는 자원을 하나 덜 둔다 (AZ마다 구성이 다른 경우)
      const apps = Array.from({ length: Math.max(1, per - (z ? 1 : 0)) }, (_, i) => b.add(`w${a}${z}_${i}`, i % 3 === 2 ? 'aws.ec2' : 'aws.nodegroup', app, { instanceType: 'm6i.xlarge', count: 2 }));
      const dbs = Array.from({ length: per }, (_, i) => b.add(`r${a}${z}_${i}`, 'aws.rds', db, { engine: 'PostgreSQL', role: z ? 'standby' : 'primary' }));
      apps.forEach((w, i) => { b.link(i ? apps[Math.floor(r() * i)] : eks, w); b.link(w, dbs[Math.floor(r() * dbs.length)], { protocol: 'JDBC' }); });
      b.link(apps[0], s3);
      if (firstDb) b.link(firstDb, dbs[0], { label: '복제' }); else firstDb = dbs[0];
    }
  }
  return b.model;
}
