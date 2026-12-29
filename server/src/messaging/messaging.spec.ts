import { MessagingService } from './messaging.service';
import { fillTemplate, templateVars } from './solapi';
import type { PrismaService } from '../prisma/prisma.service';

const TPL = {
  templateId: 'T1',
  pfId: 'P1',
  name: '입금 안내',
  content: '[#{회사명}] #{고객명}님\n금액: #{금액}원\n기한: #{기한}까지',
  vars: ['회사명', '고객명', '금액', '기한', '토큰'],
};

describe('알림톡 템플릿 채우기', () => {
  it('본문 변수 이름을 뽑는다 (중복 없이)', () => {
    expect(templateVars('#{a} #{b} #{a}')).toEqual(['a', 'b']);
  });

  it('값을 채우고, 빈 값은 missing 으로 돌려준다', () => {
    const f = fillTemplate(TPL, {
      회사명: '엘케이',
      고객명: '김',
      금액: '1,000',
      기한: ' ',
      토큰: 'tok',
    });
    expect(f.text).toBe('[엘케이] 김님\n금액: 1,000원\n기한: 까지');
    expect(f.missing).toEqual(['기한']);
  });
});

describe('MessagingService.plan', () => {
  const env = { ...process.env };
  let svc: MessagingService;
  beforeEach(() => {
    process.env.SOLAPI_API_KEY = 'k';
    process.env.SOLAPI_API_SECRET = 's';
    process.env.SOLAPI_SENDER = '010-0000-0000';
    svc = new MessagingService({} as PrismaService);
    jest.spyOn(svc, 'templates').mockResolvedValue([TPL]);
  });
  afterEach(() => {
    process.env = { ...env };
  });

  const full = {
    회사명: 'A',
    고객명: 'B',
    금액: '1',
    기한: '1월 1일',
    토큰: 't',
  };

  it('승인된 템플릿이 있고 값이 다 있으면 알림톡', async () => {
    const p = await svc.plan('입금 안내', full);
    expect(p.channel).toBe('alimtalk');
    if (p.channel === 'alimtalk') {
      expect(p.tpl.templateId).toBe('T1');
      expect(p.vars).toEqual(full);
    }
  });

  it('템플릿이 승인 전이면 문자', async () => {
    const p = await svc.plan('견적서 링크', full);
    expect(p).toEqual({
      channel: 'sms',
      why: "'견적서 링크' 알림톡 템플릿이 아직 승인 전이에요",
    });
  });

  it('버튼 주소 변수(토큰)가 비면 문자', async () => {
    const p = await svc.plan('입금 안내', { ...full, 토큰: null });
    expect(p.channel).toBe('sms');
  });

  it('솔라피 키가 없으면 문자 (까닭 없이)', async () => {
    delete process.env.SOLAPI_API_KEY;
    expect(await svc.plan('입금 안내', full)).toEqual({
      channel: 'sms',
      why: null,
    });
  });
});
