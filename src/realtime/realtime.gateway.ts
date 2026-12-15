
import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Inject, Injectable } from '@nestjs/common';
import { Server, Socket } from 'socket.io';
import { randomUUID } from 'node:crypto';
import { MonitorService } from '../monitor/monitor.service';
import { ParticipantStore } from '../participants/participant.store';

interface Identity {
  id: string;
  username: string;
  firstName: string;
  lastName: string;
  year: string;
}

const CHALLENGE_ANSWERS = [3, 2, 0, 3, 0, 2, 1, 3, 1, 0];

@WebSocketGateway({ cors: { origin: '*' }, transports: ['websocket', 'polling'] })
@Injectable()
export class RealtimeGateway {
  @WebSocketServer() server!: Server;
  private readonly identities = new Map<string, Identity>();
  private readonly stressJobs = new Map<string, NodeJS.Timeout>();

  private readonly store: ParticipantStore;
  private readonly monitor: MonitorService;

  constructor(
    @Inject(ParticipantStore) store: ParticipantStore,
    @Inject(MonitorService) monitor: MonitorService,
  ) {
    this.store = store;
    this.monitor = monitor;
  }

  @SubscribeMessage('join')
  async join(@ConnectedSocket() socket: Socket, @MessageBody() body: Partial<Identity> = {}) {
    const firstName = this.clean(body.firstName, 30);
    const lastName = this.clean(body.lastName, 30);
    const year = this.clean(body.year, 30);
    if (!firstName || !lastName || !year) {
      socket.emit('error-message', 'الاسم والكنية والسنة الدراسية مطلوبة.');
      return;
    }
    const requestedId = randomUUID();
    const participant = await this.store.findOrCreate(requestedId, firstName, lastName, year);
    const id = participant.id;
    const username = `${participant.firstName ?? firstName} ${participant.lastName ?? lastName}`;
    this.identities.set(socket.id, {
      id,
      username,
      firstName: participant.firstName ?? firstName,
      lastName: participant.lastName ?? lastName,
      year,
    });
    this.updateConnections();
    this.audit('JOIN', socket, `${username} (${this.translateAcademicYear(year)})`);
    socket.emit('joined', {
      id,
      username,
      firstName: participant.firstName ?? firstName,
      lastName: participant.lastName ?? lastName,
      year,
      tux: participant.tux ?? 0,
      usedRewards: participant.usedRewards ?? [],
      usedCommands: participant.usedCommands ?? [],
      answeredChallenges: participant.answeredChallenges ?? [],
      challengeProgress: participant.challengeProgress ?? participant.answeredChallenges ?? [],
      challengeCompleted: participant.challengeCompleted ?? false,
    });
    await this.emitLeaderboard();
  }

  @SubscribeMessage('get-leaderboard')
  async getLeaderboard(@ConnectedSocket() socket: Socket) {
    const leaderboard = await this.getConnectedLeaderboard();
    socket.emit('leaderboard', leaderboard);
  }

  @SubscribeMessage('get-challenge-progress')
  async getChallengeProgress(@ConnectedSocket() socket: Socket) {
    const identity = this.identities.get(socket.id);
    if (!identity) return;
    const participant = await this.store.findById(identity.id);
    socket.emit('challenge-progress', {
      challengeProgress: participant?.challengeProgress ?? participant?.answeredChallenges ?? [],
      answeredChallenges: participant?.answeredChallenges ?? [],
      challengeCompleted: participant?.challengeCompleted ?? false,
    });
  }

  @SubscribeMessage('complete-challenge')
  async completeChallenge(@ConnectedSocket() socket: Socket) {
    const identity = this.identities.get(socket.id);
    if (!identity) return;
    const result = await this.store.completeChallenge(identity.id);
    socket.emit('challenge-progress', {
      challengeProgress: result.participant?.challengeProgress ?? [],
      answeredChallenges: result.participant?.answeredChallenges ?? [],
      challengeCompleted: true,
    });
  }

  @SubscribeMessage('claim-code')
  async claimCode(
    @ConnectedSocket() socket: Socket,
    @MessageBody() body: { code?: string; targets?: number } = {},
  ) {
    const identity = this.identities.get(socket.id);
    if (!identity) return;
    const code = this.clean(body.code, 30).toLowerCase();
    const targets = Number.isFinite(Number(body.targets)) ? Math.max(0, Math.floor(Number(body.targets))) : 1;
    const result = await this.store.claimCode(identity.id, code, targets);
    socket.emit('reward-result', {
      ok: result.ok,
      added: result.added,
      total: result.total,
      message: result.ok
        ? `تمت إضافة ${result.added} tux إلى رصيدك!`
        : 'الكود غير صحيح أو تم استخدامه سابقاً.',
    });
    if (result.ok) await this.emitLeaderboard();
  }

  @SubscribeMessage('claim-server-command')
  async claimServerCommand(
    @ConnectedSocket() socket: Socket,
    @MessageBody() body: { command?: string } = {},
  ) {
    const identity = this.identities.get(socket.id);
    if (!identity) return;
    const allowed = new Set(['pwd', 'ls', 'whoami', 'uname', 'uptime', 'fastfetch']);
    const command = this.clean(body.command, 30);
    if (!allowed.has(command)) {
      socket.emit('reward-result', { ok: false, added: 0, total: 0, message: 'أمر غير مدعوم.' });
      return;
    }
    const result = await this.store.claimCommand(identity.id, command);
    socket.emit('reward-result', {
      ok: result.ok,
      added: result.added,
      total: result.total,
      command,
      message: result.ok ? 'أحسنت! تمت إضافة 1 tux لهذا الأمر.' : 'لقد استخدمت هذا الأمر من قبل.',
    });
    if (result.ok) await this.emitLeaderboard();
  }

  @SubscribeMessage('claim-challenge-answer')
  async claimChallengeAnswer(
    @ConnectedSocket() socket: Socket,
    @MessageBody() body: { questionIndex?: number; answerIndex?: number } = {},
  ) {
    const identity = this.identities.get(socket.id);
    if (!identity) return;
    const participant = await this.store.findById(identity.id);
    if (participant?.challengeCompleted) {
      socket.emit('challenge-result', {
        correct: false,
        ok: false,
        total: participant.tux ?? 0,
        challengeProgress: participant.challengeProgress ?? [],
        challengeCompleted: true,
        message: 'لقد أكملت التحدي مسبقاً.',
      });
      return;
    }
    const questionIndex = Number(body.questionIndex);
    const answerIndex = Number(body.answerIndex);
    if (!Number.isInteger(questionIndex) || questionIndex < 0 || questionIndex >= CHALLENGE_ANSWERS.length) {
      socket.emit('reward-result', { ok: false, added: 0, total: 0, message: 'سؤال غير صالح.' });
      return;
    }
    if (CHALLENGE_ANSWERS[questionIndex] !== answerIndex) {
      const result = await this.store.claimChallengeAnswer(identity.id, questionIndex, false);
      socket.emit('challenge-result', {
        correct: false,
        ok: false,
        total: result.total,
        challengeProgress: result.participant?.challengeProgress ?? [],
        challengeCompleted: result.participant?.challengeCompleted ?? false,
        message: 'إجابة غير صحيحة. حاول مرة أخرى!',
      });
      return;
    }
    const result = await this.store.claimChallengeAnswer(identity.id, questionIndex, true);
    socket.emit('challenge-result', {
      correct: true,
      ok: result.ok,
      added: result.added,
      total: result.total,
      challengeProgress: result.participant?.challengeProgress ?? [],
      challengeCompleted: result.participant?.challengeCompleted ?? false,
      message: result.ok ? 'إجابة صحيحة! حصلت على 1 tux.' : 'أجبت عن هذا السؤال مسبقاً.',
    });
    if (result.ok) await this.emitLeaderboard();
  }

  @SubscribeMessage('stress')
  stress(@ConnectedSocket() socket: Socket, @MessageBody() body: { kind?: string }) {
    const identity = this.identities.get(socket.id);
    if (!identity) return;
    const kind = body?.kind === 'cpu' ? 'cpu' : body?.kind === 'memory' ? 'memory' : 'burst';
    this.audit('DEMO', socket, `${identity.username} requested ${kind} demo`);
    this.server.emit('demo-status', { kind, name: identity.username, status: 'started', at: new Date().toISOString() });
    this.stopStress(socket.id);
    const end = Date.now() + 5000;
    if (kind === 'cpu') {
      const timer = setInterval(() => {
        let value = 0;
        while (Date.now() < end) value += Math.sqrt(Math.random());
        void value;
      }, 20);
      this.stressJobs.set(socket.id, timer);
    } else if (kind === 'memory') {
      const chunks: Buffer[] = [];
      const timer = setInterval(() => {
        if (Date.now() < end) chunks.push(Buffer.alloc(1024 * 1024, 1));
        else chunks.length = 0;
      }, 150);
      this.stressJobs.set(socket.id, timer);
    } else {
      const timer = setInterval(() => {
        if (Date.now() >= end) {
          clearInterval(timer);
          this.stressJobs.delete(socket.id);
          return;
        }
        for (let i = 0; i < 250; i++) this.server.emit('demo-tick', { at: new Date().toISOString() });
      }, 250);
      this.stressJobs.set(socket.id, timer);
    }
    setTimeout(() => {
      this.stopStress(socket.id);
      this.server.emit('demo-status', { kind, name: identity.username, status: 'finished', at: new Date().toISOString() });
    }, 5200);
  }

  handleDisconnect(socket: Socket): void {
    const identity = this.identities.get(socket.id);
    this.stopStress(socket.id);
    this.identities.delete(socket.id);
    this.updateConnections();
    if (identity) {
      this.audit('LEAVE', socket, `${identity.username} (${this.translateAcademicYear(identity.year)})`);
    }
    void this.emitLeaderboard();
  }

  private async emitLeaderboard(): Promise<void> {
    const leaderboard = await this.getConnectedLeaderboard();
    this.server.emit('leaderboard', leaderboard);
  }

  private async getConnectedLeaderboard(): Promise<Array<{ username: string; year: string; tux: number }>> {
    const onlineIds = [...new Set([...this.identities.values()].map((identity) => identity.id))];
    return this.store.getLiveLeaderboard(onlineIds, 10);
  }

  private stopStress(socketId: string): void {
    const timer = this.stressJobs.get(socketId);
    if (timer) clearInterval(timer);
    this.stressJobs.delete(socketId);
  }

  private updateConnections(): void {
    if (this.monitor) this.monitor.setConnections(this.identities.size);
  }

  private clean(value: unknown, max: number): string {
    return typeof value === 'string' ? value.trim().replace(/[<>]/g, '').slice(0, max) : '';
  }

  private translateAcademicYear(year: string): string {
    const translations: Record<string, string> = {
      'السنة الأولى': 'First Year',
      'السنة الثانية': 'Second Year',
      'السنة الثالثة': 'Third Year',
      'السنة الرابعة': 'Fourth Year',
      'السنة الخامسة': 'Fifth Year',
      'دراسات عليا': 'Graduate Studies',
    };
    return translations[year] ?? year;
  }

  private audit(event: string, socket: Socket, detail: string): void {
    console.log(`[AUDIT] ${event} | ${detail} | ip=${socket.handshake.address}`);
  }
}
