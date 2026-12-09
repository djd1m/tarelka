# R1 public shell implementation and handoff

R1 source baseline2654344; specification frozen SHA256
`f6afee6923f5d46c2cbef5c28bb6d7c81a6270e9b44ed34d156e4b840e28c5f6`.
Intent validation df7ee27 was consumed before dispatch. Later R4-only provider
401/403 amendment changes no R1 behavior; this unit did not rewrite that plan.
This is implementation evidence for R1, not final R7 acceptance or deployment.

## Concrete ports for integration

- `app/pwa/install-panel.tsx`: `PwaInstallPanel({busy?: boolean})`. Place in the
  existing compact settings flow. `busy` covers capture/auth operations; install
  and explicit update buttons are disabled while busy. No registration/account
  requirement and no Notification permission or PushManager.subscribe call.
- `app/pwa/install-controller.ts`: observation helpers, `registerPublicWorker`,
  `watchWorkerUpdate`, `reloadForWorkerUpdate`. Registration uses `/sw.js`,
  scope `/`, updateViaCache none. A deferred prompt is exposed only after an
  actual beforeinstallprompt event. A successful click is never an installed
  assertion. Safari/iPhone, touch iPad, standalone and Telegram guidance differ.
- `app/pwa/notification-protocol.ts`: `createNotificationProtocol()` returns
  strict `parse(raw,nowMs)` and `format(category,freeRemaining?)`. R5 must reuse
  this formatter for preview and omit unknown/Pro/unselected numbers. This pure
  module reads no identity/budget, so R5/sender must supply authorized values.
- `scripts/pwa/generate-public-worker.mjs`: generates the served self-contained
  `public/sw.js` from that exact protocol, worker template and six public assets.
  Run `node scripts/pwa/generate-public-worker.mjs --check` in build/CI. A source
  or asset change requires explicit regeneration. No importScripts and no app
  bundle/session/API dependency in the worker.

Root R6 still owns mounting, `worker-src 'self'`, SW no-cache/header policy,
Service-Worker-Allowed `/`, middleware exclusions for public offline/font/worker
assets, touch-icon metadata and shared package/build wiring. This unit changes
none of those shared files. Until that integration there is no product entry
point for the component and the current application has not been redeployed.

R5 must prepare the active worker, capability and current actor before the
explicit enable gesture. Requesting permission after an asynchronous setup/API
await can lose user activation on iOS. Anonymous actor bootstrap belongs to
explicit preference opening, never the install component's mount.

## Implemented boundaries

Exactly six public paths can enter CacheStorage: offline document, existing
192/512 PNGs, derived180 PNG and the two existing font files. Unknown chunks and
all private/HTML/API/photo/query/RSC/prefetch/nonGET/cross-origin requests bypass
cache reads and writes. Public keys are newly constructed bare URLs with omit
credentials and no caller headers. Redirect/opaque/non200/private/no-store/
Set-Cookie/Vary-personalized/unexpected-content-type responses cannot be stored;
existing unsafe entries are not returned. Navigation uses network no-store,
with an embedded neutral503 document on failure and no cache lookup for a user
URL. Cache activation removes only this application's bounded versioned names.

There is no automatic skipWaiting, claim or reload. The explicit idle-aware
button sends the closed activation message; only its own controllerchange
listener reloads. A worker retiring during the click falls back to the requested
ordinary reload. No permission request occurs during install or update.

Push validates actual UTF8 size512, flat closed fields, decoded duplicate keys,
UUID, category/version, canonical UTC dates, expiry in the next15minutes and
optional integer0..10. It formats only local Russian question/pluralization,
not supplied display text. Push reads/writes no cache and performs no fetch.
Click ignores supplied action/data/URL, navigates an existing same-origin window
to `/?reminder=1` before focusing the returned window, or opens that fixed target
after null/failure. Fresh auth/current-state handling remains R5/R6 work.

## Actual checks

Commands use Node22.12+ from the coordinator's pinned Node22 installation and
the clean isolated worktree; npm ci --ignore-scripts completed0. No secrets or
production runtime/database configuration were loaded.

| Check | Actual result |
|---|---|
| `npm test` | 101 files,961passed,2existing FDC-dump skips; exit0 |
| `npm run typecheck` and `npm run lint` | both exit0 on final source |
| `npm run build` | all five ordered workspace builds exit0; after the final public-cache hardening, web build repeated and exit0 |
| Focused `tests/unit/pwa-public-shell.test.ts` |15passed; actual generated-worker events/CacheStorage/notification/click execution in vm, and install/controller helpers |
| `node tests/browser/pwa-public-shell.mjs` |8actual Chromium/WebKit profiles pass,320/375/1280px,0pageerrors,0external requests,0permission/subscribe calls |
| Actual browser SW/cache/offline/identity/update | Chromium375: exactly6public assets after private requests; A→B auth fixture stays fresh; offline API rejects and private navigation is neutral503; waiting worker remains waiting while busy, explicit button activates/reloads |
| Guard mutations | Removing deny-before-cache, decoded-duplicate check or navigate-before-focus separately makes the corresponding existing runtime test fail with exit1; no generated-artifact-drift shortcut. Original bytes restored and focused suite green |

Private reproducible logs/screenshots/results are under
`/var/lib/tarelka/four-features-20261209/pwa-runtime/`: `r1-*.log`,
`r1-mutations.json`, and `r1-browser/results.json`. Browser runner creates its
own loopback TLS fixture on an ephemeral port and closes only that server and
its own browsers. It bundles the actual component and serves the actual worker;
it is not a built Next/CSP integration test. Fixture CSP mirrors the intended
nonce/strict-dynamic policy plus worker-src self, not a production policy change.

Apple touch icon is a deterministic contain resize512→180 using installed
Sharp, visually inspected; original brand remains unchanged. Input512 SHA256
`623589fa040a5ca89fea6a6b132e46491570a4182fea78ee8ff304e3d1deb3a3`;
output180 `1601484c1d4ef8826ec7c6fb13f02878c11db3f728d54e451c863afa5c9cd26e`.
It is the existing simple plate mark, not a newly commissioned icon.

## Self-review fixes and limits

Review found two concrete boundary gaps before handoff: original cache keys
copied the caller's headers/credential mode, and a benign Purpose header could
mask Sec-Purpose prefetch. Both were fixed and tested on final source. Retiring
worker update races also fall back to an ordinary user-requested reload.

No physical iPhone installation/crop/delivery, native OS permission, real push,
provider call, server binding/scheduling/identity bridge, production deployment
or final cross-unit R7 acceptance is claimed. iPhone-UA and WebKit profiles
measure browser rendering/observations only. Existing Free10, auth, financial
logic, historical migrations and all shared integration paths are unchanged.
