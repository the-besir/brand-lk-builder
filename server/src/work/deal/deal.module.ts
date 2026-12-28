import { Module } from '@nestjs/common';
import { InteriorModule } from '../../interior/interior.module';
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
 * 견적 · 마감재 · 계약 · 수금 · 회사 서비스는 InteriorModule 이 내보내는 것을 같이 쓴다.
 */
@Module({
  imports: [InteriorModule, HomeModule],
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
  ],
  exports: [DealMoneyService, DealFinishService],
})
export class DealModule {}
