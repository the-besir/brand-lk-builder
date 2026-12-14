import { randomBytes } from 'node:crypto';
import {
  decryptField,
  encryptField,
  hashSecret,
  maskPhone,
  normalizePhone,
  phoneHash,
  randomPin,
  verifySecret,
} from './crypto';

beforeAll(() => {
  process.env.DATA_ENCRYPTION_KEY = randomBytes(32).toString('base64');
  process.env.PHONE_HASH_SECRET = 'test-secret';
});

describe('crypto', () => {
  it('비밀번호·인증번호 해시는 맞는 값만 통과한다', async () => {
    const h = await hashSecret('916728');
    expect(h.startsWith('scrypt$')).toBe(true);
    await expect(verifySecret('916728', h)).resolves.toBe(true);
    await expect(verifySecret('916729', h)).resolves.toBe(false);
    await expect(verifySecret('916728', null)).resolves.toBe(false);
    await expect(verifySecret('916728', 'plain')).resolves.toBe(false);
  });

  it('같은 값도 해시는 매번 다르다', async () => {
    expect(await hashSecret('a')).not.toBe(await hashSecret('a'));
  });

  it('개인정보 암호화는 되돌릴 수 있고 암호문은 매번 다르다', () => {
    const a = encryptField('01012345678');
    expect(a.startsWith('enc:v1:')).toBe(true);
    expect(a).not.toBe(encryptField('01012345678'));
    expect(decryptField(a)).toBe('01012345678');
    expect(decryptField(null)).toBeNull();
  });

  it('전화번호는 형식이 달라도 같은 검색값이 된다', () => {
    expect(normalizePhone('+82 10-1234-5678')).toBe('01012345678');
    expect(phoneHash('010-1234-5678')).toBe(phoneHash('01012345678'));
    expect(maskPhone('01012345678')).toBe('010-****-5678');
  });

  it('인증번호는 항상 숫자 6자리', () => {
    for (let i = 0; i < 200; i++) expect(randomPin()).toMatch(/^\d{6}$/);
  });
});
