# 새 화면(2026-12-27)이 부르지만 서버에 아직 없는 API

2026-12-27 기준으로 문자 · 알림톡을 뺀 나머지는 모두 server/src/work 에 붙였다(1차 초벌).

- 프로젝트(projx): 마이그레이션 20261227100000_projx · 20261227110000_projx_site · 20261227120000_projx_consult
- 사무실 · 알림 설정 · 홈 · 팀 · 채팅 · 지출 · 견적계약(deal · projects · share · inquiry) · 일정판(board): 마이그레이션 20261227130000_work_all (새 테이블만 만들고 기존 테이블은 건드리지 않는다)
  - 폴더: server/src/work/{office,home,team,chat,spend,deal,board}, 스키마: server/prisma/schema/{office,home,team,staff,chat,spend,deal,board}.prisma
- `auth/me` 의 `perms`, `share/:token` 의 `extra` · `items` · `siteLogs` 도 붙였다.
- `vat/:id` 는 원래 있던 VatController 가 처리하고, `xl/sharedStrings.xml` 은 API 가 아니라 엑셀 파일 안쪽 경로를 잘못 뽑은 것이다.

없는 API 를 부르면 화면에는 "아직 준비 중인 기능이에요."가 뜬다.
문자 버튼은 `admin/src/components/message.tsx` 의 `SMS_ON` 으로 꺼 두었다.

## 남은 것: 문자 · 알림톡 (일부러 뺐다)

- `messages` ← admin/components/message.tsx
- `messages/:id/withdraw` ← admin/components/message.tsx
- `messages/draft` ← admin/components/message.tsx
- `messages/vendors` ← admin/app/(console)/sched/page.tsx
- `office/msgs` ← admin/components/office-msgs.tsx
- `office/msgs/kinds/:id` ← admin/components/office-msgs.tsx

알림톡으로 보내는 자리(초대, 협력팀 일정 링크 보내기)는 보내지 않고 `example: true` 만 돌려준다.

## 1차 초벌에서 덜 된 것

- 기존 API 가 새 칸을 아직 안 돌려준다: `GET projects/:id/contract` 의 `terms`(계약 조항 화면 첫 열기), `GET projects/:id/finishes` 의 브랜드 · 모델 · 크기. deal 쪽(`DealMiscService.contract`, `DealFinishService.list`)에 새 모양이 있으니 기존 서비스가 그걸 쓰게 바꾸면 된다.
- 고객 화면 미리보기 링크(`ShareStatus.peek` · `portal`)
- 사무실 지출은 Expense.projectId 가 필수라 SpendEntry 에 따로 두어 부가세 · 월마감에 안 잡힌다. spend-dialogs 의 첨부 · 상태 바꾸기는 `expenses/:id/*` 를 불러 사무실 지출에서 404 가 난다(`spend/:id/files` 로 바꾸면 된다).
- 알림이 실제로 나가지 않는 것: 일정 미리 알림(HomeTaskAlarm), 사무실 일정 알람, 알림 설정에 따른 거르기
- 채팅 첨부의 드라이브 백업, 실시간 연결(지금은 폴링)
- 날씨(home/today), 영수증 읽기, 창고 품목 읽기, 상담 요약은 예시 값(AI 2차)
- 일정판의 `hideFromClient` 는 저장만 하고 고객 화면에서 아직 안 숨긴다
- admin BFF 가 `content-disposition` 을 넘기지 않아 회사 자료실 내려받기에 파일 이름이 빠진다
