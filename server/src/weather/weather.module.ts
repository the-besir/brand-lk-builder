import { Module } from '@nestjs/common';
import { WeatherService } from './weather.service';

/** 기상청 날씨 (홈 머리 · 오늘 현장) */
@Module({
  providers: [WeatherService],
  exports: [WeatherService],
})
export class WeatherModule {}
