'use client';
import { useEffect, useState } from 'react';
import { api } from '@the-besir/web/client';
import { Icon, toast } from '@the-besir/ui';
export function Logos() {
  const [saved, set] = useState<string[]>([]),
    [busy, lock] = useState(false),
    [rev, bump] = useState(0);
  useEffect(() => {
    api<string[]>('home/logo')
      .then(set)
      .catch((e) => toast(e.message));
  }, []);
  async function update(shape: string, file?: File) {
    if (
      !file &&
      !confirm('회사 로고를 삭제할까요? 다른 로고가 있으면 대신 보여요.')
    )
      return;
    lock(true);
    try {
      if (file) {
        if (
          file.size > 2097152 ||
          !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)
        )
          throw Error('2MB 이하 PNG, JPG, WebP 파일을 선택해 주세요.');
        const image = await createImageBitmap(file);
        image.close();
        if (
          !confirm('회사의 모든 고객 페이지와 문의 폼에 이 로고를 적용할까요?')
        )
          return;
        const result = await fetch('/api/home/logo/' + shape, {
          method: 'PUT',
          headers: { 'content-type': 'application/octet-stream' },
          body: file,
        });
        if (!result.ok) throw Error('로고를 올리지 못했어요.');
        set(await result.json());
      } else
        set(await api<string[]>('home/logo/' + shape, { method: 'DELETE' }));
      bump((x) => x + 1);
      toast('회사 로고 설정을 저장했어요.');
    } catch (e) {
      toast((e as Error).message);
    } finally {
      lock(false);
    }
  }
  return (
    <details className="card lk-cs-tip">
      <summary>
        <Icon name="chevR" size={16} />
        회사 로고 관리
      </summary>
      <p>
        회사의 모든 고객 페이지와 상담 문의 폼에 적용돼요. 한 종류만 등록하면 두
        곳에 함께 사용해요.
      </p>
      {['square', 'wide'].map((shape) => (
        <div className="lk-line" key={shape}>
          <b>
            {shape === 'square' ? '정사각형 · 고객 페이지' : '가로형 · 문의 폼'}
          </b>
          <img
            alt="로고 미리보기"
            src={
              saved.length
                ? '/api/home/logo/' + shape + '?v=' + rev
                : '/logo.png'
            }
            style={{ objectFit: 'contain', maxWidth: 130, height: 54 }}
          />
          <label className="btn">
            {saved.includes(shape) ? '교체' : '등록'}
            <input
              type="file"
              hidden
              disabled={busy}
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void update(shape, f);
              }}
            />
          </label>
          {saved.includes(shape) && (
            <button
              disabled={busy}
              className="btn"
              onClick={() => update(shape)}
            >
              삭제
            </button>
          )}
        </div>
      ))}
      <p className="sm mut">PNG · JPG · WebP, 파일당 최대 2MB</p>
    </details>
  );
}
