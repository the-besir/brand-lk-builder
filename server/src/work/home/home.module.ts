import { Module } from '@nestjs/common';
import { AiModule } from '../../ai/ai.module';
import { WeatherModule } from '../../weather/weather.module';
import { WorkLib } from '../work-lib';
import { HomeAssetService } from './home-asset.service';
import { HomeController } from './home.controller';
import { HomeWarehouseReadService } from './home-warehouse-read.service';
import { HomeNoticeService } from './home-notice.service';
import { HomeService } from './home.service';
import { HomeSummaryService } from './home-summary.service';

/**
 * 홈 묶음 (api/v1/home): 오늘 요약 · 활동 현황 · 홈 구성 · 홈 메모 · 공지 · 피드백 ·
 * 고객 가전/가구 · 마감재 보기 설정 · 현장 일정 미리 알림 · 회사 로고 · 발주 창고.
 * HomeService(고객 가전/가구 등록) · HomeAssetService(로고 파일 · 창고)는 고객 페이지 · 발주 묶음이 쓰도록 내보낸다
 */
@Module({
  imports: [AiModule, WeatherModule],
  controllers: [HomeController],
  providers: [
    HomeService,
    HomeNoticeService,
    HomeAssetService,
    HomeWarehouseReadService,
    HomeSummaryService,
    WorkLib,
  ],
  exports: [HomeService, HomeAssetService],
})
export class HomeModule {}
