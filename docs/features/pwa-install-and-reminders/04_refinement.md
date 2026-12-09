# Refinement and review plan

Design-stage scope; all runtime checks below are future acceptance, not current PASS.

## Edge Cases Matrix

| Scenario | Expected handling |
|---|---|
| Browser vs installed iOS vs Telegram WebView | Honest install guidance/capability detection; no forced install deep link |
| Empty/no permission/default/denied | No send, no repeated load-time request; explain optional settings |
| Unknown legacy Free remaining / Pro / zero | Omit fabricated count; current entitlement-aware copy |
| Offline or delayed delivery | No success fiction, no expired lunch backlog burst |
| Midnight/local zone/DST/timezone change | Current user zone/preferences; diary MSK unchanged |
| Concurrent scheduler claims / max batch | Durable unique event keys and bounded work |
| Logout / account switch / delete races | Recheck binding generation before send; revoke pending work |
| Provider failure / expired endpoint | Bounded retry only before expiry; retire invalid subscription |
| Malformed external destination / CSRF | Refuse cross-origin action and unauthorized binding mutation |
| Private cached data on shared phone | Do not put private diary/photo/API payloads in shared SW cache |

## Testing Strategy

Unit: time windows, quota-copy known/null/zero/Pro, allowlisted destinations, paused/denied states.
Integration: real ownership and logout/switch/erasure transactions; concurrent scheduling dedup;
provider retry/410/expiry with fake transport, network outside locks. Browser: install guidance,
semantic controls, states,44px/no overflow/focus, no real notification permission in prototype.
Device E2E: actual iPhone/Home Screen permission/send/click/off/relaunch and Android comparison.
Performance/capacity require a real workload; prototype cannot supply a load result.

## Security BDD Variants

Given a subscription belongs to A, when B submits its endpoint/ID or a CSRF request, then refuse
without rebinding or exposing keys. Given a push contains an external/javascript destination,
when clicked, then allowlist refuses it. Given logout races a scheduler lease, when sender
rechecks binding generation, then old pending send is rejected. Already handed OS notifications
are not promised retractable.

## Accessibility / visual checks

Use existing approved dark/yellow brand. Main actions44px, visible focus, semantic labels,
contrast4.5:1 normal/3:1 large, widths320/375/1280 in Chromium/WebKit. System permission artwork
must be labelled simulation; exact OS rendering belongs to the platform, not the web page.

## Open Decisions / Technical Debt

Final icon, times/cadence/cooldown and balance threshold; sender placement/library/VAPID;
subscription retention; account-switch opt-in behavior; suppression after saved food; device
session continuity and compatibility matrix. These are explicit proposals for review rather
than silent deployed defaults. No fake delivery metrics or tests are added to fill a checklist.
