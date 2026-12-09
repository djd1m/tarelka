# Requirements Testability Analysis
Spec revision: sha256:be6f97eba25829f9d967f8c51ebfda96fbbe4de25175b46d83ae90d901892268
Reviewer family: codex
Reviewer: /root, independent of PLAN author /root/settings_compact_plan.
Date: 2026-12-09. Scope: settings-compact, PLAN commit a48e9b5.

## Summary
Verdict: READY for IMPLEMENT. Four stories,12AC,20namedBDD scenarios; no blocking floor and no remaining consequential owner decision. Base/final average93.5. This validates requirements, not code/auth/production behavior. Owner already authorized implementation and ongoing publishing; no duplicate approval checkpoint is inferred.

## Method and evidence
Read exact specification, algorithms, architecture, refinement, completion, implementation/coverage plans, approved prototype README and actual settings/auth/delete source. Applied shared requirements-validator scoring-system and feature-report-contracts. Optional security bonus0: this presentation change preserves existing server trust boundaries rather than claiming new authorization controls.

| Story | INVEST | SMART | Quality | Base/final | Verdict |
|---|---|---|---|---|---|
| US-settings-compact-1 |50|23|20|93|READY|
| US-settings-compact-2 |50|25|20|95|READY|
| US-settings-compact-3 |50|25|20|95|READY|
| US-settings-compact-4 |50|21|20|91|READY|

INVEST each I8/N8/V10/E8/S8/T8: isolated existing UI, implementation negotiable, direct navigation/auth/safety value, bounded presentation components and named acceptance scenarios. SMART all A6/R5/T0: no numeric latency/deadline is invented. Story1 S4 due compact/readable visual judgement bounded by approved source and measured target/viewport/route counts, M8. Stories2/3 S6/M8 have concrete endpoints/outcomes/pending/focus constraints. Story4 S6/M4 is a future integration seam with behavioral absence/state constraints, not a performance metric. Quality each traceability10/completeness10: table below +happy/error/edgeBDD.

Blocking-floor quotations from01_specification.md:
- Story1 AC1: «ровно 7 видимых landing-действий»; AC10: «Tab/Shift+Tab/Space/Enter/Escape» and responsive profiles; SC01/02/15/16 cover roles/edges.
- Story2 AC2: «failed me остаётся error, retry делает read и latest request wins»; AC3: «один POST на pending submit»; AC5: «failure ... не показывает ложный success». SC03–09/14 cover failures, stale responses, legal preservation.
- Story3 AC7: «cancel никогда не вызывает DELETE»; AC8: «scope запроса соответствует выбранной подтверждённой операции»; AC11: «auth bypass/cross-account попытка остаётся rejected existing API». SC10–13/17–19 cover scopes, guest, mutation failure, injection and429.
- Story4 AC12: «никакого network вызова проверки почты нет»; SC20 binds existing supported states and future seam, not a fictitious verified badge.
Every quoted criterion maps below; none has Testable/Completeness/Traceability0.

## Implementation notes, not blockers
- Seven-action count describes base settings states without the separately authorized verification panel. Email task owns new mandatory pending-registration state and may add necessary verification actions; do not hide them to keep a cosmetic count.
- Do not release a partial combined feature that announces mandatory email verification while old registration still bypasses it. Coordinate final API+web release.
- After accepted erasure, preserve started/72h notice, refresh authoritative account state and prevent misleading further sensitive actions; no claim of immediate physical erasure.
- Strict me/logout helpers remain settings-local to avoid changing invite/cabinet behavior. Unknown future credential outcomes never become generic account-created success.
- Native modal needs real browser focus/scroll checks; no physical iPhone, screen-reader or global WCAG certification inferred. No runtime tests executed by VALIDATE.

## Criterion scenarios

| Criterion | Scenario |
|---|---|
| AC-settings-compact-1 | SC-settings-compact-01 — Compact ready states; SC-settings-compact-02 — Role precedence |
| AC-settings-compact-2 | SC-settings-compact-03 — Honest account read; SC-settings-compact-04 — Latest account response |
| AC-settings-compact-3 | SC-settings-compact-05 — Email sign-in and migration; SC-settings-compact-06 — Credential errors; SC-settings-compact-07 — Successful POST failed refresh |
| AC-settings-compact-4 | SC-settings-compact-08 — Telegram continuity |
| AC-settings-compact-5 | SC-settings-compact-09 — Confirmed device logout |
| AC-settings-compact-6 | SC-settings-compact-01 — Compact ready states; SC-settings-compact-02 — Role precedence |
| AC-settings-compact-7 | SC-settings-compact-10 — Privacy safe cancellation; SC-settings-compact-11 — Honest guest privacy |
| AC-settings-compact-8 | SC-settings-compact-12 — Distinct confirmed mutations; SC-settings-compact-13 — Mutation failures |
| AC-settings-compact-9 | SC-settings-compact-14 — Legal preserves form |
| AC-settings-compact-10 | SC-settings-compact-15 — Modal keyboard lifecycle; SC-settings-compact-16 — Responsive visual scope |
| AC-settings-compact-11 | SC-settings-compact-17 — Auth bypass and account boundary; SC-settings-compact-18 — Text injection; SC-settings-compact-19 — Rate limited credentials |
| AC-settings-compact-12 | SC-settings-compact-20 — Verification seam only |
