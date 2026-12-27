import {
  exportName,
  exportText,
  kstDay,
  kstTime,
  parseMentions,
  previewText,
} from './chat.util';

describe('chat util', () => {
  const people = [
    { id: 'a', name: '박실장' },
    { id: 'b', name: '박실장님' },
    { id: 'c', name: '최소장' },
  ];

  it('부른 사람: 긴 이름부터, 이름 뒤에 글자가 붙으면 안 잡는다', () => {
    expect(parseMentions('@박실장님 확인 부탁해요', people)).toEqual(['b']);
    expect(parseMentions('@박실장, @최소장 내일 봬요', people).sort()).toEqual([
      'a',
      'c',
    ]);
    expect(parseMentions('@최소장이 갈게요', people)).toEqual([]);
    expect(parseMentions('메일 abc@x.com', people)).toEqual([]);
  });

  it('미리보기: 글이 없으면 첨부 종류로', () => {
    expect(previewText('  안녕\n하세요 ', [])).toBe('안녕 하세요');
    expect(previewText('', [{ image: true }, { image: true }])).toBe(
      '사진 2장',
    );
    expect(previewText('', { count: 1, images: 0 })).toBe('파일 1개');
    expect(previewText('', { count: 3, images: 1 })).toBe('사진 · 파일 3개');
  });

  it('한국 시각', () => {
    const d = new Date('2026-12-22T00:12:00Z');
    expect(kstDay(d)).toBe('2026.12.22 (화)');
    expect(kstTime(d)).toBe('오전 9:12');
    expect(kstTime(new Date('2026-12-22T03:05:00Z'))).toBe('오후 12:05');
  });

  it('내보내기 글 · 파일 이름', () => {
    const now = new Date('2026-12-24T06:00:00Z');
    const t = exportText(
      '별빛 34평',
      [
        {
          at: new Date('2026-12-22T00:12:00Z'),
          name: '박실장',
          text: '철거 끝',
          files: ['a.png'],
          deleted: false,
          redacted: false,
          edited: true,
        },
        {
          at: new Date('2026-12-23T00:12:00Z'),
          name: null,
          text: '',
          files: [],
          deleted: false,
          redacted: true,
          edited: false,
        },
      ],
      now,
    ).split('\r\n');
    expect(t).toContain('[오전 9:12] 박실장: 철거 끝 [첨부: a.png] (수정됨)');
    expect(t).toContain('[오전 9:12] 이름 지움: (파기된 말이에요)');
    expect(t.filter((l) => l.startsWith('----------')).length).toBe(2);
    expect(exportName('A/B: 현장', now)).toBe('A B 현장-대화-20261224.txt');
  });
});
