import type { Role } from '../security/rbac';
export type NeonMembership = { businessId: string; role: Role };
export type NeonContext = {
  provider: 'neon'; userId: string; sessionId: string; expiresAt: number;
  memberships: NeonMembership[];
};
export type EnrollmentStatus = 'denied' | 'verification_required' | 'password_required' | 'ready_for_review' | 'active';
export class NeonGatewayUnavailable extends Error {}
export class NeonMutationRejected extends Error { constructor(sqlstate: string); readonly status: number; }
type BoundClaims = { userId: string; tenantId: string; role: Role; providerSessionId?: string };
export function selectMembership(context: NeonContext | null, requestedBusinessId?: string | null): NeonMembership | null;
export function matchBoundSession(context: NeonContext | null, claims: { userId: string; tenantId: string; role: Role; providerSessionId?: string } | null): NeonMembership | null;
export function createNeonReadGateway(deps: {
  getSession: () => Promise<unknown>;
  query: (sql: string, params: unknown[]) => Promise<unknown>;
  writeQuery?: (sql: string, params: unknown[]) => Promise<unknown>;
  now?: () => number;
}): {
  enrollmentStatus(): Promise<EnrollmentStatus>;
  sessionContext(): Promise<NeonContext | null>;
  completeEnrollment(expectedSessionId: string): Promise<'active' | 'denied'>;
  issueNativePublisher(claims: BoundClaims, deviceId: string, restoreGeneration: string, expectedRevision: number, stepUp: boolean): Promise<{
    businessId: string; nativeBusinessId: string; deviceId: string; restoreGeneration: string;
    revision: number; expiresAtMs: number; token: string;
  }>;
  revokeNativePublisher(claims: BoundClaims, deviceId: string, stepUp: boolean): Promise<{ businessId: string; deviceId: string; changed: boolean }>;
  writeOwnerProfile(claims: BoundClaims, profile: unknown, stepUp: boolean): Promise<Record<string, unknown>>;
  syncOperatingRecords(claims: BoundClaims, generation: number, changes: unknown[]): Promise<Record<string, unknown>>;
  changeBusinessPlan(claims: BoundClaims, action: string, codeHash: string | null, stepUp: boolean): Promise<Record<string, unknown>>;
  readBusinessPlan(claims: BoundClaims): Promise<Record<string, unknown> | null>;
  readOwnerProfile(claims: BoundClaims): Promise<Record<string, unknown> | null>;
  readTeam(claims: BoundClaims): Promise<Record<string, unknown> | null>;
  changeTeamMember(claims: BoundClaims, action: 'role' | 'remove', target: string, nextRole: string | null, stepUp: boolean): Promise<Record<string, unknown>>;
  readOperatingSnapshot(claims: BoundClaims): Promise<Record<string, unknown> | null>;
};
