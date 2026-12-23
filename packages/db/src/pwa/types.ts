import type { PwaCurrentState, PwaDisabledState, PwaPushDiagnostics, PwaInstallationMetadata, PwaOptInInput, PwaPreferenceInput } from '@n4/shared';

export class PwaStateError extends Error {
  constructor(readonly status: 401 | 404 | 409 | 422 | 429 | 503, readonly code: string) {
    super(code); this.name = 'PwaStateError';
  }
}
export interface PwaProof { readonly sessionHash: string; readonly installHash?: string }
export interface PwaMutation extends PwaProof { readonly key: string; readonly requestHash: string }
export interface PwaSealedSecret {
  readonly endpointDigest: string; readonly ciphertext: Buffer; readonly keyId: string;
  readonly nonce: Buffer; readonly tag: Buffer; readonly vapidKeyId: string;
}
export interface PwaRepositoryOptions {
  readonly eligible?: import('./audience.js').PwaEligibility;
  readonly diagnosticsEligible?: import('./audience.js').PwaEligibility;
  readonly sealSecret: (input: PwaOptInInput['subscription'], installationId: string, generation: number) => PwaSealedSecret;
}
export interface PwaRepository {
  bootstrap(proof: PwaMutation): Promise<{ status: 200 | 201; data: PwaInstallationMetadata; issuedToken?: string }>;
  current(proof: PwaProof): Promise<PwaCurrentState>;
  diagnostics(proof: PwaProof): Promise<PwaPushDiagnostics | null>;
  optIn(proof: PwaMutation, input: PwaOptInInput): Promise<PwaCurrentState>;
  preferences(proof: PwaMutation, input: PwaPreferenceInput): Promise<PwaCurrentState>;
  disable(proof: PwaMutation, expectedGeneration: number): Promise<PwaDisabledState>;
}
