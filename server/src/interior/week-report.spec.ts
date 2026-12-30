import { scheduleProgress, weekReportText } from '@the-besir/shared';
import { buildWeek, mondayOf } from './week-report.service';

const tasks = [
  {
    trade: '가설·철거',
    name: '철거',
    startDate: '2026-12-07',
    endDate: '2026-12-09',
    done: true,
  },
  {
    trade: '설비',
    name: '설비',
    startDate: '2026-12-14',
    endDate: '2026-12-16',
    done: true,
  },
  {
    trade: '목공',
    name: '목공',
    startDate: '2026-12-17',
    endDate: '2026-12-26',
    done: false,
  },
  {
    trade: '도배',
    name: '도배',
    startDate: '2026-12-28',
    endDate: '2026-12-29',
    done: false,
  },
];

describe('주간 공사 보고', () => {
  it('월요일 찾기', () => {
    expect(mondayOf('2026-12-22')).toBe('2026-12-21'); // 화
    expect(mondayOf('2026-12-21')).toBe('2026-12-21'); // 월
    expect(mondayOf('2026-12-27')).toBe('2026-12-21'); // 일
  });

  it('공정률은 기간 가중, 안 끝난 공정은 지난 비율(최대 95%)', () => {
    expect(scheduleProgress([], '2026-12-20')).toBeNull();
    // 철거 3 + 설비 3 + 목공 10일 중 4일(12/17~20) + 도배 0 → (3+3+4)/18
    expect(scheduleProgress(tasks, '2026-12-20')).toBe(
      Math.round((10 / 18) * 100),
    );
  });

  it('지난주 마친 · 진행 중 · 이번 주 공정', () => {
    const w = buildWeek('2026-12-14', tasks, 3, 4, '2026-12-22');
    // 오늘 끝나는데 완료 표시가 없으면 아직 진행 중
    const t2 = buildWeek(
      '2026-12-21',
      [
        {
          trade: '가설·철거',
          name: '철거',
          startDate: '2026-12-22',
          endDate: '2026-12-22',
          done: false,
        },
      ],
      0,
      0,
      '2026-12-22',
    );
    expect(t2.done).toEqual([]);
    expect(t2.doing.map((t) => t.name)).toEqual(['철거']);
    expect(w).toMatchObject({
      from: '2026-12-14',
      to: '2026-12-20',
      logs: 3,
      photos: 4,
    });
    expect(w.done.map((t) => t.name)).toEqual(['설비']);
    expect(w.doing.map((t) => t.name)).toEqual(['목공']);
    expect(w.next.map((t) => `${t.name}:${t.start}`)).toEqual([
      '목공:2026-12-21',
    ]);
    // 지난 주말(12/13) 공정률: 철거만 끝
    expect(w.prevProgress).toBe(Math.round((3 / 18) * 100));
    const text = weekReportText(w, {
      company: '엘케이빌더',
      customer: '김손님',
      project: 'OO아파트',
    });
    expect(text).toContain('[엘케이빌더] 김손님님');
    expect(text).toContain('12/14~12/20');
    expect(text).toContain(
      `공정률 ${w.progress}% (지난주보다 +${w.progress! - w.prevProgress!}%)`,
    );
    expect(text).toContain('마친 공정: 설비');
    expect(text).toContain('이번 주 예정: 목공(12/21~)');
    expect(text).toContain('현장 사진 4장');
    // 다음 주 공정이 없으면 그 뒤 첫 공정
    const gap = buildWeek(
      '2026-12-07',
      tasks.slice(0, 1).concat(tasks.slice(3)),
      0,
      0,
    );
    expect(gap.next).toEqual([]);
    expect(
      weekReportText(gap, { company: 'a', customer: null, project: 'b' }),
    ).toContain('다음 공정: 도배 12/28부터');
    const end = buildWeek('2026-12-28', tasks, 0, 0, '2026-12-22');
    expect(
      weekReportText(end, { company: 'a', customer: null, project: 'b' }),
    ).toContain('남은 공정 없이');
  });

  it('이번 주 보고: 오늘 뒤에 시작하는 공정은 진행 중이 아니라 다음 할 일', () => {
    // 12/28(월) 주, 오늘이 12/28 이고 도배가 12/28 에 시작하면 진행 중
    const w = buildWeek('2026-12-28', tasks, 0, 0, '2026-12-28');
    expect(w.doing.map((t) => t.name)).toEqual(['도배']);
    // 오늘이 화요일(12/29)이고 수요일에 시작하는 공정이 있으면 다음 할 일로
    const later = [
      ...tasks,
      { trade: '바닥', name: '바닥', startDate: '2026-12-30', endDate: '2027-01-01', done: false },
    ];
    const w2 = buildWeek('2026-12-28', later, 0, 0, '2026-12-29');
    expect(w2.doing.map((t) => t.name)).toEqual(['도배']);
    expect(w2.next).toContainEqual({ trade: '바닥', name: '바닥', start: '2026-12-30', end: '2027-01-01' });
  });
});
