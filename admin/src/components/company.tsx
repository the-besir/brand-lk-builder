'use client';

import { useEffect, useState } from 'react';
import { COMPANY_DEFAULT, type CompanyProfile } from '@the-besir/shared';
import { api } from '@the-besir/web/client';

/** 설정 > 회사 정보. 못 불러오면 기본값으로 (인쇄가 막히지 않게). 불러오기 전에는 null */
export function useCompany(): CompanyProfile | null {
  const [c, setC] = useState<CompanyProfile | null>(null);
  useEffect(() => {
    api<CompanyProfile>('company')
      .then(setC)
      .catch(() => setC(COMPANY_DEFAULT));
  }, []);
  return c;
}

/** 인쇄 문서 머리의 회사 칸: 이름 굵게, 아래로 소개 · 대표 · 사업자번호 · 주소 · 전화 (빈 칸은 빼고) */
export function CompanyLines({ c, nameClass }: { c: CompanyProfile; nameClass: string }) {
  const lines = [
    c.sub,
    [c.ceo && `대표 ${c.ceo}`, c.bizNo && `사업자 ${c.bizNo}`].filter(Boolean).join(' · '),
    c.address,
    [c.phone, c.email].filter(Boolean).join(' · '),
  ].filter(Boolean);
  return (
    <>
      <div className={nameClass}>{c.name}</div>
      {lines.map((l, k) => (
        <div key={k}>{l}</div>
      ))}
    </>
  );
}
