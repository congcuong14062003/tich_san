import type { Currency, FinanceDashboard } from './index';
export interface FireInput {
  currency: Currency; age: number; retirementAge: number; assetsMinor: string;
  monthlyIncomeMinor: string; monthlyExpensesMinor: string;
  annualBps: number; inflationBps: number; withdrawalBps: number;
}
export interface FireResult {
  currency: Currency; targetMinor: string; leanMinor: string; fatMinor: string; coastMinor: string;
  monthlySavingsMinor: string; projectedMinor: string; progressBps: string; reachedAge: number | null;
  rows: { age: number; assetsMinor: string }[];
}
export interface FamilyMember {
  userId: string; role: 'OWNER' | 'MEMBER' | 'VIEWER'; user: { email: string; profile: { name: string } | null };
}
export interface FamilyInvite { id: string; email: string; role: 'MEMBER' | 'VIEWER'; expiresAt: string; token?: string }
export interface FamilyMembers { members: FamilyMember[]; invitations: FamilyInvite[] }
export interface AiStatus { available: boolean; used: number; quota: number; month: string }
export interface AiAnswer { requestId: string; answer: string; inputTokens: number; outputTokens: number }
export type AdvancedReport = FinanceDashboard;
