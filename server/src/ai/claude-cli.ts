import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AiResult } from '@the-besir/shared';

/**
 * 서버 안에서 구독 Claude Code(`claude -p`)로 AI 일을 처리한다 (안성깍두기 · 라이트와 같은 방식).
 * 구독 로그인은 CLAUDE_CODE_OAUTH_TOKEN (엘케이빌더 구독 계정으로 로그인한 맥에서 `claude setup-token`).
 * 이 값이 있으면 API 키보다 먼저 쓴다. 엘케이빌더 직원이 쓰는 내부 도구에만 쓴다.
 *
 * 환경 변수: AI_SERVER_MODEL(비우면 AI_MODEL), AI_SERVER_TIMEOUT_MS(기본 6분), CLAUDE_BIN(기본 claude)
 */
export const cliOn = () => !!process.env.CLAUDE_CODE_OAUTH_TOKEN?.trim();

const LIMIT =
  /사용 한도|usage limit|limit reached|hit your limit|rate.?limit|overloaded|429/i;

export class CliError extends Error {
  constructor(
    message: string,
    /** 구독 한도처럼 조금 뒤에 다시 하면 되는 실패 */
    readonly limited = false,
  ) {
    super(message);
  }
}

const EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'application/pdf': 'pdf',
};

/** 글(그리고 그림 몇 장)을 주고 답을 받는다. schema 를 주면 그 모양의 JSON 으로 받는다 */
export async function runClaudeCli(t: {
  system?: string;
  prompt: string;
  effort?: 'low' | 'medium' | 'high';
  image?: { data: Buffer; mime: string };
  /** 여러 장일 때 (image 와 같이 주면 image 가 먼저) */
  images?: { data: Buffer; mime: string }[];
  schema?: Record<string, unknown>;
}): Promise<{ text: string; json?: unknown; result: AiResult }> {
  const dir = mkdtempSync(join(tmpdir(), 'lk-ai-'));
  try {
    const imgs = [...(t.image ? [t.image] : []), ...(t.images ?? [])];
    const paths: string[] = [];
    if (imgs.length) {
      mkdirSync(join(dir, 'files'));
      imgs.forEach((im, i) => {
        const p = join(
          dir,
          'files',
          `${imgs.length > 1 ? `photo-${i + 1}` : 'plan'}.${EXT[im.mime] ?? 'png'}`,
        );
        writeFileSync(p, im.data);
        paths.push(p);
      });
    }
    const path = paths.join('\n');
    const tools = path ? ['Read'] : [];
    const args = [
      '-p',
      '--output-format',
      'json',
      '--no-session-persistence',
      '--permission-prompts',
      'none',
      '--tools',
      tools.join(','),
      '--strict-mcp-config',
    ];
    if (path)
      args.push('--allowedTools', 'Read', '--add-dir', join(dir, 'files'));
    if (t.effort) args.push('--effort', t.effort);
    const model = process.env.AI_SERVER_MODEL || process.env.AI_MODEL;
    if (model) args.push('--model', model);
    if (t.system) args.push('--system-prompt', t.system);
    if (t.schema) args.push('--json-schema', JSON.stringify(t.schema));
    const prompt = path
      ? `${t.prompt}\n\n읽을 파일 (Read 도구로 직접 열어 본다${paths.length > 1 ? ', 모두' : ''}):\n${path}`
      : t.prompt;
    return parseCli(await exec(args, prompt, dir), !!t.schema);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function exec(args: string[], input: string, cwd: string) {
  const bin = process.env.CLAUDE_BIN || 'claude';
  const timeoutMs = Number(process.env.AI_SERVER_TIMEOUT_MS) || 6 * 60_000;
  // 서버 비밀값(DB 주소 · 저장소 키 · ANTHROPIC_API_KEY)은 넘기지 않는다
  const env: NodeJS.ProcessEnv = {
    DISABLE_AUTOUPDATER: '1',
    DISABLE_TELEMETRY: '1',
  };
  for (const k of [
    'PATH',
    'HOME',
    'USER',
    'LOGNAME',
    'LANG',
    'TZ',
    'TMPDIR',
    'CLAUDE_CODE_OAUTH_TOKEN',
  ])
    if (process.env[k]) env[k] = process.env[k];
  return new Promise<string>((resolve, reject) => {
    const p = spawn(bin, args, { cwd, stdio: ['pipe', 'pipe', 'pipe'], env });
    let out = '';
    let errOut = '';
    const timer = setTimeout(() => {
      p.kill('SIGTERM');
      reject(
        new CliError(
          `${Math.round(timeoutMs / 60_000)}분 안에 끝나지 않았어요`,
        ),
      );
    }, timeoutMs);
    p.stdout.on('data', (d: Buffer) => (out += d.toString()));
    p.stderr.on('data', (d: Buffer) => (errOut += d.toString()));
    p.on('error', (e) => {
      clearTimeout(timer);
      reject(
        new CliError(`Claude Code 를 실행하지 못했어요 (${bin}): ${e.message}`),
      );
    });
    p.on('close', (code) => {
      clearTimeout(timer);
      if (out.trim()) return resolve(out);
      const msg = (errOut || `끝남 코드 ${code}`).trim().slice(-500);
      reject(new CliError(msg, LIMIT.test(msg)));
    });
    p.stdin.end(input);
  });
}

interface CliOut {
  subtype?: string;
  is_error?: boolean;
  result?: string;
  structured_output?: unknown;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    cache_read_input_tokens?: number;
    cache_creation_input_tokens?: number;
  };
  /** Claude Code 가 계산한 이 실행의 API 요금 (구독이면 'API 였다면' 금액) */
  total_cost_usd?: number;
  modelUsage?: Record<string, { outputTokens?: number }>;
}

/** claude -p --output-format json 결과 */
export function parseCli(raw: string, wantJson = false) {
  let r: CliOut;
  try {
    r = JSON.parse(raw.trim().split('\n').pop()!) as CliOut;
  } catch {
    throw new CliError(
      `Claude Code 결과를 읽지 못했어요: ${raw.slice(0, 300)}`,
    );
  }
  const text = (r.result ?? '').trim();
  if (r.is_error || (r.subtype && r.subtype !== 'success')) {
    const msg = text || r.subtype || '알 수 없는 오류';
    throw new CliError(msg.slice(0, 500), LIMIT.test(msg));
  }
  let json: unknown = r.structured_output;
  if (wantJson && json === undefined) {
    try {
      json = JSON.parse(text);
    } catch {
      throw new CliError('Claude 답을 JSON 으로 읽지 못했어요');
    }
  }
  const model =
    Object.entries(r.modelUsage ?? {}).sort(
      (a, b) => (b[1].outputTokens ?? 0) - (a[1].outputTokens ?? 0),
    )[0]?.[0] ?? 'claude-code';
  const result: AiResult = {
    text,
    model,
    via: 'cli',
    usage: {
      inputTokens: r.usage?.input_tokens ?? 0,
      outputTokens: r.usage?.output_tokens ?? 0,
      cacheReadTokens: r.usage?.cache_read_input_tokens ?? 0,
      cacheWriteTokens: r.usage?.cache_creation_input_tokens ?? 0,
      costUsd:
        typeof r.total_cost_usd === 'number' ? r.total_cost_usd : undefined,
    },
  };
  return { text, json, result };
}
