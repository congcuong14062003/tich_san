import type { Budget, CommandInput, FlowCategory, FlowOverview, FlowPreferences, QuickTemplate, Routine, Currency } from './index';
export type CategoryInput = Omit<FlowCategory, 'id'>;
export type BudgetInput = Pick<Budget, 'name' | 'month' | 'currency' | 'categoryId' | 'limitMinor' | 'archived'>;
export type TemplateInput = Omit<QuickTemplate, 'id' | 'currency'>;
export type RoutineInput = Pick<Routine, 'name' | 'kind' | 'walletId' | 'destinationWalletId' | 'categoryId' | 'amountMinor' | 'frequency' | 'startsOn' | 'autoExecute' | 'active'>;
export type PreferencesInput = Omit<FlowPreferences, 'readAlerts'>;
export interface PersonalPayloads {
 CATEGORY: CategoryInput; BUDGET: BudgetInput; TEMPLATE: TemplateInput; ROUTINE: RoutineInput;
 PREFERENCES: PreferencesInput;
 RUN_TEMPLATE: { occurredOn: string }; RUN_ROUTINE: { occurredOn: string };
 RECONCILE: { walletId: string; actualMinor: string; reason: string; occurredOn: string };
 COMMAND: Omit<CommandInput, 'requestId'>;
 REBALANCE: { sourceId: string; destinationId: string; amountMinor: string };
 COLLECT: { walletId: string; amountMinor: string; occurredOn: string };
 UNDO: Record<string, never>; ALERTS: { ids: string[] }; CHECKIN: { day: string };
}
export type PersonalKind = keyof PersonalPayloads;
export type PersonalOperation = { [K in PersonalKind]: {
 requestId: string; kind: K; entityId?: string; baseVersion?: string; otherVersion?: string; data: PersonalPayloads[K];
} }[PersonalKind];
export interface PersonalConflict { key: string; version: string | null; value: unknown }
export type PersonalResult = { status: 'APPLIED'; result: Record<string, unknown> } | { status: 'CONFLICT'; current: PersonalConflict };
export interface MobilePersonalSnapshot {
 overviews: FlowOverview[];
 categories: FlowCategory[];
 templates: QuickTemplate[];
 routines: Routine[];
 versions: Record<string, string>;
 actions: { id: string; kind: string; createdAt: string; undoneAt: string | null; result: { canUndo?: boolean; transactionIds?: string[] } }[];
 receipts: { transactionId: string; mime: string; byteLength: number; updatedAt: string }[];
 currencies: Currency[];
}
