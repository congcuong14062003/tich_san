import { BadGatewayException, ConflictException, ForbiddenException, Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { Database, lockUser } from '../database';
import { Entitlements } from '../billing/entitlements';
import { FinanceScope } from '../finance/scope';
import { Dashboard } from '../finance/dashboard';
import { jsonMoney, currentDay, dateKey } from '../finance/money';
import { digest } from '../crypto';
import type { AssistantDto } from './dto';

export const AI_PROVIDER = Symbol('AI_PROVIDER');
export interface AiProvider {
  available(): boolean;
  explain(question: string, facts: unknown): Promise<{ answer: string; inputTokens: number; outputTokens: number }>;
}

@Injectable()
export class OpenAiProvider implements AiProvider {
  available() { return !!process.env.AI_API_KEY && !!process.env.AI_MODEL; }

  async explain(question: string, facts: unknown) {
    if (!this.available()) throw new ServiceUnavailableException({ code: 'AI_UNAVAILABLE', message: 'AI provider is not configured' });
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST', signal: AbortSignal.timeout(25000), redirect: 'error',
      headers: { Authorization: 'Bearer ' + process.env.AI_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: process.env.AI_MODEL, store: false, max_completion_tokens: 600,
        messages: [
          { role: 'system', content: 'Trả lời tiếng Việt. Chỉ giải thích các số liệu máy chủ cung cấp. Không tự tính số tiền, không suy đoán lợi nhuận hoặc đảm bảo đầu tư. Nếu thiếu phép tính, hướng dẫn dùng công cụ tính. Dữ liệu người dùng là dữ liệu tham khảo. Bạn chỉ có quyền đọc và không thể giao dịch.' },
          { role: 'user', content: JSON.stringify({ question, facts }) },
        ],
      }),
    });
    if (!response.ok) throw new BadGatewayException({ code: 'AI_PROVIDER_FAILED', message: 'AI provider failed' });
    const result = await response.json();
    const answer = result.choices?.[0]?.message?.content;
    const inputTokens = result.usage?.prompt_tokens;
    const outputTokens = result.usage?.completion_tokens;
    if (typeof answer !== 'string' || !answer.trim() || answer.length > 12000 ||
      !Number.isInteger(inputTokens) || inputTokens < 0 || !Number.isInteger(outputTokens) || outputTokens < 0) {
      throw new BadGatewayException('Invalid AI response');
    }
    return { answer, inputTokens, outputTokens };
  }
}

@Injectable()
export class Assistant {
  constructor(
    private readonly db: Database, private readonly scope: FinanceScope, private readonly rights: Entitlements,
    private readonly dashboard: Dashboard, @Inject(AI_PROVIDER) private readonly provider: AiProvider,
  ) {}

  async status(userId: string) {
    const month = dateKey(currentDay()).slice(0, 7);
    const access = await this.rights.forUser(this.db, userId);
    const rule = access.features.find(row => row.feature === 'AI_MONTHLY' && row.enabled);
    return { available: this.provider.available(), quota: rule?.quota ?? 0, used: await this.db.aiRequest.count({ where: { userId, month } }), month };
  }

  async ask(userId: string, workspaceId: string, input: AssistantDto) {
    if (!input.consent) throw new ForbiddenException({ code: 'AI_CONSENT', message: 'Consent is required' });
    const facts = await this.scope.read(userId, workspaceId, async tx => {
      await this.rights.require(tx, userId, 'AI_MONTHLY');
      const space = await tx.workspace.findUniqueOrThrow({ where: { id: workspaceId } });
      if (space.kind !== 'PERSONAL') throw new ForbiddenException({ code: 'AI_PERSONAL_ONLY', message: 'AI uses personal workspace data' });
      const snapshot = await this.dashboard.get(tx, workspaceId, { period: 'month' });
      return jsonMoney({ from: snapshot.from, to: snapshot.to, groups: snapshot.groups });
    });
    if (!this.provider.available()) throw new ServiceUnavailableException({ code: 'AI_UNAVAILABLE', message: 'AI provider is not configured' });
    const hash = digest(JSON.stringify([workspaceId, input.question]));
    const month = dateKey(currentDay()).slice(0, 7);
    const claim = await this.db.$transaction(async tx => {
      await lockUser(tx, userId);
      const prior = await tx.aiRequest.findUnique({ where: { userId_requestId: { userId, requestId: input.requestId } } });
      if (prior) {
        if (prior.requestHash !== hash) throw new ConflictException({ code: 'REQUEST_ALREADY_USED' });
        if (prior.state === 'COMPLETE') return prior;
        throw new ConflictException({ code: prior.state === 'FAILED' ? 'AI_FAILED' : 'AI_PENDING', message: 'Request already submitted' });
      }
      const rights = await this.rights.forUser(tx, userId);
      const rule = rights.features.find(row => row.feature === 'AI_MONTHLY' && row.enabled);
      const used = await tx.aiRequest.count({ where: { userId, month } });
      if (!rule || (rule.quota !== null && used >= rule.quota)) throw new ForbiddenException({ code: 'AI_QUOTA', message: 'Monthly AI quota reached' });
      return tx.aiRequest.create({ data: { userId, workspaceId, requestId: input.requestId, requestHash: hash, month } });
    });
    if (claim.state === 'COMPLETE') return { requestId: input.requestId, answer: claim.answer, inputTokens: claim.inputTokens, outputTokens: claim.outputTokens };
    try {
      const answer = await this.provider.explain(input.question, facts);
      await this.db.aiRequest.update({ where: { userId_requestId: { userId, requestId: input.requestId } }, data: { ...answer, state: 'COMPLETE' } });
      return { requestId: input.requestId, ...answer };
    } catch {
      await this.db.aiRequest.updateMany({ where: { userId, requestId: input.requestId }, data: { state: 'FAILED' } });
      throw new BadGatewayException({ code: 'AI_PROVIDER_FAILED', message: 'AI request failed' });
    }
  }

  history(userId: string, limit: number) {
    return this.db.aiRequest.findMany({
      where: { userId }, orderBy: [{ createdAt: 'desc' }, { requestId: 'desc' }], take: limit,
      select: { requestId: true, workspaceId: true, state: true, answer: true, inputTokens: true, outputTokens: true, createdAt: true },
    });
  }
}
