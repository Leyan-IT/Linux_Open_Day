import { Module } from "@nestjs/common";
import { MetricsController } from "./metrics.controller";
import { MonitorService } from "./monitor.service";

@Module({
  controllers: [MetricsController],
  providers: [MonitorService],
  exports: [MonitorService],
})
export class MonitorModule {}
