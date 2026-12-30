'use client';
import { useState } from 'react';
import type { Expense } from './interior';
import { Fold } from './projx-deal-kit';
import { copyText } from './projx-kit';
import { DateInput } from './date-field';

/** 전체 발주 · 지출 메뉴: 조회한 내역을 거래처에 보낼 글로 */
export function OrderPreview({ rows }: { rows: Expense[] }) {
  const [trade, choose] = useState(''),
    [vendor, pick] = useState(''),
    [date, when] = useState(''),
    [draft, edit] = useState<string>();
  const list = rows.filter(
    (r) =>
      (!trade || r.trade === trade) && (!vendor || r.vendor?.name === vendor),
  );
  const text = [
    '엘케이빌더 자재 발주 요청',
    vendor && '거래처 ' + vendor,
    date && '도착 희망일 ' + date,
    ...list.map((r) =>
      [
        '[' + (r.project?.name || '공용') + ' · ' + r.trade + '] ' + r.item,
        ...(r.lines || []).map(
          (l) =>
            '  ' + [l.name, l.spec, l.qty + l.unit].filter(Boolean).join(' '),
        ),
        !date && r.needBy ? '도착 희망일 ' + r.needBy : '',
      ]
        .filter(Boolean)
        .join('\n'),
    ),
  ]
    .filter(Boolean)
    .join('\n');
  return (
    <Fold title="발주서 미리보기 · 복사">
      <p className="sm mut">
        현재 조회한 내역에서 공정과 거래처를 선택하세요. 복사 전에 수량과
        도착일을 확인해 주세요.
      </p>
      <div className="lk-bar">
        <select
          aria-label="공정"
          value={trade}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="">공정 전체</option>
          {[...new Set(rows.map((r) => r.trade))].map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <select
          aria-label="거래처"
          value={vendor}
          onChange={(e) => pick(e.target.value)}
        >
          <option value="">거래처 전체</option>
          {[...new Set(rows.map((r) => r.vendor?.name).filter(Boolean))].map(
            (v) => (
              <option key={v}>{v}</option>
            ),
          )}
        </select>
        <DateInput
          aria-label="도착 희망일"
          value={date}
          onChange={(e) => when(e.target.value)}
        />
        <button
          className="btn"
          disabled={!list.length}
          onClick={() => edit(text)}
        >
          미리보기 {list.length}건
        </button>
      </div>
      {draft !== undefined && (
        <div className="modal show">
          <div className="box col lk-new">
            <h2>발주서 미리보기</h2>
            <textarea
              rows={12}
              value={draft}
              onChange={(e) => edit(e.target.value)}
            />
            <div className="lk-bar">
              <button className="btn" onClick={() => edit(undefined)}>
                닫기
              </button>
              <button
                className="btn acc"
                disabled={!draft.trim()}
                onClick={() => copyText(draft)}
              >
                복사
              </button>
            </div>
          </div>
        </div>
      )}
    </Fold>
  );
}
