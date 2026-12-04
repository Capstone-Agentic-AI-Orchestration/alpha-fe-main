export interface OrchestrationDelivery {
  runId: string; projectId: string; revision: number; stage: string; reason: string;
  repairAttempts: number; repairRunId?: string;
  /** What the follow-up build repairs: failed CI, or conflicts with dev. */
  repairKind?: 'ci' | 'conflicts';
  /** `dev`: granted by approving the build, covers merging into dev only. */
  authorization?: { actorId: string; grantedAt: string; paused: boolean; scope?: 'dev' };
  repositories: Array<{
    repository: string; head: string; devBase?: string; devHead?: string; uatBase?: string; uatHead?: string;
    prUrl: string; uatPrUrl?: string; requiredChecks: string[];
    /** skipped: the job did not run (a conditional job, or a neutral result). */
    checks: Array<{ name: string; state: 'passed' | 'skipped' | 'pending' | 'failed'; url?: string }>;
    deployment?: { sha: string; url: string; status: string; verifiedAt?: string };
  }>;
  history: Array<{ at: string; actorId: string; action: string; detail: string }>;
}
export type DeliveryAction = 'enable_uat' | 'pause_delivery' | 'resume_delivery' | 'merge_dev' | 'prepare_uat' | 'merge_uat' | 'prepare_repair';
export interface DeliveryResponse { delivery: OrchestrationDelivery | null; canControl: boolean; canPromote: boolean }
