import { Module } from '@nestjs/common';
import { AiModule } from '../../ai/ai.module';
import { InteriorModule } from '../../interior/interior.module';
import { BoardModule } from '../board/board.module';
import { OfficeModule } from '../office/office.module';
import { WorkLib } from '../work-lib';
import { WorkModule } from '../work.module';
import { AssistantActions } from './assistant-actions';
import { AssistantContext } from './assistant-context';
import { AssistantEstimates } from './assistant-estimate';
import { AssistantController } from './assistant.controller';
import { AssistantService } from './assistant.service';

/**
 * AI 비서 (api/v1/assistant). 제안 반영은 사무실(OfficeService) · 현장 메모(SiteService) ·
 * 체크리스트(ChecklistService) · 견적(EstimatesService)을 그대로 불러 권한 · 검사 · 감사 기록이 화면과 같다.
 */
@Module({
  imports: [AiModule, InteriorModule, OfficeModule, BoardModule, WorkModule],
  controllers: [AssistantController],
  providers: [
    AssistantService,
    AssistantContext,
    AssistantEstimates,
    AssistantActions,
    WorkLib,
  ],
})
export class AssistantModule {}
