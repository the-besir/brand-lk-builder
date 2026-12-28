import { Module } from '@nestjs/common';
import { AiModule } from '../../ai/ai.module';
import { InteriorModule } from '../../interior/interior.module';
import { ProjxService } from '../projx.service';
import { WorkLib } from '../work-lib';
import { SpendController, SpendReportController } from './spend.controller';
import { SpendIncomeService } from './spend-income.service';
import { SpendReceiptService } from './spend-receipt.service';
import { SpendReportService } from './spend-report.service';
import { SpendService } from './spend.service';
import { SpendStore } from './spend.store';

/**
 * 지출 관리 (api/v1/spend). 부가세 화면(api/v1/vat)은 interior 의 VatController 가 이미 맡는다.
 * 지출 화면에서 현장을 바로 만들 때 ProjxService.quick 을 쓰려고 여기서도 provider 로 둔다(상태 없는 서비스라 둘이어도 괜찮다).
 * SpendReportController(settle · ledger · incomes) 를 앞에 둔다: GET spend/:id 에 잡히지 않게.
 */
@Module({
  imports: [InteriorModule, AiModule],
  controllers: [SpendReportController, SpendController],
  providers: [
    SpendService,
    SpendIncomeService,
    SpendReceiptService,
    SpendReportService,
    SpendStore,
    ProjxService,
    WorkLib,
  ],
})
export class SpendModule {}
