import { Injectable, Logger } from '@nestjs/common';
import {
  placeOf,
  readUltra,
  toGrid,
  ultraBase,
  type UltraItem,
  type WeatherNow,
} from './weather-lib';

const URL =
  'https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0/getUltraSrtFcst';
const KEEP = 30 * 60_000; // 받은 날씨는 30분 기억
const KEEP_FAIL = 5 * 60_000; // 실패하면 5분 동안은 다시 묻지 않는다

/**
 * 지금 날씨(기상청 단기예보 조회서비스 · 초단기예보).
 * KMA_SERVICE_KEY(공공데이터포털 일반 인증키, Decoding)가 없거나 기상청이 답하지 않으면 null —
 * 화면은 날씨만 빼고 보여 준다. 같은 격자는 30분 동안 다시 묻지 않는다.
 */
@Injectable()
export class WeatherService {
  private readonly log = new Logger('Weather');
  private readonly cache = new Map<
    string,
    { at: number; v: WeatherNow | null }
  >();
  private readonly flying = new Map<string, Promise<WeatherNow | null>>();

  get enabled() {
    return !!process.env.KMA_SERVICE_KEY?.trim();
  }

  /** 주소(와 regionOf 로 뽑은 지역 이름)의 지금 날씨 */
  async now(address: string, region: string): Promise<WeatherNow | null> {
    if (!this.enabled) return null;
    const { lat, lon } = placeOf(address, region);
    const { nx, ny } = toGrid(lat, lon);
    const key = `${nx},${ny}`;
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < (hit.v ? KEEP : KEEP_FAIL)) return hit.v;
    const going = this.flying.get(key);
    if (going) return going;
    const p = this.fetch(nx, ny)
      .catch((e: unknown) => {
        this.log.warn(
          `기상청 날씨 못 받음 (${key}): ${e instanceof Error ? e.message : String(e)}`,
        );
        return null;
      })
      .then((v) => {
        this.cache.set(key, { at: Date.now(), v });
        this.flying.delete(key);
        return v;
      });
    this.flying.set(key, p);
    return p;
  }

  private async fetch(nx: number, ny: number): Promise<WeatherNow | null> {
    const base = ultraBase(new Date());
    const q = new URLSearchParams({
      serviceKey: process.env.KMA_SERVICE_KEY!.trim(),
      pageNo: '1',
      numOfRows: '60',
      dataType: 'JSON',
      base_date: base.date,
      base_time: base.time,
      nx: String(nx),
      ny: String(ny),
    });
    const res = await fetch(`${URL}?${q.toString()}`, {
      signal: AbortSignal.timeout(5000),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    let body: {
      response?: {
        header?: { resultCode?: string; resultMsg?: string };
        body?: { items?: { item?: unknown } };
      };
    };
    try {
      body = JSON.parse(text) as typeof body;
    } catch {
      // 키가 틀리면 기상청은 XML 로 답한다
      throw new Error(text.slice(0, 120).replace(/\s+/g, ' '));
    }
    const h = body.response?.header;
    if (h?.resultCode !== '00')
      throw new Error(`${h?.resultCode} ${h?.resultMsg ?? ''}`);
    const items = body.response?.body?.items?.item;
    return readUltra(Array.isArray(items) ? (items as UltraItem[]) : []);
  }
}
