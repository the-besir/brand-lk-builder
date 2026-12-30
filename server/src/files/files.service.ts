import { Injectable, Logger } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import type { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import type { UploadDto } from './files.dto';
import { StorageService } from './storage.service';

const EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'application/pdf': 'pdf',
  // 영상은 형식과 상관없이 .mp4 키: 올린 뒤 서버가 같은 키에 mp4 로 압축해 덮어쓴다 (interior/sns-media.ts)
  'video/mp4': 'mp4',
  'video/quicktime': 'mp4',
};

/** 파일 기록(FileObject) + 저장소 올릴 자리 */
@Injectable()
export class FilesService {
  private readonly logger = new Logger(FilesService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  status() {
    return { enabled: this.storage.enabled };
  }

  /** 브라우저 → 저장소 올리기 실패 기록 (어느 저장소 · 어느 파일 · 저장소가 준 응답) */
  async uploadFailed(actor: AuthUser, id: string, status: number, body: string) {
    const f = await this.prisma.fileObject.findUnique({ where: { id }, select: { key: true, uploadedBy: true, size: true, mime: true } });
    this.logger.warn(
      `브라우저 업로드 실패 ${status} · 저장소 ${this.storage.host}/${this.storage.bucket} · ${f ? `${f.key} (${f.mime}, ${f.size}B)` : `파일 기록 없음 ${id}`} · 올린 사람 ${actor.id}${f && f.uploadedBy !== actor.id ? ' (다른 사람 파일)' : ''} · 응답: ${body.slice(0, 400)}`,
    );
    return { ok: true };
  }

  /** 올릴 자리 만들기: 파일 기록 + 서명된 업로드 주소. 브라우저가 올린 뒤 id 로 사진 · 첨부에 붙인다 */
  async upload(
    actor: AuthUser,
    d: Pick<UploadDto, 'name' | 'mime' | 'size' | 'width' | 'height'>,
    folder = 'site',
  ) {
    const ym = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 7);
    // 사진 · PDF 는 형식으로, 그 밖(한글 · 엑셀 · 도면 등)은 파일 이름의 확장자로
    const named = /\.([a-z0-9]{1,8})$/i.exec(d.name)?.[1]?.toLowerCase();
    const ext = EXT[d.mime] ?? (named && !/^(html?|xht|xhtml|svgz?|js|mjs)$/.test(named) ? named : 'bin');
    const key = `${folder}/${ym}/${randomBytes(12).toString('hex')}.${ext}`;
    const uploadUrl = await this.storage.signUpload(key);
    const f = await this.prisma.fileObject.create({
      data: {
        key,
        name: d.name.slice(0, 200),
        mime: d.mime,
        size: d.size,
        width: d.width ?? null,
        height: d.height ?? null,
        uploadedBy: actor.id,
      },
    });
    return { id: f.id, uploadUrl };
  }

  /** 로그인 사용자가 아닌 쪽(고객 페이지 등)이 올릴 때. uploadedBy 에 출처 문자열을 남긴다 */
  async uploadAs(
    uploadedBy: string,
    d: Pick<UploadDto, 'name' | 'mime' | 'size' | 'width' | 'height'>,
    folder: string,
  ) {
    return this.upload({ id: uploadedBy } as AuthUser, d, folder);
  }

  /** 서버가 만든 파일(바이트)을 저장소에 올리고 기록한다 */
  async saveBuffer(
    uploadedBy: string,
    body: Buffer,
    mime: string,
    name: string,
    folder: string,
  ) {
    const ym = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 7);
    const key = `${folder}/${ym}/${randomBytes(12).toString('hex')}.${EXT[mime] ?? 'bin'}`;
    await this.storage.put(key, body, mime);
    return this.prisma.fileObject.create({
      data: {
        key,
        name: name.slice(0, 200),
        mime,
        size: body.length,
        uploadedBy,
      },
    });
  }

  /** 파일 내용 (서버 안에서 쓸 때) */
  async read(id: string) {
    const f = await this.prisma.fileObject.findUnique({ where: { id } });
    if (!f) return null;
    const body = await this.storage.get(f.key);
    return body ? { body, mime: f.mime, name: f.name } : null;
  }

  /** 파일 id → 볼 수 있는 주소 (비공개라 서명된 주소, 7일) */
  async urls(files: { id: string; key: string }[]) {
    const signed = await this.storage.signDownloads(files.map((f) => f.key));
    return Object.fromEntries(
      files.map((f) => [f.id, signed[f.key] ?? null]),
    ) as Record<string, string | null>;
  }

  /** 기록과 저장소 파일을 함께 지운다 */
  async remove(ids: string[]) {
    if (!ids.length) return;
    const fs = await this.prisma.fileObject.findMany({
      where: { id: { in: ids } },
      select: { key: true },
    });
    await this.prisma.fileObject.deleteMany({ where: { id: { in: ids } } });
    await this.storage.remove(fs.map((f) => f.key));
  }
}
