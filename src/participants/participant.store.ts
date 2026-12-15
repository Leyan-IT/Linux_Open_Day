import { Injectable } from '@nestjs/common';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export interface Participant {
  id: string;
  username?: string;
  name?: string;
  firstName?: string;
  lastName?: string;
  year: string;
  firstSeenAt: string;
  lastSeenAt: string;
  tux: number;
  usedRewards: string[];
  usedCommands: string[];
  answeredChallenges: number[];
  challengeProgress?: number[];
  challengeCompleted?: boolean;
}

@Injectable()
export class ParticipantStore {
  private readonly file = join(process.cwd(), 'data', 'participants.json');
  private participants = new Map<string, Participant>();
  private loaded = false;

  async findById(id: string): Promise<Participant | undefined> {
    await this.load();
    return this.participants.get(id);
  }

  async findOrCreate(id: string, firstName: string, lastName: string, year: string): Promise<Participant> {
    await this.load();
    const now = new Date().toISOString();
    const normalizedFirstName = firstName.trim().toLowerCase();
    const normalizedLastName = lastName.trim().toLowerCase();
    const normalizedYear = year.trim();
    let existing = [...this.participants.values()].find(
      (participant) =>
        participant.firstName?.trim().toLowerCase() === normalizedFirstName &&
        participant.lastName?.trim().toLowerCase() === normalizedLastName &&
        participant.year?.trim() === normalizedYear,
    );
    if (existing) id = existing.id;
    const participant = existing
      ? {
          ...existing,
          firstName: normalizedFirstName,
          lastName: normalizedLastName,
          username: `${normalizedFirstName} ${normalizedLastName}`,
          year: normalizedYear,
          lastSeenAt: now,
          tux: existing.tux ?? 0,
          usedRewards: existing.usedRewards ?? [],
          usedCommands: existing.usedCommands ?? [],
          answeredChallenges: existing.answeredChallenges ?? [],
          challengeProgress: existing.challengeProgress ?? existing.answeredChallenges ?? [],
          challengeCompleted:
            existing.challengeCompleted ??
            (existing.challengeProgress?.length ?? existing.answeredChallenges?.length ?? 0) >= 10,
        }
      : {
          id,
          firstName: normalizedFirstName,
          lastName: normalizedLastName,
          username: `${normalizedFirstName} ${normalizedLastName}`,
          year: normalizedYear,
          firstSeenAt: now,
          lastSeenAt: now,
          tux: 0,
          usedRewards: [],
          usedCommands: [],
          answeredChallenges: [],
          challengeProgress: [],
          challengeCompleted: false,
        };
    this.participants.set(id, participant);
    await this.save();
    return participant;
  }

  async claimCode(id: string, code: string, targets = 1): Promise<{ ok: boolean; added: number; total: number; participant?: Participant }> {
    await this.load();
    const participant = this.participants.get(id);
    if (!participant) return { ok: false, added: 0, total: 0 };

    const normalized = code.trim().toLowerCase();
    const usedRewards = participant.usedRewards ?? [];
    const codeRewards: Record<string, string> = {
      'l1nux_d4y{d1str0_hunt3r}': 'distro',
      'l1nux_d4y{g4m3s_z0n3}': 'games',
      'l1nux_d4y{w0rksh0p_pr0}': 'workshop',
      'l1nux_d4y{pl4y_t1m3}': 'play',
    };
    const reward = codeRewards[normalized];

    let added = 0;
    if (reward === 'distro' || reward === 'games') {
      if (!usedRewards.includes(reward)) {
        if (reward === 'distro') {
          if (targets < 1 || targets > 500) {
            return { ok: false, added: 0, total: participant.tux ?? 0, participant };
          }
          added = targets;
        } else {
          added = 1;
        }
        usedRewards.push(reward);
      }
    } else if (reward === 'workshop') {
      if (!usedRewards.includes(reward)) {
        added = 10;
        usedRewards.push(reward);
      }
    } else if (reward === 'play') {
      if (!usedRewards.includes(reward) && targets > 0 && targets <= 500) {
        added = targets;
        usedRewards.push(reward);
      }
    } else {
      return { ok: false, added: 0, total: participant.tux ?? 0, participant };
    }

    if (added > 0) {
      participant.tux = (participant.tux ?? 0) + added;
      participant.usedRewards = usedRewards;
      participant.lastSeenAt = new Date().toISOString();
      this.participants.set(id, participant);
      await this.save();
      return { ok: true, added, total: participant.tux, participant };
    }
    return { ok: false, added: 0, total: participant.tux ?? 0, participant };
  }

  async claimCommand(id: string, command: string): Promise<{ ok: boolean; added: number; total: number; participant?: Participant }> {
    await this.load();
    const participant = this.participants.get(id);
    if (!participant) return { ok: false, added: 0, total: 0 };
    const usedCommands = participant.usedCommands ?? [];
    if (usedCommands.includes(command)) return { ok: false, added: 0, total: participant.tux ?? 0, participant };
    usedCommands.push(command);
    participant.usedCommands = usedCommands;
    participant.tux = (participant.tux ?? 0) + 1;
    participant.lastSeenAt = new Date().toISOString();
    this.participants.set(id, participant);
    await this.save();
    return { ok: true, added: 1, total: participant.tux, participant };
  }

  async claimChallengeAnswer(
    id: string,
    questionIndex: number,
    correct = false,
  ): Promise<{ ok: boolean; added: number; total: number; participant?: Participant }> {
    await this.load();
    const participant = this.participants.get(id);
    if (!participant) return { ok: false, added: 0, total: 0 };
    if (questionIndex < 0 || questionIndex >= 10) {
      return { ok: false, added: 0, total: participant.tux ?? 0, participant };
    }
    if (participant.challengeCompleted) {
      return { ok: false, added: 0, total: participant.tux ?? 0, participant };
    }

    const progress = participant.challengeProgress ?? [];
    if (progress.includes(questionIndex)) {
      return { ok: false, added: 0, total: participant.tux ?? 0, participant };
    }
    if (!progress.includes(questionIndex)) {
      progress.push(questionIndex);
    }
    participant.challengeProgress = progress;
    participant.challengeCompleted = progress.length >= 10;

    const answered = participant.answeredChallenges ?? [];
    if (!correct) {
      participant.answeredChallenges = answered;
      participant.lastSeenAt = new Date().toISOString();
      this.participants.set(id, participant);
      await this.save();
      return { ok: false, added: 0, total: participant.tux ?? 0, participant };
    }
    if (answered.includes(questionIndex)) {
      participant.answeredChallenges = answered;
      participant.lastSeenAt = new Date().toISOString();
      this.participants.set(id, participant);
      await this.save();
      return { ok: false, added: 0, total: participant.tux ?? 0, participant };
    }
    answered.push(questionIndex);
    participant.answeredChallenges = answered;
    participant.tux = (participant.tux ?? 0) + 1;
    participant.lastSeenAt = new Date().toISOString();
    this.participants.set(id, participant);
    await this.save();
    return { ok: true, added: 1, total: participant.tux, participant };
  }

  async completeChallenge(id: string): Promise<{ ok: boolean; total: number; participant?: Participant }> {
    await this.load();
    const participant = this.participants.get(id);
    if (!participant) return { ok: false, total: 0 };
    participant.challengeCompleted = true;
    participant.lastSeenAt = new Date().toISOString();
    this.participants.set(id, participant);
    await this.save();
    return { ok: true, total: participant.tux ?? 0, participant };
  }

  async getLeaderboard(limit = 10): Promise<Array<{ username: string; year: string; tux: number }>> {
    await this.load();
    return [...this.participants.values()]
      .filter((participant) => Boolean(participant.username))
      .sort((a, b) => (b.tux ?? 0) - (a.tux ?? 0))
      .slice(0, limit)
      .map((participant) => ({
        username: participant.firstName && participant.lastName
          ? `${participant.firstName} ${participant.lastName}`
          : participant.username ?? 'مستخدم',
        year: participant.year,
        tux: participant.tux ?? 0,
      }));
  }

  async getLiveLeaderboard(participantIds: string[], limit = 10): Promise<Array<{ username: string; year: string; tux: number }>> {
    await this.load();
    const onlineIds = new Set(participantIds);
    return [...this.participants.values()]
      .filter((participant) => onlineIds.has(participant.id))
      .sort((a, b) => (b.tux ?? 0) - (a.tux ?? 0))
      .slice(0, limit)
      .map((participant) => ({
        username: participant.firstName && participant.lastName
          ? `${participant.firstName} ${participant.lastName}`
          : participant.username ?? 'مستخدم',
        year: participant.year,
        tux: participant.tux ?? 0,
      }));
  }

  private async load(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const contents = await readFile(this.file, 'utf8');
      const saved = JSON.parse(contents) as Participant[];
      for (const participant of saved) this.participants.set(participant.id, participant);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        console.error('[STORE] Could not load participants:', error);
      }
    }
  }

  private async save(): Promise<void> {
    await mkdir(dirname(this.file), { recursive: true });
    await writeFile(this.file, JSON.stringify([...this.participants.values()], null, 2), 'utf8');
  }
}
