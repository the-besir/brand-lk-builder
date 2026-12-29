# 새 화면(2026-12-27)이 부르지만 서버에 아직 없는 API

2026-12-27 기준으로 문자 · 알림톡을 뺀 나머지는 모두 server/src/work 에 붙였다(1차 초벌).

- 프로젝트(projx): 마이그레이션 20261227100000_projx · 20261227110000_projx_site · 20261227120000_projx_consult
- 사무실 · 알림 설정 · 홈 · 팀 · 채팅 · 지출 · 견적계약(deal · projects · share · inquiry) · 일정판(board): 마이그레이션 20261227130000_work_all (새 테이블만 만들고 기존 테이블은 건드리지 않는다)
  - 폴더: server/src/work/{office,home,team,chat,spend,deal,board}, 스키마: server/prisma/schema/{office,home,team,staff,chat,spend,deal,board}.prisma
- `auth/me` 의 `perms`, `share/:token` 의 `extra` · `items` · `siteLogs` 도 붙였다.
- `vat/:id` 는 원래 있던 VatController 가 처리하고, `xl/sharedStrings.xml` 은 API 가 아니라 엑셀 파일 안쪽 경로를 잘못 뽑은 것이다.

없는 API 를 부르면 화면에는 "아직 준비 중인 기능이에요."가 뜬다.
문자 버튼은 `admin/src/components/message.tsx` 의 `SMS_ON` 으로 꺼 두었다.

## 문자 · 알림톡 (2026-12-29 붙임)

`messages` · `messages/:id/withdraw` · `messages/draft` · `messages/vendors` · `messages/templates` · `office/msgs` · `office/msgs/kinds/:kind` 를 붙였다.
팀원 초대 · 협력팀 일정 링크도 실제로 보낸다(솔라피 키가 없을 때만 `example: true`).
손님 안내 버튼(2026-12-29): 공정표 '시작 안내'(시작 전 공정), 품질 점검 '손님 안내'(끝내고 공개한 점검표), 손볼 곳 '손님 안내'(손님이 남긴 것 처리 뒤), 준공 확인 '손님에게 알리기', 주간 보고 · 견적 링크 '손님에게 보내기'. 일이 생기면 저절로 초안을 올리는 자동 안내는 아직 없다(누르면 초안).

## 1차 초벌에서 덜 된 것

2026-12-28 에 마친 것: `GET projects/:id/contract` 의 `terms` 와 현장 조항(인쇄 · 서명 계약서에도 들어간다),
`GET projects/:id/finishes` 의 브랜드 · 모델 · 크기 · 발주 자리, 고객 화면 미리 보기(`ShareStatus.peek` 30분 · `portal`),
일정판 `hideFromClient` 를 고객 화면에서 빼기. InteriorModule 이 견적 · 마감재 · 계약 · 수금 · 회사 서비스를 내보내 DealModule 이 같이 쓴다.

또 마친 것: 콘솔 알림 실제 발송(server/src/work/alarms: 일정 미리 알림 · 사무실 일정 알람을 1분마다 확인해 알림함에 넣는다. JOB_WORKER=off 또는 ALARMS=off 면 돌지 않는다), 알림 설정(끄기 · 짧게)을 모든 알림에 적용,
현장 채팅방 파일을 현장 자료실 '채팅방 백업' 칸에 같이 저장(자료실에서 지워도 채팅 원본은 남는다), BFF 가 content-disposition 을 넘겨 내려받기 파일 이름 유지, 부가세 화면의 사무실 지출 줄은 지출 화면으로 간다.

남은 것 (2026-12-29 정리):
- 채팅 실시간 연결: 만들지 않는다. 고객 대화는 채팅방 캡처를 올려 '요청 체크'(OCR)로 체크리스트에 넣는 방식으로 대신한다. 콘솔 채팅방은 지금처럼 3~12초 폴링
- 아침 요약 시각(briefTime) · 아침에 모아서(scheduleWhen) 알림 설정은 저장만 한다 (알림은 나중에, 보류)
- (영수증 읽기 · 창고 품목 읽기 · 상담 요약은 2026-12-28 에 실제 AI 로, 날씨는 2026-12-29 에 기상청으로 바꿈)
- 문자 · 알림톡: 붙임(2026-12-29). 반려된 템플릿 6개는 문구를 고쳐 다시 신청
- 인스타 · 스레드 DM 응대: 하지 않기로 함 (댓글 응대만)
- 협력팀 직접 가입: 가입 없이 일정 모아보기 링크로 한다(2026-12-29). 링크에서 공정마다 작업 완료 · 사진 · 메모를 보내고(VendorReport, 사진은 현장 사진에 고객 숨김), 현장 담당 · 배정 직원에게 알림, 콘솔 공정 상세에 협력팀 보고
