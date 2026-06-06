import Mustache from 'mustache';
import { AppError } from '../core/errors.js';
import type { ITemplateRepo, TemplateRow } from '../core/ports/v2-repos.js';

export interface CreateTemplateInput {
  sessionId: string;
  name: string;
  type: TemplateRow['type'];
  body?: string | null;
  caption?: string | null;
  mediaRef?: string | null;
  mediaMime?: string | null;
  variables?: string[];
  meta?: Record<string, unknown> | null;
}

export class TemplateService {
  constructor(private readonly repo: ITemplateRepo) {}

  async create(input: CreateTemplateInput): Promise<TemplateRow> {
    if (input.type === 'TEXT' && !input.body) {
      throw AppError.validation('TEXT template requires body');
    }
    return this.repo.create({
      sessionId: input.sessionId,
      name: input.name,
      type: input.type,
      body: input.body ?? null,
      caption: input.caption ?? null,
      mediaRef: input.mediaRef ?? null,
      mediaMime: input.mediaMime ?? null,
      variables: input.variables ?? extractVariables(input.body ?? ''),
      meta: input.meta ?? null,
    });
  }

  list(sessionId: string): Promise<TemplateRow[]> {
    return this.repo.list(sessionId);
  }

  async get(id: string): Promise<TemplateRow> {
    const row = await this.repo.findById(id);
    if (!row) throw new AppError({ code: 'TEMPLATE_NOT_FOUND', status: 404, message: 'template not found' });
    return row;
  }

  async update(id: string, patch: Partial<Omit<TemplateRow, 'id' | 'sessionId' | 'createdAt'>>): Promise<TemplateRow> {
    await this.get(id);
    await this.repo.update(id, patch);
    return this.get(id);
  }

  async delete(id: string): Promise<void> {
    await this.get(id);
    await this.repo.delete(id);
  }

  preview(template: TemplateRow, vars: Record<string, unknown>): string {
    return this.render(template, vars);
  }

  render(template: TemplateRow, vars: Record<string, unknown>): string {
    const missing = template.variables.filter((v) => !(v in vars));
    if (missing.length > 0) {
      throw new AppError({
        code: 'TEMPLATE_VARS_MISSING',
        status: 400,
        message: 'template vars missing',
        details: { missing },
      });
    }
    return Mustache.render(template.body ?? '', vars);
  }
}

function extractVariables(body: string): string[] {
  const re = /\{\{\s*([\w.-]+)\s*\}\}/g;
  const out = new Set<string>();
  let m: RegExpExecArray | null;
  while ((m = re.exec(body))) {
    if (m[1]) out.add(m[1]);
  }
  return [...out];
}
