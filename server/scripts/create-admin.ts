/**
 * 대표(ADMIN) 또는 더비서 관리자(OPERATOR) 계정을 만든다. 비밀번호는 화면에 보이지 않게 입력받는다.
 *   pnpm --filter server user:create-admin            # 대표
 *   pnpm --filter server user:create-admin -- --operator   # 더비서 관리자 (AI 사용량 등 관리자 전용 메뉴)
 * 같은 이메일이 있으면 이름·역할·비밀번호를 새로 맞춘다(대표 계정을 관리자로 바꿀 때도 이걸 쓴다).
 */
import { createInterface } from 'node:readline';
import { hashSecret } from '../src/common/crypto';
import { connect } from './db';

function ask(q: string, hidden = false): Promise<string> {
  return new Promise((resolve) => {
    const rl = createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: true,
    });
    if (hidden) {
      const out = rl as unknown as { _writeToOutput: (s: string) => void };
      out._writeToOutput = (s: string) => {
        if (s.includes(q)) process.stdout.write(s);
      };
    }
    rl.question(q, (a) => {
      rl.close();
      if (hidden) process.stdout.write('\n');
      resolve(a.trim());
    });
  });
}

async function main() {
  const operator = process.argv.includes('--operator');
  const name = await ask('이름: ');
  const email = (await ask('로그인 이메일: ')).toLowerCase();
  const password = await ask('비밀번호(8자 이상, 화면에 안 보임): ', true);
  const again = await ask('비밀번호 한 번 더: ', true);
  if (!name || !/^\S+@\S+\.\S+$/.test(email))
    throw new Error('이름과 이메일을 확인해 주세요.');
  if (password.length < 8) throw new Error('비밀번호는 8자 이상이에요.');
  if (password !== again) throw new Error('비밀번호가 서로 달라요.');

  const prisma = connect();
  const data = {
    name,
    kind: operator ? ('OPERATOR' as const) : ('ADMIN' as const),
    canApprove: true,
    canSeeCost: true,
    active: true,
    password: await hashSecret(password),
  };
  const u = await prisma.user.upsert({
    where: { email },
    create: { email, ...data },
    update: data,
  });
  await prisma.auditLog.create({
    data: {
      action: 'user.bootstrap',
      target: 'User',
      targetId: u.id,
      diff: { email, kind: data.kind },
    },
  });
  await prisma.$disconnect();
  console.log(
    `${operator ? '관리자' : '대표'} 계정 준비 완료: ${name} <${email}>`,
  );
}

main().catch((e: Error) => {
  console.error(e.message);
  process.exit(1);
});
