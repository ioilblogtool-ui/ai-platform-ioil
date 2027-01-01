'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Icon from '@/components/Icon';
import { createStudioBrand, deleteStudioBrand, updateStudioBrand } from '@/lib/api';
import { useStudio } from '@/components/my-ai/content/StudioContext';
import { field, muted, panel } from '@/components/my-ai/content/StudioFrame';
import { CHANNEL_STATUS_LABEL, PLATFORM_LABEL, STAGE_LABEL, splitList, type Brand, type BrandInput, type Channel, type StudioData } from '@/lib/my-ai/studio';

const options = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>);

export default function BrandsPage() {
  const { data, brand } = useStudio();
  const [adding, setAdding] = useState(false);
  if (!data) return null;
  const target = adding ? null : brand;
  return (
    <div>
      {brand && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 12 }}>
          <button type="button" className="ui-btn" onClick={() => setAdding(!adding)}>{adding ? '취소' : <><Icon name="plus" /> 새 브랜드</>}</button>
        </div>
      )}
      <BrandForm key={target?.id ?? 'new'} brand={target} defaults={data.defaults} onCreated={() => setAdding(false)} />
    </div>
  );
}

const toForm = (b: Brand | null, defaults: StudioData['defaults']) => ({
  name: b?.name ?? '', tagline: b?.tagline ?? '', stage: b?.stage ?? 'preparing', rules: b?.rules ?? '', channels: b?.channels ?? [],
  youtube: b?.youtube ?? defaults.youtube, auto_collect: b?.auto_collect ?? true,
  // 입력하는 동안에는 적은 글자 그대로 둔다 (쉼표를 치는 순간 지워지지 않게)
  colors: (b?.colors ?? []).join(', '), keywords: (b?.keywords ?? defaults.keywords).join(', '),
});

function BrandForm({ brand, defaults, onCreated }: { brand: Brand | null; defaults: StudioData['defaults']; onCreated: () => void }) {
  const router = useRouter();
  const { load, selectBrand } = useStudio();
  const [form, setForm] = useState(() => toForm(brand, defaults));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; failed?: boolean } | null>(null);
  const set = (patch: Partial<typeof form>) => { setMessage(null); setForm({ ...form, ...patch }); };
  const setChannel = (i: number, patch: Partial<Channel>) => set({ channels: form.channels.map((c, n) => (n === i ? { ...c, ...patch } : c)) });
  const setYoutube = (i: number, patch: { name?: string; id?: string }) => set({ youtube: form.youtube.map((c, n) => (n === i ? { ...c, ...patch } : c)) });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMessage(null);
    const input: BrandInput = { ...form, colors: splitList(form.colors), keywords: splitList(form.keywords) };
    try {
      if (brand) {
        const { data } = await updateStudioBrand(brand.id, input);
        await load();
        setForm(toForm(data, defaults));
        setMessage({ text: '저장했습니다. 찾을 말은 다음 수집부터 씁니다.' });
      } else {
        const { data } = await createStudioBrand(input);
        await load();
        selectBrand(data.id);
        onCreated();
        router.push('/my-ai/content');
      }
    } catch (err) { setMessage({ text: (err as Error).message, failed: true }); }
    finally { setBusy(false); }
  }

  async function remove() {
    if (!brand || !window.confirm(`'${brand.name}' 브랜드를 지울까요? 이 브랜드의 소재도 모두 지워지고 되돌릴 수 없습니다.`)) return;
    setBusy(true);
    try { await deleteStudioBrand(brand.id); await load(); }
    catch (err) { setMessage({ text: (err as Error).message, failed: true }); setBusy(false); }
  }

  return (
    <form onSubmit={save} aria-label={brand ? '브랜드 고치기' : '새 브랜드'} style={{ display: 'grid', gap: 12 }}>
      <section style={card}>
        <h2 style={h2}>{brand ? '기본' : '새 브랜드'}</h2>
        <div className="ui-cols-2" style={{ gap: 12 }}>
          <label><span style={field}>이름</span><input className="ui-input" required maxLength={40} value={form.name} onChange={(e) => set({ name: e.target.value })} /></label>
          <label><span style={field}>단계</span><select className="ui-input" value={form.stage} onChange={(e) => set({ stage: e.target.value as Brand['stage'] })}>{options(STAGE_LABEL)}</select></label>
        </div>
        <label><span style={field}>소개</span><input className="ui-input" maxLength={100} value={form.tagline} onChange={(e) => set({ tagline: e.target.value })} /></label>
        <label><span style={field}>색</span><input className="ui-input" placeholder="#F5F4EE, #181818" value={form.colors} onChange={(e) => set({ colors: e.target.value })} /></label>
        <label><span style={field}>제작 규칙</span><textarea className="ui-input" rows={5} maxLength={2000} placeholder="영상 길이, 말투, 하지 않을 것" value={form.rules} onChange={(e) => set({ rules: e.target.value })} style={{ height: 'auto', padding: '8px 12px', resize: 'vertical' }} /></label>
      </section>

      <section style={card}>
        <h2 style={h2}>올리는 채널</h2>
        {form.channels.map((c, i) => (
          <div key={i} className="ui-form-row" style={row}>
            <select className="ui-input" aria-label="채널 종류" value={c.platform} onChange={(e) => setChannel(i, { platform: e.target.value as Channel['platform'] })} style={{ width: 130 }}>{options(PLATFORM_LABEL)}</select>
            <input className="ui-input" aria-label="채널 이름" placeholder="이름" maxLength={60} value={c.name} onChange={(e) => setChannel(i, { name: e.target.value })} style={{ width: 170 }} />
            <input className="ui-input ui-wide" aria-label="채널 주소" type="url" placeholder="https://" maxLength={300} value={c.url} onChange={(e) => setChannel(i, { url: e.target.value })} style={{ flex: 1, width: 'auto', minWidth: 0 }} />
            <select className="ui-input" aria-label="채널 상태" value={c.status} onChange={(e) => setChannel(i, { status: e.target.value as Channel['status'] })} style={{ width: 110 }}>{options(CHANNEL_STATUS_LABEL)}</select>
            <button type="button" className="ui-btn ui-btn-ghost ui-btn-icon" aria-label={`${c.name || PLATFORM_LABEL[c.platform]} 채널 빼기`} onClick={() => set({ channels: form.channels.filter((_, n) => n !== i) })}><Icon name="x" /></button>
          </div>
        ))}
        <div><button type="button" className="ui-btn ui-btn-sm" disabled={form.channels.length >= 10} onClick={() => set({ channels: [...form.channels, { platform: 'youtube', name: '', url: '', status: 'preparing' }] })}><Icon name="plus" /> 채널 추가</button></div>
      </section>

      <section style={card}>
        <h2 style={h2}>소재 수집</h2>
        <p style={{ ...muted, margin: 0 }}>GitHub, Hugging Face, Show HN과 해외 AI 매체의 새 글에서 제목·링크·인기 숫자만 모읍니다.</p>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}><input type="checkbox" checked={form.auto_collect} onChange={(e) => set({ auto_collect: e.target.checked })} /> 매일 07:50에 자동으로 모으기</label>
        <label><span style={field}>Show HN에서 찾을 말 (쉼표로 나눔, 10개까지)</span><input className="ui-input" value={form.keywords} onChange={(e) => set({ keywords: e.target.value })} /></label>
        <div>
          <span style={field}>새 영상을 볼 유튜브 채널 (15개까지)</span>
          {form.youtube.map((c, i) => (
            <div key={i} className="ui-form-row" style={{ ...row, marginBottom: 8 }}>
              <input className="ui-input" aria-label="유튜브 채널 이름" placeholder="이름" maxLength={40} value={c.name} onChange={(e) => setYoutube(i, { name: e.target.value })} style={{ width: 200 }} />
              <input className="ui-input ui-wide" aria-label={`${c.name || '유튜브'} 채널 ID`} placeholder="UC로 시작하는 채널 ID" maxLength={24} value={c.id} onChange={(e) => setYoutube(i, { id: e.target.value })} style={{ flex: 1, width: 'auto', minWidth: 0 }} />
              <button type="button" className="ui-btn ui-btn-ghost ui-btn-icon" aria-label={`${c.name || '유튜브 채널'} 빼기`} onClick={() => set({ youtube: form.youtube.filter((_, n) => n !== i) })}><Icon name="x" /></button>
            </div>
          ))}
          <button type="button" className="ui-btn ui-btn-sm" disabled={form.youtube.length >= 15} onClick={() => set({ youtube: [...form.youtube, { name: '', id: '' }] })}><Icon name="plus" /> 유튜브 채널 추가</button>
        </div>
      </section>

      <div aria-live="polite">{message && <p style={{ margin: 0, fontSize: 13, color: message.failed ? 'var(--danger)' : 'var(--success)' }}><Icon name={message.failed ? 'alert' : 'check'} /> {message.text}</p>}</div>
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="submit" className="ui-btn ui-btn-primary" disabled={busy} aria-busy={busy}>{busy ? '저장 중' : brand ? '저장' : '브랜드 만들기'}</button>
        {brand && <button type="button" className="ui-btn ui-btn-danger" style={{ marginLeft: 'auto' }} onClick={remove} disabled={busy}>브랜드 지우기</button>}
      </div>
    </form>
  );
}

const card: React.CSSProperties = { ...panel, padding: 20, display: 'grid', gap: 12 };
const h2: React.CSSProperties = { margin: 0, fontSize: 14, fontWeight: 600 };
const row: React.CSSProperties = { display: 'flex', gap: 8, alignItems: 'center' };
