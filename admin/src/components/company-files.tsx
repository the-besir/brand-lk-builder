'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from '@the-besir/ui';
import { api } from '@the-besir/web/client';
import { zip } from './spend-xlsx';

/** 드라이브의 회사 폴더: 자료 불러오기 · 바꾸기 · 올리기 · 묶어 저장. 화면은 office-drive 가 그린다 */
export interface CFolder {
  id: string;
  parent: string;
  name: string;
  locked: boolean;
}
export interface CAsset {
  id: string;
  folder: string;
  name: string;
  by: string;
  at: string;
  size: number;
  deleted: boolean;
  version: number;
}
interface Drive {
  exec: boolean;
  folders: CFolder[];
  assets: CAsset[];
}
export type CAction = 'add' | 'rename' | 'lock' | 'up' | 'down' | 'remove' | 'trash' | 'restore' | 'move' | 'purge';

const BASE = 'office/company-drive';
const MAX = 200 * 1024 * 1024;
export const companyFileUrl = (id: string) => `/api/${BASE}/file/${id}`;
const safe = (s: string) => s.replace(/^[. ]+|[. ]+$/g, '').replace(/[\\/:*?"<>|]/g, '_') || '_';

/** 여러 파일을 받아 zip 하나로 저장한다. 다 받으면 true */
export async function saveZip(files: { name: string; url: string; size: number }[], as: string) {
  if (files.reduce((n, f) => n + f.size, 0) > MAX) {
    toast('200MB씩 나누어 저장해 주세요.');
    return false;
  }
  try {
    const parts = [];
    for (const f of files) {
      const r = await fetch(f.url);
      if (!r.ok) throw Error();
      parts.push({ name: f.name, data: new Uint8Array(await r.arrayBuffer()) });
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(zip(parts, 'application/zip'));
    a.download = as;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
    return true;
  } catch {
    toast('파일을 받지 못했어요. 새로고침한 뒤 다시 해 주세요.');
    return false;
  }
}

export function useCompanyDrive() {
  const [data, setData] = useState<Drive | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(
    () =>
      api<Drive>(BASE)
        .then((d) => {
          setData(d);
          setError('');
        })
        .catch((e: Error) => setError(e.message)),
    [],
  );
  useEffect(() => {
    void load();
  }, [load]);

  /** 폴더 자리: 회사 폴더 › 계약서 모음 */
  const path = (id: string): string[] => {
    const f = data?.folders.find((x) => x.id === id);
    return f ? [...path(f.parent), f.name] : ['회사 폴더'];
  };
  const run = async (fn: () => Promise<unknown>) => {
    if (busy) return false;
    setBusy(true);
    try {
      await fn();
      return true;
    } catch (e) {
      toast((e as Error).message);
      return false;
    } finally {
      await load();
      setBusy(false);
    }
  };
  const change = (action: CAction, id: string, value?: string) => run(() => api(BASE, { body: { action, id, value } }));
  const upload = (folder: string, files: File[]) =>
    run(async () => {
      for (const f of files) {
        if (!f.size || f.size > 15 * 1024 * 1024) throw Error(`${f.name}: 빈 파일은 빼고, 파일 하나에 15MB까지 올릴 수 있어요.`);
        const r = await fetch(`/api/${BASE}/file?${new URLSearchParams({ folder, name: f.name })}`, { method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body: f });
        if (!r.ok) throw Error(`${f.name} 파일을 올리지 못했어요.`);
      }
      toast(`${files.length}개를 올렸어요.`);
    });
  /** 묶어 저장할 때 zip 안의 자리 */
  const zipName = (a: CAsset, i: number) => `${path(a.folder).map(safe).join('/')}/${i + 1}-v${a.version}-${safe(a.name)}`;
  return { data, error, busy, load, path, change, upload, zipName };
}
