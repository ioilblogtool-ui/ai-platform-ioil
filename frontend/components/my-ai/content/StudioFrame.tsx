'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LoadError } from '@/components/Card';
import Icon from '@/components/Icon';
import { useStudio } from './StudioContext';

const ROOT = '/my-ai/content';
const TABS = [
  { path: ROOT, label: '대시보드' }, { path: `${ROOT}/discovery`, label: '트렌드 발굴' },
  { path: `${ROOT}/ideas`, label: '소재함' }, { path: `${ROOT}/brands`, label: '브랜드' },
];

/** 제목·브랜드 고르기·탭. 브랜드가 없으면 어느 탭에서든 먼저 만들게 한다 */
export default function StudioFrame({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { data, error, notice, brand, load, selectBrand, collect } = useStudio();
  const onBrands = pathname === `${ROOT}/brands`;

  return (
    <div>
      <div className="ui-head" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, marginBottom: 12 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 20, lineHeight: '28px', fontWeight: 600 }}>콘텐츠 스튜디오</h1>
          <p style={{ margin: 0, fontSize: 12, lineHeight: '18px', color: 'var(--text-muted)' }}>채널에 올릴 소재를 찾고 고릅니다</p>
        </div>
        {brand && (
          <div style={{ display: 'flex', gap: 8 }}>
            {data!.brands.length > 1 && (
              <select className="ui-input" aria-label="브랜드 고르기" value={brand.id} onChange={(e) => selectBrand(e.target.value)} style={{ width: 180 }}>
                {data!.brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            )}
            <button type="button" className="ui-btn ui-btn-primary" onClick={collect} disabled={brand.running} aria-busy={brand.running}>
              <span className={brand.running ? 'ui-spin' : undefined} style={{ display: 'inline-flex' }}><Icon name="refresh" /></span> {brand.running ? '모으는 중' : '지금 모으기'}
            </button>
          </div>
        )}
      </div>

      <nav aria-label="콘텐츠 스튜디오 메뉴" style={{ display: 'flex', overflowX: 'auto', height: 44, marginBottom: 16, borderBottom: '1px solid var(--border)' }}>
        {TABS.map((t) => <Link key={t.path} href={t.path} className="ui-tab" aria-current={pathname === t.path ? 'page' : undefined}>{t.label}</Link>)}
      </nav>

      <div aria-live="polite">
        {notice && <p style={{ margin: '0 0 12px', fontSize: 13, color: 'var(--danger)' }}><Icon name="alert" /> {notice}</p>}
        {data && error && <p style={{ margin: '0 0 12px', fontSize: 13, color: 'var(--danger)' }}><Icon name="alert" /> 새 내용을 불러오지 못했습니다. {error}</p>}
      </div>

      {!data && (error ? <LoadError what="콘텐츠 스튜디오를" message={error} onRetry={load} /> : <p style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}>불러오는 중...</p>)}
      {data && !brand && !onBrands && (
        <div style={{ padding: 40, textAlign: 'center', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12 }}>
          <p style={{ margin: '0 0 16px', color: 'var(--text-secondary)' }}>운영할 브랜드를 먼저 만들어 주세요. 브랜드마다 찾을 말과 소재함이 따로 있습니다.</p>
          <Link href={`${ROOT}/brands`} className="ui-btn ui-btn-primary"><Icon name="plus" /> 브랜드 만들기</Link>
        </div>
      )}
      {data && (brand || onBrands) && children}
    </div>
  );
}

export const panel: React.CSSProperties = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12 };
export const muted: React.CSSProperties = { fontSize: 12, lineHeight: '18px', color: 'var(--text-muted)' };
export const field: React.CSSProperties = { display: 'block', fontSize: 12, fontWeight: 500, color: 'var(--text-secondary)', marginBottom: 6 };
