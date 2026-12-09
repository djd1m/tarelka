# Independent compact settings review
Reviewer family: codex
Spec revision: sha256:be6f97eba25829f9d967f8c51ebfda96fbbe4de25175b46d83ae90d901892268
Reviewer: /root, different from implementation author /root/settings_compact_plan.
Source reviewed:222cf39c46b8c937c50685aee575b26e058e8445. Date:2026-12-09.

## Verdict
READY for integration of the scoped UI feature; no remaining P1/P2 in reviewed scope. This is not a production release or acceptance of the separate mandatory-email/partner/calendar features. Combine email API+UI coherently before publication. No fictitious live Telegram login, actual erasure, mailbox receipt, physical iPhone, screen-reader or full WCAG certification.

## Inputs and actual checks
Read frozen spec/independent validation, actual settings page/controller/strict request/modal/privacy/form/styles, shared auth-request and existing delete API contract. Compared approved compact prototype and visually inspected real built Telegram375 screenshot plus independently captured WebKit320 erasure state. One main, compact account row and grouped navigation, actual palette/fonts, separate legal footer and explicit consequences are preserved.

Author evidence checked against its terminal receipt:876unit tests passed+2existing skips, typecheck/lint/productionwebbuild,28browserprofiles+18focused groups in Chromium/WebKit. These are author results, not falsely attributed to independent rerun.

Independent checks executed against exact built production Next via separate owned HTTPS loopback proxy, actual product CSP, synthetic intercepted API/SDK:6groups in Chromium375 and WebKit320. Own reports/PNGs and source-before/after SHA256 map retained privately. Verified owner+partner single cabinet/main, no overflow, cancel focus/Escape without mutation, held confirmed DELETE disabling logout/no auth change, correct accepted72h feedback, POSTsuccess+confirmedguest allowing explicit second login with email retained/password cleared, real new-tab legal page preserving draft/mode and no credential mutation,16Tab containment. No unhandled browser errors; all12 reviewed tracked source/test/evidence files unchanged before/after. Author server/log artifacts were not overwritten. Test harness initially needed main-scoped summary selector and separate counting of Telegram challenge vs credential mutations; these harness corrections did not change product code or weaken the intended assertions.

## Findings resolved before final freeze
- P2: pending privacy request could finish after local logout/loginB and mislabel B. Shared privacy busy/ref guard now blocks those transitions, child ignores post-unmount result/callback and parent ignores refresh after unmount. Independently exercised heldDELETE branch. Cross-tab/global account-intent hardening is not claimed by this local UI lock; incoming email/lifecycle integration must preserve stale-result safeguards.
- P2: successful credentials POST followed by explicit authenticated:false held accepted lock indefinitely. Final source clears accepted state, removes success claim, retains email/clears password and permits only explicit re-login; independent two-POST case passed. Network/503 me failure still keeps read-only retry without credential replay.
- Author browser findings: logout focus now waits enabled Sign-in; explicit scoped first/last Tab wrapping supplements native dialog. Independent16Tab loops pass in both engines.

## Spec conformance

| Criterion | Verdict | Evidence |
|-----------|---------|----------|
| AC-settings-compact-1 | met | tests/browser/settings-compact.mjs — Compact ready states and responsive targets; independent Chromium375/WebKit320 unique route/main/role checks. |
| AC-settings-compact-2 | met | tests/unit/settings-compact.test.ts — rejects failed HTTP even with a guest-shaped envelope, malformed JSON, and network failure; exact loader generation source review. |
| AC-settings-compact-3 | met | tests/browser/settings-compact.mjs — email success/migration/duplicate submit/logout and credential errors; independent accepted-POST/guest recovery with explicit second POST. |
| AC-settings-compact-4 | met | tests/browser/settings-compact.mjs — privacy errors/expired session, Telegram pending-close cleanup/challenge failure; existing nonce/config/callback source retained. |
| AC-settings-compact-5 | met | tests/browser/settings-compact.mjs — escaped account text, owner-only label, logout refresh recovery and short modal scroll; checked logout response and active focus restoration. |
| AC-settings-compact-6 | met | tests/unit/settings-compact.test.ts — uses server flags conservatively for %j; independent owner+partner single cabinet. |
| AC-settings-compact-7 | met | tests/browser/settings-compact.mjs — guest, modal keyboard, mode focus, legal draft and safe close; independent Escape cancels without DELETE and initial Cancel focus. |
| AC-settings-compact-8 | met | tests/browser/settings-compact.mjs — privacy cancellation/scopes/pending/collapse/erasure refresh; independent held DELETE blocks logout, own erasure accepted notice. |
| AC-settings-compact-9 | met | tests/browser/settings-compact.mjs — guest, modal keyboard, mode focus, legal draft and safe close; independent real legal new tab preserves email/password/mode, no credentials POST. |
| AC-settings-compact-10 | met | tests/browser/settings-compact.mjs — Compact ready states and responsive targets; independent WebKit320/Chromium375 modal Tab containment and no overflow; visual PNG inspection. |
| AC-settings-compact-11 | met | tests/unit/settings-compact.test.ts — sends only confirmed scope %s without foreign account identity; no API/shared auth-request changes in source diff. UI401/injection/429 author cases passed; backend not newly certified by these mocked UI tests. |
| AC-settings-compact-12 | met | tests/unit/settings-compact.test.ts — keeps migration and registration success separate from rejection; explicit current-success adapter and future panel seam, new email flow separate and required before combined release. |

## Limits and integration obligations
Base seven-action counts exclude the separately authorized email verification panel and nonready/error/pending states. Existing invitation EmailAuth export/controller remains source-compatible and shares one form; future mandatory pending-registration adapter must update both settings and invitation paths. No registration-complete UI claim may be deployed against pending email API. No backend/env/schema source changed by this UI commit; server authorization preservation is diff/source evidence plus existing tests, not a new independent full API audit. Existing global maximumScale remains an explicit accessibility limitation. Production HTTPS smoke and exact integrated-source checks follow release ownership.
