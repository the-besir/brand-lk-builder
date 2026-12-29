import { Injectable, Logger } from '@nestjs/common';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FilesService } from '../files/files.service';
import { StorageService } from '../files/storage.service';
import { PrismaService } from '../prisma/prisma.service';

/** 이보다 작은 JPEG 는 그대로 (콘솔이 올리기 전에 긴 변 2000px 로 줄인다) */
const IMAGE_MIN_BYTES = 1024 * 1024;
const TIMEOUT_MS = 20 * 60_000;

/**
 * ffmpeg 인자: 영상 압축. 긴 변 1920 이하, 30fps 이하, H.264 CRF 26 · yuv420p · AAC 128k,
 * moov 앞으로(faststart). 인스타 릴스 · 스레드 규격 안 (라이트 videoCompressArgs 와 같다)
 */
export function videoCompressArgs(src: string, out: string): string[] {
  return [
    '-y',
    '-i',
    src,
    '-map',
    '0:v:0',
    '-map',
    '0:a:0?',
    '-vf',
    "scale='if(gte(iw,ih),min(1920,iw),-2)':'if(gte(iw,ih),-2,min(1920,ih))',scale=trunc(iw/2)*2:trunc(ih/2)*2,setsar=1,format=yuv420p",
    '-fpsmax',
    '30',
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '26',
    '-profile:v',
    'high',
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-ar',
    '44100',
    '-movflags',
    '+faststart',
    out,
  ];
}

/** ffmpeg 인자: 사진을 긴 변 2048 이하 JPEG 로 다시 저장 */
export function imageCompressArgs(src: string, out: string): string[] {
  return [
    '-y',
    '-i',
    src,
    '-vf',
    "scale='if(gte(iw,ih),min(2048,iw),-2)':'if(gte(iw,ih),-2,min(2048,ih))'",
    '-frames:v',
    '1',
    '-q:v',
    '4',
    out,
  ];
}

/**
 * ffmpeg 인자: 인스타 피드용 사진. 인스타 피드는 4:5(세로) ~ 1.91:1(가로) 비율 · JPEG 만 받는다.
 * 범위를 벗어나면 인스타 앱처럼 가운데를 잘라 맞추고(범위 안이면 그대로), 가로 1440 이하 JPEG 로 바꾼다.
 * crop 이 false 면 비율은 그대로 두고 JPEG 로만 (스토리 · 스레드)
 */
export function igImageArgs(src: string, out: string, crop = true): string[] {
  return [
    '-y',
    '-i',
    src,
    '-vf',
    crop
      ? "crop=w='min(iw,ih*1.91)':h='min(ih,iw*1.25)',scale='min(1440,iw)':-2"
      : "scale='if(gte(iw,ih),min(1440,iw),-2)':'if(gte(iw,ih),-2,min(1920,ih))'",
    '-frames:v',
    '1',
    '-q:v',
    '3',
    out,
  ];
}

const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1)}MB`;

/**
 * 게시물 사진 · 영상 (라이트 MediaCompressor · VideoRenderer.igImage 를 엘케이빌더 저장소에 맞춤).
 * - 압축: 게시물용으로 올린 파일(sns/ 폴더)만 서버가 압축해 **같은 키에 덮어쓴다**. 영상은 항상(mp4 로),
 *   사진은 1MB 넘는 JPEG 와 PNG · WebP. 결과가 원본보다 크면 원본을 둔다. 한 번에 하나씩, 서버가 다시 켜지면 남은 일은 버린다
 * - 게시할 때는 wait() 로 압축이 끝나길 기다린 뒤, 인스타에 맞는 JPEG 사본을 잠깐 만들어 넘기고 지운다
 */
@Injectable()
export class SnsMediaService {
  private readonly logger = new Logger(SnsMediaService.name);
  private chain: Promise<unknown> = Promise.resolve();
  private readonly pending = new Map<string, Promise<void>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly files: FilesService,
  ) {}

  /** 압축 맡기기 (게시물용으로 올린 파일만) */
  enqueue(f: { id: string; key: string; mime: string; size: number }) {
    if (!f.key.startsWith('sns/')) return;
    const video = f.mime.startsWith('video/');
    const image =
      (f.mime === 'image/jpeg' && f.size > IMAGE_MIN_BYTES) ||
      f.mime === 'image/png' ||
      f.mime === 'image/webp';
    if (!video && !image) return;
    if (this.pending.has(f.id)) return;
    const job = this.chain
      .then(() => this.compress(f.id, f.key, video))
      .catch((e: Error) => this.logger.warn(`압축 실패 ${f.key}: ${e.message}`))
      .finally(() => this.pending.delete(f.id));
    this.chain = job;
    this.pending.set(f.id, job);
  }

  /** 이 파일들의 압축이 끝날 때까지 (최대 ms). 압축 중이 아니면 바로 */
  async wait(fileIds: string[], ms = 15 * 60_000) {
    const L = fileIds
      .map((id) => this.pending.get(id))
      .filter((p): p is Promise<void> => !!p);
    if (!L.length) return;
    await Promise.race([Promise.all(L), new Promise((r) => setTimeout(r, ms))]);
  }

  private async compress(id: string, key: string, video: boolean) {
    const dir = await mkdtemp(join(tmpdir(), 'lk-compress-'));
    try {
      const body = await this.storage.get(key, undefined, 10 * 60_000);
      if (!body) throw new Error('파일을 받지 못했어요');
      const src = join(dir, 'src');
      const out = join(dir, video ? 'out.mp4' : 'out.jpg');
      await writeFile(src, body);
      await this.run(
        video ? videoCompressArgs(src, out) : imageCompressArgs(src, out),
      );
      const buf = await readFile(out);
      // 영상은 mov → mp4 로 바꾸는 뜻도 있어 조금 커져도 쓴다 (1.2배까지)
      if (!buf.length || buf.length >= body.length * (video ? 1.2 : 1)) {
        this.logger.log(`압축 건너뜀 (더 작아지지 않음) ${key}`);
        return;
      }
      const mime = video ? 'video/mp4' : 'image/jpeg';
      await this.storage.put(key, buf, mime);
      await this.prisma.fileObject
        .update({ where: { id }, data: { mime, size: buf.length } })
        .catch(() => undefined);
      this.logger.log(`압축 ${key}: ${mb(body.length)} → ${mb(buf.length)}`);
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  /**
   * 인스타 · 스레드에 넘길 JPEG 사본 (잠깐 쓰고 지운다). 돌려주는 값: 파일 id
   * crop: 인스타 피드 비율(4:5 ~ 1.91:1)로 가운데 자르기
   */
  async jpegCopy(key: string, crop: boolean): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), 'lk-igimg-'));
    try {
      const body = await this.storage.get(key, undefined, 60_000);
      if (!body) throw new Error('사진을 받지 못했어요');
      const src = join(dir, 'src');
      const out = join(dir, 'out.jpg');
      await writeFile(src, body);
      await this.run(igImageArgs(src, out, crop));
      const f = await this.files.saveBuffer(
        'sns',
        await readFile(out),
        'image/jpeg',
        'sns.jpg',
        'sns-tmp',
      );
      return f.id;
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  /** AI 가 볼 작은 JPEG (긴 쪽 1024px). 저장하지 않고 바이트만 돌려준다 */
  async aiJpeg(key: string): Promise<Buffer> {
    const dir = await mkdtemp(join(tmpdir(), 'lk-aiimg-'));
    try {
      const body = await this.storage.get(key, undefined, 60_000);
      if (!body) throw new Error('사진을 받지 못했어요');
      const src = join(dir, 'src');
      const out = join(dir, 'out.jpg');
      await writeFile(src, body);
      await this.run([
        '-y',
        '-i',
        src,
        '-vf',
        "scale='if(gte(iw,ih),min(1024,iw),-2)':'if(gte(iw,ih),-2,min(1024,ih))'",
        '-frames:v',
        '1',
        '-q:v',
        '4',
        out,
      ]);
      return await readFile(out);
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  private run(args: string[]) {
    return new Promise<void>((resolve, reject) => {
      const p = spawn(process.env.FFMPEG_PATH || 'ffmpeg', args, {
        stdio: ['ignore', 'ignore', 'pipe'],
      });
      let err = '';
      p.stderr.on('data', (b: Buffer) => {
        err = (err + b.toString()).slice(-1500);
      });
      const t = setTimeout(() => {
        p.kill('SIGKILL');
        reject(new Error('사진 · 영상 처리가 너무 오래 걸려요'));
      }, TIMEOUT_MS);
      p.on('error', (e: NodeJS.ErrnoException) => {
        clearTimeout(t);
        reject(
          new Error(
            e.code === 'ENOENT' ? '서버에 ffmpeg 가 없어요' : e.message,
          ),
        );
      });
      p.on('close', (code) => {
        clearTimeout(t);
        if (code === 0) resolve();
        else reject(new Error(`ffmpeg ${code}: ${err.slice(-300)}`));
      });
    });
  }
}
