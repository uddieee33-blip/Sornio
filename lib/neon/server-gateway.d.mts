import type { Role } from '../security/rbac';
export type NeonMembership = { businessId: string; role: Role };
export type NeonContext = {
  provider: 'neon'; userId: string; sessionId: string; expiresAt: number;
  memberships: NeonMembership[];
};
export type EnrollmentStatus = 'denied' | 'verification_required' | 'password_required' | 'ready_for_review' | 'active';
export class NeonGatewayUnavailable extends Error {}
export function selectMembership(context: NeonContext | null, requestedBusinessId?: string | null): NeonMembership | null;
export function matchBoundSession(context: NeonContext | null, claims: { userId: string; tenantId: string; role: Role; providerSessionId?: string } | null): NeonMembership | null;
export function createNeonReadGateway(deps: {
  getSession: () => Promise<unknown>;
  query: (sql: string, params: string[]) => Promise<unknown>;
  now?: () => number;
}): {
  enrollmentStatus(): Promise<EnrollmentStatus>;
  sessionContext(): Promise<NeonContext | null>;
  readBusinessPlan(id: string): Promise<Record<string, unknown> | null>;
  readOwnerProfile(id: string): Promise<Record<string, unknown> | null>;
  readOperatingSnapshot(id: string): Promise<Record<string, unknown> | null>;
};
