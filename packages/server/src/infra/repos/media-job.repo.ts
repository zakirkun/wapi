import type { MediaJob, PrismaClient } from '@prisma/client';
import type {
  IMediaJobRepo,
  MediaJobKind,
  MediaJobRow,
  MediaJobStatus,
} from '../../core/ports/v2-repos.js';

function toRow(j: MediaJob): MediaJobRow {
  return {
    id: j.id,
    sessionId: j.sessionId,
    sourceRef: j.sourceRef,
    kind: j.kind as MediaJobKind,
    status: j.status as MediaJobStatus,
    outputRef: j.outputRef,
    errorMsg: j.errorMsg,
    durationMs: j.durationMs,
    createdAt: j.createdAt,
    startedAt: j.startedAt,
    completedAt: j.completedAt,
  };
}

export class PrismaMediaJobRepo implements IMediaJobRepo {
  constructor(private readonly db: PrismaClient) {}

  async create(input: { sessionId: string; sourceRef: string; kind: MediaJobKind }): Promise<MediaJobRow> {
    const row = await this.db.mediaJob.create({ data: input });
    return toRow(row);
  }

  async findById(id: string): Promise<MediaJobRow | null> {
    const row = await this.db.mediaJob.findUnique({ where: { id } });
    return row ? toRow(row) : null;
  }

  async setRunning(id: string): Promise<void> {
    await this.db.mediaJob.update({
      where: { id },
      data: { status: 'RUNNING', startedAt: new Date() },
    });
  }

  async setDone(id: string, outputRef: string | null, durationMs: number): Promise<void> {
    await this.db.mediaJob.update({
      where: { id },
      data: { status: 'DONE', outputRef, durationMs, completedAt: new Date() },
    });
  }

  async setFailed(id: string, errorMsg: string): Promise<void> {
    await this.db.mediaJob.update({
      where: { id },
      data: { status: 'FAILED', errorMsg, completedAt: new Date() },
    });
  }

  async listForSource(sourceRef: string): Promise<MediaJobRow[]> {
    const rows = await this.db.mediaJob.findMany({
      where: { sourceRef },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(toRow);
  }
}
