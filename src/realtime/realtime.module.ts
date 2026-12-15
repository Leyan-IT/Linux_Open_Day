import { Module } from "@nestjs/common";
import { MonitorModule } from "../monitor/monitor.module";
import { ParticipantsModule } from "../participants/participants.module";
import { RealtimeGateway } from "./realtime.gateway";

@Module({
  imports: [MonitorModule, ParticipantsModule],
  providers: [RealtimeGateway],
})
export class RealtimeModule {}
