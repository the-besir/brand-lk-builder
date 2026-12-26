# 새 화면(2026-12-27)이 부르지만 서버에 아직 없는 API

화면 코드에서 자동으로 뽑은 목록이라 몇 개는 빠지거나 다를 수 있다. 응답 모양은 부르는 파일의 타입과 the-besir-demo 의 `packages/lk-web/src/demo.ts` · `lk/public/demo/data.json`(샘플 응답)을 보면 된다.
없는 API 를 부르면 화면에는 "아직 준비 중인 기능이에요."가 뜬다.

같이 필요한 것: `auth/me` 의 `perms`(팀 권한 항목, 없으면 막지 않음), DB `ProjectStatus` 에 `QUOTING` · `HALTED` · `ON_HOLD`, `share/:token` 의 `extra` · `items` · `siteLogs`(없으면 그 구획만 안 보임).
문자 버튼은 `admin/src/components/message.tsx` 의 `SMS_ON` 으로 꺼 두었다.

## board (18)

- `board/checklist` ← admin/components/board-checklist.tsx
- `board/checklist/:id` ← admin/components/board-checklist.tsx
- `board/checklist/from-schedule` ← admin/components/board-checklist.tsx
- `board/checklist/reorder` ← admin/components/board-checklist.tsx
- `board/checklist/sort` ← admin/components/board-checklist.tsx
- `board/checklist/templates` ← admin/components/board-checklist.tsx
- `board/checklist/templates/:id` ← admin/components/board-checklist.tsx
- `board/checklist/templates/remove` ← admin/components/board-checklist.tsx
- `board/checklist/templates/set` ← admin/components/board-checklist.tsx
- `board/checklist/to-store` ← admin/components/board-checklist.tsx
- `board/colors` ← admin/components/board-dialogs.tsx
- `board/copy` ← admin/components/board-dialogs.tsx
- `board/meta` ← admin/components/board-lib.tsx
- `board/notice` ← admin/components/project-notice.tsx
- `board/overview` ← admin/app/(console)/sched/page.tsx, admin/app/print/board/page.tsx, admin/components/board-dialogs.tsx
- `board/prefs` ← admin/components/board-lib.tsx
- `board/projects/:id` ← admin/app/print/schedule/[id]/page.tsx, admin/components/board-checklist.tsx, admin/components/board-dialogs.tsx
- `board/trades` ← admin/components/board-dialogs.tsx

## chat (17)

- `chat/files` ← admin/components/chat-room.tsx
- `chat/files/:id/url` ← admin/components/chat-room.tsx
- `chat/members` ← admin/app/(console)/chat/page.tsx
- `chat/messages/:id` ← admin/components/chat-room.tsx
- `chat/messages/:id/redact` ← admin/components/chat-room.tsx
- `chat/projects/startable` ← admin/app/(console)/chat/page.tsx
- `chat/rooms` ← admin/app/(console)/chat/page.tsx
- `chat/rooms/:id` ← admin/components/chat-room.tsx
- `chat/rooms/:id/candidates` ← admin/components/chat-room.tsx
- `chat/rooms/:id/export` ← admin/components/chat-room.tsx
- `chat/rooms/:id/messages` ← admin/components/chat-room.tsx
- `chat/rooms/:id/participants` ← admin/components/chat-room.tsx
- `chat/rooms/:id/photos` ← admin/components/chat-room.tsx
- `chat/rooms/:id/search` ← admin/components/chat-room.tsx
- `chat/rooms/by-project/:id` ← admin/app/(console)/chat/page.tsx, admin/components/chat-room.tsx
- `chat/search` ← admin/app/(console)/chat/page.tsx
- `chat/summary` ← admin/components/lk-alerts.tsx, admin/components/lk-week.tsx

## deal (21)

- `deal/:id/finish` ← admin/components/finish-tab.tsx
- `deal/:id/finish/from-estimate` ← admin/components/projx-deal-kit.tsx
- `deal/:id/finish/groups` ← admin/components/finish-tab.tsx
- `deal/:id/finish/standard` ← admin/components/finish-tab.tsx
- `deal/:id/finish/standard/save` ← admin/components/finish-tab.tsx
- `deal/:id/guide` ← admin/components/projx-quote.tsx
- `deal/:id/money` ← admin/components/projx-money.tsx
- `deal/:id/money/:id` ← admin/components/projx-money.tsx
- `deal/:id/orders` ← admin/components/projx-order.tsx
- `deal/:id/orders/collect` ← admin/components/finish-tab.tsx
- `deal/:id/orders/sort` ← admin/components/projx-order.tsx
- `deal/:id/quotes` ← admin/components/estimate-editor.tsx, admin/components/projx-deal-kit.tsx
- `deal/:id/quotes/:id/label` ← admin/components/estimate-editor.tsx
- `deal/:id/quotes/:id/state` ← admin/components/estimate-editor.tsx
- `deal/:id/quotes/past` ← admin/components/projx-quote.tsx
- `deal/config` ← admin/components/projx-money.tsx, admin/components/projx-order.tsx, admin/components/projx-warehouse.tsx
- `deal/copy/:id` ← admin/components/projx-deal-kit.tsx
- `deal/standard` ← admin/components/finish-tab.tsx
- `deal/trades` ← admin/components/company-trades.ts
- `deal/warehouse-sort` ← admin/components/projx-warehouse.tsx
- `deal/warehouse/:id` ← admin/components/projx-warehouse.tsx

## home (16)

- `home/feedback` ← admin/components/lk-pulse.tsx
- `home/groups` ← admin/components/lk-work.tsx
- `home/items` ← admin/components/client-items.tsx
- `home/layout` ← admin/components/lk-work.tsx
- `home/logo` ← admin/components/lk-logos.tsx
- `home/materials/:id` ← admin/app/print/finish/[id]/page.tsx, admin/components/finish-tab.tsx
- `home/memos` ← admin/components/lk-work.tsx
- `home/notice` ← admin/components/lk-notice.tsx
- `home/notice/:id/dismiss` ← admin/components/lk-notice.tsx
- `home/notices` ← admin/components/lk-notice.tsx
- `home/pulse` ← admin/components/lk-pulse.tsx
- `home/task-alarm` ← admin/components/lk-task-alarm.tsx
- `home/today` ← admin/app/(console)/page.tsx
- `home/warehouse` ← admin/components/projx-order.tsx, admin/components/projx-warehouse.tsx
- `home/warehouse/:id` ← admin/components/projx-warehouse.tsx
- `home/warehouse/example` ← admin/components/projx-warehouse.tsx

## inquiry (2)

- `inquiry/form` ← admin/components/projx-inquiry.tsx, landing/app/inquiry/page.tsx
- `inquiry/stats` ← admin/components/projx-inquiry.tsx

## messages (4)

- `messages` ← admin/components/message.tsx
- `messages/:id/withdraw` ← admin/components/message.tsx
- `messages/draft` ← admin/components/message.tsx
- `messages/vendors` ← admin/app/(console)/sched/page.tsx

## notifications (1)

- `notifications/preferences` ← admin/components/lk-alerts.tsx

## office (18)

- `office/base` ← admin/components/office-lib.ts
- `office/calendar` ← admin/components/office-calendar.tsx
- `office/drive` ← admin/components/office-drive.tsx
- `office/events` ← admin/components/office-add-dialog.tsx
- `office/events/:id` ← admin/components/office-add-dialog.tsx, admin/components/office-calendar.tsx
- `office/leave` ← admin/components/office-leave.tsx
- `office/leave/basis` ← admin/components/office-leave.tsx
- `office/leave/grants/:id` ← admin/components/office-leave.tsx
- `office/logs` ← admin/components/office-logs.tsx
- `office/logs/:id/shared` ← admin/components/office-logs.tsx
- `office/logs/projects` ← admin/components/office-logs.tsx
- `office/memo-folders` ← admin/components/office-memos.tsx
- `office/memo-folders/remove` ← admin/components/office-memos.tsx
- `office/memos` ← admin/components/lk-work.tsx, admin/components/office-memo-dialog.tsx, admin/components/office-memos.tsx
- `office/memos/:id` ← admin/components/office-memo-dialog.tsx, admin/components/office-memos.tsx
- `office/msgs` ← admin/components/office-msgs.tsx
- `office/msgs/kinds/:id` ← admin/components/office-msgs.tsx
- `office/todos` ← admin/components/lk-work.tsx, admin/components/office-todo.tsx

## projects (9)

- `projects/:id/contract/terms` ← admin/components/projx-contract-terms.tsx
- `projects/:id/finishes/:id/extra` ← admin/components/finish-tab.tsx
- `projects/:id/share/comments` ← admin/components/projx-site.tsx, admin/components/share-studio.tsx
- `projects/:id/share/comments/:id` ← admin/components/share-studio.tsx
- `projects/:id/share/comments/seen` ← admin/components/share-studio.tsx
- `projects/:id/share/extra` ← admin/components/projx-tools.tsx, admin/components/share-studio.tsx
- `projects/:id/share/picks` ← admin/components/share-studio.tsx
- `projects/:id/share/picks/:id` ← admin/components/share-studio.tsx
- `projects/:id/share/picks/design` ← admin/components/share-studio.tsx

## projx (35)

- `projx` ← admin/app/(console)/proj/[id]/page.tsx, admin/components/lk-project-actions.tsx, admin/components/lk-work.tsx
- `projx/:id` ← admin/app/print/book/[id]/page.tsx, admin/app/print/receipt/[id]/page.tsx, admin/components/projx-as.tsx
- `projx/:id/consult` ← admin/components/projx-consult.tsx
- `projx/:id/consult/logs` ← admin/components/projx-consult.tsx
- `projx/:id/consult/logs/:id` ← admin/components/projx-consult.tsx
- `projx/:id/consult/logs/:id/summary` ← admin/components/projx-consult.tsx
- `projx/:id/consult/pending` ← admin/components/projx-consult.tsx
- `projx/:id/consult/quote` ← admin/components/projx-consult.tsx
- `projx/:id/drive` ← admin/components/projx-site.tsx, admin/components/projx-tools.tsx, admin/components/share-studio.tsx
- `projx/:id/labor` ← admin/components/projx-site-labor.tsx
- `projx/:id/labor/copy` ← admin/components/projx-site-labor.tsx
- `projx/:id/money` ← admin/app/print/book/[id]/page.tsx, admin/app/print/receipt/[id]/page.tsx
- `projx/:id/photos` ← admin/app/print/book/[id]/page.tsx, admin/components/projx-drive-photos.tsx, admin/components/projx-site.tsx
- `projx/:id/pin` ← admin/components/projx-list.tsx
- `projx/:id/purge` ← admin/components/projx-list.tsx
- `projx/:id/qr` ← admin/components/site-qr.tsx
- `projx/:id/qr/confirm` ← admin/components/site-qr.tsx
- `projx/:id/restore` ← admin/components/projx-list.tsx
- `projx/:id/site` ← admin/app/print/book/[id]/page.tsx, admin/components/projx-site.tsx
- `projx/:id/site/logs` ← admin/components/projx-site.tsx
- `projx/:id/site/logs/:id` ← admin/components/projx-site.tsx
- `projx/:id/site/to-drive` ← admin/components/projx-site.tsx
- `projx/as/:id/extra` ← admin/components/projx-as.tsx
- `projx/as/:id/notes` ← admin/components/projx-as.tsx
- `projx/as/extras` ← admin/components/projx-as.tsx
- `projx/config` ← admin/components/projx-as.tsx, admin/components/projx-consult.tsx, admin/components/projx-kit.tsx
- `projx/config/as` ← admin/components/projx-as.tsx
- `projx/config/copy` ← admin/components/lk-project-actions.tsx
- `projx/config/labels` ← admin/components/projx-list.tsx
- `projx/config/tabs` ← admin/app/(console)/proj/[id]/page.tsx
- `projx/memos` ← admin/components/projx-calc.tsx, admin/components/projx-site-memo.tsx
- `projx/memos/:id` ← admin/components/projx-site-memo.tsx
- `projx/pins` ← admin/components/lk-work.tsx, admin/components/projx-list.tsx
- `projx/quick` ← admin/components/projx-as.tsx, admin/components/projx-consult.tsx
- `projx/trash` ← admin/components/projx-list.tsx

## share (3)

- `share/:id/comments` ← landing/app/p/[token]/actions.ts
- `share/:id/items` ← landing/app/p/[token]/actions.ts
- `share/:id/notice` ← landing/app/p/[token]/actions.ts

## site-qr (1)

- `site-qr/:id` ← landing/app/w/[token]/actions.ts, landing/app/w/[token]/page.tsx

## spend (22)

- `spend` ← admin/components/spend-form.tsx
- `spend/:id` ← admin/components/spend-dialogs.tsx, admin/components/spend-income.tsx, admin/components/spend-list.tsx
- `spend/:id/invoice` ← admin/components/spend-list.tsx
- `spend/:id/split` ← admin/components/spend-dialogs.tsx
- `spend/attendance` ← admin/components/spend-form.tsx
- `spend/boot` ← admin/components/spend-lib.tsx
- `spend/bulk` ← admin/components/spend-form.tsx
- `spend/cards` ← admin/components/spend-dialogs.tsx
- `spend/due` ← admin/components/office-calendar.tsx
- `spend/import` ← admin/components/spend-dialogs.tsx
- `spend/incomes` ← admin/components/spend-income.tsx, admin/components/spend-reports.tsx
- `spend/list` ← admin/components/spend-dialogs.tsx, admin/components/spend-list.tsx, admin/components/spend-settle.tsx
- `spend/paid` ← admin/components/spend-list.tsx, admin/components/spend-settle.tsx
- `spend/prices` ← admin/components/spend-dialogs.tsx
- `spend/prices/alias` ← admin/components/spend-dialogs.tsx
- `spend/project` ← admin/components/spend-form.tsx
- `spend/receipt/read` ← admin/components/spend-form.tsx
- `spend/recurring` ← admin/components/spend-dialogs.tsx
- `spend/recurring/:id` ← admin/components/spend-dialogs.tsx
- `spend/settle/:id` ← admin/app/print/book/[id]/page.tsx
- `spend/settle/:id/:id` ← admin/components/spend-settle.tsx
- `spend/trades` ← admin/components/spend-form.tsx

## team (28)

- `team/invites` ← admin/components/team-members.tsx
- `team/invites/:id` ← admin/components/team-members.tsx
- `team/invites/:id/resend` ← admin/components/team-members.tsx
- `team/invites/open/:id` ← admin/app/login/join/[token]/page.tsx
- `team/invites/open/:id/accept` ← admin/app/login/join/[token]/page.tsx
- `team/job-roles` ← admin/components/team-org.tsx
- `team/job-roles/:id` ← admin/components/team-org.tsx
- `team/members/:id` ← admin/components/team-members.tsx
- `team/members/:id/leave` ← admin/components/team-members.tsx
- `team/members/:id/password` ← admin/components/team-members.tsx
- `team/members/order` ← admin/components/team-members.tsx
- `team/org` ← admin/components/team-members.tsx
- `team/overview` ← admin/components/team-members.tsx
- `team/project-teams` ← admin/components/team-org.tsx
- `team/project-teams/:id` ← admin/components/team-org.tsx
- `team/role-perms` ← admin/components/team-org.tsx
- `team/role-perms/undo` ← admin/components/team-org.tsx
- `team/teams` ← admin/components/team-org.tsx
- `team/teams/:id` ← admin/components/team-org.tsx
- `team/vendor-view/:id` ← landing/app/v/[token]/page.tsx
- `team/vendors` ← admin/components/team-vendors.tsx
- `team/vendors/:id` ← admin/components/team-vendors.tsx
- `team/vendors/:id/link` ← admin/components/board-dialogs.tsx, admin/components/team-vendors.tsx
- `team/vendors/:id/link/send` ← admin/components/team-vendors.tsx
- `team/vendors/:id/members` ← admin/components/team-vendors.tsx
- `team/vendors/import` ← admin/components/team-import.tsx
- `team/vendors/link-setting` ← admin/components/team-vendors.tsx
- `team/vendors/remove` ← admin/components/team-vendors.tsx

## vat (1)

- `vat/:id` ← admin/components/vat-panel.tsx

## xl (1)

- `xl/sharedStrings.xml` ← admin/components/team-import.tsx
