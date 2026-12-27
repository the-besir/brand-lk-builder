import { Module } from '@nestjs/common';
import { BoardController } from './board.controller';
import { BoardService } from './board.service';
import {
  ChecklistController,
  OfficeChecksController,
} from './checklist.controller';
import { ChecklistService } from './checklist.service';

/**
 * 현장 일정판(board) · 현장 체크리스트 · 사무실 화면의 체크리스트 고치기(office/checks).
 * ChecklistController(board/checklist/...) 를 BoardController 보다 먼저 둔다.
 * ChecklistService 는 사무실(office) 묶음이 할 일 목록에 체크리스트를 섞을 때 쓰도록 내보낸다.
 */
@Module({
  controllers: [ChecklistController, OfficeChecksController, BoardController],
  providers: [BoardService, ChecklistService],
  exports: [BoardService, ChecklistService],
})
export class BoardModule {}
