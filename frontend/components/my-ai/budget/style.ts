import type { CSSProperties } from 'react';

/** 가계부 목표·예산 카드의 공통 모양 */
export const st: Record<string, CSSProperties> = {
  card:   { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: 16, marginBottom: 14, minWidth: 0 },
  head:   { fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  label:  { fontSize: 12, color: 'var(--text-muted)', marginBottom: 4 },
  value:  { fontSize: 18, fontWeight: 600, color: 'var(--text)' },
  note:   { fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.6 },
  legend: { display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 12, fontWeight: 400, color: 'var(--text-muted)' },
  track:  { height: 8, background: 'var(--surface-raised)', borderRadius: 4, overflow: 'hidden' },
  scroll: { overflowX: 'auto' },
  error:  { fontSize: 12, color: 'var(--danger)' },
};
