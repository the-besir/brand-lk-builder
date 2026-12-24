import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';

/**
 * 파일 저장소: Supabase Storage 비공개 버킷 (안성깍두기 StorageService 에서 비공개 쪽만 가져옴).
 * 현장 사진은 손님 집 내부라 공개 주소를 쓰지 않고, 볼 때마다 서명된 주소(기본 7일)를 준다.
 * 브라우저가 서버를 거치지 않고 서명된 주소로 바로 올린다.
 * - SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: 둘 다 있어야 켜진다
 * - SITE_BUCKET: 버킷 이름 (기본 lk-site). 없으면 처음 쓸 때 비공개 버킷으로 만든다
 */
@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly ready = new Set<string>();

  private get base() {
    return (process.env.SUPABASE_URL ?? '').replace(/\/+$/, '');
  }
  private get key() {
    return process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
  }
  get bucket() {
    return process.env.SITE_BUCKET || 'lk-site';
  }
  get enabled() {
    return !!(this.base && this.key);
  }
  /** 저장소 주소의 호스트 (어느 Supabase 프로젝트인지 기록용, 비밀 아님) */
  get host() {
    try {
      return new URL(this.base).host;
    } catch {
      return '(없음)';
    }
  }

  /** 켤 때 어느 저장소 · 버킷을 쓰는지 남긴다 (대시보드에서 보는 프로젝트와 같은지 맞춰 보기) */
  onModuleInit() {
    this.logger.log(this.enabled ? `파일 저장소 ${this.host} · 버킷 ${this.bucket}` : '파일 저장소 꺼짐 (SUPABASE_URL · SUPABASE_SERVICE_ROLE_KEY 없음)');
  }

  /** 연결 화면용: 저장소에 닿는지, 버킷이 있는지 (4초 안에) */
  async check(): Promise<{ ok: boolean; message: string }> {
    if (!this.enabled)
      return {
        ok: false,
        message: '환경변수 SUPABASE_URL · SUPABASE_SERVICE_ROLE_KEY 가 없어요',
      };
    try {
      const r = await fetch(`${this.base}/storage/v1/bucket/${this.bucket}`, {
        headers: { authorization: `Bearer ${this.key}`, apikey: this.key },
        signal: AbortSignal.timeout(4000),
      });
      if (r.ok) return { ok: true, message: `버킷 ${this.bucket}` };
      if (r.status === 404 || r.status === 400)
        return {
          ok: true,
          message: `버킷 ${this.bucket} 는 첫 업로드 때 만들어요`,
        };
      return {
        ok: false,
        message: `저장소 응답 ${r.status} (키를 확인해 주세요)`,
      };
    } catch {
      return { ok: false, message: '저장소에 닿지 않아요 (SUPABASE_URL 확인)' };
    }
  }

  private async call(path: string, body: unknown, method = 'POST') {
    const r = await fetch(`${this.base}/storage/v1${path}`, {
      method,
      headers: {
        authorization: `Bearer ${this.key}`,
        apikey: this.key,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    const j = (await r.json().catch(() => ({}))) as unknown;
    return { ok: r.ok, status: r.status, j };
  }

  private async ensureBucket(bucket = this.bucket) {
    if (this.ready.has(bucket)) return;
    const r = await this.call('/bucket', {
      id: bucket,
      name: bucket,
      public: false,
    });
    // 이미 있으면 409 · 400(Duplicate)
    if (!r.ok && !/exist|duplicate/i.test(JSON.stringify(r.j)))
      this.logger.warn(`버킷 만들기 실패 ${r.status}: ${JSON.stringify(r.j)}`);
    this.ready.add(bucket);
  }

  /** 브라우저가 바로 올릴 수 있는 서명된 주소 (2시간 유효) */
  async signUpload(key: string, bucket = this.bucket) {
    if (!this.enabled)
      throw new ServiceUnavailableException(
        '사진 저장소가 설정되지 않았어요. 서버 환경 변수 SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY 를 넣어 주세요.',
      );
    await this.ensureBucket(bucket);
    const r = await this.call(
      `/object/upload/sign/${bucket}/${encodePath(key)}`,
      {},
    );
    const j = r.j as { url?: unknown };
    const url = typeof j?.url === 'string' ? j.url : null;
    if (!r.ok || !url) {
      // 저장소가 준 이유(용량 초과 · 키 · 버킷 등)를 그대로 남기고 보여 준다
      const e = r.j as { message?: unknown; error?: unknown; statusCode?: unknown };
      const why = String(e?.message ?? e?.error ?? '').slice(0, 160);
      this.logger.warn(
        `올릴 주소 서명 실패 ${r.status} ${bucket}/${key}: ${JSON.stringify(r.j).slice(0, 300)}`,
      );
      throw new ServiceUnavailableException(
        `저장소에 올릴 주소를 만들지 못했어요 (${r.status}${why ? ` · ${why}` : ''})`,
      );
    }
    return `${this.base}/storage/v1${url}`;
  }

  /** 비공개 파일을 잠깐 열 수 있는 서명된 주소들 (key → 주소). 실패한 것은 빠진다 */
  async signDownloads(
    keys: string[],
    bucket = this.bucket,
    expiresIn = 7 * 86_400,
  ): Promise<Record<string, string>> {
    if (!this.enabled || !keys.length) return {};
    const r = await this.call(`/object/sign/${bucket}`, {
      expiresIn,
      paths: keys,
    });
    const out: Record<string, string> = {};
    if (!r.ok || !Array.isArray(r.j)) {
      this.logger.warn(`파일 주소 서명 실패 ${r.status}`);
      return out;
    }
    for (const x of r.j as { path?: string; signedURL?: string }[])
      if (x.path && x.signedURL)
        out[x.path] = `${this.base}/storage/v1${x.signedURL}`;
    return out;
  }

  /** 서버가 만든 파일을 바로 올린다 (AI 렌더링 결과 등) */
  async put(key: string, body: Buffer, mime: string, bucket = this.bucket) {
    const url = await this.signUpload(key, bucket);
    const r = await fetch(url, {
      method: 'PUT',
      headers: { 'content-type': mime },
      body: new Uint8Array(body),
    });
    if (!r.ok)
      throw new ServiceUnavailableException(
        `저장소에 올리지 못했어요 (${r.status})`,
      );
  }

  /** 비공개 파일 내용 읽기 (없거나 못 읽으면 null) */
  async get(
    key: string,
    bucket = this.bucket,
    timeoutMs = 30_000,
  ): Promise<Buffer | null> {
    const url = (await this.signDownloads([key], bucket, 600))[key];
    if (!url) return null;
    const r = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!r.ok) return null;
    return Buffer.from(await r.arrayBuffer());
  }

  /** 파일 지우기. 돌려주는 값: 저장소가 받아들였는지 */
  async remove(keys: string[], bucket = this.bucket) {
    if (!this.enabled || !keys.length) return false;
    const r = await this.call(
      `/object/${bucket}`,
      { prefixes: keys },
      'DELETE',
    );
    if (!r.ok) this.logger.warn(`파일 지우기 실패 ${r.status}`);
    return r.ok;
  }
}

const encodePath = (k: string) =>
  k.split('/').map(encodeURIComponent).join('/');
