import { Card, Empty, Kpi } from '@the-besir/ui';

/** 대시보드. 실제 숫자는 4단계(시공·재무)에서 연결한다. */
export default function DashboardPage() {
  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="grid g4">
        <Kpi label="진행 현장" value="–" sub="착공 · 시공중" />
        <Kpi label="이번 달 수금" value="–" sub="입금 확인 기준" />
        <Kpi label="미수금" value="–" sub="기한 경과" />
        <Kpi label="승인 대기" value="–" sub="알림톡 · 문자 · 견적 링크" />
      </div>
      <Card title="현장 진행표">
        <Empty>준비 중이에요. 현장 관리가 열리면 진행 현장이 여기에 표시돼요.</Empty>
      </Card>
    </div>
  );
}
