export type NeonStagingCheck = {
  name: string;
  severity: 'error' | 'staging';
  ok: boolean;
};

export type NeonStagingValidation = {
  ok: boolean;
  checks: NeonStagingCheck[];
  flags: { writes: boolean; enrollment: boolean; team: boolean };
};

export declare function validateNeonStagingConfig(
  env?: Record<string, string | undefined>,
  options?: { requireStaging?: boolean },
): NeonStagingValidation;
