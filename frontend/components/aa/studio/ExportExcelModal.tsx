'use client';

// 설계 목록을 Excel 한 파일(시트 5개)로 내려받는다. 브라우저에서 만들고 서버로 보내지 않는다.
// 지금 편집 중인 설계(저장 전 포함)를 그대로 쓴다. 내용은 lib/aa/inventory.ts, 파일은 lib/aa/xlsx.ts.
import { useEffect, useMemo, useState } from 'react';
import Button from '@/components/Button';
import type { ArchitectureModel } from '@/lib/aa/architecture-types';
import { exportFilename } from '@/lib/aa/diagram-export';
import { download } from '@/lib/aa/download';
import { inventorySheets } from '@/lib/aa/inventory';
import { useStudio } from '@/lib/aa/studio-store';
import { buildXlsx } from '@/lib/aa/xlsx';

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const HINT: Record<string, string> = {
  '기술 목록': '모든 컴포넌트와 유형·기술·그려진 곳',
  '서버 사양': 'VM·EC2·워커 노드·DB·K8s 워크로드의 대수와 CPU·메모리',
  '인터페이스': '호출·의존 관계와 프로토콜·timeout·인증',
  '요구사항 추적': '요구사항마다 연결한 컴포넌트·관계·흐름·결정',
  '결정 기록': '배경·비교한 대안·결정·결과',
};
const reload = () => Promise.all([useStudio.getState().loadRequirements(), useStudio.getState().loadDecisions()]);
const muted: React.CSSProperties = { fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.6 };

export default function ExportExcelModal({ model, onClose }: { model: ArchitectureModel; onClose: () => void }) {
  const { projectName, registry, requirements, requirementsError, decisions, decisionsError } = useStudio();
  const [loaded, setLoaded] = useState(false);
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null);

  // 요구사항과 결정 기록은 다른 화면에서 바뀌므로 열 때마다 다시 읽는다
  useEffect(() => {
    let alive = true;
    void reload().then(() => { if (alive) setLoaded(true); });
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const failed = requirementsError || decisionsError;
  const ready = loaded && !failed;
  const sheets = useMemo(() => inventorySheets(model, ready ? requirements : [], registry, ready ? decisions : []), [model, ready, requirements, registry, decisions]);

  function run() {
    try {
      const filename = exportFilename([projectName, '설계 목록'], 'xlsx');
      download(new Blob([buildXlsx(sheets)], { type: XLSX_TYPE }), filename);
      setMessage({ text: `${filename} 파일을 내려받았습니다.`, failed: false });
    } catch {
      setMessage({ text: '파일을 만들지 못했습니다. 다시 시도해 주세요.', failed: true });
    }
  }

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'var(--overlay)', display: 'grid', placeItems: 'center', zIndex: 50 }}>
      <div role="dialog" aria-modal="true" aria-label="Excel 내보내기" data-testid="aa-excel-dialog" onClick={(e) => e.stopPropagation()}
        style={{ width: 'min(560px, 94vw)', maxHeight: '90vh', display: 'flex', flexDirection: 'column', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, color: 'var(--text)', fontSize: 13 }}>
        <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center' }}>
          <b style={{ flex: 1, fontSize: 16 }}>Excel 내보내기</b>
          <Button variant="ghost" onClick={onClose} autoFocus>닫기</Button>
        </div>
        <div style={{ padding: 20, overflowY: 'auto', display: 'grid', gap: 14 }}>
          <div style={muted}>지금 설계에 적힌 값으로 시트 5개를 만듭니다. 적지 않은 값은 빈칸으로 두고, 사양만 있고 대수가 없으면 1대로 봅니다.</div>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 12 }}>
            {sheets.map((s) => (
              <li key={s.name} data-testid="aa-excel-sheet" style={{ display: 'flex', gap: 12, alignItems: 'baseline' }}>
                <span style={{ flex: 1, minWidth: 0 }}><b style={{ fontWeight: 600 }}>{s.name}</b><br /><span style={muted}>{HINT[s.name]}</span></span>
                <span style={{ flexShrink: 0 }}>{(s.name === '요구사항 추적' || s.name === '결정 기록') && !ready ? '–' : `${s.rows.length.toLocaleString()}행`}</span>
              </li>
            ))}
          </ul>
          {loaded && failed && <div role="alert" style={{ fontSize: 12, color: 'var(--danger)' }}>
            {requirementsError ? '요구사항을' : '결정 기록을'} 불러오지 못해 아직 내려받을 수 없습니다. <button type="button" className="ui-link" onClick={() => void reload()}>다시 시도</button>
          </div>}
        </div>
        <div style={{ padding: '12px 20px', borderTop: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 10 }}>
          <span role={message?.failed ? 'alert' : 'status'} data-testid="aa-excel-message" style={{ ...muted, flex: 1, minWidth: 0, overflowWrap: 'anywhere', ...(message?.failed ? { color: 'var(--warning)' } : {}) }}>
            {message?.text ?? '파일은 이 브라우저에서 만들고 서버로 보내지 않습니다.'}
          </span>
          <Button variant="primary" onClick={run} disabled={!ready} data-testid="aa-excel-download">{loaded ? '내려받기' : '불러오는 중…'}</Button>
        </div>
      </div>
    </div>
  );
}
