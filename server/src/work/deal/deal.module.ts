import { Module } from '@nestjs/common';
import { ThrottleService } from '../../auth/throttle.service';
import { BillingService } from '../../interior/billing.service';
import { CompanyService } from '../../interior/company.service';
import { ContractService } from '../../interior/contract.service';
import { EstimatesService } from '../../interior/estimates.service';
import { FinishesService } from '../../interior/finishes.service';
import { HomeModule } from '../home/home.module';
import { WorkLib } from '../work-lib';
import {
  DealController,
  DealInquiryController,
  DealProjectsController,
  DealShareController,
} from './deal.controller';
import { DealFinishService } from './deal-finish.service';
import { DealMiscService } from './deal-misc.service';
import { DealMoneyService } from './deal-money.service';
import { DealOrderService } from './deal-order.service';
import { DealQuoteService } from './deal-quote.service';
import { DealShareService } from './deal-share.service';
import { DealStore } from './deal-store';

/**
 * 거래 묶음 (api/v1/deal): 견적 차수 · 계약 금액 · 마감재 그룹 · 발주, 그리고
 * projects/:id 아래 계약 조항 · 고객 페이지 꾸미기, 손님 쓰기(share/:token), 문의 폼 설정 · 통계.
 *
 * InteriorModule 이 BudgetService 만 내보내서, 전역 서비스만 쓰는 interior 서비스
 * (견적 · 마감재 · 계약 · 수금 · 회사 · 잠금)는 여기서 한 번 더 등록해 쓴다. 상태가 없는 서비스라 따로 있어도 같다.
 * InteriorModule 이 이것들을 내보내게 되면 이 목록에서 빼고 InteriorModule 을 가져오면 된다.
 */
@Module({
  imports: [HomeModule],
  controllers: [
    DealController,
    DealProjectsController,
    DealShareController,
    DealInquiryController,
  ],
  providers: [
    DealStore,
    DealQuoteService,
    DealMoneyService,
    DealOrderService,
    DealFinishService,
    DealShareService,
    DealMiscService,
    WorkLib,
    EstimatesService,
    FinishesService,
    BillingService,
    CompanyService,
    ContractService,
    ThrottleService,
  ],
  exports: [DealMoneyService, DealFinishService],
})
export class DealModule {}
