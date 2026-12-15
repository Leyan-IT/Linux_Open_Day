import { Controller, Get, Inject } from '@nestjs/common';
import { MonitorService } from './monitor.service';

@Controller('metrics')
export class MetricsController {
  private readonly monitor: MonitorService;

  constructor(@Inject(MonitorService) monitor: MonitorService) {
    this.monitor = monitor;
  }

  @Get()
  getMetrics() {
    return this.monitor.getSnapshot();
  }
}
