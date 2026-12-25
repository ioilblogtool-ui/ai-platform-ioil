// ELK를 Web Worker에서 돌린다. 정렬을 처음 누를 때만 불러온다 (약 1.6MB, 압축 0.5MB).
import type { ElkNode } from './auto-layout';

const TIMEOUT_MS = 20_000;
let engine: { layout: (graph: ElkNode) => Promise<ElkNode>; terminateWorker: () => void } | null = null;

async function load() {
  if (engine) return engine;
  const { default: ELK } = await import('elkjs/lib/elk-api.js');
  engine = new ELK({ workerFactory: () => new Worker(new URL('elkjs/lib/elk-worker.min.js', import.meta.url)) }) as unknown as NonNullable<typeof engine>;
  return engine;
}

export async function runElk(graph: ElkNode): Promise<ElkNode> {
  const elk = await load();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      elk.layout(graph),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('layout timeout')), TIMEOUT_MS); }),
    ]);
  } catch (error) {
    // 멈췄거나 망가진 Worker는 버리고 다음에 새로 만든다
    elk.terminateWorker();
    engine = null;
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
