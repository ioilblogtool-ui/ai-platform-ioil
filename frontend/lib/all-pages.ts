type Page<T> = { data: T[] | null; total?: number | null };

/**
 * 나눠서 주는 목록을 끝까지 받아 하나로 합친다.
 * 받는 사이에 순서가 바뀌면 같은 항목이 두 번 올 수 있어 id로 한 번만 남긴다.
 */
export async function loadAllPages<T extends { id: string }>(
  fetchPage: (range: { limit: number; offset: number }) => Promise<Page<T>>,
  pageSize = 200,
): Promise<T[]> {
  const byId = new Map<string, T>();
  let offset = 0;
  for (;;) {
    const { data, total } = await fetchPage({ limit: pageSize, offset });
    const rows = data ?? [];
    rows.forEach((row) => { if (!byId.has(row.id)) byId.set(row.id, row); });
    offset += rows.length;
    // total이 없으면 덜 찬 묶음을 마지막으로 본다
    if (rows.length === 0 || (total == null ? rows.length < pageSize : offset >= total)) return [...byId.values()];
  }
}
