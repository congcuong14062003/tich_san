'use client';
import { useEffect } from 'react';
import { financeApi, personalApi } from '@tichsan/api-client';
type ModelTool = {
  name: string; description: string; inputSchema: object;
  annotations: { readOnlyHint: boolean; untrustedContentHint: boolean };
  execute: (input: unknown) => Promise<unknown>;
};
type ModelContext = { registerTool: (tool: ModelTool, options?: { signal: AbortSignal }) => void | Promise<void>; unregisterTool?: (name: string) => void };
export function useFinanceTools(workspace: string, writingAllowed = true) {
  useEffect(() => {
    const context = (document as Document & { modelContext?: ModelContext }).modelContext
      ?? (navigator as Navigator & { modelContext?: ModelContext }).modelContext;
    if (!context) return;
    const controller = new AbortController(), names: string[] = [];
    const empty = { type: 'object', properties: {}, additionalProperties: false };
    const textSchema = { type: 'object', properties: { command: { type: 'string', minLength: 3, maxLength: 2000 } }, required: ['command'], additionalProperties: false };
    function command(input: unknown) {
      if (!input || typeof input !== 'object' || !('command' in input) || typeof input.command !== 'string' || input.command.length < 3 || input.command.length > 2000) throw new Error('Supply command text of 3 to 2000 characters');
      return input.command;
    }
    async function register(tool: ModelTool) {
      try { await context!.registerTool(tool, { signal: controller.signal }); if (controller.signal.aborted) context!.unregisterTool?.(tool.name); else names.push(tool.name); }
      catch { /* Experimental capability must not break the finance application. */ }
    }
    const annotations = { readOnlyHint: true, untrustedContentHint: true };
    void register({ name: 'get_finance_summary', description: 'Read the selected workspace finance summary from the authenticated API.', inputSchema: empty, annotations,
      execute: async () => ({ overview: await personalApi(workspace).overview(), balanceSheet: await financeApi(workspace).dashboard({ period: 'month' }) }) });
    void register({ name: 'analyze_financial_risks', description: 'Read due obligations and budget/credit warnings for the selected workspace.', inputSchema: empty, annotations,
      execute: async () => (await personalApi(workspace).overview()).alerts });
    void register({ name: 'parse_natural_language_command', description: 'Preview a Vietnamese financial command without changing balances.', inputSchema: textSchema, annotations,
      execute: async input => { try { return await personalApi(workspace).preview(command(input)); } catch { return { error: 'Command could not be parsed. Use an explicit VND amount and operation.' }; } } });
    for (const [name, investment] of writingAllowed ? [['create_transaction', false], ['add_or_update_investment', true]] as const : []) {
      void register({ name, description: investment
        ? 'Prepare an investment purchase in the visible review form. The user confirms before the API books it; existing valuations can be edited on the portfolio screen.'
        : 'Prepare a transaction, reconciliation or split bill in the visible review form. The user confirms before balances change.',
        inputSchema: textSchema, annotations: { readOnlyHint: false, untrustedContentHint: true },
        execute: async input => {
          try {
            const text = command(input), preview = await personalApi(workspace).preview(text);
            if (investment && preview.intent !== 'INVESTMENT') return { error: 'Use a purchase command such as mua 100 cổ FPT giá 13tr.' };
            if (!investment && preview.intent === 'INVESTMENT') return { error: 'Use the investment tool for a purchase.' };
            window.dispatchEvent(new CustomEvent('tichsan:command-review', { detail: { workspace, text } }));
            return { status: 'REVIEW_REQUIRED', preview, message: 'Review the populated form and select a wallet, then confirm in the page.' };
          } catch { return { error: 'No entry was created. Check the command in the visible form.' }; }
        } });
    }
    return () => { controller.abort(); for (const name of names) context.unregisterTool?.(name); };
  }, [workspace, writingAllowed]);
}
