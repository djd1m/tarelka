# Компактные настройки — Pseudocode

Один алгоритм владеет каждым точным FR claim. SC-ссылки не заменяют claims. Псевдокод не утверждает, что backend уже изменён.

### Algorithm: Render compact landing

REQUIREMENT: `FR-settings-compact-1`
REQUIREMENT: `AC-settings-compact-1`

1. Render settings-scoped header with native links `/` («К камере») and `/diary` once.
2. Render title and account state from controller. Ready guest: one login trigger. Ready authenticated: actual email or Telegram label and small device logout.
3. Render three navigation rows and privacy summary; no mock toolbar, fake identity or duplicate navigation.
4. Count seven visible landing controls only after ready and with privacy closed, excluding shared footer/error/dialog controls.

### Algorithm: Resolve authoritative account state

REQUIREMENT: `FR-settings-compact-2`
REQUIREMENT: `AC-settings-compact-2`

1. Controller owns union `loading | ready(Me) | error(message, lastKnown?)`; no null-as-guest shortcut. Capture monotonically increasing request generation and abort controller.
2. Call settings-specific strict account reader using same-origin credentials. Check HTTP success; parse unknown JSON; require object/data/boolean authenticated, validate known optional field types; never infer owner from email locally.
3. Only the newest mounted generation commits ready; network/status/schema failure commits error, not guest. Abort/unmount does not surface spurious failure.
4. Retry starts a new read generation; pending and error hide guest forms/Telegram. Preserve public navigation and visible error/retry.
5. Prefer a new strict helper/controller local to settings: shared `fetchMe` is also used by invite, so changing its contract requires explicit invite regression tests and is unnecessary here.

### Algorithm: Authenticate by email in modal

REQUIREMENT: `FR-settings-compact-3`
REQUIREMENT: `AC-settings-compact-3`

1. On login trigger showModal auth dialog; own email/password/mode in React memory; use existing autocomplete and validation semantics.
2. Submit only when no credential operation is pending; capture selected mode and call existing submitCredentials login/register helper exactly once.
3. Failure: announce helper message, retain editable mode/email and enable explicit corrected submit. Never persist credentials outside component memory.
4. Success: immediately clear password; retain created/migrated notice; enter accepted-awaiting-account state and refresh me.
5. Authenticated read: close modal, put success notice on landing, focus account/camera control. Failed read: announce accepted credentials plus refresh failure; offer read retry only. Never replay POST automatically.
6. Close/Escape during pending clears password; parent controller still owns the issued operation and result, so reopening cannot start a second pending submit. Closing is not cancellation of server login.

### Algorithm: Preserve secondary Telegram flow

REQUIREMENT: `FR-settings-compact-4`
REQUIREMENT: `AC-settings-compact-4`

1. Mount existing TelegramLoginButton only within guest auth modal after authoritative guest state. Pass configured botDeepLink and nonce from server page.
2. Preserve browser challenge prepare, user-click popup, expiry/timeout/error/retry; do not replace production flow with prototype session assignment.
3. On dialog close unmount Telegram flow and run existing abort/generation cleanup; stale callback cannot redirect. Keep EmailAuth state mounted as needed for legal-tab preservation.
4. Keep root TelegramAutoLogin in Mini App and existing successful browser redirect. Authenticated read never renders an extra Telegram login prompt.

### Algorithm: Logout current device honestly

REQUIREMENT: `FR-settings-compact-5`
REQUIREMENT: `AC-settings-compact-5`

1. Guard against duplicate logout; POST same-origin existing logout URL with checked status and network failure handling (settings-local wrapper may leave shared helper unchanged).
2. Failure: retain known account context, show error, re-enable explicit retry; never say logout succeeded.
3. Success: invalidate previous me generation, read authoritative me; false → guest and focus login. Read error → error/retry read; true → show still-authenticated recovery instead of fabricated logout.
4. Clear pending in finally; retain no password and make no deletion request.

### Algorithm: Route one role-aware list

REQUIREMENT: `FR-settings-compact-6`
REQUIREMENT: `AC-settings-compact-6`

1. Fixed native links `/pro` and `/support`; support target is application URL, not copied bot username.
2. Third native link always `/cabinet` exactly once. Label owner first, else partner, else programme. Role text reflects both flags without adding a second cabinet route.
3. On unknown account state label conservatively as programme; do not grant rights or issue cabinet/admin actions. Destination API remains authority.

### Algorithm: Expose distinct privacy confirmations

REQUIREMENT: `FR-settings-compact-7`
REQUIREMENT: `AC-settings-compact-7`

1. Native details starts closed. Expanded authenticated state shows separate withdrawal and erase descriptions including diary retained versus irreversible 72h erase.
2. Guest/unknown states show honest sign-in/check-account explanation, no enabled DELETE controls. Guest login action opens the same auth dialog.
3. Privacy action only selects scope and opens named modal; initial focus Cancel; visible consequences match scope. No network mutation yet.
4. Cancel/Escape closes modal, clears selected scope and returns focus to original action. Confirm delegates selected scope once to mutation controller.

### Algorithm: Send and report confirmed privacy mutation

REQUIREMENT: `FR-settings-compact-8`
REQUIREMENT: `AC-settings-compact-8`

1. If pending exists ignore duplicate confirms. Snapshot selected scope, disable privacy mutations, render pending status outside collapsible details.
2. DELETE same-origin account endpoint with credentials and JSON confirm true plus selected allowed scope only; no client account ID.
3. 200 accepted: withdrawal → cards closed, diary retained; erase → started, within 72h. 409 erasure_already_running → already-running notice, no new success. 401 → login/session recovery; 422/5xx/network → actionable error.
4. Always clear pending; announce outcome outside details. Do not retry mutation from effect/render; new attempt requires explicit confirmation again.

### Algorithm: Open actual legal documents without losing draft

REQUIREMENT: `FR-settings-compact-9`
REQUIREMENT: `AC-settings-compact-9`

1. Reuse LegalLinks newTab within registration; native links `/legal/privacy` and `/legal/terms` target blank with noopener noreferrer.
2. Do not alter auth state, modal open state or inputs on document click. Keep mode and password in current React instance during the tab visit.
3. Use existing root SiteFooter once; do not copy mock legal-preview destinations or create a second footer. Scope link styling to preserve legal underline.

### Algorithm: Apply scoped accessible presentation

REQUIREMENT: `FR-settings-compact-10`
REQUIREMENT: `AC-settings-compact-10`

1. Use settings CSS module/root classes, existing fonts and palette; apply row/button styling to named owned elements only.
2. Native anchors navigate; buttons mutate/open dialogs; details/summary disclose; use only one page main and sections within DeleteDataScreen.
3. Use native dialog showModal/close (or equivalent tested implementation): accessible title, inert background/focus containment, Escape cancellation and explicit close, safe initial confirm focus and stored trigger restoration.
4. Keep mode buttons mounted or restore focus on selected replacement after switch. Auth success/unavailable trigger uses sensible existing account/camera target.
5. Ensure minimum 44×44 controlled target boxes, wrapping email, min-width: 0 and viewport-bounded scrollable modal; verify actual browser geometry and keyboard sequence.

### Algorithm: Preserve server trust boundaries

REQUIREMENT: `FR-settings-compact-11`
REQUIREMENT: `AC-settings-compact-11`

1. Continue same-origin session-based helpers and existing nonce propagation. Never infer server role rights from route label or accept client account ID for deletion.
2. Render account/error values through normal escaped React text; no dangerouslySetInnerHTML. Log neither credentials nor tokens; fixtures use reserved test identities.
3. Keep auth validation/429, consent, quota/trial/attribution and delete transactional/auth contract unchanged. UI handles rejected protected requests as failures.
4. Verify bypass, foreign actor, injection text and 429 through appropriate existing API and focused UI tests; no new API/security mechanism is claimed.

### Algorithm: Reserve future verification seam

REQUIREMENT: `FR-settings-compact-12`
REQUIREMENT: `AC-settings-compact-12`

1. Account controller supplies authoritative Me to account row; leave a documented component insertion point immediately after it.
2. Render no new verification field/badge/request/placeholder now. Future feature must extend API types, panel and tests in its own validated change.
3. Keep no empty spacer or focus target for absent panel; this feature never depends on email delivery. Keep registration outcome handling extensible for a later verification_required/pending/check-mail result: only the current explicit ok branch may report account created; unknown or pending future outcomes must not imply authenticated success. Email verification feature owns the new contract and mandatory new-registration flow.
