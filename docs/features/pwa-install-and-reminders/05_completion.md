# Design-stage completion and future release gates

Stage: PLAN/CJM/mockups, not product completion. Backlog, source audit and primary-source
research are delivered by this unit. Prototype construction and independent requirements/UX
validation are separate work units. No push is enabled or sent.

## Criterion coverage

Acceptance criteria AC1–AC8 are proposed runtime criteria. No executable implementation tests
exist for this feature yet. This file deliberately does not claim a passing implementation
coverage gate. Before IMPLEMENT, an independent requirements-validator report must bind the
specification SHA and map each AC to its namedSC-PWA scenario.

## Design handoff

- Product owner reviews CJM, icon and proposed schedule/quiet-hour values.
- UI agent builds isolated HTML/CSS/SVG prototype, labelled synthetic/system illustration.
- Independent reviewer checks platform constraints, privacy, copy and denial/off paths.
- QA captures Chromium/WebKit320/375/1280 with no overflow, console errors or real permission.

## Future Deployment Plan

First approve data/identity contracts and sender placement; then implement and test in isolated
DB/fake transport; create a disposable test subscription only with explicit device participation;
run actual iPhone installed-app checks. Store VAPID/private endpoint material outside Git. Build
coherent images only after checks/review; release behind explicit feature/config control.
Existing web camera/diary remain usable if notifications are unavailable or disabled.

## Rollback Procedure

Future sender can be paused independently, stale jobs expire, and bindings remain revocable.
Roll back service worker with a versioned cache/update plan; do not leave private cached data.
Concrete migration/rollback commands depend on the approved implementation and are not tested
or invented in this design-only stage.

## Monitoring and Handoff

Proposed own-journal events: install CTA, observed standalone launch, permission result,
subscription confirmed/revoked, send attempt/provider result, expired/duplicate skip, app open
from push. Provider acceptance is not proof of display/read. No new analytics exists yet.
Keep endpoint/payload/user-food content out of ordinary logs. Dev/QA/operations receive the
future contract, fake transport/device plan, rollout and disable procedure before release.


## Design handoff — 2026-12-09

CJM/research and fifteen interactive mockup states are ready in
`docs/mockups/pwa-2026-12-09/`. Independent requirements validation is READY for design
(base88.3/100, eight named criteria); this is not runtime implementation approval.
The mockup author checked60 screen/viewport profiles and9 interaction flows.
An independent reviewer additionally checked critical Chromium320/WebKit375 paths,
neutral/unknown/zero/Pro notifications, refusal, timezone/quiet hours, optional email
and zero real permission/API calls. Review: `docs/mockups/pwa-2026-12-09/independent-review.md`.

Owner selection of icon/CJM/reminder policy remains pending. All production service-worker,
push sender/subscription, device proof and email-verification work remains unimplemented.
Related email task: `docs/backlog/pwa-email-verification-resend.md`.
