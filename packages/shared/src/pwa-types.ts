/** Wire shapes only. Incoming values still require runtime validation and cookie authorization. */
export type PwaCategory = 'lunch' | 'dinner';
export type PwaInstallationState = 'unbound' | 'active' | 'revoked';

export interface PwaMealChoice {
  /** Omitted on legacy daily schedules. */
  readonly mode?: 'once' | 'weekdays';
  readonly once_at?: string;
  readonly enabled: boolean;
  readonly time: string;
}

export interface PwaPreferences {
  readonly timezone: string;
  readonly lunch: PwaMealChoice;
  readonly dinner: PwaMealChoice;
  readonly quiet: { readonly start: string; readonly end: string };
  readonly paused_until: string | null;
  readonly show_remaining: boolean;
}

export type PwaCapabilities =
  | { readonly available: false; readonly reason: 'disabled' }
  | { readonly available: true; readonly reason: 'available'; readonly public_key: string; readonly vapid_key_id: string };

export interface PwaInstallationMetadata {
  readonly generation: number;
  readonly state: PwaInstallationState;
  /** Zero means no preference row exists; persisted preference versions begin at one. */
  readonly preference_version: number;
}

export interface PwaCurrentState extends PwaInstallationMetadata {
  readonly repeat_eligible?: true;
  readonly preferences: PwaPreferences | null;
  readonly subscription_active: boolean;
  readonly prompt_category: PwaCategory | null;
}

interface PwaScheduledCheck {
  readonly category: PwaCategory;
  readonly scheduled_at: string;
}

/** Pilot only. Scheduled checks may be skipped. Provider acceptance does not prove display. */
export interface PwaPushDiagnostics {
  readonly generation: number;
  readonly preference_version: number;
  readonly next: PwaScheduledCheck | null;
  readonly last: (PwaScheduledCheck & {
    readonly status: 'queued' | 'sending' | 'accepted' | 'skipped' | 'failed' | 'delivery_unknown';
    readonly reason: 'quiet' | 'paused' | 'cooldown' | 'daily_cap' | 'expired' | null;
  }) | null;
}

export interface PwaBrowserSubscription {
  readonly endpoint: string;
  readonly expirationTime: number | null;
  readonly keys: { readonly p256dh: string; readonly auth: string };
}

export interface PwaOptInInput {
  readonly expected_generation: number;
  readonly confirm_rebind: boolean;
  readonly subscription: PwaBrowserSubscription;
  readonly preferences: PwaPreferences;
}

export interface PwaPreferenceInput {
  readonly expected_generation: number;
  readonly expected_version: number;
  readonly preferences: PwaPreferences;
}

export interface PwaDisableInput {
  readonly expected_generation: number;
}

export interface PwaDisabledState {
  readonly enabled: false;
  readonly generation: number;
}

/** Closed, bounded service snapshot. It carries no authorization or arbitrary display text. */
export interface PwaPushPayload {
  readonly v: 1;
  readonly event_id: string;
  readonly expires_at: string;
  readonly category: PwaCategory;
  readonly free_remaining?: number;
}

/** Internal coordinator ports, with no endpoint/key representation in the wire DTO. */
export interface PwaDispatchClaim {
  readonly dispatchId: string;
  readonly installationId: string;
  readonly leaseOwner: string;
  readonly leaseFence: string;
}

export interface PwaSendAdmission<Secret> {
  readonly claim: PwaDispatchClaim;
  readonly generation: number;
  readonly secret: Secret;
  readonly payload: PwaPushPayload;
  readonly payloadSnapshotAt: string;
  readonly expiresAt: string;
}

export type PwaDispatchOutcome =
  | { readonly kind: 'accepted' | 'provider_gone' | 'provider_auth' | 'provider_rejected' | 'unknown' }
  | { readonly kind: 'retry'; readonly retryAfterMs?: number };

export interface PwaDispatchRepository<Secret> {
  enqueueDue(enabled: boolean, batch?: number): Promise<number>;
  claim(enabled: boolean, owner: string, batch?: number): Promise<readonly PwaDispatchClaim[]>;
  admit(claim: PwaDispatchClaim, enabled: boolean, vapidKeyId: string): Promise<PwaSendAdmission<Secret> | null>;
  complete(claim: PwaDispatchClaim, outcome: PwaDispatchOutcome): Promise<boolean>;
}
