# R5 reminder preferences and fresh-entry UI

Source baseline0ddbf96. Current normative spec SHA256
`ebb2521d3b1ebb95b5f7207cdb6122dbbe8d843d30f35afb076c2996cfbf9579`;
independent READYb9672aa was consumed by root before dispatch. This unit implements
only R5; it does not close whole-feature AC4/5/6, integrate root layout/settings,
deploy code, or establish physical-device permission/delivery.

## Integration ports and ownership

- `apps/web/app/pwa/reminder-panel.tsx` exports
  `PwaReminderPanel({active?:boolean,busy?:boolean})`. `active` defaults false and
  must reflect the user's explicit opening of the compact settings section.
  While closed it renders nothing and does not bootstrap an actor/installation.
  Pass auth/erasure busy state; the component invalidates its old state when busy
  or receiving the existing ephemeral auth-change signal. Root owns settings.
- `apps/web/app/pwa/reminder-entry.tsx` exports `PwaReminderEntryBridge()` for
  the App Router root only. Do not mount it on dedicated Pages email-proof routes.
  It acts only on the fixed `reminder=1` entry flag, which is not authority, and
  reads fresh no-store auth/me before current PWA state. It performs no bootstrap,
  native permission, subscribe, photo or navigation to an untrusted target.
  Existing camera operation remains available if these reads fail.
- `reminder-request.ts` contains strict response parsers, read-only actor/quota
  extraction and exact route helpers. `reminder-browser.ts` owns explicit native
  enable/save/disable workflows. Shared wire shapes come from existing @n4/shared;
  preview and entry copy use R1's single `createNotificationProtocol()` formatter.
- `reminder-panel.module.css` uses the approved paper/ink palette,44px actions,
  responsive fields and visible keyboard focus. No shared file is modified.

R6 still owns actual Settings/layout mounting, CSP/public SW/header rules, API
activation/config and final built Next integration. R7 must independently verify
integrated auth/erasure/transport behavior. This source does not read secrets or
process.env and does not persist identity, endpoint or choices in browser storage.

## Choice, permission and actor boundaries

Both meals and quota display start off.12:30/19:00 and22:00–09:00 are visible
editable suggestions, not enrolled preferences. The IANA zone is visible/editable;
pause is an absolute date entered in the explicitly labelled device-local time.
Stored expired pause is shown as elapsed/empty in the unsaved draft, not an
uneditable invalid past date. Only an explicit save writes choices.

Explicit panel opening first reads capability. Disabled capability causes zero
bootstrap writes. Supported preparation reads current actor; an inactive binding
refuses before device/bootstrap/current preferences. A missing current cookie may
use the existing anonymous device route, then a second fresh actor read, bootstrap
and round-trip current GET. Native worker/capability/state readiness is prepared
before the enable button becomes available. iPhone outside observed standalone
gets Home Screen guidance rather than a permission prompt.

`beginReminderEnable` calls requestPermission synchronously in the actual user
click, before any Promise continuation or API await. Preview, initial rendering,
selection, save of existing preferences and install never request permission.
Denied/default are never treated as granted. Existing incompatible subscription
keys and revoked server bindings require separate explicit replacement/rebind
choices; an existing matching subscription is reused without silently deleting it.

Each mutation uses its closed canonical body, UUID Idempotency-Key and current
generation/version. UI reads and mutations have separate generations; aborting
an old actor invalidates its reads/drafts/notices and cannot unlock a later
operation. Focus refresh is suppressed while the current native/save operation
is pending, so returning from the native prompt cannot abort its own opt-in.
A real auth invalidation still clears immediately and refreshes the new context.

Unknown count/Pro/malformed or partial-nonzero data omit quota; known partial0
is allowed by canonical trialView semantics. The preview never fabricates a demo
count. Its explanation explicitly says the selected count may appear on the lock
screen and reflects preparation time. The ordinary app Free indicator is untouched.

Unknown network/server outcomes and409 conflicts retain a newly created browser
subscription for explicit recovery: automatic deletion could remove a newer
binding. Automatic cleanup after a definitive422 occurs only after a fresh
same-generation, non-active server proof and unchanged local actor. A changed or
aborted actor never performs that cleanup. Explicit disable separately reports
server and browser acknowledgements; server failure is not called full success,
and the UI does not claim that already prepared OS delivery can be recalled.

Fresh entry copy comes only from current API state and a fresh quota snapshot,
never a notification payload/count, focus success or window existence. A current
meal question requires the API's recent prompt category; no timing/meal-consumption
inference is made. The URL flag is removed with a same-origin history update after
the read; no automatic gallery opening, login, account creation or meal proof.

## Actual checks

All provider/native interactions are synthetic fixtures. Node22 and a separate
ordinary npm ci --ignore-scripts dependency tree were used. No production config,
account, merchant, bucket, provider or native OS permission was used.

- Focused unit file `tests/unit/pwa-reminder-ui.test.ts`:15 passed. Includes strict
  closed schemas, disabled/inactive zero bootstrap, anonymous round-trip proof,
  actual Free0/1/2/4/5/10 and Pro/unknown omission, direct-gesture ordering,
  denied/default, stale actor before opt-in, subscription protection/cleanup,
  optimistic save, partial disable and fresh auth-before-current entry.
- Full `npm test`:989 passed,2 existing real-FDC-dump skips,104 files; exit0.
- Root typecheck and full lint: exit0. All five ordered workspace builds: exit0.
  The existing public-worker generator check also exited0; shared worker source
  and generated public asset were not changed.
- Actual HTTPS component fixture `tests/browser/pwa-reminder-ui.mjs`:8 profiles
  in Chromium/WebKit at320/375/1280 including iPhone-UA/observed-standalone variants,
  plus9 boundary scenarios;0 pageerrors and0 external requests. Fields fit the
  viewport, actions meet44px and a keyboard-tab focus ring is observed. Native
  counters remain0 before choices/click; Chromium observes userActivation=true
  when the instrumented requestPermission is called. Stale held responses after
  auth invalidation cannot restore old checked choices. These use instrumented
  SW/Notification/PushManager, not real native permission or delivery, and are not
  a substitute for root's built Next/CSP or R1 real-worker cache checks.
- Packaged p-replicator traceability/report-revision/criterion-scenarios on a
  regular-copy scoped view: all exit0,20 requirements/20 claims, zero gaps.
  OpenSpec strict validation: exit0. DZ static skills verification with the
  checkout as --dir: exists=true, four expected/registrable skills, zero findings.
  An initial wrongly nested --dir returned exists=false despite0; it is retained
  as inconclusive and was corrected, not counted as a skill-layout pass.
- Three real scratch-copy mutants each caused a behavioral assertion failure:
  deferring permission to a microtask, removing the post-subscribe actor guard,
  and removing paid/unknown-tier quota omission. Each restored control passed;
  source and restored hashes matched. No implementation was left mutated.

Private logs/screenshots/results are under
`/var/lib/tarelka/four-features-20261209/pwa-runtime/r5-*`.
The fixture originally tested programmatic focus after mouse use; it was corrected
to actual keyboard Tab/Shift+Tab before asserting focus-visible. One unit fixture
initially treated method GET as a mutation when returning cleanup state; its
explicit method check was corrected. Neither initial failure is counted passed.

No local PostgreSQL test is claimed by this frontend unit. R2 owns actual API
persistence tests; root must rerun the integrated browser/API/identity matrix.
Physical iPhone/Safari install/permission and OS push delivery remain unmeasured.
