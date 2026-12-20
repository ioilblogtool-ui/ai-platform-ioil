// AI Platform 로고. 글자색(currentColor)을 따르므로 다크·라이트 어디서나 쓴다.
export function BrandMark({ size = 20 }: { size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 20 20" fill="currentColor" style={{ flex: 'none', display: 'block' }}>
      <rect x="1" y="2" width="18" height="4" />
      <rect x="1" y="8" width="12" height="4" />
      <rect x="1" y="14" width="6" height="4" />
    </svg>
  );
}

export default function Brand() {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, whiteSpace: 'nowrap', fontSize: 14, lineHeight: '22px', fontWeight: 600 }}>
      <BrandMark />
      AI Platform
    </div>
  );
}
