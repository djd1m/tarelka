# Proposed architecture — PWA installation and reminders

PLAN only. Existing app/scaffold remain intact; no schema/routes/worker/keys added here.

## Architecture Overview

Retain current distributed monolith and same Next.js browser/PWA client. Future Web Push needs
an active service worker in the web client, authenticated subscription/preference handling in
API, durable scheduling/sending and browser-vendor push delivery. Sender placement is an open
architecture decision; do not add a seventh product service by default.

```mermaid
flowchart LR
  Browser[Browser / installed PWA] --> API[Existing API: identity and preferences]
  API --> DB[(Existing PostgreSQL)]
  Sender[Proposed scheduler / sender] --> DB
  Sender --> Platform[Browser push service]
  Platform --> SW[Proposed Service Worker]
  SW --> UI[Neutral OS notification / app open]
```

## Component Breakdown

- Web: manifest/icon polish, contextual install guidance, optional soft prompt/preferences.
- Service worker: receive/show/click with closed actions; no private day/photo cache.
- API: current session, owner checks, CSRF, subscription binding generation and revocation.
- Sender: latest preferences/binding/budget, dedup/expiry, no network while DB locks held.
- PostgreSQL: proposed installation/preference/dispatch records, not deployed entities.

## Technology Stack

Reuse Next.js15/TypeScript, Fastify and PostgreSQL. Web Push transport/library selection and
VAPID key management need a separate approved implementation plan. No SDK/provider is installed.
No paid Apple Developer membership or App Store distribution is proposed for standards Web Push.

## External Dependencies

| Capability needed | Provider / API | Evidence checked 2026-12-09 | Verdict | Requirements |
|---|---|---|---|---|
| Home Screen web app and direct-gesture push permission on supported iOS | Apple WebKit | [WebKit](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/): “in response to direct user interaction”; research R1/R2 | CONFIRMED capability, not Tarelka runtime | FR1/FR2/FR6 |
| Current Safari26 Home Screen behavior | Apple WebKit | [Release notes](https://webkit.org/blog/17333/webkit-features-in-safari-26-0/): “Open as Web App”; research R3 | CONFIRMED capability | FR1 |
| Active SW and subscription for receiving push | Browser Push API | [MDN](https://developer.mozilla.org/en-US/docs/Web/API/Push_API): “For an app to receive push messages”; research R5 | CONFIRMED API prerequisite | FR2/FR5/FR6 |
| Timely actual delivery from this VPS to the user's real iPhone | Browser-vendor push services + device | No live device send or reachability measurement performed | UNCONFIRMED — excluded from completed-stage claims | Future delivery acceptance, pending implementation |

No current-stage deliverable depends on the unconfirmed live-delivery row: this stage produces
research/CJM/mockups, not an enabled push feature. Physical-device delivery remains a future gate.

## Data Architecture

Logical record meanings are in02_pseudocode. Proposed installation references current account or
anonymous device session and has a revocable generation; preferences are installation scoped;
dispatch records refer to binding+schedule versions. Reuse actual free_trial, never copy a
hard-coded remaining10. Secrets/endpoints stay private. Retention and deletion migration remain
open implementation decisions, not a new indefinite personal-data store.

## Security Architecture

Never trust client owner IDs or payload destinations. Auth/CSRF before binding mutation;
revocation before future sends; erase-related queues/endpoints with existing erasure semantics.
Neutral content reduces lock-screen exposure. Browser permission and server preference are both
necessary and separately observable. Existing CSP changes must be narrow and tested, no wildcard.
Private API/photo/diary payloads are excluded from shared offline caches.

## Reconciliation with Pseudocode

No logical/physical contradictions identified: PushInstallation, ReminderPreference,
DispatchReceipt remain proposed logical records, not claimed database columns. Algorithms
ShowInstallPath, RequestOptIn, ScheduleChosenReminder, ChooseHonestBudgetCopy,
BindAndRevokeInstallation, OpenNotificationSafely, ProtectAndRetireSubscription,
RenderAccessibleFallback have no implemented sender or network guarantees in this stage.

## Scalability Considerations

Future scheduling must use bounded batches, unique delivery keys and expiry, recheck settings
without long-lived DB locks during network I/O. Throughput, resource sizing and retention are
not measured by a mockup. No extra VM or server sizing claim is made.
