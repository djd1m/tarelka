# Gallery retries and Telegram browser login — 2026-12-09

Published to https://тарелка.site/ (ASCII host: xn--80aaoue2am.site).

Gallery selection now uses a real file input receiving the tap. Upload progress hides camera-permission notices. Refused/failed scans show a useful message, the selected image when available, and a direct gallery retry; camera capture remains an option. Re-selecting the same file after an error creates a fresh upload attempt.

Ordinary browsers now show the Telegram sign-in button even when the Mini App SDK is installed with empty initData. The same button creates a Telegram account on first successful authorization. Actual Mini Apps keep their existing automatic initData login.

The official legacy Login Widget JavaScript API supplies the popup origin correctly. The new OIDC SDK was tested with a genuine popup and returned `origin required`; it is not used in this release. The Widget's HMAC-SHA256 signature uses SHA256(bot token), separately from the Mini App verifier. Only the verified numeric Telegram identity and canonical replay hash are used. Authentication dates older than five minutes or more than 30 seconds in the future are rejected. Raw authentication payloads and profile fields are not persisted.

A random five-minute nonce is bound to the browser session, stored as a hash, and consumed once in the same transaction as account/session migration and global signature-replay protection. This nonce is a same-origin CSRF/retry control, not a Telegram-signed claim. Refreshing an attempt invalidates the previous unused nonce. Consistent advisory locking prevents refresh/completion lock inversion; erasure invalidates outstanding challenges.

The SDK opens its popup directly in the user click. Cancellation, missing callbacks, popup blocking and loading failures offer a recoverable retry. Only /settings allows the official Widget's fixed https://oauth.telegram.org/auth/get endpoint in connect-src for popup-close result checking. Other routes keep same-origin-only connections. Script nonce and iframe restrictions remain in place.

## Verification

- 812 unit checks passed; two existing skips.
- 49 PostgreSQL checks passed on an isolated database: signed Widget payloads, wrong origin/session/signature, stale/expired attempts, replay even with a fresh nonce, 20 parallel completions, deterministic refresh/completion locking, erasure, existing Mini App/email login, Pro entitlements and analytics.
- TypeScript, ESLint, environment wiring and production Docker builds passed.
- Public production frontend exercised in Chromium (mobile and desktop) and WebKit with an iPhone profile. Gallery fixtures verified native file-choice events, image preview, readable refusal, error recovery, same-file retries and distinct upload keys. Desktop fixtures verified empty Mini App SDK detection and successful UI completion/reload. These fixtures did not invoke paid recognition or impersonate Telegram on the live API.
- Separate live checks used the actual Telegram SDK and real public authentication endpoints in Chromium and WebKit: the sign-in button remains visible on the email registration tab, the popup displays the correct site and bot, cancellation returns to a usable button, foreign Origin returns 403, forged signatures return 401, and the session cookie is Secure/HttpOnly. No page errors or CSP violations were observed. No Telegram phone number was entered and no account was approved or created.
- Site and database health passed after deployment. Only api, recognizer and web were replaced; migration 015 was applied after a private backup. Isolated test resources and the anonymous live-probe sessions were removed.

Live successful authorization with the user's Telegram account remains a manual check. The genuine popup accepts the configured domain and /settings return URL; BotFather currently needs no further change. Browser-engine emulation does not replace checking a physical iPhone.

## Release

API/worker images: gallery-20261209. Web image: gallery-20261209-popup. The private release override and backups remain outside Git. Existing payment/provider configuration was preserved.

Protocol reference: https://core.telegram.org/widgets/login-legacy .
