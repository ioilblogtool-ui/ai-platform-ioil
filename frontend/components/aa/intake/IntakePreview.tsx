'use client';

// ② 읽은 글 확인 + 보내기 확인: 예상 비용, 외부 전송 동의, 민감정보 경고
import { useEffect, useState } from 'react';
import Button from '@/components/Button';
import Card, { CardTitle } from '@/components/Card';
import { AaApiError, analyzeIntake, getIntake } from '@/lib/aa/architecture-api';
import { ruleLabel } from '@/lib/aa/export-flow';
import type { IntakeDetail, IntakeScan } from '@/lib/aa/intake-types';

export default function IntakePreview({ detail, onStarted }: { detail: IntakeDetail; onStarted: () => void }) {
  const [text, setText] = useState<string | null>(null);
  const [loadError, setLoadError] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [scan, setScan] = useState<IntakeScan | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    getIntake(detail.id, { include: 'source' }).then((d) => active && setText(d.sourceText ?? ''))
      .catch(() => active && setLoadError('읽은 글을 불러오지 못했습니다. 새로고침해 주세요.'));
    return () => { active = false; };
  }, [detail.id]);

  async function start() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await analyzeIntake(detail.id, scan?.scanId);
      onStarted();
    } catch (e) {
      const found = e instanceof AaApiError && e.status === 422 ? (e.details as IntakeScan | null) : null;
      if (found?.issues) setScan(found);
      else setError(e instanceof Error ? e.message : '분석을 시작하지 못했습니다.');
      setBusy(false);
    }
  }

  const blocked = Boolean(scan && !scan.confirmable);
  return (
    <>
      <Card style={{ display: 'grid', gap: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
          <CardTitle>읽은 글</CardTitle>
          <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{detail.chars?.toLocaleString('ko-KR')}자</span>
        </div>
        <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>글이 빠졌거나 표가 심하게 섞였다면 버리고, 내용을 붙여넣는 방법으로 다시 넣어 주세요.</span>
        {loadError && <span role="alert" style={{ color: 'var(--danger)', fontSize: 13 }}>{loadError}</span>}
        <pre data-testid="aa-intake-text" tabIndex={0} aria-label="읽은 글" style={{
          margin: 0, maxHeight: 380, overflow: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', padding: 14, borderRadius: 8,
          background: 'var(--bg)', border: '1px solid var(--border)', font: '13px/1.6 var(--font-sans)',
        }}>{text ?? '불러오는 중…'}</pre>
      </Card>

      <Card style={{ display: 'grid', gap: 14 }}>
        <CardTitle>Claude로 분석하기</CardTitle>
        {detail.estimate && <span style={{ fontSize: 13 }}>예상 비용 약 ${detail.estimate.usd.toFixed(2)} <span style={{ color: 'var(--text-secondary)' }}>({detail.estimate.model}, 글자 수로 어림한 값)</span></span>}
        {scan && <div role="alert" data-testid="aa-intake-scan" style={{ display: 'grid', gap: 8, padding: 14, borderRadius: 8, border: `1px solid ${blocked ? 'var(--danger)' : 'var(--warning)'}`, fontSize: 13 }}>
          <b style={{ color: blocked ? 'var(--danger)' : 'var(--warning)' }}>{blocked ? '키·토큰으로 보이는 값이 있어 보낼 수 없습니다. 값을 지운 자료로 다시 넣어 주세요.' : '보내기 전에 확인해 주세요'}</b>
          <ul style={{ margin: 0, paddingLeft: 18, maxHeight: 160, overflow: 'auto', display: 'grid', gap: 4 }}>
            {scan.issues.map((x, i) => <li key={i}>{x.line}줄 · {ruleLabel(x.rule)} <span style={{ color: 'var(--text-secondary)' }}>{x.sample}</span></li>)}
          </ul>
          {!blocked && <span>이 내용이 외부(Claude API)로 나가도 되는 자료일 때만 계속하세요.</span>}
        </div>}
        <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 13, lineHeight: '20px' }}>
          <input type="checkbox" checked={agreed} disabled={busy || blocked} onChange={(e) => setAgreed(e.target.checked)} style={{ marginTop: 3 }} />
          <span>자료 전체를 Claude API(Anthropic)로 보내는 것에 동의합니다.</span>
        </label>
        {error && <div role="alert" style={{ color: 'var(--danger)', fontSize: 13 }}>{error}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <Button variant="primary" disabled={!agreed || busy || blocked} onClick={() => void start()}>{busy ? '시작하는 중…' : scan ? '확인했습니다. 분석 시작' : '분석 시작'}</Button>
        </div>
      </Card>
    </>
  );
}
