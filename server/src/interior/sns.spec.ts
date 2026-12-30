import { snsCaptionFor } from '@the-besir/shared';
import { igImageArgs, videoCompressArgs } from './sns-media';
import { aggregateStatus, checkTags, pickJson, tagCount } from './sns.service';

describe('인스타 · 스레드', () => {
  it('채널별 본문: 해시태그를 붙이고 스토리는 비우고 스레드는 500자', () => {
    expect(
      snsCaptionFor('ig', ' 시공 기록 ', ['완주인테리어', '#리모델링']),
    ).toBe('시공 기록\n\n#완주인테리어 #리모델링');
    expect(snsCaptionFor('story', '글', ['태그'])).toBe('');
    expect(snsCaptionFor('th', 'a'.repeat(600), [])).toHaveLength(500);
  });

  it('게시 결과: 다 올라가야 done, 일부면 partial, 건너뜀도 실패로 본다', () => {
    expect(aggregateStatus([{ status: 'done' }, { status: 'done' }])).toBe(
      'done',
    );
    expect(aggregateStatus([{ status: 'done' }, { status: 'skipped' }])).toBe(
      'partial',
    );
    expect(aggregateStatus([{ status: 'failed' }, { status: 'skipped' }])).toBe(
      'failed',
    );
  });

  it('AI 답에서 JSON 꺼내기', () => {
    expect(pickJson('```json\n[{"caption":"a"}]\n```')).toEqual([
      { caption: 'a' },
    ]);
    expect(pickJson('여기요: {"a":1} 끝')).toEqual({ a: 1 });
    expect(pickJson('없음')).toBeNull();
  });

  it('ffmpeg 인자: 영상은 mp4 faststart, 인스타 피드 사진은 비율 맞춰 자르기', () => {
    expect(videoCompressArgs('s', 'o.mp4')).toEqual(
      expect.arrayContaining(['libx264', '+faststart', 'o.mp4']),
    );
    expect(igImageArgs('s', 'o.jpg').join(' ')).toContain('ih*1.91');
    expect(igImageArgs('s', 'o.jpg', false).join(' ')).not.toContain('crop');
  });
});

describe('해시태그 5개 제한', () => {
  it('캡션 속 해시태그까지 세서 인스타(피드 · 릴스)는 5개를 넘으면 막는다', () => {
    expect(tagCount('좋아요 #a 번호#1')).toBe(1);
    expect(() =>
      checkTags(['ig'], '본문', ['a', 'b', 'c', 'd', 'e']),
    ).not.toThrow();
    expect(() =>
      checkTags(['reel'], '본문 #f', ['a', 'b', 'c', 'd', 'e']),
    ).toThrow(/5개까지/);
    expect(() =>
      checkTags(['th', 'story'], '#f #g', ['a', 'b', 'c', 'd', 'e']),
    ).not.toThrow();
  });
});
