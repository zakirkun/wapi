import { describe, expect, it } from 'vitest';
import { TemplateService } from '../../src/services/template.service.js';
import type { ITemplateRepo, TemplateRow } from '../../src/core/ports/v2-repos.js';

class FakeTemplateRepo implements ITemplateRepo {
  rows: TemplateRow[] = [];
  private next = 1;
  async create(input: Omit<TemplateRow, 'id' | 'createdAt' | 'updatedAt'>): Promise<TemplateRow> {
    const row: TemplateRow = { ...input, id: `t${this.next++}`, createdAt: new Date(), updatedAt: new Date() };
    this.rows.push(row);
    return row;
  }
  async findById(id: string): Promise<TemplateRow | null> {
    return this.rows.find((r) => r.id === id) ?? null;
  }
  async findByName(sessionId: string, name: string): Promise<TemplateRow | null> {
    return this.rows.find((r) => r.sessionId === sessionId && r.name === name) ?? null;
  }
  async list(sessionId: string): Promise<TemplateRow[]> {
    return this.rows.filter((r) => r.sessionId === sessionId);
  }
  async update(id: string, patch: Partial<Omit<TemplateRow, 'id' | 'sessionId' | 'createdAt'>>): Promise<void> {
    const row = this.rows.find((r) => r.id === id);
    if (!row) return;
    Object.assign(row, patch, { updatedAt: new Date() });
  }
  async delete(id: string): Promise<void> {
    this.rows = this.rows.filter((r) => r.id !== id);
  }
}

describe('TemplateService', () => {
  it('extracts variables from body', async () => {
    const svc = new TemplateService(new FakeTemplateRepo());
    const tpl = await svc.create({
      sessionId: 's1',
      name: 'welcome',
      type: 'TEXT',
      body: 'Hi {{name}}, your code is {{code}}',
    });
    expect(tpl.variables.sort()).toEqual(['code', 'name']);
  });

  it('renders Mustache and detects missing vars', async () => {
    const svc = new TemplateService(new FakeTemplateRepo());
    const tpl = await svc.create({
      sessionId: 's1',
      name: 't',
      type: 'TEXT',
      body: 'Hello {{name}}',
    });
    expect(svc.render(tpl, { name: 'Bob' })).toBe('Hello Bob');
    expect(() => svc.render(tpl, {})).toThrow(/TEMPLATE_VARS_MISSING|template vars/);
  });

  it('rejects TEXT template without body', async () => {
    const svc = new TemplateService(new FakeTemplateRepo());
    await expect(
      svc.create({ sessionId: 's1', name: 't', type: 'TEXT' }),
    ).rejects.toThrow(/TEXT template requires body/);
  });
});
