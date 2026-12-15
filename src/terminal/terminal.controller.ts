import { Body, Controller, Post, Req } from "@nestjs/common";
import { RequestWithNetworkInfo, TerminalService } from "./terminal.service";

@Controller("terminal")
export class TerminalController {
  constructor(private readonly terminalService: TerminalService) {}

  @Post("execute")
  execute(
    @Req() request: RequestWithNetworkInfo,
    @Body() body: { command?: unknown; code?: unknown },
  ) {
    return this.terminalService.execute(request, body);
  }
}
