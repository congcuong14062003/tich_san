import type { Budget, CommandDraft, CommandInput, FlowAction, FlowCategory, FlowOverview, FlowPreferences, Loan, LoanInput, QuickTemplate, ReceivableCollectionInput, Routine } from '@tichsan/types';
type Transport = <T>(path: string, method?: string, body?: unknown) => Promise<T>;
export function makePersonalApi(request: Transport, workspace: string) {
  const base = '/workspaces/' + encodeURIComponent(workspace) + '/personal';
  return {
    overview: (currency = 'VND', month?: string): Promise<FlowOverview> => request(base + '/overview?' + new URLSearchParams({ currency, ...(month ? { month } : {}) })),
    categories: (): Promise<FlowCategory[]> => request(base + '/categories'),
    saveCategory: (input: Omit<FlowCategory, 'id'>, id?: string): Promise<FlowCategory> => request(base + '/categories' + (id ? '/' + id : ''), id ? 'PATCH' : 'POST', input),
    saveBudget: (input: Pick<Budget, 'name' | 'month' | 'currency' | 'categoryId' | 'limitMinor'> & { archived?: boolean }, id?: string): Promise<Budget> => request(base + '/budgets' + (id ? '/' + id : ''), id ? 'PATCH' : 'POST', input),
    rebalance: (input: { sourceId: string; destinationId: string; amountMinor: string; requestId: string }): Promise<FlowAction> => request(base + '/budgets/rebalance', 'POST', input),
    preferences: (input: Omit<FlowPreferences, 'readAlerts'>): Promise<FlowPreferences> => request(base + '/preferences', 'PATCH', input),
    readAlerts: (ids: string[]) => request(base + '/alerts/read', 'POST', { ids }),
    checkin: () => request(base + '/checkin', 'POST'),
    templates: (): Promise<QuickTemplate[]> => request(base + '/templates'),
    saveTemplate: (input: Omit<QuickTemplate, 'id' | 'currency'>, id?: string): Promise<QuickTemplate> => request(base + '/templates' + (id ? '/' + id : ''), id ? 'PATCH' : 'POST', input),
    runTemplate: (id: string, input: { occurredOn: string; requestId: string }): Promise<FlowAction> => request(base + '/templates/' + id + '/run', 'POST', input),
    routines: (): Promise<Routine[]> => request(base + '/routines'),
    saveRoutine: (input: Pick<Routine, 'name' | 'kind' | 'walletId' | 'destinationWalletId' | 'categoryId' | 'amountMinor' | 'frequency' | 'startsOn' | 'autoExecute' | 'active'>, id?: string): Promise<Routine> => request(base + '/routines' + (id ? '/' + id : ''), id ? 'PATCH' : 'POST', input),
    runRoutine: (id: string, input: { occurredOn: string; requestId: string }) => request(base + '/routines/' + id + '/run', 'POST', input),
    reconcile: (input: { walletId: string; actualMinor: string; reason: string; occurredOn: string; requestId: string }): Promise<FlowAction> => request(base + '/reconcile', 'POST', input),
    preview: (text: string): Promise<CommandDraft> => request(base + '/commands/preview', 'POST', { text }),
    command: (input: CommandInput): Promise<FlowAction> => request(base + '/commands', 'POST', input),
    undo: (id: string) => request(base + '/actions/' + id + '/undo', 'POST'),
    loans: (): Promise<Loan[]> => request(base + '/loans'),
    lend: (input: LoanInput): Promise<FlowAction> => request(base + '/loans', 'POST', input),
    collect: (id: string, input: ReceivableCollectionInput): Promise<FlowAction> => request(base + '/receivables/' + id + '/collect', 'POST', input),
  };
}
