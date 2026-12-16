# PWA reminders operation and retirement

The [16 December owner pilot](pwa-pilot-2026-12-16.md) uses `N4_PUSH_MODE=pilot`. The initial 9 December release used `N4_PUSH_MODE=disabled`. Install/public offline assets work
independently; disabled capability does not mean a user has granted notification
permission. Real OS delivery remains unverified until a controlled opted-in
device test. No test fixture hostname/resolver may enter production configuration.

Live configuration belongs only to API: VAPID pair/key ID, HTTPS or mailto
subject, nonempty subset of the code-owned provider hosts, AES keyring/active ID.
Keys can be generated locally into protected files; no merchant/Resend key is
needed for Web Push. Do not put keys in Git, web env or an image. The UI starts
with lunch/dinner/quota choices off and requires an explicit native gesture.
Provider accepted is not proof of OS display. An already admitted notification
can arrive after opt-out; quotas are snapshots, and click refreshes identity.

Before enabling delivery, validate complete config, use only a controlled device,
choose one actual future local time outside quiet/pause, and observe permission,
delivery, fixed click, fresh identity and disable. Record actual browser/device
versions. WebKit/iPhone-UA tests are not physical iPhone evidence. Keep real
email and real payment activation separate from this procedure.

For rollback, first disable push on every API process and drain the existing
sender. Keep the compatible API/schema and financial writers; do not restore an
old blanket-refund/automatic-payment writer against new financial history.
Revoke active bindings with the accepted DB helper under its budget/account/
session lock contract, and confirm queued work is skipped and secrets cleared.
Never resend ambiguous sending rows. No destructive schema down-migration.

Stage a retirement worker and derive a web image from a reviewed immutable image:

```bash
node scripts/pwa/generate-kill-worker.mjs /absolute/fresh/staging/sw.js
docker build --build-arg BASE_WEB_IMAGE=sha256:REVIEWED_LOCAL_IMAGE_ID \
  -f scripts/pwa/Dockerfile.kill -t n4-tarelka-web:PWA_RETIREMENT /absolute/fresh/staging
```

The build context must contain only that staged artifact. This produces a
reviewable image; these example commands do not deploy it. Serve its file at the
same `/sw.js` URL with no-cache, preserving the root scope. The retirement worker
deliberately activates/claims to retire interception, without navigation/reload,
fetch/push handlers or permission requests. Ordinary worker updates still wait
for the user's idle-aware reload action.

Wait for the new worker's `activated` state before checking caches. A controlled
client may repeat cleanup with the closed `{type:'N4_RETIRE_PUBLIC_CACHE',version:1}`
message and a MessageChannel acknowledgement. Inspect after an ordinary reload;
only this app's bounded public cache names disappear, unrelated caches survive.
Removing page registration alone does not retire already installed workers.
No instant device-wide uninstall or recall of an admitted push is promised.

The isolated rehearsal uses actual built Next over loopback HTTPS: Chromium
receives normal worker then retirement at the same URL, waits for activation and
acknowledgement, preserves the current document/unrelated cache, and confirms
retirement after reload. An earlier check raced activation and was corrected to
wait for the actual lifecycle; it is not counted as a pass. A separate local
derived-image probe verifies the artifact path and node UID1000 without network
or deployment. Private run evidence is under pwa-runtime/rollback and r6-shell.

The combined release schema also includes023: one active installation per
server-visible device_session. Keep retained same-session admission facts for
replacement frequency limits. A foreign surviving installation cookie proves
only the exact old binding's retirement; it cannot adopt identity, preferences,
endpoint or budget. Keep this recovery and all caller-level rollback semantics
when deploying or rolling forward. See [combined rollout record](pwa-payments-release-2026-12-09.md)
for the20→23 compatibility boundary and the independent review outcome.
