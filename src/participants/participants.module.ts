import { Module } from "@nestjs/common";
import { ParticipantStore } from "./participant.store";

@Module({
  providers: [ParticipantStore],
  exports: [ParticipantStore],
})
export class ParticipantsModule {}
