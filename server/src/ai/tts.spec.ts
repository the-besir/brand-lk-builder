import { googleTiersFor, googleVoiceName, ttsChars } from './tts.providers';
import { ttsUsageKey } from './tts.service';
import { cleanSummary } from '../work/home/home-summary.service';

describe('읽어주기: Google 무료 범위', () => {
  it('남은 종류부터 순서대로', () => {
    expect(googleTiersFor({}, 100)).toEqual([
      'wavenet',
      'neural2',
      'chirp3',
      'standard',
    ]);
    // WaveNet 400만 자의 95% 를 넘기면 건너뛴다
    expect(googleTiersFor({ wavenet: 3_800_000 }, 1)).toEqual([
      'neural2',
      'chirp3',
      'standard',
    ]);
    expect(
      googleTiersFor(
        {
          wavenet: 4_000_000,
          neural2: 1_000_000,
          chirp3: 1_000_000,
          standard: 4_000_000,
        },
        1,
      ),
    ).toEqual([]);
  });
  it('한국어 여성 목소리', () => {
    expect(googleVoiceName('wavenet')).toBe('ko-KR-Wavenet-A');
    expect(googleVoiceName('chirp3')).toBe('ko-KR-Chirp3-HD-Autonoe');
  });
  it('글자 수는 한글 한 자를 1로', () => {
    expect(ttsChars('안녕 하세요\n')).toBe(7);
  });
  it('사용량 달은 미국 태평양 시간', () => {
    // 한국 1월 1일 오전 = 태평양 12월 31일
    expect(ttsUsageKey(new Date('2027-01-01T01:00:00Z'))).toBe(
      'tts.google:2026-12',
    );
  });
});

describe('cleanSummary', () => {
  it('머리 기호를 떼고 태그 줄만', () => {
    expect(
      cleanSummary(
        '오늘 요약입니다.\n- [핵심] 현장 3곳 진행\n2. [주의] 공정 1건 늦음\n\n[할 일] 상담 2건\n감사합니다',
      ),
    ).toBe('[핵심] 현장 3곳 진행\n[주의] 공정 1건 늦음\n[할 일] 상담 2건');
  });
  it('태그가 없으면 줄 그대로 6줄까지', () => {
    expect(cleanSummary('a\nb\nc\nd\ne\nf\ng')).toBe('a\nb\nc\nd\ne\nf');
  });
});
