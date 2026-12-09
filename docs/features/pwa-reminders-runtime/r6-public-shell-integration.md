# R6 public-shell integration checkpoint

Accepted R1 sourceaa2d871 is integrated in609acb0. This checkpoint wires its
public-only worker and install panel; sender/preferences/full R7 and production
release remain separate pending units.

- App Router mounts a public worker registration bridge with no actor bootstrap,
  notification permission, subscription, automatic activation or reload. The
  dedicated Pages Router email-proof screens do not inherit that bridge.
- Compact settings adds one collapsed install/update section. Its explicit
  actions receive auth/dialog busy state; the existing account/privacy actions
  and single main landmark remain.
- CSP adds only worker-src self. Worker/offline/font static paths bypass nonce
  middleware; encoded email-proof canonicalization and privacy are preserved.
  sw.js has no-cache plus Service-Worker-Allowed:/; touch icon is declared.
- Root build checks the generated worker before the existing ordered, properly
  failing workspace builds. No lockfile/dependency change occurs in this unit.

Actual checks: generator check, typecheck, scoped lint and built Next passed.
An isolated HTTPS proxy against that actual built Next then passed Chromium375/
1280 and WebKit320/375: no page errors, no external network, zero permission
calls, one main, no horizontal overflow, collapsed install disclosure, correct
touch metadata/CSP/worker headers and exactly six approved CacheStorage assets.
The320 screenshot was visually inspected. This is built Next/CSP evidence in
addition to R1's bundled component fixture; it is not physical iPhone proof.

Private runner/artifacts: pwa-runtime/r6-shell under the assigned run directory.
Initial runner needed the same local-only self-signed Chromium certificate flag
as R1 and corrected its expected font filenames; that attempt is not a pass.
Final runner closes only its own Next/proxy/browsers. No production service,
provider, user permission or endpoint enrollment was changed.
