export { createPool, withTransaction, type DbPool, type DbClient, type PoolOptions } from './pool.js';
export { hasActiveSubscription, quotaLimitsForSession } from './subscription-access.js';
export { runMigrations, inventory, MIGRATIONS_DIRECTORY, MIGRATION_ROLE, type MigrationOptions, type MigrationResult } from './migrate.js';
export {
  checkAndConsumeQuota,
  quotaKeys,
  moscowDay,
  GLOBAL_SCOPE_KEY,
  type QuotaReason,
  type QuotaKey,
  type QuotaInput,
  type QuotaDecision,
} from './quota.js';
export { activateAttributionOnRecognition, claimPartnerAcquisition, type ActivateOutcome } from './partner-attribution.js';
export {
  searchFoodCandidates,
  searchFoodCandidatesForReplace,
  SIMILARITY_THRESHOLD,
  AUTO_CANDIDATE_LIMIT,
  MANUAL_CANDIDATE_LIMIT,
  type SearchMode,
  type SearchFoodCandidatesInput,
} from './queries/food-search.js';
export { loadFoodSynonyms, findDuplicateNormalizedNames, type SeedLoadResult, type SeedRejection } from './seed/load-food-synonyms.js';
export { FREE_TRIAL_LIMIT, lockScanBudget, ensureTrialBudget, mergeTrialBudgets, trialView, type TrialBudget } from './free-trial.js';
export { consumeScanQuotaInTransaction, checkAndConsumeScanQuota, type ScanQuotaInput, type ScanQuotaDecision } from './scan-quota.js';
export { revokeSessionEmailTokens } from './email-verification.js';

export { lockIdentityParticipants, type IdentitySession } from './identity-participants.js';
export * from './billing/payments-readiness/index.js';
export * from './pwa/index.js';
export { createPwaDispatchRepository } from './pwa/dispatch.js';
export { retireForeignPwaProof } from './pwa/identity-proof.js';
