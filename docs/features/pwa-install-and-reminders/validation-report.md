# Independent PWA design requirements validation
Spec revision: sha256:df948cec3993710679fc2050640ab816fed9ef351b549a864605a6838c156e4b
Reviewer family: codex
Source revision: 680122a; PWA PLAN author commit3676047.
Date: 2026-12-09. Scope: proposed requirements/CJM, not implementation or mockup acceptance.

## Summary

Verdict: READY for the current design/prototype stage. Three stories, eight named criteria,
zero design-stage blockers. Base weighted mean88.3/100; security-adjusted mean91.7/100.
This does not authorize or certify runtime IMPLEMENT: sender/data/API decisions, owner approval,
physical-device proof and real delivery checks remain future gates. Mockups are being authored
by a separate unit; this report does not grade screenshots that it has not received.

## Method and evidence

Applied /home/.claude/skills/requirements-validator/SKILL.md, its scoring-system and
feature-report-contracts references. Read the nine PWA design artifacts, both related backlog
items, existing manifest and auth/me Free-budget fields, project CLAUDE/AGENTS. SHA measured
from the frozen specification matches the parent-provided digest. No input document mutated.

Reopened primary WebKit/MDN pages on2026-12-09, including the direct-gesture condition,
Safari26 Home Screen behavior, unsupported iOS beforeinstallprompt, active-SW prerequisite,
permission outcomes and unsubscribe. The sources confirm technical capabilities, not this
server's reachability, a device's permission, installation or delivery. New OpenSpec files
formalize the same proposed behavior and explicitly keep production tasks unchecked.

## Weighted scoring

| Story | INVEST /50 | SMART /30 | Quality /20 | Base /100 | Security bonus | Adjusted | Status |
|---|---|---|---|---|---|---|---|
| US-PWA-1 Installation and recognizable icon | 50 | 21 | 20 | 91 | 0 | 91 | READY |
| US-PWA-2 Chosen meal and truthful budget reminders | 38 | 25 | 20 | 83 | +5 | 88 | READY |
| US-PWA-3 Control and stop without losing app access | 46 | 25 | 20 | 91 | +5 | 96 | READY |

INVEST1:8/8/10/8/8/8; INVEST2:8/8/10/4/0/8; INVEST3:8/8/10/4/8/8.
US2 receives Estimable4 and Small0 because its runtime story spans preferences, sender,
transport and budget/identity seams; it is not yet a dispatchable single implementation unit.
US3 receives Estimable4 pending retention/identity/API contract decisions. These are future
handoff limitations, not invented sprint estimates. Design artifacts can proceed independently.
SMART1:6/4/6/5/0; SMART2/3:6/8/6/5/0. Visual brand approval is partly qualitative;
no response-time or precise-delivery SLO is invented to obtain Time-bound points.
All stories receive Traceability10 and Completeness10 on the quoted AC evidence and table below.

Security bonus applies only to US2/3: specific session binding/CSRF/revocation/cache/private
payload requirements exist. No webhook surface is proposed; webhook signature scoring is N/A.
Growth applicability is evaluated separately: the existing project brief has seven seed IDs,
and the unmodified check-growth-trace utility passed7/7 against root Specification. The skill's
+5 traceability bonus is recorded outside the weighted story score; it is not new PWA uptake,
retention measurement, implementation proof or a private business-research conclusion.

## Criterion scenarios

| Criterion | Scenario |
|-----------|----------|
| AC-pwa-install-and-reminders-1 | SC-PWA-1 Установка iPhone и другая среда |
| AC-pwa-install-and-reminders-2 | SC-PWA-2 Разрешение без принуждения |
| AC-pwa-install-and-reminders-3 | SC-PWA-3 Обед и ужин в выбранной зоне |
| AC-pwa-install-and-reminders-4 | SC-PWA-4 Остаток известен неизвестен или исчерпан |
| AC-pwa-install-and-reminders-5 | SC-PWA-5 Анонимная установка и смена пользователя |
| AC-pwa-install-and-reminders-6 | SC-PWA-6 Безопасный возврат из уведомления |
| AC-pwa-install-and-reminders-7 | SC-PWA-7 Защищённая подписка и обслуживание |
| AC-pwa-install-and-reminders-8 | SC-PWA-8 Доступные и честные макеты |

## Quotes supporting testability and completeness

All excerpts below come from01_specification.md under the named criterion, not runtime tests.

- AC1: «прототип не утверждает факт установки по нажатию на свою кнопку».
- AC2: «на загрузке запроса нет; запрос допустим только в поддерживаемом контексте по нажатию».
- AC3: «повторное задание не дублирует отправку, старое время не выдаётся за актуальное».
- AC4: «при нуле нет обещания бесплатного анализа, пользователю Pro не навязывается неверный Free-лимит».
- AC5: «старые будущие отправки прекращены и привязка отозвана; данные A не показываются B».
- AC6: «открывается только разрешённый same-origin экран с повторной проверкой сессии/остатка».
- AC7: «авторизация/CSRF блокируют чужое изменение, endpoint не раскрывается».
- AC8: «нет горизонтального переполнения, основные цели ≥44 px, фокус виден».

Happy/error/edge coverage is present: install environments, default/denied/unsupported,
quiet/pause/repeat, known/null/zero/Pro budget, identity revocation, hostile destination,
foreign changes/410 and offline. Nonzero Traceability is supported by the exact table above.
No blocking floor is triggered. Tests and live feature behavior are not inferred from BDD text.

## Additional mandatory security BDD variants

These generated scenarios refine existing ACs without changing the frozen spec or claiming tests.

### SEC-PWA-1 Authentication bypass (AC5/AC7)
Given client B knows an installation ID owned by A; When B submits binding/preferences
or forges an owner ID without A's active session; Then the server refuses mutation and
reveals neither endpoint/key material nor A's budget. A rejected request creates no future send.

### SEC-PWA-2 Injection and unsafe destinations (AC6/AC7)
Given a category/zone/title/destination contains script markup, SQL syntax, javascript URL,
a protocol-relative URL or encoded external host; When the request, preview or click is processed;
Then input is validated against code-owned allowed values, labels are text, SQL is parameterized
and the notification cannot execute content or open an external destination.

### SEC-PWA-3 Cross-owner and revocation race (AC5/AC7)
Given a queued task captured binding generation A; When logout/switch/erasure wins before
send reservation and a worker resumes; Then the old generation cannot enqueue a fresh send.
Already handed-to-OS messages are not promised retractable; opening rechecks the current actor.

### SEC-PWA-4 Repeated mutation or scheduling (AC3/AC7)
Given repeated preference/subscription requests or duplicate schedule jobs; When accepted work
is retried concurrently; Then request admission is bounded, duplicate event keys cannot create
multiple sends and CSRF requests are refused. Numeric limits and terminal-provider semantics
must be fixed in the implementation contract. No new authentication endpoint is introduced;
email registration/confirmation flood tests belong to the separate Resend backlog task.

## Named caveats before runtime IMPLEMENT

- Select sender placement/transport/VAPID ownership and concrete API/physical schema before dispatch.
- Approve icon, sample hours, quiet interval, cadence, low-balance threshold, repeat soft-prompt
  policy and endpoint retention; proposed values are not silently accepted defaults.
- Specify changing zone/time after a message already delivered that day. Schedule-version dedup
  alone does not establish a once-per-category/local-day product rule across version changes.
- Keep Safari/standalone identity handoff explicit; optional email confirmation is a separate task,
  not a magic login and not a requirement for installation or anonymous camera use.
- Establish physical iPhone/Home Screen permission/send/click/off behavior and transport reachability.
  Delivery can be delayed; documentation is not actual sending evidence.
- Resolve API/body bounds, rate limits, retries/expiry/410 and revocation transaction boundaries.
  The current high-level proposed algorithms do not substitute those contracts or DB tests.

These caveats are listed, not scored as passed. They do not block producing the requested CJM/mockups;
this report must not be used as approval for production implementation or an enabled feature.

## Mechanical checks actually executed

- Unmodified official p-replicator1.13.2 utility on a hash-identical regular-file view of
  this one feature: traceability PASS16keys, report-revision PASS, criterion-scenarios PASS.
  This is explicit feature scope; historical global validation-report debt is not graded passed.
- OpenSpec1.15.0 strict noninteractive validation of pwa-install-and-reminders: PASS, no issues,
  after removing generated private metadata so only the four owned Markdown files are needed.
- dz CLI0.8.64 skills-verify --static: PASS4project skills. Static layout is not runtime registration.
- Packaged growth trace: PASS7existing seed requirements. This is linkage, not implementation.
- git diff --cached --check: PASS. Commit4a475cd contains exactly four new OpenSpec Markdown files.

## Primary technical sources rechecked

- [WebKit iOS Web Push](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)
- [WebKit Safari26](https://webkit.org/blog/17333/webkit-features-in-safari-26-0/)
- [MDN permission request](https://developer.mozilla.org/en-US/docs/Web/API/Notification/requestPermission_static)
- [MDN installability](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable)
- [MDN Push API](https://developer.mozilla.org/en-US/docs/Web/API/Push_API)
- [MDN unsubscribe](https://developer.mozilla.org/en-US/docs/Web/API/PushSubscription/unsubscribe)

No additional external quotations copied; the research/architecture artifact already carries
short reconciled excerpts. No paid calls, credentials, provider dashboard, actual permission,
notifications, emails, database/user-data edits, app changes or deployment performed.
