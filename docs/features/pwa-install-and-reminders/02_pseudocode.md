# Pseudocode — proposed algorithms, not runtime code

## Data Structures

Proposed logical records: PushInstallation(id: UUID, created_at: Timestamp, owner reference,
endpoint/key material, binding_generation, revoked_at); ReminderPreference(id: UUID,
created_at: Timestamp, installation reference, enabled categories, IANA timezone, local times,
quiet interval, paused_until); DispatchReceipt(id: UUID, created_at: Timestamp, unique event key,
binding_generation, scheduled/expiry timestamps, terminal reason). Physical schema is not chosen.
Current Free view is reused: limit, used?, remaining?, historical_coverage.

## Core Algorithms

### Algorithm: ShowInstallPath

REQUIREMENT: `FR-pwa-install-and-reminders-1`
REQUIREMENT: `AC-pwa-install-and-reminders-1`
REALISES: SC-PWA-1
INPUT: current context/settings and relevant server state.
OUTPUT: explicit state or allowed action.
STEPS:
1. Read supported capabilities and standalone context without claiming installation from a CTA click.
2. IF iOS browser THEN show Share/Home Screen instructions; IF supported install event exists THEN expose its real prompt; ELSE show browser instructions.
3. RETURN install guidance or continue-browser path.
COMPLEXITY: O(1) per installation/event, excluding provider latency.

### Algorithm: RequestOptIn

REQUIREMENT: `FR-pwa-install-and-reminders-2`
REQUIREMENT: `AC-pwa-install-and-reminders-2`
REALISES: SC-PWA-2
INPUT: current context/settings and relevant server state.
OUTPUT: explicit state or allowed action.
STEPS:
1. Show purpose and selected categories; allow skip.
2. IF no direct enable gesture, denied, unsupported or unsuitable context THEN RETURN explicit state without requesting.
3. On explicit action request native permission; save only actual granted outcome and server-confirmed subscription.
COMPLEXITY: O(1) per installation/event, excluding provider latency.

### Algorithm: ScheduleChosenReminder

REQUIREMENT: `FR-pwa-install-and-reminders-3`
REQUIREMENT: `AC-pwa-install-and-reminders-3`
REALISES: SC-PWA-3
INPUT: current context/settings and relevant server state.
OUTPUT: explicit state or allowed action.
STEPS:
1. Read latest timezone/times/pause/quiet settings.
2. IF disabled, paused, quiet or stale schedule version THEN RETURN skipped.
3. Claim unique installation/category/local-date/schedule-version key; repeated claim returns duplicate.
4. Queue bounded-lifetime work; server send rechecks current settings and binding.
COMPLEXITY: O(1) per installation/event, excluding provider latency.

### Algorithm: ChooseHonestBudgetCopy

REQUIREMENT: `FR-pwa-install-and-reminders-4`
REQUIREMENT: `AC-pwa-install-and-reminders-4`
REALISES: SC-PWA-4
INPUT: current context/settings and relevant server state.
OUTPUT: explicit state or allowed action.
STEPS:
1. Read actual entitlement and latest server budget; never increment/refill budget here.
2. IF Pro THEN omit Free exhaustion copy; ELSE IF remaining is null THEN omit exact number; ELSE IF zero THEN avoid free-analysis invitation; ELSE format remaining attempts.
3. RETURN neutral message and allowed destination; app open fetches current state again.
COMPLEXITY: O(1) per installation/event, excluding provider latency.

### Algorithm: BindAndRevokeInstallation

REQUIREMENT: `FR-pwa-install-and-reminders-5`
REQUIREMENT: `AC-pwa-install-and-reminders-5`
REALISES: SC-PWA-5
INPUT: current context/settings and relevant server state.
OUTPUT: explicit state or allowed action.
STEPS:
1. Resolve current server session, including anonymous identity; never trust owner from client.
2. Bind installation/subscription to current identity generation with CSRF protection.
3. On logout/switch/erasure revoke old binding and pending sends before adopting a new identity.
4. RETURN current binding state; no automatic identity transfer between browser containers.
COMPLEXITY: O(1) per installation/event, excluding provider latency.

### Algorithm: OpenNotificationSafely

REQUIREMENT: `FR-pwa-install-and-reminders-6`
REQUIREMENT: `AC-pwa-install-and-reminders-6`
REALISES: SC-PWA-6
INPUT: current context/settings and relevant server state.
OUTPUT: explicit state or allowed action.
STEPS:
1. Build neutral title/body with no meal photographs, nutrition history or personal labels.
2. Resolve a closed same-origin action, never an arbitrary payload URL.
3. On click focus/open app, obtain current session and quota; do not treat notification payload as authentication.
4. RETURN current app screen and settings/disable option.
COMPLEXITY: O(1) per installation/event, excluding provider latency.

### Algorithm: ProtectAndRetireSubscription

REQUIREMENT: `NFR-pwa-install-and-reminders-1`
REQUIREMENT: `AC-pwa-install-and-reminders-7`
REALISES: SC-PWA-7
INPUT: current context/settings and relevant server state.
OUTPUT: explicit state or allowed action.
STEPS:
1. Authenticate and CSRF-check mutations; keep endpoint/key material out of public logs and Git.
2. Before network send verify active owner binding/generation, preference version and event uniqueness.
3. IF revoked/expired/stale THEN close without sending; invalid endpoint responses retire subscription.
4. Cache only explicitly public shell assets; exclude private API/photo/diary payloads.
COMPLEXITY: O(1) per installation/event, excluding provider latency.

### Algorithm: RenderAccessibleFallback

REQUIREMENT: `NFR-pwa-install-and-reminders-2`
REQUIREMENT: `AC-pwa-install-and-reminders-8`
REALISES: SC-PWA-8
INPUT: current context/settings and relevant server state.
OUTPUT: explicit state or allowed action.
STEPS:
1. Render semantic controls, visible focus and minimum44px targets for supported mockup states.
2. Show offline/unsupported/denied state and continue-browser choice without promising successful analysis.
3. In prototype simulate system outcome only with a visible illustration label; never call permission API or send requests.
COMPLEXITY: O(1) per installation/event, excluding provider latency.

## API Contracts

No new runtime routes are introduced by this design stage. Existing GET /api/v1/auth/me is the
source for current identity/entitlement/free_trial; browser credentials are same-origin cookies,
not a fabricated Bearer token. Future subscription/preferences routes need a separate approved
contract: authorized+CSRF mutation, unknown/foreign object refusal, private no-store, idempotency
and standard data/meta or error/code response shape. URL names are intentionally not invented.

## State Transitions

```mermaid
stateDiagram-v2
  [*] --> Browser
  Browser --> InstallInstructions: optional install choice
  InstallInstructions --> Standalone: actual launch from icon
  Browser --> Browser: later / unsupported
  Standalone --> ExplainReminders
  ExplainReminders --> PermissionPrompt: explicit enable gesture
  ExplainReminders --> Standalone: skip
  PermissionPrompt --> Enabled: granted + server subscription confirmed
  PermissionPrompt --> Disabled: denied / default / failure
  Enabled --> Paused: pause or quiet time
  Paused --> Enabled: chosen resume
  Enabled --> Revoked: logout / switch / erase / disable
  Disabled --> ExplainReminders: user opens settings
```

## Scenario Coverage

Scenarios in 01_specification.md:8 · claimed by an algorithm:8.
Not claimed by any algorithm: none.
Claimed by an algorithm but absent from specification: none.

## Error Handling Strategy

Unsupported/denied: explicit local state, no automatic reprompt. Offline/provider delay: no false
success or expired meal prompt. Invalid endpoint: retire. Unknown budget: omit exact count.
Identity mismatch/revocation: refuse send. In-flight notification already handed to the OS cannot
be promised retractable; neutral copy and current-state recheck limit exposure.
