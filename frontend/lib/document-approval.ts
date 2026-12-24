/**
 * 문서 승인 순서: 고친 내용이 있으면 먼저 저장하고, 저장된 것만 승인한 뒤 상태 변경을 알린다.
 * 저장에 실패하면 승인하지 않는다 (예전 본문이 승인되고 편집 중이던 글이 사라진다).
 * 승인했으면 true.
 */
export async function approveAfterSave({ dirty, save, approve, announce }: {
  dirty: boolean;
  save: () => Promise<boolean>;
  approve: () => Promise<unknown>;
  announce: () => void;
}): Promise<boolean> {
  if (dirty && !(await save())) return false;
  await approve();
  announce();
  return true;
}
