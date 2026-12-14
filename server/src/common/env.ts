/** 서버가 뜨기 전에 꼭 있어야 하는 환경변수. 빠졌으면 바로 멈춰 배포 화면에서 알아차리게 한다. */
const REQUIRED = [
  'DATABASE_URL',
  'JWT_SECRET',
  'DATA_ENCRYPTION_KEY',
  'PHONE_HASH_SECRET',
] as const;

export function assertEnv() {
  const missing = REQUIRED.filter((k) => !process.env[k]);
  if (missing.length) {
    throw new Error(`환경변수가 없다: ${missing.join(', ')}`);
  }
  if (Buffer.from(process.env.DATA_ENCRYPTION_KEY!, 'base64').length !== 32) {
    throw new Error('DATA_ENCRYPTION_KEY 는 32바이트 base64 여야 한다.');
  }
}
