# R6 state/config integration checkpoint

Actual API server now registers PWA privacy before its general limiter, then
the accepted cookie-bound state routes and encrypted repository. Config is
validated before serving; absent push mode means disabled. A private raw snapshot
is collected only in the API env boundary, with startup refusal for invalid live
keys/policy and no secret values in errors. Bootstrap redacts VAPID/data keys.

A bounded nonoverlapping60s DB cleanup timer drains on server close. The sender
loop must not duplicate it. Sender scheduling itself still awaits accepted R4
integration; new preference UI awaits mounting and final built-browser checks.

Compose forwards push keys only to API. Approved Yoo receipt config names also
reach API/test configuration for accepted P2; this does not enable money routes
or change the deployed fake setting. New Yoo/PWA real activation is not claimed.

Actual checks on the combined source:98 config/source-boundary/public-worker
unit tests,34 real PostgreSQL state/lifecycle checks, shared/API builds, root
typecheck and scoped lint pass. The actual-server probe confirms disabled
capability creates no state and an encoded-route early429 retains private
no-store/no-referrer. A valid synthetic private config survives the complete
env boundary; invalid provider policy refuses before use without leaking keys.

Read-only Compose rendering with the existing protected runtime profile and the
real env-wiring guard passes for API/recognizer/web. Secret-bearing rendered
configuration was neither printed nor saved; only names/statuses were recorded.
No production config/container/database was mutated. Final release and remaining
P3 monetary writers, R4 sender, R5 mounting, independent review are still required.
