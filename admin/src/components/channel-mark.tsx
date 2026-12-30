/** 플랫폼 로고: 더비서 라이트의 자동 답글과 같은 모양. 이름은 옆 글자가 읽어 주므로 장식으로 둔다(label 을 주면 읽힌다) */
export function ChannelMark({ ch, size = 28, label }: { ch: 'ig' | 'th' | 'nv'; size?: number; label?: string }) {
  const inner = Math.round(size * 0.68);
  const bg = ch === 'ig' ? 'linear-gradient(135deg,#feda75 0%,#fa7e1e 25%,#d62976 55%,#962fbf 80%,#4f5bd5 100%)' : ch === 'th' ? '#000' : '#03C75A';
  return (
    <span
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      style={{ display: 'inline-flex', flex: 'none', alignItems: 'center', justifyContent: 'center', width: size, height: size, borderRadius: size >= 24 ? 8 : 5, background: bg, color: '#fff', verticalAlign: 'middle' }}
    >
      <svg width={inner} height={inner} viewBox="0 0 24 24" fill={ch === 'nv' ? 'currentColor' : 'none'} stroke={ch === 'nv' ? 'none' : 'currentColor'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        {ch === 'nv' ? (
          <path d="M5 5h5l4.6 6.8V5H19v14h-5l-4.6-6.8V19H5z" />
        ) : ch === 'th' ? (
          <path d="M19 7.5c-1.333 -3 -3.667 -4.5 -7 -4.5c-5 0 -8 2.5 -8 9s3.5 9 8 9s7 -3 7 -5s-1 -5 -7 -5c-2.5 0 -3 1.25 -3 2.5c0 1.5 1 2.5 2.5 2.5c2.5 0 3.5 -1.5 3.5 -5s-2 -4 -3 -4s-1.833 .333 -2.5 1" />
        ) : (
          <>
            <path d="M3 7a4 4 0 0 1 4 -4h10a4 4 0 0 1 4 4v10a4 4 0 0 1 -4 4h-10a4 4 0 0 1 -4 -4l0 -10" />
            <path d="M8.5 12a3.5 3.5 0 1 0 7 0a3.5 3.5 0 0 0 -7 0" />
            <path d="M17 7v.01" />
          </>
        )}
      </svg>
    </span>
  );
}

/** 그림 파일로 두는 로고 (오늘의집 앱 아이콘 · 리틀리 파비콘). 이름은 옆 글자가 읽어 준다 */
export function BrandMark({ name, size = 28 }: { name: 'ohou' | 'litly'; size?: number }) {
  return (
    <img
      src={`/channel/${name}.png`}
      alt=""
      width={size}
      height={size}
      style={{ flex: 'none', boxSizing: 'border-box', borderRadius: size >= 24 ? 8 : 5, border: name === 'ohou' ? '1px solid var(--tb-line)' : 0, background: name === 'litly' ? '#ffc132' : '#fff' }}
    />
  );
}
