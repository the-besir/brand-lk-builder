import {
  BadRequestException,
  HttpException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { Request } from 'express';

/** AI 로 읽을 파일 하나의 크기 상한 (BFF 를 거치므로 4MB 아래로) */
export const DOC_MAX = 4 * 1024 * 1024;

export type DocMime =
  'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';

/** 파일 앞 바이트로 형식을 본다 (이름 · 헤더는 믿지 않는다) */
export function sniffDoc(b: Buffer): DocMime | null {
  if (b.length < 8) return null;
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47)
    return 'image/png';
  if (
    b.subarray(0, 4).toString() === 'RIFF' &&
    b.subarray(8, 12).toString() === 'WEBP'
  )
    return 'image/webp';
  if (b.subarray(0, 5).toString() === '%PDF-') return 'application/pdf';
  return null;
}

/** application/octet-stream 본문을 그대로 읽는다 (본문 파서가 건드리지 않는 형식) */
export async function readDocBody(req: Request): Promise<Buffer> {
  if (Buffer.isBuffer(req.body)) return req.body;
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req as AsyncIterable<Buffer>) {
    size += c.length;
    if (size > DOC_MAX)
      throw new BadRequestException('파일은 4MB까지 읽을 수 있어요.');
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

/** 읽을 수 있는 파일인지 보고 형식을 돌려준다 */
export function docMime(b: Buffer): DocMime {
  if (!b.length) throw new BadRequestException('파일이 비어 있어요.');
  if (b.length > DOC_MAX)
    throw new BadRequestException('파일은 4MB까지 읽을 수 있어요.');
  const m = sniffDoc(b);
  if (!m)
    throw new BadRequestException(
      'JPG · PNG · WebP 사진이나 PDF 만 읽을 수 있어요. HEIC 사진은 JPG 로 바꿔 올려 주세요.',
    );
  return m;
}

/** AI 호출 실패를 사람이 볼 문구로 (연결 안 됨 · 사용 한도 · 못 읽음) */
export function docReadError(e: unknown, what: string): HttpException {
  if (e instanceof ServiceUnavailableException) {
    const raw = e.message;
    if (/한도|limit|rate/i.test(raw))
      return new ServiceUnavailableException(
        'AI 사용 한도에 걸렸어요. 잠시 뒤 다시 해 주세요.',
      );
    return new ServiceUnavailableException(
      'AI 연결이 아직 안 돼 있어요. 직접 적어 주세요.',
    );
  }
  if (e instanceof BadRequestException) return e;
  return new UnprocessableEntityException(
    `${what}을 읽지 못했어요. 직접 적어 주세요.`,
  );
}
