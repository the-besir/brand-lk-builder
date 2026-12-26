import { cache } from 'react';

/** 한 번 그리는 동안만 쓰는 구획 정보: 담당자가 바꾼 제목 · 설명과 건수 · NEW 표시 */
export interface SectionMeta {
  titles: Record<string, { title?: string; desc?: string }>;
  badge: boolean;
  count: Record<string, number>;
  fresh: Record<string, boolean>;
}
export const sectionMeta = cache((): SectionMeta => ({ titles: {}, badge: false, count: {}, fresh: {} }));
