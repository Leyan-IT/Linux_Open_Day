import { Module } from "@nestjs/common";
import { RealtimeModule } from "./realtime/realtime.module";
import { MonitorModule } from "./monitor/monitor.module";
import { ParticipantsModule } from "./participants/participants.module";
import { TerminalModule } from "./terminal/terminal.module";

@Module({
  imports: [RealtimeModule, MonitorModule, ParticipantsModule, TerminalModule],
})
export class AppModule {}
